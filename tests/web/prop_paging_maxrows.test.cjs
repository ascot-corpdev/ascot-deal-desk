// Was a pending reproduction, now a regression suite: fixed in web/index.html (refetch reads ids through readPaged).
// Found by tests/web/prop_paging.test.cjs. What used to happen:
//
// With the project's "Max rows" set below 100, a change to more rows than that at once makes rows vanish from the page.
//
// The full read copes with any "Max rows" (readPaged ends at an empty page or one shorter than an earlier one). The
// read that follows Realtime events does not: refetch(table, ids) (web/index.html) asks for up to DATA_TARGET_MAX (100)
// rows in ONE request, `.in("id", ids)`, and dataPut() then drops every id that "didn't come back" as deleted. If the
// server cuts the answer at its Max rows (say 50) the other rows asked for are taken off the screen, though they are
// in the table: counts fall, notes and deals disappear, until the next full read (a reload, a reconnect, a long sleep).
// Supabase's default is 1,000, so this needs the setting lowered below 100 in the project's API settings; nothing is
// written wrongly. The page's comment promises "a Max rows setting below 1,000 still reads everything".
//
// Smallest fix: read the ids through readPaged as refetchWhere does
// (readPaged(()=>S.sb.from(table).select(DATA_COLS).in("id", ids), "updated_at")), so a cut answer is followed by the
// next page; or say in the README that Max rows must stay at 100 or more.
"use strict";
const { Table, client, loadPage, REAL_PAGE, REAL_TARGET_MAX, WAIT } = require("../prop/paging-sim.cjs");
let pass = 0, fail = 0; const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("FAIL " + n + "  " + JSON.stringify(x)); } };

(async () => {
  const MAX_ROWS = 50, CH = { name: "deal-desk" };
  const W = loadPage(REAL_PAGE, REAL_TARGET_MAX), tables = { deals: new Table(MAX_ROWS), bankers: new Table(MAX_ROWS), notes: new Table(MAX_ROWS) }, sent = [];
  const ids = Array.from({ length: 120 }, (_, i) => "n" + String(i).padStart(3, "0"));
  tables.notes.write(ids);
  W.S.sb = client((q) => new Promise((res) => sent.push({ q, res })));
  W.S.started = true; W.S.sync = W.X.dataFresh(); W.S.channel = CH;
  const drain = async () => { for (let i = 0; i < 500 && (sent.length || W.timers.size); i++) {
    if (sent.length) { const r = sent.shift(), a = tables[r.q.table].answer(r.q); r.res({ data: a.data, error: a.error }); }
    else { const [id, tm] = [...W.timers].sort((a, b) => a[1].at - b[1].at)[0]; W.timers.delete(id); W.clock.now = tm.at; tm.fn(); }
    await WAIT(); } };
  W.X.rtStatus(CH, "SUBSCRIBED"); await WAIT(); await drain();
  ok("with Max rows 50 the first load still reads all 120 notes (50, 50, 20)", W.S.notes.length === 120 && W.S.loaded.notes, W.S.notes.length);
  // someone saves 60 notes in one go (an import, a deal's notes going to the trash and back): 60 events
  tables.notes.events.length = 0; tables.notes.write(ids.slice(0, 60));
  for (const e of tables.notes.events) W.X.rtChange("notes", e);
  await WAIT(); await drain();
  ok("after 60 notes were saved at once, the page still holds all 120 notes", W.S.notes.length === 120, { held: W.S.notes.length, inTable: tables.notes.rows.size });
  ok("and each in its saved form", ids.every((id) => { const m = W.S.notes.find((r) => r.id === id); return m && m.n === tables.notes.rows.get(id).doc.n; }), ids.filter((id) => !W.S.notes.some((r) => r.id === id)).slice(0, 12));
  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
