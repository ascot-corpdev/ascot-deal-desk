// The Kensho code shared by the valuation and league functions (supabase/functions/comps/: kensho.ts sign-in and
// requests, fetch.ts ticker lookup, store.ts saving, core.ts statement helpers), run under Deno against a fake Kensho
// API shaped like the real one, plus the CORS handling both functions carry. Nothing reaches Kensho or Supabase.
(globalThis as any).__LEAGUE_TEST__ = true;
(globalThis as any).__VALUATION_TEST__ = true;
const { Kensho, KenshoError } = await import(new URL("../../supabase/functions/comps/kensho.ts", import.meta.url).href);
const { resolveIds } = await import(new URL("../../supabase/functions/comps/fetch.ts", import.meta.url).href);
const { serviceKey, makeStore } = await import(new URL("../../supabase/functions/comps/store.ts", import.meta.url).href);
const { cleanTickers, equityOf, itemsOf, pick, num, PREM, NI, OPEX, NONINS } = await import(new URL("../../supabase/functions/comps/core.ts", import.meta.url).href);
const league = await import(new URL("../../supabase/functions/league/index.ts", import.meta.url).href);
const valuation = await import(new URL("../../supabase/functions/valuation/index.ts", import.meta.url).href);

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x?: unknown) => { if (c) pass++; else { fail++; console.log("FAIL " + n, JSON.stringify(x)); } };
const now = Date.parse("2026-11-05T12:00:00Z");
const li = (o: Record<string, number>) => Object.entries(o).map(([name, v]) => ({ name, value: String(v), sources: [] }));
const isQ = (end: string, items: Record<string, number>) => ({ period_end_date: end, num_months: 3, statements: [{ name: "Income Statement", line_items: li(items) }] });
// W. R. Berkley's reported Q3 2026 line items (public figures, as S&P's template names them)
const WRB_Q3 = isQ("2026-09-30", { "Premiums and Annuity Revenues": 3213604000, "Total Revenues - (Template Specific)": 3738811000, "Policy Benefits": 1998469000, "Total Operating Expenses - (Template Specific)": 3137995000, "Non-Insurance Activities Expenses": 124845000, "Net Income - (IS)": 446005000, "Net Income to Company": 448325000 });
const WRB_BAL = { period_end_date: "2026-09-30", num_months: 0, statements: [{ name: "Balance Sheet", line_items: li({ "Total Assets": 45675961000, "Total Liabilities - (Template Specific)": 36055288000, "Minority Interest, Total - (Template Specific)": 10460000, "Total Liabilities And Equity": 45675961000 }) }] };
const HSX_Q2 = isQ("2026-06-30", { "Net Premiums Earned": 1000000000, "Total Revenues": 1100000000, "Net Income - (IS)": 150000000 });
const HSX_BAL = { period_end_date: "2026-06-30", num_months: 0, statements: [{ name: "Balance Sheet", line_items: li({ "Total Equity": 3000000000 }) }] };

type Log = { url: string; method: string; body?: any; auth?: string | null; ua?: string | null };
function fakeKensho(opts: { expireFirst?: boolean; okta?: (body: URLSearchParams) => Promise<boolean> } = {}) {
  const log: Log[] = []; let tokenN = 0, expired = !!opts.expireFirst;
  const f = (async (input: string, init: any = {}) => {
    const url = String(input), method = init.method ?? "GET";
    const body = init.body instanceof URLSearchParams ? init.body : init.body ? JSON.parse(init.body) : undefined;
    log.push({ url, method, body, auth: init.headers?.Authorization ?? null, ua: init.headers?.["User-Agent"] ?? null });
    const J = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s });
    if (url === "https://kfinance.kensho.com/oauth2/refresh") return body?.refresh_token === "rt-good" ? J({ access_token: "at" + (++tokenN) }) : J({ error: "bad" }, 401);
    if (url === "https://kensho.okta.com/oauth2/default/v1/token") return (opts.okta && await opts.okta(body)) ? J({ access_token: "at" + (++tokenN) }) : J({ error: "bad" }, 401);
    if (!url.startsWith("https://kfinance.kensho.com/api/v1/")) return J({ error: "unknown host" }, 404);
    if (expired) { expired = false; return J({ error: "expired" }, 401); }
    const path = url.slice("https://kfinance.kensho.com/api/v1/".length);
    if (path === "ids") return J({ data: Object.fromEntries(body.identifiers.map((t: string) => [t, t === "WRB" ? { company_id: 254504, security_id: 1, trading_item_id: 2, company_name: "W. R. Berkley Corporation", ticker: "NYSE:WRB", country: "USA" } : t === "LSE:HSX" ? { company_id: 128346, security_id: 3, trading_item_id: 4, company_name: "Hiscox Ltd", ticker: "LSE:HSX", country: "BMU" } : { error: `No identification triple found for the provided identifier: ${t} of type: ticker` }])) });
    if (path === "statements/") return J({ results: Object.fromEntries(body.company_ids.map((c: number) => [String(c), { currency: "USD", periods: { FY2026Q3: WRB_Q3 } }])) });
    if (path === "earnings/128346") return J({ error: "no access" }, 403);
    return J({ error: "?" }, 404);
  }) as unknown as typeof fetch;
  return { f, log };
}

// --- statement helpers (used by the valuation function's maths)
const w = itemsOf(WRB_Q3 as any), wb = itemsOf(WRB_BAL as any);
ok("premiums, net income, operating and non-insurance expenses picked by S&P's names", pick(w, PREM) === 3213604000 && pick(w, NI) === 446005000 && pick(w, OPEX) === 3137995000 && pick(w, NONINS) === 124845000, [pick(w, PREM), pick(w, NI), pick(w, OPEX), pick(w, NONINS)]);
ok("other names for premiums and no match", pick(itemsOf(HSX_Q2 as any), PREM) === 1000000000 && pick(w, [/^Nothing like this$/]) === null);
ok("equity derived = assets - liabilities - minority interest", Math.round(equityOf(wb)! / 1e5) / 10 === 9610.2, equityOf(wb));
ok("equity: Total Equity used when reported", equityOf(itemsOf(HSX_BAL as any)) === 3000000000);
ok("equity: nothing to work from", equityOf(itemsOf({ period_end_date: "", num_months: 0, statements: [] } as any)) === null && equityOf(itemsOf(undefined)) === null);
ok("numbers: blanks and text are null", num(null) === null && num("") === null && num("abc") === null && num(undefined) === null && num("12.5") === 12.5 && num(0) === 0);
ok("items: the first value of a repeated name is kept", itemsOf({ period_end_date: "", num_months: 3, statements: [{ name: "A", line_items: [{ name: "X", value: "1" }] }, { name: "B", line_items: [{ name: "X", value: "2" }] }] } as any).get("X") === 1);
ok("ticker cleaning", JSON.stringify(cleanTickers([" wrb", "lse:hsx", "WRB"])) === '["WRB","LSE:HSX"]' && cleanTickers(["bad ticker"]) === null && cleanTickers([]) === null && cleanTickers("WRB") === null && cleanTickers(Array(26).fill(0).map((_, i) => "T" + i)) === null);

// --- Kensho client: refresh token
ok("configured with a refresh token or a key pair only", Kensho.configured({ refreshToken: "x" }) && Kensho.configured({ clientId: "c", privateKey: "p" }) && !Kensho.configured({ clientId: "c" }) && !Kensho.configured({}));
let k = fakeKensho();
let kc = new Kensho({ refreshToken: "rt-good" }, k.f, () => now);
const ids = await resolveIds(kc, ["WRB", "LSE:HSX", "NOPE"]);
ok("ids: found with Kensho's names", JSON.stringify(ids.found) === JSON.stringify([{ ticker: "WRB", companyId: 254504, name: "W. R. Berkley Corporation" }, { ticker: "LSE:HSX", companyId: 128346, name: "Hiscox Ltd" }]), ids.found);
ok("ids: unknown ticker reported, not fatal", ids.errors.NOPE?.startsWith("No identification triple") && Object.keys(ids.errors).length === 1, ids.errors);
ok("ids request body", JSON.stringify(k.log.find((l) => l.url.endsWith("/ids"))?.body) === JSON.stringify({ identifiers: ["WRB", "LSE:HSX", "NOPE"] }));
const st = await kc.call<any>("statements/", { company_ids: [254504], statement_type: "income_statement", period_type: "quarterly", num_periods: 5 });
ok("POST answered", st.results["254504"].periods.FY2026Q3.period_end_date === "2026-09-30");
let calls = k.log.map((l) => l.url.replace("https://kfinance.kensho.com", ""));
ok("one sign-in for both requests (token kept)", calls.filter((u) => u === "/oauth2/refresh").length === 1 && calls[0] === "/oauth2/refresh", calls);
ok("bearer token and user agent sent", k.log.filter((l) => l.url.includes("/api/v1/")).every((l) => l.auth === "Bearer at1" && /^ascot-deal-desk\/1/.test(l.ua || "")), k.log);
ok("GET without a body, POST with JSON", k.log.find((l) => l.url.endsWith("statements/"))?.method === "POST");
let err: any = null;
try { await kc.call("earnings/128346"); } catch (e) { err = e; }
ok("refused request: KenshoError with the status, not a sign-in problem", err instanceof KenshoError && err.status === 403 && err.auth === false && err.message.includes("earnings request failed (403)"), err?.message);
ok("token renewed after 45 minutes", await (async () => { const kk = fakeKensho(); let t = now; const c2 = new Kensho({ refreshToken: "rt-good" }, kk.f, () => t);
  await c2.call("ids", { identifiers: ["WRB"] }); t += 46 * 60_000; await c2.call("ids", { identifiers: ["WRB"] });
  return kk.log.filter((l) => l.url.endsWith("/oauth2/refresh")).length === 2; })());

// expired token: one retry with a fresh sign-in
k = fakeKensho({ expireFirst: true });
kc = new Kensho({ refreshToken: "rt-good" }, k.f, () => now);
const again = await resolveIds(kc, ["LSE:HSX"]);
ok("401 from Kensho: signs in again and succeeds", again.found.length === 1 && k.log.filter((l) => l.url.endsWith("/oauth2/refresh")).length === 2, k.log.map((l) => l.url));
// bad refresh token
k = fakeKensho();
err = null; try { await new Kensho({ refreshToken: "rt-bad" }, k.f, () => now).call("ids", { identifiers: ["WRB"] }); } catch (e) { err = e; }
ok("bad credentials: KenshoError marked as a sign-in problem", err instanceof KenshoError && err.auth === true && err.message.includes("Kensho sign-in failed (401)"), err?.message);

// key pair: a real RS256 signature, verified by the fake Okta
const kp = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
const pk8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", kp.privateKey));
let s = ""; for (const x of pk8) s += String.fromCharCode(x);
const pem = "-----BEGIN PRIVATE KEY-----\n" + btoa(s).match(/.{1,64}/g)!.join("\n") + "\n-----END PRIVATE KEY-----";
let seen: any = null;
k = fakeKensho({ okta: async (form) => {
  const a = form.get("client_assertion")!; const [h, p, sig] = a.split(".");
  const dec = (x: string) => Uint8Array.from(atob(x.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((x.length + 3) % 4)), (c) => c.charCodeAt(0));
  const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", kp.publicKey, dec(sig), new TextEncoder().encode(h + "." + p));
  seen = { valid, head: JSON.parse(new TextDecoder().decode(dec(h))), claims: JSON.parse(new TextDecoder().decode(dec(p))), scope: form.get("scope"), grant: form.get("grant_type"), type: form.get("client_assertion_type") };
  return valid;
} });
const viaKey = await resolveIds(new Kensho({ clientId: "cid-123", privateKey: pem, keyId: "kid-9" }, k.f, () => now), ["WRB"]);
ok("key pair: signed JWT accepted", viaKey.found.length === 1 && seen?.valid === true, seen);
ok("key pair: claims and form match Kensho's client", seen.head.alg === "RS256" && seen.head.kid === "kid-9" && seen.claims.aud === "https://kensho.okta.com/oauth2/default/v1/token" && seen.claims.sub === "cid-123" && seen.claims.iss === "cid-123" && seen.claims.exp - seen.claims.iat === 3600 && seen.claims.iat === Math.floor(now / 1000) && seen.scope === "kensho:app:kfinance" && seen.grant === "client_credentials" && seen.type === "urn:ietf:params:oauth:client-assertion-type:jwt-bearer", seen);
err = null; try { await new Kensho({ clientId: "c2", privateKey: "-----BEGIN RSA PRIVATE KEY-----\nAAAA\n-----END RSA PRIVATE KEY-----" }, k.f, () => now).call("ids", { identifiers: ["WRB"] }); } catch (e) { err = e; }
ok("PKCS#1 key: explains the conversion", !!err && String(err.message).includes("PKCS#8"), err?.message);
// the same key pair through a function that uses it (league), with "\n" written as two characters in the secret
k = fakeKensho({ okta: async () => true });
const lr = await league.handle(new Request("https://x/functions/v1/league", { method: "POST", body: JSON.stringify({ companies: ["NOPE"] }) }),
  { env: (n: string) => ({ KENSHO_CLIENT_ID: "cid-123", KENSHO_PRIVATE_KEY: pem.replace(/\n/g, "\\n"), KENSHO_KEY_ID: "kid-9" } as any)[n], fetch: k.f, whoIs: async () => "ceo", now: () => now });
ok("league function: key pair from a one-line secret signs in", lr.status === 200 && k.log.some((l) => l.url.includes("okta.com")), [lr.status, k.log.map((l) => l.url)]);

// --- saving to kensho_store
ok("service key: legacy name, else the first new secret key, else none", serviceKey((n: string) => ({ SUPABASE_SERVICE_ROLE_KEY: "legacy" } as any)[n]) === "legacy" && serviceKey((n: string) => ({ SUPABASE_SECRET_KEYS: '{"default":"sb_secret_x"}' } as any)[n]) === "sb_secret_x" && serviceKey((n: string) => ({ SUPABASE_SECRET_KEYS: "not json" } as any)[n]) === undefined && serviceKey(() => undefined) === undefined);
ok("store without a project address or key: not saved, nothing thrown", await makeStore(() => undefined)("league:3", { a: 1 }) === false);

// --- CORS in the two functions that use this code
const SITE = "https://corpdev.example.test";
for (const [name, m] of [["league", league], ["valuation", valuation]] as const) {
  ok(name + ": origin with path and slash", m.allowOrigin(SITE + "/deal-desk/", SITE) === SITE);
  ok(name + ": list of origins", m.allowOrigin("http://localhost:8080, " + SITE, SITE) === SITE && m.allowOrigin("http://localhost:8080, " + SITE, "http://localhost:8080") === "http://localhost:8080");
  ok(name + ": unset means any", m.allowOrigin(undefined, SITE) === "*" && m.allowOrigin("  ", SITE) === "*");
  ok(name + ": other origin gets the configured one (browser blocks it)", m.allowOrigin(SITE, "https://evil.example.test") === SITE);
  const pre = await m.handle(new Request(`https://x/functions/v1/${name}`, { method: "OPTIONS", headers: { Origin: SITE } }), { env: (n: string) => ({ ALLOWED_ORIGIN: SITE + "/deal-desk/" } as any)[n], fetch, whoIs: async () => "ceo" });
  ok(name + ": preflight answers with the site's origin", pre.status === 200 && pre.headers.get("Access-Control-Allow-Origin") === SITE && (pre.headers.get("Access-Control-Allow-Headers") || "").includes("apikey"));
  const boom = await m.handle(new Request(`https://x/functions/v1/${name}`, { method: "POST", headers: { Origin: SITE, Authorization: "Bearer u" }, body: "{}" }), { env: (n: string) => ({ ALLOWED_ORIGIN: SITE, KENSHO_REFRESH_TOKEN: "rt-good" } as any)[n], fetch, whoIs: async () => { throw new Error("SUPABASE_URL is not set"); } });
  const bb = await boom.json();
  ok(name + ": unexpected failure: 500 with CORS and the reason", boom.status === 500 && boom.headers.get("Access-Control-Allow-Origin") === SITE && bb.message.includes("SUPABASE_URL is not set"), bb);
}

console.log(`${pass} passed, ${fail} failed`); if (fail) Deno.exit(1);
