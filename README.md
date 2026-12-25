# Codex Marketplace

Repo-local marketplace scaffold for Codex plugins.

## Layout

```text
.
├── .agents/plugins/marketplace.json
├── plugins/
│   ├── code-quality/
│   │   ├── .codex-plugin/plugin.json
│   │   ├── references/repository-work-files.md
│   │   └── skills/code-quality/SKILL.md
│   ├── issue-to-merge/
│   │   ├── .codex-plugin/plugin.json
│   │   ├── references/
│   │   │   ├── current-issue-state.md
│   │   │   ├── current-workspace.md
│   │   │   ├── github-reads.md
│   │   │   ├── issue-checkpoints.md
│   │   │   ├── pr-feedback.md
│   │   │   ├── pr-lifecycle.md
│   │   │   └── repository-work-files.md
│   │   └── skills/
│   └── research-to-plan/
│       ├── .codex-plugin/plugin.json
│       ├── references/repository-work-files.md
│       └── skills/
├── schemas/
│   ├── marketplace.schema.json
│   └── plugin.schema.json
└── scripts/
    ├── pr-check-cli.test.mjs
    ├── validate-marketplace.mjs
    └── validate-marketplace.test.mjs
```

Each `repository-work-files.md` is an internal contract shared by skills in that independently
installable plugin. It is packaged with the plugin and loaded only when a referencing skill needs
to create or read workflow-owned files.
Issue to Merge also packages `current-issue-state.md` for three editable phase comments, review state,
open-issue write checks, and proof-based reopening of the agent's own latest close.
Its `current-workspace.md` contract allows a needed first clone, then reuses the target checkout
with context-supported commit/push/stash preparation instead of extra worktrees or duplicate clones.

## Use Locally

From this repository root:

```bash
codex plugin marketplace add .
codex plugin marketplace list
```

Then restart Codex, open the plugin directory, select `Codex Marketplace`, and install
`Code Quality`, `Issue to Merge`, or `Research to Plan`.

For development, edit files under `plugins/<plugin-name>/`, then reinstall the plugin or refresh
the marketplace from Codex.

Skills that generate research, review reports, drafts, or command payloads keep them under the
active repository's ignored `codex-work/` directory. They do not write new artifacts to the
operating system's temporary directory. Resumable artifacts stay in `research/` or `reviews/`;
reviewable drafts stay in `drafts/`; close and stash recovery receipts stay in `state/`; short-lived
GitHub command payloads use `tmp/` and are removed after use.

## Add A Plugin

1. Create `plugins/<plugin-name>/.codex-plugin/plugin.json`.
2. Put skills under `plugins/<plugin-name>/skills/`.
3. Add a matching entry to `.agents/plugins/marketplace.json`.
4. Run the full validation suite:

```bash
npm test
```

The suite also runs the CI and PR lifecycle queries and verifies issue command destinations from a fork
with a real `gh` against a local test server. These tests require `gh` on Linux/macOS CI;
they skip locally if `gh` is unavailable. They do not contact GitHub or exercise a live merge queue.

For a quick schema and repository-structure check without regression tests, run:

```bash
npm run validate
```

Marketplace entries and plugin manifests are checked against project-owned JSON Schemas in `schemas/`.
These schemas are not official Codex schemas; they are derived from the current `openai/codex`
marketplace and plugin manifest parsers and kept in this repository for CI. The validator adds
repository-local safety checks for local plugin sources, including path containment, symlink escape
protection, manifest name matching, and skill file checks. Local marketplace entries should keep
plugin paths relative to the repository root and stay inside this repository. Pull requests run the
same validation in GitHub Actions.

The local validator requires `.codex-plugin/plugin.json` to resolve inside its plugin.
Use valid YAML for `SKILL.md` frontmatter and optional `agents/openai.yaml` metadata.
Close frontmatter with an unindented `---`; indented lines belong to the YAML content.
The validator also accepts plain one-line descriptions such as `description: Deploy to: AWS`;
prefer quoting the description for portability. If present, `interface.default_prompt` must
mention the exact skill as `$skill-name` or `$plugin-name:skill-name`.

## Plugins

- `code-quality` - General-purpose review and cleanup workflows that start from each repository's
  own quality and testing documentation.
- `research-to-plan` - Structured research, option exploration, and planning phases for complex software
  tasks before implementation.
- `issue-to-merge` - GitHub issue and pull request workflows.
  [issue-select](plugins/issue-to-merge/skills/issue-select/SKILL.md) lists and prioritizes
  personal issues, selects work, or splits a reviewed parent when authorized.
  [issue-plan](plugins/issue-to-merge/skills/issue-plan/SKILL.md) can challenge just the problem
  or proposed solution. Full planning includes both checks and maintains three Research, Options, and Plan
  comments on each open issue. Replanning edits those same comments instead of combining them or
  appending another set; workflow state stays inside the relevant phase. The body holds current
  requirements and delivery progress. Verified superseded agent copies are removed after
  consolidation, while the current three phases and human discussion are preserved. Closed issues
  remain read-only unless the workflow can prove it is undoing the agent's own latest close.
  Locate or obtain the target checkout before Git checks and artifacts. A needed first clone is
  normal preparation, not an extra checkout. Reuse existing checkouts and preserve earlier work
  through context-supported commit, push, or recoverable stash without adding worktrees. Actual
  permissions still apply; standalone sync requires an existing checkout, and read-only review
  does not gain publication authority.
  [GitHub reads](plugins/issue-to-merge/references/github-reads.md) are shared within a
  decision. CI reads required and optional results together, once per page. Reviews can
  reopen a verified diff locally. Monitors back off while idle and respect rate limits;
  mutable gates are checked again before writing.
  PR operations share a [lifecycle](plugins/issue-to-merge/references/pr-lifecycle.md):
  queued PRs are read-only. Auto-merge alone allows otherwise authorized updates, including
  a requested rebase while CI is pending or failing, but never a duplicate merge or enqueue.
  [pr-explain](plugins/issue-to-merge/skills/pr-explain/SKILL.md) explains what a PR changes
  and why, including data, performance and risks. Run it on its own or get the explanation
  automatically in the final `pr-workflow` response.
  [pr-rethink](plugins/issue-to-merge/skills/pr-rethink/SKILL.md) looks at why fixes
  keep coming and whether the current design is worth keeping. It recommends a next
  step in chat without changing the PR or starting another review.
  [pr-check](plugins/issue-to-merge/skills/pr-check/SKILL.md) reports CI, feedback and
  merge blockers without writing. It watches CI only on request.
  [pr-review](plugins/issue-to-merge/skills/pr-review/SKILL.md) reviews once without editing
  the branch. [pr-review-fix](plugins/issue-to-merge/skills/pr-review-fix/SKILL.md) can
  address just the requested comment or CI failure without starting a full review.
  The full loop reviews while CI runs, fixes the PR, addresses human and bot feedback, and tracks
  independent issues. It requires two consecutive clean rounds and publishes only the final verdict.
  `pr-workflow` uses this same loop after submission. Only an authorized `pr-merge` monitors
  through verified delivery.
  Submission checks repository title rules. On a writable PR, standalone merge can correct
  a verified title format or mechanical lint/formatting failure without another prompt,
  recheck the gates and resume monitoring. A routine default-branch conflict can be rebased
  and reviewed again; a material change needs human direction.
