# Command panel polish and Timesheet Jira link — design

## Why

The user is colour-blind, so the tile colours added in command panel v2 do not help them remember which grid position belongs to which task. They also want to find a session quickly, see at a glance what each session is doing, and stop being misled by the comment counter. The command panel and My tickets show the same tasks with two different tile designs, which makes both harder to read.

## Goals

1. Timesheet: every ticket row can open the ticket in Jira.
2. Command panel header: buttons look consistent and tidy.
3. Each session identity gets a mark that works without colour: a large, high-contrast icon with a distinct silhouette plus a fixed letter A–L.
4. `Ctrl+F` in the command panel opens a search box; typing a Jira key or a title and pressing Enter brings the matching session into view and highlights it.
5. The task tile in the command panel's left column and in My tickets is one shared component.
6. "Waits for you" splits into two sections: sessions that need the user's input (permission or question) and sessions that finished their turn (check output).
7. Every task tile always shows the session's current stage in words.
8. The comment chip shows only open (unresolved) threads, and is hidden when there are none.

## Non-goals

- No change to how statuses are detected in the main process; `waiting` (needs input) and `checkout` (turn finished) already exist in `Status`.
- No new search outside the command panel (`Ctrl+K` prompt search stays as it is).

## Approaches

- Colour-blind mark: large icon + letter (chosen by the user) over a large icon only or a position number.
- `Ctrl+F` target when the session is not pinned: switch to the Live view (chosen by the user) over opening the overlay or pinning it.
- Shared tile: one `TaskTile.vue` used by both lists (controller's call) over restyling two templates to look alike, because two templates drift apart again.

## Design

### 1. Timesheet Jira link
Next to the ticket key in each Timesheet row, an "Open in Jira" icon button calls the existing `window.api.openTicket(key)`. The key itself keeps opening the ticket view. "No ticket" rows get no button.

### 2. Header
One row: title, then a segmented control `Pinned · Live · Activity` where each segment carries its count (pinned count, live count, ask count), then the "need you" stat as an amber pill, then on the right the two actions. All header controls share one height (28 px), radius and font; "Reply to CR" uses the CR accent with a count badge, "Start jobs…" stays the primary button. The loose "N live" / "N jobs" text stats move into the segment counts or disappear. *(Exact look is the builder's call within that structure.)*

```
Command panel  [ Pinned 4 | Live 7 | Activity 2 ]  (● 2 need you)      [💬 Reply to CR 3] [+ Start jobs…]
```

### 3. Identity mark
- `Identity` gains `letter: string` (A–L), assigned with the same least-used rule as colour and icon and persisted in the same `orch.identity` map. Existing stored identities without a letter get one on load.
- The mark is a 22 px rounded square filled with the identity colour, holding the icon (bold stroke) and the letter in dark, high-contrast text. It replaces the small icon in the grid tile bar, the left-column tile, the overlay header and the Reply to CR rows.
- `IDENTITY_ICONS` is reviewed so the twelve icons have clearly different silhouettes at 14 px (no two circles, no two similar arrows). Icons may be added to `icons.ts` for that.
- The palette keeps colour and icon overrides; the letter is automatic only.

### 4. `Ctrl+F` session search
- In the command panel (not in Activity, not when another dialog is open), `Ctrl+F` opens a small search box over the grid, focused. It is caught in the capture phase so a focused terminal does not receive it.
- The query matches live sessions by Jira key, title, custom tile title, session name and identity letter (case-insensitive substring). The list shows each match with its identity mark, key, title and stage; arrows move, Enter picks, Esc or `Ctrl+F` closes.
- Picking: if the session is in the Pinned grid, the view switches to Pinned; otherwise to Live. The grid scrolls the tile into view, the tile flashes a strong outline (not colour-only: thick border plus a short scale pulse) for about 2 s, and its terminal gets focus. The left-column row of that session scrolls into view too.

### 5. Shared task tile
- New `TaskTile.vue` built on the My tickets tile layout (card, summary as the main line, key row with priority, MR info line). It is the better base: the title is readable first and it already has the MR and session badges. The command panel row's extra content (identity mark, stage, actions row with Pin, autonomy and Stop) goes in through props and a slot.
- My tickets (`TicketList.vue`) and the command panel left column (`OrchestratorView.vue`) both render `TaskTile`. Behaviour each list already has (drag to reorder, star, finish, select) stays in its list.

### 6. Two waiting sections
`SectionKey` becomes `'working' | 'needs-input' | 'turn-done' | 'new-cr' | 'idle'`. `needs-input` = status `waiting` (label "Needs your input", bell icon, amber, pulses like today's waiting tiles). `turn-done` = status `checkout` (label "Turn finished — check output", check icon, calmer style). Order: Working now, Needs your input, Turn finished, New CR or MR changes, Idle. The collapsed-sections storage keeps working for the old keys that remain. The grid's waiting pulse and "Waits for you · N min" badge apply only to `waiting`.

### 7. Stage on every tile
A stage label is always visible on `TaskTile` and on the grid tile bar when a session exists: Working · Needs input — question / permission · Check output · Idle · Closed. Question vs permission comes from data the renderer already has if available; otherwise "Needs input". Each stage also has its own icon, so it reads without colour. The ambiguous `0/10` chip goes away.

### 8. Open threads only
Every comment chip in the command panel (left column, Not started rows, MR rows) shows `openThreads` alone with the title "Unresolved threads", and renders only when `openThreads > 0`, like My tickets already does.

## Constraints

- User's global code rules: named exports, named const arrows, no comments, `is` booleans, smallest diff.
- Pure helpers (letter assignment, search matching, section split, stage label) get vitest tests.
- No commits.

## Left to the builder

- Exact styling of the header and the mark.
- Which concrete icons make up the twelve silhouettes.
- Where the search box sits over the grid.
