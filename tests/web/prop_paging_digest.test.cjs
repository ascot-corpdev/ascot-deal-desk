// Randomised checks of the weekly digest's own paged reader (readPaged in supabase/functions/digest/index.ts), a second
// copy of the page's, under plain Node against the same simulated table as tests/web/prop_paging.test.cjs. The function
// is cut from the file by its own text and its type annotations are taken off by Node itself
// (module.stripTypeScriptTypes), so it is the function's real code; PAGE is handed in so page sizes from 1 to 1,000 can
// be tried. On a Node without that (before 22.13) the suite prints one line and passes with nothing checked.
//
// The digest has no follow-up read: it is one email. So what must hold is what the read alone gives while the table
// changes between its pages: every row there unchanged from the first request to the last is returned exactly once;
// no version of a row twice; a row returned twice comes older copy first (the function keeps the later one); it ends;
// and a failed page stops it with an error that names the table, never with part of the table.
"use strict";
const fs = require("fs"), path = require("path"), mod = require("module");
const P = require("../prop/prop.cjs"), page = require("../prop/page.cjs");
const { Table, client } = require("../prop/paging-sim.cjs");

(async () => {
  const S = P.suite("web/prop_paging_digest");
  if (typeof mod.stripTypeScriptTypes !== "function") { console.log("web/prop_paging_digest: skipped (this Node can't take the types off a TypeScript function; needs 22.13 or later)"); console.log("0 passed, 0 failed"); return; }
  const src = fs.readFileSync(path.join(page.ROOT, "supabase", "functions", "digest", "index.ts"), "utf8");
  const a = src.indexOf("const pgQuote = "), b = src.indexOf("const json = ", a);
  S.ok("the digest's reader is found in its file, with its page size", a > 0 && b > a && /export const PAGE = 1000;/.test(src), [a, b]);
  const warn = process.emitWarning; process.emitWarning = () => {};   // stripTypeScriptTypes says it is experimental, once
  const js = mod.stripTypeScriptTypes(src.slice(a, b).replace(/^export /gm, "")); process.emitWarning = warn;
  const reader = (PAGE, patch) => new Function("PAGE", (patch ? patch(js) : js) + "\nreturn readPaged;")(PAGE);

  const genId = (t, i) => t.weighted([[90, "n" + String(i).padStart(4, "0")], [10, (t) => t.pick(['odd,id."x"(1)', "zz last", 'q"uote', "back\\slash", "a,b", "(paren)", "é"]) + i]]);
  const prop = (patch) => async (t) => {
    const dataPage = t.weighted([[30, (t) => t.int(1, 4)], [30, (t) => t.int(5, 40)], [20, 1000], [20, (t) => t.int(41, 1000)]]);
    const maxRows = t.weighted([[50, 1000], [30, (t) => t.int(1, Math.max(1, dataPage - 1))], [20, (t) => t.int(dataPage, dataPage + 50)]]);
    const size = Math.min(dataPage, maxRows), table = new Table(maxRows);
    const n = Math.min(2600, t.weighted([[25, (t) => t.int(0, 3)], [20, (t) => t.int(0, 30) * size], [40, (t) => t.int(0, 30) * size + t.int(1, size)], [15, (t) => (size >= 65 ? t.int(1000, 2600) : t.int(0, 30) * size)]]));
    const ids = Array.from({ length: n }, (_, i) => genId(t, i)); let nextId = n;
    for (let i = 0; i < n;) { const k = Math.min(n - i, t.weighted([[40, (t) => t.int(1, 3)], [30, (t) => t.int(4, 40)], [30, (t) => t.int(41, 1500)]])); table.gap = t.pick([0, 0, 1, 999, 1000000]); table.write(t.shuffle(ids.slice(i, i + k))); i += k; }
    const before = new Map([...table.rows].map(([id, r]) => [id, r.doc.n]));
    const busy = t.weighted([[30, 0], [40, 35], [30, 80]]), log = []; let quota = t.int(0, 40), failAt = t.weighted([[85, -1], [15, (t) => t.int(1, 6)]]), reqs = 0, beganAt = null, failed = false;
    const some = (k) => t.shuffle([...table.rows.keys()]).slice(0, k);
    const send = async (q) => {
      reqs++;
      if (reqs > table.versions + 3) throw Object.assign(new Error("the read did not end"), { runaway: true });
      if (reqs > 1 && quota > 0 && t.chance(busy, 100)) { quota--; const how = t.pick(["update", "insert", "delete", "late"]), k = t.weighted([[60, 1], [30, (t) => t.int(2, 6)], [10, (t) => t.int(7, 40)]]); log.push(how);
        if (how === "insert") table.write(Array.from({ length: k }, () => genId(t, nextId++))); else if (how === "update") table.write(some(k)); else if (how === "delete") table.remove(some(k)); else table.write(some(k), t.pick([1, 1000, 5000000])); }
      if (beganAt == null) beganAt = table.ver;
      if (reqs === failAt) { failed = true; return { data: null, error: { message: "upstream request timeout", code: "57014" } }; }
      const r = table.answer(q); return { data: r.data, error: r.error };
    };
    t.note("page size, server max rows, rows at the start", [dataPage, maxRows, n]);
    const readPaged = reader(dataPage, patch), make = () => client(send).from("notes").select("id,doc,updated_at");
    let rows = null, err = null;
    try { rows = await readPaged(make, "updated_at", "notes"); } catch (e) { err = e; }
    t.note("changes while reading", log.join(" ")); t.note("requests", reqs);
    t.assert(!(err && err.runaway), "the read did not end");
    if (failed) { t.assert(rows === null && err instanceof Error && /^Couldn't read notes/.test(err.message) && err.missing === false, "a failed page didn't stop the read with an error that names the table", () => String(err && err.message)); return; }
    t.assert(!err, "the read failed", () => String(err && (err.stack || err.message)));
    const key = (r) => r.id + "\u0000" + r.doc.n, count = new Map(); for (const r of rows) count.set(key(r), (count.get(key(r)) || 0) + 1);
    for (const [id, v] of before) { const now = table.rows.get(id); if (now && now.doc.n === v) t.assert(count.get(id + "\u0000" + v) === 1, `row ${JSON.stringify(id)}, there unchanged throughout, was returned ${count.get(id + "\u0000" + v) || 0} times`); }
    t.assert([...count.values()].every((c) => c === 1), "one version of a row was returned twice");
    const newest = new Map(); for (const r of rows) { t.assert(!(newest.get(r.id) >= r.doc.n), `row ${JSON.stringify(r.id)} came back a second time as an older copy`); newest.set(r.id, r.doc.n); }
    for (const [id, r] of table.rows) t.assert(newest.get(id) === r.doc.n || r.doc.n > beganAt, `row ${JSON.stringify(id)}: its final version was not returned, though it was written before the read began`);
    if (!log.length) { const want = n === 0 ? 1 : n < size ? 2 : Math.floor(n / size) + 1; t.assert(reqs === want, "a quiet table took an unexpected number of requests", () => ({ reqs, want, n, size })); }
  };
  await S.prop("the digest's readPaged: rows unchanged throughout once each, no version twice, a final version returned or written mid-read, it ends, and a failed page stops it (page sizes 1 to 1,000, a lower server max rows)", prop(null), { cases: 250, long: 15000 });
  const swap = (from, to) => (code) => { if (!code.includes(from)) throw new Error("a broken copy changed nothing: its text is no longer in the file"); return code.replace(from, to); };
  for (const [what, patch] of [
    ["the cursor forgets the id", swap("q = q.or(`${tcol}.gt.${pgQuote(last[0])},and(${tcol}.eq.${pgQuote(last[0])},id.gt.${pgQuote(last[1])})`)", "q = q.or(`${tcol}.gt.${pgQuote(last[0])}`)")],
    ["a short page always ends the read", swap("if (!n || (n < PAGE && n < most)) return rows;", "if (!n || n < PAGE) return rows;")],
    ["ties are left in no particular order", swap('.order(tcol, { ascending: true }).order("id", { ascending: true })', ".order(tcol, { ascending: true })")],
    ["a failed page is read as the end of the table", swap("if (error) {", "if (false) {")],
  ]) await S.caught(`teeth: the digest's reader caught when ${what}`, prop(patch), { cases: 400 });
  S.done();
})();
