// scripts/logins.mjs retire-passwords: the owner's last step of the move to Cloudflare sign-on. It lists the logins the
// signin function marked as signed in through Cloudflare and, only with --apply, gives each a password nobody knows;
// logins not yet signed in through Cloudflare are listed and left alone. Against a stand-in for Supabase on this
// machine only (no live call); every name and address is made up.
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { spawn } from "node:child_process";

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, "../../scripts/logins.mjs");
let pass = 0, fail = 0;
const ok = (name, cond, detail) => { if (cond) pass++; else { fail++; console.log("FAIL " + name, JSON.stringify(detail)); } };

const users = new Map(), profiles = new Map(), log = [];
const add = (id, email, username, name, role, marked) => {
  const meta = marked === true ? { provider: "email", dealdesk_signon: "cloudflare", dealdesk_email: "person." + username + "@example.test", dealdesk_signon_first: "2026-12-11T12:00:00.000Z" }
    : marked === "half" ? { provider: "email", dealdesk_signon: "cloudflare" } : { provider: "email" };
  users.set(id, { id, email, password: "known-" + id, app_metadata: meta });
  profiles.set(id, { id, username, display_name: name, role, created_at: "2026-11-01T12:00:00Z" });
};
function reset() {
  users.clear(); profiles.clear(); log.length = 0;
  add("00000000-0000-4000-8000-000000000001", "ceo@deal-desk.local", "ceo", "CEO", "ceo", false);
  add("00000000-0000-4000-8000-000000000002", "corpdev1@deal-desk.local", "corpdev1", "Corp Dev 1", "corpdev", true);    // linked, signed in through Cloudflare
  add("00000000-0000-4000-8000-000000000003", "corpdev2@deal-desk.local", "corpdev2", "Corp Dev 2", "corpdev", false);
  add("00000000-0000-4000-8000-000000000004", "cf-0a1b@deal-desk.local", "jane", "Jane", "corpdev", true);                // made at a Cloudflare sign-in
  add("00000000-0000-4000-8000-000000000005", "corpdev3@deal-desk.local", "corpdev3", "Corp Dev 3", "corpdev", "half");   // a mark without a recorded address
}
const server = createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => { raw += c; });
  req.on("end", () => {
    const url = new URL(req.url, "http://x"), body = raw ? JSON.parse(raw) : null;
    log.push({ method: req.method, path: url.pathname, body });
    const send = (status, doc) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(doc)); };
    const view = (u) => ({ id: u.id, email: u.email, aud: "authenticated", role: "authenticated", app_metadata: u.app_metadata, user_metadata: {}, created_at: "2026-11-01T12:00:00Z" });
    if (url.pathname === "/auth/v1/admin/users" && req.method === "GET") {
      const page = +url.searchParams.get("page") || 1, per = +url.searchParams.get("per_page") || 50;
      return send(200, { users: [...users.values()].slice((page - 1) * per, page * per).map(view), aud: "authenticated" });
    }
    const one = url.pathname.match(/^\/auth\/v1\/admin\/users\/([0-9a-f-]+)$/);
    if (one && req.method === "GET") return users.has(one[1]) ? send(200, view(users.get(one[1]))) : send(404, { msg: "User not found" });
    if (one && req.method === "PUT") { const u = users.get(one[1]); if (body.password) u.password = body.password; for (const [k, v] of Object.entries(body.app_metadata || {})) { if (v === null) delete u.app_metadata[k]; else u.app_metadata[k] = v; } return send(200, view(u)); }
    if (url.pathname === "/rest/v1/profiles" && req.method === "GET") {
      const want = (url.searchParams.get("username") || "").replace(/^eq\./, "");
      const rows = [...profiles.values()].filter((p) => !want || p.username === want);
      const single = (req.headers.accept || "").includes("vnd.pgrst.object");
      return single ? (rows.length ? send(200, rows[0]) : send(406, { code: "PGRST116", details: "0 rows", message: "no rows" })) : send(200, rows);
    }
    send(404, { message: "no stand-in for " + req.method + " " + url.pathname });
  });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;
const run = (args) => new Promise((resolve) => {
  const child = spawn(process.execPath, [script, ...args], { env: { PATH: process.env.PATH, SUPABASE_URL: base, SUPABASE_SECRET_KEY: "made-up-secret-key" } });
  let out = "";
  child.stdout.on("data", (d) => { out += d; }); child.stderr.on("data", (d) => { out += d; });
  child.on("close", (status) => resolve({ status, out }));
});

reset();
const dry = await run(["retire-passwords"]);
ok("retire-passwords: lists the logins that signed in through Cloudflare, by username and name", dry.status === 0 && /Signed in through Cloudflare \(2\): password sign-in will be removed/.test(dry.out) && /corpdev1/.test(dry.out) && /Corp Dev 1/.test(dry.out) && /jane/.test(dry.out), dry.out);
ok("retire-passwords: lists the logins still on passwords, left as they are (a mark without a recorded address doesn't count)", /Not signed in through Cloudflare yet \(3\): left as they are/.test(dry.out) && /corpdev3/.test(dry.out) && /corpdev2/.test(dry.out) && /\bceo\b/.test(dry.out), dry.out);
ok("retire-passwords without --apply changes nothing", /Nothing changed\. Run again with --apply/.test(dry.out) && !log.some((l) => l.method !== "GET") && [...users.values()].every((u) => u.password === "known-" + u.id));
ok("retire-passwords never prints an address", !/@/.test(dry.out), dry.out);

log.length = 0;
const real = await run(["retire-passwords", "--apply"]);
const puts = log.filter((l) => l.method === "PUT");
ok("--apply: a new long random password for exactly the logins that signed in through Cloudflare", real.status === 0 && puts.length === 2 && puts.map((l) => l.path.slice(-1)).sort().join() === "2,4" && puts.every((l) => Object.keys(l.body).join() === "password" && l.body.password.length >= 60), puts);
ok("--apply: their old passwords no longer work, the others' do", users.get("00000000-0000-4000-8000-000000000002").password !== "known-00000000-0000-4000-8000-000000000002" && users.get("00000000-0000-4000-8000-000000000003").password === "known-00000000-0000-4000-8000-000000000003" && users.get("00000000-0000-4000-8000-000000000001").password === "known-00000000-0000-4000-8000-000000000001");
ok("--apply: no login, profile or role is removed or changed", users.size === 5 && profiles.size === 5 && !log.some((l) => l.method === "DELETE" || l.method === "PATCH" || l.method === "POST"));
ok("--apply: says what was done and how to end password sessions still open", /Done: a new password nobody knows for 2 logins/.test(real.out) && /delete from auth\.sessions;/.test(real.out), real.out);
ok("--apply never prints a password or an address", !puts.some((l) => real.out.includes(l.body.password)) && !/@/.test(real.out));

users.forEach((u) => { u.app_metadata = { provider: "email" }; }); log.length = 0;
const none = await run(["retire-passwords", "--apply"]);
ok("nobody has signed in through Cloudflare yet: nothing to retire, nothing changed", none.status === 0 && /No login has signed in through Cloudflare yet/.test(none.out) && !log.some((l) => l.method === "PUT"), none.out);

// unlink: show, then clear, the Cloudflare address a linked login is tied to
reset();
const u1 = await run(["unlink", "corpdev1"]);
ok("unlink without --apply: says which address the login is tied to, changes nothing", u1.status === 0 && u1.out.includes("person.corpdev1@example.test") && /Nothing changed/.test(u1.out) && !log.some((l) => l.method === "PUT") && users.get("00000000-0000-4000-8000-000000000002").app_metadata.dealdesk_email === "person.corpdev1@example.test", u1.out);
const u2 = await run(["unlink", "corpdev1", "--apply"]);
const put = log.find((l) => l.method === "PUT");
ok("unlink --apply: clears only the link (address, mark, date) and nothing else", u2.status === 0 && /Cleared/.test(u2.out) && JSON.stringify(put.body) === JSON.stringify({ app_metadata: { dealdesk_email: null, dealdesk_signon: null, dealdesk_signon_first: null } }) && JSON.stringify(users.get("00000000-0000-4000-8000-000000000002").app_metadata) === '{"provider":"email"}' && users.get("00000000-0000-4000-8000-000000000002").password === "known-00000000-0000-4000-8000-000000000002", { out: u2.out, put });
const u3 = await run(["unlink", "corpdev2"]);
ok("unlink of a login with no Cloudflare address: nothing to clear", u3.status === 0 && /isn't tied to a Cloudflare address/.test(u3.out));
ok("unlink of an unknown login: an error", (await run(["unlink", "nobody"])).status === 1);

server.close();
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
