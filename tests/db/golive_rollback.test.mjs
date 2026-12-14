// Going back, as each file's header and the README (section 5f, "How to go back") say: on a production-like project
// that has 0010 to 0013 and has been used since (a question from the CEO, snapshots, deals and a banker in the trash,
// one restored, one deleted by an old copy of the page). Each rollback block copied from ROLLBACK BEGIN to ROLLBACK
// END; the same block copied with the two lines around it (a note: nothing may happen); newest first, with what the
// text says is lost and kept checked against every row; forward again; the backup taken before the rollback putting
// the snapshots back. Then one at a time out of order.
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { startDb, skipWithoutPostgres, checker } from "./harness.mjs";
import { startBridge } from "./rest-bridge.mjs";
import { buildOldProject, fillProductionLike, useAfterGoLive, snapshotRows, diffRows, touched, pasteAsEditor, migrationPath, readText, fingerprint, goLiveStatus, rollbackBlock, rollbackWithItsMarks } from "./production-like.mjs";
import { behaviours, changed, backupOf, runScript } from "./golive-lib.mjs";

skipWithoutPostgres("db/golive_rollback");
const { ok, done } = checker();
const work = mkdtempSync(join(tmpdir(), "dd-golive-rb-"));
const FILES = [10, 11, 12, 13], text = (n) => readText(migrationPath(n));
const schemaOf = (db) => fingerprint(db).split(" | ")[0];
const status = (db) => { const s = goLiveStatus(db); return s.ok ? FILES.map((n) => (s.rows["00" + n] ? "t" : "f")).join("") : "ERROR " + s.error.message; };
const writes = (b) => Object.fromEntries(Object.entries(b).filter(([k]) => !/ reads deals \/ notes/.test(k)));   // what people can do (the counts they read move as the trash empties)
const dbs = [];
/** A deal still in the tracker with a question and an ordinary note on it (what behaviours() needs). */
const pickDeal = (db) => db.rows(`select d.id from public.deals d where exists (select 1 from public.notes n where n.doc->>'dealId' = d.id and n.doc->>'kind' = 'Question' and not (n.doc ? 'replyTo'))
  and exists (select 1 from public.notes n where n.doc->>'dealId' = d.id and n.doc->>'kind' = 'Update') order by d.id desc limit 1`)[0].id;
const used = (scale, opts) => { const db = startDb(); dbs.push(db); buildOldProject(db, { with0009: true }); const made = fillProductionLike(db, { scale, alerts: true }); for (const n of FILES) { const r = pasteAsEditor(db, text(n)); if (!r.ok) throw new Error(`00${n}: ${r.error.message}`); } return { db, made, use: useAfterGoLive(db, made.tracker, opts) }; };

try {
  // The schema with each set of files in place, from projects that never had the others (no data needed).
  const REF = {};
  { const d = startDb(); dbs.push(d); buildOldProject(d, { with0009: true }); d.seedLogins(); REF[""] = schemaOf(d); let have = []; for (const n of FILES) { pasteAsEditor(d, text(n)); have.push(n); REF[have.join()] = schemaOf(d); } d.close();
    const e = startDb(); dbs.push(e); buildOldProject(e, { with0009: true }); e.seedLogins(); for (const n of [10, 12, 13]) pasteAsEditor(e, text(n)); REF["10,12,13"] = schemaOf(e); pasteAsEditor(e, rollbackBlock(12)); pasteAsEditor(e, rollbackBlock(10)); pasteAsEditor(e, text(11)); REF["11,13 after 0010 went"] = schemaOf(e); e.close(); }

  // ================= newest first =================
  const { db, made, use } = used(0.3);
  const deal = pickDeal(db);
  const inTrash = () => db.rows(`select (select count(*)::int from public.archives where restored_at is null) as open, (select count(*)::int from public.archived_notes) as notes, (select count(*)::int from public.archived_history) as history`)[0];
  ok("the project in use: three snapshots, four records in the trash (one from an old page's delete), one restored", db.rows(`select count(*)::int as n from public.snapshots`)[0].n === 3 && inTrash().open === 4 && db.rows(`select count(*)::int as n from public.archives where via = 'delete'`)[0].n === 1 && inTrash().notes > 100, inTrash());
  const bk = await backupOf(db, join(work, "before-rollback"));
  ok("a backup first (it holds the snapshots and the trash)", bk.code === 0 && bk.counts.snapshots === 3 && bk.counts.archives === 5 && bk.counts.archived_notes === inTrash().notes, [bk.counts, bk.se]);
  for (const n of [13, 12, 11, 10]) {
    const f0 = fingerprint(db), r = pasteAsEditor(db, rollbackWithItsMarks(n));
    ok(`00${n}: its rollback copied with the two lines around it is only a note: no error, and nothing changes (so the text says which lines to copy)`, r.ok && r.out.trim() === "" && fingerprint(db) === f0, r.error);
  }
  const S = snapshotRows(db), B = writes(behaviours(db, deal));

  // ---- 0013
  let r = pasteAsEditor(db, rollbackBlock(13)), d = diffRows(S, snapshotRows(db, S));
  ok("0013 rolled back: the block from ROLLBACK BEGIN to ROLLBACK END runs with no error or warning", r.ok && !r.warnings.length, [r.error, r.warnings]);
  ok("0013 rolled back: every snapshot, withdrawal and weekly cutoff is gone, as its header warns, and nothing else lost or changed a row", JSON.stringify(touched(d)) === JSON.stringify({ "public.snapshot_schedules": { added: 0, removed: 1, changed: 0, dropped: true }, "public.snapshot_withdrawals": { added: 0, removed: 0, changed: 0, dropped: true }, "public.snapshots": { added: 0, removed: 3, changed: 0, dropped: true } }), touched(d));
  ok("0013 rolled back: the project is exactly one with 0010 to 0012; the status check says so; people can do what they could", schemaOf(db) === REF["10,11,12"] && status(db) === "tttf" && changed(B, writes(behaviours(db, deal))).length === 0, [status(db), changed(B, writes(behaviours(db, deal)))]);
  r = pasteAsEditor(db, rollbackBlock(13));
  ok("0013 rolled back a second time: no error, nothing changes", r.ok && schemaOf(db) === REF["10,11,12"], r.error);

  // ---- 0012
  r = pasteAsEditor(db, rollbackBlock(12)); d = diffRows(use.beforeTrash, snapshotRows(db, use.beforeTrash));
  const h = d["public.history"], lines = h.added.length ? db.rows(`select op, changes::text as c, count(*)::int as n from public.history where id in (${h.added.join(",")}) group by 1, 2 order by 2`) : [];
  ok("0012 rolled back: runs with no error or warning", r.ok && !r.warnings.length, [r.error, r.warnings]);
  ok("0012 rolled back: everything in the trash is back in the tracker exactly as it was (every deal, banker and note row compared with just before anything was moved: none lost, added or changed)", ["public.deals", "public.bankers", "public.notes"].every((t) => !d[t].added.length && !d[t].removed.length && !d[t].changed.length), touched(d));
  ok("0012 rolled back: the history lost and changed no line, and keeps who moved and restored what as ordinary 'update' lines (five moved, five put back: the one restored earlier and the four the rollback put back)", !h.removed.length && !h.changed.length && JSON.stringify(lines) === JSON.stringify([{ op: "update", c: '{"In the trash": {"to": "no", "from": "yes"}}', n: 5 }, { op: "update", c: '{"In the trash": {"to": "yes", "from": "no"}}', n: 5 }]), lines);
  ok("0012 rolled back: the project is exactly one with 0010 and 0011 ('as it was after 0011'); the status check says so; people can do what they could", schemaOf(db) === REF["10,11"] && status(db) === "ttff" && changed(B, writes(behaviours(db, deal))).length === 0, [status(db), changed(B, writes(behaviours(db, deal)))]);
  { const f0 = fingerprint(db), again = pasteAsEditor(db, rollbackBlock(12));
    ok("0012 rolled back a second time: stops with 'relation \"public.archives\" does not exist' (its header says to run it once) and changes nothing", !again.ok && again.error.code === "42P01" && again.error.message.includes('"public.archives"') && fingerprint(db) === f0, again.error); }

  // ---- 0011
  r = pasteAsEditor(db, rollbackBlock(11));
  ok("0011 rolled back: runs; the project is exactly one with 0010 only; the status check says so; people can do what they could", r.ok && !r.warnings.length && schemaOf(db) === REF["10"] && status(db) === "tfff" && changed(B, writes(behaviours(db, deal))).length === 0, [r.error, status(db)]);

  // ---- 0010
  { const lines = rollbackBlock(10).split("\n").filter((l) => l && !/^-- ROLLBACK (BEGIN|END)$/.test(l)).map((l) => "-- " + l).join("\n");   // as the header had it before: every line a note
    const naive = lines.split("-- ").join(""), f0 = fingerprint(db), x = pasteAsEditor(db, naive);
    ok("0010's rollback as it used to be written (two dashes before every line), the dashes removed by find-and-replace: a syntax error inside a function, nothing changed (the block is now copied as it is)", !x.ok && x.error.code === "42601" && /bookkeeping/.test(x.error.message) && fingerprint(db) === f0, x.error); }
  r = pasteAsEditor(db, rollbackBlock(10));
  ok("0010 rolled back: runs; the status check says none of the four is in place; people can do what they could", r.ok && !r.warnings.length && status(db) === "ffff" && changed(B, writes(behaviours(db, deal))).length === 0, [r.error, status(db)]);
  ok("0010 rolled back: its marks stay, as its header says (the restore_runs table and the three history columns), and nothing else differs from the project before go-live", schemaOf(db) !== REF[""] && db.rows(`select to_regclass('public.restore_runs') is not null as t, (select count(*)::int from pg_attribute where attrelid = 'public.history'::regclass and attname like 'restored%' and not attisdropped) as n`)[0].n === 3);
  { const t10 = text(10), nr = t10.slice(t10.indexOf("-- NOT RECOMMENDED BEGIN\n"), t10.indexOf("-- NOT RECOMMENDED END"));
    const x = startDb(); dbs.push(x); buildOldProject(x, { with0009: true }); x.seedLogins(); for (const n of [10]) pasteAsEditor(x, text(n)); pasteAsEditor(x, rollbackBlock(10));
    const y = pasteAsEditor(x, nr);
    ok("0010's 'not recommended' statements, copied the same way, remove the marks too: then the project is exactly as before go-live", /alter table public\.history drop constraint/.test(nr) && y.ok && schemaOf(x) === REF[""], y.error); x.close(); }

  // ---- forward again, and the snapshots back from the backup
  for (const n of FILES) { r = pasteAsEditor(db, text(n)); if (!r.ok) ok(`forward again: 00${n}`, false, r.error); }
  ok("forward again (the four files pasted in order): exactly as a clean in-order run; the status check says all four", schemaOf(db) === REF["10,11,12,13"] && status(db) === "tttt" && changed(B, writes(behaviours(db, deal))).length === 0, status(db));
  const bridge = await startBridge(db);
  let p = await runScript(bridge, "restore.mjs", [bk.file]);
  ok("the backup taken before the rollback, previewed in place: three snapshots to add; the trashed records are in the tracker now, so their trash entries are left out and said", p.code === 0 && /^  snapshots\s+3\s+0\s+3\s/m.test(p.so) && /were in the trash in the backup and are in the tracker here/.test(p.so) && /Ready to restore\./.test(p.so), p.so.slice(0, 1500));
  p = await runScript(bridge, "restore.mjs", [bk.file, "--apply", "--yes", "--keep-newer", "--operator", "Rehearsal"]);
  await bridge.close();
  ok("...and restored: 'a restore puts them back once this file is run again' (0013's header) holds", p.code === 0 && /snapshots 3/.test(p.so) && db.rows(`select count(*)::int as n from public.snapshots`)[0].n === 3 && db.rows(`select count(*)::int as n from public.archives where restored_at is null`)[0].n === 0, [p.so.slice(-500), p.se]);
  db.close();

  // ================= one at a time, out of order =================
  { const u = used(0.1), x = u.db, dl = pickDeal(x), B0 = writes(behaviours(x, dl));
    const f0 = fingerprint(x); r = pasteAsEditor(x, rollbackBlock(10));
    ok("0010 rolled back while 0012 is there: refused with a sentence saying which to roll back first, and nothing changes", !r.ok && r.error.message === "Roll back 0012_archive.sql first: it builds on the functions this would replace." && fingerprint(x) === f0, r.error);
    r = pasteAsEditor(x, rollbackBlock(11));
    ok("0011 rolled back on its own: the others keep working (the project is exactly one with 0010, 0012 and 0013; people can do what they could)", r.ok && schemaOf(x) === REF["10,12,13"] && status(x) === "tftt" && changed(B0, writes(behaviours(x, dl))).length === 0, [r.error, status(x)]);
    r = pasteAsEditor(x, text(11));
    ok("...and 0011 pasted again: back to all four", r.ok && schemaOf(x) === REF["10,11,12,13"] && status(x) === "tttt");
    const r12 = pasteAsEditor(x, rollbackBlock(12)), r10 = pasteAsEditor(x, rollbackBlock(10));
    ok("0012 then 0010 rolled back, leaving 0011 and 0013: both run, saves are still stamped and logged in the saver's name, and the status check says which two remain", r12.ok && r10.ok && status(x) === "ftft" && changed(B0, writes(behaviours(x, dl))).length === 0
      && (() => { x.q("corpdev2").count(`update public.deals set doc = doc || '{"keyStats":"after the rollbacks"}' where id = '${dl}'`); const st = x.rows(`select d.updated_by, (select changed_by from public.history where record_id = d.id order by id desc limit 1) as h from public.deals d where d.id = '${dl}'`)[0]; return st.updated_by === st.h && !!st.h; })(), [r12.error, r10.error, status(x)]);
    for (const n of FILES) pasteAsEditor(x, text(n));
    ok("...and forward again: exactly as a clean in-order run", schemaOf(x) === REF["10,11,12,13"] && status(x) === "tttt", status(x));
    x.close(); }
} finally {
  for (const d of dbs) { try { d.close(); } catch { /* already stopped */ } }
  rmSync(work, { recursive: true, force: true });
}
done();
