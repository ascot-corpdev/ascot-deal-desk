// Opportunity alert for a deal ("new", or an "update" with a What's changed list), sent through Resend (resend.com)
// when a Corp Dev login clicks Send.
// Optional: the alert works without this function (the page builds the email and the reader sends it from their own
// email app). When the preview answers setup.ready, the page also offers "Send from the site".
// Corp Dev logins only: the function reads the caller's role itself (deploy with --no-verify-jwt, like league).
// The email is built here from the deal as saved in the database and goes only to addresses on the saved recipient
// list (settings row "alerts"). The page chooses only the version (kind: "new", the default, or "update"), whether the
// combined ratio reads "TBD" (cor: "show", the default, or "tbd") and, for an update, the What's changed lines
// (changes: up to 15 strings, plain text, then cleaned and escaped by buildAlert like any value). Anything else in
// those is refused (400); any other text the page sends is ignored. "again" confirms sending when an alert of the
// same version was sent before.
//
// Secrets (supabase secrets set ...):
//   RESEND_API_KEY  from resend.com (the same key the weekly digest uses)
//   SITE_URL        the GitHub Pages address, for the "Active Deals Portal" link (optional; without it the
//                   closing sentence goes without a link)
//   ALERT_FROM      sender on a domain verified in Resend; DIGEST_FROM is used when it isn't set
//   ALERT_REPLY_TO  optional reply-to address
//   ALLOWED_ORIGIN  optional, the site's address (as for the other functions)
// SUPABASE_URL, SUPABASE_ANON_KEY and the service role key are provided by Supabase automatically.
//
// POST /functions/v1/deal-alert {"action":"preview","dealId":"d1"[,"kind":"update","cor":"tbd","changes":["..."]]}
//   -> {dealId, subject, text, html, empty:[{field,label}], linkMissing, recipients:[{name,email}],
//       setup:{ready, missing:[{key,message}]}, sent:null|{at,count,by,times,type},
//       sentByType:{new:null|{...}, update:null|{...}}, limits:{perDay,sentToday}}
// POST /functions/v1/deal-alert {"action":"send","dealId":"d1","to":["ann@example.test"],"again":true[,kind,cor,changes]}
//   -> {sent:true, count, at, noteId, noted}     errors: {error, message, ...}

import { createClient } from "npm:@supabase/supabase-js@2.117.2";
import { serviceKey } from "../comps/store.ts";
import { buildAlert, CHANGES_MAX, checkTo, cleanRecipients, resendReason, siteBase, type Recipient } from "./core.ts";

type Env = (k: string) => string | undefined;
export type Caller = { id: string; role: string; name: string };
// deno-lint-ignore no-explicit-any
type Db = any;
type Deps = { env: Env; fetch: typeof fetch; now?: () => number; whoIs?: (req: Request) => Promise<Caller | null>; db?: Db; log?: (line: string) => void };

export const PER_DAY = 30, GAP_MS = 2 * 60_000, DAY_MS = 86_400_000;
const inFlight = new Set<string>();   // a double click that reaches the same instance while the first is still sending

export async function handle(req: Request, deps: Deps): Promise<Response> {
  const cors = {
    "Access-Control-Allow-Origin": allowOrigin(deps.env("ALLOWED_ORIGIN"), req.headers.get("Origin")),
    "Vary": "Origin",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  };
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json(405, { error: "method", message: "Use POST." });
  try { return await serve(req, deps, json); }
  catch { return json(500, { error: "server", message: "The deal-alert function failed. Nothing was sent. Try again in a minute." }); }
}

function allowOrigin(setting: string | undefined, origin: string | null): string {
  if (!setting || !setting.trim() || setting.trim() === "*") return "*";
  const allowed = setting.split(",").map((s) => { try { return new URL(s.trim()).origin; } catch { return s.trim().replace(/\/+$/, ""); } }).filter(Boolean);
  return origin && allowed.includes(origin) ? origin : allowed[0];
}

const missingTable = (e: { code?: string; message?: string } | null) => !!e && /PGRST205|42P01|schema cache|does not exist/i.test(`${e.code ?? ""} ${e.message ?? ""}`);

async function serve(req: Request, deps: Deps, json: (s: number, b: unknown) => Response): Promise<Response> {
  const { env } = deps;
  const caller = await (deps.whoIs ?? whoIs(env))(req);
  if (!caller) return json(401, { error: "sign_in", message: "Sign in again." });
  if (caller.role !== "corpdev") return json(403, { error: "not_allowed", message: "Only Corp Dev logins can send opportunity alerts." });

  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch { /* checked below */ }
  const action = body?.action, dealId = typeof body?.dealId === "string" ? body.dealId : "";
  if (action !== "preview" && action !== "send") return json(400, { error: "bad_request", message: 'action must be "preview" or "send".' });
  if (!dealId || dealId.length > 64) return json(400, { error: "bad_request", message: "Say which deal (dealId)." });
  const kind = body.kind ?? "new", cor = body.cor ?? "show", changes = body.changes;
  if (kind !== "new" && kind !== "update") return json(400, { error: "bad_request", message: 'kind must be "new" or "update".' });
  if (cor !== "show" && cor !== "tbd") return json(400, { error: "bad_request", message: 'cor must be "show" or "tbd".' });
  if (changes !== undefined && (!Array.isArray(changes) || changes.length > CHANGES_MAX || changes.some((x) => typeof x !== "string" || x.length > 1000))) {
    return json(400, { error: "bad_request", message: `changes must be a list of at most ${CHANGES_MAX} lines of text.` });
  }

  const db = deps.db ?? adminClient(env);
  if (!db) return json(503, { error: "not_configured", message: "The function can't reach the database. Redeploy it so Supabase gives it its keys." });
  const now = (deps.now ?? Date.now)();

  const dealRow = await db.from("deals").select("id,doc").eq("id", dealId).maybeSingle();
  if (dealRow.error) return json(500, { error: "db", message: "Couldn't read the deal. Try again." });
  if (!dealRow.data) return json(404, { error: "deal_not_found", message: "That deal isn't in the tracker. It may have been deleted." });
  const alert = buildAlert({ deal: dealRow.data.doc ?? {}, id: dealId, siteUrl: env("SITE_URL"), now, sentBy: caller.name, kind, cor, changes });
  if ("error" in alert) return json(422, { error: "no_name", message: alert.error });

  const rec = await db.from("settings").select("id,doc").eq("id", "alerts").maybeSingle();
  const settingsMissing = missingTable(rec.error);
  if (rec.error && !settingsMissing) return json(500, { error: "db", message: "Couldn't read the recipient list. Try again." });
  const recipients: Recipient[] = rec.data ? cleanRecipients(rec.data.doc) : [];

  const history = await alertNotes(db, dealId);
  if (history === null) return json(500, { error: "db", message: "Couldn't read the deal's notes. Try again." });
  const sentToday = await alertsSince(db, now - DAY_MS);
  if (sentToday === null) return json(500, { error: "db", message: "Couldn't check today's alerts. Try again." });

  const key = env("RESEND_API_KEY") ?? "", from = (env("ALERT_FROM") || env("DIGEST_FROM") || "").trim(), replyTo = (env("ALERT_REPLY_TO") ?? "").trim();
  const missing: { key: string; message: string }[] = [];
  if (!key) missing.push({ key: "resend_key", message: "The Resend API key isn't set. The owner runs: supabase secrets set RESEND_API_KEY=..." });
  if (!from) missing.push({ key: "sender", message: 'No sender address. The owner runs: supabase secrets set ALERT_FROM="Deal desk <...>" (or sets DIGEST_FROM).' });
  if (settingsMissing) missing.push({ key: "settings_table", message: "The settings table isn't set up. Run supabase/migrations/0004_settings.sql in Supabase, then add the recipients." });
  else if (!recipients.length) missing.push({ key: "recipients", message: "No recipients yet. Corp Dev adds them under Deals > Alert recipients." });
  const last = history.length ? history[history.length - 1] : null;
  const sentOf = (h: Sent[]) => h.length ? { at: h[h.length - 1].at, count: h[h.length - 1].count, by: h[h.length - 1].by, times: h.length, type: h[h.length - 1].type } : null;
  const sent = sentOf(history), sentByType = { new: sentOf(history.filter((h) => h.type === "new")), update: sentOf(history.filter((h) => h.type === "update")) };
  const lastSame = history.filter((h) => h.type === kind).at(-1) ?? null;

  if (action === "preview") {
    return json(200, {
      dealId, subject: alert.subject, text: alert.text, html: alert.html, empty: alert.empty, linkMissing: alert.linkMissing,
      linkHelp: alert.linkMissing ? (env("SITE_URL") && !siteBase(env("SITE_URL")) ? "SITE_URL isn't a web address. " : "") + "The owner sets the site's address with: supabase secrets set SITE_URL=https://..." : "",
      recipients, setup: { ready: !missing.length, missing }, sent, sentByType, limits: { perDay: PER_DAY, sentToday },
    });
  }

  // ---- send
  const log = deps.log ?? ((l: string) => console.log(l));
  const say = (outcome: string, count: number) => log(JSON.stringify({ fn: "deal-alert", deal: dealId, count, outcome }));
  if (missing.length) { say("not_configured", 0); return json(503, { error: "not_configured", message: missing.map((m) => m.message).join(" "), missing }); }
  const chk = checkTo(body.to, recipients);
  if ("error" in chk) { say("bad_recipients", 0); return json(400, { error: "bad_recipients", message: chk.error }); }
  if (last && now - last.createdAt < GAP_MS || inFlight.has(dealId)) {
    say("too_soon", 0); return json(429, { error: "too_soon", message: "This deal's alert was sent less than two minutes ago, so it wasn't sent again. Check the deal's notes." });
  }
  if (sentToday >= PER_DAY) { say("daily_limit", 0); return json(429, { error: "daily_limit", message: `The site has sent ${PER_DAY} alerts in the last 24 hours, the most it allows. Try again later.` }); }
  if (lastSame && body.again !== true) {
    say("sent_before", 0);
    return json(409, { error: "sent_before", message: kind === "update" ? "A deal update was sent before. Confirm to send another." : "This alert was sent before. Confirm to send it again.", sentAt: lastSame.at, count: lastSame.count, alertType: kind });
  }

  inFlight.add(dealId);
  try {
    const payload: Record<string, unknown> = { from, to: chk.to, subject: alert.subject, html: alert.html, text: alert.text };
    if (replyTo) payload.reply_to = replyTo;
    let res: Response;
    try {
      res = await deps.fetch("https://api.resend.com/emails", {
        method: "POST",
        // Resend drops a repeat of the same key within 24 hours, so a double click from two instances sends one email
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Idempotency-Key": `deal-alert/${dealId}/${Math.floor(now / GAP_MS)}` },
        body: JSON.stringify(payload),
      });
    } catch {
      say("resend_unreachable", 0);
      return json(502, { error: "resend", message: "Couldn't reach Resend, so nothing was sent. Try again in a few minutes." });
    }
    if (!res.ok) { say(`resend_${res.status}`, 0); return json(502, { error: "resend", message: resendReason(res.status, (await res.text()).slice(0, 2000)) }); }

    const n = chk.to.length;
    const noteId = "n" + crypto.randomUUID().replace(/-/g, "").slice(0, 16);
    const doc = { kind: "Alert", alertType: kind, dealId, text: `${kind === "update" ? "Deal update" : "New opportunity alert"} sent to ${n} ${n === 1 ? "person" : "people"}`, to: chk.to, count: n,
      createdAt: now, authorId: caller.id, authorName: caller.name };
    const ins = await db.from("notes").insert({ id: noteId, doc });
    say(ins.error ? "sent_note_failed" : "sent", n);
    if (ins.error) return json(200, { sent: true, count: n, at: now, noted: false, message: "The alert was sent, but the note on the deal couldn't be saved. Add a note yourself so nobody sends it again." });
    return json(200, { sent: true, count: n, at: now, noteId, noted: true });
  } finally { inFlight.delete(dealId); }
}

type Sent = { at: number; createdAt: number; count: number; by: string; type: "new" | "update" };
/** This deal's earlier alerts (notes of kind "Alert"), oldest first; null if the notes can't be read. A note without
    alertType (recorded before updates existed) is a new-opportunity alert. */
async function alertNotes(db: Db, dealId: string): Promise<Sent[] | null> {
  const r = await db.from("notes").select("id,doc,created_at").eq("doc->>kind", "Alert").eq("doc->>dealId", dealId).order("created_at", { ascending: true }).limit(200);
  if (r.error) return null;
  return (r.data ?? []).map((x: { doc: Record<string, unknown>; created_at: string }) => {
    const createdAt = Date.parse(x.created_at) || Number(x.doc?.createdAt) || 0;
    return { at: Number(x.doc?.createdAt) || createdAt, createdAt, count: Number(x.doc?.count) || (Array.isArray(x.doc?.to) ? (x.doc.to as unknown[]).length : 0), by: String(x.doc?.authorName ?? ""), type: x.doc?.alertType === "update" ? "update" : "new" };
  });
}
/** Alerts sent across the site since a time (by the database's own timestamp); null if the notes can't be read. */
async function alertsSince(db: Db, since: number): Promise<number | null> {
  const r = await db.from("notes").select("id").eq("doc->>kind", "Alert").gte("created_at", new Date(since).toISOString()).limit(PER_DAY + 1);
  return r.error ? null : (r.data ?? []).length;
}

function adminClient(env: Env) {
  const url = env("SUPABASE_URL"), key = serviceKey(env);
  return url && key ? createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
}

/** The caller, from their own token: their user id, role and display name. */
function whoIs(env: Env) {
  return async (req: Request): Promise<Caller | null> => {
    const auth = req.headers.get("Authorization") ?? "", key = req.headers.get("apikey") || env("SUPABASE_ANON_KEY") || "";
    if (!auth || !key || !env("SUPABASE_URL")) return null;
    const sb = createClient(env("SUPABASE_URL")!, key, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return null;
    const { data: profile } = await sb.from("profiles").select("role,display_name").eq("id", user.id).maybeSingle();
    return profile?.role ? { id: user.id, role: String(profile.role), name: String(profile.display_name ?? "") } : null;
  };
}

// Tests import handle() with this flag set; in Supabase the server always starts.
if (!(globalThis as { __ALERT_TEST__?: boolean }).__ALERT_TEST__) {
  Deno.serve((req) => handle(req, { env: (k) => Deno.env.get(k), fetch }));
}
