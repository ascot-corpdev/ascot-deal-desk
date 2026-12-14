// The disposable database for the tests in tests/db/: a throwaway PostgreSQL cluster on this machine, with stand-ins
// for what Supabase provides (tests/db/supabase-stand-ins.sql), the migrations in supabase/migrations/ and helpers to
// act as each login. Plain Node and psql; no npm package.
//
//   import { startDb, findPgBin } from "./harness.mjs";
//   const db = startDb();                    // fresh cluster, stand-ins applied, nothing else
//   db.applyMigrations();                    // every supabase/migrations/*.sql, in numeric order
//   db.seedLogins();                         // ceo, corpdev1, corpdev2 (as scripts/logins.mjs seed) and a login with no profile
//   await db.as("ceo", async (q) => { const r = q.rows("select id from public.deals"); });
//   db.close();                              // also done on exit, on a thrown error and on Ctrl-C
//
// Safety: it refuses to start while anything that could point at a real database is set (SUPABASE_URL,
// DATABASE_URL, PGHOST and the rest, see FOREIGN below); it starts its own cluster in a new private temporary folder
// with no network listener (a unix socket in that folder only); every psql call names that socket explicitly and
// gets a clean environment; and it checks, once connected, that the server's data folder is the one it created.
import { spawnSync, spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, existsSync, readdirSync, readFileSync, chmodSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
export const ROOT = join(here, "..", "..");
export const MIGRATIONS_DIR = join(ROOT, "supabase", "migrations");
export const STAND_INS = join(here, "supabase-stand-ins.sql");

// ---------- finding PostgreSQL ----------
const NEED = ["initdb", "pg_ctl", "postgres", "psql", "pg_dump"];
const complete = (dir) => !!dir && NEED.every((b) => existsSync(join(dir, b)));
/** The folder holding initdb, pg_ctl, postgres, psql and pg_dump: $PG_BIN, then `pg_config --bindir`, then the
 *  newest /usr/lib/postgresql/<n>/bin (Debian and Ubuntu, GitHub's runners included). null when none is found. */
export function findPgBin(env = process.env) {
  if (env.PG_BIN) return complete(env.PG_BIN) ? env.PG_BIN : null;   // set but wrong: say not found rather than guess
  const r = spawnSync("pg_config", ["--bindir"], { encoding: "utf8" });
  if (r.status === 0 && complete(r.stdout.trim())) return r.stdout.trim();
  const base = "/usr/lib/postgresql";
  if (existsSync(base)) {
    const versions = readdirSync(base).filter((v) => /^\d+$/.test(v)).sort((a, b) => b - a);
    for (const v of versions) if (complete(join(base, v, "bin"))) return join(base, v, "bin");
  }
  return null;
}

// ---------- refusing anything that could aim this at a real database ----------
export const FOREIGN = [
  "SUPABASE_URL", "SUPABASE_DB_URL", "SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY",
  "DATABASE_URL", "POSTGRES_URL", "POSTGRES_URL_NON_POOLING", "POSTGRES_PRISMA_URL",
  "PGHOST", "PGHOSTADDR", "PGPORT", "PGDATABASE", "PGUSER", "PGPASSWORD", "PGSERVICE", "PGSERVICEFILE", "PGPASSFILE",
];
/** Throws when any of FOREIGN is set: the harness never reads them, but a mistake (or psql) could. */
export function refuseForeignTargets(env = process.env) {
  const set = FOREIGN.filter((k) => String(env[k] ?? "").trim() !== "");
  if (set.length) throw new Error(`The database tests refuse to run while ${set.join(", ")} ${set.length > 1 ? "are" : "is"} set: they only ever use a throwaway database they create themselves, and will not run where a real one could be reached by mistake. Unset ${set.length > 1 ? "them" : "it"} for this run.`);
}

// ---------- running as an unprivileged user when we are root ----------
const isRoot = typeof process.getuid === "function" && process.getuid() === 0;
const which = (cmd) => spawnSync("sh", ["-c", `command -v ${cmd}`], { encoding: "utf8" }).stdout.trim() || null;
function userExists(u) { return spawnSync("id", ["-u", u], { stdio: "ignore" }).status === 0; }
/** Postgres will not run as root. As root, the server runs as $PG_RUN_AS, else "postgres", else "nobody". */
function serverUser() {
  if (!isRoot) return null;
  for (const u of [process.env.PG_RUN_AS, "postgres", "nobody"]) if (u && userExists(u)) return u;
  throw new Error("Running as root and found no unprivileged user to run Postgres as (set PG_RUN_AS).");
}
const sq = (s) => "'" + String(s).replace(/'/g, "'\\''") + "'";   // shell quoting
function asServerUser(user, cmd, args) {
  if (!user) return [cmd, args];
  const runuser = which("runuser"), setpriv = which("setpriv");
  if (runuser) return [runuser, ["-u", user, "--", cmd, ...args]];
  if (setpriv) {
    const uid = spawnSync("id", ["-u", user], { encoding: "utf8" }).stdout.trim(), gid = spawnSync("id", ["-g", user], { encoding: "utf8" }).stdout.trim();
    return [setpriv, [`--reuid=${uid}`, `--regid=${gid}`, "--init-groups", cmd, ...args]];
  }
  return ["su", ["-s", "/bin/sh", user, "-c", [cmd, ...args].map(sq).join(" ")]];
}

// The only environment a child process gets: no PG* variable, no URL, no key.
const cleanEnv = () => ({ PATH: process.env.PATH || "/usr/bin:/bin", LANG: "C.UTF-8", LC_ALL: "C.UTF-8", TZ: "UTC", HOME: process.env.HOME || "/tmp" });

// ---------- the logins the tests act as ----------
// Made up. The three seeded as scripts/logins.mjs seed does (usernames, display names, roles), plus a login that has
// an auth user but no profile (as after the signin function removes someone's access, or before a profile is added).
export const LOGINS = {
  ceo:       { id: "00000000-0000-4000-8000-00000000c001", username: "ceo",      name: "CEO",        role: "ceo" },
  corpdev:   { id: "00000000-0000-4000-8000-00000000d001", username: "corpdev1", name: "Corp Dev 1", role: "corpdev" },
  corpdev2:  { id: "00000000-0000-4000-8000-00000000d002", username: "corpdev2", name: "Corp Dev 2", role: "corpdev" },
  noprofile: { id: "00000000-0000-4000-8000-00000000e001", username: "former",   name: "Former",     role: null },
};
export const EMAIL_DOMAIN = "example.test";

/** The role and JWT claims PostgREST would use for a request from this login: a name from LOGINS, "anon", "service",
 *  or any other signed-in user by id ({ id, username }), e.g. in a project seeded with its own logins. */
export function claimsFor(who) {
  if (who === "anon") return { role: "anon", claims: { role: "anon", iss: "supabase-test" } };
  if (who === "service") return { role: "service_role", claims: { role: "service_role", iss: "supabase-test" } };
  const u = who && typeof who === "object" && typeof who.id === "string" ? { username: "user", ...who } : LOGINS[who];
  if (!u) throw new Error(`Unknown login "${who}": use ${[...Object.keys(LOGINS), "anon", "service"].join(", ")}, or { id }`);
  return { role: "authenticated", claims: { sub: u.id, role: "authenticated", aud: "authenticated", email: `${u.username}@${EMAIL_DOMAIN}`, app_metadata: { provider: "email" }, user_metadata: { username: u.username }, is_anonymous: false, iss: "supabase-test" } };
}

export const lit = (v) => v == null ? "null" : "'" + String(v).replace(/'/g, "''") + "'";   // SQL literal
const parseErr = (stderr) => {
  const m = /ERROR:\s+([0-9A-Z]{5}):\s+([^\n]*)/.exec(stderr || "");
  return m ? { code: m[1], message: m[2] } : { code: "unknown", message: (stderr || "").trim().split("\n")[0] || "psql failed" };
};

/** Starts a fresh cluster with the stand-ins applied. Synchronous; stopped and removed by close(), on exit,
 *  on an uncaught error, and on SIGINT / SIGTERM / SIGHUP. A watchdog removes it if this process is killed outright. */
export function startDb({ standIns = true } = {}) {
  refuseForeignTargets();
  const bin = findPgBin();
  if (!bin) throw new Error("PostgreSQL not found (set PG_BIN to the folder holding initdb, pg_ctl, postgres and psql).");
  const user = serverUser();
  const base = mkdtempSync(join(process.env.DB_TMP || tmpdir(), "deal-desk-db-"));
  chmodSync(base, 0o700);
  const data = join(base, "data"), sock = join(base, "sock"), logFile = join(base, "server.log");
  mkdirSync(sock);
  if (user) {
    const c = spawnSync("chown", ["-R", user, base]);
    if (c.status !== 0) { rmSync(base, { recursive: true, force: true }); throw new Error("Could not hand the temporary folder to " + user); }
  }
  const port = 20000 + Math.floor(Math.random() * 40000);   // names the socket file only; there is no TCP listener
  const server = (cmd, args) => {
    const [c, a] = asServerUser(user, join(bin, cmd), args);
    return spawnSync(c, a, { encoding: "utf8", env: cleanEnv(), cwd: base, timeout: 120_000 });
  };

  let stopped = false, watchdog = null;
  const stopCmd = asServerUser(user, join(bin, "pg_ctl"), ["-D", data, "stop", "-m", "immediate", "-w", "-t", "30"]);
  function stop(mode = "fast") {
    if (stopped) return; stopped = true;
    if (existsSync(join(data, "postmaster.pid"))) server("pg_ctl", ["-D", data, "stop", "-m", mode, "-w", "-t", "30"]);
    rmSync(base, { recursive: true, force: true });
    if (watchdog) { try { process.kill(watchdog.pid); } catch { /* already gone */ } }
    process.off("exit", onExit); for (const s of SIGNALS) process.off(s, onSignal);
  }
  const SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"];
  const onExit = () => stop("immediate");
  const onSignal = (sig) => { stop("immediate"); process.exit(sig === "SIGINT" ? 130 : 143); };
  process.on("exit", onExit); for (const s of SIGNALS) process.on(s, onSignal);

  try {
    // C.UTF-8 sorts text by code point, as the browser mock does (unsure which collation a given Supabase project
    // uses; ordering of plain lowercase ids is the same either way). Where C.UTF-8 doesn't exist (older macOS), C.
    const initdb = (locale) => server("initdb", ["-D", data, "-U", "supabase_admin", "--auth=trust", "--encoding=UTF8", `--locale=${locale}`, "--no-sync"]);
    let init = initdb("C.UTF-8");
    if (init.status !== 0 && /locale/i.test(init.stderr)) { rmSync(data, { recursive: true, force: true }); init = initdb("C"); }
    if (init.status !== 0) throw new Error("initdb failed:\n" + init.stdout + init.stderr);
    // -h '' : no TCP listener at all. -k : the socket lives in our private folder only. -F : no fsync (throwaway).
    const opts = `-h '' -k ${sq(sock)} -p ${port} -F -c wal_level=logical -c max_connections=30`;
    const st = server("pg_ctl", ["-D", data, "-l", logFile, "-o", opts, "-w", "-t", "60", "start"]);
    if (st.status !== 0) throw new Error("Postgres did not start:\n" + st.stdout + st.stderr + (existsSync(logFile) ? readFileSync(logFile, "utf8") : ""));
    // If this process is killed outright (no exit handler runs), stop the server and remove the folder anyway.
    const script = `while kill -0 ${process.pid} 2>/dev/null; do sleep 1; done; ${[stopCmd[0], ...stopCmd[1]].map(sq).join(" ")} >/dev/null 2>&1; rm -rf -- ${sq(base)}`;
    watchdog = spawn("sh", ["-c", script], { detached: true, stdio: "ignore", env: cleanEnv() });
    watchdog.unref();
  } catch (e) { stop("immediate"); throw e; }

  const psqlBin = join(bin, "psql");
  /** Runs SQL text through psql as a database role (default: the bootstrap superuser). Never throws for SQL errors. */
  function psql(text, { user: dbUser = "supabase_admin", file = null, single = false } = {}) {
    if (stopped) throw new Error("The database has been stopped.");
    const args = ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose", "-h", sock, "-p", String(port), "-U", dbUser, "-d", "postgres"];
    if (single) args.push("-1");
    args.push("-f", file || "-");
    const r = spawnSync(psqlBin, args, { input: file ? undefined : text, encoding: "utf8", env: cleanEnv(), timeout: 120_000, maxBuffer: 256 * 1024 * 1024 });
    return r.status === 0 ? { ok: true, out: r.stdout, error: null, stderr: r.stderr } : { ok: false, out: r.stdout, error: parseErr(r.stderr), stderr: r.stderr };
  }
  const must = (r, what) => { if (!r.ok) throw new Error(`${what}: ${r.error.code} ${r.error.message}\n${r.stderr || ""}`); return r; };
  /** Rows of a row-returning statement (a select, or insert/update/delete ... returning) as JSON objects. */
  const rowsSql = (sql) => `with _rows as (${sql}) select coalesce(json_agg(_rows), '[]'::json) from _rows;`;
  const parseRows = (r) => r.ok ? { rows: JSON.parse(r.out.trim() || "[]"), error: null } : { rows: null, error: r.error };

  const db = {
    base, data, sock, port, bin, serverUser: user,
    psql,
    /** Statements as a database role (default postgres, as the SQL editor runs). Throws on an error. */
    sql(text, dbUser = "postgres") { return must(psql(text, { user: dbUser }), "SQL failed").out; },
    /** Rows of one row-returning statement as a database role (default the superuser). Throws on an error. */
    rows(sql, dbUser = "supabase_admin") { const r = parseRows(psql(rowsSql(sql), { user: dbUser })); if (r.error) throw new Error(`${r.error.code} ${r.error.message}`); return r.rows; },
    /** Applies one SQL file as postgres, as pasted into the SQL editor: a file with its own begin and commit around
     *  its body (0010 onwards) as it is, statement by statement, so its own transaction decides what applies (a stray
     *  begin or commit shows as a warning); any other file in one transaction, as the editor runs a paste without them.
     *  Returns {ok, error, ownTransaction, warnings: the server's WARNING lines}. */
    applyFile(path, dbUser = "postgres") {
      const own = ownTransaction(readFileSync(path, "utf8"));
      const r = psql(null, { user: dbUser, file: path, single: !own });
      return { ...r, ownTransaction: own, warnings: (r.stderr || "").split("\n").filter((l) => /WARNING/.test(l)) };
    },
    /** Every migration file in numeric order. DB_SKIP_MIGRATIONS=0017 (numbers, comma separated) leaves files out, to run
     *  a suite as on a project that hasn't run them (tests/README.md, "Running without a migration"). */
    migrationFiles() {
      const skip = String(process.env.DB_SKIP_MIGRATIONS || "").split(",").map((x) => parseInt(x, 10)).filter(Number.isFinite);
      return readdirSync(MIGRATIONS_DIR).filter((f) => /^\d+_.*\.sql$/.test(f)).filter((f) => !skip.includes(parseInt(f, 10))).sort((a, b) => parseInt(a, 10) - parseInt(b, 10) || a.localeCompare(b)).map((f) => join(MIGRATIONS_DIR, f));
    },
    /** Every migration in numeric order (or only those numbered upTo and below); stops at the first that fails.
     *  Returns [{file, ok, error, ownTransaction, warnings}]. */
    applyMigrations({ upTo = Infinity } = {}) {
      const out = [];
      for (const f of db.migrationFiles().filter((x) => parseInt(x.slice(MIGRATIONS_DIR.length + 1), 10) <= upTo)) { const r = db.applyFile(f); out.push({ file: f.slice(MIGRATIONS_DIR.length + 1), ok: r.ok, error: r.error, ownTransaction: r.ownTransaction, warnings: r.warnings }); if (!r.ok) break; }
      return out;
    },
    /** The three logins scripts/logins.mjs seeds, and one auth user with no profile. Auth users are written as
     *  Supabase Auth would (directly); profiles through the service role, as the logins script does. */
    seedLogins() {
      const users = Object.values(LOGINS).map((u) => `(${lit(u.id)}, ${lit(u.username + "@" + EMAIL_DOMAIN)}, now(), ${lit(JSON.stringify({ username: u.username }))})`).join(",\n");
      must(psql(`insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ${users} on conflict (id) do nothing;`), "seeding auth.users");
      const profiles = Object.values(LOGINS).filter((u) => u.role).map((u) => `(${lit(u.id)}, ${lit(u.username)}, ${lit(u.name)}, ${lit(u.role)})`).join(",\n");
      const r = db.asSync("service", (q) => q(`insert into public.profiles (id, username, display_name, role) values ${profiles} on conflict (id) do nothing`));
      must(r, "seeding profiles");
    },
    /** Runs fn(q) acting as a login: "corpdev", "corpdev2", "ceo", "noprofile", "anon", or "service" (the service
     *  role, as the functions and scripts use). Each q(...) call is one request: its own transaction, begun with the
     *  role and JWT claims PostgREST would set, committed if it succeeds, rolled back if it fails.
     *    q(sql)            -> {ok, error: {code, message} | null}
     *    q.rows(sql)       -> {rows, error}   (sql: a select, or insert/update/delete ... returning)
     *    q.count(sql)      -> {n, error}      (sql: an insert/update/delete without returning: the rows it touched)  */
    async as(who, fn) { return fn(db.q(who)); },
    asSync(who, fn) { return fn(db.q(who)); },
    /** The q(...) of as(): with {rollback: true}, every request is rolled back instead of committed, so a test can
     *  try a write and leave nothing behind. */
    q(who, { rollback = false } = {}) {
      const { role, claims } = claimsFor(who);
      const begin = `begin;\nset local role ${role};\nset local "request.jwt.claims" to ${lit(JSON.stringify(claims))};\n`;
      const run = (sql) => psql(`${begin}${sql}\n;\n${rollback ? "rollback" : "commit"};\n`, { user: "authenticator" });
      const q = (sql) => { const r = run(sql); return { ok: r.ok, error: r.error }; };
      q.rows = (sql) => parseRows(run(rowsSql(sql)));
      q.count = (sql) => {
        const r = parseRows(run(`with _touched as (${sql} returning 1) select coalesce(json_agg(_rows), '[]'::json) from (select count(*)::int as n from _touched) _rows;`));
        return r.error ? { n: null, error: r.error } : { n: r.rows[0].n, error: null };
      };
      q.who = who;
      return q;
    },
    /** A schema-only dump (tables, policies, grants, functions, triggers, publication membership). */
    schemaDump() { return dump(["--schema-only"]); },
    dataDump() { return dump(["--data-only", "--inserts", "--rows-per-insert=1"]); },
    /** Row counts of every ordinary table outside the system schemas. */
    rowCounts() {
      const tables = db.rows(`select n.nspname || '.' || c.relname as t from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind = 'r' and n.nspname not in ('pg_catalog', 'information_schema') and n.nspname not like 'pg_toast%' order by 1`);
      const out = {};
      for (const { t } of tables) out[t] = db.rows(`select count(*)::int as n from ${t}`)[0].n;
      return out;
    },
    close() { stop("fast"); },
  };
  function dump(extra) {
    const r = spawnSync(join(bin, "pg_dump"), ["-h", sock, "-p", String(port), "-U", "supabase_admin", "-d", "postgres", ...extra], { encoding: "utf8", env: cleanEnv(), maxBuffer: 256 * 1024 * 1024 });
    if (r.status !== 0) throw new Error("pg_dump failed: " + r.stderr);
    // Newer pg_dump releases fence the output with a random \restrict key; it differs on every dump, so drop it.
    return r.stdout.split("\n").filter((l) => !/^\\(un)?restrict /.test(l)).join("\n");
  }

  // Positive identity check: the server we are talking to keeps its data in the folder we just created.
  const where = must(psql("select current_setting('data_directory') || '|' || current_setting('listen_addresses');"), "connecting").out.trim();
  const [dir, listen] = where.split("|");
  const real = (p) => { try { return statSync(p).ino; } catch { return null; } };
  if (real(dir) !== real(data) || listen !== "") { stop("immediate"); throw new Error(`Connected to an unexpected server (${where}); refusing to continue.`); }
  if (standIns) must(psql(null, { file: STAND_INS, single: true }), "applying the Supabase stand-ins");
  return db;
}

/** True when a SQL file's first statement is begin and its last commit (comments aside): it is its own transaction. */
export function ownTransaction(text) {
  const st = String(text).replace(/\/\*[\s\S]*?\*\//g, "").split("\n").filter((l) => l.trim() && !/^\s*--/.test(l)).map((l) => l.trim());
  return st[0] === "begin;" && st[st.length - 1] === "commit;";
}

/** For a suite that tests one migration: one "skipped" line and exit 0 when DB_SKIP_MIGRATIONS leaves it out (a run
 *  "as on a project that hasn't run it", where that suite has nothing to test). */
export function skipWithoutMigration(name, n) {
  const skip = String(process.env.DB_SKIP_MIGRATIONS || "").split(",").map((x) => parseInt(x, 10));
  if (!skip.includes(n)) return;
  console.log(`${name}: skipped (DB_SKIP_MIGRATIONS leaves out ${String(n).padStart(4, "0")}, which this suite tests)`);
  console.log("0 passed, 0 failed");
  process.exit(0);
}

/** True when the database tests must run (REQUIRE_DB_TESTS=1, set by the GitHub workflow, which installs PostgreSQL):
 *  then a missing PostgreSQL fails the run instead of skipping it, so the database tests can't quietly stop running. */
export const dbTestsRequired = (env = process.env) => env.REQUIRE_DB_TESTS === "1";

/** For a suite's first lines: prints one "skipped" line and exits 0 when Postgres is not found (exits 1 instead when
 *  REQUIRE_DB_TESTS=1). */
export function skipWithoutPostgres(name) {
  if (findPgBin()) return;
  if (dbTestsRequired()) {
    console.log(`FAIL ${name}: PostgreSQL not found, and REQUIRE_DB_TESTS=1 says the database tests must run here (set PG_BIN, or install postgresql-16)`);
    console.log("0 passed, 1 failed");
    process.exit(1);
  }
  console.log(`${name}: skipped (PostgreSQL not found; set PG_BIN to the folder holding initdb, pg_ctl, postgres and psql)`);
  console.log("0 passed, 0 failed");
  process.exit(0);
}

/** The ok(name, condition, detail) checks every suite in this repository uses. */
export function checker() {
  const t = { pass: 0, fail: 0 };
  t.ok = (name, cond, detail) => { if (cond) t.pass++; else { t.fail++; console.log("FAIL " + name + (detail === undefined ? "" : " " + JSON.stringify(detail))); } };
  t.done = () => { console.log(`${t.pass} passed, ${t.fail} failed`); process.exitCode = t.fail ? 1 : 0; };
  return t;
}
