# Dashboard Part 2 (MRs to review) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an "MRs to review" page to the dashboard. It lists the user's GitLab to-do merge requests, filtered to chosen projects. A changed MR goes back to the top. An MR view has the review session's terminal and review quick actions.

**Architecture:**
- A new `src/main/gitlab.ts` has pure parsers plus `fetch` calls with the user's token (read-only endpoints).
- Main refreshes the list every 120 s and pushes it to the dashboard.
- Review state is stored locally: the MR head sha at the time a review session started.
- The renderer reuses `ClaudeTerminal` and `QuickActions` from Part 1. New `MrList` and `MrView` components follow the ticket list and ticket view.

**Tech Stack:** as Part 1. GitLab REST v4 with the `PRIVATE-TOKEN` header.

**Spec:** `docs/superpowers/specs/2026-11-06-dashboard-design.md` (Part 2).

## Global Constraints

- Everything from the Part 1 plan's Global Constraints applies: code rules, no commits, `npx vitest run`, `npm run typecheck`, build and install flow.
- GitLab calls from the app are **GET only**:
  - `/api/v4/todos?type=MergeRequest&state=pending&per_page=100`
  - `/api/v4/projects/:id/merge_requests/:iid/diffs?per_page=100`

  Draft notes are added only by the Claude session through the user's `gitlab.js`, after the user confirms in the session.
- Settings defaults:
  - `gitlabBase` = `https://drm-gitlab.redlabs.pl`
  - `gitlabToken` = `''`
  - `mrProjects` = `'tigo-fo-web, tigo-fo-smarttv'`. This is a comma list matched against the last segment of the project path, case-insensitive.
- Review start prompt (default, not configurable in this part): `/review-mr {url}`.
- The review session starts in the background, in the local repo root of the MR's project, named `MR!{iid}`.

## Review Focus

1. **The token is missing or GitLab is unreachable.** The page shows a hint and keeps the last list; it never throws. Pinned in Task 1 (`parseTodos` on garbage input) and Task 3 (error state).
2. **One MR appears in several to-dos** (mentioned and review requested). It must show once. Pinned in Task 1 (dedupe by `mrKey`).
3. **The project has no local repo among the known roots.** "Review" shows "No local repo for <project>" instead of starting anywhere. Pinned in Task 3 (`repoForProject` returns null).
4. **The MR head changed after the review.** The row shows "new changes", sorts to the top, and stays that way until a new review starts. Pinned in Task 1 (`reviewState` and `sortMrs`).
5. **An empty project filter** shows everything rather than nothing. Pinned in Task 1 (`isInProjects`).

---

### Task 1: GitLab parsing and ordering (pure)

**Files:**
- Create: `src/main/gitlab.ts`, `test/gitlab.test.ts`
- Modify: `src/renderer/src/types.ts` (types below)

**Interfaces:**
- Produces in `types.ts`:
  - `export interface MrItem { key: string; projectId: number; projectPath: string; projectName: string; iid: number; title: string; author: string; sourceBranch: string; targetBranch: string; sha: string; url: string; description: string; updatedAt: string; ticket: string | null }`
  - `export type MrReviewState = 'new-changes' | 'not-reviewed' | 'reviewed'`
  - `export interface MrRow extends MrItem { review: MrReviewState; sessionId: string | null }`
  - `export interface MrFile { path: string; added: number; removed: number }`
  - `export interface MyMrs { items: MrRow[]; error: 'no-token' | 'failed' | null }`
- Produces in `gitlab.ts`:
  - `mrKey(projectId: number, iid: number): string` returns `` `${projectId}!${iid}` ``.
  - `parseTodos(json: unknown): MrItem[]`.
    - Keeps to-dos whose `target_type` is `'MergeRequest'`.
    - `projectPath` comes from `project.path_with_namespace` and `projectName` from `project.name`.
    - `ticket` = `branchTicket(sourceBranch) ?? findTicket(title, [])`, using the existing helpers in `ticket.ts`. If `findTicket` needs prefixes, use `branchTicket` only and the regex `/[A-Z][A-Z0-9]+-\d+/` on the title.
    - Dedupes by `key`, keeping the first.
    - Garbage input returns `[]`.
  - `isInProjects(projectPath: string, csv: string): boolean`. True when the csv is blank, otherwise when the last path segment equals one of the entries (trimmed, case-insensitive).
  - `reviewState(sha: string, reviewedSha: string | undefined): MrReviewState`
  - `sortMrs(rows: MrRow[]): MrRow[]`. Order: `new-changes`, then `not-reviewed`, then `reviewed`; within each, `updatedAt` descending.
  - `parseDiffStats(json: unknown): MrFile[]`. For each entry, `path` = `new_path`; `added` and `removed` count the diff lines starting with `+` and `-`, excluding `+++` and `---`.

- [ ] **Step 1: Write failing tests**
  - `parseTodos` on a fixture with one MR to-do, one Issue to-do and a duplicate MR to-do returns 1 item with every field mapped, including the ticket `SOFRMPT-1` from branch `fix/SOFRMPT-1-x`.
  - `parseTodos(null)` returns `[]`.
  - `isInProjects('telco/tigo-fo-web', 'tigo-fo-web, x')` is true; `('telco/other', 'tigo-fo-web')` is false; `('a/b', ' ')` is true.
  - `reviewState`: `('a', undefined)` gives not-reviewed, `('a', 'a')` gives reviewed, `('b', 'a')` gives new-changes.
  - `sortMrs` orders by state, then by time.
  - `parseDiffStats` on `[{ new_path: 'a.ts', diff: '@@\n+x\n+y\n-z\n' }]` gives `[{ path: 'a.ts', added: 2, removed: 1 }]`.
- [ ] **Step 2: Run** `npx vitest run test/gitlab.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command. Expected: PASS.

### Task 2: Settings and state

**Files:**
- Modify: `src/main/store.ts`, `test/store.test.ts`

**Interfaces:**
- Produces:
  - `Settings.gitlabBase: string`, `Settings.gitlabToken: string`, `Settings.mrProjects: string`, with the defaults from Global Constraints.
  - `State.reviewedMrs: Record<string, string>` (mrKey → sha), default `{}`.
  - `State.mrSessions: Record<string, string>` (mrKey → session id), default `{}`.
  - Entries whose values are not strings are dropped on load.

- [ ] **Step 1: Write failing tests:** the defaults when missing, the round trip, and non-string values dropped.
- [ ] **Step 2: Run** `npx vitest run test/store.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Also extend the existing round-trip literal and `base` in the test.
- [ ] **Step 4: Run** the same command. Expected: PASS.

### Task 3: Main process — fetch, refresh, review start, IPC

**Files:**
- Modify: `src/main/gitlab.ts` (fetch functions), `src/main/tasks.ts`, `src/main/index.ts`, `src/preload/index.ts`, `src/preload/index.d.ts`
- Test: `test/tasks.test.ts`

**Interfaces:**
- Consumes: Task 1 and Task 2; `repoRoots`, `resolveClaudeExe`, `spawnBackground`, `parseBgId`, `sessionFiles`, `sendAll`, `attachInVsCode` (existing).
- Produces:
  - `fetchTodos(base: string, token: string): Promise<MrItem[] | null>` in `gitlab.ts`
  - `fetchDiffStats(base: string, token: string, projectId: number, iid: number): Promise<MrFile[] | null>` in `gitlab.ts`
  - `repoForProject(projectPath: string, roots: { path: string; name: string }[]): string | null` in `tasks.ts`. It matches the last segment of the path against `name`, case-insensitive.
  - **Main state:** `myMrs: MyMrs`.
  - **`refreshMyMrs()`** runs at startup and every 120 s, and again when the GitLab settings change.
    - Error mapping: no token gives `'no-token'`; `null` from the fetch gives `'failed'` and keeps the previous items.
    - Rows: filtered by `isInProjects`, `review` from `reviewedMrs`, `sessionId` from `mrSessions`, then sorted with `sortMrs`.
    - Pushes `my-mrs` via `sendAll`. The dashboard's `did-finish-load` also sends it.
  - **IPC:**

    | Channel | Kind | Behaviour |
    |---|---|---|
    | `get-my-mrs` | sync | Returns `MyMrs`. |
    | `mr-files(key)` | invoke | Returns `fetchDiffStats` for that MR, or `null`. |
    | `start-review(key)` | invoke | See below. |
    | `set-mr-projects-all(isAll)` | send | Toggles a non-persisted `isAllProjects` flag and re-sends the rows. |

  - **`start-review(key)`:**
    1. Finds the row, then the repo with `repoForProject(row.projectPath, repoRoots(lastSessions))`. Returns `{ error: 'No local repo for <projectName>' }` if there is none.
    2. Spawns `claude --bg --name MR!<iid> "/review-mr <url>"` in that repo with `spawnBackground`.
    3. Gets the short id with `parseBgId` and the full id from `sessionFiles()`.
    4. Stores `mrSessions[key] = id` and `reviewedMrs[key] = row.sha`, saves state and refreshes the rows.
    5. Returns `{ error: null, sessionId: id }`. A start that is already running for the same key returns `{ error: 'review is already starting' }`.
  - **Preload:** `getMyMrs`, `onMyMrs`, `getMrFiles`, `startReview` and `setAllProjects`. Settings get/set gain `gitlabBase`, `gitlabToken` and `mrProjects`.

- [ ] **Step 1: Write failing tests.** `repoForProject('telco/tigo-fo-web', [{ path: 'C:/P/tigo-fo-web', name: 'tigo-fo-web' }])` returns `'C:/P/tigo-fo-web'`; an unknown project returns `null`.
- [ ] **Step 2: Run** `npx vitest run test/tasks.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `repoForProject`, then the fetch functions, `refreshMyMrs`, the IPC and the preload.
- [ ] **Step 4: Run** `npx vitest run && npm run typecheck`. Expected: PASS, no errors.

### Task 4: Renderer — MR page

**Files:**
- Create: `src/renderer/src/dashboard/mrs.ts`, `src/renderer/src/dashboard/MrList.vue`, `src/renderer/src/dashboard/MrView.vue`, `test/mrs.test.ts`
- Modify: `DashboardApp.vue`, `Sidebar.vue` ("MRs to review" enabled, with a count), `QuickActions.vue` (new optional prop `extra: { label: string; prompt: string }[]`, rendered before the settings actions), `SettingsPanel.vue` (a GitLab section with base, token and projects)

**Interfaces:**
- Produces in `mrs.ts`:
  - `filterMrs(rows: MrRow[], f: { query: string; project: string; author: string; isUnreviewedOnly: boolean; starred: string[]; isStarredOnly: boolean }): MrRow[]`. The query matches title, iid, branch and ticket, case-insensitive. An empty `project` or `author` matches all.
  - `reviewLabel(state: MrReviewState): { label: string; color: string }`: `new-changes` → `{ 'new changes since your review', '#f0883e' }`, `not-reviewed` → `{ 'not reviewed', '#9a9a9a' }`, `reviewed` → `{ 'reviewed', '#2ea043' }`.
- UI:
  - **`MrList`** (300 px):
    - search;
    - selects for project and author, built from the rows;
    - a "Not reviewed by me" checkbox and a "Show all projects" toggle (calls `setAllProjects`);
    - one row per MR: project name, `!iid`, the review chip, a star, the title clamped to 2 lines, then author, branch, ticket and `ago(updatedAt)`.
  - **`MrView`:**
    - **Left (260 px):**
      - the title linking to `url` (opens externally), author, `source → target`;
      - the description (`pre-wrap`, or "No description");
      - "Changed files" from `getMrFiles`, each as path with `+a −r`, or "Loading…" / "Could not load files".
    - **Middle:** a status bar like `TicketView`, plus `ClaudeTerminal` for `row.sessionId` when that session exists in `sessions`. Otherwise "No review session yet. Click Review."
    - **Right:** `QuickActions` with `extra = [{ label: 'Save findings as draft notes', prompt: 'Zapisz potwierdzone uwagi z review jako draft notes w tym MR (gitlab.js mr draft-note). Najpierw pokaż mi listę do potwierdzenia.' }]`, plus a "Review" button above it that calls `startReview`. Its label is "Review again" when `review !== 'not-reviewed'`; it shows a spinner and errors.
  - **Starred:** MR keys are stored in the same `starred` list. The Starred page shows starred tickets and starred MRs, each in its own section.

- [ ] **Step 1: Write failing tests** for `filterMrs` (each filter alone, plus the starred filter) and `reviewLabel`.
- [ ] **Step 2: Run** `npx vitest run test/mrs.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `mrs.ts` and the components.
- [ ] **Step 4: Run** `npx vitest run && npm run typecheck`. Expected: PASS, no errors.

### Task 5: Build, install, verify by hand

- [ ] **Step 1: Build and install.** Run `npm run build:win`, then install and launch as in Part 1.
- [ ] **Step 2: Walk through the checklist (user).**
  1. After the GitLab token is set in Settings, "MRs to review" lists the to-do MRs of `tigo-fo-web` and `tigo-fo-smarttv` only.
  2. "Show all projects" shows the rest.
  3. The filters and search work.
  4. "Review" starts a background session that runs `/review-mr` and shows up in the terminal.
  5. After the author pushes, the MR shows "new changes since your review" at the top.
  6. "Save findings as draft notes" asks for confirmation inside the session.
