// The deal desk's Cloudflare Worker: serves the site (web/) at deal-desk.<account>.workers.dev behind Cloudflare Access,
// and is the only way in to a Supabase session on that address. Plain JavaScript module: no build step, no dependencies.
// Ported from the team's lookup site (its worker/index.js), with this site's settings and headers.
//
// It runs before every request (wrangler.toml: run_worker_first) and fails closed: a request is answered only when
// it carries a valid Cloudflare Access sign-in for this site, the Cf-Access-Jwt-Assertion header Access adds,
// checked here against the team's public keys (signature, issuer, audience, expiry). With Access switched off, a
// token for another application (the lookup site's included), or the settings below missing, it answers 403 and
// serves nothing.
//
//   GET  /config.js     the page's settings, written from this Worker's settings (the uploaded web/config.js is never served),
//                       with the version stamp written before the deploy (web/worker-build.json; scripts/worker-stamp.mjs)
//   POST /auth/session  passes the Access token on to the Supabase function signin, which checks it again itself
//                       and returns a short Supabase session (the access token only) and the person's profile
//   GET  /auth/signout  sends the browser to Access's own logout address
//   GET  /auth/back     a small page for "Sign in again": opened in a new tab when the page's Cloudflare sign-in has
//                       ended, so Access signs the person in there; it tells the deal desk tab, which then carries on
//                       with what was on screen, and closes
//   anything else       the file from web/
//
// Settings on the Worker (none is a secret, but the repository is public, so none is committed; set them with
// `npx wrangler secret put NAME`, which a deploy never removes):
//   TEAM_DOMAIN               <team>.cloudflareaccess.com (the same team as the lookup site)
//   POLICY_AUD                this site's Access application's Audience (AUD) tag; several may be comma-separated
//   SUPABASE_URL              https://<project>.supabase.co
//   SUPABASE_PUBLISHABLE_KEY  sb_publishable_... (never the secret key: a secret key is refused, not served)
// Optional, the same as the GitHub Pages copy's repository variables (scripts/pages-config.mjs, run by .github/workflows/tests.yml):
//   USERNAME_DOMAIN, COPILOT_CLIENT_ID, COPILOT_TENANT_ID, TEAMS_CHAT_ID, TEAMS_CHAT_NAME, MS_CLIENT_ID, MS_TENANT_ID
// Optional, this address only:
//   MS_REDIRECT_ADDED         "yes" once https://<this address>/auth.html is a redirect URI of the Microsoft app
//                             (README step 8). Until then the Copilot and Teams panels say which address to add.

const KEYS_FOR_MS = 3600e3, REFETCH_AFTER_MS = 10e3, SKEW_S = 30;

const b64url = (s) => {
  if (typeof s !== "string" || !/^[A-Za-z0-9_-]*$/.test(s) || s.length % 4 === 1) return null;
  try { return Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0)); }
  catch { return null; }
};
const jsonPart = (s) => {
  const b = b64url(s);
  if (!b) return null;
  try { const v = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(b)); return v && typeof v === "object" && !Array.isArray(v) ? v : null; }
  catch { return null; }
};
/* The team domain as a bare host name, or null. Forgiving about how it was pasted: quotes round it, https://, a
   whole sign-in address (the host is kept, the rest dropped), or the team name alone (".cloudflareaccess.com" is
   added). Whatever it is given, the result only ever names a host that is then asked over https. */
export const teamHost = (v) => {
  let s = String(v ?? "").trim().replace(/^["'`]+|["'`]+$/g, "").trim().toLowerCase();
  s = s.replace(/^https:\/\//, "").replace(/[\/?#].*$/, "");
  if (/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(s)) s += ".cloudflareaccess.com";
  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(s) ? s : null;
};
const auds = (v) => String(v ?? "").split(",").map((s) => s.trim()).filter(Boolean);
/** Which of the two sign-in settings is at fault, in plain words (never the value itself). */
export function settingsProblem(env) {
  const out = [];
  if (!String(env.TEAM_DOMAIN ?? "").trim()) out.push("TEAM_DOMAIN is missing.");
  else if (!teamHost(env.TEAM_DOMAIN)) out.push("TEAM_DOMAIN is set, but it isn't a team domain. It should look like your-team.cloudflareaccess.com.");
  if (!auds(env.POLICY_AUD).length) out.push("POLICY_AUD is missing.");
  return out.join(" ");
}

/** A secret key, by its form: the new sb_secret_ keys, and legacy JWT keys whose role is service_role. */
export function isSecretKey(key) {
  const k = String(key ?? "").trim();
  if (/^sb_secret_/i.test(k) || /service_role/.test(k)) return true;
  const part = k.split(".");
  if (part.length === 3) { const c = jsonPart(part[1]); if (c && c.role === "service_role") return true; }
  return false;
}
const text = (v, max = 1000) => String(v ?? "").trim().slice(0, max);
/** The Supabase address this Worker passes to the page: only a plain https origin (as the Pages workflow trims it). */
export function supabaseOrigin(v) {
  const url = String(v ?? "").trim().replace(/\/+$/, "").replace(/\/(rest|auth)\/v1$/, "");
  try { const u = new URL(url); if (u.protocol === "https:" && !u.search && !u.hash && !u.username && !u.password && u.pathname === "/") return u.origin; } catch { /* not an address */ }
  return "";
}
const yes = (v) => /^(yes|true|1|on)$/i.test(String(v ?? "").trim());

/** Which commit this copy runs and when it was deployed, for the page's version line ("Version abc1234, deployed
    13 Dec 2026 · Cloudflare copy"), from web/worker-build.json, which scripts/worker-stamp.mjs writes before every
    `npx wrangler deploy` (wrangler.toml, [build]). Only what checks out is passed on: a full commit id, a real time,
    the branch when it isn't main, and whether the checkout had uncommitted changes. Without a usable stamp, the commit
    and date are blank and the page says "Version unknown"; nothing is guessed. */
export function buildInfo(stamp) {
  const s = stamp && typeof stamp === "object" ? stamp : {};
  const commit = typeof s.commit === "string" && /^[0-9a-f]{40}$/.test(s.commit) ? s.commit : "";
  const t = typeof s.stampedAt === "string" ? Date.parse(s.stampedAt) : NaN;
  const branch = commit && typeof s.branch === "string" ? s.branch.trim().slice(0, 100) : "";
  return {
    host: "cloudflare", commit, date: Number.isFinite(t) ? new Date(t).toISOString() : "",
    ...(commit && s.localChanges === true ? { localChanges: true } : {}),
    ...(branch && branch !== "main" ? { branch } : {}),
  };
}

/** The page's settings: every key the GitHub Pages copy's config.js has (scripts/pages-config.mjs), from the Worker's
    settings of the same names, plus signOn "cloudflare" (the page then uses Cloudflare sign-on, not passwords),
    msRedirectAdded and build (buildInfo). The key is passed on only when it isn't a secret key (a secret key is never
    served, even if set by mistake). */
export function pageSettings(env, stamp) {
  const key = text(env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY);
  const secret = isSecretKey(key);
  return {
    supabaseUrl: supabaseOrigin(env.SUPABASE_URL),
    supabaseAnonKey: secret ? "" : key,
    usernameDomain: text(env.USERNAME_DOMAIN, 200) || "deal-desk.local",
    copilotClientId: text(env.COPILOT_CLIENT_ID, 200),
    copilotTenantId: text(env.COPILOT_TENANT_ID, 200),
    teamsChatId: text(env.TEAMS_CHAT_ID),
    teamsChatName: text(env.TEAMS_CHAT_NAME, 200),
    msClientId: text(env.MS_CLIENT_ID, 200),
    msTenantId: text(env.MS_TENANT_ID, 200),
    signOn: "cloudflare",
    msRedirectAdded: yes(env.MS_REDIRECT_ADDED),
    build: buildInfo(stamp),
    ...(secret ? { configProblem: "secret_key" } : {}),
  };
}

/** The page's settings as a script. JSON with <, >, &, and the two line separators escaped, so no value can end
    the script or start markup, whatever it holds. */
export function configScript(env, stamp) {
  const json = JSON.stringify(pageSettings(env, stamp)).replace(/[<>&\u2028\u2029]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
  return `window.DEALDESK_CONFIG = ${json};\n`;
}

/** The Content-Security-Policy for the site's files: what web/index.html and web/auth.html load and nothing else.
    Scripts: the page's own inline code and jsDelivr (supabase-js, PptxGenJS). Connections: this address (/auth/session),
    the Supabase project (https and its realtime socket), Microsoft sign-in and Graph (Copilot and Teams panels).
    Images: company logos come from Google's favicon service (which answers from gstatic.com). No one may frame it. */
export function contentSecurityPolicy(env) {
  const sb = supabaseOrigin(env.SUPABASE_URL);
  const connect = ["'self'", ...(sb ? [sb, sb.replace(/^https:/, "wss:")] : []), "https://login.microsoftonline.com", "https://graph.microsoft.com"];
  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://www.google.com https://*.gstatic.com",
    `connect-src ${connect.join(" ")}`,
    "frame-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join("; ");
}

const SECURITY = { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "same-origin", "X-Frame-Options": "DENY" };
const NO_STORE = "no-store";

function page(status, title, body) {
  const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title>`
    + `<style>body{font:16px/1.5 Arial,Helvetica,sans-serif;margin:0;padding:48px 16px;color:#1d2433;background:#fff}main{max-width:560px;margin:0 auto}h1{font-size:22px}</style></head>`
    + `<body><main><h1>${esc(title)}</h1><p>${esc(body)}</p></main></body></html>`;
  return new Response(html, { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": NO_STORE, "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'", ...SECURITY } });
}
/* "Sign in again" lands here after Access's sign-in: tell the deal desk tabs (same origin, BroadcastChannel) and close.
   Static text and a fixed script, nothing from the request. */
const BACK_SCRIPT = `try{var c=new BroadcastChannel("dealdesk-signon");c.postMessage("signed-in");c.close();}catch(e){}setTimeout(function(){window.close();},400);`;
export function backPage() {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Signed in again</title>`
    + `<style>body{font:16px/1.5 Arial,Helvetica,sans-serif;margin:0;padding:48px 16px;color:#1d2433;background:#fff}main{max-width:560px;margin:0 auto}h1{font-size:22px}</style></head>`
    + `<body><main><h1>You're signed in again</h1><p>Go back to the deal desk tab: it carries on by itself. You can close this tab.</p></main><script>${BACK_SCRIPT}</script></body></html>`;
  return new Response(html, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": NO_STORE, "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-ancestors 'none'", ...SECURITY } });
}
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": NO_STORE, ...SECURITY } });

export const TEXT = {
  notSetUp: "This site's Cloudflare sign-in isn't set up yet, so nothing is served. If you run the site, set TEAM_DOMAIN and POLICY_AUD on the Worker (README, Cloudflare sign-on).",
  signIn: "You need to sign in through Cloudflare to use the deal desk. Open the site's address again to sign in. If this keeps happening, ask Corp Dev to check that your email address is on the list.",
  keys: "Cloudflare's sign-in check couldn't be reached. Wait a minute and reload the page.",
  unreachable: "The sign-in service can't be reached. Try again in a minute.",
};

/** A Worker with its own fetch and clock, so tests can run it under Node with stand-ins. */
export function createWorker({ fetch: fetchFn, now = () => Date.now() } = {}) {
  let keys = null, keysAt = 0, keysTeam = "";
  let stamp;   // web/worker-build.json, read once: the files can't change without a new deploy (a new Worker instance)

  /** The deploy's version stamp from the uploaded files, or null (missing, unreadable, not JSON). */
  async function readStamp(env, origin) {
    if (stamp !== undefined) return stamp;
    let v = null;
    try {
      const r = await env.ASSETS.fetch(new Request(origin + "/worker-build.json"));
      if (r.ok) { const j = await r.json(); if (j && typeof j === "object" && !Array.isArray(j)) v = j; }
    } catch { v = null; }
    if (v) stamp = v;   // a failed read is tried again next time
    return v;
  }

  async function loadKeys(team) {
    try {
      const r = await fetchFn(`https://${team}/cdn-cgi/access/certs`);
      if (!r.ok) return false;
      const body = await r.json();
      if (!body || !Array.isArray(body.keys)) return false;
      keys = body.keys.filter((k) => k && k.kty === "RSA" && typeof k.kid === "string" && typeof k.n === "string" && typeof k.e === "string");
      keysAt = now(); keysTeam = team;
      return true;
    } catch { return false; }
  }

  /** "ok", or why not: "keys" when Cloudflare's keys can't be fetched, otherwise "refused". */
  async function check(token, team, want) {
    if (!token || token.length > 16384) return "refused";
    const part = token.split(".");
    if (part.length !== 3 || !part[2]) return "refused";
    const head = jsonPart(part[0]), claims = jsonPart(part[1]), sig = b64url(part[2]);
    if (!head || !claims || !sig || !sig.length) return "refused";
    if (head.alg !== "RS256" || typeof head.kid !== "string" || !head.kid) return "refused";
    if (claims.iss !== `https://${team}`) return "refused";
    const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!aud.some((a) => typeof a === "string" && want.includes(a))) return "refused";
    const t = now() / 1000;
    if (typeof claims.exp !== "number" || !(claims.exp > t)) return "refused";
    if (claims.nbf !== undefined && (typeof claims.nbf !== "number" || claims.nbf > t + SKEW_S)) return "refused";
    if (keysTeam !== team) { keys = null; keysAt = 0; }
    if (!keys || now() - keysAt > KEYS_FOR_MS) { if (!(await loadKeys(team))) return "keys"; }
    let jwk = keys.find((k) => k.kid === head.kid);
    if (!jwk && now() - keysAt > REFETCH_AFTER_MS) {   // a key id not seen yet: Cloudflare may have rotated
      if (!(await loadKeys(team))) return "keys";
      jwk = keys.find((k) => k.kid === head.kid);
    }
    if (!jwk) return "refused";
    try {
      const key = await crypto.subtle.importKey("jwk", { kty: "RSA", n: jwk.n, e: jwk.e, ext: true }, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
      return (await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, sig, new TextEncoder().encode(part[0] + "." + part[1]))) ? "ok" : "refused";
    } catch { return "refused"; }
  }

  async function session(token, env) {
    const { supabaseUrl: url, supabaseAnonKey: key } = pageSettings(env);
    if (!url || !key) return json(503, { error: "not_configured", message: "Cloudflare let you in, but the site isn't set up yet: the Worker doesn't know which Supabase project to use. Ask Corp Dev (README, Cloudflare sign-on)." });
    let r;
    try {
      // Only the token goes on: no cookies, no other headers and nothing else from the browser.
      r = await fetchFn(`${url}/functions/v1/signin`, { method: "POST", headers: { "Content-Type": "application/json", apikey: key, "Cf-Access-Jwt-Assertion": token }, body: JSON.stringify({ action: "session" }) });
    } catch { return json(502, { error: "unreachable", message: TEXT.unreachable }); }
    let body = null;
    try { body = await r.json(); } catch { /* not JSON */ }
    if (r.status === 404 && !(body && body.message)) return json(503, { error: "not_configured", message: "Cloudflare let you in, but the site isn't set up yet: the sign-in function isn't deployed on Supabase. Ask Corp Dev (README, Cloudflare sign-on)." });
    if (!body || typeof body !== "object") return json(502, { error: "unreachable", message: TEXT.unreachable });
    // Only the fields the page needs go back, whatever the function said.
    if (r.ok && typeof body.accessToken === "string" && body.accessToken && body.profile && typeof body.profile === "object") {
      const p = body.profile;
      return json(200, { accessToken: body.accessToken, expiresAt: Number(body.expiresAt) || 0, expiresIn: Number(body.expiresIn) || 0,
        profile: { id: String(p.id ?? ""), email: String(p.email ?? ""), username: String(p.username ?? ""), displayName: String(p.displayName ?? ""), role: String(p.role ?? "") } });
    }
    const status = r.ok ? 502 : r.status;
    return json(status, { error: String(body.error ?? "server"), message: String(body.message ?? TEXT.unreachable) });
  }

  return {
    async fetch(req, env) {
      env = env || {};
      const team = teamHost(env.TEAM_DOMAIN), want = auds(env.POLICY_AUD);
      const url = new URL(req.url);
      // Routes are matched on the decoded path, so an encoded name (/%63onfig.js) can't reach a file the Worker answers
      // itself; a path that doesn't decode is refused.
      let path;
      try { path = decodeURIComponent(url.pathname); } catch { return json(400, { error: "bad_path", message: "Not found." }); }
      if (/[\u0000-\u001f\u007f\\]/.test(path)) return json(400, { error: "bad_path", message: "Not found." });
      const isApi = path.startsWith("/auth/");
      if (!team || !want.length) { const why = `${TEXT.notSetUp} ${settingsProblem(env)}`.trim(); return isApi ? json(403, { error: "not_configured", message: why }) : page(403, "Not set up yet", why); }
      const token = req.headers.get("Cf-Access-Jwt-Assertion");
      const verdict = await check(token, team, want);
      if (verdict === "keys") return isApi ? json(503, { error: "unavailable", message: TEXT.keys }) : page(503, "Sign-in check unavailable", TEXT.keys);
      if (verdict !== "ok") return isApi ? json(403, { error: "signin", message: TEXT.signIn }) : page(403, "Sign in through Cloudflare", TEXT.signIn);

      if (/config\.js$/i.test(path) && !/^\/config\.js$/i.test(path)) return json(404, { error: "not_found", message: "Not found." });
      if (/^\/config\.js$/i.test(path)) {
        if (req.method !== "GET" && req.method !== "HEAD") return json(405, { error: "method", message: "Use GET." });
        const st = env.ASSETS ? await readStamp(env, url.origin) : null;
        return new Response(req.method === "HEAD" ? null : configScript(env, st), { headers: { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": NO_STORE, ...SECURITY } });
      }
      if (path === "/auth/session") {
        if (req.method !== "POST") return json(405, { error: "method", message: "Use POST." });
        // Only the site's own page may ask: browsers send Origin with every POST, and a page on another site can't
        // set it. Without it, or with any other origin, nothing goes to the function.
        if (req.headers.get("Origin") !== url.origin) return json(403, { error: "origin", message: "Sessions are only given to the deal desk's own page." });
        return session(token, env);
      }
      if (path === "/auth/back") return req.method === "GET" ? backPage() : json(405, { error: "method", message: "Use GET." });
      if (path === "/auth/signout") return new Response(null, { status: 302, headers: { Location: "/cdn-cgi/access/logout", "Cache-Control": NO_STORE, ...SECURITY } });
      if (isApi) return json(404, { error: "not_found", message: "Not found." });

      if (req.method !== "GET" && req.method !== "HEAD") return json(405, { error: "method", message: "Use GET." });
      if (!env.ASSETS) return page(503, "Not set up yet", "The site's files aren't attached to this Worker. If you run the site, deploy it with wrangler (README, Cloudflare sign-on).");
      const res = await env.ASSETS.fetch(req);
      const out = new Response(res.body, res);
      // Behind a sign-in: no shared cache may keep a copy, and the browser checks for a newer one each time.
      out.headers.set("Cache-Control", "private, no-cache");
      for (const [k, v] of Object.entries(SECURITY)) out.headers.set(k, v);
      out.headers.set("Content-Security-Policy", contentSecurityPolicy(env));
      return out;
    },
  };
}

export default createWorker({ fetch: (...a) => fetch(...a) });
