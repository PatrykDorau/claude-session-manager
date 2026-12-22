# Task view — design

## Intent

The switcher today is session-first: Tasks cards exist only for tickets that already have a Claude session. The user wants a task-first view: every open Jira ticket assigned to them, the sessions of each ticket underneath, and a one-click way to start a session for a ticket — in VS Code or in the background — so several tickets of the same repo can run in parallel.

## Goals

- **View toggle** in the header: "Sessions" (today's view, unchanged) and "Tasks". The choice is remembered (localStorage, like `sortMode`).
- **Tasks view** lists every ticket returned by a configurable JQL, default `assignee = currentUser() AND resolution = Unresolved ORDER BY updated DESC`, fetched from Jira with the existing token and base URL (`appState.settings.jiraBase`, `jiraToken`), refreshed on the same 2-minute cycle as open tickets.
  - Each ticket row: key, summary, Jira status; underneath, its sessions (same session rows as today, matched by `Session.ticket`), newest first.
  - Tickets that have sessions but are not in the JQL result are still shown below, in a muted "Other tickets with sessions" group, so nothing disappears.
- **Start session** button per ticket opens a small popover:
  - **Repo**: a list of known project roots (distinct parent repos of known sessions, worktrees mapped to their parent). Preselected: the repo last used for this ticket's prefix (e.g. `SOFNJJ`), remembered in app state.
  - **Mode**: "VS Code" or "Background".
  - **Start** runs, from the repo root: `claude --worktree <KEY> --name <KEY> "<prompt>"` (VS Code mode, in the right-column layout) or `claude --bg --worktree <KEY> --name <KEY> "<prompt>"` (background).
  - If a worktree `<repo>/.claude/worktrees/<KEY>` already exists, start in it instead of creating a new one (`claude --name <KEY> "<prompt>"` with that folder as cwd; `--bg` added in background mode).
- **Start prompt** is a template in Settings, placeholders `{ticket}` and `{title}`. Default: `Przeczytaj zadanie {ticket} z Jiry ({title}) i zacznij od /superpowers:brainstorming`.
- **Open code** button per ticket: opens in VS Code the ticket's worktree folder if one exists, else its newest session's folder, else the remembered repo for its prefix. No session is started.

## Non-goals

- Agent tree / supervisor visualisation (separate project).
- Editing Jira (never — user's global rule); no transitions, no comments.
- Changing what the Sessions view shows.

## Anti-goals

- Starting two sessions for the same ticket by a double click.
- A session started from the view that the switcher then cannot see (it must appear under its ticket within one refresh).

## Constraints

- Same style rules: named exports, named arrow functions for new code, `is` booleans, no comments, smallest diff.
- Plain objects over IPC.
- VS Code mode must reuse the existing layout path (resume-file handoff + Ctrl+Alt+F9/F10 pane choice); the launcher currently types a resume command, so it needs a "start" variant that writes the start command to the resume file instead.
- The prompt is passed as a single argument; quote it for PowerShell (`Invoke-Expression` of the resume file) and for `cmd`/spawn in background mode — no shell injection from ticket titles.

## Decided by me (not discussed with the user)

- JQL configurable in Settings next to the prompt template.
- Repo list built from known sessions; no folder picker in this version.
- Background mode spawns `claude --bg …` detached with `cwd` = repo root (or the existing worktree) and shows the printed id nowhere; the session shows up through the existing background-agent scan.
- The supervisor idea is covered by the prompt template (the user can write "work as a supervisor with /superpowers:subagent-driven-development").

## Settled after the builder check (my calls)

- **One start path for both modes.** Every new session starts natively as `claude --bg --worktree <KEY> --name <KEY> "<prompt>"` with cwd = repo root (or `claude --bg --name <KEY> "<prompt>"` with cwd = the existing worktree), so Claude Code creates and tracks the worktree. The printed id is captured. Background mode stops there. VS Code mode then waits for `<repo>/.claude/worktrees/<KEY>` to exist, opens that folder in VS Code and puts `claude attach <id>` in the resume file, so it runs in the right-column pane chosen by the existing pane logic (the id is known, so `appState.pane` works). Window and session share one folder; a later Resume opens the same window. First plan task is a spike proving `claude attach` gives a full interactive session in a VS Code terminal; if it does not, stop and ask the user.
- **"Other tickets with sessions"** shows only tickets that the existing logic does not put in the Finished section (`splitSections` in `cards.ts`).
- **Ticket that already has sessions.** Live session → the button reads "Focus" and focuses it. Only old sessions → the popover offers "Resume latest" (primary) and "New session". A ticket is guarded while its start is in flight.

## Left to the builder

- Component split (likely `TaskView.vue` + `StartSessionPopover.vue`), IPC names, Jira search endpoint (`/rest/api/2/search?jql=…&fields=summary,status`).
- Unit tests for the pure parts: JQL result parsing, grouping sessions under tickets, prompt templating and quoting, repo list building and prefix memory.
