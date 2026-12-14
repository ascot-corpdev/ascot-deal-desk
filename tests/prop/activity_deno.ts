// Helper for tests/web/prop_activity.test.cjs: the digest's copy of the activity rule
// (supabase/functions/digest/core.ts, the real file, imported here) run under Deno on cases the Node suite made up.
//   deno run --allow-read --node-modules-dir=none tests/prop/activity_deno.ts <cases.json>
// Reads the cases, prints one JSON line of answers. Values JSON can't hold travel tagged: {"$":"u"} undefined,
// {"$":"NaN"}, {"$":"+Inf"}, {"$":"-Inf"}, {"$":"-0"}, {"$":"map","v":[[key,value],...]}.
const core = await import(new URL("../../supabase/functions/digest/core.ts", import.meta.url).href);

// deno-lint-ignore no-explicit-any
type Any = any;
function dec(v: Any): Any {
  if (Array.isArray(v)) return v.map(dec);
  if (v && typeof v === "object") {
    if ("$" in v) return v.$ === "u" ? undefined : v.$ === "NaN" ? NaN : v.$ === "+Inf" ? Infinity : v.$ === "-Inf" ? -Infinity : v.$ === "-0" ? -0 : new Map(v.v.map(([k, x]: Any[]) => [dec(k), dec(x)]));
    const o: Any = {}; for (const k of Object.keys(v)) o[k] = dec(v[k]); return o;
  }
  return v;
}
function enc(v: Any): Any {
  if (v === undefined) return { $: "u" };
  if (typeof v === "number") return Number.isNaN(v) ? { $: "NaN" } : v === Infinity ? { $: "+Inf" } : v === -Infinity ? { $: "-Inf" } : Object.is(v, -0) ? { $: "-0" } : v;
  if (Array.isArray(v)) return v.map(enc);
  if (Object.prototype.toString.call(v) === "[object Map]") return { $: "map", v: [...v.entries()].map(([k, x]: Any[]) => [enc(k), enc(x)]).sort((a: Any, b: Any) => (JSON.stringify(a[0]) < JSON.stringify(b[0]) ? -1 : 1)) };
  if (v && typeof v === "object") { const o: Any = {}; for (const k of Object.keys(v)) o[k] = enc(v[k]); return o; }
  return v;
}
const tryIt = (f: () => Any) => { try { return { v: enc(f()) }; } catch (e) { return { e: (e as Error).name }; } };
// The same questions the Node suite asks the page's copy (tests/web/prop_activity.test.cjs, answers())
function answers(R: Any, c: Any) {
  const map = tryIt(() => R.actNotesByDeal(c.notes));
  let m: Any = null; try { m = R.actNotesByDeal(c.notes); } catch { /* answered above */ }
  return {
    is: (Array.isArray(c.notes) ? c.notes : []).map((n: Any) => tryIt(() => R.noteIsActivity(n))),
    map,
    act: c.deals.map((d: Any) => tryIt(() => R.dealActivityAt(d, m ? m.get(String(d.id)) ?? 0 : 0))),
    odd: c.deals.map((d: Any, i: number) => tryIt(() => R.dealActivityAt(d, c.last[i]))),
    stalled: c.pairs.map(([at, now]: Any[]) => tryIt(() => R.stalledAt(at, now))),
  };
}
const cases = JSON.parse(await Deno.readTextFile(Deno.args[0]));
console.log(JSON.stringify({ quiet: core.ACT_QUIET_KINDS, answers: cases.map((c: Any) => answers(core, dec(c))) }));
