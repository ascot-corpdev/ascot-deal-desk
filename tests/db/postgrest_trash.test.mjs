// The trash functions (0012) through a REAL PostgREST in front of the throwaway database, called exactly as the page
// calls them (supabase-js's rpc(), here postgrest-js, which supabase-js uses), and each answer compared with the
// browser mock's (tests/web/mock-supabase.js) for the same call: HTTP status, the error's code, message and details,
// and the data's shape. Also what the page sees before 0012 is run (a 404 PGRST202 for the function, a missing-table
// error for public.archives), checked against the page's own detection, cut from web/index.html.
//
// Optional, like db/postgrest_paging: needs POSTGREST_BIN (a PostgREST binary; nothing is downloaded) and PostgreSQL.
import { spawn } from "node:child_process";
import { createHmac } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import vm from "node:vm";
import { PostgrestClient } from "@supabase/postgrest-js";
import { startDb, skipWithoutPostgres, checker, ROOT, LOGINS } from "./harness.mjs";

skipWithoutPostgres("db/postgrest_trash");
const BIN = process.env.POSTGREST_BIN;
if (!BIN || !existsSync(BIN)) {
  console.log("db/postgrest_trash: skipped (set POSTGREST_BIN to a PostgREST binary to run the trash functions through the real thing)");
  console.log("0 passed, 0 failed");
  process.exit(0);
}
const { ok, done } = checker();
const SECRET = "throwaway-secret-for-a-local-test-only-0123456789abcdef";
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (claims) => { const h = b64({ alg: "HS256", typ: "JWT" }), p = b64({ ...claims, exp: Math.floor(Date.now() / 1000) + 3600 }); return `${h}.${p}.${createHmac("sha256", SECRET).update(`${h}.${p}`).digest("base64url")}`; };
const must = (r) => { if (!r.ok) throw new Error(JSON.stringify(r.error)); };
const plain = (x) => JSON.parse(JSON.stringify(x ?? null));

// The page's own test for "the trash isn't set up yet", cut from web/index.html so it can't drift.
const page = readFileSync(join(ROOT, "web", "index.html"), "utf8");
const m = /const trashMissingErr = [^\n]+/.exec(page);
ok("found the page's trashMissingErr()", !!m);
const trashMissingErr = m ? new Function(m[0] + "\nreturn trashMissingErr;")() : () => false;

const HAS_0018 = !String(process.env.DB_SKIP_MIGRATIONS || "").split(",").map((x) => parseInt(x, 10)).includes(18);
function loadMock(noTrash = false) {
  const ctx = { setTimeout, clearTimeout, console, __noTrash: noTrash, __no0018: !HAS_0018 };
  ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(readFileSync(join(ROOT, "tests", "web", "mock-supabase.js"), "utf8"), ctx, { filename: "mock-supabase.js" });
  return { client: ctx.supabase.createClient("https://mock.example.test", "sb_publishable_test"), M: ctx.__mock };
}

async function withPostgrest(skip0012, fn) {
  const db = startDb(); let proc = null, conf = null;
  try {
    for (const f of db.migrationFiles()) { if (skip0012 && /0012_|0014_|0017_|0018_/.test(f)) continue; /* 0014, 0017 and 0018 need 0012 */ const r = db.applyFile(f); if (!r.ok) throw new Error(f + " " + JSON.stringify(r.error)); }
    db.seedLogins();
    const port = 31000 + Math.floor(Math.random() * 20000);
    conf = mkdtempSync(join(tmpdir(), "deal-desk-pgrst-"));
    writeFileSync(join(conf, "postgrest.conf"), [`db-uri = "postgres://authenticator@/postgres?host=${db.sock}&port=${db.port}"`, `db-schemas = "public"`, `db-anon-role = "anon"`,
      `jwt-secret = "${SECRET}"`, `server-host = "127.0.0.1"`, `server-port = ${port}`, `db-max-rows = 1000`].join("\n") + "\n");
    proc = spawn(BIN, [join(conf, "postgrest.conf")], { stdio: "ignore", env: { PATH: process.env.PATH || "" } });
    const base = `http://127.0.0.1:${port}`; let up = false;
    for (let i = 0; i < 80 && !up; i++) { try { up = (await fetch(base + "/")).status < 500; } catch { /* not yet */ } if (!up) await new Promise((r) => setTimeout(r, 250)); }
    ok(`PostgREST started${skip0012 ? " (database without 0012)" : ""}`, up);
    const client = (who) => new PostgrestClient(base, { headers: who === "anon" ? {} : { Authorization: "Bearer " + jwt({ role: "authenticated", sub: LOGINS[who].id }) } });
    await fn({ db, client });
  } finally {
    if (proc) proc.kill();
    if (conf) rmSync(conf, { recursive: true, force: true });
    db.close();
  }
}
const ans = (r) => ({ status: r.status, data: plain(r.data), error: r.error ? { code: r.error.code, details: r.error.details ?? null, hint: r.error.hint ?? null, message: r.error.message } : null });
const sameError = (a, b, { details = true } = {}) => !!a.error && !!b.error && a.status === b.status && a.error.code === b.error.code && a.error.message === b.error.message && (!details || a.error.details === b.error.details);

// ---------- with 0012 ----------
await withPostgrest(false, async ({ db, client }) => {
  const mock = loadMock();
  const seed = [["bankers", "b1", { name: "A. Chen", firm: "Northwind Holdings" }], ["deals", "harbor", { codename: "Project Harbor", target: "Calloway Insurance Co", bankerIds: ["b1"] }],
    ["notes", "n1", { kind: "Update", text: "First call", dealId: "harbor" }], ["notes", "q1", { kind: "Question", text: "Price?", dealId: "harbor" }],
    ["notes", "a1", { kind: "Answer", text: "Soon", replyTo: "q1", dealId: "harbor" }], ["notes", "al1", { kind: "Alert", dealId: "harbor" }], ["notes", "bn1", { kind: "Call", text: "Coffee", bankerId: "b1" }]];
  for (const [t, id, doc] of seed) { mock.M.seed(t, id, doc); db.asSync("service", (q) => must(q(`insert into public.${t} (id, doc) values ('${id}', '${JSON.stringify(doc).replace(/'/g, "''")}')`))); }
  const cd = client("corpdev");
  const ver = async (c, t, id) => (await c.from(t).select("id,doc,updated_at,updated_by").eq("id", id).maybeSingle()).data?.updated_at;
  const both = async (fn, role = "corpdev") => { mock.M.store.profiles.u1.role = role === "ceo" ? "ceo" : "corpdev";
    try { return { real: ans(await fn(client(role), "real")), mock: ans(await fn(mock.client, "mock")) }; } finally { mock.M.store.profiles.u1.role = "corpdev"; } };

  let r = await both((c) => c.rpc("archive_deal", { deal_id: "harbor", expected_updated_at: "2001-01-01T00:00:00+00:00" }));
  ok("a stale version: HTTP 400, code DD001, the same message in both; details carry the row's version and who saved it (JSON)", sameError(r.real, r.mock, { details: false }) && r.real.status === 400 && r.real.error.code === "DD001"
    && JSON.parse(r.real.error.details).updated_at && JSON.parse(r.mock.error.details).updated_at && r.real.error.hint === null && r.mock.error.hint === null, r);
  r = await both((c) => c.rpc("archive_deal", { deal_id: "harbor", expected_updated_at: "2001-01-01T00:00:00+00:00" }), "ceo");
  ok("the CEO: HTTP 403, 42501, the same message in both", sameError(r.real, r.mock) && r.real.status === 403 && r.real.error.code === "42501", r);
  r = await both((c) => c.rpc("restore_archive", { entry_id: "anything" }), "ceo");
  ok("the CEO restoring: HTTP 403, 42501, the same message", sameError(r.real, r.mock) && r.real.status === 403, r);
  const nop = ans(await client("noprofile").rpc("archive_deal", { deal_id: "harbor", expected_updated_at: "2001-01-01T00:00:00+00:00" }));
  ok("a login with no profile: HTTP 403, 42501", nop.status === 403 && nop.error.code === "42501", nop);
  const an = ans(await client("anon").rpc("archive_deal", { deal_id: "harbor", expected_updated_at: "2001-01-01T00:00:00+00:00" }));
  ok("anonymous: HTTP 401, 42501 permission denied for the function (never reaches it)", an.status === 401 && an.error.code === "42501" && /permission denied for function archive_deal/.test(an.error.message), an);
  const inner = ans(await cd.rpc("trash_archive", { p_kind: "deal", p_id: "harbor", p_expected: null, p_actor: null, p_via: "delete" }));
  ok("the inner functions can't be called through the API, even by Corp Dev", inner.status === 403 && inner.error.code === "42501", inner);

  r = await both(async (c) => c.rpc("archive_deal", { deal_id: "harbor", expected_updated_at: await ver(c, "deals", "harbor") }));
  ok("the version exactly as the page reads it (select id,doc,updated_at,updated_by) is accepted: HTTP 200 and the same answer's shape in both",
    r.real.status === 200 && r.mock.status === 200 && !r.real.error && JSON.stringify(Object.keys(r.real.data).sort()) === JSON.stringify(Object.keys(r.mock.data).sort())
    && r.real.data.name === r.mock.data.name && JSON.stringify(Object.keys(r.real.data.counts).sort()) === JSON.stringify(Object.keys(r.mock.data.counts).sort()) && r.real.data.counts.allNotes === 4 && r.mock.data.counts.allNotes === 4, r);
  const entry = { real: r.real.data?.archive_id, mock: r.mock.data?.archive_id };
  r = await both((c) => c.rpc("archive_deal", { deal_id: "harbor", expected_updated_at: "2001-01-01T00:00:00+00:00" }));
  ok("moving it again: HTTP 400, DD002, the same in both", sameError(r.real, r.mock) && r.real.error.code === "DD002", r);
  r = await both((c) => c.rpc("archive_deal", { deal_id: "nosuch", expected_updated_at: "2001-01-01T00:00:00+00:00" }));
  ok("a deal that isn't there: HTTP 400, DD003, the same in both", sameError(r.real, r.mock) && r.real.error.code === "DD003", r);
  r = await both((c) => c.from("archives").select("id,name").eq("record_id", "harbor"));
  ok("Corp Dev reads the trash entry over REST in both", r.real.data?.length === 1 && r.mock.data?.length === 1 && r.real.data[0].name === "Project Harbor", r);
  r = await both((c) => c.from("archives").select("id"), "ceo");
  ok("the CEO reads an empty trash over REST (no error) in both", JSON.stringify(r.real.data) === "[]" && JSON.stringify(r.mock.data) === "[]" && !r.real.error && !r.mock.error, r);
  r = await both((c) => c.from("archived_notes").select("id"), "ceo");
  ok("the archived rows: refused over REST (403, 42501 permission denied), the same in both", sameError(r.real, r.mock) && r.real.status === 403, r);
  // 0018: Year in review reads the deals in the trash, as the page asks (readPaged: ordered on updated_at, then id)
  const ytr = (c) => c.from("archived_deals").select("id,doc,archive_id,updated_at").order("updated_at", { ascending: true }).order("id", { ascending: true }).limit(1000);
  r = await both(ytr);
  if (HAS_0018) {
    ok("0018: Corp Dev reads the trashed deal over REST in both (id, document and trash entry)", r.real.status === 200 && !r.real.error && !r.mock.error && r.real.data?.length === 1 && r.mock.data?.length === 1
      && r.real.data[0].id === "harbor" && r.mock.data[0].id === "harbor" && r.real.data[0].doc.codename === "Project Harbor" && r.mock.data[0].doc.codename === "Project Harbor"
      && r.real.data[0].archive_id === entry.real && r.mock.data[0].archive_id === entry.mock, r);
    r = await both(ytr, "ceo");
    ok("0018: the CEO reads no trashed deal over REST (200, empty, no error) in both", JSON.stringify(r.real.data) === "[]" && JSON.stringify(r.mock.data) === "[]" && r.real.status === 200 && r.mock.status === 200 && !r.real.error && !r.mock.error, r);
    const np = ans(await ytr(client("noprofile"))), an = ans(await ytr(client("anon")));
    ok("0018: a login with no profile reads none; anonymous is refused (no grant)", JSON.stringify(np.data) === "[]" && !np.error && an.error?.code === "42501", [np, an]);
    r = await both((c) => c.from("archived_deals").update({ doc: {} }).eq("id", "harbor"));
    ok("0018: Corp Dev still can't write a trashed deal over REST (42501), the same in both", sameError(r.real, r.mock) && r.real.error.code === "42501", r);
  } else {
    ok("without 0018: Corp Dev's read of the trashed deals is refused over REST (403, 42501), the same in both", sameError(r.real, r.mock) && r.real.status === 403 && r.real.error.code === "42501", r);
  }
  r = await both((c) => c.from("notes").insert({ id: "n9", doc: { kind: "Update", text: "late", dealId: "harbor" } }));
  ok("a note on a deal in the trash: HTTP 400, DD005, the same in both", sameError(r.real, r.mock) && r.real.error.code === "DD005", r);
  r = await both((c) => c.from("deals").upsert({ id: "harbor", doc: { codename: "Again" } }));
  ok("writing the trashed id again: HTTP 400, DD006, the same in both", sameError(r.real, r.mock) && r.real.error.code === "DD006", r);

  r = await both((c, side) => c.rpc("restore_archive", { entry_id: entry[side] }));
  ok("restore: HTTP 200, status restored, the same keys and flags in both", r.real.status === 200 && r.real.data?.status === "restored" && r.mock.data?.status === "restored"
    && JSON.stringify(Object.keys(r.real.data).sort()) === JSON.stringify(Object.keys(r.mock.data).sort()) && JSON.stringify(r.real.data.flags) === JSON.stringify(r.mock.data.flags), r);
  r = await both((c, side) => c.rpc("restore_archive", { entry_id: entry[side] }));
  ok("restore again: HTTP 200, already_restored, in both", r.real.status === 200 && r.real.data?.status === "already_restored" && r.mock.data?.status === "already_restored", r);
  r = await both((c) => c.rpc("restore_archive", { entry_id: "nosuch" }));
  ok("restore of an unknown entry: HTTP 400, DD003, the same in both", sameError(r.real, r.mock) && r.real.error.code === "DD003", r);

  // a banker whose deal is in the trash, both ways
  r = await both(async (c) => c.rpc("archive_banker", { banker_id: "b1", expected_updated_at: await ver(c, "bankers", "b1") }));
  ok("archive_banker: the same answer in both (the linked deal remembered)", !r.real.error && !r.mock.error && JSON.stringify(r.real.data.links) === JSON.stringify(r.mock.data.links) && JSON.stringify(r.real.data.links) === '{"deals":["harbor"]}', r);
  const bEntry = { real: r.real.data?.archive_id, mock: r.mock.data?.archive_id };
  r = await both(async (c) => c.rpc("archive_deal", { deal_id: "harbor", expected_updated_at: await ver(c, "deals", "harbor") }));
  const dEntry = { real: r.real.data?.archive_id, mock: r.mock.data?.archive_id };
  r = await both((c, side) => c.rpc("restore_archive", { entry_id: bEntry[side] }));
  ok("restoring the banker while its deal is in the trash: the deal is named, in both", JSON.stringify(r.real.data?.flags?.dealsInTrash?.map((x) => [x.dealId, x.name])) === '[["harbor","Project Harbor"]]'
    && JSON.stringify(r.mock.data?.flags?.dealsInTrash?.map((x) => [x.dealId, x.name])) === '[["harbor","Project Harbor"]]', r);
  r = await both((c, side) => c.rpc("restore_archive", { entry_id: dEntry[side] }));
  ok("then the deal: nothing in the trash to name, no note kept back", JSON.stringify(r.real.data?.flags) === '{"bankersInTrash":[],"notesKeptInTrash":[]}' && JSON.stringify(r.mock.data?.flags) === '{"bankersInTrash":[],"notesKeptInTrash":[]}', r);

  // a note on both the deal and the banker: restoring the banker while the deal is in the trash keeps the note in the
  // trash with the deal (review finding F5), the same in both; and a note can't be moved onto the trashed deal
  r = await both((c) => c.from("notes").insert([{ id: "jn1", doc: { kind: "Call", text: "Joint call", dealId: "harbor", bankerId: "b1" } }, { id: "fn1", doc: { kind: "Update", text: "A note on nothing yet" } }]));
  ok("(a note on both the deal and the banker, in both)", !r.real.error && !r.mock.error, r);
  r = await both(async (c) => c.rpc("archive_banker", { banker_id: "b1", expected_updated_at: await ver(c, "bankers", "b1") }));
  const b2 = { real: r.real.data?.archive_id, mock: r.mock.data?.archive_id };
  r = await both(async (c) => c.rpc("archive_deal", { deal_id: "harbor", expected_updated_at: await ver(c, "deals", "harbor") }));
  const d2 = { real: r.real.data?.archive_id, mock: r.mock.data?.archive_id };
  r = await both((c) => c.from("notes").update({ doc: { kind: "Update", text: "A note on nothing yet", dealId: "harbor" } }).eq("id", "fn1"));
  ok("moving a note onto a deal in the trash: HTTP 400, DD005, the same message in both", sameError(r.real, r.mock) && r.real.error.code === "DD005" && /so nothing was saved\./.test(r.real.error.message), r);
  r = await both((c, side) => c.rpc("restore_archive", { entry_id: b2[side] }));
  const anon2 = (f, side) => JSON.stringify(f).split(d2[side]).join("<deal entry>");
  ok("restoring the banker while the deal is in the trash: the joint note stays with the deal, and both say so in the same words", !r.real.error && anon2(r.real.data.flags, "real") === anon2(r.mock.data.flags, "mock")
    && JSON.stringify(r.real.data.flags.notesKeptInTrash) === JSON.stringify([{ kind: "deal", count: 1, recordId: "harbor", archiveId: d2.real }]), r);
  r = await both((c) => c.from("notes").select("id").eq("id", "jn1"));
  ok("...and it isn't in the tracker in either", JSON.stringify(r.real.data) === "[]" && JSON.stringify(r.mock.data) === "[]", r);
  r = await both((c, side) => c.rpc("restore_archive", { entry_id: d2[side] }));
  r = await both((c) => c.from("notes").select("id").eq("id", "jn1"));
  ok("...until the deal is restored, in both", r.real.data?.length === 1 && r.mock.data?.length === 1, r);
});

// ---------- before 0012 is run ----------
await withPostgrest(true, async ({ client }) => {
  const mock = loadMock(true);
  for (const [fn, args] of [["archive_deal", { deal_id: "harbor", expected_updated_at: "2001-01-01T00:00:00+00:00" }], ["archive_banker", { banker_id: "b1", expected_updated_at: "2001-01-01T00:00:00+00:00" }], ["restore_archive", { entry_id: "x" }]]) {
    const real = ans(await client("corpdev").rpc(fn, args)), mk = ans(await mock.client.rpc(fn, args));
    ok(`without 0012, ${fn}: HTTP 404 PGRST202 with the same message and details in both (the hint varies with what else exists, so the page never reads it)`, sameError(real, mk) && real.status === 404 && real.error.code === "PGRST202", { real, mk });
    ok(`without 0012, the page reads ${fn}'s answer as "not set up yet"`, trashMissingErr(real.error) && trashMissingErr(mk.error));
  }
  const real = ans(await client("corpdev").from("archives").select("id")), mk = ans(await mock.client.from("archives").select("id"));
  ok("without 0012, reading the trash entries fails (this PostgREST: 42P01; Supabase's newer one: PGRST205, as the mock says), and the page reads both as \"not set up yet\"", !!real.error && !!mk.error && trashMissingErr(real.error) && trashMissingErr(mk.error) && mk.error.code === "PGRST205", { real, mk });
  ok("an ordinary failure is not mistaken for \"not set up\"", !trashMissingErr({ code: "DD001", message: "Someone saved this deal after you opened it, so nothing was moved." }) && !trashMissingErr({ code: "42501", message: "permission denied" }) && !trashMissingErr({ message: "Failed to fetch" }));
});
done();
