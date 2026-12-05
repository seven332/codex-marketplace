---
name: pr-merge
description: Merge and monitor an explicitly approved GitHub pull request until MERGED, recovering routine default-branch conflicts while preserving current-head review, CI, feedback, and branch-protection gates.
---

# PR Merge

Treat merging as a separate, explicitly authorized terminal action. Reaching merge readiness in
another workflow does not authorize this skill unless that workflow invocation explicitly included
merge approval.
That approval includes monitoring through the queue and routine conflict recovery, not substantial
design or behavior changes. Queue acceptance is not completion.

## Workflow

1. Require an explicit user request to merge this PR. An explicit `pr-workflow-loop` request may
   provide per-iteration merge approval when its scope says that it will merge each ready PR.
2. Identify the PR from an explicit number or URL, or from the current branch.
3. Read current PR state:
   ```bash
   gh pr view <pr-number> --json id,number,url,state,mergedAt,mergeCommit,isDraft,reviewDecision,mergeable,mergeStateStatus,headRefOid,headRefName,baseRefName,closingIssuesReferences,comments
   ```
   If already `MERGED`, go to step 9; stop if closed without merging. Keep the reviewed head,
   authorized base, and intended closing issue IDs together. Read queue policy (`isMergeQueueEnabled`),
   membership (`mergeQueueEntry`), and auto-merge via GraphQL. Use `autoMergeRequest(includeStack: true)`
   on hosts with stack support and `autoMergeRequest` on hosts without it; a failed read is not
   proof that no request is active. On resume or retry without an active request, check the timeline
   and merge-group results for the last attempt under this approval before writing. Stop for manual
   cancellation, unexplained removal, or a failed group check that is still unresolved.
   Stop for a draft, requested changes, or an unidentified head. Recheck unknown mergeability
   after CI; missing required approval still blocks submission.
   For an issue-backed workflow, verify closing references against the exact implementation issue
   selected by `issue-implement`. Stop and return to `pr-submit` if the PR would close its delivery
   parent, an unrelated sibling, or another unintended issue, or if an implementation issue that
   should close on merge is missing. Do not require a closing reference for standalone PRs or when
   the target branch and workflow intentionally use a non-closing issue link.
   For an existing queue/auto-merge request, use step 9 without rewriting its head; report a
   blocker if recovery needs a push while auto-merge is armed. Otherwise recover a confirmed
   conflict with the default target via `rebase-default-branch`; a conflict only with another
   queued PR is not one. Do not carry approval to a changed target or materially changed intent.
   Restart all gates on the published head; if recovery cannot advance it, report the blocker.
4. Run `pr-check check` on the same head. Stop for failed/cancelled required checks or a waiting
   blocker. For pending CI, use a bounded wait as in step 9, then return to step 3 even if CI is
   still pending. Waiting needs no further approval. Do not enable auto-merge unless explicitly requested.
5. Use `pr-address-review inspect` to inspect unresolved feedback. Stop while any
   actionable thread, unanswered blocking question, or requested change remains; return to the PR
   feedback loop instead of fixing it inside this terminal merge skill.
6. Inspect Code Review records required by the active `pr-workflow`:
   - Resolve the authenticated identity with `gh api user --jq '.login'`. The marker must match
     the exact grammar on the comment's first non-whitespace line. Require `viewerDidAuthor: true`
     and matching `author.login`, unless repository guidance names another exact trusted producer.
     Query missing provenance via GraphQL; text, write access, or author association is not proof.
   - Use the latest trusted verdict for this PR and current `headRefOid`; it must be `lgtm`.
   - If the PR head changed after the latest clean review, run `pr-self-review` and `pr-review`
     again before merging.
   - For a standalone merge outside `pr-workflow`, follow repository-required review instead of
     inventing a Codex review-marker requirement.
7. For a direct merge, determine the repository-preferred strategy. If none is stated,
   inspect the allowed strategies with
   `gh repo view --json mergeCommitAllowed,rebaseMergeAllowed,squashMergeAllowed` and prefer squash
   when it is allowed.
8. Refresh PR and queue state first. Return to step 3 for terminal state, changed head, conflict,
   or removal. Monitor an active request in step 9 without resubmitting. Only for an open,
   unscheduled PR, recheck steps 4–6 immediately before submission. Do not write on a changed
   base or closing scope, failed/cancelled required checks, missing approvals, or blocking feedback.

   - Queue required: check eligibility for entry, not the merge-group checks that run only after
     entry. Use GraphQL `enqueuePullRequest` with the PR node ID and the reviewed SHA as
     `expectedHeadOid`. This enqueues now or fails; it never silently enables auto-merge. Leave the
     strategy to the queue and do not pass `--delete-branch` when enqueueing.
   - Direct merge: require proven merge readiness. Use GraphQL `mergePullRequest` with the PR
     node ID, chosen `mergeMethod`, and reviewed SHA as `expectedHeadOid`. Do not let a CLI
     choose auto-merge if queue policy changes between the read and the write.

   On an error or uncertain response, re-read: monitor an accepted request, return to step 3
   for a changed head or confirmed conflict, or step 4 for pending checks. Do not retry an
   unchanged rejection.
   Do not bypass protections unless the user explicitly requests it and understands
   which protection will be bypassed.
9. Monitor until GitHub reports `state: MERGED`, then verify `mergedAt` and `mergeCommit`. Neither
   CLI success, green head checks, nor a queue entry proves completion. Use bounded event waits
   or paced reads. On attach/reconnect and after each event or interval, read PR and queue state
   first. Compare `closingIssuesReferences` by issue ID with the intended set, even on the same head.
   For an active request, take a `pr-check check` snapshot and inspect feedback and review
   (steps 5–6). Pending CI stays in this monitor; do not enter a checks-only watch. While the
   request is active, report scope drift or unmet gates with the scheduling state. Keep it
   read-only: do not publish fixes, dequeue, or disable auto-merge.
   An idle interval is not a deadline; keep waiting with progress updates while the request is active.
   If it disappears while still open, return to step 3 for the same removal check used on resume.
   After verified recovery, submit once via step 8 and continue monitoring. Report closure without
   merge, cancellation, or an overall wait limit as such. Credit delivery and clean up only if
   the merged head, base, and closing scope match the verified attempt. Otherwise report the
   actual merge and discrepancy; do not change issues to compensate.
10. After confirmed merge, use `sync-default-branch` only when the local default branch tracks
    the base repository and default ref that received the merge. Otherwise leave the checkout
    unchanged and report the skipped sync. Skip branch cleanup if it would delete newer work or
    disturb another checkout. Report the merge commit and target.

Do not merge when readiness cannot be proven from current GitHub state.

## Related Skills

- Use `pr-check` for read-only CI and merge-state inspection.
- Use `pr-address-review` for unresolved review feedback.
- Use `rebase-default-branch` for routine, intent-preserving conflict recovery.
- Use `sync-default-branch` after a completed merge.
