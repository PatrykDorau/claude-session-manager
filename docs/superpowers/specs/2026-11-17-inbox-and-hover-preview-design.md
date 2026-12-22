# Inbox "Needs you" and last-message hover preview — design

## Why

With several Claude sessions running at once, the user loses time finding out who is waiting for them. Today the only signals are a counter on the sidebar entries (`alerts` in `DashboardApp.vue`), the "needs you" chip on a tile and a desktop notification. To act, the user opens the ticket or MR, finds the session tab, reads the terminal and answers there. Two things fix this:

1. **Inbox:** one page listing every session that needs the user, where most answers can be given inline.
2. **Hover preview:** hovering a ticket tile, an MR row or an Inbox row shows Claude's last message in a card in a corner of the window. The user knows what happened without opening the session.

The user also asked to drop the separate "Starred" page. Starred tickets and MRs are pinned at the top of their own group in the ticket and MR lists instead.

## Goals

- A new sidebar page **Inbox**, first in the sidebar, with a counter of the sessions that need the user.
- The Inbox lists live sessions in status `waiting` (permission request or Claude's question) and `checkout` (Claude finished its turn and the user has not looked yet). Waiting sessions come first, then checkout. Within each, the oldest first.
- Each row shows: ticket key or MR `!iid` (or the session name when it has neither), the title, the reason ("needs permission", "asks a question", "finished its turn") and how long it has waited.
- The detail pane on the right shows the reason in full and the last messages, plus the actions below.
- **Inline answers**, only for sessions Cockpit can write to (background sessions, where `sendPrompt` can attach a terminal):
  - Permission request: the tool and its input (e.g. `Bash: npm run build`, `Edit: src/x.ts`), then buttons **Yes**, **Yes, don't ask again** and **No**. Each sends the matching key to the session's terminal.
  - A question asked with AskUserQuestion: the question and its options as buttons. A button sends the option's key.
  - Finished turn: a reply box with **Send** (through `sendPrompt`) and a **Dismiss** button that marks the turn as seen.
- Sessions Cockpit cannot write to (running in a VS Code terminal) show the same information with **Open** (focus it) and **Take over** (the existing take-over flow). They get no answer buttons.
- Every row has **Open**: it goes to the ticket or MR page with that session selected, as `focusSession` does today.
- **Hover preview:** on ticket tiles, MR rows and Inbox rows that have a session, a short hover delay shows a card in the bottom-right corner of the dashboard window. The card shows the last assistant message (rendered markdown, clipped), the session status and how long ago it was written. The card disappears when the pointer leaves the row and never takes focus or blocks clicks.
- **Starred page removed:** the `starred` page, its sidebar entry and the Tickets/MRs tabs go away. In "My tickets" each lane, and in the MR list each group, shows its starred rows first, then the rest in today's order (manual or automatic). The star toggle on tiles and rows stays.

## Non-goals

- No global hotkey for "next waiting session" (a later item, together with notifications).
- No change to notifications (a separate item).
- No inline answers for sessions running in a VS Code terminal.
- No free-text answer to an AskUserQuestion question from the Inbox (the user opens the session for that).
- No hover preview on session tabs or in the agent tree.

## Anti-goals

- An Inbox button must never approve something the user did not see. The tool and its full input are visible next to the permission buttons, and the buttons work only while the session is still waiting on that same request.
- The Inbox must not drift from the terminal: if the session's state changed (answered in the terminal, new request), the row and its buttons update or disappear before a stale click can land.
- The hover card must not get in the way: no layout shift, no focus steal, no card left on screen after the pointer has left.

## Constraints

- Session status comes from the existing hook markers (`~/.claude/{needs-input,active,done}/<id>`) and `deriveStatus` (`src/main/status.ts`). The Inbox must not invent its own status.
- The last messages come from `sessionDetail(id)` (`src/main/index.ts`, cached by transcript size and mtime). The question text comes from `parseTail(...).question`.
- Writing to a session goes through `sendPrompt` / `ptyHost.write`, never through VS Code.
- Opening a session already clears its `done` marker (`openSession`). **Dismiss** reuses the same clearing.
- Code style from the user's CLAUDE.md applies: named exports, named arrow functions, no comments, `is` prefix on booleans, smallest diff.

## Approaches

- **New sidebar page (chosen by the user).** List and detail, like Tickets and MRs. There is room for long questions, commands and the reply box.
- Dropdown from a bell: the user stays on the current page, but the panel is too narrow for commands and replies.
- A section on top of "My tickets": no new page, but MR review sessions and sessions without a ticket do not fit there.

## Design

### Main process

- `parseTail` (`src/main/transcript.ts`) additionally returns the pending tool when the last assistant message stopped on `tool_use`: `pendingTool: { name: string; input: string; toolUseId: string } | null`. `input` is a short readable form: the command for Bash, the path for Edit/Write/Read, compact JSON otherwise. For AskUserQuestion it also returns the options of the first question: `questionOptions: string[]`.
- A new IPC `inbox-item(id)` returns, for one session, `{ reason: 'permission' | 'question' | 'finished', pendingTool, question, questionOptions, messages, isWritable }`. `messages` is the tail of `sessionDetail`. `isWritable` is true for background sessions that `sendPrompt` can reach.
- A new IPC `inbox-answer(id, toolUseId, key)` writes one key to the session's pty. It first checks that the session is still `waiting` and that `pendingTool.toolUseId` still equals the one the button was rendered for. Otherwise it returns `{ error: 'This request is no longer pending' }` and writes nothing.
- A new IPC `inbox-dismiss(id)` clears the session's `done` marker and pushes the sessions again.
- The list itself needs no new push: the renderer derives it from the `sessions` it already receives.

### Renderer

- `DashboardPage` gets `inbox`; `starred` is removed. `Sidebar.vue` shows Inbox first, with the count of `waiting` + `checkout` live sessions as its badge (alert colour when any is `waiting`).
- New `InboxList.vue` (left column) and `InboxView.vue` (detail), built like `TicketList` / `TicketView`. A pure helper (e.g. `inbox.ts`) builds and sorts the rows from `sessions`, `rows` (tickets) and `myMrs` so it can be unit-tested.
- New `LastMessageCard.vue`: one instance in `DashboardApp.vue`, positioned fixed bottom-right. A small composable (e.g. `useHoverPreview`) gives the lists `onEnter(sessionId)` / `onLeave()`. It waits about 400 ms before loading `getSessionDetail` and showing the card, and cancels on leave. `TicketList.vue`, `MrList.vue` and `InboxList.vue` call it on rows that have a session.
- `filterRows` (`dashboard.ts`) and `filterMrs` (`mrs.ts`) lose `isStarredOnly`. Ordering inside a lane or group puts starred keys first, then applies today's `useManualOrder` result to the rest.

### Tests

- `parseTail`: the pending tool for Bash, Edit and an unknown tool, AskUserQuestion options, and no pending tool after a `tool_result`.
- The Inbox row builder: which sessions are included, order (waiting before checkout, oldest first), labels for ticket, MR and plain sessions.
- The answer guard: a stale `toolUseId` or a session that is no longer waiting writes nothing.
- Starred-first ordering in a lane and in an MR group, with and without a manual order.

## Settled after the builder check

- **Subagent and multi-tool requests (user's decision).** When the pending call is an `Agent`/`Task` call, or the last assistant message holds more than one `tool_use` block, the Inbox shows "A subagent needs permission" (or "Claude needs permission") without the tool details and without answer buttons, only **Open**. Subagent transcripts are not read.
- **Plain-text question (designer's call).** A session that is `waiting` because its last message ends in a question (`tail.isQuestion` without AskUserQuestion, see `scanner.ts`) gets the reason "asks a question" and the reply box. **Dismiss** is not offered for it, because its status comes from the transcript, not from a marker. It leaves the Inbox when the user replies.
- **Writable sessions (designer's call).** `isWritable` is true only for a live background session that is either already attached in Cockpit's pty or not attached anywhere else (it may then be attached hidden, as `sendPrompt` does today). Sessions in mode `elsewhere` (attached in VS Code or another terminal) and sessions in a VS Code terminal get **Open** / **Take over** only. The Inbox never resumes a closed session. The `inbox-answer` guard (still `waiting`, same `toolUseId`) is checked again right before the key is written, after any wait for quiet output.
- **Starred rows with a manual order (designer's call).** Dragging works inside the starred block and inside the rest. A drop across the boundary between the two is ignored. "Auto order" resets both.

## Left to the builder

- The exact keys the Claude Code terminal expects for "Yes / Yes, don't ask again / No" and for picking an AskUserQuestion option. Verify them against a real session in the pty before wiring the buttons. If a key cannot be confirmed, leave that button out and show **Open** instead.
- Exact hover delay, card size and clipping length.
- How much of the message history the detail pane shows.
- Icons and colours, following the existing tokens.
