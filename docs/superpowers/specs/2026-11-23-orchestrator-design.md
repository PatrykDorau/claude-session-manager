# Orchestrator: start many tickets and MRs at once, and watch them

## Why

The user wants to start several Jira tickets and several MR jobs in one go, picked from one popup, and then not babysit each session by hand. Today every ticket is started on its own from `StartSessionPopover`, every review from `MrView`, and every "Address comments" from the MR header. Cockpit already shows which session waits for the user (Inbox, taskbar overlay, notifications), but it never acts on its own.

The orchestrator starts what the user picked, watches those sessions, answers the routine questions of the tasks the user lets it handle, and brings everything else to the user in one place. It also watches the user's own MRs in code review and starts work on new human comments as soon as they appear.

## Goals

1. **One popup to start many jobs.** Two lists with checkboxes:
   - **Tickets:** "My tickets" (Jira). Each checked row has a repo (default: `repoByPrefix` for its prefix, else the first root, as in `StartSessionPopover`) and an autonomy level (goal 3).
   - **MRs:** MRs to review (other people's, from `fetchMrsToReview`), and the user's own open MRs. A checked review MR starts `startReview`. A checked own MR is put on the comment watch (goal 5) and, if it already has open human threads, starts `startAddress` at once.
   - One "Start" button starts all checked jobs through the queue (goal 2). Rows that already have a live session are shown but cannot be checked.
2. **A start queue with a parallel limit.** Every started ticket warms up a dev server and its own Chrome (`warmUpTask`). Starting five at once would put five servers and five Chromes on the machine. Jobs go through a queue: at most `orchestrator.maxParallel` jobs are starting or warming up at once (default 2, a setting). A job leaves the "starting" slot when its warm-up finishes or fails. Reviews and address jobs share the same queue.
3. **Autonomy per ticket, set by the user.** Two levels:
   - **"I decide"**: the orchestrator never answers. Questions and permission prompts go to the user, as today, and also appear in the Orchestrator panel.
   - **"Autonomous"**: the orchestrator answers questions and permission prompts itself (goal 4), including plan approval and the Subagent/Inline/Pair choice (it picks Subagent-Driven).
   - Default in the popup: "Autonomous" when the Jira issue type is Bug, "I decide" for everything else. The user can flip it per row in the popup and later in the panel, at any time.
   - MR jobs (review, address) get a fixed third level, **"Routine permissions"**: the judge answers tool permission prompts only (reading files, `git diff`, running tests), under the same hard rules. Every question (AskUserQuestion) goes to the user, so a review's list of findings and its draft notes always need the user's confirmation (CLAUDE.md). The level is not switchable for MR jobs.
4. **Auto-answering.** When a session of an "Autonomous" job becomes `waiting`:
   - The orchestrator runs one short headless judge call (`claude -p`, no session persistence, the same way `autohandoff.ts` runs its headless fork). The judge gets the ticket key and summary, the pending tool (`PendingTool`: name and input, e.g. the AskUserQuestion questions and options or the permission request), and the tail of the transcript.
   - The judge returns JSON: `{ "action": "answer" | "escalate", "key": string | null, "reason": string }`. `key` is the keystroke for one of the offered options, sent through `answerInbox`, which already checks that the same `toolUseId` is still pending. The judge never writes free text.
   - Only prompts that `transcript.ts` `pendingRequest` resolves to a `PendingTool` go to the judge. Everything it hides (`pendingTool: null`: `ExitPlanMode`, `Agent`/`Task`, several tool uses at once, an AskUserQuestion with several questions or with `multiSelect`) is escalated. The parser is not extended. "Plan approval" therefore means the AskUserQuestion that the brainstorming and writing-plans skills use to approve a design or a plan, and the single-question execution choice.
   - **Hard rules, checked in code before and after the judge** (the judge cannot override them):
     - never approve or ask for `git commit`, `git push`, `mr create`, `mr update`, `draft-note`, `jira.js comment`, a remote branch delete, or anything that publishes to Jira or GitLab. Such a prompt is always escalated. The check reads the full raw tool input from the transcript, not the 300-character `PendingTool.input`;
     - for permission prompts only the single-use "Yes" option may be chosen. "Yes, and don't ask again" is never chosen, because a lasting allow rule (e.g. `git:*`) would let a later commit or push run without any prompt the hard rules could see.
   - If the judge fails, times out (60 s) or returns invalid JSON, the prompt is escalated.
   - Every auto-answer is logged with its reason and shown in the panel (goal 6). Nothing is answered silently.
5. **Comment watch on the user's own MRs.** For each watched MR (open, authored by the user):
   - Every `refreshMyMrs` cycle (120 s today), read its discussions. A note counts as a new human comment when it is not a system note, is not by the user, is newer than the last seen note id for that MR, and its author is not on the bot list. The bot list is a setting with default `dao-gitlab`. SonarQube is not on it, because its findings get a fix like a human's (CLAUDE.md).
   - On new human comments: if the MR has a live address session (`mrSessions[key]`), wait until it is idle and then send it a prompt that there are new comments to analyse. Only when no live address session exists, start `startAddress` through the queue. Two sessions never work in one worktree.
   - The address session analyses the comments and changes the code in its worktree. It never commits, pushes or replies in GitLab on its own; it stops and waits for the user, as the `address-mr-comments` skill already does. This is "I decide" by goal 3.
   - The watch ends when the MR is merged or closed, or when the user removes it in the panel. Last seen note ids are kept in state so a restart does not re-trigger on old comments.
   - The user's own MRs in code review are added to the watch automatically when their ticket was started by the orchestrator; others only when checked in the popup.
5a. **Handoff points of "Autonomous" tickets.** The task workflow stops twice, after "plan written" and after "implementation done". The session then ends its turn idle (not `waiting`) and expects handoff, `/clear` and a resume from `handoff.md`. For an "Autonomous" ticket the orchestrator does this itself, with the same steps and prompts as the "Clear + handoff" button (`ContextChip.vue`, `context.ts`: `handoffPrompt`, `clearStartPrompt`, `nextClearStep`; move what the main process needs into a shared module). It then re-binds the job to the new session id through the existing continuation links (`throughCleared`). A simple bug therefore runs on its own to finished code in its worktree, uncommitted. For an "I decide" ticket the job shows "waiting for handoff" in the panel and the user clicks "Clear + handoff" as today. The builder decides how a handoff stop is told apart from any other idle end of turn (e.g. `handoff.md` written in this turn).
6. **Orchestrator panel.** The "Orchestrator" view replaces the Today page (user decision 2026-11-23: Today is unused). It takes Today's place in the sidebar and as the default page, showing one row per job:
   - the ticket or MR, the job kind (ticket, review, address, watch), the autonomy level (switchable), and the state: queued, starting, working, waiting for you, auto-answered, finished, failed;
   - the last few log lines (auto-answers with reasons, escalations, starts, errors);
   - clicking a row opens the ticket view or MR view with that session's tab, as Inbox rows do today;
   - "Remove" takes a job off the orchestrator (stops watching and auto-answering) without closing its session.
   - The popup from goal 1 is opened from this view ("Start jobs…") and from a button in the sidebar.
7. **State survives a restart.** Jobs, autonomy levels, the queue, the comment watch and last seen note ids live in `state.json` (`appState.orchestrator`). After a restart, jobs are re-bound to their sessions by session id; queued jobs keep waiting.

## Non-goals

- No chat with the orchestrator. It is code in Cockpit, not a Claude session (approach A). A chat on top of the same bridge can come later.
- No aggregated list of review findings across MRs. Each review asks for confirmation in its own session; those questions show up together in the panel and Inbox.
- No replies to GitLab threads, no draft notes, no commits, no pushes, no MR creation by the orchestrator, at any autonomy level.
- No change to how a single ticket or review is started by hand today.

## Anti-goals

- An auto-answer the user cannot see afterwards. Every action is logged in the panel.
- The machine freezing because many dev servers and Chromes start at once. The parallel limit exists for this.
- The orchestrator answering planning questions or approving plans of a ticket set to "I decide".

## Constraints

- Electron main process (`src/main`), Vue renderer (`src/renderer/src/dashboard`). New logic goes into small testable modules next to `inbox.ts`, `autohandoff.ts`, `gitlab.ts`, with vitest tests, and is wired in `index.ts`.
- Reuse what exists: `startTask(key, title, repo, 'background')`, `startReview`, `startAddress`, `answerInbox`, `sendPrompt`, `inboxReason`/`PendingTool`, `spawnBackground` (which also injects the GitLab token via `--settings`), `fetchMrsToReview`, `refreshMyMrs`, the `claude agents` status refresh.
- Auto-answering works only for sessions Cockpit can type into (`modeOf(id) === 'attach'`, as `answerInbox` requires). A session handed to VS Code is escalated.
- Code style from CLAUDE.md: named exports, named arrow functions, no comments, `is` prefix for booleans.

## Approaches

- **A. Orchestrator in Cockpit (picked by the user).** Popup, queue and watch loop are code in the main process. The only LLM use is a short headless judge call per auto-answered prompt. Cheap, predictable, everything visible in the Cockpit UI. Costs more TypeScript.
- **B. A long-running orchestrator session** (a skill plus `/loop`) that drives tickets through new `cockpit.js` commands. The user could talk to it, but its context grows every cycle, the user pays for it all the time, and polling in an LLM is less reliable. The bridge commands would have to be written anyway.
- **Hybrid (later).** A on its own now. A chat front-end that uses the same bridge can be added later.

## Calls made during design (the user can overrule)

- The parallel limit defaults to 2 and counts start plus warm-up, not the whole life of a session.
- The default autonomy comes from the Jira issue type only (Bug means "Autonomous"). Task size is not used, because it is known only after the session has read the ticket.
- In "Autonomous" the judge picks Subagent-Driven for the execution choice.
- The comment watch polls with the existing 120 s `refreshMyMrs` cycle, not faster.
- The bot list is a setting, default `dao-gitlab`, matched against GitLab usernames. "Not by the user" also compares usernames, not the display name `gitlabMe`.
- Prompts the parser hides are escalated, not supported (smallest change, Inbox untouched).
- The judge only picks offered options, never free text.
- New comments for a busy address session wait until it is idle; no second session is started.
- A job's queue slot is freed when its warm-up ends (tickets; `startTask` must expose a completion promise) or when its session is first seen `working` (reviews and address jobs, which have no warm-up).
- An MR missing from the fetched lists ends its watch only when a direct fetch of that MR confirms it is merged or closed, so a failed fetch never ends a watch.
- Orchestrated sessions start with the same permission mode as today. If the user runs a mode that skips prompts, the hard rules cannot see anything; the panel says so on such jobs.

## Decided by the user after review

- "Autonomous" tickets go through their handoff points on their own (goal 5a).
- MR jobs get the "Routine permissions" level (goal 3).

## Left to the builder

- The exact judge prompt and the transcript tail length.
- The layout of the popup and panel, within the existing dashboard style.
- How the job list is pushed to the renderer (a new channel, following `my-mrs` and `sessions`).
