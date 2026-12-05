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
   gh pr view <pr-number> --json id,number,url,state,mergedAt,mergeCommit,isDraft,reviewDecision,mergeable,mergeStateStatus,headRefOid,headRefName,baseRefName,autoMergeRequest,closingIssuesReferences,comments
   ```
   If already `MERGED`, go to step 9; stop if closed without merging. Record the authorized base
   and head. Check the base's queue policy (`isMergeQueueEnabled`) and this PR's membership
   (`mergeQueueEntry`) via GraphQL. On resumption, check for removal or cancellation; a changed
   base or materially changed PR intent needs a new decision.
   Stop for a draft, requested changes, or an unidentified head. Recheck unknown mergeability
   after CI; missing required approval still blocks submission.
   For an issue-backed workflow, verify closing references against the exact implementation issue
   selected by `issue-implement`. Stop and return to `pr-submit` if the PR would close its delivery
   parent, an unrelated sibling, or another unintended issue, or if an implementation issue that
   should close on merge is missing. Do not require a closing reference for standalone PRs or when
   the target branch and workflow intentionally use a non-closing issue link.
   For a confirmed conflict with the default target, use `rebase-default-branch`. Merge approval
   covers its intent-preserving, same-branch update. Restart these checks on the published head:
   the user's merge approval carries forward, not old reviews or CI. Do not rebase a non-default
   target or treat a conflict only with another queued PR as a default-branch conflict.
4. Run `pr-check check` for the same PR and head. Stop for failed/cancelled required checks or a
   waiting blocker. If CI is pending, use `pr-check watch` without another approval, then repeat
   this check on fresh head/results. Do not enable GitHub auto-merge unless the user explicitly asks.
5. Use `pr-address-review inspect` to inspect unresolved feedback. Stop while any
   actionable thread, unanswered blocking question, or requested change remains; return to the PR
   feedback loop instead of fixing it inside this terminal merge skill.
6. Inspect Code Review records required by the active `pr-workflow`:
   - Resolve the authenticated identity with `gh api user --jq '.login'`. The marker must match
     the exact grammar on the comment's first non-whitespace line. Require `viewerDidAuthor: true`
     and matching `author.login`, unless repository guidance names another exact trusted producer.
     Query missing provenance via GraphQL; text, write access, or author association is not proof.
   - Use only a Code Review marker for this PR whose recorded head SHA equals the current
     `headRefOid` and whose verdict is `lgtm`.
   - If the PR head changed after the latest clean review, run `pr-self-review` and `pr-review`
     again before merging.
   - For a standalone merge outside `pr-workflow`, follow repository-required review instead of
     inventing a Codex review-marker requirement.
7. For a direct merge, determine the repository-preferred strategy. If none is stated,
   inspect the allowed strategies with
   `gh repo view --json mergeCommitAllowed,rebaseMergeAllowed,squashMergeAllowed` and prefer squash
   when it is allowed.
8. Immediately before submitting, refresh the PR and queue state, `pr-check check`, and
   `pr-address-review inspect`. A terminal state, changed head, or confirmed conflict returns to
   step 3; pending PR-head CI returns to step 4. Stop for a changed base or closing scope,
   failed/cancelled required checks, missing approvals, or blocking feedback. Do not undo a
   newer manual removal or auto-merge cancellation.

   - Already queued or awaiting auto-merge: monitor in step 9 without resubmitting.
   - Queue required: check eligibility for entry, not the merge-group checks that run only after
     entry. Use GraphQL `enqueuePullRequest` with the PR node ID and the reviewed SHA as
     `expectedHeadOid`. This enqueues now or fails; it never silently enables auto-merge. Leave the
     strategy to the queue and do not pass `--delete-branch` when enqueueing.
   - Direct merge: require proven merge readiness and use the chosen strategy and reviewed head, e.g.
     `gh pr merge <pr-number> --squash --match-head-commit "${HEAD_OID:?}"`.

   On an error or uncertain response, re-read before retrying: monitor an accepted request,
   handle a confirmed conflict in step 3, or report an unexplained failure without resubmitting.
   Do not use `--admin` unless the user explicitly requests bypassing protections and understands
   which protection will be bypassed.
9. Monitor until GitHub reports `state: MERGED`, then verify `mergedAt` and `mergeCommit`. Neither
   CLI success, green head checks, nor a queue entry proves completion. Use bounded event waits
   or paced reads. Refresh PR and queue state on attach/reconnect, events, and interval expiry:
   a queue removal need not emit a PR event. An idle interval is not a deadline; keep waiting
   with progress updates while still queued or awaiting auto-merge.
   Recheck affected gates on change. If the PR is still open but no longer queued or awaiting
   auto-merge, inspect the latest removal reason and merge-group checks. If a confirmed
   default-branch conflict caused removal, recover in step 3, submit once via step 8 after
   fresh gates, and keep monitoring. Stop for manual or unexplained removal, genuine failure,
   required human action, closure without merge, cancellation, or an applicable overall wait
   limit; report the actual state.
10. Only after confirmed merge, use `sync-default-branch` for a default-branch target. For another
    target, do not switch branches implicitly. Defer branch cleanup until confirmed merge; skip it
    if it would delete newer work or disturb another checkout. Report the merge commit and target.

Do not merge when readiness cannot be proven from current GitHub state.

## Related Skills

- Use `pr-check` for read-only CI and merge-state inspection.
- Use `pr-address-review` for unresolved review feedback.
- Use `rebase-default-branch` for routine, intent-preserving conflict recovery.
- Use `sync-default-branch` after a completed merge.
