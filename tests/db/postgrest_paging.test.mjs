// The page's paged reader (readPaged in web/index.html), run through a REAL PostgREST in front of the throwaway
// database: the same server software Supabase puts in front of Postgres. The browser suites prove the reader against
// tests/web/mock-supabase.js; this proves the request it actually sends (the or(...) filter on (updated_at, id), its
// quoting, the two-column order and the 1,000-row cap) is accepted and returns every row once.
//
// Optional: needs a PostgREST binary. Set POSTGREST_BIN to its path (a static release from
// https://github.com/PostgREST/postgrest/releases; this suite downloads nothing). Without it, or without PostgreSQL,
// the suite prints one "skipped" line and passes.
import { spawn } from "node:child_process";
import { createHmac } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PostgrestClient } from "@supabase/postgrest-js";
import { startDb, skipWithoutPostgres, checker, ROOT, LOGINS } from "./harness.mjs";

skipWithoutPostgres("db/postgrest_paging");
const BIN = process.env.POSTGREST_BIN;
if (!BIN || !existsSync(BIN)) {
  console.log("db/postgrest_paging: skipped (set POSTGREST_BIN to a PostgREST binary to run the page's paging through the real thing)");
  console.log("0 passed, 0 failed");
  process.exit(0);
}
const { ok, done } = checker();

// The reader exactly as the page has it: cut from web/index.html, so this suite can never drift from the page.
const page = readFileSync(join(ROOT, "web", "index.html"), "utf8");
const cut = (from, to) => { const i = page.indexOf(from), j = page.indexOf(to, i); if (i < 0 || j < 0) throw new Error("Couldn't find " + from + " in web/index.html"); return page.slice(i, j); };
const DATA_COLS = (page.match(/DATA_COLS="([^"]+)"/) || [])[1], DATA_PAGE = +(page.match(/DATA_PAGE=(\d+)/) || [])[1];
ok("found the page's reader and its settings", !!DATA_COLS && DATA_PAGE === 1000, { DATA_COLS, DATA_PAGE });
const readPaged = new Function("DATA_PAGE", cut("const pgQuote", "function dataFresh") + "\nreturn readPaged;")(DATA_PAGE);

const SECRET = "throwaway-secret-for-a-local-test-only-0123456789abcdef";
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (claims) => { const h = b64({ alg: "HS256", typ: "JWT" }), p = b64({ ...claims, exp: Math.floor(Date.now() / 1000) + 3600 }); return `${h}.${p}.${createHmac("sha256", SECRET).update(`${h}.${p}`).digest("base64url")}`; };
const must = (r) => { if (!r.ok) throw new Error(JSON.stringify(r.error)); };

const db = startDb(); let proc = null, conf = null;
try {
  for (const r of db.applyMigrations()) if (!r.ok) throw new Error("migration failed: " + r.file + " " + JSON.stringify(r.error));
  db.seedLogins();
  // 2,500 notes written by one statement share one updated_at (now() is fixed inside a transaction); 300 more later.
  db.asSync("service", (q) => must(q(`insert into public.deals (id, doc) values ('d1', '{"codename":"Project Harbor","stage":"LOI"}')`)));
  db.asSync("service", (q) => must(q(`insert into public.notes (id, doc) select 'n' || lpad(g::text, 5, '0'), jsonb_build_object('kind','Update','text','made-up note ' || g,'dealId','d1') from generate_series(1, 2500) g`)));
  db.asSync("service", (q) => must(q(`insert into public.notes (id, doc) select 'm' || lpad(g::text, 5, '0'), jsonb_build_object('kind','Call','text','later note ' || g,'dealId','d1') from generate_series(1, 300) g`)));
  const seeded = db.rows(`select count(distinct updated_at)::int as times, count(*)::int as n from public.notes`)[0];
  ok("seeded 2,800 notes, 2,500 of them sharing one timestamp across page boundaries", seeded.n === 2800 && seeded.times === 2, seeded);

  const port = 31000 + Math.floor(Math.random() * 20000);
  conf = mkdtempSync(join(tmpdir(), "deal-desk-pgrst-"));
  writeFileSync(join(conf, "postgrest.conf"), [`db-uri = "postgres://authenticator@/postgres?host=${db.sock}&port=${db.port}"`, `db-schemas = "public"`, `db-anon-role = "anon"`,
    `jwt-secret = "${SECRET}"`, `server-host = "127.0.0.1"`, `server-port = ${port}`, `db-max-rows = 1000`].join("\n") + "\n");
  proc = spawn(BIN, [join(conf, "postgrest.conf")], { stdio: "ignore", env: { PATH: process.env.PATH || "" } });
  const base = `http://127.0.0.1:${port}`; let up = false;
  for (let i = 0; i < 80 && !up; i++) { try { up = (await fetch(base + "/")).status < 500; } catch { /* not listening yet */ } if (!up) await new Promise((r) => setTimeout(r, 250)); }
  ok("PostgREST started in front of the throwaway database", up);
  const client = (who) => new PostgrestClient(base, { headers: { Authorization: "Bearer " + jwt({ role: "authenticated", sub: LOGINS[who].id }) } });
  const read = async (who, table) => { const c = client(who); let pages = 0;
    try { const r = await readPaged(() => { pages++; return c.from(table).select(DATA_COLS); }, "updated_at"); return { rows: r.rows, pages }; }
    catch (e) { return { error: { message: e && e.message, code: e && e.code, details: e && e.details } }; } };

  for (const who of ["corpdev", "ceo"]) {
    const r = await read(who, "notes");
    ok(`${who}: every page of notes is accepted`, !r.error, r.error);
    if (!r.error) ok(`${who}: all 2,800 notes, none twice, none missed`, r.rows.length === 2800 && new Set(r.rows.map((x) => x.id)).size === 2800, { n: r.rows.length, pages: r.pages });
    const d = await read(who, "deals");
    ok(`${who}: a small table reads too, including its second, filtered request`, !d.error && d.rows.length === 1 && d.pages === 2, d.error || { n: d.rows.length, pages: d.pages });
  }
  { const { data, error } = await client("corpdev").from("notes").select("id");
    ok("an unpaged read is cut at 1,000 rows without an error (why the page must page)", !error && data.length === 1000, error || data.length); }
  { const ids = Array.from({ length: 100 }, (_, i) => "n" + String(i + 1).padStart(5, "0"));
    const { data, error } = await client("corpdev").from("notes").select(DATA_COLS).in("id", ids);
    ok("a targeted refresh of 100 ids is accepted", !error && data.length === 100, error || (data && data.length)); }
  db.asSync("service", (q) => must(q(`insert into public.notes (id, doc) values ('odd,id."x"(1)', '{"kind":"Update","text":"odd id","dealId":"d1"}'), ('zz last', '{"kind":"Update","text":"an id with a space","dealId":"d1"}')`)));
  { const r = await read("corpdev", "notes");
    ok("ids with commas, dots, quotes, brackets and spaces page correctly", !r.error && r.rows.length === 2802 && new Set(r.rows.map((x) => x.id)).size === 2802, r.error || { n: r.rows.length }); }
  { const r = await read("noprofile", "notes"); ok("a login with no profile reads nothing, without an error", !r.error && r.rows.length === 0, r.error || { n: r.rows.length }); }
} finally {
  if (proc) proc.kill();
  if (conf) rmSync(conf, { recursive: true, force: true });
  db.close();
}
done();
