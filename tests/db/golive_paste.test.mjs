// A file pasted half. Each of 0010 to 0013 cut off at the end of a line, and in the middle of a line (so inside a
// statement, a function body, a quoted string or the header's notes), sent both ways: the whole text as one message,
// as the SQL editor sends a paste, and statement by statement, as psql does. On a project where that file has not
// run yet, with data. Whatever the cut, nothing may change: not the schema, not a row. Many cut pastes show no error
// at all (the cut fell between two statements, or in the header), which is why the README's checklist says to run
// the status check after every file; here that check must still say false.
//
// By default a random sample of cuts for each file, from a seed that is printed with any failure:
//   GOLIVE_SEED=12345 node tests/db/golive_paste.test.mjs      the same cuts again
//   GOLIVE_LONG=1 node tests/db/golive_paste.test.mjs          every line of every file (about six minutes)
//
// Then the beginning missing (the text from some line to the end, which a selection in the editor, or a copy that
// started too low, would send). Unlike a cut at the end, this CAN leave part of a file in place, because the file's
// own "begin" is what makes it one transaction: pinned here for the two starts that matter (NOTE checks), with what
// stops working, that the status check says false, and that pasting the whole file again puts everything right.
import { startDb, skipWithoutPostgres, checker } from "./harness.mjs";
import { buildOldProject, fillProductionLike, pasteAsEditor, migrationPath, readText, fingerprint, goLiveStatus } from "./production-like.mjs";
import { behaviours, changed } from "./golive-lib.mjs";

skipWithoutPostgres("db/golive_paste");
const { ok, done } = checker();
const LONG = process.env.GOLIVE_LONG === "1", PER_FILE = 28;
const SEED = process.env.GOLIVE_SEED ? Number(process.env.GOLIVE_SEED) : Math.floor(Math.random() * 2 ** 31);
if (!Number.isFinite(SEED)) throw new Error("GOLIVE_SEED must be a number");
function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const R = rng(SEED), FILES = [10, 11, 12, 13], text = (n) => readText(migrationPath(n));
const again = `to see it again: GOLIVE_SEED=${SEED} node tests/db/golive_paste.test.mjs`;
const row = (db, n) => { const s = goLiveStatus(db); return s.ok ? s.rows["00" + n] : "error: " + s.error.message; };

const db = startDb();
try {
  buildOldProject(db, { with0009: true });
  const made = fillProductionLike(db, { scale: 0.1, alerts: true }), deal = made.tracker.deals[3].id;
  let tried = 0, silent = 0;
  for (const n of FILES) {
    const full = text(n), lines = full.split("\n"), last = lines.map((l) => l.trim()).lastIndexOf("commit;");
    // every strict prefix that stops before the final commit: after line k, or half way through line k + 1
    const all = []; for (let k = 1; k <= last; k++) { all.push([k, false]); if (lines[k] && lines[k].length > 3) all.push([k, true]); }
    const body = lines.findIndex((l) => l.trim() === "begin;" && lines[lines.indexOf(l) - 1]?.startsWith("-- One transaction"));
    let cuts = all;
    if (!LONG) {
      // always: the line after begin, a cut just before the commit, and one inside the first function; the rest at random
      const must = [[body + 1, false], [last, false], [lines.findIndex((l, i) => i > body && /^as \$\$/.test(l)) + 2, true]].filter(([k]) => k > 0 && k <= last);
      cuts = [...must]; while (cuts.length < PER_FILE) cuts.push(all[Math.floor(R() * all.length)]);
    }
    const f0 = fingerprint(db), bad = [], kinds = {};
    for (const [k, mid] of cuts) {
      const part = lines.slice(0, k).join("\n") + "\n" + (mid ? lines[k].slice(0, Math.ceil(lines[k].length / 2)) : "");
      for (const how of ["one message", "statement by statement"]) {
        const r = how === "one message" ? pasteAsEditor(db, part) : db.psql(part, { user: "postgres" });
        tried++; if (r.ok) silent++;
        kinds[r.ok ? "no error" : r.error.code] = (kinds[r.ok ? "no error" : r.error.code] || 0) + 1;
        if (fingerprint(db) !== f0) { bad.push(`cut ${mid ? "inside line " + (k + 1) : "after line " + k}, sent as ${how}: ${r.ok ? "no error" : r.error.code + " " + r.error.message}`); break; }
      }
      if (bad.length) break;
    }
    ok(`00${n} cut short at ${LONG ? "every line" : cuts.length + " places"} (${cuts.length * 2} pastes; seed ${SEED}): nothing changed, schema or rows, whatever the cut`, bad.length === 0, { bad, again });
    ok(`00${n} cut short: the status check still says this file is not in place`, row(db, n) === false, { status: row(db, n), again });
    ok(`00${n} cut short: some cuts show no error at all (which is why the checklist says to run the status check)`, kinds["no error"] > 0 || !LONG && cuts.length < 10, kinds);
    const whole = pasteAsEditor(db, full);
    ok(`00${n} then pasted whole: applies, and the status check says so`, whole.ok && row(db, n) === true, whole.error);
  }
  console.log(`# ${tried} cut pastes tried (seed ${SEED}), ${silent} of them with no error shown`);
} finally { db.close(); }

// ================= the beginning missing =================
const db2 = startDb();
try {
  buildOldProject(db2, { with0009: true });
  const made = fillProductionLike(db2, { scale: 0.1, alerts: true }), deal = made.tracker.deals[3].id;
  const B0 = behaviours(db2, deal);
  const clean = (n) => { const d = startDb(); try { buildOldProject(d, { with0009: true }); d.seedLogins(); for (const m of FILES.filter((x) => x <= n)) pasteAsEditor(d, text(m)); return fingerprint(d).split(" | ")[0]; } finally { d.close(); } };
  for (const [n, from, what] of [[10, "-- ---------- the two triggers honour the mark", "its tables"], [12, "create or replace function public.stamp_update()", "its tables and guard"]]) {
    const lines = text(n).split("\n"), top = lines.findIndex((l) => l.startsWith("-- One transaction")), k = lines.findIndex((l, i) => i > top && l.startsWith(from));   // in the file's body, not its header
    const r = pasteAsEditor(db2, lines.slice(k).join("\n"));
    ok(`NOTE: 00${n} pasted from line ${k + 1} to its end (without ${what}): no error, only a warning that there is no transaction, and part of the file is in place`, r.ok && r.warnings.some((w) => /no transaction in progress/.test(w)), [r.error, r.warnings]);
    const B = behaviours(db2, deal), broke = changed(B0, B);
    ok(`NOTE: ...and then nobody can add anything: the CEO's question, a new deal and a new note are all refused, the functions pointing at tables that are not there (42P01)`, ["the CEO asks a question (the page's payload)", "Corp Dev adds a deal", "Corp Dev adds a note"].every((x) => B[x] === "42P01"), broke);
    ok(`00${n} with its beginning missing: the status check says the file is not in place`, row(db2, n) === false, goLiveStatus(db2).rows);
    const whole = pasteAsEditor(db2, text(n));
    ok(`00${n} with its beginning missing, then pasted whole: exactly as a clean run (schema), and everyone can do again what they could`, whole.ok && !whole.warnings.length && fingerprint(db2).split(" | ")[0] === clean(n) && changed(B0, behaviours(db2, deal)).length === 0 && row(db2, n) === true, [whole.error, changed(B0, behaviours(db2, deal))]);
    if (n === 10) { const x = pasteAsEditor(db2, text(11)); if (!x.ok) throw new Error(x.error.message); }
  }
} finally { db2.close(); }
done();
