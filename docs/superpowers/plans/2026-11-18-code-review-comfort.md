# Code Review Comfort Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the code view easier to judge. Show `+N −M` per changed file and in total, add "viewed" checkboxes, give the diff green/red higher contrast with `+`/`−` gutter signs, and show a hover peek of a name's definition.

**Architecture:**
- The main process adds `git diff --numstat` to the change-list calls it already makes.
- The renderer keeps viewed state in `localStorage`.
- The peek is a CodeMirror `hoverTooltip` fed by the pure helpers in `codenav.ts` and the existing `readFile` / `searchCode` APIs.

**Tech Stack:** Electron main (`runGit`), Vue 3 + CodeMirror 6 (`@codemirror/view`, `@codemirror/merge`), Vitest (node environment).

**Spec:** `docs/superpowers/specs/2026-11-18-code-review-comfort-design.md`

## Global Constraints

- Named exports, named arrow functions, no code comments, `is` prefix for booleans, smallest diff.
- No commits (the user's rule). Build and install at the end, as the user asked: `npm run build:win`, stop `claude-cockpit`, `dist\claude-cockpit-1.5.7-setup.exe /S`, start `%LOCALAPPDATA%\Programs\claude-session-switcher\claude-cockpit.exe`.
- Keep green for added and red for removed, with higher contrast.

## Review Focus

- A binary file in `--numstat` (`-\t-\t path`) must show `bin`, not `NaN`. Task 1 test.
- A renamed file in `--numstat` (`a => b`, `src/{a => b}.ts`) must map to the new path. Task 1 test.
- A file marked viewed and then changed must come back unviewed. Task 2 test.
- Hovering whitespace or a keyword (`if`, `return`, `this`) shows no popup. Task 4 test (`peekTarget` returns null).
- A `this.x` member with no declaration or assignment found shows no popup. Task 4 test.

---

### Task 1: Line counts

**Files:**
- Modify: `src/main/ide.ts`, `src/main/index.ts` (`ideChanges`, `ideRefChanges`), `src/renderer/src/types.ts` (`ChangedFile`), `src/renderer/src/dashboard/CodeView.vue` (Changes rows, panel header, file header)
- Test: `test/ide.test.ts`

**Interfaces:**
- Produces:
  - `export const parseNumstat = (out: string): Map<string, { added: number | null; removed: number | null }>` in `ide.ts`.
  - `ChangedFile` gains `added?: number | null; removed?: number | null`.
  - `BranchChanges` gains `uncommittedCounts?: Record<string, { added: number | null; removed: number | null }>` (numstat against `HEAD`, used in "uncommitted only" mode).

- [ ] **Step 1: Write the failing test** `parseNumstat`:
  - `'12\t3\tsrc/a.ts'` gives `src/a.ts → {12, 3}`;
  - `'-\t-\timg/x.png'` gives `{null, null}`;
  - `'4\t1\tsrc/{old => new}/b.ts'` gives the key `src/new/b.ts`;
  - `'2\t2\told.ts => new.ts'` gives the key `new.ts`.
- [ ] **Step 2: Run** `npx vitest run test/ide.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Write `parseNumstat`.
  - In `ideChanges`, run `diff --numstat <base>` and `diff --numstat HEAD` in parallel with the existing calls.
  - Untracked files get `added` = their line count (read with `readFileSync`, skipped above `MAX_FILE_BYTES`, then `null`) and `removed: 0`.
  - `ideRefChanges` runs `diff --numstat <base> origin/<source>`.
- [ ] **Step 4: UI.**
  - Each row shows `+N` (green) and `−M` (red) and a 5-cell bar. The cells split by the added/removed share, and the count of filled cells scales with the file's total against the biggest file.
  - The panel header shows `<n> files +A −R`.
  - The open file's header shows its `+N −M`.
  - In "uncommitted only" mode, the numbers come from `uncommittedCounts`.
- [ ] **Step 5: Run** `npx vitest run test/ide.test.ts` and `npm run typecheck`. Expected: PASS.

### Task 2: Viewed files

**Files:**
- Create: `src/renderer/src/dashboard/viewed.ts`
- Modify: `CodeView.vue`
- Test: `test/viewed.test.ts`

**Interfaces:**
- Produces:
  - `export const changeSignature = (file: { added?: number | null; removed?: number | null }, isUncommitted: boolean): string` gives `${added}:${removed}:${isUncommitted ? 'u' : 'c'}`.
  - `export const isFileViewed = (viewed: Record<string, string>, path: string, signature: string): boolean`
  - `export const toggleViewed = (viewed: Record<string, string>, path: string, signature: string): Record<string, string>` returns a new map.

- [ ] **Step 1: Write the failing tests:**
  - viewed with the same signature is true;
  - a different signature is false;
  - toggling twice removes the entry.
- [ ] **Step 2: Run** `npx vitest run test/viewed.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `viewed.ts`.
- [ ] **Step 4: UI.**
  - A checkbox per row; clicking it does not open the file.
  - Viewed rows are dimmed.
  - The header shows `Viewed x/y`.
  - State lives in `localStorage` `dash.viewed.<branch>` (try/catch), loaded when the branch changes.
- [ ] **Step 5: Run** the tests and the typecheck. Expected: PASS.

### Task 3: Diff contrast and gutter signs

**Files:**
- Modify: `CodeView.vue` (the `surface` theme rules for `.cm-changedLine`, `.cm-changedText`, `.cm-deletedChunk`, the gutter classes; the `STATE_MARK` colours)

- [ ] **Step 1: Restyle.**
  - Added line background: green at about 0.2 alpha. Changed words: about 0.5 alpha plus an underline.
  - Deleted chunk: red at about 0.2, deleted words at about 0.5 plus a strikethrough-free underline.
  - Gutter: a 3px bar replaced by a `+`/`−` sign, in bold green or red, about 12px wide.
  - Pick the exact class names from `@codemirror/merge`'s output, read from `node_modules/@codemirror/merge/dist/index.js`.
- [ ] **Step 2: Run** `npm run typecheck`. Expected: PASS. A subagent checks the look later (Task 5).

### Task 4: Definition peek on hover

**Files:**
- Modify: `src/renderer/src/dashboard/codenav.ts`, `CodeView.vue`
- Test: `test/codenav.test.ts`

**Interfaces:**
- Produces in `codenav.ts`:
  - `export const peekTarget = (doc: string, pos: number): { name: string; isMember: boolean } | null`: null on whitespace or JS keywords. `isMember` is true when the name is preceded by `this.`.
  - `export const memberSites = (doc: string, name: string): { declarations: number[]; assignments: number[]; constructedFrom: string | null }`
    - Declarations are lines like `name:` or `name(` at an object or class level, or `name =` / `name;` as a class field.
    - Assignments are `this.name =` lines.
    - `constructedFrom` is the first `new X(` or `= X(` callee found on those assignment lines.
  - `export const snippetAt = (text: string, line: number, maxLines: number): string`: from `line`, stops when braces balance after the first `{`, or at `maxLines`.

- [ ] **Step 1: Write the failing tests:**
  - `peekTarget` on `this.player.once` at `player` gives `{ name: 'player', isMember: true }`;
  - on `if` gives null;
  - `memberSites` on a component with `data() { return { player: null } }` and `this.player = new Player(opts)` gives one declaration line, one assignment line and `constructedFrom: 'Player'`;
  - `snippetAt` stops at the closing brace of a 4-line function.
- [ ] **Step 2: Run** `npx vitest run test/codenav.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the three helpers.
- [ ] **Step 4: Wire the hover.**
  - Use `hoverTooltip(source, { hoverTime: 500 })` in the editor extensions.
  - **Members:** the source shows the `memberSites` lines from the open file. If `constructedFrom` is set, it adds the definition snippet of that name: via the import (`importLineOf` → `resolveImport` → `readFile` → `definitionLine`), else `definitionLine` in the open file, else `searchCode` + `groupHits` definitions[0].
  - **Plain names:** the same lookup chain.
  - The tooltip DOM shows `path:line` with a "Go to definition" link (`openStepChange`) and a `<pre>` with `snippetAt(text, line, 12)`.
  - The source returns null when nothing is found. Selection and typing are not affected: `hoverTooltip` only fires on mouse rest.
- [ ] **Step 5: Run** the tests and the typecheck. Expected: PASS.

### Task 5: Verify, review, install

- [ ] **Step 1:** Run `npx vitest run`. Expected: all pass.
- [ ] **Step 2:** Run the final whole-change review (subagent) and fix Critical/Important.
- [ ] **Step 3:** Run `npm run build:unpack`, then a subagent checks on a second instance with a copied user-data-dir:
  - the numbers and bars;
  - viewed toggling;
  - diff contrast (a downscaled crop);
  - hover peek on a plain name and on `this.player`.
- [ ] **Step 4:** Build the installer and install (the routine in Global Constraints).
