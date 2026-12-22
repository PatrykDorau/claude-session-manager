# Cockpit — forward navigation (Alt+→)

## Intent
The dashboard already goes back between ticket, MR and commit pages (`← KEY` button, Alt+←, mouse back button). The user wants the matching way forward after going back.

## Today
- `src/renderer/src/dashboard/navhistory.ts` keeps one back stack (`pushEntry`, `popEntry`, `isBackKey`, `entryLabel`, `MAX_ENTRIES = 50`).
- `DashboardApp.vue` records the current entry on every page change (`watch(currentEntry, recordEntry)`, skipped while `isGoingBack`), goes back in `goBack`, handles Alt+← in `onGlobalKey` (capture `keydown`) and mouse button 3 in `onMouseBack`, and shows `← {{ previousEntryKey }}` in `.colhead`.
- `isBackKey` refuses Alt+← when focus is in a terminal (`.xterm`) or an editable target, because there Alt+arrows move by word.

## Goals
- Forward works like a browser: going back puts the page you left on a forward stack; going forward takes from it; any new navigation (not back/forward) clears it.
- Alt+→ and the mouse forward button (button 4) go forward, with the same guard as Alt+← (not in a terminal, not in an editable field).
- A button `{{ nextEntryKey }} →` next to `← KEY`, shown only when there is somewhere to go forward. Title: "Forward (Alt+→)".
- Forward skips dead entries the same way back does (`isEntryAlive`).

## Non-goals
- No change to what counts as an entry (ticket, MR, commit) or to the back behaviour.
- No persistence across restarts.

## Approaches
- **Two stacks (chosen by the user)**: keep the back stack, add a forward stack; pure helpers in `navhistory.ts` (e.g. `isForwardKey`, a step that moves entries between the stacks), tested in `test/navhistory.test.ts`. Smallest change to existing code.
- One list with a cursor: same behaviour, rewrites `pushEntry`/`popEntry` and their callers — larger diff, rejected.

## Constraints
- Named exports, named arrow consts, no comments, `is` booleans, smallest diff; no commits.
- `npm test` and `npm run typecheck` green.

## Left to the builder
- Exact helper names and how `goBack`/`goForward` share the open-entry code in `DashboardApp.vue`.
- Forward stack cap (reuse `MAX_ENTRIES`).
