# Tab follows the session after resume or /clear — design

## Intent

One Claude process should show as one tab. Today a resume (`claude --bg --resume OLD`) makes Claude Code continue in a new session id NEW, which carries the full copied history. The same happens after `/clear`. Cockpit still counts OLD as live because the process command line says `--resume OLD`, and it counts NEW as live through `claude agents`. The ticket then shows two tabs.

Observed on SOFRMPT-3953:
- `9e7380ec` was resumed and became `96d34761`;
- both share the same first entry;
- neither transcript contains `/clear`;
- the pid file of the process says `96d34761`, while its command line says `--resume 9e7380ec`.

## Goals

1. **Find continuations in the main process.** Do this in `refreshRunning`, which already runs every 6 s, and on `sessions/` changes.
   - Join each claude.exe process's command line (`--resume OLD`) with `~/.claude/sessions/<pid>.json` (`sessionId` NEW, matched by pid and `procStart`).
   - Different ids mean OLD continued as NEW.
   - Also keep an in-memory pid→first-seen-sessionId record. This covers a process started without `--resume` that then `/clear`s.
   - Chains collapse to the newest id: A→B, then B→C, gives A→C and B→C.
2. **OLD stops being live.** Its id is removed from the running ids, so it no longer gets a tab of its own.
3. **Sessions carry the link.** Each `Session` gets `continuedAs: string | null`.
   - OLD carries the id of NEW.
   - NEW inherits OLD's `ticket` and `name` when it has none of its own. This keeps a post-`/clear` session in its ticket row.
4. **Tabs switch.** In `TicketView` and `MrView`, any `openedIds`, `pickedId` or `addressSessionId` pointing at a session with `continuedAs` is replaced by the target id.
   - The terminal remounts on NEW.
   - For a bg job it attaches to NEW's short id, which is the job id Claude created.
5. **Stored per-session data follows.** When a link is first seen, the main process copies these entries from OLD to NEW, unless NEW already has its own:
   - `appState.mrSessions` values;
   - `ticketOverride`;
   - `names`;
   - `watched`;
   - `pane`.

## Non-goals

- No change to the existing bg-job clear merge (`readClearLinks` / `mergeClearedSessions`).
- No merging of transcripts. OLD stays in "Older sessions" as a closed session.

## Approaches

- **Tab moves to NEW (chosen).**
  - Everything that reads content or controls the process works with NEW, which has the full history: transcript, markers, kill through the session file, resume, attach.
  - Cost: per-session data under OLD must be copied (goal 5).
- Tab keeps OLD and takes NEW's data, extending the bg merge. Rejected: the transcript readers, markers, kill and resume would keep pointing at OLD.
- Hide the OLD tab only. Rejected: the user still has to switch tabs by hand.

## Known edge

An in-terminal `/resume X` also moves the tab to X. That is correct, because the terminal now shows X.

`runningResumePids(NEW)` finds nothing, because the command line has OLD. Close and take-over therefore also have to look up the process through the session file. `killSessions` already does that.

## Left to the builder

- Where to put the pure join and chain helper: a new `src/main/continuation.ts` with tests.
- The renderer watch details.
