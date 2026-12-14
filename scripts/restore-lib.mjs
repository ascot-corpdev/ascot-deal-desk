// The restore, as pure steps that restore.mjs runs and the tests check one by one:
//   userRefs()   every Supabase Auth user id stored in the backup, and where;
//   draftMap()   a proposed mapping from the backup's user ids to this project's, by username (to be confirmed);
//   checkMap()   validates a mapping: every id once, every new id a login here with the same role, no silent merges;
//   plan()       read only: what a restore would add, change, leave alone and never touch, and what stops it;
//   preview()    the plan in words: counts and ids only, never deal content;
//   recheck()    after the operator confirms: reads the project again and stops if anything changed since the preview;
//   apply()      writes the plan in a safe order, and says where it stopped if it didn't finish.

import { randomUUID } from "node:crypto";
import { COVERAGE, RESTORE_TABLES, TRASH_TABLES, DECISION_TABLES, hostOf, dump } from "./backup-lib.mjs";

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const GONE = "gone";
export const MAP_FORMAT = "ascot-deal-desk-user-map";
/** The settings row where each restore records itself. Never restored from a file (the destination keeps its own). */
export const LOG_ID = "restore_log";
/** The migration that lets a restore into a replacement project keep the original stamps and bring back the history. */
export const PROVENANCE_MIGRATION = "supabase/migrations/0010_restore_provenance.sql";
const LOG_MAX = 50, BATCH = 500, DEL_BATCH = 100;

/**
 * Every place the deal desk stores a Supabase Auth user id (or a name taken from one), and what a restore does with
 * it. The README's list is written from this; tests/scripts/backup_coverage.test.mjs checks the page and the
 * functions don't write an id anywhere else. "Mapped" means: replaced by the person's id in this project; for
 * someone mapped to "gone", the id is emptied (lists drop it) and the stored name is kept for display.
 */
export const USER_ID_PLACES = [
  { place: "profiles.id", what: "Each login (the primary key, tied to auth.users).", restore: "Read to match people; never written. Logins are made with npm run logins." },
  { place: "deals / bankers / notes / settings: updated_by column", what: "Who last saved the row (set by the database).", restore: "Into a replacement project with migration 0010: kept with updated_at, mapped (gone: empty). Otherwise the database sets it again on every write (empty for the restore's key). Either way the person's id and name are kept inside the record (updatedBy, updatedByName)." },
  { place: "history.changed_by, and ids inside history.changes (deal team, creator, author, last saver)", what: "Who made each change in the change history, and the people a change names.", restore: "Into a replacement project with migration 0010: written back mapped (gone: empty, the team drops them), with the original time, marked as restored. Otherwise kept in the file only, and the restore's own writes are logged by the database with no person (shown as \"Someone\")." },
  { place: "deals doc.teamIds", what: "The deal team (ticked under Deal team).", restore: "Mapped; someone mapped to gone is taken off the team." },
  { place: "deals doc.createdBy", what: "Who created the deal (What changed: New deal).", restore: "Mapped; gone empties it (shown as \"Someone\")." },
  { place: "deals / bankers / settings doc.updatedBy (+ updatedByName)", what: "Who last saved it, shown as \"Last saved by\".", restore: "Mapped; gone empties the id and keeps the name." },
  { place: "notes doc.authorId (+ authorName)", what: "Who wrote a note, CEO question, answer or alert record (the database checks a CEO question's authorId).", restore: "Mapped; gone empties the id and keeps the name." },
  { place: "settings watchlist: items[].fol, removed[].fol", what: "Who follows a Watchlist company.", restore: "Mapped; someone mapped to gone stops following." },
  { place: "settings watchlist: by, notes[].by, rm.by", what: "Names only (the Watchlist stores display names, not ids).", restore: "Kept as written." },
  { place: "deals doc.lead", what: "Free text, matched against a login's name or username on the Team page and the Mine filter.", restore: "Kept as written. If the logins here have different names, those deals show under \"Other people\" until the names match." },
  { place: "Auth app_metadata (dealdesk_signon, dealdesk_email, dealdesk_profile)", what: "Cloudflare sign-on's marks on a login, and the saved profile of a login whose access was removed.", restore: "Not restored (it holds addresses). The backup keeps the id and saved username of removed logins to name them; Cloudflare sign-on marks logins again at their next sign-in." },
  { place: "Realtime presence (id, name)", what: "Who is editing now.", restore: "Not stored: nothing to restore." },
  { place: "archives.archived_by, archives.restored_by", what: "Who moved a record to the trash, and who restored it (0012).", restore: "Mapped; gone empties it (shown as \"Someone\")." },
  { place: "archived_deals / archived_bankers / archived_notes: updated_by and the same doc fields as the live tables", what: "Records in the trash, as they were.", restore: "Mapped as for the live tables, and written back into the trash." },
  { place: "archived_history.changed_by", what: "Who made each change to a record now in the trash.", restore: "Kept in the file only, as for history." },
  { place: "snapshot_withdrawals.withdrawn_by, snapshot_schedules.set_by", what: "Who withdrew a weekly snapshot, and who set the weekly cutoff (0013; the schedule keeps their name too, set_by_name).", restore: "Mapped; gone empties it (the stored name is kept)." },
  { place: "snapshots.created_by", what: "Who captured a weekly pipeline snapshot or meeting baseline (0013; the doc keeps only their name, capturedByName).", restore: "Mapped; gone empties it (the stored name is kept)." },
  { place: "decisions.created_by, decisions.updated_by, decision_events.created_by (and the archived_ copies)", what: "Who made a decision request, who last changed it, and who added each event to its timeline (0014; stamped by the database).", restore: "Mapped; gone empties it (the name stored with it, byName or createdByName, is kept)." },
  { place: "decisions doc.owner, doc.outcome.decisionMaker, decision_events doc.decisionMaker, byName", what: "The request's owner, who made the decision, and the names shown on the timeline.", restore: "Names only (a decision maker may have no login): kept as written." },
];

const clone = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
const sameJson = (a, b) => JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b));
function sortKeys(x) { if (Array.isArray(x)) return x.map(sortKeys); if (x && typeof x === "object") return Object.fromEntries(Object.keys(x).sort().map((k) => [k, sortKeys(x[k])])); return x; }
const short = (id) => (UUID.test(id) ? id.slice(0, 8) + "..." + id.slice(-4) : id);   // the mapping file has them in full
const isId = (v) => typeof v === "string" && v.length > 0;
const NAME_OF = { updatedBy: "updatedByName", authorId: "authorName", createdBy: null };

/**
 * Calls visit(id, place, ctx) for each user id stored in one row, and, if visit returns a value, writes it back:
 * a string replaces the id ("" empties it), DROP removes it from a list. Returns the (possibly) changed row.
 */
export const DROP = Symbol("drop");
export function eachUserRef(table, row, visit) {
  const r = clone(row);
  const scalar = (obj, key, place, nameKey) => {
    if (!obj || !isId(obj[key])) return;
    const v = visit(obj[key], place, { name: nameKey ? obj[nameKey] : undefined });
    if (v === undefined) return;
    obj[key] = v === DROP ? "" : v.id ?? v;
    if (nameKey !== undefined && v && typeof v === "object" && v.name && !obj[nameKey]) obj[nameKey] = v.name;
  };
  const list = (obj, key, place) => {
    if (!obj || !Array.isArray(obj[key])) return;
    const out = [];
    for (const x of obj[key]) {
      if (!isId(x)) { out.push(x); continue; }
      const v = visit(x, place, {});
      if (v === DROP) continue;
      const id = v === undefined ? x : v.id ?? v;
      if (id && !out.includes(id)) out.push(id);
    }
    obj[key] = out;
  };
  if (table === "profiles") { visit(r.id, "profiles.id", { profile: r }); return r; }
  if (table === "history" || table === "archived_history") {
    scalar(r, "changed_by", `${table}.changed_by`);
    const c = r.changes;
    if (c && typeof c === "object" && !Array.isArray(c)) {
      // insert / delete: the whole doc; update: {field: {from, to}} for the fields that changed.
      if (c.doc && typeof c.doc === "object") c.doc = eachUserRef(r.tbl === "bankers" ? "bankers" : "deals", { id: r.record_id, doc: c.doc }, (id, place, ctx) => visit(id, "history.changes." + place.replace(/^[a-z]+\.doc\./, ""), ctx)).doc;
      if (c.teamIds && typeof c.teamIds === "object") for (const side of ["from", "to"]) list(c.teamIds, side, "history.changes.teamIds");
      for (const k of ["createdBy", "authorId", "updatedBy"]) if (c[k] && typeof c[k] === "object") for (const side of ["from", "to"]) scalar(c[k], side, `history.changes.${k}`);
    }
    return r;
  }
  if (table === "archives") { scalar(r, "archived_by", "archives.archived_by"); scalar(r, "restored_by", "archives.restored_by"); return r; }
  if (table === "snapshots") { scalar(r, "created_by", "snapshots.created_by"); return r; }
  if (table === "snapshot_withdrawals") { scalar(r, "withdrawn_by", "snapshot_withdrawals.withdrawn_by"); return r; }
  if (table === "snapshot_schedules") { scalar(r, "set_by", "snapshot_schedules.set_by"); return r; }
  if (DECISION_TABLES.includes(table)) {   // 0014: ids in the columns only; the docs hold names
    for (const col of ["created_by", "updated_by"]) if (isId(r[col])) { const v = visit(r[col], `${table}.${col}`, {}); if (v !== undefined) r[col] = v === DROP || !(v.id ?? v) ? null : v.id ?? v; }
    return r;
  }
  if ("updated_by" in r) { const v = isId(r.updated_by) ? visit(r.updated_by, `${table}.updated_by`, {}) : undefined; if (v !== undefined) r.updated_by = v === DROP || !(v.id ?? v) ? null : v.id ?? v; }
  const d = r.doc;
  if (!d || typeof d !== "object") return r;
  for (const k of Object.keys(NAME_OF)) scalar(d, k, `${table}.doc.${k}`, NAME_OF[k] ?? undefined);
  if (table === "deals" || table === "archived_deals") list(d, "teamIds", `${table}.doc.teamIds`);
  if (table === "settings" && r.id === "watchlist") {
    for (const k of ["items", "removed"]) if (Array.isArray(d[k])) for (const e of d[k]) if (e && typeof e === "object") list(e, "fol", `settings.watchlist.${k}.fol`);
  }
  return r;
}
/** Paths inside a doc where eachUserRef() already looks for user ids. */
const knownPath = (table, rowId, path) => /^(updatedBy|createdBy|authorId)$/.test(path)
  || ((table === "deals" || table === "archived_deals") && /^teamIds\[\d+\]$/.test(path))
  || (table === "settings" && rowId === "watchlist" && /^(items|removed)\[\d+\]\.fol\[\d+\]$/.test(path));

/** Every string anywhere in a value, with its path (doc.items[0].fol[1]). */
function eachString(x, path, fn) {
  if (typeof x === "string") fn(path, x);
  else if (Array.isArray(x)) x.forEach((v, i) => eachString(v, `${path}[${i}]`, fn));
  else if (x && typeof x === "object") for (const [k, v] of Object.entries(x)) eachString(v, path ? `${path}.${k}` : k, fn);
}

/**
 * Who is in the backup: the logins (profiles), removed logins Auth still knew (contents v2), and every user id
 * stored anywhere, with where. Also UUID-like strings stored in places the restore doesn't know (`unknown`).
 */
export function userRefs(backup) {
  const T = backup.tables || {};
  const people = new Map();   // id -> {username, display_name, role, source}
  for (const p of T.profiles || []) people.set(p.id, { username: p.username, display_name: p.display_name, role: p.role, source: "login" });
  for (const u of backup.auth || []) if (!people.has(u.id) && u.saved) people.set(u.id, { ...u.saved, source: "removed login" });
  const refs = new Map();      // id -> {place: count}
  const add = (id, place) => { const m = refs.get(id) || {}; m[place] = (m[place] || 0) + 1; refs.set(id, m); };
  const unknown = [];
  for (const t of Object.keys(T)) for (const row of T[t] || []) {
    eachUserRef(t, row, (id, place) => { add(id, place); return undefined; });
    if (row && row.doc && typeof row.doc === "object") eachString(row.doc, "", (path, s) => {
      if (UUID.test(s) && !knownPath(t, row.id, path)) unknown.push({ table: t, row: row.id, path, id: s });
    });
  }
  for (const id of people.keys()) if (!refs.has(id)) refs.set(id, {});
  return { people, refs, unknown };
}

/** The mode in one plain sentence, from whose ids are here already. */
export function modeOf(backup, dest) {
  const ids = (backup.tables.profiles || []).map((p) => p.id), here = new Set(dest.profiles.map((p) => p.id));
  const same = ids.filter((id) => here.has(id)).length;
  if (same === ids.length) return { mode: "in-place", same, of: ids.length };
  if (same === 0) return { mode: "replacement", same, of: ids.length };
  return { mode: "mixed", same, of: ids.length };
}

/** A proposed mapping for the owner to check and confirm: by same id, then same username. Never a guess beyond that. */
export function draftMap(backup, dest, { file = "", destHost = "" } = {}) {
  const { people, refs } = userRefs(backup);
  const byId = new Map(dest.profiles.map((p) => [p.id, p])), byUser = new Map(dest.profiles.map((p) => [p.username, p]));
  const users = [];
  for (const id of [...refs.keys()].sort()) {
    const p = people.get(id), e = { old: id };
    if (p) Object.assign(e, { oldUsername: p.username, oldRole: p.role });
    const here = byId.get(id), match = p && p.source === "login" ? byUser.get(p.username) : null;
    if (here) Object.assign(e, { new: id, newUsername: here.username, why: "same id here" });
    else if (match) Object.assign(e, { new: match.id, newUsername: match.username, why: "same username here" });
    else if (p && p.source === "login") Object.assign(e, { new: null, why: `no login "${p.username}" here: create it (npm run logins -- add ${p.username} ${p.role} "<Name>") and draft again, or write "gone"` });
    else Object.assign(e, { new: GONE, why: p ? `a login removed before the backup (was "${p.username}")` : "not a login in the backup (removed earlier); its stored names are kept" });
    const n = e.new && e.new !== GONE ? byId.get(e.new) : null;
    if (n && p && n.role !== p.role) e.why += `; roles differ (backup ${p.role}, here ${n.role}): set acceptRoleChange to true only if that's intended`;
    e.acceptRoleChange = false;
    users.push(e);
  }
  return { format: MAP_FORMAT, v: 1, status: "proposal", backup: file, destination: destHost,
    note: "Check every line. Then change status to \"confirmed\". \"new\" is this project's user id for the same person, or \"gone\" for someone with no login here (their stored names are kept; nothing points at anyone else).",
    users };
}

/**
 * Validates a mapping against the backup and this project. Returns {errors, warnings, resolve: Map old -> new | GONE}.
 * Rules: status confirmed; for this project; every user id in the backup exactly once; each new id a login here;
 * the same role unless acceptRoleChange; two old ids to one new id only when both say merge.
 */
export function checkMap(map, backup, dest, { destHost = "" } = {}) {
  const errors = [], warnings = [], resolve = new Map();
  if (!map || typeof map !== "object" || map.format !== MAP_FORMAT || map.v !== 1 || !Array.isArray(map.users)) return { errors: ["The mapping file isn't one this tool writes (draft one with --draft-map)."], warnings, resolve };
  if (map.status !== "confirmed") errors.push('The mapping is still a proposal: check every line, then change "status" to "confirmed".');
  if (map.destination && destHost && map.destination !== destHost) errors.push(`The mapping was made for ${map.destination}, not ${destHost}.`);
  const { people, refs } = userRefs(backup);
  const here = new Map(dest.profiles.map((p) => [p.id, p])), seen = new Map(), into = new Map();
  for (const [i, e] of map.users.entries()) {
    const at = `line ${i + 1}${e && e.old ? ` (${short(e.old)})` : ""}`;
    if (!e || !isId(e.old)) { errors.push(`${at}: "old" is missing.`); continue; }
    if (seen.has(e.old)) { errors.push(`${at}: ${short(e.old)} is mapped twice.`); continue; }
    seen.set(e.old, e);
    if (!refs.has(e.old)) { warnings.push(`${at}: ${short(e.old)} isn't in this backup; the line is ignored.`); continue; }
    if (e.new === GONE) { resolve.set(e.old, GONE); continue; }
    if (!isId(e.new)) { errors.push(`${at}: say who this is here ("new": their user id here, or "gone").`); continue; }
    const n = here.get(e.new), p = people.get(e.old);
    if (!n) { errors.push(`${at}: ${short(e.new)} isn't a login in this project.`); continue; }
    if (!p && e.acceptRoleChange !== true) { errors.push(`${at}: the backup has no login for ${short(e.old)}, so its role can't be checked; map it to "gone", or set acceptRoleChange to true if you're sure.`); continue; }
    if (p && p.role !== n.role && e.acceptRoleChange !== true) { errors.push(`${at}: roles differ (${p.username} was ${p.role}; ${n.username} here is ${n.role}). Map them to someone with the same role, or set acceptRoleChange to true.`); continue; }
    resolve.set(e.old, e.new);
    into.set(e.new, [...(into.get(e.new) || []), e]);
  }
  for (const id of refs.keys()) if (!seen.has(id)) errors.push(`${short(id)}${people.get(id) ? ` (${people.get(id).username})` : ""} is in the backup but not in the mapping.`);
  for (const [n, es] of into) if (es.length > 1 && !es.every((e) => e.merge === true)) errors.push(`${es.map((e) => short(e.old)).join(" and ")} are all mapped to ${short(n)}: set "merge": true on each if they really are one person.`);
  return { errors, warnings, resolve };
}

/** Applies the resolved mapping to every table of the backup (a copy). Names of people mapped to gone are kept. */
export function remap(backup, resolve) {
  const { people } = userRefs(backup), out = {};
  for (const [t, rows] of Object.entries(backup.tables)) {
    out[t] = rows.map((row) => eachUserRef(t, row, (id, place) => {
      if (place === "profiles.id") return undefined;
      const to = resolve(id);
      if (to === id) return undefined;
      if (to === GONE) return place.endsWith("teamIds") || place.endsWith(".fol") ? DROP : place === "history.changed_by" ? "" : { id: "", name: people.get(id)?.display_name || "" };
      return to;
    }));
    // A person mapped to gone leaves an empty id; in a uuid column the database refuses "", so it becomes null (empty).
    for (const c of UUID_COLUMNS[t] || []) for (const r of out[t]) if (r && r[c] === "") r[c] = null;
  }
  return out;
}
/** Every uuid column holding a person that a restore writes, per table (updated_by is also nulled by eachUserRef()).
    tests/scripts/restore_uuid_columns.test.mjs checks this list against the migrations. */
export const UUID_COLUMNS = {
  deals: ["updated_by"], bankers: ["updated_by"], notes: ["updated_by"], settings: ["updated_by"],
  history: ["changed_by"], archived_history: ["changed_by"],
  archives: ["archived_by", "restored_by"], archived_deals: ["updated_by"], archived_bankers: ["updated_by"], archived_notes: ["updated_by"],
  snapshots: ["created_by"], snapshot_withdrawals: ["withdrawn_by"], snapshot_schedules: ["set_by"],
  decisions: ["created_by", "updated_by"], decision_events: ["created_by"], archived_decisions: ["created_by", "updated_by"], archived_decision_events: ["created_by"],
};

/** A timestamp as microseconds since 1970, the database's precision (Date.parse stops at milliseconds), or NaN. */
export function instantUs(v) {
  const m = /^(\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d)(?:\.(\d+))?(Z|[+-]\d\d(?::?\d\d)?)?$/.exec(String(v ?? "").trim());
  if (!m) return Date.parse(v || "") * 1000;
  const zone = !m[3] ? "Z" : m[3] === "Z" ? "Z" : m[3].length === 3 ? m[3] + ":00" : m[3].includes(":") ? m[3] : m[3].slice(0, 3) + ":" + m[3].slice(3);
  const sec = Date.parse(m[1].replace(" ", "T") + zone);
  return sec * 1000 + Number(((m[2] || "") + "000000").slice(0, 6));
}
const newer = (a, b) => { const x = instantUs(a), y = instantUs(b); return Number.isFinite(x) && Number.isFinite(y) && x > y; };
const norm = (s) => String(s || "").trim().toLowerCase();

/**
 * Read only. What a restore of this backup into this project would do. `dest` is {profiles, tables} as read from the
 * project. `map` is the parsed mapping file, or null. Nothing here writes.
 */
export function plan(backup, dest, { map = null, file = "", destHost = "", acceptDecisionMismatch = false } = {}) {
  const m = modeOf(backup, dest), errors = [], warnings = [];
  const { people, refs, unknown } = userRefs(backup);
  let res = null;
  if (map) { const c = checkMap(map, backup, dest, { destHost }); errors.push(...c.errors); warnings.push(...c.warnings); res = c.resolve; }
  else if (m.mode !== "in-place") errors.push(m.mode === "replacement"
    ? "The logins here have different user ids from the backup's, so the restore needs a mapping: run the preview with --draft-map <file>, check it, confirm it, and pass it with --map <file>."
    : `${m.of - m.same} of the backup's ${m.of} logins aren't in this project with the same id, so the restore needs a mapping: run the preview with --draft-map <file>, check it, confirm it, and pass it with --map <file>.`);
  // In place without a mapping, everyone stays who they are (ids with no login were already pointing at nobody).
  // While the mapping is missing or wrong, the counts use the draft's proposals so they still mean something.
  const draft = new Map(draftMap(backup, dest).users.filter((e) => e.new).map((e) => [e.old, e.new]));
  const resolve = (id) => (res && res.has(id) ? res.get(id) : m.mode === "in-place" && !map ? id : draft.get(id) ?? id);
  const tables = remap(backup, resolve);

  // Anything still holding an id that should have changed means an id is stored somewhere this tool doesn't know.
  const moved = new Set([...refs.keys()].filter((id) => resolve(id) !== id));
  const leftovers = [];
  const prov = { available: !!dest.provenance, keep: !!dest.provenance && m.mode === "replacement" };
  if (!errors.length && (map || m.mode === "in-place")) for (const t of [...RESTORE_TABLES, ...TRASH_TABLES, ...SNAP_TABLES, ...DECISION_TABLES, ...(prov.keep ? ["history", "archived_history"] : [])]) for (const row of tables[t] || []) eachString(row, "", (path, s) => { if (moved.has(s)) leftovers.push({ table: t, row: row.id, path }); });
  if (leftovers.length) errors.push(`${leftovers.length} user id${leftovers.length === 1 ? " is" : "s are"} stored where the restore doesn't know to map ${leftovers.length === 1 ? "it" : "them"} (${leftovers.slice(0, 5).map((l) => `${l.table} ${l.row} ${l.path}`).join("; ")}). Nothing can be restored until the restore knows that field.`);

  // Per table: add, change, unchanged, conflict (changed and newer here), only here.
  const rows = {}, conflicts = [], hereAt = {};
  const inTrashHere = trashIds(dest.tables), heldBack = [];   // a record in the trash here is never written back live
  const liveIds = { deals: new Set((dest.tables.deals || []).map((r) => r.id)), bankers: new Set((dest.tables.bankers || []).map((r) => r.id)) };
  const liveHere = (t, id) => liveIds[t].has(id), heldParent = [];
  const parentInTrash = (n) => { const d = n.doc || {};
    for (const [k, t] of [["dealId", "deals"], ["bankerId", "bankers"]]) if (d[k] != null && inTrashHere[t].has(String(d[k])) && !liveHere(t, String(d[k]))) return `${t.slice(0, -1)} ${d[k]}`;
    return null; };
  // a record the backup holds in its trash and that is live here (restored since) is never "only here": --remove-extra
  // would otherwise delete for good a record the backup still has
  const inTrashThen = trashIds(tables), trashedThen = [];
  for (const t of RESTORE_TABLES) {
    const fileRows = (tables[t] || []).filter((r) => !(t === "settings" && r.id === LOG_ID)).filter((r) => !(inTrashHere[t] && inTrashHere[t].has(r.id) && heldBack.push({ table: t, id: r.id })))
      // a note whose deal or banker is in the trash here (and not in the tracker here): the database refuses it (0012,
      // DD005), so it waits until that record is restored from the trash
      .filter((r) => !(t === "notes" && parentInTrash(r) && heldParent.push({ table: t, id: r.id, parent: parentInTrash(r) })));
    const here = new Map((dest.tables[t] || []).map((r) => [r.id, r]));
    hereAt[t] = new Map([...here].map(([id, r]) => [id, r.updated_at ?? null]));
    const add = [], change = [], same = [], conflict = [];
    for (const r of fileRows) {
      const h = here.get(r.id);
      if (!h) add.push(r);
      else if (sameJson(h.doc, r.doc)) same.push(r);
      else if (newer(h.updated_at, r.updated_at)) { conflict.push(r); conflicts.push({ table: t, id: r.id, here: h.updated_at, file: r.updated_at }); }
      else change.push(r);
    }
    const ids = new Set(fileRows.map((r) => r.id));
    const onlyHere = (dest.tables[t] || []).filter((r) => !ids.has(r.id) && !(t === "settings" && r.id === LOG_ID)
      && !(inTrashThen[t] && inTrashThen[t].has(r.id) && trashedThen.push({ table: t, id: r.id })));
    rows[t] = { inFile: fileRows.length, here: here.size - (here.has(LOG_ID) && t === "settings" ? 1 : 0), add, change, same, conflict, onlyHere, missing: !(t in dest.tables) };
    if (!(t in dest.tables) && fileRows.length) errors.push(`This project has no ${t} table yet: run the migrations first (README, recovery drill).`);
  }

  // People: who each login in the backup becomes; ids with no login in the backup either.
  const destById = new Map(dest.profiles.map((p) => [p.id, p]));
  const users = [...people.entries()].filter(([, p]) => p.source === "login").map(([id, p]) => {
    const proposed = !res && !destById.has(id) && draft.has(id);
    const to = res ? res.get(id) : destById.has(id) ? id : draft.get(id), n = to && to !== GONE ? destById.get(to) : null;
    return { old: id, username: p.username, role: p.role, to: to ?? null, proposed, toUsername: n?.username || "", toRole: n?.role || "", nameDiffers: !!n && n.display_name !== p.display_name, roleDiffers: !!n && n.role !== p.role };
  });
  for (const u of users) if (u.roleDiffers) warnings.push(`${u.username} is ${u.role} in the backup and ${u.toRole} here; the restore leaves roles as they are here.`);
  // What a person mapped to gone leaves empty, per place (their names stored on records are kept)
  const emptied = {};
  for (const [id, places] of refs) if (resolve(id) === GONE) for (const [pl, n] of Object.entries(places)) if (pl !== "profiles.id") emptied[pl] = (emptied[pl] || 0) + n;
  const unresolved = [...refs.entries()].filter(([id]) => !people.has(id) || people.get(id).source !== "login")
    .map(([id, places]) => ({ id, places, removed: people.get(id)?.username || "", to: res ? res.get(id) ?? null : null }));

  // Deal leads are free text matched to a login's name or username: say how many stop matching here.
  const destNames = new Set(dest.profiles.flatMap((p) => [norm(p.display_name), norm(p.username)]));
  const fileNames = new Set([...people.values()].flatMap((p) => [norm(p.display_name), norm(p.username)]));
  const leads = (backup.tables.deals || []).map((d) => norm(d.doc && d.doc.lead)).filter(Boolean);
  const leadsLost = leads.filter((l) => fileNames.has(l) && !destNames.has(l)).length;

  if (heldParent.length) warnings.push(`${heldParent.length} note${heldParent.length === 1 ? " isn't" : "s aren't"} written back because ${heldParent.length === 1 ? "its" : "their"} deal or banker is in the trash here (restore it from the trash, then run the restore again): ${heldParent.slice(0, 10).map((h) => `notes ${h.id} (${h.parent})`).join(", ")}${heldParent.length > 10 ? " and more" : ""}.`);
  if (heldBack.length) warnings.push(`${heldBack.length} record${heldBack.length === 1 ? " is" : "s are"} in the trash here, so ${heldBack.length === 1 ? "it isn't" : "they aren't"} written back into the tracker (restore ${heldBack.length === 1 ? "it" : "them"} from the trash instead): ${heldBack.slice(0, 10).map((h) => `${h.table} ${h.id}`).join(", ")}${heldBack.length > 10 ? " and more" : ""}.`);
  if (trashedThen.length) warnings.push(`${trashedThen.length} record${trashedThen.length === 1 ? " was" : "s were"} in the trash in the backup and ${trashedThen.length === 1 ? "is" : "are"} in the tracker here (restored since): left as ${trashedThen.length === 1 ? "it is" : "they are"}, and never removed by --remove-extra: ${trashedThen.slice(0, 10).map((h) => `${h.table} ${h.id}`).join(", ")}${trashedThen.length > 10 ? " and more" : ""}.`);
  const trash = trashPlan(tables, dest.tables, rows, errors, warnings);
  const snapshots = snapshotPlan(tables, dest.tables, errors, warnings);
  const decisions = decisionPlan(tables, dest.tables, rows, trash, errors, warnings, { acceptDecisionMismatch });

  // History to bring back (replacement project with 0010 only): each row once, by the project it was first recorded in.
  const source = backup.projectHost || hostOf(backup.project) || "unknown project";
  // a record in the trash here (or put there by this restore) gets no history in the tracker
  const trashedHere = new Set([...heldBack.map((h) => `${h.table} ${h.id}`), ...(dest.tables.archives || []).filter((e) => !e.restored_at).map((e) => `${e.kind}s ${e.record_id}`), ...trash.add.filter((e) => !e.restored_at).map((e) => `${e.kind}s ${e.record_id}`)]);
  const histHere = new Set((dest.tables.history || []).filter((h) => h.restored_source).map((h) => `${h.restored_source} ${h.restored_id}`));
  const historyAdd = prov.keep ? (tables.history || []).map((h) => ({ tbl: h.tbl, record_id: h.record_id, op: h.op, changes: h.changes, changed_at: h.changed_at, changed_by: h.changed_by ?? null,
    restored_source: h.restored_source || "", source_id: h.restored_id ?? h.id })).filter((h) => !histHere.has(`${h.restored_source || source} ${h.source_id}`) && !trashedHere.has(`${h.tbl} ${h.record_id}`)) : [];
  // The trash (0012): history of the trash entries this restore writes back goes back into the trash with them, marked.
  const trashHist = prov.keep ? trashHistoryAdd(tables, dest.tables, trash, source) : [];

  return { mode: m, source: { file, takenAt: backup.createdAt || "", contents: backup.contents || 1, host: backup.projectHost || hostOf(backup.project) }, provenance: { ...prov, source }, historyAdd, trashHist,
    destHost, rows, conflicts, hereAt, emptied, users, unresolved, unknown, leftovers, leadsLost, errors, warnings, tables, resolve, trash, snapshots, decisions, heldBack, heldParent, trashedThen,
    profiles: { inFile: (backup.tables.profiles || []).length, here: dest.profiles.length },
    history: { inFile: (backup.tables.history || []).length, here: dest.tables.history ? dest.tables.history.length : null } };
}

/** One plain line: whether this restore keeps each record's original last-saved time and person, and the history. */
export function provenanceLine(p) {
  if (p.provenance.keep) return "History and original stamps: each record keeps its original last-saved time and person (mapped), and the change history is brought back, marked as restored.";
  if (p.mode.mode === "replacement") return `History and original stamps: not restored until you run ${PROVENANCE_MIGRATION} in this project's SQL editor; without it, records are stamped with the time of the restore and the history stays in the file.`;
  return "History and original stamps: a restore into the same project stamps what it writes with the time of the restore and keeps this project's own history (original stamps are kept only when recovering into a replacement project).";
}
const pad = (s, n) => String(s).padEnd(n), lpad = (s, n) => String(s).padStart(n);
const placeWords = (places) => Object.entries(places).map(([p, n]) => `${p} ${n}`).join(", ") || "only as a login";

/** The plan in words. Counts, ids, usernames and roles only: never a codename, name, figure or note. */
export function preview(p) {
  const L = [], sentence = {
    "in-place": `This looks like an in-place restore: all ${p.mode.of} logins in the backup are in this project with the same ids, so everyone stays who they are.`,
    replacement: `This looks like a recovery into a replacement project: none of the backup's ${p.mode.of} logins are here with the same id, so every user id must be mapped to a login here.`,
    mixed: `This looks like a restore into the same project after logins changed: ${p.mode.same} of the backup's ${p.mode.of} logins are here with the same id, so the others must be mapped.`,
  }[p.mode.mode];
  L.push(sentence, "");
  L.push(`Backup file    ${p.source.file || "(unnamed)"}`);
  L.push(`  taken        ${p.source.takenAt ? p.source.takenAt.replace("T", " ").slice(0, 16) + " UTC" : "not recorded"}`);
  L.push(`  format       file v1, contents v${p.source.contents}${p.source.contents < 2 ? " (made before login lists were recorded)" : ""}`);
  L.push(`  from         ${p.source.host || "not recorded"}`);
  L.push(`Restoring to   ${p.destHost || "(unknown)"}${p.source.host && p.source.host === p.destHost ? " (the same project)" : ""}`, "");
  L.push(`${pad("Records", 12)}${lpad("in file", 9)}${lpad("here", 7)}${lpad("to add", 8)}${lpad("to change", 11)}${lpad("unchanged", 11)}${lpad("only here", 11)}`);
  for (const t of RESTORE_TABLES) { const r = p.rows[t]; L.push(`  ${pad(t, 10)}${lpad(r.inFile, 9)}${lpad(r.missing ? "none" : r.here, 7)}${lpad(r.add.length, 8)}${lpad(r.change.length + r.conflict.length, 11)}${lpad(r.same.length, 11)}${lpad(r.onlyHere.length, 11)}`); }
  L.push(`  ${pad("profiles", 10)}${lpad(p.profiles.inFile, 9)}${lpad(p.profiles.here, 7)}   logins: never written by a restore (see Users)`);
  L.push(`  ${pad("history", 10)}${lpad(p.history.inFile, 9)}${lpad(p.history.here == null ? "none" : p.history.here, 7)}   change history: ${p.provenance.keep ? `${p.historyAdd.length} to bring back, marked as restored` : "kept in the file, not written back"}`);
  if (p.trash && p.trash.inFile) L.push(`  ${pad("trash", 10)}${lpad(p.trash.inFile, 9)}${lpad(p.trash.here == null ? "none" : p.trash.here, 7)}${lpad(p.trash.add.length, 8)}${lpad(0, 11)}${lpad(p.trash.same.length, 11)}   entries: written back into the trash, never the tracker${p.trash.skipped.length ? `; ${p.trash.skipped.length} left out (see notes)` : ""}`);
  if (p.snapshots) for (const t of SNAP_TABLES) { const q = p.snapshots[t]; if (q && q.inFile) L.push(`  ${pad(t, 10)}${lpad(q.inFile, 9)}${lpad(q.here == null ? "none" : q.here, 7)}${lpad(q.add.length, 8)}${lpad(0, 11)}${lpad(q.same.length, 11)}   ${SNAP_WORDS[t]}: only missing ones are added; nothing saved is ever changed`); }
  if (p.decisions && p.decisions.inFile) L.push(`  ${pad("decisions", 10)}${lpad(p.decisions.inFile, 9)}${lpad(p.decisions.here == null ? "none" : p.decisions.here, 7)}${lpad(p.decisions.add.decisions.length + p.decisions.add.archived_decisions.length, 8)}${lpad(0, 11)}${lpad(p.decisions.same, 11)}   requests: missing ones added with their timelines (${p.decisions.add.decision_events.length + p.decisions.add.archived_decision_events.length} events); none changed`);
  L.push(provenanceLine(p));
  L.push("Rows only here are left as they are" + (Object.values(p.rows).some((r) => r.onlyHere.length) ? " (add --remove-extra to remove deals, bankers and notes that aren't in the backup)." : "."), "");
  L.push(p.conflicts.length ? `Conflicts: ${p.conflicts.length} record${p.conflicts.length === 1 ? " was" : "s were"} saved here after the backup was taken and differ${p.conflicts.length === 1 ? "s" : ""} from it:` : "Conflicts: none (nothing here is newer than the backup and different).");
  for (const c of p.conflicts.slice(0, 30)) L.push(`  ${c.table} ${c.id}: here ${String(c.here).slice(0, 16)}, backup ${String(c.file).slice(0, 16)}`);
  if (p.conflicts.length > 30) L.push(`  and ${p.conflicts.length - 30} more`);
  if (p.conflicts.length) L.push("  A restore stops on these unless you add --keep-newer (leave them) or --overwrite-newer (use the backup's).");
  L.push("", "Users in the backup:");
  for (const u of p.users) L.push(`  ${short(u.old)}  ${pad(u.username, 12)} ${pad(u.role, 8)} -> ${u.to === GONE ? "gone (no login here; names kept)" : u.to ? `${short(u.to)} ${u.toUsername} (${u.toRole})${u.roleDiffers ? " ROLE DIFFERS" : ""}${u.nameDiffers ? "; name differs here" : ""}${u.proposed ? " (proposed: confirm it in a mapping)" : ""}` : "NO MATCH YET"}`);
  const noMatch = p.users.filter((u) => !u.to);
  L.push(noMatch.length ? `  ${noMatch.length} login${noMatch.length === 1 ? " has" : "s have"} no match here.` : p.users.some((u) => u.proposed) ? "  Every login has a proposed match: confirm them in a mapping." : "  Every login has a match.");
  L.push("", p.unresolved.length ? `User ids that aren't a login in the backup (removed before it was taken): ${p.unresolved.length}` : "User ids that aren't a login in the backup: none");
  for (const u of p.unresolved) L.push(`  ${short(u.id)}${u.removed ? ` (was ${u.removed})` : ""}: ${placeWords(u.places)}${u.to ? ` -> ${u.to === GONE ? "gone" : short(u.to)}` : ""}`);
  if (p.emptied && Object.keys(p.emptied).length) L.push("", `Emptied for people mapped to gone (no login here; the names stored on records are kept): ${placeWords(p.emptied)}.`);
  if (p.unknown.length) { L.push("", `Id-like values in fields the restore doesn't treat as people: ${p.unknown.length} (left as they are)`); for (const u of p.unknown.slice(0, 10)) L.push(`  ${u.table} ${u.row} ${u.path}`); }
  if (p.leadsLost) L.push("", `Deal leads: ${p.leadsLost} deal${p.leadsLost === 1 ? "'s lead names" : "s' leads name"} a login by a name no login here has; the Team page lists ${p.leadsLost === 1 ? "it" : "them"} under other people until the logins' names match.`);
  for (const w of p.warnings) L.push(`Note: ${w}`);
  L.push("");
  if (p.errors.length) { L.push("Before it can restore:"); for (const e of p.errors) L.push(`  - ${e}`); }
  else L.push("Ready to restore.");
  return L.join("\n");
}

/**
 * Writes the plan. Order: the restore's own record ("started": restore_runs with migration 0010, else settings row
 * restore_log), then bankers, deals, notes, settings (records other records point at come first), 500 rows a
 * request; then, into a replacement project with 0010, the history (each row once); deletions only with removeExtra
 * and only after every write succeeded; then the record is marked finished. A request applies whole or not at all,
 * so if anything fails, everything before it is complete and the same command can be run again (finished rows read
 * as unchanged, history rows already brought back are skipped). Throws a RestoreStopped error saying where it
 * stopped. Profiles are never written; the history only as described.
 */
export class RestoreStopped extends Error {}
export async function apply(sb, p, { keepNewer = false, overwriteNewer = false, removeExtra = false, operator = "", now = () => new Date(), say = () => {} } = {}) {
  if (p.errors.length) throw new RestoreStopped("Nothing was written: " + p.errors.join(" "));
  if (p.conflicts.length && !keepNewer && !overwriteNewer) throw new RestoreStopped(`Nothing was written: ${p.conflicts.length} record${p.conflicts.length === 1 ? " is" : "s are"} newer here than in the backup. Run again with --keep-newer or --overwrite-newer.`);
  const done = {}, removed = {}, startedAt = now().toISOString(), run = p.provenance?.available ? randomUUID() : null;
  const entry = { at: startedAt, status: "started", operator: String(operator || "").slice(0, 80), mode: p.mode.mode, backupTakenAt: p.source.takenAt, file: p.source.file, from: p.source.host, contents: p.source.contents };
  const log = async (patch) => {
    const { data, error } = await sb.from("settings").select("doc").eq("id", LOG_ID).maybeSingle();
    if (error) throw new Error(error.message);
    const doc = data?.doc && typeof data.doc === "object" ? data.doc : {};
    const entries = (Array.isArray(doc.entries) ? doc.entries : []).filter((e) => e.at !== startedAt);
    const r = await sb.from("settings").upsert({ id: LOG_ID, doc: { ...doc, entries: [{ ...entry, ...patch }, ...entries].slice(0, LOG_MAX) } }, { onConflict: "id" });
    if (r.error) throw new Error(r.error.message);
  };
  const step = async (what, fn) => {
    let r;
    try { r = await fn(); } catch (e) { r = { error: e }; }
    if (r && r.error) throw new RestoreStopped(`Stopped while ${what}: ${String(r.error.message || r.error).replace(/[.\s]+$/, "")}. ${summary(done, removed)} Nothing was deleted${Object.keys(removed).length ? " except the removals listed" : ""}. Fix the cause and run the same command again: rows already restored will show as unchanged.`);
  };
  // With 0010 the restore is recorded in restore_runs (written only by the database's restore functions); before it,
  // in settings row restore_log.
  if (run) await step("recording the restore in restore_runs", () => sb.rpc("restore_begin", { p_run: run, p_info: entry }));
  else if (p.rows.settings && !p.rows.settings.missing) await step("recording the restore in settings row restore_log", () => log({}).then(() => ({})));
  for (const t of RESTORE_TABLES) {
    const r = p.rows[t], todo = [...r.add, ...r.change, ...(overwriteNewer ? r.conflict : [])];
    if (!todo.length) continue;
    done[t] = 0;
    for (let i = 0; i < todo.length; i += BATCH) {
      const batch = todo.slice(i, i + BATCH).map((x) => ({ id: x.id, doc: x.doc, created_at: x.created_at || new Date(Number(x.doc && x.doc.createdAt) || Date.now()).toISOString() }));
      const keep = () => sb.rpc("restore_rows", { p_run: run, p_table: t, p_rows: batch.map((x, j) => { const o = todo[i + j]; return { ...x, updated_at: o.updated_at || null, updated_by: o.updated_by || null }; }) });
      await step(`writing ${t} ${i + 1} to ${i + batch.length} of ${todo.length}`, () => (p.provenance?.keep ? keep() : sb.from(t).upsert(batch, { onConflict: "id" })));
      done[t] += batch.length;
      say(`  ${t}: ${done[t]} of ${todo.length}`);
    }
  }
  const hist = p.historyAdd || [];
  for (let i = 0; i < hist.length; i += BATCH) {
    const part = hist.slice(i, i + BATCH);
    await step(`bringing back history ${i + 1} to ${i + part.length} of ${hist.length}`, () => sb.rpc("restore_history", { p_run: run, p_source: p.provenance.source, p_rows: part }));
    done.history = (done.history || 0) + part.length;
    say(`  history: ${done.history} of ${hist.length}`);
  }
  // The trash (0012): entries first, then their rows, each whole entry or not at all; never into the live tables.
  // The archived tables have no stamping trigger, so the rows keep their own stamps in either kind of restore.
  if (p.trash && p.trash.add.length) for (const t of TRASH_TABLES) {
    const todo = p.trash.rows[t] || [];
    if (!todo.length) continue;
    done[t] = 0;
    for (let i = 0; i < todo.length; i += BATCH) {
      const batch = todo.slice(i, i + BATCH);
      await step(`writing the trash (${t}) ${i + 1} to ${i + batch.length} of ${todo.length}`, () => sb.from(t).upsert(batch, { onConflict: "id" }));
      done[t] += batch.length;
      say(`  ${t}: ${done[t]} of ${todo.length}`);
    }
  }
  // Weekly pipeline snapshots, their withdrawals and the weekly schedule (0013): never changed once saved, so only the
  // rows missing here are inserted, with their own times and (mapped) people; snapshots before the withdrawals that name
  // them. The service key may insert; nobody may update. A row that appeared here between the preview and this write
  // (a page left open saving the week) is left as it is: the batch is written again one row at a time, skipping it.
  if (p.snapshots) for (const t of SNAP_TABLES) {
    const todo = (p.snapshots[t] && p.snapshots[t].add) || [], key = SNAP_KEY[t];
    for (let i = 0; i < todo.length; i += BATCH) {
      const batch = todo.slice(i, i + BATCH);
      let r; try { r = await sb.from(t).insert(batch); } catch (e) { r = { error: e }; }
      if (r && r.error && String(r.error.code) === "23505") {
        for (const x of batch) await step(`adding ${t} ${x[key]}`, async () => { const one = await sb.from(t).insert([x]); return one.error && String(one.error.code) === "23505" ? {} : one; });
      } else await step(`adding ${t} ${i + 1} to ${i + batch.length} of ${todo.length}`, () => r);
      done[t] = (done[t] || 0) + batch.length;
      say(`  ${t}: ${done[t]} of ${todo.length}`);
    }
  }
  const th = p.trashHist || [];
  for (let i = 0; i < th.length; i += BATCH) {
    const part = th.slice(i, i + BATCH);
    await step(`bringing back the history of records in the trash ${i + 1} to ${i + part.length} of ${th.length}`, () => sb.rpc("restore_trash_history", { p_run: run, p_source: p.provenance.source, p_rows: part }));
    done.archived_history = (done.archived_history || 0) + part.length;
  }
  // The decision queue (0014): the live requests and their timelines, then those of deals in the trash (after the
  // trash entries above). Only rows that are missing are added; restore_decisions() never changes one.
  if (p.decisions) for (const t of DECISION_TABLES) {
    const todo = p.decisions.add[t] || [];
    for (let i = 0; i < todo.length; i += BATCH) {
      const part = todo.slice(i, i + BATCH);
      await step(`writing ${t} ${i + 1} to ${i + part.length} of ${todo.length}`, () => run ? sb.rpc("restore_decisions", { p_run: run, p_table: t, p_rows: part }) : Promise.resolve({ error: { message: "decision requests are written inside a restore run, which needs migration 0010" } }));
      done[t] = (done[t] || 0) + part.length;
      say(`  ${t}: ${done[t]} of ${todo.length}`);
    }
  }
  if (removeExtra) for (const t of ["notes", "deals", "bankers"]) {
    const ids = p.rows[t].onlyHere.map((x) => x.id);
    for (let i = 0; i < ids.length; i += DEL_BATCH) {
      const part = ids.slice(i, i + DEL_BATCH);
      await step(`removing ${t} that aren't in the backup (${i + 1} to ${i + part.length} of ${ids.length})`, () => sb.from(t).delete().in("id", part));
      removed[t] = (removed[t] || 0) + part.length;
    }
  }
  if (run) await step("marking the restore finished in restore_runs", () => sb.rpc("restore_finish", { p_run: run, p_result: { written: done, removed } }));
  else if (p.rows.settings && !p.rows.settings.missing) await step("marking the restore finished in settings row restore_log", () => log({ status: "finished", finishedAt: now().toISOString(), written: done, removed }).then(() => ({})));
  return { done, removed };
}
function summary(done, removed) {
  const w = Object.entries(done).map(([t, n]) => `${t} ${n}`).join(", ");
  return w ? `Already written: ${w}${Object.keys(removed).length ? `; removed: ${Object.entries(removed).map(([t, n]) => `${t} ${n}`).join(", ")}` : ""}.` : "Nothing had been written yet.";
}

/**
 * What changed here between two plans of the same backup (the one the operator approved and one made just now), as
 * far as it changes what the restore would write or delete: [{table, id, why}]. A record counts when the plan would
 * now treat it differently (added, now newer than the backup, gone) or when a record the restore writes was saved
 * again here since. With removeExtra, a record that appeared or went among those only here counts too (it would be
 * removed unseen, or not at all). The trash: an entry that would now be written back, or not, counts.
 */
export function planChanges(was, now, { removeExtra = false } = {}) {
  const out = [];
  const classes = (p, t) => {
    const m = new Map(), r = p.rows[t];
    for (const k of ["add", "change", "same", "conflict", ...(removeExtra ? ["onlyHere"] : [])]) for (const x of r[k]) m.set(x.id, k);
    return m;
  };
  for (const t of RESTORE_TABLES) {
    const a = classes(was, t), b = classes(now, t);
    for (const id of new Set([...a.keys(), ...b.keys()])) {
      const x = a.get(id), y = b.get(id), atWas = was.hereAt?.[t]?.get(id), atNow = now.hereAt?.[t]?.get(id);
      let why = null;
      if (x === y) { if (x !== "same" && (atWas ?? null) !== (atNow ?? null)) why = "saved here again since the preview"; }
      else if (y === undefined) why = "removed here since the preview";
      else if (x === "add" || x === undefined) why = y === "onlyHere" ? "added here since the preview, not in the backup" : "added here since the preview";
      else if (y === "add") why = "removed here since the preview";
      else if (y === "conflict") why = "saved here since the preview, now newer than the backup";
      else why = "saved here since the preview";
      if (why) out.push({ table: t, id, why });
    }
  }
  const entries = (p) => new Set((p.trash?.add || []).map((e) => e.id));
  const ta = entries(was), tb = entries(now);
  for (const id of new Set([...ta, ...tb])) if (ta.has(id) !== tb.has(id)) out.push({ table: "trash", id, why: tb.has(id) ? "now to be written back into the trash" : "no longer written back into the trash (it moved here since the preview)" });
  const dc = (p) => new Set(DECISION_TABLES.flatMap((t) => (p.decisions?.add?.[t] || []).map((r) => `${t} ${r.id}`)));
  const da = dc(was), db = dc(now);
  for (const k of new Set([...da, ...db])) if (da.has(k) !== db.has(k)) { const [table, id] = k.split(" "); out.push({ table, id, why: db.has(k) ? "now to be added (it went missing here since the preview)" : "no longer to be added (it appeared or moved here since the preview)" }); }
  const held = (p) => new Set((p.heldBack || []).map((h) => `${h.table} ${h.id}`));
  const ha = held(was), hb = held(now);
  for (const k of new Set([...ha, ...hb])) if (ha.has(k) !== hb.has(k)) { const [table, id] = k.split(" "); out.push({ table, id, why: hb.has(k) ? "moved to the trash here since the preview" : "restored from the trash here since the preview" }); }
  return out;
}

/**
 * Just before writing, after the operator confirmed: read the project again and plan again. If anything changed here
 * since the preview in a way that changes what the restore would write or delete (planChanges), stop without writing
 * anything and say which records. Otherwise return the fresh plan, to apply at once. A save made in the seconds
 * between this read and the writes can still be overwritten (README, section 10).
 */
export async function recheck(sb, backup, approved, planOpts = {}, { removeExtra = false } = {}) {
  const dest = await readDestination(sb, dump);
  const now = plan(backup, dest, planOpts);
  const changed = planChanges(approved, now, { removeExtra });
  if (changed.length) {
    const n = changed.length;
    throw new RestoreStopped(`Nothing was written: ${n} record${n === 1 ? "" : "s"} changed here after the preview, so the plan you approved no longer holds: ${changed.slice(0, 20).map((c) => `${c.table} ${c.id} (${c.why})`).join(", ")}${n > 20 ? `, and ${n - 20} more` : ""}. Run the same command again to see the new preview.`);
  }
  return now;
}

/** Whether 0010's restore functions are there. Its table restore_runs alone doesn't say: 0010's rollback keeps the table
    (one of the marks that tell restored rows apart) and drops the functions. Asks restore_finish to finish a run that
    doesn't exist: with 0010 it refuses (no started restore) and changes nothing; without it, "function not found". */
export async function restoreFunctions(sb) {
  const { error } = await sb.rpc("restore_finish", { p_run: "00000000-0000-4000-8000-000000000000", p_result: {} });
  if (!error) return true;
  if (error.code === "PGRST202" || error.code === "42883" || /could not find the function/i.test(error.message || "")) return false;
  if (error.code) return true;                     // the function answered (no such restore): it is there
  throw new Error(error.message || "no answer");   // no answer at all (a dropped connection): stop, as any other read
}

/** Reads what a preview needs from the destination: logins and every table (read only). */
export async function readDestination(sb, dump) {
  const { tables } = await dump(sb, [...RESTORE_TABLES, "profiles", "history", "restore_runs", ...TRASH_TABLES, "archived_history", ...SNAP_TABLES, ...DECISION_TABLES]);
  return { profiles: tables.profiles || [], tables, provenance: "restore_runs" in tables && (await restoreFunctions(sb)) };
}

/* ---------- the trash (migration 0012) ----------
   A backup taken with records in the trash restores them into the trash, never into the live tracker: the archived
   rows are their own tables in the file and are written back to those tables. Whole entries only: an entry is left
   out (and said) when it is already here, when any of its records is in the tracker here or about to be written there
   by this restore (it was restored after the backup), or when its record is in the trash here under another entry.
   Restored entries in the file are written back as the record of what happened (they hold no rows). A project
   without the trash tables can't take entries that are still open: that stops the restore rather than lose them. */
function trashIds(t) {
  const out = {};
  for (const [live, arch] of [["deals", "archived_deals"], ["bankers", "archived_bankers"], ["notes", "archived_notes"]]) out[live] = new Set((t[arch] || []).map((r) => r.id));
  return out;
}
/** Replacement project with 0010: the history of the trash entries written back, as rows for restore_trash_history. */
function trashHistoryAdd(tables, here, trash, source) {
  // the entries this run writes, and open entries already here from an earlier run that stopped before their history
  // was written (rows already brought back are recognised by their marks and skipped)
  const openHere = new Set((here.archives || []).filter((e) => !e.restored_at).map((e) => e.id));
  const ids = new Set([...trash.add.filter((e) => !e.restored_at).map((e) => e.id), ...trash.same.filter((e) => !e.restored_at && openHere.has(e.id)).map((e) => e.id)]);
  const seen = new Set([...(here.history || []), ...(here.archived_history || [])].filter((h) => h.restored_source).map((h) => `${h.restored_source} ${h.restored_id}`));
  return (tables.archived_history || []).filter((h) => ids.has(h.archive_id)).map((h) => ({ archive_id: h.archive_id, tbl: h.tbl, record_id: h.record_id, op: h.op, changes: h.changes, changed_at: h.changed_at,
    changed_by: h.changed_by ?? null, restored_source: h.restored_source || "", source_id: h.restored_id ?? h.id })).filter((h) => !seen.has(`${h.restored_source || source} ${h.source_id}`));
}
function trashPlan(tables, here, rows, errors, warnings) {
  const entries = tables.archives || [], have = new Map((here.archives || []).map((e) => [e.id, e]));
  const out = { inFile: entries.length, here: here.archives ? here.archives.length : null, add: [], same: [], skipped: [], rows: Object.fromEntries(TRASH_TABLES.map((t) => [t, []])) };
  if (!entries.length) return out;
  if (!("archives" in here)) {
    if (entries.some((e) => !e.restored_at)) errors.push("The backup has records in the trash, and this project has no trash yet: run supabase/migrations/0012_archive.sql first (README, recovery drill).");
    return out;
  }
  const liveAfter = {};
  for (const t of ["deals", "bankers", "notes"]) {
    liveAfter[t] = new Set((here[t] || []).map((r) => r.id));
    for (const r of [...(rows[t]?.add || []), ...(rows[t]?.change || []), ...(rows[t]?.conflict || [])]) liveAfter[t].add(r.id);
  }
  const openHere = new Set((here.archives || []).filter((e) => !e.restored_at).map((e) => e.kind + ":" + e.record_id));
  const byEntry = (t) => { const m = new Map(); for (const r of tables[t] || []) { if (!m.has(r.archive_id)) m.set(r.archive_id, []); m.get(r.archive_id).push(r); } return m; };
  const parts = { archived_bankers: byEntry("archived_bankers"), archived_deals: byEntry("archived_deals"), archived_notes: byEntry("archived_notes") };
  const live = { archived_bankers: "bankers", archived_deals: "deals", archived_notes: "notes" };
  for (const e of entries) {
    if (have.has(e.id)) { out.same.push(e); continue; }
    const mine = Object.fromEntries(Object.keys(parts).map((t) => [t, parts[t].get(e.id) || []]));
    const clash = Object.entries(mine).flatMap(([t, rs]) => rs.filter((r) => liveAfter[live[t]].has(r.id)).map((r) => `${live[t]} ${r.id}`));
    const why = !e.restored_at && openHere.has(e.kind + ":" + e.record_id) ? "it is in the trash here already" : clash.length ? `it is in the tracker here (${clash.slice(0, 3).join(", ")}${clash.length > 3 ? " and more" : ""}), restored after the backup` : "";
    if (why) { out.skipped.push({ id: e.id, why }); continue; }
    out.add.push(e);
    out.rows.archives.push(e);
    for (const t of Object.keys(parts)) out.rows[t].push(...mine[t]);
  }
  for (const s of out.skipped) warnings.push(`Trash entry ${s.id} isn't written back: ${s.why}.`);
  return out;
}

/* ---------- the decision queue (migration 0014) ----------
   Requests and timelines are added back only where they are missing: a request already here keeps its state (said when
   it differs from the backup's), its timeline only grows. A live request comes back only when its deal is in the tracker
   after this restore (never one whose deal is in the trash here); a trashed deal's requests go back into the trash with
   the trash entries this restore writes. A project without 0014 can't take a backup that holds any: that stops the
   restore rather than lose them. */
/* What a request's status should be after its own timeline: the last event that sets a status. null: none does. */
export function decisionStatusOf(events) {
  const SET = { requested: "open", decided: "decided", reopened: "reopened", superseded: "superseded", withdrawn: "withdrawn" };
  const es = [...events].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)) || String(a.id).localeCompare(String(b.id)));
  let st = null; for (const e of es) if (SET[e.kind]) st = SET[e.kind];
  return st;
}
function decisionPlan(tables, here, rows, trash, errors, warnings, { acceptDecisionMismatch = false } = {}) {
  const add = Object.fromEntries(DECISION_TABLES.map((t) => [t, []]));
  const out = { inFile: (tables.decisions || []).length + (tables.archived_decisions || []).length, here: null, add, same: 0, differ: [], skipped: [], mismatch: [] };
  // Only rows here: --remove-extra deletes a deal for good (the service key), and its requests stay in the database,
  // hidden (no login reads a request whose deal isn't in the tracker); a later backup still holds them. Said either way.
  const extraDeals = new Set((rows.deals?.onlyHere || []).map((r) => r.id));
  const extraReqs = (here.decisions || []).filter((r) => extraDeals.has(r.deal_id));
  if (extraReqs.length) warnings.push(`${extraReqs.length} decision request${extraReqs.length === 1 ? " is" : "s are"} on ${extraReqs.length === 1 ? "a deal" : "deals"} only here: with --remove-extra the deal${extraReqs.length === 1 ? " goes" : "s go"} for good and ${extraReqs.length === 1 ? "its request stays" : "their requests stay"} in the database, hidden (decision requests are never deleted): ${extraReqs.slice(0, 5).map((r) => r.id).join(", ")}${extraReqs.length > 5 ? " and more" : ""}.`);
  if (!out.inFile) return out;
  if (!("decisions" in here)) { errors.push("The backup has decision requests, and this project has no decision queue yet: run supabase/migrations/0014_decisions.sql first (README, recovery drill)."); return out; }
  out.here = (here.decisions || []).length;
  // A request whose status disagrees with its own timeline: a backup taken across a change, or a file edited by hand.
  for (const [t, et] of [["decisions", "decision_events"], ["archived_decisions", "archived_decision_events"]]) {
    const by = new Map(); for (const e of tables[et] || []) { if (!by.has(e.decision_id)) by.set(e.decision_id, []); by.get(e.decision_id).push(e); }
    for (const d of tables[t] || []) { const st = decisionStatusOf(by.get(d.id) || []); if (st && st !== d.status) out.mismatch.push({ id: d.id, status: d.status, timeline: st }); }
  }
  if (out.mismatch.length) {
    const say = `${out.mismatch.length} decision request${out.mismatch.length === 1 ? "'s status disagrees" : "s' statuses disagree"} with ${out.mismatch.length === 1 ? "its" : "their"} own timeline in the backup (it may have been taken while someone recorded a decision): ${out.mismatch.slice(0, 5).map((m) => `${m.id} (${m.status}, the timeline says ${m.timeline})`).join(", ")}${out.mismatch.length > 5 ? " and more" : ""}.`;
    if (acceptDecisionMismatch) warnings.push(say + " Restored as the backup holds them (--accept-decision-mismatch).");
    else errors.push(say + " Take a new backup, or run again with --accept-decision-mismatch to restore them as they are.");
  }
  const hereD = new Map((here.decisions || []).map((r) => [r.id, r])), hereE = new Set((here.decision_events || []).map((r) => r.id));
  const hereAD = new Set((here.archived_decisions || []).map((r) => r.id)), hereAE = new Set((here.archived_decision_events || []).map((r) => r.id));
  const dealsAfter = new Set([...(here.deals || []).map((r) => r.id), ...(rows.deals?.add || []).map((r) => r.id)]);
  const live = new Set();
  for (const d of tables.decisions || []) {
    const h = hereD.get(d.id);
    if (h) { live.add(d.id); if (h.status === d.status && sameJson(h.doc, d.doc)) out.same++; else out.differ.push(d.id); continue; }
    if (hereAD.has(d.id)) { out.skipped.push({ id: d.id, why: "it is in the trash here, with its deal" }); continue; }
    if (!dealsAfter.has(d.deal_id)) { out.skipped.push({ id: d.id, why: `its deal (${d.deal_id}) isn't in the tracker here` }); continue; }
    add.decisions.push(d); live.add(d.id);
  }
  add.decision_events = (tables.decision_events || []).filter((e) => !hereE.has(e.id) && live.has(e.decision_id));
  // The trash: every deal entry still open in the backup that is open here too after this restore, whether this restore
  // writes the entry or it is here already (written by an earlier run that stopped, say).
  const openHere = new Map((here.archives || []).filter((e) => !e.restored_at).map((e) => [e.id, e]));
  const entries = new Set([...(trash.add || []).filter((e) => !e.restored_at && e.kind === "deal").map((e) => e.id),
    ...(tables.archives || []).filter((e) => !e.restored_at && e.kind === "deal" && openHere.has(e.id) && openHere.get(e.id).record_id === e.record_id).map((e) => e.id)]);
  if ("archived_decisions" in here) {
    for (const r of tables.archived_decisions || []) {
      if (hereAD.has(r.id)) continue;
      if (hereD.has(r.id)) { out.skipped.push({ id: r.id, why: "it is in the tracker here (restored since)" }); continue; }
      if (!entries.has(r.archive_id)) { out.skipped.push({ id: r.id, why: `its deal's trash entry (${r.archive_id}) isn't open here` }); continue; }
      add.archived_decisions.push(r);
    }
    const ids = new Set([...add.archived_decisions.map((r) => r.id), ...hereAD]);
    add.archived_decision_events = (tables.archived_decision_events || []).filter((r) => entries.has(r.archive_id) && !hereAE.has(r.id) && ids.has(r.decision_id));
  }
  if (out.differ.length) warnings.push(`${out.differ.length} decision request${out.differ.length === 1 ? " is" : "s are"} here already and differ${out.differ.length === 1 ? "s" : ""} from the backup: left as ${out.differ.length === 1 ? "it is" : "they are"} here (a request's timeline only grows; missing events are added): ${out.differ.slice(0, 10).join(", ")}${out.differ.length > 10 ? " and more" : ""}.`);
  if (out.skipped.length) warnings.push(`${out.skipped.length} decision request${out.skipped.length === 1 ? " isn't" : "s aren't"} written back: ${out.skipped.slice(0, 5).map((x) => `${x.id} (${x.why})`).join(", ")}${out.skipped.length > 5 ? " and more" : ""}.`);
  return out;
}

/* ---------- weekly pipeline snapshots (migration 0013) ----------
   Immutable: a snapshot in the backup that isn't here is added as it was (its own created_at, created_by mapped); one
   that is here already is left alone, and if it differs from the backup's copy that is said, never overwritten. A
   project without the snapshots table can't take them: that stops the restore rather than lose them. */
export const SNAP_TABLES = ["snapshots", "snapshot_withdrawals", "snapshot_schedules"];
const SNAP_KEY = { snapshots: "id", snapshot_withdrawals: "id", snapshot_schedules: "id" };
// how a row in the backup is matched with one here: a snapshot by its id; a withdrawal by the snapshot it withdraws (one
// per snapshot, its own id is random, so the same snapshot withdrawn in both projects is one withdrawal, never two); a
// weekly cutoff by its id
const SNAP_MATCH = { snapshots: "id", snapshot_withdrawals: "snapshot_id", snapshot_schedules: "id" };
const SNAP_WORDS = { snapshots: "weekly snapshots", snapshot_withdrawals: "withdrawals", snapshot_schedules: "weekly cutoffs" };
function snapshotPlan(tables, here, errors, warnings) {
  const out = {};
  for (const t of SNAP_TABLES) {
    const file = tables[t] || [], key = SNAP_MATCH[t];
    const q = out[t] = { inFile: file.length, here: here[t] ? here[t].length : null, add: [], same: [], differ: [] };
    if (!file.length) continue;
    if (!(t in here)) { errors.push(`The backup has ${SNAP_WORDS[t]}, and this project has no ${t} table yet: run supabase/migrations/0013_snapshots.sql first (README, recovery drill).`); continue; }
    const have = new Map(here[t].map((r) => [r[key], r]));
    const body = (r) => { const o = { ...r }; if (key !== "id") delete o.id; delete o.created_by; delete o.withdrawn_by; delete o.set_by; return o; };   // people may be mapped
    for (const r of file) { const h = have.get(r[key]); if (!h) q.add.push(r); else if (sameJson(body(h), body(r))) q.same.push(r); else q.differ.push(r); }
    if (q.differ.length) warnings.push(`${q.differ.length} of the ${SNAP_WORDS[t]} here ${q.differ.length === 1 ? "differs" : "differ"} from the backup's copy ${key === "id" ? "with the same id" : "for the same snapshot"}; nothing saved there is ever changed, so ${q.differ.length === 1 ? "it is" : "they are"} kept: ${q.differ.slice(0, 10).map((r) => r[key]).join(", ")}.`);
  }
  // a withdrawal names its snapshot: one whose snapshot is neither here nor coming can't be written
  const snaps = new Set([...(here.snapshots || []).map((r) => r.id), ...out.snapshots.add.map((r) => r.id)]);
  const orphan = out.snapshot_withdrawals.add.filter((r) => !snaps.has(r.snapshot_id));
  if (orphan.length) { out.snapshot_withdrawals.add = out.snapshot_withdrawals.add.filter((r) => snaps.has(r.snapshot_id)); warnings.push(`${orphan.length} withdrawal${orphan.length === 1 ? " names a snapshot" : "s name snapshots"} that ${orphan.length === 1 ? "isn't" : "aren't"} in the backup or here, so ${orphan.length === 1 ? "it isn't" : "they aren't"} written back.`); }
  return out;
}

export { COVERAGE };
