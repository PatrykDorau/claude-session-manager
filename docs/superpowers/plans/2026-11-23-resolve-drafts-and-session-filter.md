# Resolve drafts, "With session" filter, no MR writes from orchestrated sessions — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Draft-note replies resolve their thread on submit (on by default, in gitlab.js and in Cockpit), both lists get a shared "With session" view, and orchestrator-started sessions cannot create or update MRs.

**Architecture:** `resolve_discussion` is sent when a draft note is created. Cockpit's reply composers get a checkbox, and gitlab.js gets a default-on flag with `--no-resolve`. The combined view is a pure row builder plus one shared Vue component that both lists render. MR writes are blocked by `permissions.deny` in a second per-session settings file that only orchestrated starts use.

**Tech Stack:** Electron main (TypeScript), Vue 3 `<script setup>`, vitest, Node CLI (`~/.claude/tools/gitlab.js`).

**Spec:** `docs/superpowers/specs/2026-11-23-resolve-drafts-and-session-filter-design.md`

## Global Constraints

- Code style (CLAUDE.md): named exports only; every arrow function assigned to a `const`; no comments in code; booleans start with `is`; smallest diff.
- No commits or pushes. The user commits. Each task ends with tests and `npm run typecheck`.
- `resolve_discussion` is sent only together with `in_reply_to_discussion_id`, and it defaults to `true`.
- "With session" means `isLive === true`. A ticket and its own MR appear once, as the ticket.
- Deny rules for orchestrated sessions: `Bash(node C:/Users/ASSET-17300/.claude/tools/gitlab.js mr create *)` and `Bash(node C:/Users/ASSET-17300/.claude/tools/gitlab.js mr update *)`.

## Review Focus

- A thread reply in CodeView sent as a direct reply (`kind: 'reply'`, published at once) must not gain a resolve behaviour. Only `draft-add` changes. Task 2 tests `createDraftNote` only.
- A top-level draft (no `replyTo`) must never send `resolve_discussion`, even when the checkbox state is true. Tasks 1 and 2 test this.
- The combined view must not list a ticket twice when the ticket session and its own MR's address session are both live. Task 3 tests this.
- An orchestrated session must still get `GITLAB_TOKEN` in its settings file. Task 4 asserts env and deny together.
- With no GitLab token, the settings writer must still write the deny file for orchestrated sessions, because blocking MR writes doesn't depend on the token. Task 4 tests this.

---

### Task 1: gitlab.js resolve flag, CLAUDE.md exception, address-mr-comments skill

**Files:**
- Modify: `C:/Users/ASSET-17300/.claude/tools/gitlab.js` (`createDraftNote`, USAGE line for `draft-note`)
- Modify: `C:/Users/ASSET-17300/.claude/CLAUDE.md` (section "Jira and GitLab", the sentence about modifying gitlab.js)
- Modify: `C:/Users/ASSET-17300/.claude/skills/address-mr-comments/SKILL.md` (where it adds draft-note replies)

- [ ] **Step 1: In `createDraftNote`, when `replyTo` is set, add `draftNote.resolve_discussion = !process.argv.includes('--no-resolve')`.** Update the USAGE line to `[--reply-to <discussion id> [--no-resolve]]`.
- [ ] **Step 2: Verify without network.** Run `node C:/Users/ASSET-17300/.claude/tools/gitlab.js` with no args. Expected: the usage text includes `--no-resolve`. Do not call GitLab.
- [ ] **Step 3: CLAUDE.md.** In the gitlab.js modification rule, after "(assignee, "delete source branch", title, description)", add: `, plus the draft-note resolve flag (`resolve_discussion` on replies, default on, `--no-resolve`)`.
- [ ] **Step 4: address-mr-comments skill, step 7 (line ~24).** Keep "never publish, edit or delete". Replace the blanket "never resolve" with: a reply draft resolves its thread on Submit by default; replies that ask the reviewer a question or disagree get `--no-resolve`.

### Task 2: Cockpit — "Resolve thread" checkbox for draft replies

**Files:**
- Modify: `src/renderer/src/types.ts` (`MrReviewAction` draft-add, `MrDraftNote`)
- Modify: `src/main/mractions.ts` (`createDraftNote`, `parseDraftNotes`)
- Modify: `src/main/index.ts:~3808` (pass the flag through)
- Modify: `src/renderer/src/dashboard/MrOverview.vue` (thread reply composer), `src/renderer/src/dashboard/CodeView.vue:~715-725` (thread reply bar), `src/renderer/src/dashboard/MrDraftsBar.vue` (badge)
- Test: `test/mractions.test.ts`

**Interfaces:**
- Produces:
  - `MrReviewAction` draft-add gets `isResolving?: boolean`;
  - `MrDraftNote` gets `isResolving: boolean`;
  - `createDraftNote(base, token, projectId, iid, input: { body; position?; replyTo?; isResolving?: boolean })`.

- [ ] **Step 1: Write the failing tests** in `test/mractions.test.ts`:
  - `parseDraftNotes([{ id: 1, note: 'x', discussion_id: 'd', resolve_discussion: true }])[0].isResolving === true`;
  - a draft without the field gives `false`;
  - for `createDraftNote`, extract the request-body builder as a pure exported `draftNoteBody(input)`:
    - `draftNoteBody({ body: 'x', replyTo: 'd', isResolving: true })` → `{ note: 'x', in_reply_to_discussion_id: 'd', resolve_discussion: true }`;
    - `draftNoteBody({ body: 'x', isResolving: true })` → `{ note: 'x' }` (no resolve without a thread);
    - `draftNoteBody({ body: 'x', replyTo: 'd', isResolving: false })` → `resolve_discussion: false`.
- [ ] **Step 2: Run** `npx vitest run test/mractions.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - `draftNoteBody` lives in `mractions.ts`, and `createDraftNote` uses it.
  - `index.ts` passes `isResolving: action.isResolving` for `draft-add`.
  - In MrOverview's thread reply and CodeView's thread reply bar, add a checkbox labelled `Resolve thread`, checked by default. Send its value as `isResolving` only on the draft-add path; leave the direct `reply` path alone.
  - In MrDraftsBar, a draft with `isResolving` shows a small `resolves thread` label next to its location.
- [ ] **Step 4: Run** `npx vitest run test/mractions.test.ts`, `npm test`, `npm run typecheck`. Expected: PASS, clean.

### Task 3: "With session" combined view

**Files:**
- Create: `src/renderer/src/dashboard/sessionwork.ts`, `src/renderer/src/dashboard/SessionWorkList.vue`
- Modify: `src/renderer/src/dashboard/TicketList.vue`, `src/renderer/src/dashboard/MrList.vue` (checkbox, render the shared list), `src/renderer/src/dashboard/DashboardApp.vue` (pass `sessions` to TicketList and `rows` (tasks) to MrList)
- Test: `test/sessionwork.test.ts`

**Interfaces:**
- Consumes: `TaskRow` (`src/renderer/src/taskview.ts`), `MrRow` and `Session` (`src/renderer/src/types.ts`), `findAddressSession`, `findReviewSession` and `findWorkSession` (`src/renderer/src/dashboard/mrs.ts`), `readFlag` (`dashboard.ts`).
- Produces:
  ```ts
  export type SessionWorkRow =
    | { kind: 'ticket'; key: string; title: string; session: Session; mr: MrRow | null }
    | { kind: 'mr'; key: string; title: string; session: Session; mr: MrRow; isMine: boolean }
  export const WITH_SESSION_FLAG = 'dash.withSession'
  export const sessionWorkRows = (tasks: TaskRow[], mrs: MrRow[], sessions: Session[], me: string | null): SessionWorkRow[]
  ```

- [ ] **Step 1: Write the failing tests** in `test/sessionwork.test.ts`:
  - A ticket with a live session gives one `ticket` row. The same ticket whose own MR (`author === me`, `ticket === key`) also has a live address session still gives one `ticket` row, with `mr` set.
  - Someone else's MR with a live review session (`findReviewSession(sessions, mr.sessionId)`) gives an `mr` row with `isMine: false`.
  - The user's own MR whose ticket is not in `tasks` and that has a live session gives an `mr` row with `isMine: true`.
  - Sessions with `isLive: false` give no rows.
  - Sorting puts `waiting` and `checkout` first, then `working`, then `idle`. Within a group, newest `lastActive` comes first.
- [ ] **Step 2: Run** `npx vitest run test/sessionwork.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `sessionWorkRows`, then the UI:
  - `SessionWorkList.vue` takes props `rows: SessionWorkRow[]` and `selectedKey`, and emits `select-ticket` and `select-mr`. Each row shows key, title, a `mine` / `review` tag for MRs and the existing session status dot. Use the row classes of TicketList.
  - TicketList and MrList each get `<label><input type="checkbox">With session</label>` next to "By status", stored under `WITH_SESSION_FLAG` with the lists' existing flag helpers. When it is on, render `SessionWorkList` instead of the normal list.
  - In TicketList, `select-mr` emits the existing `open-mr`. In MrList, `select-ticket` needs a new emit `open-ticket`, which DashboardApp wires to `selectTicket`.
- [ ] **Step 4: Run** `npx vitest run test/sessionwork.test.ts`, `npm test`, `npm run typecheck`. Expected: PASS, clean.

### Task 4: Orchestrated sessions cannot write MRs

**Files:**
- Modify: `src/main/sessionsettings.ts`, `src/main/index.ts` (`spawnBackground` ~889; `startTask`, `startReview`, `startAddress` gain an optional `isOrchestrated` parameter; the orchestrator's `startJob` ~2070 passes `true`)
- Test: `test/sessionsettings.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export const ORCHESTRATED_DENY: string[]
  export const writeSessionSettings = (dir: string, gitlabToken: string, isOrchestrated?: boolean): string | null
  ```
  For orchestrated sessions the file is named `orchestrated-settings.json`, holds `permissions.deny: ORCHESTRATED_DENY`, and holds `env.GITLAB_TOKEN` when a token is set. It is written even when the token is empty. The non-orchestrated behaviour is unchanged.

- [ ] **Step 1: Write the failing tests:**
  - `writeSessionSettings(dir, 'glpat-abc', true)` writes `orchestrated-settings.json` with `{ env: { GITLAB_TOKEN: 'glpat-abc' }, permissions: { deny: ORCHESTRATED_DENY } }`;
  - `writeSessionSettings(dir, '', true)` writes `{ permissions: { deny: ORCHESTRATED_DENY } }` and returns its path;
  - `ORCHESTRATED_DENY` equals the two rules from Global Constraints;
  - the existing tests still pass unchanged.
- [ ] **Step 2: Run** `npx vitest run test/sessionsettings.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - `spawnBackground(exe, cwd, args, isOrchestrated = false)` passes the flag to `writeSessionSettings`.
  - `startTask`, `startReview` and `startAddress` take a trailing optional `isOrchestrated?: boolean` and forward it.
  - The orchestrator's `startJob` passes `true`; manual callers stay unchanged.
- [ ] **Step 4: Run** `npx vitest run test/sessionsettings.test.ts`, `npm test`, `npm run typecheck`. Expected: PASS, clean.
