// supabase/migrations/0018_review_reads_trash.sql as the owner uses it: it refuses to run without 0012 and changes
// nothing then; run twice it changes nothing the second time; the check in its header (and row 7 of the README's status
// check) says false before and true after; its rollback (the header's block, as the owner copies it) leaves the project
// exactly as after 0017; running 0012 again on its own takes the read away until 0018 is run again. What the read
// allows, login by login, is in permissions.test.mjs and permission-matrix.mjs; the trash round trip with and without it
// in archive, trash_integrity and postgrest_trash (DB_SKIP_MIGRATIONS=18 runs them as on a project without it).
import { join, basename } from "node:path";
import { startDb, skipWithoutPostgres, skipWithoutMigration, checker, MIGRATIONS_DIR } from "./harness.mjs";
import { pasteAsEditor, rollbackBlock, rollbackWithItsMarks, headerCheck, readText, migrationPath, goLiveStatus } from "./production-like.mjs";

skipWithoutPostgres("db/review_trash");
skipWithoutMigration("db/review_trash", 18);
const { ok, done } = checker();
const FILE = join(MIGRATIONS_DIR, "0018_review_reads_trash.sql");
const check = (db) => { const r = pasteAsEditor(db, headerCheck(18).sql); return r.ok ? r.out.trim() : "error: " + (r.error && r.error.message); };
const ids = (db, who) => { const r = db.q(who).rows(`select id from public.archived_deals order by id`); return r.error ? "error " + r.error.code : r.rows.map((x) => x.id).join(","); };

{ // without 0012
  const db = startDb();
  try {
    for (const f of db.migrationFiles()) if (!/00(12|14|17|18)_/.test(basename(f))) db.applyFile(f);
    const s0 = db.schemaDump(), r = db.applyFile(FILE);
    ok("without 0012: 0018 refuses, naming 0012, and changes nothing", !r.ok && /Run supabase\/migrations\/0012_archive\.sql before 0018_review_reads_trash\.sql\./.test(r.error.message) && db.schemaDump() === s0, r.error);
    const p = pasteAsEditor(db, readText(migrationPath(18)));
    ok("...and pasted as the SQL editor sends it: the same refusal, nothing changed", !p.ok && /before 0018_review_reads_trash\.sql/.test(p.error.message) && db.schemaDump() === s0, p.error);
  } finally { db.close(); }
}
{
  const db = startDb();
  try {
    // the project as it is after 0017 (every file but this one), with a deal in the trash
    for (const f of db.migrationFiles()) if (!/0018_/.test(basename(f))) { const r = db.applyFile(f); if (!r.ok) throw new Error(f + " " + r.error.message); }
    db.seedLogins();
    db.q("corpdev").count(`insert into public.deals (id, doc) values ('d1', '{"codename":"Project Alder"}'), ('d2', '{"codename":"Project Birch","notForReview":true}')`);
    db.q("corpdev").rows(`select public.archive_deal('d2', (select updated_at from public.deals where id = 'd2'))`);
    const s17 = db.schemaDump(), data = db.dataDump();
    ok("the header's check, before 0018: false; the README's status check, row 7: false", check(db) === "f" && goLiveStatus(db).rows?.["0018"] === false, [check(db), goLiveStatus(db).rows]);
    ok("before 0018: Corp Dev can't read the trashed deals (no grant), as 0012 left it", ids(db, "corpdev") === "error 42501");
    const r1 = db.applyFile(FILE);
    ok("0018 applies (one transaction of its own, with no server warning)", r1.ok && r1.ownTransaction && !r1.warnings.length, r1.error || r1.warnings);
    ok("the header's check, after: true; the README's status check, row 7: true", check(db) === "t" && goLiveStatus(db).rows?.["0018"] === true, [check(db), goLiveStatus(db).rows]);
    ok("0018 keeps every row (it moves, restores and writes nothing)", db.dataDump() === data);
    ok("after 0018: Corp Dev reads the trashed deal, its document as it was (notForReview included)", ids(db, "corpdev") === "d2" && db.q("corpdev").rows(`select doc->>'notForReview' as f from public.archived_deals where id = 'd2'`).rows[0].f === "true");
    ok("after 0018: the CEO and a login with no profile read none; anon is refused", ids(db, "ceo") === "" && ids(db, "noprofile") === "" && ids(db, "anon") === "error 42501");
    const s18 = db.schemaDump();
    ok("0018 run a second time: applies, changes nothing", db.applyFile(FILE).ok && db.schemaDump() === s18 && db.dataDump() === data);
    ok("0018 pasted as the SQL editor sends it (the whole file in one message): applies, changes nothing", pasteAsEditor(db, readText(migrationPath(18))).ok && db.schemaDump() === s18);
    // 0012 again on its own takes the read away (0012 is live; its SQL can't change); 0017 and 0018 again put everything back
    db.applyFile(join(MIGRATIONS_DIR, "0012_archive.sql"));
    ok("0012 run again on its own takes the read away (so the header and README say: run 0017 and 0018 again after it)", check(db) === "f" && ids(db, "corpdev") === "error 42501");
    for (const f of db.migrationFiles()) if (/00(17|18)_/.test(basename(f))) db.applyFile(f);
    ok("...and 0017 then 0018 again put everything back exactly", check(db) === "t" && db.schemaDump() === s18 && db.dataDump() === data);
    // the rollback, as the owner copies it
    ok("with the lines around it, the rollback block is only a note: it runs and changes nothing", pasteAsEditor(db, rollbackWithItsMarks(18)).ok && db.schemaDump() === s18);
    const rb = pasteAsEditor(db, rollbackBlock(18));
    ok("the rollback runs as written, with no warning", rb.ok && !rb.warnings.length, rb.error || rb.warnings);
    ok("after the rollback the header's check says false", check(db) === "f");
    ok("the rollback leaves the schema exactly as after 0017 (no policy, no grant, 0012's table as it was)", db.schemaDump() === s17);
    ok("the rollback keeps every row", db.dataDump() === data);
    ok("after the rollback Corp Dev can't read the trashed deals again (no grant)", ids(db, "corpdev") === "error 42501");
    const rb2 = pasteAsEditor(db, rollbackBlock(18));
    ok("the rollback run a second time: runs, changes nothing", rb2.ok && db.schemaDump() === s17, rb2.error);
    ok("0018 again after its rollback: as the first time", db.applyFile(FILE).ok && db.schemaDump() === s18);
    // the trash still works with 0018 in place: a move and a restore round trip, Corp Dev's read following it
    const v = db.rows(`select updated_at from public.deals where id = 'd1'`)[0].updated_at;
    const mv = db.q("corpdev").rows(`select public.archive_deal('d1', '${v}') as r`);
    ok("with 0018: Move to trash still works, and Corp Dev reads the moved deal straight away", !mv.error && ids(db, "corpdev") === "d1,d2", mv.error);
    const back = db.q("corpdev").rows(`select public.restore_archive(${"'" + mv.rows[0].r.archive_id + "'"}) as r`);
    ok("...and Restore puts it back: it leaves archived_deals, the tracker has it again", !back.error && ids(db, "corpdev") === "d2" && db.rows(`select count(*)::int n from public.deals where id = 'd1'`)[0].n === 1, back.error);
    // rolled back after 0012's rollback (newest first was not followed): still runs, with nothing to do
    for (const n of [17, 14]) { const r = pasteAsEditor(db, rollbackBlock(n)); if (!r.ok) throw new Error(`rollback ${n}: ${r.error.message}`); }
    const r12 = pasteAsEditor(db, rollbackBlock(12));
    ok("0012 rolled back while 0018 is in place: runs (dropping the table takes 0018's policy with it)", r12.ok, r12.error);
    const late = pasteAsEditor(db, rollbackBlock(18));
    ok("...and 0018's rollback afterwards still runs without an error, with nothing left to do", late.ok, late.error);
  } finally { db.close(); }
}
done();
