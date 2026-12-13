#!/usr/bin/env node
// Back up the deal desk to an encrypted file on your own computer. Never commit backups or put them on GitHub.
//
//   npm run backup                          writes to ~/Documents/ascot-deal-desk-backups/
//   npm run backup -- --out <folder>        writes somewhere else (not inside this repository folder)
//   npm run backup -- status                how old the newest backup in that folder is; fails (exit 1) when it's
//                                           older than 8 days or there is none. --max-age-days <n>, --out <folder>
//
// Needs SUPABASE_URL and SUPABASE_SECRET_KEY, as for `npm run logins` (status needs neither). Asks for a passphrase
// (12+ characters, typed twice, not shown); a scheduled run reads it from BACKUP_PASSPHRASE instead. Never put the
// passphrase on the command line. Keep it somewhere safe and apart from the backups: without it the file can't be
// opened. What's included and left out: README, section 10 (and COVERAGE in backup-lib.mjs).

import { createClient } from "@supabase/supabase-js";
import { mkdirSync, readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { dump, dumpAuth, counts, checkOutDir, stamp, writeBackup, passphraseFromEnv, cleanUrl, hostOf, backupFiles, looksWhole,
  COVERAGE, CONTENTS_VERSION, DEFAULT_DIR, MIN_PASSPHRASE, TABLES } from "./backup-lib.mjs";
import { askHidden } from "./prompt.mjs";

const args = process.argv.slice(2);
const value = (f) => { const i = args.indexOf(f); return i > -1 ? args[i + 1] : undefined; };
const fail = (m) => { console.error(m); process.exit(1); };
let dir;
try { dir = checkOutDir(value("--out") || DEFAULT_DIR); } catch (e) { fail(e.message); }

if (args[0] === "status") {
  const max = value("--max-age-days") == null ? 8 : Number(value("--max-age-days"));
  if (!Number.isFinite(max) || max <= 0) fail("--max-age-days needs a number of days.");
  const files = existsSync(dir) ? backupFiles(readdirSync(dir)) : [];
  const whole = files.find((f) => looksWhole(readFileSync(join(dir, f.name), "utf8")));
  if (!whole) fail(`No backup found in ${dir}.${files.length ? " (The files there are damaged or incomplete.)" : ""}`);
  const days = (Date.now() - whole.at.getTime()) / 864e5;
  const age = days < 1 ? `${Math.max(0, Math.round(days * 24))} hours` : `${Math.floor(days)} day${Math.floor(days) === 1 ? "" : "s"}`;
  const line = `Newest backup: ${whole.name}, taken ${whole.at.toISOString().slice(0, 16).replace("T", " ")} UTC (${age} ago).`;
  if (days > max) fail(`${line} That's older than ${max} days: make a backup.`);
  console.log(`${line} OK (within ${max} days).`);
  process.exit(0);
}

const url = cleanUrl(process.env.SUPABASE_URL);
const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) fail("Set SUPABASE_URL and SUPABASE_SECRET_KEY first, as for npm run logins.");
let envPass;
try { envPass = passphraseFromEnv(); } catch (e) { fail(e.message); }

const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
console.log("Reading the tracker…");
const { tables, skipped, attempts } = await dump(sb, TABLES).catch((e) => fail(e.message));
if (attempts > 1) console.log(`  (someone moved a record to the trash or restored one while it was reading, so it read everything again: ${attempts} reads)`);
const auth = await dumpAuth(sb);
const c = counts(tables);
console.log(Object.entries(c).map(([t, n]) => `  ${t}: ${n}`).join("\n") + (skipped.length ? `\n  (not set up yet, skipped: ${skipped.join(", ")})` : ""));
console.log(auth ? `  logins known to Supabase Auth: ${auth.length} (ids only)` : "  (couldn't list logins in Supabase Auth; profiles are still backed up)");

let pass = envPass;
if (!pass) {
  pass = await askHidden(`Passphrase for this backup (${MIN_PASSPHRASE}+ characters, not shown): `);
  if (pass.length < MIN_PASSPHRASE) fail(`Use at least ${MIN_PASSPHRASE} characters.`);
  if (await askHidden("Type it again: ") !== pass) fail("The two didn't match. Nothing was saved.");
}

mkdirSync(dir, { recursive: true, mode: 0o700 });
let name = `ascot-deal-desk-${stamp()}.enc`;
for (let i = 2; existsSync(join(dir, name)); i++) name = `ascot-deal-desk-${stamp()}-${i}.enc`;
const payload = { contents: CONTENTS_VERSION, project: url, projectHost: hostOf(url), createdAt: new Date().toISOString(), counts: c, skipped,
  coverage: { backedUp: TABLES, excluded: Object.keys(COVERAGE).filter((t) => !COVERAGE[t].backup) }, auth: auth || [], tables };
let file;
try { file = writeBackup(dir, name, payload, pass); } catch (e) { fail(e.message); }
console.log(`Saved ${file} (checked: it opens with the passphrase and holds every row).\nKeep the passphrase safe and apart from the backups: the file can't be opened without it.`);
process.exit(0);
