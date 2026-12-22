# Live Zones, Seen Turns and Ticket Tabs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Split the command panel's Live view into state zones (Needs me, Working, Seen, Idle), track finished turns as unseen or seen, and show all live sessions of one ticket as one tile with tabs.

**Architecture:** Pure helpers in a new `livezones.ts` decide zones, seen turns, ticket groups and the "stay until left" hold. `PanelGrid` learns an optional tile id and tab strip, so one grid item can hold a group. `OrchestratorView` renders one `PanelGrid` per zone in the Live view; Pinned and Activity stay as they are.

**Tech Stack:** Electron 39, Vue 3.5 `<script setup>`, TypeScript, gridstack 14.1.0, vitest.

**Spec:** `docs/superpowers/specs/2026-11-25-live-zones-design.md`

## Global Constraints

- Named exports only, no `export default`.
- Every arrow function is assigned to a named `const`. Test `describe`/`it` callbacks are exempt.
- No comments in new code. Any comment that must be added starts with `// NOTE:`.
- Booleans and boolean-returning predicates get an `is` prefix.
- Smallest diff: do not reformat or rename untouched code.
- Pinned and Activity views do not change. Pinned sessions keep showing in both Pinned and Live.
- No commits. Leave every change in the working tree.
- The user is colour-blind: every new cue (zone header, unseen turn, tab needing input) carries an icon or text, never colour alone.
- Run from the repo root: `npx vitest run <file>` for one test file, `npm test` for all, `npm run typecheck`.

## Review Focus

1. A tile moving between zones keeps its terminal and pty alive. Pinned by a test in Task 4, and checked in the running app at the end.
2. A turn the user is watching when it ends is seen, and it does not jump to Needs me. Pinned by Task 3 tests on `isTurnUnseen` with a seen time equal to the end time.
3. After an app restart, seen turns stay seen. Pinned by Task 1 tests: `trackTurnEndedAt` uses `lastActive` on first sight, and `readSeenAt` round-trips.
4. Saved zone layouts survive sessions joining and leaving a ticket group, and the 24 h toggle. Pinned by a Task 2 test: `followLayout` keeps `ticket:` keys.
5. A session without a ticket, or with a lower-case ticket, groups correctly. Pinned by Task 1 `groupByTicket` tests.

---

### Task 1: Pure zone, seen and group helpers

**Files:**
- Create: `src/renderer/src/dashboard/livezones.ts`
- Test: `test/livezones.test.ts`

**Interfaces:**
- Consumes: `Session` from `src/renderer/src/types.ts` (`id`, `ticket: string | null`, `status: Status`, `lastActive: number`).
- Produces:
  - `type ZoneKey = 'needs-me' | 'working' | 'seen' | 'idle'`
  - `const ZONE_KEYS: ZoneKey[]` = `['needs-me', 'working', 'seen', 'idle']`
  - `trackTurnEndedAt(previous: Record<string, number>, sessions: Session[]): Record<string, number>`: keeps only sessions with status `checkout`. Each value is `previous[id] ?? s.lastActive`.
  - `isTurnUnseen(session: Session, turnEndedAt: Record<string, number>, seenAt: Record<string, number>): boolean`: true when status is `checkout` and `(seenAt[id] ?? -Infinity) < (turnEndedAt[id] ?? session.lastActive)`.
  - `markSeen(seenAt: Record<string, number>, id: string, now: number): Record<string, number>`: returns a new object.
  - `pruneSeen(seenAt: Record<string, number>, sessions: Session[]): Record<string, number>`: keeps the ids present in `sessions`.
  - `SEEN_AT_KEY = 'orch.turnSeen'`, `readSeenAt(): Record<string, number>`, `writeSeenAt(seenAt: Record<string, number>): void`. Use the localStorage try/catch pattern of `readLayout`/`writeLayout` in `commandpanel.ts`. Bad JSON and non-number values read as missing.
  - `zoneOf(session: Session, isUnseen: boolean, isNewCr: boolean): ZoneKey`: the first match wins. The order is `waiting` or unseen `checkout` → `needs-me`; `working` → `working`; `checkout` or `isNewCr` → `seen`; anything else → `idle`.
  - `interface LiveGroup { id: string; ticket: string | null; sessions: Session[] }`
  - `groupByTicket(sessions: Session[]): LiveGroup[]`:
    - The id is `` `ticket:${ticket.toUpperCase()}` ``, or the session id when there is no ticket.
    - Groups keep first-appearance order. Sessions inside a group keep input order.
  - `zoneOfGroup(zones: ZoneKey[]): ZoneKey`: the zone with the lowest `ZONE_KEYS` index. An empty list gives `idle`.
  - `holdZones(previous: Record<string, ZoneKey>, next: Record<string, ZoneKey>, heldId: string | null): Record<string, ZoneKey>`:
    - Returns `next`.
    - Exception: `heldId` keeps `previous[heldId]` when that exists and `next[heldId]` is not `needs-me`.
  - `pickTab(group: LiveGroup, storedId: string | undefined, zoneOfSession: (s: Session) => ZoneKey): Session`:
    - Returns the stored session when it is in the group.
    - Otherwise returns the first session with the most urgent zone.

- [ ] **Step 1: Write the failing tests** in `test/livezones.test.ts`. Build a `session(overrides)` factory like the one in `test/commandpanel.test.ts`, and cover:
  - `trackTurnEndedAt`:
    - drops a session that is not in `checkout`;
    - keeps the previous value;
    - uses `lastActive` for a new `checkout` session.
  - `isTurnUnseen`:
    - false when the seen time equals the end time;
    - true when the seen time is earlier;
    - true when there is no seen time;
    - false for any status other than `checkout`.
  - `zoneOf`:
    - `waiting` with `isNewCr` true gives `needs-me`;
    - `working` with `isNewCr` gives `working`;
    - seen `checkout` gives `seen`;
    - unseen `checkout` with `isNewCr` gives `needs-me`;
    - `idle` with `isNewCr` gives `seen`;
    - `idle` without it gives `idle`.
  - `groupByTicket`:
    - `'krs-1'` and `'KRS-1'` share the id `ticket:KRS-1`;
    - two sessions without a ticket make two groups with their session ids;
    - the order is stable.
  - `zoneOfGroup(['idle', 'working', 'seen'])` gives `working`, and `zoneOfGroup([])` gives `idle`.
  - `holdZones`:
    - the held id keeps `needs-me` when next says `seen`;
    - the held id moves when next says `needs-me` and previous was `seen`;
    - other ids follow next;
    - a held id without a previous zone follows next.
  - `pickTab`:
    - returns the stored id when it is present;
    - falls back to the most urgent session when the stored id is missing or gone.
  - `readSeenAt` after `writeSeenAt({ a: 5 })` gives `{ a: 5 }`. Garbage in localStorage gives `{}`. Use vitest's jsdom environment if the commandpanel tests use it; otherwise stub `localStorage` the way they do.
- [ ] **Step 2: Run** `npx vitest run test/livezones.test.ts`. Expected: FAIL, because the module does not exist.
- [ ] **Step 3: Implement** `livezones.ts` with the interfaces above.
- [ ] **Step 4: Run** `npx vitest run test/livezones.test.ts`. Expected: PASS.
- [ ] **Step 5: No commit** (user rule).

### Task 2: PanelGrid tile ids, tab strip and zone layout keys

**Files:**
- Modify: `src/renderer/src/dashboard/commandpanel.ts`. Change the `LayoutKey` type (line 37) and `followLayout` (lines 106–120).
- Modify: `src/renderer/src/dashboard/PanelGrid.vue`
- Create: `src/renderer/src/dashboard/TileTabs.vue`
- Test: `test/commandpanel.test.ts`

**Interfaces:**
- Consumes: `ZoneKey` from Task 1, `IdentityMark.vue` (props `identity`, `size`), `stageOf` in `commandpanel.ts`.
- Produces:
  - `LayoutKey = PanelViewKey | 'live-recent' | \`zone.${ZoneKey}\` | \`zone-recent.${ZoneKey}\``.
  - `followLayout` keeps every layout key that starts with `ticket:` unchanged, next to its current session-id rules.
  - New optional `PanelGrid` props, which Pinned does not pass. Without them, Pinned behaves exactly as today:
    - `tileIdOf?: (session: Session) => string`, default `s.id`;
    - `tabsOf?: (session: Session) => Session[]`, default none.
  - New `PanelGrid` emit `'select-tab': [session: Session]`.
  - `PanelGrid` `reveal(tileId: string)`. Pinned callers already pass session ids, which equal tile ids there.
  - `TileTabs.vue`:
    - props `tabs: Session[]`, `selectedId: string`, `identityOf: (s: Session) => Identity`, `titleOf: (s: Session) => string`, `isCallingOf: (s: Session) => boolean`;
    - emit `select: [session: Session]`;
    - each tab is a button with the identity mark (size 16), a truncated title and the stage icon;
    - a tab whose `isCallingOf` is true and that is not selected shows a `bell` icon and the text-free `aria-label` "needs you";
    - `role="tablist"` with `role="tab"` and `aria-selected`.

Notes for the implementer:
- In `PanelGrid`, `sessions` now holds one representative (the selected tab) per tile.
- Every place that uses `s.id` as a grid identity uses `tileIdOf(s)` instead: `keepOrder`, `ids`, `tileOf`, `gs-id`, `itemOf`, `placed`, the `v-for` key and `saveLayout`.
- `cells`, `bindCell` and `activeId` stay keyed by session id.
- Render `TileTabs` above `PanelCell` only when `tabsOf(s)` has two or more sessions.
- Key `PanelCell` by `s.id`, so switching a tab remounts the cell for the new session.
- `keepOrder` matches previous tiles by tile id, not session id.

- [ ] **Step 1: Write the failing test** in `test/commandpanel.test.ts`, inside the existing `followLayout` describe: `followLayout({ 'ticket:KRS-1': tile, gone: tile }, [])` returns `{ 'ticket:KRS-1': tile }`.
- [ ] **Step 2: Run** `npx vitest run test/commandpanel.test.ts`. Expected: FAIL on the new test only.
- [ ] **Step 3: Implement** the `LayoutKey` and `followLayout` change, then the `PanelGrid` props, emit and tile-id switch, then `TileTabs.vue`.
- [ ] **Step 4: Run** `npx vitest run test/commandpanel.test.ts` and `npm run typecheck`. Expected: PASS, with no type errors.
- [ ] **Step 5: No commit.**

### Task 3: Seen turns in the view and on the tile

**Files:**
- Modify: `src/renderer/src/dashboard/OrchestratorView.vue`. The area is around lines 196–208 (`waitingSince`, `acknowledged`, `acknowledge`), line 118 (`waitingCount`) and the left-column tile at line 586.
- Modify: `src/renderer/src/dashboard/PanelCell.vue`
- Modify: `src/renderer/src/dashboard/PanelGrid.vue` (pass-through prop)
- Modify: `src/renderer/src/dashboard/FocusOverlay.vue` (pass-through prop)
- Test: `test/livezones.test.ts`. Add tests only if Step 1 below finds a new pure rule.

**Interfaces:**
- Consumes: Task 1 helpers.
- Produces, in `OrchestratorView`:
  - `turnEndedAt` ref, recomputed with `trackTurnEndedAt` on each sessions or tick update, next to `trackWaitingSince`.
  - `seenAt` ref, initialised from `readSeenAt()`. It is written with `writeSeenAt` on every change and pruned with `pruneSeen(seenAt, live)`.
  - `isUnseenTurn(s: Session): boolean`.
  - `engagedId` ref `string | null`:
    - set on a cell's `focused` event;
    - cleared when that cell emits `left`;
    - left alone when the focus overlay is open on that session.
  - `markSessionSeen(s: Session): void`, called from `acknowledge`. Every `focused` path, including the overlay's, now marks the turn seen.
  - When `turnEndedAt` gains an id that equals `engagedId`, or equals the session open in the focus overlay (`activeSession`), mark it seen at once.
- `PanelCell`:
  - new prop `isTurnUnseen: boolean`. When it is true, the cell shows a "New turn" badge with the `check` icon. The style is calmer than the waiting pulse and does not animate.
  - new emit `left: [session: Session]`, fired on `focusout` of the cell root when `relatedTarget` is outside the root.
- `PanelGrid`:
  - new prop `isTurnUnseenOf: (s: Session) => boolean`, passed to `PanelCell`;
  - forwards `left`.
  - Pinned passes the same function, so the "New turn" badge also shows in Pinned. That is display only; the layout does not change.
- `waitingCount` (the "need you" pill) counts live sessions that are `waiting` or `isUnseenTurn`.
- The left column's turn-done tile gets a seen style (no emphasis) when `!isUnseenTurn(s)`.

- [ ] **Step 1: Check `lastActive`.** Read `src/main/aggregate.ts` around line 105 and how sessions refresh. Confirm that `lastActive` (the transcript `mtimeMs`) does not grow while a session stays in `checkout`. A grow would make a seen turn unseen again. Write the finding in the report. If it does grow, freeze the value in `trackTurnEndedAt` (already done by `previous[id] ?? …`) and say so.
- [ ] **Step 2: Implement** the view state, the `PanelCell` badge and the `left` emit, and the pass-through props.
- [ ] **Step 3: Run** `npm test` and `npm run typecheck`. Expected: all pass.
- [ ] **Step 4: No commit.**

### Task 4: Zones and ticket tabs in the Live view

**Files:**
- Modify: `src/renderer/src/dashboard/OrchestratorView.vue`. The Live grid block is at lines 775–805; `revealSession` and `pickSearch` at 470–485; `hiddenLiveIds` and `syncRetained` at 429–444.
- Test: `test/terminalpool.test.ts`

**Interfaces:**
- Consumes: Tasks 1–3, `retainTerminal`/`releaseRetained` in `terminalpool.ts`, and `isNewActivity`/`mrOfSession` from `commandpanel.ts` (the same rule `sectionOf` uses for `new-cr`).
- Produces:
  - `liveGroups = groupByTicket(liveShown)`.
  - The selected tab per group: `selectedTabs` ref `Record<string, string>`, stored in localStorage `orch.liveTabs`. It is read and written with try/catch. The value comes from `pickTab`.
  - The zone per group: `zoneOfGroup(group.sessions.map(zoneOfSession))`, passed through `holdZones` with `heldId` = the group id that contains `engagedId`. The previous zones live in a ref.
  - For each `ZoneKey` in `ZONE_KEYS` with at least one group, the view renders a header and a `PanelGrid`:
    - The header is a button with the zone icon, label and count of sessions:
      - `needs-me`: label "Needs me", icon `bell`;
      - `working`: label "Working", icon `play`;
      - `seen`: label "Seen", icon `check`;
      - `idle`: label "Idle", icon `moon`.
    - The `PanelGrid` gets:
      - `view` = `isLiveRecent ? \`zone-recent.${key}\` : \`zone.${key}\``, also used as its `:key`;
      - `sessions` = each group's selected session;
      - `tileIdOf` = the group id of that session;
      - `tabsOf` = the group's sessions;
      - `@select-tab`, which stores the selection and calls `markSessionSeen`.
    - Collapsed zones are stored in `orch.zones.collapsed` as a JSON array. The default is `['idle']`. A collapsed zone hides its grid.
    - Empty zones render nothing.
  - Retained terminals: `hiddenLiveIds` also includes sessions that are not a selected tab, and sessions in collapsed zones.
  - The empty-state text stays as it is, shown when `liveShown` is empty.
  - Search: `revealSession(id)` in Live:
    1. finds the group and zone;
    2. expands the zone if it is collapsed;
    3. selects the tab;
    4. waits `nextTick`;
    5. calls `reveal(groupId)` on that zone's grid.
    Keep one grid ref per zone in a `Map<ZoneKey, InstanceType<typeof PanelGrid>>` through function refs.
  - Picking a session in the left column while in Live also selects its tab, the same way.
  - A `Ctrl+F` pick and a left-column pick both call `markSessionSeen` for the picked session (spec: seen on pick).

- [ ] **Step 1: Write the failing test** in `test/terminalpool.test.ts`: `releaseTerminal(id)` followed by `acquireTerminal(id)` in the same tick returns the same terminal entry and does not call `closeTerminal`. Mock the same way the existing tests in that file do. This test proves that a tile moving between zone grids keeps its pty. If it already passes, keep it as a regression test and say so in the report.
- [ ] **Step 2: Run** `npx vitest run test/terminalpool.test.ts`.
- [ ] **Step 3: Implement** the zone rendering, grouping, tab selection, retention and search reveal.
- [ ] **Step 4: Run** `npm test` and `npm run typecheck`. Expected: all pass.
- [ ] **Step 5: No commit.**

### Task 5 (controller): Build and install

- [ ] Run `npm test` and `npm run typecheck`. Expected: all pass.
- [ ] Run `npm run build:win` in the background. Expected: it exits 0 and a new installer appears in `dist/`.
- [ ] Install the new build the same way as the previous panel-polish install, then confirm the new `app.asar` timestamp.
- [ ] Report the items that still need checking by hand in the running app, marked "niesprawdzone" where not verified:
  - zone moves keep the terminal alive;
  - the hold until the user leaves a tile;
  - the "New turn" badge;
  - tabs;
  - `Ctrl+F` into a collapsed zone or a tab.
