// Does the browser suites' stand-in for Supabase (tests/web/mock-supabase.js) agree with the database? The same
// operations, written the way the page writes them, run against the mock (loaded in a bare Node context, no
// browser) and against the disposable database through SQL shaped like PostgREST's (tests/db/postgrest.mjs).
//
// "agrees" checks must keep agreeing. "KINDER" checks pin a place where the mock lets something through, or shows
// something, that the database refuses or hides: a browser test that passes there proves nothing about production.
// They describe the mock as it is; if the mock is made stricter, the check fails, and the list (here and in
// tests/README.md) should be updated.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { startDb, skipWithoutPostgres, checker, ROOT, LOGINS } from "./harness.mjs";
import { restClient } from "./postgrest.mjs";

skipWithoutPostgres("db/mock_conformance");
const { ok, done } = checker();

// ---------- the mock, as the browser suites load it ----------
function loadMock() {
  const ctx = { setTimeout, clearTimeout, console };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(readFileSync(join(ROOT, "tests", "web", "mock-supabase.js"), "utf8"), ctx, { filename: "mock-supabase.js" });
  return { client: ctx.supabase.createClient("https://mock.example.test", "sb_publishable_test"), M: ctx.__mock, ctx };
}
const plain = (x) => JSON.parse(JSON.stringify(x ?? null));   // out of the vm's realm, for comparing
const ids = (r) => (r.data || []).map((x) => x.id);
const canon = (x) => JSON.stringify(x, (k, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((key) => [key, v[key]])) : v));

const SEED = {
  deals: [["harbor", { codename: "Harbor", target: "Calloway Insurance Co", stage: "LOI" }], ["lumen", { codename: "Lumen", stage: "Screening" }], ["summit", { codename: "Summit", stage: "NDA signed" }]],
  bankers: [["b1", { name: "A. Chen", firm: "Northwind Holdings" }]],
  notes: [["n1", { kind: "Update", text: "First call", dealId: "harbor" }], ["n2", { kind: "Update", text: "Second call", dealId: "harbor" }], ["n3", { kind: "Alert", dealId: "harbor", to: ["ann.lee@example.test"] }]],
  settings: [["links", { snl: "https://lookup.example.test" }], ["alerts", { recipients: [{ name: "Ann Lee", email: "ann.lee@example.test" }] }]],
};

const db = startDb();
try {
  db.applyMigrations();
  db.seedLogins();
  const mock = loadMock();
  for (const [t, rows] of Object.entries(SEED)) for (const [id, doc] of rows) {
    mock.M.seed(t, id, doc);
    db.q("service").count(`insert into public.${t} (id, doc) values ('${id}', '${JSON.stringify(doc).replace(/'/g, "''")}')`);
  }
  // The mock has one login: a Corp Dev user. The database is asked as the login named.
  const real = (who) => restClient(db, who);
  const settle = async (p) => { try { return plain(await p); } catch (e) { return { thrown: String(e && e.message || e) }; } };
  const both = async (fn, who = "corpdev") => ({ mock: await settle(fn(mock.client)), db: await settle(fn(real(who))) });
  const show = (r) => ({ mock: r.mock, db: r.db });

  // ---------- a select with order and limit ----------
  let r = await both((c) => c.from("notes").select("id,doc,updated_at,updated_by").order("updated_at", { ascending: false }).limit(2));
  ok("agrees: select notes, newest first, limit 2 (the page's notes load)", JSON.stringify(ids(r.mock)) === JSON.stringify(ids(r.db)) && JSON.stringify(ids(r.db)) === '["n3","n2"]', show(r));
  r = await both((c) => c.from("deals").select("id").order("id").limit(2));
  ok("agrees: select deals ordered by id, limit 2", JSON.stringify(ids(r.mock)) === JSON.stringify(ids(r.db)) && ids(r.db).join() === "harbor,lumen", show(r));
  r = await both((c) => c.from("deals").select("id").in("id", ["harbor", "nosuch"]));
  ok("agrees: select with in()", JSON.stringify(ids(r.mock)) === JSON.stringify(ids(r.db)), show(r));
  r = await both((c) => c.from("deals").select("id,doc").eq("id", "nosuch").maybeSingle());
  ok("agrees: maybeSingle on no row gives null, no error", r.mock.data === null && r.db.data === null && !r.mock.error && !r.db.error, show(r));
  r = await both((c) => c.from("deals").select("id,doc,updated_at,updated_by").eq("id", "harbor").maybeSingle());
  ok("agrees: a selected row has id, doc, updated_at and updated_by", JSON.stringify(Object.keys(r.mock.data).sort()) === JSON.stringify(Object.keys(r.db.data).sort()), show(r));

  // ---------- compare-and-set update, as casWrite() does ----------
  async function cas(c, id, patch, stale = false) {
    const { data: row } = await c.from("deals").select("id,doc,updated_at,updated_by").eq("id", id).maybeSingle();
    const ts = stale ? "2001-01-01T00:00:00+00:00" : row.updated_at;
    return c.from("deals").update({ doc: { ...row.doc, ...patch } }).eq("id", id).eq("updated_at", ts).select("id");
  }
  r = await both((c) => cas(c, "harbor", { stage: "Diligence" }));
  ok("agrees: a compare-and-set update that matches returns the row's id", JSON.stringify(r.mock.data) === '[{"id":"harbor"}]' && JSON.stringify(r.db.data) === '[{"id":"harbor"}]' && !r.mock.error && !r.db.error, show(r));
  ok("agrees: and the doc is saved", mock.M.doc("deals", "harbor").stage === "Diligence" && db.rows(`select doc->>'stage' as s from public.deals where id = 'harbor'`)[0].s === "Diligence");
  r = await both((c) => cas(c, "harbor", { stage: "Closed" }, true));
  ok("agrees: a compare-and-set update that does not match returns no rows and no error, and saves nothing", JSON.stringify(r.mock.data) === "[]" && JSON.stringify(r.db.data) === "[]" && !r.mock.error && !r.db.error && mock.M.doc("deals", "harbor").stage === "Diligence" && db.rows(`select doc->>'stage' as s from public.deals where id = 'harbor'`)[0].s === "Diligence", show(r));
  const hm = Object.values(mock.M.store.history).filter((h) => h.record_id === "harbor" && h.op === "update").map((h) => h.changes);
  const hd = db.rows(`select changes from public.history where record_id = 'harbor' and op = 'update'`).map((h) => h.changes);
  ok("agrees: the history row for that update (field, from, to)", canon(hm) === canon(hd), { mock: hm, db: hd });
  const um = mock.M.row("deals", "harbor").updated_by, ud = db.rows(`select updated_by from public.deals where id = 'harbor'`)[0].updated_by;
  ok("agrees: updated_by is the saving login (mock: its one user; database: auth.uid())", um === "u1" && ud === LOGINS.corpdev.id);

  // ---------- delete ----------
  r = await both((c) => c.from("deals").delete().eq("id", "summit").select("id"));
  ok("agrees: Corp Dev deletes a deal; the id comes back", JSON.stringify(r.mock.data) === '[{"id":"summit"}]' && JSON.stringify(r.db.data) === '[{"id":"summit"}]', show(r));
  r = await both((c) => c.from("deals").delete().eq("id", "summit").select("id"));
  ok("agrees: deleting it again returns no rows and no error", JSON.stringify(r.mock.data) === "[]" && JSON.stringify(r.db.data) === "[]" && !r.mock.error && !r.db.error, show(r));

  // ---------- inserts ----------
  r = await both((c) => c.from("deals").insert({ id: "harbor", doc: { codename: "Again" } }));
  ok("agrees: inserting an id that exists fails with 23505", r.mock.error?.code === "23505" && r.db.error?.code === "23505", show(r));
  r = await both((c) => c.from("kensho_store").insert({ id: "league:3", doc: {} }));
  ok("agrees: a login writing kensho_store is refused with 42501 permission denied", r.mock.error?.code === "42501" && r.db.error?.code === "42501" && r.mock.error.message === r.db.error.message, show(r));
  r = await both((c) => c.from("notes").insert({ id: "n9", doc: { kind: "Update", text: "Third call", dealId: "lumen" } }));
  ok("agrees: Corp Dev inserts a note; no data without .select()", r.mock.data === null && r.db.data === null && !r.mock.error && !r.db.error, show(r));

  // ---------- profiles, as the page asks for them (sign-in: its own row; loadProfiles: every row) ----------
  r = await both((c) => c.from("profiles").select("id,display_name,username,role"));
  ok("agrees: a login with a profile reads every profile, no error", !r.mock.error && !r.db.error && r.mock.data.length === Object.keys(mock.M.store.profiles).length && r.db.data.length === 3, show(r));
  const mine = mock.M.store.profiles.u1;
  delete mock.M.store.profiles.u1;   // the mock's one user, now with no profile (as after the signin function removes it)
  r = await both((c) => c.from("profiles").select("username,display_name,role").eq("id", c === mock.client ? "u1" : LOGINS.noprofile.id).maybeSingle(), "noprofile");
  ok("agrees: a login with no profile asking for its own (the page's sign-in) gets null and no error", r.mock.data === null && r.db.data === null && !r.mock.error && !r.db.error, show(r));
  r = await both((c) => c.from("profiles").select("id,display_name,username,role"), "noprofile");
  ok("agrees: a login with no profile reads no profile at all, and no error (0011)", JSON.stringify(r.mock.data) === "[]" && JSON.stringify(r.db.data) === "[]" && !r.mock.error && !r.db.error, show(r));
  mock.M.store.profiles.u1 = mine;

  // ---------- where the mock is kinder than the database ----------
  r = await both((c) => c.from("deals").insert({ id: "cedar", doc: { codename: "Cedar" } }), "ceo");
  ok("KINDER: an insert the policy refuses (the CEO adding a deal): the database answers 42501, the mock saves it", r.db.error?.code === "42501" && /row-level security/.test(r.db.error.message) && !r.mock.error && !!mock.M.doc("deals", "cedar"), show(r));
  r = await both((c) => cas(c, "lumen", { stage: "Dead" }), "ceo");
  ok("KINDER: an update the policy refuses (the CEO editing a deal): the database matches no row (casWrite reports \"denied\"), the mock saves it", JSON.stringify(r.db.data) === "[]" && JSON.stringify(r.mock.data) === '[{"id":"lumen"}]' && mock.M.doc("deals", "lumen").stage === "Dead", show(r));
  r = await both((c) => c.from("deals").delete().eq("id", "lumen").select("id"), "ceo");
  ok("KINDER: a delete the policy refuses (the CEO): the database deletes nothing, the mock deletes the deal", JSON.stringify(r.db.data) === "[]" && JSON.stringify(r.mock.data) === '[{"id":"lumen"}]', show(r));
  r = await both((c) => c.from("settings").upsert({ id: "links", doc: { snl: "https://other.example.test" } }), "ceo");
  ok("KINDER: an upsert the policy refuses (the CEO saving settings): the database answers 42501, the mock saves it", r.db.error?.code === "42501" && !r.mock.error, show(r));
  r = await both((c) => c.from("notes").select("id"), "ceo");
  ok("KINDER: Alert notes are hidden from the CEO by the database, shown by the mock", !ids(r.db).includes("n3") && ids(r.mock).includes("n3"), show(r));
  r = await both((c) => c.from("settings").select("id,doc"), "ceo");
  ok("KINDER: the alerts settings row is hidden from the CEO by the database, shown by the mock", !ids(r.db).includes("alerts") && ids(r.mock).includes("alerts"), show(r));
  r = await both((c) => c.from("deals").select("id"), "noprofile");
  ok("KINDER: a login with no profile reads nothing from the database; the mock has no such login (every client is a Corp Dev user)", JSON.stringify(r.db.data) === "[]" && r.mock.data.length > 0, show(r));
  r = await both((c) => c.from("settings").insert({ id: "big", doc: { t: "a".repeat(70000) } }));
  ok("KINDER: a settings row over 64 KB: the database refuses it (23514), the mock saves it", r.db.error?.code === "23514" && !r.mock.error, show(r));
  r = await both((c) => c.from("deals").insert({ id: "x".repeat(65), doc: {} }));
  ok("KINDER: an id over 64 characters: the database refuses it (23514), the mock saves it", r.db.error?.code === "23514" && !r.mock.error, show(r));
  r = await both((c) => c.from("notes").insert({ id: "q1", doc: { kind: "Question", text: "Price?", dealId: "nosuchdeal", authorId: LOGINS.ceo.id } }), "ceo");
  ok("KINDER: the CEO's question rules (own name, existing deal, 1 to 4,000 characters) exist only in the database; the mock saves any note", r.db.error?.code === "42501" && !r.mock.error, show(r));
  r = await both((c) => c.from("history").insert({ tbl: "deals", record_id: "harbor", op: "update", changes: {} }));
  ok("DIFFERENT: writing history directly: the database refuses (42501); the mock throws a TypeError instead of answering with an error", r.db.error?.code === "42501" && /JSON/.test(r.mock.thrown || ""), show(r));
  r = await both((c) => c.from("profiles").update({ role: "ceo" }).eq("id", c === mock.client ? "u1" : LOGINS.corpdev.id).select("id"));
  ok("KINDER: a login changing its own profile (here its role): the database changes nothing and returns no rows; the mock treats it as a read and returns the row, which looks like success", JSON.stringify(r.db.data) === "[]" && r.mock.data?.length === 1 && mock.M.store.profiles.u1.role === "corpdev", show(r));
  // ---------- the trash (0012): RPC, as the page calls it ----------
  const asCeo = async (fn) => { mock.M.store.profiles.u1.role = "ceo"; try { return await both(fn, "ceo"); } finally { mock.M.store.profiles.u1.role = "corpdev"; } };
  const ver = async (c, t, id) => (await c.from(t).select("updated_at").eq("id", id).maybeSingle()).data?.updated_at;
  const sameErr = (r, code) => r.mock.error?.code === code && r.db.error?.code === code && r.mock.error.message === r.db.error.message;
  for (const [t, id, doc] of [["deals", "cove", { codename: "Project Cove", target: "Tarrow Mutual", bankerIds: ["b1"] }], ["notes", "c1", { kind: "Update", text: "Cove call", dealId: "cove" }], ["notes", "c2", { kind: "Question", text: "Price?", dealId: "cove" }], ["notes", "c3", { kind: "Answer", text: "Soon", replyTo: "c2" }], ["notes", "c4", { kind: "Alert", dealId: "cove" }]]) {
    mock.M.seed(t, id, doc); db.q("service").count(`insert into public.${t} (id, doc) values ('${id}', '${JSON.stringify(doc).replace(/'/g, "''")}')`);
  }
  r = await both((c) => c.rpc("archive_deal", { deal_id: "cove", expected_updated_at: "2001-01-01T00:00:00+00:00" }));
  ok("agrees: archive_deal with a stale version: DD001, same message, nothing moved", sameErr(r, "DD001") && !!mock.M.doc("deals", "cove") && db.rows(`select count(*)::int n from public.deals where id = 'cove'`)[0].n === 1, show(r));
  r = await asCeo((c) => c.rpc("archive_deal", { deal_id: "cove", expected_updated_at: "2001-01-01T00:00:00+00:00" }));
  ok("agrees: the CEO calling archive_deal: 42501, same message", sameErr(r, "42501"), show(r));
  r = await asCeo((c) => c.rpc("restore_archive", { entry_id: "nosuch" }));
  ok("agrees: the CEO calling restore_archive: 42501, same message", sameErr(r, "42501"), show(r));
  r = await both(async (c) => c.rpc("archive_deal", { deal_id: "cove", expected_updated_at: await ver(c, "deals", "cove") }));
  const noHist = (x) => { const o = { ...(x || {}) }; delete o.history; return o; };
  ok("agrees: archive_deal with the version read: the same answer (keys, name, links, counts: 1 deal, 1 note, 1 question thread, 2 Q&A notes, 1 alert, 4 notes in all)", !r.mock.error && !r.db.error
    && canon(Object.keys(r.mock.data).sort()) === canon(Object.keys(r.db.data).sort()) && r.mock.data.name === r.db.data.name && canon(r.mock.data.links) === canon(r.db.data.links)
    && canon(noHist(r.mock.data.counts)) === canon(noHist(r.db.data.counts)) && r.db.data.counts.allNotes === 4 && r.db.data.counts.questions === 1 && /^a[0-9a-f]{32}$/.test(r.mock.data.archive_id) && /^a[0-9a-f]{32}$/.test(r.db.data.archive_id), show(r));
  const entries = { mock: r.mock.data?.archive_id, db: r.db.data?.archive_id };
  r = await both((c) => c.from("deals").select("id").eq("id", "cove"));
  const rn = await both((c) => c.from("notes").select("id").in("id", ["c1", "c2", "c3", "c4"]));
  ok("agrees: the deal and its notes (the reply too) are gone from ordinary reads", ids(r.mock).length === 0 && ids(r.db).length === 0 && ids(rn.mock).length === 0 && ids(rn.db).length === 0, { r: show(r), rn: show(rn) });
  r = await both(async (c) => c.rpc("archive_deal", { deal_id: "cove", expected_updated_at: "2001-01-01T00:00:00+00:00" }));
  ok("agrees: archiving it again: DD002, same message", sameErr(r, "DD002"), show(r));
  r = await both((c) => c.rpc("archive_deal", { deal_id: "nosuch", expected_updated_at: "2001-01-01T00:00:00+00:00" }));
  ok("agrees: a deal that isn't there: DD003, same message", sameErr(r, "DD003"), show(r));
  r = await both((c) => c.from("archives").select("id,kind,record_id,name,subtitle,via,counts,links,restored_at").eq("record_id", "cove"));
  ok("agrees: Corp Dev reads the trash entry (columns and values but the ids and the history count)", r.mock.data?.length === 1 && r.db.data?.length === 1 && canon({ ...r.mock.data[0], id: 0, counts: noHist(r.mock.data[0].counts) }) === canon({ ...r.db.data[0], id: 0, counts: noHist(r.db.data[0].counts) }), show(r));
  r = await asCeo((c) => c.from("archives").select("id"));
  ok("agrees: the CEO reads no trash entries (empty, no error)", JSON.stringify(r.mock.data) === "[]" && JSON.stringify(r.db.data) === "[]" && !r.mock.error && !r.db.error, show(r));
  r = await both((c) => c.from("archived_notes").select("id"));
  ok("agrees: the archived rows can't be read by any login (42501 permission denied, same message)", sameErr(r, "42501"), show(r));
  r = await both((c) => c.from("notes").insert({ id: "c9", doc: { kind: "Update", text: "late", dealId: "cove" } }));
  ok("agrees: a note on a deal in the trash: DD005, same message", sameErr(r, "DD005"), show(r));
  r = await both((c) => c.from("deals").upsert({ id: "cove", doc: { codename: "Again" } }));
  ok("agrees: writing a trashed id again (Recreate it on an old page): DD006, same message", sameErr(r, "DD006"), show(r));
  r = { mock: plain(await mock.client.rpc("restore_archive", { entry_id: entries.mock })), db: plain(await real("corpdev").rpc("restore_archive", { entry_id: entries.db })) };
  ok("agrees: restore_archive: status restored, same keys, same counts and flags (the banker isn't in the trash)", r.mock.data?.status === "restored" && r.db.data?.status === "restored" && canon(Object.keys(r.mock.data).sort()) === canon(Object.keys(r.db.data).sort()) && canon(r.mock.data.flags) === canon(r.db.data.flags) && canon(noHist(r.mock.data.counts)) === canon(noHist(r.db.data.counts)), show(r));
  r = { mock: plain(await mock.client.rpc("restore_archive", { entry_id: entries.mock })), db: plain(await real("corpdev").rpc("restore_archive", { entry_id: entries.db })) };
  ok("agrees: restoring again: already_restored, nothing changes", r.mock.data?.status === "already_restored" && r.db.data?.status === "already_restored", show(r));
  r = await both((c) => c.from("notes").select("id,doc").in("id", ["c1", "c2", "c3", "c4"]).order("id"));
  ok("agrees: every note is back, as it was", canon(r.mock.data) === canon(r.db.data) && r.db.data.length === 4, show(r));
  r = await both((c) => c.rpc("restore_archive", { entry_id: "nosuch" }));
  ok("agrees: an entry that doesn't exist: DD003, same message", sameErr(r, "DD003"), show(r));
  r = await both((c) => c.from("deals").delete().eq("id", "cove").select("id"));
  const viaM = Object.values(mock.M.store.archives).find((a) => a.record_id === "cove" && !a.restored_at), viaD = db.rows(`select via from public.archives where record_id = 'cove' and restored_at is null`)[0];
  ok("agrees: a Corp Dev delete of a deal (an old page) answers like a delete and moves it to the trash", JSON.stringify(r.mock.data) === '[{"id":"cove"}]' && JSON.stringify(r.db.data) === '[{"id":"cove"}]' && viaM?.via === "delete" && viaD?.via === "delete", { r: show(r), viaM, viaD });

  // ---------- weekly snapshots (0013): the four functions and three tables, as the page calls them ----------
  mock.ctx.__snapshots = true;
  const NOW = Date.now(), W = (new Date().getUTCDay() + 5) % 7, eff = new Date(NOW - 30 * 86400000).toISOString();
  mock.M.seedSchedule({ id: "00000000-0000-4000-8000-0000000005c1", weekday: W, at_time: "12:00", tz: "UTC", effective_from: eff, set_at: eff });
  db.q("service").count(`insert into public.snapshot_schedules (id, weekday, at_time, tz, effective_from, set_at) values ('00000000-0000-4000-8000-0000000005c1', ${W}, '12:00', 'UTC', '${eff}', '${eff}')`);
  const RULES = { pipelineStages: ["LOI"], stageOrder: ["LOI"], missingEv: "x", stallDays: 30, stallRule: "x", exits: "x", lateAfterMinutes: 15 };
  const DEALS = [{ id: "harbor", name: "Harbor", stage: "LOI", track: "Acquire", ev: 1, stageSince: null, createdAt: null, lastActivityAt: null, decisions: null }, { id: "lumen", name: "Lumen", stage: "LOI", track: "Add", ev: null, stageSince: null, createdAt: null, lastActivityAt: null, decisions: null }];
  const TOT = { deals: 2, pipelineDeals: 2, pipelineEv: 1, pipelineEvKnown: 1, pipelineEvMissing: 1, stalled: 0, decisionsOutstanding: null };
  r = await both((c) => c.rpc("snapshot_due", { p_week: null }));
  const D = r.db.data;
  ok("agrees: snapshot_due: the same week, id, cutoff instant, zone and lateness by the database's clock", r.mock.data?.status === "due" && D?.status === "due" && r.mock.data.id === D.id && Date.parse(r.mock.data.cutoff) === Date.parse(D.cutoff) && r.mock.data.tz === D.tz && r.mock.data.late === D.late && r.mock.data.replaces === D.replaces, show(r));
  const sdoc = (over = {}) => ({ v: 1, kind: "weekly", label: "", reportDate: D.week, tz: "UTC", cutoff: new Date(Date.parse(D.cutoff)).toISOString(), capturedAt: new Date().toISOString(), capturedByName: "A. Chen", currency: "USD", unit: "$M", rules: RULES, deals: DEALS, totals: TOT, ...over });
  const man = (over = {}) => sdoc({ kind: "manual", label: "Board", reportDate: new Date().toISOString().slice(0, 10), cutoff: new Date().toISOString(), ...over });
  r = await both((c) => c.rpc("snapshot_save", { snapshot_id: D.id, snapshot_doc: sdoc() }));
  ok("agrees: snapshot_save saves the week due (status saved, same keys, the same summary keys and lateness)", r.mock.data?.status === "saved" && r.db.data?.status === "saved" && canon(Object.keys(r.mock.data).sort()) === canon(Object.keys(r.db.data).sort()) && canon(Object.keys(r.mock.data.summary).sort()) === canon(Object.keys(r.db.data.summary).sort()) && r.mock.data.summary.late === r.db.data.summary.late, show(r));
  r = await both((c) => c.rpc("snapshot_save", { snapshot_id: D.id, snapshot_doc: sdoc({ capturedByName: "Someone else" }) }));
  ok("agrees: the same id again: exists, the stored doc returned unchanged", r.mock.data?.status === "exists" && r.db.data?.status === "exists" && r.mock.data.doc.capturedByName === "A. Chen" && canon({ ...r.mock.data.doc, capturedAt: 0 }) === canon({ ...r.db.data.doc, capturedAt: 0 }), show(r));
  r = await both((c) => c.from("snapshots").select("id,summary"));
  ok("agrees: Corp Dev lists the snapshot with its summary", ids(r.mock).join() === D.id && ids(r.db).join() === D.id && r.mock.data[0].summary.week === r.db.data[0].summary.week, show(r));
  r = await asCeo((c) => c.from("snapshots").select("id"));
  ok("agrees: the CEO reads none (empty, no error)", JSON.stringify(r.mock.data) === "[]" && JSON.stringify(r.db.data) === "[]" && !r.mock.error && !r.db.error, show(r));
  for (const fn of ["snapshot_save", "snapshot_due", "snapshot_withdraw", "snapshot_schedule_set"]) {
    const args = { snapshot_save: { snapshot_id: "bl-ceotrying0001", snapshot_doc: man() }, snapshot_due: { p_week: null }, snapshot_withdraw: { snapshot_id: D.id, reason: "x" }, snapshot_schedule_set: { p_weekday: 5, p_time: "17:00", p_tz: "UTC" } }[fn];
    r = await asCeo((c) => c.rpc(fn, args));
    ok(`agrees: the CEO can't call ${fn}: 42501, same message`, sameErr(r, "42501"), show(r));
  }
  r = await both((c) => c.rpc("snapshot_withdraw", { snapshot_id: D.id, reason: " " }));
  ok("agrees: a withdrawal needs a reason: DD010, same message", sameErr(r, "DD010"), show(r));
  r = await both((c) => c.rpc("snapshot_withdraw", { snapshot_id: "wk-2001-01-05", reason: "x" }));
  ok("agrees: withdrawing an unknown snapshot: DD003, same message", sameErr(r, "DD003"), show(r));
  r = await both((c) => c.rpc("snapshot_withdraw", { snapshot_id: D.id, reason: "Wrong numbers" }));
  ok("agrees: withdrawn, same keys", r.mock.data?.status === "withdrawn" && r.db.data?.status === "withdrawn" && canon(Object.keys(r.mock.data).sort()) === canon(Object.keys(r.db.data).sort()), show(r));
  r = await both((c) => c.rpc("snapshot_withdraw", { snapshot_id: D.id, reason: "Again" }));
  ok("agrees: withdrawn again: already, the first reason kept", r.mock.data?.status === "already" && r.db.data?.status === "already" && r.mock.data.reason === "Wrong numbers" && r.db.data.reason === "Wrong numbers", show(r));
  r = await both((c) => c.rpc("snapshot_due", { p_week: D.week }));
  ok("agrees: the replacement due for that week: -r2, replacing the withdrawn one", r.mock.data?.id === D.id + "-r2" && r.db.data?.id === D.id + "-r2" && r.mock.data.replaces === D.id && r.db.data.replaces === D.id, show(r));
  for (const [what, id, d, code] of [["a key the page doesn't write", "bl-extrakey00001", man({ secret: 1 }), "DD010"], ["a deal with an odd key", "bl-extrakey00002", man({ deals: [{ ...DEALS[0], notes: "x" }] }), "DD010"],
    ["rules missing a key", "bl-rules0000001", man({ rules: { ...RULES, exits: undefined } }), "DD010"], ["a deal twice", "bl-twice0000001", man({ deals: [DEALS[0], DEALS[0]] }), "DD010"],
    ["a baseline with no label", "bl-nolabel000001", man({ label: " " }), "DD010"], ["a weekly id that isn't the week due", "wk-2000-01-07", sdoc(), "DD012"], ["an id the page doesn't make", "x", sdoc(), "DD010"],
    ["a capture time 10 minutes off", "bl-badclock00001", man({ capturedAt: new Date(NOW - 10 * 60000).toISOString() }), "DD010"], ["a zone the database doesn't know", "bl-badzone000001", man({ tz: "Mars/Base" }), "DD010"], ["a POSIX zone nobody lives in", "bl-badzone000002", man({ tz: "FOO-167" }), "DD010"],
    ["too big", "bl-toobig0000001", man({ deals: [{ ...DEALS[0], name: "x".repeat(120) }].concat(Array.from({ length: 4000 }, (_, i) => ({ ...DEALS[0], id: "d" + i, name: "n".repeat(120) }))) }), "DD011"]]) {
    r = await both((c) => c.rpc("snapshot_save", { snapshot_id: id, snapshot_doc: d }));
    ok(`agrees: snapshot_save refuses ${what}: ${code}, same message`, sameErr(r, code), show(r));
  }
  r = await both((c) => c.rpc("snapshot_schedule_set", { p_weekday: 5, p_time: "17:00", p_tz: "Mars/Base" }));
  ok("agrees: a schedule in a zone the database doesn't know: DD014, same message", sameErr(r, "DD014"), show(r));
  r = await both((c) => c.rpc("snapshot_schedule_set", { p_weekday: 1, p_time: "09:00", p_tz: "Europe/London" }));
  ok("agrees: a schedule change: set, from the same next cutoff", r.mock.data?.status === "set" && r.db.data?.status === "set" && Date.parse(r.mock.data.effective_from) === Date.parse(r.db.data.effective_from), show(r));
  r = await both((c) => c.from("snapshots").insert({ id: "bl-directinsert1", doc: {}, summary: {} }));
  ok("agrees: a direct insert is refused (42501, no grant), same message", sameErr(r, "42501"), show(r));
  r = await both((c) => c.from("snapshot_withdrawals").update({ reason: "x" }).eq("snapshot_id", D.id));
  ok("agrees: changing a withdrawal is refused (42501), same message", sameErr(r, "42501"), show(r));

  r = await both((c) => c.from("bankers").update({ doc: {} }).eq("id", "b1"));
  ok("agrees: an update or delete without .select() returns no data in both (the mock used to return the matched ids)", r.db.data === null && r.mock.data === null && !r.db.error && !r.mock.error, show(r));
} finally {
  db.close();
}
// Not testable against Postgres alone (PostgREST does it): Supabase caps a select at its "max rows" setting (1000 by
// default) with no error. The mock now applies the same cap (tests/web/mocksupabase.test.cjs), the page reads in pages
// (readPaged), and db/postgrest_paging.test.mjs runs that reader through a real PostgREST when POSTGREST_BIN is set.
done();
