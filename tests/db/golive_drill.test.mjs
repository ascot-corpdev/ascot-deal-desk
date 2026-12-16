// The recovery drill of README section 10, step by step, after go-live: the live project is a production-like one with
// 0010 to 0013 that has been used since (snapshots, records in the trash, one restored); the drill project is a second,
// empty database where every file in supabase/migrations/ is pasted in number order and the logins are made by the
// real `npm run logins -- add`, so their ids are new. The commands are the README's own (`npm run backup`, `npm run
// restore -- ...`), the passphrase and the word "restore" typed at the prompts where the README says they are asked
// for, and the backup goes where the README says it goes (a made-up home folder stands in for the owner's).
//
// The trashed records here are ones nobody since removed ever touched: with one that a removed login created or moved,
// the restore stops (tests/db/restore_gone_trash.pending.mjs, waiting for a fix in scripts/restore-lib.mjs).
import { mkdtempSync, rmSync, readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { startDb, skipWithoutPostgres, checker, LOGINS, lit } from "./harness.mjs";
import { startBridge } from "./rest-bridge.mjs";
import { startAuthFront } from "./auth-front.mjs";
import { buildOldProject, fillProductionLike, useAfterGoLive, pasteAsEditor, migrationPath, readText, goLiveStatus, REMOVED } from "./production-like.mjs";
import { runScript, tableCounts } from "./golive-lib.mjs";

skipWithoutPostgres("db/golive_drill");
const { ok, done } = checker();
const home = mkdtempSync(join(tmpdir(), "dd-golive-home-"));   // the owner's home folder, for ~/Documents/ascot-deal-desk-backups
const PASS = "correct horse battery staple";
const TABLES = ["profiles", "deals", "bankers", "notes", "history", "settings", "restore_runs", "archives", "archived_deals", "archived_bankers", "archived_notes", "archived_history", "snapshots"];
const dbA = startDb(), dbB = startDb();
const closers = [];
try {
  // ---------- the live project
  buildOldProject(dbA, { with0009: true });
  const made = fillProductionLike(dbA, { scale: 0.2, alerts: true });
  for (const n of [10, 11, 12, 13]) { const r = pasteAsEditor(dbA, readText(migrationPath(n))); if (!r.ok) throw new Error(r.error.message); }
  const use = useAfterGoLive(dbA, made.tracker, { plain: true });
  const bridgeA = await startBridge(dbA), frontA = await startAuthFront(dbA, bridgeA); closers.push(frontA, bridgeA);
  const envA = { childEnv: (x) => frontA.childEnv({ HOME: home, ...x }) };

  // ---------- step 1: back up, note the counts
  let r = await runScript(envA, "backup", [], { npm: true, typed: [["Passphrase for this backup", PASS], ["Type it again", PASS]] });
  const dir = join(home, "Documents", "ascot-deal-desk-backups"), files = existsSync(dir) ? readdirSync(dir) : [];
  const printed = Object.fromEntries([...r.so.matchAll(/^\s+([a-z_]+): (\d+)$/gm)].map((m) => [m[1], +m[2]])), have = tableCounts(dbA, TABLES);
  ok("step 1: npm run backup asks for the passphrase twice and saves ~/Documents/ascot-deal-desk-backups/ascot-deal-desk-YYYY-MM-DD-HHMM.enc", r.code === 0 && /Passphrase for this backup \(12\+ characters, not shown\)/.test(r.so) && /Type it again/.test(r.so) && files.length === 1 && /^ascot-deal-desk-\d{4}-\d\d-\d\d-\d{4}\.enc$/.test(files[0]), [r.so.slice(-400), r.se, files]);
  ok("step 1: the counts it prints are the live project's, table by table (the trash and the snapshots included)", TABLES.every((t) => printed[t] === have[t]) && printed.archives === 4 && printed.snapshots === 3 && printed.archived_notes > 0, [printed, have]);
  const file = join(dir, files[0]);
  r = await runScript(envA, "backup", ["status"], { npm: true });
  ok("npm run backup -- status: says the newest backup is fresh", r.code === 0 && /Newest backup: ascot-deal-desk-.*OK \(within 8 days\)/.test(r.so), [r.so, r.se]);

  // ---------- steps 2 and 3: a new project; every file in number order
  const pasted = dbB.migrationFiles().map((f) => ({ f: f.split("/").pop(), r: pasteAsEditor(dbB, readText(f)) }));
  ok("step 3: every file in supabase/migrations/ pasted whole, in number order, into the empty project: no error, no warning; the last is 0013, not 0010", pasted.every((x) => x.r.ok && !x.r.warnings.length) && pasted.length >= 13 && /^0010_/.test(pasted[9].f) && !/^0010_/.test(pasted[pasted.length - 1].f), pasted.filter((x) => !x.r.ok || x.r.warnings.length).map((x) => [x.f, x.r.error, x.r.warnings]));
  { const st = goLiveStatus(dbB).rows || {}, has = (n) => pasted.some((x) => x.f.startsWith(n + "_"));   // 0017 or 0018 left out under DB_SKIP_MIGRATIONS
    ok("step 3: the status check on the drill project says every file pasted is in place (0010 to 0014, 0017 and 0018)", Object.keys(st).length === 7 && Object.entries(st).every(([k, v]) => v === (!["0017", "0018"].includes(k) || has(k))), st); }

  // ---------- steps 4 and 5: point at the drill project; the logins, with the live project's usernames, roles and names
  const bridgeB = await startBridge(dbB), frontB = await startAuthFront(dbB, bridgeB); closers.push(frontB, bridgeB);
  const envB = { childEnv: (x) => frontB.childEnv({ HOME: home, ...x }) };
  r = await runScript(envA, "logins", ["list"], { npm: true });
  ok("step 5: npm run logins -- list (the live project) shows the usernames, names and roles to copy", r.code === 0 && ["'ceo'", "'corpdev1'", "'corpdev2'", "'CEO'", "'Corp Dev 1'", "'Corp Dev 2'"].every((w) => r.so.includes(w)), [r.so, r.se]);
  const added = [];
  for (const [u, role, name] of [["ceo", "ceo", "CEO"], ["corpdev1", "corpdev", "Corp Dev 1"], ["corpdev2", "corpdev", "Corp Dev 2"]]) added.push(await runScript(envB, "logins", ["add", u, role, name], { npm: true }));
  const profB = dbB.rows(`select id, username, display_name, role from public.profiles order by username`), by = Object.fromEntries(profB.map((p) => [p.username, p]));
  ok("step 5: npm run logins -- add, one command each: three logins in the drill project, each printed with a password", added.every((x) => x.code === 0 && /password/.test(x.so)) && profB.length === 3 && by.ceo.role === "ceo" && by.corpdev2.display_name === "Corp Dev 2", [added.map((x) => x.se), profB]);
  ok("step 5: their ids are new: none is an id of the live project", profB.every((p) => !Object.values(LOGINS).some((l) => l.id === p.id)));

  // ---------- step 6: preview and draft the mapping
  const map = join(dir, "drill-map.json");
  r = await runScript(envB, "restore", [file, "--draft-map", map], { npm: true, typed: [["Backup passphrase:", PASS]] });
  ok("step 6: it asks for the passphrase, and the preview's first line says a recovery into a replacement project", r.code === 0 && /Backup passphrase: /.test(r.so) && /This looks like a recovery into a replacement project: none of the backup's 3 logins are here with the same id/.test(r.so), [r.so.slice(0, 400), r.se]);
  ok("step 6: nothing written; history, the trash and the snapshots are all promised", /Nothing was written \(this was a preview\)/.test(r.so) && /history\s+\d+\s+0\s+change history: \d+ to bring back, marked as restored/.test(r.so) && /^  trash\s+4\s+0\s+4\s/m.test(r.so) && /^  snapshots\s+3\s+0\s+3\s/m.test(r.so) && dbB.rows(`select count(*)::int as n from public.deals`)[0].n === 0, r.so);
  const draft = JSON.parse(readFileSync(map, "utf8"));
  ok("step 6: drill-map.json maps the three logins by username to their new ids, and proposes 'gone' for the login removed long ago", draft.status === "proposal" && draft.users.length === 4 && ["ceo", "corpdev1", "corpdev2"].every((u) => draft.users.find((x) => x.oldUsername === u)?.new === by[u].id) && draft.users.find((x) => x.old === REMOVED.id)?.new === "gone", draft.users);
  draft.status = "confirmed"; writeFileSync(map, JSON.stringify(draft, null, 2));   // "Check drill-map.json and set "status": "confirmed""

  // ---------- step 7: restore
  r = await runScript(envB, "restore", [file, "--map", map, "--apply", "--operator", "Drill"], { npm: true, typed: [["Backup passphrase:", PASS], ['Type "restore" to write to', "restore"]] });
  ok('step 7: it asks to type "restore", writes, reads back and says every record and history row matches the backup', r.code === 0 && /Type "restore" to write to /.test(r.so) && /Check: read back, every restored record and history row matches the backup\./.test(r.so), [r.so.slice(-900), r.se]);

  // ---------- step 8: compare counts
  r = await runScript(envB, "restore", [file, "--map", map], { env: { BACKUP_PASSPHRASE: PASS } });
  const line = (t) => { const m = new RegExp(`^  ${t}\\s+(\\d+)\\s+(\\S+)\\s+(\\d+)\\s+(\\d+)\\s+(\\d+)`, "m").exec(r.so); return m ? { inFile: +m[1], add: +m[3], change: +m[4], unchanged: +m[5] } : null; };
  ok('step 8: the preview again: every table\'s "unchanged" equals its "in file", nothing to add or change, no history to bring back', ["bankers", "deals", "notes", "settings", "trash", "snapshots"].every((t) => { const l = line(t); return l && l.unchanged === l.inFile && l.add === 0 && l.change === 0; }) && /change history: 0 to bring back/.test(r.so), r.so);
  ok("step 8: ...and they match the counts from step 1", line("deals").inFile === printed.deals && line("bankers").inFile === printed.bankers && line("notes").inFile === printed.notes && line("settings").inFile === printed.settings && line("trash").inFile === printed.archives && line("snapshots").inFile === printed.snapshots);
  const haveB = tableCounts(dbB, TABLES);
  ok("the drill project holds what the live one holds, table by table: the tracker, the history, the trash with its history, the snapshots (logins are its own; restore_runs records this one restore)", TABLES.filter((t) => t !== "restore_runs").every((t) => haveB[t] === have[t]) && haveB.restore_runs === 1, [have, haveB]);
  ok("restore_runs: one restore, finished, by 'Drill', into a replacement project", (() => { const x = dbB.rows(`select status, operator, mode from public.restore_runs`)[0]; return x.status === "finished" && x.operator === "Drill" && x.mode === "replacement"; })());

  // ---------- relationships, attribution, permissions (the owner's acceptance test, on the drill project)
  const everything = ["deals", "bankers", "notes", "settings", "history", "archives", "archived_deals", "archived_bankers", "archived_notes", "archived_history", "snapshots"].map((t) => `select to_jsonb(x)::text as j from public.${t} x`).join(" union all ");
  const stray = [...Object.values(LOGINS).map((l) => l.id), REMOVED.id].filter((id) => dbB.rows(`select count(*)::int as n from (${everything}) q where j like ${lit("%" + id + "%")}`)[0].n > 0);
  ok("user ids: not one of the live project's ids (the removed login's included) is left anywhere in the drill project", stray.length === 0, stray);
  ok("attribution: what Corp Dev 1 wrote in the live project is Corp Dev 1's in the drill project; the removed login's name is kept without an id", dbB.rows(`select count(*)::int as n from public.notes where doc->>'authorId' = ${lit(by.corpdev1.id)} and doc->>'authorName' = 'Corp Dev 1'`)[0].n === dbA.rows(`select count(*)::int as n from public.notes where doc->>'authorId' = ${lit(LOGINS.corpdev.id)}`)[0].n
    && dbB.rows(`select count(*)::int as n from public.notes where doc->>'authorId' = '' and doc->>'authorName' = ${lit(REMOVED.name)}`)[0].n === dbA.rows(`select count(*)::int as n from public.notes where doc->>'authorId' = ${lit(REMOVED.id)}`)[0].n);
  ok("original stamps: every deal keeps its 'last saved' time", dbB.rows(`select count(*)::int as n from public.deals`)[0].n === dbA.rows(`select id, updated_at from public.deals`).filter((a) => Date.parse(dbB.rows(`select updated_at from public.deals where id = ${lit(a.id)}`)[0]?.updated_at) === Date.parse(a.updated_at)).length);
  const as = { corpdev: { id: by.corpdev1.id, username: "corpdev1" }, ceo: { id: by.ceo.id, username: "ceo" } };
  const n = (who, sql) => dbB.q(who).rows(sql).rows?.[0]?.n, deal = dbB.rows(`select id from public.deals order by id limit 1`)[0].id;
  ok("step 9, by the database: Corp Dev reads every deal and note; the CEO reads every deal, and every note but the alert records", n(as.corpdev, `select count(*)::int as n from public.deals`) === have.deals && n(as.corpdev, `select count(*)::int as n from public.notes`) === have.notes && n(as.ceo, `select count(*)::int as n from public.deals`) === have.deals
    && n(as.ceo, `select count(*)::int as n from public.notes`) === have.notes - dbA.rows(`select count(*)::int as n from public.notes where doc->>'kind' = 'Alert'`)[0].n);
  const q = { kind: "Question", text: "Drill question?", dealId: deal, createdAt: Date.now(), authorId: by.ceo.id, authorName: "CEO" };
  ok("step 9, by the database: Corp Dev can edit; the CEO can ask a question and can't edit; the CEO sees nothing of the trash", dbB.q(as.corpdev, { rollback: true }).count(`update public.deals set doc = doc || '{"nextStep":"Drill"}' where id = ${lit(deal)}`).n === 1
    && dbB.q(as.ceo, { rollback: true }).count(`insert into public.notes (id, doc) values ('qdrill', ${lit(JSON.stringify(q))})`).n === 1 && dbB.q(as.ceo, { rollback: true }).count(`update public.deals set doc = doc || '{"nextStep":"x"}' where id = ${lit(deal)}`).n === 0
    && n(as.ceo, `select count(*)::int as n from public.archives`) === 0 && n(as.corpdev, `select count(*)::int as n from public.archives where restored_at is null`) === 3);
  // the trash came back as the trash: restore one entry from it, in the drill project
  const entry = dbB.rows(`select id, record_id from public.archives where kind = 'deal' and restored_at is null order by id limit 1`)[0];
  const notesA = dbA.rows(`select count(*)::int as n from public.archived_notes where doc->>'dealId' = ${lit(entry.record_id)}`)[0].n, histA = dbA.rows(`select count(*)::int as n from public.archived_history where record_id = ${lit(entry.record_id)}`)[0].n;
  const back = dbB.q(as.corpdev).rows(`select public.restore_archive(${lit(entry.id)}) as r`);
  ok("the trash in the drill project works: Restore puts a deal back with its notes and its whole history (the history that was in the live project's trash, and the line for this restore)", !back.error && dbB.rows(`select count(*)::int as n from public.deals where id = ${lit(entry.record_id)}`)[0].n === 1
    && dbB.rows(`select count(*)::int as n from public.notes where doc->>'dealId' = ${lit(entry.record_id)}`)[0].n === notesA && dbB.rows(`select count(*)::int as n from public.history where record_id = ${lit(entry.record_id)}`)[0].n === histA + 1, [back.error, notesA, histA]);
  r = await runScript(envB, "logins", ["reset", "ceo"], { npm: true });
  ok("step 9: npm run logins -- reset <username> gives a password", r.code === 0 && /'ceo'/.test(r.so) && /password/.test(r.so), [r.so, r.se]);
  ok("the live project was not written to", bridgeA.log.every((l) => l.method === "GET") && frontA.log.length === 0, bridgeA.log.filter((l) => l.method !== "GET").slice(0, 3));
} finally {
  for (const c of closers) { try { await c.close(); } catch { /* closed */ } }
  dbA.close(); dbB.close(); rmSync(home, { recursive: true, force: true });
}
done();
