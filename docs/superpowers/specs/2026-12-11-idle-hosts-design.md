# Close a ticket's dev server and Chrome when its sessions go idle — design

## Why

With several tickets open, each one keeps its own dev server (vue-cli plus two fork-ts-checker workers with a 2 GB limit each) and its own debug Chrome (about 750 MB for one ticket, measured on 11.12). Today they close only 30 minutes after the ticket has **no live session at all** (`closeIdleHosts`, `src/main/index.ts:3059`). A session that finished its turn stays live until it sleeps after 8 hours of inactivity, so a ticket nobody works on keeps its server and Chrome for up to about 8.5 hours. The user runs out of RAM and CPU when several tickets are open.

Success: a ticket whose sessions are not working and not waiting, and whose Chrome the user is not using, frees its server and Chrome after 60 minutes. The next time a session or the user needs them, they start again as today.

## Current state (verified in code at 4c74f3d)

- `closeIdleHosts` runs every 60 s (`checkIdleHosts`, `index.ts:4762`). It collects open hosts (running servers, plus ticket Chromes whose debug port answers), builds `liveTickets` from live sessions (their ticket, the ticket in their project path, MR sessions mapped to their ticket), and passes them to `idleHosts` (`src/main/devserver/hostidle.ts`).
- `idleHosts(openKeys, liveTickets, idleSince, now)` starts an idle clock for each open key not in `liveTickets`, closes it after `HOST_IDLE_MS` (30 min), and resets the clock for keys in `liveTickets`. The clock also never starts before the server's `startedAt`.
- Closing calls `stopServer(key)` and `closeChrome(key)`. These are Cockpit's own stops: they do not add the key to the user-stopped set, so `cockpit.js server --ticket` and `cockpit.js chrome --ticket` start them again on the next call.
- The renderer tells the main process which session the user is looking at in a ticket or MR page (`viewing-session` IPC, `viewingSessionId`, `index.ts:437`).

## Goals

1. A ticket's host is **in use** while any of these holds:
   - one of its live sessions has status `working` or `waiting`;
   - its debug Chrome is in use: a page of it has focus, or had a pointer or key input in the last 2 minutes;
   - the user has a session of that ticket open in Cockpit's ticket or MR page (`viewingSessionId`).
2. A host that is not in use for **60 minutes** is closed: server stopped and Chrome closed, as today.
3. Coming back stays as today: on demand, through `cockpit.js server/chrome` or the user's Start button. *(User's decision.)*

## Non-goals

- No automatic restart when a session starts working again.
- No change to the user-stopped set, the start-request dialog, sleep after 8 h, or the shared 9222 Chrome.
- No change to Chrome profiles or ports.

## Approaches

- **Threshold:** 60 minutes *(user's decision, over 15 and 30)*.
- **Protecting manual testing:** Chrome in use keeps the host *(user's decision)*, over "only while the ticket is open in Cockpit" and over asking before every close. The open-ticket rule is kept as an extra signal.
- **How to see Chrome use:** over the debug port, which Cockpit already uses (`isChromeDebugUp`, `closeChrome`). For each `page` target, `Runtime.evaluate` returns `document.hasFocus()` and the time of the last `pointerdown`/`keydown`, from a capture-phase listener that the same evaluate installs once per document. *(Controller's call: no extension and no OS window polling; a new document after navigation simply gets the listener on the next check.)* A page whose input time is unknown counts as no input.

## Design

- `hostidle.ts`: `HOST_IDLE_MS` becomes 60 minutes. `idleHosts` keeps its signature; its second argument now means "tickets in use". Existing tests are updated for the new value.
- New pure helper in `hostidle.ts`: `isChromeInUse(pages: { isFocused: boolean; lastInputAt: number | null }[], now: number): boolean`, true when any page is focused or had input within `CHROME_INPUT_MS` (2 minutes). Tested.
- New main-process function next to `closeChrome`: reads `/json/list` on the ticket's port, evaluates the probe in each `page` target with a short timeout, and returns the page states. Any error counts as "not in use" for that page.
- `closeIdleHosts` builds the in-use set from:
  - live sessions with status `working` or `waiting` (same key mapping as today, including MR sessions);
  - the ticket of `viewingSessionId`, if any;
  - every open Chrome key whose pages are in use.

  Only Chromes that are open are probed, once per 60 s tick.

## Constraints

- Branch `feat/needs-me-bar` (same working tree as the Needs me bar). No commits unless the user asks.
- The user's code style: named exports only, named arrow functions, no comments, boolean names start with `is`, smallest diff.
- Pure logic gets vitest tests. Run the tests and both typechecks.
- Verify in the running app: a ticket with an idle session and an open Chrome is in use while its page is focused and not in use after input stops. Use a shortened threshold only for the check, never shipped.

## Left to the builder

- The probe's exact script and timeouts.
- Whether to probe Chromes in parallel.
