---
name: rebase-default-branch
description: Rebase the current feature branch onto the latest repository default branch, resolve conflicts, and safely update its pushed branch with force-with-lease. Use when updating an active branch or resolving a PR merge conflict.
---

# Rebase Default Branch

## Workflow

1. Check the current branch and working tree with `git status --short --branch`. For a pushed
   branch, record its verified push remote/ref and actual tip before rebasing. Stop if that tip is
   not in the local history. For PR recovery, require local HEAD and that tip to equal the PR's
   `headRefOid` in the correct head repository/ref. Do not include local-only commits in recovery.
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
5. Rebase with `git rebase "$DEFAULT_UPSTREAM"`.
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
8. If already pushed, update only that branch. For PR recovery, recheck that the PR is open and
   its base and head repository/ref are unchanged. Push the validated commit with a lease pinned
   to the original published OID, not a tracking ref that a background fetch can advance:
   ```bash
   ref="refs/heads/${HEAD_REF:?}"
   git push --force-with-lease="$ref:${OLD_HEAD:?}" "${HEAD_REMOTE:?}" "${REBASED_HEAD:?}:$ref"
   ```
   This skill request, an authorized `pr-merge`, or an active `pr-workflow`/`pr-workflow-loop`
   covers the same-branch lease update. On rejection, inspect the remote change instead of
   refreshing the lease just to retry. Verify the published head equals the validated commit;
   a rewritten PR head needs fresh review and CI.

Do not use `git reset --hard`, `git push --force`, bypass conflicts, or discard changes without
explicit approval.
