# Ascot deal desk: notes for Copilot

Read this before changing anything. `README.md` is the setup guide for people; this file is how the code works and the rules for changing it.

## What it is

An M&A deal tracker and banker CRM for Ascot's Corporate Development team, styled on the Ascot PowerPoint template.

- **Site:** one static page, `web/index.html` (about 2,300 lines of HTML, CSS and plain JavaScript). There's no framework, bundler or build step. GitHub Pages serves `web/` as is.
- **Data:** Supabase (Postgres, Auth, Realtime), called from the browser with the publishable key. Row-level security decides what each login can do.
- **Server code:** Supabase Edge Functions (Deno, TypeScript) in `supabase/functions/`: `league`, `valuation`, `digest`, `deal-alert` and the unused `claude`, plus shared Kensho code in `supabase/functions/comps/`.
- **Users:** a CEO login (read only) and Corp Dev logins (can edit). Logins are created by `scripts/logins.mjs`; there is no sign-up. With Cloudflare sign-on (below), the `signin` function also makes them, from two lists of addresses.
- **Two routes, one set of files:** the GitHub Pages copy (usernames and passwords) and, optionally, a Cloudflare Worker serving the same `web/` behind Cloudflare Access (one sign-in shared with the team's lookup site). The page tells them apart only by `signOn: "cloudflare"` in `config.js`.

## Repository map

| Path | What it is |
| --- | --- |
| `web/index.html` | The whole site. |
| `web/config.js` | Supabase URL and publishable key, plus the optional Entra app IDs for the Copilot panel (`copilotClientId`, `copilotTenantId`). Blank in the repo; the Pages workflow writes it from repository variables. On the Cloudflare route the Worker writes it instead (the uploaded file is never served). Never commit real values or any `sb_secret_` key. |
| (Deals tab) Teams chat card | `tcSectionHTML()`, state `S.tc`, config `teamsChatId`. Production only (`tcEnabled()`: `canEditNow()`, not `demoMode()` or `S.dbMissing`); never on the CEO view. Shows only a Teams link (`tcLink()`) unless a sign-in app is set (`msClientId()`: `msClientId`, or the Copilot app). Then it's read only: Graph v1.0 `/chats/{id}/messages` (`Chat.Read`; `msScopes()` asks for Copilot's permissions only when `cpEnabled()`). Polls every 30 s while the Deals tab is visible. Message HTML becomes text through `DOMParser`, then `esc()`. Never use `innerHTML` with message content. |
| `web/auth.html` | Redirect page for Microsoft sign-in in the Copilot panel. Posts the response to the tracker tab over `BroadcastChannel("dealdesk-auth")` and closes. Keep it self-contained: no external scripts. |
| `.github/workflows/pages.yml` | On every push to `main`: writes `web/config.js` and publishes `web/` to GitHub Pages. **A merge to `main` is a deploy** (of the Pages copy only). |
| `worker/index.js`, `wrangler.toml` | The Cloudflare Worker `deal-desk` (see "Cloudflare sign-on"). Deployed by the owner with `npx wrangler deploy`, never by a merge. Its settings are Worker secrets, never in the repository. |
| `supabase/functions/signin/` | Cloudflare sign-on's function: `core.ts` (token checks, roles, links, rate limit; pure, tested) and `index.ts` (the handler and the Supabase store). Called only by the Worker. |
| `supabase/migrations/0001..0009_*.sql` | Schema, roles, RLS, change history trigger, settings table. Run by hand in the Supabase SQL editor. |
| `supabase/functions/comps/` | **Shared Kensho (kfinance) code, not a function** (the folder keeps the retired Comps function's name): `kensho.ts` sign-in and requests, `fetch.ts` ticker lookup (`resolveIds`), `store.ts` saving to `kensho_store`, `core.ts` statement helpers (`itemsOf`, `pick`, `equityOf`, `cleanTickers`). Imported by `league`, `valuation` and (`store.ts` only) `deal-alert`: never move these files, and delete only what nothing imports (`deno check` and the function suites prove it). Tested in `tests/functions/kensho_test.ts`. |
| `supabase/functions/league/` | League table for the Banker CRM (see "League table" below). |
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

Sections are marked with `/* ---------- name ---------- */` comments, in this order: constants, example data, state, helpers, routing, render (CEO view, Deals, Team, Banker CRM), drawer, writes, concurrent editing, change history, board pack, email, import, CSV export, Microsoft 365 Copilot, Claude helper, events, data, auth, boot.

The patterns used throughout:

- **State:** one global object `S`. Change `S`, then call `render()` for the main view or `renderDrawer()` for the side drawer. Views are built as template strings.
- **Clicks:** every button carries `data-act="..."` (and `data-id`, `data-v` and so on). One delegated `switch` in the events section handles them all. Add a new `case` there; don't attach listeners to individual elements.
- **Escaping:** anything from the database or a user goes through `esc()` before it is put into HTML, and links go through `safeUrl()`. Keep it that way.
- **Routing:** hash routes `#ceo`, `#deals`, `#bankers`, `#team`, `#valuation`, `#deal/<id>`, `#banker/<id>`. The retired `#comps` is still accepted (old bookmarks, digests, notes): `route()` replaces it with `#valuation` and sets `S.compsMoved`, which shows `compsMovedHTML()` above the Valuation tab until you go to another view. Use `goRecord()`, `openRoute()` and `closeDrawer()`.
- **Data access:** `S.db.collection(table).doc(id).set/update/delete` (section "data"). Tables `deals`, `bankers`, `notes` each hold `{id text, doc jsonb, updated_at, updated_by}`, so new fields need no migration; the database stamps `updated_at` and `updated_by`.
- **Concurrent editing (don't break this):** `update()` goes through `casWrite()`, a compare-and-set on `updated_at`. The drawer keeps `dr.orig` (record when opened) and `dr.base` (form when first shown) and saves only the fields this user changed, merged onto the latest row. If someone else changed the same field, a conflict panel asks whose value to keep. Presence shows "X is editing" through Realtime. Any new editable field must go into `DEAL_FIELDS` or `BANKER_FIELDS` and `FIELD_LABELS` so diffs, history and conflicts include it.
- **Questions:** a CEO question is a note `{kind:"Question", dealId, text, authorId}`; replies carry `replyTo` (Corp Dev: kind `"Answer"`; CEO follow-ups: `"Question"`), and Corp Dev can close one with `closedAt`. `qThreads()` works out open/answered. Any login may insert questions only through RLS in `0005_ceo_questions.sql`, so the CEO's writes use a plain `insert`, not `set` (upsert). Question/Answer notes are kept out of "Recent context" and don't count as deal activity.
- **Add / Acquire:** every deal is on one track, `trackOf(d)`: `d.track` if set, otherwise from its type (`ADD_TYPES`: MGA / program, Reinsurance / capacity, Partnership are Add; everything else Acquire). Acquire is blue (`--acq`), Add teal (`--add`): a `trackPill(d)` tag and a coloured left edge (`TRACK_CLASS`) on table rows. Overdue rows keep their magenta edge.
- **CEO dashboard:** `renderCEO()`. Tiles and stage rows are buttons (`data-act="ceo-drill"`) that set `S.ceoDrill` (`late`, `attention`, `stage:<name>`; see `ceoDrill()`), which filters the summaries table (`#ceoDeals`). "Needs attention" is `needsAttention(d)`: overdue, stalled or an open question. `ceoTimelineHTML()` draws the next 90 days as 13 week columns plus a Late column. Each section goes through `ceoSec(key, title, body)`: on phones (`PHONE_MQ`, 700px) it folds under its heading (class `cfold`, state `S.ceoFold`; only `next` starts open); wider screens and print show everything.
  The CEO view's sections are the tiles, Pipeline by stage, Next 90 days, Deal summaries and documents, then `benchLineHTML()` (the Performance Benchmarking / AGL financials line) and the source line. It has **no** "What changed" or "Outcomes" section (removed at the owner's request): the change history stays in the deal and banker drawers, the weekly digest and the board pack (`loadChanges()`, `changeItems()`, `S.chgDays` = 7, used only by `exportBoardPack()`), and outcomes stay in the deal drawer and the board pack.
- **Stages:** `STAGES` = Screening, NDA signed, LOI, Diligence, Closed, On hold, Dead. Old values map through `STAGE_ALIAS` (`IOI` → LOI, `Signed` → Closed) in `normDeal()`.
- **Deal links:** each link is `{label, url, type}` with `type` `"profile"` or `"other"`. Older links without a type count as the profile when the label contains "profile" (`isProfile()`).
- **Roles:** `isCEO()` and `canEditNow()`. The CEO login is read only in the page and in RLS; never rely on the page alone for permissions.
- **SNL lookup links:** the address of the team's separate SNL lookup site lives in `settings` row `links` (`{lookupUrl}`), never in `config.js`. Corp Dev edits it from the Deals tab (**Site links**, drawer `lookup-settings`, `saveLookupSettings()`, which also holds the Performance Benchmarking address and the AGL financials link); `cleanLookupUrl()` (`cleanSiteUrl()`) allows `https://` only, no credentials or spaces, up to 300 characters, and drops any `?...`/`#...`. `lookupDealHTML(d)` puts `ADDRESS#statutory|profile|combination?find=<encodeURIComponent(d.target)>` in both deal drawers (`#lkDeal`; Combination for Corp Dev only; no target, no links); the header has `#lookupBtn` (on phones `#lookupMenu` in the account menu). Only the target's name goes, after the `#`. The links are plain `<a target="_blank" rel="noopener noreferrer">` with no `data-act`: clicking writes nothing, and the page never calls the lookup site. Never add the address or links to the Copilot brief, board pack, pipeline slide, digest or CSV.
- **Performance Benchmarking (replaces the Comps tab):** the team's separate dashboard. Its address is `benchmarkingUrl` in settings row `links`, beside `lookupUrl`, with the same checks (`cleanBenchUrl()`), never in `config.js`. It shows as `#benchTab` in the tabs (class `tabout`: a plain `<a target="_blank" rel="noopener noreferrer">`, no `data-view`, never `aria-current`; hidden on phones, where `#benchMenu` in the account menu takes over), and as `benchLineHTML()` on the CEO view, only when set (`benchBase()`). **A link only:** the page never requests anything from that dashboard or shows its data (it holds the organisation's own figures, which are never stored here). The AGL financials link (`aglLink()`) is `aglUrl` in the same row, falling back to `aglUrl` in the old `benchmark` row until Site links is saved. Keep both out of the Copilot brief, board pack, pipeline slide, digest and CSV. `tests/web/benchlink.test.cjs` checks all this.
- **Paste a deal:** the new deal form only, Corp Dev only (`pdOk()`: `canEditNow()`, no `dr.id`; section "paste a deal" in `web/index.html`, `pdWrapHTML()`, state `S.drawer.pd`). The pasted text is read in the browser and never sent, stored (no `localStorage`, Supabase, function or request) or logged; the box (`#pd_text`) is built only while open and emptied once the form is filled. Labels come from the form itself (`pdFields()`: each `.f` label, `labelOf()`, the section headings) plus `PD_ALT` for common wording; add a new deal field to the form and it can be pasted. `pdParse()` reads tab, colon, Markdown-table and two-space rows; `pdConvert()` turns entries into values without guessing (`pdNumber`, `pdDate`, `PD_NOVALUE`; choices must match the start of the entry, and `PD_SUGGEST` only offers a one-click suggestion). Fields are filled with input and change events, so validation, saving, history and the alert prompt are those of a typed deal; fields the reader typed in (`pd.touched`) are never overwritten, and every entry not placed is listed. `tests/web/pastedeal.test.cjs` checks this.
- **Opportunity alerts:** the main route needs no function, secret or email service. The page builds the email itself from the deal **as saved** (`ALERT_MAIL` in `web/index.html`, between `// alert-email-begin` and `// alert-email-end`: a self-contained copy of `buildAlert` in `supabase/functions/deal-alert/core.ts`; the link is the page's own address, the footer the login's name and local time) and the reader sends it from their own email app: **Copy formatted email** (`copyRich`: `text/html` from `ALERT_MAIL.pasteFragment()`, the card only with inline styles and no `<head>`/`<style>`/preheader/classes, plus `text/plain`), **Open in email app** (`mailtoHref()`, the same builder the banker drawer's `openMailto()` uses: ticked addresses and the subject only; the plain-text body only under `ALERT_MAILTO_MAX`), **Copy recipients**, then **Mark as sent** (`alertMark()`), which writes the same note `{kind:"Alert", dealId, to, count}` the function writes, plus `via:"email-app"`. **The two builders must stay identical**: `tests/functions/dealalert_test.ts` loads the page's block and compares both byte for byte, so change them together. Recipients are settings row `alerts` (`{recipients:[{name,email}]}`, edited in Deals > **Alert recipients**, `saveAlertRecipients()`). Sending through the site is optional: `checkAlertSite()` asks the function for a preview once, quietly; only `setup.ready` shows **Send from the site**, and then the preview has two versions (`dr.src`: the function's own preview, as the site sends it, shown by default; the page's, shown once the reader copies), with a line saying which (404 or no answer is remembered for the page's life; nothing is shown as an error). The page sends the function only `{action:"preview"|"send", dealId, to, again}`; never send email text to it. The function sends through Resend to addresses on the saved list and records the note itself; its limits (2 minutes per deal, 30 a day) count every Alert note. Notes of kind Alert are how "sent before" is known; the page doesn't offer to delete them. Nothing is copied, opened, sent or recorded without the reader's click, and example data never records. The panel (`alertPanelHTML`, `alertStepsHTML`, drawer kind `alert`; the prompt after a new deal is `alert-prompt`) shows the email's HTML only in `sandbox=""` iframes (`alertSrcdoc`), never in the page. Deal fields `website`, `business`, `cor`, `opportunity`, `process`, `ndaDate`, `ioiDate`, `loiDate`, `bidDeadline` (`ALERT_FIELDS`) feed it. The CEO login never sees the list, the alerts or their notes (page and `0009_alerts.sql`); keep the list out of the Copilot brief, board pack, pipeline slide, digest and CSV.
- **Board pack:** `exportBoardPack()` builds a PowerPoint in the browser with PptxGenJS 4.0.1, lazy-loaded from jsDelivr, in Ascot house style.
- **Libraries:** only from CDNs with exact versions (supabase-js 2.117.2, PptxGenJS 4.0.1). Don't add a build step or npm packages to the site.

## Kensho (league table and Valuation tab)

The Comps tab, its Claude chat (`comps-chat`), the CEO view's peer strip, the board pack's peers slide and the peers' earnings-call calendar files were removed; peer comparisons are in Performance Benchmarking (link only, above). The `comps` and `comps-chat` functions no longer exist in the repository.

`supabase/functions/league` returns M&A deals and their advisors for a list of tickers (Kensho `mergers/{company_id}/{start}/none`, then `POST mergers/info` with `include_advisors`); helpers in `league/core.ts`. The page ranks firms (`leagueRank`, `advisorBrand` groups legal entities into one firm, and banker firms go through the same function so they match) and shows the table under Banker CRM > League table (`renderLeague`). The companies we track live in `settings` row `league` as one list (`{list: [...]}`, up to 40, `saveLeagueCompanies()`); until Corp Dev first saves it, `leagueCfg()` works it out as the table had it under the Comps tab: the `benchmark` row's `peers` (or `LEAGUE_DEFAULT`) plus the old `{companies}` extras, without repeats, at most 40. `loadLeague()` waits for the settings so it never asks for the wrong list. It is not a market-wide league table; say so wherever it's described.

Saved Kensho results: the league and valuation functions write each result to `public.kensho_store` (migrations 0007 and 0008; rows `league:<years>` and `valuation:latest`, doc = the response body including `tickers`) with the service role (`supabase/functions/comps/store.ts`). The page reads that row first (`loadSaved`, `readKenshoStore`) and calls a function only on Refresh, when nothing is saved, or when the table is missing; calls always send `refresh: true`. Logins can only read the table. Old `comps:<period>` rows are no longer read. Changes to `supabase/functions/comps/*` need the owner to redeploy `league` and `valuation` as well as a merge.

## Valuation tab

`supabase/functions/valuation` (maths in `core.ts`, tested in `tests/functions/valuation_test.ts`) returns, for the tickers in the peer groups, an as-at table (`computeValuation`) and each company's daily P/TBV over up to ten years (`ptbvSeries`, `alignSeries`). It uses Kensho `statements/` (balance sheets quarterly and annual, annual income), `market_cap/`, `estimates/` (consensus `net_income_gaap`) and Frankfurter for GBP rates, and saves to `kensho_store` row `valuation:latest` (migration 0008). The page (`renderValuation`, state `S.valuation`, settings row `valuation`: `{asOf, fy, groups, precedents}`) groups the peers, works out means and medians (excluded companies show but don't count), draws the chart as inline SVG and builds the slides (`exportValuationPack`).

**Peer context** (`pcBlockHTML`, state `S.pc`; drawer section `pcDealSectionHTML()` folded by `S.drawer.pcOpen`; Valuation tab `pcValSectionHTML()` with picker `#pc_mark`, choice in `S.pc.mark`): a P/BV against forward return on book value scatter of the Valuation tab's peers (`pcSource()`: the tab's copy in memory, else `kensho_store` row `valuation:latest` read once by `pcLoad()`; it never calls a function), with the deal marked from `ev`, `equity` and `netIncome` (`pcDealFig`). Peer line: OLS through included peers (`pcFit`; 5+ peers, return spread 2+ points, R² 0.1+). Groups and exclusions come from `valCfg()`. The marked deal must never be sent to any function (valuation, league, Kensho) or stored, and Ascot's figures are not plotted; `tests/web/peercontext.test.cjs` checks this.

**Ascot's own figures (`S.valIn`) never leave the browser tab:** never write them to Supabase, `localStorage`, a function or any request, and never add them to the Copilot brief. They're cleared on sign-out; "Save to file" and "Open file" are the only way to keep them. `tests/web/valuation.test.cjs` checks this.

## Assistant

The header button is **Ask Copilot**. When `copilotClientId` is set (`cpEnabled()`), it opens a side panel (`renderCP()`, state `S.cp`, root `#cpRoot`, body class `cp-docked`) that calls the Microsoft 365 Copilot Chat API (Graph beta `/copilot/conversations`) as the user's Microsoft account. Sign-in is hand-written OAuth code flow with PKCE in a popup (`cpSignIn()`), with no MSAL library, so nothing is added from a CDN. Tokens stay in memory only and are cleared on tracker sign-out. Each question sends `copilotBrief(false)` as `additionalContext`; web grounding is off unless the user ticks "Include web results". The panel's **Copy and open Copilot** and the not-configured path both copy the brief (`copilotBrief()`, under 15,000 characters) and open Microsoft 365 Copilot in a new tab. "Draft with Copilot" in a banker's email box does the same with a drafting prompt. The older in-page Claude panel is switched off with `AI_PANEL = false`; its code and `supabase/functions/claude` remain so it can be turned back on.

## Cloudflare sign-on

Optional route, README section 4a, ported from the team's lookup site (same checks; adapt, don't diverge without reason).

- **Worker (`worker/index.js`).** Runs before every request (`run_worker_first`) and fails closed: it answers only a request carrying a valid `Cf-Access-Jwt-Assertion` for THIS Access application (RS256, the team's keys from `/cdn-cgi/access/certs`, kept an hour and fetched again for an unknown key at most every 10 seconds; issuer, audience `POLICY_AUD`, `exp`, `nbf`). Anything else is 403 and nothing is served, including with Access off or `TEAM_DOMAIN`/`POLICY_AUD` missing ("Not set up yet", naming the setting, never its value). `GET /config.js` is written from its settings: every key `.github/workflows/pages.yml` writes (keep them in step: `tests/worker/signon.test.mjs` reads the workflow and compares), plus `signOn: "cloudflare"` and `msRedirectAdded`; a secret key is refused and never served. `POST /auth/session` answers only the site's own page (its `Origin` must be the Worker's own) and passes only the Access token (and the publishable key) to `signin` and returns only `{accessToken, expiresAt, expiresIn, profile}` or `{error, message}`. `GET /auth/signout` goes to Access's logout; `GET /auth/back` is the "Sign in again" tab. Routes are matched on the decoded path, and `web/.assetsignore` keeps `config.js` out of the uploaded files. Files get `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: same-origin` and a Content-Security-Policy listing what the page loads (`contentSecurityPolicy()`): add a host there when the page starts loading from a new one, or it breaks on this route only (the page suite runs under it).
- **Function (`supabase/functions/signin`).** Checks the token again itself (`CF_ACCESS_TEAM_DOMAIN`, `CF_ACCESS_AUD`). The role comes from `DEALDESK_CORPDEV_EMAILS` / `DEALDESK_CEO_EMAILS` at every sign-in (both lists: refused, `on_both`; neither: refused, `no_login`; there is no reader role). Addresses with non-ASCII characters are refused before any comparison. A valid sign-in by someone on neither list removes their login's access (its `profiles` row is deleted after being saved in `app_metadata.dealdesk_profile`, and the user is banned); back on a list, the same login returns. `DEALDESK_LINKS` (`address=username`) signs a person in AS an existing login (same id and name); a missing username, a role the lists contradict, a username linked from two addresses, or a different address than the one recorded at the login's first Cloudflare sign-in (`app_metadata.dealdesk_email`; `npm run logins -- unlink` clears it) is refused by name, never fixed silently. Unlinked addresses get their own login, held in Supabase Auth under `cf-<sha-256 of the address>@USERNAME_DOMAIN` so no mailbox can receive a code or link for it (never create a user under a person's real address); the real address lives only in `app_metadata`, and an existing user there is used only if it carries this function's mark for that address. Profiles are an upsert on `id` of exactly `id, username, display_name, role` (as `scripts/logins.mjs` writes them); a role change updates `role` only. RLS and `app_role()` are untouched and no migration is needed. It mints a session through an admin magic link verified on a separate client and returns the access token only, never the refresh token. At most 20 sessions per address per 10 minutes per running instance. One log line per call, outcome and role only: never an address, token or username.
- **Page.** `CF_SIGNON` (from `config.js`) switches the route: `cfBoot()` asks `/auth/session`, `cfTake()` applies the profile (`S.session`, `S.meId`; `isCEO()`/`canEditNow()` read it), and supabase-js is made with `{accessToken: cfToken, global: {fetch: cfFetch}}`. So `S.sb.auth` throws on this route: **never call `S.sb.auth` directly**; function calls use `fnSession()` and `fnFetch()`, which work on both routes. Renewal: `cfSchedule()` (5 minutes before the end), `cfWake()` (visible, online, focus), `cfToken()` (before use), `cfFetch()` (once on a 401). After a renewal `cfRealtime()` gives Realtime the token and `rtRejoin()` rejoins channels the server closed and reloads the tables. A Cloudflare sign-in that has ended shows `#cfLapse` over the page and keeps everything (never reset state there); someone refused is signed out of the tracker (`cfEnd`). The Microsoft panels show `msRedirectHTML()` until `msRedirectAdded`. The Pages route must behave exactly as before: `tests/web/signon.test.cjs` checks both.

## Rules

- **Never** put secrets in the repo, the page or a commit: no `sb_secret_` key, Anthropic key, Kensho refresh token or private key, Resend key or passwords. The publishable key is the only key the site uses. No real email addresses, team domains, Access audience tags or Worker addresses either: tests make up their own keys and use addresses such as `jane@example.test`.
- **Never weaken a sign-in check to make something work.** The Worker and `signin` each verify the Cloudflare token themselves and fail closed.
- Work on a branch and open a pull request; merging to `main` publishes the site.
- Database changes go in a new numbered migration (`0005_...sql`) that is safe to run once, keeps RLS on, and revokes access from `anon`. Don't edit migrations that have already been run.
- Keep the phone layout working: no sideways scroll at 390px wide.
- Writing style on the page follows the Ascot house style: plain English, sentence case, "n/d" for missing numbers, $M with commas, dates like "5 Nov" (year added when it isn't the current year).

## What only the owner can do

These need the Supabase CLI or SQL editor and the Supabase secret key. Write the code, then give the owner the exact commands:

```bash
supabase functions deploy league --no-verify-jwt
supabase functions deploy valuation --no-verify-jwt
supabase functions deploy digest --no-verify-jwt
supabase functions deploy deal-alert --no-verify-jwt
supabase functions deploy signin --no-verify-jwt
supabase secrets set NAME=value
npx wrangler deploy                 # the Cloudflare Worker (README 4a)
npx wrangler secret put NAME        # a Worker setting; asks for the value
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
npm test -- league       # just the suites whose names contain "league"
```

The **Tests** workflow runs the same on every pull request; don't merge with a red check. If a change is meant to alter something a test checks, update that test in the same pull request, and add a test for new behaviour (copy the nearest `tests/web/*.test.cjs`). Never weaken or delete a check just to get it green.

The repository is public: test data must use made-up people, emails and deal codenames (see `tests/fixtures/`), never real ones.
