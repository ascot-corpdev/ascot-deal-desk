// Cloudflare sign-on (supabase/functions/signin): the Access token is checked by the function itself against a
// made-up team's keys (generated here); the two role lists decide the role at every sign-in; linked addresses sign in
// AS an existing login; a new login is made from the address otherwise; the answer is a short session without its
// refresh token; nothing secret is answered or logged; the rate limit holds. Then the real store, against a stand-in
// for Supabase Auth and the database (no live call anywhere). Every name, address and key is made up.
(globalThis as any).__SIGNIN_TEST__ = true;
const { handle, supabaseSigninStore } = await import(new URL("../../supabase/functions/signin/index.ts", import.meta.url).href);
const core = await import(new URL("../../supabase/functions/signin/core.ts", import.meta.url).href);
const { accessSettings, checkAccessToken, cleanEmail, displayNameFrom, KeyStore, MSG, parseLinks, RateLimit, roleFor, signIn, teamHost, usernameBase } = core;

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x?: unknown) => { if (c) pass++; else { fail++; console.log("FAIL " + n, JSON.stringify(x)); } };

// ---------- a made-up Access team ----------
const TEAM = "team.example.test", AUD = "aud-dealdesk-made-up", LOOKUP_AUD = "aud-lookup-made-up";
const clock = { now: Date.parse("2026-12-11T12:00:00Z") };
const SEC = Math.floor(clock.now / 1000);
const b64u = (b: Uint8Array | string) => btoa(typeof b === "string" ? b : String.fromCharCode(...b)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
const newPair = () => crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]) as Promise<CryptoKeyPair>;
const pairs: { kid: string; pair: CryptoKeyPair }[] = [{ kid: "kid-1", pair: await newPair() }];
const published = new Set(["kid-1"]);
let certsDown = false, certFetches = 0;
async function token(o: { email?: string | null; claims?: Record<string, unknown>; header?: Record<string, unknown>; drop?: string[]; kid?: string; pair?: CryptoKeyPair } = {}) {
  const s = Math.floor(clock.now / 1000);
  const c: Record<string, unknown> = { aud: [AUD], email: o.email === undefined ? "jane@example.test" : o.email, exp: s + 3600, iat: s, nbf: s, iss: `https://${TEAM}`, type: "app", sub: "made-up-sub", ...(o.claims ?? {}) };
  if (o.email === null) delete c.email;
  for (const d of o.drop ?? []) delete c[d];
  const h: Record<string, unknown> = { alg: "RS256", kid: o.kid ?? "kid-1", typ: "JWT", ...(o.header ?? {}) };
  for (const k of Object.keys(h)) if (h[k] === undefined) delete h[k];
  const head = b64u(JSON.stringify(h)) + "." + b64u(JSON.stringify(c));
  const k = o.pair ?? pairs.find((x) => x.kid === (o.kid ?? "kid-1"))!.pair;
  return head + "." + b64u(new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", k.privateKey, new TextEncoder().encode(head))));
}
const certFetch = (async (input: Request | URL | string) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url !== `https://${TEAM}/cdn-cgi/access/certs`) throw new Error("unexpected fetch " + url);
  certFetches++;
  if (certsDown) return new Response("down", { status: 502 });
  const keys = [];
  for (const p of pairs.filter((x) => published.has(x.kid))) { const j = await crypto.subtle.exportKey("jwk", p.pair.publicKey); keys.push({ kid: p.kid, kty: "RSA", alg: "RS256", use: "sig", e: j.e, n: j.n }); }
  return Response.json({ keys });
}) as unknown as typeof fetch;
const env = (o: Record<string, string>) => (k: string) => o[k];
const ENV: Record<string, string> = {
  CF_ACCESS_TEAM_DOMAIN: TEAM, CF_ACCESS_AUD: AUD,
  DEALDESK_CORPDEV_EMAILS: " Jane@Example.test , both@example.test, linked.cd@example.test, lost@example.test, twice@example.test",
  DEALDESK_CEO_EMAILS: "boss@example.test,both@example.test, linked.ceo@example.test, wrongrole@example.test",
  DEALDESK_LINKS: "Linked.CD@example.test=Corpdev1, linked.ceo@example.test=ceo, lost@example.test=corpdev9, wrongrole@example.test=corpdev2, twice@example.test=corpdev1, twice@example.test=corpdev2, bad@example.test=Not A Name",
};
const SETTINGS = { team: TEAM, auds: [AUD] };
const keyStore = () => new KeyStore(certFetch, () => clock.now);
const check = async (tok: string | null, k = keyStore(), s = SETTINGS) => await checkAccessToken(tok, s, k, clock.now);
const why = (r: { ok: boolean; why?: string }) => (r.ok ? "ok" : r.why);

// ---------- settings, lists, links, names ----------
ok("team domain: with or without https://, the team name alone, quotes; nothing else", teamHost("https://Team.Example.test/") === "team.example.test" && teamHost("my-team") === "my-team.cloudflareaccess.com" && teamHost('"team.example.test"') === "team.example.test" && [teamHost("team example"), teamHost("http://team.example.test"), teamHost(""), teamHost(undefined)].every((v) => v === null));
ok("settings need both the team domain and the audience", !!accessSettings(env(ENV)) && accessSettings(env({ CF_ACCESS_AUD: AUD })) === null && accessSettings(env({ CF_ACCESS_TEAM_DOMAIN: TEAM, CF_ACCESS_AUD: " , " })) === null && JSON.stringify(accessSettings(env({ CF_ACCESS_TEAM_DOMAIN: TEAM, CF_ACCESS_AUD: " a1, ,a2 " }))?.auds) === '["a1","a2"]');
const R = (e: string) => roleFor(e, env(ENV));
ok("Corp Dev list: Corp Dev, in any letter case and with spaces", R("jane@example.test") === "corpdev" && R(" JANE@example.TEST ") === "corpdev");
ok("CEO list: CEO", R("boss@example.test") === "ceo");
ok("on both lists: Corp Dev", R("both@example.test") === "corpdev");
ok("on neither list: no role", R("stranger@example.test") === null && roleFor("jane@example.test", env({})) === null);
ok("part of an address doesn't count", R("ane@example.test") === null && R("jane@example.test.evil") === null && R("boss@example") === null);
const L = parseLinks(ENV.DEALDESK_LINKS);
ok("links: address=username pairs, addresses and usernames lower-cased", JSON.stringify(L.get("linked.cd@example.test")) === '{"username":"corpdev1"}' && JSON.stringify(L.get("linked.ceo@example.test")) === '{"username":"ceo"}');
ok("links: an address linked to two logins is kept as 'twice', never guessed", JSON.stringify(L.get("twice@example.test")) === '{"twice":true}' && JSON.stringify(parseLinks("a@example.test=x1, a@example.test=x1").get("a@example.test")) === '{"username":"x1"}');
ok("links: a pair without an address, or without a username, is ignored", parseLinks("corpdev1, =corpdev1, x@example.test=, nope=corpdev1").size === 0 && parseLinks(undefined).size === 0);
ok("a display name and a username are made from the address", displayNameFrom("jane.doe@example.test") === "Jane Doe" && displayNameFrom("j_smith-jones+x@example.test") === "J Smith Jones" && usernameBase("jane.doe@example.test") === "jane.doe" && ["J@example.test", "O'Brien+x@example.test", "a".repeat(80) + "@example.test", "--@example.test"].map(usernameBase).every((u: string) => /^[a-z0-9._-]{2,40}$/.test(u)));
ok("emails are lower-cased and checked for shape", cleanEmail(" Jane@Example.Test ") === "jane@example.test" && [null, 5, "", "jane", "jane@", "a b@c.d", "x@y", "<a@b.c>"].every((v) => cleanEmail(v) === null));

// ---------- the token, checked again by the function ----------
ok("a good token passes and gives the verified email", JSON.stringify(await check(await token())) === JSON.stringify({ ok: true, email: "jane@example.test", sub: "made-up-sub", exp: SEC + 3600 }));
ok("an audience given as a plain string passes; any one of several configured audiences passes", why(await check(await token({ claims: { aud: AUD } }))) === "ok" && why(await check(await token(), keyStore(), { team: TEAM, auds: ["other", AUD] })) === "ok");
ok("the lookup site's token (another application in the same team) is refused", why(await check(await token({ claims: { aud: [LOOKUP_AUD] } }))) === "audience" && why(await check(await token({ claims: { aud: [] } }))) === "audience" && why(await check(await token({ drop: ["aud"] }))) === "audience");
ok("a token from another team is refused", why(await check(await token({ claims: { iss: "https://other.example.test" } }))) === "issuer" && why(await check(await token({ claims: { iss: TEAM } }))) === "issuer" && why(await check(await token({ drop: ["iss"] }))) === "issuer");
ok("an expired token is refused, to the second", why(await check(await token({ claims: { exp: SEC - 1 } }))) === "expired" && why(await check(await token({ claims: { exp: SEC } }))) === "expired" && why(await check(await token({ drop: ["exp"] }))) === "expired" && why(await check(await token({ claims: { exp: String(SEC + 60) } }))) === "expired");
ok("a token not valid yet is refused (30 seconds of clock difference allowed)", why(await check(await token({ claims: { nbf: SEC + 120 } }))) === "early" && why(await check(await token({ claims: { nbf: SEC + 20 } }))) === "ok");
ok("only RS256", (await Promise.all(["none", "HS256", "RS512", "PS256", "rs256"].map(async (alg) => why(await check(await token({ header: { alg } })))))).every((w) => w === "algorithm") && why(await check(await token({ header: { alg: undefined } }))) === "algorithm");
{
  const good = await token(), [h, body] = good.split(".");
  const head = (x: unknown) => b64u(JSON.stringify(x));
  ok("an unsigned token is refused", why(await check(head({ alg: "none", kid: "kid-1" }) + "." + body + ".")) === "malformed");
  const jwk = (await (await certFetch(`https://${TEAM}/cdn-cgi/access/certs`)).json()).keys[0];
  const hk = await crypto.subtle.importKey("raw", new TextEncoder().encode(JSON.stringify(jwk)), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const hh = head({ alg: "HS256", kid: "kid-1" }) + "." + body;
  ok("an HS256 token signed with the public key as its secret is refused", why(await check(hh + "." + b64u(new Uint8Array(await crypto.subtle.sign("HMAC", hk, new TextEncoder().encode(hh)))))) === "algorithm");
  const tampered = h + "." + b64u(JSON.stringify({ aud: [AUD], email: "boss@example.test", exp: SEC + 3600, iss: `https://${TEAM}` })) + "." + good.split(".")[2];
  ok("a tampered payload (another address) fails the signature", why(await check(tampered)) === "signature");
  ok("a signature from another key is refused", why(await check(await token({ pair: await newPair() }))) === "signature");
  ok("missing, garbage, too long and wrongly shaped tokens are refused", why(await check(null)) === "missing" && why(await check("")) === "missing" && why(await check("a.b")) === "malformed" && why(await check(good + ".x")) === "malformed" && why(await check("a".repeat(17000))) === "malformed" && why(await check("%%%.%%%.%%%")) === "malformed");
  ok("a token without a key id is refused", why(await check(await token({ header: { kid: undefined } }))) === "malformed");
  ok("a token without an email (a service token) is refused", why(await check(await token({ email: null }))) === "no_email" && why(await check(await token({ email: "not an address" }))) === "no_email");
}
{
  const ks = keyStore(); certFetches = 0;
  await check(await token(), ks); await check(await token(), ks);
  ok("Cloudflare's keys are fetched once and reused", certFetches === 1);
  pairs.push({ kid: "kid-2", pair: await newPair() });
  const t2 = await token({ kid: "kid-2" });
  ok("a token naming a key not published is refused, and doesn't make the function ask again within 10 seconds", why(await check(t2, ks)) === "key" && why(await check(t2, ks)) === "key" && certFetches === 1);
  published.add("kid-2"); clock.now += 11_000;
  ok("an unknown key after Cloudflare rotates: the keys are fetched again and the new key works", why(await check(await token({ kid: "kid-2" }), ks)) === "ok" && certFetches === 2);
  clock.now -= 11_000;
  certsDown = true;
  ok("Cloudflare's keys unreachable: refused as unavailable", why(await check(await token(), keyStore())) === "keys_unavailable");
  certsDown = false;
}

// ---------- a stand-in for Supabase: users, profiles, minting ----------
type Row = { id: string; username: string; display_name: string; role: string };
function memoryStore() {
  const users = new Map<string, { id: string; email: string; marked: boolean }>();
  const profiles = new Map<string, Row>();
  const writes: { op: string; row: Record<string, unknown> }[] = [], minted: string[] = [];
  let n = 0, markFails = false;
  const addLogin = (id: string, username: string, name: string, role: string) => { users.set(id, { id, email: `${username}@deal-desk.local`, marked: false }); profiles.set(id, { id, username, display_name: name, role }); };
  addLogin("u-ceo", "ceo", "CEO", "ceo"); addLogin("u-cd1", "corpdev1", "Corp Dev 1", "corpdev"); addLogin("u-cd2", "corpdev2", "Corp Dev 2", "corpdev");
  const store = {
    async ensureUser(email: string) { if (![...users.values()].some((u) => u.email === email)) { const id = `u-new-${++n}`; users.set(id, { id, email, marked: false }); } },
    async authEmail(id: string) { return users.get(id)?.email ?? null; },
    async mint(email: string) { const u = [...users.values()].find((x) => x.email === email); if (!u) throw new Error("no user"); minted.push(u.id); return { userId: u.id, accessToken: `access-${u.id}-${minted.length}`, expiresAt: SEC + 3600, marked: u.marked }; },
    async profile(id: string) { const p = profiles.get(id); return p ? { ...p } : null; },
    async profileByUsername(u: string) { const p = [...profiles.values()].find((x) => x.username === u); return p ? { ...p } : null; },
    async usernameOwner(u: string) { return [...profiles.values()].find((x) => x.username === u)?.id ?? null; },
    async insertProfile(p: Row) { writes.push({ op: "insert", row: { ...p } }); profiles.set(p.id, { ...p }); },
    async setRole(id: string, role: string) { writes.push({ op: "update", row: { id, role } }); profiles.get(id)!.role = role; },
    async markSignon(id: string) { if (markFails) throw new Error("mark failed"); writes.push({ op: "mark", row: { id } }); users.get(id)!.marked = true; },
  };
  return { store, users, profiles, writes, minted, setMarkFails: (v: boolean) => { markFails = v; } };
}
const lines: string[] = [];
const fresh = () => { const m = memoryStore(); return { ...m, keys: keyStore(), limit: new RateLimit() }; };
let M = fresh();
const post = (headers: Record<string, string>, body: unknown = { action: "session" }, method = "POST") => new Request("https://made-up-ref.supabase.co/functions/v1/signin", { method, headers: { "Content-Type": "application/json", ...headers }, body: method === "GET" ? undefined : typeof body === "string" ? body : JSON.stringify(body) });
async function call(req: Request, o: { envOver?: Record<string, string>; store?: unknown } = {}) {
  const res: Response = await handle(req, { env: env({ ...ENV, ...(o.envOver ?? {}) }), fetch: certFetch, now: () => clock.now, store: o.store !== undefined ? o.store : M.store, keys: M.keys, limit: M.limit, log: (l: string) => lines.push(l) });
  const text = await res.text();
  return { res, text, body: JSON.parse(text) };
}
const as = async (email: string, o: Parameters<typeof call>[1] = {}) => call(post({ "Cf-Access-Jwt-Assertion": await token({ email }) }), o);

// ---------- roles ----------
{
  const r = await as("jane@example.test");
  ok("Corp Dev list: a new login is made, Corp Dev", r.res.status === 200 && r.body.profile.role === "corpdev" && r.body.profile.username === "jane" && r.body.profile.displayName === "Jane" && r.body.profile.email === "jane@example.test", r.body);
  ok("the answer is exactly the token, its expiry and the profile", JSON.stringify(Object.keys(r.body)) === '["accessToken","expiresAt","expiresIn","profile"]' && JSON.stringify(Object.keys(r.body.profile)) === '["id","email","username","displayName","role"]' && r.body.expiresAt === SEC + 3600 && r.body.expiresIn === 3600 && r.body.accessToken.startsWith("access-u-new-"), r.body);
  ok("never cached, and no CORS header (only the Worker calls it)", r.res.headers.get("Cache-Control") === "no-store" && !r.res.headers.get("Access-Control-Allow-Origin"));
  const ins = M.writes.filter((w) => w.op === "insert");
  ok("the profile row is inserted as scripts/logins.mjs inserts it: id, username, display_name, role, nothing else", ins.length === 1 && JSON.stringify(Object.keys(ins[0].row)) === '["id","username","display_name","role"]' && ins[0].row.role === "corpdev" && ins[0].row.username === "jane" && ins[0].row.display_name === "Jane", ins);
  ok("the login is marked as signed in through Cloudflare (once)", M.writes.filter((w) => w.op === "mark").length === 1);
  const again = await as("jane@example.test");
  ok("the same address again: the same login, no new row, not marked again", again.body.profile.id === r.body.profile.id && M.writes.filter((w) => w.op === "insert").length === 1 && M.writes.filter((w) => w.op === "mark").length === 1 && M.users.size === 4);

  const boss = await as("boss@example.test");
  ok("CEO list: a CEO login (read only in the page and in RLS)", boss.res.status === 200 && boss.body.profile.role === "ceo" && boss.body.profile.username === "boss");
  const both = await as("both@example.test");
  ok("on both lists: Corp Dev", both.res.status === 200 && both.body.profile.role === "corpdev");
  const before = { users: M.users.size, minted: M.minted.length, writes: M.writes.length };
  const none = await as("stranger@example.test");
  ok("on neither list: refused with the plain message, 403", none.res.status === 403 && none.body.error === "no_login" && none.body.message === "You're signed in to Cloudflare, but you don't have a deal desk login. Ask Corp Dev.", none.body);
  ok("on neither list: no user made, no session minted, nothing written", M.users.size === before.users && M.minted.length === before.minted && M.writes.length === before.writes);
  ok("on neither list: the answer holds no token", !("accessToken" in none.body) && Object.keys(none.body).length === 2);

  // the role follows the lists at every sign-in, up and down; the name and username stay
  const id = r.body.profile.id;
  M.profiles.get(id)!.display_name = "Jane Example";
  const down = await as("jane@example.test", { envOver: { DEALDESK_CORPDEV_EMAILS: "", DEALDESK_CEO_EMAILS: "jane@example.test" } });
  ok("moved to the CEO list: the next sign-in is CEO, same login, name kept", down.body.profile.role === "ceo" && down.body.profile.id === id && down.body.profile.displayName === "Jane Example" && M.profiles.get(id)!.role === "ceo", down.body);
  const upd = M.writes.filter((w) => w.op === "update").pop();
  ok("the role change updates the role only", JSON.stringify(upd?.row) === JSON.stringify({ id, role: "ceo" }));
  const up = await as("jane@example.test");
  ok("moved back to the Corp Dev list: Corp Dev again", up.body.profile.role === "corpdev" && M.profiles.get(id)!.role === "corpdev" && up.body.profile.username === "jane");
  const gone = await as("jane@example.test", { envOver: { DEALDESK_CORPDEV_EMAILS: "boss@example.test", DEALDESK_CEO_EMAILS: "" } });
  ok("taken off both lists: refused, and the stored role isn't changed", gone.res.status === 403 && gone.body.error === "no_login" && M.profiles.get(id)!.role === "corpdev");
}

// ---------- links to existing logins ----------
{
  M = fresh();
  const r = await as("linked.cd@example.test");
  ok("a linked address signs in AS the existing login: same id, username and name", r.res.status === 200 && r.body.profile.id === "u-cd1" && r.body.profile.username === "corpdev1" && r.body.profile.displayName === "Corp Dev 1" && r.body.profile.role === "corpdev" && r.body.profile.email === "linked.cd@example.test", r.body);
  ok("... the session is minted for that login's own sign-in address, and no new user or profile is made", M.minted.join() === "u-cd1" && M.users.size === 3 && !M.writes.some((w) => w.op === "insert" || w.op === "update") && M.profiles.get("u-cd1")!.display_name === "Corp Dev 1");
  ok("... and the login is marked as signed in through Cloudflare", M.writes.filter((w) => w.op === "mark").map((w) => w.row.id).join() === "u-cd1");
  const c = await as("linked.ceo@example.test");
  ok("a link to the CEO login from the CEO list: the CEO login, read only", c.res.status === 200 && c.body.profile.id === "u-ceo" && c.body.profile.role === "ceo" && c.body.profile.displayName === "CEO");
  const before = { users: M.users.size, minted: M.minted.length };
  const lost = await as("lost@example.test");
  ok("a link to a username that doesn't exist: refused, saying which", lost.res.status === 403 && lost.body.error === "link_missing" && lost.body.message === MSG.linkMissing("corpdev9") && lost.body.message.includes('"corpdev9"'), lost.body);
  const wrong = await as("wrongrole@example.test");
  ok("a link whose login's role contradicts the lists: refused, saying which login and both roles", wrong.res.status === 403 && wrong.body.error === "link_role" && wrong.body.message === 'Your address is linked to the deal desk login "corpdev2", which is a Corp Dev login, but the role lists make you CEO. Ask Corp Dev to correct DEALDESK_LINKS or the role lists.' && M.profiles.get("u-cd2")!.role === "corpdev", wrong.body);
  const twice = await as("twice@example.test");
  ok("an address linked to two logins: refused", twice.res.status === 403 && twice.body.error === "link_twice");
  const bad = await as("bad@example.test", { envOver: { DEALDESK_CORPDEV_EMAILS: "bad@example.test" } });
  ok("a link to a username that can't exist: refused as missing", bad.res.status === 403 && bad.body.error === "link_missing" && bad.body.message.includes('"not a name"'));
  ok("refused links make no user and mint nothing", M.users.size === before.users && M.minted.length === before.minted);
  const neither = await as("linked.cd@example.test", { envOver: { DEALDESK_CORPDEV_EMAILS: "" } });
  ok("a linked address on neither list is refused like anyone else", neither.res.status === 403 && neither.body.error === "no_login");
  M.users.delete("u-cd1");
  const vanished = await as("linked.cd@example.test");
  ok("a link to a login whose Supabase user is gone: refused as missing", vanished.res.status === 403 && vanished.body.error === "link_missing");
}

// ---------- a new login whose username is taken ----------
{
  M = fresh();
  M.profiles.set("u-x", { id: "u-x", username: "jane", display_name: "Someone", role: "corpdev" });
  const r = await as("jane@example.test");
  ok("a new login whose username is taken gets -2", r.body.profile.username === "jane-2" && M.profiles.get("u-x")!.display_name === "Someone");
  M.setMarkFails(true);
  const r2 = await as("boss@example.test");
  ok("if the Cloudflare mark can't be written, the sign-in still works", r2.res.status === 200 && r2.body.profile.role === "ceo");
  M.setMarkFails(false);
}

// ---------- the handler ----------
{
  M = fresh();
  const good = await token();
  ok("an empty body works too", (await call(post({ "Cf-Access-Jwt-Assertion": good }, ""))).res.status === 200);
  ok("a token in the Authorization header is not looked at", (await call(post({ Authorization: "Bearer " + good }))).res.status === 401);
  ok("an unknown action, or anything asking for another address, is refused", (await call(post({ "Cf-Access-Jwt-Assertion": good }, { action: "mint_for", email: "boss@example.test" }))).res.status === 400 && (await call(post({ "Cf-Access-Jwt-Assertion": good }, "[1]"))).res.status === 400 && (await call(post({ "Cf-Access-Jwt-Assertion": good }, "not json"))).res.status === 400);
  const extra = await call(post({ "Cf-Access-Jwt-Assertion": good }, { action: "session", email: "boss@example.test", role: "ceo" }));
  ok("extra fields in the body change nothing: the token's address decides", extra.body.profile.email === "jane@example.test" && extra.body.profile.role === "corpdev");
  ok("GET and OPTIONS are refused", (await call(post({ "Cf-Access-Jwt-Assertion": good }, null, "GET"))).res.status === 405 && (await call(new Request("https://made-up-ref.supabase.co/functions/v1/signin", { method: "OPTIONS" }))).res.status === 405);
  const unset = await call(post({ "Cf-Access-Jwt-Assertion": good }), { envOver: { CF_ACCESS_AUD: "" } });
  ok("without its Access settings: not set up yet, 503", unset.res.status === 503 && unset.body.error === "not_configured" && unset.body.message === MSG.notSetUp);
  const nolists = await call(post({ "Cf-Access-Jwt-Assertion": good }), { envOver: { DEALDESK_CORPDEV_EMAILS: " ", DEALDESK_CEO_EMAILS: "" } });
  ok("with both role lists empty: not set up yet, 503, nothing minted", nolists.res.status === 503 && nolists.body.error === "not_configured");
  const nostore = await call(post({ "Cf-Access-Jwt-Assertion": good }), { store: null });
  ok("outside Supabase (no store): not set up yet", nostore.res.status === 503);
  const lookup = await call(post({ "Cf-Access-Jwt-Assertion": await token({ claims: { aud: [LOOKUP_AUD] } }) }));
  ok("the lookup site's token: 401 and the plain message", lookup.res.status === 401 && lookup.body.error === "signin" && lookup.body.message === MSG.signin);
  const noMail = await call(post({ "Cf-Access-Jwt-Assertion": await token({ email: null }) }));
  ok("a sign-in without an email: 403 no_email", noMail.res.status === 403 && noMail.body.error === "no_email");
  certsDown = true; const ks = M.keys; M.keys = keyStore();
  const down = await call(post({ "Cf-Access-Jwt-Assertion": good }));
  ok("Cloudflare's keys unreachable: 503 unavailable, nothing minted", down.res.status === 503 && down.body.error === "unavailable");
  certsDown = false; M.keys = ks;
  const throwing = { ...M.store, async mint() { const e = new Error("Database error with jane@example.test and refresh-SECRET"); e.name = "verify"; throw e; } };
  const broken = await call(post({ "Cf-Access-Jwt-Assertion": good }), { store: throwing });
  ok("a Supabase failure: 500 with a plain message, and nothing of the error's own text", broken.res.status === 500 && broken.body.message === MSG.server && !broken.text.includes("jane@") && !broken.text.includes("SECRET"));
}

// ---------- rate limit ----------
{
  M = fresh();
  M.limit = new RateLimit(3, 10 * 60_000);
  const codes: number[] = [];
  for (let i = 0; i < 4; i++) codes.push((await as("jane@example.test")).res.status);
  ok("more sign-ins from one address than the limit allows in the window: 429 with a plain message", codes.join() === "200,200,200,429", codes);
  const busy = await as("jane@example.test");
  ok("... saying to wait, with no token", busy.body.error === "busy" && busy.body.message === MSG.busy && !("accessToken" in busy.body));
  const minted = M.minted.length;
  ok("... and nothing more is minted while it lasts", (await as("jane@example.test")).res.status === 429 && M.minted.length === minted);
  ok("another address isn't held up", (await as("boss@example.test")).res.status === 200);
  clock.now += 10 * 60_000 + 1000;
  ok("after the window, the address can sign in again", (await as("jane@example.test")).res.status === 200);
  clock.now -= 10 * 60_000 + 1000;
  ok("the default limit lets a page load and renew every hour many times over (20 in 10 minutes)", new RateLimit().max === 20 && new RateLimit().windowMs === 600_000);
  ok("refusals before the token is checked don't count against anyone", (await call(post({ "Cf-Access-Jwt-Assertion": "garbage" }))).res.status === 401);
}

// ---------- nothing secret in the log ----------
{
  ok("one log line per call", lines.length > 30 && lines.every((l) => /^signin: (ok|refused|failed) \(/.test(l)), lines.slice(0, 5));
  ok("the log says the outcome and role", lines.includes("signin: ok (corpdev, new login)") && lines.includes("signin: ok (corpdev, linked)") && lines.includes("signin: ok (ceo, existing, role corpdev to ceo)") && lines.includes("signin: refused (on neither list)") && lines.includes("signin: refused (link role corpdev, lists ceo)") && lines.includes("signin: refused (rate limit, corpdev)") && lines.includes("signin: refused (audience)"), lines);
  ok("the log never holds an address, a token, a username or the error's own text", !lines.some((l) => /@|eyJ|access-|SECRET|corpdev1|corpdev9|jane/.test(l)), lines.filter((l) => /@|eyJ|access-|SECRET|corpdev1|corpdev9|jane/.test(l)));
}

// ---------- the real store: the calls supabase-js 2.117.2 makes, against a stand-in for Supabase Auth and the database ----------
{
  const calls: { method: string; path: string; auth: string; body: any }[] = [];
  const users = new Map<string, { id: string; email: string; app_metadata: Record<string, unknown> }>();
  const profiles = new Map<string, any>();
  users.set("00000000-0000-4000-8000-0000000000c1", { id: "00000000-0000-4000-8000-0000000000c1", email: "corpdev1@deal-desk.local", app_metadata: { provider: "email" } });
  profiles.set("00000000-0000-4000-8000-0000000000c1", { id: "00000000-0000-4000-8000-0000000000c1", username: "corpdev1", display_name: "Corp Dev 1", role: "corpdev" });
  const fake = (async (input: Request | URL | string, init?: RequestInit) => {
    const r = input instanceof Request ? input : new Request(String(input), init);
    const u = new URL(r.url);
    if (u.host === TEAM) return certFetch(r.url);
    if (u.host !== "made-up-ref.supabase.co") throw new Error("unexpected fetch " + r.url);
    const body = r.method === "GET" || r.method === "HEAD" ? null : await r.text().then((t) => (t ? JSON.parse(t) : null));
    calls.push({ method: r.method, path: u.pathname + u.search, auth: r.headers.get("authorization") ?? "", body });
    const j = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
    const user = (x: { id: string; email: string; app_metadata: Record<string, unknown> }) => ({ id: x.id, aud: "authenticated", role: "authenticated", email: x.email, app_metadata: x.app_metadata, user_metadata: {} });
    if (u.pathname === "/auth/v1/admin/users" && r.method === "POST") {
      if ([...users.values()].some((x) => x.email === body.email)) return j({ code: 422, error_code: "email_exists", msg: "A user with this email address has already been registered" }, 422);
      const id = `00000000-0000-4000-8000-${String(users.size + 1).padStart(12, "0")}`; users.set(id, { id, email: body.email, app_metadata: { provider: "email" } }); return j(user(users.get(id)!));
    }
    const m = u.pathname.match(/^\/auth\/v1\/admin\/users\/([^/]+)$/);
    if (m && r.method === "GET") { const x = users.get(m[1]); return x ? j(user(x)) : j({ code: 404, error_code: "user_not_found", msg: "User not found" }, 404); }
    if (m && r.method === "PUT") { const x = users.get(m[1])!; x.app_metadata = { ...x.app_metadata, ...(body.app_metadata ?? {}) }; return j(user(x)); }
    if (u.pathname === "/auth/v1/admin/generate_link") {
      const x = [...users.values()].find((y) => y.email === body.email);
      if (!x) return j({ code: 404, error_code: "user_not_found", msg: "User not found" }, 404);
      return j({ ...user(x), action_link: "https://made-up-ref.supabase.co/auth/v1/verify?token=made-up", email_otp: "000000", hashed_token: "hash-" + x.id, redirect_to: "", verification_type: "magiclink" });
    }
    if (u.pathname === "/auth/v1/verify") {
      const id = String(body.token_hash).replace(/^hash-/, "");
      return j({ access_token: "access-" + id, token_type: "bearer", expires_in: 3600, expires_at: SEC + 3600, refresh_token: "refresh-SECRET", user: user(users.get(id)!) });
    }
    if (u.pathname === "/rest/v1/profiles" && r.method === "GET") {
      const [col, val] = [...u.searchParams.entries()].find(([k]) => k === "id" || k === "username")!;
      const row = [...profiles.values()].find((p) => p[col] === val.replace(/^eq\./, ""));
      const single = r.headers.get("accept")?.includes("vnd.pgrst.object");
      return row ? j(single ? row : [row]) : (single ? j({ code: "PGRST116", message: "0 rows" }, 406) : j([]));
    }
    if (u.pathname === "/rest/v1/profiles" && r.method === "POST") { profiles.set(body.id, body); return new Response(null, { status: 201 }); }
    if (u.pathname === "/rest/v1/profiles" && r.method === "PATCH") { const id = u.searchParams.get("id")!.replace(/^eq\./, ""); Object.assign(profiles.get(id), body); return new Response(null, { status: 204 }); }
    return j({ message: "no stand-in for " + r.method + " " + u.pathname }, 404);
  }) as unknown as typeof fetch;
  const real = supabaseSigninStore(env({ SUPABASE_URL: "https://made-up-ref.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-key-made-up" }), fake, () => clock.now)!;
  ok("the real store needs Supabase's own address and service key", supabaseSigninStore(env({}), fake) === null && !!real);
  const deps = () => ({ env: env(ENV), store: real, keys: keyStore(), now: clock.now, limit: new RateLimit() });
  const refused = await signIn(null, deps());
  ok("(a refused token makes no call to Supabase)", refused.status === 401 && calls.length === 0);
  const no = await signIn(await token({ email: "stranger@example.test" }), deps());
  ok("(someone on neither list makes no call to Supabase)", no.status === 403 && calls.length === 0);
  const ok1 = await signIn(await token(), deps());
  const create = calls.find((c) => c.path === "/auth/v1/admin/users" && c.method === "POST");
  ok("real store: creates the user confirmed, with a long random password", ok1.status === 200 && create?.body.email === "jane@example.test" && create?.body.email_confirm === true && typeof create?.body.password === "string" && create.body.password.length >= 60, { ok1, create });
  const gen = calls.find((c) => c.path === "/auth/v1/admin/generate_link"), ver = calls.find((c) => c.path.startsWith("/auth/v1/verify"));
  ok("real store: an admin magic link is generated (this call sends no email) and its hash verified", gen?.body.type === "magiclink" && gen?.body.email === "jane@example.test" && ver?.body.token_hash === "hash-00000000-0000-4000-8000-000000000002" && ver?.body.type === "email", { gen, ver });
  ok("real store: the session is the verified one, without its refresh token", ok1.body.accessToken === "access-00000000-0000-4000-8000-000000000002" && ok1.body.expiresAt === SEC + 3600 && !JSON.stringify(ok1).includes("refresh"));
  const after = calls.slice(calls.indexOf(ver!) + 1);
  ok("real store: database calls after verifying still use the service key, not the person's session", after.length > 0 && after.every((c) => c.auth === "Bearer service-key-made-up"), after.map((c) => [c.path, c.auth]));
  ok("real store: the profile is inserted with exactly the logins script's fields", JSON.stringify(profiles.get("00000000-0000-4000-8000-000000000002")) === JSON.stringify({ id: "00000000-0000-4000-8000-000000000002", username: "jane", display_name: "Jane", role: "corpdev" }));
  const mark = calls.find((c) => c.method === "PUT");
  ok("real store: the Cloudflare mark is written to app_metadata with the service key", mark?.path === "/auth/v1/admin/users/00000000-0000-4000-8000-000000000002" && mark.body.app_metadata.dealdesk_signon === "cloudflare" && mark.auth === "Bearer service-key-made-up" && Object.keys(mark.body).join() === "app_metadata", mark);
  calls.length = 0;
  const ok2 = await signIn(await token(), { ...deps(), env: env({ ...ENV, DEALDESK_CORPDEV_EMAILS: "", DEALDESK_CEO_EMAILS: "jane@example.test" }) });
  const patch = calls.find((c) => c.method === "PATCH");
  ok("real store: an existing user (create answers 422 email_exists) is used as is; a role change is a PATCH of role only", ok2.status === 200 && users.size === 2 && ok2.body.profile.role === "ceo" && JSON.stringify(patch?.body) === '{"role":"ceo"}' && patch?.path.includes("id=eq.00000000-0000-4000-8000-000000000002") && !calls.some((c) => c.method === "POST" && c.path.startsWith("/rest/")) && !calls.some((c) => c.method === "PUT"), { ok2, calls });
  calls.length = 0;
  const linked = await signIn(await token({ email: "linked.cd@example.test" }), deps());
  const gen2 = calls.find((c) => c.path === "/auth/v1/admin/generate_link");
  ok("real store: a linked address mints a session for the existing login's own address, and creates no user", linked.status === 200 && linked.body.profile.id === "00000000-0000-4000-8000-0000000000c1" && linked.body.profile.displayName === "Corp Dev 1" && gen2?.body.email === "corpdev1@deal-desk.local" && !calls.some((c) => c.path === "/auth/v1/admin/users" && c.method === "POST") && !calls.some((c) => c.path.startsWith("/rest/") && c.method !== "GET"), { linked, calls: calls.map((c) => c.method + " " + c.path) });
  ok("real store: the linked login is marked once", users.get("00000000-0000-4000-8000-0000000000c1")!.app_metadata.dealdesk_signon === "cloudflare" && calls.filter((c) => c.method === "PUT").length === 1);
  calls.length = 0;
  await signIn(await token({ email: "linked.cd@example.test" }), deps());
  ok("real store: a marked login isn't marked again", !calls.some((c) => c.method === "PUT"));
  const lostLink = await signIn(await token({ email: "lost@example.test" }), deps());
  ok("real store: a link to a missing username is refused after one lookup", lostLink.status === 403 && lostLink.body.error === "link_missing");
}

// ---------- no real values in the function ----------
{
  const src = await Deno.readTextFile(new URL("../../supabase/functions/signin/core.ts", import.meta.url)) + await Deno.readTextFile(new URL("../../supabase/functions/signin/index.ts", import.meta.url));
  ok("the function holds no address, team, key or audience of its own", !/[a-z0-9-]+\.supabase\.co\b|sb_(publishable|secret)_[A-Za-z0-9]|eyJ[A-Za-z0-9]/.test(src) && ![...src.matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/g)].some((m) => !/example/.test(m[0])), [...src.matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/g)].map((m) => m[0]));
}

console.log(`${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
