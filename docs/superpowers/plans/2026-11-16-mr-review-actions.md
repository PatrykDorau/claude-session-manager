# MR review actions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In Claude Cockpit's MR view, add these GitLab review actions:
- draft notes (Claude's and the user's) with Submit review;
- inline line comments in Changes;
- resolve and unresolve threads;
- editing and deleting your own comments;
- Draft/Ready and editing the title and description.

**Architecture:** The pure helpers go in a new `src/main/mrreview.ts`. These are the line position, the draft-note parser, the Draft title toggle and the "can comment" predicate. The GitLab calls go in `src/main/mractions.ts`, behind one new IPC handler `mr-review` in `src/main/index.ts`. Publishing actions use the existing `confirmMr` dialog. The renderer extends `MrView.vue` (review bar, threads, header) and `CodeView.vue` (gutter "+", composer, draft widgets). Pure renderer helpers go in the new `src/renderer/src/dashboard/mrreview.ts`.

**Tech Stack:** Electron, Vue 3 SFC, CodeMirror 6, TypeScript, vitest, GitLab REST v4.

**Spec:** `docs/superpowers/specs/2026-11-16-mr-review-actions-design.md`

## Global Constraints

- Code style (`~/.claude/CLAUDE.md`):
  - named exports only;
  - every arrow function assigned to a `const`;
  - no comments in code;
  - booleans start with `is`;
  - smallest possible diff, no drive-by refactors.
- **Do not commit or push.** The user commits only on explicit request. Plan steps have no commit step.
- Never touch `~/.claude/tools/gitlab.js`.
- **Actions that need `confirmMr`:**
  - Submit review;
  - Comment now (line comment);
  - resolve or unresolve;
  - editing or deleting a published note;
  - deleting a draft note;
  - Draft/Ready;
  - saving the title or description.
- **No dialog:** creating or updating a draft note.
- GitLab error messages come back as `{ error: string | null, isCancelled: boolean }`, the same as for `mr-action`.
- Tests: `npx vitest run <file>`. Typecheck: `npx vue-tsc --noEmit -p tsconfig.web.json`. The `tsconfig.node.json` error about `icons.ts` was there before and is not ours.

## Review Focus

1. **Comment on a line far below the last hunk of a file with net additions.** `old_line` must be shifted by the net additions of all hunks above it. Covered by a test in Task 1.
2. **Origin is stale relative to the MR head** (someone pushed after our fetch). The "+" must be hidden and the reason shown. Covered by a test in Task 2.
3. **Draft note on a removed line** (`old_line` only, `old_path` of a renamed file). The anchor must land on the old side. Covered by a test in Task 1.
4. **Title starting with `WIP:` or `[Draft]`.** Ready must strip `WIP:` too, and Draft must not double the prefix. Covered by a test in Task 2.
5. **More than 100 draft notes or discussions.** Pagination must not drop any. Covered by a test in Task 3.

---

### Task 1: Line position for GitLab comments

**Files:**
- Create: `src/main/mrreview.ts`
- Modify: `src/renderer/src/types.ts` (append types after `CodeComment`)
- Test: `test/mrreview.test.ts`

**Interfaces:**
- Produces:
  - `export interface MrDiffRefs { baseSha: string; startSha: string; headSha: string }`
  - `export interface MrLinePosition { position_type: 'text'; base_sha: string; start_sha: string; head_sha: string; old_path: string; new_path: string; new_line?: number; old_line?: number }` (in `types.ts`)
  - `positionForLine(refs: MrDiffRefs, file: { oldPath: string; newPath: string; diff: string }, line: number, side: 'new' | 'old'): MrLinePosition | null` (in `mrreview.ts`)

- [ ] **Step 1: Write the failing tests** in `test/mrreview.test.ts`. Use `refs = { baseSha: 'b', startSha: 's', headSha: 'h' }` and the diff `'@@ -10,3 +10,4 @@\n a\n-b\n+B\n+C\n d\n@@ -40,2 +41,3 @@\n x\n+y\n z'`.
  - `added line → new_line only`: `positionForLine(refs, {oldPath:'f.ts',newPath:'f.ts',diff}, 11, 'new')` has `new_line: 11` and no `old_line` key.
  - `removed line → old_line only`: `(…, 11, 'old')` has `old_line: 11` and no `new_line` key.
  - `context line → both`: `(…, 10, 'new')` has `{ new_line: 10, old_line: 10 }`.
  - `unchanged line between hunks → shifted by net additions above`: `(…, 30, 'new')` has `{ new_line: 30, old_line: 29 }`.
  - `line after the last hunk → shifted by all hunks`: `(…, 60, 'new')` has `{ new_line: 60, old_line: 58 }`.
  - `renamed file keeps both paths`: with `oldPath:'a.ts', newPath:'b.ts'`, the result has `old_path:'a.ts', new_path:'b.ts'`.
  - `carries the refs`: `base_sha:'b', start_sha:'s', head_sha:'h', position_type:'text'`.
  - `line 0 or a removed line that is not in the diff → null`.
- [ ] **Step 2: Run** `npx vitest run test/mrreview.test.ts`. Expected: FAIL, the module is not found.
- [ ] **Step 3: Implement** `positionForLine`. Walk the hunks with the same `HUNK` regex as `mractions.ts`, copied locally since it is not exported:
  - `+` row → new only;
  - `-` row → old only;
  - ` ` row → both, from the hunk counters.
  - Outside hunks: `old = new − Σ(newCount − oldCount)` over the hunks that end before `line`.
  - The old side outside hunks maps the other way: `new = old + Σ`.
- [ ] **Step 4: Run** `npx vitest run test/mrreview.test.ts`. Expected: PASS.

### Task 2: Draft notes, Draft title and the commenting predicate

**Files:**
- Modify: `src/main/mrreview.ts`, `src/main/mractions.ts:113-136` (`parseDiscussions`), `src/renderer/src/types.ts` (`MrNote`, `MrStatus`, new types)
- Test: `test/mrreview.test.ts`, `test/mractions.test.ts`

**Interfaces:**
- Produces, in `types.ts`:
  - `export interface MrDraftNote { id: number; body: string; anchor: MrDiscussion['anchor']; replyTo: string | null }`
  - `MrNote` gains `isMine: boolean`.
  - `MrStatus` gains `drafts: MrDraftNote[] | null` and `diffRefs: MrDiffRefs | null`. Move `MrDiffRefs` into `types.ts` and import it in `mrreview.ts`.
  - `export interface MrCommentable { isAllowed: boolean; reason: string | null }`
- Produces, in `mrreview.ts`:
  - `parseDraftNotes(json: unknown): MrDraftNote[]`. Reads `id`, `note`, `position` (same shape as discussions: reuse `anchorOf`, exported from `mractions.ts`) and `discussion_id`.
  - `withDraftTitle(title: string, isDraft: boolean): string`
  - `commentableState(input: { headSha: string | null; shownSha: string | null; isFileDirty: boolean; isLatestVersion: boolean }): MrCommentable`
- `parseDiscussions(json: unknown, myId: number | null = null)`: each note gets `isMine: myId !== null && n.author?.id === myId`.

- [ ] **Step 1: Write the failing tests.**
  - `parseDraftNotes` maps `[{ id: 7, note: 'x', discussion_id: null, position: { new_path:'f.ts', new_line: 3, head_sha:'h', base_sha:'b' } }]` to `[{ id:7, body:'x', replyTo:null, anchor:{ path:'f.ts', line:3, sha:'h', side:'new' } }]`. Non-arrays map to `[]`.
  - `withDraftTitle`:
    - `('Fix x', true)` gives `'Draft: Fix x'`;
    - `('Draft: Fix x', true)` gives `'Draft: Fix x'`;
    - `('WIP: Fix x', false)` gives `'Fix x'`;
    - `('[Draft] Fix x', false)` gives `'Fix x'`;
    - `('Draft: Fix x', false)` gives `'Fix x'`.
  - `commentableState`:
    - same sha, clean, latest → `{ isAllowed:true, reason:null }`;
    - `shownSha !== headSha` → reason `'The code shown is not the pushed MR head. Press Refresh, or push your local commits first.'`;
    - `isFileDirty` → reason `'This file has uncommitted changes, so line numbers may not match the MR.'`;
    - `!isLatestVersion` → reason `'Comments can only be added on the latest version.'`;
    - `headSha === null` → reason `'Waiting for the merge request to load.'`.
  - In `test/mractions.test.ts`, `parseDiscussions` with `myId 5` marks the note whose `author.id` is 5 as `isMine: true` and the others as `false`. Update the existing `parseDiscussions` expectations to include `isMine: false`.
- [ ] **Step 2: Run** `npx vitest run test/mrreview.test.ts test/mractions.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the functions above.
  - `withDraftTitle` strips `/^\s*(draft:|wip:|\[draft\]|\(draft\))\s*/i` first, then prefixes `Draft: ` when `isDraft`.
  - The reasons are checked in this order: headSha null, not latest, sha mismatch, dirty.
- [ ] **Step 4: Run** the same command. Expected: PASS.

### Task 3: GitLab calls

**Files:**
- Modify: `src/main/mractions.ts` (`request` gains `'DELETE'` and returns `nextPage`; `fetchMrStatus`; new exports)
- Test: `test/mractions.test.ts` (with `vi.stubGlobal('fetch', …)`)

**Interfaces:**
- Consumes: `parseDraftNotes`, `MrLinePosition` (Tasks 1–2).
- Produces, all `Promise<string | null>` (an error message or null) unless noted. Each takes `(base, token, projectId, iid, …)`:
  - `fetchAllPages(base, token, path): Promise<{ json: unknown[] | null; problem: string | null }>`. Follows the `x-next-page` header with `per_page=100`.
  - `createDraftNote(…, input: { body: string; position?: MrLinePosition; replyTo?: string })` → POST `/draft_notes`. Body is `{ note, position, in_reply_to_discussion_id }`, with undefined keys omitted.
  - `updateDraftNote(…, draftId: number, body: string)` → PUT `/draft_notes/:id` `{ note }`
  - `deleteDraftNote(…, draftId: number)` → DELETE `/draft_notes/:id`
  - `publishDraftNotes(…)` → POST `/draft_notes/bulk_publish`
  - `postLineComment(…, body: string, position: MrLinePosition)` → POST `/discussions` `{ body, position }`
  - `setDiscussionResolved(…, discussionId: string, isResolved: boolean)` → PUT `/discussions/:id?resolved=true|false`
  - `updateNote(…, discussionId: string, noteId: number, body: string)` → PUT `/discussions/:d/notes/:n` `{ body }`
  - `deleteNote(…, discussionId: string, noteId: number)` → DELETE the same path
  - `updateMr(…, fields: { title?: string; description?: string })` → PUT the MR `fields`
  - `fetchMrDiffFile(base, token, projectId, iid, path): Promise<{ oldPath: string; newPath: string; diff: string } | null>` from the paginated `/diffs`
- `fetchMrStatus` now loads:
  - discussions and draft notes through `fetchAllPages`;
  - `parseDiscussions(json, myIdCache)`;
  - `drafts: parseDraftNotes(…)`;
  - `diffRefs` from `mr.json.diff_refs` (`base_sha`, `start_sha`, `head_sha`), or null when missing.
- Its error fallbacks in `index.ts` (`mr-status` "no longer in your list") add `drafts: null, diffRefs: null`.

- [ ] **Step 1: Write the failing tests** with a stubbed `fetch` that records `(url, init)` and answers JSON plus headers.
  - `fetchAllPages` follows `x-next-page: 2` then `''`, and concatenates 150 items from 100 + 50.
  - `createDraftNote` with a position POSTs to `…/merge_requests/4/draft_notes` with `{ note:'hi', position:{…} }` and no `in_reply_to_discussion_id` key.
  - `setDiscussionResolved(…,'abc', false)` PUTs `…/discussions/abc?resolved=false`.
  - `deleteNote` uses method `DELETE`.
  - `updateMr` PUTs `{ title:'Draft: x' }` only.
  - An HTTP 400 with `{ message: 'line_code invalid' }` returns `'HTTP 400: line_code invalid'`.
- [ ] **Step 2: Run** `npx vitest run test/mractions.test.ts`. Expected: FAIL, the functions are not exported.
- [ ] **Step 3: Implement** them. `request` returns `nextPage: res.headers.get('x-next-page') || null`. A DELETE answering 204 yields `json: null, problem: null`.
- [ ] **Step 4: Run** `npx vitest run`. Expected: whole suite PASS.

### Task 4: IPC `mr-review` and `mr-commentable`

**Files:**
- Modify: `src/main/index.ts` (next to `mr-comment`), `src/preload/index.ts`, `src/preload/index.d.ts`, `src/main/mrreview.ts`
- Test: `test/mrreview.test.ts`

**Interfaces:**
- Consumes: the Task 3 calls and `commentableState`.
- Produces:
  - `export type MrReviewAction =`
    - `{ kind: 'draft-add'; body: string; anchor?: { path: string; line: number; side: 'new' | 'old' }; replyTo?: string }`
    - `| { kind: 'draft-edit'; id: number; body: string } | { kind: 'draft-delete'; id: number } | { kind: 'submit-review'; count: number }`
    - `| { kind: 'line-comment'; body: string; anchor: { path: string; line: number; side: 'new' | 'old' } }`
    - `| { kind: 'resolve'; discussionId: string; isResolved: boolean }`
    - `| { kind: 'note-edit'; discussionId: string; noteId: number; body: string } | { kind: 'note-delete'; discussionId: string; noteId: number }`
    - `| { kind: 'set-draft'; isDraft: boolean; title: string } | { kind: 'edit-text'; title?: string; description?: string }`

    It goes in `types.ts` so that the renderer can use it.
  - `reviewConfirm(action: MrReviewAction, iid: number): { question: string; button: string } | null` in `mrreview.ts`. It returns null for `draft-add` and `draft-edit`, which get no dialog. Texts:
    - submit-review: `Submit your review with N draft notes on !iid?` / `Submit review`
    - line-comment: `Post this comment on !iid now?` / `Post comment`
    - resolve: `Resolve this thread on !iid?` / `Resolve` (unresolve: `Reopen this thread on !iid?` / `Unresolve`)
    - note-edit: `Save your edited comment on !iid?` / `Save`
    - note-delete: `Delete your comment on !iid?` / `Delete`
    - draft-delete: `Delete this pending draft note on !iid?` / `Delete`
    - set-draft: `Mark !iid as draft?` / `Mark as draft`, or `Mark !iid as ready?` / `Mark as ready`
    - edit-text: `Save the title and description of !iid?` / `Save`
  - Main: `ipcMain.handle('mr-review', (key, action: MrReviewAction) => { error, isCancelled })`.
    - Uses `mrForAction`, `reviewConfirm` → `confirmMr` (detail = body preview up to 600 chars, or the MR line), then dispatches.
    - The anchor actions build the position with `fetchMrDiffFile` + `positionForLine` + `status diffRefs` (fetched fresh via `mr.json.diff_refs`). With no position the result is `{ error: 'This line is not part of the merge request diff' }`.
  - Main: `ipcMain.handle('mr-commentable', (key, folder: string | null, isReadOnly: boolean, path: string | null) => MrCommentable)`.
    - `shownSha` = `git rev-parse origin/<source>` when `isReadOnly`, else `git rev-parse HEAD` in `folder`.
    - `isFileDirty` = `git status --porcelain -- <path>` is non-empty (worktree only).
    - `headSha` comes from a fresh `GET` of the MR's `diff_refs`.
    - `isLatestVersion` is always `true`, because the version popup does not use CodeView.
  - Preload: `mrReview(key, action)` and `mrCommentable(key, folder, isReadOnly, path)`, with matching `index.d.ts` entries.

- [ ] **Step 1: Write the failing test.** `reviewConfirm` returns null for draft-add and draft-edit, and the exact texts above for submit-review with count 3 and iid 12, for resolve true/false, and for set-draft true/false.
- [ ] **Step 2: Run** `npx vitest run test/mrreview.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `reviewConfirm`, the two handlers and the preload entries.
- [ ] **Step 4: Run** `npx vitest run` and `npx vue-tsc --noEmit -p tsconfig.web.json`. Expected: PASS, no new type errors.

### Task 5: Review bar and threads in MrView Overview

**Files:**
- Create: `src/renderer/src/dashboard/mrreview.ts`
- Modify: `src/renderer/src/dashboard/MrView.vue`
- Test: `test/mrreview.test.ts` (renderer helpers, imported from `../src/renderer/src/dashboard/mrreview`)

**Interfaces:**
- Consumes: `window.api.mrReview`, `MrStatus.drafts`, `MrNote.isMine`.
- Produces:
  - `sortDrafts(list: MrDraftNote[]): MrDraftNote[]`: ordered by file then line, with general drafts (no anchor, no replyTo) last.
  - `draftsForThread(list: MrDraftNote[], discussionId: string): MrDraftNote[]`
  - `generalDrafts(list: MrDraftNote[]): MrDraftNote[]`
  - `runReview(action: MrReviewAction): Promise<void>` inside MrView. It sets `actionError` on error and calls `loadStatus()` on success, like `runAction`.

- [ ] **Step 1: Write the failing tests** for `sortDrafts` (`b.ts:3`, `a.ts:9`, general, `a.ts:2` → `a.ts:2`, `a.ts:9`, `b.ts:3`, general) and `draftsForThread`/`generalDrafts`.
- [ ] **Step 2: Run** `npx vitest run test/mrreview.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement the helpers, then MrView:**
  - **Review bar.** Sticky at the top of the Overview body and of the Changes header, shown when `drafts.length > 0`:
    - "Review · N pending";
    - a **Submit review** button (`submit-review` with count);
    - a toggle that expands a list of `sortDrafts`. Each entry shows `path:line` (a button that switches to the Changes tab and opens that file via the existing `openVersion`/CodeView open path, or just the `where` text when that path is missing), the rendered markdown (`renderMarkdown`), Edit (inline textarea → `draft-edit`) and Delete (`draft-delete`).
  - **Threads.**
    - Each thread renders `draftsForThread` after its notes as a "Pending" note (dashed border, `--accent` label).
    - A resolvable thread gets a Resolve or Unresolve button in its header.
    - Each `isMine` note gets Edit (inline textarea → `note-edit`) and Delete (`note-delete`).
  - **Composers.** The reply composer gets **Add to review** (`draft-add` with `replyTo`) next to the existing Post reply. The bottom composer gets **Add to review** (`draft-add`, general) next to Comment. General drafts render above the composer as Pending.
- [ ] **Step 4: Run** `npx vitest run` and `npx vue-tsc --noEmit -p tsconfig.web.json`. Expected: PASS.

### Task 6: Draft/Ready, title and description in the MrView header

**Files:**
- Modify: `src/renderer/src/dashboard/MrView.vue`

**Interfaces:**
- Consumes:
  - `mrReview({ kind: 'set-draft', isDraft, title })`, where the title is the MR's full current title from `row.title` (already stripped of the prefix by `mrItem`), and main applies `withDraftTitle`;
  - `mrReview({ kind: 'edit-text', title, description })`.
- Main applies `withDraftTitle(title, overview.isDraft)` to `edit-text` titles too, so editing does not drop the Draft state. Add this in the Task 4 handler: the `edit-text` branch reads the current `draft` flag from the fresh MR GET.

- [ ] **Step 1: Implement:**
  - a **Mark as ready** / **Mark as draft** button next to Refresh, based on `overview.isDraft`;
  - the title becomes click-to-edit: an input, then Enter or Save → `edit-text { title }`, Esc to cancel;
  - the Overview description gets an Edit button: a textarea with a Write/Preview toggle (`renderMarkdown`) and Save → `edit-text { description }` / Cancel.

  After success, `loadStatus()` and `window.api.refreshLists()` run so the list title and Draft badge update.
- [ ] **Step 2: Run** `npx vue-tsc --noEmit -p tsconfig.web.json` and `npx vitest run`. Expected: PASS.

### Task 7: Inline comments in Changes (CodeView)

**Files:**
- Modify: `src/renderer/src/dashboard/CodeView.vue`, `src/renderer/src/dashboard/MrView.vue`, `src/renderer/src/types.ts` (`CodeComment`)

**Interfaces:**
- `CodeComment` gains:
  - `isDraft?: boolean`
  - `draftId?: number`
  - `discussionId?: string`
  - `isResolvable?: boolean`
- MrView's `codeComments` adds one entry per anchored draft on the new side (`isDraft: true`, `draftId`, the author "You (pending)"). Published entries carry `discussionId` and `isResolvable`.
- New CodeView props:
  - `mrKey?: string`: when set, commenting is enabled;
  - `commentable?: MrCommentable | null`.
- New CodeView emits:
  - `'review': [action: MrReviewAction]`: MrView forwards it to `runReview`;
  - `'file-shown': [path: string]`: MrView then calls `mrCommentable(row.key, branch folder, isReadOnly, path)` and passes the result back in `commentable`.

  For MrView to know the folder and mode, CodeView emits `file-shown` with them: `[path: string, folder: string | null, isReadOnly: boolean]`.

- [ ] **Step 1: Implement in CodeView:**
  - **Gutter "+".** When `mrKey` is set and `commentable?.isAllowed`, the comment gutter shows a "+" marker on the hovered line, using a `lineMarker` that reads a hover `StateField` updated from `mousemove`.
    - Clicking it opens a composer block widget below that line: a textarea, a Write/Preview toggle, and **Add to review** (primary, Ctrl+Enter → `draft-add` with anchor `{ path, line, side: 'new' }`), **Comment now** (→ `line-comment`) and Cancel.
    - When diff mode shows a removed line under it, the composer uses `side: 'old'`, but only where the existing diff widget already exposes old line numbers. Otherwise comments are new-side only, which is acceptable this round.
  - **When commenting is not allowed,** the file header shows a muted note with `commentable.reason`.
  - **Draft widgets** render with a dashed border and a "Pending" label, plus Edit/Delete (→ `draft-edit` / `draft-delete`).
  - **Published widgets** gain Resolve/Unresolve when `isResolvable`.
  - After a `review` emit, the composer stays open with its text until the parent's `comments` prop changes. On error, MrView's `actionError` shows and the text is kept.
- [ ] **Step 2: Run** `npx vue-tsc --noEmit -p tsconfig.web.json` and `npx vitest run`. Expected: PASS.

### Task 8: Build, install and check by hand

- [ ] **Step 1:** `npm run build:win`. Expected: the build succeeds.
- [ ] **Step 2: Install.** Stop `claude-cockpit`, run `dist\claude-cockpit-1.5.7-setup.exe /S`, `Remove-Item Env:NO_COLOR`, then start `%LOCALAPPDATA%\Programs\claude-session-switcher\claude-cockpit.exe`.
- [ ] **Step 3:** Ask the user to check the steps below, then report what they saw:
  - a notification click opens the dashboard on the ticket;
  - on one of their own MRs: add a draft in Changes, see it in the review bar, Submit review (dialog), resolve a thread, toggle Draft/Ready, edit the description.
