// The restore, as pure steps that restore.mjs runs and the tests check one by one:
//   userRefs()   every Supabase Auth user id stored in the backup, and where;
//   draftMap()   a proposed mapping from the backup's user ids to this project's, by username (to be confirmed);
//   checkMap()   validates a mapping: every id once, every new id a login here with the same role, no silent merges;
//   plan()       read only: what a restore would add, change, leave alone and never touch, and what stops it;
//   preview()    the plan in words: counts and ids only, never deal content;
//   apply()      writes the plan in a safe order, and says where it stopped if it didn't finish.

import { randomUUID } from "node:crypto";
import { COVERAGE, RESTORE_TABLES, hostOf } from "./backup-lib.mjs";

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
  if (table === "history") {
    scalar(r, "changed_by", "history.changed_by");
    const c = r.changes;
    if (c && typeof c === "object" && !Array.isArray(c)) {
      // insert / delete: the whole doc; update: {field: {from, to}} for the fields that changed.
      if (c.doc && typeof c.doc === "object") c.doc = eachUserRef(r.tbl === "bankers" ? "bankers" : "deals", { id: r.record_id, doc: c.doc }, (id, place, ctx) => visit(id, "history.changes." + place.replace(/^[a-z]+\.doc\./, ""), ctx)).doc;
      if (c.teamIds && typeof c.teamIds === "object") for (const side of ["from", "to"]) list(c.teamIds, side, "history.changes.teamIds");
      for (const k of ["createdBy", "authorId", "updatedBy"]) if (c[k] && typeof c[k] === "object") for (const side of ["from", "to"]) scalar(c[k], side, `history.changes.${k}`);
    }
    return r;
  }
  if ("updated_by" in r) { const v = isId(r.updated_by) ? visit(r.updated_by, `${table}.updated_by`, {}) : undefined; if (v !== undefined) r.updated_by = v === DROP || !(v.id ?? v) ? null : v.id ?? v; }
  const d = r.doc;
  if (!d || typeof d !== "object") return r;
  for (const k of Object.keys(NAME_OF)) scalar(d, k, `${table}.doc.${k}`, NAME_OF[k] ?? undefined);
  if (table === "deals") list(d, "teamIds", "deals.doc.teamIds");
  if (table === "settings" && r.id === "watchlist") {
    for (const k of ["items", "removed"]) if (Array.isArray(d[k])) for (const e of d[k]) if (e && typeof e === "object") list(e, "fol", `settings.watchlist.${k}.fol`);
  }
  return r;
}
/** Paths inside a doc where eachUserRef() already looks for user ids. */
const knownPath = (table, rowId, path) => /^(updatedBy|createdBy|authorId)$/.test(path)
  || (table === "deals" && /^teamIds\[\d+\]$/.test(path))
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
    if (t === "history") for (const h of out[t]) if (h.changed_by === "") h.changed_by = null;
  }
  return out;
}

const newer = (a, b) => { const x = Date.parse(a || ""), y = Date.parse(b || ""); return Number.isFinite(x) && Number.isFinite(y) && x > y; };
const norm = (s) => String(s || "").trim().toLowerCase();

/**
 * Read only. What a restore of this backup into this project would do. `dest` is {profiles, tables} as read from the
 * project. `map` is the parsed mapping file, or null. Nothing here writes.
 */
export function plan(backup, dest, { map = null, file = "", destHost = "" } = {}) {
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
  if (!errors.length && (map || m.mode === "in-place")) for (const t of [...RESTORE_TABLES, ...(prov.keep ? ["history"] : [])]) for (const row of tables[t] || []) eachString(row, "", (path, s) => { if (moved.has(s)) leftovers.push({ table: t, row: row.id, path }); });
  if (leftovers.length) errors.push(`${leftovers.length} user id${leftovers.length === 1 ? " is" : "s are"} stored where the restore doesn't know to map ${leftovers.length === 1 ? "it" : "them"} (${leftovers.slice(0, 5).map((l) => `${l.table} ${l.row} ${l.path}`).join("; ")}). Nothing can be restored until the restore knows that field.`);

  // Per table: add, change, unchanged, conflict (changed and newer here), only here.
  const rows = {}, conflicts = [];
  for (const t of RESTORE_TABLES) {
    const fileRows = (tables[t] || []).filter((r) => !(t === "settings" && r.id === LOG_ID));
    const here = new Map((dest.tables[t] || []).map((r) => [r.id, r]));
    const add = [], change = [], same = [], conflict = [];
    for (const r of fileRows) {
      const h = here.get(r.id);
      if (!h) add.push(r);
      else if (sameJson(h.doc, r.doc)) same.push(r);
      else if (newer(h.updated_at, r.updated_at)) { conflict.push(r); conflicts.push({ table: t, id: r.id, here: h.updated_at, file: r.updated_at }); }
      else change.push(r);
    }
    const ids = new Set(fileRows.map((r) => r.id));
    const onlyHere = (dest.tables[t] || []).filter((r) => !ids.has(r.id) && !(t === "settings" && r.id === LOG_ID));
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
  const unresolved = [...refs.entries()].filter(([id]) => !people.has(id) || people.get(id).source !== "login")
    .map(([id, places]) => ({ id, places, removed: people.get(id)?.username || "", to: res ? res.get(id) ?? null : null }));

  // Deal leads are free text matched to a login's name or username: say how many stop matching here.
  const destNames = new Set(dest.profiles.flatMap((p) => [norm(p.display_name), norm(p.username)]));
  const fileNames = new Set([...people.values()].flatMap((p) => [norm(p.display_name), norm(p.username)]));
  const leads = (backup.tables.deals || []).map((d) => norm(d.doc && d.doc.lead)).filter(Boolean);
  const leadsLost = leads.filter((l) => fileNames.has(l) && !destNames.has(l)).length;

  // History to bring back (replacement project with 0010 only): each row once, by the project it was first recorded in.
  const source = backup.projectHost || hostOf(backup.project) || "unknown project";
  const histHere = new Set((dest.tables.history || []).filter((h) => h.restored_source).map((h) => `${h.restored_source} ${h.restored_id}`));
  const historyAdd = prov.keep ? (tables.history || []).map((h) => ({ tbl: h.tbl, record_id: h.record_id, op: h.op, changes: h.changes, changed_at: h.changed_at, changed_by: h.changed_by ?? null,
    restored_source: h.restored_source || "", source_id: h.restored_id ?? h.id })).filter((h) => !histHere.has(`${h.restored_source || source} ${h.source_id}`)) : [];

  return { mode: m, source: { file, takenAt: backup.createdAt || "", contents: backup.contents || 1, host: backup.projectHost || hostOf(backup.project) }, provenance: { ...prov, source }, historyAdd,
    destHost, rows, conflicts, users, unresolved, unknown, leftovers, leadsLost, errors, warnings, tables, resolve,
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
    if (r && r.error) throw new RestoreStopped(`Stopped while ${what}: ${r.error.message || r.error}. ${summary(done, removed)} Nothing was deleted${Object.keys(removed).length ? " except the removals listed" : ""}. Fix the cause and run the same command again: rows already restored will show as unchanged.`);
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

/** Reads what a preview needs from the destination: logins and every table (read only). */
export async function readDestination(sb, dump) {
  const { tables } = await dump(sb, [...RESTORE_TABLES, "profiles", "history", "restore_runs"]);
  return { profiles: tables.profiles || [], tables, provenance: "restore_runs" in tables };
}

export { COVERAGE };
