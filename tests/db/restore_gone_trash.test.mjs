// A defect in scripts/restore-lib.mjs found by the go-live rehearsal, kept as a regression suite now it is fixed (it was
// restore_gone_trash.pending.mjs; the fix: remap() empties every person uuid column as null, and a run that stopped
// before a trash entry's history brings it back). What used to happen:
//
// A restore into a replacement project (with 0010) of a backup that has a record in the trash stops, or loses the
// trashed record's history without saying so, when that record or its trash entry names someone with no login in the
// replacement project (mapped to "gone": a colleague whose login was removed, or one not recreated there):
//
//   1. the trashed record's HISTORY has a change by that person (archived_history.changed_by):
//      the first run stops with 'Stopped while bringing back the history of records in the trash ...: invalid input
//      syntax for type uuid: ""' after writing the trash entry and its records. Run again, as the message and the
//      README say, it answers "Restored: nothing needed writing" and "every restored record and history row matches
//      the backup": the trash history is never written (the entry is "already here", so its history is not looked at).
//   2. the TRASH ENTRY was made (or restored) by that person (archives.archived_by, archives.restored_by):
//      every run stops with 'Stopped while writing the trash (archives) ...: invalid input syntax for type uuid: ""'.
//      The restore can never finish; the snapshots and everything after the trash are never written.
//
// Cause: remap() turns a "gone" person's id into "" and then turns "" into null for history.changed_by and
// snapshots.created_by only. archived_history.changed_by, archives.archived_by and archives.restored_by are uuid
// columns too and keep "". Smallest fix, in remap(): null them the same way, e.g.
//   if (t === "history" || t === "archived_history") for (const h of out[t]) if (h.changed_by === "") h.changed_by = null;
//   if (t === "archives") for (const e of out[t]) for (const k of ["archived_by", "restored_by"]) if (e[k] === "") e[k] = null;
// and, so that a stopped run can be finished, bring back the trash history of entries that are already here when it is
// missing (trashHistoryAdd() looks only at entries this run adds), and count it in restore.mjs's final check.
// The README's table already promises "archives.archived_by, archives.restored_by: Mapped; gone empties it".
import { mkdtempSync, readdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { startDb, skipWithoutPostgres, checker } from "./harness.mjs";
import { startBridge, seedProject } from "./rest-bridge.mjs";
import { runScript } from "./golive-lib.mjs";

skipWithoutPostgres("db/restore_gone_trash");
const { ok, done } = checker();
const GONE_ID = "00000000-0000-4000-8000-00000000f001";
const B_IDS = { ceo: "bbbbbbbb-0000-4000-8000-000000000001", corpdev1: "bbbbbbbb-0000-4000-8000-000000000002", corpdev2: "bbbbbbbb-0000-4000-8000-000000000003" };

for (const which of ["history", "entry"]) {
  const work = mkdtempSync(join(tmpdir(), "dd-gone-trash-")), A = startDb(), B = startDb();
  try {
    for (const db of [A, B]) if (!db.applyMigrations().every((r) => r.ok)) throw new Error("migrations");
    A.seedLogins();
    // The live project: one deal, moved to the trash. "history": created by a Corp Dev login that was removed later.
    // "entry": moved to the trash by Corp Dev 2, who gets no login in the replacement project.
    if (which === "history") {
      A.sql(`insert into auth.users (id, email, email_confirmed_at) values ('${GONE_ID}', 'jlee@example.test', now());`, "supabase_admin");
      A.q("service").count(`insert into public.profiles (id, username, display_name, role) values ('${GONE_ID}', 'jlee', 'J. Lee', 'corpdev')`);
    }
    A.q(which === "history" ? { id: GONE_ID, username: "jlee" } : "corpdev").count(`insert into public.deals (id, doc) values ('d1', '{"codename":"Project Harbor"}')`);
    A.q(which === "history" ? "corpdev" : "corpdev2").rows(`select public.archive_deal('d1', (select updated_at from public.deals where id = 'd1')) as r`);
    if (which === "history") A.sql(`delete from auth.users where id = '${GONE_ID}';`, "supabase_admin");
    const inA = A.rows(`select (select count(*)::int from public.archives) as entries, (select count(*)::int from public.archived_deals) as deals, (select count(*)::int from public.archived_history) as history`)[0];
    const bridgeA = await startBridge(A);
    let r = await runScript(bridgeA, "backup.mjs", ["--out", work]); await bridgeA.close();
    const file = join(work, readdirSync(work).find((f) => f.endsWith(".enc")));
    const names = which === "history" ? ["ceo", "corpdev1", "corpdev2"] : ["ceo", "corpdev1"];
    seedProject(B, { users: names.map((u) => ({ id: B_IDS[u], email: u + "@example.test", app_metadata: {} })), tables: { profiles: names.map((u) => ({ id: B_IDS[u], username: u, display_name: u, role: u === "ceo" ? "ceo" : "corpdev" })) } });
    const bridgeB = await startBridge(B), map = join(work, "map.json");
    await runScript(bridgeB, "restore.mjs", [file, "--draft-map", map]);
    const m = JSON.parse(readFileSync(map, "utf8")); for (const u of m.users) if (!u.new) u.new = "gone"; m.status = "confirmed"; writeFileSync(map, JSON.stringify(m));
    r = await runScript(bridgeB, "restore.mjs", [file, "--map", map, "--apply", "--yes"]);
    const inB = () => B.rows(`select (select count(*)::int from public.archives) as entries, (select count(*)::int from public.archived_deals) as deals, (select count(*)::int from public.archived_history) as history, (select string_agg(status, ',') from public.restore_runs) as runs`)[0];
    const what = which === "history" ? "a trashed deal created by a login since removed (mapped to gone)" : "a deal moved to the trash by someone with no login in the replacement project (mapped to gone)";
    ok(`${what}: the restore finishes`, r.code === 0 && /Check: read back/.test(r.so), [r.so.slice(-300), r.se.slice(0, 400)]);
    ok(`${what}: the trash entry, its deal and its whole history are in the replacement project's trash`, inB().entries === inA.entries && inB().deals === inA.deals && inB().history === inA.history, [inA, inB()]);
    ok(`${what}: the gone person's id is empty there, not a broken value`, B.rows(`select count(*)::int as n from public.archives where archived_by is null or archived_by in (select id from auth.users)`)[0].n === inB().entries && B.rows(`select count(*)::int as n from public.archived_history where changed_by is not null and changed_by not in (select id from auth.users)`)[0].n === 0);
    ok(`${what}: one restore recorded, finished`, inB().runs === "finished", inB().runs);
    // and Restore from that trash gives the deal back with its history
    const back = B.q({ id: B_IDS.corpdev1, username: "corpdev1" }).rows(`select public.restore_archive((select id from public.archives limit 1)) as r`);
    ok(`${what}: restored from the replacement project's trash, the deal has its history again`, !back.error && B.rows(`select count(*)::int as n from public.history where record_id = 'd1'`)[0].n === inA.history + 1, [back.error, B.rows(`select op from public.history where record_id = 'd1' order by id`)]);
    await bridgeB.close();
  } finally { A.close(); B.close(); rmSync(work, { recursive: true, force: true }); }
}
done();
