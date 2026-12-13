// .github/workflows/backup.yml: off until the owner adds both secrets (and then green, doing nothing), never prints a
// secret, keeps only the encrypted file for a limited time, and fails visibly. Runs the workflow's own gate script
// with bash under each combination of settings; nothing is sent to GitHub.
import { readFileSync, mkdtempSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("FAIL " + n + "  " + JSON.stringify(x ?? null).slice(0, 800)); } };
const y = readFileSync(join(ROOT, ".github/workflows/backup.yml"), "utf8");

// The gate step's script, exactly as written in the workflow.
const gate = /- name: Check backups are switched on[\s\S]*?run: \|\n([\s\S]*?)\n\n/.exec(y)[1].split("\n").map((l) => l.replace(/^ {10}/, "")).join("\n");
const runGate = (env) => {
  const out = join(mkdtempSync(join(tmpdir(), "dd-gate-")), "out");
  const r = spawnSync("bash", ["-e", "-c", gate], { encoding: "utf8", env: { PATH: process.env.PATH, GITHUB_OUTPUT: out, ...env } });
  let o = ""; try { o = readFileSync(out, "utf8"); } catch {}
  return { code: r.status, text: r.stdout + r.stderr, out: o };
};
let r = runGate({ HAS_KEY: "false", HAS_PASS: "false", SUPABASE_URL: "" });
ok("no secrets: says backups are off, does nothing, and finishes green", r.code === 0 && r.out.trim() === "ready=false" && r.text.includes("Backups are off"), r);
r = runGate({ HAS_KEY: "true", HAS_PASS: "false", SUPABASE_URL: "https://x.example.test" });
ok("only the key: still off", r.code === 0 && r.out.trim() === "ready=false", r);
r = runGate({ HAS_KEY: "false", HAS_PASS: "true", SUPABASE_URL: "https://x.example.test" });
ok("only the passphrase: still off", r.code === 0 && r.out.trim() === "ready=false", r);
r = runGate({ HAS_KEY: "true", HAS_PASS: "true", SUPABASE_URL: "" });
ok("both secrets but no SUPABASE_URL: red, and says what to add", r.code === 1 && r.text.includes("::error::Add the repository variable SUPABASE_URL"), r);
r = runGate({ HAS_KEY: "true", HAS_PASS: "true", SUPABASE_URL: "https://x.example.test" });
ok("both secrets and the URL: on", r.code === 0 && r.out.trim() === "ready=true", r);

ok("the gate sees only whether each secret is set, never its value", /HAS_KEY: \$\{\{ secrets\.BACKUP_SUPABASE_SECRET_KEY != '' \}\}/.test(y) && /HAS_PASS: \$\{\{ secrets\.BACKUP_PASSPHRASE != '' \}\}/.test(y));
const steps = y.split(/\n      - /).slice(2);
ok("every step after the gate runs only when it's on", steps.length === 6 && steps.every((s) => s.includes("if: steps.on.outputs.ready == 'true'")), steps.length);
ok("secrets are passed only to the backup step, as environment variables", (y.match(/secrets\.BACKUP_SUPABASE_SECRET_KEY \}\}/g) || []).length === 1 && (y.match(/secrets\.BACKUP_PASSPHRASE \}\}/g) || []).length === 1 && /- name: Back up\n[\s\S]*?SUPABASE_SECRET_KEY: \$\{\{ secrets\.BACKUP_SUPABASE_SECRET_KEY \}\}\n\s+BACKUP_PASSPHRASE: \$\{\{ secrets\.BACKUP_PASSPHRASE \}\}/.test(y));
ok("nothing echoes, cats or uploads anything but the encrypted file", !/echo[^\n]*\$(SUPABASE_SECRET_KEY|BACKUP_PASSPHRASE)|set -x|cat /.test(y) && /path: \$\{\{ runner\.temp \}\}\/deal-desk-backup\/\*\.enc/.test(y) && /if-no-files-found: error/.test(y));
ok("the file is kept 35 days, and written outside the checkout", /retention-days: 35/.test(y) && /--out "\$RUNNER_TEMP\/deal-desk-backup"/.test(y));
ok("a fresh backup is checked with backup status before it's kept", /backup\.mjs status --out "\$RUNNER_TEMP\/deal-desk-backup" --max-age-days 1/.test(y));
ok("read-only permissions, one run at a time, a time limit", /permissions:\n  contents: read\n/.test(y) && /cancel-in-progress: false/.test(y) && /timeout-minutes: 15/.test(y));
ok("no schedule is active as committed: the weekly one is there but commented out, and it runs by hand", /^  # schedule:\n  #   - cron: "23 4 \* \* 0"/m.test(y) && !/^\s*schedule:/m.test(y) && !/^\s*- cron:/m.test(y) && /^  workflow_dispatch:/m.test(y));
ok("says plainly who can download artifacts", y.includes("anyone signed in to GitHub"));
ok("actions pinned to the major versions the other workflows use", /actions\/checkout@v5/.test(y) && /actions\/upload-artifact@v4/.test(y) && /actions\/setup-node@v4/.test(y));

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
