// TEST ONLY. Starts a real PostgREST in front of a harness database, when the owner of the machine has one:
// POSTGREST_BIN names the binary (PostgREST 12, the official static release; nothing here downloads it). Listens on
// 127.0.0.1 only, on a free port; connects to the harness's own unix socket as `authenticator`, as Supabase's does;
// caps reads at 1,000 rows (db-max-rows) as Supabase does. Tokens are signed with a made-up secret for this run.
//
//   const pg = await startPostgrest(db);     // null when POSTGREST_BIN isn't set
//   fetch(pg.url + "/deals", { headers: { authorization: "Bearer " + pg.token({ role: "service_role" }) } });
//   pg.stop();
import { spawn } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { writeFileSync, mkdtempSync, rmSync, existsSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const postgrestBin = (env = process.env) => (env.POSTGREST_BIN && existsSync(env.POSTGREST_BIN) ? env.POSTGREST_BIN : null);

/** For a suite's first lines: one "skipped" line and exit 0 when POSTGREST_BIN isn't set (or isn't there). */
export function skipWithoutPostgrest(name) {
  if (postgrestBin()) return;
  console.log(`${name}: skipped (set POSTGREST_BIN to a PostgREST 12 binary to compare with the real thing; nothing is downloaded)`);
  console.log("0 passed, 0 failed");
  process.exit(0);
}

const freePort = () => new Promise((res, rej) => { const s = createServer(); s.on("error", rej); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); }); });
const b64 = (o) => Buffer.from(typeof o === "string" ? o : JSON.stringify(o)).toString("base64url");

export async function startPostgrest(db, { maxRows = 1000 } = {}) {
  const bin = postgrestBin();
  if (!bin) return null;
  const secret = randomBytes(32).toString("hex");
  const port = await freePort(), dir = mkdtempSync(join(tmpdir(), "pgrst-")), conf = join(dir, "postgrest.conf");
  writeFileSync(conf, `db-uri = "postgres://authenticator@/postgres?host=${db.sock}&port=${db.port}"\ndb-schemas = "public"\ndb-anon-role = "anon"\njwt-secret = "${secret}"\nserver-host = "127.0.0.1"\nserver-port = ${port}\ndb-max-rows = ${maxRows}\n`, { mode: 0o600 });
  const proc = spawn(bin, [conf], { stdio: ["ignore", "pipe", "pipe"], env: { PATH: process.env.PATH } });
  let log = ""; proc.stdout.on("data", (d) => (log += d)); proc.stderr.on("data", (d) => (log += d));
  const url = `http://127.0.0.1:${port}`;
  let up = false;
  for (let i = 0; i < 80 && !up; i++) { try { const r = await fetch(url + "/"); up = r.status < 500; } catch { /* not yet */ } if (!up) await new Promise((r) => setTimeout(r, 250)); }
  const stop = () => { try { proc.kill(); } catch { /* gone */ } rmSync(dir, { recursive: true, force: true }); };
  process.on("exit", stop);
  if (!up) { stop(); throw new Error("PostgREST did not start:\n" + log.slice(-2000)); }
  const token = (claims) => { const h = b64({ alg: "HS256", typ: "JWT" }), p = b64({ ...claims, exp: Math.floor(Date.now() / 1000) + 3600 }); return `${h}.${p}.${createHmac("sha256", secret).update(`${h}.${p}`).digest("base64url")}`; };
  /** Reload PostgREST's schema cache (after a migration), as `notify pgrst, 'reload schema'` does on Supabase. */
  const reload = async () => { db.psql(`notify pgrst, 'reload schema';`); await new Promise((r) => setTimeout(r, 1500)); };
  return { url, port, token, stop, reload, get log() { return log; } };
}
