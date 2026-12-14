#!/usr/bin/env node
// Notes which commit the Cloudflare Worker copy is deployed from, so its account menu can say
// "Version abc1234, deployed 13 Dec 2026 · Cloudflare copy". wrangler runs this by itself before every
// `npx wrangler deploy` (wrangler.toml, [build]); nobody runs it by hand, and the deploy command doesn't change.
//
// It writes web/worker-build.json (not committed: .gitignore), which is uploaded with the site's files; the Worker
// reads it when it writes config.js (worker/index.js, workerBuild). It removes the previous file first, so a stamp
// is never left over from an earlier deploy, and, run from the repository root as `npx wrangler deploy` should be, it
// never stops a deploy: without git, or outside this repository's own checkout, it writes an empty commit and the
// page says "Version unknown". (Run from a subfolder, wrangler can't find this script and stops the deploy itself.) The time it writes is the deploy date the page shows.
// (Cloudflare's own version timestamp isn't used: `wrangler secret put` makes a new version too, without new files.)
import { writeFileSync, rmSync, realpathSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const STAMP_FILE = join(ROOT, "web", "worker-build.json");

/** What git says about the checkout: {commit, branch, localChanges}; blanks when git can't say. Only this
    repository's own checkout counts: a copy without its own .git that sits inside some other git repository (a
    download unpacked into a folder that happens to be one) gets blanks, never that other repository's commit. */
export function gitState(cwd = ROOT, git = (args) => execFileSync("git", ["-c", "safe.directory=" + cwd, ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 10_000 }).trim()) {
  const none = { commit: "", branch: "", localChanges: false };
  let top = "", commit = "", branch = "", localChanges = false;
  try { top = git(["rev-parse", "--show-toplevel"]); } catch { return none; }   // no git, or not a checkout
  let here = cwd;
  try { here = realpathSync(cwd); top = realpathSync(top); } catch { return none; }
  if (process.platform === "win32" ? top.toLowerCase() !== here.toLowerCase() : top !== here) return none;   // (Windows paths ignore case)
  try { commit = git(["rev-parse", "HEAD"]).toLowerCase(); } catch { /* no commit yet */ }
  if (!/^[0-9a-f]{40}$/.test(commit)) return none;
  try { branch = git(["rev-parse", "--abbrev-ref", "HEAD"]); } catch { /* leave blank */ }
  if (branch === "HEAD") branch = "";   // a detached checkout: no branch to name
  // Uncommitted changes to what is deployed (the site's files, the Worker, its settings): the copy isn't exactly the
  // commit. web/config.js (local settings, never uploaded: web/.assetsignore) and this stamp don't count.
  const IGNORED = new Set(["web/config.js", "web/worker-build.json"]);
  try { localChanges = git(["status", "--porcelain", "--", "web", "worker", "wrangler.toml"]).split("\n").some((l) => l && !IGNORED.has(l.replace(/^\s*\S{1,2}\s+/, "").replace(/^"|"$/g, ""))); } catch { localChanges = true; }
  return { commit, branch: branch.slice(0, 100), localChanges };
}

export function stamp({ now = () => new Date(), state = gitState } = {}) {
  return { ...state(), stampedAt: now().toISOString() };
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  try { rmSync(STAMP_FILE, { force: true }); } catch { /* nothing to remove */ }
  try {
    const s = stamp();
    writeFileSync(STAMP_FILE, JSON.stringify(s) + "\n");
    console.log(`Version stamp: ${s.commit ? s.commit.slice(0, 7) + (s.localChanges ? " with local changes" : "") : "unknown (git couldn't say which commit this is)"}.`);
  } catch (e) {
    console.log("Version stamp not written (" + (e && e.message || e) + "); the site will say its version is unknown.");
  }
}
