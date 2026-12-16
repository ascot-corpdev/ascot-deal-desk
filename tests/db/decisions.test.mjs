// The CEO decision queue (supabase/migrations/0014_decisions.sql) on the real migrations: who may call each function
// and read or write each table (Corp Dev, a second Corp Dev, the CEO, a login with no profile, anonymous, the service
// key, and the owner where it matters); the timeline append-only for everyone; every status change and what each
// refuses; two people responding at the same moment (a second connection); reopen and supersede keeping earlier
// outcomes; the CEO's response switched off (refused) and, in this throwaway database only, switched on (advisory, then
// binding); nothing outside the two tables changing for any outcome; the trash both ways (0012), a recording racing a
// move to the trash, the CEO seeing nothing of a trashed deal's decisions; a re-run; the header's rollback leaving 0012
// exactly as it was; 0014 before 0012; a backup and restore round trip, in place and into a replacement project
// with new login ids; and with the weekly snapshots (0013): either order twice, the trash leaving snapshots alone, one
// restore bringing back both. Every name here is made up.
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startDb, skipWithoutPostgres, checker, claimsFor, LOGINS, lit, ROOT } from "./harness.mjs";
import { restClient } from "./postgrest.mjs";
import { TABLES, dump } from "../../scripts/backup-lib.mjs";
import { plan, apply, readDestination, draftMap } from "../../scripts/restore-lib.mjs";

skipWithoutPostgres("db/decisions");
const { ok, done } = checker();
const canon = (x) => (Array.isArray(x) ? x.map(canon) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, canon(x[k])])) : x);
const j = (o) => JSON.stringify(canon(o));   // jsonb keeps its own key order: compare values, not spelling
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MIG = join(ROOT, "supabase", "migrations", "0014_decisions.sql");
const WHO = ["corpdev", "corpdev2", "ceo", "noprofile", "anon", "service"];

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
const call = (q, fn, args) => { const r = q.rows(`select public.${fn}(${args}) as r`); return r.error ? { error: r.error } : { data: r.rows[0].r }; };
const decision = (db, id) => db.rows(`select * from public.decisions where id = ${lit(id)}`)[0];
const events = (db, id) => db.rows(`select * from public.decision_events where decision_id = ${lit(id)} order by created_at, id`);
const fields = (o) => lit(j(o));
function project({ skip = [] } = {}) {
  const db = startDb();
  for (const f of db.migrationFiles()) { if (skip.some((s) => f.includes(s))) continue; const r = db.applyFile(f); if (!r.ok) throw new Error(f + " " + j(r.error)); }
  db.seedLogins();
  return db;
}
function seed(db) {
  const s = db.q("service");
  s(`insert into public.deals (id, doc) values ('harbor', '{"codename":"Project Harbor","stage":"LOI"}'), ('lumen', '{"codename":"Project Lumen","stage":"Diligence"}'), ('fjord', '{"codename":"Project Fjord","stage":"Screening"}')`);
  s(`insert into public.bankers (id, doc) values ('b1', '{"name":"A. Chen","firm":"Northwind Holdings"}')`);
  s(`insert into public.notes (id, doc) values ('n1', '{"kind":"Update","text":"First call","dealId":"harbor"}'), ('alert1', '{"kind":"Alert","dealId":"harbor","to":["ann.lee@example.test"]}')`);
  s(`insert into public.settings (id, doc) values ('alerts', '{"recipients":[{"name":"Ann Lee","email":"ann.lee@example.test"}]}'), ('links', '{"lookupUrl":"https://lookup.example.test"}')`);
  db.q("ceo")(`insert into public.notes (id, doc) values ('q1', ${lit(j({ kind: "Question", text: "Where are we on price?", dealId: "harbor", createdAt: Date.now(), authorId: LOGINS.ceo.id, authorName: "CEO" }))})`);
}
const ASK = { ask: "Approve a non-binding LOI at the low end of the range", recommendation: "Approve; the range is supported by the reserve review", owner: "A. Chen", deadline: "2026-12-20", material: { text: "IC memo v3", links: [{ label: "IC memo", url: "https://files.example.test/ic-memo" }] } };

const dbs = [];
try {
  const db = project(); dbs.push(db); seed(db);
  const cd = db.q("corpdev"), cd2 = db.q("corpdev2"), ceo = db.q("ceo");

  // ---------- every function, every login ----------
  const PUBLIC_FNS = {
    decision_request: `'harbor', ${fields(ASK)}`,
    decision_edit: `'x', now(), '{"owner":"B"}'`,
    decision_record: `'x', now(), '{"rationale":"Agreed","outcome":"approve","decisionMaker":"CEO"}'`,
    decision_reopen: `'x', now(), 'why'`,
    decision_supersede: `'x', now(), ${fields(ASK)}, 'why'`,
    decision_withdraw: `'x', now(), 'why'`,
    decision_respond: `'x', now(), 'approve', ''`,
  };
  for (const [fn, args] of Object.entries(PUBLIC_FNS)) for (const who of WHO) {
    const r = db.q(who, { rollback: true }).rows(`select public.${fn}(${args}) as r`);
    const corp = who === "corpdev" || who === "corpdev2";
    let want;
    if (who === "anon" || who === "service") want = r.error?.code === "42501" && /permission denied for function/.test(r.error.message);
    else if (fn === "decision_respond") want = r.error?.code === "42501" && (who === "ceo" ? /switched off/.test(r.error.message) : /Only the CEO/.test(r.error.message));
    else if (corp) want = fn === "decision_request" ? !r.error : r.error?.code === "DD012";   // allowed: a request is made; the others find no request 'x'
    else want = r.error?.code === "42501" && /Only Corp Dev/.test(r.error.message);
    ok(`role matrix: ${fn} as ${who} -> ${corp && fn !== "decision_respond" ? "allowed" : "refused"}`, want, r.error);
  }
  const HELPERS = ["decision_str(null, 'a', 1, 'x')", "decision_day('2026-01-01', 'x')", "decision_fields('{}', false)", "decision_who('corpdev')", "decision_state('open', 'x')",
    "decision_lock('x', now())", "decision_event('x', 'edited', '{}', now())", "decision_answer(array['x'])", "restore_decisions(null, 'decisions', '[]')"];
  for (const h of HELPERS) for (const who of WHO) {
    const r = db.q(who, { rollback: true }).rows(`select public.${h} as r`);
    const svcOk = who === "service" && h.startsWith("restore_decisions");
    ok(`role matrix: helper ${h.split("(")[0]} as ${who} -> ${svcOk ? "allowed (the restore; it then asks for a started restore run)" : "refused"}`, svcOk ? r.error?.code === "P0002" : r.error?.code === "42501", r.error);
  }
  for (const t of ["decisions_keep", "decisions_trash_in", "decisions_trash_out"]) ok(`trigger function ${t}: no login can call it`, WHO.every((w) => db.q(w, { rollback: true }).rows(`select public.${t}()`).error?.code === "42501"));
  ok("the owner's switches: no login, anon or the service key can read or change them", WHO.every((w) => db.q(w, { rollback: true }).rows(`select * from deal_desk_private.decision_switches`).error?.code === "42501"
    && db.q(w, { rollback: true }).count(`update deal_desk_private.decision_switches set ceo_may_respond = true`).error?.code === "42501"));
  ok("the switches are off as the file leaves them", j(db.rows(`select ceo_may_respond, ceo_response_binding from deal_desk_private.decision_switches`)) === j([{ ceo_may_respond: false, ceo_response_binding: false }]));

  // ---------- a request's life ----------
  let a = call(cd, "decision_request", `'harbor', ${fields(ASK)}`);
  ok("Corp Dev makes a request: open, every field as sent, stamped by the database (author and time)", !a.error && a.data.decisions[0].status === "open" && a.data.decisions[0].doc.ask === ASK.ask && j(a.data.decisions[0].doc.material) === j(ASK.material)
    && a.data.decisions[0].created_by === LOGINS.corpdev.id && a.data.decisions[0].doc.createdByName === "Corp Dev 1" && a.data.events.length === 1 && a.data.events[0].kind === "requested" && a.data.events[0].created_by === LOGINS.corpdev.id && a.data.events[0].doc.byName === "Corp Dev 1"
    && Math.abs(Date.parse(a.data.events[0].created_at) - Date.now()) < 60000, a);
  const D1 = a.data.decisions[0];
  ok("the answer is the row as a read returns it", j(decision(db, D1.id)) === j(D1));
  // validation
  const bad = [[{ ...ASK, ask: "  " }, /Say what decision/], [{ ...ASK, deadline: "2026-02-30" }, /real date/], [{ ...ASK, material: { links: [{ label: "x", url: "javascript:alert(1)" }] } }, /web address/],
    [{ ...ASK, byName: "Someone else" }, /no field "byName"/], [{ ...ASK, created_by: LOGINS.ceo.id }, /no field "created_by"/], [{ ...ASK, ask: "x".repeat(501) }, /keep it to 500/], [{ ...ASK, owner: 7 }, /must be text/]];
  for (const [f, re] of bad) { const r = call(cd, "decision_request", `'harbor', ${fields(f)}`); ok(`a bad request is refused (22023) and nothing is written: ${re}`, r.error?.code === "22023" && re.test(r.error.message), r.error); }
  ok("a request on a deal that isn't in the tracker: DD012", call(cd, "decision_request", `'nosuch', ${fields(ASK)}`).error?.code === "DD012");
  ok("after the refusals, still one request", db.rows(`select count(*)::int n from public.decisions`)[0].n === 1);

  let e = call(cd2, "decision_edit", `${lit(D1.id)}, ${lit(D1.updated_at)}, '{"owner":"M. Okafor","deadline":"2026-12-18"}'`);
  const d1e = e.data?.decisions[0];
  ok("a second Corp Dev edits it: only the fields sent change; the edited event lists from and to", !e.error && d1e.doc.owner === "M. Okafor" && d1e.doc.deadline === "2026-12-18" && d1e.doc.ask === ASK.ask && d1e.updated_by === LOGINS.corpdev2.id
    && j(e.data.events[1].doc.changes) === j({ owner: { from: "A. Chen", to: "M. Okafor" }, deadline: { from: "2026-12-20", to: "2026-12-18" } }) && e.data.events[1].doc.byName === "Corp Dev 2", e);
  const same = call(cd2, "decision_edit", `${lit(D1.id)}, ${lit(d1e.updated_at)}, '{"owner":"M. Okafor"}'`);
  ok("an edit that changes nothing writes nothing (no event, same version)", !same.error && same.data.events.length === 2 && same.data.decisions[0].updated_at === d1e.updated_at);
  // ---------- two people at once ----------
  const stale = call(cd, "decision_edit", `${lit(D1.id)}, ${lit(D1.updated_at)}, '{"owner":"Someone"}'`);
  ok("an edit against the version before someone else's: DD010, naming them and what they did; nothing saved", stale.error?.code === "DD010" && /^Corp Dev 2 changed this request after you opened it, so nothing was saved\.$/.test(stale.error.message) && decision(db, D1.id).doc.owner === "M. Okafor", stale.error);
  const bg = background(db, "corpdev2", `select public.decision_record(${lit(D1.id)}, ${lit(d1e.updated_at)}, '{"outcome":"decline","decisionMaker":"CEO","rationale":"Price too high"}')`, 1.5);
  await sleep(400);
  const t0 = Date.now();
  const fg = call(cd, "decision_record", `${lit(D1.id)}, ${lit(d1e.updated_at)}, '{"outcome":"approve","decisionMaker":"CEO","rationale":"Fits the plan"}'`);
  const bgr = await bg;
  ok("two people record at the same moment (a second connection): the first wins; the second waits for it, then gets DD010 saying who decided what", bgr.code === 0 && fg.error?.code === "DD010" && Date.now() - t0 > 700
    && /^Corp Dev 2 recorded the decision \(Decline\) after you opened it/.test(fg.error.message), { bgr, fg: fg.error });
  const ev1 = events(db, D1.id);
  ok("...and only one outcome is recorded: decline, by Corp Dev 2, with who decided and why", decision(db, D1.id).status === "decided" && ev1.filter((x) => x.kind === "decided").length === 1 && ev1[2].doc.outcome === "decline" && ev1[2].doc.decisionMaker === "CEO" && ev1[2].created_by === LOGINS.corpdev2.id && ev1[2].doc.rationale === "Price too high", ev1);
  const detail = (() => { const r = cd.rows(`select public.decision_withdraw(${lit(D1.id)}, ${lit(d1e.updated_at)}, 'x')`); return r.error; })();
  ok("DD010's message tells the page what the other person did", detail?.code === "DD010" && /recorded the decision \(Decline\)/.test(detail.message));

  // ---------- status rules ----------
  let D = decision(db, D1.id);
  for (const [fn, args, re] of [["decision_edit", `'{"owner":"X"}'`, /has been decided/], ["decision_withdraw", `'x'`, /has been decided/], ["decision_record", `'{"rationale":"Agreed","outcome":"approve","decisionMaker":"CEO"}'`, /has been decided/]]) {
    const r = call(cd, fn, `${lit(D.id)}, ${lit(D.updated_at)}, ${args}`);
    ok(`${fn} on a decided request: DD011`, r.error?.code === "DD011" && re.test(r.error.message), r.error);
  }
  ok("reopen needs a reason", call(cd, "decision_reopen", `${lit(D.id)}, ${lit(D.updated_at)}, '  '`).error?.code === "22023");
  const ro = call(cd, "decision_reopen", `${lit(D.id)}, ${lit(D.updated_at)}, 'Seller came back with a lower price'`);
  ok("reopen: back in the queue; the earlier outcome stays on the timeline and is named in the reopened event", !ro.error && ro.data.decisions[0].status === "reopened" && !("outcome" in ro.data.decisions[0].doc)
    && ro.data.events.length === 4 && ro.data.events[2].kind === "decided" && ro.data.events[2].doc.outcome === "decline" && ro.data.events[3].doc.previousOutcome.outcome === "decline" && ro.data.events[3].doc.reason === "Seller came back with a lower price", ro);
  D = ro.data.decisions[0];
  const rec2 = call(cd2, "decision_record", `${lit(D.id)}, ${lit(D.updated_at)}, '{"rationale":"Agreed","outcome":"approve","decisionMaker":"Board of directors","decidedOn":"2026-12-12","nextAction":"Send the LOI"}'`);
  ok("a decision maker with no login (a typed name), and the day decided, are recorded", !rec2.error && rec2.data.decisions[0].doc.outcome.decisionMaker === "Board of directors" && rec2.data.decisions[0].doc.outcome.decidedOn === "2026-12-12" && rec2.data.events[4].doc.nextAction === "Send the LOI", rec2.error);
  ok("the day decided can't be in the future", call(cd, "decision_record", `${lit(D.id)}, ${lit(D.updated_at)}, '{"rationale":"Agreed","outcome":"approve","decisionMaker":"X","decidedOn":"2099-01-01"}'`).error?.code === "22023");
  D = rec2.data.decisions[0];
  const sup = call(cd, "decision_supersede", `${lit(D.id)}, ${lit(D.updated_at)}, ${fields({ ...ASK, ask: "Approve a binding offer at the revised price" })}, 'Price moved'`);
  const [OLD, NEW] = [sup.data?.decisions.find((x) => x.id === D.id), sup.data?.decisions.find((x) => x.id !== D.id)];
  ok("supersede: the old request is superseded and points to the new; the new is open, points back, on the same deal", !sup.error && OLD.status === "superseded" && OLD.doc.supersededBy === NEW.id && NEW.status === "open" && NEW.doc.supersedes === OLD.id && NEW.deal_id === "harbor", sup);
  ok("supersede: every earlier outcome (decline, then approve) is still on the old request's timeline, and the old one keeps its last outcome", j(events(db, OLD.id).map((x) => x.kind)) === j(["requested", "edited", "decided", "reopened", "decided", "superseded"])
    && events(db, OLD.id).filter((x) => x.kind === "decided").map((x) => x.doc.outcome).join() === "decline,approve" && OLD.doc.outcome.outcome === "approve");
  ok("a superseded request can't be changed, decided, reopened or replaced again: DD011", ["decision_edit|'{\"owner\":\"X\"}'", "decision_record|'{\"outcome\":\"approve\",\"decisionMaker\":\"X\",\"rationale\":\"Y\"}'", "decision_reopen|'x'", `decision_supersede|${fields(ASK)}, 'x'`].every((s) => { const [fn, args] = s.split("|"); return call(cd, fn, `${lit(OLD.id)}, ${lit(OLD.updated_at)}, ${args}`).error?.code === "DD011"; }));
  const wd = call(cd, "decision_withdraw", `${lit(NEW.id)}, ${lit(NEW.updated_at)}, 'No longer needed'`);
  ok("withdraw: an open request leaves the queue, with the reason", !wd.error && wd.data.decisions[0].status === "withdrawn" && wd.data.events[1].kind === "withdrawn" && wd.data.events[1].doc.reason === "No longer needed");
  const wr = call(cd, "decision_reopen", `${lit(NEW.id)}, ${lit(wd.data.decisions[0].updated_at)}, 'Back on'`);
  ok("a withdrawn request can be reopened", !wr.error && wr.data.decisions[0].status === "reopened" && wr.data.events[2].doc.previousStatus === "withdrawn");

  // ---------- reads ----------
  const L = call(cd, "decision_request", `'lumen', ${fields({ ask: "Extend exclusivity by two weeks" })}`).data.decisions[0];
  const rowsAs = (who, sql) => db.q(who).rows(sql);
  ok("the CEO reads every request and event on deals in the tracker", rowsAs("ceo", `select id from public.decisions`).rows.length === 3 && rowsAs("ceo", `select id from public.decision_events`).rows.length === db.rows(`select count(*)::int n from public.decision_events`)[0].n);
  ok("a login with no profile reads none (no error)", !rowsAs("noprofile", `select id from public.decisions`).error && rowsAs("noprofile", `select id from public.decisions`).rows.length === 0 && rowsAs("noprofile", `select id from public.decision_events`).rows.length === 0);
  ok("anonymous callers can't read them", rowsAs("anon", `select id from public.decisions`).error?.code === "42501" && rowsAs("anon", `select id from public.decision_events`).error?.code === "42501");

  // ---------- append-only, for everyone ----------
  for (const who of ["corpdev", "corpdev2", "ceo", "noprofile", "anon", "service"]) {
    const q = db.q(who, { rollback: true });
    const r = ["update public.decision_events set doc = '{}'", "delete from public.decision_events", "truncate public.decision_events", "update public.decisions set status = 'open'", "delete from public.decisions", "insert into public.decision_events (id, decision_id, kind) values ('x', " + lit(L.id) + ", 'edited')", "insert into public.decisions (id, deal_id) values ('x', 'harbor')"].map((s) => q(s).error?.code);
    ok(`${who}: can't insert, update, delete or truncate either table directly (no grant)`, r.every((c) => c === "42501"), r);
  }
  const own = (s) => db.psql(`begin; ${s}; rollback;`, { user: "postgres" }).error;
  ok("the owner (SQL editor) can't change or delete an event, delete a request, change a request's id or deal, or empty either table: DD015",
    ["update public.decision_events set doc = '{}'", "delete from public.decision_events", "truncate public.decision_events", "delete from public.decisions", `update public.decisions set id = 'z' where id = ${lit(L.id)}`, `update public.decisions set deal_id = 'lumen' where id = ${lit(D1.id)}`]
      .every((s) => own(s)?.code === "DD015"), ["update public.decision_events set doc = '{}'", "delete from public.decisions"].map(own));
  ok("truncating the requests is refused too (the timeline points at them)", !!own("truncate public.decisions") && !!own("truncate public.decisions cascade"));
  ok("a client can't set an event's time or author: no function takes them and every function stamps both from the database", events(db, L.id)[0].created_by === LOGINS.corpdev.id && Math.abs(Date.parse(events(db, L.id)[0].created_at) - Date.now()) < 60000);

  // ---------- the CEO's response ----------
  const before = j(decision(db, L.id));
  const off = call(ceo, "decision_respond", `${lit(L.id)}, ${lit(L.updated_at)}, 'approve', 'Fine by me'`);
  ok("switched off (as shipped): the CEO's response is refused (42501) and nothing changes", off.error?.code === "42501" && /switched off/.test(off.error.message) && j(decision(db, L.id)) === before && events(db, L.id).length === 1, off.error);
  ok("switched off: Corp Dev can't use the CEO's function either", call(cd, "decision_respond", `${lit(L.id)}, ${lit(L.updated_at)}, 'approve', ''`).error?.code === "42501");
  db.sql(`update deal_desk_private.decision_switches set ceo_may_respond = true, changed_at = now();`);
  const T = (sql) => db.rows(sql);
  const snapshot = () => j(["deals", "bankers", "notes", "settings", "history", "kensho_store"].map((t) => T(`select * from public.${t} order by 1`))) + j(T(`select count(*)::int n from net.http_request_queue`));
  const outside = snapshot();
  const on = call(ceo, "decision_respond", `${lit(L.id)}, ${lit(L.updated_at)}, 'Approve', 'Fine by me'`);
  const le = events(db, L.id);
  ok("switched on (test database only), advisory: recorded as the CEO's own response (their id, the database's time), and the request stays in the queue", !on.error && on.data.decisions[0].status === "open" && le.length === 2 && le[1].kind === "response"
    && le[1].doc.outcome === "approve" && le[1].doc.byName === "CEO" && le[1].created_by === LOGINS.ceo.id && Math.abs(Date.parse(le[1].created_at) - Date.now()) < 60000 && on.data.decisions[0].doc.lastResponse.outcome === "approve", on);
  ok("switched on: a stale response gets DD010", call(ceo, "decision_respond", `${lit(L.id)}, ${lit(L.updated_at)}, 'decline', ''`).error?.code === "DD010");
  ok("switched on: an outcome other than Approve, Decline or Discuss is refused", call(ceo, "decision_respond", `${lit(L.id)}, ${lit(on.data.decisions[0].updated_at)}, 'veto', ''`).error?.code === "22023");
  db.sql(`update deal_desk_private.decision_switches set ceo_response_binding = true;`);
  const talk = call(ceo, "decision_respond", `${lit(L.id)}, ${lit(on.data.decisions[0].updated_at)}, 'discuss', 'Let us talk Monday'`);
  ok("switched on and binding: a Discuss response never decides (it stays waiting)", !talk.error && talk.data.decisions[0].status === "open" && talk.data.events.at(-1).kind === "response", talk);
  const bind = call(ceo, "decision_respond", `${lit(L.id)}, ${lit(talk.data.decisions[0].updated_at)}, 'decline', 'Not at this price'`);
  ok("switched on and binding: the response also records the decision, with the CEO as decision maker, after the response on the timeline", !bind.error && bind.data.decisions[0].status === "decided" && bind.data.decisions[0].doc.outcome.decisionMaker === "CEO"
    && j(bind.data.events.map((x) => x.kind)) === j(["requested", "response", "response", "response", "decided"]) && bind.data.events[4].doc.via === "ceo-response" && bind.data.events[4].created_by === LOGINS.ceo.id, bind);
  // every kind of outcome and change, by Corp Dev and the CEO: nothing outside the two tables moves
  const F = call(cd, "decision_request", `'fjord', ${fields({ ask: "Pass on Fjord" })}`).data.decisions[0];
  let v = F;
  for (const step of [["decision_edit", `'{"recommendation":"Pass"}'`], ["decision_record", `'{"rationale":"Agreed","outcome":"approve","decisionMaker":"CEO"}'`], ["decision_reopen", `'again'`], ["decision_record", `'{"rationale":"Agreed","outcome":"decline","decisionMaker":"CEO"}'`],
    ["decision_reopen", `'again'`], ["decision_record", `'{"rationale":"Talked it through","outcome":"discuss","decisionMaker":"CEO"}'`], ["decision_withdraw", `'not needed'`], ["decision_reopen", `'again'`]]) {
    const r = call(cd, step[0], `${lit(v.id)}, ${lit(v.updated_at)}, ${step[1]}`); if (r.error) { ok(`step ${step[0]}`, false, r.error); break; } v = r.data.decisions[0]; }
  const sp = call(cd, "decision_supersede", `${lit(v.id)}, ${lit(v.updated_at)}, ${fields({ ask: "Pass on Fjord for now" })}, ''`).data.decisions.find((x) => x.id !== v.id);
  call(ceo, "decision_respond", `${lit(sp.id)}, ${lit(sp.updated_at)}, 'decline', ''`);
  ok("every outcome (approve, decline, discuss; Corp Dev's and the CEO's), edit, reopen, withdraw and supersede leaves deals, bankers, notes (questions and alert records), settings, history and kensho_store byte for byte as they were, and queues no outgoing request (no email, no function)", snapshot() === outside);
  ok("...and the deals' stages are untouched", j(T(`select id, doc->>'stage' as s from public.deals order by id`)) === j([{ id: "fjord", s: "Screening" }, { id: "harbor", s: "LOI" }, { id: "lumen", s: "Diligence" }]));
  db.sql(`update deal_desk_private.decision_switches set ceo_may_respond = false, ceo_response_binding = false, changed_at = null;`);
  ok("switched off again: refused again", call(ceo, "decision_respond", `${lit(sp.id)}, ${lit(decision(db, sp.id).updated_at)}, 'approve', ''`).error?.code === "42501");
  ok("existing CEO questions still work beside it: the CEO asks, Corp Dev answers", !ceo(`insert into public.notes (id, doc) values ('q2', ${lit(j({ kind: "Question", text: "And the timing?", dealId: "harbor", createdAt: Date.now(), authorId: LOGINS.ceo.id, authorName: "CEO" }))})`).error
    && !cd(`insert into public.notes (id, doc) values ('a2', ${lit(j({ kind: "Answer", text: "Next week", dealId: "harbor", replyTo: "q2", createdAt: Date.now(), authorId: LOGINS.corpdev.id, authorName: "Corp Dev 1" }))})`).error);

  // ---------- the trash (0012) ----------
  const live = () => ({ d: T(`select * from public.decisions where deal_id = 'harbor' order by id`), e: T(`select * from public.decision_events where decision_id in (select id from public.decisions where deal_id = 'harbor') order by id`) });
  const H0 = live();
  ok("Harbor has requests and a timeline to move", H0.d.length === 2 && H0.e.length >= 8);
  for (const how of ["Move to trash", "an old page's delete"]) {
    let entry;
    if (how === "Move to trash") entry = call(cd, "archive_deal", `'harbor', (select updated_at from public.deals where id = 'harbor')`).data.archive_id;
    else { cd(`delete from public.deals where id = 'harbor'`); entry = T(`select id from public.archives where record_id = 'harbor' and restored_at is null`)[0]?.id; }
    ok(`${how}: Harbor's requests and timeline leave the queue, into the trash under its entry`, !!entry && live().d.length === 0 && T(`select count(*)::int n from public.archived_decisions where archive_id = ${lit(entry)}`)[0].n === 2
      && T(`select count(*)::int n from public.archived_decision_events where archive_id = ${lit(entry)}`)[0].n === H0.e.length);
    ok(`${how}: the CEO sees nothing of them (not the requests, the timeline or the trash's copies)`, rowsAs("ceo", `select id from public.decisions where deal_id = 'harbor'`).rows.length === 0 && rowsAs("ceo", `select id from public.decision_events where decision_id = ${lit(D1.id)}`).rows.length === 0
      && rowsAs("ceo", `select id from public.archived_decisions`).error?.code === "42501" && rowsAs("ceo", `select id from public.archived_decision_events`).error?.code === "42501");
    ok(`${how}: Corp Dev can't change them, or add one, while the deal is in the trash (DD012)`, call(cd, "decision_reopen", `${lit(OLD.id)}, ${lit(OLD.updated_at)}, 'x'`).error?.code === "DD012" && call(cd, "decision_request", `'harbor', ${fields(ASK)}`).error?.code === "DD012");
    ok(`${how}: the timeline in the trash can't be touched by any login`, WHO.every((w) => db.q(w, { rollback: true })(`delete from public.archived_decision_events`).error?.code === "42501"));
    const back = call(cd2, "restore_archive", lit(entry));
    ok(`${how}, then Restore: every request and event back exactly (ids, times, authors, documents), the trash's copies empty`, !back.error && j(live()) === j(H0) && T(`select count(*)::int n from public.archived_decisions`)[0].n === 0 && T(`select count(*)::int n from public.archived_decision_events`)[0].n === 0, back.error);
    ok(`${how}, then Restore: the CEO reads them again and Corp Dev can act on them`, rowsAs("ceo", `select id from public.decisions where deal_id = 'harbor'`).rows.length === 2);
  }
  // a recording racing a move to the trash: the move waits; the decision goes to the trash with its event
  { const Q = call(cd, "decision_request", `'lumen', ${fields({ ask: "Raced" })}`).data.decisions[0];
    const bgr2 = background(db, "corpdev2", `select public.decision_record(${lit(Q.id)}, ${lit(Q.updated_at)}, '{"rationale":"Agreed","outcome":"approve","decisionMaker":"CEO"}')`, 1.5);
    await sleep(400);
    const mv = call(cd, "archive_deal", `'lumen', (select updated_at from public.deals where id = 'lumen')`);
    const r2 = await bgr2;
    ok("a decision being recorded while its deal is moved to the trash: the move waits, and the request goes with its new event, nothing left behind", r2.code === 0 && !mv.error && T(`select count(*)::int n from public.decisions where deal_id = 'lumen'`)[0].n === 0
      && T(`select status from public.archived_decisions where id = ${lit(Q.id)}`)[0]?.status === "decided" && T(`select count(*)::int n from public.archived_decision_events where decision_id = ${lit(Q.id)}`)[0].n === 2, { r2, mv: mv.error });
    ok("...and restoring Lumen brings it back decided", !call(cd, "restore_archive", lit(mv.data.archive_id)).error && decision(db, Q.id)?.status === "decided"); }
  // a request being made while its deal is moved to the trash: the request waits, then is refused
  { const bgm = background(db, "corpdev2", `select public.archive_deal('fjord', (select updated_at from public.deals where id = 'fjord'))`, 1.5);
    await sleep(400);
    const rq = call(cd, "decision_request", `'fjord', ${fields({ ask: "Too late" })}`);
    const r3 = await bgm;
    ok("a request made while its deal is being moved to the trash waits, then is refused (DD012); nothing is left live", r3.code === 0 && rq.error?.code === "DD012" && T(`select count(*)::int n from public.decisions where deal_id = 'fjord'`)[0].n === 0, { r3, rq: rq.error });
    call(cd, "restore_archive", lit(T(`select id from public.archives where record_id = 'fjord' and restored_at is null`)[0].id)); }

  // ---------- re-run ----------
  const s1 = db.schemaDump(), data1 = db.dataDump();
  const re = db.applyFile(MIG);
  ok("0014 run again: applies, with no warning, and changes nothing (schema and every row)", re.ok && !re.warnings.length && db.schemaDump() === s1 && db.dataDump() === data1, re.error);
  const re12 = db.applyFile(join(ROOT, "supabase", "migrations", "0012_archive.sql"));
  // 0012 run again puts back its own versions of the functions 0017 replaces and takes away 0018's read grant, so 0017 and
  // 0018 are run again after it (their headers say so)
  const m17 = db.migrationFiles().find((f) => /[\\/]0017_/.test(f)), re17 = m17 ? db.applyFile(m17) : { ok: true };
  const m18 = db.migrationFiles().find((f) => /[\\/]0018_/.test(f)), re18 = m18 ? db.applyFile(m18) : { ok: true };
  ok("0012 run again after 0014 (and 0017 and 0018 again after it): the decisions' trash triggers are still there", re12.ok && re17.ok && re18.ok && db.schemaDump() === s1 && T(`select count(*)::int n from pg_trigger where tgname in ('decisions_to_trash', 'decisions_from_trash')`)[0].n === 2);
  ok("the verify query in the header answers true, true, true, false, true", (() => { const h = readFileSync(MIG, "utf8"); const m = /--   (select to_regclass\('public\.decisions'\)[\s\S]*?as trash_ready;)/.exec(h); if (!m) return false;
    const q = m[1].replace(/\n--\s*/g, " ").replace(/;$/, ""); return j(Object.values(T(q)[0])) === j([true, true, true, false, true]); })());

  // ---------- the backup's round trip ----------
  const backup = async (src) => { const { tables } = await dump(restClient(src, "service"), TABLES); return { createdAt: new Date().toISOString(), contents: 2, auth: [], tables, projectHost: "a.example.test" }; };
  const hm = call(cd, "archive_deal", `'harbor', (select updated_at from public.deals where id = 'harbor')`).data.archive_id;   // Harbor's requests in the trash; Lumen's and Fjord's live
  const b = await backup(db);
  ok("the backup holds both tables and the trash's copies", b.tables.decisions.length === T(`select count(*)::int n from public.decisions`)[0].n && b.tables.decision_events.length > 0 && b.tables.archived_decisions.length === 2 && b.tables.archived_decision_events.length === H0.e.length);
  // as they were, except restored_from: a restore stamps each row it adds with its run (checked below)
  const cols = (src, t) => src.rows(`select * from public.${t} order by id`).map(({ restored_from, ...r }) => r);
  { const B = project(); dbs.push(B);
    const sb = restClient(B, "service"), p = plan(b, await readDestination(sb, dump), { file: "t.enc" });
    ok("into an empty project (same logins): the plan adds every request, event and trashed copy", p.errors.length === 0 && p.decisions.add.decisions.length === b.tables.decisions.length && p.decisions.add.archived_decisions.length === 2, p.errors);
    await apply(sb, p);
    ok("...every live request and event exactly as it was (ids, times, authors, documents)", j(cols(B, "decisions")) === j(cols(db, "decisions")) && j(cols(B, "decision_events")) === j(cols(db, "decision_events")));
    ok("...each row the restore added is stamped with its restore run (restored_from), and the run is recorded", B.rows(`select count(*)::int n from public.decisions where restored_from is null`)[0].n === 0 && B.rows(`select count(distinct restored_from)::int n from public.decision_events`)[0].n === 1
      && B.rows(`select count(*)::int n from public.restore_runs r join public.decisions d on d.restored_from = r.id`)[0].n > 0);
    ok("...Harbor's are in the trash with Harbor, the CEO sees none of them", j(cols(B, "archived_decisions")) === j(cols(db, "archived_decisions")) && j(cols(B, "archived_decision_events")) === j(cols(db, "archived_decision_events")) && B.q("ceo").rows(`select id from public.decisions where deal_id = 'harbor'`).rows.length === 0);
    const again = plan(b, await readDestination(sb, dump), { file: "t.enc" });
    ok("...run again: nothing left to add", again.errors.length === 0 && Object.values(again.decisions.add).every((x) => x.length === 0));
    ok("...restoring Harbor from that trash brings its requests back live", !call(B.q("corpdev"), "restore_archive", lit(hm)).error && j(B.rows(`select * from public.decisions where deal_id = 'harbor' order by id`).map(({ restored_from, ...r }) => r)) === j(H0.d.map(({ restored_from, ...r }) => r)));
    // in place: a request changed here since the backup is left as it is (said), a missing event is never invented
    const W = B.rows(`select * from public.decisions where status = 'decided' and id in (${b.tables.decisions.map((x) => lit(x.id)).join(", ")}) order by id limit 1`)[0];
    call(B.q("corpdev"), "decision_reopen", `${lit(W.id)}, ${lit(W.updated_at)}, 'Changed here'`);
    const p2 = plan(b, await readDestination(sb, dump), { file: "t.enc" });
    ok("in place, after a change here: the request is left as it is here and the preview says so", p2.errors.length === 0 && p2.decisions.differ.includes(W.id) && p2.warnings.some((w) => /decision request.*left as/.test(w)) && p2.decisions.add.decisions.length === 0);
  }
  { const E = startDb(); dbs.push(E);
    for (const f of E.migrationFiles()) E.applyFile(f);
    const NEW = { ceo: "10000000-0000-4000-8000-00000000c001", corpdev: "10000000-0000-4000-8000-00000000d001", corpdev2: "10000000-0000-4000-8000-00000000d002" };
    const people = [["ceo", "ceo", "CEO", "ceo"], ["corpdev", "corpdev1", "Corp Dev 1", "corpdev"], ["corpdev2", "corpdev2", "Corp Dev 2", "corpdev"]];
    E.psql(`insert into auth.users (id, email, email_confirmed_at) values ${people.map(([k, u]) => `('${NEW[k]}', '${u}@example.test', now())`).join(", ")};`);
    E.q("service")(`insert into public.profiles (id, username, display_name, role) values ${people.map(([k, u, n, r]) => `('${NEW[k]}', '${u}', '${n}', '${r}')`).join(", ")}`);
    const sb = restClient(E, "service"), dest = await readDestination(sb, dump);
    const map = { ...draftMap(b, dest, { file: "t.enc" }), status: "confirmed" };
    const p = plan(b, dest, { map, file: "t.enc" });
    ok("into a replacement project (new login ids): no error, every request planned", p.errors.length === 0 && p.decisions.add.decisions.length === b.tables.decisions.length, p.errors);
    await apply(sb, p);
    const idMap = Object.fromEntries(people.map(([k]) => [LOGINS[k].id, NEW[k]]));
    const mapped = (rows, cols2) => rows.map((r) => { const o = { ...r }; for (const c of cols2) if (o[c]) o[c] = idMap[o[c]] || o[c]; return o; });
    ok("...every request and event with its own id and time, created_by and updated_by mapped to the logins here; names kept", j(cols(E, "decisions")) === j(mapped(cols(db, "decisions"), ["created_by", "updated_by"])) && j(cols(E, "decision_events")) === j(mapped(cols(db, "decision_events"), ["created_by"])));
    ok("...the trashed deal's copies too", j(cols(E, "archived_decisions")) === j(mapped(cols(db, "archived_decisions"), ["created_by", "updated_by"])) && j(cols(E, "archived_decision_events")) === j(mapped(cols(db, "archived_decision_events"), ["created_by"])));
    ok("...a CEO response's author is the CEO login here", E.rows(`select created_by from public.decision_events where kind = 'response' limit 1`)[0]?.created_by === NEW.ceo);
  }
  { const N = project({ skip: ["0014_"] }); dbs.push(N);
    const p = plan(b, await readDestination(restClient(N, "service"), dump), { file: "t.enc" });
    ok("into a project without 0014: refused before anything is written, saying to run it", p.errors.some((x) => /0014_decisions\.sql/.test(x))); }
  db.q("service")(`select public.restore_begin('00000000-0000-4000-8000-0000000000b1', '{"mode":"in-place","operator":"Drill"}')`);
  ok("restore_decisions refuses a request whose deal isn't in the tracker, and a person who isn't a login here", db.q("service").rows(`select public.restore_decisions('00000000-0000-4000-8000-0000000000b1', 'decisions', ${lit(j([{ id: "zz", deal_id: "nosuch", status: "open", doc: {}, created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z" }]))})`).error?.code === "23503"
    && db.q("service").rows(`select public.restore_decisions('00000000-0000-4000-8000-0000000000b1', 'decision_events', ${lit(j([{ id: "zz", decision_id: L.id, kind: "edited", doc: {}, created_at: "2026-01-01T00:00:00Z", created_by: "20000000-0000-4000-8000-000000000001" }]))})`).error?.code === "23503");
} finally { /* closed below */ }

// ---------- the header's rollback: 0012 exactly as it was ----------
{
  const R = project({ skip: ["0014_"] }); dbs.push(R); seed(R);
  const cdR = R.q("corpdev");
  call(cdR, "archive_deal", `'lumen', (select updated_at from public.deals where id = 'lumen')`);
  const schema0 = R.schemaDump(), data0 = R.dataDump();
  ok("rollback: 0014 applies on a project with 0012 and records in its trash", R.applyFile(MIG).ok);
  call(cdR, "decision_request", `'harbor', ${fields(ASK)}`);
  const head = readFileSync(MIG, "utf8"), i = head.indexOf("HOW TO ROLL IT BACK"), a0 = head.indexOf("/*", i), b0 = head.indexOf("*/", a0);
  const rb = head.slice(a0 + 2, b0).replace(/^\s*-- ROLLBACK BEGIN\n/, "\n").replace(/-- ROLLBACK END\s*$/, "");   // the go-live format: the block between its two marker lines
  ok("the header has a rollback block wrapped in begin and commit", i > 0 && /^\s*begin;/.test(rb) && /commit;\s*$/.test(rb));
  const f = join(R.base, "rollback-0014.sql"); writeFileSync(f, rb);
  const r = R.applyFile(f);
  ok("the rollback runs as written, with no warning", r.ok && !r.warnings.length, r.error || r.warnings);
  ok("after the rollback the schema is exactly as before 0014 (0012's functions, triggers and tables untouched)", R.schemaDump() === schema0);
  ok("...and every row of the tracker and the trash is as before (the decision tables are gone)", R.dataDump().split("\n").filter((l) => !/decision/.test(l)).join("\n") === data0.split("\n").filter((l) => !/decision/.test(l)).join("\n"));
  const lumen = R.rows(`select id from public.archives where record_id = 'lumen' and restored_at is null`)[0].id;
  ok("...and the trash still works: restore Lumen, move it again", !call(cdR, "restore_archive", lit(lumen)).error && !call(cdR, "archive_deal", `'lumen', (select updated_at from public.deals where id = 'lumen')`).error);
  ok("0014 again after its rollback: applies cleanly", R.applyFile(MIG).ok);
}
// ---------- 0014 on a project without 0012: refused, nothing changed; then 0012, then 0014 ----------
{
  const P = project({ skip: ["0012_", "0014_", "0017_", "0018_"] }); dbs.push(P); seed(P);
  const s0 = P.schemaDump(), r1 = P.applyFile(MIG);
  ok("0014 without 0012: refused (P0001, naming 0012), and nothing changed", !r1.ok && r1.error.code === "P0001" && /0012_archive\.sql/.test(r1.error.message) && P.schemaDump() === s0, r1.error);
  const r2 = P.applyFile(join(ROOT, "supabase", "migrations", "0012_archive.sql")), r3 = P.applyFile(MIG);
  ok("then 0012, then 0014 (the README's order): the triggers are in place and a moved deal takes its request", r2.ok && r3.ok && !call(P.q("corpdev"), "decision_request", `'harbor', ${fields(ASK)}`).error && !call(P.q("corpdev"), "archive_deal", `'harbor', (select updated_at from public.deals where id = 'harbor')`).error
    && P.rows(`select count(*)::int n from public.archived_decisions`)[0].n === 1 && P.rows(`select count(*)::int n from public.decisions`)[0].n === 0);
}
// ---------- with the weekly snapshots (0013) ----------
// A snapshot as the page builds it (tests/db/snapshots.test.mjs has the same shape), naming Harbor.
{
  // (the times are taken when it is saved: 0013 wants a capture time within five minutes of the save)
  const day = (ms) => new Date(ms).toISOString().slice(0, 10);
  const snapDoc = (NOW = Date.now()) => ({ v: 1, kind: "manual", label: "Board meeting", reportDate: day(NOW), tz: "UTC", cutoff: new Date(NOW).toISOString(), capturedAt: new Date(NOW).toISOString(), capturedByName: "A. Chen",
    currency: "USD", unit: "$M", rules: { pipelineStages: ["Screening", "NDA signed", "LOI", "Diligence"], stageOrder: ["Screening", "NDA signed", "LOI", "Diligence", "Closed", "On hold", "Dead"], missingEv: "left out", stallDays: 30, stallRule: "quiet", exits: "leaves", lateAfterMinutes: 15 },
    deals: [{ id: "harbor", name: "Project Harbor", stage: "LOI", track: "Acquire", ev: 310, stageSince: null, createdAt: 1790000000000, lastActivityAt: 1790000000000, decisions: 1 }],
    totals: { deals: 1, pipelineDeals: 1, pipelineEv: 310, pipelineEvKnown: 1, pipelineEvMissing: 0, stalled: 0, decisionsOutstanding: 1 } });
  const SID = "bl-" + "a1b2c3d4e5f6";
  const snapSave = (db) => db.q("corpdev").rows(`select public.snapshot_save(${lit(SID)}, ${lit(JSON.stringify(snapDoc()))}::jsonb) as r`);
  const files = (db) => db.migrationFiles(), at = (db, n) => files(db).find((f) => f.includes(`/${n}_`));
  // 0013 and 0014 in either order, twice
  const REF = (() => { const d = startDb(); dbs.push(d); for (const f of files(d)) d.applyFile(f); const r = d.schemaDump(); return r; })();
  for (const order of [["0013", "0014"], ["0014", "0013"]]) {
    const d = startDb(); dbs.push(d);
    for (const f of files(d)) if (!/\/001[34]_/.test(f)) d.applyFile(f);
    d.seedLogins(); seed(d);
    const seq = [...order, ...order].map((n) => at(d, n));
    const first = [d.applyFile(seq[0]), d.applyFile(seq[1])];
    ok(`0013 and 0014 in the order ${order.join(", ")}: both apply`, first.every((r) => r.ok && !r.warnings.length), first.map((r) => r.error));
    const s1 = !snapSave(d).error && !call(d.q("corpdev"), "decision_request", `'harbor', ${fields(ASK)}`).error;
    const data = d.dataDump();
    const again = [d.applyFile(seq[2]), d.applyFile(seq[3])];
    ok(`...and again in the same order: nothing changes (schema and every row, a snapshot and a request included)`, s1 && again.every((r) => r.ok && !r.warnings.length) && d.dataDump() === data);
    ok(`...ending exactly as a new project with every migration in order (the trash triggers in place whichever came first)`, d.schemaDump() === REF && d.rows(`select count(*)::int n from pg_trigger where tgname in ('decisions_to_trash', 'decisions_from_trash')`)[0].n === 2);
  }
  // the trash carries decisions; snapshots are untouched
  const W = project(); dbs.push(W); seed(W);
  ok("(a snapshot naming Harbor, and a request on Harbor)", !snapSave(W).error && !call(W.q("corpdev"), "decision_request", `'harbor', ${fields(ASK)}`).error);
  const snaps0 = JSON.stringify(W.rows(`select * from public.snapshots order by id`)), dec0 = JSON.stringify(W.rows(`select * from public.decisions order by id`));
  const ent = call(W.q("corpdev"), "archive_deal", `'harbor', (select updated_at from public.deals where id = 'harbor')`).data?.archive_id;
  ok("Harbor to the trash: its request goes too; the snapshot naming Harbor stays exactly as it was", !!ent && W.rows(`select count(*)::int n from public.decisions`)[0].n === 0 && W.rows(`select count(*)::int n from public.archived_decisions`)[0].n === 1 && JSON.stringify(W.rows(`select * from public.snapshots order by id`)) === snaps0);
  ok("...restored: the request is back exactly, the snapshot still untouched", !call(W.q("corpdev"), "restore_archive", lit(ent)).error && JSON.stringify(W.rows(`select * from public.decisions order by id`)) === dec0 && JSON.stringify(W.rows(`select * from public.snapshots order by id`)) === snaps0);
  // a backup holding both, restored in one run
  const ent2 = call(W.q("corpdev"), "archive_deal", `'lumen', (select updated_at from public.deals where id = 'lumen')`).data?.archive_id;
  call(W.q("corpdev"), "decision_request", `'fjord', ${fields({ ask: "Pass on Fjord" })}`);
  void ent2;
  const { tables } = await dump(restClient(W, "service"), TABLES);
  const b = { createdAt: new Date().toISOString(), contents: 2, auth: [], tables, projectHost: "w.example.test" };
  const V = project(); dbs.push(V);
  const sb = restClient(V, "service"), p = plan(b, await readDestination(sb, dump), { file: "t.enc" });
  ok("a backup with snapshots and decisions: one plan adds both, with no error", p.errors.length === 0 && p.snapshots.snapshots.add.length === 1 && p.decisions.add.decisions.length === 2, p.errors);
  await apply(sb, p);
  const rows = (db, t) => JSON.stringify(db.rows(`select * from public.${t} order by id`).map(({ restored_from, ...r }) => r));
  ok("...one run restores both exactly: the snapshot, the requests and their timelines (Lumen's request back in the trash with Lumen)", ["snapshots", "decisions", "decision_events", "archived_decisions"].every((t) => rows(V, t) === rows(W, t)), ["snapshots", "decisions", "decision_events", "archived_decisions"].filter((t) => rows(V, t) !== rows(W, t)));
  const p2 = plan(b, await readDestination(sb, dump), { file: "t.enc" });
  ok("...run again: nothing left to add for either", p2.errors.length === 0 && Object.values(p2.snapshots).every((q) => q.add.length === 0) && Object.values(p2.decisions.add).every((x) => x.length === 0));
}
for (const d of dbs) d.close();
done();
