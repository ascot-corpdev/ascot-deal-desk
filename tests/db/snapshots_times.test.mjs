// Was pending; now fixed in 0013 (snapshot_check: ISO instants only, a zone the database lists, and the weekly id
// worked out by the database itself from the confirmed schedule) and part of the suites. Found by
// tests/db/snapshots_random.test.mjs. What follows describes the defect as it was.
//
// snapshot_save() reads a document's times and time zone with PostgreSQL's own casts, which accept much more than
// the page ever writes (the page writes toISOString() instants and an IANA zone name). Four consequences, all for a
// Corp Dev login calling the function directly (the page itself never sends these):
//
//   1. A WEEKLY SNAPSHOT UNDER ANY WEEK'S ID, future weeks included. With "cutoff": "-infinity" the id check
//        snapshot_id <> 'wk-' || to_char(cutoff at time zone tz, 'YYYY-MM-DD')
//      compares with null (to_char of an infinite time is null), the whole "if" is null, and the document is saved:
//      e.g. id "wk-2031-05-09" today. Snapshots can't be changed or removed by anyone, and a save for an id that
//      exists answers "exists", so that week's real snapshot can then never be captured (the page looks a week's
//      snapshot up by this id; read in web/index.html, not run here). 0013's header: "a weekly id that matches its
//      cutoff in its time zone", for "a cutoff that has passed".
//   2. "capturedAt": "infinity" (or "-infinity") is answered with a raw 22008 "cannot subtract infinite timestamps",
//      not DD010 (the header: refusals are 42501, DD010, DD011). Nothing is stored.
//   3. "capturedAt": "now", "today" or "tomorrow" is accepted and the word is stored as it was sent: the snapshot's
//      capture time is then not a time at all, for good.
//   4. A made-up time zone in POSIX form ("FOO-167", "XYZ5") is accepted as "tz"; with one, a weekly id up to a week
//      ahead of its cutoff passes the id check.
//
// Where: 0013_snapshots.sql lines 133 to 147.
// Smallest fix, before the casts on lines 134 to 136:
//     if d->>'capturedAt' !~ '^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)$'
//        or (kind = 'weekly' and coalesce(d->>'cutoff', '') !~ '^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)$')
//        or not exists (select 1 from pg_timezone_names z where z.name = d->>'tz') then
//       raise exception using errcode = 'DD010', message = 'This snapshot''s time zone or times can''t be read.';
//     end if;
//   and write the id test so that null can't pass: "snapshot_id is distinct from 'wk-' || to_char(...)".
// Severity: low to medium. Only a Corp Dev login can call snapshot_save, and the page never sends these; but the
// table is the one place where a wrong row can never be corrected, and (1) lets one call spoil any future week.
import { startDb, skipWithoutPostgres, checker, lit } from "./harness.mjs";

skipWithoutPostgres("db/snapshots_times");
const { ok, done } = checker();
const db = startDb();
try {
  db.applyMigrations(); db.seedLogins();
  const cd = db.q("corpdev");
  const NOW = Date.now(), DAY = 86400000, iso = (ms) => new Date(ms).toISOString(), day = (ms) => iso(ms).slice(0, 10);
  // since the review, a snapshot is the full shape the page writes, and a weekly one needs a confirmed schedule: one
  // that started 30 days ago with its cutoff two days back (written as a restore would, by the service key)
  db.q("service").count(`insert into public.snapshot_schedules (weekday, at_time, tz, effective_from, set_at) values (${(new Date().getUTCDay() + 5) % 7}, '12:00', 'UTC', now() - interval '30 days', now() - interval '30 days')`);
  const due = cd.rows(`select public.snapshot_due(null) as r`).rows[0].r;
  const doc = (over = {}) => ({ v: 1, kind: "weekly", label: "", reportDate: due.week, tz: "UTC", cutoff: iso(Date.parse(due.cutoff)), capturedAt: iso(NOW), capturedByName: "A. Chen", currency: "USD", unit: "$M",
    rules: { pipelineStages: ["Screening", "LOI"], stageOrder: ["Screening", "LOI"], missingEv: "x", stallDays: 30, stallRule: "x", exits: "x", lateAfterMinutes: 15 },
    deals: [{ id: "harbor", name: "Project Harbor", stage: "LOI", track: "Acquire", ev: 310, stageSince: null, createdAt: null, lastActivityAt: null, decisions: null }],
    totals: { deals: 1, pipelineDeals: 1, pipelineEv: 310, pipelineEvKnown: 1, pipelineEvMissing: 0, stalled: 0, decisionsOutstanding: null }, ...over });
  const baseline = (over = {}) => doc({ kind: "manual", label: "Board meeting", cutoff: iso(NOW), reportDate: day(NOW), ...over });
  const save = (id, d) => { const r = cd.rows(`select public.snapshot_save(${lit(id)}, ${lit(JSON.stringify(d))}::jsonb) as r`); return r.error ? { error: r.error } : r.rows[0].r; };
  const stored = (id) => db.rows(`select count(*)::int as n from public.snapshots where id = ${lit(id)}`)[0].n;
  const refused = (what, id, d) => { const r = save(id, d); ok(`refused with DD010, nothing stored: ${what}`, r.error?.code === "DD010" && stored(id) === 0, r.error ? { code: r.error.code, message: r.error.message } : r); };

  // 1. any week's id, with a cutoff that is no time at all
  const ahead = "wk-" + day(NOW + 21 * DAY);
  refused(`a weekly snapshot for a week three weeks ahead (${ahead}), its cutoff given as "-infinity"`, ahead, doc({ cutoff: "-infinity" }));
  refused('the same for a week long past ("wk-2020-01-03"): an id that is not its cutoff\'s date', "wk-2020-01-03", doc({ cutoff: "-infinity" }));
  // 2. a capture time that is no time
  refused('a capture time of "infinity"', "bl-endlesstime01", baseline({ capturedAt: "infinity" }));
  refused('a capture time of "-infinity"', "bl-endlesstime02", baseline({ capturedAt: "-infinity" }));
  // 3. words PostgreSQL reads as times
  for (const [i, word] of ["now", "today", "tomorrow"].entries()) refused(`a capture time of "${word}" (the word would be stored)`, `bl-wordfortime0${i}`, baseline({ capturedAt: word }));
  refused('a weekly cutoff of "today"', "wk-" + day(NOW), doc({ cutoff: "today" }));
  // 4. a time zone nobody lives in
  refused('a made-up time zone, "FOO-167"', "bl-madeupzone001", baseline({ tz: "FOO-167" }));
  const t = NOW - 60000;   // a cutoff a minute ago: with "FOO-167" (167 hours ahead of UTC) its date is a week on
  refused("a weekly id a week ahead of its cutoff, by way of that zone", "wk-" + day(t + 167 * 3600000), doc({ tz: "FOO-167", cutoff: iso(t), capturedAt: iso(NOW) }));
  // and what the page writes still saves
  ok("a weekly snapshot as the page builds it, for the week due, still saves", due.status === "due" && save(due.id, doc()).status === "saved", due);
  ok("and a baseline in a real zone", save("bl-realzone00001", baseline({ tz: "America/New_York" })).status === "saved");
} finally { db.close(); }
done();
