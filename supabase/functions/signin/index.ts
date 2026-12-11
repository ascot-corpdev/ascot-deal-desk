// Cloudflare sign-on for the deal desk: turns a Cloudflare Access sign-in into a short Supabase session.
// Called only by the site's Cloudflare Worker (worker/index.js), which passes on the Cf-Access-Jwt-Assertion header
// Access gave it. This function checks that token itself; core.ts has what it checks, how the role and the login are
// decided, and what it returns.
//
// Secrets (supabase secrets set ...): CF_ACCESS_TEAM_DOMAIN, CF_ACCESS_AUD, DEALDESK_CORPDEV_EMAILS,
// DEALDESK_CEO_EMAILS, and optionally DEALDESK_LINKS and USERNAME_DOMAIN (only if you changed it for the logins script). SUPABASE_URL and the service key are given by Supabase.
// Needs Authentication > Sign In / Providers > Email switched on (the session is minted through an email sign-in link
// that is never sent). "Allow new users to sign up" stays off: users are created with the service key.
// Deploy: supabase functions deploy signin --no-verify-jwt
// (--no-verify-jwt is safe: the caller has no Supabase login yet; the Cloudflare token is what is checked.)
//
// POST /functions/v1/signin  header Cf-Access-Jwt-Assertion: <token>   body {"action":"session"} or {}
//   -> 200 {accessToken, expiresAt, expiresIn, profile: {id, email, username, displayName, role}}
//   -> 503 not_configured | 401 signin | 403 no_email | 403 bad_address | 403 no_login | 403 on_both |
//      403 link_missing | 403 link_role | 403 link_twice | 403 link_shared | 403 link_other | 403 not_ours |
//      429 busy | 503 unavailable | 500 server, each {error, message}
// No CORS headers: browsers never call this function, only the Worker does.
//
// The profile row has the fields scripts/logins.mjs writes (public.profiles: id, username, display_name, role; an upsert on id), so
// row-level security and app_role() are unchanged. One line is logged per call: the outcome and the role, never the
// address or the token.

import { createClient } from "npm:@supabase/supabase-js@2.117.2";
import { serviceKey } from "../comps/store.ts";
import { type AuthUser, type Env, KeyStore, type Meta, type Minted, type Profile, RateLimit, type SigninStore, signIn } from "./core.ts";

export type Deps = { env: Env; fetch: typeof fetch; now?: () => number; store?: SigninStore | null; keys?: KeyStore; limit?: RateLimit; log?: (line: string) => void };

export const TOKEN_HEADER = "Cf-Access-Jwt-Assertion";
let sharedKeys: KeyStore | null = null;
const sharedLimit = new RateLimit();

export async function handle(req: Request, deps: Deps): Promise<Response> {
  const log = deps.log ?? ((line: string) => console.log(line));
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
  if (req.method !== "POST") return json(405, { error: "method", message: "Use POST." });
  try {
    let body: unknown = {};
    const text = await req.text();
    if (text.trim()) { try { body = JSON.parse(text); } catch { body = null; } }
    if (!body || typeof body !== "object" || Array.isArray(body)) return json(400, { error: "bad", message: "Send {\"action\":\"session\"}." });
    const action = (body as Record<string, unknown>).action;
    if (action !== undefined && action !== "session") return json(400, { error: "bad", message: "Unknown action. Use session." });
    const now = deps.now ?? Date.now;
    const keys = deps.keys ?? (sharedKeys ??= new KeyStore(deps.fetch, now));
    const store = deps.store !== undefined ? deps.store : supabaseSigninStore(deps.env, deps.fetch, now);
    const r = await signIn(req.headers.get(TOKEN_HEADER), { env: deps.env, store, keys, now: now(), limit: deps.limit ?? sharedLimit });
    log(`signin: ${r.log}`);
    return json(r.status, r.body);
  } catch (e) {
    log(`signin: failed (${String((e as Error)?.name || "error").replace(/[^\w -]/g, "").slice(0, 40)})`);
    return json(500, { error: "server", message: "Your session couldn't be started. Try again in a minute. If it keeps happening, tell Corp Dev." });
  }
}

// ---------- the real store, on Supabase's admin API ----------

function randomPassword(): string {
  const b = crypto.getRandomValues(new Uint8Array(48));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
const exists = (err: { code?: string; status?: number; message?: string } | null) =>
  !!err && (err.code === "email_exists" || err.code === "user_already_exists" || /already (been )?registered|already exists/i.test(err.message ?? ""));
const notFound = (err: { code?: string; message?: string } | null) => !!err && /not.?found/i.test(`${err.code ?? ""} ${err.message ?? ""}`);
// deno-lint-ignore no-explicit-any
const asUser = (u: any): AuthUser => ({ id: String(u.id), email: String(u.email ?? "").toLowerCase(), meta: (u.app_metadata ?? {}) as Meta });
const BAN_FOREVER = "876000h";   // a hundred years: Supabase Auth's ban_duration takes a Go duration

/** The store on a real project, with the service key Supabase gives every function. null outside Supabase. */
export function supabaseSigninStore(env: Env, fetchFn?: typeof fetch, now: () => number = Date.now): SigninStore | null {
  const url = env("SUPABASE_URL"), key = serviceKey(env);
  if (!url || !key) return null;
  const opts = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, ...(fetchFn ? { global: { fetch: fetchFn } } : {}) };
  const admin = createClient(url, key, opts);
  const fail = (what: string, err: { message?: string } | null): never => { const e = new Error(`${what}: ${err?.message ?? "no answer"}`); e.name = what; throw e; };
  const cols = "id,username,display_name,role";
  /** Every user, a page of 200 at a time: the team is small, and this is how a user is found by address. */
  async function allUsers(): Promise<AuthUser[]> {
    const out: AuthUser[] = [];
    for (let page = 1; page < 100; page++) {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
      if (error) fail("list_users", error);
      const users = data?.users ?? [];
      out.push(...users.map(asUser));
      if (users.length < 200) break;
    }
    return out;
  }
  const update = async (id: string, attrs: Record<string, unknown>, what: string) => {
    const { error } = await admin.auth.admin.updateUserById(id, attrs);
    if (error) fail(what, error);
  };
  return {
    async findUser(authEmail) { return (await allUsers()).find((u) => u.email === authEmail.toLowerCase()) ?? null; },
    async findRecorded(email) { return (await allUsers()).filter((u) => u.meta.dealdesk_signon === "cloudflare" && u.meta.dealdesk_email === email); },
    async findRemoved(username) { return (await allUsers()).find((u) => u.meta.dealdesk_removed && u.meta.dealdesk_profile?.username === username) ?? null; },
    async userById(id) {
      const { data, error } = await admin.auth.admin.getUserById(id);
      if (notFound(error)) return null;
      if (error) fail("get_user", error);
      return data?.user ? asUser(data.user) : null;
    },
    async createUser(authEmail, meta) {
      const { data, error } = await admin.auth.admin.createUser({ email: authEmail, password: randomPassword(), email_confirm: true, app_metadata: meta });
      if (error && exists(error)) return null;
      if (error || !data?.user) fail("create_user", error);
      return asUser(data!.user);
    },
    async mint(authEmail): Promise<Minted> {
      // An admin "magic link" for the user, made without sending it; its hashed token is exchanged here for a
      // session. The exchange runs on a client of its own: verifyOtp keeps the session it gets, and on the admin
      // client that would make every later database call run as the user instead of with the service key.
      const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email: authEmail });
      const hash = data?.properties?.hashed_token;
      if (error || !hash) fail("generate_link", error);
      const once = createClient(url, key, opts);
      const { data: v, error: ve } = await once.auth.verifyOtp({ token_hash: hash!, type: "email" });
      const s = v?.session;
      if (ve || !s?.access_token || !s.user?.id) fail("verify", ve);
      const expiresAt = typeof s!.expires_at === "number" ? s!.expires_at : Math.floor(now() / 1000) + (Number(s!.expires_in) || 3600);
      return { userId: s!.user.id, accessToken: s!.access_token, expiresAt };   // the refresh token stays here
    },
    async profile(id) {
      const { data, error } = await admin.from("profiles").select(cols).eq("id", id).maybeSingle();
      if (error) fail("profile", error);
      return (data as Profile | null) ?? null;
    },
    async profileByUsername(username) {
      const { data, error } = await admin.from("profiles").select(cols).eq("username", username).maybeSingle();
      if (error) fail("profile", error);
      return (data as Profile | null) ?? null;
    },
    async usernameOwner(username) {
      const { data, error } = await admin.from("profiles").select("id").eq("username", username).maybeSingle();
      if (error) fail("profile", error);
      return (data as { id: string } | null)?.id ?? null;
    },
    async saveProfile(p) {
      const { error } = await admin.from("profiles").upsert({ id: p.id, username: p.username, display_name: p.display_name, role: p.role }, { onConflict: "id" });
      if (error) fail("save_profile", error);
    },
    async setRole(id, role) {
      const { error } = await admin.from("profiles").update({ role }).eq("id", id);
      if (error) fail("save_profile", error);
    },
    async deleteProfile(id) {
      const { error } = await admin.from("profiles").delete().eq("id", id);
      if (error) fail("delete_profile", error);
    },
    // app_metadata can only be written with the service key, never by the person.
    async setMeta(id, patch) { await update(id, { app_metadata: patch }, "set_meta"); },
    async ban(id) { await update(id, { ban_duration: BAN_FOREVER }, "ban"); },
    async unban(id) { await update(id, { ban_duration: "none" }, "unban"); },
  };
}

// Tests import handle() with this flag set; in Supabase the server always starts.
if (!(globalThis as { __SIGNIN_TEST__?: boolean }).__SIGNIN_TEST__) {
  Deno.serve((req) => handle(req, { env: (k) => Deno.env.get(k), fetch }));
}
