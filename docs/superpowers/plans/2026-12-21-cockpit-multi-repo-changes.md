# Cockpit — changes from every repo a ticket touches — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The ticket view's Work tab finds every repo the ticket touched (session folders, files edited by its sessions, ticket-key worktrees, manual adds, minus hidden) and lets the user switch the `CodeView` between them; non-ticket-branch repos highlight the task's files.

**Architecture:** Pure helpers (`git/ticketrepos.ts`) decide repo roots, branch matching, merging and labels; an incremental transcript scanner (`git/editscan.ts`) yields edited paths; the store keeps manual/hidden folders per ticket; one IPC `ticket-repos` assembles the list in main. The renderer adds `RepoBar.vue` above the Work tab's `CodeView` and a `taskPaths` prop on `CodeView`.

**Tech Stack:** Electron, Vue 3 `<script setup>` + TS, vitest.

**Spec:** `docs/superpowers/specs/2026-12-21-cockpit-multi-repo-changes-design.md`

## Global Constraints

- Named exports only; every arrow function assigned to a named `const`; no code comments; booleans prefixed `is`.
- Smallest diff; no reformatting or renames of untouched code; match surrounding style.
- No new dependencies. Reuse `ideChanges`, `CodeView`, `sameFolder` (`tasks/projects.ts`), the projects list, `runGit`, the store's per-ticket pattern.
- Single repo → no repo bar; the Work tab looks exactly as today.
- Edited paths come only from `Edit`, `Write`, `MultiEdit`, `NotebookEdit` tool uses (`input.file_path`, `input.notebook_path` for NotebookEdit).
- The sessions that count are exactly the ticket view's `props.row.sessions`.
- Discovery never blocks the first `CodeView` render; transcript scans are async and incremental (in-memory offsets, reset on restart).
- Stale manual/hidden folders (not on disk) are dropped silently.
- After each task: `npm test` and `npm run typecheck` green; eslint adds no new errors on touched lines (`index.ts`, `OrchestratorView.vue` have pre-existing parse errors).
- **No commits.** Implementers only `git add -N` new files; the controller stages after review.

## Review Focus

1. **Edited path outside any git repo, or a deleted file** — ignored / mapped through the nearest existing ancestor — Task 1 `repoRootOf` tests.
2. **The same repo reached via two paths with different case or slashes** (`C:\x\player-web` vs `c:/x/player-web/`) — one chip — Task 1 `mergeRepos` test.
3. **Two chips with the same folder name** (main checkout + worktree) — labels disambiguated with the branch — Task 1 `labelRepos` test.
4. **Transcript appended between scans / truncated or rewritten** — only new lines read; a smaller file restarts from 0 — Task 2 tests.
5. **Ticket key as a substring of another key** (`SOFKRS-12` vs branch `fix/SOFKRS-123-x`) — no match — Task 1 `isTicketBranch` test.

---

### Task 1: Pure repo helpers

**Files:**
- Create: `src/main/git/ticketrepos.ts`
- Test: `test/ticketrepos.test.ts`

**Interfaces:**
- Produces (all exported from `ticketrepos.ts`):
  - `editedPathsOf(entry: unknown): string[]` — for a parsed transcript line, the `file_path` (or `notebook_path`) of every `tool_use` block named `Edit` | `Write` | `MultiEdit` | `NotebookEdit` in `entry.message.content`; `[]` otherwise.
  - `repoRootOf(path: string, isGitRoot: (dir: string) => boolean, isExisting: (p: string) => boolean): string | null` — walk up from `path` (from its nearest existing ancestor) to the first dir where `isGitRoot(dir)`; `null` at filesystem root.
  - `isTicketBranch(branch: string | null, ticket: string): boolean` — case-insensitive; the key must be bounded: not followed by a digit (`/SOFKRS-12(?!\d)/i` semantics) and not preceded by a letter/digit.
  - `type RepoCandidate = { path: string; branch: string | null; isManual: boolean; taskPaths: string[] }`
  - `mergeRepos(found: RepoCandidate[], manual: string[], hidden: string[]): RepoCandidate[]` — dedupe by `sameFolder`, union `taskPaths`, keep first-seen order (session folders first, then edited-file repos, then worktrees, then manual); manual entries not already found become `{ path, branch: null, isManual: true, taskPaths: [] }`; drop anything `sameFolder` with a hidden entry.
  - `labelRepos(repos: { path: string; branch: string | null }[]): string[]` — folder name; when two or more share a name, `name · branch` (or `name · <parent folder>` when branch is null).

- [ ] **Step 1: Write failing tests** in `test/ticketrepos.test.ts`:
  - `editedPathsOf({ message: { content: [{ type: 'tool_use', name: 'Edit', input: { file_path: 'C:/r/a.ts' } }, { type: 'tool_use', name: 'Read', input: { file_path: 'C:/r/b.ts' } }, { type: 'tool_use', name: 'NotebookEdit', input: { notebook_path: 'C:/r/n.ipynb' } }] } })` → `['C:/r/a.ts', 'C:/r/n.ipynb']`; `editedPathsOf('x')` → `[]`; `editedPathsOf({})` → `[]`.
  - `repoRootOf('C:/r/src/gone.ts', (d) => d === 'C:/r', (p) => p !== 'C:/r/src/gone.ts')` → `'C:/r'`; outside: `repoRootOf('C:/tmp/x.txt', () => false, () => true)` → `null`.
  - `isTicketBranch('fix/SOFKRS-123-x', 'SOFKRS-123')` → true; `('fix/sofkrs-123-x', 'SOFKRS-123')` → true; `('fix/SOFKRS-1234-x', 'SOFKRS-123')` → false; `('fix/XSOFKRS-123', 'SOFKRS-123')` → false; `(null, 'SOFKRS-123')` → false.
  - `mergeRepos([{ path: 'C:\\w\\stv', branch: 'fix/K-1', isManual: false, taskPaths: ['a'] }, { path: 'c:/w/stv/', branch: 'fix/K-1', isManual: false, taskPaths: ['b'] }], [], [])` → one entry with `taskPaths` `['a', 'b']`; manual `'C:/w/pw'` appended with `isManual: true`; hidden `'c:/w/stv'` removes the stv entry.
  - `labelRepos([{ path: 'C:/a/player-web', branch: 'develop' }, { path: 'C:/b/player-web', branch: 'fix/K-1' }])` → `['player-web · develop', 'player-web · fix/K-1']`; `labelRepos([{ path: 'C:/p/player-web', branch: 'develop' }, { path: 'C:/p/player-web/.claude/worktrees/K-1', branch: 'fix/K-1' }])` → `['player-web · develop', 'player-web · fix/K-1']`; unique names → plain names; `[{ path: 'C:/a/x', branch: null }, { path: 'C:/b/x', branch: null }]` → `['x · a', 'x · b']`.
- [ ] **Step 2: Run** `npx vitest run test/ticketrepos.test.ts` — FAIL (module missing).
- [ ] **Step 3: Implement** `ticketrepos.ts`. A worktree's display name is the repo's name: when the path contains `/.claude/worktrees/` (either slash), `labelRepos` uses the segment before `.claude` (test: `[{ path: 'C:/p/player-web/.claude/worktrees/K-1', branch: 'fix/K-1' }]` → `['player-web']`).
- [ ] **Step 4: Run** focused, `npm test`, `npm run typecheck` — PASS.

### Task 2: Incremental transcript edit scanner

**Files:**
- Create: `src/main/git/editscan.ts`
- Test: `test/editscan.test.ts`

**Interfaces:**
- Consumes: `editedPathsOf` (Task 1).
- Produces: `createEditScanner(): { scan: (file: string) => Promise<string[]> }` — returns ALL edited paths seen in `file` so far (deduped, insertion order); keeps per-file `{ offset, paths }` in memory; reads only bytes after `offset` and only complete lines (a trailing partial line is re-read next time); if the file is smaller than `offset`, restarts from 0 with an empty set; missing file → `[]`.

- [ ] **Step 1: Write failing tests** with a temp dir (`mkdtempSync(join(tmpdir(), 'editscan-'))`): write two JSONL lines (one Edit of `C:/r/a.ts`, one Read) → `['C:/r/a.ts']`; append a Write of `C:/r/b.ts` → `['C:/r/a.ts', 'C:/r/b.ts']`; append a partial line without `\n`, scan, then complete it → its path appears exactly once; rewrite the file shorter with a Write of `C:/r/c.ts` → `['C:/r/c.ts']`; missing file → `[]`.
- [ ] **Step 2: Run** `npx vitest run test/editscan.test.ts` — FAIL.
- [ ] **Step 3: Implement** with `fs/promises` `open` + `read` from `offset` (no new deps); parse each line with `JSON.parse` in a try/catch that skips bad lines.
- [ ] **Step 4: Run** focused, `npm test`, `npm run typecheck` — PASS.

### Task 3: Store — manual and hidden repos per ticket

**Files:**
- Modify: `src/main/core/store.ts` (`State` ~:71, `DEFAULT_STATE` ~:217, `loadState` ~:247, next to `applyTicketOverride` ~:377)
- Test: `test/store.test.ts`

**Interfaces:**
- Produces:
  - `State.ticketRepos: Record<string, string[]>`, `State.ticketReposHidden: Record<string, string[]>` (default `{}`; `loadState` keeps only string arrays of strings).
  - `applyTicketRepo(state: State, ticket: string, path: string, action: 'add' | 'remove' | 'hide' | 'unhide'): State` — `add` appends to `ticketRepos[ticket]` unless `sameFolder` present; `remove` drops it from `ticketRepos[ticket]`; `hide` appends to `ticketReposHidden[ticket]`; `unhide` drops it; an emptied list deletes the ticket key.
  - `pruneTicketRepos(state: State, isExisting: (p: string) => boolean): State` — drops non-existing folders from both maps (and empty keys); returns the same object when nothing changed.

- [ ] **Step 1: Write failing tests**: load of `{ ticketRepos: { K: ['C:/a', 3] } }` → `{ K: ['C:/a'] }`; default `{}`; `add` twice with `C:\a` and `c:/a/` → one entry; `remove`/`unhide` of the last entry deletes `K`; `pruneTicketRepos(s, (p) => p !== 'C:/gone')` drops `C:/gone`; unchanged → `toBe(s)`.
- [ ] **Step 2: Run** `npx vitest run test/store.test.ts` — FAIL.
- [ ] **Step 3: Implement.** `continuation.ts` is not changed (keys are tickets).
- [ ] **Step 4: Run** focused, `npm test`, `npm run typecheck` — PASS.

### Task 4: Discovery IPC in main

**Files:**
- Modify: `src/main/index.ts` (next to `ipcMain.handle('ide-changes', …)` ~:4322; reuse `transcriptFile`-style lookup ~:1647, `clearedIds`, `currentTranscriptId`), `src/preload/index.ts` (~:357), `src/preload/index.d.ts`, `src/renderer/src/types.ts`
- Create: `src/main/git/ticketreposgit.ts` (git-backed pieces, testable with an injected runner)
- Test: `test/ticketreposgit.test.ts`

**Interfaces:**
- Consumes: Tasks 1–3; `runGit(cwd, args)`; `parseNameStatus`/`parseStatusPaths` from `git/ide.ts`; `diffBase(cwd)` from `codeview.ts`; projects list from the store.
- Produces:
  - `types.ts`: `export interface TicketRepo { path: string; label: string; branch: string | null; isTicketBranch: boolean; isManual: boolean; count: number; taskPaths: string[] }` — `taskPaths` relative to `path`, forward slashes.
  - `ticketreposgit.ts`: `ticketWorktrees(porcelain: string, ticket: string): { path: string; branch: string }[]` (parse `git worktree list --porcelain`, keep branches where `isTicketBranch`); `changeCount(run: (args: string[]) => Promise<{ isOk: boolean; out: string }>, base: string): Promise<number>` (union of `git diff --name-only <base>` and `git status --porcelain --untracked-files=all` paths, noise filtered with `isNoisePath`).
  - Preload: `listTicketRepos(ticket: string, sessionIds: string[]): Promise<TicketRepo[]>` → IPC `ticket-repos`; `changeTicketRepo(ticket: string, path: string, action: 'remove' | 'hide' | 'unhide'): Promise<void>` → `ticket-repo-change`; `addTicketRepo(ticket: string): Promise<boolean>` → `ticket-repo-add` (opens `dialog.showOpenDialog` with `openDirectory`, stores the chosen folder's repo root; false when cancelled or not a repo); `listHiddenTicketRepos(ticket: string): Promise<string[]>` → `ticket-repos-hidden`.
  - `ticket-repos` handler, in order: session folders (`projectPath` of the given ids) → transcript files of each id (`<id>.jsonl` and `currentTranscriptId(id, clearedIds)`'s file, plus `<projectDir>/<fileId>/subagents/agent-*.jsonl`) through one module-level `createEditScanner()`, mapped with `repoRootOf` (`isGitRoot` = `existsSync(join(dir, '.git'))`) → `ticketWorktrees` of each project path → `mergeRepos` with store manual/hidden after `pruneTicketRepos` → `labelRepos` → for each: `branch` via `git rev-parse --abbrev-ref HEAD`, `isTicketBranch`, `count` = `changeCount` when on a ticket branch or a session folder, else `taskPaths.length`.

- [ ] **Step 1: Write failing tests** for `ticketWorktrees` (porcelain with three worktrees, one on `fix/K-1-x` → only it; `detached` entry skipped) and `changeCount` (fake runner: diff lists `a.ts`, status lists `a.ts` + `?? b.ts` + `?? node_modules/x` → 2).
- [ ] **Step 2: Run** `npx vitest run test/ticketreposgit.test.ts` — FAIL.
- [ ] **Step 3: Implement** `ticketreposgit.ts`, then the IPC handlers, preload and types. The `ticket-repos` handler must not throw: any per-repo git failure leaves that repo with `count: 0`.
- [ ] **Step 4: Run** focused, `npm test`, `npm run typecheck` — PASS; eslint on touched files no new errors.

### Task 5: Repo bar and task-file marking in the ticket view

**Files:**
- Create: `src/renderer/src/dashboard/tasks/RepoBar.vue`
- Modify: `src/renderer/src/dashboard/tasks/TicketView.vue` (Work tab `CodeView` ~:793, `loadReadiness` watcher ~:245), `src/renderer/src/dashboard/code/CodeView.vue` (props ~:57, change row ~:1613, CSS)
- Create: `src/renderer/src/dashboard/tasks/repobar.ts`
- Test: `test/repobar.test.ts`

**Interfaces:**
- Consumes: Task 4 preload API and `TicketRepo`.
- Produces:
  - `repobar.ts`: `pickRepoPath(repos: TicketRepo[], current: string | null, fallback: string | null): string | null` — `current` if still listed; else `fallback` (session `projectPath`) if listed; else first; `null` for none. `isTaskMarking(repo: TicketRepo | undefined): boolean` — true when the repo is not a ticket branch and has `taskPaths.length`.
  - `CodeView` prop `taskPaths?: string[] | null`: when non-null, change rows whose `c.path` is not in it get class `foreign` (greyed: lower opacity, matching existing muted text colour); rows in it are unchanged.
  - `RepoBar.vue` props `repos: TicketRepo[]`, `selected: string | null`; emits `select(path)`, `add()`, `change(path, action)`; shows chips `label` + count; a `⋯` menu per chip: Hide (auto) / Remove (manual); trailing `+ Add repo`; a "Hidden (N)" menu that emits `change(path, 'unhide')` (TicketView fetches the list via `listHiddenTicketRepos`).
  - `TicketView`: `ticketRepos = ref<TicketRepo[]>([])`, `selectedRepo = ref<string | null>(null)`; `loadRepos` called from the same watcher as `loadReadiness` (after it, not awaited by it), drops stale replies by key; Work `CodeView` `:cwd="selectedRepoPath ?? session?.projectPath ?? null"` and `:task-paths`; `RepoBar` shown only when `ticketRepos.length > 1`; with one repo `+ Add repo` is a small button in the Work pane header area next to the existing code toggle (builder picks the exact element, matching existing buttons).

- [ ] **Step 1: Write failing tests** `test/repobar.test.ts`: `pickRepoPath(repos, 'C:/b', 'C:/a')` → `'C:/b'`; `(repos, 'C:/gone', 'C:/a')` → `'C:/a'`; `(repos, null, null)` → first path; `([], null, 'C:/a')` → `null`; `isTaskMarking({ isTicketBranch: false, taskPaths: ['x'] })` → true; ticket branch → false; empty taskPaths → false; `undefined` → false.
- [ ] **Step 2: Run** `npx vitest run test/repobar.test.ts` — FAIL.
- [ ] **Step 3: Implement** `repobar.ts`, `RepoBar.vue`, the `CodeView` prop and the `TicketView` wiring (styles matching existing `.tabs`/`.subtabs` chips).
- [ ] **Step 4: Run** focused, `npm test`, `npm run typecheck` — PASS; eslint on touched files no new errors.

### Task 6: Check in the running app

Blocked while the installed Cockpit runs (shared userData → single-instance lock). Ask the user before starting. Checklist: ticket with STV worktree + edits in main `player-web` checkout → two chips, player-web greyed except edited files; ticket-key worktree in player-web → its chip with changed-file count; same repo twice → disambiguated labels; Hide → chip gone, back via Hidden; Add repo → folder picker, chip appears and survives restart; single-repo ticket → no bar, view as before; first render of the code view not delayed.
