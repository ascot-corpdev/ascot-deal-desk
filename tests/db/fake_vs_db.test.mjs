// Does the backup and restore suites' hand-written stand-in for Supabase (tests/scripts/fake-supabase.mjs) behave like
// the database? Every kind of request the scripts make (and the errors they must handle) is sent, byte for byte the
// same, to the stand-in and to a disposable database behind tests/db/rest-bridge.mjs, both seeded with the same
// synthetic project. Status, body and side effect (the rows, the history) are compared.
//
// "agrees" checks must keep agreeing. "DIFFERENT" checks pin a difference that remains, on purpose or because it is
// harmless to the scripts, and say which way it goes; none is a place where the stand-in lets through something the
// database refuses (those were fixed in the stand-in: see its header). If one starts failing, update the list here,
// in the stand-in's header and in tests/README.md.
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { startDb, skipWithoutPostgres, checker, ROOT } from "./harness.mjs";
import { startBridge, seedProject, shapeOf, parseInList } from "./rest-bridge.mjs";
import { fakeProject } from "../scripts/fake-supabase.mjs";
import { A, projectA } from "../scripts/synthetic-project.mjs";

skipWithoutPostgres("db/fake_vs_db");
const { ok, done } = checker();
const canon = (x) => JSON.stringify(x, (k, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((key) => [key, v[key]])) : v));
const KEY = "sb_secret_compare_made_up";
const PASS = "a long synthetic passphrase for comparing";

// The same project in both: A's tables (without history, so the history each side writes can be compared from
// nothing), its logins in Auth, and 1,100 more notes so a read can ask for more than 1,000.
const a = projectA();
const extra = Array.from({ length: 1100 }, (_, i) => ({ id: "nx" + String(i).padStart(4, "0"), created_at: "2026-11-21T00:00:00+00:00", updated_at: "2026-11-21T00:00:00+00:00", updated_by: null, doc: { kind: "Note", dealId: "d1", text: "Call note " + i, authorId: A.cd1, authorName: "A. Chen" } }));
const tables = { profiles: a.profiles, deals: a.deals, bankers: a.bankers, notes: [...a.notes, ...extra], settings: a.settings, history: [] };
const users = [
  { id: A.ceo, email: "ceo@example.test", app_metadata: { provider: "email" }, created_at: "2026-11-01T00:00:00+00:00" },
  { id: A.cd1, email: "corpdev1@example.test", app_metadata: { provider: "email", dealdesk_signon: "cloudflare" }, created_at: "2026-11-01T00:00:01+00:00" },
  { id: A.cd2, email: "corpdev2@example.test", app_metadata: { provider: "email" }, created_at: "2026-11-01T00:00:02+00:00" },
];

const db = startDb();
const work = mkdtempSync(join(tmpdir(), "dd-fake-vs-db-"));
try {
  db.applyMigrations({ upTo: 9 });   // the stand-in is a project without 0010_restore_provenance.sql
  seedProject(db, { users, tables });
  const bridge = await startBridge(db, { key: KEY });
  const fake = fakeProject({ users, tables, key: KEY });
  const fakeUrl = await fake.start();

  /** One request to both. Returns {fake, db}: {status, body} (body parsed when it is JSON). */
  async function both(method, path, { body, prefer, key = KEY } = {}) {
    const go = async (base) => {
      const res = await fetch(base + path, { method, headers: { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json", ...(prefer ? { prefer } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
      const text = await res.text();
      let parsed = text; try { parsed = text ? JSON.parse(text) : ""; } catch { /* not JSON */ }
      return { status: res.status, body: parsed };
    };
    return { fake: await go(fakeUrl), db: await go(bridge.url) };
  }
  const code = (r) => r.body && r.body.code;
  const rowsOf = (r) => (Array.isArray(r.body) ? r.body : []);
  const sameRows = (r) => canon(rowsOf(r.fake).map((x) => [x.id, x.doc])) === canon(rowsOf(r.db).map((x) => [x.id, x.doc]));
  const dbRow = (t, id) => db.rows(`select * from public.${t} where id = '${id}'`)[0];
  const fakeRow = (t, id) => fake.db[t].find((x) => x.id === id);
  const dbHist = () => db.rows(`select tbl, record_id, op, changes, changed_by from public.history order by id`);
  const fakeHist = () => fake.db.history.map(({ tbl, record_id, op, changes, changed_by }) => ({ tbl, record_id, op, changes, changed_by }));
  const histAgree = () => canon(dbHist()) === canon(fakeHist());
  const show = (r) => ({ fake: r.fake, db: r.db });
  const UPSERT = { prefer: "resolution=merge-duplicates" };
  const cols = (...c) => `columns=${c.map((x) => `%22${x}%22`).join(",")}`;

  // ---------- reads ----------
  let r = await both("GET", "/rest/v1/deals?select=*&order=id.asc&offset=0&limit=1000");
  ok("agrees: a page of rows in id order (the backup's and restore's read)", r.fake.status === 200 && r.db.status === 200 && sameRows(r) && rowsOf(r.db).length === 3, show(r));
  ok("agrees: every column comes back", canon(Object.keys(rowsOf(r.fake)[0]).sort()) === canon(Object.keys(rowsOf(r.db)[0]).sort()));
  r = await both("GET", "/rest/v1/notes?select=*&order=id.asc&offset=1000&limit=1000");
  ok("agrees: the second page", sameRows(r) && rowsOf(r.db).length === 105, [rowsOf(r.fake).length, rowsOf(r.db).length]);
  r = await both("GET", "/rest/v1/notes?select=*&order=id.asc&id=gt.nx0899&limit=1000");
  ok("agrees (fixed in the stand-in): the backup's read by key (the rows after the last id read)", sameRows(r) && rowsOf(r.db).length > 0 && rowsOf(r.db).every((n) => n.id > "nx0899"), [rowsOf(r.fake).length, rowsOf(r.db).length]);
  r = await both("GET", "/rest/v1/notes?select=*&order=id.asc&limit=5000");
  ok("agrees (fixed in the stand-in): at most 1,000 rows a request, whatever limit is asked, with no error", rowsOf(r.fake).length === 1000 && rowsOf(r.db).length === 1000 && sameRows(r), [rowsOf(r.fake).length, rowsOf(r.db).length]);
  r = await both("GET", "/rest/v1/settings?select=doc&id=eq.restore_log");
  ok("agrees: a filter that matches nothing: an empty list", r.fake.status === 200 && r.db.status === 200 && canon(r.fake.body) === "[]" && canon(r.db.body) === "[]", show(r));
  r = await both("GET", "/rest/v1/settings?select=doc&id=eq.links");
  ok("agrees (fixed in the stand-in): one row by id, only the columns asked for (select=doc)", canon(r.fake.body) === canon(r.db.body), show(r));
  r = await both("GET", "/rest/v1/nosuch?select=*&order=id.asc&offset=0&limit=1000");
  ok("agrees: a table that doesn't exist: 404, PGRST205 (the backup skips it)", r.fake.status === 404 && r.db.status === 404 && code(r.fake) === "PGRST205" && code(r.db) === "PGRST205", show(r));
  r = await both("GET", "/rest/v1/deals?select=*", { key: "sb_secret_wrong" });
  ok("agrees: a wrong key: 401", r.fake.status === 401 && r.db.status === 401, show(r));
  r = await both("GET", "/rest/v1/deals?select=*&order=id.asc&limit=1");
  ok("DIFFERENT (harmless; the scripts compare times with Date.parse): timestamps come back as stored in the stand-in (2026-11-02T09:00:00.000Z), as PostgreSQL writes them from the database (2026-11-02T09:00:00+00:00)",
    rowsOf(r.fake)[0].created_at === "2026-11-02T09:00:00.000Z" && rowsOf(r.db)[0].created_at === "2026-11-02T09:00:00+00:00" && Date.parse(rowsOf(r.fake)[0].created_at) === Date.parse(rowsOf(r.db)[0].created_at), show(r));

  // ---------- Auth ----------
  r = await both("GET", "/auth/v1/admin/users?page=1&per_page=200");
  const authIds = (x) => (x.body.users || []).map((u) => u.id).sort();
  ok("agrees: Auth lists the same users with their app_metadata", canon(authIds(r.fake)) === canon(authIds(r.db)) && (r.db.body.users || []).every((u) => canon(u.app_metadata) === canon(r.fake.body.users.find((f) => f.id === u.id).app_metadata)), show(r));

  // ---------- the restore's upserts ----------
  const T = "2026-11-02T09:00:00+00:00";
  const t0 = Date.now() - 1000;
  r = await both("POST", `/rest/v1/deals?on_conflict=id&${cols("id", "doc", "created_at")}`, { ...UPSERT, body: [{ id: "d5", doc: { codename: "Project Cedar", teamIds: [A.cd1] }, created_at: T }] });
  ok("agrees: an upsert of a new row (columns id, doc, created_at): 201, no body", r.fake.status === 201 && r.db.status === 201 && r.fake.body === "" && r.db.body === "", show(r));
  ok("agrees: created_at kept, updated_at now, updated_by null under the service key", Date.parse(dbRow("deals", "d5").created_at) === Date.parse(T) && Date.parse(fakeRow("deals", "d5").created_at) === Date.parse(T)
    && Date.parse(dbRow("deals", "d5").updated_at) >= t0 && Date.parse(fakeRow("deals", "d5").updated_at) >= t0 && dbRow("deals", "d5").updated_by === null && fakeRow("deals", "d5").updated_by === null);
  ok("agrees: the history logs the insert with the doc and no person", histAgree() && dbHist().length === 1, { fake: fakeHist(), db: dbHist() });
  r = await both("POST", `/rest/v1/deals?on_conflict=id&${cols("id", "doc", "created_at")}`, { ...UPSERT, body: [{ id: "d5", doc: { codename: "Project Cedar", teamIds: [A.cd1], stage: "LOI", updatedAt: 5 }, created_at: T }] });
  ok("agrees (fixed in the stand-in): an upsert that only updates answers 200, not 201, and logs the changed fields only (bookkeeping ignored)", r.fake.status === 200 && r.db.status === 200 && histAgree() && canon(dbHist()[1].changes) === canon({ stage: { from: null, to: "LOI" } }), { fake: fakeHist(), db: dbHist() });
  r = await both("POST", `/rest/v1/deals?on_conflict=id&${cols("id", "doc", "created_at")}`, { ...UPSERT, body: [{ id: "d5", doc: { codename: "Project Cedar", teamIds: [A.cd1], stage: "LOI", updatedAt: 5 }, created_at: T }] });
  ok("agrees: an upsert that changes nothing logs nothing", histAgree() && dbHist().length === 2);
  await both("POST", `/rest/v1/deals?on_conflict=id&${cols("id", "doc", "created_at")}`, { ...UPSERT, body: [{ id: "d6", doc: { codename: "Project Pine", terms: { a: 1, b: 2 } }, created_at: T }] });
  await both("POST", `/rest/v1/deals?on_conflict=id&${cols("id", "doc", "created_at")}`, { ...UPSERT, body: [{ id: "d6", doc: { terms: { b: 2, a: 1 }, codename: "Project Pine" }, created_at: T }] });
  ok("agrees (fixed in the stand-in): the same document with its keys in another order is no change (jsonb compares values)", histAgree() && dbHist().length === 3, { fake: fakeHist(), db: dbHist() });
  r = await both("POST", `/rest/v1/deals?${cols("id", "doc", "created_at")}`, { ...UPSERT, body: [{ id: "d6", doc: { codename: "Project Pine", stage: "NDA signed" }, created_at: T }] });
  ok("agrees (fixed in the stand-in): an upsert without on_conflict uses the primary key (here an update: 200)", r.fake.status === 200 && r.db.status === 200 && dbRow("deals", "d6").doc.stage === "NDA signed" && fakeRow("deals", "d6").doc.stage === "NDA signed", show(r));
  r = await both("POST", `/rest/v1/settings?on_conflict=id`, { ...UPSERT, body: { id: "restore_log", doc: { entries: [] } } });
  ok("agrees: a single-object upsert (the restore_log entry): 201, created_at from the default", r.fake.status === 201 && r.db.status === 201 && !!dbRow("settings", "restore_log").created_at && !!fakeRow("settings", "restore_log").created_at, show(r));

  // ---------- errors the scripts must handle ----------
  const before = () => canon([fake.db.deals.map((x) => [x.id, x.doc]).sort(), db.rows(`select id, doc from public.deals order by id`).map((x) => [x.id, x.doc])]);
  const errCase = async (name, path, opts, status, codeWant) => {
    const s0 = before(), h0 = dbHist().length, hf0 = fakeHist().length;
    const x = await both("POST", path, opts);
    ok(`agrees: ${name}: ${status} ${codeWant}, and nothing written (the whole request or nothing)`, x.fake.status === status && x.db.status === status && code(x.fake) === codeWant && code(x.db) === codeWant && before() === s0 && dbHist().length === h0 && fakeHist().length === hf0, show(x));
  };
  const good = { id: "d7", doc: { codename: "Project Birch" }, created_at: T };
  await errCase("a doc that isn't an object (check violation)", `/rest/v1/deals?on_conflict=id&${cols("id", "doc", "created_at")}`, { ...UPSERT, body: [good, { id: "d8", doc: [1], created_at: T }] }, 400, "23514");
  await errCase("(fixed in the stand-in) a deal over 256 KB", `/rest/v1/deals?on_conflict=id&${cols("id", "doc", "created_at")}`, { ...UPSERT, body: [good, { id: "d8", doc: { t: "a".repeat(263000) }, created_at: T }] }, 400, "23514");
  await errCase("(fixed in the stand-in) an id over 64 characters", `/rest/v1/deals?on_conflict=id&${cols("id", "doc", "created_at")}`, { ...UPSERT, body: [good, { id: "x".repeat(65), doc: {}, created_at: T }] }, 400, "23514");
  await errCase("a row leaving out created_at when another sends it (columns= makes it null)", `/rest/v1/deals?on_conflict=id&${cols("id", "doc", "created_at")}`, { ...UPSERT, body: [good, { id: "d8", doc: {} }] }, 400, "23502");
  await errCase("a column the table doesn't have", `/rest/v1/deals?on_conflict=id&${cols("id", "doc", "colour")}`, { ...UPSERT, body: [{ id: "d8", doc: {}, colour: "red" }] }, 400, "PGRST204");
  await errCase("an insert (no merge) of an id that exists", `/rest/v1/deals?${cols("id", "doc")}`, { body: [{ id: "d1", doc: {} }] }, 409, "23505");
  r = await both("POST", `/rest/v1/settings?${cols("id", "doc")}`, { body: [{ id: "big", doc: { t: "a".repeat(66000) } }] });
  ok("agrees (fixed in the stand-in): a settings row over 64 KB: 400 23514", r.fake.status === 400 && r.db.status === 400 && code(r.fake) === "23514" && code(r.db) === "23514", show(r));
  r = await both("POST", `/rest/v1/profiles?${cols("id", "username", "display_name", "role")}`, { body: [{ id: "cccccccc-0000-4000-8000-000000000001", username: "newone", display_name: "New One", role: "corpdev" }] });
  ok("agrees: a profile for a user Auth doesn't have: 409, foreign key violation 23503", r.fake.status === 409 && r.db.status === 409 && code(r.fake) === "23503" && code(r.db) === "23503", show(r));
  r = await both("POST", `/rest/v1/profiles?on_conflict=id&${cols("id", "username", "display_name", "role")}`, { ...UPSERT, body: [{ id: A.ceo, username: "ceo", display_name: "CEO", role: "chair" }] });
  ok("agrees: a role the check doesn't allow: 400 23514", r.fake.status === 400 && r.db.status === 400 && code(r.fake) === "23514" && code(r.db) === "23514", show(r));
  r = await both("POST", `/rest/v1/profiles?on_conflict=id&${cols("id", "username", "display_name", "role")}`, { ...UPSERT, body: [{ id: A.ceo, username: "Not Valid!", display_name: "CEO", role: "ceo" }] });
  ok("agrees (fixed in the stand-in): a username the check doesn't allow: 400 23514", r.fake.status === 400 && r.db.status === 400 && code(r.fake) === "23514" && code(r.db) === "23514", show(r));
  r = await both("POST", `/rest/v1/profiles?on_conflict=id&${cols("id", "username", "display_name", "role")}`, { ...UPSERT, body: [{ id: A.ceo, username: "corpdev1", display_name: "CEO", role: "ceo" }] });
  ok("agrees (fixed in the stand-in): a username another login has: 409 23505", r.fake.status === 409 && r.db.status === 409 && code(r.fake) === "23505" && code(r.db) === "23505", show(r));
  r = await both("POST", `/rest/v1/history?${cols("tbl", "record_id", "op", "changes")}`, { body: [{ tbl: "deals", record_id: "d1", op: "update", changes: {} }] });
  ok("DIFFERENT (stricter; the scripts never write the history): the stand-in refuses the service key writing history (403); the database lets it (201)", r.fake.status === 403 && r.db.status === 201, show(r));
  db.psql(`delete from public.history where record_id = 'd1' and op = 'update' and changes = '{}'`);

  // ---------- deletes ----------
  await both("POST", `/rest/v1/deals?on_conflict=id&${cols("id", "doc", "created_at")}`, { ...UPSERT, body: [{ id: "a,b", doc: { codename: "Comma" }, created_at: T }] });
  r = await both("DELETE", `/rest/v1/deals?id=in.(${encodeURIComponent('"a,b",d5,nosuch')})`);
  ok("agrees (fixed in the stand-in): DELETE id=in.(...) with a quoted id holding a comma: 204, both rows gone, each logged", r.fake.status === 204 && r.db.status === 204 && !dbRow("deals", "a,b") && !fakeRow("deals", "a,b") && !dbRow("deals", "d5") && !fakeRow("deals", "d5") && histAgree(), { r: show(r), fake: fakeHist().slice(-2), db: dbHist().slice(-2) });
  r = await both("DELETE", `/rest/v1/notes?id=in.(n1)`);
  ok("agrees: deleting a note: 204, not logged (only deals and bankers are)", r.fake.status === 204 && r.db.status === 204 && !dbRow("notes", "n1") && !fakeRow("notes", "n1") && histAgree(), show(r));
  r = await both("DELETE", `/rest/v1/notes`);
  ok("agrees: DELETE with no filter is refused (400 21000; the bridge does what Supabase's pg-safeupdate does)", r.fake.status === 400 && r.db.status === 400 && code(r.fake) === "21000" && code(r.db) === "21000" && db.rows(`select count(*)::int as n from public.notes`)[0].n > 0, show(r));
  ok("parseInList: PostgREST's quoting", canon(parseInList('(a,"b,c","d\\"e",)')) === canon(["a", "b,c", 'd"e', ""]));

  // ---------- the request shapes the scripts actually make, against each ----------
  async function runScripts(url, key) {
    const out = mkdtempSync(join(work, "run-"));
    const env = { PATH: process.env.PATH, HOME: process.env.HOME, SUPABASE_URL: url, SUPABASE_SECRET_KEY: key, BACKUP_PASSPHRASE: PASS };
    const cli = (args) => new Promise((res) => { const p = spawn(process.execPath, args, { cwd: ROOT, env }); let so = "", se = ""; p.stdout.on("data", (c) => (so += c)); p.stderr.on("data", (c) => (se += c)); p.stdin.end(); p.on("close", (c) => res({ code: c, so, se })); });
    const b = await cli([join(ROOT, "scripts/backup.mjs"), "--out", out]);
    const file = join(out, readdirSync(out).find((f) => f.endsWith(".enc")));
    const p1 = await cli([join(ROOT, "scripts/restore.mjs"), file]);
    const p2 = await cli([join(ROOT, "scripts/restore.mjs"), file, "--apply", "--yes", "--overwrite-newer", "--remove-extra"]);
    return [b, p1, p2];
  }
  const f0 = fake.state.log.length, d0 = bridge.log.length;
  const runsF = await runScripts(fakeUrl, KEY), runsD = await runScripts(bridge.url, KEY);
  ok("the scripts ran against both (backup, preview, in-place apply)", runsF.every((x) => x.code === 0) && runsD.every((x) => x.code === 0), [...runsF, ...runsD].map((x) => x.code + " " + x.se.slice(0, 200)));
  const shapes = (log) => [...new Set(log.map((l) => shapeOf(l.method, l.path + l.query, l.prefer)))].sort();
  const sf = shapes(fake.state.log.slice(f0)), sd = shapes(bridge.log.slice(d0));
  ok("agrees: the scripts make the same kinds of request of both (method, path, query keys and filter operators, Prefer)", canon(sf) === canon(sd), { fake: sf, db: sd });
  const MISSING = ["restore_runs", "archives", "archived_deals", "archived_bankers", "archived_notes", "archived_history", "snapshots", "snapshot_withdrawals", "snapshot_schedules", "decisions", "decision_events", "archived_decisions", "archived_decision_events"];   // before 0010, 0012, 0013 and 0014, as in the stand-in
  ok("the bridge answered every one of them (nothing it doesn't implement; restore_runs, 0012's trash tables, 0013's snapshots and 0014's decision tables are missing before those migrations, as in the stand-in, and the scripts skip them)", bridge.log.slice(d0).every((l) => l.status < 400 || (MISSING.includes(l.table) && l.status === 404)), bridge.log.slice(d0).filter((l) => l.status >= 400 && !MISSING.includes(l.table)));
  await fake.close(); await bridge.close();
} finally {
  db.close();
  rmSync(work, { recursive: true, force: true });
}
done();
