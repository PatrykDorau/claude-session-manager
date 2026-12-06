# Claude Cockpit

A Windows desktop app for running many [Claude Code](https://docs.anthropic.com/en/docs/claude-code) sessions at once
and keeping them moving. It started as a small always-on-top session switcher and grew into a cockpit that ties
together terminals, tickets, merge requests, git worktrees, dev servers and an orchestrator that can drive sessions
on its own.

Built with **Electron, Vue 3 and TypeScript**. Embedded terminals use **node-pty** and **xterm.js**, the diff and
code views use **CodeMirror 6**, and charts use **ECharts**.

<!--
## Screenshots

Add images to docs/screenshots/ and uncomment:

![Command panel](docs/screenshots/command-panel.png)
![Orchestrator](docs/screenshots/orchestrator.png)
![Merge request review](docs/screenshots/mr-review.png)
![Insights](docs/screenshots/insights.png)
-->

## Features

### Sessions at a glance
- **Live session discovery.** Reads Claude Code transcripts (`~/.claude/projects/**/*.jsonl`), VS Code lock files and
  running `claude` processes to build one list of every session, open or closed.
- **Live status** from Claude Code hooks: *working*, *needs you* (permission prompt), *check output* (turn finished),
  *idle* and *not active*. Sessions that need you blink, raise a taskbar badge and show a desktop notification.
- **Sidebar window** that docks to a screen edge and can reserve that space as a Windows app bar.
  `Ctrl+Shift+Space` shows or hides it from anywhere.
- **Inbox** of pending questions and permission prompts, answerable without switching to the session.
- **Context alerts.** Warns when a session's context gets large or a big session sits idle, and can write a handoff
  note and restart the session on a clean context.

### Command panel
- A grid of tiles, one per task, each with **embedded Claude terminals** (node-pty + xterm.js) that attach to existing
  sessions or start new ones in the background.
- Tabs per tile for the Claude session, a plain shell, the code view and the dev server.
- **Quick actions:** reusable prompts sent to a session with one click (configurable in Settings).
- Prompt history search across all sessions.

### Orchestrator and dispatcher
- A **job queue** for tickets, reviews and MR watches with a configurable number of parallel sessions.
- Three **autonomy levels** per job or session: *manual*, *routine* (safe prompts answered automatically) and
  *autonomous*. A judge step decides whether a waiting prompt is safe to answer; risky requests are always left to you.
- A **coordinator/dispatcher** session that can start, prompt and answer other sessions through a local,
  token-protected HTTP bridge (`127.0.0.1`, random port), with an event feed of everything it does.
- **Automatic handoff:** when a long-running job fills its context, the orchestrator writes a handoff, clears the
  session and resumes from the handoff.

### Tasks and Jira
- **My tickets** from a configurable JQL query, shown as task cards with priority, status, branch, worktree, open MR
  and uncommitted-change count.
- **Workflow stages** per ticket (read from the session transcript) and a flow view of the task workflow, agents and
  skills.
- Start a task in one click: creates a **git worktree** under `.claude/worktrees/<TICKET>`, links `node_modules`, and
  starts Claude with the ticket and task context.
- Jira comments and transitions, test-case drafting and posting.

### Merge requests (GitLab)
- **Merge requests to review**, filtered by project and mention, with pipeline and approval state.
- A GitLab-style **MR review view**: split or unified diff, threaded comments, draft notes, replies, version
  history and blob previews.
- **AI-assisted review:** start a review session for an MR, see its findings as review "parts" next to the diff, and
  send remarks back.
- Release list with pipeline and deploy status.

### Code view
- File tree, changed files against the merge base, side-by-side or unified diff (CodeMirror merge view).
- Project search (git grep) with identifier-aware grouping, go to definition and import navigation.
- Per-branch *viewed* marks, and explanation documents ("why was this changed") shown beside the code.

### Dev servers and browsers
- **Per-task dev servers** with port allocation, logs and auto-detected profiles (tenant, environment, platform).
- A separate Chrome profile and debugging port per task, wired into the session's Playwright MCP config.
- Idle hosts are closed automatically.

### Usage, timesheet and insights
- **Usage limits** of the Claude subscription (session and weekly windows) in the status bar, plus CPU, GPU and RAM.
- **Timesheet:** time per ticket per day, reconstructed from transcripts and attention events.
- **Insights:** a daily background run that scores the last 24 hours of sessions, charts the metrics and proposes
  concrete changes to prompts, skills and settings, which can be applied, tested or dismissed.
- Idle sessions are put to sleep after a configurable number of hours to save memory.

## Architecture

```
src/
  main/                 Electron main process (Node)
    index.ts            app lifecycle, windows, tray, IPC wiring
    core/               settings store, ~/.claude paths, hooks installer, processes, usage, system stats
    sessions/           transcript parsing, session aggregation, status, inbox, sleep, restore
    terminal/           node-pty host, attach/resume logic, VS Code launcher
    orchestrator/       job queue, dispatcher, judge, guard rules, local HTTP bridge, auto-handoff
    tasks/              Jira client, ticket detection, task context and prompts
    gitlab/             GitLab client, MR actions, MR review and watch, releases
    git/                worktrees, diff and search helpers for the code view
    devserver/          dev server profiles, port guard, per-task browsers
    insights/           insights loop and timesheet
    window/             docking and the Windows app bar
  preload/              contextBridge API exposed to the renderer as window.api
  renderer/src/
    App.vue             sidebar window
    LauncherApp.vue     quick launcher
    components/         sidebar components (session rows, task cards, settings, setup guide)
    dashboard/          main dashboard, grouped by feature:
      panel/ terminal/ sessions/ orchestrator/ tasks/ mr/ code/ servers/ insights/ timesheet/ ui/
test/                   Vitest unit tests (126 files, ~1,800 tests)
```

The main process scans the file system and processes, derives a `Session[]` and pushes it to the renderer over IPC.
Parsing and decision logic (transcripts, statuses, orchestrator state transitions, diff parsing, filters) live in
small pure modules without I/O, which is what the test suite covers. Native Windows calls (window focus, app bar)
go through [koffi](https://koffi.dev/).

## Requirements

- Windows 10 or 11
- Node.js 22 or newer and npm
- [Claude Code](https://docs.anthropic.com/en/docs/claude-code) CLI, signed in
- Git
- Optional: VS Code (resume sessions in its terminal), Google Chrome (per-task browsers),
  Jira and GitLab accounts with personal access tokens

`node-pty` is a native module; `npm install` rebuilds it for Electron, which needs the Visual Studio C++ build tools.

## Setup

```powershell
git clone https://github.com/PatrykDorau/claude-session-manager.git
cd claude-session-manager
npm install
npm run dev
```

### Claude Code hooks

Live statuses come from Claude Code hooks that write marker files under `~/.claude/{needs-input,active,done}`.
Install them with the **Install hooks** button in the setup guide of the sidebar window. This writes
`~/.claude/needs-input-hook.js` and adds hook entries to `~/.claude/settings.json` (a backup is saved as
`settings.json.bak`):

| Event              | Action                                                 |
| ------------------ | ------------------------------------------------------ |
| `Notification`     | mark *needs you* (only for permission prompts)         |
| `UserPromptSubmit` | mark *working*, clear *needs you* and *done*           |
| `Stop`             | clear *working* and *needs you*, mark *done*           |
| `PostToolUse`      | clear *needs you*                                      |

### Configuration

Everything else is set in **Settings** and stored in the app's user data folder:

- Jira base URL, personal access token, JQL for "My tickets", ticket prefixes and done statuses
- GitLab base URL, token, projects to show, mention to look for, bot accounts to ignore
- Start prompt and quick actions
- Orchestrator parallelism, session sleep, workday length, docking and window behaviour

Tokens stay on your machine and are passed to sessions only through per-session settings files.

## Scripts

| Command             | What it does                                    |
| ------------------- | ----------------------------------------------- |
| `npm run dev`       | Start the app with hot reload                   |
| `npm test`          | Run the Vitest suite                            |
| `npm run typecheck` | Type-check the main/preload and renderer code   |
| `npm run lint`      | ESLint                                          |
| `npm run build`     | Type-check and build to `out/`                  |
| `npm run build:win` | Build a Windows installer with electron-builder |

## Status

A personal tool, used daily to run many Claude Code sessions in parallel. Windows only; some features assume a
Jira + GitLab workflow, and several built-in prompts are written in Polish.
