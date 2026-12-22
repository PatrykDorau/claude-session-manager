# MR list marks and filter, file tabs — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The MR list gets a "< 2 approvals" filter and merged / approved-by-me marks. The code view gets a tab bar of open files that keeps each file's line and scroll position.

**Architecture:** `MrItem` gains `state`, read from GitLab. Pure helpers in `mrs.ts` handle the filter, the marks and the merged-last order. The tabs are a pure `codetabs.ts` state machine that `CodeView.vue` calls around its existing `open()`.

**Tech Stack:** Electron main (TypeScript), Vue 3 `<script setup>`, CodeMirror 6, vitest.

**Spec:** `docs/superpowers/specs/2026-11-23-mr-marks-and-code-tabs-design.md`

## Global Constraints

- Code style (CLAUDE.md): named exports only; every arrow function assigned to a `const`; no comments in code; booleans start with `is`; smallest diff.
- No commits. The user commits.
- Approval threshold: `approvals < 2`. Tab limit: `12`.

## Review Focus

- An MR whose approvals are not loaded yet has `approvals: 0` and would always pass the "< 2 approvals" filter. Accept this; the filter label says "< 2 approvals". No test.
- Opening a file that fails (read error) must not add a tab. Task 2: `CodeView` adds the tab only after `open()` returns `true`.
- Closing the active tab must switch to a neighbouring tab, not leave an empty editor. Tested in Task 2.
- With unsaved edits, switching tabs goes through `open()` and its existing discard confirm. If the user cancels, the active tab must not change. Task 2: switch only when `open()` returns `true`.
- Two tabs for the same path must never exist. Tested in Task 2.

---

### Task 1: MR state, "< 2 approvals" filter, merged and approved-by-me marks

**Files:**
- Modify: `src/renderer/src/types.ts` (`MrItem` gets `state: 'opened' | 'merged' | 'closed'`)
- Modify: `src/main/gitlab.ts` (`mrItem` reads `t.state`; anything else → `'opened'`)
- Modify: `src/renderer/src/dashboard/mrs.ts`, `src/renderer/src/dashboard/MrList.vue`
- Test: `test/gitlab.test.ts`, `test/mrs.test.ts`, plus any fixture that builds a full `MrItem`/`MrRow` and now needs `state`

**Interfaces:**
- Produces in `mrs.ts`:
  ```ts
  export const APPROVALS_NEEDED = 2
  export type MrMark = 'merged' | 'approved' | null
  export const mrMark = (row: MrRow): MrMark
  export const mergedLast = (rows: MrRow[]): MrRow[]
  ```
  - `MrFilter` gets `isFewApprovalsOnly?: boolean`. When it is true, `filterMrs` keeps rows with `approvals < APPROVALS_NEEDED`.
  - `mrMark` returns `'merged'` when `state === 'merged'`, `'approved'` when `review === 'approved'` or `isApprovedByMe`, else `null`. Merged wins.

- [ ] **Step 1: Write the failing tests.**
  - `parseReviewMrs([{ ..., state: 'merged' }])[0].state === 'merged'`; a missing state gives `'opened'`.
  - `filterMrs` with `isFewApprovalsOnly` keeps approvals 0 and 1 and drops 2.
  - `mrMark` covers merged, approved by `review`, approved by `isApprovedByMe`, merged winning over approved, and `null`.
  - `mergedLast` moves merged rows to the end and keeps the rest of the order stable.
- [ ] **Step 2: Run** `npx vitest run test/gitlab.test.ts test/mrs.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - In MrList:
    - add the checkbox `< 2 approvals`, stored under `dash.fewApprovalsMrs` with `readFlag`/`writeSize`;
    - pass `isFewApprovalsOnly` to `filterMrs`;
    - apply `mergedLast` inside `orderGroup` after the existing ordering.
  - On a tile with `mrMark(r)`:
    - add the class `mark-merged` or `mark-approved`, which sets a 1px frame in `#a371f7` (merged) or `#3dd68c` (approved);
    - add an icon and a badge to the meta row: `merged` with the `pr` icon, or `approved by me` with the `check` icon.
- [ ] **Step 4: Run** `npx vitest run`, `npm run typecheck`. Expected: all PASS, typecheck 0.

### Task 2: File tabs in the code view

**Files:**
- Create: `src/renderer/src/dashboard/codetabs.ts`
- Modify: `src/renderer/src/dashboard/CodeView.vue` (tab bar above `<div ref="host" class="editor">` ~line 1640; hook into `open()` ~915)
- Test: `test/codetabs.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface CodeTab { path: string; line: number; scrollTop: number; usedAt: number }
  export const TAB_LIMIT = 12
  export const openTab = (tabs: CodeTab[], path: string, now: number): CodeTab[]
  export const rememberTab = (tabs: CodeTab[], path: string, line: number, scrollTop: number): CodeTab[]
  export const closeTab = (tabs: CodeTab[], path: string): { tabs: CodeTab[]; next: string | null }
  ```
  - `openTab` adds the path or bumps its `usedAt`. Above `TAB_LIMIT` it drops the least recently used tab, never the one just opened. Order stays in insertion order.
  - `closeTab` returns the neighbour to show: the next tab, else the previous one, else `null`.

- [ ] **Step 1: Write the failing tests:**
  - opening the same path twice keeps one tab;
  - the 13th open drops the oldest `usedAt` and keeps the new one;
  - `rememberTab` updates only that tab;
  - closing the middle tab gives the next tab, closing the last gives the previous, closing the only tab gives `null`.
- [ ] **Step 2: Run** `npx vitest run test/codetabs.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `codetabs.ts`, then wire it into CodeView.
  - `tabs = ref<CodeTab[]>([])`.
  - Before every `open()` of another path, call `rememberTab` for the current path with the cursor line and `scrollDOM.scrollTop`.
  - After `open()` returns `true`, call `openTab`. When the tab had a stored line, restore it with `goToLine` and the stored `scrollTop`.
  - The bar shows one button per tab, labelled with the file name and with the path as its title. The active tab is highlighted. It has a `×` button, and a middle click (`@auxclick` with `button === 1`) also closes.
  - Clicking a tab calls `open(path)`, so it goes through the unsaved-changes confirm.
  - Closing the active tab opens `closeTab(...).next`.
  - Reset `tabs` when the diff source or `cwd` changes. Use the same watcher that already reloads the file list.
- [ ] **Step 4: Run** `npx vitest run`, `npm run typecheck`. Expected: all PASS, typecheck 0.
