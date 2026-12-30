# Ascot deal desk

The **Active Deals Forum**: M&A deal tracker and banker CRM for Corporate Development, styled on the Ascot PPT template. The page heading and browser tab read "Active Deals Forum".

- **CEO view (read only):** four headline tiles (active deals, at LOI or diligence, pipeline EV with total GWP, and deals needing attention: overdue, inactive or with an open CEO question), pipeline by stage, the next 90 days as a week-by-week strip with a list underneath, deal summaries with V2030 category, valuation, GWP, P/BV and each deal's profile and other docs (SharePoint links), and a line linking to Performance Benchmarking and the AGL financials when those links are set (section 7). Click a tile or a stage row to list just those deals. On a phone the tiles and the next 90 days come first, and the other sections open when you tap their heading.
- **Since we last met (CEO view; every login):** under the headline tiles, the dashboard says what has changed in the pipeline since the last meeting: deals added, advanced, moved back, reopened, put on hold, dropped (with the reason and the outcome note) and closed, valuation changes, and a row of tiles taking the active pipeline's valuation from then to now (then, plus new deals and reopened ones, plus or minus valuation changes, less deals dropped, closed or put on hold, equals now; it always adds up). Choose **Last meeting**, **7**, **30** or **90 days**; the choice is remembered in the browser. Corp Dev sets the meeting with **Set the last meeting date** (a date and time, or **Use now** straight after a meeting); it is saved once for everyone, so the CEO sees the same period, and with no date set the section shows the last 30 days. A deal's name opens the deal. It is worked out in the browser from the change history (section 5) from the start of the period; without the history it shows only the deals added and each deal's latest stage change, and says so. It follows the External / Internal filter, deals in the trash are never counted, and Corp Dev can leave it out with **CEO view sections** on the Deals tab. Needs the settings table (0004) to save the date; no other set-up.
- **Capital view (CEO view; every login):** switch the CEO view from Dashboard to **Capital** for the pipeline as a CFO reads it: the capital the active deals would take (valuation × stake; a deal with no stake entered counts at 100%), the capital at LOI or diligence, the premium, book value and net income in the pipeline with a premium-weighted combined ratio, and price to book across the deals that have both figures; then **Capital by stage**, **Capital by closing target** (by quarter, from each deal's Closing target; a target that has passed is marked, and deals with none are listed apart), and **Deal economics**: every active deal's valuation, stake, capital, GWP, book value, net income, combined ratio, P/BV, P/E, ROE and closing target, with a total. **Copy as table** copies that table for Excel, Outlook or Word. Only figures the deal teams entered and arithmetic on them: before financing, costs and price adjustments, and no probability is applied. It follows the External / Internal filter and leaves out deals on hold, closed or dropped, as the dashboard does. Nothing is saved or sent.
- **Pipeline slide (CEO view):** switch the CEO view from Dashboard to Pipeline slide for the one-page table (company, ownership, HQ, 2025 key stats, project name, V2030 category, description, current status, sell-side advisor), grouped External, Internal and Passed deals. **Download slide (.pptx)** builds it as 16:9 slides in the browser (`Ascot-pipeline-YYYY-MM-DD.pptx`, about 11 rows a slide). It follows Ascot styling (Arial, magenta title, navy header, spectrum stripe, footer) but isn't built from the official Ascot template file, so paste it into the template if you need the exact master.
- **Year in review (Corp Dev and the CEO):** **Year in review** (Deals toolbar, Insights, top of the CEO view; `#review`, `#review/<year>`) lists every deal looked at in a calendar year: deals first recorded that year (created date, else the first change history entry) and deals whose stage changed that year (from the change history, or the stage or outcome date on the deal); the page says which rule counted and whether the history covered it. Headline counts (still live, closed, on hold, passed by today's stage), the Internal / External and deal type split and total EV; **Why we passed** groups dropped deals by reason, largest first, with the stage reached, date dropped, EV and outcome note; then Closed, On hold and Still live. Each deal shows a brief description under its name, from its Business description (the first sentence, cut to about 160 characters with the full text as a tooltip; nothing when empty). **Copy as text** (the description after the deal's name) and **Download (.pptx)** (a summary slide and the passes by reason, each name with its description in a smaller font when there are 10 names or fewer). It shows only what the CEO can already read (no deal lead, Alert notes or follow-up dates) and never the trash. Calculations in `web/index.html` between `// year-review-begin` and `// year-review-end`.

**Deleted deals in Year in review (Corp Dev).** A deal moved to the trash still counts in Corp Dev's Year in review and Year wrapped, in every count, list and card, marked "Deleted <date>" in the lists and "(deleted)" in Copy as text and the slides; the small print says how many deleted deals are included. The **Include deleted deals** switch (on unless you turn it off; remembered in this browser) leaves them out. When you move a deal to the trash, untick **Keep it in Year in review** for junk (a test deal, a duplicate): the deal is then marked "Not counted in Year in review" and left out, in the trash and if it is restored (the deal's editor shows the mark, with **Count it again**). The CEO's Year in review and Year wrapped never include deleted deals. This needs `supabase/migrations/0018_review_reads_trash.sql` (section 5f, step 15), which lets Corp Dev logins, and nobody else, read the deals in the trash; until it is run, Year in review says "Deleted deals aren't included yet" and works as before.

**Paste past deals (Corp Dev).** In Year in review, **Paste past deals** adds this year's deals in one go from a table with a header row, pasted from Copilot or Excel (tab-separated, a Markdown table or CSV). A preview shows how each row will be saved, with a tick and plain warnings: each row has a **Save as** choice set from the outcome (Passed, Dropped or Declined to Dead; Closed; On hold; Still live to the furthest stage reached, else Screening), which can be changed before adding. A row whose outcome is missing, "not stated" or not recognised has no Save as and can't be ticked until one is chosen, and a still-live row is unticked until ticked on purpose, so a paste never adds a live deal by default; the line above **Add** counts the ticked rows by kind ("Add 14 deals: 10 passed, 2 on hold, 2 live"). Brief description (also read as Description, Business description, What the company does or Business) is saved as the deal's Business description, up to 600 characters; a table without it still reads. Reason we passed must be one of the tracker's seven reasons, First seen becomes the deal's created date so it counts in that year, a row with no codename takes the company name, and a deal already in the tracker (Tidy up's same-deal rule) or repeated in the paste is unticked. **Add** creates the ticked rows as new deals through the page's normal write, never changing an existing deal or offering the opportunity alert; the pasted text is never stored or sent. Each new deal is marked with `pastedAt` and `pastedBatch` (bookkeeping, never shown in the editor). **Recently pasted deals**, in the same panel, lists the deals a paste added, by batch, newest first, plus those the earlier version added (known by its fingerprint: created at noon, no bankers, team, links or next step, and unchanged since or with a Source in the note) under "Probably pasted"; tick them and **Mark as passed**, **Put on hold** or **Move to trash (not counted in Year in review)**, which saves `notForReview: true` and then moves each deal to the trash, with Undo. Ask Copilot in Outlook exactly this (also behind **Copilot prompt**, with **Copy**, in the panel):

```
Search my Outlook email from 1 January this year to today for every M&A opportunity we were shown or looked at: teasers, CIMs, NDAs, process letters, banker approaches and our replies. Make one row per company or project, merging the emails about the same deal.

Return only a table, with no text before or after it, with exactly these columns in this order:
Company or project | Brief description | Codename | First seen | From | Deal type | Internal / External | Furthest stage reached | Outcome | Reason we passed | Date we passed | Outcome note | Valuation | Evidence

Rules for each column:
- Company or project: the target company's name, or the project's description if the company isn't named.
- Brief description: one or two sentences on what the company does (its business, products and markets), from the emails; "not stated" if the emails don't say.
- Codename: the project name the seller or the bank used, such as Project Example.
- First seen: the date of the first email about the deal, as YYYY-MM-DD.
- From: the bank, advisor or person who brought it to us.
- Deal type: one of Acquisition, Minority investment, MGA / program, Reinsurance / capacity, Divestiture, Partnership, Other.
- Internal / External: External for buying all or part of a company; Internal for bringing in business or capacity without buying a company.
- Furthest stage reached: one of Teaser, NDA, CIM, IOI, LOI, Diligence.
- Outcome: one of Passed, Dropped, Declined, Closed, On hold, Still live.
- Reason we passed: exactly one of Price / valuation, Lost to another buyer, Strategic fit, Diligence findings, Seller withdrew, Timing / capacity, Other. Only when the outcome is Passed, Dropped or Declined.
- Date we passed: the date of the email that ended it, as YYYY-MM-DD.
- Outcome note: one short sentence on what decided it.
- Valuation: the enterprise value in $M as a plain number, such as 120.
- Evidence: the subject line and date of the email that best supports the row.

Write "not stated" in any cell the emails don't answer. Don't guess, and don't add columns.
```

- **Internal and External:** each deal is either External (buying all or part of a company; blue) or Internal (business or capacity without buying a company: MGA / program, reinsurance / capacity, partnership; teal). It follows the deal type unless changed on the deal; the CEO view (with an All / External / Internal filter), Deals filters and board pack show the split. The tracker still stores these as "Acquire" (External) and "Add" (Internal), so saved deals, snapshots, filters and the alert are unchanged; only the words on screen, in exports and in the CSV header ("Internal / External") changed. Paste a deal accepts either wording.
- **Deals and Banker CRM (Corp Dev):** add, edit and delete deals, bankers and notes; SharePoint links per deal; CSV export. The Banker CRM lists bankers linked to an active deal (Screening to Diligence) first, under **On active deals**, with everyone else under **Other bankers**; an **On active deals** filter shows only the first group.
- **Inline editing on the Deals table (Corp Dev, on a computer):** in the table (not the Board), click a deal's **Stage**, **Priority**, **EV ($M)**, **Next step** (the text and its date) or, for a dropped deal, **Reason** (why it was dropped and the outcome note) to change it in place; or Tab to the cell and press Enter or F2. Enter or **Save** saves, Escape or **Cancel** leaves it as it was, and moving on with Tab or a click saves too. A cell shows a frame and a pencil when you point at it or reach it with the keyboard. Moving a deal to Dead asks why it was dropped (the editor's list) and saves nothing until a reason is chosen; moving to Closed or Dead dates the outcome today when it has no date. Each save is the deal editor's save for that cell: the same checks (a number for EV, a real date), only the changed fields written, your name on it, the change in the deal's history, and it counts as activity exactly as the editor's save does. If someone else changed the same field first, nothing is overwritten: the row shows their version and says who changed it. Clicking anywhere else on the row, or **Edit**, opens the deal editor as before. On a phone (the cards) a tap opens the editor as before; the CEO view, view-only logins and example rows don't change. Code in `web/index.html` under "inline editing on the Deals table" (what a cell may save: `// inline-edit-rule-begin` to `// inline-edit-rule-end`).
- **Board view of the pipeline (Corp Dev):** on the Deals tab, **Table / Board** switches the list to one column per active stage (Screening, NDA signed, LOI, Diligence), each headed by its stage, the number of deals and their total valuation, with a card per deal: codename, target, Internal or External, valuation, next step and its date (overdue ones marked), Inactive or Active, days in stage and the diligence line. On hold, Closed and Dead sit underneath as folded rows with their counts. The search, filters and Internal / External split work on the board as on the table. Click a card to open the deal. Drag a card to another stage, or use **Move to** on the card (works with the keyboard and on a phone): only the stage changes, saved exactly as the deal editor would save it, and the message that follows has **Undo**. Moving to On hold, Closed or Dead opens the deal with that stage chosen so you can add the date and reason; nothing is saved until you do. If someone else changed the deal's stage first, the deal opens with the usual "Someone else saved this deal" choice. A link to `#deals/board` opens the board. Example rows can't be moved, and the CEO view doesn't change.
- **Quick find (every login):** **Find** in the header (or Ctrl+K, Cmd+K on a Mac, or / when you're not typing in a box) opens one box that finds deals (codename, target, sector, type, ownership, HQ, sell-side advisor, lead, next step, CEO summary, key risks), bankers (name, firm, title, coverage, relationship context) and notes, grouped, best matches first, with the words highlighted. Capitals and accents don't matter, and every word you type has to be in the same deal, banker or note. Up and Down move, Enter opens the deal or banker (a note opens the one it's on), Escape closes. With nothing typed it lists the five most recently updated deals. It only shows what you can already see: the CEO login finds the notes and questions its deal view shows, not banker notes or alerts, and a banker opens on their row in the Banker CRM. It searches what's already on the page: nothing you type is sent or saved. If the form you have open has unsaved changes, it says so instead of opening another record.
- **Diligence workstreams (Corp Dev edits; every login sees them):** each saved deal's drawer has a **Diligence** section for the workstreams the team tracks once a deal reaches LOI or diligence: a name, an owner, a status (Not started, On track, At risk, Blocked, Done), an optional due date and a one-line note on what's still open. A deal with none shows one line with **Add the standard workstreams** (eleven, from Financial and accounting to People and culture, all Not started) and **Add a workstream**; nothing is added by itself. Corp Dev adds, edits, reorders and removes them and saves with the deal; a workstream past its due date and not done is marked late in the drawer (it doesn't make the deal overdue). The Deals table and the CEO view's deal summaries show one line for a deal that has workstreams ("Diligence 4 of 11 done, 1 at risk"), the CEO sees the list read only in the deal, changes show in the deal's history in words ("Diligence: Legal now At risk; Tax added"), and the board pack's slide for the deal gets a small status table (or that line when there are too many to fit). Old deals simply have none, and no setup is needed.
- **Follow-ups (Corp Dev sets them; every login sees a parked deal's):** a banker can have a **Follow up on** date and what it's about ("Lunch after their Q1 pitch"), and a deal that's On hold or Dead a **Look again on** date and why ("Seller said to come back after year end"), with one-click choices of 3, 6 or 12 months. The Banker CRM lists **Follow-ups due** at the top (today or late, oldest first, late marked), then those coming up in the next 14 days, with a **Follow-ups due** filter and the date on each banker's row. The Deals tab shows a **Look again** list above the table when a parked deal's date has come round (those coming up in the next 30 days are folded underneath), with **Reopen** (opens the deal on its stage) and **Later** (three months on, with Undo). Both tabs show a **Due today or late** line linking to each list. Logging a call, meeting or sent email, or changing the last contact date, on a banker whose follow-up is due offers to clear it or set the next one; nothing changes without a click. Each has **Add to calendar**, titled with the banker's name or the deal's codename only. A deal moved back to an active stage keeps its date, but it isn't shown or counted. The read-only deal view shows the date and why to every login; the CEO view and its tiles don't change, and none of it goes in the CSV, board pack, digest or Copilot brief. Old deals and bankers simply have none, and no setup is needed.
- **Pipeline insights (Corp Dev):** the **Insights** tab shows how the pipeline behaves: the funnel (how many deals reached Screening, NDA signed, LOI, Diligence and Closed, and the share that went on from each stage), time in each stage (median and longest, for deals that moved on and for open deals now), where deals come from (origin, process, Internal or External, deal type, with how many are active, on hold, closed or dropped), why deals were dropped and at which stage, banker firms (deals brought, reached LOI or later, closed; only deals in this tracker) and deals added, closed and dropped by year. Each section starts with a plain-English reading. Filter by period (all time, last 12 months, this year, last year) and by Internal or External; click any count to list its deals and open them; **Copy as text** copies the readings and figures for an email or a slide. It's worked out in your browser from the tracker and, where it's switched on, the change history (migration 0003; without it, only where deals are now is known and each section says what that leaves out). Nothing is saved or sent. The CEO view has no Insights tab.
- **Banks first on a deal (Corp Dev):** in the deal editor, **Bankers on this deal** starts with **Bank / firm**: choose a firm (the list is every firm in the Banker CRM, A to Z, with how many bankers each has; bankers with no firm are under "No firm") and press **Add firm**, then optionally tick that firm's bankers. Many firms on one deal is fine, and a firm can be on a deal with no banker ticked. **Remove** takes a firm off and unticks its bankers. The chosen firms are saved in the deal's `bankFirms` (firm names, up to 20, plus the firms of any ticked bankers); deals saved before simply have none and open with their bankers' firms already chosen. The Deals table's Bankers column, the deal view, Compare and the CSV show firm-only firms too, each firm once. Tidy up no longer says a banker-led deal has no banker when a firm is on it. Banker measures (league table, introductions, Insights' banker firms) still count ticked bankers only. No setup is needed.
- **Banker introductions (Corp Dev only for now):** each deal can say who introduced it: **Introduced by**, under the bankers on a deal in the editor, chosen from the bankers ticked (a deal can't be saved with a source who isn't ticked), or "Not introduced by a banker", or left as "Not recorded". Every other banker ticked is an adviser on the deal. The source is never worked out from the order bankers were linked, and choosing it doesn't count as deal activity (the 30-day Inactive clock). The Banker CRM's **Introductions** view lists, by firm and by person, the deals introduced, how many reached NDA, LOI and closing (the furthest stage reached: from the change history where it has the deal, its current stage otherwise), how many have no known furthest stage, the deals advised but not introduced, and the deals linked with no recorded source; every count lists its deals when clicked. Each count says how many of the row's deals have a known stage ("5 of 6 known"); a percentage shows only when all of them do and there are 5 or more, and the page says when the change history doesn't cover some deals (rates then can't be compared fairly). Two records count as one deal only when their targets are the same name exactly and Tidy up hasn't been told they are different, shown as "(2 records)". Firms are grouped as the league table groups them, and a banker's introductions count for the firm they are at now. Rows are listed by name, never ranked. **Relationships due for attention** lists people and firms with the reason: no real contact in 90 days; a Strong or Active relationship with none in 60 days (the Reconnect rule); on an active deal with no call, meeting or email (on the banker or on that deal) in 30 days; or a follow-up due. Under the league table, **Possible coverage gaps** lists deals involving the companies we track where S&P records a bank advising the seller and no deal in the tracker has a codename or target matching the name: a prompt to ask, never proof that the bank didn't approach the team; a deal held under a codename, a description or another legal name shows too. It says how many market deals had a bank and how many at a firm in the CRM, lists the matches, repeats the league table's notes on missing data, uses only the market data already loaded, and shows nothing when that data is loading, unavailable, not configured, for another company list or more than 30 days old.
- **Weekly pipeline snapshots (Corp Dev only for now; needs migration 0013, section 5d):** the top of the **Insights** tab keeps a dated copy of the pipeline each week and compares one week with the last: opening and closing pipeline EV, new opportunities, advances and regressions between stages, deals reopened, changes in valuation, exits by reason (closed, dropped with its reason, on hold, or no longer in the tracker), inactive deals (by the 30-day rule stored with the snapshot; a status set by hand isn't stored in a snapshot) and outstanding decisions. An EV bridge (opening + new + reopened + revisions + EV entered where it was missing - EV removed - exits = closing) must add up, or the page says so instead of showing the figures; its figures are drawn to the decimals at which the lines on screen add up to the closing figure on screen, and stage moves inside the pipeline are a memo with no effect on EV. A missing EV shows as n/d and is never counted as 0; a line where no deal has an EV shows n/d. **Nothing is captured until a Corp Dev login confirms the weekly cutoff** (day, time and time zone; Friday 17:00 in the browser's zone is proposed, and the database refuses a zone it doesn't know at that moment); **Change** sets a new one from the week after the current one, and every change is kept. Then each week is saved when a Corp Dev login has the tracker open after the cutoff, after the page has read the whole tracker again and found nothing changing underneath; opened later, it is saved then and labelled captured late (the database decides, from its own clock). A week nobody opened is shown as "No snapshot for this week"; nothing is filled in. **Capture baseline** saves the pipeline for a meeting under a label of your own (up to 20 a day each), and **Since baseline** compares it with the latest snapshot after it. A report has its own address (`#insights/<from>/<to>`). **Nothing is ever deleted or changed**: a wrong snapshot is **withdrawn** with a reason (kept for good, with who and when), left out of every report and shown as withdrawn, and a withdrawn week can be **captured again** (labelled late). So a report reads the same after later edits, renames or a move to the trash. The CEO sees none of it until the owner decides (section 5d). Nothing runs on a server: no page open, no snapshot.
- **Decision requests for the CEO (Corp Dev asks and records; the CEO reads; needs migration 0014, section 5e):** **Decisions needed** near the top of the CEO dashboard lists what is waiting, overdue first, with Corp Dev's recommendation, the owner, the deadline and a link to the deal. Each deal's drawer shows its requests with their whole timeline; Corp Dev requests, edits, records the decision (who decided, when, why, the next action), reopens, replaces and withdraws. A decision never changes a deal or sends anything.
- **Meeting mode (every login; `MEETING_MODE` in `web/index.html` turns it off):** **Start meeting** (top of the CEO view, and on the Deals tab for Corp Dev) walks the Corp Dev and CEO meeting full screen, straight from the live tracker, so no slides need preparing (the PowerPoint exports are unchanged): the decisions waiting (overdue first, with Corp Dev's recommendation, the owner and the deadline), what changed since the last meeting (the weekly report's figures between the latest baseline, or else the last weekly snapshot, and the tracker now; Corp Dev only while the CEO's weekly report is off), the next 30 days (next steps, key dates, decision deadlines, late workstreams, and for Corp Dev the follow-ups), then one screen per active deal with **Open the deal** for its usual drawer, and a wrap-up of the decisions shown and the screens ticked **Follow up after the meeting**, with **Copy as text**. Arrow keys, Page Up and Down, Home and End step through it and Escape leaves; on a phone it is one scrolling list; `#meeting/<n>` opens a screen. Someone else's save redraws the screen in place. Nothing is saved or sent, and the ticks last only for the meeting; record outcomes in the tracker as usual.
- **Tidy up (Corp Dev):** **Tidy up** on the Deals tab (with a count when there's something to do) lists what's worth fixing before the CEO view, board pack or digest goes out, grouped and one line each: active deals with no next step, a next step with no date or past its date, no updates or notes in 30 days; deals at LOI or diligence with no valuation, no GWP, equity or net income, no key risks or no profile document; active deals with no CEO summary, target, deal type, V2030 category or priority, or banker-led with no banker linked; closed or dead deals with no outcome date, and dead ones with no reason; bankers with no email or phone, or on an active deal and not contacted in 90 days; and deals or bankers that look like the same one twice. Click a line to open the deal or banker at the field to fill in. **Not needed** (or **Different deals**) hides a line for the whole team until what it's about changes, and **Show dismissed** brings it back. It's worked out in your browser from the tracker; only the list of dismissed lines is saved. On a new deal, a codename or target that looks like one already in the tracker (active or not) gets a quiet note under the fields, "Looks like Project Harbor (Calloway Insurance Co, Dead since March 2025). Open it", which opens that deal in a new tab so nothing you've typed is lost; it never stops you saving. The CEO login doesn't see any of this.
- **Watchlist (Corp Dev):** **Watchlist** on the Deals tab (with the number of companies) is the team's shared list of companies worth knowing before they are deals: the MGA whose founder is nearing retirement, the carrier a sponsor has held for years. Each entry has the company's name, what it is in one line, why it's interesting, ownership, HQ, how likely it is to come up (Unknown, Unlikely soon, Possible, Likely within a year), who on the team follows it, the closest banker from the Banker CRM, a website, when it was last reviewed (**Reviewed today** sets it) and a short log of dated, signed notes. Search, filter (by likelihood, **Not reviewed in 6 months**, **I follow**) and sort (name, likelihood, last reviewed, follower). With the SNL lookup address set, each entry has **Open in SNL lookup** (only the company's name goes). **Start a deal** opens the new deal form filled in from the entry (target, ownership, HQ, website, banker, deal type and sector where "what it is" says so plainly, and the why as a draft CEO summary); nothing is saved until you create the deal, and then the entry moves to **Became deals** with a link to it. A new deal whose target looks like a watchlist entry gets a quiet "On the watchlist: ..." note under the fields, which never stops you saving, and **Find** finds watchlist entries too. Remove asks first and offers **Undo**; the last 20 removed stay under **Recently removed** for everyone. It's kept in one row of the settings table, so it needs no setup, and it's kept apart from deals: it never counts in the pipeline, the CEO view, Insights, the board pack, the pipeline slide, the digest, the CSV or alerts. It's shared with everyone who has a login: the CEO login has no Watchlist on screen but could read the list from the database, so keep in it only what's fine for the CEO to read. The list holds up to 300 companies, as space allows (the settings row holds about 60 KB; the page says how full it is and refuses politely when it's full).
- **Compare deals (every login):** tick **Compare** on two to four rows of the Deals table or the CEO view's deal summaries (the tick shows when you point at a row, and always on a phone), then click **Compare** in the bar under the table ("2 picked: Project Harbor, Project Lumen"). The deals sit side by side, in the order picked: company, stage and how long it has been there, priority, V2030 category, origin and process, the figures (valuation, GWP, equity, net income, stake, combined ratio, P/BV and P/E, with the highest and lowest marked and a bar for scale), next step, key dates, the diligence line, key risks, CEO summary (**More** opens it in full), sell-side advisor and bankers. **Differences only** hides rows where every deal is the same. Click a deal's name to open it, or × to take it out. **Copy as table** puts the comparison on your clipboard to paste into Outlook, Word or Excel, and **Download slide (.pptx)** builds it as one slide. The address (`#compare/...`) can be bookmarked or sent to a colleague; a deal that has since been deleted is left out with a note. The CEO sees only what the deal view already shows them. Nothing is saved or sent, and no setup is needed.
- **Key dates (Corp Dev edits; every login sees them):** each deal's editor gathers its dates under **Process and key dates**: the NDA, IOI and LOI dates and bid deadline as before, plus exclusivity ends, signing target, regulatory approval (expected) and closing target, and up to six **other dates** of the team's own (a label and a date, such as a management presentation). Each can be ticked **Done**; a passed NDA, IOI or LOI date counts as done once the deal's stage has moved past it. The deal's drawer lists the dates with the next one first and how far away each is ("in 12 days", "3 days ago"), and marks an undone date that has passed as late (it doesn't make the deal overdue or count toward needs attention). The CEO view's **Next 90 days** shows them beside the next steps, as diamonds in the same week columns and in the list underneath ("Project Lumen: Exclusivity ends"), with late ones in the Late column. Every date has **Add to calendar**, and the Deals tab has **All key dates (.ics)** for Corp Dev: every coming date and next step of the active deals in one file to import into Outlook (titles carry the codename and the date's label only; importing again updates rather than duplicates). The Deals table has a **Next date** column (the nearest undone date of any kind, sortable). Old deals simply have none, and no setup is needed.
- **Paste a deal (Corp Dev):** on a new deal, **Paste a deal** opens a box for a deal you've written up elsewhere as "Field / Entry" rows (copied from a table, `Field: Entry` lines, a Markdown table, or a mix). **Fill in the form** fills the boxes; nothing is saved until you check the form and click **Create deal**. The text is read in your browser only: it isn't sent, saved or logged, and the box empties once the form is filled. Nothing is guessed: numbers take the first figure (a bracketed one is negative), "leave blank", "n/d", "your call" and the like leave a field empty, dates need a clear day and month, and a deal type, stage, priority, origin, V2030 category or process that isn't one of the form's choices waits under **Needs your choice** (with a suggestion where the wording makes one clear, applied only when you click it). Anything not placed in a field is listed under **Remarks not placed** (figures can go into Key stats with one click), and rows with a label the form doesn't have under **Not recognised**. Fields you've typed in are never overwritten, and a second paste asks first.
- **One-pager and call sheet:** every deal's drawer (the editor and the read-only view, so the CEO too) has **Download one-pager (.pptx)**: one 16:9 slide on that deal in the board pack's style, for a committee or a conversation with the CEO, without exporting the pack and deleting slides. The title says where the deal stands and what's next ("Project Lumen: At LOI; next, bid letter to the seller by 21 Dec"), then the facts (target, Internal or External, type, sector, ownership, HQ, stage and days in it, priority, V2030 category, sell-side advisor), the figures with P/BV and P/E (derived), the summary and key risks, the diligence table, the next step and the next two key dates (or how a closed or dropped deal ended), the documents and the source line. Long text is cut short with "(continued in the tracker)" so it always fits one slide. It never carries banker contacts, notes or site links, and example data isn't exported. For Corp Dev, a banker's drawer has **Call sheet**: one page to read before calling them, with their title, firm, coverage, relationship, last contact and how long ago, the deals they've brought ("Brought 4 deals; 3 reached LOI; 1 closed") and where each stands, the last five notes on them and their deals, their firm's place in the league table when it's loaded (not a market-wide ranking), the relationship context and three blank lines for talking points. **Print** prints just the sheet, on one page where it fits; **Copy as text** copies it for a calendar invite or an email to yourself. Email addresses and phone numbers in notes and the context are left out unless they're the banker's own. Nothing is saved or sent, and no setup is needed.
- **What's new (every login):** **What's new** in the account menu (behind your initials) and in the page footer opens a short list of what's been added to the tracker, newest first and grouped by date: a line or two on each feature and where to find it, with **Show me** to go straight there where that's simple (it opens the tab, view or panel; never an editor, and it changes nothing). The CEO login sees only what the CEO has; Corp Dev sees everything. There's no unread marker and nothing is saved, so tell the team when something new arrives. No setup is needed.
- **Valuation (every login, optional):** with section 7d set up, the five exhibits for the annual Ascot Group valuation: trading comparables (Lloyd's, Bermuda and U.S. specialty peers from S&P Global via Kensho, with group means and medians), historical P/TBV by peer group over ten years with 1, 3, 5 and 10-year averages, precedent transactions, the valuation approach worded from the figures, and the Ascot Group valuation summary (price per share and write-up). **Ascot's own figures are typed in on the tab and stay in that browser tab**: they're never saved to the tracker or sent to Kensho or any server, and they're cleared on sign-out. **Save to file** and **Open file** keep them on your own computer between sessions. **Download slides (.pptx)** builds the exhibits as four 16:9 slides.
- **Peer context on a deal (every login, optional):** with section 7d set up, each deal's drawer has a **Peer context** section (folded shut; open it to see it) plotting the Valuation tab's listed peers by P/BV against forward return on book value, with the deal marked at its own P/BV and ROE and a line through the peers, so you can see whether a price looks rich or cheap beside peers with similar returns. The Valuation tab has the same chart with a **Mark a deal** picker. It's drawn in your browser from the saved Valuation figures: nothing about the deal is sent or saved.
- **Team chat (switched off for now; production only, optional):** with `MS_PANELS=true` and step 9 set up, the Deals tab has a card for the team's Teams group chat. With only the chat ID set, it opens the chat in Teams. With a Microsoft sign-in app as well, it shows the latest messages, read only. Each person signs in with their own Microsoft account and sees the messages only if they're a member of the chat.
- **Opportunity alerts (Corp Dev):** with step 12 done (one migration, then the list of people), saving a new deal offers a "New Acquisition Opportunity Alert" for the people on the team's alert list, and any deal's drawer has **Opportunity alert** to send one later or again. You see the email, what's empty and left out, and who it goes to (everyone on the list ticked; untick anyone), then send it from your own email app (Outlook, Outlook on the web, Gmail, Apple Mail): **Copy formatted email**, **Open in email app**, paste, send, and **Mark as sent** so the deal records it. No email service is needed. If the optional email service is set up, the site can also send it for you. Nothing is copied, sent or recorded without your click. The CEO login doesn't see alerts or the list.
- **Performance Benchmarking link (optional):** with section 7 done, every login gets a **Benchmarking** link in the tabs (in the account menu on a phone) that opens the team's Performance Benchmarking dashboard in a new tab, and the CEO view says "Peer comparisons are in Performance Benchmarking". It's a link only: the deal desk never asks that dashboard for anything or shows its data. It replaces the old Comps tab; an old `#comps` address opens the Valuation tab with a note that Comps has moved.
- **SNL lookup links (optional):** with step 11 done, every login gets an **SNL lookup** link in the header, and each deal's drawer gets **Open in SNL lookup** (Statutory, Profile, and Combination for Corp Dev) to look the target company up on the team's SNL lookup site. Only the company's name goes, after the `#` in the address, so it stays in your browser; nothing about the deal is sent or saved there.
- **Ask Copilot (switched off for now; every login):** with `MS_PANELS=true` and step 8 set up, opens a chat panel beside the tracker that asks Microsoft 365 Copilot through Microsoft's Copilot Chat API. You sign in with your Microsoft account, and each question carries a plain-text brief of the tracker (deals, bankers, latest notes; under 15,000 characters) as context. Without step 8, it copies that brief and opens Microsoft 365 Copilot in a new tab to paste it into. In a banker's email box, **Draft with Copilot** copies a drafting prompt the same way. Use your company's Microsoft 365 sign-in so Copilot's enterprise data protection applies.

For Copilot (and other coding assistants): how the code works and the rules for changing it are in [`.github/copilot-instructions.md`](.github/copilot-instructions.md).

## How it fits together

| Part | Where it runs | What it does |
| --- | --- | --- |
| `web/` | GitHub Pages (static) | The site. Talks to Supabase from the browser. |
| `supabase/migrations/0001_deal_desk.sql` | Supabase Postgres | Tables, roles and row-level security: every login reads, only `corpdev` logins write, anonymous visitors get nothing. |
| `supabase/migrations/0002_merge_stages.sql` | Supabase Postgres | Optional: rewrites stored IOI stages to LOI and Signed to Closed. The page already reads them that way. |
| `supabase/migrations/0003_history.sql` | Supabase Postgres | Change history: a trigger records who changed which deal or banker field, from what, to what. Shown in each drawer, in the weekly digest and in the board pack's "What changed" slide. Run once after 0001. |
| `supabase/migrations/0004_settings.sql` | Supabase Postgres | Shared settings: the site links (SNL lookup, Performance Benchmarking, the AGL financials link; links only; sections 7 and 11), the league table's companies, the Valuation settings, the alert list and the Watchlist. |
| `supabase/migrations/0005_ceo_questions.sql` | Supabase Postgres | CEO questions on deals: lets any login add a question to a deal in their own name. Corp Dev answers with notes. Run once after 0001. |
| `supabase/migrations/0013_snapshots.sql` | Supabase Postgres | Weekly pipeline snapshots, their withdrawals and the weekly cutoff: three tables nobody can change or empty, written only by Corp Dev through four functions, read by Corp Dev only for now. Optional; see section 5d. |
| `supabase/migrations/0014_decisions.sql` | Supabase Postgres | The CEO decision queue: requests and their append-only timeline, written only through Corp Dev's decision functions; the CEO reads them, and responding in the tracker stays off until the owner decides. Carries decisions to the trash and back with their deal. Recommended; see section 5e. |
| `supabase/migrations/0017_trash_fixes.sql` | Supabase Postgres | Fixes to the trash (0012) for rare cases found after it went live: two requests at the same instant, the CEO probing the trash, a backup's history for a record in the trash. Run after 0012; see section 5f, "Then 0017". |
| `supabase/migrations/0018_review_reads_trash.sql` | Supabase Postgres | Lets Corp Dev logins read the deals in the trash, so Year in review and Year wrapped still count a deleted deal. Read only; the CEO still sees nothing of the trash. Run any time after 0012; see section 5f, step 15. |
| `supabase/functions/digest` | Supabase Edge Function | Optional weekly email digest (overdue, inactive, due this week, cold bankers, what changed), sent through Resend on a Supabase Cron schedule (`supabase/digest_schedule.sql`). |
| `supabase/functions/deal-alert` | Supabase Edge Function | Optional: lets the site send a deal's opportunity alert itself, through Resend, when Corp Dev clicks Send. Not needed for alerts, which the page builds and you send from your own email app. Built from the deal as saved; goes only to people on the alert list. Corp Dev logins only. See section 12. |
| `supabase/migrations/0009_alerts.sql` | Supabase Postgres | Keeps the alert recipient list and the record of sent alerts to Corp Dev logins (the CEO login can't read them). Run once after 0004 and 0005. See section 12. |
| `supabase/migrations/0010_restore_provenance.sql` | Supabase Postgres | Lets a restore into a replacement project bring back the change history and each record's original "last saved" time and person, and records each restore. Nothing visible. The trash (0012) needs it. See sections 5e and 10. |
| `supabase/migrations/0011_permission_hardening.sql` | Supabase Postgres | Tighter permissions, nothing visible: only a login with a profile reads the list of logins, a CEO question holds only what the page sends, no TRUNCATE for logins. Run after 0010 and before 0012 (section 5f); on its own it needs only 0001. See section 5b. |
| `supabase/migrations/0012_archive.sql` | Supabase Postgres | The trash: deleting a deal or banker moves it, with its notes and history, to tables no view reads, and Restore puts it back exactly. Needs 0010. See section 5c. |
| `supabase/functions/comps/` | Shared code (not a function) | The Kensho (kfinance) code the valuation and league functions share: sign-in and requests (`kensho.ts`), ticker lookup (`fetch.ts`), saving to `kensho_store` (`store.ts`) and statement helpers (`core.ts`). The folder keeps its old name; there is no `comps` function any more (section 7). |
| `supabase/functions/valuation` | Supabase Edge Function | Optional valuation exhibits for the Valuation tab: peer market caps, book and tangible book value, consensus net income, debt to capital, combined ratios and ten years of daily P/TBV, from S&P Global via Kensho (exchange rates from the ECB via Frankfurter). Any login; never receives Ascot's figures. See section 7d. |
| `supabase/migrations/0008_valuation_store.sql` | Supabase Postgres | Lets the valuation function save its last fetch in `kensho_store` (row `valuation:latest`). Run once after 0007. See section 7d. |
| `supabase/functions/league` | Supabase Edge Function | Optional league table on the Banker CRM: which banks advised on M&A involving the companies we track (a list Corp Dev keeps), from S&P Global via Kensho. Any login; each result is saved to `kensho_store`. See sections 7b and 7c. |
| `supabase/functions/claude` | Supabase Edge Function | Not used by the site at present (the Claude panel is switched off with `AI_PANEL` in `web/index.html`). Kept so it can be turned back on. |
| `scripts/logins.mjs` | Your machine | Creates, resets and removes logins with the Supabase service role key. |
| `scripts/backup.mjs`, `scripts/restore.mjs` | Your machine | Encrypted backup of the tracker to `~/Documents/ascot-deal-desk-backups/` (`npm run backup`, `npm run backup -- status`), and a restore that previews first and maps logins into a replacement project (`npm run restore`). See section 10. |
| `.github/workflows/backup.yml` | GitHub Actions | Optional weekly encrypted backup. It does nothing until you add two secrets; adding them is the switch. Read section 10 first: the repository is public. |
| `supabase/migrations/0007_kensho_store.sql` | Supabase Postgres | The last Kensho results for the league table (and, with 0008, the Valuation tab), so pages open at once and Kensho is asked only on Refresh. Written by the functions, read by any login. See section 7c. |
| `supabase/migrations/0006_keepalive.sql`, `.github/workflows/keepalive.yml` | Supabase, GitHub Actions | A daily call that keeps the free-tier project from pausing. Reads no data. See section 10. |
| `web/auth.html` | GitHub Pages (static) | Return page for "Sign in with Microsoft" in the Ask Copilot panel. Hands the sign-in back to the tracker tab and closes. |
| `worker/index.js`, `wrangler.toml` | Cloudflare Workers | Optional (section 4a): serves `web/` behind Cloudflare Access, the same sign-in as the SNL lookup site. Serves nothing without a valid Access sign-in for this site; writes `config.js` from its settings; passes the sign-in to `signin`. Deployed only from your computer (`npx wrangler deploy`), which first runs `scripts/worker-stamp.mjs` to record the version shown in the account menu. |
| `supabase/functions/signin` | Supabase Edge Function | Optional (section 4a): checks the Cloudflare sign-in again, decides the role from two lists, links people to their existing logins, and returns a short Supabase session (no refresh token). Called only by the Worker. |
| `tests/`, `.github/workflows/tests.yml` | GitHub Actions | About 1,880 automated checks of the site and the functions, run on every pull request (`npm test` locally). See `tests/README.md`. On `main`, once every check passes, the same run publishes that exact commit to GitHub Pages (section 4). |
| `scripts/release-gate.mjs`, `scripts/pages-config.mjs` | GitHub Actions | The publish step's two helpers: whether this run may publish (passed tests, the newest commit on main), and `web/config.js` from repository variables with the version line's commit and date. |

Passwords are checked by Supabase Auth on the server, and the database refuses reads and writes that a login's role does not allow, so the public URL shows nothing without a valid login. With Cloudflare sign-on (section 4a), Cloudflare Access signs people in instead, and the same row-level security applies.

## Setup (about 20 minutes)

### 1. Supabase project

1. Create a project at [supabase.com](https://supabase.com) (the free tier is enough to start).
2. **SQL editor:** paste and run `supabase/migrations/0001_deal_desk.sql`.
3. **Authentication > Sign In / Providers > Email:** keep Email enabled and turn **off** "Allow new users to sign up". Logins are created only by the script.
4. **Project settings > API Keys:** note the **publishable key** (`sb_publishable_...`, safe for the website) and the **secret key** (`sb_secret_...`, only for the login script on your computer). The Project URL is under **Project settings > Data API** (`https://YOUR_PROJECT_REF.supabase.co`). Never put the secret key in the site or in GitHub. (Older projects show `anon` and `service_role` keys instead; they work the same way.)

### 2. Claude assistant function (not needed now)

The in-page Claude panel is switched off, so skip this step. It only matters if you set `AI_PANEL=true` in `web/index.html` to bring back the in-page Claude panel.

Needs the [Supabase CLI](https://supabase.com/docs/guides/cli) and an Anthropic API key from [console.anthropic.com](https://console.anthropic.com).

```bash
supabase login
```

```bash
supabase link --project-ref YOUR_PROJECT_REF
```

```bash
supabase secrets set ANTHROPIC_API_KEY=sk-ant-... ALLOWED_ORIGIN=https://YOUR_GITHUB_USER.github.io
```

```bash
supabase functions deploy claude --no-verify-jwt
```

`--no-verify-jwt` is safe: the function checks the caller's login itself and only answers Corp Dev logins.

The assistant uses Claude Opus 5.5 at medium effort, with Anthropic's server-side fallback switched on (if Opus 5.5's safety checks decline a request, the API retries it on Anthropic's recommended fallback model). To use another model, set the secret `CLAUDE_MODEL`.

### 3. Logins (CEO, Corp Dev 1, Corp Dev 2)

```bash
npm install
```

```bash
SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co SUPABASE_SECRET_KEY=sb_secret_YOUR_KEY npm run logins -- seed
```

This creates `ceo` (CEO, read only), `corpdev1` and `corpdev2` (Corp Dev, can edit) and prints their passwords once. Send each one privately; people can change their own password after signing in.

On Windows PowerShell, set the variables first: `$env:SUPABASE_URL="https://..."; $env:SUPABASE_SECRET_KEY="sb_secret_..."`, then run `npm run logins -- seed`.

Other commands (same two environment variables):

```bash
npm run logins -- add jsmith corpdev "Jane Smith"
```

```bash
npm run logins -- reset ceo
```

```bash
npm run logins -- remove corpdev2
```

```bash
npm run logins -- list
```

Usernames become `username@deal-desk.local` behind the scenes; no email is ever sent. If Supabase rejects that address, set `USERNAME_DOMAIN` (for example your company domain) for the script and as a repository variable, and use the same value in both.

### 4. GitHub Pages

1. **Settings > Pages > Build and deployment > Source:** GitHub Actions. (Pages on a private repository needs a paid GitHub plan; on a free plan, make the repository public. The code holds no secrets. See [`docs/repository-visibility.md`](docs/repository-visibility.md) before changing it.)
2. **Settings > Secrets and variables > Actions > Variables:** add `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (and `USERNAME_DOMAIN` if you changed it). Use the publishable key, never the secret key.
3. Push to `main` (or merge a pull request). The **Tests** workflow tests it and, if every test passes, publishes it. The site appears at `https://YOUR_GITHUB_USER.github.io/REPO_NAME/`.
4. Only `main` may publish: step 1 of the list below.

**Switching to publishing after the tests** (once, when the change that brought it in is merged; a person with admin rights on the repository does these, in the settings, not in code):

1. **Required:** **Settings > Environments > github-pages > Deployment branches**: choose **Selected branches and tags**, then **Add deployment branch or tag rule**, and enter `main`. This is needed because GitHub then refuses to publish from any other branch, whatever a workflow on that branch says, so a workflow edited on a side branch can't put an untested version on the site.
2. **As a precaution:** old runs of the removed **Deploy site to GitHub Pages** workflow would still publish their old version, untested, if someone clicked **Re-run** on one. Don't re-run them; to remove the chance, delete them: **Actions**, **Deploy site to GitHub Pages** in the list on the left, then on each run the **...** menu > **Delete workflow run** > **Yes, delete this workflow run** (it needs write access; GitHub deletes only runs that have finished).
3. Merge something small, or use **Run workflow** (below), and check that the run shows **test**, **release-check**, **site** and **publish**, all green, and that the account menu then shows the new version.

**What happens when you merge to `main`.** The tests run first, then the site is published, in the same run (GitHub > Actions > **Tests**). The tests take their full time first, about 40 minutes at present (each run page shows how long it took), so the new version appears that much later than it used to. The run shows four steps: **test** (every suite), **release-check** (may this commit be published?), **site** (asks again, writes `config.js` and uploads the site) and **publish** (asks once more and puts the upload live). When the publish step is green, the new version is live. The account menu (your initials) then shows its version, for example "Version abc1234, built 13 Dec 2026 · GitHub Pages copy", but GitHub can take up to 10 minutes to serve the new files, so the menu may show the previous version for a while. To check without signing in, open the site's `config.js` directly (`https://YOUR_GITHUB_USER.github.io/REPO_NAME/config.js`): its `commit` line is the published commit.

- **If a test fails** (or the run is cancelled), nothing is published: the site stays exactly as it was. The run shows a red cross on **test**, and **release-check**, **site** and **publish** are greyed out (skipped). Click the run, then **test**, to see which check failed; the **test-output** download at the bottom of the run has screenshots. Fix the problem and merge again.
- **If two merges land close together**, the older run is cancelled and only the newer one publishes. An older run can never replace a newer version: **release-check** checks that its commit is still the newest on `main`, and if not it says so ("main has moved on") and publishes nothing. Clicking **Re-run** on an old run doesn't bring its old version back either: the run asks again whether its commit is still the newest on `main`, and so do the **site** and **publish** steps on their own (if only one of them is re-run, it stops with a red cross and "main has moved on since this run; use Run workflow on main"). A re-run does cancel any newer run still going on `main`, though, so to try again use **Run workflow** (below), never **Re-run**.
- **If publish fails with an artifact error** (for example "Found 0 artifacts" or "Multiple artifacts named github-pages"), use **Run workflow** on `main` (below) rather than **Re-run**: a re-run can't upload the site again in the same run.
- **Pull requests** are tested the same way but never published.

**Publishing by hand.** GitHub > Actions > **Tests** > **Run workflow**, branch `main`, **Run workflow**. It tests the newest commit on `main` and publishes it; there is nothing to fill in, and it can't publish anything else. Run on another branch, it only runs that branch's tests.

**Going back to an earlier version** (if a change turns out to be bad): undo the change with a revert, which is tested and published like any merge. On GitHub, open **Pull requests > Closed**, open the pull request that brought the change in, and click **Revert** near the bottom (beside "Pull request successfully merged and closed"). GitHub opens a new pull request that takes the change out again; let its tests pass and merge it. The site is then published without the change. The reverted change stays out until it is merged again (on the revert's own pull request, **Revert** brings it back the same way). If GitHub shows no **Revert** button (it can't always make one, for example when later changes touched the same lines), ask whoever maintains the code to revert it in a pull request.

**Two copies.** A merge to `main` publishes only this GitHub Pages copy. The Cloudflare copy (section 4a) changes only when you run `npx wrangler deploy` from your own computer, and nothing here ever deploys it. The last line of each copy's account menu (your initials) says which copy it is, which version (commit) it runs and when it was published: "Version abc1234, built 13 Dec 2026 · GitHub Pages copy" or "Version abc1234, deployed 13 Dec 2026 · Cloudflare copy". If the two show different versions, the Cloudflare copy needs a deploy (section 4a, "Deploying the site"). A copy run on your own computer says "Development copy".

### 4a. Cloudflare sign-on (optional, recommended: one sign-in for the deal desk and the lookup site)

The site is served by a Cloudflare Worker at `https://deal-desk.YOUR_SUBDOMAIN.workers.dev`, behind Cloudflare Access, in the **same Cloudflare team as the SNL lookup site**. Someone already signed in to one opens the other without signing in again. People sign in with a one-time code Cloudflare emails them, or with their Cloudflare account. Nobody needs a deal desk username or password on this route.

How it works:

- **Cloudflare decides who comes in.** This site has its own Access application and policy, listing only the CEO and Corp Dev. The Worker checks Cloudflare's signed sign-in on every request (signature, issuer, this application's audience, expiry) and serves nothing without it: not the page, not `config.js`, including when Access is switched off or a setting is missing. A sign-in for the lookup site doesn't open this one.
- **The database is tied to the same sign-in.** A sign-in page in front of a static site protects nothing behind it, because the page talks straight to Supabase. So the page asks the Worker for a session, the Worker passes the Cloudflare sign-in to the `signin` function, and `signin` checks it again against Cloudflare's own keys before it gives out a Supabase token. Row-level security is unchanged: it still decides what each login can read and write, and the CEO login is still read only there.
- **What else can still get a session, and when that stops.** Logins `signin` makes can only be reached through Cloudflare: Supabase holds them under an address no mailbox receives (`cf-` and a hash of the person's address, at the logins' domain), with a password nobody knows, so nobody can get a session for them from Supabase directly with a one-time code, a magic link or a password reset. The person's real address is kept only in data the service key alone can write. Until you retire passwords (step 9), the existing username-and-password logins still sign in on the GitHub Pages copy, as before, and so does anyone who knows one of those passwords. If `USERNAME_DOMAIN` is a real company domain whose mail server accepts any address (a catch-all), a `cf-` address there could receive mail: keep the default `deal-desk.local`, or a domain that doesn't.
- **Two roles and nobody else.** `DEALDESK_CORPDEV_EMAILS` and `DEALDESK_CEO_EMAILS` decide the role at every sign-in, up and down. An address on both lists is refused with a message saying so, until one list is fixed. Someone Cloudflare lets in who is on neither list sees "You're signed in to Cloudflare, but you don't have a deal desk login. Ask Corp Dev." and nothing else, and a login that has signed in through Cloudflare with their address (their own, or a linked one, whatever `DEALDESK_LINKS` says now) loses its access at that moment (its profile is removed, so row-level security refuses it everything, the list of logins and their roles included once 0011 is run (section 5b), and it is banned in Supabase). Put back on a list, the same login returns, with the same name. Addresses with characters outside plain ASCII are refused.
- **People keep who they are.** Deals, notes, history and "last updated by" point at the existing logins (`corpdev1`, "Corp Dev 1"). `DEALDESK_LINKS` links a Cloudflare address to an existing username, so that person signs in AS that login: same id, same name, same past work. A link to a username that doesn't exist, or to a login whose role the lists contradict, is refused with a message that says which. One login is one person: a username linked from two addresses stops every linked sign-in until it's fixed, and the first address to sign in as a linked login is recorded, so a different address is refused later (`npm run logins -- unlink USERNAME` clears it, for example when someone's address changes). An address without a link gets a new login named from the address (`jane@yourco.example` becomes `jane`, "Jane"); it never takes over an existing login, even one whose sign-in address happens to match.
- **The token lasts as long as the Supabase project's JWT expiry setting (Authentication settings; an hour by default) and cannot renew itself.** No refresh token ever leaves Supabase. The page comes back through Cloudflare for a new one before the old one ends, and when the tab wakes from sleep, without losing what's typed in an open form or the live updates. If Cloudflare's own sign-in has ended, the page says so and offers **Sign in again**, which opens Cloudflare's sign-in in a new tab and leaves the page as it is.

**What protects what.** Cloudflare Access decides who can open the site at all, and the Worker and `signin` each check Cloudflare's sign-in themselves and fail closed. Supabase row-level security (`supabase/migrations/0001_deal_desk.sql` and later) decides what a signed-in login can read and write, whichever route they came in by. Neither replaces the other.

The GitHub Pages copy keeps working with usernames and passwords, from the same files, until you retire them (the last step), so nothing breaks while you switch over. The page knows which route it's on from `config.js` (the Worker writes `signOn: "cloudflare"`), never from its address.

**1. Deploy the Worker.** From the repository root. Until its settings exist it answers 403 to everyone ("Not set up yet").

```bash
npx wrangler login
```

```bash
npx wrangler deploy
```

**2. Switch on Access for its address.** Cloudflare dashboard > Workers & Pages > deal-desk > Access > protect this Worker behind Access, for all traffic. This makes the site's own Access application. The dashboard's wording may differ slightly.

**3. Set who may come in.** In Zero Trust, in the **same team** as the SNL lookup site:

1. Integrations > Identity providers: check **Cloudflare** is listed with "Restrict to account members" on, and **One-time PIN** is added (the lookup site's set-up already did both).
2. Access controls > Applications > the deal-desk application (step 2 made it; keep it separate from the lookup site's) > Edit: add an Allow policy that includes only the CEO's and Corp Dev's email addresses, and tick both login methods.
3. Copy the **Application Audience (AUD) tag** from this application's additional settings. The team domain is the same as the lookup site's, `YOUR_TEAM.cloudflareaccess.com`.

**4. Set the Worker's settings.** Each command asks for the value. None is a secret, but none is committed, because the repository is public. A deploy never removes them.

```bash
npx wrangler secret put TEAM_DOMAIN
```

```bash
npx wrangler secret put POLICY_AUD
```

```bash
npx wrangler secret put SUPABASE_URL
```

```bash
npx wrangler secret put SUPABASE_PUBLISHABLE_KEY
```

`TEAM_DOMAIN` is `YOUR_TEAM.cloudflareaccess.com`; `POLICY_AUD` is this application's AUD tag from step 3 (not the lookup site's). Use the publishable key, never the secret key: a secret key set here by mistake is refused and never sent to a browser. If the site answers "Not set up yet", the page says which of `TEAM_DOMAIN` and `POLICY_AUD` is missing or in the wrong form; `npx wrangler secret list` shows which settings exist.

The page's optional settings are the same as the GitHub repository variables, with the same names and values. Set those you use: `COPILOT_CLIENT_ID`, `COPILOT_TENANT_ID` (step 8), `TEAMS_CHAT_ID`, `TEAMS_CHAT_NAME`, `MS_CLIENT_ID`, `MS_TENANT_ID` (step 9), each with the same command, for example:

```bash
npx wrangler secret put COPILOT_CLIENT_ID
```

**5. Set the Supabase secrets.** Each list is comma-separated email addresses, the ones people sign in to Cloudflare with. `DEALDESK_LINKS` is optional: `address=username` pairs, one for each person who already has a login, so their past work stays theirs. List each address once.

```bash
supabase secrets set CF_ACCESS_TEAM_DOMAIN=YOUR_TEAM.cloudflareaccess.com
```

```bash
supabase secrets set CF_ACCESS_AUD=...
```

```bash
supabase secrets set DEALDESK_CORPDEV_EMAILS=...
```

```bash
supabase secrets set DEALDESK_CEO_EMAILS=...
```

```bash
supabase secrets set DEALDESK_LINKS=...
```

For example, `DEALDESK_LINKS` might be `ceo@yourco.example=ceo,first.person@yourco.example=corpdev1,second.person@yourco.example=corpdev2`. A linked login must already have the role the lists give that address; `npm run logins -- list` shows each login's role. Each username may appear once. Put each address on one list only.

If you changed `USERNAME_DOMAIN` for the logins script (section 3), give the function the same value, so the logins it makes use the same domain:

```bash
supabase secrets set USERNAME_DOMAIN=...
```

**6. Deploy `signin`.** Authentication > Sign In / Providers > Email must stay on (the session is made through a sign-in link that is never sent). "Allow new users to sign up" stays off: the function creates new logins with the service key Supabase gives it.

```bash
supabase functions deploy signin --no-verify-jwt
```

`--no-verify-jwt` is safe: the caller has no Supabase login yet, and the function checks the Cloudflare sign-in itself.

**7. Try it.** Open `https://deal-desk.YOUR_SUBDOMAIN.workers.dev` and sign in through Cloudflare. There's no password form; the account menu (your initials) shows your email address and "Corp Dev". If you're linked, your usual name shows and your past changes are yours. Ask the CEO to check they get the read-only CEO view. This first sign-in is the live check of everything above.

**8. Update what points at the old address.** The site's address changes from the GitHub Pages one to `https://deal-desk.YOUR_SUBDOMAIN.workers.dev/`:

- **The lookup site's link here.** In the lookup site's repository, set its `DEAL_DESK_URL` on its Worker (and its GitHub variable while its Pages copy is in use) to the new address:

  ```bash
  npx wrangler secret put DEAL_DESK_URL
  ```

- **Links in emails.** The weekly digest and alerts sent from the site link to `SITE_URL`. Point it at the new address:

  ```bash
  supabase secrets set SITE_URL=https://deal-desk.YOUR_SUBDOMAIN.workers.dev/
  ```

- **Function calls from the new address.** Only if you set `ALLOWED_ORIGIN` (it's optional): list both addresses while you switch over.

  ```bash
  supabase secrets set ALLOWED_ORIGIN=https://YOUR_GITHUB_USER.github.io,https://deal-desk.YOUR_SUBDOMAIN.workers.dev
  ```

- **Microsoft sign-in (steps 8 and 9).** Skip this while the Copilot and Teams panels are switched off (`MS_PANELS=false` in `web/index.html`): nothing uses it. With them on, the Copilot and Teams panels return from Microsoft to `auth.html` at the site's own address. Until the Microsoft app lists the new one, those panels say which address to add and offer **Copy and open Copilot** instead. In Entra admin center > App registrations > the deal desk's app > Authentication, add `https://deal-desk.YOUR_SUBDOMAIN.workers.dev/auth.html` as a **Single-page application** redirect URI (keep the GitHub Pages one while it's in use), then tell the page it's there (the command asks for the value; type `yes`):

  ```bash
  npx wrangler secret put MS_REDIRECT_ADDED
  ```

- **Bookmarks.** Tell the team the new address. Links into the tracker (`#deal/...`, `#deals` and so on) work the same on it.

**9. Retire the passwords**, once everyone has signed in through Cloudflare. The first command only lists: the logins that have signed in through Cloudflare under their recorded address (their password sign-in will be removed) and those that haven't yet (left as they are). The second gives each of the first a new password nobody knows; their id, name, role and past work are unchanged.

```bash
npm run logins -- retire-passwords
```

```bash
npm run logins -- retire-passwords --apply
```

Then run `delete from auth.sessions;` once in the SQL editor: it ends any password session still open, and pages on Cloudflare sign-on get a new session by themselves. Optionally switch GitHub Pages off (Settings > Pages) and remove the old address from `ALLOWED_ORIGIN` and the Microsoft app. Nothing here runs by itself.

**Adding a person:** add their address to the Access policy and to `DEALDESK_CORPDEV_EMAILS` or `DEALDESK_CEO_EMAILS`. Their login is made at their first sign-in (or add a link first, if they should sign in as an existing login).

**Removing a person** (required, in this order):

1. Take their address off `DEALDESK_CORPDEV_EMAILS` / `DEALDESK_CEO_EMAILS` (and `DEALDESK_LINKS`) with `supabase secrets set`, and off the Access policy; then Zero Trust > Team & Resources > Users > select them > Revoke.
2. Run `npm run logins -- remove THEIR_USERNAME` (`npm run logins -- list` shows it).

The second step matters: `signin` takes a login's access away only when that person comes back through Cloudflare, and only from a login that has signed in through Cloudflare with their address (a link that was never used, or a login linked from several addresses, is left alone). Someone who never comes back, or whose login was never used that way, is not touched by it, and the token already in their browser (until the JWT expiry), a password still set on a linked login, or a Supabase session they already hold would keep the login's rights. Removing the login deletes it, which ends all of that at once; their past changes keep its id and show without a name.

**Changing a linked person's address:** update `DEALDESK_LINKS`, then clear the address the login recorded at its first Cloudflare sign-in. The first command shows it; the second clears it:

```bash
npm run logins -- unlink THEIR_USERNAME
```

```bash
npm run logins -- unlink THEIR_USERNAME --apply
```

**Deploying the site** on this route is `npx wrangler deploy` again, from the repository root, after a `git pull`. A merge to `main` publishes only the GitHub Pages copy; this copy changes only when you deploy it. Before each deploy wrangler runs a small script by itself (`scripts/worker-stamp.mjs`, set in `wrangler.toml`) that prints a line such as "Version stamp: abc1234." and records which commit you deployed and when. The account menu on this copy then shows "Version abc1234, deployed 13 Dec 2026 · Cloudflare copy", and the GitHub Pages copy's shows "Version ..., built ... · GitHub Pages copy": if the two versions differ, run `git pull` and `npx wrangler deploy`. "with local changes" means you deployed with edits that weren't committed, "from branch ..." that your checkout wasn't on `main`, and "Version unknown" that the commit couldn't be recorded (for example, git isn't installed); the deploy itself goes ahead in every case.

**Cost.** Free at this size: Cloudflare's free Workers plan allows 100,000 requests a day, and Zero Trust is free for up to 50 users (shared with the lookup site).

### 5. Change history (recommended)

In the **SQL editor**, run `supabase/migrations/0003_history.sql` once. From then on every change to a deal or banker is recorded (who, which field, from what, to what, when). It shows in each deal and banker drawer, in the weekly digest and in the board pack's "What changed" slide. Logins can read the history; nobody can edit or delete it. Before you run it, the site shows recent updates only.

### 5a. CEO questions on deals (recommended)

In the **SQL editor**, run `supabase/migrations/0005_ceo_questions.sql` once. The CEO can then ask a question on any deal from its drawer (and follow up). Corp Dev sees open questions flagged on the Deals tab (an **Open questions** filter and a tag on the deal), replies from the deal, or marks a question answered. The CEO view shows the same tag, and replies appear live. The rule lets any login add only a question, on a deal, in their own name; the CEO still can't edit or delete anything. With 0011 (section 5b) a question can also hold only what the page sends, so nobody can mark their own question answered. Until it's run, the CEO sees a message asking Corp Dev to run it.

Also on deals: **Add to calendar** next to each next step (in the deal, the editor and Next 30 days) downloads a calendar file that Outlook opens. The board pack has one slide per deal at LOI or in diligence.

### 5b. Tighter permissions (recommended)

`supabase/migrations/0011_permission_hardening.sql` closes five gaps the database tests and reviews found. Nothing changes on screen for anyone.

- **The list of logins.** Only a login with a profile can read the usernames, names and roles. Until now a login whose access had just been removed could still read them until its sign-in ran out (up to an hour).
- **CEO questions.** A question or follow-up can hold only what the page sends: it can't arrive already marked answered, dated more than a day away from now, or under someone else's name. The CEO still chooses the question and the deal. Corp Dev's answers and **Mark answered** are unchanged. One thing to know: a question sent from a computer whose own date is more than a day wrong is refused, and the page then says the question couldn't be saved and to check the computer's date and time. Correct the date and ask again.
- **Emptying a table.** Signed-in logins can no longer empty a whole table in one go (TRUNCATE). The site never does; row-level security doesn't cover it.
- **Anonymous visitors** can no longer call `app_role()`, which only ever told them they had no role.
- **Trigger functions.** The two functions that stamp each save and write the change history can no longer be called directly by a login or an anonymous visitor. They still run on every save, as before.

1. Back up first (section 10, "Make a backup by hand"):

   ```bash
   npm run backup
   ```

2. **SQL editor:** paste and run `supabase/migrations/0011_permission_hardening.sql` once. In the go-live order (section 5f) it comes after 0010 and before 0012; it needs only 0001, so it also works on its own. It's safe to run again.
3. Check it worked: run the status check in section 5f. The row for 0011 says `true`. (The file's header has the same test for this file alone under "Verify". It is written there as a note: pasted as it is, nothing runs and no error shows, so the two dashes at the start of each line have to be removed first.)

Until it's run, everything works as before. If you run 0005 after it, run 0011 again. To undo it, copy the lines from `-- ROLLBACK BEGIN` to `-- ROLLBACK END` at the top of the file into a new query and run them (section 5f, "How to go back"); nothing is lost. Running 0001, 0003, 0004 or 0005 again on its own is now safe: they no longer put back an older, broader rule that 0009 or 0011 narrowed (before, running 0001 or 0004 again let the CEO login read the alert list and sent alerts until 0009 was run again), nor the older trigger functions that 0010 replaced. Use the files as they are in this repository. A copy of 0001, 0003, 0004 or 0005 saved before this change still puts back the older rules if run again (and 0001 and 0003 the older trigger functions, switching the trash's and 0010's handling off). To put it right, run again, in this order, each of 0009, 0010, 0011, 0012, 0017 and 0018 that you had run before. Running 0010 again on its own is not enough once 0012 is in place.

### 5c. Trash for deleted deals and bankers (recommended)

`supabase/migrations/0012_archive.sql` adds the trash. Don't start with that file: the order is below, and section 5f has it step by step. Once it is run, deleting a deal or banker moves it to the **trash** instead: in one step, the record goes with every note on it (questions and answers, alert records, ordinary notes) and its change history. Nothing in the trash shows or counts anywhere: not in any view, search, export, Insights, the board pack, the weekly digest, the opportunity alert or the Copilot brief. **Undo** (in the message that appears) or **Restore** (Deals > **Trash**, Corp Dev only) puts it back exactly as it was, and the history says who moved it and who restored it. A banker in the trash stays linked to their deals, named "in trash", so restoring them puts every link back. If someone saved the record after you opened it, nothing moves and the page says who. The CEO never sees the trash or anything in it (the database enforces this, not only the page); their questions on a deal go to the trash with it and come back with it. A note on both a deal and a banker comes back only when both are out of the trash: restore one while the other is still there and the note waits in the trash with the other. Nothing can be added to, or moved onto, a deal or banker in the trash, and no record's id can be changed (the page never changes one).

**In this order** (the three new migrations build on each other, and an old copy of the page misbehaves on the trash). Section 5f is the same list step by step, with what to see at each step and what to do if something else shows:

1. **Publish the page first:** merge to `main` (GitHub Pages updates in a few minutes), then, if you use Cloudflare sign-on, `git pull` and `npx wrangler deploy` (section 4a). Ask everyone to reload open tabs.
2. **Back up** (section 10; run `git pull` first so the backup script is the merged one), then run the migrations in the **SQL editor**, in order: `0010_restore_provenance.sql`, `0011_permission_hardening.sql`, `0012_archive.sql`. 0012 refuses to run without 0010, and changes nothing when it refuses. After each, run the status check in section 5f.
3. **Ask everyone to reload again.** A tab of the new page opened before 0012 was run looks for the trash before it deletes anything for good and moves the record there instead, but it shows the trash and Move to trash only once it is reloaded.
4. **Only if the weekly email is set up** (section 6), **redeploy the digest function:** `supabase functions deploy digest --no-verify-jwt` (it carries the new rule for what counts as deal activity, and reads every note where the earlier one stopped at 1,000).

To check the trash alone, run in the SQL editor: `select to_regclass('public.archives') is not null as trash_table, to_regprocedure('public.archive_deal(text,timestamptz)') is not null as archive_fn, to_regprocedure('public.restore_archive(text)') is not null as restore_fn, (select count(*) from public.archives where restored_at is null) as in_trash;` and expect `true, true, true, 0` (the last is how many records are in the trash). Before 0012 is run this query stops with `relation "public.archives" does not exist`; the status check in section 5f answers `false` instead. The file's header has the rollback (it puts anything in the trash back into the tracker first, and stops without changing anything if it can't; it returns the project to how it was after 0011): section 5f, "How to go back", says which lines to copy. Roll 0012 back before 0010: 0010's own rollback refuses while the trash is there. Re-running 0001, 0003 or 0010 on its own after 0012 leaves the trash's versions of the shared functions in place.

Until 0012 is run, the new page keeps **Delete** (for good) and says so; nothing else is different. A tab of the new page opened before 0012 was run looks for the trash once more before it deletes anything for good: if the trash is there by then, the record goes to the trash instead and the page says so; if it can't tell, it deletes nothing. **If the migrations are run before the page is published, or someone's tab still has the old page:** no record is lost, but a copy of the old page that deletes a deal or banker moves it to the trash (the database does that). If it had loaded any of that deal's notes (it loads the newest 1,000), it then finds them already gone with the deal, says "Your login can't change the tracker" and refuses to save anything until it's reloaded; otherwise it says "Deal deleted" or "Banker deleted" as before. After deleting a banker the old page also takes that banker off its deals, so once the banker is restored those deals have to be linked again (the message after Restore says how many, and each deal's history shows the banker being taken off). The old page never shows the trash or Undo; the record is in the trash, and Corp Dev can restore it from the new page. The weekly digest, old or new, simply stops seeing what's in the trash.

**Deleting from the trash for good is not built.** Records stay in the trash until restored. Deciding how long to keep them (and so whether anything is ever purged) is the owner's call; nothing purges them meanwhile.

### 5d. Weekly pipeline snapshots (optional)

Take a backup first (section 10). Then, in the **SQL editor**, run `supabase/migrations/0013_snapshots.sql` once (it is safe to run again). It needs only 0001; it doesn't use the settings table. If the page is busy with one of its tables at the moment you paste it, the paste stops after 2 seconds with "canceling statement due to lock timeout" and changes nothing: run it again. To check it worked, run the status check in section 5f: the row for 0013 says `true`. (The query under "HOW TO CHECK IT WORKED" at the top of the file is the same test for this file alone, written as a note: remove the two dashes at the start of each line before running it; one row, every column `true`.) The header also has the rollback (section 5f, "How to go back", says which lines to copy); it removes every snapshot, withdrawal and weekly cutoff, so back up first.

Then a Corp Dev login opens the Insights tab and **confirms the weekly cutoff** (day, time and time zone). Nothing is captured before that. Each week's snapshot is then saved by whichever Corp Dev page is open after the cutoff. Until 0013 is run, the Insights tab tells Corp Dev that weekly snapshots need this step, the CEO sees nothing of it, and nothing else changes. Publish the page first or after: either order works.

**Nothing in these tables is ever deleted or changed**, by any login, the service key or the SQL editor (a trigger refuses it). A wrong snapshot is withdrawn from the page with a reason; the withdrawal is kept for good with who and when, and can't be undone. A withdrawn week can be captured again, labelled captured late. A change to the weekly cutoff is a new row and applies from the week after the current one.

**Decision for the owner: should the CEO see the weekly report? If yes: including deals that were later moved to the trash?** A snapshot keeps the name, stage, EV and drop reason of every deal as it was, including deals later moved to the trash, which the trash (0012) otherwise keeps from the CEO by every route. The CEO would also gain an Insights tab, and would see from the recent weeks when Corp Dev had the tracker open. Until you decide, only Corp Dev logins can read these tables, and the page's CEO view of the report is switched off (`SNAP_CEO = false` in `web/index.html`). If you decide yes, both steps are needed: set `SNAP_CEO = true` and publish the page, and run this in the SQL editor. **Do not run it until decided:**

```sql
-- opens the weekly report to every login with a profile (the CEO included); do not run until decided
begin;
drop policy if exists "read: corp dev" on public.snapshots;
create policy "read: corp dev" on public.snapshots for select to authenticated using (public.app_role() is not null);
drop policy if exists "read: corp dev" on public.snapshot_withdrawals;
create policy "read: corp dev" on public.snapshot_withdrawals for select to authenticated using (public.app_role() is not null);
drop policy if exists "read: corp dev" on public.snapshot_schedules;
create policy "read: corp dev" on public.snapshot_schedules for select to authenticated using (public.app_role() is not null);
commit;
```

(Running 0013 again afterwards narrows it back to Corp Dev; run that statement again if so.)

### 5e. Decision requests for the CEO (recommended)

Take a backup first (section 10). Then, in the **SQL editor**, run `supabase/migrations/0014_decisions.sql` once, after 0010, 0011 and 0012 (it is safe to run again; it refuses to run without the trash, 0012, and then changes nothing). A deal moved to the trash takes its decision requests with it, and Restore brings them back exactly. From then on:

- **Corp Dev** asks the CEO for a decision from a deal (Decisions in the deal's drawer, **New decision request**): the decision needed, Corp Dev's recommendation, an owner, a deadline and supporting material (text and links). Corp Dev then records what was decided (**Record decision**: Approve or Decline; who decided, as a name, since they need no login; the day, never in the future; why; the next action). **Discuss** records a discussion (who was in it, the day, what was discussed, the next step) and leaves the request in the queue, marked "discussed on" that day. Corp Dev can also **Reopen**, **Replace** (a new request linked to the old one) or **Withdraw** a request. Open requests are listed above the Deals table, with how long each has waited.
- **The CEO** sees **Decisions needed** near the top of the dashboard: what is waiting, overdue first, then the nearest deadline, each with Corp Dev's recommendation, the owner, the deadline and a link to the deal, whatever the External / Internal filter shows. Decided requests leave the list and stay on the deal, with the full timeline; **Recently decided** underneath lists what was decided, withdrawn or replaced in the last 30 days, with who recorded it and when.
- **The timeline only grows.** Each step is recorded with who recorded it and when, by the database, separately from the named decision maker; no login and not the service key can change or delete an earlier step, and the database refuses it in the SQL editor too (only switching its triggers off by hand could get round that). Reopening or replacing a request keeps every earlier outcome.
- **Two people at once:** if someone changed a request after you opened it, nothing is saved, the page says who did what, and shows it.
- **A decision changes nothing else.** It never moves a deal's stage, sends an email, calls the alert function or authorizes anything. It doesn't count as deal activity (inactive deals are unchanged). It is not in the weekly digest or the board pack.

To check it worked, run the query under "HOW TO CHECK IT WORKED" at the top of the file and expect `true, true, true, false, true`. The file's header has the rollback (it removes every decision request and its timeline, so take a backup first; it leaves 0012 exactly as it was). Rolling 0012 back while 0014 is installed is safe: it puts every deal back from the trash, each with its requests, and the queue then carries on without a trash. Until 0014 is run, Corp Dev sees one line saying decision requests aren't set up yet, and the CEO sees nothing.

**The CEO responding in the tracker is built but switched off, twice.** The page has Approve, Decline and Discuss for the CEO behind `CEO_DECISIONS` in `web/index.html` (false), and the database refuses the CEO's response while its own switch is off (it is). Who may approve, and whether a response recorded here is advisory or binding, are the owner's decisions. **Do not run either statement below until the owner has decided.**

```sql
-- DO NOT RUN until the owner has decided who may approve. Lets the CEO login respond (recorded as "CEO response: approve"; the request stays waiting for Corp Dev to record the decision):
update deal_desk_private.decision_switches set ceo_may_respond = true, changed_at = now();
-- DO NOT RUN until the owner has decided a response is binding. With the one above, a CEO response also records the decision:
update deal_desk_private.decision_switches set ceo_response_binding = true, changed_at = now();
```

Then set `CEO_DECISIONS=true` in `web/index.html` and publish. To switch it off again: `update deal_desk_private.decision_switches set ceo_may_respond = false, ceo_response_binding = false, changed_at = now();`

### 5f. Go-live checklist for migrations 0010 to 0014, 0017 and 0018

One list for bringing a project up to date: restores that keep their history (0010), tighter permissions (0011), the trash (0012), weekly snapshots (0013), decision requests for the CEO (0014), the fixes to the trash (0017) and deleted deals in Year in review (0018). On the live project 0010 to 0012 are already in place (Release 1): for Release 2 the status check shows their rows `true` and you skip those steps, so the files to run are 0013, 0014, 0017 and 0018, in that order (0017 and 0018 need only 0012, so they can also go first or on their own). Sections 5b to 5d and 10 say what each is for; this is the order to do it in, with what you should see at each step. Allow half an hour. Pick a quiet time and ask the team not to add, edit or delete anything during steps 8 to 16 (about ten minutes). No step deletes or changes a deal, banker or note.

**To paste a file** (steps 9 to 15): open the file in the repository folder on your computer in any text editor, select all of it (Ctrl+A, or Cmd+A on a Mac) and copy (on GitHub, the **Copy raw file** button on the file's page does the same). In Supabase open **SQL editor**, start a new, empty query, paste, and click **Run**. Paste the whole file and nothing else, and make sure no text is highlighted when you click Run: with text highlighted the editor may run only that part. If Supabase asks you to confirm because the query has a destructive operation, that is expected (these files replace rules and functions): confirm.

**It worked** when the editor shows a success message with no rows and no red error. That alone proves little: a paste cut short at the end also shows no error, and changes nothing. So run the status check after every file.

**The status check.** Paste this into a new query and run it. It only reads, and can be run at any time. It answers with seven rows, one for each file, and `true` once that file is fully in place:

```sql
-- deal desk: which of 0010 to 0013, 0014, 0017 and 0018, are in place (reads only; safe to run at any time)
select step, done from (values
  (1, '0010 restores keep their history',
      to_regclass('public.restore_runs') is not null
      and to_regclass('deal_desk_private.restoring') is not null
      and exists (select 1 from pg_attribute where attrelid = to_regclass('public.history') and attname = 'restored_from' and not attisdropped)
      and exists (select 1 from pg_trigger where tgrelid = to_regclass('public.history') and tgname = 'history_restored_guard')
      and coalesce((select prosrc like '%deal_desk_private.restoring%' from pg_proc where oid = to_regprocedure('public.stamp_update()')), false)
      and (select count(*) from pg_proc where oid in (to_regprocedure('public.restore_begin(uuid,jsonb)'), to_regprocedure('public.restore_rows(uuid,text,jsonb)'),
             to_regprocedure('public.restore_history(uuid,text,jsonb)'), to_regprocedure('public.restore_finish(uuid,jsonb)'))) = 4),
  (2, '0011 tighter permissions',
      coalesce((select qual in ('(app_role() IS NOT NULL)', '(public.app_role() IS NOT NULL)') from pg_policies
                 where schemaname = 'public' and tablename = 'profiles' and policyname = 'profiles: signed-in read'), false)
      and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'notes'
                       and policyname = 'insert: questions from any login' and with_check not like '%jsonb_object_keys%createdAt%')
      and not coalesce(has_function_privilege('anon', to_regprocedure('public.app_role()'), 'execute'), true)
      and not exists (select 1 from pg_class where relnamespace = 'public'::regnamespace
                       and relname in ('deals', 'bankers', 'notes', 'profiles', 'history', 'settings')
                       and has_table_privilege('authenticated', oid, 'truncate'))
      and not exists (select 1 from pg_proc where oid in (to_regprocedure('public.stamp_update()'), to_regprocedure('public.log_change()'))
                       and (has_function_privilege('authenticated', oid, 'execute') or has_function_privilege('anon', oid, 'execute')))),
  (3, '0012 the trash',
      (select count(*) from pg_class where oid in (to_regclass('public.archives'), to_regclass('public.archived_deals'), to_regclass('public.archived_bankers'),
             to_regclass('public.archived_notes'), to_regclass('public.archived_history'), to_regclass('deal_desk_private.trash_restoring'))) = 6
      and (select count(*) from pg_proc where oid in (to_regprocedure('public.archive_deal(text,timestamptz)'), to_regprocedure('public.archive_banker(text,timestamptz)'),
             to_regprocedure('public.restore_archive(text)'), to_regprocedure('public.trash_archive(text,text,timestamptz,uuid,text)'),
             to_regprocedure('public.trash_restore(text,uuid)'), to_regprocedure('public.restore_trash_history(uuid,text,jsonb)'))) = 6
      and (select count(*) from pg_trigger where not tgisinternal and tgname in ('trash_deals', 'trash_bankers', 'trash_ids_deals', 'trash_ids_bankers',
             'trash_ids_notes', 'keep_id_deals', 'keep_id_bankers', 'keep_id_notes')) = 8
      and coalesce((select prosrc like '%trash_restoring%' from pg_proc where oid = to_regprocedure('public.stamp_update()')), false)),
  (4, '0013 weekly snapshots',
      (select count(*) from pg_class where oid in (to_regclass('public.snapshots'), to_regclass('public.snapshot_withdrawals'), to_regclass('public.snapshot_schedules'))
         and relrowsecurity) = 3
      and (select count(*) from pg_proc where oid in (to_regprocedure('public.snapshot_save(text,jsonb)'), to_regprocedure('public.snapshot_due(text)'),
             to_regprocedure('public.snapshot_withdraw(text,text)'), to_regprocedure('public.snapshot_schedule_set(integer,text,text)'))) = 4
      and not exists (select 1 from pg_class where oid in (to_regclass('public.snapshots'), to_regclass('public.snapshot_withdrawals'), to_regclass('public.snapshot_schedules'))
                       and has_table_privilege('authenticated', oid, 'insert,update,delete,truncate'))
      and (select count(*) from pg_trigger where tgname in ('snapshots_no_change', 'snapshots_no_truncate', 'withdrawals_no_change', 'withdrawals_no_truncate',
             'schedules_no_change', 'schedules_no_truncate')) = 6),
  (5, '0014 decision requests',
      to_regclass('public.decisions') is not null and to_regclass('public.decision_events') is not null
      and to_regprocedure('public.decision_request(text,jsonb)') is not null
      and exists (select 1 from pg_trigger where tgname = 'decisions_to_trash' and tgrelid = to_regclass('public.deals'))),
  (6, '0017 trash fixes',
      coalesce((select prosrc like '%pg_advisory_xact_lock%' from pg_proc where oid = to_regprocedure('public.trash_archive(text,text,timestamptz,uuid,text)')), false)
      and coalesce((select prosrc like '%pg_advisory_xact_lock%' from pg_proc where oid = to_regprocedure('public.trash_restore(text,uuid)')), false)
      and coalesce((select prosrc like '%pg_advisory_xact_lock%' from pg_proc where oid = to_regprocedure('public.trash_ids()')), false)
      and exists (select 1 from pg_trigger where tgrelid = to_regclass('public.history') and tgname = 'history_restore_trash')),
  (7, '0018 deleted deals in Year in review',
      exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'archived_deals' and policyname = 'corp dev reads' and cmd = 'SELECT')
      and coalesce(has_table_privilege('authenticated', to_regclass('public.archived_deals'), 'select'), false))
) as t(n, step, done) order by n;
```

**If the editor shows an error after you paste a file**, nothing was changed: each of these files applies whole or not at all. The message tells you which case it is:

| The error says | What happened | What to do |
| --- | --- | --- |
| `Run supabase/migrations/0010_restore_provenance.sql (and 0011) before 0012_archive.sql.` | 0012 was pasted before 0010. | Go back to step 9. |
| `deadlock detected` | Someone's save or page load landed at the same instant. | Wait a few seconds and run the same file again. |
| `canceling statement due to lock timeout` (0017 only) | Someone's save held a table 0017 changes for more than two seconds; 0017 gave way rather than make them wait. | Run the same file again a few seconds later. |
| `Run supabase/migrations/0012_archive.sql before 0017_trash_fixes.sql.` | 0017 was pasted before 0012. | Run 0012 first. |
| `canceling statement due to lock timeout` (0018) | A page load held the table 0018 changes for more than two seconds; 0018 gave way. | Run the same file again a few seconds later. |
| `Run supabase/migrations/0012_archive.sql before 0018_review_reads_trash.sql.` | 0018 was pasted before 0012. | Run 0012 first. |
| `Run supabase/migrations/0010_restore_provenance.sql, 0011 and 0012_archive.sql before 0014_decisions.sql.` | 0014 was pasted before 0010 or 0012. | Run those first. |
| Anything else, such as `syntax error` or `unterminated` | The paste was incomplete, or the query box held something else as well. | Empty the query box, copy the whole file again, paste and run. |

Running a file a second time is safe: the second run changes nothing. If a colleague was saving at the very instant a file ran, their save may fail once, after a pause of about a second, instead of the file: saving again works.

**The steps**

1. **Merge** the pull request into `main`. You should see GitHub > Actions > **Tests** run for a few minutes and end with **test**, **release-check**, **site** and **publish** all green. If **test** is red, nothing was published and nothing has changed: section 4 says how to see what failed. Stop here until it is green.
2. **Look at the page.** Reload the tracker and click your initials: the last line of the menu shows the new version ("Version abc1234, built ..."). Delete on a deal still says it is for good, and there is no Trash link: that is right until step 11.
3. **Bring the folder on your computer up to date**, so the commands below come from the merged version. In a terminal in the repository folder:

   ```bash
   git pull
   ```

   You should see a list of changed files, or "Already up to date." If it reports a problem instead, stop and sort that out first.
4. **Only if you use the Cloudflare copy** (section 4a), deploy it from the same folder:

   ```bash
   npx wrangler deploy
   ```

   You should see a line such as "Version stamp: abc1234." and no error; that copy's account menu then shows the same version as step 2.
5. **Ask everyone to reload the tracker** (close the tab and open it again), so nobody is left on the old page.
6. **Point the commands at the live project:** set `SUPABASE_URL` and `SUPABASE_SECRET_KEY` exactly as in section 10, "Make a backup by hand" (two commands; the key is typed without being shown).
7. **Back up.**

   ```bash
   npm run backup
   ```

   You should see a count for each table, the line "(not set up yet, skipped: restore_runs, archives, ...)" (expected: those tables arrive with the files below), and "Saved ... (checked: it opens with the passphrase and holds every row)". Note the counts. If it fails, stop: don't run the files without a backup.
8. **Run the status check** (above). You should see seven rows, all `false` on a new project (on the live project for Release 2: the first three `true`). A row that already says `true` means that file was run before: skip its step.
9. **Paste `supabase/migrations/0010_restore_provenance.sql`.** Then the status check: the first row says `true`.
10. **Paste `supabase/migrations/0011_permission_hardening.sql`.** Status check: the second row says `true`.
11. **Paste `supabase/migrations/0012_archive.sql`.** Status check: the third row says `true`.
12. **Paste `supabase/migrations/0013_snapshots.sql`** (optional: skip it if you don't want weekly snapshots yet; it can be run any time later). Status check: the fourth row says `true`.
13. **Paste `supabase/migrations/0014_decisions.sql`** (it needs 0010 and 0012, and refuses to run without them). Status check: the fifth row says `true`.
14. **Paste `supabase/migrations/0017_trash_fixes.sql`** (the fixes to the trash; it needs only 0012, so it can run as soon as 0012 is in place). Status check: the sixth row says `true`. It needs no quiet moment: if a save holds a table it changes, it stops after two seconds with `canceling statement due to lock timeout`, changing nothing; run it again. If 0012 is ever run again on its own, run 0017 again after it.
15. **Run `supabase/migrations/0018_review_reads_trash.sql`** (any time after 0012; it lets Corp Dev's Year in review count deals moved to the trash, and changes nothing else). Status check: the seventh row says `true`. If 0012 is ever run again on its own, run 0017 and then 0018 again after it.
16. **Ask everyone to reload the tracker again.** A tab of the new page that was open before step 11 looks for the trash before it deletes anything for good and moves the record there instead, but it shows the trash and Move to trash only once it is reloaded.
17. **Look at the page** as a Corp Dev login, after reloading: the Deals tab has a **Trash** link, a deal's editor has **Move to trash** where **Delete deal** was, and the Insights tab starts with **Weekly pipeline snapshots** and **Capture baseline** (if you ran 0013). Ask the CEO to check that asking a question on a deal still works.
18. **Back up again**, with the same command as step 7. You should see the same counts as in step 7 for deals, bankers, notes, history and settings (unless someone used the tracker in between), new lines for `restore_runs`, `archives`, the four `archived_` tables and `snapshots`, and no "skipped" line (if you left 0013 out, `snapshots` is still listed as skipped).
19. **Only if the weekly email is set up** (section 6), redeploy its function. The new one carries the new rule for what counts as deal activity and reads every note; the one from before this release reads only the first 1,000 notes, so on a tracker with more than that it lists deals as stalled (now Inactive) that are not:

    ```bash
    supabase functions deploy digest --no-verify-jwt
    ```

    It should end by saying the function was deployed, with no error. To see the email without sending it, run the preview in section 6, step 4. If you never set the weekly email up, skip this step.
20. **Optional: the weekly backup on GitHub** (section 10, "Back up on a schedule", route B). Read what that section says about a public repository before adding the two secrets.

Each file takes well under a second, even on a tracker ten times the size of a few hundred deals and five thousand notes; a page that loads or saves at that instant waits that long.

**If the steps were done in another order**

| What was done | What happens |
| --- | --- |
| The page is published and no file is run | Everything works. Delete is for good and says so, the Insights tab says weekly snapshots need 0013, and there is no Trash link. |
| 0012 before 0010 | It is refused with the message in the table above, and nothing changes. |
| 0011 skipped, or run last; 0013 run first | Fine. Once all four are run the result is the same in any order. |
| A file run twice | The second run changes nothing. |
| A file pasted without its first lines (for example with only its lower part highlighted when Run was clicked) | Part of the file can stay in place, and until the whole file is pasted nobody can add a deal, a note or a question: the page says it couldn't save, naming something that does not exist. The status check says `false` for that file. Paste the whole file again: that puts everything right. |
| The files are run before the page is published, or someone's tab still has the old page | See "An old copy of the page" below. |

**An old copy of the page** (a tab not reloaded since before step 1) on a database that has 0012: editing, adding and deleting notes, and the CEO's questions work as before. When it deletes a deal whose recent notes it has loaded, the deal goes to the trash with all its notes, and that tab then says "Your login can't change the tracker" and refuses to save until it is reloaded. A deal with no recent notes, or a banker, goes to the trash and the tab says "Deal deleted" or "Banker deleted"; for a banker the old copy also takes the banker off its deals. The old copy never shows the trash: restore from Deals > **Trash** on the new page. After restoring such a banker, link them to their deals again (the message after Restore says how many deals were unlinked, and each deal's history shows the banker being taken off).

**How to go back**

- **The page:** section 4, "To go back to an earlier version". The earlier page works on a database that has the four files, with the one difference described just above, so going back to it doesn't need the database rolled back.
- **The database:** each file's header (its first lines) has its own rollback. Open the file, copy the lines from the one that says `-- ROLLBACK BEGIN` to the one that says `-- ROLLBACK END`, paste them into a new, empty query and run it. Don't copy the `/*` line above them or the `*/` line below: with those two the block is only a note, and running it shows no error and changes nothing. Then run the status check: that file's row says `false`. Roll back newest first:

| File | What rolling it back loses | Notes |
| --- | --- | --- |
| 0018 | Nothing. Year in review leaves deleted deals out again, and says so to Corp Dev. | Roll it back before 0012. |
| 0017 | Nothing. The rare cases it fixed become possible again. | Roll it back before 0012. |
| 0014 | Every decision request and its timeline, those in the trash included. Back up first: the backup holds them. | Roll it back before 0012. |
| 0013 | Every weekly snapshot and baseline. Back up first: the backup holds them, and a restore puts them back once 0013 is run again. | Nothing else changes. |
| 0012 | No record: everything in the trash is put back into the tracker first, with its notes and history. The list of what was in the trash goes, and Delete is for good again. | Ask everyone to reload. Run it once: a second run stops with `relation "public.archives" does not exist` and changes nothing. |
| 0011 | Nothing. The rules are as loose as they were before it. | |
| 0010 | Nothing. | Only after 0012 is rolled back: otherwise it refuses and changes nothing. Afterwards `npm run restore` still works, recording each restore in settings row `restore_log`; a restore into a replacement project keeps the history and original stamps again once 0010 is run again. |

Any one of 0013, 0012 and 0011 can be rolled back on its own. To go forward again, paste the files again in the order of steps 9 to 14.

### 6. Weekly email digest (optional)

Every Monday morning the CEO and Corp Dev get an email with overdue next steps, inactive deals (no deal update or team note in 30 days, an opportunity alert or a CEO question doesn't count, an answer does; or set Inactive by hand by Corp Dev), next steps due that week, bankers not contacted in 90 days and, with the change history on, what changed. Each item links to the record on the site.

1. Create an account at [resend.com](https://resend.com), verify your company's sending domain, and create an API key.
2. Set the function's secrets. `DIGEST_SECRET` is any long random string (at least 24 characters); keep a copy for step 4.

   ```bash
   supabase secrets set DIGEST_SECRET=CHOOSE_A_LONG_RANDOM_STRING RESEND_API_KEY=re_... DIGEST_FROM="Deal desk <dealdesk@yourco.example>" DIGEST_TO="ceo@yourco.example,corpdev1@yourco.example,corpdev2@yourco.example" SITE_URL=https://YOUR_GITHUB_USER.github.io/REPO_NAME/
   ```

3. Deploy it. `--no-verify-jwt` is safe: the function refuses any call without the secret.

   ```bash
   supabase functions deploy digest --no-verify-jwt
   ```

4. Preview it without sending anything:

   ```bash
   curl -X POST "https://YOUR_PROJECT_REF.supabase.co/functions/v1/digest?dry=1" -H "x-digest-secret: YOUR_DIGEST_SECRET"
   ```

   Drop `?dry=1` to send one now.
5. Schedule it: open `supabase/digest_schedule.sql`, replace the two placeholders (your project URL and the same `DIGEST_SECRET`), and run it in the SQL editor. It sends on Mondays at 07:17 UTC; edit the schedule line to change that. Running it again (with a new secret, or a new time) updates the saved address, secret and schedule rather than adding a second one.

### 7. Kensho credentials, Performance Benchmarking and the AGL financials link (optional)

Peer comparisons live in the team's separate **Performance Benchmarking** dashboard (another site, with its own sign-in and data). The deal desk only links to it: every login gets a **Benchmarking** link where the Comps tab used to be (on a phone, in the account menu under your initials), and the CEO view shows "Peer comparisons are in Performance Benchmarking". The link opens the dashboard in a new tab; the deal desk never asks it for anything and shows none of its data. An old `#comps` address (from a bookmark, an old digest or a note) opens the Valuation tab with a one-line note that Comps has moved.

1. **SQL editor:** run `supabase/migrations/0004_settings.sql` once (it holds the site links and the other shared settings).
2. Give the functions Kensho credentials (Supabase secrets apply to every function), either a refresh token:

   ```bash
   supabase secrets set KENSHO_REFRESH_TOKEN=...
   ```

   or, for ongoing use (Kensho recommends it), a key pair. Make it on a Mac, keeping the files outside this folder:

   ```bash
   mkdir -p ~/.kensho && cd ~/.kensho
   openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out kensho-private.pem
   openssl pkey -in kensho-private.pem -pubout -out kensho-public.pem
   KID=$(uuidgen | tr 'A-Z' 'a-z')
   N=$(openssl rsa -pubin -in kensho-public.pem -noout -modulus | cut -d= -f2 | tr -d '\n' | perl -pe 's/([0-9a-fA-F]{2})/chr(hex($1))/ge' | base64 | tr -d '\n=' | tr '+/' '-_')
   printf '{"kty":"RSA","alg":"RS256","use":"sig","kid":"%s","e":"AQAB","n":"%s"}\n' "$KID" "$N" > public-key.json
   echo "Key ID: $KID"
   ```

   Email `public-key.json` (never the private key) to support.datafeed.mi@spglobal.com, asking to be added to the `users_kfinance` group. Kensho replies with your Client ID (allow up to three business days). Then save the Client ID, the Key ID printed above (it is also the `kid` in `public-key.json`) and the private key; it must be PKCS#8 (`BEGIN PRIVATE KEY`, as `openssl genpkey` makes it; convert a `BEGIN RSA PRIVATE KEY` file with `openssl pkcs8 -topk8 -nocrypt -in key.pem -out key-pkcs8.pem`):

   ```bash
   supabase secrets set KENSHO_CLIENT_ID=... KENSHO_KEY_ID=... KENSHO_PRIVATE_KEY="$(cat ~/.kensho/kensho-private.pem)"
   ```

3. On the site, a Corp Dev login opens **Deals**, clicks **Site links** and fills in:
   - **Performance Benchmarking address**: the dashboard's `https://` address. Like the SNL lookup address (section 11), it must be a plain `https://` address with no username or password and no spaces, up to 300 characters; anything after a `?` or `#` is dropped. It's kept in the settings table, not in `web/config.js` or GitHub. Clear it and save to remove the link.
   - **AGL financials link**: where AGL's financials are kept (for example the SharePoint file); only the link is saved, never the financials. It shows on the CEO view. A link saved earlier on the old Comps tab is read from where it was until this box is saved, so there's nothing to re-enter.

The Kensho credentials serve the league table (7b) and the Valuation tab (7d); the Kensho code they share is in `supabase/functions/comps/` (the folder keeps its old name).

**The Comps tab has been retired** (with its Claude chat, the CEO view's peer strip, the board pack's peers slide and the peers' earnings-call calendar files). If you deployed those functions earlier, you can remove them from Supabase; this is optional, as nothing calls them any more:

```bash
supabase functions delete comps
supabase functions delete comps-chat
supabase secrets unset ANTHROPIC_API_KEY   # only if nothing else uses it (the Claude panel in section 2 does, if you switched it on)
```

### 7a. (Retired) Claude chat on the Comps tab

This was the **Ask Claude about these comps** box on the Comps tab. It went with the tab; peer questions now belong in Performance Benchmarking. To remove the deployed function, see the optional commands at the end of section 7. The section number is kept so references to 7b to 7d still hold.

### 7b. League table on the Banker CRM (optional)

The **Banker CRM** tab gets a **Bankers / League table** switch. The league table ranks the firms that advised on M&A deals involving the companies we track: one list of up to 40 tickers that Corp Dev keeps with **Edit companies**. It starts as the list the table used before the Comps tab was retired (the Comps peers plus the companies added here), so it shows the same companies until someone edits it; the first save stores it as one list. For each company, Kensho lists its deals as buyer, seller or target; the function then asks for each deal's participants and advisors. The page ranks firms by number of deals, with buy-side and sell-side counts, disclosed US dollar deal value, the latest deals and who we know there from the CRM. Click a firm to see its deals. Switches choose both sides, buy-side or sell-side; banks only (S&P's "financial advisor") or all advisors (lawyers and accountants too); and 1, 3 or 5 years. A banker's drawer and their firm's row show the firm's place in the table.

What it is not: a market-wide league table. Kensho lists deals per company, so only these companies' deals count. S&P records no advisors on many smaller deals (most broker tuck-ins), and deals booked under a subsidiary may not appear under the listed parent. Firm names are grouped across legal entities ("Goldman Sachs & Co. LLC" and "Goldman Sachs International" count as Goldman Sachs).

Needs section 7 done (the Kensho secrets apply to every function) and the settings table (`0004_settings.sql`, for the company list). Deploy:

```bash
supabase functions deploy league --no-verify-jwt
```

`--no-verify-jwt` is safe: the function checks the caller's login itself. With section 7c done, the table opens from the last fetch, and **Refresh from Kensho** fetches it again.

### 7c. Save Kensho results, refresh on click (recommended with 7b or 7d)

Without this, the league table asks Kensho every time someone opens it, which can take up to a minute. With it, the league function (and, with 0008, the valuation function) saves each result in a `kensho_store` table, and pages open at once from the last fetch for every login. Kensho is asked again only when someone clicks **Refresh from Kensho**, when a view has never been fetched (a year range nobody has opened), or after the company list is saved. If the list changes another way, the saved figures still show, marked out of date, until someone refreshes. The page says when the figures were last fetched.

1. **SQL editor:** run `supabase/migrations/0007_kensho_store.sql`. Every login can read the table; only the functions can write to it (with the service role key Supabase gives every function, so there is no secret to set).
2. Redeploy the league function: `supabase functions deploy league --no-verify-jwt`.

The table holds S&P Global data (the deals and advisors behind the league table, and the Valuation figures), so check that Ascot's Kensho / S&P licence allows keeping it. To clear it, delete its rows in the Table Editor; pages will fetch again on the next visit. Rows saved for the retired Comps tab (`comps:quarter`, `comps:ytd`, `comps:ltm`) are no longer read; to clear just those, run `delete from public.kensho_store where id like 'comps:%';` in the SQL editor (optional).

### 7d. Valuation exhibits (optional)

The **Valuation** tab builds the exhibits for the annual Ascot Group valuation:

1. **Trading comparables.** For each peer: market cap, P/BV, P/TBV, P/E on the prior year (reported, or consensus where accounts aren't in yet) and the forward year (consensus), forward return on BV and TBV, LTM debt to capital, and combined ratios for the last two years. The peers are grouped (by default Lloyd's of London, Bermuda, and U.S. specialty as a reference), with each group's mean and median and the primary groups together. A company marked excluded (by default Beazley, under offer from Zurich) shows hatched but is left out of the means and medians. Ascot's row, and the previous valuation for reference, sit underneath.
2. **Historical P/TBV.** The daily average P/TBV of each group over ten years, with 1, 3, 5 and 10-year averages. Hover over the chart (or focus it and use the arrow keys) to read every group on a day. **Download data (CSV)** gives the daily figures.
3. **Precedent transactions** with mean and median P/BV and P/TBV. Corp Dev keeps the list; it starts with the deals from the 2026 valuation.
4. **Valuation approach.** The bullets, worded from the figures on the page.
5. **Ascot Group valuation.** Valuation, price per share, P/TBV, implied P/E, previous valuation and per-share write-up.

**Ascot's figures stay on your computer.** Ascot's tangible book value, book value, multiple, net income, plan, ratios, share count and previous valuation are typed into the **Ascot figures** box. They live only in that browser tab: they're never saved to the tracker, never sent to Kensho, the valuation function or any other server, and they're cleared when you sign out or close the tab. **Save to file** downloads them as a small JSON file. Keep it somewhere confidential, and use **Open file** to load it next time. The valuation is the amount typed in, or else the P/TBV multiple times tangible book value. Return on BV and TBV default to plan net income over year-end book value.

**Corp Dev settings** (**Peers, date and precedents**): the as-at date (blank for the latest), the forward fiscal year (the as-at year or the next one), the peer groups (one heading line per group, then a ticker and label per line, with `exclude` and a reason to show a company but leave it out of the averages), and the precedent list. These are public information and are saved in the settings table (`0004_settings.sql`).

How the figures are worked out (all labelled "derived" on the page): BV is common equity and TBV is BV less goodwill and other intangibles, from the latest balance sheet (quarterly, or annual for half-yearly London reporters). Forward P/E and returns use Capital IQ consensus net income, which needs Kensho's estimates permission. Without it, those columns are blank and the page says why. Debt to capital is debt / (debt + total equity). Combined ratio is operating expenses excluding non-insurance businesses / net premiums earned, so it can differ from the ratio a company reports. London market caps are in GBP, so they're turned into US$ at the ECB reference rate for the day, from [Frankfurter](https://frankfurter.dev) (Kensho has no exchange rates; no key needed). In the history, a balance sheet counts from 45 days after its period end, roughly when it was published. If the as-at date is in the past, consensus estimates are today's, not those at that date. Check the figures against Capital IQ before they go to the board.

**Peer context (P/BV against return on book value).** Each deal's drawer (read view and editor, every login, the CEO's included) has a **Peer context** section, folded shut until you open it, and the Valuation tab shows the same chart under the trading comparables with a **Mark a deal** picker (active deals with valuation, equity and net income; the choice stays on that page). Each peer is a dot labelled with its ticker, shaped and coloured by peer group; a company marked excluded is hollow and left out of the line. The peers' figures are the Valuation tab's saved ones: P/BV and return on BV for the forward year (consensus net income / latest book value), as at the tab's date. The deal's P/BV is valuation / equity and its ROE net income / equity, as entered in the tracker, so the two returns aren't like for like (forward consensus for the peers, trailing for the deal) and the chart says so. The **peers' line** is an ordinary least-squares line of P/BV on return through the included peers, drawn only across the returns they cover and only with at least five peers whose returns differ by at least 2 points and an R² of at least 0.1; otherwise the page says why there is no line. Beside the chart it reads, for example, "At an ROE of 11.2% (derived), the peers' line gives about 1.3x book (derived). This deal is at 1.9x (derived): about 0.6x above (derived)." It's a comparison with listed peers, not a valuation. Peers without a P/BV, a positive book value or a positive return are listed as left out, with the reason. The chart is drawn in the browser from the saved figures: it never asks Kensho, and the deal is never sent to any function or saved. Until a Valuation fetch is saved, the section says to open Valuation and click **Refresh from Kensho**.

Needs section 7 (the Kensho secrets) and 7c. Then:

1. **SQL editor:** run `supabase/migrations/0008_valuation_store.sql` (lets the function save its last fetch).
2. Deploy: `supabase functions deploy valuation --no-verify-jwt`

`--no-verify-jwt` is safe: the function checks the caller's login itself. A fetch takes a minute or two (ten years of daily market caps for about a dozen companies); after that it's saved for everyone until someone clicks **Refresh from Kensho**.

### 7e. Other active deals in the market (optional)

The **Market deals** tab (also Market deals on the Deals tab toolbar, and the link at the top of Insights) opens **Other active deals in the market**. It lists deal news from outside the tracker, newest first, each item shown as a newspaper clipping, with filters that combine: All, Business Insurance or Pasted; **Source** (every publication present, with counts); **When** (last 7, 30 or 90 days, or all); **Kind** (acquisition, investment or capital raise, stake sale, sale process, IPO or listing, merger, other, worked out from the headline's words, the first rule that matches winning); **In the tracker only**; and a search box. The count says how many of the total are shown, and the choice is remembered in that browser. A headline that names a tracked deal's target or codename is marked **In the tracker** and links to it.

The CEO login sees the same list and filters, read only: no Paste headlines box, no Remove or Undo, and not Corp Dev's notes on saved items (notes are kept out of the CEO's search too). The CEO's page makes no write, and the database refuses a CEO write to the settings table in any case. The notes are hidden on the page only: the `market_deals` row is readable by every login, so do not put anything in a note the CEO must not see.

- **Business Insurance headlines** come from its public mergers and acquisitions RSS feed (`https://www.businessinsurance.com/topic/mergers-acquisitions/feed/`). The Cloudflare Worker fetches it for signed-in requests only (route `/market-feed`), keeps a copy for 30 minutes, and passes on headlines, links, dates and the feed's short summaries only, as plain text; nothing from the feed is saved. The browser's cookies and sign-in are never sent to the site. Because the Worker does the fetching, the headlines show only on the Cloudflare link; the GitHub Pages copy says so and shows pasted items only. After pulling this change, run `npx wrangler deploy` from the repository root (section 4a) to add the route.
- **Insurance Insider has no public feed** (it is a paid subscription), so its news comes in by pasting: paste the text you already receive, such as the daily email, into **Paste headlines** and click **Find deal lines**. The page offers the lines with a deal word (acquire, sale, merger, stake, bid, auction, IPO, investment and similar), each showing the word it matched. Tick the ones to keep, add a link or note if you like, and save. The pasted text itself is never saved or sent; only the ticked lines are, in the settings row `market_deals` (`0004_settings.sql`), which every login can read. The list keeps the newest 300 pasted items, within the row's size; the page says when older ones are dropped. **Remove** takes one out, with **Undo**.

### 8. Copilot chat in the page (optional, switched off for now)

**Switched off for now.** The Copilot and Teams panels are turned off in the page (`MS_PANELS=false` in `web/index.html`), so nothing of them shows and nothing is asked of Microsoft, whatever the settings below hold. Skip this step. To bring them back, set `MS_PANELS=true` in `web/index.html`; everything below then applies as written.

Without this step, Ask Copilot copies a brief and opens Copilot in a new tab. With it, Ask Copilot opens a chat panel in the page that talks to the [Microsoft 365 Copilot Chat API](https://learn.microsoft.com/microsoft-365/copilot/extensibility/api/ai-services/chat/overview).

Before you start:

- **The API is in preview** (Microsoft Graph `beta`). Microsoft says beta APIs can change and aren't supported for production use. If it changes or stops working, the panel shows the error and **Copy and open Copilot** still works.
- **Each person needs a Microsoft 365 Copilot licence.** That includes the CEO if they'll use it.
- **An Entra admin has to approve the app.** The API only works with all seven delegated Microsoft Graph permissions below. They let the page read, as the signed-in person, what Copilot can already see for them: SharePoint and OneDrive, mail, people, meeting transcripts, Teams chats and channel messages, and connector content. The page only calls the Copilot Chat API with them, and tokens stay in the browser tab's memory.

Steps (Entra admin):

1. **Entra admin center > App registrations > New registration.** Name it "Ascot deal desk", choose **Accounts in this organizational directory only**, and set the redirect URI platform to **Single-page application (SPA)** with `https://YOUR_GITHUB_USER.github.io/REPO_NAME/auth.html`. Add `http://localhost:8080/auth.html` too if you test locally, and `https://deal-desk.YOUR_SUBDOMAIN.workers.dev/auth.html` with Cloudflare sign-on (section 4a, step 8).
2. **API permissions > Add a permission > Microsoft Graph > Delegated:** `Sites.Read.All`, `Mail.Read`, `People.Read.All`, `OnlineMeetingTranscript.Read.All`, `Chat.Read`, `ChannelMessage.Read.All`, `ExternalItem.Read.All`. Then **Grant admin consent for Ascot**.
3. Optional: **Enterprise applications > Ascot deal desk > Properties:** set **Assignment required** to Yes, then add the CEO and Corp Dev people under **Users and groups**.
4. Copy the **Application (client) ID** and **Directory (tenant) ID** from the app's Overview. Neither is a secret, and the app needs no client secret.
5. **GitHub > Settings > Secrets and variables > Actions > Variables:** add `COPILOT_CLIENT_ID` and `COPILOT_TENANT_ID`, then publish again (**Actions > Tests > Run workflow** on `main`, section 4). With Cloudflare sign-on, set the same two on the Worker too (`npx wrangler secret put COPILOT_CLIENT_ID`, section 4a, step 4).

To test locally, put the same two IDs in `web/config.js` as `copilotClientId` and `copilotTenantId`. Remove both variables to switch back to copy-and-open.

### 9. Teams group chat on the Deals tab (optional, switched off for now)

**Switched off for now.** The Copilot and Teams panels are turned off in the page (`MS_PANELS=false` in `web/index.html`), so nothing of them shows and nothing is asked of Microsoft, whatever the settings below hold. Skip this step. To bring them back, set `MS_PANELS=true` in `web/index.html`; everything below then applies as written.

The card appears only in production: on the Deals tab, for a Corp Dev login that can edit live data. It never appears on the CEO view, for the CEO login, in view-only mode or with example data. It doesn't need the Copilot setup in step 8.

**Link only (no IT needed).** In Teams, right-click the group chat and choose **Copy link**. In **GitHub > Settings > Secrets and variables > Actions > Variables**, add `TEAMS_CHAT_ID` and paste either the link or the chat ID inside it (`19:...@thread.v2`). You can also add `TEAMS_CHAT_NAME` for the heading, for example `The Strategizers`. Then publish again (**Actions > Tests > Run workflow** on `main`, section 4). The card shows an **Open in Teams** button. Corp Dev logins also get a **Team chat** button in the header, next to Ask Copilot, that opens the chat in Teams ("Teams" on phones); the CEO login doesn't.

**Messages in the page (needs a Microsoft app).** To show the latest messages in the card:

1. **Entra admin center > App registrations > New registration.** Name it "Ascot deal desk", choose **Accounts in this organizational directory only**, and set the redirect URI platform to **Single-page application (SPA)** with `https://YOUR_GITHUB_USER.github.io/REPO_NAME/auth.html`.
2. **API permissions:** add Microsoft Graph > Delegated > `Chat.Read`. It's the only permission the card uses. Depending on Ascot's Entra settings, people may be able to approve it for themselves the first time they sign in, or IT may need to **Grant admin consent**.
3. Add the app's **Application (client) ID** as `MS_CLIENT_ID` and its **Directory (tenant) ID** as `MS_TENANT_ID` (repository variables), then publish again (**Actions > Tests > Run workflow** on `main`, section 4).

People then click **Sign in with Microsoft** on the card. It shows the 10 latest messages, with up to 30 behind **Show more**. Shared files appear as links, and images as "[image]". It refreshes every 30 seconds while the Deals tab is open in a visible tab. It's read only, so replies happen in Teams. People who aren't in the chat see a message saying they can't read it. Nothing from the chat is stored in Supabase or in the browser.

If step 8's Copilot app is set up instead, the card uses that app and no `MS_` variables are needed.

### 10. Keep Supabase awake, and back up (recommended)

**Keep awake.** The Supabase free tier pauses a project after about a week with no activity. Run `supabase/migrations/0006_keepalive.sql` once in the **SQL editor**. The **Keep Supabase awake** workflow (`.github/workflows/keepalive.yml`) then calls it every day at 06:41 UTC with the publishable key the site already uses. It reads and stores no tracker data. A red run means Supabase didn't answer: open the Supabase dashboard and restore the project if it paused. You can also run it by hand from **Actions > Keep Supabase awake > Run workflow**. GitHub turns scheduled workflows off after 60 days without any commit to the repository; if that happens, it says so on the Actions tab with a button to turn it back on.

**Back up.** The free tier keeps no backups, so make your own; weekly is a good habit. A backup is one encrypted file (AES-256-GCM, key from your passphrase by scrypt). It stays on your computer: never put it in this folder or on GitHub (`.gitignore` blocks `backups/` and `*.enc` as a guard, and the script refuses to write inside the repository folder).

**What the backup includes and leaves out.** The list lives in one place, `COVERAGE` in `scripts/backup-lib.mjs`; a test fails if a migration adds a table that isn't on it.

| Table or data | In the backup? | What a restore does with it |
| --- | --- | --- |
| `deals` | Yes | Written back (user ids mapped). |
| `bankers` | Yes | Written back (user ids mapped). |
| `notes` (notes, CEO questions and answers, records of sent alerts) | Yes | Written back (user ids mapped). |
| `settings` (site links, league companies, Valuation settings, alert recipients, Tidy up dismissals, the Watchlist) | Yes | Written back (user ids mapped), except row `restore_log`, which each project keeps for itself. |
| `profiles` (each login's username, name and role) | Yes | Read to match people. Never written: a restore never creates, changes or removes a login or a role. |
| `history` (the change history) | Yes | Into a replacement project with migration 0010: written back with each change's original time and person (mapped), marked as restored, each row once. Otherwise kept in the file only. |
| `restore_runs` (the record of each restore, migration 0010) | Yes | Kept in the file; not written back (each project keeps its own). |
| `deal_desk_private.restoring` (migration 0010) | No | Always empty: it marks a restore's own transaction while it runs. |
| `deal_desk_private.trash_restoring` (migration 0012) | No | Always empty: it marks a restore from the trash while it runs. |
| `archives`, `archived_deals`, `archived_bankers`, `archived_notes` (the trash, section 5c) | Yes | Written back into the trash (user ids mapped), never into the live tracker. A trash entry is left out, and the preview says why, when its record is in the tracker or the trash here already; a record in the trash here is never written back into the tracker. A project without the trash can't take a backup with records in the trash: run 0012 first. |
| `archived_history` (the change history of records in the trash) | Yes | Kept in the file, as for `history`. |
| `snapshots`, `snapshot_withdrawals`, `snapshot_schedules` (weekly pipeline snapshots and meeting baselines, their withdrawals and the weekly cutoff, migration 0013) | Yes | Only rows the project doesn't have are added, each with its own times and people (mapped). A row already there is never changed (the preview says if it differs). A withdrawal is matched by the snapshot it withdraws, so a snapshot withdrawn both here and in the backup keeps this project's withdrawal, and a row that appears between the preview and the write is left as it is. A project without 0013 can't take a backup that has them: run 0013 first. |
| `decisions`, `decision_events` (the CEO decision queue and each request's timeline, section 5e) | Yes | Added back where missing, with their own ids, times and people (mapped), through `restore_decisions` (migration 0014). A request already here is left as it is, and the preview says so when it differs: a timeline only grows. A request whose deal isn't in the tracker here is left out, and said. A project without 0014 can't take a backup holding any: run 0014 first. |
| `archived_decisions`, `archived_decision_events` (decision requests on deals in the trash) | Yes | Written back into the trash with their deal's trash entry, never into the live queue. |
| `deal_desk_private.decision_switches` (migration 0014) | No | The owner's two switches for the CEO's response (section 5e): set by hand in each project, never by a restore. |
| `deal_desk_private.decision_moving` (migration 0014) | No | Always empty: it marks a move of a deal's decisions to or from the trash while it runs. |
| Logins in Supabase Auth | Only each login's id, whether its access was removed and, if so, the username, name and role saved then | Used to name removed logins in the preview. Passwords, sessions and email addresses are never backed up. |
| `kensho_store` (saved S&P Global results) | No | Fetched again with Refresh; Ascot's Kensho / S&P licence may not allow keeping copies. |
| Function code, function and Worker secrets (Resend, Kensho, Cloudflare) | No | The code is in this repository; keep the secrets in your password manager. |
| Files | Nothing to back up | Documents are SharePoint links, backed up as links. |

**Where to keep the passphrase and the secret key.** In your password manager, apart from the backups: anyone with a backup file and its passphrase can read every deal. Never type either on a command line (it stays in your shell history), in a file in this folder, or in a chat. The commands below ask for them without showing them, or read them from your computer's own keychain.

#### Make a backup by hand

```bash
export SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
```

```bash
read -rs SUPABASE_SECRET_KEY && export SUPABASE_SECRET_KEY
```

(Paste the `sb_secret_...` key and press Enter; nothing is shown. On Windows PowerShell: `$env:SUPABASE_URL="https://..."` and `$env:SUPABASE_SECRET_KEY = [Net.NetworkCredential]::new('', (Read-Host -AsSecureString)).Password` instead.)

```bash
npm run backup
```

It reads every table 1,000 rows at a time, in order, so edits made while it reads never make it skip a row; if someone moves a record to the trash or restores one while it reads, it reads everything again (and after three tries in a row it stops without saving, saying so). It asks for a passphrase (12+ characters, typed twice, not shown), writes `~/Documents/ascot-deal-desk-backups/ascot-deal-desk-YYYY-MM-DD-HHMM.enc`, opens it again to check every row is there, and prints counts only. `npm run backup -- --out <folder>` chooses another folder.

#### Check the last backup

```bash
npm run backup -- status
```

It says how old the newest whole backup in the folder is, and fails (exit code 1) when there's none or it's more than 8 days old (`--max-age-days 14` to change). It needs no key or passphrase, so it can run as a reminder or a check.

#### Back up on a schedule (optional; pick one)

Nothing is scheduled until you set it up.

**A. From your own computer (recommended).** The file never leaves your computer. The key and passphrase sit in your computer's keychain, read only when the backup runs. The computer must be on (a Mac runs a missed backup when it wakes).

On a Mac, store both once (each asks for the value, not shown):

```bash
security add-generic-password -a "$USER" -s ascot-deal-desk-key -w
```

```bash
security add-generic-password -a "$USER" -s ascot-deal-desk-passphrase -w
```

Save this as `~/bin/deal-desk-backup.sh` (your project URL and the folder where this repository is), then `chmod +x ~/bin/deal-desk-backup.sh`:

```bash
#!/bin/bash
set -e
export SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
export SUPABASE_SECRET_KEY="$(security find-generic-password -s ascot-deal-desk-key -w)"
export BACKUP_PASSPHRASE="$(security find-generic-password -s ascot-deal-desk-passphrase -w)"
cd "$HOME/ascot-deal-desk"
node scripts/backup.mjs
```

Then save this as `~/Library/LaunchAgents/com.ascot.deal-desk-backup.plist` (Mondays at 12:23; change `YOUR_MAC_USER`):

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.ascot.deal-desk-backup</string>
  <key>ProgramArguments</key><array><string>/Users/YOUR_MAC_USER/bin/deal-desk-backup.sh</string></array>
  <key>StartCalendarInterval</key><dict><key>Weekday</key><integer>1</integer><key>Hour</key><integer>12</integer><key>Minute</key><integer>23</integer></dict>
  <key>StandardOutPath</key><string>/Users/YOUR_MAC_USER/Library/Logs/deal-desk-backup.log</string>
  <key>StandardErrorPath</key><string>/Users/YOUR_MAC_USER/Library/Logs/deal-desk-backup.log</string>
</dict></plist>
```

```bash
launchctl load ~/Library/LaunchAgents/com.ascot.deal-desk-backup.plist
```

The first run may ask to allow access to the keychain items (choose Always Allow). If a backup fails, it's in `~/Library/Logs/deal-desk-backup.log`, and `npm run backup -- status` fails once the newest backup is over 8 days old. To stop: `launchctl unload` the same file.

On Windows, store both once, encrypted so only your Windows login on this computer can read them (PowerShell; each asks for the value, not shown):

```powershell
Read-Host "Secret key" -AsSecureString | ConvertFrom-SecureString | Set-Content "$env:USERPROFILE\.deal-desk-key"
```

```powershell
Read-Host "Backup passphrase" -AsSecureString | ConvertFrom-SecureString | Set-Content "$env:USERPROFILE\.deal-desk-passphrase"
```

Save this as `%USERPROFILE%\deal-desk-backup.ps1` (your project URL and the folder where this repository is):

```powershell
$read = { param($f) [Net.NetworkCredential]::new('', (Get-Content $f | ConvertTo-SecureString)).Password }
$env:SUPABASE_URL = "https://YOUR_PROJECT_REF.supabase.co"
$env:SUPABASE_SECRET_KEY = & $read "$env:USERPROFILE\.deal-desk-key"
$env:BACKUP_PASSPHRASE = & $read "$env:USERPROFILE\.deal-desk-passphrase"
Set-Location "$env:USERPROFILE\ascot-deal-desk"
node scripts/backup.mjs *>> "$env:USERPROFILE\deal-desk-backup.log"
exit $LASTEXITCODE
```

```powershell
schtasks /Create /TN "Deal desk backup" /SC WEEKLY /D MON /ST 12:23 /TR "powershell -NoProfile -ExecutionPolicy Bypass -File %USERPROFILE%\deal-desk-backup.ps1"
```

Task Scheduler shows each run's result (0 is success); failures are in `deal-desk-backup.log`. To stop: `schtasks /Delete /TN "Deal desk backup"`.

**B. On GitHub (only if you're comfortable with what follows).** `.github/workflows/backup.yml` runs every Sunday (and whenever you click **Run workflow** on its page), but does nothing (and shows green) until you add two repository secrets, **Settings > Secrets and variables > Actions > New repository secret**: `BACKUP_SUPABASE_SECRET_KEY` (the `sb_secret_...` key) and `BACKUP_PASSPHRASE` (12+ characters). It uses the `SUPABASE_URL` variable you already have. Each run keeps the encrypted file as the run's artifact for 35 days (**Actions > Encrypted backup (off until set up) > a run > Artifacts**; the workflow keeps that name once it is on). To check it is on, click **Run workflow** on that page once, wait for the run and open it: it must list an artifact named `deal-desk-backup-` and a number. A green run with no artifact did nothing (its log says "Backups are off"): a secret is missing or its name is misspelt. The passphrase is used exactly as saved, spaces included, so save it as one line with no space before or after, and keep the same text in your password manager: a restore asks for it. **Because this repository is public, anyone signed in to GitHub can download those artifacts** (GitHub lets anyone with read access download them, and a public repository gives everyone read access). The file is useless without the passphrase, which lives only in the repository's secrets and your password manager, but it does mean the encrypted tracker is downloadable by strangers and your Supabase secret key sits in GitHub. If either isn't acceptable, use route A. A failed backup turns the run red and GitHub emails whoever last changed the workflow's schedule. To switch it off, delete either secret. GitHub also turns off scheduled workflows after 60 days without a commit; the Actions tab then has a button to turn it back on.

#### Restore

A restore never deletes anything (unless you add `--remove-extra`), never touches logins or roles, and writes nothing until you say so. Two kinds:

- **In-place restore:** back into the same project, with the same logins (for example after records were deleted or overwritten by mistake). Everyone stays who they are.
- **Recovery into a replacement project:** into a new Supabase project, after the old one was lost. The logins there are new, so their user ids differ even if the usernames are the same, and every user id in the backup has to be mapped to a login there.

1. Preview (the default: writes nothing). With `SUPABASE_URL` and `SUPABASE_SECRET_KEY` set for the project to restore **into**, as above:

   ```bash
   npm run restore -- ~/Documents/ascot-deal-desk-backups/ascot-deal-desk-YYYY-MM-DD-HHMM.enc
   ```

   It asks for the backup's passphrase and prints, without any deal content: one sentence saying which kind of restore this looks like; the file (name, when taken, format, the project it came from); the project you're restoring into (its address only); per table, how many records are in the file and here, to add, to change, unchanged, and only here; conflicts (records saved here after the backup was taken that differ from it); who each login in the backup becomes here; user ids that belong to no login in the backup (people removed earlier); and anything that stops the restore.

2. For a replacement project, make the logins first (same usernames and roles, and the same names so deal leads keep matching): `npm run logins -- add <username> <ceo|corpdev> "<Name>"` for each. People who sign in through Cloudflare (section 4a) get their logins at their first sign-in there, or link them to these usernames with `DEALDESK_LINKS`. Then ask for a proposed mapping:

   ```bash
   npm run restore -- ~/Documents/ascot-deal-desk-backups/ascot-deal-desk-YYYY-MM-DD-HHMM.enc --draft-map ~/Documents/ascot-deal-desk-backups/map.json
   ```

   Open `map.json`. Each line maps a user id in the backup (`old`, with its username and role) to the same person's id here (`new`), matched by username, or to `"gone"` for someone with no login here (their name stays on what they wrote; nothing points at anyone else). Check every line, then change `"status": "proposal"` to `"status": "confirmed"`. The restore refuses a mapping that leaves anyone out, maps someone twice, points at a login that doesn't exist here, maps two people to one login (unless both lines say `"merge": true`), or gives someone a different role (unless their line says `"acceptRoleChange": true`).

3. Preview again with the mapping, then restore:

   ```bash
   npm run restore -- ~/Documents/ascot-deal-desk-backups/ascot-deal-desk-YYYY-MM-DD-HHMM.enc --map ~/Documents/ascot-deal-desk-backups/map.json
   ```

   ```bash
   npm run restore -- ~/Documents/ascot-deal-desk-backups/ascot-deal-desk-YYYY-MM-DD-HHMM.enc --map ~/Documents/ascot-deal-desk-backups/map.json --apply --operator "Your Name"
   ```

   It asks you to type `restore`, then reads the project again: if anyone saved, added or removed a record since the preview in a way that changes what the restore would write or remove, it stops without writing anything and names those records (run the same command again to see the new preview). Then it writes only what differs (bankers, then deals, then notes, then settings, then, into a replacement project with migration 0010, the history), reads the project back to check, and records the restore (who, when, which backup, and whether it finished) in `restore_runs` (with migration 0010; any login can read it and nobody can change it) or, before 0010, in settings row `restore_log`. An in-place restore needs no mapping: leave out `--map`.

- **Conflicts:** if records were saved here after the backup and differ from it, the restore stops until you add `--keep-newer` (leave them) or `--overwrite-newer` (use the backup's).
- **Saves while it runs:** the check after you type `restore` covers the time you spent reading the preview, not the few seconds the writes themselves take. A record saved in those seconds can still be overwritten by the backup's version (with `--overwrite-newer`, or a record that was unchanged at the check). Ask people not to edit while you restore.
- **Records only here** are left alone. `--remove-extra` removes deals, bankers and notes that aren't in the backup, after everything else is written. A record the backup holds in its trash and that is in the tracker here (restored since) is never removed: the preview says so.
- **The trash** (section 5c) comes back as the trash: records that were in the trash when the backup was taken are written back into the trash, after the tracker, never into the tracker. Restore them from Deals > Trash afterwards if you want them back.
- **Decision requests** (section 5e) are added back where missing, inside the restore's own run (each stamped with it), and never changed: a request already here stays as it is. A deal in the trash gets its requests back into the trash with it, also when its trash entry is already here (a restore run again after stopping finishes them). A backup taken while someone recorded a decision is read again; if a request's status still disagrees with its own timeline in the file, the restore stops and names it, and `--accept-decision-mismatch` restores it as the file holds it. `--remove-extra` deletes a deal for good, and its decision requests stay in the database, hidden (they are never deleted): the preview says so.
- **If it stops part way** (a dropped connection, a closed laptop), it says what it had written and where it stopped. Run the same command again: what's already restored shows as unchanged and the rest is written. Records that other records point at are always written first, so a half-finished restore never leaves a note without its deal.
- **What the history shows (replacement project, with `supabase/migrations/0010_restore_provenance.sql`):** every record comes back with its original "last saved" time and person, and the change history comes back too, each change at its original time and by the same person (someone with no login here shows as "Someone"). Restored history rows are marked in the database (`restored_from`, `restored_source`, `restored_id`), so they can always be told from changes made here, and restoring the same backup twice never doubles them. "What changed" on the board pack, the weekly digest and Insights count them at their original dates, not as new this week. Only the service key can do this, through four database functions; no login can.
- **Without 0010** (or for any in-place restore): records are stamped with the time of the restore, the database's change history logs the restore's writes with no person (shown as "Someone", today's date), and the backup's own history stays in the file. The preview says which of the two will happen, in one line. In place, keeping the old stamps would move a record's "last saved" time backwards, which open pages and concurrent editing rely on never happening, so an in-place restore always stamps what it writes now.
- **After 0010 has been rolled back** (section 5f, "How to go back") the restore still works: it finds 0010's functions gone (the rollback leaves the `restore_runs` table) and records itself in settings row `restore_log`, as before 0010. Into a replacement project it then doesn't keep the history or the original stamps until `0010_restore_provenance.sql` is run again.
- A wrong passphrase, a damaged or cut-short file, or a bad mapping each stop with one plain sentence before anything is written.

#### Where user ids are stored

Each login has a Supabase Auth user id. A replacement project gives the same usernames new ids, so a restore maps every place an id is kept (`USER_ID_PLACES` in `scripts/restore-lib.mjs`; a test fails if the page starts keeping one elsewhere):

| Where | What it is | What a restore does |
| --- | --- | --- |
| `profiles.id` | Each login | Read to match people; never written. |
| `updated_by` column on deals, bankers, notes, settings | Who last saved the row (set by the database) | Replacement project with 0010: kept with its time, mapped (gone empties it). Otherwise the database sets it again on every write (empty for the restore). The person's id and name inside the record are kept. |
| `history.changed_by`, and people named inside a change (deal team, creator, author, last saver) | Who made each change | Replacement project with 0010: mapped (gone empties it, or takes them off the team). Otherwise kept in the file only. |
| `archived_history.changed_by` | Who made each change to a record now in the trash | Kept in the file only. |
| `archives.archived_by`, `archives.restored_by` | Who moved a record to the trash, and who restored it | Mapped; gone empties it. |
| `snapshots.created_by`, `snapshot_withdrawals.withdrawn_by`, `snapshot_schedules.set_by` | Who captured a weekly snapshot or baseline, who withdrew one, who set the weekly cutoff (the snapshot and the schedule keep the name too) | Mapped; gone empties it. |
| The trash's records (`archived_deals`, `archived_bankers`, `archived_notes`) | The same fields as the live tables | Mapped as for the live tables. |
| `decisions.created_by`, `decisions.updated_by`, `decision_events.created_by` (and the trash's copies) | Who made a decision request, who last changed it, and who added each step of its timeline | Mapped; gone empties it (the name stored beside it is kept). |
| Decision request `owner`, decision maker, timeline names (`byName`) | The owner, who decided, and the names shown on the timeline | Names only (a decision maker may have no login): kept as written. |
| Deal `teamIds` | The deal team | Mapped; someone mapped to gone leaves the team. |
| Deal `createdBy` | Who created the deal | Mapped; gone empties it. |
| `updatedBy` and `updatedByName` on deals, bankers and settings rows | "Last saved by" | Mapped; gone empties the id and keeps the name. |
| Note `authorId` and `authorName` (notes, CEO questions, answers, alert records) | Who wrote it | Mapped; gone empties the id and keeps the name. |
| Watchlist `fol` (in settings row `watchlist`, current and recently removed entries) | Who follows a company | Mapped; gone stops following. |
| Watchlist `by`, note `by`, `rm.by` | Names, not ids | Kept as written. |
| Deal `lead` | Free text, matched to a login's name or username on the Team page and the Mine filter | Kept as written. If the logins here have other names, those deals show under other people until the names match; the preview counts them. |
| Cloudflare sign-on's marks in Auth (`dealdesk_signon`, `dealdesk_email`, a removed login's `dealdesk_profile`) | Which address a login signs in with | Not restored (they hold addresses). People are marked again at their next Cloudflare sign-in; a removed login's saved name is used only to name it in the preview. |

#### Recovery drill (twice a year, about 45 minutes the first time, 20 after)

Proves a backup can be brought back on a new project, without touching the live one.

1. Take a backup of the live project (above), and note its counts.

   ```bash
   npm run backup
   ```

2. In Supabase, create a new project named `deal-desk-drill` (free tier). Note its Project URL and secret key.
3. In its **SQL editor**, run every file in `supabase/migrations/` in number order, from 0001 to the last one in the folder (0002 is optional), each pasted whole as in section 5f. `0010_restore_provenance.sql` is what lets the restore bring back the history and each record's original "last saved" time and person. `0012_archive.sql` and `0013_snapshots.sql` are needed when the backup holds records in the trash or weekly snapshots: without them the restore stops before writing anything and names the file to run.
4. Point the commands at the drill project, not the live one:

   ```bash
   export SUPABASE_URL=https://DRILL_PROJECT_REF.supabase.co
   ```

   ```bash
   read -rs SUPABASE_SECRET_KEY && export SUPABASE_SECRET_KEY
   ```

5. Create the logins with the live project's usernames, roles and names (`npm run logins -- list` against the live project shows them), one command each:

   ```bash
   npm run logins -- add corpdev1 corpdev "..."
   ```

6. Preview and draft the mapping:

   ```bash
   npm run restore -- ~/Documents/ascot-deal-desk-backups/ascot-deal-desk-YYYY-MM-DD-HHMM.enc --draft-map ~/Documents/ascot-deal-desk-backups/drill-map.json
   ```

   The first line should say "a recovery into a replacement project". Check `drill-map.json` and set `"status": "confirmed"`.

7. Restore:

   ```bash
   npm run restore -- ~/Documents/ascot-deal-desk-backups/ascot-deal-desk-YYYY-MM-DD-HHMM.enc --map ~/Documents/ascot-deal-desk-backups/drill-map.json --apply --operator "Drill"
   ```

8. Compare counts: preview again; every table's "unchanged" should equal its "in file", with nothing to add or change (and no history to bring back), and match the counts from step 1.

   ```bash
   npm run restore -- ~/Documents/ascot-deal-desk-backups/ascot-deal-desk-YYYY-MM-DD-HHMM.enc --map ~/Documents/ascot-deal-desk-backups/drill-map.json
   ```

9. Sign in as each role: put the drill project's URL and publishable key in `web/config.js` (don't commit it), run `npm run serve`, and sign in with each login (`npm run logins -- reset <username>` gives a password). A Corp Dev login sees every deal with its team, notes and "Last saved by", and can edit; the CEO login sees the CEO view, can ask a question and can't edit. Then put `web/config.js` back (`git checkout web/config.js`).
10. Delete the drill project: **Project settings > General > Delete project**. Delete `drill-map.json`.

### 11. SNL lookup links (optional)

Needs the settings table (`supabase/migrations/0004_settings.sql`, step 1 of section 7). On the site, a Corp Dev login opens **Deals**, clicks **Site links**, pastes the lookup site's address (`https://` only) in **SNL lookup address** and saves. The same drawer holds the second address, for Performance Benchmarking (section 7), with the same rules, and the AGL financials link. The address is kept in the settings table, not in `web/config.js` or GitHub, so only signed-in logins see it. The links use the deal's **Target** as the company name; a deal without one gets no links. The lookup site fills its Find by name box with the name (up to 120 characters) and runs the search; you choose the match there. To remove every SNL lookup link, clear that box and save. On a phone the header link is in the account menu (your initials).

### 12. Opportunity alerts by email

When a deal is added, Corp Dev can email a short alert about it to a chosen group of people, from their own email app, and later a **Deal update** on the same deal. No email service, secret or function is needed. The new-opportunity version reads:

```
New Acquisition Opportunity Alert: Project Name
Target: Company name
Website: https://company.com
Business description: One or two sentences on the company, its products and key markets.
Key Financials: GWP $1,250M | Book value $430M | COR 94.5% | ROE 11.2% (derived)
Seller / Ownership: Current owner
Strategic rationale:
- Why it fits.
- The timing.
Process: Bank-led auction
Advisor / Bank: Sell-side advisor
Stage: Teaser / NDA
V2030 category: Quick hit
Key Dates: NDA 5 Nov | IOI 20 Nov | LOI 9 Dec | Bid deadline 15 Jan 2027
For the latest deal information, materials, status, and next steps, view the Active Deals Portal.
```

The update version has the subject `Deal update: Project Name`, the heading "Deal update" instead of "New acquisition opportunity", and a **What's changed** list above the figures (in the plain text, after the subject):

```
Deal update: Project Name
What's changed:
- Stage: Teaser / NDA → LOI
- Valuation: $850M → $900M
- Next step: Call → Management meeting
Target: Company name
...
```

The first line is the subject (the codename, or the target when there's no codename). The email has a formatted version in Ascot colours ("Active Deals Forum" at the top, the stage and the V2030 category as tags, the figures as tiles, a button to the deal) and a plain-text version as above. Your browser builds it from the deal as saved (save your edits first): Website, Business description, COR, Strategic rationale, Process and the four key dates are fields in the deal editor (**Process and key dates**, and two boxes under the CEO summary); GWP, book value (equity), net income, ownership, sell-side advisor, stage and V2030 category are the existing fields (the V2030 category's tag is green for Quick hit and Premium Franchise, orange for Careful consideration and red for White Elephant, with its name written on it; TBC and NA show in their row only). When Business description or Strategic rationale has several lines, the email shows them as bullet points ("- " lines in the plain text); one line stays a paragraph. The tracker's stage Screening reads "Teaser / NDA" in the email only (the stages the email words differently are one small table in the page and in `supabase/functions/deal-alert/core.ts`). ROE is net income / equity, marked "(derived)". A line whose field is empty is left out. "Active Deals Portal" links to the deal's own page on the site you're using. The footer says who's sending it and when, in your own time zone.

**Set up (once):**

1. **SQL editor:** run `supabase/migrations/0009_alerts.sql` once (needs 0004 and 0005). It keeps the recipient list and the record of sent alerts to Corp Dev logins. Running 0001 or 0004 again later no longer undoes this.
2. On the site, a Corp Dev login opens **Deals**, clicks **Alert recipients** and enters the list, one person a line (`Name <email>` or just the email, up to 50). Alerts can only go to people on this list.

**Each alert:** open it from the prompt after saving a new deal, or from **Opportunity alert** in the deal's drawer. At the top of the panel choose:

- **Email: New opportunity** (the first alert about a deal) or **Deal update**. For an update, the **What's changed** box is filled in from the deal's change history since the last alert recorded on that deal (or the last 30 days if there's none): stage moves, valuation, GWP, book value, COR, the next step and its date, key dates, process and advisor, in the history's own words. Edit it or clear it before you copy or download; one item a line, up to 15, text only. Cleared, the update goes without the list. Without the change history (example data, or migration 0003 not run) the box starts empty and says so.
- **Combined ratio: Show the figure** or **Show as TBD** (only when the deal has a COR). TBD shows in the COR tile and in Key Financials, for this email only: nothing is stored on the deal, and Copy, Open in Outlook and Send from the site all use it.

The deal's **Profile** and **Other docs** links show at the end of the table, by their names (in the plain text, with their addresses); a deal with none shows no row. A link opens only for people who already have access to the file, so check its sharing in SharePoint. To leave a link out, remove it from the deal.

Then check the preview and who's ticked, and:

1. **Copy formatted email.** It goes on your clipboard formatted, with the plain text alongside. If your browser won't allow it, the panel offers **Copy plain text**, or selecting the email by hand.
2. **Open in Outlook** (Outlook on Windows or Mac). It downloads the alert as a message ready to send; open the file and Outlook shows a new message, addressed to the people ticked, with the subject and the formatted email in it. Nothing is pasted, so Outlook keeps the sizes and colours (pasting can make it drop them, unless Outlook's paste setting is "Keep source formatting"). Check it and send it, then go to step 3. Step 1 isn't needed on this route.

   **Or Open in email app** (any other email app). A new message opens addressed to the people ticked, with the subject filled in. Paste the email into the body (Ctrl+V, or Cmd+V on a Mac) and send it. If your email app puts all the addresses in one (some versions of Outlook don't split them), use **Copy recipients** and paste them into To. **Open with plain text instead** puts the plain text in the message for you, when the email is short enough for a link.
3. **Mark as sent.** The site can't see your mailbox, so the alert is recorded on the deal only when you press this ("New opportunity alert sent to 6 people from their own email app", or "Deal update sent to ...", with the addresses, who, when and which version). That's how the deal shows "Sent 5 Nov to 6 people" or "Update sent 14 Dec to 3 people", and asks before the same version is recorded again (the first update after the new alert doesn't ask).

Example data can be previewed and copied, but nothing is recorded.

**Optional: let the site send it.** With this set up, the panel also offers **Send from the site**: one email through Resend to the people ticked, recorded on the deal automatically. The panel's choices (the version, COR as TBD and the What's changed lines) go to the function, which checks them and builds the same email. A deal's alert can't be sent this way twice within two minutes, and the site sends at most 30 alerts in 24 hours (alerts marked as sent from an email app count towards both). The site's email uses `SITE_URL` for the deal link and shows the time in UTC, so the preview then has two versions, **As the site sends it** and **For your email app**, and says which one it's showing.

1. Create a Resend account and verify your sending domain (section 6, step 1), then set the secrets. It uses the digest's Resend key and `SITE_URL` (section 6) if you've set them. `ALERT_FROM` is the sender on your verified Resend domain (without it, `DIGEST_FROM` is used); `ALERT_REPLY_TO` is optional.

   ```bash
   supabase secrets set RESEND_API_KEY=re_... SITE_URL=https://YOUR_GITHUB_USER.github.io/REPO_NAME/ ALERT_FROM="Deal desk <...>" ALERT_REPLY_TO=...
   ```

2. Deploy it. `--no-verify-jwt` is safe: the function checks the caller's login itself and only answers Corp Dev logins.

   ```bash
   supabase functions deploy deal-alert --no-verify-jwt
   ```

Until both are done, the panel just doesn't offer **Send from the site**; the email-app route works the same either way.

## Running locally

Fill in `web/config.js` with the Project URL and publishable key, then:

```bash
npm run serve
```

Open http://localhost:8080. Add `http://localhost:8080` to `ALLOWED_ORIGIN` (comma-separated values are not supported; use `*` while testing) if you turn the Claude panel back on.

## Decisions

- **Banker quality:** not scored: the team has not defined a rubric. The Introductions view has counts and, from 5 deals, rates; no quality score, grade or overall ranking anywhere.
- **Should the CEO see introductions, relationships due and coverage gaps?** Not decided: they are Corp Dev only for now (`BX_CEO = false` in `web/index.html`), and the CEO's Banker CRM and league table are as they were before. The source field itself (`introducedBy`) sits in the deal record, which the CEO login can read through the database as it can every deal field; the CEO's deal history shows a change to it as for any field (its label and the stored value).
- **Banker introductions:** the source of a deal is one field (`introducedBy`); unknown stays unknown and is counted beside every figure. Thresholds in `web/index.html` (`BX_MIN` 5, `BX_COLD_DAYS` 90, `BX_RECONNECT_DAYS` 60, shared with the Bankers list's Reconnect, `BX_LIVE_DAYS` 30, `BX_MARKET_STALE_DAYS` 30) are the owner's to change.

## Notes

- **Data model:** each deal, banker and note is a JSON document (`id`, `doc`) so fields can change without migrations. `updated_at` and `updated_by` are stamped by the database.
- **Live updates:** open pages refresh within a second when anyone saves, through Supabase Realtime.
- **SharePoint links** are stored as links. Opening one still needs SharePoint access to that file.
- **Public repository:** this repository is public; the data never is (it is in Supabase, behind its own sign-in). What would change if it were made private (the GitHub Pages copy, Actions minutes, backup artifacts, forks, history, integrations), the steps and the way back: [`docs/repository-visibility.md`](docs/repository-visibility.md). Nothing has been changed.
- **Costs:** Supabase free tier; GitHub Pages free; Ask Copilot, when switched on, uses your Microsoft 365 Copilot licences (the Chat API is included with them); nothing is billed through this site.
