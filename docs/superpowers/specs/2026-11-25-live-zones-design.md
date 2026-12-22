# Live view zones, seen turns and ticket tabs — design

## Why

The user often has around 17 live sessions in the command panel's Live view. They all sit in one grid, so the user cannot keep up: sessions that need them are mixed with sessions that are busy or idle, a finished turn stays "new" until the user types into the session, and several sessions of the same ticket each take a separate tile. The user wants the Live view to say on its own where they are needed, without losing any session.

## Goals

1. The Live view is split into zones by session state, each with its own grid: **Needs me**, **Working**, **Seen**, **Idle**. Tiles move between zones on their own when the state changes.
2. A finished turn (status `checkout`) is "unseen" until the user looks at the session, then "seen". A new turn makes it unseen again. The seen state survives an app restart.
3. In the Live view, all live sessions of one Jira ticket share one tile with a tab per session.

## Non-goals

- The Pinned view does not change: one tile per pinned session, no zones, no tabs (the user wants to keep it).
- The Activity view does not change.
- No change to how the main process detects statuses.
- No "continue later" marker (the user dropped it).

## Approaches

- **Zones** — one grid per zone (chosen) over one grid with headers and automatic sorting. Gridstack cannot place headers inside a grid, so the single-grid version would give up manual layout. Cost of the chosen approach: a tile jumps to another zone every time its state changes.
- **Seen trigger** — reuse the existing "acknowledged" mechanism (the cell's `focused` event, fired on a click on the tile or on focus in its terminal) over a separate "mark as seen" button, because it already exists for `waiting` and needs no extra click.
- **Ticket grouping** — Live only, Pinned stays per session (controller's call, accepted by the user with the design).

## Design

### 1. Zones

- A pure helper decides the zone of a session:
  - **Needs me**: status `waiting`, or status `checkout` and the turn is unseen.
  - **Working**: status `working`.
  - **Seen**: status `checkout` and the turn is seen, or the session's MR has new CR activity (today's `new-cr` section rule).
  - **Idle**: everything else.
  - The first matching zone wins, in the order Needs me, Working, Seen, Idle. New CR activity only counts for a session that is neither `working` nor `waiting` and has no unseen turn. *(Controller's call.)*
- **No jump from under the user** (user's decision): a tile whose turn the user has just seen stays in its current zone while the user works in it. It moves when the user focuses another tile or the focus leaves its terminal. A pure helper should hold the "stay until left" set, and tests should pin it.
- Pinned sessions keep showing in both Pinned and Live, as today. *(Controller's call.)*
- Order on screen: Needs me, Working, Seen, Idle. Each zone has a header with its icon, label and count, and can be collapsed. Idle starts collapsed. The collapsed set is stored in localStorage. An empty zone shows only its header (or nothing; builder's call), never an empty grid that takes space.
- Each zone is its own `PanelGrid` with its own saved layout. Existing Live layouts are not migrated: the zone layouts start fresh under new keys, and the old keys stay untouched. *(Controller's call.)* The 24 h filter keeps working inside the zones and must not scramble the layouts. It applies per session: a stale session's tab disappears from its ticket tile, and the tile's id stays the same. The earlier bug was the 24 h filter scrambling the saved Live layout, fixed with a separate layout key. The zone layouts must keep that guarantee.
- A tile that moves from one zone to another must keep its terminal and its pty. `releaseTerminal` disposes a terminal only after `setTimeout(0)`, so a tile unmounted in one grid and mounted in another in the same render should re-adopt it. This is unverified and must be proven by a test or in the running app. If it does not hold, use `retainTerminal`.
- The header's Live count stays the number of shown live sessions. The "need you" pill counts sessions in **Needs me**: waiting plus unseen turns. The left column keeps its sections. A seen turn-done tile there loses its emphasis.
- `Ctrl+F` search, reveal and focus keep working. A session in a collapsed zone expands that zone before the reveal. A session inside a ticket tile switches that tile to its tab.

### 2. Seen turns

- When a session enters `checkout`, the renderer records the time (like `trackWaitingSince` does for `waiting`). The turn is seen when the user's last `focused` event for that session is at or after that time.
- A turn also counts as seen when it ends while the user is already looking at that session: its terminal has focus, or its focus overlay is open. Selecting a tab, picking the session in the left column, or picking it with `Ctrl+F` also marks it seen. *(Controller's call.)*
- The seen times are stored in localStorage under a new key and pruned for sessions that are no longer live.
- After an app restart, the time of entering `checkout` is not known. Use `session.lastActive` as that time. `lastActive` is the transcript file's `mtimeMs` (`aggregate.ts`, per the builder check, not re-verified by the controller), so the builder confirms how it moves at the end of a turn and picks a value that does not make every seen turn unseen again after a restart.
- The grid tile keeps today's pulse and "Waits for you" badge for `waiting` only. An unseen turn gets a calmer but distinct cue, with a "New turn" label and an icon, so it does not rely on colour alone. The user is colour-blind.

### 3. Ticket tabs in Live

- In the Live view, live sessions with the same `session.ticket` (case-insensitive) form one group. A session without a ticket is its own group. A group of one renders exactly like today's tile.
- A group tile shows a tab strip in the bar. Each tab has the session's identity mark, name or title, and stage icon. The tile body shows the selected tab's `PanelCell` content. The last selected tab per ticket is remembered in localStorage. By default it is the most urgent session.
- The group sits in the zone of its most urgent session (Needs me, then Working, then Seen, then Idle). A tab whose session needs the user carries a visible cue (icon, not colour only), even when another tab is selected.
- The grid item id of a group is stable for the ticket, so its saved layout survives sessions joining and leaving the group.
- Terminals of non-selected tabs stay alive: they are retained like the sessions hidden by the 24 h filter (`retainTerminal` / `releaseRetained`).
- Focusing a tab's terminal marks that tab's session as seen. Picking a session in the left column or with `Ctrl+F` selects its tab.
- Pin, expand (focus overlay) and the other tile actions act on the selected tab's session.

## Constraints

- User's global code rules: named exports, named const arrows, no comments (any added comment starts with `// NOTE:`), `is` booleans, smallest diff.
- Pure helpers (zone of a session, zone of a group, grouping by ticket, seen tracking and pruning) get vitest tests.
- No commits.

## Left to the builder

- Exact look of zone headers, the unseen-turn cue and the tab strip.
- Whether an empty zone shows its header.
- The localStorage key names.
- How the zone grids share the available height (each grid as tall as its content, the view scrolls).
