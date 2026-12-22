# Resource diet: sleeping idle sessions and a lighter Cockpit — design

## Why

The user's machine runs out of breath. On 25.11 at about 11:40, the processes around Claude took roughly 10 GB of working set:

- 14 background Claude sessions (~4.3 GB) and their pty hosts (~1.4 GB). Five of them had been idle since 24.11 17:42.
- 14 `claude attach` clients started by Cockpit, one per session, most of them for tiles nobody was looking at (~1.7 GB).
- Cockpit itself (~1.3 GB, ~9% CPU while the user was not using it).
- One Playwright MCP chain per session (~1.1 GB).

The user wants two things:

1. Sessions that have done nothing for 8 hours should go to sleep on their own and free their memory, without being lost.
2. Cockpit should stop wasting memory and CPU on things nobody looks at.

Success means that a day of normal work no longer piles up gigabytes of idle processes, and that Cockpit's idle CPU drops clearly, while every status, tile and session behaves as it does today.

## Goals

1. **Sleep after 8 h.** A background session with no activity for 8 hours is stopped and stays on the lists as a closed session. One click resumes it with its full history.
2. **Lazy attach.** A `claude attach` client runs only for a terminal the user can see. A terminal that has been hidden for a while is detached.
3. **Cheaper session scan.** The 2-second scan of all transcripts stops re-reading and re-parsing unchanged files. Cockpit sends the session list to the windows only when something changed.
4. **Fewer spawned processes.** The timers that start PowerShell, `claude agents`, `git status`, `claude --version` and `code --version` run less often, or only when needed.
5. **Lighter Playwright MCP.** Each session's Playwright MCP starts as one `node` process with a pinned version, not through `npx -y @playwright/mcp@latest`.
6. **Batched terminal output.** Terminal output reaches the renderer in batches, not one IPC message per chunk.
7. **Renderer polls pause when the window is hidden.**
8. **A dev server the user stopped stays stopped.** Today, when a task session starts, Cockpit starts its dev server with the default configuration. When the user stops it, it comes back. After the user's stop it must not start again on its own. Only the user's own start brings it back.

## Non-goals

- No change to the webpack dev server of the user's web projects. That is a project `.env.local` matter, handled separately.
- No change to Claude Code or its daemon. In particular, this work does not try to explain the 24.11 17:42 daemon respawn or the 11:40 transcript touches.
- No change to how statuses are derived (`deriveStatus`) or to the Live zones, Pinned view or ticket view layouts.
- No sleep for sessions that are not background sessions (for example a session in a VS Code terminal).
- No change to the three Playwright MCP instances that come from the user's own Claude config, outside Cockpit.

## Anti-goals

These would make the work a failure even if it technically works:

- A session that is waiting for the user (status `waiting`: a question, `AskUserQuestion` or a permission prompt) is put to sleep. **The user decided this explicitly.**
- A session that is working is put to sleep, or a turn is cut off.
- A conversation is lost, or a slept session cannot be resumed with one click.
- A tile that moves between Live zones loses its terminal or its pty. The live-zones design depends on that guarantee.
- Status changes reach the UI later than today when a transcript or marker changes. The watcher-driven path must stay about as fast as now (~1 s).

## Approaches

**Sleep after 8 h.** Two ways were considered:

- **A. A timer inside Cockpit** (chosen by the user). Every minute, Cockpit checks its background sessions and stops the ones that qualify. It reuses statuses Cockpit already derives and the stop path of `closeSessionTab`. Cost: it only works while Cockpit runs.
- **B. A separate script in Windows Task Scheduler** using `claude agents --json` and `claude stop`. It would work without Cockpit, but it would have to re-implement "waiting for the user", and Cockpit would not know a session was put to sleep. Dropped for that reason.

**The rest of the Cockpit work.** The user chose to plan all items together in one plan, rather than sleep first and the rest later, or sleep plus lazy attach only. For each item the approach below is the controller's call, with the reason given.

## Design

### Current state (verified in code)

- Timers in `wireSessions`, `src/main/index.ts:3464-3476`: `pushSessions` every 2 s, `refreshRunning` every 6 s, `refreshAgents` every 8 s, `refreshDirty` every 8 s, `refreshTaskSources` every 8 s, `probeEnv` every 30 s, and slower ones. Chokidar watchers on `projectsDir()` and `ideDir()` call `pushSessions` with a 1 s debounce, and on `sessionsDir()` they call `refreshAgents` then `pushSessions` (`:3450-3451`).
- `scanRaw`, `src/main/scanner.ts:103-152`: for every `.jsonl` under `~/.claude/projects` it runs `stat`, `readHead`, a 64 KB tail read with `parseTail` and `stageScanner.scan`. No cache keyed on size and mtime exists for the tail.
- `deriveStatus`, `src/main/status.ts`: `closed` when not live, `waiting` when needsInput, `working` when the active marker is set, a tool use is pending, or the transcript changed in the last 5 s, `checkout` when the done marker is set, else `idle`.
- `closeSessionTab`, `src/main/index.ts:3020-3048`: asks for confirmation, then `ptyHost.close`, `claude stop <id8>` for background sessions, `killSessions`, kills leftover `--resume` pids, refreshes and pushes. A closed session stays in the session list, and its terminal shows "Open session here", which resumes it (`ClaudeTerminal.vue:187`, `index.ts:2952-2959`).
- Attach: each mounted `ClaudeTerminal` in mode `attach` opens a terminal on mount (`ClaudeTerminal.vue:144`). Hidden Live tiles are kept by `retainTerminal` (`OrchestratorView.vue:599-612`), and the pool disposes a terminal, and closes its attach client, only when it has no users and is not retained (`terminalpool.ts:88-115`).
- Playwright MCP config: `playwrightServer` in `src/main/taskbrowser.ts:17-22` writes `command: 'npx', args: ['-y', '@playwright/mcp@latest', …]`.

### 1. Sleep after 8 h

- **Where:** the main process, on a 60 s timer, next to the existing hosts idle check.
- **Who qualifies** (all must hold):
  - the session is a background session (`bgAgents` has it);
  - its status is `idle` or `checkout`. `checkout` means the turn is finished but not yet seen. Its result stays in the history, so sleeping it loses nothing. *(Controller's call.)*
  - its last activity is more than 8 hours ago.
- **Never sleeps:** status `waiting` or `working`. This is checked again right before stopping, so a session that changed state since the tick is spared.
- **Last activity** is the latest of:
  - the transcript mtime;
  - the mtimes of its `needs-input`, `active` and `done` markers;
  - the last time the user typed into its terminal or sent it keys.

  Attach-client output (`lastOutputAt`) does **not** count. Every attach and re-attach repaints the terminal, so a pinned, visible session would otherwise never sleep. *(Controller's call.)* A spurious touch, like the transcript touches seen at 11:40, can only postpone sleep, never cause it. That is the safe direction. The time of the last input is kept only in memory and is lost when Cockpit restarts, and then the transcript and marker mtimes decide. *(Controller's call.)*
- **How it stops:** the stop steps of `closeSessionTab`, extracted into a function without the confirmation dialog, which both the close button and the sleep timer call. The close button keeps its dialog.
- **The user sees:**
  - the session becomes `closed` and shows the existing "Open session here" card, labelled as asleep after 8 h of inactivity;
  - no popup, and no entry in the activity log. `activitylog.ts` feeds the timesheet, so an entry there could count as worked time. *(Controller's call.)*
- **Slept set:** Cockpit persists the ids of sessions it put to sleep, with the time, in its state file. The set drives the "asleep" label and the orchestrator rule below. An id leaves the set when the session is live again. A session the user closes by hand is not in it.
- **Orchestrator jobs (user's decision): sleep, and the job stays.**
  - A session of an unfinished orchestrator job sleeps under the same rule as any other.
  - `nextJobState` (`src/main/orchestrator.ts:162-168`) today returns `finished` as soon as the job's session is `closed`. For a session in the slept set it must instead keep the job's current state, so the job does not end.
  - When the job needs its session again, Cockpit resumes it first. That covers a watch job that sees new MR comments, a handoff, and any other step that sends keys or a prompt to the session. The builder finds every such step in `orchestrator.ts` and `index.ts`.
  - If the resume fails, the job gets a log line and stays in its state. It does not finish.
- **Settings:** an on/off switch (on by default) and the threshold in hours (default 8), stored where Cockpit keeps its other user preferences. *(Controller's call; where the controls live in the UI is left to the builder.)*
- **Pinned sessions** sleep like any other. Whether a closed session keeps its tile in the Pinned grid is **unverified** and must be checked. If it drops out, pinned sessions are excluded from sleep instead. *(Controller's call.)*

### 2. Lazy attach

- A `ClaudeTerminal` in mode `attach` opens its attach client only when its terminal is visible (`isVisible()` already exists, `ClaudeTerminal.vue:29`) or focused, instead of on mount.
- A terminal hidden for **10 minutes** is detached: the attach client is closed through the existing `terminal-close` path. The background session keeps running in the daemon. *(Controller's call: long enough that switching views or moving a tile between zones never detaches, short enough to free memory within a working session.)*
- The `retainTerminal` guarantee for tiles moving between Live zones is kept: a zone move must not detach, and the 10-minute grace covers it. A test or the running app must prove it.
- A hidden terminal is never attached or resized at a tiny size. The 11x6 attach clients today shrink the real session's pty.
- On re-attach the terminal must show the session's current screen. Whether `claude attach` repaints the full TUI on connect is **unverified**. If it does not, the builder decides how to restore the view, for example by keeping the xterm buffer and only closing the client.
- `sendKeys` already opens a terminal on demand (`index.ts:2972-2978`) and keeps working.
- Attach clients opened by the main process with no renderer terminal behind them (`sendKeys`, `answerInbox`, the orchestrator; 120x32) are closed after 10 minutes without use too. That detach therefore lives in the main process (`ptyHost`), not only in `ClaudeTerminal`. *(Controller's call.)*

### 3. Cheaper session scan

- Cache per transcript file, keyed on `(size, mtimeMs)`: head, tail parse result and stage scan. An unchanged file costs only a `stat`.
- `pushSessions` sends to the windows only when the derived session list differs from the last one sent. Compare after `deriveStatus`, not the raw scan: statuses change with time (the 5 s working window), so a time-based change must still go out.
- The chokidar watchers stay the main trigger. The 2 s interval becomes a fallback every 10 s. *(Controller's call.)* Because the working window is 5 s, a session that just stopped writing still moves from `working` to `idle` within about 10 s instead of 2 s. That is accepted. The builder may instead schedule a single push at the moment the window ends.
- `pushSessions` also runs `tickJobs`, `runAutoHandoff`, `trackRestore` and the idle and context notifications. They keep their 2 s cadence on the last derived session list, without a new scan. *(Controller's call.)*

### 4. Fewer spawned processes

- `probeEnv` (`claude --version`, `code --version`) runs at start, then every 10 minutes. *(Controller's call.)*
- `refreshAgents` runs on the `sessionsDir()` watcher as today, plus a fallback every 30 s instead of 8 s.
- `refreshRunning` (PowerShell `Get-CimInstance`) runs every 30 s instead of 6 s, plus on demand after start, stop and close actions. `modeOf` stops spawning its own PowerShell per terminal open. It uses the last process list, and refreshes it at most once when the session is unknown.
- `refreshDirty` checks only folders of live sessions and folders currently shown, skips folders that no longer exist, and runs every 30 s.
- `refreshTaskSources` stays (cheap readdir).

### 5. Lighter Playwright MCP

- `playwrightServer` writes a config that runs `node <path to @playwright/mcp cli.js>` with a pinned version, instead of `npx -y @playwright/mcp@latest`.
- Cockpit resolves the path once per run. If the package is not installed, it falls back to `npx -y @playwright/mcp@<pinned version>`, so a session still gets a browser. The builder picks how the package gets installed (global npm install or a Cockpit dependency) and the version to pin. Pin the version that is in the npx cache today.
- Existing per-ticket configs are rewritten as they are today, on the next start or resume (`prepareTaskBrowser`).

### 6. Batched terminal output

- The main process collects `pty-data` per terminal and sends one IPC message per ~16 ms frame, instead of one per chunk (`ptyhost.ts:42-47`). Order within a terminal is preserved. The dev-server pty (`serverHost`, also built on `createPtyHost`) gets the same batching.

### 7. Renderer polls

- Renderer intervals (hosts every 15 s, agent tree every 30 s, and the clocks) pause while `document.hidden` and run once when the window becomes visible again.

### 8. A stopped dev server stays stopped

**Current state (verified in code).** Every start goes through the bridge route `/server` (`src/main/index.ts:2773`), which starts the server when none is running for the ticket. It has three callers:

- **Warm-up at task start.** `warmUpTask` calls `/server` with no tenant or environment, so the server profile's default choice is used (`index.ts:1119-1122`, `startServerFor` at `:2756`).
- **The session itself.** `node ~/.claude/skills/_shared/cockpit.js server --ticket <KEY>` calls `/server` (`cockpit.js:87`). Skills and the user's CLAUDE.md tell sessions to use it. Session transcripts from 24–25.11 show such calls in many ticket sessions, several times per session. A call with a different tenant or environment even stops the running server and starts a new one (`index.ts:2780`).
- **The user's Start button** in the Hosts view (`HostsView.vue:47` → `ticket-server` IPC → `/server`, `index.ts:3947`).

The user stops a server through `server-stop` (`index.ts:3895`), from the Hosts view or the ticket's server panel. Nothing remembers that stop, so the next session call starts the server again. Which of the callers restarted the server in the user's own case is unverified. Both automatic callers can do it.

**Design.**

- A stop through `server-stop` adds the ticket key to a **user-stopped set**, persisted in Cockpit's state file.
- While a key is in the set, `/server` calls from the warm-up and from `cockpit.js` do not start a server. Instead they return an error the session can read, for example: `The dev server for <KEY> was stopped by the user. Ask the user to start it in Cockpit.` They also do not stop and restart a running server on a tenant or environment mismatch.
- The user's own start (the Hosts view Start button and any other start button in Cockpit's UI) passes a flag that marks it as a user action. It always starts the server and removes the key from the set.
- Stops that Cockpit makes itself (the idle-hosts closing at `index.ts:2901`, and the mismatch restart) do not add the key to the set. *(Controller's call: only the user's stop is a "don't start again" signal.)*
- The set does not expire on its own. *(Controller's call.)* A key leaves it only when the user starts the server.

### Measuring

Before and after, with a similar set of sessions, record:

- the working set of Cockpit, the attach clients and the Playwright MCP processes;
- the number of processes Cockpit spawns per minute;
- Cockpit's average CPU over 5 idle minutes.

The plan must include this measurement, so the result is shown and not assumed.

## Constraints

- **Branch (user's decision):** the earlier work on `feat/session-restore-layout` was committed as `076a06a` on 25.11, at the user's request. This work starts on a new branch `feat/resource-diet` from `076a06a`. The line numbers in this document refer to that commit.
- The repo uses vitest. Pure logic must have tests: the sleep rule, the last-activity rule, the scan cache and the change detection.
- The user's code style applies: named exports only, named arrow functions, no comments, boolean names start with `is`.

## Left to the builder

- Where the sleep settings appear in the UI.
- How a re-attached terminal restores its screen, if `claude attach` does not repaint.
- How Playwright MCP gets installed, and the pinned version.
- Whether to schedule a single push when the 5 s working window ends.
- The order of the work, as long as each item can be measured and reverted on its own.
