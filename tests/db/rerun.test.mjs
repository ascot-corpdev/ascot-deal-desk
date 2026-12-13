// Re-running migrations by hand. The owner runs each file in the Supabase SQL editor, sometimes again, sometimes on its
// own; the same files build a new project in order. Each check here compares full schema dumps (tables, policies,
// grants, functions, triggers, publication) and, where there is data, full data dumps:
//   - every migration run again on its own, on a project that has them all, changes nothing (the matrix);
//   - a project left at any point in the sequence (after 0001 only, after 0004, 0005, 0009, ...) that then runs
//     everything in order ends exactly where a new project does, whether it got there with today's files or with the
//     files as they were before 0011 (tests/db/before-0011/: 0001, 0004 and 0005 as the live project ran them);
//   - a new project built in order ends exactly as one built with those earlier files does (then 0011 on top).
// Until 0011's change to 0001, 0004 and 0005, running one of them again on its own put back an older, broader policy
// that a later migration had narrowed (0009's Alert notes and alerts row, 0011's profiles and questions): the earlier
// files are run that way here too, to show what the change fixed.
import { readdirSync } from "node:fs";
import { join, basename, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { startDb, skipWithoutPostgres, checker, LOGINS, lit } from "./harness.mjs";

skipWithoutPostgres("db/rerun");
const { ok, done } = checker();
const BEFORE = join(dirname(fileURLToPath(import.meta.url)), "before-0011");
const earlier = new Set(readdirSync(BEFORE).filter((f) => f.endsWith(".sql")));

const policies = (db) => db.rows(`select tablename, policyname, cmd, roles::text, qual, with_check from pg_policies where schemaname = 'public' order by 1, 2`);
const seed = (db) => {
  db.seedLogins();
  const s = db.q("service");
  s.count(`insert into public.deals (id, doc) values ('harbor', '{"codename":"Harbor","target":"Calloway Insurance Co","stage":"LOI"}')`);
  s.count(`insert into public.bankers (id, doc) values ('b1', '{"name":"A. Chen","firm":"Northwind Holdings"}')`);
  s.count(`insert into public.notes (id, doc) values ('n1', '{"kind":"Update","text":"First call held","dealId":"harbor"}'), ('alert1', '{"kind":"Alert","dealId":"harbor","to":["ann.lee@example.test"]}')`);
  s.count(`insert into public.settings (id, doc) values ('links', '{"snl":"https://lookup.example.test"}'), ('alerts', '{"recipients":[{"name":"Ann Lee","email":"ann.lee@example.test"}]}')`);
  db.q("ceo").count(`insert into public.notes (id, doc) values ('q1', ${lit(JSON.stringify({ kind: "Question", text: "Where are we on price?", dealId: "harbor", createdAt: Date.now(), authorId: LOGINS.ceo.id, authorName: "CEO" }))})`);
};
const applyAll = (db, paths) => { for (const f of paths) { const r = db.applyFile(f); if (!r.ok) return `${basename(f)}: ${r.error.code} ${r.error.message}`; } return null; };

// ---------- the reference: a new project, every migration in order ----------
let REF, FILES, NAMES, PREF;
{
  const db = startDb();
  try {
    FILES = db.migrationFiles(); NAMES = FILES.map((f) => basename(f));
    ok("a new project: every migration applies in order", applyAll(db, FILES) === null);
    REF = db.schemaDump(); PREF = policies(db);
  } finally { db.close(); }
}
const old = (f) => (earlier.has(basename(f)) ? join(BEFORE, basename(f)) : f);
ok("the earlier copies are of files that exist (0001, 0004, 0005)", [...earlier].every((f) => NAMES.includes(f)) && earlier.size === 3, [...earlier]);

// ---------- a new project built with the earlier files, then 0011: the same as with today's ----------
{
  const db = startDb();
  try {
    ok("a new project built with the earlier 0001, 0004 and 0005: every migration applies", applyAll(db, FILES.map(old)) === null);
    ok("...and it ends exactly as a new project built with today's files (the edits change nothing on a fresh build)", db.schemaDump() === REF, firstDiff(REF, db.schemaDump()));
  } finally { db.close(); }
}

// ---------- the matrix: each migration run again on its own, on a project that has them all ----------
{
  const db = startDb();
  try {
    applyAll(db, FILES); seed(db);
    const data = db.dataDump();
    ok("the project with every migration and data in every table matches the reference", db.schemaDump() === REF);
    for (const f of FILES) {
      const r = db.applyFile(f);
      const same = db.schemaDump() === REF, kept = db.dataDump() === data;
      ok(`run again on its own: ${basename(f)} applies and changes nothing (schema, policies and rows)`, r.ok && same && kept, r.ok ? { schema: firstDiff(REF, db.schemaDump()), rowsKept: kept } : r.error);
      if (!same) applyAll(db, FILES);   // so one failure doesn't hide the next
    }
    // The defect, with the files as they were: each puts back a broader policy that a later migration narrowed.
    const ceo = db.q("ceo");
    for (const f of [...earlier].sort()) {
      db.applyFile(join(BEFORE, f));
      const diff = policies(db).filter((p, i) => JSON.stringify(p) !== JSON.stringify(PREF[i])).map((p) => `${p.tablename}: ${p.policyname}`);
      const seen = { alertNote: ceo.rows(`select id from public.notes where id = 'alert1'`).rows.length, alertsRow: ceo.rows(`select id from public.settings where id = 'alerts'`).rows.length, noProfileReads: db.q("noprofile").rows(`select id from public.profiles`).rows.length };
      const expect = { "0001_deal_desk.sql": "notes: read: any login,profiles: profiles: signed-in read", "0004_settings.sql": "settings: read: any login", "0005_ceo_questions.sql": "notes: insert: questions from any login" }[f];
      ok(`before the fix: ${f} run again on its own put back an older policy (${expect})`, diff.join(",") === expect, { diff, seen });
      applyAll(db, FILES);
      ok(`...and running every migration in order (today's files) puts it right`, db.schemaDump() === REF && db.dataDump() === data);
    }
  } finally { db.close(); }
}

// ---------- every point in the sequence, then everything in order ----------
// "with today's files": the project got to that point with the files as they are now; "with the earlier files": as
// the live project did (0001, 0004 and 0005 as they were before 0011).
for (const how of ["today's files", "the earlier files"]) {
  for (let k = 1; k <= FILES.length; k++) {
    const db = startDb();
    try {
      const prefix = FILES.slice(0, k).map(how === "today's files" ? (f) => f : old);
      const e1 = applyAll(db, prefix), e2 = applyAll(db, FILES);
      ok(`a project at ${NAMES[k - 1]} (${how}), then every migration in order: ends exactly as a new project`, !e1 && !e2 && db.schemaDump() === REF, e1 || e2 || firstDiff(REF, db.schemaDump()));
    } finally { db.close(); }
  }
}
done();

function firstDiff(a, b) {
  if (a === b) return null;
  const x = a.split("\n"), y = b.split("\n");
  for (let i = 0; i < Math.max(x.length, y.length); i++) if (x[i] !== y[i]) return { line: i + 1, before: x.slice(i, i + 3), after: y.slice(i, i + 3) };
  return null;
}
