// The encrypted backup file: every backup made so far must keep opening, and a wrong passphrase or a damaged file
// must fail with one plain sentence. tests/fixtures/backup-format-v1.json was written by the first version of
// encrypt() from made-up data (tests/scripts/synthetic-project.mjs) with the throwaway passphrase below; never
// regenerate it: it stands for the backups people already have.
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { encrypt, decrypt, looksWhole } from "../../scripts/backup-lib.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("FAIL " + n + "  " + JSON.stringify(x ?? null).slice(0, 600)); } };
const FIXTURE_PASS = "throwaway fixture passphrase";
const text = readFileSync(join(ROOT, "tests/fixtures/backup-format-v1.json"), "utf8"), f = JSON.parse(text);
const WRONG = "Wrong passphrase, or the file has been changed.";
const attempt = (t, p = FIXTURE_PASS) => { const s = Date.now(); try { decrypt(t, p); return { msg: null, ms: Date.now() - s }; } catch (e) { return { msg: e.message, ms: Date.now() - s }; } };
const plain = (m) => typeof m === "string" && /^[A-Z][^\n]*\.$/.test(m) && !/TypeError|error:|undefined|Buffer|scrypt|ERR_/i.test(m);

// ---- the first format still opens, with everything in it
const b = decrypt(text, FIXTURE_PASS);
ok("the pinned first-format backup opens", b.project === "https://made-up-source-ref.supabase.co" && b.createdAt === "2026-12-12T18:00:00.000Z");
ok("... with every table and row", JSON.stringify(Object.keys(b.tables)) === '["profiles","deals","bankers","notes","history","settings"]' && b.tables.deals.length === 3 && b.tables.notes.length === 5 && b.tables.history.length === 4 && b.tables.settings.length === 4 && b.counts.deals === 3);
ok("... including the user ids a restore maps", b.tables.deals[0].doc.teamIds.length === 2 && b.tables.notes[1].doc.authorId === b.tables.profiles[0].id);
ok("today's files have the same outer format (so the first-format reader is today's reader)", JSON.stringify(Object.keys(JSON.parse(encrypt({ tables: {} }, "x".repeat(12))))) === JSON.stringify(Object.keys(f)) && f.v === 1 && f.kdf === "scrypt" && f.N === 131072 && f.r === 8 && f.p === 1);
ok("looksWhole: the fixture is whole", looksWhole(text));

// ---- wrong passphrase and damaged files: one plain sentence, quickly, nothing opened
ok("wrong passphrase", attempt(text, "not the passphrase at all").msg === WRONG);
ok("empty passphrase", attempt(text, "").msg === WRONG);
const flip = (s) => (s[0] === "A" ? "B" : "A") + s.slice(1);
for (const k of ["data", "tag", "iv", "salt"]) ok(`a changed ${k}`, attempt(JSON.stringify({ ...f, [k]: flip(f[k]) })).msg === WRONG, attempt(JSON.stringify({ ...f, [k]: flip(f[k]) })).msg);
const shortData = JSON.stringify({ ...f, data: f.data.slice(0, Math.floor(f.data.length / 2) & ~3) });
ok("data cut short inside a whole-looking file", attempt(shortData).msg === WRONG);
const DAMAGED = /^This backup file is damaged or incomplete/;
for (const frac of [0.02, 0.5, 0.99]) { const r = attempt(text.slice(0, Math.floor(text.length * frac))); ok(`cut short at ${Math.round(frac * 100)}%`, DAMAGED.test(r.msg) && plain(r.msg), r.msg); }
ok("cut short by the last character", DAMAGED.test(attempt(text.trimEnd().slice(0, -1)).msg));
for (const k of ["salt", "iv", "tag", "data", "N", "kdf"]) { const g = { ...f }; delete g[k]; const r = attempt(JSON.stringify(g)); ok(`missing ${k}`, DAMAGED.test(r.msg) && plain(r.msg), r.msg); }
for (const [k, v] of [["N", 2 ** 30], ["N", 1000], ["r", 1e6], ["p", 64], ["salt", "not base64!"], ["iv", f.salt], ["data", ""], ["tag", 5]]) {
  const r = attempt(JSON.stringify({ ...f, [k]: v }));
  ok(`a changed setting (${k} = ${String(v).slice(0, 12)}): plain, and no huge memory use`, DAMAGED.test(r.msg) && plain(r.msg) && r.ms < 3000, r);
}
ok("empty file", attempt("").msg === "This file is empty: it isn't a deal desk backup.");
ok("not JSON", attempt("hello").msg === "This isn't a deal desk backup file.");
ok("some other JSON", attempt('{"format":"something else","v":1}').msg === "This isn't a deal desk backup file.");
ok("a newer file format", attempt(JSON.stringify({ ...f, v: 2 })).msg === "This isn't a deal desk backup file (or it's from a newer version).");
ok("looksWhole: a cut-short file is not whole", !looksWhole(text.slice(0, -40)) && !looksWhole(""));
// a key setting this tool can't open (N above 2^17 needs more memory than it allows): one plain sentence, not Node's
for (const n of [2 ** 18, 2 ** 19, 2 ** 20]) { const r = attempt(JSON.stringify({ ...f, N: n })); ok(`a key setting too large to open (N = 2^${Math.log2(n)}): one plain sentence`, plain(r.msg) && /needs more memory to open than this tool allows/.test(r.msg), r.msg); }
const notTables = encrypt({ hello: 1 }, FIXTURE_PASS);
ok("opens, but isn't deal desk tables", attempt(notTables).msg === "This file opened, but it doesn't hold deal desk tables.");

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
