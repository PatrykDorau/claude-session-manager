# Inbox Popup and Today Filter Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the Inbox page with a popup that opens the session's ticket, MR or agent tree. Add a remembered "Today" filter to the ticket and MR lists, with a per-day "Finished today" section.

**Architecture:**
- Pure helpers live in `src/renderer/src/dashboard/workday.ts`.
- New component `InboxPopup.vue`.
- Wiring in `DashboardApp.vue`, `TicketList.vue` and `MrList.vue`.
- `InboxList.vue` and `InboxView.vue` are deleted.

**Tech Stack:** Vue 3, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-17-inbox-popup-and-today-filter-design.md`

## Global Constraints

- Never commit.
- Named exports and named arrow functions.
- No comments.
- `is` prefix on booleans.
- Smallest diff.

## Review Focus

- **Persisted page:** if a page of `'inbox'` was saved from an older version, the app must not open on an empty page.
- **Session that left the inbox:** the jump key or a Today tile pointing at a session that is no longer in the inbox falls back to `focusSession`.
- **Finished marks from yesterday:** stored marks with an old date read as empty.
- **Sessions active yesterday only:** a row whose sessions were all last active before local midnight is hidden while "Today" is on.
- **MR without a matching session:** the row is never counted as today.

---

### Task 1: `workday.ts`

**Files:**
- Create `src/renderer/src/dashboard/workday.ts`.
- Test `test/workday.test.ts`.

**Produces:**
- `dayKey(at: number): string` returns the local date as `YYYY-MM-DD`.
- `isActiveToday(sessions: (Session | undefined)[], now: number): boolean` is true when some session's `lastActive` is at or after local midnight of `now`.
- `readFinished(raw: string | null, now: number): string[]` returns the stored `keys` only when the stored `date` equals `dayKey(now)`. It returns `[]` for invalid JSON or null.
- `finishedJson(keys: string[], now: number): string`.
- `toggleFinished(keys: string[], key: string): string[]` adds the key when absent and removes it when present.

- [ ] **Step 1:** Write tests for each function. Cover:
  - `isActiveToday`: midnight boundary, 23:59 the day before, `undefined` entries;
  - `readFinished`: stale date, garbage input, a round trip with `finishedJson`;
  - `toggleFinished`: add, then remove.
- [ ] **Step 2:** Run `npx vitest run test/workday.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the same command. Expected: PASS.

### Task 2: Inbox popup

**Files:**
- Create `InboxPopup.vue`.
- Modify `DashboardApp.vue`.
- Delete `InboxList.vue` and `InboxView.vue`.

**`InboxPopup.vue`**
- Props: `rows: InboxRow[]`.
- Emits: `open(row)` and `close`.
- Layout: a fixed panel next to the sidebar rail, over a transparent backdrop. A click on the backdrop emits `close`, and so does Escape (via `useEscapeClose`).
- Each row shows: a status dot (waiting or turn finished), the label, the title, and `ago(since)`.
- Empty text: "Nothing waits for you".

**`DashboardApp.vue`**
- Remove the inbox page code: `isInboxPage`, `selectedInboxId`, `selectedInbox`, and the InboxList/InboxView template blocks.
- Add `isInboxOpen`.
- `selectPage('inbox')` and `openPage('inbox')` toggle the popup and do not change `page`.
- Add `openInboxRow(row)`:
  1. close the popup;
  2. show the list if it is hidden;
  3. when the row has `mrKey`, run `openMr`; otherwise run `focusSession` (a ticket opens the ticket, no ticket opens the tree), and call `loadTree()` when the target is the tree.
- `jumpToNext`: pick the row with `nextInboxId(rows, lastJumpId)`, then `openInboxRow`.
- `openToday` with an inbox target: use `openInboxRow` when the row exists; otherwise keep the current fallback.
- A saved `'inbox'` page loads as `'today'`.
- Before deleting the old components, keep `PERMISSION_KEYS` and `optionKey` in `inbox.ts`, because `test/inbox-main.test.ts` uses them.

- [ ] **Step 1:** Implement.
- [ ] **Step 2:** Run `npx vue-tsc --noEmit -p tsconfig.web.json`. Expected: no errors.

### Task 3: Today filter and Finished today

**Files:** modify `TicketList.vue` and `MrList.vue`.

**Shared behaviour in both lists**
- A filter-row checkbox "Today", backed by `isTodayOnly`, which is persisted with `readFlag` and `writeSize`. Keys: `dash.todayTickets` and `dash.todayMrs`.
- `finished` is a ref filled from `readFinished(localStorage dash.finished)`. `toggleFinish(key)` writes the change back with `finishedJson`, wrapped in try/catch.
- While "Today" is on:
  - rows are filtered to the ones active today (rules below);
  - finished rows are taken out of their groups and placed in a last group, `{ key: 'finished', label/title: 'Finished today' }`;
  - that group is collapsed until its header is clicked, the same way as the `outside` lane;
  - each row gets a check button that toggles its finished mark.
- While "Today" is off, nothing changes.

**When a row counts as active today**
- TicketList: `isActiveToday(r.sessions, Date.now())`.
- MrList: `isActiveToday([sessionOf(r)], Date.now())`.

- [ ] **Step 1:** Implement.
- [ ] **Step 2:** Run `npx vue-tsc --noEmit -p tsconfig.web.json`, `npx vitest run` and `npm run build:win`. Expected: no new errors, all tests pass, and the build exits with code 0.
