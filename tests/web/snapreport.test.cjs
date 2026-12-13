// The snapshot report's pure functions (web/index.html, the block between "snapshot-report-begin" and
// "snapshot-report-end"), run under Node with no browser: the block must stand alone (no DOM, no page state), which is
// what lets it move to its own file later. Made-up snapshots: additions, stage changes, a reopened deal (from Dead, and
// back in the tracker after the trash), missing EV, missing to a value and back, a valuation revision, exits by reason,
// a rename, stalled deals by the stored rule, real zeros against missing values, stored totals that don't match (flagged),
// two snapshots in the wrong order, weeks skipped, late capture, the weekly cutoff across the clocks going back, and
// 300 random pairs of snapshots whose bridge must reconcile exactly every time.
const fs = require("fs"), path = require("path"), vm = require("vm");
const html = fs.readFileSync(path.join(__dirname, "../../web/index.html"), "utf8");
const a = html.indexOf("// snapshot-report-begin"), b = html.indexOf("// snapshot-report-end");
let pass = 0, fail = 0; const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("FAIL " + n + "  " + JSON.stringify(x)); } };
ok("the pure block is marked in the page", a > 0 && b > a);
const code = html.slice(a, b);
ok("the pure block touches no DOM, page state or network", !/\b(document|window|S\.|fetch|localStorage|render\(|esc\()/.test(code), code.match(/\b(document|window|S\.|fetch|localStorage|render\(|esc\()/));
const ctx = vm.createContext({ Intl, Date, Math, JSON, Number, String, Array, Object, Map, Set, isNaN, console });
vm.runInContext(code + "\n;this.X={snapBuild, snapReport, snapTotals, snapLate, snapLatestCutoff, snapCutoffs, snapWeekId, snapScheduleOf, snapStepCutoff, snapLocalDate, snapStalled};", ctx);
const X = ctx.X;

const RULES = { pipelineStages: ["Screening", "NDA signed", "LOI", "Diligence"], missingEv: "left out", stallDays: 30, lateAfterMinutes: 15 };
const DAY = 86400000, T = Date.parse("2026-12-04T22:00:00Z");
const row = (id, stage, ev, extra = {}) => ({ id, name: extra.name || "Project " + id, stage, track: "Acquire", ev, createdAt: T - 100 * DAY, lastActivityAt: T - DAY, decisions: null, ...extra });
const snap = (deals, { cutoff = T, captured, kind = "weekly", rules = RULES } = {}) => JSON.parse(JSON.stringify(X.snapBuild({ kind, label: kind === "manual" ? "Board" : "", tz: "America/New_York", cutoff, capturedAt: captured ?? cutoff, capturedByName: "Corp Dev 1", rules, deals })));
const line = (R, k) => R.bridge.find((x) => x.k === k);

// ---- totals: a real zero against missing
let A = snap([row("a", "Screening", 0), row("b", "LOI", null), row("c", "Dead", 50)]);
ok("totals: a real 0 counts as known; missing is counted apart; outside the pipeline left out", A.totals.pipelineEv === 0 && A.totals.pipelineEvKnown === 1 && A.totals.pipelineEvMissing === 1 && A.totals.pipelineDeals === 2, A.totals);
ok("totals: decisions null when any deal's is unknown", A.totals.decisionsOutstanding === null);
ok("totals: decisions summed when every deal has a number", snap([row("a", "LOI", 1, { decisions: 2 }), row("b", "Dead", 1, { decisions: 0 })]).totals.decisionsOutstanding === 2);

// ---- every movement in one week
const open = snap([
  row("keep", "Screening", 100), row("adv", "Screening", 10), row("reg", "LOI", 20), row("rev", "LOI", 300), row("fill", "LOI", null),
  row("clear", "NDA signed", 60), row("close", "Diligence", 50), row("drop", "Screening", 70), row("hold", "Screening", 5), row("gone", "NDA signed", 200),
  row("dead", "Dead", 80, { deadReason: "Price / valuation" }), row("nullexit", "LOI", null), row("ren", "Screening", 15),
]);
const close = snap([
  row("keep", "Screening", 100), row("adv", "LOI", 10), row("reg", "Screening", 20), row("rev", "LOI", 340), row("fill", "LOI", 90),
  row("clear", "NDA signed", null), row("close", "Closed", 50), row("drop", "Dead", 70, { deadReason: "Strategic fit" }), row("hold", "On hold", 5),
  row("dead", "Screening", 80), row("nullexit", "Dead", null), row("ren", "Screening", 15, { name: "Project Renamed" }),
  row("new1", "Screening", 25, { createdAt: T + 2 * DAY }), row("new2", "NDA signed", null, { createdAt: T + 2 * DAY }), row("newdead", "Dead", 9, { createdAt: T + 2 * DAY }),
  row("back", "LOI", 33, { createdAt: T - 50 * DAY }),
], { cutoff: T + 7 * DAY });
let R = X.snapReport(open, close);
ok("report reconciles", R.ok && R.total === R.TB.pipelineEv, R.why);
ok("opening: 12 in the pipeline, $830M, 2 missing", line(R, "open").ev === 100 + 10 + 20 + 300 + 60 + 50 + 70 + 5 + 200 + 15 - 0 && line(R, "open").n === 12 && line(R, "open").missing === 2, line(R, "open"));
ok("new: two in the pipeline (+25, one missing EV); the one already dropped counts as new but not in the bridge", line(R, "new").n === 2 && line(R, "new").ev === 25 && line(R, "new").missing === 1 && R.newCount === 3, [line(R, "new"), R.newCount]);
ok("reopened from Dead, and back in the tracker (added before the opening snapshot)", line(R, "reopened").n === 2 && line(R, "reopened").ev === 113 && R.lists.reopened.some((x) => x.id === "back" && x.back), line(R, "reopened"));
ok("revision +40; missing to a value +90; a value to missing -60, each its own line", line(R, "revisions").ev === 40 && line(R, "filled").ev === 90 && line(R, "cleared").ev === -60);
ok("exits at opening EV: closed 50, dropped 70, on hold 5, gone 200, one with no EV", line(R, "exits").ev === -325 && line(R, "exits").n === 5 && line(R, "exits").missing === 1, line(R, "exits"));
ok("exits by reason", JSON.stringify(R.exitsByReason.map((g) => [g.reason, g.n, g.ev])) === JSON.stringify([["Closed", 1, 50], ["Dropped: no reason recorded", 1, 0], ["Dropped: Strategic fit", 1, 70], ["No longer in the tracker", 1, 200], ["On hold", 1, 5]]), R.exitsByReason.map((g) => [g.reason, g.n, g.ev]));
ok("stage moves are memo only: one advance, one regression, no EV line for them", R.lists.advances.map((x) => x.id).join() === "adv" && R.lists.regressions.map((x) => x.id).join() === "reg" && !R.bridge.some((x) => /stage/i.test(x.label)));
ok("a rename is not a movement; the name is the closing one, the old one kept", !R.lists.revisions.some((x) => x.id === "ren") && R.lists.advances.every((x) => x.id !== "ren"));
ok("closing = opening + lines", line(R, "close").ev === 830 + 25 + 113 + 40 + 90 - 60 - 325, line(R, "close"));
ok("decisions n/d said as incomplete", R.decisionsClose === null && R.incomplete.some((x) => /decisions/.test(x)));

// ---- the same docs give the same report (a pure function)
ok("repeatable: the same two docs, the same report", JSON.stringify(X.snapReport(open, close)) === JSON.stringify(R));

// ---- stalled by the stored rule
const st = snap([row("q", "LOI", 1, { lastActivityAt: T - 30 * DAY }), row("r", "LOI", 1, { lastActivityAt: T - 29 * DAY - 1 }), row("s", "Dead", 1, { lastActivityAt: T - 99 * DAY }), row("t", "LOI", 1, { lastActivityAt: null })]);
ok("stalled: 30 whole days, pipeline only, none without a date", st.totals.stalled === 1 && X.snapStalled(st, st.deals[0]) && !X.snapStalled(st, st.deals[1]) && !X.snapStalled(st, st.deals[2]) && !X.snapStalled(st, st.deals[3]));

// ---- flagged rather than wrong
const bad = JSON.parse(JSON.stringify(close)); bad.totals.pipelineEv += 1;
R = X.snapReport(open, bad);
ok("stored totals that don't match the rows: not ok, said", !R.ok && R.why.some((x) => /closing snapshot's stored totals/.test(x)), R.why);
R = X.snapReport(close, open);
ok("closing captured before opening: refused", !R.ok && /before/.test(R.why[0]));
R = X.snapReport({ v: 2 }, close);
ok("an unreadable snapshot: refused, said", !R.ok && R.why.length > 0);

// ---- late, gaps and rule changes
const late = snap([], { cutoff: T + 14 * DAY, captured: T + 17 * DAY });
ok("late: more than 15 minutes after the cutoff; a baseline never", X.snapLate(late) && !X.snapLate(snap([], { captured: T + 14 * 60000 })) && X.snapLate(snap([], { captured: T + 16 * 60000 })) && !X.snapLate(snap([], { kind: "manual", captured: T + DAY })));
R = X.snapReport(open, late);
ok("two weeks apart: incomplete, says the week in between had none; late said", R.weeks === 2 && R.incomplete.some((x) => /covers 2 weeks/.test(x)) && R.incomplete.some((x) => /closing snapshot was captured late/.test(x)), R.incomplete);
R = X.snapReport(open, snap(close.deals, { cutoff: T + 7 * DAY, rules: { ...RULES, pipelineStages: ["Screening", "NDA signed", "LOI", "Diligence", "On hold"] } }));
ok("rules changed between snapshots: each side by its own, said, still reconciles", R.ok && R.incomplete.some((x) => /rules changed/.test(x)) && R.total === R.TB.pipelineEv);

// ---- the weekly cutoff
const sch = X.snapScheduleOf({ weekday: 5, time: "17:00", tz: "America/New_York", since: "2026-10-01T00:00:00Z" });
ok("schedule read; a bad one is null", !!sch && X.snapScheduleOf({ weekday: 7, time: "17:00", tz: "America/New_York", since: "2026-10-01" }) === null && X.snapScheduleOf({ weekday: 5, time: "17:00", tz: "Mars/Base", since: "2026-10-01" }) === null);
ok("latest cutoff: Friday 17:00 New York (winter, UTC-5)", X.snapLatestCutoff(sch, Date.parse("2026-12-14T14:00:00Z")) === Date.parse("2026-12-11T22:00:00Z"));
ok("latest cutoff: just before 17:00 on a Friday is last week's", X.snapLatestCutoff(sch, Date.parse("2026-12-11T21:59:00Z")) === Date.parse("2026-12-04T22:00:00Z"));
ok("latest cutoff: exactly at 17:00 is this week's", X.snapLatestCutoff(sch, Date.parse("2026-12-11T22:00:00Z")) === Date.parse("2026-12-11T22:00:00Z"));
ok("across the clocks going back (1 Nov 2026): 30 Oct is 21:00 UTC, 6 Nov 22:00 UTC", X.snapStepCutoff(Date.parse("2026-11-06T22:00:00Z"), sch, -1) === Date.parse("2026-10-30T21:00:00Z"));
ok("week id: the cutoff's date in its zone (17:00 New York is the next day in UTC)", X.snapWeekId(Date.parse("2026-12-11T22:00:00Z"), "America/New_York") === "wk-2026-12-11" && X.snapWeekId(Date.parse("2026-12-11T22:00:00Z"), "Asia/Tokyo") === "wk-2026-12-12");
const cuts = X.snapCutoffs(sch, Date.parse("2026-12-14T14:00:00Z"));
ok("every cutoff since the schedule started, newest first", cuts.length === 11 && cuts[0] === Date.parse("2026-12-11T22:00:00Z") && cuts.at(-1) === Date.parse("2026-10-02T21:00:00Z"), cuts.map((c) => new Date(c).toISOString()));

// ---- 300 random pairs: the bridge always reconciles exactly
let seed = 11; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const STAGES = ["Screening", "NDA signed", "LOI", "Diligence", "Closed", "On hold", "Dead"];
const evR = () => (rnd() < 0.2 ? null : rnd() < 0.1 ? 0 : Math.round(rnd() * 5000) / 10);
let bad1 = null;
for (let i = 0; i < 300 && !bad1; i++) {
  const ids = Array.from({ length: 30 }, (_, k) => "x" + k);
  const o = ids.filter(() => rnd() < 0.8).map((id) => row(id, STAGES[Math.floor(rnd() * 7)], evR()));
  const c = ids.filter(() => rnd() < 0.8).map((id) => row(id, rnd() < 0.5 && o.find((r) => r.id === id) ? o.find((r) => r.id === id).stage : STAGES[Math.floor(rnd() * 7)], rnd() < 0.5 && o.find((r) => r.id === id) ? o.find((r) => r.id === id).ev : evR(), { createdAt: rnd() < 0.5 ? T - DAY : T + DAY }));
  const r = X.snapReport(snap(o), snap(c, { cutoff: T + 7 * DAY }));
  if (!r.ok || r.total !== r.TB.pipelineEv) bad1 = { i, why: r.why };
}
ok("300 random weeks: every bridge reconciles to the dollar", !bad1, bad1);

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
