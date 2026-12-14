// The trash (0012) kept whole, from the review of migrations 0010 to 0012, each check one that failed before its fix:
//   - a record's id can't be changed (F4): changing a live deal's id to one in the trash, then deleting it, made the
//     deal vanish with no trash entry and no history, under every login that may write (Corp Dev, the service key,
//     the SQL editor);
//   - a note never comes back live while one of its parents is in the trash (F5): restoring a banker whose note is
//     also on a deal in the trash hands the note to the deal's trash entry instead; a note can't be moved onto a
//     trashed deal or banker; and a restore racing a move to the trash (a second connection) waits for it;
//   - the service key can't plant restore-marked history through the trash (F6): no direct writes to
//     archived_history, and no calls to the inner trash functions; the backup still reads every trash table.
import { spawn } from "node:child_process";
import { join } from "node:path";
import { startDb, skipWithoutPostgres, checker, LOGINS, lit, claimsFor } from "./harness.mjs";

skipWithoutPostgres("db/trash_integrity");
const { ok, done } = checker();
const must = (r, what) => { if (r && r.error) throw new Error(`${what}: ${r.error.code} ${r.error.message}`); return r; };
const j = (o) => JSON.stringify(o);
const rpc = (q, fn, args) => q.rows(`select public.${fn}(${args}) as r`);
const version = (db, table, id) => db.rows(`select updated_at from public.${table} where id = ${lit(id)}`)[0]?.updated_at;
const live = (db) => ({
  deals: db.rows(`select id, doc::text as doc, created_at, updated_at, updated_by from public.deals order by id`),
  bankers: db.rows(`select id, doc::text as doc, created_at, updated_at, updated_by from public.bankers order by id`),
  notes: db.rows(`select id, doc::text as doc, created_at, updated_at, updated_by from public.notes order by id`),
});
const trashOf = (db, id) => db.rows(`select a.archive_id, x.kind from public.archived_notes a join public.archives x on x.id = a.archive_id where a.id = ${lit(id)}`)[0] || null;
const sortKeys = (x) => Array.isArray(x) ? x.map(sortKeys) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sortKeys(x[k])])) : x;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** A second connection (as a login) that runs sql in one transaction and holds it open for `hold` seconds. */
function background(db, who, sql, hold) {
  const { role, claims } = claimsFor(who);
  const text = `begin;\nset local role ${role};\nset local "request.jwt.claims" to ${lit(j(claims))};\n${sql};\nselect pg_sleep(${hold});\ncommit;\n`;
  const p = spawn(join(db.bin, "psql"), ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-h", db.sock, "-p", String(db.port), "-U", "authenticator", "-d", "postgres", "-f", "-"],
    { env: { PATH: process.env.PATH || "/usr/bin:/bin", LANG: "C.UTF-8", TZ: "UTC" } });
  let err = ""; p.stderr.on("data", (d) => { err += d; });
  p.stdin.end(text);
  return new Promise((res) => p.on("close", (code) => res({ code, err })));
}

const db = startDb();
try {
  const applied = db.applyMigrations();
  ok("every migration applies", applied.every((r) => r.ok), applied.filter((r) => !r.ok));
  db.seedLogins();
  const cd = db.q("corpdev"), ceo = db.q("ceo"), svc = db.q("service");

  // ---------- F4: a record's id can't be changed ----------
  must(cd(`insert into public.deals (id, doc) values ('d1', '{"codename":"Project Alder"}'), ('d2', '{"codename":"Project Birch"}')`), "deals");
  must(cd(`insert into public.bankers (id, doc) values ('b1', '{"name":"R. Okafor","firm":"Westmere Partners"}')`), "banker");
  must(cd(`insert into public.notes (id, doc) values ('n2', '{"kind":"Update","text":"Birch call","dealId":"d2"}')`), "note");
  must(rpc(cd, "archive_deal", `'d1', ${lit(version(db, "deals", "d1"))}`), "archive d1");
  const s0 = live(db), h0 = db.rows(`select count(*)::int n from public.history`)[0].n;
  for (const [who, q] of [["corpdev", cd], ["service", svc]]) {
    for (const [t, from, to] of [["deals", "d2", "d1"], ["deals", "d2", "d9"], ["bankers", "b1", "b9"], ["notes", "n2", "n9"]]) {
      const r = q.count(`update public.${t} set id = ${lit(to)} where id = ${lit(from)}`);
      ok(`F4 ${who}: changing a ${t.slice(0, -1)}'s id (${from} to ${to}${to === "d1" ? ", an id in the trash" : ""}) is refused (DD007) and nothing changes`,
        r.error?.code === "DD007" && /id can't be changed/.test(r.error.message) && j(live(db)) === j(s0), r.error || r.n);
    }
  }
  { const r = ceo.count(`update public.deals set id = 'd1' where id = 'd2'`);
    ok("F4 ceo: the CEO's change of an id touches nothing (no update rule, as before)", !r.error && r.n === 0 && j(live(db)) === j(s0), r); }
  { const r = db.psql(`update public.deals set id = 'd1' where id = 'd2';`, { user: "postgres" });
    ok("F4 the owner (the SQL editor) can't change an id either", !r.ok && r.error.code === "DD007" && j(live(db)) === j(s0), r.error); }
  { const r = cd.count(`insert into public.deals (id, doc) values ('d2', '{"codename":"Project Birch","stage":"LOI"}') on conflict (id) do update set id = excluded.id, doc = excluded.doc`);
    ok("F4 an upsert that names the same id (as PostgREST writes one) still saves", !r.error && r.n === 1 && db.rows(`select doc->>'stage' s from public.deals where id = 'd2'`)[0].s === "LOI", r.error); }
  { const r = cd.count(`delete from public.deals where id = 'd2'`);
    const e = db.rows(`select id, via from public.archives where record_id = 'd2' and restored_at is null`)[0];
    ok("F4 (the reviewer's scenario A) deleting d2 still moves it to the trash with its note, under its own id", r.n === 1 && e?.via === "delete" && trashOf(db, "n2")?.archive_id === e.id && db.rows(`select count(*)::int n from public.history where op = 'delete'`)[0].n === 0, { r, e });
    must(rpc(cd, "restore_archive", lit(e.id)), "restore d2");
    ok("F4 and it restores, history and all", db.rows(`select count(*)::int n from public.deals where id = 'd2'`)[0].n === 1 && db.rows(`select count(*)::int n from public.notes where id = 'n2'`)[0].n === 1 && db.rows(`select count(*)::int n from public.history`)[0].n > h0); }

  // ---------- F5: a note never comes back live while a parent is in the trash ----------
  must(cd(`insert into public.deals (id, doc) values ('d4', '{"codename":"Project Cedar","bankerIds":["b4"]}')`), "d4");
  must(cd(`insert into public.bankers (id, doc) values ('b4', '{"name":"T. Varga","firm":"Lindqvist Capital"}')`), "b4");
  must(cd(`insert into public.notes (id, doc) values ('n4', '{"kind":"Call","text":"Intro call","dealId":"d4","bankerId":"b4"}'), ('n5', '{"kind":"Update","text":"Cedar only","dealId":"d4"}'), ('n6', '{"kind":"Email","text":"Varga only","bankerId":"b4"}')`), "notes");
  const start = live(db);
  const arch = (kind, id) => { const r = rpc(cd, kind === "deal" ? "archive_deal" : "archive_banker", `${lit(id)}, ${lit(version(db, kind === "deal" ? "deals" : "bankers", id))}`); must(r, "archive " + id); return r.rows[0].r.archive_id; };
  const restore = (aid) => { const r = rpc(cd, "restore_archive", lit(aid)); must(r, "restore " + aid); return r.rows[0].r; };
  for (const archFirst of ["banker", "deal"]) for (const restFirst of ["banker", "deal"]) {
    const tag = `F5 archived ${archFirst} first, restored ${restFirst} first:`;
    const ids = {};
    for (const k of archFirst === "banker" ? ["banker", "deal"] : ["deal", "banker"]) ids[k] = arch(k, k === "deal" ? "d4" : "b4");
    const other = restFirst === "banker" ? "deal" : "banker";
    const r1 = restore(ids[restFirst]);
    const n4 = db.rows(`select count(*)::int n from public.notes where id = 'n4'`)[0].n;
    ok(`${tag} after the first restore the shared note is not live, and is in the other record's trash entry (nothing lost, nothing twice)`,
      n4 === 0 && trashOf(db, "n4")?.archive_id === ids[other] && db.rows(`select count(*)::int n from public.archived_notes where id = 'n4'`)[0].n === 1, { n4, t: trashOf(db, "n4"), ids });
    ok(`${tag} the record restored first has its own notes back`, db.rows(`select count(*)::int n from public.notes where id = ${lit(restFirst === "deal" ? "n5" : "n6")}`)[0].n === 1);
    // the shared note went to the trash with whichever was moved first; only a restore of that one has it to hand over
    const kept = archFirst === restFirst ? [{ count: 1, kind: other, archiveId: ids[other], recordId: other === "deal" ? "d4" : "b4" }] : [];
    ok(`${tag} the restore says how many notes stayed in the trash, and with which record (${kept.length ? "one" : "none: the note was never in this entry"})`, j(sortKeys(r1.flags.notesKeptInTrash)) === j(sortKeys(kept)), r1.flags);
    if (kept.length) ok(`${tag} the receiving trash entry's counts include the note it now holds`, db.rows(`select (counts->>'allNotes')::int n from public.archives where id = ${lit(ids[other])}`)[0].n === 2);
    restore(ids[other]);
    ok(`${tag} after both restores every deal, banker and note is exactly as at the start`, j(live(db)) === j(start), Object.keys(start).filter((k) => j(live(db)[k]) !== j(start[k])));
    ok(`${tag} the trash is empty again`, db.rows(`select (select count(*) from public.archived_notes where id in ('n4', 'n5', 'n6')) + (select count(*) from public.archived_deals where id = 'd4') + (select count(*) from public.archived_bankers where id = 'b4') + (select count(*) from public.archives where record_id in ('d4', 'b4') and restored_at is null) as n`)[0].n === 0);
  }
  // moving a live note onto a record in the trash
  { const aid = arch("deal", "d4");
    const sA = live(db);
    let r = cd.count(`update public.notes set doc = doc || '{"dealId":"d4"}' where id = 'n2'`);
    ok("F5 moving a live note onto a deal in the trash is refused (DD005) and nothing changes", r.error?.code === "DD005" && /This deal is no longer in the tracker, so nothing was saved\./.test(r.error.message) && j(live(db)) === j(sA), r.error || r.n);
    const ab = arch("banker", "b1"), sB = live(db);
    r = cd.count(`update public.notes set doc = doc || '{"bankerId":"b1"}' where id = 'n2'`);
    ok("F5 moving a live note onto a banker in the trash is refused (DD005)", r.error?.code === "DD005" && /This banker is no longer in the tracker, so nothing was saved\./.test(r.error.message) && j(live(db)) === j(sB), r.error || r.n);
    r = svc.count(`update public.notes set doc = doc || '{"dealId":"d4"}' where id = 'n2'`);
    ok("F5 the service key can't either", r.error?.code === "DD005", r.error);
    r = cd.count(`update public.notes set doc = doc || '{"text":"Birch call, edited"}' where id = 'n2'`);
    ok("F5 editing a note without moving it still saves", !r.error && r.n === 1, r.error);
    r = cd.count(`update public.notes set doc = doc || '{"dealId":"d2"}' where id = 'n6'`);
    ok("F5 moving a note onto a live deal still saves", !r.error && r.n === 1, r.error);
    must(cd(`update public.notes set doc = doc - 'dealId' where id = 'n6'`), "put n6 back");
    restore(aid); restore(ab); }

  // a restore racing a move to the trash, from a second connection: whichever commits first, the shared note ends up
  // with the deal in the trash, never live beside it
  const start2 = live(db);
  for (const order of ["move first", "restore first"]) {
    const eb = arch("banker", "b4");
    const archiveD4 = `select public.archive_deal('d4', (select updated_at from public.deals where id = 'd4'))`;
    let bg, fg;
    if (order === "move first") {
      bg = background(db, "corpdev2", archiveD4, 1.5);
      await sleep(400);
      fg = rpc(cd, "restore_archive", lit(eb));
    } else {
      bg = background(db, "corpdev2", `select public.restore_archive(${lit(eb)})`, 1.5);
      await sleep(400);
      fg = cd.rows(`${archiveD4} as r`);
    }
    const b = await bg;
    const ed = db.rows(`select id from public.archives where kind = 'deal' and record_id = 'd4' and restored_at is null`)[0]?.id;
    ok(`F5 race (${order}): both succeed, the banker is back, the deal is in the trash, and the shared note is in the deal's trash entry, not live`,
      b.code === 0 && !fg.error && !!ed && db.rows(`select count(*)::int n from public.bankers where id = 'b4'`)[0].n === 1
      && db.rows(`select count(*)::int n from public.notes where id = 'n4'`)[0].n === 0 && trashOf(db, "n4")?.archive_id === ed, { b, fg: fg.error, ed, n4: trashOf(db, "n4") });
    restore(ed);
    ok(`F5 race (${order}): restoring the deal then puts everything back as before`, j(live(db)) === j(start2), Object.keys(start2).filter((k) => j(live(db)[k]) !== j(start2[k])));
  }
  // the same the other way round: the deal's restore racing a move of its note's banker (the restore's key share lock on
  // the banker, as on the deal above)
  for (const order of ["move first", "restore first"]) {
    const edl = arch("deal", "d4");
    const archiveB4 = `select public.archive_banker('b4', (select updated_at from public.bankers where id = 'b4'))`;
    let bg, fg;
    if (order === "move first") {
      bg = background(db, "corpdev2", archiveB4, 1.5);
      await sleep(400);
      fg = rpc(cd, "restore_archive", lit(edl));
    } else {
      bg = background(db, "corpdev2", `select public.restore_archive(${lit(edl)})`, 1.5);
      await sleep(400);
      fg = cd.rows(`${archiveB4} as r`);
    }
    const b = await bg;
    const ebk = db.rows(`select id from public.archives where kind = 'banker' and record_id = 'b4' and restored_at is null`)[0]?.id;
    ok(`F5 race, banker side (${order}): both succeed, the deal is back, the banker is in the trash, and the shared note is in the banker's trash entry, not live`,
      b.code === 0 && !fg.error && !!ebk && db.rows(`select count(*)::int n from public.deals where id = 'd4'`)[0].n === 1
      && db.rows(`select count(*)::int n from public.notes where id = 'n4'`)[0].n === 0 && trashOf(db, "n4")?.archive_id === ebk, { b, fg: fg.error, ebk, n4: trashOf(db, "n4") });
    restore(ebk);
    ok(`F5 race, banker side (${order}): restoring the banker then puts everything back as before`, j(live(db)) === j(start2), Object.keys(start2).filter((k) => j(live(db)[k]) !== j(start2[k])));
  }

  // ---------- F6: the service key and the trash's inner workings ----------
  { const RUN = "11111111-1111-4111-8111-111111111111";
    must(svc(`select public.restore_begin('${RUN}', '{"mode":"replacement"}')`), "begin");
    const aid = arch("deal", "d2");
    const forge = svc(`insert into public.archived_history (id, tbl, record_id, op, changes, changed_at, changed_by, archive_id, restored_from, restored_source, restored_id) values (999999, 'deals', 'd2', 'update', '{"stage":{"from":"A","to":"B"}}', '2020-01-01', ${lit(LOGINS.ceo.id)}, ${lit(aid)}, '${RUN}', 'elsewhere.example.test', 7)`);
    ok("F6 the service key can't write archived_history directly (no grant)", forge.error?.code === "42501", forge.error);
    ok("F6 nor change or delete its rows", svc.count(`update public.archived_history set changed_by = null`).error?.code === "42501" && svc.count(`delete from public.archived_history`).error?.code === "42501");
    const tr = svc.rows(`select public.trash_restore(${lit(aid)}, null) as r`);
    ok("F6 the service key can't call trash_restore (no grant)", tr.error?.code === "42501", tr.error);
    const ta = svc.rows(`select public.trash_archive('deal', 'd4', null, null, 'trash') as r`);
    ok("F6 the service key can't call trash_archive (no grant)", ta.error?.code === "42501", ta.error);
    ok("F6 nothing planted: no history row carries the forged marks, and the deal is still in the trash", db.rows(`select count(*)::int n from public.history where restored_source = 'elsewhere.example.test'`)[0].n === 0 && db.rows(`select count(*)::int n from public.archives where id = ${lit(aid)} and restored_at is null`)[0].n === 1);
    ok("F6 the service key still reads every trash table (the backup)", ["archives", "archived_deals", "archived_bankers", "archived_notes", "archived_history"].every((t) => !svc.rows(`select * from public.${t}`).error));
    ok("F6 the service key still writes the trash's records (the restore script writes a backup's trash back)", ["archives", "archived_deals", "archived_bankers", "archived_notes"].every((t) => ["insert", "update", "delete"].every((p) => db.rows(`select has_table_privilege('service_role', 'public.${t}', '${p}') as x`)[0].x)));
    ok("F6 and still calls restore_trash_history (the restore script's way to write that history)", db.rows(`select has_function_privilege('service_role', 'public.restore_trash_history(uuid, text, jsonb)', 'execute') as x`)[0].x);
    const fx = db.rows(`select p.proname, has_function_privilege('anon', p.oid, 'execute') a, has_function_privilege('authenticated', p.oid, 'execute') u, has_function_privilege('service_role', p.oid, 'execute') s
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('trash_archive', 'trash_restore', 'trash_on_delete', 'trash_ids', 'refuse_id_change', 'stamp_update', 'log_change') order by 1`);
    ok("F6 the inner trash functions and the trigger-only functions: no execute for anon or logins; the trash's for nobody but the owner", fx.length === 7 && fx.every((f) => !f.a && !f.u) && fx.filter((f) => !["stamp_update", "log_change"].includes(f.proname)).every((f) => !f.s), fx);
    must(svc(`select public.restore_finish('${RUN}', '{}')`), "finish");
    restore(aid);
    ok("F6 logins' triggers still run without execute on them: a Corp Dev save is stamped and logged", (() => { const r = cd.count(`update public.deals set doc = doc || '{"stage":"NDA signed"}' where id = 'd2'`); const d = db.rows(`select updated_by from public.deals where id = 'd2'`)[0]; const h = db.rows(`select changed_by, op from public.history where record_id = 'd2' order by id desc limit 1`)[0]; return r.n === 1 && d.updated_by === LOGINS.corpdev.id && h.op === "update" && h.changed_by === LOGINS.corpdev.id; })());
  }
} finally {
  db.close();
}
done();
