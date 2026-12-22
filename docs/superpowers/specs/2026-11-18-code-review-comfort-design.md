# Code view: easier to read and judge changes

## Why

The user reviews a lot of code in Cockpit's code view (their own tickets and other people's MRs) and still finds it hard to look at and judge. They want to see how big each change is, keep track of what they have already looked at, read the diff comfortably with red-green colour blindness, and understand a name without leaving the line they are on.

## Goals

1. **Size of every change.** Each file in the Changes panel shows `+N −M` lines with a small bar. The panel header shows the total (`12 files +340 −120`). The open file's header shows its own `+N −M`.
2. **Viewed files.** Each changed file has a "viewed" checkbox, as in GitLab. The header shows progress (`Viewed 5/12`) and viewed files are dimmed. Viewed state is remembered per branch, and a file that changes after it was marked viewed is unmarked again.
3. **A diff readable with red-green colour blindness.** Keep green for added and red for removed (the user's choice), but with clearly stronger contrast:
   - brighter, more saturated line backgrounds;
   - a much stronger highlight on changed words;
   - a solid gutter bar;
   - a `+`/`−` sign in the gutter, so colour is never the only signal.

   The `+N −M` numbers always carry their sign.
4. **Definition peek on hover.** Resting the mouse over a name for about 0.5 s opens a small popup with the definition's code (about 12 lines), its file and line, and a "Go to definition" link. Plain click keeps placing the cursor, and Ctrl+click keeps jumping.
   - For `this.x` (a component or class member), the popup shows where `x` is declared in the current file (`data()`, `props`, `computed`, a class field) and the places that assign it (`this.x = …`).
   - When an assignment is `new Ctor(…)` or a call to an imported factory, the popup also shows the start of that class or factory's definition, so the user sees the shape of the object.

## Non-goals

- No runtime values. The peek shows the code shape, not live data from the running app.
- No language server (TypeScript or Vue). This reuses the pattern rules and `git grep` search added earlier (`codenav.ts`, `ide-search`).
- No grouping or sorting of the Changes panel and no keyboard navigation in this round. The user did not pick them.

## Anti-goals

- The hover popup must not get in the way of reading or editing:
  - it does not open while the user is selecting text or typing;
  - it closes on mouse leave, scroll or Esc;
  - a name with no definition found shows nothing, rather than an empty box.
- Line counts must not slow down opening the Changes panel noticeably: one extra `git diff --numstat` call, run in parallel with the calls already made.

## Approaches

- **Peek from the existing grep and pattern rules (chosen).** It reuses `searchCode` and `groupHits`, and adds a member lookup for `this.x` in the open file. It is fast and works for JS, Vue and TS. It is approximate in the same way smart search is.
- A language server would be precise but heavy, and weak for the JS-heavy smart TV repos. It was rejected earlier for smart search, for the same reasons.
- Line counts: `git diff --numstat` against the same base the panel already uses (the merge base, or `HEAD` in "uncommitted only" mode, or the two origin refs for read-only MRs). Untracked files count all their lines as added. The alternative, computing counts in the renderer from the two file texts, would need every file read up front, so it was rejected.

## Decided with the user

- Colour blindness type: red-green. The user first accepted a blue/orange palette, then asked to keep green/red with higher contrast. Green/red with stronger contrast and `+`/`−` gutter signs is final.
- Peek trigger: hover with a short delay (about 0.5 s), like VS Code.

## Details for the builder

- `ChangedFile` gains `added: number | null` and `removed: number | null`. Binary files from `--numstat` (`-\t-`) are `null` and show `bin`. Untracked files read their line count in the main process, capped at the existing `MAX_FILE_BYTES`.
- Viewed state:
  - stored in `localStorage` under `dash.viewed.<branch>`;
  - the value is a map from path to a signature of that file's change (`added:removed`, plus the file's uncommitted marker);
  - a signature that differs from the stored one counts as not viewed.
- The peek reads definition snippets through the existing `readFile` / `readRefFile` calls. The snippet starts at the definition line and runs 12 lines or to the end of the block, whichever is shorter. It is shown with the editor's syntax colours if that is cheap; otherwise plain monospace.
- Colours are tokens on the code view, so they can be tuned in one place. The `+N −M` numbers follow the same palette, and the sign is always written.

## Left to the builder

- Exact sizes and placement of the bar, checkbox and popup, matching the existing sidebar and editor styles.
- How the popup avoids the window edges.
