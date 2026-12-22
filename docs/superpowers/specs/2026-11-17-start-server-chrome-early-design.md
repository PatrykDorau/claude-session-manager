# Start the dev server and Chrome together with a ticket session — design

## Why

When a ticket starts (`startTask`), Claude starts the dev server and the ticket's Chrome only later, through `cockpit.js server` / `chrome`, when it gets to the repro step. The user waits for them at that point. Cockpit already knows the worktree as soon as the session starts, so it can warm both up in parallel with Claude's first steps.

## Goals

- After a ticket session starts (both VS Code and background mode), Cockpit:
  1. waits for the worktree folder (as today) and links `node_modules` (as today);
  2. starts the ticket's dev server through the same code as the `/server` bridge route;
  3. once the server answers with a URL, opens the ticket's Chrome on that URL through the same code as the `/chrome` bridge route.
- When Claude later runs `cockpit.js server` / `chrome`, it gets the already running server and Chrome back (both routes already reuse them).
- A failure in warm-up never fails the start. It is logged, and the Server tab shows the server's state as today.

## Non-goals

- No setting to turn it off (designer's call; it can be added if it gets in the way).
- No change to the start prompt or to the popover.
- Resumed sessions and MR review sessions do not warm up anything.

## Approaches

There is one sensible way: reuse the bridge route functions after the existing `waitForFolder` + `linkNodeModules` step. Starting from the renderer would depend on the dashboard being open. A separate CLI call would duplicate what the routes already do.

## Design

- A small orchestration function `warmUpTask(steps)` in `src/main/tasks.ts` with injected steps, so it can be tested without Electron:
  - signature: `{ waitFolder: () => Promise<boolean>; link: () => void; startServer: () => Promise<{ url?: string; error?: string }>; openChrome: (url: string) => Promise<unknown>; log: (message: string) => void }`, returning `Promise<void>`;
  - order: `waitFolder` → if false, log and stop; `link`; `startServer` → on error or no URL, log and stop; `openChrome(url)`; any thrown error is logged.
- In `startTask`, both modes call it fire-and-forget after Claude has started, with the real `waitForFolder(worktree, 30000)`, `linkNodeModules`, `bridgeRoutes['/server']({ ticket: key, cwd: worktree })` and `bridgeRoutes['/chrome']({ ticket: key, cwd: worktree, url })`. This replaces the separate `waitForFolder` + `linkNodeModules` calls only in background mode. In VS Code mode the existing awaited folder wait and link stay, because opening VS Code needs them, and warm-up then only starts the server and Chrome.
- Tests:
  - the full happy path calls the steps in order;
  - a missing folder stops before `link`;
  - a server error stops before `openChrome`;
  - a throwing step is logged and does not reject.

## Left to the builder

- How to pass "folder already linked" for VS Code mode (e.g. `waitFolder` resolving `true` immediately and `link` as a no-op).
