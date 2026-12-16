// The recovery drill, against real databases (projects without migration 0010): the owner's acceptance test "Restore synthetic data to a disposable
// project with different user IDs. Verify relationships, attribution, permissions and record counts."
//
// The real `npm run backup` and `npm run restore` (scripts/backup.mjs, scripts/restore.mjs) run as child processes and
// talk, through supabase-js, to tests/db/rest-bridge.mjs, which answers PostgREST's and Auth's requests from a
// disposable database (harness.mjs) with every migration applied. Nothing here reaches a live service.
//
// Databases: separate clusters, not one wiped between uses. Project A (the project that was backed up) must stay as it
// was for the in-place restores at the end while project B (the replacement) is restored into and checked; separate
// clusters also make it impossible for B's checks to see A's rows. The interrupted restores use further clusters,
// each wiped back to B's starting state (tracker tables emptied, identity restarted) between runs, and checked to be
// back at that state before each run.
//
// Every name, company, address and id is made up (tests/scripts/synthetic-project.mjs).
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { startDb, skipWithoutPostgres, checker, ROOT, LOGINS, FOREIGN } from "./harness.mjs";
import { startBridge, seedProject } from "./rest-bridge.mjs";
import { cellOf, EXPECT, checkName, matches } from "./permission-matrix.mjs";
import { A, projectA } from "../scripts/synthetic-project.mjs";
import { decrypt } from "../../scripts/backup-lib.mjs";
import { eachUserRef, GONE, LOG_ID } from "../../scripts/restore-lib.mjs";

skipWithoutPostgres("db/restore_drill");
// Both projects as they are without supabase/migrations/0010_restore_provenance.sql: the restore as it has always
// worked. tests/db/restore_provenance.test.mjs repeats the drill with 0010. Every other migration is applied, 0011
// (permission hardening, which doesn't need 0010) included, so the restore is proven under the tightened policies.
// 0012 (the trash) needs 0010, and 0014, 0017 and 0018 need 0012, so a project without 0010 has none of them.
const without0010 = (db) => db.migrationFiles().filter((f) => !/[\\/]00(10|12|14|17|18)_[^\\/]*$/.test(f)).map((f) => db.applyFile(f));
const { ok, done } = checker();
const PASS = "a long synthetic passphrase for the drill";
const work = mkdtempSync(join(tmpdir(), "dd-restore-drill-"));   // outside the repository (the scripts refuse inside it)
const canon = (x) => JSON.stringify(x, (k, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((key) => [key, v[key]])) : v));
const allStrings = (x, acc = []) => { if (typeof x === "string") acc.push(x); else if (x && typeof x === "object") for (const v of Object.values(x)) allStrings(v, acc); return acc; };
const TRACKER = ["bankers", "deals", "notes", "settings"];
const STACK = /\n\s+at |^\s+at |node:internal|^\s*\^\s*$/m;   // a stack trace, not a plain sentence

// This process never holds a real target: the harness refuses to start otherwise, and the scripts get the bridge's
// address only in their own environment (bridge.childEnv: PATH, HOME, the bridge's URL and key, the passphrase).
ok("this test process has none of the variables the harness refuses (they go only to the scripts' own environment)", FOREIGN.every((k) => !String(process.env[k] ?? "").trim()));

/** Runs one script against a bridge, as the owner would, with the passphrase from BACKUP_PASSPHRASE. */
const cli = (bridge, script, args) => new Promise((res) => {
  const env = bridge.childEnv({ BACKUP_PASSPHRASE: PASS });
  if (new URL(env.SUPABASE_URL).hostname !== "127.0.0.1") throw new Error("not the bridge");
  const p = spawn(process.execPath, [join(ROOT, "scripts", script), ...args], { cwd: ROOT, env, stdio: ["pipe", "pipe", "pipe"] });
  let so = "", se = ""; p.stdout.on("data", (c) => (so += c)); p.stderr.on("data", (c) => (se += c));
  p.stdin.end();
  p.on("close", (code) => res({ code, so, se }));
});
const writes = (log) => log.filter((l) => l.method !== "GET");

// ---------- project A: the synthetic tracker the script suites use, plus 1,200 notes so that reads take more than
// one 1,000-row page and writes more than one 500-row batch. A login removed before the backup (A.gone) is in Auth
// with the marks the Cloudflare sign-on leaves; corpdev1 signs in through Cloudflare.
const a = projectA();
// The CEO's question was closed by Corp Dev before the backup (closedAt), and is weeks old (createdAt).
a.notes.find((n) => n.id === "n2").doc.closedAt = Date.parse("2026-12-01T10:16:00.000Z");
for (let i = 0; i < 1200; i++) a.notes.push({ id: "nx" + String(i).padStart(4, "0"), created_at: "2026-11-21T00:00:00+00:00", updated_at: "2026-11-21T00:00:00+00:00", updated_by: i % 2 ? A.cd2 : A.cd1,
  doc: { kind: "Note", dealId: "d" + (1 + (i % 3)), text: "Call note " + i, createdAt: 1795000000000, authorId: i % 2 ? A.cd2 : A.cd1, authorName: i % 2 ? "Ann Lee" : "A. Chen" } });
// One of them a question from a login removed before the backup, closed, and old: what 0011 refuses from a login
// (closedAt, an old createdAt, someone else's name), which a restore writes with the service key all the same.
Object.assign(a.notes.find((n) => n.id === "nx0000"), { updated_by: A.gone, doc: { kind: "Question", dealId: "d1", text: "Is the broker fee agreed?", createdAt: 1795000000000, closedAt: 1795000100000, authorId: A.gone, authorName: "J. Lee" } });
const usersA = [
  { id: A.ceo, email: "ceo@example.test", app_metadata: { provider: "email" }, created_at: "2026-11-01T00:00:00+00:00" },
  { id: A.cd1, email: "corpdev1@example.test", app_metadata: { provider: "email", dealdesk_signon: "cloudflare", dealdesk_email: "a.chen@example.test" }, created_at: "2026-11-01T00:00:01+00:00" },
  { id: A.cd2, email: "corpdev2@example.test", app_metadata: { provider: "email" }, created_at: "2026-11-01T00:00:02+00:00" },
  { id: A.gone, email: "jlee@example.test", app_metadata: { provider: "email", dealdesk_removed: true, dealdesk_profile: { username: "jlee", display_name: "J. Lee", role: "corpdev" } }, created_at: "2026-11-01T00:00:03+00:00" },
];
const COUNTS_A = { deals: 3, bankers: 1, notes: 1205, settings: 4, profiles: 3, history: 4 };

// ---------- project B: same usernames, different ids (the harness's own logins, so the checks can act as them),
// corpdev2 missing, and a login with no profile (as after the sign-on removed someone). B also holds one saved Kensho
// result (kensho_store isn't backed up; it is there so the permission matrix has a row to read).
const B = { ceo: LOGINS.ceo.id, cd1: LOGINS.corpdev.id, noprofile: LOGINS.noprofile.id };
const usersB = [
  { id: B.ceo, email: "ceo@example.test", app_metadata: { provider: "email" }, created_at: "2026-12-10T08:00:00+00:00" },
  { id: B.cd1, email: "corpdev1@example.test", app_metadata: { provider: "email" }, created_at: "2026-12-10T08:00:01+00:00" },
  { id: B.noprofile, email: "former@example.test", app_metadata: { provider: "email" }, created_at: "2026-12-10T08:00:02+00:00" },
];
const profilesB = [
  { id: B.ceo, username: "ceo", display_name: "CEO", role: "ceo", created_at: "2026-12-10T08:00:00+00:00" },
  { id: B.cd1, username: "corpdev1", display_name: "Corp Dev 1", role: "corpdev", created_at: "2026-12-10T08:00:00+00:00" },
];
function makeB() {
  const db = startDb();
  const applied = without0010(db);
  if (!applied.every((r) => r.ok)) throw new Error("migrations failed on B: " + JSON.stringify(applied));
  seedProject(db, { users: usersB, tables: { profiles: profilesB, kensho_store: [{ id: "league:3", doc: { rows: [] }, fetched_at: "2026-12-10T08:00:00+00:00" }] } });
  return db;
}
/** Everything a restore could change, comparable between runs: rows by id with doc and created_at (restore_log
    apart), history without its ids and times, logins and Auth. */
function snapshot(db) {
  const s = {};
  for (const t of TRACKER) s[t] = db.rows(`select id, doc, created_at from public.${t} where id <> ${"'" + LOG_ID + "'"} order by id`).map((r) => canon([r.id, r.doc, Date.parse(r.created_at)]));
  s.history = db.rows(`select tbl, record_id, op, changes, changed_by from public.history`).map(canon).sort();
  s.profiles = canon(db.rows(`select * from public.profiles order by id`));
  s.users = canon(db.rows(`select id, raw_app_meta_data from auth.users order by id`));
  s.kensho = canon(db.rows(`select id, doc from public.kensho_store order by id`));
  return s;
}
const restoreLog = (db) => db.rows(`select doc from public.settings where id = '${LOG_ID}'`)[0]?.doc?.entries || [];
/** The preview's per-table line: [in file, here, to add, to change, unchanged, only here]. */
const counts = (so, t) => { const m = new RegExp(`^  ${t}\\s+(\\d+)\\s+(\\S+)\\s+(\\d+)\\s+(\\d+)\\s+(\\d+)\\s+(\\d+)\\s*$`, "m").exec(so); return m ? m.slice(1).map((x) => (/^\d+$/.test(x) ? +x : x)) : null; };

const dbs = [];
const T0 = Date.now(), lap = (w) => process.env.DRILL_TIMING && console.error(`[${((Date.now() - T0) / 1000).toFixed(1)}s] ${w}`);
try {
  // ================= 1. back up project A with the real script =================
  const dbA = startDb(); dbs.push(dbA);
  ok("A: every migration but 0010 (and 0012, which needs it) applied (0011 included)", without0010(dbA).every((r) => r.ok));
  seedProject(dbA, { users: usersA, tables: a });
  const bridgeA = await startBridge(dbA);
  let r = await cli(bridgeA, "backup.mjs", ["--out", work]);
  const file = join(work, readdirSync(work).find((f) => f.endsWith(".enc")));
  ok("backup of A through the bridge: finishes and prints the counts", r.code === 0 && Object.entries(COUNTS_A).every(([t, n]) => r.so.includes(`  ${t}: ${n}\n`)) && r.so.includes("logins known to Supabase Auth: 4 (ids only)"), [r.so, r.se]);
  const saved = decrypt(readFileSync(file, "utf8"), PASS);
  ok("backup: every row of every backed-up table, read 1,000 at a time (notes took two pages)", Object.entries(COUNTS_A).every(([t, n]) => saved.tables[t].length === n) && bridgeA.log.filter((l) => l.path === "/rest/v1/notes").length === 2 && !("kensho_store" in saved.tables), saved.counts);
  ok("backup: Auth's ids and the removed login's saved name, never an address (Auth answered with addresses)", saved.auth.length === 4 && saved.auth.find((u) => u.id === A.gone)?.saved?.username === "jlee" && saved.auth.find((u) => u.id === A.cd1)?.cloudflare === true && !JSON.stringify(saved.auth).includes("@"), saved.auth);
  ok("backup: the rows are the database's (timestamps as PostgREST writes them, history ids kept)", saved.tables.deals[0].updated_at === "2026-12-01T10:15:00+00:00" && saved.tables.history.map((h) => h.id).join() === "1,2,3,4", saved.tables.deals[0]);
  ok("backup: wrote nothing to A", writes(bridgeA.log).length === 0);
  await bridgeA.close();
  const aBefore = snapshot(dbA);

  lap("backup done");
  // ================= 2. replacement project B: preview, draft, confirm, apply =================
  const dbB = makeB(); dbs.push(dbB);
  const bridgeB = await startBridge(dbB);
  const hostB = new URL(bridgeB.url).host;
  const bEmpty = snapshot(dbB);
  r = await cli(bridgeB, "restore.mjs", [file]);
  ok("preview: a replacement project, and nothing written", r.code === 0 && r.so.startsWith("This looks like a recovery into a replacement project: none of the backup's 3 logins are here with the same id") && writes(bridgeB.log).length === 0 && canon(snapshot(dbB)) === canon(bEmpty), [r.so.slice(0, 300), r.se]);
  ok("preview: one plain line says history and original stamps won't be restored until 0010 is run, naming the file", r.so.split("\n").filter((l) => l.includes("supabase/migrations/0010_restore_provenance.sql")).length === 1 && r.so.includes("History and original stamps: not restored until you run supabase/migrations/0010_restore_provenance.sql in this project's SQL editor"), r.so);
  ok("preview: names the missing login (corpdev2) and the removed one", /corpdev2\s+corpdev\s+-> NO MATCH YET/.test(r.so) && /\(was jlee\)/.test(r.so), r.so);
  const mapFile = join(work, "map.json");
  r = await cli(bridgeB, "restore.mjs", [file, "--draft-map", mapFile]);
  const draft = JSON.parse(readFileSync(mapFile, "utf8"));
  const line = (id) => draft.users.find((u) => u.old === id);
  ok("draft mapping: by username to B's ids; corpdev2 has no login here; the removed login proposed as gone", r.code === 0 && draft.destination === hostB && line(A.ceo).new === B.ceo && line(A.cd1).new === B.cd1 && line(A.cd2).new === null && /no login "corpdev2" here/.test(line(A.cd2).why) && line(A.gone).new === GONE && draft.users.length === 4, draft);
  line(A.cd2).new = GONE; draft.status = "confirmed";
  writeFileSync(mapFile, JSON.stringify(draft, null, 2));
  r = await cli(bridgeB, "restore.mjs", [file, "--map", mapFile]);
  ok("preview with the confirmed mapping: ready, still nothing written", r.code === 0 && r.so.includes("Ready to restore.") && /corpdev2\s+corpdev\s+-> gone/.test(r.so) && writes(bridgeB.log).length === 0, r.so);
  const promise = Object.fromEntries(TRACKER.map((t) => [t, counts(r.so, t)]));
  ok("preview: the promise per table (in file, here, to add)", canon(promise) === canon({ bankers: [1, 0, 1, 0, 0, 0], deals: [3, 0, 3, 0, 0, 0], notes: [1205, 0, 1205, 0, 0, 0], settings: [4, 0, 4, 0, 0, 0] }), promise);

  const before = new Date(Date.now() - 1000).toISOString(), nWrites0 = writes(bridgeB.log).length;
  r = await cli(bridgeB, "restore.mjs", [file, "--map", mapFile, "--apply", "--yes", "--operator", "Drill operator"]);
  ok("apply: finishes and checks itself", r.code === 0 && r.so.includes("Check: read back, every restored record matches the backup."), [r.so.slice(-600), r.se]);
  ok("apply: the requests were the log entry, bankers, deals, notes in three batches of up to 500, settings, then the log entry finished (an upsert that only updates: 200)", canon(writes(bridgeB.log).slice(nWrites0).map((l) => [l.method, l.table, l.status])) === canon([["GET", "settings", 200]].slice(1).concat([["POST", "settings", 201], ["POST", "bankers", 201], ["POST", "deals", 201], ["POST", "notes", 201], ["POST", "notes", 201], ["POST", "notes", 201], ["POST", "settings", 201], ["POST", "settings", 200]])), writes(bridgeB.log).slice(nWrites0).map((l) => [l.method, l.table, l.status]));

  // ---- record counts per table equal the preview's promise (here + to add), read as the database holds them
  const countB = (t) => dbB.rows(`select count(*)::int as n from public.${t} where id <> '${LOG_ID}'`)[0].n;
  ok("counts: every table holds what the preview promised", TRACKER.every((t) => countB(t) === promise[t][1] + promise[t][2]), Object.fromEntries(TRACKER.map((t) => [t, countB(t)])));
  ok("counts: logins, Auth and saved Kensho results untouched; history is the database's own (below)", canon(snapshot(dbB).profiles) === canon(bEmpty.profiles) && snapshot(dbB).users === bEmpty.users && snapshot(dbB).kensho === bEmpty.kensho);

  // ---- every user reference points at B's ids; the gone logins' names are kept and their ids are nowhere
  const rowsB = Object.fromEntries(TRACKER.map((t) => [t, dbB.rows(`select * from public.${t} order by id`)]));
  const seen = {}, idsB = new Set([B.ceo, B.cd1]);
  for (const t of TRACKER) for (const row of rowsB[t]) eachUserRef(t, row, (id, place) => { (seen[place] ||= new Set()).add(id); return undefined; });
  const stray = Object.entries(seen).flatMap(([place, ids]) => [...ids].filter((id) => !idsB.has(id)).map((id) => `${place}: ${id}`));
  ok("user references: every id in every place the restore knows (teams, creators, authors, last savers, followers) is one of B's logins", stray.length === 0 && ["deals.doc.teamIds", "deals.doc.createdBy", "deals.doc.updatedBy", "notes.doc.authorId", "settings.doc.updatedBy", "settings.watchlist.items.fol"].every((p) => seen[p]?.size), { stray, places: Object.keys(seen) });
  const everything = dbB.rows(`select to_jsonb(x) as j from (select * from public.deals union all select * from public.bankers union all select * from public.notes union all select * from public.settings) x`).map((x) => x.j)
    .concat(dbB.rows(`select to_jsonb(h) as j from public.history h`).map((x) => x.j), dbB.rows(`select to_jsonb(p) as j from public.profiles p`).map((x) => x.j));
  ok("user references: none of A's ids is anywhere in B (any table, any column, the history and restore_log included)", !allStrings(everything).some((s) => Object.values(A).includes(s)));
  const D = (t, id) => rowsB[t].find((x) => x.id === id);
  ok("gone: corpdev2 (no login in B) leaves deal teams and stops following; its id is emptied and its name kept", canon(D("deals", "d1").doc.teamIds) === canon([B.cd1]) && canon(D("deals", "d2").doc.teamIds) === "[]" && D("deals", "d1").doc.updatedBy === "" && D("deals", "d1").doc.updatedByName === "Ann Lee"
    && D("notes", "n3").doc.authorId === "" && D("notes", "n3").doc.authorName === "Ann Lee" && D("notes", "nx0001").doc.authorName === "Ann Lee" && D("notes", "nx0001").doc.authorId === ""
    && canon(D("settings", "watchlist").doc.items[0].fol) === canon([B.cd1]) && canon(D("settings", "watchlist").doc.removed[0].fol) === "[]", [D("deals", "d1").doc, D("notes", "n3").doc]);
  const q0 = D("notes", "nx0000"), q2 = D("notes", "n2");
  ok("0011 and the restore: the closed CEO question and a gone login's closed, weeks-old question come back exactly (closedAt, createdAt, name kept; the gone author's id emptied)", q2.doc.closedAt === a.notes.find((n) => n.id === "n2").doc.closedAt && q2.doc.createdAt === a.notes.find((n) => n.id === "n2").doc.createdAt && q0.doc.kind === "Question" && q0.doc.closedAt === 1795000100000 && q0.doc.createdAt === 1795000000000 && q0.doc.authorId === "" && q0.doc.authorName === "J. Lee", [q2.doc, q0.doc]);
  ok("0011 and the restore: 0011's question policy is in B", dbB.rows(`select with_check from pg_policies where policyname = 'insert: questions from any login'`)[0]?.with_check.includes("jsonb_object_keys"));
  ok("gone: the login removed before the backup keeps its saved name where the record had none", D("notes", "n4").doc.authorId === "" && D("notes", "n4").doc.authorName === "J. Lee" && D("bankers", "b1").doc.updatedByName === "J. Lee" && D("deals", "d2").doc.createdBy === "");
  ok("relationships: notes on deals and bankers, answers to questions, bankers on deals, all present", rowsB.notes.every((n) => (!n.doc.dealId || D("deals", n.doc.dealId)) && (!n.doc.bankerId || D("bankers", n.doc.bankerId)) && (!n.doc.replyTo || D("notes", n.doc.replyTo))) && rowsB.deals.every((d) => (d.doc.bankerIds || []).every((b) => D("bankers", b))));
  ok("attribution: authors and creators are the same people in B; the names and times inside the records are kept", D("notes", "n2").doc.authorId === B.ceo && D("notes", "n1").doc.authorId === B.cd1 && D("deals", "d1").doc.createdBy === B.cd1 && D("deals", "d1").doc.updatedAt === a.deals[0].doc.updatedAt && D("deals", "d2").doc.updatedByName === "A. Chen");

  // ---- the backup author's five points
  // (1) stamp_update under the service key
  const stamps = TRACKER.flatMap((t) => rowsB[t].map((x) => ({ t, id: x.id, at: x.updated_at, by: x.updated_by })));
  ok("point 1: stamp_update sets updated_by to null under the service key (every restored row), and updated_at to the time of the restore", stamps.every((s) => s.by === null && Date.parse(s.at) >= Date.parse(before)), stamps.filter((s) => s.by !== null || Date.parse(s.at) < Date.parse(before)).slice(0, 3));
  // (2) log_change logs a restore's upserts (deletes: the in-place --remove-extra below)
  const histB = dbB.rows(`select tbl, record_id, op, changes, changed_by from public.history order by id`);
  ok("point 2: log_change logged the restore's upserts, one insert per deal and banker, with no person; notes and settings are not logged (as for everyone)", histB.length === 4 && histB.every((h) => h.op === "insert" && h.changed_by === null && canon(h.changes.doc) === canon(D(h.tbl, h.record_id).doc)) && canon(histB.map((h) => `${h.tbl}:${h.record_id}`).sort()) === canon(["bankers:b1", "deals:d1", "deals:d2", "deals:d3"]), histB);
  ok("history: nothing it did not do (none of A's history rows: A's d9 delete, A's people)", !histB.some((h) => h.record_id === "d9" || h.op !== "insert"));
  // (3) the upsert columns, created_at kept
  const createdKept = TRACKER.every((t) => rowsB[t].filter((x) => x.id !== LOG_ID).every((x) => Date.parse(x.created_at) === Date.parse(saved.tables[t].find((s) => s.id === x.id).created_at)));
  ok("point 3: the upserts (columns id, doc, created_at; on_conflict=id; Prefer: resolution=merge-duplicates) were accepted (201) and every created_at is the backup's", createdKept && writes(bridgeB.log).filter((l) => l.table !== "settings").every((l) => l.status === 201 && /columns=/.test(l.query) && /on_conflict=id/.test(l.query) && /resolution=merge-duplicates/.test(l.prefer) && decodeURIComponent(l.query).includes('"id","doc","created_at"')), writes(bridgeB.log).slice(0, 3));
  // (4) restore_log under row-level security
  const logRead = (who) => dbB.q(who).rows(`select id, doc from public.settings where id = '${LOG_ID}'`);
  const lr = { corpdev: logRead("corpdev"), ceo: logRead("ceo"), noprofile: logRead("noprofile"), anon: logRead("anon") };
  ok("point 4: restore_log is readable by Corp Dev and the CEO", lr.corpdev.rows?.length === 1 && lr.ceo.rows?.length === 1 && lr.ceo.rows[0].doc.entries[0].status === "finished" && lr.ceo.rows[0].doc.entries[0].operator === "Drill operator" && lr.ceo.rows[0].doc.entries[0].mode === "replacement", lr);
  ok("point 4: and not by a login with no profile (no rows) or anon (no grant, 42501)", lr.noprofile.rows?.length === 0 && lr.anon.error?.code === "42501", lr);
  // (5) the CEO's question and Alert notes
  const notesAs = (who) => dbB.q(who).rows(`select id from public.notes where id in ('n2', 'n3', 'n5')`).rows?.map((x) => x.id).sort().join();
  ok("point 5: the restored CEO question (and its answer) are readable by the CEO; the Alert note is hidden from the CEO and shown to Corp Dev", notesAs("ceo") === "n2,n3" && notesAs("corpdev") === "n2,n3,n5", { ceo: notesAs("ceo"), corpdev: notesAs("corpdev") });
  const followUp = dbB.q("ceo", { rollback: true }).count(`insert into public.notes (id, doc) values ('qf', '${JSON.stringify({ kind: "Question", dealId: "d1", replyTo: "n2", text: "And the reserve review?", authorId: B.ceo, authorName: "CEO", createdAt: Date.now() })}')`);
  ok("point 5: the CEO can still follow up on the restored question in their own name (the policy finds it)", followUp.n === 1, followUp);
  ok("point 5: the alerts settings row is hidden from the CEO too", dbB.q("ceo").rows(`select id from public.settings where id = 'alerts'`).rows?.length === 0 && dbB.q("corpdev").rows(`select id from public.settings where id = 'alerts'`).rows?.length === 1);

  // ---- permissions afterwards: the baseline matrix (tests/db/permission-matrix.mjs), on B after the restore
  const tablesB = dbB.rows(`select tablename from pg_tables where schemaname = 'public' order by 1`).map((x) => x.tablename);
  ok("permissions: the matrix covers every table in B (restore_runs comes with 0010, the trash tables with 0012; 0014's decision tables need both, so none here either)", canon(tablesB) === canon(Object.keys(EXPECT).filter((t) => t !== "restore_runs" && !["archives", "archived_deals", "archived_bankers", "archived_notes", "archived_history", "decisions", "decision_events", "archived_decisions", "archived_decision_events"].includes(t)).sort()));
  let cells = 0, wrong = [];
  for (const table of tablesB) for (const who of ["corpdev", "ceo", "noprofile", "anon"]) {
    const got = cellOf(dbB, who, table);
    for (const op of ["select", "insert", "update", "delete"]) { cells++; if (!matches(got[op], EXPECT[table][who][op])) wrong.push(checkName(table, who, op) + ` (got ${got[op]})`); }
  }
  ok(`permissions: after the restore all ${cells} cells (every table, login and operation) are what the baseline permission suite expects`, wrong.length === 0, wrong);
  ok("permissions: nothing the restore did changed a grant or a policy (B's schema matches a fresh B's)", (() => { const fresh = makeB(); try { return fresh.schemaDump() === dbB.schemaDump(); } finally { fresh.close(); } })());

  // ---- running it again: nothing to write but the log, and the history doesn't grow
  const s1 = snapshot(dbB), n1 = bridgeB.log.length;
  r = await cli(bridgeB, "restore.mjs", [file, "--map", mapFile, "--apply", "--yes"]);
  ok("again: nothing needed writing; only restore_log was written; history unchanged", r.code === 0 && r.so.includes("nothing needed writing") && writes(bridgeB.log.slice(n1)).every((l) => l.table === "settings") && canon(snapshot(dbB)) === canon(s1) && restoreLog(dbB).length === 2, [r.so.slice(-400), r.se]);

  // ---- the backup author's suspicions: what the database does today (no migration written)
  const svc = (sql) => dbB.q("service").count(sql);
  svc(`insert into public.deals (id, doc, created_at, updated_at, updated_by) values ('probe', '{}', '2001-01-01', '2001-01-01', '${B.cd1}')`);
  const probe = dbB.rows(`select extract(year from created_at)::int as c, extract(year from updated_at)::int as u, updated_by from public.deals where id = 'probe'`)[0];
  ok("suspicion confirmed: updated_at and updated_by can't be kept by a restore; the service key sending them is overruled by stamp_update (created_at is kept)", probe.c === 2001 && probe.u >= 2026 && probe.updated_by === null, probe);
  const back = svc(`insert into public.history (tbl, record_id, op, changes, changed_at, changed_by) values ('deals', 'd1', 'update', '{"stage":{"from":"LOI","to":"Diligence"}}', '2026-12-01T10:15:00Z', '${B.cd1}')`);
  const backRow = dbB.rows(`select id, extract(year from changed_at)::int as y, changed_by from public.history where changed_by is not null`)[0];
  ok("suspicion refuted in part: the service key can write history rows back today, keeping their time and a mapped person (new row numbers)", back.n === 1 && backRow?.y === 2026 && backRow.changed_by === B.cd1, [back, backRow]);
  ok("... but not with their old row numbers (history.id is generated always: 428C9)", svc(`insert into public.history (id, tbl, record_id, op) values (1, 'deals', 'd1', 'update')`).error?.code === "428C9");
  ok("suspicion confirmed: the history can't mark a restore as one (only deals and bankers, only insert, update and delete: 23514)", svc(`insert into public.history (tbl, record_id, op) values ('deals', 'd1', 'restore')`).error?.code === "23514" && svc(`insert into public.history (tbl, record_id, op) values ('restore', 'r1', 'insert')`).error?.code === "23514");
  dbB.psql(`delete from public.history where changed_by is not null; delete from public.deals where id = 'probe';`);
  await bridgeB.close();

  lap("B done");
  // ================= 3. in place: A onto A after some edits and deletions =================
  ok("A is as it was backed up (the backup and the B drill didn't touch it)", canon(snapshot(dbA)) === canon(aBefore));
  const asA = dbA.q({ id: A.cd1, username: "corpdev1" });
  const edit = [
    asA.count(`update public.deals set doc = doc || '{"stage":"Closed"}' where id = 'd1'`),
    asA.count(`update public.notes set doc = doc || '{"text":"Management call moved."}' where id = 'n1'`),
    asA.count(`delete from public.deals where id = 'd3'`),
    asA.count(`delete from public.notes where id = 'n4'`),
    asA.count(`insert into public.deals (id, doc) values ('d4', '{"codename":"Project Atlas","target":"Northwind Holdings","stage":"Screening"}')`),
    asA.count(`insert into public.notes (id, doc) values ('n9', '{"kind":"Call","dealId":"d4","text":"Intro call.","authorId":"${A.cd1}","authorName":"A. Chen"}')`),
  ];
  ok("A: Corp Dev's edits after the backup were saved (2 changed, 2 deleted, 2 added)", edit.every((e) => e.n === 1), edit);
  const bridgeA2 = await startBridge(dbA);
  const histA = () => dbA.rows(`select tbl, record_id, op, changes, changed_by from public.history order by id`);
  r = await cli(bridgeA2, "restore.mjs", [file]);
  ok("in place: preview says so; two records saved after the backup are conflicts; the deletions are to add; the additions are only here", r.code === 0 && r.so.startsWith("This looks like an in-place restore") && /Conflicts: 2 records were saved here after the backup/.test(r.so)
    && canon(counts(r.so, "deals")) === canon([3, 3, 1, 1, 1, 1]) && canon(counts(r.so, "notes")) === canon([1205, 1205, 1, 1, 1203, 1]), r.so);
  let h0 = histA().length, w0 = writes(bridgeA2.log).length;
  r = await cli(bridgeA2, "restore.mjs", [file, "--apply", "--yes"]);
  ok("in place: --apply without choosing stops before any write", r.code === 1 && /--keep-newer or --overwrite-newer/.test(r.se) && writes(bridgeA2.log).length === w0 && histA().length === h0, r.se);
  const rowA = (t, id) => dbA.rows(`select * from public.${t} where id = '${id}'`)[0];
  r = await cli(bridgeA2, "restore.mjs", [file, "--apply", "--yes", "--keep-newer"]);
  let delta = histA().slice(h0);
  ok("in place --keep-newer: the deleted deal and note are back (with their created_at), the newer edits and the additions are left", r.code === 0 && rowA("deals", "d3")?.doc.stage === "Screening" && Date.parse(rowA("deals", "d3").created_at) === Date.parse(a.deals[2].created_at) && !!rowA("notes", "n4") && rowA("deals", "d1").doc.stage === "Closed" && rowA("notes", "n1").doc.text === "Management call moved." && !!rowA("deals", "d4") && !!rowA("notes", "n9"), [r.so.slice(-500), r.se]);
  ok("in place --keep-newer: the history shows exactly the deal it put back (an insert, no person)", delta.length === 1 && delta[0].op === "insert" && delta[0].record_id === "d3" && delta[0].changed_by === null, delta);
  h0 = histA().length;
  r = await cli(bridgeA2, "restore.mjs", [file, "--apply", "--yes", "--overwrite-newer"]);
  delta = histA().slice(h0);
  ok("in place --overwrite-newer: the backup's versions win; the additions are still left", r.code === 0 && rowA("deals", "d1").doc.stage === "Diligence" && rowA("notes", "n1").doc.text === "Management call booked." && !!rowA("deals", "d4") && !!rowA("notes", "n9"), [r.so.slice(-500), r.se]);
  ok("point 2 (updates): log_change logged the overwrite as an update of the changed field only, with no person", delta.length === 1 && delta[0].op === "update" && canon(delta[0].changes) === canon({ stage: { from: "Closed", to: "Diligence" } }) && delta[0].changed_by === null, delta);
  h0 = histA().length;
  r = await cli(bridgeA2, "restore.mjs", [file, "--apply", "--yes", "--remove-extra"]);
  delta = histA().slice(h0);
  ok("in place --remove-extra: the deal and note added after the backup are removed", r.code === 0 && !rowA("deals", "d4") && !rowA("notes", "n9") && /removed: notes 1, deals 1/.test(r.so), [r.so.slice(-500), r.se]);
  ok("point 2 (deletes): log_change logged the removal as a delete with the last doc and no person (notes aren't logged)", delta.length === 1 && delta[0].op === "delete" && delta[0].record_id === "d4" && delta[0].changes.doc.codename === "Project Atlas" && delta[0].changed_by === null, delta);
  const aAfter = snapshot(dbA);
  ok("in place: A's records are the backup's again (docs and created_at), logins and Auth untouched", TRACKER.every((t) => canon(aAfter[t]) === canon(aBefore[t])) && aAfter.profiles === aBefore.profiles && aAfter.users === aBefore.users, TRACKER.filter((t) => canon(aAfter[t]) !== canon(aBefore[t])));
  ok("in place: restore_log has the three runs, each finished, in place", canon(restoreLog(dbA).map((e) => [e.status, e.mode])) === canon([["finished", "in-place"], ["finished", "in-place"], ["finished", "in-place"]]), restoreLog(dbA));
  await bridgeA2.close();

  lap("in place done");
  // ================= 4. interrupted restores: the bridge dies after the Nth request, for every N =================
  const mapFor = (bridge) => { const f = join(work, `map-${bridge.port}.json`); writeFileSync(f, JSON.stringify({ ...draft, destination: new URL(bridge.url).host })); return f; };
  const wipe = (db) => { const x = db.psql(`truncate public.deals, public.bankers, public.notes, public.settings, public.history restart identity;`); if (!x.ok) throw new Error(x.error.message); };
  const dbC = makeB(); dbs.push(dbC);
  const cEmpty = snapshot(dbC);
  let bridge = await startBridge(dbC);
  r = await cli(bridge, "restore.mjs", [file, "--map", mapFor(bridge), "--apply", "--yes"]);
  const clean = snapshot(dbC), cleanLog = bridge.log.slice();
  await bridge.close();
  ok("interrupted: the clean restore to compare with", r.code === 0 && canon(clean.notes.length) === "1205", [r.so.slice(-300), r.se]);
  const total = cleanLog.length, writeAt = cleanLog.filter((l) => l.method !== "GET").map((l) => l.n);
  ok(`interrupted: a clean restore makes ${total} requests, ${writeAt.length} of them writes`, total > 15 && writeAt.length === 8, cleanLog.map((l) => l.shape));
  const cases = [...Array.from({ length: total }, (_, n) => ({ n, mode: "before" })), ...writeAt.map((n) => ({ n, mode: "after" }))];

  // Four workers, each with its own cluster, so the reads' retries (supabase-js waits 1 + 2 + 4 s before giving up
  // on a GET) overlap. Each case starts from B's starting state, checked.
  const results = [];
  async function worker(db, mine) {
    for (const c of mine) {
      wipe(db);
      const startOk = canon(snapshot(db)) === canon(cEmpty);
      const br = await startBridge(db, { killAfter: c.n, killMode: c.mode });
      const first = await cli(br, "restore.mjs", [file, "--map", mapFor(br), "--apply", "--yes"]);
      await br.close();
      const mid = snapshot(db), midLog = restoreLog(db);
      const br2 = await startBridge(db);
      const again = await cli(br2, "restore.mjs", [file, "--map", mapFor(br2), "--apply", "--yes"]);
      await br2.close();
      lap(`case ${c.mode} ${c.n}`);
      results.push({ ...c, startOk, first, mid, midLog, again, end: snapshot(db), endLog: restoreLog(db), what: cleanLog[c.mode === "before" ? c.n : c.n - 1]?.shape || "" });
    }
  }
  const pool = [dbC];
  for (let i = 1; i < 4; i++) { const x = makeB(); dbs.push(x); pool.push(x); }
  await Promise.all(pool.map((db, i) => worker(db, cases.filter((_, j) => j % pool.length === i))));
  results.sort((x, y) => (x.mode === y.mode ? x.n - y.n : x.mode === "before" ? -1 : 1));
  const subset = (mid, full) => TRACKER.every((t) => mid[t].every((row) => full[t].includes(row))) && mid.history.every((h) => full.history.includes(h));
  for (const x of results) {
    const label = x.mode === "before" ? `cut before request ${x.n + 1} of ${total} (${x.what})` : `cut after request ${x.n} of ${total} was applied, before its answer (${x.what})`;
    const dealIds = new Set(JSON.parse(`[${x.mid.deals.join(",")}]`).map((d) => d[0])), bankerIds = new Set(JSON.parse(`[${x.mid.bankers.join(",")}]`).map((d) => d[0]));
    const midNotes = JSON.parse(`[${x.mid.notes.join(",")}]`).map((n) => n[1]), midDeals = JSON.parse(`[${x.mid.deals.join(",")}]`).map((d) => d[1]);
    ok(`${label}: started from B's starting state`, x.startOk);
    ok(`${label}: the script stops with a plain message (exit 1, no stack trace)`, x.first.code === 1 && !STACK.test(x.first.se) && x.first.se.trim().length > 0, x.first.se.slice(0, 600));
    ok(`${label}: never worse than none (every row present is the backup's, no note without its deal or banker, no deal without its bankers, logins, Auth and Kensho untouched)`,
      subset(x.mid, clean) && midNotes.every((n) => (!n.dealId || dealIds.has(n.dealId)) && (!n.bankerId || bankerIds.has(n.bankerId))) && midDeals.every((d) => (d.bankerIds || []).every((b) => bankerIds.has(b)))
      && x.mid.profiles === cEmpty.profiles && x.mid.users === cEmpty.users && x.mid.kensho === cEmpty.kensho);
    ok(`${label}: restore_log tells the truth (no entry, "started", or "finished" only once every record is written)`, x.midLog.length <= 1 && (x.midLog.length === 0 || x.midLog[0].status === "started" || (x.midLog[0].status === "finished" && TRACKER.every((t) => canon(x.mid[t]) === canon(clean[t])))), x.midLog);
    ok(`${label}: run again, it finishes with the same records and history as a clean restore`, x.again.code === 0 && TRACKER.every((t) => canon(x.end[t]) === canon(clean[t])) && canon(x.end.history) === canon(clean.history) && x.endLog[0]?.status === "finished", [x.again.so.slice(-300), x.again.se.slice(0, 300)]);
  }
} finally {
  for (const db of dbs) { try { db.close(); } catch { /* already stopped */ } }
  rmSync(work, { recursive: true, force: true });
}
done();
