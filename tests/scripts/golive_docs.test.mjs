// The written instructions for going live with 0010 to 0013, checked against the files they describe (no database:
// tests/db/golive*.test.mjs run them). The README's go-live checklist (section 5f) names the files that exist, in the
// order they must run, with the steps a rehearsal found missing (git pull before the local commands, a reload after
// the migrations, the weekly email step only where it is set up); every migration header's rollback can be copied as
// it is, and none of them tells the owner to paste a note; the weekly backup's page in the README says what
// .github/workflows/backup.yml really does; the recovery drill doesn't call 0010 the last file.
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { encrypt, decrypt, passphraseFromEnv, MIN_PASSPHRASE } from "../../scripts/backup-lib.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("FAIL " + n + "  " + JSON.stringify(x ?? null).slice(0, 900)); } };
const readme = readFileSync(join(ROOT, "README.md"), "utf8");
const MIG = join(ROOT, "supabase", "migrations"), files = readdirSync(MIG).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort();
const section = (from, to) => { const a = readme.indexOf(from), b = readme.indexOf(to, a + 1); return a < 0 ? "" : readme.slice(a, b < 0 ? undefined : b); };

// ---------- the checklist ----------
const s5e = section("### 5f. Go-live checklist for migrations 0010 to 0014, 0017 and 0018", "\n### 6. ");
ok("README has one go-live checklist (section 5f), after the decision requests (5e)", s5e.length > 3000 && (readme.match(/### 5f\. /g) || []).length === 1 && (readme.match(/### 5e\. /g) || []).length === 1 && readme.indexOf("### 5e. ") < readme.indexOf("### 5f. "));
const steps = [...s5e.matchAll(/^(\d+)\. \*\*([^\n]*)/gm)].map((m) => ({ n: +m[1], text: m[2] }));
ok("its steps are numbered 1 to 20 with no gap", steps.length === 20 && steps.every((s, i) => s.n === i + 1), steps.map((s) => s.n));
const at = (re) => steps.findIndex((s) => re.test(s.text)) + 1;
const order = { merge: at(/^Merge/), pull: at(/^Bring the folder on your computer up to date/), reload1: at(/^Ask everyone to reload the tracker\*\*/), backup1: at(/^Back up\./), status: at(/^Run the status check/),
  f10: at(/0010_restore_provenance\.sql/), f11: at(/0011_permission_hardening\.sql/), f12: at(/0012_archive\.sql/), f13: at(/0013_snapshots\.sql/), reload2: at(/^Ask everyone to reload the tracker again/), backup2: at(/^Back up again/), digest: at(/^Only if the weekly email is set up/) };
ok("order: merge, git pull, reload, back up, status check, 0010, 0011, 0012, 0013, reload again, back up again, the weekly email's function", Object.values(order).every((v) => v > 0) && Object.values(order).every((v, i, a) => i === 0 || v > a[i - 1]), order);
ok("the files it names are the files in supabase/migrations/ from 0010 on, each with its own step, 0013, 0014, 0017 and 0018 last (Release 2's order; a new migration must be added to the checklist)", JSON.stringify(files.filter((f) => f >= "0010")) === JSON.stringify(["0010_restore_provenance.sql", "0011_permission_hardening.sql", "0012_archive.sql", "0013_snapshots.sql", "0014_decisions.sql", "0017_trash_fixes.sql", "0018_review_reads_trash.sql"]) && at(/0013_snapshots\.sql/) < at(/0014_decisions\.sql/) && at(/0014_decisions\.sql/) < at(/0017_trash_fixes\.sql/) && at(/0017_trash_fixes\.sql/) < at(/0018_review_reads_trash\.sql/) && files.filter((f) => f >= "0010").every((f) => s5e.includes("`supabase/migrations/" + f + "`")), files.filter((f) => f >= "0010"));
ok("git pull comes before npm run backup and before the function is redeployed (both run from the folder on the owner's computer)", /```bash\n\s*git pull\n/.test(s5e) && s5e.indexOf("git pull") < s5e.indexOf("npm run backup") && s5e.indexOf("npm run backup") < s5e.indexOf("supabase functions deploy digest"));
ok("the reload after the migrations says why (a tab opened before 0012 shows the trash only once reloaded, though it no longer deletes for good)", /Ask everyone to reload the tracker again\.\*\* A tab of the new page that was open before step 11 looks for the trash before it deletes anything for good and moves the record there instead, but it shows the trash and Move to trash only once it is reloaded\./.test(s5e));
ok("the weekly email step is only for those who set it up", /Only if the weekly email is set up\*\* \(section 6\)/.test(s5e) && /If you never set the weekly email up, skip this step\./.test(s5e));
ok("it says what a successful paste looks like, that no error is not proof, and to run the status check after every file", /\*\*It worked\*\*/.test(s5e) && /a paste cut short at the end also shows no error, and changes nothing/.test(s5e) && /run the status check after every file/.test(s5e));
ok("it says what each error means and what to do: 0012 too early, a deadlock, an incomplete paste", ["Run supabase/migrations/0010_restore_provenance.sql (and 0011) before 0012_archive.sql.", "deadlock detected", "syntax error"].every((w) => s5e.includes(w)) && /nothing was changed: each of these files applies whole or not at all/.test(s5e));
ok("it says to pick a quiet time", /Pick a quiet time/.test(s5e));
const sql = (/```sql\n([\s\S]*?)\n```/.exec(s5e) || [])[1] || "";
ok("the status check is one statement that only reads, and has a row for each file (0010 to 0014, 0017 and 0018)", /^-- deal desk: which of 0010 to 0013, 0014, 0017 and 0018, are in place/.test(sql) && (sql.replace(/^--.*$/gm, "").match(/;/g) || []).length === 1 && sql.trim().endsWith(";") && ["'0010 ", "'0011 ", "'0012 ", "'0013 ", "'0014 ", "'0017 ", "'0018 "].every((w) => sql.includes(w))
  && !/\b(insert|update|delete|drop|alter|create|grant|revoke|truncate|commit|begin)\b/i.test(sql.replace(/'[^']*'/g, "''").replace(/^--.*$/gm, "")), sql.slice(0, 200));
ok("how to go back: the page, then each file newest first, with what is lost and which lines to copy", /\*\*How to go back\*\*/.test(s5e) && /`-- ROLLBACK BEGIN`/.test(s5e) && /`-- ROLLBACK END`/.test(s5e) && s5e.indexOf("| 0013 |") < s5e.indexOf("| 0012 |") && s5e.indexOf("| 0012 |") < s5e.indexOf("| 0011 |") && s5e.indexOf("| 0011 |") < s5e.indexOf("| 0010 |") && /Every weekly snapshot and baseline/.test(s5e));
ok("no em dash or en dash in the checklist", !/[–—]/.test(s5e));
ok("sections 5b, 5c and 5d send the owner to the status check, and no longer to a note in a file", ["### 5b.", "### 5c.", "### 5d."].every((h) => /status check in section 5f/.test(section(h, "\n### "))) && !/paste the query under "Verify" at the top of the file into/.test(readme) && !/Check each with the query at the top of its file/.test(readme));
const s5c = section("### 5c.", "\n### 5d.");
ok("section 5c gives the order before it says to run anything, and 0012 is not the first file named to run", s5c.indexOf("**In this order**") > 0 && s5c.indexOf("Don't start with that file") > 0 && s5c.indexOf("Don't start with that file") < s5c.indexOf("**In this order**") && !/Then, in the \*\*SQL editor\*\*, run `supabase\/migrations\/0012_archive\.sql` once/.test(s5c));
const parts = section("## How it fits together", "\n## Setup");
ok("the table of parts has a row for every migration file", files.every((f) => parts.includes("`supabase/migrations/" + f + "`")), files.filter((f) => !parts.includes("`supabase/migrations/" + f + "`")));

// ---------- the four headers ----------
for (const f of files.filter((x) => x >= "0010")) {
  const text = readFileSync(join(MIG, f), "utf8"), head = text.slice(0, text.indexOf("-- One transaction: the whole file applies"));
  const a = head.indexOf("/*\n-- ROLLBACK BEGIN\n"), b = head.indexOf("-- ROLLBACK END\n*/\n");
  const block = head.slice(a + 3, b + "-- ROLLBACK END\n".length);
  ok(`${f}: its rollback is one block comment around the lines from ROLLBACK BEGIN to ROLLBACK END, so those lines are copied as they are (none starts with two dashes but the markers and real comments)`, a > 0 && b > a && /^-- ROLLBACK BEGIN\nbegin;\n/.test(block) && /\ncommit;\n-- ROLLBACK END\n$/.test(block) && !block.includes("/*") && !block.includes("*/"), block.slice(0, 80));
  const prose = head.split("\n").filter((l) => l.startsWith("--")).join("\n");
  ok(`${f}: the notes never write the two block-comment marks themselves (a stray one would swallow or cut the file for the tools that read it)`, !prose.includes("/*") && !prose.includes("*/"));
  ok(`${f}: the header says which lines to copy, what is lost, and how to tell it worked`, /copy the lines from ROLLBACK BEGIN to ROLLBACK END/.test(prose) && /(Nothing is lost|What is lost|No deal, banker, note or history row is lost)/.test(prose) && /It worked when the editor shows no error/.test(prose), null);
  ok(`${f}: the header sends the owner to the checklist's one query for the check`, /README's go-live checklist \(section 5f\)/.test(prose));
}
const h10 = readFileSync(join(MIG, "0010_restore_provenance.sql"), "utf8");
ok("0010's header: its check is one query (no expected answers written after the statements), and it says what a restore does after its rollback (it still works, without keeping history)", !/;\s+->/.test(h10.slice(0, h10.indexOf("-- One transaction"))) && /AFTER THIS ROLLBACK `npm run restore` still works/.test(h10) && !/\(optional; run after 0001 to 0009\)/.test(h10));
ok("0012's header says to reload after running it", /AFTER YOU RUN IT: ask everyone to reload the tracker/.test(readFileSync(join(MIG, "0012_archive.sql"), "utf8")));

// ---------- the weekly backup on GitHub (README section 10, route B) against the workflow ----------
const y = readFileSync(join(ROOT, ".github/workflows/backup.yml"), "utf8"), routeB = section("**B. On GitHub", "#### Restore");
const name = /^name: (.*)$/m.exec(y)[1], secrets = [...new Set([...y.matchAll(/secrets\.([A-Z_]+)/g)].map((m) => m[1]))].sort();
ok("the two secret names in the README are exactly the ones the workflow reads", JSON.stringify(secrets) === JSON.stringify(["BACKUP_PASSPHRASE", "BACKUP_SUPABASE_SECRET_KEY"]) && secrets.every((s) => routeB.includes("`" + s + "`")), secrets);
ok("the README gives the workflow's name as GitHub lists it", routeB.includes(`**Actions > ${name} > a run > Artifacts**`), name);
ok("'does nothing (and shows green) until you add two repository secrets': the gate needs both, and every later step needs the gate", /if \[ "\$HAS_KEY" != "true" \] \|\| \[ "\$HAS_PASS" != "true" \]; then[\s\S]*?exit 0/.test(y) && y.split(/\n      - /).slice(2).every((s) => s.includes("if: steps.on.outputs.ready == 'true'")) && /does nothing \(and shows green\) until you add two repository secrets/.test(routeB));
ok("'every Sunday', 'for 35 days', the SUPABASE_URL variable, the artifact's name: as in the workflow", /cron: "\d+ \d+ \* \* 0"/.test(y) && /runs every Sunday/.test(routeB) && /retention-days: 35/.test(y) && /for 35 days/.test(routeB) && /vars\.SUPABASE_URL/.test(y) && /name: deal-desk-backup-\$\{\{ github\.run_number \}\}/.test(y) && routeB.includes("`deal-desk-backup-`"));
ok("the README says how to tell it is on (a run that worked has an artifact; a green run without one did nothing)", /A green run with no artifact did nothing \(its log says "Backups are off"\)/.test(routeB) && y.includes("Backups are off"));
ok(`the passphrase rule: ${MIN_PASSPHRASE}+ characters in the README, enforced by the script (a shorter one fails the run; an empty one counts as not set)`, routeB.includes(`\`BACKUP_PASSPHRASE\` (${MIN_PASSPHRASE}+ characters)`) && (() => { try { passphraseFromEnv({ BACKUP_PASSPHRASE: "x".repeat(MIN_PASSPHRASE - 1) }); return false; } catch (e) { return /shorter than/.test(e.message); } })() && passphraseFromEnv({ BACKUP_PASSPHRASE: "" }) === null && passphraseFromEnv({ BACKUP_PASSPHRASE: "x".repeat(MIN_PASSPHRASE) }) !== null);
ok("'used exactly as saved, spaces included': a file made with a space after the passphrase does not open without it", /used exactly as saved, spaces included/.test(routeB) && (() => { const f = encrypt({ tables: {} }, "twelve characters "); try { decrypt(f, "twelve characters"); return false; } catch (e) { return /Wrong passphrase/.test(e.message) && !!decrypt(f, "twelve characters "); } })());

// ---------- the recovery drill ----------
const drill = section("#### Recovery drill", "\n### 11.");
ok("the drill says to run every file to the last one in the folder, and doesn't call 0010 the last", /from 0001 to the last one in the folder/.test(drill) && !/The last, `0010_restore_provenance\.sql`/.test(drill) && /`0012_archive\.sql` and `0013_snapshots\.sql` are needed when the backup holds records in the trash or weekly snapshots/.test(drill));
ok("the restore notes say what happens after 0010 is rolled back", /\*\*After 0010 has been rolled back\*\*/.test(section("#### Restore", "#### Where user ids are stored")));

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
