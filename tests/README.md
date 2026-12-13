# Tests

About 1,880 checks across the site, the Supabase functions and the Cloudflare Worker. They run on every pull request (GitHub > Actions > **Tests**); a red check means something broke, and the run's **test-output** download has screenshots from the failing suite.

## Run them yourself

```bash
npm install
npx playwright install chromium
npm test
```

`npm test -- league qa` runs only the suites whose file names contain those words. The function suites (`functions/*.ts`) need [Deno](https://deno.com) and are skipped without it (set `DENO_BIN` to its path if it isn't on your `PATH`).

## What's here

| Path | What it covers |
| --- | --- |
| `web/*.test.cjs` | The site (`web/index.html`) in Chromium, against an in-memory stand-in for Supabase (`web/mock-supabase.js`). Nothing touches the live database, Kensho or Microsoft. |
| `web/concurrency.test.cjs` | Two people editing the same record: field-level saves, the conflict panel, deleted-while-open, presence. |
| `web/qa.test.cjs` | CEO questions, Add to calendar files, the board pack's per-deal slides (and that it has no peers slide). |
| `functions/kensho_test.ts` | The Kensho code the valuation and league functions share (`supabase/functions/comps/`): sign-in with a refresh token or key pair, retries, ticker lookup, saving to `kensho_store`, the statement helpers on W. R. Berkley's reported figures, and both functions' CORS handling. |
| `web/benchlink.test.cjs` | The Performance Benchmarking link that replaced the Comps tab: the Site links drawer (good and bad addresses), the tab link and CEO view line, old `#comps` addresses, the AGL financials link, the league table keeping its companies, and the CEO view without What changed or Outcomes; desktop and phone. |
| `web/saved.test.cjs` | Saved Kensho results (`kensho_store`), through the league table: open from the last fetch, Refresh, out-of-date and unsaved notes. |
| `functions/digest_test.ts` | The weekly email digest. |
| `functions/dealalert_test.ts` | The opportunity alert function: the exact email for a full deal (the HTML part is kept in `fixtures/dealalert_full.html`; set `DEALALERT_UPDATE=1` to accept a deliberate design change), every combination of empty lines, hostile values, recipients, limits, Resend errors, logins. Also loads the page's copy of the email builder from `web/index.html` and checks it builds exactly the same email, byte for byte, for the same deals (change both builders together), and checks the version for pasting. |
| `web/dealalert.test.cjs` | The alert fields, recipients list, prompt and preview panel on the page, and sending through the site when it's set up; saves screenshots of the email at 600 and 360 pixels wide. |
| `web/dealalert_outlook.test.cjs` | Sending the alert from your own email app with no function: the panel with no function, with one but no Resend, and with both; the preview built in the browser; Copy formatted email (read back from the clipboard), clipboard refused, the `mailto:` link, Copy recipients, the plain-text link, Mark as sent; example data, the CEO login, phone widths. |
| `web/insights.test.cjs` | Pipeline insights, with the clock fixed and a made-up tracker whose figures are worked by hand: the funnel, time in stage, where deals come from, why they were dropped, banker firms and years for every period and the Add and Acquire filters; history over more than one read, no history table, an empty history, an empty tracker, example data, an old row without dates, someone else's edit arriving live, the lists behind each count, Copy as text (and refused), the CEO login, phone width; nothing written, stored or requested (screenshots `insights-*.png`). |
| `web/pastedeal.test.cjs` | Paste a deal on the new deal form, with made-up blocks only (`fixtures/paste-deal.txt` is the example): tab, colon, Markdown and two-space rows; labels; every number form, "no value" wording, choice (matched, unmatched, suggested, clicked) and date form, the ambiguous date; long text and list lines; remarks and Key stats; unrecognised rows; hostile text; a second paste; nothing requested, stored or logged; Corp Dev only; example data; the save and the alert prompt; desktop and phone (screenshots `pastedeal-*.png`). |
| `web/tidy.test.cjs` | Tidy up on the Deals tab: every check and its wording, groups, folding, Show all, each line opening the right field, dismiss and bring back (one settings row, hashes only), a dismissed line coming back when its values change, two people dismissing at once, pruning, the 500 cap, 400 deals; "Looks like" on the new deal form (typed and pasted, true and false matches, the new-tab link, never blocking a save); example data, a clean tracker, the CEO (no button, CEO view unchanged from `main`), phone widths (screenshots `tidy-*.png`). |
| `functions/valuation_test.ts` | The valuation function: book and tangible book, consensus estimates, exchange rates, P/TBV history, and its handling of Kensho and Frankfurter answers. |
| `web/workstreams.test.cjs` | Diligence workstreams on a deal: the standard list, add, edit, reorder, remove, the late mark, a row without a name, saving only what changed, old deals and odd stored values, the history in words, two people editing (different fields, the same list: keep theirs, use mine), the CEO read only, example data, an empty tracker, 300 deals, the Deals table and CEO view line (and nowhere else), the board pack's table and one-line fallback, Paste a deal, nothing in the CSV or Copilot brief, nothing sent anywhere; desktop and phone (screenshots `workstreams-*.png`). |
| `web/compare.test.cjs` | Compare deals side by side: the tick and the bar on the Deals table and the CEO view (a fifth pick refused, Clear, the keyboard), the comparison at `#compare/...` (every row against the page's own formats, n/d, highest and lowest, the bars, More, Differences only, opening and removing a deal, one left), addresses with deleted or too many deals, the key dates hook, Copy as table (read back from the clipboard), the slide, the CEO login, example data, an empty tracker, old deals, someone else saving or deleting, 300 deals, phone widths, nothing stored or sent (screenshots `compare-*.png`). |
| `web/valuation.test.cjs` | The Valuation tab's exhibits, settings and slides, and that Ascot's figures never leave the browser tab. |
| `worker/signon.test.mjs` | The Cloudflare Worker (`worker/index.js`) under Node, with Access keys made in the test: every way a request is refused (no token, expired, not yet valid, another application such as the lookup site, another team, wrong algorithm, bad signature, unknown key and the refetch after rotation, keys unreachable, settings missing), `/config.js` exactly (every key the Pages workflow writes plus the flag; secret keys refused), `/auth/session` passing on only the token and only for the site's own origin (a cross-site POST is refused), `config.js` under encoded spellings never served from the uploaded files, `/auth/signout`, `/auth/back`, and the security headers. |
| `functions/signin_test.ts` | The `signin` function: the token checks again, the two role lists (Corp Dev, CEO, both refused, neither refused and its access removed, then restored), non-ASCII addresses, logins held under `cf-` addresses no mailbox receives (none at the token's address), never taking over an existing login, two first sign-ins at once, the role moving up and down, links to existing logins (same id and name; missing; wrong role; twice; one login from two addresses; a second address later), the profile row as the logins script writes it, the answer's shape, the log (no address or token), the rate limit, and the real Supabase calls against a stand-in. |
| `web/signon.test.cjs` | Cloudflare sign-on on the page: no password form, the session and profile from `/auth/session`, the CEO read only, renewal before expiry and after sleep with an open edited drawer, Realtime re-authorised and rejoined, Cloudflare's sign-in ending (and Sign in again, with the Worker's own `/auth/back` page), no token in `localStorage` or `sessionStorage`, the refused message, sign out, the Microsoft panels at an unlisted address, desktop and phone; then the real supabase-js 2.117.2 against a stand-in for Supabase's HTTP and Realtime socket, under the Worker's Content-Security-Policy. Also checks the Pages route is unchanged. |
| `scripts/signon_logins.test.mjs` | `npm run logins -- retire-passwords` and `unlink`, with and without `--apply`, against a stand-in for Supabase. |
| `fixtures/` | Test data. **Every person, email and deal codename in it is made up**; firm names are real (the import tests check firm matching and logos). |
| `out/` | Screenshots, board packs and calendar files from the last run. Not committed. |

## Rules for test data

The repository is public. Never put real people, real email addresses, deal codenames, targets or financials in a test. Use made-up names like the ones in `fixtures/`.

## Adding a test

Copy the nearest suite in `web/`, keep its `ok(name, condition, detail)` checks, and end with `console.log(`${pass} passed, ${fail} failed`)` and a non-zero exit code on failure; `run.mjs` picks up any `*.test.cjs` file. When a change is meant to alter behaviour that a test checks, update the test in the same pull request.
