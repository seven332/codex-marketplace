---
name: issue-create
description: Create and assign to the current GitHub user clear standalone or parent-linked issues from conversation context, bug reports, feature requests, or an approved multi-PR delivery slice.
---

# Issue Create

Use this skill when the user asks to create a GitHub issue from a conversation, bug report, feature
request, investigation, or task.

## Operations

- `create`: synthesize an issue from current conversation context.
- `bug`: create a reproducible bug report.
- `feature`: create a feature request with acceptance criteria.

## Workflow

1. Analyze the conversation and repository context:
   - What problem, task, or opportunity is being tracked?
   - What decisions, constraints, files, and examples matter?
   - What remains unknown?
   - Is this a standalone issue or a delivery slice with a parent and prerequisite issues?
2. Ask concise clarifying questions when required details are missing. Do not invent reproduction
   steps, priority, user impact, or acceptance criteria.
3. Draft an issue title using a Conventional Commit-style prefix when appropriate:
   - `feat:`, `bug:`, `docs:`, `refactor:`, `test:`, `chore:`, `perf:`
   - Use lowercase description and no trailing period.
4. Resolve `ISSUE_REPO` (`[HOST/]OWNER/REPO`) and its `ISSUE_HOST` from the request or caller.
   Use the PR's base repository for follow-ups, not the checkout's fork. Scope label and
   duplicate searches to the same repository. Use the caller's verified viewer for this
   host and session or resolve it below. Stop if the destination or user is unclear.
   ```bash
   CURRENT_USER=$(gh api user --hostname "$ISSUE_HOST" --jq '.login')
   ```
   Assign every newly created issue to this user. Do not treat authorship as a substitute for
   assignment.
   Read and follow the [current issue-state contract](../../references/current-issue-state.md).
   Existing issues are read-only when closed. Record completed prerequisites as satisfied links
   in the body rather than adding new blocking relationships.
5. Read and follow the
   [repository work-file contract](../../references/repository-work-files.md). Create a unique issue
   body file under `<codex-work>/tmp/issue-to-merge/issue-create/` according to that contract's
   filesystem-tool rules, and use its resolved path as `ISSUE_BODY_FILE`. Draft the body there.
   Adapt structure to the issue, but prefer:
   - Background
   - Problem or requirement
   - Acceptance criteria or reproduction steps
   - Relevant files, links, logs, screenshots, or decisions
   - Parent objective, slice boundary, dependencies, and intentionally deferred sibling work when
     this is part of a multi-PR delivery
   - Open questions
6. Choose labels if they exist in the repository, such as `bug`, `enhancement`, `documentation`,
   `tech-debt`, or `question`. Omit labels when no suitable label exists.
7. Create the issue with the form that matches its verified relationships. Pass parent and
   dependency context supplied by `issue-select`; do not infer relationships from similar titles:
   Immediately before creating a linked issue, re-fetch the parent and native prerequisites,
   require `OPEN`, and verify they still support this exact slice and dependency direction.
   ```bash
   gh issue create -R "$ISSUE_REPO" --title "<title>" --body-file "$ISSUE_BODY_FILE" --assignee "$CURRENT_USER"
   ```
   Append `--label "<label-1>,<label-2>"` for selected labels. For a delivery slice, include
   `--parent <parent-issue>` and, only for open prerequisites, `--blocked-by <numbers>`.
8. Verify the returned URL belongs to `ISSUE_REPO` and use it for all further operations.
   If the response is lost, reconcile against that repository before retrying. Stop if
   creation is uncertain. Check assignment and any intended relationships:
   ```bash
   gh issue view <issue-url> --json number,url,state,assignees,parent,blockedBy
   ```
   Repair a missing current-user assignment or authorized relationship only after rechecking the
   affected issues are open. If one closed during creation, stop further writes and report the
   incomplete relationship instead of reopening it. Verify repairs before handing the issue to
   planning. Return the issue number, URL, state, assignee, parent, and dependencies.
9. Remove the issue body file after successful creation, or after a failed attempt is no longer
   being retried. Do not leave issue content in transient files unnecessarily.

## Bug Reports

Include observed behavior, expected behavior, reproduction steps, environment details, error
messages, and impact. If reproduction is uncertain, make that explicit.

## Feature Requests

Describe user value and behavior, not implementation. Acceptance criteria should be testable.
