# PR Lifecycle

Use these rows in order on each fresh observation of the **same PR**. They describe GitHub
state, not permission to merge. A failed or incomplete read is unknown, not an empty result.

| Observation | What the caller can do |
| --- | --- |
| `MERGED` | Stop waiting. Verify delivery before crediting work or cleaning up. |
| Closed without merge | Report closure. No repair, submission, or delivery. |
| Open and queued or covered by auto-merge | Observe only. An authorized merge keeps monitoring; other callers report the active request. Do not push, submit again, cancel, or run a repair. |
| Open, unscheduled, with a previous attempt | Inspect the timeline, removal reason, and merge-group result for that attempt. Manual cancellation, unexplained removal, or an unresolved group failure blocks retry. A verified recoverable cause returns to the open path. |
| Open and confirmed unscheduled | Review, repair, or submit only within the caller's authority and after its own gates pass. |

Resolve the PR once. Pass its verified URL or node ID to every later read, write, and handoff;
a bare number or branch can select a different PR in a fork.
Read the base and head repositories, refs and head SHA, not just the branch name. Read queue
policy (`isMergeQueueEnabled`), entry (`mergeQueueEntry`), and any covering auto-merge request
(`autoMergeRequest(includeStack: true)` on stack-capable hosts; otherwise `autoMergeRequest`).
If scheduling or the previous attempt cannot be established, report that before any write.
This read-only classification does not require merge approval or start a merge wait.

On resume, after a wait or write, and immediately before publishing, observe again. A new head
invalidates old CI and review; a changed target or materially changed intent needs new direction.
Do not infer completion from an event, a command's exit, an empty queue entry, or green head CI.
