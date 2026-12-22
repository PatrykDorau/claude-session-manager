# Today Board Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A full-width "Today" start page with three columns: On me, On Claude and On others.

**Architecture:** A pure `buildToday` in `src/renderer/src/dashboard/today.ts`, `TodayView.vue`, and wiring in `DashboardApp.vue`, `Sidebar.vue` and `dashboard.ts`.

**Tech Stack:** Vue 3, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-17-today-board-design.md`

## Global Constraints

- Never commit and do not install. Named exports, named arrow functions, no comments, `is` prefix on booleans, smallest diff.

## Review Focus

- `myName` is null: no MR items, and no crash.
- A ticket with only a closed (not live) session counts as "has a session" and is not listed as unstarted.
- A ticket with a working session that is also waiting in the Inbox must not appear twice in On me.
- Draft MRs by other people are not listed as "to review".

---

### Task 1: `buildToday`

**Files:** create `src/renderer/src/dashboard/today.ts`; test `test/today.test.ts`

**Interfaces:** `TodayTarget`, `TodayItem`, `buildToday(input): { onMe: TodayItem[]; onClaude: TodayItem[]; onOthers: TodayItem[] }`, as in the spec.

- [ ] **Step 1: Write the failing tests.**
  - An inbox row → onMe item with target `{ kind: 'inbox', sessionId }`.
  - Another person's MR `not-reviewed` → onMe; the same as a draft → nowhere; `reviewed` → nowhere.
  - My MR with `openThreads: 2` → onMe with detail `2 open threads`; my MR with 0 threads → onOthers.
  - `myName: null` → no MR items at all.
  - A ticket `To Do` with no session → onMe; `To Do` with a closed session → nowhere; `Rejected` with a session → onMe; `Internal testing` → onOthers; `Done` → nowhere.
  - A live `working` session → onClaude with target `{ kind: 'session', sessionId, ticket }`; an idle one → nowhere.
- [ ] **Step 2: Run** `npx vitest run test/today.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command. Expected: PASS.

### Task 2: Page and wiring

**Files:** create `src/renderer/src/dashboard/TodayView.vue`; modify `dashboard.ts` (`DashboardPage`), `Sidebar.vue` (first entry `{ page: 'today', label: 'Today', icon: 'dashboard' }`), `DashboardApp.vue`

- [ ] **Step 1: Implement.**
  - `page` defaults to `'today'`; `'today'` joins the `isHostsPage` list; `counts.today` is the On me count; `PAGE_TITLES.today = 'Today'`.
  - `TodayView` gets `items` (the `buildToday` result) and emits `open`.
  - `DashboardApp.openToday(target)`:
    - inbox → `page = 'inbox'` and `selectedInboxId = sessionId`;
    - ticket → `openTicket`;
    - mr → `openMr`;
    - session → `focusSession`.
- [ ] **Step 2: Run** `npx vue-tsc --noEmit -p tsconfig.web.json`, `npx vitest run` and `npm run build:win`. Expected: no new errors, all pass, build exit code 0.
