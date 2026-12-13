#!/usr/bin/env node
// Decides whether a run of the Tests workflow (.github/workflows/tests.yml) may publish the site to GitHub Pages.
// The workflow runs it in its "release-check" job, after the test job has passed, and publishes only when it says so.
//
// The rule, in plain words:
//   - Pull requests are tested and never published.
//   - Only the exact commit the tests just passed is published, and only when they passed (not failed, not cancelled).
//   - A merge to main publishes only if that commit is still the newest on main. If main has moved on (a newer merge,
//     or someone re-ran an old run), nothing is published: the newer commit's own run publishes it.
//   - A manual release ("Run workflow" on main) publishes the newest commit on main. To publish an older commit of main
//     on purpose (to go back), give its full commit id and tick "rollback". A commit that isn't on main is refused.
//
// Everything that matters is decide(), a plain function the tests call with every case (tests/scripts/release_gate.test.mjs).
// Run as a script it asks GitHub (with the run's own read-only token) for main's newest commit and, for a manual
// release of another commit, how that commit relates to main; prints the reason; writes publish=true|false to
// $GITHUB_OUTPUT; and exits 1 when a person should look (a refused manual release, or something it couldn't check).
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const SHA = /^[0-9a-f]{40}$/;
const short = (s) => String(s || "").slice(0, 7);

/**
 * @param {object} a
 * @param {string} a.event        github.event_name
 * @param {string} a.ref          github.ref (the branch the run belongs to)
 * @param {string} a.sha          the commit the test job checked out and passed
 * @param {string} a.testsResult  needs.test.result: success | failure | cancelled | skipped
 * @param {string} a.mainSha      main's newest commit, asked just now ("" if it couldn't be found)
 * @param {string} [a.compare]    GitHub's compare status of sha against main: identical | behind (sha is an older commit
 *                                of main) | ahead | diverged (sha isn't on main); "" if not asked or not known
 * @param {boolean} [a.rollback]  the manual release's "rollback" tick
 * @returns {{publish: boolean, level: "notice"|"warning"|"error", reason: string}}
 */
export function decide({ event, ref, sha, testsResult, mainSha, compare = "", rollback = false }) {
  const no = (level, reason) => ({ publish: false, level, reason });
  if (event !== "push" && event !== "workflow_dispatch") return no("notice", `Nothing is published from a ${event || "run"} event: pull requests are tested only. The site is published after the merge to main.`);
  if (testsResult !== "success") return no("error", `Nothing was published: the tests did not pass (${testsResult || "no result"}). Open the test job of this run to see which suite failed.`);
  if (!SHA.test(String(sha || ""))) return no("error", "Nothing was published: the test job didn't say which commit it tested.");
  // A manual run on another branch is how a branch's tests are run by hand before a pull request: not a failure, and never a release.
  if (ref !== "refs/heads/main") return no(event === "workflow_dispatch" ? "notice" : "error", `Nothing was published: releases run from main only, and this run is on ${ref || "an unknown branch"}. The tests passed. To publish, run the workflow from main; to publish an older commit of main, give its full commit id and tick rollback.`);
  if (!SHA.test(String(mainSha || ""))) return no("error", "Nothing was published: GitHub didn't say which commit is newest on main, so this run couldn't check that it isn't older. Run the workflow again from main.");
  if (sha === mainSha) return { publish: true, level: "notice", reason: `Publishing ${short(sha)}, the newest commit on main, which passed every test in this run.` };
  if (event === "push") return no("notice", `Not published: main has moved on to ${short(mainSha)} since ${short(sha)}, so this older commit must not replace it. The run for ${short(mainSha)} publishes it once its tests pass.`);
  // A manual release of a commit that isn't main's newest.
  if (compare === "behind") {
    if (rollback) return { publish: true, level: "warning", reason: `Rolling back: publishing ${short(sha)}, an older commit of main (main is at ${short(mainSha)}), because rollback was ticked. The next merge to main publishes the newest again.` };
    return no("error", `Nothing was published: ${short(sha)} is older than main's newest commit (${short(mainSha)}). To go back to it on purpose, run the workflow again with rollback ticked.`);
  }
  if (compare === "ahead" || compare === "diverged") return no("error", `Nothing was published: ${short(sha)} isn't on main. Merge it to main first; only commits on main are published.`);
  if (compare === "identical") return no("error", "Nothing was published: GitHub's answers disagreed about main's newest commit. Run the workflow again.");
  return no("error", `Nothing was published: couldn't tell how ${short(sha)} relates to main. Run the workflow again.`);
}

/** Asks GitHub for main's newest commit and, when needed, how sha compares with it. Any failure leaves the value blank. */
export async function ask({ api, repo, token, sha, need }, fetchFn = fetch) {
  const get = async (path) => {
    try {
      const r = await fetchFn(`${api}/repos/${repo}/${path}`, { headers: { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
      return r.ok ? await r.json() : null;
    } catch { return null; }
  };
  const ref = await get("git/ref/heads/main");
  const mainSha = ref && ref.object && SHA.test(String(ref.object.sha)) ? ref.object.sha : "";
  let compare = "";
  if (need && mainSha && SHA.test(String(sha)) && sha !== mainSha) {
    const c = await get(`compare/${mainSha}...${sha}`);
    compare = c && typeof c.status === "string" ? c.status : "";
  }
  return { mainSha, compare };
}

export async function main(env = process.env, fetchFn = fetch, log = console.log) {
  const a = { event: env.EVENT_NAME, ref: env.REF, sha: String(env.TESTED_SHA || "").trim(), testsResult: env.TESTS_RESULT, rollback: env.ROLLBACK === "true" };
  let mainSha = "", compare = "";
  if ((a.event === "push" || a.event === "workflow_dispatch") && a.testsResult === "success") {
    ({ mainSha, compare } = await ask({ api: env.GITHUB_API_URL || "https://api.github.com", repo: env.GITHUB_REPOSITORY, token: env.GITHUB_TOKEN, sha: a.sha, need: a.event === "workflow_dispatch" }, fetchFn));
  }
  const d = decide({ ...a, mainSha, compare });
  log(`::${d.level}::${d.reason}`);
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `publish=${d.publish}\n`);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${d.reason}\n`);
  return d.level === "error" ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) process.exit(await main());
