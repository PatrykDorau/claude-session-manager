# Close Finished Sessions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A "Close finished sessions (N)" button in the Tasks header that, after a confirmation list with checkboxes, ends the live Claude sessions whose Jira ticket is Done / Internal testing / Waiting for internal release and closes their VS Code terminal tabs.

**Architecture:** Pure selection and process-chain logic in a new `src/main/closing.ts` (unit tested). `index.ts` wires it: reads `~/.claude/sessions/<pid>.json`, lists processes via one PowerShell CIM call, kills with `taskkill`, drops the ids from the restore snapshot. The renderer gets a candidate list over IPC and shows a small dialog component.

**Tech Stack:** Electron 39, Vue 3, TypeScript, Vitest, PowerShell / taskkill on Windows.

**Spec:** `docs/superpowers/specs/2026-10-29-close-done-sessions-design.md`

## Global Constraints

- Statuses that qualify: `Done`, `Internal testing`, `Waiting for internal release`, compared case-insensitive and trimmed. The "Jira done statuses" setting is not used.
- Only `isLive` sessions, not `bg`, with a `ticket`.
- Named exports, named arrow functions for new code, `is`-prefixed booleans, no comments, smallest diff.
- Never kill a pid whose process image is not `claude.exe`; ancestors are killed only while their image is a shell: `powershell.exe`, `pwsh.exe`, `bash.exe`, `cmd.exe`, `sh.exe`.
- No `git commit` — the user's rule; leave changes in the working tree.
- Writing the user's VS Code profiles again (fallback 1 only) needs the user's confirmation first.

## Review Focus

- A pid in `~/.claude/sessions` reused by another process → must not be killed (image check). Test in Task 2.
- Two sessions sharing one shell chain (nested claude) → each pid listed once. Test in Task 2.
- Session no longer live or ticket status changed between opening the dialog and confirming → skipped. Test in Task 2 (`closeCandidates` re-run on confirm).
- A session file whose JSON is malformed → ignored, others still closed. Test in Task 2.
- Closed ids must not come back via the Restore bar. Test in Task 3.

---

### Task 1: Spike — does the tab close?

**Files:** none (throwaway, in scratchpad).

- [ ] **Step 1:** In a real VS Code window, open a session with Ctrl+Alt+F9 (resume file containing `claude`). Find its pid in `~/.claude/sessions/*.json`.
- [ ] **Step 2:** Run `taskkill /PID <claude pid> /T /F`, then `taskkill /PID <parent shell pid> /F`.
- Expected: the tab disappears. If it stays with "terminated with exit code", try fallback 1 from the spec (resume script without `-NoExit`, i.e. `-Command` that runs the file and then `exit`) and repeat.
- [ ] **Step 3:** Report the result to the user before Task 2. Ledger a ruling with the chosen mechanism. If fallback 1 is needed, `RESUME_SHELL` args change and the previous binding is added to `isOurs` next to `LEGACY` (test: old binding counts as ours → status `missing`, not `conflict`), then ask the user before re-applying profiles.

### Task 2: Selection and kill chain (`src/main/closing.ts`)

**Files:**
- Create: `src/main/closing.ts`
- Test: `test/closing.test.ts`

**Interfaces:**
- Produces:
  - `export interface CloseCandidate { id: string; ticket: string; title: string; projectName: string; status: Status }`
  - `export const isFinishedStatus = (status: string | null | undefined): boolean`
  - `export const closeCandidates = (sessions: Session[], titles: Record<string, string | null>): CloseCandidate[]` — title is the Jira title, else `firstPrompt`, else `''`; sorted by ticket.
  - `export const parseSessionFile = (text: string): { pid: number; sessionId: string } | null`
  - `export interface ProcInfo { pid: number; parentPid: number; name: string }`
  - `export const killChain = (claudePid: number, procs: ProcInfo[]): number[]` — `[]` if the pid is missing or not `claude.exe`; otherwise `[claudePid, ...ancestor shells]` walking up while the name (lowercased) is in the shell list.

- [ ] **Step 1: Write the failing tests**

```ts
describe('isFinishedStatus', () => {
  it('accepts the three statuses in any case', () => {
    expect(['Done', 'internal testing', ' Waiting for internal release '].every(isFinishedStatus)).toBe(true)
  })
  it('rejects others', () => {
    expect(['Accepted', 'Closed', 'To Release', 'User Acceptance Testing', null].some(isFinishedStatus)).toBe(false)
  })
})
describe('closeCandidates', () => {
  it('keeps live, non-bg sessions with a finished ticket', () => {
    // sessions: live Done (kept), live In Progress, closed Done, bg Done, live Done without ticket
    expect(closeCandidates(list, { 'A-1': 'Fix' }).map((c) => c.id)).toEqual(['s1'])
  })
  it('falls back to the first prompt for the title and carries the status', () => { ... })
})
describe('parseSessionFile', () => {
  it('reads pid and sessionId', ...)
  it('returns null for malformed JSON or missing fields', ...)
})
describe('killChain', () => {
  it('walks up shells and stops at Code.exe', () => {
    const procs = [p(10, 9, 'claude.exe'), p(9, 8, 'powershell.exe'), p(8, 7, 'pwsh.exe'), p(7, 1, 'Code.exe')]
    expect(killChain(10, procs)).toEqual([10, 9, 8])
  })
  it('returns nothing for a reused pid that is not claude', () => {
    expect(killChain(10, [p(10, 9, 'node.exe')])).toEqual([])
  })
  it('returns nothing for an unknown pid', ...)
})
```

- [ ] **Step 2:** Run `npx vitest run test/closing.test.ts` — Expected: FAIL, module not found.
- [ ] **Step 3:** Implement `src/main/closing.ts` with the interfaces above.
- [ ] **Step 4:** Run `npx vitest run test/closing.test.ts` — Expected: PASS. Then `npx vitest run` — all pass.

### Task 3: Forget closed sessions in restore (`src/main/restore.ts`)

**Files:**
- Modify: `src/main/restore.ts`
- Test: `test/restore.test.ts`

**Interfaces:**
- Produces: `export const forgetSessions = (state: RestoreState, ids: string[]): RestoreState` — drops those ids from `snapshot` and `pendingRemoval`, keeps `lastScanAt`.

- [ ] **Step 1:** Test `forgetSessions drops closed ids from snapshot and pending`: state with a, b in snapshot and `pendingRemoval: { a: T }` → after `forgetSessions(state, ['a'])` snapshot ids `['b']`, pendingRemoval `{}`; then `restorable(out.snapshot, [], T)` has no `a`.
- [ ] **Step 2:** Run — Expected: FAIL (`forgetSessions` not exported).
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx vitest run` — all pass.

### Task 4: Main-process wiring (`src/main/index.ts`, `src/preload/*`)

**Files:**
- Modify: `src/main/index.ts`, `src/preload/index.ts`, `src/preload/index.d.ts`

**Interfaces:**
- Consumes: Task 2 and Task 3 exports, `sessionsDir()`, `lastSessions`, `appState.jira[ticket].title`, `saveState`.
- Produces (preload `window.api`):
  - `onCloseCandidates(cb: (list: CloseCandidate[]) => void): void` — main sends `close-candidates` from `pushSessions` with the current list (renderer uses its length for N and the list for the dialog).
  - `closeSessions(ids: string[]): Promise<string[]>` — `ipcRenderer.invoke('close-sessions', ids)`; resolves to the tickets that could not be closed.
- Main `close-sessions` handler:
  1. Recompute `closeCandidates(lastSessions, titles)`, keep only requested ids that are still candidates.
  2. Read every `*.json` in `sessionsDir()` with `parseSessionFile`; map sessionId → pid.
  3. One PowerShell call: `Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name | ConvertTo-Json -Compress` → `ProcInfo[]`.
  4. Per id: `killChain`; empty → failed. Else `taskkill /PID <claude> /T /F`, then `taskkill /PID <shell> /F` for each remaining pid.
  5. `appState.restore = forgetSessions(appState.restore, closedIds)`, save, `void pushSessions()`.
  6. If anything failed, show one notification naming the tickets (same notification helper `resumeOrNotify` uses).
- [ ] **Step 1:** Implement; `npm run typecheck` — Expected: clean.
- [ ] **Step 2:** `npx vitest run` — all pass.

### Task 5: Button and dialog (renderer)

**Files:**
- Create: `src/renderer/src/components/CloseFinishedDialog.vue`
- Modify: `src/renderer/src/App.vue` (Tasks `.shead` and state), `src/renderer/src/types.ts` (`CloseCandidate` type mirrored like `VscodeProfile`)

- Button text `Close finished sessions ({{ n }})` inside the Tasks header, `@click.stop`, shown only when n > 0, styled like `.restore button`.
- Dialog: title "Close finished sessions", one row per candidate: checkbox (checked by default), ticket, title, project name; rows with status `working` show a "working" badge, `waiting` shows "waiting for you". Buttons "Close N" (disabled at 0 checked) and "Cancel". The list is frozen when the dialog opens.
- [ ] **Step 1:** Implement; `npm run typecheck` — clean.
- [ ] **Step 2:** Screenshot with the Playwright driver (`scratchpad/drv/shot.mjs`) using fake candidates; check button and dialog render, then remove any fake data.

### Task 6: Real check and install

- [ ] **Step 1:** `npm run build:win`, kill `claude-session-switcher`, install `/S`, start.
- [ ] **Step 2:** User checks: N matches finished tickets, unticked session survives, ticked ones vanish with their tabs, Restore bar does not offer them.
