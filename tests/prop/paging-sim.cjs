// The stand-in table and the page's loading code, for tests/web/prop_paging.test.cjs and the pending tests beside
// it. The table answers as PostgREST in front of PostgreSQL does; the page's code is cut from web/index.html.
"use strict";
const page = require("./page.cjs");

const DATA_COLS = page.constant("DATA_COLS"), REAL_PAGE = page.constant("DATA_PAGE"), REAL_TARGET_MAX = page.constant("DATA_TARGET_MAX");
const TABLES = JSON.parse((/const TABLES = (\[[^\]]+\]);/.exec(page.html) || [])[1] || "null");   // the page's own list of tables
if (!Array.isArray(TABLES)) throw new Error("web/index.html no longer sets TABLES");
const WAIT = () => new Promise((r) => setImmediate(r));   // lets every promise the page is waiting on run

/* ---------- the table ---------- */
const stampText = (us) => { const frac = us % 1000000; return new Date((us - frac) / 1000).toISOString().slice(0, 19) + (frac ? "." + String(frac).padStart(6, "0").replace(/0+$/, "") : "") + "+00:00"; };
function stampOf(s) {
  const m = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,6}))?(Z|\+00:00)$/.exec(String(s));
  if (!m) throw Object.assign(new Error(`invalid input syntax for type timestamp with time zone: "${s}"`), { code: "22007" });
  return Date.parse(m[1] + "Z") * 1000 + Number((m[2] || "").padEnd(6, "0"));
}
/* PostgREST's or=(...): comma-separated terms, and(...) groups, values in double quotes with backslash escapes */
function parseFilter(text) {
  let i = 0;
  const fail = () => { throw Object.assign(new Error(`"failed to parse logic tree (${text})"`), { code: "PGRST100" }); };
  const value = () => { if (text[i] !== '"') { const j = i; while (i < text.length && text[i] !== "," && text[i] !== ")") i++; return text.slice(j, i); }
    let out = ""; i++; for (;;) { if (i >= text.length) fail(); const ch = text[i++]; if (ch === "\\") out += text[i++]; else if (ch === '"') return out; else out += ch; } };
  const term = () => { if (text.startsWith("and(", i) || text.startsWith("or(", i)) { const op = text.startsWith("and(", i) ? "and" : "or"; i += op.length + 1; const parts = list(); if (text[i++] !== ")") fail(); return { op, parts }; }
    const m = /^([a-z_]+)\.(gt|gte|eq|lt|lte)\./.exec(text.slice(i)); if (!m) fail(); i += m[0].length; return { col: m[1], cmp: m[2], value: value() }; };
  const list = () => { const parts = [term()]; while (text[i] === ",") { i++; parts.push(term()); } return parts; };
  const parts = list(); if (i !== text.length) fail();
  return { op: "or", parts };
}
const cmpText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);   // one order for ids, in the filter and in the sort, as one collation is in PostgreSQL
function matches(f, row) {
  if (f.op) return f.op === "and" ? f.parts.every((p) => matches(p, row)) : f.parts.some((p) => matches(p, row));
  const c = f.col === "updated_at" ? row.at - stampOf(f.value) : f.col === "id" ? cmpText(row.id, f.value) : (() => { throw Object.assign(new Error("column not known to the stand-in: " + f.col), { code: "42703" }); })();
  return f.cmp === "gt" ? c > 0 : f.cmp === "gte" ? c >= 0 : f.cmp === "eq" ? c === 0 : f.cmp === "lt" ? c < 0 : c <= 0;
}
class Table {
  constructor(maxRows) { this.rows = new Map(); this.us = Date.UTC(2026, 11, 1, 9) * 1000; this.maxRows = maxRows; this.versions = 0; this.requests = 0; this.events = []; this.ver = 0; }
  /* One statement: every row it writes gets the same stamp. behind > 0: a transaction that began that long ago. */
  write(ids, behind) { this.us += 1 + (this.gap || 0); const at = this.us - (behind || 0);
    for (const id of ids) { const was = this.rows.get(id), row = { id, at, doc: { kind: "Update", text: "made-up note", n: ++this.ver }, by: null }; this.rows.set(id, row); this.versions++;
      this.events.push(was ? { new: { id }, old: { id } } : { new: { id } }); } }
  remove(ids) { this.us += 1; for (const id of ids) if (this.rows.delete(id)) this.events.push({ old: { id } }); }
  out(r) { return { id: r.id, doc: JSON.parse(JSON.stringify(r.doc)), updated_at: stampText(r.at), updated_by: r.by }; }
  /* One request, answered as PostgREST answers it: {data, error} */
  answer(q) {
    this.requests++;
    try {
      let rows = [...this.rows.values()];
      if (q.or) { const f = parseFilter(q.or); rows = rows.filter((r) => matches(f, r)); }
      if (q.in) rows = rows.filter((r) => q.in.includes(r.id));
      for (const [col, asc] of q.order.slice().reverse()) rows.sort((a, b) => (col === "updated_at" ? a.at - b.at : cmpText(a.id, b.id)) * (asc ? 1 : -1));   // stable: the first order() is the main one
      rows = rows.slice(0, Math.min(q.limit == null ? Infinity : q.limit, this.maxRows));
      return { data: rows.map((r) => this.out(r)), error: null };
    } catch (e) { return { data: null, error: { message: e.message, code: e.code || "XX000" } }; }
  }
}
/* The client the page calls: from(t).select(cols) then or/order/limit/in, awaited. `send` decides when it is answered. */
function client(send) {
  return { from(table) { const q = { table, or: null, in: null, order: [], limit: null, cols: null };
    const b = { select(c) { q.cols = c; return b; }, or(s) { q.or = s; return b; }, in(c, ids) { q.in = ids.slice(); return b; }, order(c, o) { q.order.push([c, !(o && o.ascending === false)]); return b; },
      limit(n) { q.limit = n; return b; }, then(res, rej) { return send(q).then(res, rej); } };
    return b; } };
}

/* ---------- the page's code ---------- */
function loadPage(dataPage, targetMax, patch) {
  const clock = { now: Date.UTC(2026, 11, 1, 9) }, timers = new Map(); let timerId = 0, renders = 0;
  const S = { sb: null, sync: null, started: false, channel: null, deals: [], bankers: [], notes: [], loaded: { deals: false, bankers: false, notes: false }, dbMissing: false, drawer: null, changes: null, pendingRoute: null, snap: null };
  const src = page.cut("const pgQuote", "/* A computer that slept") + "\n" + page.cut("function rtStatus(ch, st){", "function stopData(){");
  const code = patch ? patch(src) : src;
  if (patch && code === src) throw new Error("a broken copy changed nothing: its text is no longer in the page");
  const { X } = page.run([page.cut("const STAGES = ", "/* ---------- example data"), code],
    ["readPaged", "refetch", "refetchSoon", "rtChange", "dataBegin", "dataCatchUp", "dataRetry", "dataFresh", "rtStatus", "pgQuote"], {
      // the page's settings, handed in (DATA_PAGE so other page sizes can be tried)
      TABLES, DATA_COLS, DATA_PAGE: dataPage, DATA_TARGET_MAX: targetMax, CF_SIGNON: false,
      // stand-ins for the page around this code: its state, the screen, and the sections that hang off a reload
      S, render: () => { renders++; }, trashSeen: () => {}, dcSeen: () => {}, histKey: () => null, loadHistory: () => {}, openRoute: () => {}, snapTick: () => {}, cfChannelDown: () => {},
      startData: { timer: null }, document: { activeElement: null, getElementById: () => ({ contains: () => false }) },
      Date: page.fakeDate(clock), Math: page.quietMath(),
      setTimeout: (fn, ms) => { timers.set(++timerId, { at: clock.now + (ms || 0), fn }); return timerId; }, clearTimeout: (id) => { timers.delete(id); },
    });
  return { X, S, clock, timers, renders: () => renders };
}

module.exports = { Table, client, loadPage, stampText, stampOf, parseFilter, matches, DATA_COLS, REAL_PAGE, REAL_TARGET_MAX, WAIT };
