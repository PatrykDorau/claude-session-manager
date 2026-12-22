# Command panel (Orchestrator redesign) — design

## Why

The Orchestrator page today is a plain list of jobs that only covers sessions started from "Start jobs". The user wants one place to run all their work: see every live session, keep several of them on screen at once, and let the orchestrator take over sessions they started by hand.

## Goals

- The Orchestrator page becomes a command panel: a list of all live sessions on the left and a grid of pinned sessions on the right.
- Each grid window is the session's real Claude terminal, with a top bar showing which task it is, the task status and a link to the task.
- The user chooses which sessions go into the grid by pinning them. Waiting sessions stand out in the list.
- Every live session gets the same controls: open, pin or unpin, stop, and adopt into the orchestrator.
- A hand-started session can be adopted. The orchestrator then treats it like a ticket job it started itself: autonomy, judge answers and the handoff + clear cycle.

## Non-goals

- No new way of starting sessions. "Start jobs…" stays as it is.
- No automatic pinning.
- No change to the judge, the guard or the handoff cycle.

## Approaches

1. **Live terminals in the grid, with a top bar (chosen).** The grid reuses `ClaudeTerminal`, so typing, answering and watching work as in the session tab. The cost is that only a few windows fit on screen, which is fine because the user pins them.
2. Status cards with quick buttons. Many fit on screen, but the user would have to leave the panel to type. Rejected: the user asked for windows they can work in.
3. Cards that expand into terminals. This is the most flexible, but it means two UIs to build and keep in sync. Rejected as more work than the request needs.

## Design

### Layout

- A header with the title, counts (live, waiting, queued jobs) and "Start jobs…".
- A left column, about 300 px wide, listing all live sessions:
  - Waiting and checkout sessions come first, then working, then idle.
  - Each row shows the ticket key or session name, the title, a status dot and an "orchestrated" badge with its autonomy when a job owns the session.
  - Row actions: pin/unpin, open, adopt (or autonomy switch and release when already adopted) and stop.
  - Below the sessions, the jobs that have no live session (queued, finished, failed) show in a compact list with Remove.
- The grid on the right holds the pinned live sessions:
  - 1 pinned session fills the grid, 2 sit side by side, 3–4 form a 2×2 grid and 5–6 a 3×2 grid.
  - Above 6, the grid scrolls.

### Grid window top bar

- The ticket key is a link that opens the ticket view; for an MR session it opens the MR.
- It also shows the Jira title, the Jira status, the session status pill, `ContextChip` (context size plus Clear + handoff), the orchestrator autonomy when adopted, and an unpin button.

### Pins

- Pins are stored in `localStorage` (`orch.pinned`, a list of session ids), wrapped in try/catch.
- A pinned session that is no longer live drops out of the grid but keeps its pin until the user unpins it. A session continued under a new id through `/clear` follows its continuation.

### Adopt

- Adopting calls a new IPC, `orchestrator-adopt(sessionId)`. The main process builds a ticket job:
  - kind `ticket`;
  - key = the session's ticket, or its name or short id when it has no ticket;
  - `sessionId` set, state `working`, autonomy `manual`, log "adopted".
- A session already owned by a job cannot be adopted twice.
- Release removes the job and leaves the session running.

### Stop

- Uses the existing `closeSession`.

## Left to the builder

- The exact colours and spacing. They follow the existing dashboard tokens.
- Whether the "open" action reuses `emit('open', job)` or the session-open path DashboardApp already uses for tickets and MRs.
