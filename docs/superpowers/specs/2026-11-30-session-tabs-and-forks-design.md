# Session tabs and resume forks: one tab per session kind, no ghost copies

## Why

The ticket view's tab bar (`TicketView.vue`) is supposed to show the user the sessions of a ticket and let them step into any of them. Today it lies. On SOFRMPT-3879 (2026-11-30) it showed two tabs named `SOFRMPT-3879`. One of them answered "this session is not attachable", and others answer "this session runs in a VS Code terminal" even though VS Code has not been open for weeks. The `-cr` session of the ticket is not on the bar at all. Behind the bar, three background Claude processes for SOFRMPT-3879 were running, each a copy of the same conversation (`--fork-session --resume a93ec47f`), plus two for SOFNJJ-2537 and two for SOFNJJ-2388. The user wants the bar to show the truth: the sessions of the ticket, the regular one and the CR one, ordered by last activity, every tab attachable, and a session that was handed off and cleared never shown again. One Claude process per session, not several copies.

## What happens today (checked in the code and the running system on 2026-11-30)

- **Resume makes copies.** `openTerminalNow` (`src/main/index.ts`) resumes a non-live session with `claude --bg --resume <id>` (`resumeBackgroundArgs` in `terminal.ts`). `claude --help` says `--bg --resume` "continues that session in the background under the same ID, or starts a copy and says so when the session is already running". The daemon then runs `--session-id <NEW> --fork-session --resume <OLD>`. `~/.claude/daemon.log` shows `a93ec47f` retired at 2026-11-27 09:16 local, and copies `b7b631d6` (10:06) and `b43a17a2` (10:29) spawned after it. Today at 11:46, `177d3c3d` was spawned and the two older copies' processes were started again. Why the daemon considered a retired session "already running" is not verified.
- **A copy has no transcript until someone types in it.** None of the copies above had a `.jsonl` in `~/.claude/projects/…`. The session list (`scanRaw` → `buildSessions`) is built only from transcripts, so the copy that actually runs is invisible.
- **The copy is not linked to its origin.** Commit `fc1dfd8` (2026-11-27) filters continuation links through `linksToKnown` in `refreshRunning`. A copy without a transcript is not known, so the link `OLD → NEW` is dropped, and `OLD` never gets `continuedAs`.
- **The origin looks live but not attachable.** `extractResumeIds` (`processes.ts`) skips `--fork-session` lines only when they have no `--session-id`. The daemon's copy has one, so `OLD` lands in `cachedRunningIds` and is `isLive`. It is not in `bgAgents`, so `terminalMode` returns `'vscode'`. `openTerminalNow` turns that into "this session runs in a VS Code terminal", and with `isAttachOnly` (`openOnDemand`) into "this session is not attachable". The mode is only named after VS Code.
- **`claude agents --json` lists agents without a process.** It still listed the six copies after their processes were killed, and retired sessions such as `30f048cb` and `a6f965bf` with state `blocked` and no `status`. `refreshAgents` puts every listed `sessionId` into `liveAgentIds` and every `kind: background` one into `bgAgents`, regardless of `state` or `status`. A retired session therefore counts as live and in attach mode. Opening it runs `claude attach`, which probably starts the process again (not verified; it would explain the 11:46 restarts).
- **The bar shows only opened or live sessions.** `visibleTabs` (`dashboard/follow.ts`) keeps sessions opened in this view plus live ones that are not superseded. Everything else is only in the "Older sessions…" select. `sessionRole` (`dashboard/tabs.ts`) knows `explain`, `review` and `mr`, but not a `-cr` name. A `<KEY>-cr` session is `main`, and its label becomes `-cr`.
- **`/clear` is already tracked.** `scanRaw` returns `cleared`, `continuations` follow a process across `/clear`, and `isSuperseded` hides a session whose `continuedAs` is in the list.

## Goals

1. **No copies when something can be attached.** Before resuming a session, Cockpit looks for a background agent that holds this session or a copy of it, and attaches to that agent. It resumes with `--bg --resume` only when there is none.
2. **A copy is shown as its origin.** A background process `--session-id NEW --fork-session --resume OLD` whose `NEW` has no transcript is the continuation of `OLD`. The tab stays `OLD`, the terminal attaches to `NEW`, and `OLD` is attachable. Once `NEW` writes a transcript, the existing continuation handling (`continuedAs`, `rekeyTerminal`, `carryOver`) moves the tab to `NEW`, as it does for `/clear`.
3. **Live means a running process.** A session counts as live only when a Claude process for it (or for its copy) is running. An agent that `claude agents` lists without a process is not live and not attachable.
4. **The bar shows one tab per session kind.** The tab bar shows the newest session of each role (`main`, `cr`, `review`, `explain`, `mr`), plus every live session and every session opened in this view, ordered by last activity, newest first. The other sessions of the ticket, including those superseded by `/clear` or by a newer session of the same role, are only in "Older sessions…", ordered by last activity.
5. **`-cr` sessions are one role.** Every session named `<KEY>-cr` has the role `cr` and the label "CR", whether or not it is the ticket's `mrSession`. Today the newest `-cr` becomes `mr` ("Comments") through `findAddressSession` (`mrs.ts`) and older ones fall to `main` (label "-cr"). After the change, `mr` ("Comments") stays only for the review session started by `startReview`.
6. **Several copies of one origin.** When more than one running copy serves the same origin, the tab attaches to the newest one (latest process start). Cockpit leaves the others running, and the daemon retires them. A copy that writes its own transcript becomes a session of its own, as any other session does.
7. **No false VS Code claim.** The terminal mode for "live, but not a background agent" gets a neutral name and message, "this session runs in another terminal", in `terminal.ts`, `openTerminalNow` and the renderer's `TerminalMode` type and texts. Cockpit does not try to detect a VS Code process.

## Non-goals

- Changing how sessions are started, put to sleep or handed off.
- Changing the Live view, the command panel or the session list outside the ticket view, beyond what the shared liveness fix (goal 3) changes for them.
- Cleaning up agents that `claude agents` lists without a process (`claude rm`).
- Finding out why the daemon treats a retired session as running.

## Anti-goals

- The bar must never show two tabs for one conversation (an origin and its copy).
- A click on a tab must never start a new copy while one is already running.
- No tab may claim a VS Code terminal when no VS Code process holds the session.

## Constraints

- Electron + Vue 3 app, tests in Vitest (`test/`). Pure logic stays in small modules next to `continuation.ts`, `terminal.ts` and `follow.ts`, and gets unit tests there.
- Repo style: named exports, named arrow functions, no comments, boolean names with `is`.
- `claude agents --json` fields seen today: `id, cwd, kind, startedAt, sessionId, name, state`, and sometimes `status`. Their meaning is not documented. Liveness comes from the process list (`claudeProcesses`), which Cockpit already reads every refresh.

## Approaches

- **A. Track the copy only.** Goal 2 and the bar, without goal 1. It is a smaller change, but every later resume of a retired session still adds a copy.
- **B. Track the copy and attach before resuming (chosen).** Goals 1 and 2 together. It is more work in `main`, but leaves one process per session.
- **C. Resume without the daemon** (`claude --resume` directly in Cockpit's pty). It never forks, but loses sleep, attaching from several views and surviving a Cockpit restart. Rejected.

The user picked B. For the bar, they picked "newest of each kind plus live, older in the menu" over "all sessions" (SOFRMPT-3879 has 14 transcripts, about 10 would be tabs) and over "last N days".

## Decided

- Approach B.
- Bar: the newest session of each role, plus live and opened ones, newest first. The rest goes to "Older sessions…".
- `-cr` gets its own role and the label "CR". "Comments" (`mr`) stays only for the `startReview` session (user's choice).
- Several copies: attach to the newest copy and leave the others running (user's choice).
- The `vscode` mode is renamed to a neutral "another terminal", with no VS Code detection (designer's call: the anti-goal is about the false claim, and detecting VS Code would need new process-tree logic for no gain).
- Copies without a transcript, alive today, were stopped by hand on 2026-11-30.

## Left to the builder

- How to tell from the process list which `sessionId` a background agent's process serves (`--session-id`, and `--resume` with `--fork-session`). `findContinuations` and `extractResumeIds` already parse these command lines.
- Where the "attach to an existing agent" check goes: `openTerminalNow` before `spawnBackground`, and the other resume paths (`resumeStandalone`, `resumeOrNotify`) if they use `--bg --resume`.
- Whether `extractResumeIds` keeps adding `OLD` for a `--fork-session` line with `--session-id`, once goal 2 maps `OLD` to the copy.
- How `openGuard` and concurrent opens from several views (ticket view, Live tile, command panel) share one resume. They must not each start a copy.
