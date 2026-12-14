// A misleading message on the page found by the go-live rehearsal (this was question_clock.pending.mjs), fixed: the
// page now says the question couldn't be saved and to check the computer's date and time. What used to happen:
//
// After 0011 a question must be dated within a day of the database's clock (0011's header says so: a phone a few hours
// out still works). From a computer whose date is more than a day wrong the database refuses the question (42501),
// and the page then tells the CEO: "Questions aren't switched on yet. Ask Corp Dev to run
// supabase/migrations/0005_ceo_questions.sql in Supabase." 0005 is run; the date is the cause. Before 0011 the same
// question was saved.
// Smallest fix, in postQuestion(): for a 42501 from a login that is not Corp Dev, say both possibilities, e.g. "Your
// question couldn't be saved. Check that this computer's date and time are right and try again; if they are, ask
// Corp Dev (questions need supabase/migrations/0005_ceo_questions.sql)."
// Needs POSTGREST_BIN (the page on the real database through a real PostgREST: tests/db/live-page.mjs).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { startDb, skipWithoutPostgres, checker, ROOT } from "./harness.mjs";
import { skipWithoutPostgrest } from "./postgrest-real.mjs";
import { startLive } from "./live-page.mjs";
import { buildOldProject, fillProductionLike, pasteAsEditor, migrationPath, readText } from "./production-like.mjs";

skipWithoutPostgres("db/question_clock");
skipWithoutPostgrest("db/question_clock");
const { ok, done } = checker();
const db = startDb(); let live = null;
try {
  buildOldProject(db, { with0009: true });
  const made = fillProductionLike(db, { scale: 0.1, alerts: true }), deal = made.tracker.deals[3].id;
  for (const n of [10, 11, 12]) { const r = pasteAsEditor(db, readText(migrationPath(n))); if (!r.ok) throw new Error(r.error.message); }
  live = await startLive(db);
  const ask = async (label, days) => {
    const t = await live.open({ html: readFileSync(join(ROOT, "web", "index.html"), "utf8"), who: "ceo" });
    await t.p.evaluate((ms) => { const now = Date.now.bind(Date); Date.now = () => now() + ms; }, days * 86400e3);
    await t.p.goto(live.BASE + "#deal/" + deal); await t.p.waitForSelector("#q_new");
    await t.p.fill("#q_new", "A question with the " + label); await t.p.click('button[data-act="q-ask"]'); await t.settle(900);
    const said = await t.toasts(), saved = db.rows(`select count(*)::int as n from public.notes where doc->>'text' = ${"'A question with the " + label + "'"}`)[0].n;
    await t.ctx.close(); return { said, saved };
  };
  const near = await ask("clock five hours ahead", 5 / 24);
  ok("a clock five hours out: the question is saved (0011 allows a day)", near.saved === 1 && near.said.includes("Question sent to Corp Dev"), near);
  for (const [label, days] of [["clock three days ahead", 3], ["clock two days behind", -2]]) {
    const far = await ask(label, days);
    ok(`a ${label}: the question is refused by 0011's rule (not saved)`, far.saved === 0, far);
    ok(`a ${label}: the page does not tell the CEO to have 0005 run (it is run), and says to check the computer's date`, far.said.length > 0 && !far.said.some((x) => /Questions aren't switched on yet/.test(x)) && far.said.some((x) => /date|clock/i.test(x)), far.said);
  }
} finally { if (live) await live.stop(); db.close(); }
done();
