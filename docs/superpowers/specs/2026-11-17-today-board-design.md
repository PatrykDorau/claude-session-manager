# "Today" board — design

## Why

At the start of the day, and between tasks, the user has to check Inbox, Tickets, MRs and Flow to see what needs them, what Claude is doing and what waits for other people. One board with three columns answers "what do I do next" in one look.

## Goals

- A new full-width **Today** page. It is the dashboard's start page and the first sidebar entry; Inbox stays right below it.
- Three columns, each with a count in its header and "Nothing here" when empty:
  - **On me**
    - live sessions waiting for the user or with a finished turn (the Inbox rows), which open the Inbox on that row;
    - MRs to review: not the user's, not draft, review state `new-changes` or `not-reviewed`;
    - the user's MRs with open threads ("N open threads");
    - Jira tickets assigned to the user with status `Rejected`, or with no session yet and a status that is neither testing nor completed. These open the ticket.
  - **On Claude**: live sessions with status `working`, labelled by ticket, MR or session name, with how long ago they were last active.
  - **On others**
    - the user's MRs with no open threads, showing approvals and Draft;
    - Jira tickets in `Internal testing`.
- A click on an item opens it: an Inbox row in the Inbox, a ticket in Tickets, an MR in Merge requests. A working session opens its ticket, else its MR, else the agent tree (the existing `focusSession`).

## Non-goals

- No new data sources or IPC; everything comes from data the dashboard already has.
- No actions on the board itself (no reply, start or approve buttons).

## Approaches

- **A start-of-day board (chosen).**
- Merging it into Inbox: one page fewer, but it mixes quick replies with planning.
- A text summary for standups: does not help with choosing the next action.

## Design

- A pure `buildToday(input)` in `src/renderer/src/dashboard/today.ts` returns `{ onMe, onClaude, onOthers }` of `TodayItem { id: string; label: string; title: string; detail: string; since: number | null; target: TodayTarget }`. `TodayTarget` is `{ kind: 'inbox'; sessionId }`, `{ kind: 'ticket'; key }`, `{ kind: 'mr'; key }` or `{ kind: 'session'; sessionId; ticket }`.
- Input: `{ inbox: InboxRow[]; sessions: Session[]; titles: Record<string, string | null>; mrs: MrRow[]; myName: string | null; tickets: JiraTicket[] }`. Without `myName`, no MR items are produced, because "mine" cannot be told apart.
- Status rules (builder's call, matching `taskmeta.ts`):
  - testing is `internal testing`;
  - completed is `to release` or `done`;
  - rejected is `rejected`, compared case-insensitively.
- `TodayView.vue` renders the three columns and emits `open(target)`. `DashboardApp` maps targets to `openTicket`, `openMr`, the Inbox selection or `focusSession`.
- `DashboardPage` gains `'today'`, which is the default `page`. It is treated like the other full-width pages (no list column).
- Tests for `buildToday` cover every rule above.
