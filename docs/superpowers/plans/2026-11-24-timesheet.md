# Daily Timesheet Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Timesheet page that shows, for any day, the tickets the user paid attention to, with share % and hours on an 8 h base, editable and copyable.

**Architecture:** Main process builds attention events from Claude transcripts and from a new daily Cockpit activity log, attributes time with a 15 min cap, and serves a per-day result over IPC (cached). The renderer marks activity (terminal input, ticket/MR/code views, focus pings) and renders the page; edits live in `localStorage`. All attribution, rounding and filtering logic is pure and unit-tested.

**Tech Stack:** Electron 39, Vue 3.5, TypeScript, vitest.

**Spec:** `docs/superpowers/specs/2026-11-24-timesheet-design.md`

## Global Constraints

- Named exports only; every arrow function (callbacks included) assigned to a named `const`; no comments in code; booleans prefixed `is`.
- Smallest diff; do not reformat untouched lines; keep line endings; eslint warning counts on touched files must not grow.
- **No commits.** Every "Commit" step means: leave changes in the working tree and report the files.
- Cap between events: **15 minutes**. Base: **8 h** (setting `timesheetHours`, default `8`). Rounding step: **0.25 h**, largest-remainder so rounded hours sum to the base.
- Day boundary: local midnight; intervals crossing midnight are clipped.
- Activity log: `activity/YYYY-MM-DD.jsonl` under `app.getPath('userData')`; at most one mark per ticket per **30 s**; focus ping every **60 s**; files older than **90 days** deleted on start.
- Cache: today's result at most every **60 s**; past days until restart or explicit refresh.
- Nothing is written to Jira.

## Review Focus

1. A day with no events at all → page shows an empty state, no division by zero, copy yields an empty string (Task 1 test `attribute([])`, Task 5 test).
2. Transcript entries from subagents/sidechains or meta/compact summaries → never counted (Task 1 `isAttentionEntry` tests).
3. Total attention so small that rounding gives every row 0 h → largest remainder still assigns the 8 h base across rows (Task 1 `roundHours` test with tiny shares).
4. Malformed or partially written lines in an activity file (app crashed mid-write) → skipped, rest of the day still loads (Task 2 `parseActivity` test).
5. Event timestamps before the day start (a session spanning midnight) → clipped, not counted twice across days (Task 1 `attribute` clipping test).

---

### Task 1: Attribution core (pure)

**Files:**
- Create: `src/main/timesheet.ts`
- Test: `test/timesheet.test.ts`

**Interfaces:**
- Consumes: `ticketOfEntry(entry, home)` from `src/main/insights.ts`.
- Produces:
  - `export interface AttentionEvent { at: number; ticket: string | null; source: 'transcript' | 'cockpit' }`
  - `export interface TicketTime { ticket: string | null; minutes: number; share: number; hours: number }`
  - `export interface DayResult { day: string; totalMinutes: number; baseHours: number; rows: TicketTime[]; strip: { ticket: string | null; from: number; to: number }[] }`
  - `export const CAP_MS = 15 * 60_000`
  - `export const dayBounds = (day: string): { start: number; end: number }` — local midnight to next local midnight for `YYYY-MM-DD`.
  - `export const isAttentionEntry = (entry: Record<string, unknown>, askToolIds: Set<string>): boolean`
  - `export const askToolIdsOf = (entries: Record<string, unknown>[]): Set<string>` — ids of `tool_use` blocks named `AskUserQuestion`.
  - `export const transcriptEvents = (entries: Record<string, unknown>[], home: string, bounds: { start: number; end: number }): AttentionEvent[]`
  - `export const attribute = (events: AttentionEvent[], bounds: { start: number; end: number }, capMs: number): { minutes: Map<string | null, number>; strip: DayResult['strip'] }`
  - `export const roundHours = (shares: { ticket: string | null; share: number }[], baseHours: number, step: number): Map<string | null, number>`
  - `export const buildDay = (day: string, events: AttentionEvent[], baseHours: number): DayResult` — rows sorted by minutes desc.

- [ ] **Step 1: Failing tests** in `test/timesheet.test.ts`:
  - `isAttentionEntry`: `{ type: 'user', message: { content: 'hi' } }` → true; text-block content → true; `isMeta`, `isCompactSummary`, `isSidechain` → false; a `tool_result` whose `tool_use_id` is in `askToolIds` → true; any other `tool_result` → false; content starting with `<command-` or `<local-command-` or `Caveat:` → false; `type: 'assistant'` → false.
  - `transcriptEvents` keeps only entries inside the bounds, maps `timestamp` to `at`, ticket via `ticketOfEntry`, `source: 'transcript'`.
  - `attribute`: events A@0, A@5min, B@10min, B@40min with cap 15 → A gets 5 + 5 = 10 min; B gets min(30, 15) + 15 (last event) = 30 min; assert A = 10, B = 30.
  - `attribute` clips an interval at `bounds.end` and ignores events before `bounds.start`.
  - `attribute([])` → empty map, empty strip.
  - `roundHours` with shares 0.5/0.3/0.2 and base 8, step 0.25 → 4 / 2.5 / 1.5 (sum 8); with shares 0.34/0.33/0.33 → sum exactly 8 and each a multiple of 0.25; with ten equal shares of 0.1 → sum 8.
  - `buildDay` with no events → `totalMinutes: 0`, `rows: []`.
- [ ] **Step 2:** `npx vitest run test/timesheet.test.ts` → FAIL (module missing).
- [ ] **Step 3:** Implement `src/main/timesheet.ts`.
- [ ] **Step 4:** `npx vitest run test/timesheet.test.ts` → PASS.
- [ ] **Step 5:** Leave uncommitted; report files.

---

### Task 2: Activity log (main)

**Files:**
- Create: `src/main/activitylog.ts`
- Modify: `src/main/index.ts` (IPC `activity-mark`, prune on start), `src/preload/index.ts`, `src/preload/index.d.ts`
- Test: `test/activitylog.test.ts`

**Interfaces:**
- Consumes: `AttentionEvent` (Task 1).
- Produces:
  - `export const ACTIVITY_THROTTLE_MS = 30_000`, `export const ACTIVITY_KEEP_DAYS = 90`
  - `export const activityFile = (dir: string, day: string): string` → `join(dir, 'activity', `${day}.jsonl`)`
  - `export const parseActivity = (text: string): AttentionEvent[]` — one JSON object `{ at, ticket }` per line; malformed lines skipped; `source: 'cockpit'`.
  - `export const createActivityLog = (dir: string, now: () => number, append: (file: string, line: string) => void) => { mark: (ticket: string | null) => void }` — throttles per ticket (key `ticket ?? ''`) to one write per `ACTIVITY_THROTTLE_MS`, writes to the file of the local day of `now()`.
  - `export const staleActivityFiles = (names: string[], today: string, keepDays: number): string[]`
  - IPC: `ipcMain.on('activity-mark', (_e, ticket: string | null) => log.mark(ticket))`; preload `markActivity: (ticket: string | null) => void`.

- [ ] **Step 1: Failing tests**: `parseActivity` skips a truncated last line and blank lines; `createActivityLog` writes the first mark, drops a second mark for the same ticket within 30 s, writes a mark for another ticket, writes again after 30 s; a mark at 23:59:50 and one at 00:00:10 go to two different day files; `staleActivityFiles` returns names older than 90 days and ignores non-matching names.
- [ ] **Step 2:** `npx vitest run test/activitylog.test.ts` → FAIL.
- [ ] **Step 3:** Implement; wire the IPC with `appendFileSync` (create the `activity` dir if missing) and delete stale files once on app ready.
- [ ] **Step 4:** `npx vitest run test/activitylog.test.ts` → PASS; `npm run typecheck` → clean.
- [ ] **Step 5:** Leave uncommitted; report files.

---

### Task 3: Day result over IPC (main) and the setting

**Files:**
- Modify: `src/main/index.ts` (IPC `timesheet-day`), `src/main/store.ts` (`Settings.timesheetHours`), `src/preload/index.ts`, `src/preload/index.d.ts`
- Modify: `src/main/timesheet.ts` (add the cache helper)
- Test: `test/timesheet.test.ts`, `test/store.test.ts` if settings parsing is tested there

**Interfaces:**
- Consumes: Task 1 (`dayBounds`, `askToolIdsOf`, `transcriptEvents`, `buildDay`), Task 2 (`activityFile`, `parseActivity`); the transcript directory listing pattern of `recentTranscripts` in `src/main/insights.ts:686` (reuse or export it rather than duplicating).
- Produces:
  - `Settings.timesheetHours: number` (default `8`, accepted range 1–24, otherwise default).
  - `export const isDayCacheFresh = (cachedAt: number | null, day: string, today: string, now: number, isForced: boolean): boolean` — past day: fresh whenever cached and not forced; today: fresh within 60 s.
  - IPC `ipcMain.handle('timesheet-day', (_e, day: string, isForced: boolean) => Promise<DayResult>)`; preload `getTimesheetDay: (day: string, isForced?: boolean) => Promise<DayResult>`.
  - Reading: transcript files with `mtimeMs >= start` (streamed line by line, async), entries parsed with try/catch, then `transcriptEvents`; plus `parseActivity` of that day's activity file if it exists; merged and passed to `buildDay(day, events, settings.timesheetHours)`.

- [ ] **Step 1: Failing tests**: `isDayCacheFresh` cases (past day cached → fresh; past day forced → not fresh; today cached 30 s ago → fresh; today cached 90 s ago → not fresh; never cached → not fresh); settings parsing defaults `timesheetHours` to 8 for missing, 0 and 30.
- [ ] **Step 2:** run the focused tests → FAIL.
- [ ] **Step 3:** Implement helper, setting and IPC (async file reads; do not block the main thread with sync reads of large transcripts).
- [ ] **Step 4:** focused tests → PASS; `npm run typecheck` → clean.
- [ ] **Step 5:** Leave uncommitted; report files.

---

### Task 4: Activity marks from the renderer

**Files:**
- Create: `src/renderer/src/dashboard/activity.ts`
- Modify: `src/renderer/src/dashboard/PanelCell.vue` (terminal input), the session terminal outside the grid if it has its own host (find where `ClaudeTerminal` is rendered for a single session view), the ticket view, the MR view (`MrView.vue`) and the code view (`CodeView.vue`) — open/focus marks; `src/renderer/src/dashboard/DashboardApp.vue` (focus ping)
- Test: `test/activity.test.ts`

**Interfaces:**
- Consumes: preload `markActivity` (Task 2).
- Produces:
  - `export const FOCUS_PING_MS = 60_000`
  - `export const surfaceTicket = (surface: { kind: 'session'; ticket: string | null } | { kind: 'ticket'; key: string } | { kind: 'mr'; ticket: string | null } | { kind: 'code'; ticket: string | null } | null): string | null | undefined` — `undefined` means "no surface, do not ping".
  - `export const startFocusPing = (current: () => Parameters<typeof surfaceTicket>[0], isFocused: () => boolean, mark: (ticket: string | null) => void, every: number): () => void` — returns a stop function; pings only while `isFocused()` and a surface exists.

- [ ] **Step 1: Failing tests** (fake timers): `surfaceTicket` per kind (session with/without ticket, ticket view, MR with `ticket`, code, null → undefined); `startFocusPing` marks every 60 s while focused with a surface, does nothing while unfocused or with no surface, stops after the returned stop function.
- [ ] **Step 2:** `npx vitest run test/activity.test.ts` → FAIL.
- [ ] **Step 3:** Implement `activity.ts`; wire marks: terminal `pointerdown`/`keydown` (capture) → `markActivity(session.ticket)`; ticket view mount/activation → its key; MR view mount/activation → `row.ticket`; code view file open → the ticket of the session/worktree it shows; `DashboardApp` starts one focus ping using the current page's surface and `document.hasFocus()`, stopped on unmount. Throttling lives in main (Task 2); do not throttle again here.
- [ ] **Step 4:** `npx vitest run test/activity.test.ts` → PASS; `npm run typecheck` → clean.
- [ ] **Step 5:** Leave uncommitted; report files.

---

### Task 5: Timesheet page

**Files:**
- Create: `src/renderer/src/dashboard/timesheet.ts`, `src/renderer/src/dashboard/TimesheetView.vue`
- Modify: `src/renderer/src/dashboard/dashboard.ts` (`DashboardPage` adds `'timesheet'`), `src/renderer/src/dashboard/Sidebar.vue` (entry after Insights: label `Timesheet`, an existing icon such as `gauge`), `src/renderer/src/dashboard/DashboardApp.vue` (render the page, full width like `insights`), the settings screen that edits `Settings` (number input for `timesheetHours`)
- Test: `test/timesheetview.test.ts`

**Interfaces:**
- Consumes: `DayResult`, `TicketTime` (Task 1) via preload `getTimesheetDay` (Task 3); tickets already in the renderer plus preload `getTicketDetail(key)` for missing titles; session identity colours (`readIdentities`, `identityOf` in `commandpanel.ts`) for the strip when a session of the ticket is known.
- Produces:
  - `export interface DayEdits { hours: Record<string, number>; moves: Record<string, string>; added: string[] }` — keys are ticket keys, `''` for "No ticket"; `moves['']` is the ticket the No-ticket hours go to.
  - `export const editsKey = (day: string): string` → `timesheet.edits.${day}`; `readEdits(day)`, `writeEdits(day, edits)` (try/catch).
  - `export const applyEdits = (rows: TicketTime[], edits: DayEdits): { ticket: string | null; hours: number; isEdited: boolean }[]` — moved No-ticket hours are added to the target row (created if absent); added keys appear with 0 h unless edited.
  - `export const copyText = (rows: { ticket: string | null; hours: number }[], titleOf: (key: string) => string): string` — lines `KEY\thours\ttitle`, hours with up to 2 decimals and a dot, rows with 0 h omitted, No-ticket row as `-\thours\tNo ticket`.
  - `export const shiftDay = (day: string, delta: number): string`

- [ ] **Step 1: Failing tests**: `applyEdits` (edited hours override; No-ticket moved into an existing row adds hours; moved into a new key creates the row; added key with 0 h); `copyText` (tab-separated lines, 0 h omitted, No-ticket formatting, empty input → `''`); `shiftDay` across month and year ends.
- [ ] **Step 2:** `npx vitest run test/timesheetview.test.ts` → FAIL.
- [ ] **Step 3:** Implement helpers and `TimesheetView.vue`:
  - Header: previous/next day buttons, date input (default today), "N h M min of activity", base hours, Refresh (calls `getTimesheetDay(day, true)`), Copy (writes `copyText` to the clipboard), Reset edits.
  - Day strip of coloured blocks from `DayResult.strip`.
  - Table sorted by share: key (opens the ticket view via the existing open-ticket path), title, status, share %, editable hours (`step="0.25"`), bar; No-ticket row with a ticket picker (today's rows plus the user's assigned tickets) writing `moves['']`; "Add row" input for a ticket key.
  - Footer: edited sum vs base, highlighted when they differ.
  - Empty state when `totalMinutes === 0`.
- [ ] **Step 4:** `npx vitest run test/timesheetview.test.ts` → PASS; `npm run typecheck`, `npx vitest run`, `npm run build` → pass.
- [ ] **Step 5:** Manual (for the user): open Timesheet for today and yesterday; the shares match what they remember; edit, move No-ticket hours, copy and paste into a spreadsheet.
- [ ] **Step 6:** Leave uncommitted; report files.
