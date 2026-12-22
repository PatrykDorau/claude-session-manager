# Ready for MR Checklist Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show a "Ready for MR" chip and checklist on tickets without an MR, with a Create MR button that asks Claude to open the draft MR.

**Architecture:** A pure `readiness()` in `src/renderer/src/dashboard/readiness.ts`, a `ticket-readiness` IPC returning handoff and last commit times, and a chip with a popover in `TicketView.vue`.

**Tech Stack:** Vue 3, Electron main, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-17-ready-for-mr-checklist-design.md`

## Global Constraints

- Never commit and do not install. Named exports, named arrow functions, no comments, `is` prefix on booleans, smallest diff.
- The button text is exact: `To moja wyraźna prośba o utworzenie MR: przygotuj tytuł i opis (browser-verify mr) i utwórz draft MR przez gitlab.js mr create dla {ticket}. Nie publikuj niczego poza tym MR.`

## Review Focus

- Double click on Create MR: only one prompt is sent.
- The chip must disappear once an MR exists (`mr` or `ticketMr` set).
- A worktree that is not a git repository: `lastCommitAt` is null and the handoff item is judged on existence only.

---

### Task 1: `readiness` helper

**Files:** create `src/renderer/src/dashboard/readiness.ts`; test `test/readiness.test.ts`

**Interfaces:** `readiness(reached: Stage[], times: { handoffAt: number | null; lastCommitAt: number | null }): { items: { id: string; label: string; isDone: boolean }[]; done: number; total: number }`, and `CREATE_MR_PROMPT: string` (the exact text above with `{ticket}`).

- [ ] **Step 1: Write the failing tests.**
  - All six stages reached and `handoffAt: 20, lastCommitAt: 10` → `done: 7, total: 7`, item ids in the order `repro`, `plan`, `impl`, `verify`, `qa`, `review`, `handoff`.
  - Nothing reached and `handoffAt: null` → `done: 0`.
  - `handoffAt: 5, lastCommitAt: 10` → handoff not done.
  - `handoffAt: 5, lastCommitAt: null` → handoff done.
- [ ] **Step 2: Run** `npx vitest run test/readiness.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Labels come from `STAGE_LABEL`; the handoff item's label is "Handoff up to date".
- [ ] **Step 4: Run** the same command. Expected: PASS.

### Task 2: IPC and UI

**Files:** `src/main/index.ts`, `src/preload/index.ts`, `src/preload/index.d.ts`, `src/renderer/src/dashboard/TicketView.vue`, `DashboardApp.vue`

- [ ] **Step 1: Implement.**
  - IPC `ticket-readiness(key, cwd)` → `{ handoffAt, lastCommitAt }`. `lastCommitAt` comes from `runGit(cwd, ['log', '-1', '--format=%ct'])` × 1000, or null; use the existing git helper.
  - Preload: `getTicketReadiness(key: string, cwd: string | null)`.
  - `TicketView` gets a new prop `reached: Stage[]`, passed by `DashboardApp` from `tasks[selectedRow.key]?.reached ?? []`.
  - `TicketView` loads the times on mount and whenever `reached` or the uncommitted count changes.
  - The chip "Ready for MR d/t" shows only when there is no `mr` and no `ticketMr`. Its popover lists the items with ✓ / ○. **Create MR** fills `CREATE_MR_PROMPT` with the key and sends it through `sendPrompt`. It is disabled while sending or when `mode !== 'attach'`, with the QuickActions hint wording. With open items it first shows the open items and a **Create anyway** button.
- [ ] **Step 2: Run** `npx vue-tsc --noEmit -p tsconfig.web.json`, `npx tsc --noEmit -p tsconfig.node.json`, `npx vitest run` and `npm run build:win`. Expected: no new errors, all pass, build exit code 0.
