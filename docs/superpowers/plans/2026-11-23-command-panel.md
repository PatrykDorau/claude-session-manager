# Command Panel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the Orchestrator page into a command panel: a list of all live sessions, a grid of pinned live terminals with a task top bar, and adopting hand-started sessions into the orchestrator.

**Architecture:** The pure helpers live in `src/main/orchestrator.ts` (adopt) and `src/renderer/src/dashboard/commandpanel.ts` (rows, pins, grid size). `OrchestratorView.vue` is rebuilt on top of them, and a new `PanelCell.vue` wraps `ClaudeTerminal` with the top bar.

**Tech Stack:** Electron, Vue 3 `<script setup>`, vitest.

**Spec:** docs/superpowers/specs/2026-11-23-command-panel-design.md

## Global Constraints

- Named exports only. Every arrow function is assigned to a const. No code comments. Booleans start with `is`. Keep the diff small.
- Pins are kept in `localStorage` under key `orch.pinned`. Every read and write is wrapped in try/catch.
- The grid has 1 column for 1 window, 2 columns for 2–4 windows and 3 columns for 5 or more.

## Review Focus

- A session continued by `/clear` (`continuedAs`) keeps its pin and its grid place.
- Adopting a session that a job already owns does nothing.
- A pinned session that is no longer live leaves the grid without losing its pin.
- The same session must not be mounted twice: the terminal pool has one element per session.

---

### Task 1: Adopt a session into the orchestrator

**Files:**
- Modify: `src/main/orchestrator.ts`, `src/main/index.ts`, `src/preload/index.ts`, `src/preload/index.d.ts`
- Test: `test/orchestrator.test.ts`

**Interfaces:**
- Produces: `adoptJob(session: { id: string; ticket: string | null; name: string | null; repo: string | null; title: string }, now: number): Job`
- Produces: `isAdopted(jobs: Job[], sessionId: string): boolean`
- Produces: the IPC `orchestrator-adopt` (sessionId). The preload exposes `adoptSession(sessionId): Promise<void>`.

- [ ] Test `adoptJob`:
  - kind `ticket`, key = ticket, or name, or `id.slice(0, 8)`;
  - state `working`, autonomy `manual`, `sessionId` set;
  - log `adopted`;
  - id from `jobId('ticket', key)`.
- [ ] Test `isAdopted`: true when a job's `sessionId` matches.
- [ ] Run both and watch them fail. Implement them, then watch them pass.
- [ ] Wire the IPC in `index.ts`:
  - find the session in `lastSessions`;
  - skip it when it is not live, already adopted, or when a job with the same id exists;
  - `setJobs([...jobs, adoptJob(...)])`, with the title from the Jira task title when it is known, else `firstPrompt`.
- [ ] Add `adoptSession` to the preload and its type.

### Task 2: Panel helpers

**Files:**
- Create: `src/renderer/src/dashboard/commandpanel.ts`
- Test: `test/commandpanel.test.ts`

**Interfaces:**
- Produces: `panelSessions(sessions: Session[]): Session[]`. It keeps live sessions only and orders them waiting/checkout, then working, then idle, newest `lastActive` first within each group.
- Produces: `followPin(id: string, sessions: Session[]): Session | null`. It walks the `continuedAs` chain, at most 10 hops, to the newest session and returns it only when it is live.
- Produces: `pinnedSessions(pins: string[], sessions: Session[]): Session[]`. It maps each pin through `followPin`, drops nulls and removes duplicates by id.
- Produces: `togglePin(pins: string[], id: string): string[]`.
- Produces: `gridColumns(count: number): number`. It returns 1 for 0–1, 2 for 2–4 and 3 for 5 or more.
- Produces: `PIN_KEY = 'orch.pinned'`.

- [ ] Write a test for each function, covering a continued session, a dead pin and duplicate pins.
- [ ] Run them and watch them fail. Implement, then watch them pass.

### Task 3: Command panel view

**Files:**
- Create: `src/renderer/src/dashboard/PanelCell.vue`
- Modify: `src/renderer/src/dashboard/OrchestratorView.vue`, `src/renderer/src/dashboard/DashboardApp.vue` (props and events only)

**Interfaces:**
- Consumes: Task 1 `adoptSession`, Task 2 helpers, `ClaudeTerminal` (`sessionId`, `projectName`), `ContextChip` (`session`, `mode`).
- `PanelCell` props: `session: Session`, `title: string`, `jiraStatus: string | null`, `job: Job | null`. Emits: `open-task`, `unpin`.
- `OrchestratorView` emits `open-task` (session), which DashboardApp maps to its existing ticket/MR open path. It keeps `open` for jobs.

- [ ] Rebuild `OrchestratorView`:
  - the header with counts and "Start jobs…";
  - the left list from `panelSessions`, with row actions pin, open, adopt / autonomy / release, and stop (`closeSession`);
  - the jobs without a live session listed below;
  - the grid of `pinnedSessions` with `grid-template-columns: repeat(gridColumns(n), 1fr)`.
- [ ] `PanelCell`: a top bar with the key link, title, Jira status, status pill, `ContextChip`, the autonomy when a job owns the session, and unpin; `ClaudeTerminal` below fills the cell.
- [ ] Run `npm run typecheck` and the full `npx vitest run`.
