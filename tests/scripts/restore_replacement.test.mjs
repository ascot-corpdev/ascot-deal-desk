// Restoring a backup into a replacement Supabase project whose logins have the same usernames but different user ids
// (as `npm run logins -- seed` makes them), and restoring in place. Runs the real `npm run backup` and
// `npm run restore` (and, for the many interrupted-restore cases, the same library calls) against stand-ins for two
// Supabase projects on this machine (tests/scripts/fake-supabase.mjs; no live call). Every name, company, address
// and id is made up (tests/scripts/synthetic-project.mjs). The first group of checks failed on the scripts before
// this change (profiles failing on the foreign key, project A's ids left in project B, a role change undone).
import { spawn } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { createClient } from "@supabase/supabase-js";
import { fakeProject } from "./fake-supabase.mjs";
import { A, B, projectA, projectBLogins } from "./synthetic-project.mjs";
import { decrypt, dump } from "../../scripts/backup-lib.mjs";
import { plan, apply, recheck, draftMap, checkMap, readDestination, preview, GONE, LOG_ID, RestoreStopped } from "../../scripts/restore-lib.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("FAIL " + n + "  " + JSON.stringify(x ?? null).slice(0, 1500)); } };
const PASS = "a long synthetic passphrase";
const out = mkdtempSync(join(tmpdir(), "dd-restore-"));

const cli = (script, url, args, input = [], env = {}) => new Promise((res) => {
  const p = spawn(process.execPath, [join(ROOT, "scripts", script), ...args], { env: { PATH: process.env.PATH, HOME: process.env.HOME, SUPABASE_URL: url, SUPABASE_SECRET_KEY: "sb_secret_test", ...env } });
  let so = "", se = ""; p.stdout.on("data", (c) => (so += c)); p.stderr.on("data", (c) => (se += c));
  const lines = input.slice(); const feed = setInterval(() => { if (lines.length) p.stdin.write(lines.shift() + "\n"); }, 300);
  p.on("close", (code) => { clearInterval(feed); res({ code, so, se }); });
});
const authUser = (id, username, meta = {}) => ({ id, email: username + "@deal-desk.local", app_metadata: { provider: "email", ...meta } });
const allStrings = (x, acc = []) => { if (typeof x === "string") acc.push(x); else if (x && typeof x === "object") for (const v of Object.values(x)) allStrings(v, acc); return acc; };
const tracker = (db) => ({ deals: db.deals, bankers: db.bankers, notes: db.notes, settings: db.settings.filter((s) => s.id !== LOG_ID) });
const docs = (db) => JSON.stringify(Object.fromEntries(Object.entries(tracker(db)).map(([t, rows]) => [t, rows.map((r) => [r.id, r.doc, r.created_at]).sort()])));
const bLogins = projectBLogins();
const firstLine = (so) => so.split("\n").map((l) => l.replace(/\u001b\[[0-9;]*[A-Za-z]/g, "").trim()).find((l) => l && !/passphrase/i.test(l)) || "";
const projectB = (extra = {}) => fakeProject({ users: bLogins.map((p) => authUser(p.id, p.username)), tables: { profiles: bLogins, deals: [], bankers: [], notes: [], history: [], settings: [], ...extra } });
const sbFor = (url) => createClient(url, "sb_secret_test", { auth: { persistSession: false, autoRefreshToken: false } });
// Deal content that must never appear in a preview: codenames, targets, people's names, addresses, note text.
const CONTENT = ["Harbor", "Lumen", "Summit", "Calloway", "Tarrow", "Northwind", "A. Chen", "Ann Lee", "J. Lee", "Sam Ortiz", "example.test", "reserve position", "Okafor"];

// ---- project A (with a login whose access the Cloudflare sign-on removed), backed up with npm run backup
const a = projectA();
const src = fakeProject({ users: [authUser(A.ceo, "ceo"), authUser(A.cd1, "corpdev1", { dealdesk_signon: "cloudflare", dealdesk_email: "a.chen@example.test" }), authUser(A.cd2, "corpdev2"),
  authUser(A.gone, "jlee", { dealdesk_removed: true, dealdesk_profile: { username: "jlee", display_name: "J. Lee", role: "corpdev" } })], tables: a });
const srcUrl = await src.start();
let r = await cli("backup.mjs", srcUrl, ["--out", out], [PASS, PASS]);
const file = join(out, readdirSync(out).find((f) => f.endsWith(".enc")));
ok("backup of project A", r.code === 0, r.se);
const saved = decrypt(readFileSync(file, "utf8"), PASS);
ok("backup: records removed logins by id and saved username, never an address", saved.contents === 2 && saved.auth.length === 4 && saved.auth.find((u) => u.id === A.gone).saved.username === "jlee"
  && saved.auth.find((u) => u.id === A.cd1).cloudflare === true && !JSON.stringify(saved.auth).includes("@"), saved.auth);

// ---- replacement project B: preview first (the default). It writes nothing and shows no deal content.
const dst = projectB(); const dstUrl = await dst.start();
r = await cli("restore.mjs", dstUrl, [file], [PASS]);
ok("preview is the default and writes nothing", r.code === 0 && dst.writeLog().length === 0 && /Nothing was written \(this was a preview\)/.test(r.so), [r.so, r.se]);
ok("preview: one plain sentence at the top says it's a replacement project", firstLine(r.so).startsWith("This looks like a recovery into a replacement project: none of the backup's 3 logins are here with the same id"), r.so.slice(0, 200));
ok("preview: source file, date, format and hosts only", r.so.includes(`Backup file    ${file.split("/").pop()}`) && /taken\s+\d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC/.test(r.so) && r.so.includes("file v1, contents v2") && r.so.includes(`from         ${new URL(srcUrl).host}`) && r.so.includes(`Restoring to   ${new URL(dstUrl).host}`) && !r.so.includes("http://") && !r.so.includes("sb_secret") && !r.so.includes(PASS), r.so);
ok("preview: per-table counts (in file, here, to add, to change, unchanged, only here)", /deals\s+3\s+0\s+3\s+0\s+0\s+0/.test(r.so) && /notes\s+5\s+0\s+5\s+0\s+0\s+0/.test(r.so) && /settings\s+4\s+0\s+4/.test(r.so) && /profiles\s+3\s+3/.test(r.so) && /history\s+4\s+0/.test(r.so), r.so);
ok("preview: users matched by username are proposals to confirm; the removed login is named by id and old username", /corpdev1\s+corpdev\s+-> bbbbbbbb\.\.\.0002 corpdev1 \(corpdev\); name differs here \(proposed/.test(r.so) && /aaaaaaaa\.\.\.0009 \(was jlee\): /.test(r.so), r.so);
ok("preview: says the mapping is needed, and how to make one", /Before it can restore:\n  - The logins here have different user ids/.test(r.so) && r.so.includes("--draft-map"), r.so);
ok("preview: deal leads that stop matching a login's name are counted", r.so.includes("Deal leads: 2 deals' leads name a login by a name no login here has"), r.so);
ok("preview: a project without migration 0010 is told, in one line naming the file, that history and original stamps won't be restored until it's run", r.so.includes("History and original stamps: not restored until you run supabase/migrations/0010_restore_provenance.sql"), r.so);
ok("preview: no deal content (codenames, companies, names, addresses, note text)", !CONTENT.some((w) => r.so.includes(w)), CONTENT.filter((w) => r.so.includes(w)));

// --apply without a mapping: stops before the first write
r = await cli("restore.mjs", dstUrl, [file, "--apply", "--yes"], [PASS]);
ok("apply without a mapping: refused, nothing written", r.code === 1 && /Nothing was written/.test(r.se) && dst.writeLog().length === 0, [r.se, dst.writeLog()]);

// --draft-map: a proposal; applying it unconfirmed is refused
const mapFile = join(out, "map.json");
r = await cli("restore.mjs", dstUrl, [file, "--draft-map", mapFile], [PASS]);
const draft = JSON.parse(readFileSync(mapFile, "utf8"));
ok("draft mapping: written, marked a proposal, by username; the removed login proposed as gone", r.code === 0 && draft.status === "proposal" && draft.destination === new URL(dstUrl).host
  && draft.users.find((u) => u.old === A.cd1).new === B.cd1 && draft.users.find((u) => u.old === A.ceo).new === B.ceo && draft.users.find((u) => u.old === A.gone).new === GONE && draft.users.length === 4, draft);
r = await cli("restore.mjs", dstUrl, [file, "--map", mapFile, "--apply", "--yes"], [PASS]);
ok("an unconfirmed (proposed) mapping is refused, nothing written", r.code === 1 && r.so.includes('still a proposal') && dst.writeLog().length === 0, r.so);
r = await cli("restore.mjs", dstUrl, [file, "--draft-map", join(ROOT, "map.json")], [PASS]);
ok("draft mapping inside the repository folder refused", r.code === 1 && /can't go inside the repository folder/.test(r.se) && !existsSync(join(ROOT, "map.json")), r.se);

// Confirm it and restore, then check relationships, attribution, permissions and counts.
writeFileSync(mapFile, JSON.stringify({ ...draft, status: "confirmed" }));
r = await cli("restore.mjs", dstUrl, [file, "--map", mapFile, "--apply", "--operator", "Drill operator"], [PASS, "restore"]);
ok("replacement restore: finishes and checks itself", r.code === 0 && r.so.includes("Check: read back, every restored record matches the backup."), [r.so.slice(-800), r.se]);
const D = (t, id) => dst.db[t].find((x) => x.id === id);
ok("counts: every deal, banker, note and setting is there", dst.db.deals.length === 3 && dst.db.bankers.length === 1 && dst.db.notes.length === 5 && tracker(dst.db).settings.length === 4);
ok("relationships: deal teams point at project B's logins", JSON.stringify(D("deals", "d1").doc.teamIds) === JSON.stringify([B.cd1, B.cd2]) && JSON.stringify(D("deals", "d2").doc.teamIds) === JSON.stringify([B.cd2]), [D("deals", "d1").doc.teamIds, D("deals", "d2").doc.teamIds]);
ok("relationships: bankers on deals, notes on deals and bankers, answers to questions unchanged", JSON.stringify(D("deals", "d1").doc.bankerIds) === '["b1"]' && D("notes", "n1").doc.dealId === "d1" && D("notes", "n4").doc.bankerId === "b1" && D("notes", "n3").doc.replyTo === "n2");
ok("relationships: watchlist followers point at project B's logins (a removed login stops following)", JSON.stringify(D("settings", "watchlist").doc.items[0].fol) === JSON.stringify([B.cd1, B.cd2]) && JSON.stringify(D("settings", "watchlist").doc.removed[0].fol) === JSON.stringify([B.cd2]));
ok("attribution: authors, creators and last savers are the same people in project B", D("notes", "n2").doc.authorId === B.ceo && D("notes", "n1").doc.authorId === B.cd1 && D("deals", "d1").doc.createdBy === B.cd1 && D("deals", "d1").doc.updatedBy === B.cd2 && D("settings", "links").doc.updatedBy === B.cd2);
ok("attribution: stored names and times are kept as they were", D("deals", "d1").doc.updatedByName === "Ann Lee" && D("deals", "d1").doc.updatedAt === a.deals[0].doc.updatedAt && D("notes", "n2").doc.authorName === "CEO" && D("deals", "d1").created_at === a.deals[0].created_at);
ok("attribution: a removed login points at nobody and keeps its name", D("bankers", "b1").doc.updatedBy === "" && D("bankers", "b1").doc.updatedByName === "J. Lee" && D("notes", "n4").doc.authorId === "" && D("notes", "n4").doc.authorName === "J. Lee" && D("deals", "d2").doc.createdBy === "", [D("bankers", "b1").doc, D("notes", "n4").doc]);
ok("no project A user id is left anywhere in project B", !allStrings(tracker(dst.db)).some((s) => Object.values(A).includes(s)));
ok("permissions: project B's logins and roles untouched; the restore never writes to Auth or profiles", JSON.stringify(dst.db.profiles) === JSON.stringify(bLogins) && !dst.state.log.some((l) => l.path.startsWith("/auth/") && l.method !== "GET") && !dst.writeLog().some((l) => l.table === "profiles"));
ok("permissions: the CEO's question belongs to the CEO login (role ceo), Corp Dev's records to Corp Dev logins", dst.db.profiles.find((p) => p.id === D("notes", "n2").doc.authorId).role === "ceo" && D("deals", "d1").doc.teamIds.every((id) => dst.db.profiles.find((p) => p.id === id).role === "corpdev"));
ok("audit: history isn't copied from the file; the database logged the restore's own writes with no person", dst.db.history.length === 4 && dst.db.history.every((h) => h.changed_by === null && h.op === "insert"), dst.db.history);
const logRow = D("settings", LOG_ID);
ok("audit: settings row restore_log records who restored which backup, when, how, and that it finished", logRow && logRow.doc.entries.length === 1 && logRow.doc.entries[0].status === "finished" && logRow.doc.entries[0].operator === "Drill operator"
  && logRow.doc.entries[0].mode === "replacement" && logRow.doc.entries[0].backupTakenAt === saved.createdAt && logRow.doc.entries[0].file === file.split("/").pop() && logRow.doc.entries[0].written.notes === 5, logRow?.doc);
ok("write order: the log entry, then bankers, deals, notes, settings, then the log entry finished", JSON.stringify(dst.writeLog().map((l) => l.table)) === JSON.stringify(["settings", "bankers", "deals", "notes", "settings", "settings"]), dst.writeLog().map((l) => l.table));
const before = docs(dst.db), n0 = dst.writeLog().length;
r = await cli("restore.mjs", dstUrl, [file, "--map", mapFile, "--apply", "--yes"], [PASS]);
ok("running it again changes nothing (only the log)", r.code === 0 && docs(dst.db) === before && dst.writeLog().slice(n0).every((l) => l.table === "settings") && r.so.includes("nothing needed writing") && /deals\s+3\s+3\s+0\s+0\s+3\s+0/.test(r.so), r.so);
await dst.close();

// ---- mappings that must stop the restore before the first write
const destB = { profiles: bLogins, tables: { profiles: bLogins, deals: [], bankers: [], notes: [], settings: [], history: [] } };
const good = { ...draftMap(saved, destB, { destHost: "b.test" }), status: "confirmed" };
const withUsers = (f) => ({ ...good, users: f(good.users.map((u) => ({ ...u }))) });
const errs = (m) => checkMap(m, saved, destB, { destHost: "b.test" }).errors;
ok("a confirmed, complete mapping passes", errs(good).length === 0, errs(good));
ok("missing: a user id in the backup left out of the mapping", errs(withUsers((us) => us.filter((u) => u.old !== A.cd2))).some((e) => e.includes("corpdev2") && e.includes("not in the mapping")));
ok("missing: a login with no match here (new left empty)", errs(withUsers((us) => { us.find((u) => u.old === A.cd2).new = null; return us; })).some((e) => /say who this is here/.test(e)));
ok("missing: a new id that isn't a login here", errs(withUsers((us) => { us.find((u) => u.old === A.cd2).new = "cccccccc-0000-4000-8000-000000000003"; return us; })).some((e) => /isn't a login in this project/.test(e)));
ok("ambiguous: the same old id twice", errs(withUsers((us) => [...us, { ...us[0] }])).some((e) => /mapped twice/.test(e)));
const twoToOne = (merge) => withUsers((us) => { const u = us.find((x) => x.old === A.cd2); u.new = B.cd1; if (merge) { u.merge = true; us.find((x) => x.old === A.cd1).merge = true; } return us; });
ok("ambiguous: two people mapped to one login refused unless both say merge", errs(twoToOne(false)).some((e) => /set "merge": true/.test(e)) && errs(twoToOne(true)).length === 0, [errs(twoToOne(false)), errs(twoToOne(true))]);
const toCeo = (accept) => withUsers((us) => { const u = us.find((x) => x.old === A.cd1); u.new = B.ceo; u.acceptRoleChange = accept; return us; });
ok("role change: Corp Dev mapped to the CEO login refused unless accepted for that user", errs(toCeo(false)).some((e) => /roles differ \(corpdev1 was corpdev; ceo here is ceo\)/.test(e)) && !errs(toCeo(true)).some((e) => /roles differ/.test(e)), errs(toCeo(false)));
ok("a removed login whose saved role matches may be mapped to a login here", !errs(withUsers((us) => { us.find((u) => u.old === A.gone).new = B.cd2; return us; })).some((e) => /A.gone|role/.test(e)));
ok("a mapping made for another project refused", checkMap(good, saved, destB, { destHost: "other.test" }).errors.some((e) => /made for b\.test, not other\.test/.test(e)));
ok("not a mapping file at all", checkMap({ users: [] }, saved, destB).errors[0].startsWith("The mapping file isn't one"));
const pBad = plan(saved, destB, { map: withUsers((us) => us.filter((u) => u.old !== A.gone)), destHost: "b.test" });
let stopped = null; try { await apply({ from() { throw new Error("must not be called"); } }, pBad); } catch (e) { stopped = e; }
ok("apply() refuses a plan with mapping errors before touching the database", stopped instanceof RestoreStopped && /^Nothing was written/.test(stopped.message), stopped?.message);

// A user id stored in a field the restore doesn't know about stops it (so a later feature can't leak old ids)
const odd = JSON.parse(JSON.stringify(saved)); odd.tables.deals[0].doc.reviewerId = A.cd1;
const pOdd = plan(odd, destB, { map: good, destHost: "b.test" });
ok("an unknown field holding a mapped user id stops the restore and names the field", pOdd.errors.some((e) => /stored where the restore doesn't know/.test(e) && e.includes("deals d1 doc.reviewerId")) && /deals d1 reviewerId/.test(preview(pOdd)), pOdd.errors);

// ---- wrong passphrase, damaged and cut-short files: a plain message, and no request reaches the project
const quiet = projectB(); const quietUrl = await quiet.start();
const text = readFileSync(file, "utf8"), f = JSON.parse(text);
const variants = {
  "wrong passphrase": [file, "Wrong passphrase, or the file has been changed."],
  "a changed byte": [join(out, "changed.enc"), "Wrong passphrase, or the file has been changed.", JSON.stringify({ ...f, data: (f.data[0] === "A" ? "B" : "A") + f.data.slice(1) })],
  "cut short": [join(out, "short.enc"), "damaged or incomplete", text.slice(0, Math.floor(text.length / 2))],
  "envelope without its fields": [join(out, "bare.enc"), "damaged or incomplete", JSON.stringify({ format: "ascot-deal-desk-backup", v: 1 })],
  "empty": [join(out, "empty.enc"), "This file is empty", ""],
};
for (const [k, [path, msg, body]] of Object.entries(variants)) {
  if (body !== undefined) writeFileSync(path, body);
  r = await cli("restore.mjs", quietUrl, [path, "--apply", "--yes"], [k === "wrong passphrase" ? "not the passphrase" : PASS]);
  ok(`${k}: plain message, nothing written, project not even read`, r.code === 1 && r.se.includes(msg) && r.se.includes("Nothing was written") && quiet.state.log.length === 0 && !/\n\s+at |Error:/.test(r.se), [r.se, quiet.state.log.length]);
}
await quiet.close();

// ---- interrupted restores: fail at every write in turn, then run again. Uses the library on a larger tracker.
const big = JSON.parse(JSON.stringify(saved));
for (let i = 0; i < 1200; i++) big.tables.notes.push({ id: "nx" + String(i).padStart(4, "0"), created_at: "2026-11-21T00:00:00.000Z", updated_at: "2026-11-21T00:00:00.000Z", updated_by: A.cd1, doc: { kind: "Note", dealId: "d" + (1 + (i % 3)), text: "Call note " + i, createdAt: 1795000000000, authorId: A.cd1, authorName: "A. Chen" } });
const bigMap = { ...draftMap(big, destB), status: "confirmed" };
const keep = { id: "dz", created_at: "2026-12-11T00:00:00.000Z", updated_at: "2026-12-11T00:00:00.000Z", updated_by: B.cd1, doc: { codename: "Project Cedar", teamIds: [B.cd1] } };
async function restoreInto(proj, opts = {}) { const sb = sbFor(proj.url); const p = plan(big, await readDestination(sb, dump), { map: bigMap, destHost: "b.test", file: "big.enc" }); return apply(sb, p, { operator: "t", ...opts }); }
const clean = projectB({ deals: [keep] }); clean.url = await clean.start(); await restoreInto(clean);
const writesPerRun = clean.state.writes, cleanDocs = docs(clean.db);
ok("a clean restore of the larger tracker: 1 + 1 + 1 + 3 + 1 + 1 writes", writesPerRun === 8, writesPerRun);
await clean.close();
for (let k = 1; k <= writesPerRun; k++) for (const how of k === 4 ? ["failWrite", "dropWrite"] : ["failWrite"]) {
  const proj = projectB({ deals: [keep] }); proj.url = await proj.start(); proj.state[how] = k;
  let e = null; try { await restoreInto(proj); } catch (x) { e = x; }
  const db = proj.db, dealIds = new Set(db.deals.map((d) => d.id)), bankerIds = new Set(db.bankers.map((b) => b.id));
  const where = e && e.message;
  ok(`stopped at write ${k} (${how}): says where it stopped and what was already written`, e instanceof RestoreStopped && /^Stopped while /.test(where) && /run the same command again/.test(where) && (k === 1 ? /Nothing had been written yet/.test(where) : true), where);
  ok(`stopped at write ${k}: never worse than none (no note without its deal or banker, no deal without its bankers, nothing deleted, logins untouched)`,
    db.notes.every((n) => (!n.doc.dealId || dealIds.has(n.doc.dealId)) && (!n.doc.bankerId || bankerIds.has(n.doc.bankerId))) && db.deals.every((d) => (d.doc.bankerIds || []).every((b) => bankerIds.has(b))) && db.deals.some((d) => d.id === "dz") && JSON.stringify(db.profiles) === JSON.stringify(bLogins));
  ok(`stopped at write ${k}: the log says the restore started but didn't finish`, k === 1 ? !db.settings.some((s) => s.id === LOG_ID) : db.settings.find((s) => s.id === LOG_ID)?.doc.entries[0].status === "started");
  proj.state[how] = 0;
  await restoreInto(proj);
  ok(`stopped at write ${k}: running it again finishes it, the same as a clean restore`, docs(proj.db) === cleanDocs && proj.db.settings.find((s) => s.id === LOG_ID).doc.entries[0].status === "finished");
  await proj.close();
}
// ... and when removing rows that aren't in the backup (only with removeExtra, only after every write succeeded)
{
  const proj = projectB({ deals: [keep] }); proj.url = await proj.start(); proj.state.failWrite = 8;   // 1 log, 2 bankers, 3 deals, 4-6 notes, 7 settings, 8 the removal
  let e = null; try { await restoreInto(proj, { removeExtra: true }); } catch (x) { e = x; }
  ok("removal stopped: every record was written first, the extra deal still there, and it says so", /Stopped while removing deals/.test(e?.message) && proj.db.notes.length === 1205 && proj.db.deals.some((d) => d.id === "dz"), e?.message);
  proj.state.failWrite = 0; await restoreInto(proj, { removeExtra: true });
  ok("removal: run again, the extra deal is removed and logged in the history as a delete", !proj.db.deals.some((d) => d.id === "dz") && proj.db.history.some((h) => h.op === "delete" && h.record_id === "dz"));
  await proj.close();
}

// ---- in place: same project, same ids
src.db.profiles.find((p) => p.id === A.cd2).role = "ceo";                               // the owner changed a role after the backup
src.db.deals.find((d) => d.id === "d1").doc.stage = "Closed"; src.db.deals.find((d) => d.id === "d1").updated_at = "2026-12-13T09:00:00.000Z";   // saved after the backup
src.db.deals.find((d) => d.id === "d3").doc.stage = "Dead"; src.db.deals.find((d) => d.id === "d3").updated_at = "2026-11-01T00:00:00.000Z";     // differs, older (e.g. a bad import)
src.db.deals.push({ id: "d4", created_at: "2026-12-13T09:00:00.000Z", updated_at: "2026-12-13T09:00:00.000Z", updated_by: A.cd1, doc: { codename: "Project Atlas" } });
src.state.log.length = 0; src.state.writes = 0;
r = await cli("restore.mjs", srcUrl, [file], [PASS]);
ok("in place: the sentence says so, and roles that differ are stated, not changed", firstLine(r.so).startsWith("This looks like an in-place restore: all 3 logins in the backup are in this project with the same ids") && r.so.includes("corpdev2 is corpdev in the backup and ceo here; the restore leaves roles as they are here."), r.so.slice(0, 400));
ok("in place: a record saved after the backup is a conflict; rows only here are listed, not removed", /Conflicts: 1 record was saved here after the backup was taken/.test(r.so) && r.so.includes("deals d1: here 2026-12-13T09:00") && /deals\s+3\s+4\s+0\s+2\s+1\s+1/.test(r.so), r.so);
r = await cli("restore.mjs", srcUrl, [file, "--apply", "--yes"], [PASS]);
ok("in place: conflicts stop --apply until you choose; nothing written", r.code === 1 && /--keep-newer or --overwrite-newer/.test(r.se) && src.state.writes === 0, r.se);
r = await cli("restore.mjs", srcUrl, [file, "--apply", "--yes", "--keep-newer"], [PASS]);
const S = (id) => src.db.deals.find((d) => d.id === id);
ok("in place --keep-newer: the older difference restored, the newer one and the extra deal left, roles untouched", r.code === 0 && S("d3").doc.stage === "Screening" && S("d1").doc.stage === "Closed" && !!S("d4") && src.db.profiles.find((p) => p.id === A.cd2).role === "ceo" && !src.writeLog().some((l) => l.table === "profiles"), [r.so.slice(-600), r.se]);
ok("in place: only what differs is written (unchanged rows aren't stamped as updated now)", src.writeLog().filter((l) => l.table === "deals").reduce((n, l) => n + l.rows, 0) === 1);
r = await cli("restore.mjs", srcUrl, [file, "--apply", "--yes", "--overwrite-newer"], [PASS]);
ok("in place --overwrite-newer: the backup's version wins", r.code === 0 && S("d1").doc.stage === "Diligence" && !!S("d4"), r.se);
await src.close();

// ---- F2 (review): a save here between the preview and the confirmation stops the restore before it writes anything
{ const fresh = () => fakeProject({ users: [authUser(A.ceo, "ceo"), authUser(A.cd1, "corpdev1"), authUser(A.cd2, "corpdev2")], tables: JSON.parse(JSON.stringify(saved.tables)) });
  const opts = { file: "same.enc" };
  // the backup, then three changes here after it: a deal saved (a conflict), a note deleted (to add back), a new deal
  const proj = fresh(); proj.url = await proj.start(); const sb = sbFor(proj.url);
  const d1 = proj.db.deals.find((d) => d.id === "d1"); d1.doc = { ...d1.doc, stage: "Closed" }; d1.updated_at = "2026-12-13T09:00:00.000Z";
  proj.db.notes = proj.db.notes.filter((n) => n.id !== "n1");
  const approved = plan(saved, await readDestination(sb, dump), opts);
  ok("(F2: the approved plan: d1 a conflict, n1 to add)", approved.conflicts.some((c) => c.id === "d1") && approved.rows.notes.add.some((n) => n.id === "n1"), approved.conflicts);
  // nothing changed since the preview: the check passes and the restore runs on the fresh read
  let p2 = await recheck(sb, saved, approved, opts, { keepNewer: true });
  ok("F2: nothing changed since the preview: the check passes, with the plan read again", p2 && p2 !== approved && p2.rows.notes.add.some((n) => n.id === "n1"));
  // someone saves d2 (unchanged in the plan) and adds n1 back with other words after the preview
  const d2 = proj.db.deals.find((d) => d.id === "d2"); d2.doc = { ...d2.doc, nextStep: "Typed after the preview" }; d2.updated_at = "2026-12-13T10:00:00.000Z";
  proj.db.notes.push({ ...saved.tables.notes.find((n) => n.id === "n1"), doc: { ...saved.tables.notes.find((n) => n.id === "n1").doc, text: "Rewritten here" }, updated_at: "2026-12-13T10:00:00.000Z" });
  // and saves d1 again (still a conflict, but a newer version than the one the operator approved overwriting)
  d1.updated_at = "2026-12-13T10:30:00.000Z";
  const w0 = proj.state.writes;
  let e = null; try { await recheck(sb, saved, approved, opts, { overwriteNewer: true }); } catch (x) { e = x; }
  ok("F2: records saved here after the preview: it stops, writes nothing, and names each in plain words", e instanceof RestoreStopped && proj.state.writes === w0
    && /^Nothing was written: 3 records changed here after the preview, so the plan you approved no longer holds: /.test(e.message)
    && /deals d1 \(saved here again since the preview\)/.test(e.message) && /deals d2 \(saved here since the preview, now newer than the backup\)/.test(e.message) && /notes n1 \(added here since the preview\)/.test(e.message)
    && /Run the same command again to see the new preview\./.test(e.message) && !/—/.test(e.message) && !/Typed after|Rewritten/.test(e.message), e?.message);
  // with --remove-extra, a record added here after the preview would be removed: that changes the plan too
  const proj2 = fresh(); proj2.url = await proj2.start(); const sb2 = sbFor(proj2.url);
  const ap2 = plan(saved, await readDestination(sb2, dump), opts);
  proj2.db.deals.push({ id: "dnew", doc: { codename: "Project Larch" }, created_at: "2026-12-13T10:00:00.000Z", updated_at: "2026-12-13T10:00:00.000Z", updated_by: A.cd1 });
  e = null; try { await recheck(sb2, saved, ap2, opts, { removeExtra: true }); } catch (x) { e = x; }
  ok("F2: with --remove-extra, a record added here after the preview stops it (it would be removed unseen)", e instanceof RestoreStopped && /deals dnew \(added here since the preview, not in the backup\)/.test(e.message), e?.message);
  ok("F2: without --remove-extra the same new record changes nothing the restore writes, so it goes ahead", !!(await recheck(sb2, saved, ap2, opts, {})));
  await proj.close(); await proj2.close(); }

// ---- a backup in the first format (pinned fixture) restores into a replacement project too
const v1 = decrypt(readFileSync(join(ROOT, "tests/fixtures/backup-format-v1.json"), "utf8"), "throwaway fixture passphrase");
const p1 = plan(v1, destB, { map: { ...draftMap(v1, destB), status: "confirmed" }, destHost: "b.test", file: "old.enc" });
ok("old format: reads as contents v1, maps the same people, ready to restore", p1.source.contents === 1 && p1.errors.length === 0 && p1.tables.deals[0].doc.teamIds.join() === [B.cd1, B.cd2].join() && /contents v1 \(made before login lists were recorded\)/.test(preview(p1)), p1.errors);
const v1map = { ...draftMap(v1, destB), status: "confirmed" }; v1map.users.find((u) => u.old === A.gone).new = B.cd2;
ok("old format: an id with no login in the backup can't be pointed at someone without saying so", checkMap(v1map, v1, destB).errors.some((e) => /role can't be checked/.test(e)) && (v1map.users.find((u) => u.old === A.gone).acceptRoleChange = true, v1map.users.filter((u) => u.new === B.cd2).forEach((u) => (u.merge = true)), checkMap(v1map, v1, destB).errors.length === 0), checkMap(v1map, v1, destB).errors);
ok("old format: a removed login with no saved name keeps the name stored on the record (here none)", p1.tables.notes.find((n) => n.id === "n4").doc.authorId === "" && p1.tables.bankers[0].doc.updatedByName === "J. Lee");

// ---- a record the backup holds in its trash, restored from the trash here since (review finding F3): never "extra"
{ const U = "00000000-0000-4000-8000-00000000d001", T1 = "2026-01-02T00:00:00Z";
  const prof = [{ id: U, username: "corpdev1", display_name: "Corp Dev 1", role: "corpdev" }];
  const row = (id, doc, archive_id) => ({ id, doc, created_at: "2026-01-01T00:00:00Z", updated_at: T1, updated_by: U, ...(archive_id ? { archive_id } : {}) });
  const backup = { contents: 2, projectHost: "p.example.test", tables: { profiles: prof, deals: [], bankers: [row("bk1", { name: "R. Okafor" }, null)], notes: [], settings: [], history: [],
    archives: [{ id: "E", kind: "deal", record_id: "X", name: "Project Alder", restored_at: null, archived_by: U }, { id: "F", kind: "banker", record_id: "bk2", name: "T. Varga", restored_at: null, archived_by: U }],
    archived_deals: [row("X", { codename: "Project Alder" }, "E")], archived_bankers: [row("bk2", { name: "T. Varga" }, "F")],
    archived_notes: [row("nx", { kind: "Update", text: "t", dealId: "X" }, "E"), row("ny", { kind: "Call", text: "t", bankerId: "bk2" }, "F")], archived_history: [] } };
  // here: both restored from the trash since the backup, live again with their notes; one more deal that really is extra
  const dest = { profiles: prof, provenance: true, tables: { profiles: prof, settings: [], history: [], restore_runs: [], archived_deals: [], archived_bankers: [], archived_notes: [], archived_history: [],
    deals: [row("X", { codename: "Project Alder" }), row("extra1", { codename: "Project Birch" })], bankers: [row("bk1", { name: "R. Okafor" }), row("bk2", { name: "T. Varga" })],
    notes: [row("nx", { kind: "Update", text: "t", dealId: "X" }), row("ny", { kind: "Call", text: "t", bankerId: "bk2" })],
    archives: [{ id: "E", kind: "deal", record_id: "X", restored_at: "2026-02-01T00:00:00Z" }, { id: "F", kind: "banker", record_id: "bk2", restored_at: "2026-02-01T00:00:00Z" }] } };
  const p3 = plan(backup, dest, { destHost: "p.example.test" });
  ok("F3: a deal, banker and notes in the trash in the backup and live here are not \"only here\", so --remove-extra leaves them", p3.errors.length === 0
    && JSON.stringify(p3.rows.deals.onlyHere.map((r) => r.id)) === '["extra1"]' && p3.rows.bankers.onlyHere.length === 0 && p3.rows.notes.onlyHere.length === 0, { d: p3.rows.deals.onlyHere.map((r) => r.id), b: p3.rows.bankers.onlyHere.map((r) => r.id), n: p3.rows.notes.onlyHere.map((r) => r.id) });
  ok("F3: the plan lists them as in the trash in the backup and live here", JSON.stringify(p3.trashedThen) === JSON.stringify([{ table: "bankers", id: "bk2" }, { table: "deals", id: "X" }, { table: "notes", id: "nx" }, { table: "notes", id: "ny" }]), p3.trashedThen);
  const pv = preview(p3);
  ok("F3: the preview says so plainly, and that they are left alone (ids only, no content)", /4 records were in the trash in the backup and are in the tracker here \(restored since\): left as they are, and never removed by --remove-extra: bankers bk2, deals X, notes nx, notes ny\./.test(pv) && !/Alder|Okafor|Varga/.test(pv), pv);
  // apply with removeExtra against a recording stand-in: only extra1 is deleted
  const calls = [];
  const fakeSb = { rpc: (fn) => { calls.push(["rpc", fn]); return Promise.resolve({ error: null }); },
    from: (t) => ({ upsert: (rows) => { calls.push(["upsert", t, rows.map((r) => r.id)]); return Promise.resolve({ error: null }); },
      delete: () => ({ in: (c, ids) => { calls.push(["delete", t, ids]); return Promise.resolve({ error: null }); } }),
      select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }) }) }) }) };
  const res = await apply(fakeSb, p3, { removeExtra: true });
  ok("F3: --remove-extra deletes only the record that is really extra", JSON.stringify(calls.filter((c) => c[0] === "delete")) === JSON.stringify([["delete", "deals", ["extra1"]]]) && JSON.stringify(res.removed) === '{"deals":1}', calls); }

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
