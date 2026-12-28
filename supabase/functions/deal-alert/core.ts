// Opportunity alert email for a deal, in two versions: "new" (New Acquisition Opportunity Alert) and "update" (Deal
// update, with a "What's changed" list). Pure functions, no I/O, so they can be tested on their own.
// The email is built from the deal as saved (the function reads it from the database) and SITE_URL. The only things
// the page chooses are the version (kind), whether the combined ratio reads "TBD" (cor) and, for an update, the lines
// of "What's changed": plain text lines, each cleaned to one line, cut and HTML-escaped like every other value. Every
// value is HTML-escaped; the links are SITE_URL#deal/<id>, the website, and the deal's Profile and Other docs links.
// web/index.html has a copy of buildAlert (ALERT_MAIL) so the alert works with no function deployed. Keep the two
// identical: tests/functions/dealalert_test.ts runs both on the same deals and fails if they differ by one byte.

export type Deal = Record<string, unknown>;
export type Recipient = { name: string; email: string };
export type Empty = { field: string; label: string };
export type Alert = { subject: string; text: string; html: string; empty: Empty[]; link: string; linkMissing: boolean };
export type AlertInput = { deal: Deal; id: string; siteUrl?: string; now: number; sentBy?: string; kind?: unknown; cor?: unknown; changes?: unknown };

export const SUBJECT_PREFIX = "New Acquisition Opportunity Alert: ";
export const UPDATE_PREFIX = "Deal update: ";
export const CHANGES_MAX = 15;      // lines of "What's changed" at most
export const CHANGE_LEN = 300;      // characters a line at most
export const SUBJECT_MAX = 150;
export const MAX_RECIPIENTS = 50;
export const PROCESSES = ["Bank-led auction", "Bilateral", "Proprietary", "Other"];
const STAGE_ALIAS: Record<string, string> = { IOI: "LOI", Signed: "Closed" };
/** The email's wording for a tracker stage, where it differs (the tracker itself keeps its names). */
export const STAGE_LABELS: Record<string, string> = { Screening: "Teaser / NDA" };
export const stageLabel = (s: string) => STAGE_LABELS[s] ?? s;
/** The V2030 category choices (deal field vision2030), in the editor's order, with the colour of their tag (white
    bold text on it passes WCAG AA). TBC and NA have no colour; nor has any other stored value, which shows as text. */
export const V2030: { label: string; colour: string }[] = [
  { label: "Quick hit", colour: "#00857C" }, { label: "Premium Franchise", colour: "#00857C" },
  { label: "Careful consideration", colour: "#B4531A" }, { label: "White Elephant", colour: "#B3261E" },
  { label: "TBC", colour: "" }, { label: "NA", colour: "" }];
export const v2030Colour = (v: unknown) => V2030.find((x) => x.label === v)?.colour ?? "";
export const CLOSING = "For the latest deal information, materials, status, and next steps, view the Active Deals Portal.";
const PORTAL = "Active Deals Portal";

/** One line of plain text: control characters and line breaks become spaces, runs of spaces collapse, cut at max. */
export function oneLine(v: unknown, max = 300): string {
  const s = String(v ?? "").replace(/[\u0000-\u001F\u007F-\u009F\u2028\u2029]/g, " ").replace(/\s+/g, " ").trim();
  const cps = Array.from(s);
  return cps.length > max ? cps.slice(0, max).join("").trimEnd() : s;
}
export const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const has = (v: unknown) => v !== "" && v != null && !(typeof v === "number" && isNaN(v)) && !isNaN(Number(v)) && String(v).trim() !== "";

/** House style: $M with commas, one decimal under 10. */
export function money(v: unknown): string {
  const n = Number(v); if (n === 0) return "$0M";
  const a = Math.abs(n);
  return (n < 0 ? "-" : "") + "$" + (a < 10 ? a.toFixed(1) : Math.round(a).toLocaleString("en-US")) + "M";
}
const pct = (n: number) => (Object.is(Number(n.toFixed(1)), -0) ? 0 : n).toFixed(1) + "%";

/** House date style: "5 Nov", with the year when it isn't the current year. */
export function fmtDate(s: unknown, now: number): string {
  const v = String(s ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return "";
  const d = new Date(v + "T00:00:00Z"); if (isNaN(d.getTime())) return "";
  const yr = d.getUTCFullYear() !== new Date(now).getUTCFullYear();
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC", ...(yr ? { year: "numeric" as const } : {}) });
}

/** http(s) addresses only, no credentials; anything else (javascript:, data:, a bare word) gives "". */
export function webAddress(v: unknown): string {
  const s = String(v ?? "").trim(); if (!s || /\s/.test(s) || s.length > 300) return "";
  try { const u = new URL(s); return (u.protocol === "https:" || u.protocol === "http:") && !u.username && !u.password ? u.href : ""; } catch { return ""; }
}

/** SITE_URL as the base for links: https or http, no query or fragment, no trailing slash. "" when not usable. */
export function siteBase(v: unknown): string {
  const s = webAddress(v); if (!s) return "";
  const u = new URL(s); u.hash = ""; u.search = "";
  return u.href.replace(/[?#]+$/, "").replace(/\/+$/, "");
}
/** A deal's saved links as the email's rows: its profile, or its other docs (the page's rule: a link saved before the two
    were split is the profile when its label says so). http(s) addresses only, no credentials; 20 at most of each. */
export const LINKS_MAX = 20;
export function docLinks(v: unknown, profile: boolean): { label: string; url: string }[] {
  const out: { label: string; url: string }[] = [];
  for (const l of (Array.isArray(v) ? v : []) as Record<string, unknown>[]) {
    if (!l || typeof l !== "object") continue;
    if ((l.type ? l.type === "profile" : /profile/i.test(String(l.label ?? ""))) !== profile) continue;
    let url = "";
    try { const u = new URL(String(l.url ?? "").trim()); if ((u.protocol === "https:" || u.protocol === "http:") && !u.username && !u.password && u.href.length <= 2000) url = u.href; } catch { /* not an address */ }
    if (url && out.length < LINKS_MAX) out.push({ label: oneLine(l.label, 120), url });
  }
  return out;
}
export const dealLink = (site: string, id: string) => (site ? `${site}/#deal/${encodeURIComponent(id)}` : "");

/** The name the alert goes by: the codename, otherwise the target. */
export const alertName = (d: Deal) => oneLine(d.codename, 200) || oneLine(d.target, 200);

export function subjectFor(d: Deal, update = false): string {
  const s = Array.from((update ? UPDATE_PREFIX : SUBJECT_PREFIX) + alertName(d));
  return (s.length > SUBJECT_MAX ? s.slice(0, SUBJECT_MAX).join("") : s.join("")).trimEnd();
}

export const hasCor = (d: Deal) => has(d.cor);
export function keyFinancials(d: Deal, corTbd = false): { text: string; empty: Empty[] } {
  const parts: string[] = [], empty: Empty[] = [];
  if (has(d.gwp)) parts.push(`GWP ${money(d.gwp)}`); else empty.push({ field: "gwp", label: "GWP" });
  if (has(d.equity)) parts.push(`Book value ${money(d.equity)}`); else empty.push({ field: "equity", label: "Book value (equity)" });
  if (has(d.cor)) parts.push(`COR ${corTbd ? "TBD" : pct(Number(d.cor))}`); else empty.push({ field: "cor", label: "COR (combined ratio)" });
  const eq = Number(d.equity);
  if (has(d.netIncome) && has(d.equity) && eq > 0) parts.push(`ROE ${pct(Number(d.netIncome) / eq * 100)} (derived)`);
  else empty.push({ field: has(d.netIncome) ? "equity" : "netIncome", label: has(d.netIncome) ? "ROE (needs equity above zero)" : "ROE (needs net income and equity)" });
  return { text: parts.join(" | "), empty };
}

export const DATE_PARTS: [string, string][] = [["ndaDate", "NDA"], ["ioiDate", "IOI"], ["loiDate", "LOI"], ["bidDeadline", "Bid deadline"]];
export function keyDates(d: Deal, now: number): { text: string; empty: Empty[] } {
  const parts: string[] = [], empty: Empty[] = [];
  for (const [k, l] of DATE_PARTS) { const f = fmtDate(d[k], now); if (f) parts.push(`${l} ${f}`); else empty.push({ field: k, label: l === "Bid deadline" ? "Bid deadline" : `${l} date` }); }
  return { text: parts.join(" | "), empty };
}

/** Key Financials as tiles for the HTML part: only the parts with a figure. */
export function financialTiles(d: Deal, corTbd = false): { figure: string; label: string }[] {
  const t: { figure: string; label: string }[] = [];
  if (has(d.gwp)) t.push({ figure: money(d.gwp), label: "GWP" });
  if (has(d.equity)) t.push({ figure: money(d.equity), label: "Book value" });
  if (has(d.cor)) t.push({ figure: corTbd ? "TBD" : pct(Number(d.cor)), label: "COR" });
  if (has(d.netIncome) && has(d.equity) && Number(d.equity) > 0) t.push({ figure: pct(Number(d.netIncome) / Number(d.equity) * 100), label: "ROE (derived)" });
  return t;
}

/** Longer text as its lines: control characters go, each line is cleaned, blank lines dropped, cut at max in all.
    Several lines become a list, so a bullet typed at the start of a line ("- ", "* ", "• ") is dropped then. */
export function textLines(v: unknown, max: number): string[] {
  const s = Array.from(String(v ?? "").replace(/\r\n?/g, "\n").replace(/[\u2028\u2029]/g, "\n").replace(/[\u0000-\u0009\u000B-\u001F\u007F-\u009F]/g, " ")
    .split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n"));
  const lines = (s.length > max ? s.slice(0, max).join("").trimEnd() : s.join("")).split("\n").filter(Boolean);
  return lines.length > 1 ? lines.map((l) => l.replace(/^[-*\u2022\u00B7]\s+/, "").trim()).filter(Boolean) : lines;
}
/** The "What's changed" lines the page sends: strings only, one line each, cut, at most CHANGES_MAX. */
export function changeList(v: unknown): string[] {
  return (Array.isArray(v) ? v : []).filter((x) => typeof x === "string").map((x) => oneLine(x, CHANGE_LEN).replace(/^[-*\u2022\u00B7]\s+/, "").trim())
    .filter(Boolean).slice(0, CHANGES_MAX);
}
function when(now: number): string {
  const d = new Date(now);
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) + " at " + d.toISOString().slice(11, 16) + " UTC";
}

// House colours, from the page's CSS variables
const C = { ink: "#262166", magenta: "#EB008C", blue: "#00539E", tile: "#EEEEF5", alt: "#F5F5FA", grid: "#D9DCE6", muted: "#5F5F6B", white: "#FFFFFF" };
const STRIPE = ["#262166", "#944599", "#EB008C", "#0081C3", "#00539E", "#00857C"];
const FONT = "Arial,Helvetica,sans-serif";

/** Builds the alert, or says why it can't be built. sentBy is the Corp Dev login sending it (for the footer).
    kind "update" builds the Deal update version with `changes` as its "What's changed" list; cor "tbd" shows the
    combined ratio as TBD. Anything else gives the new-opportunity version with the figure. */
export function buildAlert(input: AlertInput): Alert | { error: string } {
  const { deal: d, id, now } = input;
  const name = alertName(d);
  if (!name) return { error: "This deal has no target or codename, so the alert has nothing to name it by. Add one in the editor and save first." };
  const update = input.kind === "update", corTbd = input.cor === "tbd" && has(d.cor), changes = update ? changeList(input.changes) : [];
  const target = oneLine(d.target, 200);
  const websiteRaw = oneLine(d.website, 300), website = webAddress(websiteRaw);
  const process = PROCESSES.includes(String(d.process ?? "")) ? String(d.process) : "";
  const stageRaw = oneLine(d.stage, 60), stage = stageLabel(STAGE_ALIAS[stageRaw] ?? stageRaw);
  const kf = keyFinancials(d, corTbd), kd = keyDates(d, now);
  const one = (field: string, label: string, value: string) => (value ? [] : [{ field, label }]);
  const td = (style: string) => `font-family:${FONT};${style}`;
  // A list Outlook renders: list markup with every style inline, the indent as a margin (Outlook ignores padding there)
  const ulOf = (items: string[]) => `<ul style="${td(`margin:0 0 0 20px;padding:0;color:${C.ink}`)}">${items.map((x, i) => `<li style="${td(`margin:0 0 ${i < items.length - 1 ? 4 : 0}px 0;padding:0;font-size:15px;line-height:22px;color:${C.ink}`)}">${x}</li>`).join("")}</ul>`;
  const ul = (items: string[]) => ulOf(items.map(esc));
  const long = (label: string, field: string, v: unknown): Line => {
    const ls = textLines(v, 600);
    return { label, value: ls.join(" "), list: ls.length > 1 ? ls : undefined, html: ls.length > 1 ? ul(ls) : esc(ls[0] ?? ""), missing: one(field, label, ls.join(" ")) };
  };
  // Profile and Other docs: each link by its label; in the plain text the address follows. No links, no row.
  const docs = (label: string, profile: boolean): Line => {
    const ls = docLinks(d.links, profile);
    const a = ls.map((l) => `<a href="${esc(l.url)}" target="_blank" style="color:${C.blue};text-decoration:underline;word-break:break-word">${esc(l.label || (profile ? "Open profile" : "Open document"))}</a>`);
    const t = ls.map((l) => (l.label && l.label !== label ? `${l.label}: ${l.url}` : l.url));
    return { label, value: t.join(" "), list: t.length > 1 ? t : undefined, html: a.length > 1 ? ulOf(a) : a[0] ?? "", missing: [] };
  };

  // In the owner's order. "missing" is what the preview lists as empty and left out; Key Financials and Key Dates
  // list each missing part (their line goes only when every part is missing).
  type Line = { label: string; value: string; html?: string; list?: string[]; missing: Empty[] };
  const lines: Line[] = [
    { label: "Target", value: target || name, missing: one("target", "Target (the codename is used instead)", target) },
    // A website that isn't a plain http(s) address is shown as text, never as a link
    { label: "Website", value: websiteRaw, html: website ? `<a href="${esc(website)}" target="_blank" style="color:${C.blue};text-decoration:underline;word-break:break-all">${esc(website)}</a>` : esc(websiteRaw), missing: one("website", "Website", websiteRaw) },
    long("Business description", "business", d.business),
    { label: "Key Financials", value: kf.text, missing: kf.empty },
    { label: "Seller / Ownership", value: oneLine(d.ownership, 200), missing: [] },
    long("Strategic rationale", "opportunity", d.opportunity),
    { label: "Process", value: process, missing: [] },
    { label: "Advisor / Bank", value: oneLine(d.sellsideAdvisor, 200), missing: [] },
    { label: "Stage", value: stage, missing: [] },
    { label: "V2030 category", value: oneLine(d.vision2030, 60), missing: [] },
    { label: "Key Dates", value: kd.text, html: esc(kd.text).split(" | ").join("<br>"), missing: kd.empty },
    docs("Profile", true),
    docs("Other docs", false),
  ];
  const FIELD: Record<string, [string, string]> = { "Seller / Ownership": ["ownership", "Seller / Ownership"],
    Process: ["process", "Process"], "Advisor / Bank": ["sellsideAdvisor", "Advisor / Bank (sell-side advisor)"], Stage: ["stage", "Stage"],
    "V2030 category": ["vision2030", "V2030 category"] };
  for (const l of lines) if (FIELD[l.label]) l.missing = one(FIELD[l.label][0], FIELD[l.label][1], l.value);
  const empty = lines.flatMap((l) => l.missing);
  const shown = lines.filter((l) => l.value);

  const site = siteBase(input.siteUrl), link = dealLink(site, id);
  const subject = subjectFor(d, update);
  const bullets = (xs: string[]) => xs.map((x) => `- ${x}`).join("\n");
  const text = [subject, ...(changes.length ? [`What's changed:\n${bullets(changes)}`] : []), ...shown.map((l) => (l.list ? `${l.label}:\n${bullets(l.list)}` : `${l.label}: ${l.value}`)), CLOSING + (link ? `\n${link}` : "")].join("\n") + "\n";

  // ---- HTML: tables, inline styles and bgcolor attributes so Outlook, Gmail and Apple Mail agree; no images or
  // external anything. The <style> block only stacks tiles and rows on phones; without it the email still reads.
  const changeBox = changes.length ? `
<tr><td class="pad" style="padding:20px 32px 0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%"><tr><td bgcolor="${C.alt}" style="${td(`background-color:${C.alt};border-left:4px solid ${C.magenta};padding:12px 16px;color:${C.ink}`)}">
<div style="${td(`font-size:13px;line-height:20px;font-weight:bold;color:${C.ink};padding-bottom:6px`)}">What's changed</div>
${ul(changes)}
</td></tr></table></td></tr>` : "";
  const tiles = financialTiles(d, corTbd);
  const tw = tiles.length ? Math.floor((100 - (tiles.length - 1) * 2) / tiles.length) : 0;
  const tileRow = tiles.length ? `
<tr><td class="pad" style="padding:20px 32px 4px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%"><tr>
${tiles.map((t, i) => `${i ? `<td class="tgap" width="2%" style="width:2%;font-size:0;line-height:0">&nbsp;</td>` : ""}<td class="tile" width="${tw}%" valign="top" bgcolor="${C.tile}" style="${td(`width:${tw}%;background-color:${C.tile};padding:14px 12px;color:${C.ink}`)}">
<div style="${td(`font-size:22px;line-height:26px;font-weight:bold;color:${C.ink};white-space:nowrap`)}">${esc(t.figure)}</div>
<div style="${td(`font-size:12px;line-height:16px;color:${C.muted};padding-top:4px`)}">${esc(t.label)}</div></td>`).join("\n")}
</tr></table></td></tr>` : "";
  const rows = shown.filter((l) => l.label !== "Key Financials").map((l, i) => `<tr>
<td class="lab" width="150" valign="top" style="${td(`width:150px;padding:11px 14px 10px 0;${i ? `border-top:1px solid ${C.grid};` : ""}font-size:13px;line-height:20px;color:${C.muted};font-weight:bold`)}">${esc(l.label)}</td>
<td class="val" valign="top" style="${td(`padding:10px 0;${i ? `border-top:1px solid ${C.grid};` : ""}font-size:15px;line-height:22px;color:${C.ink};word-wrap:break-word;overflow-wrap:anywhere`)}">${l.html ?? esc(l.value)}</td></tr>`).join("\n");
  // The stage pill, and beside it the V2030 category as a coloured tag (its label written on it); a value without a
  // colour (TBC, NA, anything else) has no tag and reads in its row only
  const v2 = oneLine(d.vision2030, 60), v2c = v2030Colour(v2);
  const pillCell = stage ? `<td style="${td(`border:1px solid ${C.ink};padding:3px 10px;font-size:12px;line-height:16px;font-weight:bold;color:${C.ink}`)}">Stage: ${esc(stage)}</td>` : "";
  const tagCell = v2c ? `<td bgcolor="${v2c}" style="${td(`background-color:${v2c};border:1px solid ${v2c};padding:3px 10px;font-size:12px;line-height:16px;font-weight:bold;color:${C.white}`)}">${esc(v2)}</td>` : "";
  const pill = pillCell || tagCell ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:10px"><tr>${pillCell}${pillCell && tagCell ? `<td width="8" style="width:8px;font-size:0;line-height:0">&nbsp;</td>` : ""}${tagCell}</tr></table>` : "";
  const subName = oneLine(d.codename, 200) && target ? `<div style="${td(`font-size:16px;line-height:22px;color:${C.ink};padding-top:4px`)}">${esc(target)}</div>` : "";
  const button = link ? `
<tr><td class="pad" style="padding:24px 32px 4px">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="${C.ink}" style="background-color:${C.ink}">
<a href="${esc(link)}" target="_blank" style="${td(`display:inline-block;padding:13px 24px;font-size:15px;line-height:20px;font-weight:bold;color:${C.white};text-decoration:none`)}">Open the Active Deals Portal</a>
</td></tr></table></td></tr>` : "";
  const closing = link
    ? esc(CLOSING.slice(0, CLOSING.indexOf(PORTAL))) + `<a href="${esc(link)}" target="_blank" style="color:${C.blue};text-decoration:underline">${PORTAL}</a>.`
    : esc(CLOSING);
  const by = oneLine(input.sentBy, 80);
  const pre = [target || name, stage].filter(Boolean).join(" · ");
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only">
<meta name="supported-color-schemes" content="light">
<title>${esc(subject)}</title>
<style>
:root{color-scheme:light only;supported-color-schemes:light}
@media only screen and (max-width:620px){
.card{width:100%!important}
}
@media only screen and (max-width:480px){
.tile{padding:10px 12px!important}
.pad{padding-left:18px!important;padding-right:18px!important}
.tile{display:block!important;width:auto!important;border-bottom:8px solid #FFFFFF}
.tgap{display:none!important}
.lab,.val{display:block!important;width:auto!important}
.lab{padding-bottom:0!important}
.val{border-top:0!important;padding-top:2px!important}
.name{font-size:24px!important;line-height:30px!important}
}
</style>
</head>
<body style="margin:0;padding:0;background-color:${C.alt}" bgcolor="${C.alt}">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${C.alt};opacity:0">${esc(pre)}${"&#8204;&nbsp;".repeat(40)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.alt}" style="width:100%;background-color:${C.alt}">
<tr><td align="center" style="padding:24px 10px">
<table role="presentation" class="card" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.white}" style="width:600px;max-width:600px;background-color:${C.white};border:1px solid ${C.grid}">
<tr><td style="padding:0;font-size:0;line-height:0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%"><tr>${STRIPE.map((c) => `<td height="6" bgcolor="${c}" style="height:6px;background-color:${c};font-size:0;line-height:0">&nbsp;</td>`).join("")}</tr></table>
</td></tr>
<tr><td class="pad" style="${td(`padding:26px 32px 6px;color:${C.ink}`)}">
<div style="${td(`font-size:12px;line-height:16px;font-weight:bold;letter-spacing:0.06em;text-transform:uppercase;color:${C.ink}`)}">Active Deals Forum</div>
<div style="${td(`font-size:20px;line-height:26px;font-weight:bold;color:${C.magenta};padding-top:8px`)}">${update ? "Deal update" : "New acquisition opportunity"}</div>
<div class="name" style="${td(`font-size:28px;line-height:34px;font-weight:bold;color:${C.ink};padding-top:4px;word-wrap:break-word;overflow-wrap:anywhere`)}">${esc(name)}</div>
${subName}${pill}
</td></tr>${changeBox}${tileRow}
<tr><td class="pad" style="padding:18px 32px 0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;table-layout:fixed">
${rows}
</table></td></tr>${button}
<tr><td class="pad" style="${td(`padding:16px 32px 26px;font-size:14px;line-height:21px;color:${C.ink}`)}">${closing}</td></tr>
<tr><td class="pad" bgcolor="${C.tile}" style="${td(`padding:14px 32px;background-color:${C.tile};font-size:12px;line-height:18px;color:${C.muted}`)}">Sent${by ? ` by ${esc(by)}` : ""} from the Active Deals Forum on ${esc(when(now))}.<br>Confidential: for the named recipients only.</td></tr>
</table>
</td></tr></table>
</body>
</html>
`;
  return { subject, text, html, empty, link, linkMissing: !link };
}

/** An email address we're willing to send to: one address, no display name, no spaces or brackets, 254 characters at most. */
export function isEmail(v: unknown): boolean {
  const s = String(v ?? "");
  return s.length <= 254 && /^[A-Za-z0-9.!#$%&'*+\/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/.test(s);
}

/** The saved recipient list, cleaned the same way the page saves it: valid addresses only, duplicates dropped, 50 at most. */
export function cleanRecipients(doc: unknown): Recipient[] {
  const list = Array.isArray((doc as { recipients?: unknown })?.recipients) ? (doc as { recipients: unknown[] }).recipients : [];
  const out: Recipient[] = [], seen = new Set<string>();
  for (const r of list) {
    const email = String((r as Recipient)?.email ?? "").trim().toLowerCase();
    if (!isEmail(email) || seen.has(email)) continue;
    seen.add(email);
    out.push({ name: oneLine((r as Recipient)?.name, 80).replace(/[<>"]/g, ""), email });
    if (out.length >= MAX_RECIPIENTS) break;
  }
  return out;
}

/** Checks the addresses the page asks to send to. All must be on the saved list. */
export function checkTo(to: unknown, saved: Recipient[]): { to: string[] } | { error: string } {
  if (!Array.isArray(to) || !to.length) return { error: "Tick at least one person to send the alert to." };
  if (to.length > MAX_RECIPIENTS) return { error: `An alert can go to ${MAX_RECIPIENTS} people at most.` };
  const out: string[] = [], seen = new Set<string>(), onList = new Set(saved.map((r) => r.email));
  for (const v of to) {
    if (typeof v !== "string") return { error: "Each recipient must be an email address from the saved list." };
    const e = v.trim().toLowerCase();
    if (seen.has(e)) return { error: "The same person is ticked twice. Send to each person once." };
    if (!onList.has(e)) return { error: "Alerts can only go to people on the saved recipient list. Refresh the list and try again." };
    seen.add(e); out.push(e);
  }
  return { to: out };
}

/** Resend's error answer, in plain words for the page. Never echoes anything that looks like a key. */
export function resendReason(status: number, body: string): string {
  let msg = "";
  try { const j = JSON.parse(body); msg = String(j?.message ?? j?.error ?? ""); } catch { msg = body; }
  msg = oneLine(msg, 240).replace(/re_[A-Za-z0-9_-]+/g, "[hidden]");
  const hint = status === 401 || status === 403
    ? (/domain/i.test(msg) ? "The sending domain isn't verified in Resend. Verify it in Resend, or change ALERT_FROM." : "Resend didn't accept the API key. The owner should check RESEND_API_KEY.")
    : status === 422 ? (/from|domain|sender/i.test(msg) ? "Resend didn't accept the sender address. The owner should check ALERT_FROM (or DIGEST_FROM)." : "Resend didn't accept the email.")
    : status === 429 ? "Resend's sending limit was reached. Wait a minute and try again."
    : status === 409 ? "This alert is already being sent. Wait a moment, then check the deal's notes."
    : status >= 500 ? "Resend had a problem. Try again in a few minutes."
    : "Resend didn't send the email.";
  return `${hint}${msg ? ` Resend said: "${msg}"` : ""} (status ${status})`;
}
