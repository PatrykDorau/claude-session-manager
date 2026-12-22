# Prompt search — design

## Why

The user often asks Claude for the same kind of thing on different tickets ("how did I ask for this last time…"). Claude Code already writes every typed prompt to `~/.claude/history.jsonl` (about 6,900 entries, 2 MB), with the text, time, project folder and session id. A search over it, with a way to send a found prompt again, saves retyping and searching through old sessions.

## Goals

- **Ctrl+K** opens a search overlay over any dashboard view. Esc closes it.
- The overlay lists the user's own past prompts, newest first, at most 50. With an empty query it shows the 50 most recent.
- Every word typed must appear (case-insensitive) in the prompt text or in its ticket key.
- Each row shows the ticket key (or the project folder name when there is no ticket), how long ago it was sent, and the text cut to two lines.
- The arrow keys move the selection. Enter, or a click, opens the chosen prompt in an edit box with **Send** and **Cancel**; Ctrl+Enter sends. **Copy** copies the text and works always.
- Send goes to the session being viewed: the same `viewingId` used for finished-turn toasts, only on the Tickets and MRs pages. It follows the quick-action rules: no viewed session, a closed session, or a session not attached in Cockpit disables Send with a hint.
- The status bar gets a `Ctrl+K` "prompts" hint.

## Non-goals

- No search over Claude's answers or the full transcripts (the user chose prompts only).
- No separate page, no saving as a quick action, no sending without the edit box.

## Approaches

- **Overlay over `history.jsonl` (chosen).** Instant, no index, available from any view.
- A sidebar page: more room, but it takes the user away from the ticket the prompt is meant for.
- Searching the transcripts (896 MB): it finds answers too, but needs a background index. Declined.

## Design

- Main process: IPC `prompt-history` returns `PromptEntry[]` (`{ text: string; at: number; ticket: string | null; project: string; sessionId: string | null }`). It reads the file once per modification time and caches the parsed list.
- A pure parser `parseHistory(lines: string[]): PromptEntry[]` in `src/main/prompthistory.ts`:
  - each `[Pasted text #n …]` marker whose `pastedContents[n]` has `type: 'text'` is replaced by its `content`; other markers stay;
  - the ticket key comes from a `.claude/worktrees/<KEY>` path segment matching `^[A-Z][A-Z0-9]+-\d+$`, otherwise null;
  - an entry whose whole text is a single slash command with no arguments (`/clear`, `/resume`) is dropped;
  - entries with identical trimmed text are merged and the newest kept;
  - broken JSON lines are skipped;
  - the output is newest first.
- A pure renderer helper `searchPrompts(entries, query, limit = 50)` in `src/renderer/src/dashboard/promptsearch.ts`.
- `PromptSearch.vue` overlay mounted in `DashboardApp`, given the viewed session id. It sends with `window.api.sendPrompt` and uses the session's terminal mode for the blocked hint.
- Tests: the parser (pasted text, ticket key, slash filter, dedupe, broken line) and the search (all words, ticket key match, limit, empty query).

## Left to the builder

- The overlay styling (matching the existing popovers), the relative-time wording, and whether Ctrl+K is bound in the renderer window or as an app menu accelerator.
