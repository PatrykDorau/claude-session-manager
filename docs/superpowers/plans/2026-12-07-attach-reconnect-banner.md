# Attach Reconnect Banner Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When `claude attach` prints `Reconnecting to <id>…` after a daemon restart, Cockpit explains it with a banner, offers Reconnect now, and re-attaches by itself after 20 s.

**Architecture:** A pure helper decides from each pty chunk whether a terminal is reconnecting. The terminal pool keeps that state per pooled terminal and notifies listeners. `ClaudeTerminal.vue` shows the banner and owns the 20 s fallback, which closes the attach pty and attaches again through `resumeHere`.

**Tech Stack:** Vue 3 `<script setup>`, TypeScript, xterm.js, Vitest (node environment).

**Spec:** `docs/superpowers/specs/2026-12-07-attach-reconnect-banner-design.md`

## Global Constraints

- Do not change the Claude Code configuration or `~/.claude/settings.json`.
- Marker text: `Reconnecting to ` (with the trailing space). Fallback limit: `20_000` ms.
- Banner copy: `Claude Code restarted (update) — reconnecting…`; button: `Reconnect now`.
- Code style (user rules): named exports only, every arrow function assigned to a `const`, booleans prefixed `is`, no comments.
- Never commit; leave changes in the working tree.

## Review Focus

1. The marker and the redrawn screen arrive in one batched chunk (fast reconnect) → no banner; covered in Task 1.
2. The text after the marker is only ANSI escapes (cursor show, colour reset) → still reconnecting; covered in Task 1.
3. Two `ClaudeTerminal` instances share one pooled terminal (e.g. panel tile and ticket view) → only one re-attach; covered in Task 2 by the `reconnectingSince` guard.
4. Re-attach must not close the tab: `ptyHost.close` drops the pty's key before `kill`, so no `pty-exit` reaches the renderer (checked in `src/main/terminal/ptyhost.ts:40-54`); Task 2 verifies by hand.
5. The terminal is released while reconnecting → the fallback timer is cleared in `onBeforeUnmount`; covered in Task 2.

---

### Task 1: Reconnect detection in the terminal pool

**Files:**
- Create: `src/renderer/src/dashboard/terminal/reconnect.ts`
- Modify: `src/renderer/src/dashboard/terminal/terminalpool.ts` (interface `PooledTerminal`, `listen`, `acquireTerminal`)
- Test: `test/reconnect.test.ts`, `test/terminalpool.test.ts`

**Interfaces:**
- Produces:
  - `RECONNECT_LIMIT_MS = 20_000`
  - `nextReconnectingSince(chunk: string, since: number | null, now: number): number | null`
  - `isReconnectStuck(since: number | null, now: number): boolean` (true when `since !== null && now - since >= RECONNECT_LIMIT_MS`)
  - `PooledTerminal.reconnectingSince: number | null` (initially `null`)
  - `PooledTerminal.onReconnect: Set<() => void>` (fired only when `reconnectingSince` changes between null and non-null)

- [ ] **Step 1: Write the failing helper tests** in `test/reconnect.test.ts`:

```ts
it('starts the state when a chunk ends with the reconnect line', () => {
  expect(nextReconnectingSince('Reconnecting to 12bcbe86…\r\n', null, 1000)).toBe(1000)
})
it('keeps the first timestamp while the line repeats', () => {
  expect(nextReconnectingSince('Reconnecting to 12bcbe86…\r\n', 1000, 5000)).toBe(1000)
})
it('ignores ANSI escapes after the reconnect line', () => {
  expect(nextReconnectingSince('Reconnecting to 12bcbe86…\r\n\x1b[?25h\x1b[0m', null, 1000)).toBe(1000)
})
it('clears the state when visible output follows the line in the same chunk', () => {
  expect(nextReconnectingSince('Reconnecting to 12bcbe86…\r\n\x1b[2J> prompt', null, 1000)).toBeNull()
})
it('clears the state on any later chunk without the line', () => {
  expect(nextReconnectingSince('\x1b[2J> prompt', 1000, 3000)).toBeNull()
})
it('reports stuck only from 20 s', () => {
  expect(isReconnectStuck(1000, 20_999)).toBe(false)
  expect(isReconnectStuck(1000, 21_000)).toBe(true)
  expect(isReconnectStuck(null, 99_999)).toBe(false)
})
```

- [ ] **Step 2: Run** `npx vitest run test/reconnect.test.ts`. Expected: FAIL, module not found.

- [ ] **Step 3: Implement `reconnect.ts`.** Find the last `Reconnecting to `; no match → `null`. Take the text after the first `\n` that follows it, strip `/\x1b\[[0-9;?]*[A-Za-z]/g` and whitespace; anything left → `null`, otherwise `since ?? now`.

- [ ] **Step 4: Run** `npx vitest run test/reconnect.test.ts`. Expected: PASS.

- [ ] **Step 5: Write the failing pool test** in `test/terminalpool.test.ts`. Replace the `onPtyData: vi.fn()` stub with one that pushes the callback into a `dataListeners` array, then:

```ts
describe('reconnect state', () => {
  it('marks the terminal reconnecting and clears it when output resumes, notifying each change once', async () => {
    const { acquireTerminal, releaseTerminal } = await import('../src/renderer/src/dashboard/terminal/terminalpool')
    const entry = acquireTerminal('rc')
    const changed = vi.fn()
    entry.onReconnect.add(changed)
    const emit = (chunk: string): void => dataListeners.forEach((cb) => cb('rc', chunk))
    emit('Reconnecting to 12bcbe86…\r\n')
    emit('Reconnecting to 12bcbe86…\r\n')
    expect(entry.reconnectingSince).not.toBeNull()
    expect(changed).toHaveBeenCalledTimes(1)
    emit('> prompt')
    expect(entry.reconnectingSince).toBeNull()
    expect(changed).toHaveBeenCalledTimes(2)
    releaseTerminal('rc')
    vi.runAllTimers()
  })
})
```

The anonymous arrows in the test follow the existing test file's style; name them if the file's other tests do.

- [ ] **Step 6: Run** `npx vitest run test/terminalpool.test.ts`. Expected: FAIL (`onReconnect` undefined).

- [ ] **Step 7: Implement in `terminalpool.ts`.** Add both fields to `PooledTerminal` and to the entry literal in `acquireTerminal`. In `listen`, the `onPtyData` handler still writes the chunk, then computes `nextReconnectingSince(chunk, entry.reconnectingSince, Date.now())` and, when null-ness changes, stores it and runs `onReconnect` callbacks with `runCallback`. Store the value without notifying when only the timestamp would change (it never does, by the helper's contract).

- [ ] **Step 8: Run** `npx vitest run`. Expected: all tests pass.

---

### Task 2: Banner, Reconnect now and the 20 s fallback

**Files:**
- Modify: `src/renderer/src/dashboard/terminal/ClaudeTerminal.vue` (script, template, styles)

**Interfaces:**
- Consumes: `PooledTerminal.reconnectingSince`, `PooledTerminal.onReconnect`, `isReconnectStuck`, `RECONNECT_LIMIT_MS` from Task 1; existing `resumeHere()` and `window.api.closeTerminal(id)`.
- Produces: nothing used elsewhere.

- [ ] **Step 1: Add state.** `const isReconnecting = ref(shared.reconnectingSince !== null)` and a `reconnectTimer`.

- [ ] **Step 2: Add `const reattach = async (): Promise<void>`.** Return if `shared.reconnectingSince === null` (another instance already did it). Otherwise set `shared.reconnectingSince = null`, run `shared.onReconnect` callbacks, call `window.api.closeTerminal(props.sessionId)`, set `shared.isAttached = false`, then `await resumeHere()`.

- [ ] **Step 3: Add `const onReconnect = (): void`.** Set `isReconnecting` from `shared.reconnectingSince`; clear `reconnectTimer`; when reconnecting, start `setTimeout(reattach, RECONNECT_LIMIT_MS)`. Register it in `shared.onReconnect` next to `onAttach`, call it once after registering (covers a terminal adopted mid-reconnect), and in `onBeforeUnmount` delete it and clear the timer.

- [ ] **Step 4: Template.** Inside the terminal host's wrapper, when `isReconnecting && mode === 'attach'`, render an absolutely positioned bar at the top (no change to the host size, so no refit) with the banner copy and a `Reconnect now` button bound to `reattach`. Style it with the existing CSS variables used in this file.

- [ ] **Step 5: Run** `npx vitest run`, `npx vue-tsc --noEmit -p tsconfig.web.json` and `npm run lint`. Expected: no new failures.

- [ ] **Step 6: Verify in the running app.** The state comes only from real pty output, so verify with the real event: when the daemon next restarts (or the user agrees to `touch` `claude.exe`), the banner appears, the tab stays open, and either the CLI recovers (banner gone) or after 20 s Cockpit re-attaches. If no restart happens during the session, report this step as unverified.
