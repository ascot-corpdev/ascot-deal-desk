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

  // ---------- re-running one older migration on its own, after 0009 (FINDINGS: pinned as they are today) ----------
  const ceo = db.q("ceo");
  cd.count(`insert into public.notes (id, doc) values ('alert1', '{"kind":"Alert","dealId":"harbor","to":["ann.lee@example.test"]}')`);
  const before = { alertsRow: ceo.rows(`select id from public.settings where id = 'alerts'`).rows.length, alertNote: ceo.rows(`select id from public.notes where id = 'alert1'`).rows.length };
  ok("after 0009: the CEO can read neither the alerts settings row nor an Alert note", before.alertsRow === 0 && before.alertNote === 0, before);
  db.applyFile(join(ROOT, "supabase", "migrations", "0004_settings.sql"));
  const after4 = ceo.rows(`select id from public.settings where id = 'alerts'`).rows.length;
  ok("FINDING: re-running 0004 on its own after 0009 lets the CEO read the alerts row again (0004 recreates the older \"read: any login\" policy)", after4 === 1, after4);
  db.applyFile(join(ROOT, "supabase", "migrations", "0001_deal_desk.sql"));
  const after1 = ceo.rows(`select id from public.notes where id = 'alert1'`).rows.length;
  ok("FINDING: re-running 0001 on its own after 0009 lets the CEO read Alert notes again (0001 recreates the older notes read policy)", after1 === 1, after1);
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
  ok("FINDING: digest schedule run a second time fails at vault.create_secret (a secret with that name exists) and changes nothing", !d2.ok && d2.error.code === "23505" && db.rows(`select count(*)::int as n from vault.secrets`)[0].n === 2 && db.rows(`select count(*)::int as n from cron.job`)[0].n === 1, d2.error);
  const un = db.psql(`select cron.unschedule('deal-desk-weekly-digest');`, { user: "postgres" });
  ok("digest schedule: 'Stop the digest' (cron.unschedule) removes the job", un.ok && db.rows(`select count(*)::int as n from cron.job`)[0].n === 0);
  ok("digest schedule: logins cannot reach Vault, pg_cron or pg_net", ["vault.decrypted_secrets", "cron.job", "net.http_request_queue"].every((t) => db.q("corpdev").rows(`select * from ${t}`).error?.code === "42501"));
} finally {
  db.close();
}
done();

function firstDiff(a, b) {
  if (a === b) return null;
  const x = a.split("\n"), y = b.split("\n");
  for (let i = 0; i < Math.max(x.length, y.length); i++) if (x[i] !== y[i]) return { line: i + 1, before: x.slice(i, i + 3), after: y.slice(i, i + 3) };
  return null;
}
