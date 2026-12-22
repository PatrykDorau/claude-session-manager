# Command panel v2, batch CR replies, draft resolve and background-safe Chrome — design

## Why

The command panel is where the user runs all their parallel work, and it has outgrown its first version:

- Answering code review on several of their own MRs means opening each MR and clicking "Address comments" one by one.
- The panel only shows a grid of pinned sessions. The user wants a second grid with every live session, and a layout they can shape: column count, tile sizes, one session in focus, a terminals-only full screen.
- The left column is one long list that mixes live sessions, jobs and every not-started ticket and MR. It is hard to see which sessions are working right now and which are worth pinning.
- Draft replies in the pending review cannot be switched between "resolve the thread" and "keep it open" after they are created.
- Browser tests driven through Playwright sometimes stall because the debug Chrome window or tab is not in front.

## Goals

1. One button opens a popup with every MR of the user's that has unresolved threads. The user picks which ones, and each pick starts an address-comments session that gets pinned.
2. The command panel has two views, **Pinned** and **Live**, both grids of real Claude terminals, with a user-shaped layout (gridstack.js), an active session and a full-screen mode.
3. The left column is grouped into coloured, iconed, bordered sections, with sessions working right now at the top.
4. Every reply draft in the pending review has a "Resolve thread" checkbox, on by default, that changes the draft in GitLab.
5. Cockpit's debug Chrome keeps running timers and rendering when it is covered or minimised, and the browser-driving skills bring their page to the front.

## Non-goals

- No automatic pinning beyond what already exists (started jobs and the new batch-address sessions).
- No change to the address-comments skill or to the prompt `startAddress` sends.
- No publishing of drafts or resolving of threads outside "Submit review"; the checkbox only changes the draft.
- No new way to start ticket jobs; "Start jobs…" and the "Not started" rows stay.

## Anti-goals

- The batch popup must never start a session without the user confirming the selection.
- Pinned-view layout must not be lost or reshuffled when a session is continued under a new id through `/clear` (pins already follow `continuedAs`; the layout must follow too).
- Terminals must not end up with a wrong column count after a gridstack drag or resize (the bug fixed on 2026-11-24 in `ClaudeTerminal.vue` / `terminalpool.ts` must not come back).

## Approaches (grid layout)

1. **CSS grid with spans.** Extend today's CSS grid: 1–3 columns, each tile spans 1–3 columns × 1–2 rows, adjustable row height. No dependency, but sizes snap to a coarse grid.
2. **gridstack.js (chosen by the user).** Tiles are dragged and resized freely with the mouse and the layout is saved. The most freedom over sizes; the cost is a new dependency and care around refitting xterm on every drag/resize.
3. Floating desktop-style windows. Rejected: with 7+ live sessions it turns into clutter.

The other parts (popup, sections, resolve checkbox, Chrome flags) each had one sensible way and were agreed in the conversation.

## Design

### 1. Batch "Reply to CR" popup

- A header button in the command panel: message icon, label "Reply to CR", with a badge counting the user's open MRs (`author === myName`, `state === 'opened'`) with `openThreads > 0`. Hidden when the count is 0.
- Clicking opens a modal listing those MRs. On open, it loads `window.api.getMrStatus(key)` for each listed MR in parallel and, for every unresolved resolvable discussion, looks at the author of its last note:
  - last note by someone else → the thread **waits for the user**;
  - last note by the user → the thread is **answered, waiting for the reviewer**.
- Each row: checkbox, project, `!iid`, title, and a summary such as "2 wait for you · 1 your reply last". A row shows a spinner until its status loads; on failure it shows the error and stays selectable on `openThreads` alone.
- Default selection: rows with at least one thread waiting for the user are checked; rows where every unresolved thread has the user's reply last are unchecked and marked "your reply is last". The user can change any checkbox. *(Builder's call agreed in conversation as the proposal.)*
- A row whose MR already has a live **address** session (the `-cr` session `startAddress` creates, found with the address-session lookup, not `findMineSession`, which also matches the ticket's work session) is disabled with "session running". An MR whose work session is still open stays selectable. *(Builder's call.)*
- "Start (N)" calls `window.api.startAddress(key)` for each checked row, sequentially, collects the returned `sessionId`s and pins them in the Pinned view (same mechanism as `pinStarted` / `awaiting`). Errors are listed in the modal; successful rows close out. The modal closes when everything succeeded.

### 2. Pinned and Live views

- The header tabs become **Pinned · Live · Activity** (Activity stays as today).
- **Pinned** shows the pinned live sessions (`pinnedSessions`), **Live** shows every live session (`panelSessions`). Both render tiles with the existing `PanelCell` (top bar + `ClaudeTerminal`).
- A Live tile for a session that runs in VS Code shows the existing `ClaudeTerminal` idle card ("Take over here"); no change there.
- Each Live tile's top bar has a pin/unpin button, so pinning can happen straight from the Live view.

#### Layout with gridstack.js

- Dependency: `gridstack@14.1.0` (pinned exact version), imported from npm and bundled by electron-vite; its CSS imported in the component.
- One gridstack instance per view. Default: 3 columns wide, new tiles 1 column × a default height, placed in the first free slot, vertical float off (tiles pack upward), page scrolls vertically when tiles do not fit.
- A column setting in the view toolbar: 3 (default) / 2 / 1, a fixed count, not tied to the number of tiles. Changing it calls gridstack's `column(n)` and rescales tiles. *(Builder's call.)*
- Tiles are moved by dragging the top bar (the existing drag-to-reorder in `PanelCell` is replaced by gridstack's) and resized from the bottom-right handle.
- Layout is saved per view in `localStorage` (`orch.layout.pinned`, `orch.layout.live`, plus `orch.columns.<view>`), wrapped in try/catch like the existing pins. Tiles whose session is gone are dropped from the saved layout on the next save.
- The layout key is the **session id**, not `cellKey` (which collides: a ticket's work session and its `-cr` address session share the ticket key, and sessions without a ticket change id on `/clear`). When a session is continued under a new id, the saved entry is rewritten to the new id the same way `resolvePins` rewrites pins. The existing `orch.cellLooks` (colour/title per `cellKey`) stays as it is. *(Builder's call.)*
- Vue owns the list of tiles; gridstack is told about added/removed tiles with `makeWidget` / `removeWidget` after Vue renders, never the other way around.
- **Terminal fit:** after every gridstack `resizestop`, `dragstop` and `column` change, the affected tiles' terminals refit. `ClaudeTerminal`'s `ResizeObserver` on its host already schedules a fit; the builder must confirm it fires for gridstack changes, and otherwise trigger a fit through an exposed method. The fit must go through `syncPtySize`.

#### Active session

- Each tile's top bar gets an "expand" button. Double-clicking the top bar keeps its current meaning (rename the tile title). *(Builder's call.)*
- Expanding opens the tile as an overlay above the grid, about 85% of the panel, with a dimmed backdrop. The overlay is closed only by its button or by `Ctrl+Shift+E` (which also opens the overlay for the focused tile). Esc and backdrop clicks do **not** close it: Esc must always reach the terminal, where it interrupts Claude, and the user does not want to close it by accident. The grid keeps the tile's slot empty while it is out.
- Only one session is active at a time. The overlay moves the pooled terminal element (`showTerminalIn`) into the overlay and back, so the terminal keeps its scrollback and the pty gets resized both ways.

#### Full screen

- A toolbar button or `Ctrl+Shift+F` hides the app chrome, the panel header and the left column, and puts the Electron window into full screen through a new IPC (`set-full-screen`, calling `BrowserWindow.setFullScreen`). Only the current view's grid stays.
- The same button (kept visible as a small floating control in full screen) or `Ctrl+Shift+F` leaves full screen. Esc never leaves it. Leaving restores the window state it had before.
- Both shortcuts are caught in a capture-phase key listener on the panel, so they work while a terminal has focus, and are not forwarded to the terminal. No other keys are intercepted.

### 3. Left column sections

- The column keeps only these sections, in this order, each with a header showing an icon, a label and a count, collapsible (collapse state in `localStorage`):
  1. **Working now** — green accent: left border, pulsing status dot, spinner icon, and how long it has been working (from `lastActive` / the turn start the session store already has; builder picks the field).
  2. **Waits for you** — amber accent and a bell icon; sessions with `status === 'waiting'` or a checkout state.
  3. **New CR or MR changes** — purple accent and a message icon with the count of new notes; idle sessions whose MR has new comments or new commits since the user last looked.
  4. **Idle** — muted, no accent.
  5. **Jobs** — today's list of jobs without a live session.
  6. **Not started** — today's search and groups, collapsed by default.
- A session sits in the highest section it matches (working > waiting > new CR > idle). A "new CR" chip still shows on sessions in higher sections.
- Pinned sessions carry a pin icon in the row.
- **"New since last look" counts only other people's activity.** The user's own replies and pushes (including those made by address sessions) never count.
  - The main process adds two fields to each MR item when it builds the MR list: `othersNotes` (number of notes not written by the user) and `headAuthor` (author of the MR's head commit, or whether it is the user). The builder picks the cheapest GitLab source for them; per-note authorship already exists in `getMrStatus` (`MrNote.isMine`).
  - The panel stores, per MR key, the `othersNotes` count and `sha` the user last saw (`localStorage`, `orch.seen`). New = current `othersNotes` greater than seen, or `sha` changed and the head commit is not the user's.
  - Opening the session or the MR from the panel, or pinning it, marks it seen. The first time an MR is seen at all, its current values become the baseline (no flood of "new" on first run).
- Colours come from the existing dashboard tokens where they exist (`--warn`, `--accent`), with new tokens added to the theme for the green and purple accents if missing.

### 4. Resolve checkbox on pending drafts

- In `MrDraftsBar.vue`, every draft that replies to a thread (`replyTo` set) shows a "Resolve thread" checkbox bound to `isResolving`, replacing the static "resolves thread" text.
- GitLab's update-draft API (`PUT .../draft_notes/:id`) accepts only `note` and `position`; `resolve_discussion` can be set only on create. So toggling **deletes the draft and creates it again** with the same body, the same `in_reply_to_discussion_id` and the new `resolve_discussion`. The user accepted that the draft gets a new id and may move in the list.
- Toggling sends a new review action `{ kind: 'draft-resolve'; id: number; isResolving: boolean }`, handled in `src/main/index.ts` by a new `setDraftResolving` in `mractions.ts`: create the new draft first, and delete the old one only after the create succeeded, so a failure never loses the reply. If the delete then fails, report it (the user would see two drafts). The bar refreshes the drafts afterwards. On error the checkbox reverts and the error shows in the bar.
- New drafts keep resolving by default (`isResolving !== false` already). Drafts created elsewhere without the flag show unchecked, which is the truth; the user ticks them.

### 5. Background-safe debug Chrome

- `chromeArgs` in `src/main/serverprofile.ts` adds `--disable-background-timer-throttling`, `--disable-backgrounding-occluded-windows` and `--disable-renderer-backgrounding`. They take effect when a ticket's Chrome is next started; a running Chrome keeps its flags.
- These flags do not help an inactive tab inside a window (it stays `hidden` and stops rendering). The browser-driving skills (`browser-recorder` agent, `run-smarttv-app`, `browser-verify`) are updated to call `page.bringToFront()` before driving and to keep one app tab per window. These skill files live under `C:/Users/ASSET-17300/.claude/`, outside this repo.

### 6. Session identity: icon and colour (added 2026-11-24)

- Why: the user remembers which tile is which by a fixed icon and colour, so tiles must be recognisable at a glance without reading the ticket key.
- Every live session gets an identity `{ icon, color }`, assigned automatically on first sight and kept for good (`localStorage` `orch.identity`, keyed by session id and rewritten along `continuedAs` like the layout).
- Assignment picks a pair not used by any other live session: first an unused colour from a fixed palette of 8 distinct colours, then an unused icon from a fixed set of at least 12 icons; when everything is taken, the least-used pair.
- The identity shows everywhere the session appears: the grid tile (icon before the key, coloured border and tinted top bar), the left-column row (icon + colour stripe), the active-session overlay and the Reply-to-CR popup row when the MR has a live session.
- The tile's existing palette (`CellLook.color`) gains an icon picker; a manual colour or icon overrides the automatic one. *(Controller's call, stated to the user.)*

### 7. Waiting tiles draw attention (added 2026-11-24)

- Why: with many terminals on screen, the user must notice at once which sessions wait for their input.
- A tile whose session has `status === 'waiting'` gets a pulsing amber glow around its border (on top of the identity colour) and a badge in the top bar: bell icon, "Waits for you" and how long it has been waiting.
- The pulse stops once the user focuses that tile's terminal; the badge stays while the session waits. A new wait (status leaves `waiting` and comes back) pulses again.
- Applies in both views, the active-session overlay and full screen. Nothing moves or pops up on its own. *(Controller's call, stated to the user.)*

## Constraints

- Code style from the user's global rules: named exports only, every arrow function assigned to a `const`, no comments, boolean names with `is`.
- Smallest reasonable diff per part; the parts can be built and shipped independently in the order 5, 4, 1, 3, 2.
- Unit tests (vitest) for the pure helpers: CR thread classification, default selection, section assignment, "new since last look", layout save/restore with `continuedAs`.
- No commits by the builder; the user reviews the working tree.

## Left to the builder

- Exact colours, spacing, icon names (from the existing `Icon.vue` set) and the default tile height.
- Whether the batch popup lives in its own component (expected: `ReplyToCrDialog.vue`) and where the helpers go (expected: `commandpanel.ts`).
- Which `Session` field gives "working since".
- How gridstack's DOM is wrapped in a Vue component, as long as Vue owns the tile list.
