// A login with no profile (one whose access was removed, or that was never given a role), on the password route.
// After 0011_permission_hardening.sql the database lets such a login read no profile at all (the stand-in does the
// same: tests/db/mock_conformance.test.mjs checks the two agree). The page must still show its plain message, not an
// error or a blank page, and must not go on to load anything.
const { chromium } = require("playwright"); const fs=require("fs");
const WEB=require("path").join(__dirname,"../../web"); const MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8"); const BASE="http://localhost:8131/";
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };
// After the stand-in loads: take the profile away from its one user ("u1"), and count every table request.
const NOPROFILE=`delete window.__mock.store.profiles.u1;
(function(){ const reads=window.__reads=[]; const make=window.supabase.createClient; window.supabase.createClient=function(){ const c=make.apply(this,arguments), from=c.from; c.from=function(t){ reads.push(t); return from.call(c,t); }; return c; }; })();`;
(async()=>{
  const b=await chromium.launch(); const errs=[];
  async function pg(extra){ const ctx=await b.newContext({viewport:{width:1440,height:900}}); const p=await ctx.newPage(); p.on("pageerror",e=>errs.push(String(e)));
    await p.route("**/*",r=>{const u=r.request().url();
      if(/supabase\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:MOCK+"\n"+extra});
      if(/config\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:'window.DEALDESK_CONFIG={supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k"};'});
      if(u.startsWith(BASE)) return r.fulfill({contentType:"text/html",body:fs.readFileSync(WEB+"/index.html","utf8")}); return r.fulfill({status:404,body:""});});
    await p.addInitScript(()=>{ window.__seed=[["deals","d1",{codename:"Harbor",stage:"LOI"}]]; });
    await p.goto(BASE+"#deals"); await p.waitForTimeout(500); return p; }
  const txt=async (p,sel)=>((await p.textContent(sel).catch(()=>""))||"").replace(/\s+/g," ").trim();

  let p=await pg(NOPROFILE);
  const reads=await p.evaluate(()=>window.__reads.slice());
  ok("the sign-in panel shows the plain message", (await txt(p,".login")).includes("This login has no tracker role yet. Ask the tracker owner to set it up."), await txt(p,".login"));
  ok("and the username and password form, to sign in as someone else", await p.isVisible("#li_user") && await p.isVisible("#li_pw"));
  ok("the page signed the login out", await p.evaluate(()=>window.__mock.signedOut===true));
  ok("it asked for its own profile and nothing else (no deals, notes or settings)", JSON.stringify(reads)==='["profiles"]', reads);
  const shown=await p.innerText("body");
  ok("nothing of the tracker is on screen", !shown.includes("Harbor") && await p.isHidden("#whoDot"), shown.slice(0,300));
  ok("stand-in: a login with no profile reads no profile (as the database after 0011)", await p.evaluate(async()=>{ const {data,error}=await window.supabase.createClient("x","y").from("profiles").select("id"); return !error && data.length===0; }));
  await p.close();

  // The same page with the profile in place signs in as before (the stand-in change touches only the no-profile case).
  p=await pg("");
  ok("with a profile: signed in, the tracker loads and every profile is read", (await txt(p,"body")).includes("Harbor") && await p.evaluate(()=>Object.keys(S.profiles).length===2) && !(await p.isVisible("#li_user")));
  await p.close();
  ok("no page errors", errs.length===0, errs);
  console.log(`${pass} passed, ${fail} failed`); await b.close(); process.exit(fail?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
