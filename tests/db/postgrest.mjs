// A small stand-in for the database half of supabase-js, for tests in tests/db/: the same chain the page uses
// (from, select, eq, in, gte, order, limit, range, maybeSingle, insert, upsert, update, delete), turned into SQL shaped
// like what PostgREST runs for that request, and run as a login through the disposable database (harness.mjs, q()).
// It answers {data, error, status} as supabase-js does: rows as JSON, errors as {code: SQLSTATE, message}; data is null
// for a write with no .select(), and maybeSingle gives one row or null (PGRST116 for more than one). `status` is the
// HTTP status PostgREST would answer with (statusFor below).
//
// What it is not: an HTTP client, or PostgREST itself. By default it does not cap rows; restClient(db, who,
// { maxRows: 1000 }) caps every select as Supabase's PostgREST does (max-rows, 1000 by default). It embeds no related
// tables and does nothing the page and the backup scripts do not use. tests/db/rest-bridge.mjs puts it behind HTTP
// for the backup and restore scripts. Values are sent as SQL literals; keep test data to plain made-up text.
import { lit } from "./harness.mjs";

const ident = (c) => {
  if (!/^[a-z_][a-z0-9_]*$/.test(c)) throw new Error(`postgrest stand-in: unsupported column "${c}"`);
  return `"${c}"`;
};
const cols = (s) => (s == null || s === "*" ? "*" : s.split(",").map((c) => ident(c.trim())).join(", "));

/**
 * The HTTP status PostgREST answers for a PostgreSQL error code (PostgREST's documented table, "HTTP status codes").
 * 42501 (insufficient privilege) is 401 for an anonymous request and 403 for a signed-in one or the service key.
 */
export function statusFor(code, who = "service") {
  if (!code) return 200;
  const c = String(code);
  if (c === "PGRST116") return 406;
  if (c === "PGRST205" || c === "PGRST202") return 404;
  if (c === "PGRST204" || c.startsWith("PGRST1")) return 400;
  if (c === "42501") return who === "anon" ? 401 : 403;
  if (c === "23503" || c === "23505") return 409;
  if (c === "25006") return 405;
  if (c === "42883" || c === "42P01") return 404;
  if (c === "P0001") return 400;
  if (/^(08|53)/.test(c)) return 503;
  if (/^(0L|0P|28)/.test(c)) return 403;
  if (/^(09|25|2D|38|39|3B|40|54|55|57|58|F0|HV|P0|XX)/.test(c) || c === "42P17") return 500;
  return 400;
}

export function restClient(db, who, { maxRows = null } = {}) {
  return { from: (table) => builder(db, who, table, { maxRows }), rpc: (fn, args = {}) => rpc(db, who, fn, args) };
}

/**
 * supabase.rpc(fn, args): what PostgREST runs for POST /rest/v1/rpc/<fn> with named arguments, as this login (so the
 * function's EXECUTE grant decides, as it does in production). Answers {data, error, status}: data is the function's
 * result as JSON (null and status 204 for a function returning void). One function per name (no overloads).
 */
function rpc(db, who, fn, args) {
  ident(fn);
  const done = (x) => ({ then: (res, rej) => Promise.resolve(x).then(res, rej), run: () => x });
  const fail = (code, message) => done({ data: null, error: { code, message }, status: statusFor(code, who) });
  const defs = db.rows(`select coalesce(p.proargnames, '{}') as names, array(select format_type(t, null) from unnest(p.proargtypes) t) as types, format_type(p.prorettype, null) as ret
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = ${lit(fn)}`);
  const sig = `public.${fn}(${Object.keys(args || {}).sort().join(", ")})`;
  if (defs.length !== 1) return fail("PGRST202", `Could not find the function ${sig} in the schema cache`);
  const { names, types, ret } = defs[0];
  const keys = Object.keys(args || {});
  if (keys.some((k) => !names.includes(k)) || names.some((n) => !keys.includes(n))) return fail("PGRST202", `Could not find the function ${sig} in the schema cache`);
  const body = `${lit(JSON.stringify(args))}::jsonb`;
  const call = `public.${ident(fn)}(${names.map((n, i) => `${ident(n)} => ${types[i] === "jsonb" ? `(${body} -> ${lit(n)})` : types[i] === "json" ? `(${body} -> ${lit(n)})::json` : `(${body} ->> ${lit(n)})::${types[i]}`}`).join(", ")})`;
  const r = db.q(who).rows(ret === "void" ? `select 1 as r from (select ${call}) _call` : `select to_jsonb(${call}) as r`);
  if (r.error) return done({ data: null, error: r.error, status: statusFor(r.error.code, who) });
  return done(ret === "void" ? { data: null, error: null, status: 204 } : { data: r.rows[0].r, error: null, status: 200 });
}

function builder(db, who, table, { maxRows }) {
  ident(table);
  const T = `"public".${ident(table)}`;
  const st = { op: "select", cols: "*", filters: [], order: [], limit: null, offset: null, single: false, vals: null, returning: null, conflict: ["id"], columns: null };
  const col = (c) => `${T}.${ident(c)}`;
  const b = {
    select(c = "*") { if (st.op === "select") st.cols = c; else st.returning = c; return b; },
    eq(c, v) { st.filters.push(`${col(c)} = ${lit(v)}`); return b; },
    gt(c, v) { st.filters.push(`${col(c)} > ${lit(v)}`); return b; },
    gte(c, v) { st.filters.push(`${col(c)} >= ${lit(v)}`); return b; },
    in(c, vs) { st.filters.push(vs.length ? `${col(c)} in (${vs.map(lit).join(", ")})` : "false"); return b; },
    order(c, o = {}) { st.order.push(`${col(c)} ${o.ascending === false ? "desc" : "asc"}`); return b; },
    limit(n) { st.limit = Math.max(0, Math.floor(+n)); return b; },
    /** As supabase-js: rows from..to inclusive, sent to PostgREST as offset and limit. */
    range(from, to) { st.offset = Math.max(0, Math.floor(+from)); st.limit = Math.max(0, Math.floor(+to) - st.offset + 1); return b; },
    maybeSingle() { st.single = true; return b; },
    /** columns: PostgREST's `columns=` (supabase-js sends it for an array): only these are written, a key a row
        leaves out is written as null. Without it, the keys the rows have. */
    insert(rows, { columns = null } = {}) { st.op = "insert"; st.vals = Array.isArray(rows) ? rows : [rows]; st.columns = columns; return b; },
    /** onConflict: PostgREST's `on_conflict=` (default: the primary key, id on every deal desk table). */
    upsert(rows, { onConflict = null, columns = null } = {}) { st.op = "upsert"; st.vals = Array.isArray(rows) ? rows : [rows]; st.columns = columns; if (onConflict) st.conflict = String(onConflict).split(",").map((c) => c.trim()); return b; },
    update(vals) { st.op = "update"; st.vals = vals; return b; },
    delete() { st.op = "delete"; return b; },
    then(res, rej) { return Promise.resolve().then(run).then(res, rej); },
  };
  const where = () => (st.filters.length ? ` where ${st.filters.join(" and ")}` : "");
  function sql() {
    const ret = st.returning != null ? ` returning ${st.returning === "*" ? `${T}.*` : st.returning.split(",").map((c) => col(c.trim())).join(", ")}` : "";
    if (st.op === "select") {
      const limit = maxRows != null ? Math.min(st.limit ?? maxRows, maxRows) : st.limit;
      return `select ${cols(st.cols)} from ${T}${where()}${st.order.length ? ` order by ${st.order.join(", ")}` : ""}${limit != null ? ` limit ${limit}` : ""}${st.offset ? ` offset ${st.offset}` : ""}`;
    }
    if (st.op === "insert" || st.op === "upsert") {
      const keys = (st.columns || [...new Set(st.vals.flatMap((r) => Object.keys(r)))]).map(ident);
      const body = `insert into ${T} (${keys.join(", ")}) select ${keys.join(", ")} from json_populate_recordset(null::${T}, ${lit(JSON.stringify(st.vals))}::json)`;
      const conflict = st.op === "upsert" ? ` on conflict (${st.conflict.map(ident).join(", ")}) do update set ${keys.map((k) => `${k} = excluded.${k}`).join(", ")}` : "";
      return body + conflict + ret;
    }
    if (st.op === "update") {
      const keys = Object.keys(st.vals).map(ident);
      return `update ${T} set ${keys.map((k) => `${k} = _body.${k}`).join(", ")} from (select * from json_populate_record(null::${T}, ${lit(JSON.stringify(st.vals))}::json)) _body${where()}${ret}`;
    }
    if (st.op === "delete") return `delete from ${T}${where()}${ret}`;
    throw new Error("postgrest stand-in: unknown operation " + st.op);
  }
  const fail = (error) => ({ data: null, error, status: statusFor(error.code, who) });
  function run() {
    const q = db.q(who);
    if (st.op === "upsert" && st.returning == null) {
      // PostgREST answers 201 when an upsert inserted at least one row, 200 when it only updated (xmax = 0 marks a
      // row this statement inserted).
      const r = q.rows(`${sql()} returning (xmax = 0) as _inserted`);
      return r.error ? fail(r.error) : { data: null, error: null, status: r.rows.some((x) => x._inserted) || !r.rows.length ? 201 : 200 };
    }
    if (st.op !== "select" && st.returning == null) {   // return=minimal: no RETURNING, no data
      const r = q(sql());
      return r.error ? fail(r.error) : { data: null, error: null, status: st.op === "delete" ? 204 : st.op === "update" ? 204 : 201 };
    }
    const r = q.rows(sql());
    if (r.error) return fail(r.error);
    if (st.single) return r.rows.length > 1 ? fail({ code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned" }) : { data: r.rows[0] ?? null, error: null, status: 200 };
    return { data: r.rows, error: null, status: st.op === "select" ? 200 : 201 };
  }
  b.toSQL = sql;
  b.run = run;
  return b;
}
