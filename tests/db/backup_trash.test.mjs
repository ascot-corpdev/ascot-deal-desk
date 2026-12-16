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
import { plan, apply, recheck, readDestination, draftMap } from "../../scripts/restore-lib.mjs";

skipWithoutPostgres("db/backup_trash");
const { ok, done } = checker();
const must = (r, what) => { if (r && r.error) throw new Error(`${what}: ${r.error.code} ${r.error.message}`); return r; };
const j = (o) => JSON.stringify(o);
const ver = (db, t, id) => db.rows(`select updated_at from public.${t} where id = ${lit(id)}`)[0].updated_at;
const rpc = (q, fn, args) => q.rows(`select public.${fn}(${args}) as r`);
const docs = (db, t, where = "true") => db.rows(`select id, doc::text as doc, created_at from public.${t} where ${where} order by id`);

function project({ skip0012 = false } = {}) {
  const db = startDb();
  for (const f of db.migrationFiles()) { if (skip0012 && /0012_|0014_|0017_|0018_/.test(f)) continue; /* 0014, 0017 and 0018 need 0012 */ const r = db.applyFile(f); if (!r.ok) throw new Error(f + " " + j(r.error)); }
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
  must(ceo(`insert into public.notes (id, doc) values ('q1', ${lit(j({ kind: "Question", text: "Price?", dealId: "harbor", authorId: LOGINS.ceo.id, authorName: "CEO", createdAt: Date.now() }))})`), "question");
  must(cd(`insert into public.notes (id, doc) values ('bn1', '{"kind":"Call","text":"Coffee","bankerId":"b1"}')`), "banker note");
  const eH = rpc(cd, "archive_deal", `'harbor', ${lit(ver(A, "deals", "harbor"))}`).rows[0].r;
  const eB = rpc(cd, "archive_banker", `'b1', ${lit(ver(A, "bankers", "b1"))}`).rows[0].r;
  const eS = rpc(cd, "archive_deal", `'summit', ${lit(ver(A, "deals", "summit"))}`).rows[0].r;
  must(rpc(cd, "restore_archive", lit(eS.archive_id)), "restore summit");
  const trashDocs = { d: docs(A, "archived_deals"), b: docs(A, "archived_bankers"), n: docs(A, "archived_notes") };

  const b = await backupOf(A);
  const A0 = { archived_deals: A.rows(`select id, updated_at, created_at from public.archived_deals order by id`), archived_notes: A.rows(`select id, updated_at, created_at from public.archived_notes order by id`) };   // as backed up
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

  // ---------- a record in the trash in the backup, restored here since: never removed by --remove-extra (F3) ----------
  { must(rpc(cdA, "restore_archive", lit(eH.archive_id)), "harbor back in A");
    const before = docs(A, "notes", "doc->>'dealId' = 'harbor'").length;
    const rx = await restoreInto(A, b, { removeExtra: true });
    ok("F3 in place: Harbor and its notes, in the trash in the backup and live here, are not \"only here\" and the preview says they are left alone", !rx.p.rows.deals.onlyHere.some((d) => d.id === "harbor") && !rx.p.rows.notes.onlyHere.some((n) => n.doc?.dealId === "harbor")
      && rx.p.trashedThen.some((h) => h.table === "deals" && h.id === "harbor") && rx.p.warnings.some((w) => /in the trash in the backup and are in the tracker here \(restored since\): left as they are, and never removed by --remove-extra/.test(w)), rx.p.warnings);
    let th = null; try { await rx.run(); } catch (e) { th = e.message; }
    ok("F3 in place: --remove-extra leaves Harbor and all its notes in the tracker", !th && A.rows(`select count(*)::int n from public.deals where id = 'harbor'`)[0].n === 1 && docs(A, "notes", "doc->>'dealId' = 'harbor'").length === before && before === 31, { th, before }); }

  // ---------- an entry whose record is in the tracker here ----------
  const C = project(); dbs.push(C);
  must(C.q("corpdev")(`insert into public.deals (id, doc) values ('harbor', '{"codename":"Project Harbor (made again)"}')`), "made again");
  r = await restoreInto(C, b);
  ok("an entry whose record is in the tracker here is left out, and the preview says why", r.p.errors.length === 0 && r.p.trash.skipped.some((s) => s.id === eH.archive_id && /in the tracker here/.test(s.why)) && r.p.warnings.some((w) => w.includes(eH.archive_id)), r.p.trash.skipped);
  await r.run();
  ok("and the rest of the trash comes back; the live Harbor is untouched", C.rows(`select doc->>'codename' c from public.deals where id = 'harbor'`)[0].c === "Project Harbor (made again)" && C.rows(`select count(*)::int n from public.archived_bankers`)[0].n === 1 && C.rows(`select count(*)::int n from public.archived_deals`)[0].n === 0);

  // ---------- into a replacement project (new login ids), with 0010: restore_rows, restore_history, restore_trash_history ----------
  { const E = startDb(); dbs.push(E);
    for (const f of E.migrationFiles()) must({ error: E.applyFile(f).error }, f);
    const NEW = { ceo: "10000000-0000-4000-8000-00000000c001", corpdev: "10000000-0000-4000-8000-00000000d001", corpdev2: "10000000-0000-4000-8000-00000000d002" };
    const people = [["ceo", "ceo", "CEO", "ceo"], ["corpdev", "corpdev1", "Corp Dev 1", "corpdev"], ["corpdev2", "corpdev2", "Corp Dev 2", "corpdev"]];
    E.psql(`insert into auth.users (id, email, email_confirmed_at) values ${people.map(([k, u]) => `('${NEW[k]}', '${u}@example.test', now())`).join(", ")};`);
    must(E.q("service")(`insert into public.profiles (id, username, display_name, role) values ${people.map(([k, u, n, r]) => `('${NEW[k]}', '${u}', '${n}', '${r}')`).join(", ")}`), "profiles");
    const bh = { ...b, projectHost: "a.example.test" };
    const sb = restClient(E, "service"), dest = await readDestination(sb, dump);
    const map = { ...draftMap(bh, dest, { file: "test.enc" }), status: "confirmed" };
    const p = plan(bh, dest, { map, file: "test.enc" });
    ok("replacement: the plan keeps provenance (0010) and plans the trash's history (archived_history, marked)", p.errors.length === 0 && p.provenance.keep && p.trash.add.length === 3 && p.trashHist.length === b.tables.archived_history.filter((h) => [eH.archive_id, eB.archive_id].includes(h.archive_id)).length && p.trashHist.length > 0, { errors: p.errors, th: p.trashHist?.length });
    await apply(sb, p);
    const idMap = Object.fromEntries(people.map(([k]) => [LOGINS[k].id, NEW[k]]));
    const stamps = (db, t) => db.rows(`select id, updated_at, created_at from public.${t} order by id`);
    ok("replacement: the trash comes back into the trash with its own stamps (updated_at, created_at), never the tracker", j(stamps(E, "archived_deals")) === j(A0.archived_deals) && j(stamps(E, "archived_notes")) === j(A0.archived_notes) && E.rows(`select count(*)::int n from public.deals where id = 'harbor'`)[0].n === 0);
    ok("replacement: who moved it is mapped to the login here", E.rows(`select archived_by from public.archives where id = ${lit(eH.archive_id)}`)[0].archived_by === idMap[LOGINS.corpdev.id]);
    const th = E.rows(`select tbl, record_id, op, changed_by, restored_from, restored_source, restored_id from public.archived_history where archive_id = ${lit(eH.archive_id)} order by restored_id`);
    ok("replacement: the trashed deal's history is in the trash, marked as restored from the source project, people mapped", th.length >= 2 && th.every((h) => h.restored_source === "a.example.test" && h.restored_from && h.restored_id) && th.some((h) => h.op === "archive" && h.changed_by === idMap[LOGINS.corpdev.id]), th);
    ok("replacement: no history row of a trashed record was written into the tracker's history", E.rows(`select count(*)::int n from public.history where record_id in ('harbor', 'b1')`)[0].n === 0);
    const again = plan(bh, await readDestination(sb, dump), { map, file: "test.enc" });
    ok("replacement: run again, nothing left to add (trash, its history, the tracker's history)", again.trash.add.length === 0 && again.trashHist.length === 0 && again.historyAdd.length === 0, { t: again.trash.add.length, th: again.trashHist.length, h: again.historyAdd.length });
    const back = rpc(E.q({ id: NEW.corpdev2, username: "corpdev2" }), "restore_archive", lit(eH.archive_id));
    const hh = E.rows(`select op, restored_source, restored_id from public.history where record_id = 'harbor' order by id`);
    ok("replacement: restoring Harbor from that trash puts its marked history into the tracker (the guard's exception), then the restore line", !back.error && hh.length === th.length + 1 && hh.slice(0, -1).every((h) => h.restored_source === "a.example.test") && hh[hh.length - 1].op === "restore", back.error || hh);
    ok("replacement: Harbor is back with its original stamps", E.rows(`select updated_at from public.deals where id = 'harbor'`)[0]?.updated_at === A0.archived_deals.find((r) => r.id === "harbor").updated_at); }

  // ---------- a move to the trash, or a restore, while the backup reads (review finding F1) ----------
  { const G = project(); dbs.push(G);
    const g = G.q("corpdev");
    must(g(`insert into public.deals (id, doc) values ('alder', '{"codename":"Project Alder"}'), ('birch', '{"codename":"Project Birch"}')`), "deals");
    // 1,300 notes, Alder's and Birch's interleaved, so a page read by offset after Alder's leave skips Birch's
    must(g(`insert into public.notes (id, doc) select 'm' || lpad(g::text, 5, '0'), jsonb_build_object('kind', 'Update', 'text', 'made-up note ' || g, 'dealId', case when g % 2 = 0 then 'alder' else 'birch' end) from generate_series(1, 1300) g`), "notes");
    // supabase-js's requests, through PostgREST-shaped SQL; after(t, n) runs once the nth read of table t is answered
    const hooked = (after) => { const sb = restClient(G, "service"), n = {};
      return { ...sb, from(t) { const bld = sb.from(t), then = bld.then.bind(bld);
        bld.then = (res, rej) => then((r) => { n[t] = (n[t] || 0) + 1; after(t, n[t]); return r; }).then(res, rej); return bld; } }; };
    let moved = null;
    const d1 = await dump(hooked((t, n) => { if (t === "notes" && n === 1 && !moved) moved = rpc(g, "archive_deal", `'alder', ${lit(ver(G, "deals", "alder"))}`).rows[0].r; }), TABLES);
    const live = d1.tables.notes.map((x) => x.id), arch = d1.tables.archived_notes.map((x) => x.id);
    ok("F1 a deal with 650 notes moved to the trash while the notes are read: the read is done again, and every note is in the file exactly once (Birch's 650 live, Alder's 650 in the trash)",
      !!moved && d1.attempts === 2 && live.length === 650 && arch.length === 650 && new Set([...live, ...arch]).size === 1300 && d1.tables.deals.map((x) => x.id).join() === "birch" && d1.tables.archived_deals.map((x) => x.id).join() === "alder", { attempts: d1.attempts, live: live.length, arch: arch.length });
    let back = false;
    const d2 = await dump(hooked((t) => { if (t === "settings" && !back) { back = true; must(rpc(g, "restore_archive", lit(moved.archive_id)), "restore alder"); } }), TABLES);
    ok("F1 Alder restored after the live tables were read and before the trash was: read again, and Alder and its notes are in the file (live), not lost",
      back && d2.attempts === 2 && d2.tables.deals.some((x) => x.id === "alder") && d2.tables.notes.length === 1300 && d2.tables.archived_deals.length === 0, { attempts: d2.attempts, notes: d2.tables.notes.length });
    const d3 = await dump(restClient(G, "service"), TABLES);
    ok("F1 nothing moving: read once", d3.attempts === 1 && d3.tables.notes.length === 1300);

    // ---------- F2: a save between the preview and the confirmation stops the restore before it writes ----------
    const bG = { createdAt: new Date().toISOString(), contents: 2, auth: [], tables: d3.tables }, sbG = restClient(G, "service");
    must(g(`update public.deals set doc = doc || '{"stage":"LOI"}' where id = 'birch'`), "edit birch after the backup");
    const approved = plan(bG, await readDestination(sbG, dump), { file: "g.enc" });
    ok("(F2: the approved plan has Birch as a conflict, to overwrite)", approved.conflicts.some((c) => c.id === "birch"));
    const again = await recheck(sbG, bG, approved, { file: "g.enc" }, {});
    ok("F2 on the database: nothing changed since the preview, the check passes", !!again && again.conflicts.length === approved.conflicts.length);
    must(g(`update public.deals set doc = doc || '{"nextStep":"Typed after the preview"}' where id = 'birch'`), "edit birch after the preview");
    const before = G.dataDump();
    let stop = null; try { await recheck(sbG, bG, approved, { file: "g.enc" }, {}); } catch (e) { stop = e.message; }
    ok("F2 on the database: Corp Dev saves Birch after the preview: the restore stops before writing, names it, and nothing changes", /^Nothing was written: 1 record changed here after the preview/.test(stop || "") && /deals birch \(saved here again since the preview\)/.test(stop) && G.dataDump() === before, stop); }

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
