# Inbox and Hover Preview Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an Inbox page listing every session that needs the user, with safe inline answers, a last-message hover card on ticket, MR and Inbox rows, and replace the Starred page with starred-first ordering.

**Architecture:** The main process extends `parseTail` with the pending tool and AskUserQuestion options, and exposes three IPC calls (`inbox-item`, `inbox-answer`, `inbox-dismiss`) whose decisions live in a pure `src/main/inbox.ts`. The renderer builds Inbox rows from the sessions it already receives (pure `dashboard/inbox.ts`), shows them in `InboxList.vue` / `InboxView.vue`, and shares one `LastMessageCard.vue` driven by a `useHoverPreview` composable.

**Tech Stack:** Electron 39 main process (TypeScript), Vue 3 renderer, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-17-inbox-and-hover-preview-design.md`

## Global Constraints

- Never commit; leave all changes in the working tree. Do not install the app during this plan; the user asked for one install at the very end of all work.
- Named exports only; every arrow function assigned to a named `const`; no comments in new code; booleans prefixed `is`.
- Smallest diff: no reformatting or renaming of untouched code.
- The Inbox never invents a status: it uses `Session.status` (`waiting`, `checkout`) from `deriveStatus`.
- Answer buttons only when `modeOf(id) === 'attach'` and the request is a single, non-subagent tool call; otherwise **Open** (and **Take over** where the existing flow allows it).
- `inbox-answer` re-checks "still waiting on the same `toolUseId`" immediately before `ptyHost.write`.
- Checks: `npx vitest run`, `npx vue-tsc --noEmit -p tsconfig.web.json`, `npx tsc --noEmit -p tsconfig.node.json` (ignore pre-existing TS6307).

## Review Focus

- A session answered in the terminal while the Inbox detail is open: the buttons must disappear or the click must return "This request is no longer pending" and write nothing.
- A pending call to `Agent` or `Task`, or two `tool_use` blocks in one message: no tool details and no answer buttons.
- Hovering quickly across many rows: only the row under the pointer may show a card; leaving cancels a pending load; a slow detail response for an earlier row must not replace the current card.
- The selected Inbox row disappears (answered elsewhere): the detail pane falls back to the first remaining row or the empty state, never a stale item.
- Removing the Starred page: a stored `page === 'starred'` or star-filtered selection must not leave the dashboard blank.

---

### Task 1: Pending tool and question options in `parseTail`

**Files:**
- Modify: `src/main/transcript.ts` (`Tail`, `parseTail`)
- Test: `test/transcript.test.ts`

**Interfaces:**
- Produces, added to `Tail`:
  - `pendingTool: { name: string; input: string; toolUseId: string } | null`
  - `isOpaqueRequest: boolean`: true when the last assistant message stops on `tool_use` and holds more than one `tool_use` block or its tool is `Agent` or `Task`.
  - `questionOptions: string[]`: labels of the first AskUserQuestion question's options, else `[]`.
- Export `PendingTool` type from `src/renderer/src/types.ts` with the same shape.

- [ ] **Step 1: Write the failing tests** in `describe('parseTail pending tool')`:
  - Bash `{ command: 'npm run build' }` with id `t1` → `pendingTool` equals `{ name: 'Bash', input: 'npm run build', toolUseId: 't1' }`, `isOpaqueRequest` false.
  - Edit `{ file_path: 'src/x.ts', ... }` → `input` is `'src/x.ts'`. The same for Write and Read.
  - An unknown tool `{ a: 1 }` → `input` is `'{"a":1}'`.
  - `Agent` call → `pendingTool` null, `isOpaqueRequest` true; two Bash blocks in one message → the same.
  - AskUserQuestion with options `[{label:'A'},{label:'B'}]` → `questionOptions` `['A','B']`.
  - The last line is a user `tool_result` → `pendingTool` null, `isOpaqueRequest` false, `questionOptions` `[]`.
- [ ] **Step 2: Run** `npx vitest run test/transcript.test.ts`. Expected: FAIL (fields undefined).
- [ ] **Step 3: Implement** in `parseTail`, using only the last real message, as `question` does today. Clip `input` to 300 characters.
- [ ] **Step 4: Run** `npx vitest run test/transcript.test.ts` and `npx tsc --noEmit -p tsconfig.node.json`. Expected: PASS, no new errors.

---

### Task 2: Inbox decisions and IPC in the main process

**Files:**
- Create: `src/main/inbox.ts`
- Modify: `src/main/index.ts` (next to `sessionDetail` ~line 1048 and the IPC block ~line 3040), `src/preload/index.ts`, `src/preload/index.d.ts`, `src/renderer/src/types.ts`
- Test: `test/inbox-main.test.ts`

**Interfaces:**
- Consumes: `Tail.pendingTool`, `Tail.isOpaqueRequest`, `Tail.questionOptions` (Task 1).
- Produces:
  - `types.ts`: `InboxReason = 'permission' | 'question' | 'finished'`, and `InboxItem { reason: InboxReason; pendingTool: PendingTool | null; isOpaqueRequest: boolean; question: string | null; questionOptions: string[]; messages: SessionDetail['messages']; isWritable: boolean }`.
  - `inbox.ts`:
    - `inboxReason(status: Status, tail: { pendingTool: PendingTool | null; isOpaqueRequest: boolean; isQuestion: boolean }): InboxReason | null`. `checkout` → `'finished'`. `waiting` with `isQuestion` → `'question'`. `waiting` otherwise → `'permission'`. Any other status → `null`.
    - `PERMISSION_KEYS: Record<'yes' | 'always' | 'no', string>` = `{ yes: '1', always: '2', no: '3' }`.
    - `optionKey(index: number): string` returns `String(index + 1)`.
    - `isAnswerCurrent(now: { status: Status; toolUseId: string | null }, expected: string): boolean`.
  - IPC and preload:
    - `getInboxItem(id): Promise<InboxItem | null>` (`inbox-item`). `isWritable` is `(await modeOf(id)) === 'attach' && !tail.isOpaqueRequest`.
    - `answerInbox(id, toolUseId, key): Promise<{ error: string | null }>` (`inbox-answer`). Opens the pty like `sendPrompt` when it is not open and waits for quiet output. Then it re-reads the tail and session status, checks `isAnswerCurrent`, and only then calls `ptyHost.write(id, key)`. On a failed check it returns `{ error: 'This request is no longer pending' }`.
    - `dismissInbox(id): void` (`inbox-dismiss`). Removes `doneDir()/<id>` and calls `pushSessions()`.

- [ ] **Step 1: Write the failing tests** for `inboxReason` (all 4 branches plus `idle` → null), `optionKey(0) === '1'`, and `isAnswerCurrent`:
  - same id and `waiting` → true;
  - different id → false;
  - status `working` → false;
  - `toolUseId` null → false.
- [ ] **Step 2: Run** `npx vitest run test/inbox-main.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `inbox.ts`, the types, the three handlers and the preload entries.
- [ ] **Step 4: Run** `npx vitest run` and both typechecks. Expected: all pass.

---

### Task 3: Starred-first ordering and removal of the Starred page

**Files:**
- Modify: `src/renderer/src/dashboard/order.ts`, `dashboard.ts` (`DashboardPage`, `filterRows`), `mrs.ts` (`MrFilter`, `filterMrs`), `TicketList.vue`, `MrList.vue`, `Sidebar.vue`, `DashboardApp.vue`
- Test: `test/order.test.ts`, `test/dashboard.test.ts`, `test/mrs.test.ts`

**Interfaces:**
- Produces: `splitStarred<T extends { key: string }>(rows: T[], starred: string[]): { starred: T[]; rest: T[] }` in `order.ts`. The input order is kept inside each part.
- `DashboardPage` loses `'starred'` (Task 5 adds `'inbox'`). `filterRows(rows, query)` and `MrFilter` lose `starred` / `isStarredOnly`.

- [ ] **Step 1: Write the failing tests.**
  - `splitStarred` keeps order and splits `['A','B','C']` with starred `['C','A']` into `['A','C']` and `['B']`.
  - Update the existing `filterRows` / `filterMrs` tests to the new signatures and delete the starred-only cases.
- [ ] **Step 2: Run** `npx vitest run test/order.test.ts test/dashboard.test.ts test/mrs.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - In both lists, each lane or group renders `order.ordered(\`${key}:starred\`, split.starred, rank)` followed by `order.ordered(key, split.rest, rank)`. Separate group keys make a drop across the boundary a no-op, because `onDragOver` already ignores other groups.
  - "Auto order" resets both keys.
  - Remove the Starred sidebar entry, its tabs, `starredTab`, `isHiddenByStarred` and the `starred` count.
- [ ] **Step 4: Run** `npx vitest run` and `npx vue-tsc --noEmit -p tsconfig.web.json`. Expected: all pass.

---

### Task 4: Inbox rows builder

**Files:**
- Create: `src/renderer/src/dashboard/inbox.ts`
- Test: `test/inbox.test.ts`

**Interfaces:**
- Produces: `InboxRow { sessionId: string; label: string; title: string; status: 'waiting' | 'checkout'; since: number; ticket: string | null; mrKey: string | null }` and `buildInboxRows(sessions: Session[], titles: Record<string, string>, mrs: MrRow[]): InboxRow[]`.
- Rules:
  - Include only `isLive` sessions with status `waiting` or `checkout`.
  - `waiting` rows come before `checkout` rows; inside each, oldest `lastActive` first.
  - `label` is the ticket key, else `!iid` of the MR whose `sessionId` matches, else `name ?? projectName`.
  - `title` is the ticket title from `titles`, else the MR title, else `firstPrompt ?? ''`.

- [ ] **Step 1: Write the failing tests:**
  - closed and `working` sessions are excluded;
  - the order of two `waiting` and one `checkout` session with different `lastActive`;
  - labels for a ticket session, an MR review session and a plain session.
- [ ] **Step 2: Run** `npx vitest run test/inbox.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `buildInboxRows`.
- [ ] **Step 4: Run** `npx vitest run test/inbox.test.ts`. Expected: PASS.

---

### Task 5: Inbox page UI

**Files:**
- Create: `src/renderer/src/dashboard/InboxList.vue`, `src/renderer/src/dashboard/InboxView.vue`
- Modify: `dashboard.ts` (`DashboardPage` adds `'inbox'`), `Sidebar.vue` (Inbox first, icon `bell` or the closest existing icon in `icons.ts`), `DashboardApp.vue`

**Interfaces:**
- Consumes: `buildInboxRows` (Task 4), `getInboxItem` / `answerInbox` / `dismissInbox` / `sendPrompt` (Task 2), `focusSession` (existing).

- [ ] **Step 1: Wire the page.**
  - `counts.inbox` is the number of rows. `alerts.inbox` is the number of `waiting` rows.
  - The page title is "Inbox".
  - Selection: keep `selectedInboxId`. If it is no longer in the rows, select the first row, or show the empty state "Nobody is waiting for you".
- [ ] **Step 2: Build `InboxList.vue`.** Each row shows the label, the title, the reason text ("needs permission" / "asks a question" / "finished its turn") and `ago(since)`, styled like `TicketList` tiles.
- [ ] **Step 3: Build `InboxView.vue`.**
  - Reload `getInboxItem(id)` whenever the selected session's `status` or `lastActive` changes.
  - What it shows per reason:
    - permission with `pendingTool`: `name: input` in monospace, then **Yes**, **Yes, don't ask again** and **No**, each sending `PERMISSION_KEYS` values through `answerInbox(id, pendingTool.toolUseId, key)`;
    - opaque request: "A subagent needs permission" and no buttons;
    - question with `questionOptions`: one button per option, sending `optionKey(i)`;
    - plain question or finished turn: a reply textarea with **Send** (`sendPrompt`);
    - finished turn: also **Dismiss** (`dismissInbox`).
  - Every reason: the last 6 messages and **Open** (`focusSession`).
  - Buttons only when `item.isWritable`. Otherwise show the hint "This session runs outside Cockpit" and **Open**.
  - Show an `answerInbox` error inline.
- [ ] **Step 4: Run** `npx vue-tsc --noEmit -p tsconfig.web.json` and `npx vitest run`. Expected: all pass.

---

### Task 6: Last-message hover card

**Files:**
- Create: `src/renderer/src/dashboard/useHoverPreview.ts`, `src/renderer/src/dashboard/LastMessageCard.vue`
- Modify: `DashboardApp.vue` (one card instance), `TicketList.vue`, `MrList.vue`, `InboxList.vue`
- Test: `test/hoverpreview.test.ts`

**Interfaces:**
- Produces: `useHoverPreview(load: (id: string) => Promise<SessionDetail>, delayMs = 400)` returns `{ preview: Ref<{ sessionId: string; detail: SessionDetail } | null>, onEnter(sessionId: string): void, onLeave(): void }`. It is shared through `provide`/`inject` under the key `HOVER_PREVIEW`.

- [ ] **Step 1: Write the failing tests** (Vitest fake timers):
  - `onEnter('a')` and 399 ms later → `preview` null; at 400 ms and after the load resolves → `sessionId` `'a'`.
  - `onEnter('a')` then `onLeave()` before 400 ms → load never called.
  - `onEnter('a')`, timer fires, `onEnter('b')` before a's load resolves → a's late result is dropped and `preview` ends as `'b'`.
  - `onLeave()` after showing → `preview` null.
- [ ] **Step 2: Run** `npx vitest run test/hoverpreview.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the composable.
  - `LastMessageCard.vue`:
    - `position: fixed; right: 16px; bottom: 16px; width: 380px; pointer-events: none`;
    - shows the last assistant message rendered with `marked` + `DOMPurify` (already dependencies), clipped to 1200 characters and about 12 lines;
    - shows the status dot and `ago(lastActive)`.
  - The lists call `onEnter` on `mouseenter` of rows that have a session (live session for tiles, review or address session for MR rows) and `onLeave` on `mouseleave`.
- [ ] **Step 4: Run** `npx vitest run` and `npx vue-tsc --noEmit -p tsconfig.web.json`. Expected: all pass.
- [ ] **Step 5: Build** with `npm run build:win` (unique log name, see `docs/superpowers/handoff.md`). Expected: exit code 0. Do not install. Key verification on a real session (`1` / `2` / `3`, option digits) happens after the final install, together with the user. A key that does not work gets its button removed.
