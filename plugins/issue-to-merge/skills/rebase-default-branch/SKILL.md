---
name: rebase-default-branch
description: Rebase the current feature branch onto the latest repository default branch, resolve conflicts, and safely update its pushed branch with force-with-lease. Use when updating an active branch or resolving a PR merge conflict.
---

# Rebase Default Branch

## Workflow

1. Check the current branch and working tree with `git status --short --branch`. For a pushed
   branch, verify a single push destination/ref and record its live tip. Stop if that tip is
   not in local history. For PR recovery, require the intended PR branch checked out and both
   tips equal to its published `headRefOid`. Use `pr-merge`'s scheduling check: return a queued head
   to the caller to monitor; if auto-merge covers the PR, report the blocker instead of rewriting it.
2. Refuse to rebase when uncommitted changes are present. Ask how the user wants to handle them;
   do not stash or discard automatically.
3. Resolve the fetch source independently of the head's push destination:
   - For PR recovery, use the PR's base repository and require `baseRefName` to equal that
     repository's default branch. Use a matching fetch remote or its verified clone URL and
     record `baseRefOid` as `BASE_OID`. A local default branch tracking a fork is not the PR base.
   - For a standalone rebase, resolve the repository's default branch and its configured upstream;
     record the live tip of that exact remote ref with `git ls-remote`. Do not guess missing values.
4. Stop on the default branch. Fetch the exact default ref from the verified source; proceed only
   when the fetched commit matches the recorded tip. On a mismatch, refresh the base evidence.
   ```bash
   git fetch --no-tags --no-recurse-submodules --refmap= "${BASE_SOURCE:?}" "refs/heads/${DEFAULT_BRANCH:?}" &&
     test "$(git rev-parse --verify 'FETCH_HEAD^{commit}')" = "${BASE_OID:?}"
   ```
5. Rebase only the checked-out feature branch with `git -c rebase.updateRefs=false rebase "${BASE_OID:?}"`.
6. For each conflict:
   - understand the intended behavior on both sides;
   - follow the
     [filesystem-tool rules](../../references/repository-work-files.md#filesystem-tools) for direct
     conflict file edits;
   - stop for direction if the intended behavior is unclear; otherwise preserve both sides' intent;
   - stage only resolved files with `git add`; and
   - continue with `git rebase --continue` until complete.
7. Compare the feature diff before and after rebase relative to each base, and run relevant
   validation. Stop before publishing a material behavior, design, or scope change, regardless
   of diff size or which skill called this one.
8. If already pushed, update only that branch. Before a PR recovery push, recheck that the PR is
   open with the same base and head repository/ref, no active queue/auto-merge request, and no
   newer manual removal or cancellation. Push the validated OID with the original remote tip
   as the lease, without publishing tags or submodule commits:
   ```bash
   ref="refs/heads/${HEAD_REF:?}"
   git push --no-follow-tags --recurse-submodules=check --force-with-lease="$ref:${OLD_HEAD:?}" \
     "${HEAD_REMOTE:?}" "${REBASED_HEAD:?}:$ref"
   ```
   This skill request, an authorized `pr-merge`, or an active `pr-workflow`/`pr-workflow-loop`
   covers the same-branch lease update. On rejection, inspect the remote change instead of
   refreshing the lease just to retry. Verify the published head equals the validated commit;
   a rewritten PR head needs fresh review and CI.

Do not use `git reset --hard`, `git push --force`, bypass conflicts, or discard changes without
explicit approval.
