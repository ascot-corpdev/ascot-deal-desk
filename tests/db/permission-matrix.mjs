// The baseline permission matrix: what each login may do to each table, as the README, the migration headers and
// .github/copilot-instructions.md describe it. Shared by tests/db/permissions.test.mjs (on a freshly seeded database)
// and tests/db/restore_drill.test.mjs (on a project after a restore), so both check the same rules.
import { LOGINS, lit } from "./harness.mjs";

// One write per table, tried and rolled back in each cell, so the cells don't affect each other.
export const ROW = {
  deals: `insert into public.deals (id, doc) values ('new1', '{"codename":"Summit"}')`,
  bankers: `insert into public.bankers (id, doc) values ('new1', '{"name":"Ann Lee"}')`,
  notes: `insert into public.notes (id, doc) values ('new1', '{"kind":"Update","text":"x","dealId":"harbor"}')`,
  settings: `insert into public.settings (id, doc) values ('new1', '{}')`,
  profiles: (who) => `insert into public.profiles (id, username, display_name, role) values (${lit(LOGINS[who]?.id || LOGINS.noprofile.id)}, 'newlogin', 'New Login', 'corpdev')`,
  history: `insert into public.history (tbl, record_id, op, changes) values ('deals', 'harbor', 'update', '{}')`,
  kensho_store: `insert into public.kensho_store (id, doc) values ('league:9', '{}')`,
  restore_runs: `insert into public.restore_runs (id, mode) values ('00000000-0000-4000-8000-0000000000f9', 'in-place')`,
  // 0012, the trash: only its functions (and the service key) write it. The rows name an existing trash entry.
  archives: `insert into public.archives (id, kind, record_id) values ('new1', 'deal', 'nosuchdeal')`,
  archived_deals: `insert into public.archived_deals (id, doc, created_at, updated_at, archive_id) values ('new1', '{}', now(), now(), (select id from public.archives limit 1))`,
  archived_bankers: `insert into public.archived_bankers (id, doc, created_at, updated_at, archive_id) values ('new1', '{}', now(), now(), (select id from public.archives limit 1))`,
  archived_notes: `insert into public.archived_notes (id, doc, created_at, updated_at, archive_id) values ('new1', '{}', now(), now(), (select id from public.archives limit 1))`,
  // 0013, weekly snapshots: only its functions (Corp Dev) and the service key (a restore) insert; nobody updates or deletes.
  snapshots: `insert into public.snapshots (id, doc, summary) values ('wk-2026-01-02', '{}', '{}')`,
  snapshot_withdrawals: `insert into public.snapshot_withdrawals (snapshot_id, reason) values ((select id from public.snapshots where id not in (select snapshot_id from public.snapshot_withdrawals) limit 1), 'x')`,
  snapshot_schedules: `insert into public.snapshot_schedules (weekday, at_time, tz, effective_from) values (5, '17:00', 'UTC', now())`,
  archived_history: `insert into public.archived_history (id, tbl, record_id, op, changes, changed_at, archive_id) values (999999, 'deals', 'nosuchdeal', 'update', '{}', now(), (select id from public.archives limit 1))`,
  // 0014, the decision queue: only its functions write it (and restore_decisions for the service key's restore).
  decisions: `insert into public.decisions (id, deal_id, doc) values ('new1', 'harbor', '{"ask":"x"}')`,
  decision_events: `insert into public.decision_events (id, decision_id, kind, doc) values ('new1', (select id from public.decisions limit 1), 'edited', '{}')`,
  archived_decisions: `insert into public.archived_decisions (id, deal_id, status, doc, created_at, updated_at, archive_id) values ('new1', 'nosuchdeal', 'open', '{}', now(), now(), 'x')`,
  archived_decision_events: `insert into public.archived_decision_events (id, decision_id, kind, doc, created_at, archive_id) values ('new1', 'x', 'edited', '{}', now(), 'x')`,
};
export const SET = { snapshot_withdrawals: "reason = reason", snapshot_schedules: "tz = tz", profiles: "display_name = display_name", history: "changes = changes", kensho_store: "doc = doc", restore_runs: "operator = operator", archives: "name = name", archived_history: "changes = changes" };
export const outcome = (r, write) => r.error ? (r.error.code === "42501" ? (/row-level security/.test(r.error.message) ? "refused by policy" : "no grant") : r.error.code) : write ? (r.n > 0 ? "yes" : "0 rows") : (r.rows.length ? "rows" : "0 rows");

/** {select, insert, update, delete} for one login on one table, every write rolled back. */
export function cellOf(db, who, table) {
  const q = db.q(who, { rollback: true });
  const ins = typeof ROW[table] === "function" ? ROW[table](who) : ROW[table];
  return {
    select: outcome(q.rows(`select * from public.${table}`), false),
    insert: outcome(q.count(ins), true),
    update: outcome(q.count(`update public.${table} set ${SET[table] || "doc = doc"}`), true),
    delete: outcome(q.count(`delete from public.${table}`), true),
  };
}

const R = "rows", Y = "yes", Z = "0 rows", P = "refused by policy", G = "no grant";
const anon = { select: G, insert: G, update: G, delete: G };
/** 0018 (Year in review counts deals in the trash) is in place, unless DB_SKIP_MIGRATIONS leaves it out. */
export const HAS_0018 = !String(process.env.DB_SKIP_MIGRATIONS || "").split(",").map((x) => parseInt(x, 10)).includes(18);
/** archived_deals after 0018: Corp Dev reads (no writes); the CEO and a login with no profile read no rows; anon has no grant. */
const readsOnly = (sel) => ({ select: sel, insert: G, update: G, delete: G });
export const EXPECT = {
  deals:    { corpdev: { select: R, insert: Y, update: Y, delete: Y }, ceo: { select: R, insert: P, update: Z, delete: Z }, noprofile: { select: Z, insert: P, update: Z, delete: Z }, anon },
  bankers:  { corpdev: { select: R, insert: Y, update: Y, delete: Y }, ceo: { select: R, insert: P, update: Z, delete: Z }, noprofile: { select: Z, insert: P, update: Z, delete: Z }, anon },
  notes:    { corpdev: { select: R, insert: Y, update: Y, delete: Y }, ceo: { select: R, insert: P, update: Z, delete: Z }, noprofile: { select: Z, insert: P, update: Z, delete: Z }, anon },
  settings: { corpdev: { select: R, insert: Y, update: Y, delete: Z }, ceo: { select: R, insert: P, update: Z, delete: Z }, noprofile: { select: Z, insert: P, update: Z, delete: Z }, anon },
  profiles: { corpdev: { select: R, insert: P, update: Z, delete: Z }, ceo: { select: R, insert: P, update: Z, delete: Z }, noprofile: { select: Z, insert: P, update: Z, delete: Z }, anon },
  history:  { corpdev: { select: R, insert: P, update: Z, delete: Z }, ceo: { select: R, insert: P, update: Z, delete: Z }, noprofile: { select: Z, insert: P, update: Z, delete: Z }, anon },
  kensho_store: { corpdev: { select: R, insert: G, update: G, delete: G }, ceo: { select: R, insert: G, update: G, delete: G }, noprofile: { select: Z, insert: G, update: G, delete: G }, anon },
  // 0010: the record of each restore. Read by any login; written only by the restore functions (service key).
  restore_runs: { corpdev: { select: R, insert: G, update: G, delete: G }, ceo: { select: R, insert: G, update: G, delete: G }, noprofile: { select: Z, insert: G, update: G, delete: G }, anon },
  // 0012, the trash: Corp Dev reads the entries; no login reads the archived rows (0018: Corp Dev reads archived_deals);
  // only the trash functions write.
  // (Corp Dev's read is "rows" where the trash holds anything and "0 rows" on a project whose trash is empty, as after
  // a restore; permissions.test.mjs seeds the trash and checks the rows strictly.)
  archives:         { corpdev: { select: R + "|" + Z, insert: G, update: G, delete: G }, ceo: { select: Z, insert: G, update: G, delete: G }, noprofile: { select: Z, insert: G, update: G, delete: G }, anon },
  // 0018: Corp Dev reads the deals in the trash (Year in review); nobody else reads a row, and no login writes.
  archived_deals:   HAS_0018 ? { corpdev: readsOnly(R + "|" + Z), ceo: readsOnly(Z), noprofile: readsOnly(Z), anon } : { corpdev: anon, ceo: anon, noprofile: anon, anon },
  archived_bankers: { corpdev: anon, ceo: anon, noprofile: anon, anon },
  archived_notes:   { corpdev: anon, ceo: anon, noprofile: anon, anon },
  archived_history: { corpdev: anon, ceo: anon, noprofile: anon, anon },
  // 0013: Corp Dev reads ("0 rows" on a project with none yet, as after a restore); the CEO, for now, and a login with no
  // profile read none; no login writes directly (the functions are the only way in, tested in snapshots.test.mjs).
  snapshots:            { corpdev: { select: R + "|" + Z, insert: G, update: G, delete: G }, ceo: { select: Z, insert: G, update: G, delete: G }, noprofile: { select: Z, insert: G, update: G, delete: G }, anon },
  snapshot_withdrawals: { corpdev: { select: R + "|" + Z, insert: G, update: G, delete: G }, ceo: { select: Z, insert: G, update: G, delete: G }, noprofile: { select: Z, insert: G, update: G, delete: G }, anon },
  snapshot_schedules:   { corpdev: { select: R + "|" + Z, insert: G, update: G, delete: G }, ceo: { select: Z, insert: G, update: G, delete: G }, noprofile: { select: Z, insert: G, update: G, delete: G }, anon },
  // 0014, the decision queue: Corp Dev and the CEO read requests on deals they can read ("0 rows" on a project with
  // none, as after a restore; permissions.test.mjs seeds some and checks them strictly); nobody writes directly.
  decisions:        { corpdev: { select: R + "|" + Z, insert: G, update: G, delete: G }, ceo: { select: R + "|" + Z, insert: G, update: G, delete: G }, noprofile: { select: Z, insert: G, update: G, delete: G }, anon },
  decision_events:  { corpdev: { select: R + "|" + Z, insert: G, update: G, delete: G }, ceo: { select: R + "|" + Z, insert: G, update: G, delete: G }, noprofile: { select: Z, insert: G, update: G, delete: G }, anon },
  archived_decisions:       { corpdev: anon, ceo: anon, noprofile: anon, anon },
  archived_decision_events: { corpdev: anon, ceo: anon, noprofile: anon, anon },
};
/** The decision queue's tables (0014): the service key reads them but writes none directly. */
export const DECISION_TABLES = ["decisions", "decision_events", "archived_decisions", "archived_decision_events"];
/** The trash tables (0012), which the service key may write directly (the backup's restore does) but where a trash
    entry still holding records can't be deleted (foreign key from the archived rows). */
export const TRASH_TABLES = ["archives", "archived_deals", "archived_bankers", "archived_notes", "archived_history"];
/** The check's name, as permissions.test.mjs prints it ("CLOSED (0011)" on the cell that was a FINDING until
    0011_permission_hardening.sql: a login with no profile reading profiles). */
/** A cell matches its expectation ("a|b": either). */
export const matches = (got, want) => String(want).split("|").includes(got);
export const checkName = (table, who, op) => `${table === "profiles" && who === "noprofile" && op === "select" ? "CLOSED (0011): " : ""}${table}, ${who}: ${op} -> ${EXPECT[table][who][op]}`;
