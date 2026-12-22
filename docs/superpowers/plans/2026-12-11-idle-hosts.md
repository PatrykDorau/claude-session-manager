# Idle hosts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close a ticket's dev server and Chrome after 60 minutes in which no session of the ticket works or waits, its Chrome is not used and it is not open in Cockpit.

**Architecture:** Pure rules in `src/main/devserver/hostidle.ts` (threshold, `isChromeInUse`). A CDP probe in a new `src/main/devserver/chromeprobe.ts` reads page focus and last input. `closeIdleHosts` in `src/main/index.ts` builds the in-use ticket set from the three signals.

**Tech Stack:** Electron main process (Node 22, global `fetch`/`WebSocket`), TypeScript, vitest.

**Spec:** `docs/superpowers/specs/2026-12-11-idle-hosts-design.md`

## Global Constraints

- Branch `feat/needs-me-bar`, no commits unless the user asks.
- Named exports, named arrow functions, no comments, `is` booleans, smallest diff.
- `HOST_IDLE_MS` = 60 minutes; `CHROME_INPUT_MS` = 2 minutes.
- Checks: `npx vitest run`, `npx vue-tsc --noEmit -p tsconfig.web.json`, `npx tsc --noEmit -p tsconfig.node.json` (TS6307 pre-exists).

## Review Focus

- Chrome whose debug port answers but has no page targets (only extensions or devtools): not in use, no crash (Task 1 test with `[]`).
- A page that navigated since the last probe: listener reinstalled, `lastInputAt` null, counts as no input (Task 1 test with `null`).
- A probe that hangs (page paused in the debugger): times out, counts as not in use, does not block other tickets (Task 2, per-page timeout).
- `viewingSessionId` of a closed session: still keeps its ticket in use while viewed (accepted, spec rule).
- Server of a ticket with only an MR session working: stays in use (existing MR key mapping kept, Task 3).

---

### Task 1: Rules

**Files:** Modify `src/main/devserver/hostidle.ts`; Test `test/hostidle.test.ts`.

**Interfaces — Produces:**
- `export const HOST_IDLE_MS = 60 * 60_000`
- `export const CHROME_INPUT_MS = 2 * 60_000`
- `export interface ChromePage { isFocused: boolean; lastInputAt: number | null }`
- `export const isChromeInUse = (pages: ChromePage[], now: number): boolean`

- [ ] Step 1: Add tests: `isChromeInUse([], 0)` false; focused page true; input `now - CHROME_INPUT_MS + 1` true; input `now - CHROME_INPUT_MS` false; `lastInputAt: null` unfocused false; `HOST_IDLE_MS` equals `3_600_000`.
- [ ] Step 2: Run `npx vitest run test/hostidle.test.ts`. Expected: FAIL (missing export).
- [ ] Step 3: Implement.
- [ ] Step 4: Run again. Expected: all pass, existing 4 tests unchanged.

### Task 2: CDP probe

**Files:** Create `src/main/devserver/chromeprobe.ts`.

**Interfaces — Produces:** `export const probeChromePages = async (port: number): Promise<ChromePage[]>`

- [ ] Step 1: `GET http://127.0.0.1:{port}/json/list` (timeout 1500 ms). For each target with `type === 'page'` and a `webSocketDebuggerUrl`, open a `WebSocket`, send one `Runtime.evaluate` with `returnByValue: true` and the probe expression below, resolve with its value, close. Per-page timeout 1500 ms. Any failure → `{ isFocused: false, lastInputAt: null }`. Pages in parallel.
- Probe expression (exact): installs once per document a capture `pointerdown` and `keydown` listener that stores `Date.now()` in `window.__cockpitInputAt` (initialised to `null`), and returns `{ isFocused: document.hasFocus(), lastInputAt: window.__cockpitInputAt }`.
- [ ] Step 2: `npx tsc --noEmit -p tsconfig.node.json`. Expected: no new errors.

### Task 3: Wire into `closeIdleHosts`

**Files:** Modify `src/main/index.ts:3059-3077`.

- [ ] Step 1: Keep the key mapping. Change `liveSessions` used for `sessionKeys` and `mrKeys` to live sessions with status `working` or `waiting`. Add the ticket of `viewingSessionId`'s session (`ticket` or `ticketFromPath(projectPath)`, upper-cased) when that session exists. Add every key in `chromeKeys` whose `isChromeInUse(await probeChromePages(chromePortFor(key)), Date.now())`.
- [ ] Step 2: Run all checks. Expected: tests pass, no new type errors.
- [ ] Step 3: Build, install, verify in the app per the spec's Constraints, with a temporary short threshold that is reverted before the final build.
