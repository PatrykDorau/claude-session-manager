# Background handoff and one tab after /clear — design

## Intent

Resuming an old ticket session in Cockpit sometimes starts a handoff on its own, then `/clear`s, and the ticket ends up with two tabs. The user wants three things instead:
- handoffs that never interrupt their work;
- nothing firing right after a resume;
- one tab per conversation, even after a `/clear`.

## Cause

`ContextChip.vue` has an auto "Clear + handoff" that runs as soon as a tab is shown in attach mode. Its condition is `isAutoClearDue`: context ≥ 50k, `lastActive` ≥ 45 min ago, and the session neither working nor waiting. A freshly resumed old session matches this at once. The chip then:
1. sends the handoff prompt into the live terminal;
2. sends `/clear` when that turn ends.

`/clear` gives the Claude process a new session id. Cockpit merges a cleared session into its predecessor only for links it reads in `readClearLinks` (`scanner.ts`), and an interactive `/clear` is not among them. So the new id shows as a second live tab.

## Goals

1. **No more automatic handoff in the terminal.** Remove the auto trigger from `ContextChip.vue`: `isAutoDue`, `autoClear`, `autoFiredFor` and the `isAutoClearDue` watch. The manual "Clear + handoff" and "Hand off" buttons stay as they are.
2. **Background handoff, run by the main process.** It runs on the existing session refresh, whether or not a tab is open. A session qualifies when all of these hold:
   - it has a ticket;
   - it is live;
   - its status is neither working nor waiting;
   - its context is ≥ 150k (`CONTEXT_WARN`);
   - its `lastActive` is ≥ 45 min ago;
   - `handoff.md` for the ticket is missing, or older than the session's `lastActive`;
   - no background handoff has already started for this `(sessionId, lastActive)` pair.

   For such a session, Cockpit spawns a hidden headless run in the session's cwd: `claude -p <handoffPrompt> --resume <id> --fork-session --no-session-persistence --model sonnet --permission-mode acceptEdits --add-dir <ticket folder>`.
   - The user's terminal and session are untouched.
   - There is no `/clear`.
   - The fork is not saved to disk, so it never shows as a session or a tab.

   At most one run at a time. A run is killed after 10 minutes. The result is logged only (success or error), with no toast.
3. **Resume never triggers it right away.** A resume makes the session active, so `lastActive` is fresh and it does not qualify until 45 idle minutes later. A handoff already newer than `lastActive` blocks a repeat.
4. **One tab after `/clear`.**
   - The main process remembers which session id each live Claude pid had, from `~/.claude/sessions/<pid>.json`.
   - When a pid's `sessionId` changes from X to Y, Cockpit records the link Y→X and adds it to the `cleared` map that `mergeClearedSessions` already uses.
   - The conversation after `/clear` then keeps showing in X's tab.
   - The links live in memory for this Cockpit run.

**Status of goal 4:** deferred.
- The review showed that merging ids breaks several things keyed by the tab's session id: kill, resume, take-over and the embedded terminal.
- An in-terminal `/resume` would also be merged by mistake.
- Removing the automatic `/clear` removes the source of the extra tab that the user reported. A manual `/clear` still produces a second tab, and that needs its own design.

Also added during the review:
- A session must have been seen live by Cockpit for 45 minutes (`liveSince`) before it qualifies.
- `extractResumeIds` ignores `--fork-session` command lines, so the headless run never counts as a live session.

## Non-goals

- No auto `/clear`.
- No change to the manual buttons' prompts.
- No handoff for sessions without a ticket.

## Approaches

- **Headless fork, no clear (chosen by the user).** Zero interference, and the handoff is always fresh. Cost: one cache-cold read of ≥150k tokens per idle stretch (with sonnet).
- Headless fork followed by `/clear` and a fresh start in the tab. Rejected by the user.
- Same prompt in the live terminal, at 150k only. Rejected: it interrupts the session and collides with input.

## Open risk

The pid→sessionId switch on `/clear` has not been observed directly yet. It has to be verified on a real session. If Claude Code writes a new pid file instead of updating the old one, the link has to come from the terminal Cockpit owns. In that case the rule becomes: the new live id in the same cwd within a few seconds of Cockpit sending `/clear`.
