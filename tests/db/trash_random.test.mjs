// The trash (supabase/migrations/0012_archive.sql, on 0001 to 0011) under random sequences of operations, checked
// against a plain model after every one. Seeded: the same seed runs the same sequence.
//
// A small world (five deal ids, four banker ids, thirteen note ids, one id shared by all three tables) and every
// kind of request the page, an old copy of the page, the CEO, a login with no profile, an anonymous caller, the
// service key and the owner can send at it: create (insert, and the page's upsert), save with the right version, a
// stale one or none, notes of every kind (questions, follow-ups, answers, alert records, notes on a deal and a banker
// at once, replies with no deal of their own), move a note, delete a note, archive_deal / archive_banker with the
// right, a stale or no version, a plain DELETE (to the trash for Corp Dev, for good for the service key),
// restore_archive of an entry in any order, twice, or one that doesn't exist, a record written with an id that is in
// the trash, an id change, a history row brought back from a backup with 0010's restore marks (which must then go
// through the trash and back with them), attempts on every trash table and inner function, a restore meeting a
// planted clash, and
// PAIRS of requests on two connections at the same moment: one is run and held open before its commit, the other
// runs until it finishes or waits for the first, then both end (in either order, or the first rolled back); now and
// then a third request runs and commits before the first ends. No sleeps: the interleaving is exact and the same on
// every run.
//
// After every request (or pair):
//   * the model (tests/db/trash-model.mjs, written from the documented rules) says what every table should hold and
//     what the request should have answered; the database must hold exactly that, row for row, stamp for stamp. For a
//     pair, it must equal one of the two orders the requests could have run in.
//   * whatever the model says: no row is both in the tracker and in the trash; every row ever seen is in the tracker
//     or in exactly one entry that is still in the trash, unless a request that may delete it ran; no note in the
//     tracker points at a deal or banker in the trash; every entry's counts are what it holds; history ids are unique,
//     no history row ever changes or disappears, and a restored record's history is the rows that went, with their ids,
//     times and authors, plus the two lines the trash adds; a row comes back exactly as it went; and nothing the CEO
//     can read holds anything of a record in the trash.
//   * every sequence ends by moving everything to the trash and restoring it in a random order (every table must be
//     exactly as before, the two history lines per record apart), then restoring whatever else is in the trash (the
//     trash tables must end empty).
//
// On a failure it prints the seed, the shortest prefix of the sequence that still fails, and a shrunk list of
// operations (also written to tests/out/), and stops (long mode goes on to the next seed, up to five failures, so
// one long run shows every way it failed). Environment (see random-kit.mjs): TRASH_RANDOM_SEED,
// TRASH_RANDOM_RUNS, TRASH_RANDOM_MINUTES (long mode), TRASH_RANDOM_REPLAY, TRASH_RANDOM_KNOWN, TRASH_RANDOM_VERBOSE.
//
// Known defects, each with its own suite: trash_restore_race, trash_recreate_race, trash_reply_race,
// trash_phantom_parent, trash_restore_history, trash_unlinked_flag, trash_ceo_dd006 (tests/db/<name>.test.mjs). Migration
// 0017 fixes all seven: with it (the default) the run races them like anything else; without it
// (DB_SKIP_MIGRATIONS=0017) knownDefect() and the generator's notes below steer round them as before.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startDb, skipWithoutPostgres, checker, ROOT, LOGINS, lit, claimsFor } from "./harness.mjs";
import { connect, session, settledOrBlocked } from "./pgwire.mjs";
import { rng, runPlan, shrink } from "./random-kit.mjs";
import { HAS_0018 } from "./permission-matrix.mjs";
import { emptyState, applyOp, canon, dbCanon, adopt, diffCanon, maskAnswer, histContent, stable, loose, isCorp, openEntry, lastClosed, inTrash, rowOf, goesWith, TABLE, KIND, OLD, NOSUCH, RUN } from "./trash-model.mjs";

skipWithoutPostgres("db/trash_random");
const { ok, done } = checker();
const PLAN0 = runPlan("TRASH_RANDOM", process.env, { runs: 150, seed: 20261213 });
// Migration 0017 fixes these known defects: with 0017 in place (the default) the run races them like anything else;
// without it (DB_SKIP_MIGRATIONS=0017, as on a project that hasn't run it) it steers round them as before.
const FIXED_BY_0017 = ["trash_restore_race", "trash_recreate_race", "trash_reply_race", "trash_phantom_parent", "trash_restore_history", "trash_unlinked_flag", "trash_ceo_dd006"];
let has0017 = false;
const PLAN = { ...PLAN0, faces: (d) => PLAN0.faces(d) || (has0017 && FIXED_BY_0017.includes(d)) };
const VERBOSE = process.env.TRASH_RANDOM_VERBOSE === "1";
const BUDGET_MS = 45_000;                      // the default run stops starting new sequences after this long

// ---------- the small world ----------
const POOL = { deals: ["d1", "d2", "d3", "d4", "x1"], bankers: ["b1", "b2", "b3", "x1"], notes: ["n1", "n2", "n3", "n4", "n5", "n6", "n7", "n8", "n9", "n10", "n11", "n12", "x1"] };
const DEALS = { d1: "Project Alder", d2: "Project Birch", d3: "Project Cedar", d4: "Project Dogwood", x1: "Project Elm" };
const BANKERS = { b1: ["R. Okafor", "Westmere Partners"], b2: ["T. Varga", "Lindqvist Capital"], b3: ["Ann Lee", "Tarrow Mutual"], x1: ["A. Chen", "Northwind Holdings"] };
const TARGETS = ["Calloway Insurance Co", "Tarrow Mutual", "Northwind Holdings"];
const STAGES = ["Screening", "NDA signed", "LOI", "Diligence", "On hold"];
const PHRASES = ["Intro call", "Sent the teaser", "Reserve review booked", "Where are we on price?", "Waiting on the data room", "Coffee with the team", "Café follow-up, as agreed", "It's the seller's turn"];
/** Every record carries a mark nothing else holds, so "the CEO can read nothing of a trashed record" is a text search. */
const mark = (table, id) => `mk:${table}:${id};`;
const WRITERS = [["corpdev", 58], ["corpdev2", 24], ["service", 6], ["owner", 2], ["ceo", 5], ["noprofile", 3], ["anon", 2]];
const CORP = [["corpdev", 65], ["corpdev2", 35]];
const CALLERS = [["corpdev", 55], ["corpdev2", 28], ["ceo", 6], ["noprofile", 4], ["anon", 3], ["service", 3], ["owner", 1]];
const notOwner = (who) => (who === "owner" ? "service" : who);   // a pair runs on the API's two connections
const SOURCE = "a.example.test";                                 // the made-up project the backup's history rows came from

function classes(s, table) {
  return { live: POOL[table].filter((id) => s.live[table][id]), trash: POOL[table].filter((id) => inTrash(s, table, id)), free: POOL[table].filter((id) => !s.live[table][id] && !inTrash(s, table, id)) };
}
/** An id of the table from the tracker, the trash or neither, as often as the weights say (classes with none are skipped). */
function someId(R, s, table, w) {
  const c = classes(s, table), has = Object.keys(w).filter((k) => c[k].length && w[k] > 0);
  return has.length ? R.pick(c[R.weighted(has.map((k) => [k, w[k]]))]) : R.pick(POOL[table]);
}

function dealDoc(R, id) {
  const doc = { mk: mark("deals", id), stage: R.pick(STAGES) }, name = DEALS[id], c = R.rnd(), b = R.rnd();
  if (c < 0.78) doc.codename = name; else if (c < 0.85) doc.codename = `  ${name}  `; else if (c < 0.9) doc.codename = "   "; else if (c < 0.95) doc.codename = `${name} ${"and a long name ".repeat(14)}`;
  if (R.chance(0.6)) doc.target = R.pick(TARGETS);
  // The list of linked bankers is always there by default: a deal that has lost the whole field is the known defect
  // in trash_unlinked_flag.test.mjs; with 0017 such deals are written by default (TRASH_RANDOM_KNOWN=1 writes such deals too).
  if (b < 0.04) doc.bankerIds = R.pick(POOL.bankers);          // text where the page writes a list: links nothing
  else if (b < 0.92 || !PLAN.faces("trash_unlinked_flag")) doc.bankerIds = R.subset(POOL.bankers, 0.4);
  if (R.chance(0.4)) doc.ev = 10 + R.int(900);
  return doc;
}
function bankerDoc(R, id) {
  const [name, firm] = BANKERS[id], doc = { mk: mark("bankers", id) }, c = R.rnd();
  if (c < 0.82) doc.name = name; else if (c < 0.9) doc.name = ` ${name} `; else if (c < 0.95) doc.name = "";
  if (R.chance(0.7)) doc.firm = firm;
  if (R.chance(0.3)) doc.relationship = R.pick(["Strong", "Warm", "New"]);
  return doc;
}
function noteDoc(R, s, id, want = {}) {
  const kind = "kind" in want ? want.kind : R.weighted([["Update", 30], ["Call", 15], ["Email", 10], ["Question", 14], ["Answer", 14], ["Alert", 8], [null, 3]]);
  const doc = { text: `${R.pick(PHRASES)} [${mark("notes", id)}]`, createdAt: 1790000000000 + R.int(1e6) };
  if (kind) doc.kind = kind;
  const qa = kind === "Question" || kind === "Answer" || kind === "Alert";
  const shape = want.shape || R.weighted(qa ? [["deal", 85], ["both", 10], ["none", 5]] : [["deal", 42], ["banker", 22], ["both", 28], ["none", 8]]);
  const w = want.parents || { live: 8, trash: 1.2, free: 0.8 };
  if (shape === "deal" || shape === "both") doc.dealId = want.dealId || someId(R, s, "deals", w);
  if (shape === "banker" || shape === "both") doc.bankerId = want.bankerId || someId(R, s, "bankers", w);
  if (kind === "Answer" || (kind === "Question" && R.chance(0.3)) || R.chance(0.05)) {
    const qs = Object.keys(s.live.notes).filter((q) => s.live.notes[q].doc.kind === "Question" && s.live.notes[q].doc.dealId === doc.dealId && q !== id);
    doc.replyTo = qs.length && R.chance(0.8) ? R.pick(qs) : someId(R, s, "notes", { live: 6, trash: 2, free: 2 });
    const odd = R.rnd();                           // shapes the page never writes: a reply with no deal of its own, or another deal's
    if (odd < 0.12) delete doc.dealId; else if (odd < 0.2) doc.dealId = someId(R, s, "deals", w);
  }
  if (kind === "Alert") { doc.to = ["ann.lee@example.test"]; doc.count = 1; }
  return doc;
}
/** A question as the page's postQuestion() sends it for this login ("$now" becomes the clock when it is sent). */
function questionDoc(R, s, id, dealId) {
  const doc = { kind: "Question", text: `${R.pick(PHRASES)} [${mark("notes", id)}]`, dealId, createdAt: "$now", authorId: LOGINS.ceo.id, authorName: LOGINS.ceo.name };
  const qs = Object.keys(s.live.notes).filter((q) => s.live.notes[q].doc.kind === "Question" && s.live.notes[q].doc.dealId === dealId);
  if (R.chance(0.35)) doc.replyTo = qs.length && R.chance(0.8) ? R.pick(qs) : someId(R, s, "notes", { live: 5, trash: 3, free: 2 });
  const wrong = R.rnd();                           // now and then something the rule refuses
  if (wrong < 0.04) doc.closedAt = 1790000000000; else if (wrong < 0.08) doc.authorId = LOGINS.corpdev.id; else if (wrong < 0.11) doc.kind = "Update"; else if (wrong < 0.14) doc.bankerId = R.pick(POOL.bankers);
  return doc;
}

const dealPatch = (R, id) => R.weighted([
  [() => ({ patch: { stage: R.pick(STAGES) } }), 25], [() => ({ patch: { ev: 10 + R.int(900) } }), 12], [() => ({ patch: { nextStep: R.pick(PHRASES) } }), 12],
  [() => ({ patch: { codename: R.pick([DEALS[id], DEALS[id] + " II", "", "  " + DEALS[id]]) } }), 12], [() => ({ patch: { bankerIds: R.subset(POOL.bankers, 0.5) } }), 18],
  [() => ({ patch: { stageSince: 1790000000000 + R.int(1e6) } }), 5], [() => ({ patch: {} }), 4], [() => ({ patch: {}, drop: ["target"] }), 6], [() => ({ patch: { target: R.pick(TARGETS) } }), 6],
  [() => ({ patch: {}, drop: ["bankerIds"] }), PLAN.faces("trash_unlinked_flag") ? 4 : 0],
])();
const bankerPatch = (R, id) => R.weighted([
  [() => ({ patch: { relationship: R.pick(["Strong", "Warm", "New"]) } }), 30], [() => ({ patch: { firm: R.pick([BANKERS[id][1], "Halden Reinsurance", ""]) } }), 20],
  [() => ({ patch: { name: R.pick([BANKERS[id][0], BANKERS[id][0] + " Jr", ""]) } }), 20], [() => ({ patch: { lastContact: "2026-11-0" + (1 + R.int(9)) } }), 15],
  [() => ({ patch: { updatedByName: "Corp Dev" } }), 5], [() => ({ patch: {}, drop: ["firm"] }), 6], [() => ({ patch: {} }), 4],
])();
const notePatch = (R, s, id) => R.weighted([
  [() => ({ patch: { text: `${R.pick(PHRASES)}, edited [${mark("notes", id)}]` } }), 25], [() => ({ patch: { closedAt: 1790000000000 + R.int(1e6) } }), 8],
  [() => ({ patch: { dealId: someId(R, s, "deals", { live: 6, trash: 3, free: 1 }) } }), 22], [() => ({ patch: { bankerId: someId(R, s, "bankers", { live: 6, trash: 3, free: 1 }) } }), 14],
  [() => ({ patch: {}, drop: ["dealId"] }), 8], [() => ({ patch: {}, drop: ["bankerId"] }), 6], [() => ({ patch: { kind: R.pick(["Update", "Call", "Question", "Answer", "Alert"]) } }), 5],
  [() => ({ patch: { replyTo: someId(R, s, "notes", { live: 7, trash: 2, free: 1 }) } }), 5], [() => ({ patch: {} }), 3],
])();

// ---------- the generator: one operation at a time, looking at the model so that most requests mean something ----------
const G = {
  putRecord(R, s, w = { free: 6, live: 2, trash: 2 }, who = null) {
    const table = R.pick(["deals", "deals", "bankers"]), id = someId(R, s, table, w), live = !!s.live[table][id];
    return { t: "put", table, id, doc: table === "deals" ? dealDoc(R, id) : bankerDoc(R, id), mode: R.chance(live ? 0.7 : 0.5) ? "upsert" : "insert", who: who || R.weighted(WRITERS) };
  },
  putNote(R, s, want = {}) {
    const id = want.id || someId(R, s, "notes", { free: 7, live: 1.5, trash: 1.5 }), doc = noteDoc(R, s, id, want);
    return { t: "put", table: "notes", id, doc, mode: R.chance(0.8) ? "insert" : "upsert", who: want.who || (doc.kind === "Alert" && R.chance(0.7) ? "service" : R.weighted(WRITERS)) };
  },
  ask(R, s, dealId) {
    const id = someId(R, s, "notes", { free: 8, live: 1, trash: 1 });
    return { t: "put", table: "notes", id, doc: questionDoc(R, s, id, dealId || someId(R, s, "deals", { live: 7, trash: 2, free: 1 })), mode: "insert", who: R.chance(0.9) ? "ceo" : "noprofile" };
  },
  editRecord(R, s, want = {}) {
    const table = want.table || R.pick(["deals", "deals", "bankers"]), id = want.id || someId(R, s, table, { live: 8, trash: 1.5, free: 0.5 });
    return { t: "edit", table, id, ...(table === "deals" ? dealPatch(R, id) : bankerPatch(R, id)), ver: want.ver || R.weighted([["current", 7], ["stale", 2], ["none", 1]]), who: want.who || R.weighted(WRITERS) };
  },
  editNote(R, s, want = {}) {
    const id = want.id || someId(R, s, "notes", { live: 8, trash: 1.5, free: 0.5 });
    return { t: "edit", table: "notes", id, ...(want.change || notePatch(R, s, id)), ver: want.ver || R.weighted([["current", 6], ["stale", 1.5], ["none", 2.5]]), who: want.who || R.weighted(WRITERS) };
  },
  delNote: (R, s, id) => ({ t: "del", table: "notes", id: id || someId(R, s, "notes", { live: 8, trash: 1, free: 1 }), who: R.weighted(WRITERS) }),
  archive(R, s, want = {}) {
    const kind = want.kind || R.pick(["deal", "deal", "banker"]), id = want.id || someId(R, s, TABLE[kind], { live: 8, trash: 1.5, free: 0.5 });
    return { t: "archive", kind, id, ver: want.ver || R.weighted([["current", 7.5], ["stale", 1.5], ["null", 1]]), who: want.who || R.weighted(CALLERS) };
  },
  /** Moves the other record of a note that is already in the trash (so a deal and a banker of one note are both there). */
  archiveOther(R, s) {
    const c = s.entries.filter((e) => e.restored_at === null).flatMap((e) => Object.values(e.notes).flatMap((n) => [["deal", n.doc.dealId], ["banker", n.doc.bankerId]].filter(([k, id]) => typeof id === "string" && s.live[TABLE[k]][id])));
    const [kind, id] = c.length ? R.pick(c) : [null, null];
    return G.archive(R, s, c.length ? { kind, id, ver: "current", who: R.weighted(CORP) } : {});
  },
  /** A plain DELETE of a deal or banker: an old copy of the page (Corp Dev), the restore script (the service key), or someone who may not. */
  delRecord(R, s, want = {}) {
    const table = want.table || R.pick(["deals", "deals", "bankers"]);
    return { t: "del", table, id: want.id || someId(R, s, table, { live: 9, trash: 0.5, free: 0.5 }), who: want.who || R.weighted([["corpdev", 50], ["corpdev2", 20], ["service", 12], ["owner", 3], ["ceo", 7], ["noprofile", 4], ["anon", 4]]) };
  },
  delAll: (R) => ({ t: "del", table: R.pick(["deals", "bankers", "notes"]), all: true, who: R.weighted([["corpdev", 60], ["corpdev2", 25], ["ceo", 10], ["anon", 5]]) }),
  restore(R, s, want = {}) {
    const open = s.entries.filter((e) => e.restored_at === null), closed = s.entries.filter((e) => e.restored_at !== null);
    const sel = want.sel || R.weighted([["open", open.length ? 80 : 0], ["closed", closed.length ? 10 : 0], ["nosuch", 6]]);
    const e = want.entry || (sel === "open" ? R.pick(open) : sel === "closed" ? R.pick(closed) : null);
    return { t: "restore", sel, kind: e ? e.kind : "deal", id: e ? e.record_id : "d1", who: want.who || R.weighted(CALLERS) };
  },
  /** A history row brought back from a backup (0010's restore_history, the service key), marked as restored: for a
   *  record in the tracker (or one that isn't anywhere), so that it then travels through the trash with its marks. */
  imported(R, s) {
    const facing = PLAN.faces("trash_restore_history"), table = R.pick(["deals", "deals", "bankers"]), id = someId(R, s, table, { live: 8.5, free: 1.5, trash: facing ? 4 : 0 });
    const inTheTrash = new Set(s.entries.flatMap((e) => e.history).filter((h) => h.marks).map((h) => h.marks[2]));
    let n = 1 + R.int(30); while (!facing && inTheTrash.has(n)) n++;       // an earlier row again only while it is in the tracker (then: skipped, 0 added)
    return { t: "imported", table, id, source: SOURCE, n, op: "update", changes: { stage: { from: R.pick(STAGES), to: R.pick(STAGES) } }, at: `2026-0${1 + R.int(9)}-1${R.int(10)}T09:00:00+00:00`,
      by: R.pick([LOGINS.corpdev.id, LOGINS.corpdev2.id, null]), who: R.weighted([["service", 88], ["corpdev", 5], ["ceo", 4], ["anon", 3]]) };
  },
  idChange(R, s) {
    const table = R.pick(["deals", "bankers", "notes"]), from = someId(R, s, table, { live: 8, trash: 1, free: 1 });
    return { t: "idchange", table, from, to: R.pick(POOL[table].filter((x) => x !== from)), who: R.weighted([["corpdev", 40], ["corpdev2", 15], ["service", 20], ["owner", 15], ["ceo", 5], ["anon", 5]]) };
  },
  probe(R, s) {
    const p = R.pick(Object.keys(PROBES)), who = R.pick(PROBES[p].who);
    return { t: "probe", p, who, table: R.pick(PROBES[p].tables || ["-"]), verb: R.pick(PROBES[p].verbs || ["-"]), kind: R.pick(["deal", "banker"]), id: someId(R, s, "deals", { live: 5, trash: 4, free: 1 }) };
  },
  plant: (R, s) => { const e = R.pick(s.entries.filter((x) => x.restored_at === null)); return { t: "plant", kind: e.kind, id: e.record_id, what: R.pick(["record", "record", "history"]), who: R.weighted(CORP) }; },
  roundtrip: (R) => ({ t: "roundtrip", seed: R.int(2 ** 31) }),
  drain: (R) => ({ t: "drain", seed: R.int(2 ** 31) }),

  /** Two requests at the same moment, chosen so that they usually meet. */
  pair(R, s) {
    const live = (kind) => Object.keys(s.live[TABLE[kind]]), open = s.entries.filter((e) => e.restored_at === null);
    const anyLive = () => { const kind = R.pick(["deal", "deal", "banker"]); return live(kind).length ? [kind, R.pick(live(kind))] : live("deal").length ? ["deal", R.pick(live("deal"))] : live("banker").length ? ["banker", R.pick(live("banker"))] : null; };
    const move = (kind, id) => (R.chance(0.78) ? G.archive(R, s, { kind, id, ver: "current", who: R.weighted(CORP) }) : G.delRecord(R, s, { table: TABLE[kind], id, who: R.weighted(CORP) }));
    const key = (kind) => (kind === "deal" ? "dealId" : "bankerId");
    const notesOn = (kind, id) => Object.keys(s.live.notes).filter((n) => s.live.notes[n].doc[key(kind)] === id);
    const simple = () => R.weighted([[() => G.putRecord(R, s), 2], [() => G.putNote(R, s), 3], [() => G.ask(R, s), 1], [() => G.editRecord(R, s), 2], [() => G.editNote(R, s), 2], [() => G.delNote(R, s), 1],
      [() => G.archive(R, s), 3], [() => G.delRecord(R, s), 1], [() => G.restore(R, s), 3], [() => G.idChange(R, s), 0.5]])();
    const scen = R.weighted([["archive-edit", 16], ["archive-note", 22], ["restore-parent", 14], ["two-restores", 14], ["two-archives", 12], ["restore-write", 10], ["edit-edit", 5], ["any", 7], ["phantom", 4]]);
    let a, b;
    const x = anyLive();
    if (scen === "phantom") {
      // a note for a deal or banker that isn't there, while a second connection creates that record and deletes it
      // (an old page's delete: to the trash), both before the note's request ends
      const kind = R.pick(["deal", "banker"]), table = TABLE[kind], free = classes(s, table).free;
      const holding = open.filter((e) => Object.values(e.notes).some((n) => free.includes(n.doc[key(kind)])));
      if (free.length) {
        const e = holding.length && R.chance(0.4) ? R.pick(holding) : null;
        const id = e ? R.pick(Object.values(e.notes).map((n) => n.doc[key(kind)]).filter((v) => free.includes(v))) : R.pick(free);
        a = e ? G.restore(R, s, { sel: "open", entry: e, who: R.weighted(CORP) }) : G.putNote(R, s, { id: someId(R, s, "notes", { free: 1 }), [key(kind)]: id, shape: kind, kind: "Update", who: R.weighted(CORP) });
        b = { t: "put", table, id, doc: kind === "deal" ? dealDoc(R, id) : bankerDoc(R, id), mode: "insert", who: R.weighted(CORP) };
        return { t: "pair", a, b, third: G.delRecord(R, s, { table, id, who: R.weighted(CORP) }), first: "a", rollbackFirst: false, commit: "second" };
      }
    }
    if (scen === "archive-edit" && x) {
      const [kind, id] = x, table = TABLE[kind];
      a = move(kind, id);
      b = R.weighted([
        [() => G.editRecord(R, s, { table, id, ver: "current", who: R.weighted(CORP) }), 50], [() => G.editRecord(R, s, { table, id, ver: "none", who: R.weighted(CORP) }), 15],
        [() => ({ t: "put", table, id, doc: kind === "deal" ? dealDoc(R, id) : bankerDoc(R, id), mode: R.chance(0.8) ? "upsert" : "insert", who: R.weighted(CORP) }), 20],
        [() => ({ t: "idchange", table, from: id, to: R.pick(POOL[table].filter((y) => y !== id)), who: R.weighted(CORP) }), 5], [() => G.delRecord(R, s, { table, id, who: "service" }), 10],
      ])();
    } else if (scen === "archive-note" && x) {
      const [kind, id] = x, on = notesOn(kind, id), others = Object.keys(s.live.notes).filter((n) => !on.includes(n));
      a = move(kind, id);
      b = R.weighted([
        [() => G.putNote(R, s, { id: someId(R, s, "notes", { free: 9, live: 1 }), [key(kind)]: id, shape: R.pick([kind, "both"]), who: R.weighted(CORP), kind: R.pick(["Update", "Call", "Answer"]) }), 30],
        [() => G.ask(R, s, id), kind === "deal" ? 12 : 0],
        [() => G.putNote(R, s, { id: someId(R, s, "notes", { free: 9, live: 1 }), dealId: id, shape: "deal", who: "service", kind: "Alert" }), kind === "deal" ? 6 : 0],
        [() => G.editNote(R, s, { id: R.pick(others), change: { patch: { [key(kind)]: id } }, who: R.weighted(CORP) }), others.length ? 15 : 0],
        [() => { const n = R.pick(on); return G.editNote(R, s, { id: n, change: { patch: { text: `${R.pick(PHRASES)}, edited [${mark("notes", n)}]` } }, who: R.weighted(CORP) }); }, on.length ? 10 : 0],
        [() => G.editNote(R, s, { id: R.pick(on), change: R.chance(0.5) ? { patch: {}, drop: [key(kind)] } : { patch: { [key(kind)]: R.pick(POOL[TABLE[kind]].filter((y) => y !== id)) } }, who: R.weighted(CORP) }), on.length ? 12 : 0],
        [() => G.delNote(R, s, R.pick(on)), on.length ? 8 : 0],
        [() => { const n = G.putNote(R, s, { id: someId(R, s, "notes", { free: 9, live: 1 }), who: R.weighted(CORP), kind: "Answer", shape: R.pick(["deal", "none"]), dealId: id }); n.doc.replyTo = R.pick(on); return n; }, on.length && kind === "deal" ? 7 : 0],
      ])();
    } else if (scen === "restore-parent" && open.length) {
      // an entry holding a note whose other record is in the tracker: restore it while that record is moved
      const cands = open.flatMap((e) => Object.values(e.notes).flatMap((n) => [["deal", n.doc.dealId], ["banker", n.doc.bankerId]].filter(([k, id]) => typeof id === "string" && s.live[TABLE[k]][id]).map(([k, id]) => [e, k, id])));
      const [e, kind, id] = cands.length ? R.pick(cands) : [R.pick(open), ...(x || ["deal", "d1"])];
      a = G.restore(R, s, { sel: "open", entry: e, who: R.weighted(CORP) });
      b = R.weighted([[() => move(kind, id), 70], [() => G.delRecord(R, s, { table: TABLE[kind], id, who: "service" }), 12], [() => G.editRecord(R, s, { table: TABLE[kind], id, ver: "current", who: R.weighted(CORP) }), 18]])();
    } else if (scen === "two-restores" && open.length) {
      const e1 = R.pick(open);
      const related = open.filter((o) => o !== e1 && [...Object.values(e1.notes).map((n) => [n, o]), ...Object.values(o.notes).map((n) => [n, e1])].some(([n, to]) => n.doc[key(to.kind)] === to.record_id));
      const e2 = R.chance(0.25) || open.length === 1 ? e1 : related.length && R.chance(0.7) ? R.pick(related) : R.pick(open.filter((o) => o !== e1));
      a = G.restore(R, s, { sel: "open", entry: e1, who: "corpdev" }); b = G.restore(R, s, { sel: "open", entry: e2, who: "corpdev2" });
    } else if (scen === "two-archives" && x) {
      const [kind, id] = x, other = kind === "deal" ? "banker" : "deal";
      const sharing = [...new Set(notesOn(kind, id).map((n) => s.live.notes[n].doc[key(other)]).filter((y) => typeof y === "string" && s.live[TABLE[other]][y]))];
      const y = R.chance(0.3) ? [kind, id] : sharing.length && R.chance(0.6) ? [other, R.pick(sharing)] : anyLive();
      a = move(kind, id); b = move(y[0], y[1]);
    } else if (scen === "restore-write" && open.length) {
      const e = R.pick(open), table = TABLE[e.kind], inside = Object.keys(e.notes);
      a = G.restore(R, s, { sel: "open", entry: e, who: R.weighted(CORP) });
      b = R.weighted([
        [() => G.putNote(R, s, { id: someId(R, s, "notes", { free: 9, live: 1 }), [key(e.kind)]: e.record_id, shape: e.kind, who: R.weighted(CORP), kind: "Update" }), 30],
        [() => ({ t: "put", table, id: e.record_id, doc: e.kind === "deal" ? dealDoc(R, e.record_id) : bankerDoc(R, e.record_id), mode: R.pick(["insert", "upsert"]), who: R.weighted(CORP) }), 15],
        [() => G.putNote(R, s, { id: R.pick(inside), who: R.weighted(CORP) }), inside.length ? 10 : 0],
        [() => G.ask(R, s, e.record_id), e.kind === "deal" ? 10 : 0],
        [() => G.editRecord(R, s, { table: "deals", ver: "current", who: R.weighted(CORP) }), 10],
        [() => G.restore(R, s, { sel: "open", entry: e, who: R.weighted(CORP) }), 15],
        [() => G.archive(R, s, { who: R.weighted(CORP), ver: "current" }), 10],
      ])();
    } else if (scen === "edit-edit" && (x || Object.keys(s.live.notes).length)) {
      if (x && R.chance(0.6)) { const table = TABLE[x[0]]; a = G.editRecord(R, s, { table, id: x[1], ver: "current", who: "corpdev" }); b = G.editRecord(R, s, { table, id: x[1], ver: R.pick(["current", "current", "none"]), who: "corpdev2" }); }
      else { const id = someId(R, s, "notes", { live: 1 }); a = G.editNote(R, s, { id, ver: "current", who: "corpdev" }); b = G.editNote(R, s, { id, ver: R.pick(["current", "none"]), who: "corpdev2" }); }
    } else { a = simple(); b = simple(); }
    a.who = notOwner(a.who); b.who = notOwner(b.who);
    const out = { t: "pair", a, b, first: R.pick(["a", "b"]), rollbackFirst: R.chance(0.1), commit: R.pick(["first", "second"]) };
    if (R.chance(0.2)) { out.third = simple(); out.third.who = notOwner(out.third.who); }   // and now and then a third request before the first ends
    return out;
  },
};

/** The next operation of a sequence. The first few build a world to act on. */
function nextOp(R, s, i, warm) {
  const open = s.entries.filter((e) => e.restored_at === null).length;
  if (i < warm) {
    return R.weighted([
      [() => G.putRecord(R, s, { free: 1 }, R.weighted(CORP)), 5.5],
      [() => G.putNote(R, s, { id: someId(R, s, "notes", { free: 1 }), parents: { live: 1 }, who: R.weighted(CORP) }), 5],
      [() => G.ask(R, s, someId(R, s, "deals", { live: 1 })), 1],
    ])();
  }
  return R.weighted([
    [() => G.putRecord(R, s), 7], [() => G.putNote(R, s), 12], [() => G.ask(R, s), 4], [() => G.editRecord(R, s), 9], [() => G.editNote(R, s), 8], [() => G.delNote(R, s), 4],
    [() => G.archive(R, s), 11], [() => G.archiveOther(R, s), open ? 3 : 0], [() => G.delRecord(R, s), 5], [() => G.restore(R, s), open ? 13 : 3], [() => G.idChange(R, s), 2], [() => G.probe(R, s), 7],
    [() => G.pair(R, s), 14], [() => G.plant(R, s), open ? 1.5 : 0], [() => G.delAll(R), 0.6], [() => G.roundtrip(R), 0.7], [() => G.imported(R, s), 3],
  ])();
}

// ---------- attempts on the trash's own tables and inner functions (nothing may change, whoever asks) ----------
const E = (code) => ({ error: code }), N = (n) => ({ n });
const LOGINS4 = ["corpdev", "corpdev2", "ceo", "noprofile", "anon"], ARCHIVED = ["archived_deals", "archived_bankers", "archived_notes", "archived_history"];
const anyEntry = (s) => (s.entries.find((e) => e.restored_at === null) || s.entries[0] || { id: NOSUCH }).id;
const heldBy = (s, table) => s.entries.filter((e) => e.restored_at === null).reduce((n, e) => n + (table === "archived_notes" ? Object.keys(e.notes).length : table === "archived_history" ? e.history.length : e.kind + "s" === table.slice(9) ? 1 : 0), 0);
const WRITE = { insert: (t) => `insert into public.${t} select * from public.${t} limit 0`, update: (t) => `update public.${t} set id = id`, delete: (t) => `delete from public.${t}`, truncate: (t) => `truncate public.${t}` };
const PROBES = {
  // who reads the entries: Corp Dev (and the service key); the CEO and a login with no profile see none; anon has no grant
  readEntries: { who: [...LOGINS4, "service", "owner"], sql: () => `select count(*)::int as n from public.archives`, expect: (op, s) => (op.who === "anon" ? E("42501") : isCorp(op.who) || op.who === "service" || op.who === "owner" ? N(s.entries.length) : N(0)) },
  // the archived rows themselves: no login at all; the service key (the backup) reads them. 0018: Corp Dev reads the
  // trashed deals (Year in review); the CEO and a login with no profile read none of them; anon has no grant.
  readArchived: { who: [...LOGINS4, "service"], tables: ARCHIVED, sql: (op) => `select count(*)::int as n from public.${op.table}`,
    expect: (op, s) => (op.who === "service" || (HAS_0018 && op.table === "archived_deals" && isCorp(op.who)) ? N(heldBy(s, op.table)) : HAS_0018 && op.table === "archived_deals" && op.who !== "anon" ? N(0) : E("42501")) },
  // no login writes any trash table, or empties one
  writeTrash: { who: LOGINS4, tables: ["archives", ...ARCHIVED], verbs: ["insert", "update", "delete", "truncate"], sql: (op) => WRITE[op.verb](op.table), expect: () => E("42501") },
  // the service key doesn't write the trash's history directly
  serviceHistory: { who: ["service"], verbs: ["insert", "update", "delete", "truncate"], sql: (op) => WRITE[op.verb]("archived_history"), expect: () => E("42501") },
  // the inner functions and the restore's mark: nobody but the owner
  innerArchive: { who: [...LOGINS4, "service"], sql: (op) => `select public.trash_archive(${lit(op.kind)}, ${lit(op.id)}, null, null, 'delete')`, expect: () => E("42501") },
  innerRestore: { who: [...LOGINS4, "service"], sql: (op, ctx) => `select public.trash_restore(${lit(ctx.entryId)}, null)`, expect: () => E("42501") },
  mark: { who: [...LOGINS4, "service"], sql: (op, ctx) => `insert into deal_desk_private.trash_restoring (txid, archive_id) values (txid_current(), ${lit(ctx.entryId)})`, expect: () => E("42501") },
  // the tracker's own tables can't be emptied by a login, and the history can't be written by one
  truncateTracker: { who: LOGINS4, tables: ["deals", "bankers", "notes", "history"], sql: (op) => `truncate public.${op.table}`, expect: () => E("42501") },
  writeHistory: { who: LOGINS4, verbs: ["insert", "update", "delete"], sql: (op) => (op.verb === "insert" ? `with t as (insert into public.history (tbl, record_id, op, changes) values ('deals', ${lit(op.id)}, 'update', '{}') returning 1) select count(*)::int as n from t`
    : `with t as (${op.verb === "update" ? "update public.history set changes = '{}'" : "delete from public.history"} returning 1) select count(*)::int as n from t`), expect: (op) => (op.who === "anon" || op.verb === "insert" ? E("42501") : N(0)) },
  // what a login with no profile, and an anonymous caller, read of the tracker: nothing
  readTracker: { who: ["noprofile", "anon"], tables: ["deals", "bankers", "notes", "history"], sql: (op) => `select count(*)::int as n from public.${op.table}`, expect: (op) => (op.who === "anon" ? E("42501") : N(0)) },
};
const predict = (s, op, ctx) => (op.t === "probe" ? [{ state: s, answer: PROBES[op.p].expect(op, s) }] : applyOp(s, op, ctx));

// ---------- known defects: what the default run does not race (each has its own suite; 0017 fixes them, and with 0017 these are raced) ----------
/** x: a request held open; y: one sent while it is open; s: the tracker before either. The defect's name, or null. */
function raceOf(x, y, s) {
  const moving = (o) => (o.t === "archive" && isCorp(o.who) && s.live[TABLE[o.kind]][o.id] ? [o.kind, o.id] : o.t === "del" && !o.all && isCorp(o.who) && o.table !== "notes" && s.live[o.table][o.id] ? [KIND[o.table], o.id] : null);
  const restoring = (o) => (o.t === "restore" && isCorp(o.who) && o.sel === "open" ? openEntry(s, o.kind, o.id) : null);
  const handsTo = (from, to) => Object.values(from.notes).some((n) => (to.kind === "deal" && n.doc.dealId === to.record_id) || (to.kind === "banker" && n.doc.bankerId === to.record_id));
  const ex = restoring(x), ey = restoring(y);
  if (ex && ey && ex.id !== ey.id) {
    // trash_restore_race: the second restore hands a note to the entry the first is restoring (the note is lost), or
    // both hand notes to one third entry (its counts end one short)
    if (handsTo(ey, ex)) return "trash_restore_race";
    const others = s.entries.filter((o) => o.restored_at === null && o.id !== ex.id && o.id !== ey.id);
    if (others.some((o) => handsTo(ex, o) && handsTo(ey, o))) return "trash_restore_race";
  }
  // trash_recreate_race: a record (or one of its notes) written again while its move to the trash is open (by anyone
  // whose write could go through: Corp Dev, the service key, or the CEO's question under a moved note's id)
  const mx = moving(x), couldWrite = isCorp(y.who) || y.who === "service" || (y.who === "ceo" && y.table === "notes");
  if (mx && y.t === "put" && couldWrite && ((y.table === TABLE[mx[0]] && y.id === mx[1]) || (y.table === "notes" && goesWith(s, mx[0], mx[1]).includes(y.id)))) return "trash_recreate_race";
  // trash_reply_race: a note leaves a deal (moved to another, deleted, or taken to the trash by its banker or by the
  // deal of the note it replies to) while the deal itself is moved. The move decides what replies to take from the
  // notes as they were when it began, so a reply that hangs on the deal only through that note goes to the trash
  // anyway: one that is not on the deal itself, or a note that "replies" to itself (shapes the page never writes).
  // Steered round whenever the deal has such a reply and the first request changes or takes any note on the deal.
  const my = moving(y);
  if (my && my[0] === "deal") {
    const on = (id) => !!s.live.notes[id] && s.live.notes[id].doc.dealId === my[1];
    const hangs = Object.entries(s.live.notes).some(([id, n]) => typeof n.doc.replyTo === "string" && on(n.doc.replyTo) && (n.doc.dealId !== my[1] || n.doc.replyTo === id));
    const touches = mx ? goesWith(s, mx[0], mx[1]).some(on) : x.table === "notes" && (isCorp(x.who) || x.who === "service") && ["edit", "put", "del"].includes(x.t) && (x.all || on(x.id));
    if (hangs && touches) return "trash_reply_race";
  }
  return null;
}
/** The same for a whole step: x held open, y sent meanwhile, and perhaps z sent after y has committed. */
function knownDefect(x, y, p, s, z = null) {
  if (p.rollbackFirst) return null;
  const first = raceOf(x, y, s);
  if (first || !z) return first;
  const afterY = predict(s, y, resolve(y, s))[0].state;      // what z meets: y has committed, x is still open
  const second = raceOf(x, z, afterY);
  if (second) return second;
  // trash_phantom_parent: a note written for (or restored onto) a deal or banker that doesn't exist, while that
  // record is created and moved to the trash before the note's own request ends
  if (y.t === "put" && y.table !== "notes" && (isCorp(y.who) || y.who === "service") && !s.live[y.table][y.id] && !inTrash(s, y.table, y.id)) {
    const gone = (z.t === "del" && !z.all && isCorp(z.who) && z.table === y.table && z.id === y.id) || (z.t === "archive" && isCorp(z.who) && TABLE[z.kind] === y.table && z.id === y.id);
    const points = (doc) => !!doc && doc[y.table === "deals" ? "dealId" : "bankerId"] === y.id;
    const ex = x.t === "restore" && isCorp(x.who) && x.sel === "open" ? openEntry(s, x.kind, x.id) : null;
    if (gone && ((x.t === "put" && x.table === "notes" && points(x.doc)) || (x.t === "edit" && x.table === "notes" && points(x.patch)) || (ex && Object.values(ex.notes).some((n) => points(n.doc))))) return "trash_phantom_parent";
  }
  return null;
}

// ---------- the database ----------
class Failure extends Error { constructor(check, message, detail) { super(message); this.check = check; this.detail = detail; } }
const fail = (check, message, detail) => { throw new Failure(check, message, detail); };
const db = startDb();
let obs, S1, S2, OWN;                            // the observer (superuser), two API connections, the owner's
async function open() {
  obs = await connect(db);
  S1 = session(await connect(db, "authenticator")); S2 = session(await connect(db, "authenticator")); OWN = session(await connect(db, "postgres"));
}
const admin = async (sql) => { const r = await obs.query(sql); if (r.error) throw new Error(`the suite's own statement failed: ${r.error.code} ${r.error.message}\n${sql}`); return r; };
const READ = `select json_build_object(${["deals", "bankers", "notes"].map((t) => `'${t}', (select coalesce(json_object_agg(id, json_build_array(doc, created_at, updated_at, updated_by)), '{}'::json) from public.${t})`).join(", ")},
  'history', (select coalesce(json_object_agg(id::text, json_build_array(tbl, record_id, op, changes, changed_at, changed_by, restored_from, restored_source, restored_id)), '{}'::json) from public.history),
  'archives', (select coalesce(json_object_agg(id, json_build_array(kind, record_id, name, subtitle, archived_at, archived_by, via, counts, links, restored_at, restored_by, restore_note)), '{}'::json) from public.archives),
  ${["deals", "bankers", "notes"].map((t) => `'archived_${t}', (select coalesce(json_object_agg(id, json_build_array(doc, created_at, updated_at, updated_by, archive_id)), '{}'::json) from public.archived_${t})`).join(", ")},
  'archived_history', (select coalesce(json_object_agg(id::text, json_build_array(tbl, record_id, op, changes, changed_at, changed_by, archive_id, restored_from, restored_source, restored_id)), '{}'::json) from public.archived_history),
  'marks', (select count(*) from deal_desk_private.trash_restoring) + (select count(*) from deal_desk_private.restoring))::text as j`;
const readDb = async () => JSON.parse((await admin(READ)).results[0].rows[0][0]);
const CEO_READ = `select json_build_object(${["deals", "bankers", "notes"].map((t) => `'${t}', (select coalesce(json_object_agg(id, doc), '{}'::json) from public.${t})`).join(", ")},
  'history', (select coalesce(json_object_agg(id::text, json_build_array(tbl, record_id, op, changes)), '{}'::json) from public.history), 'entries', (select count(*) from public.archives))::text as j`;
/** Every table as the database holds it, and, in the same round trip, everything the CEO's login can read (the same
 *  role and claims a request from the CEO runs with). */
const CEO_CLAIMS = lit(JSON.stringify(claimsFor("ceo").claims));
async function readAll() {
  const r = await obs.query(`${READ}; begin; set local role authenticated; set local "request.jwt.claims" to ${CEO_CLAIMS}; ${CEO_READ}; commit;`);
  if (r.status !== "I") await obs.query("rollback");
  if (r.error && r.results.length < 1) throw new Error(`the suite's own read failed: ${r.error.code} ${r.error.message}`);
  return { raw: JSON.parse(r.results[0].rows[0][0]), ceo: r.error ? { error: r.error } : { text: r.results[4].rows[0][0] } };
}

// ---------- sending one request ----------
const J = (o) => `${lit(JSON.stringify(o))}::jsonb`;
const counted = (sql) => `with t as (${sql} returning 1) select count(*)::int as n from t`;
const clock = (doc) => Object.fromEntries(Object.entries(doc).map(([k, v]) => [k, v === "$now" ? Date.now() : v]));
/** What the request names, read from the model as the person sending it would have it: the version, the trash entry. */
function resolve(op, s) {
  const ctx = { T: null, V: null, entryId: null, doc: null };
  if (op.t === "put") ctx.doc = clock(op.doc);
  if (op.t === "edit" || op.t === "archive") {
    const table = op.t === "archive" ? TABLE[op.kind] : op.table, row = rowOf(s, table, op.id), past = s.past[table][op.id];
    ctx.V = op.ver === "current" ? (row ? row.updated_at : OLD) : op.ver === "stale" ? (past && (!row || past !== row.updated_at) ? past : OLD) : null;
  }
  if (op.t === "restore" || op.t === "plant") {
    const e = op.sel === "nosuch" ? null : op.sel === "closed" ? lastClosed(s, op.kind, op.id) || openEntry(s, op.kind, op.id) : openEntry(s, op.kind, op.id) || lastClosed(s, op.kind, op.id);
    ctx.entryId = e ? e.id : NOSUCH;
  }
  if (op.t === "probe") ctx.entryId = anyEntry(s);
  return ctx;
}
function sqlOf(op, ctx) {
  switch (op.t) {
    case "put": return counted(`insert into public.${op.table} (id, doc) values (${lit(op.id)}, ${J(ctx.doc)})${op.mode === "upsert" ? " on conflict (id) do update set id = excluded.id, doc = excluded.doc" : ""}`);
    case "edit": return counted(`update public.${op.table} set doc = (doc - ${lit(`{${(op.drop || []).join(",")}}`)}::text[]) || ${J(op.patch || {})} where id = ${lit(op.id)}${op.ver === "none" ? "" : ` and updated_at = ${lit(ctx.V)}`}`);
    case "del": return counted(`delete from public.${op.table}${op.all ? "" : ` where id = ${lit(op.id)}`}`);
    case "archive": return `select public.archive_${op.kind}(${lit(op.id)}, ${ctx.V === null ? "null" : lit(ctx.V)}) as r`;
    case "restore": return `select public.restore_archive(${lit(ctx.entryId)}) as r`;
    case "idchange": return counted(`update public.${op.table} set id = ${lit(op.to)} where id = ${lit(op.from)}`);
    case "imported": return `select public.restore_history(${lit(RUN)}, ${lit(op.source)}, ${J([{ tbl: op.table, record_id: op.id, op: op.op, changes: op.changes, changed_at: op.at, changed_by: op.by, source_id: op.n }])}) as n`;
    case "probe": return PROBES[op.p].sql(op, ctx);
    default: throw new Error("no SQL for " + op.t);
  }
}
const show = (op) => {
  if (op.t === "pair") return `AT THE SAME MOMENT (${op.first} first${op.rollbackFirst ? ", then rolled back" : op.commit === "second" || op.third ? ", the other commits first if it can" : ""}): a) ${show(op.a)}  b) ${show(op.b)}${op.third ? `  then, before the first ends) ${show(op.third)}` : ""}`;
  const { t, who, ...rest } = op;
  return `${who || "-"} ${t} ${JSON.stringify(rest)}`;
};

// ---------- checking ----------
let model, prev, ledger, stats;
const freshStats = () => ({ sequences: 0, requests: 0, steps: 0, pairs: 0, threes: 0, waited: 0, rolledBack: 0, steered: {}, out: {}, handed: 0, already: 0, viaDelete: 0, realDelete: 0, asked: 0, branches: 0, roundtrips: 0, secondOrder: 0, marked: 0 });
const bump = (o, k, n = 1) => { o[k] = (o[k] || 0) + n; };

/** pair: the informational parts are left out (see trash-model.mjs, entryRow). undone: the request was rolled back
 *  afterwards, so the entry it named was never kept: its id is left out too. */
function answerOk(want, got, { pair = false, undone = false } = {}) {
  if (want.refused) return !!got.error;
  if (want.error) {
    if (!got.error || ![].concat(want.error).includes(got.error.code)) return false;
    if (want.detail) { try { return stable(JSON.parse(got.error.detail)) === stable(want.detail); } catch { return false; } }
    return true;
  }
  if (got.error) return false;
  if ("n" in want) return Number(got.rows[0]?.n) === want.n;
  if (!got.rows[0] || got.rows[0].r == null) return false;
  const r = JSON.parse(got.rows[0].r), cut = (x) => { const m = pair ? maskAnswer(x) : { ...x }; if (undone && "archived_at" in m) m.archive_id = "*"; return m; };
  return loose(cut(r)) === loose(cut(want.r));
}
const brief = (got) => (got.error ? { error: got.error.code, message: got.error.message, detail: got.error.detail } : got.rows[0]?.r ? { r: JSON.parse(got.rows[0].r) } : { n: Number(got.rows[0]?.n) });

const countNotes = (docs) => ({
  notes: docs.filter((d) => !["Question", "Answer", "Alert"].includes(d.kind)).length, questions: docs.filter((d) => d.kind === "Question" && !("replyTo" in d)).length,
  qa: docs.filter((d) => d.kind === "Question" || d.kind === "Answer").length, alerts: docs.filter((d) => d.kind === "Alert").length, allNotes: docs.length });

/** What must hold whatever the model says, from the database's rows alone. */
function structure(raw) {
  const bad = [], A = raw.archives, held = {};
  for (const t of ["deals", "bankers", "notes"]) for (const id of Object.keys(raw[t])) if (id in raw["archived_" + t]) bad.push(`${t} ${id} is in the tracker and in the trash at once`);
  for (const t of ["deals", "bankers", "notes", "history"]) for (const [id, r] of Object.entries(raw["archived_" + t])) {
    const aid = t === "history" ? r[6] : r[4];
    if (!A[aid]) bad.push(`archived_${t} ${id} names a trash entry that doesn't exist`);
    else if (A[aid][9] !== null) bad.push(`archived_${t} ${id} is held by trash entry ${aid}, which was already restored: it is neither in the tracker nor in the trash`);
    (held[aid] = held[aid] || { deals: [], bankers: [], notes: [], history: [] })[t].push([id, r]);
  }
  const openOf = {};
  for (const [aid, a] of Object.entries(A)) {
    if (a[9] !== null) continue;
    const [kind, rid] = a, h = held[aid] || { deals: [], bankers: [], notes: [], history: [] }, what = `trash entry ${aid} (${kind} ${rid})`;
    if (openOf[kind + " " + rid]) bad.push(`${kind} ${rid} has two entries in the trash at once`); openOf[kind + " " + rid] = aid;
    if (h[kind + "s"].length !== 1 || h[kind + "s"][0][0] !== rid || h[kind === "deal" ? "bankers" : "deals"].length) bad.push(`${what} should hold that ${kind} and no other record; it holds deals [${h.deals.map((x) => x[0])}] bankers [${h.bankers.map((x) => x[0])}]`);
    for (const [id, r] of h.history) if (r[0] !== kind + "s" || r[1] !== rid) bad.push(`${what} holds history row ${id} of another record (${r[0]} ${r[1]})`);
    const want = { [kind + "s"]: 1, ...countNotes(h.notes.map((x) => x[1][0])), history: h.history.length - 1, linkedDeals: kind === "banker" ? (a[8].deals || []).length : 0 };
    if (stable(a[7]) !== stable(want)) bad.push(`${what}: its counts ${stable(a[7])} are not what it holds ${stable(want)}`);
    if (h.history.filter(([, r]) => r[2] === "archive" && r[4] === a[4] && r[5] === a[5]).length !== 1) bad.push(`${what} should hold exactly one "moved to the trash" line, by who moved it, when`);
  }
  for (const [id, r] of Object.entries(raw.notes)) {
    if (typeof r[0].dealId === "string" && r[0].dealId in raw.archived_deals) bad.push(`note ${id} is in the tracker and points at deal ${r[0].dealId}, which is in the trash`);
    if (typeof r[0].bankerId === "string" && r[0].bankerId in raw.archived_bankers) bad.push(`note ${id} is in the tracker and points at banker ${r[0].bankerId}, which is in the trash`);
  }
  for (const [id, r] of Object.entries(raw.history)) {
    if (id in raw.archived_history) bad.push(`history row ${id} is in the tracker and in the trash at once`);
    if ((r[0] === "deals" && r[1] in raw.archived_deals) || (r[0] === "bankers" && r[1] in raw.archived_bankers)) bad.push(`history row ${id} of ${r[0]} ${r[1]} is in the tracker while that record is in the trash`);
  }
  if (raw.marks) bad.push("a restore's mark was left behind after its request ended");
  return bad;
}

/** Nothing lost, nothing changed on the way through the trash. L: what earlier steps saw. mayGo: "table id" a request
 *  of this step was allowed to delete for good. alone: one request ran on its own (not a pair). */
function conservation(L, before, raw, { mayGo, alone }) {
  const bad = [], same = (a, b) => stable(a) === stable(b);
  for (const t of ["deals", "bankers", "notes"]) {
    const live = raw[t], gone = raw["archived_" + t], wasGone = before["archived_" + t];
    for (const id of [...L.rows[t]]) if (!(id in live) && !(id in gone)) { if (mayGo(t, id)) L.rows[t].delete(id); else bad.push(`${t} ${id} is gone: not in the tracker, not in the trash, and no request that may delete it ran`); }
    for (const id of [...Object.keys(live), ...Object.keys(gone)]) L.rows[t].add(id);
    for (const [id, r] of Object.entries(gone)) {
      if (wasGone[id]) { if (!same(wasGone[id].slice(0, 4), r.slice(0, 4))) bad.push(`${t} ${id} changed while it was in the trash`); }
      else if (alone && before[t][id] && !same(before[t][id], r.slice(0, 4))) bad.push(`${t} ${id} went into the trash different from how it was in the tracker`);
    }
    if (alone) for (const [id, r] of Object.entries(live)) if (wasGone[id] && !same(wasGone[id].slice(0, 4), r)) bad.push(`${t} ${id} came back from the trash different from how it went in (doc, created_at, updated_at, updated_by)`);
  }
  const all = {};
  for (const [id, r] of Object.entries(raw.archived_history)) all[id] = stable(histContent(r, true));
  for (const [id, r] of Object.entries(raw.history)) all[id] = stable(histContent(r, false));
  for (const [id, text] of L.hist) { if (!all[id]) bad.push(`history row ${id} is gone`); else if (all[id] !== text) bad.push(`history row ${id} changed (what, when, by whom or its restore marks): was ${text}, is ${all[id]}`); }
  for (const [id, text] of Object.entries(all)) L.hist.set(id, text);
  for (const [aid, a] of Object.entries(raw.archives)) {
    const p = before.archives[aid], tbl = a[0] + "s", what = `${a[0]} ${a[1]}`;
    if (p && p[9] === null && a[9] !== null) {          // restored by this step: its history is back, ids and all, plus one line
      // (in a step of several requests the record may have been moved again since: the rows are then in the trash
      // again, and "no history row ever changes or disappears" above is the check)
      const went = Object.entries(before.archived_history).filter(([, r]) => r[6] === aid), now = Object.entries(raw.history).filter(([, r]) => r[0] === tbl && r[1] === a[1]);
      stats.marked += went.filter(([, r]) => r[7] !== null).length;      // rows with 0010's restore marks that went through the trash
      if (alone && went.some(([id, r]) => !raw.history[id] || !same(histContent(raw.history[id], false), histContent(r, true)))) bad.push(`restored ${what}: a history row didn't come back as it went (id, time, author, restore marks)`);
      const added = now.filter(([id]) => !went.some(([i]) => i === id));
      if (alone && !(added.length === 1 && added[0][1][2] === "restore" && added[0][1][4] === a[9] && added[0][1][5] === a[10])) bad.push(`restored ${what}: expected one new history line ("restored", by who restored it, when), got ${stable(added)}`);
    }
    if (!p && a[9] === null && alone) {                 // moved by this step: its history went with it, plus one line
      const had = Object.entries(before.history).filter(([, r]) => r[0] === tbl && r[1] === a[1]), holds = Object.entries(raw.archived_history).filter(([, r]) => r[6] === aid);
      if (had.some(([id, r]) => !raw.archived_history[id] || !same(histContent(raw.archived_history[id], true), histContent(r, false))) || holds.length !== had.length + 1) bad.push(`moved ${what}: its history rows should have gone with it unchanged, plus one line`);
    }
  }
  return bad;
}

/** Nothing the CEO can read holds anything of a record in the trash, and the CEO reads exactly the tracker (Alert notes apart). */
function ceoView(raw, ceo) {
  if (ceo.error) return [`the CEO's read failed: ${ceo.error.code} ${ceo.error.message}`];
  const text = ceo.text, v = JSON.parse(text), bad = [];
  for (const t of ["deals", "bankers", "notes"]) {
    for (const id of Object.keys(raw["archived_" + t])) if (text.includes(mark(t, id))) bad.push(`the CEO can read something that holds ${t} ${id}'s mark, and it is in the trash`);
    const want = Object.keys(raw[t]).filter((id) => t !== "notes" || raw[t][id][0].kind !== "Alert").sort(), got = Object.keys(v[t]).sort();
    if (stable(want) !== stable(got)) bad.push(`the CEO reads ${t} [${got}], the tracker holds [${want}]${t === "notes" ? " (Alert notes left out)" : ""}`);
  }
  if (stable(Object.keys(v.history).sort()) !== stable(Object.keys(raw.history).sort())) bad.push("the CEO doesn't read exactly the tracker's history");
  if (Number(v.entries) !== 0) bad.push(`the CEO reads ${v.entries} trash entries`);
  return bad;
}

/**
 * After a step: the database must be what the model says for one of the orders the step's requests could have run
 * in, and every invariant must hold. parts: [{op, ctx, got}]; orders: lists of indexes into parts.
 */
async function settle(parts, orders, { alone = true } = {}) {
  const { raw, ceo } = await readAll(), pre = model, before = new Map(pre.entries.map((e) => [e.id, e.restored_at]));
  let best = null, tried = 0;
  search: for (const order of orders) {
    let branches = [{ state: pre, answers: [] }];
    for (const i of order) branches = branches.flatMap((b) => predict(b.state, parts[i].op, parts[i].ctx).map((x) => ({ state: x.state, answers: [...b.answers, [i, x.answer]] })));
    for (const b of branches) {
      tried++;
      const ad = adopt(b.state, raw, b.answers);
      let mask = null;
      if (!alone) {
        mask = new Set(ad.state.entries.filter((e) => !before.has(e.id) || before.get(e.id) !== e.restored_at).map((e) => e.id));
        for (const [id, a] of Object.entries(raw.archives)) if (!before.has(id) || before.get(id) !== a[9]) mask.add(id);
      }
      const diffs = diffCanon(canon(ad.state, mask), dbCanon(raw, mask));
      const wrong = ad.answers.filter(([i, want]) => !answerOk(want, parts[i].got, { pair: !alone })).map(([i, want]) => ({ request: show(parts[i].op), expected: want, got: brief(parts[i].got) }));
      const score = diffs.length + wrong.length * 1000;
      if (!best || score < best.score) best = { score, state: ad.state, diffs, wrong, order, mask };
      if (!score) break search;
    }
  }
  if (tried > 1) stats.branches++;
  if (best.score) {
    const what = best.wrong.length ? "a request's answer is not what the rules say" : "the database is not what the rules say";
    fail(best.wrong.length ? "answer" : "state", `${what}${orders.length > 1 ? " for either order the two requests could have run in (closest shown)" : ""}`,
      { answers: best.wrong, rows: best.diffs.slice(0, 12), moreRows: Math.max(0, best.diffs.length - 12), order: best.order.map((i) => show(parts[i].op)) });
  }
  if (orders.length > 1 && best.order !== orders[0]) stats.secondOrder++;
  model = best.state;
  if (best.mask) for (const id of best.mask) {      // informational parts, as the database's requests saw them
    const e = model.entries.find((x) => x.id === id), a = raw.archives[id];
    if (e && a) { e.links = a[8]; e.counts = { ...e.counts, linkedDeals: a[7].linkedDeals }; if (a[11] !== null) e.restore_note = a[11]; }
  }
  const gone = parts.map((p) => p.op).filter((op) => op.t === "del" && (op.table === "notes" ? isCorp(op.who) || op.who === "service" || op.who === "owner" : op.who === "service" || op.who === "owner"));
  const mayGo = (t, id) => gone.some((op) => op.table === t && (op.all || op.id === id));
  const bad = [...structure(raw), ...conservation(ledger, prev, raw, { mayGo, alone }), ...ceoView(raw, ceo)];
  if (bad.length) fail("invariant", bad[0], { all: bad.slice(0, 10), after: parts.map((p) => show(p.op)) });
  prev = raw;
  return raw;
}

// ---------- running steps ----------
const tally = (op, got) => {
  stats.requests++;
  bump(stats.out, `${op.t}:${got.error ? got.error.code : "ok"}`);
  if (got.error) return;
  if (op.t === "restore") { const r = JSON.parse(got.rows[0].r); if (r.status === "already_restored") stats.already++; else if (r.flags.notesKeptInTrash.length) stats.handed++; }
  if (op.t === "del" && op.table !== "notes" && Number(got.rows[0].n) > 0) { if (isCorp(op.who)) stats.viaDelete++; else stats.realDelete++; }
  if (op.t === "put" && op.who === "ceo") stats.asked++;
};
async function single(op) {
  // trash_restore_history: a backup's history row for a record that is in the trash here, or a row whose first copy
  // is. The restore script never sends either (restore-lib.mjs plans round the trash); the database takes both.
  if (op.t === "imported" && op.who === "service" && !PLAN.faces("trash_restore_history")
    && (inTrash(model, op.table, op.id) || model.entries.some((e) => e.history.some((h) => h.marks && h.marks[1] === op.source && h.marks[2] === op.n)))) { bump(stats.steered, "trash_restore_history"); return null; }
  const ctx = resolve(op, model), got = await (op.who === "owner" ? OWN : S1).request(op.who, sqlOf(op, ctx));
  ctx.T = got.now; tally(op, got); stats.steps++;
  if (VERBOSE) console.log(`    ${show(op)}  ->  ${JSON.stringify(brief(got)).slice(0, 300)}`);
  return settle([{ op, ctx, got }], [[0]]);
}
const within = (promise, what, ms = 30_000) => { let timer; return Promise.race([promise, new Promise((_, rej) => { timer = setTimeout(() => rej(new Failure("hang", `${what} did not finish in ${ms / 1000} seconds`)), ms); })]).finally(() => clearTimeout(timer)); };
async function pair(p) {
  const [x, y] = p.first === "a" ? [p.a, p.b] : [p.b, p.a], z = p.third || null;
  const known = knownDefect(x, y, p, model, z);
  if (known && !PLAN.faces(known)) { bump(stats.steered, known); for (const op of [x, y, z]) if (op) await single(op); return; }   // one after the other instead
  const cx = resolve(x, model), cy = resolve(y, model), cz = z && resolve(z, model);
  const endFirst = () => S1.end(p.rollbackFirst ? "rollback" : "commit");
  /** Sends a request on the second connection while the first is open: it finishes, or waits for the first (which then ends). */
  let firstOpen = true, waited = false;
  const second = async (op, ctx, commitAfterFirst) => {
    ctx.T = await S2.begin(op.who);
    const pending = S2.run(sqlOf(op, ctx));
    const st = firstOpen ? await within(settledOrBlocked(pending, S2.conn.pid, obs), "a request sent while another was open (neither finished nor waiting)") : { done: true, value: await within(pending, "a request of a pair") };
    if (!st.done) waited = true;
    if (firstOpen && (!st.done || commitAfterFirst)) { await endFirst(); firstOpen = false; }
    const got = st.done ? st.value : await within(pending, "a request that waited, after the one it waited for ended");
    await S2.end("commit");
    return got;
  };
  cx.T = await S1.begin(x.who); const gx = await within(S1.run(sqlOf(x, cx)), "the first request of a pair");
  const gy = await second(y, cy, !z && p.commit === "first");
  const gz = z ? await second(z, cz, false) : null;       // a third request, after the second has committed
  if (firstOpen) await endFirst();
  const parts = [{ op: x, ctx: cx, got: gx }, { op: y, ctx: cy, got: gy }, ...(z ? [{ op: z, ctx: cz, got: gz }] : [])];
  for (const part of parts) tally(part.op, part.got);
  stats.steps++; stats.pairs++; if (waited) stats.waited++; if (p.rollbackFirst) stats.rolledBack++; if (z) stats.threes++;
  if (VERBOSE) console.log(`    AT ONCE${waited ? " (one waited)" : ""}: ${parts.map((q) => `${show(q.op)} -> ${JSON.stringify(brief(q.got)).slice(0, 200)}`).join("  ||  ")}`);
  if (p.rollbackFirst) {
    // the first never happened; its answer must still be what the rules say for the tracker it saw
    if (!predict(model, x, cx).some((b) => answerOk(b.answer, gx, { pair: true, undone: true }))) fail("answer", "a request's answer is not what the rules say (it was rolled back afterwards)", { request: show(x), got: brief(gx), expected: predict(model, x, cx).map((b) => b.answer) });
    await settle(parts, [z ? [1, 2] : [1]], { alone: false });
  } else await settle(parts, z ? [[0, 1, 2], [1, 0, 2], [1, 2, 0]] : [[0, 1], [1, 0]], { alone: false });
}
/** A restore that meets a record (or a history row) already in the tracker under an id it would bring back: DD004, nothing changed. */
async function plant(op) {
  const ctx = resolve(op, model), e = model.entries.find((x) => x.id === ctx.entryId && x.restored_at === null);
  if (!e) return;
  const table = TABLE[e.kind], hid = e.history[0].id, before = stable(prev);
  const put = op.what === "history" ? `insert into public.history (id, tbl, record_id, op, changes) overriding system value values (${hid}, 'deals', 'planted', 'update', '{}')` : `insert into public.${table} (id, doc) values (${lit(e.record_id)}, '{"planted":true}')`;
  const take = op.what === "history" ? `delete from public.history where id = ${hid} and record_id = 'planted'` : `delete from public.${table} where id = ${lit(e.record_id)}`;
  await admin(`begin; set local session_replication_role = replica; ${put}; commit;`);
  const afterPlant = stable(await readDb());
  const got = await S1.request(op.who, `select public.restore_archive(${lit(e.id)}) as r`);
  stats.requests++; stats.steps++; bump(stats.out, `plant:${got.error ? got.error.code : "ok"}`);
  const unchanged = stable(await readDb()) === afterPlant;
  await admin(`begin; set local session_replication_role = replica; ${take}; commit;`);
  if (got.error?.code !== "DD004" || !unchanged) fail("clash", `a restore that would bring back an id already in the tracker (${op.what}) should be refused with DD004 and change nothing`, { got: brief(got), unchanged });
  if (stable(await readDb()) !== before) fail("clash", "the suite could not put the tracker back after planting a clash", {});
}
/** Everything to the trash, then back in a random order: every table exactly as it was, the trash's two history lines apart. */
async function roundtrip(op) {
  const R = rng(op.seed), start = prev, moved = [];
  const all = R.shuffle([...Object.keys(model.live.deals).sort().map((id) => ["deal", id]), ...Object.keys(model.live.bankers).sort().map((id) => ["banker", id])]);
  for (const [kind, id] of all) { const who = R.weighted(CORP); await single(R.chance(0.2) ? { t: "del", table: TABLE[kind], id, who } : { t: "archive", kind, id, ver: "current", who }); moved.push([kind, id]); }
  for (const [kind, id] of R.shuffle(moved)) await single({ t: "restore", sel: "open", kind, id, who: R.weighted(CORP) });
  const end = prev, bad = [];
  for (const t of ["deals", "bankers", "notes", "archived_deals", "archived_bankers", "archived_notes", "archived_history"]) if (stable(end[t]) !== stable(start[t])) bad.push(`${t} is not exactly as it was before everything was moved to the trash and restored`);
  for (const [id, r] of Object.entries(start.history)) if (stable(end.history[id]) !== stable(r)) bad.push(`history row ${id} is not as it was`);
  for (const [id, a] of Object.entries(start.archives)) if (stable(end.archives[id]) !== stable(a)) bad.push(`trash entry ${id}, which was not part of this, changed`);
  const added = Object.entries(end.history).filter(([id]) => !start.history[id]);
  for (const [kind, id] of moved) {
    const lines = added.filter(([, r]) => r[0] === kind + "s" && r[1] === id).sort((a, b) => a[0] - b[0]).map(([, r]) => r[2]);
    if (stable(lines) !== stable(["archive", "restore"])) bad.push(`${kind} ${id}: expected two new history lines (archive, restore), got [${lines}]`);
  }
  if (added.length !== 2 * moved.length) bad.push(`expected ${2 * moved.length} new history lines, got ${added.length}`);
  if (Object.keys(end.archives).length !== Object.keys(start.archives).length + moved.length) bad.push("expected one new (restored) trash entry per record moved");
  if (bad.length) fail("roundtrip", bad[0], { all: bad, moved, order: "see the sub-seed " + op.seed });
  stats.roundtrips++;
}
/** Restore whatever is in the trash, in a random order: the trash ends empty and nothing is left behind. */
async function drain(op) {
  const R = rng(op.seed);
  for (const e of R.shuffle(model.entries.filter((x) => x.restored_at === null).map((x) => [x.kind, x.record_id]))) await single({ t: "restore", sel: "open", kind: e[0], id: e[1], who: R.weighted(CORP) });
  const left = ["archived_deals", "archived_bankers", "archived_notes", "archived_history"].filter((t) => Object.keys(prev[t]).length);
  const stillOpen = Object.entries(prev.archives).filter(([, a]) => a[9] === null).map(([id]) => id);
  if (left.length || stillOpen.length) fail("drain", "after restoring everything in the trash, the trash should be empty", { tablesWithRows: left, entriesStillOpen: stillOpen });
}
const STEP = { pair, plant, roundtrip, drain };

async function reset() {
  if ([obs, S1.conn, S2.conn, OWN.conn].some((c) => c.closed || c.busy) || S1.held || S2.held) {   // a step was abandoned: start the connections again
    const o2 = await connect(db);
    await o2.query(`select pg_terminate_backend(pid) from pg_stat_activity where pid <> pg_backend_pid() and usename in ('authenticator', 'postgres', 'supabase_admin') and application_name = 'deal-desk-tests'`);
    await o2.close(); await new Promise((r) => setTimeout(r, 200));
    await open();
  }
  await admin(`truncate public.deals, public.bankers, public.notes, public.history, public.restore_runs, public.archives, public.archived_deals, public.archived_bankers, public.archived_notes, public.archived_history, deal_desk_private.trash_restoring, deal_desk_private.restoring restart identity cascade`);
  const began = await S1.request("service", `select public.restore_begin(${lit(RUN)}, ${lit(JSON.stringify({ mode: "replacement", from: SOURCE }))})`);   // 0010: the run "imported" history rows are marked with
  if (began.error) throw new Error(`restore_begin: ${began.error.code} ${began.error.message}`);
  model = emptyState(); prev = await readDb(); ledger = { rows: { deals: new Set(), bankers: new Set(), notes: new Set() }, hist: new Map() };
}

/** Runs one sequence from an empty tracker: a saved list of operations, or (seed) a new one made as it goes.
 *  Returns {ops: what ran, failure: null | {at, check, message, detail}}. */
async function runSequence({ ops = null, seed = null }) {
  await reset();
  const ran = [], R = seed === null ? null : rng(seed);
  const length = R ? (PLAN.minutes ? R.pick([20, 35, 35, 60, 110]) : 20 + R.int(16)) : ops.length, warm = R ? 7 + R.int(5) : 0;
  try {
    for (let i = 0; i < length + (R ? 2 : 0); i++) {
      const op = !R ? ops[i] : i === length ? G.roundtrip(R) : i === length + 1 ? G.drain(R) : nextOp(R, model, i, warm);
      ran.push(op);
      if (VERBOSE) console.log(`  ${i + 1}. ${show(op)}`);
      await (STEP[op.t] || single)(op);
    }
  } catch (e) {
    if (!(e instanceof Failure)) throw e;
    return { ops: ran, failure: { at: ran.length - 1, check: e.check, message: e.message, detail: e.detail } };
  }
  return { ops: ran, failure: null };
}

/** A failure: the seed, the shortest prefix that still fails, a shrunk list, and how to run it again. */
async function report(seed, index, ops, failure) {
  const prefix = ops.slice(0, failure.at + 1), again = await runSequence({ ops: prefix });
  const lines = [`seed ${seed}${index === null ? "" : ` (sequence ${index + 1})`}: ${failure.message}`, `  check: ${failure.check}; first failed at operation ${failure.at + 1} of ${ops.length}`];
  let small = prefix, f = failure;
  if (!again.failure) lines.push("  running that prefix again did NOT fail: this failure depends on something other than the sequence (say so when reporting it)");
  else {
    const res = await shrink(prefix, async (list) => { const r = await runSequence({ ops: list }); return r.failure && r.failure.check === failure.check ? r.failure : null; });
    small = res.list; f = (await runSequence({ ops: small })).failure || again.failure;
    lines.push(`  the shortest prefix of the sequence that still fails: its first ${prefix.length} operations; shrunk further (${res.tries} replays) to ${small.length}:`);
  }
  small.forEach((op, i) => lines.push(`    ${i + 1}. ${show(op)}`));
  lines.push(`  ${f.message}`, `  ${JSON.stringify(f.detail, null, 1).split("\n").join("\n  ").slice(0, 6000)}`);
  mkdirSync(join(ROOT, "tests", "out"), { recursive: true });
  const file = join(ROOT, "tests", "out", `trash_random-${seed}.json`);
  writeFileSync(file, JSON.stringify({ seed, check: failure.check, message: failure.message, ops: small }, null, 1));
  lines.push(`  again: TRASH_RANDOM_SEED=${seed} TRASH_RANDOM_RUNS=1 node tests/db/trash_random.test.mjs   (the whole sequence)`, `         TRASH_RANDOM_REPLAY=tests/out/trash_random-${seed}.json node tests/db/trash_random.test.mjs   (the shrunk one)`);
  // one line that survives tests/run.mjs, which shows only a failing suite's FAIL lines
  lines.push(`FAIL db/trash_random seed ${seed}: ${failure.message}; shrunk to ${small.length} operations in tests/out/trash_random-${seed}.json; run it alone to see them: TRASH_RANDOM_SEED=${seed} TRASH_RANDOM_RUNS=1 node tests/db/trash_random.test.mjs`);
  return lines.join("\n");
}

// ---------- the run ----------
const t0 = Date.now();
try {
  const applied = db.applyMigrations();
  ok("every migration applies", applied.every((r) => r.ok), applied.filter((r) => !r.ok));
  has0017 = applied.some((r) => /^0017_/.test(r.file));
  console.log(`db/trash_random: ${has0017 ? "with 0017: the defects it fixes are raced like anything else" : "without 0017: steering round the defects it fixes"}`);
  db.seedLogins();
  await open();
  stats = freshStats();
  if (PLAN.replay) {
    const saved = JSON.parse(readFileSync(PLAN.replay, "utf8"));
    const r = await runSequence({ ops: saved.ops });
    ok(`replay of ${PLAN.replay} (${saved.ops.length} operations)`, !r.failure, r.failure && { ...r.failure, operation: show(saved.ops[r.failure.at]) });
  } else {
    const until = PLAN.minutes ? t0 + PLAN.minutes * 60_000 : null;
    let i = 0, failed = 0, lastNote = Date.now();
    for (; until ? Date.now() < until : i < PLAN.runs; i++) {
      if (!until && Date.now() - t0 > BUDGET_MS) { console.log(`db/trash_random: stopped after ${i} of ${PLAN.runs} sequences to stay inside a minute`); break; }
      const seed = (PLAN.base + i) >>> 0;
      if (VERBOSE) console.log(`sequence ${i + 1}, seed ${seed}`);
      const r = await runSequence({ seed });
      stats.sequences++;
      if (r.failure) {
        failed++; ok(`sequence ${i + 1}, seed ${seed}`, false);
        const counted = structuredClone(stats);                 // the replays that shrink it are not part of the run's counts
        console.log(await report(seed, i, r.ops, r.failure));
        stats = counted;
        if (!until || failed >= 5) break;                       // long mode goes on to the next seed, up to five failures
        continue;
      }
      ok(`sequence ${i + 1}, seed ${seed}`, true);
      if (until && Date.now() - lastNote > 5 * 60_000) { lastNote = Date.now(); console.log(`db/trash_random: ${stats.sequences} sequences, ${stats.requests} requests so far (${Math.round((Date.now() - t0) / 60_000)} min)`); }
    }
    const o = stats.out, n = (k) => o[k] || 0;
    if (!failed && !PLAN.known && stats.sequences >= 100) {
      const thin = Object.entries({
        "moves to the trash": n("archive:ok"), "stale moves (DD001)": n("archive:DD001"), "already in the trash (DD002)": n("archive:DD002"), "no such record (DD003)": n("archive:DD003") + n("restore:DD003"),
        "planted clashes (DD004)": n("plant:DD004"), "notes onto the trash (DD005)": n("put:DD005") + n("edit:DD005"), "trashed ids written again (DD006)": n("put:DD006"), "id changes (DD007)": n("idchange:DD007"),
        "refused callers (42501)": n("archive:42501") + n("restore:42501"), restores: n("restore:ok"), "restores that left a note in the trash": stats.handed, "second restores": stats.already,
        "an old page's deletes": stats.viaDelete, "the service key's deletes": stats.realDelete, "CEO questions": stats.asked, "pairs where one waited": stats.waited, "pairs where neither waited": stats.pairs - stats.waited,
        "pairs that only match the second order": stats.secondOrder, "pairs with the first rolled back": stats.rolledBack, "steps with more than one allowed outcome": stats.branches,
        "restore-marked history rows (0010) through the trash and back": stats.marked,
      }).filter(([, v]) => v < 3).map(([k, v]) => `${k}: ${v}`);
      ok("the sequences reached every kind of outcome at least three times", thin.length === 0, thin);
    }
    console.log(`db/trash_random: seeds ${PLAN.base} to ${(PLAN.base + Math.max(0, stats.sequences - 1)) >>> 0}, ${stats.sequences} sequences, ${stats.requests} requests in ${stats.steps} steps (${stats.pairs} sets of requests at the same moment: ${stats.waited} where one waited for another, ${stats.rolledBack} with the first rolled back, ${stats.threes} of three), `
      + `${n("archive:ok") + stats.viaDelete} moves to the trash, ${n("restore:ok") - stats.already} restores (${stats.handed} left notes in the trash), ${stats.marked} restore-marked history rows through the trash, ${stats.roundtrips} whole-tracker round trips, ${((Date.now() - t0) / 1000).toFixed(1)} s`
      + (Object.keys(stats.steered).length ? `; not raced (known defects, 0017 not run; see each defect's suite): ${Object.entries(stats.steered).map(([k, v]) => `${k} ${v}`).join(", ")}` : ""));
    if (PLAN.minutes || VERBOSE || process.env.TRASH_RANDOM_STATS === "1") console.log("outcomes: " + JSON.stringify(Object.fromEntries(Object.entries(o).sort())));
  }
} finally {
  try { for (const c of [obs, S1?.conn, S2?.conn, OWN?.conn]) if (c && !c.closed && !c.busy) await c.close(); } catch { /* the cluster is stopped next */ }
  db.close();
}
done();
