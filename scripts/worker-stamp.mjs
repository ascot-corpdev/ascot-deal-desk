#!/usr/bin/env node
// Notes which commit the Cloudflare Worker copy is deployed from, so its account menu can say
// "Version abc1234, deployed 13 Dec 2026 · Cloudflare copy". wrangler runs this by itself before every
// `npx wrangler deploy` (wrangler.toml, [build]); nobody runs it by hand, and the deploy command doesn't change.
//
// It writes web/worker-build.json (not committed: .gitignore), which is uploaded with the site's files; the Worker
// reads it when it writes config.js (worker/index.js, workerBuild). It removes the previous file first, so a stamp
// is never left over from an earlier deploy, and it never stops a deploy: without git, or outside a checkout, it
// writes an empty commit and the page says "Version unknown". The time it writes is the deploy date the page shows.
// (Cloudflare's own version timestamp isn't used: `wrangler secret put` makes a new version too, without new files.)
import { writeFileSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const STAMP_FILE = join(ROOT, "web", "worker-build.json");

/** What git says about the checkout: {commit, branch, localChanges}; blanks when git can't say. */
export function gitState(cwd = ROOT, git = (args) => execFileSync("git", ["-c", "safe.directory=" + cwd, ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 10_000 }).trim()) {
  let commit = "", branch = "", localChanges = false;
  try { commit = git(["rev-parse", "HEAD"]).toLowerCase(); } catch { /* no git, or not a checkout */ }
  if (!/^[0-9a-f]{40}$/.test(commit)) return { commit: "", branch: "", localChanges: false };
  try { branch = git(["rev-parse", "--abbrev-ref", "HEAD"]); } catch { /* leave blank */ }
  if (branch === "HEAD") branch = "";   // a detached checkout: no branch to name
  // Uncommitted changes to what is deployed (the site's files, the Worker, its settings): the copy isn't exactly the commit.
  try { localChanges = git(["status", "--porcelain", "--", "web", "worker", "wrangler.toml"]).split("\n").some((l) => l && !l.endsWith("web/worker-build.json")); } catch { localChanges = true; }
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
