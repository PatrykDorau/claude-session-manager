# "Needs me" bar and a stronger attention cue on tiles — design

## Why

With many live sessions the command panel shows too much at once, and the user loses track of which sessions wait for them (a question or a permission prompt) and which have finished a turn that the user has not checked yet. Since `feat/workflow-quick-wins` (67c0c5a) the Live view is one grid in a stable, user-defined order, and the left column follows the same order. The Needs me / Working / Seen / Idle zones are gone, so sessions that need the user are scattered between the others. The user asked for better visibility of those sessions, for example a warning icon.

Success: at a glance, without scrolling, the user sees every session that needs them, can tell a question from a finished turn without relying on colour (the user is colour-blind), and gets to the session in one click.

## Current state (verified in code at 4c74f3d)

- `OrchestratorView.vue`: `needsAttention = needsYou(s) || isUnseenTurn(s)`; the header shows `{{ waitingCount }} need you` computed from it, so it already counts unseen turns.
- `pickSearch(id)` switches to Pinned when the session is pinned, otherwise to Live. In Live it turns the 24 h filter off when the session is hidden by it and selects the session's tab in its ticket tile (`selectTab`, which also marks the turn seen). Then `revealSession` scrolls the left column and the grid to the session and focuses the tile. Whether the Pinned path marks the turn seen through the tile's focus event is unverified; the builder checks it.
- `PanelCell.vue`: a waiting session gets the `is-waiting` warn outline, the `is-calling` pulse while unacknowledged, and a "Waits for you · 5m" badge in the second header row. An unseen turn gets only a small "New turn" badge with a thin green border in the second row, after the Jira status and the status pill. Every tile has a 2 px border in its identity colour.
- `icons.ts` has `bell` and `sparkles`, no warning triangle and no flag.
- The status bar, the tray tooltip and the taskbar overlay are fed by the main process and count only `waiting`. Seen state lives only in the renderer's localStorage.

## Goals

1. A **"Needs me" bar** at the top of the grid area in the Live and Pinned views, also in full screen. One chip per session that needs the user. It is hidden when no session does.
2. A **stronger cue on the tile itself**: an icon at the very start of the first header row, before the ticket key, so it is visible even in a narrow tile.
3. Two different, shape-based cues: **warning triangle** for "waits for you" (question, permission prompt), **flag** for "finished turn, not checked yet".

## Non-goals

- No return of the zones and no automatic reordering of the grid or the left column. The stable order from quick-wins stays.
- No change to how statuses or "seen" are derived.
- The status bar, tray and taskbar overlay keep counting only `waiting` (they live in the main process, which does not know the seen state).
- No dimming of tiles that do not need the user. *(Controller's call: the approved approach mentioned quieter other tiles, but dimming every tile makes the grid harder to read, and the bar plus the icon already separate the two groups. Revisit if the cue is still too weak.)*

## Approaches

- **A. Stronger tile cue only.** Smallest diff, but the user still has to scroll a long grid to find the tiles.
- **B. Tile cue plus a "Needs me" bar (chosen by the user).** The bar lists every session that needs the user, in one place, always on screen.
- **C. Collapse tiles that do not need the user to one line.** Least noise, but a large change to the gridstack layout and to terminal lifetimes.

## Design

### 1. Bar

- New component `NeedsMeBar.vue` in `dashboard/panel/`, rendered in `OrchestratorView.vue` at the top of `section.grids`, above the Pinned and Live grids, when the view is `pinned` or `live`.
- Sessions: all live sessions where `needsAttention` holds, not only those in the current view, so a session that is not pinned still shows while the Pinned view is open. The 24 h filter does not hide them.
- Order (pure helper with tests, in `dashboard/panel/needsme.ts`): waiting sessions first, longest wait first (`waitingSince`); then unseen turns, oldest turn end first (`turnEndedAt`, falling back to `lastActive`).
- Chip contents: the icon (triangle or flag), the session's identity mark, its label (ticket, name or id prefix, as the tile uses), a short title (truncated with an ellipsis, full title in `title`), and the time: "12m" for waiting, "done 5m ago" style for an unseen turn. *(Exact wording is the builder's.)*
- Chips wrap onto more lines when the panel is narrow (`flex-wrap`), never overflow sideways.
- Click on a chip runs the same path as picking the session in `Ctrl+F` search (`pickSearch`): switch to Pinned if the session is pinned, otherwise Live, select its tab, turn the 24 h filter off if it hides the session, scroll to and focus the tile. Focusing marks the turn as seen, so the chip disappears, which is the expected effect.
- The header's existing `N need you` stat stays.

### 2. Tile cue

- `PanelCell.vue` gets the icon at the start of `row1`, right after the grip: the triangle when `waitingSince !== null`, the flag when `isTurnUnseen`. The icon has an `aria-label` / `title` ("Waits for you", "Finished turn, not checked yet").
- An unseen turn also gets an outline like the waiting one, but dashed and in the `ok` colour, so the shape (solid vs dashed) tells the two apart without colour. No pulse.
- Existing badges in row 2 stay.

### 3. Icons

- Add `alert` (warning triangle with an exclamation mark) and `flag` to `dashboard/ui/icons.ts`, in the style of the existing icons.

## Constraints

- Work on branch `feat/needs-me-bar`, based on `feat/workflow-quick-wins` at 4c74f3d. No commits unless the user asks.
- The user's code style: named exports only, named arrow functions, no comments, boolean names start with `is`, smallest diff.
- The ordering helper gets vitest tests. Run `npx vitest run`, `npx vue-tsc --noEmit -p tsconfig.web.json` and `npx tsc --noEmit -p tsconfig.node.json` (its TS6307 errors pre-exist).
- Verify in the running app (build and install as in `docs/superpowers/handoff.md`).

## Left to the builder

- Exact look of the chips and the icons.
- Exact wording of the time labels.
