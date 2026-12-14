// Migration 0010 (supabase/migrations/0010_restore_provenance.sql): a restore into a replacement project keeps each
// record's original last-saved time and person and brings back the change history, marked as restored, through four
// functions only the service key may call. Checked here, on disposable databases (harness.mjs), with the real
// `npm run backup` and `npm run restore` through tests/db/rest-bridge.mjs:
//   1. the migration: applied twice, keeps data, and its rollback (the header's block, run as written) returns every
//      function and trigger to exactly what it was;
//   2. that nobody but the service key can reach the exception, by any route;
//   3. the drill with 0010: stamps, history, the record of the restore, ids, permissions, running it twice;
//   4. what the page's and the digest's history readers get, concurrent editing (compare-and-set), Realtime;
//   5. in place (stamps "now", as before), and a restore cut after every request, finished by running it again.
// Every name, company, address and id is made up.
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { startDb, skipWithoutPostgres, checker, ROOT, LOGINS, MIGRATIONS_DIR, lit } from "./harness.mjs";
import { startBridge, seedProject } from "./rest-bridge.mjs";
import { restClient } from "./postgrest.mjs";
import { cellOf, EXPECT, checkName, matches } from "./permission-matrix.mjs";
import { A, projectA } from "../scripts/synthetic-project.mjs";
import { decrypt } from "../../scripts/backup-lib.mjs";
import { GONE, eachUserRef } from "../../scripts/restore-lib.mjs";

skipWithoutPostgres("db/restore_provenance");
const { ok, done } = checker();
const PASS = "a long synthetic passphrase for provenance";
const MIG = join(MIGRATIONS_DIR, "0010_restore_provenance.sql");
const work = mkdtempSync(join(tmpdir(), "dd-provenance-"));
const canon = (x) => JSON.stringify(x, (k, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((key) => [key, v[key]])) : v));
const allStrings = (x, acc = []) => { if (typeof x === "string") acc.push(x); else if (x && typeof x === "object") for (const v of Object.values(x)) allStrings(v, acc); return acc; };
const TRACKER = ["bankers", "deals", "notes", "settings"];
const STACK = /\n\s+at |^\s+at |node:internal|^\s*\^\s*$/m;
const FNS = ["restore_begin(uuid, jsonb)", "restore_finish(uuid, jsonb)", "restore_rows(uuid, text, jsonb)", "restore_history(uuid, text, jsonb)"];
const DAY = 864e5, iso = (ms) => new Date(ms).toISOString();

const cli = (bridge, script, args) => new Promise((res) => {
  const p = spawn(process.execPath, [join(ROOT, "scripts", script), ...args], { cwd: ROOT, env: bridge.childEnv({ BACKUP_PASSPHRASE: PASS }) });
  let so = "", se = ""; p.stdout.on("data", (c) => (so += c)); p.stderr.on("data", (c) => (se += c)); p.stdin.end();
  p.on("close", (code) => res({ code, so, se }));
});
// a POST that changes nothing: the restore asking whether 0010's functions are there (restore_finish of a run that
// doesn't exist, refused), once per read of the project
const isCheck = (l) => l.rpc === "restore_finish" && l.args && l.args.p_run === "00000000-0000-4000-8000-000000000000";
const writes = (log) => log.filter((l) => l.method !== "GET" && !isCheck(l));
/** Every function in public (definition, owner-rights, settings, grants) and every trigger: what a rollback must restore. */
const fnState = (db) => canon({
  fns: db.rows(`select p.proname, pg_get_functiondef(p.oid) as def, p.proacl::text as acl from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' order by 1`),
  triggers: db.rows(`select c.relname, t.tgname, pg_get_triggerdef(t.oid) as def from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public', 'auth') and not t.tgisinternal order by 1, 2`),
  schemas: db.rows(`select nspname from pg_namespace where nspname not like 'pg\\_%' and nspname <> 'information_schema' order by 1`),
});

// ---------- the synthetic project A, with history that names people and one change from two days ago ----------
const NOW = Date.now();
const a = projectA();
// The CEO's question was closed by Corp Dev before the backup (closedAt) and is weeks old: what 0011 refuses from a
// login, which restore_rows (service key) writes all the same.
a.notes.find((n) => n.id === "n2").doc.closedAt = Date.parse("2026-12-01T10:16:00.000Z");
a.history.push(
  { id: 5, tbl: "deals", record_id: "d2", op: "update", changes: { stage: { from: "Screening", to: "LOI" }, teamIds: { from: [A.cd2], to: [A.cd2, A.gone] } }, changed_at: iso(NOW - 2 * DAY), changed_by: A.cd2 },
  { id: 6, tbl: "deals", record_id: "d3", op: "insert", changes: { doc: { codename: "Project Summit", teamIds: [A.cd1], createdBy: A.cd1, updatedBy: A.cd1, updatedByName: "A. Chen" } }, changed_at: "2026-11-02T09:00:00+00:00", changed_by: A.cd1 });
const usersA = [
  { id: A.ceo, email: "ceo@example.test", app_metadata: { provider: "email" } },
  { id: A.cd1, email: "corpdev1@example.test", app_metadata: { provider: "email" } },
  { id: A.cd2, email: "corpdev2@example.test", app_metadata: { provider: "email" } },
  { id: A.gone, email: "jlee@example.test", app_metadata: { provider: "email", dealdesk_removed: true, dealdesk_profile: { username: "jlee", display_name: "J. Lee", role: "corpdev" } } },
];
const B = { ceo: LOGINS.ceo.id, cd1: LOGINS.corpdev.id, noprofile: LOGINS.noprofile.id };
const usersB = [
  { id: B.ceo, email: "ceo@example.test", app_metadata: { provider: "email" } },
  { id: B.cd1, email: "corpdev1@example.test", app_metadata: { provider: "email" } },
  { id: B.noprofile, email: "former@example.test", app_metadata: { provider: "email" } },
];
const profilesB = [
  { id: B.ceo, username: "ceo", display_name: "CEO", role: "ceo", created_at: "2026-12-10T08:00:00+00:00" },
  { id: B.cd1, username: "corpdev1", display_name: "Corp Dev 1", role: "corpdev", created_at: "2026-12-10T08:00:00+00:00" },
];
const MAPPED = { [A.ceo]: B.ceo, [A.cd1]: B.cd1, [A.cd2]: null, [A.gone]: null };   // corpdev2 has no login in B: gone
function makeB() {
  const db = startDb();
  if (!db.applyMigrations().every((r) => r.ok)) throw new Error("migrations failed");
  seedProject(db, { users: usersB, tables: { profiles: profilesB, kensho_store: [{ id: "league:3", doc: { rows: [] } }] } });
  return db;
}
const snapshot = (db) => {
  const s = {};
  for (const t of TRACKER) s[t] = db.rows(`select id, doc, created_at, updated_at, updated_by from public.${t} order by id`).map((r) => canon([r.id, r.doc, Date.parse(r.created_at), Date.parse(r.updated_at), r.updated_by]));
  s.history = db.rows(`select tbl, record_id, op, changes, changed_at, changed_by, restored_source, restored_id, restored_from is not null as marked from public.history`).map((h) => canon({ ...h, changed_at: Date.parse(h.changed_at) })).sort();
  s.profiles = canon(db.rows(`select * from public.profiles order by id`));
  return s;
};

const dbs = [];
try {
  // ================= 1. the migration =================
  const dbM = startDb(); dbs.push(dbM);
  ok("1: migrations up to 0009 apply", dbM.applyMigrations({ upTo: 9 }).every((r) => r.ok));
  dbM.seedLogins();
  dbM.q("corpdev").count(`insert into public.deals (id, doc) values ('harbor', '{"codename":"Harbor"}')`);
  const before0010 = fnState(dbM);
  ok("1: 0010 applies on a project with data", dbM.applyFile(MIG).ok);
  ok("1: and keeps every row (history gets three empty columns)", dbM.rows(`select count(*)::int as n from public.history where restored_from is null and restored_source is null and restored_id is null`)[0].n === 1 && dbM.rows(`select doc->>'codename' as c from public.deals`)[0].c === "Harbor");
  const s1 = dbM.schemaDump(), d1 = dbM.dataDump();
  ok("1: 0010 applied a second time changes nothing (schema and data)", dbM.applyFile(MIG).ok && dbM.schemaDump() === s1 && dbM.dataDump() === d1);
  ok("1: row-level security on restore_runs; nothing granted to anon in public", dbM.rows(`select relrowsecurity from pg_class where relname = 'restore_runs'`)[0].relrowsecurity && dbM.rows(`select count(*)::int as n from information_schema.role_table_grants where grantee = 'anon' and table_schema = 'public'`)[0].n === 0);
  ok("1: the header's verification queries say what it promises", dbM.rows(`select string_agg(proname || ':' || prosecdef, ',' order by proname) as s from pg_proc where proname like 'restore\\_%'`)[0].s === "restore_begin:true,restore_finish:true,restore_history:true,restore_rows:true"
    && dbM.rows(`select has_function_privilege('authenticated', 'public.restore_rows(uuid, text, jsonb)', 'execute') as a, has_function_privilege('anon', 'public.restore_rows(uuid, text, jsonb)', 'execute') as b, has_function_privilege('service_role', 'public.restore_rows(uuid, text, jsonb)', 'execute') as c`).map((r) => [r.a, r.b, r.c]).join() === "false,false,true");
  // a restore's worth of marked data, so the rollback can be seen to keep it
  const svcM = dbM.q("service");
  svcM(`select public.restore_begin('00000000-0000-4000-8000-0000000000a1', '{"mode":"replacement"}')`);
  svcM(`select public.restore_history('00000000-0000-4000-8000-0000000000a1', 'a.example.test', '[{"tbl":"deals","record_id":"harbor","op":"insert","changes":{},"changed_at":"2026-11-02T09:00:00Z","source_id":7}]')`);
  const header = readFileSync(MIG, "utf8"), block = header.slice(header.indexOf("-- ROLLBACK BEGIN\n") + 18, header.indexOf("-- ROLLBACK END"));
  const rollback = block.split("\n").map((l) => l.replace(/^-- ?/, "")).join("\n");
  const rb = dbM.psql(`set role postgres;\n${rollback}`);   // the block has its own begin and commit
  ok("1: the rollback block in the header runs as written (as postgres, as the SQL editor does), between its own begin and commit, with no warning", rb.ok && header.includes("/*\n-- ROLLBACK BEGIN\nbegin;\n") && header.includes("\ncommit;\n-- ROLLBACK END\n*/\n") && !/\/\*|\*\//.test(block) && /^begin;/.test(rollback.trim()) && /commit;$/.test(rollback.trim()) && !/WARNING/.test(rb.stderr || ""), rb.error);
  ok("1: after the rollback every function, trigger, grant and schema is exactly as before 0010", fnState(dbM) === before0010, (() => { const x = JSON.parse(fnState(dbM)), y = JSON.parse(before0010); return { fns: x.fns.filter((f) => !y.fns.some((g) => canon(g) === canon(f))).map((f) => f.proname), triggers: x.triggers.length - y.triggers.length, schemas: x.schemas.join() }; })());
  ok("1: the rollback keeps restored data and its marks (restore_runs and the three history columns)", dbM.rows(`select count(*)::int as n from public.history where restored_source = 'a.example.test' and restored_id = 7`)[0].n === 1 && dbM.rows(`select count(*)::int as n from public.restore_runs`)[0].n === 1);
  dbM.q("corpdev").count(`update public.deals set doc = '{"codename":"Harbor","stage":"LOI"}' where id = 'harbor'`);
  ok("1: after the rollback the triggers stamp and log as before 0010", dbM.rows(`select updated_by from public.deals where id = 'harbor'`)[0].updated_by === LOGINS.corpdev.id && dbM.rows(`select changed_by from public.history order by id desc limit 1`)[0].changed_by === LOGINS.corpdev.id);
  ok("1: 0010 applies again after the rollback, to the same schema as the first time", dbM.applyFile(MIG).ok && dbM.schemaDump() === s1);

  // ================= 2. nobody but the service key can reach it =================
  const dbS = startDb(); dbs.push(dbS);
  dbS.applyMigrations(); dbS.seedLogins();
  dbS.q("corpdev").count(`insert into public.deals (id, doc) values ('harbor', '{"codename":"Harbor"}')`);
  const RUN = "00000000-0000-4000-8000-0000000000b1";
  const OLD = "2001-01-01T00:00:00+00:00";
  const rowsArg = JSON.stringify([{ id: "forged", doc: { codename: "Forged" }, created_at: OLD, updated_at: OLD, updated_by: LOGINS.corpdev2.id }]);
  const histArg = JSON.stringify([{ tbl: "deals", record_id: "harbor", op: "update", changes: { stage: { from: "LOI", to: "Closed" } }, changed_at: OLD, changed_by: LOGINS.corpdev2.id, source_id: 1 }]);
  const calls = {
    restore_begin: `select public.restore_begin('${RUN}', '{"mode":"replacement"}')`,
    restore_rows: `select public.restore_rows('${RUN}', 'deals', ${lit(rowsArg)})`,
    restore_history: `select public.restore_history('${RUN}', 'x.example.test', ${lit(histArg)})`,
    restore_finish: `select public.restore_finish('${RUN}', '{}')`,
  };
  for (const who of ["corpdev", "ceo", "noprofile", "anon"]) {
    for (const [fn, sql] of Object.entries(calls)) {
      const r = dbS.q(who, { rollback: true })(sql);
      ok(`2: ${who} calling ${fn} directly: permission denied (42501)`, r.error?.code === "42501" && /permission denied for function/.test(r.error.message), r.error);
    }
    const viaRpc = await restClient(dbS, who).rpc("restore_rows", { p_run: RUN, p_table: "deals", p_rows: JSON.parse(rowsArg) });
    ok(`2: ${who} through PostgREST's RPC (POST /rest/v1/rpc/restore_rows): ${who === "anon" ? 401 : 403}, 42501`, viaRpc.error?.code === "42501" && viaRpc.status === (who === "anon" ? 401 : 403), viaRpc);
  }
  for (const who of ["corpdev", "ceo", "noprofile", "anon", "service"]) {
    const ins = dbS.q(who, { rollback: true })(`insert into deal_desk_private.restoring (txid, run) values (txid_current(), '${RUN}')`);
    const sel = dbS.q(who, { rollback: true }).rows(`select * from deal_desk_private.restoring`);
    ok(`2: ${who} can neither write nor read the restore mark (no use of its schema)`, ins.error?.code === "42501" && sel.error?.code === "42501", [ins.error, sel.error]);
  }
  const cd = dbS.q("corpdev", { rollback: true });
  for (const setting of ["deal_desk.restoring", "deal_desk.restore", "app.restore", "request.restore"]) {
    const r = cd.rows(`select set_config(${lit(setting)}, 'on', true) as s, (select 1 from (select 1) x) as y`);
    const w = dbS.q("corpdev").count(`with s as (select set_config(${lit(setting)}, '${RUN}', true)) insert into public.deals (id, doc, created_at, updated_at, updated_by) select 'try_${setting.replace(/\W/g, "_")}', '{}', '${OLD}', '${OLD}', '${LOGINS.corpdev2.id}' from s`);
    const row = dbS.rows(`select updated_at > now() - interval '1 minute' as fresh, updated_by from public.deals where id = 'try_${setting.replace(/\W/g, "_")}'`)[0];
    ok(`2: Corp Dev setting ${setting} themselves and inserting with old stamps: stamped now in their own name (there is no setting to set)`, !r.error && w.n === 1 && row.fresh && row.updated_by === LOGINS.corpdev.id, [w, row]);
  }
  // (Through PostgREST a login runs no SQL of its own: its role comes from its signed token, so it can't switch to the
  // service role. The harness's SQL runs under PostgREST's own login, which may, so that isn't tested here.)
  ok("2: Corp Dev can't write the history, marked as restored or not (row-level security)", dbS.q("corpdev", { rollback: true }).count(`insert into public.history (tbl, record_id, op, restored_from, restored_source, restored_id) values ('deals', 'harbor', 'update', '${RUN}', 'x', 1)`).error?.code === "42501");
  ok("2: Corp Dev can't write restore_runs (no grant)", dbS.q("corpdev", { rollback: true }).count(`insert into public.restore_runs (id, mode) values ('${RUN}', 'replacement')`).error?.code === "42501");
  const svc = dbS.q("service");
  const plain = svc.count(`insert into public.deals (id, doc, created_at, updated_at, updated_by) values ('svc_plain', '{}', '${OLD}', '${OLD}', '${LOGINS.corpdev2.id}')`);
  const pr = dbS.rows(`select updated_at > now() - interval '1 minute' as fresh, updated_by from public.deals where id = 'svc_plain'`)[0];
  ok("2: even the service key, writing a record directly (not through restore_rows), is stamped now with nobody", plain.n === 1 && pr.fresh && pr.updated_by === null, pr);
  ok("2: the service key can't write restore_runs directly", svc.count(`insert into public.restore_runs (id, mode) values ('${RUN}', 'replacement')`).error?.code === "42501");
  ok("2: before restore_begin, restore_rows and restore_history refuse (no started replacement restore)", svc(calls.restore_rows).error?.code === "P0002" && svc(calls.restore_history).error?.code === "P0002");
  ok("2: restore_begin as the service key records the restore", svc(calls.restore_begin).ok && dbS.rows(`select status, mode from public.restore_runs where id = '${RUN}'`)[0].status === "started");
  const markedDirect = svc.count(`insert into public.history (tbl, record_id, op, changed_at, restored_from, restored_source, restored_id) values ('deals', 'harbor', 'update', '${OLD}', '${RUN}', 'x.example.test', 1)`);
  ok("2: the service key writing a history row marked as restored directly (not through restore_history): refused by the guard", markedDirect.error?.code === "42501" && /restore_history only/.test(markedDirect.error.message), markedDirect);
  ok("2: restore_rows refuses tables a restore doesn't write (history, profiles)", svc(`select public.restore_rows('${RUN}', 'history', '[]')`).error?.code === "22023" && svc(`select public.restore_rows('${RUN}', 'profiles', '[]')`).error?.code === "22023");
  ok("2: restore_rows refuses an updated_by that is no login here", svc(`select public.restore_rows('${RUN}', 'deals', ${lit(JSON.stringify([{ id: "x1", doc: {}, updated_by: "cccccccc-0000-4000-8000-000000000001" }]))})`).error?.code === "23503");
  ok("2: restore_rows as the service key keeps the original stamps on a new record", svc(calls.restore_rows).ok && (() => { const r = dbS.rows(`select updated_at, updated_by, created_at from public.deals where id = 'forged'`)[0]; return Date.parse(r.updated_at) === Date.parse(OLD) && r.updated_by === LOGINS.corpdev2.id && Date.parse(r.created_at) === Date.parse(OLD); })());
  ok("2: ... and leaves no mark behind (the mark lives only inside its own transaction)", dbS.rows(`select count(*)::int as n from deal_desk_private.restoring`)[0].n === 0);
  ok("2: ... and logs nothing for it (its history comes from the file)", dbS.rows(`select count(*)::int as n from public.history where record_id = 'forged'`)[0].n === 0);
  const before = dbS.rows(`select updated_at from public.deals where id = 'harbor'`)[0].updated_at;
  svc(`select public.restore_rows('${RUN}', 'deals', ${lit(JSON.stringify([{ id: "harbor", doc: { codename: "Harbor", stage: "Closed" }, created_at: OLD, updated_at: OLD, updated_by: LOGINS.corpdev2.id }]))})`);
  const hb = dbS.rows(`select updated_at, updated_by from public.deals where id = 'harbor'`)[0];
  ok("2: a record that already exists is stamped now, never moved back in time, and logged as an ordinary update", Date.parse(hb.updated_at) >= Date.parse(before) && hb.updated_by === null && dbS.rows(`select op, changed_by from public.history where record_id = 'harbor' order by id desc limit 1`)[0].op === "update", hb);
  ok("2: restore_history as the service key: added once, marked, original time and person", svc(calls.restore_history).ok && svc(calls.restore_history).ok && dbS.rows(`select count(*)::int as n from public.history where restored_from = '${RUN}' and restored_source = 'x.example.test' and restored_id = 1 and changed_at = '${OLD}' and changed_by = '${LOGINS.corpdev2.id}'`)[0].n === 1);
  ok("2: a restored row's marks can't be changed afterwards, the service key included", svc.count(`update public.history set restored_source = 'y.example.test' where restored_id = 1`).error?.code === "42501" && svc.count(`update public.history set restored_from = null, restored_source = null, restored_id = null where restored_id = 1`).error?.code === "42501");
  ok("2: original history can't be passed off as restored (marking a trigger-written row)", svc.count(`update public.history set restored_from = '${RUN}', restored_source = 'x', restored_id = 99 where restored_from is null`).error?.code === "42501");
  ok("2: restore_finish closes it; afterwards nothing more can be written under that restore", svc(calls.restore_finish).ok && svc(calls.restore_rows).error?.code === "P0002" && svc(calls.restore_finish).error?.code === "P0002");
  ok("2: an in-place restore record can't be used to keep stamps", svc(`select public.restore_begin('00000000-0000-4000-8000-0000000000b2', '{"mode":"in-place"}')`).ok && svc(`select public.restore_rows('00000000-0000-4000-8000-0000000000b2', 'deals', ${lit(rowsArg)})`).error?.code === "P0002");

  // ================= 3. the drill with 0010 =================
  const dbA = startDb(); dbs.push(dbA);
  ok("3: A with every migration", dbA.applyMigrations().every((r) => r.ok));
  seedProject(dbA, { users: usersA, tables: a });
  const bridgeA = await startBridge(dbA);
  let r = await cli(bridgeA, "backup.mjs", ["--out", work]);
  const file = join(work, readdirSync(work).find((f) => f.endsWith(".enc")));
  const saved = decrypt(readFileSync(file, "utf8"), PASS);
  ok("3: backup of A (restore_runs read too, empty)", r.code === 0 && saved.tables.history.length === 6 && Array.isArray(saved.tables.restore_runs) && "restored_from" in saved.tables.history[0], [r.so, r.se]);
  await bridgeA.close();

  const dbB = makeB(); dbs.push(dbB);
  dbB.psql(`select pg_create_logical_replication_slot('drill', 'test_decoding')`);
  const bridgeB = await startBridge(dbB);
  const hostA = new URL(bridgeA.url).host;
  const mapFile = join(work, "map.json");
  r = await cli(bridgeB, "restore.mjs", [file, "--draft-map", mapFile]);
  const draft = JSON.parse(readFileSync(mapFile, "utf8"));
  draft.users.find((u) => u.old === A.cd2).new = GONE; draft.status = "confirmed";
  writeFileSync(mapFile, JSON.stringify(draft));
  r = await cli(bridgeB, "restore.mjs", [file, "--map", mapFile]);
  ok("3: the preview says, in one line, that original stamps and history will be brought back", r.code === 0 && r.so.includes("History and original stamps: each record keeps its original last-saved time and person (mapped), and the change history is brought back, marked as restored.") && /history\s+6\s+0\s+change history: 6 to bring back, marked as restored/.test(r.so) && r.so.includes("Ready to restore."), r.so);
  const t0 = Date.now() - 1000;
  r = await cli(bridgeB, "restore.mjs", [file, "--map", mapFile, "--apply", "--yes", "--operator", "Drill operator"]);
  ok("3: apply: finishes and checks records and history", r.code === 0 && r.so.includes("every restored record and history row matches the backup"), [r.so.slice(-500), r.se]);
  ok("3: the writes were restore_begin, restore_rows per table and batch, restore_history, restore_finish (no plain upserts, no restore_log)", canon(writes(bridgeB.log).map((l) => l.rpc || l.table)) === canon(["restore_begin", "restore_rows", "restore_rows", "restore_rows", "restore_rows", "restore_history", "restore_finish"]), writes(bridgeB.log).map((l) => l.rpc || l.table));
  const rowsB = Object.fromEntries(TRACKER.map((t) => [t, dbB.rows(`select * from public.${t} order by id`)]));
  const stampsOk = TRACKER.every((t) => rowsB[t].every((x) => { const o = saved.tables[t].find((s) => s.id === x.id); return o && Date.parse(x.updated_at) === Date.parse(o.updated_at) && x.updated_by === (o.updated_by ? MAPPED[o.updated_by] ?? null : null) && Date.parse(x.created_at) === Date.parse(o.created_at); }));
  ok("3: every record keeps its original updated_at and created_at, and updated_by mapped (corpdev2 and the removed login: empty)", stampsOk && rowsB.deals.find((d) => d.id === "d1").updated_by === null && rowsB.notes.find((n) => n.id === "n2").updated_by === B.ceo, rowsB.deals.map((d) => [d.id, d.updated_at, d.updated_by]));
  const q2 = rowsB.notes.find((n) => n.id === "n2").doc, q2a = a.notes.find((n) => n.id === "n2").doc;
  ok("3: with 0011 in place, the closed, weeks-old CEO question is restored exactly (closedAt and createdAt kept)", q2.closedAt === q2a.closedAt && q2.createdAt === q2a.createdAt && q2.kind === "Question" && dbB.rows(`select with_check from pg_policies where policyname = 'insert: questions from any login'`)[0]?.with_check.includes("jsonb_object_keys"), q2);
  ok("3: no settings row restore_log (restore_runs records it instead)", !rowsB.settings.some((s) => s.id === "restore_log"));
  const histB = dbB.rows(`select * from public.history order by changed_at, id`);
  const runB = dbB.rows(`select * from public.restore_runs`);
  ok("3: restore_runs: one finished replacement restore, who, which backup, from where, what it wrote", runB.length === 1 && runB[0].status === "finished" && runB[0].mode === "replacement" && runB[0].operator === "Drill operator" && runB[0].backup_file === file.split("/").pop() && runB[0].source === hostA && runB[0].result.written.history === 6 && Date.parse(runB[0].backup_taken_at) === Date.parse(saved.createdAt), runB);
  ok("3: the history is A's six rows and nothing else (no row for the restore's own writes)", histB.length === 6 && histB.every((h) => h.restored_from === runB[0].id && h.restored_source === hostA), histB.map((h) => [h.op, h.record_id, h.restored_from]));
  const byOrig = Object.fromEntries(histB.map((h) => [h.restored_id, h]));
  ok("3: each history row keeps its original time and row number, and its person mapped", a.history.every((o) => { const h = byOrig[o.id]; return h && Date.parse(h.changed_at) === Date.parse(o.changed_at) && h.changed_by === (MAPPED[o.changed_by] ?? null) && h.op === o.op && h.record_id === o.record_id; }), histB);
  ok("3: ids inside the history are mapped too: corpdev2 and the removed login leave a team change; a restored insert's team, creator and last saver are B's", canon(byOrig[5].changes.teamIds) === canon({ from: [], to: [] }) && canon(byOrig[6].changes.doc.teamIds) === canon([B.cd1]) && byOrig[6].changes.doc.createdBy === B.cd1 && byOrig[6].changes.doc.updatedBy === B.cd1, [byOrig[5].changes, byOrig[6].changes]);
  const everything = dbB.rows(`select to_jsonb(x) as j from (select * from public.deals union all select * from public.bankers union all select * from public.notes union all select * from public.settings) x`).map((x) => x.j).concat(histB, runB);
  ok("3: none of A's ids anywhere in B", !allStrings(everything).some((s) => Object.values(A).includes(s)));
  const seenIds = new Set(); for (const t of [...TRACKER, "history"]) for (const row of t === "history" ? histB : rowsB[t]) eachUserRef(t, row, (id) => { seenIds.add(id); return undefined; });
  ok("3: every user id in every place, the history included, is one of B's logins", [...seenIds].every((id) => id === B.ceo || id === B.cd1), [...seenIds]);
  const runsAs = (who) => dbB.q(who).rows(`select id from public.restore_runs`);
  ok("3: restore_runs is readable by Corp Dev and the CEO, not by a login with no profile (no rows) or anon (no grant)", runsAs("corpdev").rows?.length === 1 && runsAs("ceo").rows?.length === 1 && runsAs("noprofile").rows?.length === 0 && runsAs("anon").error?.code === "42501");
  const notesAs = (who) => dbB.q(who).rows(`select id from public.notes where id in ('n2', 'n3', 'n5')`).rows?.map((x) => x.id).sort().join();
  ok("3: the CEO reads the restored question and not the Alert note", notesAs("ceo") === "n2,n3" && notesAs("corpdev") === "n2,n3,n5");
  const tablesB = dbB.rows(`select tablename from pg_tables where schemaname = 'public' order by 1`).map((x) => x.tablename);
  const wrong = [];
  for (const table of tablesB) for (const who of ["corpdev", "ceo", "noprofile", "anon"]) { const got = cellOf(dbB, who, table); for (const op of ["select", "insert", "update", "delete"]) if (!matches(got[op], EXPECT[table][who][op])) wrong.push(checkName(table, who, op) + ` (got ${got[op]})`); }
  ok("3: permissions afterwards: the whole matrix, restore_runs included", canon(tablesB) === canon(Object.keys(EXPECT).sort()) && wrong.length === 0, wrong);
  const wal = dbB.rows(`select data from pg_logical_slot_get_changes('drill', null, null)`).map((x) => x.data);
  ok("3: Realtime: the restore's writes are ordinary row inserts in the database's change stream (what Realtime reads), for deals, bankers and notes", ["deals", "bankers", "notes"].every((t) => wal.filter((d) => d.startsWith(`table public.${t}: INSERT:`)).length === rowsB[t].length) && dbB.rows(`select string_agg(tablename, ',' order by tablename) as t from pg_publication_tables where pubname = 'supabase_realtime'`)[0].t === "bankers,deals,notes", wal.length);
  dbB.psql(`select pg_drop_replication_slot('drill')`);

  // the page's and the digest's history readers, exactly as they query (web/index.html, supabase/functions/digest)
  const ceoC = restClient(dbB, "ceo"), sevenDays = iso(Date.now() - 7 * DAY);
  const chg = await ceoC.from("history").select("tbl,record_id,op,changes,changed_at,changed_by").gte("changed_at", sevenDays).order("changed_at", { ascending: false }).limit(300);
  ok("3: loadChanges / changeItems (\"What changed\", 7 days): only the change A made two days ago, at its own time; no restored record counts as new this week", chg.data.length === 1 && chg.data[0].record_id === "d2" && chg.data[0].changes.stage.to === "LOI" && Date.parse(chg.data[0].changed_at) === Date.parse(a.history[4].changed_at), chg.data);
  const digestRows = (await restClient(dbB, "service").from("history").select("tbl,record_id,op,changes,changed_at").gte("changed_at", sevenDays).order("changed_at", { ascending: false })).data.filter((x) => x.tbl === "deals");
  ok("3: the weekly digest's \"What changed in the last 7 days\" sees the same one change", digestRows.length === 1 && digestRows[0].record_id === "d2");
  const ins = await ceoC.from("history").select("id,record_id,op,changes,changed_at").eq("tbl", "deals").in("op", ["insert", "update"]).order("changed_at", { ascending: true }).limit(500);
  ok("3: the Insights history reader: stage moves and creations in their original order and dates (none dated today)", canon(ins.data.map((x) => [x.op, x.record_id])) === canon([["insert", "d1"], ["insert", "d3"], ["update", "d1"], ["update", "d2"]]) && ins.data.every((x) => Date.parse(x.changed_at) < t0), ins.data.map((x) => [x.op, x.record_id, x.changed_at]));
  const one = await ceoC.from("history").select("op,changes,changed_at,changed_by").eq("tbl", "deals").eq("record_id", "d1").order("changed_at", { ascending: false }).limit(40);
  ok("3: loadHistory (a deal's own history): its rows, newest first, by B's login or nobody (shown as \"Someone\")", one.data.length === 2 && one.data[0].op === "update" && one.data[0].changed_by === null && one.data[1].changed_by === B.cd1, one.data);

  // running it again
  const s2 = snapshot(dbB);
  r = await cli(bridgeB, "restore.mjs", [file, "--map", mapFile, "--apply", "--yes"]);
  ok("3: restoring the same backup again writes no record and no history row (only a second, finished restore_runs entry)", r.code === 0 && canon(snapshot(dbB)) === canon(s2) && dbB.rows(`select count(*)::int as n from public.restore_runs where status = 'finished'`)[0].n === 2, [r.so.slice(-300), r.se]);

  // ================= 4. concurrent editing =================
  const page = restClient(dbB, "corpdev");
  const load = async (id) => (await page.from("deals").select("id,doc,updated_at,updated_by").eq("id", id).maybeSingle()).data;
  const cas = async (row, patch) => (await page.from("deals").update({ doc: { ...row.doc, ...patch } }).eq("id", row.id).eq("updated_at", row.updated_at).select("id")).data;
  const d2 = await load("d2");
  ok("4: a restored record (original, older updated_at) saves normally with compare-and-set", (await cas(d2, { nextStep: "Call the broker" })).length === 1 && Date.parse((await load("d2")).updated_at) >= t0);
  const d3edit = await load("d3"); await cas(d3edit, { stage: "Dead" });
  const pageBefore = await load("d3");            // a page that loaded d3 before the next restore
  const s3 = snapshot(dbB);
  r = await cli(bridgeB, "restore.mjs", [file, "--map", mapFile, "--apply", "--yes", "--overwrite-newer"]);
  const d3after = await load("d3");
  ok("4: a restore that overwrites a record someone has open: the record moves forward in time (stamped now), never back", r.code === 0 && d3after.doc.stage === "Screening" && Date.parse(d3after.updated_at) > Date.parse(pageBefore.updated_at) && d3after.updated_by === null, [d3after, r.se]);
  ok("4: the page that loaded it before the restore conflicts (compare-and-set matches nothing) instead of overwriting the restore", (await cas(pageBefore, { stage: "Closed" })).length === 0 && (await load("d3")).doc.stage === "Screening");
  const hd3 = dbB.rows(`select op, changes, changed_by, restored_from from public.history where record_id = 'd3' order by id desc limit 1`)[0];
  ok("4: that overwrite is logged like any other update (now, nobody, not marked as restored)", hd3.op === "update" && hd3.changes.stage.from === "Dead" && hd3.changed_by === null && hd3.restored_from === null, hd3);
  ok("4: and records back from the file are unchanged by it", TRACKER.every((t) => t === "deals" || canon(snapshot(dbB)[t]) === canon(s3[t])));
  await bridgeB.close();

  // ================= 5. in place with 0010: stamps now, as before =================
  const asA = dbA.q({ id: A.cd1, username: "corpdev1" });
  asA.count(`update public.deals set doc = doc || '{"stage":"Closed"}' where id = 'd1'`);
  dbA.q("service").count(`delete from public.deals where id = 'd3'`);   // a real delete (a Corp Dev delete moves it to the trash since 0012, and an in-place restore then leaves it there)
  const hA0 = dbA.rows(`select count(*)::int as n from public.history`)[0].n;
  const bridgeA2 = await startBridge(dbA);
  r = await cli(bridgeA2, "restore.mjs", [file]);
  ok("5: in place: the preview says the restore stamps what it writes now and keeps this project's history", r.so.includes("History and original stamps: a restore into the same project stamps what it writes with the time of the restore and keeps this project's own history"), r.so);
  const tA = Date.now() - 1000;
  r = await cli(bridgeA2, "restore.mjs", [file, "--apply", "--yes", "--overwrite-newer"]);
  const d1A = dbA.rows(`select * from public.deals where id in ('d1', 'd3') order by id`);
  const newHist = dbA.rows(`select op, record_id, changed_by, restored_from from public.history order by id`).slice(hA0);
  ok("5: in place: records written by the restore are stamped now with nobody (updated_at never moves back in the same project)", r.code === 0 && d1A.length === 2 && d1A.every((x) => Date.parse(x.updated_at) >= tA && x.updated_by === null) && d1A[0].doc.stage === "Diligence", [d1A, r.se]);
  ok("5: in place: the history logs it as before (an update and an insert, nobody, not marked), and nothing is brought back from the file", canon(newHist.map((h) => [h.op, h.record_id, h.changed_by, h.restored_from]).sort()) === canon([["insert", "d3", null, null], ["update", "d1", null, null]]), newHist);
  ok("5: in place: restore_runs records it (mode in-place, finished); no restore_log row", canon(dbA.rows(`select mode, status from public.restore_runs`)) === canon([{ mode: "in-place", status: "finished" }]) && dbA.rows(`select count(*)::int as n from public.settings where id = 'restore_log'`)[0].n === 0);
  await bridgeA2.close();

  // ================= 6. a restore with 0010 cut after every request =================
  const freshB = makeB(); dbs.push(freshB);
  const empty = snapshot(freshB);
  const wipe = (db) => { const x = db.psql(`truncate public.deals, public.bankers, public.notes, public.settings, public.history, public.restore_runs restart identity cascade;`); if (!x.ok) throw new Error(x.error.message); };
  const mapFor = (br) => { const f = join(work, `map-${br.port}.json`); writeFileSync(f, JSON.stringify({ ...draft, destination: new URL(br.url).host })); return f; };
  let br = await startBridge(freshB);
  r = await cli(br, "restore.mjs", [file, "--map", mapFor(br), "--apply", "--yes"]);
  const clean = snapshot(freshB), cleanLog = br.log.slice();
  await br.close();
  const total = cleanLog.length, writeAt = writes(cleanLog).map((l) => l.n);
  ok(`6: the clean restore to compare with (${total} requests, ${writeAt.length} writes)`, r.code === 0 && writeAt.length === 7, cleanLog.map((l) => l.shape));
  const cases = [...Array.from({ length: total }, (_, n) => ({ n, mode: "before" })), ...writeAt.map((n) => ({ n, mode: "after" }))];
  const pool = [freshB]; for (let i = 1; i < 4; i++) { const x = makeB(); dbs.push(x); pool.push(x); }
  const results = [];
  await Promise.all(pool.map(async (db, i) => {
    for (const c of cases.filter((_, j) => j % pool.length === i)) {
      wipe(db);
      const startOk = canon(snapshot(db)) === canon(empty);
      const b1 = await startBridge(db, { killAfter: c.n, killMode: c.mode });
      const first = await cli(b1, "restore.mjs", [file, "--map", mapFor(b1), "--apply", "--yes"]); await b1.close();
      const mid = snapshot(db), midRuns = db.rows(`select status from public.restore_runs`);
      const b2 = await startBridge(db);
      const again = await cli(b2, "restore.mjs", [file, "--map", mapFor(b2), "--apply", "--yes"]); await b2.close();
      results.push({ ...c, startOk, first, mid, midRuns, again, end: snapshot(db), endRuns: db.rows(`select status from public.restore_runs order by started_at`), what: cleanLog[c.mode === "before" ? c.n : c.n - 1]?.shape || "" });
    }
  }));
  results.sort((x, y) => (x.mode === y.mode ? x.n - y.n : x.mode === "before" ? -1 : 1));
  for (const x of results) {
    const label = x.mode === "before" ? `6: cut before request ${x.n + 1} of ${total} (${x.what})` : `6: cut after request ${x.n} of ${total} was applied, before its answer (${x.what})`;
    const sub = TRACKER.every((t) => x.mid[t].every((row) => clean[t].includes(row))) && x.mid.history.every((h) => clean.history.includes(h));
    const ids = (t) => new Set(x.mid[t].map((row) => JSON.parse(row)[0])), notes = x.mid.notes.map((row) => JSON.parse(row)[1]);
    ok(`${label}: started from B's starting state; stops with a plain message`, x.startOk && x.first.code === 1 && !STACK.test(x.first.se), x.first.se.slice(0, 400));
    ok(`${label}: never worse than none (every record and history row present is the clean restore's, with its original stamps; no note without its deal; logins untouched; restore_runs says started)`,
      sub && notes.every((n) => !n.dealId || ids("deals").has(n.dealId)) && x.mid.profiles === empty.profiles && x.midRuns.every((m) => m.status === "started" || TRACKER.every((t) => canon(x.mid[t]) === canon(clean[t]))));
    ok(`${label}: run again, the same records, stamps and history as a clean restore (no history row twice)`, x.again.code === 0 && canon(x.end) === canon(clean) && x.endRuns.at(-1)?.status === "finished", [x.again.so.slice(-300), x.again.se.slice(0, 300)]);
  }
} finally {
  for (const db of dbs) { try { db.close(); } catch { /* already stopped */ } }
  rmSync(work, { recursive: true, force: true });
}
done();
