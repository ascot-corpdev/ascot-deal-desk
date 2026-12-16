// What each login may do to each table today, on the real policies in supabase/migrations/, acting as PostgREST
// would for that login (tests/db/harness.mjs, as()). A baseline for later items to extend: a change that loosens or
// tightens a rule shows up here. Checks named "FINDING" pin something that allows more than the README or
// .github/copilot-instructions.md says; they describe the database as it is, and are reported, not fixed.
// Checks named "CLOSED" were findings until 0011_permission_hardening.sql; they now check the gap stays closed.
import { startDb, skipWithoutPostgres, checker, LOGINS, lit } from "./harness.mjs";
import { cellOf, EXPECT, ROW, checkName, matches, DECISION_TABLES, HAS_0018 } from "./permission-matrix.mjs";

skipWithoutPostgres("db/permissions");
const { ok, done } = checker();
const db = startDb();
try {
  const applied = db.applyMigrations();
  ok("every migration applied", applied.every((r) => r.ok), applied.filter((r) => !r.ok));
  db.seedLogins();
  const service = db.q("service");
  const seed = [
    `insert into public.deals (id, doc) values ('harbor', '{"codename":"Harbor","target":"Calloway Insurance Co","stage":"LOI"}'), ('lumen', '{"codename":"Lumen","stage":"Screening"}')`,
    `insert into public.bankers (id, doc) values ('b1', '{"name":"A. Chen","firm":"Northwind Holdings"}')`,
    `insert into public.notes (id, doc) values ('n1', '{"kind":"Update","text":"First call held","dealId":"harbor"}'), ('alert1', '{"kind":"Alert","dealId":"harbor","to":["ann.lee@example.test"]}'), ('nb', '{"kind":"Update","text":"Coffee","bankerId":"b1"}')`,
    `insert into public.settings (id, doc) values ('links', '{"snl":"https://lookup.example.test"}'), ('alerts', '{"recipients":[{"name":"Ann Lee","email":"ann.lee@example.test"}]}')`,
    `insert into public.kensho_store (id, doc) values ('league:3', '{"rows":[]}')`,
  ];

  for (const s of seed) ok("seeded as the service role: " + s.slice(12, 40), service.count(s).n > 0);
  const run0 = service(`select public.restore_begin('00000000-0000-4000-8000-0000000000f1', '{"mode":"in-place","operator":"Drill"}')`);
  ok("seeded as the service role: a restore_runs row, through restore_begin (0010)", run0.ok, run0.error);
  ok("the seeds wrote history rows (deals and bankers)", db.rows(`select count(*)::int as n from public.history`)[0].n === 3);
  // One deal in the trash (0012), so the trash tables have a row to read in the matrix below.
  service.count(`insert into public.deals (id, doc) values ('trashme', '{"codename":"Cedar"}')`);
  service.count(`insert into public.notes (id, doc) values ('nt', '{"kind":"Update","text":"Old note","dealId":"trashme"}')`);
  service.count(`insert into public.bankers (id, doc) values ('trashb', '{"name":"Ann Lee"}')`);
  const trashed = db.q("corpdev").rows(`select public.archive_deal('trashme', (select updated_at from public.deals where id = 'trashme')) as r, public.archive_banker('trashb', (select updated_at from public.bankers where id = 'trashb')) as b`);
  const snapDoc = { v: 1, kind: "manual", label: "Seed", reportDate: new Date().toISOString().slice(0, 10), tz: "UTC", cutoff: new Date().toISOString(), capturedAt: new Date().toISOString(), capturedByName: "Seed", currency: "USD", unit: "$M",
    rules: { pipelineStages: ["LOI"], stageOrder: ["LOI"], missingEv: "x", stallDays: 30, stallRule: "x", exits: "x", lateAfterMinutes: 15 }, deals: [],
    totals: { deals: 0, pipelineDeals: 0, pipelineEv: 0, pipelineEvKnown: 0, pipelineEvMissing: 0, stalled: 0, decisionsOutstanding: null } };
  const snapSeed = db.q("corpdev").rows(`select public.snapshot_save('bl-permseed01', ${lit(JSON.stringify(snapDoc))}::jsonb) as r, public.snapshot_withdraw('bl-permseed01', 'Seeded') as w, public.snapshot_save('bl-permseed02', ${lit(JSON.stringify(snapDoc))}::jsonb) as r2, public.snapshot_schedule_set(5, '17:00', 'UTC') as s`);
  ok("seeded a snapshot, a withdrawal and a schedule through 0013's functions", !snapSeed.error && snapSeed.rows[0].r.status === "saved" && snapSeed.rows[0].w.status === "withdrawn" && snapSeed.rows[0].s.status === "set", snapSeed.error);
  ok("seeded a deal and a banker in the trash (0012)", !trashed.error && db.rows(`select count(*)::int as n from public.archived_history`)[0].n === 4, trashed.error);

  // Decision requests (0014): one open on Harbor, one decided, and one on a deal now in the trash (so the archived copies have rows).
  service.count(`insert into public.deals (id, doc) values ('dtrash', '{"codename":"Fjord"}')`);
  const dq = (deal) => db.q("corpdev").rows(`select public.decision_request('${deal}', '{"ask":"Approve the LOI"}') as r`).rows[0].r.decisions[0];
  const d1 = dq("harbor"); dq("harbor"); dq("dtrash");
  db.q("corpdev").rows(`select public.decision_record(${lit(d1.id)}, ${lit(d1.updated_at)}, '{"outcome":"approve","decisionMaker":"CEO"}')`);
  db.q("corpdev").rows(`select public.archive_deal('dtrash', (select updated_at from public.deals where id = 'dtrash'))`);
  ok("seeded decision requests (0014), one on a deal in the trash", db.rows(`select count(*)::int as n from public.decisions`)[0].n === 2 && db.rows(`select count(*)::int as n from public.archived_decisions`)[0].n === 1);

  // ---------- the matrix: every table, every login, select / insert / update / delete ----------
  const cell = (who, table) => cellOf(db, who, table);
  const tables = db.rows(`select tablename from pg_tables where schemaname = 'public' order by 1`).map((r) => r.tablename);
  ok("the matrix covers every table the migrations create", JSON.stringify([...tables].sort()) === JSON.stringify(Object.keys(EXPECT).sort()), tables);
  // The house rule, table by table: no login is granted the trash's archived rows at all, so nothing in the matrix
  // below would show row-level security missing there; it is the second lock, and this checks it is on.
  const noRls = db.rows(`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity order by 1`).map((r) => r.relname);
  ok("row-level security is switched on for every table in public, the trash's archived rows included", tables.length >= 14 && noRls.length === 0, noRls);
  for (const table of Object.keys(EXPECT)) for (const who of ["corpdev", "ceo", "noprofile", "anon"]) {
    const got = cell(who, table), want = EXPECT[table][who];
    for (const op of ["select", "insert", "update", "delete"]) {
      ok(checkName(table, who, op), matches(got[op], want[op]), got);
    }
  }
  const svc = Object.fromEntries(Object.keys(EXPECT).filter((t) => t !== "profiles" && t !== "restore_runs" && !t.startsWith("snapshot") && !DECISION_TABLES.includes(t)).map((t) => [t, cell("service", t)]));
  const svcSnaps = ["snapshots", "snapshot_withdrawals", "snapshot_schedules"].map((t) => cell("service", t)), svcSnap = { select: svcSnaps.every((c) => c.select === "rows") ? "rows" : "x", insert: svcSnaps.every((c) => c.insert === "yes") ? "yes" : "x", update: svcSnaps.every((c) => c.update === "no grant") ? "no grant" : "x", delete: svcSnaps.every((c) => c.delete === "no grant") ? "no grant" : "x" };
  ok("0013's three tables: the service key reads them and inserts (a restore adds missing rows) but can't change or remove one", svcSnap.select === "rows" && svcSnap.insert === "yes" && svcSnap.update === "no grant" && svcSnap.delete === "no grant", svcSnap);
  const svcDec = Object.fromEntries(DECISION_TABLES.map((t) => [t, cell("service", t)]));
  ok("0014: the service key reads the decision tables (the backup) but can't insert, update or delete them directly (only restore_decisions adds rows)", Object.values(svcDec).every((c) => c.select === "rows" && c.insert === "no grant" && c.update === "no grant" && c.delete === "no grant"), svcDec);
  ok("the service role (functions, logins script) may do everything on every table, history and kensho_store included, except write archived_history", Object.entries(svc).every(([t, c]) => c.select === "rows" && (t === "archived_history" || (c.insert === "yes" && c.update === "yes" && (c.delete === "yes" || t === "archives")))), svc);
  ok("archived_history (0012): the service key reads it (the backup) but can't write it directly (only the trash functions and restore_trash_history do)", svc.archived_history.insert === "no grant" && svc.archived_history.update === "no grant" && svc.archived_history.delete === "no grant", svc.archived_history);
  // The grants themselves, not only what a write answers: TRUNCATE isn't a write the cells above try, and on snapshots
  // a trigger refuses an update or delete whoever asks, so a grant given by mistake would not show there.
  const svcGrant = db.rows(`select has_table_privilege('service_role', 'public.archived_history', 'select') as ah_read, has_table_privilege('service_role', 'public.archived_history', 'insert,update,delete,truncate') as ah_write,
    has_table_privilege('service_role', 'public.snapshots', 'select') as sn_read, has_table_privilege('service_role', 'public.snapshots', 'insert') as sn_insert, has_table_privilege('service_role', 'public.snapshots', 'update,delete,truncate') as sn_change`)[0];
  ok("archived_history (0012): the service key is granted reading and none of insert, update, delete or TRUNCATE", svcGrant.ah_read && !svcGrant.ah_write, svcGrant);
  ok("snapshots (0013): the service key is granted reading and inserting, and nothing that changes, removes or empties (the trigger is the second lock, not the only one)", svcGrant.sn_read && svcGrant.sn_insert && !svcGrant.sn_change, svcGrant);
  ok("0012: Corp Dev reads the seeded trash entries (two, and the deal 0014's seed moved); the CEO and a login with no profile read none", db.q("corpdev").rows(`select id from public.archives`).rows.length === 3 && db.q("ceo").rows(`select id from public.archives`).rows.length === 0 && db.q("noprofile").rows(`select id from public.archives`).rows.length === 0);
  // 0018: Year in review reads the deals in the trash, for Corp Dev only; nobody gained a write, and the rest of the trash stays closed.
  if (HAS_0018) {
    const ids = (who) => { const r = db.q(who).rows(`select id from public.archived_deals order by id`); return r.error ? "error " + r.error.code : r.rows.map((x) => x.id).join(","); };
    ok("0018: Corp Dev (both logins) reads the deals in the trash, with their documents and trash entry (Year in review)", ids("corpdev") === "dtrash,trashme" && ids("corpdev2") === "dtrash,trashme"
      && db.q("corpdev").rows(`select d.doc->>'codename' as c, a.archived_at from public.archived_deals d join public.archives a on a.id = d.archive_id where d.id = 'trashme'`).rows?.[0]?.c === "Cedar");
    ok("0018: the CEO and a login with no profile read no deal in the trash (no rows, no error); anon is refused (no grant)", ids("ceo") === "" && ids("noprofile") === "" && ids("anon") === "error 42501", [ids("ceo"), ids("noprofile"), ids("anon")]);
    const g = db.rows(`select has_table_privilege('authenticated', 'public.archived_deals', 'select') as ad_read, has_table_privilege('authenticated', 'public.archived_deals', 'insert,update,delete,truncate,references,trigger') as ad_write,
      has_table_privilege('anon', 'public.archived_deals', 'select,insert,update,delete,truncate') as anon_any,
      has_table_privilege('authenticated', 'public.archived_bankers', 'select,insert,update,delete,truncate') or has_table_privilege('authenticated', 'public.archived_notes', 'select,insert,update,delete,truncate')
        or has_table_privilege('authenticated', 'public.archived_history', 'select,insert,update,delete,truncate') as rest_any,
      (select count(*)::int from pg_policies where schemaname = 'public' and tablename = 'archived_deals') as policies,
      (select count(*)::int from pg_policies where schemaname = 'public' and tablename = 'archived_deals' and cmd <> 'SELECT') as write_policies`)[0];
    ok("0018: the only new grant is reading archived_deals for signed-in logins: no write, no TRUNCATE, nothing for anon, and the archived notes, bankers and history stay ungranted", g.ad_read && !g.ad_write && !g.anon_any && !g.rest_any && g.policies === 1 && g.write_policies === 0, g);
    ok("0018: no login can write a deal in the trash (Corp Dev included): insert, update and delete are refused", ["corpdev", "corpdev2", "ceo", "noprofile", "anon"].every((w) => { const q = db.q(w, { rollback: true });
      return q.count(`update public.archived_deals set doc = '{}'`).error?.code === "42501" && q.count(`delete from public.archived_deals`).error?.code === "42501" && q.count(ROW.archived_deals).error?.code === "42501"; }));
  }
  ok("the service role can't delete a trash entry that still holds records (foreign key from the archived rows): nothing in the trash is lost by deleting its entry", svc.archives.delete === "23503", svc.archives);
  const runs = cell("service", "restore_runs");
  ok("restore_runs (0010): the service key reads it but can't write it directly (only through the restore functions)", runs.select === "rows" && runs.insert === "no grant" && runs.update === "no grant" && runs.delete === "no grant", runs);
  ok("the service role adds and removes profiles (as scripts/logins.mjs and the signin function do)", (() => { const c = db.q("service", { rollback: true }); return c.count(`insert into public.profiles (id, username, display_name, role) values (${lit(LOGINS.noprofile.id)}, 'former', 'Former', 'ceo')`).n === 1 && c.count(`delete from public.profiles where username = 'ceo'`).n === 1; })());

  // ---------- reads that depend on the row ----------
  const rowsAs = (who, sql) => db.q(who).rows(sql).rows?.map((r) => r.id).sort().join(",");
  ok("notes: Corp Dev reads every note, Alert notes included", rowsAs("corpdev", `select id from public.notes`) === "alert1,n1,nb");
  ok("notes: the CEO reads every note except Alert notes", rowsAs("ceo", `select id from public.notes`) === "n1,nb");
  ok("settings: Corp Dev reads the alerts row", rowsAs("corpdev", `select id from public.settings`) === "alerts,links");
  ok("settings: the CEO reads every row except alerts", rowsAs("ceo", `select id from public.settings`) === "links");
  ok("settings: no login may delete a row, Corp Dev included (no delete policy)", db.q("corpdev", { rollback: true }).count(`delete from public.settings where id = 'links'`).n === 0);
  ok("profiles: no login can change a role, its own included", ["corpdev", "ceo"].every((w) => db.q(w, { rollback: true }).count(`update public.profiles set role = 'corpdev' where id = auth.uid()`).n === 0));
  ok("profiles: a login with no profile cannot give itself one", db.q("noprofile", { rollback: true }).count(ROW.profiles("noprofile")).error?.code === "42501");
  const leaked = db.q("noprofile").rows(`select username, display_name, role from public.profiles order by username`);
  ok("CLOSED (0011): a login with no profile (e.g. one whose access the signin function just removed, until its token expires) reads no username, display name or role, and gets no error", !leaked.error && leaked.rows.length === 0, leaked);
  // What the page and the functions ask (web/index.html onSignedIn and loadProfiles; deal-alert, league, valuation
  // read the caller's own row): a login with a profile reads every profile, its own included.
  for (const who of ["corpdev", "ceo"]) {
    const all = db.q(who).rows(`select id, username, display_name, role from public.profiles order by username`).rows;
    ok(`profiles: ${who} reads all three profiles (the page's loadProfiles)`, all?.length === 3, all);
    const own = db.q(who).rows(`select username, display_name, role from public.profiles where id = ${lit(LOGINS[who].id)}`).rows;
    ok(`profiles: ${who} reads its own profile (the page's sign-in, and the functions' role check)`, own?.length === 1 && own[0].role === LOGINS[who].role, own);
  }
  ok("profiles: the service role reads every profile (signin function, logins script, backups)", db.q("service").rows(`select id from public.profiles`).rows.length === 3);
  const fn0 = db.rows(`select p.prosecdef, pg_get_userbyid(p.proowner) as owner, pg_get_userbyid(c.relowner) as table_owner, c.relforcerowsecurity as forced from pg_proc p, pg_class c where p.oid = 'public.app_role()'::regprocedure and c.oid = 'public.profiles'::regclass`)[0];
  ok("profiles: app_role() reads profiles as the table's owner (security definer, row-level security not forced), so the profiles policy cannot call itself", fn0.prosecdef && fn0.owner === fn0.table_owner && !fn0.forced, fn0);

  // ---------- the CEO's one write: a Question on a deal, in their own name ----------
  const Q = (doc) => `insert into public.notes (id, doc) values ('q' || floor(random() * 1e9)::text, ${lit(JSON.stringify(doc))})`;
  const ceoTry = db.q("ceo", { rollback: true });
  // As postQuestion in web/index.html builds it (tests/db/ceo_payloads.test.mjs replays the page's own payloads).
  const base = { kind: "Question", text: "Where are we on price?", dealId: "harbor", createdAt: Date.now(), authorId: LOGINS.ceo.id, authorName: "CEO" };
  ok("CEO: a Question on a deal in their own name is allowed", ceoTry.count(Q(base)).n === 1);
  const H = 3600000;
  const allowed = {
    "under their username": { ...base, authorName: "ceo" },
    "with no authorName": { ...base, authorName: undefined },
    "with an empty authorName": { ...base, authorName: "" },
    "with createdAt 23 hours behind (a phone clock that is out)": { ...base, createdAt: Date.now() - 23 * H },
    "with createdAt 23 hours ahead": { ...base, createdAt: Date.now() + 23 * H },
  };
  for (const [what, doc] of Object.entries(allowed)) {
    const r = ceoTry.count(Q(doc));
    ok(`CEO: a question ${what} is allowed`, r.n === 1, r);
  }
  const refused = {
    "another kind (Update)": { ...base, kind: "Update" },
    "an Answer": { ...base, kind: "Answer" },
    "an Alert": { ...base, kind: "Alert" },
    "in someone else's name": { ...base, authorId: LOGINS.corpdev.id },
    "with no author": { ...base, authorId: undefined },
    "on a banker": { ...base, bankerId: "b1" },
    "on a deal that does not exist": { ...base, dealId: "nosuchdeal" },
    "with empty text": { ...base, text: "" },
    "with text over 4,000 characters": { ...base, text: "x".repeat(4001) },
    "as a reply to a note that is not a question": { ...base, replyTo: "n1" },
    // CLOSED (0011): until then the policy checked only kind, author id, text, deal and reply.
    "already marked answered (closedAt)": { ...base, closedAt: Date.now() },
    "backdated (createdAt a year ago)": { ...base, createdAt: Date.now() - 365 * 24 * H },
    "dated more than a day ahead": { ...base, createdAt: Date.now() + 25 * H },
    "more than a day behind": { ...base, createdAt: Date.now() - 25 * H },
    "with createdAt as text": { ...base, createdAt: String(Date.now()) },
    "with no createdAt": { ...base, createdAt: undefined },
    "under another login's display name": { ...base, authorName: "Corp Dev 1" },
    "under another login's username": { ...base, authorName: "corpdev1" },
    "with authorName that is not text": { ...base, authorName: 7 },
    "with a field the page never sends": { ...base, pinned: true },
    "with updatedByName set": { ...base, updatedByName: "Corp Dev 1" },
    "with text that is not text": { ...base, text: ["Where are we on price?"] },
    "with dealId that is not text": { ...base, dealId: ["harbor"] },
  };
  for (const [what, doc] of Object.entries(refused)) {
    const r = ceoTry.count(Q(doc));
    ok(`CEO: a question ${what} is refused`, r.error?.code === "42501", r);
  }
  ok("CEO: text of exactly 4,000 characters is allowed", ceoTry.count(Q({ ...base, text: "x".repeat(4000) })).n === 1);
  const backdatedRow = ceoTry.count(`insert into public.notes (id, doc, created_at) values ('qold', ${lit(JSON.stringify(base))}, '2001-01-01')`);
  ok("CLOSED (0011): CEO: a question with a backdated created_at column is refused", backdatedRow.error?.code === "42501", backdatedRow);
  // The column's leeway is a minute either side of the database's clock and no more (the page never sends created_at).
  const colAt = (when) => ceoTry.count(`insert into public.notes (id, doc, created_at) values ('qc' || floor(random() * 1e9)::text, ${lit(JSON.stringify(base))}, ${when})`);
  ok("CEO: a question whose created_at column is two minutes back, or two minutes ahead, is refused", colAt("now() - interval '2 minutes'").error?.code === "42501" && colAt("now() + interval '2 minutes'").error?.code === "42501");
  ok("CEO: a question whose created_at column is half a minute either side of the database's clock is allowed", colAt("now() - interval '30 seconds'").n === 1 && colAt("now() + interval '30 seconds'").n === 1);
  // The rule's own list of fields, as the database stores the policy. The refusals above try three fields the page
  // never sends; this pins that no field at all has been added to the seven.
  { const rule = db.rows(`select with_check from pg_policies where schemaname = 'public' and tablename = 'notes' and policyname = 'insert: questions from any login'`)[0]?.with_check || "";
    const list = /ALL \(ARRAY\[([^\]]*)\]\)/.exec(rule);
    const fields = list ? list[1].split(",").map((x) => x.trim().replace(/^'(.*)'::text$/, "$1")).sort() : null;
    ok("CEO: the question rule lists exactly the seven fields the page sends (kind, text, dealId, createdAt, authorId, authorName, replyTo) and no other", JSON.stringify(fields) === JSON.stringify(["authorId", "authorName", "createdAt", "dealId", "kind", "replyTo", "text"]), fields || rule); }
  const ceo = db.q("ceo");
  ok("CEO: asks a question (committed)", ceo.count(`insert into public.notes (id, doc) values ('q1', ${lit(JSON.stringify(base))})`).n === 1);
  ok("CEO: a follow-up to their question on the same deal is allowed", ceoTry.count(Q({ ...base, replyTo: "q1" })).n === 1);
  ok("CEO: a follow-up that names a question on another deal is refused", ceoTry.count(Q({ ...base, dealId: "lumen", replyTo: "q1" })).error?.code === "42501");
  ok("CEO: a follow-up whose replyTo is not text is refused", ceoTry.count(Q({ ...base, replyTo: ["q1"] })).error?.code === "42501");
  ok("CEO: cannot edit their own question", ceoTry.count(`update public.notes set doc = jsonb_set(doc, '{text}', '"changed"') where id = 'q1'`).n === 0);
  ok("CEO: cannot delete their own question", ceoTry.count(`delete from public.notes where id = 'q1'`).n === 0);
  ok("CEO: cannot overwrite a note by reusing its id (upsert needs the update policy)", ceoTry.count(`insert into public.notes (id, doc) values ('n1', ${lit(JSON.stringify(base))}) on conflict (id) do update set doc = excluded.doc`).error?.code === "42501");
  ok("a login with no profile cannot ask a question", db.q("noprofile", { rollback: true }).count(Q({ ...base, authorId: LOGINS.noprofile.id })).error?.code === "42501");
  ok("anon cannot ask a question", db.q("anon", { rollback: true }).count(Q(base)).error?.code === "42501");
  const q1 = db.rows(`select updated_by from public.notes where id = 'q1'`)[0];
  ok("the question is stamped with the CEO as updated_by", q1.updated_by === LOGINS.ceo.id, q1);
  const extra = ceoTry.count(Q({ ...base, closedAt: Date.now(), createdAt: 946684800000, authorName: "Corp Dev 1" }));
  ok("CLOSED (0011): the CEO can no longer set closedAt (\"marked answered\"), a backdated createdAt or another authorName", extra.error?.code === "42501", extra);
  // Corp Dev's side is unchanged: any note, an Answer to the question, and marking the question answered.
  ok("Corp Dev: answers the CEO's question (an Answer note, any fields)", db.q("corpdev").count(`insert into public.notes (id, doc) values ('a1', ${lit(JSON.stringify({ kind: "Answer", text: "Price is 1.5x book.", dealId: "harbor", replyTo: "q1", createdAt: Date.now(), authorId: LOGINS.corpdev.id, authorName: "Corp Dev 1" }))})`).n === 1);
  ok("Corp Dev: marks the question answered (closedAt)", db.q("corpdev").count(`update public.notes set doc = doc || jsonb_build_object('closedAt', ${Date.now()}) where id = 'q1'`).n === 1);
  ok("Corp Dev: may still write a Question note with any field (its own policy is unchanged)", db.q("corpdev", { rollback: true }).count(Q({ ...base, authorId: LOGINS.corpdev.id, closedAt: 1, createdAt: 946684800000 })).n === 1);
  ok("CEO: a follow-up after Corp Dev answered and closed is still allowed", ceoTry.count(Q({ ...base, replyTo: "q1" })).n === 1);

  // ---------- the history trigger ----------
  const cd = db.q("corpdev"), cd2 = db.q("corpdev2");
  const lastHist = () => db.rows(`select tbl, record_id, op, changes, changed_by from public.history order by id desc limit 1`)[0];
  const histCount = () => db.rows(`select count(*)::int as n from public.history`)[0].n;
  cd.count(`insert into public.deals (id, doc) values ('cedar', '{"codename":"Cedar","stage":"Screening","ev":120}')`);
  let h = lastHist();
  ok("history: an insert is recorded with the whole doc and who did it", h.op === "insert" && h.tbl === "deals" && h.record_id === "cedar" && h.changes.doc.codename === "Cedar" && h.changed_by === LOGINS.corpdev.id, h);
  cd2.count(`update public.deals set doc = doc || '{"stage":"NDA signed","lead":"A. Chen","updatedAt":1,"updatedByName":"Corp Dev 2"}' where id = 'cedar'`);
  h = lastHist();
  ok("history: an update records each changed field from/to (a new field from null), and who", h.op === "update" && JSON.stringify(h.changes) === JSON.stringify({ lead: { to: "A. Chen", from: null }, stage: { to: "NDA signed", from: "Screening" } }) && h.changed_by === LOGINS.corpdev2.id, h);
  cd.count(`update public.deals set doc = doc - 'ev' where id = 'cedar'`);
  h = lastHist();
  ok("history: a removed field is recorded with to null", JSON.stringify(h.changes) === JSON.stringify({ ev: { to: null, from: 120 } }), h);
  const n0 = histCount();
  cd.count(`update public.deals set doc = doc || '{"updatedAt":2,"updatedBy":"x","updatedByName":"y","stageSince":3}' where id = 'cedar'`);
  ok("history: bookkeeping fields alone (updatedAt, updatedBy, updatedByName, stageSince) record nothing", histCount() === n0);
  cd.count(`update public.bankers set doc = doc || '{"firm":"Tarrow Mutual"}' where id = 'b1'`);
  h = lastHist();
  ok("history: bankers are recorded too", h.tbl === "bankers" && h.changes.firm.to === "Tarrow Mutual", h);
  const nDel = histCount();
  cd.count(`delete from public.deals where id = 'cedar'`);
  h = db.rows(`select op, changed_by from public.archived_history where record_id = 'cedar' order by id desc limit 1`)[0];
  ok("history (0012): a Corp Dev delete moves the deal to the trash: no delete line, its history goes with it, ending \"moved to the trash\" by who did it", histCount() < nDel && h && h.op === "archive" && h.changed_by === LOGINS.corpdev.id, h);
  db.q("service").count(`insert into public.deals (id, doc) values ('cedar2', '{"codename":"Cedar"}')`);
  db.q("service").count(`delete from public.deals where id = 'cedar2'`);
  h = lastHist();
  ok("history: a delete by the service role is recorded with the last doc (and nobody as changed_by)", h.op === "delete" && h.changes.doc.codename === "Cedar" && h.record_id === "cedar2" && h.changed_by === null, h);
  const n1 = histCount();
  cd.count(`update public.notes set doc = doc || '{"text":"Second call held"}' where id = 'n1'`);
  ok("history: notes and settings are not recorded", histCount() === n1 && (cd.count(`update public.settings set doc = '{"snl":"https://lookup2.example.test"}' where id = 'links'`), histCount() === n1));
  db.q("service").count(`update public.deals set doc = doc || '{"stage":"Dead"}' where id = 'lumen'`);
  h = lastHist();
  ok("history: a change by the service role (no login) is recorded with nobody as changed_by", h.record_id === "lumen" && h.changed_by === null, h);
  ok("history: a refused change records nothing", (db.q("ceo").count(`update public.deals set doc = '{}' where id = 'harbor'`), histCount() === n1 + 1));

  // ---------- updated_at / updated_by: stamped by the database, cannot be forged ----------
  const forged = `'2001-01-01T00:00:00Z', ${lit(LOGINS.corpdev2.id)}`;
  for (const t of ["deals", "bankers", "notes", "settings"]) {
    const ins = cd.count(`insert into public.${t} (id, doc, updated_at, updated_by) values ('forge', '{"kind":"Update"}', ${forged})`);
    let r = db.rows(`select updated_at > now() - interval '1 minute' as fresh, updated_by from public.${t} where id = 'forge'`)[0];
    ok(`${t}: an insert's updated_at and updated_by are the database's, whatever is sent`, ins.n === 1 && r.fresh && r.updated_by === LOGINS.corpdev.id, r);
    cd2.count(`update public.${t} set updated_at = '2001-01-01', updated_by = ${lit(LOGINS.ceo.id)} where id = 'forge'`);
    r = db.rows(`select updated_at > now() - interval '1 minute' as fresh, updated_by from public.${t} where id = 'forge'`)[0];
    ok(`${t}: an update's updated_at and updated_by are the database's, whatever is sent`, r.fresh && r.updated_by === LOGINS.corpdev2.id, r);
  }
  const ca = cd.count(`insert into public.deals (id, doc, created_at) values ('backdated', '{}', '2001-01-01')`);
  ok("NOTE: created_at is not stamped: Corp Dev can set it on insert (the page does not use it; a restore sets it, as the service role, to keep a note's date). The CEO cannot (0011)", ca.n === 1 && db.rows(`select extract(year from created_at)::int as y from public.deals where id = 'backdated'`)[0].y === 2001);

  // ---------- size limits ----------
  const big = (t, n) => db.q("corpdev", { rollback: true }).count(`insert into public.${t} (id, doc) values ('big', jsonb_build_object('t', repeat('a', ${n})))`);
  ok("settings: a row just under 64 KB is accepted", big("settings", 65000).n === 1);
  ok("settings: a row over 64 KB is refused (check constraint), compressible or not", big("settings", 65600).error?.code === "23514");
  ok("deals: a row just under 256 KB is accepted", big("deals", 262000).n === 1);
  ok("deals: a row over 256 KB is refused", big("deals", 262200).error?.code === "23514");
  ok("doc must be a JSON object", db.q("corpdev", { rollback: true }).count(`insert into public.deals (id, doc) values ('arr', '[1]')`).error?.code === "23514");
  ok("ids are 1 to 64 characters", db.q("corpdev", { rollback: true }).count(`insert into public.deals (id, doc) values ('${"x".repeat(65)}', '{}')`).error?.code === "23514");
  ok("kensho_store ids are comps:, league: or valuation: only (service role)", db.q("service", { rollback: true }).count(`insert into public.kensho_store (id, doc) values ('valuation:latest', '{}')`).n === 1 && db.q("service", { rollback: true }).count(`insert into public.kensho_store (id, doc) values ('other:1', '{}')`).error?.code === "23514");

  // ---------- functions ----------
  const fn = (who, sql) => db.q(who).rows(sql);
  ok("app_role(): corpdev, ceo, and nothing for a login with no profile", fn("corpdev", "select public.app_role() as r").rows[0].r === "corpdev" && fn("ceo", "select public.app_role() as r").rows[0].r === "ceo" && fn("noprofile", "select public.app_role() as r").rows[0].r === null);
  const anonRole = fn("anon", "select public.app_role() as r");
  ok("CLOSED (0011): anon cannot call app_role() (0001 revoked it from PUBLIC, but Supabase's default privileges granted anon directly)", anonRole.error?.code === "42501", anonRole);
  ok("keepalive(): anon may call it (as 0006 intends) and it returns only the time", !!fn("anon", "select public.keepalive() as t").rows[0].t);
  ok("log_change() cannot be called directly by anyone (trigger function)", fn("corpdev", "select public.log_change()").error != null);
  const grants = db.rows(`select table_name, string_agg(privilege_type, ',' order by privilege_type) as p from information_schema.role_table_grants where grantee = 'anon' and table_schema = 'public' group by 1`);
  ok("anon has no privilege on any table", grants.length === 0, grants);
  const trunc = db.rows(`select string_agg(table_name, ',' order by table_name) as t from information_schema.role_table_grants where grantee = 'authenticated' and table_schema = 'public' and privilege_type = 'TRUNCATE'`)[0].t;
  ok("CLOSED (0011): authenticated holds TRUNCATE on no table (Supabase's default privileges granted it; row-level security does not cover TRUNCATE)", trunc === null, trunc);
  ok("CLOSED (0011): a Corp Dev login's TRUNCATE is refused", db.q("corpdev", { rollback: true })(`truncate public.notes`).error?.code === "42501");
  ok("the service role keeps TRUNCATE (unchanged; the functions and scripts never use it)", db.q("service", { rollback: true })(`truncate public.notes`).ok);

  // ---------- 0010 and 0011 together: nothing 0010 added reopens what 0011 closed ----------
  // Every table in every schema the migrations make (public and 0010's deal_desk_private), and every function.
  const rel = db.rows(`select n.nspname || '.' || c.relname as t, has_table_privilege('authenticated', c.oid, 'truncate') as at, has_table_privilege('anon', c.oid, 'truncate') as nt from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind = 'r' and n.nspname in ('public', 'deal_desk_private') order by 1`);
  ok("TRUNCATE: neither authenticated nor anon holds it on any table, 0010's restore_runs and deal_desk_private.restoring included (0010 revokes on its own tables; 0011 on the six before it)", rel.length >= 9 && rel.every((r) => !r.at && !r.nt), rel.filter((r) => r.at || r.nt));
  const fns = db.rows(`select p.proname as f, p.prorettype = 'trigger'::regtype as trig, has_function_privilege('anon', p.oid, 'execute') as anon, has_function_privilege('authenticated', p.oid, 'execute') as auth from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'deal_desk_private') order by 1`);
  const callable = (k) => fns.filter((x) => x[k] && !x.trig).map((x) => x.f).join(",");
  ok("functions: anon can call keepalive() only (besides trigger functions, which nobody can call directly)", callable("anon") === "keepalive", fns);
  ok("functions: a signed-in login can call app_role(), keepalive(), 0012's three trash calls, 0013's four snapshot calls (each refuses anyone but Corp Dev) and 0014's seven decision calls only (each refuses the wrong role itself): none of 0010's restore functions, 0012's or 0013's inner ones, or 0014's helpers or restore_decisions", callable("auth") === "app_role,archive_banker,archive_deal,decision_edit,decision_record,decision_reopen,decision_request,decision_respond,decision_supersede,decision_withdraw,keepalive,restore_archive,snapshot_due,snapshot_save,snapshot_schedule_set,snapshot_withdraw", fns);
  for (const who of ["ceo", "noprofile"]) for (const call of ["archive_deal('harbor', now())", "archive_banker('b1', now())", "restore_archive('x')"]) {
    const r = db.q(who, { rollback: true })(`select public.${call}`);
    ok(`functions (0012): ${who} calling ${call.split("(")[0]} is refused inside (42501)`, r.error?.code === "42501" && /Only Corp Dev/.test(r.error.message), r.error);
  }
  ok("functions (0012): the service key can bring a trash's history back (restore_trash_history); no login or anon can", (() => { const r = db.rows(`select has_function_privilege('service_role', 'public.restore_trash_history(uuid, text, jsonb)', 'execute') s, has_function_privilege('authenticated', 'public.restore_trash_history(uuid, text, jsonb)', 'execute') a, has_function_privilege('anon', 'public.restore_trash_history(uuid, text, jsonb)', 'execute') n`)[0]; return r.s && !r.a && !r.n; })());
  ok("TRUNCATE (0011's rule) on 0012's tables: neither authenticated nor anon holds it", db.rows(`select count(*)::int n from pg_tables where schemaname = 'public' and tablename like 'archive%' and (has_table_privilege('authenticated', format('public.%I', tablename), 'truncate') or has_table_privilege('anon', format('public.%I', tablename), 'truncate'))`)[0].n === 0);
  ok("functions (0011): the trigger functions stamp_update and log_change can't be called by anon or a login at all (no grant), and a direct call refuses anyway", ["stamp_update", "log_change"].every((f) => ["anon", "corpdev", "ceo"].every((w) => db.q(w)(`select public.${f}()`).error?.code === "42501") && /trigger/.test(db.q("service")(`select public.${f}()`).error?.message || "")));
  for (const who of ["corpdev", "ceo", "noprofile", "anon"]) {
    const r = db.q(who, { rollback: true })(`select public.restore_begin('00000000-0000-4000-8000-0000000000f8', '{"mode":"replacement"}')`);
    ok(`functions: ${who} cannot start a restore (restore_begin refused, 42501)`, r.error?.code === "42501", r);
  }
  ok("deal_desk_private: no login, anon or the service key can even look inside", ["corpdev", "ceo", "noprofile", "anon", "service"].every((w) => db.q(w)(`select * from deal_desk_private.restoring`).error?.code === "42501"));
} finally {
  db.close();
}
done();
