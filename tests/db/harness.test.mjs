// The disposable database itself (tests/db/harness.mjs): where it looks for Postgres, that it refuses to run where a
// real database could be reached, that it listens on no network port, that the server never runs as root, and that
// the cluster is stopped and its folder removed however the test process ends (normally, a thrown error, Ctrl-C,
// killed outright).
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { startDb, findPgBin, refuseForeignTargets, FOREIGN, skipWithoutPostgres, checker, ROOT } from "./harness.mjs";

skipWithoutPostgres("db/harness");
const { ok, done } = checker();
const harness = join(ROOT, "tests", "db", "harness.mjs");
// A process still running (a zombie, already exited but not yet reaped by this container's first process, counts as gone).
const alive = (pid) => { try { return !/^\d+ \(.*\) Z/.test(readFileSync(`/proc/${pid}/stat`, "utf8")); } catch { return spawnSync("kill", ["-0", String(pid)]).status === 0 && !existsSync("/proc/self"); } };

// ---------- finding Postgres ----------
const bin = findPgBin();
ok("finds the Postgres binaries", !!bin && existsSync(join(bin, "initdb")), bin);
ok("PG_BIN pointing at a folder without Postgres: not found (rather than a guess)", findPgBin({ PG_BIN: "/nonexistent" }) === null);
ok("PG_BIN pointing at the real folder: used", findPgBin({ PG_BIN: bin }) === bin);
// Without Postgres a suite is skipped (exit 0), unless REQUIRE_DB_TESTS=1 (the GitHub workflow): then it fails.
const skipRun = (extra) => spawnSync(process.execPath, ["--input-type=module", "-e", `import { skipWithoutPostgres } from ${JSON.stringify("file://" + harness)}; skipWithoutPostgres("db/example"); console.log("ran");`], { encoding: "utf8", env: { PATH: process.env.PATH, PG_BIN: "/nonexistent", ...extra } });
const sk = skipRun({}), req = skipRun({ REQUIRE_DB_TESTS: "1" });
ok("no Postgres: the suite says it is skipped and exits 0", sk.status === 0 && /db\/example: skipped \(PostgreSQL not found/.test(sk.stdout) && /0 passed, 0 failed/.test(sk.stdout) && !/ran/.test(sk.stdout), sk.stdout);
ok("no Postgres with REQUIRE_DB_TESTS=1: the suite fails (exit 1) and says why", req.status === 1 && /FAIL db\/example: PostgreSQL not found, and REQUIRE_DB_TESTS=1/.test(req.stdout) && /0 passed, 1 failed/.test(req.stdout), req.stdout);
const runner = (extra) => spawnSync(process.execPath, [join(ROOT, "tests", "run.mjs"), "db/harness"], { encoding: "utf8", env: { PATH: process.env.PATH, PG_BIN: "/nonexistent", ...extra } });
const rs = runner({}), rr = runner({ REQUIRE_DB_TESTS: "1" });
ok("npm test without Postgres: database suites listed as skipped, the run passes", rs.status === 0 && /db\/harness\.test\.mjs\s+skipped/.test(rs.stdout) && /Database tests: 1 suite skipped/.test(rs.stdout), rs.stdout);
const rp = spawnSync(process.execPath, [join(ROOT, "tests", "run.mjs"), "db/postgrest_paging"], { encoding: "utf8", env: { PATH: process.env.PATH, REQUIRE_DB_TESTS: "1" } });
ok("npm test with Postgres but no POSTGREST_BIN, REQUIRE_DB_TESTS=1: the PostgREST suite is skipped, not failed, and counted as skipped", rp.status === 0 && /db\/postgrest_paging\.test\.mjs\s+skipped \(PostgREST not found; set POSTGREST_BIN\)/.test(rp.stdout) && /Database tests: 0 of 1 suite ran, 1 skipped for want of PostgREST/.test(rp.stdout), rp.stdout);
const rq = spawnSync(process.execPath, [join(ROOT, "tests", "run.mjs"), "db/postgrest_paging"], { encoding: "utf8", env: { PATH: process.env.PATH, POSTGREST_BIN: "/nonexistent" } });
ok("npm test with POSTGREST_BIN set to a path with no PostgREST: the PostgREST suite fails instead of skipping (as in CI after the checked download)", rq.status === 1 && /db\/postgrest_paging\.test\.mjs\s+FAILED \(POSTGREST_BIN is set, but no PostgREST is there\)/.test(rq.stdout), rq.stdout);
ok("npm test without Postgres, REQUIRE_DB_TESTS=1: the run fails and names the database suites", rr.status === 1 && /db\/harness\.test\.mjs\s+FAILED \(PostgreSQL not found, and REQUIRE_DB_TESTS=1/.test(rr.stdout), rr.stdout);

// ---------- refusing real targets ----------
for (const k of ["SUPABASE_URL", "DATABASE_URL", "PGHOST", "SUPABASE_SECRET_KEY", "PGPORT"]) {
  let msg = "";
  try { refuseForeignTargets({ [k]: k === "PGPORT" ? "5432" : "https://abcdefgh.supabase.co" }); } catch (e) { msg = e.message; }
  ok(`refuses to run while ${k} is set, naming it`, msg.includes(k) && /refuse/.test(msg), msg);
}
let none = true; try { refuseForeignTargets({ SUPABASE_URL: "  ", PATH: "/usr/bin" }); } catch { none = false; }
ok("a blank value is not a target: runs", none);
ok("the list covers Supabase, generic URLs and every libpq connection variable", ["SUPABASE_URL", "SUPABASE_DB_URL", "DATABASE_URL", "POSTGRES_URL", "PGHOST", "PGHOSTADDR", "PGSERVICE", "PGDATABASE", "PGUSER", "PGPASSWORD"].every((k) => FOREIGN.includes(k)));

// The same refusal through a real child process, before any cluster is made.
const child = (code, env = {}) => spawnSync(process.execPath, ["--input-type=module", "-e", code], { encoding: "utf8", env: { PATH: process.env.PATH, HOME: process.env.HOME, ...env }, timeout: 120_000 });
const refused = child(`import { startDb } from ${JSON.stringify(harness)}; try { startDb(); console.log("STARTED"); } catch (e) { console.log("REFUSED " + e.message); }`, { SUPABASE_URL: "https://abcdefgh.supabase.co" });
ok("startDb with SUPABASE_URL set: refuses and creates nothing", /REFUSED/.test(refused.stdout) && !/STARTED/.test(refused.stdout), refused.stdout + refused.stderr);
const refused2 = child(`import { startDb } from ${JSON.stringify(harness)}; try { startDb(); console.log("STARTED"); } catch (e) { console.log("REFUSED " + e.message); }`, { DATABASE_URL: "postgres://someone@db.example.test:5432/postgres" });
ok("startDb with DATABASE_URL set: refuses", /REFUSED/.test(refused2.stdout), refused2.stdout + refused2.stderr);

// ---------- the cluster ----------
const db = startDb();
const settings = db.rows(`select current_setting('listen_addresses') as listen, current_setting('data_directory') as dir, current_setting('unix_socket_directories') as sock, current_user as me, (select rolsuper from pg_roles where rolname = 'postgres') as postgres_super`)[0];
ok("no network listener (listen_addresses is empty)", settings.listen === "", settings);
ok("the socket is in the harness's own private folder", settings.sock === db.sock && db.sock.startsWith(db.base), settings);
ok("the data folder is the one the harness created", settings.dir === db.data, settings);
ok("the folder is private (mode 700)", (spawnSync("stat", ["-c", "%a", db.base], { encoding: "utf8" }).stdout.trim()) === "700");
const pid = +readFileSync(join(db.data, "postmaster.pid"), "utf8").split("\n")[0];
const owner = spawnSync("ps", ["-o", "user=", "-p", String(pid)], { encoding: "utf8" }).stdout.trim();
ok("the server never runs as root", !!owner && owner !== "root", owner);
ok("migrations run as postgres, which (as on Supabase) is not a superuser", settings.postgres_super === false, settings);
const tcp = spawnSync("sh", ["-c", `cat /proc/net/tcp /proc/net/tcp6 2>/dev/null | awk '{print $2}' | grep -ic ':${db.port.toString(16).padStart(4, "0")}$'`], { encoding: "utf8" });
ok("nothing listens on the port number over TCP", (tcp.stdout.trim() || "0") === "0", tcp.stdout);
const base = db.base;
db.close();
ok("close(): server stopped and folder removed", !existsSync(base) && !alive(pid));

// ---------- clean-up however the process ends ----------
function endsWith(how) {
  const code = `import { startDb } from ${JSON.stringify(harness)};
    const db = startDb(); const pid = (await import("node:fs")).readFileSync(db.data + "/postmaster.pid", "utf8").split("\\n")[0];
    console.log("BASE " + db.base + " PID " + pid);
    ${how === "throw" ? `throw new Error("a test blew up");` : how === "exit" ? `process.exit(3);` : `setInterval(() => {}, 1000);`}`;
  return new Promise((resolve) => {
    const p = spawn(process.execPath, ["--input-type=module", "-e", code], { env: { PATH: process.env.PATH, HOME: process.env.HOME }, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    p.stdout.on("data", (c) => {
      out += c;
      if (/PID \d+/.test(out) && (how === "SIGINT" || how === "SIGTERM" || how === "SIGKILL") && !p.sent) { p.sent = true; p.kill(how); }
    });
    p.stderr.on("data", (c) => { out += c; });
    p.on("close", (status) => { const m = /BASE (\S+) PID (\d+)/.exec(out); resolve({ status, base: m && m[1], pid: m && +m[2], out }); });
  });
}
const gone = async (r, waitMs) => {
  const t0 = Date.now();
  while (Date.now() - t0 < waitMs) {
    if (r.base && !existsSync(r.base) && !alive(r.pid)) return true;
    await new Promise((res) => setTimeout(res, 250));
  }
  return false;
};
for (const how of ["throw", "exit", "SIGINT", "SIGTERM"]) {
  const r = await endsWith(how);
  ok(`a test process that ends by ${how}: server stopped and folder removed`, !!r.base && await gone(r, 3000), r.out.slice(0, 400));
}
const killed = await endsWith("SIGKILL");
ok("a test process killed outright (SIGKILL): the watchdog stops the server and removes the folder within seconds", !!killed.base && await gone(killed, 15000), killed.out.slice(0, 400));

done();
