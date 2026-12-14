// tests/run.mjs and Deno: on a developer's machine without Deno the function suites are skipped with a line saying so,
// but in the GitHub workflow (REQUIRE_DENO_TESTS=1) a Deno that doesn't start fails the run, so the site is never
// published after a run that quietly left out the Supabase function suites. Runs tests/run.mjs on one function suite
// with a Deno that isn't there; nothing else runs.
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("FAIL " + n + "  " + JSON.stringify(x ?? null).slice(0, 800)); } };
const run = (env) => { const r = spawnSync(process.execPath, [join(ROOT, "tests/run.mjs"), "kensho_test"], { cwd: ROOT, encoding: "utf8", timeout: 60_000, env: { PATH: process.env.PATH, HOME: process.env.HOME, DENO_BIN: "/nonexistent/deno", ...env } }); return { code: r.status, out: r.stdout + r.stderr }; };

let r = run({});
ok("no Deno, not required: the function suite is skipped with a line saying so, and the run passes", r.code === 0 && /functions\/kensho_test\.ts\s+skipped \(Deno not installed\)/.test(r.out), r);
r = run({ REQUIRE_DENO_TESTS: "1" });
ok("no Deno, REQUIRE_DENO_TESTS=1: the suite fails and says why, and the run fails", r.code === 1 && /functions\/kensho_test\.ts\s+FAILED \(Deno didn't start, and REQUIRE_DENO_TESTS=1 says the function suites must run\)/.test(r.out) && /1 suite failed/.test(r.out), r);
r = run({ REQUIRE_DENO_TESTS: "0" });
ok("REQUIRE_DENO_TESTS other than 1: as not required", r.code === 0 && /skipped \(Deno not installed\)/.test(r.out), r);
const y = readFileSync(join(ROOT, ".github/workflows/tests.yml"), "utf8");
ok("the workflow requires both the database and the function suites", /REQUIRE_DB_TESTS: "1"\n\s+REQUIRE_DENO_TESTS: "1"\n\s+run: npm test\n/.test(y));

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
