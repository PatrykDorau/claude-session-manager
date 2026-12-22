# Dashboard Part 1 (window and tickets) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A second, big "Dashboard" window with a sidebar, the Jira ticket list and a ticket view whose middle column is a live, writable Claude terminal, plus quick actions.

**Architecture:**
- The dashboard is a second `BrowserWindow` loading the same renderer bundle with the hash `#dashboard`; `main.ts` mounts `DashboardApp` instead of `App` for that hash.
- Main pushes the existing channels (sessions, tasks, my-tasks, usage) to both windows.
- Terminals are node-pty processes owned by main (`ptyhost.ts`) running `claude attach <id8>`, streamed to an xterm.js component over IPC. Which mode a session's terminal is in comes from one pure function (`terminalMode`).

**Tech Stack:** Electron 39, electron-vite 5, Vue 3 `<script setup>`, TypeScript, Vitest, node-pty 1.1.0, @xterm/xterm 6.0.0, @xterm/addon-fit 0.11.0.

**Spec:** `docs/superpowers/specs/2026-11-06-dashboard-design.md` (Part 1 and "Embedded terminal").

## Global Constraints

- Windows only. Version stays 1.5.7.
- Theme: background `#1b1b1b`, panels `#232323`, borders `#3a3a3a`, text `#d4d4d4`/`#ededed`, accent `#00e62e`, text on accent `#111111`. UI copy in English.
- Code rules: named exports only (no `export default`), every arrow function assigned to a `const`, no comments, booleans prefixed `is`, smallest diff in existing files.
- The claude binary is spawned via `resolveClaudeExe()` (existing, `src/main/index.ts`) with array args, `shell: false`, and with `NO_COLOR` removed from the env.
- Sessions started from the dashboard always start in the background (`mode: 'background'` of the existing `startTask`).
- One client per session: the dashboard never runs a second `claude attach` for a session that is already attached (in the dashboard or in VS Code).
- Prompts are written to the terminal as a bracketed paste followed by Enter. They never pass through a shell.
- **No commit steps.** The user commits only on request. Docs, specs and plans are never committed.
- Test command: `npx vitest run`. Typecheck: `npm run typecheck`. Build and install as in the user's flow: `npm run build:win`, then the installer with `/S`.

## Review Focus

1. A background session already attached in VS Code (a `claude attach` process exists) must show "Attached in VS Code" with "Focus in VS Code" and "Take over here", never a second attach. This is pinned in Task 2 (`terminalMode`).
2. Quick-action prompts with newlines and quotes must arrive as one message. This is pinned in Task 2 (`pasteInput`).
3. Jira returns `description: null`, or a non-string description. The view shows "No description" and does not throw. This is pinned in Task 3 (`descriptionText`).
4. Remembered dashboard bounds that are off-screen after a monitor change must open on the primary display instead. This is pinned in Task 4 (`visibleBounds`).
5. Closing the dashboard window must detach every terminal, so the background sessions keep running, and must leave no orphan `claude attach` processes. This is checked manually in Task 9, step 3.

---

### Task 1: Terminal dependencies and packaging

**Files:**
- Modify: `package.json` (dependencies), `electron-builder.yml` (`asarUnpack`)
- Create: `test/ptyload.test.ts`

**Interfaces:**
- Produces: `node-pty`, `@xterm/xterm` and `@xterm/addon-fit` installed and packaged.

- [ ] **Step 1: Install the dependencies**

  Run: `npm install node-pty@1.1.0 @xterm/xterm@6.0.0 @xterm/addon-fit@0.11.0`

  Expected: the install exits 0, and postinstall `electron-builder install-app-deps` runs without a compile error. No compiler is installed, so node-pty must use its prebuilt Windows binary. If it tries to compile and fails, stop and report: the terminal approach needs a different package.

- [ ] **Step 2: Write `test/ptyload.test.ts`**

  The test `it('loads node-pty and runs a command')`:
  - imports `spawn` from `node-pty`;
  - spawns `cmd.exe` with `['/c', 'echo', 'pty-ok']`;
  - collects `onData`;
  - expects the output to contain `pty-ok` after `onExit`.

- [ ] **Step 3: Run it**

  Run: `npx vitest run test/ptyload.test.ts`

  Expected: PASS. Vitest runs under Node, not Electron, so this proves only that the binary loads. Step 5 proves it under Electron.

- [ ] **Step 4: Unpack node-pty from asar**

  Add `- node_modules/node-pty/**` to `asarUnpack` in `electron-builder.yml`.

- [ ] **Step 5: Build and smoke-check under Electron**

  Run: `npm run build:win`.

  Expected:
  - the build succeeds;
  - `dist\win-unpacked\resources\app.asar.unpacked\node_modules\node-pty` exists.

---

### Task 2: Pure terminal logic

**Files:**
- Create: `src/main/terminal.ts`, `test/terminal.test.ts`

**Interfaces:**
- Consumes: `attachCommand` behaviour from `src/main/tasks.ts` (agent id = first 8 chars of the session id).
- Produces:
  - `export type TerminalMode = 'attach' | 'resume' | 'vscode' | 'elsewhere'`
  - `export const terminalMode = (s: { isBackground: boolean; isLive: boolean; isAttachedElsewhere: boolean }): TerminalMode`
  - `export const attachArgs = (sessionId: string): string[]` returns `['attach', id8]`.
  - `export const resumeBackgroundArgs = (sessionId: string, ticket: string | null): string[]` returns `['--bg', '--resume', sessionId]`, plus `['--name', ticket]` when there is a ticket.
  - `export const pasteInput = (text: string): string` returns `'\x1b[200~' + text + '\x1b[201~' + '\r'`.
  - `export const STOP_TURN = '\x1b'`

- [ ] **Step 1: Write the failing tests**

  ```ts
  expect(terminalMode({ isBackground: true, isLive: true, isAttachedElsewhere: false })).toBe('attach')
  expect(terminalMode({ isBackground: true, isLive: true, isAttachedElsewhere: true })).toBe('elsewhere')
  expect(terminalMode({ isBackground: false, isLive: true, isAttachedElsewhere: false })).toBe('vscode')
  expect(terminalMode({ isBackground: false, isLive: false, isAttachedElsewhere: false })).toBe('resume')
  expect(attachArgs('01edb0c6-135e-4504-9c5b-833736cd2587')).toEqual(['attach', '01edb0c6'])
  expect(resumeBackgroundArgs('abc', 'SOFRMPT-1')).toEqual(['--bg', '--resume', 'abc', '--name', 'SOFRMPT-1'])
  expect(resumeBackgroundArgs('abc', null)).toEqual(['--bg', '--resume', 'abc'])
  expect(pasteInput('line 1\n"quoted" line 2')).toBe('\x1b[200~line 1\n"quoted" line 2\x1b[201~\r')
  ```

- [ ] **Step 2: Run** `npx vitest run test/terminal.test.ts`. Expected: FAIL (the module is missing).
- [ ] **Step 3: Implement `src/main/terminal.ts`** with the exports above.
- [ ] **Step 4: Run** the same command. Expected: PASS.

---

### Task 3: Ticket detail data (Jira description, turns, last messages)

**Files:**
- Modify: `src/main/jira.ts`, `src/main/transcript.ts`
- Test: `test/jira.test.ts` (create if absent), `test/transcript.test.ts`

**Interfaces:**
- Produces:
  - `export const descriptionText = (json: unknown): string | null` in `jira.ts`. It returns `fields.description` when that is a non-empty string, otherwise `null`.
  - `export const fetchDescription = (browseBase: string, token: string, key: string): Promise<string | null>` in `jira.ts`. It calls `/rest/api/2/issue/<key>?fields=description` with the Bearer token and returns `null` on any failure.
  - `export const countTurns = (lines: string[]): number` in `transcript.ts`. It counts user messages that are real prompts: same rules as `firstPrompt` (not `isMeta`, not a tool result, not a caveat or command line).
  - `export const lastMessages = (lines: string[], limit: number): { role: 'user' | 'assistant'; text: string }[]` in `transcript.ts`. It returns the last `limit` text messages in order, skipping tool results and empty texts.

- [ ] **Step 1: Write the failing tests**
  - `descriptionText({ fields: { description: 'Steps' } })` is `'Steps'`.
  - `descriptionText({ fields: { description: null } })`, `descriptionText({ fields: { description: { type: 'doc' } } })` and `descriptionText(null)` are all `null`.
  - `countTurns` on `test/fixtures/session-sample.jsonl` equals the number of real prompts in it. Count them while writing the test and assert that exact number.
  - `lastMessages([user 'a', assistant 'b', tool_result, assistant 'c'], 2)` is `[{ role: 'assistant', text: 'b' }, { role: 'assistant', text: 'c' }]`.
- [ ] **Step 2: Run** `npx vitest run test/jira.test.ts test/transcript.test.ts`. Expected: the new tests fail.
- [ ] **Step 3: Implement** the four functions. `countTurns` reuses the filters of `parseTranscriptHead`; extract a `isRealPrompt` predicate there rather than copying it.
- [ ] **Step 4: Run** the same command. Expected: PASS, with the old tests still green.

---

### Task 4: State and settings

**Files:**
- Modify: `src/main/store.ts`, `test/store.test.ts`

**Interfaces:**
- Produces:
  - `State.starred: string[]` (ticket keys; MR keys come later), default `[]`.
  - `State.dashboardBounds: Rect | null`, default `null`.
  - `Settings.quickActions: QuickAction[]`, with `export interface QuickAction { label: string; prompt: string }`. Defaults, verbatim:
    - `{ label: 'Code review + tests', prompt: 'Zrób code review swoich zmian (/review-mr w trybie SELF) i uruchom testy.' }`
    - `{ label: 'TL;DR of the plan', prompt: 'Napisz krótkie TL;DR obecnego planu i co zostało do zrobienia.' }`
    - `{ label: 'Write QA test cases', prompt: 'Napisz test case\'y dla testerów (browser-verify qa).' }`
  - `export const visibleBounds = (bounds: Rect | null, displays: Rect[]): Rect | null` returns `bounds` when it intersects at least one display's work area by 100 px or more in both axes, otherwise `null`.
- Validation follows the file's existing pattern:
  - a `starred` entry that isn't a string is dropped;
  - a `quickActions` entry without a string `label` and `prompt` is dropped;
  - an empty or invalid `quickActions` list falls back to the defaults.

- [ ] **Step 1: Write the failing tests**
  - Defaults appear when the keys are missing.
  - `starred: ['A-1', 3]` loads as `['A-1']`.
  - `quickActions: [{ label: 'x' }]` falls back to the defaults.
  - `visibleBounds({x:5000,y:0,width:800,height:600}, [{x:0,y:0,width:1920,height:1040}])` is `null`.
  - `visibleBounds({x:100,y:100,width:800,height:600}, [...same])` returns the input.
- [ ] **Step 2: Run** `npx vitest run test/store.test.ts`. Expected: the new tests fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command. Expected: PASS.

---

### Task 5: Pty host and IPC

**Files:**
- Create: `src/main/ptyhost.ts`
- Modify: `src/main/processes.ts`, `src/main/index.ts`, `src/preload/index.ts`, `src/preload/index.d.ts`
- Test: `test/processes.test.ts`

**Interfaces:**
- Consumes: `terminalMode`, `attachArgs`, `resumeBackgroundArgs`, `pasteInput` and `STOP_TURN` (Task 2), `resolveClaudeExe()`, `bgAgents`, `startTask`, `attachInVsCode`, `focusOrOpen`, `killProcess` (existing).
- Produces in `processes.ts`:
  - `export const extractAttachPids = (rows: { pid: number; commandLine: string }[]): Map<string, number>`, mapping id8 to pid.
  - `export const runningAttaches = (): Promise<Map<string, number>>`. It replaces `runningAttachIds`; keep that name as a thin wrapper so the existing caller is unchanged.
- Produces in `ptyhost.ts`: `createPtyHost(send: (channel: string, ...args: unknown[]) => void)` returns:
  - `open(sessionId: string, exe: string, args: string[], cwd: string, cols: number, rows: number): void`. It kills any pty already open for this session first.
  - `write(sessionId: string, data: string): void`
  - `resize(sessionId: string, cols: number, rows: number): void`
  - `close(sessionId: string): void`
  - `closeAll(): void`
  - `isOpen(sessionId: string): boolean`

  It sends `pty-data(sessionId, chunk)` and `pty-exit(sessionId, code)`.
- IPC (renderer to main):

  | Channel | Kind | Behaviour |
  |---|---|---|
  | `terminal-mode(id)` | invoke | Returns `TerminalMode`. `isAttachedElsewhere` = an attach process exists for id8 and `ptyHost.isOpen(id)` is false. |
  | `terminal-open(id, cols, rows)` | invoke | For `attach`: runs `attachArgs` in the session's `projectPath`. For `resume`: first runs `claude --bg --resume` through the existing `spawnBackground`, waits for `backgrounded`, then attaches. Returns `{ error: string \| null }`. |
  | `terminal-write(id, data)` | send | Writes to the pty. |
  | `terminal-resize(id, cols, rows)` | send | Resizes the pty. |
  | `terminal-close(id)` | send | Closes the pty. |
  | `terminal-send-prompt(id, text)` | invoke | Opens the terminal if needed. Once the first output has arrived and stayed quiet for 1500 ms, writes `pasteInput(text)`. Returns `{ error }`. |
  | `terminal-stop-turn(id)` | send | Writes `STOP_TURN`. |
  | `terminal-take-over(id)` | invoke | Kills the attach pid from `runningAttaches()`, then behaves like `terminal-open`. |
  | `terminal-open-vscode(id)` | invoke | `ptyHost.close(id)`, then `attachInVsCode` for a background session or `focusOrOpen` otherwise. |
  | `session-detail(id)` | invoke | Returns `{ turns: number; messages: {role,text}[] }`. Reads the transcript like `sessionQuestion` does, using `countTurns` and `lastMessages(…, 20)`. |
  | `ticket-description(key)` | invoke | `fetchDescription` with the Settings Jira base and token. |

  Each row has a matching preload method: `terminalMode`, `openTerminal`, `writeTerminal`, `resizeTerminal`, `closeTerminal`, `sendPrompt`, `stopTurn`, `takeOver`, `openInVscode`, `getSessionDetail`, `getTicketDescription`. The preload also exposes `onPtyData(cb)` and `onPtyExit(cb)`.

- [ ] **Step 1: Write the failing test**

  `extractAttachPids([{ pid: 7, commandLine: '"C:\\x\\claude.exe" attach 01edb0c6' }, { pid: 8, commandLine: 'claude.exe --resume 1c4cdc80-4419-4cfe-863c-5767abd2762f' }])` equals `new Map([['01edb0c6', 7]])`.
- [ ] **Step 2: Run** `npx vitest run test/processes.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement `extractAttachPids` and `runningAttaches`.** The PowerShell query adds `ProcessId` to the existing command-line query and emits JSON, as `listProcesses` does.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Implement `ptyhost.ts`, the IPC handlers and the preload methods.** Use `node-pty`'s `spawn(exe, args, { name: 'xterm-256color', cols, rows, cwd, env })`, with the env stripped of `NO_COLOR`.
- [ ] **Step 6: Run** `npm run typecheck`. Expected: no errors.

---

### Task 6: Dashboard window and broadcast

**Files:**
- Modify: `src/main/index.ts`, `src/renderer/src/main.ts`, `src/renderer/src/App.vue` (header button), `src/preload/index.ts`, `src/preload/index.d.ts`
- Create: `src/renderer/src/dashboard/DashboardApp.vue` (shell only in this task)

**Interfaces:**
- Consumes: `visibleBounds`, `State.dashboardBounds` (Task 4), `ptyHost.closeAll` (Task 5).
- Produces:
  - `sendAll(channel: string, ...args: unknown[]): void` in `index.ts`. It sends to the compact window and the dashboard window. Use it for `sessions`, `tasks`, `my-tasks`, `usage-update`, `claude-status` and `play-alert` in place of `mainWindow?.webContents.send`.
  - IPC `open-dashboard` (send) creates or focuses the window. It uses `visibleBounds(appState.dashboardBounds, screen.getAllDisplays().map(d => d.workArea)) ?? { width: 1400, height: 860 }` centred. The window has a normal frame, `backgroundColor '#1b1b1b'`, the same preload, and URL or file plus hash `dashboard` (`loadURL(url + '#dashboard')` / `loadFile(path, { hash: 'dashboard' })`).
  - On `close`, the window saves its bounds to `dashboardBounds`. On `closed`, it calls `ptyHost.closeAll()`. Closing the window never quits the app.
  - Preload `openDashboard(): void`.
  - `main.ts` mounts `DashboardApp` when `location.hash === '#dashboard'`, otherwise `App`.
  - Compact header: a ghost button "Dashboard" next to the Worktrees button, with the same `.closefin` styling and a grid svg icon.

- [ ] **Step 1: Implement** the items above. This is Electron wiring with no pure logic left; the pure part, `visibleBounds`, was tested in Task 4.
- [ ] **Step 2: Run** `npm run typecheck && npx vitest run`. Expected: no type errors; all tests pass.
- [ ] **Step 3: Run** `npm run dev`, click "Dashboard". Expected: a big window opens with the empty shell; clicking again focuses it; closing it leaves the compact window running.

---

### Task 7: Sidebar and ticket list

**Files:**
- Create: `src/renderer/src/dashboard/dashboard.ts`, `src/renderer/src/dashboard/Sidebar.vue`, `src/renderer/src/dashboard/TicketList.vue`, `test/dashboard.test.ts`
- Modify: `DashboardApp.vue`, `src/main/index.ts` and preload (starred IPC)

**Interfaces:**
- Consumes: `buildTaskRows`, `laneGroups`, `statusLane` and `splitTag` (`taskview.ts`), `UsageBar.vue`, the `MyTasks` / `Session` / `TaskMeta` push events.
- Produces in `dashboard.ts`:
  - `export type DashboardPage = 'tickets' | 'mrs' | 'starred' | 'tree'`
  - `export const filterRows = (rows: TaskRow[], query: string, starred: string[], isStarredOnly: boolean): TaskRow[]`. The match is case-insensitive on key and summary; an empty query matches everything.
  - `export const rowChip = (row: TaskRow): { label: string; color: string } | null`. It uses the newest live session's status: `working` → `{ 'working', '#58a6ff' }`, `waiting` → `{ 'needs you', '#d29922' }`, `checkout` → `{ 'check output', '#5ec8ff' }`, `idle` → `{ 'idle', '#737373' }`; with no live session it returns `null`.
  - `export const lastActivity = (row: TaskRow): number | null`, the max `lastActive` of the row's sessions.
- IPC: `get-starred` (sync) returns `string[]`; `set-starred(key, isOn)` (send) updates `State.starred` and sends `starred` with the new list via `sendAll`. Preload: `getStarred`, `setStarred` and `onStarred`.
- UI:
  - **Sidebar** (150 px): My tickets / MRs to review / Starred / Agent tree, each with a count. "MRs to review" and "Agent tree" show "soon" in this part and are disabled. Under them sits `UsageBar`.
  - **List** (260 px): a search input, then the lanes with the same colours and order as the Tasks view, then a "Not in your Jira query" group, collapsed. Each row shows the key, the tag, the summary clamped to 2 lines, `rowChip`, `ago(lastActivity)` and a star toggle. Selecting a row keeps it highlighted with an accent outline.

- [ ] **Step 1: Write the failing tests**
  - `filterRows`: by query on the key, by query on the summary (case-insensitive), and `isStarredOnly` keeping only starred keys.
  - `rowChip` for each status, and `null` with no live session.
  - `lastActivity` returning the max, and `null` with no sessions.
- [ ] **Step 2: Run** `npx vitest run test/dashboard.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `dashboard.ts`, then the IPC, `Sidebar.vue`, `TicketList.vue` and the wiring in `DashboardApp.vue`.
- [ ] **Step 4: Run** `npx vitest run && npm run typecheck`. Expected: PASS, no errors.

---

### Task 8: Ticket view — terminal, status bar, quick actions

**Files:**
- Create: `src/renderer/src/dashboard/TicketView.vue`, `src/renderer/src/dashboard/ClaudeTerminal.vue`, `src/renderer/src/dashboard/QuickActions.vue`
- Modify: `StartSessionPopover.vue` (add prop `isBackgroundOnly?: boolean`, which hides the mode radios and forces `'background'`), `SettingsPanel.vue` (quick-actions editor)

**Interfaces:**
- Consumes: the preload methods from Task 5, `Settings.quickActions` (Task 4), `rowChip` (Task 7).
- UI, per the spec:
  - **Left column** (220 px):
    - the key as a button that opens Jira (`openTicket`), the status and the summary;
    - the description from `getTicketDescription`, shown with `white-space: pre-wrap`, or "No description", or "Loading…";
    - the session picker, newest live session by default;
    - when the ticket has no session, "Start session" opens `StartSessionPopover` with `isBackgroundOnly`.
  - **`ClaudeTerminal`** gets the prop `sessionId` and asks `terminalMode` on mount and whenever `sessionId` changes. By mode:
    - `attach`: an xterm with `FitAddon`, theme background `#111111`, foreground `#d4d4d4`, cursor `#00e62e`. It calls `openTerminal(id, cols, rows)`, wires `onData` to `writeTerminal` and resize to `resizeTerminal`, and calls `closeTerminal` on unmount and on id change.
    - `resume`: shows the last messages (`getSessionDetail`) and a "Resume here" button that calls `openTerminal`.
    - `vscode`: shows the last messages read-only and "Focus in VS Code" (`openSession`).
    - `elsewhere`: shows "Attached in VS Code", "Focus in VS Code" and "Take over here" (`takeOver`).
  - **Status bar:**
    - `rowChip` state, `model`, `contextTokens` formatted as `NNk`, and `turns` from `getSessionDetail`, refreshed whenever `sessions` changes;
    - "Stop turn" (`stopTurn`), enabled only in `attach` mode;
    - "Copy resume command" (the existing `resumeCommand` via a new `copy-resume(id)` IPC that writes to the clipboard);
    - "Open code + session in VS Code" (`openInVscode`).
  - **`QuickActions`:**
    - one button per `Settings.quickActions`, calling `sendPrompt(id, prompt)`;
    - below them a textarea "Message to Claude" with a "Send" button (Ctrl+Enter sends) calling `sendPrompt`;
    - a list of the last 5 sent messages with their time;
    - in `vscode` mode, or with no session, everything is disabled with the text "This session runs in a VS Code terminal. Open it here with Take over or Resume." or "Start a session first."
  - **Settings:** a "Quick actions" section with label/prompt rows, add, remove, and save through the existing settings IPC.

- [ ] **Step 1: Implement** the components, the popover prop, the settings section and the `copy-resume` IPC.
- [ ] **Step 2: Run** `npx vitest run && npm run typecheck`. Expected: PASS, no errors.

---

### Task 9: Build, install and verify by hand

- [ ] **Step 1: Build and install.** Run `npm run build:win`, kill `claude-session-switcher`, run `dist\claude-session-switcher-1.5.7-setup.exe /S`, then start the installed exe from PowerShell after `Remove-Item Env:NO_COLOR`.

- [ ] **Step 2: Walk through the checklist.** Record each result.
  1. "Dashboard" opens the window, the second click focuses it, and closing it keeps the compact window.
  2. The ticket list matches the compact Tasks view. Search filters it, and the star toggle and the "Starred" page work.
  3. A ticket with a background session shows a live terminal. Typing works, and so do AskUserQuestion dialogs (arrow keys, Enter).
  4. A quick action sends its multi-line prompt as one message, including while Claude is working: the message waits until the turn ends.
  5. "Stop turn" interrupts a running turn.
  6. "Open code + session in VS Code" moves the session to VS Code. The dashboard then shows "Attached in VS Code", and "Take over here" brings it back.
  7. A closed session: "Resume here" resumes it in the background and attaches.
  8. Restart the dashboard. The bounds are remembered.
  9. "Start session" on a ticket without sessions starts it in the background, and the terminal attaches.

- [ ] **Step 3: Check that closing the dashboard leaves no orphan processes.** Close the dashboard while attached, then run `Get-CimInstance Win32_Process -Filter "Name='claude.exe'" | % CommandLine`.

  Expected: no `attach` line left from the dashboard, and `claude agents --json` still lists the session.
