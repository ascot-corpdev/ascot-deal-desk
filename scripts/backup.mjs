#!/usr/bin/env node
// Back up the deal desk to an encrypted file on your own computer. Never commit backups or put them on GitHub.
//
//   npm run backup                      writes to ~/Documents/ascot-deal-desk-backups/
//   npm run backup -- --out <folder>    writes somewhere else (not inside this repository folder)
//
// Needs SUPABASE_URL and SUPABASE_SECRET_KEY, as for `npm run logins`. Asks for a passphrase (12+ characters,
// typed twice, not shown). Keep the passphrase somewhere safe: without it the backup can't be opened.
// Saves profiles, deals, bankers, notes, history and settings, and the ids of the logins Supabase Auth holds (never
// an address or password). What's included and left out: README, section 10 (and COVERAGE in backup-lib.mjs).
// After a restore into a new project, logins are recreated with `npm run logins` and mapped (npm run restore).

import { createClient } from "@supabase/supabase-js";
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { encrypt, dump, dumpAuth, counts, checkOutDir, stamp, cleanUrl, hostOf, COVERAGE, CONTENTS_VERSION, DEFAULT_DIR, TABLES } from "./backup-lib.mjs";
import { askHidden } from "./prompt.mjs";

const url = cleanUrl(process.env.SUPABASE_URL);
const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error("Set SUPABASE_URL and SUPABASE_SECRET_KEY first, as for npm run logins."); process.exit(1); }

const i = process.argv.indexOf("--out");
let dir;
try { dir = checkOutDir(i > -1 && process.argv[i + 1] ? process.argv[i + 1] : DEFAULT_DIR); } catch (e) { console.error(e.message); process.exit(1); }

const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
console.log("Reading the tracker…");
const { tables, skipped } = await dump(sb, TABLES).catch((e) => { console.error(e.message); process.exit(1); });
const auth = await dumpAuth(sb);
const c = counts(tables);
console.log(Object.entries(c).map(([t, n]) => `  ${t}: ${n}`).join("\n") + (skipped.length ? `\n  (not set up yet, skipped: ${skipped.join(", ")})` : ""));
console.log(auth ? `  logins known to Supabase Auth: ${auth.length} (ids only)` : "  (couldn't list logins in Supabase Auth; profiles are still backed up)");

const pass = await askHidden("Passphrase for this backup (12+ characters, not shown): ");
if (pass.length < 12) { console.error("Use at least 12 characters."); process.exit(1); }
if (await askHidden("Type it again: ") !== pass) { console.error("The two didn't match. Nothing was saved."); process.exit(1); }

mkdirSync(dir, { recursive: true, mode: 0o700 });
const file = join(dir, `ascot-deal-desk-${stamp()}.enc`);
const payload = { contents: CONTENTS_VERSION, project: url, projectHost: hostOf(url), createdAt: new Date().toISOString(), counts: c, skipped,
  coverage: { backedUp: TABLES, excluded: Object.keys(COVERAGE).filter((t) => !COVERAGE[t].backup) }, auth: auth || [], tables };
writeFileSync(file, encrypt(payload, pass), { mode: 0o600 });
console.log(`Saved ${file}\nKeep the passphrase safe: the file can't be opened without it.`);
process.exit(0);
