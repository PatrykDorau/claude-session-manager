# Ready for testing: hand merged tickets to QA from Cockpit

## Why

After a merge request is merged, the user still goes to GitLab and Jira for every ticket. They wait for the pipeline on the target branch, check that the deploys finished, move the ticket to Internal testing, post the test cases as a Jira comment and remove themselves as assignee. It is the same handful of clicks for every ticket, and it is the main reason they open GitLab after the merge. Cockpit already knows the tickets, the merge requests and the test cases, so it can show which tickets are ready and do the hand-off with one click.

## What exists today (checked in the code on 2026-11-26)

- The ticket list (`TicketList.vue`) shows the user's Jira tickets (`taskJql`: `assignee = currentUser() AND resolution = Unresolved`) in lanes by status. The lane `release` (`taskview.ts`) holds `to release`, `waiting for internal release` and `ready for release`.
- When the user merges in Cockpit, `offerReleaseStatus` (`src/main/index.ts`) offers to move the ticket to "Waiting for internal release" (`releaseTransition` in `jira.ts`).
- `jira.ts` has `fetchTransitions`, `doTransition` and `postComment`. Nothing changes the assignee yet.
- The "my MRs" list fetches only open merge requests (`state=opened` in `gitlab.ts`), so merged ones are not in it. `findTicketMr` (`mractions.ts`) finds the user's merge request for a ticket with `state=all`.
- Test cases are written by `qa-writer` to `Desktop/Opis zadan/<month>/<KEY>/test-case.md`. `taskmeta.ts` already detects that file. 14 of 26 November tickets have one.

## Goals

1. **Filter.** The ticket list gets a filter "Ready for testing". It shows the user's tickets whose Jira status is "Waiting for internal release".
2. **Readiness per ticket.** For each of those tickets Cockpit shows, when the filter is opened or refreshed:
   - the merged merge request (`findTicketMr`, state `merged`);
   - the pipeline of the commit the merge produced, on the target branch;
   - the deployments made by that pipeline, with their environment names (for tigo: `tigo-dev`, `salt-dev`) and states;
   - whether `test-case.md` exists for the ticket.
   A ticket is **ready** when the merge request is merged, that pipeline succeeded, every deployment from it succeeded, and `test-case.md` exists. Otherwise the row says what is missing or still running (for example "pipeline running", "deploy to salt-dev failed", "no test cases").
3. **Release action.** For a ready ticket, "Release" does three steps in order:
   1. move the ticket to Internal testing (the transition whose target status is "Internal testing");
   2. post the content of `test-case.md` as a Jira comment;
   3. set the assignee to empty (Unassigned).
   It stops at the first step that fails and shows which step failed and why. Steps already done are not repeated on the next try (a ticket already in Internal testing skips step 1).
4. **Release all ready.** One button runs the release action for every ready ticket in the filter, one after another, and then shows a short result per ticket. Tickets that are not ready are skipped.
5. **One confirmation.** Both buttons first show a confirmation that lists the tickets and the three steps. Nothing is sent to Jira before the user confirms.

## Non-goals

- No background watching or notifications (approach 2 below was not chosen). It can be added later or reported by the dispatcher.
- No generation of missing test cases. A ticket without `test-case.md` stays not ready.
- No changes to the merge request list, the merge flow or `offerReleaseStatus`.
- No checking of the running app on the test environment. A successful deployment is enough.

## Anti-goals

- The hand-off must never run without the user's click and confirmation.
- A ticket must never be moved or unassigned while its pipeline or a deployment is not successful.
- This feature is Cockpit code run by the user's click. It does not give Claude sessions any way to change Jira (CLAUDE.md forbids Claude to transition or edit Jira issues). No bridge route or `cockpit.js` command is added for it.

## Approaches

1. **On demand, in Cockpit's main process (chosen).** The checks run when the filter is opened or refreshed. The release action is a new main-process function built on `jira.ts`. It needs the least code, reuses what exists and runs nothing in the background. The cost is that the user learns about readiness only when they open the filter.
2. **The same, plus a background watcher** that polls merged merge requests every few minutes and notifies the user. It is more convenient, but it adds GitLab traffic and another watcher with its own state next to `watchMrs`. Not chosen for now.
3. **A Claude session doing the hand-off.** Rejected: CLAUDE.md forbids Claude to transition or edit Jira issues.

## Decided with the user

- The filter lives with the tasks and offers both a per-ticket button and "release all ready".
- The source status is "Waiting for internal release"; the target is Internal testing.
- A missing `test-case.md` holds the ticket back.
- "Remove myself" means Unassigned.
- Approach 1.

## Calls made during design (the user can overrule)

- The merge commit is `merge_commit_sha`, or `squash_commit_sha` when the first is empty (squash with fast-forward). The pipeline is the newest one for that SHA on the merge request's target branch.
- Deployments of the pipeline are the project's deployments whose `deployable.pipeline.id` is that pipeline. A pipeline with no deployments counts as deployed (some projects do not deploy), and the row says "no deploy".
- `test-case.md` is looked up in every month folder under `Desktop/Opis zadan` (`<month>/<KEY>/test-case.md`); the newest one wins.
- The comment is the file's Markdown converted to Jira Server wiki markup: `#`–`###` headings to `h1.`–`h3.`, `**bold**` to `*bold*`, `- ` lists to `* `, numbered lists to `# `, inline code to `{{code}}`. Other text is posted as it is.
- The transition to Internal testing is found like `releaseTransition`: by target status, then by transition name, matching `internal testing` but not `waiting for internal testing`.
- Unassigning uses Jira Server's `PUT /rest/api/2/issue/{key}/assignee` with `{"name": null}`.
- After a release the ticket list is refreshed (`refreshMyTasks`), so a released ticket leaves the filter.
- **Half-released tickets stay visible.** The filter also shows tickets in Internal testing that are still assigned to the user (they are already in the task list, because `taskJql` selects the user's unresolved tickets). Such a row is "release unfinished" and offers "Finish release", which runs only the missing steps.
- **No duplicate comment.** Before step 2 Cockpit reads the ticket's comments (`fetchTicketDetail` already loads them). When a comment by the user already contains the converted test cases' first heading, step 2 is skipped.
- **Deploy states.** The pipeline must have status `success`. A pipeline with status `manual`, `running`, `pending` or `failed` is not ready. Every deployment of that pipeline must have status `success`; `created`, `blocked`, `running` or `failed` keep the ticket not ready, and the row names the environment.
- **Several merge requests.** A ticket can have merge requests in more than one repository, and one merge request can carry two tickets. Readiness uses all of the user's merge requests whose title contains the ticket key and that are not closed. Every one of them must be merged, with its own pipeline and deployments ready. An open one keeps the ticket not ready ("MR !123 still open").
- **All environments count.** Every deployment made by the post-merge pipeline must succeed, whatever the environment name. The post-merge pipeline on `develop` deploys only to dev environments in the user's projects (checked on MR !458: `tigo-dev`, `salt-dev`).
- **Wiki conversion covers more.** Code fences become `{code}…{code}`, Markdown tables become Jira tables (`||head||`, `|cell|`), and links `[text](url)` become `[text|url]`. Nested lists keep their depth (`**`, `##`).

## Left to the builder

- The exact look of the filter, the row details and the result list, following the ticket list's existing style.
- Caching the GitLab results between refreshes.
