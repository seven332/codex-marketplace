# Challenge an Issue

Use the requested checkpoint in [issue-plan](../skills/issue-plan/SKILL.md). For a standalone
challenge, default to the plan if one is proposed, otherwise framing. A checkpoint returns
its decision to the caller; it never starts another workflow.

## Test the direction

Verify claims against repository guidance, code, tests, history and related work. Treat both
the current scope and solution as hypotheses. Prefer the simplest design that meets the
requirements, not the smallest patch.

- **Framing** (before research): Is the problem real and necessary to solve now? Identify
  affected users, evidence, root cause, cost of doing nothing and hidden assumptions. Correct
  the problem, constraints, scope and testable acceptance criteria. Flag likely multi-PR work
  without prematurely designing slices.
- **Plan** (after publication): Compare the strongest version of the proposed solution with
  the status quo and credible alternatives. What could we remove or reuse? Which current
  requirement or credible risk justifies the added complexity? Weigh impact as well as
  likelihood. Check failure cases, data integrity, security, compatibility, migration and
  rollback, timing, performance, operability, testability and maintenance where relevant.
  Challenge scope in both directions. If multiple PRs are needed,
  require parent acceptance criteria, independently deliverable slices, dependency order and
  integration or rollout gates. Do not weaken the design to fit one PR.

Use the retained Research, Options and Plan, not a historical proposal or local draft.
Only complete current phases with valid framing can receive a binding plan decision. For
an unpublished proposal, give an advisory assessment and identify missing work; never
record a pass, silently switch checkpoints or launch planning on a challenge-only request.

## Decide and verify

Choose one result with evidence, alternatives, material risks, rationale and next step:

- `proceed`: framing is ready or the published plan is the best supported direction.
- `revise`: correct framing or replace the proposed solution. A material change to requirements,
  direction or slice boundaries cannot pass its own plan review.
- `defer` / `recommend-close`: insufficient value or timing, or the problem no longer warrants work.
- `pending`: a material choice requires human input. Ask the specific question.

For analysis only, return the proposed changes without writes. For authorized maintenance,
follow [current issue state](current-issue-state.md) and the [work-file contract](repository-work-files.md).
Use unique payloads under `<codex-work>/tmp/issue-to-merge/issue-plan/` and clean them up after
success or abandonment.

1. Before changing inputs, invalidate affected downstream phases, reviews, approval and completion.
   Preserve confirmed requirements, human concerns, current progress and unaffected outputs.
   Keep the problem in the body and solution details in the phases. Change the title only if
   misleading. Recheck the open issue and analyzed snapshot before each write; reassess on drift.
2. Verify the saved body. Record framing in Research state (use its pending placeholder if
   absent), or the plan decision in Plan state. Bind to the actual reviewed fingerprint.
   A completed framing revision must cover the saved plan-ready inputs. A plan revision leaves
   replacement tasks pending, not approved. Never transfer a decision to unreviewed content.
3. Verify the saved result. Skip identical writes. Clean up only verified superseded agent
   copies. Return the issue URL, checkpoint, outcome, changes, blockers, delivery scope and
   next step. A challenge does not authorize implementation, splitting or closing the issue.
