// The page itself during a go-live, on the real database through a real PostgREST with the real supabase-js
// (tests/db/live-page.mjs), with production-like data:
//   A. the NEW page published and no migration run (the README's order starts this way): every screen opens for Corp
//      Dev and the CEO, at desktop and phone width, the optional features are quietly absent, Delete is for good and
//      says so, and nothing is asked of the database that fails except the two reads that find the trash and the
//      snapshots missing;
//   B. then 0010 to 0013 are pasted: the API knows the new functions within seconds (each file's reload signal), and
//      a reloaded tab moves a deal to the trash with every note and puts it back with Undo;
//   C. the page as it is live before this release (commit 0712baf, read from git; skipped where that commit isn't in
//      the checkout, as on a shallow clone) on the migrated database: what each action does, as the README says.
// Needs POSTGREST_BIN (nothing is downloaded) and PostgreSQL; skipped with one line otherwise.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { startDb, skipWithoutPostgres, checker, ROOT, LOGINS, lit } from "./harness.mjs";
import { skipWithoutPostgrest } from "./postgrest-real.mjs";
import { startLive } from "./live-page.mjs";
import { buildOldProject, fillProductionLike, pasteAsEditor, migrationPath, readText } from "./production-like.mjs";

skipWithoutPostgres("db/golive_pages");
skipWithoutPostgrest("db/golive_pages");
const { ok, done } = checker();
const NEW = readFileSync(join(ROOT, "web", "index.html"), "utf8");
let OLD = null; try { OLD = execFileSync("git", ["show", "0712baf:web/index.html"], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024 }); } catch { /* not in this checkout */ }
const db = startDb();
let live = null;
const one = (sql) => db.rows(sql)[0], n = (sql) => one(`select count(*)::int as n from ${sql}`).n;
// the tables of files this rehearsal hasn't pasted yet (0012, 0013), and of 0014, which it doesn't paste (its own suites)
const EXPECTED_MISSING = /^(snapshots|snapshot_withdrawals|snapshot_schedules|archives|decisions|decision_events)$/;
const NOT_PASTED_HERE = /^(decisions|decision_events)$/;   // 0014: the page reads them; this rehearsal pastes 0010 to 0013
try {
  buildOldProject(db, { with0009: false });
  const made = fillProductionLike(db, { scale: 0.3 });
  live = await startLive(db);
  const withNotes = (k) => one(`select d.id, d.doc->>'codename' as name, (select count(*)::int from public.notes x where x.doc->>'dealId' = d.id) as notes from public.deals d where d.doc->>'stage' in ('LOI', 'Diligence', 'Screening')
    and (select count(*) from public.notes x where x.doc->>'dealId' = d.id) between 4 and 14 order by d.id offset ${k} limit 1`);
  const d1 = withNotes(0), d2 = withNotes(1), dDel = withNotes(2), dTrash = withNotes(3);
  const b1 = one(`select b.id from public.bankers b where exists (select 1 from public.deals d where d.doc->'bankerIds' ? b.id) order by b.id limit 1`).id;
  const goto = async (t, hash) => { await t.p.evaluate(() => { if (S.drawer) { S.drawer = null; renderDrawer(); } }); await t.p.goto(live.BASE + hash); await t.settle(450); };
  const wide = (t) => t.p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  const bad = (t) => t.failed().filter((x) => !(x.method === "GET" && EXPECTED_MISSING.test(x.path) && x.status === 404));

  // ================= A. the new page, no migration run =================
  let t = await live.open({ html: NEW, who: "corpdev" });
  ok("A, Corp Dev: signs in, and the page holds every deal, banker and note the database has (read in pages of 1,000)", (await t.p.isVisible("#tabs")) && JSON.stringify(await t.p.evaluate(() => [S.deals.length, S.bankers.length, S.notes.length])) === JSON.stringify([n("public.deals"), n("public.bankers"), n("public.notes")]), await t.p.evaluate(() => [S.deals.length, S.bankers.length, S.notes.length]));
  ok("A: the only requests the database refuses are the two that find the trash and the snapshots not there yet", bad(t).length === 0 && t.failed().length >= 2, t.failed().map((x) => `${x.method} ${x.path} ${x.status} ${x.code}`));
  const seen = [];
  for (const [name, hash, expect] of [["CEO view", "#ceo", /Active deals/], ["Deals", "#deals", /Deal tracker/], ["Board", "#deals/board", /Deal tracker/], ["Watchlist", "#watchlist", /Companies worth knowing/], ["Banker CRM", "#bankers", /bankers across/], ...(/const SHOW_TEAM_TAB=true/.test(readFileSync(join(ROOT, "web", "index.html"), "utf8")) ? [["Team", "#team", /active deals/]] : []), ["Valuation", "#valuation", /Valuation exhibits/],
    ["Insights", "#insights", /Pipeline insights/], ["a deal's editor", "#deal/" + d1.id, null], ["a banker's editor", "#banker/" + b1, null], ["Compare", `#compare/${d1.id},${d2.id}`, /Compare deals/]]) {
    await goto(t, hash); const main = await t.txt("main"), drawer = await t.txt("#drawerRoot");
    seen.push({ name, ok: (expect ? expect.test(main) : drawer.length > 50) && !(await wide(t)), main: main.slice(0, 60) });
  }
  ok("A, Corp Dev, desktop: every screen opens with its content and no sideways scroll", seen.every((x) => x.ok), seen.filter((x) => !x.ok));
  await goto(t, "#insights");
  ok("A: the Insights tab says weekly snapshots need 0013, naming the file, and that nothing else changes", /Weekly snapshots need one step in Supabase: run supabase\/migrations\/0013_snapshots\.sql\. Until then nothing is captured, and nothing else changes\./.test(await t.txt("main")), (await t.txt("main")).slice(0, 400));
  await goto(t, "#trash");
  ok("A: #trash says the trash isn't set up, names 0012, and that Delete is for good until then; the Deals tab has no Trash link", /The trash isn't set up yet\. Run supabase\/migrations\/0012_archive\.sql in Supabase\. Until then, Delete removes a deal or banker for good\./.test(await t.txt("main")) && !(await (async () => { await goto(t, "#deals"); return t.p.$("#trashBtn"); })()));
  await goto(t, "#deal/" + d1.id); await t.p.waitForSelector("#dealForm");
  await t.p.fill("#f_nextStep", "Call the seller on Friday"); await t.p.click('button[data-act="save-deal"]'); await t.settle(700);
  ok("A: Corp Dev edits a deal: saved, stamped and logged in their name", (await t.toasts()).includes("Saved") && one(`select doc->>'nextStep' as s, updated_by from public.deals where id = ${lit(d1.id)}`).s === "Call the seller on Friday" && one(`select changed_by, changes from public.history where record_id = ${lit(d1.id)} order by id desc limit 1`).changed_by === LOGINS.corpdev.id);
  await goto(t, "#deal/" + dDel.id); await t.p.waitForSelector("#dealForm");
  const label = await t.txt('.drawer-f [data-act="del-deal"]');
  await t.p.click('button[data-act="del-deal"]'); await t.settle(200);
  const confirm = await t.txt("#drawerRoot .drawer-f");
  await t.p.click('button[data-act="del-deal-yes"]'); await t.settle(1100);
  ok("A: before 0012 the button says Delete deal, and its confirmation says it is for good and can't be undone until 0012 is run", label === "Delete deal" && confirm.includes(`Delete ${dDel.name} and its notes for good? This can't be undone until supabase/migrations/0012_archive.sql is run.`), [label, confirm.slice(0, 160)]);
  ok("A: ...and it deletes the deal and every one of its notes, with a 'delete' line in the history", (await t.toasts()).includes("Deal deleted") && n(`public.deals where id = ${lit(dDel.id)}`) === 0 && n(`public.notes where doc->>'dealId' = ${lit(dDel.id)}`) === 0 && one(`select op from public.history where record_id = ${lit(dDel.id)} order by id desc limit 1`).op === "delete", await t.toasts());
  ok("A, Corp Dev: no page error and no refused request in all of that (the two missing tables aside)", t.errors.length === 0 && bad(t).length === 0, [t.errors, bad(t).map((x) => `${x.method} ${x.path} ${x.status} ${x.code} ${x.message}`)]);
  await t.ctx.close();
  t = await live.open({ html: NEW, who: "corpdev", viewport: { width: 390, height: 844 } });
  const phone = [];
  for (const hash of ["#ceo", "#deals", "#deals/board", "#insights", "#trash", "#deal/" + d1.id]) { await goto(t, hash); phone.push([hash.slice(0, 12), await wide(t)]); }
  ok("A, Corp Dev, phone (390 wide): the same screens open with no sideways scroll and no page error", phone.every((x) => !x[1]) && t.errors.length === 0 && bad(t).length === 0, [phone, t.errors]);
  await t.ctx.close();
  t = await live.open({ html: NEW, who: "ceo" });
  await goto(t, "#deal/" + d1.id); await t.p.waitForSelector("#q_new");
  await t.p.fill("#q_new", "Where are we on price?"); await t.p.click('button[data-act="q-ask"]'); await t.settle(700);
  ok("A, the CEO: the CEO view, no Insights tab, no editor, and a question on a deal is saved in their name", !(await t.p.isVisible("#tabInsights")) && !(await t.p.$("#dealForm")) && (await t.toasts()).includes("Question sent to Corp Dev") && n(`public.notes where doc->>'text' = 'Where are we on price?' and doc->>'authorId' = ${lit(LOGINS.ceo.id)}`) === 1 && t.errors.length === 0 && bad(t).length === 0, [await t.toasts(), t.errors, bad(t)]);
  await t.ctx.close();

  // ================= B. the four files are pasted; a reloaded tab uses the trash =================
  const t0 = Date.now();
  for (const k of [10, 11, 12, 13]) { const r = pasteAsEditor(db, readText(migrationPath(k))); if (!r.ok) throw new Error(`00${k}: ${r.error.message}`); }
  let answer = "", tries = 0;
  do { const r = await fetch(live.pg.url + "/rpc/archive_deal", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + live.pg.token({ role: "authenticated", sub: LOGINS.ceo.id }) }, body: JSON.stringify({ deal_id: "nosuch", expected_updated_at: null }) });
    answer = r.status + " " + (await r.text()); tries++; if (!/PGRST202/.test(answer)) break; await new Promise((res) => setTimeout(res, 200)); } while (tries < 40);
  ok("B: once 0012 is pasted the API knows the new functions within seconds (the file's own reload signal): the CEO is refused by the function itself, not told it doesn't exist", /^403 /.test(answer) && /Only Corp Dev logins can move records to the trash/.test(answer) && Date.now() - t0 < 10000, [answer.slice(0, 160), tries, Date.now() - t0]);
  t = await live.open({ html: NEW, who: "corpdev" });
  await goto(t, "#deal/" + dTrash.id); await t.p.waitForSelector("#dealForm");
  const label2 = await t.txt('.drawer-f [data-act="del-deal"]');
  await t.p.click('button[data-act="del-deal"]'); await t.settle(200);
  const confirm2 = await t.txt("#drawerRoot .drawer-f");
  await t.p.click('button[data-act="del-deal-yes"]'); await t.settle(1100);
  const entry = one(`select via, counts from public.archives where record_id = ${lit(dTrash.id)}`);
  ok("B, a tab loaded after the files: the button says Move to trash, the confirmation says it can be restored, and the deal goes to the trash with every one of its notes", label2 === "Move to trash" && /to the trash with its notes(, questions and decision requests| and questions)\? You can restore it\./.test(confirm2) && entry?.via === "trash" && entry.counts.allNotes === dTrash.notes && n(`public.notes where doc->>'dealId' = ${lit(dTrash.id)}`) === 0 && /moved to the trash\. Undo/.test(await t.txt("#toastRoot")), [label2, confirm2.slice(0, 120), entry]);
  await t.p.click('[data-act="trash-undo"]'); await t.settle(1100);
  ok("B: Undo puts the deal and all its notes back", n(`public.deals where id = ${lit(dTrash.id)}`) === 1 && n(`public.notes where doc->>'dealId' = ${lit(dTrash.id)}`) === dTrash.notes && /restored, with/.test(await t.txt("#toastRoot")), await t.txt("#toastRoot"));
  await goto(t, "#insights");
  ok("B: the Insights tab now starts with weekly snapshots and offers Capture baseline; the Deals tab has a Trash link; no page error", /Weekly pipeline snapshots/.test(await t.txt("main")) && !!(await t.p.$('[data-act="snap-bl"]')) && !!(await (async () => { await goto(t, "#deals"); return t.p.$("#trashBtn"); })()) && t.errors.length === 0 && t.failed().filter((x) => !(x.method === "GET" && NOT_PASTED_HERE.test(x.path) && x.status === 404)).length === 0, [t.errors, t.failed().map((x) => x.path + " " + x.status)]);
  await t.ctx.close();

  // ================= C. the page as it is live before this release, on the migrated database =================
  if (!OLD) console.log("# C skipped: commit 0712baf (the page live before this release) is not in this checkout");
  else {
    const newest = `(select id, doc from public.notes order by updated_at desc limit 1000)`;   // what the old page loads
    const loaded = one(`select d.id, d.doc->>'codename' as name, (select count(*)::int from public.notes x where x.doc->>'dealId' = d.id) as notes from public.deals d where (select count(*) from ${newest} x where x.doc->>'dealId' = d.id) >= 1 and d.id not in (${[d1, d2, dTrash].map((x) => lit(x.id)).join(",")}) order by d.id limit 1`);
    const unloaded = one(`select d.id, d.doc->>'codename' as name, (select count(*)::int from public.notes x where x.doc->>'dealId' = d.id) as notes from public.deals d where exists (select 1 from public.notes x where x.doc->>'dealId' = d.id) and not exists (select 1 from ${newest} x where x.doc->>'dealId' = d.id) order by d.id limit 1`);
    const banker = one(`select b.id, b.doc->>'name' as name, (select count(*)::int from public.deals d where d.doc->'bankerIds' ? b.id) as deals from public.bankers b where (select count(*) from public.deals d where d.doc->'bankerIds' ? b.id) >= 1 order by b.id desc limit 1`);
    t = await live.open({ html: OLD, who: "corpdev2" });
    ok("C, the old page as Corp Dev: signs in and loads (the newest 1,000 notes, as it always did), with nothing refused", (await t.p.isVisible("#tabs")) && (await t.p.evaluate(() => S.notes.length)) === 1000 && t.failed().length === 0 && t.errors.length === 0, [t.failed(), t.errors]);
    await t.p.goto(live.BASE + "#deal/" + d1.id); await t.p.waitForSelector("#dealForm");
    await t.p.fill("#f_nextStep", "Call the seller on Monday"); await t.p.click('button[data-act="save-deal"]'); await t.settle(800);
    ok("C: editing a deal works as before", (await t.toasts()).includes("Saved") && one(`select doc->>'nextStep' as s from public.deals where id = ${lit(d1.id)}`).s === "Call the seller on Monday", await t.toasts());
    const del = async (kind, id) => { const k = (await t.toasts()).length; await t.p.goto(live.BASE + `#${kind}/` + id); await t.p.waitForSelector(`button[data-act="del-${kind}"]`); await t.p.click(`button[data-act="del-${kind}"]`); await t.p.click(`button[data-act="del-${kind}-yes"]`); await t.settle(1300); return (await t.toasts()).slice(k); };
    if (unloaded) {
      const said = await del("deal", unloaded.id), e = one(`select via, counts from public.archives where record_id = ${lit(unloaded.id)}`);
      ok("C: the old page deletes a deal none of whose notes it had loaded: it says 'Deal deleted'; the database moved the deal to the trash with all its notes (which the old page used to leave behind)", said.includes("Deal deleted") && e?.via === "delete" && e.counts.allNotes === unloaded.notes && !(await t.p.evaluate(() => !!S.writeLocked)), [said, e]);
    }
    const said = await del("deal", loaded.id), e2 = one(`select via, counts from public.archives where record_id = ${lit(loaded.id)}`);
    ok("C: the old page deletes a deal with notes it had loaded: the deal is in the trash with all its notes, and the tab says 'Your login can't change the tracker' and locks itself until reloaded (README 5c)", e2?.via === "delete" && e2.counts.allNotes === loaded.notes && said.some((x) => /Your login can't change the tracker/.test(x)) && (await t.p.evaluate(() => !!S.writeLocked)), [said, e2]);
    await t.p.reload(); await t.settle(1500);
    await t.p.evaluate(() => { window.__toasts = []; const o = window.toast; window.toast = function (m) { window.__toasts.push(String(m)); return o.apply(this, arguments); }; });
    const saidB = await del("banker", banker.id), e3 = one(`select via, links from public.archives where record_id = ${lit(banker.id)}`);
    ok("C: after a reload it works again; deleting a banker says 'Banker deleted', the banker is in the trash with the deals that linked to them recorded, and the old page then took them off those deals", saidB.includes("Banker deleted") && e3?.via === "delete" && e3.links.deals.length === banker.deals && n(`public.deals d where d.doc->'bankerIds' ? ${lit(banker.id)}`) === 0, [saidB, e3]);
    await t.ctx.close();
    t = await live.open({ html: OLD, who: "ceo" });
    await t.p.goto(live.BASE + "#deal/" + d1.id); await t.p.waitForSelector("#q_new");
    await t.p.fill("#q_new", "And the timetable?"); await t.p.click('button[data-act="q-ask"]'); await t.settle(800);
    ok("C, the old page as the CEO: a question is still saved under 0011's rule (it sends exactly the fields the rule allows)", (await t.toasts()).includes("Question sent to Corp Dev") && n(`public.notes where doc->>'text' = 'And the timetable?'`) === 1, await t.toasts());
    await t.ctx.close();
    t = await live.open({ html: NEW, who: "corpdev", hash: "#trash" }); await t.settle(700);
    const list = await t.txt("main");
    ok("C: the new page's trash lists what the old page deleted, each marked as from Delete on an older copy of the page", [loaded.name, banker.name].every((x) => list.includes(x)) && /from Delete on an older copy of the page/.test(list), list.slice(250, 700));
    await t.p.click(`button[data-act="trash-restore"][data-id="${one(`select id from public.archives where record_id = ${lit(loaded.id)}`).id}"]`); await t.settle(1100);
    ok("C: Restore puts the deal back with every note", n(`public.deals where id = ${lit(loaded.id)}`) === 1 && n(`public.notes where doc->>'dealId' = ${lit(loaded.id)}`) === loaded.notes);
    await t.p.click(`button[data-act="trash-restore"][data-id="${one(`select id from public.archives where record_id = ${lit(banker.id)}`).id}"]`); await t.settle(1100);
    const msg = await t.txt("#toastRoot");
    ok("C: restoring that banker says how many deals were unlinked (they have to be linked again), and each such deal's history shows the banker being taken off", new RegExp(`${banker.deals} deals? (was|were) unlinked from them while they were in the trash`).test(msg) && n(`public.bankers where id = ${lit(banker.id)}`) === 1
      && one(`select changes from public.history where tbl = 'deals' and record_id = ${lit(e3.links.deals[0])} order by id desc limit 1`).changes.bankerIds.from.includes(banker.id), msg);
    await t.ctx.close();
  }
} finally {
  if (live) await live.stop();
  db.close();
}
done();
