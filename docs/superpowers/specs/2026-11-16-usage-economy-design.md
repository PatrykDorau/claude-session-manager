# Usage economy — design

## Why
The usage limit runs out fast. Cost ≈ context size × turns × model weight. Opus weighs several times more than Sonnet, big contexts are re-read every turn, and a session resumed after its prompt cache expired pays its whole context again. The previous plan added a context meter, Compact/Hand off and the Factory loop; this one adds the rules and signals that decide *how much* machinery each task gets.

## Goals
- A decider in CLAUDE.md: every task gets a size S/M/L from observable facts, and the size fixes the agent stages and the models.
- Opus is reserved for design, plans, hard bugs, side-effect analysis and self-review; Sonnet writes code in S/M tasks and executes L plans.
- "Address comments" sessions start on Sonnet.
- Cockpit: "Clear + handoff", an idle-large-session alert, the model on each session tile.
- Factory: a "Zużycie" section with per-session/per-stage tokens, decider fit and 1–3 conclusions.

## Non-goals
- No automatic model switching inside a running session.
- No change to `jira.js` / `gitlab.js`.
- No new limits API; tokens come from transcripts as today.

## Anti-goals
- `/clear` must never fire while the session is working or waiting on the user, or before the handoff was written.
- Alerts must not spam: one per session per idle stretch.

## Approaches
- **Decider as a CLAUDE.md table (chosen):** cheap, read every session, Factory can propose threshold changes through the existing Apply/Dismiss.
- Decider as a skill: loaded only when invoked, so it would be skipped exactly in the small tasks where it saves most. Rejected.
- Decider computed by Cockpit before start: Cockpit cannot see the diff size before the work exists. Rejected.

## 1. CLAUDE.md (applied only after the user approves this exact text)
New section after "Task workflow — the main session orchestrates":

> ## Task size decides stages and models
> At the end of brainstorming (or at the start, for a task with no brainstorming), pick the size and write one line into `handoff.md`: `Rozmiar: S|M|L — scope <S|M|L>, risk <low|high|critical> — <reason>`. If the task grows, step up a size and say so.
>
> **Size = the higher of scope and risk.**
>
> Scope:
>
> | Scope | When |
> |---|---|
> | S | 1–2 files, ≤ ~40 changed lines, no API or shared-state change |
> | M | up to ~5 files, one module, no plan |
> | L | a written plan, or changes across modules |
>
> Risk — judge it from the code the change touches, not from the ticket text:
> - **critical** → at least L: the change alters logic in a core area of the app: the player and playback (start, seek, live/catch-up, DRM, ads), focus and remote-key navigation, auth/session/tokens, app startup and routing, global stores, or code shared by all platforms/tenants.
> - **high** → at least M: the touched function or module has a wide blast radius. Check it in the code graph before deciding (`trace_path` / callers and importers of what you change): more than ~10 callers or importers, used by several screens, or it already caused regressions (git log / earlier tickets on the same file).
> - **low**: leaf code with few dependents (one component, copy, styles, a test).
> A pure rename, styling or copy change in a core area stays low risk; the risk is about changed behaviour.
>
> | Size | Agent stages | Models |
> |---|---|---|
> | S | none; verify in the main session when the effect is visible; review inline | Sonnet |
> | M | verify + self-review; analyze too when risk is high | Sonnet implements, Opus reviews |
> | L | the full workflow | `opusplan` (Opus plans, Sonnet executes); critical risk → Opus implements too; Opus for analyze and self-review |
>
> Addressing MR comments is S or M by default and runs on Sonnet; a thread that needs a design change is marked in the table and the user decides whether to switch to Opus.
> Clear at stage boundaries, never mid-debugging: refresh `handoff.md`, `/clear`, then start from the handoff.

Edits to existing text:
- "Code is always written on Opus; cheaper models only record videos…" → "Code is written on the model the task size names (see 'Task size decides stages and models'); Haiku/Sonnet agents that record videos or write QA text never change application code."
- Table row "3. Implementation | … | Opus" → "per task size".
- "Small tasks skip the agents. A one-line or one-file fix…" → "Size S skips the agents."
- `address-mr-comments` skill: no change (model comes from Cockpit's spawn args).

## 2. Address comments on Sonnet
`addressArgs` adds `--model sonnet`. The `Rozmiar:` line in `handoff.md` overrides it: when the handoff says risk `critical`, Cockpit starts the session on Opus instead (`findHandoff` already reads the file). Nothing else changes.

## 3. Cockpit

### Clear + handoff
- Shown next to Compact/Hand off in `ContextChip` when the level is `danger` or the session is idle-large (below), the session has a ticket and the terminal mode is `attach`.
- Click → send `handoffPrompt` → wait until the session status leaves `working` and is not `waiting` on a question → write `/clear\r` → send the start prompt `Przeczytaj <handoff path> i kontynuuj od sekcji Otwarte.`
- Disabled (with a tooltip) while the session is `working` or `waiting`.
- If the handoff turn ends with a question (status `waiting`), the flow stops and the button shows "Handoff needs you".

### Idle-large alert
- Main process, next to `contextAlerts`: a live session with `contextTokens ≥ 100_000` and `now − lastActive ≥ 30 min`, not working → one notification "<name>: <N>k context idle 30 min — hand off and /clear before resuming". The id stays alerted until the session becomes active again.
- `ContextChip` shows the chip in the warn colour with tooltip "idle — the cache expired, the next turn re-reads everything".

### Model on the session tile
- `SessionRow` already shows the model in its meta line; `SessionBadge` (dashboard tiles) gets a short tag from `Session.model`: `O` (opus), `S` (sonnet), `H` (haiku), nothing when unknown.
- Opus with `contextTokens ≥ 150_000` → the tag takes the warn colour, tooltip "Opus with a large context — consider handoff and Sonnet".

## 4. Factory "Zużycie"
- `Digest` gains nothing new except `agentStages`: subagent types mapped to workflow stages (browser-recorder → verify/repro, side-effect-analyst → analyze, qa-writer → qa, self-reviewer → review, task-implementer → implement) — derived from the existing `subagents` list.
- `handoff.md` `Rozmiar:` line is read for the digest's ticket when present (`size: 'S'|'M'|'L'|null`, `risk: 'low'|'high'|'critical'|null`).
- The scoring prompt/rubric gets a "Zużycie" section: top sessions by tokens, tokens per stage, size vs. stages actually run (mismatches listed), Opus share, risk calls that look wrong (risk low but the user corrected behaviour, a review found a regression, or many follow-up fixes on the same ticket), and 1–3 conclusions. A proposed threshold change to the decider table is an ordinary proposal targeting `~/.claude/CLAUDE.md`.
- `FactoryView` renders the report as today (markdown), so no new UI beyond what the report contains.

## Left to the builder
Exact tooltip copy, where the tag sits in the tile, polling cadence of the clear flow (reuse the sessions stream).
