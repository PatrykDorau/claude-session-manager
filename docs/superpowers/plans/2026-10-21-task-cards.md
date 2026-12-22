# Task Cards, First-Prompt Tickets & Edge Dock — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ticket only from the first prompt, one card per ticket with Jira title, workflow stage and quick actions, a clearer filter button, and a dock-to-edge mode; ship as 1.5.0 and install over 1.4.0.

**Architecture:** Main process keeps scanning sessions as today, plus an incremental per-transcript stage scanner and a per-ticket task-metadata map (Jira title/status, stage, task folder, MR url, ticket-level watched/finished) sent on a new `tasks` IPC channel. The renderer groups sessions into cards with pure functions (`cards.ts`). Docking is a pure bounds module (`dock.ts`) plus main-process wiring; the optional AppBar reservation goes through `koffi` → `shell32!SHAppBarMessage`.

**Tech Stack:** Electron 39, electron-vite, Vue 3 `<script setup>`, TypeScript, Vitest, electron-builder (NSIS), koffi.

**Spec:** `docs/superpowers/specs/2026-10-21-task-cards-design.md`

## Global Constraints

- Layout stays `src/main` / `src/preload` / `src/renderer`; tests live in `test/*.test.ts` and import from `../src/...`.
- Named exports only; new arrow functions are named consts; booleans prefixed `is` in new code (existing fields like `watched`, `finished`, `dirty` keep their names); no code comments; smallest diff; never `git commit`.
- `src/main/finished.ts` contains NUL bytes — do not edit it (per-session finished for no-task sessions is unchanged).
- Branch is never displayed; it is only used for the no-task `branchDone` finished signal, taken from the session **start** (`head.gitBranch`).
- Status rank everywhere: `waiting` 0 > `working` 1 > `checkout` 2 > `idle` 3 > `closed` 4.
- Dock defaults: width 320, `dockReserve: false`, `dockOnTop: false`.
- Ticket prefix denylist when the “Ticket prefixes” setting is empty: `UTF, SHA, ISO, RFC, CVE, ES, HTTP, TLS, MD`.
- Version bump: `package.json` `1.4.0` → `1.5.0`.

## Review Focus

- First user line is hook/caveat/meta noise (`isMeta`, `<local-command-caveat>`, `<system-reminder>`, `tool_result`) → must be skipped, real first prompt used. (Task 1 test)
- First prompt contains `UTF-8` before the ticket, or only `SHA-256` → ticket is the real code / null. (Task 1 test)
- Transcript grows between scans, or is truncated/rewritten (size shrinks) → stage scan reads only new bytes; on shrink rescans from 0. A partial last line is not consumed until complete. (Task 2 test)
- Finished card (Jira Accepted) gets a new `waiting` session → card shows in Tasks, not Finished. (Task 5 test)
- Docked monitor removed / resolution changes → bar re-docks to same edge, else primary display; AppBar registration always released on undock/quit. (Task 7 test for bounds; manual check for AppBar)

---

### Task 1: Ticket from the first prompt only

**Files:**
- Modify: `src/main/ticket.ts`, `src/main/transcript.ts`, `src/main/aggregate.ts:62-85`, `src/main/scanner.ts:110`
- Test: `test/ticket.test.ts`, `test/transcript.test.ts`, `test/aggregate.test.ts`

**Interfaces:**
- Produces: `findTicket(text: string, prefixes: string[]): string | null` in `ticket.ts` (scans all matches of `/\b[A-Z][A-Z0-9]+-\d+\b/g`, returns first whose prefix is in `prefixes` when non-empty, else first not in the denylist). `branchTicket` stays (used by TicketPicker/verify). `openingTicket` is removed.
- Produces: `parseTranscriptHead` returns `firstPrompt` = first human prompt; `RawSession.openingTicket` is renamed `firstPromptTicket: string | null`, computed in `buildSessions` via `findTicket(firstPrompt, prefixes)` — `buildSessions(raw, openIds, nowMs, workingWindowMs = 8000, prefixes: string[] = [])`.
- Produces: `Session.ticket` = `findTicket(firstPrompt)`; no branch fallback, no group-count logic.

- [ ] **Step 1: Tests**
  - `findTicket('fix UTF-8 bug in SOFKRS-1234', [])` → `'SOFKRS-1234'`; `findTicket('SHA-256 only', [])` → `null`; `findTicket('ABC-1 SOFKRS-2', ['SOF'])` → `'SOFKRS-2'`.
  - `parseTranscriptHead`: lines `[{type:'user',isMeta:true,message:{content:'<local-command-caveat>x'}}, {type:'user',message:{content:[{type:'tool_result'}]}}, {type:'user',message:{content:'<system-reminder>…'}}, {type:'user',message:{content:'SOFRMPT-3769 popraw'}}]` → `firstPrompt === 'SOFRMPT-3769 popraw'`.
  - `buildSessions`: session with `gitBranch:'fix/SOFRMPT-3779-x'`, `firstPrompt:'SOFJJJ-2350 …'` → `ticket === 'SOFJJJ-2350'`; with `firstPrompt:'jakie pytanie'` → `ticket === null`; a later user message containing a code does not set the ticket.
- [ ] **Step 2:** `npx vitest run test/ticket.test.ts test/transcript.test.ts test/aggregate.test.ts` → FAIL.
- [ ] **Step 3: Implement.** Human-prompt filter in `parseTranscriptHead`: skip `o.isMeta`, `o.isCompactSummary`, content whose text starts with `<local-command-caveat>`, `<system-reminder>`, `<local-command-stdout>`, or arrays without a `text` item. In `scanner.ts:110` use `head.gitBranch ?? tail.gitBranch`. Update existing tests that relied on branch tickets.
- [ ] **Step 4:** same command → PASS; `npm test` → all green.

### Task 2: Workflow stage detection (incremental)

**Files:**
- Create: `src/main/stages.ts`
- Modify: `src/main/scanner.ts` (call stage scanner per file), `src/main/aggregate.ts` (`RawSession.stages: Stage[]`, copied to `Session.stages`), `src/renderer/src/types.ts`
- Test: `test/stages.test.ts`

**Interfaces:**
- Produces (in `types.ts`): `type Stage = 'brainstorm' | 'repro' | 'plan' | 'impl' | 'verify' | 'qa' | 'review' | 'mr'`, `const STAGES: Stage[]` in that order; `Session.stages: Stage[]`.
- Produces (in `stages.ts`): `stagesFromLine(line: string): Stage[]` (pure); `createStageScanner(): { scan: (file: string, size: number) => Promise<Stage[]> }` — keeps `Map<file, { offset, stages: Set<Stage> }>`, reads `[offset, size)`, consumes only up to the last `\n`, resets to 0 when `size < offset`.
- Signal table (verbatim from spec): `Skill` tool_use `input.skill` / slash `<command-name>/x</command-name>` + `<command-args>`:
  `superpowers:brainstorming`→brainstorm; `browser-verify` args starting `repro`→repro, `verify`→verify, `qa`→qa; `superpowers:writing-plans`→plan; `superpowers:executing-plans` | `superpowers:subagent-driven-development` | `pair-programming`→impl; `review-mr`→review; Bash tool_use whose `input.command` contains `gitlab.js mr create`→mr. Skill names match with or without leading `/`.

- [ ] **Step 1: Tests** — one `stagesFromLine` case per row above (assistant `{type:'tool_use',name:'Skill',input:{skill:'browser-verify',args:'repro krok'}}` → `['repro']`; user `<command-name>/review-mr</command-name>` → `['review']`; unrelated line → `[]`; invalid JSON → `[]`). Scanner test on a temp file: write 2 lines → scan → append 1 line + half a line → scan returns union and does not consume the half line; truncate file → scan rescans.
- [ ] **Step 2:** `npx vitest run test/stages.test.ts` → FAIL.
- [ ] **Step 3:** Implement; single scanner instance in `scanner.ts` module scope.
- [ ] **Step 4:** → PASS; `npm test` green.

### Task 3: Jira title + persisted task state

**Files:**
- Modify: `src/main/jira.ts`, `src/main/store.ts`, `src/main/index.ts` (`refreshFinishSignals`, `pushSessions`)
- Test: `test/jira.test.ts`, `test/store.test.ts`

**Interfaces:**
- Produces: `jiraApiUrl` uses `?fields=status,summary`; `fetchIssue(browseBase, token, key): Promise<{ status: string; summary: string | null } | null>` replaces `fetchIssueStatus` (update `verify-ticket` handler to use `.status`).
- Produces in `State`: `jira: Record<string, { status: string; summary: string | null }>`, `watchedTickets: string[]`, `finishedTickets: string[]`, `finishOptOutTickets: string[]`, `dock: { isDocked: boolean; edge: 'left' | 'right'; width: number; displayId: number | null; floating: { x: number; y: number; width: number; height: number } | null }`; settings `ticketPrefixes: string` (CSV, default `''`), `dockReserve: boolean` (false), `dockOnTop: boolean` (false). `loadState` defaults every new field when missing/invalid. Pure helpers `applyTicketWatched(state, ticket, on)`, `applyTicketFinished(state, ticket, on)` mirroring `applyWatched`/`applyFinished`.
- Behavior: `pushSessions` collects tickets not in `appState.jira` and fetches them immediately (debounced, one in-flight set) when a token is set; results saved to state.

- [ ] **Step 1: Tests** — `jiraApiUrl('https://jira.redge.com/browse/','X-1')` ends with `fields=status,summary`; `loadState` on old file without new fields → defaults above; `applyTicketFinished(s,'X-1',false)` puts it in `finishOptOutTickets` and removes from `finishedTickets`.
- [ ] **Step 2:** → FAIL. **Step 3:** Implement. **Step 4:** → PASS, `npm test` green.

### Task 4: Task metadata channel (folder, MR, stage, finished, watched)

**Files:**
- Create: `src/main/taskmeta.ts`
- Modify: `src/main/index.ts`, `src/preload/index.ts`, `src/preload/index.d.ts`, `src/renderer/src/types.ts`
- Test: `test/taskmeta.test.ts`

**Interfaces:**
- Produces (in `types.ts`): `interface TaskMeta { ticket: string; title: string | null; jiraStatus: string | null; stage: Stage | null; reached: Stage[]; folder: string | null; mrUrl: string | null; watched: boolean; finished: boolean }`.
- Produces (in `taskmeta.ts`, pure): `findTaskFolder(entries: { month: string; names: string[] }[], ticket: string): { month: string; name: string } | null` (prefers dir named `<TICKET>`, else file `<TICKET>.*`; newest `MM-YYYY` wins); `folderStages(names: string[]): Stage[]` (`repro*.webm`→repro, `fix*.webm`→verify, `test-case.md`→qa); `mrSearchUrl(remote: string, ticket: string): string | null` (handles `git@host:group/proj.git` and `https://host/group/proj(.git)`, returns `https://host/group/proj/-/merge_requests?scope=all&state=all&search=<TICKET>`); `taskFinished(ticket, jiraStatus, accepting, finishedTickets, optOut): boolean`.
- Main: after `pushSessions` builds sessions, compute `Record<string, TaskMeta>` (stage = highest of union of session stages + folder stages; `title` = jira summary; `finished` per `taskFinished`), send on channel `'tasks'`. Folder listing of `~/Desktop/Opis zadan` and `git remote get-url origin` per repo cached and refreshed on the 8 s interval, not every 2 s.
- New IPC (`send`): `open-task-folder(ticket)` → `shell.openPath`; `open-mr(ticket)`; `set-task-watched(ticket, on)`; `set-task-finished(ticket, on)`. Preload: `onTasks(cb)`, `openTaskFolder`, `openMr`, `setTaskWatched`, `setTaskFinished`.

- [ ] **Step 1: Tests** — `findTaskFolder([{month:'05-2026',names:['SOFKAN-3701']},{month:'09-2026',names:['SOFKAN-3701.txt']}],'SOFKAN-3701')` → `{month:'09-2026',name:'SOFKAN-3701.txt'}` (newest month wins over dir-vs-file); `mrSearchUrl('git@drm-gitlab.redlabs.pl:fo/tigo.git','X-1')` → `'https://drm-gitlab.redlabs.pl/fo/tigo/-/merge_requests?scope=all&state=all&search=X-1'`; https form same result; garbage → `null`; `folderStages(['repro.webm','fix-2.webm','test-case.md'])` → `['repro','verify','qa']`; `taskFinished` true for Jira `Accepted`, false when ticket in optOut.
- [ ] **Step 2:** → FAIL. **Step 3:** Implement + wire IPC. **Step 4:** → PASS; `npm run typecheck` clean.

### Task 5: Card grouping & ordering (renderer, pure)

**Files:**
- Create: `src/renderer/src/cards.ts`
- Modify: `src/renderer/src/sort.ts` (RANK per Global Constraints), `src/renderer/src/filter.ts` (`matchesQuery` also takes optional `title`)
- Test: `test/cards.test.ts`, `test/sort.test.ts`

**Interfaces:**
- Produces: `interface Card { ticket: string; meta: TaskMeta | null; sessions: Session[]; status: Status; lastActive: number; projects: string[]; isActive: boolean }`; `buildCards(sessions: Session[], tasks: Record<string, TaskMeta>): Card[]` (only sessions with ticket; `status` = min rank; `isActive` = any session `isLive` or status in waiting/working/checkout); `splitSections(cards, noTask: Session[]): { tasks: Card[]; noTask: Session[]; finishedCards: Card[]; finishedSessions: Session[] }` (card finished ⇔ `meta.finished && !isActive`; no-task finished ⇔ `s.finished && !s.isLive`); `sortCards(cards, mode: SortMode): Card[]` (watched first, then mode; `status` = rank → `isLive` → lastActive); `primarySession(card): Session` (rank, then isLive, then newest).
- `sortSessions` in `status` mode: watched/live first only for the No task list via new `sortNoTask(list, mode)`.

- [ ] **Step 1: Tests** — Accepted card with a `waiting` session lands in `tasks`; same card with all `closed` sessions lands in `finishedCards`; two sessions same ticket in different projects → one card, `projects` has both; `primarySession` picks `waiting` over newer `idle`; `sortCards` puts watched card above a `waiting` one; sort.test: `waiting` before `working`.
- [ ] **Step 2:** → FAIL. **Step 3:** Implement. **Step 4:** → PASS.

### Task 6: UI — TaskCard, sections, filter button, branch removal

**Files:**
- Create: `src/renderer/src/components/TaskCard.vue`, `src/renderer/src/components/StageBar.vue`
- Modify: `src/renderer/src/App.vue`, `src/renderer/src/components/SessionRow.vue` (remove branch span + `branchShort`; add prop `isCompact?: boolean` hiding project name/ticket line), `src/renderer/src/components/SettingsPanel.vue` (Ticket prefixes field)

- Card layout per spec: line 1 dot · ticket (click → `openTicket`) · Jira status pill · projects · ago; line 2 title (`meta.title` ?? cleaned first prompt of oldest session); line 3 `StageBar` (8 segments from `STAGES`, reached = filled, before current but not reached = dim, label of current underneath, tooltip lists reached); hover actions: folder (disabled when `meta.folder` null), MR (disabled when `mrUrl` null), Jira, ★ (`setTaskWatched`), finished toggle (`setTaskFinished`), expand chevron with session count. Card click → `openSession(primarySession(card))`. Expanded → `SessionRow isCompact` per session. Waiting card blinks like `.row.waiting`.
- App.vue: remove Watched section; sections Tasks (cards), No task (rows via `sortNoTask`), Finished (finished cards + sessions). Filter button: funnel icon, badge = `(search ? 1 : 0) + (statusFilter !== 'all' ? 1 : 0)`, shown even when the bar is hidden. Subscribe `onTasks`.

- [ ] **Step 1:** Implement.
- [ ] **Step 2:** `npm run typecheck` clean; `npm test` green.
- [ ] **Step 3:** `npm run dev`, screenshot: cards with Jira title and stage bar, no branch shown, filter badge appears after typing in search.

### Task 7: Dock to edge

**Files:**
- Create: `src/main/dock.ts` (pure), `src/main/appbar.ts` (koffi)
- Modify: `src/main/index.ts`, `src/preload/*`, `src/renderer/src/App.vue` (dock button), `SettingsPanel.vue` (two toggles), `package.json` (`koffi` dependency; `asarUnpack` add `node_modules/koffi/**` in `electron-builder.yml`)
- Test: `test/dock.test.ts`

**Interfaces:**
- Produces (`dock.ts`): `type Rect = { x: number; y: number; width: number; height: number }`; `nearestEdge(win: Rect, workArea: Rect): 'left' | 'right'` (window centre vs work-area centre, tie → right); `dockBounds(workArea: Rect, edge, width): Rect` (full work-area height, width clamped to `[180, workArea.width / 2]`); `pickDisplay(displays: { id: number; workArea: Rect }[], savedId: number | null, primaryId: number): { id: number; workArea: Rect }`.
- Produces (`appbar.ts`): `registerAppBar(hwnd: Buffer, edge, rect: Rect): Rect` (ABM_NEW, ABM_QUERYPOS, ABM_SETPOS; returns rect granted), `unregisterAppBar(hwnd: Buffer): void` (ABM_REMOVE). Errors are caught and logged; failure → behave as non-reserving.
- Main: IPC `toggle-dock` and push `dock-state` `{ isDocked, edge }`. Dock: save floating bounds, pick display via `screen.getDisplayMatching`, set bounds, `setAlwaysOnTop(settings.dockOnTop)`, register AppBar if `dockReserve`. While docked: `will-resize` keeps x/y/height and only accepts width (persist on `resized`); `will-move` (drag by header) → undock and restore floating size under cursor. `screen` `display-metrics-changed` / `display-removed` / `display-added` → re-dock via `pickDisplay`. Undock / app `before-quit` → `unregisterAppBar`, restore `alwaysOnTop` setting. On startup re-apply saved dock state.

- [ ] **Step 1: Tests** — `nearestEdge({x:100,...},{x:0,width:1920,...})` → left; `dockBounds({x:1920,y:0,width:1920,height:1040},'right',320)` → `{x:3520,y:0,width:320,height:1040}`; width 5000 clamps to 960; `pickDisplay` with missing saved id → primary.
- [ ] **Step 2:** → FAIL. **Step 3:** Implement. **Step 4:** → PASS; typecheck clean.
- [ ] **Step 5:** Manual in `npm run dev`: dock left/right on laptop monitor, resize width, restart keeps dock, drag header undocks; enable reserve → maximized window ends at the bar; disable/quit → space released.

### Task 8: Release build & install

- [ ] **Step 1:** Bump `package.json` version to `1.5.0`.
- [ ] **Step 2:** `npm test` green, `npm run build:win` → `dist/claude-session-switcher-1.5.0-setup.exe`.
- [ ] **Step 3:** Quit the running 1.4.0 (tray → Quit, or stop process `claude-session-switcher.exe`), run the installer silently (`/S`), launch from `%LOCALAPPDATA%\Programs\claude-session-switcher`, confirm the header shows `v1.5.0` and `state.json` settings survived.
