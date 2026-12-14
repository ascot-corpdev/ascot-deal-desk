// Shared by backup.mjs and restore.mjs: what the backup covers, reading the tables, and the encrypted file.
// Encryption: AES-256-GCM with a key derived from your passphrase by scrypt (N=2^17, r=8, p=1, 16-byte salt).
// The file holds only the salt, IV, tag and ciphertext; without the passphrase it can't be read or changed.
// The file format (the outer JSON, "v": 1) has not changed since the first version: every backup made so far still
// opens (tests/fixtures/backup-format-v1.json is one, checked by tests/scripts/backup_format.test.mjs).

import { scryptSync, randomBytes, createCipheriv, createDecipheriv } from "node:crypto";
import { homedir } from "node:os";
import { join, resolve, relative, isAbsolute, dirname, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { writeFileSync, renameSync, unlinkSync, readFileSync } from "node:fs";

/**
 * Every table the migrations create, and what the backup does with it. THE single list: a migration that adds a
 * table must add it here, backed up or excluded with a reason, or tests/scripts/backup_coverage.test.mjs fails.
 *   backup:  read into the file;
 *   restore: "rows" (written back, user ids mapped), "identities" (read to map user ids; never written: logins are
 *            made with npm run logins), "kept" (stays in the file for reference; not written back);
 *   why:     in plain words, for the README table and the preview.
 */
export const COVERAGE = {
  profiles: { backup: true, restore: "identities", why: "Each login's username, name and role. Used to match people between projects; a restore never creates, changes or removes a login." },
  deals: { backup: true, restore: "rows", why: "The deals." },
  bankers: { backup: true, restore: "rows", why: "The Banker CRM." },
  notes: { backup: true, restore: "rows", why: "Notes, CEO questions and answers, and the record of sent opportunity alerts." },
  history: { backup: true, restore: "kept", why: "The change history (audit log). Kept in the file; not written back, because only the database's own trigger writes it." },
  settings: { backup: true, restore: "rows", why: "Shared settings: site links, league table companies, Valuation settings, alert recipients, Tidy up dismissals, the Watchlist." },
  restore_runs: { backup: true, restore: "kept", why: "The record of each restore into the project (migration 0010): who ran it, when, which backup. Kept in the file; each project keeps its own." },
  "deal_desk_private.restoring": { backup: false, why: "Migration 0010's mark that a transaction is a restore: written and removed inside that one transaction, so it is always empty." },
  kensho_store: { backup: false, why: "Saved S&P Global results from Kensho: fetched again with Refresh, and Ascot's Kensho / S&P licence may not allow keeping copies." },
  // The trash (migration 0012): restored into the trash, never into the live tracker (restore-lib.mjs, trashPlan()).
  archives: { backup: true, restore: "trash", why: "The trash's entries: what was moved to the trash, by whom and when, and what went with it. Written back as trash entries." },
  archived_deals: { backup: true, restore: "trash", why: "Deals in the trash. Written back into the trash, never into the live tracker." },
  archived_bankers: { backup: true, restore: "trash", why: "Bankers in the trash. Written back into the trash, never into the live tracker." },
  archived_notes: { backup: true, restore: "trash", why: "Notes, questions and alert records that went to the trash with a deal or banker. Written back into the trash." },
  archived_history: { backup: true, restore: "kept", why: "The change history of records in the trash. Into a replacement project with 0010: written back into the trash with the restore's marks (restore_trash_history); otherwise kept in the file, as for history." },
  // Weekly pipeline snapshots (migration 0013): immutable, so a restore only adds those missing (restore-lib.mjs, snapshotPlan()).
  snapshots: { backup: true, restore: "insert-only", why: "Weekly pipeline snapshots and meeting baselines: the figures each weekly review was based on. Never changed once saved, so a restore adds only the ones a project doesn't have." },
  snapshot_withdrawals: { backup: true, restore: "insert-only", why: "Which weekly snapshots were withdrawn, by whom, when and why (0013). Never changed, so a restore adds only those a project doesn't have." },
  snapshot_schedules: { backup: true, restore: "insert-only", why: "The weekly cutoff as confirmed and changed by Corp Dev (0013), one row per change. Never changed, so a restore adds only those a project doesn't have." },
  "deal_desk_private.trash_restoring": { backup: false, why: "Migration 0012's mark that a transaction is putting a record back from the trash: always empty outside that transaction." },
  // The CEO decision queue (migration 0014): written back through restore_decisions(), which only adds missing rows.
  decisions: { backup: true, restore: "rows", why: "Decision requests for the CEO: the deal, the decision asked, Corp Dev's recommendation, owner, deadline, material and status. Missing requests are added back; one already here is left as it is (its timeline only grows)." },
  decision_events: { backup: true, restore: "rows", why: "The timeline of each decision request (requested, edited, decided, reopened, superseded, withdrawn, responses). Missing events are added back; none is ever changed." },
  archived_decisions: { backup: true, restore: "trash", why: "Decision requests on deals in the trash. Written back into the trash with their deal, never into the live queue." },
  archived_decision_events: { backup: true, restore: "trash", why: "The timelines of decision requests on deals in the trash. Written back into the trash with them." },
  "deal_desk_private.decision_switches": { backup: false, why: "Migration 0014's two owner switches (may the CEO respond in the tracker; is a response binding). Set by the owner by hand in each project, never by a restore." },
  "deal_desk_private.decision_moving": { backup: false, why: "Migration 0014's mark that a transaction is moving a deal's decisions to or from the trash: always empty outside that transaction." },
};
/** Not tables, but worth saying in the same place. */
export const NOT_IN_TABLES = {
  "auth.users": "Logins themselves (passwords, sessions, email addresses). Supabase keeps them; only each login's id, whether its access was removed, and the username/name/role saved for a removed login are recorded, to help match people.",
  "storage": "The deal desk stores no files in Supabase Storage (documents are SharePoint links, which are backed up as links).",
  "functions and secrets": "Edge Function code is in this repository; their secrets (Resend, Kensho, Cloudflare) are not backed up: keep them in your password manager.",
};
export const TABLES = Object.keys(COVERAGE).filter((t) => COVERAGE[t].backup);
/** Written back by a restore, in this order: referenced records before the ones that point at them (deals name
    bankers, notes name deals and bankers), settings last. */
export const RESTORE_TABLES = ["bankers", "deals", "notes", "settings"];
/** The trash (0012), written back after those, entries before the rows that name them. */
export const TRASH_TABLES = ["archives", "archived_bankers", "archived_deals", "archived_notes"];
/** The decision queue (0014): live requests and their timelines after the tracker, the trash's after the trash. Written
    only through restore_decisions() (service key), which adds rows that are missing and never changes one. */
export const DECISION_TABLES = ["decisions", "decision_events", "archived_decisions", "archived_decision_events"];

export const FORMAT = "ascot-deal-desk-backup";
/** What's inside the encrypted part. 1: {project, createdAt, counts, tables}. 2 adds contents, projectHost, auth, coverage. */
export const CONTENTS_VERSION = 2;
const KDF = { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };
export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const DEFAULT_DIR = join(homedir(), "Documents", "ascot-deal-desk-backups");
export const MIN_PASSPHRASE = 12;

export function encrypt(obj, passphrase) {
  const salt = randomBytes(16), iv = randomBytes(12);
  const key = scryptSync(passphrase, salt, 32, KDF);
  const c = createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([c.update(JSON.stringify(obj), "utf8"), c.final()]);
  return JSON.stringify({ format: FORMAT, v: 1, kdf: "scrypt", N: KDF.N, r: KDF.r, p: KDF.p,
    salt: salt.toString("base64"), iv: iv.toString("base64"), tag: c.getAuthTag().toString("base64"), data: data.toString("base64") }) + "\n";
}

const DAMAGED = "This backup file is damaged or incomplete (it may have been cut short while copying). Use another copy.";
const b64 = (s, len) => { if (typeof s !== "string" || !/^[A-Za-z0-9+/]*={0,2}$/.test(s)) return null; const b = Buffer.from(s, "base64"); return len == null || b.length === len ? b : null; };
const pow2 = (n) => Number.isInteger(n) && n >= 2 ** 14 && n <= 2 ** 20 && (n & (n - 1)) === 0;

/** Opens a backup file. Every failure is one plain sentence; nothing is written anywhere. */
export function decrypt(text, passphrase) {
  if (typeof text !== "string" || !text.trim()) throw new Error("This file is empty: it isn't a deal desk backup.");
  let f;
  try { f = JSON.parse(text); } catch {
    throw new Error(text.trimStart().startsWith(`{"format":"${FORMAT}"`) ? DAMAGED : "This isn't a deal desk backup file.");
  }
  if (!f || typeof f !== "object" || f.format !== FORMAT) throw new Error("This isn't a deal desk backup file.");
  if (f.v !== 1) throw new Error("This isn't a deal desk backup file (or it's from a newer version).");
  const salt = b64(f.salt, 16), iv = b64(f.iv, 12), tag = b64(f.tag, 16), data = b64(f.data);
  if (f.kdf !== "scrypt" || !pow2(f.N) || f.r !== 8 || f.p !== 1 || !salt || !iv || !tag || !data || !data.length) throw new Error(DAMAGED);
  // Opening needs 128 * N * r bytes; this tool allows KDF.maxmem (256 MB, room for the N = 2^17 it writes, not 2^18).
  if (128 * f.N * f.r >= KDF.maxmem) throw new Error("This backup file's key setting needs more memory to open than this tool allows. Backups made by this tool never do, so the file may be damaged or made by something else.");
  if (typeof passphrase !== "string" || !passphrase) throw new Error("Wrong passphrase, or the file has been changed.");
  const key = scryptSync(passphrase, salt, 32, { N: f.N, r: f.r, p: f.p, maxmem: KDF.maxmem });
  const d = createDecipheriv("aes-256-gcm", key, iv);
  d.setAuthTag(tag);
  let out;
  try { out = JSON.parse(Buffer.concat([d.update(data), d.final()]).toString("utf8")); }
  catch { throw new Error("Wrong passphrase, or the file has been changed."); }
  if (!out || typeof out !== "object" || !out.tables || typeof out.tables !== "object") throw new Error("This file opened, but it doesn't hold deal desk tables.");
  return out;
}

/** Reads the envelope only (no passphrase): enough for `backup status` to tell a whole file from a broken one. */
export function looksWhole(text) {
  try { const f = JSON.parse(text); return f.format === FORMAT && f.v === 1 && !!b64(f.salt, 16) && !!b64(f.iv, 12) && !!b64(f.tag, 16) && !!b64(f.data); } catch { return false; }
}

/** Refuse to write backups inside the repository folder (it's public on GitHub). */
export function checkOutDir(dir) {
  const abs = resolve(dir), rel = relative(REPO_ROOT, abs);
  if (rel === "" || (!rel.startsWith("..") && !isAbsolute(rel))) throw new Error(`Backups can't go inside the repository folder (${REPO_ROOT}): it's published on GitHub. Choose a folder outside it.`);
  return abs;
}

/** The passphrase from BACKUP_PASSPHRASE (scheduled runs), never from the command line. null when it isn't set. */
export function passphraseFromEnv(env = process.env) {
  const p = env.BACKUP_PASSPHRASE;
  if (p == null || p === "") return null;
  if (p.length < MIN_PASSPHRASE) throw new Error(`BACKUP_PASSPHRASE is shorter than ${MIN_PASSPHRASE} characters. Use a longer one.`);
  return p;
}

/** Writes the file whole or not at all: to a ".partial" name first, then renamed. Then opens it again to check it. */
export function writeBackup(dir, name, payload, passphrase) {
  const file = join(dir, name), tmp = file + ".partial";
  try {
    writeFileSync(tmp, encrypt(payload, passphrase), { mode: 0o600 });
    const back = decrypt(readFileSync(tmp, "utf8"), passphrase);
    for (const t of Object.keys(payload.tables)) if ((back.tables[t] || []).length !== payload.tables[t].length) throw new Error(`the saved file didn't read back the same (${t})`);
    renameSync(tmp, file);
  } catch (e) { try { unlinkSync(tmp); } catch {} throw new Error(`Couldn't save the backup: ${e.message}`); }
  return file;
}

export const missing = (e) => e && (e.code === "PGRST205" || e.code === "42P01" || /does not exist|schema cache/i.test(e.message || ""));

/** Every table's key, for reading it in key order (one page after another by "key greater than the last one read").
    All of them are "id" today (text for the tracker and the trash, a number for history and archived_history, a uuid
    for profiles and restore_runs); a table with another key says so in COVERAGE (key). */
export const keyOf = (t) => (COVERAGE[t] && COVERAGE[t].key) || "id";
export const PAGE = 1000;
/** How many times a backup reads everything again when the trash changed while it was reading. */
export const ATTEMPTS = 3;

/** Every row of one table, 1,000 at a time in key order: each page starts after the last key read, so a row deleted or
    moved away meanwhile never makes a later page skip a row that is still there. null when the table doesn't exist. */
async function readTable(sb, t, cols = "*") {
  const key = keyOf(t), rows = [];
  for (let last = null; ;) {
    let q = sb.from(t).select(cols).order(key, { ascending: true });
    if (last !== null) q = q.gt(key, last);
    const { data, error } = await q.limit(PAGE);
    if (error) { if (missing(error) && !rows.length && last === null) return null; throw new Error(`Couldn't read ${t}: ${error.message}`); }
    rows.push(...(data || []));
    if (!data || data.length < PAGE) return rows;
    last = data[data.length - 1][key];
  }
}

/** The trash's entries and the decision queue as a fingerprint: each trash entry's id, whether it is open or restored,
    and its times; each decision request's version and every event's id. A move to the trash, a restore or a decision
    recorded changes it. null when the project has neither (0012 and 0014 not run). */
async function trashFingerprint(sb) {
  const rows = await readTable(sb, "archives", "id,archived_at,restored_at");
  // The decision queue (0014) too: a decision recorded while the tables are read would leave a request and its
  // timeline disagreeing in the file (a decided request restored as open). Each request's version, and every event.
  const dec = await readTable(sb, "decisions", "id,status,updated_at"), ev = await readTable(sb, "decision_events", "id");
  const parts = [rows && rows.map((r) => [r.id, r.archived_at, r.restored_at]), dec && dec.map((r) => [r.id, r.status, r.updated_at]), ev && ev.map((r) => r.id)];
  return parts.some(Boolean) ? JSON.stringify(parts) : null;
}

/** The order the tables are read in: a table whose rows point at others before the ones they point at (notes before
    deals and bankers, deals before bankers; the trash's notes before its deals and bankers). A record added while the
    backup reads is then either in the file with everything it points at, or not in it: a note on a deal added after
    "deals" was read was added after "notes" was read too, so neither is in the file, a state the project was in.
    That is enough without a wider fingerprint because, with 0012, nothing a note points at leaves the tracker except
    by moving to the trash (a Corp Dev delete goes there too), which the trash fingerprint catches and reads again for.
    What it does not cover: a record deleted for good while the backup reads (a project without 0012, or the service
    key's own deletes), which can leave a note read before its deal was deleted; the next backup is whole. */
const READ_FIRST = ["notes", "archived_notes", "deals", "archived_deals", "bankers", "archived_bankers"];
export const readOrder = (tables) => [...tables].sort((a, b) => rank(a) - rank(b));
const rank = (t) => { const i = READ_FIRST.indexOf(t); return i < 0 ? READ_FIRST.length : i; };

/** Read every row of each table. Tables that don't exist yet (history, settings, restore_runs, the trash) are skipped.
    A record moved to the trash or restored while the tables are read would be in neither part of the file (or in both),
    so the trash is fingerprinted before and after: if it changed, the read is thrown away and done again, up to
    ATTEMPTS times; then it fails, and no file is written from an inconsistent read. */
export async function dump(sb, tables = TABLES, { attempts = ATTEMPTS, order = "children first" } = {}) {
  for (let i = 1; i <= attempts; i++) {
    const before = await trashFingerprint(sb);
    const got = {}, missingT = new Set();
    // "as listed" is only for a test's teeth (tests/scripts/prop_backup_restore.test.mjs)
    for (const t of order === "as listed" ? tables : readOrder(tables)) { const rows = await readTable(sb, t); if (rows === null) missingT.add(t); else got[t] = rows; }
    const after = await trashFingerprint(sb);
    if (before === after) {
      const out = {}; for (const t of tables) if (t in got) out[t] = got[t];   // the file keeps the usual table order
      return { tables: out, skipped: tables.filter((t) => missingT.has(t)), attempts: i };
    }
  }
  throw new Error(`Someone moved records to the trash or restored them while the tables were being read, ${attempts} times in a row, so nothing was saved. Try again in a few minutes.`);
}

/**
 * The logins Supabase Auth holds, reduced to what helps match people in another project: the id, whether the
 * Cloudflare sign-on function removed its access (and the username, name and role it saved then), and whether it
 * signs in through Cloudflare. Never an email address, password or token. Returns null if Auth can't be listed.
 */
export async function dumpAuth(sb) {
  const out = [];
  try {
    for (let page = 1; page < 1000; page++) {
      const { data, error } = await sb.auth.admin.listUsers({ page, perPage: 200 });
      if (error) return null;
      const users = data?.users || [];
      for (const u of users) {
        const m = u.app_metadata || {}, p = m.dealdesk_profile;
        out.push({ id: String(u.id), cloudflare: m.dealdesk_signon === "cloudflare", removed: !!m.dealdesk_removed,
          ...(p && typeof p === "object" ? { saved: { username: String(p.username || ""), display_name: String(p.display_name || ""), role: String(p.role || "") } } : {}) });
      }
      if (users.length < 200) break;
    }
  } catch { return null; }
  return out;
}

export const counts = (tables) => Object.fromEntries(Object.entries(tables).map(([t, r]) => [t, r.length]));
export const stamp = (d = new Date()) => d.toISOString().slice(0, 16).replace("T", "-").replace(":", "");
export const cleanUrl = (u) => String(u || "").trim().replace(/\/+$/, "").replace(/\/(rest|auth)\/v1$/, "");
export const hostOf = (u) => { try { return new URL(cleanUrl(u)).host; } catch { return ""; } };

/** Backup files in a folder, newest first, by the time in their name (UTC, as written by stamp()). */
export function backupFiles(names) {
  return names.map((n) => ({ n, m: /^ascot-deal-desk-(\d{4})-(\d{2})-(\d{2})-(\d{2})(\d{2})(?:-(\d+))?\.enc$/.exec(basename(n)) }))
    .filter((x) => x.m).map(({ n, m }) => ({ name: n, at: new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5])), seq: +(m[6] || 1) }))
    .sort((a, b) => b.at - a.at || b.seq - a.seq);   // two in the same minute: "-2" is the later one
}
