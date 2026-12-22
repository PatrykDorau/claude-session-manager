# Smart code search in the code view

## Why

The user searches the repository from the code view mostly to find where something is defined, and wants to narrow the search to part of the repo (for example `src` or `components`). Today every `git grep` hit is listed flat, so the definition is lost among the calls.

## Goals

- When the query is a name (a single identifier), show its definitions first; imports and usages collapse below.
- Let the user limit the search to part of the repository.

## Non-goals

- No language server (TypeScript or Vue). No symbol index or fuzzy name search; both can come later and reuse the same definition rules.
- Ctrl+click navigation stays as it is.

## Anti-goals

- The search must not get slower in any way the user would notice, and must not hide hits: every hit stays reachable, only grouped.

## Approaches

- **A. Smarter grep (chosen).** Keep `git grep`, classify every hit as definition, import or usage with pattern rules, and add a scope field. It is fast, works for JS, Vue and TS, and reuses `codenav.ts`. Rare forms (a function assigned to an object on the fly) may land in usages.
- B. TypeScript language service: accurate for TS, but Vue SFCs need Volar, it is heavy per worktree, and weak for the JS-heavy smart TV repos.
- C. Symbol index (like VS Code's Ctrl+T): instant, fuzzy, but needs indexing and invalidation. Possible follow-up on top of A.

The user picked A.

## Design

**Query.** If the query is a single identifier (`/^[\w$]+$/`), search whole words (`git grep -w`) and group the hits. Any other query works as today: one flat list.

**Grouping** (a pure function next to `codenav.ts`, with tests). Each hit line is:
- **Definition:**
  - a declaration of the name (`const|let|var|function|class|interface|type|enum`, with optional `export`, `default`, `async`);
  - an object or class method or property defining it (`name(…) {`, `async name(`, `name: function`, `name: (…) =>`, `name: async (`), which covers Vue `methods`, Vuex `actions` and `getters`;
  - a component `name: 'Name'`.

  A file whose base name matches the query (`Name.vue`, `name.js`, `name/index.vue`, also the kebab-case form of a PascalCase name) is also added as a definition at line 1, taken from the file list.
- **Import:** an `import … from` or `export … from` line that binds the name.
- **Usage:** everything else.

**Results view.**
- Definitions show first, open.
- "Imports (n)" and "Usages (n)" are collapsed sections the user can open.
- If there is no definition, the usages open by default.
- Clicking a hit opens the file at that line, as today.

**Scope.**
- A "Where" field under the search input, with quick buttons: `src`, `components`, "this file's folder".
- The field also takes the user's own git pathspec (for example `src/javascript/app`, `*.vue`, `**/store/**`).
- Empty means the whole repository.
- The chosen scope is remembered per dashboard (local storage, like other panel settings).
- `components` matches any `components` folder (`:(glob)**/components/**`).

**Limits.** The cap of 300 hits stays. Definitions are taken from the whole capped list, so on a name with many hits the definition is still found as long as it is within the first 300. The scope field is the way to narrow beyond that.

## Left to the builder

Exact styling of the sections and the scope buttons, matching the existing code view sidebar.
