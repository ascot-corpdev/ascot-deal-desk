// TEST ONLY. Lets the real `npm run logins` (scripts/logins.mjs) run against a harness database: a tiny HTTP server that
// answers the few Supabase Auth admin requests the script makes (create, read, update and delete a user) from the
// harness's own auth.users, and passes everything else (the tables, the Auth user list) to tests/db/rest-bridge.mjs.
// New users get a new random id, as in a real project, so a replacement project's logins never share an id with the
// project that was backed up.
//
//   const bridge = await startBridge(db), front = await startAuthFront(db, bridge);
//   spawn("node", ["scripts/logins.mjs", "add", "corpdev1", "corpdev", "Corp Dev 1"], { env: front.childEnv() });
//   await front.close(); await bridge.close();
//
// What it is not: Supabase Auth. Passwords are accepted and thrown away (nothing here can sign anyone in); a user is
// {id, email, user_metadata, app_metadata}. It listens on 127.0.0.1 only and answers only the bridge's made-up key.
import http from "node:http";
import { randomUUID } from "node:crypto";
import { lit } from "./harness.mjs";

export async function startAuthFront(db, bridge) {
  const log = [];
  const userJson = (id) => { const u = db.rows(`select id, aud, role, email, raw_app_meta_data as app_metadata, raw_user_meta_data as user_metadata, created_at, updated_at from auth.users where id = ${lit(id)}`)[0]; return u || null; };
  const server = http.createServer((req, res) => {
    let raw = ""; req.on("data", (c) => (raw += c));
    req.on("end", async () => {
      const u = new URL(req.url, "http://127.0.0.1"), send = (status, body) => { res.writeHead(status, { "content-type": "application/json" }); res.end(typeof body === "string" ? body : JSON.stringify(body)); };
      const bearer = String(req.headers.authorization || "").replace(/^Bearer /, "");
      const m = /^\/auth\/v1\/admin\/users(?:\/([0-9a-f-]{36}))?$/.exec(u.pathname);
      try {
        if (m && !(req.method === "GET" && !m[1])) {
          log.push({ method: req.method, path: u.pathname });
          if (req.headers.apikey !== bridge.key || bearer !== bridge.key) return send(401, { code: 401, msg: "Invalid API key" });
          const body = raw ? JSON.parse(raw) : {};
          if (req.method === "POST" && !m[1]) {
            if (!/^[^@\s]+@[^@\s]+$/.test(String(body.email || ""))) return send(422, { code: 422, error_code: "validation_failed", msg: "Unable to validate email address: invalid format" });
            if (db.rows(`select 1 as x from auth.users where email = ${lit(body.email)}`).length) return send(422, { code: 422, error_code: "email_exists", msg: "A user with this email address has already been registered" });
            const id = randomUUID();
            db.sql(`insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values (${lit(id)}, ${lit(body.email)}, now(), ${lit(JSON.stringify(body.user_metadata || {}))});`, "supabase_admin");
            return send(200, userJson(id));
          }
          if (!m[1] || !userJson(m[1])) return send(404, { code: 404, error_code: "user_not_found", msg: "User not found" });
          if (req.method === "GET") return send(200, userJson(m[1]));
          if (req.method === "PUT") { if (body.app_metadata) db.sql(`update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || ${lit(JSON.stringify(body.app_metadata))}::jsonb where id = ${lit(m[1])};`, "supabase_admin"); return send(200, userJson(m[1])); }
          if (req.method === "DELETE") { db.sql(`delete from auth.users where id = ${lit(m[1])};`, "supabase_admin"); return send(200, {}); }
          return send(405, { code: 405, msg: "auth front: not implemented" });
        }
        // everything else: the bridge
        const headers = {}; for (const k of ["apikey", "authorization", "prefer", "content-type", "accept", "accept-profile", "content-profile", "range"]) if (req.headers[k]) headers[k] = req.headers[k];
        const up = await fetch(bridge.url + u.pathname + u.search, { method: req.method, headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : raw });
        const text = await up.text(), out = { "content-type": up.headers.get("content-type") || "application/json" };
        for (const k of ["content-range", "x-total-count"]) if (up.headers.get(k)) out[k] = up.headers.get(k);
        res.writeHead(up.status, out); res.end(text);
      } catch (e) { send(500, { code: 500, msg: "auth front: " + String(e && e.message || e) }); }
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  server.unref();
  const url = `http://127.0.0.1:${server.address().port}`;
  return { url, key: bridge.key, log,
    childEnv: (extra = {}) => ({ PATH: process.env.PATH, HOME: process.env.HOME, SUPABASE_URL: url, SUPABASE_SECRET_KEY: bridge.key, ...extra }),
    close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(() => r()); }) };
}
