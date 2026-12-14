// Randomised checks of the deal activity rule: the page's copy (web/index.html between "activity-rule-begin" and
// "activity-rule-end") against the weekly digest's (supabase/functions/digest/core.ts). Both are the real code: the
// page's block is cut from the page, and the digest's file is imported as it is, here under Node (which strips the
// types) and, when Deno is there (DENO_BIN, or deno on the PATH), again under Deno, where it really runs. Plain Node
// otherwise; no browser. Seeded, failures shrunk (tests/prop/prop.cjs).
//
// Notes and deals of every kind are made up: every note kind and near-misses, kinds that aren't text, missing
// fields, ids that aren't text, times that are seconds, text, lists, in the future, not numbers at all. For each the
// two copies must give the same answer, or fail the same way. On clean values both must also be the rule as its
// comment states it, written a third time here.
"use strict";
const { spawnSync } = require("child_process"), fs = require("fs"), path = require("path"), { pathToFileURL } = require("url");
const P = require("../prop/prop.cjs"), page = require("../prop/page.cjs");

const clock = { now: null };
const { X: PAGE } = page.run([page.block("activity-rule")], ["noteIsActivity", "actNotesByDeal", "dealActivityAt", "stalledAt", "STALL_DAYS", "DAY_MS", "ACT_QUIET_KINDS"], { Date: page.fakeDate(clock), Math: page.quietMath() });
const { X: PG } = page.run([page.cut("const STAGES = ", "/* ---------- example data")], ["ACTIVE", "normDeal"], {});
const CORE_FILE = path.join(page.ROOT, "supabase", "functions", "digest", "core.ts");
const DAY = 86400000, NOW = Date.parse("2026-11-09T07:17:00Z");

/* ---------- values JSON can't hold, tagged for the trip to Deno and back (tests/prop/activity_deno.ts) ---------- */
function enc(v) {
  if (v === undefined) return { $: "u" };
  if (typeof v === "number") return Number.isNaN(v) ? { $: "NaN" } : v === Infinity ? { $: "+Inf" } : v === -Infinity ? { $: "-Inf" } : Object.is(v, -0) ? { $: "-0" } : v;
  if (Array.isArray(v)) return v.map(enc);
  if (Object.prototype.toString.call(v) === "[object Map]") return { $: "map", v: [...v.entries()].map(([k, x]) => [enc(k), enc(x)]).sort((a, b) => (JSON.stringify(a[0]) < JSON.stringify(b[0]) ? -1 : 1)) };
  if (v && typeof v === "object") { const o = {}; for (const k of Object.keys(v)) o[k] = enc(v[k]); return o; }
  return v;
}
const tryIt = (f) => { try { return { v: enc(f()) }; } catch (e) { return { e: e.name }; } };
/* Every question asked of one copy, for one made-up tracker */
function answers(R, c) {
  const map = tryIt(() => R.actNotesByDeal(c.notes));
  let m = null; try { m = R.actNotesByDeal(c.notes); } catch { /* answered above */ }
  return {
    is: (Array.isArray(c.notes) ? c.notes : []).map((n) => tryIt(() => R.noteIsActivity(n))),
    map,
    act: c.deals.map((d) => tryIt(() => R.dealActivityAt(d, m ? m.get(String(d.id)) ?? 0 : 0))),
    odd: c.deals.map((d, i) => tryIt(() => R.dealActivityAt(d, c.last[i]))),
    stalled: c.pairs.map(([at, now]) => tryIt(() => R.stalledAt(at, now))),
  };
}

/* ---------- made-up notes and deals ---------- */
const KINDS = ["Update", "Call", "Email", "Meeting", "Diligence", "Board / IC", "Decision", "Answer", "Note"];
const genKind = (t) => t.weighted([[40, (t) => t.pick(KINDS)], [16, (t) => t.pick(["Question", "Alert"])], [8, (t) => t.pick(["question", "ALERT", " Question", "Question ", "Alert\n", "Questions", "Quest​ion", "Αlert", "Question,Alert"])],
  [6, undefined], [4, null], [4, ""], [8, (t) => t.pick([0, 1, -1, NaN, true, false])],
  [12, (t) => t.pick([["Question"], ["Alert"], ["Update"], [], ["Question", "Alert"], [["Question"]], {}, { kind: "Question" }, [null], [undefined]])], [2, (t) => t.pick([{ toString: 1 }, { valueOf: 1, toString: null }])]]);
const genTime = (t, now) => t.weighted([[38, (t) => now - t.int(0, 70 * DAY)], [10, (t) => now - 30 * DAY + t.pick([0, 1, -1])], [6, (t) => now + t.int(1, 10 * DAY)], [6, undefined], [4, null], [4, 0],
  [4, (t) => t.pick([NaN, Infinity, -Infinity, -1, -0, 1e308, 2 ** 53, 0.5])], [4, 1700000000], [3, (t) => 1e11 + t.pick([0, 1, -1])],
  [6, (t) => t.pick([String(now - 5 * DAY), " " + (now - 40 * DAY) + " ", "1.79e12", "0x1A0B1C2D3E4", "1,790,000,000,000"])], [4, (t) => t.pick(["2026-11-01", "2026-11-01T00:00:00Z", "yesterday", ""])],
  [4, (t) => t.pick([[now - 2 * DAY], [now, now], [], [String(now - DAY)], [[now - DAY]]])], [3, (t) => t.pick([true, false])], [2, (t) => t.pick([{}, { valueOf: 1 }, { toString: null }])], [2, (t) => now - 3 * DAY + 0.5]]);
const genId = (t, i) => t.weighted([[80, "d" + i], [5, i], [5, String(i)], [4, " d" + i], [3, ""], [3, null]]);
const genRef = (t, ids) => t.weighted([[70, (t) => (ids.length ? t.pick(ids) : "d0")], [6, ""], [5, null], [5, undefined], [4, 0], [3, (t) => [ids.length ? t.pick(ids) : "d0"]], [3, "nobody"], [2, {}], [2, true]]);
function genTracker(t, opt) {
  const now = NOW + t.int(-200, 200) * DAY + t.int(0, DAY - 1), clean = opt && opt.clean;
  const deals = t.list((t, i) => { const d = { id: clean ? "d" + i : genId(t, i), codename: "Project " + i, stage: t.pick(["Screening", "NDA signed", "LOI", "IOI", "Diligence", "Closed", "Signed", "Dead", "On hold"]) };
    for (const k of ["createdAt", "updatedAt", "activityAt"]) if (t.chance(k === "activityAt" ? 35 : 80, 100)) d[k] = clean ? t.weighted([[80, (t) => now - t.int(0, 70 * DAY)], [10, (t) => now - 30 * DAY + t.pick([0, 1, -1])], [10, (t) => now + t.int(1, DAY)]]) : genTime(t, now);
    return d; }, { avg: 4, max: 30 });
  const ids = deals.map((d) => d.id);
  const note = (t, j) => { const n = { id: "n" + j, dealId: clean ? (ids.length ? t.pick(ids) : "d0") : genRef(t, ids) };
    if (clean) { n.kind = t.pick([...KINDS, "Question", "Alert", "Question", "Alert"]); n.createdAt = now - t.int(0, 70 * DAY); return n; }
    if (t.chance(9, 10)) n.kind = genKind(t); if (t.chance(9, 10)) n.createdAt = genTime(t, now); if (t.chance(1, 10)) n.bankerId = "b1";
    return t.chance(1, 40) ? t.pick([null, undefined, 0, "note", 5, []]) : n; };
  const notes = clean ? t.list(note, { avg: 6, max: 40 }) : t.weighted([[92, (t) => t.list(note, { avg: 6, max: 40 })], [4, null], [4, undefined]]);
  // a last-note time handed in from outside (dealActivityAt's second argument), and at/now pairs for the 30-day line
  const last = deals.map(() => (clean ? 0 : genTime(t, now)));
  const pairs = t.list((t) => { const at = t.weighted([[60, (t) => now - t.int(0, 70 * DAY)], [20, (t) => now - 30 * DAY + t.pick([0, 1, -1])], [10, 0], [10, (t) => t.pick([now + DAY, NaN, undefined, null, -5, Infinity, "soon"])]]);
    return [at, t.weighted([[80, now], [15, (t) => now + t.int(-DAY, DAY)], [5, (t) => t.pick([NaN, 0, undefined])]])]; }, { avg: 3, max: 8 });
  return { now, deals, notes, last, pairs };
}

/* ---------- the rule as its comment states it, for clean values (numbers in milliseconds, or missing) ---------- */
function ruleByTheBook(c) {
  const out = new Map();
  for (const d of c.deals) {
    const edit = d.activityAt > 0 ? d.activityAt : d.updatedAt > 0 ? d.updatedAt : 0;
    const notes = c.notes.filter((n) => n.dealId === d.id && n.kind !== "Question" && n.kind !== "Alert").map((n) => n.createdAt);
    const at = Math.max(edit, d.createdAt > 1e11 ? d.createdAt : 0, 0, ...notes);
    out.set(d.id, { at, stalled: at > 0 && Math.floor((c.now - at) / DAY) >= 30 });
  }
  return out;
}

(async () => {
  const S = P.suite("web/prop_activity");
  // the digest's copy, the real file, under Node
  let CORE = null, why = "";
  try { CORE = await import(pathToFileURL(CORE_FILE).href); } catch (e) { why = String(e && e.message || e).split("\n")[0]; }
  if (!CORE) console.log(`web/prop_activity: this Node can't import the digest's TypeScript file as it is (${why}); the comparison runs under Deno only`);
  S.ok("the page's block is found; the same threshold and quiet kinds in both copies", PAGE.STALL_DAYS === 30 && PAGE.DAY_MS === DAY && (!CORE || JSON.stringify([...PAGE.ACT_QUIET_KINDS]) === JSON.stringify(CORE.ACT_QUIET_KINDS)), [PAGE.STALL_DAYS, PAGE.DAY_MS]);

  const agree = (t, c) => { const a = answers(PAGE, c), b = answers(CORE, c);
    for (const k of Object.keys(a)) t.assert(JSON.stringify(a[k]) === JSON.stringify(b[k]), `the two copies differ on ${k}`, () => { const x = [].concat(a[k]), y = [].concat(b[k]), i = x.findIndex((v, q) => JSON.stringify(v) !== JSON.stringify(y[q])); return { at: i, page: x[i], digest: y[i] }; }); };
  if (CORE) {
    await S.prop("two copies: the same answer for any notes and deals (every kind, missing fields, kinds and ids that aren't text, odd, future and invalid times)", (t) => {
      const c = genTracker(t); t.note("tracker", enc(c)); agree(t, c);
    }, { cases: 3000, long: 150000 });

    await S.prop("the rule: on clean values both copies are the rule as written (latest of added, last genuine edit, last note that counts; stalled at 30 whole days)", (t) => {
      const c = genTracker(t, { clean: true }), want = ruleByTheBook(c); t.note("tracker", c);
      for (const [name, R] of [["page", PAGE], ["digest", CORE]]) { const m = R.actNotesByDeal(c.notes);
        for (const d of c.deals) { const at = R.dealActivityAt(d, m.get(String(d.id)) || 0), w = want.get(d.id);
          t.assert(at === w.at && R.stalledAt(at, c.now) === w.stalled, `${name}: deal ${d.id}`, () => ({ got: [at, R.stalledAt(at, c.now)], want: w })); } }
    }, { cases: 1500, long: 60000 });

    await S.prop("the CEO's page: without the Alert notes (which that login can't read) every deal's activity is the same, in both copies", (t) => {
      const c = genTracker(t), seen = Array.isArray(c.notes) ? c.notes.filter((n) => !(n && n.kind === "Alert")) : c.notes; t.note("tracker", enc(c));
      for (const R of [PAGE, CORE]) { const a = answers(R, c), b = answers(R, { ...c, notes: seen }); t.assert(JSON.stringify(a.act) === JSON.stringify(b.act), "an Alert note moved a deal's activity", () => [a.act, b.act]); }
    }, { cases: 1000, long: 40000 });

    await S.prop("the digest's stalled deals are the page's: the same deals, the same days quiet", (t) => {
      const c = genTracker(t, { clean: true }); t.note("tracker", c);
      // the page: rows as its loader leaves them (normDeal reads the retired stage names), then isInactive's two halves
      const rows = c.deals.map((d) => PG.normDeal({ ...d }, true)), m = PAGE.actNotesByDeal(c.notes);
      const mine = rows.filter((d) => PG.ACTIVE.includes(d.stage) && PAGE.stalledAt(PAGE.dealActivityAt(d, m.get(String(d.id)) || 0), c.now)).map((d) => `${d.codename} quiet for ${Math.floor((c.now - PAGE.dealActivityAt(d, m.get(String(d.id)) || 0)) / DAY)} days`);
      const g = CORE.buildDigest({ deals: c.deals, bankers: [], notes: c.notes, history: [], now: c.now });
      const theirs = [...g.text.matchAll(/^- (Project \d+) \([^)]*\): quiet for (\d+) days/gm)].map((x) => `${x[1]} quiet for ${x[2]} days`);
      t.assert(g.counts.stalled === mine.length && JSON.stringify(theirs.slice().sort()) === JSON.stringify(mine.slice().sort()), "the digest and the page disagree about which deals are stalled", () => ({ digest: theirs, page: mine }));
    }, { cases: 800, long: 30000 });
  }

  // ---- the digest's copy where it really runs: under Deno, one batch of cases, each answer compared with the page's
  const deno = process.env.DENO_BIN || "deno";
  if (spawnSync(deno, ["--version"], { stdio: "ignore" }).status !== 0) {
    console.log("web/prop_activity: Deno not found (set DENO_BIN); the digest's copy was " + (CORE ? "run under Node only" : "NOT run at all"));
    if (!CORE) S.ok("the digest's copy could be run somewhere (Node 22.18 or later, or Deno)", false, why);
  } else {
    const n = S.long ? 20000 : 1500, cases = [], out = path.join(page.ROOT, "tests", "out"); fs.mkdirSync(out, { recursive: true });
    for (let i = 0; i < n; i++) cases.push(genTracker(new P.Tape(P.rng(P.mix32(S.seed + i)))));
    const file = path.join(out, `prop_activity_cases_${process.pid}.json`); fs.writeFileSync(file, JSON.stringify(cases.map(enc)));
    const r = spawnSync(deno, ["run", "--allow-read", "--node-modules-dir=none", path.join(page.ROOT, "tests", "prop", "activity_deno.ts"), file], { encoding: "utf8", maxBuffer: 1 << 30, timeout: 10 * 60000 });
    fs.rmSync(file, { force: true });
    let got = null; try { got = JSON.parse(r.stdout); } catch { /* reported below */ }
    S.ok("Deno ran the digest's own file on the batch", r.status === 0 && !!got && got.answers.length === n, (r.stderr || r.stdout || "").slice(0, 600));
    if (got) {
      S.ok("under Deno: the same quiet kinds as the page", JSON.stringify(got.quiet) === JSON.stringify([...PAGE.ACT_QUIET_KINDS]), got.quiet);
      let bad = null; for (let i = 0; i < n && !bad; i++) { const a = JSON.stringify(answers(PAGE, cases[i])); if (a !== JSON.stringify(got.answers[i])) bad = { case: i, seed: S.seed, tracker: enc(cases[i]), page: JSON.parse(a), digest: got.answers[i] }; }
      S.ok(`under Deno: the digest's copy gives the page's answers on ${n} made-up trackers (seed ${S.seed})`, !bad, bad && JSON.stringify(bad).slice(0, 3000));
      S.cases += n;
    }
  }

  // ---- teeth: a page copy changed on purpose must be caught
  if (CORE) for (const [what, from, to] of [
    ["an Alert counts as activity", 'const ACT_QUIET_KINDS=["Question","Alert"];', 'const ACT_QUIET_KINDS=["Question"];'],
    ["the kind is compared without being read as text", "!ACT_QUIET_KINDS.includes(String(n.kind ?? \"\"))", "!ACT_QUIET_KINDS.includes(n.kind)"],
    ["a time in seconds counts as when the deal was added", "c>1e11?c:0", "c"],
    ["updatedAt beats a stored activityAt", "actNum(d.activityAt) || actNum(d.updatedAt)", "Math.max(actNum(d.activityAt), actNum(d.updatedAt))"],
    ["stalled a day late", "Math.floor((now-at)/DAY_MS)>=STALL_DAYS", "Math.floor((now-at)/DAY_MS)>STALL_DAYS"],
    ["a note with dealId 0 is skipped", 'n.dealId==null || n.dealId===""', '!n.dealId'],
    ["a negative time counts", "Number.isFinite(x) && x>0 ? x : 0", "Number.isFinite(x) ? x : 0"],
  ]) {
    const src = page.block("activity-rule"); if (!src.includes(from)) { S.ok(`teeth: the text to break is still in the page (${what})`, false, from); continue; }
    const { X: BAD } = page.run([src.replace(from, to)], ["noteIsActivity", "actNotesByDeal", "dealActivityAt", "stalledAt"], { Date: page.fakeDate(clock), Math: page.quietMath() });
    await S.caught(`teeth: caught when ${what}`, (t) => { const c = genTracker(t), a = answers(BAD, c), b = answers(CORE, c); t.assert(JSON.stringify(a) === JSON.stringify(b), "differ"); }, { cases: 600 });
  }
  S.done();
})();
