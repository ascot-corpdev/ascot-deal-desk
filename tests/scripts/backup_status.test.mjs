// npm run backup for scheduled runs: the passphrase from BACKUP_PASSPHRASE (never the command line), a file that's
// either whole or not there, a failure that says so and exits non-zero, and `npm run backup -- status`, which reports
// the age of the newest whole backup and fails when it's too old. Against a stand-in Supabase project on this machine.
import { spawn } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { fakeProject } from "./fake-supabase.mjs";
import { projectA } from "./synthetic-project.mjs";
import { decrypt, encrypt, stamp, writeBackup, backupFiles } from "../../scripts/backup-lib.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("FAIL " + n + "  " + JSON.stringify(x ?? null).slice(0, 800)); } };
const run = (args, env = {}, input = "") => new Promise((res) => {
  const p = spawn(process.execPath, [join(ROOT, "scripts/backup.mjs"), ...args], { env: { PATH: process.env.PATH, HOME: process.env.HOME, ...env } });
  let so = "", se = ""; p.stdout.on("data", (c) => (so += c)); p.stderr.on("data", (c) => (se += c));
  p.stdin.end(input); p.on("close", (code) => res({ code, so, se }));
});
const SECRET = "a scheduled-run passphrase";

// ---- a scheduled run: passphrase from BACKUP_PASSPHRASE, no questions
const a = projectA();
const proj = fakeProject({ users: a.profiles.map((p) => ({ id: p.id, email: p.username + "@deal-desk.local" })), tables: a });
const url = await proj.start(), out = mkdtempSync(join(tmpdir(), "dd-status-"));
let r = await run(["--out", out], { SUPABASE_URL: url, SUPABASE_SECRET_KEY: "sb_secret_test", BACKUP_PASSPHRASE: SECRET });
const files = readdirSync(out);
ok("BACKUP_PASSPHRASE: backs up without asking, the file opens with it", r.code === 0 && files.length === 1 && decrypt(readFileSync(join(out, files[0]), "utf8"), SECRET).tables.deals.length === 3 && !/Passphrase for this backup/.test(r.so), [r.so, r.se, files]);
ok("the passphrase and the key never appear in the output", !(r.so + r.se).includes(SECRET) && !(r.so + r.se).includes("sb_secret_test"));
ok("the output has counts, never deal content", r.so.includes("deals: 3") && !/Harbor|Calloway|Ann Lee|example\.test/.test(r.so), r.so);
ok("says it checked the saved file", r.so.includes("checked: it opens with the passphrase and holds every row"), r.so);
r = await run(["--out", out], { SUPABASE_URL: url, SUPABASE_SECRET_KEY: "sb_secret_test", BACKUP_PASSPHRASE: SECRET });
ok("two backups in the same minute don't overwrite each other", r.code === 0 && readdirSync(out).length === 2 && readdirSync(out).some((f) => /-2\.enc$/.test(f)), readdirSync(out));
const n0 = proj.state.log.length;
r = await run(["--out", out], { SUPABASE_URL: url, SUPABASE_SECRET_KEY: "sb_secret_test", BACKUP_PASSPHRASE: "too short" });
ok("a short BACKUP_PASSPHRASE is refused before connecting", r.code === 1 && r.se.includes("shorter than 12 characters") && proj.state.log.length === n0 && readdirSync(out).length === 2, r.se);
r = await run(["--out", out], { SUPABASE_URL: url, SUPABASE_SECRET_KEY: "sb_secret_wrong", BACKUP_PASSPHRASE: SECRET });
ok("a failed backup says so (on its first read, now the trash's entries), exits non-zero and leaves no file", r.code === 1 && /Couldn't read [a-z_]+: Invalid API key/.test(r.se) && readdirSync(out).length === 2, r.se);
await proj.close();

// ---- writeBackup: whole or nothing
const tmp = mkdtempSync(join(tmpdir(), "dd-write-"));
writeBackup(tmp, "ascot-deal-desk-2026-12-01-0100.enc", { tables: { deals: [{ id: "d1", doc: {} }] } }, SECRET);
ok("writeBackup: the file, and no partial file left", JSON.stringify(readdirSync(tmp)) === '["ascot-deal-desk-2026-12-01-0100.enc"]');
let err = null; try { writeBackup(join(tmp, "no", "such", "folder"), "x.enc", { tables: {} }, SECRET); } catch (e) { err = e.message; }
ok("writeBackup: a failure says so and leaves nothing behind", /^Couldn't save the backup/.test(err) && !existsSync(join(tmp, "no")), err);

// ---- npm run backup -- status (no Supabase key or passphrase needed)
const dir = mkdtempSync(join(tmpdir(), "dd-ages-")), ago = (days) => new Date(Date.now() - days * 864e5);
const put = (days, body) => { const n = `ascot-deal-desk-${stamp(ago(days))}.enc`; writeFileSync(join(dir, n), body ?? encrypt({ tables: {} }, SECRET)); return n; };
r = await run(["status", "--out", join(dir, "empty")]);
ok("status: no backups yet fails", r.code === 1 && r.se.startsWith("No backup found in"), r.se);
put(20); put(10);
r = await run(["status", "--out", dir]);
ok("status: newest is 10 days old, over the default 8: fails and says so", r.code === 1 && /Newest backup: ascot-deal-desk-.*\(10 days ago\)\. That's older than 8 days: make a backup\./.test(r.se), r.se);
r = await run(["status", "--out", dir, "--max-age-days", "14"]);
ok("status --max-age-days 14: OK", r.code === 0 && /\(10 days ago\)\. OK \(within 14 days\)\./.test(r.so), r.so);
const fresh = put(0.25);
r = await run(["status", "--out", dir]);
ok("status: a backup from 6 hours ago is OK", r.code === 0 && r.so.includes(fresh) && /\(6 hours ago\)/.test(r.so), r.so);
put(0.1, "{\"format\":\"ascot-deal-desk-backup\",\"v\":1,\"salt\":");
writeFileSync(join(dir, `ascot-deal-desk-${stamp()}.enc.partial`), "partial");
r = await run(["status", "--out", dir]);
ok("status: a cut-short newest file and a .partial file don't count", r.code === 0 && r.so.includes(fresh), r.so);
mkdirSync(join(dir, "only-broken")); writeFileSync(join(dir, "only-broken", `ascot-deal-desk-${stamp()}.enc`), "{");
r = await run(["status", "--out", join(dir, "only-broken")]);
ok("status: only damaged files: fails, and says why", r.code === 1 && r.se.includes("damaged or incomplete"), r.se);
r = await run(["status", "--out", dir, "--max-age-days", "soon"]);
ok("status: a bad --max-age-days is refused", r.code === 1 && r.se.includes("--max-age-days needs a number"));
r = await run(["status", "--out", ROOT]);
ok("status: a folder inside the repository is refused, as for backups", r.code === 1 && r.se.includes("can't go inside the repository folder"));
ok("backupFiles: newest first by the time in the name, other files ignored", JSON.stringify(backupFiles(["notes.txt", "ascot-deal-desk-2026-01-02-0300.enc", "ascot-deal-desk-2026-01-02-0300-2.enc", "ascot-deal-desk-2025-12-31-2359.enc", "ascot-deal-desk-2026-01-05-0000.enc.partial"]).map((f) => f.name))
  === JSON.stringify(["ascot-deal-desk-2026-01-02-0300-2.enc", "ascot-deal-desk-2026-01-02-0300.enc", "ascot-deal-desk-2025-12-31-2359.enc"]));

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
