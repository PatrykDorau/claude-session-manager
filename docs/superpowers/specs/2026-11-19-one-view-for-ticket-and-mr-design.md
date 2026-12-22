# One view for a ticket and its MR, a side-by-side diff, one session per ticket, and chunked human review

## Why

The user jumps between the ticket view and the MR page many times a day for the same piece of work, often for no reason: the MR chip, the ticket list's MR icon, Inbox rows, Today items and notifications all land on the MR page, and the code view exists twice (Work in the ticket, Changes in the MR). They want one place for a ticket and its own MR, where they can also see every Claude session busy with it (for example one still implementing the ticket and another addressing MR comments).

While reviewing code they want a GitHub-style side-by-side diff (old on the left, new on the right). The green highlight is now too bright to read the code under it (the 2026-11-18 "code review comfort" round made it stronger; it overshot).

After "Clear + handoff" a ticket shows two Claude tabs: the old session and the new one. Only the new one should show. A second session for an explanation is fine, but it must keep its name (`<KEY> explain`).

Finally, they want a human-review skill that splits a change into many small, logically connected parts, so they can walk through them one by one in Cockpit, collect remarks, and send them in one batch at the end.

These are four parts. Build them in this order: 3 (diff), 2 (sessions), 1 (one view), 4 (review skill). Part 4 builds on parts 1 and 3.

## Part 1: One view for a ticket and its own MR

### Goals

1. **Scope.** Applies when the ticket is in "My tickets" and has an MR authored by the user (`mrForTicket` already prefers the user's own MR). Other people's MRs, and the user's MRs whose ticket is not in "My tickets", keep using the MR page as today.
2. **One code view.** There is no second copy of Changes in the ticket view. When the ticket has an MR, the Work code view's "Diff:" dropdown gets one more option, "MR !534 (pushed)". Choosing it shows the pushed MR branch read-only, exactly as MrView's Changes tab does today: `branch-ref` (source and target branch), MR `comments`, `commentable`, `review`, and the `version` and `file-shown` events. The existing options keep showing the local worktree, editable, without MR comments. The default stays the worktree (user's choice).
3. **A new tab "MR !534".** Tabs become `Work | MR !534 | Server | Ticket`. The MR tab is shown only when there is an MR. It carries a badge with the open thread count. It holds the Overview from MrView: description (view and edit), pipeline, approvals, merge and rebase hints, and discussions with reply and resolve.
   The MR tab also holds the controls from MrView's header (edit title, Draft toggle, "Address comments", refresh, "Open in"); they live in `MrOverview.vue`. The pending draft notes bar with "Submit review" sits above the ticket view's tabs, so it stays visible while the user adds comments in Work. (Builder's call, made during design.)
4. **Discussion to code.** Clicking a discussion that sits on a line switches to Work, selects "MR !534 (pushed)" in the "Diff:" dropdown, and opens that file and line.
5. **All sessions of the ticket in the Claude panel.** The tab strip on the right shows every session of the ticket, including the MR session (Address comments, review). Each tab has a label that says what it is ("Comments", "Explain", the ticket key for the main one) and the existing live/working dot, so the user sees at a glance which one is still working.
6. **Navigation lands on the ticket.** For an MR in scope, these open the ticket view instead of the MR page:
   - the MR chip in the ticket header opens the MR tab;
   - the MR icon in the ticket list opens the MR tab;
   - Inbox rows with an `mrKey` open the ticket with that session's tab;
   - Today items of kind `mr` open the MR tab;
   - notifications for a session bound to the MR (`focusSession`) open the ticket with that session's tab.
7. **Shared Overview component.** The Overview markup and its loading move out of `MrView.vue` into a new `MrOverview.vue`. MrView and TicketView both use it, so there is one implementation.

### Non-goals

- No change to the MR page for other people's MRs, other than using `MrOverview.vue`.
- No new MR actions; only existing ones move.
- The MR page is not removed. The user's own MRs still appear in the MR list; clicking one in scope opens the ticket view.

### Anti-goals

- Two diverging copies of the Overview or of the code view.
- Losing any MrView behaviour (draft notes, resolve, edit title and description, merge to "Waiting for internal release", test cases to Jira, session takeover) for the user's own MR.

### Left to the builder

- How MR data loading (`getMrStatus`, `getMrFiles`, `mrCommentable`, `getMrVersionDiff` and the rest, today inside MrView) is shared: a composable used by both views is the expected shape.
- Where the "Server" tab of MrView goes for in-scope MRs: the ticket view already has one, so the ticket's server is used.

## Part 2: One session per ticket after Clear + handoff, explain keeps its name

### Goals

1. **Hide the superseded session.** After `/clear` (Cockpit's "Clear + handoff"), the same `claude` process writes a new session id. `continuation.ts` already links the old id to the new one. The ticket's Claude tab strip leaves out every session that has a continuation, so only the newest one shows. Its name, ticket override and pane state are carried over as today (`carryOver`).
2. **Explain keeps its name.** A session started by "Explain changes" (`claude --bg --name "<KEY> explain" …`) always shows as the Explain tab, also after resume or restart. Its name must not fall back to the bare ticket key.
3. **Find the cause first.** Two suspects are known:
   - resume in `main/index.ts` (around line 2187) passes `--name` from `s.name ?? s.ticket`, which can produce a second entry or the wrong name;
   - `scanner.ts` caches the transcript head once a first prompt is found and `transcript.ts` keeps only the first `custom-title`, so a later rename is never seen.

   Reproduce with Clear + handoff and with Explain, then fix the cause with a test that fails before the fix.

### Non-goals

- No change to how sessions are grouped under a ticket.
- The old session's transcript is not deleted; it is only hidden from the tab strip ("Older sessions…" can still open it).

## Part 3: Side-by-side diff and readable colours

### Goals

1. **Split view.** `CodeView` gets a Split / Unified toggle next to the "Diff:" dropdown. Split is the default. Split uses `MergeView` from `@codemirror/merge` (already a dependency): old on the left (read-only), new on the right (editable as today), scrolled together, unchanged regions collapsed as in Unified. The choice is remembered across sessions.
2. **Everything still works in Split.** In the right (new) pane: explanation ⓘ gutter markers, MR comment markers and inline threads, Ctrl+click navigation, hover definition peek, search, save. Line numbers on both sides. Comments on removed lines (if MR comments point at old lines) appear in the left pane.
3. **Readable colours.** Lower the added and removed line backgrounds to a muted tint (target about `rgba(46,160,67,.15)` for added, the same strength in red for removed). Changed words get a darker, stronger tint of the same hue instead of the bright highlight or underline, as on GitHub. Text colour stays the normal syntax colour, so code under the highlight is fully readable. Keep the gutter `+`/`−` signs and the solid gutter bar from the 2026-11-18 round (colour is never the only signal).

### Non-goals

- No custom HTML diff renderer; the editor stays CodeMirror.
- No word-wrap or font changes.

## Part 4: Human review skill with chunked review in Changes

### Goals

1. **The skill.** A new skill (working name `human-review`, under `~/.claude/skills/`) takes a diff and splits it into small, logically connected parts. It runs in the background like Explain, started by a "Review in parts" button:
   - in the ticket view (Work code view): the user's branch against its target, before or after the MR exists;
   - in the MR page: another person's MR.
2. **What a part is.** One part is one behaviour change, which may span files (a constant, the function that uses it, its caller). Parts follow the data flow: types and constants first, then logic, then callers, then tests. Aim for about 5 to 40 changed lines per part; never "the whole file". Each part has: a number, a title, one sentence on why it exists, its hunks (file and line ranges), and "what to check" (a risk or an edge case).
3. **Output.** The skill writes a JSON file next to the explain-changes output (`Desktop\Opis zadan\{MM-YYYY}\{KEY}\`, or an MR-keyed folder for MRs without a ticket the user owns), and main parses it the way `parseExplainDoc` does.
4. **Walking the parts in Changes.** The code view shows a parts list ("Part 3/12: preload cache"). Selecting a part opens its hunks in the diff (Split by default) and highlights them. Each part has a "reviewed" checkbox and a remark field. Next and previous move between parts. Progress (`Reviewed 5/12`) shows in the header.
5. **Remarks sent once at the end.** Remarks collect per part. One "Send remarks" button sends them all:
   - on another person's MR: one GitLab **draft note** per remark on the part's first line (unpublished; the user publishes with "Submit review"), behind the native confirm dialog like every other GitLab action;
   - on the user's own branch, also when the user's own MR already exists: one prompt to the ticket's main Claude session, listing every remark with its part, file and lines (user's choice).
6. **Progress is kept.** Reviewed marks and unsent remarks are saved per MR or branch and survive a restart. When the diff changes after the parts were generated, Cockpit says the parts are stale and offers to run the skill again.

### Non-goals

- The skill does not judge the code or report findings; that is `review-mr`. It only orders and explains the change for a human.
- No published comments, approvals or other outward actions without the user's click.

### Anti-goals

- Parts so large that the user is back to reading whole files, or so small that one idea is spread over many parts.
- Remarks lost on restart.

## Approaches considered

**Part 1.**
- (Chosen) Extract Overview into `MrOverview.vue`, merge MR features into the Work code view, add an MR tab, show all sessions in the Claude panel, and route in-scope MR jumps to the ticket.
- A separate MR tab with its own Overview and Changes. Rejected: two copies of the same diff in one view.
- Embed the whole `MrView` in the ticket view. Rejected: duplicate terminal and session picking that fight the ticket's Claude panel.
- Overview as a slide-over popup on top of the code. Offered; the user chose the tab.

**Part 3.**
- (Chosen) `MergeView` from `@codemirror/merge` with a Split / Unified toggle, Split by default.
- A custom GitHub-like HTML renderer. Rejected: loses the editor, Ctrl+click and save.

**Part 4 (where the review happens).**
- (Chosen) In Cockpit's Changes, with remarks sent in one batch at the end.
- A markdown document only, or an interactive walk in the terminal. Not chosen by the user.

## Constraints

- Electron + Vue 3 app, `src/main` and `src/renderer`. Windows only.
- Anything that publishes to GitLab or Jira runs only on the user's click, behind a native confirm dialog, and only as draft notes for review remarks.
- Code style: named exports, named arrow functions, no comments, boolean names with an `is` prefix, smallest diff that does the job.
- Checks: `npx vitest run`, `npx vue-tsc --noEmit -p tsconfig.web.json`, `npx tsc --noEmit -p tsconfig.node.json` (existing TS6307 errors are ignored).
