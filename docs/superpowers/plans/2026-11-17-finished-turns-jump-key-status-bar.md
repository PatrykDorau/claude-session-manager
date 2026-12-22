# Finished Turns, Jump Key and Status Bar Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Notify silently when Claude finishes a turn the user is not looking at, add the global `Ctrl+Alt+Space` jump to the next Inbox session, and add a thin status bar with counts, sync times and shortcut hints.

**Architecture:** Pure decision helpers carry the rules: `isFinishedNotifiable` in `src/main/inbox.ts`, and `nextInboxId` and `statusCounts` in the renderer. The main process adds `notifyFinished`, the `viewing-session` and `inbox-next` channels, `syncedAt` on the Jira and GitLab results, and the global key. The renderer adds `StatusBar.vue` and reports the shown session.

**Tech Stack:** Electron 39, Vue 3, TypeScript, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-17-finished-turns-jump-key-status-bar-design.md`

## Global Constraints

- Never commit, and do not install. One install happens at the very end of all work.
- Named exports, named arrow functions, no comments, `is` prefix on booleans, smallest diff.
- The finished-turn notification is `silent: true` and never sends `play-alert`.
- The global key is `CommandOrControl+Alt+Space`. If registration fails, the status bar does not show its hint.

## Review Focus

- The dashboard is not open when `Ctrl+Alt+Space` is pressed: after the window loads it must still land on the Inbox with the first row selected.
- A session flips `checkout` → `working` → `checkout` (the user replied): a second notification is expected for the second finish.
- A session already in `checkout` when Cockpit starts: no notification burst at startup for old finished sessions.
- `viewing-session` is stale after the user switches page or closes the ticket: notifications must not stay suppressed for a session no longer shown.
- Sync failed with an empty previous result: the bar shows the error dot, not "never synced".

---

### Task 1: Pure helpers

**Files:**
- Modify: `src/main/inbox.ts`, `src/renderer/src/dashboard/inbox.ts`
- Create: `src/renderer/src/dashboard/statusbar.ts`
- Test: `test/inbox-main.test.ts`, `test/inbox.test.ts`, `test/statusbar.test.ts`

**Interfaces:**
- `isFinishedNotifiable(sessionId: string, view: { isFocused: boolean; viewingId: string | null }): boolean` returns false only when `isFocused` is true and `viewingId === sessionId`.
- `nextInboxId(rows: InboxRow[], currentId: string | null): string | null`.
- `statusCounts(sessions: Session[], servers: DevServer[]): { waiting: number; finished: number; working: number; servers: number }`. Only live sessions are counted. `servers` is `servers.length`.

- [ ] **Step 1: Write the failing tests.**
  - `isFinishedNotifiable`:
    - `('a', { isFocused: true, viewingId: 'a' })` → false;
    - `('a', { isFocused: false, viewingId: 'a' })` → true;
    - `('a', { isFocused: true, viewingId: 'b' })` → true.
  - `nextInboxId` with rows `a, b, c`:
    - `null` → `'a'`;
    - `'x'` → `'a'`;
    - `'a'` → `'b'`;
    - `'c'` → `'a'`;
    - empty rows → `null`.
  - `statusCounts`: live sessions with status `waiting`, `waiting`, `checkout`, `working`, plus a closed `waiting` session and 2 servers → `{ waiting: 2, finished: 1, working: 1, servers: 2 }`.
- [ ] **Step 2: Run** `npx vitest run test/inbox-main.test.ts test/inbox.test.ts test/statusbar.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the three helpers.
- [ ] **Step 4: Run** the same command. Expected: PASS.

### Task 2: Main process

**Files:** `src/main/index.ts`, `src/preload/index.ts`, `src/preload/index.d.ts`, `src/renderer/src/types.ts`

**Interfaces:**
- Consumes: `isFinishedNotifiable` (Task 1).
- Produces:
  - `MyTasks.syncedAt: number | null` and `MyMrs.syncedAt: number | null`.
  - Preload: `setViewingSession(id: string | null): void` (send `viewing-session`), `onInboxNext(cb: () => void): void` (channel `inbox-next`), `isJumpKeyReady(): boolean` (sync `get-jump-key`).

- [ ] **Step 1: Implement.**
  - In `updateAttention`, a `notifiedFinished` set works like `notifiedWaiting`. A session is notified on entering `checkout` and dropped from the set once it leaves it. The first `updateAttention` run only fills the set and notifies nothing.
  - `notifyFinished(s)` builds a body from the last assistant message of `sessionDetail(s.id)` clipped to 240 characters. Clicking calls `focusInDashboard`.
  - `syncedAt = Date.now()` at the end of `refreshMyTasks` and of the MR refresh.
  - Register `CommandOrControl+Alt+Space`. Its handler calls `openDashboard()` and then sends `inbox-next`, or stores `pendingInboxNext = true` for a window that is still loading, sent on load like `pendingFocus`.
  - Store `isJumpKeyReady` from the `register` return value.
- [ ] **Step 2: Run** `npx tsc --noEmit -p tsconfig.node.json` and `npx vitest run`. Expected: no new errors, all pass.

### Task 3: Renderer

**Files:**
- Create: `src/renderer/src/dashboard/StatusBar.vue`
- Modify: `DashboardApp.vue`, `TicketView.vue`, `MrView.vue`

- [ ] **Step 1: Implement.**
  - `TicketView` and `MrView` emit `viewing: [id: string | null]` when their `session` computed changes (immediate) and `null` on unmount. `DashboardApp` calls `window.api.setViewingSession` with:
    - the Inbox selection on the Inbox page;
    - the last `viewing` value on the Tickets and MRs pages;
    - `null` on other pages.
  - `onInboxNext` sets `page = 'inbox'` and `selectedInboxId = nextInboxId(inboxRows, selectedInbox?.sessionId ?? null)`.
  - `StatusBar.vue` sits under the main row of `DashboardApp`. The `.dash` root becomes a column with the bar as `flex: none; height: 22px`.
    - Clicking the counts opens the Inbox; clicking servers opens `hosts`.
    - Sync shows `Jira <ago(syncedAt)> · GitLab <ago(syncedAt)>`, a red dot when `error` is set (with `errorDetail` as the title), and "not synced yet" when `syncedAt` is null.
    - Hints: `Ctrl+Alt+Space` next (only when `isJumpKeyReady()`), `Ctrl+Shift+Space` show/hide, `Esc` close.
- [ ] **Step 2: Run** `npx vue-tsc --noEmit -p tsconfig.web.json`, `npx vitest run` and `npm run build:win` (unique log). Expected: no errors, all pass, build exit code 0.
