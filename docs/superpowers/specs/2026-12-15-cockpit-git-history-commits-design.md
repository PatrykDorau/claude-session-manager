# Cockpit — git history, part (a): commit search and commit diff

Date: 2026-12-15. Branch: `feat/ticket-link-and-tiles` (same worktree, on top of the staged ticket-link-and-tiles work).

## Intent

The user works across several repos (krs/kan/tigo Smart TV apps, Cockpit, others) and today leaves Cockpit to answer three recurring questions:

1. **Where did a ticket land?** Which repos have commits for `SOFKRS-1234`, and whether they reached `develop`, `uat`, `master`/`main`, or a release branch: to answer testers and to cherry-pick for a release.
2. **What did a change do?** Read the diff of a known commit (hash from a log, an MR, or later from blame).
3. **Who changed what, and when?** Browse a colleague's or their own recent commits by author and date.

The git history view is planned in three parts, built in this order: (a) commit search and diff, (b) branch list with ahead/behind and a graph like GitLab's "Repository graph", (c) file history and blame. **This document covers only (a)**, but the page it creates is the home for (b) and (c).

## Goals

- A new sidebar page **History** with a **Commits** tab (Branches and Files tabs shown disabled, "soon").
- One search field that searches every known repo at once.
- A commit detail pane: header (message, author, date, repo, ticket chip, main-line containment) and the existing `CodeView` diff viewer showing the commit.
- Fully functional and convenient, in the app's existing style: the MR view's components, CSS variables and its diff viewer.

## Non-goals

- Branch comparison (explicitly excluded by the user).
- Branch list and graph (part b), file history and blame (part c).
- Any write action: cherry-pick, revert, checkout, reset, push.

## Anti-goals

- A second diff viewer that looks or behaves differently from MR review.
- Stale containment shown as fact ("uat ✗" because refs were never fetched) without showing how old the refs are.
- Blocking the UI while git runs across many repos.

## Approaches considered

- **A. History page + full `CodeView` in a new commit mode — chosen by the user.** Same tree, split/unified layout, diffstat and search as MR review. The page later gets Branches/Files tabs. Cost: a new mode in the 2948-line `CodeView.vue`, where branch/MR-specific features must be hidden.
- B. History page with its own light stacked-diff panel: simpler, but duplicates the diff viewer and looks different (violates the anti-goal).
- C. Search palette with a modal: fast for a known hash, poor for browsing by author/date, no home for (b)/(c).

## Design

### Page layout

```
┌ History ─────────────────────────────────────────────────────────────┐
│ [Commits] [Branches·soon] [Files·soon]          fetched 4 min ago ⟳ │
├───────────────────────────┬──────────────────────────────────────────┤
│ 🔍 SOFKRS-1234          ▾ │ fix(player): keep focus on catchup end   │
│ repo: all ▾ author: any ▾ │ a1b2c3d · Jan Kowalski · 2026-12-10 14:02│
│ since: 30d ▾              │ krs-smarttv  [SOFKRS-1234 ↗]             │
│───────────────────────────│ in: develop ✓ uat ✓ master ✗ release/2.4 ✓cp│
│ krs-smarttv  a1b2c3d 12-10 │──────────────────────────────────────────│
│  fix(player): keep focus…  │ ┌tree──────┐┌ diff (split/unified) ────┐│
│  Jan K.     develop uat    │ │ src/…    ││  CodeView, commit mode    ││
│ kan-smarttv  9f8e7d6 12-09 │ └──────────┘└───────────────────────────┘│
└───────────────────────────┴──────────────────────────────────────────┘
```

- New `DashboardPage` value `history`, a sidebar entry in `Sidebar.vue` (`TOP_ENTRIES`, after "Merge requests to review"), with an existing icon or a new one in `ui/icons`.
- Left/right split uses the existing `Splitter.vue` with a remembered size (`readSize`/`writeSize`), like other views.

### Repos in scope

- All repos from `knownRepoRoots()` in `src/main/index.ts` (session repos + `settings.projects`).
- Worktrees of the same repo must count once: dedupe by `git rev-parse --git-common-dir` (resolved to an absolute path). Use the main checkout path as the repo's identity and its folder name as the display name.

### Search

One input with auto-detection:

- `^[A-Z][A-Z0-9]+-\d+$` (ticket key): `git log --all -i --grep=<key>`, then a word-bounded post-filter in TS (the key not followed by another digit, so `SOFKRS-12` does not match `SOFKRS-1234`). Merge commits (more than one parent) are listed but excluded from the ticket summary counts.
- 7–40 hex chars: treat as a hash. `git rev-parse --verify --quiet <hash>^{commit}` in each repo; show matches. If no repo has it, fall back to a message search for the same text.
- Any other text: `git log --all -i --grep=<text>` (fixed string, `--fixed-strings`).
- Empty text: no message filter; list by the other filters (author/date). This is the "who changed what, when" mode.

Filters:

- **repo**: all / one repo.
- **author**: any / one author. The list is built from authors seen in the repos (`git shortlog -sne --all --since=<window>` or equivalent), with the user's own identity (`git config user.email`) first. Matched with `--author=<email>`.
- **since**: 7d / 30d (default) / 90d / 1y / all. Applied as `--since`.

Rules:

- `git log --all` over every repo in parallel (bounded concurrency, e.g. 4 repos at a time), newest first, merged across repos by committer date.
- Dedupe by full hash within a repo (a commit on many branches appears once).
- Limit 200 results in total; show "showing 200 of more — narrow the search" when cut.
- Debounced search (~300 ms) while typing; a newer search cancels or ignores an older one's results.
- Arguments go to `runGit` as an argument array (no shell). Validate the hash pattern and pass user text only as `--grep=` / `--author=` values.

### Result row

Repo name, short hash, date (`MM-DD`, full date and time in a tooltip), subject (one line, ellipsis), author name, and main-line chips (see below) once they are known. The selected row is highlighted. Keyboard: ↑/↓ moves the selection, Enter opens it (focus stays in the list).

### Ticket summary

When the query is a ticket key, show above the results one line per repo that has matches:
`krs-smarttv — SOFKRS-1234: 3 commits · develop ✓ uat ✗ master ✗ release/2.4 ✓`.
A main line is ✓ when it contains **all** non-merge commits of the ticket in that repo (directly or as cherry-picked copies, see below), "partial" (e.g. `uat 2/3`) when it contains some, ✗ when none.

### Main lines and containment

- Fixed set, from remote-tracking refs: `origin/develop`, `origin/uat`, `origin/master`, `origin/main`, and the newest `origin/release/*` **by tip committer date** (`git for-each-ref --sort=-committerdate refs/remotes/origin/release/`). Version sort does not work: real release branches mix versions (`release/15.2.0`) and dates/names (`release/temp-release-2026-11-17`, `release/revert-develop-for-tigo`). Missing branches are skipped (checked 2026-12-15: none of the repos under `Desktop\Projekty` has `origin/uat`, some have both `develop` and `master`).
- **Cherry-picks count as landed (user decision).** A main line contains a commit when:
  1. the commit is an ancestor of the ref (`git merge-base --is-ancestor <sha> <ref>`) → chip `✓`; or
  2. the ref has an equivalent patch: a commit reachable from the ref, not from `<sha>`, with the same `git patch-id --stable`, or with a `(cherry picked from commit <sha>)` trailer → chip `✓ cp` (tooltip: the copy's hash). Limit the patch-id scan to the ref's commits since the original's author date (e.g. `git log <ref> --since=<author date> --no-merges` piped through `git patch-id --stable`, or `git cherry`) so it stays fast.
- Containment is computed lazily: for the selected commit (detail header) and for the ticket summary, cached by `(repo, sha, ref tip)`.
- Result-row chips are filled in lazily for visible rows only and use ancestry only (step 1), never blocking the list; the detail header and ticket summary use both steps.

### Fetch freshness

- On opening the page, in the background, run `git fetch --all --prune --quiet` in every repo whose last fetch (from this page or `FETCH_HEAD` mtime) is older than 15 minutes.
- The header shows "fetched X min ago" (the oldest repo's age) and a ⟳ button that fetches all repos now.
- While a fetch runs, show a small spinner; when it ends, re-run the current search and containment.
- Fetch failures (offline, auth) show per repo in a tooltip on the freshness label; search still works on local refs.
- Fetch must never prompt: run it with `GIT_TERMINAL_PROMPT=0` and `GCM_INTERACTIVE=never` (today `runGit` in `src/main/core/processes.ts` passes no env, so add an optional env parameter or a dedicated fetch helper). Repos that need interactive auth fail quietly and show in the freshness tooltip (design author's call, open to the user's correction).
- At most one fetch per repo at a time; a concurrent git ref lock error from a running session is treated as a normal failure, not retried in a loop.

### Commit detail

- Header: full subject and body (body collapsed past a few lines), author name and email, author date, short hash with copy button, repo name, ticket chip that opens the ticket the way other ticket chips do, and the containment chips.
- Parent hashes shown; a merge commit says "merge — diff against first parent".
- Below: `CodeView` in commit mode.

### CodeView commit mode

- New optional prop `commit?: { repo: string; sha: string } | null`.
- Backend in `src/main/git/codeview.ts`, wired as IPC like `ide-ref-changes`:
  - `ideCommitChanges(cwd, sha)` → `BranchChanges` with `isReadOnly: true`: `git diff --name-status/--numstat/--raw <sha>^ <sha>` (root commit: the empty tree `4b825dc642cb6eb9a060e54bf8d69288fbee4904`; merge commit: first parent).
  - `ideReadCommit(cwd, sha, rel, isBase)` → `git show <sha>^:<rel>` or `<sha>:<rel>`.
  - `ideCommitFiles(cwd, sha)` → `git ls-tree -r --name-only <sha>` if the tree/search needs it.
  - Validate `sha` against `^[0-9a-f]{7,40}$` and `rel` with `safeRelPath`.
- In commit mode hide everything tied to a branch, MR or session: comments, ask, explain, review actions, send-to-session, "viewed" marks if they are keyed by branch. Keep tree, split/unified layout and diffstat.
- Also hide the code search panel and go-to-definition in commit mode: today they read the working tree (`useCodeSearch` → `git grep --untracked` in `src/main/git/ide.ts`; `readText` falls back to `readFile` in `CodeView.vue`), so they would show the current checkout, not the commit. CodeMirror's in-file search (Ctrl+F in the editor) stays. (Design author's call, open to the user's correction; commit-aware search can come later.)
- Existing CodeView contracts commit mode must handle (verified in code):
  - `ticketKey`, `ticketTitle`, `canAsk`, `sourceSessionId` are required props (`CodeView.vue:57-62`): pass neutral values (`''`, `false`, `null`).
  - `isOtherBranch` (`CodeView.vue:151`) would hide the changes when the branch name lacks `ticketKey`: it must be false in commit mode.
  - The reload watch keys on `cwd`, `branchRef`, `pushedMr`: it must also react to `commit`.
  - Existing modes (working tree, branch ref, MR) must behave exactly as before.

### Navigation and state

- Add a `commit` kind to `navhistory.ts` (`NavEntry.kind` is `'ticket' | 'mr'` today) with key `'<repo>@<sha>'`, and extend `isEntryAlive` / `goBack` in `DashboardApp.vue` so back/forward returns to a previously opened commit. The selected commit therefore lives where `DashboardApp` can set it (a prop/model of the History view), not only inside the view.
- The History view renders inside the existing `<KeepAlive>` in `DashboardApp.vue` (today only Coordinator, MR and Ticket views are kept alive; full pages like Flow or Insights are not), so query, filters, results and the selected commit survive switching pages.

## Constraints

- Electron app: git runs in main via `runGit` (`src/main/core/processes.ts`), the renderer calls it through preload IPC (`src/preload/index.ts` / `index.d.ts`).
- Code style from the user's rules: named exports only, named arrow functions, no comments, booleans prefixed `is`, smallest diff in existing files.
- Tests: vitest (`npm test`), typecheck must stay clean. Pure logic (query detection, result merge/dedupe, containment summary, ticket summary) lives in plain `.ts` modules with unit tests.
- Lint already fails on pre-existing parse errors in `OrchestratorView.vue` and `index.ts`; not ours to fix.
- Before reporting done: a subagent checks the page in the running app (dev server from the worktree, only with the user's consent, since it takes over the bridge from the installed Cockpit).
- No commits; the user commits.

## Left to the builder

- Exact component split (e.g. `HistoryView.vue`, `CommitList.vue`, `CommitDetail.vue` under `src/renderer/src/dashboard/history/`).
- Icon choice, exact debounce and concurrency numbers.
- How `CodeView` internally branches on commit mode, as long as hidden features don't leak and existing modes are unchanged.
