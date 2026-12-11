# Tests

About 1,300 checks across the site and the Supabase functions. They run on every pull request (GitHub > Actions > **Tests**); a red check means something broke, and the run's **test-output** download has screenshots from the failing suite.

## Run them yourself

```bash
npm install
npx playwright install chromium
npm test
```

`npm test -- comps qa` runs only the suites whose file names contain those words. The two function suites need [Deno](https://deno.com) and are skipped without it.

## What's here

| Path | What it covers |
| --- | --- |
| `web/*.test.cjs` | The site (`web/index.html`) in Chromium, against an in-memory stand-in for Supabase (`web/mock-supabase.js`). Nothing touches the live database, Kensho or Microsoft. |
| `web/concurrency.test.cjs` | Two people editing the same record: field-level saves, the conflict panel, deleted-while-open, presence. |
| `web/qa.test.cjs` | CEO questions, Add to calendar files, the board pack's per-deal slides. |
| `functions/comps_test.ts` | The comps function's maths on W. R. Berkley's reported figures, and its handling of Kensho answers and errors. |
| `functions/digest_test.ts` | The weekly email digest. |
| `functions/dealalert_test.ts` | The opportunity alert function: the exact email for a full deal (the HTML part is kept in `fixtures/dealalert_full.html`; set `DEALALERT_UPDATE=1` to accept a deliberate design change), every combination of empty lines, hostile values, recipients, limits, Resend errors, logins. Also loads the page's copy of the email builder from `web/index.html` and checks it builds exactly the same email, byte for byte, for the same deals (change both builders together), and checks the version for pasting. |
| `web/dealalert.test.cjs` | The alert fields, recipients list, prompt and preview panel on the page, and sending through the site when it's set up; saves screenshots of the email at 600 and 360 pixels wide. |
| `web/dealalert_outlook.test.cjs` | Sending the alert from your own email app with no function: the panel with no function, with one but no Resend, and with both; the preview built in the browser; Copy formatted email (read back from the clipboard), clipboard refused, the `mailto:` link, Copy recipients, the plain-text link, Mark as sent; example data, the CEO login, phone widths. |
| `functions/valuation_test.ts` | The valuation function: book and tangible book, consensus estimates, exchange rates, P/TBV history, and its handling of Kensho and Frankfurter answers. |
| `web/valuation.test.cjs` | The Valuation tab's exhibits, settings and slides, and that Ascot's figures never leave the browser tab. |
| `fixtures/` | Test data. **Every person, email and deal codename in it is made up**; firm names are real (the import tests check firm matching and logos). |
| `out/` | Screenshots, board packs and calendar files from the last run. Not committed. |

## Rules for test data

The repository is public. Never put real people, real email addresses, deal codenames, targets or financials in a test. Use made-up names like the ones in `fixtures/`.

## Adding a test

Copy the nearest suite in `web/`, keep its `ok(name, condition, detail)` checks, and end with `console.log(`${pass} passed, ${fail} failed`)` and a non-zero exit code on failure; `run.mjs` picks up any `*.test.cjs` file. When a change is meant to alter behaviour that a test checks, update the test in the same pull request.
