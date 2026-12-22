# Review in parts remarks Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remarks from the "Review in parts" panel go to the review-in-parts session, can be copied, and stay as a collapsed "Answered" history under their part, with the session's answer.

**Architecture:** Pure helpers in `src/renderer/src/dashboard/reviewparts.ts` build the prompt, the history entry, find the answer in a session's last messages and cut it per part. `CodeView.vue` sends through `askReview` (falls back to today's path), records history in `localStorage`, polls `getSessionDetail` for answers and copies the prompt. `ReviewParts.vue` renders the Copy button and the collapsed history. `TicketView.vue`'s send helpers return the session id instead of a boolean.

**Tech Stack:** Electron, Vue 3, TypeScript, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-30-review-parts-remarks-design.md`

## Global Constraints

- Named exports only, named arrow functions assigned to a const, no comments in new code, booleans prefixed `is`.
- Smallest diff: no reformatting or renaming outside what the task names.
- Never commit; leave changes in the working tree.
- Every `localStorage` read and write in try/catch.
- Tests (`npx vitest run`), typecheck (`npm run typecheck`) and eslint on the changed files must pass. Repo-wide `npm run lint` already fails on untouched files; that is not a finding.

## Review Focus

- Two sends in a row: each entry must show only the answer to its own prompt (unique first line per send). Test in Task 1 (`replyAfter` picks the matching prompt, not the newer one).
- The answer is split over several assistant messages (tool calls between): all of them up to the next user message are joined. Test in Task 1.
- Claude ignores the `Part N:` format, or writes `**Part 2:**` / `## Part 2`: fallback to the whole answer, and markdown-decorated headers still split. Tests in Task 1.
- "Run again" regenerates parts: history is kept and shown under a part with the same title only. Test in Task 1 (`entriesFor`).
- Send fails (no session, takeover refused, main terminal not attached): remarks stay, no history entry. Checked in Task 2 step 4 (manual).

---

### Task 1: Pure helpers for prompt, history and answers

**Files:**
- Modify: `src/renderer/src/dashboard/reviewparts.ts`
- Test: `test/reviewparts.test.ts`

**Interfaces:**
- Produces:
  - `remarksPrompt(doc: ReviewDoc, p: PartProgress, stamp: string): string` — first line becomes `` `Review remarks to address (${stamp}):` ``, then the existing `Part N "title" (file:start-end): text` lines, then a last line exactly: `Answer each remark in its own section that starts with "Part N:", using the part numbers above.`
  - `interface RemarkEntry { sentAt: number; sessionId: string | null; firstLine: string; parts: { number: number; title: string; text: string }[]; answer: string | null }`
  - `historyKey(doc: ReviewDoc): string` → `` `dash.parts.history.${doc.key}.${doc.branch}` ``
  - `remarkEntry(doc: ReviewDoc, p: PartProgress, prompt: string, sessionId: string | null, sentAt: number): RemarkEntry` — `firstLine` is the prompt's first line, `number` is index + 1, `answer: null`.
  - `restoreHistory(raw: string | null): RemarkEntry[]` — `[]` on null, bad JSON or a non-array.
  - `addEntry(history: RemarkEntry[], entry: RemarkEntry): RemarkEntry[]` — newest first, capped at 50.
  - `replyAfter(messages: { role: 'user' | 'assistant'; text: string }[], firstLine: string): string | null` — the last user message whose text contains `firstLine`; joins (with `\n\n`) the assistant texts after it up to the next user message; `null` when the prompt is not found or no assistant text follows.
  - `partAnswer(answer: string, number: number): string` — the section from a line matching `^\s*(?:#+\s*|\*\*)?Part\s+N\b` up to the next such line for any number; the whole `answer` trimmed when no line for N exists.
  - `entriesFor(history: RemarkEntry[], title: string): { entry: RemarkEntry; part: { number: number; title: string; text: string } }[]` — entries with a part of exactly this title, in history order.

- [ ] **Step 1: Write the failing tests** in `test/reviewparts.test.ts` (keep existing tests; update the existing `remarksPrompt` test for the new signature with stamp `'2026-11-30 12:00'`):
  - `remarksPrompt` first line is `Review remarks to address (2026-11-30 12:00):` and last line is the exact instruction above.
  - `remarkEntry` with remarks on parts 0 and 2 gives `parts` numbers `[1, 3]`, titles and trimmed texts, `firstLine` equal to the prompt's first line, `answer` null.
  - `restoreHistory(null)`, `restoreHistory('x')`, `restoreHistory('{}')` all equal `[]`.
  - `addEntry` puts the new entry first and keeps at most 50.
  - `replyAfter([{user:'Review remarks to address (A):\n…'},{assistant:'a1'},{assistant:'a2'},{user:'Review remarks to address (B):\n…'},{assistant:'b1'}], 'Review remarks to address (A):')` equals `'a1\n\na2'`; with `(B)` equals `'b1'`; with `(C)` is `null`; prompt as the last message is `null`.
  - `partAnswer('Part 1: ok\nmore\n**Part 2:** fixed\n## Part 3\nnope', 2)` equals `'**Part 2:** fixed'`; number 1 gives `'Part 1: ok\nmore'`; number 4 gives the whole text trimmed; `'Part 10: x\nPart 1: y'` with number 1 gives `'Part 1: y'`.
  - `entriesFor` returns only entries with a part of the exact title, with that part.

- [ ] **Step 2: Run** `npx vitest run test/reviewparts.test.ts` — expected FAIL (missing exports, prompt mismatch).

- [ ] **Step 3: Implement** the Interfaces above in `reviewparts.ts`.

- [ ] **Step 4: Run** `npx vitest run test/reviewparts.test.ts` — expected PASS. Then `npm run typecheck` — expected errors only at the `remarksPrompt` call in `CodeView.vue` (fixed in Task 2); note them in the report.

---

### Task 2: Send to the review session, copy, record and show answers

**Files:**
- Modify: `src/renderer/src/dashboard/TicketView.vue` (`sendToMainSession`, `askReviewSession`)
- Modify: `src/renderer/src/dashboard/CodeView.vue` (props `sendToSession`, `askReview`; `sendRemarks`; new copy, history and polling; `<ReviewParts>` bindings)
- Modify: `src/renderer/src/dashboard/ReviewParts.vue`

**Interfaces:**
- Consumes: everything Task 1 produces; `window.api.getSessionDetail(id): Promise<SessionDetail>` (`messages: { role; text }[]`, last 20); `window.api.copyText(text: string): void`.
- Produces:
  - `sendToMainSession(text: string): string | null` and `askReviewSession(text: string): Promise<string | null>` return the id of the session the text went to, `null` instead of `false`. CodeView props become `sendToSession?: (text: string) => string | null` and `askReview?: (text: string) => Promise<string | null>`. The existing explain call (`!props.askReview || !(await props.askReview(prompt))`) keeps working unchanged.
  - `ReviewParts.vue` new props `history: RemarkEntry[]`, new emit `copy: []`.

- [ ] **Step 1: TicketView.** Return the id (`id` / `found.id`) on success and `null` on every failure path in both helpers.

- [ ] **Step 2: CodeView send.** In `sendRemarks` (session path, not `isMrOfOther`): build `stamp` from `new Date()` as local `YYYY-MM-DD HH:mm:ss`, `prompt = remarksPrompt(doc, progress, stamp)`. Try `await props.askReview?.(prompt)`; if null try `props.sendToSession?.(prompt)`; if still null and `props.canAsk`, `emit('ask', prompt)` with sessionId `null`; if nothing sent, set today's error text and return without touching remarks. Keep the `!props.sendToSession && !props.canAsk && !props.askReview` early error. On success, add `remarkEntry(doc, progress, prompt, sessionId, Date.now())` to a `remarkHistory` ref through `addEntry`, save it under `historyKey(doc)` in try/catch, then clear remarks as today. Load `remarkHistory` with `restoreHistory` wherever `partsProgress` is restored for a doc.

- [ ] **Step 3: CodeView copy and answers.** `copyRemarks` calls `window.api.copyText(remarksPrompt(doc, progress, stamp))` and changes nothing else. While `view === 'parts'`, every 5 s, for each entry with a `sessionId` and `sentAt` within the last 30 min: `replyAfter((await window.api.getSessionDetail(sessionId)).messages, entry.firstLine)`; when non-null and different, store it as `entry.answer` and save. Stop the interval when the view changes or the component unmounts; one detail request per distinct session per tick.

- [ ] **Step 4: ReviewParts UI.** Next to "Send remarks", a "Copy" button (`Icon name="copy"` if it exists in `Icon.vue`, else text only) disabled when `!remarkCount`, title `Copies the remarks prompt to the clipboard`. Under the remark textarea, when `entriesFor(history, part.title)` is not empty, a `<details>` with `<summary>Answered ({{ n }})</summary>`, closed by default; each entry shows the send time (`toLocaleString`), the remark text, and `partAnswer(entry.answer, part.number)` in a pre-wrapped block, or `Waiting for the answer…` when `answer` is null and `sessionId` is set, or `Sent without a session; no answer to show` when `sessionId` is null. Styles follow the existing `.why` / `.remark` tokens.

- [ ] **Step 5: Verify.** `npx vitest run` all pass; `npm run typecheck` exit 0; `npx eslint` on the four changed source files no new errors. Manual check (controller, `npm run dev`): with a `<KEY> review` session, Send puts the prompt into that session's tab and an "Answered (1)" appears under the part; after Claude answers, expanding shows only that part's section; with no review session and no attached main terminal, Send shows the error and remarks stay; Copy puts the prompt in the clipboard and keeps the remarks; "Run again" keeps the history under parts with the same title.
