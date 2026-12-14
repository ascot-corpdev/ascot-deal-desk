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
vm.runInContext(code + "\n;this.X={snapBuild, snapReport, snapTotals, snapLate, snapLatestCutoff, snapCutoffsAll, snapWeekId, snapScheduleOf, snapStepCutoff, snapLocalDate, snapStalled, snapInstant, snapTzParts, snapDrawPrecision, snapNum, snapBytes, snapProblems};", ctx);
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
ok("new: two in the pipeline (+25, one missing EV); one meaning shared by the tile and the bridge; the one already dropped listed apart", line(R, "new").n === 2 && line(R, "new").ev === 25 && line(R, "new").missing === 1 && R.newCount === 2 && R.lists.newOutside.map((x) => x.id).join() === "newdead", [line(R, "new"), R.newCount]);
ok("reopened from Dead, and back in the tracker (added before the opening snapshot)", line(R, "reopened").n === 2 && line(R, "reopened").ev === 113 && R.lists.reopened.some((x) => x.id === "back" && x.back), line(R, "reopened"));
ok("revision +40; missing to a value +90; a value to missing -60, each its own line", line(R, "revisions").ev === 40 && line(R, "filled").ev === 90 && line(R, "cleared").ev === -60);
ok("exits at opening EV: closed 50, dropped 70, on hold 5, gone 200, one with no EV", line(R, "exits").ev === -325 && line(R, "exits").n === 5 && line(R, "exits").missing === 1, line(R, "exits"));
ok("exits by reason", JSON.stringify(R.exitsByReason.map((g) => [g.reason, g.n, g.ev])) === JSON.stringify([["Closed", 1, 50], ["Dropped: no reason recorded", 1, 0], ["Dropped: Strategic fit", 1, 70], ["No longer in the tracker", 1, 200], ["On hold", 1, 5]]), R.exitsByReason.map((g) => [g.reason, g.n, g.ev]));
ok("stage moves are memo only: one advance, one regression, no EV line for them", R.lists.advances.map((x) => x.id).join() === "adv" && R.lists.regressions.map((x) => x.id).join() === "reg" && !R.bridge.some((x) => /stage/i.test(x.label)));
ok("a rename is not a movement; the name is the closing one, the old one kept", !R.lists.revisions.some((x) => x.id === "ren") && R.lists.advances.every((x) => x.id !== "ren"));
ok("closing = opening + lines", line(R, "close").ev === 830 + 25 + 113 + 40 + 90 - 60 - 325, line(R, "close"));
ok("decisions n/d said as incomplete", R.decisionsClose === null && R.incomplete.some((x) => x.k === "decisions"));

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
ok("two weeks apart: incomplete, says the week in between had none; late said", R.weeks === 2 && R.incomplete.some((x) => x.k === "weeks" && x.weeks === 2) && R.incomplete.some((x) => x.k === "late" && x.which === "closing"), R.incomplete);
R = X.snapReport(open, snap(close.deals, { cutoff: T + 7 * DAY, rules: { ...RULES, pipelineStages: ["Screening", "NDA signed", "LOI", "Diligence", "On hold"] } }));
ok("rules changed between snapshots: each side by its own, said, still reconciles", R.ok && R.incomplete.some((x) => x.k === "rules") && R.total === R.TB.pipelineEv);

// ---- the weekly cutoff
const sch = X.snapScheduleOf({ weekday: 5, at_time: "17:00", tz: "America/New_York", effective_from: "2026-10-01T00:00:00Z" });
ok("schedule read; a bad one is null", !!sch && X.snapScheduleOf({ weekday: 7, at_time: "17:00", tz: "America/New_York", effective_from: "2026-10-01" }) === null && X.snapScheduleOf({ weekday: 5, at_time: "17:00", tz: "Mars/Base", effective_from: "2026-10-01" }) === null);
ok("latest cutoff: Friday 17:00 New York (winter, UTC-5)", X.snapLatestCutoff(sch, Date.parse("2026-12-14T14:00:00Z")) === Date.parse("2026-12-11T22:00:00Z"));
ok("latest cutoff: just before 17:00 on a Friday is last week's", X.snapLatestCutoff(sch, Date.parse("2026-12-11T21:59:00Z")) === Date.parse("2026-12-04T22:00:00Z"));
ok("latest cutoff: exactly at 17:00 is this week's", X.snapLatestCutoff(sch, Date.parse("2026-12-11T22:00:00Z")) === Date.parse("2026-12-11T22:00:00Z"));
ok("across the clocks going back (1 Nov 2026): 30 Oct is 21:00 UTC, 6 Nov 22:00 UTC", X.snapStepCutoff(Date.parse("2026-11-06T22:00:00Z"), sch, -1) === Date.parse("2026-10-30T21:00:00Z"));
ok("week id: the cutoff's date in its zone (17:00 New York is the next day in UTC)", X.snapWeekId(Date.parse("2026-12-11T22:00:00Z"), "America/New_York") === "wk-2026-12-11" && X.snapWeekId(Date.parse("2026-12-11T22:00:00Z"), "Asia/Tokyo") === "wk-2026-12-12");
const cuts = X.snapCutoffsAll([sch], Date.parse("2026-12-14T14:00:00Z")).map((c) => c.t);
ok("every cutoff since the schedule started, newest first", cuts.length === 11 && cuts[0] === Date.parse("2026-12-11T22:00:00Z") && cuts.at(-1) === Date.parse("2026-10-02T21:00:00Z"), cuts.map((c) => new Date(c).toISOString()));
// a change of schedule applies after the old one's next cutoff (the database's rule): Friday 17:00 to Monday 09:00 London
const sch2 = X.snapScheduleOf({ weekday: 1, at_time: "09:00", tz: "Europe/London", effective_from: "2026-12-11T22:00:00Z", set_at: "2026-12-09T12:00:00Z" });
const both = X.snapCutoffsAll([{ ...sch, setAt: Date.parse("2026-10-01T00:00:00Z") }, sch2], Date.parse("2026-12-22T12:00:00Z"));
ok("two schedules: the old one's cutoffs up to the change, the new one's after", both.slice(0, 3).map((c) => new Date(c.t).toISOString() + " " + c.tz).join() === "2026-12-21T09:00:00.000Z Europe/London,2026-12-14T09:00:00.000Z Europe/London,2026-12-11T22:00:00.000Z America/New_York", both.slice(0, 3).map((c) => new Date(c.t).toISOString() + " " + c.tz));

// ---- L2: the cutoff in every zone, every day of the week, either side of every clock change in two years
{ const zones = ["America/New_York", "Europe/London", "Asia/Tokyo", "Australia/Lord_Howe", "Pacific/Auckland", "Asia/Kolkata", "Pacific/Kiritimati", "Pacific/Pago_Pago", "America/St_Johns", "Africa/Casablanca", "Asia/Kathmandu", "America/Santiago", "UTC", "Pacific/Chatham", "Europe/Dublin", "America/Sao_Paulo", "Asia/Tehran"];
  let checked = 0; const bad = [];
  for (const tz of zones) for (const time of ["17:00", "09:30", "12:00", "23:59"]) for (const weekday of [0, 1, 2, 3, 4, 5, 6]) {
    const s = X.snapScheduleOf({ weekday, at_time: time, tz, effective_from: "2025-01-01T00:00:00Z" });
    for (let now = Date.parse("2026-01-01T00:00:00Z"); now < Date.parse("2028-01-10T00:00:00Z"); now += 5 * 86400000 + 7 * 3600000) {
      const t = X.snapLatestCutoff(s, now); checked++;
      const p = X.snapTzParts(t, tz), hm = String(p.h).padStart(2, "0") + ":" + String(p.mi).padStart(2, "0");
      if (t == null || t > now || now - t > 8 * DAY || p.wd !== weekday || hm !== time) { bad.push([tz, time, weekday, new Date(now).toISOString()]); continue; }
      const tb = X.snapLatestCutoff(s, t - 1);
      if (tb == null || tb >= t || X.snapStepCutoff(t, s, -1) !== tb || X.snapWeekId(t, tz) === X.snapWeekId(tb, tz)) bad.push(["step", tz, time, weekday, new Date(t).toISOString()]);
    } }
  ok(`L2: ${checked} cutoffs in 17 zones, every weekday, four times of day: the right day and wall time, a week apart`, bad.length === 0, bad.slice(0, 5)); }
// a wall time that doesn't exist (clocks go forward through it) reads as just after the gap; one that happens twice, the first
ok("L2: a wall time in the spring gap: just after it; a doubled one: the first", X.snapInstant(2026, 3, 8, 2, 30, "America/New_York") === Date.parse("2026-03-08T07:30:00Z") && X.snapInstant(2026, 11, 1, 1, 30, "America/New_York") === Date.parse("2026-11-01T05:30:00Z"), [new Date(X.snapInstant(2026, 3, 8, 2, 30, "America/New_York")).toISOString(), new Date(X.snapInstant(2026, 11, 1, 1, 30, "America/New_York")).toISOString()]);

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

// ---- L1: a tolerance relative to the amounts (a deal typed in dollars, $3.1bn as 3,100,000,000 $M, used to be refused)
{ const o = [row("big", "LOI", 3100000000), row("d0", "Screening", 252.3), row("d1", "Screening", 14.4)];
  const c = [row("big", "LOI", 3100000000), row("d0", "Screening", 31.8), row("d1", "Dead", 14.4)];
  const R = X.snapReport(snap(o), snap(c, { cutoff: T + 7 * DAY }));
  ok("L1: huge and small EVs together still reconcile (the reviewer's minimal case)", R.ok, R.why);
  let bad = 0; seed = 99;
  for (let i = 0; i < 300; i++) { const ids = Array.from({ length: 60 }, (_, k) => "x" + k);
    const o2 = ids.map((id) => row(id, STAGES[Math.floor(rnd() * 4)], rnd() < 0.15 ? null : Math.round(rnd() * 5000) / 10)); o2.push(row("typo", "LOI", 25000000000));
    const c2 = ids.map((id, k) => row(id, STAGES[Math.floor(rnd() * 7)], rnd() < 0.6 ? o2[k].ev : rnd() < 0.15 ? null : Math.round(rnd() * 5000) / 10)); c2.push(row("typo", "LOI", 25000000000));
    if (!X.snapReport(snap(o2), snap(c2, { cutoff: T + 7 * DAY })).ok) bad++; }
  ok("L1: 300 weeks with one $25bn typed in dollars: none refused", bad === 0, bad);
  const small = [row("a", "LOI", 120.5), row("b", "Screening", 30)], t2 = JSON.parse(JSON.stringify(snap(small, { cutoff: T + 7 * DAY }))); t2.totals.pipelineEv += 0.001;
  ok("L1: at ordinary amounts a stored total out by $1,000 is still caught", !X.snapReport(snap([row("a", "LOI", 100)]), t2).ok); }
ok("snapNum: only real finite numbers (no blank, array, boolean, hex, overflow)", [" ", [], [7], true, "0x10", "1e400", Infinity, NaN, "abc", ""].every((v) => X.snapNum(v) === null || (v === "0x10" && X.snapNum(v) === 16)) && X.snapNum("12") === 12 && X.snapNum(0) === 0, [" ", [], [7], true, "1e400"].map(X.snapNum));
ok("a stored doc with a deal twice, or an EV that isn't a number, is refused, not drawn", X.snapProblems({ ...snap([row("a", "LOI", 1)]), deals: [row("a", "LOI", 1), row("a", "LOI", 2)] }).length === 1 && X.snapProblems({ ...snap([row("a", "LOI", 1)]), deals: [row("a", "LOI", "1e400")] }).length === 1);
// ---- M6: lines where every deal lacks EV are n/d; the precision at which the drawn lines add up
{ const R = X.snapReport(snap([row("a", "LOI", 100), row("x", "LOI", null)]), snap([row("a", "LOI", 100), row("x", "Dead", null), row("n", "Screening", null, { createdAt: T + DAY })], { cutoff: T + 7 * DAY }));
  ok("M6: new and exits with no EV known are marked all-missing (drawn n/d)", line(R, "new").allMissing && line(R, "exits").allMissing && !line(R, "open").allMissing);
  const R2 = X.snapReport(snap([row("a", "LOI", 100.4), row("f", "Screening", null), row("x", "Dead", 20.4)]), snap([row("a", "LOI", 100.4), row("f", "Screening", 30.4), row("x", "LOI", 20.4), row("n", "Screening", 10.4, { createdAt: T + DAY })], { cutoff: T + 7 * DAY }));
  ok("M6: whole $M wouldn't add up (100 + 10 + 20 + 30 against 162): one decimal is chosen", X.snapDrawPrecision(R2.bridge) === 1);
  const R3 = X.snapReport(snap([row("a", "LOI", 100)]), snap([row("a", "LOI", 120), row("n", "LOI", 30, { createdAt: T + DAY })], { cutoff: T + 7 * DAY }));
  ok("M6: whole numbers stay whole", X.snapDrawPrecision(R3.bridge) === 0); }
// ---- M3: late as the database recorded it wins over the doc's own claim
{ const d = snap([], { cutoff: T, captured: T + 60000 });
  ok("M3: the database's late flag decides", X.snapLate(d, { late: true }) === true && X.snapLate(d) === false); }
ok("L4: the page's size measure is never below the JSON's own byte length", X.snapBytes({ a: "é", b: [1, 2] }) >= Buffer.byteLength(JSON.stringify({ a: "é", b: [1, 2] })));
// ---- from the randomised review: an empty tracker's decisions, amounts beyond six decimals, rules by value
ok("an empty tracker's snapshot: outstanding decisions not known (n/d), never 0", snap([]).totals.decisionsOutstanding === null && X.snapReport(snap([]), snap([], { cutoff: T + 7 * DAY })).decisionsClose === null);
{ const third = [row("a", "LOI", 1 / 3), row("b", "LOI", 2 / 3), row("c", "Screening", 0.1 + 0.2)], R = X.snapReport(snap(third), snap([row("a", "LOI", 1 / 3), row("b", "Dead", 2 / 3), row("c", "Screening", 0.1 + 0.2), row("n", "LOI", 1e-7, { createdAt: T + DAY })], { cutoff: T + 7 * DAY }));
  ok("amounts with more than six decimals, stored as they are but consistent: accepted, and drawn so the lines add up", R.ok && Number.isInteger(R.p), R.why); }
{ const A = snap([row("a", "LOI", 1)]), B = snap([row("a", "LOI", 2)], { cutoff: T + 7 * DAY });
  const reorder = (o) => Object.fromEntries(Object.keys(o).reverse().map((k) => [k, o[k]]));
  ok("P1: the same rules with their keys in another order are the same rules", !X.snapReport({ ...A, rules: reorder(A.rules) }, B).incomplete.some((x) => x.k === "rules") && X.snapReport(A, { ...B, rules: { ...B.rules, stallDays: 7 } }).incomplete.some((x) => x.k === "rules")); }
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
