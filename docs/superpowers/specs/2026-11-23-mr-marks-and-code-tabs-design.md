# MR list marks and filter, and file tabs in the code view

## Why

- The user reviews other people's MRs and wants to skip the ones that already have enough approvals.
- They want to see at a glance which MRs on the list are already merged and which ones they have approved.
- While reading code they jump to definitions in other files and want to switch between several open files without losing their place.
- Adding comments on any MR line already works, so it is out of scope.

## Decisions (user)

1. **"< 2 approvals" filter.**
   - The MR list gets a checkbox that keeps only MRs with fewer than 2 approvals.
   - Every approval counts, including the user's own.
   - The checkbox state is stored like the other list filters.
2. **Merged and approved-by-me marks.**
   - An MR on the list that is already merged gets an icon, a coloured frame and a "merged" badge, and sorts to the bottom of its group.
   - The state comes from GitLab. Items from to-dos carry their `state`; items from the "opened" queries are `opened`.
   - "Approved by me" gets the same treatment (icon, frame, badge) in another colour.
   - No new GitLab queries; only MRs already on the list are marked.
3. **File tabs in the code view.**
   - A tab bar sits above the editor. Every file open, including go to definition and go to import, adds a tab or switches to the existing one.
   - A tab remembers its line and scroll position.
   - A tab is closed with "×" or a middle click. At most 12 tabs are kept; opening a 13th drops the least recently used tab.
   - Tabs belong to one code view (ticket or MR) and reset when the diff source changes (worktree vs MR).

## Approaches

- **Tabs:** tab state in `CodeView.vue`, with a pure `codetabs.ts` module (add, switch, close, limit) that has unit tests. This is the chosen approach.
- The alternative was one CodeMirror instance per tab. It was rejected because it costs memory and the existing code assumes a single editor.
