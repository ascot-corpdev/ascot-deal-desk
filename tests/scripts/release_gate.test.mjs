// scripts/release-gate.mjs: the decision whether a run of the Tests workflow may publish the site to GitHub Pages.
// Every case GitHub can hand it, decided by the plain function, then the script as the workflow runs it (its
// $GITHUB_OUTPUT, its messages, its exit code) with a stand-in for GitHub's API. Nothing is sent to GitHub.
import { readFileSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { decide, ask, main } from "../../scripts/release-gate.mjs";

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
d = decide({ ...base, sha: OLD, rollback: true });
ok("a merge can't roll back, whatever the rollback input says", d.publish === false, d);
d = decide({ ...base, mainSha: "" });
ok("main's newest commit unknown (GitHub didn't answer): nothing published, an error", d.publish === false && d.level === "error" && d.reason.includes("couldn't check"), d);
d = decide({ ...base, mainSha: "not-a-sha" });
ok("a malformed answer about main counts as unknown", d.publish === false && d.level === "error", d);
d = decide({ ...base, sha: "" });
ok("no tested commit: nothing published", d.publish === false && d.level === "error" && d.reason.includes("which commit"), d);
d = decide({ ...base, sha: "main" });
ok("a branch name instead of a commit id: nothing published", d.publish === false && d.level === "error", d);
d = decide({ ...base, ref: "refs/heads/feature" });
ok("a push to another branch (the workflow doesn't publish those, but if it did): refused", d.publish === false && d.level === "error" && d.reason.includes("main only"), d);

// ---- pull requests, from this repository or a fork, and anything else
for (const event of ["pull_request", "pull_request_target", "workflow_run", "schedule", ""]) {
  d = decide({ ...base, event });
  ok(`${event || "no event"}: never published, even with passing tests on main's newest commit`, d.publish === false && d.level === "notice", d);
}
d = decide({ ...base, event: "pull_request", ref: "refs/pull/7/merge", sha: SIDE, mainSha: NEW });
ok("a pull request from a fork: tested only, nothing published", d.publish === false && d.reason.includes("pull requests are tested only"), d);

// ---- manual releases (Run workflow)
const man = { ...base, event: "workflow_dispatch" };
d = decide(man);
ok("manual release of main's newest: published", d.publish === true, d);
d = decide({ ...man, rollback: true });
ok("manual release of main's newest with rollback ticked: published (nothing to roll back)", d.publish === true && d.level === "notice", d);
d = decide({ ...man, sha: OLD, compare: "behind" });
ok("manual release of an older commit of main without rollback: refused, says how to go back on purpose", d.publish === false && d.level === "error" && d.reason.includes("rollback ticked"), d);
d = decide({ ...man, sha: OLD, compare: "behind", rollback: true });
ok("manual rollback to an older commit of main, ticked: published, with a warning saying so", d.publish === true && d.level === "warning" && d.reason.includes("Rolling back") && d.reason.includes("1111111"), d);
for (const compare of ["ahead", "diverged"]) {
  d = decide({ ...man, sha: SIDE, compare, rollback: true });
  ok(`manual release of a commit not on main (${compare}): refused even with rollback`, d.publish === false && d.level === "error" && d.reason.includes("isn't on main"), d);
}
d = decide({ ...man, sha: OLD, compare: "" });
ok("manual release when the comparison couldn't be made: refused", d.publish === false && d.level === "error", d);
d = decide({ ...man, sha: OLD, compare: "identical" });
ok("contradictory answers from GitHub: refused", d.publish === false && d.level === "error", d);
d = decide({ ...man, ref: "refs/heads/feature" });
ok("manual run from another branch (a branch's tests run by hand): never published, and not shown as a failure", d.publish === false && d.level === "notice" && d.reason.includes("run the workflow from main"), d);
d = decide({ ...man, ref: "refs/tags/v1", sha: OLD, compare: "behind", rollback: true });
ok("manual run from a tag: refused (rollbacks run from main, naming the commit)", d.publish === false && d.reason.includes("main only"), d);
d = decide({ ...man, testsResult: "failure", rollback: true });
ok("manual release whose tests failed: nothing published", d.publish === false && d.level === "error", d);

// ---- asking GitHub (stand-in)
const gh = (answers) => {
  const calls = [];
  const f = async (url, init) => { calls.push({ url, auth: init.headers.Authorization }); const a = answers[url.replace("https://api.example.test/repos/acme/desk/", "")];
    if (a instanceof Error) throw a; if (!a) return new Response("{}", { status: 404 }); return Response.json(a); };
  f.calls = calls; return f;
};
let f = gh({ "git/ref/heads/main": { object: { sha: NEW } } });
let a = await ask({ api: "https://api.example.test", repo: "acme/desk", token: "t0k", sha: NEW, need: false }, f);
ok("asks for main's newest commit, with the run's token", a.mainSha === NEW && a.compare === "" && f.calls.length === 1 && f.calls[0].auth === "Bearer t0k", [a, f.calls]);
f = gh({ "git/ref/heads/main": { object: { sha: NEW } }, [`compare/${NEW}...${OLD}`]: { status: "behind" } });
a = await ask({ api: "https://api.example.test", repo: "acme/desk", token: "", sha: OLD, need: true }, f);
ok("for a manual release of another commit, asks how it compares with main", a.mainSha === NEW && a.compare === "behind" && f.calls.length === 2 && f.calls[1].auth === undefined, [a, f.calls]);
f = gh({ "git/ref/heads/main": { object: { sha: NEW } } });
a = await ask({ api: "https://api.example.test", repo: "acme/desk", sha: NEW, need: true }, f);
ok("no comparison asked when the commit is main's newest", a.compare === "" && f.calls.length === 1);
a = await ask({ api: "https://api.example.test", repo: "acme/desk", sha: NEW, need: true }, gh({ "git/ref/heads/main": new Error("offline") }));
ok("GitHub unreachable: main unknown (which refuses), no crash", a.mainSha === "" && a.compare === "");

// ---- the script as the workflow runs it
const runMain = async (env, answers) => {
  const dir = mkdtempSync(join(tmpdir(), "dd-gate-")), out = join(dir, "out"), sum = join(dir, "sum"), lines = [];
  const code = await main({ GITHUB_API_URL: "https://api.example.test", GITHUB_REPOSITORY: "acme/desk", GITHUB_TOKEN: "t0k", GITHUB_OUTPUT: out, GITHUB_STEP_SUMMARY: sum, REF: MAIN, ...env }, gh(answers), (l) => lines.push(l));
  const read = (p) => { try { return readFileSync(p, "utf8"); } catch { return ""; } };
  return { code, out: read(out), sum: read(sum), text: lines.join("\n") };
};
const MAIN_IS = (s) => ({ "git/ref/heads/main": { object: { sha: s } } });
let r = await runMain({ EVENT_NAME: "push", TESTED_SHA: NEW, TESTS_RESULT: "success" }, MAIN_IS(NEW));
ok("script: newest commit passed: publish=true, green, says what it publishes", r.code === 0 && r.out === "publish=true\n" && r.text.startsWith("::notice::Publishing 2222222") && r.sum.startsWith("Publishing 2222222"), r);
r = await runMain({ EVENT_NAME: "push", TESTED_SHA: OLD, TESTS_RESULT: "success" }, MAIN_IS(NEW));
ok("script: an older run: publish=false, still green (nothing is wrong), the summary says why", r.code === 0 && r.out === "publish=false\n" && r.sum.startsWith("Not published: main has moved on"), r);
r = await runMain({ EVENT_NAME: "push", TESTED_SHA: NEW, TESTS_RESULT: "cancelled" }, MAIN_IS(NEW));
ok("script: tests cancelled: publish=false, red", r.code === 1 && r.out === "publish=false\n" && r.text.startsWith("::error::"), r);
r = await runMain({ EVENT_NAME: "workflow_dispatch", TESTED_SHA: OLD, TESTS_RESULT: "success", ROLLBACK: "false" }, { ...MAIN_IS(NEW), [`compare/${NEW}...${OLD}`]: { status: "behind" } });
ok("script: manual release of an older commit without rollback: publish=false, red", r.code === 1 && r.out === "publish=false\n", r);
r = await runMain({ EVENT_NAME: "workflow_dispatch", TESTED_SHA: OLD, TESTS_RESULT: "success", ROLLBACK: "true" }, { ...MAIN_IS(NEW), [`compare/${NEW}...${OLD}`]: { status: "behind" } });
ok("script: deliberate rollback: publish=true, a warning", r.code === 0 && r.out === "publish=true\n" && r.text.startsWith("::warning::Rolling back"), r);
r = await runMain({ EVENT_NAME: "workflow_dispatch", TESTED_SHA: SIDE, TESTS_RESULT: "success", ROLLBACK: "true" }, { ...MAIN_IS(NEW), [`compare/${NEW}...${SIDE}`]: { status: "diverged" } });
ok("script: manual release of a branch's commit: publish=false, red", r.code === 1 && r.out === "publish=false\n" && r.text.includes("isn't on main"), r);
r = await runMain({ EVENT_NAME: "push", TESTED_SHA: NEW, TESTS_RESULT: "success" }, {});
ok("script: GitHub didn't answer: publish=false, red", r.code === 1 && r.out === "publish=false\n", r);
r = await runMain({ EVENT_NAME: "pull_request", TESTED_SHA: NEW, TESTS_RESULT: "success", REF: "refs/pull/7/merge" }, MAIN_IS(NEW));
ok("script: pull request: publish=false, green, and GitHub isn't even asked", r.code === 0 && r.out === "publish=false\n", r);
ok("script: the token never appears in what it prints", ![r.text, r.sum].join("").includes("t0k"));

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
