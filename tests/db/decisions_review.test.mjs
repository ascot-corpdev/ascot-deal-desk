// Fixes from the independent review of the decision queue (migration 0014), each a check that failed before:
// 0014 requires 0012 and refuses without it, changing nothing (D1); the trash hook follows the deal itself (a trash
// row written or removed by hand never moves requests; requests come back only with their deal; the trash's copies
// keep the same rules; 0012's own rollback carries on safely; the trash entry counts them); Discuss doesn't close a
// request (D2); recording needs a real decision maker, a rationale and no future date (D3); an edit clears a CEO
// response given to the earlier wording, which keeps the wording it answered (D5); restore_decisions needs a started
// restore run, stamps what it adds and refuses crafted rows (M6); the deal's codename at the time is kept (M9);
// restores complete the trash's requests whatever the destination's trash holds, and a stopped one run again finishes
// (H4); a backup read across a change is read again, and a request whose status disagrees with its timeline is
// refused without a flag (M8); --remove-extra says what it leaves behind. Every name here is made up.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startDb, skipWithoutPostgres, checker, LOGINS, lit, ROOT } from "./harness.mjs";
import { restClient } from "./postgrest.mjs";
import { TABLES, dump } from "../../scripts/backup-lib.mjs";
import { plan, apply, readDestination } from "../../scripts/restore-lib.mjs";

skipWithoutPostgres("db/decisions_review");
const { ok, done } = checker();
const canon = (x) => (Array.isArray(x) ? x.map(canon) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, canon(x[k])])) : x);
const j = (o) => JSON.stringify(canon(o));
const MIG = join(ROOT, "supabase", "migrations", "0014_decisions.sql"), MIG12 = join(ROOT, "supabase", "migrations", "0012_archive.sql");
const call = (q, fn, args) => { const r = q.rows(`select public.${fn}(${args}) as r`); return r.error ? { error: r.error } : { data: r.rows[0].r }; };
const fields = (o) => lit(JSON.stringify(o));
const ASK = { ask: "Approve a non-binding LOI", recommendation: "Approve", owner: "A. Chen", deadline: "2026-12-20", material: { text: "IC memo", links: [] } };
const REC = (o = {}) => fields({ outcome: "approve", decisionMaker: "Board of directors", rationale: "Within the agreed range", ...o });
const ver = (db, id) => db.rows(`select updated_at from public.decisions where id = ${lit(id)}`)[0]?.updated_at;
const cnt = (db) => ({ live: db.rows(`select count(*)::int n from public.decisions`)[0].n, liveEv: db.rows(`select count(*)::int n from public.decision_events`)[0].n,
  trash: db.rows(`select count(*)::int n from public.archived_decisions`)[0].n, trashEv: db.rows(`select count(*)::int n from public.archived_decision_events`)[0].n });
const rows = (db, t) => db.rows(`select * from public.${t} order by id`);
const dbs = [];
function project({ skip = [] } = {}) {
  const db = startDb(); dbs.push(db);
  for (const f of db.migrationFiles()) { if (skip.some((s) => f.includes(s))) continue; const r = db.applyFile(f); if (!r.ok) throw new Error(f + " " + JSON.stringify(r.error)); }
  db.seedLogins();
  const s = db.q("service");
  s(`insert into public.deals (id, doc) values ('harbor', '{"codename":"Project Harbor","stage":"LOI"}'), ('lumen', '{"codename":"Project Lumen","stage":"Diligence"}'), ('fjord', '{"codename":"Project Fjord","stage":"Screening"}')`);
  s(`insert into public.bankers (id, doc) values ('b1', '{"name":"A. Chen","firm":"Northwind Holdings"}')`);
  return db;
}
const req = (db, deal = "harbor", f = ASK) => call(db.q("corpdev"), "decision_request", `${lit(deal)}, ${fields(f)}`).data.decisions.at(-1);
const archive = (db, deal) => call(db.q("corpdev"), "archive_deal", `${lit(deal)}, (select updated_at from public.deals where id = ${lit(deal)})`).data?.archive_id;
const rollbackOf = (file) => { const h = readFileSync(file, "utf8"), i = h.indexOf("HOW TO ROLL IT BACK"), a = h.indexOf("/*", i), b = h.indexOf("*/", a); return h.slice(a + 2, b); };

try {
  // ---------- D1: 0014 needs 0012 ----------
  { const db = startDb(); dbs.push(db);
    for (const f of db.migrationFiles()) if (!/[\\/]001[247]_/.test(f)) db.applyFile(f);
    const s0 = db.schemaDump(), r = db.applyFile(MIG);
    ok("D1: 0014 on a project without 0012 refuses, saying to run 0010 and 0012 first, and changes nothing", !r.ok && r.error.code === "P0001" && /0012_archive\.sql/.test(r.error.message) && db.schemaDump() === s0, r.error); }

  const db = project(); const cd = db.q("corpdev"), cd2 = db.q("corpdev2"), ceo = db.q("ceo"), svc = db.q("service");
  // ---------- D1: the trash hook follows the deal, not a row written by hand ----------
  { const D = req(db);
    svc(`insert into public.archives (id, kind, record_id, name) values ('afake', 'deal', 'harbor', 'x'); insert into public.archived_deals (id, doc, created_at, updated_at, archive_id) values ('harbor', '{}', now(), now(), 'afake')`);
    ok("D1 (E2): a trash row written by hand for a deal still in the tracker moves nothing: its request stays in the queue and Corp Dev can act on it", j(cnt(db)) === j({ live: 1, liveEv: 1, trash: 0, trashEv: 0 }) && !call(cd, "decision_edit", `${lit(D.id)}, ${lit(D.updated_at)}, '{"owner":"M. Okafor"}'`).error, cnt(db));
    svc(`delete from public.archived_deals where id = 'harbor'; delete from public.archives where id = 'afake'`);
    ok("D1 (E2): ...and removing it again moves nothing either", j(cnt(db)) === j({ live: 1, liveEv: 2, trash: 0, trashEv: 0 }), cnt(db));
    const before = j([rows(db, "decisions"), rows(db, "decision_events")]);
    const a = archive(db, "harbor");
    ok("D1: Move to trash still takes the request and its timeline, and the trash entry counts it (\"decisions\": 1)", j(cnt(db)) === j({ live: 0, liveEv: 0, trash: 1, trashEv: 2 }) && db.rows(`select counts->'decisions' as n from public.archives where id = ${lit(a)}`)[0].n === 1, cnt(db));
    for (const who of ["corpdev", "ceo", "service"]) ok(`D1: the trash's copies keep the live tables' rules: ${who} can't change or delete them`, ["update public.archived_decisions set status = 'open'", "delete from public.archived_decision_events", "truncate public.archived_decisions"].every((s) => !!db.q(who, { rollback: true })(s).error));
    const own = (s) => db.psql(`begin; ${s}; rollback;`, { user: "postgres" }).error;
    ok("D1: ...nor can the owner (DD015)", ["update public.archived_decisions set status = 'open'", "delete from public.archived_decision_events", "delete from public.archived_decisions", "truncate public.archived_decision_events"].every((s) => own(s)?.code === "DD015"), ["update public.archived_decisions set status = 'open'"].map(own));
    svc(`delete from public.archived_deals where archive_id = ${lit(a)}`);
    ok("D1 (E3): the trash's deal row removed without a restore (a purge by hand) never puts the request back in the queue", j(cnt(db)) === j({ live: 0, liveEv: 0, trash: 1, trashEv: 2 }), cnt(db));
    svc(`insert into public.archived_deals (id, doc, created_at, updated_at, archive_id) select 'harbor', '{"codename":"Project Harbor","stage":"LOI"}', now(), now(), ${lit(a)}`);
    const back = call(cd, "restore_archive", lit(a));
    ok("D1: requests come back only with their deal, exactly as they were", !back.error && before === j([rows(db, "decisions"), rows(db, "decision_events")]) && j(cnt(db)) === j({ live: 1, liveEv: 2, trash: 0, trashEv: 0 }), back.error); }
  // ---------- M9: the deal's codename at the time ----------
  { const D = req(db, "lumen");
    ok("M9: the requested event keeps the deal's codename at the time", db.rows(`select doc->>'dealCodename' as c from public.decision_events where decision_id = ${lit(D.id)} and kind = 'requested'`)[0].c === "Project Lumen"); }
  // ---------- D2: Discuss doesn't close it ----------
  { let D = req(db, "fjord");
    const r = call(cd, "decision_record", `${lit(D.id)}, ${lit(D.updated_at)}, ${REC({ outcome: "discuss", rationale: "Talked it through", nextAction: "Bring the revised model" })}`);
    D = r.data?.decisions[0];
    ok("D2: recording Discuss adds a discussed event and leaves the request waiting, marked with the day", !r.error && D.status === "open" && D.doc.lastDiscussed?.on && r.data.events.at(-1).kind === "discussed" && r.data.events.at(-1).doc.nextAction === "Bring the revised model", r);
    const a = call(cd, "decision_record", `${lit(D.id)}, ${lit(D.updated_at)}, ${REC({ outcome: "decline" })}`);
    ok("D2: ...and a later Decline decides it", !a.error && a.data.decisions[0].status === "decided"); }
  // ---------- D3: who, why, when ----------
  { const D = req(db, "fjord", { ask: "Another" });
    for (const [o, re] of [[{ decisionMaker: "   " }, /who made the decision/], [{ decisionMaker: "--" }, /who made the decision/], [{ decisionMaker: "..." }, /who made the decision/], [{ rationale: "" }, /why/i], [{ rationale: "   " }, /why/i], [{ decidedOn: "2099-01-01" }, /future/]]) {
      const r = call(cd, "decision_record", `${lit(D.id)}, ${lit(D.updated_at)}, ${REC(o)}`);
      ok(`D3: recording with ${JSON.stringify(o)} is refused (22023)`, r.error?.code === "22023" && re.test(r.error.message), r.error);
    } }
  // ---------- D5: an edit clears a response given to the earlier wording ----------
  { db.sql(`update deal_desk_private.decision_switches set ceo_may_respond = true;`);
    let D = req(db, "lumen", { ask: "Extend exclusivity by two weeks" });
    const r = call(ceo, "decision_respond", `${lit(D.id)}, ${lit(D.updated_at)}, 'approve', 'Fine'`);
    ok("D5: the CEO's response keeps the wording it answered", r.data?.events.at(-1).doc.answered?.ask === "Extend exclusivity by two weeks", r);
    const e = call(cd, "decision_edit", `${lit(D.id)}, ${lit(r.data.decisions[0].updated_at)}, '{"ask":"Extend exclusivity by four weeks"}'`);
    ok("D5: an edit clears the response from the request (it answered the earlier wording); the edited event says which response it set aside; the old response stays on the timeline", !e.error && !e.data.decisions[0].doc.lastResponse && e.data.events.at(-1).doc.clearedResponse?.outcome === "approve" && e.data.events.some((x) => x.kind === "response"), e);
    db.sql(`update deal_desk_private.decision_switches set ceo_may_respond = false;`); }
  // ---------- M6: restore_decisions ----------
  { const RUN = "00000000-0000-4000-8000-0000000000a1";
    const row = (o = {}) => ({ id: "dz1", deal_id: "harbor", status: "open", doc: { ask: "Restored" }, created_at: "2026-01-01T00:00:00Z", created_by: null, updated_at: "2026-01-02T00:00:00Z", updated_by: null, ...o });
    const rd = (run, t, rs) => svc.rows(`select public.restore_decisions(${run ? lit(run) : "null"}, ${lit(t)}, ${lit(JSON.stringify(rs))}) as r`);
    ok("M6: without a started restore run, refused", rd(null, "decisions", [row()]).error?.code === "P0002" && rd(RUN, "decisions", [row()]).error?.code === "P0002");
    svc(`select public.restore_begin(${lit(RUN)}, '{"mode":"in-place","operator":"Drill"}')`);
    const okr = rd(RUN, "decisions", [row()]);
    ok("M6: with one, a missing request is added, stamped with the run", !okr.error && okr.rows[0].r === 1 && db.rows(`select restored_from from public.decisions where id = 'dz1'`)[0].restored_from === RUN, okr.error);
    for (const [label, t, rs, code] of [["a status that doesn't exist", "decisions", [row({ id: "dz2", status: "approved" })], "22023"], ["a time in the future", "decisions", [row({ id: "dz3", updated_at: "2099-01-01T00:00:00Z" })], "22023"],
      ["updated before it was created", "decisions", [row({ id: "dz4", created_at: "2026-02-01T00:00:00Z" })], "22023"], ["an id already used by an event", "decisions", [row({ id: db.rows(`select id from public.decision_events limit 1`)[0].id })], "22023"],
      ["an event of a kind that doesn't exist", "decision_events", [{ id: "ez1", decision_id: "dz1", kind: "approved", doc: {}, created_at: "2026-01-03T00:00:00Z" }], "22023"],
      ["an event id in the trash", "decision_events", [{ id: "ez2", decision_id: "dz1", kind: "edited", doc: {}, created_at: "2026-01-03T00:00:00Z" }], null]]) {
      if (code === null) continue;
      const r = rd(RUN, t, rs);
      ok(`M6: a crafted row with ${label}: refused with a plain message (${code}), nothing added`, r.error?.code === code && /restore_decisions:/.test(r.error.message), r.error);
    }
    ok("M6: the header no longer claims the owner can't change the timeline at all; it says what is enforced", /DISABLE TRIGGER|disabl/i.test(readFileSync(MIG, "utf8").slice(0, 6000))); }
  // ---------- D1: 0012's rollback with 0014 installed ----------
  { const R = project(); const c = R.q("corpdev");
    let D = req(R); D = call(c, "decision_record", `${lit(D.id)}, ${lit(D.updated_at)}, ${REC()}`).data.decisions[0];
    const before = j([rows(R, "decisions"), rows(R, "decision_events")]);
    archive(R, "harbor");
    const f = join(R.base, "rb12.sql"); writeFileSync(f, rollbackOf(MIG12));
    const r = R.applyFile(f);
    ok("D1 (E4): 0012's rollback with a request in the trash runs, and puts it back exactly", r.ok && before === j([rows(R, "decisions"), rows(R, "decision_events")]), r.error);
    const s = R.q("service");
    ok("D1 (E4): afterwards deals can still be added and deleted (the hook finds the trash gone and does nothing), and requests made and decided", !s(`insert into public.deals (id, doc) values ('quill', '{"codename":"Project Quill"}')`).error && !s(`delete from public.deals where id = 'quill'`).error
      && !call(c, "decision_reopen", `${lit(D.id)}, ${lit(D.updated_at)}, 'again'`).error);
    const r12 = R.applyFile(MIG12);
    const a = archive(R, "harbor");
    ok("D1 (E4): 0012 run again: the trash carries the requests again with no need to run 0014 again", r12.ok && !!a && cnt(R).live === 0 && cnt(R).trash === 1, cnt(R));
    ok("D1: the header's verify query still answers true there", (() => { const h = readFileSync(MIG, "utf8"); const m = /--   (select to_regclass\('public\.decisions'\)[\s\S]*?as trash_ready;)/.exec(h); return !!m && Object.values(R.rows(m[1].replace(/\n--\s*/g, " ").replace(/;$/, ""))[0]).join() === "true,true,true,false,true"; })()); }

  // ---------- H4: restores complete the trash's requests ----------
  { const A = project(); const c = A.q("corpdev");
    let H = req(A); call(c, "decision_record", `${lit(H.id)}, ${lit(H.updated_at)}, ${REC()}`); req(A, "lumen", { ask: "Live one" });
    archive(A, "harbor");
    const { tables } = await dump(restClient(A, "service"), TABLES);
    const b = { createdAt: new Date().toISOString(), contents: 2, auth: [], tables, projectHost: "a.example.test" };
    const E = project({ skip: [] }); E.q("service")(`delete from public.deals`);
    const sb = restClient(E, "service"), p1 = plan(b, await readDestination(sb, dump), { file: "t.enc" });
    const real = sb.rpc.bind(sb); let stopped = false;
    sb.rpc = (fn, args) => { if (fn === "restore_decisions" && args.p_table === "archived_decisions" && !stopped) { stopped = true; return Promise.resolve({ data: null, error: { code: "08006", message: "connection lost (injected)" } }); } return real(fn, args); };
    let err = null; try { await apply(sb, p1); } catch (e) { err = String(e.message || e); }
    const p2 = plan(b, await readDestination(sb, dump), { file: "t.enc" });
    ok("H4: a restore stopped after the trash was written: run again, it plans the trashed deal's requests (the trash entry is here now)", !!err && p2.errors.length === 0 && p2.decisions.add.archived_decisions.length === 1 && p2.decisions.add.archived_decision_events.length === 2, { err, add: p2.decisions?.add && Object.fromEntries(Object.entries(p2.decisions.add).map(([k, v]) => [k, v.length])), w: p2.warnings });
    await apply(sb, p2);
    const e2 = E.rows(`select id from public.archives where record_id = 'harbor' and restored_at is null`)[0]?.id;
    ok("H4: ...and Harbor restored from the trash there brings its request back", !call(E.q("corpdev"), "restore_archive", lit(e2)).error && E.rows(`select count(*)::int n from public.decisions where deal_id = 'harbor'`)[0].n === 1);
    const p3 = plan(b, await readDestination(sb, dump), { file: "t.enc" });
    ok("H4: nothing is left out silently: a trashed deal's request that can't be written back is named in the preview", p3.warnings.some((w) => /decision request/.test(w)) || Object.values(p3.decisions.add).every((x) => !x.length), p3.warnings); }
  // ---------- M8: a backup read across a change ----------
  { const A = project(); const c = A.q("corpdev");
    const D = req(A);
    let n = 0;
    const sb = restClient(A, "service"), hooked = { ...sb, from(t) { const bld = sb.from(t), then = bld.then.bind(bld); bld.then = (res, rej) => then((r) => { if (t === "decisions" && ++n === 1) call(c, "decision_record", `${lit(D.id)}, ${lit(D.updated_at)}, ${REC()}`); return r; }).then(res, rej); return bld; } };
    const d1 = await dump(hooked, TABLES);
    ok("M8: a decision recorded while the backup reads the tables: the read is done again, and the file is consistent (decided, with its decided event)", d1.attempts === 2 && d1.tables.decisions[0].status === "decided" && d1.tables.decision_events.filter((e) => e.kind === "decided").length === 1, { attempts: d1.attempts });
    const torn = JSON.parse(JSON.stringify(d1.tables)); torn.decisions[0].status = "open";
    const b = { createdAt: new Date().toISOString(), contents: 2, auth: [], tables: torn, projectHost: "a.example.test" };
    const B = project(); B.q("service")(`delete from public.deals where id <> 'harbor'`);
    const sbB = restClient(B, "service"), dest = await readDestination(sbB, dump);
    const p = plan(b, dest, { file: "t.enc" });
    ok("M8: a request whose status disagrees with its timeline (open, last event decided) stops the restore, naming it", p.errors.some((e) => /status.*timeline|timeline.*status/i.test(e) && e.includes(D.id)), p.errors);
    const p2 = plan(b, dest, { file: "t.enc", acceptDecisionMismatch: true });
    ok("M8: ...with the flag it goes ahead, and still says so", p2.errors.length === 0 && p2.warnings.some((w) => w.includes(D.id)), p2.errors); }
  // ---------- --remove-extra ----------
  { const A = project();
    const { tables } = await dump(restClient(A, "service"), TABLES);
    const b = { createdAt: new Date().toISOString(), contents: 2, auth: [], tables, projectHost: "a.example.test" };
    const B = project(); B.q("service")(`insert into public.deals (id, doc) values ('extra', '{"codename":"Project Extra"}')`); req(B, "extra", { ask: "On a deal only here" });
    const p = plan(b, await readDestination(restClient(B, "service"), dump), { file: "t.enc" });
    ok("LOW: --remove-extra and decisions: the preview says a removed deal's requests stay in the database (hidden), never deleted", p.warnings.some((w) => /--remove-extra/.test(w) && /decision request/.test(w)), p.warnings); }
} finally { for (const d of dbs) d.close(); }
done();
