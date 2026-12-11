#!/usr/bin/env node
// Manage deal desk logins. Runs on your own machine with the Supabase service role key.
//
//   node scripts/logins.mjs seed                                  create ceo, corpdev1, corpdev2
//   node scripts/logins.mjs add <username> <ceo|corpdev> "<Display name>"
//   node scripts/logins.mjs reset <username>                      new random password
//   node scripts/logins.mjs remove <username>
//   node scripts/logins.mjs list
//
// Cloudflare sign-on (README, Cloudflare sign-on), the owner's last step, once everyone has moved:
//   node scripts/logins.mjs retire-passwords [--apply]   lists the logins that have signed in through Cloudflare
//                                                         (the signin function marks them); with --apply, gives each
//                                                         a new password nobody is told, so only Cloudflare sign-in
//                                                         works for them. Logins that haven't signed in through
//                                                         Cloudflare yet are listed and left as they are.
//   node scripts/logins.mjs unlink <username> [--apply]   shows which Cloudflare address a linked login is tied to;
//                                                         with --apply, clears it, so another address linked to that
//                                                         username in DEALDESK_LINKS can sign in as it
//
// Needs: SUPABASE_URL and SUPABASE_SECRET_KEY (the sb_secret_... key; the legacy SUPABASE_SERVICE_ROLE_KEY also works). Optional: USERNAME_DOMAIN (must match web/config.js).
// Passwords are printed once and never stored in plain text.

import { createClient } from "@supabase/supabase-js";
import { randomBytes, randomInt } from "node:crypto";

// Accept the URL as copied from anywhere in the dashboard: keep only https://<ref>.supabase.co
const url = (process.env.SUPABASE_URL || "").trim().replace(/\/+$/, "").replace(/\/(rest|auth)\/v1$/, "");
const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
const domain = process.env.USERNAME_DOMAIN || "deal-desk.local";
if (!url || !key) {
  console.error("Set SUPABASE_URL and SUPABASE_SECRET_KEY first (Supabase dashboard > Project settings > API Keys; the secret key starts with sb_secret_).");
  process.exit(1);
}
const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

const SEED = [
  { username: "ceo", role: "ceo", name: "CEO" },
  { username: "corpdev1", role: "corpdev", name: "Corp Dev 1" },
  { username: "corpdev2", role: "corpdev", name: "Corp Dev 2" },
];

function password() {
  const a = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const pick = () => Array.from({ length: 6 }, () => a[randomInt(a.length)]).join("");
  return `${pick()}-${pick()}-${pick()}`;
}
const email = (u) => `${u}@${domain}`;
function checkUsername(u) {
  if (!/^[a-z0-9._-]{2,40}$/.test(u || "")) throw new Error(`"${u}" is not a valid username: use 2 to 40 lowercase letters, numbers, dots or dashes.`);
}
async function profileOf(username) {
  const { data, error } = await sb.from("profiles").select("id,username,display_name,role").eq("username", username).maybeSingle();
  if (error) throw error;
  return data;
}

async function add(username, role, name) {
  checkUsername(username);
  if (!["ceo", "corpdev"].includes(role)) throw new Error('Role must be "ceo" or "corpdev".');
  if (await profileOf(username)) return { username, role, name, password: null, note: "already exists (use reset)" };
  const pw = password();
  const { data, error } = await sb.auth.admin.createUser({
    email: email(username), password: pw, email_confirm: true, user_metadata: { username },
  });
  if (error) {
    if (/invalid/i.test(error.message)) throw new Error(`Supabase rejected ${email(username)}: ${error.message}. Set USERNAME_DOMAIN to your company's domain (and the same value in web/config.js), then retry.`);
    throw error;
  }
  const { error: pErr } = await sb.from("profiles").insert({ id: data.user.id, username, display_name: name || username, role });
  if (pErr) { await sb.auth.admin.deleteUser(data.user.id); throw pErr; }
  return { username, role, name: name || username, password: pw };
}

async function reset(username) {
  const p = await profileOf(username);
  if (!p) throw new Error(`No login called "${username}".`);
  const pw = password();
  const { error } = await sb.auth.admin.updateUserById(p.id, { password: pw });
  if (error) throw error;
  return { username, role: p.role, name: p.display_name, password: pw };
}

async function remove(username) {
  const p = await profileOf(username);
  if (!p) throw new Error(`No login called "${username}".`);
  const { error } = await sb.auth.admin.deleteUser(p.id); // the profile row is removed with it
  if (error) throw error;
  console.log(`Removed ${username}. They are signed out the next time their session refreshes (within an hour).`);
}

// ---------- Cloudflare sign-on: retiring passwords ----------
async function allUsers() {
  const out = [];
  for (let page = 1; page < 1000; page++) {
    const { data, error } = await sb.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const users = data?.users || [];
    out.push(...users);
    if (users.length < 200) break;
  }
  return out;
}
// Marked by the signin function only when the login actually came through Cloudflare, with the address it came with.
const viaCloudflare = (u) => u?.app_metadata?.dealdesk_signon === "cloudflare" && typeof u?.app_metadata?.dealdesk_email === "string" && !!u.app_metadata.dealdesk_email;

async function unlink(username, apply) {
  checkUsername(username);
  const p = await profileOf(username);
  if (!p) throw new Error(`No login called "${username}".`);
  const { data, error } = await sb.auth.admin.getUserById(p.id);
  if (error) throw error;
  const meta = data?.user?.app_metadata || {};
  if (!meta.dealdesk_email) { console.log(`${username} isn't tied to a Cloudflare address. Nothing to clear.`); return; }
  console.log(`${username} (${p.display_name}) signs in through Cloudflare as ${meta.dealdesk_email}${meta.dealdesk_signon_first ? `, since ${String(meta.dealdesk_signon_first).slice(0, 10)}` : ""}.`);
  if (!apply) { console.log("Nothing changed. Run again with --apply to clear it, so the address DEALDESK_LINKS now links to this username can sign in as it."); return; }
  const { error: e } = await sb.auth.admin.updateUserById(p.id, { app_metadata: { dealdesk_email: null, dealdesk_signon: null, dealdesk_signon_first: null } });
  if (e) throw e;
  console.log(`Cleared. The next Cloudflare sign-in by the address DEALDESK_LINKS links to ${username} is recorded instead. Until then, ${username} isn't counted by retire-passwords.`);
}

async function retirePasswords(apply) {
  const { data: profiles, error } = await sb.from("profiles").select("id,username,display_name,role");
  if (error) throw error;
  const byId = new Map((profiles || []).map((p) => [p.id, p]));
  const users = await allUsers();
  const row = (u) => ({ username: byId.get(u.id)?.username || "(no profile)", name: byId.get(u.id)?.display_name || "", role: byId.get(u.id)?.role || "" });
  const moved = users.filter(viaCloudflare), waiting = users.filter((u) => !viaCloudflare(u));
  if (moved.length) {
    console.log(`Signed in through Cloudflare (${moved.length}): password sign-in ${apply ? "removed" : "will be removed"}:`);
    console.table(moved.map((u) => ({ ...row(u), first: String(u.app_metadata.dealdesk_signon_first || "").slice(0, 10) })));
  } else console.log("No login has signed in through Cloudflare yet, so there is nothing to retire.");
  if (waiting.length) {
    console.log(`Not signed in through Cloudflare yet (${waiting.length}): left as they are, still able to use a password on the GitHub Pages copy:`);
    console.table(waiting.map(row));
  }
  if (!apply) { if (moved.length) console.log("\nNothing changed. Run again with --apply to do this."); return; }
  for (const u of moved) { const { error: e } = await sb.auth.admin.updateUserById(u.id, { password: randomBytes(48).toString("base64url") }); if (e) throw e; }
  console.log(`\nDone: a new password nobody knows for ${moved.length} login${moved.length === 1 ? "" : "s"}. They keep their id, name, role and past work, and sign in through Cloudflare only.`);
  console.log("A browser already signed in with a password stays signed in until its session ends. To end every such session now, run this once in the Supabase SQL editor (people on Cloudflare sign-on are signed in again by the page itself):\n  delete from auth.sessions;");
}

function show(rows) {
  console.table(rows.map((r) => ({ username: r.username, role: r.role, name: r.name, password: r.password ?? r.note ?? "" })));
  if (rows.some((r) => r.password)) console.log("\nSend each password privately. They can change it after signing in (Change password).");
}

const [cmd, ...args] = process.argv.slice(2);
try {
  if (cmd === "seed") {
    const out = [];
    for (const s of SEED) out.push(await add(s.username, s.role, s.name));
    show(out);
  } else if (cmd === "add") {
    show([await add(args[0], args[1], args[2])]);
  } else if (cmd === "reset") {
    show([await reset(args[0])]);
  } else if (cmd === "remove") {
    await remove(args[0]);
  } else if (cmd === "list") {
    const { data, error } = await sb.from("profiles").select("username,display_name,role,created_at").order("role").order("username");
    if (error) throw error;
    console.table(data.map((p) => ({ username: p.username, name: p.display_name, role: p.role, created: p.created_at.slice(0, 10) })));
  } else if (cmd === "retire-passwords") {
    await retirePasswords(args.includes("--apply"));
  } else if (cmd === "unlink") {
    await unlink(args.find((a) => a !== "--apply"), args.includes("--apply"));
  } else {
    console.log("Usage: node scripts/logins.mjs seed | add <username> <ceo|corpdev> \"<Name>\" | reset <username> | remove <username> | list | retire-passwords [--apply] | unlink <username> [--apply]");
    process.exit(cmd ? 1 : 0);
  }
} catch (e) {
  console.error(e.message || e);
  process.exit(1);
}
