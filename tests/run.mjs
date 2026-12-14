// Runs every test suite and prints one summary. Exit code 1 if anything fails.
//   npm test              all suites
//   npm test -- comps qa  only suites whose file name contains "comps" or "qa"
// Web suites (tests/web/*.test.cjs) drive web/index.html in Chromium against an in-memory Supabase stand-in
// (tests/web/mock-supabase.js); nothing touches the live database. Function suites (tests/functions/*.ts) run the
// Supabase Edge Functions under Deno against fake Kensho and Resend APIs; they are skipped if Deno isn't installed,
// unless REQUIRE_DENO_TESTS=1 (the GitHub workflow sets it), when that fails the run instead.
// Worker suites (tests/worker/*.test.mjs) run the Cloudflare Worker under Node with made-up Access keys.
// Database suites (tests/db/*.test.mjs) apply supabase/migrations/ to a throwaway local PostgreSQL with stand-ins for
// Supabase (tests/db/harness.mjs) and check every role's permissions; skipped if PostgreSQL isn't installed, unless
// REQUIRE_DB_TESTS=1 (the GitHub workflow sets it), when a missing PostgreSQL fails the run instead.
// Screenshots, board packs and calendar files land in tests/out/ (not committed).
import { spawnSync } from "node:child_process";
import { readdirSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { findPgBin, dbTestsRequired } from "./db/harness.mjs";

const here = dirname(fileURLToPath(import.meta.url));
mkdirSync(join(here, "out"), { recursive: true });
const only = process.argv.slice(2);
const pick = (f) => !only.length || only.some((o) => f.includes(o));
const deno = process.env.DENO_BIN || "deno";
const hasDeno = spawnSync(deno, ["--version"], { stdio: "ignore" }).status === 0;
// REQUIRE_DENO_TESTS=1 (the GitHub workflow sets it): a Deno that doesn't start fails the function suites instead of
// skipping them, so a run that left them out can't go on to publish the site.
const needDeno = process.env.REQUIRE_DENO_TESTS === "1";
const pgBin = findPgBin(), hasPg = !!pgBin, needPg = dbTestsRequired();

const suites = [
  ...readdirSync(join(here, "functions")).filter((f) => f.endsWith(".ts")).filter(pick).map((f) => ({ name: "functions/" + f, cmd: deno, args: ["run", "-A", "--node-modules-dir=none", join(here, "functions", f)], deno: true })),
  ...readdirSync(join(here, "web")).filter((f) => f.endsWith(".test.cjs")).filter(pick).map((f) => ({ name: "web/" + f, cmd: process.execPath, args: [join(here, "web", f)] })),
  ...readdirSync(join(here, "scripts")).filter((f) => f.endsWith(".test.mjs")).filter(pick).map((f) => ({ name: "scripts/" + f, cmd: process.execPath, args: [join(here, "scripts", f)] })),
  // The Cloudflare Worker (worker/index.js), run under Node with stand-ins for its static files and outside calls.
  ...readdirSync(join(here, "worker")).filter((f) => f.endsWith(".test.mjs")).filter(pick).map((f) => ({ name: "worker/" + f, cmd: process.execPath, args: [join(here, "worker", f)] })),
  // The migrations and row-level security on a throwaway PostgreSQL (tests/db/harness.mjs); never a real database.
  ...readdirSync(join(here, "db")).filter((f) => f.endsWith(".test.mjs")).filter((f) => pick("db/" + f)).map((f) => ({ name: "db/" + f, cmd: process.execPath, args: [join(here, "db", f)], pg: true })),
];

let failed = 0, passed = 0, dbSuites = 0, dbChecks = 0, dbNoRest = 0;
// The suites that need a real PostgREST (POSTGREST_BIN) say so in one line and pass without it, even with
// REQUIRE_DB_TESTS=1 (it asks for PostgreSQL, which the workflow installs, not PostgREST, which it doesn't).
const NO_POSTGREST = /: skipped \(set POSTGREST_BIN/;
const rows = [];
for (const s of suites) {
  if (s.deno && !hasDeno && needDeno) { failed++; rows.push([s.name, "FAILED (Deno didn't start, and REQUIRE_DENO_TESTS=1 says the function suites must run)"]); continue; }
  if (s.deno && !hasDeno) { rows.push([s.name, "skipped (Deno not installed)"]); continue; }
  if (s.pg && !hasPg && needPg) { failed++; rows.push([s.name, "FAILED (PostgreSQL not found, and REQUIRE_DB_TESTS=1 says the database tests must run)"]); continue; }
  if (s.pg && !hasPg) { rows.push([s.name, "skipped (PostgreSQL not found; set PG_BIN)"]); continue; }
  // Browser suites wait on timers, so a slow machine can trip one; run a failing suite a second time before reporting it.
  let r, tries = 0;
  do { r = spawnSync(s.cmd, s.args, { encoding: "utf8", cwd: join(here, ".."), timeout: 10 * 60_000 }); tries++; }
  while (r.status !== 0 && tries < 2 && !s.deno);
  const out = (r.stdout || "") + (r.stderr || "");
  const m = out.match(/(\d+) passed, (\d+) failed/g);
  const last = m ? m[m.length - 1].match(/(\d+) passed, (\d+) failed/) : null;
  passed += last ? +last[1] : 0;
  let noRest = s.pg && r.status === 0 && NO_POSTGREST.test(out);
  // POSTGREST_BIN set (as the workflow sets it after checking the download) but the suite couldn't use it: a failure.
  const restMissing = noRest && !!String(process.env.POSTGREST_BIN || "").trim();
  if (restMissing) { noRest = false; r = { ...r, status: 1 }; }
  if (noRest) dbNoRest++;
  else if (s.pg) { dbSuites++; dbChecks += last ? +last[1] : 0; }
  if (noRest) rows.push([s.name, "skipped (PostgREST not found; set POSTGREST_BIN)"]);
  else if (r.status !== 0) {
    failed++;
    rows.push([s.name, restMissing ? "FAILED (POSTGREST_BIN is set, but no PostgREST is there)" : `FAILED${last ? ` (${last[1]} passed, ${last[2]} failed)` : ""}`]);
    console.log(`\n--- ${s.name} ---\n` + out.split("\n").filter((l) => /FAIL|Error|error|at /.test(l)).slice(0, 40).join("\n"));
  } else rows.push([s.name, `ok, ${last ? last[1] : "?"} checks${tries > 1 ? " (passed on retry)" : ""}`]);
}
const w = Math.max(...rows.map((r) => r[0].length));
console.log("\n" + rows.map(([n, v]) => n.padEnd(w + 2) + v).join("\n"));
const nDb = suites.filter((s) => s.pg).length;
if (nDb) {
  const pgVersion = hasPg ? (spawnSync(join(pgBin, "postgres"), ["--version"], { encoding: "utf8" }).stdout || "").trim() : "";
  console.log(`\nDatabase tests: ${hasPg ? `${dbSuites} of ${nDb} suite${nDb === 1 ? "" : "s"} ran${dbNoRest ? `, ${dbNoRest} skipped for want of PostgREST (POSTGREST_BIN not set)` : ""}, ${dbChecks} checks passed, on ${pgVersion || "PostgreSQL"} (${pgBin})` : `${nDb} suite${nDb === 1 ? "" : "s"} ${needPg ? "FAILED: PostgreSQL not found and REQUIRE_DB_TESTS=1" : "skipped: PostgreSQL not found"}`}.`);
}
console.log(`\n${passed} checks passed; ${failed} suite${failed === 1 ? "" : "s"} failed.`);
process.exit(failed ? 1 : 0);
