# Review in parts: remarks go to the review session and keep their answers

## Why

In the "Review in parts" panel (`ReviewParts.vue`, driven by `CodeView.vue`), the user writes a remark per part and sends them all with "Send remarks". Today the prompt goes to the ticket's main session, and only when its terminal is already attached (`sendToMainSession` in `TicketView.vue`). Afterwards the remarks are cleared, so the user cannot see what they wrote or what Claude answered. The user wants the remarks to reach the session that split the diff, to be able to copy them, and to keep every sent remark with its answer, collapsed under its part.

## What happens today (checked in the code on 2026-11-30)

- `startReviewParts` (`src/main/index.ts`) starts the split as a background session named `<KEY> review` (`reviewName` in `reviewdoc.ts`). Nothing else uses that name, so the role `review` (`sessionRole` in `tabs.ts`) is the review-in-parts session.
- `askReviewSession` (`TicketView.vue`) already finds the newest not-superseded `review` session, takes it over when it is not attached, pastes the text and presses Enter. It returns `false` when there is no such session or the takeover fails. `TicketView` passes it to `CodeView` as `askReview`. Today only "Rozwiń wyjaśnienie" uses it. `MrView` does not pass it.
- `sendRemarks` (`CodeView.vue`) builds `remarksPrompt(doc, progress)` (`reviewparts.ts`), sends it through `sendToSession` or the `ask` event, then sets `remarks: {}`. On someone else's MR it adds draft notes instead (`sendDrafts`).
- `PartProgress` lives in `localStorage` under `progressKey(doc)` and is reset by `restoreProgress` when the doc's `head` or `updatedAt` changes ("Run again").
- `window.api.getSessionDetail(id)` returns `messages`: the last 20 user/assistant texts of the session's transcript (`lastMessages` in `transcript.ts`). The user text is the real prompt as typed.

## Goals

1. **Remarks go to the review session.** "Send remarks" sends the prompt through `askReview` when it is given and succeeds. Otherwise it falls back to today's path (`sendToSession`, then the `ask` event).
2. **The prompt asks for an answer per part.** `remarksPrompt` adds an instruction to answer in sections that start with `Part N:`, one per remarked part, N being the part number as in the prompt.
3. **Copy.** A "Copy" button next to "Send remarks" copies the same prompt to the clipboard. It does not clear the remarks and does not add history.
4. **Answered history.** Every send through a session adds one entry: when it was sent, the session id it went to (null when unknown, e.g. the `ask` fallback), the first line that identifies the prompt, and per remarked part its title and remark text. The history is stored in `localStorage` under its own key per ticket and branch, so it survives "Run again".
5. **Shown collapsed under the part.** Under the current part, a collapsed "Answered (n)" section lists the entries whose part title equals this part's title, newest first. Expanded, each shows the remark and below it the answer, or "Waiting for the answer…".
6. **The answer.** While the panel shows entries without an answer and with a session id, `CodeView` reads `getSessionDetail(sessionId).messages`, finds the user message that contains the entry's prompt, and joins the assistant messages after it up to the next user message. For each part it takes the `Part N:` section; without one it shows the whole answer. A found answer is saved in the entry, so it stays when the conversation moves on.

## Non-goals

- Draft notes on someone else's MR keep today's behaviour and get no history.
- No new IPC and no scan of the whole transcript.
- No history view outside the current part.

## Anti-goals

- Remarks must never be lost: a failed send keeps them, as today.
- An answer from another prompt must never be shown under a remark.

## Constraints

- Vue 3 + TypeScript, Vitest. Pure logic (history entry, prompt matching, section split) goes in `reviewparts.ts` with tests in `test/`.
- Repo style: named exports, named arrow functions, no comments, booleans with `is`.
- `localStorage` access in try/catch, as `updateProgress` does.

## Approaches

- **A. Read the last 20 messages and save the answer (chosen).** Uses the existing `getSessionDetail`. Small diff. An answer is missed only if more than 20 messages pass in the review session before the panel looks.
- **B. New IPC that scans the whole transcript for the prompt.** Always finds the answer, but adds main-process code for a case that saving the answer already covers.
- Reply granularity: the user chose a split by `Part N:` sections with the whole answer as fallback, over the whole answer under every part and over one prompt per part.

## Decided

- Approach A; split by `Part N:` with fallback (user).
- History matched to parts by title, so after "Run again" old entries show only under a part with the same title (designer's call).
- Draft notes unchanged, no history for them (designer's call).
- Copy does not clear and does not record (designer's call).

## Left to the builder

- How often to look for missing answers while the panel is open (an interval while any entry waits is fine).
- The exact history key name and the cap on stored entries.
