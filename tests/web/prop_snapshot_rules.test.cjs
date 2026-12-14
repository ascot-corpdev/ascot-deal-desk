// Was a pending test (P1 of the randomised review), now fixed and part of the suites. Found by tests/web/prop_snapshot.test.cjs.
// What follows describes the defect as it was; the checks below hold the fix.
//
// The weekly report says "The inclusion rules changed between the two snapshots" when they did not.
//
// snapReport compares the two snapshots' rules as text: JSON.stringify(A.rules)!==JSON.stringify(B.rules)
// (web/index.html, in the block "snapshot-report"). A snapshot read back from the database has its keys in jsonb's
// order (shortest first, then by bytes: exits, missingEv, stallDays, stallRule, stageOrder, pipelineStages,
// lateAfterMinutes), while the page that has just captured one keeps its own copy, in the order snapRulesNow() wrote
// the keys (snapSave pushes {id, doc} with the doc it built into S.snap.list). So in the session that captures this
// week's snapshot, the report against last week's (loaded from the database) is headed "Incomplete period" with that
// sentence, until the page is reloaded. The browser suites don't see it because the mock keeps key order.
//
// Smallest fix: compare the rules by value, not by text, for example with keys sorted, or keep the row the database
// returns (read the snapshot back after saving) instead of the page's own copy.
"use strict";
const page = require("../prop/page.cjs");
let pass = 0, fail = 0; const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("FAIL " + n + "  " + JSON.stringify(x)); } };

const clock = { now: null }, tracker = { deals: [], bankers: [], notes: [] };
const { X } = page.run([page.cut("const STAGES = ", "/* ---------- example data"), page.cut("function iso(d)", "function safeUrl"), page.block("activity-rule"), "function D(){ return __tracker; }",
  page.cut("function lastNoteAt(id)", "function isInactive"), page.block("snapshot-report"), page.cut("const SNAP_CEO", "function snapState()")],
  ["snapBuild", "snapReport", "snapRulesNow", "snapDealRow"], { Date: page.fakeDate(clock), Math: page.quietMath(), window: {}, __tracker: tracker });

const T = Date.parse("2026-12-04T22:00:00Z"), WEEK = 7 * 86400000;
const deals = [{ id: "d1", codename: "Project Harbor", stage: "LOI", ev: 120, createdAt: T - 90 * 86400000, updatedAt: T - 86400000 }];
const capture = (at) => X.snapBuild({ kind: "weekly", label: "", tz: "America/New_York", cutoff: at, capturedAt: at, capturedByName: "Corp Dev 1", rules: X.snapRulesNow(), deals: deals.map((d) => X.snapDealRow(d)) });

const lastWeek = page.jsonb(capture(T));                              // read from the database when the page opened
const thisWeekHere = JSON.parse(JSON.stringify(capture(T + WEEK)));    // captured in this session: the page's own copy
const thisWeekStored = page.jsonb(capture(T + WEEK));                  // the same snapshot after a reload

const fresh = X.snapReport(lastWeek, thisWeekHere), reloaded = X.snapReport(lastWeek, thisWeekStored);
ok("after a reload the report has no note about the rules (they are the same rules)", !reloaded.incomplete.some((x) => x.k === "rules"), reloaded.incomplete);
ok("the same two snapshots in the session that captured the second: no note about the rules either", !fresh.incomplete.some((x) => x.k === "rules"), fresh.incomplete);
ok("the report is the same before and after the reload", JSON.stringify(fresh.incomplete) === JSON.stringify(reloaded.incomplete), { now: fresh.incomplete, afterReload: reloaded.incomplete });

// ---- the same in the page itself (Chromium, the in-page mock with 0013 "run"). Week one is captured, the page is
// opened again with that snapshot as the database returns it (jsonb's key order), week two is captured in that
// session, and the report between them is read off the screen.
(async () => {
  const { chromium } = require("playwright"), fs = require("fs"), path = require("path");
  const WEB = path.join(__dirname, "../../web"), BASE = "http://localhost:8123/";
  const MOCK = fs.readFileSync(path.join(__dirname, "mock-supabase.js"), "utf8") + "\n;(window.__snapSeed||[]).forEach(r=>{ window.__mock.store.snapshots[r.id]=r; });\n;(window.__schedSeed||[]).forEach(r=>window.__mock.seedSchedule(r));";
  const OLD = Date.parse("2026-10-20T15:00:00Z"), RECENT = Date.parse("2026-12-01T15:00:00Z");
  const SEED = [["deals", "d1", { codename: "Project Harbor", type: "Acquisition", stage: "LOI", ev: 120, createdAt: OLD, updatedAt: RECENT }], ["bankers", "b1", { name: "A. Chen", firm: "Northwind Capital" }]];
  const b = await chromium.launch();
  const open = async (at, snaps, settings) => {
    const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, timezoneId: "America/New_York" }), p = await ctx.newPage();
    await p.clock.setFixedTime(new Date(at));
    await p.route("**/*", (r) => { const u = r.request().url();
      if (/supabase\.js/.test(u)) return r.fulfill({ contentType: "application/javascript", body: MOCK });
      if (/config\.js/.test(u)) return r.fulfill({ contentType: "application/javascript", body: 'window.DEALDESK_CONFIG={supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k"};' });
      if (u.startsWith(BASE)) return r.fulfill({ contentType: "text/html", body: fs.readFileSync(WEB + "/index.html", "utf8") });
      return r.fulfill({ status: 404, body: "" }); });
    await p.addInitScript(([s, snaps, sch]) => { window.__seed = s; window.__snapshots = true; window.__snapSeed = snaps; window.__schedSeed = sch; }, [SEED, snaps || [], settings || []]);
    await p.goto(BASE + "#insights"); await p.waitForTimeout(900); return p;
  };
  try {
    // the weekly cutoff, confirmed (migration 0013: Friday 17:00 New York). Friday 4 Dec, 17:05: week one is captured
    const SCHED = [{ weekday: 5, at_time: "17:00", tz: "America/New_York", effective_from: "2026-11-28T15:00:00+00:00", set_at: "2026-11-28T15:00:00+00:00" }];
    let p = await open("2026-12-04T21:55:00Z", [], SCHED);
    await p.clock.setFixedTime(new Date("2026-12-04T22:05:00Z"));
    await p.evaluate(() => snapTick()); await p.waitForTimeout(1600);
    const stored = await p.evaluate(() => JSON.parse(JSON.stringify(window.__mock.store))), snaps = Object.values(stored.snapshots);
    ok("browser: week one was captured", snaps.length === 1 && snaps[0].id === "wk-2026-12-04", snaps.map((x) => x.id));
    // Friday 11 Dec, 17:05: the page is opened again; week one now comes from the database, in jsonb's key order
    p = await open("2026-12-11T21:55:00Z", snaps.map((r) => ({ ...r, doc: page.jsonb(r.doc) })), SCHED);
    await p.clock.setFixedTime(new Date("2026-12-11T22:05:00Z"));
    await p.evaluate(() => snapTick()); await p.waitForTimeout(1800);
    const report = ((await p.textContent("#snapReport").catch(() => "")) || "").replace(/\s+/g, " ");
    ok("browser: week two was captured and the report between the two weeks is on screen", /Opening pipeline EV/.test(report), report.slice(0, 200));
    ok("browser: the report doesn't say the inclusion rules changed (they are the same rules)", !/inclusion rules changed/.test(report), report.slice(0, 300));
  } catch (e) { ok("browser: ran", false, String(e && e.stack || e)); }
  await b.close();
  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
