// Keeps the backup in step with the rest of the repository, so a later change can't forget it:
//   - every table a migration creates is either backed up or excluded with a reason (COVERAGE in backup-lib.mjs);
//   - every field where the page or a function stores a login's user id is one the restore maps (USER_ID_PLACES and
//     eachUserRef() in restore-lib.mjs). A new field holding an id fails here until the restore learns it.
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { COVERAGE, TABLES, RESTORE_TABLES } from "../../scripts/backup-lib.mjs";
import { USER_ID_PLACES, eachUserRef } from "../../scripts/restore-lib.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("FAIL " + n + "  " + JSON.stringify(x ?? null).slice(0, 800)); } };

// ---- tables
const migDir = join(ROOT, "supabase/migrations");
const sql = readdirSync(migDir).filter((f) => f.endsWith(".sql")).sort().map((f) => readFileSync(join(migDir, f), "utf8").replace(/--[^\n]*/g, "")).join("\n");
const created = new Set();
for (const m of sql.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?("?[\w.%$"]+)/gi)) { const name = m[1].replace(/"/g, "").replace(/^public\./i, ""); if (!name.includes("%")) created.add(name.toLowerCase()); }
for (const m of sql.matchAll(/foreach\s+\w+\s+in\s+array\s+array\[([^\]]*)\][\s\S]*?create\s+table\s+if\s+not\s+exists\s+public\.%1\$I/gi)) for (const t of m[1].matchAll(/'([a-z_]+)'/g)) created.add(t[1]);
ok("the migrations' tables are found (sanity)", ["profiles", "deals", "bankers", "notes", "history", "settings", "kensho_store"].every((t) => created.has(t)), [...created]);
const undeclared = [...created].filter((t) => !(t in COVERAGE));
ok("every table a migration creates is backed up or excluded with a reason in COVERAGE (scripts/backup-lib.mjs)", undeclared.length === 0, `add ${undeclared.join(", ")} to COVERAGE`);
ok("COVERAGE names no table the migrations don't create", Object.keys(COVERAGE).every((t) => created.has(t)), Object.keys(COVERAGE).filter((t) => !created.has(t)));
ok("every entry says why; excluded tables aren't backed up; restored tables are backed up", Object.values(COVERAGE).every((c) => typeof c.why === "string" && c.why.length > 5) && RESTORE_TABLES.every((t) => TABLES.includes(t) && COVERAGE[t].restore === "rows"));

// ---- where a user id is stored
const page = readFileSync(join(ROOT, "web/index.html"), "utf8");
const NOT_STORED = { id: "Realtime presence (who is editing now)", me: "the page's own state for the signed-in login (S.wl, S.ins)", archived_by: "the page's own copy of a trash entry it just made; the database stores it in archives.archived_by, which the restore maps" };
const fromPage = new Set([...page.matchAll(/([A-Za-z_]+)\s*:\s*S\.meId\b/g)].map((m) => m[1]));
const fnDir = join(ROOT, "supabase/functions");
const fnFiles = readdirSync(fnDir, { recursive: true }).filter((f) => String(f).endsWith(".ts")).map((f) => readFileSync(join(fnDir, String(f)), "utf8")).join("\n");
const fromFns = new Set([...fnFiles.matchAll(/([A-Za-z_]+)\s*:\s*caller\.id\b/g)].map((m) => m[1]));
const MAPPED_SCALARS = ["updatedBy", "createdBy", "authorId"];
const unmapped = [...fromPage, ...fromFns].filter((f) => !MAPPED_SCALARS.includes(f) && !(f in NOT_STORED));
ok("every field the page or a function fills with the login's id is mapped by a restore", unmapped.length === 0 && fromPage.has("updatedBy") && fromPage.has("authorId") && fromPage.has("createdBy") && fromFns.has("authorId"), { unmapped, fromPage: [...fromPage], fromFns: [...fromFns] });
const pickers = new Set([...page.matchAll(/name="([a-z]+)" value="\$\{esc\(m\.id\)\}"/g)].map((m) => m[1]));
ok("every list of people the page saves from tick boxes (deal team, watchlist followers) is mapped", JSON.stringify([...pickers].sort()) === '["tm","wlfol"]' && /teamIds:\[\.\.\.document\.querySelectorAll\('#drawerRoot input\[name=tm\]:checked'\)\]/.test(page), [...pickers]);

// eachUserRef really visits each of those places
const seen = [];
const visitAll = (t, row) => eachUserRef(t, row, (id, place) => { seen.push(place); return undefined; });
visitAll("deals", { id: "d", updated_by: "u0", doc: { updatedBy: "u1", createdBy: "u2", teamIds: ["u3"] } });
visitAll("notes", { id: "n", doc: { authorId: "u4" } });
visitAll("settings", { id: "watchlist", doc: { items: [{ fol: ["u5"] }], removed: [{ fol: ["u6"] }], updatedBy: "u7" } });
visitAll("history", { id: 1, changed_by: "u8" });
visitAll("profiles", { id: "u9" });
ok("eachUserRef visits every place", ["deals.updated_by", "deals.doc.updatedBy", "deals.doc.createdBy", "deals.doc.teamIds", "notes.doc.authorId", "settings.watchlist.items.fol", "settings.watchlist.removed.fol", "settings.doc.updatedBy", "history.changed_by", "profiles.id"].every((p) => seen.includes(p)), seen);
const listed = USER_ID_PLACES.map((p) => p.place).join(" | ");
ok("USER_ID_PLACES (the README's list) names every place", ["profiles.id", "updated_by", "history.changed_by", "teamIds", "createdBy", "updatedBy", "authorId", "fol", "lead", "app_metadata"].every((w) => listed.includes(w)), listed);

// The README's table of what the backup includes and leaves out names every table.
const readme = readFileSync(join(ROOT, "README.md"), "utf8"), sec = readme.slice(readme.indexOf("**What the backup includes and leaves out.**"), readme.indexOf("**Where to keep the passphrase"));
ok("README section 10 lists every table in COVERAGE", sec.length > 100 && Object.keys(COVERAGE).every((t) => sec.includes("`" + t + "`")), Object.keys(COVERAGE).filter((t) => !sec.includes("`" + t + "`")));

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
