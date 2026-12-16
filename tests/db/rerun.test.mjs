// Re-running migrations by hand. The owner runs each file in the Supabase SQL editor, sometimes again, sometimes on its
// own; the same files build a new project in order. Each check here compares full schema dumps (tables, policies,
// grants, functions, triggers, publication) and, where there is data, full data dumps:
//   - every migration run again on its own, on a project that has them all, changes nothing (the matrix);
//   - a project left at any point in the sequence (after 0001 only, after 0004, 0005, 0009, ...) that then runs
//     everything in order ends exactly where a new project does, whether it got there with today's files or with the
//     files as they were before 0011 (tests/db/before-0011/: 0001, 0003, 0004 and 0005 as the live project ran them);
//   - a new project built in order ends exactly as one built with those earlier files does.
// Until the change to those files, running one of them again on its own put back an older, broader policy that a later
// migration had narrowed (0009's Alert notes and alerts row, 0011's profiles and questions), or (0001, 0003) the plain
// stamp_update() / log_change() that 0010 replaces with versions honouring a restore's mark, silently switching
// restore provenance off. The earlier files are run that way here too: they still do it, which no edit to today's files
// can prevent (an old copy is not today's file). Running 0010 again alone does not repair it once 0012 is in place (it
// puts back 0010's versions of the functions, not 0012's, and leaves the older policies): the README's advice is to
// run 0009, 0010, 0011, 0012, 0017 and 0018 again, in that order, and that is checked here exactly as written.
import { readdirSync } from "node:fs";
import { join, basename, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { startDb, skipWithoutPostgres, checker, LOGINS, lit } from "./harness.mjs";

skipWithoutPostgres("db/rerun");
const { ok, done } = checker();
const BEFORE = join(dirname(fileURLToPath(import.meta.url)), "before-0011");
const earlier = new Set(readdirSync(BEFORE).filter((f) => f.endsWith(".sql")));

const functions = (db) => db.rows(`select p.proname, md5(p.prosrc) as src, p.prosecdef, coalesce(array_to_string(p.proconfig, ','), '') as cfg from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' order by 1`);
const policies = (db) => db.rows(`select tablename, policyname, cmd, roles::text, qual, with_check from pg_policies where schemaname = 'public' order by 1, 2`);
const seed = (db) => {
  db.seedLogins();
  const s = db.q("service");
  s.count(`insert into public.deals (id, doc) values ('harbor', '{"codename":"Harbor","target":"Calloway Insurance Co","stage":"LOI"}')`);
  s.count(`insert into public.bankers (id, doc) values ('b1', '{"name":"A. Chen","firm":"Northwind Holdings"}')`);
  s.count(`insert into public.notes (id, doc) values ('n1', '{"kind":"Update","text":"First call held","dealId":"harbor"}'), ('alert1', '{"kind":"Alert","dealId":"harbor","to":["ann.lee@example.test"]}')`);
  s.count(`insert into public.settings (id, doc) values ('links', '{"snl":"https://lookup.example.test"}'), ('alerts', '{"recipients":[{"name":"Ann Lee","email":"ann.lee@example.test"}]}')`);
  db.q("ceo").count(`insert into public.notes (id, doc) values ('q1', ${lit(JSON.stringify({ kind: "Question", text: "Where are we on price?", dealId: "harbor", createdAt: Date.now(), authorId: LOGINS.ceo.id, authorName: "CEO" }))})`);
  // records in the trash (0012): a deal with a note and a CEO question, moved by Corp Dev
  s.count(`insert into public.deals (id, doc) values ('lumen', '{"codename":"Lumen","target":"Tarrow Mutual","stage":"Screening"}')`);
  s.count(`insert into public.notes (id, doc) values ('n2', '{"kind":"Update","text":"Lumen call","dealId":"lumen"}')`);
  const r = db.q("corpdev").rows(`select public.archive_deal('lumen', (select updated_at from public.deals where id = 'lumen')) as r`);
  if (r.error || db.rows(`select count(*)::int as n from public.archived_notes`)[0].n !== 1) throw new Error("seeding the trash failed: " + JSON.stringify(r.error));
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
ok("the earlier copies are of files that exist (0001, 0003, 0004, 0005)", [...earlier].every((f) => NAMES.includes(f)) && earlier.size === 4, [...earlier]);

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
    // 0012 puts back its own versions of the functions 0017 replaces and takes away 0018's read grant (0012 is live, and
    // its SQL can't change), so 0012 run again is followed by 0017 and 0018 again, as their headers and the README say.
    const THEN = { "0012_archive.sql": ["0017_", "0018_"] };
    for (const f of FILES) {
      const r = db.applyFile(f), then = (THEN[basename(f)] || []).map((n) => FILES.find((x) => basename(x).startsWith(n))).filter(Boolean).map((x) => db.applyFile(x));
      const same = db.schemaDump() === REF, kept = db.dataDump() === data;
      ok(`run again on its own: ${basename(f)}${then.length ? " (then 0017 and 0018 again)" : ""} applies and changes nothing (schema, policies and rows)`, r.ok && then.every((x) => x.ok) && same && kept, r.ok ? { schema: firstDiff(REF, db.schemaDump()), rowsKept: kept } : r.error);
      if (!same) applyAll(db, FILES);   // so one failure doesn't hide the next
    }
    // The defect, with the files as they were: each puts back a broader policy that a later migration narrowed, or
    // (0001, 0003) the plain trigger function 0010 replaced.
    const ceo = db.q("ceo"), PFUN = functions(db);
    for (const f of [...earlier].sort()) {
      db.applyFile(join(BEFORE, f));
      const diff = policies(db).filter((p, i) => JSON.stringify(p) !== JSON.stringify(PREF[i])).map((p) => `${p.tablename}: ${p.policyname}`);
      const fdiff = functions(db).filter((p, i) => JSON.stringify(p) !== JSON.stringify(PFUN[i])).map((p) => p.proname);
      const seen = { alertNote: ceo.rows(`select id from public.notes where id = 'alert1'`).rows.length, alertsRow: ceo.rows(`select id from public.settings where id = 'alerts'`).rows.length, noProfileReads: db.q("noprofile").rows(`select id from public.profiles`).rows.length };
      const expect = { "0001_deal_desk.sql": ["notes: read: any login,profiles: profiles: signed-in read", "stamp_update"], "0003_history.sql": ["", "log_change"], "0004_settings.sql": ["settings: read: any login", ""], "0005_ceo_questions.sql": ["notes: insert: questions from any login", ""] }[f];
      ok(`an earlier copy of ${f} run again on its own still puts back the older rules (policies: ${expect[0] || "none"}; functions: ${expect[1] || "none"})`, diff.join(",") === expect[0] && fdiff.join(",") === expect[1], { diff, fdiff, seen });
      if (expect[1]) {
        // 0012 builds on 0010's version: 0010 puts back its own, 0012 then its own (0010 alone leaves the trash's lines out)
        const r10 = db.applyFile(FILES.find((x) => basename(x).startsWith("0010_"))), r12 = db.applyFile(FILES.find((x) => basename(x).startsWith("0012_"))), f17 = FILES.find((x) => basename(x).startsWith("0017_")), r17 = f17 ? db.applyFile(f17) : { ok: true }, f18 = FILES.find((x) => basename(x).startsWith("0018_")), r18 = f18 ? db.applyFile(f18) : { ok: true };
        ok(`...and running 0010, 0012, 0017 and 0018 again puts ${expect[1]}() back`, r10.ok && r12.ok && r17.ok && r18.ok && JSON.stringify(functions(db)) === JSON.stringify(PFUN), r10.error || r12.error || r17.error || r18.error);
      }
      applyAll(db, FILES);
      ok(`...and running every migration in order (today's files) puts it all right`, db.schemaDump() === REF && db.dataDump() === data);
    }
  } finally { db.close(); }
}

// ---------- the README's advice after an old copy is run again (section 5b) ----------
// "Run 0009 (if it was in use), then 0010, 0011, 0012, 0017 and 0018 again, in that order." Each earlier copy on its own, then all
// four together; each time the schema and every row must end exactly as on a project that never ran them.
{
  const db = startDb();
  try {
    applyAll(db, FILES); seed(db);
    const data = db.dataDump(), PFUN = functions(db);
    const again = ["0009_", "0010_", "0011_", "0012_", "0017_", "0018_"].map((n) => FILES.find((x) => basename(x).startsWith(n))).filter(Boolean);
    for (const set of [...[...earlier].sort().map((f) => [f]), [...earlier].sort()]) {
      for (const f of set) db.applyFile(join(BEFORE, f));
      const broken = db.schemaDump() !== REF;
      if (set.length === 1 && /^000[13]_/.test(set[0])) {
        // the reviewer's finding: 0010 again on its own puts back 0010's functions, not 0012's
        db.applyFile(again[1]);
        ok(`an earlier copy of ${set[0]}, then 0010 alone (the old advice): the trigger functions are 0010's, not 0012's, so the old advice was wrong`, JSON.stringify(functions(db)) !== JSON.stringify(PFUN));
      }
      const err = applyAll(db, again);
      ok(`an earlier copy of ${set.join(" and ")} run again, then 0009, 0010, 0011, 0012, 0017 and 0018 again in order (the README's advice): schema and rows exactly as on a project that never ran it`,
        broken && !err && db.schemaDump() === REF && db.dataDump() === data, err || firstDiff(REF, db.schemaDump()));
      if (db.schemaDump() !== REF) applyAll(db, FILES);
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
