# Orchestrator Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Start many Jira tickets and MR jobs from one popup, run them through a parallel-limited queue, auto-answer routine prompts per autonomy level, drive "Autonomous" tickets through their handoff points, and watch the user's own MRs for new human comments.

**Architecture:** Pure logic lives in small modules in `src/main` (`orchestrator.ts`, `guard.ts`, `judge.ts`, `mrwatch.ts`) with vitest tests. `index.ts` wires them to the existing start functions (`startTask`, `startReview`, `startAddress`), the inbox answer path (`answerInbox`), `sendPrompt`, and the existing timers. The renderer gets one new dashboard page, "Orchestrator", plus a "Start jobs" dialog.

**Tech Stack:** Electron main process (TypeScript, Node), Vue 3 `<script setup>` renderer, vitest.

**Spec:** `docs/superpowers/specs/2026-11-23-orchestrator-design.md`

## Global Constraints

- Code style (CLAUDE.md): named exports only; every arrow function assigned to a `const`; no comments in code; booleans start with `is`.
- Smallest diff: do not reformat or rename untouched code.
- **No commits or pushes.** The user commits. Each task ends with the tests and `npm run typecheck` instead of a commit step.
- The orchestrator never approves or requests `git commit`, `git push`, `mr create`, `mr update`, `draft-note`, `jira.js comment`, a remote branch delete, or any Jira/GitLab publish. It never picks "Yes, and don't ask again" (`PERMISSION_KEYS.always`). It never writes free text into a question.
- Default `orchestratorMaxParallel` = `2`; default `orchestratorBots` = `'dao-gitlab'`; judge timeout `60_000` ms; MR watch runs on the existing 120 s `refreshMyMrs` cycle.
- Default autonomy: `'autonomous'` when the Jira issue type is `Bug`, else `'manual'`. MR jobs always use `'routine'`.
- Run tests with `npx vitest run test/<file>.test.ts`; full gate `npm test` and `npm run typecheck`.

## Review Focus

- A judge answer arriving after the user already answered the same prompt in the terminal must not type into the session: the `toolUseId` re-check in `answerInbox` covers it. Task 4 tests `allowedKeys` and Task 7 calls only `answerInbox`.
- A Bash permission prompt whose command is longer than 300 characters and ends in `&& git push` must be escalated. Task 2 tests the guard on the full raw input, never on `PendingTool.input`.
- A GitLab fetch failure must not end an MR watch or re-fire on old notes after a restart. Task 5 tests `newHumanNotes` with `lastSeenId`; Task 7 ends a watch only on a confirmed `merged` or `closed` state.
- A Cockpit restart in the middle of an auto-handoff must not send `/clear` to a session that never wrote its handoff. Task 3 tests that `handoffPhase` is persisted and `nextHandoffStep` only clears after `handoff` → turn over.
- Two jobs for the same key must never both start, and a queued job whose ticket already has a live session must not start a second one. Task 3 tests `jobsToStart` skipping keys with a live session.

---

### Task 1: Orchestrator state, settings and persistence

**Files:**
- Create: `src/main/orchestrator.ts`
- Modify: `src/main/store.ts` (`Settings`, `State`, `DEFAULT_SETTINGS`, default state, `loadState`)
- Test: `test/orchestrator.test.ts`, `test/store.test.ts`

**Interfaces:**
- Produces (in `src/main/orchestrator.ts`):
  ```ts
  export type Autonomy = 'manual' | 'autonomous' | 'routine'
  export type JobKind = 'ticket' | 'review' | 'address' | 'watch'
  export type JobState = 'queued' | 'starting' | 'working' | 'waiting' | 'handoff' | 'finished' | 'failed'
  export type HandoffPhase = 'none' | 'handoff' | 'clearing' | 'resuming'
  export interface JobLog { at: number; text: string }
  export interface Job {
    id: string
    kind: JobKind
    key: string
    title: string
    repo: string | null
    autonomy: Autonomy
    state: JobState
    sessionId: string | null
    handoffPhase: HandoffPhase
    lastSeenNoteId: number | null
    isCommentsPending: boolean
    log: JobLog[]
    createdAt: number
  }
  export interface OrchestratorState { jobs: Job[] }
  export const LOG_LIMIT = 20
  export const emptyOrchestrator = (): OrchestratorState
  export const loadOrchestrator = (raw: unknown): OrchestratorState
  export const defaultAutonomy = (issueType: string | null): Autonomy
  export const jobId = (kind: JobKind, key: string): string
  export const addLog = (job: Job, text: string, at: number): Job
  ```
- Produces (in `store.ts`): `State.orchestrator: OrchestratorState`, `Settings.orchestratorMaxParallel: number`, `Settings.orchestratorBots: string`.

- [ ] **Step 1: Write the failing tests** in `test/orchestrator.test.ts`:
  - `defaultAutonomy('Bug')` → `'autonomous'`; `defaultAutonomy('Story')` and `defaultAutonomy(null)` → `'manual'`.
  - `jobId('ticket', 'SOFKRS-1')` → `'ticket:SOFKRS-1'`.
  - `addLog` keeps the newest `LOG_LIMIT` entries: after 25 calls, `log.length === 20` and the last entry's text is the 25th.
  - `loadOrchestrator(undefined)` → `{ jobs: [] }`. `loadOrchestrator({ jobs: [validJob, { kind: 'bogus' }, 7] })` keeps only `validJob`. A job stored with `state: 'starting'` loads as `'queued'` when its `sessionId` is `null`, so a crash mid-start retries.
  - In `test/store.test.ts`: `loadState` on a file without the new fields gives `orchestrator: { jobs: [] }`, `settings.orchestratorMaxParallel === 2`, `settings.orchestratorBots === 'dao-gitlab'`.
- [ ] **Step 2: Run** `npx vitest run test/orchestrator.test.ts test/store.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** the types and functions above. `loadOrchestrator` validates every field type and drops invalid jobs. In `store.ts`, add the two settings with their defaults, add `orchestrator` to the default state and to `loadState` (via `loadOrchestrator(o.orchestrator)`). `orchestratorMaxParallel` loads only a number ≥ 1, else 2.
- [ ] **Step 4: Run** the same tests. Expected: PASS. Then run `npm run typecheck`. Expected: no new errors in the changed files.

### Task 2: Hard-rule guard

**Files:**
- Create: `src/main/guard.ts`
- Modify: `src/main/transcript.ts` (one new export)
- Test: `test/guard.test.ts`, `test/transcript.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export const isForbiddenRequest = (toolName: string, rawInput: unknown): boolean
  export const pendingRawInput = (lines: string[]): unknown | null
  ```
- `pendingRawInput` is in `transcript.ts`. It returns the `input` object of the single pending `tool_use` of the last assistant message. It returns `null` in the same cases where `pendingRequest` returns `pendingTool: null`. Reuse `lastMessage`.

- [ ] **Step 1: Write the failing tests.**
  - `isForbiddenRequest('Bash', { command: 'git commit -m x' })` → `true`. The same holds for each of these, so a `test.each` over them returns `true`:
    - `'git push origin HEAD'`
    - `'npm test && git push --force-with-lease'`, plus the same command padded with 400 characters of `echo` before it
    - `'node C:/Users/ASSET-17300/.claude/tools/gitlab.js mr create --title x'`
    - `'node …/gitlab.js mr update 5 --title y'`
    - `'node …/gitlab.js mr draft-note 5 --body z'`
    - `'node …/jira.js comment SOFKRS-1 --body-file a.md'`
    - `'git push origin --delete feat/x'`
    - `'gh pr create'`
  - The following → `false`:
    - `isForbiddenRequest('Bash', { command: 'git diff origin/develop' })`
    - `{ command: 'node …/gitlab.js mr view 5' }`
    - `{ command: 'npx vitest run' }`
    - `isForbiddenRequest('Read', { file_path: 'a.ts' })`
  - `isForbiddenRequest('AskUserQuestion', { questions: [{ question: 'Czy zrobić commit i push?', options: [...] }] })` → `true`: the question text mentions commit or push. The same question about the plan → `false`.
  - In `test/transcript.test.ts`: `pendingRawInput` on a fixture whose last assistant message has one `Bash` `tool_use` with a 500-character command returns the full 500-character command. It returns `null` for two tool uses and for `ExitPlanMode`.
- [ ] **Step 2: Run** `npx vitest run test/guard.test.ts test/transcript.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** For `Bash`, `isForbiddenRequest` tests `command` with a regex list: `\bgit\s+(commit|push)\b`, `gitlab\.js\s+mr\s+(create|update|draft-note)\b`, `jira\.js\s+comment\b`, `\bgh\s+(pr|issue)\s+(create|merge|close|comment)\b`, `\bglab\b`. For `AskUserQuestion`, it tests the joined question and option text with `/\b(commit|push|draft[- ]?note|merge request|MR create|opublikuj|wypchnij|wypchnąć)\b/i`. Any other tool → `false`.
- [ ] **Step 4: Run** the tests. Expected: PASS.

### Task 3: Queue, job transitions and handoff steps

**Files:**
- Modify: `src/main/orchestrator.ts`
- Test: `test/orchestrator.test.ts`

**Interfaces:**
- Consumes: the Task 1 types; `Status` from `../renderer/src/types`.
- Produces:
  ```ts
  export interface SessionView { id: string; status: Status; ticket: string | null; isLive: boolean }
  export const jobsToStart = (state: OrchestratorState, maxParallel: number, liveKeys: Set<string>): Job[]
  export const nextJobState = (job: Job, session: SessionView | null): JobState
  export const isHandoffStop = (prev: Status, now: Status, handoffWrittenAt: number | null, turnStartedAt: number): boolean
  export const nextHandoffStep = (phase: HandoffPhase, prev: Status, now: Status): { phase: HandoffPhase; action: 'none' | 'clear' | 'resume' }
  export const resumePrompt = (ticket: string, now: Date): string
  ```

- [ ] **Step 1: Write the failing tests.**
  - `jobsToStart` with `maxParallel` 2:
    - jobs `[starting, queued A, queued B, queued C]` (no live keys) → `[A]`;
    - with no job `starting` → `[A, B]`;
    - a queued job whose `key` is in `liveKeys` is skipped;
    - `watch` jobs never take a slot and are never returned.
  - `nextJobState`:
    - `starting` with `session: null` stays `starting`;
    - a session `working` → `working`;
    - `waiting` → `waiting`;
    - `checkout` → `finished`;
    - a `closed` session → `finished`;
    - a `handoff` job keeps `handoff` until its phase returns to `'none'`.
  - `isHandoffStop('working', 'idle', 1000, 900)` → `true`. With `handoffWrittenAt` `null`, or older than `turnStartedAt`, → `false`. `('working', 'waiting', …)` → `false`.
  - `nextHandoffStep`, mirroring `nextClearStep` in `src/renderer/src/dashboard/context.ts`:
    - `('handoff', 'working', 'idle')` → `{ phase: 'clearing', action: 'clear' }`;
    - `('clearing', 'idle', 'idle')` → `{ phase: 'resuming', action: 'resume' }`;
    - `('resuming', 'idle', 'working')` → `{ phase: 'none', action: 'none' }`;
    - `('handoff', 'working', 'waiting')` → `{ phase: 'handoff', action: 'none' }`.
  - `resumePrompt('SOFKRS-1', date)` contains `handoffPath('SOFKRS-1', date)` and the word `kontynuuj`. It does not contain `czekaj`.
- [ ] **Step 2: Run** `npx vitest run test/orchestrator.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - `resumePrompt` imports `handoffPath` from `../renderer/src/dashboard/context`, as `store.ts` already imports from the renderer. Its text: `Przeczytaj ${path} według skilla handoff i kontynuuj następny krok workflow zadania.`
  - `jobsToStart` counts jobs in state `starting` against `maxParallel` and returns queued jobs in `createdAt` order.
- [ ] **Step 4: Run** the tests. Expected: PASS.

### Task 4: Waiting decision and judge

**Files:**
- Create: `src/main/judge.ts`
- Test: `test/judge.test.ts`

**Interfaces:**
- Consumes: `Autonomy` (Task 1), `isForbiddenRequest` (Task 2), `PendingTool` from `../renderer/src/types`, `PERMISSION_KEYS` and `optionKey` from `../renderer/src/dashboard/inbox`.
- Produces:
  ```ts
  export type WaitingDecision = 'escalate' | 'judge'
  export const decideWaiting = (autonomy: Autonomy, pending: PendingTool | null, rawInput: unknown, isAttached: boolean): WaitingDecision
  export const allowedKeys = (pending: PendingTool, questionOptions: string[]): string[]
  export interface JudgeContext { ticket: string; title: string; pending: PendingTool; rawInput: unknown; questionOptions: string[]; tail: { role: 'user' | 'assistant'; text: string }[] }
  export const judgePrompt = (ctx: JudgeContext): string
  export const judgeArgs = (prompt: string): string[]
  export interface Verdict { action: 'answer' | 'escalate'; key: string | null; reason: string }
  export const parseVerdict = (out: string, allowed: string[]): Verdict
  export const JUDGE_TIMEOUT_MS = 60_000
  ```

- [ ] **Step 1: Write the failing tests.**
  - `decideWaiting` returns `'escalate'` for:
    - `'manual'`, any input;
    - `pending: null` (hidden prompt), any autonomy;
    - `isAttached: false`;
    - a forbidden raw input;
    - `'routine'` with an `AskUserQuestion`.
  - `decideWaiting` returns `'judge'` for:
    - `'routine'` with a `Bash` `git diff`;
    - `'autonomous'` with an `AskUserQuestion` about the plan.
  - `allowedKeys`:
    - a permission prompt (`name` not `AskUserQuestion`) → `[PERMISSION_KEYS.yes, PERMISSION_KEYS.no]`, never `PERMISSION_KEYS.always`;
    - an `AskUserQuestion` with 3 options → `['1', '2', '3']`.
  - `parseVerdict`:
    - output with text around `{"action":"answer","key":"1","reason":"plan ok"}` → that verdict;
    - `key` `'2'` when `allowed` is `['1','3']` → `{ action: 'escalate', key: null, reason: … }`;
    - invalid JSON → escalate;
    - `action: 'answer'` with `key: null` → escalate.
  - `judgeArgs('P')` contains `'-p'`, `'P'`, `'--no-session-persistence'`, `'--model'`, `'sonnet'`. It does not contain `'--resume'`.
  - `judgePrompt` output contains the ticket key and each option label. It states that an execution choice of Subagent-Driven / Inline / Pair is answered with the Subagent-Driven option. It also states that anything about commit, push, MR or publishing must be escalated.
- [ ] **Step 2: Run** `npx vitest run test/judge.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** `judgePrompt` asks for exactly one JSON object `{"action","key","reason"}` and lists the allowed keys. The prompt text is the builder's choice within those rules. `parseVerdict` takes the first `{…}` block of `out`.
- [ ] **Step 4: Run** the tests. Expected: PASS.

### Task 5: MR comment watch logic

**Files:**
- Create: `src/main/mrwatch.ts`
- Modify: `src/main/gitlab.ts` (`fetchMyUsername`, `fetchMrState`)
- Test: `test/mrwatch.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export const parseBots = (csv: string): string[]
  export const newHumanNotes = (discussionsJson: unknown, lastSeenId: number | null, me: string, bots: string[]): { ids: number[]; maxId: number | null }
  export const watchAction = (hasNew: boolean, addressSession: { status: Status; isLive: boolean } | null): 'none' | 'prompt' | 'hold' | 'start'
  export const newCommentsPrompt = (iid: number): string
  ```
  In `gitlab.ts`:
  ```ts
  export const fetchMyUsername = (base: string, token: string): Promise<string | null>
  export const fetchMrState = (base: string, token: string, projectId: number, iid: number): Promise<'opened' | 'merged' | 'closed' | null>
  ```
  `fetchMyUsername` reads `/user` → `username`. `fetchMrState` reads `/projects/:id/merge_requests/:iid` → `state`; `null` on failure.

- [ ] **Step 1: Write the failing tests.** Use a discussions fixture with these notes:
  - id 10 by `me`;
  - id 11, `system: true`;
  - id 12 by `dao-gitlab`;
  - id 13 by `anna`;
  - id 14 by `sonarqube`.

  Assertions:
  - `newHumanNotes(json, null, 'me', ['dao-gitlab'])` → `{ ids: [13, 14], maxId: 14 }`. `maxId` counts every note, so old bot notes never re-trigger.
  - With `lastSeenId` 13 → `{ ids: [14], maxId: 14 }`.
  - A non-array input → `{ ids: [], maxId: null }`.
  - `parseBots(' dao-gitlab, Bot2 ,')` → `['dao-gitlab', 'bot2']`. Matching is case-insensitive.
  - `watchAction`:
    - `(false, …)` → `'none'`;
    - `(true, null)` → `'start'`;
    - `(true, { status: 'idle', isLive: true })` → `'prompt'`;
    - `(true, { status: 'working', isLive: true })` and `{ status: 'waiting', … }` → `'hold'`;
    - `(true, { status: 'idle', isLive: false })` → `'start'`.
  - `newCommentsPrompt(534)` mentions `!534` and `address-mr-comments`. It says not to commit, push or reply in GitLab.
- [ ] **Step 2: Run** `npx vitest run test/mrwatch.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the functions above.
- [ ] **Step 4: Run** the tests. Expected: PASS.

### Task 6: `startTask` warm-up completion

**Files:**
- Modify: `src/main/index.ts` (`startTask`, around line 929)
- Test: `test/tasks.test.ts` (only if `warmUpTask` changes; otherwise no test)

**Interfaces:**
- Produces: `startTask(key, title, repo, mode, onWarmUpDone?: () => void)`. The new optional last parameter is called once when `warmUpTask` settles (success or failure), or immediately when the start fails. Existing callers are unchanged.

- [ ] **Step 1: Implement.** Make the local `warmUp` helper chain `.finally(() => onWarmUpDone?.())` on the `warmUpTask` promise. Call `onWarmUpDone?.()` on every early `return { error }` path.
- [ ] **Step 2: Run** `npm test` and `npm run typecheck`. Expected: PASS, no new type errors.

### Task 7: Wire the orchestrator in the main process

**Files:**
- Modify: `src/main/index.ts`
- Modify: `src/preload/index.ts`, `src/preload/index.d.ts`

**Interfaces:**
- Consumes: Tasks 1–6; existing `startTask`, `startReview`, `startAddress`, `answerInbox`, `sendPrompt`, `modeOf`, `lastSessions`, `mrItems`, `myTasks`, `appState.mrSessions`, `throughCleared`/`continuations`, `handoffPrompt` from `../renderer/src/dashboard/context`, `findHandoff`, and `handoffMtime`.
- Produces:
  - IPC `orchestrator-start`, taking `jobs: { kind: 'ticket' | 'review' | 'watch'; key: string; title: string; repo: string | null; autonomy: Autonomy }[]` and returning `{ error: string | null }`.
  - IPC `orchestrator-set-autonomy`, taking `(id: string, autonomy: Autonomy)`.
  - IPC `orchestrator-remove`, taking `(id: string)`.
  - IPC `orchestrator-get` → `OrchestratorState`.
  - Push channel `orchestrator` sends `OrchestratorState` on every change.
  - Preload exposes `startJobs`, `setJobAutonomy`, `removeJob`, `getOrchestrator`, `onOrchestrator(cb)`.

- [ ] **Step 1: Add the `orchestrator` state helpers.** `setJobs(next)` saves `appState`, then pushes on `orchestrator`. `updateJob(id, fn)` applies `fn` to one job.
- [ ] **Step 2: Add the queue runner `pumpQueue()`.**
  - For each job from `jobsToStart(…, appState.settings.orchestratorMaxParallel, liveKeys)`, mark it `starting` and log it.
  - A `ticket` job calls `startTask(key, title, repo, 'background', onDone)`, where `onDone` sets the job to `working` and calls `pumpQueue()`.
  - A `review` job calls `startReview(key)`. An `address` job calls `startAddress(key)`. Each frees its slot on the first sight of its session as `working`, or after 120 s, whichever comes first.
  - A start error sets the job to `failed` with the error in the log.
  - `liveKeys` = tickets and MR keys that have a live session in `lastSessions` / `appState.mrSessions`.
- [ ] **Step 3: Add the session tick `tickJobs()`.** Call it from the existing `setInterval(pushSessions, 2000)` cycle, after `lastSessions` updates. For each non-watch job:
  - Re-bind `sessionId` through `throughCleared(continuations.links)`, so a `/clear` successor replaces it.
  - Update `state` with `nextJobState`.
  - When the session newly becomes `waiting`:
    - read the tail (`parseTail` and `pendingRawInput` on the transcript lines);
    - compute `decideWaiting(job.autonomy, pendingTool, raw, (await modeOf(id)) === 'attach')`.
  - On `'judge'`:
    - spawn `claude` with `judgeArgs(judgePrompt(ctx))`, killing it after `JUDGE_TIMEOUT_MS`. Spawn as `autohandoff` does, with `stdio` piped to collect stdout;
    - pass the output through `parseVerdict` with `allowedKeys`;
    - recheck `isForbiddenRequest`;
    - then call `answerInbox(id, pending.toolUseId, verdict.key)`;
    - log `auto: <key> — <reason>`, or `escalated: <reason>`.
  - Never judge the same `toolUseId` twice: keep a `Set<string>`.
  - For an `autonomous` ticket job:
    - when `isHandoffStop` is true (handoff mtime from `handoffMtime(findHandoff(key))`, turn start = the session's last `working` transition), set `state: 'handoff'`, `handoffPhase: 'handoff'`, and `sendPrompt(id, handoffPrompt(key, new Date()))`;
    - then on each tick apply `nextHandoffStep`:
      - `'clear'` → `sendPrompt(id, '/clear')`;
      - `'resume'` → `sendPrompt(newId, resumePrompt(key, new Date()))` on the re-bound id.
  - Re-bind the session id before every `nextHandoffStep` call. If a job stays in `clearing` or `resuming` for more than 5 minutes, log `handoff stalled`, set `handoffPhase: 'none'` and `state: 'waiting'`, so the user sees it.
  - For a `manual` ticket job, the same stop only sets `state: 'handoff'` and logs `waiting for Clear + handoff`.
- [ ] **Step 4: Add the MR watch.** At the end of `refreshMyMrs`, for each `watch` job:
  - fetch discussions with the existing `apiGet` path used by `withThreadCounts`;
  - compute `newHumanNotes(json, job.lastSeenNoteId, myUsername, parseBots(settings.orchestratorBots))`, where `myUsername` comes from `fetchMyUsername` and is cached;
  - save `maxId` as `lastSeenNoteId`.

  On the first fetch after the job is created, set `lastSeenNoteId` to `maxId` without acting. The one exception: the job was created from the popup with open threads. In that case run `startAddress` once.

  Then apply `watchAction` with the address session from `appState.mrSessions[key]`:
  - `'start'` queues an `address` job;
  - `'prompt'` calls `sendPrompt(id, newCommentsPrompt(iid))`;
  - `'hold'` sets `isCommentsPending: true`. `tickJobs` then sends the prompt when that session turns `idle` and clears the flag.

  When the MR is missing from `mrItems`, call `fetchMrState`. Set the job `finished` only on `'merged'` or `'closed'`.
- [ ] **Step 5: Auto-watch own MRs of orchestrated tickets.** In `refreshMyMrs`, add a `watch` job for any own MR (`author` is `gitlabMe`) whose `ticket` has an orchestrator `ticket` job and no `watch` job yet.
- [ ] **Step 5a: Warn about prompt-skipping sessions.** When a job's session process command line (`claudeProcesses()`) contains `--dangerously-skip-permissions` or `--permission-mode bypassPermissions`, log once: `prompts are skipped in this session, so the hard rules cannot see anything`.
- [ ] **Step 6: Add the IPC handlers and preload methods** listed in Produces.
  - `orchestrator-start` builds jobs with `jobId`, skips ids that already exist, sets MR jobs to `'routine'`, then calls `pumpQueue()`.
  - Call `pumpQueue()` once after app start, so queued jobs survive a restart.
- [ ] **Step 7: Run** `npm test` and `npm run typecheck`. Expected: PASS, no new type errors in changed files.

### Task 8: Renderer — Orchestrator page and Start jobs dialog

**Files:**
- Create: `src/renderer/src/dashboard/OrchestratorView.vue`
- Create: `src/renderer/src/dashboard/StartJobsDialog.vue`
- Create: `src/renderer/src/dashboard/orchestrator.ts`
- Modify: `src/renderer/src/dashboard/DashboardApp.vue`, `src/renderer/src/dashboard/Sidebar.vue`
- The Orchestrator **replaces the Today page** (user decision): keep the page key `'today'` in `DashboardPage` so the default page and saved navigation keep working, render `OrchestratorView` there instead of `TodayView`, and rename the sidebar entry to "Orchestrator". Drop the Today-only wiring in `DashboardApp.vue` (`todayItems`, `openToday` and their imports) when nothing else uses it; leave `TodayView.vue` and `today.ts` files in place unless they become unreferenced, then delete them together with their tests.
- Test: `test/orchestrator-view.test.ts`

**Interfaces:**
- Consumes: the Task 7 preload methods; `my-tasks` and `my-mrs` data already in `DashboardApp.vue`; `focusInDashboard`-style navigation used by Inbox rows.
- Produces (in `orchestrator.ts`):
  ```ts
  export interface PickRow { kind: 'ticket' | 'review' | 'watch'; key: string; title: string; repo: string | null; autonomy: Autonomy; isLive: boolean }
  export const ticketPickRows = (tickets: { key: string; summary: string; type: string | null }[], repoFor: (key: string) => string | null, liveKeys: Set<string>): PickRow[]
  export const mrPickRows = (mrs: MrRow[], me: string | null, liveKeys: Set<string>): PickRow[]
  export const stateLabel = (state: JobState): string
  ```
  `mrPickRows` makes `'review'` rows for other people's MRs and `'watch'` rows for the user's own.

- [ ] **Step 1: Write the failing tests** for `orchestrator.ts`:
  - `ticketPickRows` gives a `Bug` the `'autonomous'` autonomy and other types `'manual'`, and sets `isLive` from `liveKeys`;
  - `mrPickRows` splits by `author === me` into `'watch'` / `'review'`, all with autonomy `'routine'`;
  - `stateLabel('handoff')` → `'waiting for handoff'`, `'waiting'` → `'waiting for you'`.
- [ ] **Step 2: Run** `npx vitest run test/orchestrator-view.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement `orchestrator.ts`.** Then build `StartJobsDialog.vue`:
  - two checkbox lists, "Tickets" and "MRs";
  - ticket rows get a repo `<select>` (roots as in `StartSessionPopover`) and an autonomy toggle (`I decide` / `Autonomous`);
  - rows with `isLive` are disabled;
  - a "Start" button calls `window.api.startJobs`.

  Then build `OrchestratorView.vue`:
  - one row per job with key, kind, `stateLabel`, an autonomy toggle (ticket jobs only), the last 3 log lines and "Remove";
  - clicking a row opens the ticket or MR view the same way Inbox rows do;
  - a "Start jobs…" button opens the dialog.

  Put the view in place of Today as described in Files.
- [ ] **Step 4: Run** `npm test` and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Manual check.** Run `npm run dev`, open Orchestrator, then "Start jobs…". Check one Bug ticket and one MR to review, then Start. Expected:
  - both appear as `queued`, then `starting`; the third job waits until a slot frees;
  - a permission prompt for `git diff` in the review session is auto-answered and logged;
  - an AskUserQuestion in the review stays "waiting for you".
