// A restore and people with no login in the project restored into (mapped to "gone"), plus the notes it must hold
// back; pure plan() and remap(), no database (the same on the real database: tests/db/restore_gone_trash.test.mjs and
// tests/db/restore_stops.test.mjs). Every name and id is made up.
//   - every uuid column a restore writes that names a person is emptied as null, never "" (PostgreSQL refuses "" in a
//     uuid column): the list in restore-lib.mjs (UUID_COLUMNS) is checked against the migrations themselves;
//   - the preview says what is emptied for people mapped to gone;
//   - a run that stopped after writing a trash entry but before its history brings that history back when run again;
//   - a note whose deal or banker is in the trash here is held back, and the preview says so;
//   - a stop message never ends a sentence with two full stops.
import { readdirSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { plan, preview, remap, apply, UUID_COLUMNS, GONE } from "../../scripts/restore-lib.mjs";
import { COVERAGE } from "../../scripts/backup-lib.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("FAIL " + n + "  " + JSON.stringify(x ?? null).slice(0, 1500)); } };

// ---- the uuid columns holding a person, read from the migrations, against UUID_COLUMNS
{ const sql = readdirSync(join(ROOT, "supabase/migrations")).filter((f) => f.endsWith(".sql")).map((f) => readFileSync(join(ROOT, "supabase/migrations", f), "utf8")).join("\n");
  const found = {};
  // "create table ... public.<t> (" blocks (0001 makes deals, bankers and notes in a loop from one template: %1$I)
  for (const m of sql.matchAll(/create table if not exists (?:public\.)?(%1\$I|[a-z_]+) \(([\s\S]*?)\n\s*\);/g)) {
    const tables = m[1] === "%1$I" ? ["deals", "bankers", "notes"] : [m[1]];
    for (const line of m[2].split("\n")) { const c = /^\s*([a-z_]+)\s+uuid\b(.*)$/.exec(line); if (!c || /primary key/.test(c[2]) || ["run", "restored_from"].includes(c[1])) continue;
      for (const t of tables) (found[t] ||= []).push(c[1]); }
  }
  const restored = Object.keys(COVERAGE).filter((t) => ["rows", "trash"].includes(COVERAGE[t].restore) || t === "history" || t === "archived_history" || t === "snapshots");
  const want = Object.fromEntries(Object.entries(found).sort().filter(([t]) => restored.includes(t)).map(([t, cs]) => [t, [...new Set(cs)].sort()]));
  const have = Object.fromEntries(Object.entries(UUID_COLUMNS).sort().filter(([t]) => t in want).map(([t, cs]) => [t, [...cs].sort()]));
  ok("every uuid column naming a person in a table the restore writes is in UUID_COLUMNS (read from the migrations)", JSON.stringify(want) === JSON.stringify(have) && Object.keys(want).length >= 9, { want, have });
}

// ---- remap(): someone mapped to gone leaves null in every such column
const U1 = "00000000-0000-4000-8000-00000000d001", GONE_ID = "00000000-0000-4000-8000-00000000f001", B1 = "bbbbbbbb-0000-4000-8000-000000000002";
const T = "2026-11-02T09:00:00+00:00";
const prof = [{ id: U1, username: "corpdev1", display_name: "Corp Dev 1", role: "corpdev" }, { id: GONE_ID, username: "jlee", display_name: "J. Lee", role: "corpdev" }];
const backup = { contents: 2, projectHost: "a.example.test", createdAt: T, auth: [], tables: {
  profiles: prof, deals: [{ id: "d2", doc: { codename: "Project Birch" }, created_at: T, updated_at: T, updated_by: GONE_ID }], bankers: [], settings: [], restore_runs: [],
  notes: [{ id: "n1", doc: { kind: "Update", text: "On the deal in the trash", dealId: "d1" }, created_at: T, updated_at: T, updated_by: U1 }],
  history: [{ id: 5, tbl: "deals", record_id: "d2", op: "insert", changes: {}, changed_at: T, changed_by: GONE_ID }],
  archives: [{ id: "a1", kind: "deal", record_id: "d1", name: "Project Harbor", archived_at: T, archived_by: GONE_ID, via: "trash", counts: {}, links: {}, restored_at: null, restored_by: null, restore_note: null }],
  archived_deals: [{ id: "d1", doc: { codename: "Project Harbor" }, created_at: T, updated_at: T, updated_by: GONE_ID, archive_id: "a1" }], archived_bankers: [], archived_notes: [],
  archived_history: [{ id: 7, tbl: "deals", record_id: "d1", op: "update", changes: { stage: { from: "LOI", to: "Diligence" } }, changed_at: T, changed_by: GONE_ID, archive_id: "a1" }],
  snapshots: [] } };
const resolve = (id) => (id === U1 ? B1 : id === GONE_ID ? GONE : id);
const out = remap(backup, resolve);
ok("remap: a person mapped to gone is null (not \"\") in archives.archived_by, archived_history.changed_by, history.changed_by and updated_by", out.archives[0].archived_by === null && out.archived_history[0].changed_by === null && out.history[0].changed_by === null && out.deals[0].updated_by === null && out.archived_deals[0].updated_by === null, { a: out.archives[0], h: out.archived_history[0] });
ok("remap: the names stored on records are kept", out.archives[0].name === "Project Harbor");

// ---- the preview says what is emptied
const destProf = [{ id: B1, username: "corpdev1", display_name: "Corp Dev 1", role: "corpdev" }];
const dest = (extra = {}) => ({ profiles: destProf, provenance: true, tables: { profiles: destProf, deals: [], bankers: [], notes: [], settings: [], history: [], restore_runs: [], archives: [], archived_deals: [], archived_bankers: [], archived_notes: [], archived_history: [], snapshots: [], ...extra } });
const map = { format: "ascot-deal-desk-user-map", v: 1, status: "confirmed", users: [{ old: U1, new: B1 }, { old: GONE_ID, new: GONE }] };
const p = plan(backup, dest(), { map, file: "a.enc" });
ok("(the plan is ready, into a replacement project with 0010)", p.errors.length === 0 && p.provenance.keep, p.errors);
const pv = preview(p);
ok("the preview says what is emptied for people mapped to gone, place by place", /Emptied for people mapped to gone \(no login here; the names stored on records are kept\): .*archives\.archived_by 1.*archived_history\.changed_by 1/.test(pv), pv.split("\n").filter((l) => /Emptied/.test(l)));
ok("the trash's history is planned, with the gone person emptied", p.trashHist.length === 1 && p.trashHist[0].changed_by === null, p.trashHist);

// ---- a run that stopped after the trash entry was written: run again, its history is still brought back
const stopped = dest({ archives: [{ ...out.archives[0] }], archived_deals: [{ ...out.archived_deals[0] }] });
const p2 = plan(backup, stopped, { map, file: "a.enc" });
ok("run again after stopping before the trash's history: the entry is already here, and its history is still planned", p2.trash.add.length === 0 && p2.trash.same.length === 1 && p2.trashHist.length === 1, { add: p2.trash.add.length, th: p2.trashHist.length });
const done = dest({ archives: [{ ...out.archives[0] }], archived_deals: [{ ...out.archived_deals[0] }], archived_history: [{ ...out.archived_history[0], restored_source: "a.example.test", restored_id: 7, restored_from: "x" }] });
ok("...and once it is there, nothing more", plan(backup, done, { map, file: "a.enc" }).trashHist.length === 0);

// ---- a note whose deal is in the trash here, the note itself gone here: held back, and said
{ const self = { contents: 2, projectHost: "a.example.test", createdAt: T, auth: [], tables: { ...backup.tables, archives: [], archived_deals: [], archived_history: [], history: [] } };
  self.tables.deals = [...self.tables.deals, { id: "d1", doc: { codename: "Project Harbor" }, created_at: T, updated_at: T, updated_by: U1 }];
  self.tables.profiles = [prof[0]]; self.tables.deals[0].updated_by = U1;
  const here = { profiles: [prof[0]], provenance: true, tables: { profiles: [prof[0]], deals: [], bankers: [], notes: [], settings: [], history: [], restore_runs: [], snapshots: [],
    archives: [{ id: "a9", kind: "deal", record_id: "d1", restored_at: null }], archived_deals: [{ id: "d1", doc: {}, created_at: T, updated_at: T, updated_by: null, archive_id: "a9" }], archived_bankers: [], archived_notes: [], archived_history: [] } };
  const p3 = plan(self, here, { file: "same.enc" });
  ok("a note whose deal is in the trash here (and the note gone here) isn't planned; the preview says so and why", p3.errors.length === 0 && !p3.rows.notes.add.some((n) => n.id === "n1") && p3.heldParent.some((h) => h.id === "n1")
    && /1 note isn't written back because its deal or banker is in the trash here \(restore it from the trash, then run the restore again\): notes n1 \(deal d1\)\./.test(preview(p3)), p3.heldParent);
}

// ---- a stop message: one full stop, even when the database's own message ends with one
{ const sb = { rpc: () => Promise.resolve({ error: null }), from: () => ({ upsert: () => Promise.resolve({ error: { message: "This deal is no longer in the tracker, so nothing was added." } }), select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }) }) }) }) };
  let e = null; try { await apply(sb, { errors: [], conflicts: [], mode: { mode: "in-place" }, source: {}, provenance: { available: true }, rows: { bankers: { add: [{ id: "b1", doc: {} }], change: [], conflict: [], onlyHere: [] }, deals: { add: [], change: [], conflict: [], onlyHere: [] }, notes: { add: [], change: [], conflict: [], onlyHere: [] }, settings: { add: [], change: [], conflict: [], onlyHere: [] } } }); } catch (x) { e = x.message; }
  ok("a stop message ends the database's sentence with one full stop, not two", /so nothing was added\. Already written: bankers 0\./.test(e || "") && !/\.\./.test(e || ""), e); }

// ---- "newer here" at the database's precision (microseconds): a save a fraction of a millisecond after the backup's
// copy is a conflict, not a silent overwrite
{ const P1 = { id: U1, username: "corpdev1", display_name: "Corp Dev 1", role: "corpdev" };
  const row = (at, stage) => ({ id: "d1", doc: { codename: "Project Harbor", stage }, created_at: T, updated_at: at, updated_by: U1 });
  const mk = (fileAt, hereAt) => plan({ contents: 2, createdAt: T, auth: [], tables: { profiles: [P1], deals: [row(fileAt, "LOI")], bankers: [], notes: [], settings: [] } },
    { profiles: [P1], provenance: false, tables: { profiles: [P1], deals: [row(hereAt, "Diligence")], bankers: [], notes: [], settings: [] } }, { file: "same.enc" });
  const a = mk("2026-11-02T09:00:00.1234+00:00", "2026-11-02T09:00:00.123900+00:00");
  ok("newer here by less than a millisecond: a conflict, not a change", a.conflicts.length === 1 && a.rows.deals.change.length === 0, { c: a.conflicts, ch: a.rows.deals.change.length });
  const b2 = mk("2026-11-02T09:00:00.123900+00:00", "2026-11-02T09:00:00.1234+00:00");
  ok("older here by less than a millisecond: a change, as before", b2.conflicts.length === 0 && b2.rows.deals.change.length === 1);
  const c = mk("2026-11-02T09:00:00.5Z", "2026-11-02T10:00:00.5+01:00");
  ok("the same instant written with another offset: not newer", c.conflicts.length === 0 && c.rows.deals.change.length === 1); }

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
