// Fixed by supabase/migrations/0017_trash_fixes.sql (this was trash_phantom_parent.pending.mjs, found by the random suite or while
// writing it); kept as a regression suite. Skipped when DB_SKIP_MIGRATIONS leaves 0017 out. What used to happen:
//
// "No note in the tracker points at a deal or banker in the trash" rests on a row lock: a note's write takes a
// key-share lock on its deal and banker rows (trash_ids), a restore does the same for the notes it brings back
// (trash_restore), and a move to the trash locks the record's row. A row that does not exist cannot be locked. So:
//
//   1. A note is added for deal id 'd1' while no such deal exists (nothing refuses that: the id is not in the trash),
//      and its request is still open. On another connection the deal 'd1' is created, and then moved to the trash
//      (the move can't see the note: it isn't committed). The note's request commits.
//      Result: the note is in the tracker and points at a deal that is in the trash.
//   2. The same with a restore: a banker's entry holds a note whose dealId names a deal that doesn't exist. While the
//      restore is open, that deal is created and moved to the trash. The note comes back into the tracker pointing at
//      a deal in the trash; one after the other, it would have stayed in the trash with the deal (or gone with it).
//
// Where: trash_ids(), 0012_archive.sql lines 684 to 697, and trash_restore(), lines 511 and 512: "perform 1 from
// public.deals d where d.id = parent for key share" finds no row and so holds nothing.
// A fix, if wanted: lock the id, not the row. E.g. pg_advisory_xact_lock_shared(hashtext('deals:' || parent)) wherever
// those key-share locks are taken, and pg_advisory_xact_lock(hashtext('deals:' || p_id)) in trash_archive() before it
// moves the notes (the same for bankers); the move then waits for the note's request and takes the note with it.
// Severity: very low. It needs three requests inside one moment and a note that names a deal which doesn't exist
// (a deal deleted for good and made again under its old id, or an import), and nothing is lost: the note is simply
// visible while its deal is in the trash, and stays where it is when the deal is restored. Reported because it is the
// one way found to break the rule with every request succeeding.
import { startDb, skipWithoutPostgres, checker, lit, skipWithoutMigration } from "./harness.mjs";
import { connect, session } from "./pgwire.mjs";

skipWithoutPostgres("db/trash_phantom_parent");
skipWithoutMigration("db/trash_phantom_parent", 17);
const { ok, done } = checker();
const db = startDb();
let conns = [];
try {
  db.applyMigrations(); db.seedLogins();
  const A = session(await connect(db, "authenticator")), B = session(await connect(db, "authenticator"));
  conns = [A.conn, B.conn];
  const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.code} ${r.error.message}`); return r; };
  const pointing = () => db.rows(`select n.id from public.notes n join public.archived_deals a on a.id = n.doc->>'dealId' order by 1`).map((r) => r.id);
  /** Creates deal `id`, then deletes it as an old copy of the page would (to the trash), each its own request. The
   *  delete is sent and not waited for: with 0017 it waits for the first connection's request (which holds the deal's
   *  id), so the first is ended and then the delete's answer is read (endA). */
  const makeAndTrash = async (id, endA) => {
    must(await B.request("corpdev2", `insert into public.deals (id, doc) values (${lit(id)}, '{"codename":"Project Alder"}')`), "create");
    const del = B.request("corpdev2", `delete from public.deals where id = ${lit(id)}`);
    await new Promise((r) => setTimeout(r, 400));
    await endA();
    must(await del, "an old page's delete");
  };

  // ---------- 1. a note added for a deal that isn't there yet ----------
  await A.begin("corpdev");
  must(await A.run(`insert into public.notes (id, doc) values ('n1', '{"kind":"Update","text":"Early note","dealId":"d1"}')`), "the note");
  await makeAndTrash("d1", () => A.end("commit"));
  ok("a note added while its deal is created and moved to the trash does not end up in the tracker pointing at the trashed deal", !pointing().includes("n1"), pointing());

  // ---------- 2. a restore bringing back a note whose deal isn't there yet ----------
  must(await B.request("corpdev2", `insert into public.bankers (id, doc) values ('b2', '{"name":"T. Varga"}')`), "banker");
  must(await B.request("corpdev2", `insert into public.notes (id, doc) values ('n2', '{"kind":"Call","text":"With Varga","dealId":"d2","bankerId":"b2"}')`), "note");
  const entry = JSON.parse(must(await B.request("corpdev2", `select public.archive_banker('b2', (select updated_at from public.bankers where id = 'b2')) as r`), "move b2").rows[0].r).archive_id;
  await A.begin("corpdev");
  must(await A.run(`select public.restore_archive(${lit(entry)})`), "the restore");
  await makeAndTrash("d2", () => A.end("commit"));
  ok("a note restored while its deal is created and moved to the trash does not end up in the tracker pointing at the trashed deal", !pointing().includes("n2"), pointing());
} finally {
  for (const c of conns) { try { if (!c.closed && !c.busy) await c.close(); } catch { /* stopping anyway */ } }
  db.close();
}
done();
