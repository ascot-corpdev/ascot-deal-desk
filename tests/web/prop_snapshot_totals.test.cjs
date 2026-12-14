// Was a pending test (P3 of the randomised review), now fixed and part of the suites. Found by tests/web/prop_snapshot.test.cjs.
// What follows describes the defect as it was; the checks below hold the fix.
//
// A snapshot stores seven totals worked out at capture: deals, pipelineDeals, pipelineEv, pipelineEvKnown,
// pipelineEvMissing, stalled, decisionsOutstanding. On reading, snapReport checks the stored ones against the
// snapshot's own rows (web/index.html, block "snapshot-report", the function `stored`), but only two of them:
// pipelineEv and pipelineDeals. A stored snapshot whose other five totals don't match its rows is accepted with no
// word. Nothing shown today is wrong because the report works every figure out again from the rows and never reads
// the stored totals; the gap is that the record kept "as worked out then" is not checked, so anything that later
// reads doc.totals (an export, a chart, the decision queue) would trust numbers nobody verified.
// Smallest fix: compare every key snapTotals() returns, not two.
// Low: a snapshot can only be written by a Corp Dev login through snapshot_save, or by a restore.
"use strict";
const page = require("../prop/page.cjs");
let pass = 0, fail = 0; const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("FAIL " + n + "  " + JSON.stringify(x)); } };
const { X } = page.run([page.block("snapshot-report")], ["snapBuild", "snapReport"], { Date: page.fakeDate({ now: null }), Math: page.quietMath() });

const T = Date.parse("2026-12-04T22:00:00Z"), DAY = 86400000;
const RULES = { pipelineStages: ["Screening", "NDA signed", "LOI", "Diligence"], stallDays: 30, lateAfterMinutes: 15 };
const row = (id, stage, ev, quiet) => ({ id, name: "Project " + id, stage, track: "Acquire", ev, createdAt: T - 200 * DAY, lastActivityAt: T - quiet * DAY, decisions: 1 });
const snap = (at) => page.jsonb(X.snapBuild({ kind: "weekly", label: "", tz: "America/New_York", cutoff: at, capturedAt: at, capturedByName: "Corp Dev 1", rules: RULES,
  deals: [row("Harbor", "LOI", 100, 1), row("Lumen", "Screening", null, 45), row("Cedar", "Dead", 30, 60)] }));

const A = snap(T), B = snap(T + 7 * DAY);
ok("untouched, the pair is accepted", X.snapReport(A, B).ok === true, X.snapReport(A, B).why);
for (const [key, to] of [["stalled", 0], ["pipelineEvMissing", 0], ["pipelineEvKnown", 2], ["deals", 99], ["decisionsOutstanding", 0]]) {
  const bad = JSON.parse(JSON.stringify(B)); const was = bad.totals[key]; bad.totals[key] = to;
  const R = X.snapReport(A, bad);
  ok(`stored ${key} changed from ${was} to ${to}: the closing snapshot's stored totals no longer match its deals, and the report says so`, !R.ok && R.why.some((x) => /closing snapshot's stored totals/.test(x)), { ok: R.ok, why: R.why });
}
// the two that are checked today (these pass)
for (const [key, to] of [["pipelineEv", 101], ["pipelineDeals", 3]]) {
  const bad = JSON.parse(JSON.stringify(B)); bad.totals[key] = to;
  const R = X.snapReport(A, bad);
  ok(`stored ${key} changed: flagged`, !R.ok && R.why.some((x) => /closing snapshot's stored totals/.test(x)), R.why);
}
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
