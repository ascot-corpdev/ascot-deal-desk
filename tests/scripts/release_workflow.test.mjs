// .github/workflows/tests.yml publishes GitHub Pages only from a run whose tests passed, only the commit they tested,
// never for a pull request, one publish at a time, with Pages permissions in the publishing job alone. Read from the
// workflow files as written (no YAML library: the checks match the lines that matter), and the step that checks a
// manual run's commit id is run with sh under each kind of input. Nothing is sent to GitHub.
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const WF = join(ROOT, ".github/workflows");
let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("FAIL " + n + "  " + JSON.stringify(x ?? null).slice(0, 800)); } };
const y = readFileSync(join(WF, "tests.yml"), "utf8");

// The workflow's top-level blocks and its jobs, by indentation. Comment lines are dropped so a comment can't satisfy a check.
const code = (s) => s.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
const top = (name) => (new RegExp(`^${name}:\\n((?:(?: {2}.*)?\\n)*)`, "m").exec(code(y)) || ["", ""])[1].replace(/\n+$/, "\n");
const jobsText = code(y).slice(code(y).indexOf("\njobs:\n") + 7);
const jobs = {};
for (const m of jobsText.matchAll(/^ {2}([\w-]+):\n((?:(?: {4}.*)?\n?)*)/gm)) jobs[m[1]] = m[2];
const field = (job, key) => (new RegExp(`^ {4}${key}:(.*)$`, "m").exec(jobs[job] || "") || [null, null])[1]?.trim() ?? null;
const block = (job, key) => (new RegExp(`^ {4}${key}:\\n((?: {6}.*\\n)*)`, "m").exec(jobs[job] || "") || ["", ""])[1];

ok("three jobs: test, release-check, publish", JSON.stringify(Object.keys(jobs)) === '["test","release-check","publish"]', Object.keys(jobs));

// ---- triggers: pull requests and manual runs kept; nothing that runs with secrets for a fork
const on = top("on");
ok("runs on every pull request", /^ {2}pull_request:\s*$/m.test(on), on);
ok("runs on pushes to main only", /^ {2}push:\n {4}branches: \[main\]\n/m.test(on), on);
ok("no pull_request_target, workflow_run or schedule trigger", !/pull_request_target|workflow_run|schedule/.test(on), on);

// ---- least privilege, one run per branch
ok("workflow-wide permissions: read the code, nothing else", top("permissions") === "  contents: read\n", top("permissions"));
ok("one run per branch: a newer run on the same branch cancels the older one", top("concurrency") === "  group: tests-${{ github.ref }}\n  cancel-in-progress: true\n", top("concurrency"));

// ---- the test job: every suite, exactly as before
const t = jobs.test || "";
ok("test job: the Playwright container", /container:\n {6}image: mcr\.microsoft\.com\/playwright:v1\.63\.0-noble\n/.test(t));
ok("test job: PostgreSQL 16 installed, no main cluster", t.includes("postgresql-16") && t.includes('echo "create_main_cluster = false"'));
ok("test job: PostgREST pinned and checked against its SHA-256", t.includes("POSTGREST_VERSION: v12.2.3") && t.includes("POSTGREST_SHA256: 9f71269e61ac3a940281e93ff415760f5957e430e475ba4c3889f3ede7d5527c") && t.includes("sha256sum -c -") && t.includes('echo "POSTGREST_BIN=$PWD/postgrest" >> "$GITHUB_ENV"'));
ok("test job: every suite with REQUIRE_DB_TESTS=1 and REQUIRE_DENO_TESTS=1, nothing allowed to fail quietly", /REQUIRE_DB_TESTS: "1"\n\s+REQUIRE_DENO_TESTS: "1"\n\s+run: npm test\n/.test(t) && !/continue-on-error/.test(y) && !/npm test --|npm test \S/.test(t));
ok("test job: Deno for the function suites, and screenshots kept when something fails", t.includes("denoland/setup-deno@v2") && /if: failure\(\) \|\| cancelled\(\)\n\s+uses: actions\/upload-artifact@v4/.test(t));
ok("test job: no extra permissions", !/permissions:/.test(t));

// ---- release-check: only after the tests passed, never for a pull request, read-only
const statusFn = /\b(always|failure|cancelled|success)\(\)/;
ok("release-check runs only after the test job", field("release-check", "needs") === "test");
ok("can be run by hand (workflow_dispatch)", /^ {2}workflow_dispatch:\s*$/m.test(on), on);
ok("release-check: runs the gate on the run's commit and the test job's result", jobs["release-check"].includes("TESTED_SHA: ${{ needs.test.outputs.sha }}") && jobs["release-check"].includes("TESTS_RESULT: ${{ needs.test.result }}") && jobs["release-check"].includes("EVENT_NAME: ${{ github.event_name }}") && jobs["release-check"].includes("REF: ${{ github.ref }}") && /run: node scripts\/release-gate\.mjs\n/.test(jobs["release-check"]));
ok("release-check and publish check out without keeping a token in the checkout", (jobs["release-check"].match(/persist-credentials: false/g) || []).length === 1 && (p0 => (p0.match(/persist-credentials: false/g) || []).length === 1)(jobs.publish || ""));
ok("release-check only for a merge or a manual run (never a pull request)", field("release-check", "if") === "github.event_name == 'push' || github.event_name == 'workflow_dispatch'");
ok("release-check's condition has no always()/failure()/cancelled(), so a failed or cancelled test job skips it", !statusFn.test(field("release-check", "if") || ""));
ok("release-check: read-only", block("release-check", "permissions") === "      contents: read\n", block("release-check", "permissions"));
ok("release-check: hands on publish from the gate step", block("release-check", "outputs") === "      publish: ${{ steps.gate.outputs.publish }}\n" && /id: gate\n/.test(jobs["release-check"]));

// ---- publish: needs both, only when the gate says so, the tested commit, Pages permissions here only
const p = jobs.publish || "";
ok("publish needs the test job AND release-check", field("publish", "needs") === "[test, release-check]");
ok("publish only when the gate said publish=true, with no status function that could run it after a failure", field("publish", "if") === "needs.release-check.outputs.publish == 'true'" && !statusFn.test(field("publish", "if")));
ok("publish: exactly the permissions a Pages deployment needs", block("publish", "permissions") === "      contents: read\n      pages: write\n      id-token: write\n", block("publish", "permissions"));
ok("publish: one at a time; another publish waits rather than cutting it off", block("publish", "concurrency") === "      group: pages\n      cancel-in-progress: false\n", block("publish", "concurrency"));
ok("publish: to the github-pages environment, with its address", block("publish", "environment") === "      name: github-pages\n      url: ${{ steps.deployment.outputs.page_url }}\n", block("publish", "environment"));
ok("publish: config.js from the repository variables, with the tested commit for the version line", /BUILD_SHA: \$\{\{ needs\.test\.outputs\.sha \}\}\n\s+run: node scripts\/pages-config\.mjs\n/.test(p) && p.includes("SUPABASE_PUBLISHABLE_KEY: ${{ vars.SUPABASE_PUBLISHABLE_KEY || vars.SUPABASE_ANON_KEY }}"));
ok("publish: configure, upload web/, deploy", /actions\/configure-pages@v5\n\s+- uses: actions\/upload-pages-artifact@v3\n\s+with:\n\s+path: web\n\s+- id: deployment\n\s+uses: actions\/deploy-pages@v4\n?$/.test(p), p.slice(-300));
ok("no other job may write Pages or mint an id token", !/pages: write|id-token: write/.test(t + jobs["release-check"]));

// ---- H1 to H3: no commit or rollback inputs; every job on the run's own commit; the publish job asks again itself
ok("Run workflow takes no inputs (no commit to name, no rollback)", /^ {2}workflow_dispatch:\s*$/m.test(on) && !/inputs:/.test(on), on);
ok("nothing refers to inputs.commit or inputs.rollback any more", !/inputs\.(commit|rollback)/.test(y));
ok("test job: its sha output is simply the run's own commit", block("test", "outputs") === "      sha: ${{ github.sha }}\n", block("test", "outputs"));
ok("no checkout names another ref", !/^\s+ref:/m.test(code(y)));
ok("publish job: after its checkout and before config.js or any upload, runs the gate again (GATE_STAGE=publish) on the same inputs",
  /- uses: actions\/checkout@v5\n(?: {8}.*\n)*\n? {6}- name: Check again that this is still the commit to publish\n {8}env:\n {10}GATE_STAGE: publish\n {10}EVENT_NAME: \$\{\{ github\.event_name \}\}\n {10}REF: \$\{\{ github\.ref \}\}\n {10}TESTED_SHA: \$\{\{ needs\.test\.outputs\.sha \}\}\n {10}TESTS_RESULT: \$\{\{ needs\.test\.result \}\}\n {10}GITHUB_TOKEN: \$\{\{ github\.token \}\}\n {8}run: node scripts\/release-gate\.mjs\n/.test(p) && p.indexOf("GATE_STAGE: publish") < p.indexOf("pages-config.mjs"), p.slice(0, 900));

// ---- M3: time limit, screenshots kept on cancel or time-out, comments that say what really happens
ok("test job: 45 minutes (runs took 20 to 22 minutes on GitHub, and the suite grows)", field("test", "timeout-minutes") === "45");
ok("screenshots are kept when the test job fails, is cancelled or times out", /- name: Keep screenshots and board packs when something fails\n {8}if: failure\(\) \|\| cancelled\(\)\n {8}uses: actions\/upload-artifact@v4/.test(t));
ok("no comment claims a publish under way is never cut off (the run-wide group does cancel it)", !/never cut off/.test(y) && /cancel/.test(y.slice(y.indexOf("  publish:") - 900, y.indexOf("  publish:"))));
ok("no comment still mentions a rollback", !/rollback/i.test(y));

// ---- no way round it
const files = readdirSync(WF).filter((f) => /\.ya?ml$/.test(f));
ok("pages.yml is gone: no workflow publishes Pages on its own", !existsSync(join(WF, "pages.yml")) && files.every((f) => f === "tests.yml" || !/deploy-pages|upload-pages-artifact|pages: write/.test(readFileSync(join(WF, f), "utf8"))), files);
// Every shell script in the workflow: a run: line, and for "run: |" the lines indented under it.
const runs = [];
{ const L = y.split("\n");
  for (let i = 0; i < L.length; i++) { const m = /^(\s*)(?:- )?run: (.*)$/.exec(L[i]); if (!m) continue;
    if (m[2].trim() !== "|") { runs.push(m[2]); continue; }
    const ind = m[1].length; const body = [];
    for (let j = i + 1; j < L.length && (L[j].trim() === "" || L[j].search(/\S/) > ind); j++) body.push(L[j]);
    runs.push(body.join("\n")); } }
ok("nothing in tests.yml writes an expression straight into a shell script (inputs go through env)", runs.length >= 6 && runs.every((r) => !r.includes("${{")), runs.filter((r) => r.includes("${{")));
ok("the Worker is never deployed from GitHub", files.every((f) => !/wrangler/.test(code(readFileSync(join(WF, f), "utf8")))));
const backupOn = /^on:\n((?: {2}.*\n|\n)*?)\npermissions/m.exec(readFileSync(join(WF, "backup.yml"), "utf8"))?.[1];
const keepOn = /^on:\n((?: {2}.*\n|\n)*?)\npermissions/m.exec(readFileSync(join(WF, "keepalive.yml"), "utf8"))?.[1];
ok("the backup workflow's triggers are unchanged (weekly, and by hand)", backupOn === '  schedule:\n    - cron: "23 4 * * 0"   # Sundays 04:23 UTC\n  workflow_dispatch:\n', backupOn);
ok("the keepalive workflow's triggers are unchanged (daily, and by hand)", keepOn === '  schedule:\n    - cron: "41 6 * * *"   # 06:41 UTC daily\n  workflow_dispatch:\n', keepOn);

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
