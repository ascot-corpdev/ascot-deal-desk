// TEST ONLY. A tiny HTTP server that lets the real backup and restore scripts (scripts/backup.mjs, scripts/restore.mjs,
// which use supabase-js) talk to a disposable database from harness.mjs, as if it were a Supabase project.
//
//   import { startBridge, seedProject } from "./rest-bridge.mjs";
//   const bridge = await startBridge(db);          // http://127.0.0.1:<free port>, answers only with bridge.key
//   spawn("node", ["scripts/backup.mjs"], { env: bridge.childEnv({ BACKUP_PASSPHRASE: "..." }) });
//   bridge.log                                      // every request: method, table, query shape, Prefer, status
//   await bridge.close();
//
// What it answers, and nothing else (it is not PostgREST or Supabase Auth; anything outside this list gets a loud
// 400 "bridge: not implemented", so a script that starts making a new kind of request fails a test, not silently):
//   GET    /rest/v1/<table>?select=&order=<col>.<asc|desc>&offset=&limit=&<col>=eq.<v>|in.(..)|gt.<v>|gte.<v>
//          rows as a JSON array (200) with Content-Range; capped at 1,000 rows a request as Supabase's PostgREST is.
//   POST   /rest/v1/<table>[?columns=..][&on_conflict=..]  with Prefer: resolution=merge-duplicates (an upsert) or
//          without it (an insert), return=minimal (201, empty) or return=representation (201, the rows).
//   DELETE /rest/v1/<table>?<filters>  (204). Without a filter it is refused (400, 21000 "DELETE requires a WHERE
//          clause") as Supabase's PostgREST does with pg-safeupdate.
//   POST   /rest/v1/rpc/<function>  named arguments as a JSON object: the function's result (200), or 204 for one
//          returning void (fairly sure that is PostgREST's answer; supabase-js reads both as data null / the value).
//   GET    /auth/v1/admin/users?page=&per_page=  the harness's auth.users, in GoTrue's shape (users, aud; X-Total-Count).
// Each REST request is one transaction as the service role (the secret key's role: row-level security bypassed,
// auth.uid() null), through tests/db/postgrest.mjs and harness.mjs q("service"). Errors come back in PostgREST's
// shape {code, details, hint, message} with its HTTP status (postgrest.mjs statusFor): a foreign key violation 409,
// a check or not-null violation 400, an unknown table 404 PGRST205, an unknown column 400 PGRST204. The tables and
// columns it knows are read once at start, like PostgREST's schema cache (call bridge.reloadSchema() after a
// migration). What it does not copy: PostgREST's "details" and "hint" texts (always null here).
//
// Safety: it binds 127.0.0.1 only, on a port the system picks; it talks only to the harness database it is given
// (a unix socket in the harness's private folder); it refuses any request without its own made-up key. The scripts
// learn its address only through the environment of the child process the test starts (childEnv): this process never
// sets SUPABASE_URL or SUPABASE_SECRET_KEY, so harness.mjs's refusal to start while they are set stays true here.
//
// With { upstream: { url, token } } the REST requests go instead to a real PostgREST (tests/db/postgrest-real.mjs) in
// front of the same database, with the service role's token, and the bridge answers only Auth's user list.
//
// For interrupted-restore tests: { killAfter: n } serves n requests and then dies at the next one (the connection is
// dropped and the server stops listening, as if the network or the laptop went away); { killAfter: n, killMode:
// "after" } runs request n against the database and then dies before answering it (the write happened; the script
// never hears so).
import http from "node:http";
import { restClient, statusFor } from "./postgrest.mjs";
import { lit } from "./harness.mjs";

export const BRIDGE_KEY = "sb_secret_bridge_made_up_for_tests";
const RESERVED = ["select", "order", "offset", "limit", "on_conflict", "columns"];

/** Splits PostgREST's in.(a,"b,c",d) list: double-quoted values may hold commas; \" and \\ escape inside quotes. */
export function parseInList(s) {
  const m = /^\((.*)\)$/s.exec(s);
  if (!m) return null;
  const out = []; let cur = "", q = false, quoted = false;
  const body = m[1];
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (q) { if (ch === "\\" && i + 1 < body.length) cur += body[++i]; else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') { q = true; quoted = true; }
    else if (ch === ",") { out.push(cur); cur = ""; quoted = false; }
    else cur += ch;
  }
  if (body.length || quoted) out.push(cur);
  return out;
}

/** The shape of a request, without its values: what the scripts ask for, to compare with the hand-written stand-in. */
export function shapeOf(method, url, prefer = "") {
  const u = new URL(url, "http://x"), isRest = u.pathname.startsWith("/rest/v1/");
  const keys = [...u.searchParams.keys()].map((k) => (RESERVED.includes(k) || !isRest ? k : `${k}=${(u.searchParams.get(k).split(".")[0])}`)).sort();
  const pref = String(prefer).split(",").map((s) => s.trim()).filter(Boolean).sort();
  const path = u.pathname.replace(/^\/rest\/v1\/[a-z_]+$/, "/rest/v1/<table>");
  return `${method} ${path}${keys.length ? "?" + keys.join("&") : ""}${pref.length ? " Prefer:" + pref.join(",") : ""}`;
}

/**
 * Starts the bridge in front of `db` (a harness database with the migrations applied).
 * @returns {Promise<{url, key, port, log, served, close, reloadSchema, childEnv, killed}>}
 */
export async function startBridge(db, { key = BRIDGE_KEY, maxRows = 1000, killAfter = null, killMode = "before", upstream = null } = {}) {
  const state = { log: [], served: 0, killed: false, schema: null };
  const reloadSchema = () => {
    const rows = db.rows(`select c.relname as t, a.attname as c from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r', 'v', 'p') and a.attnum > 0 and not a.attisdropped order by c.relname, a.attnum`);
    state.schema = {};
    for (const { t, c } of rows) (state.schema[t] ||= []).push(c);
  };
  reloadSchema();
  const rest = restClient(db, "service", { maxRows });
  const sockets = new Set();
  let server;

  const error = (status, code, message) => ({ status, body: { code, details: null, hint: null, message } });
  const notImplemented = (what) => error(400, "BRIDGE", `bridge: not implemented: ${what}`);

  function authUsers(u) {
    const page = Math.max(1, +u.searchParams.get("page") || 1), per = Math.max(1, +u.searchParams.get("per_page") || 50);
    const total = db.rows(`select count(*)::int as n from auth.users`)[0].n;
    // GoTrue lists newest first (created_at desc) by default (fairly sure, not certain); the scripts don't depend on it.
    const users = db.rows(`select id, aud, role, email, raw_app_meta_data as app_metadata, raw_user_meta_data as user_metadata, created_at, updated_at, banned_until, is_anonymous
      from auth.users order by created_at desc, id limit ${per} offset ${(page - 1) * per}`);
    return { status: 200, body: { users, aud: "authenticated" }, headers: { "x-total-count": String(total) } };
  }

  function restRequest(method, table, u, raw, prefer) {
    const columns = state.schema[table];
    if (!columns) return error(404, "PGRST205", `Could not find the table 'public.${table}' in the schema cache`);
    const p = u.searchParams, prefs = String(prefer || "").split(",").map((s) => s.trim()).filter(Boolean);
    for (const pr of prefs) if (!/^(return=(minimal|representation)|resolution=merge-duplicates)$/.test(pr)) return notImplemented(`Prefer: ${pr}`);
    let b = rest.from(table);
    const filters = [];
    for (const [k, v] of p) {
      if (RESERVED.includes(k)) continue;
      if (!columns.includes(k)) return error(400, "42703", `column ${table}.${k} does not exist`);
      const m = /^(eq|gt|gte|in)\.(.*)$/s.exec(v);
      if (!m) return notImplemented(`filter ${k}=${v.split(".")[0]}`);
      filters.push([m[1], k, m[2]]);
    }
    const applyFilters = () => { for (const [op, k, v] of filters) { if (op === "in") { const list = parseInList(v); if (!list) return false; b = b.in(k, list); } else b = b[op](k, v); } return true; };

    if (method === "GET") {
      const sel = p.get("select") || "*";
      if (sel !== "*") for (const c of sel.split(",")) if (!columns.includes(c.trim())) return error(400, "42703", `column ${table}.${c.trim()} does not exist`);
      b = b.select(sel);
      if (!applyFilters()) return error(400, "PGRST100", "failed to parse filter");
      for (const o of (p.get("order") || "").split(",").filter(Boolean)) {
        const [c, dir = "asc", ...rest2] = o.split(".");
        if (!columns.includes(c) || !["asc", "desc"].includes(dir) || rest2.length) return notImplemented(`order=${o}`);
        b = b.order(c, { ascending: dir === "asc" });
      }
      const offset = +(p.get("offset") || 0), limit = p.get("limit");
      if (limit != null) b = b.range(offset, offset + Math.max(0, +limit) - 1); else if (offset) return notImplemented("offset without limit");
      const r = b.run();
      if (r.error) return error(r.status, r.error.code, r.error.message);
      const n = r.data.length;
      return { status: 200, body: r.data, headers: { "content-range": n ? `${offset}-${offset + n - 1}/*` : "*/*" } };
    }
    if (method === "POST") {
      let body;
      try { body = JSON.parse(raw || "null"); } catch { return error(400, "PGRST102", "Empty or invalid json"); }
      if (!body || typeof body !== "object") return error(400, "PGRST102", "Empty or invalid json");
      const rows = Array.isArray(body) ? body : [body];
      if (!rows.length) return { status: 201, body: "" };
      const listed = p.get("columns") ? p.get("columns").split(",").map((c) => c.trim().replace(/^"|"$/g, "")) : [...new Set(rows.flatMap((r) => Object.keys(r)))];
      for (const c of listed) if (!columns.includes(c)) return error(400, "PGRST204", `Could not find the '${c}' column of '${table}' in the schema cache`);
      const upsert = prefs.includes("resolution=merge-duplicates");
      const onConflict = p.get("on_conflict");
      if (onConflict && !upsert) return notImplemented("on_conflict without resolution=merge-duplicates");
      if (onConflict) for (const c of onConflict.split(",")) if (!columns.includes(c.trim())) return error(400, "42703", `column "${c.trim()}" does not exist`);
      b = upsert ? b.upsert(rows, { onConflict: onConflict || "id", columns: listed }) : b.insert(rows, { columns: listed });
      if (prefs.includes("return=representation")) b = b.select("*");
      const r = b.run();
      if (r.error) return error(r.status, r.error.code, r.error.message);
      return { status: r.status, body: r.data == null ? "" : r.data };
    }
    if (method === "DELETE") {
      if (!filters.length) return error(400, "21000", "DELETE requires a WHERE clause");
      b = b.delete();
      if (!applyFilters()) return error(400, "PGRST100", "failed to parse filter");
      if (prefs.includes("return=representation")) b = b.select("*");
      const r = b.run();
      if (r.error) return error(r.status, r.error.code, r.error.message);
      return r.data == null ? { status: 204, body: "" } : { status: 200, body: r.data };
    }
    return notImplemented(`${method} on a table`);
  }

  const kill = () => {
    state.killed = true;
    server.close();
    for (const s of sockets) s.destroy();
  };

  server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", async () => {
      if (state.killed) { req.socket.destroy(); return; }
      const n = ++state.served;
      const u = new URL(req.url, "http://127.0.0.1");
      const entry = { n, method: req.method, path: u.pathname, query: u.search, prefer: req.headers.prefer || "", shape: shapeOf(req.method, req.url, req.headers.prefer || "") };
      state.log.push(entry);
      if (req.method === "POST" && /^\/rest\/v1\/rpc\//.test(u.pathname)) { try { entry.args = JSON.parse(raw || "{}"); } catch { /* left out */ } }   // the arguments, for a test to tell calls apart
      if (killAfter != null && killMode === "before" && n > killAfter) { entry.dropped = "before"; kill(); return; }
      let out;
      const bearer = String(req.headers.authorization || "").replace(/^Bearer /, "");
      if (req.headers.apikey !== key || bearer !== key) out = error(401, "401", "Invalid API key");
      else if (req.method === "GET" && u.pathname === "/auth/v1/admin/users") out = authUsers(u);
      else if (upstream && u.pathname.startsWith("/rest/v1/")) {
        // REST answered by a real PostgREST in front of the same database (tests/db/postgrest-real.mjs), as the
        // service role; only Auth stays with the bridge.
        const fwd = {};
        for (const h of ["prefer", "content-type", "accept", "accept-profile", "content-profile", "range"]) if (req.headers[h]) fwd[h] = req.headers[h];
        try {
          const up = await fetch(upstream.url + u.pathname.slice("/rest/v1".length) + u.search, { method: req.method, headers: { ...fwd, authorization: `Bearer ${upstream.token}` }, body: ["GET", "HEAD"].includes(req.method) ? undefined : raw });
          const text = await up.text();
          let body = text; try { body = text ? JSON.parse(text) : ""; } catch { /* as is */ }
          out = { status: up.status, body, headers: up.headers.get("content-range") ? { "content-range": up.headers.get("content-range") } : {} };
        } catch (e) { out = error(502, "BRIDGE", `bridge: PostgREST didn't answer: ${e.message}`); }
        const m = /^\/rest\/v1\/(rpc\/)?([a-z_]+)$/.exec(u.pathname);
        if (m) entry[m[1] ? "rpc" : "table"] = m[2];
      }
      else if (req.method === "POST" && /^\/rest\/v1\/rpc\/[a-z_]+$/.test(u.pathname)) {
        let args = null; try { args = JSON.parse(raw || "{}"); } catch { /* below */ }
        if (!args || typeof args !== "object" || Array.isArray(args)) out = error(400, "PGRST102", "Empty or invalid json");
        else { const x = rest.rpc(u.pathname.slice("/rest/v1/rpc/".length), args).run(); out = x.error ? error(x.status, x.error.code, x.error.message) : { status: x.status, body: x.status === 204 ? "" : x.data }; }
        entry.rpc = u.pathname.slice("/rest/v1/rpc/".length);
      } else {
        const m = /^\/rest\/v1\/([a-z_]+)$/.exec(u.pathname);
        out = m ? restRequest(req.method, m[1], u, raw, req.headers.prefer) : error(404, "404", `bridge: no route for ${req.method} ${u.pathname}`);
        if (m) entry.table = m[1];
      }
      entry.status = out.status;
      if (killAfter != null && killMode === "after" && n >= killAfter) { entry.dropped = "after"; kill(); return; }
      const text = typeof out.body === "string" ? out.body : JSON.stringify(out.body);
      res.writeHead(out.status, { "content-type": "application/json; charset=utf-8", ...(out.headers || {}) });
      res.end(text);
    });
  });
  server.on("connection", (s) => { sockets.add(s); s.on("close", () => sockets.delete(s)); });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  server.unref();   // a bridge a test forgot to close never keeps the test process (and its database) alive
  const port = server.address().port, url = `http://127.0.0.1:${port}`;
  if (server.address().address !== "127.0.0.1") { server.close(); throw new Error("bridge: not bound to 127.0.0.1 only"); }
  return {
    url, key, port,
    get log() { return state.log; },
    get served() { return state.served; },
    get killed() { return state.killed; },
    reloadSchema,
    /** The only environment a script started by a test gets: no variable of this process, the bridge's address and key. */
    childEnv(extra = {}) {
      if (new URL(url).hostname !== "127.0.0.1") throw new Error("bridge: refusing to hand out a non-loopback address");
      return { PATH: process.env.PATH, HOME: process.env.HOME, SUPABASE_URL: url, SUPABASE_SECRET_KEY: key, ...extra };
    },
    close: () => new Promise((r) => { if (state.killed) return r(); state.killed = true; for (const s of sockets) s.destroy(); server.close(() => r()); }),
  };
}

/**
 * Seeds a project's rows exactly as given (as rows that were written over time by people: their own updated_at,
 * updated_by and history), as the database's superuser with triggers off for the duration (session_replication_role
 * = replica), so nothing is stamped or logged. auth.users from `users`: [{id, email, app_metadata, created_at}].
 */
export function seedProject(db, { users = [], tables = {} }) {
  const parts = ["begin;", "set local session_replication_role = replica;"];
  if (users.length) parts.push(`insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, created_at) select id, email, now(), app_metadata, coalesce(created_at, now()) from json_to_recordset(${lit(JSON.stringify(users))}::json) as u(id uuid, email text, app_metadata jsonb, created_at timestamptz);`);
  const order = ["profiles", "deals", "bankers", "notes", "settings", "kensho_store", "history"];
  for (const t of order) {
    const rows = tables[t];
    if (!rows || !rows.length) continue;
    const keys = [...new Set(rows.flatMap((r) => Object.keys(r)))].map((k) => `"${k}"`).join(", ");
    parts.push(`insert into public.${t} (${keys}) ${t === "history" ? "overriding system value " : ""}select ${keys} from json_populate_recordset(null::public.${t}, ${lit(JSON.stringify(rows))}::json);`);
  }
  if (tables.history && tables.history.length) parts.push(`select setval(pg_get_serial_sequence('public.history', 'id'), (select max(id) from public.history));`);
  parts.push("commit;");
  const r = db.psql(parts.join("\n"));
  if (!r.ok) throw new Error(`seeding failed: ${r.error.code} ${r.error.message}`);
}
