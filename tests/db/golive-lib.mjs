// TEST ONLY. Shared by the go-live suites (tests/db/golive*.test.mjs): what each login can do, measured the same way
// before and after a migration; the page's own writes tried as each login; and the real backup and restore scripts
// run against a harness database through tests/db/rest-bridge.mjs.
import { spawn } from "node:child_process";
import { mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { ROOT, LOGINS, lit } from "./harness.mjs";
import { startBridge } from "./rest-bridge.mjs";
import { cellOf } from "./permission-matrix.mjs";

export const PASSPHRASE = "a long synthetic passphrase for the rehearsal";
export const WHO = ["corpdev", "corpdev2", "ceo", "noprofile", "anon"];

/** {"table/login": "select|insert|update|delete"} for the tables given (default: every table in public), each write
 *  tried and rolled back (permission-matrix.mjs cellOf). */
export function matrix(db, tables = null, who = WHO) {
  const ts = tables || db.rows(`select tablename from pg_tables where schemaname = 'public' order by 1`).map((x) => x.tablename);
  const out = {};
  for (const t of ts) for (const w of who) { const c = cellOf(db, w, t); out[`${t}/${w}`] = `${c.select}|${c.insert}|${c.update}|${c.delete}`; }
  return out;
}
export const changed = (a, b) => Object.keys({ ...a, ...b }).filter((k) => a[k] !== b[k]).map((k) => `${k}: ${a[k] ?? "(none)"} -> ${b[k] ?? "(none)"}`);

/** The page's own writes and reads, as each login, every write rolled back: what a person can still do. `deal` is a
 *  deal with a question and an ordinary note on it. */
export function behaviours(db, deal) {
  const J = (o) => lit(JSON.stringify(o)), now = Date.now();
  const tryIt = (who, sql) => { const r = db.q(who, { rollback: true }).count(sql); return r.error ? r.error.code : `n=${r.n}`; };
  const q = (extra) => ({ kind: "Question", text: "Where are we on price?", dealId: deal, createdAt: now, authorId: LOGINS.ceo.id, authorName: LOGINS.ceo.name, ...extra });
  const someQ = db.rows(`select id from public.notes where doc->>'kind' = 'Question' and doc->>'dealId' = ${lit(deal)} and not (doc ? 'replyTo') order by id limit 1`)[0]?.id;
  const someNote = db.rows(`select id from public.notes where doc->>'dealId' = ${lit(deal)} and doc->>'kind' = 'Update' order by id limit 1`)[0]?.id;
  if (!someQ || !someNote) throw new Error("behaviours(): the deal needs a question and an Update note");
  const count = (who, t) => db.q(who).rows(`select count(*)::int as n from public.${t}`).rows?.[0]?.n;
  return {
    "the CEO asks a question (the page's payload)": tryIt("ceo", `insert into public.notes (id, doc) values ('qnew1', ${J(q())})`),
    "the CEO follows up": tryIt("ceo", `insert into public.notes (id, doc) values ('qnew2', ${J(q({ replyTo: someQ }))})`),
    "the CEO edits a deal": tryIt("ceo", `update public.deals set doc = doc || '{"stage":"Dead"}' where id = ${lit(deal)}`),
    "the CEO deletes a note": tryIt("ceo", `delete from public.notes where id = ${lit(someNote)}`),
    "the CEO writes an ordinary note": tryIt("ceo", `insert into public.notes (id, doc) values ('nnew1', ${J({ kind: "Update", text: "x", dealId: deal, createdAt: now, authorId: LOGINS.ceo.id, authorName: LOGINS.ceo.name })})`),
    "Corp Dev answers": tryIt("corpdev", `insert into public.notes (id, doc) values ('anew1', ${J({ kind: "Answer", text: "Agreed.", dealId: deal, replyTo: someQ, createdAt: now, authorId: LOGINS.corpdev.id, authorName: LOGINS.corpdev.name })})`),
    "Corp Dev marks a question answered": tryIt("corpdev", `update public.notes set doc = doc || '{"closedAt": ${now}}' where id = ${lit(someQ)}`),
    "Corp Dev saves a deal (compare-and-set)": tryIt("corpdev2", `update public.deals set doc = doc || '{"keyStats":"changed by the check"}' where id = ${lit(deal)} and updated_at = (select updated_at from public.deals where id = ${lit(deal)})`),
    "Corp Dev adds a deal": tryIt("corpdev", `insert into public.deals (id, doc) values ('dnew1', '{"codename":"Project New"}')`),
    "Corp Dev adds a note": tryIt("corpdev", `insert into public.notes (id, doc) values ('nnew2', ${J({ kind: "Call", text: "x", dealId: deal, createdAt: now, authorId: LOGINS.corpdev.id, authorName: LOGINS.corpdev.name })})`),
    "Corp Dev deletes a note": tryIt("corpdev", `delete from public.notes where id = ${lit(someNote)}`),
    "Corp Dev saves a settings row": tryIt("corpdev", `update public.settings set doc = doc || '{"x":1}' where id = 'links'`),
    "a login with no profile reads deals": String(db.q("noprofile").rows(`select id from public.deals limit 1`).rows?.length),
    "an anonymous visitor reads deals": db.q("anon").rows(`select id from public.deals limit 1`).error?.code || "rows",
    "the CEO reads deals / notes / history": ["deals", "notes", "history"].map((t) => count("ceo", t)).join("/"),
    "Corp Dev reads deals / notes / history": ["deals", "notes", "history"].map((t) => count("corpdev", t)).join("/"),
  };
}

/** Runs one of the repository's scripts against a bridge (or anything with childEnv()), as the owner would: from the
 *  repository folder, the passphrase from BACKUP_PASSPHRASE unless `typed` gives what to type at the prompts: a list
 *  of [what the prompt says, what to type], each typed only once its prompt has been printed (so a slow machine can't
 *  get ahead of, or behind, the script). With `npm`, through `npm run <script> --` exactly as the README writes it. */
export const runScript = (target, script, args = [], { typed = null, env = {}, npm = false } = {}) => new Promise((res) => {
  const e = target.childEnv({ ...(typed == null ? { BACKUP_PASSPHRASE: PASSPHRASE } : {}), ...env });
  const p = npm ? spawn("npm", ["run", "--silent", script.replace(/\.mjs$/, ""), "--", ...args], { cwd: ROOT, env: e, stdio: ["pipe", "pipe", "pipe"] })
    : spawn(process.execPath, [join(ROOT, "scripts", script.endsWith(".mjs") ? script : script + ".mjs"), ...args], { cwd: ROOT, env: e, stdio: ["pipe", "pipe", "pipe"] });
  let so = "", se = "", i = 0, seen = 0;
  const feed = () => { while (typed && i < typed.length) { const at = so.indexOf(typed[i][0], seen); if (at < 0) return; seen = at + typed[i][0].length; p.stdin.write(typed[i][1] + "\n"); i++; } if (typed && i === typed.length) { i++; setTimeout(() => p.stdin.end(), 200); } };
  p.stdout.on("data", (c) => { so += c; feed(); }); p.stderr.on("data", (c) => (se += c));
  if (typed == null) p.stdin.end();
  p.on("close", (code) => res({ code, so, se, typed: typed ? Math.min(i, typed.length) : 0 }));
});

/** `npm run backup` against a database: {code, so, se, file, counts: what it printed per table, requests, writes}. */
export async function backupOf(db, outDir, opts = {}) {
  mkdirSync(outDir, { recursive: true });
  const bridge = await startBridge(db);
  const r = await runScript(bridge, "backup.mjs", ["--out", outDir], opts);
  const requests = bridge.log.length, writes = bridge.log.filter((l) => l.method !== "GET").length;
  await bridge.close();
  const files = readdirSync(outDir).filter((f) => f.endsWith(".enc")).sort();
  return { ...r, requests, writes, file: files.length ? join(outDir, files[files.length - 1]) : null,
    counts: Object.fromEntries([...r.so.matchAll(/^\s+([a-z_]+): (\d+)$/gm)].map((m) => [m[1], +m[2]])), skipped: (/skipped: ([^)]*)\)/.exec(r.so) || [, ""])[1].split(", ").filter(Boolean) };
}
/** Row counts of the tables a backup reads, as the database holds them. */
export const tableCounts = (db, tables) => Object.fromEntries(tables.map((t) => [t, db.rows(`select count(*)::int as n from public.${t}`)[0].n]));
