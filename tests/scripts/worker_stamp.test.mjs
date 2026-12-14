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

// ---- L1: only this repository's own commit, and only changes that are deployed
{
  // The site downloaded (no .git of its own) into a folder that is inside some other git repository.
  const outer = mkdtempSync(join(tmpdir(), "dd-outer-"));
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: outer, env: { ...process.env, ...GIT_ENV } });
  writeFileSync(join(outer, "unrelated.txt"), "x\n");
  execFileSync("git", ["add", "-A"], { cwd: outer, env: { ...process.env, ...GIT_ENV } });
  execFileSync("git", ["commit", "-q", "-m", "outer"], { cwd: outer, env: { ...process.env, ...GIT_ENV } });
  const inner = join(outer, "downloads", "deal-desk"); mkdirSync(inner, { recursive: true });
  mkdirSync(join(inner, "scripts")); mkdirSync(join(inner, "web")); mkdirSync(join(inner, "worker"));
  copyFileSync(join(ROOT, "scripts/worker-stamp.mjs"), join(inner, "scripts/worker-stamp.mjs"));
  const r2 = spawnSync(process.execPath, [join(inner, "scripts/worker-stamp.mjs")], { cwd: inner, encoding: "utf8", env: { PATH: process.env.PATH, GIT_CEILING_DIRECTORIES: dirname(outer), ...GIT_ENV } });
  const st = JSON.parse(readFileSync(join(inner, "web/worker-build.json"), "utf8"));
  ok("a copy inside some other git repository: that repository's commit is never taken; version unknown", r2.status === 0 && st.commit === "" && st.branch === "" && /unknown/.test(r2.stdout), { st, out: r2.stdout });
}
{
  const d2 = checkout();
  writeFileSync(join(d2, "web/config.js"), "window.DEALDESK_CONFIG = {supabaseUrl: \"https://made-up.example.test\"};\n");
  execFileSync("git", ["add", "-f", "web/config.js"], { cwd: d2, env: { ...process.env, ...GIT_ENV } });
  execFileSync("git", ["commit", "-q", "-m", "config"], { cwd: d2, env: { ...process.env, ...GIT_ENV } });
  writeFileSync(join(d2, "web/config.js"), "window.DEALDESK_CONFIG = {supabaseUrl: \"https://local.example.test\"};\n");
  ok("local settings in web/config.js (never uploaded: web/.assetsignore) aren't a local change of the copy", run(d2).stamp.localChanges === false);
  execFileSync("git", ["add", "-f", "web/worker-build.json"], { cwd: d2, env: { ...process.env, ...GIT_ENV } });
  execFileSync("git", ["commit", "-q", "-m", "stamp committed by mistake"], { cwd: d2, env: { ...process.env, ...GIT_ENV } });
  ok("nor the stamp itself, even if it was committed by mistake", run(d2).stamp.localChanges === false);
  writeFileSync(join(d2, "web/index.html"), "<!doctype html>\n<!-- edited -->\n");
  ok("while a real edit to a deployed file still is", run(d2).stamp.localChanges === true);
}
const SAYS = [["wrangler.toml", readFileSync(join(ROOT, "wrangler.toml"), "utf8")], ["scripts/worker-stamp.mjs", readFileSync(join(ROOT, "scripts/worker-stamp.mjs"), "utf8")], ["README.md", readFileSync(join(ROOT, "README.md"), "utf8")]];
for (const [f, txt] of SAYS) {
  const claims = txt.split(/\n\s*\n/).filter((para) => /never stops a deploy|deploy itself goes ahead|never (?:fails|a failed) (?:the )?deploy/i.test(para));
  ok(`${f}: wherever it says the stamp never stops a deploy, it says "from the repository root"`, claims.length > 0 && claims.every((para) => /from the repository root/.test(para)), claims.map((c) => c.slice(0, 200)));
}

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
