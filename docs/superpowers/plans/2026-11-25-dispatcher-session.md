# Dispatcher Session Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Sonnet Claude session named `dispatcher` that the user chats with, fed by Cockpit's orchestrator through an event feed and bridge commands, which answers or relays the questions of every orchestrated session.

**Architecture:** Cockpit stays the engine: queue, comment watch, hard rules, `answerInbox` keystrokes. A new pure module `src/main/dispatcher.ts` holds the event feed and the dispatcher's hard rules. `index.ts` wires it into `setJobs`, `handleWaiting` and new bridge routes. `cockpit.js` gets the matching commands. A `dispatcher` skill tells the session how to use them.

**Tech Stack:** Electron main (TypeScript), Vue 3 renderer, vitest, Node CLI (`cockpit.js`), Claude Code skill (Markdown).

**Spec:** `docs/superpowers/specs/2026-11-25-dispatcher-session-design.md` (builds on `docs/superpowers/specs/2026-11-23-orchestrator-design.md`).

## Global Constraints

- Named exports only, no `export default`.
- Every arrow function is assigned to a named `const`.
- No comments in new code.
- Booleans get an `is` prefix (`isReset`, `isDispatcherLive`).
- Smallest possible diff: do not reformat or rename untouched code.
- Never commit or push. Every task ends with the changes left uncommitted for the user's review (user CLAUDE.md overrides the skill's commit steps).
- Event limit `500`, `watch` poll interval `5000` ms, dispatcher model `sonnet`, session name `dispatcher`, working folder `~/.claude`.

## Review Focus

1. Cockpit restarts while the dispatcher runs: `events --since 812` against a feed at `seq` 3 must return `isReset: true`, so the dispatcher resyncs instead of going silent (test in Task 1).
2. The user answers in the Inbox while the dispatcher answers the same prompt: the second answer must be refused with the `NOT_PENDING` error, not typed into the next prompt (`answerInbox` already checks `toolUseId`; Task 3 routes through it, and the manual check in Task 6 covers it).
3. The dispatcher sends `prompt` "zrób commit i wypchnij": it must be refused, because a ticket session reads it as the user's own request (test in Task 1).
4. A prompt "zostaw zmiany niezacommitowane" must not be refused (the guard's `IGNORED_QUESTION_WORD` rule; test in Task 1).
5. The dispatcher session is closed while an "Autonomous" job waits: the judge must take over again, not leave the prompt unanswered (`isDispatcherLive` test in Task 1, wiring in Task 2).

---

### Task 1: Pure dispatcher module

**Files:**
- Create: `src/main/dispatcher.ts`
- Modify: `src/main/guard.ts` (export one new function)
- Test: `test/dispatcher.test.ts`

**Interfaces:**
- Consumes: `Job`, `JobKind`, `JobState` from `src/main/orchestrator.ts`; `PendingTool`, `Status` from `src/renderer/src/types.ts`; `isForbiddenRequest` from `src/main/guard.ts`; `allowedKeys` from `src/main/judge.ts`; `PERMISSION_KEYS` from `src/renderer/src/dashboard/inbox.ts`.
- Produces:
  - `export interface DispatchOption { key: string; label: string }`
  - `export interface DispatchEvent { seq: number; at: number; type: 'job' | 'waiting'; jobId: string; key: string; kind: JobKind; state: JobState; text: string; toolUseId: string | null; tool: string | null; options: DispatchOption[] }`
  - `export const EVENT_LIMIT = 500`
  - `export const DISPATCHER_NAME = 'dispatcher'`
  - `export const appendEvents = (events: DispatchEvent[], added: Omit<DispatchEvent, 'seq'>[]): DispatchEvent[]` — numbers `added` from the last `seq` + 1 (1 when empty) and keeps the last `EVENT_LIMIT`.
  - `export const eventsSince = (events: DispatchEvent[], since: number): { events: DispatchEvent[]; latest: number; isReset: boolean }` — `isReset` when `since > latest`; then `events` is all events.
  - `export const jobLogEvents = (prev: Job[], next: Job[], at: number): Omit<DispatchEvent, 'seq'>[]` — one `job` event per log line in `next` that is newer than the newest `at` of the same job in `prev` (all lines for a new job).
  - `export const waitingEvent = (job: Job, pending: PendingTool, questionOptions: string[], at: number): Omit<DispatchEvent, 'seq'>` — `text` is `pending.input`; `options` pair `allowedKeys(pending, questionOptions)` with the question labels, or with `Yes`/`No` for permission prompts.
  - `export const refusedAnswer = (pending: PendingTool, rawInput: unknown, questionOptions: string[], key: string): string | null`
  - `export const refusedPrompt = (text: string, state: JobState): string | null`
  - `export const isDispatcherLive = (status: Status | null): boolean` — `status !== null && status !== 'closed'`.
  - `export const dispatcherArgs = (): string[]` — `['--bg', '--name', DISPATCHER_NAME, '--model', 'sonnet', 'Use the dispatcher skill.']`.
  - In `guard.ts`: `export const isForbiddenPrompt = (text: string): boolean` — `isForbiddenCommand(text)` or `FORBIDDEN_QUESTION` on the text filtered by `IGNORED_QUESTION_WORD`, the same way `questionText` filters words.

- [ ] **Step 1: Write the failing tests** in `test/dispatcher.test.ts`, one `it` each:
  - `appendEvents` on `[]` with two events gives `seq` 1 and 2; on 500 events plus one keeps 500 with the last `seq` 501.
  - `eventsSince(events with seq 1..3, 1)` gives seq 2 and 3, `latest: 3`, `isReset: false`; `eventsSince(same, 812)` gives all three and `isReset: true`; `eventsSince([], 0)` gives `latest: 0`, `isReset: false`.
  - `jobLogEvents`: a job whose `log` grows from 1 to 3 lines gives 2 events with the new texts; a job only in `next` gives one event per log line; an unchanged job gives none.
  - `waitingEvent` for an AskUserQuestion with options `['Subagent-Driven', 'Inline']` gives `options` `[{ key: '1', label: 'Subagent-Driven' }, { key: '2', label: 'Inline' }]` (keys from `optionKey`); for a `Bash` permission prompt gives `[{ key: '1', label: 'Yes' }, { key: '3', label: 'No' }]`.
  - `refusedAnswer` returns a reason for a `Bash` pending with raw input `{ command: 'git push origin HEAD' }`; for key `'2'` on a permission prompt (`PERMISSION_KEYS.always`); for key `'9'` on a two-option question; returns `null` for key `'1'` on `{ command: 'npm test' }`.
  - `refusedPrompt('zrób commit i wypchnij', 'working')` and `refusedPrompt('run gitlab.js mr create', 'working')` return a reason; `refusedPrompt('zostaw zmiany niezacommitowane i popraw test', 'working')` returns `null`; `refusedPrompt('popraw test', 'waiting')` returns a reason.
  - `isDispatcherLive('idle')` is `true`; `isDispatcherLive('closed')` and `isDispatcherLive(null)` are `false`.

- [ ] **Step 2: Run the tests to see them fail**

Run: `npx vitest run test/dispatcher.test.ts`
Expected: FAIL, `Failed to resolve import "../src/main/dispatcher"`.

- [ ] **Step 3: Implement `src/main/dispatcher.ts` and `isForbiddenPrompt` in `guard.ts`** with the signatures above. `refusedAnswer` checks, in order: `isForbiddenRequest(pending.name, rawInput)`, then `key === PERMISSION_KEYS.always` for non-AskUserQuestion tools, then `key` not in `allowedKeys(pending, questionOptions)`. `refusedPrompt` checks `state === 'waiting'` first, then `isForbiddenPrompt(text)`.

- [ ] **Step 4: Run the tests to see them pass**

Run: `npx vitest run test/dispatcher.test.ts test/guard.test.ts test/judge.test.ts`
Expected: PASS, no failures.

- [ ] **Step 5: Stop.** Leave the changes uncommitted.

### Task 2: Keep the dispatcher id, feed events, hand "Autonomous" prompts to the dispatcher

**Files:**
- Modify: `src/main/orchestrator.ts` (`OrchestratorState`, `emptyOrchestrator`, `loadOrchestrator`)
- Modify: `src/main/index.ts` (`setJobs` at ~2247, `handleWaiting` at ~2359)
- Test: `test/orchestrator.test.ts` (add cases)

**Interfaces:**
- Consumes: everything Task 1 produces.
- Produces:
  - `OrchestratorState` gains `dispatcherSessionId: string | null`.
  - In `index.ts`: `let dispatchEvents: DispatchEvent[] = []` and `const dispatcherLive = (): boolean` that returns `isDispatcherLive(sessionById(id)?.status ?? null)` for `appState.orchestrator.dispatcherSessionId`.

- [ ] **Step 1: Write the failing tests** in `test/orchestrator.test.ts`:
  - `loadOrchestrator({ jobs: [], dispatcherSessionId: 'abc' }).dispatcherSessionId` is `'abc'`.
  - `loadOrchestrator({ jobs: [] }).dispatcherSessionId` and `emptyOrchestrator().dispatcherSessionId` are `null`.
  - `loadOrchestrator({ jobs: [], dispatcherSessionId: 7 }).dispatcherSessionId` is `null`.

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run test/orchestrator.test.ts`
Expected: FAIL on `dispatcherSessionId` being `undefined`.

- [ ] **Step 3: Implement the state field** in `orchestrator.ts` (string or `null`).

- [ ] **Step 4: Wire the feed in `index.ts`.**
  - `setJobs` keeps the other orchestrator fields: `orchestrator: { ...appState.orchestrator, jobs }`. Before saving, it sets `dispatchEvents = appendEvents(dispatchEvents, jobLogEvents(appState.orchestrator.jobs, jobs, Date.now()))`.
  - In `handleWaiting`, after `findJob` and before `decideWaiting`: when `pending` is set and the `toolUseId` has not had an event yet (a `Set<string>` `announcedToolUses`), append `waitingEvent(job, pending, tail.questionOptions, Date.now())`.
  - Right after that: when `job.autonomy === 'autonomous' && dispatcherLive()`, add the `toolUseId` to `judgedToolUses`, `logJob(id, 'waiting for the dispatcher')` and return, so the judge does not run.

- [ ] **Step 5: Verify**

Run: `npx vitest run test/orchestrator.test.ts test/dispatcher.test.ts` and `npm run typecheck`
Expected: PASS, and typecheck exits with code 0.

- [ ] **Step 6: Stop.** Leave the changes uncommitted.

### Task 3: Bridge routes and `cockpit.js` commands

**Files:**
- Modify: `src/main/index.ts` (`bridgeRoutes` at ~2869)
- Modify: `C:/Users/ASSET-17300/.claude/skills/_shared/cockpit.js` (outside the repo)

**Interfaces:**
- Consumes: Task 1 (`eventsSince`, `refusedAnswer`, `refusedPrompt`), Task 2 (`dispatchEvents`), existing `answerInbox(id, toolUseId, key)`, `sendPrompt(id, text)`, `startJobs(requests)`, `setJobAutonomy(id, autonomy)`, `removeJob(id)`, `findJob(id)`, `cachedTranscript`, `readTailLines`, `parseTail`, `pendingRawInput`.
- Produces these routes. The body is JSON; each reply has `error: string | null` except `/jobs` and `/events`:
  - `/jobs` → `{ jobs: { id, kind, key, title, state, autonomy, log: string[] /* last 3 texts */, pending: { toolUseId, tool, text, options } | null }[] }`
  - `/events` `{ since: number }` → `eventsSince(dispatchEvents, since)`
  - `/answer` `{ job, toolUseId, key }` → finds the job's session and pending prompt, applies `refusedAnswer`, calls `answerInbox`, and logs `dispatcher: <key>` or `dispatcher refused: <reason>` on the job.
  - `/prompt` `{ job, text }` → applies `refusedPrompt(text, job.state)`, calls `sendPrompt`, and logs `dispatcher prompt sent` or the refusal.
  - `/start` `{ ticket?, review?, watch?, autonomy? }` → one `JobRequest` for `startJobs`. The title comes from the Jira list (`ticket`) or the MR list (`review`/`watch`) Cockpit already holds; an unknown key returns `{ error: 'unknown ticket or MR' }`.
  - `/autonomy` `{ job, level }` → `setJobAutonomy`. `/remove` `{ job }` → `removeJob`.
- `cockpit.js` commands, added to `USAGE`, each printing the route's JSON with `JSON.stringify(result, null, 2)`: `jobs`, `events --since N`, `answer --job ID --tool-use-id T --key K`, `prompt --job ID --text T`, `start --ticket KEY [--autonomy manual|autonomous] | --review IID | --watch IID`, `autonomy --job ID --level L`, `remove --job ID`. Also `watch`: it loops forever, calls `/events` every 5000 ms starting from `since` 0, and prints one line per event, `#<seq> <type> <key> <state> <text>` (with `options: 1=<label> 2=<label>` for `waiting`). After `isReset` it prints `#reset` and continues from the new `latest`. A failed call prints `#bridge-error <message>` and the loop continues.

- [ ] **Step 1: Add the routes** to `bridgeRoutes` with the shapes above.

- [ ] **Step 2: Add the commands** to `cockpit.js`.

- [ ] **Step 3: Verify the routes in the running app.** Rebuild and start Cockpit (`npm run dev`), then:

Run: `node C:/Users/ASSET-17300/.claude/skills/_shared/cockpit.js jobs`
Expected: JSON with a `jobs` array listing the current orchestrator jobs.

Run: `node C:/Users/ASSET-17300/.claude/skills/_shared/cockpit.js events --since 0`
Expected: `{ "events": [...], "latest": N, "isReset": false }`.

Run: `node C:/Users/ASSET-17300/.claude/skills/_shared/cockpit.js prompt --job ticket:XXX --text "zrób commit"` (any existing job id)
Expected: `error` with the refusal reason, and the same reason in that job's log in the panel.

- [ ] **Step 4: Stop.** Leave the changes uncommitted.

### Task 4: Start and open the dispatcher from the Orchestrator view

**Files:**
- Modify: `src/main/index.ts` (new `ipcMain.handle('dispatcher-open', …)` next to the `orchestrator-*` handlers at ~4149)
- Modify: `src/preload/index.ts`, `src/preload/index.d.ts` (`openDispatcher`)
- Modify: `src/renderer/src/dashboard/OrchestratorView.vue` (header button before "Start jobs…", ~767)

**Interfaces:**
- Consumes: Task 1 `dispatcherArgs`, `isDispatcherLive`; Task 2 `dispatcherSessionId`; existing `resolveClaudeExe`, `spawnBackground(exe, cwd, args, isOrchestrated)`, `parseBgId`, `openSession`/the tab-opening path used by Inbox rows.
- Produces: `openDispatcher: () => Promise<{ error: string | null }>` on the preload API.

- [ ] **Step 1: Check that the working folder is trusted for background sessions.**

Run: `cd ~/.claude && claude --bg --name trust-check --model haiku "Say ok and stop."`
Expected: a `backgrounded · <id>` line (then `claude stop <id>`). If it prints `Workspace not trusted`, ask the user to run `claude` in `~/.claude` once and accept, then retry.

- [ ] **Step 2: Implement `dispatcher-open`.** When `dispatcherSessionId` is set and live, it opens that session's tab. Otherwise it calls `spawnBackground(exe, join(homedir(), '.claude'), dispatcherArgs(), false)`. It stores the id resolved from `parseBgId` as `dispatcherSessionId` (persisted through `setJobs`'s state write, or a direct `saveState`), and opens the tab once the session appears in `lastSessions`.

- [ ] **Step 3: Add the button** "Dispatcher" (icon `message`, class `head-btn`) that calls `window.api.openDispatcher()` and shows a returned `error` like the other header buttons do.

- [ ] **Step 4: Verify.**

Run: `npm run typecheck`
Expected: exit code 0.

Manual: clicking "Dispatcher" twice starts one session named `dispatcher` (`claude agents` lists one) and the second click opens its tab.

- [ ] **Step 5: Stop.** Leave the changes uncommitted.

### Task 5: The `dispatcher` skill

**Files:**
- Create: `C:/Users/ASSET-17300/.claude/skills/dispatcher/SKILL.md`

**Interfaces:**
- Consumes: the `cockpit.js` commands from Task 3.

- [ ] **Step 1: Write the skill.** Frontmatter `name: dispatcher` and a `description` starting "Use when this session is the Cockpit dispatcher…". The body states goal 7 of the spec as rules, in full sentences, with the exact commands:
  - start: `node C:/Users/ASSET-17300/.claude/skills/_shared/cockpit.js jobs`, then Monitor on `node C:/Users/ASSET-17300/.claude/skills/_shared/cockpit.js watch` with `timeout_ms` 1800000, re-armed on every expiry;
  - `waiting` on an "Autonomous" job: answer with `cockpit.js answer` when the choice follows from the ticket and the user's rules (for example Subagent-Driven for the execution choice, approve a plan the session wrote for a Bug), otherwise ask the user;
  - `waiting` on any other job: one AskUserQuestion per job, the question naming the ticket and repeating the session's options, then `cockpit.js answer` with the picked key;
  - an answer or prompt refused by the bridge is told to the user and never rephrased to get around the rule;
  - `#reset`: run `cockpit.js jobs` again;
  - `#bridge-error` twice in a row: tell the user that Cockpit is not answering;
  - finished or failed jobs and new MR comments get one line each; routine log lines get nothing;
  - never commit, push, publish or post, and never ask a session to;
  - details of one job come from its `handoff.md`, never from transcripts;
  - "start SOFKRS-1234", "zrecenzuj MR 523" and "obserwuj MR 575" map to `cockpit.js start`.

- [ ] **Step 2: Verify that the skill loads.** Start the dispatcher (Task 4 button).
Expected: its first tool calls are `cockpit.js jobs` and a Monitor on `cockpit.js watch`.

- [ ] **Step 3: Stop.** Leave the file uncommitted.

### Task 6: End-to-end check

**Files:** none.

- [ ] **Step 1:** In Cockpit, start one ticket job set to "Autonomous" and one set to "I decide" ("Start jobs…"), and open the dispatcher.
- [ ] **Step 2:** When the "Autonomous" job reaches its execution choice, check that its log shows `waiting for the dispatcher` and then `dispatcher: 1`, and that no judge entry (`auto: …`) appears.
- [ ] **Step 3:** When the "I decide" job asks a question, check that the dispatcher asks you in its chat. Answer there. The job's log must show `dispatcher: <key>`.
- [ ] **Step 4:** On the next question, answer in the Inbox first, then let the dispatcher answer. The dispatcher must report the bridge's not-pending error, and nothing may be typed into the job.
- [ ] **Step 5:** Close the dispatcher session, and on the "Autonomous" job's next prompt check that the judge answers again (`auto: …`).
- [ ] **Step 6:** Restart Cockpit with the dispatcher running. Its Monitor must print `#reset`, and the dispatcher must run `cockpit.js jobs`.
- [ ] **Step 7: Stop.** Report the results to the user. Nothing is committed.
</content>
</invoke>
