// docs/repository-visibility.md (review findings M6 and L3): what a public repository going private would change.
// Reads the file as written and checks it covers what the review found missing, gives today's GitHub wording, no
// longer marks as unverified what GitHub's documentation answers, and says nothing specific about the repository's
// history (it is itself public).
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("FAIL " + n + "  " + JSON.stringify(x ?? null).slice(0, 600)); } };
const raw = readFileSync(join(ROOT, "docs/repository-visibility.md"), "utf8");
const doc = raw.split(/\n\s*\n/).map((p) => p.replace(/\s+/g, " ")).join("\n\n");   // paragraphs, each on one line
const para = (re) => doc.split(/\n\s*\n/).filter((p) => re.test(p));

ok("smaller runners in private repositories (2 CPUs instead of 4), and what that means for the 70-minute limit", para(/2 CPUs/).some((p) => /4 CPUs/.test(p) && /70/.test(p) && /time limit|limit/.test(p) && /\[GitHub docs\]/.test(p)));
ok("a used-up allowance also stops the daily keepalive, and Supabase's free project then pauses", para(/keepalive/i).some((p) => /allowance/.test(p) && /paus/.test(p)));
ok("on a free plan, every merge after the switch would end red at publish", para(/red/).some((p) => /free plan/i.test(p) && /publish/.test(p) && /every merge/.test(p)));
ok("the way back: Actions history and logs become visible to everyone", /Actions history and logs will be visible to everyone/.test(doc));
ok("GitHub rounds each job up to a whole minute: answered, not 'not verified'", para(/whole minute/).some((p) => /\[GitHub docs\]/.test(p) && !/not verified/.test(p)));
ok("deployment branches in private repositories on Pro or Team: answered", para(/[Dd]eployment branches/).some((p) => /Pro or Team/.test(p) && /\[GitHub docs\]/.test(p) && !/not verified/.test(p.slice(p.search(/[Dd]eployment branches/), p.search(/[Dd]eployment branches/) + 300))));
ok("environment rules come back when it is made public again: answered", para(/back to public|public again/).some((p) => /protection rules/.test(p) && /\[GitHub docs\]/.test(p)) && !/come back by themselves \*\*\[not verified\]/.test(doc));
ok("artifacts: today's wording ('Read access to the repository is required'), not the old quotation", /Read access to the repository is required/.test(doc) && !/people who are signed into GitHub and have read access/.test(doc));
ok("nothing specific about the repository's history: no fixture, addresses or history rewriting", !/fixture|email address|real-looking|rewrit|filter-repo|clear cached/i.test(doc));
ok("one neutral sentence: making it private doesn't withdraw what is already public", /does not withdraw anything that has already been public/.test(doc));
ok("README step numbers it refers to exist", !/section 4, step 4\)/.test(doc) || /^4\. /m.test(readFileSync(join(ROOT, "README.md"), "utf8")));

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
