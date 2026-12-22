# Cockpit Git History — Commits (part a) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A new "History" dashboard page that searches commits across every known repo (ticket key / hash / text / author / date) and shows the selected commit with main-line containment (cherry-picks included) and its diff in `CodeView`.

**Architecture:** Pure parsing and query logic in `src/main/git/history.ts`; git execution across repos in `src/main/git/historygit.ts`; commit-diff backend added to `src/main/git/codeview.ts`; all exposed via `ipcMain.handle` + preload like `ide-ref-*`. Renderer: `src/renderer/src/dashboard/history/` (view + pure helpers), `CodeView.vue` gets an optional `commit` prop, `DashboardApp.vue` wires the page, nav history and KeepAlive.

**Tech Stack:** Electron, Vue 3 `<script setup>` + TS, CodeMirror 6 (existing), vitest, git CLI via `runGit`.

**Spec:** `docs/superpowers/specs/2026-12-15-cockpit-git-history-commits-design.md` — read it before any task; it is the source of truth for behaviour.

## Global Constraints

- Named exports only; every arrow function assigned to a named `const`; no code comments; booleans prefixed `is`.
- Smallest diff in existing files; no reformatting or renames of untouched code.
- Git runs only through `runGit` (argument array, no shell). User text only as `--grep=` / `--author=` values; hashes validated with `^[0-9a-f]{7,40}$`; paths with `safeRelPath`.
- Result limit 200 total; default `since` 30d; options `7d | 30d | 90d | 1y | all`.
- Main lines: `origin/develop`, `origin/uat`, `origin/master`, `origin/main`, newest `origin/release/*` by tip committer date; missing ones skipped.
- Auto fetch on page open for repos whose last fetch is older than 15 min; fetch env `GIT_TERMINAL_PROMPT=0`, `GCM_INTERACTIVE=never`; at most 4 repos in parallel; one fetch per repo at a time.
- Read-only: no cherry-pick/revert/checkout/push actions.
- Existing CodeView modes (working tree, branch ref, MR) must behave exactly as before.
- After each task: `npm test` and `npm run typecheck` green. `npm run lint` has pre-existing parse errors in `OrchestratorView.vue` and `src/main/index.ts` — ignore those, add no new ones.
- **No commits.** Where a task says "Stage", run `git add <files>` only; never `git commit`.

## Review Focus

1. **Ticket key that is a prefix of another** (`SOFKRS-12` vs `SOFKRS-1234`, `SOFKRS-12a`): only exact-key commits match — Task 1 test `matchesTicketKey`.
2. **Hash query found in no repo / in two repos (fork, shared history)**: fall back to text search; show each repo's hit — Task 2 test `searchCommits hash`.
3. **Root commit and merge commit opened in the diff**: root diffs against the empty tree, merge against first parent, no crash — Task 3 tests.
4. **Repo without network / auth**: fetch fails quietly, error in freshness, search still works — Task 2 test `fetchRepo failure`.
5. **Same repo listed twice (main checkout + worktree)**: appears once — Task 2 test `repoIdentities`.

---

### Task 1: Pure history logic

**Files:**
- Create: `src/main/git/history.ts`
- Test: `test/history.test.ts`

**Interfaces:**
- Produces (exported from `src/main/git/history.ts`):
  - `type HistorySince = '7d' | '30d' | '90d' | '1y' | 'all'`
  - `interface HistoryQuery { text: string; repo: string | null; author: string | null; since: HistorySince }`
  - `type QueryKind = 'ticket' | 'hash' | 'text' | 'empty'`
  - `interface CommitHit { repo: string; repoName: string; sha: string; parents: string[]; author: string; email: string; committedAt: number; authoredAt: number; subject: string }` (times in ms)
  - `const HISTORY_LIMIT = 200`
  - `const LOG_FORMAT = '%H%x1f%P%x1f%an%x1f%ae%x1f%ct%x1f%at%x1f%s%x1e'`
  - `classifyQuery(text: string): QueryKind`
  - `sinceArg(since: HistorySince): string | null` → `'7.days.ago' | '30.days.ago' | '90.days.ago' | '1.year.ago' | null`
  - `logArgs(query: HistoryQuery, kind: QueryKind): string[]` — `log --all --max-count=201 --format=<LOG_FORMAT>`, plus `-i --grep=<key>` (ticket), `-i --fixed-strings --grep=<text>` (text), `--author=<author>`, `--since=<sinceArg>` when set
  - `parseLog(out: string, repo: string, repoName: string): CommitHit[]`
  - `matchesTicketKey(subjectOrBody: string, key: string): boolean` — case-insensitive, key not preceded by `[A-Za-z0-9]` nor followed by `[0-9]`
  - `mergeHits(perRepo: CommitHit[][], limit: number): { hits: CommitHit[]; isTruncated: boolean }` — dedupe by `repo+sha`, sort by `committedAt` desc, cut at limit
  - `isMergeCommit(hit: CommitHit): boolean` — `parents.length > 1`
  - `newestRelease(forEachRefOut: string): string | null` — input is `git for-each-ref --sort=-committerdate --format=%(refname:short) refs/remotes/origin/release/` output; returns first line or null
  - `MAIN_LINES = ['origin/develop', 'origin/uat', 'origin/master', 'origin/main']`
  - `parseAuthors(out: string, ownEmail: string | null): { name: string; email: string }[]` — input lines `name\x1femail`; dedupe by lowercased email, order by frequency desc, own email first

- [ ] **Step 1: Write failing tests** in `test/history.test.ts`:
  - `classifyQuery`: `'SOFKRS-1234'→'ticket'`, `'sofkrs-1234'→'ticket'` (normalize to upper before matching), `'a1b2c3d'→'hash'`, `'a1b2c3'→'text'` (6 chars), `'focus fix'→'text'`, `'  '→'empty'`.
  - `logArgs` ticket: contains `'--all'`, `'-i'`, `'--grep=SOFKRS-1234'`, `'--since=30.days.ago'`; text query contains `'--fixed-strings'`; `since: 'all'` has no `--since`; author adds `'--author=jan@x.pl'`.
  - `parseLog`: two records joined by `\x1e` with fields by `\x1f` → two hits, `parents` split on space (root commit → `[]`), times ×1000.
  - `matchesTicketKey`: `('fix SOFKRS-1234 focus','SOFKRS-1234')→true`, `('SOFKRS-12345','SOFKRS-1234')→false`, `('XSOFKRS-1234','SOFKRS-1234')→false`, `('[sofkrs-1234]','SOFKRS-1234')→true`.
  - `mergeHits`: same `repo+sha` in two lists → once; order by `committedAt` desc; 201 hits with limit 200 → 200 and `isTruncated: true`.
  - `newestRelease('origin/release/temp-release-2026-11-17\norigin/release/15.2.0\n')→'origin/release/temp-release-2026-11-17'`; `''→null`.
  - `parseAuthors`: own email appears first even if rarer; duplicate emails differing by case collapse.
- [ ] **Step 2: Run** `npx vitest run test/history.test.ts` — Expected: FAIL (module not found).
- [ ] **Step 3: Implement** `src/main/git/history.ts` with the signatures above.
- [ ] **Step 4: Run** `npx vitest run test/history.test.ts` — Expected: PASS.
- [ ] **Step 5: Stage** `git add src/main/git/history.ts test/history.test.ts`

### Task 2: Git execution across repos (search, authors, containment, ticket summary, fetch)

**Files:**
- Modify: `src/main/core/processes.ts:39-51` — `runGit(cwd, args, env?: Record<string, string>)`; when `env` given, spawn with `{ windowsHide: true, env: { ...process.env, ...env } }`. Existing callers unchanged.
- Create: `src/main/git/historygit.ts`
- Test: `test/historygit.test.ts` (real git fixtures: `mkdtempSync(join(tmpdir(), 'hist-'))` + `execFileSync('git', [...], { cwd })`, as `test/release.test.ts` uses temp dirs; set `user.name`/`user.email` per fixture repo)

**Interfaces:**
- Consumes: everything from Task 1.
- Produces (exported from `src/main/git/historygit.ts`):
  - `interface RepoInfo { path: string; name: string }`
  - `repoIdentities(roots: string[]): Promise<RepoInfo[]>` — `rev-parse --path-format=absolute --git-common-dir` per root; identity = parent of the common dir; dedupe by normalized path; name = folder name; non-repos skipped
  - `interface SearchResult { hits: CommitHit[]; isTruncated: boolean; kind: QueryKind }`
  - `searchCommits(repos: RepoInfo[], query: HistoryQuery): Promise<SearchResult>` — filters `repos` by `query.repo`; up to 4 repos at a time; ticket kind post-filters with `matchesTicketKey` on subject; hash kind: `rev-parse --verify --quiet <hash>^{commit}` then `log -1 --format=<LOG_FORMAT> <sha>` per repo, and if no repo has it re-runs as `text`
  - `listAuthors(repos: RepoInfo[], since: HistorySince): Promise<{ name: string; email: string }[]>` — `log --all --format=%an%x1f%ae` (+ `--since`), own email from `config user.email` of the first repo
  - `type LineState = 'yes' | 'copy' | 'no'`
  - `interface LineContainment { ref: string; label: string; state: LineState; copySha: string | null }` — `label` = ref without `origin/`
  - `mainLines(cwd: string): Promise<string[]>` — `MAIN_LINES` that exist (`rev-parse --verify --quiet`) + `newestRelease(...)`
  - `containment(cwd: string, sha: string, isDeep: boolean): Promise<LineContainment[]>` — per main line: `merge-base --is-ancestor sha ref` → `yes`; else if `isDeep`: `log <ref> --since=<authoredAt iso> -F --grep="cherry picked from commit <sha>" --format=%H -1` → `copy` with that sha; else `cherry <ref> <sha> <sha>^` output line starting with `-` → `copy` with `copySha: null`; else `no`. Root commit skips the `cherry` step. Cache in a `Map` keyed `cwd|sha|ref|refTip|isDeep`.
  - `interface TicketRepoSummary { repo: string; repoName: string; key: string; count: number; lines: { label: string; contained: number }[] }`
  - `ticketSummaries(repos: RepoInfo[], hits: CommitHit[], key: string): Promise<TicketRepoSummary[]>` — per repo, non-merge hits only; `contained` = count with deep state `yes` or `copy`
  - `interface Freshness { repo: string; fetchedAt: number | null; error: string | null; isFetching: boolean }`
  - `FETCH_STALE_MS = 15 * 60 * 1000`
  - `freshness(repos: RepoInfo[]): Freshness[]` — `fetchedAt` from in-memory map, else `FETCH_HEAD` mtime in the common dir
  - `fetchRepos(repos: RepoInfo[], isForced: boolean): Promise<Freshness[]>` — skips repos fresher than `FETCH_STALE_MS` unless forced; `fetch --all --prune --quiet` with env `{ GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' }`; a repo already fetching is not started again; failure stores `err` (first line) and keeps going

- [ ] **Step 1: Write failing tests** in `test/historygit.test.ts`. Fixture: bare `origin` repo + clone with commits on `develop`, branch `release/1.0` that cherry-picks (`cherry-pick -x`) one ticket commit, another cherry-picked without `-x`, a merge commit `Merge branch 'feat/AB-1'`, a commit `AB-12 other`, and a worktree (`git worktree add`) of the clone. Push all to origin.
  - `repoIdentities([clone, worktree])` → length 1, path = clone.
  - `searchCommits` ticket `AB-1` → hits for `AB-1` only (not `AB-12`), includes the merge commit.
  - `searchCommits` hash: short sha of a develop commit → that one hit, `kind: 'hash'`; unknown hex `deadbeef` → `kind: 'text'`.
  - `containment(clone, sha, true)` for a commit on develop only, cherry-picked with `-x` to release → `develop: yes`, `release/1.0: copy` with `copySha` set; the one picked without `-x` → `copy` with `copySha: null`; with `isDeep=false` → `release/1.0: no`.
  - `mainLines` → `['origin/develop', 'origin/release/1.0']` (no uat/master/main in fixture).
  - `ticketSummaries` for `AB-1` → merge excluded from `count`.
  - `fetchRepos` on a repo whose `origin` URL points to a missing path → `error` non-null, no throw; second repo in the same call still fetched.
- [ ] **Step 2: Run** `npx vitest run test/historygit.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `runGit` env param and `src/main/git/historygit.ts`.
- [ ] **Step 4: Run** `npx vitest run test/historygit.test.ts test/processes.test.ts` — Expected: PASS.
- [ ] **Step 5: Stage** the three files.

### Task 3: Commit diff backend + all History IPC

**Files:**
- Modify: `src/main/git/codeview.ts` — add after `ideRefFiles`.
- Modify: `src/main/index.ts:276` (import) and next to `ide-ref-*` handlers (~4198-4202).
- Modify: `src/preload/index.ts` (~351) and `src/preload/index.d.ts` (matching typings).
- Modify: `src/renderer/src/types.ts` — re-declare renderer-side copies of `CommitHit`, `HistoryQuery`, `HistorySince`, `SearchResult`, `LineContainment`, `TicketRepoSummary`, `Freshness`, `RepoInfo` (same shapes as Tasks 1–2; follow how `BranchChanges` is shared today).
- Test: `test/historygit.test.ts` (extend fixture) or `test/ide.test.ts`.

**Interfaces:**
- Produces in `codeview.ts`:
  - `EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'`
  - `commitBase(cwd: string, sha: string): Promise<string | null>` — first parent or `EMPTY_TREE` for a root; null for invalid sha
  - `ideCommitChanges(cwd: string, sha: string): Promise<BranchChanges>` — like `ideRefChanges`'s tail, `diff --name-status|--numstat|--raw <base> <sha>`; returns `{ branch: sha.slice(0, 8), target: base.slice(0, 8), base: base.slice(0, 8), files, isReadOnly: true }`
  - `ideReadCommit(cwd: string, sha: string, rel: string, isBase: boolean): Promise<string | null>` — `show <ref>:<rel>`; base of root commit → `''`
  - `ideCommitFiles(cwd: string, sha: string): Promise<string[]>` — `ls-tree -r --name-only <sha>`, noise filtered
- IPC channels and preload methods (`window.api`):
  - `ide-commit-changes` → `listCommitChanges(cwd, sha): Promise<BranchChanges>`
  - `ide-commit-read` → `readCommitFile(cwd, sha, rel, isBase): Promise<string | null>`
  - `ide-commit-files` → `listCommitFiles(cwd, sha): Promise<string[]>`
  - `history-repos` → `historyRepos(): Promise<RepoInfo[]>` (main: `repoIdentities(knownRepoRoots())`)
  - `history-search` → `searchHistory(query: HistoryQuery): Promise<SearchResult>`
  - `history-authors` → `historyAuthors(since: HistorySince)`
  - `history-containment` → `historyContainment(repo: string, sha: string, isDeep: boolean): Promise<LineContainment[]>`
  - `history-ticket-summary` → `historyTicketSummary(hits: CommitHit[], key: string): Promise<TicketRepoSummary[]>`
  - `history-freshness` → `historyFreshness(): Promise<Freshness[]>`
  - `history-fetch` → `historyFetch(isForced: boolean): Promise<Freshness[]>`
  - Main handlers reject a `repo`/`cwd` not in `repoIdentities(knownRepoRoots())` (return empty result) and a `sha` not matching `^[0-9a-f]{7,40}$`.

- [ ] **Step 1: Write failing tests**: `ideCommitChanges` on the root commit → files listed as added, `base` = `4b825dc6`; on the merge commit → diff vs first parent only; `ideReadCommit(..., true)` for root → `''`; invalid sha `'zz'` → `files: []`; `ideReadCommit` with `rel` `'../x'` → `null`.
- [ ] **Step 2: Run** `npx vitest run test/historygit.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** the backend, IPC handlers, preload methods, `.d.ts` and renderer types.
- [ ] **Step 4: Run** `npm test` and `npm run typecheck` — Expected: all PASS, typecheck clean.
- [ ] **Step 5: Stage** the changed files.

### Task 4: CodeView commit mode

**Files:**
- Modify: `src/renderer/src/dashboard/code/CodeView.vue`

**Interfaces:**
- Consumes: `window.api.listCommitChanges`, `readCommitFile`, `listCommitFiles` (Task 3).
- Produces: optional prop `commit?: { repo: string; sha: string } | null`. Used with `cwd = commit.repo`, `ticketKey = ''`, `ticketTitle = ''`, `canAsk = false`, `sourceSessionId = null`.

Changes (all keyed on a `isCommitMode` computed = `!!props.commit`):
- Loading changes (~778-781): commit mode calls `listCommitChanges` / `listCommitFiles`.
- File reads (~851-870, ~908-913, ~997, `readText` ~1291-1295): commit mode reads `readCommitFile(cwd, sha, path, isBase)`; never the working tree.
- `isOtherBranch` (~151) is false in commit mode.
- Reload watch (~1435) also watches `props.commit?.sha`; tab scope (~454) uses the sha as scope in commit mode.
- Hidden in commit mode: comments, ask, explain, review parts, send-to-session, viewed marks, code search panel, go-to-definition / import navigation. CodeMirror's own Ctrl+F (`search` from `@codemirror/search`) stays.

- [ ] **Step 1: Write failing tests** for any pure helper you extract (e.g. a `commitScope(sha)` in `codetabs.ts`) in `test/codetabs.test.ts`; Vue-level behaviour is checked in Task 7.
- [ ] **Step 2: Run** `npx vitest run test/codetabs.test.ts` — Expected: FAIL (skip steps 1–2 if no helper is extracted, and say so).
- [ ] **Step 3: Implement** the commit mode in `CodeView.vue`.
- [ ] **Step 4: Run** `npm test` and `npm run typecheck` — Expected: PASS.
- [ ] **Step 5: Stage** the changed files.

### Task 5: History view

**Files:**
- Create: `src/renderer/src/dashboard/history/history.ts` (pure helpers)
- Create: `src/renderer/src/dashboard/history/HistoryView.vue`, `CommitList.vue`, `CommitDetail.vue`
- Test: `test/historyview.test.ts`

**Interfaces:**
- Consumes: Task 3 `window.api.*` history methods and types; `CodeView` `commit` prop (Task 4); `Splitter.vue`, `readSize`/`writeSize`/`clampSize`, `Icon`.
- Produces:
  - `HistoryView` props `{ commit: { repo: string; sha: string } | null }`, emits `update:commit: [value: { repo: string; sha: string } | null]`, `openTicket: [key: string]`.
  - In `history.ts`: `fetchedLabel(freshness: Freshness[], now: number): string` (`'fetched 4 min ago'`, oldest non-null `fetchedAt`; `'never fetched'` when all null; `'fetching…'` when any `isFetching`), `lineChip(line: LineContainment): { text: string; title: string; state: LineState }` (`'develop ✓'`, `'release/2.4 ✓cp'` with title `'cherry-picked as <short>'` or `'equivalent patch'`, `'uat ✗'`), `summaryLabel(s: TicketRepoSummary): string` (`'krs-smarttv — SOFKRS-1234: 3 commits · develop ✓ uat 2/3 master ✗'`), `shortDate(ms: number): string` (`MM-DD`), `ticketKeyOf(subject: string): string | null`, `SEARCH_DEBOUNCE_MS = 300`.

Behaviour (from the spec, sections "Page layout" → "Commit detail"):
- Tabs row `Commits` (active) / `Branches` / `Files` (disabled, "soon"); right side freshness label + ⟳ (`historyFetch(true)`).
- On mount and on activate: `historyRepos`, `historyFreshness`, then `historyFetch(false)` in background; when it resolves, re-run the current search.
- Left pane: search input (debounced 300 ms; a newer request's result wins via a request counter), repo / author / since selects, ticket summaries (ticket kind), result list (`CommitList`), truncation note `'showing 200 — narrow the search'`. ↑/↓ moves selection, Enter emits `update:commit`.
- Visible rows lazily get ancestry chips (`historyContainment(repo, sha, false)`), e.g. with `IntersectionObserver`.
- Right pane `CommitDetail`: subject, body (collapsed after 6 lines), author name + email, date, short hash + copy, parents (merge note `'merge — diff against first parent'`), repo name, ticket chip → `openTicket`, deep chips (`historyContainment(repo, sha, true)`), then `<CodeView :commit="commit" :cwd="commit.repo" ticket-key="" ticket-title="" :can-ask="false" :source-session-id="null" />`.
- Commit body: fetch via an extra field or reuse `parseLog` with `%b`; builder's choice, but body must not be part of `CommitHit.subject`.
- Styling: reuse the MR view's classes/CSS variables (`src/renderer/src/dashboard/mr/`), no new colour literals.

- [ ] **Step 1: Write failing tests** for `fetchedLabel`, `lineChip`, `summaryLabel`, `shortDate`, `ticketKeyOf` with the exact strings above.
- [ ] **Step 2: Run** `npx vitest run test/historyview.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `history.ts` and the three components.
- [ ] **Step 4: Run** `npm test` and `npm run typecheck` — Expected: PASS.
- [ ] **Step 5: Stage** the new files.

### Task 6: Page, sidebar, back/forward and KeepAlive

**Files:**
- Modify: `src/renderer/src/dashboard/dashboard.ts:9` — add `'history'` to `DashboardPage`.
- Modify: `src/renderer/src/dashboard/Sidebar.vue:20-26` — entry `{ page: 'history', label: 'Git history', icon: 'branch', isSoon: false }` after `mrs`.
- Modify: `src/renderer/src/dashboard/navhistory.ts:1` — `kind: 'ticket' | 'mr' | 'commit'`; add `commitKey(repo: string, sha: string): string` (`${repo}@${sha}`) and `parseCommitKey(key: string): { repo: string; sha: string } | null` (split on last `@`).
- Modify: `src/renderer/src/dashboard/DashboardApp.vue`:
  - `selectedCommit = ref<{ repo: string; sha: string } | null>(null)`.
  - `isHostsPage` (~102) includes `'history'` (full page, no list).
  - `counts` (~365) `history: 0`, `PAGE_TITLES` (~402) `history: 'Git history'`.
  - `currentEntry` (~197): `page === 'history' && selectedCommit` → `{ kind: 'commit', key: commitKey(...) }`.
  - `isEntryAlive` (~207): `commit` → `true`. `goBack` (~211): `commit` → `page.value = 'history'`, `selectedCommit.value = parseCommitKey(key)`.
  - Inside `<KeepAlive>` (~602), after `CoordinatorView`: `<HistoryView v-else-if="page === 'history'" key="history" v-model:commit="selectedCommit" @open-ticket="openTicket" />`.
- Test: `test/navhistory.test.ts`, `test/dashboard.test.ts` if it covers page lists.

- [ ] **Step 1: Write failing tests**: `commitKey('C:\\r\\a', 'abc1234')` round-trips through `parseCommitKey`; a repo path containing `@` (`'C:\\u@x\\r'`) still parses; `parseCommitKey('nope')` → `null`; `pushEntry` dedupes two equal commit entries.
- [ ] **Step 2: Run** `npx vitest run test/navhistory.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** the changes above.
- [ ] **Step 4: Run** `npm test` and `npm run typecheck` — Expected: PASS.
- [ ] **Step 5: Stage** the changed files.

### Task 7: Check in the running app

Needs the user's consent first: `npm run dev` from the worktree takes over the bridge (`~/.claude/cockpit.json`) from the installed Cockpit. Ask through AskUserQuestion before starting it.

- [ ] **Step 1:** After consent, start the dev server (`run_in_background`), then dispatch a `browser-recorder`-style subagent (or `general-purpose` with Playwright on the Electron window if available) with this checklist; it returns a text verdict per item:
  - Sidebar shows "Git history"; page opens; tabs Branches/Files are disabled.
  - Freshness label changes from "fetching…" to "fetched N min ago"; ⟳ forces a fetch.
  - A real ticket key from a local repo lists only its commits; summary row shows main-line chips; a cherry-picked release shows `✓cp`.
  - A short hash opens the commit; the diff matches `git show <sha> --stat` (file list and counts).
  - Author filter with empty text lists that author's commits in the date window.
  - Root/merge commit opens without error (if available locally).
  - Switch to Orchestrator and back: query, results and selected commit are kept. Mouse back / Alt+← returns to a previous commit.
  - An MR diff and a ticket's Code tab still look and work as before.
- [ ] **Step 2:** Fix what fails (each fix: test first where pure logic is involved), re-run `npm test` + `npm run typecheck`, re-check the failed items.
- [ ] **Step 3:** Stop the dev server you started (by its task id).
