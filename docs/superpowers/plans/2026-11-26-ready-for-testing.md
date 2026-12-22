# Ready for testing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A "Ready for testing" filter in the ticket list that shows whether each merged ticket's pipeline and deploys are green and hands ready tickets to QA (Internal testing, test cases as a Jira comment, Unassigned) with one confirmed click, per ticket or for all ready ones.

**Architecture:** A new main-process module `src/main/release.ts` holds pure parsers and rules (tested) plus thin GitLab and Jira fetchers. `src/main/index.ts` exposes two IPC handlers, `release-check` and `release-run`; `release-run` asks for confirmation and re-checks readiness before touching Jira. The renderer adds `ReleaseList.vue`, shown by a new checkbox in `TicketList.vue`, the same way `SessionWorkList` is shown by "With session".

**Tech Stack:** Electron, Vue 3 (`<script setup>`), TypeScript, vitest.

**Spec:** `docs/superpowers/specs/2026-11-26-ready-for-testing-design.md`

## Global Constraints

- Always named exports; no `export default`.
- Every arrow function is assigned to a named `const`.
- No comments in written code.
- Booleans and boolean-returning predicates get an `is` prefix (`has` only where `is` cannot read right).
- Smallest possible diff: do not reformat, rename or refactor untouched code; match surrounding style.
- Never commit, push or create MRs; leave changes in the working tree.
- Nothing is sent to Jira before the user confirms the dialog; `release-run` re-checks readiness and skips tickets that are not ready.
- No bridge route or `cockpit.js` command is added for this feature.
- Source status: `Waiting for internal release` (match `/waiting\s+for\s+internal\s+release/i`). Target status: `Internal testing` (match `/^internal\s+testing$/i` on the transition's `to`, then on its `name`; never `waiting for internal testing`).
- Test cases: `<Desktop>/Opis zadan/<month>/<KEY>/test-case.md`, newest by mtime across month folders.
- Unassign: `PUT <origin>/rest/api/2/issue/<KEY>/assignee` with body `{"name": null}`.
- Merge SHA: `merge_commit_sha`, else `squash_commit_sha`.

## Review Focus

- A ticket with two MRs, one merged and one open, must not be ready (test in Task 1).
- A post-merge pipeline that is `manual`, `running` or `failed`, or a deployment that is `created`, `blocked`, `running` or `failed`, must not be ready (test in Task 1).
- A retry after a failed step must not post the test cases twice and must not try the transition again for a ticket already in Internal testing (test in Task 2).
- A ticket without `test-case.md` that is still waiting for release must not be ready (test in Task 1).
- The transition finder must not pick "Waiting for internal testing" (test in Task 1).

---

### Task 1: Pure rules in `src/main/release.ts` and the types

**Files:**
- Create: `src/main/release.ts`
- Modify: `src/renderer/src/types.ts` (append the types below)
- Modify: `src/main/mractions.ts:455` (export `mentionsTicket`; only add `export`)
- Test: `test/release.test.ts`

**Interfaces:**
- Produces (types in `types.ts`):
  ```ts
  export interface ReleaseMr { iid: number; projectId: number; state: 'opened' | 'merged'; title: string; url: string; targetBranch: string; mergeSha: string | null; mergedAt: string | null }
  export interface ReleaseDeploy { environment: string; status: string }
  export interface ReleaseCheck { mr: ReleaseMr; pipeline: { id: number; status: string } | null; deploys: ReleaseDeploy[] }
  export type ReleaseStage = 'ready' | 'waiting' | 'unfinished'
  export interface ReleaseRow { key: string; summary: string; status: string; stage: ReleaseStage; blockers: string[]; checks: ReleaseCheck[]; hasTestCases: boolean }
  export interface ReleaseResult { key: string; error: string | null; done: string[] }
  ```
- Produces (in `release.ts`):
  - `parseReleaseMrs(json: unknown, ticket: string): ReleaseMr[]` — items with state `opened` or `merged` whose `title` passes `mentionsTicket`.
  - `parsePipeline(json: unknown): { id: number; status: string } | null` — first item of a pipelines list.
  - `parseDeploys(json: unknown, pipelineId: number): ReleaseDeploy[]` — deployments whose `deployable.pipeline.id === pipelineId`, mapped to `environment.name` and `status`.
  - `releaseBlockers(checks: ReleaseCheck[], hasTestCases: boolean): string[]`
  - `isWaitingForRelease(status: string): boolean`, `isInInternalTesting(status: string): boolean`
  - `releaseStage(status: string, blockers: string[]): ReleaseStage` — `unfinished` when in Internal testing, `ready` when waiting and no blockers, else `waiting`.
  - `internalTestingTransition(list: JiraTransition[]): JiraTransition | null`
  - `markdownToJira(md: string): string`
  - `findTestCases(root: string, key: string): string | null` — content of the newest `<root>/<month>/<key>/test-case.md`, or null.

- [ ] **Step 1: Write the failing tests** in `test/release.test.ts`:
  - `parseReleaseMrs` keeps an opened and a merged MR whose title has `SOFNJJ-2388`, drops a closed one and one titled `SOFNJJ-23881`; maps `merge_commit_sha: null, squash_commit_sha: 'abc'` to `mergeSha: 'abc'`, `target_branch` to `targetBranch`, `merged_at` to `mergedAt`, `web_url` to `url`.
  - `parseDeploys([{ status: 'success', environment: { name: 'tigo-dev' }, deployable: { pipeline: { id: 7 } } }, { status: 'success', environment: { name: 'x' }, deployable: { pipeline: { id: 8 } } }], 7)` equals `[{ environment: 'tigo-dev', status: 'success' }]`.
  - `parsePipeline([{ id: 5, status: 'success' }])` equals `{ id: 5, status: 'success' }`; `parsePipeline([])` is null.
  - `releaseBlockers`:
    - `[]` checks → `['no merge request']`;
    - opened MR `!12` → contains `'MR !12 still open'`;
    - merged MR with `pipeline: null` → contains `'MR !12: no pipeline on develop yet'` (uses `targetBranch`);
    - pipeline status `manual` / `running` / `failed` → contains `'MR !12: pipeline manual'` / `running` / `failed`;
    - a deploy `{ environment: 'salt-dev', status: 'blocked' }` → contains `'MR !12: deploy to salt-dev blocked'`;
    - all green with no deploys and `hasTestCases: false` → `['no test cases']`;
    - all green with `hasTestCases: true` → `[]`;
    - two checks, one merged and green and one opened → not empty.
  - `releaseStage('Internal testing', ['x'])` is `'unfinished'`; `releaseStage('Waiting for internal release', [])` is `'ready'`; with blockers it is `'waiting'`.
  - `internalTestingTransition` given `[{ id: '1', name: 'To WIT', to: 'Waiting for internal testing' }, { id: '2', name: 'Start testing', to: 'Internal testing' }]` returns id `'2'`; given only the first, returns null.
  - `markdownToJira`:
    - `'### TC1 — A'` → `'h3. TC1 — A'`;
    - `'- **Priorytet:** Critical'` → `'* *Priorytet:* Critical'`;
    - `'  1. Otwórz'` → `'## Otwórz'`; `'1. Otwórz'` → `'# Otwórz'`; `'  - x'` → `'** x'`;
    - `` 'use `x`' `` → `'use {{x}}'`;
    - `'[a](http://b)'` → `'[a|http://b]'`;
    - a fenced block `` '```\ncode\n```' `` → `'{code}\ncode\n{code}'`;
    - `'| a | b |\n|---|---|\n| 1 | 2 |'` → `'|| a || b ||\n| 1 | 2 |'`.
  - `findTestCases` on a temp dir with `11-2026/K-1/test-case.md` ("old") and `12-2026/K-1/test-case.md` ("new", newer mtime set with `utimesSync`) returns `'new'`; a missing key returns null.
- [ ] **Step 2:** Run `npx vitest run test/release.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement `release.ts` and the types. `mentionsTicket` is imported from `./mractions`. `findTestCases` uses `readdirSync`/`statSync`/`readFileSync` from `node:fs` and ignores unreadable folders.
- [ ] **Step 4:** Run `npx vitest run test/release.test.ts`. Expected: PASS.
- [ ] **Step 5:** Do not commit.

### Task 2: The release steps with retry rules

**Files:**
- Modify: `src/main/release.ts`
- Modify: `src/main/jira.ts` (add `unassignIssue`)
- Test: `test/release.test.ts`

**Interfaces:**
- Consumes: `markdownToJira`, `internalTestingTransition`, `isInInternalTesting`, `ReleaseResult` from Task 1.
- Produces:
  ```ts
  export interface ReleaseDeps {
    status: (key: string) => Promise<string | null>
    transitions: (key: string) => Promise<JiraTransition[] | null>
    transition: (key: string, id: string) => Promise<boolean>
    comments: (key: string) => Promise<string[] | null>
    comment: (key: string, body: string) => Promise<boolean>
    unassign: (key: string) => Promise<boolean>
    testCases: (key: string) => string | null
  }
  export const releaseTicket: (key: string, deps: ReleaseDeps) => Promise<ReleaseResult>
  export const isCommentPosted: (comments: string[], body: string) => boolean
  ```
  - `unassignIssue(browseBase: string, token: string, key: string): Promise<boolean>` in `jira.ts`, using the existing `jiraHeaders`.
- `releaseTicket` order:
  1. Read the status. When it is not Internal testing, find the transition and run it.
     - No transition: error `Cannot move <KEY> to Internal testing from <status>`.
     - Rejected: error `Jira did not accept moving <KEY> to Internal testing`.
     - Success: `done` gets `'Internal testing'`.
  2. Read the test cases.
     - None: error `No test-case.md for <KEY>`.
     - Convert them, then read the comments. When `isCommentPosted`, skip this step. Otherwise post the comment.
     - Rejected: error `Jira did not accept the test-case comment`.
     - Success: `done` gets `'test cases'`.
  3. Unassign.
     - Rejected: error `Jira did not accept removing the assignee`.
     - Success: `done` gets `'unassigned'`.
  - Stop at the first error. `done` keeps the steps that finished.
- `isCommentPosted` is true when a comment contains the first non-empty line of `body`.

- [ ] **Step 1: Write the failing tests** with fake `ReleaseDeps` that record calls:
  - A ticket in `Waiting for internal release` runs transition, comment, unassign in that order. The result is `{ error: null, done: ['Internal testing', 'test cases', 'unassigned'] }`.
  - A ticket already in `Internal testing` never calls `transition`.
  - When `comments` returns a comment that contains the converted first line, `comment` is not called.
  - A rejected comment stops before `unassign`. The result is `error: 'Jira did not accept the test-case comment'`, `done: ['Internal testing']`.
  - `testCases` returning null gives `error: 'No test-case.md for K-1'`.
- [ ] **Step 2:** Run `npx vitest run test/release.test.ts`. Expected: the new tests fail.
- [ ] **Step 3:** Implement `releaseTicket`, `isCommentPosted` and `unassignIssue`.
- [ ] **Step 4:** Run `npx vitest run test/release.test.ts test/jira.test.ts`. Expected: PASS.
- [ ] **Step 5:** Do not commit.

### Task 3: GitLab fetchers, IPC handlers and preload

**Files:**
- Modify: `src/main/release.ts` (fetchers and the check)
- Modify: `src/main/mractions.ts:142` (export `request`; only add `export`)
- Modify: `src/main/index.ts` (two `ipcMain.handle` next to `ticket-mr`)
- Modify: `src/preload/index.ts`, `src/preload/index.d.ts`

**Interfaces:**
- Consumes: Task 1 parsers, `releaseBlockers`, `releaseStage`, `findTestCases`; Task 2 `releaseTicket`, `unassignIssue`; `confirmMr`, `opisDir`, `refreshMyTasks`, `fetchTransitions`, `doTransition`, `postComment`, `fetchTicketDetail` and `fetchIssue` in `index.ts`/`jira.ts`.
- Produces:
  - `checkRelease(base: string, token: string, ticket: { key: string; summary: string; status: string }, root: string): Promise<ReleaseRow>`
    - MRs: `GET /merge_requests?scope=created_by_me&state=all&search=<KEY>&in=title&per_page=20`, then `parseReleaseMrs`.
    - For each merged MR with a `mergeSha`, the pipeline: `GET /projects/<projectId>/pipelines?sha=<sha>&ref=<targetBranch>&order_by=id&sort=desc&per_page=1`.
    - Deployments when a pipeline exists: `GET /projects/<projectId>/deployments?updated_after=<mergedAt>&order_by=updated_at&per_page=100`, then `parseDeploys`.
    - Runs every request through `request`.
  - IPC `release-check(tickets: { key: string; summary: string; status: string }[]): Promise<ReleaseRow[]>`. It returns `[]` without a GitLab token. Tickets are checked one after another.
  - IPC `release-run(keys: string[]): Promise<ReleaseResult[]>`:
    1. Without a Jira or GitLab token, return one result per key with error `Add a Jira and GitLab token in Settings first`.
    2. Re-check each key. Read its status with `fetchIssue` and run `checkRelease`.
    3. Keep the keys whose stage is `ready` or `unfinished`. When none is left, return the skip results.
    4. Call `confirmMr` with:
       - question `Hand <n> ticket(s) to QA?`;
       - button `Hand to QA`;
       - detail listing the keys, then the line `Moves each to Internal testing, posts test-case.md as a comment and removes you as assignee.`
    5. Cancelled: return `[]`.
    6. Run `releaseTicket` for each kept key in order. Then `void refreshMyTasks()`.
    7. Return the results. A skipped key gets error `Not ready: <first blocker>`.
  - Preload:
    - `checkRelease: (tickets: { key: string; summary: string; status: string }[]): Promise<ReleaseRow[]>`
    - `runRelease: (keys: string[]): Promise<ReleaseResult[]>`
    - Both are declared in `index.d.ts`, matching how `getTicketMr` is declared.
  - `ReleaseDeps` wiring in `index.ts`:
    - `status` uses `fetchIssue(...).status`;
    - `comments` uses `fetchTicketDetail(...).comments.map(body)`;
    - `testCases` uses `findTestCases(opisDir(), key)`.

- [ ] **Step 1:** Implement the fetchers, `checkRelease`, the handlers and the preload entries.
- [ ] **Step 2:** Run `npm run typecheck`. Expected: no errors.
- [ ] **Step 3:** Run `npx vitest run`. Expected: everything passes.
- [ ] **Step 4:** Do not commit.

### Task 4: `ReleaseList.vue` and the filter in `TicketList.vue`

**Files:**
- Create: `src/renderer/src/dashboard/ReleaseList.vue`
- Modify: `src/renderer/src/dashboard/TicketList.vue` (checkbox and the `v-if` branch next to `SessionWorkList`)
- Modify: `src/renderer/src/dashboard/release.ts` (create; pure helper) and `test/releaselist.test.ts`

**Interfaces:**
- Consumes: `window.api.checkRelease`, `window.api.runRelease`, `ReleaseRow`, `ReleaseResult`, `TaskRow`.
- Produces:
  - `releaseCandidates(rows: TaskRow[]): { key: string; summary: string; status: string }[]` in `src/renderer/src/dashboard/release.ts`. It keeps Jira rows whose status is waiting for internal release or exactly internal testing, using the same regexes as the Global Constraints.
  - `ReleaseList.vue` props: `{ rows: TaskRow[] }`. Emits `select: [key: string]`.

**UI behaviour:**
- The checkbox label is `Ready for testing`. Its title is `Merged tickets waiting for internal release: pipeline, deploys and test cases`. It is saved with `readFlag`/`writeSize` under `dash.readyForTesting`.
- Checking it hides the lanes and shows `ReleaseList`, like `isWithSession` does.
- On mount, and on a refresh button (icon `refresh`, title `Check pipelines and deploys again`), the list calls `checkRelease(releaseCandidates(rows))` and shows `Checking…` while it waits.
- Each row shows:
  - the key, which emits `select`;
  - the summary;
  - a stage chip: `Ready` (green), `Release unfinished` (yellow) or `Waiting` (grey);
  - for each check, `!iid` linking to the MR url, the pipeline status and every deploy as `<environment> <status>`;
  - the blockers as dim lines;
  - a `Release` button on `ready` rows and a `Finish release` button on `unfinished` rows.
- A header button `Release all ready (<n>)` is disabled when n is 0. It calls `runRelease` with the keys of all `ready` rows. A row button calls it with its own key.
- After `runRelease`, the list shows each result:
  - success: `<KEY>: done (<done joined by ', '>)`;
  - failure: `<KEY>: <error>`.
  Then it checks again.
- Empty state: `No tickets waiting for internal release`.

- [ ] **Step 1: Write the failing test** `test/releaselist.test.ts`. `releaseCandidates` keeps `Waiting for internal release` and `Internal testing`. It drops `Waiting for internal testing`, `Code review` and rows with `isFromJira: false`.
- [ ] **Step 2:** Run `npx vitest run test/releaselist.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement the helper, `ReleaseList.vue` and the `TicketList.vue` change, following `SessionWorkList.vue`'s style.
- [ ] **Step 4:** Run `npx vitest run` and `npm run typecheck`. Expected: all pass.
- [ ] **Step 5 (manual, for the user):** In Cockpit, check `Ready for testing`.
  - SOFNJJ-2388 (merged !458, pipeline #578102, deploys `tigo-dev` and `salt-dev`) shows `Ready` when its Jira status is Waiting for internal release.
  - A ticket without `test-case.md` shows `no test cases`.
  - Do not click Release unless you want the ticket handed to QA.
- [ ] **Step 6:** Do not commit.
