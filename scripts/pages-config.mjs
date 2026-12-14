#!/usr/bin/env node
// Writes web/config.js for the GitHub Pages copy, from the repository variables the Tests workflow passes in
// (.github/workflows/tests.yml, publish job), plus which commit is published and when, so the page can show
// "Version abc1234, built 13 Dec 2026" in the account menu. The Cloudflare Worker writes the same keys itself
// (worker/index.js, pageSettings), so the two copies stay alike; tests/worker/signon.test.mjs checks they do.
//
//   SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY (or the legacy SUPABASE_ANON_KEY): required; never a secret key (the
//   Worker's isSecretKey decides, so both copies refuse the same keys)
//   USERNAME_DOMAIN, COPILOT_CLIENT_ID, COPILOT_TENANT_ID, TEAMS_CHAT_ID, TEAMS_CHAT_NAME, MS_CLIENT_ID, MS_TENANT_ID
//   BUILD_SHA   the full commit id the tests passed; BUILD_DATE an ISO time (defaults to now)
import { writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
// One rule for what counts as a secret key, the Worker's (trimmed; sb_secret_ in any case; a legacy JWT whose role is
// service_role): worker/index.js is a plain module with no dependencies, so it can be imported here as it is.
import { isSecretKey } from "../worker/index.js";

/** The page's settings keys, in the order both hosts write them (the Worker adds signOn and msRedirectAdded). */
export const PAGE_KEYS = ["supabaseUrl", "supabaseAnonKey", "usernameDomain", "copilotClientId", "copilotTenantId", "teamsChatId", "teamsChatName", "msClientId", "msTenantId"];

/** {config} or {error}: the same checks and messages the workflow has always had. */
export function pagesConfig(env, now = () => new Date()) {
  const url = String(env.SUPABASE_URL || "").trim(), key = String(env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY || "").trim();
  if (!url || !key) return { error: "Add repository variables SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY (Settings > Secrets and variables > Actions > Variables)." };
  if (isSecretKey(key)) return { error: "SUPABASE_PUBLISHABLE_KEY holds a secret key (sb_secret_..., or a legacy service_role key). Use the publishable key (sb_publishable_...) and delete this variable's value." };
  const t = (v) => String(v || "").trim();
  const sha = t(env.BUILD_SHA).toLowerCase();
  const when = new Date(t(env.BUILD_DATE) || now());
  return { config: {
    supabaseUrl: url.replace(/\/+$/, "").replace(/\/(rest|auth)\/v1$/, ""),
    supabaseAnonKey: key,
    usernameDomain: env.USERNAME_DOMAIN || "deal-desk.local",
    copilotClientId: t(env.COPILOT_CLIENT_ID),
    copilotTenantId: t(env.COPILOT_TENANT_ID),
    teamsChatId: t(env.TEAMS_CHAT_ID),
    teamsChatName: t(env.TEAMS_CHAT_NAME),
    msClientId: t(env.MS_CLIENT_ID),
    msTenantId: t(env.MS_TENANT_ID),
    build: { host: "github-pages", commit: /^[0-9a-f]{40}$/.test(sha) ? sha : "", date: isNaN(when) ? "" : when.toISOString() },
  } };
}

export const configScript = (config) => "window.DEALDESK_CONFIG = " + JSON.stringify(config, null, 2) + ";\n";

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const r = pagesConfig(process.env);
  if (r.error) { console.log("::error::" + r.error); process.exit(1); }
  writeFileSync(join(dirname(fileURLToPath(import.meta.url)), "../web/config.js"), configScript(r.config));
  console.log(`Wrote web/config.js for ${r.config.build.commit.slice(0, 7) || "an unknown commit"}, built ${r.config.build.date}.`);
}
