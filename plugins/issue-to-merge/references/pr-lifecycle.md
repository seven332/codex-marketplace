# PR Lifecycle

Follow [GitHub reads](github-reads.md). Resolve the PR once. Use its verified URL or node ID
for every read, write and handoff; a bare number or branch can select a different PR in a fork.
Set `PR_HOST` from that URL, not the checkout or environment. Use
`gh api graphql --hostname "$PR_HOST"` for the PR node (get a missing ID via
`gh pr view <pr-url> --json id`). Pin every raw API call, including viewer, comment
provenance, feedback and writes, to that host. Stop on an unverified host or missing
credentials; never fall back to another account or host. Include other needed fields here:

```graphql
query($id: ID!) {
  node(id: $id) {
    ... on PullRequest {
      url state title baseRefName baseRefOid headRefName headRefOid headRepository { nameWithOwner }
      isMergeQueueEnabled
      mergeQueueEntry { id }
      autoMergeRequest(includeStack: true) { enabledAt pullRequest { id } }
    }
  }
}
```

Omit `includeStack` on hosts without stack support. Verify both repositories, refs and tips.
Queue **policy** (`isMergeQueueEnabled`) is not membership. Apply the first matching row;
failed, partial or ambiguous evidence is unknown, not an empty entry or permission to write.

| Observation | What the caller can do |
| --- | --- |
| `MERGED` | Stop waiting. Verify delivery before crediting work or cleaning up. |
| Closed without merge | Report closure. No repair, submission, or delivery. |
| Open with a `mergeQueueEntry`, even with auto-merge | Observe only. An authorized merge keeps monitoring; other callers report the queue entry. No updates, cancellation or resubmission. |
| Open, no entry, covered by `autoMergeRequest` | Writable for authorized PR updates. Leave auto-merge alone. Never merge or enqueue again while it is active. |
| Open, neither entry nor auto-merge | Writable for authorized PR updates. Only an approved `pr-merge` may submit a merge after its gates pass. |

Writable means the caller may rebase, push, edit or review **within its own authority and
gates**. Auto-merge grants no authority and may complete independently. This read-only
classification does not start a merge wait.

A covering stack request can belong to a different PR. Track its `pullRequest.id` alongside
`enabledAt`; it still prevents a second submission but grants no authority over other PRs.

Observe again on resume, after waits or writes, and immediately before each write. Re-evaluate
on drift, including title changes at the same SHA. Verify the published head; a new head
invalidates CI and review. A changed target or materially changed intent needs new direction.

If a request or entry disappears while open, report it; never silently restore it. For a prior
attempt, inspect the timeline, removal reason and merge-group result before recovery. Stop
on manual cancellation or unknown history. Retry only after verifying the cause is resolved
and all admission gates pass. For a group-only check, verify the corrected input before
re-entry and monitor the new group result afterward.
Do not infer completion from an event, a command's exit, an empty queue entry, or green head CI.
