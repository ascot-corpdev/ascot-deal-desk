// An in-process stand-in for one Supabase project, for the randomised backup and restore suite
// (prop_backup_restore.test.mjs). It answers the calls scripts/backup-lib.mjs and scripts/restore-lib.mjs make through
// supabase-js, without HTTP, so thousands of made-up projects can be backed up and restored in seconds and a test can
// change the project between any two requests (onRequest).
//
// The rules for profiles, deals, bankers, notes, settings and history are those of fake-supabase.mjs beside it (which
// tests/db/fake_vs_db.test.mjs holds against the real database); the randomised suite runs a sample of its cases through
// both and requires the same project afterwards. On top of that, as the migrations define them:
//   - the trash (0012): archives and archived_deals / archived_bankers / archived_notes (the service key reads and
//     writes them; archive_id must name an entry: 23503), archived_history (the service key reads only: 42501 on a
//     write); nothing may be inserted into deals, bankers or notes under an id that is in the trash (DD006), and no
//     note may be written onto a deal or banker that is in the trash and not in the tracker (DD005: the trigger runs
//     for an upsert's insert attempt too); the service key's deletes are real deletes;
//   - weekly snapshots (0013): snapshots, snapshot_withdrawals and snapshot_schedules are insert-only. The service key
//     reads and inserts; a snapshot id's shape (wk-YYYY-MM-DD, a late replacement wk-YYYY-MM-DD-rN, bl-...), "doc is an
//     object" and the not-null columns are checked; a second insert of an id is 23505, as is a second withdrawal of one
//     snapshot; a withdrawal of a snapshot that isn't there is 23503; nothing updates or deletes a row (42501);
//   - no migration 0010: no restore_runs table and no restore functions (PGRST202), as in fake-supabase.mjs.
// Also here: the moves the product itself makes in one transaction (archive, restore from the trash, a save, a new
// record, a snapshot), so a test can make them happen while a backup reads.
import { createHash } from "node:crypto";
const STAMPED = ["deals", "bankers", "notes", "settings"], LOGGED = ["deals", "bankers"];
const COLUMNS = {
  profiles: ["id", "username", "display_name", "role", "created_at"],
  deals: ["id", "doc", "created_at", "updated_at", "updated_by"], bankers: ["id", "doc", "created_at", "updated_at", "updated_by"],
  notes: ["id", "doc", "created_at", "updated_at", "updated_by"], settings: ["id", "doc", "created_at", "updated_at", "updated_by"],
  history: ["id", "tbl", "record_id", "op", "changes", "changed_at", "changed_by"],
  kensho_store: ["id", "doc", "fetched_at"],
  archives: ["id", "kind", "record_id", "name", "subtitle", "archived_at", "archived_by", "via", "counts", "links", "restored_at", "restored_by", "restore_note"],
  archived_deals: ["id", "doc", "created_at", "updated_at", "updated_by", "archive_id"], archived_bankers: ["id", "doc", "created_at", "updated_at", "updated_by", "archive_id"],
  archived_notes: ["id", "doc", "created_at", "updated_at", "updated_by", "archive_id"],
  archived_history: ["id", "tbl", "record_id", "op", "changes", "changed_at", "changed_by", "archive_id", "restored_from", "restored_source", "restored_id"],
  snapshots: ["id", "doc", "summary", "created_at", "created_by"],
  snapshot_withdrawals: ["id", "snapshot_id", "reason", "withdrawn_at", "withdrawn_by"],
  snapshot_schedules: ["id", "weekday", "at_time", "tz", "effective_from", "set_at", "set_by", "set_by_name"],
};
// 0013: never changed or removed once written, by anyone; these columns are not null
const INSERT_ONLY = { snapshots: ["summary"], snapshot_withdrawals: ["snapshot_id", "reason", "withdrawn_at"], snapshot_schedules: ["weekday", "at_time", "tz", "effective_from", "set_at"] };
const BOOKKEEPING = ["updatedAt", "updatedBy", "updatedByName", "stageSince"];
const DOC_MAX = { deals: 262144, bankers: 262144, notes: 262144, settings: 65536 };
const ARCH = { deals: "archived_deals", bankers: "archived_bankers", notes: "archived_notes" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, UUID_COLS = ["updated_by", "archived_by", "restored_by", "created_by", "changed_by", "withdrawn_by", "set_by"];
// gen_random_uuid() in the database: two projects never make the same id; here a hash of what was written and when, so a
// seeded case runs the same way twice
const uuidOf = (s) => { const h = createHash("sha256").update(s).digest("hex"); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`; };
const clone = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
const canon = (x) => JSON.stringify(x, (k, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((key) => [key, v[key]])) : v));
const cmp = (a, b) => (typeof a === "number" ? a - Number(b) : String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0);
const err = (status, code, message) => ({ data: null, error: { code, message, details: null, hint: null }, status });

export function simProject({ users = [], tables = {}, maxRows = 1000, start = Date.parse("2026-12-10T08:00:00.000Z") } = {}) {
  const db = {}; for (const [t, rows] of Object.entries(tables)) db[t] = clone(rows);
  const P = { db, users: clone(users), log: [], onRequest: null, failAt: 0, writes: 0, seq: 0, ms: start };
  let historySeq = Math.max(1000, ...((db.history || []).concat(db.archived_history || [])).map((r) => +r.id || 0)) + 1;
  const now = () => new Date(++P.ms).toISOString();
  const history = (tbl, record_id, op, changes, by = null) => { if (db.history && LOGGED.includes(tbl)) db.history.push({ id: historySeq++, tbl, record_id, op, changes, changed_at: new Date(P.ms).toISOString(), changed_by: by }); };
  const diff = (a, b) => { const d = {}; for (const k of new Set([...Object.keys(a || {}), ...Object.keys(b || {})])) { if (BOOKKEEPING.includes(k)) continue; if (canon(a?.[k]) !== canon(b?.[k])) d[k] = { from: a?.[k] ?? null, to: b?.[k] ?? null }; } return d; };
  const missing = (t) => err(404, "PGRST205", `Could not find the table 'public.${t}' in the schema cache`);

  /* One POST: insert or upsert, all rows or none */
  function write(t, rows, cols, upsert) {
    if (!(t in db)) return missing(t);
    if (["history", "kensho_store", "archived_history"].includes(t)) return err(403, "42501", `permission denied for table ${t}`);
    for (const c of cols) if (!COLUMNS[t].includes(c)) return err(400, "PGRST204", `Could not find the '${c}' column of '${t}' in the schema cache`);
    const next = clone(db[t]), logs = [], ts = now();
    for (const raw of rows) {
      const r = {}; for (const c of cols) r[c] = raw[c] === undefined ? null : raw[c];
      if (r.id == null) return err(400, "23502", `null value in column "id" of relation "${t}" violates not-null constraint`);
      if (t === "profiles") {
        if (!P.users.some((u) => u.id === r.id)) return err(409, "23503", 'insert or update on table "profiles" violates foreign key constraint "profiles_id_fkey"');
        if (!["ceo", "corpdev"].includes(r.role)) return err(400, "23514", 'new row for relation "profiles" violates check constraint "profiles_role_check"');
        if (!/^[a-z0-9._-]{2,40}$/.test(String(r.username ?? ""))) return err(400, "23514", 'new row for relation "profiles" violates check constraint "profiles_username_check"');
        if (next.some((x) => x.username === r.username && x.id !== r.id)) return err(409, "23505", 'duplicate key value violates unique constraint "profiles_username_key"');
      } else if (cols.includes("doc") && (r.doc == null || typeof r.doc !== "object" || Array.isArray(r.doc) || (DOC_MAX[t] && Buffer.byteLength(JSON.stringify(r.doc)) >= DOC_MAX[t]))) return err(400, "23514", `new row for relation "${t}" violates check constraint "${t}_doc_check"`);
      if (t !== "profiles" && (typeof r.id !== "string" || r.id.length < 1 || r.id.length > 64)) return err(400, "23514", `new row for relation "${t}" violates check constraint "${t}_id_check"`);
      // uuid columns take a uuid or null, never "" (PostgreSQL: 22P02)
      for (const c of UUID_COLS) if (cols.includes(c) && r[c] !== null && !UUID.test(String(r[c]))) return err(400, "22P02", `invalid input syntax for type uuid: "${r[c]}"`);
      for (const c of ["created_at", "updated_at", "archive_id", "archived_at"]) if (cols.includes(c) && r[c] === null && !(c === "updated_at" && STAMPED.includes(t))) return err(400, "23502", `null value in column "${c}" of relation "${t}" violates not-null constraint`);
      if (INSERT_ONLY[t]) for (const c of INSERT_ONLY[t]) if (r[c] == null) return err(400, "23502", `null value in column "${c}" of relation "${t}" violates not-null constraint`);
      if (t === "snapshot_withdrawals" && !(db.snapshots || []).some((x) => x.id === r.snapshot_id)) return err(409, "23503", 'insert or update on table "snapshot_withdrawals" violates foreign key constraint "snapshot_withdrawals_snapshot_id_fkey"');
      if (t === "snapshot_withdrawals" && next.some((x) => x.snapshot_id === r.snapshot_id && x.id !== r.id)) return err(409, "23505", 'duplicate key value violates unique constraint "snapshot_withdrawals_snapshot_id_key"');
      if (t === "snapshots" && !/^(wk-[0-9]{4}-[0-9]{2}-[0-9]{2}(-r([2-9]|[1-9][0-9]))?|bl-[a-z0-9]{8,40})$/.test(r.id)) return err(400, "23514", 'new row for relation "snapshots" violates check constraint "snapshots_id_check"');
      if (t === "archives" && (!["deal", "banker"].includes(r.kind) || (cols.includes("via") && !["trash", "delete"].includes(r.via)))) return err(400, "23514", 'new row for relation "archives" violates check constraint');
      if (ARCH[t] === undefined && t.startsWith("archived_") && !(db.archives || []).some((e) => e.id === r.archive_id)) return err(409, "23503", `insert or update on table "${t}" violates foreign key constraint "${t}_archive_id_fkey"`);
      // 0012, trash_ids(): runs before the insert an upsert first attempts
      if (ARCH[t] && db[ARCH[t]] && db[ARCH[t]].some((a) => a.id === r.id)) return err(400, "DD006", "This record is in the trash. Restore it from the trash instead.");
      if (t === "notes" && db.archived_deals && r.doc) for (const [key, live, arch, noun] of [["dealId", "deals", "archived_deals", "deal"], ["bankerId", "bankers", "archived_bankers", "banker"]]) {
        const parent = r.doc[key] == null ? null : typeof r.doc[key] === "string" ? r.doc[key] : JSON.stringify(r.doc[key]);
        if (parent != null && !(db[live] || []).some((x) => x.id === parent) && (db[arch] || []).some((x) => x.id === parent)) return err(400, "DD005", `This ${noun} is no longer in the tracker, so nothing was added.`);
      }
      const i = next.findIndex((x) => x.id === r.id);
      if (i > -1 && (!upsert || INSERT_ONLY[t])) return INSERT_ONLY[t] && upsert ? err(403, "42501", "Snapshots can't be changed or removed.") : err(409, "23505", `duplicate key value violates unique constraint "${t}_pkey"`);
      if (i > -1) {
        const before = next[i], after = { ...before };
        for (const c of cols) after[c] = r[c];
        if (STAMPED.includes(t)) { after.updated_at = ts; after.updated_by = null; }
        next[i] = after;
        const d = diff(before.doc, after.doc);
        if (Object.keys(d).length) logs.push([t, r.id, "update", d]);
      } else {
        const row = {}; for (const c of COLUMNS[t]) row[c] = c in r ? r[c] : null;
        if (row.created_at === null && COLUMNS[t].includes("created_at")) row.created_at = ts;
        if (STAMPED.includes(t)) { row.updated_at = ts; row.updated_by = null; }
        if (t === "archives") { row.name ??= ""; row.subtitle ??= ""; row.via ??= "trash"; row.counts ??= {}; row.links ??= {}; row.archived_at ??= ts; }
        next.push(row);
        logs.push([t, r.id, "insert", { doc: row.doc }]);
      }
    }
    db[t] = next;
    for (const l of logs) history(...l);
    return { data: null, error: null, status: 201 };
  }
  function del(t, ids) {
    if (!(t in db)) return missing(t);
    if (INSERT_ONLY[t]) return (db[t].some((r) => ids.includes(r.id)) ? err(403, "42501", "Snapshots can't be changed or removed.") : { data: null, error: null, status: 204 });
    if (["history", "archived_history", "profiles"].includes(t)) return err(403, "42501", `permission denied for table ${t}`);
    now();
    const gone = db[t].filter((r) => ids.includes(r.id));
    db[t] = db[t].filter((r) => !ids.includes(r.id));
    for (const r of gone) history(t, r.id, "delete", { doc: r.doc });
    return { data: null, error: null, status: 204 };
  }
  function select(t, q) {
    if (!(t in db)) return missing(t);
    let rows = db[t].slice();
    for (const [k, v] of q.eq) rows = rows.filter((r) => String(r[k]) === String(v));
    for (const [k, v] of q.gt) rows = rows.filter((r) => cmp(r[k], v) > 0);
    if (q.order) rows.sort((a, b) => cmp(a[q.order[0]], b[q.order[0]]) * (q.order[1] ? 1 : -1));
    rows = rows.slice(0, Math.min(q.limit == null ? rows.length : q.limit, maxRows));
    const pick = q.cols && q.cols !== "*" ? (r) => Object.fromEntries(q.cols.split(",").map((c) => [c.trim(), r[c.trim()]])) : (r) => r;
    return { data: clone(rows.map(pick)), error: null, status: 200 };
  }

  /* Every request: logged, handed to onRequest first (a test changes the project there), then answered whole */
  async function run(entry, answer) {
    entry.n = ++P.seq; P.log.push(entry);
    if (P.onRequest) await P.onRequest(entry);
    if (entry.method !== "select") { P.writes++; if (P.failAt && P.writes === P.failAt) { entry.failed = true; return err(500, "XX000", "injected failure for the test"); } }
    const r = answer(); entry.status = r.status; if (r.error) entry.error = r.error.code;
    return { data: r.data, error: r.error };
  }
  const sb = {
    from(t) {
      const q = { cols: "*", eq: [], gt: [], order: null, limit: null, single: false }; let op = { method: "select" };
      const b = {
        select(c) { if (op.method === "select") q.cols = c || "*"; return b; },
        order(c, o) { q.order = [c, !(o && o.ascending === false)]; return b; },
        gt(c, v) { q.gt.push([c, v]); return b; }, eq(c, v) { q.eq.push([c, v]); return b; },
        in(c, list) { if (c !== "id") throw new Error("the stand-in only filters deletes by id"); op.ids = list.slice(); return b; },
        limit(n) { q.limit = n; return b; },
        maybeSingle() { q.single = true; return b; },
        upsert(rows, o) { rows = Array.isArray(rows) ? rows : [rows]; op = { method: "upsert", rows, onConflict: (o && o.onConflict) || "id" }; return b; },
        insert(rows) { rows = Array.isArray(rows) ? rows : [rows]; op = { method: "insert", rows }; return b; },
        delete() { op = { method: "delete" }; return b; },
        then(res, rej) {
          const entry = { method: op.method, table: t, ...(op.method === "select" ? { cols: q.cols } : {}) };
          let p;
          if (op.method === "select") p = run(entry, () => { const r = select(t, q); if (r.error || !q.single) return r; return r.data.length > 1 ? err(406, "PGRST116", "JSON object requested, multiple (or no) rows returned") : { data: r.data[0] ?? null, error: null, status: 200 }; });
          else if (op.method === "delete") { entry.ids = op.ids || null; p = run(entry, () => (op.ids ? del(t, op.ids) : err(400, "21000", "DELETE requires a WHERE clause"))); }
          else { entry.ids = op.rows.map((r) => r.id); entry.rows = op.rows.length;
            // supabase-js sends columns= as the union of the rows' keys; a key a row lacks goes in as null
            const cols = [...new Set(op.rows.flatMap((r) => Object.keys(r)))];
            p = run(entry, () => (op.method === "upsert" && op.onConflict !== "id" ? err(400, "42P10", "there is no unique or exclusion constraint matching the ON CONFLICT specification") : write(t, clone(op.rows), cols, op.method === "upsert"))); }
          return p.then(res, rej);
        },
      };
      return b;
    },
    rpc(name) { return run({ method: "rpc", table: name }, () => err(404, "PGRST202", `Could not find the function public.${name} in the schema cache`)); },
    auth: { admin: { async listUsers({ page = 1, perPage = 50 } = {}) { return { data: { users: clone(P.users.slice((page - 1) * perPage, page * perPage)).map((x) => ({ app_metadata: {}, ...x })) }, error: null }; } } },
  };

  /* ---------- what the product does to a project, each in one transaction as the database runs it ---------- */
  const uid = () => "a" + String(++P.seq).padStart(6, "0") + Math.floor(P.ms % 1e6).toString(36);
  const ops = {
    /* A save through the page: the doc replaced, stamped, logged */
    save(t, id, patch, by = null) { const r = db[t].find((x) => x.id === id); if (!r) return false; const before = r.doc; r.doc = { ...r.doc, ...patch }; r.updated_at = now(); r.updated_by = by;
      const d = diff(before, r.doc); if (Object.keys(d).length) history(t, id, "update", d, by); return true; },
    add(t, row, by = null) { const ts = now(); db[t].push({ created_at: ts, updated_at: ts, updated_by: by, ...clone(row) }); history(t, row.id, "insert", { doc: row.doc }, by); },
    remove(t, id) { const r = db[t].find((x) => x.id === id); if (!r) return false; now(); db[t] = db[t].filter((x) => x.id !== id); history(t, id, "delete", { doc: r.doc }); return true; },
    /* archive_deal() / archive_banker(): the record, its notes (and replies to them), its history, one entry */
    archive(kind, id, by = null) {
      const live = kind === "deal" ? "deals" : "bankers", r = db[live].find((x) => x.id === id); if (!r || !db.archives) return null;
      const at = now(), aid = uid();
      const mine = db.notes.filter((n) => (kind === "deal" ? n.doc.dealId === id : n.doc.bankerId === id)).map((n) => n.id);
      const moved = db.notes.filter((n) => mine.includes(n.id) || (kind === "deal" && mine.includes(n.doc.replyTo)));
      db.notes = db.notes.filter((n) => !moved.includes(n));
      db.archived_notes.push(...moved.map((n) => ({ ...n, archive_id: aid })));
      db[ARCH[live]].push({ ...r, archive_id: aid }); db[live] = db[live].filter((x) => x.id !== id);
      const hist = (db.history || []).filter((h) => h.tbl === live && h.record_id === id);
      if (db.history) db.history = db.history.filter((h) => !hist.includes(h));
      db.archived_history.push(...hist.map((h) => ({ restored_from: null, restored_source: null, restored_id: null, ...h, archive_id: aid })),
        { id: historySeq++, tbl: live, record_id: id, op: "archive", changes: { "In the trash": { from: "no", to: "yes" } }, changed_at: at, changed_by: by, archive_id: aid, restored_from: null, restored_source: null, restored_id: null });
      db.archives.push({ id: aid, kind, record_id: id, name: String(r.doc.codename || r.doc.name || "").slice(0, 200), subtitle: String(r.doc.target || r.doc.firm || "").slice(0, 200), archived_at: at, archived_by: by, via: "trash",
        counts: { [kind + "s"]: 1, allNotes: moved.length, history: hist.length }, links: kind === "banker" ? { deals: db.deals.filter((d) => Array.isArray(d.doc.bankerIds) && d.doc.bankerIds.includes(id)).map((d) => d.id).sort() } : {},
        restored_at: null, restored_by: null, restore_note: null });
      return aid;
    },
    /* restore_archive(): everything the entry holds goes back; the entry stays, marked restored */
    unarchive(aid, by = null) {
      const e = (db.archives || []).find((x) => x.id === aid); if (!e || e.restored_at) return false;
      const live = e.kind === "deal" ? "deals" : "bankers", at = now(), strip = ({ archive_id, ...r }) => r;
      for (const [arch, to] of [[ARCH[live], live], ["archived_notes", "notes"]]) { db[to].push(...db[arch].filter((r) => r.archive_id === aid).map(strip)); db[arch] = db[arch].filter((r) => r.archive_id !== aid); }
      if (db.history) db.history.push(...db.archived_history.filter((h) => h.archive_id === aid && h.op !== "archive").map(({ archive_id, restored_from, restored_source, restored_id, ...h }) => h));
      db.archived_history = db.archived_history.filter((h) => h.archive_id !== aid);
      e.restored_at = at; e.restored_by = by; e.restore_note = {};
      return true;
    },
    snapshot(id, doc, by = null) { if (!db.snapshots || db.snapshots.some((s) => s.id === id)) return false; db.snapshots.push({ id, doc: clone(doc), summary: { kind: doc.kind || null, label: doc.label || null }, created_at: now(), created_by: by }); return true; },
    /* snapshot_withdraw(): one withdrawal per snapshot, never undone */
    withdraw(snapshotId, reason, by = null) {
      if (!db.snapshot_withdrawals || !(db.snapshots || []).some((s) => s.id === snapshotId) || db.snapshot_withdrawals.some((w) => w.snapshot_id === snapshotId)) return false;
      const at = now();
      db.snapshot_withdrawals.push({ id: uuidOf(`w|${snapshotId}|${reason}|${at}`), snapshot_id: snapshotId, reason, withdrawn_at: at, withdrawn_by: by }); return true;
    },
    /* snapshot_schedule_set(): a new row each time the weekly cutoff is set or changed */
    schedule(weekday, at_time, tz, by = null, name = null) {
      if (!db.snapshot_schedules) return false; const at = now();
      db.snapshot_schedules.push({ id: uuidOf(`s|${weekday}|${at_time}|${tz}|${at}`), weekday, at_time, tz, effective_from: at, set_at: at, set_by: by, set_by_name: name }); return true;
    },
  };
  return { db, sb, ops, P, writes: () => P.log.filter((l) => l.method !== "select") };
}
