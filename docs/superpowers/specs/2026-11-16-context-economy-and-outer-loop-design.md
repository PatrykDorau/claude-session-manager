# Context economy and the factory outer loop

## Why

The 5h/7d limit runs out when several sessions are open. Measured over the last 7 days of transcripts:

- About 3 billion context tokens were read in total.
- Sessions whose average context per turn is above 150k account for 99% of them.
- The Cockpit session alone ran 4037 turns at an average of 383k context (peak 919k), which is half of the week.
- Every model call is Opus.

Each turn re-reads the whole context, so cost is turns × context size. The fix is to keep contexts small, not to run fewer sessions.

## Goals

1. Show the context size of every session and nudge the user to compact or hand off before it gets expensive.
2. Run "Address comments" in a fresh, small session that starts from a handoff file, not inside the long task session.
3. Run a daily outer loop that reviews the last 24 hours of sessions, scores them, isolates repeated failures and proposes changes to skills and CLAUDE.md, which the user approves one by one.

## Non-goals and anti-goals

- No automatic `/compact` and no automatic session ending. The user clicks.
- The outer loop never edits a skill or CLAUDE.md by itself. Each proposal is applied only on the user's click, behind a native confirm.
- The loop never sends raw transcripts to a model. Only digests, which keep the loop cheap.
- No change to which model writes code (Opus stays, per CLAUDE.md).

## Approaches considered

- **Handoff for a new session.** The choice is `handoff.md`, picked over `--fork-session` plus `/compact`. Forking reads the whole large context once more and carries noise. A handoff file costs nothing to read and also survives across days.
- **Outer loop runtime.** The choice is a timer inside Cockpit, picked over Windows Task Scheduler. Cockpit is always running during work, already has the transcript paths, and can show the report. The loop runs when the last run is older than 24 h, checked at start and hourly.

## 1. Context meter and compact nudge

- **Size:** it already exists as `Session.contextTokens`, read from the transcript tail by `src/main/transcript.ts` and `scanner.ts`. Today it shows only in the MR and ticket view tooltip (`facts`) and in `SessionRow.vue`. This part only makes it visible and adds thresholds.
- **Where it shows:**
  - a chip on each session (dashboard sidebar, task view, MR view header) with a value like "312k";
  - neutral below 150k, warning from 150k, danger from 250k;
  - the thresholds are constants for now.
- **Danger action:** at danger, the chip offers:
  - **Compact**, which writes `/compact` plus Enter to the attached terminal (`terminal-write`). It is shown only in `attach` mode.
  - **Hand off**, which sends the session a prompt to write or refresh `handoff.md` in the task folder. After it finishes, the user can start a fresh session in the same worktree that is told to read `handoff.md` first.
- **Notification:** one system notification per session when it crosses danger, not repeated until it drops below warning again. A click focuses that session (existing `focusInDashboard`).

## 2. handoff.md and "Address comments" in a fresh session

- **Location:** `Desktop\Opis zadan\<MM-YYYY>\<TICKET>\handoff.md`.
- **Contents:** a short (under ~150 lines) state of the task:
  - ticket and goal;
  - branch and worktree;
  - spec, plan and ledger paths;
  - decisions made and why;
  - files changed;
  - what is done and what is open;
  - gotchas.
- **Who keeps it up to date:**
  - a new rule in `~/.claude/CLAUDE.md` says the task session refreshes it at the end of each workflow stage;
  - the "Hand off" button asks for it on demand;
  - the skill `address-mr-comments` reads it first when it exists.
- **Address comments flow:** today the button exists only in the MR view (`addressComments` in `MrView.vue`). For the user's own MR it types the prompt into the ticket's work session (`findWorkSession`), which is the long one. The ticket view has no such button. The button stays only in the MR view (user's decision); the ticket view gets nothing. In the new flow, Cockpit starts a **new** session in the MR's worktree, instead of typing into the long session. Its first prompt points to `handoff.md` and invokes `address-mr-comments` for the MR. If `handoff.md` is missing, the prompt says so and the skill works from the MR diff and the threads alone.

## 3. Outer loop (daily)

1. **Collect (code, no model).** For every transcript touched in the last 24 h, write a digest JSON to `~/.claude/factory/digests/<date>/<session>.json`. Each digest holds:
   - project, ticket (from the cwd or branch), model;
   - turns, total context tokens read, peak and average context;
   - compactions and handoffs;
   - tool calls by name with error counts, and identical commands repeated 3 or more times;
   - skills invoked, and subagents with their models;
   - the number of user messages, plus short excerpts of the user messages that look like corrections (heuristic: they follow an assistant turn and contain words like "nie", "źle", "dlaczego", "znowu", "miało być");
   - rule checks done by regex over tool inputs: `git commit` or `git push` without an explicit request in the preceding user message, any `Co-Authored-By`, a Chrome launch, edits in the main checkout while a worktree for the branch exists.
2. **Score (one headless run).** `claude -p` on Sonnet reads only the day's digests, the rubric file `~/.claude/factory/rubric.md` and the list of skills. It scores each session on:
   - efficiency (tokens per finished stage, peak context);
   - code quality (review findings, CR comments, user corrections);
   - tests;
   - rule adherence.
3. **Isolate failures.** The same run groups problems that repeat across sessions, for example "5 sessions wrote redundant tests" or "3 sessions ignored the worktree".
4. **Propose.** For each group it writes a proposal: the target file (a skill or CLAUDE.md), the evidence (session ids with excerpts), and a unified diff. These go to `~/.claude/factory/reports/<date>.md` and `proposals/<date>/*.patch`.
5. **Review in Cockpit.** A "Factory" view shows:
   - the latest report;
   - per-session scores, and a trend of tokens per day;
   - each proposal with its diff and the buttons **Apply** (native confirm, then the patch is applied to the file) and **Dismiss** (recorded so the same proposal is not raised again).

   Skill changes still go through the writing-skills test discipline. Apply therefore has a second option, **Test first**. It opens a session that runs the skill's baseline and green check before applying.

The cost target is one Sonnet run on digests per day, well under 1% of a normal day's usage.

## Constraints

- Code style from CLAUDE.md applies:
  - named exports and named arrow functions;
  - no comments;
  - `is` prefix on booleans;
  - smallest diff.
- Nothing is published to Jira or GitLab by any of this.
- Everything the loop writes stays under `~/.claude/factory/`, except an applied proposal.

## Left to the builder

- Exact chip styling.
- The digest schema field names.
- The rubric wording.
- The hourly check implementation.
- Reading the transcript tail.

## Order of work

1. Meter and nudge.
2. handoff.md, the CLAUDE.md rule, the skill change, and the fresh-session Address comments.
3. Outer loop: digests, then the scoring run, then the Factory view.

Each part ships on its own.
