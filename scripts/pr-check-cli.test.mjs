import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { tmpdir } from "node:os";
import test from "node:test";
import { promisify } from "node:util";

const exec = promisify(execFile);
const skills = new URL("../plugins/issue-to-merge/skills/", import.meta.url);
const prUrl = "https://github.com/upstream/project/pull/7";

const cliOptions = {
  skip: process.platform === "win32" && "fixture uses a Unix-domain socket"
};

// Project only the fields selected by this small, unaliased PR query. Keep omitted
// fields distinct from null, including the owner of a covering auto-merge request.
function lifecycleResponse(query, variables, { id, ...pr }) {
  const selection = query.replace(/#[^\n]*|,/g, " ").replace(/\s*([{}():])\s*/g, "$1");
  if (variables.id !== id || !selection.includes("node(id:$id){")) return null;
  const fields = new Set(selection.match(/\w+/g));
  const node = Object.fromEntries(Object.entries(pr).filter(([key]) => fields.has(key)));
  if (!selection.includes("headRepository{nameWithOwner}")) delete node.headRepository;
  if (!selection.includes("mergeQueueEntry{id}")) delete node.mergeQueueEntry;
  const request = selection.match(/autoMergeRequest\(includeStack:true\)\{((?:[^{}]|\{[^{}]*\})*)\}/)?.[1];
  if (!request?.includes("pullRequest{id}") || !/\benabledAt\b/.test(request)) delete node.autoMergeRequest;
  return node;
}

async function cliFixture(t) {
  // Exercise a private directory longer than a Unix socket address, even with a short TMPDIR.
  const dir = await mkdtemp(join(tmpdir(), `pr-check-${"x".repeat(108)}`));
  const originalCwd = process.cwd();
  const server = createServer();
  t.after(async () => {
    try {
      if (server.listening) await new Promise((resolve) => server.close(resolve));
    } finally {
      process.chdir(originalCwd);
      await rm(dir, { recursive: true, force: true });
    }
  });
  // This test file runs in its own node:test process. Both peers resolve the same short name.
  process.chdir(dir);
  const socket = "api.sock";
  await writeFile(join(dir, "config.yml"), `http_unix_socket: ${JSON.stringify(socket)}\n`);
  const env = {
    PATH: process.env.PATH, HOME: dir, GH_CONFIG_DIR: dir, XDG_CACHE_HOME: dir,
    GH_HOST: "github.com", GH_REPO: "fork/project", GH_TOKEN: "fixture-only", // same PR number as upstream
    GH_TELEMETRY: "false", GH_NO_UPDATE_NOTIFIER: "1", GH_PROMPT_DISABLED: "1", GH_PAGER: "cat",
    HTTPS_PROXY: "http://127.0.0.1:1", HTTP_PROXY: "http://127.0.0.1:1"
  };
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(socket, resolve); });
  return { server, env, cwd: dir };
}

test("documented snapshots isolate the selected PR's checks and lifecycle", cliOptions, async (t) => {
  const { server, env, cwd } = await cliFixture(t);
  const check = (name, status, conclusion, isRequired) => ({
    __typename: "CheckRun", name, status, conclusion, isRequired,
    startedAt: "2025-01-01T00:00:00Z", detailsUrl: "https://example.invalid/run"
  });
  const unit = check("unit", "COMPLETED", "SUCCESS", true);
  const lint = check("lint", "COMPLETED", "SUCCESS", false);
  const build = check("build", "IN_PROGRESS", null, true);
  const built = { ...build, status: "COMPLETED", conclusion: "SUCCESS" };
  const forkOnly = check("fork-only", "COMPLETED", "SUCCESS", true);
  const headRefOid = "1234567890abcdef1234567890abcdef12345678";
  let baseRefOid = "a".repeat(40);
  let lifecycleNode;
  let rows = [];
  let reads = 0;
  server.on("request", async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const { query = "", variables = {} } = JSON.parse(Buffer.concat(chunks).toString() || "{}");
    let data;
    if (query.includes("PullRequestStatusChecks")) {
      reads++;
      const nodes = { PR_upstream: rows, PR_fork: [forkOnly] }[variables.id];
      if (!nodes) return res.writeHead(404).end("unknown fixture PR");
      const contexts = { nodes, pageInfo: { hasNextPage: false } };
      const commit = { oid: headRefOid, statusCheckRollup: { contexts } };
      data = { node: { statusCheckRollup: { nodes: [{ commit }] } } };
    } else if (lifecycleNode) {
      data = { node: lifecycleResponse(query, variables, lifecycleNode) };
    } else if (query.includes("pullRequest(")) {
      const { owner, repo, pr_number: number } = variables;
      const exists = ["upstream", "fork"].includes(owner) && repo === "project" && number === 7;
      const pullRequest = {
        id: `PR_${owner}`, number, url: `https://github.com/${owner}/project/pull/7`,
        baseRefName: "main", baseRefOid, headRefName: "feature", headRefOid,
        headRepository: { nameWithOwner: "fork/project" }
      };
      data = { repository: { pullRequest: exists ? pullRequest : null } };
    } else if (query.includes("__type")) {
      data = Object.fromEntries([...query.matchAll(/(\w+)\s*:\s*__type\(/g)].map(([, name]) => [name, { fields: [] }]));
    } else {
      res.writeHead(400).end("unexpected fixture request");
      return;
    }
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ data }));
  });

  // Exercise the shipped interface, not a second implementation of its decision rules.
  // Run only one-shot reads as argv. No shell, credentials, live PR or event subscription.
  const md = await readFile(new URL("pr-check/SKILL.md", skills), "utf8");
  const examples = [...md.matchAll(/^```bash\r?\n([\s\S]*?)^```/gm)]
    .flatMap(([, block]) => block.trim().split(/\r?\n/))
    .map((line) => line.trim().split(/\s+/).map((arg) => arg === "<pr-url>" ? prUrl : arg))
    .filter(([bin, group]) => bin === "gh" && group === "pr");
  const commands = examples.filter(([, , op]) => op === "checks");
  for (const wantRequired of [true, false]) {
    const selected = commands.filter((args) => args.includes("--required") === wantRequired);
    assert.equal(selected.length, 1, "expected one documented snapshot for this filter");
    const [bin, ...args] = selected[0];
    for (const [reported, requiredPairs, optionalPairs = []] of [
      [[], []],
      [[{ ...lint, status: "IN_PROGRESS", conclusion: null }], [], ["lint:pending"]],
      [[lint], [], ["lint:pass"]],
      [[unit, lint], ["unit:pass"], ["lint:pass"]], // required build has not reported
      [[{ ...unit, conclusion: "FAILURE" }, build, lint], ["build:pending", "unit:fail"], ["lint:pass"]],
      [[{ ...unit, conclusion: "CANCELLED" }, build, lint], ["build:pending", "unit:cancel"], ["lint:pass"]],
      [[unit, built, { ...lint, status: "QUEUED", conclusion: null }], ["build:pass", "unit:pass"], ["lint:pending"]],
      [[unit, built, { ...lint, conclusion: "FAILURE" }], ["build:pass", "unit:pass"], ["lint:fail"]],
      [[unit, built, lint], ["build:pass", "unit:pass"], ["lint:pass"]]
    ]) {
      rows = reported;
      reads = 0;
      const expected = wantRequired ? requiredPairs : [...requiredPairs, ...optionalPairs];
      let output;
      try {
        output = (await exec(bin, args, { env, cwd, timeout: 5000 })).stdout;
      } catch (error) {
        if (error.code === "ENOENT" && !process.env.CI) return t.skip("GitHub CLI is not installed");
        // Some versions signal pending/failed checks with a nonzero exit but still return rows.
        if (error.stdout?.trim().startsWith("[")) output = error.stdout;
        else if (!expected.length && /no (?:required )?checks reported/i.test(error.stderr)) output = "[]";
        else throw error;
      }
      assert.equal(reads, 1, "a CI snapshot must not wait on other jobs");
      const actual = JSON.parse(output).map(({ name, bucket }) => `${name}:${bucket}`).sort();
      assert.deepEqual(actual, expected.toSorted());
    }
  }

  // A base advance can invalidate the CI snapshot even when the PR head is unchanged.
  const views = examples.filter(([, , op]) => op === "view");
  assert.equal(views.length, 1);
  const [bin, ...args] = views[0];
  let snapshot;
  for (const tip of [baseRefOid, "b".repeat(40)]) {
    baseRefOid = tip;
    const { stdout } = await exec(bin, args, { env, cwd, timeout: 5000 });
    snapshot = JSON.parse(stdout);
    assert.equal(snapshot.id, "PR_upstream");
    assert.equal(snapshot.url, prUrl);
    assert.equal(snapshot.baseRefName, "main");
    assert.equal(snapshot.baseRefOid, tip);
    assert.equal(snapshot.headRepository.nameWithOwner, "fork/project");
    assert.equal(snapshot.headRefName, "feature");
    assert.equal(snapshot.headRefOid, headRefOid);
  }

  // Queue membership and a covering request can change independently on the same head.
  const lifecycle = await readFile(new URL("../references/pr-lifecycle.md", skills), "utf8");
  const query = lifecycle.match(/^```graphql\r?\n([\s\S]*?)^```/m)?.[1];
  assert.ok(query, "missing lifecycle query");
  const request = { enabledAt: "2025-01-01T00:00:00Z", pullRequest: { id: snapshot.id } };
  const stack = {
    ...snapshot, id: "PR_stack", url: "https://github.com/upstream/project/pull/8",
    headRepository: { nameWithOwner: "upstream/project" }
  };
  const covering = { ...request, pullRequest: { id: "PR_above" } };
  const entry = { id: "Q7" };
  for (const [isMergeQueueEnabled, mergeQueueEntry, autoMergeRequest, pr = snapshot] of [
    [false, null, request], [true, null, null], [true, null, request],
    [true, entry, request], [true, entry, null], [true, null, null],
    [true, null, covering, stack], [true, entry, covering, stack]
  ]) {
    lifecycleNode = { ...pr, state: "OPEN", isMergeQueueEnabled, mergeQueueEntry, autoMergeRequest };
    const { id, ...expected } = lifecycleNode;
    const { stdout } = await exec("gh", [
      "api", "graphql", "--hostname", new URL(pr.url).hostname, "-f", `id=${id}`, "-f", `query=${query}`
    ], { env, cwd, timeout: 5000 });
    assert.deepEqual(JSON.parse(stdout).data.node, expected);
  }
});

test("issue examples target upstream and expose PRs returned by issue lookups", cliOptions, async (t) => {
  const { server, env, cwd } = await cliFixture(t);
  const targets = [];
  server.on("request", async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const { query = "", variables = {} } = JSON.parse(Buffer.concat(chunks).toString() || "{}");
    if (variables.owner) targets.push([variables.owner, variables.name ?? variables.repo]);
    // Even /issues/7 can resolve to an open PR. The snapshot must expose the returned URL.
    if (query.includes("issueOrPullRequest(") && variables.number === 7) {
      const issue = { __typename: "PullRequest", id: "PR_upstream", number: 7, state: "OPEN", url: prUrl };
      const data = { repository: { hasIssuesEnabled: true, issue } };
      return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ data }));
    }
    // Reject list/create lookups and any writes.
    res.writeHead(403).end("fixture denied");
  });

  const repo = "upstream/project";
  const inputs = new Map([
    ['"$ISSUE_REPO"', repo], ['"$CURRENT_USER"', "reporter"], ["<user>", "reporter"],
    ['"<title>"', "Example"], ['"$ISSUE_BODY_FILE"', "config.yml"],
    ["<issue-number>", "7"], ["<issue-url>", `https://github.com/${repo}/issues/7`],
    ["<parent-issue-url>", `https://github.com/${repo}/issues/7`]
  ]);
  const views = [
    "issue-select", "issue-create", "issue-plan", "issue-implement", "issue-compact", "pr-workflow-loop"
  ];
  const cases = [["issue-select", "list"], ["issue-create", "create"], ...views.map((name) => [name, "view"])];
  for (const [name, action] of cases) {
    const md = await readFile(new URL(`${name}/SKILL.md`, skills), "utf8");
    const lines = md.replace(/\\\r?\n\s*/g, " ").split(/\r?\n/).map((s) => s.trim())
      .filter((s) => s.startsWith(`gh issue ${action} `));
    assert.ok(lines.length, `missing ${name} ${action} example`);
    for (const line of lines) {
      const args = line.split(/\s+/).slice(1).map((arg) => inputs.get(arg) ?? arg);
      targets.length = 0;
      const result = await exec("gh", args, { env, cwd, timeout: 5000 }).catch((e) => e);
      if (result.code === "ENOENT" && !process.env.CI) return t.skip("GitHub CLI is not installed");
      assert.deepEqual(targets, [["upstream", "project"]], action);
      if (action === "view") {
        if (result instanceof Error) throw result;
        const snapshot = JSON.parse(result.stdout);
        assert.equal(snapshot.state, "OPEN", name);
        assert.equal(snapshot.url, prUrl, name);
      } else {
        assert.match(result.stderr, /403/, action);
      }
    }
  }
});
