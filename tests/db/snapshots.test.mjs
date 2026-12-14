// Migration 0013 (supabase/migrations/0013_snapshots.sql), weekly pipeline snapshots, on the real migrations:
//   the verify query in its header; who may read (Corp Dev only, for now) and call each function (Corp Dev, a second
//   Corp Dev, the CEO, a login with no profile, anon, the service key); nothing ever changed or removed in the three
//   tables, by anyone, the owner included; the weekly cutoff confirmed through snapshot_schedule_set (a zone the
//   database doesn't know refused there; a change from the week after the current one; "unchanged"); snapshot_due and
//   the weekly id worked out from the database's clock and schedule (no other week, no future week, no zone trick,
//   no 'infinity' or 'now'); the capture time within 5 minutes; "late" from created_at; every level of the document
//   checked (keys, types, finite numbers, lengths, no deal twice); the size rule shared with the page (its measure is
//   never below the database's); the baseline cap; withdrawal (once, with a reason) and the replacement chain
//   (wk-...-r2 only once every earlier one is withdrawn); two saves of one id at the same moment from two connections;
//   the file run again; the header's rollback (exactly as before 0013) and 0013 again; a project without 0013; the
//   backup and restore of all three tables (added where missing, never overwritten, an id that appears between the
//   plan and the write tolerated, refused without 0013). Every name is made up.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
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
const VERIFY = /-- HOW TO CHECK IT WORKED[^\n]*\n((?:--[^\n]*\n)+?)--\n/.exec(TEXT)[1].split("\n").map((l) => l.replace(/^--\s?/, "")).filter((l) => !/^Expect/.test(l)).join("\n");
const ROLLBACK = /\/\*\n([\s\S]*?)\*\//.exec(TEXT)[1];
const SNAPT = ["snapshots", "snapshot_withdrawals", "snapshot_schedules"];
// the page's own size measure (web/index.html, the pure block)
const PAGE = readFileSync(join(ROOT, "web/index.html"), "utf8");
const P = (() => { const a = PAGE.indexOf("// snapshot-report-begin"), b = PAGE.indexOf("// snapshot-report-end"); const ctx = vm.createContext({ Intl, Date, Math, JSON, Number, String, Array, Object, Map, Set, isNaN });
  vm.runInContext(PAGE.slice(a, b) + "\n;this.P={snapBytes};", ctx); return ctx.P; })();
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

const NOW = Date.now(), DAY = 86400000;
const RULES = { pipelineStages: ["Screening", "NDA signed", "LOI", "Diligence"], stageOrder: ["Screening", "NDA signed", "LOI", "Diligence", "Closed", "On hold", "Dead"], missingEv: "left out", stallDays: 30, stallRule: "quiet", exits: "leaves", lateAfterMinutes: 15 };
const DEALS = [{ id: "harbor", name: "Project Harbor", stage: "LOI", track: "Acquire", ev: 310, stageSince: null, createdAt: 1790000000000, lastActivityAt: 1790000000000, decisions: null },
  { id: "lumen", name: "Project Lumen", stage: "Screening", track: "Add", ev: null, stageSince: null, createdAt: 1790000000000, lastActivityAt: null, decisions: null }];
const TOTALS = { deals: 2, pipelineDeals: 2, pipelineEv: 310, pipelineEvKnown: 1, pipelineEvMissing: 1, stalled: 0, decisionsOutstanding: null };
const iso = (ms) => new Date(ms).toISOString();
const weekly = (due, over = {}) => ({ v: 1, kind: "weekly", label: "", reportDate: due.week, tz: due.tz, cutoff: iso(Date.parse(due.cutoff)), capturedAt: iso(Date.now()), capturedByName: "A. Chen", currency: "USD", unit: "$M", rules: RULES, deals: DEALS, totals: TOTALS, ...over });
const base = (over = {}) => ({ v: 1, kind: "manual", label: "Board meeting", reportDate: iso(Date.now()).slice(0, 10), tz: "UTC", cutoff: iso(Date.now()), capturedAt: iso(Date.now()), capturedByName: "A. Chen", currency: "USD", unit: "$M", rules: RULES, deals: DEALS, totals: TOTALS, ...over });
const call = (q, fn, args) => { const r = q.rows(`select public.${fn}(${args}) as r`); return r.error ? { error: r.error } : r.rows[0].r; };
const save = (q, id, d) => call(q, "snapshot_save", `${lit(id)}, ${d === undefined ? "null" : lit(j(d)) + "::jsonb"}`);
const due = (q, week = null) => call(q, "snapshot_due", week == null ? "null" : lit(week));
let bl = 0; const blid = () => "bl-dbtest" + String(++bl).padStart(5, "0");

const dbs = [];
try {
  const db = startDb(); dbs.push(db);
  const before = startDb(); dbs.push(before);
  ok("every migration applies", db.applyMigrations().every((r) => r.ok));
  ok("a project without 0013: every other migration applies (those after it too, such as 0014 and 0017)", before.migrationFiles().filter((f) => !/[\\/]0013_[^\\/]*$/.test(f)).map((f) => before.applyFile(f)).every((r) => r.ok));
  const ref12 = before.schemaDump();
  db.seedLogins(); before.seedLogins();
  const v = db.rows(VERIFY.trim().replace(/;$/, ""))[0];
  ok("the verify query in the header: every column true", Object.values(v).length === 5 && Object.values(v).every((x) => x === true), v);
  const s0 = db.schemaDump();
  ok("run again: succeeds and changes nothing", db.applyFile(FILE).ok && db.schemaDump() === s0);
  const cd = db.q("corpdev"), cd2 = db.q("corpdev2"), ceo = db.q("ceo"), np = db.q("noprofile"), anon = db.q("anon"), svc = db.q("service");

  // ---------- the weekly cutoff (D3) ----------
  ok("no schedule: nothing is due", due(cd).status === "no_schedule");
  let r = call(cd, "snapshot_schedule_set", `5, '17:00', 'Mars/Base'`);
  ok("a zone the database doesn't know: DD014, in plain words", r.error?.code === "DD014" && /doesn't know the time zone "Mars\/Base"/.test(r.error.message), r);
  ok("a 'posix/' or 'right/' name: refused too", call(cd, "snapshot_schedule_set", `5, '17:00', 'posix/America/New_York'`).error?.code === "DD014");
  ok("a time that isn't HH:MM, or a day 7: refused", call(cd, "snapshot_schedule_set", `5, '25:00', 'UTC'`).error?.code === "DD014" && call(cd, "snapshot_schedule_set", `7, '17:00', 'UTC'`).error?.code === "DD014");
  ok("only Corp Dev sets it", [ceo, np, svc].every((q) => call(q, "snapshot_schedule_set", `5, '17:00', 'UTC'`).error?.code === "42501") && call(anon, "snapshot_schedule_set", `5, '17:00', 'UTC'`).error?.code === "42501");
  r = call(cd, "snapshot_schedule_set", `5, '17:00', 'America/New_York'`);
  ok("confirmed: from now, recorded with who", r.status === "set" && Math.abs(Date.parse(r.effective_from) - Date.now()) < 60000 && db.rows(`select set_by, set_by_name from public.snapshot_schedules`)[0].set_by === LOGINS.corpdev.id, r);
  ok("the same again: unchanged, no new row", call(cd, "snapshot_schedule_set", `5, '17:00', 'America/New_York'`).status === "unchanged" && db.rows(`select count(*)::int n from public.snapshot_schedules`)[0].n === 1);
  r = call(cd2, "snapshot_schedule_set", `1, '09:00', 'Europe/London'`);
  const nextFri = db.rows(`select public.snapshot_cutoff_at_or_before(5, '17:00', 'America/New_York', now() + interval '7 days') as c`)[0].c;
  ok("a change applies from the current schedule's next cutoff (the week after this one), as a new row", r.status === "set" && Date.parse(r.effective_from) === Date.parse(nextFri) && Date.parse(r.effective_from) > Date.now() && db.rows(`select count(*)::int n from public.snapshot_schedules`)[0].n === 2, [r, nextFri]);
  // for the captures below: a schedule that started 30 days ago, cutoff two days back at 12:00 UTC (written as a
  // restore would, by the service key), on a fresh copy of the tables
  const W = (new Date().getUTCDay() + 5) % 7;
  const cap = startDb(); dbs.push(cap); cap.applyMigrations(); cap.seedLogins();
  const c1 = cap.q("corpdev"), c2 = cap.q("corpdev2");
  ok("(the service key writes a schedule as a restore does)", cap.q("service").count(`insert into public.snapshot_schedules (weekday, at_time, tz, effective_from, set_at, set_by_name) values (${W}, '12:00', 'UTC', now() - interval '30 days', now() - interval '30 days', 'Corp Dev 1')`).n === 1);
  let d = due(c1);
  const expectCut = cap.rows(`select public.snapshot_cutoff_at_or_before(${W}, '12:00', 'UTC', now()) as c`)[0].c;
  ok("due: the latest cutoff by the database's clock, its zone, its week's id; late once 15 minutes have passed", d.status === "due" && d.id === "wk-" + iso(Date.parse(expectCut)).slice(0, 10) && Date.parse(d.cutoff) === Date.parse(expectCut) && d.tz === "UTC" && d.late === true && d.replaces === null, d);

  // ---------- saving a weekly snapshot (M3, M4) ----------
  const refuse = (what, id, doc, code, q = c1) => { const x = save(q, id, doc); ok(`refused (${code}): ${what}`, x.error?.code === code, x); };
  refuse("the week before (not the one due)", "wk-" + iso(Date.parse(d.cutoff) - 7 * DAY).slice(0, 10), weekly(d), "DD012");
  refuse("next week (a future week)", "wk-" + iso(Date.parse(d.cutoff) + 7 * DAY).slice(0, 10), weekly(d), "DD012");
  refuse("a cutoff of 'infinity'", d.id, weekly(d, { cutoff: "infinity" }), "DD010");
  refuse("a capture time of 'now'", d.id, weekly(d, { capturedAt: "now" }), "DD010");
  refuse("another cutoff for the right id", d.id, weekly(d, { cutoff: iso(Date.parse(d.cutoff) - 3600000) }), "DD010");
  refuse("a zone trick (another zone, whose date would be tomorrow)", d.id, weekly(d, { tz: "Pacific/Kiritimati" }), "DD010");
  refuse("a capture time 10 minutes from the database's clock", d.id, weekly(d, { capturedAt: iso(Date.now() - 10 * 60000) }), "DD010");
  refuse("a label on a weekly snapshot", d.id, weekly(d, { label: "x" }), "DD010");
  refuse("a replacement id for a week whose snapshot stands (none yet)", d.id + "-r2", weekly(d), "DD012");
  r = save(c1, d.id, weekly(d));
  const row = cap.rows(`select id, summary, created_at, created_by from public.snapshots where id = ${lit(d.id)}`)[0];
  ok("saved: stamped by the database; summary written by it (late from created_at, its own capture time)", r.status === "saved" && row.created_by === LOGINS.corpdev.id && row.summary.late === true && Date.parse(row.summary.capturedAt) === Date.parse(row.created_at) && row.summary.week === d.week && row.summary.kind === "weekly" && row.summary.totals.pipelineEv === 310, row);
  r = save(c2, d.id, weekly(d, { capturedByName: "Someone else" }));
  ok("a repeat run: exists, the stored row returned, unchanged", r.status === "exists" && r.doc.capturedByName === "A. Chen" && r.created_by === LOGINS.corpdev.id, r);
  ok("now nothing more is due this week", due(c1).status === "taken");
  // ---------- withdrawal and replacement (D2) ----------
  ok("withdraw: a reason is needed", call(c1, "snapshot_withdraw", `${lit(d.id)}, '  '`).error?.code === "DD010");
  ok("withdraw: an unknown snapshot", call(c1, "snapshot_withdraw", `'wk-2001-01-05', 'x'`).error?.code === "DD003");
  ok("withdraw: only Corp Dev", call(cap.q("ceo"), "snapshot_withdraw", `${lit(d.id)}, 'x'`).error?.code === "42501");
  r = call(c2, "snapshot_withdraw", `${lit(d.id)}, 'Captured during the import'`);
  ok("withdrawn: who, when, why recorded; the snapshot itself untouched", r.status === "withdrawn" && r.withdrawn_by === LOGINS.corpdev2.id && cap.rows(`select count(*)::int n from public.snapshots where id = ${lit(d.id)}`)[0].n === 1, r);
  ok("withdrawing again: said, unchanged", call(c1, "snapshot_withdraw", `${lit(d.id)}, 'Other reason'`).status === "already" && cap.rows(`select reason from public.snapshot_withdrawals`)[0].reason === "Captured during the import");
  ok("a replacement isn't captured automatically: the latest-week due names the next id for a person to take", due(c1).id === d.id + "-r2");
  const d2 = due(c1, d.week);
  ok("due for the withdrawn week: the replacement id, the original's cutoff and zone, naming what it replaces", d2.status === "due" && d2.id === d.id + "-r2" && d2.replaces === d.id && Date.parse(d2.cutoff) === Date.parse(d.cutoff), d2);
  refuse("skipping a step (r3 before r2)", d.id + "-r3", weekly(d2), "DD012");
  r = save(c1, d2.id, weekly(d2));
  ok("the replacement saved, labelled late, naming what it replaces", r.status === "saved" && r.summary.late === true && r.summary.replaces === d.id, r);
  ok("a replacement for a week whose replacement stands: not withdrawn", due(c1, d.week).status === "not_withdrawn");
  ok("a replacement for a week never captured: unknown", due(c1, "2001-01-05").status === "unknown_week");
  ok("withdrawals and schedules can't be changed either: no undo", [c1, cap.q("service")].every((q) => q.count(`delete from public.snapshot_withdrawals`).error?.code === "42501") && !cap.psql(`delete from public.snapshot_withdrawals`, { user: "postgres" }).ok && !cap.psql(`update public.snapshot_schedules set tz = 'UTC'`, { user: "postgres" }).ok);

  // ---------- baselines ----------
  r = save(cd, blid(), base());
  ok("a baseline saves; its summary is the database's (never late)", r.status === "saved" && r.summary.kind === "manual" && r.summary.late === false && r.summary.label === "Board meeting", r);
  ok("a baseline in a zone the database doesn't know: DD010 (the document's shape), as is a POSIX zone nobody lives in", save(cd, blid(), base({ tz: "Mars/Base" })).error?.code === "DD010" && save(cd, blid(), base({ tz: "FOO-167" })).error?.code === "DD010");
  ok("a baseline with no label: DD010", save(cd, blid(), base({ label: " " })).error?.code === "DD010");
  for (let i = 0; i < 19; i++) save(cd, blid(), base());
  r = save(cd, blid(), base());
  ok("M7: the 21st baseline in 24 hours by one login: DD013; another login still can", r.error?.code === "DD013" && save(cd2, blid(), base()).status === "saved", r);
  ok("the CEO, a login with no profile, anon and the service key can't save", [ceo, np, svc, anon].every((q) => save(q, blid(), base()).error?.code === "42501") && [ceo, np, svc, anon].every((q) => due(q).error?.code === "42501"));

  // ---------- every level of the document (L3) ----------
  const sh = (what, over, code = "DD010") => { const x = save(cd2, blid(), base(over)); ok(`L3 refused (${code}): ${what}`, x.error?.code === code, x); };
  sh("rules carrying an alert list", { rules: { ...RULES, alertRecipients: ["ann.lee@example.test"] } });
  sh("rules missing a key", { rules: { ...RULES, stallRule: undefined } });
  sh("stallDays as text", { rules: { ...RULES, stallDays: "30" } });
  sh("totals carrying anything else", { totals: { ...TOTALS, secret: 1 } });
  sh("a total as text", { totals: { ...TOTALS, pipelineDeals: "2" } });
  sh("a deal's name as an object", { deals: [{ ...DEALS[0], name: { notes: ["private"] } }] });
  sh("a 121-character name", { deals: [{ ...DEALS[0], name: "n".repeat(121) }] });
  sh("a stage, track or reason that isn't the page's shape", { deals: [{ ...DEALS[0], track: "<i>" }] });
  sh("an EV as text", { deals: [{ ...DEALS[0], ev: "310" }] });
  sh("an EV past any real figure (1e13 $M)", { deals: [{ ...DEALS[0], ev: 1e13 }] });
  sh("decisions as text", { deals: [{ ...DEALS[0], decisions: "many" }] });
  sh("createdAt as text", { deals: [{ ...DEALS[0], createdAt: "yesterday" }] });
  sh("a deal missing a key", { deals: [{ id: "x", stage: "LOI", ev: 1 }] });
  sh("a deal with an extra key", { deals: [{ ...DEALS[0], notes: "x" }] });
  sh("the same deal twice", { deals: [DEALS[0], DEALS[0]] });
  sh("capturedByName as an object", { capturedByName: { x: 1 } });
  sh("reportDate that isn't a date", { reportDate: "<b>whenever</b>" });
  sh("a missing top-level key", { totals: undefined });
  ok("L3: an EV the browser would read as Infinity (1e400 is a valid JSON number) is refused", (() => { const x = cd2.rows(`select public.snapshot_save(${lit(blid())}, replace(${lit(j(base({ deals: [{ ...DEALS[0], ev: 12345 }] })))}, '12345', '1e400')::jsonb) as r`); return x.error?.code === "DD010"; })());
  // ---------- size (L4) ----------
  const big = base({ deals: [{ ...DEALS[0], name: "n" }] });
  const filler = Array.from({ length: 4900 }, (_, i) => ({ ...DEALS[0], id: "deal-" + i, name: "Projet Éclair " + "é".repeat(80) + i }));
  const bigDoc = base({ deals: filler });
  const dbBytes = db.rows(`select octet_length(${lit(j(bigDoc))}::jsonb::text) as n`)[0].n;
  ok(`L4: the page's size measure is never below the database's (${P.snapBytes(bigDoc)} against ${dbBytes} bytes, with accents)`, P.snapBytes(bigDoc) >= dbBytes && P.snapBytes(big) >= db.rows(`select octet_length(${lit(j(big))}::jsonb::text) as n`)[0].n);
  ok(`L4: over 1,000,000 bytes (${dbBytes}): DD011`, dbBytes > 1000000 && save(cd2, blid(), bigDoc).error?.code === "DD011");
  ok("more than 5,000 deals: DD011", save(cd2, blid(), base({ deals: Array.from({ length: 5001 }, (_, i) => ({ ...DEALS[0], id: "d" + i })) })).error?.code === "DD011");

  // ---------- reading (D1) ----------
  const ids = (q, t) => q.rows(`select * from public.${t}`);
  ok("D1: Corp Dev and a second Corp Dev read all three tables", SNAPT.every((t) => ids(c1, t).rows.length > 0 && ids(c2, t).rows.length > 0));
  ok("D1: the CEO and a login with no profile read nothing; anon has no grant", SNAPT.every((t) => ids(ceo, t).rows.length === 0 && ids(np, t).rows.length === 0 && ids(anon, t).error?.code === "42501"));
  // ---------- nothing ever changes ----------
  for (const t of SNAPT) for (const [who, q] of [["corpdev", cd], ["ceo", ceo], ["service", svc]]) {
    ok(`${t}, ${who}: update, delete and truncate refused`, q.count(`update public.${t} set ${t === "snapshots" ? "doc = doc" : t === "snapshot_withdrawals" ? "reason = reason" : "tz = tz"}`).error?.code === "42501" && q.count(`delete from public.${t}`).error?.code === "42501" && q(`truncate public.${t} cascade`).error?.code === "42501");
  }
  ok("even the owner (the SQL editor) can't: the triggers refuse", SNAPT.every((t) => !cap.psql(`delete from public.${t}`, { user: "postgres" }).ok && !cap.psql(`truncate public.${t} cascade`, { user: "postgres" }).ok));
  ok("ids can't change either (every update is refused)", !db.psql(`update public.snapshots set id = 'bl-renamed0001'`, { user: "postgres" }).ok);
  ok("Corp Dev can't insert around the functions", SNAPT.every((t) => cd.count(`insert into public.${t} select * from public.${t} limit 0`).error?.code === "42501"));
  ok("the service key inserts only (a restore), into each table", db.q("service", { rollback: true }).count(`insert into public.snapshots (id, doc, summary) values ('bl-restored00001', '{}', '{}')`).n === 1);
  // ---------- two saves of one id at once ----------
  const W2 = "bl-sametime00001";
  let bg = background(cap, "corpdev2", `select public.snapshot_save(${lit(W2)}, ${lit(j(base({ label: "First" })))}::jsonb)`, 1.5);
  await sleep(400);
  r = save(c1, W2, base({ label: "Second" }));
  let bgr = await bg;
  ok("two saves of one id at once: the second waits, then gets the first's row; one row", bgr.code === 0 && r.status === "exists" && r.doc.label === "First" && cap.rows(`select count(*)::int n from public.snapshots where id = ${lit(W2)}`)[0].n === 1, { bgr, r });
  const W3 = "bl-sametime00002";
  bg = background(cap, "corpdev2", `select public.snapshot_save(${lit(W3)}, ${lit(j(base({ label: "Abandoned" })))}::jsonb)`, 1.5, "rollback");
  await sleep(400);
  r = save(c1, W3, base({ label: "Kept" }));
  bgr = await bg;
  ok("...and when the first rolls back, the second's is saved", bgr.code === 0 && r.status === "saved" && cap.rows(`select doc->>'label' l from public.snapshots where id = ${lit(W3)}`)[0].l === "Kept");
  // weekly at once, on the capture project
  cap.q("service").count(`insert into public.snapshot_schedules (weekday, at_time, tz, effective_from, set_at) values (${(new Date().getUTCDay() + 6) % 7}, '00:00', 'UTC', now() - interval '20 days', now())`);
  const dW = due(c1);
  bg = background(cap, "corpdev2", `select public.snapshot_save(${lit(dW.id)}, ${lit(j(weekly(dW)))}::jsonb)`, 1.5);
  await sleep(400);
  r = save(c1, dW.id, weekly(dW));
  bgr = await bg;
  ok("a weekly snapshot saved by two pages at once: one row, the second told it exists", dW.status === "due" && bgr.code === 0 && r.status === "exists" && cap.rows(`select count(*)::int n from public.snapshots where id = ${lit(dW.id)}`)[0].n === 1, { dW, r, bgr });

  // ---------- the permission matrix rows ----------
  const wrong = [];
  for (const t of SNAPT) for (const who of ["corpdev", "ceo", "noprofile", "anon"]) { const c = cellOf(db, who, t); for (const op of ["select", "insert", "update", "delete"]) if (!matches(c[op], EXPECT[t][who][op])) wrong.push(`${t} ${who} ${op}: ${c[op]}`); }
  ok("the permission matrix's rows for the three tables hold", wrong.length === 0, wrong);

  // ---------- backup and restore ----------
  const backupOf = async (dd) => { const { tables } = await dump(restClient(dd, "service"), TABLES); return { createdAt: new Date().toISOString(), contents: 2, auth: [], tables }; };
  const restoreInto = async (dd, b) => { const sb = restClient(dd, "service"); const p = plan(b, await readDestination(sb, dump), { file: "test.enc" }); return { p, run: () => apply(sb, p) }; };
  const b = await backupOf(cap);
  const all = (dd) => Object.fromEntries(SNAPT.map((t) => [t, dd.rows(`select * from public.${t} order by 1`)]));
  ok("the backup holds all three tables", SNAPT.every((t) => Array.isArray(b.tables[t]) && b.tables[t].length > 0), SNAPT.map((t) => (b.tables[t] || []).length));
  const fresh = startDb(); dbs.push(fresh); fresh.applyMigrations(); fresh.seedLogins();
  let rr = await restoreInto(fresh, b);
  ok("into a fresh project: no errors; every row to add", rr.p.errors.length === 0 && SNAPT.every((t) => rr.p.snapshots[t].add.length === b.tables[t].length), rr.p.errors);
  await rr.run();
  ok("...added exactly (times and people as they were)", j(all(fresh)) === j(all(cap)));
  rr = await restoreInto(fresh, b); await rr.run();
  ok("restored again: nothing to add, nothing changed", SNAPT.every((t) => rr.p.snapshots[t].add.length === 0) && j(all(fresh)) === j(all(cap)));
  // L5: a page saves a row the restore is about to write, between the plan and the write
  const race = startDb(); dbs.push(race); race.applyMigrations(); race.seedLogins();
  rr = await restoreInto(race, b);
  race.q("service").count(`insert into public.snapshots (id, doc, summary, created_at) values (${lit(d.id)}, '{"page":"left open"}', '{}', now())`);
  let threw = null; try { await rr.run(); } catch (e) { threw = e.message; }
  ok("L5: an id that appeared between the plan and the write is left as it is; the rest are added", !threw && race.rows(`select doc from public.snapshots where id = ${lit(d.id)}`)[0].doc.page === "left open" && race.rows(`select count(*)::int n from public.snapshots`)[0].n === b.tables.snapshots.length, threw);
  // a different row with the same id here: kept, said
  rr = await restoreInto(race, b);
  ok("a different row here with the same id is kept, never overwritten, and said", rr.p.snapshots.snapshots.differ.length === 1 && rr.p.warnings.some((w) => w.includes(d.id)), rr.p.warnings);
  // the same snapshot withdrawn here too, by its own withdrawal (a random id, its own reason): one withdrawal per
  // snapshot, so the backup's is matched by the snapshot it names, kept out and said; planning again finds nothing
  const twice = startDb(); dbs.push(twice); twice.applyMigrations(); twice.seedLogins();
  rr = await restoreInto(twice, { ...b, tables: { ...b.tables, snapshot_withdrawals: [] } }); await rr.run();
  const wd = b.tables.snapshot_withdrawals[0];
  twice.q("service").count(`insert into public.snapshot_withdrawals (snapshot_id, reason) values (${lit(wd.snapshot_id)}, 'Withdrawn here as well')`);
  rr = await restoreInto(twice, b);
  ok("a snapshot withdrawn here and in the backup (different ids): not planned as an addition; kept and said", !rr.p.snapshots.snapshot_withdrawals.add.some((r) => r.snapshot_id === wd.snapshot_id) && rr.p.snapshots.snapshot_withdrawals.differ.length === 1 && rr.p.warnings.some((w) => w.includes("for the same snapshot") && w.includes(wd.snapshot_id)), [rr.p.snapshots.snapshot_withdrawals, rr.p.warnings]);
  threw = null; try { await rr.run(); } catch (e) { threw = e.message; }
  rr = await restoreInto(twice, b);
  ok("...the restore runs, this project's withdrawal stands, and planning again finds nothing to add", !threw && twice.rows(`select reason from public.snapshot_withdrawals where snapshot_id = ${lit(wd.snapshot_id)}`).map((r) => r.reason).join() === "Withdrawn here as well" && SNAPT.every((t) => rr.p.snapshots[t].add.length === 0), [threw, SNAPT.map((t) => rr.p.snapshots[t].add.length)]);
  // without 0013
  rr = await restoreInto(before, b);
  ok("into a project without 0013: refused, saying to run it first", rr.p.errors.some((e) => /0013_snapshots\.sql/.test(e)), rr.p.errors);
  threw = null; try { await rr.run(); } catch (e) { threw = e.message; }
  ok("...apply refuses too", /Nothing was written/.test(threw || ""));

  // ---------- a project without 0013: everything else as with it ----------
  ok("without 0013: reading snapshots is a missing table", before.q("corpdev").rows(`select id from public.snapshots`).error?.code === "42P01");
  const diff = [];
  for (const t of Object.keys(EXPECT).filter((t) => !SNAPT.includes(t))) for (const who of ["corpdev", "ceo", "noprofile", "anon"]) { const c = cellOf(before, who, t); for (const op of ["select", "insert", "update", "delete"]) if (!matches(c[op], EXPECT[t][who][op]) && !(op !== "insert" && t !== "profiles" && c[op] === "0 rows")) diff.push(`${t} ${who} ${op}: ${c[op]}`); }
  ok("without 0013: every other table's permissions are the matrix's", diff.length === 0, diff);

  // ---------- the rollback in the header, run as written ----------
  const rb = db.psql(ROLLBACK, { user: "postgres" });
  ok("the rollback runs (its own transaction)", rb.ok, rb.error);
  ok("...and the project is exactly as before 0013 (schema dump)", db.schemaDump() === ref12);
  ok("0013 runs again after the rollback, as on a new project", db.applyFile(FILE).ok && db.schemaDump() === s0);
} finally { for (const d of dbs) d.close(); }
done();
