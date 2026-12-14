// PENDING: fails today. Found while writing tests/db/trash_random.test.mjs (its deals always carry a bankerIds list
// unless TRASH_RANDOM_KNOWN=1); promote to trash_unlinked_flag.test.mjs once supabase/migrations/0012_archive.sql is
// fixed, and let dealDoc() and dealPatch() there drop the field by default.
//
// Restoring a banker says which deals stopped linking to them while they were in the trash (flags.dealsUnlinked; the
// page has a line for it: "N deals were unlinked from them while they were in the trash ... link them again from the
// deal").
// A deal whose list of bankers was emptied ([]) or set to null is reported; a deal whose bankerIds field was removed
// altogether is not, although it no longer links to the banker either.
//
// Where: trash_restore(), 0012_archive.sql line 576:
//     ... and not (jsonb_typeof(d.doc->'bankerIds') = 'array' and d.doc->'bankerIds' ? e.record_id)
//   With no bankerIds field, jsonb_typeof(null) is null, the whole test is null, "not null" is null, and the filter
//   drops the deal.
// Smallest fix: "... and (jsonb_typeof(d.doc->'bankerIds') = 'array' and d.doc->'bankerIds' ? e.record_id) is not true".
// Severity: very low (a missing hint; nothing is lost). The page always writes bankerIds as a list, so today only a
// deal edited by something else can lose the field.
import { startDb, skipWithoutPostgres, checker, lit } from "./harness.mjs";

skipWithoutPostgres("db/trash_unlinked_flag (pending)");
const { ok, done } = checker();
const db = startDb();
try {
  db.applyMigrations(); db.seedLogins();
  const cd = db.q("corpdev");
  const must = (r, what) => { if (r && r.error) throw new Error(`${what}: ${r.error.code} ${r.error.message}`); return r; };
  must(cd(`insert into public.bankers (id, doc) values ('b1', '{"name":"R. Okafor"}')`), "banker");
  must(cd(`insert into public.deals (id, doc) values ('d1', '{"codename":"Project Alder","bankerIds":["b1"]}'), ('d2', '{"codename":"Project Birch","bankerIds":["b1"]}'), ('d3', '{"codename":"Project Cedar","bankerIds":["b1"]}'), ('d4', '{"codename":"Project Dogwood","bankerIds":["b1"]}')`), "deals");
  const entry = must(cd.rows(`select public.archive_banker('b1', (select updated_at from public.bankers where id = 'b1')) as r`), "move").rows[0].r;
  ok("(the entry remembers the four deals that linked to the banker)", JSON.stringify(entry.links) === JSON.stringify({ deals: ["d1", "d2", "d3", "d4"] }), entry.links);
  must(cd(`update public.deals set doc = doc || '{"bankerIds":[]}' where id = 'd1'`), "d1: an empty list");
  must(cd(`update public.deals set doc = doc - 'bankerIds' where id = 'd2'`), "d2: the field removed");
  must(cd(`update public.deals set doc = doc || '{"bankerIds":null}' where id = 'd3'`), "d3: null");
  const r = must(cd.rows(`select public.restore_archive(${lit(entry.archive_id)}) as r`), "restore").rows[0].r;
  ok("restoring the banker names every deal that no longer links to them: the emptied list, the removed field and the null (not the one still linked)",
    JSON.stringify([...r.flags.dealsUnlinked].sort()) === JSON.stringify(["d1", "d2", "d3"]), r.flags);
} finally { db.close(); }
done();
