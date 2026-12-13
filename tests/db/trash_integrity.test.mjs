// The trash (0012) kept whole, from the review of migrations 0010 to 0012, each check one that failed before its fix:
//   - a record's id can't be changed (F4): changing a live deal's id to one in the trash, then deleting it, made the
//     deal vanish with no trash entry and no history, under every login that may write (Corp Dev, the service key,
//     the SQL editor);
import { spawn } from "node:child_process";
import { join } from "node:path";
import { startDb, skipWithoutPostgres, checker, LOGINS, lit, claimsFor } from "./harness.mjs";

skipWithoutPostgres("db/trash_integrity");
const { ok, done } = checker();
const must = (r, what) => { if (r && r.error) throw new Error(`${what}: ${r.error.code} ${r.error.message}`); return r; };
const j = (o) => JSON.stringify(o);
const rpc = (q, fn, args) => q.rows(`select public.${fn}(${args}) as r`);
const version = (db, table, id) => db.rows(`select updated_at from public.${table} where id = ${lit(id)}`)[0]?.updated_at;
const live = (db) => ({
  deals: db.rows(`select id, doc::text as doc, created_at, updated_at, updated_by from public.deals order by id`),
  bankers: db.rows(`select id, doc::text as doc, created_at, updated_at, updated_by from public.bankers order by id`),
  notes: db.rows(`select id, doc::text as doc, created_at, updated_at, updated_by from public.notes order by id`),
});
const trashOf = (db, id) => db.rows(`select a.archive_id, x.kind from public.archived_notes a join public.archives x on x.id = a.archive_id where a.id = ${lit(id)}`)[0] || null;
const sortKeys = (x) => Array.isArray(x) ? x.map(sortKeys) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sortKeys(x[k])])) : x;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** A second connection (as a login) that runs sql in one transaction and holds it open for `hold` seconds. */
function background(db, who, sql, hold) {
  const { role, claims } = claimsFor(who);
  const text = `begin;\nset local role ${role};\nset local "request.jwt.claims" to ${lit(j(claims))};\n${sql};\nselect pg_sleep(${hold});\ncommit;\n`;
  const p = spawn(join(db.bin, "psql"), ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-h", db.sock, "-p", String(db.port), "-U", "authenticator", "-d", "postgres", "-f", "-"],
    { env: { PATH: process.env.PATH || "/usr/bin:/bin", LANG: "C.UTF-8", TZ: "UTC" } });
  let err = ""; p.stderr.on("data", (d) => { err += d; });
  p.stdin.end(text);
  return new Promise((res) => p.on("close", (code) => res({ code, err })));
}

const db = startDb();
try {
  const applied = db.applyMigrations();
  ok("every migration applies", applied.every((r) => r.ok), applied.filter((r) => !r.ok));
  db.seedLogins();
  const cd = db.q("corpdev"), ceo = db.q("ceo"), svc = db.q("service");

  // ---------- F4: a record's id can't be changed ----------
  must(cd(`insert into public.deals (id, doc) values ('d1', '{"codename":"Project Alder"}'), ('d2', '{"codename":"Project Birch"}')`), "deals");
  must(cd(`insert into public.bankers (id, doc) values ('b1', '{"name":"R. Okafor","firm":"Westmere Partners"}')`), "banker");
  must(cd(`insert into public.notes (id, doc) values ('n2', '{"kind":"Update","text":"Birch call","dealId":"d2"}')`), "note");
  must(rpc(cd, "archive_deal", `'d1', ${lit(version(db, "deals", "d1"))}`), "archive d1");
  const s0 = live(db), h0 = db.rows(`select count(*)::int n from public.history`)[0].n;
  for (const [who, q] of [["corpdev", cd], ["service", svc]]) {
    for (const [t, from, to] of [["deals", "d2", "d1"], ["deals", "d2", "d9"], ["bankers", "b1", "b9"], ["notes", "n2", "n9"]]) {
      const r = q.count(`update public.${t} set id = ${lit(to)} where id = ${lit(from)}`);
      ok(`F4 ${who}: changing a ${t.slice(0, -1)}'s id (${from} to ${to}${to === "d1" ? ", an id in the trash" : ""}) is refused (DD007) and nothing changes`,
        r.error?.code === "DD007" && /id can't be changed/.test(r.error.message) && j(live(db)) === j(s0), r.error || r.n);
    }
  }
  { const r = ceo.count(`update public.deals set id = 'd1' where id = 'd2'`);
    ok("F4 ceo: the CEO's change of an id touches nothing (no update rule, as before)", !r.error && r.n === 0 && j(live(db)) === j(s0), r); }
  { const r = db.psql(`update public.deals set id = 'd1' where id = 'd2';`, { user: "postgres" });
    ok("F4 the owner (the SQL editor) can't change an id either", !r.ok && r.error.code === "DD007" && j(live(db)) === j(s0), r.error); }
  { const r = cd.count(`insert into public.deals (id, doc) values ('d2', '{"codename":"Project Birch","stage":"LOI"}') on conflict (id) do update set id = excluded.id, doc = excluded.doc`);
    ok("F4 an upsert that names the same id (as PostgREST writes one) still saves", !r.error && r.n === 1 && db.rows(`select doc->>'stage' s from public.deals where id = 'd2'`)[0].s === "LOI", r.error); }
  { const r = cd.count(`delete from public.deals where id = 'd2'`);
    const e = db.rows(`select id, via from public.archives where record_id = 'd2' and restored_at is null`)[0];
    ok("F4 (the reviewer's scenario A) deleting d2 still moves it to the trash with its note, under its own id", r.n === 1 && e?.via === "delete" && trashOf(db, "n2")?.archive_id === e.id && db.rows(`select count(*)::int n from public.history where op = 'delete'`)[0].n === 0, { r, e });
    must(rpc(cd, "restore_archive", lit(e.id)), "restore d2");
    ok("F4 and it restores, history and all", db.rows(`select count(*)::int n from public.deals where id = 'd2'`)[0].n === 1 && db.rows(`select count(*)::int n from public.notes where id = 'n2'`)[0].n === 1 && db.rows(`select count(*)::int n from public.history`)[0].n > h0); }

} finally {
  db.close();
}
done();
