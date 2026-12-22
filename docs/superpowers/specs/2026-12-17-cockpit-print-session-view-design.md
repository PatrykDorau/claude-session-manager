# Cockpit — read-only view of `claude -p` runs

## Intent
A session often starts helper runs with `claude -p` (for example an independent review). Cockpit shows each live run as a tile, but a `-p` process has no terminal, so the tile shows the "This session runs in another terminal — Take over here" card. Pressing it stops the run mid-turn. The user wants to watch such a run while it works, decide whether and when to take it over, and attach it to the task it belongs to.

## Goals
- Recognise a live session whose process is `claude -p` / `claude --print`.
- Show its progress read-only in the tile: the prompt, Claude's replies and short tool-call lines, the same shape as the subagent view (`AgentView.vue`).
- Load the steps when the tab is opened and refresh every 3 s only while the tab is visible; no reads while it is hidden or not selected.
- Offer "Take over": a choice between waiting until the run ends and then continuing here, or stopping it now and continuing here.
- Offer "Pin to ticket": the session gets the ticket key like a normal ticket session, with an extra marker that it was a side run, not the ticket's main session.

## Non-goals
- No input into a running `-p` session.
- No new window or new page; the view lives where the take-over card is today.
- No change for background (`--bg`) agents, VS Code sessions or interactive external sessions.

## Anti-goals
- Stopping a run without an explicit confirmation.
- Polling transcripts of tabs the user is not looking at.

## Approaches
- **A — poll the transcript (chosen by the user).** Main detects `-p` from the process command line; a new IPC returns parsed steps; the view reads on open and every 3 s while visible. Smallest change; reuses `agentMessages` from `src/main/sessions/agents.ts`.
- B — push new lines from a chokidar watcher on the transcript file. Instant updates, but a watcher per tile with cleanup and offsets. Rejected for complexity.
- Showing the run's terminal — impossible, a `-p` process has no PTY.

## How it works
### Detection (main)
Verified on 2026-12-17 with a real `claude -p --model haiku "…"` (Claude Code 2.1.351), started with no `--resume`/`--session-id`:
- `claude agents --json` lists it as `{ pid, cwd, kind: "interactive", sessionId, name, status: "busy" }`. Cockpit's `listAgents()` → `liveAgentIds` makes it `isLive`; that is why such runs get a tile with the `external` card today.
- Its pid file `~/.claude/sessions/<pid>.json` has `"kind":"interactive"` and `"entrypoint":"sdk-cli"`; an interactive terminal session has `"entrypoint":"cli"`.
- Its transcript is `~/.claude/projects/<project>/<sessionId>.jsonl`, the same id Cockpit uses, so `transcriptFile(id)` finds it.

Rules:
- A live session is a print run when the pid file of its process has `entrypoint === 'sdk-cli'` (primary), or when that process's command line has `-p`/`--print` as an option token (fallback when the pid file is missing). The pid comes from the agents list entry (`pid`) or the existing pid-file mapping (`sessionFiles()`, `src/main/index.ts:736`). Pure helpers `isPrintEntry(pidFile)` and `isPrintCommand(commandLine)` are tested; tests for the command line cover `claude -p "fix -p flag"`, `claude --print`, `claude --resume <id>` → false.
- Main keeps `printRuns: Map<sessionId, pid>`, rebuilt wherever `liveAgentIds` is rebuilt (`refreshAgents`), so it follows the same refresh cadence as liveness.
- `terminalMode` (`src/main/terminal/terminal.ts`) gets a new mode `'print'`: a live, non-background session in `printRuns` with no open Cockpit pty returns `'print'` instead of `'external'`. An open pty wins (the session is attached here). `TerminalMode` is updated in `src/main/terminal/terminal.ts` and `src/renderer/src/types.ts`.
- Other renderer consumers of the mode (`PanelCell`, `TicketView`, `MrView`, `QuickActions`, `ContextChip`, `PromptSearch`) treat `'print'` exactly like `'external'` (no send-prompt, no quick actions) — my call.

### Steps (main → renderer)
- New IPC `session-steps` → `window.api.getSessionSteps(id): Promise<{ steps: AgentStep[]; isRunning: boolean }>`; reads the session's transcript file (`transcriptFile(id)`) and returns `agentMessages(lines)`; `isRunning` = id still in `printRuns`. Same id validation as `readAgentRun`.
- Large transcripts: `agentMessages` already keeps the last `MAX_STEPS = 300` (`src/main/sessions/agents.ts`); no extra cap.

### View (renderer)
- `ClaudeTerminal.vue`: when mode is `'print'`, render a new `PrintRunView.vue` instead of the take-over card. It reuses `AgentView`'s step rendering (extract the step list if needed, no visual change to AgentView).
- Header: label "headless run (claude -p)", running / finished state, elapsed time, buttons "Take over…" and "Pin to ticket…".
- Polling: load on mount/activate when visible; then every 3 s while the host is visible and `document.visibilityState === 'visible'`; stop on hide, deactivate and unmount; stop when `isRunning` turns false after one last read.
- Auto-scroll to the bottom unless the user scrolled up.

### Take over
- "Take over…" opens a choice (Electron dialog like `takeOverInteractive`, or an in-view prompt; builder's call, consistent with the existing dialog):
  - **Wait for the run to finish, then continue here** — main keeps the session id in an in-memory `pendingTakeOvers` set (not persisted; cleared by Cancel, by closing the tile and by a restart). When the session stops being live (first `refreshAgents` after the process exits, whether or not the turn finished), main opens it here with the existing resume path (`openTerminal`, mode `resume`) and focuses the tile. The tile shows "waiting for the run to finish" with Cancel. All my calls.
  - **Stop now and continue here** — kill the print process by its pid from `printRuns` (`killProcess(pid, true)`), wait until the session is no longer live, then resume here. The existing `takeOverInteractive` matcher (`--resume <uuid>`, `index.ts:3356-3377`) is not used, because a plain `-p` run has no `--resume`. The confirmation text is print-specific: "The headless run is stopped and the session continues here with its whole conversation. Its current turn stops."
  - Cancel.
- After the run ends without a pending take-over, the tile disappears like any closed session (current behaviour).

### Pin to ticket
- Reuses the existing manual ticket pin (`appState.ticketOverride`, `manualTicket`).
- New persisted marker `appState.sideRuns: string[]`, set when a session is pinned from the print view. It must be added to the store defaults and load validation (`src/main/core/store.ts`) and copied by `carryOver` (`src/main/sessions/continuation.ts`) like `ticketOverride`, so `/clear` continuations and rekeys keep it.
- The session row (`SessionRow.vue`) and the tile header show the ticket key plus a badge `side run`.
- A side run never becomes the ticket's main session: wherever a ticket picks its session to open or select by default, sessions in `sideRuns` are skipped while another session of that ticket exists. The builder finds those places (start with `TicketView.vue` and `findNewest`, `src/main/index.ts:856`) and lists them in the report.

## Constraints
- Named exports, named arrow consts, no comments, `is` booleans, smallest diff (user rules).
- No commits; stage only.
- Existing modes (`attach`, `resume`, `external`, `elsewhere`) unchanged for non-print sessions.
- Tests: pure helpers (`isPrintCommand`, mode, polling decision if extracted, step cap) test-first in vitest.

## Left to the builder
- Exact `-p` token rule for the fallback; dialog vs in-view prompt for take-over.
- Cockpit's own `-p` spawns (autohandoff, judge, routines, tasks): if they show up as live tiles today, they get the same view; the builder reports whether they do.
