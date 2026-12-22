# Handoff: Claude Cockpit

- **Repo:** `C:\Users\ASSET-17300\Desktop\Projekty\claude-session-switcher`
- **Branch:** `feat/session-restore-layout`
- **Version:** 1.5.7
- **Last pushed commit:** `642597e`

All MR review work is uncommitted on top of `642597e`: draft notes, inline comments, resolve, edit, title and description, the server tab, limits in the sidebar, comment navigation, the version popup, merge to "Waiting for internal release", test cases to Jira, session takeover, the Claude panel in Overview, and the ticket's merged-MR chip. Commit only when the user asks.

## Next task

Implement `docs/superpowers/specs/2026-11-16-context-economy-and-outer-loop-design.md`, in the order its last section gives. The user approved the three parts and chose `handoff.md` over fork-and-compact. Start with writing-plans.

## How to work here

- **Build and install after each change.** Run it in one PowerShell call, with a unique log name each time. Never run two builds at once.

```
$log = "$env:TEMP\cockpit-build-N.log"; npm run build:win *> $log; if ($LASTEXITCODE -ne 0) { Get-Content $log -Tail 30; exit 1 }; Get-Process claude-cockpit -ErrorAction SilentlyContinue | Stop-Process -Force; Start-Sleep -Seconds 2; Start-Process -Wait "dist\claude-cockpit-1.5.7-setup.exe" -ArgumentList '/S'; Remove-Item Env:NO_COLOR -ErrorAction SilentlyContinue; Start-Process "$env:LOCALAPPDATA\Programs\claude-session-switcher\claude-cockpit.exe"; "installed"
```

- **Checks:**
  - `npx vitest run` (479 tests pass today);
  - `npx vue-tsc --noEmit -p tsconfig.web.json`;
  - `npx tsc --noEmit -p tsconfig.node.json`. Its TS6307 errors already existed; ignore them.
- **Editing large files** like `MrView.vue` and `index.ts`: prefer Edit with an exact match. Multi-file scripts go to the scratchpad as `.cjs`, with an `edit()` helper that throws when a match is missing.
- **Where things live:**
  - transcript path resolution: `src/main/index.ts` (around line 994);
  - writing to a terminal: IPC `terminal-write` → `ptyHost.write`;
  - notification focus: `focusInDashboard`;
  - session limits: `Sidebar.vue` meters plus `src/renderer/src/usage.ts`;
  - "Address comments" prompt: `addressPrompt` in `MrView.vue`;
  - skill: `~/.claude/skills/address-mr-comments/SKILL.md`.
- **App features that publish to GitLab or Jira** run only on the user's click, behind a native confirm dialog.
