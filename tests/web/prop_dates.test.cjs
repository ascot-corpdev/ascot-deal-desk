// Randomised checks of the page's date helpers and orderings (web/index.html), under plain Node: realDay, TODAY and
// daysUntil, the follow-up dates (fuAddMonths, fuIsDue, fuSoon, fuLists), the key dates on a deal (kdItems, kdOrdered,
// kdNext, kdTimelineItems, nextKeyDate) and the deal orderings (defaultDealOrder, DEAL_SORTS, sortWith). These are not
// in a marked block, but each is plain enough to cut out by its own text; the stand-ins are the clock (the test's),
// window (holds nextKeyDate) and D() (the tracker in memory). Seeded, failures shrunk (tests/prop/prop.cjs).
//
// The page works in the browser's own time zone, so the process's zone is set (process.env.TZ, which Node follows at
// once) to one of a list that takes in both hemispheres' clock changes, half-hour zones and clocks that change at
// midnight, with "now" a few seconds either side of local midnight as often as not. The oracle for "what day is it
// there" and "how many days away" is the platform's own calendar (Intl with that zone named, and day numbers).
"use strict";
const P = require("../prop/prop.cjs"), page = require("../prop/page.cjs");

const NAMES = ["STAGES", "ACTIVE", "TODAY", "iso", "daysUntil", "realDay", "money", "fmtDate", "wsDate", "wsText", "DEAL_SORTS", "defaultDealOrder", "sortWith", "KD_FIXED", "KD_KEYS", "KD_REACHED", "kdItems", "kdOrdered", "kdNext", "kdTimelineItems", "kdSummary", "kdRel",
  "fuAddMonths", "fuIsDue", "fuSoon", "fuLists", "fuDealDate", "fuBankerDate", "fuText", "FU_PARKED", "bdHasEv", "NEXT_DAYS", "isActive"];
/* The page's code in its own realm; `patch` only for the copies broken on purpose at the end */
function load(patch) {
  const clock = { now: null }, tracker = { deals: [], bankers: [], notes: [] }, win = {};
  const pieces = [
    page.cut("const STAGES = ", "/* ---------- example data"),
    page.cut("function iso(d)", "function safeUrl"),                         // iso, TODAY, esc, money, fmtDate, realDay, daysUntil
    page.cut("function isActive(d)", "function nameOf"),                     // isActive (and uid, which nothing here may call)
    "function D(){ return __tracker; }",
    page.cut("const wsDate = ", "function wsClean"),                         // wsDate, wsText
    page.cut("const NEXT_DAYS=90", "\n"),
    page.cut("const PRIORITY_ORDER=", "const DEAL_FILTERS"), page.cut("const DEAL_SORTS = {", "function searchedDeals"), page.cut("function sortWith(", "function sortTh("),
    page.cut("const KD_FIXED=", "const kdTag = "),                           // the key dates: items, order, summary
    page.cut("function kdTimelineItems(active)", "function kdNextCellHTML"),  // the timeline, kdNext, nextKeyDate, the Next date sort
    page.cut("const FU_PARKED=", "const fuShown"), page.cut("function fuAddMonths", "const fuBankerDue"), page.cut("function fuLists()", "/* The values the editors save"),
    page.cut("const bdHasEv = ", "function bdSwitchHTML"),
  ];
  const src = patch ? pieces.map(patch) : pieces;
  if (patch && src.every((x, i) => x === pieces[i])) throw new Error("a broken copy changed nothing: its text is no longer in the page");
  const { X } = page.run(src, NAMES, { Date: page.fakeDate(clock), Math: page.quietMath(), window: win, __tracker: tracker });
  return { X, clock, tracker, win };
}
let { X, clock, tracker, win } = load();
const real = { X, clock, tracker, win }, use = (e) => { ({ X, clock, tracker, win } = e); };

const DAY = 86400000;
const ZONES = ["UTC", "America/New_York", "America/Los_Angeles", "America/St_Johns", "America/Santiago", "America/Havana", "Europe/London", "Europe/Berlin", "Africa/Cairo", "Asia/Beirut", "Asia/Kolkata", "Asia/Kathmandu", "Asia/Tokyo",
  "Australia/Sydney", "Australia/Lord_Howe", "Pacific/Auckland", "Pacific/Chatham", "Pacific/Kiritimati", "Pacific/Honolulu", "Atlantic/Azores"].filter((z) => { try { new Intl.DateTimeFormat("en-GB", { timeZone: z }); return true; } catch { return false; } });
const fmts = new Map();
const localDay = (ms, tz) => { let f = fmts.get(tz); if (!f) fmts.set(tz, f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" })); return f.format(new Date(ms)); };
const dayNo = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / DAY, dayOf = (n) => new Date(n * DAY).toISOString().slice(0, 10);
/* Is it a day on the calendar, the long way round: the right shape, a year from 1, and the day survives the trip */
function isRealDay(s) {
  if (typeof s !== "string" || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(s)) return false;
  const y = +s.slice(0, 4), m = +s.slice(5, 7), d = +s.slice(8, 10), x = new Date(Date.UTC(2000, 0, 1)); x.setUTCFullYear(y, m - 1, d);
  return y >= 1 && x.getUTCFullYear() === y && x.getUTCMonth() === m - 1 && x.getUTCDate() === d;
}
/* "Now" in a zone: anywhere in 2025 to 2029, or within a minute of a local midnight, or of the hours around it */
function setNow(t) {
  const tz = t.pick(ZONES); process.env.TZ = tz;
  const base = Date.UTC(2025, 0, 1) + t.below(5 * 365 * DAY);
  const now = t.weighted([[40, base], [60, (t) => { // the local midnight nearest to base, found with the platform, then a little either side
    let lo = base - DAY, hi = base + DAY; const day = localDay(base, tz); while (hi - lo > 1) { const mid = Math.floor((lo + hi) / 2); if (localDay(mid, tz) < day) lo = mid; else hi = mid; }
    return hi + t.pick([0, -1, 1, -1000, 1000, -59000, 59000, -3600000, 3600000, 3 * 3600000]); }]]);
  clock.now = now;
  return { tz, now, today: localDay(now, tz) };
}
const genDay = (t, today, spread) => dayOf(dayNo(today) + t.weighted([[30, (t) => t.int(-3, 3)], [50, (t) => t.int(-(spread || 120), spread || 120)], [20, (t) => t.pick([0, 14, 15, 30, 31, 90, 91, -1, 1])]]));
const BAD_DAYS = ["", "2026-02-30", "2026-13-01", "2026-00-10", "2026-04-31", "0000-01-01", "2026-1-05", "26-01-05", "2026/01/05", " 2026-01-05", "2026-01-05 ", "2026-01-05T00:00:00", "tomorrow", "2100-02-29", "1900-02-29", "２０２６-01-05"];
const genStoredDay = (t, today) => t.weighted([[60, (t) => genDay(t, today)], [12, (t) => t.pick(BAD_DAYS)], [10, undefined], [6, null], [6, (t) => t.pick([20260105, 0, true, {}, ["2026-01-05"], 1.5])], [6, (t) => t.pick(["2024-02-29", "2000-02-29", "9999-12-31", "0001-01-01"])]]);

(async () => {
  const S = P.suite("web/prop_dates");
  const TZ0 = process.env.TZ;
  S.ok("the page's helpers are found and load under Node", typeof X.realDay === "function" && typeof X.kdItems === "function" && typeof X.fuAddMonths === "function" && typeof X.sortWith === "function" && ZONES.length >= 15, ZONES.length);

  const realDayProp = (t) => {
    const s = t.weighted([[40, (t) => `${String(t.pick([1, 99, 1900, 2000, 2024, 2026, 2100, 9999, t.int(0, 9999)])).padStart(4, "0")}-${String(t.int(0, 13)).padStart(2, "0")}-${String(t.int(0, 32)).padStart(2, "0")}`], [25, (t) => t.pick(BAD_DAYS)], [20, (t) => genDay(t, "2026-06-15", 4000)], [15, (t) => t.pick([null, undefined, 0, 20260105, true, false, {}, [], ["2026-01-05"], NaN])]]);
    t.note("value", s === undefined ? "undefined" : s);
    const got = X.realDay(s), text = Array.isArray(s) || typeof s === "string" ? String(s) : null;
    t.assert(got === (text != null && isRealDay(text) ? text : ""), "realDay", () => ({ got, want: text != null && isRealDay(text) ? text : "" }));
    t.assert(X.wsDate(s) === got && X.fuBankerDate({ followUpDate: s }) === got, "the newer sections' readers are the same reader");
  };
  await S.prop("realDay: a date is kept exactly when it is YYYY-MM-DD and a day on the calendar (leap years, month ends, year 0, look-alikes, things that aren't text)", realDayProp, { cases: 3000, long: 100000 });

  const todayProp = (t) => {
    const { tz, now, today } = setNow(t); t.note("zone, now, the day there", [tz, new Date(now).toISOString(), today]);
    t.assert(X.TODAY() === today, "TODAY() is not the day it is there", () => X.TODAY());
    t.assert(X.iso(new (page.fakeDate(clock))()) === today, "iso(now)");
    const d = genDay(t, today, 800), n = X.daysUntil(d);
    t.assert(n === dayNo(d) - dayNo(today), `daysUntil(${d})`, () => ({ got: n, want: dayNo(d) - dayNo(today) }));
    t.assert(X.daysUntil(today) === 0 && X.daysUntil(dayOf(dayNo(today) + 1)) === 1 && X.daysUntil(dayOf(dayNo(today) - 1)) === -1, "today, tomorrow, yesterday");
    t.assert(X.daysUntil("") === null && X.daysUntil(null) === null && Number.isNaN(X.daysUntil("tomorrow")), "no date is null; words are not a number");
    t.assert(X.kdRel(today) === "today" && X.kdRel(dayOf(dayNo(today) + 1)) === "tomorrow" && X.kdRel(dayOf(dayNo(today) - 1)) === "yesterday" && X.kdRel(dayOf(dayNo(today) + 5)) === "in 5 days" && X.kdRel(dayOf(dayNo(today) - 5)) === "5 days ago", "in words");
  };
  await S.prop("today and days until: the local day there, and whole calendar days, either side of midnight and across clock changes in every zone tried", todayProp, { cases: 2500, long: 80000 });

  const monthsProp = (t) => {
    const from = dayOf(dayNo("2026-01-01") + t.int(-36000, 2000000)), n = t.weighted([[50, (t) => t.pick([1, 3, 6, 12])], [50, (t) => t.int(0, 40)]]);
    t.assume(+from.slice(0, 4) >= 1900 && +from.slice(0, 4) <= 9990);
    const got = X.fuAddMonths(from, n), y = +from.slice(0, 4), m = +from.slice(5, 7), d = +from.slice(8, 10), tm = (y * 12 + m - 1 + n), wy = Math.floor(tm / 12), wm = tm % 12 + 1;
    const last = [31, (wy % 4 === 0 && wy % 100 !== 0) || wy % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][wm - 1], want = `${String(wy).padStart(4, "0")}-${String(wm).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
    t.note("from, months", [from, n]);
    t.assert(got === want && X.realDay(got) === got, "fuAddMonths", () => ({ got, want }));
    const later = dayOf(dayNo(from) + t.int(0, 40)); if (+later.slice(0, 4) <= 9990) t.assert(X.fuAddMonths(later, n) >= got, "a later day came out earlier", () => [later, X.fuAddMonths(later, n), got]);
  };
  await S.prop("follow-up dates: n months on keeps the day of the month where the month has it, else its last day; in order; a real day", monthsProp, { cases: 3000, long: 100000 });

  const fuProp = (t) => {
    const { tz, now, today } = setNow(t);
    tracker.bankers = t.list((t, i) => ({ id: "b" + i, name: t.pick(["A. Chen", "Ann Lee", "Lou Medway", "", undefined]), followUpDate: genStoredDay(t, today) }), { avg: 5, max: 20 });
    tracker.deals = t.list((t, i) => ({ id: "d" + i, codename: "Project " + i, stage: t.pick(["On hold", "Dead", "LOI", "Screening", "Closed", undefined]), lookAgainDate: genStoredDay(t, today) }), { avg: 5, max: 20 });
    t.note("zone, now, today", [tz, new Date(now).toISOString(), today]); t.note("bankers", tracker.bankers); t.note("deals", tracker.deals);
    const L = X.fuLists(), ids = (l) => l.map((r) => r.id);
    const dayIn = (r, key) => { const v = r[key], s = Array.isArray(v) || typeof v === "string" ? String(v) : null; return s != null && isRealDay(s) ? s : ""; };
    const want = (rows, key, ok, window) => { const due = [], soon = []; for (const r of rows) { const s = ok(r) ? dayIn(r, key) : ""; if (!s) continue; const n = dayNo(s) - dayNo(today); if (n <= 0) due.push(r.id); else if (n <= window) soon.push(r.id); } return { due, soon }; };
    const wb = want(tracker.bankers, "followUpDate", () => true, 14), wd = want(tracker.deals, "lookAgainDate", (d) => ["On hold", "Dead"].includes(d.stage), 30);
    for (const [got, exp, what] of [[L.bDue, wb.due, "bankers due"], [L.bSoon, wb.soon, "bankers coming up"], [L.dDue, wd.due, "deals due"], [L.dSoon, wd.soon, "deals coming up"]])
      t.assert(JSON.stringify(ids(got).slice().sort()) === JSON.stringify(exp.slice().sort()), what, () => ({ got: ids(got), want: exp }));
    for (const [list, key] of [[L.bDue, "followUpDate"], [L.bSoon, "followUpDate"], [L.dDue, "lookAgainDate"], [L.dSoon, "lookAgainDate"]]) t.assert(list.every((r, i) => !i || String(list[i - 1][key]) <= String(r[key])), "not in date order", () => list.map((r) => r[key]));
    tracker.bankers = []; tracker.deals = [];
  };
  await S.prop("follow-ups: due today or earlier, coming up within the window, never both, in date order then name; parked deals only; impossible dates in neither", fuProp, { cases: 1200, long: 40000 });

  /* ---- key dates ---- */
  const genDeal = (t, today, i) => {
    const d = { id: "d" + i, codename: "Project " + i, stage: t.weighted([[70, (t) => t.pick(X.STAGES)], [30, (t) => t.pick(["IOI", "", undefined, "Paused"])]]) };
    for (const k of X.KD_KEYS) if (t.chance(1, 3)) d[k] = genStoredDay(t, today);
    if (t.chance(1, 2)) d.datesDone = t.weighted([[70, (t) => t.shuffle([...X.KD_KEYS, "nonsense"]).slice(0, t.int(0, 4))], [30, (t) => t.pick([null, "ndaDate", {}, 5, [null, 5, ["ndaDate"]]])]]);
    if (t.chance(1, 2)) d.otherDates = t.weighted([[75, (t) => t.list((t, j) => t.weighted([[85, (t) => ({ id: t.weighted([[80, "x" + j], [20, undefined]]), date: genStoredDay(t, today), done: t.pick([false, true, "yes", undefined]), label: t.pick(["Management presentation", "Site visit", "", undefined, 7]) })], [15, (t) => t.pick([null, 5, "x", []])]]), { avg: 2, max: 7 })], [25, (t) => t.pick([null, "none", {}, 5])]]);
    if (t.chance(1, 2)) d.nextStepDate = t.weighted([[80, (t) => genDay(t, today)], [20, (t) => t.pick(["", undefined, "2026-02-30", "soon"])]]);
    return d;
  };
  const kdProp = (t) => {
    const { tz, now, today } = setNow(t), d = genDeal(t, today, 0); t.note("zone, today", [tz, today]); t.note("deal", d);
    const real = (v) => { const s = Array.isArray(v) || typeof v === "string" ? String(v) : null; return s != null && isRealDay(s) ? s : ""; };
    const active = X.ACTIVE.includes(d.stage), ticked = Array.isArray(d.datesDone) ? d.datesDone : [];
    // what the block's comment says, written out
    const want = [];
    for (const [k, label] of X.KD_FIXED) { const date = real(d[k]); if (!date) continue; const implied = !!(X.KD_REACHED[k] && X.KD_REACHED[k].includes(d.stage) && dayNo(date) < dayNo(today)); want.push({ key: k, label, date, done: ticked.includes(k) || implied, implied: implied && !ticked.includes(k), other: false }); }
    (Array.isArray(d.otherDates) ? d.otherDates.filter((o) => o && typeof o === "object") : []).forEach((o, i) => { const date = real(o.date); if (date) want.push({ key: "o-" + String(o.id || "o" + i), label: X.wsText(o.label, 40) || "Other date", date, done: o.done === true, implied: false, other: true }); });
    const items = X.kdItems(d);
    t.assert(JSON.stringify(items) === JSON.stringify(want), "the dates on the deal", () => ({ got: items, want }));
    const O = X.kdOrdered(d), late = (it) => active && !it.done && dayNo(it.date) < dayNo(today);
    t.assert(O.list.length === want.length && want.every((w) => O.list.filter((x) => x.key === w.key && x.date === w.date).length >= 1), "the ordered list is not the same dates");
    const coming = want.filter((w) => !w.done && dayNo(w.date) >= dayNo(today)).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))[0];
    t.assert(active ? (coming ? O.next && O.next.date === coming.date && !O.next.done : O.next == null) : O.next == null, "the next date", () => ({ got: O.next, want: active ? coming : null }));
    const rest = O.list.slice(O.next ? 1 : 0), open = rest.filter((x) => !x.done), shut = rest.filter((x) => x.done);
    t.assert((!O.next || O.list[0] === O.next) && JSON.stringify(rest) === JSON.stringify([...open, ...shut]) && [open, shut].every((l) => l.every((x, i) => !i || l[i - 1].date <= x.date)), "the order: next, then the open ones by date, then the done ones by date", () => O.list.map((x) => [x.date, x.done]));
    const nLate = want.filter(late).length, sum = X.kdSummary(d);
    t.assert((nLate > 0) === /\b\d+ late\b/.test(sum) && (!nLate || sum.includes(`${nLate} late`)) && !!O.next === sum.startsWith("Next: "), "the summary line", () => ({ sum, nLate, next: O.next }));
    // the Deals table's Next date and the compare view's key date
    const cands = [...(real(d.nextStepDate) ? [{ date: d.nextStepDate, label: "Next step" }] : []), ...want.filter((w) => !w.done).map((w) => ({ date: w.date, label: w.label }))].filter((c) => active || dayNo(c.date) >= dayNo(today));
    const first = cands.slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))[0], nx = X.kdNext(d);
    t.assert(first ? nx && nx.date === first.date && nx.late === (active && dayNo(first.date) < dayNo(today)) : nx === null, "the Next date column", () => ({ got: nx, want: first }));
    const kd = win.nextKeyDate(d), firstKd = want.filter((w) => !w.done && (active || dayNo(w.date) >= dayNo(today))).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))[0];
    t.assert(firstKd ? kd && kd.date === firstKd.date : kd === null, "the compare view's key date", () => ({ got: kd, want: firstKd }));
  };
  await S.prop("key dates: every real date once, done by its tick or by the stage it implies, the next one first, then the rest in date order, then the done ones; late only on an active deal; never thrown on by what is stored", kdProp, { cases: 2500, long: 80000 });

  const timelineProp = (t) => {
    const { tz, today } = setNow(t), deals = t.list((t, i) => genDeal(t, today, i), { avg: 4, max: 12 }).filter((d) => X.ACTIVE.includes(d.stage)); t.note("zone, today", [tz, today]); t.note("deals", deals);
    const got = X.kdTimelineItems(deals);
    t.assert(got.every((m, i) => !i || got[i - 1].date <= m.date), "not in date order", () => got.map((m) => m.date));
    t.assert(got.every((m) => dayNo(m.date) - dayNo(today) <= X.NEXT_DAYS), "a date more than 90 days out");
    for (const d of deals) { const mine = got.filter((m) => m.d === d), keys = X.kdItems(d).filter((it) => !it.done && dayNo(it.date) - dayNo(today) <= 90).map((it) => it.key).sort();
      t.assert(JSON.stringify(mine.filter((m) => m.key).map((m) => m.key).sort()) === JSON.stringify(keys), `deal ${d.id}: its key dates on the timeline`, () => ({ got: mine.map((m) => m.key), want: keys })); }
  };
  await S.prop("the 90-day timeline: every open date and next step of the deals shown up to 90 days out (late ones too), in date order", timelineProp, { cases: 800, long: 30000 });

  /* ---- orderings ---- */
  const genRow = (t, today, i) => ({ id: "d" + i, codename: t.pick(["Project Harbor", "Project Lumen", "project lumen", "Éclat", "", undefined]), stage: t.weighted([[85, (t) => t.pick(X.STAGES)], [15, (t) => t.pick(["", undefined, "Paused"])]]), priority: t.pick(["High", "Medium", "Low", "", undefined, "Urgent"]),
    ev: t.pick([undefined, "", null, 0, 5, 310, 9.5, "12.5", -3, "abc"]), nextStepDate: t.weighted([[60, (t) => genDay(t, today)], [30, (t) => t.pick(["", undefined, null, "2026-02-30", "soon", "9"])], [10, (t) => t.pick([20261231, true, ["2026-12-31"], { d: "2026-12-31" }])]]), lead: t.pick(["A. Chen", "Ann Lee", "", undefined]), updatedAt: t.pick([undefined, 0, 1790000000000, 1790000000001, 1700000000000]),
    ...(t.chance(1, 3) ? { closingDate: genDay(t, today) } : {}) });
  const sign = (x) => (x > 0 ? 1 : x < 0 ? -1 : 0);
  const orderProp = (t) => {
    const { today } = setNow(t), rows = t.list((t, i) => genRow(t, today, i), { min: 2, avg: 6, max: 14 }), key = t.pick([null, ...Object.keys(X.DEAL_SORTS)]), dir = t.pick([1, -1]); t.note("sorted by", [key, dir]); t.note("deals", rows);
    const so = key && X.DEAL_SORTS[key], cmp = (a, b) => { if (so) { const ba = so.blank ? so.blank(a) : false, bb = so.blank ? so.blank(b) : false; if (ba !== bb) return ba ? 1 : -1; if (!ba) { const c = so.cmp(a, b) * dir; if (c) return c; } } return X.defaultDealOrder(a, b); };
    for (let k = 0; k < 12; k++) { const a = t.pick(rows), b = t.pick(rows), c = t.pick(rows);
      t.assert(sign(cmp(a, b)) === -sign(cmp(b, a)), "a before b one way round and not the other", () => [a, b]);
      if (cmp(a, b) <= 0 && cmp(b, c) <= 0) t.assert(cmp(a, c) <= 0, "a cycle: a before b, b before c, c before a", () => [a, b, c]); }
    const sorted = X.sortWith(rows.slice(), X.DEAL_SORTS, key ? { k: key, dir } : null, X.defaultDealOrder);
    t.assert(sorted.length === rows.length && rows.every((r) => sorted.includes(r)), "the sort lost or added a deal");
    t.assert(sorted.every((r, i) => !i || cmp(sorted[i - 1], r) <= 0), "the sorted list is out of order");
    // whatever the direction, deals with nothing in that column come last (what counts as nothing, said here, not asked of the page)
    const NOTHING = { priority: (d) => !["High", "Medium", "Low"].includes(d.priority), ev: (d) => X.money(d.ev) === "n/d", next: (d) => !d.nextStepDate, lead: (d) => !d.lead, updated: (d) => !d.updatedAt, nextdate: (d) => !X.kdNext(d) }[key];
    if (NOTHING) { const first = sorted.findIndex(NOTHING); t.assert(first < 0 || sorted.slice(first).every(NOTHING), "a deal with nothing in the column sorted above one with a value", () => sorted.map((r) => [r.id, NOTHING(r)])); }
    const again = X.sortWith(t.shuffle(rows), X.DEAL_SORTS, key ? { k: key, dir } : null, X.defaultDealOrder);
    t.assert(sorted.every((r, i) => cmp(r, again[i]) === 0), "a shuffle of the same deals sorted differently");
  };
  await S.prop("orderings: each way of sorting deals is a consistent order (the same either way round, no cycles), blanks last, and sorting any shuffle gives the same order of keys", orderProp, { cases: 1500, long: 50000 });

  const boardProp = (t) => {
    const ev = t.pick([undefined, "", null, 0, "0", 5, 310, 9.5, "12.5", -3, "abc", NaN, " ", true]);
    t.note("ev", ev === undefined ? "undefined" : ev);
    t.assert(X.bdHasEv({ ev }) === (X.money(ev) !== "n/d"), "bdHasEv and money() disagree about whether there is a valuation", () => [X.bdHasEv({ ev }), X.money(ev)]);
  };
  await S.prop("the board's column totals: a deal counts towards the valuation exactly when its valuation shows as a figure (never n/d as 0)", boardProp, { cases: 200, long: 2000 });

  // ---- teeth: copies of the page's helpers broken on purpose
  const swap = (from, to) => (src) => (src.includes(from) ? src.replace(from, to) : src);
  for (const [what, patch, prop] of [
    ["today is the day in Greenwich", swap("const TODAY = () => iso(new Date());", "const TODAY = () => new Date().toISOString().slice(0,10);"), todayProp],
    ["days are counted in 24-hour steps, rounded down (wrong across a clock change)", swap("return Math.round((new Date(s+\"T00:00:00\") - new Date(TODAY()+\"T00:00:00\"))/86400000);", "return Math.floor((new Date(s+\"T00:00:00\") - new Date(TODAY()+\"T00:00:00\"))/86400000);"), todayProp],
    ["every fourth year is a leap year", swap("(y%4===0 && y%100!==0) || y%400===0 ? 29 : 28", "y%4===0 ? 29 : 28"), realDayProp],
    ["31 June is a day", swap("[4,6,9,11].includes(mo) ? 30 : 31", "[4,9,11].includes(mo) ? 30 : 31"), realDayProp],
    ["a month on from the 31st runs into the month after", swap("Math.min(d,last)", "d"), monthsProp],
    ["a follow-up due today is not due", swap("const fuIsDue = s => !!s && daysUntil(s)<=0;", "const fuIsDue = s => !!s && daysUntil(s)<0;"), fuProp],
    ["a look-again date counts on an active deal", swap("const fuDealDate = d => fuParked(d) ? fuDate(d.lookAgainDate) : \"\";", "const fuDealDate = d => fuDate(d.lookAgainDate);"), fuProp],
    ["a date is done as soon as the stage is reached, passed or not", swap("KD_REACHED[k].includes(stage) && daysUntil(date)<0)", "KD_REACHED[k].includes(stage))"), kdProp],
    ["done dates are listed before open ones", swap("...all.filter(it=>it!==next && !it.done), ...all.filter(it=>it!==next && it.done)]", "...all.filter(it=>it!==next && it.done), ...all.filter(it=>it!==next && !it.done)]"), kdProp],
    ["the next date may be one already past", swap("all.find(it=>!it.done && daysUntil(it.date)>=0)", "all.find(it=>!it.done)"), kdProp],
    ["a closed deal shows late dates in the Next date column", swap("const ok=c.filter(x=>live || daysUntil(x.date)>=0)", "const ok=c.filter(x=>true)"), kdProp],
    ["the timeline drops late dates", swap("if(!it.done && daysUntil(it.date)<=NEXT_DAYS)", "if(!it.done && daysUntil(it.date)<=NEXT_DAYS && daysUntil(it.date)>=0)"), timelineProp],
    ["deals without a priority sort among the others", swap("dir:1, blank:d=>!PRIORITY_ORDER.includes(d.priority)}", "dir:1}"), orderProp],
    ["the default order compares stages as text one way round only", swap("const defaultDealOrder = (a,b)=>STAGES.indexOf(a.stage)-STAGES.indexOf(b.stage) ||", "const defaultDealOrder = (a,b)=>(STAGES.indexOf(a.stage)>STAGES.indexOf(b.stage)?1:0) ||"), orderProp],
    ["a valuation of 0 doesn't count on the board", swap("const bdHasEv = d => d.ev!==\"\" && d.ev!=null && !isNaN(+d.ev);", "const bdHasEv = d => !!d.ev && !isNaN(+d.ev);"), boardProp],
  ]) { use(load(patch)); await S.caught(`teeth: caught when ${what}`, prop, { cases: 1500 }); use(real); }

  if (TZ0 === undefined) delete process.env.TZ; else process.env.TZ = TZ0;
  S.done();
})();
