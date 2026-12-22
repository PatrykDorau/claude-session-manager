# Resource Diet Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cockpit puts background sessions that have been idle for 8 h to sleep, stops wasting memory and CPU on hidden terminals, repeated scans and spawned processes, and never restarts a dev server the user stopped.

**Architecture:** Each behaviour gets a pure, unit-tested decision function in `src/main` or `src/renderer/src/dashboard`, and a thin wiring change in `src/main/index.ts`, `ptyhost.ts` or a Vue component. Sleep reuses Cockpit's existing closed state and its "Open session here" resume card. The session scan is split into an I/O rescan (watcher plus 10 s fallback) and a cheap 2 s rebuild from cached data. Idle attach clients are closed by one sweep in the main process, fed by a visibility heartbeat from the renderer.

**Tech Stack:** Electron, TypeScript, Vue 3 (`<script setup>`), node-pty, xterm.js, chokidar, vitest.

**Spec:** `docs/superpowers/specs/2026-11-25-resource-diet-design.md`

## Global Constraints

- Branch: `feat/resource-diet`, created from `076a06a`. Line numbers below refer to that commit.
- **No commits.** The user commits on their own. Each task ends with the full suite green and the changes left in the working tree for review.
- Code style: named exports only (no `export default`), every arrow function assigned to a named `const`, no comments in new code, boolean names start with `is`.
- Sleep threshold default: **8 hours**. Sleep is on by default.
- Hidden-terminal detach: **10 minutes** without a visibility heartbeat or input.
- Fallback rescan interval: **10 s**. Status rebuild stays every **2 s**.
- `probeEnv`: at start, then every **10 minutes**. `refreshAgents` fallback: **30 s**. `refreshRunning`: **30 s**. `refreshDirty`: **30 s**.
- Terminal output batching: one IPC message per terminal per **16 ms**.
- Playwright MCP version pin: **`@playwright/mcp@0.0.86`** (the version in the npx cache on 25.11).
- A session with status `waiting` or `working` is never put to sleep.
- Run `npm test` and `npm run typecheck` after every task; both must pass.

## Review Focus

1. **A session gets an answer request while asleep is about to happen.** A session that turns `waiting` between the sleep tick's decision and the stop must not be stopped. The rule is re-checked on the freshest session list right before stopping (Task 3 test: `does not sleep a session that became waiting since the tick`).
2. **A tile moving between Live zones, or a quick view switch.** It must keep its attach client. A heartbeat gap shorter than 10 minutes never detaches (Task 7 test: `keeps a terminal whose last heartbeat is 9 minutes old`).
3. **A slept orchestrator job.** It must not be marked `finished`, and must resume its session when it next sends keys (Task 4 tests).
4. **The user's own Start after a Stop.** It must start the server even though the ticket is in the user-stopped set, while a `cockpit.js` call with a different tenant must not restart it (Task 11 tests: `user start clears the block`, `blocked call does not restart on a tenant mismatch`).
5. **A status that changes only because time passes** (the 5 s working window). It must still reach the windows, even though no file changed (Task 5 test: `rebuild sends when only the working window expired`).

---

### Task 1: Sleep rule

**Files:**
- Create: `src/main/sleep.ts`
- Test: `test/sleep.test.ts`

**Interfaces:**
- Produces:
  - `export const SLEEP_HOUR_MS = 3_600_000`
  - `export interface SleepCandidate { id: string; status: Status; isBackground: boolean; transcriptMtimeMs: number; markerMtimesMs: number[]; lastInputAt: number | null }`
  - `export const lastActivityMs = (c: SleepCandidate): number` — the maximum of `transcriptMtimeMs`, every value in `markerMtimesMs` and `lastInputAt` (when not null).
  - `export const isSleepable = (c: SleepCandidate, now: number, afterHours: number): boolean` — true only when `isBackground`, `status` is `idle` or `checkout`, and `now - lastActivityMs(c) > afterHours * SLEEP_HOUR_MS`.
  - `export const sessionsToSleep = (candidates: SleepCandidate[], now: number, afterHours: number): string[]` — the ids of sleepable candidates.

- [ ] **Step 1: Write the failing tests** in `test/sleep.test.ts`:
  - `sleeps an idle background session after 8 h`: status `idle`, transcript 8 h + 1 ms ago, no markers or input → `sessionsToSleep(...)` equals `[id]`.
  - `sleeps a checkout session after 8 h`.
  - `never sleeps waiting or working`: both statuses, 20 h old → `[]`.
  - `never sleeps a non-background session`.
  - `keeps a session at exactly 8 h` (strictly greater than is required).
  - `a fresh marker postpones sleep`: transcript 20 h ago, a marker 1 h ago → `[]`.
  - `recent input postpones sleep`: `lastInputAt` 1 h ago → `[]`.
  - `honours the configured hours`: `afterHours = 2`, 3 h old → sleeps.
- [ ] **Step 2: Run and see them fail.** Run: `npx vitest run test/sleep.test.ts`. Expected: FAIL, the module is not found.
- [ ] **Step 3: Implement `src/main/sleep.ts`** with the interfaces above. `Status` comes from `../renderer/src/types`.
- [ ] **Step 4: Run and see them pass.** Run: `npx vitest run test/sleep.test.ts`. Expected: PASS.

### Task 2: Persisted state for sleep and stopped servers

**Files:**
- Modify: `src/main/store.ts` (`Settings` at `:16`, `State` at `:60-90`, `DEFAULT_SETTINGS` at `:108`, the empty state at `:200-216`, `loadState` at `:218`)
- Test: `test/store.test.ts`

**Interfaces:**
- Produces:
  - `Settings.isSleepEnabled: boolean`, default `true`
  - `Settings.sleepAfterHours: number`, default `8`. A loaded value that is not a positive number falls back to `8`.
  - `State.sleptSessions: Record<string, number>`, the session id and the time it was put to sleep (ms). Default `{}`.
  - `State.userStoppedServers: string[]`, ticket keys. Default `[]`.

- [ ] **Step 1: Write the failing tests** in `test/store.test.ts`:
  - `defaults sleep settings`: loading a file without them gives `isSleepEnabled === true` and `sleepAfterHours === 8`.
  - `rejects a bad sleepAfterHours`: `0`, `-1` and `"x"` each load as `8`.
  - `round-trips sleptSessions and userStoppedServers`: `{ a: 123 }` and `['SOFRMPT-1']` survive save and load. Non-number values in `sleptSessions` are dropped.
- [ ] **Step 2: Run and see them fail.** Run: `npx vitest run test/store.test.ts`. Expected: FAIL on the new tests.
- [ ] **Step 3: Implement** the fields in `store.ts`, reusing its `bool`, `stringList` and `isObject` helpers.
- [ ] **Step 4: Run and see them pass.** Run: `npx vitest run test/store.test.ts`. Expected: PASS.

### Task 3: Sleep wiring, label and settings

**Files:**
- Modify: `src/main/ptyhost.ts` (`write` at `:57`)
- Modify: `src/main/index.ts` (`closeSessionTab` at `:3020-3048`, `decorate` at `:449`, `wireSessions` timers at `:3464-3476`)
- Modify: `src/renderer/src/types.ts` (the `Session` type)
- Modify: `src/renderer/src/dashboard/ClaudeTerminal.vue` (closed card at `:177-190`)
- Modify: `src/renderer/src/components/SettingsPanel.vue`
- Test: `test/sleep.test.ts`, `test/ptyhost.test.ts` (new)

**Interfaces:**
- Consumes: `sessionsToSleep`, `SleepCandidate` (Task 1); `Settings.isSleepEnabled`, `Settings.sleepAfterHours`, `State.sleptSessions` (Task 2).
- Produces:
  - `PtyHost.lastInputAt: (sessionId: string) => number | null`, set by `write`.
  - In `index.ts`: `const stopSession = async (id: string): Promise<{ error: string | null }>`. This is the body of `closeSessionTab` after the dialog. `closeSessionTab` keeps the dialog and calls it.
  - `Session.sleptAt: number | null`, filled in `decorate` from `appState.sleptSessions`.
  - In `sleep.ts`: `export const pruneSlept = (slept: Record<string, number>, liveIds: Set<string>): Record<string, number>`. It drops ids that are live again.

- [ ] **Step 1: Write the failing tests.**
  - `test/sleep.test.ts`, `pruneSlept drops live ids`: `{ a: 1, b: 2 }` with live `{a}` gives `{ b: 2 }`.
  - `test/sleep.test.ts`, `does not sleep a session that became waiting since the tick`: `sessionsToSleep` applied to the fresh candidate list (status `waiting`) returns `[]`. This pins the re-check described in Step 3.
  - `test/ptyhost.test.ts` (new), with `vi.mock('node-pty')` returning a stub pty that has `onData`, `onExit`, `write`, `resize` and `kill`: after `open('a', …)` and `write('a', 'x')`, `lastInputAt('a')` is a number, and after `close('a')` it is `null`. Tasks 7 and 8 add their pty host tests to this file.
- [ ] **Step 2: Run and see them fail.** Run: `npx vitest run test/sleep.test.ts test/ptyhost.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - `ptyhost.ts`: an `inputAt` map set in `write`, cleared in `close`, moved in `rekey`.
  - `index.ts`: extract `stopSession` from `closeSessionTab`.
  - `index.ts`: add `const sleepTick = async (): Promise<void>`. It does nothing when `!appState.settings.isSleepEnabled`. Otherwise:
    - Build `SleepCandidate`s from `lastSessions`: `isBackground` is `bgAgents.has(id)`. `transcriptMtimeMs` is the raw record's `mtimeMs`. `markerMtimesMs` holds the `needs-input` marker mtime when there is one. `scanRaw` reads it in `markerMtimes` (`scanner.ts:88`) but does not keep it, so expose it on `RawSession` as `needsInputMtimeMs: number | null`. The `active` and `done` markers are read only as id sets (`markerIds`). An `active` marker already makes the status `working`, so they need no mtime. `lastInputAt` comes from `ptyHost.lastInputAt`.
    - For each id from `sessionsToSleep`: first `await pushSessions()`, then re-check that id with `sessionsToSleep` on the fresh `lastSessions`. Only if it still qualifies, call `stopSession(id)` and, on success, write `appState.sleptSessions[id] = Date.now()` and `saveState`.
  - Run `sleepTick` from a `setInterval(..., 60_000)` in `wireSessions`.
  - In `pushSessions`, apply `pruneSlept` with the live ids and save when it changed.
  - `decorate`: set `sleptAt`.
  - `ClaudeTerminal.vue`: when the session is closed and `sleptAt` is set, the closed card's text says `Asleep after ${hours} h without activity` above the existing "Open session here" button. The component gets `sleptAt` and `hours` through its existing session data or a new optional prop. The builder picks the cleaner one.
  - `SettingsPanel.vue`: a toggle "Sleep idle background sessions" bound to `isSleepEnabled`, and a number input "after (hours)" bound to `sleepAfterHours`, following the panel's `launchOnStartup` pattern (`:18`, `:129-130`).
- [ ] **Step 4: Run and see them pass.** Run: `npm test` and `npm run typecheck`. Expected: all pass.
- [ ] **Step 5: Manual check in the running app** (`npm run dev`). Temporarily set `sleepAfterHours` to `0.01` in Settings and keep an idle background session that is not waiting. Within about 2 minutes:
  - the session shows the asleep card;
  - "Open session here" resumes it, and its history is intact;
  - a `waiting` session is not touched.

  Afterwards check whether a slept pinned session keeps its tile in the Pinned grid (unverified in the spec). If it drops out, add `isPinned` to `SleepCandidate`, exclude pinned sessions in `isSleepable` with a test, and report it. Set the hours back to `8`.

### Task 4: Slept sessions keep their orchestrator jobs

**Files:**
- Modify: `src/main/orchestrator.ts` (`SessionView` at `:108-113`, `nextJobState` at `:162-168`)
- Modify: `src/main/index.ts`, where `SessionView`s are built for `tickJobs` (`:2431`, `:2465`)
- Test: `test/orchestrator.test.ts`

**Interfaces:**
- Consumes: `Session.sleptAt` (Task 3).
- Produces: `SessionView.isAsleep?: boolean`. `nextJobState` returns `job.state` unchanged when `session.status === 'closed' && session.isAsleep`.

- [ ] **Step 1: Write the failing tests** in `test/orchestrator.test.ts`:
  - `a slept session keeps its job state`: a job in `waiting` with a session `{ status: 'closed', isAsleep: true }` stays `waiting`.
  - `a closed session that is not asleep still finishes the job` (the current behaviour is pinned).
- [ ] **Step 2: Run and see them fail.** Run: `npx vitest run test/orchestrator.test.ts`. Expected: the first test FAILS.
- [ ] **Step 3: Implement** the check in `nextJobState`, and set `isAsleep: s.sleptAt !== null` where `index.ts` builds `SessionView`s.

  Resuming needs no new code. `sendKeys` (`index.ts:2973`) calls `openTerminal`. For a closed background session, `terminalMode` (`terminal.ts:3-10`) returns `resume`, and `openTerminalNow` resumes with `--bg --resume`. Add a test in `test/terminal.test.ts` that pins this: `terminalMode({ isBackground: false, isLive: false, isAttachedElsewhere: false })` equals `'resume'`.
- [ ] **Step 4: Run and see them pass.** Run: `npm test` and `npm run typecheck`. Expected: all pass.

### Task 5: Cheaper session scan

**Files:**
- Modify: `src/main/scanner.ts` (`scanRaw` at `:103-152`)
- Create: `src/main/filecache.ts`
- Modify: `src/main/index.ts` (`pushSessions` at `:536`, `wireSessions` at `:3437-3476`)
- Test: `test/filecache.test.ts`, `test/scanner.test.ts`

**Interfaces:**
- Produces:
  - `filecache.ts`: `export const createFileCache = <T>() => ({ get: async (file: string, size: number, mtimeMs: number, load: () => Promise<T>): Promise<T> })`. It calls `load` only when `(size, mtimeMs)` differs from the cached entry. It also has `prune(files: Set<string>): void`, which drops entries for files that are gone.
  - `export const isSameSessions = (a: unknown, b: unknown): boolean`, a JSON equality check, in `filecache.ts`.
  - In `index.ts`:
    - `const rescan = async (): Promise<void>` runs `scanRaw` and stores `lastScan`.
    - `pushSessions` builds from `lastScan` without I/O, and sends `sessions` and `tasks` only when `!isSameSessions(prev, next)`.
    - `tickJobs`, `runAutoHandoff`, `trackRestore` and the notifications keep running on every `pushSessions`.

- [ ] **Step 1: Write the failing tests.**
  - `test/filecache.test.ts`:
    - `loads once for the same size and mtime`: two `get` calls give one `load` call.
    - `reloads when mtime changes`.
    - `prune drops missing files`.
    - `isSameSessions` returns true for equal lists and false when one status differs.
  - `test/scanner.test.ts`, `tail and stages are reused for an unchanged file`: spy on the tail parse, or count reads through the scanner's existing fixture setup. Two `scanRaw` calls parse a fixture tail once.
  - `test/status.test.ts`, `rebuild sends when only the working window expired`: build the same raw list at `now` and `now + 6000` with `buildSessions` → statuses differ (`working` then `idle`), so `isSameSessions` is false.
- [ ] **Step 2: Run and see them fail.** Run: `npx vitest run test/filecache.test.ts test/scanner.test.ts test/status.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - `scanRaw` uses one `createFileCache` for the tail parse plus the stage scan of each transcript.
  - Timers: `setInterval(pushSessions, 2000)` stays. Add `setInterval(rescan, 10_000)`. The chokidar `schedule` calls `rescan` and then `pushSessions`.
  - `did-finish-load` awaits `rescan` before its first `pushSessions`.
- [ ] **Step 4: Run and see them pass.** Run: `npm test` and `npm run typecheck`. Expected: all pass.

### Task 6: Fewer spawned processes

**Files:**
- Modify: `src/main/index.ts` (`refreshDirty` at `:516-529`, `modeOf` and `isAttachedElsewhere` at `:2921-2928`, timers at `:3465-3470`)
- Create: `src/main/dirty.ts`
- Test: `test/dirty.test.ts`

**Interfaces:**
- Produces:
  - `dirty.ts`: `export const dirtyTargets = (known: [string, string][], wanted: Set<string>, isExisting: (path: string) => boolean): [string, string][]`. It keeps the known `[key, path]` pairs whose key is in `wanted` and whose path exists.
  - `index.ts`: `cachedAttaches: Map<string, number>`, refreshed in `refreshRunning` from the same `claudeProcesses()` result through `extractAttachPids`. `isAttachedElsewhere` reads it instead of calling `runningAttaches()`.

- [ ] **Step 1: Write the failing tests** in `test/dirty.test.ts`:
  - `keeps only wanted folders`.
  - `drops folders that no longer exist`.
- [ ] **Step 2: Run and see them fail.** Run: `npx vitest run test/dirty.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - `refreshDirty` uses `dirtyTargets`. `wanted` is the normalized `projectPath` of live sessions plus the folders of the tickets currently open in the dashboard (`appState.watchedTickets` worktrees, or whatever `openKeys` the hosts code uses; the builder picks the existing source).
  - Timers: `refreshRunning` 30 s, `refreshAgents` 30 s, `refreshDirty` 30 s, `probeEnv` 600 s.
  - After `stopSession`, `openTerminalNow` and the server start and stop, call `refreshRunning` once.
- [ ] **Step 4: Run and see them pass.** Run: `npm test` and `npm run typecheck`. Expected: all pass.

### Task 7: Lazy attach and the idle-terminal sweep

**Files:**
- Modify: `src/main/ptyhost.ts`
- Create: `src/main/terminalsweep.ts`
- Modify: `src/main/index.ts` (a `terminal-seen` IPC, the sweep timer)
- Modify: `src/preload/index.ts`, `src/preload/index.d.ts`
- Modify: `src/renderer/src/dashboard/terminalpool.ts`, `src/renderer/src/dashboard/ClaudeTerminal.vue` (`onMounted` at `:132-145`)
- Test: `test/terminalsweep.test.ts`, `test/terminalpool.test.ts`

**Interfaces:**
- Produces:
  - `ptyhost.ts`: `PtyHost.touch(sessionId: string): void` and `PtyHost.lastUseAt(sessionId: string): number | null`. Use is set on `open`, `write`, `resize` and `touch`. Add `PtyHost.ids(): string[]`.
  - `terminalsweep.ts`: `export const TERMINAL_IDLE_MS = 600_000` and `export const staleTerminals = (ids: string[], lastUseAt: (id: string) => number | null, now: number): string[]`. It returns the ids whose last use is more than `TERMINAL_IDLE_MS` ago.
  - IPC `terminal-seen` (renderer → main, `sessionId`) calls `ptyHost.touch`. Event `pty-detached` (main → renderer, `sessionId`).
  - `terminalpool.ts`: on `pty-detached` the entry gets `isAttached = false`, and the xterm and its buffer are kept. Add `export const visibleAttachedIds = (): string[]` for the heartbeat.

- [ ] **Step 1: Write the failing tests.**
  - `test/terminalsweep.test.ts`:
    - `keeps a terminal whose last heartbeat is 9 minutes old`;
    - `returns a terminal unused for 11 minutes`;
    - `ignores a terminal with no use time`.
  - `test/terminalpool.test.ts`, `pty-detached marks the entry detached and keeps the terminal`.
- [ ] **Step 2: Run and see them fail.** Run: `npx vitest run test/terminalsweep.test.ts test/terminalpool.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - **Main:** every 60 s, for each id from `staleTerminals(ptyHost.ids(), ptyHost.lastUseAt, Date.now())`, run `ptyHost.close(id)` and send `pty-detached`. This applies only to the sessions `ptyHost`, never to `serverHost`.
  - **Renderer heartbeat:** every 60 s, while `document.visibilityState === 'visible'`, send `terminal-seen` for each id from `visibleAttachedIds()`. A terminal counts as visible when its element is connected and has a non-zero size.
  - **`ClaudeTerminal.vue`:** when `terminalMode` is `attach` and `isVisible()` is false, set mode `attach` without opening. The existing `ResizeObserver` (`onHostResize`) opens it (`resumeHere`) the first time the host becomes visible. The same path re-opens a terminal after `pty-detached`, once it is visible again. Never call `openTerminal` with a size below the fitted size of a visible host.
- [ ] **Step 4: Run and see them pass.** Run: `npm test` and `npm run typecheck`. Expected: all pass.
- [ ] **Step 5: Manual check in the running app.**
  - After a Cockpit restart, the number of `claude.exe attach` processes equals the number of visible session tiles, not the number of sessions. Count with `Get-CimInstance Win32_Process -Filter "Name='claude.exe'"` and look for `attach` in the command line.
  - A tile moved between Live zones keeps its output.
  - A terminal re-opened after a detach shows the session's current screen.

  `claude attach` repainting on connect is unverified. If the screen comes back empty or stale, report it and keep the xterm buffer from before the detach visible until new output arrives.

### Task 8: Batched terminal output

**Files:**
- Create: `src/main/ptybatch.ts`
- Modify: `src/main/ptyhost.ts` (`onData` at `:42-47`)
- Test: `test/ptybatch.test.ts`

**Interfaces:**
- Produces: `export const createPtyBatcher = (send: (id: string, data: string) => void, frameMs = 16) => ({ push: (id: string, chunk: string) => void, flush: (id: string) => void })`. Chunks are joined in order per id and sent once per frame. `flush` sends at once. `ptyhost` calls it before `pty-exit` and in `close`.

- [ ] **Step 1: Write the failing tests** in `test/ptybatch.test.ts`, with `vi.useFakeTimers()`:
  - `joins chunks of one frame in order`: push `a`, `b` → after 16 ms, one send with `ab`.
  - `keeps terminals apart`.
  - `flush sends pending output at once`.
- [ ] **Step 2: Run and see them fail.** Run: `npx vitest run test/ptybatch.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**, and use the batcher in `createPtyHost` for `pty-data`. This covers both the sessions host and `serverHost`.
- [ ] **Step 4: Run and see them pass.** Run: `npm test` and `npm run typecheck`. Expected: all pass.

### Task 9: Renderer polls pause while hidden

**Files:**
- Create: `src/renderer/src/dashboard/visibility.ts`
- Modify: `src/renderer/src/dashboard/DashboardApp.vue` (hosts poll at `:50-60`, tree poll at `:91-97`), `StatusBar.vue:15`, `Sidebar.vue:40`, `ContextChip.vue:14`, `FlowView.vue:28`
- Test: `test/visibility.test.ts`

**Interfaces:**
- Produces: `export const whenVisible = (run: () => void, isHidden: () => boolean = () => document.hidden): (() => void)`. It returns a function that runs `run` only when the window is not hidden, and remembers a skipped call. Add `export const onVisible = (run: () => void): (() => void)`, which runs `run` on `visibilitychange` to visible and returns an unsubscribe function.

- [ ] **Step 1: Write the failing tests** in `test/visibility.test.ts`:
  - `skips while hidden`;
  - `runs while visible`;
  - `onVisible fires on becoming visible`. Use a stubbed `document` event target.
- [ ] **Step 2: Run and see them fail.** Run: `npx vitest run test/visibility.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**, and wrap each listed poll's tick with `whenVisible`. Each component calls its tick once through `onVisible` and unsubscribes on unmount. The orchestrator's own tick (`OrchestratorView.vue:263`) stays, because it drives visible state only while that view is open.
- [ ] **Step 4: Run and see them pass.** Run: `npm test` and `npm run typecheck`. Expected: all pass.

### Task 10: Playwright MCP without `npx @latest`

**Files:**
- Modify: `src/main/taskbrowser.ts` (`playwrightServer` at `:17-22`, `withTaskMcp`, `writeTaskMcpFile`)
- Modify: `src/main/index.ts` (`prepareTaskBrowser` callers)
- Test: `test/taskbrowser.test.ts` (update `:30` and `:76-78`)

**Interfaces:**
- Produces:
  - `export const PLAYWRIGHT_MCP_VERSION = '0.0.86'`.
  - `export const playwrightCliPath = (appData: string, isExisting: (p: string) => boolean): string | null`. It returns `join(appData, 'npm', 'node_modules', '@playwright', 'mcp', 'cli.js')` when that file exists, else `null`.
  - `playwrightServer(port: number, configPath: string, cliPath: string | null)`. With a path: `{ command: 'node', args: [cliPath, '--config', configPath, '--cdp-endpoint', url] }`. Without one: `{ command: 'npx', args: ['-y', '@playwright/mcp@0.0.86', ...] }`.
  - `withTaskMcp` and `writeTaskMcpFile` take `cliPath` as their last parameter. `index.ts` resolves it once at start with `process.env.APPDATA`.

- [ ] **Step 1: Update and write the failing tests** in `test/taskbrowser.test.ts`:
  - `uses node and the installed cli when present`;
  - `falls back to npx with the pinned version`;
  - update the existing expectations to the pinned version.
- [ ] **Step 2: Run and see them fail.** Run: `npx vitest run test/taskbrowser.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run and see them pass.** Run: `npm test` and `npm run typecheck`. Expected: all pass.
- [ ] **Step 5: Install the package on the user's machine, after asking the user.** `npm install -g @playwright/mcp@0.0.86` is a global install on their machine, so ask before running it. Without it the npx fallback still works.

### Task 11: A stopped dev server stays stopped

**Files:**
- Create: `src/main/serverguard.ts`
- Modify: `src/main/index.ts` (`/server` route at `:2773-2790`, `ticket-server` IPC at `:3947`, `server-start` IPC at `:3824-3826`, `server-stop` IPC at `:3895`)
- Test: `test/serverguard.test.ts`

**Interfaces:**
- Consumes: `State.userStoppedServers` (Task 2).
- Produces:
  - `serverguard.ts`: `export type ServerAction = 'reuse' | 'start' | 'restart' | 'blocked'`.
  - `export const serverAction = (r: { isRunning: boolean; isMismatch: boolean; isUserStopped: boolean; isUserAction: boolean }): ServerAction`. The order of rules:
    1. When `isUserAction`: `restart` if running with a mismatch, `reuse` if running, else `start`.
    2. Otherwise, when `isUserStopped`: `reuse` if running, else `blocked`.
    3. Otherwise, as today: `restart` on a mismatch, `reuse` if running, else `start`.
  - `export const userStoppedMessage = (key: string): string` returns `The dev server for ${key} was stopped by the user. Ask the user to start it in Cockpit.`
  - `index.ts`: `const serverRoute = async (body: Record<string, unknown>, isUserAction: boolean): Promise<unknown>`.
    - `bridgeRoutes['/server']` calls it with `false`. This covers the warm-up and `cockpit.js`.
    - The `ticket-server` IPC calls it with `true`.
    - A user action removes the key from `userStoppedServers`. So does the `server-start` IPC (`ServerPanel`).
    - The `server-stop` IPC adds the key and saves the state. The internal `stopServer` calls (idle hosts, mismatch) do not.

- [ ] **Step 1: Write the failing tests** in `test/serverguard.test.ts`:
  - `blocks an automatic start after the user stopped it` → `blocked`;
  - `user start clears the block` → `start`;
  - `blocked call does not restart on a tenant mismatch` → a running server with a mismatch and `isUserStopped` gives `reuse`;
  - `keeps today's behaviour when not stopped by the user`, for the three cases;
  - `userStoppedMessage` has the exact text.
- [ ] **Step 2: Run and see them fail.** Run: `npx vitest run test/serverguard.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `serverguard.ts` and the wiring. `blocked` returns `{ error: userStoppedMessage(key) }`, which `cockpit.js` prints to the session.
- [ ] **Step 4: Run and see them pass.** Run: `npm test` and `npm run typecheck`. Expected: all pass.
- [ ] **Step 5: Manual check.** Stop a ticket's server in the Hosts view. Then `node C:/Users/ASSET-17300/.claude/skills/_shared/cockpit.js server --ticket <KEY>` prints the message and starts nothing. Start in the Hosts view starts it. Afterwards the same command returns the running server.

### Task 12: Measure before and after

**Files:**
- Create: `docs/superpowers/reviews/2026-11-25-resource-diet-measurements.md` (left uncommitted)

- [ ] **Step 1: Baseline (before Task 1, on `076a06a` with the installed Cockpit).** With the user's usual set of sessions open, record:
  - the working set of `claude-cockpit.exe`, the `claude.exe attach` processes and the Playwright `node.exe` processes, from `Get-CimInstance Win32_Process`;
  - Cockpit's processes spawned per minute: the count of `powershell.exe`, `git.exe` and `claude.exe` children of the Cockpit main PID created in 60 s;
  - Cockpit's average CPU over 5 idle minutes: `Get-Counter '\Process(claude-cockpit*)\% Processor Time' -SampleInterval 5 -MaxSamples 60`.
- [ ] **Step 2: After all tasks (`npm run dev` or `npm run build:unpack`), with a similar set of sessions,** take the same three measurements.
- [ ] **Step 3: Write both tables** into the measurements file, and report the differences to the user, including anything that did not improve.
