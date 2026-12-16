// TEST ONLY. A database that looks like the live project the day before 0010 to 0013 are run: the migrations it has
// (0001 to 0008, optionally 0009, from the copies as the live project ran them), filled through each login's own
// access (row-level security and the stamping and history triggers do their work, as in production) with a realistic
// volume of made-up records. Used by tests/db/golive.test.mjs to rehearse the go-live in the README.
//
//   import { buildOldProject, fillProductionLike, snapshotRows, diffRows } from "./production-like.mjs";
//   const db = startDb();
//   buildOldProject(db, { with0009: true });       // 0001..0008 (+0009), as pasted into the SQL editor
//   const made = fillProductionLike(db, { scale: 1, seed: 20261213, alerts: true });
//   const before = snapshotRows(db);                // every table: each row's fingerprint, by key
//   ... run a migration ...
//   diffRows(before, snapshotRows(db, before));     // {table: {added, removed, changed}} for the columns it had
//
// Every person, firm, company, codename, address and id is invented here from word lists; addresses are at
// example.test. Nothing is read from anywhere.
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { MIGRATIONS_DIR, LOGINS, EMAIL_DOMAIN, lit } from "./harness.mjs";

const here = dirname(fileURLToPath(import.meta.url));
/** 0001, 0003, 0004 and 0005 as the live project ran them (the page at the release before 0010; kept by
 *  tests/db/rerun.test.mjs). 0002 and 0006 to 0009 have not changed since. */
export const BEFORE_DIR = join(here, "before-0011");
const OLD_COPY = { 1: "0001_deal_desk.sql", 3: "0003_history.sql", 4: "0004_settings.sql", 5: "0005_ceo_questions.sql" };
const CURRENT = { 2: "0002_merge_stages.sql", 6: "0006_keepalive.sql", 7: "0007_kensho_store.sql", 8: "0008_valuation_store.sql", 9: "0009_alerts.sql" };
export const oldMigrationPath = (n) => (OLD_COPY[n] ? join(BEFORE_DIR, OLD_COPY[n]) : join(MIGRATIONS_DIR, CURRENT[n]));
export const migrationPath = (n) => join(MIGRATIONS_DIR, { 10: "0010_restore_provenance.sql", 11: "0011_permission_hardening.sql", 12: "0012_archive.sql", 13: "0013_snapshots.sql", 14: "0014_decisions.sql", 17: "0017_trash_fixes.sql", 18: "0018_review_reads_trash.sql" }[n]);

/** The live project's schema before go-live: 0001 to 0008 (and 0009 when asked), each as pasted into the SQL editor. */
export function buildOldProject(db, { with0009 = false, files = oldMigrationPath } = {}) {
  const out = [];
  for (const n of [1, 2, 3, 4, 5, 6, 7, 8, ...(with0009 ? [9] : [])]) {
    const r = db.applyFile(files(n));
    out.push({ n, ok: r.ok, error: r.error, warnings: r.warnings });
    if (!r.ok) throw new Error(`old migration ${n} failed: ${r.error.code} ${r.error.message}`);
  }
  return out;
}

/** Pastes SQL text the way the SQL editor sends it (as far as is known: the whole paste as ONE query message, so the
 *  server reads all of it before running any of it, runs it in one implicit transaction unless the text has its own
 *  begin and commit, and shows the result of the last statement only). `psql -c` does exactly that. harness.mjs
 *  applyFile() sends a file statement by statement instead; the suites run both where the difference could matter.
 *  Returns {ok, out, error, stderr, warnings}. Never throws for a SQL error. */
export function pasteAsEditor(db, text, { user = "postgres" } = {}) {
  const args = ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose", "-h", db.sock, "-p", String(db.port), "-U", user, "-d", "postgres", "-c", text];
  const env = { PATH: process.env.PATH || "/usr/bin:/bin", LANG: "C.UTF-8", LC_ALL: "C.UTF-8", TZ: "UTC", HOME: process.env.HOME || "/tmp" };
  const r = spawnSync(join(db.bin, "psql"), args, { encoding: "utf8", env, timeout: 600_000, maxBuffer: 256 * 1024 * 1024 });
  const m = /ERROR:\s+([0-9A-Z]{5}):\s+([^\n]*)/.exec(r.stderr || "");
  return { ok: r.status === 0, out: r.stdout, stderr: r.stderr, error: r.status === 0 ? null : (m ? { code: m[1], message: m[2] } : { code: "unknown", message: (r.stderr || "").trim().split("\n")[0] || "psql failed" }),
    warnings: (r.stderr || "").split("\n").filter((l) => /WARNING/.test(l)) };
}

// ---------- made-up words ----------
function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const A1 = ["Bren", "Cal", "Dor", "Fen", "Gal", "Hal", "Kes", "Lor", "Mar", "Nor", "Os", "Pen", "Quen", "Ros", "Sal", "Tor", "Ul", "Van", "Wex", "Yar"];
const A2 = ["low", "wick", "den", "combe", "mere", "ford", "haven", "moor", "by", "ton", "stead", "croft"];
const CO = ["Insurance Co", "Mutual", "Specialty", "Re", "Programs", "Underwriting", "Holdings", "Casualty", "Marine", "Surety"];
const BANK = ["Partners", "Advisers", "and Co", "Capital", "Securities"];
const CODE = ["Harbor", "Lumen", "Summit", "Atlas", "Cedar", "Quay", "Meridian", "Beacon", "Anchor", "Compass", "Keystone", "Lantern", "Orchard", "Pilot", "Ridge", "Sable", "Tundra", "Vesper", "Willow", "Zephyr"];
const FIRST = ["Sam", "Ann", "Jo", "Lee", "Max", "Ida", "Ned", "Uma", "Raj", "Mei", "Tom", "Eve", "Kit", "Zoe", "Ben", "Amy"];
const LAST = ["Ortiz", "Lee", "Chen", "Okafor", "Smith", "Novak", "Reyes", "Hale", "Imani", "Sorensen", "Petrov", "Vance", "Moreau", "Tanaka", "Abara", "Quinn"];
const SECTORS = ["E&S casualty", "Specialty property", "Marine", "Cyber", "Surety", "Programs", "Reinsurance", "Accident and health"];
const STAGES = ["Screening", "NDA signed", "LOI", "Diligence", "Closed", "On hold", "Dead"];
const TYPES = ["Acquisition", "Minority investment", "MGA / program", "Reinsurance / capacity", "Divestiture", "Partnership", "Other"];
const ORIGINS = ["Banker-led", "Proprietary", "Inbound", "Auction"];
const PRIORITIES = ["High", "Medium", "Low"];
const PROCESSES = ["Bank-led auction", "Bilateral", "Proprietary", "Other", ""];
const RELS = ["Strong", "Active", "Developing", "Dormant"];
const DEAD = ["Price / valuation", "Lost to another buyer", "Strategic fit", "Diligence findings", "Seller withdrew", "Timing / capacity", "Other"];
export const NOTE_KINDS = ["Update", "Call", "Email", "Meeting", "Diligence", "Board / IC", "Decision"];
const PHRASES = ["Management call held; pricing guidance unchanged.", "Sent the data request list.", "Reserve review due next week.", "Seller asked for a revised timetable.",
  "Board paper drafted; awaiting comments.", "Actuarial work started on the 2021 year.", "Broker fee still open.", "Intro call; follow up after quarter end.",
  "Diligence session on claims handling.", "Decision: proceed to the next round.", "Lunch; two processes expected in the spring.", "Accents and quotes: l'été, “quoted”, 100% of GWP, a|b, O'Neil."];

/** The removed login used to make old rows: it wrote records, then its login was removed (as `npm run logins -- remove`). */
export const REMOVED = { id: "00000000-0000-4000-8000-00000000f001", username: "jlee", name: "J. Lee", role: "corpdev" };

/**
 * The made-up tracker, as plain rows and scripted later changes (no database needed): deterministic for a seed.
 * scale 1 is about 320 deals, 240 bankers and 6,500 notes; scale 10 ten times that.
 */
export function makeTracker({ scale = 1, seed = 20261213, alerts = false, now = Date.now() } = {}) {
  const R = rng(seed), pick = (a) => a[Math.floor(R() * a.length)], int = (lo, hi) => lo + Math.floor(R() * (hi - lo + 1));
  const DAY = 86400e3, id = (p, i) => p + (i.toString(36).padStart(5, "0")) + Math.floor(R() * 36 ** 4).toString(36).padStart(4, "0");
  const day = (t) => new Date(t).toISOString().slice(0, 10);
  const who = [LOGINS.corpdev, LOGINS.corpdev2];
  const nDeals = Math.round(320 * scale), nBankers = Math.round(240 * scale);
  const company = () => `${pick(A1)}${pick(A2)} ${pick(CO)}`, person = () => `${pick(FIRST)} ${pick(LAST)}`;

  const bankers = [];
  for (let i = 0; i < nBankers; i++) {
    const w = i % 9 === 0 ? REMOVED : who[i % 2], name = person(), firm = `${pick(A1)}${pick(A2)} ${pick(BANK)}`, at = now - int(30, 540) * DAY;
    bankers.push({ by: w, id: id("b", i), doc: { name, firm, website: "", title: pick(["Managing Director", "Director", "Vice President", ""]), coverage: pick(SECTORS), email: i % 7 === 0 ? "" : `${name.toLowerCase().replace(/[^a-z]+/g, ".")}.${i}@${EMAIL_DOMAIN}`,
      phone: i % 5 === 0 ? "" : `+1 555 01${String(i % 100).padStart(2, "0")}`, relationship: pick(RELS), lastContact: i % 4 === 0 ? "" : day(at + int(0, 25) * DAY), context: i % 3 === 0 ? pick(PHRASES) : "",
      ...(i % 11 === 0 ? { followUpDate: day(now + int(-20, 60) * DAY), followUpNote: "Lunch after their next pitch" } : {}),
      createdAt: at, updatedAt: at, updatedBy: w.id, updatedByName: w.name } });
  }
  const deals = [];
  for (let i = 0; i < nDeals; i++) {
    const w = i % 13 === 0 ? REMOVED : who[i % 2], at = now - int(20, 560) * DAY, stage = i < 6 ? pick(["IOI", "Signed"]) : STAGES[Math.min(6, Math.floor(R() * 8))] || "Screening";
    const ev = i % 6 === 0 ? "" : Math.round(R() * 900 + 20), bk = i % 3 === 0 ? [] : [bankers[int(0, nBankers - 1)].id, ...(i % 8 === 0 ? [bankers[int(0, nBankers - 1)].id] : [])];
    const doc = { codename: `Project ${pick(CODE)} ${i + 1}`, target: company(), type: pick(TYPES), track: "", sector: pick(SECTORS), ownership: pick(["Private equity", "Founder-owned", "Mutual", "Listed parent", ""]), hq: pick(["Bermuda", "London", "New York", "Chicago", "Zurich", ""]),
      keyStats: i % 4 === 0 ? "GWP growth 12% a year; combined ratio 94%" : "", vision2030: pick(["Core", "Adjacent", "New platform", ""]), sellsideAdvisor: i % 3 === 0 ? `${pick(A1)}${pick(A2)} ${pick(BANK)}` : "",
      stage, priority: pick(PRIORITIES), ev, gwp: i % 5 === 0 ? "" : Math.round(R() * 1500 + 10), equity: i % 4 === 0 ? "" : Math.round(R() * 600 + 5), netIncome: i % 4 === 0 ? "" : Math.round(R() * 80 - 10), stake: i % 10 === 0 ? 40 : 100,
      origin: pick(ORIGINS), lead: i % 17 === 0 ? "M. Okafor" : pick([LOGINS.corpdev.name, LOGINS.corpdev2.name, REMOVED.name]), nextStep: i % 3 === 0 ? "" : pick(["Mgmt call", "Send NDA", "Bid letter", "Model review", "Site visit"]), nextStepDate: i % 3 === 0 ? "" : day(now + int(-40, 90) * DAY),
      ceoSummary: i % 4 === 0 ? "" : pick(PHRASES), keyRisks: i % 5 === 0 ? "" : "Reserve adequacy; key person; renewal of the main capacity agreement.", website: i % 6 === 0 ? `https://company-${i}.${EMAIL_DOMAIN}` : "", business: "", cor: i % 7 === 0 ? 94.5 : "", opportunity: "", process: pick(PROCESSES),
      ndaDate: i % 5 === 0 ? day(at + 10 * DAY) : "", ioiDate: "", loiDate: "", bidDeadline: "", outcomeDate: ["Closed", "Dead"].includes(stage) ? day(at + 90 * DAY) : "", deadReason: stage === "Dead" ? pick(DEAD) : "", outcomeNote: "",
      bankerIds: bk, teamIds: i % 2 ? [LOGINS.corpdev.id, LOGINS.corpdev2.id] : i % 13 === 0 ? [REMOVED.id, LOGINS.corpdev.id] : [w.id], links: i % 6 === 0 ? [{ label: "Profile", url: `https://sharepoint.${EMAIL_DOMAIN}/sites/deals/${i}.pptx`, type: "profile" }] : [],
      ...(i % 9 === 0 ? { workstreams: [{ id: "w" + i + "a", name: "Financial and accounting", owner: LOGINS.corpdev.name, status: "On track", due: day(now + 20 * DAY), note: "" }, { id: "w" + i + "b", name: "Legal", owner: "", status: "At risk", due: "", note: "Outside counsel to confirm" }] } : {}),
      ...(["On hold", "Dead"].includes(stage) && i % 2 ? { lookAgainDate: day(now + int(-30, 200) * DAY), lookAgainWhy: "Seller said to come back after year end" } : {}),
      createdAt: at, createdBy: w.id, stageSince: at, updatedAt: at, updatedBy: w.id, updatedByName: w.name };
    deals.push({ by: w, id: id("d", i), doc });
  }
  // One odd row of each kind the page tolerates: an empty deal, numbers stored as text, a very long summary.
  deals[7].doc = { codename: "Project Bare", createdAt: now - 400 * DAY, updatedAt: now - 400 * DAY };
  deals[8].doc.ev = "310"; deals[8].doc.ceoSummary = "Long summary. ".repeat(600);

  // Notes: the bulk on deals, a third on bankers, one very busy deal (more than one 1,000-row page of its own).
  const notes = [], nNotes = Math.round(4300 * scale), busy = deals[3];
  const note = (w, i, target, kind, text, at, extra) => ({ by: w, id: id("n", notes.length), doc: { kind, text, createdAt: at, authorId: w.id, authorName: w.name, ...target, ...(extra || {}) } });
  for (let i = 0; i < nNotes; i++) {
    const w = i % 23 === 0 ? REMOVED : who[i % 2], at = now - int(1, 520) * DAY - int(0, DAY - 1);
    const target = i % 3 === 0 ? { bankerId: bankers[int(0, nBankers - 1)].id } : { dealId: (i % 4 === 1 && i < Math.min(nNotes, 5200) ? busy : deals[int(0, nDeals - 1)]).id };
    const kind = i % 97 === 0 ? "Note" : NOTE_KINDS[i % NOTE_KINDS.length];
    notes.push(note(w, i, target, kind, `${pick(PHRASES)} (${i})`, at));
  }
  for (let i = 0; i < Math.round(12 * scale); i++) notes.push(note(who[i % 2], i, { dealId: deals[int(0, nDeals - 1)].id, bankerId: bankers[int(0, nBankers - 1)].id }, "Call", "Call with the banker about this deal.", now - int(1, 200) * DAY));   // on both
  notes.push({ by: who[0], id: id("n", notes.length), doc: { text: "A note from an early version, with no kind.", createdAt: now - 500 * DAY, dealId: deals[1].id } });
  notes.push(note(who[1], 0, { dealId: deals[2].id }, "Email", "Sent the teaser.", now - 30 * DAY, { html: "<p>Sent the <b>teaser</b>.</p>" }));

  // CEO questions (asked by the CEO login itself), follow-ups, Corp Dev's answers, some marked answered.
  const questions = [], answers = [], closes = [];
  const nQ = Math.round(420 * scale);
  for (let i = 0; i < nQ; i++) {
    const d = i % 10 === 0 ? busy : deals[int(8, nDeals - 1)], at = now - int(2, 400) * DAY;
    const q = { by: LOGINS.ceo, id: id("q", i), doc: { kind: "Question", text: pick(["Where are we on price?", "Who else is bidding?", "What is the reserve position?", "Is the broker fee agreed?"]) + ` (${i})`, dealId: d.id, createdAt: at, authorId: LOGINS.ceo.id, authorName: LOGINS.ceo.name } };
    questions.push(q);
    if (i % 3 !== 0) answers.push({ by: who[i % 2], id: id("a", i), doc: { kind: "Answer", text: `Answer ${i}: ` + pick(PHRASES), dealId: d.id, replyTo: q.id, createdAt: at + DAY, authorId: who[i % 2].id, authorName: who[i % 2].name } });
    if (i % 4 === 1) questions.push({ by: LOGINS.ceo, id: id("f", i), follow: true, doc: { kind: "Question", text: `And the timetable? (${i})`, dealId: d.id, replyTo: q.id, createdAt: at + 2 * DAY, authorId: LOGINS.ceo.id, authorName: LOGINS.ceo.name } });
    if (i % 2 === 0) closes.push({ by: who[i % 2], id: q.id, at: at + 3 * DAY });
  }
  // Records of sent alerts (only where 0009 keeps them from the CEO): marked as sent by Corp Dev, or sent by the site.
  const alertNotes = [];
  if (alerts) for (let i = 0; i < Math.round(260 * scale); i++) {
    const w = who[i % 2], n = int(1, 6), to = Array.from({ length: n }, (_, k) => `person.${k}@${EMAIL_DOMAIN}`), site = i % 3 === 0;
    alertNotes.push({ by: site ? "service" : w, id: id("x", i), doc: { kind: "Alert", dealId: (i % 12 === 0 ? busy : deals[int(8, nDeals - 1)]).id, text: site ? `New opportunity alert sent to ${n} people` : `New opportunity alert sent to ${n} people from their own email app (marked as sent)`,
      to, count: n, ...(site ? {} : { via: "email-app" }), createdAt: now - int(1, 300) * DAY, authorId: w.id, authorName: w.name } });
  }

  // Later edits, in rounds (each row changed once a round, as one save each): the change history.
  const rounds = [];
  for (let r = 0; r < 8; r++) {
    const w = who[r % 2], at = now - (300 - r * 35) * DAY, rows = [];
    for (let i = 8; i < nDeals; i++) if ((i + r) % 3 !== 0) {
      const patch = r % 4 === 0 ? { stage: STAGES[(i + r) % 5], stageSince: at } : r % 4 === 1 ? { nextStep: pick(["Mgmt call", "Bid letter", "Model review"]), nextStepDate: day(at + 20 * DAY) } : r % 4 === 2 ? { ev: Math.round(R() * 900 + 20) } : { ceoSummary: pick(PHRASES), priority: pick(PRIORITIES) };
      rows.push({ id: deals[i].id, patch: { ...patch, updatedAt: at + i, updatedBy: w.id, updatedByName: w.name } });
    }
    rounds.push({ by: w, table: "deals", rows });
    if (r % 2 === 0) rounds.push({ by: w, table: "bankers", rows: bankers.filter((_, i) => (i + r) % 4 === 0).map((b, i) => ({ id: b.id, patch: { relationship: pick(RELS), lastContact: day(at), updatedAt: at + i, updatedBy: w.id, updatedByName: w.name } })) });
  }
  // Deleted for good, as the page before 0012 did it: the record first, then the notes it had loaded (the newest
  // 1,000 in all), so a few old notes of a deleted deal are left behind, pointing at nothing.
  const gone = { deals: deals.slice(nDeals - Math.round(14 * scale)).map((d) => d.id), bankers: bankers.slice(nBankers - Math.round(8 * scale)).map((b) => b.id), notes: notes.filter((_, i) => i % 211 === 5).map((n) => n.id) };
  const orphanKeep = new Set(notes.filter((n) => gone.deals.includes(n.doc.dealId)).filter((_, i) => i % 3 === 0).map((n) => n.id));

  const wl = (i, extra) => ({ id: "w" + i, name: company(), what: "Specialty MGA", why: "Founder nearing retirement", own: "Founder-owned", hq: "Chicago", lik: pick(["unknown", "unlikely", "possible", "likely"]), fol: i % 2 ? [LOGINS.corpdev.id, LOGINS.corpdev2.id] : i % 5 === 0 ? [REMOVED.id] : [LOGINS.corpdev.id], bk: bankers[i % nBankers].id,
    web: "", rev: day(now - int(5, 300) * DAY), by: LOGINS.corpdev.name, notes: [{ d: day(now - 40 * DAY), by: LOGINS.corpdev2.name, t: "Owner may sell next year." }], v: 2, ...(extra || {}) });
  const meta = (w, at) => ({ updatedAt: at, updatedBy: w.id, updatedByName: w.name });
  const settings = [
    { by: who[1], id: "links", doc: { lookupUrl: `https://lookup.${EMAIL_DOMAIN}`, benchUrl: `https://bench.${EMAIL_DOMAIN}`, aglUrl: `https://sharepoint.${EMAIL_DOMAIN}/agl.xlsx`, ...meta(who[1], now - 200 * DAY) } },
    { by: who[0], id: "league", doc: { companies: ["Brenlow Re", "Calwick Specialty", "Dorden Mutual"], years: 3, ...meta(who[0], now - 150 * DAY) } },
    { by: who[0], id: "valuation", doc: { groups: [{ name: "U.S. specialty", short: "US", role: "primary", companies: [{ ticker: "AAA", label: "Brenlow" }, { ticker: "BBB", label: "Calwick" }] }], asOf: day(now - 30 * DAY), fy: 2026, ...meta(who[0], now - 30 * DAY) } },
    { by: who[1], id: "tidy", doc: { dismissed: Object.fromEntries(deals.slice(10, 40).map((d, i) => [`next/lead:${d.id}`, (i * 7919).toString(16)])), ...meta(who[1], now - 10 * DAY) } },
    { by: who[0], id: "watchlist", doc: { items: Array.from({ length: 45 }, (_, i) => wl(i)), removed: Array.from({ length: 6 }, (_, i) => wl(100 + i, { rm: { d: day(now - 20 * DAY), by: LOGINS.corpdev.name } })), ...meta(who[0], now - 3 * DAY) } },
    { by: who[0], id: "benchmark", doc: { peers: ["AAA", "BBB"], aglLink: `https://sharepoint.${EMAIL_DOMAIN}/agl-old.xlsx`, ...meta(who[0], now - 500 * DAY) } },   // the retired Comps tab's row: still read
    ...(alerts ? [{ by: who[0], id: "alerts", doc: { recipients: Array.from({ length: 8 }, (_, k) => ({ name: `Person ${k}`, email: `person.${k}@${EMAIL_DOMAIN}` })), ...meta(who[0], now - 90 * DAY) } }] : []),
  ];
  // One saved league table, in the shape the league function writes it (made-up tickers, firms and companies). The
  // Valuation tab's saved row is left out: nothing in 0010 to 0013 or the backup touches kensho_store.
  const kensho = [{ id: "league:3", doc: { asOf: new Date(now - 20 * DAY).toISOString(), since: day(now - 3 * 365 * DAY), years: 3, tickers: ["AAA", "BBB"], companies: [], errors: {}, dropped: 0, source: "S&P Global Capital IQ via Kensho",
    deals: [{ id: "1", announced: day(now - 300 * DAY), closed: null, status: "Closed", target: "Brenlow Specialty Holdings", buyers: ["Calwick Insurance Group"], sellers: [], valueM: null, currency: null, via: ["AAA"],
      advisors: [{ name: bankers[0].doc.firm, type: "Financial Advisor", side: "sell", client: "Brenlow Specialty Holdings" }] }] } }];
  return { deals, bankers, notes, questions, answers, closes, alertNotes, rounds, gone, orphanKeep, settings, kensho, now };
}

const insertSql = (table, rows) => `insert into public.${table} (id, doc) select x.id, x.doc from jsonb_to_recordset(${lit(JSON.stringify(rows.map((r) => ({ id: r.id, doc: r.doc }))))}::jsonb) as x(id text, doc jsonb)`;
const chunks = (a, n) => { const out = []; for (let i = 0; i < a.length; i += n) out.push(a.slice(i, i + n)); return out; };

/**
 * Fills a database built by buildOldProject() with makeTracker()'s records, each written as the login that would have
 * written it (Corp Dev 1 and 2, a Corp Dev login since removed, the CEO for questions, the service role for saved
 * Kensho results and alerts sent by the site), so every stamp and history row is the database's own. Then, as the
 * database superuser with triggers off, gives rows and history the dates the records carry (a live project's rows
 * were not all written today); that step and the login's removal are the only writes not made through a login.
 * Returns the tracker and counts.
 */
export function fillProductionLike(db, opts = {}) {
  const t = makeTracker(opts), must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.code} ${r.error.message}`); return r; };
  db.seedLogins();
  db.sql(`insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values (${lit(REMOVED.id)}, ${lit(REMOVED.username + "@" + EMAIL_DOMAIN)}, now(), ${lit(JSON.stringify({ username: REMOVED.username }))}) on conflict (id) do nothing;`, "supabase_admin");
  must(db.q("service").count(`insert into public.profiles (id, username, display_name, role) values (${lit(REMOVED.id)}, ${lit(REMOVED.username)}, ${lit(REMOVED.name)}, ${lit(REMOVED.role)})`), "the login that is later removed");
  const as = (w) => db.q(w === "service" ? "service" : w === LOGINS.ceo ? "ceo" : w === LOGINS.corpdev ? "corpdev" : w === LOGINS.corpdev2 ? "corpdev2" : { id: w.id, username: w.username });
  const byWriter = (rows) => { const m = new Map(); for (const r of rows) { if (!m.has(r.by)) m.set(r.by, []); m.get(r.by).push(r); } return [...m]; };
  const insert = (table, rows, what) => { for (const [w, mine] of byWriter(rows)) for (const part of chunks(mine, 2500)) must(as(w).count(insertSql(table, part)), what); };
  insert("bankers", t.bankers, "bankers"); insert("deals", t.deals, "deals"); insert("notes", t.notes, "notes");
  insert("notes", t.questions.filter((q) => !q.follow), "the CEO's questions"); insert("notes", t.answers, "answers"); insert("notes", t.questions.filter((q) => q.follow), "the CEO's follow-ups");
  if (t.alertNotes.length) insert("notes", t.alertNotes, "alert records");
  for (const [w, mine] of byWriter(t.closes)) must(as(w).count(`update public.notes n set doc = n.doc || jsonb_build_object('closedAt', x.at) from jsonb_to_recordset(${lit(JSON.stringify(mine))}::jsonb) as x(id text, at bigint) where n.id = x.id`), "marking questions answered");
  for (const r of t.rounds) for (const part of chunks(r.rows, 2500)) must(as(r.by).count(`update public.${r.table} d set doc = d.doc || x.patch from jsonb_to_recordset(${lit(JSON.stringify(part))}::jsonb) as x(id text, patch jsonb) where d.id = x.id`), `editing ${r.table}`);
  for (const s of t.settings) must(as(s.by).count(insertSql("settings", [s])), `settings ${s.id}`);
  for (const k of t.kensho) must(db.q("service").count(`insert into public.kensho_store (id, doc) values (${lit(k.id)}, ${lit(JSON.stringify(k.doc))})`), "saved Kensho results");
  // Deleted for good (the page before 0012): record first, then its loaded notes; some old notes stay behind.
  const inList = (ids) => ids.map(lit).join(", ");
  const gone = (who, table, ids, what) => { if (ids.length) must(db.q(who).count(`delete from public.${table} where id in (${inList(ids)})`), what); };   // (a very small scale may leave a list empty)
  gone("corpdev", "deals", t.gone.deals, "old deletes: deals");
  gone("corpdev", "notes", t.notes.filter((n) => t.gone.deals.includes(n.doc.dealId) && !t.orphanKeep.has(n.id)).map((n) => n.id), "old deletes: a deleted deal's notes");
  gone("corpdev2", "bankers", t.gone.bankers, "old deletes: bankers");
  gone("corpdev2", "notes", t.gone.notes, "old deletes: single notes");
  // The removed login goes (its profile with it, as the foreign key says); what it wrote keeps its id.
  db.sql(`delete from auth.users where id = ${lit(REMOVED.id)};`, "supabase_admin");
  // Dates: rows take the dates their records carry, history is spread over the last months (triggers off for this).
  db.sql(`set session_replication_role = replica;
    update public.deals set created_at = to_timestamp((doc->>'createdAt')::numeric / 1000), updated_at = to_timestamp((doc->>'updatedAt')::numeric / 1000) where jsonb_typeof(doc->'createdAt') = 'number' and jsonb_typeof(doc->'updatedAt') = 'number';
    update public.bankers set created_at = to_timestamp((doc->>'createdAt')::numeric / 1000), updated_at = to_timestamp((doc->>'updatedAt')::numeric / 1000) where jsonb_typeof(doc->'createdAt') = 'number';
    update public.notes set created_at = to_timestamp((doc->>'createdAt')::numeric / 1000), updated_at = to_timestamp(coalesce(doc->>'closedAt', doc->>'createdAt')::numeric / 1000) where jsonb_typeof(doc->'createdAt') = 'number';
    update public.settings set created_at = to_timestamp((doc->>'updatedAt')::numeric / 1000) - interval '30 days', updated_at = to_timestamp((doc->>'updatedAt')::numeric / 1000);
    update public.history h set changed_at = now() - ((select max(id) from public.history) - h.id) * interval '2 hours' / ${Math.max(1, opts.scale || 1)};`, "supabase_admin");
  const counts = Object.fromEntries(["deals", "bankers", "notes", "settings", "history", "profiles", "kensho_store"].map((x) => [x, db.rows(`select count(*)::int as n from public.${x}`)[0].n]));
  return { tracker: t, counts };
}

// ---------- a project after go-live, in use ----------
const utcDay = (ms) => new Date(ms).toISOString().slice(0, 10);
/** A snapshot document as the page builds it (web/index.html, snapBuild), in the shape 0013's snapshot_save checks
 *  (as tests/db/snapshots.test.mjs builds it), with times near the database's clock. `due` is snapshot_due's answer
 *  for a weekly one; without it, a manual baseline. */
export function snapshotDoc(over = {}, now = Date.now(), due = null) {
  const iso = (ms) => new Date(ms).toISOString();
  const rules = { pipelineStages: ["Screening", "NDA signed", "LOI", "Diligence"], stageOrder: ["Screening", "NDA signed", "LOI", "Diligence", "Closed", "On hold", "Dead"], missingEv: "left out", stallDays: 30, stallRule: "quiet", exits: "leaves", lateAfterMinutes: 15 };
  const deals = [{ id: "x1", name: "Project Harbor", stage: "LOI", track: "Acquire", ev: 310, stageSince: null, createdAt: 1790000000000, lastActivityAt: 1790000000000, decisions: null }];
  const totals = { deals: 1, pipelineDeals: 1, pipelineEv: 310, pipelineEvKnown: 1, pipelineEvMissing: 0, stalled: 0, decisionsOutstanding: null };
  const when = due ? { kind: "weekly", label: "", reportDate: due.week, tz: due.tz, cutoff: iso(Date.parse(due.cutoff)) } : { kind: "manual", label: "Board meeting", reportDate: iso(now).slice(0, 10), tz: "UTC", cutoff: iso(now) };
  return { v: 1, ...when, capturedAt: iso(now), capturedByName: LOGINS.corpdev.name, currency: "USD", unit: "$M", rules, deals, totals, ...over };
}
/**
 * What people do in the first weeks after 0010 to 0013 are in place, each as the login that does it: the CEO asks a
 * question (0011's rule), Corp Dev saves a weekly snapshot and two baselines (0013), moves two deals, the busiest deal
 * and a linked banker to the trash and restores one deal (0012), and an old copy of the page deletes a deal (which
 * goes to the trash too). With `plain`, the trashed records are ones nobody since removed ever touched.
 * Returns {beforeTrash: snapshotRows() taken just before anything went to the trash, trashed, entries, busy}.
 */
export function useAfterGoLive(db, tracker, { plain = false } = {}) {
  const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.code} ${r.error.message}`); return r; };
  const J = (o) => lit(JSON.stringify(o)), now = Date.now(), cd = db.q("corpdev"), cd2 = db.q("corpdev2"), busy = tracker.deals[3].id;
  must(db.q("ceo").count(`insert into public.notes (id, doc) values ('qafter1', ${J({ kind: "Question", text: "After go-live: where are we?", dealId: busy, createdAt: now, authorId: LOGINS.ceo.id, authorName: LOGINS.ceo.name })})`), "the CEO's question");
  // the weekly cutoff (0013): a schedule that started 30 days ago, two days back at 12:00 UTC, written as a restore would
  // (the service key), so that a week is due now; then that week's snapshot and two baselines, by Corp Dev
  must(db.q("service").count(`insert into public.snapshot_schedules (weekday, at_time, tz, effective_from, set_at, set_by_name) values (${(new Date().getUTCDay() + 5) % 7}, '12:00', 'UTC', now() - interval '30 days', now() - interval '30 days', ${lit(LOGINS.corpdev.name)})`), "the weekly cutoff");
  const due = must(cd.rows(`select public.snapshot_due(null) as r`), "the week due").rows[0].r;
  for (const [id, d] of [[due.id, snapshotDoc({}, now, due)], ["bl-boardmeeting01", snapshotDoc({ label: "Board meeting" }, now)], ["bl-icmeeting0001", snapshotDoc({ label: "IC" }, now)]])
    must(cd.rows(`select public.snapshot_save(${lit(id)}, ${J(d)}::jsonb) as r`), "snapshot " + id);
  const beforeTrash = snapshotRows(db);
  const untouched = (t) => (plain ? ` and not exists (select 1 from public.history h where h.tbl = '${t}' and h.record_id = x.id and h.changed_by = ${lit(REMOVED.id)}) and coalesce(x.updated_by::text, '') <> ${lit(REMOVED.id)}` : "");
  const arch = (who, kind, id) => must(who.rows(`select public.archive_${kind}(${lit(id)}, (select updated_at from public.${kind}s where id = ${lit(id)})) as r`), `moving ${kind} ${id} to the trash`).rows[0].r;
  const live = db.rows(`select x.id from public.deals x where x.id <> ${lit(busy)}${untouched("deals")} order by x.id limit 3`).map((r) => r.id);
  const banker = db.rows(`select x.id from public.bankers x where exists (select 1 from public.deals d where d.doc->'bankerIds' ? x.id)${untouched("bankers")} order by x.id limit 1`)[0].id;
  const entries = [arch(cd, "deal", live[0]), arch(cd2, "deal", live[1])];
  if (!plain) entries.push(arch(cd, "deal", busy));
  entries.push(arch(cd2, "banker", banker));
  must(cd.rows(`select public.restore_archive(${lit(entries[1].archive_id)}) as r`), "restoring a deal");
  must(cd.count(`delete from public.deals where id = ${lit(live[2])}`), "an old page's delete");
  return { beforeTrash, busy, banker, trashed: [live[0], ...(plain ? [] : [busy]), live[2]], restored: live[1], entries };
}

// ---------- comparing every table's rows before and after ----------
const KEYS = { "auth.users": "id" };
/** Every ordinary table in public (and auth.users): its columns and each row's fingerprint by key. With `like` (an
 *  earlier snapshot), tables that existed then are read with the columns they had then, so a column a migration adds
 *  does not make every row look changed. */
export function snapshotRows(db, like = null) {
  const tables = db.rows(`select n.nspname || '.' || c.relname as t from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind = 'r' and (n.nspname = 'public' or (n.nspname = 'auth' and c.relname = 'users')) order by 1`).map((x) => x.t);
  const out = {};
  for (const t of tables) {
    const [schema, name] = t.split(".");
    const cols = like && like[t] ? like[t].cols : db.rows(`select column_name as c from information_schema.columns where table_schema = ${lit(schema)} and table_name = ${lit(name)} order by ordinal_position`).map((x) => x.c);
    const key = KEYS[t] || "id";
    const rows = db.rows(`select ${key}::text as k, md5(row_to_json(x)::text) as h from (select ${cols.map((c) => `"${c}"`).join(", ")} from ${schema}."${name}") x`);
    out[t] = { cols, rows: new Map(rows.map((r) => [r.k, r.h])) };
  }
  return out;
}
/** {table: {before, after, added: [keys], removed: [keys], changed: [keys]}} for tables in either snapshot; a table
 *  only in `after` is reported as new: true. */
export function diffRows(before, after) {
  const out = {};
  for (const t of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const a = before[t]?.rows || new Map(), b = after[t]?.rows || new Map();
    const added = [...b.keys()].filter((k) => !a.has(k)), removed = [...a.keys()].filter((k) => !b.has(k)), changed = [...a.keys()].filter((k) => b.has(k) && b.get(k) !== a.get(k));
    out[t] = { before: a.size, after: b.size, added, removed, changed, ...(before[t] ? {} : { new: true }), ...(after[t] ? {} : { dropped: true }) };
  }
  return out;
}
/** True when no table that existed before lost, gained or changed a row (tables new since are ignored). */
export const untouched = (d, except = []) => Object.entries(d).every(([t, x]) => x.new || except.includes(t) || (!x.dropped && !x.added.length && !x.removed.length && !x.changed.length));
export const touched = (d) => Object.fromEntries(Object.entries(d).filter(([, x]) => !x.new && (x.dropped || x.added.length || x.removed.length || x.changed.length)).map(([t, x]) => [t, { added: x.added.length, removed: x.removed.length, changed: x.changed.length, ...(x.dropped ? { dropped: true } : {}) }]));

/** One short string that changes when anything a migration could touch changes: every table, column, function (its
 *  text, owner's rights and settings), policy, trigger, constraint, index, grant, schema and publication member outside
 *  the system schemas, and every row of every table in public (count and contents). Much quicker than two dumps, for
 *  checks that run hundreds of times (a paste cut at every line). */
export function fingerprint(db) {
  const ns = `n.nspname not in ('pg_catalog', 'information_schema') and n.nspname not like 'pg_toast%' and n.nspname not like 'pg_temp%'`;
  const schema = db.rows(`select md5(string_agg(x, E'\\n' order by x)) as h from (
      select 'class ' || n.nspname || '.' || c.relname || ' ' || c.relkind::text || ' ' || c.relrowsecurity::text || ' ' || coalesce((select string_agg(i::text, ',' order by i::text) from unnest(c.relacl) i), '') as x from pg_class c join pg_namespace n on n.oid = c.relnamespace where ${ns}
      union all select 'att ' || a.attrelid::regclass::text || '.' || a.attname || ' ' || format_type(a.atttypid, a.atttypmod) || ' ' || a.attnotnull::text || ' ' || coalesce(pg_get_expr(d.adbin, d.adrelid), '') from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum where a.attnum > 0 and not a.attisdropped and ${ns}
      union all select 'proc ' || p.oid::regprocedure::text || ' ' || p.prosecdef::text || ' ' || coalesce(p.proconfig::text, '') || ' ' || coalesce((select string_agg(i::text, ',' order by i::text) from unnest(p.proacl) i), '') || ' ' || md5(p.prosrc) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where ${ns}
      union all select 'policy ' || p.polrelid::regclass::text || ' ' || p.polname || ' ' || p.polcmd::text || ' ' || p.polroles::text || ' ' || coalesce(pg_get_expr(p.polqual, p.polrelid), '') || ' ' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') from pg_policy p
      union all select 'trigger ' || t.tgrelid::regclass::text || ' ' || pg_get_triggerdef(t.oid) || ' ' || t.tgenabled::text from pg_trigger t where not t.tgisinternal
      union all select 'constraint ' || coalesce(c.conrelid::regclass::text, '') || ' ' || c.conname || ' ' || pg_get_constraintdef(c.oid) from pg_constraint c join pg_namespace n on n.oid = c.connamespace where ${ns}
      union all select 'index ' || pg_get_indexdef(i.indexrelid) from pg_index i join pg_class c on c.oid = i.indrelid join pg_namespace n on n.oid = c.relnamespace where ${ns}
      union all select 'schema ' || n.nspname || ' ' || coalesce((select string_agg(i::text, ',' order by i::text) from unnest(n.nspacl) i), '') from pg_namespace n where ${ns}
      union all select 'publication ' || pubname || ' ' || schemaname || '.' || tablename from pg_publication_tables
    ) s`)[0].h;
  const tables = db.rows(`select c.relname as t from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind = 'r' and n.nspname = 'public' order by 1`).map((x) => x.t);
  const data = tables.length ? db.rows(tables.map((t) => `select ${lit(t)} as t, count(*)::int as n, coalesce(md5(string_agg(md5(x::text), '' order by md5(x::text))), '') as h from public."${t}" x`).join(" union all "))
    .map((r) => `${r.t}:${r.n}:${r.h}`).sort().join(" ") : "";
  return schema + " | " + data;
}

export const readText = (p) => readFileSync(p, "utf8");

// ---------- what the owner copies out of a migration's header ----------
/** The rollback of migration n as its header says to copy it: the lines from ROLLBACK BEGIN to ROLLBACK END. */
export function rollbackBlock(n) {
  const text = readText(migrationPath(n)), a = text.indexOf("-- ROLLBACK BEGIN\n"), b = text.indexOf("-- ROLLBACK END\n", a);
  if (a < 0 || b < 0) throw new Error(`00${n}: no ROLLBACK BEGIN / ROLLBACK END lines in the header`);
  return text.slice(a, b + "-- ROLLBACK END\n".length);
}
/** The same block with the two lines around it (the whole block comment, as it sits in the file): a note, not SQL. */
export function rollbackWithItsMarks(n) {
  const text = readText(migrationPath(n)), a = text.indexOf("/*\n-- ROLLBACK BEGIN\n"), b = text.indexOf("-- ROLLBACK END\n*/\n", a);
  if (a < 0 || b < 0) throw new Error(`00${n}: the rollback is not one block comment around its two marker lines`);
  return text.slice(a, b + "-- ROLLBACK END\n*/\n".length);
}
/** The header's own check query for migration n: the indented comment lines under its heading, the dashes and spaces
 *  at the start of each line removed (as the header says); {sql, asWritten}. */
export function headerCheck(n) {
  const lines = readText(migrationPath(n)).split("\n"), head = n === 11 ? "-- Verify (SQL editor)" : "-- HOW TO CHECK IT WORKED";
  const i = lines.findIndex((l) => l.startsWith(head));
  if (i < 0) throw new Error(`00${n}: no "${head}" line`);
  let a = i + 1; while (a < lines.length && !/^-- {3}/.test(lines[a])) { if (!lines[a].startsWith("--")) throw new Error(`00${n}: no query under "${head}"`); a++; }
  let b = a; while (b < lines.length && /^-- {3}/.test(lines[b])) b++;
  const mine = lines.slice(a, b).filter((l) => !/^-- {3}Expect/.test(l));
  return { sql: mine.map((l) => l.slice(5)).join("\n"), asWritten: mine.join("\n") };
}
/** The README's one query for the owner (go-live checklist): which of 0010 to 0013 are in place. */
export function statusQuery(readme = readText(join(MIGRATIONS_DIR, "..", "..", "README.md"))) {
  const m = /```sql\n(-- deal desk: which of 0010 to 0013[^\n]* are in place[\s\S]*?)\n```/.exec(readme);
  if (!m) throw new Error("README: the go-live status query was not found");
  return m[1] + "\n";
}
/** Runs it as the SQL editor would: {ok, error, rows: {"0010": true, ...}} (keys are the first four characters of each step). */
export function goLiveStatus(db, sql = statusQuery()) {
  const r = pasteAsEditor(db, sql);
  return { ok: r.ok, error: r.error, out: r.out, rows: r.ok ? Object.fromEntries(r.out.trim().split("\n").map((l) => l.split("|")).map(([step, done]) => [step.slice(0, 4), done === "t"])) : null };
}
