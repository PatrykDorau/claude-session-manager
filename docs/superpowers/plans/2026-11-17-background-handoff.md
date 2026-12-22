# Background Handoff Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stop the terminal auto handoff, write handoff.md in a hidden headless fork instead, and keep one tab after a `/clear`.

**Architecture:**
- Pure helpers go in `src/main/autohandoff.ts`.
- Wiring goes in `src/main/index.ts`, inside `pushSessions`.
- `src/main/scanner.ts`: `scanRaw` accepts extra clear links.
- `ContextChip.vue` loses the auto trigger.

**Tech Stack:** Electron main (Node), Vue 3, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-17-background-handoff-design.md`

## Global Constraints

- Never commit.
- Named exports and named arrow functions.
- No comments.
- `is` prefix on booleans.
- Smallest diff.
- `src/main` must not import values from `src/renderer`: TS6307 under `tsconfig.node.json`.

## Review Focus

- A freshly resumed session (fresh `lastActive`) must never qualify.
- Two `/clear`s in a row (X→Y→Z) must still show as one tab, X, holding the newest conversation.
- Pid reuse by a new process (different `procStart`) must not create a link.
- A headless run that hangs must be killed after 10 minutes, and must not block later runs.
- A session with context below 150k, or a handoff newer than `lastActive`, is skipped.

---

### Task 1: `autohandoff.ts`

**Files:**
- Create `src/main/autohandoff.ts`.
- Test `test/autohandoff.test.ts`.

**Produces:**
- `AUTO_HANDOFF_TOKENS = 150_000` and `AUTO_HANDOFF_IDLE_MS = 45 * 60_000`.
- `isHandoffDue(s: { ticket: string | null; isLive: boolean; status: string; contextTokens: number | null; lastActive: number }, handoffAt: number | null, now: number): boolean`
- `autoHandoffPrompt(path: string, ticket: string): string`
- `autoHandoffArgs(sessionId: string, prompt: string, addDir: string): string[]` returns:
  `['-p', prompt, '--resume', sessionId, '--fork-session', '--no-session-persistence', '--model', 'sonnet', '--permission-mode', 'acceptEdits', '--add-dir', addDir]`
- `trackClears(prev: Map<number, { procStart: number; sessionId: string }>, files: { pid: number; procStart: number; sessionId: string }[], links: Map<string, string>): { next: typeof prev; links: Map<string, string> }`
  - A link appears when the same pid and `procStart` now has a different `sessionId`.
  - The new id maps to the root of the old id: `links.get(old) ?? old`.
  - Older links to the same root are dropped.

- [ ] **Step 1:** Write the failing tests:
  - `isHandoffDue` is false in each of these cases: no ticket; not live; working; waiting; 149_999 tokens; idle for only 44 minutes; `handoffAt` at or after `lastActive`.
  - `isHandoffDue` is true for a live idle ticket session with 150k tokens, idle 45 minutes, and `handoffAt` null or older.
  - The args array is exact.
  - `trackClears`:
    - X→Y gives `{Y: X}`;
    - a second clear Y→Z gives `{Z: X}` only;
    - same pid with a different `procStart` gives no link;
    - an unchanged pid gives no link.
- [ ] **Step 2:** Run `npx vitest run test/autohandoff.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the same command. Expected: PASS.

### Task 2: Wiring

**Files:** `src/main/scanner.ts`, `src/main/index.ts`, `src/renderer/src/dashboard/ContextChip.vue`

- **`scanner.ts`:** `scanRaw(extraLinks: Map<string, string> = new Map())` merges the extra links into `cleared` before it calls `mergeClearedSessions`. File links win on conflict.
- **`index.ts` → `pushSessions`:**
  1. Start by updating the pid tracker from `sessionFiles()` with `trackClears`. Read the full session file: `parseSessionFile` already returns pid, sessionId and procStart.
  2. Pass the links to `scanRaw`.
  3. After `decorated`, call `runAutoHandoff(decorated)`.
- **`runAutoHandoff(sessions)`** returns immediately while a run is in progress. Otherwise:
  - it picks the first session where `isHandoffDue(s, handoffAt(findHandoff(ticket)), Date.now())` holds and `(id, lastActive)` has not been tried yet;
  - it marks that pair as tried;
  - it spawns `resolveClaudeExe()` with `autoHandoffArgs`, using `cwd = s.projectPath`, `windowsHide`, and `stdio` set to ignore;
  - it kills the run after 10 minutes with `killProcess(pid, true)`;
  - it logs the exit with `console.log('[auto-handoff]', ticket, code)`.
  - The handoff path: the folder of the existing handoff if there is one; otherwise `opisDir()/MM-YYYY/<ticket>/handoff.md`.
  - `addDir` is `opisDir()`.
- **`ContextChip.vue`:** remove `autoFiredFor`, `isAutoDue`, `autoClear`, their watch, and the `isAutoClearDue` import. `isAutoClearDue` and its constants stay in `context.ts` only if a test still uses them.

- [ ] **Step 1:** Implement.
- [ ] **Step 2:** Run `npx vue-tsc --noEmit -p tsconfig.web.json`, `npx tsc --noEmit -p tsconfig.node.json`, `npx vitest run` and `npm run build:win`. Expected:
  - no new type errors (the 2 TS6307 errors that already existed remain);
  - all tests pass;
  - the build exits with code 0.
