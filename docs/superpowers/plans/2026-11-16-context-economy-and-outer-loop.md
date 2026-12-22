# Context economy and outer loop Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make context size visible with a compact and hand-off nudge, move "Address comments" into a fresh session that starts from `handoff.md`, and add a daily outer loop that scores sessions and proposes skill and CLAUDE.md changes for the user to approve.

**Architecture:**
- Pure logic lives in small modules with vitest tests:
  - `src/renderer/src/dashboard/context.ts`
  - `src/main/contextalert.ts`
  - `src/main/factory.ts`
  - additions to `src/main/tasks.ts`
- IO and UI wire them in:
  - `src/main/index.ts` (IPC, timers, spawning `claude`)
  - preload
  - `ContextChip.vue`, `FactoryView.vue`, `MrView.vue`, `TicketView.vue`

**Tech Stack:** Electron, Vue 3 SFC, TypeScript, vitest, `claude` CLI (`--bg`, `-p`).

**Spec:** `docs/superpowers/specs/2026-11-16-context-economy-and-outer-loop-design.md`

## Global Constraints

**Code style**
- Named exports only.
- Every arrow function is assigned to a named `const`.
- No comments in code.
- Booleans start with `is`.
- Smallest diff.

**Safety**
- Nothing is ever compacted, handed off, applied or dismissed without the user's click.
- Applying a proposal goes through a native confirm dialog.
- The outer loop never sends raw transcripts to a model, only digests.
- The loop writes only under `~/.claude/factory/`. The only exception is an applied proposal.

**Session rules**
- Code-writing sessions stay on the default model (Opus). The scoring run uses `--model sonnet`.

**Thresholds**
- Warn at 150 000 tokens, danger at 250 000.
- These are constants in `context.ts`, not settings.
- Ruling: settings UI churn for two numbers is not worth it; if wrong, it is a two-line move into `Settings` later.

**Checks after every task**
- `npx vitest run`
- `npx vue-tsc --noEmit -p tsconfig.web.json`
- `npx tsc --noEmit -p tsconfig.node.json`. Ignore the TS6307 errors that already existed.

**Install after each part:** build and install per `docs/superpowers/handoff.md`.

**Git:** no commits. The user commits.

## Review Focus

1. **Session without usage yet** (`contextTokens` null). There is no chip and no notification, not "0k".
2. **Session oscillating around 250k.** One notification only, until it falls below 150k.
3. **Compact on a session not attached in Cockpit** (`vscode` / `elsewhere` / `resume` mode). The button is hidden. Writing `/compact` into a pty that does not exist must not happen.
4. **Address comments when the MR branch has no worktree.** The new session is started in the repo with the prompt telling it to `git worktree add`, never in the main checkout on another branch.
5. **Proposal whose `find` text no longer exists** in the target file, because the user edited the skill since. Apply must refuse with a clear error and change nothing.

---

## Part 1: Context meter

### Task 1: Context levels and handoff prompt (renderer logic)

**Files:**
- Create: `src/renderer/src/dashboard/context.ts`
- Test: `test/context.test.ts`

**Interfaces:**
- Produces:
  - `CONTEXT_WARN = 150_000`
  - `CONTEXT_DANGER = 250_000`
  - `type ContextLevel = 'none' | 'ok' | 'warn' | 'danger'`
  - `contextLevel(tokens: number | null): ContextLevel`
  - `formatContext(tokens: number | null): string`
  - `handoffPath(ticket: string, now: Date): string`
  - `handoffPrompt(ticket: string, now: Date): string`

- [ ] **Step 1: Write the failing tests**
  - `contextLevel(null)` → `'none'`;
  - `contextLevel(0)` → `'none'`;
  - `contextLevel(149_999)` → `'ok'`;
  - `contextLevel(150_000)` → `'warn'`;
  - `contextLevel(250_000)` → `'danger'`;
  - `formatContext(312_400)` → `'312k'`;
  - `formatContext(900)` → `'900'`;
  - `formatContext(null)` → `''`;
  - `handoffPath('SOFRMPT-1', new Date(2026, 10, 16))` → `'C:\\Users\\ASSET-17300\\Desktop\\Opis zadan\\11-2026\\SOFRMPT-1\\handoff.md'`;
  - `handoffPrompt('SOFRMPT-1', date)` contains that path, contains `'handoff.md'`, and contains each section name: `'Cel'`, `'Gałąź i worktree'`, `'Decyzje'`, `'Zmienione pliki'`, `'Zrobione'`, `'Otwarte'`, `'Pułapki'`.
- [ ] **Step 2:** Run `npx vitest run test/context.test.ts`. Expected: FAIL, the module is missing.
- [ ] **Step 3:** Implement. The prompt is Polish:
  - it tells the session to write or overwrite `handoff.md` at that path, under ~150 lines, with the sections listed in the test;
  - it says to include the spec, plan and ledger paths if they exist;
  - it ends with "Nie rób nic więcej".
- [ ] **Step 4:** Run the same command. Expected: PASS.

### Task 2: Danger notification hysteresis (main logic)

**Files:**
- Create: `src/main/contextalert.ts`
- Test: `test/contextalert.test.ts`

**Interfaces:**
- Produces: `contextAlerts(sessions: { id: string; contextTokens: number | null }[], alerted: ReadonlySet<string>): { toNotify: string[]; alerted: Set<string> }`.
- Thresholds are duplicated as local constants with the same values, because main cannot import from the renderer.

- [ ] **Step 1: Write the failing tests**
  - a session at 260k that is not in `alerted` → `toNotify` is `[id]` and `alerted` has the id;
  - the same session at 260k already in `alerted` → `toNotify` is `[]`;
  - at 200k while alerted → it stays alerted and is not notified;
  - at 140k while alerted → it is removed from `alerted`;
  - a session missing from the list → removed from `alerted`;
  - `null` tokens → never notified.
- [ ] **Step 2:** Run `npx vitest run test/contextalert.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement as a pure function.
- [ ] **Step 4:** Run the same command. Expected: PASS.

### Task 3: Context chip with Compact and Hand off, plus the notification

**Files:**
- Create: `src/renderer/src/dashboard/ContextChip.vue`
- Modify: `src/renderer/src/dashboard/TicketView.vue`, `src/renderer/src/dashboard/MrView.vue` (next to the session facts in the header)
- Modify: `src/renderer/src/components/SessionRow.vue` (color class on the existing `contextShort` meta)
- Modify: `src/main/index.ts`:
  - next to `notifyNeedsYou`, add `notifyContext(s: Session)`;
  - call `contextAlerts` wherever `updateAttention(sessions)` is called, with a module-level `alertedContext` set.

**Interfaces:**
- Consumes: Task 1 and Task 2 exports, `window.api.writeTerminal(id, data)`, `window.api.sendPrompt(id, text)`, `focusInDashboard`.
- Produces: `<ContextChip :session="Session" :mode="TerminalMode | null" />`.

**Chip behaviour**
- No render when the level is `none`.
- It shows `formatContext` and a level class (`ok` muted, `warn` `var(--warn)`, `danger` `var(--danger)`).
- The title is "Context read on every turn: N tokens".

**Actions at `danger`**
- **Compact**:
  - shown only when `mode === 'attach'`;
  - sends `writeTerminal(id, '/compact\r')`.
- **Hand off**:
  - shown only when the session has a ticket;
  - sends `sendPrompt(id, handoffPrompt(ticket, new Date()))`.

**Notification**
- Title: `"Context is large: <ticket or name>"`.
- Body: `"<N>k tokens are re-read on every turn. Compact it or hand off to a fresh session."`
- `silent: true`. A click runs `focusInDashboard({ ticket, sessionId })`.

- [ ] **Step 1:** Implement the chip and place it in both views and in SessionRow.
- [ ] **Step 2:** Implement `notifyContext` and the call site.
- [ ] **Step 3:** Run the three checks. Expected: tests green, vue-tsc exits 0.
- [ ] **Step 4:** Build and install. In the running app:
  - a session over 250k shows a red chip with Hand off;
  - Compact is shown only in an attached terminal.

## Part 2: handoff.md and a fresh Address comments session

### Task 4: addressArgs and the prompt (main logic)

**Files:**
- Modify: `src/main/tasks.ts`
- Test: `test/tasks.test.ts` (extend; create it if it is missing)

**Interfaces:**
- Produces: `addressArgs(input: { iid: number; url: string; ticket: string; folder: string | null; repo: string; branch: string; handoff: string | null }): string[]`.
- It returns `['--bg', '--name', `${ticket}-cr`, prompt]`.

**The prompt**, in Polish:
- If `folder` is set: "Pracuj w <folder> …". Otherwise: "uruchom git worktree add .claude/worktrees/<ticket> <branch> w <repo> i pracuj tylko tam".
- If `handoff` is set: "Najpierw przeczytaj <handoff>". Otherwise: "handoff.md nie istnieje; pracuj z diffu MR i wątków".
- Then the existing `address-mr-comments` request text, moved from `MrView.vue` `addressPrompt`.

- [ ] **Step 1: Write the failing tests**
  - with a folder and a handoff: the args start with `['--bg', '--name', 'SOFRMPT-1-cr']`, and the prompt contains the folder, the handoff path and `address-mr-comments`;
  - without a folder: the prompt contains `git worktree add .claude/worktrees/SOFRMPT-1 feat/x`;
  - without a handoff: the prompt contains `handoff.md nie istnieje`.
- [ ] **Step 2:** Run `npx vitest run test/tasks.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the same command. Expected: PASS.

### Task 5: Start the fresh session from the MR view

**Files:**
- Modify: `src/main/index.ts`:
  - `startAddress(key)` is modelled on `startExplain`;
  - IPC `mr-start-address`.
- Modify: `src/preload/index.ts`, `src/preload/index.d.ts`. They gain `startAddress(key: string): Promise<{ error: string | null; sessionId?: string }>`.
- Modify: `src/renderer/src/dashboard/MrView.vue`.

**`startAddress(key)`, in order**
1. Find the MR.
2. Resolve the repo (`repoForProject`).
3. Find the branch folder with the same `worktree list` logic as `mr-branch-folder`. Extract it into a named helper if it is needed twice.
4. Find the ticket: `mr.ticket ?? \`MR-${iid}\``.
5. Find the handoff with `findHandoff(ticket)`. It scans `opisDir()/<month>/<ticket>/handoff.md` and takes the newest.
6. Spawn with `spawnBackground` in the folder, or in the repo when there is no folder.
7. Run `waitForSessionId`, then `applyTicketOverride(appState, id, ticket)`, `saveState`, `refreshAgents`, then `pushSessions`.
8. Guard double clicks with a `startingAddress` set, as `startExplain` does.

**`MrView.vue`**
- `addressComments` calls `window.api.startAddress(props.row.key)`.
- It stores the returned id in `addressSessionId`.
- The `session` computed prefers `props.sessions.find((s) => s.id === addressSessionId.value)`.
- Remove `addressPrompt` and the `getMrBranchFolder` call there.

- [ ] **Step 1:** Implement.
- [ ] **Step 2:** Run the three checks. Expected: green.
- [ ] **Step 3:** Build and install. Clicking "Address comments" on one of the user's MRs shows a new session named `<TICKET>-cr` in the Claude pane, and the old task session is untouched.

### Task 6: CLAUDE.md rule and the skill step (outside the repo)

**Files:**
- Modify: `~/.claude/CLAUDE.md`. In "Task workflow — prove it in the browser…", add one rule: at the end of each stage, the task session writes or refreshes `Desktop\Opis zadan\<MM-YYYY>\<TICKET>\handoff.md`, using the sections from Task 1.
- Modify: `~/.claude/skills/address-mr-comments/SKILL.md`. Step 1 gains: "If `handoff.md` exists in the task folder, read it first and trust it over guessing."

- [ ] **Step 1 (RED):** Run a baseline subagent with the current skill on a scenario where `handoff.md` exists with a key decision. Record whether it reads the file.
- [ ] **Step 2 (GREEN):** Edit the skill, then rerun the same scenario. Expected: it reads `handoff.md` before the threads.
- [ ] **Step 3:** Show the user the CLAUDE.md diff before saving it, because it is their global file. Use AskUserQuestion.

## Part 3: Outer loop

### Task 7: Transcript digest (pure)

**Files:**
- Create: `src/main/factory.ts`
- Test: `test/factory.test.ts`

**Interfaces:**
- Produces `type Digest` with these fields:
  - `{ sessionId; project; ticket: string | null; model: string | null }`
  - `{ turns; tokensRead; peakContext; avgContext; compactions }`
  - `{ tools: Record<string, { calls: number; errors: number }> }`
  - `{ repeatedCommands: { command: string; count: number }[] }`
  - `{ skills: string[]; subagents: { type: string; model: string | null }[] }`
  - `{ userMessages: number; corrections: string[]; ruleFlags: string[] }`
- Produces `digestTranscript(lines: string[], meta: { sessionId: string; project: string; ticket: string | null }): Digest`.

**Rules**
- **Context per turn:** context = `input + cache_read + cache_creation` of each assistant `usage`.
- **Compactions:** count lines with `isCompactSummary: true` or a system `subtype: 'compact_boundary'`.
- **Tool errors:** a `tool_result` with `is_error: true` counts against the tool of its `tool_use_id`.
- **Repeated commands:** identical Bash `command` values seen 3 or more times.
- **Skills and subagents:**
  - skills come from `Skill` `input.skill`;
  - subagents come from `Agent` `input.subagent_type` and `input.model`.
- **Corrections:** a user text message, not a tool result, that follows an assistant message and matches `/\b(nie|źle|dlaczego|znowu|miało być|przecież)\b/i`. Keep it clipped to 200 characters, at most 10.
- **Rule flags:**
  - `'commit-without-ask'`: a Bash `git commit` or `git push` whose preceding user text does not match `/commit|push|wypchnij|zacommituj|tak/i`;
  - `'co-authored-by'`: any tool input containing `Co-Authored-By`;
  - `'chrome-launch'`: Bash matching `/chrome(\.exe)?\b.*--remote-debugging-port|--user-data-dir/i`.

- [ ] **Step 1: Write the failing tests.** Each uses a fixture of hand-written JSONL lines:
  - token sums, peak and average;
  - a compaction counted;
  - a tool error attributed to Bash;
  - a command repeated 3 times listed, and one repeated 2 times not listed;
  - a Skill and an Agent recorded;
  - a correction captured and clipped;
  - each rule flag raised once, and not raised when the user asked for the commit.
- [ ] **Step 2:** Run `npx vitest run test/factory.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement. Malformed lines are skipped.
- [ ] **Step 4:** Run the same command. Expected: PASS.

### Task 8: Proposals, trend and due check (pure)

**Files:**
- Modify: `src/main/factory.ts`
- Test: `test/factory.test.ts`

**Interfaces:**
- `type Proposal = { id: string; target: string; title: string; evidence: string[]; find: string; replace: string }`
- `parseProposals(json: unknown): Proposal[]`. Drops entries with missing fields, and drops targets outside `~/.claude/skills/` and `~/.claude/CLAUDE.md`. The home dir is a parameter.
- `applyProposal(text: string, p: Proposal): { text: string } | { error: string }`. It returns an error when `find` occurs 0 times or more than once.
- `isFactoryDue(lastRun: number | null, now: number): boolean`. True when `lastRun` is null or `now - lastRun >= 24h`.
- `tokenTrend(digestsByDate: Record<string, Digest[]>): { date: string; tokens: number }[]`. Sorted by date.

- [ ] **Step 1:** Write the failing tests for each function, including:
  - a target outside the allowed paths is dropped;
  - a `find` that occurs twice is refused;
  - `isFactoryDue` is false at 23h and true at 24h.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run them. Expected: PASS.

### Task 9: Collect, score, schedule (IO)

**Files:**
- Modify: `src/main/factory.ts`. Add IO functions with injected paths: `collectDigests(projectsDir, since, outDir)` and `ensureRubric(path)`.
- Modify: `src/main/tasks.ts`. Add `scoreArgs(day: string, root: string): string[]`, tested in `test/tasks.test.ts`. It returns the `claude -p` args:
  - `--model sonnet`;
  - `--allowedTools Read Glob Grep Write`;
  - `--add-dir <home>/.claude/skills`;
  - the prompt.
- Modify: `src/main/store.ts`. Add `factoryLastRun: number | null` to the state, loaded defensively.
- Modify: `src/main/index.ts`. Add `runFactory()`, a check at start and hourly via `isFactoryDue`, IPC `factory-run-now`, and a guard against concurrent runs.

**Layout of `~/.claude/factory/`**
- `rubric.md`: a default is written by `ensureRubric` when missing. It scores efficiency, code quality, tests and rule adherence, 1–5 each, with one-line criteria.
- `digests/<YYYY-MM-DD>/<sessionId>.json`
- `reports/<day>.md`
- `proposals/<day>.json`
- `dismissed.json`

**The scoring prompt** (Polish)
- Read only `digests/<day>/*.json`, `rubric.md` and `dismissed.json`.
- Score every session.
- Group failures that repeat in 2 or more sessions.
- Write `reports/<day>.md` with a table of sessions, the groups and the trend.
- Write `proposals/<day>.json` in the `Proposal` shape, with `find` copied verbatim from the target file. Skip anything already in `dismissed.json`.
- Edit no other file.

- [ ] **Step 1:** Write the failing `scoreArgs` test: it includes `--model`, `sonnet`, `-p`, and a prompt containing `digests/2026-11-16` and `proposals/2026-11-16.json`.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement `scoreArgs`, then the IO and the scheduling.
- [ ] **Step 4:** Run the three checks. Expected: green.

### Task 10: Factory view

**Files:**
- Modify: `src/renderer/src/dashboard/dashboard.ts`. Add `'factory'` to `DashboardPage`.
- Modify: `Sidebar.vue`. Add a nav entry, with an existing icon.
- Modify: `DashboardApp.vue`. Render it as a full page like `HostsView` (no list column).
- Create: `src/renderer/src/dashboard/FactoryView.vue`.
- Modify: `src/main/index.ts` and the preload. Add IPC:
  - `factory-report` returns `{ day: string | null; report: string | null; proposals: (Proposal & { isDismissed: boolean })[]; trend: { date: string; tokens: number }[]; isRunning: boolean; lastRun: number | null }`;
  - `factory-run-now`;
  - `factory-apply(id)`: native confirm, read the target, `applyProposal`, write the file, return `{ error }`;
  - `factory-dismiss(id)`: append to `dismissed.json`;
  - `factory-test(id)`: start a `--bg` session in `~/.claude` with the prompt "Użyj superpowers:writing-skills: przetestuj tę zmianę (baseline i green) zanim ją zastosujesz: <proposal>".

**The view**
- A header with the last run time and a "Run now" button.
- A token trend bar row per day.
- The report rendered with `DocView`.
- Proposal cards showing the title, the target, the evidence, and a find/replace diff, with the buttons Apply, Test first and Dismiss.

- [ ] **Step 1:** Implement the IPC and preload.
- [ ] **Step 2:** Implement the view and the navigation.
- [ ] **Step 3:** Run the three checks. Expected: green.
- [ ] **Step 4:** Build and install. Press "Run now". Expected:
  - after the run, `~/.claude/factory/reports/<today>.md` exists and shows in the view;
  - Apply on a stale proposal shows the refusal error.
