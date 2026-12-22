# Flow panel — design

## Why
The user keeps refining the task workflow (`~/.claude/skills/task-workflow/SKILL.md`, `handoff` skill). They want one Cockpit view that shows the flow as it is *now* and where each of their tickets sits in it.

## Goals
- A "Flow" page in the dashboard rail (next to Factory).
- The stage diagram is read live from `task-workflow/SKILL.md`: numbered stage list + "Stage | Who | Model" table → 8 stage cards (number, name, who, model). The "Size | Agent stages | Models" table and the risk bullets render below as tables/lists.
- Every open ticket from "My tickets" with a `handoff.md` is a chip on its stage, from `Etap: <N>. …; następny: …`. The chip shows key and `Rozmiar` size·risk; tooltip: stage text, next stage, first "Następne kroki" item; click opens the ticket view.
- Tickets without a handoff or without a parseable `Etap:` line go to a "Bez handoffu" row.

## Non-goals
- Editing the flow from Cockpit.
- Highlighting stages per size (the size table is free text).
- A separate lane for "Address comments".

## Anti-goals
- A wrong diagram: when the skill no longer matches the expected shape, show a warning plus the raw skill text, never a half-parsed diagram.

## Approaches
- **Parse SKILL.md live (chosen by the user):** one source of truth; format drift falls back to raw text.
- Separate `flow.json`: reliable but describes the flow twice. Rejected.
- Hard-coded in Cockpit: stale after the first skill edit. Rejected.

## Design
- Main: pure `src/main/flow.ts` — `parseWorkflow(text)` and `parseHandoffStage(text)`; IPC `flow-state(keys)` reads the skill and each ticket's handoff (`findHandoff`, `parseHandoffSize`).
- Renderer: `FlowView.vue`, gets the ticket rows from `DashboardApp`, loads on open and every 30 s (my call, instead of a file watcher), "Otwórz SKILL.md" opens the file in the default editor.
- Stage number in `Etap:` is the first integer; numbers outside the parsed stages → "Bez handoffu".

## Left to the builder
Card styling, chip colours by risk, exact tooltip copy.
