// The randomised suites' own kit (tests/prop/prop.cjs), checked: the same seed gives the same cases on any run, a
// different seed gives others, a failing case is shrunk to the smallest one, the shrunk list of draws replays to the
// same failure, a property that never fails passes, and a check on code broken on purpose fails if nothing is caught.
import P from "../prop/prop.cjs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

let pass = 0, fail = 0; const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("FAIL " + n + "  " + JSON.stringify(x)); } };
const draws = (seed, n = 50) => { const t = new P.Tape(P.rng(seed)); return Array.from({ length: n }, () => t.below(1000)); };
ok("the same seed, the same numbers", JSON.stringify(draws(7)) === JSON.stringify(draws(7)));
ok("another seed, other numbers", JSON.stringify(draws(7)) !== JSON.stringify(draws(8)));
ok("the first numbers of seed 7 are the ones written here (the generator is the same on every machine)", JSON.stringify(draws(7, 5)) === JSON.stringify([11, 61, 976, 699, 521]), draws(7, 5));
{ const t = new P.Tape(P.rng(1)); const xs = Array.from({ length: 2000 }, () => t.int(3, 9)), big = t.below(2 ** 50);
  ok("int(lo, hi) stays within its bounds and reaches both; below() takes ranges past 32 bits", Math.min(...xs) === 3 && Math.max(...xs) === 9 && big >= 0 && big < 2 ** 50 && Number.isInteger(big), [Math.min(...xs), Math.max(...xs), big]); }
{ const t = new P.Tape(null, []); ok("a replayed tape that has run out answers with the simplest choice", t.int(5, 9) === 5 && t.bool() === false && t.pick(["a", "b"]) === "a" && t.list((t) => t.int(0, 9)).length === 0 && t.weighted([[1, "first"], [9, "second"]]) === "first"); }
{ const t = new P.Tape(null, [3, 2, 1, 1, 7, 0]); const a = t.shuffle([1, 2, 3, 4]), l = t.list((t) => t.int(0, 9));
  ok("a tape replays what it is given, and a shuffle is a rearrangement", a.slice().sort().join() === "1,2,3,4" && l.join() === "7" && t.spans.length === 1, [a, l]); }

// the runner itself, in a child process so its FAIL lines and exit code are its own
if (process.argv[2] === "child") {
  const S = P.suite("kit-child");
  await S.prop("passes", (t) => { const a = t.int(-9, 9), b = t.int(-9, 9); t.assert(a + b === b + a); }, { cases: 200 });
  await S.prop("fails and shrinks", (t) => { const xs = t.list((t) => t.int(0, 1000), { avg: 20 }); t.note("xs", xs); t.assert(!(xs.filter((x) => x > 500).length >= 2 && xs.includes(7)), "two big and a 7"); }, { cases: 100000 });
  await S.caught("teeth: catches a wrong sum", (t) => { t.assert(t.int(0, 9) + 1 !== 5, "five"); }, { cases: 200 });
  await S.caught("teeth: nothing to catch", (t) => { t.assert(t.int(0, 9) >= 0); }, { cases: 50 });
  S.done();
} else {
  const me = fileURLToPath(import.meta.url), run = (env) => spawnSync(process.execPath, [me, "child"], { encoding: "utf8", env: { PATH: process.env.PATH, ...env } });
  const a = run({ PROP_SEED: "11" }), b = run({ PROP_SEED: "11" }), c = run({ PROP_SEED: "12" });
  ok("a run: one property passes, one fails, one broken copy is caught, one isn't; exit code 1", a.status === 1 && /2 passed, 2 failed/.test(a.stdout), a.stdout.slice(-300));
  ok("the failure is shrunk to the smallest case: two numbers just over 500 and a 7", /xs: \[501,501,7\]|xs: \[501,7,501\]|xs: \[7,501,501\]/.test(a.stdout), a.stdout.split("\n").filter((l) => /xs:/.test(l)));
  ok("it prints the seed, the case, and the line that runs it again", /seed 11, case \d+/.test(a.stdout) && /PROP_SEED=11 PROP_ONLY="fails and shrinks" PROP_CASE=\d+/.test(a.stdout) && /PROP_TAPE=[\d,]+/.test(a.stdout));
  const strip = (s) => s.replace(/in \d+ tries|\d+\.\d s|\d+ ms/g, "");
  ok("the same seed prints the same run; another seed finds its failure at another case", strip(a.stdout) === strip(b.stdout) && a.stdout.match(/case (\d+)/)[1] !== c.stdout.match(/case (\d+)/)[1], [a.stdout.match(/case (\d+)/)[1], c.stdout.match(/case (\d+)/)[1]]);
  const tape = a.stdout.match(/PROP_TAPE=([\d,]+)/)[1], r = run({ PROP_TAPE: tape, PROP_ONLY: "fails and shrinks" });
  ok("the shrunk draws replay to the same failure", r.status === 1 && /what failed: two big and a 7/.test(r.stdout) && /xs: \[/.test(r.stdout), r.stdout.slice(0, 400));
  const one = run({ PROP_SEED: "11", PROP_ONLY: "passes" });
  ok("PROP_ONLY runs only the properties named", one.status === 0 && /1 passed, 0 failed/.test(one.stdout), one.stdout);
  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
