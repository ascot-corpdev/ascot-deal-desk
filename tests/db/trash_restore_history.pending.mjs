// PENDING: fails today. Found while adding restore-marked history rows to tests/db/trash_random.test.mjs (which does
// not send these two cases unless TRASH_RANDOM_KNOWN names this file); promote to trash_restore_history.test.mjs once
// fixed, and take "trash_restore_history" out of single() and G.imported() there.
//
// restore_history() (0010: the service key brings a backup's change history back into a replacement project, each
// row once, marked) does not know about the trash (0012):
//
//   1. It writes history rows into the tracker for a deal or banker that is in the trash. The CEO, who "never sees
//      the trash or anything in it", then reads that record's history (public.history: any login reads).
//   2. It brings the same source row back a second time when the first copy went to the trash with its record
//      (0010: "the same history row can never be brought back twice"; its check looks at public.history only).
//      restore_archive of that record is then refused with DD004 for good (the restore-marked row it would put back is
//      already in the tracker), and no login can remove a history row: the record stays in the trash until someone
//      deletes the extra rows in the SQL editor.
//
// scripts/restore-lib.mjs plans round both (a record in the trash here gets no history in the tracker), so the script
// reaches this only if a record is moved to the trash between its last look at the project and its history calls,
// which come last; a replacement project rarely has users yet. A direct call reaches it at once.
//
// Where: restore_history(), 0010_restore_provenance.sql lines 301 to 304 (as 0012's restore_trash_history(), lines 628
// to 633 of 0012_archive.sql, already checks both tables).
// Smallest fix (a new migration that replaces restore_history, where 0012 is installed): add to its select
//     where not exists (select 1 from public.archived_history h where h.restored_source = coalesce(nullif(r.restored_source, ''), p_source) and h.restored_id = r.source_id)
//       and not exists (select 1 from public.archives a where a.restored_at is null and a.kind || 's' = r.tbl and a.record_id = r.record_id)
// Severity: low (the service key only, and the restore script avoids it), but the state it leaves needs the owner.
import { startDb, skipWithoutPostgres, checker, LOGINS, lit } from "./harness.mjs";

skipWithoutPostgres("db/trash_restore_history (pending)");
const { ok, done } = checker();
const db = startDb();
try {
  db.applyMigrations(); db.seedLogins();
  const cd = db.q("corpdev"), svc = db.q("service"), ceo = db.q("ceo");
  const RUN = "00000000-0000-4000-8000-0000000000b7", SOURCE = "a.example.test";
  const must = (r, what) => { if (r && r.error) throw new Error(`${what}: ${r.error.code} ${r.error.message}`); return r; };
  const bring = (n, text) => must(svc.rows(`select public.restore_history('${RUN}', '${SOURCE}', ${lit(JSON.stringify([{ tbl: "deals", record_id: "d1", op: "update", changes: { nextStep: { from: null, to: text } }, changed_at: "2026-10-01T09:00:00Z", changed_by: LOGINS.corpdev.id, source_id: n }]))}) as n`), "restore_history").rows[0].n;
  must(svc(`select public.restore_begin('${RUN}', ${lit(JSON.stringify({ mode: "replacement", from: SOURCE }))})`), "begin");
  must(cd(`insert into public.deals (id, doc) values ('d1', '{"codename":"Project Alder"}')`), "deal");
  ok("(a history row from the backup is brought back while the deal is in the tracker)", bring(41, "Reserve review") === 1);
  const entry = must(cd.rows(`select public.archive_deal('d1', (select updated_at from public.deals where id = 'd1')) as r`), "move").rows[0].r;
  ok("(and goes to the trash with the deal, marks and all)", db.rows(`select count(*)::int as n from public.archived_history where restored_id = 41 and restored_source = '${SOURCE}'`)[0].n === 1);
  ok("the same source row is not brought back a second time while its first copy is in the trash", bring(41, "Reserve review") === 0);
  ok("and another row of that deal's history is not written into the tracker while the deal is in the trash", bring(42, "Price talks") === 0);
  ok("so the CEO reads no history of the deal in the trash", ceo.rows(`select id from public.history where record_id = 'd1'`).rows.length === 0, ceo.rows(`select id, op from public.history where record_id = 'd1'`).rows);
  const back = cd.rows(`select public.restore_archive(${lit(entry.archive_id)}) as r`);
  ok("and the deal can still be restored", !back.error, back.error && { code: back.error.code, message: back.error.message });
  ok("with the marked row back once", db.rows(`select count(*)::int as n from public.history where restored_id = 41 and restored_source = '${SOURCE}'`)[0].n === 1);
} finally { db.close(); }
done();
