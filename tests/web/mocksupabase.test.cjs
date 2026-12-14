// The in-memory Supabase stand-in (tests/web/mock-supabase.js) behaves as PostgREST does where the page's data loading
// depends on it: at most 1,000 rows a request whatever limit() or range() asks, range() windows, order() on several
// columns with ties in no particular order, the filters (eq, neq, gt, gte, lt, lte, in, or with and(), quoted values,
// jsonb paths), keyset paging across ties, writes returning rows only when select() asks, and Supabase's Realtime
// payloads for every insert, update and delete. A test that passes against a mock kinder than the real thing proves
// nothing, so these pin the mock itself. Runs under Node; no browser. Every name here is made up.
const fs = require("fs"), vm = require("vm");
const SRC = fs.readFileSync(__dirname + "/mock-supabase.js", "utf8");
let pass = 0, fail = 0; const ok = (n, c, x) => { if(c) pass++; else { fail++; console.log("FAIL " + n + "  " + JSON.stringify(x)); } };

function boot(seed){
  const win = { __seed: seed || [] }; const ctx = { window: win, setTimeout, clearTimeout, Promise, JSON, Date, Math, Object, Array, String, Number, Map, Set, Error, console };
  vm.runInNewContext(SRC, ctx);
  return { M: win.__mock, sb: win.supabase.createClient("https://a.supabase.co", "k") };
}
const tick = () => new Promise(r => setTimeout(r, 5));

(async () => {
  // 2,500 notes: 1,200 of them share one time (a bulk import), the rest one time each
  const seed = [];
  const { M: M0 } = boot([]);
  const bulk = M0.stamp();   // any fixed-width stamp will do: the seeds below use the mock's own
  for(let i = 0; i < 2500; i++) seed.push(["notes", "n" + String(i).padStart(4, "0"), { dealId: i % 2 ? "d1" : "d2", kind: i === 7 ? "Question" : "Update", text: "Note " + i }]);
  const { M, sb } = boot(seed);
  const ids = Object.keys(M.store.notes);
  ids.slice(500, 1700).forEach(id => { M.store.notes[id].updated_at = bulk; });   // 1,200 rows tie on updated_at

  // ---- the row cap
  let r = await sb.from("notes").select("id,updated_at");
  ok("a read with no limit returns 1,000 rows, not 2,500", r.data.length === 1000, r.data.length);
  r = await sb.from("notes").select("id").limit(5000);
  ok("limit(5000) still returns 1,000", r.data.length === 1000, r.data.length);
  r = await sb.from("notes").select("id").limit(10);
  ok("limit(10) returns 10", r.data.length === 10);
  r = await sb.from("notes").select("id").order("id", { ascending: true }).range(990, 1009);
  ok("range(990,1009) is that window of 20", r.data.length === 20 && r.data[0].id === "n0990" && r.data[19].id === "n1009", r.data.map(x => x.id).slice(0, 3));
  r = await sb.from("notes").select("id").order("id", { ascending: true }).range(0, 2999);
  ok("range(0,2999) is cut at 1,000", r.data.length === 1000 && r.data[999].id === "n0999");
  r = await sb.from("notes").select("id").order("id", { ascending: true }).range(2400, 2599);
  ok("a window past the end returns what is there", r.data.length === 100 && r.data[99].id === "n2499");
  r = await sb.from("notes").select("id,doc");
  ok("select(cols) returns only those columns", Object.keys(r.data[0]).join() === "id,doc");

  // ---- order on several columns, ties shuffled
  const a = (await sb.from("notes").select("id,updated_at").order("updated_at", { ascending: true }).limit(1000)).data.map(x => x.id);
  const b = (await sb.from("notes").select("id,updated_at").order("updated_at", { ascending: true }).limit(1000)).data.map(x => x.id);
  ok("ordering on a column with ties: the tied rows come back in a different order on another request", a.join() !== b.join());
  const c1 = (await sb.from("notes").select("id,updated_at").order("updated_at", { ascending: true }).order("id", { ascending: true }).limit(1000)).data;
  const c2 = (await sb.from("notes").select("id,updated_at").order("updated_at", { ascending: true }).order("id", { ascending: true }).limit(1000)).data;
  ok("with a unique tie-breaker the order is the same every time", c1.map(x => x.id).join() === c2.map(x => x.id).join());
  ok("and it is by updated_at, then id", c1.every((x, i) => !i || c1[i - 1].updated_at < x.updated_at || (c1[i - 1].updated_at === x.updated_at && c1[i - 1].id < x.id)));
  const d1 = (await sb.from("notes").select("id").order("id", { ascending: false }).limit(3)).data.map(x => x.id);
  ok("descending order", d1.join() === "n2499,n2498,n2497", d1);

  // ---- offset paging without a tie-breaker loses and repeats rows; keyset paging on (updated_at, id) does not
  const seen = new Map();
  for(let from = 0; from < 2500; from += 1000){ const pg = (await sb.from("notes").select("id").order("updated_at", { ascending: true }).range(from, from + 999)).data; pg.forEach(x => seen.set(x.id, (seen.get(x.id) || 0) + 1)); }
  ok("offset paging across a tie misses some rows (as PostgREST may)", seen.size < 2500, seen.size);
  const q = v => `"${String(v).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
  const got = []; let last = null, reqs = 0;
  for(;;){
    let qb = sb.from("notes").select("id,updated_at");
    if(last) qb = qb.or(`updated_at.gt.${q(last.updated_at)},and(updated_at.eq.${q(last.updated_at)},id.gt.${q(last.id)})`);
    const pg = (await qb.order("updated_at", { ascending: true }).order("id", { ascending: true }).limit(1000)).data; reqs++;
    got.push(...pg); if(!pg.length) break; last = pg[pg.length - 1];
  }
  ok("keyset paging reads every row exactly once, across 1,200 tied times", got.length === 2500 && new Set(got.map(x => x.id)).size === 2500, got.length);
  ok("in four requests (three pages and an empty one)", reqs === 4, reqs);

  // ---- filters
  r = await sb.from("notes").select("id").eq("id", "n0003"); ok("eq", r.data.length === 1 && r.data[0].id === "n0003");
  r = await sb.from("notes").select("id").neq("id", "n0003").order("id").limit(2); ok("neq", r.data.map(x => x.id).join() === "n0000,n0001");
  r = await sb.from("notes").select("id").gt("id", "n2497"); ok("gt", r.data.map(x => x.id).join() === "n2498,n2499");
  r = await sb.from("notes").select("id").gte("id", "n2498"); ok("gte", r.data.length === 2);
  r = await sb.from("notes").select("id").lt("id", "n0002"); ok("lt", r.data.map(x => x.id).join() === "n0000,n0001");
  r = await sb.from("notes").select("id").lte("id", "n0001"); ok("lte", r.data.length === 2);
  r = await sb.from("notes").select("id").in("id", ["n0001", "n0005", "nope"]); ok("in", r.data.map(x => x.id).sort().join() === "n0001,n0005");
  r = await sb.from("notes").select("id").or('id.eq.n0001,and(id.gt."n2497",id.lt.n2499)'); ok("or with and() and a quoted value", r.data.map(x => x.id).sort().join() === "n0001,n2498", r.data);
  r = await sb.from("notes").select("id").or("id.in.(n0002,n0004)"); ok("or with in()", r.data.length === 2);
  r = await sb.from("notes").select("id").eq("doc->>kind", "Question"); ok("a jsonb path column (doc->>kind)", r.data.length === 1 && r.data[0].id === "n0007");
  r = await sb.from("notes").select("id").eq("doc->>dealId", "d1").limit(5000); ok("jsonb path filter, capped", r.data.length === 1000);
  r = await sb.from("notes").select("id").eq("id", "n0003").maybeSingle(); ok("maybeSingle", r.data && r.data.id === "n0003");

  // ---- writes: rows back only with select(); one statement, one time
  const { M: W, sb: ws } = boot([["deals", "d1", { codename: "Harbor" }]]);
  const events = []; ws.channel("x").on("postgres_changes", { event: "*", schema: "public", table: "deals" }, p => events.push(p)).on("postgres_changes", { event: "*", schema: "public", table: "notes" }, p => events.push(p)).subscribe();
  r = await ws.from("deals").update({ doc: { codename: "Harbor 2" } }).eq("id", "d1");
  ok("update without select() returns no rows", r.data === null && !r.error, r);
  r = await ws.from("deals").update({ doc: { codename: "Harbor 3" } }).eq("id", "d1").select("id,doc,updated_at,updated_by");
  ok("update with select(cols) returns the written row", r.data.length === 1 && r.data[0].doc.codename === "Harbor 3" && r.data[0].updated_at === W.store.deals.d1.updated_at && Object.keys(r.data[0]).join() === "id,doc,updated_at,updated_by");
  r = await ws.from("deals").update({ doc: {} }).eq("id", "d1").eq("updated_at", "2000-01-01").select("id");
  ok("a compare-and-set that misses returns an empty list", Array.isArray(r.data) && r.data.length === 0);
  r = await ws.from("deals").upsert({ id: "d2", doc: { codename: "Lumen" } }).select("id,updated_at");
  ok("upsert with select() returns the row", r.data.length === 1 && r.data[0].id === "d2");
  r = await ws.from("notes").insert([{ id: "a1", doc: {} }, { id: "a2", doc: {} }]);
  ok("insert without select() returns no rows", r.data === null);
  ok("one insert statement stamps every row with the same time", W.store.notes.a1.updated_at === W.store.notes.a2.updated_at);
  r = await ws.from("deals").delete().eq("id", "d2").select("id");
  ok("delete with select returns the deleted ids", r.data.length === 1 && r.data[0].id === "d2");
  await tick();
  const kinds = events.map(e => e.table + ":" + e.eventType);
  ok("Realtime hears every write, the page's own included", kinds.join() === "deals:UPDATE,deals:UPDATE,deals:INSERT,notes:INSERT,notes:INSERT,deals:DELETE", kinds);
  const up = events[1], del = events[5];
  ok("an update's payload carries the new row and the old key", up.schema === "public" && up.new.id === "d1" && up.new.doc.codename === "Harbor 3" && up.old.id === "d1" && up.errors === null && !!up.commit_timestamp);
  ok("a delete's payload has only the primary key in old", del.old.id === "d2" && Object.keys(del.old).join() === "id" && Object.keys(del.new).length === 0);
  W.otherSave("deals", "d1", { stage: "LOI" }); W.otherInsert("deals", "d9", { codename: "Summit" }); W.otherDelete("deals", "d9"); await tick();
  ok("another user's save, insert and delete arrive as payloads too", events.slice(6).map(e => e.eventType + ":" + (e.new.id || e.old.id)).join() === "UPDATE:d1,INSERT:d9,DELETE:d9", events.slice(6));
  W.rtDown = true; W.otherSave("deals", "d1", { stage: "Diligence" }); await tick();
  ok("while the socket is down, events are lost", events.length === 9);
  const status = []; const ch2 = ws.channel("y"); ch2.subscribe(s => status.push(s)); await tick(); W.reconnect(); await tick();
  ok("reconnect: the channel hears CHANNEL_ERROR, then SUBSCRIBED again", status.join() === "SUBSCRIBED,CHANNEL_ERROR,SUBSCRIBED", status);
  ws.removeChannel(ch2); ok("a removed channel is closed", ch2.state === "closed");

  // ---- read hooks for failure and timing tests
  W.onRead = info => info.table === "deals" ? { error: { code: "57014", message: "canceling statement due to statement timeout" } } : null;
  r = await ws.from("deals").select("id"); ok("onRead can fail a read", r.error && r.error.code === "57014" && r.data === null);
  W.onRead = () => ({ delay: 30 }); const t0 = Date.now(); r = await ws.from("deals").select("id"); ok("onRead can hold a read", Date.now() - t0 >= 25 && r.data.length >= 1);
  W.onRead = null; W.reads.length = 0; await ws.from("deals").select("id").in("id", ["d1"]);
  ok("reads are logged with their filters and row counts", W.reads.length === 1 && W.reads[0].table === "deals" && W.reads[0].rows === 1 && W.reads[0].filters[0].startsWith("id.in"), W.reads);

  W.onRead = () => ({ delay: 30 }); const late = ws.from("deals").select("id,doc").eq("id", "d1").then((x) => x); await tick(); W.otherSave("deals", "d1", { codename: "Changed while the answer travels" }, { notify: false });
  r = await late; W.onRead = null;
  ok("a held read answers with the rows as they were when asked", r.data[0].doc.codename !== "Changed while the answer travels", r.data[0].doc);

  // ---- write hook: a failed write changes nothing, logs nothing and sends no Realtime event
  { const before = JSON.stringify(W.store.deals.d1), nLog = W.log.length, nEv = events.length, seen = [];
    W.onWrite = info => { seen.push(info.table + ":" + info.op + ":" + info.id); return info.table === "deals" ? { error: { message: "Failed to fetch" } } : null; };
    r = await ws.from("deals").update({ doc: { codename: "Never stored" } }).eq("id", "d1").select("id");
    const r2 = await ws.from("deals").upsert({ id: "d7", doc: { codename: "Never stored" } });
    const r3 = await ws.from("notes").upsert({ id: "w1", doc: { text: "Stored" } }); await tick();
    W.onWrite = null;
    ok("onWrite can fail an update and an upsert: an error, nothing stored, logged or sent", r.error && r.error.message === "Failed to fetch" && r.data === null && r2.error && JSON.stringify(W.store.deals.d1) === before && !W.store.deals.d7
      && W.log.length === nLog + 1 && W.log[W.log.length - 1].table === "notes" && events.length === nEv + 1, { log: W.log.slice(nLog), ev: events.length - nEv });
    ok("onWrite is told the table, the operation and the row", seen.join() === "deals:update:d1,deals:upsert:d7,notes:upsert:w1" && !!W.store.notes.w1 && !r3.error, seen); }

  // ---- seeds: rows given the same group name share one updated_at (a bulk import)
  const { M: G } = boot([["notes", "a", {}, "imp"], ["notes", "b", {}], ["notes", "c", {}, "imp"]]);
  ok("seed groups share a time; others get their own", G.store.notes.a.updated_at === G.store.notes.c.updated_at && G.store.notes.b.updated_at !== G.store.notes.a.updated_at);

  // ---- the trash (0012): rpc, as tests/db/postgrest_trash.test.mjs checks against the real functions
  { const { M: T, sb: ts } = boot([["bankers", "b1", { name: "A. Chen" }], ["deals", "d1", { codename: "Project Harbor", target: "Calloway Insurance Co", bankerIds: ["b1"] }],
      ["notes", "n1", { kind: "Update", dealId: "d1" }], ["notes", "q1", { kind: "Question", dealId: "d1" }], ["notes", "a1", { kind: "Answer", replyTo: "q1" }], ["notes", "al", { kind: "Alert", dealId: "d1" }], ["notes", "bn", { kind: "Call", bankerId: "b1" }]]);
    const events = []; ts.channel("t").on("postgres_changes", { table: "deals" }, (p) => events.push(["deals", p.eventType])).on("postgres_changes", { table: "notes" }, (p) => events.push(["notes", p.eventType])).subscribe();
    const v = T.row("deals", "d1").updated_at;
    let x = await ts.rpc("archive_deal", { deal_id: "d1", expected_updated_at: "2001-01-01T00:00:00+00:00" });
    ok("trash: a stale version is refused (DD001, 400) and nothing moves", x.error.code === "DD001" && x.status === 400 && !!T.doc("deals", "d1"));
    T.store.profiles.u1.role = "ceo"; x = await ts.rpc("archive_deal", { deal_id: "d1", expected_updated_at: v }); T.store.profiles.u1.role = "corpdev";
    ok("trash: a login that isn't Corp Dev is refused (42501, 403)", x.error.code === "42501" && x.status === 403 && !!T.doc("deals", "d1"));
    x = await ts.rpc("archive_deal", { deal_id: "d1", expected_updated_at: v });
    ok("trash: archive_deal moves the deal, its notes and the reply to its question, and counts them", !x.error && x.data.counts.allNotes === 4 && x.data.counts.questions === 1 && x.data.counts.alerts === 1 && !T.doc("deals", "d1") && ["n1", "q1", "a1", "al"].every((id) => !T.doc("notes", id)) && !!T.doc("notes", "bn"), x);
    await tick();
    ok("trash: Realtime hears a delete for the deal and each note", events.filter((e) => e[1] === "DELETE").length === 5, events);
    ok("trash: Corp Dev reads the entry; the CEO reads nothing; the archived rows can't be read", (await ts.from("archives").select("id")).data.length === 1 && (await ts.from("archived_notes").select("id")).error.code === "42501"
      && (T.store.profiles.u1.role = "ceo", (await ts.from("archives").select("id")).data.length === 0) && (T.store.profiles.u1.role = "corpdev", true));
    ok("trash: a note on it, or its id written again, is refused (DD005, DD006)", (await ts.from("notes").insert({ id: "n9", doc: { dealId: "d1" } })).error.code === "DD005" && (await ts.from("deals").upsert({ id: "d1", doc: {} })).error.code === "DD006");
    x = await ts.rpc("restore_archive", { entry_id: x.data.archive_id });
    ok("trash: restore puts every row back as it was, updated_at too", x.data.status === "restored" && T.row("deals", "d1").updated_at === v && ["n1", "q1", "a1", "al"].every((id) => !!T.doc("notes", id)), x);
    ok("trash: restoring twice says so", (await ts.rpc("restore_archive", { entry_id: x.data.archive_id })).data.status === "already_restored");
    ok("trash: a Corp Dev delete of a banker goes to the trash", (await ts.from("bankers").delete().eq("id", "b1").select("id")).data.length === 1 && Object.values(T.store.archives).some((a) => a.record_id === "b1" && a.via === "delete" && !a.restored_at));
  }
  { const win = { __seed: [["deals", "d1", { codename: "Lumen" }]], __noTrash: true }; vm.runInNewContext(SRC, { window: win, setTimeout, clearTimeout, Promise, JSON, Date, Math, Object, Array, String, Number, Map, Set, Error, console });
    const nb = win.supabase.createClient("https://a.supabase.co", "k");
    const x = await nb.rpc("archive_deal", { deal_id: "d1", expected_updated_at: "x" });
    ok("trash, before 0012 (__noTrash): the functions are 404 PGRST202, the table PGRST205, and a delete is a real delete", x.status === 404 && x.error.code === "PGRST202" && (await nb.from("archives").select("id")).error.code === "PGRST205"
      && (await nb.from("deals").delete().eq("id", "d1").select("id")).data.length === 1 && !win.__mock.doc("deals", "d1")); }

  console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); console.log(`${pass} passed, ${fail + 1} failed`); process.exit(1); });
