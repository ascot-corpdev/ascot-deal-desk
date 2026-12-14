// Keeps real email addresses out of the repository. The repository is public, so tests, fixtures, docs and example
// data use made-up people and addresses at reserved domains such as example.test (README, "synthetic data only").
// This suite reads every file git tracks (the site, functions, scripts, migrations, workflows, tests, fixtures and
// the READMEs) and fails on any email address whose domain is not in ALLOWED_DOMAINS below, or that is not listed in
// ALLOWED_ADDRESSES, naming the file and line. It needs no browser and takes well under a second.
//
// What it cannot do: tell a real person's or firm's name from a made-up one. No list or rule can do that reliably,
// so names are left to review: use made-up people (A. Chen, Ann Lee, Jamie Example) and firms (Example Advisory LLC,
// Northwind Capital), and real firm names only where a feature exists to recognise them (the league table's bank
// brands, the firm logo table, the Valuation tab's listed peers).
//
// To allow something new, add one line with a comment saying why. Prefer a reserved domain over an exception.
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log("FAIL " + n + (x === undefined ? "" : "  " + JSON.stringify(x).slice(0, 800))); } };

// A domain is allowed when it is one of these or ends in "." + one of these.
const ALLOWED_DOMAINS = [
  "test", "example", "invalid", "localhost",   // top-level names reserved for testing and documentation (RFC 2606, 6761)
  "local",                                     // local-only names, e.g. the logins' made-up username domain deal-desk.local
  "example.com", "example.net", "example.org", // reserved example domains (RFC 2606)
  "a.supabase.co",                             // the made-up Supabase project the suites use (https://u:p@a.supabase.co)
];
// Single real addresses that must stay, each with its reason. Keep this list short.
const ALLOWED_ADDRESSES = {
  "support.datafeed.mi@spglobal.com": "README, Kensho setup: the data vendor's support mailbox the owner writes to (not a person)",
};

// An address is name, @, then a domain with dots whose last part is letters only: "playwright@1.63.0" and Teams ids ("19:x@thread.v2")
// are not addresses. %40 (an @ inside a link) is read as @.
const ADDRESS = /[A-Za-z0-9._%+'-]+@((?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,})(?![A-Za-z0-9-])/g;
const allowedDomain = (d) => ALLOWED_DOMAINS.some((a) => d === a || d.endsWith("." + a));
function findAddresses(text) {
  const out = [];
  text.split("\n").forEach((line, i) => {
    for (const m of line.replace(/%40/gi, "@").matchAll(ADDRESS)) {
      const address = m[0].replace(/^[.'_%+-]+/, "").toLowerCase(), domain = m[1].toLowerCase();
      if (!allowedDomain(domain) && !(address in ALLOWED_ADDRESSES)) out.push({ line: i + 1, address });
    }
  });
  return out;
}

// ---- the checker itself (sample addresses are written with " AT " so this file passes its own scan)
const at = (t) => t.replace(/ AT /g, "@");
const flagged = (t) => findAddresses(at(t)).map((x) => x.address);
const sample = at('a\nname: "ann.lee AT realfirm.com"');
ok("flags an address at a real-looking domain, with its line", JSON.stringify(findAddresses(sample)) === JSON.stringify([{ line: 2, address: at("ann.lee AT realfirm.com") }]), findAddresses(sample));
const reserved = "jamie AT example.test x AT sub.example.test ceo AT yourco.example corpdev1 AT deal-desk.local A AT Example.TEST b AT example.com c AT x.invalid";
ok("allows reserved domains, in any letter case", flagged(reserved).length === 0, flagged(reserved));
const lookalikes = "a AT example.test.evil b AT notexample.com c AT example.com.au d AT a.supabase.co.uk e AT examplecom";
ok("flags lookalikes of allowed domains", flagged(lookalikes).join() === at("a AT example.test.evil,b AT notexample.com,c AT example.com.au,d AT a.supabase.co.uk"), flagged(lookalikes));
const shapes = "mailto:a AT firm.com?subject=x b AT firm.com,c AT firm.com <d AT firm.com> e%" + "40firm.com X AT FIRM.COM";
ok("flags addresses in mailto links, lists, angle brackets and %40", flagged(shapes).join() === at("a AT firm.com,b AT firm.com,c AT firm.com,d AT firm.com,e AT firm.com,x AT firm.com"), flagged(shapes));
const notAddresses = '"playwright AT 1.63.0" 19:abc AT thread.v2 @media (x) @supabase/supabase-js AT 2.117.2 user AT host';
ok("ignores package versions, Teams chat ids, CSS and scoped packages", flagged(notAddresses).length === 0, flagged(notAddresses));
ok("an allowed address is allowed alone, not its whole domain", flagged("support.datafeed.mi AT spglobal.com someone AT spglobal.com").join() === at("someone AT spglobal.com"), flagged("support.datafeed.mi AT spglobal.com someone AT spglobal.com"));

// ---- every tracked file
let files = [];
// safe.directory: in a container (GitHub's test job) the checkout belongs to another user and git refuses to read it
// ("dubious ownership") unless told this folder is safe; given on the command line, it applies to this one call only.
try { files = execFileSync("git", ["-c", "safe.directory=" + ROOT, "ls-files", "-z"], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).split("\0").filter(Boolean); }
catch (e) { ok("git lists the tracked files (this suite needs a git checkout)", false, String(e.message || e)); }
const found = [], used = new Set();
let scanned = 0;
for (const f of files) {
  let buf; try { buf = readFileSync(join(ROOT, f)); } catch { continue; }   // deleted in the working tree but not yet in git
  if (buf.subarray(0, 8000).includes(0)) continue;                            // binary (images, archives)
  const text = buf.toString("utf8"); scanned++;
  for (const a of Object.keys(ALLOWED_ADDRESSES)) if (text.toLowerCase().includes(a)) used.add(a);
  for (const x of findAddresses(text)) found.push(`${f}:${x.line}  ${x.address}`);
}
ok("reads the repository's files (sanity)", scanned > 50 && files.includes("web/index.html") && files.includes("README.md"), { scanned });
if (found.length) {
  console.log("Email addresses outside the allow-list (use a made-up person at example.test, or add the domain or address,");
  console.log("with a reason, to ALLOWED_DOMAINS or ALLOWED_ADDRESSES in tests/scripts/synthetic_addresses.test.mjs):");
  for (const l of found.slice(0, 50)) console.log("  " + l);
  if (found.length > 50) console.log(`  ... and ${found.length - 50} more`);
}
ok("no tracked file has an email address outside the allow-list", found.length === 0, `${found.length} found, listed above`);
const stale = Object.keys(ALLOWED_ADDRESSES).filter((a) => !used.has(a));
ok("every address in ALLOWED_ADDRESSES is still used (remove the ones that aren't)", stale.length === 0, stale);

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
