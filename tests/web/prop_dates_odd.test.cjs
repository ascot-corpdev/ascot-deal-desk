// Was a pending reproduction, now a regression suite: fixed in web/index.html (defaultDealOrder compares the dates as
// text, bdParkDate uses a stage start only when it is a time, kdNext takes the next step as the day it reads as).
// Found by tests/web/prop_dates.test.cjs. What used to happen:
//
// Two stored values that aren't what the page writes stop a whole view from drawing. Both need a row edited by hand
// (in Supabase's table editor, or by an import of our own): the page itself always stores a next step date as text
// and a stage start as a number of milliseconds. Low, but one odd row takes the Deals tab away from everyone.
//
// 1. defaultDealOrder (web/index.html): `(a.nextStepDate||"9").localeCompare(...)`. A next step date that is a
//    number, true, a list or an object has no localeCompare, so sorting the deals throws and the Deals table, the
//    Board, Quick find and Tidy up (all sorted by it) don't draw. Smallest fix: String(a.nextStepDate||"9"), as the
//    "next" column's own sort already does.
// 2. bdParkDate: `iso(new Date(d.stageSince))`. A stage start that isn't a time ("last spring", 1e20) makes an invalid
//    Date and toISOString() throws, so the Board doesn't draw once the row of that parked deal is opened.
//    Smallest fix: use the date only when it is one (Number.isFinite(new Date(x).getTime())), else "n/d".
"use strict";
const page = require("../prop/page.cjs");
let pass = 0, fail = 0; const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("FAIL " + n + "  " + JSON.stringify(x)); } };
const clock = { now: Date.parse("2026-12-14T12:00:00Z") };
const { X } = page.run([page.cut("const STAGES = ", "/* ---------- example data"), page.cut("function iso(d)", "function safeUrl"), page.cut("const PRIORITY_ORDER=", "const DEAL_FILTERS"), page.cut("const DEAL_SORTS = {", "function searchedDeals"),
  page.cut("function sortWith(", "function sortTh("), page.cut("function bdParkDate(d){", "function bdCardHTML")], ["defaultDealOrder", "sortWith", "DEAL_SORTS", "bdParkDate"], { Date: page.fakeDate(clock), Math: page.quietMath() });
const tryIt = (f) => { try { return { v: f() }; } catch (e) { return { threw: e.name + ": " + e.message }; } };

for (const odd of [20261231, true, ["2026-12-31"], { d: "2026-12-31" }]) {
  const r = tryIt(() => X.sortWith([{ id: "a", stage: "LOI", nextStepDate: "2026-12-01" }, { id: "b", stage: "LOI", nextStepDate: odd }, { id: "c", stage: "LOI" }], X.DEAL_SORTS, null, X.defaultDealOrder).map((d) => d.id));
  ok(`deals sort when one's next step date is stored as ${JSON.stringify(odd)}`, !r.threw && r.v.length === 3, r);
}
for (const odd of ["last spring", 1e20, {}]) {
  const r = tryIt(() => X.bdParkDate({ stage: "On hold", stageSince: odd }));
  ok(`a parked deal's line on the board when its stage start is stored as ${JSON.stringify(odd)}`, !r.threw && typeof r.v === "string", r);
}

// ---- the first one in the page itself (Chromium, the in-page mock): two deals at LOI, one with a number for its next step date
(async () => {
  try {
    const { chromium } = require("playwright"), fs = require("fs"), path = require("path");
    const WEB = path.join(__dirname, "../../web"), BASE = "http://localhost:8123/", MOCK = fs.readFileSync(path.join(__dirname, "mock-supabase.js"), "utf8");
    const b = await chromium.launch(), ctx = await b.newContext({ viewport: { width: 1440, height: 900 } }), p = await ctx.newPage(), errs = [];
    p.on("pageerror", (e) => errs.push(String(e)));
    await p.route("**/*", (r) => { const u = r.request().url();
      if (/supabase\.js/.test(u)) return r.fulfill({ contentType: "application/javascript", body: MOCK });
      if (/config\.js/.test(u)) return r.fulfill({ contentType: "application/javascript", body: 'window.DEALDESK_CONFIG={supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k"};' });
      if (u.startsWith(BASE)) return r.fulfill({ contentType: "text/html", body: fs.readFileSync(WEB + "/index.html", "utf8") });
      return r.fulfill({ status: 404, body: "" }); });
    await p.addInitScript(() => { window.__seed = [["deals", "d1", { codename: "Project Harbor", type: "Acquisition", stage: "LOI", nextStepDate: "2026-12-20" }], ["deals", "d2", { codename: "Project Lumen", type: "Acquisition", stage: "LOI", nextStepDate: 20261231 }],
      ["deals", "d3", { codename: "Project Summit", type: "Acquisition", stage: "LOI", nextStepDate: "2026-12-01" }], ["bankers", "b1", { name: "A. Chen", firm: "Northwind Capital" }]]; });
    await p.goto(BASE + "#deals"); await p.waitForTimeout(1500);
    const rows = await p.$$eval("#view tr[data-id]", (rs) => rs.map((r) => r.dataset.id));
    ok("browser: the Deals tab lists the three deals, the odd one among them, with no error", rows.length === 3 && errs.length === 0, { rows, errs: errs.slice(0, 2) });
    await b.close();
  } catch (e) { ok("browser: ran", false, String(e && e.stack || e)); }
  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
