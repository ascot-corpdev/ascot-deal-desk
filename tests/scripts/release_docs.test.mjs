// What the README tells the owner about publishing must match what the workflow does (review findings H1 to H3, M1,
// M2, M6 and L2): no rollback input, the revert route, the re-run behaviour, the "main only" environment rule as a
// required numbered step, deleting old runs of the removed Pages workflow, how long the tests take, and the delay
// before the version line shows a new publish. Reads README.md section 4 as written.
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("FAIL " + n + "  " + JSON.stringify(x ?? null).slice(0, 600)); } };
const readme = readFileSync(join(ROOT, "README.md"), "utf8");
const s4 = readme.slice(readme.indexOf("### 4. GitHub Pages"), readme.indexOf("### 4a."));

ok("no rollback box or commit to fill in is described", !/rollback|Commit to test and publish|leave the boxes empty/i.test(s4));
ok("going back is a Revert of the merged pull request, with what to click, tested like any merge", /\*\*Revert\*\*/.test(s4) && /Pull requests > Closed/.test(s4) && /tested and published like any merge/.test(s4));
ok("after a revert, the change stays out until it is merged again", /stays out until it is merged again/.test(s4));
ok("Re-run: an old run (or its publish step alone) never brings an old version back, and the message is named", /main has moved on since this run; use Run workflow on main/.test(s4) && !/That is also what happens if someone clicks \*\*Re-run\*\*/.test(s4));
ok("no claim that nothing else can ever be published", !/nothing else can ever be published/i.test(readme));

// M1: the environment rule is a required, numbered step of switching to this way of publishing, with why
const golive = s4.slice(s4.indexOf("**Switching to publishing after the tests"), s4.indexOf("**What happens when you merge"));
ok("a numbered list for switching to publishing after the tests exists, before what a merge does", golive.length > 50, s4.slice(0, 400));
const envStep = (golive.match(/^\d+\. .*github-pages.*$/m) || [""])[0];
ok("M1: 'only main may deploy' to github-pages is one of its numbered steps, required, with one sentence of why", /^\d+\. \*\*Required:\*\*/.test(envStep) && /Settings > Environments > github-pages > Deployment branches/.test(envStep) && /`main`/.test(envStep) && /because|so that/.test(envStep), envStep);
ok("...and the setup list no longer calls it merely recommended", !/Recommended: \*\*Settings > Environments > github-pages/.test(s4));

// M2: old runs of the removed workflow
const m2 = (golive.match(/^\d+\. .*Deploy site to GitHub Pages.*$/m) || [""])[0];
ok("M2: old runs of the removed 'Deploy site to GitHub Pages' workflow: don't re-run them, how to delete them, as a precaution", /precaution/i.test(m2) && /Re-run/.test(m2) && /Delete workflow run/.test(m2), m2);

// M6 (README part): the tests' full time
ok("the tests' full time is given (about 20 to 25 minutes), not 'a few minutes longer'", /about 20 to 25 minutes/.test(s4) && !/a few minutes longer/.test(s4));

// L2: the version line can lag a publish; how to check without signing in
ok("L2: the version line can take up to ten minutes to show a new publish, and config.js shows it without signing in", /up to 10 minutes/.test(s4) && /config\.js/.test(s4) && /without signing in/.test(s4));

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
