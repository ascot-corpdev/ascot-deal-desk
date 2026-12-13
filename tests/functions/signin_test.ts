// Cloudflare sign-on (supabase/functions/signin): the Access token is checked by the function itself against a
// made-up team's keys (generated here); the two role lists decide the role at every sign-in (both or neither refused,
// and coming off both takes access away); linked addresses sign in AS an existing login, one address per login; a new
// login is made under a cf-... address no mailbox receives; an existing login is never taken over; two first sign-ins
// at once agree; the answer is a short session without its refresh token; nothing secret is answered or logged; the
// rate limit holds. Then the real store, against a stand-in
// for Supabase Auth and the database (no live call anywhere). Every name, address and key is made up.
(globalThis as any).__SIGNIN_TEST__ = true;
const { handle, supabaseSigninStore } = await import(new URL("../../supabase/functions/signin/index.ts", import.meta.url).href);
const core = await import(new URL("../../supabase/functions/signin/core.ts", import.meta.url).href);
const { accessSettings, cfAddress, checkAccessToken, cleanEmail, displayNameFrom, emailList, KeyStore, MSG, parseLinks, RateLimit, roleFor, sharedLinkTargets, signIn, teamHost, usernameBase } = core;

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x?: unknown) => { if (c) pass++; else { fail++; console.log("FAIL " + n, JSON.stringify(x)); } };

// ---------- a made-up Access team ----------
const TEAM = "team.example.test", AUD = "aud-dealdesk-made-up", LOOKUP_AUD = "aud-lookup-made-up";
const clock = { now: Date.parse("2026-12-11T12:00:00Z") };
const SEC = Math.floor(clock.now / 1000);
const b64u = (b: Uint8Array | string) => btoa(String.fromCharCode(...(typeof b === "string" ? new TextEncoder().encode(b) : b))).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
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
ok("on both lists: 'both' (refused below), never Corp Dev by default", R("both@example.test") === "both");
ok("on neither list: no role", R("stranger@example.test") === null && roleFor("jane@example.test", env({})) === null);
ok("part of an address doesn't count", R("ane@example.test") === null && R("jane@example.test.invalid") === null && R("boss@example") === null);
ok("non-ASCII: a list entry with one never matches, and an address with one gets no role, before any lower-casing", roleFor("jane@example.test", env({ DEALDESK_CORPDEV_EMAILS: "jane@examplе.test" })) === null && roleFor("jane@examplе.test", env({ DEALDESK_CORPDEV_EMAILS: "jane@examplе.test,jane@example.test" })) === null && roleFor("Kate@example.test", env({ DEALDESK_CORPDEV_EMAILS: "kate@example.test" })) === null && emailList("a@example.test, bé@example.test").size === 1);
const L = parseLinks(ENV.DEALDESK_LINKS);
ok("links: address=username pairs, addresses and usernames lower-cased", JSON.stringify(L.get("linked.cd@example.test")) === '{"username":"corpdev1"}' && JSON.stringify(L.get("linked.ceo@example.test")) === '{"username":"ceo"}');
ok("links: an address linked to two logins is kept as 'twice', never guessed", JSON.stringify(L.get("twice@example.test")) === '{"twice":true}' && JSON.stringify(parseLinks("a@example.test=x1, a@example.test=x1").get("a@example.test")) === '{"username":"x1"}');
ok("links: a pair without an address, or without a username, or with a non-ASCII character, is ignored", parseLinks("corpdev1, =corpdev1, x@example.test=, nope=corpdev1, y@examplе.test=corpdev1").size === 0 && parseLinks(undefined).size === 0);
ok("links: a username named for more than one address is found", JSON.stringify(sharedLinkTargets("a@example.test=corpdev1, b@example.test=Corpdev1, c@example.test=ceo")) === '["corpdev1"]' && sharedLinkTargets(ENV.DEALDESK_LINKS).length === 0);
ok("a display name and a username are made from the address", displayNameFrom("jane.doe@example.test") === "Jane Doe" && displayNameFrom("j_smith-jones+x@example.test") === "J Smith Jones" && usernameBase("jane.doe@example.test") === "jane.doe" && ["J@example.test", "O'Brien+x@example.test", "a".repeat(80) + "@example.test", "--@example.test"].map(usernameBase).every((u: string) => /^[a-z0-9._-]{2,40}$/.test(u)));
ok("emails are lower-cased and checked for shape", cleanEmail(" Jane@Example.Test ") === "jane@example.test" && [null, 5, "", "jane", "jane@", "a b@c.d", "x@y", "<a@b.c>"].every((v) => cleanEmail(v) === null));
{
  const a = await cfAddress("jane@example.test", env({})), b = await cfAddress(" JANE@example.TEST ", env({})), c = await cfAddress("jane@example.test", env({ USERNAME_DOMAIN: "Logins.Example.test" }));
  ok("a login's Supabase address: cf-<sha-256>@ the logins' domain, the same for the same address in any case", /^cf-[0-9a-f]{56}@deal-desk\.local$/.test(a) && a === b && c === a.replace("deal-desk.local", "logins.example.test") && a.split("@")[0].length <= 64 && a !== (await cfAddress("boss@example.test", env({}))), [a, c]);
}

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

ok("a token whose address has a non-ASCII character is refused", why(await check(await token({ email: "jane@examplе.test" }))) === "non_ascii" && why(await check(await token({ email: "Jérôme@example.test" }))) === "non_ascii");

// ---------- a stand-in for Supabase: users, profiles, minting ----------
type Row = { id: string; username: string; display_name: string; role: string };
type U = { id: string; email: string; meta: Record<string, any>; banned: boolean; password: string };
const tick = () => new Promise((r) => setTimeout(r, 1));
const made: U[] = [];   // every user the function made, in every stand-in below
function memoryStore() {
  const users = new Map<string, U>();
  const profiles = new Map<string, Row>();
  const writes: { op: string; row: Record<string, unknown> }[] = [], minted: string[] = [];
  let n = 0;
  const view = (u: U | undefined) => u ? { id: u.id, email: u.email, meta: JSON.parse(JSON.stringify(u.meta)) } : null;
  const addLogin = (id: string, username: string, name: string, role: string) => { users.set(id, { id, email: `${username}@deal-desk.local`, meta: { provider: "email" }, banned: false, password: "known-" + id }); profiles.set(id, { id, username, display_name: name, role }); };
  addLogin("u-ceo", "ceo", "CEO", "ceo"); addLogin("u-cd1", "corpdev1", "Corp Dev 1", "corpdev"); addLogin("u-cd2", "corpdev2", "Corp Dev 2", "corpdev");
  const store = {
    async findUser(e: string) { await tick(); return view([...users.values()].find((u) => u.email === e)); },
    async findRecorded(e: string) { return [...users.values()].filter((u) => u.meta.dealdesk_signon === "cloudflare" && u.meta.dealdesk_email === e).map((u) => view(u)!); },
    async findRemoved(un: string) { return view([...users.values()].find((u) => u.meta.dealdesk_removed && u.meta.dealdesk_profile?.username === un)); },
    async userById(id: string) { return view(users.get(id)); },
    async createUser(e: string, meta: Record<string, unknown>) { await tick(); if ([...users.values()].some((u) => u.email === e)) return null; const id = `u-new-${++n}`; users.set(id, { id, email: e, meta: { provider: "email", ...meta }, banned: false, password: "random" }); made.push(users.get(id)!); writes.push({ op: "create", row: { id, email: e } }); return view(users.get(id)); },
    async mint(e: string) { const u = [...users.values()].find((x) => x.email === e); if (!u) throw new Error("no user"); if (u.banned) { const err = new Error("User is banned"); err.name = "verify"; throw err; } minted.push(u.id); return { userId: u.id, accessToken: `access-${u.id}-${minted.length}`, expiresAt: SEC + 3600 }; },
    async profile(id: string) { const p = profiles.get(id); return p ? { ...p } : null; },
    async profileByUsername(un: string) { const p = [...profiles.values()].find((x) => x.username === un); return p ? { ...p } : null; },
    async usernameOwner(un: string) { return [...profiles.values()].find((x) => x.username === un)?.id ?? null; },
    async saveProfile(p: Row) { await tick(); writes.push({ op: "upsert", row: { ...p } }); profiles.set(p.id, { ...p }); },
    async setRole(id: string, role: string) { writes.push({ op: "update", row: { id, role } }); profiles.get(id)!.role = role; },
    async deleteProfile(id: string) { writes.push({ op: "delete", row: { id } }); profiles.delete(id); },
    async setMeta(id: string, patch: Record<string, unknown>) { writes.push({ op: "meta", row: { id, ...patch } }); const u = users.get(id)!; for (const [k, v] of Object.entries(patch)) { if (v === null) delete u.meta[k]; else u.meta[k] = v; } },
    async ban(id: string) { writes.push({ op: "ban", row: { id } }); users.get(id)!.banned = true; },
    async unban(id: string) { writes.push({ op: "unban", row: { id } }); users.get(id)!.banned = false; },
  };
  return { store, users, profiles, writes, minted };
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
const used = new Set<string>();   // every address a token was made for
const as = async (email: string, o: Parameters<typeof call>[1] = {}) => { used.add(email); return call(post({ "Cf-Access-Jwt-Assertion": await token({ email }) }), o); };
const OFF = { DEALDESK_CORPDEV_EMAILS: "boss.cd@example.test", DEALDESK_CEO_EMAILS: "boss@example.test" };   // jane and the linked addresses on neither list

// ---------- roles, and logins nobody can reach by email ----------
{
  const r = await as("jane@example.test");
  const jane = M.users.get(r.body.profile.id)!;
  ok("Corp Dev list: a new login is made, Corp Dev, named from the address", r.res.status === 200 && r.body.profile.role === "corpdev" && r.body.profile.username === "jane" && r.body.profile.displayName === "Jane" && r.body.profile.email === "jane@example.test", r.body);
  ok("the new login's Supabase address is cf-<hash>@deal-desk.local, not the person's address", jane.email === await cfAddress("jane@example.test", env(ENV)) && jane.email !== "jane@example.test" && /^cf-[0-9a-f]{56}@deal-desk\.local$/.test(jane.email));
  ok("the real address is kept only in app_metadata, with the sign-on mark", jane.meta.dealdesk_email === "jane@example.test" && jane.meta.dealdesk_signon === "cloudflare" && typeof jane.meta.dealdesk_signon_first === "string");
  ok("the answer is exactly the token, its expiry and the profile (the real address from the token)", JSON.stringify(Object.keys(r.body)) === '["accessToken","expiresAt","expiresIn","profile"]' && JSON.stringify(Object.keys(r.body.profile)) === '["id","email","username","displayName","role"]' && r.body.expiresAt === SEC + 3600 && r.body.expiresIn === 3600 && r.body.accessToken.startsWith("access-u-new-"), r.body);
  ok("never cached, and no CORS header (only the Worker calls it)", r.res.headers.get("Cache-Control") === "no-store" && !r.res.headers.get("Access-Control-Allow-Origin"));
  const ins = M.writes.filter((w) => w.op === "upsert");
  ok("the profile row is written with the logins script's fields only: id, username, display_name, role", ins.length === 1 && JSON.stringify(Object.keys(ins[0].row)) === '["id","username","display_name","role"]' && ins[0].row.role === "corpdev" && ins[0].row.username === "jane" && ins[0].row.display_name === "Jane", ins);
  const again = await as("jane@example.test");
  ok("the same address again: the same login, no new user or row", again.body.profile.id === r.body.profile.id && M.writes.filter((w) => w.op === "upsert").length === 1 && M.users.size === 4);

  const boss = await as("boss@example.test");
  ok("CEO list: a CEO login (read only in the page and in RLS)", boss.res.status === 200 && boss.body.profile.role === "ceo" && boss.body.profile.username === "boss");
  const before = { users: M.users.size, minted: M.minted.length, writes: M.writes.length };
  const both = await as("both@example.test");
  ok("on both lists: refused with a plain message saying so, nothing made", both.res.status === 403 && both.body.error === "on_both" && both.body.message === MSG.both && /both the Corp Dev and the CEO list/.test(both.body.message) && M.users.size === before.users && M.minted.length === before.minted && M.writes.length === before.writes, both.body);
  const none = await as("stranger@example.test");
  ok("on neither list: refused with the plain message, 403", none.res.status === 403 && none.body.error === "no_login" && none.body.message === "You're signed in to Cloudflare, but you don't have a deal desk login. Ask Corp Dev.", none.body);
  ok("on neither list, with no login: no user made, no session minted, nothing written", M.users.size === before.users && M.minted.length === before.minted && M.writes.length === before.writes);
  ok("on neither list: the answer holds no token", !("accessToken" in none.body) && Object.keys(none.body).length === 2);
  const accent = await as("jérôme@example.test", { envOver: { DEALDESK_CORPDEV_EMAILS: "jérôme@example.test" } });
  ok("a token address with a non-ASCII character: refused plainly, nothing made", accent.res.status === 403 && accent.body.error === "bad_address" && accent.body.message === MSG.nonAscii && M.users.size === before.users);

  // the role follows the lists, up and down; the name and username stay
  const id = r.body.profile.id;
  M.profiles.get(id)!.display_name = "Jane Example";
  const down = await as("jane@example.test", { envOver: { DEALDESK_CORPDEV_EMAILS: "", DEALDESK_CEO_EMAILS: "jane@example.test" } });
  ok("moved to the CEO list: the next sign-in is CEO, same login, name kept", down.body.profile.role === "ceo" && down.body.profile.id === id && down.body.profile.displayName === "Jane Example" && M.profiles.get(id)!.role === "ceo", down.body);
  ok("the role change updates the role only", JSON.stringify(M.writes.filter((w) => w.op === "update").pop()?.row) === JSON.stringify({ id, role: "ceo" }));
  const up = await as("jane@example.test");
  ok("moved back to the Corp Dev list: Corp Dev again", up.body.profile.role === "corpdev" && M.profiles.get(id)!.role === "corpdev" && up.body.profile.username === "jane");

  // taken off both lists: access goes at once
  const gone = await as("jane@example.test", { envOver: OFF });
  ok("taken off both lists: the plain refusal", gone.res.status === 403 && gone.body.error === "no_login");
  ok("... and access is gone: the profile row is deleted (app_role() gives nothing, so RLS refuses everything) and the user is banned", !M.profiles.has(id) && jane.banned === true && jane.meta.dealdesk_removed === true);
  ok("... what is needed to put it back is kept (username, name, role)", JSON.stringify(jane.meta.dealdesk_profile) === JSON.stringify({ username: "jane", display_name: "Jane Example", role: "corpdev" }));
  const n0 = M.minted.length;
  ok("... a banned login can't be minted a session by any route (the stand-in refuses, as Supabase does)", await M.store.mint(jane.email).then(() => false, () => true) && M.minted.length === n0);
  const back = await as("jane@example.test");
  ok("put back on a list: the same login comes back, same id, username and name, unbanned", back.res.status === 200 && back.body.profile.id === id && back.body.profile.username === "jane" && back.body.profile.displayName === "Jane Example" && back.body.profile.role === "corpdev" && M.profiles.get(id)?.display_name === "Jane Example" && !jane.banned && !jane.meta.dealdesk_removed && !jane.meta.dealdesk_profile, back.body);
  const backCeo = await as("jane@example.test", { envOver: OFF }).then(() => as("jane@example.test", { envOver: { DEALDESK_CORPDEV_EMAILS: "", DEALDESK_CEO_EMAILS: "jane@example.test" } }));
  ok("put back on the other list: the same login, with the new role", backCeo.body.profile.id === id && backCeo.body.profile.role === "ceo" && M.profiles.get(id)?.role === "ceo");
  const other = M.users.get("u-cd2")!;
  await as("stranger@example.test");
  ok("someone with no login on neither list removes nobody", !other.banned && M.profiles.has("u-cd2"));
}

// ---------- the collision: a listed address equal to a password login's sign-in address ----------
{
  M = fresh();
  const cd2 = M.users.get("u-cd2")!;
  const r = await as("corpdev2@deal-desk.local", { envOver: { DEALDESK_CORPDEV_EMAILS: "corpdev2@deal-desk.local" } });
  ok("a listed address equal to an existing password login's address gets its own new login, never that one", r.res.status === 200 && r.body.profile.id !== "u-cd2" && r.body.profile.username !== "corpdev2" && M.users.get(r.body.profile.id)!.email.startsWith("cf-"));
  ok("... and the password login is untouched: role, name, metadata, password, not banned", JSON.stringify(M.profiles.get("u-cd2")) === JSON.stringify({ id: "u-cd2", username: "corpdev2", display_name: "Corp Dev 2", role: "corpdev" }) && JSON.stringify(cd2.meta) === '{"provider":"email"}' && cd2.password === "known-u-cd2" && !cd2.banned);
  // a user at the cf- address that this function didn't make (or made for another address) is never taken over
  const cf = await cfAddress("boss@example.test", env(ENV));
  M.users.set("u-odd", { id: "u-odd", email: cf, meta: { provider: "email" }, banned: false, password: "known" });
  M.profiles.set("u-odd", { id: "u-odd", username: "odd", display_name: "Odd", role: "corpdev" });
  const w0 = M.writes.length, m0 = M.minted.length;
  const odd = await as("boss@example.test");
  ok("an existing user without this function's mark for the address: refused plainly, no session, no role rewrite, no mark", odd.res.status === 403 && odd.body.error === "not_ours" && odd.body.message === MSG.notOurs && M.minted.length === m0 && M.writes.length === w0 && M.profiles.get("u-odd")!.role === "corpdev" && JSON.stringify(M.users.get("u-odd")!.meta) === '{"provider":"email"}');
  M.users.get("u-odd")!.meta = { dealdesk_signon: "cloudflare", dealdesk_email: "someone.else@example.test" };
  ok("... nor one marked for another address", (await as("boss@example.test")).body.error === "not_ours" && M.minted.length === m0);
}

// ---------- two first sign-ins at once ----------
{
  M = fresh();
  const [a, b] = await Promise.all([as("new.person@example.test", { envOver: { DEALDESK_CORPDEV_EMAILS: "new.person@example.test" } }), as("new.person@example.test", { envOver: { DEALDESK_CORPDEV_EMAILS: "new.person@example.test" } })]);
  ok("two first sign-ins at once both succeed, on one login with one profile", a.res.status === 200 && b.res.status === 200 && a.body.profile.id === b.body.profile.id && M.users.size === 4 && M.profiles.size === 4 && [...M.profiles.values()].filter((p) => p.username.startsWith("new.person")).length === 1, [a.body, b.body]);
}

// ---------- links to existing logins ----------
{
  M = fresh();
  const cd1 = M.users.get("u-cd1")!;
  const r = await as("linked.cd@example.test");
  ok("a linked address signs in AS the existing login: same id, username and name", r.res.status === 200 && r.body.profile.id === "u-cd1" && r.body.profile.username === "corpdev1" && r.body.profile.displayName === "Corp Dev 1" && r.body.profile.role === "corpdev" && r.body.profile.email === "linked.cd@example.test", r.body);
  ok("... minted for that login's own address, no new user or profile, name unchanged", M.minted.join() === "u-cd1" && M.users.size === 3 && !M.writes.some((w) => ["create", "upsert", "update"].includes(w.op)) && M.profiles.get("u-cd1")!.display_name === "Corp Dev 1");
  ok("... and its first Cloudflare sign-in records the linked address", cd1.meta.dealdesk_email === "linked.cd@example.test" && cd1.meta.dealdesk_signon === "cloudflare");
  ok("... recorded once", (await as("linked.cd@example.test")).res.status === 200 && M.writes.filter((w) => w.op === "meta").length === 1);
  const switched = await as("new.cd@example.test", { envOver: { DEALDESK_CORPDEV_EMAILS: "new.cd@example.test", DEALDESK_LINKS: "new.cd@example.test=corpdev1" } });
  ok("a different address later linked to that login: refused plainly, naming the login", switched.res.status === 403 && switched.body.error === "link_other" && switched.body.message === MSG.linkOther("corpdev1") && cd1.meta.dealdesk_email === "linked.cd@example.test", switched.body);
  const shared = await as("linked.cd@example.test", { envOver: { DEALDESK_LINKS: "linked.cd@example.test=corpdev1, second.cd@example.test=corpdev1, linked.ceo@example.test=ceo" } });
  ok("one username linked from two addresses: refused, naming the username and no address", shared.res.status === 403 && shared.body.error === "link_shared" && shared.body.message.includes('"corpdev1"') && !/@/.test(shared.body.message));
  ok("... every linked address is refused while the value is wrong", (await as("linked.ceo@example.test", { envOver: { DEALDESK_LINKS: "linked.cd@example.test=corpdev1, second.cd@example.test=corpdev1, linked.ceo@example.test=ceo" } })).body.error === "link_shared");
  const c = await as("linked.ceo@example.test");
  ok("a link to the CEO login from the CEO list: the CEO login, read only", c.res.status === 200 && c.body.profile.id === "u-ceo" && c.body.profile.role === "ceo" && c.body.profile.displayName === "CEO");
  const before = { users: M.users.size, minted: M.minted.length };
  const lost = await as("lost@example.test");
  ok("a link to a username that doesn't exist: refused, saying which", lost.res.status === 403 && lost.body.error === "link_missing" && lost.body.message === MSG.linkMissing("corpdev9"), lost.body);
  const wrong = await as("wrongrole@example.test");
  ok("a link whose login's role contradicts the lists: refused, saying which login and both roles", wrong.res.status === 403 && wrong.body.error === "link_role" && wrong.body.message === 'Your address is linked to the deal desk login "corpdev2", which is a Corp Dev login, but the role lists make you CEO. Ask Corp Dev to correct DEALDESK_LINKS or the role lists.' && M.profiles.get("u-cd2")!.role === "corpdev" && !M.users.get("u-cd2")!.meta.dealdesk_email, wrong.body);
  ok("an address linked to two logins: refused", (await as("twice@example.test")).body.error === "link_twice");
  const bad = await as("bad@example.test", { envOver: { DEALDESK_CORPDEV_EMAILS: "bad@example.test" } });
  ok("a link to a username that can't exist: refused as missing", bad.res.status === 403 && bad.body.error === "link_missing" && bad.body.message.includes('"not a name"'));
  ok("refused links make no user and mint nothing", M.users.size === before.users && M.minted.length === before.minted);
  // a linked person taken off both lists: their login's access goes too, and comes back
  const off = await as("linked.cd@example.test", { envOver: OFF });
  ok("a linked address taken off both lists: refused, the linked login's profile deleted and the user banned", off.body.error === "no_login" && !M.profiles.has("u-cd1") && cd1.banned);
  const offOther = await as("new.cd@example.test", { envOver: { ...OFF, DEALDESK_LINKS: "new.cd@example.test=ceo" } });
  ok("an address linked to a login another address uses doesn't remove that login", offOther.body.error === "no_login" && M.profiles.has("u-ceo") && !M.users.get("u-ceo")!.banned);
  const backLinked = await as("linked.cd@example.test");
  ok("back on the list: the linked login comes back with the same id, username and name", backLinked.res.status === 200 && backLinked.body.profile.id === "u-cd1" && backLinked.body.profile.displayName === "Corp Dev 1" && JSON.stringify(M.profiles.get("u-cd1")) === JSON.stringify({ id: "u-cd1", username: "corpdev1", display_name: "Corp Dev 1", role: "corpdev" }) && !cd1.banned, backLinked.body);
  cd1.banned = false; M.users.delete("u-cd1");
  ok("a link to a login whose Supabase user is gone: refused as missing", (await as("linked.cd@example.test")).body.error === "link_missing");
}

// ---------- removal acts only on logins proven to be the address's own ----------
{
  M = fresh();
  const cd2 = M.users.get("u-cd2")!, before = JSON.stringify({ p: M.profiles.get("u-cd2"), meta: cd2.meta, banned: cd2.banned });
  const mistake = await as("mistake@example.test", { envOver: { ...OFF, DEALDESK_LINKS: "mistake@example.test=corpdev2" } });
  ok("a link that was never used: the off-list address gets the plain refusal and removes nothing", mistake.res.status === 403 && mistake.body.error === "no_login" && JSON.stringify({ p: M.profiles.get("u-cd2"), meta: cd2.meta, banned: cd2.banned }) === before && !M.writes.some((w) => w.op === "ban" || w.op === "delete"));
  // corpdev1 signed in under linked.cd; then a second address is linked to it too (a shared target)
  const cd1 = M.users.get("u-cd1")!;
  await as("linked.cd@example.test");
  const SHARED = "linked.cd@example.test=corpdev1, second.cd@example.test=corpdev1";
  const w0 = M.writes.length;
  const a = await as("second.cd@example.test", { envOver: { ...OFF, DEALDESK_LINKS: SHARED } });
  const b = await as("linked.cd@example.test", { envOver: { ...OFF, DEALDESK_LINKS: SHARED } });
  ok("a shared link target is never removed by either address (both get the plain refusal)", a.body.error === "no_login" && b.body.error === "no_login" && M.profiles.has("u-cd1") && !cd1.banned && cd1.meta.dealdesk_email === "linked.cd@example.test" && M.writes.length === w0);
  // the link and the lists taken away together: the recorded login still loses its access
  const gone = await as("linked.cd@example.test", { envOver: { ...OFF, DEALDESK_LINKS: "linked.ceo@example.test=ceo" } });
  ok("off both lists and out of the links at once: the linked login that recorded this address loses its access", gone.body.error === "no_login" && !M.profiles.has("u-cd1") && cd1.banned && (cd1.meta.dealdesk_profile as any)?.username === "corpdev1");
  ok("... and nothing else is touched", M.profiles.has("u-cd2") && M.profiles.has("u-ceo") && !M.users.get("u-ceo")!.banned);
  const back = await as("linked.cd@example.test");
  ok("put back on a list with the link restored: the same login returns, same id, username and name", back.res.status === 200 && back.body.profile.id === "u-cd1" && JSON.stringify(M.profiles.get("u-cd1")) === JSON.stringify({ id: "u-cd1", username: "corpdev1", display_name: "Corp Dev 1", role: "corpdev" }) && !cd1.banned, back.body);
}

// ---------- no login the function makes can be reached by email ----------
{
  ok("no user the function made holds a deliverable address: none equals any token's address, all are cf-...@deal-desk.local", made.length >= 4 && made.every((u) => !used.has(u.email) && /^cf-[0-9a-f]{56}@deal-desk\.local$/.test(u.email) && used.has(String(u.meta.dealdesk_email))), made.map((u) => u.email));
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
  ok("with both role lists empty: not set up yet, 503, nothing minted, nobody removed", nolists.res.status === 503 && nolists.body.error === "not_configured" && !M.writes.some((w) => w.op === "ban"));
  ok("outside Supabase (no store): not set up yet", (await call(post({ "Cf-Access-Jwt-Assertion": good }), { store: null })).res.status === 503);
  const lookup = await call(post({ "Cf-Access-Jwt-Assertion": await token({ claims: { aud: [LOOKUP_AUD] } }) }));
  ok("the lookup site's token: 401 and the plain message, nobody removed", lookup.res.status === 401 && lookup.body.error === "signin" && lookup.body.message === MSG.signin);
  const forged = await call(post({ "Cf-Access-Jwt-Assertion": await token({ pair: await newPair() }) }), { envOver: OFF });
  ok("an invalid token for someone on neither list removes nothing", forged.res.status === 401 && !M.writes.some((w) => w.op === "ban" || w.op === "delete"));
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
  ok("the log says the outcome and role", ["signin: ok (corpdev, new login)", "signin: ok (corpdev, linked)", "signin: ok (ceo, existing, role corpdev to ceo)", "signin: refused (on neither list, no login)", "signin: refused (on neither list, access removed)", "signin: ok (corpdev, access back)", "signin: ok (corpdev, linked, access back)", "signin: refused (on both lists)", "signin: refused (link role corpdev, lists ceo)", "signin: refused (rate limit)", "signin: refused (audience)", "signin: refused (non-ASCII address)", "signin: refused (login not made by sign-on, ceo)"].every((l) => lines.includes(l)), lines);
  ok("the log never holds an address, a token, a username or the error's own text", !lines.some((l) => /@|eyJ|access-|SECRET|corpdev1|corpdev9|jane/.test(l)), lines.filter((l) => /@|eyJ|access-|SECRET|corpdev1|corpdev9|jane/.test(l)));
}

// ---------- the real store: the calls supabase-js 2.117.2 makes, against a stand-in for Supabase Auth and the database ----------
{
  const calls: { method: string; path: string; auth: string; body: any; prefer: string }[] = [];
  const users = new Map<string, { id: string; email: string; app_metadata: Record<string, unknown>; banned: boolean }>();
  const profiles = new Map<string, any>();
  const CD1 = "00000000-0000-4000-8000-0000000000c1";
  users.set(CD1, { id: CD1, email: "corpdev1@deal-desk.local", app_metadata: { provider: "email" }, banned: false });
  profiles.set(CD1, { id: CD1, username: "corpdev1", display_name: "Corp Dev 1", role: "corpdev" });
  const fake = (async (input: Request | URL | string, init?: RequestInit) => {
    const r = input instanceof Request ? input : new Request(String(input), init);
    const u = new URL(r.url);
    if (u.host === TEAM) return certFetch(r.url);
    if (u.host !== "made-up-ref.supabase.co") throw new Error("unexpected fetch " + r.url);
    const body = r.method === "GET" || r.method === "HEAD" ? null : await r.text().then((t) => (t ? JSON.parse(t) : null));
    calls.push({ method: r.method, path: u.pathname + u.search, auth: r.headers.get("authorization") ?? "", body, prefer: r.headers.get("prefer") ?? "" });
    const j = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
    const user = (x: { id: string; email: string; app_metadata: Record<string, unknown>; banned: boolean }) => ({ id: x.id, aud: "authenticated", role: "authenticated", email: x.email, app_metadata: x.app_metadata, user_metadata: {}, banned_until: x.banned ? "2126-01-01T00:00:00Z" : null });
    if (u.pathname === "/auth/v1/admin/users" && r.method === "GET") {
      const page = +(u.searchParams.get("page") ?? 1), per = +(u.searchParams.get("per_page") ?? 50);
      return j({ users: [...users.values()].slice((page - 1) * per, page * per).map(user), aud: "authenticated" });
    }
    if (u.pathname === "/auth/v1/admin/users" && r.method === "POST") {
      if ([...users.values()].some((x) => x.email === body.email)) return j({ code: 422, error_code: "email_exists", msg: "A user with this email address has already been registered" }, 422);
      const id = `00000000-0000-4000-8000-${String(users.size + 1).padStart(12, "0")}`; users.set(id, { id, email: body.email, app_metadata: { provider: "email", ...(body.app_metadata ?? {}) }, banned: false }); return j(user(users.get(id)!));
    }
    const m = u.pathname.match(/^\/auth\/v1\/admin\/users\/([^/]+)$/);
    if (m && r.method === "GET") { const x = users.get(m[1]); return x ? j(user(x)) : j({ code: 404, error_code: "user_not_found", msg: "User not found" }, 404); }
    if (m && r.method === "PUT") {
      const x = users.get(m[1])!;
      for (const [k, v] of Object.entries(body.app_metadata ?? {})) { if (v === null) delete x.app_metadata[k]; else x.app_metadata[k] = v; }
      if (body.ban_duration) x.banned = body.ban_duration !== "none";
      return j(user(x));
    }
    if (u.pathname === "/auth/v1/admin/generate_link") {
      const x = [...users.values()].find((y) => y.email === body.email);
      if (!x) return j({ code: 404, error_code: "user_not_found", msg: "User not found" }, 404);
      return j({ ...user(x), action_link: "https://made-up-ref.supabase.co/auth/v1/verify?token=made-up", email_otp: "000000", hashed_token: "hash-" + x.id, redirect_to: "", verification_type: "magiclink" });
    }
    if (u.pathname === "/auth/v1/verify") {
      const id = String(body.token_hash).replace(/^hash-/, "");
      if (users.get(id)!.banned) return j({ code: 403, error_code: "user_banned", msg: "User is banned" }, 403);
      return j({ access_token: "access-" + id, token_type: "bearer", expires_in: 3600, expires_at: SEC + 3600, refresh_token: "refresh-SECRET", user: user(users.get(id)!) });
    }
    if (u.pathname === "/rest/v1/profiles") {
      const filt = [...u.searchParams.entries()].find(([k]) => k === "id" || k === "username");
      const match = (p: any) => !filt || p[filt[0]] === filt[1].replace(/^eq\./, "");
      if (r.method === "GET") {
        const row = [...profiles.values()].find(match);
        const single = r.headers.get("accept")?.includes("vnd.pgrst.object");
        return row ? j(single ? row : [row]) : (single ? j({ code: "PGRST116", message: "0 rows" }, 406) : j([]));
      }
      if (r.method === "POST") { profiles.set(body.id, { ...(profiles.get(body.id) ?? {}), ...body }); return new Response(null, { status: 201 }); }
      if (r.method === "PATCH") { const p = [...profiles.values()].find(match); Object.assign(p, body); return new Response(null, { status: 204 }); }
      if (r.method === "DELETE") { for (const p of [...profiles.values()].filter(match)) profiles.delete(p.id); return new Response(null, { status: 204 }); }
    }
    return j({ message: "no stand-in for " + r.method + " " + u.pathname }, 404);
  }) as unknown as typeof fetch;
  const real = supabaseSigninStore(env({ SUPABASE_URL: "https://made-up-ref.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-key-made-up" }), fake, () => clock.now)!;
  ok("the real store needs Supabase's own address and service key", supabaseSigninStore(env({}), fake) === null && !!real);
  const deps = (over: Record<string, string> = {}) => ({ env: env({ ...ENV, ...over }), store: real, keys: keyStore(), now: clock.now, limit: new RateLimit() });
  ok("(a refused token makes no call to Supabase)", (await signIn(null, deps())).status === 401 && calls.length === 0);
  ok("(someone on both lists makes no call to Supabase)", (await signIn(await token({ email: "both@example.test" }), deps())).status === 403 && calls.length === 0);
  const ok1 = await signIn(await token(), deps());
  const cfJane = await cfAddress("jane@example.test", env(ENV));
  const create = calls.find((c) => c.path === "/auth/v1/admin/users" && c.method === "POST");
  ok("real store: creates the user confirmed, at the cf- address, with a long random password and the real address only in app_metadata", ok1.status === 200 && create?.body.email === cfJane && create?.body.email_confirm === true && typeof create?.body.password === "string" && create.body.password.length >= 60 && create.body.app_metadata.dealdesk_email === "jane@example.test" && create.body.app_metadata.dealdesk_signon === "cloudflare" && !JSON.stringify(create.body.user_metadata ?? {}).includes("@"), { ok1, create });
  const gen = calls.find((c) => c.path === "/auth/v1/admin/generate_link"), ver = calls.find((c) => c.path.startsWith("/auth/v1/verify"));
  ok("real store: an admin magic link is generated for the cf- address (this call sends no email) and its hash verified", gen?.body.type === "magiclink" && gen?.body.email === cfJane && ver?.body.type === "email" && /^hash-/.test(ver?.body.token_hash), { gen, ver });
  ok("real store: the session is the verified one, without its refresh token", typeof ok1.body.accessToken === "string" && ok1.body.expiresAt === SEC + 3600 && !JSON.stringify(ok1).includes("refresh"));
  const after = calls.slice(calls.indexOf(ver!) + 1);
  ok("real store: database calls after verifying still use the service key, not the person's session", after.length > 0 && after.every((c) => c.auth === "Bearer service-key-made-up"), after.map((c) => [c.path, c.auth]));
  const janeId = (ok1.body.profile as any).id;
  const upsert = calls.find((c) => c.path.startsWith("/rest/v1/profiles") && c.method === "POST");
  ok("real store: the profile is an upsert on id with exactly the logins script's fields", JSON.stringify(profiles.get(janeId)) === JSON.stringify({ id: janeId, username: "jane", display_name: "Jane", role: "corpdev" }) && /on_conflict=id/.test(upsert?.path ?? "") && /merge-duplicates/.test(upsert?.prefer ?? ""), upsert);
  ok("real store: no Supabase user holds the token's address", ![...users.values()].some((x) => x.email === "jane@example.test"));
  calls.length = 0;
  const ok2 = await signIn(await token(), deps({ DEALDESK_CORPDEV_EMAILS: "", DEALDESK_CEO_EMAILS: "jane@example.test" }));
  const patch = calls.find((c) => c.method === "PATCH");
  ok("real store: an existing login is found by its cf- address, not made again; a role change is a PATCH of role only", ok2.status === 200 && users.size === 2 && (ok2.body.profile as any).role === "ceo" && JSON.stringify(patch?.body) === '{"role":"ceo"}' && !calls.some((c) => c.path === "/auth/v1/admin/users" && c.method === "POST"), { ok2, calls: calls.map((c) => c.method + " " + c.path) });
  calls.length = 0;
  const removed = await signIn(await token(), deps({ DEALDESK_CORPDEV_EMAILS: "boss.cd@example.test", DEALDESK_CEO_EMAILS: "boss@example.test" }));
  const del = calls.find((c) => c.method === "DELETE"), ban = calls.find((c) => c.method === "PUT" && c.body.ban_duration);
  ok("real store: off both lists, the profile row is DELETEd and the user banned (ban_duration), with the profile kept in app_metadata", removed.status === 403 && !profiles.has(janeId) && del?.path.includes(`id=eq.${janeId}`) && ban?.body.ban_duration === "876000h" && users.get(janeId)!.banned && (users.get(janeId)!.app_metadata.dealdesk_profile as any)?.username === "jane", calls.map((c) => [c.method, c.path, c.body]));
  calls.length = 0;
  const back = await signIn(await token(), deps());
  ok("real store: back on a list, unbanned (ban_duration none) before minting, the same id, username and name", back.status === 200 && (back.body.profile as any).id === janeId && JSON.stringify(profiles.get(janeId)) === JSON.stringify({ id: janeId, username: "jane", display_name: "Jane", role: "corpdev" }) && !users.get(janeId)!.banned && calls.findIndex((c) => c.body?.ban_duration === "none") < calls.findIndex((c) => c.path === "/auth/v1/admin/generate_link") && !("dealdesk_removed" in users.get(janeId)!.app_metadata), calls.map((c) => [c.method, c.path]));
  calls.length = 0;
  const linked = await signIn(await token({ email: "linked.cd@example.test" }), deps());
  const gen2 = calls.find((c) => c.path === "/auth/v1/admin/generate_link");
  ok("real store: a linked address mints a session for the existing login's own address, and creates no user", linked.status === 200 && (linked.body.profile as any).id === CD1 && (linked.body.profile as any).displayName === "Corp Dev 1" && gen2?.body.email === "corpdev1@deal-desk.local" && !calls.some((c) => c.path === "/auth/v1/admin/users" && c.method === "POST") && !calls.some((c) => c.path.startsWith("/rest/") && c.method !== "GET"), { linked, calls: calls.map((c) => c.method + " " + c.path) });
  ok("real store: the linked address is recorded in app_metadata once", users.get(CD1)!.app_metadata.dealdesk_email === "linked.cd@example.test" && users.get(CD1)!.app_metadata.dealdesk_signon === "cloudflare" && calls.filter((c) => c.method === "PUT").length === 1);
  const other = await signIn(await token({ email: "new.cd@example.test" }), deps({ DEALDESK_CORPDEV_EMAILS: "new.cd@example.test", DEALDESK_LINKS: "new.cd@example.test=corpdev1" }));
  ok("real store: another address for that login is refused", other.status === 403 && other.body.error === "link_other");
  const lostLink = await signIn(await token({ email: "lost@example.test" }), deps());
  ok("real store: a link to a missing username is refused", lostLink.status === 403 && lostLink.body.error === "link_missing");
}

// ---------- no real values in the function ----------
{
  const src = await Deno.readTextFile(new URL("../../supabase/functions/signin/core.ts", import.meta.url)) + await Deno.readTextFile(new URL("../../supabase/functions/signin/index.ts", import.meta.url));
  ok("the function holds no address, team, key or audience of its own", !/[a-z0-9-]+\.supabase\.co\b|sb_(publishable|secret)_[A-Za-z0-9]|eyJ[A-Za-z0-9]/.test(src) && ![...src.matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/g)].some((m) => !/example/.test(m[0])), [...src.matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/g)].map((m) => m[0]));
}

console.log(`${pass} passed, ${fail} failed`);
if (fail) Deno.exit(1);
