// scripts/worker-stamp.mjs: the version stamp wrangler writes before every `npx wrangler deploy` (wrangler.toml,
// [build]), so the Cloudflare copy's account menu can say which commit it runs. Run for real in throwaway git
// checkouts made here (a clean one, one with uncommitted changes, another branch, a detached one, no checkout, no
// git), and wrangler.toml, .gitignore and web/.assetsignore read as written. Nothing is deployed.
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, copyFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync, execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { buildInfo } from "../../worker/index.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("FAIL " + n + "  " + JSON.stringify(x ?? null).slice(0, 800)); } };

// ---- the settings that make wrangler run it, and keep its file out of git but in the upload
const toml = readFileSync(join(ROOT, "wrangler.toml"), "utf8");
ok("wrangler.toml: the stamp runs before every deploy, from the repository root", /^\[build\]\ncommand = "node scripts\/worker-stamp\.mjs"\nwatch_dir = "worker"$/m.test(toml), toml.slice(-400));
ok("wrangler.toml: the deploy is still plain (no vars written into the file, nothing else added to the build)", !/^\[vars\]/m.test(toml) && (toml.match(/^command = /gm) || []).length === 1);
const gi = readFileSync(join(ROOT, ".gitignore"), "utf8").split("\n").map((l) => l.trim());
ok(".gitignore: the stamp is never committed", gi.includes("web/worker-build.json"));
const ai = readFileSync(join(ROOT, "web/.assetsignore"), "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
ok("web/.assetsignore: the stamp is uploaded with the files (only config.js and the ignore file are left out)", JSON.stringify(ai) === '["config.js",".assetsignore"]', ai);

// ---- the script, for real, in throwaway checkouts
const GIT_ENV = { GIT_AUTHOR_NAME: "Made Up", GIT_AUTHOR_EMAIL: "made.up@example.test", GIT_COMMITTER_NAME: "Made Up", GIT_COMMITTER_EMAIL: "made.up@example.test", GIT_CONFIG_NOSYSTEM: "1", HOME: tmpdir() };
const checkout = ({ git = true } = {}) => {
  const d = mkdtempSync(join(tmpdir(), "dd-stamp-"));
  mkdirSync(join(d, "scripts")); mkdirSync(join(d, "web")); mkdirSync(join(d, "worker"));
  copyFileSync(join(ROOT, "scripts/worker-stamp.mjs"), join(d, "scripts/worker-stamp.mjs"));
  writeFileSync(join(d, "web/index.html"), "<!doctype html>\n"); writeFileSync(join(d, "worker/index.js"), "export default {};\n");
  writeFileSync(join(d, ".gitignore"), "web/worker-build.json\n"); writeFileSync(join(d, "wrangler.toml"), 'name = "x"\n');
  if (git) { const g = (...a) => execFileSync("git", a, { cwd: d, env: { ...process.env, ...GIT_ENV }, stdio: "ignore" });
    g("init", "-q", "-b", "main"); g("add", "-A"); g("commit", "-q", "-m", "one"); }
  return d;
};
const head = (d) => execFileSync("git", ["rev-parse", "HEAD"], { cwd: d, encoding: "utf8" }).trim();
const run = (d, env = {}) => {
  const r = spawnSync(process.execPath, [join(d, "scripts/worker-stamp.mjs")], { cwd: d, encoding: "utf8", env: { PATH: process.env.PATH, GIT_CEILING_DIRECTORIES: dirname(d), ...GIT_ENV, ...env } });
  let stamp = null; try { stamp = JSON.parse(readFileSync(join(d, "web/worker-build.json"), "utf8")); } catch { /* none */ }
  return { code: r.status, text: r.stdout + r.stderr, stamp };
};
const T0 = Date.now();
let d = checkout(), r = run(d);
ok("a clean checkout on main: the commit, main, no local changes, the time", r.code === 0 && r.stamp.commit === head(d) && r.stamp.branch === "main" && r.stamp.localChanges === false && Math.abs(Date.parse(r.stamp.stampedAt) - T0) < 60_000, r);
ok("says what it stamped, in one line", r.text.trim() === `Version stamp: ${head(d).slice(0, 7)}.`, r.text);
ok("the stamp itself doesn't count as a local change (it's ignored, and rewritten each time)", run(d).stamp.localChanges === false);
ok("its file holds only these four things", JSON.stringify(Object.keys(r.stamp)) === '["commit","branch","localChanges","stampedAt"]');
ok("the Worker reads it as this copy's version", JSON.stringify(buildInfo(r.stamp)) === JSON.stringify({ host: "cloudflare", commit: head(d), date: r.stamp.stampedAt }));

writeFileSync(join(d, "web/index.html"), "<!doctype html>\n<!-- edited -->\n");
r = run(d);
ok("an uncommitted change to the site's files: said, so the copy isn't taken for the commit", r.stamp.commit === head(d) && r.stamp.localChanges === true && r.text.includes("with local changes") && buildInfo(r.stamp).localChanges === true, r);
writeFileSync(join(d, "web/index.html"), "<!doctype html>\n");
writeFileSync(join(d, "notes.txt"), "a file outside what is deployed\n");
ok("a stray file outside web/, worker/ and wrangler.toml isn't a local change of the copy", run(d).stamp.localChanges === false);

execFileSync("git", ["checkout", "-q", "-b", "try-out"], { cwd: d, env: { ...process.env, ...GIT_ENV } });
ok("another branch: named", run(d).stamp.branch === "try-out" && buildInfo(run(d).stamp).branch === "try-out");
execFileSync("git", ["checkout", "-q", "--detach"], { cwd: d, env: { ...process.env, ...GIT_ENV } });
ok("a detached checkout: the commit, no branch", run(d).stamp.commit === head(d) && run(d).stamp.branch === "");

d = checkout({ git: false });
writeFileSync(join(d, "web/worker-build.json"), JSON.stringify({ commit: "f".repeat(40), branch: "main", localChanges: false, stampedAt: "2026-01-01T00:00:00Z" }));
r = run(d);
ok("not a git checkout: the deploy goes on (exit 0), the old stamp is replaced, and the commit is blank, so the page says unknown", r.code === 0 && r.stamp.commit === "" && r.stamp.localChanges === false && r.text.includes("unknown") && buildInfo(r.stamp).commit === "", r);
d = checkout();
r = run(d, { PATH: "/nonexistent" });
ok("no git program at all: the same, never a failed deploy", r.code === 0 && r.stamp && r.stamp.commit === "", r);
d = checkout();
mkdirSync(join(d, "web/worker-build.json"));   // the stamp can't be written at all
r = run(d);
ok("a stamp that can't be written: still exit 0, and it says the version will show as unknown", r.code === 0 && /unknown/.test(r.text) && !existsSync(join(d, "web/worker-build.json/x")), r);

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
