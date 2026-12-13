// The page's own requests, replayed against the database. web/index.html runs in Chromium against the browser suites'
// stand-in for Supabase (tests/web/mock-supabase.js), with a recorder around the client that keeps every
// from(table)...chain the page builds (each method and its arguments, as sent). The recorded chains are then run
// against the disposable database (tests/db/postgrest.mjs) as the login the page was signed in as, with and without
// 0011_permission_hardening.sql. This is what proves that the CEO can still ask and follow up, that Corp Dev can still
// answer and mark answered, and that a login with no profile still gets the page's plain message, on the real
// policies, with the payloads the page really builds (not ones written by hand for the test).
//
// Mapping, and only this: the stand-in's one user id "u1" becomes the database login's id, and a compare-and-set
// update's updated_at (the stand-in's own timestamp) becomes the database row's, as the page would have read it.
import { readFileSync } from "node:fs";
import { join, basename } from "node:path";
import { chromium } from "playwright";
import { startDb, skipWithoutPostgres, checker, ROOT, LOGINS } from "./harness.mjs";
import { restClient } from "./postgrest.mjs";

skipWithoutPostgres("db/ceo_payloads");
const { ok, done } = checker();

const MOCK = readFileSync(join(ROOT, "tests", "web", "mock-supabase.js"), "utf8");
const PAGE = readFileSync(join(ROOT, "web", "index.html"), "utf8");
const BASE = "http://localhost:8197/";
// Test-only additions after the stand-in: who the stand-in's user "u1" is (window.__asProfile; null for no profile),
// and the recorder.
const EXTRA = `
(function(){
  const M = window.__mock;
  if (window.__asProfile === null) delete M.store.profiles.u1;
  else if (window.__asProfile) M.store.profiles.u1 = Object.assign({ id: "u1" }, window.__asProfile);
  const calls = window.__calls = [];
  const make = window.supabase.createClient;
  window.supabase.createClient = function () {
    const c = make.apply(this, arguments), from = c.from;
    c.from = function (table) {
      const rec = { table, chain: [] }; calls.push(rec);
      const inner = from.call(c, table);
      const proxy = new Proxy(inner, { get(t, k) {
        const v = t[k];
        if (k === "then" || typeof v !== "function") return typeof v === "function" ? v.bind(t) : v;
        return function () { rec.chain.push([k, JSON.parse(JSON.stringify(Array.from(arguments)))]); const r = v.apply(t, arguments); return r === t ? proxy : r; };
      } });
      return proxy;
    };
    return c;
  };
})();`;

const day = 86400000, now = Date.now();
const DEALS = [["d1", { codename: "Harbor", target: "Calloway Insurance Co", stage: "LOI", ev: 150, updatedAt: now }], ["d2", { codename: "Summit", stage: "Diligence", ev: 80, updatedAt: now }]];
const SEED = [...DEALS.map(([id, doc]) => ["deals", id, doc]), ["notes", "n1", { kind: "Update", text: "First call held", dealId: "d1", createdAt: now - day }]];

const browser = await chromium.launch();
const errs = [];
async function open(asProfile, seed, hash) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errs.push(String(e)));
  await p.route("**/*", (r) => {
    const u = r.request().url();
    if (u.includes("/functions/v1/")) return r.fulfill({ status: 404, contentType: "application/json", body: '{"code":"NOT_FOUND"}' });
    if (/supabase\.js/.test(u)) return r.fulfill({ contentType: "application/javascript", body: MOCK + EXTRA });
    if (/config\.js/.test(u)) return r.fulfill({ contentType: "application/javascript", body: 'window.DEALDESK_CONFIG={supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k"};' });
    if (u.startsWith(BASE)) return r.fulfill({ contentType: "text/html", body: PAGE });
    return r.fulfill({ status: 404, body: "" });
  });
  await p.addInitScript(([s, a]) => { window.__seed = s; window.__asProfile = a; }, [seed, asProfile]);
  await p.goto(BASE + hash);
  await p.waitForTimeout(500);
  return p;
}
const txt = async (p, sel) => ((await p.textContent(sel).catch(() => "")) || "").replace(/\s+/g, " ").trim();
const calls = (p) => p.evaluate(() => window.__calls);
const writes = (cs) => cs.filter((c) => c.chain.some(([m]) => ["insert", "upsert", "update", "delete"].includes(m)));

let ceoCalls = [], corpCalls = [], noProfileCalls = [], questions = [];
try {
  // ---------- the CEO asks and follows up (password route, as published) ----------
  let p = await open({ username: "ceo", display_name: "CEO", role: "ceo" }, SEED, "#ceo");
  await p.goto(BASE + "#deal/d1"); await p.waitForTimeout(300);
  await p.fill("#q_new", "Why is the price fair given the reserve risk?");
  await p.click('button[data-act="q-ask"]'); await p.waitForTimeout(300);
  const qid = await p.evaluate(() => (Object.values(window.__mock.store.notes).find((r) => r.doc.kind === "Question") || {}).id);
  ok("page (stand-in): the CEO's question is saved and shown", !!qid && (await txt(p, "#qBox")).includes("Why is the price fair"), await txt(p, "#qBox"));
  await p.fill("#qr_" + qid, "And the 2021 year?");
  await p.click(`button[data-act="q-reply"][data-id="${qid}"]`); await p.waitForTimeout(300);
  ceoCalls = await calls(p);
  questions = await p.evaluate(() => Object.values(window.__mock.store.notes).filter((r) => r.doc.kind === "Question").map((r) => ({ id: r.id, doc: r.doc })));
  ok("page (stand-in): the CEO's follow-up is saved", questions.length === 2 && questions.some((q) => q.doc.replyTo === qid), questions);
  const qWrites = writes(ceoCalls);
  ok("recorded: the CEO page's only writes are two inserts to notes (no upsert, update or delete)", qWrites.length === 2 && qWrites.every((c) => c.table === "notes" && c.chain.length === 1 && c.chain[0][0] === "insert"), qWrites);
  const keys = qWrites.map((c) => Object.keys(c.chain[0][1][0].doc).sort().join(","));
  ok("recorded: a question is {kind, text, dealId, createdAt, authorId, authorName}; a follow-up adds replyTo", keys[0] === "authorId,authorName,createdAt,dealId,kind,text" && keys[1] === "authorId,authorName,createdAt,dealId,kind,replyTo,text", keys);
  ok("recorded: the row is {id, doc} only (no created_at, updated_at or updated_by)", qWrites.every((c) => Object.keys(c.chain[0][1][0]).sort().join() === "doc,id"));
  await p.context().close();

  // ---------- Corp Dev answers and marks it answered ----------
  const asked = questions.map((q) => ["notes", q.id, { ...q.doc, authorId: LOGINS.ceo.id }]);
  p = await open({ username: "corpdev1", display_name: "Corp Dev 1", role: "corpdev" }, [...SEED, ...asked], "#deals");
  await p.goto(BASE + "#deal/d1"); await p.waitForSelector("#dealForm");
  // Mark answered shows while the thread is open (the CEO's follow-up was last); then a reply.
  await p.click(`button[data-act="q-close"][data-id="${qid}"]`); await p.waitForTimeout(300);
  await p.fill("#qr_" + qid, "2021 is fully reserved per the actuary.");
  await p.click(`button[data-act="q-reply"][data-id="${qid}"]`); await p.waitForTimeout(300);
  ok("page (stand-in): Corp Dev's answer is saved and the question marked answered", (await p.evaluate((id) => window.__mock.store.notes[id].doc.closedAt > 0, qid)) && (await p.evaluate(() => Object.values(window.__mock.store.notes).some((r) => r.doc.kind === "Answer"))));
  corpCalls = await calls(p);
  await p.context().close();

  // ---------- a login with no profile ----------
  p = await open(null, SEED, "#deals");
  noProfileCalls = await calls(p);
  ok("page (stand-in): a login with no profile sees the plain message, not an error or a blank page", (await txt(p, ".login")).includes("This login has no tracker role yet. Ask the tracker owner to set it up."), await txt(p, ".login"));
  ok("recorded: with no profile, the page asks only for its own profile", noProfileCalls.length === 1 && noProfileCalls[0].table === "profiles" && JSON.stringify(noProfileCalls[0].chain) === JSON.stringify([["select", ["username,display_name,role"]], ["eq", ["id", "u1"]], ["maybeSingle", []]]), noProfileCalls);
  await p.context().close();
  ok("no page errors", errs.length === 0, errs);
} finally {
  await browser.close();
}

// ---------- replaying them against the database ----------
const map = (x, uid) => JSON.parse(JSON.stringify(x).replaceAll('"u1"', JSON.stringify(uid)));
async function replay(db, who, rec, { shift = 0 } = {}) {
  const chain = map(rec.chain, LOGINS[who].id);
  if (shift) for (const [m, a] of chain) if (m === "insert") a[0].doc.createdAt += shift;
  // A compare-and-set update names the row's updated_at as the page read it: use the database's.
  const id = chain.find(([m, a]) => m === "eq" && a[0] === "id")?.[1][1];
  for (const step of chain) if (step[0] === "eq" && step[1][0] === "updated_at") step[1][1] = db.rows(`select updated_at from public.${rec.table} where id = '${id}'`)[0]?.updated_at;
  // A later page of the page's paged reader (readPaged) adds or(<time>.gt.<cursor>,...) with the stand-in's own
  // timestamps and ids, which mean nothing here. It is the same read as the first page, narrowed: replayed without the
  // cursor, as the same login. (db/postgrest_paging.test.mjs runs the cursor itself through a real PostgREST.)
  const steps = chain.filter(([m]) => m !== "or");
  let b = restClient(db, who).from(rec.table);
  for (const [m, a] of steps) { if (typeof b[m] !== "function") throw new Error(`replay: the stand-in client has no ${m}() (${rec.table}: ${JSON.stringify(rec.chain)})`); b = b[m](...a); }
  return b;
}
function fresh({ without = [] } = {}) {
  const db = startDb();
  const applied = [];
  for (const f of db.migrationFiles().filter((f) => !without.some((w) => basename(f).startsWith(w)))) applied.push(db.applyFile(f).ok);
  db.seedLogins();
  for (const [id, doc] of DEALS) db.q("service").count(`insert into public.deals (id, doc) values ('${id}', '${JSON.stringify(doc).replace(/'/g, "''")}')`);
  db.q("service").count(`insert into public.notes (id, doc) values ('n1', '{"kind":"Update","text":"First call held","dealId":"d1"}')`);
  return { db, applied: applied.every(Boolean) };
}
const isWrite = (rec) => rec.chain.some(([m]) => ["insert", "upsert", "update", "delete"].includes(m));
const qInserts = () => ceoCalls.filter((c) => c.table === "notes" && isWrite(c));

for (const state of ["with 0011", "without 0011 (as the live site may be today)"]) {
  const { db, applied } = fresh({ without: state === "with 0011" ? [] : ["0011_"] });
  try {
    ok(`${state}: migrations applied`, applied);
    ok(`${state}: 0011 is ${state === "with 0011" ? "" : "not "}in place`, (db.rows(`select qual from pg_policies where tablename = 'profiles'`)[0].qual === "(app_role() IS NOT NULL)") === (state === "with 0011"));
    // Every request the CEO's page made, in order, as the CEO: reads and the two question inserts.
    const results = [];
    for (const rec of ceoCalls) results.push({ table: rec.table, ops: rec.chain.map(([m]) => m).join("."), r: await replay(db, "ceo", rec) });
    const failed = results.filter((x) => x.r.error);
    ok(`${state}: every request the CEO's page made succeeds as the CEO (${results.length} requests)`, failed.length === 0, failed);
    const saved = db.rows(`select id, doc, updated_by from public.notes where doc->>'kind' = 'Question' order by doc->>'createdAt'`);
    ok(`${state}: the CEO's question and follow-up are in the database, in the CEO's name, as the page built them`, saved.length === 2 && saved.every((r) => r.doc.authorId === LOGINS.ceo.id && r.updated_by === LOGINS.ceo.id && r.doc.authorName === "CEO") && saved[1].doc.replyTo === saved[0].id, saved);
    const prof = results.find((x) => x.table === "profiles" && /maybeSingle/.test(x.ops));
    ok(`${state}: the CEO's sign-in reads its own profile (role ceo)`, prof?.r.data?.role === "ceo", prof);
    const all = results.find((x) => x.table === "profiles" && !/maybeSingle/.test(x.ops));
    ok(`${state}: the CEO's page loads every profile (names on notes and the deal team)`, all?.r.data?.length === 3, all);
    // A phone whose clock is out by up to a day still works; the same payload with createdAt 23 hours either side.
    for (const shift of [-23 * 3600000, 23 * 3600000]) {
      const q = map(qInserts()[0], LOGINS.ceo.id); q.chain[0][1][0].id += shift > 0 ? "a" : "b";
      const r = await replay(db, "ceo", q, { shift });
      ok(`${state}: the CEO's question with the phone's clock ${shift > 0 ? "ahead" : "behind"} by 23 hours is saved`, !r.error, r);
    }
    // The same payload with closedAt added: refused once 0011 is in place, saved before (the gap 0011 closes).
    const forged = map(qInserts()[0], LOGINS.ceo.id); forged.chain[0][1][0].id += "x"; forged.chain[0][1][0].doc.closedAt = Date.now();
    const fr = await replay(db, "ceo", forged);
    ok(`${state}: the CEO's question with closedAt added is ${state === "with 0011" ? "refused (42501)" : "saved (the gap)"}`, state === "with 0011" ? fr.error?.code === "42501" : !fr.error, fr);

    // 0012: the same question payload on a deal Corp Dev has just moved to the trash (the CEO's page doesn't know yet):
    // refused before the policy, with the code and wording the page's postQuestion() shows ("Couldn't send it: ...").
    { const qn = () => db.rows(`select string_agg(id || doc::text, '|' order by id) as s from public.notes where doc->>'kind' = 'Question' and doc->>'dealId' = 'd1'`)[0].s, q0 = qn();
      const d = db.q("corpdev").rows(`select public.archive_deal('d1', (select updated_at from public.deals where id = 'd1')) as r`);
      const late = map(qInserts()[0], LOGINS.ceo.id); late.chain[0][1][0].id += "t";
      const tr = await replay(db, "ceo", late);
      ok(`${state}: the CEO's question on a deal just moved to the trash: refused (DD005, "no longer in the tracker", no mention of a trash), nothing written`, !d.error && tr.error?.code === "DD005" && /This deal is no longer in the tracker, so nothing was added\./.test(tr.error.message) && !/trash/i.test(tr.error.message) && db.rows(`select count(*)::int as n from public.notes where id = '${late.chain[0][1][0].id}'`)[0].n === 0, { d: d.error, tr });
      const back = db.q("corpdev").rows(`select public.restore_archive((select id from public.archives where record_id = 'd1' and restored_at is null)) as r`);
      ok(`${state}: restored, the CEO's questions come back with it, exactly as saved`, !back.error && !!q0 && qn() === q0, back.error); }

    // Corp Dev's page: the answer and marking answered, as corpdev1.
    const cw = corpCalls.filter(isWrite);
    ok(`${state}: recorded Corp Dev writes are marking answered (compare-and-set update) and the answer (insert)`, cw.length === 2 && cw[0].chain[0][0] === "update" && cw[1].chain[0][0] === "insert", cw.map((c) => c.chain.map(([m]) => m)));
    const cr = [];
    for (const rec of corpCalls) cr.push({ table: rec.table, ops: rec.chain.map(([m]) => m).join("."), r: await replay(db, "corpdev", rec) });
    ok(`${state}: every request Corp Dev's page made succeeds as Corp Dev (${cr.length} requests)`, cr.every((x) => !x.r.error), cr.filter((x) => x.r.error));
    const upd = cr.find((x) => /update/.test(x.ops));
    ok(`${state}: marking answered matches the row and saves closedAt`, upd?.r.data?.length === 1 && db.rows(`select (doc->>'closedAt')::bigint > 0 as c from public.notes where id = '${upd.r.data[0].id}'`)[0].c, upd);
    ok(`${state}: Corp Dev's answer is saved as an Answer to the question`, db.rows(`select count(*)::int as n from public.notes where doc->>'kind' = 'Answer' and doc->>'replyTo' = '${qInserts()[0].chain[0][1][0].id}'`)[0].n === 1);

    // A login with no profile: the one request its page makes gets nothing, and no error (so the plain message).
    const np = await replay(db, "noprofile", noProfileCalls[0]);
    ok(`${state}: a login with no profile asking for its own profile gets no row and no error (the page then shows its plain message)`, np.data === null && !np.error, np);
    const npAll = await restClient(db, "noprofile").from("profiles").select("id,display_name,username,role");
    ok(`${state}: a login with no profile reading every profile ${state === "with 0011" ? "gets none" : "gets them all (the gap)"}, and no error`, !npAll.error && npAll.data.length === (state === "with 0011" ? 0 : 3), npAll);
  } finally {
    db.close();
  }
}
done();
