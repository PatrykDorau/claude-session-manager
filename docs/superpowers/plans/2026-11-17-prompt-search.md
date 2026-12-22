# Prompt Search Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Ctrl+K overlay that searches the user's past prompts from `~/.claude/history.jsonl` and sends a chosen one, after editing, to the viewed session.

**Architecture:** A pure parser in `src/main/prompthistory.ts` behind a cached `prompt-history` IPC, a pure `searchPrompts` in the renderer, and a `PromptSearch.vue` overlay mounted in `DashboardApp`.

**Tech Stack:** Electron main, Vue 3, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-17-prompt-search-design.md`

## Global Constraints

- Never commit and do not install. Named exports, named arrow functions, no comments, `is` prefix on booleans, smallest diff.
- At most 50 results, newest first. Send goes only to the viewed session (`viewingId`) in `attach` mode; Copy always works.

## Review Focus

- Ctrl+K while typing in a textarea elsewhere (e.g. the Inbox reply) must still open the overlay and not type a "k".
- A missing or unreadable `history.jsonl` gives an empty list, not an error.
- Sending while the viewed session changes: the prompt goes to the session captured when Send was clicked.
- A huge pasted text: rows stay two lines high (CSS clamp).

---

### Task 1: Parser and search

**Files:** create `src/main/prompthistory.ts` and `src/renderer/src/dashboard/promptsearch.ts`; tests `test/prompthistory.test.ts` and `test/promptsearch.test.ts`

**Interfaces:**
- `PromptEntry = { text: string; at: number; ticket: string | null; project: string; sessionId: string | null }`, exported from `prompthistory.ts` and mirrored in `src/renderer/src/types.ts`.
- `parseHistory(lines: string[]): PromptEntry[]`
- `searchPrompts(entries: PromptEntry[], query: string, limit?: number): PromptEntry[]`, with a default limit of 50.

- [ ] **Step 1: Write the failing tests.**
  - `parseHistory`:
    - `[Pasted text #1 +3 lines]` with `pastedContents: {"1":{"type":"text","content":"BODY"}}` → the text contains `BODY` in place of the marker;
    - a project `C:\r\.claude\worktrees\SOFKRS-12` → `ticket: 'SOFKRS-12'`, while `C:\r` → `null`;
    - `/clear` is dropped, but `/review-mr 12` is kept;
    - two identical texts at times 1 and 2 → one entry with `at: 2`;
    - a broken JSON line is skipped;
    - the output is newest first.
  - `searchPrompts`:
    - `'repro chrome'` matches only entries containing both words, in any case;
    - `'sofkrs-12'` matches by ticket;
    - an empty query returns the first `limit`;
    - the limit is respected.
- [ ] **Step 2: Run** `npx vitest run test/prompthistory.test.ts test/promptsearch.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** both functions.
- [ ] **Step 4: Run** the same command. Expected: PASS.

### Task 2: IPC, overlay and status bar

**Files:** `src/main/index.ts`, `src/preload/index.ts`, `src/preload/index.d.ts`, create `src/renderer/src/dashboard/PromptSearch.vue`, `DashboardApp.vue`, `StatusBar.vue`

- [ ] **Step 1: Implement.**
  - IPC handle `prompt-history`: read `join(homedir(), '.claude', 'history.jsonl')`, cached by `statSync().mtimeMs`; return `[]` on any error. Preload `getPromptHistory()`.
  - `PromptSearch.vue`:
    - props `sessionId: string | null` and `mode: string | null`; emits `close`;
    - the input is autofocused; ↑/↓ move the selection; Enter or a click opens the edit textarea; Ctrl+Enter or **Send** sends with `window.api.sendPrompt(id, text)`, where `id` is captured at click;
    - **Copy** uses `navigator.clipboard.writeText`;
    - Esc closes;
    - Send is disabled with the QuickActions hint wording when `!sessionId` or `mode !== 'attach'`;
    - a successful send closes the overlay.
  - `DashboardApp`: a window `keydown` listener for Ctrl+K (`preventDefault`) toggles `isPromptSearchOpen`; it passes `viewingId` and that session's mode.
  - `StatusBar`: add `<kbd>Ctrl+K</kbd>prompts`.
- [ ] **Step 2: Run** `npx vue-tsc --noEmit -p tsconfig.web.json`, `npx tsc --noEmit -p tsconfig.node.json`, `npx vitest run` and `npm run build:win`. Expected: no errors, all pass, build exit code 0.
