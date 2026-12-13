// The deal desk's Cloudflare Worker (worker/index.js), run under Node with a stand-in for the static files and for
// every outside call. It must fail closed in every way, serve the site only to a valid Cloudflare Access sign-in for
// THIS application, write config.js safely with every key the GitHub Pages workflow writes, pass only the Access
// token on to the signin function, and send the security headers. Every name, address and key is made up; the keys
// are generated here.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createWorker, configScript, contentSecurityPolicy, isSecretKey, pageSettings, settingsProblem, teamHost, TEXT } from "../../worker/index.js";

const here = dirname(fileURLToPath(import.meta.url));
let pass = 0, fail = 0;
const ok = (name, cond, detail) => { if (cond) pass++; else { fail++; console.log("FAIL " + name, JSON.stringify(detail)); } };

// ---- a made-up Access team: keys made here, tokens signed as Access signs them
const TEAM = "team.example.test", AUD = "aud-dealdesk-made-up", LOOKUP_AUD = "aud-lookup-made-up", NOW = Date.parse("2026-12-11T12:00:00Z");
const b64u = (b) => Buffer.from(typeof b === "string" ? b : new Uint8Array(b)).toString("base64url");
const newPair = () => crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
const keys = [{ kid: "kid-1", pair: await newPair() }], published = new Set(["kid-1"]);
const clock = { now: NOW };
async function token({ kid = "kid-1", claims = {}, header = {}, drop = [], pair } = {}) {
  const s = Math.floor(clock.now / 1000);
  const c = { aud: [AUD], email: "jane@example.test", exp: s + 3600, iat: s, nbf: s, iss: `https://${TEAM}`, type: "app", sub: "made-up-sub", ...claims };
  for (const d of drop) delete c[d];
  const h = { alg: "RS256", kid, typ: "JWT", ...header };
  for (const d of Object.keys(header)) if (header[d] === undefined) delete h[d];
  const head = b64u(JSON.stringify(h)) + "." + b64u(JSON.stringify(c));
  const k = pair ?? keys.find((x) => x.kid === kid).pair;
  return head + "." + b64u(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", k.privateKey, new TextEncoder().encode(head)));
}

// ---- stand-ins: every outside call, and the static files
const calls = [];
let certsDown = false, fnAnswer = null;
const SB = "https://made-up-ref.supabase.co";
async function fakeFetch(input, init = {}) {
  const r = input instanceof Request ? input : new Request(String(input), init);
  const body = r.method === "POST" ? await r.text() : null;
  calls.push({ url: r.url, method: r.method, headers: Object.fromEntries(r.headers), body });
  if (r.url === `https://${TEAM}/cdn-cgi/access/certs`) {
    if (certsDown) return new Response("down", { status: 502 });
    const out = [];
    for (const k of keys.filter((x) => published.has(x.kid))) { const j = await crypto.subtle.exportKey("jwk", k.pair.publicKey); out.push({ kid: k.kid, kty: "RSA", alg: "RS256", use: "sig", e: j.e, n: j.n }); }
    return Response.json({ keys: out });
  }
  if (r.url === `${SB}/functions/v1/signin`) {
    if (fnAnswer instanceof Error) throw fnAnswer;
    const a = fnAnswer ?? { status: 200, body: { accessToken: "access-made-up", expiresAt: 1, expiresIn: 3600, refresh_token: "refresh-SECRET", refreshToken: "refresh-SECRET", extra: "x", profile: { id: "u1", email: "jane@example.test", username: "corpdev1", displayName: "Corp Dev 1", role: "corpdev", secret: "x" } } };
    return new Response(typeof a.body === "string" ? a.body : JSON.stringify(a.body), { status: a.status, headers: { "content-type": "application/json" } });
  }
  throw new Error("unexpected fetch " + r.url);
}
const assetCalls = [];
// The deploy's version stamp (scripts/worker-stamp.mjs writes it before `wrangler deploy`), read apart from the files.
const STAMP_SHA = "0123456789abcdef0123456789abcdef01234567";
let stampBody = JSON.stringify({ commit: STAMP_SHA, branch: "main", localChanges: false, stampedAt: "2026-12-13T09:30:00.000Z" }), stampReads = 0;
const ASSETS = { async fetch(req) { if (new URL(req.url).pathname === "/worker-build.json") { stampReads++; return stampBody === null ? new Response("Not found", { status: 404 }) : new Response(stampBody, { headers: { "content-type": "application/json" } }); }
  assetCalls.push(new URL(req.url).pathname); return new Response("<!doctype html><title>Deal desk</title>", { headers: { "content-type": "text/html", "cache-control": "public, max-age=0, must-revalidate", etag: '"abc"' } }); } };
const PAGE_VARS = { USERNAME_DOMAIN: "logins.example.test", COPILOT_CLIENT_ID: "00000000-0000-4000-8000-00000000000a", COPILOT_TENANT_ID: "00000000-0000-4000-8000-00000000000b", TEAMS_CHAT_ID: "19:made-up@thread.v2", TEAMS_CHAT_NAME: "Made-up chat", MS_CLIENT_ID: "00000000-0000-4000-8000-00000000000c", MS_TENANT_ID: "00000000-0000-4000-8000-00000000000d" };
const ENV = { TEAM_DOMAIN: TEAM, POLICY_AUD: AUD, SUPABASE_URL: SB, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_made_up", ...PAGE_VARS, ASSETS };
let worker = createWorker({ fetch: fakeFetch, now: () => clock.now });
// The page's own POST to /auth/session carries its origin, as browsers send it; noOrigin leaves it off.
const go = async (path, { method = "GET", tok, headers = {}, env = ENV, body, noOrigin = false } = {}) => {
  const h = { ...headers }; if (tok !== undefined) h["Cf-Access-Jwt-Assertion"] = tok;
  if (path === "/auth/session" && !noOrigin && !("Origin" in h)) h.Origin = "https://deal-desk.example.test";
  const res = await worker.fetch(new Request("https://deal-desk.example.test" + path, { method, headers: h, body }), env);
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { res, status: res.status, text, json, h: (k) => res.headers.get(k) };
};

// ---- the configuration file
const toml = readFileSync(join(here, "../../wrangler.toml"), "utf8");
ok("wrangler.toml: Worker deal-desk, run before every request, serving web/ through the ASSETS binding", /^name = "deal-desk"$/m.test(toml) && /\[assets\][^[]*directory = "\.\/web"/.test(toml) && /binding = "ASSETS"/.test(toml) && /run_worker_first = true/.test(toml) && /main = "worker\/index\.js"/.test(toml));
ok("wrangler.toml: preview addresses off, dashboard variables kept on deploy, and no settings written in it", /preview_urls = false/.test(toml) && /keep_vars = true/.test(toml) && !/\[vars\]/.test(toml) && !/supabase\.co|cloudflareaccess\.com\b|@/.test(toml.replace(/<[a-z ]+>\.cloudflareaccess\.com/g, "")));

// ---- fails closed
const good = await token();
for (const [label, env] of [["no settings", { ASSETS }], ["no audience", { ...ENV, POLICY_AUD: "" }], ["no team domain", { ...ENV, TEAM_DOMAIN: "" }], ["a team domain that isn't a host name", { ...ENV, TEAM_DOMAIN: "team example" }], ["an audience of only commas", { ...ENV, POLICY_AUD: " , " }]]) {
  const r = await go("/", { tok: good, env });
  ok(`${label}: 403, "Not set up yet", nothing served and nothing fetched`, r.status === 403 && /Not set up yet/.test(r.text) && r.text.includes("TEAM_DOMAIN and POLICY_AUD") && assetCalls.length === 0 && calls.length === 0 && r.h("content-type").startsWith("text/html") && r.h("cache-control") === "no-store", { status: r.status, text: r.text });
  const c = await go("/config.js", { tok: good, env });
  ok(`${label}: /config.js isn't written either`, c.status === 403 && !c.text.includes("DEALDESK_CONFIG"));
}
ok("team domain: a pasted sign-in address, quotes or the team name alone all come to the bare host", teamHost("https://team.cloudflareaccess.com/cdn-cgi/access/login/x?y=1") === "team.cloudflareaccess.com" && teamHost('"team.cloudflareaccess.com"') === "team.cloudflareaccess.com" && teamHost("my-team") === "my-team.cloudflareaccess.com" && teamHost("team example") === null && teamHost("http://team.example") === null && teamHost("team.example:8443") === null);
ok("which setting is at fault: missing, malformed, or the audience; never the value", settingsProblem({}) === "TEAM_DOMAIN is missing. POLICY_AUD is missing." && settingsProblem({ TEAM_DOMAIN: "team example", POLICY_AUD: "a" }) === "TEAM_DOMAIN is set, but it isn't a team domain. It should look like your-team.cloudflareaccess.com." && settingsProblem({ TEAM_DOMAIN: "team.example.test", POLICY_AUD: " , " }) === "POLICY_AUD is missing." && settingsProblem({ TEAM_DOMAIN: "team.example.test", POLICY_AUD: "a" }) === "");
{
  const r = await go("/", { tok: good, env: { ...ENV, TEAM_DOMAIN: "team example secret-looking" } });
  ok("a malformed team domain: the page says which setting and how it should look, without its value", r.status === 403 && r.text.includes("TEAM_DOMAIN is set, but it isn&#39;t a team domain. It should look like your-team.cloudflareaccess.com.") && !r.text.includes("secret-looking"), r.text);
  const r2 = await go("/", { tok: good, env: { ...ENV, POLICY_AUD: "" } });
  ok("a missing audience: the page names POLICY_AUD and not the team domain's value", r2.text.includes("POLICY_AUD is missing.") && !r2.text.includes(TEAM));
  const j = await go("/auth/session", { tok: good, env: { ...ENV, POLICY_AUD: "" }, method: "POST" });
  ok("a missing audience on /auth/session: JSON, 403, names POLICY_AUD, and signin isn't called", j.status === 403 && /POLICY_AUD is missing\./.test(j.text) && j.json?.error === "not_configured" && !calls.some((c) => c.url.includes("/functions/")), j.text);
}
const before = calls.length;
const refused = [
  ["no token (Access switched off)", undefined], ["an empty token", ""], ["garbage", "not-a-token"], ["two parts", "a.b"], ["four parts", good + ".x"],
  ["a token over 16 KB", "a".repeat(17000)], ["an expired token", await token({ claims: { exp: Math.floor(NOW / 1000) - 1 } })], ["a token expiring this second", await token({ claims: { exp: Math.floor(NOW / 1000) } })],
  ["a token not valid yet", await token({ claims: { nbf: Math.floor(NOW / 1000) + 600 } })], ["a token for the lookup site (another application in the same team)", await token({ claims: { aud: [LOOKUP_AUD] } })],
  ["a token with no audience", await token({ drop: ["aud"] })], ["a token from another team", await token({ claims: { iss: "https://other.example.test" } })], ["a token whose issuer lacks https://", await token({ claims: { iss: TEAM } })],
  ["a token with no exp", await token({ drop: ["exp"] })], ["exp as text", await token({ claims: { exp: String(Math.floor(NOW / 1000) + 600) } })],
  ["alg none", await token({ header: { alg: "none" } })], ["HS256", await token({ header: { alg: "HS256" } })], ["RS512", await token({ header: { alg: "RS512" } })], ["a token with no key id", await token({ header: { kid: undefined } })],
  ["a tampered payload", (() => { const [h, , s] = good.split("."); return `${h}.${b64u(JSON.stringify({ aud: [AUD], email: "ceo@example.test", exp: 9999999999, iss: `https://${TEAM}` }))}.${s}`; })()],
  ["a signature from another key", await token({ pair: await newPair() })], ["an unknown key id", await token({ header: { kid: "kid-unknown" } })],
];
for (const [label, tok] of refused) {
  const r = await go("/index.html", { tok });
  ok(`${label}: 403 with the plain sign-in page, and nothing served`, r.status === 403 && r.text.includes("You need to sign in through Cloudflare") && assetCalls.length === 0 && !r.h("content-security-policy")?.includes("jsdelivr"), { status: r.status, text: r.text.slice(0, 200) });
}
ok("checks that fail on the token's own fields never fetch anything but Cloudflare's keys", calls.slice(before).every((c) => c.url.endsWith("/cdn-cgi/access/certs")) && calls.slice(before).length <= 2, calls.slice(before).map((c) => c.url));
for (const p of ["/config.js", "/auth/signout", "/auth.html", "/index.html"]) {
  const r = await go(p, {});
  ok(`${p} without a sign-in is refused too`, r.status === 403 && !r.text.includes("DEALDESK_CONFIG") && !r.h("location") && assetCalls.length === 0);
}
const apiRefused = await go("/auth/session", { method: "POST" });
ok("/auth/session without a sign-in: 403 in JSON, and signin is never called", apiRefused.status === 403 && apiRefused.json?.error === "signin" && !calls.some((c) => c.url.includes("/functions/")));
const lookupTok = await token({ claims: { aud: [LOOKUP_AUD] } });
const apiLookup = await go("/auth/session", { method: "POST", tok: lookupTok });
ok("/auth/session with the lookup site's token: 403, and signin is never called", apiLookup.status === 403 && !calls.some((c) => c.url.includes("/functions/")));

// ---- the keys: fetched once, fetched again for a new key, unreachable means closed
worker = createWorker({ fetch: fakeFetch, now: () => clock.now }); calls.length = 0;
await go("/", { tok: good }); await go("/", { tok: good }); await go("/", { tok: good });
ok("Cloudflare's keys are fetched once and reused", calls.filter((c) => c.url.endsWith("/certs")).length === 1);
keys.push({ kid: "kid-2", pair: await newPair() });
const t2 = await token({ kid: "kid-2" });
ok("a token signed by a key not yet published is refused", (await go("/", { tok: t2 })).status === 403);
const certsBefore = calls.filter((c) => c.url.endsWith("/certs")).length;
await go("/", { tok: t2 });
ok("an unknown key doesn't make the Worker ask Cloudflare again within 10 seconds", calls.filter((c) => c.url.endsWith("/certs")).length === certsBefore);
published.add("kid-2"); clock.now += 11_000;
assetCalls.length = 0;
const rotated = await go("/", { tok: await token({ kid: "kid-2" }) });
ok("after Cloudflare rotates its keys, the unknown key makes the Worker fetch them again, and the new key works", rotated.status === 200 && assetCalls.length === 1 && calls.filter((c) => c.url.endsWith("/certs")).length === certsBefore + 1, { status: rotated.status, certs: calls.filter((c) => c.url.endsWith("/certs")).length });
clock.now += 3601_000;
await go("/", { tok: await token() });
ok("the keys are fetched again after an hour", calls.filter((c) => c.url.endsWith("/certs")).length === certsBefore + 2);
clock.now = NOW;
worker = createWorker({ fetch: fakeFetch, now: () => clock.now }); certsDown = true; assetCalls.length = 0;
const down = await go("/", { tok: good });
ok("when Cloudflare's keys can't be fetched: 503, a plain page, nothing served", down.status === 503 && down.text.includes("couldn&#39;t be reached") && assetCalls.length === 0, { status: down.status, assets: assetCalls });
const downApi = await go("/auth/session", { method: "POST", tok: good });
ok("... and /auth/session answers 503 in JSON without calling signin", downApi.status === 503 && downApi.json?.error === "unavailable" && !calls.some((c) => c.url.includes("/functions/")));
certsDown = false;
const throwing = createWorker({ fetch: async () => { throw new TypeError("network down"); }, now: () => clock.now });
ok("a network failure fetching the keys serves nothing", (await throwing.fetch(new Request("https://deal-desk.example.test/", { headers: { "Cf-Access-Jwt-Assertion": good } }), ENV)).status === 503);
worker = createWorker({ fetch: fakeFetch, now: () => clock.now });

// ---- signed in: the site, with its headers
assetCalls.length = 0;
const home = await go("/", { tok: good });
ok("signed in: the page is served from the static files", home.status === 200 && home.text.includes("<title>Deal desk</title>") && JSON.stringify(assetCalls) === '["/"]');
ok("signed in: no shared cache may keep it, and the browser checks for a newer copy", home.h("cache-control") === "private, no-cache" && home.h("etag") === '"abc"');
ok("signed in: it can't be framed or sniffed, and sends no referrer elsewhere", home.h("x-frame-options") === "DENY" && home.h("x-content-type-options") === "nosniff" && home.h("referrer-policy") === "same-origin");
const csp = home.h("content-security-policy") || "";
const dir = (name) => (csp.split(/;\s*/).find((d) => d.startsWith(name + " ")) || "").split(/\s+/).slice(1);
ok("CSP: scripts from the page itself and jsDelivr only (supabase-js, PptxGenJS)", JSON.stringify(dir("script-src")) === JSON.stringify(["'self'", "'unsafe-inline'", "https://cdn.jsdelivr.net"]), csp);
ok("CSP: connections to this address, this Supabase project (https and its realtime socket), Microsoft sign-in and Graph only", JSON.stringify(dir("connect-src")) === JSON.stringify(["'self'", SB, SB.replace("https:", "wss:"), "https://login.microsoftonline.com", "https://graph.microsoft.com"]), dir("connect-src"));
ok("CSP: company logos from Google's favicon service; no framing, no plugins, no other base or form target", JSON.stringify(dir("img-src")) === JSON.stringify(["'self'", "data:", "blob:", "https://www.google.com", "https://*.gstatic.com"]) && JSON.stringify(dir("frame-ancestors")) === `["'none'"]` && JSON.stringify(dir("object-src")) === `["'none'"]` && JSON.stringify(dir("base-uri")) === `["'self'"]` && JSON.stringify(dir("form-action")) === `["'self'"]` && JSON.stringify(dir("default-src")) === `["'self'"]`);
ok("CSP: without a Supabase address, no Supabase host is allowed", !contentSecurityPolicy({}).includes("supabase") && !contentSecurityPolicy({ SUPABASE_URL: "http://made-up-ref.supabase.co" }).includes("supabase"));
assetCalls.length = 0;
const authPage = await go("/auth.html?code=made-up&state=x", { tok: good });
ok("the Microsoft sign-in return page (auth.html) is served at the new address, with the same headers", authPage.status === 200 && JSON.stringify(assetCalls) === '["/auth.html"]' && authPage.h("content-security-policy") === csp && authPage.h("x-frame-options") === "DENY");
ok("signed in: a POST to a page is refused", (await go("/", { tok: good, method: "POST", body: "x" })).status === 405);
ok("an address under /auth/ that isn't a route is 404, not a file", (await go("/auth/other", { tok: good })).status === 404 && assetCalls.length === 1);
const noAssets = await go("/", { tok: good, env: { ...ENV, ASSETS: undefined } });
ok("without the static files attached: a plain page, not a crash", noAssets.status === 503 && noAssets.text.includes("files aren&#39;t attached"));

// ---- /config.js: every key the Pages workflow writes, plus the flag
const run = (src) => { const w = {}; new Function("window", src)(w); return w.DEALDESK_CONFIG; };
const { PAGE_KEYS, pagesConfig } = await import("../../scripts/pages-config.mjs");
const pagesKeys = Object.keys(pagesConfig({ SUPABASE_URL: SB, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x" }).config).filter((k) => k !== "build");
ok("(the Pages workflow's keys are read from scripts/pages-config.mjs, which it runs)", pagesKeys.length === 9 && pagesKeys[0] === "supabaseUrl" && JSON.stringify(pagesKeys) === JSON.stringify(PAGE_KEYS), pagesKeys);
assetCalls.length = 0;
const cfg = await go("/config.js", { tok: good });
const want = { supabaseUrl: SB, supabaseAnonKey: "sb_publishable_made_up", usernameDomain: "logins.example.test", copilotClientId: PAGE_VARS.COPILOT_CLIENT_ID, copilotTenantId: PAGE_VARS.COPILOT_TENANT_ID, teamsChatId: "19:made-up@thread.v2", teamsChatName: "Made-up chat", msClientId: PAGE_VARS.MS_CLIENT_ID, msTenantId: PAGE_VARS.MS_TENANT_ID, signOn: "cloudflare", msRedirectAdded: false, build: { host: "cloudflare", commit: STAMP_SHA, date: "2026-12-13T09:30:00.000Z" } };
ok("/config.js: exactly every key the Pages workflow writes, from the Worker's settings, plus the Cloudflare sign-on flag and this deploy's version", cfg.status === 200 && JSON.stringify(run(cfg.text)) === JSON.stringify(want) && assetCalls.length === 0, cfg.text);
ok("/config.js: its keys are the Pages workflow's, in the same order, then signOn, msRedirectAdded and build (as on Pages)", JSON.stringify(Object.keys(run(cfg.text))) === JSON.stringify([...pagesKeys, "signOn", "msRedirectAdded", "build"]), Object.keys(run(cfg.text)));
ok("/config.js: a script, never cached, never the uploaded file", cfg.h("content-type") === "application/javascript; charset=utf-8" && cfg.h("cache-control") === "no-store");
ok("/config.js: MS_REDIRECT_ADDED=yes tells the page the Microsoft app knows this address", run(configScript({ ...ENV, MS_REDIRECT_ADDED: "yes" })).msRedirectAdded === true && run(configScript({ ...ENV, MS_REDIRECT_ADDED: "no" })).msRedirectAdded === false);
ok("/config.js: missing optional settings are blank, the username domain defaults as on Pages", JSON.stringify(run(configScript({ SUPABASE_URL: SB, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x" }))) === JSON.stringify({ supabaseUrl: SB, supabaseAnonKey: "sb_publishable_x", usernameDomain: "deal-desk.local", copilotClientId: "", copilotTenantId: "", teamsChatId: "", teamsChatName: "", msClientId: "", msTenantId: "", signOn: "cloudflare", msRedirectAdded: false, build: { host: "cloudflare", commit: "", date: "" } }));
ok("/config.js: the legacy SUPABASE_ANON_KEY name works too, as on Pages", run(configScript({ SUPABASE_URL: SB, SUPABASE_ANON_KEY: "sb_publishable_old" })).supabaseAnonKey === "sb_publishable_old");
const hostile = configScript({ SUPABASE_URL: SB, SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x"};alert(1);//', TEAMS_CHAT_NAME: '</script><script>alert(1)</script>\u2028x"\\' });
ok("/config.js: hostile values can't break out of the string or the script", !hostile.includes("</script") && !hostile.includes("<") && !/\u2028/.test(hostile) && run(hostile).teamsChatName === '</script><script>alert(1)</script>\u2028x"\\' && run(hostile).supabaseAnonKey === 'sb_publishable_x"};alert(1);//' && hostile.split("\n").filter(Boolean).length === 1, hostile);
ok("/config.js: the address is trimmed to the project's own (as the Pages workflow does)", run(configScript({ SUPABASE_URL: ` ${SB}/rest/v1/ ` })).supabaseUrl === SB && run(configScript({ SUPABASE_URL: `${SB}/auth/v1` })).supabaseUrl === SB);
ok("/config.js: an address that isn't plain https is left blank", ["http://a.supabase.co", "javascript:alert(1)", "https://a.supabase.co/x", "https://a.supabase.co/?x=1", "https://u:p@a.supabase.co", "not a url"].every((u) => run(configScript({ SUPABASE_URL: u })).supabaseUrl === ""));
const legacyService = "eyJhbGciOiJIUzI1NiJ9." + b64u(JSON.stringify({ role: "service_role", iss: "supabase" })) + ".c2ln", legacyAnon = "eyJhbGciOiJIUzI1NiJ9." + b64u(JSON.stringify({ role: "anon", iss: "supabase" })) + ".c2ln";
ok("a secret key is recognised: sb_secret_ and a legacy service_role key, not the publishable or legacy anon key", isSecretKey("sb_secret_made_up") && isSecretKey(" SB_SECRET_x") && isSecretKey(legacyService) && !isSecretKey("sb_publishable_made_up") && !isSecretKey(legacyAnon));
for (const k of ["sb_secret_made_up", legacyService]) {
  const s = run(configScript({ SUPABASE_URL: SB, SUPABASE_PUBLISHABLE_KEY: k }));
  ok(`/config.js: a secret key set by mistake (${k.slice(0, 10)}...) is never served, and the page is told why`, s.supabaseAnonKey === "" && s.configProblem === "secret_key" && !configScript({ SUPABASE_URL: SB, SUPABASE_PUBLISHABLE_KEY: k }).includes(k));
}
ok("pageSettings never holds Access settings", !JSON.stringify(pageSettings(ENV)).includes(AUD) && !JSON.stringify(pageSettings(ENV)).includes(TEAM));

// ---- the version line's part: which commit this copy runs and when it was deployed
{
  const B = (st) => run(configScript(ENV, st)).build;
  ok("version: the stamp's commit and time, and that this is the Cloudflare copy", JSON.stringify(B({ commit: STAMP_SHA, branch: "main", localChanges: false, stampedAt: "2026-12-13T09:30:00Z" })) === JSON.stringify({ host: "cloudflare", commit: STAMP_SHA, date: "2026-12-13T09:30:00.000Z" }));
  ok("version: deployed with uncommitted changes, or from another branch: said so", JSON.stringify(B({ commit: STAMP_SHA, branch: "try-out", localChanges: true, stampedAt: "2026-12-13T09:30:00Z" })) === JSON.stringify({ host: "cloudflare", commit: STAMP_SHA, date: "2026-12-13T09:30:00.000Z", localChanges: true, branch: "try-out" }));
  ok("version: no stamp at all (deployed by an older checkout, or the file is gone): commit and date blank, nothing guessed", JSON.stringify(B(null)) === JSON.stringify({ host: "cloudflare", commit: "", date: "" }) && JSON.stringify(B(undefined)) === JSON.stringify(B(null)));
  ok("version: a stamp from a deploy where git couldn't say: blank commit, but the date it was deployed", JSON.stringify(B({ commit: "", branch: "", localChanges: false, stampedAt: "2026-12-13T09:30:00Z" })) === JSON.stringify({ host: "cloudflare", commit: "", date: "2026-12-13T09:30:00.000Z" }));
  for (const bad of ["abc1234", STAMP_SHA.toUpperCase(), STAMP_SHA + "0", "<script>", 42]) ok(`version: a commit that isn't a full id (${String(bad).slice(0, 12)}) is left blank`, B({ commit: bad, stampedAt: "2026-12-13T09:30:00Z", localChanges: true, branch: "x" }).commit === "" && !("branch" in B({ commit: bad, branch: "x" })) && !("localChanges" in B({ commit: bad, localChanges: true })));
  ok("version: a time that isn't a time is left blank", B({ commit: STAMP_SHA, stampedAt: "soon" }).date === "" && B({ commit: STAMP_SHA, stampedAt: 1765618200000 }).date === "");
  ok("version: only localChanges === true counts, and a long branch is cut short", !("localChanges" in B({ commit: STAMP_SHA, localChanges: "yes" })) && B({ commit: STAMP_SHA, branch: "b".repeat(300) }).branch.length === 100);
  const hostile = configScript(ENV, { commit: STAMP_SHA, branch: "</script><script>alert(1)</script>", stampedAt: "2026-12-13T09:30:00Z" });
  ok("version: a hostile branch name can't break out of config.js", !hostile.includes("<") && run(hostile).build.branch === "</script><script>alert(1)</script>");
  // through the Worker: the stamp is read from the uploaded files once, and a missing one says unknown
  stampBody = null; stampReads = 0;
  let w2 = createWorker({ fetch: fakeFetch, now: () => clock.now });
  const tok2 = await token();
  const goW = async (wk) => { const r = await wk.fetch(new Request("https://deal-desk.example.test/config.js", { headers: { "Cf-Access-Jwt-Assertion": tok2 } }), ENV); return run(await r.text()); };
  ok("version through the Worker: no stamp uploaded, the page is told nothing about its version", JSON.stringify((await goW(w2)).build) === JSON.stringify({ host: "cloudflare", commit: "", date: "" }) && stampReads === 1);
  stampBody = "not json"; ok("version through the Worker: an unreadable stamp, the same", (await goW(w2)).build.commit === "" && stampReads === 2);
  stampBody = JSON.stringify({ commit: STAMP_SHA, stampedAt: "2026-12-13T09:30:00Z" });
  ok("version through the Worker: once the stamp reads, its commit", (await goW(w2)).build.commit === STAMP_SHA && stampReads === 3);
  ok("version through the Worker: read once, then kept (the files can't change without a new deploy)", (await goW(w2)).build.commit === STAMP_SHA && stampReads === 3);
  const head = await w2.fetch(new Request("https://deal-desk.example.test/config.js", { method: "HEAD", headers: { "Cf-Access-Jwt-Assertion": tok2 } }), ENV);
  ok("version through the Worker: HEAD still answers with no body", head.status === 200 && (await head.text()) === "");
  ok("version through the Worker: without the files attached, config.js still answers, version unknown", (await (async () => { const r = await w2.fetch(new Request("https://deal-desk.example.test/config.js", { headers: { "Cf-Access-Jwt-Assertion": tok2 } }), { ...ENV, ASSETS: undefined }); return r.status === 200 && run(await r.text()).build.commit === ""; })()));
  stampBody = JSON.stringify({ commit: STAMP_SHA, branch: "main", localChanges: false, stampedAt: "2026-12-13T09:30:00.000Z" });
}

// ---- /auth/session
calls.length = 0;
const s = await go("/auth/session", { method: "POST", tok: good, headers: { Cookie: "CF_Authorization=made-up-cookie; other=1", Authorization: "Bearer someone-else", "X-Forwarded-For": "203.0.113.9", "User-Agent": "made-up" }, body: JSON.stringify({ action: "session", email: "ceo@example.test", role: "corpdev" }) });
const sent = calls.find((c) => c.url.includes("/functions/"));
ok("/auth/session: calls the signin function on the project's own address", sent?.url === `${SB}/functions/v1/signin` && sent.method === "POST" && calls.filter((c) => c.url.includes("/functions/")).length === 1);
ok("/auth/session: passes on only the Access token, the publishable key and the content type", JSON.stringify(Object.keys(sent.headers).sort()) === '["apikey","cf-access-jwt-assertion","content-type"]' && sent.headers["cf-access-jwt-assertion"] === good && sent.headers.apikey === "sb_publishable_made_up", sent.headers);
ok("/auth/session: nothing the browser sent in the body goes on", sent.body === '{"action":"session"}');
ok("/auth/session: answers only the token, its expiry and the profile (no refresh token, nothing extra)", s.status === 200 && JSON.stringify(s.json) === JSON.stringify({ accessToken: "access-made-up", expiresAt: 1, expiresIn: 3600, profile: { id: "u1", email: "jane@example.test", username: "corpdev1", displayName: "Corp Dev 1", role: "corpdev" } }) && !s.text.includes("refresh") && !s.text.includes("secret"), s.json);
ok("/auth/session: never cached", s.h("cache-control") === "no-store");
ok("/auth/session: only POST", (await go("/auth/session", { tok: good })).status === 405);
for (const [label, answer, status, error] of [
  ["sign-in not set up on Supabase", { status: 503, body: { error: "not_configured", message: "Cloudflare let you in, but sign-in isn't set up on Supabase yet." } }, 503, "not_configured"],
  ["the function refuses the token", { status: 401, body: { error: "signin", message: "Your Cloudflare sign-in couldn't be confirmed." } }, 401, "signin"],
  ["someone on neither role list", { status: 403, body: { error: "no_login", message: "You're signed in to Cloudflare, but you don't have a deal desk login. Ask Corp Dev." } }, 403, "no_login"],
  ["a link to a login that doesn't exist", { status: 403, body: { error: "link_missing", message: 'Your address is linked to the deal desk login "corpdev9", but there is no login with that username.' } }, 403, "link_missing"],
  ["too many sign-ins", { status: 429, body: { error: "busy", message: "Too many sign-ins from your address in the last few minutes." } }, 429, "busy"],
  ["a Supabase failure", { status: 500, body: { error: "server", message: "Your session couldn't be started." } }, 500, "server"],
]) {
  fnAnswer = answer;
  const r = await go("/auth/session", { method: "POST", tok: good });
  ok(`/auth/session: ${label} is passed on with its plain message`, r.status === status && r.json?.error === error && r.json?.message === answer.body.message && Object.keys(r.json).length === 2, r.json);
}
fnAnswer = { status: 404, body: "" };
ok("/auth/session: signin not deployed says the site isn't set up yet", (await go("/auth/session", { method: "POST", tok: good })).json?.error === "not_configured");
fnAnswer = { status: 200, body: "<html>oops</html>" };
ok("/auth/session: an answer that isn't JSON is 'can't be reached', not passed on", (await go("/auth/session", { method: "POST", tok: good })).json?.message === TEXT.unreachable);
fnAnswer = { status: 200, body: { hello: "there" } };
ok("/auth/session: a 200 without a token is not passed on as a session", (await go("/auth/session", { method: "POST", tok: good })).status === 502);
fnAnswer = new TypeError("fetch failed");
const unreachable = await go("/auth/session", { method: "POST", tok: good });
ok("/auth/session: Supabase unreachable gives 502 and a plain message", unreachable.status === 502 && unreachable.json?.error === "unreachable" && unreachable.json.message === TEXT.unreachable);
fnAnswer = null; calls.length = 0;
const noSb = await go("/auth/session", { method: "POST", tok: good, env: { ...ENV, SUPABASE_URL: "", SUPABASE_PUBLISHABLE_KEY: "" } });
ok("/auth/session: without the Supabase settings, 'not set up yet' and no call", noSb.status === 503 && noSb.json?.error === "not_configured" && /Cloudflare let you in, but the site isn't set up yet/.test(noSb.json.message) && !calls.some((c) => c.url.includes("/functions/")));
const secretKey = await go("/auth/session", { method: "POST", tok: good, env: { ...ENV, SUPABASE_PUBLISHABLE_KEY: "sb_secret_made_up" } });
ok("/auth/session: a secret key set by mistake is never sent anywhere", secretKey.status === 503 && !calls.some((c) => JSON.stringify(c.headers).includes("sb_secret")));

// ---- /auth/session only for the site's own page
{
  calls.length = 0;
  for (const [label, headers] of [["a cross-site POST (another site's page)", { Origin: "https://evil.example.test" }], ["a POST from the lookup site's address", { Origin: "https://snl-lookup.example.test" }], ["a POST with Origin null", { Origin: "null" }], ["a POST from http:// on the same host", { Origin: "http://deal-desk.example.test" }]]) {
    const r = await go("/auth/session", { method: "POST", tok: good, headers });
    ok(`/auth/session: ${label} is refused, 403, and signin is never called`, r.status === 403 && r.json?.error === "origin" && !calls.some((c) => c.url.includes("/functions/")), r.json);
  }
  const none = await go("/auth/session", { method: "POST", tok: good, noOrigin: true, headers: { "Sec-Fetch-Site": "same-origin" } });
  ok("/auth/session: a POST with no Origin is refused too (browsers always send it on POST), whatever Sec-Fetch-Site says", none.status === 403 && none.json?.error === "origin" && !calls.some((c) => c.url.includes("/functions/")));
  const same = await go("/auth/session", { method: "POST", tok: good });
  ok("/auth/session: the page's own POST (same origin) gets its session", same.status === 200 && calls.filter((c) => c.url.includes("/functions/")).length === 1);
}

// ---- config.js can't be reached as an uploaded file under another spelling
{
  assetCalls.length = 0;
  const ignore = readFileSync(join(here, "../../web/.assetsignore"), "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
  ok("web/.assetsignore keeps config.js out of the Worker's uploaded files", ignore.includes("config.js"));
  for (const p of ["/%63onfig.js", "/config%2Ejs", "/CONFIG.JS", "/%43onfig.JS"]) {
    const r = await go(p, { tok: good });
    ok(`${p}: the Worker's own config.js, never an uploaded file`, r.status === 200 && JSON.stringify(run(r.text)) === JSON.stringify(want) && assetCalls.length === 0, { status: r.status, text: r.text.slice(0, 80) });
  }
  for (const p of ["/x/config.js", "/%2fconfig.js", "/web/config.js", "/config.js%00"]) {
    const r = await go(p, { tok: good });
    ok(`${p}: refused, never an uploaded file`, r.status >= 400 && assetCalls.length === 0 && !r.text.includes("DEALDESK_CONFIG"), { status: r.status, text: r.text.slice(0, 80) });
  }
  const bad = await go("/%E0%A4%A.html", { tok: good });
  ok("a path that doesn't decode is refused", bad.status === 400 && assetCalls.length === 0);
}

// ---- sign out
const out = await go("/auth/signout", { tok: good });
ok("/auth/signout: sends the browser to Access's own logout address", out.status === 302 && out.h("location") === "/cdn-cgi/access/logout" && out.h("cache-control") === "no-store");

// ---- "Sign in again" lands on /auth/back
const back = await go("/auth/back", { tok: good });
ok("/auth/back: a small page that tells the deal desk tab it's signed in again and closes, never cached, not framable", back.status === 200 && back.text.includes("You're signed in again") && back.text.includes('BroadcastChannel("dealdesk-signon")') && back.text.includes('postMessage("signed-in")') && back.h("cache-control") === "no-store" && /frame-ancestors 'none'/.test(back.h("content-security-policy")) && /default-src 'none'/.test(back.h("content-security-policy")) && back.h("x-frame-options") === "DENY");
ok("/auth/back without a sign-in is refused like everything else", (await go("/auth/back", {})).status === 403 && (await go("/auth/back", { tok: lookupTok })).status === 403);
ok("/auth/back: only GET", (await go("/auth/back", { tok: good, method: "POST" })).status === 405);

// ---- nothing real in the Worker
const src = readFileSync(join(here, "../../worker/index.js"), "utf8");
ok("worker/index.js holds no address, team or key of its own", !/[a-z0-9-]+\.supabase\.co\b|sb_(publishable|secret)_[A-Za-z0-9]|[a-z0-9-]+\.cloudflareaccess\.com\b(?! \(the| \(with)|@[a-z0-9-]+\.[a-z]/i.test(src.replace(/<[a-z]+>\.(cloudflareaccess\.com|supabase\.co)/g, "").replace(/your-team\.cloudflareaccess\.com/g, "").replace(/sb_(publishable|secret)_\.\.\./g, "")));

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
