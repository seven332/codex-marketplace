import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { tmpdir } from "node:os";
import test from "node:test";
import { promisify } from "node:util";

const exec = promisify(execFile);
const skill = new URL("../plugins/issue-to-merge/skills/pr-check/SKILL.md", import.meta.url);
const prUrl = "https://github.com/upstream/project/pull/7";

test("documented CI snapshots return only the selected PR's reported checks without waiting", {
  skip: process.platform === "win32" && "fixture uses a Unix-domain socket"
}, async (t) => {
  // Exercise a private directory longer than a Unix socket address, even with a short TMPDIR.
  const dir = await mkdtemp(join(tmpdir(), `pr-check-${"x".repeat(108)}`));
  const originalCwd = process.cwd();
  let server;
  t.after(async () => {
    try {
      if (server?.listening) await new Promise((resolve) => server.close(resolve));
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
  const check = (name, status, conclusion, isRequired) => ({
    __typename: "CheckRun", name, status, conclusion, isRequired,
    startedAt: "2025-01-01T00:00:00Z", detailsUrl: "https://example.invalid/run"
  });
  const unit = check("unit", "COMPLETED", "SUCCESS", true);
  const lint = check("lint", "COMPLETED", "SUCCESS", false);
  const build = check("build", "IN_PROGRESS", null, true);
  const built = { ...build, status: "COMPLETED", conclusion: "SUCCESS" };
  const forkOnly = check("fork-only", "COMPLETED", "SUCCESS", true);
  let rows = [];
  let reads = 0;
  server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const { query = "", variables = {} } = JSON.parse(Buffer.concat(chunks).toString() || "{}");
    let data;
    if (query.includes("PullRequestStatusChecks")) {
      reads++;
      const nodes = { PR_upstream: rows, PR_fork: [forkOnly] }[variables.id];
      if (!nodes) return res.writeHead(404).end("unknown fixture PR");
      const contexts = { nodes, pageInfo: { hasNextPage: false } };
      const commit = { oid: "1234567890abcdef1234567890abcdef12345678", statusCheckRollup: { contexts } };
      data = { node: { statusCheckRollup: { nodes: [{ commit }] } } };
    } else if (query.includes("pullRequest(")) {
      const { owner, repo, pr_number: number } = variables;
      const exists = ["upstream", "fork"].includes(owner) && repo === "project" && number === 7;
      data = { repository: { pullRequest: exists ? { id: `PR_${owner}`, number, headRefName: "feature" } : null } };
    } else if (query.includes("__type")) {
      data = Object.fromEntries([...query.matchAll(/(\w+)\s*:\s*__type\(/g)].map(([, name]) => [name, { fields: [] }]));
    } else {
      res.writeHead(400).end("unexpected fixture request");
      return;
    }
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ data }));
  });
  await new Promise((resolve, reject) => { server.once("error", reject).listen(socket, resolve); });

  // Exercise the shipped interface, not a second implementation of its decision rules.
  // Run only the one-shot read command as argv. No shell, credentials, live PR or event subscription.
  const md = await readFile(skill, "utf8");
  const examples = [...md.matchAll(/^```bash\r?\n([\s\S]*?)^```/gm)]
    .flatMap(([, block]) => block.trim().split(/\r?\n/));
  const commands = examples.map((line) => line.trim().split(/\s+/)).filter(([bin, group, op]) =>
    bin === "gh" && group === "pr" && op === "checks");
  for (const wantRequired of [true, false]) {
    const selected = commands.filter((args) => args.includes("--required") === wantRequired);
    assert.equal(selected.length, 1, "expected one documented snapshot for this filter");
    const [bin, ...args] = selected[0].map((arg) => arg === "<pr-url>" ? prUrl : arg);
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
        output = (await exec(bin, args, { env, cwd: dir, timeout: 5000 })).stdout;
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
});
