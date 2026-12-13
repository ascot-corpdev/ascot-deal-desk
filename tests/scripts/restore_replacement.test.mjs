// Restoring a backup into a replacement Supabase project whose logins have the same usernames but different user ids
// (as `npm run logins -- seed` makes them), and restoring in place after a login's role changed. Runs the real
// `npm run backup` and `npm run restore` against stand-ins for two Supabase projects on this machine (no live call).
// Every name, company, address and id is made up (tests/scripts/synthetic-project.mjs).
import { spawn } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { fakeProject } from "./fake-supabase.mjs";
import { A, B, projectA, projectBLogins } from "./synthetic-project.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("FAIL " + n + "  " + JSON.stringify(x ?? null).slice(0, 1500)); } };
const PASS = "a long synthetic passphrase";

const cli = (script, url, args, input, env = {}) => new Promise((res) => {
  const p = spawn(process.execPath, [join(ROOT, "scripts", script), ...args], { env: { PATH: process.env.PATH, HOME: process.env.HOME, SUPABASE_URL: url, SUPABASE_SECRET_KEY: "sb_secret_test", ...env } });
  let so = "", se = ""; p.stdout.on("data", (c) => (so += c)); p.stderr.on("data", (c) => (se += c));
  const lines = input.slice(); const feed = setInterval(() => { if (lines.length) p.stdin.write(lines.shift() + "\n"); }, 300);
  p.on("close", (code) => { clearInterval(feed); res({ code, so, se }); });
});
const authUsers = (profiles) => profiles.map((p) => ({ id: p.id, email: p.username + "@deal-desk.local", app_metadata: { provider: "email" } }));
const allStrings = (x, out = []) => { if (typeof x === "string") out.push(x); else if (x && typeof x === "object") for (const v of Object.values(x)) allStrings(v, out); return out; };

// ---- project A, backed up with npm run backup
const a = projectA();
const src = fakeProject({ users: authUsers(a.profiles), tables: a });
const srcUrl = await src.start();
const out = mkdtempSync(join(tmpdir(), "dd-restore-"));
let r = await cli("backup.mjs", srcUrl, ["--out", out], [PASS, PASS]);
const file = join(out, readdirSync(out).find((f) => f.endsWith(".enc")));
ok("backup of project A", r.code === 0, r.se);

// ---- replacement project B: same usernames, new ids, the tracker tables empty
const bLogins = projectBLogins();
const dst = fakeProject({ users: authUsers(bLogins), tables: { profiles: bLogins, deals: [], bankers: [], notes: [], history: [], settings: [] } });
const dstUrl = await dst.start();
r = await cli("restore.mjs", dstUrl, [file], [PASS, "restore"]);
const d1 = dst.db.deals.find((d) => d.id === "d1"), n2 = dst.db.notes.find((n) => n.id === "n2"), wl = dst.db.settings.find((s) => s.id === "watchlist");
ok("replacement: the restore finishes without a failed table", r.code === 0 && !/failed/i.test(r.se), r.se);
ok("replacement: every deal, banker, note and setting is there", dst.db.deals.length === 3 && dst.db.bankers.length === 1 && dst.db.notes.length === 5 && dst.db.settings.length === 4,
  { deals: dst.db.deals.length, bankers: dst.db.bankers.length, notes: dst.db.notes.length, settings: dst.db.settings.length });
ok("replacement: team assignments point at project B's logins", JSON.stringify(d1?.doc.teamIds) === JSON.stringify([B.cd1, B.cd2]), d1?.doc.teamIds);
ok("replacement: a CEO question is still the CEO's", n2?.doc.authorId === B.ceo, n2?.doc);
ok("replacement: watchlist followers point at project B's logins", JSON.stringify(wl?.doc.items[0].fol) === JSON.stringify([B.cd1, B.cd2]), wl?.doc.items?.[0]);
ok("replacement: no project A user id is left anywhere in project B", !allStrings({ deals: dst.db.deals, bankers: dst.db.bankers, notes: dst.db.notes, settings: dst.db.settings }).some((s) => Object.values(A).includes(s)));
ok("replacement: project B's logins and roles are untouched", JSON.stringify(dst.db.profiles) === JSON.stringify(bLogins), dst.db.profiles);
await dst.close();

// ---- in place: after the backup, the owner moved corpdev2 to the CEO role. Restoring must not quietly undo that.
src.db.profiles.find((p) => p.id === A.cd2).role = "ceo";
r = await cli("restore.mjs", srcUrl, [file], [PASS, "restore"]);
ok("in place: a login's role is not changed by a restore", src.db.profiles.find((p) => p.id === A.cd2).role === "ceo", src.db.profiles);
await src.close();

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
