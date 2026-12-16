// Year in review and Market deals as tabs of their own: both shown to Corp Dev, Year in review to the CEO too, each
// marked as the current tab on its view; the CEO can't reach Market deals; desktop and phone with no sideways scroll.
// Example data only.
const { chromium } = require("playwright"); const fs=require("fs"), path=require("path");
const WEB=path.join(__dirname,"../../web"); const MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8"); const BASE="http://localhost:8123/";
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };
(async()=>{ const b=await chromium.launch();
  for (const [role,vp] of [["corpdev",{width:1440,height:900}],["corpdev",{width:390,height:844}],["ceo",{width:1440,height:900}],["ceo",{width:390,height:844}]]) {
    const ctx=await b.newContext({viewport:vp}); const p=await ctx.newPage(); const errs=[]; p.on("pageerror",e=>errs.push(String(e)));
    await p.route("**/*",r=>{const u=r.request().url(); if(/supabase\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:MOCK});
      if(/config\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:'window.DEALDESK_CONFIG={supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k"};'});
      if(u.startsWith(BASE)) return r.fulfill({contentType:"text/html",body:fs.readFileSync(WEB+"/index.html","utf8")}); return r.fulfill({status:404,body:""});});
    await p.goto(BASE+"#deals"); await p.waitForTimeout(600);
    if(role==="ceo") await p.evaluate(()=>{ S.session.role="ceo"; route(); });
    const tabs=()=>p.$$eval("nav.tabs a[data-view]:not([hidden])",x=>x.map(a=>a.dataset.view+(a.getAttribute("aria-current")==="page"?"*":"")));
    const tag=role+" "+vp.width+": ";
    await p.evaluate(()=>{ location.hash="#review"; }); await p.waitForTimeout(300);
    const r=await tabs();
    ok(tag+"Year in review is a tab of its own and the current one on its view", r.includes("review*") && !r.some(t=>t!=="review*" && t.endsWith("*")) && S_view(await p.evaluate(()=>S.view))==="review", r);
    ok(tag+(role==="ceo"?"no Market deals tab for the CEO":"Market deals is a tab of its own"), role==="ceo" ? !r.some(t=>t.startsWith("market")) : r.includes("market"), r);
    await p.evaluate(()=>{ location.hash="#market"; }); await p.waitForTimeout(300);
    const m=await tabs(), v=await p.evaluate(()=>S.view);
    ok(tag+(role==="ceo"?"#market takes the CEO to the CEO view":"Market deals is the current tab on its view"), role==="ceo" ? v==="ceo" && m.includes("ceo*") : v==="market" && m.includes("market*") && !m.includes("deals*"), {v,m});
    ok(tag+"no sideways scroll", await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
    ok(tag+"short tab names on a phone", vp.width>500 || await p.$eval("#tabReview",a=>getComputedStyle(a.querySelector(".tp")).display!=="none" && getComputedStyle(a.querySelector(".tx")).display==="none"));
    ok(tag+"no page errors", !errs.length, errs);
    await ctx.close(); }
  console.log(`${pass} passed, ${fail} failed`); await b.close(); process.exit(fail?1:0); })();
function S_view(v){ return v; }
