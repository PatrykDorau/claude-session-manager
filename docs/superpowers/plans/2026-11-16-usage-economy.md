# Usage economy Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Size/risk decider, Sonnet-by-default "Address comments", Clear + handoff, idle-large alert, model tag on tiles, and a "Zużycie" section in the Factory report.

**Architecture:** Pure helpers in `src/main/handoffsize.ts`, `src/main/contextalert.ts`, `src/renderer/src/dashboard/context.ts` and `src/main/factory.ts` carry all logic and are unit-tested; `index.ts`, `ContextChip.vue`, `SessionBadge.vue` and the two lists only wire them.

**Tech Stack:** Electron, TypeScript, Vue 3, vitest.

**Spec:** `docs/superpowers/specs/2026-11-16-usage-economy-design.md`

## Global Constraints
- Named exports only; every arrow function assigned to a `const`; no code comments; booleans start with `is`; smallest diff.
- Do not commit. Leave changes in the working tree.
- Thresholds: idle-large = `contextTokens ≥ 100_000` and `now − lastActive ≥ 30 * 60_000`; Opus warn = `contextTokens ≥ 150_000` (`CONTEXT_WARN`).
- `Rozmiar:` line format: `Rozmiar: S|M|L — scope <S|M|L>, risk <low|high|critical> — <reason>`.
- Clear start prompt, verbatim: `Przeczytaj <handoff path> i kontynuuj od sekcji Otwarte.`
- Test command: `npx vitest run`; typecheck: `npx vue-tsc --noEmit -p tsconfig.web.json` (and `npm run typecheck` if present).

## Review Focus
- `/clear` sent while the handoff turn is still running or ended with a question → must never happen.
- Handoff file without a `Rozmiar:` line, or with odd casing/spacing → `null`, Sonnet default.
- A session that becomes active again and then idles again → alerted a second time, not never.
- `Session.model` values like `claude-opus-5-5`, `claude-sonnet-5-5`, `<synthetic>`, null → correct tag or none.
- Digests for sessions with no ticket → `size`/`risk` null, no crash.

---

### Task 1: Handoff size parser + Address comments model

**Files:**
- Create: `src/main/handoffsize.ts`, `test/handoffsize.test.ts`
- Modify: `src/main/tasks.ts` (`addressArgs`), `src/main/index.ts` (`startAddress` call site), `test/tasks.test.ts`

**Interfaces:**
- Produces: `parseHandoffSize(text: string): { size: 'S' | 'M' | 'L'; risk: 'low' | 'high' | 'critical' | null } | null`
- Produces: `addressArgs(input & { model: 'sonnet' | 'opus' })` — inserts `'--model', input.model` right after `'--bg'`.

- [ ] Tests: `parseHandoffSize('...\nRozmiar: M — scope S, risk high — player hook\n')` → `{ size: 'M', risk: 'high' }`; `'rozmiar: l - scope L, risk critical'` → `{ size: 'L', risk: 'critical' }`; `'Rozmiar: S — tiny'` → `{ size: 'S', risk: null }`; no line → `null`. `addressArgs({..., model: 'sonnet'})` starts `['--bg', '--model', 'sonnet', '--name', 'T-1-cr', ...]`.
- [ ] Run, watch fail. Implement. In `index.ts` `startAddress`: read the handoff text when `findHandoff` returned a path; `model = parseHandoffSize(text)?.risk === 'critical' ? 'opus' : 'sonnet'`.
- [ ] `npx vitest run test/handoffsize.test.ts test/tasks.test.ts` → PASS.

### Task 2: Idle-large alert

**Files:** Modify `src/main/contextalert.ts`, `src/main/index.ts`, `test/contextalert.test.ts`

**Interfaces:**
- Produces: `idleAlerts(sessions: { id: string; contextTokens: number | null; lastActive: number; status: string }[], alerted: ReadonlySet<string>, now: number): { toNotify: string[]; alerted: Set<string> }`
- Produces (renderer, Task 3 uses its own copy of the rule): `IDLE_LARGE_TOKENS = 100_000`, `IDLE_LARGE_MS = 30 * 60_000` exported from `contextalert.ts`.

- [ ] Tests: 120k, idle 31 min, status `idle` → notify once; second call with returned set → no notify; same session with `lastActive` updated to now → dropped from set; then idle again 31 min → notify again; status `working` → never; 90k → never.
- [ ] Implement; wire in `index.ts` next to `contextAlerts` with `let alertedIdle = new Set<string>()` and a `notifyIdle(s)` notification: title `Idle with a large context: <ticket|name|project>`, body `<N>k tokens — the cache has expired, so the next turn re-reads everything. Hand off and /clear before resuming.`
- [ ] `npx vitest run test/contextalert.test.ts` → PASS.

### Task 3: Clear + handoff and idle chip

**Files:** Modify `src/renderer/src/dashboard/context.ts`, `src/renderer/src/dashboard/ContextChip.vue`, `test/context.test.ts`

**Interfaces:**
- Produces: `clearStartPrompt(ticket: string, now: Date): string` → `Przeczytaj ${handoffPath(ticket, now)} i kontynuuj od sekcji Otwarte.`
- Produces: `isIdleLarge(s: { contextTokens: number | null; lastActive: number; status: string }, now: number): boolean` (same thresholds as Task 2).
- Produces: `type ClearPhase = 'none' | 'handoff' | 'blocked'` and `nextClearStep(phase: ClearPhase, prev: string, status: string): { phase: ClearPhase; isClearNow: boolean }` — from `handoff`: `prev === 'working'` and `status` is `idle`/`checkout` → `{ phase: 'none', isClearNow: true }`; `status === 'waiting'` → `{ phase: 'blocked', isClearNow: false }`; otherwise unchanged. `blocked` → `none` once status is `working`.

- [ ] Tests for all three, including: `handoff` with `prev 'idle' → 'idle'` does not clear (the handoff turn has not started yet).
- [ ] Implement. In `ContextChip.vue`: show "Clear + handoff" when `mode === 'attach'`, ticket set, and (`level === 'danger'` or `isIdleLarge`); disabled with title "Wait until the session is idle" when status is `working`/`waiting` and phase is `none`. Click → `sendPrompt(handoffPrompt)`, phase `handoff`. `watch(() => session.status)` runs `nextClearStep`; on `isClearNow` → `writeTerminal(id, '/clear\r')`, then after the next status change to idle-or-working send `clearStartPrompt` via `sendPrompt` (simplest: `setTimeout` 1500 ms after `/clear`). Phase `blocked` → button label "Handoff needs you", disabled. Idle-large → chip class `warn`, title adds "idle — the cache expired, the next turn re-reads everything".
- [ ] `npx vitest run test/context.test.ts` → PASS; vue-tsc clean.

### Task 4: Model tag on dashboard tiles

**Files:** Modify `src/renderer/src/dashboard/context.ts`, `SessionBadge.vue`, `MrList.vue`, `TicketList.vue`, `test/context.test.ts`

**Interfaces:**
- Produces: `modelTag(model: string | null): 'O' | 'S' | 'H' | null` (substring match `opus`/`sonnet`/`haiku`, case-insensitive).
- `SessionBadge` props: `{ status: Status; model?: string | null; contextTokens?: number | null }`.

- [ ] Tests: `claude-opus-5-5` → `O`, `claude-sonnet-5-5` → `S`, `claude-haiku-5-5` → `H`, `<synthetic>` → null, null → null.
- [ ] Implement: badge shows the tag as a small letter next to the bot icon (badge widens to a pill when a tag exists); `O` with `contextTokens ≥ CONTEXT_WARN` gets class `heavy` (warn colour) and title "Opus with a large context — consider handoff and Sonnet". MrList passes `sessionOf(r)?.model` / `contextTokens`; TicketList passes the session its `liveStatus` came from (extend to return the session or add a sibling `liveSession(r)`).
- [ ] vitest + vue-tsc clean.

### Task 5: Factory "Zużycie"

**Files:** Modify `src/main/factory.ts`, `src/main/tasks.ts` (`scoreArgs` prompt), `src/main/index.ts` (collectDigests call), `test/factory.test.ts`, `test/tasks.test.ts`

**Interfaces:**
- Consumes: `parseHandoffSize` (Task 1).
- Produces: `stageOf(subagentType: string): string` — `browser-recorder → 'repro/verify'`, `side-effect-analyst → 'analyze'`, `qa-writer → 'qa'`, `self-reviewer → 'review'`, `task-implementer → 'implement'`, else `'other'`.
- `Digest` gains `stages: string[]`, `size: 'S'|'M'|'L'|null`, `risk: 'low'|'high'|'critical'|null`.
- `collectDigests(projectsDir, since, outDir, sizeOf?: (ticket: string) => ReturnType<typeof parseHandoffSize>)`.

- [ ] Tests: `digestEntries` with two Agent tool_uses (`self-reviewer`, `qa-writer`) → `stages` `['review', 'qa']`; `size`/`risk` null by default; `collectDigests` with a `sizeOf` stub writes them for a ticketed digest and null for a ticket-less one. `scoreArgs` prompt contains `Zużycie`.
- [ ] Implement. `scoreArgs` step 3 becomes: report also has a section `## Zużycie` — top 5 sessions by tokensRead, tokens per stage, size/risk vs stages actually run (list mismatches), share of Opus tokens, risk calls that look wrong (risk low but corrections about behaviour, or several sessions on the same ticket), and 1–3 conclusions; a threshold change to the decider is an ordinary proposal targeting `~/.claude/CLAUDE.md`. In `index.ts` pass `sizeOf` built from `findHandoff` + `readFileSync` + `parseHandoffSize`.
- [ ] `npx vitest run` → all PASS; vue-tsc clean.

### Task 6: CLAUDE.md decider (main session, after Tasks 1–5)

- [ ] Apply section 1 of the spec to `~/.claude/CLAUDE.md` exactly (new section + three edits). Show the user the diff in the final message.
- [ ] Build and install with the routine; report.
