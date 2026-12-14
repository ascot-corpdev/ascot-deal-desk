// Migration 0013 (supabase/migrations/0013_snapshots.sql), weekly pipeline snapshots, on the real migrations: the
// verify query in its header; who may read and save (Corp Dev, a second Corp Dev, the CEO, a login with no profile,
// anon, the service key); that nobody can change or remove a snapshot, the table's owner included; snapshot_save's
// stamps, shape checks and size cap; a repeat run for the same id (exists, unchanged); two calls for one id at the same
// moment from two connections; the file run again; the rollback in its header run as written (the project exactly as
// before 0013) and the file run once more; a project without 0013 (everything else exactly as with it); and the backup
// and restore (scripts/backup-lib.mjs, scripts/restore-lib.mjs): snapshots added where missing, never overwritten, and
// a project without 0013 refusing a backup that has them. Every name is made up.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { startDb, skipWithoutPostgres, checker, ROOT, LOGINS, lit, claimsFor } from "./harness.mjs";
import { cellOf, EXPECT, matches } from "./permission-matrix.mjs";
import { restClient } from "./postgrest.mjs";
import { TABLES, dump } from "../../scripts/backup-lib.mjs";
import { plan, apply, readDestination } from "../../scripts/restore-lib.mjs";

skipWithoutPostgres("db/snapshots");
const { ok, done } = checker();
const j = (o) => JSON.stringify(o);
const FILE = join(ROOT, "supabase/migrations/0013_snapshots.sql");
const TEXT = readFileSync(FILE, "utf8");
const header = (re) => { const m = re.exec(TEXT); if (!m) throw new Error("header block not found: " + re); return m[1].split("\n").map((l) => l.replace(/^--\s?/, "")).join("\n"); };
const VERIFY = header(/-- HOW TO CHECK IT WORKED[^\n]*\n((?:--[^\n]*\n)+?)--\n/).replace(/^Expect[^\n]*\n/m, "");
const ROLLBACK = /\/\*\n([\s\S]*?)\*\//.exec(TEXT)[1];
function background(db, who, sql, hold, end = "commit") {
  const { role, claims } = claimsFor(who);
  const text = `begin;\nset local role ${role};\nset local "request.jwt.claims" to ${lit(JSON.stringify(claims))};\n${sql};\nselect pg_sleep(${hold});\n${end};\n`;
  const p = spawn(join(db.bin, "psql"), ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-h", db.sock, "-p", String(db.port), "-U", "authenticator", "-d", "postgres", "-f", "-"],
    { env: { PATH: process.env.PATH || "/usr/bin:/bin", LANG: "C.UTF-8", TZ: "UTC" } });
  let err = ""; p.stderr.on("data", (d) => { err += d; });
  p.stdin.end(text);
  return new Promise((res) => p.on("close", (code) => res({ code, err })));
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A snapshot as the page builds it (web/index.html, snapBuild): times relative to the database's real clock.
const NOW = Date.now(), CUT = Math.floor((NOW - 2 * 86400000) / 60000) * 60000;
const utcDate = (ms) => new Date(ms).toISOString().slice(0, 10);
const WK = "wk-" + utcDate(CUT);
const doc = (over = {}) => ({ v: 1, kind: "weekly", label: "", reportDate: utcDate(CUT), tz: "UTC", cutoff: new Date(CUT).toISOString(), capturedAt: new Date(NOW).toISOString(), capturedByName: "A. Chen",
  currency: "USD", unit: "$M", rules: { pipelineStages: ["Screening", "NDA signed", "LOI", "Diligence"], stallDays: 30, lateAfterMinutes: 15 },
  deals: [{ id: "harbor", name: "Project Harbor", stage: "LOI", track: "Acquire", ev: 310, stageSince: null, createdAt: 1790000000000, lastActivityAt: 1790000000000, decisions: null }, { id: "lumen", name: "Project Lumen", stage: "Screening", track: "Add", ev: null }],
  totals: { deals: 2, pipelineDeals: 2, pipelineEv: 310, pipelineEvKnown: 1, pipelineEvMissing: 1, stalled: 0, decisionsOutstanding: null }, ...over });
const base = (over = {}) => ({ ...doc({ kind: "manual", label: "Board meeting", cutoff: new Date(NOW).toISOString(), reportDate: utcDate(NOW) }), ...over });
const save = (q, id, d) => { const r = q.rows(`select public.snapshot_save(${lit(id)}, ${d === undefined ? "null" : lit(j(d)) + "::jsonb"}) as r`); return r.error ? { error: r.error } : r.rows[0].r; };

const dbs = [];
try {
  // ---------- a project with every migration ----------
  const db = startDb(); dbs.push(db);
  const before = startDb(); dbs.push(before);   // the same project without 0013
  ok("every migration applies", db.applyMigrations().every((r) => r.ok));
  ok("a project without 0013: every other migration applies", before.migrationFiles().filter((f) => !/0013_/.test(f)).map((f) => before.applyFile(f)).every((r) => r.ok));   // 0017 (the trash fixes) included: it doesn't need 0013
  const ref12 = before.schemaDump();
  db.seedLogins(); before.seedLogins();
  const v = db.rows(VERIFY.trim().replace(/;$/, ""))[0];
  ok("the verify query in the header: every column true", Object.values(v).length === 5 && Object.values(v).every((x) => x === true), v);
  const s0 = db.schemaDump();
  ok("run again: succeeds and changes nothing", db.applyFile(FILE).ok && db.schemaDump() === s0);

  const cd = db.q("corpdev"), cd2 = db.q("corpdev2"), ceo = db.q("ceo"), np = db.q("noprofile"), anon = db.q("anon"), svc = db.q("service");
  // ---------- saving ----------
  let r = save(cd, WK, doc());
  const row = db.rows(`select id, created_at, created_by, doc from public.snapshots where id = ${lit(WK)}`)[0];
  ok("Corp Dev saves a weekly snapshot: status saved, stamped with the database's time and the caller", r.status === "saved" && r.id === WK && row.created_by === LOGINS.corpdev.id && Math.abs(Date.parse(row.created_at) - Date.now()) < 60000 && j(row.doc) === j(db.rows(`select ${lit(j(doc()))}::jsonb as d`)[0].d), { r, row });
  r = save(cd2, WK, doc({ capturedByName: "Someone else", deals: [] , totals: {} }));
  const row2 = db.rows(`select id, created_at, created_by, doc from public.snapshots where id = ${lit(WK)}`)[0];
  ok("a repeat run for the same week (a second Corp Dev): status exists, the stored row returned, nothing changed", r.status === "exists" && r.doc.capturedByName === "A. Chen" && r.created_by === LOGINS.corpdev.id && j(row2) === j(row), r);
  ok("a second Corp Dev saves a baseline of their own", save(cd2, "bl-corpdev2base1", base()).status === "saved" && db.rows(`select created_by from public.snapshots where id = 'bl-corpdev2base1'`)[0].created_by === LOGINS.corpdev2.id);
  ok("the CEO can't save (42501)", save(ceo, "bl-ceotrying0001", base()).error?.code === "42501");
  ok("a login with no profile can't save (42501)", save(np, "bl-noprofile0001", base()).error?.code === "42501");
  ok("anon can't even call it (no grant)", save(anon, "bl-anonymous0001", base()).error?.code === "42501" && !db.rows(`select has_function_privilege('anon', 'public.snapshot_save(text,jsonb)', 'execute') x`)[0].x);
  ok("the service key's call is refused too (no login, so no role)", save(svc, "bl-servicekey001", base()).error?.code === "42501");
  ok("nothing the refused calls tried was stored", db.rows(`select count(*)::int n from public.snapshots`)[0].n === 2);

  // ---------- reading ----------
  const ids = (q) => q.rows(`select id from public.snapshots order by id`);
  ok("Corp Dev, a second Corp Dev and the CEO read every snapshot", [cd, cd2, ceo].every((q) => j(ids(q).rows?.map((x) => x.id)) === j(["bl-corpdev2base1", WK])));
  ok("a login with no profile reads none; anon gets no grant", ids(np).rows?.length === 0 && ids(anon).error?.code === "42501");

  // ---------- immutable ----------
  for (const [who, q] of [["corpdev", cd], ["ceo", ceo], ["service", svc]]) {
    ok(`${who}: an update is refused`, q.count(`update public.snapshots set doc = '{}'`).error?.code === "42501");
    ok(`${who}: a delete is refused`, q.count(`delete from public.snapshots`).error?.code === "42501");
    ok(`${who}: TRUNCATE is refused`, q(`truncate public.snapshots`).error?.code === "42501");
  }
  ok("Corp Dev can't insert directly, around the function (no grant)", cd.count(`insert into public.snapshots (id, doc) values ('bl-directinsert1', '{}')`).error?.code === "42501");
  const own = db.psql(`update public.snapshots set doc = '{}'`, { user: "postgres" }), ownDel = db.psql(`delete from public.snapshots`, { user: "postgres" }), ownTr = db.psql(`truncate public.snapshots`, { user: "postgres" });
  ok("even the table's owner (the SQL editor) can't update, delete or truncate: the trigger refuses", !own.ok && !ownDel.ok && !ownTr.ok && /can't be changed or removed/.test(own.error.message + ownDel.error.message + ownTr.error.message), [own.error, ownDel.error, ownTr.error]);
  ok("the service key inserts (a restore adds missing snapshots)", db.q("service", { rollback: true }).count(`insert into public.snapshots (id, doc, created_at, created_by) values ('bl-restored00001', '{}', '2026-01-01', null)`).n === 1);
  ok("ids: only the page's two shapes", db.q("service", { rollback: true }).count(`insert into public.snapshots (id, doc) values ('anything', '{}')`).error?.code === "23514");

  // ---------- shape and size ----------
  const refused = (what, id, d, code = "DD010") => { const x = save(cd, id, d); ok(`refused (${code}): ${what}`, x.error?.code === code, x); };
  refused("an id the page doesn't make", "weekly-1", doc());
  refused("not an object", "bl-notanobject01", [1, 2]);
  refused("a key the page doesn't write (nothing else rides along in a row the CEO reads)", "bl-extrakey00001", base({ alertRecipients: ["ann.lee@example.test"] }));
  refused("a deal with a key the page doesn't write", "bl-extrakey00002", base({ deals: [{ id: "harbor", notes: "private" }] }));
  refused("a deal whose EV is text", "bl-evtext0000001", base({ deals: [{ id: "harbor", ev: "310" }] }));
  refused("a deal with no id", "bl-noid000000001", base({ deals: [{ name: "Harbor" }] }));
  refused("another version", "bl-version000001", base({ v: 2 }));
  refused("a weekly id on a baseline", WK.replace(/..$/, "01") === WK ? "wk-2000-01-02" : "wk-2000-01-01", base());
  refused("a baseline with no label", "bl-nolabel000001", base({ label: "  " }));
  refused("a label over 80 characters", "bl-longlabel0001", base({ label: "x".repeat(81) }));
  refused("another currency", "bl-currency00001", base({ currency: "GBP" }));
  refused("a time zone that doesn't exist", "bl-badzone000001", base({ tz: "Mars/Base" }));
  refused("a capture time more than a day off the database's clock", "bl-badclock00001", base({ capturedAt: new Date(NOW - 3 * 86400000).toISOString() }));
  refused("a weekly id that isn't its cutoff's date", "wk-" + utcDate(CUT - 86400000), doc());
  refused("a cutoff still to come", "wk-" + utcDate(NOW + 3 * 86400000), doc({ cutoff: new Date(NOW + 3 * 86400000).toISOString() }));
  refused("captured before its cutoff", WK, doc({ capturedAt: new Date(CUT - 3600000).toISOString() }));
  refused("no doc at all", "bl-nodoc00000001", undefined);
  const big = base({ deals: [{ id: "harbor", name: "x".repeat(1000000) }] });
  refused("over 1,000,000 bytes", "bl-toobig0000001", big, "DD011");
  refused("more than 5,000 deals", "bl-toomany000001", base({ deals: Array.from({ length: 5001 }, (_, i) => ({ id: "d" + i })) }), "DD011");
  const near = base({ deals: Array.from({ length: 2500 }, (_, i) => ({ id: "deal-" + i, name: "Project " + "n".repeat(200), stage: "Screening", track: "Acquire", ev: i, stageSince: null, createdAt: 1790000000000, lastActivityAt: 1790000000000, decisions: null })) });
  ok(`a big tracker (2,500 deals, ${j(near).length.toLocaleString("en-US")} bytes) still saves`, j(near).length > 600000 && save(cd, "bl-bigtracker001", near).status === "saved");

  // ---------- two calls for one id at the same moment ----------
  const W2 = "bl-sametime00001";
  let bg = background(db, "corpdev2", `select public.snapshot_save(${lit(W2)}, ${lit(j(base({ label: "First" })))}::jsonb)`, 1.5);
  await sleep(400);
  r = save(cd, W2, base({ label: "Second" }));
  let bgr = await bg;
  ok("two saves of one id at once: the second waits, then gets the first's row (exists), one row", bgr.code === 0 && r.status === "exists" && r.doc.label === "First" && r.created_by === LOGINS.corpdev2.id && db.rows(`select count(*)::int n from public.snapshots where id = ${lit(W2)}`)[0].n === 1, { bgr, r });
  const W3 = "bl-sametime00002";
  bg = background(db, "corpdev2", `select public.snapshot_save(${lit(W3)}, ${lit(j(base({ label: "Abandoned" })))}::jsonb)`, 1.5, "rollback");
  await sleep(400);
  r = save(cd, W3, base({ label: "Kept" }));
  bgr = await bg;
  ok("...and when the first is rolled back, the second's is saved", bgr.code === 0 && r.status === "saved" && db.rows(`select doc->>'label' l from public.snapshots where id = ${lit(W3)}`)[0].l === "Kept", { bgr, r });

  // ---------- the permission matrix row ----------
  const wrong = [];
  for (const who of ["corpdev", "ceo", "noprofile", "anon"]) { const c = cellOf(db, who, "snapshots"); for (const op of ["select", "insert", "update", "delete"]) if (!matches(c[op], EXPECT.snapshots[who][op])) wrong.push(`${who} ${op}: ${c[op]}`); }
  ok("the permission matrix's snapshots row holds", wrong.length === 0, wrong);

  // ---------- backup and restore ----------
  const backupOf = async (d) => { const { tables } = await dump(restClient(d, "service"), TABLES); return { createdAt: new Date().toISOString(), contents: 2, auth: [], tables }; };
  const restoreInto = async (d, b) => { const sb = restClient(d, "service"); const p = plan(b, await readDestination(sb, dump), { file: "test.enc" }); return { p, run: () => apply(sb, p) }; };
  const b = await backupOf(db);
  const all = (d) => d.rows(`select id, doc, created_at, created_by from public.snapshots order by id`);
  ok("the backup holds every snapshot", b.tables.snapshots.length === all(db).length && b.tables.snapshots.length === 5, b.tables.snapshots.length);
  const fresh = startDb(); dbs.push(fresh); fresh.applyMigrations(); fresh.seedLogins();
  let rr = await restoreInto(fresh, b);
  ok("into a fresh project: no errors, every snapshot to add", rr.p.errors.length === 0 && rr.p.snapshots.add.length === 5, rr.p.errors);
  await rr.run();
  ok("...added exactly: doc, created_at and created_by as they were", j(all(fresh)) === j(all(db)));
  rr = await restoreInto(fresh, b);
  ok("restored again: nothing to add, all the same", rr.p.errors.length === 0 && rr.p.snapshots.add.length === 0 && rr.p.snapshots.same.length === 5);
  await rr.run();
  ok("...and nothing changed", j(all(fresh)) === j(all(db)));
  // a snapshot with the same id here that differs: kept, said
  const odd = startDb(); dbs.push(odd); odd.applyMigrations(); odd.seedLogins();
  ok("(a project whose own snapshot has the same id)", save(odd.q("corpdev"), WK, doc({ capturedByName: "Another" })).status === "saved");
  rr = await restoreInto(odd, b);
  ok("a different snapshot here with the same id is kept, never overwritten, and said", rr.p.errors.length === 0 && rr.p.snapshots.differ.length === 1 && rr.p.warnings.some((w) => w.includes(WK) && /never change/.test(w)), rr.p.warnings);
  await rr.run();
  ok("...the one here unchanged; the others added", odd.rows(`select doc->>'capturedByName' n from public.snapshots where id = ${lit(WK)}`)[0].n === "Another" && odd.rows(`select count(*)::int n from public.snapshots`)[0].n === 5);
  // without 0013 the restore refuses rather than lose them
  rr = await restoreInto(before, b);
  ok("into a project without 0013: refused, saying to run it first; nothing written", rr.p.errors.some((e) => /0013_snapshots\.sql/.test(e)), rr.p.errors);
  let threw = null; try { await rr.run(); } catch (e) { threw = e.message; }
  ok("...apply refuses too", /Nothing was written/.test(threw || ""));

  // ---------- a project without 0013: everything else as with it ----------
  ok("without 0013: reading snapshots is a missing table (the page then says so to Corp Dev)", before.q("corpdev").rows(`select id from public.snapshots`).error?.code === "42P01");
  const others = Object.keys(EXPECT).filter((t) => t !== "snapshots");
  const diff = [];
  for (const t of others) for (const who of ["corpdev", "ceo", "noprofile", "anon"]) { const c = cellOf(before, who, t); for (const op of ["select", "insert", "update", "delete"]) if (!matches(c[op], EXPECT[t][who][op]) && !(op !== "insert" && t !== "profiles" && c[op] === "0 rows")) diff.push(`${t} ${who} ${op}: ${c[op]}`); }
  ok("without 0013: every other table's permissions are the matrix's (its tables are empty here, so a read or write touching rows finds none)", diff.length === 0, diff);

  // ---------- the rollback in the header, run as written ----------
  const rb = db.psql(ROLLBACK, { user: "postgres" });   // as pasted: the block carries its own begin and commit
  ok("the rollback runs", rb.ok, rb.error);
  ok("...and the project is exactly as before 0013 (schema dump)", db.schemaDump() === ref12);
  ok("...the verify query now says no table", db.rows(`select to_regclass('public.snapshots') is null as gone, to_regprocedure('public.snapshot_save(text,jsonb)') is null as fn_gone`).every((x) => x.gone && x.fn_gone));
  ok("0013 runs again after the rollback, as on a new project", db.applyFile(FILE).ok && db.schemaDump() === s0);
} finally { for (const d of dbs) d.close(); }
done();
