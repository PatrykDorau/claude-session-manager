# Ticket link, tidier tiles and smarter "Start jobs" — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let Claude attach a ticket to its own running session, lay the session tile out in a fixed grid, sort and frame not-started tickets, suggest the right repo, and open the Orchestrator on "Sessions".

**Architecture:** Logic lives in pure functions next to the existing helpers (`orchestrator.ts`, `projects.ts`, `dispatcher.ts`, `tasks.ts`) and is unit-tested with vitest. The `.vue` files only call those functions and change layout. A new bridge route `/ticket` reuses the existing ticket override; `cockpit.js` gets a `ticket` command; the `jira-create` skill calls it.

**Tech Stack:** Electron 39, electron-vite 5, Vue 3.5 `<script setup lang="ts">`, scoped CSS, vitest 4.

**Spec:** `docs/superpowers/specs/2026-12-15-cockpit-ticket-link-and-tiles-design.md`

## Global Constraints

- Named exports only; every arrow function assigned to a named `const`; no new code comments; booleans prefixed `is`.
- Smallest diff: no reformatting or renaming of untouched code.
- After every task: `npm test`, `npm run typecheck`, `npm run lint` pass.
- Never commit. Every task ends with the changes left in the working tree for the user to review (user's global rule; overrides the "commit" step of the usual template).
- Where to work: the main checkout is on `feat/needs-me-bar` with uncommitted changes in `index.ts` and `OrchestratorView.vue`. Before Task 1, ask the user (AskUserQuestion) for the base branch and create a worktree: `git worktree add .claude/worktrees/ticket-link-and-tiles -b feat/ticket-link-and-tiles <base>`. All tasks run there.
- `~/.claude/skills/_shared/cockpit.js` and `~/.claude/skills/jira-create/SKILL.md` are outside the repo; edit them in place (not under `~/.claude/tools/`, which is off limits).

## Review Focus

1. A ticket whose `status` has no `statusCategory` (older cache, other Jira response): must fall back to the status-name list, not land in "started". Test in Task 2.
2. A session reference that matches nothing live but did continue (env var holds the pre-`/clear` id): `/ticket` follows the link instead of failing. Test in Task 7.
3. `/ticket` on a session that already has a different ticket: refused without `force`, accepted with it; same ticket again is a no-op success. Test in Task 7.
4. Repo hint tie, e.g. two repos with `smarttv` in the name for an `[FO_SMART_TV]` ticket and no prefix word: returns `null`, never the first. Test in Task 4.
5. Lowercase or padded key passed to `/ticket` (`" sofkrs-12 "`): normalised to `SOFKRS-12`; garbage (`"hello"`) refused. Test in Task 7.

---

### Task 1: Orchestrator opens on "Sessions"

**Files:**
- Modify: `src/renderer/src/dashboard/orchestrator/CoordinatorView.vue:39-44`

**Interfaces:** none.

- [ ] **Step 1:** Swap the order of `TABS` so `{ key: 'sessions', label: 'Sessions' }` comes first, and change `const tab = ref<CoordinatorTab>('coordinator')` to `'sessions'`. Leave `focusCoordinatorTab` untouched.
- [ ] **Step 2:** Run `npm run typecheck` and `npm test`. Expected: both pass.
- [ ] **Step 3:** Leave uncommitted.

### Task 2: Status groups for not-started tickets

**Files:**
- Modify: `src/renderer/src/types.ts:86-92` (`JiraTicket`)
- Modify: `src/main/tasks/tasks.ts:13-24` (`parseSearch`)
- Modify: `src/renderer/src/dashboard/orchestrator/orchestrator.ts`
- Test: `test/orchestrator-view.test.ts`, `test/jira.test.ts` (or wherever `parseSearch` is tested today; grep first)

**Interfaces:**
- Produces:
  - `JiraTicket.statusCategory?: string` (Jira's `status.statusCategory.key`: `'new' | 'indeterminate' | 'done'`).
  - `export type StatusGroup = 'new' | 'started' | 'live'`
  - `export const statusGroupOf = (input: { status: string | null | undefined; category: string | null | undefined; isLive: boolean; hasWork: boolean }): StatusGroup`
  - `export const sortByStatusGroup = <T>(rows: T[], groupOf: (row: T) => StatusGroup): T[]` (stable; order `new`, `started`, `live`)
  - `export const STATUS_GROUP_LABELS: Record<StatusGroup, string> = { new: 'Not started', started: 'Started', live: 'Live session' }`

- [ ] **Step 1: Write the failing tests**

```ts
describe('statusGroupOf', () => {
  it('puts a live ticket in live whatever Jira says', () => {
    expect(statusGroupOf({ status: 'To Do', category: 'new', isLive: true, hasWork: false })).toBe('live')
  })
  it('treats earlier work as started even when Jira says To Do', () => {
    expect(statusGroupOf({ status: 'To Do', category: 'new', isLive: false, hasWork: true })).toBe('started')
  })
  it('uses the status category first', () => {
    expect(statusGroupOf({ status: 'Waiting for internal release', category: 'new', isLive: false, hasWork: false })).toBe('new')
    expect(statusGroupOf({ status: 'Backlog', category: 'indeterminate', isLive: false, hasWork: false })).toBe('started')
  })
  it('falls back to status names when the category is missing', () => {
    for (const status of ['To Do', 'backlog', 'Open', 'Selected for Development'])
      expect(statusGroupOf({ status, category: undefined, isLive: false, hasWork: false })).toBe('new')
    expect(statusGroupOf({ status: 'In Progress', category: null, isLive: false, hasWork: false })).toBe('started')
    expect(statusGroupOf({ status: null, category: null, isLive: false, hasWork: false })).toBe('started')
  })
})

describe('sortByStatusGroup', () => {
  it('orders new, started, live and keeps the order inside a group', () => {
    const rows = [{ k: 'a', g: 'live' }, { k: 'b', g: 'started' }, { k: 'c', g: 'new' }, { k: 'd', g: 'started' }, { k: 'e', g: 'new' }] as const
    expect(sortByStatusGroup([...rows], (r) => r.g).map((r) => r.k)).toEqual(['c', 'e', 'b', 'd', 'a'])
  })
})
```

And for `parseSearch`: an issue with `fields.status = { name: 'To Do', statusCategory: { key: 'new' } }` yields `statusCategory: 'new'`; an issue without `statusCategory` yields no `statusCategory` key.

- [ ] **Step 2:** Run `npx vitest run test/orchestrator-view.test.ts`. Expected: FAIL, `statusGroupOf` is not exported.
- [ ] **Step 3:** Add `statusCategory` to `JiraTicket` and to `parseSearch` (same optional-spread pattern as `priority`). Implement `statusGroupOf`, `sortByStatusGroup` and `STATUS_GROUP_LABELS` in `orchestrator.ts`. The name list is compared case-insensitively.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5:** Leave uncommitted.

### Task 3: Use the groups in "Start jobs" and the sidebar "Not started" list

**Files:**
- Modify: `src/renderer/src/dashboard/orchestrator/StartJobsDialog.vue:17-23, 79-96`, styles
- Modify: `src/renderer/src/dashboard/orchestrator/OrchestratorView.vue:360-386, 845-880`, styles

**Interfaces:**
- Consumes: `statusGroupOf`, `sortByStatusGroup`, `STATUS_GROUP_LABELS`, `JiraTicket.statusCategory` (Task 2); existing `lastClosedSession` (`OrchestratorView.vue:418`).

- [ ] **Step 1: Dialog.** Replace `liveLast(ticketRows)` (ticket rows only; MR rows keep `liveLast`) with `sortByStatusGroup(ticketRows, groupOfRow)`. `groupOfRow` builds the input from the row and `ticketOf(r)`: `isLive: r.isLive`, `hasWork`: a non-live session in `props.sessions` with `s.ticket === r.key`. Rows in group `new` get class `fresh`: a 1px accent border (`var(--accent)` or the closest existing accent variable in `base.css`) and a slightly lighter background. Other rows look as today.
- [ ] **Step 2: Sidebar.** Replace `ticketGroups` (`groupByStatus` by status name) with groups by `statusGroupOf`, in the order `new`, `started`, `live`, headed by `STATUS_GROUP_LABELS`, empty groups hidden. `hasWork` = `!!resumableOf(r)` or a job for `r.key` in `jobs.value`. Rows in `new` get the same `fresh` frame. The collapse toggle keeps working with the group key. Leave `groupByStatus` in `commandpanel.ts` if anything else still uses it; delete it and its test only if nothing does.
- [ ] **Step 3:** Run `npm run typecheck`, `npm run lint`, `npm test`. Expected: all pass.
- [ ] **Step 4: Check in the app** (Cockpit dev build, `npm run dev`): in both lists To Do/Backlog tickets come first with a frame; a To Do ticket with a closed session sits under "Started"; live ones last.
- [ ] **Step 5:** Leave uncommitted.

### Task 4: Repo hint and no silent `roots[0]`

**Files:**
- Modify: `src/main/tasks/projects.ts`
- Modify: `src/main/index.ts:4670-4680` (where `byTicket` is built for `getTaskRepos`)
- Modify: `src/renderer/src/dashboard/orchestrator/orchestrator.ts:42-46` (`repoChoices`)
- Modify: `src/renderer/src/dashboard/orchestrator/OrchestratorView.vue:870-872` (sidebar `<select>`)
- Test: `test/projects.test.ts`, `test/orchestrator-view.test.ts`

**Interfaces:**
- Produces: `export const hintRepo = (key: string, title: string, roots: { path: string; name: string }[]): string | null` in `projects.ts`.

- [ ] **Step 1: Write the failing tests**

```ts
describe('hintRepo', () => {
  const roots = [
    { path: 'C:/p/tigo-fo-web', name: 'tigo-fo-web' },
    { path: 'C:/p/tigo-fo-smarttv', name: 'tigo-fo-smarttv' },
    { path: 'C:/p/krs-fo-smarttv', name: 'krs-fo-smarttv' }
  ]
  it('matches the joined tag word and the prefix word', () => {
    expect(hintRepo('SOFKRS-1', '[FO_SMART_TV] x', roots)).toBe('C:/p/krs-fo-smarttv')
  })
  it('matches a web tag', () => {
    expect(hintRepo('SOFTIGO-2', '[FO_WEB] x', roots)).toBe('C:/p/tigo-fo-web')
  })
  it('returns null on a tie', () => {
    expect(hintRepo('SOFRMPT-3', '[FO_SMART_TV] x', roots)).toBeNull()
  })
  it('returns null when nothing matches', () => {
    expect(hintRepo('SOFXYZ-4', 'no tag', roots)).toBeNull()
  })
})
```

And in `orchestrator-view.test.ts`: `repoChoices({ roots: [{ path: 'C:/a', name: 'a' }], byTicket: {} }).repoFor('X-1')` is `null` (today it returns `'C:/a'`; update the existing test that pins the old fallback).

- [ ] **Step 2:** Run `npx vitest run test/projects.test.ts test/orchestrator-view.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `hintRepo`.
  - Words: the prefix (`ticketPrefix(key)`) lower-cased with a leading `sof` removed, if anything is left; the `[TAG]` (`ticketTag(title)`) split on `_` and `-`, lower-cased; and the tag joined without separators (`smarttv` from `SMART_TV`; `fosmarttv` for the whole tag is fine too).
  - Score each root: count the words contained in `name.toLowerCase()` or in that name with `-` and `_` removed.
  - Return the single root with the highest score ≥ 1, else `null`.
- [ ] **Step 4:** In `index.ts`, when building `byTicket`, use `repoForTicket(key) ?? hintRepo(key, ticketTitle(key), roots)`. `roots` is the same list returned as `roots` in that handler. In `repoChoices`, drop `?? roots[0]?.path`. In the sidebar `<select>`, add a first `<option value="" disabled>pick a repo</option>`.
- [ ] **Step 5:** Run `npm test`, `npm run typecheck`, `npm run lint`. Expected: all pass.
- [ ] **Step 6: Check in the app:** an `[FO_SMART_TV]` ticket preselects a smarttv repo; a ticket with no match shows "pick a repo" and Start is disabled, in both lists.
- [ ] **Step 7:** Leave uncommitted.

### Task 5: Session tile as a grid

**Files:**
- Modify: `src/renderer/src/dashboard/panel/TaskTile.vue` (template 30-55, styles)
- Modify: `src/renderer/src/dashboard/orchestrator/OrchestratorView.vue:786-834` (slot contents, only if a slot must move)

**Interfaces:** slot names stay `ticket-key`, `marks`, `chips`, `actions`. If one must move, update all three users: `OrchestratorView.vue`, `tasks/TicketList.vue:163`, `sessions/SessionWorkList.vue:19`.

- [ ] **Step 1:** Make `.tile` a grid with areas, matching the spec's layout:

```
"title  title"
"ident  pill"
"info   info"
"acts   acts"
```

  - `ident` = priority + key + tag.
  - `pill` = the `marks` slot, aligned right.
  - `info` = stage + MR info + the `chips` slot on one line, with `overflow: hidden; text-overflow: ellipsis; white-space: nowrap`.
  - `acts` = the `actions` slot.
  - Rows are `auto`, so an empty row collapses. Move the stage `<span>` out of `.top` into the `info` area. Badge and `.corner-mark` keep their absolute positions.
- [ ] **Step 2:** Run `npm run typecheck`, `npm run lint`, `npm test`. Expected: all pass.
- [ ] **Step 3: Check in the app**, through a `browser-recorder` or similar subagent if screenshots are needed (keep images out of the main session):
  - every sidebar tile shows the same rows in the same places;
  - nothing from before is missing (stage, Jira status, tokens, tag, pill, MR, pin, autonomy, sleep, stop);
  - the ticket list and the session work list still render.
- [ ] **Step 4:** Leave uncommitted.

### Task 6: Tile title falls back to the Jira cache

**Files:**
- Modify: `src/renderer/src/types.ts` (`Session`, near `jiraStatus?`)
- Modify: `src/main/index.ts:515-554` (`decorate`)
- Modify: `src/renderer/src/dashboard/orchestrator/OrchestratorView.vue:165` (`titleOf`)

**Interfaces:**
- Produces: `Session.jiraSummary?: string | null`.

- [ ] **Step 1:** In `decorate`, compute the final ticket first (`overrideTicket(inherited, ov)`), then set `jiraSummary: ticket ? appState.jira[ticket]?.summary ?? null : null`.
- [ ] **Step 2:** In `titleOf`, insert `s.jiraSummary` right after the `props.tickets` summary, before the job title.
- [ ] **Step 3:** Run `npm run typecheck`, `npm test`. Expected: pass.
- [ ] **Step 4:** Leave uncommitted. (Checked end to end in Task 8.)

### Task 7: `/ticket` bridge route

**Files:**
- Modify: `src/main/orchestrator/dispatcher.ts` (pure decision)
- Modify: `src/main/index.ts` (`bridgeRoutes`, near `/prompt` at ~2870)
- Test: `test/dispatcher.test.ts`

**Interfaces:**
- Produces:

```ts
export type TicketAttach =
  | { error: string }
  | { sessionId: string; key: string; isUnchanged: boolean }

export const decideTicketAttach = (
  input: { session: string; key: string; isForced: boolean },
  rows: { id: string; label: string; ticket: string | null }[],
  links: Map<string, string>,
  allIds: string[]
): TicketAttach
```

  - `rows` are the dispatchable (live) sessions with their current ticket.
  - `links` is `followLinks` (from → to).
  - `allIds` are the ids of all known sessions, used to resolve a prefix of a continued one.

- [ ] **Step 1: Write the failing tests** in `test/dispatcher.test.ts`:
  - `'refuses a key that is not a ticket'`: key `'hello'` → `{ error }` containing `not a ticket key`.
  - `'normalises the key'`: key `' sofkrs-12 '` → `key: 'SOFKRS-12'`.
  - `'refuses an unknown session'`: session `'deadbeef'`, no rows → `{ error: 'unknown or ambiguous session' }`.
  - `'follows a continuation to the live session'`: rows `[{ id: 'bbbbbbbb-2', label: 'x', ticket: null }]`, links `new Map([['aaaaaaaa-1', 'bbbbbbbb-2']])`, allIds `['aaaaaaaa-1', 'bbbbbbbb-2']`, session `'aaaaaaaa'` → `sessionId: 'bbbbbbbb-2'`.
  - `'refuses to replace another ticket without force'`: row ticket `'SOFKRS-1'`, key `'SOFKRS-2'` → `{ error }` containing `SOFKRS-1`; same with `isForced: true` → success.
  - `'same ticket again is unchanged'`: row ticket `'SOFKRS-2'`, key `'SOFKRS-2'` → `isUnchanged: true`.
- [ ] **Step 2:** Run `npx vitest run test/dispatcher.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `decideTicketAttach`.
  - Validate the key with the anchored ticket pattern from `src/main/tasks/ticket.ts`. Export a small `isTicketKey(text: string): boolean` there if there is none.
  - Resolve with `findSessionRef(rows, session)`. On a miss, find the single id in `allIds` starting with the reference (≥ 8 chars), walk `links` to the end, and match that id in `rows`.
- [ ] **Step 4:** Add the route `'/ticket'` to `bridgeRoutes`. Order of work:
  1. Call `decideTicketAttach` with `{ session: asString(body.session), key: asString(body.key), isForced: body.force === true }`, the rows from `dispatchableSessions()` mapped with each session's current ticket, `followLinks`, and `lastSessions.map((s) => s.id)`.
  2. On an error, return it.
  3. Otherwise: `appState = applyTicketOverride(appState, sessionId, key)`, `saveState(statePath, appState)`, `if (!appState.jira[key]) await fetchTickets([key])`, `void pushSessions()`.
  4. Return `{ session: sessionId.slice(0, 8), ticket: key, title: appState.jira[key]?.summary ?? null, status: appState.jira[key]?.status ?? null }`.
- [ ] **Step 5:** Run `npm test`, `npm run typecheck`, `npm run lint`. Expected: all pass.
- [ ] **Step 6:** Leave uncommitted.

### Task 8: `cockpit.js ticket` and the `jira-create` step

**Files:**
- Modify: `C:/Users/ASSET-17300/.claude/skills/_shared/cockpit.js` (`USAGE`, `parseArgs` at 40-48, command dispatch at ~223)
- Modify: `C:/Users/ASSET-17300/.claude/skills/jira-create/SKILL.md` (after step 5)

**Interfaces:**
- Consumes: bridge route `/ticket`, body `{ session, key, force }` (Task 7).

- [ ] **Step 1:** In `parseArgs`, treat `--force` like `--no-wait`: `args.force = true`, no value consumed.
- [ ] **Step 2:** Add the command:
  - `if (command === 'ticket')`: `session = args.session ?? process.env.CLAUDE_CODE_SESSION_ID`.
  - If it is missing, `fail('No session: pass --session REF or run this inside a Claude Code session.')`.
  - If `args.key` is missing, `fail` with the usage line.
  - Otherwise `printJson(await call('/ticket', { session, key: args.key, force: args.force === true }))`.
  - Add the usage text from the spec (section 1, CLI), plus `[--force]`.
- [ ] **Step 3:** Add a step 6 to `jira-create/SKILL.md`, as the spec's section 3 says:
  - Look up its own row in `cockpit.js sessions` by the `CLAUDE_CODE_SESSION_ID` prefix.
  - If it has no ticket, ask through AskUserQuestion: attach / do not attach.
  - On "attach", run `cockpit.js ticket --key <KEY>` and report the reply.
  - If Cockpit is not running, say so and stop that step.
  - Renumber the old step 6.
- [ ] **Step 4:** Run `node --check C:/Users/ASSET-17300/.claude/skills/_shared/cockpit.js`. Expected: no output, exit 0.
- [ ] **Step 5: End-to-end check in the dev build** (`npm run dev`, which runs its own bridge and rewrites `~/.claude/cockpit.json`; ask the user before starting it, since that takes over from the installed Cockpit):
  1. Open a free session with no ticket.
  2. In it, run `node …/cockpit.js ticket --key <an existing ticket assigned to the user>`.
  3. Expected reply: `{ session, ticket, title, status }`. The session's tile shows the Jira title and status, and the autonomy menu is enabled.
  4. Running it again with a different key is refused, and accepted with `--force`.
- [ ] **Step 6:** Leave uncommitted.
