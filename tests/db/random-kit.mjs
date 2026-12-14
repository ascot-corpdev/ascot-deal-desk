// What the randomised database suites share (trash_random.test.mjs, snapshots_random.test.mjs): a seeded generator of
// random numbers (the same seed gives the same sequence on every machine), a shrinker that cuts a failing list of
// operations down to a short one that still fails, and the environment variables both suites read.
//
//   <NAME>_SEED=<number>     the first sequence's seed (sequence i uses seed + i); "random" picks one and prints it
//   <NAME>_RUNS=<n>          how many sequences (default: the suite's own, sized to finish well inside a minute)
//   <NAME>_MINUTES=<m>       long mode: keep running new seeds for m minutes of wall time (overrides RUNS)
//   <NAME>_REPLAY=<file>     run one saved list of operations (a file a failure wrote under tests/out/)
//   <NAME>_KNOWN=1           also run what the suite steers round because it is a known defect with its own
//                            *.pending.mjs test (the run is then expected to fail until that defect is fixed);
//                            or a comma-separated list of those tests' names, to stop steering round only those
//                            (after fixing one: <NAME>_KNOWN=trash_restore_race should then pass)

/** mulberry32: small, fast, and good enough to pick operations. */
export function rng(seed) {
  let a = seed >>> 0;
  const rnd = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const R = {
    rnd,
    int: (n) => Math.floor(rnd() * n),
    chance: (p) => rnd() < p,
    pick: (list) => list[Math.floor(rnd() * list.length)],
    /** [[value, weight], ...]: one value, as often as its weight says (weights of 0 never). */
    weighted(pairs) {
      const total = pairs.reduce((n, p) => n + p[1], 0);
      let x = rnd() * total;
      for (const [v, w] of pairs) { if (w <= 0) continue; x -= w; if (x < 0) return v; }
      return pairs[pairs.length - 1][0];
    },
    shuffle(list) { const a2 = [...list]; for (let i = a2.length - 1; i > 0; i--) { const k = Math.floor(rnd() * (i + 1)); [a2[i], a2[k]] = [a2[k], a2[i]]; } return a2; },
    subset: (list, p = 0.5) => list.filter(() => rnd() < p),
  };
  return R;
}

/** What a suite's run should be, from its environment variables. */
export function runPlan(name, env, { runs, seed }) {
  const v = (k) => String(env[`${name}_${k}`] ?? "").trim();
  const minutes = Number(v("MINUTES")) || 0;
  const given = v("SEED");
  const base = given === "random" || (!given && minutes) ? (Date.now() ^ (process.pid << 12)) >>> 0 : given ? Number(given) >>> 0 : seed;
  const known = v("KNOWN").split(",").map((x) => x.trim()).filter(Boolean);
  /** Is this known defect to be run into rather than steered round? */
  const faces = (defect) => known.includes("1") || known.includes(defect);
  return { base, runs: Number(v("RUNS")) || runs, minutes, replay: v("REPLAY") || null, known: known.length > 0, faces, seedGiven: !!given };
}

/**
 * Cuts a failing list down (delta debugging): removes ever smaller runs of operations while what is left still
 * fails. fails(list) -> null when it passes, or {at: index of the failing operation, ...} when it fails the same
 * way; whatever follows the failing operation is dropped at once. Stops at `tries` replays.
 */
export async function shrink(list, fails, { tries = 300 } = {}) {
  let cur = list, n = 2, used = 0;
  while (cur.length >= 2 && used < tries) {
    const size = Math.ceil(cur.length / n);
    let cutOne = false;
    for (let i = 0; i < cur.length && used < tries; i += size) {
      const cand = [...cur.slice(0, i), ...cur.slice(i + size)];
      if (!cand.length) continue;
      used++;
      const f = await fails(cand);
      if (f) { cur = cand.slice(0, f.at + 1); n = Math.max(n - 1, 2); cutOne = true; break; }
    }
    if (!cutOne) { if (size <= 1) break; n = Math.min(n * 2, cur.length); }
  }
  return { list: cur, tries: used };
}
