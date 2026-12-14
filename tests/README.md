# Tests

About 1,880 checks across the site, the Supabase functions and the Cloudflare Worker. They run on every pull request and every merge to `main` (GitHub > Actions > **Tests**); a red check means something broke, and the run's **test-output** download has screenshots from the failing suite. On `main` the site is published only after they all pass (README, section 4).

## Run them yourself

```bash
npm install
npx playwright install chromium
npm test
```

`npm test -- league qa` runs only the suites whose file names contain those words. The function suites (`functions/*.ts`) need [Deno](https://deno.com) and are skipped without it (set `DENO_BIN` to its path if it isn't on your `PATH`); with `REQUIRE_DENO_TESTS=1`, as the GitHub workflow sets it, a Deno that doesn't start fails the run instead. The database suites (`db/*.test.mjs`) need PostgreSQL's programs and are skipped without them (see [Database tests](#database-tests)).

## What's here

| Path | What it covers |
| --- | --- |
| `web/*.test.cjs` | The site (`web/index.html`) in Chromium, against an in-memory stand-in for Supabase (`web/mock-supabase.js`). Nothing touches the live database, Kensho or Microsoft. |
| `web/mock-supabase.js` | The in-memory stand-in for Supabase the browser suites use. Like Supabase, it returns at most 1,000 rows a request (also with `limit()` and `range()`), orders on several columns with ties in no particular order, filters (`eq`, `neq`, `gt`, `gte`, `lt`, `lte`, `in`, `or`, jsonb paths such as `doc->>dealId`), returns written rows only when `select()` asks, and sends Realtime payloads for every write, the page's own included. Hooks: `__mock.onRead` (fail or hold a read), `__mock.onWrite` (fail a write: nothing stored, logged or sent), `__mock.reads`, `__mock.rtDown` and `__mock.reconnect()`, and seed rows sharing one time. `web/mocksupabase.test.cjs` checks the stand-in itself, under Node. |
| `web/notespaging.test.cjs` | Every note counts: one old unanswered CEO question behind 1,100 newer notes (the owner's finding), then 2,308 notes with 1,200 sharing one time, a question thread split across three pages, an answer followed by a new question; counts, needs attention, Questions, Quick find, search, the CSV filter, Tidy up, stalled deals; one small request per later change, full reads again after a reconnect or a long sleep; a failed second page (first load and later), overlapping and mid-read changes; nothing drawn before the first complete load; load times for 500 deals with 5,000 and 20,000 notes (printed as `PERF` lines); the history readers (Insights through 1,500 rows sharing one time, the board pack's What changed through a busy week). |
| `web/trash.test.cjs` | The trash (migration 0012): Move to trash and its confirmation with the version the editor opened, a deal with 1,100 notes moved and Undone, a failed call changing nothing, someone's save before the confirmation (Reopen), nothing of a trashed deal in any view, count, Quick find, export, Compare, the Board, Insights, Tidy up, follow-ups, the board pack's What changed or the Copilot brief, the trash view (search, Restore; 1440 and 390 wide, screenshots `trash-view-*.png`), a linked banker in the trash (named "in trash", kept on a save, restored from the toast), a restored deal that looks like a newer one, someone moving the record you have open (typed text kept, Copy my changes, Restore it), the CEO's open deal, a board drag, deep links for both roles, the watchlist, the page before 0012 is run, and a stale schema cache just after it is run (a "function not found" answer while the trash is there: nothing deleted, "try again in a minute", for Move to trash and Restore). |
| `web/trash_arrives.test.cjs` | From the go-live rehearsal: a tab opened before 0012 was run, when 0012 is run while it is open. Delete on a deal or a banker looks for the trash first and moves the record there (notes and all, links kept), saying so in one sentence; if the look fails nothing is deleted; with no trash the permanent delete goes ahead after its confirmation. Also a banker deleted by an older copy of the page: neither the trash view nor the restored message says the links are kept. |
| `web/decisions.test.cjs` | The CEO decision queue: the page before 0014 is run, the empty queue, overdue / nearest / no deadline ordering, the CEO's rows and drawer block (read only, no buttons; a forced call refused cleanly), Corp Dev's forms (new, edit, record, reopen, replace, withdraw) and their checks, hostile text, someone else recording first, the CEO's prepared actions with the page switch on (database switch off, then on), the CEO's questions kept separate, deep links, Quick find, What's new, the trash, `window.decisionsOutstanding()` in both forms (null while loading or without 0014), a weekly snapshot recording real per-deal counts with 0014 (even when taken while the queue is still loading) and n/d without it, 1,100 requests, sign-out, desktop and 390 wide (screenshots `decisions-*.png`). |
| `web/decisions_review.test.cjs` | The fixes from the review of the decision queue's page, each a check that failed before (`DEC_PAGE=<an older index.html>` shows them failing): the CEO's queue ignoring the Acquire / Add filter, a half-filled form surviving redraws with nothing filled in for you, the section after signing out and in (both roles), Corp Dev's links landing on the request in the editor, saving again after a conflict keeping the other person's changes, a sign-out mid-read, Discuss keeping it waiting, Recently decided and both lists capped, who recorded each line apart from who decided, a recorded outcome differing from the CEO's own response, an edit's full before and after, how long each has waited, a hostile edited key, the dashboard's failure line, keyboard focus, the trash naming requests, and the queue's pure block. |
| `web/meeting.test.cjs` | Meeting mode: its pure block (the opening snapshot, the screens' order, where to stand when screens change, the wrap-up text) under Node; Corp Dev and the CEO at 1440 and 390 (the screens in order, a baseline chosen over a later weekly snapshot and another picked, the figures between it and the tracker now, the next 30 days, each active deal in the default order, the wrap-up and Copy as text); the CEO's version holding no weekly report, follow-up dates, banker introductions, Alert notes or trash, by text and by element; someone else's save and a move to the trash mid-meeting; the drawer over the meeting and back; the keyboard path end to end; `#meeting/<n>`; an empty tracker, no decisions, 0013 and 0014 missing (each and both); `MEETING_MODE` off; What's new; sign-out; and, as each login, no write and no function call. Screenshots `meeting-*.png`. |
| `web/activity.test.cjs` | The deal activity clock and banker last contact: an alert yesterday on a deal last updated 40 days ago stays stalled for Corp Dev, the CEO (whose page loads no Alert notes) and the digest (run under Deno when it's there); a call, an answer and an edit clear it, a CEO question doesn't; the stalled set, Needs attention, the CEO tile, Tidy up's lines and fingerprints, the tags on the tables and Board, and the board pack's summary slide compared between the two logins; every kind of write to a deal (editor, Mark as sent, Later, an import's links, a deleted banker, a board move and Undo) and every field; the 30-day boundary in New York and Tokyo either side of midnight; each note kind on a banker, a later stored date kept, a typed date respected, two people logging at once, the note or the date failing, Open in email app and Log as sent; phone width. |
| `web/concurrency.test.cjs` | Two people editing the same record: field-level saves, the conflict panel, deleted-while-open, presence. |
| `web/qa.test.cjs` | CEO questions, Add to calendar files, the board pack's per-deal slides (and that it has no peers slide). |
| `functions/kensho_test.ts` | The Kensho code the valuation and league functions share (`supabase/functions/comps/`): sign-in with a refresh token or key pair, retries, ticker lookup, saving to `kensho_store`, the statement helpers on W. R. Berkley's reported figures, and both functions' CORS handling. |
| `web/benchlink.test.cjs` | The Performance Benchmarking link that replaced the Comps tab: the Site links drawer (good and bad addresses), the tab link and CEO view line, old `#comps` addresses, the AGL financials link, the league table keeping its companies, and the CEO view without What changed or Outcomes; desktop and phone. |
| `web/saved.test.cjs` | Saved Kensho results (`kensho_store`), through the league table: open from the last fetch, Refresh, out-of-date and unsaved notes. |
| `functions/digest_test.ts` | The weekly email digest, including every row past Supabase's 1,000-row cap (notes, bankers, a week of history) against a stand-in that caps and shuffles ties, and no email when any page fails. |
| `functions/dealalert_test.ts` | The opportunity alert function: the exact email for a full deal (the HTML part is kept in `fixtures/dealalert_full.html`; set `DEALALERT_UPDATE=1` to accept a deliberate design change), every combination of empty lines, hostile values, recipients, limits, Resend errors, logins. Also loads the page's copy of the email builder from `web/index.html` and checks it builds exactly the same email, byte for byte, for the same deals (change both builders together), and checks the version for pasting. |
| `web/dealalert.test.cjs` | The alert fields, recipients list, prompt and preview panel on the page, and sending through the site when it's set up; saves screenshots of the email at 600 and 360 pixels wide. |
| `web/dealalert_outlook.test.cjs` | Sending the alert from your own email app with no function: the panel with no function, with one but no Resend, and with both; the preview built in the browser; Copy formatted email (read back from the clipboard), clipboard refused, the `mailto:` link, Copy recipients, the plain-text link, Mark as sent; example data, the CEO login, phone widths. |
| `web/insights.test.cjs` | Pipeline insights, with the clock fixed and a made-up tracker whose figures are worked by hand: the funnel, time in stage, where deals come from, why they were dropped, banker firms and years for every period and the Add and Acquire filters; history over more than one read, no history table, an empty history, an empty tracker, example data, an old row without dates, someone else's edit arriving live, the lists behind each count, Copy as text (and refused), the CEO login, phone width; nothing written, stored or requested (screenshots `insights-*.png`). |
| `web/snapshots.test.cjs` | Weekly pipeline snapshots on the Insights tab (migration 0013), New York time, the clock moved by hand: confirming the weekly cutoff (a zone the database doesn't know refused there; nothing captured before), a change applying from the next week; a meeting baseline; the weekly captures after a full read of the tracker (a laptop asleep over the cutoff, live updates that never arrive, an edit arriving mid-read, a failed read); late decided by the database; every kind of movement; the report unchanged after a rename, a move to the trash and an EV change; a gap week; withdrawal with a reason and capture again; repeat runs; the bridge as drawn adding up (to a decimal where whole $M wouldn't), lines with no EV as n/d; refusals shown with their reason and retried after ten minutes; a failed refresh keeping the report; only summaries read at sign-in; typing kept through someone else's save; malformed rows and schedules; an empty tracker keeping its reports; hostile text in every drawn field; a report's address; phone widths with long names; the CEO (no tab, no request, also with the page's switch on); before 0013 (screenshots `snapshots-*.png`). |
| `web/snapreport.test.cjs` | The snapshot report's pure functions under Node, no browser: the block alone, every kind of movement, one meaning of "new", real zeros against missing values, stalled by the stored rule, flagged totals with a tolerance relative to the amounts (a deal typed in dollars no longer refused), lines with no EV, the drawn precision, late from the database, two schedules, the weekly cutoff in 17 zones on every weekday either side of every clock change, and 300 random weeks whose bridge must reconcile. |
| `db/snapshots.test.mjs` | Migration 0013 on the real database: the header's verify query; the weekly cutoff (unknown zones refused, a change from the next week, unchanged); what is due by the database's clock; every refused weekly id, cutoff, zone or time; late from created_at; withdrawal (once, with a reason, no undo) and the replacement chain; baselines and their daily cap; every level of the document; the page's size measure against the database's; Corp Dev only reading, nothing ever changed by anyone (the owner too); two saves of one id from two connections; the matrix rows; backup and restore of the three tables (added where missing, an id appearing between plan and write tolerated, never overwritten, refused without 0013); a project without 0013; the header's rollback and 0013 again. |
| `web/bankermeasures.test.cjs` | Banker effectiveness's pure functions under Node, no browser: the block alone; the source of a deal (a banker, not a banker, not recorded, no longer in the CRM); multiple advisers with one source, nothing read from the order of the bankers, the same deal introduced by two people at one firm, a reopened deal, the furthest stage from the history or the current stage, small samples (no rate) and enough for one, rows by name, every drill-down list equal to its count; relationships due for attention (each reason, firms, with and without follow-ups); the market data's state (loading, not configured, unavailable, stale by list and by age); possible coverage gaps. |
| `web/bankers_intro.test.cjs` | Banker effectiveness in the page, clock fixed, figures worked by hand, made-up firms: the Introductions view by firm and person (every count's base, rates only when every stage is known, "(N records)", every list equal to its count, both records openable), the history's coverage and a cut-short read, records that must stay separate and Tidy up's "different" honoured, firm spellings, relationships due (calls on the deals, the Reconnect rule, dates ahead, the active deals listed); Introduced by in the editor (choices follow the ticks, an unticked source refused, old deals untouched, a real conflict, Copy my changes), its history line, Paste a deal (words that aren't a source, two bankers with one name, the reader's own ticks) and the CSV; a banker and a deal moved to the trash and restored; possible coverage gaps (codename and target compared, what was compared, the matches, partial data, earliest dates, odd rows, stale, not configured, unavailable, the league request pinned); hostile names everywhere; the CEO (Bankers tab and league table as before, the constant off, no history read, no follow-ups); two time zones; example data; 390 and 320 wide (screenshots `bankers-*.png`). |
| `web/board.test.cjs` | The board view of the Deals tab: the Table / Board switch and `#deals/board`, the columns against the table for every filter and search (same deals, same totals), the cards and the folded On hold / Closed / Dead rows, opening a card, moving by drag (with Escape, the own column, and someone else's save mid-drag), by Move to and by the keyboard, the saved row and history against an editor save, Undo (old stage start given back), the saving state and a failed write, someone else changing the stage first (and at the write), the parked stages opening the editor unsaved, live re-draws keeping focus, an open menu and scroll, the CEO login, example data, view only, phone widths and 300 deals; nothing requested or stored (screenshots `board-*.png`). |
| `web/pastedeal.test.cjs` | Paste a deal on the new deal form, with made-up blocks only (`fixtures/paste-deal.txt` is the example): tab, colon, Markdown and two-space rows; labels; every number form, "no value" wording, choice (matched, unmatched, suggested, clicked) and date form, the ambiguous date; long text and list lines; remarks and Key stats; unrecognised rows; hostile text; a second paste; nothing requested, stored or logged; Corp Dev only; example data; the save and the alert prompt; desktop and phone (screenshots `pastedeal-*.png`). |
| `web/tidy.test.cjs` | Tidy up on the Deals tab: every check and its wording, groups, folding, Show all, each line opening the right field, dismiss and bring back (one settings row, hashes only), a dismissed line coming back when its values change, two people dismissing at once, pruning, the 500 cap, 400 deals; "Looks like" on the new deal form (typed and pasted, true and false matches, the new-tab link, never blocking a save); example data, a clean tracker, the CEO (no button, CEO view unchanged from `main`), phone widths (screenshots `tidy-*.png`). |
| `web/watchlist.test.cjs` | The Watchlist (Deals > Watchlist): the view and its place in the navigation, example rows, adding and editing (only what changed), Reviewed today, notes and older notes, remove with Undo and Recently removed, search, filters and sorting, the 6-month review marker, Open in SNL lookup, Start a deal (filled in, nothing saved until the deal is, then Became deals), "On the watchlist" on the new deal form, Quick find's Watchlist group, two people at once (adding, editing different entries and the same one, a removal while editing, creating the row), the caps (300 entries, fields, the settings row's size), odd stored rows, old deals, the CEO (no link, no view, nothing written), an empty tracker, no settings table, phone widths, and nothing in the CEO view, Insights, the pipeline slide, the CSV, the Copilot brief or the browser's storage (screenshots `watch-*.png`). |
| `functions/valuation_test.ts` | The valuation function: book and tangible book, consensus estimates, exchange rates, P/TBV history, and its handling of Kensho and Frankfurter answers. |
| `web/workstreams.test.cjs` | Diligence workstreams on a deal: the standard list, add, edit, reorder, remove, the late mark, a row without a name, saving only what changed, old deals and odd stored values, the history in words, two people editing (different fields, the same list: keep theirs, use mine), the CEO read only, example data, an empty tracker, 300 deals, the Deals table and CEO view line (and nowhere else), the board pack's table and one-line fallback, Paste a deal, nothing in the CSV or Copilot brief, nothing sent anywhere; desktop and phone (screenshots `workstreams-*.png`). |
| `web/compare.test.cjs` | Compare deals side by side: the tick and the bar on the Deals table and the CEO view (a fifth pick refused, Clear, the keyboard), the comparison at `#compare/...` (every row against the page's own formats, n/d, highest and lowest, the bars, More, Differences only, opening and removing a deal, one left), addresses with deleted or too many deals, the key dates hook, Copy as table (read back from the clipboard), the slide, the CEO login, example data, an empty tracker, old deals, someone else saving or deleting, 300 deals, phone widths, nothing stored or sent (screenshots `compare-*.png`). |
| `web/followups.test.cjs` | Follow-ups: a banker's follow-up date and a parked deal's look-again date. The month arithmetic; the Due line and its links; the Look again strip (due, late, folded coming up, Reopen on the stage box with nothing written, Later and Undo, someone else's change first); the Banker CRM group, chip and row date; the offer after logging an interaction (saved at once) or typing a last contact (filled in the form); the editors, quick choices and the box following the stage; a deal moved back to active keeping its date unshown; history in words; two people editing; old rows and new records without the fields; Paste a deal with and without On hold; calendar files without the target or note; the CEO login (the read-only deal only, no writes); example data; an empty tracker; 300 deals and odd stored values; nothing in the CSV or Copilot brief; desktop and phone (screenshots `followups-*.png`). |
| `web/onepager.test.cjs` | The board pack's deal slides unchanged since the one-pager shares their builder (the XML compared with `fixtures/onepager-pack-slides.xml`); the one-pager from the deal editor and view (file name, every field, the title, derived multiples, diligence, key dates, outcome, documents, source line and house style), long text on one slide with "continued in the tracker", an empty deal, a hostile codename, an editor with unsaved changes, nothing that exports keep out, the CEO, example data refused; the banker call sheet (every line, the tally, notes, the league line only when loaded, others' contact details left out, Copy as text read back, Print on one portrait page with only the sheet, the keyboard, someone else's edit and a deletion while it's open, sign-out, an empty banker, the CEO never sees it); phone widths; nothing written, stored or sent (screenshots `onepager-*.png`, `callsheet-*.png`). |
| `web/hidelead.test.cjs` | The deal lead hidden (`SHOW_DEAL_LEAD` off): no Lead column, sort or phone-line entry on the Deals table, nothing on the board card, the read-only view, Compare deals, the one-pager, the board pack's deal slides (footnote: summaries written by Corp Dev), the calendar file, the Copilot brief or the change history; meeting mode's three tiles fill the row; no Tidy up line; the editor keeps the stored lead through a save (and a colleague's change made meanwhile); Paste a deal stores a Lead row silently; Quick find and the CSV keep it; switching it on brings every place back; 390 wide (screenshots `hidelead-*.png`). |
| `web/reviewfixes.test.cjs` | The fixes from the reviews of the newer features, each a check that failed before: Tidy up's fingerprints and pruning, calendar files from hostile stored values, sign-out clearing every view, an untouched deal editor never "unsaved", `#watchlist/<id>` in a new tab, Clear follow-up against someone else's note, impossible dates and odd list fields in every view for both logins (and never rewritten), the compare bar on the Board. |
| `web/valuation.test.cjs` | The Valuation tab's exhibits, settings and slides, and that Ascot's figures never leave the browser tab. |
| `worker/signon.test.mjs` | The Cloudflare Worker (`worker/index.js`) under Node, with Access keys made in the test: every way a request is refused (no token, expired, not yet valid, another application such as the lookup site, another team, wrong algorithm, bad signature, unknown key and the refetch after rotation, keys unreachable, settings missing), `/config.js` exactly (every key the Pages workflow writes plus the flag; secret keys refused), `/auth/session` passing on only the token and only for the site's own origin (a cross-site POST is refused), `config.js` under encoded spellings never served from the uploaded files, `/auth/signout`, `/auth/back`, and the security headers. |
| `functions/signin_test.ts` | The `signin` function: the token checks again, the two role lists (Corp Dev, CEO, both refused, neither refused and its access removed, then restored), non-ASCII addresses, logins held under `cf-` addresses no mailbox receives (none at the token's address), never taking over an existing login, two first sign-ins at once, the role moving up and down, links to existing logins (same id and name; missing; wrong role; twice; one login from two addresses; a second address later), the profile row as the logins script writes it, the answer's shape, the log (no address or token), the rate limit, and the real Supabase calls against a stand-in. |
| `web/signon.test.cjs` | Cloudflare sign-on on the page: no password form, the session and profile from `/auth/session`, the CEO read only, renewal before expiry and after sleep with an open edited drawer, Realtime re-authorised and rejoined, Cloudflare's sign-in ending (and Sign in again, with the Worker's own `/auth/back` page), no token in `localStorage` or `sessionStorage`, the refused message, sign out, the Microsoft panels at an unlisted address, desktop and phone; then the real supabase-js 2.117.2 against a stand-in for Supabase's HTTP and Realtime socket, under the Worker's Content-Security-Policy. Also checks the Pages route is unchanged. |
| `scripts/signon_logins.test.mjs` | `npm run logins -- retire-passwords` and `unlink`, with and without `--apply`, against a stand-in for Supabase. |
| `db/harness.test.mjs` | The disposable database itself: where it finds PostgreSQL, refusing to run while `SUPABASE_URL`, `DATABASE_URL`, `PGHOST` or the like is set, no network listener, never running the server as root, and the cluster stopped and its folder removed however the test ends (normally, a thrown error, Ctrl-C, killed outright). |
| `db/migrations.test.mjs` | Every migration applied in order to an empty database (with no server warning), then again: both runs succeed and the second changes nothing (schema dump and row counts); a third run with data in every table keeps every row; what 0002 rewrites; re-running 0001 or 0004 on its own after 0009 keeps 0009's rules; `supabase/digest_schedule.sql` against stand-ins for pg_cron, pg_net and Vault, run twice, with a new secret, and where Vault would allow duplicate names; 0010, 0011 and 0012 each one transaction (`begin` first, `commit` last), and a copy of each with a failing statement before its `commit` leaving the schema and rows exactly as before, on a first run and a re-run. |
| `db/rerun.test.mjs` | Re-running by hand, by full schema and data dumps: every migration run again on its own on a project that has them all changes nothing; a project at every point in the sequence, built with today's files or with 0001, 0003, 0004 and 0005 as the live project ran them (`db/before-0011/`), then running everything ends exactly as a new project; and those earlier files still put back older policies and (0001, 0003) the plain trigger functions 0010 replaces; the README's way back after one is run again (0009, 0010, 0011, 0012 and 0017 again, in order) ends exactly as a new project, schema and rows, for each earlier file and all four together, and running 0010 alone does not. |
| `db/hardening.test.mjs` | `0011_permission_hardening.sql` as the owner uses it: the verify query in its header (all false before, all true after), a second run, the roll back statements in its header (run as written; back to the policies and grants before), and a project without 0003 or 0005. |
| `db/ceo_payloads.test.mjs` | The page's own requests, replayed against the database: the page runs in Chromium against `web/mock-supabase.js` with a recorder around the client, as the CEO (asks, follows up), Corp Dev (marks answered, answers) and a login with no profile; every recorded request is then run as that login, with and without 0011. Proves the CEO can still ask, Corp Dev can still answer and close, and a login with no profile still gets the plain message. |
| `db/permissions.test.mjs` | What each login (Corp Dev, CEO, a login with no profile, anonymous, and the service role) may select, insert, update and delete in every table, on the real policies; who reads profiles; the CEO's questions (each field the page sends, and everything else refused); Alert notes and the alerts settings row; the history trigger; `updated_at` / `updated_by` stamping; the size limits; the functions and grants. |
| `web/noprofile.test.cjs` | A login with no profile on the password route: the plain message and the sign-in form, signed out, nothing else asked for or shown. |
| `db/archive.test.mjs` | The trash functions on the real migrations: every login (only Corp Dev may call them), a deal with 1,200 notes moved and restored with every row byte for byte as it was, a failure injected on the 500th note (moving and restoring) changing nothing, stale versions, twice, clashes, a linked banker both ways, a save and a CEO question from a second connection at the same moment, an old page's delete going to the trash, the CEO and anonymous never reaching the trash by any route, the service role (the digest) not seeing it, and the rollback in the migration's header run for real (records in the trash put back, the schema exactly as after 0011); with 0010: its restore marks through the trash and back byte for byte, the guard's narrow exception (nobody else can use it), restore_rows meeting a trashed id, 0010's rollback refusing while 0012 is there, and 0001, 0003 or 0010 re-run leaving 0012's functions in place. |
| `db/trash_integrity.test.mjs` | The trash kept whole (fixes from the review of 0010 to 0012): a record's id can't be changed by Corp Dev, the service key or the owner (changing a deal's id to one in the trash and deleting it made it vanish); a note on both a deal and a banker comes back only when both are out of the trash, in every order of moving and restoring, and when a restore races a move from a second connection; a note can't be moved onto a record in the trash; the service key can't write `archived_history` or call the inner trash functions, and still reads the trash and writes a backup's trash back; the trigger functions can't be called by a login. |
| `db/trash_random.test.mjs` | The trash under random sequences of requests, checked against a plain model (`db/trash-model.mjs`, written from 0012's documented rules) after every one: creates, saves with the right, a stale or no version, notes of every kind, moving and deleting notes, `archive_deal` / `archive_banker`, an old page's DELETE, restores in any order, ids in the trash written again, id changes, history rows brought back from a backup with 0010's restore marks, attempts by the CEO, a login with no profile, anon, the service key and the owner, and two or three requests at the same moment on two connections with an exact interleaving (no sleeps). Also, whatever the model says: nothing both in the tracker and the trash, nothing lost, no note pointing into the trash, counts that match, history rows that never change, rows back exactly as they went, nothing of a trashed record readable by the CEO, and a whole-tracker round trip through the trash at the end of every sequence. 150 sequences (about 6,000 requests) by default; see [Randomised suites](#randomised-suites-and-pending-tests). |
| `db/snapshots_random.test.mjs` | Weekly snapshots (0013) the same way, smaller: saves of the same and different ids by two Corp Dev logins, one after the other and at the same moment (the first to commit keeps the id; a rolled-back save leaves it free); every statement that could change or remove a row (UPDATE, DELETE, TRUNCATE, an upsert, MERGE, SELECT FOR UPDATE, a direct INSERT) under every login, the service key and the table's owner; and documents damaged at random, which must be refused with DD010, DD011 or DD012 (not the week due) and nothing else, leave no row, and never be kept against the documented rules, checked here in snapshot_save's own order (since the review: the full shape at every level, a confirmed schedule's week, Corp Dev reading only). |
| `db/snapshots_times.test.mjs` | Was pending (found by the suite above), now fixed in 0013: a cutoff of "-infinity" taking any week's id, "infinity" as a capture time (once a raw 22008), "now", "today" and "tomorrow" stored as times, and a made-up POSIX zone such as "FOO-167": each refused with DD010, nothing stored; what the page writes still saves. |
| `db/*.pending.mjs` | Known defects, one file each, found by the two suites above. Each fails today, and its first lines say what goes wrong, where, how serious it is and the smallest fix. `run.mjs` does not run them. Run one with `node tests/db/<name>.pending.mjs`; once its defect is fixed, rename it to `<name>.test.mjs` and take its name out of the suite that steers round it. |
| `db/postgrest_trash.test.mjs` | The same functions through a real PostgREST (`POSTGREST_BIN`), as the page calls them, each answer compared with the mock's (status, code, message, details, the data's shape), and what a database without 0012 answers, read by the page's own `trashMissingErr()`. |
| `db/backup_trash.test.mjs` | A backup with records in the trash restored into a fresh project (into the trash, never the tracker), in place after things moved (a record trashed since is held back), with an entry whose record is live here (left out, said), a record in the trash in the backup and restored here since (never removed by `--remove-extra`, said), into a replacement project with 0010 (the trash with its own stamps, its history marked through restore_trash_history, then restored from that trash), a deal with 650 notes moved to the trash while the notes are read, and restored between two tables (each read again, every note in the file once), and into a project without 0012 (refused). |
| `db/decisions.test.mjs` | The CEO decision queue (migration 0014) on the real migrations: every function and table under Corp Dev, a second Corp Dev, the CEO, a login with no profile, anonymous and the service key; the timeline append-only for everyone, the owner included; every status change and what each refuses; two people recording at the same moment (a second connection: the second gets DD010 naming the first); reopen and supersede keeping earlier outcomes; the CEO's response refused while switched off, and switched on in the throwaway database only (advisory, then binding); every kind of outcome leaving deals, bankers, notes, settings, history and the outgoing request queue byte for byte as they were; the trash both ways (Move to trash and an old page's delete), a recording racing a move, the CEO seeing nothing of a trashed deal's requests; a re-run; the header's rollback leaving 0012 exactly as it was; 0014 before 0012; a backup and restore round trip in place and into a replacement project with new login ids; with the weekly snapshots (0013): 0013 and 0014 in either order, twice, the trash carrying decisions while snapshots stay untouched, and one restore bringing back both. |
| `db/decisions_review.test.mjs` | The fixes from the review of the decision queue's database side, each a check that failed before: 0014 refusing without 0012 and changing nothing; the trash hook following the deal itself (a trash row written or removed by hand moves nothing; requests come back only with their deal; the trash's copies kept by the same rules; 0012's rollback carrying on, and 0012 run again working with no need to run 0014 again; the entry counting the requests); Discuss keeping a request waiting; who, why and when required; an edit setting aside a CEO response to the earlier wording; restore_decisions needing a started run, stamping what it adds and refusing crafted rows; the deal's codename kept; a stopped restore finished by running it again; a backup read across a decision being read again, and a request whose status disagrees with its timeline stopping the restore without `--accept-decision-mismatch`; what `--remove-extra` leaves behind. |
| `db/postgrest_decisions.test.mjs` | Needs `POSTGREST_BIN`. The decision functions and tables through a real PostgREST, called as the page calls them, each answer compared with the mock's (status, code, message, the answer's shape), the trash both ways, and the page's own "not set up yet" test on a database without 0014. |
| `db/mock_conformance.test.mjs` | The same operations, written as the page writes them, against `web/mock-supabase.js` and against the database: where they agree, and every place the mock is kinder (listed below). |
| `scripts/backup.test.mjs` | `npm run backup` and `npm run restore` basics: encryption, where files may go, reading tables 1,000 at a time by key (rows removed between two pages never make it skip another), reading again when the trash changed during the read (a move or a restore between tables; three tries, then a plain failure), what a restore writes back, the commands end to end. |
| `scripts/restore_replacement.test.mjs` | Restoring into a replacement project whose logins have the same usernames but new ids, and in place: the preview (the default, counts and ids only), the drafted and confirmed mapping, every refused mapping (missing, ambiguous, wrong role, wrong project), relationships, attribution, roles untouched, counts, `restore_log`, conflicts, `--remove-extra` (never a record the backup holds in its trash), a save, addition or removal here between the preview and the confirmation (nothing written, each record named; with and without `--remove-extra`), a wrong passphrase and damaged files (nothing read or written), and a restore stopped at every write and run again. Against `scripts/fake-supabase.mjs`, a stand-in for a Supabase project with the foreign key and triggers the restore meets. |
| `scripts/backup_format.test.mjs` | The encrypted file: `fixtures/backup-format-v1.json` (a backup in the first format, from made-up data) still opens, and every kind of damage gives one plain sentence. |
| `scripts/backup_status.test.mjs` | Scheduled backups: `BACKUP_PASSPHRASE`, whole-or-nothing files, failures, and `npm run backup -- status`. |
| `scripts/backup_coverage.test.mjs` | Fails when a migration adds a table the backup doesn't list, or the page or a function keeps a user id where a restore doesn't map it. |
| `scripts/release_workflow.test.mjs` | `.github/workflows/tests.yml` parsed as YAML (the pinned `yaml` dev dependency): valid, no duplicate keys; the triggers exactly (pull requests, pushes to main, Run workflow; no path filters); permissions, the run-wide group, no defaults or env; every job's settings and every step in order (name or uses, id, if, with, env, shell, and the run text, by SHA-256 for the two install scripts); the upload in `site` and the deploy in `publish` alone, each after the gate is asked again. When the workflow changes on purpose, update `EXPECT` in the test. The review's breaking edits (a skipped test step, a step that changes the page before upload, a shell that runs nothing, path filters, a second checkout, invalid YAML, a step time limit, and more, now also the deploy moved back into the upload job, a re-check removed from either job, the site job given Pages write) are kept as cases that must fail. Also: no other workflow publishes Pages or deploys the Worker; the backup and keepalive triggers unchanged. |
| `scripts/require_deno.test.mjs` | `tests/run.mjs` without Deno: the function suites skipped on a developer's machine, a failed run with `REQUIRE_DENO_TESTS=1` (which the workflow sets beside `REQUIRE_DB_TESTS=1`). |
| `scripts/release_docs.test.mjs` | README section 4 says what the workflow does: no rollback box, going back by **Revert**, what a re-run does, the "only main may publish" environment rule as a required numbered step, deleting old runs of the removed Pages workflow, the tests' full time, and the delay before the version line shows a publish. |
| `scripts/visibility_doc.test.mjs` | `docs/repository-visibility.md`: smaller runners in private repositories and the time limit, the keepalive stopping with the allowance, red publish steps on a free plan, Actions history made public on the way back, what GitHub's documentation answers no longer marked unverified, today's wording on artifacts, and nothing specific about the repository's history. |
| `scripts/release_gate.test.mjs` | `scripts/release-gate.mjs`, the decision to publish: tests failed, cancelled or skipped; an older run finishing after a newer merge, or re-run; a pull request (from a fork too); Run workflow on main, on a branch (a notice, tests only) and on a tag; GitHub not answering; then the script itself with a stand-in GitHub API, in release-check and again inside the publish job (`GATE_STAGE=publish`), where anything but yes stops the job. |
| `scripts/pages_config.test.mjs` | `scripts/pages-config.mjs`, the GitHub Pages copy's `config.js`: the same checks and keys as before, never a secret key, and the version (`build`: host, commit, date). |
| `scripts/worker_stamp.test.mjs` | `scripts/worker-stamp.mjs`, the version stamp wrangler writes before each Cloudflare deploy: run for real in throwaway git checkouts (clean, uncommitted changes, another branch, detached, not a checkout, a copy inside some other repository, no git, a stamp that can't be written; it never fails a deploy run from the repository root; local settings in `web/config.js` and the stamp aren't local changes), and `wrangler.toml`, `.gitignore` and `web/.assetsignore` as written. |
| `web/version.test.cjs` | The version line at the foot of the account menu: the GitHub Pages copy and the Cloudflare copy on both sign-in routes, both roles, desktop and 390px; "Development copy", an unknown commit, local changes, another branch, values that aren't trusted, a hostile branch name; keyboard and signed out. |
| `scripts/backup_workflow.test.mjs` | `.github/workflows/backup.yml`: off and green without its two secrets, secrets only where needed, only the encrypted file kept. |
| `scripts/synthetic_addresses.test.mjs` | Keeps real email addresses out of the public repository: every tracked file is read, and any address outside a short, commented allow-list (`example.test` and the other reserved domains) fails with its file and line. It cannot tell real names from made-up ones; those are for review. |
| `db/restore_drill.test.mjs` | The recovery drill against real databases: the real `npm run backup` of a synthetic project A (with 1,200 extra notes, so reads take two 1,000-row pages and writes three 500-row batches), then the real `npm run restore` preview, draft and confirmed mapping and `--apply` into a project B with the same usernames, new ids and one login missing; record counts against the preview's promise, every user reference, the gone logins' names, the backup author's five points (stamping, history, the upsert columns, `restore_log` under row-level security, the CEO's question and Alert notes), the whole permission matrix on B afterwards, B's history; in-place restores with `--keep-newer`, `--overwrite-newer` and `--remove-extra`; what the database does today with `updated_at`, `updated_by` and the history; and a restore cut after every one of its requests (before the request, and after a write but before its answer), never worse than none and finished by running it again. Through `db/rest-bridge.mjs`. |
| `db/restore_gone_trash.test.mjs` | From the go-live rehearsal: the real backup and restore scripts into a replacement project when a trashed record's history, or its trash entry, names someone with no login there (mapped to gone): the restore finishes, the trash and its whole history come back with that person emptied, and Restore from that trash gives the history back. Needs `db/golive-lib.mjs` from the rehearsal's suites. |
| `db/restore_stops.test.mjs` | Two restores that stopped part way though the preview said "Ready to restore", on the real migrations: a trash entry made by someone with no login in the replacement project, and in place a note (gone here) whose deal is in the trash here, which is now held back and said. |
| `scripts/restore_gone.test.mjs` | People mapped to gone, without a database: every uuid column naming a person that a restore writes (read from the migrations) is emptied as null, the preview says what is emptied, a run that stopped before a trash entry's history brings it back when run again; a note whose deal or banker is in the trash here is held back and said; a stop message ends with one full stop; "newer here" compared to the microsecond, as the database stores it. |
| `db/restore_provenance.test.mjs` | Migration 0010 (`supabase/migrations/0010_restore_provenance.sql`): applied twice, its header's rollback block run as written and every function, trigger and grant compared with before; that Corp Dev, the CEO, a login with no profile and anon can't reach the restore functions directly or through PostgREST's RPC, can't use the restore mark, and get nothing from setting a setting or a crafted insert, and that even the service key gets the exception only through the functions; the drill with 0010 (original stamps, mapped people, the history back once and marked, `restore_runs`, ids, permissions, Realtime's change stream); what `loadChanges`, the digest, Insights and `loadHistory` read afterwards; compare-and-set against a page opened before a restore; in place (stamped now, as before); and a restore cut after every request. |
| `db/bridge_vs_postgrest.test.mjs` | Needs `POSTGREST_BIN` (a PostgREST 12 binary; skipped with one line without it, nothing is downloaded). The same requests to a real PostgREST and to `db/rest-bridge.mjs`, each in front of its own database: status, body bytes, Content-Range, rows and history afterwards, the restore functions through RPC (and a Corp Dev or anon token refused by the real PostgREST); then the real backup and restore scripts through the real PostgREST (the bridge answering only Auth) and through the bridge, which must leave the same project. |
| `db/fake_vs_db.test.mjs` | The same requests to `scripts/fake-supabase.mjs` and, through `db/rest-bridge.mjs`, to the database: status, body and side effects, every request shape the scripts make, and the differences that remain (listed below). |
| `web/prop_snapshot.test.cjs` | Randomised (see [Randomised tests](#randomised-tests)). The weekly snapshot report under Node: a made-up tracker moved through two or three captures (deals added, removed, put back, renamed, moved between every pair of stages, valuations entered, removed, revised, exactly 0, very large, to the dollar), each capture built by the page's own code and read back in the key order PostgreSQL returns, against an oracle that never calls the report and counts in whole dollars. Every figure, list and count; what is drawn (a real 0 as $0M, a missing value as n/d, counts in the lists equal to the tiles); the same docs, the same report, nothing changed, no clock read; a snapshot against itself; A to B to C; tampered stored totals; any stored docs; 5,000 deals and a $1 trillion pipeline; the weekly cutoff in every time zone across every clock change. |
| `web/prop_snapshot_rules.test.cjs` | Was pending (randomised review, P1): the same inclusion rules with their keys in jsonb's order beside the page's own copy are the same rules, under Node and in the page (the mock now keeps stored snapshot docs in jsonb's key order). |
| `web/prop_snapshot_cutoff.test.cjs` | Was pending (P2): the weekly cutoff on its weekday and at its time on clock-change days in every zone, for any day and time a schedule can now be given. |
| `web/prop_snapshot_totals.test.cjs` | Was pending (P3): every one of the seven stored totals is checked against the snapshot's own deals. |
| `web/prop_activity.test.cjs` | Randomised. The activity rule's two copies (the page's block and `supabase/functions/digest/core.ts`, imported as it is under Node and run again under Deno when it is there) on notes and deals of every shape: the same answer or the same failure; both against the rule as its comment states it; the CEO's page without Alert notes; the digest's stalled deals against the page's. |
| `web/prop_paging.test.cjs` | Randomised. The page's paged loading under Node against a simulated table that changes while it is read (`prop/paging-sim.cjs`): `readPaged` alone (page sizes 1 to 1,000, a lower server Max rows, a failed page), then the whole follow-up (Realtime events, targeted reads, answers late and out of order, a dropped socket) until the page holds the table row for row. |
| `web/prop_paging_stale.test.cjs` | An older full read finishing after a newer one failed: the "couldn't refresh" notice stays up (the page may be out of date), and a later read that succeeds takes it down. Under Node, on the simulated table. |
| `web/prop_paging_maxrows.test.cjs` | A project whose "Max rows" is below the 100 ids the page asks for at once: after 60 notes are saved together, the page still holds every note, each as saved. Under Node, on the simulated table. |
| `web/prop_paging_digest.test.cjs` | Randomised. The weekly digest's own copy of the paged reader (`supabase/functions/digest/index.ts`, cut from the file, its types taken off by Node) against the same simulated table: the same properties as the page's reader, and a failed page stops it. |
| `web/prop_dates.test.cjs` | Randomised. `realDay`, today and days until in twenty time zones either side of local midnight, follow-up dates and lists, the key dates on a deal and their order, the 90-day timeline, and every way of sorting deals as a consistent order. |
| `web/prop_dates_odd.test.cjs` | A next step date stored as a number, true, a list or an object, and a stage start that isn't a time: sorting the deals, the parked deal's line on the Board and the Deals tab in the browser still work, the odd deal listed. |
| `scripts/prop_backup_restore.test.mjs` | Randomised. The backup and the restore on made-up projects (every covered table, the trash, snapshots with their withdrawals and weekly cutoffs, restore marks, removed logins): the encrypted file with one changed byte or another passphrase; a backup read while the project changes; a restore into an empty project and a second backup; a restore onto a project that has moved on, with every combination of flags; any mapping of user ids. Against `scripts/sim-supabase.mjs`, an in-process stand-in with `fake-supabase.mjs`'s rules plus the trash (0012) and the three insert-only snapshot tables (0013), held against `fake-supabase.mjs` on the same restores. |
| `scripts/prop_backup_orphan.test.mjs` | A deal and its first note added while a backup reads: the file never holds the note without its deal (the backup reads notes before deals and bankers). |
| `scripts/prop_kit.test.mjs` | The randomised suites' own kit (`prop/prop.cjs`): seeds reproduce, failures shrink, shrunk cases replay. |
| `prop/` | The kit (`prop.cjs`), the cutter that takes the page's code out of `web/index.html` by its own text (`page.cjs`), the simulated table (`paging-sim.cjs`) and the Deno helper for the digest's copy (`activity_deno.ts`). Not suites. |
| `db/golive.test.mjs` | The go-live of 0010 to 0013 as the owner does it (README, section 5f), on the project as it is live today (0001 to 0008, with and without 0009, from the copies the live project ran) filled through each login's own access with a production-like volume: a backup with the real script, the README's status check, each file pasted whole as the SQL editor sends it, every table's rows compared with before, what each login can do compared with before, each header's own check, a backup again; then 0012 first, 0011 skipped or first, 0013 first, a file twice. |
| `db/golive_paste.test.mjs` | A file pasted half: each of the four cut off at the end of a line and in the middle of one, sent as one message and statement by statement; nothing may change. A seeded sample by default (`GOLIVE_SEED=<n>` repeats it, `GOLIVE_LONG=1` tries every line, about six minutes). Then the beginning missing, which can leave part of a file in place: what stops working, and that pasting the whole file puts it right. |
| `db/golive_rollback.test.mjs` | Going back: each header's rollback copied from ROLLBACK BEGIN to ROLLBACK END on a project that has been used since go-live (snapshots, the trash), newest first, with what the text says is lost and kept checked row by row; the same block copied with the lines around it (nothing happens); forward again; the backup putting the snapshots back; one at a time out of order. |
| `db/golive_drill.test.mjs` | The recovery drill of README section 10, step by step, after go-live: `npm run backup` (passphrase typed at the prompts, saved where the README says), every migration pasted into a second empty database, logins made by the real `npm run logins -- add` (new ids, through `db/auth-front.mjs`), the drafted and confirmed mapping, `npm run restore -- ... --apply` (typing "restore"), the counts, user ids, stamps, permissions, and a Restore from the drill project's trash. |
| `db/golive_pages.test.mjs` | Needs `POSTGREST_BIN`. The page itself on the real database through a real PostgREST with the real supabase-js (`db/live-page.mjs`): the new page with no migration run (every screen, both logins, desktop and 390 wide; Delete is for good and says so), then with the four files pasted (the API knows the new functions within seconds; Move to trash and Undo), then the page as it is live before this release (read from git, skipped on a shallow clone) on the migrated database: what each action does. |
| `scripts/golive_docs.test.mjs` | The written instructions against the files: the README's go-live checklist (the files that exist, in order, with git pull, both reloads and the status query), each migration header's rollback block and notes, the weekly backup's page against `.github/workflows/backup.yml`, the recovery drill. |
| `db/production-like.mjs`, `db/golive-lib.mjs`, `db/live-page.mjs`, `db/auth-front.mjs` | Tools for those suites: the production-like project and its made-up records, pasting as the SQL editor does, comparing every row before and after, what the owner copies out of a header, the page on a real PostgREST, and the logins script on the harness. |
| `*.pending.mjs`, `*.pending.cjs` | Reproductions of defects that are reported and not yet fixed. `npm test` doesn't run them (their names don't end in `.test.`); each says at its top what is wrong and the smallest fix, and is renamed to `.test.` when the fix lands. Today: `db/snapshots_times` and `web/prop_snapshot_cutoff`, `_rules`, `_totals` (the weekly snapshots, 0013). |
| `db/trash_fixes.test.mjs` | Migration 0017 (the trash fixes) as the owner uses it: refused without 0012, twice, its header's check, its rollback (back to exactly 0012's three functions, the schema as before 0017), 0012 run again on its own needing 0017 again, and a save still logged if 0012 is rolled back while 0017 stays. |
| `db/trash_recreate_race.test.mjs`, `db/trash_restore_race.test.mjs`, `db/trash_reply_race.test.mjs`, `db/trash_phantom_parent.test.mjs`, `db/trash_restore_history.test.mjs`, `db/trash_ceo_dd006.test.mjs`, `db/trash_unlinked_flag.test.mjs` | The seven defects in the trash that 0017 fixes, each as found (most with two connections at the same moment, `db/pgwire.mjs`); each header says what used to happen. Skipped when `DB_SKIP_MIGRATIONS` leaves 0017 out. |
| `db/migration_deadlock.test.mjs` | 0017 pasted while a page saves a deal: no deadlock, the save answered; a save holding the history for three seconds: the paste gives way after two (lock timeout), changes nothing, and goes in when pasted again. |
| `db/restore_after_0010_rollback.test.mjs` | From the go-live rehearsal: after 0013 to 0010 are rolled back as their headers say, `npm run restore` in place still works (it asks whether 0010's functions are there, not only its table). |
| `db/question_clock.test.mjs` | Needs `POSTGREST_BIN`. From the go-live rehearsal: the CEO's question from a computer whose date is days out is refused by 0011, and the page says to check the computer's date and time (not to run 0005). |
| `tools/mutate.mjs`, `tools/mutants.mjs` | Not a suite: the mutation pass (see [Do the tests notice a real bug?](#do-the-tests-notice-a-real-bug)). `npm test` doesn't run it. |
| `fixtures/` | Test data. **Every person, email and deal codename in it is made up**; firm names are real (the import tests check firm matching and logos). |
| `out/` | Screenshots, board packs and calendar files from the last run. Not committed. |

## Rules for test data

The repository is public. Never put real people, real email addresses, deal codenames, targets or financials in a test. Use made-up names like the ones in `fixtures/`. Addresses go at `example.test`; `scripts/synthetic_addresses.test.mjs` fails on any other.

## Adding a test

Copy the nearest suite in `web/`, keep its `ok(name, condition, detail)` checks, and end with `console.log(`${pass} passed, ${fail} failed`)` and a non-zero exit code on failure; `run.mjs` picks up any `*.test.cjs` file. When a change is meant to alter behaviour that a test checks, update the test in the same pull request.

## Randomised tests

The `prop_*` suites make up their inputs from a seed, check a property that must hold for all of them, and, when a
case fails, shrink it to a small one and print the line that runs it again. The page's code is cut out of
`web/index.html` by its own text (never copied), and each suite also runs its properties against copies broken on
purpose, which must be caught ("teeth").

```bash
node tests/web/prop_snapshot.test.cjs                 # the default: a fixed seed, a few seconds
PROP_SEED=7 node tests/web/prop_snapshot.test.cjs     # another seed (PROP_SEED=random picks one and prints it)
PROP_LONG=1 node tests/web/prop_snapshot.test.cjs     # the long mode: minutes, hundreds of thousands of cases
PROP_ONLY="bridge" PROP_CASE=4711 node ...            # one case again, as a failure's message spells out
PROP_TAPE=3,0,17 PROP_ONLY="bridge" node ...          # the shrunk case again
```

`npm test` runs the default mode (all of them together take well under a minute). The long mode is for a change to the
code they cover: `PROP_LONG=1` on the suite nearest the change. `web/prop_activity.test.cjs` runs the digest's copy
under Deno too when `DENO_BIN` (or `deno`) is there.

**Pending tests.** A file named `*.pending.cjs` or `*.pending.mjs` is a defect's smallest reproduction, written as
the test that should pass once it is fixed: it fails today, the runner ignores it, and its header says what goes
wrong, how serious it is and the smallest fix. Run one directly (`node tests/web/prop_snapshot_rules.pending.cjs`); when
the fix is in, rename it to `.test.cjs` (or `.test.mjs`) so it joins the suite.

## Do the tests notice a real bug?

`tests/tools/mutate.mjs` plants one deliberate bug at a time in the product code (a "mutant": a revoke dropped, a role
check removed, a lock taken out, `gt` turned into `gte`, an `esc()` dropped), runs the suites that ought to catch it,
puts the file back exactly as it was, and prints a table: **killed** (a suite failed) or **survived** (everything
still passed). A survivor is either a gap in the tests, to close with a test that fails with the mutant and passes
without it, or a change that makes no difference to what the product does, which the list then marks `equivalent`
with the reason.

```bash
node tests/tools/mutate.mjs --check      # nothing is changed: every mutant's text is still in its file exactly once
node tests/tools/mutate.mjs trash        # only the mutants whose id contains "trash"
node tests/tools/mutate.mjs              # all of them: about two hours on four cores, one suite at a time
```

Set `DENO_BIN` and `POSTGREST_BIN` as for `npm test`; a suite that skips itself is reported as not run, never as a
pass. The mutants are in `tests/tools/mutants.mjs` (the file, the exact text to find, its replacement, the suites to
run): 132 today, most of them on the permissions in migrations 0005 and 0009 to 0013 and 0017, the trash's and the restore's
data safety, the page's paging, saving, trash and snapshot logic, the backup and restore scripts, and the release gate.
A suite may carry settings after a `|`: the mutants in 0012's text of the functions 0017 replaces run their database suites as `db/archive.test.mjs|DB_SKIP_MIGRATIONS=0017`, on a project without 0017. It is not part of `npm test`: it takes too long, and a changed line under a mutant would fail a release for no fault
of the change. Run it after changing one of those areas, and when you add a rule there, add a mutant for it. If the
text under a mutant has changed, `--check` says which, and the list needs the new text.

A file is changed only while its suites run. If a pass is stopped half way (Ctrl-C, or killed), the file is put back
at once or, at the latest, by the next run before it does anything else; `git status` should show no product file
changed afterwards. Run one pass at a time, and not while `npm test` or a deploy is reading the same checkout.

## Database tests

`tests/db/` runs the real migrations and row-level security on a throwaway PostgreSQL on your own machine, so a
policy mistake, or a migration that fails on its second run, shows up here and not on the live project. The browser
suites still use `web/mock-supabase.js`; these check the database underneath it.

```bash
npm test -- db/            # just the database suites
node tests/db/permissions.test.mjs
```

**What they need.** PostgreSQL's programs (`initdb`, `pg_ctl`, `postgres`, `psql`, `pg_dump`; version 16 is what
Supabase runs today). The harness looks in `$PG_BIN`, then `pg_config --bindir`, then the newest
`/usr/lib/postgresql/<n>/bin`; on Ubuntu `sudo apt install postgresql-16` is enough. Without them each suite is
listed as skipped and `npm test` still passes. The GitHub workflow installs `postgresql-16` and sets `REQUIRE_DB_TESTS=1`,
so there a database suite that finds no PostgreSQL fails the run instead of being skipped. `npm test` ends with a
"Database tests:" line saying how many database suites and checks ran, on which PostgreSQL.

**What they never do.** They refuse to start while `SUPABASE_URL`, `SUPABASE_DB_URL`, `SUPABASE_SECRET_KEY`,
`DATABASE_URL`, `POSTGRES_URL`, `PGHOST`, `PGPORT`, `PGUSER`, `PGDATABASE`, `PGPASSWORD`, `PGSERVICE` or the like is
set (unset them for the run). Each suite creates its own cluster in a new private temporary folder, with no network
listener (a socket file in that folder only), checks it is talking to that cluster, and stops and deletes it at the
end, after a failure, on Ctrl-C, and (by a small watchdog) if the test process is killed. Run as root, the server runs
as the `postgres` user (or `nobody`, or `$PG_RUN_AS`), because PostgreSQL refuses to run as root.

### The stand-ins for Supabase

`db/supabase-stand-ins.sql` is applied before the migrations, by the cluster's superuser (named `supabase_admin`, as on
Supabase). The migrations then run as `postgres`, which, as on Supabase, is not a superuser. It holds:

| Stand-in | How close to Supabase |
| --- | --- |
| Roles `anon`, `authenticated`, `service_role`, `authenticator`, `postgres` | As Supabase sets them up: the first three can't log in, `service_role` bypasses row-level security, `authenticator` switches to them as PostgREST does. |
| Default privileges in `public` | As Supabase: everything `postgres` creates there is granted in full to `anon`, `authenticated` and `service_role`. This is why the migrations revoke from `anon`, and why policies, not grants, keep logins out. |
| `auth.users` | Minimal: the columns the tests use, not Supabase Auth's full table. |
| `auth.uid()`, `auth.role()`, `auth.jwt()` | Written as Supabase writes them, reading `request.jwt.claims` (and the older `request.jwt.claim.sub`). |
| The `supabase_realtime` publication | Created empty, owned by `postgres`. Nothing streams. |
| `cron.schedule`, `cron.unschedule`, `cron.job`, `cron.job_run_details` (pg_cron) | For `digest_schedule.sql` only. Jobs are recorded, never run on a timer; a test runs a job's command itself. |
| `net.http_post` (pg_net) | Queues the request in `net.http_request_queue`; nothing is ever sent. |
| `vault.create_secret`, `vault.update_secret`, `vault.decrypted_secrets` (Vault) | Secrets kept as plain text (it's a throwaway database); a second secret with the same name is refused, as in Vault (fairly sure, not certain; `digest_schedule.sql` works either way, and a test checks both). |

Not stood in for, because nothing in `supabase/` uses them: storage, realtime's own schema and authorisation, Supabase
Auth's other tables, per-role statement timeouts. PostgREST's 1,000-row cap is applied by `db/rest-bridge.mjs` (and by
`db/postgrest.mjs` when asked, `restClient(db, who, { maxRows: 1000 })`). `digest_schedule.sql` is applied with its two
`create extension` lines left out, since the stand-ins take their place.

### Acting as a login

```js
import { startDb } from "./harness.mjs";
const db = startDb();          // a fresh cluster with the stand-ins
db.applyMigrations();          // supabase/migrations/*.sql in numeric order, as postgres, each as pasted into the SQL editor
db.seedLogins();               // ceo, corpdev1, corpdev2 (as scripts/logins.mjs seed) and "noprofile", a login with no profile
const ceo = db.q("ceo");       // or "corpdev", "corpdev2", "noprofile", "anon", "service"
ceo.rows("select id from public.deals");                          // {rows, error}
ceo.count("update public.deals set doc = '{}' where id = 'x'");   // {n, error}: rows touched (0 when a policy hides them)
db.q("ceo", { rollback: true }).count("insert ...");              // try a write and leave nothing behind
db.close();
```

`applyFile()` runs a file the way a paste into the SQL editor runs: a file whose first statement is `begin` and last is `commit` (0010 onwards) as it is, so its own transaction decides what applies and a stray `begin` or `commit` shows up as a server warning (returned as `warnings`, never swallowed); any other file in one transaction. `db/migrations.test.mjs` checks there are no warnings, and that a failing statement put just before a file's `commit` leaves the schema and every row as they were.

Each call is one request: its own transaction, with `set local role` and `request.jwt.claims` set as PostgREST sets
them for that login, so `auth.uid()`, `app_role()` and every policy behave as in production. Errors come back as
`{code, message}` with PostgreSQL's code (`42501` refused, `23505` duplicate, `23514` a check). `db/postgrest.mjs`
offers the page's own chain (`from().select().eq().order().limit()`, `insert`, `upsert`, `update`, `delete`) on top,
turned into SQL shaped like PostgREST's.

### Adding a migration test

1. Add the migration as the next number in `supabase/migrations/`. `db/migrations.test.mjs` picks it up: it must apply
   on an empty database and again without changing anything, and keep every row on a rerun. `db/rerun.test.mjs` also
   runs it again on its own after all the others, and from every earlier point in the sequence. If it narrows an
   earlier policy, keep the policy's name and make the earlier file create it only when missing (as 0001, 0004 and
   0005 do), or running the earlier file again would undo it.
2. Add its permission checks to `db/permissions.test.mjs` (or a new `db/<name>.test.mjs` copying its first lines): for a
   new table, add a row to the `EXPECT` matrix (a check fails until every table is in it), and test each rule under
   `corpdev`, `ceo`, `noprofile` and `anon`.
3. If the page uses something new from Supabase, teach `web/mock-supabase.js` faithfully and add the same operation to
   `db/mock_conformance.test.mjs`, against both.

Checks named **FINDING** or **NOTE** pin something the database allows today that the README doesn't describe; they're
reported, not fixed here. Those that `0011_permission_hardening.sql` fixed are now named **CLOSED** and check the gap
stays closed. One **NOTE** is left: `created_at` isn't stamped by the database (Corp Dev can set it on insert; the page
doesn't use it, and a restore sets it to keep a note's date; the CEO's questions can't). Checks named **KINDER** pin
where the mock is kinder than the database:

- it has no roles: every client is a Corp Dev user, so inserts, updates, upserts and deletes the policies refuse
  (the CEO, a login with no profile) succeed in the browser suites unless a test sets `__denyInsert`;
- the CEO sees Alert notes and the `alerts` settings row;
- the database's checks don't exist: the 64 KB settings row, the 256 KB doc, 1 to 64 character ids, a doc that must
  be an object, the CEO question rules;
- a login's update to `profiles` is answered with the row, as if it worked (its reads match the database: a login with no
  profile of its own reads none, as after 0011);

The decision queue (0014) is not kinder either: the mock's decision functions follow the real ones' rules, codes and messages (`db/postgrest_decisions.test.mjs`). The trash (0012) and the weekly snapshots (0013, only with `window.__snapshots`) are not kinder: the mock's `rpc()` and trash tables follow the real functions' rules, codes and messages, including refusing any login but Corp Dev when a test makes the mock's login the CEO (`db/mock_conformance.test.mjs`, `db/postgrest_trash.test.mjs`).

Two differences are closed: Supabase returns at most 1,000 rows per select by default, with no error, and the mock now
cuts reads the same way (`web/mocksupabase.test.cjs`); and an update or delete without `.select()` returns no data in
both. Still different rather than kinder: a direct write to `history` throws instead of answering with an error.

**The real PostgREST (optional).** `db/postgrest_paging.test.mjs` runs the page's paged reader (`readPaged`, cut from
`web/index.html` so it can't drift) through a real PostgREST in front of the throwaway database: the same server
software Supabase puts in front of Postgres. It proves the request the page actually sends (the `or(...)` filter on
`(updated_at, id)`, its quoting, the two-column order, the 1,000-row cap) is accepted and returns every row once, for
Corp Dev and the CEO. It needs a PostgREST binary and downloads nothing: set `POSTGREST_BIN` to the path of a static
release from the PostgREST project's releases page (12.2.3 was used when this was written); without it the suite
prints one "skipped" line and passes, `REQUIRE_DB_TESTS=1` or not, and `npm test`'s "Database tests:" line counts it
as skipped for want of PostgREST. With `POSTGREST_BIN` set but nothing there, it fails. The GitHub workflow fetches
PostgREST v12.2.3 (`postgrest-v12.2.3-linux-static-x64.tar.xz`), checks its SHA-256 against the one pinned in
`.github/workflows/tests.yml` (a different file stops the run) and sets `POSTGREST_BIN`, so both PostgREST suites run
there.

### Randomised suites and pending tests

`db/trash_random.test.mjs` and `db/snapshots_random.test.mjs` make their requests up from a seed. The same seed gives
the same sequence, on any machine. Inside `npm test` each runs a fixed set of seeds (the trash suite about half a
minute and the snapshots suite about a quarter of one on a busy four-core machine) and stops early rather than run
past its share of a minute.

```bash
node tests/db/trash_random.test.mjs                              # the default seeds
TRASH_RANDOM_SEED=random node tests/db/trash_random.test.mjs     # new seeds; the first is printed
TRASH_RANDOM_MINUTES=30 node tests/db/trash_random.test.mjs      # long mode: new seeds for 30 minutes
TRASH_RANDOM_SEED=20261226 TRASH_RANDOM_RUNS=1 node tests/db/trash_random.test.mjs    # one sequence again
TRASH_RANDOM_REPLAY=tests/out/trash_random-20261226.json node tests/db/trash_random.test.mjs
```

(`SNAPSHOTS_RANDOM_...` for the other suite; add `_VERBOSE=1` to print every request and its answer.)

**When one fails** it prints the seed, the shortest prefix of the sequence that still fails, and a shorter list of
operations it shrank that to, with what the model expected and what the database held or answered. The shrunk list is
also written to `tests/out/<suite>-<seed>.json` for `_REPLAY`. A sequence is replayed against an empty database, so a
failure that comes back is a property of the sequence, not of what ran before it. The run stops there; the trash
suite's long mode goes on to the next seed instead (up to five failures), so one long run shows every way it failed.

**Two requests at the same moment** are run on two connections kept open for the whole suite (`db/pgwire.mjs`): the
first is sent and held before its commit, the second is sent and either finishes or is seen waiting for the first
(`pg_blocking_pids`), and then both end, in either order or with the first rolled back. The result must be what one of
the two orders, run one after the other, would give. Nothing depends on timing. (The snapshots suite also sends some
pairs at once and lets them race: whichever the database takes first, the same check must hold.)

**Known defects.** Where a suite found something that is still open, the default run steers round exactly that case
(`knownDefect()` in the trash suite, `KNOWN_DAMAGE` in the snapshots suite) and a `*.pending.mjs` file reproduces it on
its own. `TRASH_RANDOM_KNOWN=1` stops steering (the run then fails on the first known defect it meets, which is how
they were found); `TRASH_RANDOM_KNOWN=trash_restore_race` stops steering round one, to check a fix under random load.

### Running without a migration

`DB_SKIP_MIGRATIONS=0017 node tests/db/<suite>.test.mjs` (numbers, comma separated) leaves those files out of
`applyMigrations()`, as on a project that hasn't run them: every suite must pass both ways. Suites that test the left-out
file itself say "skipped"; `db/trash_random.test.mjs` steers round the defects 0017 fixes when 0017 isn't there and
races them when it is.

### Rehearsing a go-live

`db/production-like.mjs` builds the project as it was before a release and fills it the way a live project is filled:
`buildOldProject(db, { with0009 })` applies 0001 to 0008 (and 0009) from `db/before-0011/` and the unchanged files,
`fillProductionLike(db, { scale, seed })` writes a few hundred deals and bankers and several thousand notes of every
kind (questions, answers, alert records, old odd rows) as the logins that would have written them, so every stamp and
history line is the database's own, then spreads their dates over the past months. `pasteAsEditor(db, text)` sends a
paste as the SQL editor does (the whole text in one message; `psql -c`), `snapshotRows()` and `diffRows()` compare every
row of every table before and after, `fingerprint()` is one string for the whole schema and data, and `rollbackBlock(n)`,
`headerCheck(n)` and `statusQuery()` read what the owner copies out of a migration's header or the README. A new
migration that the owner pastes by hand belongs in `db/golive.test.mjs` (and in the README's checklist, which
`scripts/golive_docs.test.mjs` checks against the folder).

### The backup and restore scripts against the database

`db/rest-bridge.mjs` is a small HTTP server, for tests only, that answers the requests `scripts/backup.mjs` and
`scripts/restore.mjs` make through supabase-js (PostgREST selects with `order`, `offset`/`limit` and `eq`/`in`/`gt`
filters, capped at 1,000 rows; upserts with `columns`, `on_conflict` and `Prefer: resolution=merge-duplicates`;
deletes with `in`; Auth's admin user list) from a harness database, as the service role, with PostgREST's statuses
and error shapes (409 for a foreign key, 400 for a check, 404 `PGRST205` for a missing table, 400 `PGRST204` for a
missing column, 400 `21000` for a delete with no filter as Supabase's pg-safeupdate gives). Anything else gets a loud
400, so a new kind of request fails a test. It listens on 127.0.0.1 only, answers only its own made-up key, and the
scripts get its address only in their own child process's environment (`bridge.childEnv()`): the test process never
sets `SUPABASE_URL`, so the harness's refusal to start while it is set stays true. `{ killAfter: n }` drops the
connection and stops listening after n requests (or, with `killMode: "after"`, after running request n but before
answering it), for the interrupted-restore checks.

`db/fake_vs_db.test.mjs` compares `scripts/fake-supabase.mjs` (the faster stand-in the script suites use) with the
database. Fixed in the stand-in where it was kinder: the 1,000-row cap, the doc size limits (approximated by the JSON
text's size), 1 to 64 character ids, profiles' username rule and uniqueness, `select=` columns, key order in a
document (jsonb compares values), an upsert without `on_conflict` (the primary key), quoted ids in `in.(...)`.
`db/bridge_vs_postgrest.test.mjs` checks the bridge itself against a real PostgREST 12.2 when `POSTGREST_BIN` is set.
It found, and the bridge and the stand-in now copy, that an upsert which only updates answers 200 (201 only when a row
was inserted) and that an RPC with the wrong arguments is 404. Two differences remain: PostgREST 12.2 answers a
missing table with 404 `42P01` where newer PostgREST (13) and the bridge say 404 `PGRST205` (the backup accepts both),
and plain PostgREST deletes every row on a DELETE with no filter where Supabase (pg-safeupdate) and the bridge refuse.
The bridge leaves PostgreSQL's `details` text out of errors.

Differences that remain between the stand-in and the database, both harmless to the scripts: timestamps come back as stored (`...000Z`) rather than as
PostgreSQL writes them (`+00:00`), and the stand-in refuses the service key writing `history`, which the database
allows.

