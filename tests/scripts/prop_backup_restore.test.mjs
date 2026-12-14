// Randomised checks of the backup and the restore (scripts/backup-lib.mjs, scripts/restore-lib.mjs: the real code),
// against made-up projects: every covered table, records in the trash and restored from it, weekly snapshots (with
// withdrawals and the weekly cutoff's history), a
// change history with restore marks, removed logins, ids that aren't a login at all. Seeded, failures shrunk
// (tests/prop/prop.cjs). The project is tests/scripts/sim-supabase.mjs, an in-process stand-in with the rules of
// fake-supabase.mjs plus the trash (0012) and the snapshots (0013); a sample of cases also goes through
// fake-supabase.mjs over HTTP and must leave the same project.
//
//   1. The encrypted file: encrypt then decrypt is the identity; one changed byte anywhere, or another passphrase, is
//      refused in one plain sentence, or (a spare bit of base64, a space) opens to exactly the same content.
//   2. A backup read while the project changes (saves, new records, deleted notes, moves to the trash and back,
//      snapshots) holds a consistent project or is refused.
//   3. A backup restored into an empty project, then backed up again, is the first backup apart from the stamps the
//      README says a restore sets; planning again finds nothing to do.
//   4. A restore never deletes without --remove-extra and never overwrites a newer record without --overwrite-newer;
//      it never touches logins, the history, a saved snapshot, a withdrawal, a weekly cutoff or what is in the trash here.
//   5. With any mapping of user ids, every id that is written is mapped, or the plan refuses.
import P from "../prop/prop.cjs";
import { createCipheriv, scryptSync, randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { simProject } from "./sim-supabase.mjs";
import { fakeProject } from "./fake-supabase.mjs";
import { encrypt, decrypt, dump, dumpAuth, TABLES, RESTORE_TABLES, TRASH_TABLES, COVERAGE, FORMAT, ATTEMPTS } from "../../scripts/backup-lib.mjs";
import { plan, apply, draftMap, readDestination, GONE, LOG_ID, RestoreStopped, UUID, SNAP_TABLES } from "../../scripts/restore-lib.mjs";

const S = P.suite("scripts/prop_backup_restore");
const clone = (x) => JSON.parse(JSON.stringify(x));
const canon = (x) => P.stable(x);
const T0 = Date.parse("2026-11-02T09:00:00.000Z"), DAY = 86400000;
const iso = (ms) => new Date(ms).toISOString();
const allStrings = (x, acc = []) => { if (typeof x === "string") acc.push(x); else if (x && typeof x === "object") for (const v of Object.values(x)) allStrings(v, acc); return acc; };
const LIVE = ["deals", "bankers", "notes"], ARCH = { deals: "archived_deals", bankers: "archived_bankers", notes: "archived_notes" };
const EMPTY = () => ({ deals: [], bankers: [], notes: [], history: [], settings: [], archives: [], archived_deals: [], archived_bankers: [], archived_notes: [], archived_history: [], snapshots: [], snapshot_withdrawals: [], snapshot_schedules: [] });
// who wrote each row of the 0013 tables (a login, one since removed, or nobody known)
const SNAP_BY = { snapshots: "created_by", snapshot_withdrawals: "withdrawn_by", snapshot_schedules: "set_by" };
const ZONES = ["America/New_York", "Europe/London", "Asia/Tokyo", "Australia/Sydney"];

/* ---------- a made-up project ---------- */
const uidA = (n) => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, "0")}`, uidB = (n) => `bbbbbbbb-0000-4000-8000-${String(n).padStart(12, "0")}`;
const WORDS = ["Harbor", "Lumen", "Summit", "Cedar", "Atlas", "Wren", "Ibis", "Heron", "Osprey", "Quay"], NAMES = ["A. Chen", "Ann Lee", "M. Okafor", "S. Patel", "J. Lee"];
function genProject(t, opt = {}) {
  // people: the CEO, some Corp Dev logins, logins removed since (Auth still knows them), and ids nobody knows
  const people = [{ id: uidA(1), username: "ceo", role: "ceo", name: "CEO", kind: "login" }];
  const nCd = t.int(1, 3); for (let i = 0; i < nCd; i++) people.push({ id: uidA(2 + i), username: "corpdev" + (i + 1), role: "corpdev", name: NAMES[i], kind: "login" });
  const nGone = opt.noGone ? 0 : t.weighted([[60, 0], [30, 1], [10, 2]]); for (let i = 0; i < nGone; i++) people.push({ id: uidA(20 + i), username: "old" + i, role: t.pick(["corpdev", "ceo"]), name: NAMES[3 + i], kind: "removed" });
  if (!opt.noGone && t.chance(1, 5)) people.push({ id: uidA(40), username: "", role: "", name: "", kind: "unknown" });
  const who = (t) => t.pick(people).id, cd = people.filter((p) => p.role === "corpdev" && p.kind === "login");
  const at = (t) => iso(T0 + t.int(0, 30 * DAY) + t.int(0, 999)), stamps = (t) => { const c = T0 + t.int(0, 20 * DAY), u = c + t.int(0, 10 * DAY); return { created_at: iso(c), updated_at: iso(u) }; };
  const by = (t) => { const p = t.pick(people); return { updatedBy: p.id, updatedByName: t.chance(4, 5) ? p.name : "" }; };
  const bankers = t.list((t, i) => ({ id: "b" + i, ...stamps(t), updated_by: t.chance(1, 2) ? who(t) : null, doc: { name: t.pick(["Sam Ortiz", "Lou Medway", "Cy Dee"]), firm: t.pick(["Keel and Mast Partners", "Ashgrove", ""]), email: `banker${i}@example.test`, createdAt: T0, ...by(t) } }), { avg: 2, max: 4 });
  const deals = t.list((t, i) => { const d = { id: t.weighted([[9, "d" + i], [1, "d " + i + ",x"]]), ...stamps(t), updated_by: t.chance(1, 2) ? who(t) : null,
    doc: { codename: "Project " + WORDS[i % WORDS.length], target: t.pick(["Calloway Insurance Co", "Tarrow Mutual", ""]), stage: t.pick(["Screening", "LOI", "Diligence", "Dead"]), ev: t.pick([310, 95, "", 0]),
      lead: t.pick([...NAMES, "corpdev1", "Someone else"]), teamIds: t.shuffle(people.map((p) => p.id)).slice(0, t.int(0, 3)), bankerIds: t.shuffle(bankers.map((b) => b.id)).slice(0, t.int(0, 2)), createdAt: T0, ...by(t) } };
    if (t.chance(4, 5)) d.doc.createdBy = who(t); if (opt.strayId && t.chance(1, 3)) d.doc.reviewerId = who(t); return d; }, { avg: 3, max: 7 });
  const notes = t.list((t, i) => { const a = t.pick(people), onDeal = deals.length && (t.chance(3, 4) || !bankers.length);
    const n = { id: "n" + i, ...stamps(t), updated_by: t.chance(1, 2) ? a.id : null, doc: { kind: t.pick(["Call", "Update", "Question", "Answer", "Alert"]), text: "A made-up note " + i, createdAt: T0 + i, authorId: a.id, authorName: t.chance(3, 4) ? a.name : "" } };
    if (onDeal) n.doc.dealId = t.pick(deals).id; else if (bankers.length) n.doc.bankerId = t.pick(bankers).id; return n; }, { avg: 4, max: 12 });
  for (const n of notes) if (n.doc.kind === "Answer") { const q = notes.find((x) => x.doc.kind === "Question" && x.doc.dealId === n.doc.dealId && x !== n); if (q) n.doc.replyTo = q.id; }
  const settings = [{ id: "links", ...stamps(t), updated_by: null, doc: { lookupUrl: "https://lookup.example.test", ...by(t) } }];
  if (t.chance(1, 2)) settings.push({ id: "watchlist", ...stamps(t), updated_by: null, doc: { items: [{ id: "w1", name: "Harbor Light Re", fol: t.shuffle(people.map((p) => p.id)).slice(0, t.int(0, 3)), by: "A. Chen", v: 1 }], removed: [{ id: "w2", name: "Cedar Programs", fol: [who(t)], by: "Ann Lee", v: 1 }], ...by(t) } });
  if (t.chance(1, 3)) settings.push({ id: "alerts", ...stamps(t), updated_by: null, doc: { recipients: [{ name: "Ops team", email: "ops.team@example.test" }], ...by(t) } });
  if (t.chance(1, 4)) settings.push({ id: LOG_ID, ...stamps(t), updated_by: null, doc: { entries: [{ at: iso(T0), status: "finished", operator: "Drill operator", mode: "in-place" }] } });
  // the change history, some of it brought back by an earlier restore (0010's marks)
  let hid = 0; const marks = opt.marks ?? t.chance(1, 3), history = [];
  for (const [tbl, rows] of [["deals", deals], ["bankers", bankers]]) for (const r of rows) for (let k = t.int(0, 2); k > 0; k--) {
    const h = { id: ++hid, tbl, record_id: r.id, op: t.pick(["insert", "update", "update"]), changed_at: at(t), changed_by: t.chance(3, 4) ? who(t) : null };
    h.changes = h.op === "insert" ? { doc: clone(r.doc) } : t.pick([{ stage: { from: "Screening", to: "LOI" } }, { teamIds: { from: [who(t)], to: [who(t), who(t)] } }, { updatedBy: { from: who(t), to: who(t) } }, { createdBy: { from: null, to: who(t) } }]);
    if (marks && t.chance(1, 2)) Object.assign(h, { restored_from: "cccccccc-0000-4000-8000-000000000001", restored_source: "old.example.test", restored_id: 500 + hid });
    history.push(h); }
  const tables = { profiles: people.filter((p) => p.kind === "login").map((p) => ({ id: p.id, username: p.username, display_name: p.name, role: p.role, created_at: iso(T0) })),
    ...EMPTY(), deals, bankers, notes, history, settings, kensho_store: [{ id: "league:WRB", doc: { fetched: true }, fetched_at: iso(T0) }] };
  if (marks) tables.restore_runs = [{ id: "cccccccc-0000-4000-8000-000000000001", started_at: iso(T0), finished_at: iso(T0 + 60000), status: "finished", mode: "replacement", operator: "Drill operator", backup_file: "ascot-deal-desk-2026-10-30-0900.enc", backup_taken_at: iso(T0 - DAY), source: "old.example.test", result: { written: { deals: 1 } } }];
  const users = people.filter((p) => p.kind !== "unknown").map((p) => ({ id: p.id, email: `${p.username}@deal-desk.local`, app_metadata: p.kind === "removed" ? { dealdesk_removed: true, dealdesk_profile: { username: p.username, display_name: p.name, role: p.role } } : {} }));
  const sim = simProject({ users, tables, start: T0 + 40 * DAY });
  // the trash: some deals and bankers moved there (by a login, or one since removed), some put back; then snapshots
  const mover = (t) => (opt.knownMovers ? t.pick(cd).id : who(t));
  for (const d of deals) if (t.chance(1, 4)) { const aid = sim.ops.archive("deal", d.id, mover(t)); if (aid && t.chance(1, 3)) sim.ops.unarchive(aid, mover(t)); }
  for (const b of bankers) if (t.chance(1, 5)) { const aid = sim.ops.archive("banker", b.id, mover(t)); if (aid && t.chance(1, 3)) sim.ops.unarchive(aid, mover(t)); }
  for (let k = t.weighted([[50, 0], [30, 1], [20, 3]]); k > 0; k--) sim.ops.snapshot(t.chance(2, 3) ? `wk-2026-1${t.int(0, 2)}-${String(t.int(1, 28)).padStart(2, "0")}` : "bl-" + String(t.int(10000000, 99999999)), { v: 1, kind: "weekly", capturedByName: t.pick(NAMES), deals: [], totals: {} }, t.chance(2, 3) ? who(t) : null);
  // some withdrawn (never undone), and the weekly cutoff set, perhaps changed since
  for (const sn of sim.db.snapshots.slice()) if (t.chance(1, 3)) sim.ops.withdraw(sn.id, t.pick(["Captured early", "Wrong week", "Tracker was mid-edit"]), t.chance(2, 3) ? who(t) : null);
  for (let k = t.weighted([[40, 0], [40, 1], [20, 2]]); k > 0; k--) { const by = t.chance(2, 3) ? who(t) : null; sim.ops.schedule(t.int(0, 6), `${String(t.int(0, 23)).padStart(2, "0")}:${t.pick(["00", "30", "45"])}`, t.pick(ZONES), by, by ? (people.find((p) => p.id === by) || {}).name || null : null); }
  return { sim, people, users };
}
/* What `npm run backup` puts in the file (scripts/backup.mjs), read through the real dump() */
async function backupOf(sim, host = "a.example.test") {
  const { tables, skipped } = await dump(sim.sb, TABLES), auth = await dumpAuth(sim.sb);
  return clone({ contents: 2, project: "https://" + host, projectHost: host, createdAt: iso(sim.P.ms), counts: Object.fromEntries(Object.entries(tables).map(([k, r]) => [k, r.length])), skipped,
    coverage: { backedUp: TABLES, excluded: Object.keys(COVERAGE).filter((k) => !COVERAGE[k].backup) }, auth: auth || [], tables });
}

/* ---------- 1. the encrypted file ---------- */
const PLAIN = ["This file is empty: it isn't a deal desk backup.", "This isn't a deal desk backup file.", "This isn't a deal desk backup file (or it's from a newer version).",
  "This backup file is damaged or incomplete (it may have been cut short while copying). Use another copy.", "Wrong passphrase, or the file has been changed.", "This file opened, but it doesn't hold deal desk tables."];
/* The same file format with the lightest key stretching it allows (N = 2^14): eight times quicker to try a changed
   byte on. The file is made here; opening it is the real decrypt(). */
function encryptLight(obj, passphrase) {
  const salt = randomBytes(16), iv = randomBytes(12), key = scryptSync(passphrase, salt, 32, { N: 2 ** 14, r: 8, p: 1 }), c = createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([c.update(JSON.stringify(obj), "utf8"), c.final()]);
  return JSON.stringify({ format: FORMAT, v: 1, kdf: "scrypt", N: 2 ** 14, r: 8, p: 1, salt: salt.toString("base64"), iv: iv.toString("base64"), tag: c.getAuthTag().toString("base64"), data: data.toString("base64") }) + "\n";
}
const opened = (text, pass) => { try { return { v: decrypt(text, pass) }; } catch (e) { return { e: e.message }; } };
const sameEnvelope = (a, b) => { try { const x = JSON.parse(a), y = JSON.parse(b); return ["format", "v", "kdf", "N", "r", "p"].every((k) => x[k] === y[k]) && ["salt", "iv", "tag", "data"].every((k) => Buffer.from(x[k], "base64").equals(Buffer.from(y[k], "base64"))); } catch { return false; } };
const genPayload = (t) => ({ contents: 2, createdAt: iso(T0), tables: { deals: t.list((t, i) => ({ id: "d" + i, doc: { codename: t.pick(["Project Harbor", "Projet Été ☂", "<b>&\"'", ""]), ev: t.pick([0, 310, 9.5e-7, null]), text: "x".repeat(t.int(0, 300)) } }), { avg: 3 }), notes: [] }, extra: t.pick([null, "", [], { deep: [1, [2, { three: "3" }]] }]) });
/* Three payloads, each encrypted once per kind of file: trying a changed byte then costs one opening, not an encryption too */
const SAMPLES = [0, 1, 2].map((i) => genPayload(new P.Tape(P.rng(S.seed + i)))), made = new Map();
const sample = (t, make, pass) => { const i = t.below(SAMPLES.length), k = make.name + i; if (!made.has(k)) made.set(k, make(SAMPLES[i], pass)); return { payload: SAMPLES[i], file: made.get(k) }; };
const changedByte = (t, file) => { const i = t.below(file.length), was = file[i]; let ch; do ch = t.weighted([[40, (t) => "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"[t.below(64)]], [20, (t) => String.fromCharCode(32 + t.below(95))], [10, (t) => t.pick(["=", "\"", " ", "\n", "0", "1", "{", "}", ",", ":"])], [5, "é"]]); while (ch === was); return { i, was, ch, text: file.slice(0, i) + ch + file.slice(i + 1) }; };
const byteProp = (make) => (t) => {
  const pass = "a long synthetic passphrase", { payload, file } = sample(t, make, pass), c = changedByte(t, file), r = opened(c.text, pass);
  t.note("changed", { at: c.i, of: file.length, from: c.was, to: c.ch, around: file.slice(Math.max(0, c.i - 12), c.i + 12) });
  tally.tried++;
  if (r.e !== undefined) t.assert(PLAIN.includes(r.e), "a changed file was refused, but not in one of the plain sentences", () => r.e);
  else { tally.opened++; t.assert(canon(r.v) === canon(payload), "a changed file opened to different content"); t.assert(sameEnvelope(c.text, file), "a changed file opened though its key material or ciphertext differ"); }
};
const tally = { tried: 0, opened: 0 };
{
  const pass = "a long synthetic passphrase";
  await S.prop("file: encrypt then decrypt is the identity; another passphrase is refused (the real key stretching)", (t) => {
    const payload = genPayload(t), file = encrypt(payload, pass);
    t.assert(canon(decrypt(file, pass)) === canon(payload), "not the identity");
    const wrong = t.pick([pass + " ", pass.slice(1), pass.toUpperCase(), pass.replace("a", "á"), "another passphrase!"]);
    t.assert(opened(file, wrong).e === "Wrong passphrase, or the file has been changed.", "another passphrase wasn't refused plainly", () => opened(file, wrong));
    for (const none of ["", null, undefined, 5]) t.assert(opened(file, none).e === "Wrong passphrase, or the file has been changed.", "no passphrase wasn't refused plainly");
  }, { cases: 1, long: 12, shrink: false });
  await S.prop("file: one changed byte anywhere is refused in one plain sentence, or opens to exactly the same content (the real key stretching)", byteProp(encrypt), { cases: 2, long: 60, shrink: false });
  await S.prop("file: one changed byte anywhere, on a file with the lightest key stretching the format allows", byteProp(encryptLight), { cases: 40, long: 1500, shrink: false });
  { // the changes that lose nothing, so the property above allows them: found here on purpose, since chance rarely lands on one
    const payload = SAMPLES[0], file = encryptLight(payload, pass), f = JSON.parse(file), spare = (k) => { const b = f[k], i = b.indexOf("="), c = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/", at = (i < 0 ? b.length : i) - 1;
      return i < 0 ? null : file.replace(b, b.slice(0, at) + c[c.indexOf(b[at]) ^ 1] + b.slice(at + 1)); };
    const space = opened(file.slice(0, -1) + " ", pass), bit = spare("salt") ? opened(spare("salt"), pass) : null;
    S.ok("file: a space for the last newline, or a spare bit of base64 padding, opens to exactly the same content (nothing the passphrase protects has changed)", canon(space.v) === canon(payload) && (!bit || (canon(bit.v) === canon(payload) && sameEnvelope(spare("salt"), file))), { space: space.e, bit: bit && bit.e });
  }
  if (process.env.PROP_VERBOSE || S.long) console.log(`     (of ${tally.tried} files with one changed byte, ${tally.tried - tally.opened} were refused and ${tally.opened} opened to exactly the same content: a spare bit of base64, or a space for the last newline)`);
  await S.prop("file: one flipped bit in the salt, the IV, the tag or the ciphertext is always refused; so is a file cut short or with bytes added", (t) => {
    const { payload, file } = sample(t, encryptLight, pass), f = JSON.parse(file), k = t.pick(["salt", "iv", "tag", "data"]), b = Buffer.from(f[k], "base64"), i = t.below(b.length);
    b[i] ^= 1 << t.below(8);
    t.assert(opened(JSON.stringify({ ...f, [k]: b.toString("base64") }), pass).e === "Wrong passphrase, or the file has been changed.", `a flipped bit in ${k} was not refused`);
    // cut short anywhere: refused (losing only the newline at the very end loses nothing, and that opens)
    const cut = file.slice(0, t.below(file.length)), rc = opened(cut, pass);
    if (cut.trim() === file.trim()) t.assert(rc.e === undefined && canon(rc.v) === canon(payload), "a file missing only its last newline didn't open to the same content", () => rc);
    else t.assert(rc.e !== undefined && PLAIN.includes(rc.e), "a file cut short was not refused plainly", () => rc);
    const longer = file.trimEnd() + t.pick(["x", "{}", "\n\n", " "]), rl = opened(longer, pass); t.assert(rl.e !== undefined ? PLAIN.includes(rl.e) : canon(rl.v) === canon(payload), "a file with bytes added opened to something else", () => rl);
  }, { cases: 10, long: 600, shrink: false });
}

/* ---------- 2. a backup read while the project changes ---------- */
const TRASHY = ["archive", "unarchive"];
function changeNow(t, sim, people, state) {
  const db = sim.db, cd = people.filter((p) => p.role === "corpdev" && p.kind === "login"), by = t.pick(cd).id;
  const how = t.weighted([[30, "save"], [15, "note"], [8, "deal"], [6, "dealAndNote"], [5, "banker"], [8, "unnote"], [9, "archive"], [5, "unarchive"], [4, "snapshot"], [3, "withdraw"], [2, "schedule"]]);
  const pick = (rows) => (rows.length ? t.pick(rows) : null);
  if (how === "save") { const tb = t.pick(["deals", "bankers", "notes", "settings"]), r = pick(db[tb]); if (!r) return null; sim.ops.save(tb, r.id, { edited: ++state.n }, by); return how; }
  if (how === "note") { const d = pick(db.deals); if (!d) return null; sim.ops.add("notes", { id: "nx" + ++state.n, doc: { kind: "Update", dealId: d.id, text: "added while the backup reads", authorId: by } }, by); return how; }
  if (how === "deal" || how === "dealAndNote") { const id = t.pick(["a", "m", "z"]) + "new" + ++state.n; sim.ops.add("deals", { id, doc: { codename: "Project New " + state.n, teamIds: [by], bankerIds: [] } }, by); state.born.add(id);
    if (how === "dealAndNote") sim.ops.add("notes", { id: "nx" + ++state.n, doc: { kind: "Call", dealId: id, text: "first call", authorId: by } }, by); return how; }
  if (how === "banker") { sim.ops.add("bankers", { id: "bnew" + ++state.n, doc: { name: "Lou Medway" } }, by); return how; }
  if (how === "unnote") { const n = pick(db.notes); if (!n) return null; sim.ops.remove("notes", n.id); state.gone.add(n.id); return how; }
  if (how === "archive") { const kind = t.pick(["deal", "deal", "banker"]), r = pick(db[kind + "s"]); if (!r) return null; sim.ops.archive(kind, r.id, by); return how; }
  if (how === "unarchive") { const e = pick(db.archives.filter((x) => !x.restored_at)); if (!e) return null; sim.ops.unarchive(e.id, by); return how; }
  if (how === "withdraw") { const sn = pick(db.snapshots || []); if (!sn) return null; return sim.ops.withdraw(sn.id, "Withdrawn while the backup reads " + ++state.n, by) ? how : null; }
  if (how === "schedule") { sim.ops.schedule(t.int(0, 6), "17:00", t.pick(ZONES), by, "Changed " + ++state.n); return how; }
  sim.ops.snapshot("bl-" + String(10000000 + ++state.n), { v: 1, kind: "manual", label: "Board", deals: [], totals: {} }, by); return how;
}
const dumpProp = (theDump, opt = {}) => async (t) => {
  const { sim, people } = genProject(t, {}), busy = t.weighted([[20, 0], [50, 15], [30, 45]]), state = { n: 0, born: new Set(), gone: new Set() };
  let quota = t.int(0, 14), attempt = 0, start = null, touched = null, versions = null, trashMoved = [], log = [];
  const snap = () => { const v = {}; for (const [tb, rows] of Object.entries(sim.db)) { v[tb] = new Map(); for (const r of rows) v[tb].set(String(r.id), new Set([canon(r)])); } return v; };
  const record = () => { for (const [tb, rows] of Object.entries(sim.db)) for (const r of rows) { if (!versions[tb]) versions[tb] = new Map(); const m = versions[tb]; if (!m.has(String(r.id))) m.set(String(r.id), new Set()); m.get(String(r.id)).add(canon(r)); } };
  sim.P.onRequest = (e) => {
    if (e.method !== "select") return;
    // an attempt begins with the trash's fingerprint: the first read of archives' id and times
    const isFp = e.table === "archives" && e.cols === "id,archived_at,restored_at";
    if (isFp) { state.fp = (state.fp || 0) + 1; if (state.fp % 2 === 1) { attempt++; start = clone(sim.db); versions = snap(); touched = new Set(); trashMoved.push(false); state.born = new Set(); state.gone = new Set(); state.closed = false; return; }
      // the closing fingerprint has read archives: every table was read before it, so the attempt's window ends here (its
      // further reads, the decision queue's since 0014, see a project the file no longer depends on)
      state.closed = true; return; }
    if (state.closed) return;
    if (quota > 0 && t.chance(busy, 100)) { quota--; const before = canon(sim.db), how = changeNow(t, sim, people, state); if (how) { log.push(`${how}@${e.table}`); if (TRASHY.includes(how)) trashMoved[attempt - 1] = true; record();
      for (const tb of Object.keys(sim.db)) { const was = new Map((JSON.parse(before)[tb] || []).map((r) => [String(r.id), canon(r)])); for (const r of sim.db[tb]) if (was.get(String(r.id)) !== canon(r)) touched.add(tb + " " + r.id); for (const id of was.keys()) if (!sim.db[tb].some((r) => String(r.id) === id)) touched.add(tb + " " + id); } } }
  };
  let res = null, err = null;
  try { res = await theDump(sim.sb, TABLES); } catch (e) { err = e; }
  sim.P.onRequest = null;
  t.note("changes (what, during the read of which table)", log.join(" ")); t.note("attempts", attempt);
  if (err) {   // refused: only for the trash moving on every one of the attempts, in the plain sentence
    t.assert(/moved records to the trash or restored them while the tables were being read, 3 times in a row, so nothing was saved\. Try again in a few minutes\./.test(err.message), "the backup failed some other way", () => err.message);
    t.assert(attempt === ATTEMPTS && trashMoved.every(Boolean), "the backup was refused though an attempt saw no move to or from the trash", () => trashMoved);
    return;
  }
  const D = res.tables;
  t.assert(res.attempts === attempt && trashMoved.slice(0, -1).every(Boolean), "an attempt that saw no trash move was thrown away", () => [res.attempts, trashMoved]);
  t.assert(!trashMoved[attempt - 1], "a backup read while records moved to or from the trash was accepted");
  t.assert(!("kensho_store" in D) && TABLES.every((tb) => tb in D || res.skipped.includes(tb)), "the tables in the file", () => [Object.keys(D), res.skipped]);
  for (const tb of Object.keys(D)) {
    const ids = D[tb].map((r) => String(r.id));
    t.assert(new Set(ids).size === ids.length, `${tb}: a row is in the file twice`);
    // every row in the file is a version that was in the project at some moment of this attempt
    for (const r of D[tb]) t.assert(versions[tb] && versions[tb].has(String(r.id)) && versions[tb].get(String(r.id)).has(canon(r)), `${tb} ${r.id}: the file holds a row that was never in the project like that`);
    // every row there, untouched, from the attempt's start to its end is in the file
    for (const r of start[tb] || []) if (!touched.has(tb + " " + r.id)) t.assert(ids.includes(String(r.id)), `${tb} ${r.id}: there untouched throughout, and not in the file`);
  }
  // the trash and the tracker agree: a record in one place only; every trashed row under an entry that is still open
  const open = new Set(D.archives.filter((e) => !e.restored_at).map((e) => e.id));
  for (const tb of LIVE) {
    const live = new Set(D[tb].map((r) => r.id)), arch = new Set(D[ARCH[tb]].map((r) => r.id));
    for (const id of live) t.assert(!arch.has(id), `${tb} ${id} is in the file twice: in the tracker and in the trash`);
    for (const r of D[ARCH[tb]]) t.assert(open.has(r.archive_id), `${ARCH[tb]} ${r.id}: in the trash under an entry the file doesn't hold as open`);
    // a record that was somewhere (tracker or trash) at the attempt's start and was not deleted for good is in the file
    for (const r of [...(start[tb] || []), ...(start[ARCH[tb]] || [])]) if (!state.gone.has(r.id)) t.assert(live.has(r.id) || arch.has(r.id), `${tb} ${r.id}: in the project throughout (tracker or trash), in neither part of the file`);
  }
  for (const e of D.archives) if (!e.restored_at) t.assert(D[e.kind === "deal" ? "archived_deals" : "archived_bankers"].some((r) => r.id === e.record_id && r.archive_id === e.id), `trash entry ${e.id}: its ${e.kind} is not in the file's trash`);
  // every note's deal or banker is in the file too (tracker or trash), also one added while the backup read (the
  // backup reads notes before deals and bankers: prop_backup_orphan.test.mjs); strict: false only for the teeth below
  for (const [tb, key, parents] of [["notes", "dealId", "deals"], ["notes", "bankerId", "bankers"], ["archived_notes", "dealId", "deals"], ["archived_notes", "bankerId", "bankers"]]) for (const n of D[tb]) {
    const pid = n.doc[key]; if (pid == null || (!opt.strict && state.born.has(pid))) continue;
    t.assert(D[parents].some((r) => r.id === pid) || D[ARCH[parents]].some((r) => r.id === pid), `${tb} ${n.id}: its ${key} ${pid} is nowhere in the file`);
  }
};
await S.prop("backup: read while the project changes, the file holds a consistent project (each row once, as it really was; tracker and trash agree; every note's deal or banker is there), or the backup is refused", dumpProp(dump, { strict: true }), { cases: 250, long: 20000 });

/* ---------- 3. restore into an empty project, back up again ---------- */
/* The same person's id in the other project, the generic way: every string that is a user id is replaced, wherever it is */
function mapEverywhere(x, to, names) {
  if (Array.isArray(x)) return x.map((v) => mapEverywhere(v, to, names)).filter((v) => v !== GONE);
  if (x && typeof x === "object") { const o = {}; for (const [k, v] of Object.entries(x)) { const m = mapEverywhere(v, to, names); o[k] = m === GONE ? "" : m; }
    for (const [idKey, nameKey] of [["updatedBy", "updatedByName"], ["authorId", "authorName"]]) if (typeof x[idKey] === "string" && to.get(x[idKey]) === GONE && !o[nameKey] && names.get(x[idKey])) o[nameKey] = names.get(x[idKey]);
    return o; }
  return typeof x === "string" && to.has(x) ? to.get(x) : x;
}
const emptyLike = (people, ids) => ({ ...EMPTY(), profiles: people.filter((p) => p.kind === "login" && ids.has(p.id)).map((p) => ({ id: ids.get(p.id), username: p.username, display_name: p.name + (ids.get(p.id) === p.id ? "" : " (here)"), role: p.role, created_at: iso(T0) })) });
const roundTripProp = (lib) => async (t) => {
  const replacement = t.chance(1, 2), { sim, people } = genProject(t, { knownMovers: true });
  const B = await backupOf(sim);
  // the project to restore into: the same logins (in place), or new ids for the same usernames with some logins not made again
  const ids = new Map(); for (const p of people.filter((x) => x.kind === "login")) if (!replacement) ids.set(p.id, p.id); else if (p.role === "ceo" || p.username === "corpdev1" || t.chance(3, 4)) ids.set(p.id, uidB(+p.id.slice(-4)));
  // (whoever moved things to the trash may have no login here: their id is emptied, restore_stops.test.mjs)
  const dst = simProject({ users: [...ids.values()].map((id) => ({ id })), tables: emptyLike(people, ids), start: T0 + 60 * DAY });
  const dest = await readDestination(dst.sb, dump);
  const draft = lib.draftMap(B, dest, { file: "x.enc", destHost: "b.example.test" }), map = replacement ? { ...draft, status: "confirmed", users: draft.users.map((u) => (u.new ? u : { ...u, new: GONE })) } : null;
  const p = lib.plan(B, dest, { map, file: "x.enc", destHost: "b.example.test" });
  t.note("mode", p.mode.mode); t.note("plan errors", p.errors); t.note("backup", Object.fromEntries(Object.entries(B.tables).map(([k, r]) => [k, r.length])));
  t.assert(p.errors.length === 0, "a backup with every user id mapped wasn't ready to restore into an empty project", () => p.errors);
  await lib.apply(dst.sb, p, { operator: "Drill operator", now: () => new Date(dst.P.ms) });
  const B2 = await backupOf(dst, "b.example.test");
  // who each id in the first backup is here
  const to = new Map(), names = new Map(people.map((x) => [x.id, x.name]));
  for (const x of people) to.set(x.id, ids.has(x.id) ? ids.get(x.id) : replacement ? GONE : x.id);
  const want = (tb) => B.tables[tb].map((r) => mapEverywhere(r, to, names));
  // the tracker: the same records, the same documents (people mapped), the same created_at; last-saved stamps are the restore's
  for (const tb of RESTORE_TABLES) {
    const a = want(tb).filter((r) => !(tb === "settings" && r.id === LOG_ID)).map((r) => [r.id, r.doc, r.created_at]).sort(), b = B2.tables[tb].filter((r) => !(tb === "settings" && r.id === LOG_ID)).map((r) => [r.id, r.doc, r.created_at]).sort();
    t.assert(canon(a) === canon(b), `${tb}: the second backup differs from the first`, () => { const i = a.findIndex((x, k) => canon(x) !== canon(b[k])); return { first: a[i], second: b[i], n: [a.length, b.length] }; });
    t.assert(B2.tables[tb].every((r) => r.updated_by === null), `${tb}: a restored row is stamped as saved by someone`);
  }
  // the trash: as it was, stamps and all (people mapped); its history stays in the file; snapshots as they were
  for (const tb of TRASH_TABLES) t.assert(canon(want(tb).map((r) => (tb === "archives" ? { ...r, archived_by: r.archived_by || null, restored_by: r.restored_by || null } : { ...r, updated_by: r.updated_by || null })).sort((x, y) => (x.id < y.id ? -1 : 1))) === canon(B2.tables[tb].slice().sort((x, y) => (x.id < y.id ? -1 : 1))), `${tb}: the trash differs in the second backup`, () => ({ first: want(tb), second: B2.tables[tb] }));
  for (const tb of SNAP_TABLES) t.assert(canon(want(tb).map((r) => ({ ...r, [SNAP_BY[tb]]: r[SNAP_BY[tb]] || null })).sort((x, y) => (x.id < y.id ? -1 : 1))) === canon(B2.tables[tb].slice().sort((x, y) => (x.id < y.id ? -1 : 1))), `${tb} differ in the second backup`, () => ({ first: want(tb), second: B2.tables[tb] }));
  t.assert(B2.tables.archived_history.length === 0 && B2.tables.history.every((h) => h.changed_by === null && h.op === "insert") && canon(B2.tables.profiles) === canon(dest.profiles), "the history or the logins: not as the README says (the file's history is kept in the file; logins are never written)");
  const logRow = B2.tables.settings.find((r) => r.id === LOG_ID);
  t.assert(logRow && logRow.doc.entries[0].status === "finished" && logRow.doc.entries[0].operator === "Drill operator" && logRow.doc.entries.length === 1, "the restore's own record (settings row restore_log)", () => logRow);
  // no id of someone who is someone else here is left anywhere that was written
  if (replacement) { const old = new Set(people.filter((x) => to.get(x.id) !== x.id).map((x) => x.id)), left = allStrings([RESTORE_TABLES, TRASH_TABLES, SNAP_TABLES].flat().map((tb) => B2.tables[tb])).filter((s) => old.has(s));
    t.assert(left.length === 0, "an id from the old project is still stored after the restore", () => left.slice(0, 5)); }
  // planning again finds nothing to do, and applying again writes only its own record
  const again = lib.plan(B, await readDestination(dst.sb, dump), { map, file: "x.enc", destHost: "b.example.test" });
  t.assert(again.errors.length === 0 && RESTORE_TABLES.every((tb) => again.rows[tb].add.length + again.rows[tb].change.length + again.rows[tb].conflict.length === 0) && again.trash.add.length === 0 && SNAP_TABLES.every((tb) => again.snapshots[tb].add.length === 0) && again.historyAdd.length === 0,
    "planning again after the restore found something to do", () => ({ errors: again.errors, rows: Object.fromEntries(RESTORE_TABLES.map((tb) => [tb, [again.rows[tb].add.length, again.rows[tb].change.length, again.rows[tb].conflict.length]])), trash: again.trash.add.length, snapshots: SNAP_TABLES.map((tb) => again.snapshots[tb].add.length) }));
  const n0 = dst.writes().length; await lib.apply(dst.sb, again, { operator: "Drill operator", now: () => new Date(dst.P.ms) });
  t.assert(dst.writes().slice(n0).every((w) => w.table === "settings" && w.ids.join() === LOG_ID), "restoring again wrote something other than its own record", () => dst.writes().slice(n0).map((w) => [w.method, w.table, w.ids]));
};
const LIB = { plan, apply, draftMap };
await S.prop("restore: into an empty project, then a second backup is the first one apart from the documented stamps (in place, and with new login ids); planning again finds nothing to do", roundTripProp(LIB), { cases: 150, long: 15000 });

/* ---------- 4. a restore never deletes or overwrites without its flag ---------- */
const newerHere = (h, f) => Date.parse(h.updated_at) > Date.parse(f.updated_at);
const flagsProp = (lib) => async (t) => {
  // one project, backed up; then it moves on (the destination), or the backup is of a later state than the destination
  // (a project without migration 0010, as the stand-in is: no restore_runs, no restore functions)
  const { sim, people } = genProject(t, { noGone: true, knownMovers: true, marks: false }), state = { n: 0, born: new Set(), gone: new Set() };
  const dst = simProject({ users: clone(sim.P.users), tables: clone(sim.db), start: sim.P.ms + 1000 });
  for (let k = t.int(0, 6); k > 0; k--) changeNow(t, sim, people, state);          // the source before its backup
  const B = await backupOf(sim);
  for (let k = t.int(0, 8); k > 0; k--) changeNow(t, dst, people, state);          // the destination since
  const before = clone(dst.db), dest = await readDestination(dst.sb, dump), p = lib.plan(B, dest, { file: "x.enc" });
  const flags = t.weighted([[40, {}], [20, { keepNewer: true }], [20, { overwriteNewer: true }], [10, { removeExtra: true }], [5, { keepNewer: true, removeExtra: true }], [5, { overwriteNewer: true, removeExtra: true }]]);
  t.note("flags", flags); t.note("plan", { errors: p.errors, conflicts: p.conflicts, heldBack: p.heldBack, rows: Object.fromEntries(RESTORE_TABLES.map((tb) => [tb, { add: p.rows[tb].add.map((r) => r.id), change: p.rows[tb].change.map((r) => r.id), onlyHere: p.rows[tb].onlyHere.map((r) => r.id) }])) });
  // a note the backup has, missing here, whose deal or banker is in the trash here, is held back and said
  // (restore_stops.test.mjs); none of those is planned to be written
  const trashedHere = new Set([...dst.db.archived_deals, ...dst.db.archived_bankers].map((r) => r.id)), liveHere = new Set([...dst.db.deals, ...dst.db.bankers].map((r) => r.id));
  t.assert(!p.rows.notes.add.concat(p.rows.notes.change, p.rows.notes.conflict).some((n) => [n.doc.dealId, n.doc.bankerId].some((id) => id != null && trashedHere.has(id) && !liveHere.has(id))), "a note on a deal or banker in the trash here was planned to be written", () => p.heldParent);
  const n0 = dst.writes().length; let stopped = null;
  try { await lib.apply(dst.sb, p, { ...flags, operator: "x", now: () => new Date(dst.P.ms) }); } catch (e) { stopped = e; }
  const wrote = dst.writes().slice(n0), after = dst.db;
  if (p.errors.length || (p.conflicts.length && !flags.keepNewer && !flags.overwriteNewer)) {
    t.assert(stopped instanceof RestoreStopped && /^Nothing was written/.test(stopped.message) && wrote.length === 0 && canon(after) === canon(before), "a restore that can't go ahead wrote something, or didn't say nothing was written", () => [stopped && stopped.message, wrote.length]);
    return;
  }
  t.assert(!stopped, "the restore stopped", () => stopped && stopped.message);
  // deletes: only with --remove-extra, only deals, bankers and notes that the backup has nowhere (tracker or trash)
  const dels = wrote.filter((w) => w.method === "delete");
  if (!flags.removeExtra) t.assert(dels.length === 0, "something was deleted without --remove-extra", () => dels);
  for (const w of dels) { t.assert(LIVE.includes(w.table), `a delete on ${w.table}`); for (const id of w.ids) t.assert(!B.tables[w.table].some((r) => r.id === id) && !B.tables[ARCH[w.table]].some((r) => r.id === id), `${w.table} ${id} was deleted though the backup holds it`); }
  t.assert(wrote.every((w) => !["profiles", "history", "archived_history", "restore_runs", "kensho_store"].includes(w.table) && w.method !== "rpc"), "the restore wrote to the logins, the history or a table it has no business with", () => wrote.map((w) => w.table));
  for (const tb of RESTORE_TABLES) for (const h of before[tb]) {
    if (tb === "settings" && h.id === LOG_ID) continue;
    const f = B.tables[tb].find((r) => r.id === h.id), now = after[tb].find((r) => r.id === h.id), same = now && canon(now) === canon(h);
    if (!f) { // only here: left exactly as it is, or removed by --remove-extra (never a setting; never a record the backup has in its trash)
      const mayGo = flags.removeExtra && tb !== "settings" && !B.tables[ARCH[tb]].some((r) => r.id === h.id);
      t.assert(mayGo ? !now : same, `${tb} ${h.id}, which only this project has, was ${now ? "changed" : "removed"}`, () => ({ flags, before: h, after: now }));
    } else if (canon(f.doc) !== canon(h.doc) && newerHere(h, f)) t.assert(flags.overwriteNewer ? canon(now.doc) === canon(f.doc) : same, `${tb} ${h.id}, saved here after the backup, was ${flags.overwriteNewer ? "not " : ""}overwritten`, () => ({ here: h.updated_at, file: f.updated_at }));
    else if (canon(f.doc) === canon(h.doc)) t.assert(same, `${tb} ${h.id} is the same in the backup and was written anyway`);
    else t.assert(now && canon(now.doc) === canon(f.doc), `${tb} ${h.id}, older here than in the backup, was not brought up to the backup`);
  }
  // what was in the trash here, saved snapshots and the logins: exactly as they were
  for (const tb of [...TRASH_TABLES, "archived_history", ...SNAP_TABLES, "profiles"]) for (const h of before[tb] || []) t.assert(canon(after[tb].find((r) => r.id === h.id)) === canon(h), `${tb} ${h.id}, already here, was changed or removed`);
  // nothing from the backup's tracker was written over a record that is in the trash here
  for (const tb of LIVE) for (const r of after[tb]) t.assert(!after[ARCH[tb]].some((a) => a.id === r.id), `${tb} ${r.id} is now in the tracker and in the trash`);
  // and afterwards there is nothing left to add or change
  const again = lib.plan(B, await readDestination(dst.sb, dump), { file: "x.enc" });
  t.assert(RESTORE_TABLES.every((tb) => again.rows[tb].add.length + again.rows[tb].change.length === 0 && (flags.overwriteNewer ? again.rows[tb].conflict.length === 0 : true)) && again.trash.add.length === 0 && SNAP_TABLES.every((tb) => again.snapshots[tb].add.length === 0), "planning again after the restore found something to do",
    () => ({ ...Object.fromEntries(RESTORE_TABLES.map((tb) => [tb, [again.rows[tb].add.map((r) => r.id), again.rows[tb].change.map((r) => r.id)]])), ...Object.fromEntries(SNAP_TABLES.map((tb) => [tb, again.snapshots[tb].add])) }));
  if (flags.removeExtra) t.assert(LIVE.every((tb) => again.rows[tb].onlyHere.length === 0), "--remove-extra left records the backup doesn't have");
};
await S.prop("restore: onto a project that has moved on, nothing is deleted without --remove-extra, nothing newer is overwritten without --overwrite-newer, and logins, history, saved snapshots and this project's trash are never touched", flagsProp(LIB), { cases: 250, long: 20000 });

/* ---------- 5. any mapping of user ids ---------- */
const mapProp = (lib) => async (t) => {
  const { sim, people } = genProject(t, { strayId: t.chance(1, 4), knownMovers: true }), B = await backupOf(sim);
  const logins = people.filter((p) => p.kind === "login"), here = logins.filter((p) => p.role === "ceo" || t.chance(4, 5)).map((p) => ({ id: uidB(+p.id.slice(-4)), username: t.chance(9, 10) ? p.username : p.username + "x", display_name: p.name, role: t.chance(9, 10) ? p.role : p.role === "ceo" ? "corpdev" : "ceo", created_at: iso(T0) }));
  const dest = { profiles: here, tables: { ...EMPTY(), profiles: here }, provenance: false };
  const draft = lib.draftMap(B, dest, { destHost: "b.example.test" }); let users = draft.users.map((u) => ({ ...u })), status = "confirmed", destination = draft.destination;
  // the owner's hand on the mapping: sometimes right, sometimes not
  const edit = t.weighted([[30, "confirm"], [10, "asDrafted"], [8, "dropLine"], [8, "unknownNew"], [8, "twoToOne"], [8, "merge"], [8, "swap"], [6, "twice"], [6, "otherProject"], [8, "goneAll"]]);
  for (const u of users) if (!u.new && edit !== "asDrafted") u.new = GONE;
  if (edit === "asDrafted") status = t.pick(["proposal", "confirmed"]);
  if (edit === "dropLine" && users.length) users.splice(t.below(users.length), 1);
  if (edit === "unknownNew" && users.length) t.pick(users).new = uidB(999);
  if ((edit === "twoToOne" || edit === "merge") && here.length) { const two = t.shuffle(users).slice(0, 2); for (const u of two) { u.new = here[0].id; if (edit === "merge") u.merge = true; if (t.chance(1, 2)) u.acceptRoleChange = true; } }
  if (edit === "swap" && here.length > 1) { const a = users.find((u) => u.new === here[0].id), b = users.find((u) => u.new === here[1].id); if (a && b) { a.new = here[1].id; b.new = here[0].id; if (t.chance(1, 2)) a.acceptRoleChange = b.acceptRoleChange = true; } }
  if (edit === "twice" && users.length) users.push({ ...t.pick(users) });
  if (edit === "otherProject") destination = "c.example.test";
  if (edit === "goneAll") for (const u of users) u.new = GONE;
  for (const u of users) if (u.new && u.new !== GONE && t.chance(1, 6)) u.acceptRoleChange = true;
  const map = { ...draft, status, destination, users }, p = lib.plan(B, dest, { map, destHost: "b.example.test" });
  t.note("edit", edit); t.note("mapping", users.map((u) => [u.old.slice(-4), u.new === GONE ? GONE : u.new && u.new.slice(-4), u.acceptRoleChange, u.merge])); t.note("logins here", here.map((h) => [h.id.slice(-4), h.username, h.role])); t.note("errors", p.errors);
  // every user id the backup holds, found the simple way: any string anywhere that is one of the made-up people's ids
  const known = new Set(people.map((x) => x.id)), written = [...RESTORE_TABLES, ...TRASH_TABLES, ...SNAP_TABLES];
  // (and every login and removed login the backup names, stored anywhere or not: the mapping must cover them all)
  const used = new Set([...allStrings(Object.values(B.tables)).filter((s) => known.has(s)), ...people.filter((x) => x.kind !== "unknown").map((x) => x.id)]);
  const hereBy = new Map(here.map((h) => [h.id, h])), line = new Map(users.map((u) => [u.old, u])), role = new Map(people.filter((x) => x.kind !== "unknown").map((x) => [x.id, x.role]));
  // what the rules say must stop it
  const reasons = [];
  if (status !== "confirmed") reasons.push("not confirmed"); if (destination !== "b.example.test") reasons.push("made for another project");
  if (new Set(users.map((u) => u.old)).size !== users.length) reasons.push("an id twice");
  for (const id of used) { const u = line.get(id); if (!u) { reasons.push("an id with no line"); continue; } if (u.new === GONE) continue; const h = hereBy.get(u.new);
    if (!u.new || !h) reasons.push("not a login here"); else if (!role.has(id) ? u.acceptRoleChange !== true : role.get(id) !== h.role && u.acceptRoleChange !== true) reasons.push("role differs or can't be checked"); }
  for (const h of here) { const into = users.filter((u) => u.new === h.id && used.has(u.old)); if (into.length > 1 && !into.every((u) => u.merge === true)) reasons.push("two people to one login without merge"); }
  if (p.errors.length === 0) {
    t.assert(reasons.length === 0, "the plan is ready though the mapping breaks a rule", () => reasons);
    // ready: then in everything it would write, each id of a person who is someone else here has been replaced
    const stay = new Set([...line.values()].filter((u) => u.new === u.old).map((u) => u.old));
    const left = allStrings(written.map((tb) => p.tables[tb] || [])).filter((s) => known.has(s) && !stay.has(s));
    t.assert(left.length === 0, "the plan is ready, and would write a user id it did not map", () => left.slice(0, 5));
    const targets = allStrings(written.map((tb) => p.tables[tb] || [])).filter((s) => UUID.test(s) && s.startsWith("bbbbbbbb"));
    t.assert(targets.every((s) => hereBy.has(s)), "the plan would write an id that is not a login here", () => targets.filter((s) => !hereBy.has(s)));
  } else {
    // refused: then either a rule is broken, or an id sits where the restore can't map it (said as such)
    t.assert(reasons.length > 0 || p.errors.some((e) => /stored where the restore doesn't know to map/.test(e)), "the plan refuses a mapping that breaks no rule", () => p.errors);
    let threw = null; try { await lib.apply({ from() { throw new Error("a refused plan reached the project"); } }, p, {}); } catch (e) { threw = e; }
    t.assert(threw instanceof RestoreStopped && /^Nothing was written/.test(threw.message), "a refused plan was not stopped before the first request", () => threw && threw.message);
  }
};
await S.prop("mapping: whatever the mapping says, every user id that would be written is mapped to a login here (or dropped as gone), or the plan refuses", mapProp(LIB), { cases: 400, long: 40000 });

/* ---------- the stand-in against the suite's older one: the same restore, over HTTP, leaves the same project ---------- */
{
  const rnd = new P.Tape(P.rng(S.seed)); let bad = null, n = 0;
  for (let i = 0; i < (S.long ? 25 : 4) && !bad; i++) {
    const { sim, people } = genProject(rnd, { noGone: true }), B = await backupOf(sim);
    // what fake-supabase.mjs knows: the tracker's tables (no trash, no snapshots)
    for (const tb of [...TRASH_TABLES, "archived_history", ...SNAP_TABLES]) B.tables[tb] = [];
    const logins = B.tables.profiles, users = logins.map((p) => ({ id: p.id, email: p.username + "@deal-desk.local" })), base = { profiles: logins, deals: [], bankers: [], notes: [], history: [], settings: [] };
    const a = simProject({ users, tables: base }), b = fakeProject({ users, tables: base }), url = await b.start();
    try {
      const sbB = createClient(url, "sb_secret_test", { auth: { persistSession: false, autoRefreshToken: false } });
      for (const [sb] of [[a.sb], [sbB]]) await apply(sb, plan(B, await readDestination(sb, dump), { file: "x.enc" }), { operator: "x", now: () => new Date(T0) });
      const view = (db) => canon(Object.fromEntries(RESTORE_TABLES.map((tb) => [tb, db[tb].map((r) => [r.id, r.doc, r.id === LOG_ID ? "" : r.created_at, r.updated_by]).sort()]))), hist = (db) => canon(db.history.map((h) => [h.tbl, h.record_id, h.op, h.changes, h.changed_by]));
      const wa = a.writes().map((w) => [w.table, w.ids.join()]), wb = b.writeLog().map((w) => [w.table, (w.ids || []).join()]);
      if (view(a.db) !== view(b.db) || hist(a.db) !== hist(b.db) || canon(wa) !== canon(wb)) bad = { case: i, seed: S.seed, tracker: view(a.db) === view(b.db), history: hist(a.db) === hist(b.db), requests: canon(wa) === canon(wb), sim: a.db.settings.find((r) => r.id === LOG_ID), fake: b.db.settings.find((r) => r.id === LOG_ID) };
      n++;
    } finally { await b.close(); }
  }
  S.ok(`the in-process stand-in and fake-supabase.mjs: the same restore leaves the same tracker, history and requests (${n} made-up projects)`, !bad, bad);
}

/* ---------- teeth: the same properties against the scripts broken on purpose ---------- */
{
  const strip = (pl) => ({ ...pl, conflicts: [] });
  await S.caught("teeth: caught when --remove-extra is always on", flagsProp({ ...LIB, apply: (sb, p, o) => apply(sb, p, { ...o, removeExtra: true }) }), { cases: 300 });
  await S.caught("teeth: caught when newer records here are overwritten without the flag", flagsProp({ ...LIB, apply: (sb, p, o) => apply(sb, strip({ ...p, rows: Object.fromEntries(Object.entries(p.rows).map(([k, r]) => [k, { ...r, change: [...r.change, ...r.conflict], conflict: [] }])) }), o) }), { cases: 300 });
  await S.caught("teeth: caught when records in the trash here are written back into the tracker", flagsProp({ ...LIB, plan: (b, dest, o) => plan(b, { ...dest, tables: { ...dest.tables, archived_deals: [], archived_bankers: [], archived_notes: [] } }, o) }), { cases: 400 });
  await S.caught("teeth: caught when a restore forgets the trash", roundTripProp({ ...LIB, plan: (b, dest, o) => { const p = plan(b, dest, o); return { ...p, trash: { ...p.trash, add: [] } }; } }), { cases: 300 });
  await S.caught("teeth: caught when a restore leaves the old ids on deal teams", roundTripProp({ ...LIB, plan: (b, dest, o) => { const p = plan(b, dest, o); for (const r of p.rows.deals.add) { const src = b.tables.deals.find((x) => x.id === r.id); if (src) r.doc.teamIds = src.doc.teamIds; } return p; } }), { cases: 300 });
  await S.caught("teeth: caught when an unconfirmed or incomplete mapping is waved through", mapProp({ ...LIB, plan: (b, dest, o) => { const p = plan(b, dest, o); return { ...p, errors: [] }; } }), { cases: 300 });
  await S.caught("teeth: caught when the backup reads parents before the notes that point at them", dumpProp((sb, tables) => dump(sb, tables, { order: "as listed" }), { strict: true }), { cases: 400 });
  await S.caught("teeth: caught when the backup doesn't read again after the trash moved", dumpProp(async (sb, tables) => { const r = await dump(sb, tables, { attempts: 1 }).catch(() => null); if (r) return r;
    const out = {}, skipped = []; for (const tb of tables) { const { data, error } = await sb.from(tb).select("*").order("id", { ascending: true }).limit(1000); if (error) skipped.push(tb); else out[tb] = data; } return { tables: out, skipped, attempts: 1 }; }, { strict: false }), { cases: 400 });
}
S.done();
