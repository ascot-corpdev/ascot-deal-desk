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
  { id: "b1", doc: { name: "Ann Lee", firm: "Marsh", lastContact: iso(now - 120 * DAY) } },
  { id: "b2", doc: { name: "Lou Medway", firm: "Aon", lastContact: iso(now - 10 * DAY) } },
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
ok("subject", dry.subject === "Deal desk weekly: 4 active deals, 1 overdue, 1 stalled", dry.subject);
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
ok("empty tracker", empty.subject === "Deal desk weekly: 0 active deals, nothing overdue or stalled", empty.subject);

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

await Deno.writeTextFile(new URL("../out/digest_preview.html", import.meta.url), dry.html);
console.log(`${pass} passed, ${fail} failed`); if (fail) Deno.exit(1);
