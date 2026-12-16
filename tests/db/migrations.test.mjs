// Every migration in supabase/migrations/, applied in numeric order to an empty database with Supabase's stand-ins,
// then all of them again: both runs must succeed and the second must change nothing (schema and rows). Also with
// data in the tables, what 0002 rewrites, re-running single migrations out of order, and supabase/digest_schedule.sql
// against stand-ins for pg_cron, pg_net and Vault (nothing is scheduled for real and nothing is sent).
import { readFileSync, writeFileSync } from "node:fs";
import { join, basename } from "node:path";
import { startDb, skipWithoutPostgres, checker, ROOT, LOGINS, lit } from "./harness.mjs";

skipWithoutPostgres("db/migrations");
const { ok, done } = checker();
const db = startDb();
try {
  const files = db.migrationFiles().map((f) => basename(f));
  const nums = files.map((f) => parseInt(f, 10));
  ok("migration numbers are unique and in order", nums.every((n, i) => i === 0 || n > nums[i - 1]) && new Set(nums).size === nums.length, files);
  ok("found the migrations (0001 first)", files.length >= 9 && files[0].startsWith("0001_"), files);

  // ---------- first run, on an empty database ----------
  const first = db.applyMigrations();
  for (const r of first) ok(`first run: ${r.file} applies`, r.ok, r.error);
  ok("first run: every migration applied", first.length === files.length && first.every((r) => r.ok));
  const schema1 = db.schemaDump(), counts1 = db.rowCounts();

  // ---------- second run: must succeed and change nothing ----------
  const second = db.applyMigrations();
  for (const r of second) ok(`second run: ${r.file} applies again`, r.ok, r.error);
  const schema2 = db.schemaDump(), counts2 = db.rowCounts();
  ok("second run: the schema is unchanged (tables, policies, grants, functions, triggers, publication)", schema1 === schema2, firstDiff(schema1, schema2));
  ok("second run: row counts are unchanged", JSON.stringify(counts1) === JSON.stringify(counts2), { counts1, counts2 });
  ok("after the migrations: RLS is on for every table in public", db.rows(`select c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r'`).every((r) => r.relrowsecurity));
  ok("after the migrations: the realtime publication carries deals, bankers and notes", JSON.stringify(db.rows(`select tablename from pg_publication_tables where pubname = 'supabase_realtime' order by 1`).map((r) => r.tablename)) === '["bankers","deals","notes"]');

  // ---------- with data in every table: a third run keeps it all ----------
  db.seedLogins();
  const cd = db.q("corpdev");
  const seeded = [
    cd.count(`insert into public.deals (id, doc) values ('harbor', '{"codename":"Harbor","target":"Calloway Insurance Co","stage":"LOI"}'), ('lumen', '{"codename":"Lumen","target":"Tarrow Mutual","stage":"Screening"}')`),
    cd.count(`insert into public.bankers (id, doc) values ('b1', '{"name":"A. Chen","firm":"Northwind Holdings","email":"a.chen@example.test"}')`),
    cd.count(`insert into public.notes (id, doc) values ('n1', '{"kind":"Update","text":"First call held","dealId":"harbor"}')`),
    cd.count(`insert into public.settings (id, doc) values ('links', '{"snl":"https://lookup.example.test"}'), ('alerts', '{"recipients":[{"name":"Ann Lee","email":"ann.lee@example.test"}]}')`),
    db.q("service").count(`insert into public.kensho_store (id, doc) values ('league:3', '{"rows":[]}')`),
    db.q("ceo").count(`insert into public.notes (id, doc) values ('q1', ${lit(JSON.stringify({ kind: "Question", text: "Where are we on price?", dealId: "harbor", createdAt: Date.now(), authorId: LOGINS.ceo.id, authorName: "CEO" }))})`),
  ];
  ok("data seeded in every table (as corpdev, the service role and the CEO)", seeded.every((r) => r.n > 0), seeded);
  const data1 = db.dataDump(), schema3 = db.schemaDump();
  const third = db.applyMigrations();
  ok("third run, with data: every migration applies", third.every((r) => r.ok), third.filter((r) => !r.ok));
  ok("third run, with data: every row is kept as it was (a full data dump compares equal)", db.dataDump() === data1, firstDiff(data1, db.dataDump()));
  ok("third run, with data: the schema is unchanged", db.schemaDump() === schema3);

  // ---------- 0002 rewrites IOI and Signed, once ----------
  cd.count(`insert into public.deals (id, doc) values ('summit', '{"codename":"Summit","stage":"IOI"}'), ('cedar', '{"codename":"Cedar","stage":"Signed"}')`);
  const h0 = db.rows(`select count(*)::int as n from public.history`)[0].n;
  const m2 = db.applyFile(join(ROOT, "supabase", "migrations", "0002_merge_stages.sql"));
  const stages = Object.fromEntries(db.rows(`select id, doc->>'stage' as stage from public.deals`).map((r) => [r.id, r.stage]));
  ok("0002: IOI becomes LOI and Signed becomes Closed; other stages untouched", m2.ok && stages.summit === "LOI" && stages.cedar === "Closed" && stages.harbor === "LOI" && stages.lumen === "Screening", stages);
  const h = db.rows(`select record_id, op, changes, changed_by from public.history where id > (select max(id) from public.history) - 2 order by id`);
  ok("0002: each rewrite is in the history, by nobody (it runs in the SQL editor, not as a login)", db.rows(`select count(*)::int as n from public.history`)[0].n === h0 + 2 && h.every((r) => r.op === "update" && r.changed_by === null && r.changes.stage), h);
  const data2 = db.dataDump();
  ok("0002 run again: changes nothing", db.applyFile(join(ROOT, "supabase", "migrations", "0002_merge_stages.sql")).ok && db.dataDump() === data2);

  // ---------- re-running one older migration on its own, after 0009 (fixed with 0011; db/rerun.test.mjs has the full matrix) ----------
  const ceo = db.q("ceo");
  cd.count(`insert into public.notes (id, doc) values ('alert1', '{"kind":"Alert","dealId":"harbor","to":["ann.lee@example.test"]}')`);
  const before = { alertsRow: ceo.rows(`select id from public.settings where id = 'alerts'`).rows.length, alertNote: ceo.rows(`select id from public.notes where id = 'alert1'`).rows.length };
  ok("after 0009: the CEO can read neither the alerts settings row nor an Alert note", before.alertsRow === 0 && before.alertNote === 0, before);
  const r4 = db.applyFile(join(ROOT, "supabase", "migrations", "0004_settings.sql"));
  const after4 = ceo.rows(`select id from public.settings where id = 'alerts'`).rows.length;
  ok("CLOSED: re-running 0004 on its own after 0009 keeps the alerts row from the CEO (0004 creates its read policy only when missing)", r4.ok && after4 === 0, after4);
  const r1 = db.applyFile(join(ROOT, "supabase", "migrations", "0001_deal_desk.sql"));
  const after1 = ceo.rows(`select id from public.notes where id = 'alert1'`).rows.length;
  ok("CLOSED: re-running 0001 on its own after 0009 keeps Alert notes from the CEO (0001 creates its read policies only when missing)", r1.ok && after1 === 0, after1);
  db.applyFile(join(ROOT, "supabase", "migrations", "0009_alerts.sql"));
  const after9 = { alertsRow: ceo.rows(`select id from public.settings where id = 'alerts'`).rows.length, alertNote: ceo.rows(`select id from public.notes where id = 'alert1'`).rows.length };
  ok("running 0009 again puts the Corp Dev only reads back", after9.alertsRow === 0 && after9.alertNote === 0, after9);
  const all = db.applyMigrations();
  ok("running every migration in order (as a whole) always ends with 0009's rules", all.every((r) => r.ok) && ceo.rows(`select id from public.settings where id = 'alerts'`).rows.length === 0);

  // ---------- supabase/digest_schedule.sql against the pg_cron, pg_net and Vault stand-ins ----------
  const raw = readFileSync(join(ROOT, "supabase", "digest_schedule.sql"), "utf8");
  let removed = 0;
  const script = raw.replace(/^create extension if not exists (pg_cron|pg_net);$/gm, (m) => { removed++; return "-- (test) " + m; });
  ok("digest schedule: the only lines left out are its two create extension lines (the stand-ins take their place)", removed === 2);
  ok("digest schedule: the file is a template (placeholders, no real address or secret)", /YOUR_PROJECT_REF/.test(raw) && /THE_SAME_VALUE_AS_DIGEST_SECRET/.test(raw));
  const tmp = join(db.base, "digest_schedule.sql");
  writeFileSync(tmp, script);
  const d1 = db.applyFile(tmp);
  ok("digest schedule: runs as postgres", d1.ok, d1.error);
  const job = db.rows(`select jobname, schedule, command, username from cron.job`);
  ok("digest schedule: one job, 'deal-desk-weekly-digest', Mondays 07:17 UTC, run as postgres", job.length === 1 && job[0].jobname === "deal-desk-weekly-digest" && job[0].schedule === "17 7 * * 1" && job[0].username === "postgres", job);
  ok("digest schedule: the address and secret are in Vault, not in the job text", db.rows(`select name from vault.secrets order by name`).map((r) => r.name).join(",") === "digest_secret,digest_url" && job[0] && !job[0].command.includes("YOUR_PROJECT_REF") && !job[0].command.includes("THE_SAME_VALUE"));
  db.sql(job[0].command);   // what pg_cron would run on Monday; the pg_net stand-in only queues it
  const sent = db.rows(`select method, url, headers, convert_from(body, 'UTF8') as body from net.http_request_queue`);
  ok("digest schedule: the job posts {} to the digest address with the secret header (queued by the stand-in, never sent)", sent.length === 1 && sent[0].method === "POST" && sent[0].url === "https://YOUR_PROJECT_REF.supabase.co/functions/v1/digest" && sent[0].headers["x-digest-secret"] === "THE_SAME_VALUE_AS_DIGEST_SECRET" && sent[0].headers["Content-Type"] === "application/json" && sent[0].body === "{}", sent);
  const d2 = db.applyFile(tmp);
  ok("CLOSED: digest schedule run a second time succeeds, with still two secrets and one job", d2.ok && db.rows(`select count(*)::int as n from vault.secrets`)[0].n === 2 && db.rows(`select count(*)::int as n from cron.job`)[0].n === 1, d2.error);
  writeFileSync(tmp, script.replaceAll("THE_SAME_VALUE_AS_DIGEST_SECRET", "A_NEW_MADE_UP_SECRET"));
  const d3 = db.applyFile(tmp);
  ok("digest schedule run again with a new secret: the secret is updated in place, not added", d3.ok && db.rows(`select decrypted_secret as s from vault.decrypted_secrets where name = 'digest_secret'`).map((r) => r.s).join() === "A_NEW_MADE_UP_SECRET" && db.rows(`select count(*)::int as n from vault.secrets`)[0].n === 2, d3.error);
  // Unsure whether real Vault refuses a second secret with the same name (the stand-in does): without that rule the
  // script must still not add duplicates.
  db.sql(`drop index vault.secrets_name_idx;`, "supabase_admin");
  const d4 = db.applyFile(tmp);
  ok("digest schedule run again where Vault would allow two secrets with one name: still one of each", d4.ok && db.rows(`select count(*)::int as n from vault.secrets`)[0].n === 2, d4.error);
  const un = db.psql(`select cron.unschedule('deal-desk-weekly-digest');`, { user: "postgres" });
  ok("digest schedule: 'Stop the digest' (cron.unschedule) removes the job", un.ok && db.rows(`select count(*)::int as n from cron.job`)[0].n === 0);
  ok("digest schedule: logins cannot reach Vault, pg_cron or pg_net", ["vault.decrypted_secrets", "cron.job", "net.http_request_queue"].every((t) => db.q("corpdev").rows(`select * from ${t}`).error?.code === "42501"));
} finally {
  db.close();
}

// ---------- 0010 to 0014, 0017 and 0018 are one transaction each, as pasted into the SQL editor ----------
// Each file's body sits between its own begin and commit, so a paste applies whole or not at all whatever the editor
// does with several statements. The harness applies such a file as it is pasted (no transaction of its own around it,
// so a stray begin or commit would show as a warning, and none may), and a failure at the very end leaves nothing.
{
  const OWN = ["0010_restore_provenance.sql", "0011_permission_hardening.sql", "0012_archive.sql", "0013_snapshots.sql", "0014_decisions.sql", "0017_trash_fixes.sql", "0018_review_reads_trash.sql"];
  const statements = (text) => text.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").filter((l) => l.trim() && !/^\s*--/.test(l)).map((l) => l.trim());
  for (const f of OWN) {
    const st = statements(readFileSync(join(ROOT, "supabase", "migrations", f), "utf8"));
    ok(`${f}: its first statement is begin and its last is commit (one transaction when pasted)`, st[0] === "begin;" && st[st.length - 1] === "commit;" && st.filter((l) => l === "begin;").length === 1 && st.filter((l) => l === "commit;").length === 1, [st[0], st[st.length - 1]]);
  }
  const d = startDb();
  try {
    const all = d.applyMigrations();
    ok("every migration applies with no WARNING from the server (nothing swallowed)", all.every((r) => r.ok && !(r.warnings || []).length), all.filter((r) => !r.ok || (r.warnings || []).length).map((r) => [r.file, r.warnings, r.error]));
    ok("the harness applies 0010, 0011, 0012 and 0014 as pasted (their own transaction), the others in one transaction of its own", all.every((r) => !!r.ownTransaction === OWN.includes(r.file)), all.map((r) => [r.file, r.ownTransaction]));
    const again = d.applyMigrations();
    ok("and again, with no WARNING", again.every((r) => r.ok && !(r.warnings || []).length), again.filter((r) => (r.warnings || []).length).map((r) => [r.file, r.warnings]));
  } finally { d.close(); }
  // A copy of each with a failing statement just before its commit: on a project about to run it for the first time,
  // and on one that has it already (a re-run), with data. Nothing may change either way.
  for (const f of OWN) {
    const n = parseInt(f, 10);
    for (const when of ["first run", "re-run"]) {
      const d = startDb();
      try {
        d.applyMigrations({ upTo: when === "first run" ? n - 1 : Infinity });
        d.seedLogins();
        d.q("service").count(`insert into public.deals (id, doc) values ('harbor', '{"codename":"Harbor","stage":"LOI"}')`);
        const s0 = d.schemaDump(), d0 = d.dataDump();
        const text = readFileSync(join(ROOT, "supabase", "migrations", f), "utf8"), at = text.lastIndexOf("\ncommit;");
        const copy = join(d.base, "failing-" + f);
        writeFileSync(copy, text.slice(0, at) + "\ndo $$ begin raise exception 'injected failure at the end of the file'; end $$;" + text.slice(at));
        const r = d.applyFile(copy);
        ok(`${f}, ${when}: a copy that fails at its last statement stops with that error and leaves the schema and every row exactly as before`, !r.ok && /injected failure/.test(r.error.message) && d.schemaDump() === s0 && d.dataDump() === d0, r.error);
        if (when === "first run") {
          // the same copy without its begin and commit, pasted: the statements before the failure would stay applied
          // (the reason for the wrapping), shown here so the check above can't pass for the wrong reason
          const bare = join(d.base, "bare-" + f);
          const c = readFileSync(copy, "utf8"), end = c.lastIndexOf("\ncommit;");
          writeFileSync(bare, (c.slice(0, end) + c.slice(end + "\ncommit;".length)).replace(/(-- One transaction[^\n]*\n)begin;\n/, "$1"));
          const p = d.psql(null, { user: "postgres", file: bare });
          ok(`${f}: without its begin and commit, the same failing copy run statement by statement would have left part of it applied`, !p.ok && d.schemaDump() !== s0);
        }
      } finally { d.close(); }
    }
  }
}
done();

function firstDiff(a, b) {
  if (a === b) return null;
  const x = a.split("\n"), y = b.split("\n");
  for (let i = 0; i < Math.max(x.length, y.length); i++) if (x[i] !== y[i]) return { line: i + 1, before: x.slice(i, i + 3), after: y.slice(i, i + 3) };
  return null;
}
