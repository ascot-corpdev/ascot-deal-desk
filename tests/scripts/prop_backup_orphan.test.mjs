// Was a pending reproduction, now a regression suite: fixed by reading notes before deals and bankers (dump(),
// scripts/backup-lib.mjs, readOrder). Found by tests/scripts/prop_backup_restore.test.mjs. What used to happen:
//
// A backup can hold a note without the deal it is on.
//
// dump() (scripts/backup-lib.mjs) reads the tables one after another: deals, then bankers, then notes. It reads again
// when the trash moved meanwhile, and only then. A deal added after "deals" was read, with a note added to it before
// "notes" is read, leaves the file with the note and not its deal: a project that never existed. Restored, the note
// points at nothing. The window is the few milliseconds between two of the backup's requests, and the next backup
// has both, so this is small; it is here because "the file is a consistent project or the backup is refused" is the
// claim. The same holds for a note on a banker added meanwhile.
//
// Smallest fix: read the tables that point at others first (notes before deals and bankers; the file's layout need not
// change): a parent added meanwhile is then simply in the file without its newest note, which is a state the project
// was in.
import { simProject } from "./sim-supabase.mjs";
import { dump, TABLES } from "../../scripts/backup-lib.mjs";
import { plan, apply, readDestination } from "../../scripts/restore-lib.mjs";

let pass = 0, fail = 0; const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("FAIL " + n + "  " + JSON.stringify(x)); } };
const U = "aaaaaaaa-0000-4000-8000-000000000002", at = "2026-11-02T09:00:00.000Z";
const empty = () => ({ deals: [], bankers: [], notes: [], history: [], settings: [], archives: [], archived_deals: [], archived_bankers: [], archived_notes: [], archived_history: [], snapshots: [] });
const profiles = [{ id: U, username: "corpdev1", display_name: "A. Chen", role: "corpdev", created_at: at }];
const src = simProject({ users: [{ id: U }], tables: { ...empty(), profiles,
  deals: [{ id: "d1", doc: { codename: "Project Harbor" }, created_at: at, updated_at: at, updated_by: U }],
  notes: [{ id: "n1", doc: { kind: "Call", dealId: "d1", text: "Management call booked." }, created_at: at, updated_at: at, updated_by: U }] } });
let done = false;
src.P.onRequest = (e) => {   // while the backup reads bankers (deals are read, notes are not yet): a new deal, and its first note
  if (e.method !== "select" || e.table !== "bankers" || done) return; done = true;
  src.ops.add("deals", { id: "d2", doc: { codename: "Project Lumen" } }, U);
  src.ops.add("notes", { id: "n2", doc: { kind: "Call", dealId: "d2", text: "First call with the seller." } }, U);
};
const { tables, attempts } = await dump(src.sb, TABLES);
const orphans = tables.notes.filter((n) => n.doc.dealId && !tables.deals.some((d) => d.id === n.doc.dealId) && !tables.archived_deals.some((d) => d.id === n.doc.dealId));
ok("the change happened while the backup read, and the backup did not read again", done && attempts === 1, { done, attempts });
ok("every note in the file is on a deal the file holds", orphans.length === 0, { deals: tables.deals.map((d) => d.id), notes: tables.notes.map((n) => [n.id, n.doc.dealId]) });
// restored into an empty project, the note points at a deal that isn't there
const dst = simProject({ users: [{ id: U }], tables: { ...empty(), profiles } });
await apply(dst.sb, plan({ contents: 2, createdAt: at, auth: [], tables }, await readDestination(dst.sb, dump), { file: "x.enc" }), {});
ok("restored, every note is on a deal that is there", dst.db.notes.every((n) => dst.db.deals.some((d) => d.id === n.doc.dealId)), dst.db.notes.map((n) => [n.id, n.doc.dealId]));
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
