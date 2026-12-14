// A plain model of the tracker and the trash, for tests/db/trash_random.test.mjs: what deals, bankers, notes, change
// history and the trash should hold after each operation, kept in memory as ordinary objects. It is written from the
// rules the migrations document (0012's header: what a move takes, what a restore puts back, who may do what, the
// refusal codes DD001 to DD007; 0001, 0003, 0005, 0009 and 0011 for who may write what and how a change is logged),
// not from 0012's SQL: no locks, no triggers, no queries, only "this record and these notes are now in that entry".
// Where the header is silent the model takes the rule from the words the migration itself uses elsewhere, and says so
// at that line: a reply goes with the deal of the note it answers ("every note on the deal, and any reply to one of
// them"), what an entry's counts count, the names given to a record with none, and what a restore's answer lists
// (bankers and deals still in the trash, deals that no longer link).
//
// The database decides three things the rules leave open, and the model takes them from it: each request's time
// (now() in its transaction, which every stamp of that request carries), the ids of new history rows and of new trash
// entries (placeholders here until the comparison fills them in), and, when a note's deal and banker are both in the
// trash, which of the two entries receives it (either is right: one branch per choice).
//
//   const s = emptyState();
//   const branches = applyOp(s, op, { T, V, entryId, doc });   // never changes s; usually one branch
//   branches[i].state, branches[i].answer                      // what the tables should hold, what the request should answer
//   canon(state)                                               // the tables as {table: {id: text}} to compare with the database
import { LOGINS } from "./harness.mjs";

export const UID = { corpdev: LOGINS.corpdev.id, corpdev2: LOGINS.corpdev2.id, ceo: LOGINS.ceo.id, noprofile: LOGINS.noprofile.id, anon: null, service: null, owner: null };
export const isCorp = (who) => who === "corpdev" || who === "corpdev2";
/** Writers row-level security does not bind: the service key, and the owner (the SQL editor). */
const unbound = (who) => who === "service" || who === "owner";
export const TABLE = { deal: "deals", banker: "bankers" };
export const KIND = { deals: "deal", bankers: "banker" };
export const OLD = "2000-01-01T00:00:00+00:00";      // a version no record ever had
export const NOSUCH = "a" + "0".repeat(32);          // a trash entry id that never exists
export const RUN = "00000000-0000-4000-8000-0000000000b7";   // the restore (0010) that brought back the marked history rows
const NO_MARKS = [null, null, null];                 // a row the database's own trigger wrote: no restore marks
const BOOKKEEPING = new Set(["updatedAt", "updatedBy", "updatedByName", "stageSince"]);   // 0003: not edits

export const emptyState = () => ({ live: { deals: {}, bankers: {}, notes: {} }, history: [], entries: [], past: { deals: {}, bankers: {}, notes: {} }, n: 0 });
export const clone = (s) => structuredClone(s);

/** JSON with object keys in order (arrays as they are): two documents are the same when this text is. */
export const stable = (x) => JSON.stringify(x, (k, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((key) => [key, v[key]])) : v));
/** The same, with every array's elements in order too: for lists whose order the rules don't give (links, flags). */
export const loose = (x) => stable(sortArrays(x));
function sortArrays(x) {
  if (Array.isArray(x)) return x.map(sortArrays).sort((a, b) => (stable(a) < stable(b) ? -1 : stable(a) > stable(b) ? 1 : 0));
  if (x && typeof x === "object") return Object.fromEntries(Object.keys(x).map((k) => [k, sortArrays(x[k])]));
  return x;
}
const same = (a, b) => stable(a) === stable(b);
const str = (v) => (typeof v === "string" ? v : null);     // a pointer or kind as text; these suites write text or nothing
const cut = (s) => Array.from(s).slice(0, 200).join("");
const nameOr = (v, fallback) => (str(v) ?? "").replace(/^ +| +$/g, "") || fallback;

export const openEntry = (s, kind, id) => s.entries.find((e) => e.restored_at === null && e.kind === kind && e.record_id === id) || null;
export const lastClosed = (s, kind, id) => [...s.entries].reverse().find((e) => e.restored_at !== null && e.kind === kind && e.record_id === id) || null;
export const noteEntry = (s, id) => s.entries.find((e) => e.restored_at === null && id in e.notes) || null;
/** Is this id in the trash (in an entry not yet restored)? */
export const inTrash = (s, table, id) => (table === "notes" ? !!noteEntry(s, id) : !!openEntry(s, KIND[table], id));
/** The row as it is wherever it is (the tracker or the trash), or null. */
export const rowOf = (s, table, id) => s.live[table][id] || (table === "notes" ? noteEntry(s, id)?.notes[id] : openEntry(s, KIND[table], id)?.rec) || null;

/** What an entry's counts count (0012 writes them with each move): ordinary notes, questions that start a thread,
 *  questions and answers together, alert records, and all of them. */
const noteCounts = (docs) => ({
  notes: docs.filter((d) => !["Question", "Answer", "Alert"].includes(str(d.kind) ?? "")).length,
  questions: docs.filter((d) => d.kind === "Question" && !("replyTo" in d)).length,
  qa: docs.filter((d) => d.kind === "Question" || d.kind === "Answer").length,
  alerts: docs.filter((d) => d.kind === "Alert").length,
  allNotes: docs.length,
});

/** The notes that go with a deal (every note on it, and any reply to one of them) or with a banker (the banker's notes). */
export function goesWith(s, kind, id) {
  const all = Object.entries(s.live.notes);
  if (kind === "banker") return all.filter(([, n]) => str(n.doc.bankerId) === id).map(([nid]) => nid);
  const on = new Set(all.filter(([, n]) => str(n.doc.dealId) === id).map(([nid]) => nid));
  return all.filter(([nid, n]) => on.has(nid) || (str(n.doc.replyTo) !== null && on.has(n.doc.replyTo))).map(([nid]) => nid);
}

function logged(s, tbl, id, op, changes, T, actor) { s.history.push({ id: null, tbl, record_id: id, op, changes, changed_at: T, changed_by: actor }); }
function changesOf(a, b) {
  const d = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (BOOKKEEPING.has(k)) continue;
    if ((k in a) !== (k in b) || !same(a[k], b[k])) d[k] = { from: k in a ? a[k] : null, to: k in b ? b[k] : null };
  }
  return d;
}

/** Moves a deal or banker in the tracker to the trash: the record, the notes that go with it, its history, one entry. */
function moveToTrash(s, kind, id, actor, T, via) {
  const table = TABLE[kind], rec = s.live[table][id], doc = rec.doc, notes = {};
  const links = kind === "banker" ? { deals: Object.keys(s.live.deals).filter((d) => Array.isArray(s.live.deals[d].doc.bankerIds) && s.live.deals[d].doc.bankerIds.includes(id)).sort() } : {};
  for (const nid of goesWith(s, kind, id)) { notes[nid] = s.live.notes[nid]; delete s.live.notes[nid]; }
  const mine = s.history.filter((h) => h.tbl === table && h.record_id === id);
  s.history = s.history.filter((h) => !(h.tbl === table && h.record_id === id));
  const key = `§E${++s.n}§`;
  const e = {
    key, id: key, kind, record_id: id, archived_at: T, archived_by: actor, via, links,
    // the codename or name at the time, trimmed (0012's words for a record with none); the entry keeps 200 characters
    name: cut(kind === "deal" ? nameOr(doc.codename, "Untitled deal") : nameOr(doc.name, "Unnamed banker")),
    subtitle: cut(str(kind === "deal" ? doc.target : doc.firm) ?? ""),
    counts: { [kind + "s"]: 1, ...noteCounts(Object.values(notes).map((n) => n.doc)), history: mine.length, linkedDeals: kind === "banker" ? links.deals.length : 0 },
    restored_at: null, restored_by: null, restore_note: null, rec, notes,
    history: [...mine, { id: null, tbl: table, record_id: id, op: "archive", changes: { "In the trash": { from: "no", to: "yes" } }, changed_at: T, changed_by: actor }],
  };
  delete s.live[table][id];
  s.entries.push(e);
  return e;
}

/** Every way a restore of an open entry can end: one branch, or one per choice of receiving entry for a note whose
 *  deal and banker are both in the trash. */
function restoreBranches(s0, entryId, actor, T) {
  const e0 = s0.entries.find((e) => e.id === entryId);
  const options = Object.keys(e0.notes).sort().map((nid) => {
    const d = e0.notes[nid].doc;
    return [nid, s0.entries.filter((o) => o.restored_at === null && o.id !== e0.id && ((o.kind === "deal" && o.record_id === str(d.dealId)) || (o.kind === "banker" && o.record_id === str(d.bankerId)))).map((o) => o.id)];
  }).filter(([, to]) => to.length);
  let choices = [[]];
  for (const [nid, to] of options) choices = choices.flatMap((c) => to.map((t) => [...c, [nid, t]])).slice(0, 64);
  return choices.map((choice) => {
    const s = clone(s0), e = s.entries.find((x) => x.id === entryId), table = TABLE[e.kind], kept = {};
    for (const [nid, to] of choice) {            // these stay in the trash, with the other record's entry
      const o = s.entries.find((x) => x.id === to);
      o.notes[nid] = e.notes[nid]; delete e.notes[nid];
      kept[to] = kept[to] || { archiveId: o.id, kind: o.kind, recordId: o.record_id, count: 0 }; kept[to].count++;
    }
    for (const to of Object.keys(kept)) { const o = s.entries.find((x) => x.id === to); o.counts = { ...o.counts, ...noteCounts(Object.values(o.notes).map((n) => n.doc)) }; }
    // DD004: an id that would come back is in use in the tracker: refused, nothing changed
    if (s.live[table][e.record_id] || Object.keys(e.notes).some((nid) => s.live.notes[nid])) return { state: clone(s0), answer: { error: "DD004" } };
    s.live[table][e.record_id] = e.rec;
    for (const [nid, n] of Object.entries(e.notes)) s.live.notes[nid] = n;
    s.history.push(...e.history);
    logged(s, table, e.record_id, "restore", { "In the trash": { from: "yes", to: "no" } }, T, actor);
    // "Things worth saying that never block a restore" (0012): a deal's bankers still in the trash; for a banker, the
    // deals that linked to them which are in the trash, or no longer link
    let flags;
    if (e.kind === "deal") {
      const ids = Array.isArray(e.rec.doc.bankerIds) ? e.rec.doc.bankerIds : [];
      flags = { bankersInTrash: s.entries.filter((a) => a.restored_at === null && a.kind === "banker" && ids.includes(a.record_id)).map((a) => ({ bankerId: a.record_id, archiveId: a.id, name: a.name })) };
    } else {
      const linked = e.links.deals || [];
      flags = {
        dealsInTrash: linked.map((d) => openEntry(s, "deal", d)).filter(Boolean).map((a) => ({ dealId: a.record_id, archiveId: a.id, name: a.name })),
        dealsUnlinked: linked.filter((d) => s.live.deals[d] && !(Array.isArray(s.live.deals[d].doc.bankerIds) && s.live.deals[d].doc.bankerIds.includes(e.record_id))),
      };
    }
    flags.notesKeptInTrash = Object.values(kept);
    const answer = { r: { status: "restored", archive_id: e.id, kind: e.kind, record_id: e.record_id, name: e.name, restored_at: T, restored_by: actor, counts: e.counts, flags } };
    Object.assign(e, { restored_at: T, restored_by: actor, restore_note: flags, rec: null, notes: {}, history: [] });
    return { state: s, answer };
  });
}

/** 0005 and 0011: the one kind of note a login that is not Corp Dev may add (a question on a deal, in its own name). */
function mayAsk(s, who, doc) {
  if (who !== "ceo") return false;                                 // a login with no profile has no role at all
  const me = LOGINS[who];
  if (doc.kind !== "Question") return false;
  if (Object.keys(doc).some((k) => !["kind", "text", "dealId", "createdAt", "authorId", "authorName", "replyTo"].includes(k))) return false;
  if (doc.authorId !== me.id) return false;
  if ("authorName" in doc && !(typeof doc.authorName === "string" && ["", me.name, me.name.trim(), me.username].includes(doc.authorName))) return false;
  if (typeof doc.text !== "string" || doc.text.length < 1 || doc.text.length > 4000) return false;
  if (typeof doc.createdAt !== "number" || Math.abs(doc.createdAt - Date.now()) > 86400000) return false;
  if (typeof doc.dealId !== "string" || !s.live.deals[doc.dealId]) return false;
  if ("replyTo" in doc) { const q = typeof doc.replyTo === "string" ? s.live.notes[doc.replyTo] : null; if (!q || q.doc.kind !== "Question" || q.doc.dealId !== doc.dealId) return false; }
  return true;
}

/** A note written onto a deal or banker that is in the trash (DD005)? `was`: the note's document before, for an edit. */
const ontoTrash = (s, doc, was) =>
  (str(doc.dealId) !== null && (!was || str(was.dealId) !== str(doc.dealId)) && !!openEntry(s, "deal", doc.dealId)) ||
  (str(doc.bankerId) !== null && (!was || str(was.bankerId) !== str(doc.bankerId)) && !!openEntry(s, "banker", doc.bankerId));

function insertRow(s, table, id, doc, T, actor) {
  s.live[table][id] = { doc, created_at: T, updated_at: T, updated_by: actor };
  if (table !== "notes") logged(s, table, id, "insert", { doc }, T, actor);
}
function updateRow(s, table, id, doc, T, actor) {
  const row = s.live[table][id], d = changesOf(row.doc, doc);
  s.past[table][id] = row.updated_at;
  s.live[table][id] = { ...row, doc, updated_at: T, updated_by: actor };
  if (table !== "notes" && Object.keys(d).length) logged(s, table, id, "update", d, T, actor);
}
function reallyDelete(s, table, id, T, actor) {
  const row = s.live[table][id];
  delete s.live[table][id];
  if (table !== "notes") logged(s, table, id, "delete", { doc: row.doc }, T, actor);
}

/**
 * What one request should do. op: see the generator in trash_random.test.mjs. ctx: {T: the request's now(), V: the
 * version it names (or null), entryId: the trash entry it names, doc: its document with the clock filled in}.
 * Returns [{state, answer}]: one branch, except where the rules leave a choice. answer: {error: code or [codes]},
 * {refused: true} (any refusal), {n: rows touched} or {r: the function's result}.
 */
export function applyOp(s0, op, ctx) {
  const who = op.who, actor = UID[who], T = ctx.T;
  const one = (answer, state = s0) => [{ state, answer }];
  const s = clone(s0);

  if (op.t === "put") {                          // a new record (insert), or the page's set(): insert, or replace when there
    const { table, id } = op, doc = ctx.doc;
    if (who === "anon") return one({ error: "42501" });
    if (!isCorp(who) && !unbound(who)) {
      // Not Corp Dev: nothing but a question. A write that names something in the trash is refused before the policy
      // is looked at; which code it gets is pinned elsewhere (see trash_ceo_dd006.test.mjs), so any refusal passes.
      if (inTrash(s, table, id) || (table === "notes" && ontoTrash(s, doc, null))) return one({ refused: true });
      if (table !== "notes" || !mayAsk(s, who, doc)) return one({ error: "42501" });
      if (s.live.notes[id]) return one({ error: "23505" });
      insertRow(s, table, id, doc, T, actor);
      return one({ n: 1 }, s);
    }
    const refusals = [];
    if (inTrash(s, table, id)) refusals.push("DD006");
    if (table === "notes" && ontoTrash(s, doc, null)) refusals.push("DD005");
    if (refusals.length) return one({ error: refusals });
    if (s.live[table][id]) {
      if (op.mode !== "upsert") return one({ error: "23505" });
      updateRow(s, table, id, doc, T, actor);
    } else insertRow(s, table, id, doc, T, actor);
    return one({ n: 1 }, s);
  }

  if (op.t === "edit") {                         // the page's save: only if the version is still the one it read
    const { table, id } = op, row = s.live[table][id];
    if (who === "anon") return one({ error: "42501" });
    if (!isCorp(who) && !unbound(who)) return one({ n: 0 });
    if (!row || (op.ver !== "none" && ctx.V !== row.updated_at)) return one({ n: 0 });
    const doc = { ...Object.fromEntries(Object.entries(row.doc).filter(([k]) => !(op.drop || []).includes(k))), ...(op.patch || {}) };
    if (table === "notes" && ontoTrash(s, doc, row.doc)) return one({ error: "DD005" });
    updateRow(s, table, id, doc, T, actor);
    return one({ n: 1 }, s);
  }

  if (op.t === "del") {                          // a plain DELETE: of one row, or of the whole table
    const { table } = op;
    if (who === "anon") return one({ error: "42501" });
    if (!isCorp(who) && !unbound(who)) return one({ n: 0 });
    const ids = (op.all ? Object.keys(s.live[table]).sort() : [op.id]).filter((id) => s.live[table][id]);
    if (table === "notes" || unbound(who)) {    // notes one at a time, and the service key's deletes, are real deletes
      for (const id of ids) reallyDelete(s, table, id, T, actor);
      return one({ n: ids.length }, s);
    }
    // Corp Dev deleting deals or bankers (an old copy of the page): to the trash instead. For several deals at once
    // the order decides which entry takes a reply to another deal's question, so: one branch per order that differs.
    const seen = new Map();
    for (const order of permutations(ids)) {
      const b = clone(s0);
      for (const id of order) moveToTrash(b, KIND[table], id, actor, T, "delete");
      const key = loose(canon(b));
      if (!seen.has(key)) seen.set(key, { state: b, answer: { n: ids.length } });
      if (table === "bankers") break;           // a note has one banker: the order can't matter
    }
    return [...seen.values()];
  }

  if (op.t === "archive") {                      // archive_deal / archive_banker
    const table = TABLE[op.kind], row = s.live[table][op.id];
    if (!isCorp(who)) return one({ error: "42501" });
    if (!row) return one({ error: openEntry(s, op.kind, op.id) ? "DD002" : "DD003" });
    if (ctx.V === null || ctx.V !== row.updated_at) return one({ error: "DD001", detail: { updated_at: row.updated_at, updated_by: row.updated_by } });
    const e = moveToTrash(s, op.kind, op.id, actor, T, "trash");
    // the answer names the record in full (the entry keeps 200 characters of it; they differ only for a longer name)
    const name = op.kind === "deal" ? nameOr(row.doc.codename, "Untitled deal") : nameOr(row.doc.name, "Unnamed banker");
    return one({ r: { archive_id: e.id, kind: e.kind, record_id: e.record_id, name, archived_at: T, counts: e.counts, links: e.links } }, s);
  }

  if (op.t === "restore") {                      // restore_archive
    if (!isCorp(who)) return one({ error: "42501" });
    const e = s.entries.find((x) => x.id === ctx.entryId);
    if (!e) return one({ error: "DD003" });
    if (e.restored_at !== null) return one({ r: { status: "already_restored", archive_id: e.id, kind: e.kind, record_id: e.record_id, name: e.name, restored_at: e.restored_at, restored_by: e.restored_by, counts: e.counts, flags: e.restore_note || {} } });
    return restoreBranches(s0, e.id, actor, T);
  }

  if (op.t === "imported") {                     // 0010's restore_history (the service key): a history row from a backup, marked, once
    if (who !== "service") return one({ error: "42501" });
    // each row once, wherever its first copy is now; and a record in the trash gets no history in the tracker: with
    // 0017 the row goes into the trash with the record's entry, marked, and comes back with it (the answer counts only
    // rows written into the tracker, so 0); without 0017 the database writes it into the tracker (a known defect the
    // random suite steers round)
    const held = [...s.history, ...s.entries.flatMap((e) => e.history)].some((h) => h.marks && h.marks[1] === op.source && h.marks[2] === op.n);
    if (held) return one({ n: 0 });
    if (inTrash(s, op.table, op.id)) {
      const e = openEntry(s, KIND[op.table], op.id);
      e.history.push({ id: null, tbl: op.table, record_id: op.id, op: op.op, changes: op.changes, changed_at: op.at, changed_by: op.by, marks: [RUN, op.source, op.n] });
      e.counts = { ...e.counts, history: (e.counts.history || 0) + 1 };
      return one({ n: 0 }, s);
    }
    s.history.push({ id: null, tbl: op.table, record_id: op.id, op: op.op, changes: op.changes, changed_at: op.at, changed_by: op.by, marks: [RUN, op.source, op.n] });
    return one({ n: 1 }, s);
  }

  if (op.t === "idchange") {                     // DD007: never, for anyone who can write at all
    if (who === "anon") return one({ error: "42501" });
    if (!isCorp(who) && !unbound(who)) return one({ n: 0 });
    return one(s.live[op.table][op.from] ? { error: "DD007" } : { n: 0 });
  }

  throw new Error("trash-model: unknown operation " + op.t);
}

function permutations(a) {
  if (a.length <= 1) return [a];
  if (a.length > 5) return [a];
  return a.flatMap((x, i) => permutations([...a.slice(0, i), ...a.slice(i + 1)]).map((p) => [x, ...p]));
}

/** What an entry says only for information, from what its request could see at that moment: which deals linked to a
 *  banker, and what a restore found still in the trash or unlinked. Two requests at the same moment each see the
 *  tracker as it was before the other, so for those entries these are compared apart (advisory()) and left out here. */
const entryRow = (kind, rid, name, sub, at, by, via, counts, links, rat, rby, note, masked) => stable([kind, rid, name, sub, at, by, via,
  masked ? { ...counts, linkedDeals: "*" } : counts, masked ? "*" : JSON.parse(loose(links)), rat, rby,
  note === null ? null : masked ? { notesKeptInTrash: JSON.parse(loose(note.notesKeptInTrash ?? [])) } : JSON.parse(loose(note))]);
/** The same for a function's answer. */
export const maskAnswer = (r) => {
  const x = { ...r };
  if ("links" in x) x.links = "*";
  if (x.counts && "linkedDeals" in x.counts) x.counts = { ...x.counts, linkedDeals: "*" };
  if (x.flags) x.flags = "notesKeptInTrash" in x.flags ? { notesKeptInTrash: x.flags.notesKeptInTrash } : {};
  return x;
};

/** The tables as the model says they should be: {table: {id: text of the row}}; a new history row with no id yet
 *  goes under "?n". Compared with dbCanon() of what the database holds. mask: ids of entries whose informational
 *  parts are left out (see entryRow). */
export function canon(s, mask = null) {
  const out = { deals: {}, bankers: {}, notes: {}, history: {}, archives: {}, archived_deals: {}, archived_bankers: {}, archived_notes: {}, archived_history: {} };
  let unknown = 0;
  const row = (r, ...more) => stable([r.doc, r.created_at, r.updated_at, r.updated_by, ...more]);
  const hist = (h, ...more) => stable([h.tbl, h.record_id, h.op, h.changes, h.changed_at, h.changed_by, ...(h.marks || NO_MARKS), ...more]);
  for (const t of ["deals", "bankers", "notes"]) for (const [id, r] of Object.entries(s.live[t])) out[t][id] = row(r);
  for (const h of s.history) out.history[h.id ?? "?" + ++unknown] = hist(h);
  for (const e of s.entries) {
    out.archives[e.id] = entryRow(e.kind, e.record_id, e.name, e.subtitle, e.archived_at, e.archived_by, e.via, e.counts, e.links, e.restored_at, e.restored_by, e.restore_note, !!mask && mask.has(e.id));
    if (e.restored_at !== null) continue;
    out[e.kind === "deal" ? "archived_deals" : "archived_bankers"][e.record_id] = row(e.rec, e.id);
    for (const [id, r] of Object.entries(e.notes)) out.archived_notes[id] = row(r, e.id);
    for (const h of e.history) out.archived_history[h.id ?? "?" + ++unknown] = hist(h, e.id);
  }
  return out;
}

/** A history row's content as the database returns it (what it is, when, by whom, and 0010's three restore marks),
 *  from public.history or (archived: the entry's id sits before the marks) public.archived_history. */
export const histContent = (h, archived) => (archived ? [...h.slice(0, 6), ...h.slice(7, 10)] : h.slice(0, 9));

/** The same shape from the database's rows (the object the suite's one read returns). */
export function dbCanon(raw, mask = null) {
  const out = { deals: {}, bankers: {}, notes: {}, history: {}, archives: {}, archived_deals: {}, archived_bankers: {}, archived_notes: {}, archived_history: {} };
  for (const t of ["deals", "bankers", "notes", "archived_deals", "archived_bankers", "archived_notes"]) for (const [id, r] of Object.entries(raw[t])) out[t][id] = stable(r);
  for (const [id, h] of Object.entries(raw.history)) out.history[id] = stable(histContent(h, false));
  for (const [id, h] of Object.entries(raw.archived_history)) out.archived_history[id] = stable([...histContent(h, true), h[6]]);
  for (const [id, a] of Object.entries(raw.archives)) out.archives[id] = entryRow(...a, !!mask && mask.has(id));
  return out;
}

/** Fills in what only the database knows: the ids of trash entries and history rows this step made. Entries are
 *  matched by what they hold (kind and record), history rows by their whole content. Returns the state with the ids
 *  in place (rows it could not match keep their placeholder, and the comparison then shows them). */
export function adopt(state, raw, answers = []) {
  let text = JSON.stringify({ state, answers });
  const known = new Set(state.entries.map((e) => e.id));
  for (const e of state.entries) {
    if (e.id !== e.key) continue;
    const hit = Object.entries(raw.archives).find(([id, a]) => !known.has(id) && a[0] === e.kind && a[1] === e.record_id && a[4] === e.archived_at);
    if (hit) { known.add(hit[0]); text = text.split(e.key).join(hit[0]); }
  }
  const out = JSON.parse(text), s = out.state;
  const have = new Set([...s.history, ...s.entries.flatMap((e) => e.history)].map((h) => h.id).filter((id) => id !== null).map(String));
  const fresh = [...Object.entries(raw.history).map(([id, h]) => [id, stable(histContent(h, false))]), ...Object.entries(raw.archived_history).map(([id, h]) => [id, stable(histContent(h, true))])]
    .filter(([id]) => !have.has(id)).sort((a, b) => Number(a[0]) - Number(b[0]));
  for (const h of [...s.history, ...s.entries.flatMap((e) => e.history)]) {
    if (h.id !== null) continue;
    const want = stable([h.tbl, h.record_id, h.op, h.changes, h.changed_at, h.changed_by, ...(h.marks || NO_MARKS)]);
    const i = fresh.findIndex(([, text2]) => text2 === want);
    if (i >= 0) { h.id = Number(fresh[i][0]); fresh.splice(i, 1); }
  }
  return out;
}

/** Where two canon() / dbCanon() results differ: [{table, id, model, db}] (null: not there). */
export function diffCanon(model, db) {
  const out = [];
  for (const t of Object.keys(model)) {
    for (const id of new Set([...Object.keys(model[t]), ...Object.keys(db[t])])) {
      if (model[t][id] !== db[t][id]) out.push({ table: t, id, model: model[t][id] ?? null, db: db[t][id] ?? null });
    }
  }
  return out;
}
