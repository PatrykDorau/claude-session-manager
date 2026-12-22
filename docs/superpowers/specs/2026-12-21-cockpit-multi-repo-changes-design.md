# Cockpit — changes from every repo a ticket touches

## Intent

Some tickets touch more than one repository, e.g. a Smart TV app (`kan-fo-smarttv`) and `player-web`. Today the ticket view's Work tab shows one `CodeView`, fed by `session.projectPath` of the ticket's session (`TicketView.vue` ~:793 → IPC `ide-changes` → `codeview.ts` `ideChanges(cwd)`). Changes made in the second repo are invisible in Cockpit. The user wants to see every change the task made, in every repo, from the ticket view.

The second repo's changes come about in different ways, and all of them happen (user):
- the same Claude session, started in the STV worktree, edits files in the main `player-web` checkout (e.g. `npm link`ed);
- `player-web` has its own worktree or branch named with the ticket key;
- a separate Claude session runs in `player-web`, pinned or not to the same ticket.

## Goals

- The Work tab's code area lists every repo of the ticket and lets the user switch the `CodeView` between them.
- Repos are found automatically, and the user can add a missing repo or hide a wrong one by hand (user picked approach C).
- For a repo where the work is not on a ticket branch (main checkout), the view shows all of that repo's changes, with files the ticket's sessions edited highlighted and the rest greyed (user).
- With a single repo, the view looks exactly as today (no repo bar).

## Non-goals

- One merged diff list across repos. One `CodeView` shows one repo at a time.
- MR tab changes per repo, creating MRs in the second repo, server/Chrome per repo.
- Catching edits that never went through `Edit`/`Write`/`MultiEdit`/`NotebookEdit` (Bash `sed`, scripts, `npm` codegen). Those files still appear in the repo's diff, just not highlighted.

## Anti-goals

- Slowing the ticket view: discovery must not block the first render of the existing repo, and must not rescan every transcript on every refresh.
- Showing a repo that has nothing to do with the ticket without a way to hide it.
- Changing what the single-repo case shows.

## Approaches

- **A. Automatic discovery + repo bar.** Zero clicks; a wrong or missing repo can't be fixed.
- **B. Manual "Add repo" only.** Predictable, but easy to forget, and edits made by the session go unseen until the user adds the repo.
- **C. A plus manual add/hide.** Covers every way the second repo appears. Bigger scope. **Picked by the user.**

## Design

### Discovery (main process)

A ticket's repos = (auto-found ∪ manually added) − hidden, keyed by repo top-level folder (`git rev-parse --show-toplevel`, compared with `sameFolder`). Sources:

1. **The ticket's own session folders**: `projectPath` of every session linked to the ticket (today's source, always first in the list).
2. **Files edited by the ticket's sessions**: `file_path` of `Edit`, `Write`, `MultiEdit`, `NotebookEdit` tool uses in those sessions' transcripts, mapped to their repo top level. Files outside any git repo are ignored. The set of edited paths per repo is kept too; it drives the highlight.
3. **Branches/worktrees with the ticket key**: for each known project (the projects list in `tasks/projects.ts`), a worktree whose branch name contains the ticket key (case-insensitive, `git worktree list --porcelain`) adds that worktree's folder.
4. **Sessions in other repos pinned to the ticket**: already covered by 1 if they are linked to the ticket; nothing extra.

Manual entries: `+ Add repo` opens a folder picker; the chosen folder's top level is stored. `Hide` on an auto-found repo stores it as hidden. Both are persisted per ticket in the store (new fields alongside `ticketOverride`/`sideRuns`, e.g. `ticketRepos: Record<ticket, string[]>`, `ticketReposHidden: Record<ticket, string[]>`). A hidden repo can be shown again from the bar's menu.

### What each repo shows

- Repo on a branch that contains the ticket key (or the ticket session's own folder): today's `ideChanges(cwd)`, unchanged.
- Any other repo (main checkout etc.): the same `ideChanges(cwd)` (all changes vs target + uncommitted). Files in that repo's edited-paths set are marked as the task's, others greyed. The mark is applied in the renderer from a `taskPaths: string[]` list passed next to the `BranchChanges`.

### UI (Work tab, ticket view)

With 2+ repos, a bar above the `CodeView`:

```
[ kan-fo-smarttv  12 ] [ player-web  3 ]   + Add repo
```

- Label = repo folder name; the number = changed files (for a non-ticket-branch repo, the number of task files).
- Clicking switches the `CodeView`'s `cwd`. The selection is remembered per ticket for the session of the app (not persisted).
- Right-click / `⋯` on a chip: Hide (auto-found) or Remove (manual); a hidden list at the end of the menu brings it back.
- With 1 repo: no bar, today's view. `+ Add repo` then lives in the `CodeView` header's existing menu/toolbar (builder picks the exact spot).

### Refresh

Discovery runs when the ticket view opens and when the ticket's sessions change (same triggers as `loadReadiness`). Transcript scanning is incremental per transcript file (by size/mtime), so repeated refreshes read only appended lines.

### Settled after the builder check (my calls, not the user's)

- **Which sessions count**: exactly the sessions the ticket view already lists for the ticket (`props.row.sessions`, which includes side runs and continued sessions). Nothing extra by branch or key match. Main needs a "ticket's session ids → transcript files" helper if none exists.
- **Highlight**: `taskPaths` is computed for every repo, but only shown in repos not on a ticket-key branch (on a ticket branch every change is the task's). Chip number: changed files for a ticket-branch repo, task files for the others.
- **Counts and cost**: discovery returns repos with a cheap count (`git status --porcelain` + `git diff --name-only <merge-base>` for ticket-branch repos; the size of the task-path set for the others). Full `ideChanges` runs only for the selected repo, via the existing `CodeView` load/refresh path.
- **Same repo found twice** (main checkout through edited files, plus a ticket-key worktree of the same repo): two chips, both kept, because the work may sit in either. Labels are disambiguated: `player-web · <branch>` when the name collides. Edited paths stay with the checkout they were edited in, with no re-mapping.
- **Stale entries**: manual or hidden folders that no longer exist are dropped silently during discovery and from the store on the next write. Hidden is matched by top-level folder, so a new worktree of the same repo at a new path shows up again.
- **Continuation**: the new store fields are keyed by ticket, so `continuation.ts` is not changed.
- **Transcript scan cache**: in memory only (reset on restart), incremental by file size, run asynchronously. The bar appears when discovery finishes; the first repo's `CodeView` renders immediately as today.

## Constraints

- Electron main + Vue 3 `<script setup>` + TS, vitest. Pure helpers tested (path → repo mapping input/outputs, ticket-key branch match, merge of auto/manual/hidden, edited-path extraction from transcript lines).
- Code style: named exports, every arrow function a named const, no code comments, booleans prefixed `is`, smallest diff.
- Reuse `ideChanges`, `CodeView`, `sameFolder`, the projects list, the store's per-ticket pattern; no new dependencies.

## Left to the builder

- Exact IPC names and shapes; where the folder picker lives in the single-repo case.
- How the greyed/marked styling looks in `CodeView`'s file list (prop on `CodeView`, matching existing file-row styles).
- Whether subagent transcripts (`<session>/subagents/*.jsonl`) are scanned too (recommended if cheap: implementers edit there).
