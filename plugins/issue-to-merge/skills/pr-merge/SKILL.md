---
name: pr-merge
description: Merge an explicitly approved pull request and monitor until GitHub confirms delivery. Recover routine default-branch conflicts without bypassing review, CI, or branch protection.
---

# PR Merge

Require explicit approval for this PR or iteration of a merge-authorized loop. Readiness is not
approval. Bind the attempt to the PR, authorized base, intended closing issue IDs, and reviewed
head. A routine, intent-preserving rebase retains merge approval, not evidence for the old head.

## Observe And Decide

Start and resume with the [PR lifecycle](../../references/pr-lifecycle.md). Make **one decision**
from fresh evidence, then observe again. Honor no-wait requests, cancellation and overall limits.
Follow [paced waits](../../references/github-reads.md#waiting). Read on attach and reconnect.
Use lightweight wake-ups between full observations, never to authorize action or delivery.
Give progress updates; an unchanged interval is not a blocker.

- **Merged or closed:** go directly to [Delivery](#delivery). Never submit again.
- **Queued, with or without auto-merge:** monitor read-only even on drift or failure. Take a full
  [pr-check snapshot](../pr-check/SKILL.md) and inspect existing review evidence.
  Report unmet gates or scope drift alongside the scheduling state; do not publish a review,
  repair, or run a checks-only watch. Keep waiting while queued. Diagnose removal before acting.
- **Open and not queued:** evaluate the gates below together, even with auto-merge active.
  Surface known blockers before waiting for pending CI. If only CI or a transient mergeability
  calculation is pending, wait here. Refresh the whole PR before deciding. Never disarm auto-merge to repair.

## Open And Not Queued

These are gates on submission, not sequential waits. Inspect all relevant evidence before choosing
repair, recovery, waiting, or submission. Return the reason and head when the caller must act.

1. Verify the target and effective closing scope. An issue-backed delivery must link the exact
   implementation issue when it should close; standalone and intentionally non-closing PRs need
   no such link. Paginate closing links and relevant commits as needed. On the default branch
   include closing keywords in messages the chosen strategy will land (for squash, the final
   message). Inspect `mergeMethod`, `commitHeadline` and `commitBody` on this PR's own
   auto-merge request. Never infer its closing scope from another stack member's message.
   Use queue policy for queue-controlled values and verify what actually landed at delivery.
   Recheck even on the same head. Return incorrect PR links to
   `pr-submit`; unreconciled scope blocks merge or enqueue.
2. Use one full [pr-check snapshot](../pr-check/SKILL.md) for CI, approvals, actionable feedback
   and mergeability. Incomplete evidence blocks admission. In `pr-workflow`, keep the
   [review loop's CI scope](../pr-review-fix/SKILL.md#wait-or-hand-off) through admission,
   including pending optional PR checks. Standalone merge waits only for required pre-merge
   checks. In either case, a confirmed PR defect blocks admission even if an optional check
   exposed it. Return findings to the workflow; standalone merge reports them without fixing.
   Drafts, requested changes, missing required approvals and unverified gates do not pass.
3. In `pr-workflow`, match both [pr-review-fix](../pr-review-fix/SKILL.md) rounds and the final
   `lgtm` result to this PR, target, head and submitted diff. Return missing or stale evidence
   to the workflow **before waiting for CI**, including after a rebase. Standalone merge uses
   repository-required review; it neither requires nor publishes a Codex verdict.
4. For a confirmed conflict with the **default target**, use `rebase-default-branch` on a clean
   matching checkout. Never rebase a non-default target or a queue-neighbour conflict onto the
   default branch. Stop before publishing a material or ambiguous resolution; otherwise validate,
   publish with the original lease, and start again on the new head. Do not repeat a recovery
   that made no progress.
5. Once all other gates pass, **in `pr-workflow` only**,
   [publish or reuse the confirmed result](../pr-review/SKILL.md#publish-a-completed-review)
   without another review. Require the latest trusted verdict for this change to be `lgtm`.
6. Refresh lifecycle, identity, scope and gates immediately before admission. If anything
   changed, observe again. **While auto-merge is active**, monitor it without submitting.
   Otherwise, only if the lifecycle permits a new attempt, submit once with the PR node ID
   and the reviewed SHA as `expectedHeadOid`:
   - **Queue required:** use `enqueuePullRequest` if eligible for entry; merge-group-only checks
     run after entry. Leave the strategy and branch alone.
   - **Direct:** use `mergePullRequest` with the allowed repository-preferred `mergeMethod`
     (prefer squash if no preference is stated and it is allowed).

   Do not implicitly enable auto-merge or bypass protections. A rejection or lost response goes
   back to observation, not straight to another write. Do not retry an unchanged rejection.

## Delivery

Return the actual state, head and target. Only `MERGED` with `mergedAt`, `mergeCommit`, and
evidence that the merged head, base, and **actual** closing scope match the verified attempt is
**delivered**. Use the messages that landed, not just the PR body. If the attempt cannot be
verified on resume, or the result differs, report the merge and discrepancy without credit,
cleanup, or compensating issue edits. Closure without merge is never delivery.

Only after verified delivery, use `sync-default-branch` if the local default tracks the base
repository and default ref that received the merge; otherwise report the skipped sync. Skip branch
cleanup if it risks newer work or another checkout. Report the merge commit.
