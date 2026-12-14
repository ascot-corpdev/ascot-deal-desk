// A defect in scripts/restore-lib.mjs found by the go-live rehearsal (this was restore_after_0010_rollback.pending.mjs),
// fixed: the restore now asks whether 0010's functions are there (restoreFunctions), not only its table, and falls
// back to settings row restore_log as before 0010. What used to happen:
//
// After 0010 has been rolled back exactly as its header says, `npm run restore` no longer works for any backup, an
// in-place restore included: the preview says "Ready to restore." and --apply stops at its first step,
//   Stopped while recording the restore in restore_runs: Could not find the function public.restore_begin(p_info, p_run)
//   in the schema cache. Nothing had been written yet.
// This is the moment a restore is most likely to be wanted: a go-live that went wrong, everything rolled back, and
// the backup taken just before it to be put back.
//
// Cause: readDestination() takes the restore_runs TABLE to mean "0010 is in place" (provenance: "restore_runs" in
// tables), and 0010's rollback keeps that table on purpose (it is one of the marks that tell restored rows apart); it
// drops the four functions. apply() then calls restore_begin.
// Smallest fix: decide by the function, not the table. For example in apply(), when restore_begin answers "function
// not found" (PGRST202 or 42883), fall back to recording the restore in settings row restore_log, as before 0010
// (and for a replacement project say that history and original stamps won't be kept until 0010 is run again).
// Until then: run 0010 again before restoring (README, section 10, and 0010's header say so).
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { startDb, skipWithoutPostgres, checker } from "./harness.mjs";
import { startBridge } from "./rest-bridge.mjs";
import { pasteAsEditor, rollbackBlock, goLiveStatus } from "./production-like.mjs";
import { runScript } from "./golive-lib.mjs";

skipWithoutPostgres("db/restore_after_0010_rollback");
const { ok, done } = checker();
const work = mkdtempSync(join(tmpdir(), "dd-rb-restore-")), db = startDb();
try {
  if (!db.applyMigrations().every((r) => r.ok)) throw new Error("migrations");
  db.seedLogins();
  db.q("corpdev").count(`insert into public.deals (id, doc) values ('d1', '{"codename":"Project Harbor","stage":"LOI"}')`);
  db.q("corpdev").count(`insert into public.notes (id, doc) values ('n1', '{"kind":"Update","text":"First call held","dealId":"d1"}')`);
  let bridge = await startBridge(db);
  let r = await runScript(bridge, "backup.mjs", ["--out", work]); await bridge.close();
  const file = join(work, readdirSync(work).find((f) => f.endsWith(".enc")));
  // after the backup: a bad edit and a deleted note, the things a restore is for
  db.q("corpdev2").count(`update public.deals set doc = doc || '{"codename":"Oops"}' where id = 'd1'`);
  db.q("corpdev2").count(`delete from public.notes where id = 'n1'`);
  // going back, newest first as each header says: 0017 and 0014 before 0012 (they need it), 0012 before 0010
  for (const n of [17, 14, 13, 12, 11, 10]) { const x = pasteAsEditor(db, rollbackBlock(n)); if (!x.ok) throw new Error(`rollback 00${n}: ${x.error.message}`); }
  ok("0010 to 0014 and 0017 rolled back as their headers say; restore_runs stays, as 0010's header says, and restore_begin is gone", Object.values(goLiveStatus(db).rows).every((v) => v === false) && db.rows(`select to_regclass('public.restore_runs') is not null as t, to_regprocedure('public.restore_begin(uuid,jsonb)') is null as f`)[0].t);
  bridge = await startBridge(db);
  r = await runScript(bridge, "restore.mjs", [file]);
  ok("the preview of the backup, in place: ready to restore", r.code === 0 && /This looks like an in-place restore/.test(r.so) && /Ready to restore\./.test(r.so), [r.so.slice(-400), r.se]);
  r = await runScript(bridge, "restore.mjs", [file, "--apply", "--yes", "--overwrite-newer", "--operator", "Rehearsal"]);
  await bridge.close();
  ok("the restore itself finishes (it does not stop at 'could not find the function public.restore_begin')", r.code === 0 && /Check: read back/.test(r.so), [r.so.slice(-300), r.se.slice(0, 400)]);
  ok("...and put back what was lost: the deal's name and the deleted note", db.rows(`select doc->>'codename' as c from public.deals where id = 'd1'`)[0].c === "Project Harbor" && db.rows(`select count(*)::int as n from public.notes where id = 'n1'`)[0].n === 1, db.rows(`select doc->>'codename' as c from public.deals where id = 'd1'`)[0]);
} finally { db.close(); rmSync(work, { recursive: true, force: true }); }
done();
