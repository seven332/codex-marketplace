---
name: rebase-default-branch
description: Rebase the current feature branch onto the latest repository default branch, resolve conflicts, and safely update its pushed branch with force-with-lease. Use when updating an active branch or resolving a PR merge conflict.
---

# Rebase Default Branch

## Workflow

1. Check the current branch and working tree with `git status --short --branch`. For a pushed
   branch, resolve one effective `PUSH_URL` (`git remote get-url --push --all <remote>`) and
   destination ref. Record the ref's live tip there; stop unless it is in local history.
   For a PR branch, apply the [PR lifecycle](../../references/pr-lifecycle.md); do not rewrite
   a scheduled head. For conflict recovery require the checked-out branch and push destination
   to match the PR's head repository/ref, with both tips at `headRefOid`.
2. Refuse to rebase when uncommitted changes are present. Ask how the user wants to handle them;
   do not stash or discard automatically.
3. Resolve `BASE_SOURCE`, the full `BASE_REF`, and its `BASE_OID` independently of the push destination:
   - For PR recovery, require `baseRefName` to be the base repository's default branch. Use a
     matching fetch remote or its verified clone URL, `refs/heads/<baseRefName>`, and `baseRefOid`.
   - For a standalone rebase, use the local default branch's configured upstream remote and exact
     `refs/heads/...` merge ref. Read its tip with `git ls-remote`, even when the local name differs.
4. Stop on the default branch. Fetch the selected ref from the verified source; proceed only
   when the fetched commit matches the recorded tip. On a mismatch, refresh the base evidence.
   ```bash
   git fetch --no-tags --no-recurse-submodules --refmap= "${BASE_SOURCE:?}" "${BASE_REF:?}" &&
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
8. If already pushed, update only that branch. For a PR branch, recheck its lifecycle and the
   original base and head identities immediately before publication. Push the validated OID with
   the original remote tip as the lease, without publishing tags or submodule commits:
   ```bash
   ref="refs/heads/${HEAD_REF:?}"
   git push --no-follow-tags --recurse-submodules=check --force-with-lease="$ref:${OLD_HEAD:?}" \
     "${PUSH_URL:?}" "${REBASED_HEAD:?}:$ref"
   ```
   This skill request, an authorized `pr-merge`, an active `pr-workflow`/`pr-workflow-loop`,
   or `pr-review-fix` recovering a confirmed default-target conflict covers the same-branch
   lease update. On rejection, inspect the remote change instead of
   refreshing the lease just to retry. Verify the published head equals the validated commit;
   a rewritten PR head needs fresh review and CI.

Do not use `git reset --hard`, `git push --force`, bypass conflicts, or discard changes without
explicit approval.
