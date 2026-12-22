# Command panel v2 — manual checks in the running app

Run `npm run dev` with at least four live sessions. None of these checks could be run by the agents.

## Draft resolve (pending review)
1. In one of your MRs with a pending reply draft, untick and re-tick "Resolve thread". After each click, GitLab shows exactly one draft, with the matching resolve state.

## Reply to CR popup
2. With at least two of your MRs that have unresolved threads, the badge count on "Reply to CR" matches.
3. MRs where someone waits for you are ticked. MRs where your reply is last are unticked and marked "your reply is last".
4. "Start" opens `-cr` sessions. They appear in the Pinned grid. A started MR shows "session running" and cannot be started twice.

## Grid (Pinned and Live)
5. Drag a tile by its top row. Buttons in that row (key, swatch, expand, pin) still click.
6. Resize a tile from its bottom-right corner. Switch columns 3 → 2 → 1 → 3. After each, Claude Code's divider line fits on exactly one line.
7. Switch Pinned ↔ Live several times with a session that is in both views. Its terminal is never blank and has the right width.
8. Restart the app. Tile positions, sizes and column counts are restored, also for a pinned session that is closed.
9. Run `/clear` in a pinned session. Its tile keeps its place.

## Overlay and full screen
10. Press Esc in a terminal, in a tile and in the overlay. Claude is interrupted and nothing else happens.
11. `Ctrl+Shift+E` opens the overlay for the focused tile, with scrollback intact. A backdrop click does nothing. `Ctrl+Shift+E` or "Back to grid" closes it.
12. Run `/clear` inside the overlay. The overlay keeps showing the session.
13. After opening and closing the overlay, the tile can still be dragged.
14. `Ctrl+Shift+F` enters full screen. Only the grid stays: no sidebar, status bar, ticket list, header or left column. The same shortcut or the floating button leaves full screen.

## Identity and waiting tiles
15. Each tile has a distinct icon and colour. The same pair shows in the left column, the overlay and the Reply to CR rows. The palette can override the colour or icon, and ∅ goes back to automatic. The pair survives a reload.
16. A waiting session pulses amber and shows "Waits for you · N min". Clicking or typing in its terminal stops the pulse; the badge stays while it waits. A new wait pulses again. Switching away from the panel and back does not stop the pulse by itself.

## Left column
17. Sections in order: Working now, Waits for you, New CR or MR changes, Idle, Jobs, Not started (collapsed). On first run nothing lands in "New CR". Your own replies never move a session into "New CR".

## Debug Chrome
18. Restart a ticket's Chrome through Cockpit, then cover or minimise its window during a Playwright run. The test keeps running.
