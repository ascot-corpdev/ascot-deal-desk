#!/usr/bin/env node
// A mutation pass: would the tests notice a real bug? Each mutant in tests/tools/mutants.mjs is one deliberate change
// to product code (a file, the exact text to find, its replacement) and the suites that ought to catch it. For each
// one this script changes the file, runs those suites one at a time, puts the file back exactly as it was, and prints
// a table: "killed" (a suite failed) or "survived" (everything still passed). Nothing is committed and nothing leaves
// this machine; the suites are the ordinary ones (the in-page mock, the throwaway database in tests/db).
//
//   node tests/tools/mutate.mjs                  every mutant
//   node tests/tools/mutate.mjs perm- gate       only mutants whose id contains one of these words
//   node tests/tools/mutate.mjs --check          change nothing: check every mutant's text is in its file exactly once
//   node tests/tools/mutate.mjs --list           the mutants, one line each
// Options: --json <file> (results as JSON; default tests/out/mutation-results.json), --no-baseline (don't first run
// each suite once unchanged), --no-confirm (count a suite's first failure; by default a failing suite is run a second
// time and counts only if it fails again, which is what tests/run.mjs reports as FAILED), --all-suites (run every
// listed suite even after one has failed), --timeout <seconds> for one run of one suite (default 600, as run.mjs).
// Set DENO_BIN and POSTGREST_BIN as for npm test: a suite that skips itself is reported as not run, never as a pass.
//
// Exit code 1 when a mutant survives that isn't marked `equivalent` in the list (a gap in the tests), when a mutant's
// text is no longer in its file (the list needs updating), or when a suite fails before anything was changed.
//
// Safety: a file is changed only while its suites run. Its original bytes are kept in memory and in tests/out/ (not
// committed); they are written back after the suites, on Ctrl-C, on an error, and, if this process was killed outright,
// by the next run before it does anything else. Run one pass at a time, and nothing else that reads the product files
// (npm test, a deploy) while it runs.
import { spawn, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync, mkdirSync, unlinkSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { MUTANTS } from "./mutants.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = join(here, "..", "..");
const OUT = join(here, "..", "out");
const HELD = join(OUT, "mutation-held");   // the original of the file being changed, while it is changed
const argv = process.argv.slice(2);
const flag = (f) => argv.includes(f);
const value = (f, d) => { const i = argv.indexOf(f); return i > -1 ? argv[i + 1] : d; };
const VALUED = ["--json", "--timeout"];
const words = argv.filter((a, i) => !a.startsWith("--") && !VALUED.includes(argv[i - 1]));
const TIMEOUT = Number(value("--timeout", 600)) * 1000;
const deno = process.env.DENO_BIN || "deno";
const sha = (s) => createHash("sha256").update(s).digest("hex");
const count = (text, find) => (find ? text.split(find).length - 1 : 0);

// ---------- the list itself ----------
const problems = [];   // [mutant id, what is wrong]
const seen = new Set();
for (const m of MUTANTS) {
  const bad = (what) => problems.push([m.id || "", `mutant ${m.id || "(no id)"}: ${what}`]);
  if (!m.id || seen.has(m.id)) bad("needs an id of its own");
  seen.add(m.id);
  for (const k of ["area", "file", "what", "find", "suites"]) if (!m[k] || (k === "suites" && !m[k].length)) bad(`"${k}" is missing`);
  if (typeof m.replace !== "string") bad('"replace" must be text (it may be empty)');
  if (m.find === m.replace) bad("the replacement is the same as the text");
  if (m.file && !existsSync(join(ROOT, m.file))) { bad(`${m.file} doesn't exist`); continue; }
  if (m.file && typeof m.find === "string") { const n = count(readFileSync(join(ROOT, m.file), "utf8"), m.find); if (n !== 1) bad(`its text is in ${m.file} ${n} times (it must be there exactly once)`); }
  for (const s of m.suites || []) if (!existsSync(join(ROOT, "tests", s.split("|")[0]))) bad(`no suite tests/${s}`);
}
const picked = MUTANTS.filter((m) => !words.length || words.some((w) => m.id.includes(w)));

if (flag("--list")) {
  for (const m of picked) console.log(`${m.id.padEnd(34)} ${m.area.padEnd(12)} ${m.file}\n${" ".repeat(35)}${m.what}${m.equivalent ? "\n" + " ".repeat(35) + "equivalent: " + m.equivalent : ""}`);
  console.log(`\n${picked.length} of ${MUTANTS.length} mutants.`);
  process.exit(0);
}
// --check looks at the whole list; a pass stops only for a problem in a mutant it was asked to run
const stale = flag("--check") ? problems : problems.filter(([id]) => picked.some((m) => m.id === id) || !id);
if (flag("--check") || stale.length) {
  for (const [, p] of stale) console.log("STALE " + p);
  console.log(stale.length ? `\n${stale.length} problem${stale.length === 1 ? "" : "s"} in tests/tools/mutants.mjs: update the list to match the code.` : `${MUTANTS.length} mutants: each one's text is in its file exactly once, and every suite it names exists.`);
  process.exit(stale.length ? 1 : 0);
}

// ---------- putting files back ----------
mkdirSync(OUT, { recursive: true });
/** A run that was killed outright left its file changed: put it back before anything else. */
function recover() {
  if (!existsSync(HELD)) return;
  for (const f of readdirSync(HELD)) {
    if (!f.endsWith(".json")) continue;
    const h = JSON.parse(readFileSync(join(HELD, f), "utf8"));
    let alive = false; try { alive = !!h.pid && h.pid !== process.pid && (process.kill(h.pid, 0), true); } catch { /* that pass is gone */ }
    if (alive) { console.log(`Another pass is running (process ${h.pid}, mutant ${h.id} applied to ${h.file}). One at a time: wait for it, or stop it first.`); process.exit(1); }
    writeFileSync(join(ROOT, h.file), Buffer.from(h.original, "base64"));
    unlinkSync(join(HELD, f));
    console.log(`Put ${h.file} back as it was (an earlier pass was stopped while mutant ${h.id} was applied).`);
  }
}
recover();
let held = null;   // {id, file, original (Buffer), note}
function putBack() {
  if (!held) return;
  writeFileSync(join(ROOT, held.file), held.original);
  try { unlinkSync(held.note); } catch { /* already gone */ }
  held = null;
}
let running = null;   // the child running now
function stopChild() { if (running && running.pid) { try { process.kill(-running.pid, "SIGKILL"); } catch { /* gone */ } } }
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(sig, () => { stopChild(); putBack(); console.log(`\nStopped (${sig}). Every file is back as it was.`); process.exit(130); });
process.on("uncaughtException", (e) => { stopChild(); putBack(); console.error(e); process.exit(1); });
process.on("exit", putBack);

// ---------- running one suite ----------
/** {status: "passed" | "failed" | "timeout" | "skipped", seconds, summary, fails: the first failing checks} */
/** A suite may carry settings after a "|": "db/archive.test.mjs|DB_SKIP_MIGRATIONS=0017" runs it with that variable set
    (here: as on a project without 0017, for a mutant in code that 0017 replaces). */
function runSuite(suite, limit = TIMEOUT) {
  return new Promise((resolve) => {
    const [name, ...sets] = suite.split("|"), env = { ...process.env };
    for (const kv of sets) { const i = kv.indexOf("="); env[kv.slice(0, i)] = kv.slice(i + 1); }
    const file = join(ROOT, "tests", name), isDeno = name.endsWith(".ts");
    const [cmd, args] = isDeno ? [deno, ["run", "-A", "--node-modules-dir=none", file]] : [process.execPath, [file]];
    const t0 = Date.now();
    const p = spawn(cmd, args, { cwd: ROOT, env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
    running = p;
    let out = "", timedOut = false;
    const take = (c) => { if (out.length < 4e6) out += c; };
    p.stdout.on("data", take); p.stderr.on("data", take);
    // the whole process group, so a browser or a database a suite started goes with it
    const timer = setTimeout(() => { timedOut = true; try { process.kill(-p.pid, "SIGTERM"); } catch { /* gone */ } setTimeout(() => { try { process.kill(-p.pid, "SIGKILL"); } catch { /* gone */ } }, 5000); }, limit);
    p.on("error", (e) => { out += String(e); });
    p.on("close", (code) => {
      clearTimeout(timer); running = null;
      const all = out.match(/(\d+) passed, (\d+) failed/g), summary = all ? all[all.length - 1] : "";
      const fails = out.split("\n").filter((l) => /^FAIL\b/.test(l.trim())).map((l) => l.trim().slice(0, 240));
      const lastLines = out.trim().split("\n").slice(-3).map((l) => l.slice(0, 240));
      const skipped = code === 0 && !summary && /skipped \(/.test(out);
      resolve({ status: timedOut ? "timeout" : skipped ? "skipped" : code === 0 ? "passed" : "failed", seconds: Math.round((Date.now() - t0) / 100) / 10, summary, nFails: fails.length, fails: fails.slice(0, 3), tail: fails.length ? [] : lastLines });
    });
  });
}

// ---------- the pass ----------
const startedAt = new Date().toISOString();
const results = [];
const baseline = {};
const suitesUsed = [...new Set(picked.flatMap((m) => m.suites))];
console.log(`${picked.length} mutant${picked.length === 1 ? "" : "s"}, ${suitesUsed.length} suite${suitesUsed.length === 1 ? "" : "s"}.`);
if (!flag("--no-baseline")) {
  console.log("\nFirst each suite once, unchanged:");
  let bad = 0;
  for (const s of suitesUsed) {
    let r = await runSuite(s);
    if (r.status === "failed" && !flag("--no-confirm")) r = await runSuite(s);   // as run.mjs: a second go before calling it failed
    baseline[s] = r;
    console.log(`  ${s.padEnd(42)} ${r.status}${r.summary ? ` (${r.summary})` : ""}, ${r.seconds}s`);
    if (r.status === "failed" || r.status === "timeout") { bad++; for (const f of [...r.fails, ...r.tail]) console.log("      " + f); }
  }
  if (bad) { console.log(`\n${bad} suite${bad === 1 ? "" : "s"} failed with nothing changed, so a failure under a mutant would mean nothing. Fix that first.`); process.exit(1); }
}

console.log("");
for (const [i, m] of picked.entries()) {
  const path = join(ROOT, m.file), original = readFileSync(path);
  const text = original.toString("utf8");
  const res = { id: m.id, area: m.area, file: m.file, what: m.what, suites: [], verdict: "survived", by: "", equivalent: m.equivalent || "" };
  mkdirSync(HELD, { recursive: true });
  const note = join(HELD, m.id.replace(/[^\w.-]/g, "_") + ".json");
  writeFileSync(note, JSON.stringify({ id: m.id, file: m.file, pid: process.pid, original: original.toString("base64") }));
  held = { id: m.id, file: m.file, original, note };
  try {
    writeFileSync(path, text.replace(m.find, () => m.replace));
    const limit = m.timeout ? m.timeout * 1000 : TIMEOUT;
    for (const s of m.suites) {
      let r = await runSuite(s, limit), second = null;
      if (r.status === "failed" && !flag("--no-confirm")) { second = await runSuite(s, limit); }
      const failedTwice = r.status === "failed" && (flag("--no-confirm") || second.status !== "passed");
      const one = { suite: s, status: r.status, seconds: Math.round((r.seconds + (second ? second.seconds : 0)) * 10) / 10, summary: r.summary, nFails: r.nFails, fails: r.fails, tail: r.tail };
      if (r.status === "failed" && !failedTwice) one.status = "failed once, then passed";
      res.suites.push(one);
      if (failedTwice || r.status === "timeout") {
        res.verdict = "killed"; res.by = s;
        res.how = r.status === "timeout" ? `stopped after ${limit / 1000}s without finishing (unchanged, it takes ${baseline[s] ? baseline[s].seconds + "s" : "far less"})` : (r.fails[0] || r.tail.join(" | ") || "the suite stopped with an error");
        res.nFails = r.nFails;
        if (!flag("--all-suites")) break;
      }
    }
    if (res.verdict !== "killed" && res.suites.every((x) => x.status === "skipped")) res.verdict = "not run";
    // survived, but one of its suites skipped itself: say so, since that suite might have noticed
    else if (res.verdict !== "killed") res.notRun = res.suites.filter((x) => x.status === "skipped").map((x) => x.suite);
  } finally {
    putBack();
  }
  if (sha(readFileSync(path)) !== sha(original)) throw new Error(`${m.file} was not put back exactly: stop and run git checkout -- ${m.file}`);
  results.push(res);
  const mark = res.verdict === "killed" ? "killed  " : res.verdict === "not run" ? "NOT RUN " : m.equivalent ? "survived (equivalent)" : "SURVIVED";
  console.log(`[${String(i + 1).padStart(3)}/${picked.length}] ${m.id.padEnd(34)} ${mark}${res.by ? ` by ${res.by}${res.nFails ? ` (${res.nFails} check${res.nFails === 1 ? "" : "s"})` : ""}` : ""}  ${res.suites.map((x) => `${x.suite.replace(/\.test\.(c|m)js$|_test\.ts$/, "")} ${x.seconds}s`).join(", ")}`);
  if (res.how) console.log(`          ${res.how.slice(0, 200)}`);
  if (res.notRun && res.notRun.length) console.log(`          not run (it skipped itself): ${res.notRun.join(", ")}`);
  for (const x of res.suites) if (x.status === "failed once, then passed") console.log(`          ${x.suite} failed once and passed when run again: not counted as noticing it (${x.fails[0] || ""})`);
  writeFileSync(value("--json", join(OUT, "mutation-results.json")), JSON.stringify({ startedAt, finishedAt: new Date().toISOString(), baseline, results }, null, 1));
}

// ---------- the table ----------
const w = (s, n) => String(s).length > n ? String(s).slice(0, n - 1) + "…" : String(s).padEnd(n);
console.log("\n" + [w("mutant", 34), w("file", 30), w("change", 62), w("suites run", 44), "result"].join(" | "));
for (const r of results) {
  const short = (s) => s.replace(/\.test\.(c|m)js$|_test\.ts$/, "");
  console.log([w(r.id, 34), w(r.file.replace(/^supabase\/migrations\/|^scripts\/|^\.github\/workflows\/|^supabase\/functions\//, ""), 30), w(r.what, 62), w(r.suites.map((x) => short(x.suite)).join(", "), 44),
    r.verdict === "killed" ? `killed by ${short(r.by)}` : r.verdict === "not run" ? "NOT RUN (its suites skipped themselves)" : r.equivalent ? "survived (equivalent)" : "SURVIVED"].join(" | "));
}
const ran = results.filter((r) => r.verdict !== "not run"), killed = ran.filter((r) => r.verdict === "killed");
const survived = ran.filter((r) => r.verdict === "survived"), gaps = survived.filter((r) => !r.equivalent), equiv = survived.filter((r) => r.equivalent);
const wrongEquiv = killed.filter((r) => r.equivalent);
const pct = (a, b) => (b ? (100 * a / b).toFixed(1) + "%" : "n/a");
console.log(`\nBy area:`);
for (const a of [...new Set(results.map((r) => r.area))]) { const x = ran.filter((r) => r.area === a); console.log(`  ${a.padEnd(14)} ${x.filter((r) => r.verdict === "killed").length} of ${x.length} killed`); }
console.log(`\n${killed.length} of ${ran.length} killed (${pct(killed.length, ran.length)}); ${survived.length} survived: ${equiv.length} marked equivalent (behaviour unchanged), ${gaps.length} not.`);
console.log(`Leaving the equivalent ones out: ${killed.length} of ${ran.length - equiv.length} (${pct(killed.length, ran.length - equiv.length)}).`);
if (results.length - ran.length) console.log(`${results.length - ran.length} not run: their suites skipped themselves (PostgreSQL, DENO_BIN or POSTGREST_BIN missing).`);
for (const r of gaps) console.log(`  SURVIVED ${r.id}: ${r.what}`);
for (const r of wrongEquiv) console.log(`  NOTE ${r.id} is marked equivalent but ${r.by} failed with it: remove the mark.`);
console.log(`Results: ${value("--json", join(OUT, "mutation-results.json"))}`);
const dirty = spawnSync("git", ["status", "--porcelain", "--", ...new Set(picked.map((m) => m.file))], { cwd: ROOT, encoding: "utf8" }).stdout.trim();
if (dirty) console.log(`\nThese files differ from the last commit (they did before the pass, too, if you had changes of your own):\n${dirty}`);
process.exit(gaps.length || results.length - ran.length ? 1 : 0);
