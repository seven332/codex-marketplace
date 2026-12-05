---
name: rebase-default-branch
description: Rebase the current feature branch onto the latest repository default branch, resolve conflicts, and safely update its pushed branch with force-with-lease. Use when updating an active branch or resolving a PR merge conflict.
---

# Rebase Default Branch

## Workflow

1. Check the current branch and working tree with `git status --short --branch`. For a pushed
   branch, verify a single push destination/ref and record its live tip. Stop if that tip is
   not in local history. For PR recovery, require the intended PR branch checked out and both
   tips equal to its published `headRefOid`. Do not rewrite a queued head (return it to the caller
   to monitor), or one with auto-merge armed (report the blocker; do not disable it).
2. Refuse to rebase when uncommitted changes are present. Ask how the user wants to handle them;
   do not stash or discard automatically.
3. Detect the default branch:
   ```bash
   DEFAULT_BRANCH=$(gh repo view --json defaultBranchRef --jq '.defaultBranchRef.name')
   ```
   Stop if detection fails or returns an empty value. Do not guess a branch name.
4. Stop if the current branch is the default branch. Resolve the default branch's configured
   upstream and remote instead of assuming the remote is named `origin`:
   ```bash
   DEFAULT_UPSTREAM=$(git rev-parse --abbrev-ref "$DEFAULT_BRANCH@{upstream}" 2>/dev/null)
   DEFAULT_REMOTE=$(git config --get "branch.$DEFAULT_BRANCH.remote")
   ```
   Stop if either value is empty. For PR recovery, verify this upstream is the PR's actual base
   repository and default ref, not a same-named branch in a fork. Do not use a default-branch
   rebase to repair a non-default target. Fetch the verified remote with `git fetch "$DEFAULT_REMOTE"`.
5. Rebase only the checked-out branch with `git -c rebase.updateRefs=false rebase "$DEFAULT_UPSTREAM"`.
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
