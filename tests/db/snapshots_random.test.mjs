// Weekly snapshots (supabase/migrations/0013_snapshots.sql) under random sequences of requests, the smaller sister of
// trash_random.test.mjs. Seeded: the same seed runs the same sequence.
//
//   * insert-if-absent: saves of the same and of different ids by two Corp Dev logins, one after the other and at
//     the same moment on two connections (the first held open before its commit, or rolled back; or both simply sent
//     at once and left to race). The first to commit keeps the id; everyone after is answered "exists" with that row;
//     a rolled-back save leaves the id free.
//   * immutability: every kind of statement that could change or remove a row (UPDATE of the document, the id or the
//     stamps, DELETE, TRUNCATE, an upsert, MERGE, SELECT FOR UPDATE, a direct INSERT) as Corp Dev, the CEO, a login
//     with no profile, anon, the service key and the table's owner. A row, once seen, must be there byte for byte
//     after every later request, whoever sent it.
//   * shape and size: documents as the page builds them, damaged at random (a required field dropped or of the wrong
//     type, a field the page doesn't write, a deal out of shape, an id that isn't the cutoff's date, times out of
//     range, too big, too many deals). A refusal must be DD010 or DD011, never anything else, and must leave no row;
//     and whatever is kept must pass the documented rules, checked here independently (verdict()).
//
// After every request the table must equal the model (a plain map of id to row), and no row seen earlier may have
// changed or gone. On a failure: the seed, the shortest failing prefix and a shrunk list (tests/out/). Environment
// (random-kit.mjs): SNAPSHOTS_RANDOM_SEED, _RUNS, _MINUTES, _REPLAY, _KNOWN, _VERBOSE.
//
// The defect it found (snapshots_times.test.mjs, once pending: "-infinity", "infinity", "now", "today", a made-up zone
// such as "FOO-167") is fixed, so those damages run with the rest. Since the review, a weekly snapshot is accepted only
// for the week the database says is due (a confirmed schedule, its clock): the suite confirms one at the start and builds
// its weekly documents for that week; any other week's id is refused with DD012.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startDb, skipWithoutPostgres, checker, ROOT, LOGINS, lit } from "./harness.mjs";
import { connect, session, settledOrBlocked } from "./pgwire.mjs";
import { rng, runPlan, shrink } from "./random-kit.mjs";

skipWithoutPostgres("db/snapshots_random");
const { ok, done } = checker();
const PLAN = runPlan("SNAPSHOTS_RANDOM", process.env, { runs: 200, seed: 20261213 });
const VERBOSE = process.env.SNAPSHOTS_RANDOM_VERBOSE === "1";
const BUDGET_MS = 25_000;

// ---------- documents as the page builds them (web/index.html, snapBuild), measured from one clock ----------
const NOW = Date.now(), DAY = 86400000;
const ZONES = ["UTC", "America/New_York", "Asia/Tokyo", "Europe/London", "Pacific/Kiritimati"];
const BASELINES = ["bl-boardmeeting1", "bl-quarterend02", "bl-strategyday3", "bl-auditreview4", "bl-yearendpack5"];
const iso = (ms) => new Date(ms).toISOString();
const localDate = (ms, tz) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
const STAGES = ["Screening", "NDA signed", "LOI", "Diligence"];
const dealRow = (i, salt) => ({ id: `deal-${i}`, name: ["Project Alder", "Project Birch", "Project Cedar", "Project Dogwood"][i % 4], stage: STAGES[(i + salt) % 4], track: i % 2 ? "Acquire" : "Add",
  ev: (i + salt) % 3 ? 10 + ((i * 37 + salt) % 900) : null, stageSince: null, createdAt: 1790000000000 + i, lastActivityAt: 1790000000000 + i * 1000, decisions: null });
let DUE = null;   // {id, week, cutoff, tz}: the weekly snapshot due, from snapshot_due at the start
const RULES = { pipelineStages: STAGES, stageOrder: [...STAGES, "Closed", "On hold", "Dead"], missingEv: "left out", stallDays: 30, stallRule: "quiet", exits: "leaves", lateAfterMinutes: 15 };
/** spec: {kind, tz, daysAgo, minutes, id (a baseline's), label, deals, salt, by}. Returns {id, doc}. A weekly one is for the week due. */
function build(spec) {
  if (spec.kind === "weekly") spec = { ...spec, tz: DUE.tz };
  const cutoff = spec.kind === "weekly" ? Date.parse(DUE.cutoff) : NOW - spec.minutes * 1000;
  const deals = Array.from({ length: spec.deals }, (_, i) => dealRow(i, spec.salt));
  const doc = { v: 1, kind: spec.kind, label: spec.kind === "manual" ? spec.label : "", reportDate: localDate(cutoff, spec.tz), tz: spec.tz, cutoff: iso(cutoff), capturedAt: iso(NOW - spec.minutes * 500),
    capturedByName: spec.by, currency: "USD", unit: "$M", rules: RULES, deals,
    totals: { deals: deals.length, pipelineDeals: deals.length, pipelineEv: deals.reduce((n, d) => n + (d.ev || 0), 0), pipelineEvKnown: deals.filter((d) => d.ev !== null).length, pipelineEvMissing: deals.filter((d) => d.ev === null).length, stalled: 0, decisionsOutstanding: null } };
  return { id: spec.kind === "weekly" ? DUE.id : spec.id, doc };
}

// ---------- what the documented rules say about a document (0013's header and its refusals' own words) ----------
// In snapshot_save's own order: the id's form; (an id already there is answered "exists" before anything else: apply());
// the document's shape at every level (snapshot_check); the capture time within 5 minutes; for a weekly one, the week
// due and then its cutoff, zone, date and label; for a baseline, its label.
const KEYS = ["v", "kind", "label", "reportDate", "tz", "cutoff", "capturedAt", "capturedByName", "currency", "unit", "rules", "deals", "totals"];
const RULE_KEYS = ["pipelineStages", "stageOrder", "missingEv", "stallDays", "stallRule", "exits", "lateAfterMinutes"];
const TOTAL_KEYS = ["deals", "pipelineDeals", "pipelineEv", "pipelineEvKnown", "pipelineEvMissing", "stalled", "decisionsOutstanding"];
const DEAL_KEYS = ["id", "name", "stage", "track", "ev", "deadReason", "outcomeDate", "stageSince", "createdAt", "lastActivityAt", "decisions"];
const DEAL_NEED = ["id", "name", "stage", "track", "ev", "stageSince", "createdAt", "lastActivityAt", "decisions"];
const isObj = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
let ZONESET = new Set();   // pg_timezone_names, read at the start
const zoneOk = (tz) => typeof tz === "string" && /^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+){0,2}$/.test(tz) && !/^(posix|right)\//i.test(tz) && ZONESET.has(tz);
const ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,6})?(Z|[+-]\d\d:\d\d)$/, DATE = /^\d{4}-\d\d-\d\d$/;
const num = (v, lo, hi, whole) => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi && (!whole || Number.isInteger(v));
const str = (v, max) => typeof v === "string" && v.length <= max;
const realDate = (x) => typeof x === "string" && DATE.test(x) && !Number.isNaN(Date.parse(x + "T00:00:00Z")) && new Date(x + "T00:00:00Z").toISOString().slice(0, 10) === x;
/** null: the rules accept it. "DD010" (shape), "DD011" (size), "DD012" (not the week due): they refuse it. "?": too close to the size limit to say. */
function verdict(id, doc) {
  if (typeof id !== "string" || !/^(wk-\d{4}-\d{2}-\d{2}(-r([2-9]|[1-9]\d))?|bl-[a-z0-9]{8,40})$/.test(id)) return "DD010";
  if (!isObj(doc)) return "DD010";
  const size = Buffer.byteLength(JSON.stringify(doc));           // the database measures its own text of it, a little longer
  if (size > 1000000) return "DD011";
  if (size > 900000) return "?";
  if (Object.keys(doc).some((k) => !KEYS.includes(k)) || Object.keys(doc).length !== 13) return "DD010";
  if (doc.v !== 1 || !["weekly", "manual"].includes(doc.kind) || (doc.kind === "weekly") !== id.startsWith("wk-") || !str(doc.label, 80) || typeof doc.reportDate !== "string" || !DATE.test(doc.reportDate)
    || typeof doc.tz !== "string" || doc.tz.length < 1 || doc.tz.length > 64 || typeof doc.cutoff !== "string" || !ISO.test(doc.cutoff) || typeof doc.capturedAt !== "string" || !ISO.test(doc.capturedAt)
    || !str(doc.capturedByName, 80) || doc.currency !== "USD" || doc.unit !== "$M" || !isObj(doc.rules) || !isObj(doc.totals) || !Array.isArray(doc.deals)) return "DD010";
  if (!realDate(doc.reportDate) || Number.isNaN(Date.parse(doc.cutoff)) || Number.isNaN(Date.parse(doc.capturedAt))) return "DD010";
  if (!zoneOk(doc.tz)) return "DD010";
  const R = doc.rules, strs = (a) => Array.isArray(a) && a.length <= 20 && a.every((x) => str(x, 40));
  if (Object.keys(R).length !== 7 || Object.keys(R).some((k) => !RULE_KEYS.includes(k)) || !strs(R.pipelineStages) || !strs(R.stageOrder) || !str(R.missingEv, 300) || !str(R.stallRule, 300) || !str(R.exits, 300) || !num(R.stallDays, 1, 365, true) || !num(R.lateAfterMinutes, 0, 1440, true)) return "DD010";
  const T = doc.totals;
  if (Object.keys(T).length !== 7 || Object.entries(T).some(([k, v]) => !TOTAL_KEYS.includes(k) || (k === "pipelineEv" ? !num(v, -1e16, 1e16, false) : k === "decisionsOutstanding" ? !(v === null || num(v, 0, 1e9, true)) : !num(v, 0, 5000, true)))) return "DD010";
  if (doc.deals.length > 5000) return "DD011";
  const okDeal = (e) => isObj(e) && DEAL_NEED.every((k) => k in e) && Object.entries(e).every(([k, v]) => DEAL_KEYS.includes(k) && (k === "id" ? typeof v === "string" && v.length >= 1 && v.length <= 64
    : k === "name" || k === "deadReason" ? str(v, 120) : k === "stage" ? str(v, 40) : k === "track" ? ["Acquire", "Add"].includes(v) : k === "outcomeDate" ? typeof v === "string" && DATE.test(v)
    : k === "ev" ? v === null || num(v, -1e12, 1e12, false) : k === "decisions" ? v === null || num(v, 0, 1e6, true) : v === null || num(v, 0, 1e14, true)));
  if (!doc.deals.every(okDeal) || new Set(doc.deals.map((e) => e.id)).size !== doc.deals.length) return "DD010";
  if (Math.abs(Date.parse(doc.capturedAt) - Date.now()) > 300000) return "DD010";
  if (doc.kind === "weekly") {
    if (id !== DUE.id) return "DD012";
    if (Date.parse(doc.cutoff) !== Date.parse(DUE.cutoff) || doc.tz !== DUE.tz || doc.reportDate !== DUE.week || doc.label !== "") return "DD010";
  } else if (doc.label.replace(/^\s+|\s+$/g, "").length < 1) return "DD010";
  return null;
}

// ---------- damage: each takes {id, doc} (a good one) and a generator, and spoils it one way ----------
const DAMAGE = {
  dropField: (x, R) => { delete x.doc[R.pick(["v", "kind", "tz", "capturedAt", "reportDate", "currency", "unit", "rules", "totals", "deals"])]; },
  wrongType: (x, R) => { const [k, v] = R.pick([["v", "1"], ["v", 2], ["v", null], ["kind", "monthly"], ["kind", 5], ["tz", 5], ["tz", "Mars/Base"], ["tz", ""], ["capturedAt", 1790000000000], ["capturedAt", "not a time"],
    ["capturedAt", "2026-13-45T00:00:00Z"], ["reportDate", 20261213], ["currency", "GBP"], ["unit", "$K"], ["rules", []], ["rules", "x"], ["totals", null], ["deals", {}], ["deals", "none"]]); x.doc[k] = v; },
  extraField: (x, R) => { x.doc[R.pick(["alertRecipients", "notes", "recipients", "updated_by", "x"])] = R.pick([["ann.lee@example.test"], "private", 1, null]); },
  badDeal: (x, R) => { x.doc.deals.splice(R.int(x.doc.deals.length + 1), 0, R.pick([5, "x", null, [], { name: "No id" }, { id: 7 }, { id: "d", ev: "310" }, { id: "d", ev: {} }, { id: "d", ev: true }, { id: "d", notes: "private" }, { id: "d", target: "Calloway Insurance Co" }])); },
  fineDeal: (x, R) => { const f = { id: "d", name: "", stage: "", track: "Add", ev: null, stageSince: null, createdAt: null, lastActivityAt: null, decisions: null };
    x.doc.deals.splice(R.int(x.doc.deals.length + 1), 0, R.pick([f, { ...f, ev: 0 }, { ...f, ev: -5.5 }, { ...f, name: "n".repeat(120), deadReason: "Price" }, { ...f, outcomeDate: "2026-12-01" }])); },
  notAnObject: (x, R) => { x.doc = R.pick([[1, 2], "text", 5, null, true]); },
  noDocument: (x) => { x.doc = undefined; },
  badId: (x, R) => { x.id = R.pick(["weekly-1", "wk-2026-1-1", "bl-short", "bl-UPPERCASE01", "bl-" + "a".repeat(41), "", "wk-20261213", "xx-2026-12-13", "wk-2026-12-13 "]); },
  kindAgainstId: (x) => { x.id = x.doc.kind === "weekly" ? "bl-notaweekly001" : "wk-" + localDate(NOW - 3 * DAY, "UTC"); },
  anotherDay: (x, R) => { if (x.doc.kind === "weekly") x.id = "wk-" + localDate(Date.parse(x.doc.cutoff) + R.pick([-2, -1, 1, 2, 30]) * DAY, "UTC"); else x.doc.label = ""; },
  cutoffToCome: (x, R) => { const t = NOW + R.pick([2, 3, 40]) * DAY; x.doc.kind = "weekly"; x.doc.label = ""; x.doc.cutoff = iso(t); x.id = "wk-" + localDate(t, x.doc.tz); },
  capturedBeforeCutoff: (x) => { x.doc.kind = "weekly"; x.doc.label = ""; x.doc.cutoff = iso(NOW - 5 * 60000); x.id = "wk-" + localDate(NOW - 5 * 60000, x.doc.tz); x.doc.capturedAt = iso(NOW - 15 * 60000); },
  capturedLongAgo: (x, R) => { x.doc.capturedAt = iso(NOW + R.pick([-3, -2, 2, 3]) * DAY); },
  badLabel: (x, R) => { x.id = R.pick(BASELINES); x.doc.kind = "manual"; const v = R.pick(["", "   ", "x".repeat(81), 5, null, undefined]); if (v === undefined) delete x.doc.label; else x.doc.label = v; },
  fineLabel: (x, R) => { x.id = R.pick(BASELINES); x.doc.kind = "manual"; x.doc.label = R.pick(["x".repeat(80), "  Board meeting  ", "Q4"]); },
  tooBig: (x) => { x.doc.deals.push({ id: "big", name: "x".repeat(1200000) }); },
  tooMany: (x) => { x.doc.deals = Array.from({ length: 5001 }, (_, i) => ({ id: "d" + i })); },
  manyButFine: (x) => { x.doc.deals = Array.from({ length: 5000 }, (_, i) => ({ id: "d" + i, name: "", stage: "", track: "Add", ev: null, stageSince: null, createdAt: null, lastActivityAt: null, decisions: null })); },
  // snapshots_times.test.mjs (once pending): read by PostgreSQL as times and zones, never written by the page; refused now
  timeWord: (x, R) => { x.doc.capturedAt = R.pick(["now", "today", "tomorrow"]); },
  endlessCapture: (x, R) => { x.doc.capturedAt = R.pick(["infinity", "-infinity"]); },
  endlessCutoff: (x, R) => { x.doc.kind = "weekly"; x.doc.label = ""; x.doc.cutoff = "-infinity"; x.id = "wk-" + localDate(NOW + R.pick([7, 30, 365]) * DAY, "UTC"); },
  madeUpZone: (x, R) => { x.id = R.pick(BASELINES); x.doc.kind = "manual"; x.doc.label = "Board meeting"; x.doc.tz = R.pick(["FOO-167", "XYZ5", "Nowhere12"]); },
};
const KNOWN_DAMAGE = [];   // (snapshots_times is fixed: its four damages run with the rest)

// ---------- statements that would change or remove a row ----------
const SOME_NEW = "bl-directinsert1";
const MUTATE = {
  updateAll: () => `update public.snapshots set doc = '{}'`,
  updateOne: (id) => `update public.snapshots set doc = doc || '{"label":"changed"}' where id = ${lit(id)}`,
  updateId: (id) => `update public.snapshots set id = 'bl-renamed000001' where id = ${lit(id)}`,
  updateStamps: (id) => `update public.snapshots set created_at = now(), created_by = null where id = ${lit(id)}`,
  deleteAll: () => `delete from public.snapshots`,
  deleteOne: (id) => `delete from public.snapshots where id = ${lit(id)}`,
  truncate: () => `truncate public.snapshots`,
  truncateCascade: () => `truncate public.snapshots restart identity cascade`,
  upsert: (id) => `insert into public.snapshots (id, doc, summary) values (${lit(id)}, '{}', '{}') on conflict (id) do update set doc = excluded.doc`,
  mergeUpdate: (id) => `merge into public.snapshots s using (select ${lit(id)}::text as id) v on s.id = v.id when matched then update set doc = '{}'`,
  mergeDelete: (id) => `merge into public.snapshots s using (select ${lit(id)}::text as id) v on s.id = v.id when matched then delete`,
  lockRows: () => `select id from public.snapshots for update`,
  insert: (id) => `insert into public.snapshots (id, doc, summary) values (${lit(id)}, '{}', '{}')`,
};
const TOUCHES_ALL = ["updateAll", "deleteAll"];
/** What a statement should do: "refused" (42501), "23505", "nothing" (it runs and changes nothing) or "added" (a new row). */
function mutationOutcome(m, who, id, rows) {
  const there = id in rows, any = Object.keys(rows).length > 0;
  if (who !== "service" && who !== "owner") return "refused";                // logins and anon: no grant but SELECT
  if (who === "service") return m !== "insert" ? "refused" : there ? "23505" : "added";   // the restore's INSERT, nothing else
  if (m === "truncate") return "0A000";                                       // the owner: the withdrawals' foreign key refuses a plain TRUNCATE first
  if (m === "truncateCascade") return "refused";                             // ...and the triggers refuse it with CASCADE
  if (m === "insert") return there ? "23505" : "added";
  if (m === "upsert") return there ? "refused" : "added";
  if (m === "lockRows") return "nothing";
  return (TOUCHES_ALL.includes(m) ? any : there) ? "refused" : "nothing";
}

// ---------- the generator ----------
const SAVERS = [["corpdev", 55], ["corpdev2", 30], ["ceo", 6], ["noprofile", 4], ["anon", 2], ["service", 3]];
const EVERYONE = ["corpdev", "corpdev2", "ceo", "noprofile", "anon", "service", "owner"];
function someSpec(R, kind = R.weighted([["weekly", 6], ["manual", 4]])) {
  return { kind, tz: R.pick(ZONES), daysAgo: R.pick([0, 1, 1, 2, 3, 7, 14]), minutes: 1 + R.int(50), id: R.pick(BASELINES), label: R.pick(["Board meeting", "Quarter end", "Strategy day"]), deals: R.int(6), salt: R.int(1000), by: R.pick(["A. Chen", "Ann Lee"]) };
}
const G = {
  save: (R, who) => ({ t: "save", spec: someSpec(R), who: who || R.weighted(SAVERS) }),
  damaged(R) {
    const kinds = Object.keys(DAMAGE).filter((k) => PLAN.faces("snapshots_times") || !KNOWN_DAMAGE.includes(k)), heavy = ["tooBig", "tooMany", "manyButFine"];
    const how = R.weighted(kinds.map((k) => [k, heavy.includes(k) ? 0.25 : KNOWN_DAMAGE.includes(k) ? 3 : 1]));
    return { t: "save", spec: someSpec(R), damage: how, salt: R.int(2 ** 31), who: R.weighted([["corpdev", 70], ["corpdev2", 30]]) };
  },
  mutate(R, rows) {
    const ids = Object.keys(rows), m = R.pick(Object.keys(MUTATE));
    return { t: "mutate", m, who: R.pick(EVERYONE), id: m === "insert" && R.chance(0.6) ? SOME_NEW + R.int(3) : ids.length && R.chance(0.85) ? R.pick(ids) : "bl-neversaved001" };
  },
  read: (R) => ({ t: "read", who: R.pick(EVERYONE) }),
  pair(R) {
    const same = R.chance(0.6), spec = someSpec(R);
    const a = { t: "save", spec, who: "corpdev" };
    const b = R.weighted([
      [() => ({ t: "save", spec: same ? { ...spec, salt: spec.salt + 1, by: "Ann Lee" } : someSpec(R), who: "corpdev2" }), 60],
      [() => G.damaged(R), 10],
      [() => ({ t: "mutate", m: R.pick(Object.keys(MUTATE)), who: R.pick(["service", "corpdev2", "ceo"]), id: build(spec).id }), 15],
      [() => ({ t: "mutate", m: "insert", who: "service", id: build(spec).id }), 8],
      [() => ({ t: "save", spec, who: R.pick(["ceo", "noprofile", "anon"]) }), 7],
    ])();
    // free: both sent at once and left to race (whichever the database takes first, the result must be one of the two orders)
    return R.chance(0.3) ? { t: "pair", a, b, first: "a", free: true } : { t: "pair", a, b, first: R.pick(["a", "b"]), rollbackFirst: R.chance(0.2), commit: R.pick(["first", "second"]) };
  },
};
const nextOp = (R, rows) => R.weighted([[() => G.save(R), 30], [() => G.damaged(R), 28], [() => G.mutate(R, rows), 22], [() => G.read(R), 5], [() => G.pair(R), 18]])();

// ---------- the model: a map of id to row, and what each request should answer ----------
const UID = { corpdev: LOGINS.corpdev.id, corpdev2: LOGINS.corpdev2.id };
const stable = (x) => JSON.stringify(x, (k, v) => (isObj(v) ? Object.fromEntries(Object.keys(v).sort().map((key) => [key, v[key]])) : v));
/** The document a save sends: {id, doc} as built, then damaged if the operation says so. */
function sent(op) {
  const x = build(op.spec);
  if (op.damage) DAMAGE[op.damage](x, rng(op.salt));
  return x;
}
/** One request against the model. Returns {rows, answer}; answer: {error}, {saved}, {exists: row}, {n}, {ok}. */
function apply(rows, op, T) {
  if (op.t === "save") {
    const { id, doc } = sent(op);
    if (!(op.who in UID)) return { rows, answer: { error: ["42501"] } };          // not Corp Dev (anon: no grant at all)
    // a repeat of an id that is there (in its right form) is answered "exists" before the document is read
    if (typeof id === "string" && id in rows && /^(wk-\d{4}-\d{2}-\d{2}(-r([2-9]|[1-9]\d))?|bl-[a-z0-9]{8,40})$/.test(id)) return { rows, answer: { exists: { id, ...rows[id] } } };
    const v = verdict(id, doc);
    if (v === "?") return { rows, answer: { either: true } };
    if (v) return { rows, answer: { error: [v] } };
    return { rows: { ...rows, [id]: { doc, created_at: T, created_by: UID[op.who] } }, answer: { saved: { id, created_at: T, created_by: UID[op.who] } } };
  }
  if (op.t === "mutate") {
    const out = mutationOutcome(op.m, op.who, op.id, rows);
    if (out === "added") return { rows: { ...rows, [op.id]: { doc: {}, created_at: T, created_by: null } }, answer: { ok: true } };
    return { rows, answer: out === "nothing" ? { ok: true } : { error: [out === "refused" ? "42501" : out] } };
  }
  if (op.t === "read") return { rows, answer: op.who === "anon" ? { error: ["42501"] } : { n: ["noprofile", "ceo"].includes(op.who) ? 0 : Object.keys(rows).length } };   // Corp Dev only reads (the CEO, for now, nothing)
  throw new Error("unknown operation " + op.t);
}
function sqlOf(op) {
  if (op.t === "save") { const { id, doc } = sent(op); return `select public.snapshot_save(${lit(id)}, ${doc === undefined ? "null" : lit(JSON.stringify(doc)) + "::jsonb"}) as r`; }
  if (op.t === "mutate") return MUTATE[op.m](op.id);
  return `select count(*)::int as n from public.snapshots`;
}
function answerOk(want, got) {
  if (want.either) return !got.error || ["DD010", "DD011", "DD012"].includes(got.error.code);
  if (want.error) return !!got.error && want.error.includes(got.error.code);
  if (got.error) return false;
  if (want.ok) return true;
  if ("n" in want) return Number(got.rows[0].n) === want.n;
  const r = JSON.parse(got.rows[0].r);
  if (want.saved) return r.status === "saved" && stable({ id: r.id, created_at: r.created_at, created_by: r.created_by }) === stable(want.saved);
  return r.status === "exists" && stable({ id: r.id, doc: r.doc, created_at: r.created_at, created_by: r.created_by }) === stable(want.exists);
}
const brief = (got) => (got.error ? { error: got.error.code, message: got.error.message } : got.rows && got.rows[0] && got.rows[0].r ? JSON.parse(got.rows[0].r) : got.rows && got.rows[0] ? got.rows[0] : { ok: got.tag });
const show = (op) => (op.t === "pair" ? `AT THE SAME MOMENT (${op.free ? "left to race" : `${op.first} first${op.rollbackFirst ? ", then rolled back" : ""}`}): a) ${show(op.a)}  b) ${show(op.b)}`
  : op.t === "save" ? `${op.who} save ${sent(op).id}${op.damage ? ` damaged: ${op.damage} (${op.salt})` : ""} ${JSON.stringify(op.spec)}` : `${op.who} ${op.t} ${op.m || ""} ${op.id || ""}`);

// ---------- the database ----------
class Failure extends Error { constructor(check, message, detail) { super(message); this.check = check; this.detail = detail; } }
const fail = (check, message, detail) => { throw new Failure(check, message, detail); };
const db = startDb();
let obs, S1, S2, OWN, model, seen, stats;
async function open() { obs = await connect(db); S1 = session(await connect(db, "authenticator")); S2 = session(await connect(db, "authenticator")); OWN = session(await connect(db, "postgres")); }
const admin = async (sql) => { const r = await obs.query(sql); if (r.error) throw new Error(`the suite's own statement failed: ${r.error.code} ${r.error.message}`); return r; };
const readTable = async () => JSON.parse((await admin(`select coalesce(json_object_agg(id, json_build_object('doc', doc, 'created_at', created_at, 'created_by', created_by)), '{}'::json)::text from public.snapshots`)).results[0].rows[0][0]);
const bump = (o, k) => { o[k] = (o[k] || 0) + 1; };
const tally = (op, got) => { stats.requests++; bump(stats.out, `${op.t}${op.damage ? ":damaged" : ""}:${got.error ? got.error.code : op.t === "save" ? JSON.parse(got.rows[0].r).status : "ok"}`); };

/** After a step: one of the orders must explain the table and the answers; and nothing seen before may have changed. */
async function settle(parts, orders) {
  const table = await readTable();
  let best = null;
  for (const order of orders) {
    let rows = model; const wrong = [];
    for (const i of order) { const r = apply(rows, parts[i].op, parts[i].T); rows = r.rows; if (!answerOk(r.answer, parts[i].got)) wrong.push({ request: show(parts[i].op), expected: r.answer, got: brief(parts[i].got) }); }
    // a document too close to the size limit to call: take the database's word for whether it was kept
    for (const i of order) if (parts[i].op.t === "save" && parts[i].op.damage && !parts[i].got.error && verdict(sent(parts[i].op).id, sent(parts[i].op).doc) === "?") { const id = sent(parts[i].op).id; if (!(id in rows) && table[id]) rows = { ...rows, [id]: table[id] }; }
    const ids = [...new Set([...Object.keys(rows), ...Object.keys(table)])].filter((id) => stable(rows[id]) !== stable(table[id]));
    const score = wrong.length * 1000 + ids.length;
    if (!best || score < best.score) best = { score, rows, wrong, ids };
    if (!score) break;
  }
  if (best.score) fail(best.wrong.length ? "answer" : "state", best.wrong.length ? "a request's answer is not what the rules say" : "the table is not what the rules say",
    { answers: best.wrong, rows: best.ids.slice(0, 5).map((id) => ({ id, model: best.rows[id] ? JSON.stringify(best.rows[id]).slice(0, 300) : null, db: table[id] ? JSON.stringify(table[id]).slice(0, 300) : null })) });
  model = best.rows;
  // whatever the model says: a row, once there, is there for good and never changes; and what is kept passes the rules
  for (const [id, text] of seen) { if (!table[id]) fail("immutable", `snapshot ${id} is gone`, { after: parts.map((p) => show(p.op)) }); if (stable(table[id]) !== text) fail("immutable", `snapshot ${id} changed`, { was: text.slice(0, 300), is: stable(table[id]).slice(0, 300), after: parts.map((p) => show(p.op)) }); }
  for (const [id, row] of Object.entries(table)) {
    if (seen.has(id)) continue;
    seen.set(id, stable(row));
    const saver = parts.find((p) => p.op.t === "save" && !p.got.error && sent(p.op).id === id && JSON.parse(p.got.rows[0].r).status === "saved");
    if (saver && verdict(id, row.doc) && verdict(id, row.doc) !== "?") fail("rules", `the database kept snapshot ${id}, which the documented rules refuse (${verdict(id, row.doc)})`, { request: show(saver.op), doc: JSON.stringify(row.doc).slice(0, 600) });
    if (saver && stable(row.doc) !== stable(sent(saver.op).doc)) fail("rules", `snapshot ${id} was not stored as it was sent`, { request: show(saver.op) });
  }
  for (const p of parts) if (p.got.error && p.op.t === "save" && !["42501", "DD010", "DD011", "DD012"].includes(p.got.error.code)) fail("refusal", `a save was refused with ${p.got.error.code}, not one of the documented codes (42501, DD010, DD011, DD012)`, { request: show(p.op), got: brief(p.got) });
}
async function single(op) {
  const got = await (op.who === "owner" ? OWN : S1).request(op.who, sqlOf(op));
  tally(op, got);
  if (VERBOSE) console.log(`    ${show(op).slice(0, 200)}  ->  ${JSON.stringify(brief(got)).slice(0, 200)}`);
  await settle([{ op, got, T: got.now }], [[0]]);
}
async function pair(p) {
  const [x, y] = p.first === "a" ? [p.a, p.b] : [p.b, p.a];
  if (p.free) {
    const [gx, gy] = await Promise.all([S1.request(x.who, sqlOf(x)), S2.request(y.who, sqlOf(y))]);
    tally(x, gx); tally(y, gy); stats.pairs++; stats.free++;
    if (VERBOSE) console.log(`    RACED: ${show(x).slice(0, 160)} -> ${JSON.stringify(brief(gx)).slice(0, 120)}  ||  ${show(y).slice(0, 160)} -> ${JSON.stringify(brief(gy)).slice(0, 120)}`);
    return settle([{ op: x, got: gx, T: gx.now }, { op: y, got: gy, T: gy.now }], [[0, 1], [1, 0]]);
  }
  const Tx = await S1.begin(x.who), gx = await S1.run(sqlOf(x));
  const Ty = await S2.begin(y.who), pending = S2.run(sqlOf(y));
  const st = await settledOrBlocked(pending, S2.conn.pid, obs);
  const endFirst = () => S1.end(p.rollbackFirst ? "rollback" : "commit");
  let gy;
  if (!st.done || p.commit === "first") { await endFirst(); gy = await pending; await S2.end("commit"); } else { gy = st.value; await S2.end("commit"); await endFirst(); }
  tally(x, gx); tally(y, gy); stats.pairs++; if (!st.done) stats.waited++;
  if (VERBOSE) console.log(`    AT ONCE${st.done ? "" : " (the second waited)"}: ${show(x).slice(0, 160)} -> ${JSON.stringify(brief(gx)).slice(0, 120)}  ||  ${show(y).slice(0, 160)} -> ${JSON.stringify(brief(gy)).slice(0, 120)}`);
  const parts = [{ op: x, got: gx, T: Tx }, { op: y, got: gy, T: Ty }];
  if (p.rollbackFirst) {
    if (!answerOk(apply(model, x, Tx).answer, gx)) fail("answer", "a request's answer is not what the rules say (it was rolled back afterwards)", { request: show(x), got: brief(gx) });
    await settle(parts.slice(1), [[0]]);
  } else await settle(parts, [[0, 1], [1, 0]]);
}
async function reset() {
  // a throwaway table: the suite's own superuser empties it between sequences (the trigger is for everyone else)
  await admin(`begin; set local session_replication_role = replica; delete from public.snapshots; commit;`);
  model = {}; seen = new Map();
}
async function runSequence({ ops = null, seed = null }) {
  await reset();
  const ran = [], R = seed === null ? null : rng(seed), length = R ? (PLAN.minutes ? R.pick([15, 30, 60]) : 14 + R.int(12)) : ops.length;
  try {
    for (let i = 0; i < length; i++) {
      const op = R ? nextOp(R, model) : ops[i];
      ran.push(op);
      if (VERBOSE) console.log(`  ${i + 1}. ${show(op).slice(0, 240)}`);
      await (op.t === "pair" ? pair : single)(op);
    }
  } catch (e) {
    if (!(e instanceof Failure)) throw e;
    for (const s of [S1, S2]) if (s.held) await s.end("rollback");
    return { ops: ran, failure: { at: ran.length - 1, check: e.check, message: e.message, detail: e.detail } };
  }
  return { ops: ran, failure: null };
}
async function report(seed, ops, failure) {
  const prefix = ops.slice(0, failure.at + 1), again = await runSequence({ ops: prefix });
  const lines = [`seed ${seed}: ${failure.message}`, `  check: ${failure.check}; first failed at operation ${failure.at + 1} of ${ops.length}`];
  let small = prefix, f = failure;
  if (!again.failure) lines.push("  running that prefix again did NOT fail: this failure depends on something other than the sequence");
  else {
    const res = await shrink(prefix, async (list) => { const r = await runSequence({ ops: list }); return r.failure && r.failure.check === failure.check ? r.failure : null; }, { tries: 120 });
    small = res.list; f = (await runSequence({ ops: small })).failure || again.failure;
    lines.push(`  the shortest prefix of the sequence that still fails: its first ${prefix.length} operations; shrunk further to ${small.length}:`);
  }
  small.forEach((op, i) => lines.push(`    ${i + 1}. ${show(op).slice(0, 400)}`));
  lines.push(`  ${f.message}`, `  ${JSON.stringify(f.detail, null, 1).split("\n").join("\n  ").slice(0, 4000)}`);
  mkdirSync(join(ROOT, "tests", "out"), { recursive: true });
  writeFileSync(join(ROOT, "tests", "out", `snapshots_random-${seed}.json`), JSON.stringify({ seed, check: failure.check, message: failure.message, ops: small }, null, 1));
  lines.push(`  again: SNAPSHOTS_RANDOM_SEED=${seed} SNAPSHOTS_RANDOM_RUNS=1 node tests/db/snapshots_random.test.mjs`, `         SNAPSHOTS_RANDOM_REPLAY=tests/out/snapshots_random-${seed}.json node tests/db/snapshots_random.test.mjs   (the shrunk one; times are measured from the run's own clock)`);
  lines.push(`FAIL db/snapshots_random seed ${seed}: ${failure.message}; shrunk to ${small.length} operations in tests/out/snapshots_random-${seed}.json`);
  return lines.join("\n");
}

// ---------- the run ----------
const t0 = Date.now();
try {
  const applied = db.applyMigrations();
  ok("every migration applies", applied.every((r) => r.ok), applied.filter((r) => !r.ok));
  db.seedLogins();
  // the weekly cutoff, confirmed 30 days ago (as a restore writes it), its cutoff two days back; and the zones the database lists
  db.q("service").count(`insert into public.snapshot_schedules (weekday, at_time, tz, effective_from, set_at) values (${(new Date().getUTCDay() + 5) % 7}, '12:00', 'UTC', now() - interval '30 days', now() - interval '30 days')`);
  DUE = db.q("corpdev").rows(`select public.snapshot_due(null) as r`).rows[0].r;
  ok("a weekly snapshot is due for the suite to build", DUE.status === "due", DUE);
  ZONESET = new Set(db.rows(`select name from pg_timezone_names`).map((r) => r.name));
  await open();
  stats = { sequences: 0, requests: 0, pairs: 0, waited: 0, free: 0, out: {} };
  if (PLAN.replay) {
    const saved = JSON.parse(readFileSync(PLAN.replay, "utf8")), r = await runSequence({ ops: saved.ops });
    ok(`replay of ${PLAN.replay} (${saved.ops.length} operations)`, !r.failure, r.failure);
  } else {
    const until = PLAN.minutes ? t0 + PLAN.minutes * 60_000 : null;
    let failed = false;
    for (let i = 0; until ? Date.now() < until : i < PLAN.runs; i++) {
      if (!until && Date.now() - t0 > BUDGET_MS) { console.log(`db/snapshots_random: stopped after ${i} of ${PLAN.runs} sequences to stay inside its share of a minute`); break; }
      const seed = (PLAN.base + i) >>> 0, r = await runSequence({ seed });
      stats.sequences++;
      if (r.failure) { failed = true; ok(`sequence ${i + 1}, seed ${seed}`, false); console.log(await report(seed, r.ops, r.failure)); break; }
      ok(`sequence ${i + 1}, seed ${seed}`, true);
    }
    const o = stats.out, n = (k) => o[k] || 0;
    if (!failed && !PLAN.known && stats.sequences >= 60) {
      const thin = Object.entries({ "saved": n("save:saved"), "exists": n("save:exists"), "damaged and refused for shape (DD010)": n("save:damaged:DD010"), "damaged and refused for size (DD011)": n("save:damaged:DD011"),
        "damaged but still fine": n("save:damaged:saved") + n("save:damaged:exists"), "refused callers": n("save:42501"), "refused changes": n("mutate:42501"), "pairs where one waited": stats.waited, "pairs where neither waited": stats.pairs - stats.waited - stats.free, "pairs left to race": stats.free,
      }).filter(([, v]) => v < 3).map(([k, v]) => `${k}: ${v}`);
      ok("the sequences reached every kind of outcome at least three times", thin.length === 0, thin);
    }
    console.log(`db/snapshots_random: seeds ${PLAN.base} to ${(PLAN.base + Math.max(0, stats.sequences - 1)) >>> 0}, ${stats.sequences} sequences, ${stats.requests} requests (${stats.pairs} pairs at the same moment: ${stats.waited} where one was seen waiting for the other, ${stats.free} left to race), ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    if (PLAN.minutes || VERBOSE || process.env.SNAPSHOTS_RANDOM_STATS === "1") console.log("outcomes: " + JSON.stringify(Object.fromEntries(Object.entries(o).sort())));
  }
} finally {
  try { for (const c of [obs, S1?.conn, S2?.conn, OWN?.conn]) if (c && !c.closed && !c.busy) await c.close(); } catch { /* the cluster is stopped next */ }
  db.close();
}
done();
