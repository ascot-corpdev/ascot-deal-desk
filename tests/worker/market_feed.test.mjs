// "Other active deals in the market": the Worker's /market-feed route (worker/index.js), run under Node with stand-ins
// for Cloudflare Access and for Business Insurance's public feed. Only a valid Access sign-in gets an answer (no sign-in
// means 403 and nothing fetched); the feed is read server side with no cookies or tokens passed on; titles and
// summaries come back as plain text; only http(s) links on businessinsurance.com are kept; a malformed feed, an error
// and a timeout each give a plain error; a good answer is kept for 30 minutes. Every headline here is made up.
import { createWorker, decodeEntities, feedLink, parseMarketFeed, plainText, MARKET_FEED } from "../../worker/index.js";

let pass = 0, fail = 0;
const ok = (name, cond, detail) => { if (cond) pass++; else { fail++; console.log("FAIL " + name, JSON.stringify(detail)); } };

// ---- a made-up Access team, as in signon.test.mjs
const TEAM = "team.example.test", AUD = "aud-dealdesk-made-up", NOW = Date.parse("2026-12-15T12:00:00Z");
const b64u = (b) => Buffer.from(typeof b === "string" ? b : new Uint8Array(b)).toString("base64url");
const pair = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
const clock = { now: NOW };
async function token(claims = {}) {
  const s = Math.floor(clock.now / 1000);
  const head = b64u(JSON.stringify({ alg: "RS256", kid: "kid-1", typ: "JWT" })) + "." + b64u(JSON.stringify({ aud: [AUD], email: "jane@example.test", exp: s + 7200, iat: s, nbf: s, iss: `https://${TEAM}`, ...claims }));
  return head + "." + b64u(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", pair.privateKey, new TextEncoder().encode(head)));
}

// ---- the feed as Business Insurance publishes it (RSS 2.0), made-up headlines
const item = (o) => `<item><title>${o.title}</title><link>${o.link}</link><pubDate>${o.date || "Mon, 14 Dec 2026 15:04:00 +0000"}</pubDate><description>${o.desc ?? "A short summary."}</description><guid>${o.link}</guid></item>`;
const rss = (items) => `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>Mergers &amp; Acquisitions</title><link>https://www.businessinsurance.com/</link>${items.join("\n")}</channel></rss>\n`;
const GOOD = rss([
  item({ title: "Example Brokerage acquires Sample Agency", link: "https://www.businessinsurance.com/example-brokerage-acquires-sample-agency/", date: "Mon, 14 Dec 2026 15:04:00 +0000", desc: "<![CDATA[<p>Example Brokerage said it has <b>acquired</b> Sample Agency.</p>]]>" }),
  item({ title: "<![CDATA[Linden Specialty &amp; Partners agrees sale to Made-up Capital]]>", link: "https://businessinsurance.com/linden-sale/", date: "Fri, 11 Dec 2026 09:00:00 GMT", desc: "Terms weren&#8217;t disclosed &#x2014; a small deal." }),
  item({ title: "Markup &lt;b&gt;bold&lt;/b&gt; &amp;amp; &lt;script&gt;alert(1)&lt;/script&gt;tags&#39; headline &quot;quoted&quot;", link: "https://www.businessinsurance.com/markup/", desc: "&lt;img src=x onerror=alert(1)&gt;Summary &amp;nbsp;text" }),
  item({ title: "A headline on another site", link: "https://elsewhere.example.test/story/" }),
  item({ title: "A look-alike host", link: "https://businessinsurance.com.example.test/story/" }),
  item({ title: "A script link", link: "javascript:alert(1)" }),
  item({ title: "Plain http on the site", link: "http://www.businessinsurance.com/plain/" }),
  item({ title: "", link: "https://www.businessinsurance.com/no-title/" }),
  item({ title: "No date given", link: "https://www.businessinsurance.com/no-date/", date: "not a date" }),
]);

const calls = [];
let feedAnswer = () => new Response(GOOD, { status: 200, headers: { "content-type": "application/rss+xml" } });
async function fakeFetch(input, init = {}) {
  const url = String(input instanceof Request ? input.url : input);
  calls.push({ url, init });
  if (url === `https://${TEAM}/cdn-cgi/access/certs`) {
    const j = await crypto.subtle.exportKey("jwk", pair.publicKey);
    return Response.json({ keys: [{ kid: "kid-1", kty: "RSA", alg: "RS256", e: j.e, n: j.n }] });
  }
  if (url === MARKET_FEED.url) return feedAnswer(init);
  throw new Error("unexpected fetch " + url);
}
const ENV = { TEAM_DOMAIN: TEAM, POLICY_AUD: AUD, SUPABASE_URL: "https://made-up-ref.supabase.co", SUPABASE_PUBLISHABLE_KEY: "sb_publishable_made_up", ASSETS: { fetch: () => new Response("asset") } };
let worker = createWorker({ fetch: fakeFetch, now: () => clock.now });
const go = async (path, { tok, method = "GET", headers = {} } = {}) => {
  const h = { ...headers }; if (tok) h["Cf-Access-Jwt-Assertion"] = tok;
  const res = await worker.fetch(new Request("https://deal-desk.example.test" + path, { method, headers: h }), ENV);
  const text = await res.text(); let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text, h: (k) => res.headers.get(k) };
};
const feedCalls = () => calls.filter((c) => c.url === MARKET_FEED.url);

// ---- no sign-in: 403, and nothing is fetched from outside
{
  const r = await go("/market-feed");
  ok("no sign-in: 403 as JSON, and no outbound fetch at all", r.status === 403 && r.json && r.json.error === "signin" && calls.length === 0, { status: r.status, text: r.text.slice(0, 80) });
  const bad = await go("/market-feed", { tok: "not.a.token" });
  ok("a token that isn't valid: 403, and the feed isn't fetched", bad.status === 403 && feedCalls().length === 0);
  const other = await go("/market-feed", { tok: await token({ aud: ["aud-another-app"] }) });
  ok("a sign-in for another application: 403, and the feed isn't fetched", other.status === 403 && feedCalls().length === 0);
  const unset = await worker.fetch(new Request("https://deal-desk.example.test/market-feed"), { ASSETS: ENV.ASSETS });
  ok("Access not set up: 403 as JSON, nothing fetched", unset.status === 403 && /json/.test(unset.headers.get("content-type")) && feedCalls().length === 0);
}

// ---- a valid feed
const good = await token();
{
  const r = await go("/market-feed", { tok: good, headers: { Cookie: "CF_Authorization=secret-cookie; other=1", Authorization: "Bearer secret-bearer" } });
  ok("signed in: 200 JSON, not cached by the browser or a shared cache", r.status === 200 && /application\/json/.test(r.h("content-type")) && r.h("cache-control") === "no-store" && r.h("x-content-type-options") === "nosniff", { status: r.status, text: r.text.slice(0, 200) });
  const fc = feedCalls();
  ok("exactly one fetch of Business Insurance's M&A feed", fc.length === 1 && fc[0].url === "https://www.businessinsurance.com/topic/mergers-acquisitions/feed/");
  const h = new Headers(fc[0].init.headers || {});
  ok("the outbound request carries only a generic User-Agent and Accept: no cookie, token, Authorization or Access header", [...h.keys()].sort().join(",") === "accept,user-agent" && h.get("user-agent") === "deal-desk-market-feed/1.0" && !JSON.stringify(fc[0].init).match(/secret|CF_Authorization|Cf-Access|eyJ/i), [...h.entries()]);
  ok("the User-Agent names the tool only (no person, company or address)", !/@|ascot|http/i.test(h.get("user-agent")));
  ok("a GET with a timeout signal", fc[0].init.method === "GET" && fc[0].init.signal instanceof AbortSignal);
  const items = r.json.items;
  ok("the answer names its source and when it was fetched", r.json.source === "Business Insurance" && r.json.fetchedAt === new Date(NOW).toISOString() && r.json.cached === false && Array.isArray(items));
  ok("each item is {source, title, link, date, summary}", items.every((x) => JSON.stringify(Object.keys(x)) === JSON.stringify(["source", "title", "link", "date", "summary"]) && x.source === "Business Insurance"), items[0]);
  ok("titles in order; links on another site, a look-alike host, javascript: and an empty title are dropped",
    JSON.stringify(items.map((x) => x.title)) === JSON.stringify(["Example Brokerage acquires Sample Agency", "Linden Specialty & Partners agrees sale to Made-up Capital", "Markup bold & tags' headline \"quoted\"", "Plain http on the site", "No date given"]), items.map((x) => x.title));
  ok("CDATA and entities decoded; markup and scripts stripped from titles", items[1].title === "Linden Specialty & Partners agrees sale to Made-up Capital" && !/[<>]|alert|script/.test(items[2].title), items[2].title);
  ok("summaries are plain text too", items[0].summary === "Example Brokerage said it has acquired Sample Agency." && items[1].summary === "Terms weren’t disclosed — a small deal." && !/[<>]|onerror|img/.test(items[2].summary) && /^Summary\s+text$/.test(items[2].summary), items.map((x) => x.summary));
  ok("dates as ISO times; a date that isn't one is blank", items[0].date === "2026-12-14T15:04:00.000Z" && items[1].date === "2026-12-11T09:00:00.000Z" && items[4].date === "", items.map((x) => x.date));
  ok("links kept as written on the site, http included", items[0].link === "https://www.businessinsurance.com/example-brokerage-acquires-sample-agency/" && items[3].link === "http://www.businessinsurance.com/plain/");
}

// ---- caching: 30 minutes, in memory
{
  clock.now = NOW + 10 * 60e3;
  const r = await go("/market-feed", { tok: await token() });
  ok("within 30 minutes: the kept copy, no new fetch", r.status === 200 && r.json.cached === true && r.json.items.length === 5 && feedCalls().length === 1);
  clock.now = NOW + 31 * 60e3;
  feedAnswer = () => new Response(rss([item({ title: "A newer made-up headline", link: "https://www.businessinsurance.com/newer/" })]), { status: 200 });
  const r2 = await go("/market-feed", { tok: await token() });
  ok("after 30 minutes: fetched again", r2.status === 200 && r2.json.cached === false && feedCalls().length === 2 && r2.json.items[0].title === "A newer made-up headline");
  // two requests at once: one fetch between them
  clock.now = NOW + 62 * 60e3;
  let release; const gate = new Promise((res) => { release = res; });
  feedAnswer = async () => { await gate; return new Response(GOOD, { status: 200 }); };
  const t = await token();
  const both = Promise.all([go("/market-feed", { tok: t }), go("/market-feed", { tok: t })]);
  await new Promise((res) => setTimeout(res, 30)); release();
  const [a, b] = await both;
  ok("two requests at the same moment share one fetch", a.status === 200 && b.status === 200 && feedCalls().length === 3, feedCalls().length);
}

// ---- failures: a plain error object, nothing kept, tried again next time
{
  const fresh = () => { worker = createWorker({ fetch: fakeFetch, now: () => clock.now }); };
  fresh();
  feedAnswer = () => new Response("<rss><channel><item><title>Broken", { status: 200 });
  let r = await go("/market-feed", { tok: await token() });
  ok("malformed XML: 502 with a plain message", r.status === 502 && r.json.error === "feed_malformed" && /can't read/.test(r.json.message) && !("items" in r.json), r.json);
  feedAnswer = () => new Response("<html><body>Not a feed</body></html>", { status: 200 });
  r = await go("/market-feed", { tok: await token() });
  ok("an HTML page instead of a feed: malformed", r.status === 502 && r.json.error === "feed_malformed");
  feedAnswer = () => new Response(rss([item({ title: "Open", link: "https://www.businessinsurance.com/a/" })]).replace("</item>", ""), { status: 200 });
  r = await go("/market-feed", { tok: await token() });
  ok("an item that is never closed: malformed", r.status === 502 && r.json.error === "feed_malformed");
  const before = feedCalls().length;
  feedAnswer = () => new Response(GOOD, { status: 200 });
  r = await go("/market-feed", { tok: await token() });
  ok("a failure isn't kept: the next request fetches again and succeeds", r.status === 200 && feedCalls().length === before + 1 && r.json.items.length === 5);
  fresh();
  feedAnswer = () => new Response("down", { status: 503 });
  r = await go("/market-feed", { tok: await token() });
  ok("the site answers with an error: 502 feed_unavailable", r.status === 502 && r.json.error === "feed_unavailable" && /can't be fetched/.test(r.json.message));
  feedAnswer = () => { throw new TypeError("network down"); };
  r = await go("/market-feed", { tok: await token() });
  ok("the network fails: 502 feed_unavailable", r.status === 502 && r.json.error === "feed_unavailable");
  feedAnswer = () => { const res = new Response(GOOD, { status: 200 }); Object.defineProperty(res, "url", { value: "https://elsewhere.example.test/feed" }); return res; };
  r = await go("/market-feed", { tok: await token() });
  ok("redirected to another site: refused", r.status === 502 && r.json.error === "feed_unavailable");
  // timeout: the feed never answers; the Worker gives up at its limit and aborts the request
  const realTimeout = MARKET_FEED.timeoutMs; MARKET_FEED.timeoutMs = 50;
  let aborted = false;
  feedAnswer = (init) => new Promise((_, rej) => { init.signal.addEventListener("abort", () => { aborted = true; rej(new Error("aborted")); }); });
  const t0 = Date.now();
  r = await go("/market-feed", { tok: await token() });
  MARKET_FEED.timeoutMs = realTimeout;
  ok("timeout: 504 feed_timeout, quickly, with the outbound request aborted", r.status === 504 && r.json.error === "feed_timeout" && /too long/.test(r.json.message) && aborted && Date.now() - t0 < 2000, { status: r.status, json: r.json, aborted });
  ok("the real timeout is a few seconds", realTimeout >= 3000 && realTimeout <= 15000);
  ok("only GET", (await go("/market-feed", { tok: await token(), method: "POST" })).status === 405);
}

// ---- the pieces on their own
ok("entities: named, decimal and hex; unknown left as written; invalid code points dropped", decodeEntities("&amp; &lt; &#39; &#x2019; &bogus; &#0; &#x110000;") === "& < ' ’ &bogus;  ");
ok("plain text caps its length", plainText("x".repeat(400), 300).length === 300 && plainText("x".repeat(400), 300).endsWith("…"));
ok("plain text folds control characters and line breaks", plainText("a\u0000b\n\tc d") === "a b c d");
ok("links: subdomains of the site kept; credentials, other schemes and hosts refused",
  feedLink("https://news.businessinsurance.com/x") === "https://news.businessinsurance.com/x" && feedLink(["https://user:pw", "www.businessinsurance.com/x"].join("@")) === ""   /* written apart: not an email address */ && feedLink("ftp://www.businessinsurance.com/x") === "" && feedLink("https://notbusinessinsurance.com/x") === "" && feedLink("data:text/html,hi") === "");
ok("an RSS feed with no items is an empty list, not an error", JSON.stringify(parseMarketFeed(rss([]))) === "[]");
ok("not RSS at all is null", parseMarketFeed("") === null && parseMarketFeed("{\"items\":[]}") === null && parseMarketFeed("<feed xmlns=\"http://www.w3.org/2005/Atom\"></feed>") === null);
ok("at most 50 items", parseMarketFeed(rss(Array.from({ length: 70 }, (_, i) => item({ title: "Made-up " + i, link: `https://www.businessinsurance.com/${i}/` })))).length === 50);

// The real feed ends with WordPress's timing comment after </rss> (seen on the live feed): it still reads
{ const tail = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>t</title><item><title>Example Re buys Sample MGA</title><link>https://www.businessinsurance.com/a/</link><pubDate>Mon, 14 Dec 2026 20:42:57 +0000</pubDate><description>d</description></item></channel></rss>\n<!--\nPerformance optimized by W3 Total Cache.\n\nServed from: www.businessinsurance.com @ 2026-12-16 -->\n<!-- metric#ms-cache-ratio=3.9 -->\n`;
  const r = parseMarketFeed(tail);
  ok("a feed ending with comments after </rss> still reads", Array.isArray(r) && r.length === 1 && r[0].title === "Example Re buys Sample MGA", r);
  ok("but text other than comments after </rss> is still refused", parseMarketFeed(tail + "<p>x</p>") === null); }
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
