// supabase/migrations/0017_trash_fixes.sql as the owner uses it: it refuses to run without 0012 and changes nothing
// then; run twice it changes nothing the second time; the check in its header says false before and true after; its
// rollback (the header's block, as the owner copies it) puts trash_archive(), trash_restore() and trash_ids() back
// exactly as 0012 made them and removes its history trigger, leaving the schema exactly as before 0017; running 0012
// again on its own puts 0012's functions back until 0017 is run again (both say so). What 0017 fixes is in the suites
// named after each finding (trash_recreate_race, trash_restore_race, trash_reply_race, trash_phantom_parent,
// trash_restore_history, trash_ceo_dd006, trash_unlinked_flag) and in migration_deadlock (its lock_timeout).
import { join, basename } from "node:path";
import { startDb, skipWithoutPostgres, checker, MIGRATIONS_DIR } from "./harness.mjs";
import { pasteAsEditor, rollbackBlock, rollbackWithItsMarks, headerCheck, readText, migrationPath } from "./production-like.mjs";

skipWithoutPostgres("db/trash_fixes");
const { ok, done } = checker();
const FILE = join(MIGRATIONS_DIR, "0017_trash_fixes.sql");
const fns = (db) => JSON.stringify(db.rows(`select p.proname, p.prosrc, p.prosecdef, coalesce(array_to_string(p.proconfig, ','), '') cfg, coalesce(p.proacl::text, '') acl
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('trash_archive', 'trash_restore', 'trash_ids', 'history_restore_trash') order by 1`));
const check = (db) => { const r = pasteAsEditor(db, headerCheck(17).sql); return r.ok ? r.out.trim() : "error: " + (r.error && r.error.message); };

{ // without 0012
  const db = startDb();
  try {
    for (const f of db.migrationFiles()) if (!/00(12|17)_/.test(basename(f))) db.applyFile(f);
    const s0 = db.schemaDump(), r = db.applyFile(FILE);
    ok("without 0012: 0017 refuses, naming 0012, and changes nothing", !r.ok && /Run supabase\/migrations\/0012_archive\.sql before 0017_trash_fixes\.sql\./.test(r.error.message) && db.schemaDump() === s0, r.error);
  } finally { db.close(); }
}
{
  const db = startDb();
  try {
    for (const f of db.migrationFiles()) if (!/0017_/.test(basename(f))) { const r = db.applyFile(f); if (!r.ok) throw new Error(f + " " + r.error.message); }
    db.seedLogins();
    db.q("corpdev").count(`insert into public.deals (id, doc) values ('d1', '{"codename":"Project Alder"}'), ('d2', '{"codename":"Project Birch"}')`);
    db.q("corpdev").rows(`select public.archive_deal('d2', (select updated_at from public.deals where id = 'd2'))`);
    const s12 = db.schemaDump(), f12 = fns(db), data = db.dataDump();
    ok("the header's check, before 0017: false", check(db) === "f", check(db));
    const r1 = db.applyFile(FILE);
    ok("0017 applies (one transaction of its own, with no server warning)", r1.ok && r1.ownTransaction && !r1.warnings.length, r1.error || r1.warnings);
    ok("the header's check, after: true", check(db) === "t", check(db));
    ok("0017 keeps every row", db.dataDump() === data);
    const s17 = db.schemaDump(), f17 = fns(db);
    ok("0017 replaces only trash_archive, trash_restore and trash_ids, and adds history_restore_trash (owner-only, like 0012's)", f17 !== f12 && JSON.parse(f17).length === 4
      && JSON.parse(f17).every((f) => f.prosecdef && f.cfg === "search_path=public" && !/anon=|authenticated=|service_role=/.test(f.acl)), JSON.parse(f17).map((f) => [f.proname, f.acl]));
    ok("0017 run a second time: applies, changes nothing", db.applyFile(FILE).ok && db.schemaDump() === s17 && db.dataDump() === data);
    ok("0017 pasted as the SQL editor sends it (the whole file in one message): applies, changes nothing", pasteAsEditor(db, readText(migrationPath(17))).ok && db.schemaDump() === s17);
    // 0012 again on its own puts its own versions back; 0017 again puts the fixes back
    db.applyFile(join(MIGRATIONS_DIR, "0012_archive.sql"));
    ok("0012 run again on its own puts back 0012's three functions (so the header and README say: run 0017 again after it)", check(db) === "f");
    db.applyFile(FILE);
    // 0012 again also takes away 0018's read grant (Year in review): 0018 again after 0017 puts it back, as both headers say
    const f18 = db.migrationFiles().find((f) => /0018_/.test(basename(f))); if (f18) db.applyFile(f18);
    ok(`...and 0017 again puts the fixes back${f18 ? " (with 0018 again after it)" : ""}`, check(db) === "t" && db.schemaDump() === s17);
    // the rollback, as the owner copies it
    ok("with the lines around it, the rollback block is only a note: it runs and changes nothing", pasteAsEditor(db, rollbackWithItsMarks(17)).ok && db.schemaDump() === s17);
    const rb = pasteAsEditor(db, rollbackBlock(17));
    ok("the rollback runs as written", rb.ok, rb.error);
    ok("after the rollback the header's check says false", check(db) === "f");
    ok("the rollback puts trash_archive, trash_restore and trash_ids back exactly as 0012 made them (text, settings, grants) and removes history_restore_trash", fns(db) === f12, { now: JSON.parse(fns(db)).map((f) => f.proname) });
    ok("the rollback leaves the schema exactly as before 0017", db.schemaDump() === s12);
    ok("the rollback keeps every row", db.dataDump() === data);
    ok("0017 again after its rollback: as the first time", db.applyFile(FILE).ok && db.schemaDump() === s17);
    // if 0012 is rolled back while 0017 stays, a history line is still written (the trigger looks before it acts)
    const rb12 = pasteAsEditor(db, rollbackBlock(12));
    ok("(0012 rolled back while 0017 stays)", rb12.ok, rb12.error);
    const w = db.q("corpdev").count(`update public.deals set doc = doc || '{"stage":"LOI"}' where id = 'd1'`);
    ok("...a save is still written and logged: 0017's trigger steps aside when the trash isn't there", !w.error && w.n === 1 && db.rows(`select op from public.history where record_id = 'd1' order by id desc limit 1`)[0].op === "update", w.error);
  } finally { db.close(); }
}
done();
