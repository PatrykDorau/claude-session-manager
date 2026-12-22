# Dispatcher: one Claude session to talk to that runs the orchestrator

## Why

The orchestrator from `2026-11-23-orchestrator-design.md` is code in Cockpit. It starts jobs, watches sessions and the user's MRs, and lets a headless judge (`claude -p`) answer routine prompts. The user cannot talk to it. They want one Claude session (Sonnet) that they chat with. It watches every working session, tells them when one needs them and what matters, starts work on request, makes decisions with them, and drives the code-review comment flow.

That spec rejected this as approach B because the session's context grows, polling in an LLM is unreliable, and bridge commands would be needed anyway. This design keeps approach A as the engine and adds the session on top. Cockpit keeps the queue, the comment watch, the hard rules and the keystrokes. The session gets a small event feed and a few bridge commands. It never polls GitLab or transcripts itself.

## Facts checked on 2026-11-25

- `SendMessage` to a background session that waits on AskUserQuestion is not read until the dialog closes (90 s test, `dispatch-test`). It cannot be the answer channel.
- `answerInbox` in Cockpit answers AskUserQuestion and permission prompts by writing the option key into the session's PTY (attach mode). It checks that the same `toolUseId` is still pending. This is the answer channel.
- Background sessions run in auto mode. In the tests a risky action did not produce a permission dialog. The model asked through AskUserQuestion instead. So in practice the dispatcher answers questions. Permission prompts remain possible in other modes and are handled the same way.
- `jobs/<id>/state.json` does not reliably show a pending AskUserQuestion (`detail` was `starting…` in one test). Cockpit's own `pendingRequest`/`PendingTool` parsing of the transcript is the source of truth.

## Goals

1. **Dispatcher session.** A Claude Code background session named `dispatcher`, model `sonnet`, started from a button in the Orchestrator view ("Dispatcher"). The same button opens its tab when it already runs. Its session id is kept in `appState.orchestrator.dispatcherSessionId`. It loads the `dispatcher` skill at start.
2. **Event feed.** Cockpit keeps an in-memory list of events with a rising `seq`:
   - `job` — a new line in a job's log (queued, started, escalated, auto-answered, finished, failed, new comments, handoff steps), with the job id, key, kind and state;
   - `waiting` — a job's session is waiting on a prompt that `pendingRequest` resolves, with `toolUseId`, the tool name, the question and its options with keys.
   At most 500 events are kept. The feed restarts at `seq` 1 when Cockpit restarts.
3. **Bridge commands** in `cockpit.js`, each a new bridge route:
   - `jobs` — every job: id, kind, key, title, state, autonomy, last 3 log lines, and the pending prompt if any;
   - `events --since N` — events with `seq > N` and the latest `seq`; `--since` greater than the latest means Cockpit restarted, and the reply says `isReset: true`;
   - `watch` — loops on `events` every 5 s and prints one line per event, for the session's Monitor;
   - `answer --job ID --tool-use-id T --key K` — answers through `answerInbox` after the hard rules;
   - `prompt --job ID --text "..."` — sends a prompt to an idle job session through `sendPrompt`, after the hard rules;
   - `start --ticket KEY [--autonomy manual|autonomous]`, `start --review IID`, `start --watch IID` — the same requests as the "Start jobs…" popup (`startJobs`);
   - `autonomy --job ID --level manual|autonomous` and `remove --job ID` — as the panel buttons.
4. **The dispatcher replaces the judge while it runs.** In `handleWaiting`, an "Autonomous" job's prompt is not sent to the judge when the dispatcher session is live (status other than `closed`). It becomes a `waiting` event and the dispatcher decides. With no live dispatcher, the judge runs as today. "I decide" and "Routine permissions" jobs behave as today and also produce the `waiting` event, so the dispatcher can bring the question to the user.
5. **Questions go through the dispatcher.** The dispatcher asks the user with AskUserQuestion in its own chat and answers the job with `cockpit.js answer`. The Inbox keeps working. Whichever answer comes first wins, because `answerInbox` checks the `toolUseId`.
6. **Hard rules for the dispatcher, in code.** The bridge refuses:
   - an `answer` when `isForbiddenRequest(pending.name, rawInput)` holds;
   - an `answer` whose key is not in `allowedKeys(...)`, or is `PERMISSION_KEYS.always` ("don't ask again");
   - a `prompt` whose text matches the forbidden commands or the forbidden question words of `guard.ts` (commit, push, MR create/update, draft note, Jira comment). A prompt to a ticket session reads like the user's own message, and CLAUDE.md lets a session commit when the user asks in that message. So the dispatcher must not be able to ask for it;
   - a `prompt` to a job whose session is `waiting` (the text would be typed into a dialog).
   The refusal reason is returned and logged on the job.
7. **The skill `dispatcher`** (`~/.claude/skills/dispatcher/SKILL.md`) sets how the session works:
   - at start, run `cockpit.js jobs`, then arm Monitor on `cockpit.js watch`, re-arming when it expires;
   - on a `waiting` event of an "Autonomous" job, decide from the question, the ticket and the rules below, and answer; when unsure, ask the user;
   - on a `waiting` event of any other job, ask the user with AskUserQuestion, one question per job, naming the ticket;
   - on new MR comments, tell the user in one line; the Cockpit comment watch already starts or prompts the address session;
   - report a finished or failed job in one line; nothing for routine log lines;
   - never commit, push, publish or post anywhere, and never ask a session to (CLAUDE.md);
   - read `cockpit.js jobs`, not transcripts; when the user asks for details of one job, read that job's `handoff.md`;
   - after `isReset: true`, run `cockpit.js jobs` again.

## Non-goals

- No rewrite of the orchestrator engine, the popup or the panel.
- No free-text answers to AskUserQuestion ("Type something"). The dispatcher picks offered options or asks the user, who can answer in the Inbox.
- No change to ticket sessions, `task-workflow` or CLAUDE.md. They keep asking with AskUserQuestion.
- No persistence of events across a Cockpit restart.

## Calls made during design (the user can overrule)

- Live dispatcher means a known session id whose status is not `closed`. A dispatcher that is idle still counts as live, because its Monitor wakes it.
- The dispatcher's working folder is `~/.claude`. If `claude --bg` refuses it as untrusted, the user runs `claude` there once (checked in task 4).
- Event limit 500, `watch` interval 5 s.
- Model `sonnet` for the dispatcher. Ticket sessions keep their own models.
</content>
</invoke>
