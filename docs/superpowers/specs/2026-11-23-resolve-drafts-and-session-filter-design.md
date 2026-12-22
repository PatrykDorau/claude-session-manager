# Resolve threads from draft notes, a "With session" filter, and no MR writes from orchestrated sessions

## Why

- When the user submits a review, the replies they wrote as draft notes should also resolve their threads. Today every thread stays open and the user resolves each one by hand.
- The user wants one view of everything that has a running Claude session: their tickets, their own MRs and other people's MRs.
- `gitlab.js mr create`, `mr update` and `upload` are now allowed without a prompt (user request, `~/.claude/settings.json`). The orchestrator's hard rules work on prompts, so they no longer see MR writes. Sessions the orchestrator starts must therefore not be able to create or update MRs.

## Decisions (user)

1. **Resolve by default, in both places.**
   - `gitlab.js mr draft-note` sends `resolve_discussion: true` whenever `--reply-to` is given. `--no-resolve` turns it off.
   - In Cockpit, the reply composers for drafts (MrOverview thread reply, CodeView thread reply) get a "Resolve thread" checkbox, checked by default. A new top-level note has no thread and sends nothing.
   - GitLab cannot change this on an existing draft, so the choice is made when the draft is created. The drafts bar shows "resolves thread" on such drafts.
   - CLAUDE.md gets an exception that allows this flag in `gitlab.js` draft-note.
   - The `address-mr-comments` skill passes `--no-resolve` when a reply asks the reviewer something or disagrees, so the thread stays open for their answer.
2. **"With session" checkbox in both lists.**
   - The Tickets list and the MR list each get a "With session" checkbox. Both share one stored flag.
   - When it is on, both lists show the same combined view: tickets with a live session, the user's own MRs with a live session, and other people's MRs with a live session, sorted by session status (needs you, working, idle).
   - "With session" means a session that is live now (`isLive`).
   - A ticket and its own MR appear once, as the ticket, because the ticket view already holds its MR.
3. **Orchestrated sessions cannot write MRs.** Sessions started by the orchestrator get deny rules for `gitlab.js mr create *` and `gitlab.js mr update *` through their settings file. Deny beats the user's allow rules. Sessions started by hand keep the new allow rules.

## Approaches

- **Combined view:** a shared `SessionWorkList.vue` that both lists render when the checkbox is on (picked). The other option, a separate page, does not fit "a checkbox in the list".
- **Blocking MR writes:** deny rules in the per-session `--settings` file that Cockpit already passes (picked). The alternative, `--disallowedTools` on the CLI, is not proven to reach the `--bg` worker.

## Non-goals

- No resolving of threads by Cockpit outside of submitting drafts.
- No change to how the orchestrator answers prompts.
