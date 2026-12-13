// A small stand-in for the database half of supabase-js, for tests in tests/db/: the same chain the page uses
// (from, select, eq, in, gte, order, limit, range, maybeSingle, insert, upsert, update, delete, rpc), turned into SQL shaped like
// what PostgREST runs for that request, and run as a login through the disposable database (harness.mjs, q()).
// It answers {data, error} as supabase-js does: rows as JSON, errors as {code: SQLSTATE, message}; data is null for a
// write with no .select(), and maybeSingle gives one row or null (PGRST116 for more than one).
//
// What it is not: an HTTP client, or PostgREST itself. It does not cap rows (PostgREST's max-rows, 1000 by default
// on Supabase), embed related tables, or do anything the page does not use. Values are sent as SQL literals; keep
// test data to plain made-up text.
import { lit } from "./harness.mjs";

const ident = (c) => {
  if (!/^[a-z_][a-z0-9_]*$/.test(c)) throw new Error(`postgrest stand-in: unsupported column "${c}"`);
  return `"${c}"`;
};
const cols = (s) => (s == null || s === "*" ? "*" : s.split(",").map((c) => ident(c.trim())).join(", "));

export function restClient(db, who) {
  return { from: (table) => builder(db, who, table), rpc: (fn, args) => rpc(db, who, fn, args) };
}

/** supabase-js's rpc(fn, {name: value}): the function called with named arguments, as PostgREST calls it; data is
 *  what it returns (one value), errors as {code, message}. */
function rpc(db, who, fn, args = {}) {
  ident(fn);
  const named = Object.entries(args).map(([k, v]) => `${ident(k)} => ${v == null ? "null" : typeof v === "object" ? lit(JSON.stringify(v)) : lit(v)}`).join(", ");
  return Promise.resolve().then(() => {
    const r = db.q(who).rows(`select "public".${ident(fn)}(${named}) as r`);
    return r.error ? { data: null, error: r.error } : { data: r.rows[0].r, error: null };
  });
}

function builder(db, who, table) {
  ident(table);
  const T = `"public".${ident(table)}`;
  const st = { op: "select", cols: "*", filters: [], order: [], limit: null, single: false, vals: null, returning: null };
  const col = (c) => `${T}.${ident(c)}`;
  const b = {
    select(c = "*") { if (st.op === "select") st.cols = c; else st.returning = c; return b; },
    eq(c, v) { st.filters.push(`${col(c)} = ${lit(v)}`); return b; },
    gte(c, v) { st.filters.push(`${col(c)} >= ${lit(v)}`); return b; },
    in(c, vs) { st.filters.push(vs.length ? `${col(c)} in (${vs.map(lit).join(", ")})` : "false"); return b; },
    order(c, o = {}) { st.order.push(`${col(c)} ${o.ascending === false ? "desc" : "asc"}`); return b; },
    limit(n) { st.limit = Math.max(0, Math.floor(+n)); return b; },
    range(from, to) { st.offset = Math.max(0, Math.floor(+from)); st.limit = Math.max(0, Math.floor(+to) - st.offset + 1); return b; },
    maybeSingle() { st.single = true; return b; },
    insert(rows) { st.op = "insert"; st.vals = Array.isArray(rows) ? rows : [rows]; return b; },
    upsert(rows) { st.op = "upsert"; st.vals = Array.isArray(rows) ? rows : [rows]; return b; },
    update(vals) { st.op = "update"; st.vals = vals; return b; },
    delete() { st.op = "delete"; return b; },
    then(res, rej) { return Promise.resolve().then(run).then(res, rej); },
  };
  const where = () => (st.filters.length ? ` where ${st.filters.join(" and ")}` : "");
  function sql() {
    const ret = st.returning != null ? ` returning ${st.returning === "*" ? `${T}.*` : st.returning.split(",").map((c) => col(c.trim())).join(", ")}` : "";
    if (st.op === "select") {
      return `select ${cols(st.cols)} from ${T}${where()}${st.order.length ? ` order by ${st.order.join(", ")}` : ""}${st.limit != null ? ` limit ${st.limit}` : ""}${st.offset ? ` offset ${st.offset}` : ""}`;
    }
    if (st.op === "insert" || st.op === "upsert") {
      const keys = [...new Set(st.vals.flatMap((r) => Object.keys(r)))].map(ident);
      const body = `insert into ${T} (${keys.join(", ")}) select ${keys.join(", ")} from json_populate_recordset(null::${T}, ${lit(JSON.stringify(st.vals))}::json)`;
      const conflict = st.op === "upsert" ? ` on conflict ("id") do update set ${keys.map((k) => `${k} = excluded.${k}`).join(", ")}` : "";
      return body + conflict + ret;
    }
    if (st.op === "update") {
      const keys = Object.keys(st.vals).map(ident);
      return `update ${T} set ${keys.map((k) => `${k} = _body.${k}`).join(", ")} from (select * from json_populate_record(null::${T}, ${lit(JSON.stringify(st.vals))}::json)) _body${where()}${ret}`;
    }
    if (st.op === "delete") return `delete from ${T}${where()}${ret}`;
    throw new Error("postgrest stand-in: unknown operation " + st.op);
  }
  function run() {
    const q = db.q(who);
    if (st.op !== "select" && st.returning == null) {   // return=minimal: no RETURNING, no data
      const r = q(sql());
      return { data: null, error: r.error };
    }
    const r = q.rows(sql());
    if (r.error) return { data: null, error: r.error };
    if (st.single) return r.rows.length > 1 ? { data: null, error: { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned" } } : { data: r.rows[0] ?? null, error: null };
    return { data: r.rows, error: null };
  }
  b.toSQL = sql;
  return b;
}
