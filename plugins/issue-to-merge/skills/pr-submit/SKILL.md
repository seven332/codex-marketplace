---
name: pr-submit
description: Commit and push intended local changes, then create or update the GitHub pull request for the current branch. Use when submitting implementation work, opening a PR, or refreshing an existing PR after fixes.
---

# PR Submit

Own the boundary between verified local changes and the submitted pull request. Do not review or
merge the PR in this skill.
Follow the [current-workspace contract](../../references/current-workspace.md): use the provided
directory, not another worktree. Earlier-work preparation is separate from submitting this PR;
never mix unrelated earlier commits or stashed changes into an independent requirement's branch.

## Workflow

1. Inspect repository state:
   ```bash
   git status --short --branch
   git branch --show-current
   git diff
   git diff --cached
   ```
   Stop if unrelated uncommitted changes are present or the intended files are unclear.
2. Identify the intended PR base repository (`BASE_REPO`) and detect its default branch:
   ```bash
   DEFAULT_BRANCH=$(gh repo view "$BASE_REPO" --json defaultBranchRef --jq '.defaultBranchRef.name')
   ```
   Stop if detection fails or returns an empty value. Choose the intended target branch from an
   explicit request, existing PR, or repository workflow; otherwise use the default branch. Do not
   guess or silently retarget an existing PR.
3. Use the supplied PR URL when available; otherwise find the PR in the intended base repository
   by its head repository and branch. Verify the target base and retain the URL. An ambiguous
   match or a failed lookup is not permission to create a PR.
   - If on the intended target branch with local changes, create a feature branch named
     `<type>/<short-description>` before committing.
   - If the branch has an open PR, update it only on the writable path of the
     [PR lifecycle](../../references/pr-lifecycle.md), including when auto-merge alone is active.
     Recheck before and after each push or metadata edit. Stop on queue entry, closure or
     unverified state, even between writes.
   - If the branch belongs to a closed or merged PR, stop and ask whether to reopen it or create a
     new branch. Do not silently reuse completed PR state.
   - Check the proposed or existing title against the target repository's guidance and
     applicable checks, including any title-derived merge headline. Use a concise Conventional
     Commit title for a new PR without a convention. Fix verified format errors within
     the caller's scope; otherwise report them. Do not assume a casing rule.
   - For a metadata-only update, run required preflight checks against the current head and
     proposed metadata, then go to step 7 without committing or pushing. Validate a title
     correction against the failing rule; do not wait for the old title to pass CI.
4. Confirm that the validation required by repository guidance passed for the exact current
   working tree. Reuse fresh results from `issue-implement`, `pr-review-fix`, or another immediately
   preceding step; run commands that are missing or stale. If no command is documented, inspect
   package scripts, language tooling, CI, and nearby tests to choose the narrowest credible checks.
5. Stage only intended files and inspect the staged diff. Commit staged changes with a Conventional
   Commit message when a commit is needed:
   ```text
   <type>[optional scope]: <description>
   ```
   Do not amend existing commits. If there are no new changes, continue only when the branch has
   commits that still need to be pushed or submitted.
6. For an existing PR, verify the push destination matches its head repository and ref at
   `headRefOid`. Check that every commit in `headRefOid..HEAD` is authorized for this PR.
   Stop on drift or unclear scope. Push only the intended branch, setting its upstream
   on first push. Do not force-push here; use
   `rebase-default-branch` for a required rebase and lease-protected update.
7. Create or update the PR:
   - When either operation needs a PR body, read and follow the
     [repository work-file contract](../../references/repository-work-files.md), create a unique body
     file under `<codex-work>/tmp/issue-to-merge/pr-submit/` according to that contract's
     filesystem-tool rules, and use its resolved path as `PR_BODY_FILE`. Include the behavior
     changed, explicit exclusions, and the validation commands actually run. For issue-backed work,
     link the exact implementation issue supplied by `issue-implement`. Use
     `Closes #<implementation-issue>` only when this PR completes that issue and GitHub will apply
     the closing keyword for the target branch, normally the repository default branch. Use a
     non-closing `Relates to #<implementation-issue>` link for release, backport, or other target
     branches where closing semantics do not apply. When the implementation issue has a delivery
     parent, link the parent as context without a closing keyword. Never close an umbrella parent
     from one child PR.
   - Preserve an existing title unless an authorized correction is needed. Immediately before
     editing, recheck the base, head and original title; reassess on drift. Use the verified
     host and PR node ID, changing only the title:
     ```bash
     gh api graphql --hostname "$PR_HOST" -f id="$PR_ID" -f title="$PR_TITLE" -f query='
       mutation($id: ID!, $title: String!) {
         updatePullRequest(input: {pullRequestId: $id, title: $title}) {
           pullRequest { id title headRefOid }
         }
       }'
     ```
     Preserve meaning, body and closing scope. Re-read on an uncertain result before retrying.
   - Update an existing body only when authorized and its summary, scope, issue link or
     validation record is materially stale. Use `gh pr edit <pr-url> --body-file "$PR_BODY_FILE"`.
   - For a new PR, use the verified host to
     [create the PR](https://docs.github.com/en/rest/pulls/pulls#create-a-pull-request)
     with `POST /repos/<base-owner>/<base-repo>/pulls`: send the target branch as `base`, the
     chosen `title`, and the contents of `PR_BODY_FILE` as `body`. Use the pushed branch as
     `head` for the same repository. For a fork, send `head=owner:branch` and its repository
     name as `head_repo`. Retain the returned `html_url`.
   If a create response is lost, repeat the lookup in step 3 before retrying.
   If `PR_BODY_FILE` was created, remove it after a successful create or update, or when a failed
   attempt is no longer being retried.
8. At the returned URL, verify the title, base and head repositories and branches, and that the head
   SHA matches the submitted commit (the original PR head for a metadata-only update):
   ```bash
   gh pr view <pr-url> --json number,url,title,baseRefName,headRepositoryOwner,headRepository,headRefName,headRefOid,closingIssuesReferences
   ```
   Return the PR number, URL, current `headRefOid`, linked implementation issue, and delivery parent
   when present. State whether the operation created a PR, updated one with a new commit, or only
   refreshed metadata. Before handoff, verify that an issue-backed PR does not accidentally close
   its parent or an unrelated sibling, and that the expected implementation issue appears when
   closing semantics should apply.

## Related Skills

- Use `issue-implement` to produce and validate the local changes before submission.
- Return the verified PR and head to the caller. Submission alone does not start `pr-review-fix`.
- After explicit merge approval, `pr-merge` owns the final gates and monitoring.
