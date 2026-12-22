# Start Server and Chrome Early Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Warm up the ticket's dev server and Chrome right after a ticket session starts.

**Architecture:** A testable `warmUpTask(steps)` in `src/main/tasks.ts` sequences the steps. `startTask` in `src/main/index.ts` calls it fire-and-forget with the real bridge route functions.

**Tech Stack:** Electron main (TypeScript), Vitest.

**Spec:** `docs/superpowers/specs/2026-11-17-start-server-chrome-early-design.md`

## Global Constraints

- Never commit and do not install. Named exports, named arrow functions, no comments, `is` prefix on booleans, smallest diff.
- Warm-up never fails or delays the value `startTask` returns.

## Review Focus

- Two quick starts of the same ticket: the `/server` route already reuses a running server; the second warm-up must not start a second one.
- A server that starts but reports no URL: Chrome is not opened on `undefined`.
- VS Code mode: the folder wait and link stay awaited before VS Code opens, and are not repeated by warm-up.

---

### Task 1: `warmUpTask` and its use in `startTask`

**Files:** `src/main/tasks.ts`, `src/main/index.ts` (`startTask` ~line 865), test `test/tasks.test.ts`

**Interfaces:** `warmUpTask(steps: { waitFolder: () => Promise<boolean>; link: () => void; startServer: () => Promise<{ url?: string; error?: string }>; openChrome: (url: string) => Promise<unknown>; log: (message: string) => void }): Promise<void>`

- [ ] **Step 1: Write the failing tests** in `describe('warmUpTask')`, recording calls into an array:
  - the happy path gives `['wait', 'link', 'server', 'chrome:http://localhost:5173']`;
  - `waitFolder` → false gives `['wait']` and one log;
  - `startServer` → `{ error: 'x' }` gives `['wait', 'link', 'server']` and one log;
  - `startServer` → `{}` (no url) gives no `chrome`;
  - a throwing `link` resolves (does not reject) and logs once.
- [ ] **Step 2: Run** `npx vitest run test/tasks.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - `warmUpTask` in `tasks.ts`.
  - In `startTask`, background mode replaces `void waitForFolder(...).then(... linkNodeModules ...)` with `void warmUpTask({...})`.
  - VS Code mode adds `void warmUpTask({ waitFolder: async () => true, link: () => undefined, ... })` after `linkNodeModules(worktree, repo)`.
  - `startServer` is `bridgeRoutes['/server']({ ticket: key, cwd: worktree })` cast to `{ url?: string; error?: string }`.
  - `openChrome` is `(url) => bridgeRoutes['/chrome']({ ticket: key, cwd: worktree, url })`.
  - `log` is `console.error` with the prefix `[warm-up] <key>:`.
- [ ] **Step 4: Run** `npx vitest run`, `npx tsc --noEmit -p tsconfig.node.json` and `npm run build:win` (unique log). Expected: all pass, no new type errors, build exit code 0.
