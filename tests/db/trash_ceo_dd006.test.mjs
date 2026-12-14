// Fixed by supabase/migrations/0017_trash_fixes.sql (this was trash_ceo_dd006.pending.mjs, found by the random suite or while
// writing it); kept as a regression suite. Skipped when DB_SKIP_MIGRATIONS leaves 0017 out. What used to happen:
//
// The CEO, and a login with no profile, are told a record is in the trash. 0012's header: "The CEO never sees the
// trash or anything in it, through any route."
//
//   As the CEO (or as a login whose access was removed, until its token runs out):
//     insert into public.deals (id, doc) values ('<an id that is in the trash>', '{}')
//   answers DD006 "This record is in the trash. Restore it from the trash instead." The same insert with an id that
//   was never used, or that was deleted for good, answers 42501 (row-level security), as before 0012. The same for
//   bankers and for notes. So either login can ask the database, id by id, "is this in the trash?", and the wording
//   names the trash and tells a login that can never restore anything to restore it.
//
// Where: trash_ids(), 0012_archive.sql lines 672 to 676. A BEFORE INSERT trigger runs before the row-level security
// check of the new row, for every signed-in login, and its message is written for Corp Dev. (DD005 on the lines below
// is worded for both: "This deal is no longer in the tracker", which archive.test.mjs checks for the CEO.)
// Smallest fix: say "trash" only to a caller that can act on it (Corp Dev; and the service key and the SQL editor,
// for which auth.uid() is null). For anyone else: on deals and bankers, return new and let row-level security refuse
// the row as it always did; on notes (where the CEO's question could otherwise be written under a trashed note's id)
// keep refusing, worded like DD005, e.g. "This note can't be saved, so nothing was added."
// Severity: low. No content leaks; only "this id is in the trash", to a login that knew the id.
import { startDb, skipWithoutPostgres, checker, LOGINS, lit, skipWithoutMigration } from "./harness.mjs";

skipWithoutPostgres("db/trash_ceo_dd006");
skipWithoutMigration("db/trash_ceo_dd006", 17);
const { ok, done } = checker();
const db = startDb();
try {
  db.applyMigrations(); db.seedLogins();
  const cd = db.q("corpdev");
  const must = (r, what) => { if (r && r.error) throw new Error(`${what}: ${r.error.code} ${r.error.message}`); return r; };
  must(cd(`insert into public.deals (id, doc) values ('d1', '{"codename":"Project Alder"}'), ('d2', '{"codename":"Project Birch"}')`), "deals");
  must(cd(`insert into public.bankers (id, doc) values ('b1', '{"name":"R. Okafor"}')`), "banker");
  must(cd(`insert into public.notes (id, doc) values ('n1', '{"kind":"Update","text":"Alder note","dealId":"d1"}')`), "note");
  must(cd.rows(`select public.archive_deal('d1', (select updated_at from public.deals where id = 'd1'))`), "move d1");
  must(cd.rows(`select public.archive_banker('b1', (select updated_at from public.bankers where id = 'b1'))`), "move b1");
  const question = lit(JSON.stringify({ kind: "Question", text: "Still on?", dealId: "d2", authorId: LOGINS.ceo.id, authorName: "CEO", createdAt: Date.now() }));
  const writes = [
    ["a deal", (id) => `insert into public.deals (id, doc) values (${lit(id)}, '{}')`, "d1", "d9"],
    ["a banker", (id) => `insert into public.bankers (id, doc) values (${lit(id)}, '{}')`, "b1", "b9"],
    ["a note", (id) => `insert into public.notes (id, doc) values (${lit(id)}, '{"kind":"Update","text":"x"}')`, "n1", "n9"],
  ];
  for (const who of ["ceo", "noprofile"]) {
    const q = db.q(who, { rollback: true });
    for (const [what, sql, trashed, unused] of writes) {
      const a = q(sql(trashed)), b = q(sql(unused));
      ok(`${who}: writing ${what} under an id that is in the trash is refused in words that don't mention the trash`, !a.ok && !/trash/i.test(a.error.message), a.error);
      // deals and bankers, which neither login can ever write: no different from an id that was never used
      if (what !== "a note") ok(`${who}: ...and exactly as for an id that was never used (${b.error?.code})`, !a.ok && !b.ok && a.error.code === b.error.code && a.error.message === b.error.message, { trashed: a.error, unused: b.error });
    }
  }
  // the one write the CEO may make: a question, here under a note id that is in the trash (it must not be written:
  // the note in the trash could then never be restored)
  const asked = db.q("ceo", { rollback: true })(`insert into public.notes (id, doc) values ('n1', ${question})`);
  ok("ceo: a question sent under a note id that is in the trash is refused, in words that don't mention the trash", !asked.ok && !/trash/i.test(asked.error.message), asked.error);
  ok("Corp Dev is still told (DD006), so the page can offer Restore", cd(`insert into public.deals (id, doc) values ('d1', '{}')`).error?.code === "DD006");
  ok("and so is the service key (a restore from a backup)", db.q("service")(`insert into public.deals (id, doc) values ('d1', '{}')`).error?.code === "DD006");
} finally { db.close(); }
done();
