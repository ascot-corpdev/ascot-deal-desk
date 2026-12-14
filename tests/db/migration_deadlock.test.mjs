// A migration pasted while people use the tracker must give way rather than fail their requests. Found by the go-live
// rehearsal as a hazard in 0011 and 0012 (pasted while a page request was in flight, the two could deadlock, and
// PostgreSQL then cancelled one of them, usually the person's request). 0011 and 0012 are live and their SQL doesn't
// change, so the remedy went into the next file instead: 0017_trash_fixes.sql sets `lock_timeout` to two seconds right
// after its `begin;`. This suite stages the same requests against a paste of 0017:
//   - a save of a deal (deals locked, then the history by its trigger) in flight while 0017 is pasted: no deadlock,
//     the save is answered, and 0017 is in place;
//   - a save held open for longer than two seconds: the paste stops with "canceling statement due to lock timeout"
//     (55P03), changes nothing, the save is answered, and pasting again puts 0017 in place.
// (What the 0011 and 0012 pastes did is described in the README's section 5e table: "deadlock detected", run again.)
import { spawn } from "node:child_process";
import { join } from "node:path";
import { startDb, skipWithoutPostgres, checker, claimsFor, lit } from "./harness.mjs";
import { buildOldProject, fillProductionLike, migrationPath, readText, goLiveStatus, pasteAsEditor, rollbackBlock } from "./production-like.mjs";

skipWithoutPostgres("db/migration_deadlock");
const { ok, done } = checker();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const env = { PATH: process.env.PATH || "/usr/bin:/bin", LANG: "C.UTF-8", TZ: "UTC" };
/** One request as PostgREST runs it (its own transaction, the login's role and claims), in the background. */
function request(db, who, sql) {
  const { role, claims } = claimsFor(who);
  const p = spawn(join(db.bin, "psql"), ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose", "-h", db.sock, "-p", String(db.port), "-U", "authenticator", "-d", "postgres", "-f", "-"], { env });
  let err = ""; p.stderr.on("data", (d) => (err += d));
  p.stdin.end(`begin;\nset local role ${role};\nset local "request.jwt.claims" to ${lit(JSON.stringify(claims))};\n${sql};\ncommit;\n`);
  return new Promise((res) => p.on("close", (code) => res({ ok: code === 0, code: (/ERROR:\s+([0-9A-Z]{5})/.exec(err) || [])[1] || null, err: (err.split("\n").find((l) => /ERROR/.test(l)) || err.trim().split("\n")[0]) })));
}
/** The file pasted as the SQL editor sends it, in the background: {ok, code}. */
function paste(db, text) {
  const p = spawn(join(db.bin, "psql"), ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose", "-h", db.sock, "-p", String(db.port), "-U", "postgres", "-d", "postgres", "-c", text], { env });
  let err = ""; p.stderr.on("data", (d) => (err += d));
  return new Promise((res) => p.on("close", (code) => res({ ok: code === 0, code: (/ERROR:\s+([0-9A-Z]{5})/.exec(err) || [])[1] || null, err: (err.split("\n").find((l) => /ERROR/.test(l)) || err.trim().split("\n")[0]) })));
}

const db = startDb();
try {
  buildOldProject(db, { with0009: true });
  const made = fillProductionLike(db, { scale: 0.05, alerts: true }), deal = made.tracker.deals[10].id;
  for (const n of [10, 11, 12]) if (!pasteAsEditor(db, readText(migrationPath(n))).ok) throw new Error("00" + n);
  const before = db.schemaDump();
  // 1. a save in flight: deals is locked when the request is planned, the history when the trigger writes its line
  { const req = request(db, "corpdev2", `update public.deals set doc = doc || jsonb_build_object('nextStep', 'after ' || (select 1 from pg_sleep(1.6))::text) where id = ${lit(deal)}`);
    await sleep(350);
    const [m, r] = await Promise.all([paste(db, readText(migrationPath(17))), req]);
    let applied = m.ok, pastes = 1, last = m;
    while (!applied && pastes < 3) { last = await paste(db, readText(migrationPath(17))); pastes++; applied = last.ok; }
    ok("0017 pasted while a page saving a deal is in flight: the save is answered", r.ok, r);
    ok("0017 pasted while a page saving a deal is in flight: nobody is told \"deadlock detected\"", r.code !== "40P01" && m.code !== "40P01", { request: r, migration: m });
    ok("0017: in place after at most three pastes, and the status check says so", applied && goLiveStatus(db).rows["0017"] === true, { pastes, last, status: goLiveStatus(db).rows });
  }
  // 2. a save that holds the history for longer than the file waits: the file gives way, changing nothing
  { const x = pasteAsEditor(db, rollbackBlock(17)); if (!x.ok) throw new Error("rollback 0017: " + x.error.message);
    ok("(0017 rolled back as its header says: the schema is as before it)", db.schemaDump() === before);
    const req = request(db, "corpdev", `update public.deals set doc = doc || '{"nextStep":"Held"}' where id = ${lit(deal)}; select pg_sleep(3)`);
    await sleep(500);
    const m = await paste(db, readText(migrationPath(17))), r = await req;
    ok("0017 pasted while a save holds the history for three seconds: the paste stops after two with \"lock timeout\" (55P03)", !m.ok && m.code === "55P03" && /lock timeout/.test(m.err), m);
    ok("...changing nothing", db.schemaDump() === before);
    ok("...and the save is answered", r.ok, r);
    const again = await paste(db, readText(migrationPath(17)));
    ok("pasted again: 0017 is in place", again.ok && goLiveStatus(db).rows["0017"] === true, again);
  }
} finally { db.close(); }
done();
