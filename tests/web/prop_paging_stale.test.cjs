// Was a pending reproduction, now a regression suite: fixed in web/index.html (dataFull clears the notice only for a
// read newer than the newest that failed, S.sync[table].failed). Found by tests/web/prop_paging.test.cjs (seeds 2 and 3).
// What used to happen:
//
// An older read that finishes after a newer read failed takes the failure notice down and leaves old rows on screen.
//
// Every full read of a table has a number (S.sync[table].seq). When one fails, refetch() sets T.err, and the banner
// says the table may be out of date. dataFull() (web/index.html, "A complete read") ends with `T.err=null` for any
// read it applies, and it applies any read whose number is not below T.base, the last read APPLIED. A read that
// failed never moved T.base. So: read 1 is slow; something changes; the page starts read 2 because of it (a targeted
// read failed, or Realtime joined again after a dropped socket) and read 2 fails: notice up, correctly. Then read 1's
// last answer arrives. It is applied (1 is not below 0), the notice is cleared, and the rows shown are from before
// the change, with nothing left to fetch them: no event is pending, no timer, no notice. The row stays old (or a new
// row stays missing) until something else touches it, the tab sleeps for five minutes, or the page is reloaded.
// It takes a slow request and two failed ones in a row, so a poor connection, during a load. Nothing is written
// wrongly: a save of the old row is stopped by the compare-and-set on updated_at.
//
// Smallest fix: remember the number of the newest read that failed (T.failed = s where T.err is set) and in dataFull
// clear the notice only when this read is newer (`if(!(T.failed>s)) T.err=null`), or simply start another read there
// (`if(T.failed>s) refetchSoon(table)`).
"use strict";
const { Table, client, loadPage, REAL_PAGE, REAL_TARGET_MAX, WAIT } = require("../prop/paging-sim.cjs");
let pass = 0, fail = 0; const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("FAIL " + n + "  " + JSON.stringify(x)); } };
const CH = { name: "deal-desk" }, ERR = { data: null, error: { message: "Failed to fetch", code: "" } };

/* A page with the page's real settings (1,000 rows a request, 100 ids at once) on a table of three deals */
function start() {
  const W = loadPage(REAL_PAGE, REAL_TARGET_MAX), tables = { deals: new Table(1000), bankers: new Table(1000), notes: new Table(1000) }, sent = [];
  tables.deals.write(["d1", "d2", "d3"]);
  W.S.sb = client((q) => new Promise((res) => sent.push({ q, res })));
  W.S.started = true; W.S.sync = W.X.dataFresh(); W.S.channel = CH;
  const next = (table, kind) => { const i = sent.findIndex((r) => r.q.table === table && (kind === "ids") === !!r.q.in); if (i < 0) throw new Error(`no ${kind} request for ${table} is waiting`); return sent.splice(i, 1)[0]; };
  const fine = async (table, kind) => { const r = next(table, kind), a = tables[r.q.table].answer(r.q); r.res({ data: a.data, error: a.error }); await WAIT(); };
  const fails = async (table, kind) => { next(table, kind).res(ERR); await WAIT(); };
  const timer = async () => { const [id, tm] = [...W.timers].sort((a, b) => a[1].at - b[1].at)[0]; W.timers.delete(id); W.clock.now = tm.at; tm.fn(); await WAIT(); };
  const held = () => W.S.deals.map((r) => r.id + " v" + r.n).sort(), inTable = () => [...tables.deals.rows.values()].map((r) => r.id + " v" + r.doc.n).sort();
  return { W, tables, sent, next, fine, fails, timer, held, inTable };
}
const verdict = async (s, what) => {
  // let everything else finish first: the other tables' reads and any timer
  for (let i = 0; i < 50 && (s.W.timers.size || s.sent.some((r) => r.q.table !== "deals")); i++) { if (s.W.timers.size) await s.timer(); const o = s.sent.find((r) => r.q.table !== "deals"); if (o) await s.fine(o.q.table, o.q.in ? "ids" : "page"); }
  const T = s.W.S.sync.deals, same = JSON.stringify(s.held()) === JSON.stringify(s.inTable()), reading = s.sent.filter((r) => r.q.table === "deals").length;
  ok(`${what}: the page holds the deals as they are now, or still says the read failed, or is reading them again`, same || !!T.err || reading > 0, { page: s.held(), table: s.inTable(), noticeUp: !!T.err, dealsRequestsWaiting: reading });
};

(async () => {
  { // ---- a targeted read fails, then the read that replaces it fails, then the first read finishes
    const s = start();
    s.W.X.rtStatus(CH, "SUBSCRIBED"); await WAIT();                       // Realtime joined: reading starts
    await s.fine("bankers", "page"); await s.fine("notes", "page");
    await s.fine("deals", "page");                                         // read 1, first answer: the three deals
    const slow = s.next("deals", "page"), early = s.tables.deals.answer(slow.q);   // read 1's last request (the empty page that ends it) reaches the server; its answer is slow
    s.tables.deals.events.length = 0; s.tables.deals.write(["d1"]);        // someone saves d1
    s.W.X.rtChange("deals", s.tables.deals.events[0]); await WAIT();       // the event names the row
    await s.timer(); await s.fails("deals", "ids");                        // the targeted read fails
    await s.timer(); await s.fails("deals", "page");                       // so the table is read again (read 2), and that fails
    ok("after the failed read the page says so (the notice is up)", !!s.W.S.sync.deals.err, s.W.S.sync.deals);
    slow.res({ data: early.data, error: null }); await WAIT();             // read 1's last answer arrives
    await verdict(s, "a failed targeted read, a failed read, then the older read finishing");
    // and a read made after the failed one, which succeeds (a retry), takes the notice down and shows the table as it is
    const again = s.W.X.refetch("deals"); await WAIT();
    for (let i = 0; i < 10 && s.sent.some((r) => r.q.table === "deals"); i++) { await s.fine("deals", s.sent.find((r) => r.q.table === "deals").q.in ? "ids" : "page"); await WAIT(); }
    await again; await WAIT();
    ok("a successful read after the failed one clears the notice, and the page holds the deals as they are now", !s.W.S.sync.deals.err && JSON.stringify(s.held()) === JSON.stringify(s.inTable()), { err: s.W.S.sync.deals.err, page: s.held(), table: s.inTable() });
  }
  { // ---- the socket drops and joins again; the catch-up read fails; the first read finishes
    const s = start();
    s.W.X.rtStatus(CH, "SUBSCRIBED"); await WAIT();
    await s.fine("bankers", "page"); await s.fine("notes", "page"); await s.fine("deals", "page");
    const slow = s.next("deals", "page"), early = s.tables.deals.answer(slow.q);
    s.tables.deals.write(["d4"]); s.tables.deals.write(["d2"]);            // while the socket is down: a new deal, and d2 saved (no events reach the page)
    s.W.X.rtStatus(CH, "SUBSCRIBED"); await WAIT();                       // joined again: "may have missed events, so read again"
    await s.timer(); await s.fails("deals", "page");                       // that read (read 2) fails
    ok("after the failed catch-up read the notice is up", !!s.W.S.sync.deals.err, s.W.S.sync.deals);
    slow.res({ data: early.data, error: null }); await WAIT();
    await verdict(s, "a dropped socket, a failed catch-up read, then the older read finishing");
  }
  // ---- the same in the page itself (Chromium, the in-page mock): a slow read, a save whose event is missed, a failed
  // catch-up read, then the slow read's answer
  try {
    const { chromium } = require("playwright"), fs = require("fs"), path = require("path");
    const WEB = path.join(__dirname, "../../web"), BASE = "http://localhost:8123/", MOCK = fs.readFileSync(path.join(__dirname, "mock-supabase.js"), "utf8");
    const b = await chromium.launch(), ctx = await b.newContext({ viewport: { width: 1440, height: 900 } }), p = await ctx.newPage();
    await p.route("**/*", (r) => { const u = r.request().url();
      if (/supabase\.js/.test(u)) return r.fulfill({ contentType: "application/javascript", body: MOCK });
      if (/config\.js/.test(u)) return r.fulfill({ contentType: "application/javascript", body: 'window.DEALDESK_CONFIG={supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k"};' });
      if (u.startsWith(BASE)) return r.fulfill({ contentType: "text/html", body: fs.readFileSync(WEB + "/index.html", "utf8") });
      return r.fulfill({ status: 404, body: "" }); });
    await p.addInitScript(() => { window.__seed = [["deals", "d1", { codename: "Project Harbor", type: "Acquisition", stage: "Screening", ev: 120 }], ["bankers", "b1", { name: "A. Chen", firm: "Northwind Capital" }]]; });
    await p.goto(BASE + "#deals"); await p.waitForTimeout(1500);
    ok("browser: the tracker loaded, Project Harbor at Screening", await p.evaluate(() => S.deals.length === 1 && S.deals[0].stage === "Screening"));
    await p.evaluate(async () => {
      // Read 1 takes two requests (the deal, then the empty page that ends it). Its second answer is slow, and comes
      // with the table as it was when asked. The next request for deals (read 2) fails. The rest are answered.
      let n = 0;
      __mock.onRead = (i) => (i.table !== "deals" ? null : ++n === 2 ? { delay: 1200 } : n === 3 ? { error: { code: "57014", message: "canceling statement due to statement timeout" } } : null);
      window.__A = refetch("deals");                                               // read 1
      await new Promise((r) => setTimeout(r, 300));                                 // its last request has reached the server; the answer is on its way back
      __mock.otherSave("deals", "d1", { stage: "Diligence" }, { notify: false });   // someone moves the deal on; the event never reaches this page (the socket was down)
      await refetch("deals");                                                      // read 2 (the read after Realtime joins again): fails
      window.__noticeAfterFail = !!document.getElementById("dataStale");
      await window.__A; __mock.onRead = null;                                      // read 1's last answer arrives
    });
    await p.waitForTimeout(600);
    const seen = await p.evaluate(() => ({ noticeAfterFail: window.__noticeAfterFail, noticeNow: !!document.getElementById("dataStale"), stageOnPage: S.deals[0].stage, stageInTable: __mock.store.deals.d1.doc.stage }));
    ok("browser: after the failed read the page says it couldn't refresh", seen.noticeAfterFail === true, seen);
    ok("browser: once the older read has finished, the page shows the deal's stage as it is now or still says it couldn't refresh", seen.stageOnPage === seen.stageInTable || seen.noticeNow, seen);
    await b.close();
  } catch (e) { ok("browser: ran", false, String(e && e.stack || e)); }
  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
