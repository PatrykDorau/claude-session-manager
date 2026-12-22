# MRs Approved By Me Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show merge requests the user has approved in their own "Approved by me" group at the bottom of the "To review" list, and move them back to "New changes since your review" when commits land after a Cockpit approve.

**Architecture:** The main process already fetches `/approvals` per MR in `withApprovals` (`src/main/gitlab.ts`). It additionally derives `isApprovedByMe` from `approved_by[].user.name`. A new pure helper decides the `approved` review state from that flag, the head SHA and the SHA stored at approve time (`appState.approvedMrs`). The renderer adds the new state to its group order, labels and the "Not reviewed" filter.

**Tech Stack:** Electron main process (TypeScript), Vue 3 renderer, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-17-mr-approved-by-me-design.md`

## Global Constraints

- Never commit. Leave every change in the working tree; the user commits.
- Named exports only; every arrow function assigned to a named `const`.
- No comments in new code.
- Booleans get an `is` prefix (`isApprovedByMe`).
- Smallest diff: do not reformat or rename untouched code.
- The user's identity is compared by GitLab display name, the same `me` value already used for `author` (`gitlabMe`).
- Checks: `npx vitest run`, `npx vue-tsc --noEmit -p tsconfig.web.json`, `npx tsc --noEmit -p tsconfig.node.json` (pre-existing TS6307 errors are ignored).

## Review Focus

- `me` is `null` (GitLab user not loaded yet): no MR may be marked approved; `isApprovedBy(json, null)` returns `false`.
- `approved_by` entries without a `user` object or without `name`: they are skipped, never matched.
- Cached approvals: when an MR's `updatedAt` is unchanged, the cached entry must also return `isApprovedByMe`, not only the count.
- Unapprove clicked in Cockpit: the stored approve SHA is removed, so a later re-approve in GitLab is not compared against a stale SHA.
- Approve that fails in GitLab (error returned): no approve SHA is stored.

---

### Task 1: Detect and classify "approved by me" in the main process

**Files:**
- Modify: `src/renderer/src/types.ts` (`MrItem`, `MrReviewState`)
- Modify: `src/main/gitlab.ts` (`mrItem` default, `withApprovals`, `enrichMrs`, `REVIEW_ORDER`, new helpers)
- Modify: `src/main/store.ts` (state field `approvedMrs`, default, load)
- Modify: `src/main/index.ts` (`myMrs()` around line 663, `mr-action` handler around line 2884)
- Test: `test/gitlab.test.ts`, `test/store.test.ts`

**Interfaces:**
- Produces:
  - `MrItem.isApprovedByMe: boolean` (default `false` in `mrItem`).
  - `MrReviewState = 'new-changes' | 'not-reviewed' | 'reviewed' | 'approved'`.
  - `isApprovedBy(json: unknown, me: string | null): boolean` exported from `src/main/gitlab.ts`.
  - `approvalState(sha: string, isApprovedByMe: boolean, approvedSha: string | undefined): MrReviewState | null` exported from `src/main/gitlab.ts`.
  - `AppState.approvedMrs: Record<string, string>` in `src/main/store.ts`.

- [ ] **Step 1: Write the failing tests**

In `test/gitlab.test.ts`, import `isApprovedBy` and `approvalState`, and add:

```ts
describe('isApprovedBy', () => {
  it('matches the current user by name', () => {
    expect(isApprovedBy({ approved_by: [{ user: { name: 'Ann' } }, { user: { name: 'Bob' } }] }, 'Bob')).toBe(true)
    expect(isApprovedBy({ approved_by: [{ user: { name: 'Ann' } }] }, 'Bob')).toBe(false)
  })
  it('is false without a known user or a usable list', () => {
    expect(isApprovedBy({ approved_by: [{ user: { name: 'Bob' } }] }, null)).toBe(false)
    expect(isApprovedBy({ approved_by: [{}, { user: {} }] }, 'Bob')).toBe(false)
    expect(isApprovedBy(null, 'Bob')).toBe(false)
  })
})

describe('approvalState', () => {
  it('is null when I have not approved', () => {
    expect(approvalState('a', false, 'a')).toBeNull()
  })
  it('is approved without a stored sha or when the head is unchanged', () => {
    expect(approvalState('a', true, undefined)).toBe('approved')
    expect(approvalState('a', true, 'a')).toBe('approved')
  })
  it('is new-changes when commits landed after my approve', () => {
    expect(approvalState('b', true, 'a')).toBe('new-changes')
  })
})
```

In the existing `sortMrs` tests (or a new `it`), assert an `approved` row sorts after a `reviewed` row.

In `test/store.test.ts`: add `approvedMrs: {}` to the default-state object at line 36, and next to the `reviewedMrs` load test (line 260) assert `load({ approvedMrs: { '7!1': 'abc', '7!2': 3 } }).approvedMrs` equals `{ '7!1': 'abc' }` and that a missing field loads as `{}`.

- [ ] **Step 2: Run the tests and see them fail**

Run: `npx vitest run test/gitlab.test.ts test/store.test.ts`
Expected: FAIL, because `isApprovedBy` / `approvalState` are not exported and `approvedMrs` is missing.

- [ ] **Step 3: Implement**

- `types.ts`: add `isApprovedByMe: boolean` to `MrItem` after `approvals`; add `'approved'` to `MrReviewState`.
- `gitlab.ts`:
  - `mrItem` gets `isApprovedByMe: false`.
  - `isApprovedBy` reads `approved_by[].user.name` and returns `false` for `me === null`.
  - `approvalState` follows the spec rules: not approved → `null`; approved and (`approvedSha` undefined or equal to `sha`) → `'approved'`; otherwise `'new-changes'`.
  - `REVIEW_ORDER` gets `approved: 3`.
  - `withApprovals(base, token, items, me)` takes `me`, caches `{ at, count, isApprovedByMe }`, and returns `isApprovedByMe` on both the cached and the fetched path.
  - `enrichMrs` passes `me` through.
- `store.ts`: `approvedMrs: Record<string, string>` in the state type, `{}` default, loaded with `stringMap(o.approvedMrs)` like `reviewedMrs`.
- `index.ts`:
  - In `myMrs()`: `review: approvalState(m.sha, m.isApprovedByMe, appState.approvedMrs[m.key]) ?? reviewState(m.sha, appState.reviewedMrs[m.key])`.
  - In `mr-action`, after `runMrAction` returns no error: on `approve` set `approvedMrs[key] = found.mr.sha`; on `unapprove` delete `approvedMrs[key]`. Then `saveState(statePath, appState)`, before the existing `refreshMyMrs()`.

- [ ] **Step 4: Run the tests and see them pass**

Run: `npx vitest run test/gitlab.test.ts test/store.test.ts`
Expected: PASS.

Run: `npx tsc --noEmit -p tsconfig.node.json`
Expected: no new errors besides the existing TS6307.

- [ ] **Step 5: Leave the changes uncommitted**

---

### Task 2: Show the "Approved by me" group in the MR list

**Files:**
- Modify: `src/renderer/src/dashboard/mrs.ts` (`GROUP_ORDER`, `LABELS`, `filterMrs`)
- Modify: `src/renderer/src/dashboard/MrList.vue` (`GROUP_TITLE`, line 49)
- Test: `test/mrs.test.ts`

**Interfaces:**
- Consumes: `MrReviewState` including `'approved'` and `MrItem.isApprovedByMe` from Task 1.

- [ ] **Step 1: Write the failing tests**

In `test/mrs.test.ts`:
- `reviewLabel('approved')` equals `{ label: 'approved by me', color: '#3dd68c' }`.
- `groupMrs` with rows in states `approved`, `reviewed` and `not-reviewed` returns the states in the order `['not-reviewed', 'reviewed', 'approved']`.
- `filterMrs` with `isUnreviewedOnly: true` hides an `approved` row as well as a `reviewed` one.
- Add `isApprovedByMe: false` to any `MrRow` fixture the type checker now requires.

- [ ] **Step 2: Run the tests and see them fail**

Run: `npx vitest run test/mrs.test.ts`
Expected: FAIL on the new `approved` cases.

- [ ] **Step 3: Implement**

- `mrs.ts`:
  - `GROUP_ORDER` becomes `['new-changes', 'not-reviewed', 'reviewed', 'approved']`.
  - `LABELS.approved = { label: 'approved by me', color: '#3dd68c' }`.
  - The filter condition becomes `(!f.isUnreviewedOnly || (r.review !== 'reviewed' && r.review !== 'approved'))`.
- `MrList.vue`: add `approved: 'Approved by me'` to `GROUP_TITLE`.

- [ ] **Step 4: Run all checks**

Run: `npx vitest run`
Expected: all tests pass.

Run: `npx vue-tsc --noEmit -p tsconfig.web.json`
Expected: no errors.

- [ ] **Step 5: Build, install and check in the app**

Build and install with the command from `docs/superpowers/handoff.md`, using a unique log name. Then, in "Merge requests" → "To review":
- an MR you approved shows under "Approved by me";
- approving another MR from Cockpit moves it there after the refresh;
- unapproving moves it back.

Leave the changes uncommitted.
