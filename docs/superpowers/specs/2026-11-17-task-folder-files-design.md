# Task folder and its files in the ticket view — design

## Why

Every ticket has a folder in `Desktop\Opis zadan\<MM-YYYY>\<KEY>` with the recordings (`repro.webm`, `fix.webm`, `fix-short.webm`), screenshots and notes. Today the user has to find it in Explorer. The ticket view in the dashboard should open the folder in one click and show its videos and images so they can be opened straight away.

## Goals

- A **Folder** button in the ticket header, shown when the ticket has a folder. It opens the folder in Explorer, using the existing `openTaskFolder` IPC.
- Next to it, one chip per video (`.webm`, `.mp4`, `.mov`) and image (`.png`, `.jpg`, `.jpeg`, `.gif`) in the folder. Videos come first, then images, each group sorted by name. The label is the file name without its extension, with a ▶ mark for a video.
- Clicking a chip opens the file in the system's default app (player or image viewer).
- When there are more than 6 chips, the first 6 show, followed by a "+N" chip that opens the folder.
- The list refreshes when the ticket opens and when its stages change, since a new `repro`/`fix` file also marks a stage as reached.

## Non-goals

- No preview inside Cockpit, no other file types as chips (they stay reachable through Folder), no file operations.

## Approaches

- **Header chips (chosen).** Visible on every ticket tab, one click. The user chose videos and images over videos only and over a dropdown of all files.
- A dropdown with all files: one more click and mixes in notes.
- A section in the Ticket tab: needs a tab switch.

## Design

- A pure helper `mediaFiles(names: string[]): { name: string; kind: 'video' | 'image' }[]` in `src/main/tasks.ts`, with case-insensitive extension matching and the order above.
- IPC `task-files(ticket)` returns `null` when `lastTasks[ticket]?.folder` is missing or does not exist, otherwise `mediaFiles(readdir(folder))`.
- IPC `open-task-file(ticket, name)` opens `join(folder, name)` with `shell.openPath`, only when `name` is one of `mediaFiles` of that folder (no path traversal).
- Preload: `getTaskFiles(ticket)`, `openTaskFile(ticket, name)`.
- `TicketView` loads the files in the same watch that loads readiness, and renders the Folder button and the chips in the header.
- Tests for `mediaFiles`: filtering, order, case-insensitive extensions.

## Left to the builder

- Chip styling (match the existing header chips) and the icon for the Folder button.
