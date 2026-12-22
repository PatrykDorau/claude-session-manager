# Smart Code Search Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When the code-view search is a single name, show its definitions first with imports and usages collapsed, and let the user limit the search to part of the repository.

**Architecture:** The main process keeps running `git grep`, now with whole-word matching for names and an optional pathspec scope. The renderer groups the returned hits into definition, import and usage with pure pattern rules in `codenav.ts`, and adds file-name definitions from the file list it already has.

**Tech Stack:** Electron main (`runGit`), Vue 3 `<script setup lang="ts">`, Vitest (node environment).

**Spec:** `docs/superpowers/specs/2026-11-18-smart-code-search-design.md`

## Global Constraints

- Named exports only, named arrow functions only, no code comments, booleans start with `is`.
- Smallest diff: do not touch unrelated code in `CodeView.vue`, `index.ts` or the preload.
- The 300-hit cap (`MAX_SEARCH_MATCHES`) stays.
- Never commit or push (the user's rule); leave everything in the working tree.

## Review Focus

- A name that is also a substring of other names (`load` vs `loadPlayer`): only whole-word hits, so `loadPlayer` lines do not show up for `load`. Covered by the `-w` flag (Task 2 test on args).
- A call that looks like a method definition (`  load(x)` on its own line, or `if (load(x)) {`): must be a usage, not a definition. Task 1 test.
- A PascalCase component name (`UiButton`) whose file is `ui-button/index.vue`: must appear as a definition. Task 1 test.
- A scope with spaces around it or a leading `./`: trimmed and normalised, not passed raw to git. Task 2 test.
- A query with spaces or symbols (`this.player.once`): flat list as today, no grouping. Task 1 test (`isIdentifierQuery`).

---

### Task 1: Classify hits

**Files:**
- Modify: `src/renderer/src/dashboard/codenav.ts`
- Test: `test/codenav.test.ts`

**Interfaces:**
- Consumes: nothing new.
- Produces:
  - `export type HitKind = 'definition' | 'import' | 'usage'`
  - `export interface CodeHit { path: string; line: number; text: string }`
  - `export const isIdentifierQuery = (query: string): boolean`: true for `/^[\w$]+$/` after trim.
  - `export const hitKind = (text: string, name: string): HitKind`
  - `export const fileDefinitions = (name: string, files: string[]): CodeHit[]`: `{ path, line: 1, text: '' }` for each file whose base name (without extension, or the folder name for `index.*`) equals `name` or its kebab-case form, case-insensitive.
  - `export const groupHits = (hits: CodeHit[], name: string, files: string[]): { definitions: CodeHit[]; imports: CodeHit[]; usages: CodeHit[] }`: file definitions first, then line definitions; no duplicate `path:line`.

- [ ] **Step 1: Write the failing tests** in `test/codenav.test.ts`:

```ts
describe('hitKind', () => {
  it('finds declarations, methods and component names', () => {
    expect(hitKind('export const loadPlayer = async () => {', 'loadPlayer')).toBe('definition')
    expect(hitKind('  async loadPlayer(id) {', 'loadPlayer')).toBe('definition')
    expect(hitKind('  loadPlayer: function (id) {', 'loadPlayer')).toBe('definition')
    expect(hitKind('  loadPlayer: (id) => {', 'loadPlayer')).toBe('definition')
    expect(hitKind("  name: 'UiButton',", 'UiButton')).toBe('definition')
  })
  it('keeps calls and imports apart from definitions', () => {
    expect(hitKind("import { loadPlayer } from '@/app/player'", 'loadPlayer')).toBe('import')
    expect(hitKind("export { loadPlayer } from './player'", 'loadPlayer')).toBe('import')
    expect(hitKind('  loadPlayer(id)', 'loadPlayer')).toBe('usage')
    expect(hitKind('if (loadPlayer(id)) {', 'loadPlayer')).toBe('usage')
    expect(hitKind('await this.loadPlayer(id)', 'loadPlayer')).toBe('usage')
  })
})

describe('isIdentifierQuery', () => {
  it('accepts a single name only', () => {
    expect(isIdentifierQuery(' loadPlayer ')).toBe(true)
    expect(isIdentifierQuery('this.player.once')).toBe(false)
    expect(isIdentifierQuery('load player')).toBe(false)
  })
})

describe('groupHits', () => {
  it('puts the component file first and splits the rest', () => {
    const files = ['src/components/ui-button/index.vue', 'src/views/home.vue']
    const hits = [
      { path: 'src/views/home.vue', line: 3, text: "import UiButton from '@/components/ui-button/index.vue'" },
      { path: 'src/views/home.vue', line: 9, text: 'components: { UiButton },' },
      { path: 'src/components/ui-button/index.vue', line: 12, text: "name: 'UiButton'," }
    ]
    const grouped = groupHits(hits, 'UiButton', files)
    expect(grouped.definitions.map((h) => `${h.path}:${h.line}`)).toEqual(['src/components/ui-button/index.vue:1', 'src/components/ui-button/index.vue:12'])
    expect(grouped.imports).toHaveLength(1)
    expect(grouped.usages).toHaveLength(1)
  })
})
```

- [ ] **Step 2: Run** `npx vitest run test/codenav.test.ts`. Expected: FAIL, the new exports do not exist.

- [ ] **Step 3: Implement** the four exports in `codenav.ts`.
  - `hitKind`: import first (line starts with `import` or `export … from` and contains the name as a word).
  - Then definition: reuse the declaration shape of `DEFINITION`, but anchored to this single line.
  - A method or property counts as a definition when the line, after indentation, starts with `(async )?name(` and ends with `{`, or starts with `name: function`, `name: (async )?(`, `name: (async )?[\w$]+ =>`, or is `name: 'Name'`/`"Name"` with the quoted value equal to the name.
  - A line that only starts with `name(` without the trailing `{` is a usage.
  - The kebab-case form of `UiButton` is `ui-button`.

- [ ] **Step 4: Run** `npx vitest run test/codenav.test.ts`. Expected: PASS.

### Task 2: Whole-word search and scope in the main process

**Files:**
- Modify: `src/main/ide.ts` (new `searchArgs`), `src/main/index.ts` (`ideSearch` and the `ide-search` handler), `src/preload/index.ts`, `src/preload/index.d.ts`
- Test: `test/ide.test.ts`

**Interfaces:**
- Consumes: `parseGrep` (exists).
- Produces:
  - `export const searchArgs = (query: string, scope: string, isWord: boolean): string[]` in `ide.ts`: the full `git` argument list.
  - Preload: `searchCode: (cwd: string, query: string, scope: string, isWord: boolean) => Promise<{ path: string; line: number; text: string }[]>`
  - IPC `ide-search` takes `(cwd, query, scope, isWord)`.

- [ ] **Step 1: Write the failing tests** in `test/ide.test.ts`:

```ts
describe('searchArgs', () => {
  const base = ['grep', '-n', '-I', '-i', '-F', '--untracked', '--full-name']
  it('searches the whole repository by default', () => {
    expect(searchArgs('foo', '', false)).toEqual([...base, '-e', 'foo'])
  })
  it('adds whole-word matching for names', () => {
    expect(searchArgs('load', '', true)).toEqual([...base, '-w', '-e', 'load'])
  })
  it('turns a scope into a pathspec', () => {
    expect(searchArgs('foo', ' ./src/javascript/ ', false)).toEqual([...base, '-e', 'foo', '--', 'src/javascript/'])
    expect(searchArgs('foo', 'components', false)).toEqual([...base, '-e', 'foo', '--', ':(glob)**/components/**'])
    expect(searchArgs('foo', '**/store/**', false)).toEqual([...base, '-e', 'foo', '--', ':(glob)**/store/**'])
    expect(searchArgs('foo', '*.vue', false)).toEqual([...base, '-e', 'foo', '--', '*.vue'])
  })
})
```

- [ ] **Step 2: Run** `npx vitest run test/ide.test.ts`. Expected: FAIL, `searchArgs` is not exported.

- [ ] **Step 3: Implement** `searchArgs`.
  - Trim the scope and drop a leading `./`.
  - A bare word with no `/`, `*` or `.` becomes `:(glob)**/<word>/**`.
  - A scope containing `**` gets the `:(glob)` prefix.
  - Anything else is passed as is.
  - Make `ideSearch(cwd, query, scope, isWord)` in `index.ts` use it.
  - Pass the new arguments through the IPC handler and the preload (`.ts` and `.d.ts`).

- [ ] **Step 4: Run** `npx vitest run test/ide.test.ts` and `npm run typecheck`. Expected: PASS. The typecheck fails only in `CodeView.vue` (old call), and Task 3 fixes that.

### Task 3: Grouped results and the scope field in the code view

**Files:**
- Modify: `src/renderer/src/dashboard/CodeView.vue` (the `search` view added earlier: `searchQuery`, `runSearch`, the `view === 'search'` template block and its styles)

**Interfaces:**
- Consumes: `isIdentifierQuery`, `groupHits`, `CodeHit` (Task 1); `window.api.searchCode(cwd, query, scope, isWord)` (Task 2).
- Produces: UI only.

- [ ] **Step 1: State.**
  - Add `searchScope` (string). Read it from and save it to `localStorage` key `dash.searchScope` inside try/catch.
  - Add `isImportsOpen` and `isUsagesOpen` refs.
  - Add `grouped`, a computed: `null` when `searchedFor` is not an identifier query, otherwise `groupHits(searchResults, searchedFor, files.value)`.
  - `runSearch` passes `searchScope` and `isIdentifierQuery(query)`.
  - Changing the scope re-runs the search.
  - On every new result set, open usages when there is no definition, otherwise close them.

- [ ] **Step 2: Template.**
  - Under the search input, add a "Where" row: a text input bound to `searchScope` (placeholder `whole repository`). Next to it, three small buttons:
    - `src` sets `src`;
    - `components` sets `components`;
    - `this folder` sets the open file's folder, disabled with no open file.
  - The active one is highlighted, and `×` clears the scope.
  - When `grouped` is set, show:
    - a "Definitions (n)" heading with the definition rows, always open, with "No definition found" when empty;
    - "Imports (n)" and "Usages (n)" as toggle headings with their rows.

    Otherwise show the current flat list.
  - Rows reuse the existing `.row.hit` markup. A file-level definition with empty text shows the file path instead.

- [ ] **Step 3: Verify.**
  - Run `npm run typecheck`, then `npx vitest run`. Expected: all pass.
  - A subagent then checks the UI on a second Cockpit instance with a copied user-data-dir, never the user's running one.
  - The check: open a ticket's code view, search `loadPlayer` (or a name that exists in that repo), and confirm the definition is first. Then set the scope to `components` and confirm the hits narrow.
