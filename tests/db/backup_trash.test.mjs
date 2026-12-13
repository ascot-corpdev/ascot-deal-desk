// A backup taken with records in the trash (0012) restores them into the trash, never into the live tracker
// (scripts/backup-lib.mjs, scripts/restore-lib.mjs), on the real migrations: the backup's reader and the restore run as
// the service role through SQL shaped like PostgREST's (tests/db/postgrest.mjs). Into a fresh project: the trash comes
// back as the trash, the CEO still sees none of it, and Restore then puts each record back exactly. In place: a record
// that went to the trash after the backup is never written back into the tracker (which the database would refuse
// half way through), and a trash entry whose record is in the tracker here is left out and said. Into a project
// without 0012: the restore refuses rather than lose them. Every name is made up.
import { startDb, skipWithoutPostgres, checker, LOGINS, lit } from "./harness.mjs";
import { restClient } from "./postgrest.mjs";
import { TABLES, dump } from "../../scripts/backup-lib.mjs";
import { plan, apply, readDestination } from "../../scripts/restore-lib.mjs";

skipWithoutPostgres("db/backup_trash");
const { ok, done } = checker();
const must = (r, what) => { if (r && r.error) throw new Error(`${what}: ${r.error.code} ${r.error.message}`); return r; };
const j = (o) => JSON.stringify(o);
const ver = (db, t, id) => db.rows(`select updated_at from public.${t} where id = ${lit(id)}`)[0].updated_at;
const rpc = (q, fn, args) => q.rows(`select public.${fn}(${args}) as r`);
const docs = (db, t, where = "true") => db.rows(`select id, doc::text as doc, created_at from public.${t} where ${where} order by id`);

function project({ skip0012 = false } = {}) {
  const db = startDb();
  for (const f of db.migrationFiles()) { if (skip0012 && /0012_/.test(f)) continue; const r = db.applyFile(f); if (!r.ok) throw new Error(f + " " + j(r.error)); }
  db.seedLogins();
  return db;
}
const backupOf = async (db) => { const { tables } = await dump(restClient(db, "service"), TABLES); return { createdAt: new Date().toISOString(), contents: 2, auth: [], tables }; };
const restoreInto = async (db, b, opts = {}) => { const sb = restClient(db, "service"); const p = plan(b, await readDestination(sb, dump), { file: "test.enc" }); return { p, run: () => apply(sb, p, opts) }; };

const A = project();
const dbs = [A];
try {
  const cd = A.q("corpdev"), ceo = A.q("ceo");
  must(cd(`insert into public.bankers (id, doc) values ('b1', ${lit(j({ name: "A. Chen", firm: "Northwind Holdings", updatedBy: LOGINS.corpdev.id }))})`), "banker");
  must(cd(`insert into public.deals (id, doc) values ('harbor', ${lit(j({ codename: "Project Harbor", target: "Calloway Insurance Co", bankerIds: ["b1"], teamIds: [LOGINS.corpdev2.id], createdBy: LOGINS.corpdev.id }))}), ('lumen', '{"codename":"Project Lumen","bankerIds":["b1"]}'), ('summit', '{"codename":"Project Summit"}')`), "deals");
  must(cd(`insert into public.notes (id, doc) select 'h' || g, jsonb_build_object('kind', 'Update', 'text', 'Harbor note ' || g, 'dealId', 'harbor', 'authorId', ${lit(LOGINS.corpdev.id)}) from generate_series(1, 30) g`), "notes");
  must(ceo(`insert into public.notes (id, doc) values ('q1', ${lit(j({ kind: "Question", text: "Price?", dealId: "harbor", authorId: LOGINS.ceo.id }))})`), "question");
  must(cd(`insert into public.notes (id, doc) values ('bn1', '{"kind":"Call","text":"Coffee","bankerId":"b1"}')`), "banker note");
  const eH = rpc(cd, "archive_deal", `'harbor', ${lit(ver(A, "deals", "harbor"))}`).rows[0].r;
  const eB = rpc(cd, "archive_banker", `'b1', ${lit(ver(A, "bankers", "b1"))}`).rows[0].r;
  const eS = rpc(cd, "archive_deal", `'summit', ${lit(ver(A, "deals", "summit"))}`).rows[0].r;
  must(rpc(cd, "restore_archive", lit(eS.archive_id)), "restore summit");
  const trashDocs = { d: docs(A, "archived_deals"), b: docs(A, "archived_bankers"), n: docs(A, "archived_notes") };

  const b = await backupOf(A);
  ok("the backup holds the trash tables, and the trashed records only there", ["archives", "archived_deals", "archived_bankers", "archived_notes", "archived_history"].every((t) => Array.isArray(b.tables[t]))
    && b.tables.archived_deals.length === 1 && b.tables.archived_notes.length === 32 && !b.tables.deals.some((r) => r.id === "harbor") && !b.tables.notes.some((r) => r.id === "q1"), Object.fromEntries(Object.entries(b.tables).map(([t, r]) => [t, r.length])));

  // ---------- into a fresh project ----------
  const B = project(); dbs.push(B);
  let r = await restoreInto(B, b);
  ok("fresh project: the preview has no errors and plans the trash: 3 entries (one already restored), into the trash", r.p.errors.length === 0 && r.p.trash.add.length === 3 && r.p.trash.rows.archived_notes.length === 32, { errors: r.p.errors, add: r.p.trash.add.length });
  await r.run();
  ok("fresh project: Harbor and A. Chen are in the trash, not the tracker", B.rows(`select count(*)::int n from public.deals where id = 'harbor'`)[0].n === 0 && B.rows(`select count(*)::int n from public.bankers where id = 'b1'`)[0].n === 0
    && j(docs(B, "archived_deals")) === j(trashDocs.d) && j(docs(B, "archived_bankers")) === j(trashDocs.b) && j(docs(B, "archived_notes")) === j(trashDocs.n));
  ok("fresh project: the trash entries are as they were (who, when, counts, links); the restored one stays restored", j(B.rows(`select id, kind, record_id, name, archived_by, via, counts, links, restored_at is not null as restored from public.archives order by id`)) === j(A.rows(`select id, kind, record_id, name, archived_by, via, counts, links, restored_at is not null as restored from public.archives order by id`)));
  ok("fresh project: the live tracker has only what was live (Lumen, Summit; Lumen still links to A. Chen)", B.rows(`select id from public.deals order by id`).map((x) => x.id).join() === "lumen,summit" && B.rows(`select 1 from public.deals where id = 'lumen' and doc->'bankerIds' ? 'b1'`).length === 1);
  ok("fresh project: the CEO sees none of it", B.q("ceo").rows(`select id from public.archives`).rows.length === 0 && B.q("ceo").rows(`select id from public.notes where id = 'q1'`).rows.length === 0);
  r = await restoreInto(B, b);
  ok("fresh project: a second preview finds the trash already there (nothing to add)", r.p.trash.add.length === 0 && r.p.trash.same.length === 3 && r.p.errors.length === 0);
  let x = rpc(B.q("corpdev"), "restore_archive", lit(eH.archive_id));
  ok("fresh project: Restore then puts Harbor back with its 31 notes, the CEO's question included", !x.error && x.rows[0].r.status === "restored" && j(docs(B, "notes", "doc->>'dealId' = 'harbor'").map((n) => [n.id, n.doc])) === j(trashDocs.n.filter((n) => JSON.parse(n.doc).dealId === "harbor").map((n) => [n.id, n.doc])) && B.q("ceo").rows(`select id from public.notes where id = 'q1'`).rows.length === 1, x.error);
  void eB;

  // ---------- in place, after things moved ----------
  const cdA = A.q("corpdev");
  must(rpc(cdA, "restore_archive", lit(eB.archive_id)), "b1 back");   // the banker restored after the backup
  const eL = rpc(cdA, "archive_deal", `'lumen', ${lit(ver(A, "deals", "lumen"))}`).rows[0].r;   // Lumen trashed after it
  r = await restoreInto(A, b);
  ok("in place: Lumen, in the trash here since the backup, is held back from the tracker and said", r.p.heldBack.some((h) => h.table === "deals" && h.id === "lumen") && r.p.warnings.some((w) => /in the trash here, so it isn't written back into the tracker/.test(w)) && !r.p.rows.deals.add.some((d) => d.id === "lumen"), r.p.warnings);
  let threw = null; try { await r.run(); } catch (e) { threw = e.message; }
  ok("in place: the restore runs to the end (the database would refuse a trashed id half way)", !threw, threw);
  ok("in place: Lumen is still in the trash, not in the tracker; A. Chen stays in the tracker", A.rows(`select count(*)::int n from public.deals where id = 'lumen'`)[0].n === 0 && A.rows(`select count(*)::int n from public.archives where id = ${lit(eL.archive_id)} and restored_at is null`)[0].n === 1 && A.rows(`select count(*)::int n from public.bankers where id = 'b1'`)[0].n === 1);

  // ---------- an entry whose record is in the tracker here ----------
  const C = project(); dbs.push(C);
  must(C.q("corpdev")(`insert into public.deals (id, doc) values ('harbor', '{"codename":"Project Harbor (made again)"}')`), "made again");
  r = await restoreInto(C, b);
  ok("an entry whose record is in the tracker here is left out, and the preview says why", r.p.errors.length === 0 && r.p.trash.skipped.some((s) => s.id === eH.archive_id && /in the tracker here/.test(s.why)) && r.p.warnings.some((w) => w.includes(eH.archive_id)), r.p.trash.skipped);
  await r.run();
  ok("and the rest of the trash comes back; the live Harbor is untouched", C.rows(`select doc->>'codename' c from public.deals where id = 'harbor'`)[0].c === "Project Harbor (made again)" && C.rows(`select count(*)::int n from public.archived_bankers`)[0].n === 1 && C.rows(`select count(*)::int n from public.archived_deals`)[0].n === 0);

  // ---------- into a project without the trash ----------
  const D = project({ skip0012: true }); dbs.push(D);
  r = await restoreInto(D, b);
  ok("a project without 0012: the restore refuses, saying to run 0012 first, and writes nothing", r.p.errors.some((e) => /run supabase\/migrations\/0012_archive\.sql first/.test(e)), r.p.errors);
  threw = null; try { await r.run(); } catch (e) { threw = e.message; }
  ok("(apply refuses too)", /Nothing was written/.test(threw || "") && D.rows(`select count(*)::int n from public.deals`)[0].n === 0, threw);
} finally {
  for (const d of dbs) d.close();
}
done();
