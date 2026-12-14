// A stand-in for one Supabase project's REST (PostgREST) and Auth admin APIs, on this machine only, for the backup
// and restore suites. It copies the behaviour the scripts depend on, as the migrations and Supabase define it:
//   - profiles.id references auth.users (on a missing user the whole request fails, 23503, as one statement does);
//   - deals, bankers, notes and settings: the stamp_update() trigger sets updated_at = now() and updated_by =
//     auth.uid(), which is null for the service key; created_at is NOT NULL (default now() only when not sent);
//   - deals and bankers: the log_change() trigger adds a history row per insert, update (changed fields only,
//     bookkeeping fields ignored) and delete, with changed_by = auth.uid() (null for the service key);
//   - history ids are generated (always), so nothing but the triggers writes there in this stand-in;
//   - each request is one statement: it applies completely or not at all;
//   - PostgREST rules: unknown columns (PGRST204), a NOT NULL column sent as null (23502), upsert by on_conflict with
//     Prefer: resolution=merge-duplicates updating only the columns sent, `columns=` making missing keys null.
//   - the migrations' checks: doc a JSON object under its size limit, ids 1 to 64 characters, profiles' role and
//     username rules; and PostgREST's cap of 1,000 rows a request.
//   - it is a project WITHOUT migration 0010 (no restore_runs table, no restore functions), so the scripts take the
//     path they take there; the 0010 path is tested against the database in tests/db/restore_provenance.test.mjs;
//   - an upsert that only updated answers 200, one that inserted 201, as PostgREST does.
// It is not kinder than the real thing on purpose; where it is simpler, the comment says so. tests/db/
// fake_vs_db.test.mjs sends the same requests to this and to the disposable database (through tests/db/rest-bridge.mjs)
// and lists every difference that remains.
import http from "node:http";

const STAMPED = ["deals", "bankers", "notes", "settings"];
const LOGGED = ["deals", "bankers"];
const COLUMNS = {
  profiles: ["id", "username", "display_name", "role", "created_at"],
  deals: ["id", "doc", "created_at", "updated_at", "updated_by"],
  bankers: ["id", "doc", "created_at", "updated_at", "updated_by"],
  notes: ["id", "doc", "created_at", "updated_at", "updated_by"],
  settings: ["id", "doc", "created_at", "updated_at", "updated_by"],
  history: ["id", "tbl", "record_id", "op", "changes", "changed_at", "changed_by"],
  kensho_store: ["id", "doc", "fetched_at"],
};
const BOOKKEEPING = ["updatedAt", "updatedBy", "updatedByName", "stageSince"];
const clone = (x) => JSON.parse(JSON.stringify(x));
// jsonb compares values, not key order: {a,b} and {b,a} are the same document to the database.
const canon = (x) => JSON.stringify(x, (k, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((key) => [key, v[key]])) : v));
const same = (a, b) => canon(a) === canon(b);
// The doc size limits of the migrations' check constraints (pg_column_size of the jsonb; approximated here by the
// size of its JSON text, which is close but not identical, so a row within a few bytes of the limit may differ).
const DOC_MAX = { deals: 262144, bankers: 262144, notes: 262144, settings: 65536 };
/** PostgREST's in.(a,"b,c") list: double-quoted values may hold commas. */
function inList(s) {
  const out = []; let cur = "", q = false;
  for (let i = 0; i < s.length; i++) { const ch = s[i]; if (q) { if (ch === "\\") cur += s[++i]; else if (ch === '"') q = false; else cur += ch; } else if (ch === '"') q = true; else if (ch === ",") { out.push(cur); cur = ""; } else cur += ch; }
  out.push(cur); return out;
}

/**
 * @param {object} o
 * @param {Array} o.users   auth.users: [{id, email, app_metadata}]
 * @param {object} o.tables rows per table; a table left out does not exist (as before its migration ran)
 * @param {string} o.key    the secret key the scripts must send
 */
export function fakeProject({ users = [], tables = {}, key = "sb_secret_test", clock = () => new Date() } = {}) {
  const db = {}; for (const [t, rows] of Object.entries(tables)) db[t] = clone(rows);
  const state = { db, users: clone(users), log: [], writes: 0, failWrite: 0, dropWrite: 0, historySeq: 1000, key };
  if (db.history) state.historySeq = Math.max(1000, ...db.history.map((r) => +r.id || 0)) + 1;
  const now = () => clock().toISOString();
  const err = (status, code, message) => ({ status, body: { code, message, details: null, hint: null } });

  function history(tbl, record_id, op, changes) {
    if (!db.history || !LOGGED.includes(tbl)) return;
    db.history.push({ id: state.historySeq++, tbl, record_id, op, changes, changed_at: now(), changed_by: null });
  }
  function diff(a, b) {
    const d = {};
    for (const k of new Set([...Object.keys(a || {}), ...Object.keys(b || {})])) {
      if (BOOKKEEPING.includes(k)) continue;
      if (!same(a?.[k], b?.[k])) d[k] = { from: a?.[k] ?? null, to: b?.[k] ?? null };
    }
    return d;
  }

  /** One POST: insert or upsert, all rows or none. */
  function write(t, rows, cols, upsert) {
    if (!(t in db)) return err(404, "PGRST205", `Could not find the table 'public.${t}' in the schema cache`);
    if (t === "history" || t === "kensho_store") return err(403, "42501", `permission denied for table ${t}`);   // simpler: the scripts never write these
    for (const c of cols) if (!COLUMNS[t].includes(c)) return err(400, "PGRST204", `Could not find the '${c}' column of '${t}' in the schema cache`);
    const next = clone(db[t]), logs = [], ts = now();
    let inserted = 0;   // PostgREST: 201 when a POST inserted a row, 200 when an upsert only updated
    for (const raw of rows) {
      const r = {}; for (const c of cols) r[c] = raw[c] === undefined ? null : raw[c];
      if (r.id == null) return err(400, "23502", `null value in column "id" of relation "${t}" violates not-null constraint`);
      if (t === "profiles") {
        if (!state.users.some((u) => u.id === r.id)) return err(409, "23503", 'insert or update on table "profiles" violates foreign key constraint "profiles_id_fkey"');
        if (!["ceo", "corpdev"].includes(r.role)) return err(400, "23514", 'new row for relation "profiles" violates check constraint "profiles_role_check"');
        if (!/^[a-z0-9._-]{2,40}$/.test(String(r.username ?? ""))) return err(400, "23514", 'new row for relation "profiles" violates check constraint "profiles_username_check"');
        if (next.some((x) => x.username === r.username && x.id !== r.id)) return err(409, "23505", 'duplicate key value violates unique constraint "profiles_username_key"');
      } else if (cols.includes("doc") && (r.doc == null || typeof r.doc !== "object" || Array.isArray(r.doc) || (DOC_MAX[t] && Buffer.byteLength(JSON.stringify(r.doc)) >= DOC_MAX[t]))) return err(400, "23514", `new row for relation "${t}" violates check constraint "${t}_doc_check"`);
      if (t !== "profiles" && (typeof r.id !== "string" || r.id.length < 1 || r.id.length > 64)) return err(400, "23514", `new row for relation "${t}" violates check constraint "${t}_id_check"`);
      if (cols.includes("created_at") && r.created_at === null) return err(400, "23502", `null value in column "created_at" of relation "${t}" violates not-null constraint`);
      const i = next.findIndex((x) => x.id === r.id);
      if (i > -1 && !upsert) return err(409, "23505", `duplicate key value violates unique constraint "${t}_pkey"`);
      if (i > -1) {
        const before = next[i], after = { ...before };
        for (const c of cols) after[c] = r[c];
        if (STAMPED.includes(t)) { after.updated_at = ts; after.updated_by = null; }
        next[i] = after;
        const d = diff(before.doc, after.doc);
        if (Object.keys(d).length) logs.push([t, r.id, "update", d]);
      } else {
        const row = {}; for (const c of COLUMNS[t]) row[c] = c in r ? r[c] : null;
        if (row.created_at === null && COLUMNS[t].includes("created_at")) row.created_at = ts;
        if (STAMPED.includes(t)) { row.updated_at = ts; row.updated_by = null; }
        next.push(row); inserted++;
        logs.push([t, r.id, "insert", { doc: row.doc }]);
      }
    }
    db[t] = next;
    for (const l of logs) history(...l);
    return { status: inserted || !rows.length ? 201 : 200, body: "" };
  }

  function del(t, ids) {
    if (!(t in db)) return err(404, "PGRST205", `Could not find the table 'public.${t}' in the schema cache`);
    const gone = db[t].filter((r) => ids.includes(r.id));
    db[t] = db[t].filter((r) => !ids.includes(r.id));
    for (const r of gone) history(t, r.id, "delete", { doc: r.doc });
    return { status: 204, body: "" };
  }

  // As the database compares: numbers (history's id) as numbers, text by code point (the C.UTF-8 collation the tests use).
  const cmp = (a, b) => (typeof a === "number" ? a - Number(b) : String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0);
  function select(t, q) {
    if (!(t in db)) return err(404, "PGRST205", `Could not find the table 'public.${t}' in the schema cache`);
    let rows = db[t].slice();
    for (const [k, v] of q) {
      if (["select", "order", "offset", "limit", "columns", "on_conflict"].includes(k)) continue;
      const m = /^eq\.(.*)$/.exec(v); if (m) rows = rows.filter((r) => String(r[k]) === m[1]);
      const g = /^gt\.(.*)$/.exec(v); if (g) rows = rows.filter((r) => cmp(r[k], g[1]) > 0);   // the backup's read by key
    }
    const order = q.get("order"); if (order) { const [c, dir] = order.split("."); rows.sort((a, b) => cmp(a[c], b[c]) * (dir === "desc" ? -1 : 1)); }
    // Supabase's PostgREST answers at most 1,000 rows a request (max-rows), with no error, whatever limit is asked.
    const off = +(q.get("offset") || 0), lim = Math.min(q.get("limit") == null ? rows.length : +q.get("limit"), 1000);
    const sel = q.get("select");   // the columns asked for (select=doc), as PostgREST answers
    const pick = sel && sel !== "*" ? (r) => Object.fromEntries(sel.split(",").map((c) => [c.trim(), r[c.trim()]])) : (r) => r;
    return { status: 200, body: rows.slice(off, off + lim).map(pick) };
  }

  const server = http.createServer((req, res) => {
    let raw = ""; req.on("data", (c) => (raw += c)); req.on("end", () => {
      const u = new URL(req.url, "http://x");
      const entry = { method: req.method, path: u.pathname, query: u.search, prefer: req.headers.prefer || "" };
      state.log.push(entry);
      const send = ({ status, body }) => { res.writeHead(status, { "content-type": "application/json" }); res.end(typeof body === "string" ? body : JSON.stringify(body)); };
      if (req.headers.apikey !== state.key) return send(err(401, "401", "Invalid API key"));
      if (u.pathname === "/auth/v1/admin/users" && req.method === "GET") {
        const page = +u.searchParams.get("page") || 1, per = +u.searchParams.get("per_page") || 50;
        return send({ status: 200, body: { users: state.users.slice((page - 1) * per, page * per).map((x) => ({ aud: "authenticated", role: "authenticated", user_metadata: {}, app_metadata: {}, ...x })), aud: "authenticated" } });
      }
      const m = /^\/rest\/v1\/([a-z_]+)$/.exec(u.pathname);
      if (!m) return send(err(404, "404", "no stand-in for " + req.method + " " + u.pathname));
      const t = m[1];
      if (req.method === "GET") return send(select(t, u.searchParams));
      // Writes: count them, and fail the one a test asks for (before anything is applied, like a dropped statement).
      state.writes++;
      if (state.dropWrite && state.writes === state.dropWrite) { entry.failed = true; return req.socket.destroy(); }
      if (state.failWrite && state.writes === state.failWrite) { entry.failed = true; return send(err(500, "XX000", "injected failure for the test")); }
      if (req.method === "POST") {
        const body = JSON.parse(raw || "[]"), rows = Array.isArray(body) ? body : [body];
        const cols = u.searchParams.get("columns") ? u.searchParams.get("columns").split(",").map((c) => c.replace(/"/g, "")) : Object.keys(rows[0] || {});
        const upsert = /resolution=merge-duplicates/.test(entry.prefer);
        // Without on_conflict, PostgREST upserts on the primary key (id on every deal desk table).
        if (upsert && (u.searchParams.get("on_conflict") || "id") !== "id") return send(err(400, "42P10", "there is no unique or exclusion constraint matching the ON CONFLICT specification"));
        entry.table = t; entry.rows = rows.length; entry.ids = rows.map((r) => r.id);
        const r = write(t, rows, cols, upsert); entry.status = r.status; return send(r);
      }
      if (req.method === "DELETE") {
        const f = /^in\.\((.*)\)$/.exec(u.searchParams.get("id") || "");
        if (!f) return send(err(400, "21000", "DELETE requires a WHERE clause"));
        const ids = inList(f[1]);
        entry.table = t; entry.ids = ids;
        return send(del(t, ids));
      }
      send(err(405, "405", "method not allowed"));
    });
  });

  return {
    state, db,
    start: () => new Promise((r) => server.listen(0, "127.0.0.1", () => r(`http://127.0.0.1:${server.address().port}`))),
    close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(() => r()); }),
    writeLog: () => state.log.filter((l) => l.method !== "GET"),
  };
}
