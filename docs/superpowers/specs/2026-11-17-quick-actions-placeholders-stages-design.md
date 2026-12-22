# Quick actions: placeholders, per-stage actions, edit before send — design

## Why

Quick actions are fixed `{label, prompt}` pairs sent verbatim (`QuickActions.vue`). The user's prompts already contain `<klucz zadania>` and `<adres serwera>`, which Claude has to guess. All actions show everywhere, even when they do not fit the task's stage. And there is no way to adjust a prompt for one send.

## Goals

1. **Placeholders**, filled in by Cockpit before sending:

   | Placeholder | Value |
   |---|---|
   | `{ticket}` | ticket key |
   | `{title}` | ticket or MR title |
   | `{branch}` | the session's git branch |
   | `{worktree}` | the session's project path |
   | `{mr}` | `!iid` |
   | `{mrUrl}` | MR URL |
   | `{server}` | `http://localhost:<port>` of the ticket's running dev server |

   A placeholder without a value stays in the text as written, so the user sees it in "Sent: …" and in the edit box.
2. **Per-stage actions.** Each action has an optional list of stages (the existing `Stage` values). An action without stages shows everywhere. An action with stages shows only when the view's current stage is in the list.
   - Ticket view: the stage comes from `TaskMeta.stage`.
   - MR view: on the user's own MR, the ticket's stage, or `mr` when unknown. On someone else's MR there is no stage, so only actions without stages show (the review actions there are unaffected).
3. **Edit before send.** Shift+click on a chip opens an editable box with the filled prompt, with **Send** and **Cancel**. A normal click sends right away, as today.
4. **Settings.**
   - Each quick action gets stage toggles, using the stage labels from `STAGE_LABEL`.
   - Below the list, a short legend of the placeholders.

## Non-goals

- No keyboard shortcuts for actions.
- No new placeholders beyond the list above.
- No per-project action sets.

## Approaches

There is one sensible way: fill placeholders in the renderer, where the view already has the ticket, MR, session and server.
- Filling them in the main process would need the same data sent over IPC for nothing.
- A templating library would be overkill for `{name}` replacement.

## Design

- `QuickAction` gets `stages?: Stage[]`. `loadQuickActions` keeps the valid stage values and still accepts old entries without `stages`.
- A pure module `src/renderer/src/quickactions.ts`:
  - `fillPrompt(prompt: string, values: Partial<Record<PlaceholderName, string | null>>): string`;
  - `actionsForStage(actions: QuickAction[], stage: Stage | null): QuickAction[]`;
  - `PLACEHOLDERS: { name: PlaceholderName; label: string }[]` for the legend.
- `QuickActions.vue` gets new props `values` and `stage`. It filters with `actionsForStage`, sends `fillPrompt(a.prompt, values)`, and handles the Shift+click edit box.
- `TicketView.vue` and `MrView.vue` pass `values` and `stage`. The MR view's extra review actions are not filtered by stage.
- Defaults (designer's call): the default "Repro in browser" prompt uses `{ticket}` and `{server}` instead of `<klucz zadania>` / `<adres serwera>`. Actions already saved in the user's settings are not changed.
- Tests: `fillPrompt` (known, unknown and repeated placeholders), `actionsForStage` (no stages, matching, not matching, null stage), and `loadQuickActions` (stages kept, invalid stage dropped, old entries without stages).

## Left to the builder

- The exact layout of the stage toggles in Settings and of the edit box.
