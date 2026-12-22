# Close finished sessions — design

## Intent

The user keeps several Claude sessions open in VS Code. Some belong to tickets that Jira already moved past development (**Done**, **Internal testing**, **Waiting for internal release**); they clutter the right-hand Claude column. One button in the switcher should close them after a confirmation popup in which the user can untick the ones to keep.

## Goals

- A button "Close finished sessions (N)" in the header of the **Tasks** section, visible only when N > 0.
- N = live sessions (`isLive`, not `bg`) whose `ticket` has a Jira status equal to one of `Done`, `Internal testing`, `Waiting for internal release` (case-insensitive, trimmed), read from `appState.jira[ticket].status`. These three exact names are the ones seen in the user's cached Jira data.
- Clicking opens a confirmation list: one row per session with ticket, Jira title or first prompt, project name. Every row has a checkbox, checked by default; the user unticks the sessions to keep. Sessions whose status is `working` or `waiting` carry a visible mark ("working" / "waiting for you") and are still checked.
- Confirm closes every checked session; Cancel closes the list and does nothing.
- Closing a session means: its `claude` process ends, the VS Code terminal tab that hosted it closes, and the session is removed from the restore snapshot so the Restore bar never offers it.
- The transcript stays on disk; the session can still be resumed by hand from the session list.

## Non-goals

- Statuses other than those three (Accepted, Closed, To Release, User Acceptance Testing, Code review, merged MR). The existing setting "Jira done statuses" (default `Accepted, Done, Closed`) is **not** used for this; it keeps driving the Done stage on cards only.
- Automatic closing without a click.
- Closing sessions with no ticket, or sessions of tickets in any other status.
- Closing whole VS Code windows.

## Anti-goals

- Killing the wrong process: a session of another ticket, a background/agent session, or anything that is not that session's `claude` process and its own terminal shell.
- Leaving a dead terminal tab with "process terminated" in the Claude column; that is exactly the clutter this removes.
- A closed session reappearing in the Restore bar.

## Constraints

- Windows only, Electron main process, same code style as the repo (named exports, named arrow functions for new code, `is` booleans, no comments, smallest diff).
- PID lookup: Claude writes `~/.claude/sessions/<pid>.json` (`sessionsDir()` in `src/main/paths.ts`) with `pid`, `sessionId`, `status`. Map session id → pid from these files. A file whose pid is no longer alive is ignored.
- Before killing, confirm the pid is still a `claude.exe` process (the process image name) so a reused pid is never killed.

## How it closes the tab (decided direction, to be proved by a spike)

A VS Code terminal tab closes when its shell process exits. The `claude` process's parent is the terminal's shell (the PowerShell started by the Ctrl+Alt+F9/F10 binding, or the user's default shell for older tabs). Closing = end the `claude` process tree, then end its parent shell if that parent is a shell (`powershell.exe`, `pwsh.exe`, `bash.exe`, `cmd.exe`) and not `Code.exe`.

Open risk: a shell killed with a non-zero exit code may leave the tab showing "The terminal process terminated with exit code 1". The first implementation step is a spike in a real VS Code window to see what happens. If the tab stays, the fallback order is:
1. make the resume terminal exit cleanly on its own after `claude` ends (e.g. the `RESUME_SCRIPT` runs claude without `-NoExit` semantics, so killing claude ends the shell with code 0), and
2. accept a leftover tab only for tabs not opened by the switcher, and say so in the confirmation list.

The spike result is reported to the user before building past it.

## Restore interaction

The user uses the Restore bar after a PC reboot, to bring back every session that was open. Restore itself is not changed and gets no status filter: whatever was open at shutdown, finished or not, is offered.

Sessions closed by this button were closed on purpose, so their ids are removed from `appState.restore.snapshot` and `pendingRemoval` immediately. The 10-second "closed on purpose" timer is not needed, and a shutdown right after cannot bring them back.

## Decided by me (not discussed with the user)

- The kill is forced (`taskkill /T /F` on the claude pid), so the session's MCP servers and anything it started (dev server, background task) end too. A working session may lose its last half-written transcript line; accepted.
- After claude, every shell above it is ended, walking up until the first non-shell process (`Code.exe` or anything else), so a nested shell never leaves the tab open.
- Sessions outside VS Code (the `cmd /k` window of `resumeStandalone`, Windows Terminal) are closed the same way, window included.
- If the spike forces fallback 1 (changing `RESUME_SCRIPT`), the previous F9/F10 binding is recognised as ours (like `LEGACY`), and both user profiles are re-applied after the user confirms (as with the earlier layout writes). Side effect accepted: `/exit` in claude then also closes the tab.

## Left to the builder

- IPC names, component split (a small confirmation component vs inline in `App.vue`), styling consistent with the existing `.restore` bar.
- Whether the list refreshes while open (my call: snapshot at click time; on confirm, re-check each row is still live and still Done, skip ones that are not).
- Error reporting: a session that could not be closed is reported in a single notification naming its ticket.

## Branch

My call: build on `feat/session-restore-layout`, because it relies on the restore snapshot and the resume terminal introduced there.
