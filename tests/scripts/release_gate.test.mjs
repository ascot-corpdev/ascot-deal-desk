// scripts/release-gate.mjs: the decision whether a run of the Tests workflow may publish the site to GitHub Pages.
// Every case GitHub can hand it, decided by the plain function, then the script as the workflow runs it (in
// release-check, and again in the site job just before anything is uploaded and the publish job before it deploys:
// GATE_STAGE=publish), with its
// $GITHUB_OUTPUT, messages and exit code, against a stand-in for GitHub's API. Nothing is sent to GitHub.
import { readFileSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { decide, ask, main, MOVED_ON } from "../../scripts/release-gate.mjs";

let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("FAIL " + n + "  " + JSON.stringify(x ?? null).slice(0, 800)); } };

// Made-up commit ids: OLD is an older commit of main, NEW main's newest, SIDE a commit on another branch or a fork.
const OLD = "1".repeat(40), NEW = "2".repeat(40), SIDE = "3".repeat(40);
const MAIN = "refs/heads/main";
const base = { event: "push", ref: MAIN, sha: NEW, testsResult: "success", mainSha: NEW };

// ---- merges to main
let d = decide(base);
ok("a merge whose tests passed, still main's newest: published", d.publish === true && d.level === "notice" && d.reason.includes("2222222"), d);
for (const r of ["failure", "cancelled", "skipped", "", undefined]) {
  d = decide({ ...base, testsResult: r });
  ok(`tests ${r || "with no result"}: nothing published, shown as an error that says where to look`, d.publish === false && d.level === "error" && d.reason.includes("did not pass") && d.reason.includes("test job"), d);
}
d = decide({ ...base, sha: OLD });
ok("an older run finishing after a newer merge (or an old run re-run): not published, and not an error", d.publish === false && d.level === "notice" && d.reason.includes("main has moved on to 2222222") && d.reason.includes("1111111"), d);
ok("...and it doesn't promise a newer run that this run may have cancelled: says to use Run workflow on main if none is going", d.reason.includes("if no run for it is still going, use Run workflow on main"), d.reason);
d = decide({ ...base, mainSha: "" });
ok("main's newest commit unknown (GitHub didn't answer): nothing published, an error", d.publish === false && d.level === "error" && d.reason.includes("couldn't check"), d);
d = decide({ ...base, mainSha: "not-a-sha" });
ok("a malformed answer about main counts as unknown", d.publish === false && d.level === "error", d);
d = decide({ ...base, sha: "" });
ok("no tested commit: nothing published", d.publish === false && d.level === "error" && d.reason.includes("which commit"), d);
d = decide({ ...base, sha: "main" });
ok("a branch name instead of a commit id: nothing published", d.publish === false && d.level === "error", d);
d = decide({ ...base, ref: "refs/heads/feature" });
ok("a push to another branch (the workflow doesn't publish those, but if it did): refused, red", d.publish === false && d.level === "error" && d.reason.includes("main only"), d);

// ---- pull requests, from this repository or a fork, and anything else
for (const event of ["pull_request", "pull_request_target", "workflow_run", "schedule", ""]) {
  d = decide({ ...base, event });
  ok(`${event || "no event"}: never published, even with passing tests on main's newest commit`, d.publish === false && d.level === "notice", d);
}
d = decide({ ...base, event: "pull_request", ref: "refs/pull/7/merge", sha: SIDE, mainSha: NEW });
ok("a pull request from a fork: tested only, nothing published", d.publish === false && d.reason.includes("pull requests are tested only"), d);

// ---- manual runs (Run workflow): main's newest only; no way to name another commit
const man = { ...base, event: "workflow_dispatch" };
d = decide(man);
ok("Run workflow on main, tests passed: main's newest published", d.publish === true, d);
d = decide({ ...man, sha: OLD });
ok("Run workflow on main, but main moved on while it ran: not published, says to run it again", d.publish === false && d.level === "notice" && d.reason.includes("main has moved on"), d);
d = decide({ ...man, ref: "refs/heads/feature", sha: SIDE });
ok("Run workflow on another branch (a branch's tests by hand): never published, a notice, not a failure", d.publish === false && d.level === "notice" && d.reason.includes("The tests passed") && d.reason.includes("Run workflow on main"), d);
d = decide({ ...man, ref: "refs/tags/v1", sha: OLD });
ok("Run workflow on a tag: never published", d.publish === false && d.reason.includes("main only"), d);
d = decide({ ...man, testsResult: "failure" });
ok("Run workflow whose tests failed: nothing published", d.publish === false && d.level === "error", d);
d = decide({ ...man, sha: OLD, rollback: true, compare: "behind" });
ok("no rollback any more: an older commit is never published, whatever else is passed in", d.publish === false && !/rollback/i.test(d.reason), d);
ok("the deciding code has no rollback or compare left", !/rollback|compare/i.test(readFileSync(new URL("../../scripts/release-gate.mjs", import.meta.url), "utf8")));

// ---- asking GitHub (stand-in)
const gh = (answers) => {
  const calls = [];
  const f = async (url, init) => { calls.push({ url, auth: init.headers.Authorization }); const a = answers[url.replace("https://api.example.test/repos/acme/desk/", "")];
    if (a instanceof Error) throw a; if (!a) return new Response("{}", { status: 404 }); return Response.json(a); };
  f.calls = calls; return f;
};
let f = gh({ "git/ref/heads/main": { object: { sha: NEW } } });
let a = await ask({ api: "https://api.example.test", repo: "acme/desk", token: "t0k" }, f);
ok("asks only for main's newest commit, once, with the run's token", a === NEW && f.calls.length === 1 && f.calls[0].auth === "Bearer t0k", [a, f.calls]);
a = await ask({ api: "https://api.example.test", repo: "acme/desk" }, gh({ "git/ref/heads/main": new Error("offline") }));
ok("GitHub unreachable: main unknown (which refuses), no crash", a === "");
a = await ask({ api: "https://api.example.test", repo: "acme/desk" }, gh({ "git/ref/heads/main": { object: { sha: "x" } } }));
ok("GitHub answering nonsense: main unknown", a === "");

// ---- the script as the workflow runs it
const runMain = async (env, answers) => {
  const dir = mkdtempSync(join(tmpdir(), "dd-gate-")), out = join(dir, "out"), sum = join(dir, "sum"), lines = [];
  const code = await main({ GITHUB_API_URL: "https://api.example.test", GITHUB_REPOSITORY: "acme/desk", GITHUB_TOKEN: "t0k", GITHUB_OUTPUT: out, GITHUB_STEP_SUMMARY: sum, REF: MAIN, ...env }, gh(answers), (l) => lines.push(l));
  const read = (p) => { try { return readFileSync(p, "utf8"); } catch { return ""; } };
  return { code, out: read(out), sum: read(sum), text: lines.join("\n") };
};
const MAIN_IS = (s) => ({ "git/ref/heads/main": { object: { sha: s } } });
let r = await runMain({ EVENT_NAME: "push", TESTED_SHA: NEW, TESTS_RESULT: "success" }, MAIN_IS(NEW));
ok("release-check: newest commit passed: publish=true, green, says what it publishes", r.code === 0 && r.out === "publish=true\n" && r.text.startsWith("::notice::Publishing 2222222") && r.sum.startsWith("Publishing 2222222"), r);
r = await runMain({ EVENT_NAME: "push", TESTED_SHA: OLD, TESTS_RESULT: "success" }, MAIN_IS(NEW));
ok("release-check: an older run: publish=false, still green, the summary says why", r.code === 0 && r.out === "publish=false\n" && r.sum.startsWith("Not published: main has moved on"), r);
r = await runMain({ EVENT_NAME: "push", TESTED_SHA: NEW, TESTS_RESULT: "cancelled" }, MAIN_IS(NEW));
ok("release-check: tests cancelled: publish=false, red", r.code === 1 && r.out === "publish=false\n" && r.text.startsWith("::error::"), r);
r = await runMain({ EVENT_NAME: "push", TESTED_SHA: NEW, TESTS_RESULT: "success" }, {});
ok("release-check: GitHub didn't answer: publish=false, red", r.code === 1 && r.out === "publish=false\n", r);
r = await runMain({ EVENT_NAME: "pull_request", TESTED_SHA: NEW, TESTS_RESULT: "success", REF: "refs/pull/7/merge" }, MAIN_IS(NEW));
ok("release-check: pull request: publish=false, green", r.code === 0 && r.out === "publish=false\n", r);
r = await runMain({ EVENT_NAME: "workflow_dispatch", TESTED_SHA: SIDE, TESTS_RESULT: "success", REF: "refs/heads/feature" }, MAIN_IS(NEW));
ok("release-check: Run workflow on a branch: publish=false, green (tests only)", r.code === 0 && r.out === "publish=false\n" && r.text.startsWith("::notice::"), r);
ok("the token never appears in what it prints", ![r.text, r.sum].join("").includes("t0k"));

// ---- the same script again inside the site and publish jobs (GATE_STAGE=publish): it must say yes again, or stop the job
r = await runMain({ GATE_STAGE: "publish", EVENT_NAME: "push", TESTED_SHA: NEW, TESTS_RESULT: "success" }, MAIN_IS(NEW));
ok("publish job: still main's newest: carries on (exit 0)", r.code === 0 && r.out === "publish=true\n", r);
r = await runMain({ GATE_STAGE: "publish", EVENT_NAME: "push", TESTED_SHA: OLD, TESTS_RESULT: "success" }, MAIN_IS(NEW));
ok("publish job re-run alone after main moved on (the old yes is stale): stops red before anything is uploaded, with the plain message", r.code === 1 && r.out === "publish=false\n" && r.text === "::error::" + MOVED_ON && MOVED_ON === "main has moved on since this run; use Run workflow on main", r);
r = await runMain({ GATE_STAGE: "publish", EVENT_NAME: "workflow_dispatch", TESTED_SHA: OLD, TESTS_RESULT: "success" }, MAIN_IS(NEW));
ok("publish job of a manual run, main moved on: stops red too", r.code === 1 && r.text === "::error::" + MOVED_ON, r);
r = await runMain({ GATE_STAGE: "publish", EVENT_NAME: "push", TESTED_SHA: NEW, TESTS_RESULT: "success" }, {});
ok("publish job: GitHub didn't answer: stops red (fail closed)", r.code === 1 && r.out === "publish=false\n" && r.text.startsWith("::error::"), r);
r = await runMain({ GATE_STAGE: "publish", EVENT_NAME: "workflow_dispatch", TESTED_SHA: SIDE, TESTS_RESULT: "success", REF: "refs/heads/feature" }, MAIN_IS(NEW));
ok("publish job on a branch (it can't get there, but if it did): stops red", r.code === 1, r);
r = await runMain({ GATE_STAGE: "publish", EVENT_NAME: "push", TESTED_SHA: NEW, TESTS_RESULT: "failure" }, MAIN_IS(NEW));
ok("publish job with failed tests (it can't get there, but if it did): stops red", r.code === 1, r);

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
