// Runs supabase/functions/deal-alert under Deno with a stand-in database and a stand-in Resend. Nothing is sent
// anywhere: every request goes to the fake fetch below. All people, addresses, deals and figures are made up.
(globalThis as any).__ALERT_TEST__ = true;
const { handle, PER_DAY } = await import(new URL("../../supabase/functions/deal-alert/index.ts", import.meta.url).href);
const core = await import(new URL("../../supabase/functions/deal-alert/core.ts", import.meta.url).href);
const { buildAlert, cleanRecipients, checkTo, resendReason, oneLine } = core;

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x?: unknown) => { if (c) pass++; else { fail++; console.log("FAIL " + n, JSON.stringify(x)); } };
const NOW = Date.parse("2026-12-11T10:00:00Z"), MIN = 60_000, DAY = 86_400_000;
const SITE = "https://tracker.example.test/";

const FULL = {
  codename: "Project Lumen", target: "Northwind Mutual Insurance Company", website: "https://northwind.example.test/",
  business: "Specialty E&S casualty carrier writing contractors and small habitational risks in 14 US states, sold through wholesale brokers.",
  gwp: 1250, equity: 430, cor: 94.5, netIncome: 48.2, ownership: "Owned by Example Capital Partners, a made-up private equity fund",
  opportunity: "The owner wants a strategic buyer before year end; fits our E&S casualty growth plan.", process: "Bank-led auction",
  sellsideAdvisor: "Example Advisory LLC", stage: "LOI", vision2030: "Quick hit", ndaDate: "2026-11-05", ioiDate: "2026-11-20", loiDate: "2026-12-09", bidDeadline: "2027-01-15",
  ev: 900, lead: "A. Example", ceoSummary: "Not part of the email.", keyRisks: "Not part of the email either.",
};
const FULL_TEXT = `New Acquisition Opportunity Alert: Project Lumen
Target: Northwind Mutual Insurance Company
Website: https://northwind.example.test/
Business description: Specialty E&S casualty carrier writing contractors and small habitational risks in 14 US states, sold through wholesale brokers.
Key Financials: GWP $1,250M | Book value $430M | COR 94.5% | ROE 11.2% (derived)
Seller / Ownership: Owned by Example Capital Partners, a made-up private equity fund
Strategic rationale: The owner wants a strategic buyer before year end; fits our E&S casualty growth plan.
Process: Bank-led auction
Advisor / Bank: Example Advisory LLC
Stage: LOI
V2030 category: Quick hit
Key Dates: NDA 5 Nov | IOI 20 Nov | LOI 9 Dec | Bid deadline 15 Jan 2027
For the latest deal information, materials, status, and next steps, view the Active Deals Portal.
https://tracker.example.test/#deal/d1
`;
// The HTML part for FULL is kept as a fixture so a change to the design is deliberate. To accept a new design on
// purpose: DEALALERT_UPDATE=1 deno run -A tests/functions/dealalert_test.ts, then look at the screenshots.
const FIXTURE = new URL("../fixtures/dealalert_full.html", import.meta.url);
if (Deno.env.get("DEALALERT_UPDATE") === "1") {
  const a = buildAlert({ deal: FULL, id: "d1", siteUrl: SITE, now: NOW, sentBy: "Corp Dev 2" });
  await Deno.writeTextFile(FIXTURE, a.html);
}
const FULL_HTML = await Deno.readTextFile(FIXTURE);
const build = (deal: Record<string, unknown>, o: { id?: string; site?: string } = {}) => buildAlert({ deal, id: o.id ?? "d1", siteUrl: o.site === undefined ? SITE : o.site, now: NOW, sentBy: "Corp Dev 2" });
const linesOf = (t: string) => t.trimEnd().split("\n");
const labelsOf = (t: string) => linesOf(t).slice(1).map((l) => l.split(":")[0]);

// ---- 1. The email for a full deal, exactly, in both parts
const full = build(FULL);
ok("full deal: subject", full.subject === "New Acquisition Opportunity Alert: Project Lumen", full.subject);
ok("full deal: plain text exactly", full.text === FULL_TEXT, full.text);
ok("full deal: HTML exactly", full.html === FULL_HTML, full.html);
ok("full deal: nothing empty, link present", full.empty.length === 0 && !full.linkMissing && full.link === "https://tracker.example.test/#deal/d1", full.empty);
ok("full deal: no CEO summary, risks, valuation or lead", !/Not part|900|A\. Example/.test(full.text + full.html));
ok("full deal: no images, scripts, links to stylesheets, forms, url(), tracking or em dashes", !/<img|<script|<iframe|<link|<form|<input|<object|<embed|<video|<svg|url\(|@import|background-image|pixel|beacon|—/i.test(full.html + full.text), full.html);
const addrs = (h: string) => [...h.matchAll(/(?:href|src|action|background)\s*=\s*"([^"]*)"/gi)].map((m) => m[1]);
ok("full deal: the only addresses are the website and the deal page (button and sentence)", addrs(full.html).join(",") === "https://northwind.example.test/,https://tracker.example.test/#deal/d1,https://tracker.example.test/#deal/d1", addrs(full.html));
ok("full deal: no other web address anywhere in the HTML", [...full.html.matchAll(/https?:\/\/[^\s"<]+/g)].every((m) => m[0] === "https://northwind.example.test/" || m[0] === "https://tracker.example.test/#deal/d1"));
ok("full deal: bulletproof button (a table cell with a background and a padded link)", /<td bgcolor="#262166" style="background-color:#262166">\s*<a href="https:\/\/tracker\.example\.test\/#deal\/d1" target="_blank" style="[^"]*padding:13px 24px[^"]*">Open the Active Deals Portal<\/a>/.test(full.html));
ok("full deal: sentence links Active Deals Portal too", full.html.includes('view the <a href="https://tracker.example.test/#deal/d1" target="_blank" style="color:#00539E;text-decoration:underline">Active Deals Portal</a>.'));
ok("full deal: four tiles in order, ROE marked derived", [...full.html.matchAll(/class="tile"[\s\S]*?<div[^>]*>([^<]*)<\/div>\s*<div[^>]*>([^<]*)<\/div>/g)].map((m) => m[1] + " " + m[2]).join("|") === "$1,250M GWP|$430M Book value|94.5% COR|11.2% ROE (derived)", [...full.html.matchAll(/class="tile"/g)].length);
ok("full deal: rows in the owner's order, Key Financials as tiles", [...full.html.matchAll(/class="lab"[^>]*>([^<]*)</g)].map((m) => m[1]).join("|") === "Target|Website|Business description|Seller / Ownership|Strategic rationale|Process|Advisor / Bank|Stage|V2030 category|Key Dates");
ok("full deal: kicker, headline, name, target under it, stage pill, V2030 tag beside it", /Active Deals Forum<\/div>\s*<div[^>]*>New acquisition opportunity<\/div>\s*<div class="name"[^>]*>Project Lumen<\/div>\s*<div[^>]*>Northwind Mutual Insurance Company<\/div><table[^>]*><tr><td[^>]*>Stage: LOI<\/td><td width="8"[^>]*>&nbsp;<\/td><td bgcolor="#00857C" style="[^"]*color:#FFFFFF">Quick hit<\/td><\/tr><\/table>/.test(full.html));
ok("full deal: the old wording is gone (header, footer, row names)", !/Corporate development|Corp Dev deal desk|>Business<|>Opportunity</.test(full.html) && !/^(Business|Opportunity):/m.test(full.text));
ok("full deal: each key date on its own line", full.html.includes(">NDA 5 Nov<br>IOI 20 Nov<br>LOI 9 Dec<br>Bid deadline 15 Jan 2027</td>"));
ok("full deal: footer says who and when, and confidential", full.html.includes("Sent by Corp Dev 2 from the Active Deals Forum on 11 Dec 2026 at 10:00 UTC.<br>Confidential: for the named recipients only."));
ok("full deal: lang, title, light colour scheme, preheader with target and stage", full.html.includes('<html lang="en">') && full.html.includes("<title>New Acquisition Opportunity Alert: Project Lumen</title>") && full.html.includes('<meta name="color-scheme" content="light only">') && /<div style="display:none;[^"]*">Northwind Mutual Insurance Company · LOI&#8204;/.test(full.html));
ok("full deal: tables are presentation, the card is 600 wide by attribute and style", /<table role="presentation" class="card" width="600"[^>]*style="width:600px;max-width:600px/.test(full.html) && [...full.html.matchAll(/<table(?![^>]*role="presentation")/g)].length === 0);
ok("full deal: small (well under 100 KB)", new TextEncoder().encode(full.html).length < 20_000, full.html.length);
await Deno.writeTextFile(new URL("../out/dealalert_full.html", import.meta.url), full.html);
await Deno.writeTextFile(new URL("../out/dealalert_full.txt", import.meta.url), full.text);
const SPARSE = { codename: "Project Quill", stage: "Screening", gwp: 85, business: "A made-up program administrator for small commercial auto fleets." };
const sparse = build(SPARSE);
ok("sparse deal: one tile, name without a target line, only filled rows", [...sparse.html.matchAll(/class="tile"/g)].length === 1 && [...sparse.html.matchAll(/class="lab"[^>]*>([^<]*)</g)].map((m) => m[1]).join("|") === "Target|Business description|Stage" && !sparse.html.includes("Northwind"), [...sparse.html.matchAll(/class="lab"[^>]*>([^<]*)</g)].map((m) => m[1]));
ok("sparse deal: text in the owner's format", sparse.text === "New Acquisition Opportunity Alert: Project Quill\nTarget: Project Quill\nBusiness description: A made-up program administrator for small commercial auto fleets.\nKey Financials: GWP $85M\nStage: Teaser / NDA\n" + core.CLOSING + "\nhttps://tracker.example.test/#deal/d1\n", sparse.text);
await Deno.writeTextFile(new URL("../out/dealalert_sparse.html", import.meta.url), sparse.html);
const nolink = build(FULL, { site: "" });
await Deno.writeTextFile(new URL("../out/dealalert_nolink.html", import.meta.url), nolink.html);

// ---- 1b. The deal's Profile and Other docs links
const LINKS = [
  { label: "Lumen profile", url: "https://docs.example.test/:p:/s/Deals/Lumen%20profile.pptx?web=1&e=a", type: "profile" },
  { label: "Teaser <1>", url: "https://docs.example.test/teaser.pdf", type: "other" }, { label: "", url: "https://docs.example.test/a b.xlsx", type: "other" }];
const linked = build({ ...FULL, links: LINKS });
const rowOf = (h: string, label: string) => (h.match(new RegExp(`>${label}</td>\\s*<td class="val"[^>]*>([\\s\\S]*?)</td>`)) || [])[1] ?? "";
const linksIn = (h: string) => [...h.matchAll(/<a href="([^"]*)"[^>]*>([^<]*)<\/a>/g)].map((m) => [m[1], m[2]]);
ok("links: Profile and Other docs are the last two rows", [...linked.html.matchAll(/class="lab"[^>]*>([^<]*)</g)].map((m) => m[1]).slice(-3).join("|") === "Key Dates|Profile|Other docs");
ok("links: one profile, shown by its label, address escaped", JSON.stringify(linksIn(rowOf(linked.html, "Profile"))) === JSON.stringify([["https://docs.example.test/:p:/s/Deals/Lumen%20profile.pptx?web=1&amp;e=a", "Lumen profile"]]), rowOf(linked.html, "Profile"));
ok("links: several docs are a list; labels escaped; one with no label still reads", rowOf(linked.html, "Other docs").startsWith("<ul") && JSON.stringify(linksIn(rowOf(linked.html, "Other docs"))) === JSON.stringify([["https://docs.example.test/teaser.pdf", "Teaser &lt;1&gt;"], ["https://docs.example.test/a%20b.xlsx", "Open document"]]), rowOf(linked.html, "Other docs"));
ok("links: the plain text gives each label and address", linked.text.includes("\nProfile: Lumen profile: https://docs.example.test/:p:/s/Deals/Lumen%20profile.pptx?web=1&e=a\nOther docs:\n- Teaser <1>: https://docs.example.test/teaser.pdf\n- https://docs.example.test/a%20b.xlsx\n"), linked.text);
ok("links: nothing else in the email changes", linked.subject === full.subject && linked.empty.length === 0 && linked.text.split("\nProfile: ")[0] === FULL_TEXT.split("\nFor the latest")[0]);
ok("links: a deal update shows them too", (buildAlert({ deal: { ...FULL, links: LINKS }, id: "d1", siteUrl: SITE, now: NOW, kind: "update", changes: ["Stage moved"] }) as { text: string }).text.includes("Profile: Lumen profile: https://"));
const OLD = [{ label: "Company Profile", url: "https://docs.example.test/p" }, { label: "Model", url: "https://docs.example.test/m" }];
ok("links saved before the split: the label decides", (({ text }) => text.includes("\nProfile: Company Profile: https://docs.example.test/p\n") && text.includes("\nOther docs: Model: https://docs.example.test/m\n"))(build({ ...FULL, links: OLD })));
const BAD = [{ label: "x", url: "javascript:alert(1)", type: "profile" }, { label: "x", url: "https://me:pw@docs.example.test/", type: "profile" }, { label: "x", url: "file:///c:/a.pptx", type: "other" }, { label: "x", url: "", type: "other" }, { label: "x", url: "https://docs.example.test/" + "a".repeat(2100), type: "other" }, null, "x", {}];
ok("links that aren't plain http(s) addresses are left out, and an empty row with them", build({ ...FULL, links: BAD }).html === FULL_HTML && ["x", null, {}, []].every((links) => build({ ...FULL, links }).html === FULL_HTML));
ok("links: 20 of a kind at most", linksIn(rowOf(build({ ...FULL, links: Array.from({ length: 30 }, (_, i) => ({ label: `Doc ${i}`, url: `https://docs.example.test/${i}`, type: "other" })) }).html, "Other docs")).length === 20);
await Deno.writeTextFile(new URL("../out/dealalert_links.html", import.meta.url), linked.html);

// ---- 2. Every combination of lines left out
const GROUPS: [string, string[]][] = [
  ["Website", ["website"]], ["Business description", ["business"]], ["Key Financials", ["gwp", "equity", "cor", "netIncome"]], ["Seller / Ownership", ["ownership"]],
  ["Strategic rationale", ["opportunity"]], ["Process", ["process"]], ["Advisor / Bank", ["sellsideAdvisor"]], ["Stage", ["stage"]], ["V2030 category", ["vision2030"]],
  ["Key Dates", ["ndaDate", "ioiDate", "loiDate", "bidDeadline"]],
];
const ORDER = ["Target", ...GROUPS.map((g) => g[0])];
let combos = 0, comboFails: unknown[] = [];
for (let mask = 0; mask < 1 << GROUPS.length; mask++) {
  const d: Record<string, unknown> = { ...FULL };
  const gone = GROUPS.filter((_, i) => mask & (1 << i));
  for (const [, ks] of gone) for (const k of ks) d[k] = mask % 3 === 0 ? "" : mask % 3 === 1 ? undefined : null;
  const a = build(d); combos++;
  const want = ORDER.filter((l) => !gone.some((g) => g[0] === l));
  const got = labelsOf(a.text).slice(0, -2);
  const htmlLabels = [...a.html.matchAll(/class="lab"[^>]*>([^<]*)</g)].map((m) => m[1]);
  const tilesShown = [...a.html.matchAll(/class="tile"/g)].length;
  const fine = JSON.stringify(got) === JSON.stringify(want) && JSON.stringify(htmlLabels) === JSON.stringify(want.filter((l) => l !== "Key Financials"))
    && tilesShown === (gone.some((g) => g[0] === "Key Financials") ? 0 : 4) && (a.html.includes("Stage: LOI</td>") === !gone.some((g) => g[0] === "Stage"))
    && !/n\/d|: $|: \n|undefined|null|NaN/m.test(a.text) && !/n\/d|undefined|null|NaN|"val"[^>]*><\/td>/.test(a.html)
    && linesOf(a.text)[0] === a.subject && linesOf(a.text).at(-2) === core.CLOSING;
  if (!fine && comboFails.length < 3) comboFails.push({ mask, got, want, htmlLabels });
}
ok(`all ${combos} combinations: only the filled lines, in the owner's order, never blank or n/d`, comboFails.length === 0 && combos === 1024, comboFails);
{ const a = build({ codename: "Project Quill" });
  ok("codename only: Target falls back to the codename; just Target, closing and link", a.text === "New Acquisition Opportunity Alert: Project Quill\nTarget: Project Quill\n" + core.CLOSING + "\nhttps://tracker.example.test/#deal/d1\n", a.text);
  ok("codename only: empty list names every field, in email order", a.empty.map((e: any) => e.field).join(",") === "target,website,business,gwp,equity,cor,netIncome,ownership,opportunity,process,sellsideAdvisor,stage,vision2030,ndaDate,ioiDate,loiDate,bidDeadline", a.empty.map((e: any) => e.field)); }
ok("empty list labels are plain", build({ codename: "X", target: "Y" }).empty.map((e: any) => e.label).slice(0, 3).join("|") === "Website|Business description|GWP", build({ codename: "X", target: "Y" }).empty);

// ---- 3. Key Financials and Key Dates: some and none; ROE derived and withheld
const kf = (o: Record<string, unknown>) => (build({ codename: "K", ...o }).text.match(/^Key Financials: (.*)$/m) || [])[1] ?? null;
ok("KF: GWP only", kf({ gwp: 1250 }) === "GWP $1,250M");
ok("KF: book value only", kf({ equity: 430 }) === "Book value $430M");
ok("KF: COR only, one decimal", kf({ cor: 101 }) === "COR 101.0%" && kf({ cor: "97.25" }) === "COR 97.3%", kf({ cor: "97.25" }));
ok("KF: small figures keep a decimal, zero is a figure", kf({ gwp: 6.5, equity: 0 }) === "GWP $6.5M | Book value $0M", kf({ gwp: 6.5, equity: 0 }));
ok("KF: none -> line left out", kf({}) === null && kf({ gwp: "", equity: null, cor: "n/d", netIncome: "abc" }) === null);
ok("ROE: net income / equity, marked derived", kf({ equity: 200, netIncome: 30 }) === "Book value $200M | ROE 15.0% (derived)", kf({ equity: 200, netIncome: 30 }));
ok("ROE: negative net income shown", kf({ equity: 200, netIncome: -9 }) === "Book value $200M | ROE -4.5% (derived)", kf({ equity: 200, netIncome: -9 }));
ok("ROE withheld: no equity", kf({ netIncome: 30 }) === null);
ok("ROE withheld: equity zero", kf({ equity: 0, netIncome: 30 }) === "Book value $0M");
ok("ROE withheld: equity negative", kf({ equity: -50, netIncome: 30 }) === "Book value -$50M");
ok("ROE withheld: no net income", kf({ equity: 430 }) === "Book value $430M");
ok("ROE empty note says why", build({ codename: "K", equity: 0, netIncome: 3 }).empty.some((e: any) => /ROE \(needs equity above zero\)/.test(e.label)));
const kd = (o: Record<string, unknown>) => (build({ codename: "K", ...o }).text.match(/^Key Dates: (.*)$/m) || [])[1] ?? null;
ok("KD: only the filled dates, in order", kd({ loiDate: "2026-12-09", ndaDate: "2026-11-05" }) === "NDA 5 Nov | LOI 9 Dec", kd({ loiDate: "2026-12-09", ndaDate: "2026-11-05" }));
ok("KD: year shown when not this year", kd({ bidDeadline: "2027-01-15", ioiDate: "2025-10-02" }) === "IOI 2 Oct 2025 | Bid deadline 15 Jan 2027", kd({ bidDeadline: "2027-01-15", ioiDate: "2025-10-02" }));
ok("KD: none, or not dates -> line left out", kd({}) === null && kd({ ndaDate: "soon", bidDeadline: "2026-13-45" }) === null, kd({ ndaDate: "soon", bidDeadline: "2026-13-45" }));
ok("Stage uses the tracker's names (IOI reads as LOI)", /^Stage: LOI$/m.test(build({ codename: "K", stage: "IOI" }).text) && /^Stage: Closed$/m.test(build({ codename: "K", stage: "Signed" }).text));
ok("Process outside the list is left out", !/^Process:/m.test(build({ codename: "K", process: "Whatever <b>" }).text) && build({ codename: "K", process: "x" }).empty.some((e: any) => e.field === "process"));

// ---- 4. Codename or target
ok("name: codename when there is one", build({ codename: "Project Osprey", target: "Fable & Finch Re" }).subject === "New Acquisition Opportunity Alert: Project Osprey");
ok("name: target when no codename", build({ codename: "  ", target: "Fable & Finch Re" }).subject === "New Acquisition Opportunity Alert: Fable & Finch Re");
{ const r = build({ codename: "", target: " \n " });
  ok("no codename and no target: can't be alerted, says so", "error" in r && /no target or codename/.test(r.error), r); }

// ---- 5. Hostile values
const HOST = `<img src=x onerror="alert(1)">&"'`;
{ const a = build({ codename: "Project <b>Bold</b>\r\nBcc: spy@example.test", target: HOST, business: "<script>alert(1)</script>", ownership: "Line one\nLine two\u2028three", website: "javascript:alert(1)", sellsideAdvisor: "\u0007Bell" });
  ok("subject: line breaks and control characters stripped", a.subject === "New Acquisition Opportunity Alert: Project <b>Bold</b> Bcc: spy@example.test" && !/[\r\n\u0000-\u001f]/.test(a.subject), a.subject);
  ok("HTML: every value escaped", a.html.includes("Project &lt;b&gt;Bold&lt;/b&gt;") && a.html.includes("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;&amp;&quot;&#39;") && a.html.includes("&lt;script&gt;") && !a.html.includes("<script") && !a.html.includes("<img"), a.html);
  ok("javascript: website shown as text, never as a link", !/href="javascript/i.test(a.html) && a.html.includes(">javascript:alert(1)</td>") && /^Website: javascript:alert\(1\)$/m.test(a.text) && !a.empty.some((e: any) => e.field === "website"), a.html.match(/Website<\/td>[\s\S]{0,300}/)?.[0]);
  ok("hostile name escaped in title, headline and preheader", a.html.includes("<title>New Acquisition Opportunity Alert: Project &lt;b&gt;Bold&lt;/b&gt; Bcc: spy@example.test</title>") && a.html.includes(">Project &lt;b&gt;Bold&lt;/b&gt; Bcc: spy@example.test</div>") && !/<b>Bold/.test(a.html));
  ok("no tag from a value survives", ![...a.html.matchAll(/<([a-z]+)/gi)].some((m) => !["html","head","meta","title","style","body","div","table","tr","td","a","br","ul","li"].includes(m[1].toLowerCase())), [...new Set([...a.html.matchAll(/<([a-z]+)/gi)].map((m) => m[1]))]);
  ok("line breaks inside a value stay on one line", /^Seller \/ Ownership: Line one Line two three$/m.test(a.text) && /^Advisor \/ Bank: Bell$/m.test(a.text), a.text);
  ok("only the portal links when the website isn't a web address", [...a.html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]).join(",") === "https://tracker.example.test/#deal/d1,https://tracker.example.test/#deal/d1"); }
{ const a = build({ codename: "K", target: "T", business: "First line <i>x</i>\r\nSecond & third\n\n\n\nLast\u0007", opportunity: "One\u2028- Two" });
  const lis = (h: string) => [...h.matchAll(/<li style="([^"]*)">([^<]*)<\/li>/g)].map((m) => m[2]);
  ok("several lines: a bulleted list in the HTML, after escaping, blank lines dropped", a.html.includes('<ul style="font-family:Arial,Helvetica,sans-serif;margin:0 0 0 20px;padding:0;color:#262166">') && JSON.stringify(lis(a.html)) === JSON.stringify(["First line &lt;i&gt;x&lt;/i&gt;", "Second &amp; third", "Last", "One", "Two"]) && !a.html.includes("<br>Second"), lis(a.html));
  ok("several lines: every list item styled inline (font, size, colour), the last without a gap", [...a.html.matchAll(/<li style="([^"]*)">/g)].every((m) => /font-family:Arial/.test(m[1]) && /font-size:15px/.test(m[1]) && /color:#262166/.test(m[1])) && /margin:0 0 0px 0[^"]*">Last<\/li><\/ul>/.test(a.html));
  ok("several lines: '- ' lines in the plain text, a typed bullet not doubled", a.text.includes("\nBusiness description:\n- First line <i>x</i>\n- Second & third\n- Last\n") && a.text.includes("\nStrategic rationale:\n- One\n- Two\n"), a.text); }
{ const a = build({ codename: "K", target: "T", business: "  Just one line, with a - dash  \n\n", opportunity: "- Starts with a dash" });
  ok("one line: a paragraph, not a list (HTML and text)", !a.html.includes("<ul") && a.html.includes(">Just one line, with a - dash</td>") && a.html.includes(">- Starts with a dash</td>") && /^Business description: Just one line, with a - dash$/m.test(a.text) && /^Strategic rationale: - Starts with a dash$/m.test(a.text), a.text); }
for (const w of ["data:text/html,hi", "ftp://x.example.test/", "https://user:pw@x.example.test/", "northwind", "https://a b.example.test/"]) { const a = build({ codename: "K", website: w });
  ok("website not a plain http(s) address: text, not a link: " + w, !a.html.includes(`href="${w}`) && a.html.includes(`>${w}</td>`) && [...a.html.matchAll(/href="([^"]*)"/g)].every((m) => m[1] === "https://tracker.example.test/#deal/d1"), a.html.match(/Website<\/td>[\s\S]{0,300}/)?.[0]); }
ok("http website allowed and kept as text", /^Website: http:\/\/old\.example\.test\/$/m.test(build({ codename: "K", website: "http://old.example.test/" }).text));
{ const long = "Long ".repeat(400), a = build({ codename: "C".repeat(300), target: "T", business: long, opportunity: long, ownership: long });
  ok("very long: subject cut at 150 characters", a.subject.length === 150 && a.subject.startsWith("New Acquisition Opportunity Alert: CCC"), a.subject.length);
  ok("very long: business and opportunity cut at 600, others at 200", (a.text.match(/^Business description: (.*)$/m)![1]).length <= 600 && (a.text.match(/^Strategic rationale: (.*)$/m)![1]).length <= 600 && (a.text.match(/^Seller \/ Ownership: (.*)$/m)![1]).length <= 200);
  ok("very long: text stays small", a.text.length < 2200 && a.html.length < 20_000, [a.text.length, a.html.length]); }
ok("subject cut counts characters, not bytes", Array.from(build({ codename: "東".repeat(200) }).subject).length === 150);
ok("deal id is encoded in the link", build(FULL, { id: "d 1/#x" }).link === "https://tracker.example.test/#deal/d%201%2F%23x");

// ---- 5b. The colleague's review: stage wording, COR as TBD
const tilesOf = (h: string) => [...h.matchAll(/class="tile"[\s\S]*?<div[^>]*>([^<]*)<\/div>\s*<div[^>]*>([^<]*)<\/div>/g)].map((m) => m[1] + " " + m[2]);
{ const a = build({ codename: "K", stage: "Screening" });
  ok("Screening reads Teaser / NDA in the pill, the row, the text and the preheader", a.html.includes(">Stage: Teaser / NDA</td>") && /class="lab"[^>]*>Stage<\/td>\s*<td class="val"[^>]*>Teaser \/ NDA<\/td>/.test(a.html) && /^Stage: Teaser \/ NDA$/m.test(a.text) && !/Screening/.test(a.html + a.text), a.text);
  ok("the stage table is one small table; other stages keep their names", ["NDA signed", "LOI", "Diligence", "Closed", "On hold", "Dead"].every((st) => new RegExp(`^Stage: ${st}$`, "m").test(build({ codename: "K", stage: st }).text))); }
const tbdOf = (deal: Record<string, unknown>, cor: unknown) => buildAlert({ deal, id: "d1", siteUrl: SITE, now: NOW, sentBy: "Corp Dev 2", cor }) as any;
{ const tbd = tbdOf(FULL, "tbd");
  ok("COR as TBD: the tile and the Key Financials text say TBD, the figure is nowhere", JSON.stringify(tilesOf(tbd.html)) === JSON.stringify(["$1,250M GWP", "$430M Book value", "TBD COR", "11.2% ROE (derived)"]) && /^Key Financials: GWP \$1,250M \| Book value \$430M \| COR TBD \| ROE 11\.2% \(derived\)$/m.test(tbd.text) && !/94\.5/.test(tbd.html + tbd.text), tilesOf(tbd.html));
  ok("COR as TBD: only the COR changes; the rest is the full email", tbd.html.replace(">TBD</div>", ">94.5%</div>") === full.html && tbd.text.replace("COR TBD", "COR 94.5%") === full.text && tbd.empty.length === 0);
  const noCor = tbdOf({ ...FULL, cor: "" }, "tbd");
  ok("COR as TBD on a deal without a COR: nothing to show, still listed as empty", !noCor.html.includes("TBD") && !noCor.text.includes("COR") && noCor.empty.some((e: any) => e.field === "cor"));
  ok("an unknown COR choice: the figure", tbdOf(FULL, "<b>TBD</b>").html === full.html && tbdOf(FULL, "show").html === full.html && tbdOf(FULL, undefined).html === full.html); }
{ const lists = build({ ...FULL, stage: "Screening", business: "Specialty E&S casualty carrier.\nWrites contractors and small habitational risks.\nSold through wholesale brokers in 14 states.", opportunity: "Scale in E&S casualty.\nOwner wants a buyer before year end." });
  await Deno.writeTextFile(new URL("../out/dealalert_lists.html", import.meta.url), lists.html); }

// ---- 5d. The V2030 category: a coloured tag beside the stage pill, and its row
{ const tagOf = (v: unknown) => { const a = build({ codename: "K", stage: "LOI", vision2030: v }); return { m: a.html.match(/<td bgcolor="(#[0-9A-F]{6})" style="[^"]*">([^<]*)<\/td><\/tr><\/table>/), row: (a.text.match(/^V2030 category: (.*)$/m) || [])[1] ?? null, a }; };
  for (const [v, c] of [["Quick hit", "#00857C"], ["Premium Franchise", "#00857C"], ["Careful consideration", "#B4531A"], ["White Elephant", "#B3261E"]]) {
    const r = tagOf(v); ok(`V2030 ${v}: a ${c} tag with its label written on it, and its row`, !!r.m && r.m[1] === c && r.m[2] === v && r.row === v && /class="lab"[^>]*>V2030 category<\/td>/.test(r.a.html), r.m?.[0]); }
  for (const v of ["TBC", "NA"]) { const r = tagOf(v); ok(`V2030 ${v}: its row, no tag`, !r.m && r.row === v && !/<td bgcolor="#[0-9A-F]{6}" style="[^"]*border:1px solid/.test(r.a.html)); }
  const h = tagOf(`<b style="x">White Elephant</b>`);
  ok("V2030 outside the six: escaped text in its row, no tag or colour", !h.m && h.a.html.includes("&lt;b style=&quot;x&quot;&gt;White Elephant&lt;/b&gt;") && !h.a.html.includes("<b style") && !/#B3261E/.test(h.a.html) && h.row === `<b style="x">White Elephant</b>`);
  const u = tagOf(""), lower = tagOf("quick hit");
  ok("V2030 not set: nothing in the email, listed as empty; a different case is not a choice", !u.m && u.row === null && u.a.empty.some((e: any) => e.field === "vision2030" && e.label === "V2030 category") && !lower.m && lower.row === "quick hit");
  const noStage = build({ codename: "K", vision2030: "White Elephant" });
  ok("V2030 tag without a stage: the tag alone", /<table role="presentation"[^>]*style="margin-top:10px"><tr><td bgcolor="#B3261E"[^>]*>White Elephant<\/td><\/tr><\/table>/.test(noStage.html) && !noStage.html.includes("Stage:"));
  ok("the V2030 table: six choices in order, colours only on four", core.V2030.map((x: any) => x.label).join("|") === "Quick hit|Premium Franchise|Careful consideration|White Elephant|TBC|NA" && core.V2030.filter((x: any) => x.colour).length === 4);
  const up = buildAlert({ deal: { ...FULL, vision2030: "White Elephant" }, id: "d1", siteUrl: SITE, now: NOW, kind: "update", changes: ["x"] }) as any;
  ok("V2030 in the update version too", /bgcolor="#B3261E"[^>]*>White Elephant<\/td>/.test(up.html) && /^V2030 category: White Elephant$/m.test(up.text)); }

// ---- 5c. The update version
const CHANGES = ["Stage: Teaser / NDA → LOI", "Valuation: $850M → $900M", "Next step: Management meeting"];
const upd = (o: Record<string, unknown> = {}, deal: Record<string, unknown> = FULL) => buildAlert({ deal, id: "d1", siteUrl: SITE, now: NOW, sentBy: "Corp Dev 2", kind: "update", changes: CHANGES, ...o }) as any;
{ const a = upd();
  ok("update: subject Deal update: <codename>", a.subject === "Deal update: Project Lumen" && a.html.includes("<title>Deal update: Project Lumen</title>"), a.subject);
  ok("update: subject uses the target without a codename, cut at 150", upd({}, { target: "Fable & Finch Re" }).subject === "Deal update: Fable & Finch Re" && Array.from(upd({}, { codename: "Z".repeat(300) }).subject).length === 150);
  ok("update: the heading under Active Deals Forum reads Deal update", /Active Deals Forum<\/div>\s*<div[^>]*>Deal update<\/div>/.test(a.html) && !a.html.includes("New acquisition opportunity"));
  ok("new version: no update parts", !full.html.includes("What's changed") && !full.text.includes("What's changed") && !full.html.includes(">Deal update<"));
  const at = a.html.indexOf("What's changed"), tilesAt = a.html.indexOf('class="tile"'), nameAt = a.html.indexOf('class="name"');
  ok("update: What's changed above the tiles, under the name, as a list", at > nameAt && at < tilesAt && JSON.stringify([...a.html.matchAll(/<li style="[^"]*">([^<]*)<\/li>/g)].map((m) => m[1])) === JSON.stringify(["Stage: Teaser / NDA → LOI", "Valuation: $850M → $900M", "Next step: Management meeting"]), [at, nameAt, tilesAt]);
  ok("update: plain text has What's changed after the subject, then the usual lines", a.text.startsWith("Deal update: Project Lumen\nWhat's changed:\n- Stage: Teaser / NDA → LOI\n- Valuation: $850M → $900M\n- Next step: Management meeting\nTarget: Northwind Mutual Insurance Company\n"), a.text.slice(0, 300));
  ok("update: the rest is the new email's", a.text.split("\n").slice(5).join("\n") === FULL_TEXT.split("\n").slice(1).join("\n") && a.html.replace(/\n<tr><td class="pad" style="padding:20px 32px 0">\n<table[^]*?What's changed[^]*?<\/td><\/tr><\/table><\/td><\/tr>/, "").replace(/Deal update: Project Lumen/g, "New Acquisition Opportunity Alert: Project Lumen").replace(">Deal update</div>", ">New acquisition opportunity</div>") === full.html);
  const none = upd({ changes: [] }), cleared = upd({ changes: ["", "   ", "\n"] }), missing = upd({ changes: undefined });
  ok("update with What's changed cleared: no section, still the update", [none, cleared, missing].every((x) => !x.html.includes("What's changed") && !x.text.includes("What's changed") && x.subject === "Deal update: Project Lumen" && x.html.includes(">Deal update</div>")));
  const hostile = upd({ changes: [HOST, "<script>alert(1)</script>", "Line\r\nBcc: x@example.test", 42, { toString: () => "<b>obj</b>" }, "- Typed bullet", "• Another"] });
  ok("update: hostile lines escaped, line breaks flattened, non-text dropped, typed bullets not doubled", hostile.html.includes(">&lt;img src=x onerror=&quot;alert(1)&quot;&gt;&amp;&quot;&#39;</li>") && hostile.html.includes(">&lt;script&gt;alert(1)&lt;/script&gt;</li>") && !hostile.html.includes("<script") && !hostile.html.includes("<img") && !hostile.html.includes("obj") && !hostile.text.includes("42")
    && hostile.text.includes("\n- Line Bcc: x@example.test\n") && hostile.text.includes("\n- Typed bullet\n- Another\n") && !hostile.subject.includes("Bcc"), hostile.text.slice(0, 400));
  const many = upd({ changes: Array.from({ length: 30 }, (_, i) => `Item ${i + 1} ` + "x".repeat(400)) });
  ok("update: at most 15 lines of 300 characters", (many.text.match(/^- Item /gm) || []).length === 15 && many.text.split("\n").filter((l: string) => l.startsWith("- Item")).every((l: string) => Array.from(l).length <= 302));
  const kinds = buildAlert({ deal: FULL, id: "d1", siteUrl: SITE, now: NOW, sentBy: "Corp Dev 2", kind: "new", changes: CHANGES }) as any;
  const junk = buildAlert({ deal: FULL, id: "d1", siteUrl: SITE, now: NOW, sentBy: "Corp Dev 2", kind: "UPDATE", changes: CHANGES }) as any;
  ok("the new version (or an unknown kind) ignores What's changed lines", kinds.html === full.html && kinds.text === full.text && junk.html === full.html);
  const both = upd({ cor: "tbd" });
  ok("update with COR as TBD", both.html.includes(">TBD</div>") && /COR TBD/.test(both.text) && !/94\.5/.test(both.html + both.text));
  await Deno.writeTextFile(new URL("../out/dealalert_update.html", import.meta.url), a.html);
  await Deno.writeTextFile(new URL("../out/dealalert_update.txt", import.meta.url), a.text); }

// ---- 6. No SITE_URL (or a bad one)
for (const s of ["", "not a site", "javascript:alert(1)"]) {
  const a = build(FULL, { site: s });
  ok(`SITE_URL "${s}": sentence without a link`, a.linkMissing && a.link === "" && a.text.trimEnd().endsWith(core.CLOSING) && a.html.includes(`>${core.CLOSING}</td>`) && !a.html.includes("Open the Active Deals Portal") && !/href="(?!https:\/\/northwind)/.test(a.html), a.text.slice(-120));
}
ok("SITE_URL with path, query and hash: base kept, the rest dropped", build(FULL, { site: "https://tracker.example.test/desk/?x=1#ceo" }).link === "https://tracker.example.test/desk/#deal/d1");

// ---- 7. Recipient list and address checks
const LIST = cleanRecipients({ recipients: [
  { name: "Ann Example", email: "ann@example.test" }, { name: "Bo <Test>", email: "BO@Example.test" }, { name: "Dup", email: "ann@example.test" },
  { name: "Bad", email: "not-an-email" }, { name: "Bad2", email: "a@b" }, { name: "Cy", email: "cy@example.test" }, { email: "dee@example.test" },
  { name: "Inj", email: "evil@example.test\r\nBcc: x@example.test" }, { name: "Two", email: "a@example.test, b@example.test" } ] });
ok("saved list cleaned: valid, lower case, no duplicates, names safe", JSON.stringify(LIST) === JSON.stringify([{ name: "Ann Example", email: "ann@example.test" }, { name: "Bo Test", email: "bo@example.test" }, { name: "Cy", email: "cy@example.test" }, { name: "", email: "dee@example.test" }]), LIST);
ok("saved list: 50 at most", cleanRecipients({ recipients: Array.from({ length: 70 }, (_, i) => ({ email: `p${i}@example.test` })) }).length === 50);
ok("saved list: junk doc gives none", cleanRecipients(null).length === 0 && cleanRecipients({ recipients: "x" }).length === 0);
ok("to: subset ok, case-insensitive", JSON.stringify(checkTo(["Ann@Example.test", "cy@example.test"], LIST)) === JSON.stringify({ to: ["ann@example.test", "cy@example.test"] }));
ok("to: none refused", "error" in checkTo([], LIST) && "error" in checkTo(undefined, LIST) && "error" in checkTo("ann@example.test", LIST));
ok("to: not on the list refused", /saved recipient list/.test((checkTo(["ann@example.test", "zed@example.test"], LIST) as any).error));
ok("to: duplicates refused", /twice/.test((checkTo(["ann@example.test", "ANN@example.test"], LIST) as any).error));
ok("to: more than 50 refused", /50 people/.test((checkTo(Array.from({ length: 51 }, (_, i) => `p${i}@example.test`), LIST) as any).error));
ok("to: non-strings refused", "error" in checkTo([{ email: "ann@example.test" }], LIST));

// ---- 8. The handler: a stand-in database and Resend
type Row = { id: string; doc: any; created_at: string };
function fakeDb(o: { deals?: Row[]; notes?: Row[]; settings?: Row[] | "missing"; failInsert?: boolean; failNotes?: boolean } = {}) {
  const t: Record<string, Row[]> = { deals: o.deals ?? [], notes: o.notes ?? [], settings: o.settings === "missing" ? [] : (o.settings ?? []) };
  const writes: any[] = [], reads: string[] = [];
  const get = (r: Row, c: string) => c.startsWith("doc->>") ? (r.doc?.[c.slice(6)] == null ? null : String(r.doc[c.slice(6)])) : (r as any)[c];
  const db = { writes, reads, t, from(table: string) {
    const st: any = { eqs: [], gtes: [], single: false, ins: null, ord: null, lim: null };
    const q: any = {
      select() { return q; }, eq(c: string, v: string) { st.eqs.push([c, v]); return q; }, gte(c: string, v: string) { st.gtes.push([c, v]); return q; },
      order(c: string, x: any) { st.ord = [c, x?.ascending !== false]; return q; }, limit(n: number) { st.lim = n; return q; }, maybeSingle() { st.single = true; return q; },
      insert(row: any) { st.ins = row; return q; },
      update() { throw new Error("no updates expected"); }, delete() { throw new Error("no deletes expected"); }, upsert() { throw new Error("no upserts expected"); },
      then(res: any) {
        reads.push(table);
        if (table === "settings" && o.settings === "missing") return res({ data: null, error: { code: "PGRST205", message: "Could not find the table 'public.settings' in the schema cache" } });
        if (st.ins) { if (o.failInsert) return res({ data: null, error: { message: "insert failed" } }); writes.push({ table, row: st.ins }); t[table].push({ ...st.ins, created_at: new Date(clock).toISOString() }); return res({ data: null, error: null }); }
        if (table === "notes" && o.failNotes) return res({ data: null, error: { message: "boom" } });
        let rows = (t[table] ?? []).filter((r) => st.eqs.every(([c, v]: [string, string]) => String(get(r, c)) === String(v)) && st.gtes.every(([c, v]: [string, string]) => String(get(r, c)) >= v));
        if (st.ord) rows = [...rows].sort((a, b) => (String(get(a, st.ord[0])) < String(get(b, st.ord[0])) ? -1 : 1) * (st.ord[1] ? 1 : -1));
        if (st.lim) rows = rows.slice(0, st.lim);
        return res({ data: st.single ? (rows[0] ? JSON.parse(JSON.stringify(rows[0])) : null) : JSON.parse(JSON.stringify(rows)), error: null });
      } };
    return q;
  } };
  return db;
}
let clock = NOW;
const SECRETS = { RESEND_API_KEY: "test-resend-key-not-real", ALERT_FROM: "Deal desk <alerts@example.test>", SITE_URL: SITE, SUPABASE_SERVICE_ROLE_KEY: "service-role-test-secret" };
const envOf = (extra: Record<string, string | undefined> = {}) => (k: string) => ({ ...SECRETS, ...extra } as Record<string, string | undefined>)[k];
const CD = async () => ({ id: "u1", role: "corpdev", name: "Corp Dev 2" }), CEO = async () => ({ id: "u9", role: "ceo", name: "The CEO" }), NOBODY = async () => null;
const recRow = (list: any[]) => ({ id: "alerts", doc: { recipients: list }, created_at: new Date(NOW - DAY).toISOString() });
const PEOPLE = Array.from({ length: 8 }, (_, i) => ({ name: `Person ${i + 1}`, email: `p${i + 1}@example.test` }));
const dealRow = (id: string, doc: any) => ({ id, doc, created_at: new Date(NOW - 30 * DAY).toISOString() });
const alertNote = (dealId: string, at: number, n = 3, by = "Corp Dev 1") => ({ id: "na" + at + dealId, doc: { kind: "Alert", dealId, text: `New opportunity alert sent to ${n} people`, to: PEOPLE.slice(0, n).map((p) => p.email), count: n, createdAt: at, authorName: by }, created_at: new Date(at).toISOString() });
let mails: any[] = [], logs: string[] = [];
const resendOk = (async (url: string, init: any) => { mails.push({ url, init, body: JSON.parse(init.body) }); return new Response('{"id":"em_1"}', { status: 200 }); }) as any;
const resendFail = (status: number, body: string) => (async (url: string, init: any) => { mails.push({ url, init, body: JSON.parse(init.body), failed: true }); return new Response(body, { status }); }) as any;
const call = async (body: unknown, o: { db?: any; who?: any; fetch?: any; env?: any; method?: string } = {}) => {
  const r = await handle(new Request("https://x.example.test/functions/v1/deal-alert", { method: o.method ?? "POST", headers: { Authorization: "Bearer t", apikey: "k" }, body: o.method === "GET" ? undefined : typeof body === "string" ? body : JSON.stringify(body) }),
    { env: o.env ?? envOf(), fetch: o.fetch ?? resendOk, now: () => clock, whoIs: o.who ?? CD, db: o.db, log: (l: string) => logs.push(l) });
  const text = await r.text(); let json: any = null; try { json = JSON.parse(text); } catch { /* */ }
  return { status: r.status, json, text };
};
const baseDb = (extra: any = {}) => fakeDb({ deals: [dealRow("d1", FULL), dealRow("d2", { codename: "Project Quill", stage: "Screening" }), dealRow("dx", { stage: "LOI", target: "" })], settings: [recRow(PEOPLE)], ...extra });

// who may call
{ const db = baseDb();
  ok("no login refused", (await call({ action: "preview", dealId: "d1" }, { db, who: NOBODY })).status === 401);
  const c = await call({ action: "preview", dealId: "d1" }, { db, who: CEO });
  ok("CEO login refused, nothing read", c.status === 403 && /Corp Dev/.test(c.json.message) && db.reads.length === 0, c);
  const s = await call({ action: "send", dealId: "d1", to: ["p1@example.test"] }, { db, who: CEO });
  ok("CEO send refused, nothing sent", s.status === 403 && mails.length === 0 && db.writes.length === 0);
  ok("GET refused", (await call(null, { db, method: "GET" })).status === 405);
  ok("bad JSON / action / id refused", (await call("{", { db })).status === 400 && (await call({ action: "blast", dealId: "d1" }, { db })).status === 400 && (await call({ action: "preview" }, { db })).status === 400 && (await call({ action: "preview", dealId: "x".repeat(65) }, { db })).status === 400);
  ok("unknown deal: 404", (await call({ action: "preview", dealId: "nope" }, { db })).status === 404);
  const nn = await call({ action: "preview", dealId: "dx" }, { db });
  ok("deal with no target or codename: 422 with the reason", nn.status === 422 && /no target or codename/.test(nn.json.message), nn.json); }

// preview
{ const db = baseDb({ notes: [alertNote("d2", NOW - 3 * DAY)] });
  const p = await call({ action: "preview", dealId: "d1" }, { db });
  ok("preview: 200 with subject, text, html as built", p.status === 200 && p.json.subject === full.subject && p.json.text === FULL_TEXT && p.json.html === FULL_HTML, p.json);
  ok("preview: recipients, set up, never sent, today's count", JSON.stringify(p.json.recipients) === JSON.stringify(PEOPLE) && p.json.setup.ready === true && p.json.setup.missing.length === 0 && p.json.sent === null && p.json.limits.perDay === PER_DAY && p.json.limits.sentToday === 0 && p.json.linkMissing === false, p.json);
  ok("preview: sends nothing, writes nothing", mails.length === 0 && db.writes.length === 0);
  ok("preview: no secret in the answer", !/test-resend-key|service-role-test|alerts@example\.test|RESEND_API_KEY=re/.test(p.text), p.text.slice(0, 300));
  const p2 = await call({ action: "preview", dealId: "d2" }, { db });
  ok("preview: sent before, when and to how many", p2.json.sent && p2.json.sent.at === NOW - 3 * DAY && p2.json.sent.count === 3 && p2.json.sent.by === "Corp Dev 1" && p2.json.sent.times === 1, p2.json.sent);
  ok("preview: empty fields listed", p2.json.empty.some((e: any) => e.field === "website") && p2.json.empty.some((e: any) => e.field === "bidDeadline"));
  const p3 = await call({ action: "preview", dealId: "d1" }, { db, env: envOf({ SITE_URL: undefined }) });
  ok("preview without SITE_URL: link missing, says how to set it", p3.json.linkMissing === true && /supabase secrets set SITE_URL=/.test(p3.json.linkHelp) && p3.json.setup.ready === true, p3.json.linkHelp);
  const p4 = await call({ action: "preview", dealId: "d1" }, { db, env: envOf({ RESEND_API_KEY: undefined, ALERT_FROM: undefined }) });
  ok("preview: not set up names the key and the sender", p4.json.setup.ready === false && p4.json.setup.missing.map((m: any) => m.key).join(",") === "resend_key,sender", p4.json.setup);
  const p5 = await call({ action: "preview", dealId: "d1" }, { db, env: envOf({ ALERT_FROM: undefined, DIGEST_FROM: "Digest <digest@example.test>" }) });
  ok("preview: DIGEST_FROM stands in for ALERT_FROM", p5.json.setup.ready === true);
  const p6 = await call({ action: "preview", dealId: "d1" }, { db: baseDb({ settings: [] }) });
  ok("preview: no recipients yet", p6.json.setup.ready === false && p6.json.setup.missing[0].key === "recipients" && /Alert recipients/.test(p6.json.setup.missing[0].message), p6.json.setup);
  const p7 = await call({ action: "preview", dealId: "d1" }, { db: baseDb({ settings: "missing" }) });
  ok("preview: settings table missing", p7.status === 200 && p7.json.setup.missing.some((m: any) => m.key === "settings_table" && /0004_settings\.sql/.test(m.message)), p7.json.setup); }

// send
mails = []; logs = [];
{ const db = baseDb();
  const r = await call({ action: "send", dealId: "d1", to: ["p2@example.test", "P5@example.test", "p7@example.test"] }, { db });
  ok("send to a subset: 200", r.status === 200 && r.json.sent === true && r.json.count === 3 && r.json.noted === true, r.json);
  const m = mails[0];
  ok("one message through Resend", mails.length === 1 && m.url === "https://api.resend.com/emails" && m.init.method === "POST" && m.init.headers.Authorization === "Bearer test-resend-key-not-real");
  ok("Resend body: sender, chosen addresses only, subject, both parts from the saved deal", m.body.from === "Deal desk <alerts@example.test>" && JSON.stringify(m.body.to) === '["p2@example.test","p5@example.test","p7@example.test"]' && m.body.subject === full.subject && m.body.text === FULL_TEXT && m.body.html === FULL_HTML && !("reply_to" in m.body) && !("bcc" in m.body) && !("cc" in m.body), m.body);
  ok("idempotency key per deal and two-minute window", m.init.headers["Idempotency-Key"] === `deal-alert/d1/${Math.floor(NOW / 120000)}`);
  const w = db.writes;
  ok("note recorded on the deal", w.length === 1 && w[0].table === "notes" && w[0].row.doc.kind === "Alert" && w[0].row.doc.dealId === "d1" && w[0].row.doc.text === "New opportunity alert sent to 3 people" && JSON.stringify(w[0].row.doc.to) === '["p2@example.test","p5@example.test","p7@example.test"]' && w[0].row.doc.authorId === "u1" && w[0].row.doc.authorName === "Corp Dev 2" && w[0].row.doc.createdAt === NOW && /^n[0-9a-f]{16}$/.test(w[0].row.id), w);
  ok("answer holds no secret", !/test-resend-key|service-role/.test(r.text));
  ok("log: one line, deal id, count, outcome; no names, addresses or deal text", logs.length === 1 && JSON.stringify(JSON.parse(logs[0])) === JSON.stringify({ fn: "deal-alert", deal: "d1", count: 3, outcome: "sent" }) && !/example\.test|Lumen|Northwind|Corp Dev|re_/.test(logs[0]), logs);

  // the page's text is ignored: the email always comes from the saved deal
  clock = NOW + 3 * MIN; mails = [];
  db.t.deals[0].doc = { ...FULL, business: "Saved just now." };
  const r2 = await call({ action: "send", dealId: "d1", to: ["p1@example.test"], again: true, subject: "Hacked", text: "Hacked", html: "<b>hacked</b>", deal: { codename: "Hacked" } }, { db });
  ok("text sent by the page is ignored; the deal as saved now is used", r2.status === 200 && mails[0].body.subject === full.subject && /^Business description: Saved just now\.$/m.test(mails[0].body.text) && !/hacked/i.test(JSON.stringify(mails[0].body)), mails[0]?.body?.text);
  ok("one recipient: 'person'", db.writes.at(-1).row.doc.text === "New opportunity alert sent to 1 person");
  clock = NOW; }

// recipients refused
mails = []; logs = [];
{ const db = baseDb();
  for (const [name, to, re] of [["not on the list", ["p1@example.test", "zed@example.test"], /saved recipient list/], ["none", [], /at least one/], ["duplicates", ["p1@example.test", "p1@example.test"], /twice/],
    ["too many", Array.from({ length: 51 }, (_, i) => `p${i}@example.test`), /50 people/], ["not a list", "p1@example.test", /at least one/], ["a display name", ["Person 1 <p1@example.test>"], /saved recipient list/]] as [string, unknown, RegExp][]) {
    const r = await call({ action: "send", dealId: "d1", to }, { db });
    ok("refused: " + name, r.status === 400 && re.test(r.json.message), r.json);
  }
  ok("refusals send nothing and record nothing", mails.length === 0 && db.writes.length === 0);
  ok("refusals logged without addresses", logs.length === 6 && logs.every((l) => JSON.parse(l).outcome === "bad_recipients" && !/@/.test(l)), logs); }

// sent before: refused, then allowed with again
mails = [];
{ const db = baseDb({ notes: [alertNote("d1", NOW - 2 * DAY, 6)] });
  const r = await call({ action: "send", dealId: "d1", to: ["p1@example.test"] }, { db });
  ok("sent before: refused without again", r.status === 409 && r.json.error === "sent_before" && r.json.sentAt === NOW - 2 * DAY && r.json.count === 6 && mails.length === 0 && db.writes.length === 0, r.json);
  const r2 = await call({ action: "send", dealId: "d1", to: ["p1@example.test"], again: "yes" }, { db });
  ok("again must be true exactly", r2.status === 409);
  const r3 = await call({ action: "send", dealId: "d1", to: ["p1@example.test"], again: true }, { db });
  ok("sent before: allowed with again", r3.status === 200 && mails.length === 1 && db.writes.length === 1, r3.json);
  const p = await call({ action: "preview", dealId: "d1" }, { db });
  ok("preview after: latest send and two sends in all", p.json.sent.at === NOW && p.json.sent.count === 1 && p.json.sent.by === "Corp Dev 2" && p.json.sent.times === 2, p.json.sent); }

// two minutes, double click, daily ceiling
mails = []; logs = [];
{ const db = baseDb({ notes: [alertNote("d1", NOW - 90_000)] });
  const r = await call({ action: "send", dealId: "d1", to: ["p1@example.test"], again: true }, { db });
  ok("within two minutes: refused, even with again", r.status === 429 && r.json.error === "too_soon" && /two minutes/.test(r.json.message) && mails.length === 0, r.json);
  clock = NOW + 31_000;
  const r2 = await call({ action: "send", dealId: "d1", to: ["p1@example.test"], again: true }, { db });
  ok("after two minutes: sent", r2.status === 200 && mails.length === 1, r2.json);
  clock = NOW; }
mails = [];
{ const db = baseDb();
  let release: () => void = () => {}; const gate = new Promise<void>((r) => { release = r; });
  const slow = (async (url: string, init: any) => { mails.push({ url, body: JSON.parse(init.body) }); await gate; return new Response('{"id":"em"}', { status: 200 }); }) as any;
  const a = call({ action: "send", dealId: "d1", to: ["p1@example.test"] }, { db, fetch: slow });
  await new Promise((r) => setTimeout(r, 20));
  const b = await call({ action: "send", dealId: "d1", to: ["p1@example.test"] }, { db, fetch: slow });
  release(); const ra = await a;
  const c = await call({ action: "send", dealId: "d1", to: ["p1@example.test"] }, { db, fetch: slow });
  ok("double click: the second is refused while the first sends; then too soon", ra.status === 200 && b.status === 429 && b.json.error === "too_soon" && c.status === 429 && mails.length === 1 && db.writes.length === 1, [ra.status, b.json, c.json, mails.length]); }
mails = [];
{ const today = Array.from({ length: PER_DAY }, (_, i) => alertNote("dz" + i, NOW - (i + 1) * 48 * MIN));   // the oldest exactly 24 hours ago
  const db = baseDb({ notes: today });
  const r = await call({ action: "send", dealId: "d1", to: ["p1@example.test"] }, { db });
  ok(`daily ceiling: ${PER_DAY} in 24 hours refused, said plainly`, r.status === 429 && r.json.error === "daily_limit" && /30 alerts in the last 24 hours/.test(r.json.message) && mails.length === 0, r.json);
  const p = await call({ action: "preview", dealId: "d1" }, { db });
  ok("preview shows today's count", p.json.limits.sentToday === PER_DAY);
  clock = NOW + 1000;   // the oldest of the 30 is now just over 24 hours old
  const r2 = await call({ action: "send", dealId: "d1", to: ["p1@example.test"] }, { db });
  ok("daily ceiling is a rolling 24 hours", r2.status === 200 && mails.length === 1, r2.json);
  clock = NOW; }

// not set up
mails = [];
for (const [name, env, db, key] of [["no Resend key", envOf({ RESEND_API_KEY: "" }), baseDb(), "resend_key"], ["no sender", envOf({ ALERT_FROM: "" }), baseDb(), "sender"], ["no recipients", envOf(), baseDb({ settings: [recRow([])] }), "recipients"], ["no settings table", envOf(), baseDb({ settings: "missing" }), "settings_table"]] as [string, any, any, string][]) {
  const r = await call({ action: "send", dealId: "d1", to: ["p1@example.test"] }, { db, env });
  ok("send, not set up: " + name, r.status === 503 && r.json.missing.some((m: any) => m.key === key) && mails.length === 0 && db.writes.length === 0, r.json);
}
{ const r = await call({ action: "send", dealId: "d1", to: ["p1@example.test"] }, { db: baseDb(), env: envOf({ SITE_URL: undefined, ALERT_REPLY_TO: "corpdev@example.test" }) });
  ok("send without SITE_URL still sends, sentence without a link; reply-to used", r.status === 200 && !mails[0].body.html.includes("#deal/") && mails[0].body.text.trimEnd().endsWith(core.CLOSING) && mails[0].body.reply_to === "corpdev@example.test", mails[0]?.body); }

// the COR choice through the function: checked, then built like the page
mails = []; logs = [];
{ const db = baseDb();
  for (const bad of ["hide", "", 1, {}, "TBD"]) {
    const r = await call({ action: "preview", dealId: "d1", cor: bad }, { db }), r2 = await call({ action: "send", dealId: "d1", to: ["p1@example.test"], cor: bad }, { db });
    ok("COR choice checked: " + JSON.stringify(bad) + " refused (preview and send)", r.status === 400 && r2.status === 400 && /cor must be/.test(r.json.message), r.json); }
  ok("bad choices send and record nothing", mails.length === 0 && db.writes.length === 0);
  const want = tbdOf(FULL, "tbd");
  const p = await call({ action: "preview", dealId: "d1", cor: "tbd" }, { db });
  ok("preview with COR as TBD: exactly as built", p.status === 200 && p.json.html === want.html && p.json.text === want.text, p.json.text);
  ok("preview with cor show: the usual email", (await call({ action: "preview", dealId: "d1", cor: "show" }, { db })).json.html === FULL_HTML);
  const s1 = await call({ action: "send", dealId: "d1", to: ["p1@example.test"], cor: "tbd" }, { db });
  ok("send with COR as TBD: Resend gets that email; the note as usual", s1.status === 200 && mails[0].body.html === want.html && mails[0].body.text === want.text && db.writes[0].row.doc.text === "New opportunity alert sent to 1 person", s1.json); }

// the update version through the function
mails = []; logs = [];
{ const db = baseDb();
  for (const [name, extra] of [["kind", { kind: "blast" }], ["kind an object", { kind: {} }], ["changes not a list", { changes: "Stage moved" }],
    ["too many changes", { changes: Array.from({ length: 16 }, (_, i) => "x" + i) }], ["a change not text", { changes: ["ok", 5] }], ["a change too long", { changes: ["x".repeat(1001)] }]] as [string, Record<string, unknown>][]) {
    const r = await call({ action: "preview", dealId: "d1", ...extra }, { db });
    const r2 = await call({ action: "send", dealId: "d1", to: ["p1@example.test"], ...extra }, { db });
    ok("choices checked: bad " + name + " refused (preview and send)", r.status === 400 && r2.status === 400 && /kind|changes/.test(r.json.message), r.json);
  }
  ok("bad choices send and record nothing", mails.length === 0 && db.writes.length === 0);
  const want = upd({ cor: "tbd" });
  const p = await call({ action: "preview", dealId: "d1", kind: "update", cor: "tbd", changes: CHANGES }, { db });
  ok("preview of an update with COR as TBD: exactly as built", p.status === 200 && p.json.subject === "Deal update: Project Lumen" && p.json.html === want.html && p.json.text === want.text, p.json.subject);
  const p2 = await call({ action: "preview", dealId: "d1", kind: "new" }, { db });
  ok("preview with kind new spelt out: the new email; nothing sent of either version", p2.json.html === FULL_HTML && p2.json.sent === null && p2.json.sentByType.new === null && p2.json.sentByType.update === null);
  const s1 = await call({ action: "send", dealId: "d1", to: ["p1@example.test", "p2@example.test"], kind: "update", cor: "tbd", changes: CHANGES }, { db });
  ok("send an update: Resend gets the update email", s1.status === 200 && mails.length === 1 && mails[0].body.subject === "Deal update: Project Lumen" && mails[0].body.html === want.html && mails[0].body.text === want.text, s1.json);
  ok("send an update: the note says so, alertType update", db.writes.length === 1 && db.writes[0].row.doc.alertType === "update" && db.writes[0].row.doc.text === "Deal update sent to 2 people", db.writes[0]?.row?.doc);
  const pv = await call({ action: "preview", dealId: "d1" }, { db });
  ok("preview after: sent and sentByType tell the versions apart", pv.json.sent.type === "update" && pv.json.sentByType.update.count === 2 && pv.json.sentByType.new === null, pv.json); }
{ // sent before, per version: a new alert sent before doesn't stop the first update; an update sent before asks
  const old = alertNote("d1", NOW - 2 * DAY, 6), upNote = { ...alertNote("d1", NOW - DAY, 2), id: "nup" }; upNote.doc = { ...upNote.doc, alertType: "update", text: "Deal update sent to 2 people" };
  let db = baseDb({ notes: [old] }); mails = [];
  const a = await call({ action: "send", dealId: "d1", to: ["p1@example.test"], kind: "update", changes: ["x"] }, { db });
  ok("sent before (new only): the first update goes without again", a.status === 200 && mails.length === 1 && db.writes[0].row.doc.alertType === "update", a.json);
  const n1 = await call({ action: "send", dealId: "d1", to: ["p1@example.test"] }, { db: baseDb({ notes: [old] }) });
  ok("sent before (new): another new alert still asks (an old note without alertType is a new alert)", n1.status === 409 && n1.json.alertType === "new" && n1.json.sentAt === NOW - 2 * DAY, n1.json);
  db = baseDb({ notes: [old, upNote] }); mails = [];
  const b = await call({ action: "send", dealId: "d1", to: ["p1@example.test"], kind: "update", changes: ["x"] }, { db });
  ok("sent before (update): asks, says it's an update, sends nothing", b.status === 409 && b.json.alertType === "update" && /deal update was sent before/.test(b.json.message) && b.json.sentAt === NOW - DAY && b.json.count === 2 && mails.length === 0, b.json);
  const c = await call({ action: "send", dealId: "d1", to: ["p1@example.test"], kind: "update", changes: ["x"], again: true }, { db });
  ok("sent before (update): sent with again", c.status === 200 && mails.length === 1, c.json);
  const p = await call({ action: "preview", dealId: "d1" }, { db: baseDb({ notes: [old, upNote] }) });
  ok("preview: the latest of each version", p.json.sentByType.new.at === NOW - 2 * DAY && p.json.sentByType.new.times === 1 && p.json.sentByType.update.at === NOW - DAY && p.json.sent.type === "update", p.json.sentByType); }

// Resend errors in plain words; nothing recorded
for (const [status, body, re] of [[403, '{"statusCode":403,"message":"The example.test domain is not verified.","name":"validation_error"}', /sending domain isn't verified/], [401, '{"message":"API key is invalid"}', /check RESEND_API_KEY/],
  [422, '{"message":"Invalid `from` field."}', /sender address/], [429, '{"message":"Too many requests"}', /sending limit/], [500, "<html>oops</html>", /Resend had a problem/]] as [number, string, RegExp][]) {
  mails = []; logs = [];
  const db = baseDb();
  const r = await call({ action: "send", dealId: "d1", to: ["p1@example.test"] }, { db, fetch: resendFail(status, body) });
  ok(`Resend ${status}: plain words, Resend's reason, nothing recorded`, r.status === 502 && re.test(r.json.message) && r.json.message.includes(`status ${status}`) && db.writes.length === 0 && logs.length === 1 && JSON.parse(logs[0]).outcome === `resend_${status}`, r.json);
}
{ const db = baseDb(); const r = await call({ action: "send", dealId: "d1", to: ["p1@example.test"] }, { db, fetch: resendFail(400, '{"message":"bad key re_abcdef123 here"}') });
  ok("a key-like string in Resend's answer is hidden", !r.text.includes("re_abcdef123") && r.text.includes("[hidden]"), r.json); }
{ const db = baseDb(); const r = await call({ action: "send", dealId: "d1", to: ["p1@example.test"] }, { db, fetch: (async () => { throw new TypeError("network down"); }) as any });
  ok("Resend unreachable: says so, nothing recorded", r.status === 502 && /Couldn't reach Resend/.test(r.json.message) && db.writes.length === 0, r.json); }
{ const db = fakeDb({ deals: [dealRow("d1", FULL)], settings: [recRow(PEOPLE)], failInsert: true }); mails = [];
  const r = await call({ action: "send", dealId: "d1", to: ["p1@example.test"] }, { db });
  ok("sent but the note couldn't be saved: says so", r.status === 200 && r.json.sent === true && r.json.noted === false && /couldn't be saved/.test(r.json.message) && mails.length === 1, r.json); }
{ const db = fakeDb({ deals: [dealRow("d1", FULL)], settings: [recRow(PEOPLE)], failNotes: true }); mails = [];
  const r = await call({ action: "send", dealId: "d1", to: ["p1@example.test"] }, { db });
  ok("notes unreadable: nothing sent (can't check limits)", r.status === 500 && mails.length === 0, r.json); }
{ const r = await call({ action: "preview", dealId: "d1" }, { db: { from() { throw new Error("SUPABASE_SERVICE_ROLE_KEY=service-role-test-secret exploded"); } } });
  ok("unexpected failure: plain message, no internals", r.status === 500 && !/service-role|exploded/.test(r.text), r.text); }
ok("CORS preflight", (await handle(new Request("https://x.example.test/", { method: "OPTIONS" }), { env: envOf(), fetch: resendOk })).status === 200);

// pure helpers
ok("resendReason without a body", resendReason(503, "") === "Resend had a problem. Try again in a few minutes. (status 503)", resendReason(503, ""));
ok("oneLine trims and cuts", oneLine("  a\tb\r\nc  ", 3) === "a b" && oneLine(null) === "");

// ---- 9. The page's copy of the builder (web/index.html, ALERT_MAIL) is identical to the function's
// The page builds the email itself so the alert works with no function deployed. Both builders run on the same deals
// here and must match byte for byte: change one and this fails until the other follows.
const PAGE_SRC = await Deno.readTextFile(new URL("../../web/index.html", import.meta.url));
const pb = PAGE_SRC.indexOf("// alert-email-begin"), pe = PAGE_SRC.indexOf("// alert-email-end");
ok("page builder: found in web/index.html between its markers", pb > 0 && pe > pb);
// deno-lint-ignore no-explicit-any
const PAGE: any = new Function(PAGE_SRC.slice(pb, pe) + "\nreturn ALERT_MAIL;")();
const both = (deal: Record<string, unknown>, o: { id?: string; site?: string; now?: number; by?: string } = {}) => {
  const input = { deal, id: o.id ?? "d1", siteUrl: o.site === undefined ? SITE : o.site, now: o.now ?? NOW, sentBy: o.by ?? "Corp Dev 2" };
  return [JSON.stringify(buildAlert(structuredClone(input))), JSON.stringify(PAGE.buildAlert(structuredClone(input)))];
};
const same = (name: string, deal: Record<string, unknown>, o: { id?: string; site?: string; now?: number; by?: string } = {}) => {
  const [f, p] = both(deal, o);
  let at = 0; while (at < f.length && f[at] === p[at]) at++;
  ok("page builder = function builder: " + name, f === p, f === p ? "" : { at, fn: f.slice(Math.max(0, at - 80), at + 80), page: p.slice(Math.max(0, at - 80), at + 80) });
};
{ const p = PAGE.buildAlert({ deal: FULL, id: "d1", siteUrl: SITE, now: NOW, sentBy: "Corp Dev 2" });
  ok("page builder: the full deal's HTML is the fixture, byte for byte", p.html === FULL_HTML);
  ok("page builder: the full deal's text and subject", p.text === FULL_TEXT && p.subject === full.subject); }
same("full deal (the snapshot)", FULL);
same("sparse deal", SPARSE);
same("profile and other docs", { ...FULL, links: LINKS });
same("links saved before the split", { ...FULL, links: OLD });
same("links that can't be used", { ...FULL, links: BAD });
same("hostile link labels", { ...FULL, links: [{ label: HOST + "\r\nx", url: "https://docs.example.test/\"'<>", type: "profile" }] });
same("no link (no site address)", FULL, { site: "" });
same("site address not a web address", FULL, { site: "javascript:alert(1)" });
same("site address with path, query and hash", FULL, { site: "https://tracker.example.test/desk/index.html?x=1#ceo" });
same("http site (a local copy)", FULL, { site: "http://localhost:8080/" });
same("hostile values", { codename: "Project <b>Bold</b>\r\nBcc: spy@example.test", target: HOST, business: "<script>alert(1)</script>\nSecond & 'third'\u2028x", opportunity: HOST + "\n\n\n\nend\u0007",
  ownership: "Line one\nLine two\u2028three", website: "javascript:alert(1)", sellsideAdvisor: "\u0007Bell", stage: "<i>LOI</i>", process: "Whatever <b>", ndaDate: "<2026-11-05>", cor: "<1>", gwp: "1e3" });
same("hostile id", FULL, { id: "d 1/#x\"<'" });
same("hostile login name", FULL, { by: HOST + "\r\nBcc: x@example.test" });
same("no login name", FULL, { by: "" });
same("codename only", { codename: "Project Quill" });
same("target only", { target: "Fable & Finch Re" });
same("no name (the error)", { codename: "", target: " \n " });
same("very long", { codename: "C".repeat(300), target: "T", business: "Long ".repeat(400), opportunity: "Long ".repeat(400), ownership: "Long ".repeat(400) });
same("wide characters", { codename: "東".repeat(200), target: "Ünïcödé 🚀 Re", business: "emoji 🚀 and accents é" });
same("old stages", { codename: "K", stage: "IOI" }); same("old stages 2", { codename: "K", stage: "Signed" });
same("figures: zero, negative, strings, junk", { codename: "K", gwp: 0, equity: -50, netIncome: "30", cor: "97.25" });
same("figures: small and NaN", { codename: "K", gwp: 6.5, equity: NaN, cor: "n/d", netIncome: "abc" });
same("ROE rounding to minus zero", { codename: "K", equity: 1000, netIncome: -0.0001 });
same("dates: this year, other years, not dates", { codename: "K", ndaDate: "2026-11-05", ioiDate: "2025-10-02", loiDate: "2026-13-45", bidDeadline: "soon" });
same("a different 'now' (year rolls over)", FULL, { now: Date.parse("2027-01-02T23:59:00Z") });
for (const w of ["data:text/html,hi", "ftp://x.example.test/", "https://user:pw@x.example.test/", "northwind", "https://a b.example.test/", "http://old.example.test/"]) same("website " + w, { codename: "K", website: w });
{ const both2 = (deal: Record<string, unknown>, extra: Record<string, unknown>) => { const input = { deal, id: "d1", siteUrl: SITE, now: NOW, sentBy: "Corp Dev 2", ...extra };
    return [JSON.stringify(buildAlert(structuredClone(input))), JSON.stringify(PAGE.buildAlert(structuredClone(input)))]; };
  const LISTS = { ...FULL, business: "One.\n- Two & <b>three</b>\n\n• Four", opportunity: HOST + "\nsecond" };
  for (const [name, deal] of [["full", FULL], ["lists", LISTS], ["sparse Screening", SPARSE], ["no COR", { ...FULL, cor: "" }]] as [string, Record<string, unknown>][]) {
    for (const cor of ["show", "tbd", "junk"]) { const [f, p] = both2(deal, { cor });
      ok(`page builder = function builder: ${name}, COR ${cor}`, f === p, f === p ? "" : { f: f.slice(0, 200), p: p.slice(0, 200) }); }
    for (const cor of ["show", "tbd"]) { const [f, p] = both2(deal, { kind: "update", cor, changes: [...CHANGES, HOST, "<script>x</script>\r\nBcc: y@example.test"] });
      ok(`page builder = function builder: ${name}, update, COR ${cor}`, f === p, f === p ? "" : { f: f.slice(0, 200), p: p.slice(0, 200) }); } }
  for (const ch of [undefined, [], "text", [1, 2], Array.from({ length: 40 }, (_, i) => "line " + i)]) { const [f, p] = both2(FULL, { kind: "update", changes: ch }); ok("page builder = function builder: update, changes " + JSON.stringify(ch)?.slice(0, 30), f === p); }
  for (const v of ["Quick hit", "Premium Franchise", "Careful consideration", "White Elephant", "TBC", "NA", HOST, ""]) for (const kind of ["new", "update"]) {
    const [f, p] = both2({ ...FULL, vision2030: v }, { kind, changes: ["x"] }); ok("page builder = function builder: V2030 " + JSON.stringify(v) + ", " + kind, f === p); }
  ok("page exports the same V2030 table", JSON.stringify(PAGE.V2030) === JSON.stringify(core.V2030));
  ok("page exports the same limits", PAGE.CHANGES_MAX === core.CHANGES_MAX && PAGE.CHANGE_LEN === core.CHANGE_LEN);
  ok("page exports the same stage wording", PAGE.stageLabel("Screening") === "Teaser / NDA" && PAGE.stageLabel("LOI") === "LOI" && PAGE.hasCor({ cor: 94 }) && !PAGE.hasCor({ cor: "" })); }
{ let bad = 0, first: unknown = null;
  for (let mask = 0; mask < 1 << GROUPS.length; mask++) {
    const d: Record<string, unknown> = { ...FULL };
    for (const [, ks] of GROUPS.filter((_, i) => mask & (1 << i))) for (const k of ks) d[k] = mask % 3 === 0 ? "" : mask % 3 === 1 ? undefined : null;
    const [f, p] = both(d); if (f !== p) { bad++; first ??= mask; }
  }
  ok("page builder = function builder: all 1024 combinations of empty lines", bad === 0, { bad, first }); }
{ const doc = { recipients: [{ name: "Ann Example", email: "ann@example.test" }, { name: "Bo <Test>", email: "BO@Example.test" }, { name: "Dup", email: "ann@example.test" }, { name: "Bad", email: "not-an-email" },
    { name: "Inj", email: "evil@example.test\r\nBcc: x@example.test" }, { email: "dee@example.test" }, ...Array.from({ length: 60 }, (_, i) => ({ email: `p${i}@example.test` }))] };
  ok("page recipients cleaned exactly as the function cleans them", JSON.stringify(PAGE.cleanRecipients(doc)) === JSON.stringify(cleanRecipients(doc)) && PAGE.cleanRecipients(doc).length === 50 && JSON.stringify(PAGE.cleanRecipients(null)) === "[]"); }

// The page's own parts: the footer in the reader's time zone, and the fragment for pasting
{ const st = PAGE.localStamp(NOW, "Europe/London"), ny = PAGE.localStamp(NOW, "America/New_York"), tk = PAGE.localStamp(NOW, "Asia/Tokyo");
  ok("local time with the zone named", st === "11 Dec 2026 at 10:00 GMT" && ny === "11 Dec 2026 at 05:00 EST" && /^11 Dec 2026 at 19:00 \S+$/.test(tk), [st, ny, tk]);
  const p = PAGE.buildAlert({ deal: FULL, id: "d1", siteUrl: SITE, now: NOW, sentBy: "Corp Dev 2", stamp: ny });
  ok("stamp: only the footer's time differs from the function's email", p.html === FULL_HTML.replace("on 11 Dec 2026 at 10:00 UTC.", "on 11 Dec 2026 at 05:00 EST.") && p.text === FULL_TEXT, p.html.match(/Sent by[^<]*/)?.[0]);
  const h = PAGE.buildAlert({ deal: FULL, id: "d1", siteUrl: SITE, now: NOW, sentBy: "x", stamp: "<b>\r\nnow</b>" });
  ok("stamp: escaped and kept to one line", h.html.includes("on &lt;b&gt; now&lt;/b&gt;.<br>")); }
const fragOK = (f: string) => f.startsWith('<table role="presentation" width="600"') && f.endsWith("</table>")
  && !/<html|<head|<body|<style|<title|<meta|<img|<script|<link|display:none|mso-hide|class=|url\(|@media/i.test(f);
{ const f = PAGE.pasteFragment(FULL_HTML);
  ok("paste fragment: the card only, no document parts, styles, classes, preheader or images", fragOK(f), f.slice(0, 200));
  const tables = [...f.matchAll(/<table[^>]*>/g)].map((m) => m[0]);
  ok("paste fragment: layout tables are presentation tables, widths as attributes where set", tables.length === 6 && tables.every((t) => /role="presentation"/.test(t)) && tables.every((t) => !/style="[^"]*width:/.test(t) || /\swidth="/.test(t)), tables);
  ok("paste fragment: cells with a width carry it as an attribute", [...f.matchAll(/<td[^>]*>/g)].map((m) => m[0]).every((t) => !/style="[^"]*(?:^|;|")width:/.test(t) || /\swidth="/.test(t)));
  ok("paste fragment: every element's look is inline (style or attributes)", [...f.matchAll(/<(div|td|a)\b([^>]*)>/g)].every((m) => /style="/.test(m[2]) || /bgcolor=/.test(m[2])));
  const strip = (s: string) => s.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
  const bodyOnly = FULL_HTML.slice(FULL_HTML.indexOf("<body"), FULL_HTML.indexOf("</body>")).replace(/<div style="display:none[^]*?<\/div>/, "");
  ok("paste fragment: the same visible text as the email", strip(f) === strip(bodyOnly), [strip(f).slice(0, 120), strip(bodyOnly).slice(0, 120)]);
  ok("paste fragment: the same links (website, and the deal page twice)", [...f.matchAll(/href="([^"]*)"/g)].map((m) => m[1]).join(",") === "https://northwind.example.test/,https://tracker.example.test/#deal/d1,https://tracker.example.test/#deal/d1");
  const hostile = PAGE.buildAlert({ deal: { codename: HOST, target: HOST, business: "<script>x</script>", website: "javascript:alert(1)" }, id: "d1", siteUrl: SITE, now: NOW, sentBy: HOST });
  const hf = PAGE.pasteFragment(hostile.html);
  ok("paste fragment, hostile values: still escaped, no tag or class from a value", fragOK(hf) && hf.includes("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;&amp;&quot;&#39;") && !/<img|<script|href="javascript/i.test(hf)
    && ![...hf.matchAll(/<([a-z]+)/gi)].some((m) => !["table", "tr", "td", "div", "a", "br"].includes(m[1].toLowerCase())), [...new Set([...hf.matchAll(/<([a-z]+)/gi)].map((m) => m[1]))]);
  ok("paste fragment of the sparse and no-link emails", fragOK(PAGE.pasteFragment(sparse.html)) && fragOK(PAGE.pasteFragment(nolink.html)) && !PAGE.pasteFragment(nolink.html).includes("href=\"https://tracker"));
  ok("paste fragment of something else: empty", PAGE.pasteFragment("<p>hi</p>") === "" && PAGE.pasteFragment(undefined) === ""); }
await Deno.writeTextFile(new URL("../out/dealalert_paste.html", import.meta.url), PAGE.pasteFragment(FULL_HTML));

console.log(`${pass} passed, ${fail} failed`); if (fail) Deno.exit(1);
