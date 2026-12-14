// A small seeded property-testing kit for the randomised suites (tests/web/prop_*.test.cjs and
// tests/scripts/prop_*.test.mjs). No dependency, plain Node.
//
// How it works. A property is a function of one argument, the tape `t`. Every random decision is a draw from the
// tape (t.below(n), and the helpers built on it), and the tape remembers the numbers it handed out. A case is
// therefore fully described by (seed, case number), or by the list of numbers drawn. When a case fails, the kit
// shrinks that list (drops list elements, drops runs of numbers, lowers each number towards 0), replays the property
// on each shorter list and keeps any that still fails: because every helper reads "0" as its simplest answer (the
// shortest list, the first choice, false), the smallest list is the smallest failing case. No generator needs its own
// shrinker.
//
// Running.
//   node tests/web/prop_snapshot.test.cjs            default: a fixed seed, sized to finish in seconds
//   PROP_SEED=12345 node ...                         another seed ("random" picks one and prints it)
//   PROP_LONG=1 node ...                             the long mode: each property's `long` count
//   PROP_SCALE=3 node ...                            multiply whatever counts are in force
//   PROP_ONLY="bridge" node ...                      only properties whose name contains the text
//   PROP_ONLY="bridge" PROP_CASE=4711 node ...       one case again (the failure message prints this line)
//   PROP_TAPE=3,0,17 PROP_ONLY="bridge" node ...     replay an exact list of draws (the shrunk case)
//   PROP_VERBOSE=1                                   one line per property
// A failure prints the seed, the case number, the shrunk draws and whatever the property noted with t.note().
"use strict";

const DEFAULT_SEED = 20261213;

/* ---------- random numbers: mulberry32, the same on every machine ---------- */
function mix32(a) {
  a = (a + 0x6D2B79F5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return (t ^ (t >>> 14)) >>> 0;
}
function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function rng(seed) { let s = seed | 0; return () => { const out = mix32(s); s = (s + 0x6D2B79F5) | 0; return out; }; }

class Discard extends Error { constructor() { super("discarded"); this.discard = true; } }
class PropFailure extends Error { constructor(msg, detail) { super(msg); this.detail = detail; this.propFailure = true; } }

/* ---------- the tape ---------- */
class Tape {
  constructor(next, replay) { this.next = next; this.replay = replay || null; this.out = []; this.spans = []; this.notes = []; }
  /** An integer in [0, n). 0 is the simplest answer. n up to 2^53. */
  below(n) {
    n = Math.floor(n);
    if (!(n >= 1)) throw new Error("prop: below(" + n + ")");
    let v;
    if (this.replay) { v = this.out.length < this.replay.length ? this.replay[this.out.length] : 0; if (!(v >= 0)) v = 0; if (v >= n) v = n - 1; }
    else if (n === 1) v = 0;
    else if (n <= 4294967296) v = Math.floor(this.next() / 4294967296 * n);
    else v = Math.floor((this.next() * 2097152 + (this.next() >>> 11)) / 9007199254740992 * n);
    this.out.push(v);
    return v;
  }
  /** An integer in [lo, hi]; lo is the simplest. */
  int(lo, hi) { return lo + this.below(hi - lo + 1); }
  /** true with probability p; false is the simplest. */
  bool(p) { if (p == null) p = 0.5; const R = 4096, k = Math.round(p * R); return this.below(R) >= R - k; }
  /** true n times in d. */
  chance(n, d) { return this.below(d) >= d - n; }
  /** One of the values; the first is the simplest. */
  pick(arr) { return arr[this.below(arr.length)]; }
  /** pairs [[weight, value], ...]; the first is the simplest. A value that is a function is called with the tape. */
  weighted(pairs) {
    let total = 0; for (const p of pairs) total += p[0];
    let v = this.below(total);
    for (const p of pairs) { if (v < p[0]) return typeof p[1] === "function" ? p[1](this) : p[1]; v -= p[0]; }
    throw new Error("prop: weighted");
  }
  /** A list. avg is the mean length when max allows it; each element is a span the shrinker can drop whole. */
  list(elem, opt) {
    const min = (opt && opt.min) || 0, max = opt && opt.max != null ? opt.max : Infinity, avg = (opt && opt.avg) || 4, out = [];
    for (;;) {
      if (out.length >= max) break;
      const start = this.out.length;
      if (out.length >= min && this.below(avg + 1) === 0) break;
      out.push(elem(this, out.length));
      this.spans.push([start, this.out.length]);
    }
    return out;
  }
  /** The array in a random order; the given order is the simplest. */
  shuffle(arr) { const a = arr.slice(); for (let k = 0; k < a.length - 1; k++) { const j = k + this.below(a.length - k); const x = a[k]; a[k] = a[j]; a[j] = x; } return a; }
  /** A number in [0, 1) with 53 random bits. */
  unit() { return this.below(9007199254740992) / 9007199254740992; }
  /** Keep something to print if this case fails. */
  note(label, value) { this.notes.push([label, value]); }
  /** Skip this case (an assumption the generator couldn't meet). */
  assume(cond) { if (!cond) throw new Discard(); }
  /** Fail unless cond. */
  assert(cond, msg, detail) { if (!cond) throw new PropFailure(msg || "assertion failed", typeof detail === "function" ? detail() : detail); }
  /** Fail unless a and b are the same JSON. */
  same(a, b, msg) { const x = stable(a), y = stable(b); if (x !== y) throw new PropFailure(msg || "not the same", { got: clip(x, 1500), want: clip(y, 1500) }); }
}

/* JSON with keys in a fixed order, and the values JSON drops kept visible */
function stable(v) {
  return JSON.stringify(v, (k, x) => {
    if (x === undefined) return "__undefined__";
    if (typeof x === "number" && !Number.isFinite(x)) return "__" + String(x) + "__";
    if (typeof x === "bigint") return "__" + x + "n__";
    if (Object.is(x, -0)) return "__-0__";
    if (x instanceof Map) return { __map__: [...x.entries()].sort((a, b) => (stable(a[0]) < stable(b[0]) ? -1 : 1)) };
    if (x instanceof Set) return { __set__: [...x.values()] };
    if (x && typeof x === "object" && !Array.isArray(x)) return Object.fromEntries(Object.keys(x).sort().map((key) => [key, x[key]]));
    return x;
  });
}
function clip(s, n) { s = typeof s === "string" ? s : stable(s); return s === undefined ? "undefined" : s.length > n ? s.slice(0, n) + "… (" + s.length + " characters)" : s; }
const deepFreeze = (o) => { if (o && typeof o === "object" && !Object.isFrozen(o)) { Object.freeze(o); for (const k of Object.keys(o)) deepFreeze(o[k]); } return o; };

/* ---------- one run of a property on a tape ---------- */
async function runOnce(body, tape) {
  try {
    const r = body(tape);
    const v = r && typeof r.then === "function" ? await r : r;
    if (v === false) return { failed: true, error: new PropFailure("the property returned false") };
    return { failed: false };
  } catch (e) {
    if (e && e.discard) return { failed: false, discarded: true };
    return { failed: true, error: e };
  }
}
const smaller = (a, b) => { if (a.length !== b.length) return a.length < b.length; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i]; return false; };

/* ---------- shrinking: the shortest, lowest list of draws that still fails ---------- */
/* Two failures are the same kind when their messages match once the numbers are taken out: shrinking keeps to the
   kind it started with, so it can't wander off to some other failure of a degenerate case. */
const kindOf = (e) => String(e && e.propFailure ? e.message : (e && e.name) + ": " + (e && e.message)).replace(/[0-9]+/g, "#").slice(0, 120);
async function shrink(body, first, budget) {
  let best = first, evals = 0;
  const kind = kindOf(first.error), t0 = Date.now(), over = () => evals >= budget.evals || Date.now() - t0 > budget.ms;
  const attempt = async (cand) => {
    if (over()) return false;
    evals++;
    const tape = new Tape(null, cand), r = await runOnce(body, tape);
    if (r.failed && kindOf(r.error) === kind && smaller(tape.out, best.choices)) { best = { choices: tape.out, spans: tape.spans, notes: tape.notes, error: r.error }; return true; }
    return false;
  };
  const cut = (i, j) => best.choices.slice(0, i).concat(best.choices.slice(j));
  const set = (i, x) => { const c = best.choices.slice(); c[i] = x; return c; };
  for (let round = 0, improved = true; improved && !over() && round < 50; round++) {
    improved = false;
    // 1. whole list elements, the biggest first
    for (let again = true; again && !over();) {
      again = false;
      const spans = best.spans.slice().sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]) || b[0] - a[0]);
      for (const [s, e] of spans) { if (e > best.choices.length || e <= s) continue; if (await attempt(cut(s, e))) { improved = again = true; break; } if (over()) break; }
    }
    // 2. runs of draws anywhere
    for (const size of [16, 8, 4, 2, 1]) for (let i = best.choices.length - size; i >= 0 && !over(); i--) { if (i + size <= best.choices.length && await attempt(cut(i, i + size))) improved = true; }
    // 3. each draw towards 0
    for (let i = 0; i < best.choices.length && !over(); i++) {
      if (best.choices[i] === 0) continue;
      if (await attempt(set(i, 0))) { improved = true; continue; }
      let lo = 0;   // known not to do
      while (!over() && i < best.choices.length && best.choices[i] - lo > 1) {
        const mid = lo + Math.floor((best.choices[i] - lo) / 2);
        if (await attempt(set(i, mid))) improved = true; else lo = mid;
      }
    }
  }
  return { ...best, evals };
}

/* ---------- a suite ---------- */
function suite(title) {
  const env = process.env;
  let base = DEFAULT_SEED;
  if (env.PROP_SEED) base = /^(random|time)$/i.test(env.PROP_SEED) ? (Date.now() ^ (process.pid << 16)) >>> 0 : Number(env.PROP_SEED) >>> 0;
  const long = !!env.PROP_LONG && env.PROP_LONG !== "0", scale = env.PROP_SCALE ? Number(env.PROP_SCALE) : 1;
  const only = env.PROP_ONLY || "", oneCase = env.PROP_CASE != null && env.PROP_CASE !== "" ? Number(env.PROP_CASE) : null;
  const tapeIn = env.PROP_TAPE ? env.PROP_TAPE.split(",").map(Number) : null;
  const verbose = !!env.PROP_VERBOSE || long;
  const budget = { evals: Number(env.PROP_SHRINK_EVALS) || (long ? 4000 : 1500), ms: Number(env.PROP_SHRINK_MS) || (long ? 60000 : 15000) };
  const S = { title, seed: base, long, pass: 0, fail: 0, cases: 0, discards: 0, props: 0, failures: [], t0: Date.now() };
  const file = (process.argv[1] || "").replace(process.cwd() + "/", "");

  /** A plain check, as the other suites write them. */
  S.ok = (name, cond, detail) => { if (cond) { S.pass++; if (verbose) console.log("ok   " + name); } else { S.fail++; S.failures.push(name); console.log("FAIL " + name + "  " + clip(detail, 2000)); } return !!cond; };

  /** A property: body(t) run on `cases` tapes (opts.long of them in the long mode). */
  S.prop = async (name, body, opts) => {
    opts = opts || {};
    if (only && !name.includes(only)) return null;
    S.props++;
    let n = Math.max(1, Math.round((long ? (opts.long != null ? opts.long : (opts.cases || 100) * 20) : (opts.cases || 100)) * scale));
    const h = hashStr(name), seedOf = (i) => mix32((mix32(base ^ h) + i) | 0);
    const started = Date.now();
    let ran = 0, discards = 0, failure = null;
    const from = tapeIn ? 0 : oneCase != null ? oneCase : 0, to = tapeIn ? 1 : oneCase != null ? oneCase + 1 : n;
    for (let i = from; i < to; i++) {
      const tape = tapeIn ? new Tape(null, tapeIn) : new Tape(rng(seedOf(i)));
      const r = await runOnce(body, tape);
      if (r.discarded) { discards++; continue; }
      ran++;
      if (r.failed) { failure = { i, choices: tape.out, spans: tape.spans, notes: tape.notes, error: r.error }; break; }
    }
    S.cases += ran; S.discards += discards;
    if (!failure) {
      if (ran === 0 && !tapeIn && oneCase == null) { S.fail++; S.failures.push(name); console.log(`FAIL ${name}  every one of ${discards} cases was discarded: the generator never met its own assumption`); return { ok: false }; }
      S.pass++;
      if (verbose) console.log(`ok   ${name}  (${ran} case${ran === 1 ? "" : "s"}${discards ? `, ${discards} discarded` : ""}, ${Date.now() - started} ms)`);
      return { ok: true, cases: ran };
    }
    const small = opts.shrink === false ? { ...failure, evals: 0 } : await shrink(body, failure, budget);
    S.fail++; S.failures.push(name);
    const e = small.error || failure.error, msg = e && e.propFailure ? e.message : e && e.stack ? e.stack.split("\n").slice(0, 6).join("\n    ") : String(e);
    console.log(`FAIL ${name}`);
    console.log(`  seed ${base}, case ${failure.i} (of ${n}); again: PROP_SEED=${base} PROP_ONLY=${JSON.stringify(name)} PROP_CASE=${failure.i} node ${file}`);
    console.log(`  shrunk from ${failure.choices.length} draws to ${small.choices.length} in ${small.evals} tries; the shrunk case again: PROP_TAPE=${small.choices.join(",") || "0"} PROP_ONLY=${JSON.stringify(name)} node ${file}`);
    console.log(`  what failed: ${msg}`);
    if (e && e.detail !== undefined) console.log(`  detail: ${clip(e.detail, 3000)}`);
    for (const [k, v] of small.notes) console.log(`  ${k}: ${clip(v, 3000)}`);
    return { ok: false, failure: small };
  };

  /**
   * The other way round, to show a property has teeth: `body` runs against code broken on purpose, and this check
   * passes only if some case fails within `cases` tries (nothing is shrunk or printed when it does).
   */
  S.caught = async (name, body, opts) => {
    opts = opts || {};
    if (only && !name.includes(only)) return null;
    const n = Math.max(1, Math.round((opts.cases || 300) * (long ? (opts.longFactor || 3) : 1))), h = hashStr(name);
    for (let i = 0; i < n; i++) {
      const r = await runOnce(body, new Tape(rng(mix32((mix32(base ^ h) + i) | 0))));
      if (r.failed) { S.pass++; S.caughtAt = (S.caughtAt || 0) + i + 1; if (verbose) console.log(`ok   ${name}  (caught at case ${i})`); return { ok: true, at: i }; }
    }
    S.fail++; S.failures.push(name);
    console.log(`FAIL ${name}  the broken code got through ${n} cases unnoticed`);
    return { ok: false };
  };

  /** The summary line tests/run.mjs reads, and the exit code. */
  S.done = () => {
    const ms = Date.now() - S.t0;
    console.log(`${title}: ${S.cases} random cases across ${S.props} propert${S.props === 1 ? "y" : "ies"}, seed ${base}${long ? ", long mode" : ""}${scale !== 1 ? `, scale ${scale}` : ""}, ${(ms / 1000).toFixed(1)} s`);
    console.log(`${S.pass} passed, ${S.fail} failed`);
    process.exitCode = S.fail ? 1 : 0;
    return S.fail === 0;
  };
  return S;
}

module.exports = { suite, Tape, rng, mix32, hashStr, stable, clip, deepFreeze, PropFailure, Discard, DEFAULT_SEED };
