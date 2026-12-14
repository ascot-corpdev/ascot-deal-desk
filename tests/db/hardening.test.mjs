// supabase/migrations/0011_permission_hardening.sql as the owner would use it: the verify query in its header, running
// it twice, the roll back statements in its header (run exactly as written there), and running it on a project that
// skipped an optional migration. What it enforces, under each login, is in db/permissions.test.mjs; the page's own
// requests against it are in db/ceo_payloads.test.mjs.
import { readFileSync } from "node:fs";
import { join, basename } from "node:path";
import { startDb, skipWithoutPostgres, checker, MIGRATIONS_DIR, LOGINS, lit } from "./harness.mjs";

skipWithoutPostgres("db/hardening");
const { ok, done } = checker();

const FILE = join(MIGRATIONS_DIR, "0011_permission_hardening.sql");
const text = readFileSync(FILE, "utf8");
// The header's verify query (an indented comment block: the dashes and spaces at the start of each line removed, as the
// header says), and its roll back: the lines from ROLLBACK BEGIN to ROLLBACK END, as the owner copies them.
const block = (from, to) => {
  const lines = text.split("\n"), i = lines.findIndex((l) => l.startsWith(from)), j = lines.findIndex((l, k) => k > i && (to ? l.startsWith(to) : !/^-- {3}/.test(l)));
  return lines.slice(i + 1, j).filter((l) => /^-- {3}/.test(l)).map((l) => l.slice(5)).join("\n");
};
const VERIFY = block("-- Verify (SQL editor)", null);
const ROLLBACK = text.slice(text.indexOf("-- ROLLBACK BEGIN\n") + 18, text.indexOf("-- ROLLBACK END"));
ok("header: has a verify query and roll back statements", /^select/.test(VERIFY) && /drop policy/.test(ROLLBACK) && /grant execute on function public.app_role\(\) to anon;/.test(ROLLBACK), { VERIFY, ROLLBACK });
ok("header: the roll back sits in one block comment between its two marker lines (copied without the lines around it, it runs; with them, it is a note)", text.includes("/*\n-- ROLLBACK BEGIN\nbegin;\n") && text.includes("\ncommit;\n-- ROLLBACK END\n*/\n") && !/\/\*|\*\//.test(ROLLBACK));

const policies = (db) => db.rows(`select tablename, policyname, cmd, roles::text, qual, with_check from pg_policies where schemaname = 'public' order by 1, 2`);
const verify = (db) => db.rows(VERIFY.replace(/;\s*$/, ""))[0];
const allTrue = (v) => Object.values(v).every((x) => x === true);
const before = (db) => { for (const f of db.migrationFiles().filter((f) => basename(f) < "0011")) if (!db.applyFile(f).ok) return false; return true; };

const db = startDb();
try {
  ok("every migration before 0011 applies", before(db));
  db.seedLogins();
  db.q("service").count(`insert into public.deals (id, doc) values ('harbor', '{"codename":"Harbor","stage":"LOI"}')`);
  db.q("service").count(`insert into public.notes (id, doc) values ('n1', '{"kind":"Update","text":"First call held","dealId":"harbor"}')`);
  const s0 = db.schemaDump(), d0 = db.dataDump(), p0 = policies(db), v0 = verify(db);
  ok("verify, before 0011: every column false", Object.values(v0).every((x) => x === false), v0);

  const r1 = db.applyFile(FILE);
  ok("0011 applies", r1.ok, r1.error);
  const s1 = db.schemaDump(), d1 = db.dataDump(), v1 = verify(db);
  ok("verify, after 0011: one row, every column true", allTrue(v1), v1);
  const vq = db.psql(`set search_path = ''; ${VERIFY}`, { user: "postgres" });
  ok("verify, after 0011, as postgres with no search path (function names then come back schema-qualified): still every column true", vq.ok && vq.out.trim() === "t|t|t|t|t", vq);
  ok("0011 changes the profiles read policy and the question insert policy, and no other policy", JSON.stringify(policies(db).filter((p) => !(p.tablename === "profiles" || p.policyname === "insert: questions from any login"))) === JSON.stringify(p0.filter((p) => !(p.tablename === "profiles" || p.policyname === "insert: questions from any login"))));
  ok("0011 keeps every row (a full data dump compares equal)", db.dataDump() === d0);

  const r2 = db.applyFile(FILE);
  ok("0011 run a second time: applies, and changes nothing (schema and rows)", r2.ok && db.schemaDump() === s1 && db.dataDump() === d1, r2.error);
  { const fx = db.rows(`select proname, has_function_privilege('anon', oid, 'execute') a, has_function_privilege('authenticated', oid, 'execute') u, has_function_privilege('service_role', oid, 'execute') s from pg_proc where oid in ('public.stamp_update()'::regprocedure, 'public.log_change()'::regprocedure) order by 1`);
    ok("5: stamp_update() and log_change() can't be called by anon or a login (the service key keeps what Supabase gives it)", fx.length === 2 && fx.every((f) => !f.a && !f.u && f.s), fx);
    const w = db.q("corpdev").count(`update public.deals set doc = doc || '{"stage":"Diligence"}' where id = 'harbor'`);
    const st = db.rows(`select d.updated_by, (select changed_by from public.history h where h.record_id = 'harbor' order by id desc limit 1) as h from public.deals d where d.id = 'harbor'`)[0];
    ok("5: the triggers still run for a login: a Corp Dev save is stamped and logged in their name", w.n === 1 && st.updated_by === LOGINS.corpdev.id && st.h === LOGINS.corpdev.id, { w, st }); }

  // A restore writes with the service key, which row-level security doesn't apply to: a CEO question 0011 would refuse
  // from a login (closed by Corp Dev before the backup, weeks old, by a login that is gone) is written all the same,
  // through 0010's restore_rows (a replacement project) and by a plain upsert (in place).
  const oldQ = { kind: "Question", dealId: "harbor", text: "Is the broker fee agreed?", createdAt: 1795000000000, closedAt: 1795000100000, authorId: "", authorName: "J. Lee" };
  const svc = db.q("service");
  const run = "00000000-0000-4000-8000-0000000000e1";
  const rr = [svc(`select public.restore_begin('${run}', '{"mode":"replacement","operator":"Drill operator"}')`),
    svc.rows(`select public.restore_rows('${run}', 'notes', ${lit(JSON.stringify([{ id: "qrest", doc: oldQ, created_at: "2026-11-20T15:30:00Z", updated_at: "2026-12-01T10:16:00Z", updated_by: null }]))}) as n`),
    svc(`select public.restore_finish('${run}', '{}')`)];
  const got = db.rows(`select doc, updated_at, updated_by from public.notes where id = 'qrest'`)[0];
  ok("with 0011: restore_rows (service key) writes a closed, weeks-old question by a gone login, with its original stamps", rr.every((x) => !x.error) && !!got && Object.entries(oldQ).every(([k, v]) => got.doc[k] === v) && Date.parse(got.updated_at) === Date.parse("2026-12-01T10:16:00Z") && got.updated_by === null, { rr: rr.map((x) => x.error), got });
  const up = svc.count(`insert into public.notes (id, doc, created_at) values ('qplace', ${lit(JSON.stringify(oldQ))}, '2026-11-20T15:30:00Z') on conflict (id) do update set doc = excluded.doc, created_at = excluded.created_at`);
  ok("with 0011: an in-place restore's upsert (service key) of the same question is written", up.n === 1 && db.rows(`select doc->>'closedAt' as c from public.notes where id = 'qplace'`)[0]?.c === String(oldQ.closedAt), up);
  ok("with 0011: the same question from the CEO's login is refused", db.q("ceo", { rollback: true }).count(`insert into public.notes (id, doc) values ('qceo', ${lit(JSON.stringify({ ...oldQ, authorId: LOGINS.ceo.id, authorName: "CEO" }))})`).error?.code === "42501");

  // The roll back carries its own begin and commit (one paste, whole or not at all), so it is run as pasted.
  const rb = db.psql(ROLLBACK, { user: "postgres" });
  ok("roll back: the header's statements run as written, between their own begin and commit", rb.ok && /^begin;/.test(ROLLBACK) && /commit;$/.test(ROLLBACK.trim()) && !/WARNING/.test(rb.stderr || ""), rb.error);
  // Granting app_role() back to anon puts it last in the function's privilege list, so pg_dump lists the same grants
  // in another order: compare the dump's lines as a set.
  ok("roll back: returns the schema (policies, grants, functions) to what it was before 0011 (the same lines; grant order aside)", sameLines(db.schemaDump(), s0), firstDiff(s0, db.schemaDump()));
  ok("roll back: the policies are as they were", JSON.stringify(policies(db)) === JSON.stringify(p0));
  ok("roll back: verify shows every column false again", Object.values(verify(db)).every((x) => x === false));
  ok("roll back, then 0011 again: as after the first run", db.applyFile(FILE).ok && db.schemaDump() === s1);
  ok("roll back run twice is harmless", db.psql(ROLLBACK, { user: "postgres" }).ok && db.psql(ROLLBACK, { user: "postgres" }).ok && sameLines(db.schemaDump(), s0));
} finally {
  db.close();
}

// A project that skipped the optional history (0003), the questions (0005) and so 0010 (which needs 0003): 0011 still applies, and does not
// switch questions on by itself (that is 0005's decision).
const db2 = startDb();
try {
  for (const f of db2.migrationFiles().filter((f) => !/^00(03|05|10)_/.test(basename(f)) && basename(f) < "0011")) db2.applyFile(f);
  db2.seedLogins();
  db2.q("service").count(`insert into public.deals (id, doc) values ('harbor', '{"codename":"Harbor"}')`);
  const r = db2.applyFile(FILE);
  ok("without 0003 and 0005: 0011 applies", r.ok, r.error);
  ok("without 0005: 0011 does not create the question policy (the CEO still can't ask until 0005 is run)", db2.rows(`select count(*)::int as n from pg_policies where policyname = 'insert: questions from any login'`)[0].n === 0);
  const q = { kind: "Question", text: "Where are we on price?", dealId: "harbor", createdAt: Date.now(), authorId: LOGINS.ceo.id, authorName: "CEO" };
  ok("without 0005: the CEO's question is refused, as before 0011", db2.q("ceo", { rollback: true }).count(`insert into public.notes (id, doc) values ('q1', ${lit(JSON.stringify(q))})`).error?.code === "42501");
  ok("without 0003: the other four changes are in place (stamp_update() only, there being no log_change())", (() => { const v = verify(db2); return v.profiles_need_a_profile && v.anon_cannot_call_app_role && v.no_truncate_for_logins && v.trigger_functions_for_triggers_only; })());
  ok("0005 run afterwards puts in 0005's own rule (run 0011 again after it, as the README says)", db2.applyFile(join(MIGRATIONS_DIR, "0005_ceo_questions.sql")).ok && db2.rows(`select with_check from pg_policies where policyname = 'insert: questions from any login'`)[0]?.with_check.includes("bankerId"));
  ok("...and 0011 again then narrows it", db2.applyFile(FILE).ok && allTrue(verify(db2)));
} finally {
  db2.close();
}
done();

function sameLines(a, b) { return JSON.stringify(a.split("\n").sort()) === JSON.stringify(b.split("\n").sort()); }
function firstDiff(a, b) {
  if (a === b) return null;
  const x = a.split("\n"), y = b.split("\n");
  for (let i = 0; i < Math.max(x.length, y.length); i++) if (x[i] !== y[i]) return { line: i + 1, before: x.slice(i, i + 3), after: y.slice(i, i + 3) };
  return null;
}
