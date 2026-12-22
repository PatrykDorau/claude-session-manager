# Quick Actions Placeholders and Stages Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fill placeholders in quick actions, limit actions to stages, and allow editing a prompt before sending.

**Architecture:** A pure renderer module `quickactions.ts` holds the placeholder filling and the stage filtering. `QuickActions.vue` uses it with `values` and `stage` passed by `TicketView` and `MrView`. The store accepts `stages` on each action, and Settings edits them.

**Tech Stack:** Vue 3, TypeScript, Vitest, Electron main (store).

**Spec:** `docs/superpowers/specs/2026-11-17-quick-actions-placeholders-stages-design.md`

## Global Constraints

- Never commit and do not install.
- Named exports, named arrow functions, no comments, `is` prefix on booleans, smallest diff.
- Saved user actions are never rewritten. Only `DEFAULT_QUICK_ACTIONS` changes.

## Review Focus

- A prompt with a literal `{` that is not a placeholder (e.g. JSON in a prompt): it must stay unchanged.
- An action with an empty `stages` array, as saved by Settings after unticking all stages: it behaves like "no stages" and shows everywhere.
- Shift+click while the session is blocked (closed or in VS Code): the edit box does not open, as a normal click does not send.
- A value that itself contains `{ticket}` (e.g. a title): it is not replaced a second time.

---

### Task 1: Pure module and store

**Files:**
- Create: `src/renderer/src/quickactions.ts`
- Modify: `src/main/store.ts` (`QuickAction`, `loadQuickActions`, `DEFAULT_QUICK_ACTIONS`), `src/renderer/src/types.ts` (`QuickAction`)
- Test: `test/quickactions.test.ts`, `test/store.test.ts`

**Interfaces:**
- `PlaceholderName = 'ticket' | 'title' | 'branch' | 'worktree' | 'mr' | 'mrUrl' | 'server'`.
- `fillPrompt(prompt: string, values: Partial<Record<PlaceholderName, string | null>>): string` replaces in a single pass with `/\{(ticket|title|branch|worktree|mr|mrUrl|server)\}/g`. A missing or empty value keeps the match.
- `actionsForStage(actions: QuickAction[], stage: Stage | null): QuickAction[]`. An action with no `stages` or an empty array always passes. Otherwise it passes only when `stage !== null` and `stages.includes(stage)`.
- `PLACEHOLDERS: { name: PlaceholderName; label: string }[]`.
- `QuickAction { label: string; prompt: string; stages?: Stage[] }`.

- [ ] **Step 1: Write the failing tests.**
  - `fillPrompt('Fix {ticket} on {server}', { ticket: 'A-1', server: null })` → `'Fix A-1 on {server}'`.
  - `fillPrompt('{ticket} {ticket}', { ticket: 'A-1' })` → `'A-1 A-1'`.
  - `fillPrompt('{"a":1} {x}', { ticket: 'A-1' })` → unchanged.
  - `fillPrompt('{title}', { title: 'see {ticket}', ticket: 'A-1' })` → `'see {ticket}'`.
  - `actionsForStage` with a: no stages, b: `[]`, c: `['qa']`:
    - stage `'qa'` → `[a, b, c]`;
    - stage `'impl'` → `[a, b]`;
    - stage `null` → `[a, b]`.
  - `store.test.ts`: `quickActions: [{label:'x',prompt:'p',stages:['qa','nope']}]` loads as `[{label:'x',prompt:'p',stages:['qa']}]`; an entry without `stages` loads without the key.
- [ ] **Step 2: Run** `npx vitest run test/quickactions.test.ts test/store.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - `loadQuickActions` maps `stages` through a filter on `STAGES` and omits the key when the input has none.
  - The default "Repro in browser" prompt uses `{ticket}` for `<klucz zadania>` and `{server}` for `<adres serwera>`.
- [ ] **Step 4: Run** `npx vitest run` and `npx tsc --noEmit -p tsconfig.node.json`. Expected: pass, no new errors.

### Task 2: UI

**Files:** `src/renderer/src/dashboard/QuickActions.vue`, `TicketView.vue`, `MrView.vue`, `src/renderer/src/components/SettingsPanel.vue`

- [ ] **Step 1: Implement.**
  - `QuickActions` gets new props `values?: Partial<Record<PlaceholderName, string | null>>` and `stage?: Stage | null`.
    - `actions` becomes `[...(props.extra ?? []), ...actionsForStage(settingsActions, props.stage ?? null)]`.
    - A click sends `fillPrompt(a.prompt, props.values ?? {})`.
    - A click with Shift opens `draft` (a textarea with the filled text, **Send** / **Cancel**). It never opens when `blockedReason` is set.
  - `TicketView` passes `stage` from a new prop `stage?: Stage | null`, which `DashboardApp` sets from `tasks[selectedRow.key]?.stage ?? null`. It passes `values`:
    - `ticket: row.key`, `title: title.text`;
    - `branch: session?.gitBranch`, `worktree: session?.projectPath`;
    - `mr: mr ? '!' + mr.iid : null`, `mrUrl: mr?.url ?? mrUrl`;
    - `server: server ? 'http://localhost:' + server.port : null`.
  - `MrView` passes `stage = isMine ? (taskStage ?? 'mr') : null`, with a new prop `taskStage?: Stage | null` set by `DashboardApp` from `tasks[selectedMr.ticket]?.stage`. It passes values from the MR (`ticket`, `title`, `branch: row.sourceBranch`, `mr`, `mrUrl: row.url`, `worktree: session?.projectPath`).
  - `SettingsPanel`:
    - stage toggle chips per action, saved as `stages`;
    - a placeholder legend from `PLACEHOLDERS`;
    - `saveQuickActions` keeps `stages`.
- [ ] **Step 2: Run** `npx vue-tsc --noEmit -p tsconfig.web.json`, `npx vitest run` and `npm run build:win` (unique log). Expected: no errors, all pass, build exit code 0.
