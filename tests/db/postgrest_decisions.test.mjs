// The decision queue's functions (0014) through a REAL PostgREST in front of the throwaway database, called exactly as
// the page calls them (supabase-js's rpc(), here postgrest-js), and each answer compared with the browser mock's
// (tests/web/mock-supabase.js) for the same call: HTTP status, the error's code and message, and the data's shape. Also
// the reads (the queue and the timeline, for Corp Dev, the CEO and a login with no profile), the trash both ways, and
// what the page sees before 0014 is run, checked against the page's own detection, cut from web/index.html.
//
// Optional, like db/postgrest_trash: needs POSTGREST_BIN (a PostgREST binary; nothing is downloaded) and PostgreSQL.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { PostgrestClient } from "@supabase/postgrest-js";
import { startDb, skipWithoutPostgres, checker, ROOT } from "./harness.mjs";
import { startPostgrest, skipWithoutPostgrest } from "./postgrest-real.mjs";

skipWithoutPostgres("db/postgrest_decisions");
skipWithoutPostgrest("db/postgrest_decisions");
const { ok, done } = checker();
const plain = (x) => JSON.parse(JSON.stringify(x ?? null));
const LOGIN = { corpdev: "00000000-0000-4000-8000-00000000d001", corpdev2: "00000000-0000-4000-8000-00000000d002", ceo: "00000000-0000-4000-8000-00000000c001", noprofile: "00000000-0000-4000-8000-00000000e001" };

const page = readFileSync(join(ROOT, "web", "index.html"), "utf8");
const m = /const dcMissingErr = [^\n]+/.exec(page);
ok("found the page's dcMissingErr()", !!m);
const dcMissingErr = m ? new Function(m[0] + "\nreturn dcMissingErr;")() : () => false;

function loadMock(noDecisions = false) {
  const ctx = { setTimeout, clearTimeout, console, __noDecisions: noDecisions };
  ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(readFileSync(join(ROOT, "tests", "web", "mock-supabase.js"), "utf8"), ctx, { filename: "mock-supabase.js" });
  return { client: ctx.supabase.createClient("https://mock.example.test", "sb_publishable_test"), M: ctx.__mock, ctx };
}
const ans = (r) => ({ status: r.status, data: plain(r.data), error: r.error ? { code: r.error.code, message: r.error.message, details: r.error.details ?? null } : null });
const sameError = (a, b) => !!a.error && !!b.error && a.status === b.status && a.error.code === b.error.code && a.error.message === b.error.message;
// Events written in one transaction share a time and then come in id order, which is random: compare them sorted.
const shape = (d) => d && { decisions: (d.decisions || []).map((x) => [Object.keys(x).sort().join(), x.status, Object.keys(x.doc).sort().join()]).sort(), events: (d.events || []).map((x) => [Object.keys(x).sort().join(), x.kind, Object.keys(x.doc).sort().join()]).sort() };
const canon = (x) => (Array.isArray(x) ? x.map(canon) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, canon(x[k])])) : x);
const same = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));

async function withRest(skip0014, fn) {
  const db = startDb(); let pg = null;
  try {
    for (const f of db.migrationFiles()) { if (skip0014 && /0014_/.test(f)) continue; const r = db.applyFile(f); if (!r.ok) throw new Error(f + " " + JSON.stringify(r.error)); }
    db.seedLogins();
    pg = await startPostgrest(db);
    await pg.reload();
    const client = (who) => new PostgrestClient(pg.url, { headers: who === "anon" ? {} : { Authorization: "Bearer " + pg.token({ role: "authenticated", sub: LOGIN[who], aud: "authenticated" }) } });
    await fn({ db, client });
  } finally { if (pg) pg.stop(); db.close(); }
}

await withRest(false, async ({ db, client }) => {
  const mock = loadMock();
  for (const [id, doc] of [["harbor", { codename: "Project Harbor", stage: "LOI" }], ["lumen", { codename: "Project Lumen", stage: "Diligence" }]]) {
    mock.M.seed("deals", id, doc); db.q("service")(`insert into public.deals (id, doc) values ('${id}', '${JSON.stringify(doc)}')`); }
  // The mock's one login is "Corp Dev 2" (u1); the database is asked as corpdev2, who has that name. As the CEO, the
  // mock's login becomes the CEO.
  const both = async (fn, role = "corpdev2") => {
    const P = mock.M.store.profiles.u1; P.role = role === "ceo" ? "ceo" : role === "noprofile" ? null : "corpdev"; P.display_name = role === "ceo" ? "CEO" : "Corp Dev 2";
    try { return { real: ans(await fn(client(role), "real")), mock: ans(await fn(mock.client, "mock")) }; } finally { P.role = "corpdev"; P.display_name = "Corp Dev 2"; } };
  const ASK = { ask: "Approve a non-binding LOI", recommendation: "Approve", owner: "A. Chen", deadline: "2026-12-01", material: { text: "IC memo", links: [{ label: "IC memo", url: "https://files.example.test/memo" }] } };
  const cur = { real: null, mock: null };
  const keep = (r) => { for (const s of ["real", "mock"]) if (r[s].data && r[s].data.decisions) cur[s] = r[s].data.decisions[r[s].data.decisions.length - 1]; };
  const args = (side, extra) => ({ p_id: cur[side].id, p_expected: cur[side].updated_at, ...extra });

  let r = await both((c) => c.rpc("decision_request", { p_deal: "harbor", p_fields: ASK }));
  ok("request: HTTP 200 and the same answer's shape (columns, status, fields) in both", r.real.status === 200 && r.mock.status === 200 && JSON.stringify(shape(r.real.data)) === JSON.stringify(shape(r.mock.data))
    && r.real.data.decisions[0].doc.createdByName === "Corp Dev 2" && r.mock.data.decisions[0].doc.createdByName === "Corp Dev 2", r);
  keep(r);
  const v0 = { ...cur };
  for (const [name, call, code] of [
    ["the CEO making a request", (c) => c.rpc("decision_request", { p_deal: "harbor", p_fields: ASK }), "ceo"],
    ["the CEO recording an outcome", (c, s) => c.rpc("decision_record", args(s, { p_outcome: { outcome: "approve", decisionMaker: "CEO", rationale: "Agreed" } })), "ceo"],
    ["the CEO responding while switched off", (c, s) => c.rpc("decision_respond", args(s, { p_outcome: "approve", p_comment: "" })), "ceo"],
    ["Corp Dev using the CEO's response", (c, s) => c.rpc("decision_respond", args(s, { p_outcome: "approve", p_comment: "" })), "corpdev2"]]) {
    r = await both(call, code);
    ok(`${name}: HTTP 403, 42501, the same message in both`, sameError(r.real, r.mock) && r.real.status === 403 && r.real.error.code === "42501", r);
  }
  const nop = ans(await client("noprofile").rpc("decision_request", { p_deal: "harbor", p_fields: ASK }));
  ok("a login with no profile: HTTP 403, 42501", nop.status === 403 && nop.error.code === "42501", nop);
  const an = ans(await client("anon").rpc("decision_request", { p_deal: "harbor", p_fields: ASK }));
  ok("anonymous: refused before the function runs (42501 permission denied for function)", an.error?.code === "42501" && /permission denied for function decision_request/.test(an.error.message), an);
  for (const [name, f] of [["empty ask", { ...ASK, ask: " " }], ["impossible deadline", { ...ASK, deadline: "2026-02-30" }], ["unsafe link", { ...ASK, material: { text: "", links: [{ label: "x", url: "javascript:alert(1)" }] } }], ["unknown field", { ...ASK, byName: "Someone" }], ["too long", { ...ASK, owner: "x".repeat(121) }]]) {
    r = await both((c) => c.rpc("decision_request", { p_deal: "harbor", p_fields: f }));
    ok(`a bad request (${name}): HTTP 400, 22023, the same message in both`, sameError(r.real, r.mock) && r.real.status === 400 && r.real.error.code === "22023", r);
  }
  r = await both((c) => c.rpc("decision_request", { p_deal: "nosuch", p_fields: ASK }));
  ok("a deal that isn't there: HTTP 400, DD012, the same in both", sameError(r.real, r.mock) && r.real.error.code === "DD012", r);

  r = await both((c, s) => c.rpc("decision_edit", args(s, { p_fields: { owner: "M. Okafor" } })));
  ok("edit: the same shape in both, the edited event listing from and to", JSON.stringify(shape(r.real.data)) === JSON.stringify(shape(r.mock.data)) && same(r.real.data.events[1].doc.changes, r.mock.data.events[1].doc.changes), r);
  keep(r);
  // someone else (Corp Dev 1) records first: the page's stale version gets DD010, worded the same
  const other = { real: ans(await client("corpdev").rpc("decision_record", args("real", { p_outcome: { outcome: "decline", decisionMaker: "CEO", rationale: "Agreed" } }))), mock: ans(mock.M.decisionAs("u2", "decision_record", args("mock", { p_outcome: { outcome: "decline", decisionMaker: "CEO", rationale: "Agreed" } }))) };
  ok("(Corp Dev 1 records the outcome in both)", !other.real.error && !other.mock.error, other);
  r = await both((c, s) => c.rpc("decision_record", args(s, { p_outcome: { outcome: "approve", decisionMaker: "CEO", rationale: "Agreed" } })));
  ok("a stale version: HTTP 400, DD010, the same message in both, naming who did what; details carry the status and what they did (JSON)", sameError(r.real, r.mock) && r.real.error.code === "DD010"
    && r.real.error.message === "Corp Dev 1 recorded the decision (Decline) after you opened it, so nothing was saved."
    && ["status", "kind", "byName", "outcome"].every((k) => JSON.parse(r.real.error.details)[k] === JSON.parse(r.mock.error.details)[k]), r);
  r = await both((c, s) => c.rpc("decision_edit", { p_id: cur[s].id, p_expected: other[s].data.decisions[0].updated_at, p_fields: { owner: "x" } }));
  ok("editing a decided request: HTTP 400, DD011, the same message in both", sameError(r.real, r.mock) && r.real.error.code === "DD011", r);
  cur.real = other.real.data.decisions[0]; cur.mock = other.mock.data.decisions[0];
  r = await both((c, s) => c.rpc("decision_reopen", args(s, { p_reason: "Price moved" })));
  ok("reopen: the same shape in both (the earlier outcome named)", !r.real.error && JSON.stringify(shape(r.real.data)) === JSON.stringify(shape(r.mock.data)) && r.real.data.events[3].doc.previousOutcome.outcome === "decline" && r.mock.data.events[3].doc.previousOutcome.outcome === "decline", r);
  keep(r);
  r = await both((c, s) => c.rpc("decision_supersede", args(s, { p_fields: { ask: "Approve a binding offer" }, p_reason: "" })));
  ok("supersede: the same shape in both (old superseded, new open, linked)", !r.real.error && JSON.stringify(shape(r.real.data)) === JSON.stringify(shape(r.mock.data)) && r.real.data.decisions.map((x) => x.status).join() === "superseded,open", r);
  const old = { real: r.real.data.decisions[0], mock: r.mock.data.decisions[0] };
  keep(r);
  r = await both((c, s) => c.rpc("decision_withdraw", { p_id: old[s].id, p_expected: old[s].updated_at, p_reason: "x" }));
  ok("withdrawing a superseded request: HTTP 400, DD011, the same in both", sameError(r.real, r.mock) && r.real.error.code === "DD011", r);
  r = await both((c, s) => c.rpc("decision_withdraw", args(s, { p_reason: " " })));
  ok("withdraw with no reason: 22023, the same in both", sameError(r.real, r.mock) && r.real.error.code === "22023", r);

  // the review's rules (D2, D3, M9), the same in both: Discuss keeps it waiting; who, why and when are required
  r = await both((c) => c.rpc("decision_request", { p_deal: "lumen", p_fields: { ask: "Extend exclusivity" } }));
  ok("M9: the requested event carries the deal's codename at the time, in both", r.real.data?.events[0].doc.dealCodename === "Project Lumen" && r.mock.data?.events[0].doc.dealCodename === "Project Lumen", r);
  const lum = { real: r.real.data.decisions[0], mock: r.mock.data.decisions[0] };
  for (const [label, o] of [["a decision maker that is only punctuation", { outcome: "approve", decisionMaker: "--", rationale: "x" }], ["no rationale", { outcome: "decline", decisionMaker: "CEO", rationale: "  " }], ["a day in the future", { outcome: "approve", decisionMaker: "CEO", rationale: "x", decidedOn: "2099-01-01" }], ["no one named for a discussion", { outcome: "discuss", decisionMaker: "", rationale: "x" }]]) {
    r = await both((c, s) => c.rpc("decision_record", { p_id: lum[s].id, p_expected: lum[s].updated_at, p_outcome: o }));
    ok(`D3: recording with ${label}: HTTP 400, 22023, the same message in both`, sameError(r.real, r.mock) && r.real.error.code === "22023", r);
  }
  r = await both((c, s) => c.rpc("decision_record", { p_id: lum[s].id, p_expected: lum[s].updated_at, p_outcome: { outcome: "discuss", decisionMaker: "Dana Whitcombe", rationale: "Talked it through", nextAction: "Bring the model" } }));
  ok("D2: Discuss in both: still open, a discussed event, the day marked, the same shape", !r.real.error && r.real.data.decisions[0].status === "open" && r.mock.data.decisions[0].status === "open" && JSON.stringify(shape(r.real.data)) === JSON.stringify(shape(r.mock.data)) && !!r.real.data.decisions[0].doc.lastDiscussed?.on, r);

  // reads, as the page reads them
  for (const who of ["corpdev2", "ceo"]) {
    r = await both((c) => c.from("decisions").select("id,deal_id,status,doc,created_at,created_by,updated_at,updated_by").order("updated_at", { ascending: true }).order("id", { ascending: true }).limit(1000), who);
    ok(`${who} reads the queue over REST: the same number of rows and statuses in both`, r.real.data?.length === 3 && JSON.stringify(r.real.data.map((x) => x.status).sort()) === JSON.stringify(r.mock.data.map((x) => x.status).sort()), r);
    r = await both((c) => c.from("decision_events").select("*").order("created_at", { ascending: true }).order("id", { ascending: true }), who);
    ok(`${who} reads the timeline over REST: the same kinds in both`, r.real.data?.length > 5 && JSON.stringify(r.real.data.map((x) => x.kind).sort()) === JSON.stringify(r.mock.data.map((x) => x.kind).sort()), r);
  }
  r = await both((c) => c.from("decisions").select("id"), "noprofile");
  ok("a login with no profile reads none (no error), in both", JSON.stringify(r.real.data) === "[]" && JSON.stringify(r.mock.data) === "[]", r);
  r = await both((c) => c.from("decisions").insert({ id: "x", deal_id: "harbor", doc: {} }));
  ok("writing the table directly: HTTP 403, 42501, the same in both", sameError(r.real, r.mock) && r.real.status === 403, r);
  r = await both((c) => c.from("archived_decisions").select("id"));
  ok("the trash's copies: refused (403) in both", sameError(r.real, r.mock) && r.real.status === 403, r);

  // the CEO's response, switched on in this throwaway database (and the mock's switch)
  db.sql(`update deal_desk_private.decision_switches set ceo_may_respond = true;`); mock.ctx.__decisionsCeo = { respond: true };
  r = await both((c, s) => c.rpc("decision_respond", args(s, { p_outcome: "approve", p_comment: "Fine" })), "ceo");
  ok("switched on, advisory: the same answer's shape in both, still open, the response by the CEO", !r.real.error && JSON.stringify(shape(r.real.data)) === JSON.stringify(shape(r.mock.data)) && r.real.data.decisions[0].status === "open" && r.real.data.events.at(-1).doc.byName === "CEO" && r.mock.data.events.at(-1).doc.byName === "CEO", r);
  keep(r);
  db.sql(`update deal_desk_private.decision_switches set ceo_response_binding = true;`); mock.ctx.__decisionsCeo = { respond: true, binding: true };
  r = await both((c, s) => c.rpc("decision_respond", args(s, { p_outcome: "decline", p_comment: "" })), "ceo");
  ok("switched on, binding: decided in both, the same events", !r.real.error && r.real.data.decisions[0].status === "decided" && JSON.stringify(shape(r.real.data)) === JSON.stringify(shape(r.mock.data)), r);

  // the trash, both ways
  const ver = async (c) => (await c.from("deals").select("updated_at").eq("id", "harbor").maybeSingle()).data?.updated_at;
  r = await both(async (c) => c.rpc("archive_deal", { deal_id: "harbor", expected_updated_at: await ver(c) }));
  const entry = { real: r.real.data?.archive_id, mock: r.mock.data?.archive_id };
  r = await both((c) => c.from("decisions").select("id").eq("deal_id", "harbor"), "ceo");
  ok("a deal in the trash: none of Harbor's are read, in both", JSON.stringify(r.real.data) === "[]" && JSON.stringify(r.mock.data) === "[]", r);
  r = await both((c) => c.from("decisions").select("id"), "ceo");
  ok("a deal in the trash: its decisions leave the queue for the CEO, in both (Lumen's stays)", r.real.data?.length === 1 && r.mock.data?.length === 1, r);
  r = await both((c, s) => c.rpc("decision_reopen", { p_id: cur[s].id, p_expected: cur[s].updated_at, p_reason: "x" }));
  ok("acting on one: HTTP 400, DD012, the same in both", sameError(r.real, r.mock) && r.real.error.code === "DD012", r);
  r = await both((c, s) => c.rpc("restore_archive", { entry_id: entry[s] }));
  r = await both((c) => c.from("decisions").select("id,status").order("id"), "ceo");
  ok("restored: the requests are back, in both", r.real.data?.length === 3 && r.mock.data?.length === 3, r);
});

// ---------- before 0014 is run ----------
await withRest(true, async ({ client }) => {
  const mock = loadMock(true);
  for (const [fn, args] of [["decision_request", { p_deal: "harbor", p_fields: {} }], ["decision_record", { p_id: "x", p_expected: "2001-01-01T00:00:00+00:00", p_outcome: {} }]]) {
    const real = ans(await client("corpdev").rpc(fn, args)), mk = ans(await mock.client.rpc(fn, args));
    ok(`without 0014, ${fn}: HTTP 404 PGRST202 in both, read by the page as "not set up yet"`, real.status === 404 && mk.status === 404 && real.error.code === "PGRST202" && mk.error.code === "PGRST202" && dcMissingErr(real.error) && dcMissingErr(mk.error), { real, mk });
  }
  const real = ans(await client("corpdev").from("decisions").select("id")), mk = ans(await mock.client.from("decisions").select("id"));
  ok("without 0014, reading the queue fails (42P01 here, PGRST205 on Supabase and in the mock) and the page reads both as \"not set up yet\"", dcMissingErr(real.error) && dcMissingErr(mk.error), { real, mk });
  ok("an ordinary failure is not mistaken for \"not set up\"", !dcMissingErr({ code: "DD010", message: "x" }) && !dcMissingErr({ code: "42501", message: "permission denied" }) && !dcMissingErr({ message: "Failed to fetch" }));
});
done();
