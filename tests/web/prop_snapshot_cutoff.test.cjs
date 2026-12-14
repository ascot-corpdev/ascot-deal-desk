// Was a pending test (P2 of the randomised review), now fixed and part of the suites. Found by tests/web/prop_snapshot.test.cjs.
// What follows describes the defect as it was; the checks below hold the fix.
//
// snapInstant (web/index.html, block "snapshot-report") gives the wrong instant for some wall-clock times on a day the
// clocks change, an hour early:
//   - west of Greenwich, the hours after the clocks go back: 03:00 on 1 Nov 2026 in New York comes out as 07:00Z,
//     which is 02:00 there (the right answer is 08:00Z);
//   - east of Greenwich, the hours before the clocks go forward: 00:30 on Sunday 4 Oct 2026 in Sydney comes out as
//     13:30Z on the 3rd, which is 23:30 on SATURDAY there (the right answer is 14:30Z).
// Both times exist once and are not ambiguous. The cause is `return Math.min(t1,t2)`: the first guess t1 uses the
// offset at the wrong instant, the second guess t2 is the right one, and min() picks whichever is earlier.
//
// What it touches. The page's own cutoff, Friday 17:00, is right in every zone the platform knows, every week from
// 2020 to 2035 (prop_snapshot.test.cjs checks 2024 to 2031 in its long mode), because no zone changes its clocks near
// Friday 17:00. It matters only if the settings row "snapshots" is ever edited to another day or time (there is no
// screen for that today). Then, once a year, a cutoff is an hour early; and where that crosses midnight (the Sydney
// case) the week's snapshot gets the day before's id (wk-2026-10-03 for a Sunday cutoff), and "Recent weeks", which
// steps back a week at a time from the cutoff's own date, shows every earlier week a day off and so as
// "No snapshot for this week".
//
// Smallest fix: return the guess whose wall-clock time is the one asked for (check each with snapOffset); when both
// are (clocks gone back), the earlier, as the comment says; when neither is (the hour that doesn't exist), the later
// one, which stays on the same local day.
"use strict";
const P = require("../prop/prop.cjs"), page = require("../prop/page.cjs");
const kept = new Map(), FastIntl = Object.create(Intl);   // keeps the formatters the page makes (they never change once made)
FastIntl.DateTimeFormat = function (loc, opt) { const k = loc + "|" + JSON.stringify(opt || {}); let f = kept.get(k); if (!f) kept.set(k, f = new Intl.DateTimeFormat(loc, opt)); return f; };
const { X } = page.run([page.block("snapshot-report")], ["snapInstant", "snapLatestCutoff", "snapStepCutoff", "snapCutoffsAll", "snapWeekId", "snapScheduleOf"], { Date: page.fakeDate({ now: null }), Math: page.quietMath(), Intl: FastIntl });

const DAY = 86400000, WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], fmts = new Map();
function wall(ms, tz) {
  let f = fmts.get(tz); if (!f) fmts.set(tz, f = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hourCycle: "h23", weekday: "short", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }));
  const p = {}; for (const x of f.formatToParts(new Date(ms))) p[x.type] = x.value;
  return { wd: WD.indexOf(p.weekday), date: `${p.year}-${p.month}-${p.day}`, hm: `${p.hour}:${p.minute}`, asUtc: Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) };
}
const iso = (ms) => new Date(ms).toISOString();
/* Does this wall-clock time happen on this date in this zone? Tries every offset the zone has within a day of it. */
function happens(date, hm, tz) {
  const g = Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10), +hm.slice(0, 2), +hm.slice(3));
  for (let x = g - 26 * 3600000; x <= g + 26 * 3600000; x += 1800000) { const o = wall(x, tz).asUtc - x; if (wall(g - o, tz).asUtc === g) return true; }
  return false;
}

(async () => {
  const S = P.suite("web/prop_snapshot_cutoff");
  S.ok("03:00 on 1 Nov 2026 in New York (the clocks went back at 02:00) is 08:00Z", iso(X.snapInstant(2026, 11, 1, 3, 0, "America/New_York")) === "2026-11-01T08:00:00.000Z", iso(X.snapInstant(2026, 11, 1, 3, 0, "America/New_York")));
  S.ok("00:30 on Sunday 4 Oct 2026 in Sydney (the clocks go forward at 02:00) is 14:30Z on the 3rd", iso(X.snapInstant(2026, 10, 4, 0, 30, "Australia/Sydney")) === "2026-10-03T14:30:00.000Z", iso(X.snapInstant(2026, 10, 4, 0, 30, "Australia/Sydney")));
  S.ok("01:30 on Sunday 29 Mar 2026 in Berlin (the clocks go forward at 02:00) is 00:30Z", iso(X.snapInstant(2026, 3, 29, 1, 30, "Europe/Berlin")) === "2026-03-29T00:30:00.000Z", iso(X.snapInstant(2026, 3, 29, 1, 30, "Europe/Berlin")));
  { // what follows from it, for a cutoff set to Sunday 00:30 in Sydney
    const sch = X.snapScheduleOf({ weekday: 0, time: "00:30", tz: "Australia/Sydney", since: "2026-08-01T00:00:00Z" });
    const c = X.snapLatestCutoff(sch, Date.parse("2026-10-04T06:00:00Z"));
    S.ok("Sunday 00:30 in Sydney, in the week the clocks go forward: the cutoff is on the Sunday, with the Sunday's id", wall(c, sch.tz).wd === 0 && X.snapWeekId(c, sch.tz) === "wk-2026-10-04", [iso(c), WD[wall(c, sch.tz).wd], X.snapWeekId(c, sch.tz)]);
    const weeks = X.snapCutoffsAll([sch], Date.parse("2026-11-01T00:00:00Z"), 8).map((x) => x.t);
    S.ok("the recent weeks listed after it are all Sundays", weeks.every((x) => wall(x, sch.tz).wd === 0), weeks.map((x) => WD[wall(x, sch.tz).wd] + " " + wall(x, sch.tz).date));
  }
  const ALLZ = Intl.supportedValuesOf("timeZone"), HOT = ["America/New_York", "America/Chicago", "America/Los_Angeles", "Europe/London", "Europe/Berlin", "Australia/Sydney", "Australia/Adelaide", "Pacific/Auckland", "Africa/Cairo", "Asia/Jerusalem", "America/Santiago"];
  await S.prop("any weekday, time and zone: the cutoff is on its weekday, at its time whenever that time happens that day, and a week on then a week back is the same cutoff", (t) => {
    const tz = t.weighted([[70, (t) => t.pick(HOT)], [30, (t) => t.pick(ALLZ)]]);
    const sch = X.snapScheduleOf({ weekday: t.int(0, 6), time: String(t.int(0, 23)).padStart(2, "0") + ":" + t.pick(["00", "30", "15", "59"]), tz, since: "2020-01-01T00:00:00Z" });
    const now = Date.UTC(2025, 0, 1) + t.below(6 * 365 * DAY), c = X.snapLatestCutoff(sch, now), w = wall(c, tz);
    t.note("schedule", { weekday: WD[sch.weekday], time: sch.time, tz }); t.note("now", iso(now)); t.note("cutoff", iso(c) + ", which is " + WD[w.wd] + " " + w.date + " " + w.hm + " there");
    t.assert(w.wd === sch.weekday, "the cutoff is on another weekday");
    if (happens(w.date, sch.time, tz)) t.assert(w.hm === sch.time, "the cutoff is at another time, though the time asked for happens that day");
    const next = X.snapStepCutoff(c, sch, 1), prev = X.snapStepCutoff(c, sch, -1);
    t.assert(X.snapStepCutoff(next, sch, -1) === c && X.snapStepCutoff(prev, sch, 1) === c, "a week on then a week back is another cutoff", () => [iso(prev), iso(next), iso(X.snapStepCutoff(next, sch, -1)), iso(X.snapStepCutoff(prev, sch, 1))]);
  }, { cases: 20000 });
  S.done();
})();
