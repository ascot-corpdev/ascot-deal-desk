// scripts/pages-config.mjs: the web/config.js the publish job writes for the GitHub Pages copy. The same checks and
// messages the workflow always had (both variables needed, never a secret key), the same keys as before, and the
// commit and date the page shows as its version. Called as a function; the file in web/ is never touched here.
import { readFileSync } from "node:fs";
import { pagesConfig, configScript, PAGE_KEYS } from "../../scripts/pages-config.mjs";

let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("FAIL " + n + "  " + JSON.stringify(x ?? null).slice(0, 800)); } };
const SB = "https://made-up-ref.supabase.co", SHA = "0123456789abcdef0123456789abcdef01234567";
const NOW = () => new Date("2026-12-13T09:30:00Z");
const run = (src) => { const w = {}; new Function("window", src)(w); return w.DEALDESK_CONFIG; };

let r = pagesConfig({ SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x" }, NOW);
ok("no SUPABASE_URL: refused, says which variables to add and where", !r.config && r.error.includes("Add repository variables SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY") && r.error.includes("Settings > Secrets and variables > Actions > Variables"), r);
r = pagesConfig({ SUPABASE_URL: SB }, NOW);
ok("no key: refused", !r.config && !!r.error, r);
r = pagesConfig({ SUPABASE_URL: SB, SUPABASE_PUBLISHABLE_KEY: "sb_secret_made_up" }, NOW);
ok("a secret key: refused, and never written", !r.config && r.error.includes("holds a secret key") && !r.error.includes("sb_secret_made_up"), r);

// The same rule as the Worker (worker/index.js, isSecretKey): trimmed first; sb_secret_ in any case; a legacy JWT
// whose role is service_role. Both are fed the same keys and must agree on each.
const { isSecretKey } = await import("../../worker/index.js");
const b64u = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const legacyService = "eyJhbGciOiJIUzI1NiJ9." + b64u({ role: "service_role", iss: "supabase" }) + ".c2ln", legacyAnon = "eyJhbGciOiJIUzI1NiJ9." + b64u({ role: "anon", iss: "supabase" }) + ".c2ln";
const KEYS = [["sb_secret_made_up", true], [" sb_secret_made_up", true], ["\tsb_secret_made_up \n", true], ["SB_SECRET_made_up", true], [legacyService, true], [" " + legacyService + " ", true], ["made_up_service_role_key", true],
  ["sb_publishable_made_up", false], [legacyAnon, false], ["not.a.jwt", false], ["sb_secretless", false]];
for (const [k, secret] of KEYS) {
  const p = pagesConfig({ SUPABASE_URL: SB, SUPABASE_PUBLISHABLE_KEY: k }, NOW);
  ok(`${JSON.stringify(k.slice(0, 22))}: ${secret ? "refused as a secret key" : "accepted"}, as the Worker decides`, isSecretKey(k) === secret && (secret ? !p.config && /holds a secret key/.test(p.error) : !!p.config), { worker: isSecretKey(k), pages: p });
}
ok("pages-config uses the Worker's own isSecretKey (one rule, not two)", /import \{ isSecretKey \} from "\.\.\/worker\/index\.js"/.test(readFileSync(new URL("../../scripts/pages-config.mjs", import.meta.url), "utf8")));

r = pagesConfig({ SUPABASE_URL: ` ${SB}/rest/v1/ `, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x", USERNAME_DOMAIN: "logins.example.test", TEAMS_CHAT_NAME: " Made-up chat ", BUILD_SHA: SHA.toUpperCase() }, NOW);
ok("the keys, in the order the Worker writes them, then build", JSON.stringify(Object.keys(r.config)) === JSON.stringify([...PAGE_KEYS, "build"]), Object.keys(r.config));
ok("values trimmed as before: the project's own address, the chat name", r.config.supabaseUrl === SB && r.config.teamsChatName === "Made-up chat" && r.config.usernameDomain === "logins.example.test" && r.config.copilotClientId === "");
ok("build: the GitHub Pages copy, the tested commit (lower case) and when it was built", JSON.stringify(r.config.build) === JSON.stringify({ host: "github-pages", commit: SHA, date: "2026-12-13T09:30:00.000Z" }), r.config.build);
ok("the legacy SUPABASE_ANON_KEY still works", pagesConfig({ SUPABASE_URL: SB, SUPABASE_ANON_KEY: "sb_publishable_old" }, NOW).config.supabaseAnonKey === "sb_publishable_old");
ok("username domain defaults as before", pagesConfig({ SUPABASE_URL: SB, SUPABASE_PUBLISHABLE_KEY: "k" }, NOW).config.usernameDomain === "deal-desk.local");
for (const bad of ["", "main", "abc1234", SHA + "0", "$(x)"]) ok(`build commit ${JSON.stringify(bad)} isn't a full id: left blank (the page then says the version is unknown)`, pagesConfig({ SUPABASE_URL: SB, SUPABASE_PUBLISHABLE_KEY: "k", BUILD_SHA: bad }, NOW).config.build.commit === "");
ok("BUILD_DATE, when given, is used", pagesConfig({ SUPABASE_URL: SB, SUPABASE_PUBLISHABLE_KEY: "k", BUILD_DATE: "2026-12-01T00:00:00Z" }, NOW).config.build.date === "2026-12-01T00:00:00.000Z");
ok("a BUILD_DATE that isn't a date leaves the date blank", pagesConfig({ SUPABASE_URL: SB, SUPABASE_PUBLISHABLE_KEY: "k", BUILD_DATE: "soon" }, NOW).config.build.date === "");
const src = configScript(r.config);
ok("config.js: one assignment the page reads back exactly", src.startsWith("window.DEALDESK_CONFIG = ") && src.endsWith(";\n") && JSON.stringify(run(src)) === JSON.stringify(r.config));
const hostile = configScript(pagesConfig({ SUPABASE_URL: SB, SUPABASE_PUBLISHABLE_KEY: 'k"};alert(1);//', TEAMS_CHAT_NAME: "</script>x" }, NOW).config);
ok("config.js: a value can't break out of its string", run(hostile).supabaseAnonKey === 'k"};alert(1);//' && run(hostile).teamsChatName === "</script>x");

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
