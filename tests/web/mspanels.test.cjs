// The Microsoft panels are switched off for now (MS_PANELS in web/index.html): the page as published shows no Ask
// Copilot button or panel, no Draft with Copilot, no Teams link or card, and asks nothing of Microsoft, even when
// config.js holds every Microsoft setting. copilot, teamsbtn, mail and signon suites cover the panels switched on.
const OUTDIR=require("path").join(__dirname,"../out"); require("fs").mkdirSync(OUTDIR,{recursive:true});
const { chromium } = require("playwright"); const fs=require("fs");
const WEB=require("path").join(__dirname,"../../web"); const MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8"); const BASE="http://localhost:8123/";
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };
const now=Date.now();
const seed=[
  ["deals","d1",{codename:"Harbor",target:"Calloway Insurance Co",stage:"LOI",type:"Acquisition",ev:100,lead:"A. Chen",bankerIds:["b1"],updatedAt:now}],
  ["bankers","b1",{name:"Ann Lee",firm:"Northwind Advisors",email:"ann.lee@example.test",relationship:"Strong",lastContact:"2026-10-01",updatedAt:now}],
  ["notes","n1",{kind:"Call",text:"Pricing firm",bankerId:"b1",createdAt:now}]];
// every Microsoft setting present, as on a site that had the panels set up
const MS={copilotClientId:"00000000-0000-4000-8000-00000000000a", copilotTenantId:"00000000-0000-4000-8000-00000000000b", msClientId:"00000000-0000-4000-8000-00000000000c",
  msTenantId:"00000000-0000-4000-8000-00000000000b", teamsChatId:"19:made-up@thread.v2", teamsChatName:"Corp Dev"};
(async()=>{
  const b=await chromium.launch(); const errs=[], asked=[];
  async function pg(hash, vp){ const ctx=await b.newContext({viewport:vp||{width:1440,height:900}}); const p=await ctx.newPage(); p.on("pageerror",e=>errs.push(String(e)));
    await p.route("**/*",r=>{const u=r.request().url();
      if(/microsoft|office|graph\.|teams\./i.test(new URL(u).hostname)){ asked.push(u); return r.fulfill({status:404,body:""}); }
      if(/supabase\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:MOCK});
      if(/config\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:"window.DEALDESK_CONFIG="+JSON.stringify({supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k",...MS})+";"});
      if(u.startsWith(BASE)) return r.fulfill({contentType:"text/html",body:fs.readFileSync(WEB+"/index.html","utf8").replace("const SHOW_TEAM_TAB=false","const SHOW_TEAM_TAB=true")}); return r.fulfill({status:404,body:""});});
    await p.addInitScript(s=>{ window.__seed=s; window.__opened=[]; window.__copied=null;
      Object.defineProperty(navigator,"clipboard",{value:{writeText:async t=>{ window.__copied=t; }}});
      window.open=(u,n,f)=>{ window.__opened.push(u); return null; }; },seed);
    await p.goto(BASE+hash); await p.waitForTimeout(500); return p; }
  const seen=p=>p.evaluate(()=>document.body.innerText);
  const none=async p=>{ const t=await seen(p); return !/copilot/i.test(t) && !/team chat/i.test(t) && !/\bTeams\b/.test(t); };

  ok("the page as published has the switch off", /const MS_PANELS=false;/.test(fs.readFileSync(WEB+"/index.html","utf8").replace("const SHOW_TEAM_TAB=false","const SHOW_TEAM_TAB=true")));

  // Corp Dev, Deals tab
  let p=await pg("#deals");
  ok("Corp Dev: signed in on the Deals tab", await p.isVisible("#tabDeals") && (await seen(p)).includes("Harbor"));
  ok("no Ask Copilot button", !(await p.isVisible("#copilotBtn")));
  ok("no Team chat link, though a chat is set", !(await p.isVisible("#teamsBtn")));
  ok("no Teams chat card on the Deals tab", !(await p.$("#tcBox")));
  ok("Deals tab: nothing on screen mentions Copilot or Teams", await none(p));
  for(const h of ["#ceo","#bankers","#team","#valuation"]){ await p.evaluate(x=>{ location.hash=x; },h); await p.waitForTimeout(250);
    ok(h+": nothing on screen mentions Copilot or Teams", await none(p)); }

  // a banker's email form
  await p.evaluate(()=>{ location.hash="#bankers"; }); await p.waitForTimeout(250);
  await p.click('tr[data-id="b1"]'); await p.waitForSelector("#bankerForm");
  ok("email form: Open in email app is there, Draft with Copilot is not", await p.isVisible('button[data-act="mail-send"]') && !(await p.$('button[data-act="mail-copilot"]')));
  ok("email form: the message box no longer suggests Copilot", (await p.getAttribute("#m_body","placeholder"))==="Write it here");
  ok("banker drawer: nothing mentions Copilot or Teams", await none(p));
  await p.keyboard.press("Escape"); await p.waitForTimeout(150);

  // the hidden button and the old actions do nothing if something still fires them
  await p.evaluate(()=>{ document.getElementById("copilotBtn").click(); }); await p.waitForTimeout(200);
  ok("a click on the hidden button opens nothing and copies nothing", (await p.evaluate(()=>window.__opened.length))===0 && (await p.evaluate(()=>window.__copied))===null && !(await p.$("#cpRoot .ai")) && !(await p.evaluate(()=>S.cp.open)));
  await p.evaluate(()=>{ const x=document.createElement("button"); x.dataset.act="mail-copilot"; x.id="stray"; document.body.appendChild(x); x.click(); }); await p.waitForTimeout(200);
  ok("a stray Draft with Copilot action does nothing", (await p.evaluate(()=>window.__opened.length))===0 && (await p.evaluate(()=>window.__copied))===null);
  await p.evaluate(()=>document.getElementById("stray").remove());
  ok("the Teams card isn't built and its refresh asks nothing", (await p.evaluate(()=>{ tcRefresh(); tcTick(); return tcSectionHTML(); }))==="" && !(await p.evaluate(()=>tcEnabled())));

  // CEO
  await p.evaluate(()=>{ S.session.role="ceo"; location.hash="#ceo"; render(); }); await p.waitForTimeout(250);
  ok("CEO: no Ask Copilot button, no Team chat link", !(await p.isVisible("#copilotBtn")) && !(await p.isVisible("#teamsBtn")));
  ok("CEO view: nothing on screen mentions Copilot or Teams", await none(p));
  await p.screenshot({path:OUTDIR+"/mspanels-ceo.png",clip:{x:0,y:0,width:1440,height:150}});
  await p.close();

  // phone
  p=await pg("#deals",{width:390,height:844});
  ok("phone: no buttons, no sideways scroll", !(await p.isVisible("#copilotBtn")) && !(await p.isVisible("#teamsBtn")) && (await p.evaluate(()=>document.documentElement.scrollWidth))<=390);
  await p.screenshot({path:OUTDIR+"/mspanels-phone.png",clip:{x:0,y:0,width:390,height:200}});
  await p.close();

  ok("nothing was asked of Microsoft", asked.length===0, asked);
  ok("no page errors", errs.length===0, errs);
  console.log(`${pass} passed, ${fail} failed`); await b.close(); process.exit(fail?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
