# Command panel polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the command panel usable for a colour-blind user (icon + letter identity mark, stage words), add `Ctrl+F` session search, unify the task tile with My tickets, split "Waits for you", show only open threads, tidy the header, and link Timesheet rows to Jira.

**Architecture:** Pure helpers live in `src/renderer/src/dashboard/commandpanel.ts` with tests in `test/commandpanel.test.ts`. New presentational components: `IdentityMark.vue`, `TaskTile.vue`, `SessionSearch.vue`. `OrchestratorView.vue`, `PanelGrid.vue`, `PanelCell.vue`, `TicketList.vue`, `FocusOverlay.vue`, `ReplyToCrDialog.vue`, `TimesheetView.vue` consume them.

**Tech Stack:** Electron 39, Vue 3.5 `<script setup>` + TypeScript, vitest, gridstack 14.1.0.

**Spec:** `docs/superpowers/specs/2026-11-24-panel-polish-design.md`

## Global Constraints

- Named exports only (no `export default`); every arrow function assigned to a named `const`; no comments in code (any added comment starts with `// NOTE:`); booleans prefixed `is`.
- Smallest diff: no reformatting or renaming of untouched code. `MrView.vue` and `Sidebar.vue` use CRLF line endings; keep each file's existing line endings.
- No `git commit`, no push. Create and edit files only with Write/Edit (no heredocs, `sed -i`, `node -e`).
- Letters are `A`–`L` (12, one per identity icon). Highlight after a search pick lasts about 2 s.
- Section order: Working now, Needs your input, Turn finished — check output, New CR or MR changes, Idle.
- Verification for every task: `npx vitest run` passes and `npm run typecheck` passes.
- The work happens in the current checkout on top of uncommitted changes from earlier features; never revert files you did not touch.

## Review Focus

- Stored identities from before this change have no `letter`: they must keep their colour and icon and get a letter, not be dropped or reshuffled (test in Task 1).
- Two live sessions must never share a letter while fewer than 13 are live (test in Task 1).
- `Ctrl+F` while focus is inside an xterm terminal must open the search, not reach the terminal; `Ctrl+F` on other dashboard pages must not be swallowed (Task 6 manual check + guard on the panel's own key handler which only listens while the panel is active).
- Search query matching an identity letter (`b`) or a lowercase key (`sofkrs-12`) finds the session (test in Task 1).
- A session moving from `waiting` to `checkout` lands in "Turn finished" and stops pulsing; collapsed state of an old `waiting` section key must not break the panel (test in Task 1).

---

### Task 1: Pure helpers — letter, sections, stage, search

**Files:**
- Modify: `src/renderer/src/dashboard/commandpanel.ts`
- Test: `test/commandpanel.test.ts`

**Interfaces:**
- Produces:
  - `IDENTITY_LETTERS: readonly string[]` = `['A','B','C','D','E','F','G','H','I','J','K','L']`
  - `Identity` becomes `{ icon: IconName; color: string; letter: string }`. `readIdentities()` keeps entries without `letter` (returns them with `letter: ''`); `assignIdentities(map, sessions)` gives every result entry with an empty letter the least-used letter among live identities, keeping its colour and icon. `identityOf(identity, look)` passes `letter` through.
  - `SectionKey = 'working' | 'needs-input' | 'turn-done' | 'new-cr' | 'idle'`; `sectionOf` returns `'needs-input'` for status `waiting`, `'turn-done'` for `checkout`; `SECTION_KEYS` in the order from Global Constraints.
  - `stageOf(session: Session | null): { label: string; icon: IconName; tone: 'working' | 'input' | 'done' | 'idle' | 'closed' }` with labels exactly: `working` → `Working`, `waiting` → `Needs input`, `checkout` → `Check output`, `idle` → `Idle`, `closed` or not live or null → `Closed`. Icons: pick five distinct existing icons from `icons.ts` (e.g. `refresh`, `bell`, `check`, `terminal`, `stop`).
  - `matchSessions(query: string, sessions: Session[], textOf: (s: Session) => string[]): Session[]` — trims and lowercases the query; empty query returns `[]`; a session matches when any string from `textOf(s)` contains the query case-insensitively; order: exact key/letter match first, then the input order.

- [ ] **Step 1: Write failing tests** in `test/commandpanel.test.ts`:
  - `assignIdentities` gives distinct letters to 3 new live sessions (`['A','B','C']` in some order, all distinct).
  - An existing map entry `{ icon: 'heart', color: '#3dd68c' }` (no letter, as read by `readIdentities` from localStorage JSON) keeps `icon: 'heart'` and `color: '#3dd68c'` and gets a non-empty letter from `IDENTITY_LETTERS`.
  - `readIdentities` keeps an entry without `letter` (localStorage stub with that JSON).
  - `sectionOf` → `'needs-input'` for `waiting`, `'turn-done'` for `checkout`; `groupSections` returns keys in the Global Constraints order.
  - `stageOf` returns the five labels above; `stageOf(null).label === 'Closed'`.
  - `matchSessions('sofkrs-12', ...)` finds the session with ticket `SOFKRS-1234`; `matchSessions('b', ...)` with `textOf` returning the letter puts the session with letter `B` first; `matchSessions('  ', ...)` returns `[]`.
  - Update any existing test that expects `'waiting'` as a section key.
- [ ] **Step 2:** `npx vitest run test/commandpanel.test.ts` → the new tests FAIL.
- [ ] **Step 3:** Implement in `commandpanel.ts`. Fix every compile error the `Identity`/`SectionKey` change causes in `.vue` files minimally (e.g. `SECTION_META` in `OrchestratorView.vue` gets entries `'needs-input': { label: 'Needs your input', icon: 'bell' }` and `'turn-done': { label: 'Turn finished — check output', icon: 'check' }`, removing `waiting`). CSS classes keyed on `in-waiting` / `.section.waiting` move to `needs-input`; `turn-done` gets a calm style (no pulse).
- [ ] **Step 4:** `npx vitest run` and `npm run typecheck` → PASS.

### Task 2: Identity mark (icon + letter) everywhere

**Files:**
- Create: `src/renderer/src/dashboard/IdentityMark.vue`
- Modify: `src/renderer/src/dashboard/icons.ts` (only if needed for silhouettes), `commandpanel.ts` (`IDENTITY_ICONS`), `PanelCell.vue`, `OrchestratorView.vue` (left column row), `FocusOverlay.vue`, `ReplyToCrDialog.vue`

**Interfaces:**
- Consumes: `Identity` with `letter` (Task 1).
- Produces: `IdentityMark` component, props `{ identity: Identity; size?: number }` (default 22). Renders a rounded square filled with `identity.color`, the icon with a bold stroke and `identity.letter`, both in dark text (`#0d1117`) for contrast; `title` = `Identity ${letter}`.

- [ ] **Step 1:** Review `IDENTITY_ICONS` so the 12 silhouettes are clearly different at 14 px. Replace `circle` and `moon` (round shapes next to `hexagon`/`heart`) with two distinct shapes, adding SVG paths to `icons.ts` only when no existing icon fits. Keep the array length 12.
- [ ] **Step 2:** Create `IdentityMark.vue` and replace the small `Icon class="id-icon"` in `PanelCell.vue`, the left-column row in `OrchestratorView.vue`, the overlay header (via `FocusOverlay.vue`/the cell it renders) and the Reply to CR rows with `<IdentityMark>`. The palette in `PanelCell.vue` stays (colour and icon overrides).
- [ ] **Step 3:** `npx vitest run` and `npm run typecheck` → PASS. Update any test that asserts the icon list.

### Task 3: Stage on the grid tile and open threads only

**Files:**
- Modify: `src/renderer/src/dashboard/PanelCell.vue`, `src/renderer/src/dashboard/OrchestratorView.vue`

**Interfaces:**
- Consumes: `stageOf` (Task 1).

- [ ] **Step 1:** In the `PanelCell.vue` tile bar, show the stage from `stageOf(session)` as icon + label, always visible, styled per `tone` (shape/icon carries the meaning, colour is secondary).
- [ ] **Step 2:** In `OrchestratorView.vue`, replace every `openThreads/notes` chip (left column, Not started ticket rows, MR rows) with a chip that shows only `openThreads`, title `Unresolved threads`, rendered only when `openThreads > 0`. Remove the left column's `status` text in favour of the stage label (Task 4 moves this row into `TaskTile`; here only replace the text with `stageOf(s).label`).
- [ ] **Step 3:** `npx vitest run` and `npm run typecheck` → PASS.

### Task 4: Shared `TaskTile`

**Files:**
- Create: `src/renderer/src/dashboard/TaskTile.vue`
- Modify: `src/renderer/src/dashboard/TicketList.vue`, `src/renderer/src/dashboard/OrchestratorView.vue`

**Interfaces:**
- Consumes: `IdentityMark` (Task 2), `stageOf` (Task 1).
- Produces: `TaskTile` with props
  `{ ticketKey: string | null; summary: string; priority?: string | null; mr: MrRow | null; session: Session | null; identity?: Identity | null; isSelected?: boolean; isPinned?: boolean }`, emits `open-mr: [key: string]`, and slots `top` (extra controls in the key row, e.g. star/finish), `chips` (extra chips) and `actions` (bottom actions row).

- [ ] **Step 1:** Build `TaskTile.vue` from the My tickets tile layout in `TicketList.vue` (card, `SessionBadge`, summary first, MR info line with open threads only, key row with priority, tag, stage label from `stageOf(session)`, identity mark when `identity` is given). Move the matching scoped CSS from `TicketList.vue` into it.
- [ ] **Step 2:** `TicketList.vue` renders `TaskTile` inside its `<article>` (or as the article, keeping drag/drop, click, keyboard select, `sel`/`needs-input`/drop classes on the list's element) and passes star/finish buttons through the `top` slot. The stage label shows for tickets with a live session.
- [ ] **Step 3:** The command panel left column renders `TaskTile` for each session row with `identity`, `isPinned`, extra chips (review project, author, Jira status, approvals, context, model) in `chips`, and the Pin / AutonomyMenu / Stop row in `actions`. Section classes (`in-<key>`, `asks`, `pinned`) and `--id-color` stay on the wrapping element.
- [ ] **Step 4:** `npx vitest run` and `npm run typecheck` → PASS.

### Task 5: Header

**Files:**
- Modify: `src/renderer/src/dashboard/OrchestratorView.vue`

- [ ] **Step 1:** Rebuild the header per spec section 2: title, segmented control `Pinned <n> | Live <n> | Activity <n>` (pinned count = grid pin count, live count = `live.length`, activity count = `askCount`, counts hidden when 0 except Live), amber pill `<n> need you` (only `waiting` sessions), then on the right "Reply to CR" (CR accent, badge) and "Start jobs…" (primary). All controls 28 px high with one radius and font. Drop the separate `N live` and `N jobs` stat spans.
- [ ] **Step 2:** `npm run typecheck` → PASS.

### Task 6: `Ctrl+F` session search

**Files:**
- Create: `src/renderer/src/dashboard/SessionSearch.vue`
- Modify: `src/renderer/src/dashboard/commandpanel.ts` (`panelShortcut` returns `'search'` for `Ctrl+F` without Shift/Alt/Meta), `OrchestratorView.vue`, `PanelGrid.vue`
- Test: `test/commandpanel.test.ts`

**Interfaces:**
- Consumes: `matchSessions`, `stageOf`, `IdentityMark`.
- Produces: `PanelGrid` exposes `reveal(sessionId: string): void` — scrolls the tile into view, adds a highlight class for 2000 ms (thick outline plus a short scale pulse) and focuses its terminal.

- [ ] **Step 1: Test** `panelShortcut({ key: 'f', ctrlKey: true, shiftKey: false, altKey: false, metaKey: false })` returns `'search'`; with `shiftKey: true` it does not return `'search'`. Run, see FAIL, implement, PASS.
- [ ] **Step 2:** `SessionSearch.vue`: props `{ sessions: Session[]; identityOf: (s: Session) => Identity; textOf: (s: Session) => string[] }`, emits `pick: [id: string]`, `close: []`. Focused input, list of up to 8 matches (identity mark, key, title, stage), ArrowUp/ArrowDown move, Enter picks, Esc closes.
- [ ] **Step 3:** In `OrchestratorView.vue`, `onPanelKey` handles `'search'` by toggling the search (not in the Activity view, not while Start jobs / Reply to CR dialogs are open). `textOf` returns ticket key, title, custom tile title, session name and identity letter. On pick: view = Pinned if the session is pinned, else Live; after `nextTick`, call the visible grid's `reveal(id)` and scroll the left-column row into view.
- [ ] **Step 4:** `npx vitest run` and `npm run typecheck` → PASS.

### Task 7: Timesheet Jira link

**Files:**
- Modify: `src/renderer/src/dashboard/TimesheetView.vue`

- [ ] **Step 1:** Next to each ticket key (not the "No ticket" row) add an icon button, title `Open in Jira`, using the existing `external` icon, calling `window.api.openTicket(key)`. The key keeps emitting `openTicket`.
- [ ] **Step 2:** `npm run typecheck` → PASS. Then run the full `npx vitest run` and `npm run build` → PASS.
