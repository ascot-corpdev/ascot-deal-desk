// Fixed by supabase/migrations/0017_trash_fixes.sql (this was trash_recreate_race.pending.mjs, found by the random suite or while
// writing it); kept as a regression suite. Skipped when DB_SKIP_MIGRATIONS leaves 0017 out. What used to happen:
//
// A record written again (an insert that names its id: the page's set() upsert behind "Recreate it" and new records,
// the restore script's upserts, restore_rows()) while its move to the trash is still open ends up in the tracker AND
// in the trash:
//
//   1. Login A calls archive_deal('d1', version). Before A's request commits, a second connection sends
//      insert into deals (id, doc) values ('d1', ...) on conflict (id) do update ... (what supabase-js's upsert sends).
//   2. The upsert's trash_ids() trigger looks for 'd1' in archived_deals and finds nothing (A hasn't committed), the
//      insert then waits on the live row A is deleting, A commits, the row is gone, and the insert goes through.
//   3. 'd1' is now a row in public.deals and a row in public.archived_deals. From here:
//        - restore_archive of the entry is refused for good with DD004 (the id is in use);
//        - archive_deal of the copy in the tracker fails with a raw 23505 (archives_one_open): it can't be moved;
//        - a plain DELETE of the copy in the tracker by Corp Dev (an old page) deletes it FOR GOOD, with no trash
//          entry and no "delete" history line: trash_on_delete() and log_change() both take "its id is in
//          archived_deals" to mean "trash_archive() is moving this row", so the newer copy disappears silently.
//   The same happens to a note whose banker (or deal) is being moved, when the note is written again without that
//   banker in it; the CEO's one permitted write, a question, does it too if it is sent under the id of a note that
//   is being moved (the random suite's long run found that one: seed 1980791564).
//
// Where: trash_ids(), 0012_archive.sql lines 672 to 676: the DD006 check reads the archived tables once, before the
// write has waited for anything; the "wait, then check again" it does for a note's deal and banker (lines 683 to 697)
// is not done for the record's own id.
// Smallest fix: in trash_ids(), for an INSERT, first wait for a move of the same id that is under way, then check:
//     if tg_op = 'INSERT' then
//       execute format('select 1 from public.%I where id = $1 for key share', tg_table_name) using new.id;
//     end if;
//   placed before the DD006 test (the test's own statement then sees the archived row and refuses with DD006).
// Severity: medium. It needs a write that names an existing id inside the few milliseconds of a move (the page's own
// saves are compare-and-set updates and can't do it; "Recreate it", the restore script in place and any upsert can),
// but the result is a record that can be neither restored nor moved, and whose plain DELETE loses data with no trace.
import { startDb, skipWithoutPostgres, checker, lit, skipWithoutMigration } from "./harness.mjs";
import { connect, session, settledOrBlocked } from "./pgwire.mjs";

skipWithoutPostgres("db/trash_recreate_race");
skipWithoutMigration("db/trash_recreate_race", 17);
const { ok, done } = checker();
const db = startDb();
let conns = [];
try {
  db.applyMigrations(); db.seedLogins();
  const obs = await connect(db), A = session(await connect(db, "authenticator")), B = session(await connect(db, "authenticator"));
  conns = [obs, A.conn, B.conn];
  const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.code} ${r.error.message}`); return r; };
  const n = (sql) => db.rows(`select (${sql})::int as n`)[0].n;
  /** `move` runs and is held before its commit; `write` is sent meanwhile on a second connection; then both end. */
  async function during(move, who, write) {
    await A.begin("corpdev");
    const moved = must(await A.run(move), "the move");
    await B.begin(who);
    const pending = B.run(write);
    const st = await settledOrBlocked(pending, B.conn.pid, obs);
    await A.end("commit");
    const wrote = await pending;
    await B.end("commit");
    return { moved, wrote, waited: !st.done };
  }

  // ---------- 1. a deal saved again by upsert while it is moved to the trash ----------
  must(await A.request("corpdev", `insert into public.deals (id, doc) values ('d1', '{"codename":"Project Alder","stage":"Screening"}')`), "deal");
  const x = await during(`select public.archive_deal('d1', (select updated_at from public.deals where id = 'd1')) as r`, "corpdev2",
    `insert into public.deals (id, doc) values ('d1', '{"codename":"Project Alder","stage":"LOI"}') on conflict (id) do update set id = excluded.id, doc = excluded.doc`);
  const entry = db.rows(`select id from public.archives where kind = 'deal' and record_id = 'd1' and restored_at is null`)[0]?.id;
  ok("(the move itself succeeded, and the write waited for it)", !!entry && x.waited, x);
  ok("the deal is not in the tracker and in the trash at once", !(n(`select count(*) from public.deals where id = 'd1'`) === 1 && n(`select count(*) from public.archived_deals where id = 'd1'`) === 1));
  ok("the write that arrived during the move is refused with DD006 (the record is in the trash)", x.wrote.error?.code === "DD006", x.wrote.error || x.wrote.tag);
  const back = await A.request("corpdev", `select public.restore_archive(${lit(entry)}) as r`);
  ok("the trash entry can still be restored", !back.error, back.error);
  ok("and afterwards the deal is in the tracker once, with its history", n(`select count(*) from public.deals where id = 'd1'`) === 1 && n(`select count(*) from public.archived_deals where id = 'd1'`) === 0 && n(`select count(*) from public.history where record_id = 'd1' and op = 'restore'`) === 1);

  // ---------- 2. a banker's note written again, without the banker, while the banker is moved ----------
  must(await A.request("corpdev", `insert into public.bankers (id, doc) values ('b1', '{"name":"R. Okafor"}')`), "banker");
  must(await A.request("corpdev", `insert into public.notes (id, doc) values ('n1', '{"kind":"Call","text":"Intro call","bankerId":"b1"}')`), "note");
  const y = await during(`select public.archive_banker('b1', (select updated_at from public.bankers where id = 'b1')) as r`, "corpdev2",
    `insert into public.notes (id, doc) values ('n1', '{"kind":"Call","text":"Intro call, no banker"}') on conflict (id) do update set id = excluded.id, doc = excluded.doc`);
  ok("a note is not in the tracker and in the trash at once", !(n(`select count(*) from public.notes where id = 'n1'`) === 1 && n(`select count(*) from public.archived_notes where id = 'n1'`) === 1), y.wrote.error || y.wrote.tag);
  const eb = db.rows(`select id from public.archives where kind = 'banker' and record_id = 'b1' and restored_at is null`)[0]?.id;
  const backB = await A.request("corpdev", `select public.restore_archive(${lit(eb)}) as r`);
  ok("and the banker can still be restored with its note", !backB.error, backB.error);
} finally {
  for (const c of conns) { try { if (!c.closed && !c.busy) await c.close(); } catch { /* stopping anyway */ } }
  db.close();
}
done();
