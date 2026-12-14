// Backup and restore scripts: encryption, where files may go, reading and writing tables (against a fake Supabase).
import { encrypt, decrypt, checkOutDir, dump, counts, REPO_ROOT, DEFAULT_DIR, TABLES, RESTORE_TABLES, COVERAGE } from "../../scripts/backup-lib.mjs";
import { fakeProject } from "./fake-supabase.mjs";
import { spawnSync, spawn } from "node:child_process";
import { join } from "node:path";
import { homedir, tmpdir } from "node:os";

let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("FAIL " + n + "  " + JSON.stringify(x)); } };
const throws = (fn) => { try { fn(); return null; } catch (e) { return e.message; } };

// ---- encryption
const data = { project: "https://x.supabase.co", tables: { deals: [{ id: "d1", doc: { codename: "Project Example", ev: 100 } }] } };
const file = encrypt(data, "correct horse battery");
const f = JSON.parse(file);
ok("file format: AES-256-GCM fields, scrypt settings", f.format === "ascot-deal-desk-backup" && f.v === 1 && f.kdf === "scrypt" && f.N === 131072 && f.salt && f.iv && f.tag && f.data);
ok("no readable data in the file", !file.includes("Project Example") && !file.includes("codename"));
ok("round trip", JSON.stringify(decrypt(file, "correct horse battery")) === JSON.stringify(data));
ok("fresh salt and IV each time", JSON.parse(encrypt(data, "correct horse battery")).salt !== f.salt);
ok("wrong passphrase refused", throws(() => decrypt(file, "wrong passphrase!!")) === "Wrong passphrase, or the file has been changed.");
// one bit of the first byte flipped (writing a fixed letter there left the file unchanged whenever that byte already was that letter)
const changed = Buffer.from(f.data, "base64"); changed[0] ^= 1;
const tampered = JSON.stringify({ ...f, data: changed.toString("base64") });
ok("changed file refused", throws(() => decrypt(tampered, "correct horse battery")) === "Wrong passphrase, or the file has been changed.");
ok("not a backup refused", throws(() => decrypt("{\"a\":1}", "x")).startsWith("This isn't a deal desk backup file") && throws(() => decrypt("garbage", "x")).startsWith("This isn't"));

// ---- where backups may go
ok("default folder is in Documents, outside the repo", DEFAULT_DIR === join(homedir(), "Documents", "ascot-deal-desk-backups") && checkOutDir(DEFAULT_DIR) === DEFAULT_DIR);
ok("repo folder refused", (throws(() => checkOutDir(REPO_ROOT)) || "").includes("can't go inside the repository folder"));
ok("folder inside the repo refused", (throws(() => checkOutDir(join(REPO_ROOT, "backups"))) || "").includes("can't go inside") && (throws(() => checkOutDir(join(REPO_ROOT, "web", "x"))) || "").includes("can't go inside"));
ok("sibling folder with a similar name allowed", checkOutDir(REPO_ROOT + "-backups") === REPO_ROOT + "-backups");

// ---- fake Supabase: rows kept in key order, read as PostgREST answers (order, gt, limit or range); onRead(t, n) runs
// after the nth read of table t has been answered, so a test can change the tables between two requests.
function fakeSb(rowsByTable, { missing = [], failOn = null, upsertFail = null, onRead = null } = {}) {
  const log = [], reads = {};
  const cmp = (a, b) => (typeof a === "number" && typeof b === "number" ? a - b : String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0);
  return { log, tables: rowsByTable, from(t) {
    const st = { gt: null, key: "id", from: 0, limit: null };
    const answer = () => {
      log.push(["read", t, st.gt, st.from]);
      if (missing.includes(t)) return { data: null, error: { code: "PGRST205", message: "Could not find the table in the schema cache" } };
      if (failOn === t) return { data: null, error: { code: "42501", message: "permission denied" } };
      let rows = (rowsByTable[t] || []).slice().sort((a, b) => cmp(a[st.key], b[st.key]));
      if (st.gt !== null) rows = rows.filter((r) => cmp(r[st.key], st.gt) > 0);
      const out = { data: rows.slice(st.from, st.from + Math.min(st.limit ?? 1000, 1000)).map((r) => ({ ...r })), error: null };
      reads[t] = (reads[t] || 0) + 1;
      if (onRead) onRead(t, reads[t]);
      return out;
    };
    const q = { _t: t,
      select() { return q; }, order(k) { st.key = k; return q; }, gt(k, v) { st.key = k; st.gt = v; return q; },
      limit(n) { st.limit = n; return Promise.resolve(answer()); },
      range(a, b) { st.from = a; st.limit = b - a + 1; return Promise.resolve(answer()); },
      upsert(rows, opt) { log.push(["upsert", t, rows.length, opt.onConflict]); return Promise.resolve({ error: upsertFail === t ? { message: "violates foreign key" } : null }); } };
    return q; } };
}
const many = Array.from({ length: 2500 }, (_, i) => ({ id: "n" + i }));
let sb = fakeSb({ deals: [{ id: "d1" }], bankers: [{ id: "b1" }], notes: many, profiles: [{ id: "u1" }] }, { missing: ["history", "settings", "restore_runs"] });
const d = await dump(sb);
ok("dump: every table, paged 1,000 at a time", d.tables.notes.length === 2500 && sb.log.filter((l) => l[1] === "notes").length === 3 && d.tables.deals.length === 1);
ok("dump: tables not set up yet are skipped and named", JSON.stringify(d.skipped) === '["history","settings","restore_runs"]' && !("history" in d.tables));
ok("counts (the trash tables from 0012, the snapshots from 0013 and the decision queue's from 0014 are read too, empty here)", JSON.stringify(counts(d.tables)) === '{"profiles":1,"deals":1,"bankers":1,"notes":2500,"archives":0,"archived_deals":0,"archived_bankers":0,"archived_notes":0,"archived_history":0,"snapshots":0,"snapshot_withdrawals":0,"snapshot_schedules":0,"decisions":0,"decision_events":0,"archived_decisions":0,"archived_decision_events":0}', counts(d.tables));
let err = null; try { await dump(fakeSb({}, { failOn: "deals" })); } catch (e) { err = e.message; }
ok("dump: a real error stops the backup", err === "Couldn't read deals: permission denied", err);

// ---- F1 (review): rows removed or moved while the backup reads must never make it miss others
{ // (a) notes deleted from the start of the table between two pages (a deal's notes going to the trash, or notes
  // deleted one at a time): reading by offset skipped as many live notes; reading by key misses none
  const notes = Array.from({ length: 2500 }, (_, i) => ({ id: "n" + String(i).padStart(4, "0") }));
  const sbA = fakeSb({ notes, deals: [], bankers: [], profiles: [] }, { missing: ["history", "settings", "restore_runs", "archives", "archived_deals", "archived_bankers", "archived_notes", "archived_history"],
    onRead: (t, n) => { if (t === "notes" && n === 1) sbA.tables.notes = sbA.tables.notes.filter((r) => r.id >= "n0200"); } });
  const dA = await dump(sbA);
  const ids = dA.tables.notes.map((r) => r.id);
  ok("F1a: notes removed between two pages: every note still there is read, once (read by key, not by offset)", ids.length === 2500 && new Set(ids).size === 2500 && ids.includes("n1000") && ids.includes("n1199") && ids.includes("n2499"), { n: ids.length });
  ok("F1a: each page asks for rows after the last key read", JSON.stringify(sbA.log.filter((l) => l[1] === "notes").map((l) => l[2])) === JSON.stringify([null, "n0999", "n1999"]), sbA.log.filter((l) => l[1] === "notes"));
  // history's key is a number
  const hist = Array.from({ length: 1200 }, (_, i) => ({ id: i + 1 }));
  const dH = await dump(fakeSb({ history: hist }, { missing: ["archives"] }), ["history"]);
  ok("F1a: history (a numeric key) is read in number order, every row once", dH.tables.history.length === 1200 && dH.tables.history[1199].id === 1200, dH.tables.history.length);
}
{ // (b) a deal moved to the trash after the live tables were read and before the trash was: it would be in both parts
  // of the file (or, restored the other way, in neither). The trash's entries are compared before and after; the read
  // is done again.
  const base = () => ({ profiles: [], deals: [{ id: "d1", doc: {} }, { id: "d2", doc: {} }], bankers: [], notes: [{ id: "n1", doc: { dealId: "d1" } }], history: [], settings: [], restore_runs: [],
    archives: [], archived_deals: [], archived_bankers: [], archived_notes: [], archived_history: [] });
  const tables = base();
  let moved = 0;
  const sbB = fakeSb(tables, { onRead: (t) => { if (t === "settings" && !moved) { moved++;
    tables.archives.push({ id: "a1", kind: "deal", record_id: "d1", archived_at: "2026-12-01T00:00:00+00:00", restored_at: null });
    tables.archived_deals.push({ ...tables.deals.find((r) => r.id === "d1"), archive_id: "a1" }); tables.deals = tables.deals.filter((r) => r.id !== "d1");
    tables.archived_notes.push({ ...tables.notes[0], archive_id: "a1" }); tables.notes = []; } } });
  const dB = await dump(sbB);
  ok("F1b: a move to the trash between the tables: the read is done again, and the deal and its note are in the file once, in the trash", dB.attempts === 2 && dB.tables.deals.map((r) => r.id).join() === "d2" && dB.tables.archived_deals.map((r) => r.id).join() === "d1" && dB.tables.notes.length === 0 && dB.tables.archived_notes.length === 1, { attempts: dB.attempts, deals: dB.tables.deals, ad: dB.tables.archived_deals });
  const t2 = base(); t2.archives.push({ id: "a1", kind: "deal", record_id: "d1", archived_at: "2026-12-01T00:00:00+00:00", restored_at: null });
  t2.archived_deals.push({ id: "d1", doc: {}, archive_id: "a1" }); t2.deals = t2.deals.filter((r) => r.id !== "d1");
  let back = 0;
  const sbR = fakeSb(t2, { onRead: (t) => { if (t === "restore_runs" && !back) { back++;   // restored after deals were read, before the trash was
    t2.archives[0].restored_at = "2026-12-02T00:00:00+00:00"; t2.deals.push({ id: "d1", doc: {} }); t2.archived_deals = []; } } });
  const dR = await dump(sbR);
  ok("F1b: a restore between the tables: read again, and the deal is in the file (live), not lost", dR.attempts === 2 && dR.tables.deals.some((r) => r.id === "d1") && dR.tables.archived_deals.length === 0, { attempts: dR.attempts });
  const t3 = base(); let k = 0;
  const sbX = fakeSb(t3, { onRead: (t) => { if (t === "settings") t3.archives.push({ id: "x" + ++k, kind: "deal", record_id: "dx" + k, archived_at: "2026-12-01T00:00:00+00:00", restored_at: null }); } });
  let e3 = null; try { await dump(sbX); } catch (e) { e3 = e.message; }
  ok("F1b: the trash changing on every attempt: it stops after three with one plain sentence, and nothing is returned to save", k === 3 && /moved records to the trash or restored them while the tables were being read, 3 times in a row, so nothing was saved\. Try again in a few minutes\./.test(e3 || "") && !/—/.test(e3), e3);
  const dN = await dump(fakeSb(base(), { missing: ["archives", "archived_deals", "archived_bankers", "archived_notes", "archived_history"] }));
  ok("F1b: a project without the trash (0012 not run): read once, nothing to compare", dN.attempts === 1 && dN.skipped.includes("archives"), dN.skipped);
}

// What a restore writes back (the restore itself is checked in restore_replacement.test.mjs). Changed on purpose:
// profiles are no longer written (a restore never creates or changes a login or role), bankers come before the deals
// that name them, and a failed write stops the restore instead of carrying on with the next table.
ok("restore writes bankers, deals, notes, settings in that order; never profiles or history", JSON.stringify(RESTORE_TABLES) === '["bankers","deals","notes","settings"]' && TABLES.includes("history") && TABLES.includes("profiles"));
ok("coverage: every backed-up table says what a restore does with it, every excluded one why", Object.entries(COVERAGE).every(([, c]) => c.why && (c.backup ? ["rows", "identities", "kept", "trash", "insert-only"].includes(c.restore) : !c.restore)) && !TABLES.includes("kensho_store"));

// ---- the commands themselves (no network: they stop before connecting)
const run = (script, args, env) => spawnSync(process.execPath, [join(REPO_ROOT, "scripts", script), ...args], { encoding: "utf8", env: { PATH: process.env.PATH, HOME: process.env.HOME, ...env }, input: "" });
let o = run("backup.mjs", [], {});
ok("backup without keys explains", o.status === 1 && o.stderr.includes("Set SUPABASE_URL and SUPABASE_SECRET_KEY"));
o = run("backup.mjs", ["--out", join(REPO_ROOT, "backups")], { SUPABASE_URL: "https://x.supabase.co", SUPABASE_SECRET_KEY: "sb_secret_x" });
ok("backup into the repo refused before connecting", o.status === 1 && o.stderr.includes("can't go inside the repository folder"), o.stderr);
o = run("restore.mjs", [], {});
ok("restore without a file shows usage", o.status === 1 && o.stderr.includes("Usage: npm run restore -- <backup file>"));
o = run("restore.mjs", [join(tmpdir(), "no-such-backup.enc")], { SUPABASE_URL: "https://x.supabase.co", SUPABASE_SECRET_KEY: "sb_secret_x" });
ok("restore of a missing file explains", o.status === 1 && o.stderr.includes("Can't read"));

// ---- end to end: npm run backup, then npm run restore, against a local stand-in for a Supabase project
import { mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
const U1 = "11111111-1111-4111-8111-111111111111";
const proj = fakeProject({ users: [{ id: U1, email: "ceo@deal-desk.local" }], tables: { profiles: [{ id: U1, username: "ceo", display_name: "CEO", role: "ceo", created_at: "2026-11-01T00:00:00Z" }],
  deals: [{ id: "d1", doc: { codename: "Project Example" }, created_at: "2026-11-01T00:00:00Z", updated_at: "2026-11-01T00:00:00Z", updated_by: null }], bankers: [],
  notes: [{ id: "n1", doc: { text: "hello" }, created_at: "2026-11-01T00:00:00Z", updated_at: "2026-11-01T00:00:00Z", updated_by: null }],
  settings: [{ id: "benchmark", doc: { peers: ["WRB"] }, created_at: "2026-11-01T00:00:00Z", updated_at: "2026-11-01T00:00:00Z", updated_by: null }] } });
const URLX = await proj.start(), out = mkdtempSync(join(tmpdir(), "dd-backup-"));
const runAsync = (script, args, input) => new Promise((res) => {
  const p = spawn(process.execPath, [join(REPO_ROOT, "scripts", script), ...args], { env: { PATH: process.env.PATH, HOME: process.env.HOME, SUPABASE_URL: URLX, SUPABASE_SECRET_KEY: "sb_secret_test" } });
  let so = "", se = ""; p.stdout.on("data", (c) => so += c); p.stderr.on("data", (c) => se += c);
  const lines = input.slice(); const feed = setInterval(() => { if (lines.length) p.stdin.write(lines.shift() + "\n"); }, 400);
  p.on("close", (code) => { clearInterval(feed); res({ code, so, se }); });
});
let e2e = await runAsync("backup.mjs", ["--out", out], ["a long passphrase", "a long passphrase"]);
const files = readdirSync(out);
ok("backup: one .enc file, private to the user", e2e.code === 0 && files.length === 1 && /^ascot-deal-desk-\d{4}-\d{2}-\d{2}-\d{4}\.enc$/.test(files[0]) && (statSync(join(out, files[0])).mode & 0o077) === 0, [e2e.code, e2e.se, files]);
ok("backup: lists counts and skipped tables, never echoes the passphrase", e2e.so.includes("deals: 1") && e2e.so.includes("skipped: history") && !e2e.so.includes("a long passphrase"), e2e.so);
const saved = decrypt(readFileSync(join(out, files[0]), "utf8"), "a long passphrase");
ok("backup: file opens with the passphrase and holds the data", saved.tables.deals[0].doc.codename === "Project Example" && saved.project === URLX && saved.counts.notes === 1);
e2e = await runAsync("backup.mjs", ["--out", out], ["short", "short"]);
ok("backup: short passphrase refused", e2e.code === 1 && e2e.se.includes("at least 12 characters"));
e2e = await runAsync("backup.mjs", ["--out", out], ["a long passphrase", "a different one!!"]);
ok("backup: mismatched passphrase refused", e2e.code === 1 && e2e.se.includes("didn't match") && readdirSync(out).length === 1);
// The data is lost after the backup; restore puts it back. Preview first (writes nothing), then --apply.
proj.db.deals.length = 0; proj.db.notes.length = 0;
e2e = await runAsync("restore.mjs", [join(out, files[0])], ["a long passphrase"]);
ok("restore: shows counts, writes nothing without --apply", e2e.code === 0 && /deals\s+1\s+0\s+1/.test(e2e.so) && e2e.so.includes("Nothing was written (this was a preview)") && proj.writeLog().length === 0, e2e.so);
e2e = await runAsync("restore.mjs", [join(out, files[0])], ["wrong passphrase", ""]);
ok("restore: wrong passphrase refused", e2e.code === 1 && e2e.se.includes("Wrong passphrase"));
e2e = await runAsync("restore.mjs", [join(out, files[0]), "--apply"], ["a long passphrase", "no"]);
ok("restore --apply: writes nothing unless you type restore", e2e.code === 0 && e2e.so.includes("Nothing was written.") && proj.writeLog().length === 0, e2e.so);
e2e = await runAsync("restore.mjs", [join(out, files[0]), "--apply"], ["a long passphrase", "restore"]);
const w = proj.writeLog().filter((l) => l.table !== "settings" || l.ids?.[0] !== "restore_log");
ok("restore --apply: upserts only what's missing, by id, and it's back", e2e.code === 0 && JSON.stringify(w.map((l) => l.table + ":" + l.rows)) === JSON.stringify(["deals:1", "notes:1"]) && w.every((l) => l.query.includes("on_conflict=id") && l.prefer.includes("merge-duplicates")) && proj.db.deals[0].doc.codename === "Project Example" && proj.db.notes.length === 1, [e2e.so, e2e.se, w]);
await proj.close();

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
