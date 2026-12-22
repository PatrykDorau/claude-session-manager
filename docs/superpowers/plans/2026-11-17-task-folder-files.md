# Task Folder Files Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show a Folder button and chips for the videos and images of the ticket's `Opis zadan` folder in the ticket header.

**Architecture:** A pure `mediaFiles` helper in `src/main/tasks.ts`, two IPCs (`task-files`, `open-task-file`) in `src/main/index.ts`, and the button and chips in `TicketView.vue`.

**Tech Stack:** Electron main, Vue 3, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-17-task-folder-files-design.md`

## Global Constraints

- Never commit and do not install. Named exports, named arrow functions, no comments, `is` prefix on booleans, smallest diff.
- Video extensions are `.webm`, `.mp4` and `.mov`; image extensions are `.png`, `.jpg`, `.jpeg` and `.gif`. At most 6 chips, then a `+N` chip.

## Review Focus

- A name with `..` or a path separator sent to `open-task-file` must open nothing.
- A ticket without a folder: no Folder button and no chips, and no error.
- A folder removed while the view is open: `task-files` returns null instead of throwing.

---

### Task 1: `mediaFiles`

**Files:** `src/main/tasks.ts`; test `test/tasks.test.ts`

**Interfaces:** `mediaFiles(names: string[]): { name: string; kind: 'video' | 'image' }[]`

- [ ] **Step 1: Write the failing tests** in `describe('mediaFiles')`:
  - `['b.png','repro.webm','plan.md','A.PNG','fix.mp4','x.mov','s.JPG','g.gif','c.jpeg']` gives the videos `fix.mp4`, `repro.webm`, `x.mov` and then the images `A.PNG`, `b.png`, `c.jpeg`, `g.gif`, `s.JPG`, each with its kind. Sorting uses `localeCompare` with `{ sensitivity: 'base' }`.
  - `['notes.txt']` gives `[]`.
- [ ] **Step 2: Run** `npx vitest run test/tasks.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `mediaFiles` in `tasks.ts`.
- [ ] **Step 4: Run** the same command. Expected: PASS.

### Task 2: IPC and UI

**Files:** `src/main/index.ts`, `src/preload/index.ts`, `src/preload/index.d.ts`, `src/renderer/src/dashboard/TicketView.vue`

- [ ] **Step 1: Implement.**
  - IPC handle `task-files(ticket)`: when `lastTasks[ticket]?.folder` is missing or does not exist, return `null`. Otherwise return `mediaFiles(readdirSync(folder))`, and return `null` if the read throws.
  - IPC `open-task-file(ticket, name)`: open `join(folder, name)` with `shell.openPath` only when `mediaFiles(readdirSync(folder))` includes `name`.
  - Preload: `getTaskFiles(ticket: string): Promise<{ name: string; kind: 'video' | 'image' }[] | null>` and `openTaskFile(ticket: string, name: string): void`.
  - `TicketView`:
    - `taskFiles` ref, loaded in the existing readiness watch;
    - in the header, when `taskFiles !== null`, a **Folder** button (`window.api.openTaskFolder(row.key)`) and up to 6 chips (label is the name without extension, ▶ before videos), then `+N` opening the folder.
- [ ] **Step 2: Run** `npx vue-tsc --noEmit -p tsconfig.web.json`, `npx tsc --noEmit -p tsconfig.node.json`, `npx vitest run` and `npm run build:win`. Expected: no errors, all pass, build exit code 0.
