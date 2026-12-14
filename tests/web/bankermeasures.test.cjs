// Banker effectiveness, the pure part (web/index.html, the block between "banker-measures-begin" and
// "banker-measures-end"), run under Node with no browser: the block must stand alone (no DOM, no page state, no
// requests). Made-up trackers worked by hand: multiple advisers on one deal with one source, no source recorded, the
// same deal introduced by two people at one firm (two records of one target), a reopened deal, small samples (no rate),
// the furthest stage from the history or the current stage, a source banker no longer in the CRM, the drill-down lists
// equal to every count, relationships due for attention (each reason, firms, follow-ups shown or not), the market data's
// state (loading, not configured, unavailable, stale by list and by age, fresh) and possible coverage gaps.
const fs = require("fs"), path = require("path"), vm = require("vm");
const html = fs.readFileSync(path.join(__dirname, "../../web/index.html"), "utf8");
const a = html.indexOf("// banker-measures-begin"), b = html.indexOf("// banker-measures-end");
let pass = 0, fail = 0; const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("FAIL " + n + "  " + JSON.stringify(x)); } };
ok("the pure block is marked in the page", a > 0 && b > a);
const code = html.slice(a, b);
ok("the pure block touches no DOM, page state or network", !/\b(document|window|S\.|fetch|localStorage|sessionStorage|render\(|esc\(|XMLHttpRequest)/.test(code), code.match(/\b(document|window|S\.|fetch|localStorage|render\(|esc\()/));
const ctx = vm.createContext({ Date, Math, JSON, Number, String, Array, Object, Map, Set, isNaN, console });
vm.runInContext(code + "\n;this.X={BX_RECONNECT_DAYS, bxSameName, bxNameKey, bxSource, bxModel, bxDue, bxMarket, bxGaps, bxCounts, bxGroup, bxDaysAgo, BX_MIN, BX_NONE, BX_COLD_DAYS, BX_LIVE_DAYS, BX_MARKET_STALE_DAYS, BX_REACH};", ctx);
const X = ctx.X;
const J = (v) => JSON.stringify(v);

// Stand-in rules: the page passes its own (insFacts, tdSame, firmKey); here each deal carries its reach and basis,
// sameDeal compares targets in lower case, and the firm is the firm name in lower case.
const FUNNEL = ["Screening", "NDA signed", "LOI", "Diligence", "Closed"];
const rules = {
  reach: (d) => ({ reach: d.reach !== undefined ? d.reach : (FUNNEL.includes(d.stage) ? FUNNEL.indexOf(d.stage) : null), basis: d.hist ? "history" : "current" }),
  sameDeal: (x, y) => x.id === y.id || (!!x.target && String(x.target).toLowerCase() === String(y.target || "").toLowerCase()),
  firmOf: (bk) => (bk && String(bk.firm || "").trim().toLowerCase()) || "~",
  isActive: (d) => ["Screening", "NDA signed", "LOI", "Diligence"].includes(d.stage),
  day: (s) => (/^\d{4}-\d{2}-\d{2}$/.test(String(s || "")) ? s : ""),
  followUp: (bk) => (bk.fu && bk.fu <= "2026-06-15" ? bk.fu : ""),
  brandOf: (n) => String(n || "").replace(/\s+(LLC|Inc\.?|& Co\.?)$/i, "").trim(),
  // a name to compare, as the page's tdNorm gives it (lower case, no punctuation, company words and "project" dropped)
  norm: (t, codename) => String(t ?? "").toLowerCase().replace(/[.'’]/g, "").replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter((w) => w && !["inc", "ltd", "llc", "co", "corporation", "holdings", "group", "insurance", "the"].includes(w) && !(codename && w === "project")).join(" "),
};
const BK = [
  { id: "a1", name: "Avery One", firm: "Northwind" }, { id: "a2", name: "Blake Two", firm: "Northwind" },
  { id: "c1", name: "Casey Three", firm: "Calloway" }, { id: "t1", name: "Tess Four", firm: "Tarrow" }, { id: "n1", name: "Noel Five", firm: "" },
];
const deal = (id, o) => ({ id, codename: "Project " + id, target: "Target " + id, stage: "Screening", bankerIds: [], ...o });

// ---- the source of a deal
const byId = new Map(BK.map((x) => [x.id, x]));
ok("source: a banker in the CRM", J(X.bxSource({ introducedBy: "a1" }, byId)) === J({ kind: "banker", id: "a1" }));
ok("source: not introduced by a banker", X.bxSource({ introducedBy: X.BX_NONE }, byId).kind === "none");
ok("source: missing, empty, blank or not text is not recorded", ["", "  ", null, undefined, 7, ["a1"], { id: "a1" }].every((v) => X.bxSource({ introducedBy: v }, byId).kind === "unknown"));
ok("source: stored values trimmed and the 'none' word case-folded (review L13)", ["None", " none", "NONE", "none "].every((v) => X.bxSource({ introducedBy: v }, byId).kind === "none") && J(X.bxSource({ introducedBy: " a1 " }, byId)) === J({ kind: "banker", id: "a1" }));
ok("source: a banker no longer in the CRM (trash or deleted) counts for no one", J(X.bxSource({ introducedBy: "gone1" }, byId)) === J({ kind: "gone", id: "gone1" }));

// ---- one tracker, worked by hand
const DEALS = [
  // multiple advisers, one source: a1 introduced; a2 (same firm), c1 and t1 advise. Reached LOI by the history.
  deal("m1", { stage: "Diligence", reach: 3, hist: true, bankerIds: ["c1", "a2", "a1", "t1"], introducedBy: "a1" }),
  // the bankerIds order puts c1 first: never read as the source; no source recorded
  deal("u1", { stage: "LOI", bankerIds: ["c1", "a1"] }),
  // the same deal introduced by two people at one firm: two records of one target, a1 and a2 (Northwind)
  deal("s1", { target: "Shared Target", stage: "Dead", reach: 1, hist: true, bankerIds: ["a1"], introducedBy: "a1" }),
  deal("s2", { target: "Shared Target", stage: "NDA signed", reach: 1, hist: true, bankerIds: ["a2"], introducedBy: "a2" }),
  // a reopened deal: dropped at LOI, back at Screening; one record, the history shows LOI
  deal("r1", { stage: "Screening", reach: 2, hist: true, bankerIds: ["c1"], introducedBy: "c1" }),
  // closed, introduced by c1; on hold with no history (furthest stage not known), introduced by c1
  deal("k1", { stage: "Closed", bankerIds: ["c1"], introducedBy: "c1" }),
  deal("h1", { stage: "On hold", reach: null, bankerIds: ["c1"], introducedBy: "c1" }),
  // not introduced by a banker, t1 advises
  deal("p1", { stage: "NDA signed", bankerIds: ["t1"], introducedBy: X.BX_NONE }),
  // the source banker is in the trash: counts for no one; the linked n1 is an adviser
  deal("g1", { stage: "LOI", bankerIds: ["n1", "gone1"], introducedBy: "gone1" }),
  // introducer not ticked among the bankers: still the introducer (and linked)
  deal("x1", { stage: "Screening", bankerIds: [], introducedBy: "t1" }),
];
const M = X.bxModel({ deals: DEALS, bankers: BK }, rules);
const P = (id) => M.people.find((r) => r.id === id), F = (k) => M.firms.find((r) => r.k === k);
const L = (k) => M.lists[k].items.map((x) => x.deals.map((d) => d.id).join("+")).sort().join(",");
ok("totals by source", J(M.totals) === J({ all: 10, banker: 7, none: 1, unknown: 1, gone: 1 }), M.totals);
ok("totals: each list equals its count", ["banker", "none", "unknown", "gone"].every((k) => M.lists["t:" + k].items.length === M.totals[k]));
ok("no source recorded: u1 only", L("t:unknown") === "u1");

ok("a1: introduced m1 and s1; reached NDA 2, LOI 1, closed 0; advised none; u1 linked with no source", J([P("a1").c.n, P("a1").c.nda.n, P("a1").c.loi.n, P("a1").c.closed.n, P("a1").adv, P("a1").nosrc]) === J([2, 2, 1, 0, 0, 1]) && L("p:a1:intro") === "m1,s1" && L("p:a1:nosrc") === "u1", [P("a1").c, P("a1").adv, P("a1").nosrc]);
ok("a2: introduced s2; advised m1 (a colleague's introduction)", P("a2").c.n === 1 && L("p:a2:adv") === "m1", L("p:a2:adv"));
ok("c1: introduced r1, k1, h1; advised m1; u1 no source", J([P("c1").c.n, P("c1").c.known, P("c1").c.unknown, P("c1").adv, P("c1").nosrc]) === J([3, 2, 1, 1, 1]) && L("p:c1:adv") === "m1" && L("p:c1:unk") === "h1", P("c1").c);
ok("multiple advisers on one deal with one source: m1 is a1's introduction and an advised deal for a2, c1 and t1", ["a2", "c1", "t1"].every((id) => M.lists["p:" + id + ":adv"].items.some((x) => x.d.id === "m1")) && !M.lists["p:a1:adv"].items.some((x) => x.d.id === "m1"));
ok("never read from bankerIds order: u1 (c1 listed first) is no one's introduction", !Object.keys(M.lists).some((k) => /:intro$/.test(k) && M.lists[k].items.some((x) => x.d.id === "u1")));
ok("an introducer not ticked is still linked and introduced: x1 for t1", L("p:t1:intro") === "x1" && L("p:t1:adv") === "m1,p1", [L("p:t1:intro"), L("p:t1:adv")]);
ok("a source no longer in the CRM: g1 counts for no one; n1 is its adviser", !Object.keys(M.lists).some((k) => /^[pf]:.*:intro$/.test(k) && M.lists[k].items.some((x) => x.d.id === "g1")) && L("p:n1:adv") === "g1");

ok("firm: the same deal introduced by two people at Northwind counts once (s1+s2)", F("northwind").c.n === 2 && L("f:northwind:intro") === "m1,s1+s2", L("f:northwind:intro"));
ok("firm: the grouped deal's furthest stage is the furthest of its records", M.lists["f:northwind:intro"].items.find((x) => x.deals.length === 2).reach === 1);
ok("firm: a deal introduced and advised at one firm is introduced only", F("northwind").adv === 0 && L("f:northwind:nosrc") === "u1");
ok("firm: Calloway introduced 3, advised m1", F("calloway").c.n === 3 && F("calloway").adv === 1);
ok("firm: no firm recorded is last, Noel's g1 advised", M.firms[M.firms.length - 1].k === "~" && F("~").adv === 1 && F("~").name === "No firm recorded");
ok("firms listed by name, not by any count or rate", J(M.firms.map((f) => f.name)) === J(["Calloway", "Northwind", "Tarrow", "No firm recorded"]), M.firms.map((f) => f.name));
ok("people listed by firm then name", J(M.people.map((r) => r.id)) === J(["c1", "a1", "a2", "t1", "n1"]), M.people.map((r) => r.id));

ok("reopened deal counted once, at the furthest stage the history shows (LOI)", L("p:c1:intro").split(",").filter((x) => x === "r1").length === 1 && M.lists["p:c1:loi"].items.some((x) => x.d.id === "r1") && M.lists["p:c1:intro"].items.find((x) => x.d.id === "r1").basis === "history");
ok("the current stage is the basis without history", M.lists["p:c1:intro"].items.find((x) => x.d.id === "k1").basis === "current");
ok("small samples: no rate under BX_MIN known deals", X.BX_MIN === 5 && M.people.every((r) => !r.c.rateOk && r.c.nda.pct === null && r.c.loi.pct === null && r.c.closed.pct === null));

// every drill-down list equals its count
let lists = 0, eq = true;
for (const r of [...M.people, ...M.firms]) {
  const chk = (k, n) => { lists++; if (M.lists[r.key + ":" + k].items.length !== n) eq = false; };
  chk("intro", r.c.n); chk("nda", r.c.nda.n); chk("loi", r.c.loi.n); chk("closed", r.c.closed.n); chk("unk", r.c.unknown); chk("adv", r.adv); chk("nosrc", r.nosrc);
}
ok("drill-down lists equal their counts (" + lists + " lists)", eq && lists === 63);

// ---- rates once there are enough
const many = Array.from({ length: 6 }, (_, i) => deal("q" + i, { reach: i < 4 ? 2 : i === 4 ? 4 : null, stage: i === 5 ? "Dead" : "LOI", bankerIds: ["t1"], introducedBy: "t1" }));
const M2 = X.bxModel({ deals: many, bankers: BK }, rules), t1 = M2.people.find((r) => r.id === "t1");
ok("5 known of 6: no rate while any introduced deal's furthest stage isn't known (review H2: the base would leave out exactly the dropped deals)", !t1.c.rateOk && t1.c.known === 5 && t1.c.unknown === 1 && t1.c.nda.pct === null && t1.c.why === "unknown", t1.c);
const all5 = X.bxModel({ deals: many.slice(0, 5), bankers: BK }, rules).people[0];
ok("5 known of 5: rates shown, with their base", all5.c.rateOk && all5.c.known === 5 && all5.c.nda.pct === 100 && all5.c.loi.pct === 100 && all5.c.closed.pct === 20 && all5.c.why === "");
const surv = X.bxModel({ deals: [...Array.from({ length: 5 }, (_, i) => deal("k" + i, { stage: "Closed", introducedBy: "t1" })), ...Array.from({ length: 20 }, (_, i) => deal("x" + i, { stage: "Dead", reach: null, introducedBy: "t1" }))], bankers: BK }, rules).people[0];
ok("5 closed and 20 dropped with no known stage: never '100% closed'", !surv.c.rateOk && surv.c.closed.pct === null && surv.c.unknown === 20);
const four = X.bxModel({ deals: many.slice(0, 4), bankers: BK }, rules).people[0];
ok("4 known: counts only, the reason said", !four.c.rateOk && four.c.loi.n === 4 && four.c.loi.pct === null && four.c.why === "few");
ok("a rate is never used to order rows", (() => { const two = X.bxModel({ deals: [...many, deal("z1", { stage: "Closed", bankerIds: ["a1"], introducedBy: "a1" })], bankers: BK }, rules); return J(two.people.map((r) => r.id)) === J(["a1", "t1"]); })());
ok("an empty tracker", (() => { const e = X.bxModel({ deals: [], bankers: BK }, rules); return e.people.length === 0 && e.firms.length === 0 && e.totals.all === 0 && e.quiet === 5; })());
ok("odd stored values: bankerIds not a list, ids not text", (() => { const e = X.bxModel({ deals: [deal("o1", { bankerIds: "a1" }), deal("o2", { bankerIds: [7, null, "a1"] })], bankers: BK }, rules); return e.people.length === 1 && e.people[0].nosrc === 1; })());

// ---- relationships due for attention, at 15 Jun 2026
const today = "2026-06-15";
const DB = [
  { id: "a1", name: "Avery One", firm: "Northwind", lastContact: "2026-06-01" },   // fine
  { id: "a2", name: "Blake Two", firm: "Northwind", lastContact: "2026-02-01" },   // 134 days: cold
  { id: "c1", name: "Casey Three", firm: "Calloway", lastContact: "2026-05-01" },   // 45 days, on an active deal: live
  { id: "t1", name: "Tess Four", firm: "Tarrow", lastContact: "", fu: "2026-06-10" },   // never: cold; follow-up due
  { id: "n1", name: "Noel Five", firm: "", lastContact: "2026-03-16" },   // exactly 91 days: cold
  { id: "e1", name: "Edge Six", firm: "Edge", lastContact: "2026-03-17" },   // exactly 90 days: not cold
];
const DD = [deal("l1", { stage: "LOI", bankerIds: ["c1"] }), deal("l2", { stage: "Dead", bankerIds: ["a1"] }), deal("l3", { stage: "Screening", bankerIds: [], introducedBy: "e1" })];
const due = X.bxDue({ deals: DD, bankers: DB, today }, rules);
const why = (r) => r.why.map((w) => w.k).join("+");
ok("due people with reasons, oldest contact first", J(due.people.map((r) => r.id + ":" + why(r))) === J(["t1:cold+followup", "a2:cold", "n1:cold", "e1:live", "c1:live"]), due.people.map((r) => r.id + ":" + why(r)));
ok("cold: days since the last contact", due.people.find((r) => r.id === "a2").why[0].days === 134 && due.people.find((r) => r.id === "n1").why[0].days === 91);
ok("live: the active deals behind it", J(due.people.find((r) => r.id === "c1").why[0].deals.map((d) => d.id)) === J(["l1"]));
const dueE = X.bxDue({ deals: DD, bankers: DB, today }, rules).people.find((r) => r.id === "e1");
ok("e1: on an active deal with no contact in 30 days, not cold at exactly 90", dueE && why(dueE) === "live", dueE && why(dueE));
ok("follow-ups hidden: no follow-up reason (the CEO's view)", (() => { const r2 = { ...rules, followUp: () => "" }; return !X.bxDue({ deals: DD, bankers: DB, today }, r2).people.some((r) => r.why.some((w) => w.k === "followup")); })());
const fn = (k) => due.firms.find((f) => f.k === k);
ok("firms: Northwind is fine (someone contacted on 1 Jun)", !fn("northwind"));
ok("firms: Tarrow never contacted, a follow-up due; Calloway quiet on an active deal; no firm left out", why(fn("tarrow")) === "cold+followup" && why(fn("calloway")) === "live" && !fn("~"), due.firms.map((f) => f.k + ":" + why(f)));
ok("days: across a month and a leap day", X.bxDaysAgo("2024-02-28", "2024-03-01") === 2 && X.bxDaysAgo("", today) === null);

// ---- relationships due: calls on the deals, the Reconnect rule, dates ahead (review M5, L1, L7)
const DB2 = [
  { id: "c1", name: "Casey Three", firm: "Calloway", lastContact: "2026-05-01", relationship: "Active" },   // 45 days, on an active deal with a call last week
  { id: "s1", name: "Sue Strong", firm: "Strongfirm", lastContact: "2026-04-06", relationship: "Strong" },   // 70 days, Strong: the Reconnect rule
  { id: "d1", name: "Dee Dormant", firm: "Dormfirm", lastContact: "2026-04-06", relationship: "Dormant" },   // 70 days, Dormant: not due
  { id: "f1", name: "Fay Future", firm: "Futfirm", lastContact: "2026-07-20", relationship: "Active" },   // a date ahead: not due, no negative days
];
const DD2 = [deal("l1", { stage: "LOI", bankerIds: ["c1"] }), deal("l2", { stage: "Screening", bankerIds: ["f1"] })];
const due2 = X.bxDue({ deals: DD2, bankers: DB2, today, contacts: new Map([["l1", "2026-06-08"]]) }, rules);
ok("a call, meeting or email logged on the banker's active deal counts as contact for the 30-day reason", !due2.people.some((r) => r.id === "c1"), due2.people.map((r) => r.id + ":" + why(r)));
ok("without it, the same banker is due", X.bxDue({ deals: DD2, bankers: DB2, today }, rules).people.some((r) => r.id === "c1"));
ok("the Reconnect rule: Strong or Active, no contact in 60 days; Dormant isn't", due2.people.some((r) => r.id === "s1" && why(r) === "reconnect" && r.why[0].days === 70) && !due2.people.some((r) => r.id === "d1"), due2.people.map((r) => r.id + ":" + why(r)));
ok("a last contact ahead of today is never negative days and never due", !due2.people.some((r) => r.id === "f1") && X.bxDaysAgo("2026-07-20", today) === 0);
ok("the active deals behind a reason are listed", (() => { const r = X.bxDue({ deals: DD2, bankers: DB2, today }, rules).people.find((x) => x.id === "c1"); return J(r.why.find((w) => w.k === "live").deals.map((d) => d.id)) === J(["l1"]); })());

// ---- the market data's state
const now = Date.parse("2026-06-15T12:00:00Z"), DAY = 86400000;
const st = (c) => { const r = X.bxMarket(c, now); return r.ok ? "ok" : r.state + (r.why ? ":" + r.why : ""); };
ok("market: not loaded or loading", st(null) === "loading" && st({ loading: true }) === "loading");
ok("market: not configured", st({ err: "not_configured", msg: "Kensho isn't connected yet." }) === "not_configured");
ok("market: unavailable (any other error, even with old figures kept)", st({ err: "network", msg: "Network error", data: { deals: [] }, at: now }) === "unavailable:Network error" && st({ err: "not_deployed" }) === "unavailable:not_deployed");
ok("market: no data", st({ at: now }) === "unavailable");
ok("market: stale for another company list", st({ data: { deals: [] }, at: now, stale: true }) === "stale:list");
ok("market: stale by age (more than 30 days)", st({ data: { deals: [] }, at: now - 31 * DAY }) === "stale:age" && st({ data: { deals: [] }, at: now - 30 * DAY }) === "ok" && st({ data: { deals: [] } }) === "stale:age");

// ---- possible coverage gaps
const A = (name, type, side) => ({ name, type, side, client: "x" });
const MK = [
  { id: "1", announced: "2026-01-10", target: "Shared Target", advisors: [A("Northwind LLC", "Financial Advisor", "sell")] },   // matches s1/s2
  { id: "2", announced: "2026-03-01", target: "Lone Co", advisors: [A("Northwind & Co.", "Financial Advisor", "sell"), A("Big Law LLP", "Legal Advisor", "sell")] },   // gap, CRM firm
  { id: "3", announced: "2025-05-01", target: "Other Co", advisors: [A("Stranger Inc", "Financial Advisor", "sell")] },   // gap with any firm only
  { id: "4", announced: "2026-02-01", target: "Buy Co", advisors: [A("Northwind LLC", "Financial Advisor", "buy")] },   // buy-side only: not a sale process
  { id: "5", announced: "2026-04-01", target: "Quiet Co", advisors: [A("Some Law", "Legal Advisor", "sell")] },   // no bank
  { id: "6", announced: "2026-05-01", target: "", advisors: [A("Calloway", "Financial Advisor", "sell")] },   // undisclosed target: no match, a gap
];
const crm = new Set(["northwind", "calloway"]);
const G = X.bxGaps({ market: MK, deals: DEALS, crm, any: false }, rules);
ok("gaps: banks in our CRM, newest first; matched and buy-side and no-bank left out", J(G.gaps.map((g) => g.m.id)) === J(["6", "2"]) && G.matched.length === 1 && G.withBank === 4 && G.considered === 3, [G.gaps.map((g) => g.m.id), G.matched.length, G.withBank, G.considered]);
ok("gaps: advisers grouped as firms, lawyers left out, CRM marked", J(G.gaps.find((g) => g.m.id === "2").advisers) === J([{ name: "Northwind", crm: true }]));
const GA = X.bxGaps({ market: MK, deals: DEALS, crm, any: true }, rules);
ok("gaps: any bank adds Stranger's deal", J(GA.gaps.map((g) => g.m.id)) === J(["6", "2", "3"]) && GA.gaps[2].advisers[0].crm === false);
ok("gaps: a tracker deal in the trash is no record (it isn't in the tracker given)", X.bxGaps({ market: MK, deals: DEALS.filter((d) => !/^s/.test(d.id)), crm, any: false }, rules).gaps.length === 3);
ok("gaps: no market data, no gaps", X.bxGaps({ market: undefined, deals: DEALS, crm, any: true }, rules).gaps.length === 0);

// ---- merging (review M3): only with every record of a group, never by a chain; a deal never in two columns of one row
const chainRules = { ...rules, sameDeal: (x, y) => x.id === y.id || [["c1", "c2"], ["c2", "c3"]].some(([p, q]) => (x.id === p && y.id === q) || (x.id === q && y.id === p)) };
const CH = ["c1", "c2", "c3"].map((id) => deal(id, { introducedBy: "a1" }));
ok("no chain merges: c1~c2 and c2~c3 but not c1~c3 stay two deals", J(X.bxGroup(CH, chainRules.sameDeal).map((g) => g.map((d) => d.id).join("+"))) === J(["c1+c2", "c3"]));
const XC = X.bxModel({ deals: [deal("s1", { target: "Shared", introducedBy: "a1", bankerIds: ["a1"] }), deal("s2", { target: "Shared", introducedBy: "c1", bankerIds: ["c1", "a1"] })], bankers: BK }, rules);
ok("the same deal introduced in one record and advised in the other counts once, as introduced", (() => { const a = XC.people.find((r) => r.id === "a1"); return a.c.n === 1 && a.adv === 0; })(), XC.people.map((r) => [r.id, r.c.n, r.adv]));

// ---- names: a market target against a tracker deal's codename and target (review H1, M2)
const N = (t, c) => X.bxNameKey(rules.norm(t, c));
ok("names: initials joined (W. R. Berkley = WR Berkley)", N("W. R. Berkley Example Corporation") === "wr berkley example" && X.bxSameName(N("W. R. Berkley Example Corporation"), N("WR Berkley Example")));
ok("names: equal after company words and punctuation", X.bxSameName(N("Argo Example Group International Holdings, Ltd."), N("Argo Example International")));
ok("names: a one-word name needs exact equality", !X.bxSameName(N("National Insurance Group"), N("First National Example Title Company")) && !X.bxSameName(N("Axis"), N("AXIS Example Capital Holdings Limited")) && X.bxSameName(N("Axis"), N("Axis Ltd")));
ok("names: two words or more may be held whole inside a longer name", X.bxSameName(N("Vantage Example"), N("Vantage Example Group Holdings Ltd.")) && !X.bxSameName(N("Vantage Example"), N("Vantagepoint Example Re")));
ok("names: empty never matches", !X.bxSameName("", "") && !X.bxSameName(N(""), N("Anything Here")));
const GT = [deal("v1", { codename: "Vantage Example", target: "" }), deal("w1", { codename: "Project Berk", target: "WR Berkley Example" }), deal("l1", { codename: "Project Lone", target: "UK motor MGA" })];
const GM = [
  { id: "a", announced: "2026-04-05", target: "Vantage Example Group Holdings Ltd.", advisors: [A("Northwind LLC", "Financial Advisor", "sell")] },
  { id: "b", announced: "2026-04-03", target: "W. R. Berkley Example Corporation", advisors: [A("Northwind LLC", "Financial Advisor", "sell")] },
  { id: "c", announced: "2026-04-01", target: "Lone Example Motor Limited", advisors: [A("Northwind LLC", "Financial Advisor", "sell")] }];
const GG = X.bxGaps({ market: GM, deals: GT, crm, any: false }, rules);
ok("gaps: a deal held under its codename is matched (codename and target both compared)", GG.matched.some((x) => x.m.id === "a" && x.d.id === "v1" && x.on === "codename") && GG.matched.some((x) => x.m.id === "b" && x.on === "target"), GG.matched.map((x) => [x.m.id, x.d.id, x.on]));
ok("gaps: a deal written as a description stays a possible gap", J(GG.gaps.map((g) => g.m.id)) === J(["c"]));
ok("gaps: counts of what was compared (review M1)", GG.marketDeals === 3 && GG.withBank === 3 && GG.atCrm === 3 && GG.considered === 3);
const GN = X.bxGaps({ market: GM, deals: GT, crm: new Set(["somebody else"]), any: false }, rules);
ok("gaps: nothing at a CRM firm: nothing compared, said by the counts", GN.considered === 0 && GN.atCrm === 0 && GN.withBank === 3 && GN.gaps.length === 0);
// one bad stored row can't stop the list (review L9)
const BAD = [null, 7, "x", { id: "b1" }, { id: "b2", advisors: "Northwind" }, { id: "b3", target: { a: 1 }, announced: 20260101, advisors: [null, 5, { name: null, type: "Financial Advisor", side: "sell" }, { name: ["Northwind"], type: 5, side: "sell" }, A("Northwind LLC", "Financial Advisor", "sell")] },
  { id: "b4", target: "Buyers a string", buyers: "Alpha Example Corp", advisors: [A("Northwind LLC", "Financial Advisor", "sell")] }];
let GB = null; try { GB = X.bxGaps({ market: BAD, deals: GT, crm, any: true }, rules); } catch (e) { GB = String(e); }
ok("gaps: odd stored market rows are skipped or read as text, never thrown on", GB && typeof GB === "object" && GB.gaps.length === 2 && GB.gaps.every((g) => typeof g.target === "string" && Array.isArray(g.buyers)), GB && GB.gaps ? GB.gaps.map((g) => [g.target, g.buyers]) : GB);
ok("gaps: each name normalised once (tracker names once each, market names once each)", (() => { let n = 0; const r2 = { ...rules, norm: (t, c) => { n++; return rules.norm(t, c); } }; X.bxGaps({ market: GM, deals: GT, crm, any: true }, r2); return n === GT.length * 2 + GM.length; })());

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
