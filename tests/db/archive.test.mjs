// The trash (supabase/migrations/0012_archive.sql) on the real migrations and policies, in the throwaway database:
// archive_deal, archive_banker and restore_archive under every login; a deal with more than 1,000 notes moved and put
// back with every row byte for byte as it was (documents, created_at, updated_at, updated_by, history rows and their
// ids) apart from the two history lines it means to add; a failure injected half way through leaves everything as it
// was; a stale confirmation; archiving and restoring twice; linked bankers; someone editing (or asking a question) at
// the same moment, from a second connection; an old page's delete; the CEO and anonymous callers never reaching the
// trash by any route; the service role (the weekly digest) not seeing trashed rows; and the rollback in the
// migration's header, run for real.
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startDb, skipWithoutPostgres, checker, ROOT, LOGINS, lit, claimsFor } from "./harness.mjs";
import { HAS_0018 } from "./permission-matrix.mjs";

skipWithoutPostgres("db/archive");
const { ok, done } = checker();
const MIG = join(ROOT, "supabase", "migrations", "0012_archive.sql");
const must = (r, what) => { if (r && r.error) throw new Error(`${what}: ${r.error.code} ${r.error.message}`); return r; };
const j = (o) => JSON.stringify(o);

/** Every row of the four tables as stored (all columns), in a fixed order, for byte-for-byte comparison. */
function snapshot(db) {
  const t = (sql) => db.rows(sql);
  return {
    deals: t(`select id, doc::text as doc, created_at, updated_at, updated_by from public.deals order by id`),
    bankers: t(`select id, doc::text as doc, created_at, updated_at, updated_by from public.bankers order by id`),
    notes: t(`select id, doc::text as doc, created_at, updated_at, updated_by from public.notes order by id`),
    history: t(`select id, tbl, record_id, op, changes::text as changes, changed_at, changed_by from public.history order by id`),
    archives: t(`select id from public.archives order by id`),
    archived: t(`select (select count(*) from public.archived_deals)::int d, (select count(*) from public.archived_bankers)::int b, (select count(*) from public.archived_notes)::int n, (select count(*) from public.archived_history)::int h`)[0],
  };
}
const sameSnap = (a, b) => j(a) === j(b);
const diffSnap = (a, b) => Object.keys(a).filter((k) => j(a[k]) !== j(b[k]));
const version = (db, table, id) => db.rows(`select updated_at from public.${table} where id = ${lit(id)}`)[0]?.updated_at;
const rpc = (q, fn, args) => q.rows(`select public.${fn}(${args}) as r`);

/** A second connection (as a login) that runs sql in one transaction and holds it open for `hold` seconds. */
function background(db, who, sql, hold) {
  const { role, claims } = claimsFor(who);
  const text = `begin;\nset local role ${role};\nset local "request.jwt.claims" to ${lit(JSON.stringify(claims))};\n${sql};\nselect pg_sleep(${hold});\ncommit;\n`;
  const p = spawn(join(db.bin, "psql"), ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-h", db.sock, "-p", String(db.port), "-U", "authenticator", "-d", "postgres", "-f", "-"],
    { env: { PATH: process.env.PATH || "/usr/bin:/bin", LANG: "C.UTF-8", TZ: "UTC" } });
  let err = ""; p.stderr.on("data", (d) => { err += d; });
  p.stdin.end(text);
  return new Promise((res) => p.on("close", (code) => res({ code, err })));
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Harbor: 1,190 Corp Dev notes, 3 CEO question threads (question, answer, a follow-up on one), 2 alert records, a
 *  call; a banker linked to Harbor and Lumen with notes of their own; history from edits by two people. */
function seed(db) {
  const cd = db.q("corpdev"), cd2 = db.q("corpdev2"), ceo = db.q("ceo"), svc = db.q("service");
  must(cd(`insert into public.bankers (id, doc) values ('b1', '{"name":"A. Chen","firm":"Northwind Holdings"}'), ('b2', '{"name":"Ann Lee","firm":"Tarrow Mutual"}')`), "bankers");
  must(cd(`insert into public.deals (id, doc) values ('harbor', '{"codename":"Project Harbor","target":"Calloway Insurance Co","stage":"Screening","bankerIds":["b1"]}'), ('lumen', '{"codename":"Project Lumen","stage":"LOI","bankerIds":["b1","b2"]}'), ('summit', '{"codename":"Project Summit","stage":"NDA signed"}')`), "deals");
  must(cd2(`update public.deals set doc = doc || '{"stage":"LOI","ev":310}' where id = 'harbor'`), "edit 1");
  must(cd(`update public.deals set doc = doc || '{"nextStep":"Reserve review"}' where id = 'harbor'`), "edit 2");
  must(cd(`insert into public.notes (id, doc) select 'h' || lpad(g::text, 5, '0'), jsonb_build_object('kind', 'Update', 'text', 'made-up note ' || g, 'dealId', 'harbor', 'createdAt', 1700000000000 + g) from generate_series(1, 1190) g`), "notes");
  for (const i of [1, 2, 3]) {
    must(ceo(`insert into public.notes (id, doc) values ('q${i}', ${lit(j({ kind: "Question", text: `Where are we on price, part ${i}?`, dealId: "harbor", authorId: LOGINS.ceo.id, authorName: "CEO", createdAt: Date.now() }))})`), "question");
    must(cd(`insert into public.notes (id, doc) values ('a${i}', ${lit(j({ kind: "Answer", text: `Answer ${i}`, dealId: "harbor", replyTo: `q${i}` }))})`), "answer");
  }
  must(ceo(`insert into public.notes (id, doc) values ('q1f', ${lit(j({ kind: "Question", text: "And the timing?", dealId: "harbor", replyTo: "q1", authorId: LOGINS.ceo.id, authorName: "CEO", createdAt: Date.now() }))})`), "follow-up");
  must(svc(`insert into public.notes (id, doc) values ('al1', '{"kind":"Alert","dealId":"harbor","to":["ann.lee@example.test"],"count":1}'), ('al2', '{"kind":"Alert","dealId":"harbor","to":["ann.lee@example.test"],"count":1}')`), "alerts");
  must(cd(`insert into public.notes (id, doc) values ('c1', '{"kind":"Call","text":"Call with seller","dealId":"harbor"}'), ('l1', '{"kind":"Update","text":"Lumen note","dealId":"lumen"}'), ('bn1', '{"kind":"Call","text":"Coffee","bankerId":"b1"}'), ('bn2', '{"kind":"Email","text":"Sent teaser","bankerId":"b1"}')`), "more notes");
  must(cd2(`update public.bankers set doc = doc || '{"relationship":"Strong"}' where id = 'b1'`), "banker edit");
}

const db = startDb();
try {
  const applied = db.applyMigrations();
  ok("every migration applies, 0012 included", applied.every((r) => r.ok) && applied.some((r) => r.file === "0012_archive.sql"), applied.filter((r) => !r.ok));
  db.seedLogins();
  seed(db);
  const cd = db.q("corpdev"), cd2 = db.q("corpdev2"), ceo = db.q("ceo"), nop = db.q("noprofile"), anon = db.q("anon"), svc = db.q("service");
  const harborNotes = db.rows(`select count(*)::int n from public.notes where doc->>'dealId' = 'harbor'`)[0].n;
  ok("Harbor has more than 1,000 notes (questions, answers, a follow-up, alerts, a call)", harborNotes === 1190 + 7 + 2 + 1, harborNotes);
  const s0 = snapshot(db);

  // ---------- who may call the functions ----------
  const v0 = version(db, "deals", "harbor");
  for (const [who, q] of [["ceo", ceo], ["noprofile", nop], ["anon", anon]]) {
    const r = rpc(q, "archive_deal", `'harbor', ${lit(v0)}`);
    ok(`${who}: archive_deal is refused (42501) and nothing changes`, r.error?.code === "42501" && sameSnap(snapshot(db), s0), r.error);
    const b = rpc(q, "archive_banker", `'b1', ${lit(version(db, "bankers", "b1"))}`);
    ok(`${who}: archive_banker is refused (42501)`, b.error?.code === "42501", b.error);
    const s = rpc(q, "restore_archive", `'anything'`);
    ok(`${who}: restore_archive is refused (42501) before it can say whether an entry exists`, s.error?.code === "42501", s.error);
  }
  for (const fn of ["trash_archive('deal', 'harbor', null, null, 'trash')", "trash_restore('x', null)"]) {
    ok(`no login can call the inner function ${fn.split("(")[0]} directly`, ["corpdev", "ceo", "noprofile", "anon"].every((w) => db.q(w).rows(`select public.${fn}`).error?.code === "42501") && sameSnap(snapshot(db), s0));
  }

  // ---------- a stale confirmation ----------
  let r = rpc(cd, "archive_deal", `'harbor', '2026-01-01T00:00:00Z'`);
  ok("a stale expected_updated_at is refused with DD001, saying someone saved it, and nothing changes", r.error?.code === "DD001" && /saved this deal after you opened it/.test(r.error.message) && sameSnap(snapshot(db), s0), r.error);
  r = rpc(cd, "archive_deal", `'harbor', null`);
  ok("no expected_updated_at at all is refused too (DD001)", r.error?.code === "DD001" && sameSnap(snapshot(db), s0), r.error);
  r = rpc(cd, "archive_deal", `'nosuch', now()`);
  ok("a deal that isn't there: DD003", r.error?.code === "DD003", r.error);

  // ---------- a failure half way through changes nothing ----------
  db.sql(`create sequence if not exists public.boom_seq; create or replace function public.boom() returns trigger language plpgsql as $$ begin if nextval('public.boom_seq') = 500 then raise exception 'injected failure on the 500th note'; end if; return new; end $$;
          grant usage on sequence public.boom_seq to public;
          create trigger boom before insert on public.archived_notes for each row execute function public.boom();`, "supabase_admin");
  r = rpc(cd, "archive_deal", `'harbor', ${lit(v0)}`);
  ok("a failure injected on the 500th note moved: the call fails", !!r.error && /500th note/.test(r.error.message), r.error);
  const sFail = snapshot(db);
  ok("and nothing changed: every deal, banker, note and history row is as it was; no trash entry; nothing in the archive tables", sameSnap(sFail, s0), diffSnap(sFail, s0));
  db.sql(`drop trigger boom on public.archived_notes;`, "supabase_admin");

  // ---------- moving Harbor to the trash ----------
  r = rpc(cd, "archive_deal", `'harbor', ${lit(v0)}`);
  ok("Corp Dev moves Harbor to the trash with the version they saw", !r.error && r.rows[0].r.record_id === "harbor", r.error);
  const entry = r.rows?.[0]?.r || {};
  ok("the answer names the trash entry, the deal and what went with it (1 deal, 1,191 notes, 3 question threads, 2 alert records)",
    /^a[0-9a-f]{32}$/.test(entry.archive_id) && entry.name === "Project Harbor" && entry.counts.deals === 1 && entry.counts.notes === 1191 && entry.counts.questions === 3 && entry.counts.qa === 7 && entry.counts.alerts === 2 && entry.counts.allNotes === 1200, entry);
  const arow = db.rows(`select * from public.archives where id = ${lit(entry.archive_id)}`)[0];
  ok("one trash entry: who (Corp Dev 1), when, kind, the name and target at the time, how", arow.archived_by === LOGINS.corpdev.id && arow.kind === "deal" && arow.record_id === "harbor" && arow.name === "Project Harbor" && arow.subtitle === "Calloway Insurance Co" && arow.via === "trash" && arow.restored_at === null, arow);
  ok("every Harbor note left the notes table (found in the database, none left behind) and only Harbor's", db.rows(`select count(*)::int n from public.notes where doc->>'dealId' = 'harbor' or id like 'q%' or id like 'a%'`)[0].n === 0 && db.rows(`select count(*)::int n from public.notes`)[0].n === s0.notes.length - 1200, db.rows(`select count(*)::int n from public.notes`));
  ok("Harbor's change history went with it (none left under its id), plus one \"moved to the trash\" line", db.rows(`select count(*)::int n from public.history where record_id = 'harbor'`)[0].n === 0 && db.rows(`select op, changed_by from public.archived_history where record_id = 'harbor' order by id desc limit 1`)[0].op === "archive");
  ok("Lumen, Summit, the bankers and their notes are untouched", j(snapshot(db).bankers) === j(s0.bankers) && j(snapshot(db).deals) === j(s0.deals.filter((d) => d.id !== "harbor")));
  r = rpc(cd, "archive_deal", `'harbor', ${lit(v0)}`);
  ok("moving it again: DD002 already in the trash, nothing changes", r.error?.code === "DD002" && db.rows(`select count(*)::int n from public.archives`)[0].n === 1, r.error);

  // ---------- nobody but Corp Dev sees anything in the trash, by any route ----------
  for (const [who, q] of [["ceo", ceo], ["noprofile", nop]]) {
    ok(`${who}: Harbor is simply absent from deals, notes and history`, ["deals", "notes", "history"].every((t) => q.rows(`select 1 from public.${t} where ${t === "history" ? "record_id" : t === "notes" ? "doc->>'dealId'" : "id"} = 'harbor'`).rows.length === 0));
    ok(`${who}: the trash entries read as empty`, q.rows(`select * from public.archives`).rows?.length === 0);
    ok(`${who}: the archived rows can't be read at all (no grant)`, ["archived_bankers", "archived_notes", "archived_history", ...(HAS_0018 ? [] : ["archived_deals"])].every((t) => q.rows(`select * from public.${t}`).error?.code === "42501"));
    // 0018 grants signed-in logins the read on archived_deals for Year in review; its policy admits Corp Dev only
    if (HAS_0018) ok(`${who}: the trashed deals read as empty (0018's policy admits Corp Dev only)`, (() => { const r = q.rows(`select * from public.archived_deals`); return !r.error && r.rows.length === 0; })());
  }
  ok("anon: no grant on any trash table", ["archives", "archived_deals", "archived_bankers", "archived_notes", "archived_history"].every((t) => anon.rows(`select * from public.${t}`).error?.code === "42501"));
  ok("Corp Dev reads the trash entries, but not the archived notes, bankers or history (only the functions do)", cd.rows(`select id from public.archives`).rows.length === 1 && ["archived_notes", "archived_bankers", "archived_history"].every((t) => cd.rows(`select * from public.${t}`).error?.code === "42501"));
  ok(HAS_0018 ? "0018: Corp Dev reads the trashed deal itself, joined to its trash entry (Year in review)" : "without 0018: Corp Dev can't read the trashed deal itself (no grant)", HAS_0018
    ? (() => { const r = cd.rows(`select d.id, d.doc->>'codename' as c, a.archived_at from public.archived_deals d join public.archives a on a.id = d.archive_id`); return !r.error && r.rows.length === 1 && r.rows[0].id === "harbor" && !!r.rows[0].archived_at; })()
    : cd.rows(`select * from public.archived_deals`).error?.code === "42501");
  ok("no view in public exposes anything (there are none)", db.rows(`select count(*)::int n from pg_views where schemaname = 'public'`)[0].n === 0);
  ok("no login can write a trash table directly", ["corpdev", "ceo", "noprofile", "anon"].every((w) => db.q(w, { rollback: true }).count(`insert into public.archives (id, kind, record_id) values ('x', 'deal', 'harbor')`).error?.code === "42501"
    && db.q(w, { rollback: true }).count(`delete from public.archives`).error?.code === "42501"));
  ok("the service role (the weekly digest, an old one included) reads no trashed deal, note or history row", ["deals", "notes", "history"].every((t) => svc.rows(`select 1 from public.${t} where ${t === "history" ? "record_id" : t === "notes" ? "doc->>'dealId'" : "id"} = 'harbor'`).rows.length === 0));

  // ---------- nothing new may point into the trash ----------
  r = ceo(`insert into public.notes (id, doc) values ('q9', ${lit(j({ kind: "Question", text: "Still on?", dealId: "harbor", authorId: LOGINS.ceo.id, authorName: "CEO", createdAt: Date.now() }))})`);
  ok("the CEO can't ask a question on a deal in the trash (refused, wording doesn't say \"trash\")", !r.ok && !/trash/i.test(r.error.message), r.error);
  r = cd(`insert into public.notes (id, doc) values ('n9', '{"kind":"Update","text":"late note","dealId":"harbor"}')`);
  ok("Corp Dev can't add a note to a deal in the trash (DD005)", r.error?.code === "DD005", r.error);
  r = cd(`insert into public.deals (id, doc) values ('harbor', '{"codename":"Project Harbor"}') on conflict (id) do update set doc = excluded.doc`);
  ok("saving a record with a trashed id (an old page's \"Recreate it\") is refused with DD006: restore it instead", r.error?.code === "DD006", r.error);
  r = svc(`insert into public.notes (id, doc) values ('h00001', '{"kind":"Update","text":"copy","dealId":"lumen"}')`);
  ok("even the service role (a restore from a backup) can't put a trashed id back into the live tracker", r.error?.code === "DD006", r.error);

  // ---------- restoring ----------
  r = rpc(ceo, "restore_archive", lit(entry.archive_id));
  ok("the CEO can't restore (42501)", r.error?.code === "42501");
  // a failure half way through a restore changes nothing either
  db.sql(`select setval('public.boom_seq', 1, false);
          create or replace function public.boom_restore() returns trigger language plpgsql as $$ begin
            if exists (select 1 from deal_desk_private.trash_restoring t where t.txid = txid_current()) and nextval('public.boom_seq') = 500 then raise exception 'injected failure on the 500th note'; end if; return new; end $$;
          create trigger boom before insert on public.notes for each row execute function public.boom_restore();`, "supabase_admin");
  const sTrash = snapshot(db);
  r = rpc(cd2, "restore_archive", lit(entry.archive_id));
  ok("a failure injected on the 500th note put back: the restore fails and nothing changed (still in the trash)", /500th note/.test(r.error?.message || "") && sameSnap(snapshot(db), sTrash), r.error || diffSnap(snapshot(db), sTrash));
  db.sql(`drop trigger boom on public.notes;`, "supabase_admin");
  r = rpc(cd2, "restore_archive", lit(entry.archive_id));
  const rest = r.rows?.[0]?.r || {};
  ok("Corp Dev 2 restores it: status restored, same counts", !r.error && rest.status === "restored" && rest.record_id === "harbor" && rest.counts.allNotes === 1200 && rest.restored_by === LOGINS.corpdev2.id, r.error || rest);
  const s1 = snapshot(db);
  ok("every deal, banker and note is byte for byte as before (doc, created_at, updated_at, updated_by)", j(s1.deals) === j(s0.deals) && j(s1.bankers) === j(s0.bankers) && j(s1.notes) === j(s0.notes), diffSnap(s1, s0));
  ok("Harbor's updated_at is the version it had (so the page's compare-and-set saves stay correct)", version(db, "deals", "harbor") === v0);
  const newH = s1.history.filter((h) => !s0.history.some((x) => x.id === h.id));
  ok("every history row is back with its own id, unchanged", s0.history.every((h) => j(s1.history.find((x) => x.id === h.id)) === j(h)));
  ok("exactly two new history lines: \"moved to the trash\" by Corp Dev 1, then \"restored\" by Corp Dev 2, never a delete or an insert",
    newH.length === 2 && newH[0].op === "archive" && newH[0].changed_by === LOGINS.corpdev.id && newH[1].op === "restore" && newH[1].changed_by === LOGINS.corpdev2.id && newH[0].changed_at === arow.archived_at
    && JSON.parse(newH[0].changes)["In the trash"].to === "yes" && JSON.parse(newH[1].changes)["In the trash"].to === "no", newH);
  ok("the archive tables are empty again; the trash entry is marked restored, by whom and when", j(s1.archived) === j({ d: 0, b: 0, n: 0, h: 0 }) && db.rows(`select restored_by from public.archives`)[0].restored_by === LOGINS.corpdev2.id);
  ok("the CEO sees Harbor again, with their questions", ceo.rows(`select id from public.notes where doc->>'kind' = 'Question'`).rows.length === 4 && ceo.rows(`select 1 from public.deals where id = 'harbor'`).rows.length === 1);
  const sAgain = snapshot(db);
  r = rpc(cd, "restore_archive", lit(entry.archive_id));
  ok("restoring twice: the second call changes nothing and says it was already restored (by whom)", !r.error && r.rows[0].r.status === "already_restored" && r.rows[0].r.restored_by === LOGINS.corpdev2.id && sameSnap(snapshot(db), sAgain), r.error || r.rows);
  r = rpc(cd, "restore_archive", `'nosuch'`);
  ok("restoring an entry that doesn't exist: DD003", r.error?.code === "DD003");
  ok("the restored deal can be saved again with the version from before it went to the trash (compare-and-set)", cd.count(`update public.deals set doc = doc || '{"priority":"High"}' where id = 'harbor' and updated_at = ${lit(v0)}`).n === 1);

  // ---------- a banker, and the deals that link to them ----------
  const vb = version(db, "bankers", "b1");
  r = rpc(cd, "archive_banker", `'b1', ${lit(vb)}`);
  const be = r.rows?.[0]?.r || {};
  ok("Corp Dev moves A. Chen to the trash: the banker and their 2 notes go, the trash entry remembers the linked deals", !r.error && be.counts.bankers === 1 && be.counts.allNotes === 2 && j(be.links) === j({ deals: ["harbor", "lumen"] }) && db.rows(`select count(*)::int n from public.notes where doc->>'bankerId' = 'b1'`)[0].n === 0, r.error || be);
  ok("and its counts say how many deals link to the banker (2), in the answer and in the stored trash entry", be.counts?.linkedDeals === 2 && db.rows(`select (counts->>'linkedDeals')::int n from public.archives where id = ${lit(be.archive_id)}`)[0]?.n === 2, be.counts);
  ok("the linked deals are not rewritten: they keep b1 in bankerIds and their version", db.rows(`select id from public.deals where doc->'bankerIds' ? 'b1' order by id`).map((x) => x.id).join() === "harbor,lumen");
  must(cd2(`update public.deals set doc = doc || '{"stage":"Diligence"}' where id = 'lumen'`), "edit lumen");
  const lumenAfterEdit = db.rows(`select doc::text d, updated_at from public.deals where id = 'lumen'`)[0];
  // Harbor goes to the trash too, while its banker is there
  const vh = version(db, "deals", "harbor");
  const he = rpc(cd, "archive_deal", `'harbor', ${lit(vh)}`).rows[0].r;
  r = rpc(cd, "restore_archive", lit(he.archive_id));
  ok("restoring a deal whose banker is still in the trash: restored, and the answer names the banker in the trash with its entry (to offer a restore)", !r.error && j(r.rows[0].r.flags.bankersInTrash) === j([{ name: "A. Chen", bankerId: "b1", archiveId: be.archive_id }]), r.error || r.rows);
  ok("and the deal keeps the link to the trashed banker", db.rows(`select 1 from public.deals where id = 'harbor' and doc->'bankerIds' ? 'b1'`).length === 1);
  r = rpc(cd, "restore_archive", lit(be.archive_id));
  ok("restoring the banker after a linked deal was edited: nothing to merge, Lumen's edit is untouched, the links are back exactly", !r.error && r.rows[0].r.status === "restored" && j(db.rows(`select doc::text d, updated_at from public.deals where id = 'lumen'`)[0]) === j(lumenAfterEdit)
    && db.rows(`select id from public.deals where doc->'bankerIds' ? 'b1' order by id`).map((x) => x.id).join() === "harbor,lumen" && j(r.rows[0].r.flags.dealsUnlinked) === "[]", r.error || r.rows);

  // ---------- someone saves, or asks a question, at the same moment (a second connection) ----------
  const vh2 = version(db, "deals", "harbor");
  let bg = background(db, "corpdev2", `update public.deals set doc = doc || '{"nextStep":"Edited at the same moment"}' where id = 'harbor'`, 1.5);
  await sleep(400);
  r = rpc(cd, "archive_deal", `'harbor', ${lit(vh2)}`);
  const bgr = await bg;
  ok("Corp Dev 2 saves Harbor while Corp Dev 1 confirms the move: the move waits, then is refused (DD001) and their edit is kept", bgr.code === 0 && r.error?.code === "DD001" && db.rows(`select doc->>'nextStep' s from public.deals where id = 'harbor'`)[0].s === "Edited at the same moment", { bg: bgr, err: r.error });
  const vh3 = version(db, "deals", "harbor");
  bg = background(db, "ceo", `insert into public.notes (id, doc) values ('q7', ${lit(j({ kind: "Question", text: "Asked at the same moment", dealId: "harbor", authorId: LOGINS.ceo.id, authorName: "CEO", createdAt: Date.now() }))})`, 1.5);
  await sleep(400);
  r = rpc(cd, "archive_deal", `'harbor', ${lit(vh3)}`);
  const bgq = await bg;
  ok("a CEO question committed while the move waits goes to the trash with the deal (never left behind)", bgq.code === 0 && !r.error && db.rows(`select count(*)::int n from public.notes where id = 'q7'`)[0].n === 0 && db.rows(`select count(*)::int n from public.archived_notes where id = 'q7'`)[0].n === 1, { bg: bgq, err: r.error });
  must(rpc(cd, "restore_archive", lit(r.rows[0].r.archive_id)), "restore after race");

  // ---------- the same for a banker, and what else the mutation pass (tests/tools/mutate.mjs) found unpinned ----------
  // Each check here failed to exist: a planted bug (a lock on the banker's row removed, the version check loosened, a
  // reply left behind, bankers left out of the clash check, the trash entry read without a lock) passed every suite.
  { const vb2 = version(db, "bankers", "b2");
    bg = background(db, "corpdev2", `update public.bankers set doc = doc || '{"relationship":"Edited at the same moment"}' where id = 'b2'`, 1.5);
    await sleep(400);
    r = rpc(cd, "archive_banker", `'b2', ${lit(vb2)}`);
    const bgb = await bg;
    ok("Corp Dev 2 saves a banker while Corp Dev 1 confirms the move: the move waits, then is refused (DD001) and their edit is kept", bgb.code === 0 && r.error?.code === "DD001" && db.rows(`select doc->>'relationship' s from public.bankers where id = 'b2'`)[0]?.s === "Edited at the same moment"
      && db.rows(`select count(*)::int n from public.archives where record_id = 'b2' and restored_at is null`)[0].n === 0, { bg: bgb, err: r.error });
    bg = background(db, "corpdev2", `insert into public.notes (id, doc) values ('bn7', '{"kind":"Call","text":"Logged at the same moment","bankerId":"b2"}')`, 1.5);
    await sleep(400);
    r = rpc(cd, "archive_banker", `'b2', ${lit(version(db, "bankers", "b2"))}`);
    const bgn = await bg, eb2 = r.rows?.[0]?.r?.archive_id;
    ok("a note on a banker committed while the move waits goes to the trash with the banker (never left behind)", bgn.code === 0 && !r.error && db.rows(`select count(*)::int n from public.notes where id = 'bn7'`)[0].n === 0 && db.rows(`select count(*)::int n from public.archived_notes where id = 'bn7' and archive_id = ${lit(eb2)}`)[0].n === 1, { bg: bgn, err: r.error });
    // a clash on restore, for a banker
    db.sql(`set session_replication_role = replica; insert into public.bankers (id, doc) values ('b2', '{"name":"Ann Lee (made again)"}');`, "supabase_admin");
    const sBk = snapshot(db);
    r = rpc(cd, "restore_archive", lit(eb2));
    ok("restoring a banker when one with the same id is in the tracker: DD004, naming it, nothing changed", r.error?.code === "DD004" && /Ann Lee can't be restored: a record is already in the tracker with the same id\. Nothing was changed\./.test(r.error.message) && sameSnap(snapshot(db), sBk), r.error);
    db.sql(`set session_replication_role = replica; delete from public.bankers where id = 'b2';`, "supabase_admin");
    // two people restore the same entry at the same moment
    bg = background(db, "corpdev2", `select public.restore_archive(${lit(eb2)})`, 1.5);
    await sleep(400);
    r = rpc(cd, "restore_archive", lit(eb2));
    const bgr2 = await bg;
    ok("two people restore the same entry at the same moment: the second waits, then is told it was already restored and by whom; the banker and their notes are back once", bgr2.code === 0 && !r.error && r.rows[0].r.status === "already_restored" && r.rows[0].r.restored_by === LOGINS.corpdev2.id
      && db.rows(`select count(*)::int n from public.bankers where id = 'b2'`)[0].n === 1 && db.rows(`select count(*)::int n from public.notes where id = 'bn7'`)[0].n === 1 && db.rows(`select count(*)::int n from public.archived_notes`)[0].n === 0, { bg: bgr2, err: r.error, rows: r.rows });
    // the version must be the record's own: one it never had is refused, whichever side of it
    const sLater = snapshot(db);
    r = rpc(cd, "archive_deal", `'summit', ${lit(version(db, "deals", "summit"))}::timestamptz + interval '1 second'`);
    ok("an expected_updated_at later than the record's own is refused too (DD001): the check is for the same version, not for none newer", r.error?.code === "DD001" && sameSnap(snapshot(db), sLater), r.error);
    // a reply found only by its replyTo (no dealId of its own) goes with the question's deal, and comes back with it
    must(cd(`insert into public.deals (id, doc) values ('kestrel', '{"codename":"Project Kestrel","stage":"Screening"}')`), "kestrel");
    must(ceo(`insert into public.notes (id, doc) values ('qk', ${lit(j({ kind: "Question", text: "Is Kestrel still live?", dealId: "kestrel", authorId: LOGINS.ceo.id, authorName: "CEO", createdAt: Date.now() }))})`), "qk");
    must(cd(`insert into public.notes (id, doc) values ('ak', '{"kind":"Answer","text":"Yes, bids are due in March.","replyTo":"qk"}')`), "ak");
    const ek = rpc(cd, "archive_deal", `'kestrel', ${lit(version(db, "deals", "kestrel"))}`), ekr = ek.rows?.[0]?.r || {};
    ok("a reply that carries only replyTo (no dealId of its own) goes to the trash with the question's deal, and is counted", !ek.error && db.rows(`select count(*)::int n from public.notes where id in ('qk', 'ak')`)[0].n === 0
      && db.rows(`select count(*)::int n from public.archived_notes where id in ('qk', 'ak') and archive_id = ${lit(ekr.archive_id)}`)[0].n === 2 && ekr.counts?.allNotes === 2 && ekr.counts?.qa === 2 && ekr.counts?.questions === 1, ek.error || ekr);
    must(rpc(cd, "restore_archive", lit(ekr.archive_id)), "restore kestrel");
    ok("and it comes back with the deal", db.rows(`select count(*)::int n from public.notes where id in ('qk', 'ak')`)[0].n === 2 && db.rows(`select count(*)::int n from public.archived_notes`)[0].n === 0); }

  // ---------- a clash on restore refuses and changes nothing ----------
  const ce = rpc(cd, "archive_deal", `'summit', ${lit(version(db, "deals", "summit"))}`).rows[0].r;
  db.sql(`set session_replication_role = replica; insert into public.deals (id, doc) values ('summit', '{"codename":"Summit (made again)"}');`, "supabase_admin");
  const sClash = snapshot(db);
  r = rpc(cd, "restore_archive", lit(ce.archive_id));
  ok("restoring when a record with the same id is in the tracker: DD004, says which, nothing changed", r.error?.code === "DD004" && /Project Summit can't be restored: a record is already in the tracker/.test(r.error.message) && sameSnap(snapshot(db), sClash), r.error);
  db.sql(`set session_replication_role = replica; delete from public.deals where id = 'summit';`, "supabase_admin");
  must(rpc(cd, "restore_archive", lit(ce.archive_id)), "restore summit");

  // ---------- an old copy of the page that still deletes ----------
  const sOld = snapshot(db);
  r = cd.count(`delete from public.notes where id = 'l1'`);
  ok("deleting a single note stays a real delete (unchanged)", r.n === 1 && db.rows(`select count(*)::int n from public.archived_notes`)[0].n === 0);
  r = cd.count(`delete from public.deals where id = 'lumen'`);
  const viaDel = db.rows(`select * from public.archives where record_id = 'lumen' and restored_at is null`)[0];
  ok("an old page's delete of a deal moves it to the trash instead (via 'delete'), with its notes and history, and logs no delete", r.n === 1 && viaDel && viaDel.via === "delete" && viaDel.archived_by === LOGINS.corpdev.id && db.rows(`select count(*)::int n from public.history where op = 'delete'`)[0].n === 0, viaDel);
  r = cd.count(`delete from public.bankers where id = 'b2'`);
  ok("and of a banker", r.n === 1 && db.rows(`select via from public.archives where record_id = 'b2' and restored_at is null`)[0]?.via === "delete");
  must(rpc(cd, "restore_archive", lit(viaDel.id)), "restore lumen");
  ok("which restores like any other", db.rows(`select 1 from public.deals where id = 'lumen'`).length === 1);
  ok("the CEO's delete still does nothing (refused by policy, nothing moved)", ceo.count(`delete from public.deals where id = 'lumen'`).n === 0 && db.rows(`select 1 from public.deals where id = 'lumen'`).length === 1);
  r = svc.count(`delete from public.deals where id = 'summit'`);
  ok("the service role's delete (the restore script's --remove-extra) is a real delete, logged as before", r.n === 1 && db.rows(`select count(*)::int n from public.archives where record_id = 'summit' and restored_at is null`)[0].n === 0 && db.rows(`select op from public.history where record_id = 'summit' order by id desc limit 1`)[0].op === "delete");
  { const ids = db.rows(`select id from public.deals order by id`).map((x) => x.id);
    r = cd.count(`delete from public.deals`);
    const moved = db.rows(`select record_id from public.archives where kind = 'deal' and via = 'delete' and restored_at is null order by record_id`).map((x) => x.record_id);
    ok("a whole-table delete by Corp Dev moves each deal to the trash, none lost", r.n === ids.length && j(moved) === j(ids), { n: r.n, ids, moved });
    for (const x of db.rows(`select id from public.archives where kind = 'deal' and restored_at is null`)) must(rpc(cd, "restore_archive", lit(x.id)), "restore");
    ok("and each restores", j(db.rows(`select id from public.deals order by id`).map((x) => x.id)) === j(ids)); }
  void sOld;

  // ---------- 0010's restore marks go to the trash and come back byte for byte ----------
  { const RUN = "00000000-0000-4000-8000-0000000000b7";
    must(svc(`select public.restore_begin('${RUN}', '{"mode":"replacement","from":"a.example.test"}')`), "begin");
    must(svc(`select public.restore_history('${RUN}', 'a.example.test', ${lit(j([{ tbl: "deals", record_id: "lumen", op: "update", changes: { stage: { from: "Screening", to: "LOI" } }, changed_at: "2026-10-01T09:00:00Z", changed_by: LOGINS.corpdev.id, source_id: 41 }]))})`), "history");
    const hist = () => db.rows(`select id, tbl, record_id, op, changes::text c, changed_at, changed_by, restored_from, restored_source, restored_id from public.history where record_id = 'lumen' order by id`);
    const h0 = hist();
    ok("(a history row brought back by a restore, with 0010's marks)", h0.some((h) => h.restored_id === 41 && h.restored_from === RUN));
    const e = rpc(cd, "archive_deal", `'lumen', ${lit(version(db, "deals", "lumen"))}`).rows[0].r;
    ok("the marked row goes to the trash with its marks", db.rows(`select restored_from, restored_source, restored_id from public.archived_history where restored_id = 41`).map((x) => [x.restored_from, x.restored_source, x.restored_id]).join() === [RUN, "a.example.test", 41].join());
    // nobody but restore_archive() can put such a row back: not the service key copying it exactly, not a login writing the mark
    const copy = svc(`insert into public.history (id, tbl, record_id, op, changes, changed_at, changed_by, restored_from, restored_source, restored_id) overriding system value
      select id, tbl, record_id, op, changes, changed_at, changed_by, restored_from, restored_source, restored_id from public.archived_history where restored_id = 41`);
    ok("the guard's exception: the service key copying a trashed marked row back exactly is refused (42501)", copy.error?.code === "42501", copy.error);
    ok("the guard's exception: no login, anon or the service key can write (or read) the trash's mark", ["corpdev", "ceo", "noprofile", "anon", "service"].every((w) => db.q(w, { rollback: true })(`insert into deal_desk_private.trash_restoring (txid, archive_id) values (txid_current(), ${lit(e.archive_id)})`).error?.code === "42501"));
    ok("the guard's exception: a row that differs from the one that left (here its changes) is refused even inside a restore_archive() transaction", (() => {
      const r = db.psql(`begin; insert into deal_desk_private.trash_restoring (txid, archive_id) values (txid_current(), ${lit(e.archive_id)});
        insert into public.history (tbl, record_id, op, changes, changed_at, restored_from, restored_source, restored_id) values ('deals', 'lumen', 'update', '{}', now(), '${RUN}', 'a.example.test', 42); rollback;`, { user: "postgres" });
      return !r.ok && r.error.code === "42501"; })());
    // 0010's restore_rows meeting a record that is in the trash in this project
    const rr = svc(`select public.restore_rows('${RUN}', 'deals', ${lit(j([{ id: "lumen", doc: { codename: "Project Lumen" }, created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-02T00:00:00Z", updated_by: null }]))})`);
    ok("0010's restore_rows can't put a trashed record back into the tracker (DD006), and writes nothing", rr.error?.code === "DD006" && db.rows(`select count(*)::int n from public.deals where id = 'lumen'`)[0].n === 0, rr.error);
    must(rpc(cd2, "restore_archive", lit(e.archive_id)), "restore lumen");
    const h1 = hist(), back = h1.filter((h) => h0.some((x) => x.id === h.id));
    ok("restored: every history row back with its id and 0010's marks byte for byte, then the two trash lines", j(back) === j(h0) && j(h1.slice(h0.length).map((h) => [h.op, h.restored_from])) === j([["archive", null], ["restore", null]]), { h0, h1 });
    ok("the restore mark (0010) is untouched by any of it; restore_runs still has the run", db.rows(`select count(*)::int n from deal_desk_private.restoring`)[0].n === 0 && db.rows(`select count(*)::int n from deal_desk_private.trash_restoring`)[0].n === 0);
    must(svc(`select public.restore_finish('${RUN}', '{}')`), "finish"); }

  // ---------- running the migration again with records in the trash ----------
  const sMig = snapshot(db), counts = db.rowCounts();
  const again = db.applyFile(MIG);
  ok("0012 run again with a banker in the trash: applies, every row and the trash kept", again.ok && sameSnap(snapshot(db), sMig) && j(db.rowCounts()) === j(counts), again.error);
  { const fns = () => j(db.rows(`select proname, prosrc from pg_proc where proname in ('stamp_update', 'log_change', 'history_restored_guard') order by 1`));
    const f0 = fns();
    const again = ["0001_deal_desk.sql", "0003_history.sql", "0010_restore_provenance.sql"].map((f) => db.applyFile(join(ROOT, "supabase", "migrations", f)).ok);
    ok("re-running 0001, 0003 or 0010 on its own after 0012 leaves 0012's stamp_update, log_change and history_restored_guard in place", again.every(Boolean) && fns() === f0 && /trash_restoring/.test(f0)); }
  // ---------- 0010's rollback while 0012 is in place ----------
  { const h = readFileSync(join(ROOT, "supabase", "migrations", "0010_restore_provenance.sql"), "utf8"), blk = h.slice(h.indexOf("-- ROLLBACK BEGIN\n") + 18, h.indexOf("-- ROLLBACK END"));
    const before = db.schemaDump();
    const rb = db.psql(`set role postgres;\n${blk.split("\n").map((l) => l.replace(/^-- ?/, "")).join("\n")}`);   // its own begin and commit
    ok("0010's rollback while 0012 is in place refuses (roll 0012 back first) and changes nothing", !rb.ok && /Roll back 0012_archive\.sql first/.test(rb.error.message) && db.schemaDump() === before, rb.error); }
} finally {
  db.close();
}

// ---------- the rollback in the header, run for real ----------
{
  const header = readFileSync(MIG, "utf8");
  const i = header.indexOf("HOW TO ROLL IT BACK"), a = header.indexOf("/*", i), b = header.indexOf("*/", a);
  const rollback = header.slice(a + 2, b);
  ok("the header has a rollback script", i > 0 && a > i && b > a && /drop table if exists public\.archived_history/.test(rollback));
  const before = startDb(), after = startDb();
  try {
    // 0014, 0017 and 0018 need 0012 (and refuse without it), so both projects leave them out: 0012's rollback with 0014 installed is in
    // decisions_review.test.mjs, and 0017 and 0018 are rolled back first (newest first): trash_fixes.test.mjs, review_trash.test.mjs
    for (const f of before.migrationFiles()) if (!/[\\/]001[2478]_/.test(f)) must({ error: before.applyFile(f).error }, f);
    const schemaBefore = before.schemaDump();
    ok("(the comparison database has every migration but 0012: 0001 to 0011, and any later one, such as 0014, that runs without it)", !/CREATE TABLE public\.archives /.test(schemaBefore) && /restore_runs/.test(schemaBefore) && /history_restored_guard/.test(schemaBefore));
    for (const f of after.migrationFiles()) if (!/[\\/]001[478]_/.test(f)) must({ error: after.applyFile(f).error }, f);
    after.seedLogins(); seed(after);
    const cd = after.q("corpdev");
    const e1 = rpc(cd, "archive_deal", `'harbor', ${lit(version(after, "deals", "harbor"))}`).rows[0].r;
    rpc(cd, "archive_banker", `'b2', ${lit(version(after, "bankers", "b2"))}`);
    const e3 = rpc(cd, "archive_deal", `'summit', ${lit(version(after, "deals", "summit"))}`).rows[0].r;
    must(rpc(cd, "restore_archive", lit(e3.archive_id)), "restore");   // a restored entry, too
    const live0 = after.rows(`select (select count(*) from public.notes)::int n`)[0].n;
    // a clash makes the rollback stop and change nothing
    after.sql(`set session_replication_role = replica; insert into public.notes (id, doc) values ('q1', '{"kind":"Update","text":"clash"}');`, "supabase_admin");
    const file = join(after.base, "rollback.sql"); writeFileSync(file, rollback);
    const schemaTrash = after.schemaDump();
    let rb = after.applyFile(file);
    ok("rollback with a record that can't be put back cleanly: stops with the reason, changes nothing", !rb.ok && rb.error.code === "DD004" && after.schemaDump() === schemaTrash && after.rows(`select count(*)::int n from public.archives where restored_at is null`)[0].n === 2, rb.error);
    after.sql(`set session_replication_role = replica; delete from public.notes where id = 'q1';`, "supabase_admin");
    rb = after.applyFile(file);
    ok("rollback runs, as one paste between its own begin and commit, with no warning", rb.ok && rb.ownTransaction && !rb.warnings.length, rb.error || rb.warnings);
    ok("rollback puts every record in the trash back into the tracker (nothing lost): Harbor, its 1,200 notes, Ann Lee", after.rows(`select count(*)::int n from public.deals where id = 'harbor'`)[0].n === 1 && after.rows(`select count(*)::int n from public.bankers where id = 'b2'`)[0].n === 1 && after.rows(`select count(*)::int n from public.notes`)[0].n === live0 + 1200);
    ok("rollback keeps the history, the trash lines as ordinary updates (\"In the trash: no -> yes\")", after.rows(`select count(*)::int n from public.history where op in ('archive','restore')`)[0].n === 0 && after.rows(`select count(*)::int n from public.history where changes ? 'In the trash' and op = 'update'`)[0].n >= 4 && after.rows(`select count(*)::int n from public.history where record_id = 'harbor' and op = 'insert'`)[0].n === 1);
    void e1;
    const schemaAfter = after.schemaDump();
    ok("rollback returns the schema exactly to what it was after 0011 (tables, functions, triggers, policies, grants, publication, the private schema)", schemaAfter === schemaBefore, firstDiff(schemaBefore, schemaAfter));
    ok("after the rollback, 0010's own rollback runs again (it refused only while 0012 was there)", (() => { const h = readFileSync(join(ROOT, "supabase", "migrations", "0010_restore_provenance.sql"), "utf8"), blk = h.slice(h.indexOf("-- ROLLBACK BEGIN\n") + 18, h.indexOf("-- ROLLBACK END"));
      return after.psql(`set role postgres;\n${blk.split("\n").map((l) => l.replace(/^-- ?/, "")).join("\n").replace(/^commit;$/m, "rollback;")}`).ok; })());
  } finally { before.close(); after.close(); }
}
done();

function firstDiff(a, b) {
  if (a === b) return null;
  const x = a.split("\n"), y = b.split("\n");
  for (let i = 0; i < Math.max(x.length, y.length); i++) if (x[i] !== y[i]) return { line: i + 1, before: x.slice(i, i + 3), after: y.slice(i, i + 3) };
  return null;
}
