# Finished-turn notifications, jump key and status bar — design

## Why

The user misses sessions where Claude finished its turn: nothing tells them, so the sessions sit in "check output". After a notification they have no fast way to land on the session that needs them. They also do not remember Cockpit's shortcuts, so the shortcuts should be visible, together with a few indicators, in a very small bar at the bottom of the dashboard.

## Goals

1. **Finished-turn notification.** When a live session moves into `checkout`, Cockpit shows a desktop notification with no sound: "Claude finished: <ticket · title>", with Claude's last message clipped as the body. Clicking it opens the session (`focusInDashboard`). It is skipped when the user is already looking at that session: the dashboard window is focused and the session is the one shown (selected session tab of the open ticket or MR, or the selected Inbox row). One notification per transition, as `notifiedWaiting` does for `waiting`.
2. **Global jump key `Ctrl+Alt+Space`.** From anywhere it brings up the dashboard (opening it if needed) on the Inbox, with the oldest `waiting` session selected, or the oldest `checkout` session if none waits. Each further press selects the next Inbox row, wrapping around. With an empty Inbox it only brings up the dashboard on the Inbox.
3. **Status bar.** A bar about 22 px high at the bottom of the dashboard window:
   - Left side, indicators:
     - "N need you · M finished" (hidden at zero; clicking opens the Inbox);
     - "N working · M servers" (live sessions with status `working`, and running dev servers; clicking "servers" opens Local servers);
     - "Jira <ago> · GitLab <ago>" with a red dot and the error as a tooltip when the last sync failed.
   - Right side, shortcut hints: `Ctrl+Alt+Space` next session that needs you, `Ctrl+Shift+Space` show/hide Cockpit, `Esc` close dialogs.

## Non-goals

- No do-not-disturb mode and no grouping of notifications.
- No configurable shortcuts.
- No usage limits in the status bar (they stay in the sidebar).
- No change to the existing `waiting`, context and idle notifications.

## Approaches

- **Global key (chosen by the user).** Works from VS Code right after a toast. Costs one system-wide combination.
- In-app keys only (Alt+I / Alt+N): steal nothing, but do not help outside the dashboard.
- Both: more to remember, for little gain.

For the finished-turn notification the user chose "toast when not looking" over "toast and sound always" and "Inbox badge only".

## Design

- **Main process:**
  - `notifiedFinished` (a set, like `notifiedWaiting`) and `notifyFinished(s)` next to `notifyNeedsYou` in `updateAttention`.
  - The renderer reports which session it shows through a new IPC `viewing-session(id | null)`. The main process keeps `viewingSessionId` and skips the notification when `dashboardWindow.isFocused() && viewingSessionId === s.id`.
  - The notification is `silent: true` and does not send `play-alert`.
- **Jump key:**
  - Register `CommandOrControl+Alt+Space` next to the existing `globalShortcut.register` call.
  - The handler calls `openDashboard()`, focuses the window and sends `inbox-next` to the dashboard.
  - If registration fails (the combination is taken), log it, show nothing, and leave the hint out of the status bar.
- **Renderer:**
  - On `inbox-next`, `DashboardApp` switches to the Inbox and selects `nextInboxId(rows, currentId)`. This is a pure helper in `dashboard/inbox.ts`: with no current id or an id not in the rows it returns the first row, otherwise the row after the current one, wrapping. With no rows it returns `null`.
  - `DashboardApp` sends `viewing-session` whenever the shown session changes. Sources: the Inbox selection, and `TicketView` / `MrView` reporting their selected session tab through an event.
- **Sync times:**
  - `MyTasks` and `MyMrs` get `syncedAt: number | null`, set by the main process after each refresh that finishes (successful or failed).
  - The bar shows `ago(syncedAt)` and the existing `error` field.
- **Status bar:** new `StatusBar.vue` at the bottom of `DashboardApp`, using the existing colour tokens and 11–12 px text.
- **Tests:**
  - `nextInboxId`: empty list, unknown id, middle, wrap-around.
  - A pure `isFinishedNotifiable(session, viewing)` for the skip rule: focused and viewing the same id → false; not focused → true; another id → true.
  - Status bar counts from a list of sessions and servers, as a pure helper.

## Left to the builder

- Exact wording and clip length of the notification body.
- Whether the shortcut hint for `Ctrl+Alt+Space` is hidden or greyed out when the key could not be registered.
- How `TicketView` / `MrView` report the selected session. An emitted event is the default; another existing channel is fine if one fits better.
