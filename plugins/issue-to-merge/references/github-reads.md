# GitHub Reads

Share one observation across skills making the same decision. Command examples show
how to get missing evidence, not extra calls to repeat at each handoff.

- Resolve the viewer once per host and authentication context in this run. Reuse verified
  repository and issue/PR IDs, never bare numbers. Start over on account or scope changes.
- Fetch related fields together, including comment provenance when needed. Page only
  incomplete connections, each with its own cursor. Missing fields, partial errors and
  inconsistent pages are unknown, not empty. Avoid large nested queries.
- Reuse complete immutable data by exact Git object IDs. Refresh mutable evidence after
  waits, writes, intervening work or resume. Keep all required live checks immediately
  before a write and verify its result. Never authorize from a cache, SHA or timestamp.

## Waiting

Only the caller authorized to wait monitors. Prefer events if available, with a bounded
timeout for missed changes. Otherwise poll after 30, 60, then 120 seconds while unchanged.
Reset on progress. A progress message does not require an API call.

For PR waits, use a small lifecycle and CI read to wake the caller. On change, failure,
uncertainty, reconnect or within 120 seconds of the last full observation, refresh the
caller's full scope, including feedback even at the same SHA. Reuse valid wake-up fields.
Never grant clearance from a wake-up. Honor cancellation, no-wait and overall limits.

## Rate Limits

On a rate limit (including a GraphQL error with HTTP 200), suspend affected calls across
skills. Respect `Retry-After` and, for exhausted quota, `X-RateLimit-Reset` (Unix seconds).
Do not probe during the delay. For a secondary limit without a deadline, wait at least
a minute and double on recurrence. These delays override polling and event wake-ups.
If waiting is not authorized, exceeds the budget or throttling persists after two retries,
report the blocker and retry time. Resume with fresh evidence; never replay an uncertain
write without checking what happened.
