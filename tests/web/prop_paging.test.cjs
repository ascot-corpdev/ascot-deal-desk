// Randomised checks of the page's paged loading (web/index.html: readPaged, and around it refetch, dataFull, dataPut,
// refetchSoon, rtChange, dataBegin, dataCatchUp, dataRetry, rtStatus), under plain Node. The code is cut from the page;
// DATA_PAGE is handed in so page sizes from 1 to 1,000 can be tried, as tests/db/postgrest_paging.test.mjs hands it in.
// Seeded, failures shrunk (tests/prop/prop.cjs).
//
// The table is simulated here, as PostgREST in front of PostgreSQL answers: rows {id, doc, updated_at, updated_by},
// updated_at to the microsecond and printed as PostgreSQL prints it, many rows sharing one (one statement stamps them
// all), the or(...) filter the page sends parsed back (quotes, commas and backslashes in ids included), ordered by
// (updated_at, id), cut at the limit and at the server's "Max rows". It changes while it is read: rows inserted,
// saved again (updated_at moves forward), deleted, and saved by a transaction that began before the read's cursor
// passed (so its stamp is behind it). A request can fail.
//
// Two things are checked.
//  1. readPaged alone, with the table changing between its pages: every row there unchanged from the first request to
//     the last is returned exactly once; no version of a row is returned twice, and a row returned twice (it was saved
//     mid-read) comes back older copy first, so "the later copy wins" keeps the newest; a row's final version is
//     either returned or was written after the read began; the read ends.
//  2. The follow-up. The page doesn't rely on the read alone: Realtime is joined before reading starts, every change
//     arrives as an event naming the row, and refetch(table, ids) reads those rows again; each request carries a
//     number and an older answer never replaces a newer one (dataFull, dataPut, rowSeq). Here the whole of that runs
//     against the changing table with requests answered late and out of order, events delayed, pages failing, the
//     socket dropping and joining again: once everything has settled, what the page holds is the table, row for row;
//     or it has said the read failed, and Try again makes it so.
"use strict";
const P = require("../prop/prop.cjs");
const { Table, client, loadPage, stampText, stampOf, parseFilter, DATA_COLS, REAL_PAGE, REAL_TARGET_MAX, WAIT } = require("../prop/paging-sim.cjs");

/* ---------- made-up tables and changes ---------- */
const ODD = ['odd,id."x"(1)', "zz last", 'q"uote', "back\\slash", "a,b", "(paren)", "é", "", " ", "and(x.eq.1)"];
const genId = (t, i) => t.weighted([[90, "n" + String(i).padStart(4, "0")], [10, (t) => t.pick(ODD) + i]]);
/* A table of n rows written by a few statements: many rows share one updated_at across page boundaries */
function seed(t, table, n) {
  const ids = []; for (let i = 0; i < n; i++) ids.push(genId(t, i));
  for (let i = 0; i < n;) { const k = Math.min(n - i, t.weighted([[40, (t) => t.int(1, 3)], [30, (t) => t.int(4, 40)], [30, (t) => t.int(41, 1500)]])); table.gap = t.pick([0, 0, 1, 999, 1000000]); table.write(t.shuffle(ids.slice(i, i + k))); i += k; }
  table.events.length = 0;
  return ids;
}
/* Something that happens to the table between two requests */
function change(t, table, fresh, most) {
  const ids = [...table.rows.keys()], some = (k) => t.shuffle(ids).slice(0, Math.min(ids.length, k));
  const how = t.weighted([[30, "update"], [20, "insert"], [20, "delete"], [10, "bulk"], [12, "late"], [8, "lateInsert"]]);
  const n = Math.min(most || 60, t.weighted([[60, 1], [30, (t) => t.int(2, 6)], [10, (t) => t.int(7, 60)]]));
  if (how === "insert") table.write(Array.from({ length: n }, () => fresh()));
  else if (how === "update") table.write(some(n));
  else if (how === "delete") table.remove(some(n));
  else if (how === "bulk") table.write([...some(n * 3), fresh()]);
  else if (how === "late") table.write(some(n), t.pick([1, 2, 1000, 5000000]));          // commits now, stamped when its transaction began
  else table.write([fresh()], t.pick([1, 1000, 5000000]));
  return how;
}

/* ---------- 1. readPaged alone, the table changing between its pages ---------- */
const verKey = (id, n) => id + "\u0000" + n;
const readProp = (patch) => async (t) => {
  const dataPage = t.weighted([[30, (t) => t.int(1, 4)], [30, (t) => t.int(5, 40)], [20, 1000], [20, (t) => t.int(41, 1000)]]);
  const maxRows = t.weighted([[50, 1000], [30, (t) => t.int(1, Math.max(1, dataPage - 1))], [20, (t) => t.int(dataPage, dataPage + 50)]]);
  const size = Math.min(dataPage, maxRows), table = new Table(maxRows);
  const n = Math.min(2600, t.weighted([[25, (t) => t.int(0, 3)], [20, (t) => t.int(0, 30) * size], [40, (t) => t.int(0, 30) * size + t.int(1, size)], [15, (t) => (size >= 65 ? t.int(1000, 2600) : t.int(0, 30) * size)]]));
  let nextId = n; const fresh = () => genId(t, nextId++);
  seed(t, table, n);
  const before = new Map([...table.rows].map(([id, r]) => [id, r.doc.n]));
  const busy = t.weighted([[30, 0], [40, 35], [30, 80]]), log = []; let failAt = t.weighted([[85, -1], [15, (t) => t.int(1, 6)]]);
  let quota = t.int(0, 40);   // how many changes may happen while it reads, so that the read can end
  const W = loadPage(dataPage, REAL_TARGET_MAX, patch);
  let reqs = 0, served = [], beganAt = null, failed = null;
  const send = async (q) => {
    reqs++;
    if (reqs > table.versions + 3) throw Object.assign(new Error("the read did not end"), { runaway: true });   // more requests than there were ever rows to read
    if (reqs > 1 && quota > 0 && t.chance(busy, 100)) { const k = t.int(1, Math.min(3, quota)); for (let j = 0; j < k; j++) { quota--; log.push(change(t, table, fresh)); } }
    if (beganAt == null) beganAt = table.ver;   // every write after this point is "during the read"
    if (reqs === failAt) { failed = { message: "upstream request timeout", code: "57014" }; return { data: null, error: failed }; }
    const a = table.answer(q); if (a.error) return a;
    served.push(a.data.map((r) => verKey(r.id, r.doc.n))); return { data: a.data, error: null };
  };
  t.note("page size, server max rows, rows at the start", [dataPage, maxRows, n]);
  const make = () => client(send).from("notes").select(DATA_COLS);
  let res = null, err = null;
  try { res = await W.X.readPaged(make, "updated_at"); } catch (e) { err = e; }
  t.note("changes while reading", log.join(" ")); t.note("requests", reqs);
  t.assert(!(err && err.runaway), "the read did not end");
  if (failed) {
    // a page failed: the read throws that very error and hands back nothing; the page then reads the table again in full
    t.assert(err === failed && res === null, "a failed page didn't stop the read with its error", () => String(err && err.message));
    quota = 0; reqs = 0; failAt = -1; const again = await W.X.readPaged(make, "updated_at"), ids = again.rows.map((r) => r.id);
    t.assert(!again.partial && ids.length === table.rows.size && new Set(ids).size === ids.length && again.rows.every((r) => table.rows.has(r.id) && table.rows.get(r.id).doc.n === r.doc.n), "the read after a failed one isn't the whole table, once each", () => ({ got: ids.length, want: table.rows.size }));
    return;
  }
  t.assert(!err, "the read failed", () => String(err && (err.stack || err.message)));
  const rows = res.rows;
  t.assert(res.partial === false, "partial, though nothing stopped it");
  // the rows are the pages, in order: nothing dropped, added or moved by the reader
  t.assert(JSON.stringify(rows.map((r) => verKey(r.id, r.doc.n))) === JSON.stringify(served.flat()), "the rows are not the pages, in order");
  // every row there unchanged from start to finish: exactly once
  const count = new Map(); for (const r of rows) count.set(verKey(r.id, r.doc.n), (count.get(verKey(r.id, r.doc.n)) || 0) + 1);
  for (const [id, v] of before) { const now = table.rows.get(id); if (now && now.doc.n === v) t.assert(count.get(verKey(id, v)) === 1, `row ${JSON.stringify(id)}, there unchanged throughout, was returned ${count.get(verKey(id, v)) || 0} times`); }
  // no version twice; a row read twice (saved mid-read) comes older copy first, so the later copy is the newer
  t.assert([...count.values()].every((c) => c === 1), "one version of a row was returned twice", () => [...count].filter((x) => x[1] > 1).slice(0, 3));
  const newest = new Map(); for (const r of rows) { t.assert(!(newest.get(r.id) >= r.doc.n), `row ${JSON.stringify(r.id)} came back a second time as an older copy`); newest.set(r.id, r.doc.n); }
  // a row's final version is returned, or it was written after the read began (and so comes with a Realtime event)
  for (const [id, r] of table.rows) t.assert(newest.get(id) === r.doc.n || r.doc.n > beganAt, `row ${JSON.stringify(id)}: its final version was not returned, though it was written before the read began`);
  // it ends: never more requests than there were versions to read, plus two; a quiet table takes exactly its pages
  t.assert(reqs <= table.versions + 2, "more requests than there were rows to read", () => [reqs, table.versions]);
  if (!log.length) { const want = n === 0 ? 1 : n < size ? 2 : Math.floor(n / size) + 1; t.assert(reqs === want, "a quiet table took an unexpected number of requests", () => ({ reqs, want, n, size })); }
  // maxPages: stops there, says partial, and holds exactly the first pages
  if (!log.length && reqs > 2) { const cap = t.int(1, reqs - 1); reqs = 0; quota = 0; const part = await W.X.readPaged(make, "updated_at", { maxPages: cap });
    t.assert(part.partial === true && reqs === cap && JSON.stringify(part.rows.map((r) => r.id)) === JSON.stringify(rows.slice(0, part.rows.length).map((r) => r.id)) && part.rows.length === Math.min(n, cap * size), "maxPages didn't stop at that many pages and say partial", () => ({ partial: part.partial, reqs, cap, got: part.rows.length })); }
};

/* ---------- 2. the whole of it: reads, Realtime events, targeted reads, answers late and out of order ---------- */
const CH = { name: "deal-desk" };
const syncProp = (patch, opt = {}) => async (t) => {
  const dataPage = t.weighted([[40, (t) => t.int(1, 6)], [30, (t) => t.int(7, 40)], [30, 1000]]), targetMax = t.weighted([[50, REAL_TARGET_MAX], [50, 3]]);   // DATA_TARGET_MAX 3: "too many ids, read the table" within reach
  // the server's max rows: never below the ids asked for at once (below that, see prop_paging_maxrows.pending.cjs)
  const maxRows = t.weighted([[60, 1000], [40, (t) => t.int(targetMax, targetMax + 30)]]), which = t.pick(["notes", "deals"]);
  const tables = { deals: new Table(maxRows), bankers: new Table(maxRows), notes: new Table(maxRows) }, table = tables[which];
  const size = Math.min(dataPage, maxRows), n = Math.min(10 * size + 5, t.weighted([[30, (t) => t.int(0, 5)], [50, (t) => t.int(6, 60)], [20, (t) => t.int(61, 260)]]));
  let nextId = n; const fresh = () => genId(t, nextId++);
  seed(t, table, n);
  const W = loadPage(dataPage, targetMax, patch), S0 = W.S, X = W.X;
  // a request can be slow to reach the server, and an answer slow to come back: other things happen first
  const slow = () => steps + t.weighted([[70, 0], [20, (t) => t.int(1, 10)], [10, (t) => t.int(10, 60)]]), ready = (list) => list.filter((r) => r.hold <= steps);
  const sent = [], answered = [], rt = [], log = [];
  let changes = t.int(0, 25), fails = t.weighted([[60, 0], [40, (t) => t.int(1, 4)]]), drops = t.weighted([[70, 0], [30, (t) => t.int(1, 2)]]), joined = false, everJoined = false, steps = 0;
  S0.sb = client((q) => new Promise((res) => sent.push({ q, res, hold: slow() })));
  S0.started = true; S0.sync = X.dataFresh(); S0.channel = CH;
  const take = (list) => { const ok = ready(list), r = ok[t.below(ok.length)]; list.splice(list.indexOf(r), 1); return r; };
  const act = async (what) => {
    log.push(what); steps++;
    if (what === "join") { joined = everJoined = true; X.rtStatus(CH, "SUBSCRIBED"); }                               // the first join starts the reading; a later one catches up
    else if (what === "wait-over") X.dataBegin();                                                                     // DATA_RT_WAIT ran out before Realtime joined
    else if (what === "drop") { joined = false; drops--; rt.length = 0; }                                             // the socket goes: events on their way are lost
    else if (what === "change") { changes--; table.events.length = 0; change(t, table, fresh, 2 * size); if (joined) rt.push(...table.events); }
    else if (what === "execute") { const r = take(sent), alone = !!r.q.in || !sent.concat(answered).some((x) => !x.q.in && x.q.table === r.q.table);
      // a request can fail; but not a page of one full read while another full read of the same table is still on its
      // way (an older read finishing after a newer one failed: prop_paging_stale.pending.cjs)
      if (fails > 0 && (alone || opt.overlap) && t.chance(1, 4)) { fails--; r.a = { data: null, error: { message: "upstream request timeout", code: "57014" } }; } else { const a = tables[r.q.table].answer(r.q); r.a = { data: a.data, error: a.error }; } r.hold = slow(); answered.push(r); }
    else if (what === "deliver") { const r = take(answered); r.res(r.a); }
    else if (what === "event") X.rtChange(which, rt.shift());
    else if (what === "timer") { const [id, tm] = [...W.timers].sort((a, b) => a[1].at - b[1].at)[0]; W.timers.delete(id); W.clock.now = Math.max(W.clock.now, tm.at); tm.fn(); }
    await WAIT();
  };
  const settle = async (quiet) => {
    for (;;) {
      const can = [];
      if (!joined) can.push([quiet ? 50 : 6, "join"]);
      if (!S0.sync.began && !joined) can.push([3, "wait-over"]);
      if (!quiet && joined && drops > 0 && S0.sync.began) can.push([1, "drop"]);
      if (!quiet && changes > 0) can.push([8, "change"]);
      if (ready(sent).length) can.push([10, "execute"]);
      if (ready(answered).length) can.push([10, "deliver"]);
      if (rt.length) can.push([8, "event"]);
      if (W.timers.size) can.push([4, "timer"]);
      if (!can.length) { if (!sent.length && !answered.length) return; steps++; continue; }   // only slow ones are left: time passes
      t.assert(steps < 8000, "it never settles: requests, events or timers keep coming");
      await act(t.weighted(can));
    }
  };
  await settle(false); changes = 0; drops = 0; await settle(true);
  t.note("page size, ids at once, server max rows, table, rows at the start", [dataPage, targetMax, maxRows, which, n]); t.note("what happened", log.join(" "));
  const T = S0.sync[which];
  let flagged = false;
  if (T.err || !S0.loaded[which]) { flagged = true; fails = 0; X.dataRetry(); await WAIT(); await settle(true); }   // the banner's Try again
  const held = S0[which], want = [...table.rows.values()];
  t.assert(S0.loaded[which] === true && !S0.sync[which].err, flagged ? "Try again didn't clear the failed read" : "the table never finished loading, and no failure was shown");
  t.assert(new Set(held.map((r) => r.id)).size === held.length, "the page holds a row twice");
  const mine = new Map(held.map((r) => [r.id, r]));
  t.assert(held.length === want.length && want.every((r) => mine.has(r.id)), "the page doesn't hold the rows the table has", () => ({ page: held.length, table: want.length, missing: want.filter((r) => !mine.has(r.id)).map((r) => r.id).slice(0, 5), extra: held.filter((r) => !table.rows.has(r.id)).map((r) => r.id).slice(0, 5) }));
  for (const r of want) { const m = mine.get(r.id); t.assert(m.n === r.doc.n && m._v === stampText(r.at), `the page holds an old copy of row ${JSON.stringify(r.id)}`, () => ({ page: [m.n, m._v], table: [r.doc.n, stampText(r.at)] })); }
  if (which === "notes") t.assert(held.every((r, i) => !i || stampOf(held[i - 1]._v) >= stampOf(r._v)), "notes are not newest first");
};

(async () => {
  const S = P.suite("web/prop_paging");
  S.ok("the page's reader and its settings are found", DATA_COLS === "id,doc,updated_at,updated_by" && REAL_PAGE === 1000 && REAL_TARGET_MAX === 100, { DATA_COLS, REAL_PAGE, REAL_TARGET_MAX });
  { // the stand-in reads the page's own filter back, odd ids included
    const W = loadPage(1000, 100), id = 'odd,id."x"(1)\\', f = parseFilter(`updated_at.gt.${W.X.pgQuote("2026-12-01T09:00:00.5+00:00")},and(updated_at.eq.${W.X.pgQuote("2026-12-01T09:00:00.5+00:00")},id.gt.${W.X.pgQuote(id)})`);
    S.ok("the stand-in parses the filter the page sends, quotes and backslashes in an id included", f.parts.length === 2 && f.parts[1].op === "and" && f.parts[1].parts[1].value === id && stampOf(f.parts[0].value) % 1000000 === 500000, f);
  }
  await S.prop("readPaged: rows unchanged throughout once each, no version twice, a final version returned or written mid-read, and it ends (page sizes 1 to 1,000, a lower server max rows, a failed page)", readProp(null), { cases: 300, long: 30000 });
  await S.prop("follow-up: with events, targeted reads, late and failed answers and a dropped socket, the page ends up holding the table row for row (or says the read failed, and Try again fixes it)", syncProp(null), { cases: 250, long: 20000 });

  // ---- teeth: copies of the page's code broken on purpose
  const swap = (from, to) => (src) => (src.includes(from) ? src.replace(from, to) : src);
  for (const [what, patch] of [
    ["the cursor forgets the id (rows sharing a time are skipped)", swap("q=q.or(`${tcol}.gt.${pgQuote(last[0])},and(${tcol}.eq.${pgQuote(last[0])},${icol}.gt.${pgQuote(last[1])})`)", "q=q.or(`${tcol}.gt.${pgQuote(last[0])}`)")],
    ["the cursor asks for ids from the last one on, not after it", swap("${icol}.gt.${pgQuote(last[1])}", "${icol}.gte.${pgQuote(last[1])}")],
    ["a short page always ends the read (a server max rows below the page size)", swap("if(!n || (n<DATA_PAGE && n<most)) return {rows, partial:false};", "if(!n || n<DATA_PAGE) return {rows, partial:false};")],
    ["a page as long as the longest so far ends the read", swap("(n<DATA_PAGE && n<most)", "(n<DATA_PAGE && n<=most)")],
    ["ties are left in no particular order", swap(".order(tcol,{ascending:true}).order(icol,{ascending:true})", ".order(tcol,{ascending:true})")],
    ["ids go into the filter unquoted", swap('const pgQuote = v => `"${String(v).replace(/\\\\/g,"\\\\\\\\").replace(/"/g,\'\\\\"\')}"`;', "const pgQuote = v => String(v);")],
    ["a failed page is read as the end of the table", swap("if(error) throw error;\n    const n=data?data.length:0;", "const n=data?data.length:0;")],
  ]) await S.caught(`teeth: readPaged caught when ${what}`, readProp(patch), { cases: 400 });
  for (const [what, patch] of [
    ["a full read overwrites rows a later request already settled", swap("if(q>s){ const c=cur.get(id); if(c) out.set(id,c); else out.delete(id); } else T.rowSeq.delete(id);", "T.rowSeq.delete(id);")],
    ["an old targeted answer is applied over a newer full read", swap("const T=dataState()[table]; if(s<T.base) return;", "const T=dataState()[table];")],
    ["an old targeted answer replaces a newer one for the same row", swap("if((T.rowSeq.get(id)||0)>s) continue;", "")],
    ["a failed targeted read is not followed by a full read", swap("catch{ if(S.sync===Y) refetchSoon(table); return; }   // can't tell what changed: read the table again", "catch{ return; }")],
    ["only the last event's rows are read again", swap("if(!ids) w.all=true; else ids.forEach(i=>w.ids.add(i));", "if(!ids) w.all=true; else w.ids=new Set(ids);")],
    ["joining again after a dropped socket reads nothing", swap("if(S.sync && !S.sync.began) dataBegin(); else dataCatchUp();", "if(S.sync && !S.sync.began) dataBegin();")],
    ["events are ignored", swap("refetchSoon(table, ids.length ? [...new Set(ids)] : null);", "")],
    ["a failed full read shows no failure", swap("if(err){ if(s>T.base){ T.err={msg:String(err.message||err.code||\"error\"), at:Date.now()}; render(); } return; }", "if(err){ return; }")],
  ]) await S.caught(`teeth: follow-up caught when ${what}`, syncProp(patch), { cases: 3000 });
  S.done();
})();
