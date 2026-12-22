# Flow panel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A "Flow" dashboard page that draws the task workflow parsed live from `task-workflow/SKILL.md` and places each open ticket on its stage from `handoff.md`.

**Architecture:** Pure parsers in `src/main/flow.ts` (unit-tested); `index.ts` exposes IPC `flow-state`; `FlowView.vue` renders it and is wired into `DashboardApp`/`Sidebar` like Factory.

**Tech Stack:** Electron, TypeScript, Vue 3, vitest.

**Spec:** `docs/superpowers/specs/2026-11-16-flow-panel-design.md`

## Global Constraints
- Named exports only; every arrow function assigned to a `const`; no code comments; booleans start with `is`; smallest diff.
- Do not commit.
- Skill path: `joinPath(homedir(), '.claude', 'skills', 'task-workflow', 'SKILL.md')`.
- Unparseable skill → `{ stages: [], ... , error: '<reason>' }` and the view shows the warning plus raw text; never a partial diagram.
- Refresh: on page open and every 30 s.
- Test: `npx vitest run`; typecheck: `npm run typecheck`.

## Review Focus
- Skill with the stage table missing or renamed → error + raw text, no crash.
- Stage table row "3. Plan" and "3. Implementation" share number 3 → one card "3" listing both rows.
- `Etap:` missing, `Etap: koniec`, or a number not among the stages → ticket in "Bez handoffu".
- Ticket without `handoff.md` → "Bez handoffu", no exception from `readFileSync`.
- CRLF line endings in SKILL.md / handoff.md parse the same as LF.

---

### Task 1: Parsers

**Files:** Create `src/main/flow.ts`, `test/flow.test.ts`

**Interfaces — Produces:**
```ts
export type FlowStage = { n: number; title: string; roles: { stage: string; who: string; model: string }[] }
export type FlowSkill = { stages: FlowStage[]; sizes: string[][]; risk: string[]; error: string | null }
export const parseWorkflow = (text: string): FlowSkill
export type HandoffStage = { n: number | null; stage: string; next: string; firstStep: string }
export const parseHandoffStage = (text: string): HandoffStage
```
- `stages`: numbered list items `^\d+\. \*\*<title>\*\*` give `n`/`title`; rows of the table whose header is `| Stage | Who | Model |` are grouped by the leading integer of the Stage cell into `roles` (backticks stripped). Error `'Stage table not found'` when either the list or the table is missing.
- `sizes`: rows (cells trimmed, backticks stripped) of the table whose header starts `| Size |`, header row included.
- `risk`: bullet lines under "Risk —" that start with `- **critical**`, `- **high**`, `- **low**` (markdown bold stripped).
- `parseHandoffStage`: `Etap: <stage>; następny: <next>` (the `; następny:` part optional); `n` = first integer in `<stage>` or null; `firstStep` = first `1.` item under `## Następne kroki`, else `''`. No `Etap:` line → `{ n: null, stage: '', next: '', firstStep }`.

- [ ] Tests: on a fixture copied from the current SKILL.md structure (8 list items, table with two rows numbered 3 and two numbered 5) → 8 stages, stage 3 has 2 roles, stage 2 `{ who: 'browser-recorder', model: 'Sonnet' }`; sizes has 4 rows with `['S', …]`; risk has 3 items; text without the table → `error` set and `stages: []`; CRLF variant equals LF result. Handoff: `Etap: 4. Verify — zrobione; następny: 5. Analyze` → `n: 4`, next `5. Analyze`; `Etap: koniec` → `n: null`; first step read from `## Następne kroki\n1. Run x\n2. y` → `Run x`; no Etap → `n: null`.
- [ ] Run, watch fail; implement; `npx vitest run test/flow.test.ts` → PASS.

### Task 2: IPC

**Files:** Modify `src/main/index.ts`, `src/preload/index.ts`, `src/preload/index.d.ts`, `src/renderer/src/types.ts`

**Interfaces — Produces:**
- `types.ts`: `FlowState = { skill: FlowSkill; raw: string; skillPath: string; updatedAt: number; tickets: FlowTicket[] }`, `FlowTicket = { key: string; size: 'S'|'M'|'L'|null; risk: 'low'|'high'|'critical'|null } & HandoffStage` (mirror the `flow.ts` types in `types.ts`, as other shared types do).
- `window.api.getFlow(keys: string[]): Promise<FlowState>`, `window.api.openFlowSkill(): void`.

- [ ] `flowState(keys)` in index.ts: read the skill (missing file → `error: 'SKILL.md not found'`, `raw: ''`), `updatedAt` from `statSync`; per key `findHandoff` → read text (try/catch) → `parseHandoffStage` + `parseHandoffSize`; no handoff → `n: null`, empty strings, size/risk null. `ipcMain.handle('flow-state', …)`, `ipcMain.on('flow-open-skill', () => void shell.openPath(path))`.
- [ ] `npm run typecheck` → clean.

### Task 3: FlowView

**Files:** Create `src/renderer/src/dashboard/FlowView.vue`; Modify `dashboard.ts` (`DashboardPage` + `'flow'`), `Sidebar.vue` (entry `{ page: 'flow', label: 'Flow', icon: 'flow' }` after factory), `DashboardApp.vue` (counts/alerts records gain `flow: 0` where typed; `isHostsPage` also true for `'flow'`; render `<FlowView v-if="page === 'flow'" :rows="rows" @open-ticket="openTicket" />` before FactoryView's `v-else-if` chain).

- [ ] View: header "Flow", "task-workflow · zmieniony <ago(updatedAt)>", button "Otwórz SKILL.md". Error → warning line + `<pre>` raw. Otherwise a horizontal, scrollable row of stage cards (number, title, each role `who · model`, chips of tickets with `n === stage.n`: key, `size·risk`, title attr `stage → next\nfirstStep`, click emits `open-ticket`). Below: the sizes table and the risk list; row "Bez handoffu" with the remaining keys. Risk colours: critical `var(--danger)`, high `var(--warn)`, low/none `var(--text-4)`.
- [ ] Load on mount with `rows.map(r => r.key)` and every 30 s; clear interval on unmount.
- [ ] `npm run typecheck` + `npx vitest run` → clean; build and install with the routine; report.
