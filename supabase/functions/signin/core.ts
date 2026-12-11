// Cloudflare sign-on for the deal desk: the checks and decisions behind the signin function (index.ts).
// Ported from the team's lookup site (its snl-signin function and _shared/access.ts), with this site's two roles and
// links to existing logins. Pure code behind small interfaces, so tests can run it with stand-ins.
//
// The site is served by a Cloudflare Worker (worker/index.js) behind Cloudflare Access. Access adds a signed token,
// the header Cf-Access-Jwt-Assertion, to every request it lets through; the Worker passes that token on here. This
// code checks the token again, itself, against the Cloudflare team's public keys (it never trusts the Worker),
// decides the role from two lists, finds the person's login (a linked existing login, or one made from the address)
// and mints a short Supabase session. Only the access token goes back: never the refresh token, so someone removed
// in Cloudflare cannot keep renewing their Supabase session.
//
// Settings (supabase secrets set ...):
//   CF_ACCESS_TEAM_DOMAIN     the team domain, <team>.cloudflareaccess.com (with or without https://)
//   CF_ACCESS_AUD             the deal desk Access application's Audience (AUD) tag; several may be comma-separated
//   DEALDESK_CORPDEV_EMAILS   addresses that sign in as Corp Dev (can edit), comma-separated, any letter case
//   DEALDESK_CEO_EMAILS       addresses that sign in as the CEO (read only), comma-separated
//   DEALDESK_LINKS            optional: address=username pairs, comma-separated, so a person signs in AS an existing
//                             login (same id, same name, same past work), e.g. jane@yourco.example=corpdev1
//   USERNAME_DOMAIN           optional, the same as for scripts/logins.mjs (default deal-desk.local): the domain of the
//                             sign-in addresses Supabase holds for logins this function makes (below)
// The role follows the two lists at every sign-in, up and down. An address on both lists, or on neither, is refused:
// this site has no reader role. A valid sign-in by someone on neither list also takes away the access of the login
// they had (its profile row is removed, so row-level security refuses everything at once, and the Supabase user is
// banned); being put back on a list brings the same login back. Without the first two settings, or with both lists
// empty, nothing is minted and the answer says sign-in isn't set up yet.
//
// Logins this function makes are never reachable by email: Supabase holds them under cf-<SHA-256 of the address>@
// USERNAME_DOMAIN, which no mailbox receives, so nobody can get a session for them from Supabase Auth directly (a
// one-time code, a magic link or a password reset). The person's real address is kept only in the user's app_metadata
// (dealdesk_email), which only the service key can write.
//
// What Cloudflare documents (as the lookup site found it, 18 Nov 2026): the token is RS256, signed with keys published
// at https://<team>.cloudflareaccess.com/cdn-cgi/access/certs (two keys, rotated every 6 weeks); iss is
// https://<team>.cloudflareaccess.com, aud a list holding the application's AUD tag, email the address the identity
// provider verified; a service token has no email.

export type Env = (k: string) => string | undefined;
export type AccessSettings = { team: string; auds: string[] };
export type Role = "corpdev" | "ceo";
export const ROLE_NAME: Record<Role, string> = { corpdev: "Corp Dev", ceo: "CEO" };

/** The team domain as a bare host name, or null when it isn't one. */
export function teamHost(v: string | undefined | null): string | null {
  // Forgiving about how it was pasted, the same way as the Worker: quotes round it, https://, a whole sign-in
  // address (the host is kept), or the team name alone (".cloudflareaccess.com" is added).
  let s = String(v ?? "").trim().replace(/^["'`]+|["'`]+$/g, "").trim().toLowerCase();
  s = s.replace(/^https:\/\//, "").replace(/[\/?#].*$/, "");
  if (/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(s)) s += ".cloudflareaccess.com";
  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(s) ? s : null;
}

/** The two Access settings, or null when either is missing: then nothing is minted. */
export function accessSettings(env: Env): AccessSettings | null {
  const team = teamHost(env("CF_ACCESS_TEAM_DOMAIN"));
  const auds = String(env("CF_ACCESS_AUD") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return team && auds.length ? { team, auds } : null;
}

const EMAIL = /^[^\s@",;<>]+@[^\s@",;<>]+\.[^\s@",;<>]+$/;
export const cleanEmail = (v: unknown): string | null => {
  if (typeof v !== "string") return null;
  const e = v.trim().toLowerCase();
  return e.length <= 254 && EMAIL.test(e) ? e : null;
};

/** Any character outside ASCII. Addresses holding one are refused before they are compared or lower-cased, so no
    Unicode case or look-alike rule can make two different addresses match. */
export const NON_ASCII = /[^\x00-\x7f]/;
/** A list of addresses, lower-cased, blanks dropped. An entry with a non-ASCII character is dropped (it can never
    match). An empty or missing setting is an empty list. */
export function emailList(setting: string | undefined): Set<string> {
  return new Set(String(setting ?? "").split(/[,;\n]/).filter((s) => !NON_ASCII.test(s)).map((s) => s.trim().toLowerCase()).filter(Boolean));
}

/** The role the lists give this address: "both" when it is on both lists (refused), null when it is on neither. */
export function roleFor(email: string, env: Env): Role | "both" | null {
  if (NON_ASCII.test(email)) return null;
  const e = email.trim().toLowerCase();
  const cd = emailList(env("DEALDESK_CORPDEV_EMAILS")).has(e), ceo = emailList(env("DEALDESK_CEO_EMAILS")).has(e);
  return cd && ceo ? "both" : cd ? "corpdev" : ceo ? "ceo" : null;
}

/** The sign-in address Supabase holds for a login this function makes: cf-<SHA-256 of the lower-cased address, hex>
    @USERNAME_DOMAIN. Found again from the address alone, and no mailbox receives it. The hash is cut to 56 hex digits
    (224 bits) because the part before the @ may be at most 64 characters. */
export async function cfAddress(email: string, env: Env): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(email.trim().toLowerCase()));
  const hex = [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `cf-${hex.slice(0, 56)}@${String(env("USERNAME_DOMAIN") ?? "").trim().toLowerCase() || "deal-desk.local"}`;
}
export const listsEmpty = (env: Env) => !emailList(env("DEALDESK_CORPDEV_EMAILS")).size && !emailList(env("DEALDESK_CEO_EMAILS")).size;

export const USERNAME = /^[a-z0-9._-]{2,40}$/;   // as the profiles table and scripts/logins.mjs require
export type Link = { username: string } | { twice: true };
/** DEALDESK_LINKS: address=username pairs. An address listed twice is kept as "twice" and refused, never guessed.
    A pair without an address on the left is ignored; the username is kept as written (lower-cased) and checked
    against the profiles table when it is used, so a mistake is refused by name. */
export function parseLinks(setting: string | undefined): Map<string, Link> {
  const out = new Map<string, Link>();
  for (const part of String(setting ?? "").split(/[,;\n]/)) {
    const i = part.indexOf("=");
    if (i < 0 || NON_ASCII.test(part)) continue;
    const email = cleanEmail(part.slice(0, i)), username = part.slice(i + 1).trim().toLowerCase();
    if (!email || !username) continue;
    const had = out.get(email);
    if (had && !("twice" in had) && had.username === username) continue;
    out.set(email, had ? { twice: true } : { username });
  }
  return out;
}

/** Usernames that DEALDESK_LINKS names for more than one address. While there is one, no linked address can sign
    in: one login is one person. */
export function sharedLinkTargets(setting: string | undefined): string[] {
  const by = new Map<string, Set<string>>();
  for (const [email, link] of parseLinks(setting)) if (!("twice" in link)) by.set(link.username, (by.get(link.username) ?? new Set()).add(email));
  return [...by].filter(([, e]) => e.size > 1).map(([u]) => u).sort();
}

/** "jane.doe+x@example.test" -> "Jane Doe": a readable name for a new login. */
export function displayNameFrom(email: string): string {
  const local = email.split("@")[0].replace(/\+.*$/, "");
  const words = local.split(/[._-]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1));
  return (words.join(" ") || local || email).slice(0, 80);
}

/** A username that fits the profiles table (2 to 40 of a-z 0-9 . _ -): the part of the address before the @. */
export function usernameBase(email: string): string {
  let u = email.split("@")[0].replace(/\+.*$/, "").toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/-{2,}/g, "-").replace(/^[-.]+|[-.]+$/g, "");
  u = u.slice(0, 36).replace(/[-.]+$/, "");
  return u.length >= 2 ? u : (u + "-user").replace(/^-/, "");
}

// ---------- the Access token (the lookup site's checks, unchanged) ----------

export type Jwk = { kid?: string; kty?: string; n?: string; e?: string; alg?: string; use?: string };
type KeyAnswer = { key: Jwk } | { missing: true } | { unavailable: true };

/** Cloudflare's public keys, kept for an hour and fetched again when a token names a key not seen yet (rotation),
    at most every 10 seconds. One store serves every request of a running function. */
export class KeyStore {
  private keys: Jwk[] | null = null;
  private at = 0;
  private team = "";
  fetches = 0;
  constructor(private fetchFn: typeof fetch, private now: () => number = Date.now) {}

  private async load(team: string): Promise<boolean> {
    this.fetches++;
    try {
      const signal = typeof AbortSignal !== "undefined" && "timeout" in AbortSignal ? AbortSignal.timeout(5000) : undefined;
      const r = await this.fetchFn(`https://${team}/cdn-cgi/access/certs`, { signal });
      if (!r.ok) return false;
      const body = await r.json();
      const keys = Array.isArray(body?.keys) ? body.keys.filter((k: Jwk) => k && typeof k === "object" && typeof k.kid === "string" && k.kty === "RSA" && typeof k.n === "string" && typeof k.e === "string") : null;
      if (!keys) return false;
      this.keys = keys; this.at = this.now(); this.team = team;
      return true;
    } catch { return false; }
  }

  async find(team: string, kid: string): Promise<KeyAnswer> {
    if (this.team !== team) { this.keys = null; this.at = 0; }
    if (!this.keys || this.now() - this.at > 3600_000) {
      if (!(await this.load(team))) return { unavailable: true };
    }
    let key = this.keys!.find((k) => k.kid === kid);
    // A key id not seen yet: Cloudflare may have rotated its keys. Ask again, at most every 10 seconds.
    if (!key && this.now() - this.at > 10_000) {
      if (!(await this.load(team))) return { unavailable: true };
      key = this.keys!.find((k) => k.kid === kid);
    }
    return key ? { key } : { missing: true };
  }
}

export type Refusal = "missing" | "malformed" | "algorithm" | "issuer" | "audience" | "expired" | "early" | "key" | "signature" | "no_email" | "non_ascii" | "keys_unavailable";
export type Checked = { ok: true; email: string; sub: string; exp: number } | { ok: false; why: Refusal };

function b64url(s: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]*$/.test(s) || s.length % 4 === 1) return null;
  try { return Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0)); }
  catch { return null; }
}
function jsonPart(s: string): Record<string, unknown> | null {
  const bytes = b64url(s);
  if (!bytes) return null;
  try { const v = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); return v && typeof v === "object" && !Array.isArray(v) ? v : null; }
  catch { return null; }
}

/** Checks a Cloudflare Access application token: RS256 only, signed by one of the team's keys, issued by the
    team, for one of the expected audiences, inside its time window, and carrying a verified email. */
export async function checkAccessToken(token: string | null | undefined, settings: AccessSettings, keys: KeyStore, nowMs: number): Promise<Checked> {
  if (!token) return { ok: false, why: "missing" };
  if (token.length > 16_384) return { ok: false, why: "malformed" };
  const part = token.split(".");
  if (part.length !== 3 || !part[2]) return { ok: false, why: "malformed" };
  const head = jsonPart(part[0]), claims = jsonPart(part[1]), sig = b64url(part[2]);
  if (!head || !claims || !sig || !sig.length) return { ok: false, why: "malformed" };
  if (head.alg !== "RS256") return { ok: false, why: "algorithm" };
  if (typeof head.kid !== "string" || !head.kid) return { ok: false, why: "malformed" };
  if (claims.iss !== `https://${settings.team}`) return { ok: false, why: "issuer" };
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!aud.some((a) => typeof a === "string" && settings.auds.includes(a))) return { ok: false, why: "audience" };
  const now = nowMs / 1000;
  if (typeof claims.exp !== "number" || !(claims.exp > now)) return { ok: false, why: "expired" };
  if (claims.nbf !== undefined && (typeof claims.nbf !== "number" || claims.nbf > now + 30)) return { ok: false, why: "early" };
  const found = await keys.find(settings.team, head.kid);
  if ("unavailable" in found) return { ok: false, why: "keys_unavailable" };
  if ("missing" in found) return { ok: false, why: "key" };
  let good = false;
  try {
    const { kty, n, e } = found.key;
    const key = await crypto.subtle.importKey("jwk", { kty, n, e, ext: true } as JsonWebKey, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    good = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, sig, new TextEncoder().encode(part[0] + "." + part[1]));
  } catch { good = false; }
  if (!good) return { ok: false, why: "signature" };
  if (typeof claims.email === "string" && NON_ASCII.test(claims.email)) return { ok: false, why: "non_ascii" };
  const email = cleanEmail(claims.email);
  if (!email) return { ok: false, why: "no_email" };
  return { ok: true, email, sub: typeof claims.sub === "string" ? claims.sub : "", exp: claims.exp };
}

// ---------- rate limit ----------

/** Sessions minted per address, counted in this running function: at most `max` in `windowMs`. A page asks on
    load and about once an hour, so the limit only stops a loop or someone replaying a captured token in bulk. */
export class RateLimit {
  private hits = new Map<string, number[]>();
  constructor(public max = 20, public windowMs = 10 * 60_000) {}
  /** true when this call may go ahead (and counts it). */
  take(key: string, now: number): boolean {
    if (this.hits.size > 5000) this.hits.clear();
    const list = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (list.length >= this.max) { this.hits.set(key, list); return false; }
    list.push(now); this.hits.set(key, list);
    return true;
  }
}

// ---------- the Supabase side ----------

/** A row of public.profiles, as scripts/logins.mjs writes it. */
export type Profile = { id: string; username: string; display_name: string; role: string };
/** What this function keeps in a Supabase user's app_metadata (only the service key can write it):
    dealdesk_signon "cloudflare" and dealdesk_email, the address that signs in as this login (set when the function
    makes the login, or at a linked login's first Cloudflare sign-in); dealdesk_signon_first, when; and, while the
    login's access is removed, dealdesk_removed with the profile it had (dealdesk_profile), to put it back. */
export type Meta = {
  dealdesk_signon?: string; dealdesk_email?: string; dealdesk_signon_first?: string;
  dealdesk_removed?: boolean | null; dealdesk_profile?: { username: string; display_name: string; role: string } | null;
  [k: string]: unknown;
};
export type AuthUser = { id: string; email: string; meta: Meta };
/** What minting gives back. A refresh token is never part of it. */
export type Minted = { userId: string; accessToken: string; expiresAt: number };

/** Everything sign-on needs from Supabase, behind one small interface so tests can use a stand-in. */
export interface SigninStore {
  /** The Supabase user with this sign-in address, or null. */
  findUser(authEmail: string): Promise<AuthUser | null>;
  /** The Supabase users this function marked as signing in through Cloudflare with this very address
      (app_metadata dealdesk_signon "cloudflare" and dealdesk_email equal to it): its own cf- login, or a linked login
      that recorded it at its first Cloudflare sign-in. Normally one. */
  findRecorded(email: string): Promise<AuthUser[]>;
  /** The Supabase user whose saved profile (dealdesk_profile, kept while its access is removed) has this username. */
  findRemoved(username: string): Promise<AuthUser | null>;
  userById(id: string): Promise<AuthUser | null>;
  /** Creates a confirmed user with this sign-in address, a long random password nobody knows and this app_metadata.
      Answers null when a user with the address already exists (two first sign-ins at once). */
  createUser(authEmail: string, meta: Meta): Promise<AuthUser | null>;
  /** A real Supabase session for the user with this sign-in address, made without sending any email. */
  mint(authEmail: string): Promise<Minted>;
  profile(id: string): Promise<Profile | null>;
  profileByUsername(username: string): Promise<Profile | null>;
  /** The id of the profile that has this username, or null. */
  usernameOwner(username: string): Promise<string | null>;
  /** Writes the profile row {id, username, display_name, role} (an upsert on id, so two first sign-ins at once agree). */
  saveProfile(p: Profile): Promise<void>;
  /** The role only: update {role} on the row with this id. */
  setRole(id: string, role: Role): Promise<void>;
  deleteProfile(id: string): Promise<void>;
  /** Merges these keys into the user's app_metadata (null removes a key). */
  setMeta(id: string, patch: Meta): Promise<void>;
  /** Banned: no password, code, link or refresh works for the user until unbanned. */
  ban(id: string): Promise<void>;
  unban(id: string): Promise<void>;
}

export type SigninResult = { status: number; body: Record<string, unknown>; log: string };

export const MSG = {
  notSetUp: "Cloudflare let you in, but sign-in isn't set up on Supabase yet. Ask Corp Dev to finish the set-up (README, Cloudflare sign-on).",
  signin: "Your Cloudflare sign-in couldn't be confirmed. Reload the page to sign in again.",
  noEmail: "This Cloudflare sign-in has no email address, so it can't be used here. Sign in with your email address.",
  nonAscii: "Your Cloudflare sign-in's email address has characters the deal desk doesn't accept. Ask Corp Dev.",
  keys: "Cloudflare's sign-in check couldn't be reached. Try again in a minute.",
  noLogin: "You're signed in to Cloudflare, but you don't have a deal desk login. Ask Corp Dev.",
  both: "Your address is on both the Corp Dev and the CEO list, so the deal desk can't tell which role you have. Ask Corp Dev to take it off one of the lists.",
  linkTwice: "Your address is linked to more than one deal desk login in DEALDESK_LINKS, so you can't be signed in. Ask Corp Dev to keep one link for your address.",
  linkShared: (u: string) => `DEALDESK_LINKS links more than one address to the deal desk login "${u}", so no linked address can sign in until that's fixed. Ask Corp Dev to keep one address for each login.`,
  linkMissing: (u: string) => `Your address is linked to the deal desk login "${u}", but there is no login with that username. Ask Corp Dev to correct DEALDESK_LINKS.`,
  linkRole: (u: string, has: string, lists: Role) => `Your address is linked to the deal desk login "${u}", which is a ${ROLE_NAME[has as Role] ?? has} login, but the role lists make you ${ROLE_NAME[lists]}. Ask Corp Dev to correct DEALDESK_LINKS or the role lists.`,
  linkOther: (u: string) => `The deal desk login "${u}" already signs in through Cloudflare with another address, so yours can't use it. Ask Corp Dev: they can clear its link (npm run logins -- unlink ${u}).`,
  notOurs: "Your address matches a deal desk login that wasn't made by Cloudflare sign-on, so you can't be signed in as it. Ask Corp Dev to link your address to that login (DEALDESK_LINKS) instead.",
  busy: "Too many sign-ins from your address in the last few minutes. Wait a few minutes and reload the page.",
  server: "Your session couldn't be started. Try again in a minute. If it keeps happening, tell Corp Dev.",
};

async function pickUsername(store: SigninStore, email: string, id: string): Promise<string> {
  const base = usernameBase(email);
  for (let i = 1; i < 100; i++) {
    const name = i === 1 ? base : `${base.slice(0, 36)}-${i}`;
    const owner = await store.usernameOwner(name);
    if (!owner || owner === id) return name;
  }
  return `${base.slice(0, 27)}-${id.replace(/[^a-z0-9]/gi, "").slice(0, 12).toLowerCase()}`;
}

const fail = (status: number, error: string, message: string, log: string): SigninResult => ({ status, body: { error, message }, log });
const nowIso = (ms: number) => new Date(ms).toISOString();

/** A login whose access was removed: unbanned, and its profile put back as it was (same id, username and name),
    with the role the lists give now. */
async function restore(store: SigninStore, u: AuthUser, role: Role): Promise<void> {
  const saved = u.meta.dealdesk_profile;
  await store.unban(u.id);
  if (saved && !(await store.profile(u.id))) await store.saveProfile({ id: u.id, username: saved.username, display_name: saved.display_name, role });
  await store.setMeta(u.id, { dealdesk_removed: null, dealdesk_profile: null });
}

/** Someone with a valid sign-in is on neither list: the logins proven to be theirs lose their access now. Proven
    means recorded: a login this function marked with this very address (its own cf- login, or a linked login whose
    first Cloudflare sign-in was with it), whatever DEALDESK_LINKS says today. A link never used removes nothing, and
    a login whose username is linked from several addresses is never removed by any of them. Each profile is kept in
    app_metadata, then the profiles row is deleted (app_role() gives nothing, so row-level security refuses every read
    and write at once, whatever token, password or session they still hold) and the Supabase user is banned. */
async function removeAccess(store: SigninStore, email: string, env: Env): Promise<string> {
  const shared = new Set(sharedLinkTargets(env("DEALDESK_LINKS")));
  const users = (await store.findRecorded(email)).filter((u) => u.meta.dealdesk_signon === "cloudflare" && u.meta.dealdesk_email === email);
  let removed = 0;
  for (const user of users) {
    const p = await store.profile(user.id);
    const username = p?.username ?? user.meta.dealdesk_profile?.username;
    if (username && shared.has(username)) continue;
    if (p) await store.setMeta(user.id, { dealdesk_removed: true, dealdesk_profile: { username: p.username, display_name: p.display_name, role: p.role } });
    else await store.setMeta(user.id, { dealdesk_removed: true });
    if (p) await store.deleteProfile(user.id);
    await store.ban(user.id);
    removed++;
  }
  return removed ? "access removed" : "no login";
}

/** The whole sign-in: check the token, decide the role, find the login (linked or the address's own), keep the
    profile, mint the session. log: one line for the function's log, with the outcome and role, never the address,
    the token or a username. */
export async function signIn(token: string | null, deps: { env: Env; store: SigninStore | null; keys: KeyStore; now: number; limit: RateLimit }): Promise<SigninResult> {
  const { env, store } = deps;
  const settings = accessSettings(env);
  if (!settings || !store) return fail(503, "not_configured", MSG.notSetUp, "refused (not set up)");
  if (listsEmpty(env)) return fail(503, "not_configured", MSG.notSetUp, "refused (no role lists)");
  const checked = await checkAccessToken(token, settings, deps.keys, deps.now);
  if (!checked.ok) {
    if (checked.why === "keys_unavailable") return fail(503, "unavailable", MSG.keys, "refused (keys_unavailable)");
    if (checked.why === "no_email") return fail(403, "no_email", MSG.noEmail, "refused (no_email)");
    if (checked.why === "non_ascii") return fail(403, "bad_address", MSG.nonAscii, "refused (non-ASCII address)");
    return fail(401, "signin", MSG.signin, `refused (${checked.why})`);
  }
  const email = checked.email;
  if (!deps.limit.take(email, deps.now)) return fail(429, "busy", MSG.busy, "refused (rate limit)");
  const role = roleFor(email, env);
  if (role === "both") return fail(403, "on_both", MSG.both, "refused (on both lists)");

  try {
    if (!role) {
      const done = await removeAccess(store, email, env);
      return fail(403, "no_login", MSG.noLogin, `refused (on neither list, ${done})`);
    }
    const link = parseLinks(env("DEALDESK_LINKS")).get(email);
    let profile: Profile, minted: Minted, how: string;
    if (link) {
      if ("twice" in link) return fail(403, "link_twice", MSG.linkTwice, `refused (linked twice, ${role})`);
      const shared = sharedLinkTargets(env("DEALDESK_LINKS"));
      if (shared.length) return fail(403, "link_shared", MSG.linkShared(shared[0]), `refused (one login linked to several addresses, ${role})`);
      // Signs in AS the existing login: same id, same profile, name unchanged. Its role must already agree, and only
      // one address may ever use it through Cloudflare (the first one, recorded in its app_metadata).
      const u = link.username;
      let had = USERNAME.test(u) ? await store.profileByUsername(u) : null;
      let user = had ? await store.userById(had.id) : null;
      if (!had && USERNAME.test(u)) {
        user = await store.findRemoved(u);
        const saved = user?.meta.dealdesk_profile;
        if (user && saved) had = { id: user.id, username: saved.username, display_name: saved.display_name, role: saved.role };
      }
      if (!had || !user) return fail(403, "link_missing", MSG.linkMissing(u), `refused (link to a missing login, ${role})`);
      if (user.meta.dealdesk_email && user.meta.dealdesk_email !== email) return fail(403, "link_other", MSG.linkOther(u), `refused (linked login used by another address, ${role})`);
      if (had.role !== role) return fail(403, "link_role", MSG.linkRole(u, had.role, role), `refused (link role ${had.role}, lists ${role})`);
      if (user.meta.dealdesk_removed) await restore(store, user, role);
      minted = await store.mint(user.email);
      if (minted.userId !== had.id) return fail(500, "server", MSG.server, `failed (linked login id mismatch, ${role})`);
      if (!user.meta.dealdesk_email) await store.setMeta(user.id, { dealdesk_signon: "cloudflare", dealdesk_email: email, dealdesk_signon_first: nowIso(deps.now) });
      profile = had; how = user.meta.dealdesk_removed ? "linked, access back" : "linked";
    } else {
      // The address's own login, held under an address no mailbox receives. A user found there must carry this
      // function's mark for this very address; anything else is never taken over.
      const authEmail = await cfAddress(email, env);
      const mine = { dealdesk_signon: "cloudflare", dealdesk_email: email, dealdesk_signon_first: nowIso(deps.now) };
      let user = await store.findUser(authEmail);
      let made = false;
      if (!user) { user = await store.createUser(authEmail, mine); made = !!user; if (!user) user = await store.findUser(authEmail); }
      if (!user) return fail(500, "server", MSG.server, `failed (no user, ${role})`);
      if (user.meta.dealdesk_signon !== "cloudflare" || user.meta.dealdesk_email !== email) return fail(403, "not_ours", MSG.notOurs, `refused (login not made by sign-on, ${role})`);
      const back = !!user.meta.dealdesk_removed;
      if (back) await restore(store, user, role);
      minted = await store.mint(authEmail);
      if (minted.userId !== user.id) return fail(500, "server", MSG.server, `failed (login id mismatch, ${role})`);
      const had = await store.profile(user.id);
      if (had) {
        profile = had.role === role ? had : { ...had, role };
        if (had.role !== role) await store.setRole(had.id, role);
        how = back ? "access back" : had.role === role ? "existing" : `existing, role ${had.role} to ${role}`;
      } else {
        profile = { id: user.id, username: await pickUsername(store, email, user.id), display_name: displayNameFrom(email), role };
        await store.saveProfile(profile);
        how = made ? "new login" : "existing, profile made";
      }
    }
    return {
      status: 200,
      body: {
        // expiresIn as well as expiresAt, so a browser whose clock is wrong still renews in time
        accessToken: minted.accessToken, expiresAt: minted.expiresAt, expiresIn: Math.max(0, minted.expiresAt - Math.floor(deps.now / 1000)),
        profile: { id: profile.id, email, username: profile.username, displayName: profile.display_name || profile.username, role: profile.role },
      },
      log: `ok (${role}, ${how})`,
    };
  } catch (e) {
    return fail(500, "server", MSG.server, `failed (${String((e as Error)?.name || "error").replace(/[^\w -]/g, "").slice(0, 40)}, ${role ?? "no role"})`);
  }
}
