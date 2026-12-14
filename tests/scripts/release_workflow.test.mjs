// .github/workflows/tests.yml, parsed as YAML (the `yaml` package, pinned in package.json), checked as GitHub reads it:
// the file is valid YAML with no duplicate keys; the triggers are exactly pull requests, pushes to main and Run
// workflow, with no path filters; least-privilege permissions; no defaults or env that could change how a step runs;
// each job's settings exactly; and each job's steps exactly, in order (name or uses, id, if, with, env, shell, and the
// run text: in full for the steps that decide or publish, by SHA-256 for the two long install scripts, whose
// important lines are also checked one by one). So a step added, removed, reordered, skipped by a new `if`, given a
// time limit, run in another shell or pointed at another ref fails here. The review's breaking edits are kept below
// as cases that must fail. Also: no other workflow publishes Pages or deploys the Worker, and the backup and
// keepalive triggers are unchanged. When the workflow changes on purpose, change EXPECT with it. Nothing is sent to GitHub.
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { parseDocument } from "yaml";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const WF = join(ROOT, ".github/workflows");
let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("FAIL " + n + "  " + JSON.stringify(x ?? null).slice(0, 900)); } };
const sha256 = (s) => createHash("sha256").update(s).digest("hex");
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const load = (text) => { const d = parseDocument(text, { uniqueKeys: true, prettyErrors: false }); return { errors: d.errors.map((e) => e.message), warnings: d.warnings.map((e) => e.message), js: d.errors.length ? null : d.toJS() }; };

// ---- what the workflow must be
const E = (k) => "${{ " + k + " }}";
const EXPECT = {
  top: ["name", "on", "permissions", "concurrency", "jobs"],
  name: "Tests",
  on: { pull_request: null, push: { branches: ["main"] }, workflow_dispatch: null },
  permissions: { contents: "read" },
  concurrency: { group: "tests-" + E("github.ref"), "cancel-in-progress": true },
  jobs: {
    test: {
      settings: { "runs-on": "ubuntu-latest", "timeout-minutes": 70, container: { image: "mcr.microsoft.com/playwright:v1.63.0-noble" }, outputs: { sha: E("github.sha") } },
      steps: [
        { uses: "actions/checkout@v5" },
        { name: "Install packages", env: { DEBIAN_FRONTEND: "noninteractive" }, runSha256: "c9839f8aebe474a3c6c2b680fc223da7041be682058ced354dbf1177d48e1577" },
        { name: "Fetch PostgREST", env: { POSTGREST_VERSION: "v12.2.3", POSTGREST_SHA256: "9f71269e61ac3a940281e93ff415760f5957e430e475ba4c3889f3ede7d5527c" }, runSha256: "2524fd5d84d8c9a0067341ef98ce7fcebc476fcf2064d36b9405ac4a58cbd6c2" },
        { uses: "denoland/setup-deno@v2", with: { "deno-version": "v2.5.x" } },
        { name: "Run the tests", env: { REQUIRE_DB_TESTS: "1", REQUIRE_DENO_TESTS: "1" }, run: "npm test" },
        { name: "Keep screenshots and board packs when something fails", if: "failure() || cancelled()", uses: "actions/upload-artifact@v4", with: { name: "test-output", path: "tests/out/", "retention-days": 7 } },
      ],
    },
    "release-check": {
      settings: { needs: "test", if: "github.event_name == 'push' || github.event_name == 'workflow_dispatch'", "runs-on": "ubuntu-latest", "timeout-minutes": 5, permissions: { contents: "read" }, outputs: { publish: E("steps.gate.outputs.publish") } },
      steps: [
        { uses: "actions/checkout@v5", with: { "persist-credentials": false } },
        { name: "Check this is the commit to publish", id: "gate", env: { EVENT_NAME: E("github.event_name"), REF: E("github.ref"), TESTED_SHA: E("needs.test.outputs.sha"), TESTS_RESULT: E("needs.test.result"), GITHUB_TOKEN: E("github.token") }, run: "node scripts/release-gate.mjs" },
      ],
    },
    publish: {
      settings: { needs: ["test", "release-check"], if: "needs.release-check.outputs.publish == 'true'", "runs-on": "ubuntu-latest", "timeout-minutes": 15, permissions: { contents: "read", pages: "write", "id-token": "write" }, concurrency: { group: "pages", "cancel-in-progress": false }, environment: { name: "github-pages", url: E("steps.deployment.outputs.page_url") } },
      steps: [
        { uses: "actions/checkout@v5", with: { "persist-credentials": false } },
        { name: "Check again that this is still the commit to publish", env: { GATE_STAGE: "publish", EVENT_NAME: E("github.event_name"), REF: E("github.ref"), TESTED_SHA: E("needs.test.outputs.sha"), TESTS_RESULT: E("needs.test.result"), GITHUB_TOKEN: E("github.token") }, run: "node scripts/release-gate.mjs" },
        { name: "Write web/config.js from repository variables", env: { SUPABASE_URL: E("vars.SUPABASE_URL"), SUPABASE_PUBLISHABLE_KEY: E("vars.SUPABASE_PUBLISHABLE_KEY || vars.SUPABASE_ANON_KEY"), USERNAME_DOMAIN: E("vars.USERNAME_DOMAIN"), COPILOT_CLIENT_ID: E("vars.COPILOT_CLIENT_ID"), COPILOT_TENANT_ID: E("vars.COPILOT_TENANT_ID"), TEAMS_CHAT_ID: E("vars.TEAMS_CHAT_ID"), TEAMS_CHAT_NAME: E("vars.TEAMS_CHAT_NAME"), MS_CLIENT_ID: E("vars.MS_CLIENT_ID"), MS_TENANT_ID: E("vars.MS_TENANT_ID"), BUILD_SHA: E("needs.test.outputs.sha") }, run: "node scripts/pages-config.mjs" },
        { uses: "actions/configure-pages@v5" },
        { uses: "actions/upload-pages-artifact@v4", with: { path: "web" } },
        { id: "deployment", uses: "actions/deploy-pages@v4" },
      ],
    },
  },
};
// A step as compared: its keys sorted, a long run script by its hash, the rest exactly (any other key, such as
// timeout-minutes, shell, continue-on-error or working-directory, shows up and fails).
const norm = (s, hashed) => { const o = {}; for (const k of Object.keys(s).sort()) { if (k === "run" && hashed) o.runSha256 = sha256(s.run); else o[k] = s[k]; } return o; };
const sortKeys = (s) => Object.fromEntries(Object.keys(s).sort().map((k) => [k, s[k]]));

/** Every way the workflow text differs from EXPECT, in words; empty when it matches. */
export function problems(text) {
  const out = [];
  const { errors, js: w } = load(text);
  if (errors.length || !w) return ["not valid YAML: " + errors.join("; ")];
  if (!same(Object.keys(w), EXPECT.top)) out.push("top-level keys are " + JSON.stringify(Object.keys(w)) + " (no defaults, env or anything else)");
  for (const k of ["name", "on", "permissions", "concurrency"]) if (!same(w[k], EXPECT[k])) out.push(`${k} is ${JSON.stringify(w[k])}`);
  if (!w.jobs || !same(Object.keys(w.jobs), Object.keys(EXPECT.jobs))) { out.push("jobs are " + JSON.stringify(Object.keys(w.jobs || {}))); return out; }
  for (const [id, want] of Object.entries(EXPECT.jobs)) {
    const job = w.jobs[id] || {};
    const settings = Object.fromEntries(Object.entries(job).filter(([k]) => k !== "steps"));
    if (!same(sortKeys(settings), sortKeys(want.settings))) out.push(`${id}: settings are ${JSON.stringify(settings)}`);
    const steps = Array.isArray(job.steps) ? job.steps : [];
    if (steps.length !== want.steps.length) out.push(`${id}: ${steps.length} steps, not ${want.steps.length}`);
    steps.forEach((s, i) => {
      const exp = want.steps[i];
      if (!exp) { out.push(`${id}: an extra step ${JSON.stringify(s).slice(0, 120)}`); return; }
      const got = norm(s || {}, "runSha256" in exp);
      if (!same(got, sortKeys(exp))) out.push(`${id} step ${i + 1} (${exp.name || exp.uses}) is ${JSON.stringify(got).slice(0, 300)}`);
    });
  }
  return out;
}

// ---- the file as it is
const text = readFileSync(join(WF, "tests.yml"), "utf8");
const parsed = load(text);
ok("tests.yml is valid YAML, with no duplicate keys and no warnings", parsed.errors.length === 0 && parsed.warnings.length === 0, parsed);
const now = problems(text);
ok("tests.yml is exactly as expected: triggers, permissions, run-wide group, every job's settings and steps in order", now.length === 0, now);
const w = parsed.js || { jobs: {} };

// The parts that matter, in words, so a deliberate change to EXPECT still has to keep them.
const install = (w.jobs.test?.steps || []).find((s) => s.name === "Install packages")?.run || "";
const fetchRest = (w.jobs.test?.steps || []).find((s) => s.name === "Fetch PostgREST")?.run || "";
ok("test job: PostgreSQL 16 installed, without a main cluster, and npm ci", install.includes("postgresql-16") && install.includes('echo "create_main_cluster = false"') && /^npm ci$/m.test(install));
ok("test job: PostgREST checked against its SHA-256 before use, and POSTGREST_BIN set", fetchRest.includes('sha256sum -c -') && fetchRest.indexOf("sha256sum -c -") < fetchRest.indexOf("tar -xJf") && fetchRest.includes('echo "POSTGREST_BIN=$PWD/postgrest" >> "$GITHUB_ENV"'));
ok("no job may write Pages or mint an id token except publish", Object.entries(w.jobs).every(([id, j]) => id === "publish" || !/pages|id-token/.test(JSON.stringify(j.permissions || {}))));
ok("no job or step condition uses always(), and only the screenshots step looks at failure or cancel", !/always\(\)/.test(JSON.stringify(w)) && (JSON.stringify(w).match(/failure\(\)|cancelled\(\)/g) || []).length === 2);
const runs = Object.values(w.jobs).flatMap((j) => (j.steps || []).map((s) => s.run).filter(Boolean));
ok("no expression is written straight into a shell script (everything goes through env)", runs.length === 6 && runs.every((r) => !r.includes("${{")), runs.filter((r) => r.includes("${{")));
ok("nothing refers to inputs (Run workflow has none) and no checkout names a ref", !/inputs\./.test(text) && Object.values(w.jobs).every((j) => (j.steps || []).every((s) => !(s.uses || "").startsWith("actions/checkout") || !(s.with && "ref" in s.with))));

// ---- the review's breaking edits (and a few more): each must be caught
const edit = (from, to) => { if (!text.includes(from)) throw new Error("edit anchor missing: " + from.slice(0, 60)); return text.replace(from, to); };
const CASES = [
  ["A: the test step made to run only for pull requests", edit("      - name: Run the tests\n", "      - name: Run the tests\n        if: github.event_name == 'pull_request'\n")],
  ["B: a step after config.js that changes the page before upload", edit("        run: node scripts/pages-config.mjs\n", "        run: node scripts/pages-config.mjs\n\n      - name: Extra\n        run: echo '<h1>not what was tested</h1>' > web/index.html\n")],
  ["C: the test job's default shell replaced by one that runs nothing", edit("    timeout-minutes: 70\n", "    timeout-minutes: 70\n    defaults:\n      run:\n        shell: \"true {0}\"\n")],
  ["D: pushes to main filtered to web/ only", edit("    branches: [main]\n", "    branches: [main]\n    paths: [\"web/**\"]\n")],
  ["E: pull requests ignoring changes to web/", edit("  pull_request:\n", "  pull_request:\n    paths-ignore: [\"web/**\"]\n")],
  ["F: a second checkout of another branch before the tests", edit("      - uses: actions/checkout@v5\n\n", "      - uses: actions/checkout@v5\n\n      - uses: actions/checkout@v5\n        with:\n          ref: some-other-branch\n\n")],
  ["Y: a line that isn't valid YAML", edit("    timeout-minutes: 15\n", "    timeout-minutes: 15\n    strategy: {matrix: [unclosed\n")],
  ["G: a one-minute limit on the test step", edit("        run: npm test\n", "        run: npm test\n        timeout-minutes: 1\n")],
  ["H: the publish job checking out another ref", edit("          persist-credentials: false\n\n      # Asked again", "          persist-credentials: false\n          ref: main\n\n      # Asked again")],
  ["the publish job's own re-check removed", text.replace(/\n      - name: Check again that this is still the commit to publish\n(?: {8}.*\n)+/, "\n")],
  ["continue-on-error on the tests", edit("        run: npm test\n", "        run: npm test\n        continue-on-error: true\n")],
  ["a workflow-wide env", edit("permissions:\n  contents: read\n", "env:\n  REQUIRE_DB_TESTS: \"0\"\npermissions:\n  contents: read\n")],
  ["publish run even when release-check failed", edit("    if: needs.release-check.outputs.publish == 'true'\n", "    if: always() && needs.release-check.outputs.publish == 'true'\n")],
  ["publish no longer needing the tests", edit("    needs: [test, release-check]\n", "    needs: [release-check]\n")],
  ["pull_request_target instead of pull_request", edit("  pull_request:\n", "  pull_request_target:\n")],
  ["a duplicate key", edit("    timeout-minutes: 5\n", "    timeout-minutes: 5\n    timeout-minutes: 50\n")],
  ["a step shell changed", edit("        run: node scripts/pages-config.mjs\n", "        shell: python\n        run: node scripts/pages-config.mjs\n")],
  ["one character of the PostgREST script changed", edit("sha256sum -c -", "sha256sum -c - || true")],
  ["steps reordered (upload before config.js)", (() => { const a = "      - uses: actions/configure-pages@v5\n      - uses: actions/upload-pages-artifact@v4\n        with:\n          path: web\n"; return text.replace(a, "").replace("      - name: Write web/config.js from repository variables\n", a + "      - name: Write web/config.js from repository variables\n"); })()],
];
for (const [name, t] of CASES) { const p = problems(t); ok(`caught: ${name}`, t !== text && p.length > 0, p); }

// ---- the other workflows
const files = readdirSync(WF).filter((f) => /\.ya?ml$/.test(f));
const all = Object.fromEntries(files.map((f) => [f, load(readFileSync(join(WF, f), "utf8"))]));
ok("every workflow file is valid YAML", Object.values(all).every((x) => x.errors.length === 0), Object.fromEntries(Object.entries(all).map(([f, x]) => [f, x.errors])));
ok("pages.yml is gone, and no other workflow publishes Pages", !existsSync(join(WF, "pages.yml")) && files.every((f) => f === "tests.yml" || !/deploy-pages|upload-pages-artifact|"pages":"write"/.test(JSON.stringify(all[f].js))), files);
ok("no workflow deploys the Cloudflare Worker", files.every((f) => !/wrangler/.test(JSON.stringify(all[f].js))));
ok("the backup workflow's triggers are unchanged (weekly, and by hand)", same(all["backup.yml"].js?.on, { schedule: [{ cron: "23 4 * * 0" }], workflow_dispatch: null }), all["backup.yml"].js?.on);
ok("the keepalive workflow's triggers are unchanged (daily, and by hand)", same(all["keepalive.yml"].js?.on, { schedule: [{ cron: "41 6 * * *" }], workflow_dispatch: null }), all["keepalive.yml"].js?.on);

// ---- the yaml package stays pinned, so `npm ci` installs exactly what this test was written against
const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")), lock = JSON.parse(readFileSync(join(ROOT, "package-lock.json"), "utf8"));
ok("yaml is a pinned dev dependency, in the lock file at the same version", /^\d+\.\d+\.\d+$/.test(pkg.devDependencies?.yaml || "") && lock.packages?.["node_modules/yaml"]?.version === pkg.devDependencies.yaml && lock.packages?.[""]?.devDependencies?.yaml === pkg.devDependencies.yaml);

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
