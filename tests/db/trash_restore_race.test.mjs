// Fixed by supabase/migrations/0017_trash_fixes.sql (this was trash_restore_race.pending.mjs, found by the random suite or while
// writing it); kept as a regression suite. Skipped when DB_SKIP_MIGRATIONS leaves 0017 out. What used to happen:
//
// Two restores at the same moment (two Corp Dev logins, or one clicking Restore on two rows) when a note is on both a
// deal and a banker and both are in the trash:
//
//   1. THE NOTE IS LOST. The note is held by the banker's entry (the banker was moved first). Login A restores the
//      deal; before A's request commits, login B restores the banker. B's restore sees the deal's entry as still in
//      the trash (A hasn't committed), hands the note to it, and waits at the foreign-key check on that entry until A
//      commits. A's restore never saw the note in its entry, so it doesn't bring it back; it marks the entry restored.
//      B then finishes. Both answers say "restored"; B's says the note was "kept in the trash" with the deal. The deal
//      and the banker are both back in the tracker, and the note is in public.archived_notes under an entry that is
//      already restored: not in the tracker, and no restore will ever bring it back (restoring that entry again
//      answers "already restored"). The page's trash view drops entries that have restored_at set (read in
//      web/index.html, the archives load in the trash view; not run here), so it would not show the note either.
//      Either order one after the other brings the note back.
//
//   2. THE COUNTS ARE WRONG. Two bankers' restores each hand a note to the same deal's entry. The second's update of
//      that entry's counts waits for the first, then counts with the view it had before the first committed: the entry
//      says one note fewer than it holds (the trash view's "what went with it" is wrong; the restore still brings both
//      notes back).
//
// Where: trash_restore(), 0012_archive.sql lines 513 to 530: the "handed" update reads public.archives (o.restored_at
// is null) without locking the receiving entries, and the counts update that follows recounts under a snapshot taken
// before the other restore committed.
// Smallest fix: lock the entries that would receive notes before handing anything over, in id order, e.g. just before
// the "with handed as" statement:
//     perform 1 from public.archives o
//      where o.restored_at is null and o.id <> e.id
//        and exists (select 1 from public.archived_notes n where n.archive_id = e.id
//                     and ((o.kind = 'deal' and o.record_id = n.doc->>'dealId') or (o.kind = 'banker' and o.record_id = n.doc->>'bankerId')))
//      order by o.id for update;
// A restore of a receiving entry that is under way is then waited for, the statements after it see its result (the
// entry is restored, so nothing is handed to it and the note comes back with this restore), and two restores handing
// to one entry count one after the other. (Two restores that each hold a note for the other could then deadlock; the
// database ends one of them with an error and nothing is lost.)
// Severity: high for case 1 (silent loss of a note, with both requests reporting success), though it needs two
// restores inside the same few milliseconds; low for case 2.
import { startDb, skipWithoutPostgres, checker, lit, skipWithoutMigration } from "./harness.mjs";
import { connect, session, settledOrBlocked } from "./pgwire.mjs";

skipWithoutPostgres("db/trash_restore_race");
skipWithoutMigration("db/trash_restore_race", 17);
const { ok, done } = checker();
const db = startDb();
let conns = [];
try {
  db.applyMigrations(); db.seedLogins();
  const obs = await connect(db), A = session(await connect(db, "authenticator")), B = session(await connect(db, "authenticator"));
  conns = [obs, A.conn, B.conn];
  const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.code} ${r.error.message}`); return r; };
  const one = (sql) => db.rows(sql)[0];
  const move = async (kind, id) => JSON.parse(must(await A.request("corpdev", `select public.archive_${kind}(${lit(id)}, (select updated_at from public.${kind}s where id = ${lit(id)})) as r`), `move ${id}`).rows[0].r).archive_id;
  /** One login restores entry e1 and is held before its commit; another restores e2 meanwhile; then both end. */
  async function bothRestore(e1, e2) {
    await A.begin("corpdev2");
    const r1 = await A.run(`select public.restore_archive(${lit(e1)}) as r`);
    await B.begin("corpdev");
    const pending = B.run(`select public.restore_archive(${lit(e2)}) as r`);
    const st = await settledOrBlocked(pending, B.conn.pid, obs);
    await A.end("commit");
    const r2 = await pending;
    await B.end("commit");
    return { r1, r2, waited: !st.done };
  }

  // ---------- 1. the note is lost ----------
  must(await A.request("corpdev", `insert into public.deals (id, doc) values ('d1', '{"codename":"Project Alder","bankerIds":["b1"]}')`), "deal");
  must(await A.request("corpdev", `insert into public.bankers (id, doc) values ('b1', '{"name":"R. Okafor","firm":"Westmere Partners"}')`), "banker");
  must(await A.request("corpdev", `insert into public.notes (id, doc) values ('n1', '{"kind":"Call","text":"Intro call","dealId":"d1","bankerId":"b1"}')`), "note");
  const eb = await move("banker", "b1"), ed = await move("deal", "d1");
  ok("(the note went to the trash with the banker, which was moved first)", one(`select archive_id from public.archived_notes where id = 'n1'`).archive_id === eb);
  const x = await bothRestore(ed, eb);
  ok("both restores succeed", !x.r1.error && !x.r2.error, [x.r1.error, x.r2.error]);
  ok("the deal and the banker are back in the tracker", one(`select (select count(*) from public.deals where id = 'd1')::int + (select count(*) from public.bankers where id = 'b1')::int as n`).n === 2);
  ok("the note on both is back in the tracker too (both of its records are)", one(`select count(*)::int as n from public.notes where id = 'n1'`).n === 1, db.rows(`select n.id, n.archive_id, a.restored_at from public.archived_notes n join public.archives a on a.id = n.archive_id`));
  ok("nothing is held by a trash entry that was already restored", one(`select count(*)::int as n from public.archived_notes n join public.archives a on a.id = n.archive_id where a.restored_at is not null`).n === 0);

  // ---------- 2. the receiving entry's counts ----------
  must(await A.request("corpdev", `insert into public.deals (id, doc) values ('d2', '{"codename":"Project Birch","bankerIds":["b2","b3"]}')`), "deal");
  must(await A.request("corpdev", `insert into public.bankers (id, doc) values ('b2', '{"name":"T. Varga"}'), ('b3', '{"name":"Ann Lee"}')`), "bankers");
  must(await A.request("corpdev", `insert into public.notes (id, doc) values ('n2', '{"kind":"Call","text":"With Varga","dealId":"d2","bankerId":"b2"}'), ('n3', '{"kind":"Call","text":"With Lee","dealId":"d2","bankerId":"b3"}')`), "notes");
  const e2 = await move("banker", "b2"), e3 = await move("banker", "b3"), ed2 = await move("deal", "d2");
  const y = await bothRestore(e2, e3);
  ok("two bankers restored at the same moment, each leaving a note with the deal's entry: both succeed", !y.r1.error && !y.r2.error, [y.r1.error, y.r2.error]);
  const held = one(`select count(*)::int as n from public.archived_notes where archive_id = ${lit(ed2)}`).n, says = one(`select (counts->>'allNotes')::int as n from public.archives where id = ${lit(ed2)}`).n;
  ok("the deal's entry holds both notes", held === 2, held);
  ok("and its counts say so", says === held, { says, holds: held });
} finally {
  for (const c of conns) { try { if (!c.closed && !c.busy) await c.close(); } catch { /* stopping anyway */ } }
  db.close();
}
done();
