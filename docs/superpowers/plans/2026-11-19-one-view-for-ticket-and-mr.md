# One view for a ticket and its MR — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Side-by-side diff with readable colours, one Claude tab per ticket after Clear + handoff, the user's own MR inside the ticket view, and a "Review in parts" skill walked through in Changes.

**Architecture:** Renderer work sits in `CodeView.vue` (diff layout, pushed-MR source, parts panel), `TicketView.vue` (MR tab, session tabs) and a new `MrOverview.vue` plus `mrstate.ts` composable extracted from `MrView.vue`. Routing changes in `DashboardApp.vue` only. Main gets a forced-ref flag on `ide-ref-changes`, a persisted explain name, and a `reviewdoc.ts` twin of `explaindoc.ts`. Pure logic goes into small `.ts` files with vitest tests in `test/`.

**Tech Stack:** Electron, Vue 3 `<script setup>`, CodeMirror 6 (`@codemirror/merge` `MergeView` and `unifiedMergeView`), vitest.

**Spec:** `docs/superpowers/specs/2026-11-19-one-view-for-ticket-and-mr-design.md`

## Global Constraints

- Order of parts: 3 (diff), 2 (sessions), 1 (one view), 4 (review skill).
- Named exports only, named arrow functions only, no comments in new code, booleans prefixed `is`, smallest diff.
- Do **not** run `git commit` or `git push`. Every task ends with the changes left in the working tree.
- Anything that writes to GitLab goes through the existing `window.api.mrReview` path (its native confirm stays). Review remarks are only ever `draft-add`.
- Checks after each task: `npx vitest run`, `npx vue-tsc --noEmit -p tsconfig.web.json`, `npx tsc --noEmit -p tsconfig.node.json` (old TS6307 errors are ignored).
- Build and install after each part with the PowerShell one-liner in `docs/superpowers/handoff.md` (unique log name, never two builds at once).
- Visual checks run in a subagent, never as screenshots in the main session.

## Review Focus

1. **A new file (added) or deleted file in Split.** One side is empty. Expect an empty pane on that side, not a crash or a missing editor. (Task 2 test.)
2. **Clear + handoff twice in a row (a → b → c).** Expect only `c` as a tab, and an explicitly opened `a` from "Older sessions…" still opens. (Task 3 test.)
3. **Own MR whose ticket is not in "My tickets", or an MR with `ticket: null`.** Expect the MR page as today. (Task 5 test.)
4. **Parts JSON pointing at a file or lines no longer in the diff.** Expect the part to show "stale" and the parts list to offer a re-run, not a jump to line 1. (Task 9 test.)
5. **Restart with unsent remarks.** Expect remarks and reviewed marks to come back for the same branch or MR. (Task 9 test.)

---

## Part 3 — Side-by-side diff and readable colours

### Task 1: Muted diff colours

**Files:**
- Modify: `src/renderer/src/dashboard/CodeView.vue:75-84` (the `surface` theme diff rules)

**Interfaces:** none.

- [ ] **Step 1: Change the theme values**
  - `.cm-changedLine`: `rgba(46, 160, 67, 0.15)`.
  - `.cm-changedText`: `rgba(46, 160, 67, 0.4)`, no `boxShadow`, keep `borderRadius: '2px'`.
  - `.cm-deletedChunk`: `rgba(248, 81, 73, 0.15)`.
  - `.cm-deletedChunk .cm-deletedText, .cm-deletedChunk del`: `rgba(248, 81, 73, 0.4)`, no `boxShadow`.
  - Keep the gutter `+`/`−` signs and solid gutter bars as they are.
  - Add the same tint for Split's classes once Task 2 lands: `.cm-merge-b .cm-changedLine` uses the added tint and `.cm-merge-a .cm-changedLine` the removed tint, with the matching `.cm-changedText` rules.
- [ ] **Step 2: Run checks** — `npx vue-tsc --noEmit -p tsconfig.web.json` passes.
- [ ] **Step 3: Leave uncommitted.**

### Task 2: Split / Unified toggle with `MergeView`

**Files:**
- Create: `src/renderer/src/dashboard/difflayout.ts`
- Modify: `src/renderer/src/dashboard/CodeView.vue` (`diffExtension` :707, `open` :739-784, `setDiffMode` :786, toolbar next to the "Diff:" `MenuButton`)
- Test: `test/difflayout.test.ts`

**Interfaces:**
- Produces: `export type DiffLayout = 'split' | 'unified'`; `export const readDiffLayout = (): DiffLayout` (reads flag `dash.diffUnified`, default `'split'`); `export const sidesFor = (layout: DiffLayout, isDiff: boolean, base: string, text: string): { left: string | null; right: string }` (left is `null` when unified or diff off).
- Consumes: `readFlag`, `writeSize` from `./dashboard`.

- [ ] **Step 1: Write the failing test** `test/difflayout.test.ts`
  - `sidesFor('split', true, 'old', 'new')` → `{ left: 'old', right: 'new' }`.
  - `sidesFor('split', true, '', 'new')` (added file) → `{ left: '', right: 'new' }`.
  - `sidesFor('split', false, 'old', 'new')` → `{ left: null, right: 'new' }`.
  - `sidesFor('unified', true, 'old', 'new')` → `{ left: null, right: 'new' }`.
- [ ] **Step 2: Run** `npx vitest run test/difflayout.test.ts` — FAIL, module not found.
- [ ] **Step 3: Implement `difflayout.ts`.**
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Wire Split into `CodeView.vue`.**
  - Add `const layout = ref<DiffLayout>(readDiffLayout())` and a two-button segmented control "Split | Unified" beside the Diff menu. Clicking it saves with `writeSize('dash.diffUnified', next === 'unified')` and re-runs `open(openPath)`.
  - In `open`, build the same extension list as today (call it `paneExtensions`). When `sidesFor(...).left !== null`, create `new MergeView({ a: { doc: left, extensions: [basicSetup, darkPlus, surface, EditorState.readOnly.of(true), EditorView.editable.of(false), languageSlotA.of(lang)] }, b: { doc: text, extensions: paneExtensions without diffSlot }, parent: host, collapseUnchanged: { margin: 4, minSize: 8 }, gutter: true })`. Then set `editor.value = merge.b`. Otherwise keep today's single `EditorView` with `diffSlot.of(diffExtension())`.
  - Keep a `shallowRef<MergeView | null>` and call `destroy()` on it before every new open, on a layout switch and in `onBeforeUnmount`. Because `MergeView` cannot `setState`, every open in Split recreates it.
  - `setDiffMode` in Split re-runs `open(openPath)` instead of `diffSlot.reconfigure`.
  - The ⓘ explanations, comments, Ctrl+click, hover peek, search and Mod-s keep living in `paneExtensions`, so they stay in the right pane. MR comments have no side today and stay on the right.
- [ ] **Step 6: Run all checks** (vitest, vue-tsc). Build and install.
- [ ] **Step 7: Visual check in a subagent (`browser-recorder` or general-purpose with the running app).** Open a ticket with changes and confirm:
  - Split shows old on the left and new on the right, scrolling together;
  - an added file shows an empty left pane;
  - Unified still works;
  - ⓘ markers and save work in Split;
  - the green tint leaves the code readable.
- [ ] **Step 8: Leave uncommitted.**

## Part 2 — One session per ticket, explain keeps its name

### Task 3: Hide superseded sessions from the ticket's tabs

**Files:**
- Modify: `src/renderer/src/dashboard/follow.ts`
- Modify: `src/renderer/src/dashboard/TicketView.vue:104-108` (`tabSessions`), `:81-84` (`defaultSession`)
- Test: `test/follow.test.ts`

**Interfaces:**
- Produces: `export const isSuperseded = (sessions: Session[], s: Session): boolean`, true when `s.continuedAs` names a session in the list. `export const visibleTabs = (sessions: Session[], openedIds: string[]): Session[]` returns the sessions that are live or opened, minus superseded ones unless their id is in `openedIds`.

- [ ] **Step 1: Write the failing tests** in `test/follow.test.ts`
  - The chain `a→b`, `b→c` with all live: `visibleTabs(..., [])` → `[c]`.
  - With `openedIds: ['a']`: `[a, c]`, because the user opened it from "Older sessions…".
  - `isSuperseded` is false for `d` with `continuedAs: 'elsewhere'` when `elsewhere` is not in the list.
- [ ] **Step 2: Run** `npx vitest run test/follow.test.ts` — FAIL.
- [ ] **Step 3: Implement both functions.** In `TicketView.vue`, `tabSessions` uses `visibleTabs(props.row.sessions, openedIds.value)` with the existing fallback, and `defaultSession` skips superseded sessions.
- [ ] **Step 4: Run** — PASS. Then vue-tsc.
- [ ] **Step 5: Leave uncommitted.**

### Task 4: Explain sessions keep the `<KEY> explain` name

**Files:**
- Modify: `src/main/index.ts:1525-1527` (`startExplain`, after `applyTicketOverride`)
- Modify: `src/main/explaindoc.ts` (add the name helper)
- Test: `test/explaindoc.test.ts`

**Interfaces:**
- Produces: `export const explainName = (key: string): string` → `` `${key} explain` ``, used by `explainArgs` and by `startExplain`.
- Consumes: `applyName(state, id, name)` from `src/main/store.ts:296`.

- [ ] **Step 1: Reproduce first** (systematic-debugging). Start Explain on a ticket, let it finish, restart the app, and restart the session from the ticket. Record what name the session shows and where it came from (`appState.names`, `bgAgents`, transcript `custom-title`). If the cause turns out to be different from "the name only lives in `bgAgents` while the bg agent runs", stop and report before going on.
- [ ] **Step 2: Write the failing test.** `explainName('SOFRMPT-1')` returns `'SOFRMPT-1 explain'`, and `explainArgs('SOFRMPT-1', null)[2]` equals `explainName('SOFRMPT-1')`.
- [ ] **Step 3: Run** — FAIL.
- [ ] **Step 4: Implement.** `explainArgs` uses `explainName`. `startExplain` stores the name with `appState = applyName(appState, id, explainName(key))` before `saveState`. Because `appState.names` wins in the name order (`main/index.ts:321`) and is carried by `carryOver`, the name survives restarts and resumes.
- [ ] **Step 5: Run** vitest and `npx tsc --noEmit -p tsconfig.node.json`. Build, install, repeat the Step 1 reproduction, and confirm the tab says "Explain".
- [ ] **Step 6: Leave uncommitted.**

## Part 1 — One view for a ticket and its own MR

### Task 5: Route own-MR jumps to the ticket view

**Files:**
- Create: `src/renderer/src/dashboard/mrroute.ts`
- Modify: `src/renderer/src/dashboard/DashboardApp.vue:63-71` (`openMr`, `openTicket`) and the `TicketView` binding (:352-361)
- Modify: `src/renderer/src/dashboard/TicketView.vue` (new prop)
- Test: `test/mrroute.test.ts`

**Interfaces:**
- Produces:
  - `export type TicketTab = 'work' | 'mr' | 'server' | 'ticket'`.
  - `export interface TabRequest { tab: TicketTab; sessionId: string | null; at: number }`.
  - `export const routeMr = (mr: MrRow | null, myName: string | null, ticketKeys: string[]): { page: 'tickets'; key: string } | { page: 'mrs' }`. It returns `tickets` only when `mr.author === myName`, `mr.ticket` is set and that key is in `ticketKeys`.
  - TicketView prop `tabRequest?: TabRequest | null`.
- Consumes: `myMrs.value.myName`, `rows.value.map((r) => r.key)`.

- [ ] **Step 1: Write the failing tests** `test/mrroute.test.ts`
  - Own MR with ticket in list → `{ page: 'tickets', key }`.
  - Own MR with `ticket: null` → `{ page: 'mrs' }`.
  - Own MR with ticket not in list → `{ page: 'mrs' }`.
  - Someone else's MR → `{ page: 'mrs' }`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement `routeMr`.**
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Wire it into `DashboardApp.vue`.**
  - `openMr(key, sessionId = null)` looks up the row and calls `routeMr`. On `tickets`, it calls `openTicket(ticket)` and sets `tabRequest = { tab: sessionId ? 'work' : 'mr', sessionId, at: Date.now() }`. On `mrs`, it behaves as today.
  - `openInboxRow` and the Today `session` branch pass `row.sessionId`, so the session's tab is picked. Every other caller (header chip, TicketList icon, Today `mr`) already goes through `openMr`.
  - `TicketView` watches `tabRequest` and sets `tab` and, when given, `pickedId`.
  - Selecting an in-scope own MR in the MR list (wherever `selectedMrKey` is set directly from the list's `select` event) also goes through `openMr`, so it lands on the ticket.
- [ ] **Step 6: Run** vitest and vue-tsc.
- [ ] **Step 7: Leave uncommitted.**

### Task 6: Extract `mrstate.ts` and `MrOverview.vue` from `MrView.vue`

**Files:**
- Create: `src/renderer/src/dashboard/mrstate.ts`
- Create: `src/renderer/src/dashboard/MrOverview.vue`
- Modify: `src/renderer/src/dashboard/MrView.vue` (script lines ~129-570, template header :600-681, overview :702-935)

**Interfaces:**
- Produces: `export const useMrState = (row: Ref<MrRow>, myName: Ref<string | null | undefined>)`. It returns the refs and functions both views need:
  - `status`, `drafts`, `sortedDrafts`, `threads`, `openThreads`;
  - `codeComments: ComputedRef<CodeComment[]>`, `commentable`, `checkCommentable(path, folder, isReadOnly)`, `recheckCommentable()`;
  - `runReview(action: MrReviewAction): Promise<boolean>`, `refreshStatus()`;
  - `versionPopup`, `openVersion(href, path, line)`, `isMine`.

  It also owns the 10 s status timer (`scheduleStatus`), started on use and stopped on unmount.
- Produces: `MrOverview.vue` with props `{ row: MrRow; state: ReturnType<typeof useMrState>; codeCwd: string | null }` and emits `{ 'open-line': [path: string, line: number]; 'address-comments': [] }`. It holds:
  - the MrView header controls: title edit, Draft toggle, "Address comments" (emits), refresh, the "Open in" menu;
  - the Overview body: description view and edit, pipeline, approvals, merge and rebase hints, discussions with reply, resolve and edit, and the general comment box;
  - the version popup.
- Not moved: tab bar, pane layout and splitters, terminal, session picking, QuickActions, ServerPanel, the Overview Claude pane. They stay in MrView.

- [ ] **Step 1: Move code.** Move the script and template blocks with their scoped CSS. `onThreadClick` and `openDraft` emit `open-line` instead of calling `codeView` directly. MrView handles `open-line` by switching `tab` to `changes` and calling `codeView.goToFileLine`.
- [ ] **Step 2: Run** vitest and vue-tsc. Both must pass with no new errors.
- [ ] **Step 3: Build and install, then check in a subagent.** On another person's MR and on an own MR (via the MR list if Task 5 routes it away, use one without a ticket), confirm that the Overview behaves as before:
  - description edit;
  - reply, resolve, draft add and edit;
  - a thread click jumps to the line in Changes;
  - pipeline and approvals show;
  - the pending drafts bar and "Submit review" work.
- [ ] **Step 4: Leave uncommitted.**

### Task 7: MR tab, pushed-MR diff source and MR session tabs in the ticket view

**Files:**
- Modify: `src/main/index.ts:1464-1469` (`ideRefChanges`) and `:3050` (IPC)
- Modify: `src/preload/index.ts:277-278`, `src/preload/index.d.ts:177`
- Modify: `src/renderer/src/dashboard/CodeView.vue` (props, `refresh`, `open`, `diffItems`, `diffLabel`)
- Modify: `src/renderer/src/dashboard/TicketView.vue` (tabs :378-381, panes, Claude tab strip, `sessionLabel`)
- Create: `src/renderer/src/dashboard/tabs.ts`
- Test: `test/tabs.test.ts`

**Interfaces:**
- `listRefChanges(cwd, source, target, isPushedOnly = false)`. When `isPushedOnly` is set, `ideRefChanges` skips the "branch is checked out locally" shortcuts (lines 1466 and 1469) and always diffs `origin/<source>`, with `isReadOnly: true`.
- CodeView new prop `pushedMr?: { iid: number; source: string; target: string } | null`. When set, `diffItems` gains "MR !{iid} (pushed)" (hint: "What GitLab shows, read-only, with MR comments"). Choosing it sets `isPushed = true`, re-runs `refresh` with `listRefChanges(..., true)` and opens files with `readRefFile`, read-only. `comments`, `commentable` and `review` are only applied while `isPushed` is set, or always when `branchRef` is set (MrView, unchanged). `diffLabel` shows `MR !{iid}`. Exposes `showPushed(): Promise<void>` next to `goToFileLine`.
- Produces in `tabs.ts`: `export const sessionRole = (s: Session, key: string, mrSessionId: string | null): 'explain' | 'mr' | 'main'` and `export const roleLabel = (role, s, key): string`, which gives "Explain", "MR", or today's name rule.

- [ ] **Step 1: Write the failing tests** `test/tabs.test.ts`
  - A name ending in ` explain` → `'explain'` and label `'Explain'`.
  - A session id equal to `mrSessionId` → `'mr'` and label `'MR'`.
  - A name `'SOFRMPT-1 fix'` → `'main'` and label `'fix'`.
  - A name null → label equals the key.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement `tabs.ts`.** **Step 4: Run** — PASS.
- [ ] **Step 5: Implement the main and preload `isPushedOnly` flag.**
- [ ] **Step 6: Wire CodeView `pushedMr` as described in Interfaces.**
- [ ] **Step 7: Wire TicketView.**
  - Call `useMrState` when `props.mr` is set, and make `mr` reactive with `toRef`.
  - Tabs become `Work | MR !{iid} | Server | Ticket`. The MR tab only shows with an MR and carries an `openThreads` badge.
  - The MR pane renders `MrOverview`. Its `open-line` switches to Work, then calls `codeView.showPushed()` and `goToFileLine`. `address-comments` uses MrView's existing `addressPrompt` flow (move `addressPrompt` into `mrstate.ts` if it is needed in both views).
  - The pending drafts bar (the same markup as in MrView, from `state.sortedDrafts`) sits above the tab bar when `drafts.length > 0`.
  - Work's `CodeView` gets `:pushed-mr`, `:comments="state.codeComments"`, `:commentable`, `:review="state.runReview"` and `@file-shown="state.checkCommentable"`.
  - The Claude tab strip uses `sessionRole` and `roleLabel` with `props.mr?.sessionId`. `visibleTabs` also includes the MR session when it is live, even if its `ticket` differs.
- [ ] **Step 8: Run** all checks, then build and install.
- [ ] **Step 9: Check in a subagent** on a ticket with an own MR:
  - the MR tab shows the Overview;
  - a thread click lands on the line in Work with "MR !N (pushed)";
  - adding a draft from Work in pushed mode shows the drafts bar;
  - the default Work diff is still the editable worktree;
  - the chip, the TicketList icon and Inbox all open the ticket, not the MR page;
  - another person's MR still opens the MR page.
- [ ] **Step 10: Leave uncommitted.**

## Part 4 — Review in parts

### Task 8: The `review-in-parts` skill and its JSON

**Files:**
- Create: `C:/Users/ASSET-17300/.claude/skills/review-in-parts/SKILL.md`
- Create: `src/main/reviewdoc.ts`
- Test: `test/reviewdoc.test.ts`

**Interfaces:**
- JSON written by the skill to `Desktop\Opis zadan\{MM-YYYY}\{KEY}\review-parts.json`. `KEY` is the ticket key, or `MR-{iid}` for an MR without a ticket.

```json
{
  "key": "SOFRMPT-3868",
  "source": "branch",
  "mr": null,
  "branch": "feat/...",
  "base": "develop",
  "head": "<sha the parts were built from>",
  "parts": [
    {
      "title": "Preload cache for stripe tiles",
      "why": "One sentence.",
      "check": "Risk or edge case to look at.",
      "hunks": [{ "file": "src/a.vue", "start": 34, "end": 52 }]
    }
  ]
}
```

  `source` is `"branch"` or `"mr"`. `mr` is `{ "iid": 534, "source": "...", "target": "..." }` or `null`. `start` and `end` are new-side line numbers.
- Produces in `reviewdoc.ts`:
  - `export interface ReviewHunk { file: string; start: number; end: number }`;
  - `export interface ReviewPart { title: string; why: string; check: string; hunks: ReviewHunk[] }`;
  - `export interface ReviewDoc { key: string; source: 'branch' | 'mr'; mrIid: number | null; branch: string; base: string; head: string; parts: ReviewPart[] }`;
  - `export const parseReviewDoc = (json: unknown): ReviewDoc | null` drops hunks with `start > end` or an empty file, and drops parts left with no hunks;
  - `export const reviewArgs = (key: string, mr: { iid: number; source: string; target: string } | null): string[]` → `['--bg', '--name', `${key} review`, `/review-in-parts ${key} --dashboard${mr ? ` --mr ${mr.iid}` : ''}`]`.
  - Add the same types to `src/renderer/src/types.ts`.
- SKILL.md rules (from the spec):
  - one part is one behaviour change and may span files;
  - order: types and constants, then logic, then callers, then tests;
  - 5 to 40 changed lines per part, never a whole file;
  - each part has a title, one sentence of why, and what to check;
  - the skill does not judge the code (that is `review-mr`);
  - the diff comes from `git diff <base>...HEAD` for a branch and from `origin/<source>` against the merge base for an MR (`--mr`);
  - `head` is the sha the diff was taken from;
  - the skill writes only the JSON file.

- [ ] **Step 1: Write the failing tests** `test/reviewdoc.test.ts`
  - A valid sample parses with 2 parts.
  - A part whose hunks are all invalid is dropped.
  - Missing `parts` → `null`.
  - `reviewArgs('K-1', null)` and `reviewArgs('MR-534', { iid: 534, ... })` match the exact arrays.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement `reviewdoc.ts`.** **Step 4: Run** — PASS.
- [ ] **Step 5: Write SKILL.md** following superpowers:writing-skills. Run it once by hand with `claude` on a real branch, and confirm the JSON parses with `parseReviewDoc` and has parts within the size rule.
- [ ] **Step 6: Leave uncommitted** (the skill folder is outside the repo; tell the user it was written).

### Task 9: Start, load and walk the parts in Changes

**Files:**
- Modify: `src/main/index.ts` (new `startReviewParts` next to `startExplain`, `findReviewFile` next to `findExplainFile` :1933, IPC `review-parts-start` and `review-parts-doc`)
- Modify: `src/preload/index.ts`, `src/preload/index.d.ts`
- Create: `src/renderer/src/dashboard/reviewparts.ts`
- Create: `src/renderer/src/dashboard/ReviewParts.vue`
- Modify: `src/renderer/src/dashboard/CodeView.vue` (`view` union :137 gains `'parts'`, sidebar button, "Review in parts" button next to Explain, polling like `waitForExplain`)
- Test: `test/reviewparts.test.ts`

**Interfaces:**
- `window.api.startReviewParts(key, cwd, mr: { iid: number; source: string; target: string } | null): Promise<{ error: string | null; sessionId?: string }>`. It mirrors `startExplain`: it stores the name with `applyName` and sets the ticket override.
- `window.api.getReviewDoc(key): Promise<(ReviewDoc & { updatedAt: number }) | null>`.
- Produces in `reviewparts.ts`:
  - `export interface PartProgress { head: string; reviewed: number[]; remarks: Record<number, string> }`;
  - `export const progressKey = (doc: ReviewDoc): string` → `` `dash.parts.${doc.key}.${doc.branch}` ``;
  - `export const toggleReviewed = (p: PartProgress, index: number): PartProgress`;
  - `export const setRemark = (p: PartProgress, index: number, text: string): PartProgress` removes the entry when the text is blank;
  - `export const isStale = (doc: ReviewDoc, files: { path: string }[]): boolean` is true when any hunk's file is not in the current change list;
  - `export const remarksPrompt = (doc: ReviewDoc, p: PartProgress): string` builds one prompt with a line per remark: `Part {n} "{title}" ({file}:{start}-{end}): {remark}`, headed "Review remarks to address:";
  - `export const remarkDrafts = (doc: ReviewDoc, p: PartProgress): { body: string; path: string; line: number }[]` gives one entry per remark at the part's first hunk start.
- `ReviewParts.vue` props `{ doc: ReviewDoc; progress: PartProgress; isStale: boolean; isMrOfOther: boolean }`. It emits:
  - `select: [index: number]`;
  - `update: [progress: PartProgress]`;
  - `send: []`;
  - `rerun: []`.

  It shows "Part n/N: title", why, check, the reviewed checkbox, the remark textarea, prev and next, `Reviewed x/N` in the header, a stale banner with "Run again", and "Send remarks (k)".
- CodeView behaviour:
  - selecting a part opens the first hunk's file with `goToFileLine` and highlights all hunk ranges of that part in that file (a line decoration via a new `partSlot` compartment);
  - progress loads from and saves to `localStorage[progressKey]`;
  - progress resets when the doc's `head` differs from the saved `head`;
  - **send** on another person's MR (`branchRef` set and not `isMine`) calls `props.review({ kind: 'draft-add', body, anchor: { path, line, side: 'new', sha: commentable.headSha } })` per `remarkDrafts` entry;
  - **send** in every other case emits `ask` with `remarksPrompt(...)`, which TicketView already routes to the ticket's session;
  - sent remarks are cleared from progress, while reviewed marks stay.

- [ ] **Step 1: Write the failing tests** `test/reviewparts.test.ts`
  - `toggleReviewed` adds, then removes.
  - `setRemark` with `'  '` removes the remark.
  - `isStale` is true when a hunk's file is missing from the change list, and false otherwise.
  - `remarksPrompt` exact text for a doc with 2 parts and 1 remark.
  - `remarkDrafts` uses the first hunk's `file` and `start`.
  - A `localStorage` round-trip of `PartProgress` through `JSON.stringify` and `JSON.parse` keeps the remarks (the restart case).
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement `reviewparts.ts`.** **Step 4: Run** — PASS.
- [ ] **Step 5: Implement main and preload, then `ReviewParts.vue` and the CodeView wiring.** Add a "Review in parts" button in CodeView next to the Explain action in the ticket view, and in MrView's Changes (MrView passes `mr`).
- [ ] **Step 6: Run** all checks, then build and install.
- [ ] **Step 7: Check in a subagent:**
  - run "Review in parts" on a ticket branch;
  - walk 3 parts, add 2 remarks, restart the app, and confirm they are back;
  - send them and confirm one prompt arrives in the ticket session;
  - on another person's MR, send them and confirm the draft notes appear in the drafts bar (unpublished).
- [ ] **Step 8: Leave uncommitted.**
