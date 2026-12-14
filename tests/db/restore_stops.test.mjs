// Was a pending reproduction; fixed in scripts/restore-lib.mjs and kept as a regression suite. Found by
// tests/scripts/prop_backup_restore.test.mjs and shown here on the real migrations (a throwaway PostgreSQL, the
// backup's reader and the restore as the service role).
// Two cases where the preview said "Ready to restore" and the restore then stopped part of the way through. The fixes:
// remap() empties every person uuid column (UUID_COLUMNS) as null, and plan() holds back such a note and says so.
//
// 1. A trash entry made (or restored) by someone with no login in the replacement project.
//    remap() (scripts/restore-lib.mjs) empties the id of a person mapped to "gone". For history.changed_by and
//    snapshots.created_by it then turns "" into null; for archives.archived_by and archives.restored_by it does not,
//    and those are uuid columns: PostgreSQL refuses "" ("invalid input syntax for type uuid"). The restore stops at
//    "writing the trash (archives)" after the live tables are written, and stops there again on every run, so the
//    records the backup holds in its trash cannot be restored into that project unless the mapping is falsified.
//    Smallest fix: in remap(), `if (t === "archives") for (const e of out[t]) for (const k of ["archived_by",
//    "restored_by"]) if (e[k] === "") e[k] = null;`.
//
// 2. A note the backup holds whose deal is in the trash here, when the note itself is in neither place here.
//    plan() holds back records that are in the trash here (the deal, and its notes that went with it). A note that was
//    deleted here before its deal was moved to the trash is not in the trash, so it is planned as "to add"; the
//    database refuses a note on a trashed deal (0012, DD005) and the restore stops at the notes, after bankers and
//    deals are written (with --overwrite-newer, after newer deals here were overwritten). Running again stops again
//    until the deal is restored from the trash.
//    Smallest fix: in plan(), hold back (and list with the others) any note whose dealId or bankerId is held back or
//    is in the trash here and not in the tracker here.
import { startDb, skipWithoutPostgres, checker, LOGINS, lit } from "./harness.mjs";
import { restClient } from "./postgrest.mjs";
import { TABLES, dump } from "../../scripts/backup-lib.mjs";
import { plan, apply, readDestination, draftMap, GONE } from "../../scripts/restore-lib.mjs";

skipWithoutPostgres("db/restore_stops");
const { ok, done } = checker();
const j = (o) => JSON.stringify(o);
const must = (r, what) => { if (r && r.error) throw new Error(`${what}: ${r.error.code} ${r.error.message}`); return r; };
const ver = (db, t, id) => db.rows(`select updated_at from public.${t} where id = ${lit(id)}`)[0].updated_at;
const rpc = (q, fn, args) => q.rows(`select public.${fn}(${args}) as r`);
function project() { const db = startDb(); for (const f of db.migrationFiles()) { const r = db.applyFile(f); if (!r.ok) throw new Error(f + " " + j(r.error)); } db.seedLogins(); return db; }
const backupOf = async (db) => { const { tables } = await dump(restClient(db, "service"), TABLES); return { createdAt: new Date().toISOString(), contents: 2, auth: [], tables, projectHost: "a.example.test" }; };
const attempt = async (sb, p, opts) => { try { await apply(sb, p, opts); return null; } catch (e) { return e.message; } };
const dbs = [];
try {
  { // ---- 1. Corp Dev 2 moved Project Harbor to the trash; the replacement project has no Corp Dev 2
    const A = project(); dbs.push(A);
    const cd2 = A.q("corpdev2");
    must(cd2(`insert into public.deals (id, doc) values ('harbor', '{"codename":"Project Harbor"}')`), "deal");
    must(rpc(cd2, "archive_deal", `'harbor', ${lit(ver(A, "deals", "harbor"))}`), "archive");
    const b = await backupOf(A);
    const E = startDb(); dbs.push(E);
    for (const f of E.migrationFiles()) must({ error: E.applyFile(f).error }, f);
    const NEW = { ceo: "10000000-0000-4000-8000-00000000c001", corpdev: "10000000-0000-4000-8000-00000000d001" };
    const people = [["ceo", "ceo", "CEO", "ceo"], ["corpdev", "corpdev1", "Corp Dev 1", "corpdev"]];
    E.psql(`insert into auth.users (id, email, email_confirmed_at) values ${people.map(([k, u]) => `('${NEW[k]}', '${u}@example.test', now())`).join(", ")};`);
    must(E.q("service")(`insert into public.profiles (id, username, display_name, role) values ${people.map(([k, u, n, r]) => `('${NEW[k]}', '${u}', '${n}', '${r}')`).join(", ")}`), "profiles");
    const sb = restClient(E, "service"), dest = await readDestination(sb, dump), draft = draftMap(b, dest, { file: "test.enc" });
    const map = { ...draft, status: "confirmed", users: draft.users.map((u) => (u.new ? u : { ...u, new: GONE })) };   // Corp Dev 2: gone
    const p = plan(b, dest, { map, file: "test.enc" });
    ok("1: the preview is ready to restore, with the trash entry to write back", p.errors.length === 0 && p.trash.add.length === 1, { errors: p.errors });
    const stopped = await attempt(sb, p, {});
    ok("1: the restore finishes", stopped === null, stopped);
    ok("1: Project Harbor is in the replacement project's trash, moved there by nobody known", j(E.rows(`select record_id, archived_by from public.archives`)) === j([{ record_id: "harbor", archived_by: null }]) && E.rows(`select count(*)::int n from public.archived_deals where id = 'harbor'`)[0].n === 1, E.rows(`select record_id, archived_by from public.archives`));
  }
  { // ---- 2. In place: the backup has Project Lumen with two notes; since then one note was deleted and Lumen moved to the trash
    const C = project(); dbs.push(C);
    const cd = C.q("corpdev");
    must(cd(`insert into public.deals (id, doc) values ('lumen', '{"codename":"Project Lumen"}')`), "deal");
    must(cd(`insert into public.notes (id, doc) values ('n1', '{"kind":"Update","text":"first","dealId":"lumen"}'), ('n2', '{"kind":"Update","text":"second","dealId":"lumen"}')`), "notes");
    const b = await backupOf(C);
    must(cd(`delete from public.notes where id = 'n1'`), "delete n1");
    must(rpc(cd, "archive_deal", `'lumen', ${lit(ver(C, "deals", "lumen"))}`), "archive lumen");
    const sb = restClient(C, "service"), p = plan(b, await readDestination(sb, dump), { file: "test.enc" });
    ok("2: the preview is ready to restore", p.errors.length === 0, p.errors);
    const stopped = await attempt(sb, p, {});
    ok("2: the restore finishes, or the preview had said what stops it (it wrote nothing it then had to stop on)", stopped === null, stopped);
    ok("2: the note of the trashed deal was not written into the tracker", C.rows(`select count(*)::int n from public.notes where id = 'n1'`)[0].n === 0);
  }
} finally { for (const d of dbs) d.close(); }
done();
