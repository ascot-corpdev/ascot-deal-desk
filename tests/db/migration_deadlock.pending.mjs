// PENDING (a hazard in 0011 and 0012 found by the go-live rehearsal; rename to .test.mjs once the files, or a new
// migration, avoid it).
//
// Pasting 0011 or 0012 while a request from an open page is in flight can deadlock with that request. PostgreSQL
// notices after a second (deadlock_timeout) and cancels one of the two with "deadlock detected" (40P01): either the
// person's read or save fails after a one-second freeze, or the migration does (then nothing is applied, and it has to
// be pasted again). Nothing is ever half applied, and no data is lost. In the rehearsal, with pages making about 160
// requests a second, 10 of 253 pastes collided (9 times a page request lost, once the migration); with a handful of
// people it is far rarer, which is why the README's checklist says to pick a quiet time and what the message means.
//
// Why: every request locks its table first and the logins table second (each policy calls app_role(), which reads
// profiles), and a save of a deal locks deals first and history second (the history trigger). The files take their
// locks the other way round:
//   0011  drop policy on profiles (ACCESS EXCLUSIVE on profiles), then drop policy on notes (ACCESS EXCLUSIVE on notes);
//         its rollback the same;
//   0012  alter table history (ACCESS EXCLUSIVE on history), then create trigger on deals, bankers and notes.
// The two stagings below are exact: a request that has locked its table and pauses before the second lock, and the
// file pasted meanwhile. Today the request is the one cancelled.
//
// Smallest change that makes this pass: the migration gives way instead of the request, e.g. `set local lock_timeout =
// '500ms';` right after each file's `begin;` (shorter than deadlock_timeout): a paste that can't get a lock stops with
// "canceling statement due to lock timeout", changes nothing, and is pasted again; no request ever fails. The checks
// accept that outcome: the request must succeed, and the file must be in place after at most three pastes.
import { spawn } from "node:child_process";
import { join } from "node:path";
import { startDb, skipWithoutPostgres, checker, claimsFor, lit } from "./harness.mjs";
import { buildOldProject, fillProductionLike, migrationPath, readText, goLiveStatus, pasteAsEditor } from "./production-like.mjs";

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
  return new Promise((res) => p.on("close", (code) => res({ ok: code === 0, code: (/ERROR:\s+([0-9A-Z]{5})/.exec(err) || [])[1] || null, err: err.trim().split("\n")[0] })));
}
/** The file pasted as the SQL editor sends it, in the background: {ok, code}. */
function paste(db, text) {
  const p = spawn(join(db.bin, "psql"), ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose", "-h", db.sock, "-p", String(db.port), "-U", "postgres", "-d", "postgres", "-c", text], { env });
  let err = ""; p.stderr.on("data", (d) => (err += d));
  return new Promise((res) => p.on("close", (code) => res({ ok: code === 0, code: (/ERROR:\s+([0-9A-Z]{5})/.exec(err) || [])[1] || null, err: err.trim().split("\n")[0] })));
}

const db = startDb();
try {
  buildOldProject(db, { with0009: true });
  const made = fillProductionLike(db, { scale: 0.05, alerts: true }), deal = made.tracker.deals[10].id;
  if (!pasteAsEditor(db, readText(migrationPath(10))).ok) throw new Error("0010");
  for (const [n, who, what, sql] of [
    // a read of notes: the table is locked when the request is planned, the logins table when the policy first runs
    [11, "corpdev", "a page reading notes", `select pg_sleep(1.6), (select count(*) from public.notes)`],
    // a save of a deal: deals is locked when the request is planned, the history when the trigger writes its line
    [12, "corpdev2", "a page saving a deal", `update public.deals set doc = doc || jsonb_build_object('nextStep', 'after ' || (select 1 from pg_sleep(1.6))::text) where id = ${lit(deal)}`],
  ]) {
    const req = request(db, who, sql);
    await sleep(350);                                  // the request holds its table and is on its way to the second lock
    const first = await Promise.all([paste(db, readText(migrationPath(n))), req]);
    const [m, r] = first; let applied = m.ok, pastes = 1, last = m;
    while (!applied && pastes < 3) { last = await paste(db, readText(migrationPath(n))); pastes++; applied = last.ok; }
    ok(`00${n} pasted while ${what} is in flight: the request is answered (it is not the one cancelled)`, r.ok, r);
    ok(`00${n} pasted while ${what} is in flight: nobody is told "deadlock detected"`, r.code !== "40P01" && m.code !== "40P01", { request: r, migration: m });
    ok(`00${n}: in place after at most three pastes (it may give way once), and the status check says so`, applied && goLiveStatus(db).rows["00" + n] === true, { pastes, last, status: goLiveStatus(db).rows });
  }
} finally { db.close(); }
done();
