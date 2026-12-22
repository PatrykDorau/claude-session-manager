# Attach reconnect banner — design

## Why

An embedded Claude terminal sometimes shows only `Reconnecting to 12bcbe86…` and looks dead. The text comes from
`claude attach` itself, not from Cockpit. Evidence from 2026-12-07:

- Sessions started on Claude Code 2.1.336 keep running after 2.1.337 is released. Their built-in auto-updater runs
  `npm install --global @anthropic-ai/claude-code@2.1.337` every few minutes (npm logs at 10:35, 10:40, 10:47, 10:57
  and 11:02 UTC), although 2.1.337 is already installed.
- Each reinstall rewrites `claude.exe`. `~/.claude/daemon.log` then shows `binary ... changed (mtime changed) —
  self-restarting for upgrade`, and the daemon restart drops every `claude attach` client.
- The sessions survive (`bg adopt: adopted=2 dead=0`), and the user reports that the terminal comes back by itself
  after a while.

## Goal

Make the outage understandable and bounded, without touching the Claude Code configuration.

## Non-goals

- Disabling the Claude Code auto-updater or changing `~/.claude/settings.json`.
- Changing the daemon or `claude attach` behaviour.

## Approaches

1. **Cockpit recovers the terminal (chosen).** Detect the reconnect text, explain it, and re-attach if it lasts too
   long.
2. Disable the auto-updater and add an "Update Claude" button. Rejected by the user: a global config change.
3. Both. Rejected with option 2.

## Design

- **Detection, `terminalpool.ts`.** A pure helper decides from each pty chunk whether the terminal is reconnecting:
  a chunk containing `Reconnecting to ` starts the state with a timestamp; the next chunk without it clears the state.
  The pooled terminal notifies its listeners when the state changes. Unit-tested in vitest.
- **Banner, `ClaudeTerminal.vue`.** While reconnecting, a small bar over the terminal reads
  "Claude Code restarted (update) — reconnecting…" with a **Reconnect now** button. It disappears when output resumes.
- **Fallback.** If the state lasts longer than 20 s, Cockpit closes the `claude attach` process and attaches again
  through the existing `resumeHere` path. Reconnect now does the same at once. A shorter limit would race with the
  CLI's own reconnect, which usually succeeds.

## Left to the builder

- Which existing IPC closes the attach pty before re-attaching.
- How the banner sits over the xterm element without changing its size (no refit).
