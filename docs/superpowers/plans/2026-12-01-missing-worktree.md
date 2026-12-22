# Missing Worktree Restore Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When a session's folder is gone, Cockpit says so (path, branch, restore source), marks such sessions in the tab bar and "Older sessions…", and restores the worktree with one click instead of failing with `spawn …claude.exe ENOENT`.

**Architecture:** Pure decision logic (repo root from a worktree path, restore source, `git worktree add` arguments, user-facing texts) lives in small tested modules. `openTerminalNow` refuses to spawn into a missing folder and returns a structured `missingFolder` result. A new IPC `terminal-restore-worktree` runs `git worktree prune` + `git worktree add` + `linkNodeModules`, after which the renderer opens the terminal again.

**Tech Stack:** Electron (main + preload), Vue 3 renderer, TypeScript, vitest.

**Spec:** `docs/superpowers/specs/2026-12-01-missing-worktree-design.md`

## Global Constraints

- Work in the main checkout on `fix/session-tabs-and-forks`; do not touch the staged changes already there.
- Never run `git commit` or `git push`. Every task ends with the changes left in the working tree.
- Named exports only; every arrow function assigned to a named `const`; no new comments; booleans start with `is`.
- Restore source order: local branch → `origin/<branch>` → `origin/develop` as detached HEAD.
- Restore only for paths of the form `<repo>/.claude/worktrees/<name>`; anything else gets a message and no button.
- `git worktree prune` runs before `git worktree add`.
- No automatic restore; no dev server or Chrome start after a restore.
- After every task: `npm test`, `npm run typecheck`, `npm run lint` pass.

## Review Focus

1. Windows paths with backslashes (`C:\…\.claude\worktrees\SOFRMPT-3868`) and with forward slashes must both resolve the repo root — tested in Task 1.
2. `gitBranch` that is `null`, empty or `HEAD` (detached session) counts as no branch and falls through to `origin/develop` — tested in Task 1.
3. Branch names with slashes (`feat/SOFRMPT-3868-progressive-seek-on-hold`) produce valid refs and args — tested in Task 1.
4. Clicking restore when the folder already exists (double click, restored meanwhile) does not call git and just reports success — Task 3 guard, checked in Task 5.
5. `git worktree add` failing (branch checked out in another worktree) shows git's own stderr in the tab, not a generic text — Task 3, checked in Task 5.

---

### Task 1: Restore decision logic

**Files:**
- Create: `src/main/restore.ts`
- Modify: `src/renderer/src/types.ts` (add types below)
- Test: `test/restore.test.ts`

**Interfaces:**
- Produces (in `types.ts`):
  - `export type RestoreSource = { kind: 'local'; branch: string } | { kind: 'origin'; branch: string } | { kind: 'develop' } | { kind: 'none' }`
  - `export interface MissingFolder { path: string; repo: string | null; branch: string | null; source: RestoreSource }`
- Produces (in `restore.ts`):
  - `worktreeRepoRoot(path: string): string | null` — the part before `\.claude\worktrees\<name>` or `/.claude/worktrees/<name>` (exactly one segment after `worktrees`, trailing separator allowed), in the input's own separators; `null` otherwise.
  - `branchOf(gitBranch: string | null): string | null` — `null` for `null`, `''`, `'HEAD'`.
  - `pickRestoreSource(branch: string | null, refs: { isLocal: boolean; isOrigin: boolean; isDevelop: boolean }): RestoreSource`
  - `worktreeAddArgs(path: string, source: RestoreSource): string[] | null`

- [ ] **Step 1: Write the failing tests** in `test/restore.test.ts`:

```ts
expect(worktreeRepoRoot('C:\\Users\\a\\Projekty\\tigo-fo-smarttv\\.claude\\worktrees\\SOFRMPT-3868')).toBe('C:\\Users\\a\\Projekty\\tigo-fo-smarttv')
expect(worktreeRepoRoot('C:/Users/a/Projekty/tigo-fo-smarttv/.claude/worktrees/SOFRMPT-3868/')).toBe('C:/Users/a/Projekty/tigo-fo-smarttv')
expect(worktreeRepoRoot('C:/Users/a/Projekty/tigo-fo-smarttv')).toBeNull()
expect(worktreeRepoRoot('C:/r/.claude/worktrees/A/sub')).toBeNull()

expect(branchOf('HEAD')).toBeNull()
expect(branchOf('')).toBeNull()
expect(branchOf('feat/X-1')).toBe('feat/X-1')

const all = { isLocal: true, isOrigin: true, isDevelop: true }
expect(pickRestoreSource('feat/X-1', all)).toEqual({ kind: 'local', branch: 'feat/X-1' })
expect(pickRestoreSource('feat/X-1', { ...all, isLocal: false })).toEqual({ kind: 'origin', branch: 'feat/X-1' })
expect(pickRestoreSource('feat/X-1', { isLocal: false, isOrigin: false, isDevelop: true })).toEqual({ kind: 'develop' })
expect(pickRestoreSource(null, all)).toEqual({ kind: 'develop' })
expect(pickRestoreSource(null, { isLocal: false, isOrigin: false, isDevelop: false })).toEqual({ kind: 'none' })

expect(worktreeAddArgs('P', { kind: 'local', branch: 'feat/X-1' })).toEqual(['worktree', 'add', 'P', 'feat/X-1'])
expect(worktreeAddArgs('P', { kind: 'origin', branch: 'feat/X-1' })).toEqual(['worktree', 'add', '--track', '-b', 'feat/X-1', 'P', 'origin/feat/X-1'])
expect(worktreeAddArgs('P', { kind: 'develop' })).toEqual(['worktree', 'add', '--detach', 'P', 'origin/develop'])
expect(worktreeAddArgs('P', { kind: 'none' })).toBeNull()
```

- [ ] **Step 2: Run** `npx vitest run test/restore.test.ts` — Expected: FAIL, module `../src/main/restore` not found.
- [ ] **Step 3: Implement** the types and the four functions with the signatures above.
- [ ] **Step 4: Run** `npx vitest run test/restore.test.ts` — Expected: PASS. Then `npm test`, `npm run typecheck`, `npm run lint` — all pass.
- [ ] **Step 5:** Leave uncommitted.

### Task 2: `isFolderMissing` on sessions

**Files:**
- Modify: `src/renderer/src/types.ts` (`Session`), `src/main/aggregate.ts`, `src/main/index.ts:633` (after `buildSessions`)
- Test: `test/aggregate.test.ts`

**Interfaces:**
- Produces: `Session.isFolderMissing: boolean`; `markMissingFolders(sessions: Session[], isFolder: (path: string) => boolean): Session[]` exported from `aggregate.ts`. It calls `isFolder` at most once per distinct `projectPath`, and an empty `projectPath` is never missing.
- `buildSessions` sets `isFolderMissing: false`; `index.ts` wraps its result: `markMissingFolders(buildSessions(…), existsSync)`.

- [ ] **Step 1: Write the failing tests** in `test/aggregate.test.ts`: two sessions in `'C:/gone'`, one in `'C:/here'`, one with `''`; `isFolder` is a `vi.fn((p) => p === 'C:/here')`. Assert `isFolderMissing` is `[true, true, false, false]` and `isFolder` was called exactly 2 times.
- [ ] **Step 2: Run** `npx vitest run test/aggregate.test.ts` — Expected: FAIL, `markMissingFolders` is not a function.
- [ ] **Step 3: Implement** `markMissingFolders`, the `Session` field, the `false` default in `buildSessions`, and the wrap at `index.ts:633`. Fix any typecheck errors from other `Session` literals (test fixtures included) by adding `isFolderMissing: false`.
- [ ] **Step 4: Run** `npm test`, `npm run typecheck`, `npm run lint` — Expected: all pass.
- [ ] **Step 5:** Leave uncommitted.

### Task 3: Main process guard and restore IPC

**Files:**
- Modify: `src/main/index.ts` (`openTerminalNow` ~3515, its caller `openTerminal`, IPC block ~4932), `src/preload/index.ts` (~230), `src/preload/index.d.ts` if it declares the API

**Interfaces:**
- Consumes: Task 1 functions and types; `runGit(cwd, args): Promise<{ isOk; out; err }>` from `processes.ts`; `linkNodeModules(worktree, repo)` and `sessionById(id)` in `index.ts`.
- Produces:
  - `inspectMissingFolder(s: Session): Promise<MissingFolder>` in `index.ts`: `repo = worktreeRepoRoot(s.projectPath)`; when `repo` is `null` or does not exist → `source: { kind: 'none' }` without running git. Otherwise `runGit(repo, ['fetch', 'origin'])` (result ignored), then `runGit(repo, ['rev-parse', '--verify', '--quiet', ref])` for `refs/heads/<branch>`, `refs/remotes/origin/<branch>` (skipped when `branchOf` gives `null`) and `refs/remotes/origin/develop`, then `pickRestoreSource`.
  - `openTerminalNow` (and `openTerminal`) return `{ error: string | null; missingFolder?: MissingFolder }`. Right after the `!s` check: `if (!existsSync(s.projectPath)) return { error: 'folder missing', missingFolder: await inspectMissingFolder(s) }`.
  - `restoreWorktree(id: string): Promise<{ error: string | null }>`: unknown session → `'session not found'`; folder already exists → `{ error: null }` without git; `inspectMissingFolder` gives `none` or `repo` null → `'nothing to restore from'`; otherwise `runGit(repo, ['worktree', 'prune'])`, `runGit(repo, worktreeAddArgs(path, source))`; on `!isOk` return `{ error: err || 'git worktree add failed' }`; then `linkNodeModules(path, repo)` and `{ error: null }`.
  - IPC `ipcMain.handle('terminal-restore-worktree', (_e, id: string) => restoreWorktree(id))`; preload `restoreWorktree: (id: string): Promise<{ error: string | null }>`; preload `openTerminal` return type gains `missingFolder?: MissingFolder`.

- [ ] **Step 1:** Read `openTerminal` and every other caller of `openTerminalNow` (`grep -n "openTerminalNow\|openOnDemand" src/main/index.ts`) and confirm each passes the new result through unchanged; note any caller that rebuilds the object and pass `missingFolder` there too.
- [ ] **Step 2: Implement** the three functions, the guard, the IPC and preload entries.
- [ ] **Step 3: Run** `npm test`, `npm run typecheck`, `npm run lint` — Expected: all pass.
- [ ] **Step 4:** Leave uncommitted.

### Task 4: Renderer — message, button and markers

**Files:**
- Create: `src/renderer/src/dashboard/missingfolder.ts`
- Modify: `src/renderer/src/dashboard/ClaudeTerminal.vue` (`runAttached` ~122, overlay ~235), `src/renderer/src/dashboard/TicketView.vue` (tab label ~756, select option ~761)
- Test: `test/missingfolder.test.ts`

**Interfaces:**
- Consumes: `MissingFolder`, `RestoreSource` (Task 1); `window.api.openTerminal` result with `missingFolder`, `window.api.restoreWorktree` (Task 3); `Session.isFolderMissing` (Task 2).
- Produces: `missingFolderText(m: MissingFolder): { message: string; button: string | null; warning: string | null }` with this exact copy:
  - `message`: `` `Folder not found: ${m.path}` `` plus `` ` (branch ${m.branch})` `` when `m.branch` is set.
  - `button`: `local` → `` `Restore worktree from ${branch}` ``; `origin` → `` `Restore worktree from origin/${branch}` ``; `develop` → `'Restore worktree from origin/develop'`; `none` → `null`.
  - `warning`: `develop` → `'The branch no longer exists. The restored folder will have origin/develop code, not the code this session worked on.'`; `none` → `m.repo ? 'Neither the branch nor origin/develop exists, so there is nothing to restore from.' : 'This folder is not a worktree under .claude/worktrees, so Cockpit cannot restore it.'`; otherwise `null`.
  - Marker suffix in both the tab label and the select option: `' · folder deleted'` when `s.isFolderMissing`.

- [ ] **Step 1: Write the failing tests** in `test/missingfolder.test.ts`: one case per source kind (`local`, `origin`, `develop`, `none` with repo, `none` without repo) asserting all three fields against the copy above, plus `branch: null` giving a message without `(branch …)`.
- [ ] **Step 2: Run** `npx vitest run test/missingfolder.test.ts` — Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `missingFolderText`.
- [ ] **Step 4: Wire** `ClaudeTerminal.vue`: keep the `missingFolder` from the `openTerminal` result in a ref; render `message`, `warning` and, when `button` is not `null`, a button that calls `window.api.restoreWorktree(id)`, shows a busy state, shows the returned `error` in the existing `.warn` style, and on success clears the state and retries the open the same way the component opened it first. First check under which `mode` the overlay renders (`v-if="mode === 'attach' && …"` at ~235) and whether a resume reaches it; if it does not, render the missing-folder block outside that condition.
- [ ] **Step 5: Wire** `TicketView.vue`: append the marker in `sessionLabel` output for tabs and in the `Older sessions…` option text.
- [ ] **Step 6: Run** `npm test`, `npm run typecheck`, `npm run lint` — Expected: all pass.
- [ ] **Step 7:** Leave uncommitted.

### Task 5: Verify in the running Cockpit

- [ ] **Step 1:** Build and start the dev app (`npm run dev`), open ticket SOFRMPT-3868. Expected: its older sessions show `· folder deleted`.
- [ ] **Step 2:** Pick one. Expected: no `ENOENT`; the tab shows `Folder not found: …\tigo-fo-smarttv\.claude\worktrees\SOFRMPT-3868 (branch …)` and `Restore worktree from feat/SOFRMPT-3868-progressive-seek-on-hold` (the local branch exists as of 2026-12-01).
- [ ] **Step 3:** Click restore. Expected: `git worktree list` in `tigo-fo-smarttv` shows the folder on that branch, `node_modules` is a junction, the session resumes in the tab, and the marker disappears after the next scan.
- [ ] **Step 4:** Click restore on the same session through a second tab or after a reload. Expected: no git error, the terminal opens.
- [ ] **Step 5:** Report results; anything not checked is reported as unverified.
