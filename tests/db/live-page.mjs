// TEST ONLY. The page itself in Chromium, signed in on the password route as one of the harness's logins, with the REAL
// supabase-js (node_modules, the version the page pins) talking to a REAL PostgREST (POSTGREST_BIN) in front of a
// harness database. Nothing is mocked between the page and the database: the page's requests are the ones it sends
// in production, and the database's answers (row-level security, triggers, the trash functions, PostgREST's errors
// and its schema cache) are the real ones. Any copy of the page can be driven: today's web/index.html, or the copy
// that is live before a release, against a database with or without the newest migrations.
//
//   const live = await startLive(db);                 // null when POSTGREST_BIN isn't set
//   const t = await live.open({ html, who: "corpdev" });   // signs in through the page's own form
//   await t.p.click(...);  t.rest  (every REST request: method, path, status, error code)  t.toasts()
//   await live.stop();
//
// What stands in for Supabase, and how closely:
//   Auth       a few answers in GoTrue's shape (password sign-in, the user, sign-out), for the harness's logins with
//              any password; the access token is signed with PostgREST's own made-up secret, so PostgREST checks it.
//   Realtime   the socket is answered (joins accepted) and never sends a change: the page behaves as it does when live
//              updates are slow or down, and re-reads after its own writes, as it does anyway.
//   Functions  404, as on a project where the optional functions aren't deployed.
// Everything is on 127.0.0.1 or intercepted inside the browser; no request leaves the machine.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import { startPostgrest } from "./postgrest-real.mjs";
import { LOGINS, EMAIL_DOMAIN, ROOT } from "./harness.mjs";

const SB = "https://made-up-ref.supabase.co", BASE = "http://deal.test/", KEY = "sb_publishable_made_up";
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "*" };

export async function startLive(db, { maxRows = 1000, logins = LOGINS } = {}) {
  const pg = await startPostgrest(db, { maxRows });
  if (!pg) return null;
  const REAL_SB = readFileSync(join(ROOT, "node_modules", "@supabase", "supabase-js", "dist", "umd", "supabase.js"), "utf8");
  const browser = await chromium.launch();
  const byUsername = new Map(Object.values(logins).map((u) => [u.username, u]));
  const userOf = (u) => ({ id: u.id, aud: "authenticated", role: "authenticated", email: `${u.username}@${EMAIL_DOMAIN}`, email_confirmed_at: "2026-01-01T00:00:00Z", phone: "", confirmed_at: "2026-01-01T00:00:00Z",
    last_sign_in_at: new Date().toISOString(), app_metadata: { provider: "email", providers: ["email"] }, user_metadata: { username: u.username }, identities: [], created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z", is_anonymous: false });
  const sessionOf = (u) => ({ access_token: pg.token({ sub: u.id, role: "authenticated", aud: "authenticated", email: `${u.username}@${EMAIL_DOMAIN}`, app_metadata: { provider: "email" }, user_metadata: { username: u.username }, is_anonymous: false }),
    token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: "refresh-" + u.username, user: userOf(u) });
  const subOf = (bearer) => { try { return JSON.parse(Buffer.from(String(bearer).split(".")[1], "base64url").toString()).sub; } catch { return null; } };
  const contexts = new Set();

  /** Opens `html` (a whole copy of index.html) and signs in as `who` through the page's own form. */
  async function open({ html, who = "corpdev", viewport = { width: 1440, height: 900 }, hash = "", signIn = true } = {}) {
    const ctx = await browser.newContext({ viewport, timezoneId: "UTC" }); contexts.add(ctx);
    const p = await ctx.newPage();
    const t = { p, ctx, rest: [], errors: [], console: [], who };
    p.on("pageerror", (e) => t.errors.push(String(e)));
    p.on("console", (m) => { if (m.type() === "error") t.console.push(m.text()); });
    await ctx.route("**/*", async (r) => {
      const req = r.request(), u = req.url(), J = (status, o) => r.fulfill({ status, contentType: "application/json", headers: CORS, body: JSON.stringify(o) });
      try {
        if (req.method() === "OPTIONS") return r.fulfill({ status: 200, headers: CORS });
        if (u.startsWith(SB + "/auth/v1/token")) {
          const grant = new URL(u).searchParams.get("grant_type"), body = JSON.parse(req.postData() || "{}");
          const name = grant === "password" ? String(body.email || "").split("@")[0] : String(body.refresh_token || "").replace(/^refresh-/, "");
          const user = byUsername.get(name);
          return user ? J(200, sessionOf(user)) : J(400, { code: 400, error_code: "invalid_credentials", msg: "Invalid login credentials" });
        }
        if (u.startsWith(SB + "/auth/v1/user")) { const id = subOf((req.headers()["authorization"] || "").replace(/^Bearer /, "")), user = Object.values(logins).find((x) => x.id === id); return user ? J(200, userOf(user)) : J(401, { code: 401, msg: "invalid JWT" }); }
        if (u.startsWith(SB + "/auth/v1/logout")) return r.fulfill({ status: 204, headers: CORS });
        if (u.startsWith(SB + "/rest/v1/")) {
          const url = new URL(u), h = req.headers(), bearer = (h["authorization"] || "").replace(/^Bearer /, ""), fwd = {};
          for (const k of ["accept", "content-type", "prefer", "range", "range-unit", "accept-profile", "content-profile"]) if (h[k]) fwd[k] = h[k];
          if (bearer && bearer !== KEY) fwd.authorization = "Bearer " + bearer;   // the publishable key alone is an anonymous request
          const up = await fetch(pg.url + url.pathname.slice("/rest/v1".length) + url.search, { method: req.method(), headers: fwd, body: ["GET", "HEAD"].includes(req.method()) ? undefined : req.postData() });
          const text = await up.text(); let code = null, message = null;
          if (up.status >= 400) { try { const e = JSON.parse(text); code = e.code; message = e.message; } catch { /* not JSON */ } }
          t.rest.push({ method: req.method(), path: url.pathname.slice("/rest/v1/".length), query: decodeURIComponent(url.search), prefer: h["prefer"] || "", status: up.status, code, message, rows: up.status < 300 && text.startsWith("[") ? JSON.parse(text).length : null });
          const headers = { ...CORS }; for (const k of ["content-range", "content-type", "content-profile", "preference-applied"]) if (up.headers.get(k)) headers[k] = up.headers.get(k);
          return r.fulfill({ status: up.status, headers, body: text });
        }
        if (u.startsWith(SB + "/functions/v1/")) return J(404, { code: "NOT_FOUND", message: "Requested function was not found" });
        if (/supabase\.js/.test(u)) return r.fulfill({ contentType: "application/javascript", body: REAL_SB });
        if (/config\.js/.test(u)) return r.fulfill({ contentType: "application/javascript", body: `window.DEALDESK_CONFIG=${JSON.stringify({ supabaseUrl: SB, supabaseAnonKey: KEY, usernameDomain: EMAIL_DOMAIN })};` });
        if (u === BASE || u.startsWith(BASE + "#") || u.startsWith(BASE + "index.html")) return r.fulfill({ contentType: "text/html", body: html });
        return r.fulfill({ status: 404, body: "" });
      } catch (e) { t.errors.push("route: " + String(e)); try { await r.abort("failed"); } catch { /* already answered */ } }
    });
    await ctx.routeWebSocket(/\/realtime\/v1\/websocket/, (ws) => {
      ws.onMessage((m) => { let a; try { a = JSON.parse(String(m)); } catch { return; } const [jr, ref, topic, event, payload] = a;
        if (event === "heartbeat") return ws.send(JSON.stringify([null, ref, "phoenix", "phx_reply", { status: "ok", response: {} }]));
        if (event === "phx_join") { const pc = (((payload || {}).config || {}).postgres_changes || []).map((f, i) => ({ ...f, id: 7000 + i })); return ws.send(JSON.stringify([jr, ref, topic, "phx_reply", { status: "ok", response: { postgres_changes: pc } }])); }
        return ws.send(JSON.stringify([jr, ref, topic, "phx_reply", { status: "ok", response: {} }]));
      });
    });
    await p.goto(BASE + hash);
    // every message the page shows in its toast, in order (the toast itself goes after three seconds)
    await p.evaluate(() => { window.__toasts = []; const orig = window.toast; if (typeof orig === "function") window.toast = function (m) { window.__toasts.push(String(m)); return orig.apply(this, arguments); }; });
    t.toasts = () => p.evaluate(() => window.__toasts.slice());
    t.txt = async (sel) => ((await p.textContent(sel).catch(() => "")) || "").replace(/\s+/g, " ").trim();
    t.settle = async (ms = 600) => { await p.waitForTimeout(ms); };
    t.writes = () => t.rest.filter((x) => x.method !== "GET");
    t.failed = () => t.rest.filter((x) => x.status >= 400);
    if (signIn) {
      const u = logins[who] || [...byUsername.values()].find((x) => x.username === who);
      await p.waitForSelector("#li_user", { timeout: 15000 });
      await p.fill("#li_user", u.username); await p.fill("#li_pw", "any-password-the-stand-in-accepts");
      await p.click("#loginForm button");
      await p.waitForFunction(() => !document.querySelector(".login"), null, { timeout: 15000 }).catch(() => {});
      await p.waitForTimeout(1200);
    }
    return t;
  }
  async function stop() { for (const c of contexts) { try { await c.close(); } catch { /* closed */ } } await browser.close(); pg.stop(); }
  return { pg, open, stop, SB, BASE };
}
