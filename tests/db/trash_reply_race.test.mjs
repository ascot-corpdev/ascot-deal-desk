// Fixed by supabase/migrations/0017_trash_fixes.sql (this was trash_reply_race.pending.mjs, found by the random suite or while
// writing it); kept as a regression suite. Skipped when DB_SKIP_MIGRATIONS leaves 0017 out. What used to happen:
//
// A move to the trash takes "every note on the deal, and any reply to one of them". When a note LEAVES the deal at
// the same moment as the deal is moved, a reply to it that is not itself on the deal still goes to the trash with the
// deal, though the note it replies to did not:
//
//   A question q1 is on deal d1; r1 replies to it (replyTo q1) and has no dealId of its own (or another deal's).
//   One connection takes q1 off d1 and is held before its commit: it moves q1 to deal d2, or deletes it, or moves
//   q1's banker to the trash (which takes q1 with the banker). A second connection calls archive_deal('d1').
//   The archive's one DELETE statement decides what to take from the notes as they were when it began (q1 on d1,
//   so r1 as a reply to it), waits for q1's row, finds q1 gone from the deal and leaves it, and takes r1 all the same.
//   Result: q1 is in the tracker on d2 (or deleted, or in the banker's entry) and r1 is in d1's trash entry, counted
//   as one of d1's notes. Either order one after the other gives something else: r1 stays in the tracker (q1 left
//   first), or q1 and r1 both go with d1.
//   The same for a note whose replyTo is its own id: moved to deal d2 as d1 goes to the trash, it is taken to d1's
//   trash entry with d2 already written on it (the random suite's long run found that one: seed 1964188508).
//
// Where: trash_archive(), 0012_archive.sql lines 419 to 425: "n.doc->>'replyTo' in (select q.id from public.notes q
// where q.doc->>'dealId' = p_id)" is answered from the statement's snapshot, while each note's own row is looked at
// again after a wait.
// Smallest fix: take the deal's own notes first, then the replies to the notes that were actually taken:
//     with moved as (delete from public.notes n where n.doc->>'dealId' = p_id returning n.*) insert ... returning id
//     then: delete from public.notes n where n.doc->>'replyTo' in (select a.id from public.archived_notes a where a.archive_id = aid) ...
// Severity: low. Nothing is lost (r1 comes back when d1 is restored), and it needs a reply that isn't on its
// question's deal, which the page never writes (postQuestion always sends the deal's id); a note written by a script
// or an import could be.
import { startDb, skipWithoutPostgres, checker, skipWithoutMigration } from "./harness.mjs";
import { connect, session, settledOrBlocked } from "./pgwire.mjs";

skipWithoutPostgres("db/trash_reply_race");
skipWithoutMigration("db/trash_reply_race", 17);
const { ok, done } = checker();
const db = startDb();
let conns = [];
try {
  db.applyMigrations(); db.seedLogins();
  const obs = await connect(db), A = session(await connect(db, "authenticator")), B = session(await connect(db, "authenticator"));
  conns = [obs, A.conn, B.conn];
  const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.code} ${r.error.message}`); return r; };
  const where = (id) => db.rows(`select case when exists (select 1 from public.notes where id = '${id}') then 'tracker' when exists (select 1 from public.archived_notes where id = '${id}') then 'trash' else 'gone' end as w`)[0].w;
  must(await A.request("corpdev", `insert into public.deals (id, doc) values ('d2', '{"codename":"Project Birch"}')`), "d2");
  let i = 0;
  /** q<i> on a new deal with a reply that has no deal of its own; `leave` takes the question off the deal and is held
   *  before its commit while the deal is moved to the trash. Returns where the question and the reply ended up. */
  async function race(leave) {
    const d = `c${++i}`, q = `q${i}`, r = `r${i}`, b = `k${i}`;
    must(await A.request("corpdev", `insert into public.deals (id, doc) values ('${d}', '{"codename":"Project Cedar"}')`), "deal");
    must(await A.request("corpdev", `insert into public.bankers (id, doc) values ('${b}', '{"name":"T. Varga"}')`), "banker");
    must(await A.request("corpdev", `insert into public.notes (id, doc) values ('${q}', '{"kind":"Question","text":"Where are we?","dealId":"${d}","bankerId":"${b}"}')`), "question");
    must(await A.request("corpdev", `insert into public.notes (id, doc) values ('${r}', '{"kind":"Answer","text":"Close.","replyTo":"${q}"}')`), "reply");
    await A.begin("corpdev");
    must(await A.run(leave({ d, q, b })), "the question leaving the deal");
    await B.begin("corpdev2");
    const pending = B.run(`select public.archive_deal('${d}', (select updated_at from public.deals where id = '${d}')) as r`);
    await settledOrBlocked(pending, B.conn.pid, obs);
    await A.end("commit");
    must(await pending, "the move");
    await B.end("commit");
    return { question: where(q), reply: where(r), counted: db.rows(`select (counts->>'allNotes')::int as n from public.archives where record_id = '${d}' and restored_at is null`)[0].n };
  }
  let x = await race(({ q }) => `update public.notes set doc = doc || '{"dealId":"d2"}' where id = '${q}'`);
  ok("a question moved to another deal as its deal goes to the trash: the question stays in the tracker, and so does the reply to it", x.question === "tracker" && x.reply === "tracker" && x.counted === 0, x);
  x = await race(({ q }) => `delete from public.notes where id = '${q}'`);
  ok("a question deleted as its deal goes to the trash: the reply to it is not taken to the trash on its own", x.question === "gone" && x.reply === "tracker" && x.counted === 0, x);
  x = await race(({ b }) => `select public.archive_banker('${b}', (select updated_at from public.bankers where id = '${b}'))`);
  ok("a question taken to the trash with its banker as its deal goes too: the reply to it stays in the tracker, as when the banker goes first", x.question === "trash" && x.reply === "tracker" && x.counted === 0, x);

  // a note that "replies" to itself, moved to another deal as its own deal goes to the trash
  must(await A.request("corpdev", `insert into public.deals (id, doc) values ('c9', '{"codename":"Project Dogwood"}')`), "deal");
  must(await A.request("corpdev", `insert into public.notes (id, doc) values ('s1', '{"kind":"Answer","text":"To myself","dealId":"c9","replyTo":"s1"}')`), "note");
  await A.begin("corpdev");
  must(await A.run(`update public.notes set doc = doc || '{"dealId":"d2"}' where id = 's1'`), "the note moving to d2");
  await B.begin("corpdev2");
  const pending = B.run(`select public.archive_deal('c9', (select updated_at from public.deals where id = 'c9')) as r`);
  await settledOrBlocked(pending, B.conn.pid, obs);
  await A.end("commit");
  must(await pending, "the move");
  await B.end("commit");
  ok("a note that replies to itself and has just moved to another deal stays in the tracker on that deal", where("s1") === "tracker", { s1: where("s1"), dealOnIt: db.rows(`select doc->>'dealId' as d from public.notes where id = 's1' union all select doc->>'dealId' from public.archived_notes where id = 's1'`)[0]?.d });
} finally {
  for (const c of conns) { try { if (!c.closed && !c.busy) await c.close(); } catch { /* stopping anyway */ } }
  db.close();
}
done();
