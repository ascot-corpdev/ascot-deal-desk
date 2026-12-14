// The hand-built bridge (tests/db/rest-bridge.mjs) against the real thing: the same requests, byte for byte, to a real
// PostgREST 12 (POSTGREST_BIN; skipped with one line when it isn't set, nothing is downloaded) and to the bridge, each
// in front of its own disposable database seeded the same way. Then the real backup and restore scripts run through
// both (through the real PostgREST, the bridge only answers Auth's user list), and the projects they leave must match.
//
// "agrees" checks must keep agreeing. "DIFFERENT" checks pin a difference that remains, and say why it is harmless
// to the scripts (or that Supabase differs from this plain PostgREST).
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { startDb, skipWithoutPostgres, checker, ROOT, LOGINS } from "./harness.mjs";
import { startBridge, seedProject } from "./rest-bridge.mjs";
import { startPostgrest, skipWithoutPostgrest } from "./postgrest-real.mjs";
import { A, projectA } from "../scripts/synthetic-project.mjs";
import { GONE } from "../../scripts/restore-lib.mjs";

skipWithoutPostgres("db/bridge_vs_postgrest");
skipWithoutPostgrest("db/bridge_vs_postgrest");
const { ok, done } = checker();
const canon = (x) => JSON.stringify(x, (k, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((key) => [key, v[key]])) : v));
const PASS = "a long synthetic passphrase for postgrest";
const work = mkdtempSync(join(tmpdir(), "dd-pgrst-"));
const a = projectA();
const extra = Array.from({ length: 1100 }, (_, i) => ({ id: "nx" + String(i).padStart(4, "0"), created_at: "2026-11-21T00:00:00+00:00", updated_at: "2026-11-21T00:00:00+00:00", updated_by: null, doc: { kind: "Note", dealId: "d1", text: "Call note " + i, authorId: A.cd1, authorName: "A. Chen" } }));
const usersA = [A.ceo, A.cd1, A.cd2, A.gone].map((id, i) => ({ id, email: `user${i}@example.test`, app_metadata: id === A.gone ? { provider: "email", dealdesk_removed: true, dealdesk_profile: { username: "jlee", display_name: "J. Lee", role: "corpdev" } } : { provider: "email" }, created_at: `2026-11-01T00:00:0${i}+00:00` }));
const seedA = (db) => { if (!db.applyMigrations().every((r) => r.ok)) throw new Error("migrations"); seedProject(db, { users: usersA, tables: { ...a, notes: [...a.notes, ...extra] } }); };
const B = { ceo: LOGINS.ceo.id, cd1: LOGINS.corpdev.id };
const seedB = (db) => { if (!db.applyMigrations().every((r) => r.ok)) throw new Error("migrations"); seedProject(db, { users: [{ id: B.ceo, email: "ceo@example.test", app_metadata: {} }, { id: B.cd1, email: "corpdev1@example.test", app_metadata: {} }], tables: { profiles: [{ id: B.ceo, username: "ceo", display_name: "CEO", role: "ceo", created_at: "2026-12-10T08:00:00+00:00" }, { id: B.cd1, username: "corpdev1", display_name: "Corp Dev 1", role: "corpdev", created_at: "2026-12-10T08:00:00+00:00" }] } }); };

const dbs = [], stops = [];
try {
  // ================= 1. the same requests to both =================
  const dbP = startDb(), dbH = startDb(); dbs.push(dbP, dbH);
  seedA(dbP); seedA(dbH);
  const pg = await startPostgrest(dbP); stops.push(pg.stop);
  const bridge = await startBridge(dbH);
  const svcToken = pg.token({ role: "service_role" });
  async function both(method, path, { body, prefer } = {}) {
    const go = async (url, auth) => {
      const res = await fetch(url, { method, headers: { ...auth, "content-type": "application/json", ...(prefer ? { prefer } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
      const text = await res.text(); let parsed = text; try { parsed = text ? JSON.parse(text) : ""; } catch { /* as is */ }
      return { status: res.status, body: parsed, range: res.headers.get("content-range") };
    };
    return { pg: await go(pg.url + path, { authorization: `Bearer ${svcToken}` }), br: await go(bridge.url + "/rest/v1" + path, { apikey: bridge.key, authorization: `Bearer ${bridge.key}` }) };
  }
  const show = (r) => ({ postgrest: r.pg, bridge: r.br });
  const exact = (r) => r.pg.status === r.br.status && JSON.stringify(r.pg.body) === JSON.stringify(r.br.body);
  const sameErr = (r) => r.pg.status === r.br.status && r.pg.body?.code === r.br.body?.code;
  // created_at from the column default (now) differs between the two databases by a few milliseconds: shown as "now"
  const state = (db) => canon({ rows: ["deals", "bankers", "notes", "settings"].map((t) => db.rows(`select id, doc, case when created_at > now() - interval '1 hour' then 'now' else created_at::text end as created_at, updated_by from public.${t} order by id`)), hist: db.rows(`select tbl, record_id, op, changes, changed_by from public.history order by id`) });
  const sameState = () => state(dbP) === state(dbH);
  const UP = { prefer: "resolution=merge-duplicates" }, cols = (...c) => `columns=${c.map((x) => `%22${x}%22`).join(",")}`, T = "2026-11-02T09:00:00+00:00";

  let r = await both("GET", "/deals?select=*&order=id.asc&offset=0&limit=1000");
  ok("agrees exactly: a page of rows (same bytes: column order, timestamps as +00:00, jsonb key order)", exact(r) && r.pg.status === 200, show(r));
  ok("agrees: Content-Range on a page of rows", r.pg.range === r.br.range, { postgrest: r.pg.range, bridge: r.br.range });
  r = await both("GET", "/notes?select=*&order=id.asc&offset=1000&limit=1000");
  ok("agrees exactly: the second page", exact(r) && r.pg.body.length === 105, [r.pg.body.length, r.br.body.length]);
  r = await both("GET", "/notes?select=*&order=id.asc&id=gt.nx0899&limit=1000");
  ok("agrees exactly: the backup's read by key (the rows after the last id read)", exact(r) && r.pg.status === 200 && r.pg.body.length > 0 && r.pg.body.every((n) => n.id > "nx0899"), [r.pg.body.length, r.br.body.length]);
  r = await both("GET", "/history?select=*&order=id.asc&id=gt.3&limit=1000");
  ok("agrees exactly: by key on a numeric key (history's id)", exact(r) && r.pg.status === 200 && r.pg.body.every((h) => h.id > 3), [r.pg.body.length, r.br.body.length]);
  r = await both("GET", "/notes?select=id&order=id.asc&limit=5000");
  ok("agrees exactly: at most 1,000 rows whatever the limit (db-max-rows)", exact(r) && r.pg.body.length === 1000, [r.pg.body.length, r.br.body.length]);
  r = await both("GET", "/settings?select=doc&id=eq.restore_log");
  ok("agrees exactly: a filter that matches nothing", exact(r), show(r));
  r = await both("GET", "/settings?select=doc&id=eq.links");
  ok("agrees exactly: one row, only the columns asked for", exact(r), show(r));
  r = await both("GET", "/nosuch?select=*");
  ok("DIFFERENT (harmless: the backup's missing() accepts both): a missing table is 404 in both; PostgREST 12.2 says 42P01, the bridge PGRST205 as newer PostgREST (13) does", r.pg.status === 404 && r.br.status === 404 && r.pg.body.code === "42P01" && r.br.body.code === "PGRST205", show(r));
  r = await both("GET", "/deals?select=colour");
  ok("agrees: a missing column in a select is 400 42703", sameErr(r) && r.pg.body.code === "42703", show(r));

  const w = async (name, method, path, opts, want) => {
    const x = await both(method, path, opts);
    ok(`agrees: ${name}: ${want} (code; PostgreSQL's "details" text is left out by the bridge), and the same rows and history afterwards`, x.pg.status === x.br.status && (x.pg.status < 300 ? x.pg.body === "" && x.br.body === "" : x.pg.body.code === x.br.body.code) && String(x.pg.status) + (x.pg.status < 300 ? "" : " " + x.pg.body.code) === want && sameState(), { ...show(x), same: sameState() });
  };
  await w("an upsert of a new row (columns id, doc, created_at; on_conflict=id)", "POST", `/deals?on_conflict=id&${cols("id", "doc", "created_at")}`, { ...UP, body: [{ id: "d5", doc: { codename: "Project Cedar", teamIds: [A.cd1] }, created_at: T }] }, "201");
  await w("an upsert that only updates (200, not 201)", "POST", `/deals?on_conflict=id&${cols("id", "doc", "created_at")}`, { ...UP, body: [{ id: "d5", doc: { codename: "Project Cedar", stage: "LOI" }, created_at: T }] }, "200");
  await w("an upsert that changes nothing", "POST", `/deals?on_conflict=id&${cols("id", "doc", "created_at")}`, { ...UP, body: [{ id: "d5", doc: { codename: "Project Cedar", stage: "LOI" }, created_at: T }] }, "200");
  await w("an upsert without on_conflict (the primary key)", "POST", `/deals?${cols("id", "doc", "created_at")}`, { ...UP, body: [{ id: "d6", doc: { codename: "Project Pine" }, created_at: T }] }, "201");
  await w("a single-object upsert (the restore_log entry)", "POST", `/settings?on_conflict=id`, { ...UP, body: { id: "restore_log", doc: { entries: [] } } }, "201");
  await w("a doc that isn't an object", "POST", `/deals?on_conflict=id&${cols("id", "doc", "created_at")}`, { ...UP, body: [{ id: "d7", doc: { a: 1 }, created_at: T }, { id: "d8", doc: [1], created_at: T }] }, "400 23514");
  await w("a deal over 256 KB", "POST", `/deals?on_conflict=id&${cols("id", "doc", "created_at")}`, { ...UP, body: [{ id: "d8", doc: { t: "a".repeat(263000) }, created_at: T }] }, "400 23514");
  await w("an id over 64 characters", "POST", `/deals?${cols("id", "doc")}`, { body: [{ id: "x".repeat(65), doc: {} }] }, "400 23514");
  await w("a row leaving out created_at when another sends it", "POST", `/deals?on_conflict=id&${cols("id", "doc", "created_at")}`, { ...UP, body: [{ id: "d7", doc: {}, created_at: T }, { id: "d8", doc: {} }] }, "400 23502");
  await w("a column the table doesn't have", "POST", `/deals?${cols("id", "doc", "colour")}`, { body: [{ id: "d8", doc: {}, colour: "red" }] }, "400 PGRST204");
  await w("an insert of an id that exists", "POST", `/deals?${cols("id", "doc")}`, { body: [{ id: "d1", doc: {} }] }, "409 23505");
  await w("a profile for a user Auth doesn't have (foreign key)", "POST", `/profiles?${cols("id", "username", "display_name", "role")}`, { body: [{ id: "cccccccc-0000-4000-8000-000000000001", username: "newone", display_name: "New One", role: "corpdev" }] }, "409 23503");
  await w("a role the check doesn't allow", "POST", `/profiles?on_conflict=id&${cols("id", "username", "display_name", "role")}`, { ...UP, body: [{ id: A.ceo, username: "ceo", display_name: "CEO", role: "chair" }] }, "400 23514");
  await w("the service key writing history directly", "POST", `/history?${cols("tbl", "record_id", "op", "changes")}`, { body: [{ tbl: "deals", record_id: "d1", op: "update", changes: {} }] }, "201");
  await w("a history row marked as restored, not through restore_history (0010's guard)", "POST", `/history?${cols("tbl", "record_id", "op", "restored_from", "restored_source", "restored_id")}`, { body: [{ tbl: "deals", record_id: "d1", op: "update", restored_from: "00000000-0000-4000-8000-0000000000c1", restored_source: "x", restored_id: 1 }] }, "403 42501");
  await w("writing restore_runs directly (no grant, even for the service key)", "POST", `/restore_runs?${cols("id", "mode")}`, { body: [{ id: "00000000-0000-4000-8000-0000000000c1", mode: "replacement" }] }, "403 42501");
  await w("DELETE id=in.(...) with a quoted id holding a comma", "POST", `/deals?${cols("id", "doc", "created_at")}`, { body: [{ id: "a,b", doc: {}, created_at: T }] }, "201");
  await w("... and deleting it with another and a missing one", "DELETE", `/deals?id=in.(${encodeURIComponent('"a,b",d5,nosuch')})`, {}, "204");

  // the restore functions through PostgREST's RPC
  const RUN = "00000000-0000-4000-8000-0000000000c2";
  r = await both("POST", "/rpc/restore_begin", { body: { p_run: RUN, p_info: { mode: "replacement", operator: "Drill" } } });
  ok("agrees: RPC to a function returning void (restore_begin)", r.pg.status === r.br.status && r.pg.body === r.br.body && sameState(), show(r));
  r = await both("POST", "/rpc/restore_rows", { body: { p_run: RUN, p_table: "deals", p_rows: [{ id: "r1", doc: { codename: "Project Birch" }, created_at: T, updated_at: T, updated_by: A.cd1 }] } });
  ok("agrees exactly: RPC to restore_rows returns the count (200, 1), same rows and stamps afterwards", exact(r) && r.pg.body === 1 && dbP.rows(`select updated_at::text as u from public.deals where id = 'r1'`)[0].u === dbH.rows(`select updated_at::text as u from public.deals where id = 'r1'`)[0].u, show(r));
  r = await both("POST", "/rpc/restore_rows", { body: { p_run: RUN } });
  ok("agrees: RPC with missing arguments: 404 PGRST202", sameErr(r) && r.pg.body.code === "PGRST202", show(r));
  r = await both("POST", "/rpc/restore_rows", { body: { p_run: RUN, p_table: "history", p_rows: [] } });
  ok("agrees: RPC raising an error (restore_rows on history: 22023) is 400 with the code", sameErr(r) && r.pg.body.code === "22023", show(r));
  const asCorpdev = await fetch(pg.url + "/rpc/restore_rows", { method: "POST", headers: { authorization: `Bearer ${pg.token({ role: "authenticated", sub: LOGINS.corpdev.id })}`, "content-type": "application/json" }, body: JSON.stringify({ p_run: RUN, p_table: "deals", p_rows: [] }) });
  const asAnon = await fetch(pg.url + "/rpc/restore_rows", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ p_run: RUN, p_table: "deals", p_rows: [] }) });
  ok("real PostgREST: a Corp Dev login's token calling restore_rows is refused (403, 42501)", asCorpdev.status === 403 && (await asCorpdev.json()).code === "42501");
  ok("real PostgREST: no token (anon) calling restore_rows is refused (401, 42501)", asAnon.status === 401 && (await asAnon.json()).code === "42501");

  r = await both("DELETE", "/notes");
  ok("DIFFERENT (Supabase loads pg-safeupdate; this plain PostgREST doesn't): DELETE with no filter: the bridge refuses (400 21000) as Supabase does; plain PostgREST deletes every row", r.br.status === 400 && r.br.body.code === "21000" && r.pg.status === 204 && dbP.rows(`select count(*)::int as n from public.notes`)[0].n === 0, show(r));
  await bridge.close();

  // ================= 2. the real scripts through the real PostgREST, and through the bridge =================
  const dbA = startDb(); dbs.push(dbA); seedA(dbA);
  const pgA = await startPostgrest(dbA); stops.push(pgA.stop);
  const viaA = await startBridge(dbA, { upstream: { url: pgA.url, token: pgA.token({ role: "service_role" }) } });
  const cli = (br, script, args) => new Promise((res) => { const p = spawn(process.execPath, [join(ROOT, "scripts", script), ...args], { cwd: ROOT, env: br.childEnv({ BACKUP_PASSPHRASE: PASS }) }); let so = "", se = ""; p.stdout.on("data", (c) => (so += c)); p.stderr.on("data", (c) => (se += c)); p.stdin.end(); p.on("close", (code) => res({ code, so, se })); });
  r = await cli(viaA, "backup.mjs", ["--out", work]);
  const file = join(work, readdirSync(work).find((f) => f.endsWith(".enc")));
  ok("scripts: backup through the real PostgREST", r.code === 0 && r.so.includes("  notes: 1105"), [r.so, r.se]);
  const dbBP = startDb(), dbBH = startDb(); dbs.push(dbBP, dbBH); seedB(dbBP); seedB(dbBH);
  const pgB = await startPostgrest(dbBP); stops.push(pgB.stop);
  const viaP = await startBridge(dbBP, { upstream: { url: pgB.url, token: pgB.token({ role: "service_role" }) } }), viaH = await startBridge(dbBH);
  const results = {};
  for (const [name, br] of [["postgrest", viaP], ["bridge", viaH]]) {
    const mapFile = join(work, `map-${name}.json`);
    await cli(br, "restore.mjs", [file, "--draft-map", mapFile]);
    const m = JSON.parse(readFileSync(mapFile, "utf8")); m.users.find((u) => u.old === A.cd2).new = GONE; m.status = "confirmed"; writeFileSync(mapFile, JSON.stringify(m));
    const prev = await cli(br, "restore.mjs", [file, "--map", mapFile]);
    const app = await cli(br, "restore.mjs", [file, "--map", mapFile, "--apply", "--yes", "--operator", "Drill"]);
    const again = await cli(br, "restore.mjs", [file, "--map", mapFile, "--apply", "--yes"]);
    results[name] = { prev, app, again, shapes: [...new Set(br.log.map((l) => l.shape))].sort() };
  }
  ok("scripts: the restore (preview, apply with 0010, run again) finishes through both", ["postgrest", "bridge"].every((n) => results[n].app.code === 0 && results[n].again.code === 0 && results[n].again.so.includes("nothing needed writing")), Object.fromEntries(Object.entries(results).map(([n, x]) => [n, [x.app.so.slice(-300), x.app.se, x.again.se]])));
  ok("scripts: the same preview through both (apart from the addresses)", results.postgrest.prev.so.replace(/127\.0\.0\.1:\d+/g, "HOST") === results.bridge.prev.so.replace(/127\.0\.0\.1:\d+/g, "HOST"), [results.postgrest.prev.so, results.bridge.prev.so]);
  ok("scripts: the same kinds of request through both", canon(results.postgrest.shapes) === canon(results.bridge.shapes), { postgrest: results.postgrest.shapes, bridge: results.bridge.shapes });
  const end = (db) => canon({ rows: ["deals", "bankers", "notes", "settings"].map((t) => db.rows(`select id, doc, created_at, updated_at, updated_by from public.${t} order by id`)),
    hist: db.rows(`select tbl, record_id, op, changes, changed_at, changed_by, restored_source is not null as marked, restored_id from public.history order by restored_id, id`).map((h) => ({ ...h, restored_id: h.restored_id })),
    runs: db.rows(`select status, mode, operator, backup_file, result from public.restore_runs order by started_at`) });
  ok("scripts: the restored projects are the same (records, stamps, history, restore_runs; marks apart from which project they came from)", end(dbBP).replace(/127\.0\.0\.1:\d+/g, "HOST") === end(dbBH).replace(/127\.0\.0\.1:\d+/g, "HOST"), [end(dbBP).slice(0, 600), end(dbBH).slice(0, 600)]);
  await viaA.close(); await viaP.close(); await viaH.close();
} finally {
  for (const s of stops) s();
  for (const db of dbs) { try { db.close(); } catch { /* stopped */ } }
  rmSync(work, { recursive: true, force: true });
}
done();
