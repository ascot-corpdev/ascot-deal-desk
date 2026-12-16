// Runs the real supabase/functions/digest code under Deno with a fake database and a fake Resend.
(globalThis as any).__DIGEST_TEST__ = true;
const { handle } = await import(new URL("../../supabase/functions/digest/index.ts", import.meta.url).href);
const { buildDigest } = await import(new URL("../../supabase/functions/digest/core.ts", import.meta.url).href);

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x?: unknown) => { if (c) pass++; else { fail++; console.log("FAIL " + n, JSON.stringify(x)); } };
const DAY = 86_400_000, now = Date.parse("2026-11-09T07:17:00Z"), iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

const deals = [
  { id: "d1", doc: { codename: "Harbor", stage: "LOI", nextStep: "Send LOI", nextStepDate: iso(now - 3 * DAY), updatedAt: now - 2 * DAY, ev: 300 } },
  { id: "d2", doc: { codename: "Quay", stage: "IOI", nextStep: "Mgmt call", nextStepDate: iso(now + 2 * DAY), updatedAt: now - 1 * DAY, ev: 6.5 } },
  { id: "d3", doc: { codename: "Pier", stage: "Screening", updatedAt: now - 45 * DAY, createdAt: now - 60 * DAY, ev: 20 } },
  { id: "d4", doc: { codename: "Jetty", stage: "Diligence", updatedAt: now - 45 * DAY, ev: 100 } },        // quiet record but a recent note
  { id: "d5", doc: { codename: "Ember", stage: "Dead", updatedAt: now - 90 * DAY } },
  { id: "d6", doc: { codename: "Cove", stage: "Signed", nextStepDate: iso(now - 30 * DAY), updatedAt: now - 90 * DAY } },  // Signed = Closed: not active
];
const bankers = [
  { id: "b1", doc: { name: "Ann Lee", firm: "Ashgrove", lastContact: iso(now - 120 * DAY) } },
  { id: "b2", doc: { name: "Lou Medway", firm: "Acorn", lastContact: iso(now - 10 * DAY) } },
  { id: "b3", doc: { name: "Cy <Dee>", firm: "", lastContact: "" } },
];
const notes = [{ id: "n1", doc: { dealId: "d4", text: "QoE call", createdAt: now - 3 * DAY } }];
const history = [
  { tbl: "deals", record_id: "d1", op: "update", changes: { stage: { from: "IOI", to: "LOI" } }, changed_at: new Date(now - 2 * DAY).toISOString() },
  { tbl: "deals", record_id: "d1", op: "update", changes: { stage: { from: "IOI", to: "LOI" } }, changed_at: new Date(now - 20 * DAY).toISOString() },
  { tbl: "deals", record_id: "dz", op: "delete", changes: { doc: { codename: "Zulu" } }, changed_at: new Date(now - 1 * DAY).toISOString() },
];

// A stand-in for PostgREST as Supabase runs it: at most 1,000 rows a request whatever limit() asks, order() on several
// columns with ties in no particular order (shuffled), and the filters the digest uses (gte, or with and(), quoted
// values). A fake kinder than the real thing would hide a digest built from the first 1,000 rows.
const MAX_ROWS = 1000;
const STAMP = (i: number) => new Date(Date.UTC(2026, 9, 1) + i * 1000).toISOString();
function fakeDb(opts: { noHistory?: boolean; failDeals?: boolean; tables?: Record<string, any[]>; fail?: (t: string, page: number) => boolean; reads?: string[] } = {}) {
  const src: Record<string, any[]> = opts.tables ?? { deals, bankers, notes, history };
  // rows as stored: every table row has updated_at (history has its own id and changed_at)
  const tables: Record<string, any[]> = Object.fromEntries(Object.entries(src).map(([t, rows]) => [t, rows.map((r, i) => t === "history" ? { id: r.id ?? i + 1, ...r } : { updated_at: STAMP(i), ...r })]));
  const pages: Record<string, number> = {};
  let seed = 11; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const cmp = (a: any, b: any) => typeof a === "number" && !isNaN(+b) ? a - +b : String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
  const unq = (v: string) => /^".*"$/.test(v) ? v.slice(1, -1).replace(/\\(.)/g, "$1") : v;
  function split(s: string) { const out: string[] = []; let d = 0, q = false, cur = "";
    for (let i = 0; i < s.length; i++) { const ch = s[i];
      if (q) { cur += ch; if (ch === "\\") cur += s[++i] ?? ""; else if (ch === '"') q = false; continue; }
      if (ch === '"') { q = true; cur += ch; continue; } if (ch === "(") d++; if (ch === ")") d--;
      if (ch === "," && !d) { out.push(cur); cur = ""; continue; } cur += ch; }
    if (cur) out.push(cur); return out; }
  function cond(s: string): (r: any) => boolean {
    const g = /^(and|or)\((.*)\)$/s.exec(s);
    if (g) { const parts = split(g[2]).map(cond); return g[1] === "and" ? (r) => parts.every((f) => f(r)) : (r) => parts.some((f) => f(r)); }
    const m = /^(\w+)\.(eq|gt|gte|lt|lte)\.(.*)$/s.exec(s); if (!m) throw new Error("fake: can't read " + s);
    const v = unq(m[3]); return (r) => { const k = cmp(r[m[1]], v); return m[2] === "eq" ? k === 0 : m[2] === "gt" ? k > 0 : m[2] === "gte" ? k >= 0 : m[2] === "lt" ? k < 0 : k <= 0; };
  }
  return { from(t: string) {
    const conds: ((r: any) => boolean)[] = [], ord: [string, boolean][] = []; let lim = Infinity;
    const q: any = {
      select() { return q; }, gte(c: string, v: string) { conds.push(cond(`${c}.gte.${v}`)); return q; },
      or(s: string) { conds.push(cond(`or(${s})`)); return q; },
      order(c: string, o?: { ascending?: boolean }) { ord.push([c, o?.ascending !== false]); return q; }, limit(n: number) { lim = n; return q; },
      then(res: any) {
        pages[t] = (pages[t] ?? 0) + 1; opts.reads?.push(t);
        if (t === "history" && opts.noHistory) return res({ data: null, error: { code: "PGRST205", message: "Could not find the table 'public.history' in the schema cache" } });
        if (t === "deals" && opts.failDeals) return res({ data: null, error: { message: "boom" } });
        if (opts.fail?.(t, pages[t])) return res({ data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } });
        const salt = new Map<any, number>();
        const rows = tables[t].filter((r) => conds.every((f) => f(r))).sort((a, b) => { for (const [c, asc] of ord) { const k = cmp(a[c], b[c]); if (k) return asc ? k : -k; }
          if (!salt.has(a)) salt.set(a, rnd()); if (!salt.has(b)) salt.set(b, rnd()); return salt.get(a)! - salt.get(b)!; });
        return res({ data: rows.slice(0, Math.min(lim, MAX_ROWS)), error: null });
      } };
    return q;
  } } as any;
}
const SECRET = "s3cret-s3cret-s3cret-s3cret";
const env = (extra: Record<string, string> = {}) => (k: string) => ({ DIGEST_SECRET: SECRET, RESEND_API_KEY: "re_test", DIGEST_FROM: "Deal desk <dd@ascot.test>", DIGEST_TO: "ceo@ascot.test, cd1@ascot.test", SITE_URL: "https://ascot-corpdev.github.io/ascot-deal-desk/", ...extra } as Record<string, string>)[k];
const req = (headers: Record<string, string> = { "x-digest-secret": SECRET }, url = "https://x/functions/v1/digest", method = "POST") => new Request(url, { method, headers });
let sent: any[] = [];
const fakeFetch = (async (url: string, init: any) => { sent.push({ url, body: JSON.parse(init.body), auth: init.headers.Authorization }); return new Response("{\"id\":\"e1\"}", { status: 200 }); }) as any;

// auth
ok("GET refused", (await handle(req({}, undefined, "GET"), { env: env(), fetch: fakeFetch, db: fakeDb(), now: () => now })).status === 405);
ok("no secret header refused", (await handle(req({}), { env: env(), fetch: fakeFetch, db: fakeDb(), now: () => now })).status === 401);
ok("wrong secret refused", (await handle(req({ "x-digest-secret": SECRET + "x" }), { env: env(), fetch: fakeFetch, db: fakeDb(), now: () => now })).status === 401);
ok("short DIGEST_SECRET refused", (await handle(req(), { env: env({ DIGEST_SECRET: "short" }), fetch: fakeFetch, db: fakeDb(), now: () => now })).status === 500);
ok("nothing sent so far", sent.length === 0);

// dry run
const dry = await (await handle(req(undefined, "https://x/functions/v1/digest?dry=1"), { env: env(), fetch: fakeFetch, db: fakeDb(), now: () => now })).json();
ok("dry run returns digest without sending", dry.dryRun === true && sent.length === 0);
ok("counts", JSON.stringify(dry.counts) === JSON.stringify({ active: 4, overdue: 1, stalled: 1, dueThisWeek: 1, coldBankers: 2, changes: 1 }), dry.counts);
ok("subject", dry.subject === "Deal desk weekly: 4 active deals, 1 overdue, 1 inactive", dry.subject);
ok("text lists items with links", dry.text.includes("- Harbor: Send LOI (due 6 Nov, LOI) https://ascot-corpdev.github.io/ascot-deal-desk/#deal/d1") && dry.text.includes("- Pier (Screening): quiet for 45 days") && dry.text.includes("- 11 Nov: Quay, Mgmt call") && dry.text.includes("Harbor moved IOI to LOI".replace("IOI to LOI","LOI to LOI")) === false, dry.text);
ok("IOI shown as LOI; same-stage alias move not listed", !dry.text.includes("moved LOI to LOI") && !dry.text.includes("IOI"), dry.text);
ok("deleted deal named from history", dry.text.includes("- Zulu deleted"));
ok("Jetty not stalled thanks to a recent note", !dry.text.includes("Jetty (Diligence): quiet"));
ok("Signed counts as closed (not overdue)", !dry.text.includes("Cove"));
ok("html escapes names", dry.html.includes("Cy &lt;Dee&gt;") && !dry.html.includes("Cy <Dee>"));
ok("no em dashes", !dry.text.includes("—") && !dry.html.includes("—"));

// send
const r = await handle(req(), { env: env(), fetch: fakeFetch, db: fakeDb(), now: () => now });
const body = await r.json();
ok("send ok", r.status === 200 && body.sent === true && body.recipients === 2, body);
ok("Resend call", sent.length === 1 && sent[0].url === "https://api.resend.com/emails" && sent[0].auth === "Bearer re_test" && JSON.stringify(sent[0].body.to) === '["ceo@ascot.test","cd1@ascot.test"]' && sent[0].body.from === "Deal desk <dd@ascot.test>" && !!sent[0].body.html && !!sent[0].body.text, sent[0]);

// without history table, the section is dropped and the rest still sends
sent = [];
const nh = await (await handle(req(undefined, "https://x/?dry=1"), { env: env(), fetch: fakeFetch, db: fakeDb({ noHistory: true }), now: () => now })).json();
ok("no history: section omitted", !nh.text.includes("What changed") && nh.counts.changes === 0);
// errors
ok("db error reported", (await handle(req(), { env: env(), fetch: fakeFetch, db: fakeDb({ failDeals: true }), now: () => now })).status === 500);
ok("missing mail settings reported", (await handle(req(), { env: env({ DIGEST_TO: "" }), fetch: fakeFetch, db: fakeDb(), now: () => now })).status === 500);
const badFetch = (async () => new Response("domain not verified", { status: 403 })) as any;
const br = await handle(req(), { env: env(), fetch: badFetch, db: fakeDb(), now: () => now });
ok("Resend failure surfaced", br.status === 502 && (await br.json()).error.includes("domain not verified"));
// empty tracker
const empty = buildDigest({ deals: [], bankers: [], notes: [], history: [], now });
ok("empty tracker", empty.subject === "Deal desk weekly: 0 active deals, nothing overdue or inactive", empty.subject);

// ---- every row, past Supabase's 1,000-row cap (the owner's acceptance test, for the digest)
// 2,300 notes: 1,200 stamped with one time (a bulk import) across the first page boundary; the only recent note on a
// quiet deal is the oldest row of all. 1,000 bankers before the one cold banker. 800 history rows in the week, a
// deal's move the oldest of them, 30 rows sharing its time.
{
  const bigDeals = [{ id: "e1", doc: { codename: "Tern", stage: "LOI", updatedAt: now - 60 * DAY } }, { id: "e2", doc: { codename: "Pike", stage: "Screening", updatedAt: now - 60 * DAY } }];
  const bigNotes: any[] = [{ id: "n0", doc: { dealId: "e1", kind: "Call", text: "Sponsor call", createdAt: now - 3 * DAY } }];
  for (let i = 0; i < 2300; i++) bigNotes.push({ id: "m" + String(i).padStart(4, "0"), doc: { dealId: "elsewhere", kind: "Update", text: "Routine " + i, createdAt: now - 40 * DAY }, ...(i < 1200 ? { updated_at: STAMP(5000) } : {}) });
  const bigBankers: any[] = []; for (let i = 0; i < 1000; i++) bigBankers.push({ id: "k" + i, doc: { name: "Banker " + i, firm: "Example Advisory", lastContact: iso(now - 5 * DAY) } });
  bigBankers.push({ id: "kz", doc: { name: "Zed Cold", firm: "Sample Partners", lastContact: iso(now - 200 * DAY) } });
  const t = (h: number) => new Date(now - 6 * DAY + h * 60_000).toISOString();
  const bigHist: any[] = []; for (let i = 0; i < 30; i++) bigHist.push({ id: 10 + i, tbl: "deals", record_id: "e2", op: i ? "update" : "update", changes: i ? { nextStep: { from: "a", to: "b" } } : { stage: { from: "Screening", to: "LOI" } }, changed_at: t(0) });
  for (let i = 0; i < 770; i++) bigHist.push({ id: 100 + i, tbl: "bankers", record_id: "k" + i, op: "update", changes: { context: { from: "", to: "x" } }, changed_at: t(10 + i) });
  const tables = { deals: bigDeals, bankers: bigBankers, notes: bigNotes, history: bigHist };
  const reads: string[] = [];
  const big = await (await handle(req(undefined, "https://x/?dry=1"), { env: env(), fetch: fakeFetch, db: fakeDb({ tables, reads }), now: () => now })).json();
  ok("2,301 notes: the quiet deal's only recent note is the oldest row, and it still counts (Tern not stalled; Pike is)", big.counts.stalled === 1 && big.text.includes("Pike (Screening): quiet") && !big.text.includes("Tern (LOI): quiet"), big.counts);
  ok("1,001 bankers: the cold one after the first 1,000 is found", big.counts.coldBankers === 1 && big.text.includes("Zed Cold"), big.counts);
  ok("800 history rows: the deal's move, the oldest of them, is in What changed", big.counts.changes === 1 && big.text.includes("Pike moved Screening to LOI"), big.text);
  ok("read in pages: notes 3 (two full and a short one), bankers 2, history 2 (800 rows, then an empty page)", reads.filter((r) => r === "notes").length === 3 && reads.filter((r) => r === "bankers").length === 2 && reads.filter((r) => r === "history").length === 2, reads);

  sent = [];
  const failed = await handle(req(), { env: env(), fetch: fakeFetch, db: fakeDb({ tables, fail: (tb, page) => tb === "notes" && page === 2 }), now: () => now });
  const fb = await failed.json();
  ok("a failed second page of notes: no email, a loud error naming it", failed.status === 500 && sent.length === 0 && /notes \(page 2\)/.test(fb.error), fb);
  const hfail = await handle(req(), { env: env(), fetch: fakeFetch, db: fakeDb({ tables, fail: (tb) => tb === "history" }), now: () => now });
  ok("history failing for a reason other than a missing table: no email", hfail.status === 500 && sent.length === 0, await hfail.json());
  const lower = await (await handle(req(undefined, "https://x/?dry=1"), { env: env(), fetch: fakeFetch, db: (() => { const d = fakeDb({ tables }); return d; })(), now: () => now })).json();
  ok("the same digest again (ties shuffled differently): same counts", JSON.stringify(lower.counts) === JSON.stringify(big.counts));
}

// ---- The deal activity clock (the owner's acceptance test, for the digest). Made-up deals only.
// A deal last updated 40 days ago with an opportunity alert recorded yesterday is stalled; so is one whose only recent
// note is a CEO question. A substantive note, or Corp Dev's answer, clears it. A deal whose last write was
// administrative (activityAt older than updatedAt, as the page stores it) is stalled by its activityAt.
{
  const D40 = now - 40 * DAY;
  const deals = [
    { id: "a1", codename: "Lumen", stage: "LOI", updatedAt: D40 },                                 // alert yesterday
    { id: "a2", codename: "Summit", stage: "Screening", updatedAt: D40 },                          // alert, then a call
    { id: "a3", codename: "Cedar", stage: "Diligence", updatedAt: D40 },                           // a CEO question only
    { id: "a4", codename: "Wren", stage: "NDA signed", updatedAt: D40 },                           // question answered
    { id: "a5", codename: "Ibis", stage: "LOI", updatedAt: now - 1 * DAY, activityAt: D40 },       // Later on Look again, say
    { id: "a6", codename: "Heron", stage: "LOI", updatedAt: now - 2 * DAY },                       // edited two days ago
    { id: "a7", codename: "Osprey", stage: "Screening", updatedAt: D40, activityAt: now - 3 * DAY }, // odd but possible: activityAt wins
    { id: "a8", codename: "Kite", stage: "LOI", updatedAt: now - 1 * DAY, activityAt: D40, introducedBy: "b1" }, // only Introduced by recorded yesterday
  ];
  const notes = [
    { id: "x1", dealId: "a1", kind: "Alert", text: "New opportunity alert sent to 3 people", to: ["a@example.test"], count: 3, createdAt: now - 1 * DAY },
    { id: "x2", dealId: "a2", kind: "Alert", text: "New opportunity alert sent to 2 people", createdAt: now - 1 * DAY },
    { id: "x3", dealId: "a2", kind: "Call", text: "Management call", createdAt: now - 2 * DAY },
    { id: "x4", dealId: "a3", kind: "Question", text: "Where are we on this?", createdAt: now - 1 * DAY },
    { id: "x5", dealId: "a4", kind: "Question", text: "Any news?", createdAt: now - 3 * DAY },
    { id: "x6", dealId: "a4", kind: "Answer", replyTo: "x5", text: "Call booked for Friday.", createdAt: now - 2 * DAY },
    { id: "x7", dealId: "a4", kind: "Question", replyTo: "x5", text: "Thanks, and the price?", createdAt: now - 1 * DAY },
  ];
  const g = buildDigest({ deals, bankers: [], notes, history: [], now });
  const quiet = (n: string) => new RegExp(`- ${n} \\([^)]*\\): quiet for \\d+ days`).test(g.text);
  ok("activity: an alert yesterday doesn't clear a deal last updated 40 days ago (Lumen stalled, quiet for 40 days)", quiet("Lumen") && g.text.includes("- Lumen (LOI): quiet for 40 days"), g.text);
  ok("activity: a substantive note clears it (Summit, a call two days ago)", !quiet("Summit"));
  ok("activity: a CEO question isn't activity (Cedar stalled)", quiet("Cedar"));
  ok("activity: Corp Dev's answer is (Wren not stalled; the CEO's follow-up after it changes nothing)", !quiet("Wren"));
  ok("activity: an administrative write doesn't clear it (Ibis stalled by its activityAt)", quiet("Ibis") && g.text.includes("- Ibis (LOI): quiet for 40 days"));
  ok("activity: a genuine edit does (Heron); a stored activityAt newer than updatedAt counts (Osprey)", !quiet("Heron") && !quiet("Osprey"));
  ok("activity: recording who introduced the deal is bookkeeping (Kite stalled by its activityAt)", quiet("Kite"));
  ok("activity: counts and section title", g.counts.stalled === 4 && g.text.includes("Inactive: no deal update or team note in 30 days, or set Inactive by hand") && !/stalled/i.test(g.text + g.html + g.subject), g.counts);
  // Activity status set by hand: wins over the rule both ways; automatic (or anything else stored) falls back to it.
  // Choosing it is bookkeeping, like Introduced by: the page stores the old activity time, so the clock doesn't move.
  const hand = [
    { id: "h1", codename: "Finch", stage: "LOI", updatedAt: now - 1 * DAY, activityStatus: "inactive" },              // recent, set Inactive
    { id: "h2", codename: "Crane", stage: "Diligence", updatedAt: D40, activityStatus: "active" },                    // 40 days quiet, set Active
    { id: "h3", codename: "Egret", stage: "Screening", updatedAt: D40, activityStatus: "" },                          // automatic: quiet
    { id: "h4", codename: "Plover", stage: "LOI", updatedAt: now - 1 * DAY, activityAt: D40, activityStatus: "active" }, // set Active yesterday (bookkeeping)
    { id: "h5", codename: "Snipe", stage: "Closed", updatedAt: now - 1 * DAY, activityStatus: "inactive" },           // outside the pipeline: neither
    ...["Inactive", "INACTIVE", " inactive", "active ", 1, true, null, ["inactive"], { v: "inactive" }, "<b>x</b>"].map((v, i) => ({ id: "o" + i, codename: "Odd" + i, stage: "LOI", updatedAt: now - 1 * DAY, activityStatus: v })),
  ];
  const hg = buildDigest({ deals: hand as any, bankers: [], notes: [], history: [], now });
  const hq = (n: string) => new RegExp(`- ${n} \\(`).test(hg.text);
  ok("status: set Inactive by hand wins over recent activity (Finch listed, worded as set by hand)", hq("Finch") && hg.text.includes("- Finch (LOI): set Inactive by hand"), hg.text);
  ok("status: set Active by hand wins over 40 quiet days (Crane not listed)", !hq("Crane"));
  ok("status: automatic falls back to the rule (Egret, quiet for 40 days)", hg.text.includes("- Egret (Screening): quiet for 40 days"));
  ok("status: choosing Active is bookkeeping, and Active wins (Plover not listed); set back to automatic it is quiet by its activityAt", !hq("Plover")
    && buildDigest({ deals: [{ id: "h4", codename: "Plover", stage: "LOI", updatedAt: now - 1 * DAY, activityAt: D40, activityStatus: "" }], bankers: [], notes: [], history: [], now }).text.includes("- Plover (LOI): quiet for 40 days"));
  ok("status: a deal outside the active pipeline is never inactive (Snipe, Closed)", !hq("Snipe"));
  ok("status: any other stored value is automatic (recent, so none of the odd ones listed)", hg.counts.stalled === 2 && [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].every((i) => !hq("Odd" + i)), hg.counts);
  ok("status: the hostile value never reaches the email", !hg.html.includes("<b>x</b>"));
  const noAlerts = buildDigest({ deals, bankers: [], notes: notes.filter((n) => n.kind !== "Alert"), history: [], now });
  ok("activity: the same digest without the Alert notes (what the CEO login can read)", noAlerts.text === g.text && JSON.stringify(noAlerts.counts) === JSON.stringify(g.counts));
  ok("activity: nothing about the alert's recipients reaches the digest", !g.text.includes("a@example.test") && !g.html.includes("a@example.test") && !/alert/i.test(g.text));

  // the 30-day boundary, in elapsed time: either side of UTC midnight, 29, 30 and 31 days, and a millisecond either side of 30
  for (const at of [Date.parse("2026-11-09T23:59:00Z"), Date.parse("2026-11-10T00:01:00Z"), Date.parse("2026-11-10T12:00:00Z")]) {
    const b = (ago: number) => buildDigest({ deals: [{ id: "z", codename: "Pier", stage: "Screening", updatedAt: at - ago }], bankers: [], notes: [], history: [], now: at }).counts.stalled;
    ok(`activity: boundary at ${new Date(at).toISOString()}: 29 days not stalled, 30 and 31 stalled, 30 days less 1 ms not`, b(29 * DAY) === 0 && b(30 * DAY) === 1 && b(31 * DAY) === 1 && b(30 * DAY - 1) === 0 && b(30 * DAY + 1) === 1);
  }
}

// ---- The page's copy of the rule (web/index.html, between "activity-rule-begin" and "activity-rule-end") gives the
// same answers as the digest's, on the same made-up trackers, with and without Alert notes in memory.
{
  const core = await import(new URL("../../supabase/functions/digest/core.ts", import.meta.url).href);
  const PAGE_SRC = await Deno.readTextFile(new URL("../../web/index.html", import.meta.url));
  const pb = PAGE_SRC.indexOf("// activity-rule-begin"), pe = PAGE_SRC.indexOf("// activity-rule-end");
  ok("rule: the page marks its block", pb > 0 && pe > pb);
  const page: any = new Function(PAGE_SRC.slice(pb, pe) + "\nreturn {noteIsActivity, actNotesByDeal, dealActivityAt, stalledAt, STALL_DAYS, DAY_MS, ACT_QUIET_KINDS, ACT_STATUSES, actStatusOf, inactiveAt};")();
  const adm = /const ACT_ADMIN_FIELDS=(\[[^\]]*\]);/.exec(PAGE_SRC);
  ok("rule: the page's bookkeeping fields (not activity) are the digest's mirror, Introduced by and Activity status included", !!adm && JSON.stringify(JSON.parse(adm[1])) === JSON.stringify(core.ACT_ADMIN_FIELDS) && core.ACT_ADMIN_FIELDS.includes("introducedBy") && core.ACT_ADMIN_FIELDS.includes("activityStatus") && core.ACT_ADMIN_FIELDS.includes("notForReview"), [adm && adm[1], core.ACT_ADMIN_FIELDS]);
  ok("rule: the same hand-set statuses", JSON.stringify(page.ACT_STATUSES) === JSON.stringify(core.ACT_STATUSES) && JSON.stringify(core.ACT_STATUSES) === '["active","inactive"]');
  const CORE_SRC = await Deno.readTextFile(new URL("../../supabase/functions/digest/core.ts", import.meta.url));
  const squash = (t: string) => t.replace(/: [A-Za-z |<>\[\],]+(?=[),=])/g, "").replace(/\s+/g, "").replace(/\((\w+)\)=>/g, "$1=>");
  const pageOv = /const actStatusOf[^\n]*\nconst inactiveAt[^\n]*/.exec(PAGE_SRC.slice(pb, pe)), coreOv = /export const actStatusOf[^\n]*\nexport const inactiveAt[^\n]*/.exec(CORE_SRC);
  ok("rule: the two copies of the override are written the same", !!pageOv && !!coreOv && squash(pageOv[0]) === squash(coreOv[0].replace(/export /g, "")), [pageOv && squash(pageOv[0]), coreOv && squash(coreOv[0].replace(/export /g, ""))]);
  ok("rule: the same threshold and quiet kinds", page.STALL_DAYS === 30 && page.DAY_MS === DAY && JSON.stringify(page.ACT_QUIET_KINDS) === JSON.stringify(core.ACT_QUIET_KINDS));
  const KINDS = ["Update", "Call", "Email", "Meeting", "Diligence", "Board / IC", "Decision", "Answer", "Question", "Alert", undefined, "", "Something else"];
  ok("rule: every note kind classified the same", KINDS.every((k) => page.noteIsActivity({ kind: k }) === core.noteIsActivity({ id: "n", kind: k })));
  // stored rows can hold a kind that isn't a string (an old import, a hand edit): both copies read it as text
  const ODD = [["Question"], ["Alert"], 0, 1, null, true, { k: "Question" }, ["Update"]];
  ok("rule: a kind that isn't a string is classified the same by both copies (as its text)", ODD.every((k) => page.noteIsActivity({ kind: k }) === core.noteIsActivity({ id: "n", kind: k as any }))
    && !page.noteIsActivity({ kind: ["Question"] }) && !page.noteIsActivity({ kind: ["Alert"] }), ODD.map((k) => [k, page.noteIsActivity({ kind: k }), core.noteIsActivity({ id: "n", kind: k as any })]));
  ok("rule: the two copies of noteIsActivity are written the same", /ACT_QUIET_KINDS\.includes\(String\(n\.kind \?\? ""\)\)/.test(PAGE_SRC.slice(pb, pe)));
  ok("rule: activity kinds", ["Update", "Call", "Email", "Meeting", "Diligence", "Board / IC", "Decision", "Answer"].every((k) => core.noteIsActivity({ id: "n", kind: k })) && !core.noteIsActivity({ id: "n", kind: "Question" }) && !core.noteIsActivity({ id: "n", kind: "Alert" }));
  // a made-up tracker with every shape the stored rows take: old rows, odd values, notes on bankers, notes without a deal
  let sd = 5; const rnd = () => { sd = (sd * 1103515245 + 12345) % 2147483648; return sd / 2147483648; };
  const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
  const STAGES = ["Screening", "NDA signed", "LOI", "IOI", "Diligence", "Closed", "Dead", "On hold"];
  const deals: any[] = [], notes: any[] = [];
  for (let i = 0; i < 200; i++) {
    const d: any = { id: "t" + i, codename: "Tern " + i, stage: pick(STAGES) };
    const r = rnd(); if (r < 0.85) d.updatedAt = now - Math.floor(rnd() * 70 * DAY);
    if (rnd() < 0.3) d.activityAt = now - Math.floor(rnd() * 70 * DAY);
    if (rnd() < 0.5) d.createdAt = now - Math.floor(rnd() * 90 * DAY); else if (rnd() < 0.2) d.createdAt = 1700000000;   // seconds: ignored
    if (rnd() < 0.05) d.updatedAt = "not a time"; if (rnd() < 0.05) d.activityAt = null;
    const st = rnd(); if (st < 0.1) d.activityStatus = "active"; else if (st < 0.2) d.activityStatus = "inactive"; else if (st < 0.25) d.activityStatus = ""; else if (st < 0.3) d.activityStatus = pick(["Inactive", "ACTIVE", 1, null, ["inactive"], { s: "active" }, " inactive"]);
    deals.push(d);
    for (let j = Math.floor(rnd() * 5); j > 0; j--) notes.push({ id: `m${i}-${j}`, dealId: rnd() < 0.95 ? d.id : "", bankerId: rnd() < 0.1 ? "b1" : undefined, kind: pick(KINDS), createdAt: rnd() < 0.95 ? now - Math.floor(rnd() * 70 * DAY) : undefined });
  }
  const ceoNotes = notes.filter((n) => n.kind !== "Alert");
  const pm = page.actNotesByDeal(notes), cm = core.actNotesByDeal(notes), pmC = page.actNotesByDeal(ceoNotes), cmC = core.actNotesByDeal(ceoNotes);
  const pa = (m: Map<string, number>, d: any) => page.dealActivityAt(d, m.get(d.id) ?? 0), ca = (m: Map<string, number>, d: any) => core.dealActivityAt(d, m.get(d.id) ?? 0);
  const diff = deals.filter((d) => pa(pm, d) !== ca(cm, d)).map((d) => d.id);
  ok("rule: the same last activity for all 200 deals", diff.length === 0, diff);
  ok("rule: the same with and without Alert notes (Corp Dev's page and the CEO's)", deals.every((d) => pa(pm, d) === pa(pmC, d) && ca(cm, d) === ca(cmC, d)));
  const nows = [now, now + 12 * 3600e3, Date.parse("2026-11-10T00:00:00Z"), Date.parse("2026-11-09T23:59:59.999Z")];
  ok("rule: the same stalled answers at four moments", nows.every((t) => deals.every((d) => page.stalledAt(pa(pm, d), t) === core.stalledAt(ca(cm, d), t))));
  ok("rule: the same inactive answers at four moments, hand-set and odd statuses included", nows.every((t) => deals.every((d) => page.inactiveAt(d, pa(pm, d), t) === core.inactiveAt(d, ca(cm, d), t))));
  ok("rule: both ways of setting it by hand and the fallback are in the made-up tracker", ["active", "inactive", ""].every((v) => deals.some((d) => page.actStatusOf(d) === v)) && deals.filter((d) => "activityStatus" in d && !["", "active", "inactive"].includes(d.activityStatus)).length >= 3 && deals.every((d) => page.actStatusOf(d) === core.actStatusOf(d)));
  const viaDigest = buildDigest({ deals, bankers: [], notes, history: [], now }).counts.stalled;
  const ACTIVE = ["Screening", "NDA signed", "LOI", "IOI", "Diligence"];
  const viaPage = deals.filter((d) => ACTIVE.includes(d.stage) && page.inactiveAt(d, pa(pm, d), now)).length;
  ok("rule: the digest's stalled count is the page rule's", viaDigest === viaPage && viaDigest > 10, { viaDigest, viaPage });
}

await Deno.writeTextFile(new URL("../out/digest_preview.html", import.meta.url), dry.html);
console.log(`${pass} passed, ${fail} failed`); if (fail) Deno.exit(1);
