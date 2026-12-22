# Session Restore & Split Terminal Layout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** No empty terminal tabs after a VS Code restart, one-click restore of the sessions open before VS Code closed or the laptop restarted, and Claude terminals opened into a top/bottom split on the right (the half with fewer sessions, tie → top).

**Architecture:** Pure modules for VS Code config editing (`vscodeconfig.ts`), pane choice (`pane.ts`) and the restore snapshot (`restore.ts`), tested in Vitest. `launcher.ts` gets a serial resume queue and a key parameter (F9/F10). `index.ts` wires them: snapshot updated on every scan, profile-aware key choice in the VS Code resume path, IPC for restore and for configuring VS Code. The renderer adds a restore bar and a "VS Code layout" section in Settings.

**Tech Stack:** Electron 39, Vue 3, TypeScript, Vitest, `jsonc-parser` 3.3.1 (new dependency).

**Spec:** `docs/superpowers/specs/2026-10-29-session-restore-and-layout-design.md`

## Global Constraints

- Layout `src/main` / `src/preload` / `src/renderer`; tests in `test/*.test.ts` import `../src/...`.
- Named exports only; new arrow functions are named consts; new booleans prefixed `is`; no comments; smallest diff; never commit.
- Write to VS Code config only on explicit click in Settings, after a preview, with a backup `<file>.bak-claude-sessions` written first; preserve comments and formatting (edit via `jsonc-parser` `modify` + `applyEdits`, formatting `{ insertSpaces: true, tabSize: 2 }`… use the file's detected indentation when possible).
- `settings.json` change: `"terminal.integrated.enablePersistentSessions": false`.
- Keybindings (exact):
  - `ctrl+alt+f9` → `runCommands` with `commands: [{ command: 'vscode.setEditorLayout', args: LAYOUT }, 'workbench.action.focusSecondEditorGroup', 'workbench.action.createTerminalEditor']`, `when: 'terminalProcessSupported'`
  - `ctrl+alt+f10` → same with `workbench.action.focusThirdEditorGroup`
  - `LAYOUT = { orientation: 0, groups: [{ size: 0.5 }, { size: 0.5, groups: [{ size: 0.5 }, { size: 0.5 }] }] }`
- Ours (replaceable without "conflict"): `ctrl+alt+f9` → `workbench.action.createTerminalEditorSide` (the old setup entry) and any entry equal to the two above.
- Profile of a folder: `%APPDATA%/Code/User/globalStorage/storage.json` → `profileAssociations.workspaces[<file URI>]`; `__default__profile__` or missing → `%APPDATA%/Code/User`, otherwise `%APPDATA%/Code/User/profiles/<id>`.
- Snapshot entry `{ id: string; projectPath: string; lastLiveAt: number }`; entries older than 3 days (`3 * 24 * 3600 * 1000` ms since `lastLiveAt`) are ignored.
- Restore and pane rule apply only to the VS Code terminal path (`reopenAndResume`); restore uses it regardless of `clickAction`.

## Review Focus

- `settings.json` / `keybindings.json` with comments, trailing commas, or missing file → edited without losing anything; missing file created. (Task 1 test)
- User's own different binding on `ctrl+alt+f9`/`f10` → status `conflict`, not silently overwritten. (Task 1 test)
- Two sessions of the same folder opened back to back (second starts before the first is live) → the second goes to the other half. (Task 2 test: pending placements count)
- VS Code closes window by window over several 2-s scans (window A at t, B at t+4 s) → all entries kept, because the last window closed within 10 s; a session closed on purpose while VS Code stays open is removed after 10 s. (Task 3 test)
- Restore while a session is already live, or the user clicks a session mid-restore → no duplicate, clicks wait in the queue. (Task 3 + Task 4 tests)

---

### Task 1: VS Code config — profile lookup, status, JSONC edits

**Files:**
- Create: `src/main/vscodeconfig.ts`
- Modify: `package.json` (dependency `"jsonc-parser": "3.3.1"`)
- Test: `test/vscodeconfig.test.ts`

**Interfaces:**
- Produces:
  - `type LayoutStatus = 'configured' | 'missing' | 'conflict'`
  - `profileDirFor(folder: string, storageJson: string, userDir: string): string` — folder → `file:///c%3A/...` URI the way VS Code writes it (lowercase drive, `encodeURIComponent` per segment, `/` separators), lookup case-insensitive.
  - `layoutStatus(settingsText: string | null, keybindingsText: string | null): LayoutStatus`
  - `applyLayoutConfig(settingsText: string | null, keybindingsText: string | null): { settings: string; keybindings: string }`
  - `KEYBINDINGS` constant (the two entries from Global Constraints).

- [ ] **Step 1: Tests** — `profileDirFor('C:\\Users\\A\\Desktop\\Projekty\\redcdn-portal-fo', JSON.stringify({ profileAssociations: { workspaces: { 'file:///c%3A/Users/A/Desktop/Projekty/redcdn-portal-fo': '3f07bd1' } } }), 'U')` → `join('U','profiles','3f07bd1')`; folder with `(KAN,freeTV)` in the path encodes to `%28KAN%2CfreeTV%29` and matches; `__default__profile__` and unknown folder → `'U'`. `layoutStatus(null, null)` → `missing`; after `applyLayoutConfig` → `configured`; keybindings with `{ key: 'ctrl+alt+f9', command: 'workbench.action.createTerminalEditorSide' }` → `missing` (ours, replaceable); with `{ key: 'ctrl+alt+f10', command: 'editor.action.foo' }` → `conflict`. `applyLayoutConfig('// c\n{ "a": 1, }', '[ // k\n ]')` keeps both comments and `"a": 1`, sets `terminal.integrated.enablePersistentSessions` to `false`, contains exactly one entry per key; applying twice is idempotent.
- [ ] **Step 2:** `npx vitest run test/vscodeconfig.test.ts` → FAIL. **Step 3:** `npm i jsonc-parser@3.3.1`, implement with `parse`/`modify`/`applyEdits`. **Step 4:** → PASS; `npm test` green.

### Task 2: Pane choice

**Files:** Create `src/main/pane.ts`; Test `test/pane.test.ts`

**Interfaces:**
- Produces: `type Pane = 'top' | 'bottom'`; `choosePane(folder: string, liveIds: string[], panes: Record<string, { pane: Pane; folder: string }>, pending: { pane: Pane; folder: string }[]): Pane` — counts entries of that folder (normalized via `normalizePath`) whose id is live, plus `pending` placements of the same folder; fewer wins, tie → `top`.

- [ ] **Step 1: Tests** — empty → `top`; one live top → `bottom`; one top + one bottom → `top`; top entry for a non-live id is ignored → `top`; entries of another folder ignored; `pending: [{ pane: 'top', folder }]` with no live → `bottom`.
- [ ] **Step 2:** FAIL. **Step 3:** implement. **Step 4:** PASS.

### Task 3: Restore snapshot

**Files:** Create `src/main/restore.ts`; Test `test/restore.test.ts`

**Interfaces:**
- Produces:
  - `interface SnapshotEntry { id: string; projectPath: string; lastLiveAt: number }`
  - `interface RestoreState { snapshot: SnapshotEntry[]; pendingRemoval: Record<string, number>; lastScanAt: number }`
  - `updateSnapshot(state: RestoreState, live: { id: string; projectPath: string }[], isAnyWindowOpen: boolean, now: number): RestoreState`
  - `restorable(snapshot: SnapshotEntry[], liveIds: string[], now: number): SnapshotEntry[]` — not live and `now - lastLiveAt <= 3 days`.
- Rule per scan (algorithm, not derivable from the signature):
  1. Every live session: upsert with `lastLiveAt = now`, delete from `pendingRemoval`.
  2. An entry that was live at the previous scan (`lastLiveAt === state.lastScanAt`) and is not live now: if `isAnyWindowOpen` → `pendingRemoval[id] = now`; otherwise keep it untouched.
  3. If `!isAnyWindowOpen` → clear `pendingRemoval` (whole VS Code closed: keep everything).
  4. Entries in `pendingRemoval` for ≥ 10 000 ms while `isAnyWindowOpen` → removed.
  5. Entries carried over from before a restart (not live at the previous scan) are never put into `pendingRemoval`.
  6. `lastScanAt = now`.

- [ ] **Step 1: Tests** — live session added with `lastLiveAt = now`; stops being live while its window and others stay open → after 10 s removed; all windows vanish over 3 scans (window A closes at t, B at t+4 s) → both kept; after a reboot (empty prev live, no windows) entries kept; one session reopened by hand after reboot → others still `restorable`; entry 4 days old → not `restorable`; live entry → not `restorable`.
- [ ] **Step 2:** FAIL. **Step 3:** implement. **Step 4:** PASS.

### Task 4: Launcher — key parameter and serial queue

**Files:** Modify `src/main/launcher.ts`; Test `test/launcher.test.ts`

**Interfaces:**
- Produces: `type ResumeKey = 'F9' | 'F10'`; `reopenAndResume(projectPath, id, ticket, key: ResumeKey = 'F9'): Promise<boolean>` sends `^%{F9}` / `^%{F10}`; `createSerialQueue(): <T>(job: () => Promise<T>) => Promise<T>`; module-level queue wraps every `reopenAndResume` call.

- [ ] **Step 1: Tests** — `createSerialQueue`: two jobs where the first resolves later still run in order and never overlap (track `isRunning` counter max 1); a rejected job does not block the next.
- [ ] **Step 2:** FAIL. **Step 3:** implement; `openInTerminal(needle, command, key)` puts `{${key}}` in the SendKeys string. **Step 4:** PASS.

### Task 5: Main wiring

**Files:** Modify `src/main/store.ts` (`pane: Record<string, { pane: Pane; folder: string }>` and `restore: RestoreState` with defaults `{}` / `{ snapshot: [], pendingRemoval: {}, lastScanAt: 0 }` in `loadState`), `src/main/index.ts`, `src/preload/index.ts`, `src/preload/index.d.ts`; Test `test/store.test.ts` (defaults for the new fields)

- In `pushSessions`: `updateSnapshot(...)` with live sessions and `isAnyWindowOpen = lockedFolders.length > 0` from `scanRaw`; save state only when it changed; send `restore-state` `{ count: restorable(...).length }`.
- VS Code path (`focusOrOpen` default / `terminal` / restore): `resumeKeyFor(s)` → read `storage.json`, `profileDirFor`, `layoutStatus` of that profile; `configured` → `choosePane` → `F9`/`F10` and record `appState.pane[s.id]`; else `F9`.
- IPC: `restore-sessions` (queue every restorable entry not live; successful ones removed from snapshot, failed ones stay + `notifyResumeFailed`), `dismiss-restore`, `vscode-layout-status` (sync, per used profile: `{ profileDir, status }[]`), `vscode-layout-apply` (backup + write for every used profile, returns statuses).
- [ ] **Step 1:** store default test → FAIL → implement → PASS. **Step 2:** `npm run typecheck` clean, `npm test` green.

### Task 6: UI

**Files:** Modify `src/renderer/src/App.vue` (restore bar above Tasks: "Restore N sessions from last work" + Restore / Dismiss), `src/renderer/src/components/SettingsPanel.vue` (section "VS Code layout": status per profile, button "Configure VS Code" with a confirm dialog listing files and changes, hint "Drag the bottom panel once — VS Code remembers its height per workspace")

- [ ] **Step 1:** implement. **Step 2:** typecheck + tests green. **Step 3:** screenshot via the Playwright driver with a scratch userData whose state has a 1-entry snapshot → bar visible; Settings section visible.

### Task 7: Verify in real VS Code

- [ ] **Step 1:** Apply config from the dev app (backup is written). Confirm with the user before this step — it changes their VS Code profiles.
- [ ] **Step 2:** In VS Code press Ctrl+Alt+F9 then Ctrl+Alt+F10: terminal opens right-top, then right-bottom. If reversed, swap `focusSecondEditorGroup`/`focusThirdEditorGroup` in `KEYBINDINGS`, re-test.
- [ ] **Step 3:** Open two sessions from the app in one project → top then bottom. Close VS Code, reopen → no empty terminal tabs; app shows the restore bar; Restore → both sessions back, named by ticket.
