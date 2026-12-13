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
};
export const SET = { profiles: "display_name = display_name", history: "changes = changes", kensho_store: "doc = doc", restore_runs: "operator = operator" };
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
};
/** The check's name, as permissions.test.mjs prints it ("CLOSED (0011)" on the cell that was a FINDING until
    0011_permission_hardening.sql: a login with no profile reading profiles). */
export const checkName = (table, who, op) => `${table === "profiles" && who === "noprofile" && op === "select" ? "CLOSED (0011): " : ""}${table}, ${who}: ${op} -> ${EXPECT[table][who][op]}`;
