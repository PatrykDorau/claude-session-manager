# Missing worktree: say it plainly and restore it from Cockpit

## Why

Resuming an older session of SOFRMPT-3868 (2026-12-01) printed `spawn C:\Users\ASSET-17300\AppData\Roaming\npm\node_modules\@anthropic-ai\claude-code\bin\claude.exe ENOENT` in the Code tab. `claude.exe` exists. The session's folder, `tigo-fo-smarttv/.claude/worktrees/SOFRMPT-3868`, was deleted after the MR was merged. Node reports a missing `cwd` as `ENOENT` on the executable (checked: `spawn(node.exe, …, { cwd: 'C:/nope/missing' })` gives `spawn C:\nvm4w\nodejs\node.exe ENOENT`). The user wants Cockpit to say what is really missing and to fix it from the app, without a terminal.

## What happens today

- `openTerminalNow` (`src/main/index.ts`) checks only that the session and `claude.exe` exist, then runs `spawnBackground(exe, s.projectPath, …)` and, for attach, `ptyHost.open(…, s.projectPath, …)`. Nothing checks that `s.projectPath` exists.
- The error string reaches `ClaudeTerminal.vue`, which shows it in the overlay (`<span class="warn">`).
- The "Older sessions…" select in `TicketView.vue` shows `name · ago` and nothing about the folder.
- Each session already carries `gitBranch` (from the transcript, `scanner.ts` → `aggregate.ts` → renderer `Session`).
- The dev-server route already guards its folder (`Folder not found: …`), and `linkNodeModules(worktree, repo)` already links `node_modules` into a new task worktree.

## Goals

1. **Plain message.** Resuming or attaching a session whose folder does not exist does not spawn anything. The Code tab shows: the folder is missing (full path), the session's branch, and where Cockpit can restore it from.
2. **Restore button.** The message has a button "Restore worktree (from <source>)". The source is chosen in this order:
   1. the local branch `gitBranch`, if it exists;
   2. `origin/<gitBranch>`, if it exists after `git fetch origin`;
   3. `origin/develop`, as a detached HEAD. The button and the message say plainly that the code will not match what the session talked about.
   Clicking runs `git worktree prune`, then `git worktree add` at the same path, links `node_modules` and resumes the session in the tab.
3. **Marker in the list.** Sessions whose folder does not exist are marked in "Older sessions…" (e.g. `SOFRMPT-3868 · 14d · folder deleted`) and on their tab, so the problem is visible before clicking.
4. **Failure is visible.** If `git` fails (branch checked out in another worktree, no `origin/develop`, path not under `<repo>/.claude/worktrees/`), the tab shows git's message and no button that cannot work.

## Non-goals

- No automatic restore without a click.
- No restore of a main checkout or of folders outside `<repo>/.claude/worktrees/<name>`: message only.
- No new branch with the old name in the `origin/develop` case (a detached HEAD cannot be pushed by accident under the merged branch's name).
- No dev server or Chrome start after a restore.

## Approaches

- **A. Check before resume, message and button.** Covers goals 1, 2 and 4.
- **B. A plus the marker in the list and tab.** Picked by the user: the problem is visible before clicking.
- **C. Silent restore on resume.** Rejected: works against "it has to be explicit", and in the `origin/develop` case it would quietly give a folder with unrelated code.

## Decisions

- User: restore source falls back to `origin/develop` when the branch exists neither locally nor on origin.
- User: approach B.
- User: work happens in the main checkout on `fix/session-tabs-and-forks`, next to the staged changes there.
- Claude's call: `origin/develop` restore uses a detached HEAD.
- Claude's call: the repo root is the part of the path before `/.claude/worktrees/`; the folder existence check runs per unique `projectPath` during the session scan.
- Claude's call: `git worktree prune` runs before `add`, because a deleted folder that git still has registered makes `git worktree add` refuse the path.

## Left to the builder

- Exact IPC shape (`openTerminal` returning a structured "folder missing" result vs. a separate query).
- Wording and styling of the overlay and marker, matching `ClaudeTerminal.vue` and `TicketView.vue`.
- Unit tests for the pure parts: repo root from a worktree path and the choice of restore source.
