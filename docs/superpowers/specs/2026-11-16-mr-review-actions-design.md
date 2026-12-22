# MR review actions in Claude Cockpit — design

## Intent

The user reviews and maintains merge requests in Claude Cockpit and wants to stop switching to GitLab for the everyday review actions. Claude already prepares review comments as GitLab draft notes (`gitlab.js mr draft-note`, e.g. from the quick action "Amend, push, draft notes"); those drafts, and drafts the user writes, must be visible, editable and submittable from Cockpit.

## Goals

1. **Draft notes (review).** The MR view lists all of my pending draft notes (Claude's and mine — GitLab stores them under my user either way). I can add, edit and delete them and press **Submit review** to publish them all at once (GitLab `bulk_publish`).
2. **Inline comments in Changes.** In the MR's Changes code view I can start a comment on a line. The composer offers **Add to review** (draft note, default) and **Comment now** (published discussion).
3. **Thread actions.** Resolve / unresolve a thread; edit and delete my own published comments (Overview threads and the code-view comment widget).
4. **MR state and text.** Toggle Draft ↔ Ready; edit the title and description (markdown, with a preview).

## Non-goals (this round)

Reviewers, assignees, labels, close/reopen, suggestions, emoji reactions, multi-line comment ranges, image comments.

## Anti-goals

- Nothing is published without the user's click; publishing actions (Submit review, Comment now, resolve, edit/delete published comment, Draft/Ready, title/description save) go through the existing native confirm dialog pattern of `mr-action`. Adding/editing/deleting a draft note is private and needs no dialog; deleting one does (it can be Claude's work).
- A comment must never land on the wrong line. When the code view shows something other than the MR head (see Constraints), inline commenting is disabled with a tooltip saying why.
- No changes to `~/.claude/tools/gitlab.js` (CLAUDE.md forbids adding publish actions there). The app's own token client in `src/main` does the work, as it already does for approve/merge.

## Constraints

- GitLab REST v4 with the fine-grained token already configured (it has approve, comment, merge, rebase scope). Endpoints:
  - Draft notes: `GET/POST /projects/:id/merge_requests/:iid/draft_notes`, `PUT/DELETE …/draft_notes/:draft_id`, `POST …/draft_notes/bulk_publish`.
  - Inline discussion: `POST …/discussions` with `position { position_type: 'text', base_sha, start_sha, head_sha, old_path, new_path, new_line and/or old_line }`. Draft notes take the same `position`.
  - Resolve: `PUT …/discussions/:discussion_id?resolved=true|false`.
  - Edit / delete own note: `PUT/DELETE …/discussions/:discussion_id/notes/:note_id` (`body`).
  - Draft/Ready and title/description: `PUT …/merge_requests/:iid` with `title` (Draft is the `Draft: ` title prefix) and `description`.
- `diff_refs` (base/start/head sha) come from the MR (`GET …/merge_requests/:iid`), already fetched by `fetchMrStatus`.
- **Line positions.** An added line: `new_line` only. A removed line: `old_line` only. An unchanged line (context or outside hunks): both, with `old_line` mapped through the file's diff hunks. A pure helper `positionForLine(diff, line, side)` computes it and is unit-tested.
- **When commenting is allowed in Changes:** the code view is in origin/read-only branch mode at the MR head sha, or the local worktree's HEAD equals the MR `head_sha` and the file has no uncommitted changes. Otherwise the "+" affordance is hidden and a header tooltip explains "Local changes differ from the pushed MR — push first or switch to the origin version".
- Code style per `~/.claude/CLAUDE.md`: named exports, named arrow functions, no comments, `is` booleans, smallest diff.

## Approaches

1. **Native in Cockpit (chosen).** New functions in `src/main/mractions.ts` exposed over IPC; UI in `MrView.vue` (Overview, review bar, title/description) and `CodeView.vue` (gutter "+", composer, draft widgets). Consistent with the existing comment markers and the Claude terminal beside the code.
2. Embedded GitLab page (webview). Full coverage fast, but separate login, no link to Cockpit's Changes view or Claude's drafts — rejected by the user.

## Design

### Main process (`src/main/mractions.ts`, `src/main/index.ts`)
- Parsers: `parseDraftNotes(json) → MrDraftNote[]` (`id`, `body`, `bodyHtml` if present else rendered client-side, `anchor` like discussions' `{path, line, side, sha}` or null, `replyTo` discussion id or null).
- Calls: `fetchDraftNotes`, `createDraftNote(…, {body, position?, replyTo?})`, `updateDraftNote`, `deleteDraftNote`, `publishDraftNotes`, `postMrLineComment(…, {body, position})`, `setDiscussionResolved`, `updateNote`, `deleteNote`, `updateMr(…, {title?, description?})`.
- `positionForLine` (pure, unit-tested) builds the position from `diff_refs`, the file's diff and the clicked line/side.
- `fetchMrStatus` additionally returns `drafts: MrDraftNote[]` and `diffRefs`; parsed discussions get `noteId`, `isMine` per note and `isResolvable` per discussion so the UI knows what can be edited/resolved.
- IPC `mr-review` handler with an action union; publishing actions show the confirm dialog (title/body naming the action and MR), then call, then `forgetApprovals`-style refresh of that MR's status. Errors return a message shown inline.

### Renderer
- **Review bar** in MrView (sticky above the Overview activity and above Changes) when drafts > 0: "Review · N pending" · **Submit review** · a list toggle. The list shows each draft (file:line or "general", rendered markdown, Edit, Delete, jump to code).
- **Overview:** draft notes appear in their threads/at the end as "Pending" items (dashed border); each own note gets Edit/Delete; each resolvable thread gets Resolve/Unresolve. The bottom composer gets **Add to review** next to **Comment**. Reply composer likewise.
- **Changes (CodeView):** hover a line number → "+" in the comment gutter; click opens an inline composer block widget (textarea, markdown preview toggle, Add to review / Comment now / Cancel). Drafts render as widgets with a "Pending" style; published threads keep the current widget, gaining Resolve and Reply.
- **Header:** Draft/Ready toggle button next to Refresh; title is click-to-edit; description in Overview gets an Edit button opening a textarea with preview, Save/Cancel.

### Tests
Unit tests (vitest) for `parseDraftNotes`, `positionForLine` (added, removed, context, outside-hunk lines, renamed file), discussion parsing of `noteId`/`isMine`/`isResolvable`, Draft prefix toggling (`Draft: ` / `WIP:` stripped, re-added), and the commenting-allowed predicate.

## Calls made after the builder check (author's calls)

- **Source of truth for "at MR head":** `diff_refs.head_sha` from `fetchMrStatus`. Main decides `commentable: { isAllowed, reason }` and sends it with the code view data. Origin mode compares `git rev-parse origin/<source>` with `head_sha`. Opening the MR's Changes already fetches, and a mismatch disables commenting with the reason "Origin is behind the MR, press Refresh". Worktree mode needs HEAD equal to `head_sha` and the file clean.
- **Which diff:** commenting works only on the latest MR version. In the version-diff popup and in "older version" views it is disabled. `positionForLine` runs in main on hunks from the MR `/diffs` (base..head), which main already loads. The renderer sends only `{path, line, side}`.
- **Lines outside hunks:** `old_line = new_line − (net added lines in hunks above it)`, which can always be computed, so the "+" shows on every line of the new file. If GitLab rejects it anyway, the error appears inline in the composer and the text stays.
- **Replies:** a draft with `replyTo` shows inside its thread as "Pending". The reply composer gets "Add to review" (`in_reply_to_discussion_id`). "Reply" keeps the existing `mr-reply`, and the general comment keeps `mr-comment`. The new `mr-review` handler holds only the new actions.
- **Pagination and types:** discussions and draft notes are fetched page by page (`per_page=100` until `x-next-page` is empty). `isMine` falls back to false when `myId` is unknown. New `MrStatus` fields (`drafts`, `diffRefs`) are required, and mock/null guards stay as in other fields.

## Left to the builder
Exact visual styling (follow `main.css` tokens), composer keyboard shortcuts (Ctrl+Enter = primary action is a sensible default), how the review list orders drafts (by file then line, general last).
