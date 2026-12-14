#!/usr/bin/env node
// Decides whether a run of the Tests workflow (.github/workflows/tests.yml) may publish the site to GitHub Pages.
// The workflow runs it three times: in the "release-check" job, after the test job has passed; again inside the
// "site" job (GATE_STAGE=publish) after its checkout and before anything is uploaded; and once more in the "publish"
// job (GATE_STAGE=publish) before it deploys. So a site or publish job re-run on its own later can't reuse an old yes
// and put an older commit over a newer one.
//
// The rule, in plain words:
//   - Pull requests are tested and never published.
//   - Only the commit the tests just passed is published, and only when they passed (not failed, not cancelled).
//   - Only from main, and only if that commit is still the newest on main right now. If main has moved on (a newer
//     merge, or someone re-ran an old run), nothing is published.
//   - A manual run ("Run workflow" on main) tests and publishes main's newest commit, nothing else. On another branch
//     it only runs the tests (a notice, not a failure). Going back to an older version is done by reverting the change
//     on GitHub and merging the revert, which is tested like any merge (README, section 4).
//   - If GitHub doesn't say which commit is newest on main, nothing is published (fail closed).
//
// Everything that matters is decide(), a plain function the tests call with every case (tests/scripts/release_gate.test.mjs).
// Run as a script it asks GitHub (with the run's own read-only token) for main's newest commit; prints the reason;
// writes publish=true|false to $GITHUB_OUTPUT; and exits 1 when a person should look. With GATE_STAGE=publish (the
// site and publish jobs) it exits 1 whenever the answer isn't yes, which stops the job before it uploads or deploys.
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const SHA = /^[0-9a-f]{40}$/;
const short = (s) => String(s || "").slice(0, 7);
export const MOVED_ON = "main has moved on since this run; use Run workflow on main";

/**
 * @param {object} a
 * @param {string} a.event        github.event_name
 * @param {string} a.ref          github.ref (the branch the run belongs to)
 * @param {string} a.sha          the commit the test job passed (the run's own commit)
 * @param {string} a.testsResult  needs.test.result: success | failure | cancelled | skipped
 * @param {string} a.mainSha      main's newest commit, asked just now ("" if it couldn't be found)
 * @returns {{publish: boolean, level: "notice"|"error", reason: string, movedOn?: boolean}}
 */
export function decide({ event, ref, sha, testsResult, mainSha }) {
  const no = (level, reason, extra = {}) => ({ publish: false, level, reason, ...extra });
  if (event !== "push" && event !== "workflow_dispatch") return no("notice", `Nothing is published from a ${event || "run"} event: pull requests are tested only. The site is published after the merge to main.`);
  if (testsResult !== "success") return no("error", `Nothing was published: the tests did not pass (${testsResult || "no result"}). Open the test job of this run to see which suite failed.`);
  if (!SHA.test(String(sha || ""))) return no("error", "Nothing was published: the test job didn't say which commit it tested.");
  // A manual run on another branch is how a branch's tests are run by hand before a pull request: not a failure, and never a release.
  if (ref !== "refs/heads/main") return no(event === "workflow_dispatch" ? "notice" : "error", `Nothing was published: releases run from main only, and this run is on ${ref || "an unknown branch"}. The tests passed. To publish, use Run workflow on main.`);
  if (!SHA.test(String(mainSha || ""))) return no("error", "Nothing was published: GitHub didn't say which commit is newest on main, so this run couldn't check that it isn't older. Use Run workflow on main to try again.");
  if (sha === mainSha) return { publish: true, level: "notice", reason: `Publishing ${short(sha)}, the newest commit on main, which passed every test in this run.` };
  return no("notice", `Not published: main has moved on to ${short(mainSha)} since ${short(sha)}, so this older commit must not replace it. The run for ${short(mainSha)} publishes it once its tests pass; if no run for it is still going, use Run workflow on main.`, { movedOn: true });
}

/** Main's newest commit, from GitHub, or "" if GitHub didn't answer sensibly. */
export async function ask({ api, repo, token }, fetchFn = fetch) {
  try {
    const r = await fetchFn(`${api}/repos/${repo}/git/ref/heads/main`, { headers: { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
    const j = r.ok ? await r.json() : null;
    return j && j.object && SHA.test(String(j.object.sha)) ? j.object.sha : "";
  } catch { return ""; }
}

export async function main(env = process.env, fetchFn = fetch, log = console.log) {
  const a = { event: env.EVENT_NAME, ref: env.REF, sha: String(env.TESTED_SHA || "").trim(), testsResult: env.TESTS_RESULT };
  const inPublish = env.GATE_STAGE === "publish";
  let mainSha = "";
  if ((a.event === "push" || a.event === "workflow_dispatch") && a.testsResult === "success" && a.ref === "refs/heads/main") {
    mainSha = await ask({ api: env.GITHUB_API_URL || "https://api.github.com", repo: env.GITHUB_REPOSITORY, token: env.GITHUB_TOKEN }, fetchFn);
  }
  const d = decide({ ...a, mainSha });
  // In the site and publish jobs, anything but yes stops the job (red) before it uploads or deploys anything.
  const level = inPublish && !d.publish ? "error" : d.level;
  const reason = inPublish && d.movedOn ? MOVED_ON : d.reason;
  log(`::${level}::${reason}`);
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `publish=${d.publish}\n`);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${reason}\n`);
  return level === "error" ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) process.exit(await main());
