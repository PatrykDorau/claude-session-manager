# Linking a ticket to a running session, tidier session tiles and a smarter "Start jobs"

## Intent

I sometimes start work in a free session (no ticket) and create the Jira ticket only partway through, with the new `jira-create` skill. Claude in that session should be able to attach the new ticket to its own session, so Cockpit treats it like any ticketed session: the Jira title, status and priority show on the tile, and the session can be orchestrated (autonomy needs a ticket).

At the same time, the Orchestrator views should be easier to read and quicker to use:

- the session tiles are "all over the place": the same data, but in rows that wrap differently on every tile;
- "Start jobs" should put the tickets I have not started yet at the top and mark them;
- its project selector should suggest the right repo instead of always `tigo-fo-web`;
- opening the Orchestrator should land on the sessions view, with Coordinator as the second tab.

## Goals

1. A session can get a ticket from outside Cockpit: `node cockpit.js ticket --key <KEY>`, run by Claude inside the session. The tile then shows the Jira summary, status and priority, and the autonomy menu unlocks.
2. The `jira-create` skill attaches the ticket it created to its own session, after the user agrees.
3. The session tile keeps all the data it shows today, laid out in a fixed grid with a predictable place for each item.
4. "Start jobs" sorts tickets by Jira status group: not started (To Do, Backlog) first, then started, then those with a live session; not-started tickets get a visible frame.
5. The project selector in "Start jobs" proposes a repo from the learned rules, then from a hint in the ticket; when nothing matches it stays empty with "pick a repo".
6. The Orchestrator opens on "Sessions"; "Coordinator" is the second tab.

## Non-goals

- No new Jira writes in Cockpit; attaching a ticket only changes Cockpit's own state.
- No changes to the robot badge (top left) or the identity mark (top right) of the tile: the user likes them as they are.
- No changes to the launcher (`App.vue`) ticket picker.
- No new settings screen for project mapping.

## Anti-goals

- Attaching a ticket must never touch another session: a wrong or missing session reference fails, it does not guess.
- The project hint must never silently pick a wrong repo: when the hint is ambiguous the selector stays empty.
- The tile must not lose any piece of information it shows today.

## Constraints

- Electron 39 + electron-vite, Vue 3.5 `<script setup lang="ts">`, scoped CSS with CSS variables, no UI library.
- Tests: `npm test` (vitest, pure TS units in `test/**/*.test.ts`), `npm run typecheck`, `npm run lint`. Logic goes into pure functions that the existing tests style can cover (e.g. `orchestrator.ts`, `projects.ts`, `commandpanel.ts`).
- Code style of the user: named exports only, named arrow functions, no new comments, booleans with `is` prefix, smallest diff.
- The bridge is localhost, POST only, guarded by `x-cockpit-token` (`src/main/orchestrator/bridge.ts`); `cockpit.js` reads port and token from `~/.claude/cockpit.json`.
- Claude Code exposes `CLAUDE_CODE_SESSION_ID` to commands run in a session. Checked on 2026-12-15: its first 8 characters equal the session id Cockpit returns from `cockpit.js sessions`.

## Approaches considered

### Attaching a ticket

- **Chosen: bridge route + `cockpit.js ticket`.** Claude runs `cockpit.js ticket --key K`; the session defaults to `CLAUDE_CODE_SESSION_ID`. The route reuses the existing ticket override (`applyTicketOverride`, the same state the launcher's "Set ticket…" writes) and fetches the ticket into the Jira cache.
- Rejected: guessing the session from the cwd or worktree path. A free session has no worktree, and two sessions may share a folder.
- Rejected: a button in the dashboard. The point is that Claude does it right after creating the ticket.

### Tile

- **Chosen: the same `TaskTile.vue`, switched from wrapping flex rows to a CSS grid with named areas.** Slots and props stay, so the three users of the tile (`OrchestratorView`, `TicketList`, `SessionWorkList`) keep working.
- Rejected: a new sidebar-only tile component. Bigger diff, three places to keep in sync.

### "Start jobs" sorting

- **Chosen: group by Jira status category**, with a fallback to a list of status names, and sort by group; the not-started group gets a frame.
- Rejected: a full sort control in the dialog. Not asked for.

### Project suggestion

- **Chosen: learned rule, then a name hint, then empty** (the user picked this).
- Rejected: last used repo per prefix (too coarse: SOFKRS covers web and Smart TV), and a fixed map in settings (more UI, duplicates the learned rules).

### Default tab

- One sensible way: change the default and the order of `TABS` in `CoordinatorView.vue`.

## Design

### 1. `cockpit.js ticket` and the `/ticket` bridge route

**CLI** (`~/.claude/skills/_shared/cockpit.js`):

```
node cockpit.js ticket --key KEY [--session REF]
    Attaches the Jira ticket KEY to a session. REF defaults to $CLAUDE_CODE_SESSION_ID (the session running the command).
```

- Without `--session` and without `CLAUDE_CODE_SESSION_ID`, it fails with a clear message; it never falls back to "the latest session".
- It prints the bridge reply as JSON, like the other commands.
- `~/.claude/tools/**` is denied to Claude in auto mode, but `cockpit.js` lives in `~/.claude/skills/_shared/`, which Claude may edit.

**Bridge route** `/ticket` (`bridgeRoutes` in `src/main/index.ts`), body `{ session: string, key: string }`:

1. Validate `key` with the existing ticket-key pattern (`src/main/tasks/ticket.ts`); reject otherwise.
2. Resolve `session` the same way `/answer` and `/prompt` resolve a session reference (id prefix of 8+ characters or a unique label). Not found or ambiguous: return `{ error }`.
3. If the session already has a different ticket, refuse with `{ error }` naming the current ticket, unless the body has `force: true`. The CLI exposes it as `--force`. This protects the anti-goal: never silently re-point a ticketed session.
4. `appState = applyTicketOverride(appState, id, key)`, `saveState`, then fetch the ticket into `appState.jira` (the same fetch the bridge `/start` uses for an unknown ticket) and `pushSessions()`.
5. Reply `{ session: <id8>, ticket: key, title: <summary or null>, status: <status or null> }`.

The override is keyed by the full session id, as `set-ticket` does. Continuation sessions inherit it through `carryOver` → `copyKey(state.ticketOverride, from, to)` in `src/main/sessions/continuation.ts:75-82` (not through `decorate()`, which only inherits the raw `s.ticket`).

Session resolution follows continuations: `findSessionRef` searches only `dispatchableSessions()` (live sessions, `index.ts:2835-2843`). If `CLAUDE_CODE_SESSION_ID` names a session that has since continued (e.g. after `/clear`), the route resolves it through the existing continuation links (`followLinks`) to the live successor before giving up. Whether the env var changes after `/clear` is not verified; this makes both cases work.

`cockpit.js` `parseArgs` (`cockpit.js:40-48`) treats every `--x` as taking a value, with `--no-wait` as the only bare flag; `--force` needs the same special case.

### 2. Tile title falls back to the Jira cache

`titleOf` in `OrchestratorView.vue:165` takes the Jira summary only from `props.tickets` (my unresolved tickets). A ticket fetched only into `appState.jira` (e.g. just attached, or not assigned to me) shows the old name.

- Pass the cached summary to the renderer on the session the same way `jiraStatus` already travels (`decorate()` in `src/main/index.ts`). Add a sibling field such as `jiraSummary`, with the type in `src/renderer/src/types.ts`.
- Order in `titleOf` becomes: MR title → `props.tickets` summary → `s.jiraSummary` → job title → `s.name` → `s.firstPrompt`.
- No priority fallback: the cache fetch (`fetchIssue`, `jira.ts:5`) asks only for `status,summary`. A ticket outside "my tasks" shows no priority icon, as today.

### 3. `jira-create` skill: attach after creating

In `~/.claude/skills/jira-create/SKILL.md`, after step 5 (ticket created):

- If the current session has no ticket yet (`cockpit.js sessions`, own row by `CLAUDE_CODE_SESSION_ID` prefix), ask through AskUserQuestion: attach `<KEY>` to this session / do not attach.
- On "attach", run `node C:/Users/ASSET-17300/.claude/skills/_shared/cockpit.js ticket --key <KEY>` and report the reply.
- If Cockpit is not running (no `cockpit.json` or the bridge refuses), say so and stop that step; the ticket stays created.

### 4. Session tile as a grid

`src/renderer/src/dashboard/panel/TaskTile.vue`. Today: `.tile` is a block; `.top` is a wrapping flex row with priority, key, stage, tag and marks; MR info, chips and actions follow as separate blocks (chips and actions come from slots filled in `OrchestratorView.vue:786-834`).

The target layout:

```
[bot O]                                   [◇ D]
 Title of the session, up to 3 lines
 = SOFRESHET-34   CHROMECAST          ● turn finished
 ✓ Check output   In Progress  !626   179k
 [Pinned] [Off ▾]                      ☾  ■
```

- Row A: summary (full width, 3-line clamp as now).
- Row B: priority + key + tag on the left; status pill (the `marks` slot) on the right.
- Row C: Cockpit stage + Jira status + MR chip + tokens, in one line, ellipsis instead of wrapping. The chips slot content, minus the review-only chips, which keep their place at the start of row C.
- Row D: actions (unchanged order).
- Rows with no content collapse (grid rows `auto`, element `v-if` as today).
- The badge and the corner mark keep their absolute positions.

Implementation: `display: grid` on `.tile` with `grid-template-areas`, and the existing elements assigned to areas. Moving the stage from `.top` to row C and the status pill to row B may need the slot boundaries in `TaskTile` to shift. Keep slot names; if a slot must move, update its three call sites. Builder's call how to split, as long as the rows above hold in `OrchestratorView`. `TicketList` and `SessionWorkList` must still render, even if some rows stay empty there.

### 5. "Start jobs": status order and frame

Applies to both lists of not-started tickets, the same way (user's decision):

- the "Start jobs" dialog, `src/renderer/src/dashboard/orchestrator/StartJobsDialog.vue`;
- the sidebar "Not started" list, `OrchestratorView.vue:845-880`. Its per-status groups (`groupByStatus`, `OrchestratorView.vue:382`, `commandpanel.ts:398`) give way to the order below.

Helpers go in `orchestrator.ts`, shared by both lists.

- A pure function `statusGroupOf({ status, category, isLive, hasWork })` returns `'new' | 'started' | 'live'`:
  - `'live'` when the ticket has a live session.
  - `'started'` when `hasWork`: any trace of work in Cockpit, whatever Jira says (user's decision). That means a closed or sleeping session with this ticket (`lastClosedSession` / `resumableOf`, `OrchestratorView.vue:418`), a job for this key, or a worktree for this ticket if the renderer already has the worktree list. If it does not, worktrees are skipped rather than adding a new IPC call.
  - `'new'` when Jira's `status.statusCategory.key === 'new'` or, if the category is missing, when the status name (case-insensitive) is one of `To Do`, `Backlog`, `Open`, `Selected for Development`.
  - Otherwise `'started'`.
- Jira returns `statusCategory` inside the `status` object. This server already provides it: `src/main/git/worktreeoverview.ts:89-92` parses `fields.status.statusCategory.key`. The search request (`jira.ts:183`) returns the `status` object, but `parseSearch` and `JiraTicket` (`types.ts:86-92`) keep only the name. Add an optional `statusCategory` to both. The name list stays as the fallback.
- Rows sort by group (`new`, `started`, `live`), stable within a group (keeps Jira's order). This replaces `liveLast` for ticket rows; MR rows keep `liveLast`.
- `new` rows get a frame: a 1px accent border and a slightly lighter background (CSS variables from `base.css`). `started` rows keep today's look; `live` rows keep today's dimmed look.

### 6. Project suggestion

`repoChoices` in `src/renderer/src/dashboard/orchestrator/orchestrator.ts:42-46` falls back to `roots[0]` (the first repo, `tigo-fo-web` here) when `byTicket` has no entry. `byTicket` comes from main (`index.ts:4675-4680`) via `repoForTicket` → `resolveProject` (learned rules: prefix + `[TAG]`).

New order:

1. Learned rule (unchanged, `byTicket`).
2. Name hint: a pure function `hintRepo(key, title, roots)` in `src/main/tasks/projects.ts`, called from main where `byTicket` is built.
   - Words come from the ticket prefix without `SOF` (`SOFKRS` → `krs`, `SOFKAN` → `kan`, `SOFTIGO` → `tigo`) and from the `[TAG]` split on `_`/`-`, lower-cased. `FO_SMART_TV` → `fo`, `smart`, `tv`, plus the joined `smarttv`; `FO_WEB` → `fo`, `web`.
   - Score each root by how many words occur in its folder name (lower-cased, `-`/`_` removed for the joined match).
   - Return the root with the strictly highest score, if that score is ≥ 1. A tie or no match returns `null`.
3. Otherwise `null`: the row shows "pick a repo" and is blocked (`isBlocked` already handles `!row.repo`).

Remove the `roots[0]` fallback from `repoChoices`. It has two callers: `StartJobsDialog.vue` and the sidebar "Not started" list (`OrchestratorView.vue:360`, select at `:870-872`). The sidebar `<select>` has no empty option today, so it gets one ("pick a repo") and its Start stays disabled until a repo is picked, as in the dialog. The bridge `/start` fallback (`index.ts:2943`) and the dispatcher keep their own behaviour; leave them alone (out of scope).

A hint is shown as the preselected option, like a learned rule. When the user starts the job, `learnRule` turns the choice into a rule, as it does today.

### 7. Default tab

`src/renderer/src/dashboard/orchestrator/CoordinatorView.vue`:

- `TABS` order: Sessions first, Coordinator second.
- `tab` defaults to `'sessions'`.
- `focusCoordinatorTab` (triggered by `focusRequest`) keeps switching to Coordinator when something asks for it.

## Tests

- `projects.ts`: `hintRepo` cases: unique match, tie → null, no match → null, joined `smarttv` match.
- `orchestrator.ts`: `statusGroupOf` (category, name fallback, live, `hasWork` overriding a To Do status), sort order of ticket rows, `repoChoices` without the `roots[0]` fallback.
- `orchestrator-view.test.ts` (or the closest existing test) for the sidebar list order, if its grouping logic is tested today.
- Bridge `/ticket`: key validation, unknown session, session that already has another ticket (refused without `force`), success path. If the route handler is hard to test inside `index.ts`, extract its pure part (validation + decision) into a testable function.
- `npm test`, `npm run typecheck`, `npm run lint` all pass.
- Manual check in the running app: attach a ticket to a free session through `cockpit.js ticket` and see the tile update; the tile layout in the sidebar; the "Start jobs" order, frame and selector; the default tab.

## Left to the builder

- Exact grid CSS, spacing and how slots split between tile rows, within the layout above.
- Whether priority falls back to the Jira cache.
- Where exactly `jiraSummary` is filled in `decorate()`.
- Frame colour, from the existing CSS variables.

## Decided by Claude (for review)

- `/ticket` refuses to replace a different existing ticket unless `--force` is given.
- Status grouping uses Jira's status category first, with names as the fallback.
- The hint picks a repo only on a strict best match; a tie leaves the field empty.
- `/start` and dispatcher repo fallbacks stay as they are.
- `/ticket` follows continuation links to the live successor session.
- Worktrees count as "work" only if the renderer already has the list; no new IPC for it.
- Order of work: 7, 5, 6, 4, then 1–3.
