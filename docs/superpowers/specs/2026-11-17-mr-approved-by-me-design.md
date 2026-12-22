# MRs approved by me — design

## Why

In the "To review" mode of the MR list, merge requests the user has already approved look the same as the ones still waiting for their review. The list only knows whether a review session was started (`reviewedMrs[key] = headSha`, `src/main/index.ts`), and `withApprovals` in `src/main/gitlab.ts` only counts approvals without checking who gave them. The user wastes time scanning MRs they are already done with.

## Goals

- MRs the user approved get their own group, "Approved by me", shown last in "To review" (below "Reviewed").
- If new commits land after the user's approve, the MR moves to "New changes since your review", as it does today for reviewed MRs.
- An approve or unapprove clicked in Cockpit is reflected in the list right after the action, without waiting for the next poll.

## Non-goals

- No change to the "Mine" mode groups ("Threads to address" / "No open threads").
- No hiding of approved MRs and no new filter checkbox.
- No change to how the review session marks an MR as reviewed.

## Approaches

- **Separate group (chosen by the user).** A new `MrReviewState` value `approved`, ordered after `reviewed`.
- Badge only: the MR stays in its group with an "Approved" badge. Rejected: the list still mixes done and pending work.
- Hide approved MRs behind a filter. Rejected: the user loses sight of MRs they approved that are still open.

## Design

- `gitlab.ts`: the approvals request already fetches `approved_by`. Next to the count, derive `isApprovedByMe` by comparing `approved_by[].user.name` with the current user's name (the same identity the list already uses for `author`). Cache it alongside the count.
- `MrItem` / `MrRow` get `isApprovedByMe: boolean`.
- Store `approvedMrs: Record<string, string>` (MR key → head SHA at approve time) in `state.json`, set when the user approves in Cockpit and removed on unapprove.
- Review state:
  - approved by me and (no stored approve SHA, or stored SHA equals the current head SHA) → `approved`;
  - approved by me but the stored approve SHA differs from the head SHA → `new-changes`;
  - otherwise → today's `reviewState` result.
- `mrs.ts`: `GROUP_ORDER` gets `approved` last; label "approved by me", green with a check, distinct from "reviewed". `GROUP_TITLE` in `MrList.vue`: "Approved by me". The "Not reviewed" checkbox also hides approved MRs.
- After a successful approve or unapprove, call `forgetApprovals(key)` and push the MR list again.
- Tests: `reviewState` with the approve cases and `countApprovals` / the new "approved by me" helper, in the existing Vitest suite.

## Left to the builder

- Exact color and icon of the new group.
- Whether the "approved" decision lives in `reviewState` (extended signature) or in a separate helper called from `index.ts`.
