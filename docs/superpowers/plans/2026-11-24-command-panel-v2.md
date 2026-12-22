# Command panel v2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Batch "Reply to CR" popup, Pinned/Live terminal grids on gridstack.js with an active-session overlay and full screen, a sectioned left column, a resolve toggle on pending drafts, and background-safe debug Chrome.

**Architecture:** Pure helpers go in `commandpanel.ts` (renderer) and `gitlab.ts` / `mractions.ts` / `serverprofile.ts` (main) and are unit-tested with vitest; Vue components stay thin. The MR list enrichment that already fetches discussions for the user's own MRs (`withThreadCounts`) is extended to count threads waiting for the user and notes by other people, so the popup and the "new CR" section need no extra requests. Gridstack is wrapped in one `PanelGrid.vue` component where Vue owns the tile list.

**Tech Stack:** Electron 39, Vue 3.5 (`<script setup>`), TypeScript, vitest, `@xterm/xterm` 6, `gridstack@14.1.0`.

**Spec:** `docs/superpowers/specs/2026-11-24-command-panel-v2-design.md`

## Global Constraints

- Named exports only; no `export default`.
- Every arrow function is assigned to a `const`.
- No comments in written code; any comment requested later starts with `// NOTE:`.
- Booleans are named with an `is` prefix.
- Smallest diff: no reformatting or renaming outside the task.
- Files keep LF line endings (the Edit tool may write CRLF; run `dos2unix` on touched files and confirm `npx eslint <files>` shows no new `prettier/prettier` warnings).
- **No commits.** Every "Commit" step below is replaced by: leave the change in the working tree and report the touched files.
- `localStorage` access is wrapped in try/catch, as `readPins` / `writePins` do.
- Esc is never intercepted by the panel. Only `Ctrl+Shift+E` (overlay) and `Ctrl+Shift+F` (full screen) are caught.
- Terminal resizes always go through `syncPtySize(entry, sessionId)` from `terminalpool.ts`.
- Build order: Task 1 → 7. Each task is shippable on its own.

## Review Focus

1. A gridstack drag, resize or column change leaves a terminal at the old column count → after each, `ClaudeTerminal` must refit and call `syncPtySize` (Task 6 test on the refit hook, manual check in Task 6 Step 7).
2. A session continued through `/clear` while it has a saved layout → its tile keeps size and position under the new id (Task 5 `followLayout` test).
3. Recreating a draft fails half-way → the reply is never lost; create-then-delete, and a failed delete is reported (Task 2 tests).
4. An MR whose discussions failed to load during enrichment → it still appears in the popup on `openThreads`, with `waitingThreads` unknown, and is checked by default (Task 3 `crCandidates` test).
5. First run with no `orch.seen` → no session lands in "New CR or MR changes" (Task 4 `isNewActivity` baseline test).

---

### Task 1: Background-safe debug Chrome

**Files:**
- Modify: `src/main/serverprofile.ts:71-78` (`chromeArgs`)
- Test: `test/serverprofile.test.ts:47` (`describe('chromeArgs')`)
- Modify (outside repo): `C:/Users/ASSET-17300/.claude/agents/browser-recorder.md`, `C:/Users/ASSET-17300/.claude/skills/run-smarttv-app/SKILL.md`, `C:/Users/ASSET-17300/.claude/skills/browser-verify/SKILL.md`

**Interfaces:**
- Produces: `chromeArgs(...)` returns the same list with three flags inserted right after `--disable-web-security`.

- [ ] **Step 1: Update the existing `chromeArgs` expectations** so every expected array has, after `'--disable-web-security'`:
```ts
'--disable-background-timer-throttling',
'--disable-backgrounding-occluded-windows',
'--disable-renderer-backgrounding',
```
- [ ] **Step 2:** `npx vitest run test/serverprofile.test.ts` → FAIL on the `chromeArgs` cases.
- [ ] **Step 3:** Add the three flags to `chromeArgs` in that position.
- [ ] **Step 4:** `npx vitest run test/serverprofile.test.ts` → PASS.
- [ ] **Step 5:** In each of the three skill/agent files, in the section where the page is first driven, add one instruction in full sentences: before driving, call `page.bringToFront()` (through `browser_run_code_unsafe` or the recorder script), and keep a single app tab per Chrome window, because an inactive tab is hidden and stops rendering even with the throttling flags. Read each file first and place the line where it fits; do not restructure the files.
- [ ] **Step 6:** Leave uncommitted; report files.

---

### Task 2: Resolve checkbox on pending drafts

**Files:**
- Modify: `src/main/mractions.ts` (near `createDraftNote` / `deleteDraftNote`, ~349-362)
- Modify: `src/main/index.ts:3864-3880` (`runReview` switch)
- Modify: `src/renderer/src/types.ts:522-523` (`MrReviewAction` union)
- Modify: `src/renderer/src/dashboard/MrDraftsBar.vue:32`
- Test: `test/mractions.test.ts`

**Interfaces:**
- Produces:
  - `MrReviewAction` gains `{ kind: 'draft-resolve'; id: number; isResolving: boolean }`.
  - `export interface DraftOps { create: (input: DraftNoteInput) => Promise<string | null>; remove: (draftId: number) => Promise<string | null> }` in `mractions.ts`.
  - `export const recreateDraft = async (ops: DraftOps, draft: { id: number; body: string; replyTo: string }, isResolving: boolean): Promise<string | null>` — returns `null` on success, else the problem text.

- [ ] **Step 1: Write failing tests** in `test/mractions.test.ts`, `describe('recreateDraft')`, with `ops` built from `vi.fn()`:
  - `creates the draft with the new flag before deleting the old one`: `create` resolves `null`, `remove` resolves `null`; result `null`; `create` called with `{ body: 'b', replyTo: 'd1', isResolving: false }`; `remove` called with `7`; `create` invocation order before `remove`.
  - `keeps the old draft when creating fails`: `create` resolves `'boom'`; result `'boom'`; `remove` not called.
  - `reports a failed delete after a successful create`: `create` → `null`, `remove` → `'nope'`; result is `'The new draft was saved but the old one could not be deleted: nope'`.
- [ ] **Step 2:** `npx vitest run test/mractions.test.ts` → FAIL (`recreateDraft` not exported).
- [ ] **Step 3:** Implement `DraftOps` and `recreateDraft` in `mractions.ts`.
- [ ] **Step 4:** `npx vitest run test/mractions.test.ts` → PASS.
- [ ] **Step 5:** Wire it:
  - Add the union member in `types.ts`.
  - In `runReview` add `case 'draft-resolve'`: look up the draft (body, replyTo) from the MR's current draft notes (the same source `parseDraftNotes` feeds), return an error string if it is missing or has no `replyTo`, else call `recreateDraft` with `create` = `(input) => createDraftNote(base, token, projectId, iid, input)` and `remove` = `(id) => deleteDraftNote(base, token, projectId, iid, id)`.
  - In `MrDraftsBar.vue`, replace the `resolves thread` span with, for drafts with `d.replyTo`, a `<label>` checkbox "Resolve thread" bound to `d.isResolving`; on change call `runReview({ kind: 'draft-resolve', id: d.id, isResolving: checked })`, disabled while `busyAction` is set. `runReview` already refreshes drafts and surfaces errors; when it reports failure the refreshed draft shows the real state, which reverts the box.
- [ ] **Step 6:** `npm run typecheck` and `npx vitest run` → both pass.
- [ ] **Step 7:** Manual: in an own MR with a pending reply, untick and re-tick the box; the GitLab draft list shows one draft with the matching resolve state each time.
- [ ] **Step 8:** Leave uncommitted; report files.

---

### Task 3: Thread counts in MR enrichment and the "Reply to CR" popup

**Files:**
- Modify: `src/renderer/src/types.ts:114-136` (`MrItem`)
- Modify: `src/main/gitlab.ts:30-36` (defaults in `parseReviewMrs`), `:155-170` (`countOpenThreads`, `withThreadCounts`), `:184-189` (`carryEnrichment`)
- Modify: `src/renderer/src/dashboard/commandpanel.ts`
- Create: `src/renderer/src/dashboard/ReplyToCrDialog.vue`
- Modify: `src/renderer/src/dashboard/OrchestratorView.vue` (header button, dialog, pinning)
- Test: `test/gitlab.test.ts`, `test/commandpanel.test.ts`

**Interfaces:**
- Consumes: `findAddressSession(sessions, { ticket, iid })` from `mrs.ts:79`; `window.api.startAddress(key): Promise<{ error: string | null; sessionId?: string }>`; `pinStarted`-style pinning in `OrchestratorView`.
- Produces:
  - `MrItem` gains `waitingThreads: number | null` (unresolved threads whose last non-system note is not by the user; `null` = unknown) and `othersNotes: number | null` (non-system notes not by the user across all discussions; `null` = unknown).
  - `export const threadCounts = (json: unknown, me: string): { openThreads: number; waitingThreads: number; othersNotes: number }` in `gitlab.ts` (`me` is the user's display name, compared with `note.author.name`, the same identity `item.author === me` uses).
  - `export interface CrCandidate { mr: MrRow; isChecked: boolean; isRunning: boolean; isMineLast: boolean }`
  - `export const crCandidates = (mrs: MrRow[], myName: string | null, sessions: Session[]): CrCandidate[]` in `commandpanel.ts`.

- [ ] **Step 1: Failing tests, `test/gitlab.test.ts`, `describe('threadCounts')`** with discussions built as `{ notes: [{ resolvable, resolved, system, author: { name } }] }`:
  - an unresolved thread whose last note is by `'Bob'` → `waitingThreads: 1`.
  - an unresolved thread whose last non-system note is by `'Me'` (a system note after it) → counts in `openThreads`, not in `waitingThreads`.
  - resolved and non-resolvable threads → not in either count.
  - `othersNotes` counts every non-system note not by `'Me'` across all discussions, resolved ones included.
  - and in `describe('carryEnrichment')`: `waitingThreads` and `othersNotes` are carried from the previous item.
- [ ] **Step 2: Failing tests, `test/commandpanel.test.ts`, `describe('crCandidates')`**:
  - only `author === myName`, `state === 'opened'`, `openThreads > 0` rows are listed, sorted by `waitingThreads` descending then `updatedAt` descending.
  - `waitingThreads > 0` → `isChecked: true`, `isMineLast: false`.
  - `waitingThreads === 0` → `isChecked: false`, `isMineLast: true`.
  - `waitingThreads === null` → `isChecked: true`, `isMineLast: false`.
  - a live address session for the MR → `isRunning: true`, `isChecked: false`; a live work session for the same ticket (not `-cr`) → `isRunning: false`.
- [ ] **Step 3:** `npx vitest run test/gitlab.test.ts test/commandpanel.test.ts` → FAIL.
- [ ] **Step 4:** Implement:
  - `MrItem` fields; `parseReviewMrs` defaults both to `null`.
  - `threadCounts`; keep `countOpenThreads` exported and make it return `threadCounts(json, '').openThreads` only if that keeps its tests green, otherwise leave it untouched.
  - `withThreadCounts` sets `openThreads`, `waitingThreads`, `othersNotes` from `threadCounts(json, me)`.
  - `carryEnrichment` also carries `waitingThreads` and `othersNotes`.
  - `crCandidates` in `commandpanel.ts`.
- [ ] **Step 5:** `npx vitest run test/gitlab.test.ts test/commandpanel.test.ts` → PASS.
- [ ] **Step 6: `ReplyToCrDialog.vue`**: props `{ mrs: MrRow[]; myName: string | null; sessions: Session[] }`, emits `close: []` and `started: [sessionIds: string[]]`.
  - Rows from `crCandidates`: checkbox (disabled when `isRunning`), project, `!iid`, title, and a summary: `"{waitingThreads} wait for you · {openThreads - waitingThreads} your reply last"`, or `"your reply is last"` when `isMineLast`, or `"{openThreads} unresolved"` when `waitingThreads` is `null`, or `"session running"` when `isRunning`.
  - "Start (N)" calls `window.api.startAddress(mr.key)` for each checked row **sequentially**, collects `sessionId`s, lists per-row errors in the dialog, emits `started` with the ids, and emits `close` only when every start succeeded.
  - Styling follows `StartJobsDialog.vue`.
- [ ] **Step 7: `OrchestratorView.vue`**: a header button `<Icon name="message" />Reply to CR` with a badge of `crCandidates(...).length`, hidden at 0; it opens the dialog. On `started`, add the ids to `pins` (skip ones already pinned) via `savePins`. The ids may belong to sessions not yet in `props.sessions`; `resolvePins` already tolerates that.
- [ ] **Step 8:** `npm run typecheck` and `npx vitest run` → pass.
- [ ] **Step 9:** Manual: with at least two own MRs with unresolved threads, the badge count matches, the default ticks match the rules, Start opens `-cr` sessions and they show in the Pinned grid.
- [ ] **Step 10:** Leave uncommitted; report files.

---

### Task 4: Sectioned left column

**Files:**
- Modify: `src/renderer/src/dashboard/commandpanel.ts`
- Modify: `src/renderer/src/dashboard/OrchestratorView.vue` (aside template and styles, ~176-300)
- Modify: the theme stylesheet that defines `--warn` / `--accent` (find with `grep -rn "\-\-warn:" src/renderer`) — add `--ok` (green) and `--cr` (purple) tokens only if absent
- Test: `test/commandpanel.test.ts`

**Interfaces:**
- Consumes: `MrItem.othersNotes` (Task 3), `mrOfSession`, `panelSessions`.
- Produces:
  - `export type SectionKey = 'working' | 'waiting' | 'new-cr' | 'idle'`
  - `export interface SeenMr { othersNotes: number; sha: string }`
  - `export const SEEN_KEY = 'orch.seen'`, `readSeen(): Record<string, SeenMr>`, `writeSeen(seen: Record<string, SeenMr>): void`
  - `export const isNewActivity = (mr: MrRow, seen: Record<string, SeenMr>, myName: string | null): boolean`
  - `export const baselineSeen = (mrs: MrRow[], seen: Record<string, SeenMr>): Record<string, SeenMr>` — adds the current values for MRs not yet in `seen`, leaves existing entries alone.
  - `export const markSeen = (mr: MrRow, seen: Record<string, SeenMr>): Record<string, SeenMr>`
  - `export const sectionOf = (session: Session, mr: MrRow | null, seen: Record<string, SeenMr>, myName: string | null): SectionKey`
  - `export const groupSections = (sessions: Session[], mrOf: (s: Session) => MrRow | null, seen: Record<string, SeenMr>, myName: string | null): { key: SectionKey; sessions: Session[] }[]` — always the four keys in order `working, waiting, new-cr, idle`, sessions inside each in `panelSessions` order.
  - `export const trackWorkingSince = (previous: Record<string, number>, sessions: Session[], now: number): Record<string, number>` — keeps the start time while a session stays `working`, sets `now` when it becomes `working`, drops it otherwise.

- [ ] **Step 1: Failing tests, `describe('sections')`**:
  - `sectionOf`: `working` → `'working'` even with new CR; `waiting` and `checkout` → `'waiting'`; idle with new activity → `'new-cr'`; idle without → `'idle'`.
  - `isNewActivity`: `othersNotes` above seen → true; equal → false; `sha` changed on an MR whose `author !== myName` → true; `sha` changed on the user's own MR → false; MR not in `seen` → false; `othersNotes === null` falls back to comparing `notes` against a seen value stored from `notes`.
  - `baselineSeen` on `{}` then `isNewActivity` → false for every MR (first-run case).
  - `markSeen` then `isNewActivity` → false.
  - `groupSections` returns the four keys in order and places each session once.
  - `trackWorkingSince`: keeps the old start across calls while `working`, resets when the session leaves and re-enters `working`.
- [ ] **Step 2:** `npx vitest run test/commandpanel.test.ts` → FAIL.
- [ ] **Step 3:** Implement the helpers. "Own push" is decided by MR authorship (`mr.author === myName`): the enrichment has no head-commit author, and on the user's own MRs pushes are theirs or their sessions'. This is the plan's call for the spec's `headAuthor`.
- [ ] **Step 4:** `npx vitest run test/commandpanel.test.ts` → PASS.
- [ ] **Step 5: Template** in `OrchestratorView.vue`:
  - Replace the flat `v-for="s in live"` with `groupSections(live, mrOf, seen, myName)`; render each non-empty section with a header: icon, label, count, collapse toggle (collapse set in `localStorage` key `orch.sections.collapsed`).
  - Labels and accents: `working` "Working now", `--ok`, pulsing dot, spinner icon, elapsed time from `trackWorkingSince` (recomputed on a 30 s interval and when `sessions` change); `waiting` "Waits for you", `--warn`, bell icon; `new-cr` "New CR or MR changes", `--cr`, message icon with `othersNotes - seen` count; `idle` "Idle", muted. Rows get a 3 px left border in the section accent.
  - A "new CR" chip on rows in any section where `isNewActivity` is true; a pin icon on pinned rows.
  - On mount and whenever `mrs` changes, `seen = baselineSeen(mrs, seen)` and persist. `openTask(s)` and `pin(s)` call `markSeen` for the session's MR and persist.
  - Jobs keep their block; "Not started" starts collapsed (`isNotStartedOpen` default `false`).
  - Icons come from `Icon.vue`'s existing set; pick the closest names.
- [ ] **Step 6:** `npm run typecheck`, `npx vitest run`, `npx eslint src/renderer/src/dashboard/OrchestratorView.vue src/renderer/src/dashboard/commandpanel.ts` → pass, no new warnings.
- [ ] **Step 7:** Leave uncommitted; report files.

---

### Task 5: Layout model (pure)

**Files:**
- Modify: `src/renderer/src/dashboard/commandpanel.ts`
- Test: `test/commandpanel.test.ts`

**Interfaces:**
- Produces:
  - `export type PanelViewKey = 'pinned' | 'live'`
  - `export interface TileLayout { x: number; y: number; w: number; h: number }`
  - `export type ViewLayout = Record<string, TileLayout>` (keyed by session id)
  - `export const layoutKey = (view: PanelViewKey): string` → `'orch.layout.pinned'` / `'orch.layout.live'`
  - `export const columnsKey = (view: PanelViewKey): string` → `'orch.columns.pinned'` / `'orch.columns.live'`
  - `export const parseLayout = (text: string): ViewLayout` — drops entries without four finite numbers.
  - `readLayout(view): ViewLayout`, `writeLayout(view, layout): void`, `readColumns(view): 1 | 2 | 3` (default `3`), `writeColumns(view, n): void`
  - `export const followLayout = (layout: ViewLayout, sessions: Session[]): ViewLayout` — rewrites each key through the `continuedAs` chain (same hop limit as `followPin`) and drops keys whose final session is not live. When two keys end on the same session, keep the one already under the final id.
  - `export const DEFAULT_TILE = { w: 1, h: 4 }` (gridstack rows; builder may tune `h`).

- [ ] **Step 1: Failing tests, `describe('layout')`**:
  - `parseLayout('{"a":{"x":0,"y":0,"w":1,"h":4},"b":{"x":"1"}}')` → only `a`; invalid JSON → `{}`.
  - `followLayout` moves `{ old: L }` to `{ new: L }` when `old.continuedAs === 'new'` and `new` is live.
  - `followLayout` drops an entry whose session is closed.
  - when both `old` (→ `new`) and `new` have entries, the result keeps `new`'s own entry.
  - `readColumns` returns `3` when storage is empty or holds a value outside 1–3.
- [ ] **Step 2:** `npx vitest run test/commandpanel.test.ts` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npx vitest run test/commandpanel.test.ts` → PASS.
- [ ] **Step 5:** Leave uncommitted; report files.

---

### Task 6: Gridstack grid with Pinned and Live views

**Files:**
- Modify: `package.json` (dependency `"gridstack": "14.1.0"`, exact)
- Create: `src/renderer/src/dashboard/PanelGrid.vue`
- Modify: `src/renderer/src/dashboard/PanelCell.vue` (remove HTML5 drag-to-reorder: `DRAG_TYPE`, `onDragStart`, `onDrop`, `isDropOn`, the `move` emit and the `draggable` attribute; add a `pin` button and an `expand` emit)
- Modify: `src/renderer/src/dashboard/ClaudeTerminal.vue` (expose `refit`)
- Modify: `src/renderer/src/dashboard/OrchestratorView.vue` (tabs, grid section)
- Modify: `src/renderer/src/dashboard/commandpanel.ts` (remove `movePin` only if nothing else uses it; otherwise leave it)

**Interfaces:**
- Consumes: Task 5 layout helpers; `pinnedSessions`, `panelSessions`; `syncPtySize`.
- Produces:
  - `ClaudeTerminal` exposes `refit: () => void` (runs `fitTerminal` immediately, bypassing the delay) alongside `takeOver` and `paste`.
  - `PanelCell` props add `isPinned: boolean`; emits add `pin: [session: Session]` and `expand: [session: Session]`; emits drop `move`. It exposes `refit` by forwarding to its `ClaudeTerminal` ref.
  - `PanelGrid.vue` props `{ view: PanelViewKey; sessions: Session[]; columns: 1 | 2 | 3; activeId: string | null }` plus the per-cell data `PanelCell` needs today (passed as functions `titleOf`, `jiraStatusOf`, `jobOf`, `lookOf`, `isPinned`, `isAutoResume`), emits `open-task`, `unpin`, `pin`, `look`, `expand` (re-emitted from cells).

- [ ] **Step 1:** `npm install gridstack@14.1.0 --save-exact`; confirm `package.json` shows `"gridstack": "14.1.0"`.
- [ ] **Step 2: `PanelGrid.vue`**:
  - Template: a `.grid-stack` root; `v-for="s in sessions"` renders `<div class="grid-stack-item" :gs-id="s.id" :gs-x :gs-y :gs-w :gs-h>` from the saved layout or `DEFAULT_TILE`, wrapping `.grid-stack-item-content` → `PanelCell`. The tile whose id equals `activeId` renders an empty placeholder instead of `PanelCell` (the cell is in the overlay).
  - `onMounted`: `GridStack.init({ column: columns, float: false, cellHeight: 60, handle: '.bar .row1', resizable: { handles: 'se' }, margin: 4 }, rootEl)`; import `gridstack/dist/gridstack.min.css`.
  - Vue owns the list: watch `sessions` ids with `flush: 'post'`; for added ids call `grid.makeWidget(el)`, for removed ids call `grid.removeWidget(el, false)` before Vue removes the node (use the previous id list to find them).
  - Watch `columns` → `grid.column(columns, 'moveScale')`, then save.
  - On `change`, `dragstop`, `resizestop`: build `ViewLayout` from `grid.save(false)` items (`id`, `x`, `y`, `w`, `h`), merge with `followLayout(readLayout(view), allSessions)`, `writeLayout(view, …)`; then call `refit()` on every affected cell (`resizestop` / `column` → all cells; `dragstop` → the moved cell).
  - `onBeforeUnmount`: `grid.destroy(false)`.
- [ ] **Step 3: `ClaudeTerminal.vue`**: add `refit` to `defineExpose`. Keep the `ResizeObserver`; `refit` covers cases where gridstack changes size without the host observer firing.
- [ ] **Step 4: `PanelCell.vue`**: remove the drag-to-reorder pieces listed above; add a pin/unpin toggle button (icon `dashboard`, title "Pin" / "Unpin") and an expand button (title "Focus this session (Ctrl+Shift+E)"); keep double-click on the title as rename.
- [ ] **Step 5: `OrchestratorView.vue`**:
  - `view` becomes `ref<'pinned' | 'live' | 'activity'>('pinned')`; tabs "Pinned", "Live", "Activity".
  - A toolbar in the grid area: column switch 3 / 2 / 1 bound to `readColumns(view)` / `writeColumns`.
  - Pinned renders `<PanelGrid view="pinned" :sessions="grid" …>`, Live renders `<PanelGrid view="live" :sessions="live" …>`. Use `v-show` per view so terminals are not remounted on tab switch; both share pooled terminals, so a session shown in both views moves its terminal element to the visible grid through `ClaudeTerminal`'s existing `onActivated`/`adopt` path — verify, and if the hidden grid steals it back, render only the active view's grid with `v-if` instead.
  - Drop the `move` handler and `movePinned`; on startup run `writeLayout('pinned', followLayout(readLayout('pinned'), props.sessions))` once, and the same for `live`.
  - Empty states: Pinned keeps today's text; Live shows "No live sessions."
- [ ] **Step 6:** `npm run typecheck`, `npx vitest run`, `npx eslint` on touched files → pass.
- [ ] **Step 7: Manual check in the running app** (`npm run dev`): with 4+ live sessions, drag a tile, resize a tile, switch 3 → 2 → 1 columns, switch Pinned ↔ Live; after each, in an affected terminal run `tput cols` inside a shell session or check that Claude Code's divider line fits the tile exactly on one line. Restart the app: layout and columns are restored. `/clear` a pinned session: its tile keeps its place.
- [ ] **Step 8:** Leave uncommitted; report files.

---

### Task 7: Active-session overlay and full screen

**Files:**
- Modify: `src/renderer/src/dashboard/OrchestratorView.vue`
- Create: `src/renderer/src/dashboard/FocusOverlay.vue`
- Modify: `src/main/index.ts` (IPC `set-full-screen`), `src/preload/index.ts` and `src/preload/index.d.ts` (`setFullScreen(isOn: boolean): void`)
- Modify: `src/renderer/src/dashboard/DashboardApp.vue` (hide app chrome while the panel is full screen)
- Modify: `src/renderer/src/dashboard/commandpanel.ts`
- Test: `test/commandpanel.test.ts`

**Interfaces:**
- Consumes: `PanelCell` (`expand` emit, `refit`), `PanelGrid` `activeId` prop (Task 6).
- Produces:
  - `export type PanelShortcut = 'focus' | 'full-screen' | null`
  - `export const panelShortcut = (e: { key: string; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; metaKey: boolean }): PanelShortcut` — `Ctrl+Shift+E` → `'focus'`, `Ctrl+Shift+F` → `'full-screen'` (key compared case-insensitively), anything else including `Escape` → `null`.
  - `OrchestratorView` emits `full-screen: [isOn: boolean]` for `DashboardApp`.
  - IPC channel `set-full-screen` (renderer → main, `ipcMain.on`), calling `BrowserWindow.fromWebContents(e.sender)?.setFullScreen(isOn)`.

- [ ] **Step 1: Failing tests, `describe('panelShortcut')`**: `Ctrl+Shift+E` and `Ctrl+Shift+e` → `'focus'`; `Ctrl+Shift+F` → `'full-screen'`; `Escape` with any modifiers → `null`; `Ctrl+E` without Shift → `null`; `Ctrl+Shift+Alt+E` → `null`.
- [ ] **Step 2:** `npx vitest run test/commandpanel.test.ts` → FAIL.
- [ ] **Step 3:** Implement `panelShortcut`.
- [ ] **Step 4:** `npx vitest run test/commandpanel.test.ts` → PASS.
- [ ] **Step 5: Overlay.** `activeId = ref<string | null>(null)` in `OrchestratorView`. `FocusOverlay.vue` props `{ session: Session }` plus the cell data; renders a dimmed backdrop (clicks on it do nothing) and a centred panel at about 85% × 85% containing a `PanelCell` and a close button (title "Back to grid (Ctrl+Shift+E)"). `PanelGrid` gets `activeId` so the slot shows a placeholder. Opening and closing move the pooled terminal through `PanelCell` mount (`showTerminalIn`), then call `refit()` on the overlay cell after open and on the grid cell after close.
- [ ] **Step 6: Shortcuts.** In `OrchestratorView` `onMounted`, `window.addEventListener('keydown', onPanelKey, { capture: true })`; remove it in `onBeforeUnmount`. `onPanelKey` uses `panelShortcut`; on a hit it calls `preventDefault()` and `stopPropagation()` so xterm does not get the key. `'focus'` toggles `activeId` between `null` and the session whose tile contains `document.activeElement` (closest `[gs-id]`), falling back to the first tile. `'full-screen'` toggles `isFullScreen`.
- [ ] **Step 7: Full screen.** `isFullScreen` hides the panel header and the aside (`v-if`), shows a small floating "Exit full screen (Ctrl+Shift+F)" button in a corner of the grid, calls `window.api.setFullScreen(isFullScreen)` and emits `full-screen`. `DashboardApp` hides its own chrome (nav, sidebars) while it is true. Leaving the panel view (unmount) turns full screen off.
- [ ] **Step 8:** `npm run typecheck`, `npx vitest run`, `npx eslint` on touched files → pass.
- [ ] **Step 9: Manual:** focus a terminal, press Esc → Claude is interrupted and nothing else happens; `Ctrl+Shift+E` opens the overlay for that tile with scrollback intact, again closes it; Claude Code's divider fits on one line in both places; `Ctrl+Shift+F` enters and leaves full screen, the window returns to its previous state.
- [ ] **Step 10:** Leave uncommitted; report files.

---

### Task 8: Session identity — icon and colour

Spec section 6 (added 2026-11-24).

**Files:**
- Modify: `src/renderer/src/dashboard/icons.ts` (add identity icons)
- Modify: `src/renderer/src/dashboard/commandpanel.ts`
- Modify: `src/renderer/src/dashboard/PanelCell.vue`, `src/renderer/src/dashboard/OrchestratorView.vue` (aside rows), `src/renderer/src/dashboard/FocusOverlay.vue`, `src/renderer/src/dashboard/ReplyToCrDialog.vue`
- Test: `test/commandpanel.test.ts`

**Interfaces:**
- Consumes: `CellLook` (`color`, `title`) from `commandpanel.ts`; `followLayout`-style `continuedAs` following (Task 5).
- Produces:
  - `export const IDENTITY_COLORS = ['#3dd68c', '#6aa9ff', '#a371f7', '#f778ba', '#f0b429', '#ff7b72', '#39c5cf', '#e8e8e8'] as const`
  - `export const IDENTITY_ICONS: IconName[]` — 12 new distinct shape icons added to `icons.ts`, Lucide-style 24×24 stroke paths: `circle`, `square`, `triangle`, `diamond`, `hexagon`, `heart`, `bolt`, `leaf`, `flame`, `moon`, `anchor`, `rocket`.
  - `export interface Identity { icon: IconName; color: string }`
  - `export const IDENTITY_KEY = 'orch.identity'`, `readIdentities(): Record<string, Identity>`, `writeIdentities(map: Record<string, Identity>): void` (try/catch)
  - `export const assignIdentities = (map: Record<string, Identity>, sessions: Session[]): Record<string, Identity>` — first rewrites keys along `continuedAs` and drops keys whose session is not live (same rules as `followLayout`); then, for each live session without an entry, in `panelSessions` order, assigns the pair: the first colour not used by any live entry, else the least-used colour; then the first icon not used by any live entry, else the least-used icon. Never changes an existing entry.
  - `CellLook` gains `icon?: IconName`; `export const identityOf = (identity: Identity, look: CellLook): Identity` — manual `look.color` / `look.icon` win.

- [ ] **Step 1: Failing tests, `describe('identity')`**:
  - three new live sessions get three different colours and three different icons.
  - an existing entry is never changed when new sessions arrive or others leave.
  - with all 8 colours taken, the 9th session gets the least-used colour.
  - an entry under `old` moves to `new` when `old.continuedAs === 'new'`; a closed session's entry is dropped.
  - `identityOf` returns the manual colour/icon when `look` has them, else the automatic ones.
- [ ] **Step 2:** `npx vitest run test/commandpanel.test.ts` → FAIL.
- [ ] **Step 3:** Add the 12 icons to `icons.ts` and implement the helpers.
- [ ] **Step 4:** `npx vitest run test/commandpanel.test.ts` → PASS.
- [ ] **Step 5: Wire.** In `OrchestratorView`, keep `identities = ref(readIdentities())`; on `sessions` change run `assignIdentities` and persist when it changed. Pass `identityOf(identities[s.id], looks[cellKey(s)] ?? {})` to:
  - `PanelCell` (new prop `identity: Identity`): icon (size 14) before the key, in the identity colour; 2 px border and a ~12% tint of the top bar in the identity colour. This replaces the current `look.color` styling (manual colour now flows through `identityOf`). The palette popover gets a row of the 12 identity icons; picking one emits `look` with `icon`.
  - left-column rows: the icon before the key and a 3 px left stripe in the identity colour. The section accent (Task 4) moves to the section header so the two colours do not fight.
  - `FocusOverlay` header and `ReplyToCrDialog` rows whose MR has a live session (look the session up with the same helper the dialog uses for `isRunning`/work sessions).
- [ ] **Step 6:** `npm run typecheck`, `npx vitest run`, `npx eslint` on touched files → pass, no new warnings.
- [ ] **Step 7:** Leave uncommitted; report files.

---

### Task 9: Waiting tiles draw attention

Spec section 7 (added 2026-11-24).

**Files:**
- Modify: `src/renderer/src/dashboard/commandpanel.ts`
- Modify: `src/renderer/src/dashboard/PanelCell.vue`
- Modify: `src/renderer/src/dashboard/OrchestratorView.vue` (owns the acknowledgement state, passes it to grids and overlay)
- Modify: `src/renderer/src/dashboard/PanelGrid.vue`, `src/renderer/src/dashboard/FocusOverlay.vue` (pass the new props through)
- Test: `test/commandpanel.test.ts`

**Interfaces:**
- Consumes: `trackWorkingSince`-style tracking (Task 4), `PanelCell` identity styling (Task 8).
- Produces:
  - `export const trackWaitingSince = (previous: Record<string, number>, sessions: Session[], now: number): Record<string, number>` — same rules as `trackWorkingSince` but for `status === 'waiting'`.
  - `export const pruneAcknowledged = (acknowledged: Set<string>, waitingSince: Record<string, number>): Set<string>` — keeps only ids that are still waiting, so a new wait pulses again.
  - `PanelCell` props add `waitingSince: number | null` and `isAcknowledged: boolean`; emits add `focused: [session: Session]` (on `focusin` inside the terminal host).
  - `export const formatWait = (ms: number): string` — `'<1 min'`, `'N min'` under an hour, `'N h M min'` above.

- [ ] **Step 1: Failing tests, `describe('waiting attention')`**:
  - `trackWaitingSince` keeps the first start while waiting, drops the id when the session leaves `waiting`, sets a new start when it comes back.
  - `pruneAcknowledged` removes ids no longer in `waitingSince` and keeps the rest.
  - `formatWait(30_000)` → `'<1 min'`; `formatWait(5 * 60_000)` → `'5 min'`; `formatWait(75 * 60_000)` → `'1 h 15 min'`.
- [ ] **Step 2:** `npx vitest run test/commandpanel.test.ts` → FAIL.
- [ ] **Step 3:** Implement the helpers.
- [ ] **Step 4:** `npx vitest run test/commandpanel.test.ts` → PASS.
- [ ] **Step 5: Wire.**
  - `OrchestratorView`: `waitingSince` updated with `trackWaitingSince` on `sessions` change and on the same 30 s tick as Task 4; `acknowledged = ref(new Set<string>())`, pruned with `pruneAcknowledged` after each update; on a cell's `focused` add its id.
  - `PanelCell`: when `waitingSince !== null`, add class `is-waiting` and show a top-bar badge (`bell` icon, "Waits for you · {formatWait(now - waitingSince)}"); when also `!isAcknowledged`, add class `is-calling` with a CSS keyframe pulsing an amber (`var(--warn)`) outer `box-shadow` about every 1.6 s. Under `@media (prefers-reduced-motion: reduce)` use a steady amber glow instead of the animation (pattern as in `AgentView.vue:285`).
  - Pass both props through `PanelGrid` and `FocusOverlay`.
- [ ] **Step 6:** `npm run typecheck`, `npx vitest run`, `npx eslint` on touched files → pass, no new warnings.
- [ ] **Step 7:** Leave uncommitted; report files.
