// A very small PostgreSQL client for the randomised database suites (tests/db/trash_random.test.mjs,
// snapshots_random.test.mjs): one long-lived connection per login to the harness's throwaway cluster, so thousands of
// requests cost a round trip each instead of a psql process each, and two connections can be interleaved exactly
// (one transaction held open while the other runs or waits) with no sleeps. Plain Node; no npm package.
//
// It speaks only what these suites need of the protocol (version 3.0): the start-up message over the harness's unix
// socket with trust authentication, the simple query message, and the answers to it (rows as text, the error's fields,
// the transaction status). It refuses anything but the socket of a harness database (startDb() in harness.mjs).
//
//   const c = await connect(db, "authenticator");      // db: from startDb()
//   const r = await c.query("select 1 as one; select 2 as two");
//   r.results   [{ fields: ["one"], rows: [["1"]], tag: "SELECT 1" }, ...]  one per statement that completed
//   r.error     null, or { code, message, detail, hint, where } for the statement that failed (the rest are skipped)
//   r.status    "I" idle, "T" in a transaction, "E" in a failed transaction (send "rollback")
//   c.pid       the server process, for pg_blocking_pids()
//   await c.close();
//
//   const s = session(c);                               // requests as a login, each its own transaction
//   const a = await s.request("corpdev", "select public.archive_deal('d1', now()) as r");
//   a.now, a.rows, a.error                               // the transaction's now() as JSON text; the statement's rows
//   await s.begin("corpdev"); const p = s.run(sql); ... await s.end("commit" | "rollback");   // a held transaction
import { createConnection } from "node:net";
import { join } from "node:path";
import { claimsFor, lit } from "./harness.mjs";

const cstr = (s) => Buffer.concat([Buffer.from(String(s), "utf8"), Buffer.from([0])]);

/** Connects to a harness database as a database role (default the superuser, as db.rows() does). */
export function connect(db, user = "supabase_admin") {
  if (!db || typeof db.sock !== "string" || !db.sock.startsWith(db.base) || !/deal-desk-db-/.test(db.base)) throw new Error("pgwire connects only to a database made by startDb()");
  const path = join(db.sock, `.s.PGSQL.${db.port}`);
  return new Promise((resolve, reject) => {
    const sock = createConnection({ path });
    let buf = Buffer.alloc(0), ready = false, closed = false, cur = null;
    const conn = {
      pid: null, user, closed: false,
      /** One simple-query message (any number of statements). Resolves when the server is ready again; never rejects
       *  for an SQL error (r.error), only when the connection is lost. One at a time per connection. */
      query(sql) {
        if (closed) return Promise.reject(new Error("connection closed"));
        if (cur) return Promise.reject(new Error("pgwire: a query is already running on this connection"));
        return new Promise((res, rej) => {
          cur = { res, rej, results: [], error: null, open: null, notices: [] };
          const body = cstr(sql), head = Buffer.alloc(5);
          head.write("Q", 0); head.writeInt32BE(body.length + 4, 1);
          sock.write(Buffer.concat([head, body]));
        });
      },
      get busy() { return !!cur; },
      close() {
        if (closed) return Promise.resolve();
        return new Promise((res) => { sock.once("close", () => res()); try { const x = Buffer.alloc(5); x.write("X", 0); x.writeInt32BE(4, 1); sock.end(x); } catch { res(); } });
      },
    };
    const fields = (p) => { const o = {}; let i = 0; while (i < p.length && p[i] !== 0) { const k = String.fromCharCode(p[i]); const e = p.indexOf(0, i + 1); o[k] = p.toString("utf8", i + 1, e); i = e + 1; } return o; };
    const errOf = (f) => ({ code: f.C || "unknown", message: f.M || "", detail: f.D || null, hint: f.H || null, where: f.W || null, severity: f.V || f.S || null });
    function message(type, p) {
      if (type === "R") { const code = p.readInt32BE(0); if (code !== 0) { sock.destroy(); reject(new Error("pgwire: the server asked for a password (the harness uses trust); code " + code)); } return; }
      if (type === "K") { conn.pid = p.readInt32BE(0); return; }
      if (type === "S" || type === "A") return;
      if (type === "N") { if (cur) cur.notices.push(errOf(fields(p))); return; }
      if (type === "Z") {
        const status = String.fromCharCode(p[0]);
        if (!ready) { ready = true; resolve(conn); return; }
        const c = cur; cur = null;
        if (c) c.res({ results: c.results, error: c.error, status, notices: c.notices });
        return;
      }
      if (type === "E") { const e = errOf(fields(p)); if (!ready) { sock.destroy(); reject(new Error(`pgwire: ${e.code} ${e.message}`)); return; } if (cur) { cur.error = cur.error || e; cur.open = null; } return; }
      if (!cur) return;
      if (type === "T") {
        const n = p.readInt16BE(0), names = []; let i = 2;
        for (let k = 0; k < n; k++) { const e = p.indexOf(0, i); names.push(p.toString("utf8", i, e)); i = e + 1 + 18; }
        cur.open = { fields: names, rows: [], tag: null };
      } else if (type === "D") {
        const n = p.readInt16BE(0), row = []; let i = 2;
        for (let k = 0; k < n; k++) { const len = p.readInt32BE(i); i += 4; if (len < 0) row.push(null); else { row.push(p.toString("utf8", i, i + len)); i += len; } }
        if (cur.open) cur.open.rows.push(row);
      } else if (type === "C") {
        const tag = p.toString("utf8", 0, p.length - 1);
        if (cur.open) { cur.open.tag = tag; cur.results.push(cur.open); cur.open = null; } else cur.results.push({ fields: [], rows: [], tag });
      } else if (type === "I") cur.results.push({ fields: [], rows: [], tag: "" });
    }
    sock.on("connect", () => {
      const body = Buffer.concat([cstr("user"), cstr(user), cstr("database"), cstr("postgres"), cstr("client_encoding"), cstr("UTF8"), cstr("TimeZone"), cstr("UTC"), cstr("application_name"), cstr("deal-desk-tests"), Buffer.from([0])]);
      const head = Buffer.alloc(8); head.writeInt32BE(body.length + 8, 0); head.writeInt32BE(196608, 4);
      sock.write(Buffer.concat([head, body]));
    });
    sock.on("data", (d) => {
      buf = buf.length ? Buffer.concat([buf, d]) : d;
      while (buf.length >= 5) {
        const len = buf.readInt32BE(1);
        if (buf.length < 1 + len) break;
        const type = String.fromCharCode(buf[0]), payload = buf.subarray(5, 1 + len);
        buf = buf.subarray(1 + len);
        message(type, payload);
      }
    });
    const lost = (why) => { if (closed) return; closed = true; conn.closed = true; const c = cur; cur = null; if (!ready) reject(new Error("pgwire: " + why)); if (c) c.rej(new Error("pgwire: connection lost: " + why)); };
    sock.on("error", (e) => lost(e.message));
    sock.on("close", () => lost("closed"));
  });
}

/** The first row of the last statement's result, as an object (null when there is none). */
export const firstRow = (r) => { const x = r.results[r.results.length - 1]; return x && x.rows.length ? Object.fromEntries(x.fields.map((f, i) => [f, x.rows[0][i]])) : null; };

/**
 * Requests as a login over one connection (made as "authenticator", the role PostgREST connects as): each request is
 * its own transaction, begun with the role and JWT claims PostgREST would set (as harness.mjs's q() does through
 * psql), committed if the statement succeeds and rolled back if it fails.
 *   request(who, sql)  ->  { now, rows, tag, error }   sql: ONE statement; rows as objects of text (null for SQL null)
 *   begin(who) / run(sql) / end("commit" | "rollback")   the same, held open: for interleaving two connections
 */
export function session(conn) {
  // On a connection made as "authenticator": the login's role and claims. On any other (the owner, as the SQL editor
  // connects): the connection's own role, with no claims; `who` is then only a label.
  const login = conn.user === "authenticator", at = login ? 3 : 1;
  const prelude = (who) => {
    if (!login) return "begin; select to_json(now())::text as now;";
    const { role, claims } = claimsFor(who);
    return `begin; set local role ${role}; set local "request.jwt.claims" to ${lit(JSON.stringify(claims))}; select to_json(now())::text as now;`;
  };
  const shape = (x) => (x ? { rows: x.rows.map((row) => Object.fromEntries(x.fields.map((f, i) => [f, row[i]]))), tag: x.tag } : { rows: [], tag: null });
  let held = null;
  return {
    conn,
    async request(who, sql) {
      if (held) throw new Error("pgwire: a held transaction is open on this session");
      const r = await conn.query(`${prelude(who)} ${sql}\n; commit;`);
      if (r.status !== "I") await conn.query("rollback");
      const now = r.results[at] && r.results[at].rows[0] ? JSON.parse(r.results[at].rows[0][0]) : null;
      if (r.error) return { now, rows: null, tag: null, error: r.error };
      return { now, ...shape(r.results[at + 1]), error: null };
    },
    /** Opens a transaction as a login and leaves it open. Returns its now(). */
    async begin(who) {
      if (held) throw new Error("pgwire: a held transaction is already open on this session");
      const r = await conn.query(prelude(who));
      if (r.error) { await conn.query("rollback"); throw new Error(`pgwire: could not begin as ${who}: ${r.error.code} ${r.error.message}`); }
      held = { who, now: JSON.parse(r.results[at].rows[0][0]) };
      return held.now;
    },
    /** One statement inside the held transaction. The promise settles when the statement does: it stays pending while
     *  the statement waits for another connection's lock. */
    async run(sql) {
      if (!held) throw new Error("pgwire: no held transaction");
      const r = await conn.query(sql);
      held.failed = held.failed || !!r.error;
      if (r.error) return { now: held.now, rows: null, tag: null, error: r.error };
      return { now: held.now, ...shape(r.results[r.results.length - 1]), error: null };
    },
    /** Ends the held transaction: "commit" (a failed one is rolled back, as the server would) or "rollback". */
    async end(how = "commit") {
      if (!held) return;
      const h = held; held = null;
      await conn.query(h.failed || how !== "commit" ? "rollback" : "commit");
    },
    get held() { return held; },
  };
}

/** Waits until a statement running on `pid` has either finished (its promise settled) or is waiting for a lock that
 *  another connection holds. `observer`: a third connection. Resolves {done: true, value} or {done: false, blockedBy}. */
export async function settledOrBlocked(promise, pid, observer) {
  let done = false, value, failure;
  promise.then((v) => { done = true; value = v; }, (e) => { done = true; failure = e; });
  for (;;) {
    await new Promise((r) => setImmediate(r));
    if (done) { if (failure) throw failure; return { done: true, value }; }
    const r = await observer.query(`select array_to_string(pg_blocking_pids(${Number(pid)}), ',') as b`);
    if (done) { if (failure) throw failure; return { done: true, value }; }
    const b = r.results[0] && r.results[0].rows[0] ? r.results[0].rows[0][0] : "";
    if (b) return { done: false, blockedBy: b.split(",").map(Number) };
  }
}
