# Dashboard — design

## Intent

The user's day has two loops, and both force tab switching today, which is what irritates them most:

1. **Tickets:** open Jira, check what to do, copy the ticket key, start a Claude session and supervise it.
2. **Review:** open GitLab, see what waits for review in their to-do, paste the branch or MR into a Claude session that reviews it.

The compact switcher already covers part of loop 1 (Tasks view: Jira tickets, start a session per ticket). The dashboard is a **second, big window** that replaces the Jira and GitLab tabs: tickets, MRs to review and the agent tree in one place, with the Claude session of each ticket or MR readable and writable **inside the dashboard**. The compact window stays exactly as it is.

Inspiration was the user's "MCP Host Bridge" panel (screens: task list with chips, task detail with an agent thread and a quick-action column, agent tree). The user approved everything listed below and dropped from it: docs/Confluence, MCP-server pages, custom task lists (Jira is the source), dictation, the Markdown editor.

## Delivery order

One design, three plans, built and shipped in this order. Each part works on its own.

1. **Dashboard window and tickets** (foundation: window, sidebar, embedded terminal, quick actions, queue).
2. **MRs to review.**
3. **Agent tree.**

## Goals

### Part 1 — window and tickets

- **Opening:** a "Dashboard" button in the compact window's header opens (or focuses) one dashboard window. Normal frame, resizable, size and position remembered. Closing it does not quit the app. Same theme as the compact window (graphite `#1b1b1b`, accent `#00e62e`, dark text `#111111` on accent buttons).
- **Layout A (user's choice):** left sidebar; next to it the list; next to the list the selected item, all visible at once.
- **Sidebar:** entries with counts: My tickets, MRs to review, Starred, Agent tree. Below them the Claude limits (5 h and week), same data as today's UsageBar.
- **Ticket list:** the same tickets and status lanes as the compact Tasks view (JQL from Settings, lanes In progress → To do → Code review → Testing → Release → Done → On hold → Rejected → Other statuses), plus:
  - per row: key, tag, summary (2 lines), a chip with the state of its newest live session (working / needs you / check output / idle), "last activity N min ago";
  - **star** per ticket (stored in app state); "Starred" in the sidebar lists starred tickets and MRs;
  - **search** box filtering by key and summary.
- **Ticket view** (right of the list), three columns:
  - **Left — ticket:** key (clickable, opens Jira), status, summary, description from Jira (rendered as plain text with line breaks; Jira wiki markup is not rendered), the ticket's sessions (pick which one the terminal shows; newest live one by default), "Start session" (same popover as the compact view) when it has none.
  - **Middle — Claude terminal:** the selected session, live, readable and writable (see "Embedded terminal").
    - Status bar above it: state chip, model, context tokens, number of turns, "Stop turn", "Copy resume command", "Open code + session in VS Code".
  - **Right — quick actions:** buttons that type a ready prompt into the session and send it. Defaults: "Code review + tests", "TL;DR of the plan", "Write QA test cases". The list (label + prompt text) is editable in Settings.
    - **Queue:** a text box; a message written while Claude is working is sent into the session at once and Claude Code holds it until the turn ends (see "Embedded terminal").
  - Quick actions and the queue are disabled, with the reason shown, when the session cannot be written to (live in a VS Code terminal).

### Part 2 — MRs to review

- **Source:** the user's GitLab to-do (`drm-gitlab.redlabs.pl`), pending to-dos whose target is a merge request. GitLab base URL and a personal token (read scope) are new Settings fields, next to Jira.
- **Project filter** in Settings: a list of project paths (e.g. `tigo-fo-web`, `tigo-fo-smarttv`); only to-dos from these projects are shown. A "Show all" toggle over the list shows the rest for the moment (not remembered).
- **Row:** project, `!iid` title, author, source branch, ticket key parsed from branch or title, age, review state:
  - "not reviewed";
  - "reviewed";
  - "new changes since your review", when the MR's head commit differs from the head commit at the user's last review.
- **Order:** MRs with new changes since the review go to the top, then not reviewed, then reviewed; inside each group newest first.
- **Quick filters** over the list: project, author, "not reviewed by me".
- **MR view** (same layout A as a ticket):
  - left: title, author, branches, description, list of changed files with +/- counts, link to the MR in GitLab;
  - middle: the review session terminal;
  - right: quick actions "Review" (starts a background session running the user's `review-mr` skill on this MR), "Open code + session in VS Code", "Save findings as draft notes" (types into the session a request to add the confirmed findings as draft notes — the session asks the user to confirm, per the user's rules).
- A review session counts as "the user's review" for the "new changes" logic: when it is started, the MR head commit is stored.

### Part 3 — agent tree

- **Nodes:** a supervisor session (any session that spawned subagents) and its subagents, read from `~/.claude/projects/<project>/<sessionId>/subagents/agent-*.jsonl` + `agent-*.meta.json` (`description`, `agentType`, `pickedEffortModel`, `finished`, `spawnDepth`). Background sessions appear as their own nodes.
- **Per subagent:**
  - state: working / finished / stuck / interrupted;
  - description, last assistant message (one line), number of tool calls;
  - click shows its full run (read-only transcript view).
- **State rules (builder may tune the threshold):**
  - working = not finished, parent alive, transcript written in the last 5 min;
  - stuck = not finished, parent alive, no write for 5 min;
  - interrupted = not finished, parent no longer alive;
  - finished = `finished: true`.
- **Counters** on top: working, needs you, stuck, finished. "Needs you" counts supervisor and background sessions in the app's existing "waiting" status (subagents cannot ask the user). **Filters:** "only moving", "hide finished".
- **Intervening:** subagents run inside the supervisor's process, so they cannot be attached directly (user accepted this). Each subagent node has **"Write to the supervisor about this agent"**: it opens the supervisor's terminal in the dashboard with the prompt pre-filled `Agent «<description>»: ` and the cursor after it. Background-session nodes attach directly.

## Embedded terminal

- Built on **xterm.js + node-pty** (my call: the same terminal stack as VS Code, so Claude looks and behaves exactly as in VS Code: skills, AskUserQuestion dialogs, slash commands, colours).
- What it runs depends on the session:
  - **background session** (in `claude agents`): `claude attach <8-char id>`;
  - **closed session:** a "Resume here" button runs `claude --bg --resume <id>` (the CLI continues that session in the background under the same id), then attaches to it, so it keeps running after the dashboard detaches;
  - **live interactive session in VS Code:** the terminal area shows the last messages read-only and a "Focus in VS Code" button. Writing into a session that is running in a VS Code terminal is not possible.
- Sessions started from the dashboard always start in the background (`claude --bg …`, as the Tasks view does), so they are attachable from the dashboard and from VS Code.
- Leaving a ticket or closing the dashboard detaches (the session keeps running). The terminal for the item you come back to reattaches.
- **One client per session.** "Open code + session in VS Code" detaches the dashboard terminal first; the dashboard then shows "Attached in VS Code" with "Focus in VS Code" and "Take over here". The switcher already detects a running `claude attach <id>` (`runningAttachIds`), which is how the dashboard knows a session is attached elsewhere (e.g. started from the compact window).
- **Queue = Claude Code's own input queue.** Claude Code accepts typed input during a running turn and sends it when the turn ends. The queue box and the quick actions write into the attached terminal; when no terminal is attached for that session, the dashboard attaches first. The app keeps no queue of its own, so nothing is lost when the user switches tickets or closes the dashboard. The box shows what was sent and when.
- The spawned environment drops `NO_COLOR` (as the background start already does).

## Non-goals

- A built-in code editor or diff viewer (the user explicitly said a button to open the code in VS Code with the session is enough).
- Writing directly to a subagent.
- Editing anything in Jira; transitions, comments.
- Publishing, approving, merging, closing MRs or publishing review comments from the dashboard.
- Replacing or changing the compact window.

## Anti-goals

- Anything that publishes or changes state in Jira or GitLab without the user (user's global rule: draft notes only, after confirmation in chat; never publish, approve, merge, close, delete).
- Two terminals writing into the same session at once from the dashboard.
- A dashboard that shows stale state while sessions change (it reuses the compact window's refresh loop and push events).
- The spam: unfiltered GitLab to-dos as the default view.

## Constraints

- Electron 39, electron-vite, Vue 3 `<script setup>`, TypeScript, Vitest, electron-builder NSIS, Windows only. Version stays 1.5.7 unless the user says otherwise.
- node-pty is a native module: it must build for Electron 39 (`electron-builder install-app-deps` already runs on postinstall) and be packaged unpacked from asar.
- The claude binary is spawned as `claude.exe` with `shell: false` and array args (titles and prompts must never reach a shell).
- GitLab and Jira access in the app uses the user's tokens from Settings, read-only endpoints only, apart from what the Claude session itself does through the user's `gitlab.js` (draft notes).
- User's code rules: named exports only, named arrow functions, no comments, `is` prefix on booleans, smallest diff in existing files.
- Docs, specs and plans are never committed; nothing is committed without the user asking.

## Decided with the user

- Separate big window; compact window unchanged.
- Layout A: list and selected item side by side.
- Real Claude terminal inside the dashboard, not a custom chat view.
- MR source = GitLab to-do, with a persistent project filter.
- An MR with new commits after the user's review returns to the top.
- Subagents: see whether one is stuck, what each did, how it is going; intervene through the supervisor.
- Order: window + tickets, then MRs, then agent tree.

## My calls (the user can override)

- xterm.js + node-pty for the terminal.
- Sessions from the dashboard start in the background, so they can be attached.
- Status bar shows context tokens and turns instead of a dollar cost (no reliable price source in the transcript).
- "Stuck" threshold 5 minutes without a transcript write.
- Jira description shown as plain text.
- Quick-action defaults as listed; the list is editable.
- "Resume here" resumes in the background (`claude --bg --resume <id>`) and attaches.
- One client per session: opening it in VS Code detaches the dashboard, with "Take over here" to switch back.
- The queue uses Claude Code's own input queue instead of an app-side queue.
- "Needs you" in the agent tree counts supervisors and background sessions waiting for the user.
- MR "reviewed" state is stored locally (head commit at the time a review session was started), not read from GitLab approvals.

## Left to the builder

- Window routing (second `BrowserWindow` on the same renderer with a route, or a separate entry).
- How the queue detects the end of a turn (the switcher's existing session status is the expected source).
- Mapping a GitLab project to a local repo for the review session (e.g. by folder name among known repo roots, with a picker when ambiguous).
- Exact GitLab endpoints and paging; Jira field for the description.
- Component split, file layout, tests.
