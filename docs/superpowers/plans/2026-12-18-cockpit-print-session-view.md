# Cockpit — read-only view of `claude -p` runs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A live `claude -p` session shows a read-only, auto-refreshing step list instead of the "Take over here" card, with "Take over…" (wait / stop now) and "Pin to ticket…" (marked `side run`).

**Architecture:** Main detects print runs from the agents list pid + pid file `entrypoint` (`sdk-cli`), with a command-line fallback, and exposes a new terminal mode `'print'`, a steps IPC and take-over IPCs. The renderer's `ClaudeTerminal.vue` renders a new `PrintRunView.vue` for that mode and polls only while visible. Side runs reuse the manual ticket pin plus a persisted `sideRuns` list.

**Tech Stack:** Electron, Vue 3 `<script setup>` + TS, vitest.

**Spec:** `docs/superpowers/specs/2026-12-17-cockpit-print-session-view-design.md` — read it first; it is the source of truth.

## Global Constraints

- Named exports only; every arrow function assigned to a named `const` (callbacks and IPC handlers included where the file's neighbours allow); no code comments; booleans prefixed `is`.
- Smallest diff in existing files; no reformatting or renames of untouched code.
- Print run = live session whose pid file has `entrypoint === 'sdk-cli'`, fallback: its process command line has `-p`/`--print` as an option token.
- An open Cockpit pty wins over `'print'`. Background agents and all other modes behave exactly as before.
- Steps: reuse `agentMessages` (`src/main/sessions/agents.ts`, `MAX_STEPS = 300`); no extra cap.
- Polling: read on open/activate when visible, then every 3000 ms while the host is visible and `document.visibilityState === 'visible'`; never while hidden; stop after one last read once `isRunning` is false.
- Take-over "wait" state is in memory only (cleared by Cancel, tile close, restart). "Stop now" kills by pid from the print map, never via the `--resume` matcher.
- Confirmation text for stop now, verbatim: "The headless run is stopped and the session continues here with its whole conversation. Its current turn stops."
- Badge label, verbatim: `side run`.
- After each task: `npm test` and `npm run typecheck` green; eslint adds no new errors on touched lines.
- **No commits.** "Stage" = the controller runs `git add`; implementers only `git add -N` new files.

## Review Focus

1. **Prompt text containing `-p`** (`claude --resume X "fix the -p flag"` from an interactive launcher): not a print run — Task 1 test `isPrintCommand`.
2. **Pid file missing or unreadable** (race at process start/end): fall back to the command line, never throw — Task 1 test `printRunsOf`.
3. **Session already open in a Cockpit pty and also running `-p --resume`**: mode stays `'attach'` — Task 1 test `terminalMode`.
4. **Wait-take-over pending when the tile is closed or Cockpit's refresh sees the session gone mid-turn**: opens once, never twice; closed tile cancels — Task 3 test `dueTakeOvers`.
5. **`/clear` continuation of a pinned side run**: marker carried to the new id — Task 4 test `carryOver`.

---

### Task 1: Print-run detection (pure)

**Files:**
- Create: `src/main/sessions/printruns.ts`
- Modify: `src/main/terminal/terminal.ts` (`TerminalMode`, `terminalMode`)
- Test: `test/printruns.test.ts`, existing terminal-mode tests (grep `terminalMode(` in `test/`)

**Interfaces:**
- Produces:
  - `isPrintCommand(commandLine: string): boolean` — true when `-p` or `--print` appears as an option token before the first non-option argument (the prompt).
  - `isPrintEntry(pidFile: { entrypoint?: string } | null): boolean` — `entrypoint === 'sdk-cli'`.
  - `printRunsOf(agents: { sessionId: string; pid: number | null; kind: string }[], pidFileOf: (pid: number) => { entrypoint?: string } | null, commandLineOf: (pid: number) => string | null): Map<string, number>` — non-`background` agents with a pid whose pid file says print, or (pid file null) whose command line says print.
  - `TerminalMode` gains `'print'`; `terminalMode(s: { isBackground; isLive; isAttachedElsewhere; isPrint; isPtyOpen })` returns `'print'` when `!isBackground && isLive && isPrint && !isPtyOpen`, otherwise exactly today's result.

- [ ] **Step 1: Write failing tests**: `isPrintCommand('claude.exe -p --model haiku "x"')`→true; `('claude.exe --print "x"')`→true; `('claude.exe --resume 1234 "fix the -p flag"')`→false; `('claude.exe attach 76390463')`→false. `isPrintEntry({entrypoint:'sdk-cli'})`→true, `({entrypoint:'cli'})`→false, `(null)`→false. `printRunsOf`: interactive agent pid 1 with pid file sdk-cli → `Map{id→1}`; pid file null + command line `-p` → included; background agent → excluded; pid null → excluded. `terminalMode`: print+live → `'print'`; print+pty open → today's value; background → unchanged; all existing cases unchanged.
- [ ] **Step 2: Run** `npx vitest run test/printruns.test.ts` — FAIL.
- [ ] **Step 3: Implement.** Update every caller of `terminalMode` to pass the two new fields (`isPrint: false`, `isPtyOpen` real) so behaviour is unchanged until Task 2.
- [ ] **Step 4: Run** focused tests, `npm test`, `npm run typecheck` — PASS.

### Task 2: Main wiring — print map, mode, steps IPC

**Files:**
- Modify: `src/main/core/processes.ts` (`AgentInfo` gains `pid: number | null` from `RawAgent.pid`; `listAgents`)
- Modify: `src/main/index.ts` (`refreshAgents` rebuilds `printRuns`; `modeOf`; new handler `session-steps`)
- Modify: `src/main/sessions/agents.ts` only if `agentMessages` is not exported (export it)
- Modify: `src/preload/index.ts`, `src/preload/index.d.ts`, `src/renderer/src/types.ts` (`TerminalMode` + `'print'`, `SessionSteps`)
- Test: `test/printruns.test.ts` (steps reader), existing `listAgents` tests if any

**Interfaces:**
- Consumes: Task 1 helpers.
- Produces:
  - main `printRuns: Map<string, number>` (session id → pid), rebuilt in `refreshAgents` with `printRunsOf(list, readPidFile, commandLineOfPid)`; pid file = `~/.claude/sessions/<pid>.json` (reuse the existing reader behind `sessionFiles()`); command lines from `claudeProcesses()`.
  - `readSessionSteps(file: string | null): Promise<AgentStep[]>` in `printruns.ts` — `[]` for null/unreadable, else `agentMessages(lines)`.
  - IPC `session-steps` → `window.api.getSessionSteps(id: string): Promise<{ steps: AgentStep[]; isRunning: boolean }>`; `isRunning = printRuns.has(id)`; id validated `^[\w-]+$`.
  - renderer types: `TerminalMode` includes `'print'`; `SessionSteps = { steps: AgentStep[]; isRunning: boolean }` (reuse the renderer's existing `AgentStep` type).

- [ ] **Step 1: Write failing tests** for `readSessionSteps` (temp JSONL with one user prompt, one assistant text, one tool_use → 3 steps in order; missing file → `[]`).
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** the wiring. `modeOf` passes `isPrint: printRuns.has(id)`, `isPtyOpen: ptyHost.isOpen(id)`.
- [ ] **Step 4: Run** focused, `npm test`, `npm run typecheck` — PASS.

### Task 3: Take over — wait or stop now

**Files:**
- Modify: `src/main/sessions/printruns.ts`, `src/main/index.ts`, preload + `.d.ts`
- Test: `test/printruns.test.ts`

**Interfaces:**
- Produces:
  - `dueTakeOvers(pending: Set<string>, liveIds: Set<string>): string[]` — pending ids no longer live.
  - main `pendingTakeOvers: Set<string>`; after each `refreshAgents`, for each due id: delete from the set, `openTerminal(id, …)` via the existing resume path and send `focus-session` (or the existing focus event the dashboard already handles — reuse, do not invent a second one) to the dashboard.
  - IPC `print-take-over` → `window.api.takeOverPrint(id: string, how: 'wait' | 'now'): Promise<{ error: string | null }>`; `'now'` shows the Electron confirmation dialog (pattern of `takeOverInteractive`, text from Global Constraints), on confirm `killProcess(printRuns.get(id), true)` then adds the id to `pendingTakeOvers` (so it opens as soon as the session is gone); `'wait'` only adds it.
  - IPC `print-take-over-cancel` → `window.api.cancelPrintTakeOver(id: string): void`; also called by the renderer when the tile is closed.
  - `window.api.isPrintTakeOverPending(id): Promise<boolean>` for the view's "waiting" state after remount.

- [ ] **Step 1: Write failing tests**: `dueTakeOvers({a,b}, {b})` → `['a']`; empty pending → `[]`; calling the drain logic twice with the same inputs after deletion yields nothing the second time (extract `drainDue(pending, liveIds): string[]` that also deletes, test that).
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** focused, `npm test`, `npm run typecheck` — PASS.

### Task 4: Side runs — pin to ticket with marker

**Files:**
- Modify: `src/main/core/store.ts` (default `sideRuns: []`, load validation), `src/main/sessions/continuation.ts` (`carryOver` copies `sideRuns` like `ticketOverride`), `src/main/index.ts` (session mapping adds `isSideRun`; pin IPC; main-session selection skips side runs)
- Modify: `src/renderer/src/types.ts` (`Session.isSideRun: boolean`), `SessionRow.vue` (badge), preload + `.d.ts`
- Test: existing store / continuation tests (`test/store*.test.ts`, `test/continuation*.test.ts`)

**Interfaces:**
- Produces:
  - IPC `session-pin-side` → `window.api.pinSideRun(id: string, key: string): Promise<{ error: string | null }>` — sets the ticket override exactly like the existing manual pin (find it: the handler that writes `appState.ticketOverride`) and adds the id to `appState.sideRuns`.
  - `Session.isSideRun` in the pushed session list.
  - Badge `side run` next to the ticket key in `SessionRow.vue` and in the print view header.
  - Main-session rule: wherever a ticket picks its session to open/select by default (start at `findNewest`, `src/main/index.ts` ~856, and `TicketView.vue`), skip `isSideRun` sessions while another session of that ticket exists. List every place changed in the report.

- [ ] **Step 1: Write failing tests**: `carryOver` moves a `sideRuns` entry from old id to new id; store load drops a non-array `sideRuns` and keeps valid strings; if a pure selector is involved (e.g. `mainSessionOf(sessions)`), test that a side run loses to a non-side session and wins when alone.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** focused, `npm test`, `npm run typecheck` — PASS.

### Task 5: Print view in the renderer

**Files:**
- Create: `src/renderer/src/dashboard/terminal/PrintRunView.vue`, `src/renderer/src/dashboard/terminal/printpoll.ts`
- Modify: `src/renderer/src/dashboard/terminal/ClaudeTerminal.vue` (render `PrintRunView` when `mode === 'print'`), `sessions/AgentView.vue` only to extract its step list into a shared component if needed (no visual change)
- Modify: mode consumers `PanelCell.vue`, `TicketView.vue`, `MrView.vue`, `QuickActions.vue`, `ContextChip.vue`, `PromptSearch.vue` — treat `'print'` exactly like `'external'`
- Test: `test/printpoll.test.ts`

**Interfaces:**
- Consumes: `getSessionSteps`, `takeOverPrint`, `cancelPrintTakeOver`, `isPrintTakeOverPending`, `pinSideRun` (Tasks 2–4).
- Produces:
  - `PRINT_POLL_MS = 3000`; `isPollActive(isHostVisible: boolean, isDocVisible: boolean, isRunning: boolean): boolean`; `isPinnedToBottom(scrollTop: number, clientHeight: number, scrollHeight: number): boolean` (within 24 px).
  - `PrintRunView` props `{ sessionId: string }`, emits `takenOver: []` (ClaudeTerminal then re-reads the mode). Header: `headless run (claude -p)`, running/finished, elapsed, `Take over…` (choice: wait / stop now / cancel — in-view menu or dialog, builder's call), `Pin to ticket…` (reuse the existing ticket picker component used for manual pins), `side run` badge when pinned. While a wait is pending: "waiting for the run to finish" + Cancel.

- [ ] **Step 1: Write failing tests** for `isPollActive` (all combinations; false when any is false) and `isPinnedToBottom`.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement**; timers cleared on hide/deactivate/unmount. **Step 4: Run** focused, `npm test`, `npm run typecheck` — PASS.

### Task 6: Check in the running app

Blocked while the installed Cockpit runs (shared userData `claude-cockpit` → single-instance lock, see the handoff). Ask the user through AskUserQuestion how to run it. Checklist for the subagent: start `claude -p --model haiku "Write the numbers from 1 to 1500 in English words, one per line."` in a project folder; its tile shows the step list and refreshes while visible, not while another tab is shown; "Take over… → wait" opens the session interactively when the run ends; "stop now" asks for confirmation, then opens it; "Pin to ticket" shows the key with `side run`, and the ticket still opens its main session; an interactive and a `--bg` session look exactly as before.
