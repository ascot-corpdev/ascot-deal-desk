// What each login may do to each table today, on the real policies in supabase/migrations/, acting as PostgREST
// would for that login (tests/db/harness.mjs, as()). A baseline for later items to extend: a change that loosens or
// tightens a rule shows up here. Checks named "FINDING" pin something that allows more than the README or
// .github/copilot-instructions.md says; they describe the database as it is, and are reported, not fixed.
// Checks named "CLOSED" were findings until 0011_permission_hardening.sql; they now check the gap stays closed.
import { startDb, skipWithoutPostgres, checker, LOGINS, lit } from "./harness.mjs";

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
  ok("the seeds wrote history rows (deals and bankers)", db.rows(`select count(*)::int as n from public.history`)[0].n === 3);

  // ---------- the matrix: every table, every login, select / insert / update / delete ----------
  // Each write is tried and rolled back, so the cells don't affect each other.
  const ROW = {
    deals: `insert into public.deals (id, doc) values ('new1', '{"codename":"Summit"}')`,
    bankers: `insert into public.bankers (id, doc) values ('new1', '{"name":"Ann Lee"}')`,
    notes: `insert into public.notes (id, doc) values ('new1', '{"kind":"Update","text":"x","dealId":"harbor"}')`,
    settings: `insert into public.settings (id, doc) values ('new1', '{}')`,
    profiles: (who) => `insert into public.profiles (id, username, display_name, role) values (${lit(LOGINS[who]?.id || LOGINS.noprofile.id)}, 'newlogin', 'New Login', 'corpdev')`,
    history: `insert into public.history (tbl, record_id, op, changes) values ('deals', 'harbor', 'update', '{}')`,
    kensho_store: `insert into public.kensho_store (id, doc) values ('league:9', '{}')`,
  };
  const SET = { profiles: "display_name = display_name", history: "changes = changes", kensho_store: "doc = doc" };
  const outcome = (r, write) => r.error ? (r.error.code === "42501" ? (/row-level security/.test(r.error.message) ? "refused by policy" : "no grant") : r.error.code) : write ? (r.n > 0 ? "yes" : "0 rows") : (r.rows.length ? "rows" : "0 rows");
  function cell(who, table) {
    const q = db.q(who, { rollback: true });
    const ins = typeof ROW[table] === "function" ? ROW[table](who) : ROW[table];
    return {
      select: outcome(q.rows(`select * from public.${table}`), false),
      insert: outcome(q.count(ins), true),
      update: outcome(q.count(`update public.${table} set ${SET[table] || "doc = doc"}`), true),
      delete: outcome(q.count(`delete from public.${table}`), true),
    };
  }
  const R = "rows", Y = "yes", Z = "0 rows", P = "refused by policy", G = "no grant";
  const anon = { select: G, insert: G, update: G, delete: G };
  // What the README, the migration headers and .github/copilot-instructions.md describe.
  const EXPECT = {
    deals:    { corpdev: { select: R, insert: Y, update: Y, delete: Y }, ceo: { select: R, insert: P, update: Z, delete: Z }, noprofile: { select: Z, insert: P, update: Z, delete: Z }, anon },
    bankers:  { corpdev: { select: R, insert: Y, update: Y, delete: Y }, ceo: { select: R, insert: P, update: Z, delete: Z }, noprofile: { select: Z, insert: P, update: Z, delete: Z }, anon },
    notes:    { corpdev: { select: R, insert: Y, update: Y, delete: Y }, ceo: { select: R, insert: P, update: Z, delete: Z }, noprofile: { select: Z, insert: P, update: Z, delete: Z }, anon },
    settings: { corpdev: { select: R, insert: Y, update: Y, delete: Z }, ceo: { select: R, insert: P, update: Z, delete: Z }, noprofile: { select: Z, insert: P, update: Z, delete: Z }, anon },
    profiles: { corpdev: { select: R, insert: P, update: Z, delete: Z }, ceo: { select: R, insert: P, update: Z, delete: Z }, noprofile: { select: Z, insert: P, update: Z, delete: Z }, anon },
    history:  { corpdev: { select: R, insert: P, update: Z, delete: Z }, ceo: { select: R, insert: P, update: Z, delete: Z }, noprofile: { select: Z, insert: P, update: Z, delete: Z }, anon },
    kensho_store: { corpdev: { select: R, insert: G, update: G, delete: G }, ceo: { select: R, insert: G, update: G, delete: G }, noprofile: { select: Z, insert: G, update: G, delete: G }, anon },
  };
  const tables = db.rows(`select tablename from pg_tables where schemaname = 'public' order by 1`).map((r) => r.tablename);
  ok("the matrix covers every table the migrations create", JSON.stringify([...tables].sort()) === JSON.stringify(Object.keys(EXPECT).sort()), tables);
  for (const table of Object.keys(EXPECT)) for (const who of ["corpdev", "ceo", "noprofile", "anon"]) {
    const got = cell(who, table), want = EXPECT[table][who];
    for (const op of ["select", "insert", "update", "delete"]) {
      const finding = table === "profiles" && who === "noprofile" && op === "select" ? "CLOSED (0011): " : "";
      ok(`${finding}${table}, ${who}: ${op} -> ${want[op]}`, got[op] === want[op], got);
    }
  }
  const svc = Object.fromEntries(Object.keys(EXPECT).filter((t) => t !== "profiles").map((t) => [t, cell("service", t)]));
  ok("the service role (functions, logins script) may do everything on every table, history and kensho_store included", Object.values(svc).every((c) => c.select === R && c.insert === Y && c.update === Y && c.delete === Y), svc);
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
  cd.count(`delete from public.deals where id = 'cedar'`);
  h = lastHist();
  ok("history: a delete is recorded with the last doc and who did it", h.op === "delete" && h.changes.doc.codename === "Cedar" && h.changed_by === LOGINS.corpdev.id, h);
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
} finally {
  db.close();
}
done();
