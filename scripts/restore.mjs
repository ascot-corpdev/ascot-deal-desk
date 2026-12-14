#!/usr/bin/env node
// Restore a backup made by `npm run backup`. Without --apply it only shows what a restore would do, and writes nothing.
//
//   npm run restore -- <file.enc>                               preview: counts, conflicts, users, what stops it
//   npm run restore -- <file.enc> --draft-map <map.json>        also writes a proposed user mapping to check
//   npm run restore -- <file.enc> --map <map.json>              preview with your confirmed mapping
//   npm run restore -- <file.enc> --map <map.json> --apply      restore (asks you to type "restore" first)
//
// Other options with --apply: --keep-newer or --overwrite-newer (records saved here after the backup was taken),
// --remove-extra (also remove deals, bankers and notes that aren't in the backup; off by default),
// --accept-decision-mismatch (restore decision requests whose status disagrees with their own timeline, as the backup
// holds them; the preview names them; off by default),
// --operator "<your name>" (recorded with the restore), --yes (don't ask to type "restore"; for scripted drills).
//
// Needs SUPABASE_URL and SUPABASE_SECRET_KEY for the project to restore into. The passphrase is asked for (not
// shown), or read from BACKUP_PASSPHRASE; never put it on the command line. Logins (profiles) are never created,
// changed or removed: make them first with `npm run logins`. The change history and each record's original
// "last saved" stamps come back only into a replacement project that has migration 0010 (the preview says). README, section 10.

import { createClient } from "@supabase/supabase-js";
import { readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { userInfo } from "node:os";
import { decrypt, dump, checkOutDir, cleanUrl, hostOf, passphraseFromEnv } from "./backup-lib.mjs";
import { plan, preview, apply, recheck, draftMap, readDestination, RestoreStopped } from "./restore-lib.mjs";
import { ask, askHidden } from "./prompt.mjs";

const args = process.argv.slice(2), VALUED = ["--map", "--draft-map", "--operator"];
const flag = (f) => args.includes(f), value = (f) => { const i = args.indexOf(f); return i > -1 ? args[i + 1] : undefined; };
const file = args.find((a, i) => !a.startsWith("--") && !VALUED.includes(args[i - 1]));
const known = ["--apply", "--yes", "--keep-newer", "--overwrite-newer", "--remove-extra", "--accept-decision-mismatch", ...VALUED];
const fail = (m) => { console.error(m); process.exit(1); };
if (!file) fail("Usage: npm run restore -- <backup file> [--draft-map <file>] [--map <file>] [--apply]");
const odd = args.filter((a) => a.startsWith("--") && !known.includes(a));
if (odd.length) fail(`Unknown option ${odd[0]}. Options: ${known.join(", ")}.`);
for (const f of VALUED) if (flag(f) && (!value(f) || value(f).startsWith("--"))) fail(`${f} needs a value.`);
if (flag("--keep-newer") && flag("--overwrite-newer")) fail("Choose one of --keep-newer and --overwrite-newer.");
const url = cleanUrl(process.env.SUPABASE_URL);
const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) fail("Set SUPABASE_URL and SUPABASE_SECRET_KEY first, as for npm run logins.");

// Everything that can be checked without the database is checked first: the file, the passphrase, the mapping.
let text, b, map = null, draftTo = null;
try { text = readFileSync(file, "utf8"); } catch (e) { fail(`Can't read ${file}: ${e.message}`); }
if (flag("--map")) {
  try { map = JSON.parse(readFileSync(value("--map"), "utf8")); } catch (e) { fail(`Can't read the mapping ${value("--map")}: ${e instanceof SyntaxError ? "it isn't valid JSON" : e.message}. Nothing was written.`); }
}
if (flag("--draft-map")) { try { draftTo = resolve(checkOutDir(dirname(resolve(value("--draft-map")))), basename(value("--draft-map"))); } catch (e) { fail(e.message.replace("Backups", "Mapping files")); } }
let pass;
try { pass = passphraseFromEnv() ?? await askHidden("Backup passphrase: "); } catch (e) { fail(e.message); }
try { b = decrypt(text, pass); } catch (e) { fail(`${e.message} Nothing was written.`); }

const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const destHost = hostOf(url), name = basename(file);
let dest;
try { dest = await readDestination(sb, dump); } catch (e) { fail(`Couldn't read the project to restore into: ${e.message}. Nothing was written.`); }
const p = plan(b, dest, { map, file: name, destHost, acceptDecisionMismatch: flag("--accept-decision-mismatch") });
console.log(preview(p));

if (draftTo) {
  writeFileSync(draftTo, JSON.stringify(draftMap(b, dest, { file: name, destHost }), null, 2) + "\n", { mode: 0o600 });
  console.log(`\nWrote a proposed mapping to ${draftTo}. Check every line, set "status" to "confirmed", then run again with --map ${draftTo}.`);
}
if (!flag("--apply")) { console.log("\nNothing was written (this was a preview). Add --apply to restore."); process.exit(0); }
if (p.errors.length) fail("\nNothing was written: fix the points above, then run again.");
if (p.conflicts.length && !flag("--keep-newer") && !flag("--overwrite-newer")) fail("\nNothing was written: decide about the conflicts above with --keep-newer or --overwrite-newer.");
if (!flag("--yes") && (await ask(`\nType "restore" to write to ${destHost}: `)).trim() !== "restore") { console.log("Nothing was written."); process.exit(0); }

const operator = value("--operator") || (() => { try { return userInfo().username; } catch { return ""; } })();
// Read the project again now, just before writing: if anything was saved here since the preview in a way that changes
// what this restore would write or delete, stop without writing anything (restore-lib.mjs, recheck()).
let fresh;
try { fresh = await recheck(sb, b, p, { map, file: name, destHost, acceptDecisionMismatch: flag("--accept-decision-mismatch") }, { removeExtra: flag("--remove-extra") }); }
catch (e) { fail(e instanceof RestoreStopped ? e.message : `Couldn't read the project again before writing: ${e.message}. Nothing was written.`); }
console.log("Restoring…");
try {
  const { done, removed } = await apply(sb, fresh, { keepNewer: flag("--keep-newer"), overwriteNewer: flag("--overwrite-newer"), removeExtra: flag("--remove-extra"), operator, say: (s) => console.log(s) });
  console.log("Restored: " + (Object.entries(done).map(([t, n]) => `${t} ${n}`).join(", ") || "nothing needed writing") + (Object.keys(removed).length ? `; removed: ${Object.entries(removed).map(([t, n]) => `${t} ${n}`).join(", ")}` : "") + ".");
} catch (e) { fail(e instanceof RestoreStopped ? e.message : `Stopped: ${e.message}. Run the same command again to finish; rows already restored will show as unchanged.`); }

// Check: read the project again; nothing from the backup should be left to add or change.
let reread;
try { reread = await readDestination(sb, dump); } catch (e) { fail(`The restore finished, but reading the project back to check it failed: ${e.message}. Run the same command again: it writes nothing more if everything is there, and checks again.`); }
const again = plan(b, reread, { map, file: name, destHost, acceptDecisionMismatch: flag("--accept-decision-mismatch") });
const left = Object.entries(again.rows).map(([t, r]) => [t, r.add.length + r.change.length + (flag("--overwrite-newer") ? r.conflict.length : 0)]).filter(([, n]) => n);
if (again.historyAdd.length) left.push(["history", again.historyAdd.length]);
if (again.trashHist.length) left.push(["history of records in the trash", again.trashHist.length]);
if (left.length) fail(`Check failed: still different from the backup: ${left.map(([t, n]) => `${t} ${n}`).join(", ")}. Run the same command again.`);
console.log(again.provenance.keep
  ? "Check: read back, every restored record and history row matches the backup. Records keep their original last-saved time and person; the history rows are marked as restored; restore_runs records this restore."
  : `Check: read back, every restored record matches the backup. The database logged these writes in the change history with no person (shown as "Someone"); ${again.provenance.available ? "restore_runs" : "settings row restore_log"} records this restore.`);
console.log("Next: sign in as each role and compare the counts above with the tracker (README, recovery drill).");
process.exit(0);
