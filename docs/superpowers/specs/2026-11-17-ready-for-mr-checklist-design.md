# "Ready for MR" checklist — design

## Why

Before opening an MR the user checks in their head whether the workflow steps happened and whether the handoff is current. Cockpit already tracks the stages each ticket reached (`TaskMeta.reached`, from the transcript) and knows where `handoff.md` lives (`findHandoff`). Showing that as a checklist, with a button that asks Claude to create the draft MR, saves the mental check and a typed prompt.

## Goals

- A **"Ready for MR"** chip in the ticket header, shown while the ticket has no MR (no `mr` / `ticketMr`), with the count of done items, e.g. "Ready for MR 5/7".
- Clicking the chip opens a popover listing:
  - the workflow stages Repro, Plan, Implementation, Verify, QA and Review, each ticked when the stage is in `TaskMeta.reached`;
  - **Handoff up to date**, ticked when `handoff.md` exists and its modification time is later than the last commit on the worktree's branch.
- The popover has a **Create MR** button. It sends Claude this prompt through the existing `sendPrompt`: "To moja wyraźna prośba o utworzenie MR: przygotuj tytuł i opis (browser-verify mr) i utwórz draft MR przez gitlab.js mr create dla {ticket}. Nie publikuj niczego poza tym MR." (`{ticket}` is filled in.)
- If any item is not ticked, the button first asks for confirmation in the popover, listing the open items. Sending happens only after "Create anyway".
- The button follows the same blocked rules as quick actions: no session, a closed session or a VS Code session means it is disabled with the same hint.

## Non-goals

- No checks for a clean tree, pushed commits, tests or typecheck.
- No hard gate.
- Cockpit does not create the MR itself; Claude does, on this explicit request.
- No badge on the ticket tile.

## Approaches

- **Popover from a header chip (chosen).** It is visible on every ticket tab, and it fits next to the existing uncommitted and server chips.
- A section in the Ticket tab: the user would have to switch tabs to see it.
- A quick action only: no ticks.

The user chose "show + Create MR action" over "show only" and "hard gate".

## Design

- Main process: a new IPC `ticket-readiness(key, cwd)` returns `{ handoffAt: number | null; lastCommitAt: number | null }`:
  - `handoffAt` is the `findHandoff(key)` mtime;
  - `lastCommitAt` comes from `git log -1 --format=%ct` in `cwd`, in milliseconds, or null on any error.
- A pure helper `readiness(reached: Stage[], times: { handoffAt: number | null; lastCommitAt: number | null }): { items: { id: string; label: string; isDone: boolean }[]; done: number; total: number }`:
  - stage items in the order Repro, Plan, Implementation, Verify, QA, Review;
  - the handoff item is done when `handoffAt !== null && (lastCommitAt === null || handoffAt > lastCommitAt)`.
- `TicketView` loads readiness when the ticket opens and again when its stage or uncommitted count changes. It renders the chip and the popover, using the existing `MenuButton`-like popover styling. It sends with `window.api.sendPrompt(session.id, text)`.
- `DashboardApp` passes `reached` from `tasks[selectedRow.key]?.reached ?? []` as a new `TicketView` prop.
- Tests for `readiness`: all done, none done, handoff missing, handoff older than the last commit, no commit yet.

## Left to the builder

- The exact chip and popover styling.
- Where the session's blocked reason comes from (reuse the QuickActions rules or the `mode` already in TicketView).
