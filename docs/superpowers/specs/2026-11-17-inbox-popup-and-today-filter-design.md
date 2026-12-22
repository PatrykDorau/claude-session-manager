# Inbox popup and "Today" list filter — design

## Intent

The Inbox page with inline answering is more than the user needs. They want a quick list of sessions that wait for them, and one click to go to where that work lives: the ticket or the MR. In the ticket and MR lists they want to see only what they worked on today, and push the items they have finished down, so they do not clutter the ones still in progress.

## Goals

1. **Inbox becomes a popup.** A click on the Inbox (bell) entry in the sidebar opens a popup anchored to it instead of switching the page.
   - Rows: live sessions in `waiting` (waiting for you) or `checkout` (turn finished), in the same order and with the same label and title as `buildInboxRows` today.
   - A click on a row closes the popup and opens the session's area:
     - ticket → the Tickets page with that ticket selected;
     - MR → the MR page with that MR selected;
     - neither → the Agent tree with that session selected (as `focusSession` does now).
   - Empty state: "Nothing waits for you". Escape and a click outside close it.
   - The sidebar badge and alert dot stay as they are.
2. **The old Inbox page goes away**: `InboxList.vue`, `InboxView.vue`, the `'inbox'` page, and its inline permission/option buttons. `inbox.ts` keeps `buildInboxRows` and `nextInboxId`. `PERMISSION_KEYS` and `optionKey` go only if nothing else uses them.
3. **Jump key** (`onInboxNext`): opens the next inbox row's area directly. It cycles through rows like `nextInboxId` does now, without opening the popup.
4. **Today board**: an inbox tile opens the session's area the same way as a popup row.
5. **"Today" checkbox** in the filter row of TicketList and MrList, remembered across restarts (`readFlag`/`writeSize`, keys `dash.todayTickets` and `dash.todayMrs`).
   - Ticket row counts as today when any of its sessions has `lastActive` at or after local midnight.
   - MR row counts as today when its session (`sessionOf` in MrList: `findMineSession` for mine, `findReviewSession` for others) has `lastActive` at or after local midnight.
6. **"Finished today" mark**, visible only while "Today" is on.
   - Each row gets a button that marks it finished for today; a second click unmarks it.
   - Marked rows leave their normal groups and appear in a collapsed "Finished today (N)" section at the bottom of the list. The section opens on click.
   - The mark expires at the end of the day by itself.
   - Storage: `localStorage` key `dash.finished` = `{ date: 'YYYY-MM-DD', keys: string[] }`. Marks from another date read as empty. Ticket keys and MR keys share the list; they cannot collide (`A-1` vs `group/proj!12`).

## Non-goals

- No answering from the popup; the user answers in the session terminal.
- No "today" based on prompts from `history.jsonl`.
- No change to how sessions get `waiting`/`checkout` status.

## Approaches

- **Popup in the renderer, marks in `localStorage` (chosen).** Smallest diff; Cockpit has one dashboard window, so per-window storage is enough.
- Marks in the main-process store like `starred`. Survives a profile reset and syncs windows, but adds IPC for no current need.
- Keep the Inbox page and add the popup next to it. The user chose to remove the page.

## Left to the builder

- Popup placement and size, matching the existing menu styling (`MenuButton.vue`, `StatusMenu.vue`).
- The icon of the "finished" button.
- A pure helper for "is today" and for the finished-mark storage, tested with Vitest; the Vue parts verified by `vue-tsc` and the build.
