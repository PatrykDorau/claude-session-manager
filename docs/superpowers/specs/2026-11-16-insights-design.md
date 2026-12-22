# Insights (formerly Factory)

## Why

The Factory panel runs once a day. It turns the last 24 h of Claude sessions into a long Markdown report written by Sonnet, plus raw find/replace proposals. The user finds it hard to use:

- **Too much text and no charts.** The 2026-11-16 report is 9.2k characters of tables and paragraphs. The only chart is one bar per day for tokens read.
- **Numbers that cannot be trusted.** The model types every figure by hand, so the figures can be wrong.
- **Weak analysis.** Claude cannot see its own mistakes. The digest keeps only tool names and the user's messages, so the model sees "nie rozumiem" but not what Claude said just before it.
- **Proposals that are hard to judge.** Each proposal is a raw diff. It does not say what problem it solves, what that problem costs or what effect to expect.

The user wants a panel to glance at daily. It should let Claude see what went wrong in its own sessions and propose changes to the workflow (skills, CLAUDE.md). Habits of the user that cost tokens, such as long work on huge contexts, belong in separate notes for the user.

All four uses matter:
- lower cost and token use
- better Claude behaviour
- progress over time, i.e. whether applied changes helped
- an overview of the work done on tickets

The panel is renamed **Insights**. "Factory" does not describe what it does.

## Defects found in the current implementation

These are fixed as part of this work:

1. **Wrong ticket.** `ticketOfEntry` matches `[A-Z][A-Z0-9]+-\d+` against the whole `cwd`. It picks up `ASSET-17300` from the Windows user name in `C:\Users\ASSET-17300\…`, so every session without a task is filed under a fake ticket. The home directory part of the path must be ignored. The branch is the preferred source.
2. **"Testy" is always 3.** The digest has no test data, so the score means nothing.
3. **`commit-without-ask` gives false positives.** Cockpit's own prompts say "Amend, push, draft notes", but `COMMIT_ASKED` does not contain `amend`. Commits a skill run was explicitly started for are reported as rule breaks.
4. **`tokensRead` overstates cost.**
   - It adds cache reads at full weight, although they are billed at about a tenth.
   - It leaves out output tokens.
   - It leaves out subagent transcripts (`<session>/subagents/agent-*.jsonl` with `agent-*.meta.json` holding `agentType`).
   - Tokens per stage therefore cannot be computed today.

## Goals

1. **Compute every number in code.** Cockpit computes all metrics from transcripts and keeps a daily history. No number shown in the panel comes from the model.
2. **Show charts first and text last.**
   - The panel opens with a one-sentence headline, a row of key figures and charts.
   - Findings appear as short cards. There is no Markdown report.
3. **Let Claude see its mistakes.**
   - For every incident (a user correction, a cluster of tool errors, a rule break, a repeated command, work past a context threshold without a handoff), Cockpit cuts a short excerpt of what happened just before it.
   - The excerpt includes Claude's own text.
   - The model diagnoses causes from these excerpts.
4. **Make each proposal easy to judge.** Each proposal is tied to one finding and states:
   - why the change is needed, in one sentence
   - the expected effect, as one sentence naming a metric
   - the target file

   The diff stays collapsed until the user opens it.
5. **Keep notes for the user separate.** Findings are labelled either "Claude" (fixable in skills or CLAUDE.md) or "You" (a habit of the user). "You" findings get a tip, not a file change.
6. **Show the effect of applied changes.**
   - Applying a proposal records the day and the metric it promised to move.
   - The cost chart marks those days.
   - On later runs the model gives a verdict per applied proposal: improved, no change, worse or too early. The verdict is based on the metric history computed in code.
7. **Give an overview of the work.** Cost, session count and active time per ticket for the day.

## Non-goals and anti-goals

- **Never apply a change automatically.** Apply stays behind the native confirm. Test first stays as it is.
- **No full transcripts go to the model.** Only metrics and bounded excerpts (caps below). This relaxes the old rule "only digests" by allowing small excerpts. It is the only way Claude can see its own mistakes.
- **No wall of text.** These caps are enforced in the prompt and by truncation when Cockpit parses the answer:
  - headline: one sentence
  - findings: at most 5
  - cause: at most 2 sentences
  - why and expected effect: one sentence each
- **No per-session 1–5 grade table.** Metrics replace the grades.
- **No new chart library.** Charts are small SVG Vue components in the app's existing style, like the current trend bars. *(Builder's call; recorded so that it is a decision, not an accident.)*
- **No change to which model writes code**, and no automatic `/compact` or ending of sessions.

## Approaches considered

- **A. Metrics in code, diagnosis by the model on incident excerpts.** Picked by the user.
  - Numbers are reliable and the charts come for free.
  - The model's input stays small (metrics plus about 60k characters of excerpts), so the daily run stays cheap.
  - The model sees what Claude actually did.
- **B. A better prompt only, with Mermaid charts in the Markdown.** Rejected.
  - It is cheapest to build.
  - The numbers stay unreliable.
  - Claude still cannot see its own mistakes, which defeats the main goal.
- **C. A subagent reads every session's full transcript.** Rejected.
  - It gives the deepest diagnosis.
  - It costs millions of tokens per daily run, which works against lowering cost.

## Design

### Storage and rename

- **Folder.**
  - The folder moves from `~/.claude/factory` to `~/.claude/insights`.
  - On first run, `dismissed.json` is carried over if the new folder lacks it.
  - The old folder is left in place, not deleted.
  - The scoring project folder `-claude-insights` is excluded from transcripts, and so is the old `-claude-factory`.
- **App state.**
  - `factoryLastRun` becomes `insightsLastRun`.
  - When loading state, the old key is read if the new one is missing.
- **Code.** The dashboard page `factory` becomes `insights`, with label "Insights". The sidebar icon stays `sparkles`. IPC channels and preload methods are renamed to `insights-*` / `…Insights…`. `factory.ts` becomes `insights.ts` and `FactoryView.vue` becomes `InsightsView.vue`. Tests are moved with them.
- **Files under `~/.claude/insights`:**
  - `metrics/<day>.json`: the day's aggregate metrics (below), computed in code. Kept for 60 days for the charts.
  - `incidents/<day>.json`: the day's incident excerpts.
  - `findings/<day>.json`: the parsed model output for the day.
  - `applied.json`: `{ id, target, title, day, metric }` for each applied proposal.
  - `dismissed.json`: as today.
  - `guide.md`: replaces `rubric.md`. It is a short list of what counts as a problem, built from the user's rules (commit only when asked, no attribution, no Chrome launch, questions via AskUserQuestion, named exports and the other style rules, handoff and `/clear` at stage boundaries, Sonnet for `task-implementer`). It has no scoring scale. The user may edit it, and it is created only when missing.

### Metrics (code)

Per session digest, extending the current `Digest`:

- **Cost units.** A weighted token count:
  - input × 1
  - cache creation × 1.25
  - cache read × 0.1
  - output × 5

  Raw totals stay available. The UI labels the figure "cost units", not dollars. Opus and Sonnet are weighted the same, and the per-model split is shown separately.
- **Per-model split** of cost units, for the main session and for subagents.
- **Subagents:**
  - Each `subagents/agent-*.jsonl` under the session is digested.
  - Its stage is taken from `agentType` in the meta file via the existing `stageOf`.
  - The result is cost units per stage and per agent type.
- **Context buckets.** Turns and cost units split into four buckets by context size: < 100k, 100–200k, 200–300k and > 300k. This makes "working on huge contexts" visible.
- **Time.** First and last timestamps and active minutes (gaps over 10 min do not count).
- **Problems:**
  - corrections (current regex)
  - tool errors per tool
  - rule flags (with the `amend` fix)
  - repeated commands
  - turns spent above 200k context without a handoff or `/clear`
- **Tests.**
  - Count the Bash runs that look like tests (`vitest`, `jest`, `npm test`, `npm run test`) and mark whether the last one failed.
  - A coding session with edits (Edit/Write calls) and no test runs gets the flag `no-tests`.
  - This replaces the old "Testy" score.
- **Ticket.** From `gitBranch` first. From `cwd` only after stripping the home directory prefix.

The day's `metrics/<day>.json` aggregates:

- totals
- cost units per model, per stage, per context bucket and per ticket (with session count and active minutes)
- problem counts by kind
- the five most expensive sessions

The charts read only these files.

### Incidents (code)

An incident is one of:

- a user correction
- two or more consecutive errors from the same tool
- a rule flag
- a command repeated three or more times
- the first turn past 200k context in a session that does not hand off within the next 10 turns

For each incident Cockpit stores:

- the session id, ticket and kind
- the user message that triggered it, if any, cut to 400 characters
- the two assistant turns before it: their text cut to 600 characters each, plus tool calls as name and short input (the Bash command cut to 200 characters, the skill name, the agent type)

The caps are 8 incidents per session and 40 per day, with at most 60k characters in total. When there are more, Cockpit keeps the most recent ones first, but always at least one of each kind.

### The model run

- The run uses the same mechanics as today: `claude -p`, read-only tools, the existing permission flags, Sonnet, a 15 min timeout and stdout captured.
- It reads:
  - `metrics/<day>.json`
  - the last 14 `metrics` files, for effects
  - `incidents/<day>.json`
  - `applied.json`
  - `dismissed.json`
  - the previous day's `findings`, so it does not repeat itself
  - `guide.md`
  - target files under `~/.claude/CLAUDE.md` and `~/.claude/skills/`
- It answers with a single JSON block, which Cockpit parses and validates:

```json
{
  "headline": "one sentence",
  "findings": [
    { "id": "…", "kind": "claude|you", "severity": "high|medium|low", "title": "…", "cause": "≤ 2 sentences",
      "metric": "metric key", "sessions": ["…"], "incidents": ["incident ids"] }
  ],
  "proposals": [
    { "id": "…", "finding": "finding id", "target": "~/.claude/…", "title": "…", "why": "one sentence",
      "expected": "one sentence naming a metric", "metric": "metric key", "find": "…", "replace": "…" }
  ],
  "tips": [{ "id": "…", "finding": "finding id", "title": "…", "detail": "one or two sentences" }],
  "effects": [{ "proposal": "applied proposal id", "verdict": "improved|no-change|worse|too-early", "note": "one sentence" }]
}
```

- Proposals keep today's safety rules:
  - The target is CLAUDE.md or a file under skills only.
  - `find` occurs exactly once.
  - Dismissed proposals are skipped.
- Validation drops entries that break the shape or the caps.
- The model writes in Polish. UI labels stay in English, like the rest of Cockpit.

### The panel

From top to bottom:

1. **Header.** "Insights", the last run time, Run now. Same as today.
2. **Headline.** The model's one sentence.
3. **Key figures.** Five tiles. Each shows yesterday's value and the change against the 7-day average:
   - cost units
   - sessions
   - average context per turn
   - corrections
   - rule breaks
4. **Charts**, in a two-column grid that falls back to one column when narrow:
   - **Cost per day**, 30 days, stacked by model, with a marker on each day a proposal was applied (hover shows its title).
   - **Where the cost sits by context size**: a stacked bar of the four buckets, today and the 7-day average.
   - **Cost by stage**: main session vs each subagent stage.
   - **Problems per day**, 30 days: lines for corrections, tool errors and rule breaks.
   - **Tickets today**: a bar per ticket showing cost, with session count and active time.
5. **Findings**, split into two tabs: "Claude" and "You".
   - Each card shows severity, title, cause, the metric with its value, and the session chips.
   - A collapsed "Show what happened" section holds the incident excerpts.
   - Under a "Claude" card sits its proposal: title, why, expected effect, the target file chip, Apply / Test first / Dismiss, and a collapsed "Show change" with the diff.
   - Under a "You" card sits its tip.
6. **Effects of applied changes**: one row per applied proposal, with its verdict, note and a sparkline of its metric before and after.

The empty state and the error notice stay as today.

## Settled details (designer's calls after the builder check)

1. **Cost units and context.**
   - The weights 1 / 1.25 / 0.1 / 5 are named constants in `insights.ts`.
   - A turn's context is `input + cache_read + cache_creation`, as in today's digest. Turns are deduplicated by message id.
   - Subagent transcripts use the same `usage` shape and the same formula.
2. **Handoff and clear signals.** A session counts as handed off at a turn if any of these happens:
   - a `Skill` call with `skill: "handoff"`
   - a Write or Edit to a file named `handoff.md`
   - a user message that is `/clear` or contains `<command-name>/clear</command-name>`
   - a compact boundary

   After a clear or compact, the context is measured again from the next turn.
3. **Metric keys are a fixed set** defined in code:
   - `costUnits`
   - `avgContext`
   - `costAbove200k`
   - `corrections`
   - `toolErrors`
   - `ruleBreaks`
   - `repeatedCommands`
   - `noTests`
   - `sessions`

   The prompt lists them. Validation drops a finding or proposal whose `metric` is not in the set. Metrics are compared per day as absolute values. Rates per session are shown next to them when sessions differ.
4. **"Too early".** Code passes the model the metric's daily values for 7 days before and up to 7 days after the apply day. With fewer than 3 days after the apply day, Cockpit forces the verdict to `too-early` whatever the model says.
5. **Tests.**
   - `no-tests` is judged per session, and only for sessions with at least one Edit or Write to a source file. A source file is outside `docs/`, `.md` and `handoff.md`.
   - Runners detected: `vitest`, `jest`, `npm test`, `npm run test`, `npx vitest`, `pnpm test`, `pnpm vitest`, `yarn test`.
6. **Window and re-runs.**
   - Metrics use the rolling 24 h window ending at run time, as today.
   - A session is attributed to the day of the run.
   - A re-run on the same day overwrites that day's `metrics`, `incidents` and `findings`.
   - The schedule stays once per 24 h, plus Run now.
7. **Scoring arguments.**
   - `scoreArgs(day, root)` keeps its shape. Its prompt is rewritten for the new files, and its tests are updated.
   - The restriction stays: no raw transcripts and nothing under `~/.claude/projects`.
   - The allowed reads move from `./**` to the insights folder.
8. **Rule breaks counted in code** are the flags detected today (`commit-without-ask`, `co-authored-by`, `chrome-launch`) and `no-tests`. Other rules in `guide.md` (AskUserQuestion, code style and so on) are judged by the model from the incident excerpts only. They can appear as findings but are not counted in `ruleBreaks`.
9. **Short history.**
   - Key figure tiles compare against the average of the available earlier days.
   - With no earlier day, a tile shows only the value.
   - Charts draw whatever days exist.
10. **The scoring model stays Sonnet.** The input is small, so a larger model is not needed for the first version.

## Left to the builder

- The exact SVG chart components and their styling. They should match `FactoryView`'s current tokens (`--accent`, `--bg-*`, `--line-*`).
- How migration of old `digests/` is handled. Old digests may be ignored, because the history starts with the first Insights run.
- How `id`s for incidents are formed, as long as they are stable within a day.
