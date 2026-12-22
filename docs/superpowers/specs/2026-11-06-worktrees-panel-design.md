# Worktrees panel — design

## Intent

The user creates worktrees with `/worktree-create` (native `claude --worktree <name>`, path `<repo>/.claude/worktrees/<name>`, branch `worktree-<name>`). They pile up and there is no single place to see them, reopen one, or get rid of it. The switcher already detects worktree sessions (`Session.worktree`, `Session.repo`, badge ⑂). Add a button that lists every worktree that has Claude sessions, with Open and Delete.

## Goals

- A button "Worktrees (N)" in the Tasks header next to "Close finished sessions", visible when N > 0. N = number of distinct worktree folders among known sessions (`worktree === true`, grouped by normalized `projectPath`).
- It opens a dialog listing one row per worktree folder, sorted by parent repo then name:
  - parent repo (`repo`) and worktree name (last segment of the folder);
  - branch (`gitBranch` of its newest session);
  - session count and whether one is live now;
  - "uncommitted changes" mark when `dirty`.
- **Open**: opens the worktree folder in VS Code and resumes its newest session via the existing resume path (`resumeOrNotify`, same right-column layout). If its newest session is already live, focus it instead (`focusOrOpen`).
- **Delete**: after confirmation:
  1. close the worktree's live sessions with the existing close mechanism (`closeSessions` in `index.ts`, the kill chain and restore-snapshot forgetting);
  2. `git worktree remove --force <path>` run from the parent repo root (not from inside the worktree);
  3. `git branch -D <branch>` for that worktree's local branch;
  4. the row disappears.
- Confirmation is a second step inside the dialog naming the worktree. If the worktree has uncommitted changes, or its branch has commits not on any remote (`git log <branch> --not --remotes` non-empty), the confirmation says so explicitly ("uncommitted changes will be lost", "N unpushed commits will be lost") and needs a second, separate click on a red "Delete anyway" button.

## Non-goals

- Worktrees without any Claude session (plain `git worktree list` entries).
- Creating worktrees from the switcher.
- Deleting remote branches — never (user's global rule).
- Deleting the session transcripts.

## Anti-goals

- Deleting anything outside the worktree folder and its own local branch: never the parent repo's main worktree, never a branch other than the worktree's own.
- Running delete on a folder that is not a linked worktree (`.git` must be a file pointing into `<repo>/.git/worktrees/`).
- Leaving the app in a stuck state after a failed git command — show the git error in the row.

## Constraints

- Same style rules: named exports, named arrow functions for new code, `is` booleans, no comments, smallest diff.
- Send plain arrays/objects over IPC (no Vue reactive proxies).
- Parent repo root = parent of `git -C <worktree> rev-parse --path-format=absolute --git-common-dir`.
- Branch = `git -C <worktree> rev-parse --abbrev-ref HEAD` at delete time (not the cached `gitBranch`); skip `branch -D` if it is `HEAD` (detached) or equals the parent repo's current branch.

## Decided by me (not discussed with the user)

- Placement next to the close button; dialog styled like `CloseFinishedDialog.vue`.
- Rows come from known sessions only (what the switcher already scans), no filesystem walk.
- After delete, the sessions of that worktree stay in the session list as closed history; they can no longer be resumed because the folder is gone, so they are dropped from the restore snapshot (`forgetSessions`).

## Settled after the builder check (my calls)

- **Closing sessions.** `closeSessions` only accepts finished-ticket candidates, so its kill core is extracted into a function that takes session ids directly (session files → `sessionPid` → `killChain` → `killProcess` → verify gone → `closedIds` + `forgetSessions`). "Close finished sessions" keeps calling it with its filtered candidates; Delete calls it with every live session of the worktree, background agents included.
- **Close failure stops the delete.** If any session of the worktree could not be closed, git is not run; the row shows "could not close <session>" and Delete can be retried. Open VS Code windows on the folder are not touched; if they lock files, git's error is shown in the row (suggesting to close that window).
- **Rows of deleted worktrees disappear** because a row is shown only while its folder exists (`existsSync` when rows are built). Their sessions stay in the list as history, keeping the ⑂ badge; Open on such a session falls into the existing "resume failed" path.
- **Restore snapshot.** Once the folder removal succeeds, every session whose `projectPath` matches the worktree is dropped from the restore snapshot, live or not. Nothing is dropped if removal fails.
- **Partial failure.** Folder removal fails → row stays with git's error, retry allowed. Folder removed but `git branch -D` fails → row disappears and the dialog footer shows "worktree removed, branch <name> kept: <error>".
- **Confirm data is computed on the Delete click**, with a short "Checking…" state: live HEAD branch (`rev-parse --abbrev-ref HEAD`), fresh dirty check (`git status --porcelain`), unpushed count (`git rev-list --count <branch> --not --remotes`).

## Left to the builder

- IPC names, whether the dialog is one component with a confirm sub-state.
- Unit-test the pure parts: grouping sessions into worktree rows, parsing git output, the "is linked worktree" check, the branch-skip rule.
