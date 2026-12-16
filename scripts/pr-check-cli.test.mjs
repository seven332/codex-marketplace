import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { tmpdir } from "node:os";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { buildSchema, graphql } from "graphql";

const exec = promisify(execFile);
const skills = new URL("../plugins/issue-to-merge/skills/", import.meta.url);
const prUrl = "https://github.com/upstream/project/pull/7";

const cliOptions = {
  skip: process.platform === "win32" && "fixture uses a Unix-domain socket"
};

// Execute the shipped queries, including variables, unions and cursors, against a
// small schema. The CLI's internal PR lookup is still a transport fixture.
const schema = buildSchema(`
  type Query { node(id: ID!): PullRequest }
  type Mutation { updatePullRequest(input: UpdatePullRequestInput!): UpdatePullRequestPayload }
  input UpdatePullRequestInput { pullRequestId: ID!, title: String, body: String }
  type UpdatePullRequestPayload { pullRequest: PullRequest }
  type PullRequest {
    id: ID!, url: String, state: String, title: String!, baseRefName: String, baseRefOid: String
    headRefName: String, headRefOid: String, headRepository: Repository
    mergeable: String, mergeStateStatus: String, baseRef: Ref
    isMergeQueueEnabled: Boolean, mergeQueueEntry: Entry
    autoMergeRequest(includeStack: Boolean): Request
    commits(last: Int!): Commits
  }
  type Ref { branchProtectionRule: Protection, rules(first: Int!): Rules }
  type Protection { requiresStatusChecks: Boolean!, requiresStrictStatusChecks: Boolean! }
  type Rules { nodes: [Rule!]!, pageInfo: PageInfo! }
  type Rule { type: String!, parameters: RequiredStatusChecksParameters }
  type RequiredStatusChecksParameters {
    strictRequiredStatusChecksPolicy: Boolean!, requiredStatusChecks: [RequiredCheck!]!
  }
  type RequiredCheck { context: String!, integrationId: Int }
  type Repository { nameWithOwner: String }
  type Entry { id: ID! }
  type Request { enabledAt: String, pullRequest: PullRequest }
  type Commits { nodes: [PullRequestCommit!]! }
  type PullRequestCommit { commit: Commit! }
  type Commit { oid: String!, statusCheckRollup: Rollup }
  type Rollup { contexts(first: Int!, after: String): Contexts! }
  type Contexts { nodes: [Context!]!, totalCount: Int!, pageInfo: PageInfo! }
  type PageInfo { hasNextPage: Boolean!, endCursor: String }
  union Context = CheckRun | StatusContext
  type CheckRun {
    id: ID!, name: String!, status: String!, conclusion: String, detailsUrl: String
    startedAt: String, checkSuite: Suite!, isRequired(pullRequestId: ID): Boolean!
  }
  type Suite { id: ID!, app: App, workflowRun: WorkflowRun }
  type WorkflowRun { id: ID!, event: String!, workflow: Workflow! }
  type Workflow { id: ID! }
  type App { databaseId: Int }
  type StatusContext {
    id: ID!, context: String!, state: String!, targetUrl: String, createdAt: String!
    isRequired(pullRequestId: ID): Boolean!
  }
`);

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

test("local review covers the submitted objects from a subdirectory", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "pr-review-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const env = { PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: "1" };
  const git = async (...args) => (await exec("git", args, { cwd: root, env })).stdout.trim();
  await git("init", "-q");
  const commit = async (message, ...parents) => git("-c", "user.name=fixture", "-c", "user.email=test@example.invalid",
    "commit-tree", await git("write-tree"), "-m", message, ...parents);
  const base = await commit("base");
  await mkdir(join(root, "nested"));
  await writeFile(join(root, "outside"), "root change\n");
  await writeFile(join(root, "nested", "inside"), "nested change\n");
  await git("add", "outside", "nested/inside");
  const head = await commit("head", "-p", base);

  const md = await readFile(new URL("pr-review/SKILL.md", skills), "utf8");
  const commands = [...md.matchAll(/`git ([^`\n]+<head-oid>[^`\n]*)`/g)].map(match => match[1]);
  const run = (placeholder, oid) => {
    const command = commands.find(line => line.includes(placeholder));
    assert.ok(command, `missing review command for ${placeholder}`);
    const args = command.replace(placeholder, oid).replace("<head-oid>", head).split(/\s+/);
    return git("-C", "nested", "-c", "diff.relative=true", "-c", "diff.external=false", ...args);
  };
  const review = async () => {
    const mergeBase = await run("<base-oid>", base);
    assert.equal(mergeBase, base);
    return run("<merge-base>", mergeBase);
  };
  const patch = await review();
  assert.match(patch, /^:.*\tnested\/inside$/m);
  assert.match(patch, /^:.*\toutside$/m);
  assert.match(patch, /^\+root change$/m);
  assert.match(patch, /^\+nested change$/m);
  await git("replace", head, base);
  assert.equal(await review(), patch, "local replacements must not change the reviewed objects");
});

test("the same conflict-free, behind PR exposes strict and loose policies separately", async () => {
  const md = await readFile(new URL("pr-check/SKILL.md", skills), "utf8");
  const fragment = md.match(/^```graphql\r?\n([\s\S]*?)^```/m)?.[1];
  assert.ok(fragment);
  const source = `{ node(id: "PR") { ... on PullRequest { headRefOid baseRefOid ...BranchUpdate } } }
    ${fragment}`;
  for (const [classic, ruleset] of [[false, false], [true, false], [false, true]]) {
    const node = {
      headRefOid: "head", baseRefOid: "base", mergeable: "MERGEABLE", mergeStateStatus: "BEHIND",
      baseRef: {
        branchProtectionRule: { requiresStatusChecks: true, requiresStrictStatusChecks: classic },
        rules: {
          pageInfo: { hasNextPage: false, endCursor: null },
          nodes: [{
            type: "REQUIRED_STATUS_CHECKS",
            parameters: {
              strictRequiredStatusChecksPolicy: ruleset,
              requiredStatusChecks: [{ context: "unit", integrationId: 42 }]
            }
          }]
        }
      }
    };
    const result = await graphql({ schema, source, rootValue: { node } });
    assert.deepEqual(structuredClone(result), { data: { node } });
  }
});

test("review identity and evidence follow the PR host, not the ambient host", cliOptions, async (t) => {
  const { server, env, cwd } = await cliFixture(t);
  env.GH_ENTERPRISE_TOKEN = "fixture-only";
  server.on("request", (req, res) => {
    req.resume();
    const login = req.headers.host;
    const reply = req.url.endsWith("/user") ? { login } : { data: { viewer: { login } } };
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(reply));
  });

  const hosts = [["github.com", "api.github.com"], ["reviews.example.invalid", "reviews.example.invalid"]];
  for (const path of ["pr-review/SKILL.md", "../references/pr-lifecycle.md", "../references/pr-feedback.md"]) {
    const md = await readFile(new URL(path, skills), "utf8");
    const command = md.match(/`gh (api (?:user|graphql)[^`\n]*)`/)?.[1];
    assert.ok(command, path);
    for (const [host, expected] of hosts) {
      const args = command.split(/\s+/).map(arg => arg === '"$PR_HOST"' ? host : arg.replace(/^'|'$/g, ""));
      if (args[1] === "graphql") args.push("-f", "query={viewer{login}}", "--jq", ".data.viewer.login");
      const result = await exec("gh", args, { env, cwd, timeout: 5000 }).catch(error => {
        if (error.code !== "ENOENT" || process.env.CI) throw error;
      });
      if (!result) return t.skip("GitHub CLI is not installed");
      assert.equal(result.stdout.trim(), expected, path);
    }
  }
});

test("documented snapshots isolate the selected PR's checks and lifecycle", cliOptions, async (t) => {
  const { server, env, cwd } = await cliFixture(t);
  const headRefOid = "1234567890abcdef1234567890abcdef12345678";
  const originalTitle = "fix: update Widget";
  const correctedTitle = "fix: update widget";
  const base = "a".repeat(40);
  let baseRefOid;
  let title;
  let node;
  let requests = 0;
  let throttlePageTwo = false;

  server.on("request", async (req, res) => {
    requests++;
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const { query = "", variables = {} } = JSON.parse(Buffer.concat(chunks).toString() || "{}");
    let data;
    if (node) {
      if (throttlePageTwo && variables.endCursor === "next") {
        return res.writeHead(200, {
          "content-type": "application/json", "Retry-After": "90",
          "X-RateLimit-Remaining": "0", "X-RateLimit-Reset": "1800000000"
        }).end(JSON.stringify({ errors: [{ type: "RATE_LIMIT", message: "API rate limit exceeded" }] }));
      }
      const result = await graphql({ schema, source: query, variableValues: variables, rootValue: { node } });
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(result));
      return;
    }
    if (query.includes("pullRequest(")) {
      const { owner, repo, pr_number: number } = variables;
      const exists = ["upstream", "fork"].includes(owner) && repo === "project" && number === 7;
      const pullRequest = {
        id: `PR_${owner}`, number, url: `https://github.com/${owner}/project/pull/7`,
        title, baseRefName: "main", baseRefOid, headRefName: "feature", headRefOid,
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
  assert.ok(!examples.some(([, , op]) => op === "checks"), "do not fetch CI a second time");

  // The base and title can change independently on the same PR head.
  const views = examples.filter(([, , op]) => op === "view");
  assert.equal(views.length, 1);
  const [bin, ...args] = views[0];
  let snapshot;
  for ([baseRefOid, title] of [
    [base, originalTitle], [base, correctedTitle], ["b".repeat(40), correctedTitle]
  ]) {
    const { stdout } = await exec(bin, args, { env, cwd, timeout: 5000 }).catch(error => {
      if (error.code !== "ENOENT" || process.env.CI) throw error;
      return {};
    });
    if (stdout === undefined) return t.skip("GitHub CLI is not installed");
    snapshot = JSON.parse(stdout);
    assert.equal(snapshot.id, "PR_upstream");
    assert.equal(snapshot.url, prUrl);
    assert.equal(snapshot.title, title);
    assert.equal(snapshot.baseRefName, "main");
    assert.equal(snapshot.baseRefOid, baseRefOid);
    assert.equal(snapshot.headRepository.nameWithOwner, "fork/project");
    assert.equal(snapshot.headRefName, "feature");
    assert.equal(snapshot.headRefOid, headRefOid);
  }

  // Use the documented gh arguments as argv, with no shell or ambient credentials.
  const command = md.match(/^```bash\r?\n(gh api graphql [^']+)\s*'([^']+)'\r?\n```/m);
  assert.ok(command, "missing CI command and filter");
  const replacements = new Map([
    ['"$PR_HOST"', new URL(snapshot.url).hostname],
    ['id="$PR_ID"', `id=${snapshot.id}`],
    ['query=@"$CHECKS_QUERY"', "query=@" + fileURLToPath(new URL("pr-check/checks.graphql", skills))]
  ]);
  const ciArgs = command[1].trim().split(/\s+/).slice(1).map(arg => replacements.get(arg) ?? arg);
  const read = async (pageCount = 1) => {
    requests = 0;
    const { stdout } = await exec("gh", [...ciArgs, command[2]], { env, cwd, timeout: 5000 });
    assert.equal(requests, pageCount, "one HTTP request per CI page");
    const pages = stdout.split(/\r?\n/).filter(line => line.startsWith("{")).map(line => JSON.parse(line));
    assert.equal(pages.length, pageCount);
    return pages;
  };
  const required = value => ({ pullRequestId }) => pullRequestId === snapshot.id ? value : null;
  const check = (name, status, conclusion, value) => ({
    __typename: "CheckRun", name, status, conclusion, id: "run:" + name, isRequired: required(value),
    detailsUrl: "https://example.invalid/run", checkSuite: { id: "suite", app: { databaseId: 42 } }
  });
  const unit = check("unit", "COMPLETED", "SUCCESS", true);
  const lint = check("lint", "COMPLETED", "SUCCESS", false);
  const build = check("build", "IN_PROGRESS", null, true);
  const built = { ...build, status: "COMPLETED", conclusion: "SUCCESS" };
  const legacy = {
    __typename: "StatusContext", context: "other", state: "ERROR", id: "status:other",
    isRequired: required(true), targetUrl: "https://example.invalid/status", createdAt: "2026-01-01T00:00:00Z"
  };

  let calls;
  function respond(rows, nextHead = headRefOid) {
    calls = [];
    node = ({ id }) => {
      if (id !== snapshot.id) throw Error("wrong PR");
      const commit = { oid: calls.length ? nextHead : headRefOid, statusCheckRollup: null };
      if (rows) commit.statusCheckRollup = {
        contexts({ first, after }) {
          calls.push(after);
          if (first !== 100 || calls.length > 2) throw Error("unexpected page");
          const start = after === "next" ? first : 0;
          const more = rows.length > start + first;
          return {
            nodes: rows.slice(start, start + first), totalCount: rows.length,
            pageInfo: { hasNextPage: more, endCursor: more ? "next" : null }
          };
        }
      };
      return { id, commits: ({ last }) => last === 1 ? { nodes: [{ commit }] } : null };
    };
  }

  for (const [reported, requiredPairs, optionalPairs = []] of [
    [[], []],
    [[{ ...lint, status: "IN_PROGRESS", conclusion: null }], [], ["lint:pending"]],
    [[lint], [], ["lint:pass"]],
    [[unit, lint], ["unit:pass"], ["lint:pass"]], // required build has not reported
    [[{ ...unit, conclusion: "FAILURE" }, build, lint], ["build:pending", "unit:fail"], ["lint:pass"]],
    [[{ ...unit, conclusion: "CANCELLED" }, build, lint], ["build:pending", "unit:cancel"], ["lint:pass"]],
    [[unit, built, { ...lint, status: "QUEUED", conclusion: null }], ["build:pass", "unit:pass"], ["lint:pending"]],
    [[unit, built, { ...lint, conclusion: "FAILURE" }], ["build:pass", "unit:pass"], ["lint:fail"]],
    [[unit, built, lint], ["build:pass", "unit:pass"], ["lint:pass"]],
    [null, []],
    [[legacy, { ...lint, conclusion: "SKIPPED" }], ["other:fail"], ["lint:skipping"]],
    [[{ ...legacy, state: "EXPECTED" }, { ...unit, conclusion: "NEUTRAL" }], ["other:pending", "unit:skipping"]],
    [[{ ...unit, conclusion: null }], ["unit:unknown"]]
  ]) {
    respond(reported);
    const pages = await read();
    assert.equal(pages.length, 1);
    assert.equal(calls.length, reported ? 1 : 0);
    const [page] = pages;
    assert.equal(page.id, snapshot.id);
    assert.equal(page.oid, headRefOid);
    assert.equal(page.total, reported?.length ?? 0);
    assert.equal(page.pageInfo.hasNextPage, false);
    const pairs = flag => page.checks.filter(row => row.isRequired === flag)
      .map(({ name, bucket }) => `${name}:${bucket}`).sort();
    assert.deepEqual(pairs(true), requiredPairs);
    assert.deepEqual(pairs(false), optionalPairs);
  }

  const many = Array.from({ length: 100 }, (_, i) => check("step" + i, "COMPLETED", "SUCCESS", false));
  respond([...many, legacy]);
  const [first, last] = await read(2);
  assert.deepEqual(calls, [undefined, "next"]);
  assert.equal(first.total, 101);
  assert.equal(first.pageInfo.hasNextPage, true);
  assert.equal(first.checks[0].appId, 42);
  assert.equal(first.checks[0].link, unit.detailsUrl);
  assert.deepEqual(last.checks, [{
    name: legacy.context, state: "ERROR", bucket: "fail", id: legacy.id,
    isRequired: true, link: legacy.targetUrl, appId: null, kind: "StatusContext",
    time: legacy.createdAt, suite: null, run: null
  }]);
  assert.equal(last.pageInfo.hasNextPage, false);

  // Preserve provenance across pages: a retry and a different workflow can share a name.
  const run = { id: "R1", event: "pull_request", workflow: { id: "W1" } };
  const old = {
    ...unit, id: "old", conclusion: "FAILURE", startedAt: "2026-01-01T00:00:00Z",
    checkSuite: { ...unit.checkSuite, workflowRun: run }
  };
  const retry = { ...old, id: "retry", conclusion: "SUCCESS", startedAt: "2026-01-01T01:00:00Z" };
  const other = {
    ...old, id: "other", checkSuite: {
      ...unit.checkSuite, id: "another", workflowRun: { ...run, id: "R2", workflow: { id: "W2" } }
    }
  };
  respond([retry, ...many.slice(1), other, old]);
  const sameName = (await read(2)).flatMap(page => page.checks).filter(row => row.name === unit.name);
  assert.deepEqual(sameName.map(({ id, kind, run, suite, time, bucket }) => [id, kind, run, suite, time, bucket]), [
    ["retry", "CheckRun", run, "suite", retry.startedAt, "pass"],
    ["other", "CheckRun", other.checkSuite.workflowRun, "another", old.startedAt, "fail"],
    ["old", "CheckRun", run, "suite", old.startedAt, "fail"]
  ]);

  // A changed tip must be visible even if the required result is on a later page.
  respond([...many, unit], "f".repeat(40));
  const changed = await read(2);
  assert.notEqual(changed[0].oid, changed[1].oid);
  respond([...many, { ...unit, isRequired: null }]);
  await assert.rejects(read(2), error => {
    assert.equal(requests, 2);
    assert.equal(error.code, 1);
    assert.match(error.stderr, /CheckRun\.isRequired/);
    return true;
  });

  // Even HTTP 200 can mean stop. Keep the failed page's headers without a quota probe.
  respond([...many, unit]);
  throttlePageTwo = true;
  await assert.rejects(read(2), error => {
    assert.equal(requests, 2);
    assert.equal(error.code, 1);
    assert.match(error.stderr, /rate limit exceeded/i);
    assert.match(error.stdout, /retry-after: 90/i);
    assert.match(error.stdout, /x-ratelimit-remaining: 0/i);
    assert.match(error.stdout, /x-ratelimit-reset: 1800000000/i);
    return true;
  });
  throttlePageTwo = false;

  // Titles, queue membership and a covering request can change independently on the same head.
  const lifecycle = await readFile(new URL("../references/pr-lifecycle.md", skills), "utf8");
  const query = lifecycle.match(/^```graphql\r?\n([\s\S]*?)^```/m)?.[1];
  assert.ok(query, "missing lifecycle query");
  const request = { enabledAt: "2025-01-01T00:00:00Z", pullRequest: { id: snapshot.id } };
  const original = { ...snapshot, title: originalTitle };
  const corrected = { ...snapshot, title: correctedTitle };
  const stack = {
    ...original, id: "PR_stack", url: "https://github.com/upstream/project/pull/8",
    headRepository: { nameWithOwner: "upstream/project" }
  };
  const covering = { ...request, pullRequest: { id: "PR_above" } };
  const entry = { id: "Q7" };
  for (const [isMergeQueueEnabled, mergeQueueEntry, autoMergeRequest, pr = original] of [
    [false, null, request], [true, null, null], [true, null, request],
    [true, entry, request], [true, entry, null], [true, null, null],
    [true, null, null, corrected], [true, { id: "Q8" }, null, corrected],
    [true, null, covering, stack], [true, entry, covering, stack]
  ]) {
    const { id, headRepository, ...identity } = pr;
    const expected = {
      ...identity, headRepository: { nameWithOwner: headRepository.nameWithOwner },
      state: "OPEN", isMergeQueueEnabled, mergeQueueEntry, autoMergeRequest
    };
    node = (args) => args.id !== id ? null : {
      ...expected, autoMergeRequest: ({ includeStack }) =>
        autoMergeRequest === covering && !includeStack ? null : autoMergeRequest
    };
    const { stdout } = await exec("gh", [
      "api", "graphql", "--hostname", new URL(pr.url).hostname, "-f", `id=${id}`, "-f", `query=${query}`
    ], { env, cwd, timeout: 5000 });
    assert.deepEqual(JSON.parse(stdout).data.node, expected);
  }
});

test("the title-only edit targets the upstream PR without editing its body", cliOptions, async (t) => {
  const { server, env, cwd } = await cliFixture(t);
  const edits = [];
  const headRefOid = "a".repeat(40);
  const rootValue = {
    updatePullRequest({ input }) {
      edits.push({ ...input });
      return { pullRequest: { id: input.pullRequestId, title: input.title, headRefOid } };
    }
  };
  server.on("request", async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const { query, variables } = JSON.parse(Buffer.concat(chunks).toString());
    const result = await graphql({ schema, source: query, variableValues: variables, rootValue });
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(result));
  });

  const md = await readFile(new URL("pr-submit/SKILL.md", skills), "utf8");
  const command = md.match(/^\s*gh (api graphql [^']+)query='([^']+)'/m);
  assert.ok(command, "missing title edit example");
  const id = "PR_upstream";
  const title = "fix: handle {owner} and \"quoted\" input";
  const inputs = new Map([
    ['"$PR_HOST"', new URL(prUrl).hostname], ['id="$PR_ID"', `id=${id}`], ['title="$PR_TITLE"', `title=${title}`]
  ]);
  const args = command[1].trim().split(/\s+/).map(arg => inputs.get(arg) ?? arg);
  const result = await exec("gh", [...args, `query=${command[2]}`], { env, cwd, timeout: 5000 }).catch(error => {
    if (error.code !== "ENOENT" || process.env.CI) throw error;
  });
  if (!result) return t.skip("GitHub CLI is not installed");
  assert.deepEqual(edits, [{ pullRequestId: id, title }]);
  assert.deepEqual(JSON.parse(result.stdout).data.updatePullRequest.pullRequest, { id, title, headRefOid });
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
