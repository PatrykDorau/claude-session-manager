# Cockpit — forward navigation (Alt+→) and Docs tab Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Browser-like forward navigation (Alt+→, mouse forward button, `KEY →` button) next to the existing back, and a Docs tab in the ticket view that renders the ticket folder's `.md` files.

**Architecture:** Forward is a second stack beside the existing back stack in `navhistory.ts` (pure helpers, tested), wired in `DashboardApp.vue` next to `goBack`. The Docs tab reuses the existing IPC `getTaskDocs` and `ui/DocView.vue`; a pure helper picks the selected file.

**Tech Stack:** Electron, Vue 3 `<script setup>` + TS, vitest.

**Spec:** `docs/superpowers/specs/2026-12-18-cockpit-nav-forward-design.md` (Tasks 1–2) and `docs/superpowers/specs/2026-12-18-cockpit-ticket-docs-tab-design.md` (Task 3).

## Global Constraints

- Named exports only; every arrow function assigned to a named `const`; no code comments; booleans prefixed `is`.
- Smallest diff; no reformatting or renames of untouched code; match surrounding style.
- Forward guard identical to back: not when focus is in `.xterm` or an editable target.
- Forward button title: `Forward (Alt+→)`; label `{{ nextEntryKey }} →`, shown only when a live forward entry exists.
- Docs tab: label `Docs` with the file count, after `Ticket`, shown only when the ticket folder has at least one `.md`; default file `handoff.md`, else the first; re-read on every opening of the tab; "Open folder" reuses `window.api.openTaskFolder`.
- No new dependencies; reuse `getTaskDocs` and `DocView`.
- After each task: `npm test` and `npm run typecheck` green; eslint adds no new errors on touched lines (`index.ts`, `OrchestratorView.vue` have pre-existing parse errors).
- **No commits.** Implementers only `git add -N` new files; the controller stages after review.

## Review Focus

1. **Alt+→ typed in the Claude terminal or a text field / CodeMirror** — word jump stays, no navigation — Task 1 test `isForwardKey` with `isTerminalFocused = true` → false.
2. **Back, then open another page** — forward is cleared; **back, then re-select the same page** — forward kept — Task 1 test `recordNav`.
3. **Forward target no longer exists** (ticket gone from the list) — skipped; all dead → no button — Task 1 test `takeForward`.
4. **Selected doc deleted or renamed on disk** — selection falls back to `handoff.md`/first — Task 3 test `pickDocName`.
5. **Docs tab open when the folder loses its last `.md`** (or the ticket has no folder) — tab hidden, view returns to Work — Task 3 via `availableTabs` (existing watcher at `TicketView.vue:55`).

---

### Task 1: Forward stack helpers (pure)

**Files:**
- Modify: `src/renderer/src/dashboard/navhistory.ts`
- Test: `test/navhistory.test.ts`

**Interfaces:**
- Produces (all in `navhistory.ts`):
  - `isForwardKey(e: { key: string; altKey: boolean; ctrlKey: boolean; shiftKey: boolean; metaKey: boolean }, isTerminalFocused: boolean): boolean` — `ArrowRight` + alt only, false when `isTerminalFocused`.
  - `takeForward(forward: NavEntry[], isAlive: (e: NavEntry) => boolean): { entry: NavEntry | null; forward: NavEntry[] }` — the top is the LAST element; drops dead entries from the top; returns the first live one and the stack without it; `{ entry: null, forward }` (unchanged input) when none is alive.
  - `recordNav(history: NavEntry[], forward: NavEntry[], entry: NavEntry): { history: NavEntry[]; forward: NavEntry[] }` — `history = pushEntry(history, entry)`; `forward = []` only when `pushEntry` actually added (result !== input), else the same `forward`.
  - Forward pushes reuse `pushEntry` (dedupe + `MAX_ENTRIES` cap).

- [ ] **Step 1: Write failing tests** in `test/navhistory.test.ts`:
  - `isForwardKey({key:'ArrowRight',altKey:true,ctrlKey:false,shiftKey:false,metaKey:false}, false)` → true; same with `isTerminalFocused` true → false; with `ctrlKey:true` → false; `key:'ArrowLeft'` → false.
  - `takeForward([a, b], alive)` → `{ entry: b, forward: [a] }`; `takeForward([a, b], (e) => e !== b)` → `{ entry: a, forward: [] }`; `takeForward([a], () => false)` → `{ entry: null, forward: [a] }`; `takeForward([], alive)` → `{ entry: null, forward: [] }`.
  - `recordNav([a], [b], c)` → `{ history: [a, c], forward: [] }`; `recordNav([a], [b], a)` → `{ history: [a], forward: [b] }`.
- [ ] **Step 2: Run** `npx vitest run test/navhistory.test.ts` — FAIL (not exported).
- [ ] **Step 3: Implement** the three helpers.
- [ ] **Step 4: Run** focused, `npm test`, `npm run typecheck` — PASS.

### Task 2: Forward in the dashboard

**Files:**
- Modify: `src/renderer/src/dashboard/DashboardApp.vue` (~196-260 nav code, ~492 listeners, ~542 `.backbtn`, ~770 CSS)

**Interfaces:**
- Consumes: Task 1 helpers; existing `navHistory`, `isGoingBack`, `currentEntry`, `backTarget`, `isEntryAlive`, `goBack`, `onMouseBack`, `onGlobalKey`, `openTicket`, `parseCommitKey`, `entryLabel`.
- Produces:
  - `forwardHistory = ref<NavEntry[]>([])`, `forwardTarget = computed(() => takeForward(forwardHistory.value, isEntryAlive))`, `nextEntryKey = computed(() => forwardTarget.value.entry ? entryLabel(forwardTarget.value.entry) : null)`.
  - `recordEntry` uses `recordNav` (keeps the `isGoingBack` guard).
  - `goBack`: before navigating, if `currentEntry.value` is not null, `forwardHistory.value = pushEntry(forwardHistory.value, currentEntry.value)`.
  - `goForward()`: take `forwardTarget`; if no entry return; set `isGoingBack`; `forwardHistory.value = taken.forward`; `navHistory.value = pushEntry(navHistory.value, entry)`; open the entry exactly like `goBack` does (extract the open-by-kind branch into a named `const openEntry = (entry: NavEntry): void` used by both); reset the flag on `nextTick`.
  - `onMouseBack` also handles `ev.button === 4` → `goForward()` (rename not required; keep diff small).
  - `onGlobalKey`: `isForwardKey(ev, isTypingTarget)` mirrors the back branch (no target → return without preventDefault; `preventDefault`; ignore `ev.repeat`).
  - Template: after `.backbtn`, `<button v-if="nextEntryKey" class="backbtn" title="Forward (Alt+→)" @click="goForward">{{ nextEntryKey }} →</button>`.

- [ ] **Step 1: Implement** as above.
- [ ] **Step 2: Run** `npm test`, `npm run typecheck` — PASS; eslint on `DashboardApp.vue` no new errors.
- [ ] **Step 3: Report** the manual check list for the in-app pass: back then forward returns; new page clears forward; Alt+→ in terminal moves the cursor by word; mouse forward button works.

### Task 3: Docs tab in the ticket view

**Files:**
- Create: `src/renderer/src/dashboard/tasks/taskdocs.ts`
- Modify: `src/renderer/src/dashboard/mr/mrroute.ts:3` (`TicketTab` + `'docs'`), `src/renderer/src/dashboard/tasks/TicketView.vue` (~51-56 tabs, ~228-242 files/readiness, ~672-676 nav, sections ~706-750)
- Test: `test/taskdocs.test.ts`

**Interfaces:**
- Consumes: `window.api.getTaskDocs(ticket): Promise<{ name: string; text: string }[] | null>`, `window.api.openTaskFolder(ticket)`, `ui/DocView.vue` (prop `text: string`).
- Produces:
  - `pickDocName(names: string[], current: string | null): string | null` in `taskdocs.ts` — `current` if still in `names`; else `'handoff.md'` if present (case-insensitive match, return the real name); else `names[0]`; `null` for an empty list.
  - `TicketView`: `taskDocs = ref<{ name: string; text: string }[] | null>(null)`, `selectedDoc = ref<string | null>(null)`; `loadDocs = async (): Promise<void>` sets both (via `pickDocName`); called from `loadReadiness` and by a `watch(tab, …)` when the tab becomes `'docs'`. `availableTabs` appends `'docs'` when `taskDocs.value?.length`.
  - Tab button after Ticket: `Docs` + `<span class="count">{{ taskDocs.length }}</span>`, icon `fileText`.
  - Section `v-show="tab === 'docs'"` with class `pane`: left list of file names (click selects), "Open folder" button, right `<DocView :text="…selected text…" />`.

- [ ] **Step 1: Write failing tests** `test/taskdocs.test.ts`: `pickDocName(['a.md','handoff.md'], null)` → `'handoff.md'`; `(['a.md','Handoff.md'], null)` → `'Handoff.md'`; `(['a.md','b.md'], null)` → `'a.md'`; `(['a.md','b.md'], 'b.md')` → `'b.md'`; `(['a.md','handoff.md'], 'gone.md')` → `'handoff.md'`; `([], 'x.md')` → `null`.
- [ ] **Step 2: Run** `npx vitest run test/taskdocs.test.ts` — FAIL.
- [ ] **Step 3: Implement** `taskdocs.ts`, the `TicketTab` value and the TicketView tab/section (styles matching existing panes and `.tabs` buttons).
- [ ] **Step 4: Run** focused, `npm test`, `npm run typecheck` — PASS; eslint on touched files no new errors.

### Task 4: Check in the running app

Blocked while the installed Cockpit runs (shared userData → single-instance lock). Ask the user before starting. Checklist: back → forward → back cycle with ticket, MR and commit pages; new page clears forward; Alt+→ in a focused Claude terminal moves by word, no navigation; mouse forward button; Docs tab shows `handoff.md` first, renders mermaid, refreshes after a session writes a new `.md`, disappears for a ticket without `.md`.
