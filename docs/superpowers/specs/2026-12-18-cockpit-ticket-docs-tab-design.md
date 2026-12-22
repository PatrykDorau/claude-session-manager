# Cockpit — Docs tab in the ticket view

## Intent
Sessions write .md files for a task into its folder `Desktop\Opis zadan\<MM-YYYY>\<TICKET>\` (handoff.md, mr-opis.md, test-case.md, scenariusze.md, …). The user wants to open them inside Cockpit, next to the task they belong to, instead of hunting for them in Explorer.

## Today
- IPC `task-docs` → `window.api.getTaskDocs(key)` (`src/main/index.ts` ~4796) reads the `.md` files of the ticket folder (up to 200 KB each, sorted by name). Only `panel/BarPreview.vue` (Coordinator bar, Files tab) uses it.
- `TicketView.vue` has tabs Work / MR / Server / Ticket (`nav.tabs` ~672) and a "Files N" menu with the folder and media files only (~232-240, ~636).
- `ui/DocView.vue` renders markdown with marked + DOMPurify and mermaid diagrams (used for `wyjasnienie-zmian.md` in CodeView).

## Goals
- New tab **Docs** in `TicketView`, after Ticket, shown when the ticket folder has at least one `.md` file; the tab shows the count.
- Left: list of the folder's `.md` files. Right: the selected file rendered with `DocView`.
- Default selection: `handoff.md` if present, else the first file; the selection is kept while the view lives.
- The list and content are re-read each time the tab is opened, so a file a session just wrote shows up.
- A button "Open folder" reusing the existing open-folder action of the Files menu.

## Non-goals
- No editing.
- No specs/plans from `docs/superpowers/` and no per-session file tracking (the user chose the ticket folder only).
- No live file watcher.
- No change to BarPreview or the Files menu.

## Approaches
- **New Docs tab (chosen by the user)** — easy to find, room for long files.
- .md entries in the Files menu with an overlay preview — smallest, but hidden.
- A section in the Ticket tab — mixes Jira text with own notes, long page.

## Constraints
- Reuse `getTaskDocs` and `DocView`; no new markdown library.
- Named exports, named arrow consts, no comments, `is` booleans, smallest diff; no commits.
- `npm test` and `npm run typecheck` green; pure helpers (default file choice) tested.

## Left to the builder
- Whether the tab's visibility uses a cheap count (`getTaskFiles`-style) or the docs call itself.
- List styling, matching existing panes.
- Builder's call (mine): files over 200 KB stay out, as `task-docs` does today.
