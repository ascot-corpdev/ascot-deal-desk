// Randomised checks of the weekly snapshot report (web/index.html, the block between "snapshot-report-begin" and
// "snapshot-report-end", with the page-side row builder and the report's HTML cut from the page as well), under plain
// Node. Seeded; a failing case is shrunk to a small one and printed with the line that runs it again
// (tests/prop/prop.cjs). The default run takes a few seconds; PROP_LONG=1 runs the long mode.
//
// How the report is checked. A made-up tracker is moved through two or three captures: deals added, removed (the
// trash), put back, renamed, moved between every pair of stages, valuations entered, removed, revised, exactly 0,
// very large, with more decimals than a dollar, kept as text. Each capture goes through the page's own snapDealRow
// and snapBuild and then through JSON in the key order PostgreSQL's jsonb gives back, as a stored snapshot is read.
// An oracle written here, which never calls the report, works out what the report must say from the tracker states:
// in whole dollars, in integers, so it has no rounding of its own. The report must agree to the dollar.
"use strict";
const P = require("../prop/prop.cjs"), page = require("../prop/page.cjs");

const NAMES = ["STAGES", "ACTIVE", "STAGE_ALIAS", "money", "esc", "snapBuild", "snapReport", "snapTotals", "snapLate", "snapLatestCutoff", "snapCutoffsAll", "snapWeekId",
  "snapScheduleOf", "snapStepCutoff", "snapLocalDate", "snapStalled", "snapNum", "snapRound", "snapInstant", "snapOffset", "snapTzParts", "snapProblems", "snapRulesNow", "snapDealRow",
  "snapReportHTML", "snapDrawPrecision", "SNAP_V", "STALL_DAYS"];
/* The page's code in its own realm. `patch` (text in, text out) is only for the copies broken on purpose at the end;
   `intl` swaps the platform's Intl for one that keeps its formatters (the cutoff checks, where the page makes one per
   call). Stand-ins, all of them listed here: Date (the test owns "now"; null means reading the clock throws), Math
   without random(), window (holds the decisions hook), D() (the tracker in memory). */
function load(patch, intl) {
  const clock = { now: null }, tracker = { deals: [], bankers: [], notes: [] }, win = {};
  const pieces = [
    page.cut("const STAGES = ", "/* ---------- example data"),     // the stages, the tracks, normDeal
    page.cut("function iso(d)", "function safeUrl"),                 // esc, money, realDay and the date helpers
    page.block("activity-rule"),                                     // a deal's last activity
    "function D(){ return __tracker; }",                             // stand-in: the tracker in memory
    page.cut("function lastNoteAt(id)", "function isInactive"),       // lastNoteAt, lastActivity
    page.block("snapshot-report"),                                   // the pure block
    page.cut("const SNAP_CEO", "function snapState()"),              // snapRulesNow, snapDealRow, the decisions hook
    page.cut("const SNAP_MON", "function snapWeeksHTML"),            // the report as HTML (strings only)
  ];
  const src = patch ? pieces.map((x) => patch(x)) : pieces;
  if (patch && src.every((x, i) => x === pieces[i])) throw new Error("a broken copy changed nothing: its text is no longer in the page");
  const { X } = page.run(src, NAMES, { Date: page.fakeDate(clock), Math: page.quietMath(), window: win, __tracker: tracker, ...(intl ? { Intl: intl } : {}) });
  return { X, clock, tracker, win };
}
let { X, clock, tracker, win } = load();
const real = { X, clock, tracker, win };
const use = (e) => { ({ X, clock, tracker, win } = e); };

const DAY = 86400000, MIN = 60000;
const PIPE = X.ACTIVE.slice(), ALL = X.STAGES.slice(), PARKED = ALL.filter((s) => !PIPE.includes(s));
const WORDS = ["Harbor", "Lumen", "Summit", "Cedar", "Atlas", "Wren", "Ibis", "Heron", "Osprey", "Quay", "Pier", "Jetty", "Ember", "Cove", "Tern", "Larch", "Mica", "Fjord", "Dune", "Alder"];
const REASONS = ["Price / valuation", "Lost to another buyer", "Strategic fit", "Diligence findings", "Seller withdrew", "Timing / capacity", "Other"];
const ZONES = ["America/New_York", "Europe/London", "Asia/Kolkata", "Australia/Lord_Howe", "Pacific/Chatham", "Asia/Tokyo", "UTC", "America/St_Johns", "Pacific/Kiritimati", "America/Santiago"];
const T0 = Date.parse("2026-09-04T21:00:00Z");

/* ---------- a valuation as the tracker holds it, with the whole dollars it stands for (null: missing) ---------- */
const evOf = (m) => ({ raw: m / 1e6, dollars: m });
function genEv(t) {
  return t.weighted([
    [30, (t) => evOf(t.int(1, 900) * 1e6)],                                    // whole $M
    [22, (t) => ({ raw: t.pick([undefined, "", null]), dollars: null })],        // missing: never typed, blanked, null
    [10, () => evOf(0)],                                                         // exactly 0
    [10, (t) => evOf(t.int(1, 99999) * 1e5)],                                    // one decimal
    [8, (t) => evOf(t.int(1, 999999999))],                                       // to the dollar, under $1,000M
    [5, (t) => evOf(t.int(1, 50000) * 1e6 + t.int(0, 999999))],                  // large: up to $50,000M, to the dollar
    [4, (t) => { const m = t.int(1, 5e9); return { raw: (m + t.pick([0.25, -0.25, 0.4, -0.4, 0.1])) / 1e6, dollars: m }; }],   // typed with more decimals than a dollar
    [3, (t) => evOf(t.int(1, 9))],                                               // a few dollars
    [2, (t) => evOf(-t.int(1, 500) * 1e6)],                                      // negative, if someone types one
    [2, (t) => { const m = t.int(1, 99999) * 1e5; return { raw: String(m / 1e6), dollars: m }; }],   // a number kept as text
  ]);
}
const genStage = (t) => t.weighted([[60, (t) => t.pick(PIPE)], [30, (t) => t.pick(PARKED)], [4, "IOI"], [3, "Signed"], [2, ""], [1, "Paused"]]);
const genName = (t, i) => t.weighted([[80, (t) => "Project " + WORDS[i % WORDS.length] + (i >= WORDS.length ? " " + Math.floor(i / WORDS.length) : "")], [8, (t) => "Project " + t.pick(WORDS) + " <b>&\"'"], [6, ""], [6, (t) => "Project " + "Long ".repeat(t.int(20, 40))]]);
/* How long before a capture something last happened: around the 30-day line as often as far from it */
const genAgo = (t) => t.weighted([[40, (t) => t.int(0, 20 * DAY)], [12, 30 * DAY], [10, 30 * DAY - 1], [10, 30 * DAY + 1], [10, (t) => t.int(25 * DAY, 35 * DAY)], [16, (t) => t.int(40 * DAY, 300 * DAY)], [2, (t) => -t.int(1, 2 * DAY)]]);

/* ---------- a tracker moved through K captures ---------- */
function genWorld(t, opt) {
  const K = opt.K || 2, caps = [T0 + t.int(0, 500) * DAY + t.int(0, 86399) * 1000 + t.int(0, 999)];
  for (let k = 1; k < K; k++) caps.push(caps[k - 1] + t.weighted([[40, 7 * DAY], [15, (t) => 7 * DAY + t.int(-3600000, 3600000)], [10, (t) => t.int(1, 3 * 3600000)], [10, 14 * DAY], [10, (t) => t.int(15 * DAY, 90 * DAY)], [10, 1], [5, 0]]));
  const meta = caps.map((cap) => {
    const kind = t.weighted([[75, "weekly"], [25, "manual"]]);
    const late = kind === "weekly" ? t.weighted([[50, (t) => t.int(0, 60000)], [10, 15 * MIN], [10, 15 * MIN + 1], [15, (t) => t.int(16 * MIN, 3 * DAY)], [15, 0]]) : 0;
    return { kind, cap, cutoff: cap - late, tz: t.pick(ZONES), label: kind === "manual" ? t.pick(["Board", "IC, 15 Jan", "Offsite"]) : "" };
  });
  const decMode = t.weighted([[60, "none"], [30, "all"], [10, "mixed"]]);
  const ids = new Set();
  const fresh = (t, i) => ({ name: genName(t, i), target: t.weighted([[70, ""], [30, "Calloway Insurance Co"]]), stage: genStage(t), ev: genEv(t), type: t.weighted([[80, "Acquisition"], [20, "MGA / program"]]),
    track: t.weighted([[85, undefined], [10, "Add"], [5, "Elsewhere"]]), reason: t.weighted([[50, (t) => t.pick(REASONS)], [40, ""], [10, "A reason of our own"]]), dec: t.int(0, 3) });
  /* What a deal in the tracker looks like one capture on; null when it has gone to the trash */
  const evolve = (t, prev, mayGo) => {
    const how = t.weighted([[40, "same"], [14, "stage"], [12, "ev"], [8, "both"], [mayGo ? 8 : 0, "gone"], [5, "rename"], [5, "reason"], [4, "all"], [4, "dec"]]);
    if (how === "gone") return null;
    const s = { ...prev };
    if (how === "stage" || how === "both" || how === "all") s.stage = genStage(t);
    if (how === "ev" || how === "both" || how === "all") s.ev = t.weighted([[50, genEv], [25, (t) => (prev.ev.dollars == null ? genEv(t) : evOf(prev.ev.dollars + t.pick([1, -1, 1e6, -1e6, 250000])))], [25, (t) => ({ raw: t.pick(["", null]), dollars: null })]]);
    if (how === "rename" || how === "all") s.name = "Project " + t.pick(WORDS) + " II";
    if (how === "reason" || how === "all") s.reason = t.pick(REASONS);
    if (how === "dec" || how === "all") s.dec = t.int(0, 5);
    return s;
  };
  const deal = (t, i) => {
    let id = t.weighted([[94, "d" + i], [3, "d " + i + " \"x\""], [3, "é" + i]]); while (ids.has(id)) id += "'"; ids.add(id);
    // added: before the first capture (most), between two captures, or with no usable date (an old row)
    const slot = t.weighted([[70, 0], [K > 1 ? 25 : 0, (t) => t.int(1, K - 1)], [5, -1]]);
    const createdAt = slot === -1 ? t.pick([undefined, 1700000000, ""]) : slot === 0 ? caps[0] - 1 - t.int(0, 400 * DAY) : caps[slot - 1] + t.int(0, Math.max(0, caps[slot] - caps[slot - 1]));
    const usable = typeof createdAt === "number" && createdAt > 1e11 ? createdAt : null;
    const states = []; let last = null, here = false;
    for (let k = 0; k < K; k++) {
      let s = null;
      if (usable == null || usable <= caps[k]) {
        if (!last) { if (t.chance(k === 0 ? 85 : 50, 100)) s = fresh(t, i); }            // in the tracker from here
        else if (!here) { if (t.chance(40, 100)) s = evolve(t, last, false); }            // back from the trash
        else s = evolve(t, last, true);
      }
      if (s) { s.editAgo = genAgo(t); s.actAgo = t.chance(25, 100) ? genAgo(t) : null;
        s.notes = t.list((t) => ({ kind: t.pick(["Call", "Question", "Alert", "Answer", "Update"]), ago: genAgo(t) }), { avg: 1, max: 3 }); last = s; }
      here = !!s; states.push(s);
    }
    return { id, createdAt, usable, states };
  };
  const deals = opt.big ? Array.from({ length: t.int(opt.big[0], opt.big[1]) }, (_, i) => deal(t, i)) : t.list(deal, { avg: opt.avg || 5, max: opt.max || 40 });
  return { K, caps, meta, decMode, deals };
}
/* The tracker in memory at capture k, as the page's loader leaves it (dataRec: the doc's fields, the id) */
function trackerAt(w, k) {
  const cap = w.caps[k], deals = [], notes = [], dec = new Map();
  for (const e of w.deals) {
    const s = e.states[k]; if (!s) continue;
    const d = { id: e.id, codename: s.name, target: s.target, type: s.type, stage: s.stage, updatedAt: cap - s.editAgo };
    if (s.ev.raw !== undefined) d.ev = s.ev.raw;
    if (s.track !== undefined) d.track = s.track;
    if (e.createdAt !== undefined) d.createdAt = e.createdAt;
    if (s.actAgo != null) d.activityAt = cap - s.actAgo;
    if (s.reason) d.deadReason = s.reason;
    deals.push(d);
    s.notes.forEach((n, j) => notes.push({ id: `n-${e.id}-${j}`, dealId: e.id, kind: n.kind, createdAt: cap - n.ago }));
    dec.set(e.id, w.decMode === "none" ? null : w.decMode === "mixed" && e.id.length % 2 ? null : s.dec);
  }
  return { deals, notes, dec };
}
/* Capture k, by the page's own functions, then as the database gives a stored snapshot back */
function capture(w, k, raw) {
  const tr = trackerAt(w, k), m = w.meta[k];
  tracker.deals = tr.deals; tracker.notes = tr.notes; win.decisionsOutstanding = (id) => tr.dec.get(id);
  const doc = X.snapBuild({ kind: m.kind, label: m.label, tz: m.tz, cutoff: m.cutoff, capturedAt: m.cap, capturedByName: "Corp Dev 1", rules: X.snapRulesNow(), deals: tr.deals.map((d) => X.snapDealRow(d)) });
  tracker.deals = []; tracker.notes = [];
  return raw ? doc : page.jsonb(doc);
}

/* ---------- the oracle: what the report must say, from the tracker states alone ---------- */
const stageOf = (s) => (s.stage === "IOI" ? "LOI" : s.stage === "Signed" ? "Closed" : s.stage || "");
const inPipe = (s) => !!s && PIPE.includes(stageOf(s));
const nameOf = (s) => (s.name || s.target || "Untitled deal").slice(0, 120);
function lastAct(e, s, cap) {
  const edit = s.actAgo != null && cap - s.actAgo > 0 ? cap - s.actAgo : cap - s.editAgo > 0 ? cap - s.editAgo : 0;
  const note = Math.max(0, ...s.notes.filter((n) => n.kind !== "Question" && n.kind !== "Alert").map((n) => cap - n.ago));
  const a = Math.max(edit, e.usable || 0, note);
  return a > 1e11 ? a : null;
}
const stalledDays = (e, s, cap) => { const a = lastAct(e, s, cap); return inPipe(s) && a != null && Math.floor((cap - a) / DAY) >= 30 ? Math.floor((cap - a) / DAY) : null; };
function decOf(w, e, s) { return w.decMode === "none" ? null : w.decMode === "mixed" && e.id.length % 2 ? null : s.dec; }
function side(w, k) {
  let n = 0, dollars = 0, missing = 0, stalled = 0, all = 0, dec = 0, decKnown = true;
  for (const e of w.deals) { const s = e.states[k]; if (!s) continue; all++;
    const dc = decOf(w, e, s); if (dc == null) decKnown = false; else dec += dc;
    if (!inPipe(s)) continue; n++; if (s.ev.dollars == null) missing++; else dollars += s.ev.dollars;
    if (stalledDays(e, s, w.caps[k]) != null) stalled++; }
  return { n, dollars, missing, known: n - missing, stalled, all, decisions: decKnown && all > 0 ? dec : null };   // no deals: not known (n/d)
}
function oracle(w, i, j) {
  const L = { newDeals: [], reopened: [], exits: [], advances: [], regressions: [], revisions: [], filled: [], cleared: [], newOutside: [] };
  const sum = { new: 0, reopened: 0, revisions: 0, filled: 0, cleared: 0, exits: 0 }, miss = { new: 0, reopened: 0, exits: 0 };
  const reasons = new Map(), open = w.caps[i];
  for (const e of w.deals) {
    const o = e.states[i], c = e.states[j]; if (!o && !c) continue;
    const item = { id: e.id, name: nameOf(c || o), was: o ? nameOf(o) : null, from: o ? stageOf(o) : null, to: c ? stageOf(c) : null, open: o ? o.ev.dollars : null, close: c ? c.ev.dollars : null };
    const oIn = inPipe(o), cIn = inPipe(c);
    if (!o) {
      const back = e.usable != null && e.usable < open;
      if (cIn) { (back ? L.reopened : L.newDeals).push({ ...item, back }); if (item.close == null) miss[back ? "reopened" : "new"]++; else sum[back ? "reopened" : "new"] += item.close; }
      else if (!back) L.newOutside.push(item);
      continue;
    }
    if (!oIn && cIn) { L.reopened.push({ ...item, back: false }); if (item.close == null) miss.reopened++; else sum.reopened += item.close; continue; }
    if (oIn && !cIn) {
      const st = c ? stageOf(c) : null;
      const reason = !c ? "No longer in the tracker" : st === "Closed" ? "Closed" : st === "Dead" ? "Dropped: " + (c.reason ? c.reason.slice(0, 120) : "no reason recorded") : st === "On hold" ? "On hold" : "Moved to " + (st || "no stage");
      L.exits.push({ ...item, reason });
      const g = reasons.get(reason) || { reason, n: 0, dollars: 0, missing: 0 }; g.n++; if (item.open == null) { g.missing++; miss.exits++; } else { g.dollars += item.open; sum.exits += item.open; } reasons.set(reason, g);
      continue;
    }
    if (!oIn || !cIn) continue;
    const a = PIPE.indexOf(stageOf(o)), b = PIPE.indexOf(stageOf(c));
    if (a !== b) (b > a ? L.advances : L.regressions).push(item);
    if (item.open != null && item.close != null && item.close !== item.open) { L.revisions.push({ ...item, delta: item.close - item.open }); sum.revisions += item.close - item.open; }
    else if (item.open == null && item.close != null) { L.filled.push({ ...item, delta: item.close }); sum.filled += item.close; }
    else if (item.open != null && item.close == null) { L.cleared.push({ ...item, delta: -item.open }); sum.cleared -= item.open; }
  }
  const stalledOpen = new Set(w.deals.filter((e) => e.states[i] && stalledDays(e, e.states[i], w.caps[i]) != null).map((e) => e.id));
  const stalled = w.deals.filter((e) => e.states[j] && stalledDays(e, e.states[j], w.caps[j]) != null).map((e) => ({ id: e.id, days: stalledDays(e, e.states[j], w.caps[j]), isNew: !stalledOpen.has(e.id) }));
  return { A: side(w, i), B: side(w, j), L, sum, miss, reasons, stalled };
}

/* ---------- comparing a report with the oracle ---------- */
const usd = (dollars) => dollars / 1e6;   // $M, as the page's rounding gives it: the nearest number to a whole count of dollars
const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const line = (R, k) => R.bridge.find((x) => x.k === k);
function compare(t, R, E, w, i, j) {
  t.assert(R.ok === true, "a consistent pair of snapshots was refused", () => R.why);
  const want = { open: [E.A.dollars, E.A.n, E.A.missing], new: [E.sum.new, E.L.newDeals.length, E.miss.new], reopened: [E.sum.reopened, E.L.reopened.length, E.miss.reopened], revisions: [E.sum.revisions, E.L.revisions.length],
    filled: [E.sum.filled, E.L.filled.length], cleared: [E.sum.cleared, E.L.cleared.length], exits: [-E.sum.exits, E.L.exits.length, E.miss.exits], close: [E.B.dollars, E.B.n, E.B.missing] };
  t.assert(R.bridge.map((x) => x.k).join() === "open,new,reopened,revisions,filled,cleared,exits,close", "the bridge's lines", () => R.bridge.map((x) => x.k));
  for (const k of Object.keys(want)) { const l = line(R, k), [d, n, m] = want[k];
    t.assert(l.ev === usd(d), `bridge line "${k}": EV`, () => ({ got: l.ev, want: usd(d) }));
    t.assert(l.n === n, `bridge line "${k}": deals`, () => ({ got: l.n, want: n }));
    if (m !== undefined) t.assert(l.missing === m, `bridge line "${k}": deals with no EV`, () => ({ got: l.missing, want: m })); }
  t.assert(R.total === line(R, "close").ev && R.total === R.TB.pipelineEv, "the bridge doesn't come to the closing total", () => ({ total: R.total, close: R.TB.pipelineEv }));
  t.assert(Number.isInteger(R.p) && R.p >= 0 && R.p <= 6, "the bridge has a precision at which it is drawn", () => R.p);
  // the oracle's own books must balance too (in whole dollars), or the oracle is wrong
  t.assert(E.A.dollars + E.sum.new + E.sum.reopened + E.sum.revisions + E.sum.filled + E.sum.cleared - E.sum.exits === E.B.dollars, "oracle: dollars");
  t.assert(E.A.n + E.L.newDeals.length + E.L.reopened.length - E.L.exits.length === E.B.n, "oracle: deals");
  for (const k of Object.keys(E.L)) {
    const got = R.lists[k].slice().sort(byId), exp = E.L[k].slice().sort(byId);
    t.assert(got.map((x) => x.id).join("|") === exp.map((x) => x.id).join("|"), `list "${k}": which deals`, () => ({ got: got.map((x) => x.id), want: exp.map((x) => x.id) }));
    exp.forEach((x, q) => { const g = got[q], where = () => ({ list: k, got: g, want: x });
      t.assert(g.name === x.name && g.was === x.was, "name and earlier name", where);
      t.assert(g.from === x.from && g.to === x.to, "stages", where);
      t.assert((x.open == null ? g.evOpen === null : g.evOpen === usd(x.open)) && (x.close == null ? g.evClose === null : g.evClose === usd(x.close)), "EV at opening and closing (missing is null, never 0)", where);
      if ("delta" in x) t.assert(g.delta === usd(x.delta), "the change in EV", where);
      if ("back" in x) t.assert(g.back === x.back, "back in the tracker", where);
      if ("reason" in x) t.assert(g.reason === x.reason, "exit reason", where); });
  }
  t.assert(R.newCount === E.L.newDeals.length, "new opportunities: one meaning, the deals in the bridge's new line");
  const gr = R.exitsByReason, er = [...E.reasons.values()];
  t.assert(gr.length === er.length && er.every((g) => { const x = gr.find((y) => y.reason === g.reason); return x && x.n === g.n && x.missing === g.missing && x.ev === usd(g.dollars) && x.items.length === g.n; }), "exits by reason", () => ({ got: gr.map((g) => [g.reason, g.n, g.ev, g.missing]), want: er }));
  t.assert(gr.every((g, q) => !q || gr[q - 1].n >= g.n), "exits by reason: most first");
  t.assert(R.TA.pipelineEvKnown === E.A.known && R.TB.pipelineEvKnown === E.B.known && R.TA.deals === E.A.all && R.TB.deals === E.B.all, "known and total counts", () => [R.TA, R.TB, E.A, E.B]);
  t.assert(R.TA.stalled === E.A.stalled && R.TB.stalled === E.B.stalled, "stalled counts", () => ({ got: [R.TA.stalled, R.TB.stalled], want: [E.A.stalled, E.B.stalled] }));
  t.assert(P.stable(R.stalled.map((x) => ({ id: x.id, days: x.days, isNew: x.isNew })).sort(byId)) === P.stable(E.stalled.slice().sort(byId)), "stalled at close", () => ({ got: R.stalled, want: E.stalled }));
  t.assert(R.decisionsOpen === E.A.decisions && R.decisionsClose === E.B.decisions, "outstanding decisions (null when any deal's is unknown)", () => ({ got: [R.decisionsOpen, R.decisionsClose], want: [E.A.decisions, E.B.decisions] }));
  if (E.B.decisions != null) t.assert(R.decisions.reduce((s, x) => s + x.n, 0) === E.B.decisions && R.decisions.every((x) => x.n > 0), "the decisions list adds up to the tile");
  // what makes a period incomplete
  const a = w.meta[i], b = w.meta[j], late = (m) => m.kind === "weekly" && m.cap - m.cutoff > X.snapRulesNow().lateAfterMinutes * MIN, inc = [];
  if (late(a)) inc.push("late:opening"); if (late(b)) inc.push("late:closing");
  const weeks = a.kind === "weekly" && b.kind === "weekly" ? Math.round((b.cutoff - a.cutoff) / (7 * DAY)) : null;
  if (weeks > 1) inc.push("weeks:" + weeks);
  if (E.B.decisions == null) inc.push("decisions");
  const got = R.incomplete.map((x) => x.k === "late" ? "late:" + x.which : x.k === "weeks" ? "weeks:" + x.weeks : x.k);
  t.assert(R.weeks === weeks, "weeks covered", () => ({ got: R.weeks, want: weeks }));
  t.assert(got.join() === inc.join(), "what makes the period incomplete (never the rules: both sides were captured under the same rules)", () => ({ got, want: inc }));
}

/* ---------- the report as shown: the page's HTML, read back ---------- */
const text = (h) => h.replace(/<[^>]+>/g, "");
function shown(R) {
  clock.now = T0; let h; try { h = X.snapReportHTML(R, null, null); } finally { clock.now = null; }
  const tiles = [...h.matchAll(/<div class="snaptile"><b>(.*?)<\/b><span>(.*?)<\/span>(?:<small>(.*?)<\/small>)?<\/div>/g)].map((m) => ({ value: text(m[1]), label: text(m[2]), small: text(m[3] || "") }));
  const bridge = [...h.matchAll(/<tr class="[a-z]*" data-k="(\w+)"><td>(.*?)<\/td><td class="num">(\d+)<\/td><td class="num">(.*?)<\/td><\/tr>/g)].map((m) => ({ k: m[1], label: text(m[2]), n: +m[3], ev: text(m[4]) }));
  const lists = {};
  for (const m of h.matchAll(/<div class="snaplist"><h4 class="insh">(.*?) \((\d+)\)<\/h4>.*?<tbody>(.*?)<\/tbody>/gs)) {
    lists[text(m[1])] = { n: +m[2], rows: [...m[3].matchAll(/<tr>(.*?)<\/tr>/gs)].map((r) => [...r[1].matchAll(/<td[^>]*>(.*?)<\/td>/gs)].map((c) => text(c[1]))) };
  }
  return { h, tiles, bridge, lists };
}
/* A shown amount must be "n/d" exactly when the dollars are missing and "$0M" exactly when they are 0 */
function cell(t, got, dollars, where) {
  const want = dollars == null ? "n/d" : dollars === 0 ? "$0M" : null;
  if (want) t.assert(got === want, `${where}: shown as ${JSON.stringify(got)}, should be ${want}`);
  else t.assert(got !== "n/d" && got !== "$0M" && /\$[\d,.]+M$/.test(got), `${where}: an amount shown as ${JSON.stringify(got)}`);
}
function compareShown(t, R, E) {
  const V = shown(R), tile = (label) => V.tiles.find((x) => x.label === label), row = (k) => V.bridge.find((x) => x.k === k);
  t.note("html", V.h.length + " characters");
  t.assert(V.tiles.length === 8 && V.bridge.length === 8, "eight tiles and eight bridge lines are drawn", () => [V.tiles, V.bridge]);
  // totals: n/d only when there are pipeline deals and none has an EV; $0M only for a real total of 0
  for (const [label, k, s] of [["Opening pipeline EV", "open", E.A], ["Closing pipeline EV", "close", E.B]]) {
    const dollars = s.n && !s.known ? null : s.dollars;
    cell(t, tile(label).value, dollars, "tile " + label); cell(t, row(k).ev, dollars, "bridge " + k);
    t.assert(tile(label).small.startsWith(`${s.n} deal${s.n === 1 ? "" : "s"}`) && (s.missing > 0) === tile(label).small.includes(`${s.missing} with no EV`), `tile ${label}: the count and the missing note`, () => tile(label));
    t.assert(row(k).n === s.n && (s.missing > 0) === row(k).label.includes(`${s.missing} with no EV, not counted`), `bridge ${k}: the count and the missing note`, () => row(k));
  }
  // every count on a tile is the length of its list, and the bridge's count
  const L = E.L, n = (title) => (V.lists[title] ? V.lists[title].n : 0), rows = (title) => (V.lists[title] ? V.lists[title].rows : []);
  const tnum = (label) => +tile(label).value;
  t.assert(tnum("New opportunities") === L.newDeals.length && n("New opportunities") === tnum("New opportunities") && rows("New opportunities").length === n("New opportunities"), "New opportunities: tile, list heading and rows", () => [tile("New opportunities"), V.lists["New opportunities"]]);
  t.assert(n("Added and already out of the pipeline") === L.newOutside.length, "deals added and already out are listed apart");
  t.assert(row("new").n === L.newDeals.length, "New opportunities in the bridge are the ones in the pipeline");
  t.assert(tnum("Advances") === L.advances.length && n("Advances") === L.advances.length && rows("Advances").length === L.advances.length, "Advances: tile and list");
  t.assert(tnum("Regressions") === L.regressions.length && n("Regressions") === L.regressions.length && rows("Regressions").length === L.regressions.length, "Regressions: tile and list");
  t.assert(n("Reopened or back in the tracker") === L.reopened.length && row("reopened").n === L.reopened.length, "Reopened: list and bridge");
  t.assert(tnum("Inactive at close") === E.stalled.length && n("Inactive at close") === E.stalled.length && rows("Inactive at close").length === E.stalled.length, "Inactive: tile and list", () => [tile("Inactive at close"), V.lists["Stalled at close"]]);
  const newly = E.stalled.filter((x) => x.isNew).length;
  t.assert(tile("Inactive at close").small === (newly ? `${newly} newly inactive` : ""), "newly inactive");
  const ex = V.h.match(/Exits by reason \((\d+)\)/);
  t.assert(tnum("Exits") === L.exits.length && row("exits").n === L.exits.length && (ex ? +ex[1] : 0) === L.exits.length, "Exits: tile, bridge and list", () => [tile("Exits"), row("exits"), ex && ex[0]]);
  t.assert(n("Changes in valuation") === L.revisions.length + L.filled.length + L.cleared.length && row("revisions").n === L.revisions.length && row("filled").n === L.filled.length && row("cleared").n === L.cleared.length, "Changes in valuation: list and bridge");
  t.assert(tile("Outstanding decisions").value === (E.B.decisions == null ? "n/d" : String(E.B.decisions)) && tile("Outstanding decisions").small === (E.B.decisions == null ? "not recorded" : ""), "Outstanding decisions: n/d when not recorded, never 0", () => tile("Outstanding decisions"));
  // each deal's amounts in the lists, in the report's own order
  R.lists.newDeals.forEach((x, q) => cell(t, rows("New opportunities")[q][2], L.newDeals.find((y) => y.id === x.id).close, `New opportunities, ${x.id}`));
  R.lists.newOutside.forEach((x, q) => cell(t, rows("Added and already out of the pipeline")[q][2], L.newOutside.find((y) => y.id === x.id).close, `Added and out, ${x.id}`));
  R.lists.reopened.forEach((x, q) => cell(t, rows("Reopened or back in the tracker")[q][2], L.reopened.find((y) => y.id === x.id).close, `Reopened, ${x.id}`));
  [...R.lists.revisions, ...R.lists.filled, ...R.lists.cleared].forEach((x, q) => { const y = [...L.revisions, ...L.filled, ...L.cleared].find((z) => z.id === x.id), r = rows("Changes in valuation")[q];
    cell(t, r[1], y.open, `Changes in valuation, ${x.id}, was`); cell(t, r[2], y.close, `Changes in valuation, ${x.id}, now`);
    const ch = r[3].replace(/^(entered|removed) /, "");
    t.assert((y.open == null) === r[3].startsWith("entered ") && (y.close == null) === r[3].startsWith("removed "), `Changes in valuation, ${x.id}: entered or removed`, () => r);
    cell(t, ch.replace(/^[+-]/, ""), Math.abs(y.delta), `Changes in valuation, ${x.id}, change`); });
  // exits by reason: n/d only when every deal in the group has no EV
  for (const g of E.reasons.values()) {
    const m = new RegExp(`<tr><td>${X.esc(g.reason).replace(/[.*+?^${}()|[\]\\\/]/g, "\\$&")}<div class="t2">.*?</div></td><td class="num">(\\d+)</td><td class="num">(.*?)</td></tr>`, "s").exec(V.h);
    t.assert(!!m && +m[1] === g.n, `Exits by reason, ${g.reason}: the row and its count`, () => (m ? m[0] : V.h.slice(V.h.indexOf("Exits by reason"), V.h.indexOf("Exits by reason") + 600)));
    cell(t, text(m[2].replace(/<div class="t2">.*?<\/div>/, "")), g.n === g.missing ? null : g.dollars, `Exits by reason, ${g.reason}`);
    t.assert((g.missing > 0) === m[2].includes(`${g.missing} with no EV, not counted`), `Exits by reason, ${g.reason}: the missing note`);
  }
  // the bridge as drawn: the figures on screen add up to the closing figure on screen; a line with deals but no EV is n/d
  const val = (sv) => { if (sv === "n/d") return 0; const m = /^([+-]?)\$([\d,]+(?:\.\d+)?)M$/.exec(sv); return m ? (m[1] === "-" ? -1 : 1) * Number(m[2].replace(/,/g, "")) : NaN; };
  const dp = Math.max(0, ...V.bridge.map((x) => ((/\.(\d+)M$/.exec(x.ev) || ["", ""])[1].length))), f = 10 ** dp;
  t.assert(V.bridge.every((x) => !isNaN(val(x.ev))) && Math.round(V.bridge.slice(0, -1).reduce((s2, x) => s2 + val(x.ev), 0) * f) === Math.round(val(V.bridge[V.bridge.length - 1].ev) * f), "the bridge as drawn doesn't add up", () => V.bridge.map((x) => [x.k, x.ev]));
  for (const [k, m, nn] of [["new", E.miss.new, L.newDeals.length], ["reopened", E.miss.reopened, L.reopened.length], ["exits", E.miss.exits, L.exits.length]]) t.assert((nn > 0 && m === nn) === (row(k).ev === "n/d"), `bridge ${k}: n/d exactly when every deal in it has no EV`, () => row(k));
  // a line of the bridge that shows $0M over deals with no EV says so on the same line
  for (const [k, m] of [["new", E.miss.new], ["reopened", E.miss.reopened], ["exits", E.miss.exits]]) t.assert((m > 0) === row(k).label.includes(`${m} with no EV, not counted`), `bridge ${k}: says how many deals have no EV`, () => row(k));
}

/* ---------- any two docs: what must hold whatever they contain ---------- */
const EVLISTS = ["newDeals", "reopened", "exits", "revisions", "filled", "cleared"];
function structure(t, R) {
  if (!R.ok) { t.assert(Array.isArray(R.why) && R.why.length > 0 && R.why.every((x) => typeof x === "string" && x), "a refused report says why", () => R.why); return; }
  const L = R.lists, b = (k) => line(R, k);
  const scale = Math.max(1, R.bridge.reduce((s2, x) => s2 + Math.abs(x.ev), 0));
  t.assert(Math.abs(R.total - R.TB.pipelineEv) <= 1e-9 * scale && b("close").ev === R.TB.pipelineEv && b("open").ev === R.TA.pipelineEv, "an accepted report's bridge comes to the closing total (to a part in a thousand million of the amounts)", () => ({ total: R.total, close: R.TB.pipelineEv }));
  t.assert(Number.isInteger(R.p), "an accepted report has a precision at which its drawn lines add up", () => R.p);
  t.assert(b("open").n + b("new").n + b("reopened").n - b("exits").n === b("close").n, "deal counts reconcile: opening + new + reopened - exits = closing", () => R.bridge.map((x) => [x.k, x.n]));
  t.assert(b("open").missing + b("new").missing + b("reopened").missing - b("exits").missing + b("cleared").n - b("filled").n === b("close").missing, "deals with no EV reconcile", () => R.bridge.map((x) => [x.k, x.n, x.missing]));
  // one bridge line at most for a deal; never twice in a list; the memo lists apart from the lines that change the count
  const seen = new Map();
  for (const k of EVLISTS) for (const x of L[k]) { t.assert(!seen.has(x.id), `deal ${x.id} is in two bridge lines`, () => [seen.get(x.id), k]); seen.set(x.id, k); }
  for (const k of ["advances", "regressions", "newOutside"]) { const ids = L[k].map((x) => x.id); t.assert(new Set(ids).size === ids.length, `a deal is twice in ${k}`); }
  const moved = new Set([...L.advances, ...L.regressions].map((x) => x.id));
  t.assert(L.advances.every((x) => !L.regressions.some((y) => y.id === x.id)), "a deal both advanced and regressed");
  for (const k of ["newDeals", "reopened", "exits"]) t.assert(L[k].every((x) => !moved.has(x.id)), `a deal in ${k} is also a stage move`);
  t.assert(L.newOutside.every((x) => !seen.has(x.id) && !moved.has(x.id)), "a new deal outside the pipeline is in a bridge line");
  t.assert(R.exitsByReason.reduce((s, g) => s + g.n, 0) === L.exits.length && R.newCount === L.newDeals.length && R.stalled.length === R.TB.stalled, "counts behind the tiles");
}

/* ---------- any two stored docs (not from the tracker model): odd rules, stages, values and times ---------- */
const STAGE_POOL = [...ALL, "IOI", "Signed", "", "Paused", "screening"];
const genRawEv = (t) => t.weighted([[30, (t) => t.int(1, 900)], [20, null], [10, 0], [8, (t) => t.int(1, 999999999) / 1e6], [8, (t) => t.unit() * 1000], [5, undefined], [4, (t) => t.pick([1e12, 9007199254740993, 1e300, Number.MAX_VALUE])],
  [4, (t) => t.pick([4e-7, 5e-7, 1e-9, 0.1 + 0.2])], [4, (t) => -t.int(1, 900)], [2, -0], [5, (t) => t.pick(["12.5", "", " ", "abc", true, false])]]);
function genDoc(t, at, pool) {
  const rules = t.weighted([[50, () => X.snapRulesNow()], [50, (t) => ({ pipelineStages: t.weighted([[50, (t) => t.shuffle(STAGE_POOL).slice(0, t.int(0, 6))], [35, PIPE.slice()], [15, [...PIPE, "On hold"]]]),
    stallDays: t.weighted([[70, 30], [10, 0], [10, 7], [5, 30.5], [5, null]]), lateAfterMinutes: t.weighted([[70, 15], [15, 0], [15, undefined]]) })]]);
  const ids = t.shuffle(pool).slice(0, t.int(0, pool.length));
  const deals = ids.map((id) => { const r = { id, name: t.weighted([[80, "Project " + id], [8, undefined], [6, ""], [6, 7]]), stage: t.weighted([[85, (t) => t.pick(STAGE_POOL)], [5, undefined], [5, null], [5, 3]]),
    track: "Acquire", ev: genRawEv(t), createdAt: t.weighted([[60, (t) => at - t.int(-DAY, 400 * DAY)], [20, null], [20, (t) => t.pick([1700000000, "2026-01-01", -5])]]),
    lastActivityAt: t.weighted([[70, (t) => at - genAgo(t)], [20, null], [10, "soon"]]), decisions: t.weighted([[50, null], [35, (t) => t.int(0, 4)], [15, (t) => t.pick([-1, 1.5, "2", undefined])]]) };
    if (t.chance(1, 5)) r.deadReason = t.pick(REASONS); if (r.ev === undefined) delete r.ev; return r; });
  const kind = t.pick(["weekly", "manual"]);
  const doc = page.jsonb(X.snapBuild({ kind, label: kind === "manual" ? "Board" : "", tz: t.pick(ZONES), cutoff: at - (kind === "weekly" ? t.pick([0, 60000, 20 * MIN, 2 * DAY]) : 0), capturedAt: at, capturedByName: "Corp Dev 1", rules, deals }));
  // now and then, a doc the page wouldn't have written
  const odd = t.weighted([[88, ""], [2, "v"], [2, "rules"], [2, "deals"], [2, "dates"], [2, "totals"], [2, "empty"]]);
  if (odd === "v") doc.v = t.pick([2, "1", undefined]); if (odd === "rules") doc.rules = t.pick([null, {}, { pipelineStages: "LOI" }]); if (odd === "deals") doc.deals = t.pick([null, {}, "none"]);
  if (odd === "dates") doc[t.pick(["capturedAt", "cutoff"])] = t.pick(["yesterday", null, 5]); if (odd === "totals") doc.totals = t.pick([null, {}, { pipelineEv: "x" }, undefined]);
  return odd === "empty" ? t.pick([null, undefined, 0, "doc", []]) : doc;
}
const sameReport = (a, b) => P.stable(a) === P.stable(b);

/* ---------- week cutoffs: the platform's own clock arithmetic as the oracle ---------- */
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], fmts = new Map();
function wall(ms, tz) {
  let f = fmts.get(tz); if (!f) fmts.set(tz, f = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hourCycle: "h23", weekday: "short", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }));
  const p = {}; for (const x of f.formatToParts(new Date(ms))) p[x.type] = x.value;
  return { wd: WD.indexOf(p.weekday), date: `${p.year}-${p.month}-${p.day}`, hm: `${p.hour}:${p.minute}`, s: +p.second, asUtc: Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) };
}
const offsetAt = (ms, tz) => wall(ms, tz).asUtc - Math.floor(ms / 1000) * 1000;
const dayNo = (date) => Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)) / DAY;
const Y0 = Date.UTC(2024, 0, 1), Y1 = Date.UTC(2032, 0, 1);
const changes = new Map();
/* Every clock change in a zone from 2024 to 2031, to the second (looked for two days at a time) */
function clockChanges(tz) {
  let list = changes.get(tz); if (list) return list; list = [];
  for (let d = Y0, a = offsetAt(d, tz); d < Y1; d += 2 * DAY) { const b = offsetAt(d + 2 * DAY, tz); if (a === b) continue;
    let lo = d, hi = d + 2 * DAY; while (hi - lo > 1000) { const mid = lo + Math.floor((hi - lo) / 2000) * 1000; if (offsetAt(mid, tz) === a) lo = mid; else hi = mid; }
    list.push({ at: hi, from: a, to: b }); a = b; }
  changes.set(tz, list); return list;
}
const ALLZ = Intl.supportedValuesOf("timeZone");
const HOT = ["America/New_York", "America/Chicago", "America/Los_Angeles", "America/St_Johns", "America/Santiago", "America/Havana", "Europe/London", "Europe/Berlin", "Europe/Lisbon", "Africa/Cairo", "Asia/Jerusalem", "Asia/Beirut",
  "Asia/Kolkata", "Asia/Kathmandu", "Asia/Tokyo", "Australia/Sydney", "Australia/Adelaide", "Australia/Lord_Howe", "Australia/Eucla", "Pacific/Auckland", "Pacific/Chatham", "Pacific/Kiritimati", "Pacific/Apia", "Pacific/Honolulu",
  "Atlantic/Azores", "Antarctica/Troll", "Antarctica/Casey", "UTC", "Etc/GMT+12", "Etc/GMT-14", "Asia/Calcutta", "US/Eastern"].filter((z) => { try { new Intl.DateTimeFormat("en-GB", { timeZone: z }); return true; } catch { return false; } });
const genZone = (t) => t.weighted([[60, (t) => t.pick(HOT)], [40, (t) => t.pick(ALLZ)]]);
function genInstant(t, tz) {
  return t.weighted([[45, (t) => Y0 + 400 * DAY + t.below(Y1 - Y0 - 800 * DAY)], [55, (t) => { const ch = clockChanges(tz).filter((c) => c.at > Y0 + 400 * DAY && c.at < Y1 - 400 * DAY);
    if (!ch.length) return Y0 + 400 * DAY + t.below(Y1 - Y0 - 800 * DAY);
    return t.pick(ch).at + t.pick([0, -1, 1, -1000, 1000, 1800000, -1800000, 3600000, -3600000, 7200000, 3 * 3600000, 12 * 3600000, DAY, -DAY, 3 * DAY, 6 * DAY, 7 * DAY, -7 * DAY]) + t.pick([0, 0, t.int(-90, 90) * MIN]); }]]);
}
/* An Intl for the page code that keeps the formatters it makes (a formatter never changes once made; the page makes a
   new one on every call, which is too slow for hundreds of thousands of weeks). One property below compares it with
   the page code on the platform's own Intl. */
const kept = new Map(), FastIntl = Object.create(Intl);
FastIntl.DateTimeFormat = function (loc, opt) { const k = loc + "|" + JSON.stringify(opt || {}); let f = kept.get(k); if (!f) kept.set(k, f = new Intl.DateTimeFormat(loc, opt)); return f; };
const fast = load(null, FastIntl);

/* What every week must satisfy, for the cutoff c the page gives at `now` */
function weekChecks(t, C, sch, now, strict) {
  const tz = sch.tz, c = C.snapLatestCutoff(sch, now), iso = (x) => (x == null ? x : new Date(x).toISOString());
  t.note("schedule", { weekday: sch.weekday, time: sch.time, tz }); t.note("now", iso(now)); t.note("cutoff", iso(c));
  t.assert(c != null && c <= now, "the latest cutoff is not after now");
  const next = C.snapStepCutoff(c, sch, 1), prev = C.snapStepCutoff(c, sch, -1), w = wall(c, tz), wn = wall(next, tz), wp = wall(prev, tz);
  t.note("previous, next", [iso(prev), iso(next)]);
  if (strict) for (const [x, name] of [[w, "the cutoff"], [wn, "the next cutoff"], [wp, "the one before"]])
    t.assert(x.wd === sch.weekday && x.hm === sch.time && x.s === 0, `${name} is ${WD[x.wd]} ${x.date} ${x.hm} there, not ${WD[sch.weekday]} ${sch.time}`);
  t.assert(next > now, "there is a later cutoff that has already passed", () => iso(next));
  t.assert(prev < c && c < next, "weeks run forward");
  t.assert(C.snapStepCutoff(next, sch, -1) === c && C.snapStepCutoff(prev, sch, 1) === c, "a week forward then a week back is the same cutoff (no hole, no overlap)", () => [iso(C.snapStepCutoff(next, sch, -1)), iso(C.snapStepCutoff(prev, sch, 1))]);
  t.assert(dayNo(wn.date) - dayNo(w.date) === 7 && dayNo(w.date) - dayNo(wp.date) === 7, "cutoffs are seven calendar days apart", () => [wp.date, w.date, wn.date]);
  t.assert(next - c === 7 * DAY - (offsetAt(next, tz) - offsetAt(c, tz)), "a week is seven days of wall clock, whatever the clocks did", () => (next - c) / 3600000);
  // every instant from this cutoff up to the next belongs to this week; the next cutoff starts the next
  for (const u of [c, c + 1, next - 1, c + 1 + t.below(next - c - 1)]) t.assert(C.snapLatestCutoff(sch, u) === c, "an instant inside the week belongs to another week", () => [iso(u), iso(C.snapLatestCutoff(sch, u))]);
  t.assert(C.snapLatestCutoff(sch, next) === next && C.snapLatestCutoff(sch, c - 1) === prev, "the instant of a cutoff starts its week; the millisecond before is the week before", () => [iso(C.snapLatestCutoff(sch, next)), iso(C.snapLatestCutoff(sch, c - 1))]);
  // the weekly id: the cutoff's date there (what migration 0013 checks), the same all week, a week apart from its neighbours
  const id = C.snapWeekId(c, tz);
  t.assert(id === "wk-" + w.date && C.snapLocalDate(c, tz) === w.date, "the weekly id is the cutoff's date in its zone", () => [id, w.date]);
  t.assert(C.snapWeekId(next, tz) === "wk-" + wn.date && C.snapWeekId(prev, tz) === "wk-" + wp.date && id !== C.snapWeekId(next, tz), "neighbouring weeks have their own ids");
  return { c, next, prev };
}
/* Does this wall-clock time happen on this date in this zone? (tries every offset the zone has within a day of it) */
function happens(date, hm, tz) {
  const g = Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10), +hm.slice(0, 2), +hm.slice(3));
  for (let x = g - 26 * 3600000; x <= g + 26 * 3600000; x += 1800000) { const o = wall(x, tz).asUtc - x; if (wall(g - o, tz).asUtc === g) return true; }
  return false;
}
/* No clock change within `hours` either side of an instant */
const quiet = (tz, ms, hours) => !clockChanges(tz).some((ch) => Math.abs(ch.at - ms) <= hours * 3600000);

(async () => {
  const S = P.suite("web/prop_snapshot");
  S.ok("the page's snapshot code is found and loads under Node", typeof X.snapReport === "function" && typeof X.snapDealRow === "function" && PIPE.length === 4 && ALL.length === 7, [PIPE, ALL]);

  // ---- 1. the report against the oracle
  const reportProp = (t) => {
    const w = genWorld(t, {}); t.note("captures", w.meta); t.note("deals", w.deals);
    const A = capture(w, 0), B = capture(w, 1), R = X.snapReport(A, B);
    compare(t, R, oracle(w, 0, 1), w, 0, 1);
    structure(t, R);
  };
  await S.prop("report: every figure, list and count is what the tracker states say (to the dollar)", reportProp, { cases: 1500, long: 200000 });

  await S.prop("report: hundreds of deals", (t) => {
    const w = genWorld(t, { big: [100, 600] });
    t.note("deals", w.deals.length);
    const R = X.snapReport(capture(w, 0), capture(w, 1));
    compare(t, R, oracle(w, 0, 1), w, 0, 1); structure(t, R);
  }, { cases: 10, long: 1500 });

  // ---- 2. what is drawn
  const shownProp = (t) => {
    const w = genWorld(t, {}); t.note("captures", w.meta); t.note("deals", w.deals);
    const R = X.snapReport(capture(w, 0), capture(w, 1));
    compareShown(t, R, oracle(w, 0, 1));
  };
  await S.prop("shown: a real 0 is $0M and a missing value is n/d, on every tile, line and list; counts in the lists equal the tiles", shownProp, { cases: 600, long: 60000 });

  // ---- 3. a pure function
  const pureProp = (t) => {
    const w = genWorld(t, {}); t.note("captures", w.meta); t.note("deals", w.deals);
    const A = capture(w, 0), B = capture(w, 1), a0 = P.stable(A), b0 = P.stable(B);
    P.deepFreeze(A); P.deepFreeze(B);                       // the page's script is strict: writing to a frozen doc would throw
    const R1 = X.snapReport(A, B), R2 = X.snapReport(A, B);  // the clock is unset and Math.random throws: neither is read
    t.assert(sameReport(R1, R2), "the same two docs gave two different reports");
    t.assert(P.stable(A) === a0 && P.stable(B) === b0, "the report changed its inputs");
    t.assert(sameReport(R1, X.snapReport(JSON.parse(JSON.stringify(A)), JSON.parse(JSON.stringify(B)))), "a copy of the docs gave a different report");
    // the same docs as the capturing page holds them (its own key order, before the database's): the same report
    const Am = JSON.parse(JSON.stringify(capture(w, 0, true))), Bm = JSON.parse(JSON.stringify(capture(w, 1, true)));
    for (const [x, y, what] of [[Am, B, "opening as captured, closing as stored"], [A, Bm, "opening as stored, closing as captured"], [Am, Bm, "both as captured"]]) {
      const R = X.snapReport(x, y);   // (the exclusion for prop_snapshot_rules is lifted: key order is not content)
      t.assert(sameReport(R, R1), `the report differs with the ${what}`, () => ({ got: R.incomplete, want: R1.incomplete }));
    }
    // the order the deals are stored in changes no figure
    const As = { ...A, deals: t.shuffle(A.deals) }, Bs = { ...B, deals: t.shuffle(B.deals) }, Rs = X.snapReport(As, Bs), fig = (r) => [r.ok, r.total, r.bridge.map((x) => [x.k, x.ev, x.n, x.missing]), Object.keys(r.lists).map((k) => r.lists[k].map((x) => x.id).sort())];
    t.assert(P.stable(fig(Rs)) === P.stable(fig(R1)), "the order of the deals changed a figure");
  };
  await S.prop("pure: the same docs give the same report, the docs are not changed, no clock or dice; key order and deal order are not content", pureProp, { cases: 300, long: 30000 });

  // ---- 4. a snapshot against itself
  const selfProp = (t) => {
    const w = genWorld(t, { K: 1 }); t.note("capture", w.meta[0]); t.note("deals", w.deals);
    const A = capture(w, 0), R = X.snapReport(A, A);
    t.assert(R.ok, "a snapshot against itself was refused", () => R.why);
    for (const k of ["new", "reopened", "revisions", "filled", "cleared", "exits"]) { const l = line(R, k); t.assert(l.ev === 0 && l.n === 0 && !l.missing, `line "${k}" is not zero`, () => l); }
    t.assert(Object.keys(R.lists).every((k) => R.lists[k].length === 0) && R.exitsByReason.length === 0 && R.newCount === 0, "a list is not empty", () => R.lists);
    t.assert(line(R, "open").ev === line(R, "close").ev && line(R, "open").n === line(R, "close").n && R.total === line(R, "open").ev, "opening and closing differ");
    t.assert(R.stalled.every((x) => !x.isNew) && R.decisionsOpen === R.decisionsClose && R.weeks === (A.kind === "weekly" ? 0 : null), "newly stalled, decisions or weeks", () => [R.stalled, R.weeks]);
    const V = shown(R); for (const label of ["New opportunities", "Advances", "Regressions", "Exits"]) t.assert(V.tiles.find((x) => x.label === label).value === "0", `tile ${label} is not 0`);
  };
  await S.prop("self: a snapshot against itself is all zeros", selfProp, { cases: 300, long: 20000 });

  // ---- 5. A to B then B to C, against A to C
  const chainProp = (t) => {
    const w = genWorld(t, { K: 3 }); t.note("captures", w.meta); t.note("deals", w.deals);
    const [A, B, C] = [0, 1, 2].map((k) => capture(w, k)), AB = X.snapReport(A, B), BC = X.snapReport(B, C), AC = X.snapReport(A, C);
    compare(t, AC, oracle(w, 0, 2), w, 0, 2); compare(t, BC, oracle(w, 1, 2), w, 1, 2);
    const eq = (x, y) => x.ev === y.ev && x.n === y.n && x.missing === y.missing, dollars = (x) => Math.round(x * 1e6);
    t.assert(eq(line(AB, "close"), line(BC, "open")) && eq(line(AC, "open"), line(AB, "open")) && eq(line(AC, "close"), line(BC, "close")), "the three reports disagree about a snapshot's total", () => [AB.bridge, BC.bridge, AC.bridge]);
    const net = (R) => dollars(line(R, "close").ev) - dollars(line(R, "open").ev), mid = (R) => ["new", "reopened", "revisions", "filled", "cleared", "exits"].reduce((s, k) => s + dollars(line(R, k).ev), 0);
    t.assert(net(AB) + net(BC) === net(AC) && mid(AB) === net(AB) && mid(BC) === net(BC) && mid(AC) === net(AC), "the change from A to C is not the two changes added up", () => [net(AB), net(BC), net(AC), mid(AC)]);
    const dn = (R) => line(R, "new").n + line(R, "reopened").n - line(R, "exits").n;
    t.assert(dn(AB) + dn(BC) === dn(AC), "the change in the number of pipeline deals doesn't add up");
    t.assert(AB.TB.stalled === BC.TA.stalled && AB.decisionsClose === BC.decisionsOpen && AC.decisionsClose === BC.decisionsClose, "stalled or decisions differ for the same snapshot");
  };
  await S.prop("chain: A to B then B to C agrees with A to C", chainProp, { cases: 300, long: 30000 });

  // ---- 6. the stored totals, tampered with
  const tamperProp = (t) => {
    const w = genWorld(t, { avg: 6 }); t.note("deals", w.deals);
    const docs = [capture(w, 0), capture(w, 1)], k = t.int(0, 1), which = k ? "closing" : "opening", d = docs[k], T = d.totals;
    const pipeRows = d.deals.filter((r) => PIPE.includes(r.stage));
    const how = t.weighted([[20, "ev"], [15, "count"], [15, "other"], [12, "blank"], [15, "rowEv"], [10, "rowOut"], [8, "rowIn"], [5, "text"]]);
    let must = true;   // must the report notice?
    if (how === "ev") { const by = t.pick([0.000001, -0.000001, 1, -1, 1000, 0.5, 4e-7]); T.pipelineEv = T.pipelineEv + by; must = Math.round(T.pipelineEv * 1e6) !== Math.round((T.pipelineEv - by) * 1e6); t.note("changed", ["pipelineEv by", by]); }
    else if (how === "count") { T.pipelineDeals += t.pick([1, -1, 10]); t.note("changed", "pipelineDeals"); }
    else if (how === "other") { const key = t.pick(["deals", "pipelineEvKnown", "pipelineEvMissing", "stalled", "decisionsOutstanding"]); const to = t.pick([0, 1, 99, null]); must = T[key] !== to; T[key] = to; t.note("changed", [key, "to", to]); }   // (prop_snapshot_totals: every total is checked)
    else if (how === "blank") { const v = t.pick([null, "", undefined]); T.pipelineEv = v; if (v === undefined) delete T.pipelineEv; t.note("changed", ["pipelineEv to", String(v)]); }   // a blank is not 0: always flagged
    else if (how === "text") { T.pipelineEv = "about " + T.pipelineEv; t.note("changed", "pipelineEv to words"); }
    else if (how === "rowEv") { t.assume(pipeRows.length > 0); const r = t.pick(pipeRows); const was = r.ev; r.ev = (was == null ? 0 : was) + t.pick([1, -1, 0.000001, 250]); t.note("changed", ["a pipeline deal's EV", r.id]); }
    else if (how === "rowOut") { t.assume(pipeRows.length > 0); const r = t.pick(pipeRows); r.stage = "Dead"; t.note("changed", ["a pipeline deal marked dead", r.id]); }
    else { const out = d.deals.filter((r) => !PIPE.includes(r.stage)); t.assume(out.length > 0); t.pick(out).stage = "LOI"; t.note("changed", "a deal put into the pipeline"); }
    const R = X.snapReport(docs[0], docs[1]), said = !R.ok && R.why.some((x) => x.includes(`The ${which} snapshot's stored totals don't match its own deals.`));
    t.assert(said === must, must ? `a ${which} snapshot whose stored totals no longer match its deals was accepted` : "a change of less than a dollar was flagged", () => ({ ok: R.ok, why: R.why }));
    if (must) { const h = shown(R).h; t.assert(h.includes("This report doesn't add up, so its figures aren't shown.") && !h.includes("snaptile") && !h.includes("snapbridge"), "a refused report still shows figures", () => h.slice(0, 400)); }
  };
  await S.prop("self-check: any stored total that no longer matches the deals is flagged, and no figure is shown", tamperProp, { cases: 500, long: 30000 });

  // ---- 7. any two stored docs
  const anyProp = (t) => {
    const at = T0 + t.int(0, 300) * DAY, pool = Array.from({ length: t.int(0, 9) }, (_, i) => "x" + i);
    const A = genDoc(t, at, pool), B = genDoc(t, at + t.weighted([[70, 7 * DAY], [15, 0], [10, 1], [5, -DAY]]), pool);
    t.note("opening", A); t.note("closing", B);
    const a0 = P.stable(A), b0 = P.stable(B); P.deepFreeze(A); P.deepFreeze(B);
    const R = X.snapReport(A, B);                           // never throws
    t.assert(typeof R.ok === "boolean", "ok is not yes or no");
    structure(t, R);
    t.assert(P.stable(A) === a0 && P.stable(B) === b0 && sameReport(R, X.snapReport(A, B)), "not a pure function of these docs");
    if (R.ok) { const V = shown(R); t.assert(V.tiles.length === 8 && V.bridge.length === 8, "an accepted report doesn't draw"); }
    else t.assert(shown(R).h.includes("This report doesn't add up, so its figures aren't shown."), "a refused report doesn't say so");
  };
  await S.prop("any docs: never throws; refused with its reasons, or reconciles exactly with every deal in one bridge line at most", anyProp, { cases: 800, long: 60000 });

  // ---- 8. floating point. Every amount in a snapshot is a whole number of dollars (rounded at capture); the bridge
  // must come within half a dollar of the closing total (snapRound(total - closing) === 0), which for whole dollars is
  // exactly. Doubles can only break that when (pipeline deals) x (the gap between doubles at the total) / 2 reaches
  // half a dollar: never below a $1 trillion pipeline with the 5,000 deals the database allows in one snapshot.
  const bigProp = (t) => {
    const n = t.int(4000, 5000);   // each deal up to $200M, to the dollar: at most $1 trillion in all
    const rows = (k) => Array.from({ length: n }, (_, i) => ({ id: "d" + i, name: "Project " + i, stage: t.pick(k ? ["LOI", "LOI", "Dead", "Screening"] : ["LOI", "Dead", "Diligence"]), track: "Acquire", ev: t.int(1, 199999999) / 1e6, createdAt: T0 - DAY, lastActivityAt: T0, decisions: null }));
    const mk = (deals, at) => page.jsonb(X.snapBuild({ kind: "weekly", label: "", tz: "UTC", cutoff: at, capturedAt: at, capturedByName: "Corp Dev 1", rules: X.snapRulesNow(), deals }));
    const A = mk(rows(0), T0), B = mk(rows(1), T0 + 7 * DAY), R = X.snapReport(A, B);
    const exact = (d) => d.deals.filter((r) => PIPE.includes(r.stage)).reduce((s, r) => s + BigInt(Math.round(r.ev * 1e6)), 0n);
    t.assert(R.ok && BigInt(Math.round(R.TB.pipelineEv * 1e6)) === exact(B) && BigInt(Math.round(R.TA.pipelineEv * 1e6)) === exact(A), "a pipeline of up to 5,000 deals and $1 trillion didn't reconcile to the dollar", () => ({ ok: R.ok, why: R.why, n }));
    structure(t, R);
  };
  await S.prop("floating point: 5,000 deals and a pipeline of up to $1 trillion still reconcile to the dollar", bigProp, { cases: 3, long: 300, shrink: false });
  { // beyond that, a worst case made on purpose (each amount chosen to push the running sum the same way): the page
    // must refuse or be exact, never show figures that don't add up
    const r = P.rng(3); let sum = 0, exact = 0n; const vals = [];
    for (let i = 0; i < 5000; i++) { let best = 0, err = -Infinity;
      for (let k = 0; k < 40; k++) { const d = Math.floor(r() / 4294967296 * 2e9) + 1e9, e = (sum + d / 1e6) * 1e6 - Number(exact + BigInt(d)); if (e > err) { err = e; best = d; } }
      sum += best / 1e6; exact += BigInt(best); vals.push(best); }
    const row = (i, stage) => ({ id: "d" + i, name: "Project " + i, stage, track: "Acquire", ev: vals[i] / 1e6, createdAt: T0 - DAY, lastActivityAt: T0, decisions: null });
    const mk = (deals, at) => page.jsonb(X.snapBuild({ kind: "weekly", label: "", tz: "UTC", cutoff: at, capturedAt: at, capturedByName: "Corp Dev 1", rules: X.snapRulesNow(), deals }));
    const R = X.snapReport(mk(vals.map((_, i) => row(i, i % 2 ? "Dead" : "LOI")).filter((x) => x.stage === "Dead"), T0), mk(vals.map((_, i) => row(i, "LOI")), T0 + 7 * DAY));
    const off = BigInt(Math.round(R.TB.pipelineEv * 1e6)) - exact;
    // since the review (L1) the bridge check is relative, a part in a thousand million of the amounts: here, a few thousand
    // dollars on $10 trillion, far below the $1M the figures are drawn to, and the drawn lines still add up (R.p)
    S.ok("floating point: a worst case built on purpose (5,000 deals, about $10 trillion) is refused, or within a part in a thousand million and drawn so its lines add up", R.ok ? Math.abs(Number(off)) <= 1e-9 * Number(exact) * 2 + 1 && Number.isInteger(R.p) : R.why.length > 0, { ok: R.ok, why: R.why, off: String(off), p: R.p });
    if (process.env.PROP_VERBOSE || S.long) console.log(`     (that worst case: $${(Number(exact) / 1e12).toFixed(1)} trillion, the double sum is ${off} dollar(s) off, report ${R.ok ? "accepted" : "refused: " + R.why[0]})`);
  }

  // ---- 9. week cutoffs
  const defaultWeek = (C) => (t) => { const tz = genZone(t), sch = C.snapScheduleOf({ weekday: 5, time: "17:00", tz, since: "2020-01-01T00:00:00Z" }); weekChecks(t, C, sch, genInstant(t, tz), true); };
  await S.prop("cutoff: Friday 17:00 (the page's default) is that local day and time in every zone, across every clock change; weeks neither overlap nor leave a hole; the weekly id is stable", defaultWeek(fast.X), { cases: 500, long: 60000 });
  await S.prop("cutoff: the same answers with the platform's own Intl (no kept formatters)", (t) => {
    const tz = genZone(t), now = genInstant(t, tz), sch = { weekday: t.int(0, 6), time: t.pick(["17:00", "00:30", "02:30", "23:59"]), tz, since: "2020-01-01T00:00:00Z" };
    const a = real.X.snapScheduleOf(sch), b = fast.X.snapScheduleOf(sch);
    t.assert(real.X.snapLatestCutoff(a, now) === fast.X.snapLatestCutoff(b, now) && real.X.snapStepCutoff(now, a, -1) === fast.X.snapStepCutoff(now, b, -1) && real.X.snapWeekId(now, tz) === fast.X.snapWeekId(now, tz), "kept formatters changed an answer");
  }, { cases: 60, long: 1500 });
  const anyWeek = (C) => (t) => {
    const tz = genZone(t), time = t.weighted([[30, (t) => t.pick(["17:00", "09:00", "12:00", "00:00", "23:59"])], [70, (t) => String(t.int(0, 23)).padStart(2, "0") + ":" + String(t.int(0, 59)).padStart(2, "0")]]);
    const sch = C.snapScheduleOf({ weekday: t.int(0, 6), time, tz, since: "2020-01-01T00:00:00Z" }), now = genInstant(t, tz);
    // any day and time, clock changes included (the exclusion for prop_snapshot_cutoff is lifted); only a time that
    // doesn't happen on one of the three days (clocks gone forward through it) is left out, as it has no wall time to match
    const c = C.snapLatestCutoff(sch, now), day = (k) => new Date((dayNo(wall(c, tz).date) + k) * DAY).toISOString().slice(0, 10);   // the cutoff's own date, and a calendar week either side
    t.assume(c != null && [-7, 0, 7].every((k) => happens(day(k), time, tz)));
    weekChecks(t, C, sch, now, true);
  };
  await S.prop("cutoff: any weekday and time, across clock changes", anyWeek(fast.X), { cases: 300, long: 40000 });
  await S.prop("cutoff: the list of weeks since the schedule began is the chain of cutoffs, newest first, none before the start", (t) => {
    const tz = genZone(t), now = genInstant(t, tz), since = now - t.weighted([[60, (t) => t.int(0, 120) * DAY + t.int(0, DAY)], [20, 0], [20, (t) => -t.int(1, 10) * DAY]]), max = t.pick([undefined, 8, 1, 3, 520]);
    const sch = fast.X.snapScheduleOf({ weekday: 5, time: "17:00", tz, since: new Date(since).toISOString() }), list = fast.X.snapCutoffsAll([sch], now, max).map((x) => x.t), latest = fast.X.snapLatestCutoff(sch, now);
    t.note("zone, now, since, max", [tz, new Date(now).toISOString(), new Date(since).toISOString(), max]); t.note("weeks", list.map((x) => new Date(x).toISOString()));
    t.assert(list.length <= (max || 520) && list.every((x) => x >= since && x <= now), "a week before the start, after now, or too many");
    t.assert(list.length ? list[0] === latest : latest < since, "the newest week is not the latest cutoff");
    t.assert(list.every((x, i) => !i || fast.X.snapStepCutoff(list[i - 1], sch, -1) === x), "not a chain of weekly steps");
    if (list.length && list.length < (max || 520)) t.assert(fast.X.snapStepCutoff(list[list.length - 1], sch, -1) < since, "stopped before the start of the schedule");
    t.assert(new Set(list.map((x) => fast.X.snapWeekId(x, tz))).size === list.length, "two weeks share an id");
  }, { cases: 150, long: 10000 });
  await S.prop("cutoff: a stored schedule is read as a weekday, a time and a zone, or not at all (never thrown on)", (t) => {
    const x = t.weighted([[50, (t) => ({ weekday: t.pick([0, 5, 6, 7, -1, 2.5, "5", null]), time: t.pick(["17:00", "24:00", "7:00", "07:60", "23:59", "", 1700, null]), tz: t.pick(["UTC", "Europe/London", "Mars/Base", "", 5, null]), since: t.pick(["2026-10-01T00:00:00Z", "2026-10-01", "soon", 0, null]) })], [50, (t) => t.pick([null, undefined, 0, "x", [], {}])]]);
    t.note("stored", x); const s = X.snapScheduleOf(x);
    if (s) t.assert(Number.isInteger(s.weekday) && s.weekday >= 0 && s.weekday <= 6 && /^\d\d:\d\d$/.test(s.time) && s.h === +s.time.slice(0, 2) && s.mi === +s.time.slice(3) && s.h < 24 && s.mi < 60 && Number.isFinite(s.since) && typeof X.snapLatestCutoff(s, T0) === "number", "a schedule that can't be used was accepted", () => s);
  }, { cases: 300, long: 5000 });
  if (S.long) { // every week of every zone, 2024 to 2031, for the default cutoff
    let n = 0, bad = null; const from = Date.UTC(2024, 0, 1), C = fast.X;
    for (const tz of ALLZ) { const sch = C.snapScheduleOf({ weekday: 5, time: "17:00", tz, since: "2020-01-01T00:00:00Z" });
      for (let c = C.snapLatestCutoff(sch, Date.UTC(2031, 11, 31)); c > from && !bad;) { n++; const w = wall(c, tz), p = C.snapStepCutoff(c, sch, -1);
        if (w.wd !== 5 || w.hm !== "17:00" || w.s !== 0 || C.snapStepCutoff(p, sch, 1) !== c || C.snapLatestCutoff(sch, c) !== c || C.snapLatestCutoff(sch, c - 1) !== p || C.snapWeekId(c, tz) !== "wk-" + w.date || dayNo(w.date) - dayNo(wall(p, tz).date) !== 7) bad = [tz, new Date(c).toISOString(), w];
        c = p; } }
    S.ok(`cutoff: every Friday 17:00 from 2024 to 2031 in every one of the platform's ${ALLZ.length} zones (${n} weeks)`, !bad, bad);
  }

  // ---- 10. the checks have teeth: the same properties against copies of the page code broken on purpose
  const swap = (from, to) => (src) => { if (!src.includes(from)) return src; return src.replace(from, to); };
  const BROKEN = [
    ["exits leave at their closing EV", swap('line("exits","Exits",L.exits,x=>x.evOpen,-1)', 'line("exits","Exits",L.exits,x=>x.evClose,-1)'), reportProp],
    ["a blank EV counts as 0", swap('if(typeof v!=="string" || !v.trim()) return null; const x=+v;', 'if(v==null) return null; const x=+v;'), reportProp],
    ["back in the tracker decided by <=", swap("snapMs(c.createdAt) < atA", "snapMs(c.createdAt) <= atA"), reportProp],
    ["a reopened deal counted as new", swap("if(!oIn && cIn){ L.reopened.push({...base, back:false}); continue; }", "if(!oIn && cIn){ L.newDeals.push({...base, back:false}); continue; }"), reportProp],
    ["advances and regressions swapped", swap("(j>i ? L.advances : L.regressions)", "(j<i ? L.advances : L.regressions)"), reportProp],
    ["stalled a day late", swap("Math.floor((at-a)/SNAP_DAY_MS)>=n", "Math.floor((at-a)/SNAP_DAY_MS)>n"), reportProp],
    ["decisions summed when some are unknown", swap("dec.every(x=>Number.isInteger(x) && x>=0)", "dec.some(x=>Number.isInteger(x) && x>=0)"), reportProp],
    ["revisions not rounded to the dollar", swap("L.revisions.push({...base, delta:snapRound(b-a)})", "L.revisions.push({...base, delta:b-a})"), reportProp],
    ["EV not rounded at capture", swap("ev:ev==null||Math.abs(ev)>1e12?null:snapRound(ev)", "ev:ev==null?null:ev"), reportProp],
    ["a deal added and already out counted as new", swap("newCount:L.newDeals.length}", "newCount:L.newDeals.length+L.newOutside.length}"), reportProp],
    ["an empty tracker's decisions shown as 0", swap("decisionsOutstanding: dec.length && dec.every(", "decisionsOutstanding: dec.every("), reportProp],
    ["the rules compared as text", swap("if(!snapSame(A.rules, B.rules)) incomplete.push", "if(JSON.stringify(A.rules)!==JSON.stringify(B.rules)) incomplete.push"), pureProp],
    ["late after 16 minutes", swap("a-c>g", "a-c>g+60000"), reportProp],
    ["an empty pipeline shown as n/d", swap("allMissing:TA.pipelineDeals>0 && TA.pipelineEvMissing===TA.pipelineDeals}", "allMissing:TA.pipelineEvMissing===TA.pipelineDeals}"), shownProp],
    ["a pipeline with no EV at all shown as $0M", swap("allMissing:TB.pipelineDeals>0 && TB.pipelineEvMissing===TB.pipelineDeals}", "allMissing:false}"), shownProp],
    ["a line whose deals all lack EV shown as $0M", swap("allMissing:n>0 && m===n}", "allMissing:false}"), shownProp],
    ["the bridge drawn in whole $M whether or not it adds up", swap("if(lines.reduce((s,x)=>s+(x.allMissing?0:r(x.ev)),0)===(close.allMissing?0:r(close.ev))) return p; }", "return 0; }"), shownProp],
    ["a missing EV in a list shown as $0M", swap('const snapMoney = v => v==null ? "n/d" : money(v);', 'const snapMoney = v => money(v||0);'), shownProp],
    ["the exits tile counts reasons, not deals", swap("const exits=R.exitsByReason.reduce((s,g)=>s+g.n,0);", "const exits=R.exitsByReason.length;"), shownProp],
    ["the report sorts the stored deals in place", swap("const oBy=new Map(A.deals.map(r=>[r.id,r]))", "A.deals.sort((x,y)=>x.id<y.id?-1:1); const oBy=new Map(A.deals.map(r=>[r.id,r]))"), pureProp],
    ["the report reads the clock", swap("const atA=Date.parse((mA&&mA.capturedAt)||A.capturedAt)", "const atA=Math.min(Date.now(), Date.parse((mA&&mA.capturedAt)||A.capturedAt))"), pureProp],
    ["a snapshot against itself lists every deal as an advance", swap("if(i!==j) (j>i ? L.advances : L.regressions).push(base);", "if(i>=j) (j>i ? L.advances : L.regressions).push(base);"), selfProp],
    // (the tooth "the bridge check is skipped" is gone: since stored totals are checked in full and an EV past $1 trillion is
    // refused as unusable, no stored pair can make the bridge disagree with the closing total without failing those first;
    // the check stays in the page as a last line of defence)
    ["the opening totals are not checked", swap("if(!stored(TA, A.totals)) fails.push(", "if(false) fails.push("), tamperProp],
    ["stored totals checked on the EV and the count only", swap("Object.keys(T).every(k=>", "[\"pipelineEv\",\"pipelineDeals\"].every(k=>"), tamperProp],
    ["a deal whose EV was removed is also listed as revised", swap("else if(a!=null && b==null) L.cleared.push({...base, delta:a===0 ? 0 : -a});", "else if(a!=null && b==null){ L.cleared.push({...base, delta:-a}); L.revisions.push({...base, delta:0}); }"), anyProp],
    ["the closing total reads the opening rules", swap("oIn=snapInPipe(A,o), cIn=snapInPipe(B,c)", "oIn=snapInPipe(A,o), cIn=snapInPipe(A,c)"), anyProp],
    ["A to C misses a deal that left and came back", swap("const ids=[...new Set([...A.deals.map(r=>r.id), ...B.deals.map(r=>r.id)])];", "const ids=[...new Set(A.deals.map(r=>r.id))];"), chainProp],
  ];
  for (const [what, patch, prop] of BROKEN) { const e = load(patch); use(e); await S.caught(`teeth: caught when ${what}`, prop, { cases: 400 }); use(real); }
  const CUT_BROKEN = [
    ["the cutoff ignores the zone's clock changes", swap("if(fits.length) return Math.min(...fits);", "return g-snapOffset(Date.UTC(y,0,1),tz);")],
    ["the cutoff takes the earlier guess (the old defect, prop_snapshot_cutoff)", swap("if(fits.length) return Math.min(...fits);", "return Math.min(...cands);")],
    ["a week is always 168 hours", swap("function snapStepCutoff(t, sch, n){ const p=snapTzParts(t, sch.tz); const u=new Date(Date.UTC(p.y,p.mo-1,p.d+7*n)); return snapCutoffOn(u.getUTCFullYear(), u.getUTCMonth()+1, u.getUTCDate(), sch); }", "function snapStepCutoff(t, sch, n){ return t+n*7*SNAP_DAY_MS; }")],
    ["the cutoff itself belongs to the week before", swap("if(t<=now) return t; }", "if(t<now) return t; }")],
    ["the weekly id is the UTC date", swap('const snapWeekId = (cutoffMs, tz) => "wk-"+snapLocalDate(cutoffMs, tz);', 'const snapWeekId = (cutoffMs, tz) => "wk-"+new Date(cutoffMs).toISOString().slice(0,10);')],
  ];
  for (const [what, patch] of CUT_BROKEN) { const e = load(patch, FastIntl); await S.caught(`teeth: caught when ${what}`, defaultWeek(e.X), { cases: 400 }); }

  S.done();
})();
