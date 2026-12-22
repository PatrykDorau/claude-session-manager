# Needs me bar Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show every session that needs the user in one bar above the command-panel grids, and mark such tiles with a shape-based icon and outline.

**Architecture:** A pure helper `needsMeEntries` in `dashboard/panel/needsme.ts` picks and orders the sessions. A presentational `NeedsMeBar.vue` renders them as chips and emits `pick`. `OrchestratorView.vue` feeds it and routes `pick` to the existing `pickSearch`. `PanelCell.vue` gets the icon and the dashed outline.

**Tech Stack:** Electron, Vue 3 `<script setup>` + TypeScript, vitest.

**Spec:** `docs/superpowers/specs/2026-12-11-needs-me-bar-design.md`

## Global Constraints

- Branch `feat/needs-me-bar` (based on 4c74f3d). No commits unless the user asks; the "Commit" steps below are skipped.
- Named exports only, named `const` arrow functions (also in templates' handlers when defined in script), no comments, boolean names start with `is`, smallest diff.
- The status bar, tray and taskbar overlay are not changed.
- No automatic reordering of the grid or the left column.
- Checks: `npx vitest run`, `npx vue-tsc --noEmit -p tsconfig.web.json`, `npx tsc --noEmit -p tsconfig.node.json` (its TS6307 errors pre-exist).

## Review Focus

- A session that needs the user but is hidden by the 24 h filter or not pinned while the Pinned view is open: it must still be in the bar (test in Task 1, input is the full live list).
- A waiting session with no `waitingSince` entry yet (first render): ordered as waiting, does not crash (test in Task 1).
- An unseen turn with no `turnEndedAt` entry (after restart): falls back to `lastActive` (test in Task 1).
- A non-live session in the input: never in the bar (test in Task 1).
- Many chips in a narrow panel: they wrap and the grid below keeps its height (checked in the running app, Task 4).

---

### Task 1: Ordering helper

**Files:**
- Create: `src/renderer/src/dashboard/panel/needsme.ts`
- Test: `test/needsme.test.ts`

**Interfaces:**
- Produces:
  - `export type NeedsMeKind = 'waiting' | 'turn'`
  - `export interface NeedsMeEntry { session: Session; kind: NeedsMeKind; since: number }`
  - `export const needsMeEntries = (sessions: Session[], isUnseenTurn: (s: Session) => boolean, waitingSince: Record<string, number>, turnEndedAt: Record<string, number>, now: number): NeedsMeEntry[]`

Rules: only `isLive` sessions. `status === 'waiting'` → kind `waiting`, `since = waitingSince[id] ?? now`. Else `isUnseenTurn(s)` → kind `turn`, `since = turnEndedAt[id] ?? s.lastActive`. Waiting entries first, then turns; inside each kind ascending `since` (oldest first); ties keep input order.

- [ ] **Step 1: Write the failing tests** in `test/needsme.test.ts`, using the fixture `const s = (id, over = {}) => ({ id, isLive: true, status: 'idle', lastActive: 0, ticket: null, continuedAs: null, ...over }) as Session`:
  - `it('puts waiting before turns, oldest first')`: sessions `a` checkout (unseen, turnEndedAt 5), `b` waiting (waitingSince 30), `c` waiting (waitingSince 10), `d` checkout (unseen, turnEndedAt 2); expect ids `['c', 'b', 'd', 'a']` and kinds `['waiting', 'waiting', 'turn', 'turn']`.
  - `it('skips sessions that need nothing')`: `idle`, `working`, and a seen checkout (`isUnseenTurn` returns false) → `[]`.
  - `it('skips sessions that are not live')`: waiting with `isLive: false` → `[]`.
  - `it('uses now for a waiting session without a start')`: waiting `a`, empty `waitingSince`, `now = 99` → `since` 99.
  - `it('falls back to lastActive for a turn without an end')`: checkout unseen `a`, `lastActive: 7`, empty `turnEndedAt` → `since` 7.

- [ ] **Step 2: Run** `npx vitest run test/needsme.test.ts`. Expected: FAIL, module not found.

- [ ] **Step 3: Implement `needsMeEntries`** in `src/renderer/src/dashboard/panel/needsme.ts` by the rules above.

- [ ] **Step 4: Run** `npx vitest run test/needsme.test.ts`. Expected: 5 passed.

- [ ] **Step 5: Commit** — skipped (Global Constraints).

### Task 2: Icons and tile cue

**Files:**
- Modify: `src/renderer/src/dashboard/ui/icons.ts` (add two entries next to `bell`)
- Modify: `src/renderer/src/dashboard/panel/PanelCell.vue` (row1 after the grip `:103`; root classes `:91-97`; styles after `.turn-badge`)

**Interfaces:**
- Produces: icon names `alert` and `flag`, used by Task 3.

- [ ] **Step 1: Add icons** to `icons.ts` in the existing 24×24 stroke-path style:
  - `alert`: `'<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4"/><path d="M12 17h.01"/>'`
  - `flag`: `'<path d="M4 22V4"/><path d="M4 4h13l-2 4 2 4H4"/>'`

- [ ] **Step 2: Tile icon.** In `PanelCell.vue` row1, right after `<span class="grip">⠿</span>`: when `waitingSince !== null`, an `<Icon name="alert" :size="14" />` in a `span.attn.waiting` with `title="Waits for you"` and `aria-label="Waits for you"`; else when `isTurnUnseen`, `<Icon name="flag" :size="14" />` in `span.attn.turn` with `title`/`aria-label` `"Finished turn, not checked yet"`. `.attn` is `flex: none`, `.attn.waiting` in `var(--warn)`, `.attn.turn` in `var(--ok)`.

- [ ] **Step 3: Dashed outline.** Add `'is-turn-unseen': isTurnUnseen && waitingSince === null` to the root classes. Style: `border-color: var(--ok); outline: 3px dashed color-mix(in srgb, var(--ok) 55%, transparent); outline-offset: -5px;` No animation.

- [ ] **Step 4: Run** `npx vue-tsc --noEmit -p tsconfig.web.json`. Expected: no errors.

### Task 3: NeedsMeBar component

**Files:**
- Create: `src/renderer/src/dashboard/panel/NeedsMeBar.vue`

**Interfaces:**
- Consumes: `NeedsMeEntry` (Task 1), icons `alert`/`flag` (Task 2), `formatWait` from `./commandpanel`, `IdentityMark` from `../ui/IdentityMark.vue`, `Identity` type from `./commandpanel`.
- Produces: `NeedsMeBar` with props `{ entries: NeedsMeEntry[]; labelOf: (s: Session) => string; titleOf: (s: Session) => string; identityOf: (s: Session) => Identity; now: number }` and emit `pick: [id: string]`.

- [ ] **Step 1: Write the component.** Root `div.needs-me` with `role="list"`, rendered only when `entries.length`. One `button.chip` per entry (`role="listitem"`, `:class="entry.kind"`) that emits `pick` with `entry.session.id`. Content: the kind icon (`alert` for `waiting`, `flag` for `turn`, size 12), `IdentityMark`, `span.label` with `labelOf`, `span.title` with `titleOf` (ellipsis, `max-width: 22ch`, full text in the button `title`), `span.time`: waiting → `formatWait(now - since)`, turn → `` `done ${formatWait(now - since)} ago` ``.
- Style: `display: flex; flex-wrap: wrap; gap: 6px; padding: 6px 8px; flex: none;` and a bottom border `var(--line-2)`. Chips `inline-flex`, `min-width: 0`, `border-radius: 9px`; `.waiting` solid `var(--warn)` border; `.turn` dashed `var(--ok)` border.

- [ ] **Step 2: Run** `npx vue-tsc --noEmit -p tsconfig.web.json`. Expected: no errors.

### Task 4: Wire into OrchestratorView and verify

**Files:**
- Modify: `src/renderer/src/dashboard/orchestrator/OrchestratorView.vue` (imports; a computed near `needsAttention` `:248`; template at the top of `section.grids` `:915`)

**Interfaces:**
- Consumes: `needsMeEntries` (Task 1), `NeedsMeBar` (Task 3), existing `live`, `isUnseenTurn`, `waitingSince`, `turnEndedAt`, `now`, `labelOf`, `titleOf`, `identityFor`, `pickSearch`.

- [ ] **Step 1: Computed.** `const needsMe = computed(listNeedsMe)` with `const listNeedsMe = (): NeedsMeEntry[] => needsMeEntries(live.value, isUnseenTurn, waitingSince.value, turnEndedAt.value, now.value)`.

- [ ] **Step 2: Template.** As the first child of `section.grids` (before the full-screen exit button), `<NeedsMeBar v-if="view !== 'activity'" :entries="needsMe" :label-of="labelOf" :title-of="titleOf" :identity-of="identityFor" :now="now" @pick="pickSearch" />`.

- [ ] **Step 3: Run all checks.** `npx vitest run` (all pass, 5 new), `npx vue-tsc --noEmit -p tsconfig.web.json` (no errors), `npx tsc --noEmit -p tsconfig.node.json` (only pre-existing TS6307).

- [ ] **Step 4: Verify in the running app.** Build and install per `docs/superpowers/handoff.md` (setup file name follows the current `package.json` version). Check as text, not screenshots, unless the user asks: with a waiting session and an unseen finished turn present, the bar shows both chips in the right order; clicking a chip of an unpinned session in Pinned view switches to Live and focuses its tile; clicking a turn chip removes it (seen); a tile shows the triangle or flag at the start of its header; with many chips in 1-column narrow layout the chips wrap. Also check the open point from the spec: whether picking a pinned session marks its turn seen. If it does not, report it; do not widen the change without asking.

- [ ] **Step 5: Commit** — skipped (Global Constraints).
