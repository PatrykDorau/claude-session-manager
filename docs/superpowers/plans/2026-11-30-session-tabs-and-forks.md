# Session Tabs and Resume Forks Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The ticket view's tab bar shows one attachable tab per session kind, and resuming a session never starts a second copy while one is running.

**Architecture:** A new pure module `src/main/copies.ts` reads the Claude process list and says which session ids have a running process and which running copy (`--session-id NEW --fork-session --resume OLD`) belongs to which origin. `index.ts` uses it to decide liveness, to attach an origin's tab to its copy, and to attach instead of resuming. The renderer gets a `cr` role and a `barTabs` helper that picks the tabs.

**Tech Stack:** Electron, Vue 3, TypeScript, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-30-session-tabs-and-forks-design.md`

## Global Constraints

- Named exports only, named arrow functions, no comments in new code, booleans prefixed `is`.
- Smallest diff: no reformatting or renaming outside what a task names.
- Never commit. Each task ends with the change left in the working tree (user rule overrides the skill's commit steps).
- After each task: `npx vitest run`, `npm run typecheck` and `npm run lint` pass.
- Process `startedAt` from `claudeProcesses` is a Windows FILETIME (100 ns ticks), not ms. Compare it only with other `startedAt` values.

## Review Focus

1. A copy that later writes its own transcript must move the tab to the copy through the existing `continuedAs` path and leave one tab, not two. Test in Task 1 (`agentOwner` returns the copy itself once the copy is known).
2. An interactive agent (this very terminal session: `kind: interactive`, a bare `claude.exe` command line without `--session-id`) must stay live. Test in Task 1 (`isAgentRunning`).
3. Two running copies of one origin: the newest `startedAt` wins, regardless of process order. Test in Task 1 (`findCopies`).
4. A ticket without a `-cr` session shows only its main tab; a `<KEY>-cr` session that is also the ticket's `mrSession` is still `cr`, not `mr`. Test in Task 4.
5. A session the user picked from "Older sessions…" stays on the bar while it is opened, even when it is neither newest nor live. Test in Task 4 (`barTabs`).

---

### Task 1: Pure process and copy logic

**Files:**
- Create: `src/main/copies.ts`
- Test: `test/copies.test.ts`

**Interfaces:**
- Consumes: nothing new. Input rows have the shape `{ commandLine: string; startedAt: number }` (`ClaudeProcess` in `processes.ts` fits).
- Produces:
  - `export interface ProcLine { commandLine: string; startedAt: number }`
  - `export const runningSessionIds = (procs: ProcLine[]): Set<string>`: every full UUID after `--session-id` in any command line.
  - `export const findCopies = (procs: ProcLine[]): Map<string, string>`: origin id → newest copy id, from lines that contain `--fork-session`, `--session-id NEW` and `--resume OLD`, with `NEW !== OLD`. The newest is the highest `startedAt`.
  - `export const isAgentRunning = (agent: { kind: string; sessionId: string }, running: Set<string>): boolean`: `true` for any `kind` other than `background`; for `background` only when `running` has its `sessionId`.
  - `export const agentOwner = (sessionId: string, copies: Map<string, string>, isKnown: (id: string) => boolean): string`: when `sessionId` is the copy in `copies` for some origin and `isKnown(sessionId)` is false, returns that origin; otherwise returns `sessionId`.
  - `export type ResumeTarget = { kind: 'attach'; attachId: string } | { kind: 'resume' }`
  - `export const resumeTarget = (id: string, copies: Map<string, string>, running: Set<string>): ResumeTarget`: attach to `copies.get(id)` when present; else attach to `id` when `running` has it; else resume.

- [ ] **Step 1: Write the failing tests**

Use real-shaped command lines. Fixed values:

```ts
const OLD = 'a93ec47f-c243-42d8-af44-d04d02507a01'
const NEW1 = '177d3c3d-073e-4616-803f-c5b8b8930737'
const NEW2 = 'b7b631d6-a1e0-446d-9103-2c7f5a0f225b'
const copyLine = (id: string): string =>
  `C:\\claude.exe --session-id ${id} --fork-session --resume ${OLD} --name SOFRMPT-3879 --settings C:\\s.json`
const hostLine = (id: string): string =>
  `C:\\claude.exe --bg-pty-host \\\\.\\pipe\\cc-daemon-x-pty-${id.slice(0, 8)} 200 50 -- ${copyLine(id)}`
```

Tests (`describe` per function):
- `runningSessionIds`: `[hostLine(NEW1), copyLine(NEW1), { commandLine: 'C:\\claude.exe', startedAt: 1 }]` → `new Set([NEW1])`.
- `findCopies` picks the newest: procs `[{ commandLine: copyLine(NEW2), startedAt: 300 }, { commandLine: copyLine(NEW1), startedAt: 100 }]` → `new Map([[OLD, NEW2]])`; with the `startedAt` values swapped → `new Map([[OLD, NEW1]])`.
- `findCopies` ignores a line with `--fork-session` but no `--session-id` (`claude -p P --resume ${OLD} --fork-session --no-session-persistence`) → empty map.
- `isAgentRunning({ kind: 'interactive', sessionId: 'x' }, new Set())` → `true`; `({ kind: 'background', sessionId: NEW1 }, new Set())` → `false`; `({ kind: 'background', sessionId: NEW1 }, new Set([NEW1]))` → `true`.
- `agentOwner(NEW1, new Map([[OLD, NEW1]]), () => false)` → `OLD`; with `(id) => id === NEW1` → `NEW1`; `agentOwner(NEW2, new Map([[OLD, NEW1]]), () => false)` → `NEW2`.
- `resumeTarget(OLD, new Map([[OLD, NEW1]]), new Set([NEW1]))` → `{ kind: 'attach', attachId: NEW1 }`; `resumeTarget(OLD, new Map(), new Set([OLD]))` → `{ kind: 'attach', attachId: OLD }`; `resumeTarget(OLD, new Map(), new Set())` → `{ kind: 'resume' }`.

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run test/copies.test.ts`
Expected: FAIL, cannot resolve `../src/main/copies`.

- [ ] **Step 3: Implement `src/main/copies.ts` with the signatures above**

Parse ids with a UUID regex like `RESUME` in `processes.ts` (`[0-9a-fA-F]{8}-…-[0-9a-fA-F]{12}`).

- [ ] **Step 4: Run to verify they pass**

Run: `npx vitest run test/copies.test.ts`
Expected: PASS. Then `npx vitest run`, `npm run typecheck`, `npm run lint`: all pass.

---

### Task 2: Liveness from processes, copies attached under their origin, attach before resume

**Files:**
- Modify: `src/main/index.ts` (`refreshRunning` ~l.500, `refreshAgents` ~l.518, `bgAgents` declaration, `openTerminalNow` ~l.3042-3075, `stopBackground` call ~l.3157, `attachInVsCode` calls ~l.1281 and ~l.3251)

**Interfaces:**
- Consumes: `runningSessionIds`, `findCopies`, `isAgentRunning`, `agentOwner`, `resumeTarget` from Task 1.
- Produces: `bgAgents` values gain `attachId: string` (the agent's own session id; differs from the key when the key is an origin). `const agentIdOf = (id: string): string => bgAgents.get(id)?.attachId ?? id` in `index.ts`.

- [ ] **Step 1: Keep the last process facts.** In `refreshRunning`, after `claudeProcesses()`, store module-level `runningIds = runningSessionIds(procs)` and `copies = findCopies(procs)` (both initialised empty next to `liveAgentIds`).
- [ ] **Step 2: Filter and map agents.** In `refreshAgents`, keep only `isAgentRunning(a, runningIds)` agents (skip this filter until `refreshRunning` has run once, so background agents do not vanish at startup), then map each `sessionId` through `clearedIds` (as today) and then `agentOwner(id, copies, (x) => !!sessionById(x))`. Build `bgAgents` entries as `{ status, name, attachId: <agent's own sessionId after clearedIds> }`. `liveAgentIds` and `agentStatus` use the owner id.
- [ ] **Step 3: Attach to the right id.** Replace `attachArgs(id)` at ~l.3059 with `attachArgs(agentIdOf(id))`, and pass `agentIdOf(id)` to `stopBackground` (~l.3157) and to `attachInVsCode` (~l.1281 with `s.id`, ~l.3251).
- [ ] **Step 4: Attach instead of resuming.** In `openTerminalNow`, at the start of the `resume` branch (before `prepareTaskBrowser`), read fresh processes: `const procs = await claudeProcesses()`, compute `resumeTarget(id, findCopies(procs), runningSessionIds(procs))`, return `CANCELLED` if `!isCurrent()`. On `attach`, run `ptyHost.open(id, exe, attachArgs(target.attachId), s.projectPath, cols, rows)`, `void refreshRunning().then(refreshAgents).then(rescanAndPush)`, send `pty-attached` when `isKeepSize`, and return `{ error: null }`. On `resume`, keep today's code.
- [ ] **Step 5: Verify.** `npx vitest run`, `npm run typecheck`, `npm run lint`: all pass.
- [ ] **Step 6: Check in the running app.** Build and start Cockpit (`npm run dev`). In the SOFRMPT-3879 ticket view, open the main tab, then open the same ticket from the Live view and the command panel. In a shell: `claude agents --json` and the `claude.exe` process list. Expected: at most one `--fork-session --resume a93ec47f…` (or one `--session-id` process for the session), no new copy per view, and no tab saying "not attachable". If the app cannot be run, report it as unverified with the reason.

---

### Task 3: Neutral mode for "live, not a background agent"

**Files:**
- Modify: `src/main/terminal.ts:1,9`, `src/renderer/src/types.ts:84`, `src/main/index.ts:3066`, `src/renderer/src/dashboard/ClaudeTerminal.vue:155,263`, `src/renderer/src/dashboard/PromptSearch.vue:31`, `src/renderer/src/dashboard/QuickActions.vue:53`
- Test: `test/terminal.test.ts:27`

**Interfaces:**
- Produces: `TerminalMode = 'attach' | 'resume' | 'external' | 'elsewhere'` in both `terminal.ts` and `types.ts`.

- [ ] **Step 1: Change the test.** `test/terminal.test.ts:27` expects `'external'` instead of `'vscode'`.
- [ ] **Step 2: Run to verify it fails.** `npx vitest run test/terminal.test.ts`: FAIL, received `'vscode'`.
- [ ] **Step 3: Rename the mode** in the files listed. Exact copy:
  - `index.ts:3066`: `'this session runs in another terminal'` for `'external'`; the `'elsewhere'` message stays.
  - `PromptSearch.vue:31` and `QuickActions.vue:53`: `'The session runs in another terminal. Write to it there.'`
  - `ClaudeTerminal.vue`: `setMode('external')` and `v-if="mode === 'external'"`; the button text "Take over here" stays.
  - Do not touch `StartSessionPopover.vue` or the `'vscode' | 'background'` start mode, which is a different type.
- [ ] **Step 4: Verify.** `npx vitest run`, `npm run typecheck`, `npm run lint`: all pass. `grep -rn "'vscode'" src` lists only the start-mode uses and IPC channel names.

---

### Task 4: `cr` role and the tab bar

**Files:**
- Modify: `src/renderer/src/dashboard/tabs.ts`, `src/renderer/src/dashboard/follow.ts`, `src/renderer/src/dashboard/TicketView.vue` (`tabSessions` ~l.168, the "Older sessions…" `<select>` ~l.601)
- Test: `test/tabs.test.ts`, `test/follow.test.ts`

**Interfaces:**
- Produces:
  - `SessionRole = 'explain' | 'review' | 'mr' | 'cr' | 'main'`.
  - `sessionRole` returns `'cr'` for a name matching `/-cr$/`, checked before the `mrSessionId` check.
  - `roleLabel('cr', …)` → `'CR'`.
  - `export const barTabs = (sessions: Session[], openedIds: string[], roleOf: (s: Session) => string): Session[]` in `follow.ts`. It keeps: every session in `openedIds`; every live session that is not superseded; and per role, the not-superseded session with the highest `lastActive`. The result has no duplicates and is sorted by `lastActive`, newest first.

- [ ] **Step 1: Write the failing tests.**
  - `tabs.test.ts`: `sessionRole(s('a', 'SOFRMPT-1-cr'), KEY, null)` → `'cr'`; `sessionRole(s('a', 'SOFRMPT-1-cr'), KEY, 'a')` → `'cr'`; `sessionRole(s('b', 'SOFRMPT-1 review'), KEY, 'b')` → `'mr'`; `roleLabel('cr', s('a', 'SOFRMPT-1-cr'), KEY)` → `'CR'`.
  - `follow.test.ts` with sessions built as `({ id, name, lastActive, isLive, continuedAs }) as Session` and `roleOf = (x) => (/-cr$/.test(x.name ?? '') ? 'cr' : 'main')`:
    - main `m1` (lastActive 100), main `m2` (300), cr `c1` (200), none live, none opened → ids `['m2', 'c1']`.
    - the same plus `openedIds ['m1']` → `['m2', 'c1', 'm1']`.
    - `m1` live (lastActive 100), `m2` not live (300) → `['m2', 'm1']`.
    - `m1` (100), `c1` (200), `m2` (300, `continuedAs: 'm3'`), `m3` (50), none live or opened → `['c1', 'm1']`: `m2` is superseded, and `m1` is newer than `m3`.
    - Only mains, no `-cr` → only the newest main.
- [ ] **Step 2: Run to verify they fail.** `npx vitest run test/tabs.test.ts test/follow.test.ts`: FAIL (`'main'` received, `barTabs` not exported).
- [ ] **Step 3: Implement** `sessionRole`, `roleLabel` and `barTabs` as specified. Keep `visibleTabs` exported if other files still import it (`grep -rn visibleTabs src`); otherwise remove it and its tests.
- [ ] **Step 4: Use them in `TicketView.vue`.**
  - `tabSessions` becomes `barTabs(allSessions.value, openedIds.value, roleOf)`, falling back to `defaultSession()` when empty, as today.
  - The `<select>` shows when some session of `row.sessions` is not in `tabSessions`. It lists only those sessions, sorted by `lastActive` descending, with the same option text as today.
- [ ] **Step 5: Verify.** `npx vitest run`, `npm run typecheck`, `npm run lint`: all pass.
- [ ] **Step 6: Check in the running app.** Open SOFRMPT-3879 in the ticket view. Expected: one main tab, one "CR" tab (`1787405d`), newest first. "Older sessions…" lists the other sessions newest first, and no sessions cleared by `/clear` appear as tabs. If the app cannot be run, report it as unverified with the reason.
