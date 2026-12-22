# Daily timesheet — design

## Why

The user has to log hours per task (Jira ticket) every day. They work on several tickets in parallel through Claude sessions, so they do not remember how the day split. Cockpit already sees their activity; it should give them, for any day, the list of tickets they worked on with the share of the day and ready-to-type hours.

## Goals

- A "Timesheet" page listing, for a chosen day, every ticket the user paid attention to, with the percentage of their attention time and hours scaled to an 8 h day.
- Attention time, not Claude's working time: with six sessions in parallel the shares still sum to 100%.
- Works for past days immediately (from Claude transcripts) and becomes more accurate from the day it ships (Cockpit activity log).
- Copyable result in a form that is quick to retype into the hours report.

## Non-goals

- No writing to Jira or any timesheet system (Jira rules forbid edits; the user types the hours in).
- No tracking outside Cockpit and Claude sessions (no OS-level window tracking).
- No per-minute timeline visualisation beyond a simple day strip.

## Anti-goals

- Shares that sum to more than 100% because sessions overlap.
- Counting long idle gaps (lunch, meetings) as work.
- A result the user cannot correct before copying.

## Approaches (event source)

1. Claude transcripts only — retroactive, no new logging, misses time spent reading MRs/code in Cockpit.
2. Cockpit activity log only — more precise in Cockpit, no history, misses VS Code sessions.
3. **Both merged into one timeline (chosen by the user).** History from transcripts, precision from the log from now on.

Attention attribution ("my attention", chosen by the user over normalised Claude work time or a weighted mix) and the base ("fixed 8 h day", chosen over actual active time) were decided in the conversation.

## Design

### Attention events

An event is `{ at: number; ticket: string | null; source: 'transcript' | 'cockpit' }`.

- **Transcript events** (main process): from `~/.claude/projects/**/*.jsonl` entries of the chosen local day, every entry written by the user — a user prompt (not a tool result) and an answer to a permission or AskUserQuestion prompt — with its `timestamp` and the ticket from `ticketOfEntry(entry, home)` (`src/main/insights.ts`). Entries without a ticket count as `null` ("No ticket").
- **Cockpit events** (renderer → main): appended to a daily JSON-lines file under Cockpit's user data directory (`activity/YYYY-MM-DD.jsonl`), throttled to at most one event per 30 s per ticket:
  - pointer down or key down inside a session terminal (ticket of that session);
  - opening or focusing a ticket view, an MR view (ticket of the MR) or the code view of a ticket's worktree;
  - every 60 s while the Cockpit window is focused and one of those views or a terminal is the active surface (ticket of that surface).
- Files older than 90 days are deleted on start. *(Builder's call within reason.)*

### Attribution

- Merge both event lists for the day, sort by time.
- Each event starts or continues an interval for its ticket. The time from one event to the next goes to the earlier event's ticket, capped at **15 minutes**; anything beyond the cap is idle and not counted. The last event of the day gets at most the cap.
- Sum per ticket → attention minutes. Shares = minutes / total attention minutes.
- Hours = share × **8 h** (base configurable in settings as `timesheetHours`, default 8), rounded to **0.25 h** with the largest-remainder method so the rounded hours still sum to the base.
- "No ticket" time is shown as its own row so the user can assign it by hand.

### Page

- New dashboard page `timesheet` in the sidebar ("Timesheet", clock-like icon from the existing set), full width like `today`/`insights`.
- Header: day picker (default today, previous/next arrows), total attention time ("6 h 40 min of activity"), base hours.
- Table, sorted by share: ticket key (link to the ticket view), Jira title, Jira status, share %, hours (editable number input, step 0.25), and a small bar.
- Editing an hours cell rebalances nothing automatically; a footer shows the edited sum vs the base so the user sees mismatches. Edits are kept per day in `localStorage` (`timesheet.edits.YYYY-MM-DD`) and can be reset.
- "Copy" copies `KEY<TAB>hours<TAB>title` lines (tab-separated, pastes into spreadsheets) for the shown (edited) values.
- A thin day strip under the header shows coloured blocks per ticket over the day's hours (uses the session identity colour when the ticket has a live or known session, otherwise a stable hash colour).

### Decisions settled after the builder check (controller's calls)

- **Transcript events:** count `type: 'user'` entries whose content is the user's own text (string content or text blocks), and `tool_result` entries answering an `AskUserQuestion` tool use. Skip `isMeta`, `isCompactSummary`, `isSidechain`, slash-command caveats, hook and system injections, and every other `tool_result` (permission approvals are not distinguishable in the transcript and are left out).
- **Jira title and status:** taken from the tickets the renderer already has; keys missing there are looked up once through the existing main-process Jira client and cached; on failure the row shows only the key.
- **Ticket of a Cockpit surface:** a terminal uses its session's `ticket` at the time of the event (null when the session has none); a ticket view uses its key; an MR view uses `MrRow.ticket`; the code view uses the ticket of the session or worktree it shows.
- **Merging sources:** both sources are plain activity marks; they are merged and sorted with no priority. The next event decides where time goes, so two marks for one action change nothing.
- **Cap:** the same 15 min cap applies to every ticket and to "No ticket". "No ticket" takes part in rounding like any row. The 60 s focus pings make reading time on one surface continuous.
- **Day boundary:** local midnight; an interval crossing midnight is clipped at midnight.
- **"No ticket" and missing rows:** the "No ticket" row has a ticket picker (today's tickets plus the user's assigned tickets) that moves its hours into that ticket; an "Add row" lets the user add a ticket by key with 0 h. Moves and added rows are part of the per-day edits and of the copied output.
- **Cache:** today's result refreshes at most every 60 s; past days are cached until the app restarts or the user presses Refresh on the page.

## Constraints

- User's global code rules: named exports, named const arrows, no comments, `is` booleans, smallest diff.
- Attribution, rounding and transcript filtering are pure functions with vitest tests.
- Reading a day of transcripts must not block the UI: done in main, async, cached per day (today's cache refreshes at most every 60 s).
- No commits by the builder.

## Left to the builder

- Exact throttle values and the activity file format details.
- Which settings screen hosts `timesheetHours`.
- The day strip's exact look.
