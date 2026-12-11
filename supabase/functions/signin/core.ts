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
// The role follows the two lists at every sign-in, up and down. An address on both is Corp Dev. An address on neither
// is refused: this site has no reader role. Without the first two settings, or with both lists empty, nothing is
// minted and the answer says sign-in isn't set up yet.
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

/** A list of addresses, lower-cased, blanks dropped. An empty or missing setting is an empty list. */
export function emailList(setting: string | undefined): Set<string> {
  return new Set(String(setting ?? "").split(/[,;\n]/).map((s) => s.trim().toLowerCase()).filter(Boolean));
}

/** The role the lists give this address: Corp Dev wins when it is on both; null when it is on neither. */
export function roleFor(email: string, env: Env): Role | null {
  const e = email.trim().toLowerCase();
  if (emailList(env("DEALDESK_CORPDEV_EMAILS")).has(e)) return "corpdev";
  if (emailList(env("DEALDESK_CEO_EMAILS")).has(e)) return "ceo";
  return null;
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
    if (i < 0) continue;
    const email = cleanEmail(part.slice(0, i)), username = part.slice(i + 1).trim().toLowerCase();
    if (!email || !username) continue;
    const had = out.get(email);
    if (had && !("twice" in had) && had.username === username) continue;
    out.set(email, had ? { twice: true } : { username });
  }
  return out;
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

export type Refusal = "missing" | "malformed" | "algorithm" | "issuer" | "audience" | "expired" | "early" | "key" | "signature" | "no_email" | "keys_unavailable";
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
/** What minting gives back. A refresh token is never part of it. marked: the login already carries the
    "signed in through Cloudflare" mark (app_metadata), so it needn't be written again. */
export type Minted = { userId: string; accessToken: string; expiresAt: number; marked: boolean };

/** Everything sign-on needs from Supabase, behind one small interface so tests can use a stand-in. */
export interface SigninStore {
  /** Creates a confirmed user with this email and a long random password nobody knows, unless one exists. */
  ensureUser(email: string): Promise<void>;
  /** The sign-in address Supabase holds for this user id (for a password login, username@USERNAME_DOMAIN), or null. */
  authEmail(id: string): Promise<string | null>;
  /** A real Supabase session for the user with this sign-in address, made without sending any email. */
  mint(email: string): Promise<Minted>;
  profile(id: string): Promise<Profile | null>;
  profileByUsername(username: string): Promise<Profile | null>;
  /** The id of the profile that has this username, or null. */
  usernameOwner(username: string): Promise<string | null>;
  /** A new profile row: insert {id, username, display_name, role}, as scripts/logins.mjs does. */
  insertProfile(p: Profile): Promise<void>;
  /** The role only: update {role} on the row with this id. */
  setRole(id: string, role: Role): Promise<void>;
  /** Marks the login as having signed in through Cloudflare (for `npm run logins -- retire-passwords`). */
  markSignon(id: string, atIso: string): Promise<void>;
}

export type SigninResult = { status: number; body: Record<string, unknown>; log: string };

export const MSG = {
  notSetUp: "Cloudflare let you in, but sign-in isn't set up on Supabase yet. Ask Corp Dev to finish the set-up (README, Cloudflare sign-on).",
  signin: "Your Cloudflare sign-in couldn't be confirmed. Reload the page to sign in again.",
  noEmail: "This Cloudflare sign-in has no email address, so it can't be used here. Sign in with your email address.",
  keys: "Cloudflare's sign-in check couldn't be reached. Try again in a minute.",
  noLogin: "You're signed in to Cloudflare, but you don't have a deal desk login. Ask Corp Dev.",
  linkTwice: "Your address is linked to more than one deal desk login in DEALDESK_LINKS, so you can't be signed in. Ask Corp Dev to keep one link for your address.",
  linkMissing: (u: string) => `Your address is linked to the deal desk login "${u}", but there is no login with that username. Ask Corp Dev to correct DEALDESK_LINKS.`,
  linkRole: (u: string, has: string, lists: Role) => `Your address is linked to the deal desk login "${u}", which is a ${ROLE_NAME[has as Role] ?? has} login, but the role lists make you ${ROLE_NAME[lists]}. Ask Corp Dev to correct DEALDESK_LINKS or the role lists.`,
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

/** The whole sign-in: check the token, decide the role, find the login (linked or by address), keep the profile,
    mint the session. log: one line for the function's log, with the outcome and role, never the address or token. */
export async function signIn(token: string | null, deps: { env: Env; store: SigninStore | null; keys: KeyStore; now: number; limit: RateLimit }): Promise<SigninResult> {
  const { env, store } = deps;
  const settings = accessSettings(env);
  if (!settings || !store) return fail(503, "not_configured", MSG.notSetUp, "refused (not set up)");
  if (listsEmpty(env)) return fail(503, "not_configured", MSG.notSetUp, "refused (no role lists)");
  const checked = await checkAccessToken(token, settings, deps.keys, deps.now);
  if (!checked.ok) {
    if (checked.why === "keys_unavailable") return fail(503, "unavailable", MSG.keys, "refused (keys_unavailable)");
    if (checked.why === "no_email") return fail(403, "no_email", MSG.noEmail, "refused (no_email)");
    return fail(401, "signin", MSG.signin, `refused (${checked.why})`);
  }
  const email = checked.email;
  const role = roleFor(email, env);
  if (!role) return fail(403, "no_login", MSG.noLogin, "refused (on neither list)");
  if (!deps.limit.take(email, deps.now)) return fail(429, "busy", MSG.busy, `refused (rate limit, ${role})`);

  const link = parseLinks(env("DEALDESK_LINKS")).get(email);
  try {
    let profile: Profile, minted: Minted, how: string;
    if (link && "twice" in link) return fail(403, "link_twice", MSG.linkTwice, `refused (linked twice, ${role})`);
    if (link) {
      // Signs in AS the existing login: same id, same profile, name unchanged. Its role must already agree.
      const had = USERNAME.test(link.username) ? await store.profileByUsername(link.username) : null;
      const authEmail = had ? await store.authEmail(had.id) : null;
      if (!had || !authEmail) return fail(403, "link_missing", MSG.linkMissing(link.username), `refused (link to a missing login, ${role})`);
      if (had.role !== role) return fail(403, "link_role", MSG.linkRole(link.username, had.role, role), `refused (link role ${had.role}, lists ${role})`);
      minted = await store.mint(authEmail);
      if (minted.userId !== had.id) return fail(500, "server", MSG.server, `failed (linked login id mismatch, ${role})`);
      profile = had; how = "linked";
    } else {
      await store.ensureUser(email);
      minted = await store.mint(email);
      const had = await store.profile(minted.userId);
      if (had) {
        profile = had.role === role ? had : { ...had, role };
        if (had.role !== role) await store.setRole(had.id, role);
        how = had.role === role ? "existing" : `existing, role ${had.role} to ${role}`;
      } else {
        profile = { id: minted.userId, username: await pickUsername(store, email, minted.userId), display_name: displayNameFrom(email), role };
        await store.insertProfile(profile);
        how = "new login";
      }
    }
    let note = "";
    if (!minted.marked) {
      try { await store.markSignon(profile.id, new Date(deps.now).toISOString()); }
      catch { note = ", not marked"; }
    }
    return {
      status: 200,
      body: {
        // expiresIn as well as expiresAt, so a browser whose clock is wrong still renews in time
        accessToken: minted.accessToken, expiresAt: minted.expiresAt, expiresIn: Math.max(0, minted.expiresAt - Math.floor(deps.now / 1000)),
        profile: { id: profile.id, email, username: profile.username, displayName: profile.display_name || profile.username, role: profile.role },
      },
      log: `ok (${role}, ${how}${note})`,
    };
  } catch (e) {
    return fail(500, "server", MSG.server, `failed (${String((e as Error)?.name || "error").replace(/[^\w -]/g, "").slice(0, 40)}, ${role})`);
  }
}
