# Worktrees Panel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A "Worktrees (N)" button that lists every worktree with Claude sessions and lets the user open one or force-delete it (sessions closed, folder removed, local branch deleted).

**Architecture:** Pure row-building and git-output helpers in a new `src/main/worktrees.ts` (unit tested). The kill core of `closeSessions` in `index.ts` is extracted so Delete can close any session ids. Git commands run through `spawn('git', …)` helpers next to `gitDirty` in `processes.ts`. A `WorktreesDialog.vue` drives list → confirm → result.

**Tech Stack:** Electron 39, Vue 3, TypeScript, Vitest, git CLI.

**Spec:** `docs/superpowers/specs/2026-11-06-worktrees-panel-design.md`

## Global Constraints

- Named exports, named arrow functions for new code, `is` booleans, no comments, smallest diff.
- Plain arrays/objects over IPC.
- Never delete a remote branch; never delete the parent repo's main worktree or its current branch.
- Delete only a linked worktree: `.git` is a file whose `gitdir:` points into `<repo>/.git/worktrees/`.
- No `git commit` unless the user asks.

## Review Focus

- A session list where the same worktree folder differs in case/slashes → one row. Test in Task 1.
- A worktree whose folder no longer exists → no row. Test in Task 1.
- Detached HEAD or a branch equal to the parent repo's current branch → `branch -D` skipped. Test in Task 1.
- `git rev-list --count` output with trailing newline / empty → parsed to a number, empty → 0. Test in Task 1.
- Deleting while one session survives the kill → git not run, error shown. Covered by Task 2 wiring, verified by hand.

---

### Task 1: Pure helpers (`src/main/worktrees.ts`)

**Files:** Create `src/main/worktrees.ts`, `test/worktrees.test.ts`; add `WorktreeRow` to `src/renderer/src/types.ts`.

**Interfaces (Produces):**
- `export interface WorktreeRow { path: string; repo: string; name: string; branch: string | null; sessionCount: number; isLive: boolean; isDirty: boolean; newestId: string }` (in `types.ts`)
- `export const worktreeRows = (sessions: Session[], isExisting: (path: string) => boolean): WorktreeRow[]` — groups `worktree === true` sessions by `normalizePath(projectPath)`; path/branch/dirty from the newest (`lastActive`) session; `name` = last path segment; `isLive` = any live; skips folders where `isExisting` is false; sorted by repo then name.
- `export const parseCount = (out: string): number` — trimmed integer, `0` for empty/NaN.
- `export const isLinkedWorktreeGitFile = (content: string): boolean` — reuse `parseWorktreeRepo` from `worktree.ts` (`!== null`).
- `export const branchToDelete = (branch: string, parentBranch: string): string | null` — `null` for `HEAD`, empty, or equal to `parentBranch`.

- [ ] **Step 1:** Tests:
  - `worktreeRows` groups `C:\R\.claude\worktrees\a` and `c:/r/.claude/worktrees/a` into one row with `sessionCount: 2`, newest session's branch, `isLive` true if any live; non-worktree sessions ignored; a path with `isExisting → false` dropped; sorted by repo, name.
  - `parseCount('3\n') === 3`, `parseCount('') === 0`.
  - `isLinkedWorktreeGitFile('gitdir: C:/r/.git/worktrees/a')` true; `'gitdir: C:/r/.git'` false.
  - `branchToDelete('worktree-a', 'master') === 'worktree-a'`; `'HEAD'` → null; `'master','master'` → null.
- [ ] **Step 2:** Run `npx vitest run test/worktrees.test.ts` — FAIL (module missing).
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run — PASS; then `npx vitest run` all pass.

### Task 2: Main process — close core, git delete, IPC

**Files:** Modify `src/main/index.ts`, `src/main/processes.ts`, `src/preload/index.ts`, `src/preload/index.d.ts`.

**Interfaces:**
- Consumes Task 1.
- `processes.ts`: `export const runGit = (cwd: string, args: string[]): Promise<{ isOk: boolean; out: string; err: string }>`.
- `index.ts`:
  - `const killSessions = async (ids: string[]): Promise<string[]>` — extracted body of `closeSessions` from "session files" to "forgetSessions/save/push"; returns ids not closed. `closeSessions` becomes: filter candidates → `killSessions(ids)` → map failed ids to tickets.
  - `close-candidates` unchanged.
  - Send `worktrees` with `worktreeRows(lastSessions, existsSync)` in `pushSessions`.
  - `ipcMain.handle('worktree-check', (path) => { branch, isDirty, unpushed })` — `rev-parse --abbrev-ref HEAD`, `status --porcelain`, `rev-list --count <branch> --not --remotes` (0 when branch is `HEAD`).
  - `ipcMain.handle('worktree-delete', (path) => { error: string | null; branchError: string | null })`:
    1. `.git` file must pass `isLinkedWorktreeGitFile`, else error.
    2. `killSessions` on live sessions whose normalized `projectPath` equals the path (bg included); any failure → `error: 'could not close …'`.
    3. Parent root = `dirname` of `rev-parse --path-format=absolute --git-common-dir`; parent branch from `-C <root> rev-parse --abbrev-ref HEAD`.
    4. `-C <root> worktree remove --force <path>`; fail → `error: err`.
    5. Forget every session with that path from restore; `branchToDelete` → `-C <root> branch -D <b>`; fail → `branchError`.
    6. `pushSessions()`.
  - `ipcMain.on('worktree-open', (path) => …)` — newest session of that path: live → `focusOrOpen`, else `resumeOrNotify`.
- preload: `onWorktrees(cb)`, `checkWorktree(path): Promise<{ branch: string; isDirty: boolean; unpushed: number }>`, `deleteWorktree(path): Promise<{ error: string | null; branchError: string | null }>`, `openWorktree(path): void`.
- [ ] **Step 1:** Implement; `npm run typecheck` clean; `npx vitest run` all pass (closing tests still green).

### Task 3: Button and dialog

**Files:** Create `src/renderer/src/components/WorktreesDialog.vue`; modify `src/renderer/src/App.vue`.

- Button `Worktrees ({{ n }})` next to `.closefin` in the Tasks header, same style, `@click.stop`, visible when n > 0. Dialog gets a frozen copy of rows plus live updates removing deleted ones.
- Row: repo / name (bold), branch, "N sessions", "live" badge, "uncommitted changes" badge; buttons Open, Delete.
- Delete → "Checking…" → confirm text "Delete worktree <name> and branch <branch>?" plus warnings "Uncommitted changes will be lost" / "<n> unpushed commits will be lost"; button "Delete" (or red "Delete anyway" when any warning) and "Cancel". Then result: row removed, or error in the row; `branchError` in the footer.
- [ ] **Step 1:** Implement; `npm run typecheck` clean.
- [ ] **Step 2:** Screenshot with fake rows via the Playwright driver; check list and confirm state.

### Task 4: Build, install, real check

- [ ] `npm run build:win`, reinstall `/S`, start without `NO_COLOR`.
- [ ] User: create a throwaway worktree with `/worktree-create`, see it listed, Open it, then Delete it (with an uncommitted file to see the warning), confirm folder and branch are gone.
