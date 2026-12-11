# Ascot deal desk: notes for Copilot

Read this before changing anything. `README.md` is the setup guide for people; this file is how the code works and the rules for changing it.

## What it is

An M&A deal tracker and banker CRM for Ascot's Corporate Development team, styled on the Ascot PowerPoint template.

- **Site:** one static page, `web/index.html` (about 2,300 lines of HTML, CSS and plain JavaScript). There's no framework, bundler or build step. GitHub Pages serves `web/` as is.
- **Data:** Supabase (Postgres, Auth, Realtime), called from the browser with the publishable key. Row-level security decides what each login can do.
- **Server code:** three Supabase Edge Functions (Deno, TypeScript) in `supabase/functions/`.
- **Users:** a CEO login (read only) and Corp Dev logins (can edit). Logins are created by `scripts/logins.mjs`; there is no sign-up.

## Repository map

| Path | What it is |
| --- | --- |
| `web/index.html` | The whole site. |
| `web/config.js` | Supabase URL and publishable key, plus the optional Entra app IDs for the Copilot panel (`copilotClientId`, `copilotTenantId`). Blank in the repo; the Pages workflow writes it from repository variables. Never commit real values or any `sb_secret_` key. |
| (Deals tab) Teams chat card | `tcSectionHTML()`, state `S.tc`, config `teamsChatId`. Production only (`tcEnabled()`: `canEditNow()`, not `demoMode()` or `S.dbMissing`); never on the CEO view. Shows only a Teams link (`tcLink()`) unless a sign-in app is set (`msClientId()`: `msClientId`, or the Copilot app). Then it's read only: Graph v1.0 `/chats/{id}/messages` (`Chat.Read`; `msScopes()` asks for Copilot's permissions only when `cpEnabled()`). Polls every 30 s while the Deals tab is visible. Message HTML becomes text through `DOMParser`, then `esc()`. Never use `innerHTML` with message content. |
| `web/auth.html` | Redirect page for Microsoft sign-in in the Copilot panel. Posts the response to the tracker tab over `BroadcastChannel("dealdesk-auth")` and closes. Keep it self-contained: no external scripts. |
| `.github/workflows/pages.yml` | On every push to `main`: writes `web/config.js` and publishes `web/` to GitHub Pages. **A merge to `main` is a deploy.** |
| `supabase/migrations/0001..0009_*.sql` | Schema, roles, RLS, change history trigger, settings table. Run by hand in the Supabase SQL editor. |
| `supabase/functions/comps/` | Public comps from S&P Global via Kensho (kfinance). `core.ts` is the pure maths (tested), `kensho.ts` is auth and HTTP, `index.ts` is the handler. |
| `supabase/functions/valuation/` | Valuation exhibits from Kensho for the Valuation tab (see "Valuation tab" below). |
| `supabase/functions/digest/` | Weekly email digest through Resend, run by `supabase/digest_schedule.sql` (pg_cron). |
| `supabase/functions/deal-alert/` | Optional: sends one deal's opportunity alert through Resend, on a Corp Dev click (see "Opportunity alerts" below). `core.ts` builds the email (pure, tested); the page has an identical copy. |
| `supabase/functions/claude/` | Claude assistant backend. **Not used at present** (see "Assistant" below). |
| `supabase/config.toml` | `verify_jwt = false` for functions that check the login themselves. |
| `scripts/logins.mjs` | Creates, resets and removes logins. Needs the Supabase secret key, so it runs on the owner's machine only. |

## Running it

```bash
npm run serve        # http://localhost:8080 (needs web/config.js filled in to sign in)
```

Without a Supabase URL in `web/config.js` the page shows a setup message. With an empty database it shows example data held only in memory (`DEMO`, `demoMode()`); it is never written.

## How `web/index.html` is organised

Sections are marked with `/* ---------- name ---------- */` comments, in this order: constants, example data, state, helpers, routing, render (CEO view, Deals, Comps, Team, Banker CRM), drawer, writes, concurrent editing, change history, board pack, email, import, CSV export, Microsoft 365 Copilot, Claude helper, events, data, auth, boot.

The patterns used throughout:

- **State:** one global object `S`. Change `S`, then call `render()` for the main view or `renderDrawer()` for the side drawer. Views are built as template strings.
- **Clicks:** every button carries `data-act="..."` (and `data-id`, `data-v` and so on). One delegated `switch` in the events section handles them all. Add a new `case` there; don't attach listeners to individual elements.
- **Escaping:** anything from the database or a user goes through `esc()` before it is put into HTML, and links go through `safeUrl()`. Keep it that way.
- **Routing:** hash routes `#ceo`, `#deals`, `#bankers`, `#team`, `#comps`, `#valuation`, `#deal/<id>`, `#banker/<id>`. Use `goRecord()`, `openRoute()` and `closeDrawer()`.
- **Data access:** `S.db.collection(table).doc(id).set/update/delete` (section "data"). Tables `deals`, `bankers`, `notes` each hold `{id text, doc jsonb, updated_at, updated_by}`, so new fields need no migration; the database stamps `updated_at` and `updated_by`.
- **Concurrent editing (don't break this):** `update()` goes through `casWrite()`, a compare-and-set on `updated_at`. The drawer keeps `dr.orig` (record when opened) and `dr.base` (form when first shown) and saves only the fields this user changed, merged onto the latest row. If someone else changed the same field, a conflict panel asks whose value to keep. Presence shows "X is editing" through Realtime. Any new editable field must go into `DEAL_FIELDS` or `BANKER_FIELDS` and `FIELD_LABELS` so diffs, history and conflicts include it.
- **Questions:** a CEO question is a note `{kind:"Question", dealId, text, authorId}`; replies carry `replyTo` (Corp Dev: kind `"Answer"`; CEO follow-ups: `"Question"`), and Corp Dev can close one with `closedAt`. `qThreads()` works out open/answered. Any login may insert questions only through RLS in `0005_ceo_questions.sql`, so the CEO's writes use a plain `insert`, not `set` (upsert). Question/Answer notes are kept out of "Recent context" and don't count as deal activity.
- **Add / Acquire:** every deal is on one track, `trackOf(d)`: `d.track` if set, otherwise from its type (`ADD_TYPES`: MGA / program, Reinsurance / capacity, Partnership are Add; everything else Acquire). Acquire is blue (`--acq`), Add teal (`--add`): a `trackPill(d)` tag and a coloured left edge (`TRACK_CLASS`) on table rows. Overdue rows keep their magenta edge.
- **CEO dashboard:** `renderCEO()`. Tiles and stage rows are buttons (`data-act="ceo-drill"`) that set `S.ceoDrill` (`late`, `attention`, `stage:<name>`; see `ceoDrill()`), which filters the summaries table (`#ceoDeals`). "Needs attention" is `needsAttention(d)`: overdue, stalled or an open question. `ceoTimelineHTML()` draws the next 90 days as 13 week columns plus a Late column. Each section goes through `ceoSec(key, title, body)`: on phones (`PHONE_MQ`, 700px) it folds under its heading (class `cfold`, state `S.ceoFold`; only `next` starts open); wider screens and print show everything.
- **Stages:** `STAGES` = Screening, NDA signed, LOI, Diligence, Closed, On hold, Dead. Old values map through `STAGE_ALIAS` (`IOI` → LOI, `Signed` → Closed) in `normDeal()`.
- **Deal links:** each link is `{label, url, type}` with `type` `"profile"` or `"other"`. Older links without a type count as the profile when the label contains "profile" (`isProfile()`).
- **Roles:** `isCEO()` and `canEditNow()`. The CEO login is read only in the page and in RLS; never rely on the page alone for permissions.
- **SNL lookup links:** the address of the team's separate SNL lookup site lives in `settings` row `links` (`{lookupUrl}`), never in `config.js`. Corp Dev edits it from the Deals tab (**SNL lookup link**, drawer `lookup-settings`, `saveLookupSettings()`); `cleanLookupUrl()` allows `https://` only, no credentials or spaces, up to 300 characters, and drops any `?...`/`#...`. `lookupDealHTML(d)` puts `ADDRESS#statutory|profile|combination?find=<encodeURIComponent(d.target)>` in both deal drawers (`#lkDeal`; Combination for Corp Dev only; no target, no links); the header has `#lookupBtn` (on phones `#lookupMenu` in the account menu). Only the target's name goes, after the `#`. The links are plain `<a target="_blank" rel="noopener noreferrer">` with no `data-act`: clicking writes nothing, and the page never calls the lookup site. Never add the address or links to the Copilot brief, board pack, pipeline slide, digest or CSV.
- **Opportunity alerts:** the main route needs no function, secret or email service. The page builds the email itself from the deal **as saved** (`ALERT_MAIL` in `web/index.html`, between `// alert-email-begin` and `// alert-email-end`: a self-contained copy of `buildAlert` in `supabase/functions/deal-alert/core.ts`; the link is the page's own address, the footer the login's name and local time) and the reader sends it from their own email app: **Copy formatted email** (`copyRich`: `text/html` from `ALERT_MAIL.pasteFragment()`, the card only with inline styles and no `<head>`/`<style>`/preheader/classes, plus `text/plain`), **Open in email app** (`mailtoHref()`, the same builder the banker drawer's `openMailto()` uses: ticked addresses and the subject only; the plain-text body only under `ALERT_MAILTO_MAX`), **Copy recipients**, then **Mark as sent** (`alertMark()`), which writes the same note `{kind:"Alert", dealId, to, count}` the function writes, plus `via:"email-app"`. **The two builders must stay identical**: `tests/functions/dealalert_test.ts` loads the page's block and compares both byte for byte, so change them together. Recipients are settings row `alerts` (`{recipients:[{name,email}]}`, edited in Deals > **Alert recipients**, `saveAlertRecipients()`). Sending through the site is optional: `checkAlertSite()` asks the function for a preview once, quietly; only `setup.ready` shows **Send from the site** (404 or no answer is remembered for the page's life; nothing is shown as an error). The page sends the function only `{action:"preview"|"send", dealId, to, again}`; never send email text to it. The function sends through Resend to addresses on the saved list and records the note itself; its limits (2 minutes per deal, 30 a day) count every Alert note. Notes of kind Alert are how "sent before" is known; the page doesn't offer to delete them. Nothing is copied, opened, sent or recorded without the reader's click, and example data never records. The panel (`alertPanelHTML`, `alertStepsHTML`, drawer kind `alert`; the prompt after a new deal is `alert-prompt`) shows the email's HTML only in `sandbox=""` iframes (`alertSrcdoc`), never in the page. Deal fields `website`, `business`, `cor`, `opportunity`, `process`, `ndaDate`, `ioiDate`, `loiDate`, `bidDeadline` (`ALERT_FIELDS`) feed it. The CEO login never sees the list, the alerts or their notes (page and `0009_alerts.sql`); keep the list out of the Copilot brief, board pack, pipeline slide, digest and CSV.
- **Board pack:** `exportBoardPack()` builds a PowerPoint in the browser with PptxGenJS 4.0.1, lazy-loaded from jsDelivr, in Ascot house style.
- **Libraries:** only from CDNs with exact versions (supabase-js 2.117.2, PptxGenJS 4.0.1). Don't add a build step or npm packages to the site.

## Comps (Kensho)

- The page POSTs `{tickers, period}` to `/functions/v1/comps` with the user's token. `period` is `quarter`, `ytd` or `ltm`.
- The function calls kfinance: `ids`, `statements/` (income in the chosen series, 5 periods; balance sheet quarterly, 5 periods), `market_cap/{id}/{start}/{end}` (also carries shares outstanding), `earnings/{id}`. Results are cached in memory for 10 minutes and never stored.
- Everything calculated is labelled "(derived)": loss ratio = policy benefits / premiums; combined ratio = (total operating expenses − non-insurance expenses) / premiums; ROE annualised in quarter and YTD views; equity = assets − liabilities − minority interest when not reported; BVPS growth = equity / shares at the latest quarter end versus a year earlier; P/E on twelve-month net income; P/B and P/E blank when market cap and accounts are in different currencies.
- Peers and the AGL financials link live in the `settings` table (row `benchmark`). AGL financials themselves must never be stored; only the link.
- Changes to `supabase/functions/comps/*` need a redeploy by the owner (below) as well as a merge.

## Claude on the Comps tab

`supabase/functions/comps-chat` runs a tool loop on Claude Opus 5.5 with two Kensho tools (`get_comps`, `get_statement`, built on `supabase/functions/comps/fetch.ts`, shared with the comps function). The page (`compsChatHTML`, `ccAsk` in `web/index.html`) sends only the Comps table on screen and the plain-text conversation: **never send deal, banker or note data to it**; the tests check this. Any login may use it.

`supabase/functions/league` returns M&A deals and their advisors for a list of tickers (Kensho `mergers/{company_id}/{start}/none`, then `POST mergers/info` with `include_advisors`); helpers in `league/core.ts`. The page ranks firms (`leagueRank`, `advisorBrand` groups legal entities into one firm, and banker firms go through the same function so they match) and shows the table under Banker CRM > League table (`renderLeague`). Extra companies live in `settings` row `league` (`{companies: [...]}`). It is not a market-wide league table; say so wherever it's described.

Saved Kensho results: both functions write each result to `public.kensho_store` (migration 0007; rows `comps:<period>` and `league:<years>`, doc = the response body including `tickers`) with the service role (`supabase/functions/comps/store.ts`). The page reads that row first (`loadSaved`, `readKenshoStore`) and calls a function only on Refresh, when nothing is saved, or when the table is missing; calls always send `refresh: true`. Logins can only read the table.

## Valuation tab

`supabase/functions/valuation` (maths in `core.ts`, tested in `tests/functions/valuation_test.ts`) returns, for the tickers in the peer groups, an as-at table (`computeValuation`) and each company's daily P/TBV over up to ten years (`ptbvSeries`, `alignSeries`). It uses Kensho `statements/` (balance sheets quarterly and annual, annual income), `market_cap/`, `estimates/` (consensus `net_income_gaap`) and Frankfurter for GBP rates, and saves to `kensho_store` row `valuation:latest` (migration 0008). The page (`renderValuation`, state `S.valuation`, settings row `valuation`: `{asOf, fy, groups, precedents}`) groups the peers, works out means and medians (excluded companies show but don't count), draws the chart as inline SVG and builds the slides (`exportValuationPack`).

**Peer context** (`pcBlockHTML`, state `S.pc`; drawer section `pcDealSectionHTML()` folded by `S.drawer.pcOpen`; Valuation tab `pcValSectionHTML()` with picker `#pc_mark`, choice in `S.pc.mark`): a P/BV against forward return on book value scatter of the Valuation tab's peers (`pcSource()`: the tab's copy in memory, else `kensho_store` row `valuation:latest` read once by `pcLoad()`; it never calls a function and never reads the Comps result), with the deal marked from `ev`, `equity` and `netIncome` (`pcDealFig`). Peer line: OLS through included peers (`pcFit`; 5+ peers, return spread 2+ points, R² 0.1+). Groups and exclusions come from `valCfg()`. The marked deal must never be sent to any function (comps-chat, valuation, Kensho) or stored, and Ascot's figures are not plotted; `tests/web/peercontext.test.cjs` checks this.

**Ascot's own figures (`S.valIn`) never leave the browser tab:** never write them to Supabase, `localStorage`, a function or any request, and never add them to the Copilot brief or the comps chat. They're cleared on sign-out; "Save to file" and "Open file" are the only way to keep them. `tests/web/valuation.test.cjs` checks this.

## Assistant

The header button is **Ask Copilot**. When `copilotClientId` is set (`cpEnabled()`), it opens a side panel (`renderCP()`, state `S.cp`, root `#cpRoot`, body class `cp-docked`) that calls the Microsoft 365 Copilot Chat API (Graph beta `/copilot/conversations`) as the user's Microsoft account. Sign-in is hand-written OAuth code flow with PKCE in a popup (`cpSignIn()`), with no MSAL library, so nothing is added from a CDN. Tokens stay in memory only and are cleared on tracker sign-out. Each question sends `copilotBrief(false)` as `additionalContext`; web grounding is off unless the user ticks "Include web results". The panel's **Copy and open Copilot** and the not-configured path both copy the brief (`copilotBrief()`, under 15,000 characters) and open Microsoft 365 Copilot in a new tab. "Draft with Copilot" in a banker's email box does the same with a drafting prompt. The older in-page Claude panel is switched off with `AI_PANEL = false`; its code and `supabase/functions/claude` remain so it can be turned back on.

## Rules

- **Never** put secrets in the repo, the page or a commit: no `sb_secret_` key, Anthropic key, Kensho refresh token or private key, Resend key or passwords. The publishable key is the only key the site uses.
- Work on a branch and open a pull request; merging to `main` publishes the site.
- Database changes go in a new numbered migration (`0005_...sql`) that is safe to run once, keeps RLS on, and revokes access from `anon`. Don't edit migrations that have already been run.
- Keep the phone layout working: no sideways scroll at 390px wide.
- Writing style on the page follows the Ascot house style: plain English, sentence case, "n/d" for missing numbers, $M with commas, dates like "5 Nov" (year added when it isn't the current year).

## What only the owner can do

These need the Supabase CLI or SQL editor and the Supabase secret key. Write the code, then give the owner the exact commands:

```bash
supabase functions deploy comps --no-verify-jwt
supabase functions deploy digest --no-verify-jwt
supabase functions deploy deal-alert --no-verify-jwt
supabase secrets set NAME=value
```

```bash
SUPABASE_URL=... SUPABASE_SECRET_KEY=... npm run logins -- add <username> <ceo|corpdev> "<Full name>"
```

SQL migrations: paste into **Supabase > SQL editor** and run.

## Checking changes

Run the tests before opening a pull request (see `tests/README.md`):

```bash
npm install && npx playwright install chromium
npm test                 # everything (function suites need Deno)
npm test -- comps        # just the suites whose names contain "comps"
```

The **Tests** workflow runs the same on every pull request; don't merge with a red check. If a change is meant to alter something a test checks, update that test in the same pull request, and add a test for new behaviour (copy the nearest `tests/web/*.test.cjs`). Never weaken or delete a check just to get it green.

The repository is public: test data must use made-up people, emails and deal codenames (see `tests/fixtures/`), never real ones.
