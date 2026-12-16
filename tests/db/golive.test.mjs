// The go-live of 0010 to 0013, rehearsed as the owner does it (README, section 5f): the project as it is live today
// (0001 to 0008, with and without 0009, built from the copies the live project ran) holding a realistic volume of
// made-up records written through each login's own access; a backup with the real script; the README's status check;
// each of the four files pasted whole the way the SQL editor sends it; the status check and the file's own check after
// each; every table's rows compared with before; what each login can do compared with before; a backup again. Then
// the orders a person could get wrong: 0012 first, 0011 skipped or last, 0013 first, a file twice.
//
// Everything is made up (tests/db/production-like.mjs). Nothing here reaches a live service.
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { startDb, skipWithoutPostgres, checker, FOREIGN } from "./harness.mjs";
import { buildOldProject, fillProductionLike, snapshotRows, diffRows, untouched, touched, pasteAsEditor, migrationPath, readText, fingerprint, headerCheck, goLiveStatus, statusQuery, NOTE_KINDS, REMOVED } from "./production-like.mjs";
import { matrix, changed, behaviours, backupOf, tableCounts } from "./golive-lib.mjs";

skipWithoutPostgres("db/golive");
const { ok, done } = checker();
const work = mkdtempSync(join(tmpdir(), "dd-golive-"));
const FILES = [10, 11, 12, 13], text = (n) => readText(migrationPath(n));
const schemaOf = (db) => fingerprint(db).split(" | ")[0];
const status = (db) => { const s = goLiveStatus(db); return s.ok ? FILES.map((n) => (s.rows["00" + n] ? "t" : "f")).join("") : "ERROR " + s.error.message; };
const OLD_TABLES = ["bankers", "deals", "history", "kensho_store", "notes", "profiles", "settings"];
const dbs = [];
ok("this test process holds none of the variables the harness refuses", FOREIGN.every((k) => !String(process.env[k] ?? "").trim()));

try {
  // ================= the project as it is live, with 0009 (the alert list kept from the CEO) =================
  for (const with0009 of [true, false]) {
    const label = with0009 ? "0001 to 0009" : "0001 to 0008", scale = with0009 ? 1 : 0.3;
    const db = startDb(); dbs.push(db);
    const built = buildOldProject(db, { with0009 });
    ok(`${label}: the migrations the live project has apply, with no warning`, built.every((r) => r.ok && !r.warnings.length), built);
    const made = fillProductionLike(db, { scale, alerts: with0009 }), c = made.counts, T = made.tracker;
    if (with0009) {
      ok("production-like: a few hundred deals and bankers, several thousand notes, a few thousand history rows, the settings rows, three logins", c.deals >= 300 && c.bankers >= 200 && c.notes >= 5000 && c.history >= 2000 && c.settings === 7 && c.profiles === 3, c);
      const kinds = Object.fromEntries(db.rows(`select coalesce(doc->>'kind', '(none)') as k, count(*)::int as n from public.notes group by 1`).map((r) => [r.k, r.n]));
      ok("production-like: notes of every kind the page writes, questions with follow-ups, answers, alert records, an old note with no kind", [...NOTE_KINDS, "Question", "Answer", "Alert", "(none)"].every((k) => kinds[k] > 0) && db.rows(`select count(*)::int as n from public.notes where doc->>'kind' = 'Question' and doc ? 'replyTo'`)[0].n > 50, kinds);
      const odd = db.rows(`select (select count(*)::int from public.notes n where n.doc ? 'dealId' and not exists (select 1 from public.deals d where d.id = n.doc->>'dealId')) as orphans,
        (select count(*)::int from public.notes where doc ? 'dealId' and doc ? 'bankerId') as on_both, (select max(x.n)::int from (select count(*) as n from public.notes group by doc->>'dealId') x) as busiest,
        (select count(*)::int from public.history where op = 'delete') as deletes, (select count(*)::int from public.history where changed_by = '${REMOVED.id}') as by_removed,
        (select count(*)::int from auth.users where id = '${REMOVED.id}') as removed_login, (select jsonb_array_length(doc->'items') from public.settings where id = 'watchlist') as watch,
        (select count(distinct updated_at::date)::int from public.notes) as days`)[0];
      ok("production-like: what a live project accumulates (notes left behind by old deletes, a note on a deal and a banker, a deal with over 1,000 notes, deletes in the history, rows by a login since removed, a watchlist, dates spread over months)",
        odd.orphans > 0 && odd.on_both > 0 && odd.busiest > 1000 && odd.deletes > 0 && odd.by_removed > 0 && odd.removed_login === 0 && odd.watch === 45 && odd.days > 200, odd);
      ok("production-like: written through the logins (every deal and banker has its 'insert' line in the history, stamped with its writer)", db.rows(`select count(*)::int as n from public.history where op = 'insert' and changed_by is not null`)[0].n === T.deals.length + T.bankers.length);
    }
    const deal = T.deals[3].id;   // the busy deal: questions and ordinary notes on it
    // The whole permission matrix is measured on the smaller of the two projects (the rules don't depend on volume).
    const S0 = snapshotRows(db), M0 = with0009 ? null : matrix(db, OLD_TABLES, ["corpdev", "ceo", "noprofile", "anon"]), B0 = behaviours(db, deal);
    ok(`${label}: before anything is run, the CEO asks and follows up, Corp Dev answers, edits, adds and deletes, and nobody else gets in`, B0["the CEO asks a question (the page's payload)"] === "n=1" && B0["the CEO follows up"] === "n=1" && B0["the CEO edits a deal"] === "n=0" && B0["the CEO writes an ordinary note"] === "42501"
      && B0["Corp Dev saves a deal (compare-and-set)"] === "n=1" && B0["Corp Dev deletes a note"] === "n=1" && B0["a login with no profile reads deals"] === "0" && B0["an anonymous visitor reads deals"] === "42501", B0);

    // ---- step 7: back up (the real script, through the bridge)
    const b0 = await backupOf(db, join(work, `before-${with0009}`));
    const have = tableCounts(db, ["profiles", "deals", "bankers", "notes", "history", "settings"]);
    ok(`${label}, step 7: the backup finishes, checks itself and prints each table's count as the database holds it`, b0.code === 0 && /checked: it opens with the passphrase and holds every row/.test(b0.so) && Object.entries(have).every(([t, n]) => b0.counts[t] === n), [b0.counts, have, b0.se]);
    ok(`${label}, step 7: it says which tables aren't set up yet (the ones the four files add), and wrote nothing`, b0.writes === 0 && ["restore_runs", "archives", "archived_deals", "archived_bankers", "archived_notes", "archived_history", "snapshots"].every((t) => b0.skipped.includes(t)), [b0.skipped, b0.writes]);

    // ---- step 8: the status check, and each file's own check, before anything is run
    ok(`${label}, step 8: the README's status check answers four rows, all false, with no error`, status(db) === "ffff", goLiveStatus(db));
    if (with0009) {
      for (const n of [10, 11]) { const r = pasteAsEditor(db, headerCheck(n).sql); ok(`00${n}'s own check before the file is run: one row, every column false, no error`, r.ok && /^f(\|f)+$/.test(r.out.trim()), [r.out, r.error]); }
      for (const [n, t] of [[12, "archives"], [13, "snapshots"]]) { const r = pasteAsEditor(db, headerCheck(n).sql); ok(`NOTE: 00${n}'s own check before the file is run stops with "relation public.${t} does not exist" (its header says so; the status check answers false instead)`, !r.ok && r.error.code === "42P01" && r.error.message.includes(`"public.${t}"`), r.error); }
      for (const n of FILES) { const f0 = fingerprint(db), r = pasteAsEditor(db, headerCheck(n).asWritten); ok(`00${n}'s check pasted as it sits in the file (a note: its dashes kept) runs nothing: no rows, no error, nothing changed`, r.ok && r.out.trim() === "" && fingerprint(db) === f0, [r.out, r.error]); }
    }

    // ---- steps 9 to 12: paste each file, then the status check, the file's check, the rows, the permissions
    let M = M0, B = B0;
    for (const n of FILES) {
      const r = pasteAsEditor(db, text(n));
      ok(`${label}, 00${n} pasted whole: no error, no warning, no rows shown`, r.ok && !r.warnings.length && r.out.trim() === "", [r.error, r.warnings, r.out]);
      const want = FILES.map((m) => (m <= n ? "t" : "f")).join("");
      ok(`${label}, after 00${n}: the status check says true for it and every file before it, false for the rest`, status(db) === want, [status(db), want]);
      const d = diffRows(S0, snapshotRows(db, S0));
      ok(`${label}, after 00${n}: no table that existed lost, gained or changed a row (every row compared with before)`, untouched(d), touched(d));
      const B2 = behaviours(db, deal);
      ok(`${label}, after 00${n}: every login still reads and writes what it did (the page's own requests)`, changed(B, B2).length === 0, changed(B, B2)); B = B2;
      if (with0009) {
        const hc = pasteAsEditor(db, headerCheck(n).sql);
        ok(`00${n}'s own check after it: one row, ${n === 12 ? "true, true, true and 0 in the trash" : "every column true"}`, hc.ok && hc.out.trim() === (n === 12 ? "t|t|t|0" : hc.out.trim().replace(/[^|]+/g, "t")) && hc.out.trim().split("\n").length === 1, [hc.out, hc.error]);
      }
      if (!with0009 && (n === 11 || n === 13)) {
        const M2 = matrix(db, OLD_TABLES, ["corpdev", "ceo", "noprofile", "anon"]), diff = changed(M, M2);
        ok(n === 11 ? "after 0010 and 0011: the permission matrix (every table that existed, every login, select, insert, update, delete) changes in one cell only: a login with no profile no longer reads the list of logins" : "after 0012 and 0013: the permission matrix of every table that existed is unchanged",
          n === 11 ? diff.length === 1 && diff[0] === "profiles/noprofile: rows|refused by policy|0 rows|0 rows -> 0 rows|refused by policy|0 rows|0 rows" : diff.length === 0, diff); M = M2;
      }
    }
    if (with0009) {
      const again = pasteAsEditor(db, headerCheck(10).sql);
      ok("0010's own check still says true in every column once 0012 is in (the old one listed four functions and then found six)", again.ok && /^t(\|t)+$/.test(again.out.trim()), again.out);
      ok("the new tables are there and empty: nothing was moved or captured by running the files", ["restore_runs", "archives", "archived_deals", "archived_bankers", "archived_notes", "archived_history", "snapshots"].every((t) => db.rows(`select count(*)::int as n from public.${t}`)[0].n === 0));
    }
    // ---- step 15: back up again
    const b1 = await backupOf(db, join(work, `after-${with0009}`));
    ok(`${label}, step 15: the second backup has the same counts for the tables that existed, lines for the new ones, and nothing skipped but 0014's tables (this rehearsal pastes 0010 to 0013; 0014 and 0017 have their own suites)`, b1.code === 0 && Object.entries(have).every(([t, n]) => b1.counts[t] === n) && ["restore_runs", "archives", "archived_notes", "archived_history", "snapshots"].every((t) => b1.counts[t] === 0) && b1.skipped.every((t) => /decision/.test(t)) && b1.writes === 0, [b1.counts, b1.skipped, b1.se]);
    if (with0009) dbs.ref = { schema: schemaOf(db) };
    db.close();
  }

  // ================= the orders a person could get wrong (each ends as the in-order run does) =================
  const order = (name, steps, check) => {
    const db = startDb(); dbs.push(db);
    try {
      buildOldProject(db, { with0009: true }); fillProductionLike(db, { scale: 0.1, alerts: true });
      const S0 = snapshotRows(db), seen = [];
      for (const n of steps) { const f0 = fingerprint(db), r = pasteAsEditor(db, text(n)); seen.push({ n, ok: r.ok, error: r.error, warnings: r.warnings, same: fingerprint(db) === f0, status: status(db) }); }
      check(seen, { end: schemaOf(db), rows: untouched(diffRows(S0, snapshotRows(db, S0))) });
    } finally { db.close(); }
  };
  order("0012 first", [12, 10, 11, 12, 13], (s, e) => {
    ok("0012 before 0010: refused with a sentence naming the file to run first, and nothing changes (schema and every row)", !s[0].ok && s[0].error.code === "P0001" && s[0].error.message === "Run supabase/migrations/0010_restore_provenance.sql (and 0011) before 0012_archive.sql." && s[0].same && s[0].status === "ffff", s[0]);
    ok("0012 before 0010, then the four in order: ends exactly as the in-order run, every row untouched", s.slice(1).every((x) => x.ok) && e.end === dbs.ref.schema && e.rows, s.map((x) => x.status));
  });
  order("0011 skipped, then last", [10, 12, 13, 11], (s, e) => {
    ok("0011 skipped: 0010, 0012 and 0013 run without it, and the status check shows which one is missing", s.slice(0, 3).every((x) => x.ok) && s[2].status === "tftt", s.map((x) => x.status));
    ok("0011 run last: ends exactly as the in-order run", s[3].ok && s[3].status === "tttt" && e.end === dbs.ref.schema && e.rows);
  });
  order("0011 first, 0013 before the trash", [11, 13, 10, 12], (s, e) => ok("0011 first (section 5b comes first in the README) and 0013 before 0012: every paste works and it ends exactly as the in-order run", s.every((x) => x.ok && !x.warnings.length) && s[0].status === "ftff" && s[1].status === "ftft" && e.end === dbs.ref.schema && e.rows, s.map((x) => x.status)));
  order("each file twice, then all again", [10, 10, 11, 11, 12, 12, 13, 13, 10, 11, 12, 13], (s, e) => ok("a file pasted twice, straight away or after the later ones: the second paste changes nothing at all (schema and every row), with no error or warning", s.every((x) => x.ok && !x.warnings.length) && [1, 3, 5, 7, 8, 9, 10, 11].every((i) => s[i].same) && [0, 2, 4, 6].every((i) => !s[i].same) && e.end === dbs.ref.schema && e.rows, s.map((x) => [x.n, x.same])));
  ok("the status check is the README's own text (section 5e), reads only, and names the four files (and 0017 and 0018, which came after)", /^-- deal desk: which of 0010 to 0013, 0014, 0017 and 0018, are in place/.test(statusQuery()) && !/\b(insert|update|delete|drop|alter|create|grant|revoke|truncate)\b/i.test(statusQuery().replace(/'[^']*'/g, "''")) && FILES.every((n) => statusQuery().includes(`'00${n} `)));
} finally {
  for (const db of dbs) { try { db.close(); } catch { /* already stopped */ } }
  rmSync(work, { recursive: true, force: true });
}
done();
