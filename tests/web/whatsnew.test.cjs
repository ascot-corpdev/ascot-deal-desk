// What's new: the account menu item and the footer link (both roles, desktop and phone, hidden when signed out), the
// panel's list per role (the CEO's against Corp Dev's, checked against what each login really has on the page),
// every Show me (lands where it says, never opens an editor, writes or stores nothing), Escape, Close and the Tab
// trap with focus returned, a change of role and someone else's save while it's open, example data, a tracker with no
// deals, old rows, the malformed-entry checks (wnCheck) and 390px. Every deal, company, person and figure is made up.
const OUTDIR=require("path").join(__dirname,"../out"); require("fs").mkdirSync(OUTDIR,{recursive:true});
const { chromium } = require("playwright"); const fs=require("fs"), path=require("path");
const WEB=path.join(__dirname,"../../web"); const MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8"); const BASE="http://localhost:8123/";
const SHOTS=require("path").join(__dirname,"../out/shots");
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };

const now=Date.now(), DAY=86400e3, iso=ms=>new Date(ms).toISOString().slice(0,10);
const SEED=[
  ["deals","d1",{codename:"Project Harbor",target:"Calloway Insurance Co",type:"Acquisition",stage:"LOI",ev:310,lead:"A. Chen",nextStep:"Reserve review",nextStepDate:iso(now+5*DAY),exclusivityDate:iso(now+20*DAY),updatedAt:now-DAY}],
  ["deals","d2",{codename:"Project Lumen",target:"Tarrow Mutual",type:"Reinsurance / capacity",stage:"Diligence",ev:150,lead:"Ann Lee",updatedAt:now}],
  ["deals","d3",{codename:"Project Summit",target:"Northwind Holdings",stage:"On hold",lookAgainDate:iso(now-DAY),lookAgainWhy:"Seller said after year end",updatedAt:now-2*DAY}],
  ["deals","d4",{codename:"Old row",stage:"Screening"}],   // an old deal: none of tonight's fields
  ["bankers","b1",{name:"Ann Lee",firm:"Example Partners",followUpDate:iso(now-2*DAY),followUpNote:"Lunch after the pitch"}],
  ["bankers","b2",{name:"Old Banker"}],
  ["notes","n1",{dealId:"d1",kind:"Call",text:"Spoke to the seller.",createdAt:now-DAY}],
];
const CORP=["Since we last met","Capital view","Profile and Other docs in alerts","Banks first on a deal","Inline editing on Deals","Reason column for dropped deals","Brief descriptions in Year in review","Market deals: more filters, and clippings","Deleted deals in Year in review","Year wrapped","Paste past deals: safer, and a tidy up","Paste past deals","Year in review","Active Deals Forum","Internal and External","Other active deals in the market","Talk track","CEO view sections","Stalled is now Inactive","V2030 category","Deal updates by email","Alert email wording","Meeting mode","Open an alert in Outlook","Decision requests for the CEO","Banker introductions","Possible coverage gaps","Weekly pipeline snapshots","Which version you're using","Trash","Inactive means no real activity","Last contact follows real contact","Every note counts","Quick find","Diligence workstreams","Pipeline insights","Tidy up","Compare deals","Key dates","Board view","Follow-ups","One-pager and call sheet","Watchlist"];
const CEO=["Since we last met","Capital view","Brief descriptions in Year in review","Market deals","Year wrapped","Year in review","Active Deals Forum","Internal and External","Stalled is now Inactive","V2030 category","Meeting mode","Decisions needed","Which version you're using","Inactive means no real activity","Every note counts","Quick find","Diligence workstreams","Compare deals","Key dates","Look again on parked deals","One-pager for a deal"];

(async()=>{
  fs.mkdirSync(SHOTS,{recursive:true});
  const b=await chromium.launch(); const errs=[], stray=[], calls=[];
  // The Banker CRM tab reads its league line from the league function whenever it's shown with nothing saved (as when
  // its tab is clicked); Show me Follow-ups goes there. Any other function call would be this panel's doing.
  const fns={get length(){ return calls.filter(u=>!/\/functions\/v1\/league$/.test(u)).length; }, toJSON(){ return calls; }};
  async function pg(opts={}){
    const ctx=await b.newContext({viewport:opts.vp||{width:1440,height:900}});
    const p=await ctx.newPage(); p.on("pageerror",e=>errs.push(String(e)));
    await ctx.route("**/*",r=>{ const u=r.request().url();
      if(u.includes("/functions/v1/")){ calls.push(u); return r.fulfill({status:404,contentType:"application/json",body:'{"code":"NOT_FOUND"}'}); }
      if(/supabase\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:MOCK});
      if(/config\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:'window.DEALDESK_CONFIG={supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k"};'});
      if(u.startsWith(BASE)) return r.fulfill({contentType:"text/html",body:fs.readFileSync(WEB+"/index.html","utf8")});
      if(/google\.com\/s2\/favicons/.test(u)) return r.fulfill({status:404,body:""});   // firm logos in the Banker CRM (not from this panel)
      stray.push(u); return r.fulfill({status:404,body:""}); });
    await p.addInitScript(s=>{ window.__seed=s; },opts.seed||SEED);
    await p.goto(BASE+(opts.hash||"#deals")); await p.waitForTimeout(500);
    if(opts.ceo) await p.evaluate(()=>{ S.session.role="ceo"; route(); });
    await p.waitForTimeout(100);
    return p; }
  const txt=(p,sel)=>p.textContent(sel).then(t=>(t||"").replace(/\s+/g," ").trim()).catch(()=>"");
  const titles=p=>p.$$eval("#wnBody .wnl h4",h=>h.map(x=>x.textContent.trim()));
  const writes=p=>p.evaluate(()=>window.__mock.log.filter(l=>["insert","update","upsert","delete"].includes(l.op)).length);
  const stored=p=>p.evaluate(()=>localStorage.length+sessionStorage.length);
  const isOpen=p=>p.evaluate(()=>!!document.querySelector('#drawerRoot aside.drawer #wnBody'));
  const noEditor=p=>p.evaluate(()=>!document.getElementById("dealForm") && !document.getElementById("bankerForm") && !(S.drawer && ["deal","banker","watch"].includes(S.drawer.kind)));
  const activeIs=(p,sel)=>p.evaluate(s=>!!document.activeElement && document.activeElement.matches(s),sel);
  const noScroll=p=>p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth);
  const fromMenu=async p=>{ await p.click("#whoDot"); await p.click('#whoMenu [data-act="wn-open"]'); await p.waitForSelector("#wnBody"); };
  const fromFoot=async p=>{ await p.click("#wnFoot"); await p.waitForSelector("#wnBody"); };
  const show=async(p,title)=>{ const btns=p.locator(`#wnBody li:has(h4:text-is("${title}")) [data-act="wn-show"]`); const n=await btns.count(); if(!n) return false; await btns.first().click(); await p.waitForTimeout(250); return true; };

  // ---- Corp Dev, desktop ----
  let p=await pg();
  ok("footer: What's new link beside the copyright line", await p.isVisible("footer.foot .wrap > span:first-child #wnFoot") && (await txt(p,"#wnFoot"))==="What's new" && (await txt(p,"footer.foot .wrap > span:first-child")).startsWith("2026 Ascot Group"));
  await p.click("#whoDot");
  ok("account menu: What's new item, before Sign out", await p.isVisible('#whoMenu [data-act="wn-open"]') && (await p.$$eval("#whoMenu [role=menuitem]",x=>x.map(e=>e.dataset.act))).join(",").includes("wn-open,signout"));
  await p.keyboard.press("Escape");
  await fromMenu(p);
  ok("menu: opens the panel and closes the menu", await isOpen(p) && !(await p.isVisible("#whoMenu")));
  ok("panel: a dialog titled What's new, heading focused", (await txt(p,"#drawerRoot #drTitle"))==="What's new" && (await p.getAttribute("#drawerRoot aside","role"))==="dialog" && await activeIs(p,"#drTitle"));
  ok("Corp Dev sees every feature, in the brief's order", JSON.stringify(await titles(p))===JSON.stringify(CORP), await titles(p));
  ok("grouped by date, the date as a small heading, newest first", JSON.stringify(await p.$$eval("#wnBody h3.sec",h=>h.map(x=>x.textContent.trim())))==='["30 Dec","28 Dec","16 Dec","15 Dec","14 Dec","13 Dec"]', await p.$$eval("#wnBody h3.sec",h=>h.map(x=>x.textContent.trim())));
  ok("each entry: text and Where", await p.$$eval("#wnBody .wnl li",l=>l.every(x=>x.querySelectorAll("p").length>=2 && /^Where: \S/.test(x.querySelector(".wnw").textContent.trim()))));
  ok("no em dash anywhere in the panel", !(await txt(p,"#wnBody")).includes("—"));
  const corpShow=await p.$$eval('#wnBody [data-act="wn-show"]',x=>x.map(e=>e.closest("li").querySelector("h4").textContent.trim()+":"+e.dataset.k));
  ok("Show me where it's simple: inline editing, dropped deals' reasons, market deals, meeting mode, banker introductions, coverage gaps, snapshots, find, insights, tidy, compare, key dates, board, follow-ups, watchlist", corpShow.join("|")==="Inline editing on Deals:inline-edit|Reason column for dropped deals:dead-reasons|Market deals: more filters, and clippings:market|Other active deals in the market:market|Meeting mode:meeting|Banker introductions:bankers-intro|Possible coverage gaps:coverage-gaps|Weekly pipeline snapshots:snapshots|Quick find:find|Pipeline insights:insights|Tidy up:tidy|Compare deals:compare|Key dates:keydates|Board view:board|Follow-ups:followups|Watchlist:watchlist", corpShow);
  ok("Show me buttons say which entry", await p.$$eval('#wnBody [data-act="wn-show"]',x=>x.every(e=>e.getAttribute("aria-label")==="Show me: "+e.closest("li").querySelector("h4").textContent.trim())));
  await p.waitForTimeout(500); await p.screenshot({path:OUTDIR+"/whatsnew-corpdev-desk.png"}); fs.copyFileSync(OUTDIR+"/whatsnew-corpdev-desk.png",SHOTS+"/whatsnew-corpdev-desk.png");
  // keyboard: Tab stays in the panel; Escape closes and returns focus to the initials
  for(let i=0;i<14;i++) await p.keyboard.press("Tab");
  ok("Tab stays in the panel", await p.evaluate(()=>!!document.activeElement.closest("#drawerRoot aside")));
  await p.keyboard.press("Shift+Tab"); await p.keyboard.press("Shift+Tab");
  ok("Shift+Tab stays in the panel", await p.evaluate(()=>!!document.activeElement.closest("#drawerRoot aside")));
  await p.keyboard.press("Escape"); await p.waitForTimeout(100);
  ok("Escape closes; focus back on the account button", !(await isOpen(p)) && await activeIs(p,"#whoDot"));
  await fromFoot(p);
  ok("footer link opens the same panel", await isOpen(p) && JSON.stringify(await titles(p))===JSON.stringify(CORP));
  await p.click('#drawerRoot .drawer-h [data-act="close"]'); await p.waitForTimeout(100);
  ok("Close: focus back on the footer link", !(await isOpen(p)) && await activeIs(p,"#wnFoot"));
  await fromFoot(p); await p.keyboard.press("Escape"); await p.waitForTimeout(100);
  ok("Escape from the footer's panel: focus back on the footer link", await activeIs(p,"#wnFoot"));
  // someone else's save while it's open: stays open and intact
  await fromFoot(p);
  await p.evaluate(()=>window.__mock.otherSave("deals","d2",{nextStep:"Data room"})); await p.waitForTimeout(250);
  ok("someone else's save: the panel stays open, list intact, focus kept", await isOpen(p) && JSON.stringify(await titles(p))===JSON.stringify(CORP) && await activeIs(p,"#drTitle"));
  await p.keyboard.press("Escape"); await p.waitForTimeout(100);

  // every Show me (Corp Dev)
  const before=async()=>({w:await writes(p), s:await stored(p)});
  const clean=async(b0)=>(await writes(p))===b0.w && (await stored(p))===0 && await noEditor(p);
  let b0=await before();
  await fromFoot(p); await show(p,"Quick find");
  ok("Show me Quick find: the panel closes and Find opens with the cursor in the box", !(await isOpen(p)) && await p.isVisible("#qf_q") && await activeIs(p,"#qf_q") && await clean(b0));
  await p.keyboard.press("Escape"); await p.waitForTimeout(100);
  ok("closing Find returns focus to the footer link", await activeIs(p,"#wnFoot"));
  await fromFoot(p); await show(p,"Pipeline insights");
  ok("Show me Insights: the Insights tab", (await p.evaluate(()=>location.hash))==="#insights" && (await p.getAttribute("#tabInsights","aria-current"))==="page" && (await p.evaluate(()=>document.activeElement.textContent.trim()))==="Pipeline insights" && await clean(b0));
  await p.evaluate(()=>{ location.hash="#deals"; }); await p.waitForTimeout(200);
  await fromFoot(p); await show(p,"Board view");
  ok("Show me Board: #deals/board, the board shown, Board focused", (await p.evaluate(()=>location.hash))==="#deals/board" && (await p.getAttribute('[data-act="bd-mode"][data-v="board"]',"aria-pressed"))==="true" && await activeIs(p,'[data-act="bd-mode"][data-v="board"]') && await clean(b0));
  await fromFoot(p); await show(p,"Compare deals");
  ok("Show me Compare: back to the table, a Compare tick focused", (await p.evaluate(()=>location.hash))==="#deals" && (await p.getAttribute('[data-act="bd-mode"][data-v="table"]',"aria-pressed"))==="true" && await activeIs(p,"#view .cmptick") && await p.isVisible("#view .cmptick") && await clean(b0));
  ok("Show me Compare picks nothing", (await p.evaluate(()=>cmpS().ids.length))===0 && !(await p.$(".cmpbar")));
  await fromFoot(p); await show(p,"Tidy up");
  ok("Show me Tidy up: the list open, its heading focused", await p.isVisible("#tdPanel") && (await p.getAttribute("#tdBtn","aria-expanded"))==="true" && await activeIs(p,"#tdTitle") && await clean(b0));
  await p.click("#tdBtn"); await p.waitForTimeout(100);
  await fromFoot(p); await show(p,"Key dates");
  ok("Show me Key dates: All key dates (.ics) focused, nothing downloaded", await activeIs(p,'[data-act="ics-all"]') && (await p.evaluate(()=>location.hash))==="#deals" && await clean(b0));
  await fromFoot(p); await show(p,"Follow-ups");
  ok("Show me Follow-ups: Banker CRM, Follow-ups due focused", (await p.evaluate(()=>location.hash))==="#bankers" && await activeIs(p,"#fuBankersH") && await clean(b0));
  await p.evaluate(()=>{ S.bmode="league"; render(); });
  await fromFoot(p); await show(p,"Follow-ups");
  ok("Show me Follow-ups from the league table: the list, without storing the choice", await activeIs(p,"#fuBankersH") && (await stored(p))===0);
  await fromFoot(p); await show(p,"Watchlist");
  ok("Show me Watchlist: #watchlist, its heading focused", (await p.evaluate(()=>location.hash))==="#watchlist" && await activeIs(p,"#wlTitle") && await clean(b0));
  ok("Show me from the same place lands too", await (async()=>{ await fromFoot(p); await show(p,"Watchlist"); return (await p.evaluate(()=>location.hash))==="#watchlist" && await activeIs(p,"#wlTitle"); })());
  await fromFoot(p); await show(p,"Other active deals in the market");
  ok("Show me Other active deals in the market: #market, its heading focused", (await p.evaluate(()=>location.hash))==="#market" && await activeIs(p,"#mkTitle"));
  ok("Corp Dev Show me: nothing written, stored or requested from a function", (await writes(p))===b0.w && (await stored(p))===0 && fns.length===0);

  // a role change while open: the list follows (the CEO's)
  await p.evaluate(()=>{ location.hash="#deals"; }); await p.waitForTimeout(200);
  await fromFoot(p);
  await p.evaluate(()=>{ S.session.role="ceo"; route(); }); await p.waitForTimeout(150);
  ok("role change while open: the list follows the login", await isOpen(p) && JSON.stringify(await titles(p))===JSON.stringify(CEO), await titles(p));
  await p.keyboard.press("Escape"); await p.waitForTimeout(100);
  // signed out: no link
  await p.evaluate(()=>{ S.session.role="corpdev"; render(); });
  await p.click("#whoDot"); await p.click('#whoMenu [data-act="signout"]'); await p.waitForTimeout(400);
  ok("signed out: no footer link", await p.isVisible("#loginForm") && !(await p.isVisible("#wnFoot")));
  await p.context().close();

  // ---- CEO, desktop ----
  p=await pg({hash:"#ceo", ceo:true});
  ok("CEO: footer link shown", await p.isVisible("#wnFoot"));
  await fromMenu(p);
  ok("CEO: menu opens the panel", await isOpen(p) && !(await p.isVisible("#whoMenu")));
  ok("CEO sees only what the CEO login has", JSON.stringify(await titles(p))===JSON.stringify(CEO), await titles(p));
  const ceoShow=await p.$$eval('#wnBody [data-act="wn-show"]',x=>x.map(e=>e.closest("li").querySelector("h4").textContent.trim()+":"+e.dataset.k));
  ok("CEO Show me: meeting mode, decisions needed, find, deal summaries, next 90 days", ceoShow.join("|")==="Market deals:market|Meeting mode:meeting|Decisions needed:ceo-decisions|Quick find:find|Diligence workstreams:ceo-deals|Compare deals:ceo-deals|Key dates:ceo-next", ceoShow);
  const ceoText=await txt(p,"#wnBody");
  ok("CEO list never mentions Corp Dev-only places", !/Insights tab|Tidy up|Watchlist|Board|Banker CRM|All key dates|Call sheet|Deals tab|deal editor/.test(ceoText), ceoText);
  await p.waitForTimeout(500); await p.screenshot({path:OUTDIR+"/whatsnew-ceo-desk.png"}); fs.copyFileSync(OUTDIR+"/whatsnew-ceo-desk.png",SHOTS+"/whatsnew-ceo-desk.png");
  await p.keyboard.press("Escape"); await p.waitForTimeout(100);
  ok("CEO: Escape returns focus to the account button", await activeIs(p,"#whoDot"));
  // the page agrees: what the CEO list leaves out isn't on the CEO's page; what it includes is
  const ceoPage=await p.evaluate(()=>({insights:!document.getElementById("tabInsights").hidden, deals:!document.getElementById("tabDeals").hidden, find:!document.getElementById("findBtn").hidden, tidy:!!document.getElementById("tdBtn"), wl:wlOk(), tick:!!document.querySelector("#ceoDeals .cmptick")}));
  ok("CEO page: no Insights or Deals tab (so no Board, Tidy up, Watchlist, All key dates); Find and Compare ticks there", !ceoPage.insights && !ceoPage.deals && !ceoPage.tidy && !ceoPage.wl && ceoPage.find && ceoPage.tick, ceoPage);
  await p.click('tr[data-id="d1"]'); await p.waitForSelector("#drawerRoot aside"); await p.waitForTimeout(150);
  ok("CEO page: a deal shows Key dates and Download one-pager", (await txt(p,"#drawerRoot")).includes("Key dates") && await p.isVisible('#drawerRoot [data-act="op-pptx"]'));
  await p.keyboard.press("Escape"); await p.waitForTimeout(150);
  await p.evaluate(()=>goRecord("deal","d3")); await p.waitForTimeout(200);
  ok("CEO page: a parked deal shows Look again", (await txt(p,"#fuView")).startsWith("Look again"));
  await p.keyboard.press("Escape"); await p.waitForTimeout(150);
  b0={w:await writes(p)};
  await fromFoot(p); await show(p,"Key dates");
  ok("CEO Show me Key dates: CEO view, Next 90 days heading focused", (await p.evaluate(()=>location.hash))==="#ceo" && (await p.evaluate(()=>document.activeElement.textContent.trim()))==="Next 90 days" && await noEditor(p));
  await fromFoot(p); await show(p,"Compare deals");
  ok("CEO Show me Compare: deal summaries heading focused", (await p.evaluate(()=>document.activeElement.closest("#ceoDeals") && document.activeElement.textContent.trim()))==="Deal summaries and documents" && await noEditor(p));
  await p.click('[data-act="ceo-mode"][data-v="slide"]'); await p.waitForTimeout(100);
  await p.evaluate(()=>{ localStorage.clear(); });   // the CEO's own choice of view is stored by that button, as before
  await fromFoot(p); await show(p,"Key dates");
  ok("CEO Show me from the pipeline slide: back on the dashboard, nothing stored", (await p.getAttribute('[data-act="ceo-mode"][data-v="dash"]',"aria-pressed"))==="true" && (await p.evaluate(()=>document.activeElement.textContent.trim()))==="Next 90 days" && (await stored(p))===0);
  await fromFoot(p); await show(p,"Quick find");
  ok("CEO Show me Quick find opens Find", await activeIs(p,"#qf_q"));
  await p.keyboard.press("Escape"); await p.waitForTimeout(100);
  ok("CEO: nothing written, no function called", (await writes(p))===b0.w && fns.length===0);
  // the CEO can't use a Corp Dev target even if asked
  await p.evaluate(()=>wnGo("insights")); await p.waitForTimeout(150);
  ok("CEO: a Corp Dev Show me does nothing", (await p.evaluate(()=>location.hash))==="#ceo" && (await p.evaluate(()=>S.view))==="ceo");
  await p.context().close();

  // ---- phone, both roles ----
  p=await pg({vp:{width:390,height:844}});
  ok("phone Corp Dev: footer link visible, no sideways scroll", await p.isVisible("#wnFoot") && await noScroll(p));
  await fromMenu(p); await p.waitForTimeout(400);   // the drawer slides in
  ok("phone Corp Dev: menu item opens the panel", await isOpen(p) && JSON.stringify(await titles(p))===JSON.stringify(CORP));
  ok("phone: panel fits, no sideways scroll", await noScroll(p) && await p.evaluate(()=>{ const a=document.querySelector("#drawerRoot aside"); return a.scrollWidth<=a.clientWidth+1 && a.getBoundingClientRect().right<=390; }));
  await p.screenshot({path:OUTDIR+"/whatsnew-corpdev-phone.png"}); fs.copyFileSync(OUTDIR+"/whatsnew-corpdev-phone.png",SHOTS+"/whatsnew-corpdev-phone.png");
  await show(p,"Board view");
  ok("phone: Show me Board", (await p.evaluate(()=>location.hash))==="#deals/board" && await noEditor(p) && await noScroll(p));
  await p.screenshot({path:OUTDIR+"/whatsnew-phone-footer.png",fullPage:true}); fs.copyFileSync(OUTDIR+"/whatsnew-phone-footer.png",SHOTS+"/whatsnew-phone-footer.png");
  await p.context().close();
  p=await pg({hash:"#ceo", ceo:true});
  await fromFoot(p); await show(p,"Market deals");
  ok("CEO Show me Market deals: #market, its heading focused, read only", (await p.evaluate(()=>location.hash))==="#market" && await activeIs(p,"#mkTitle") && (await p.$$("#mk_paste")).length===0 && (await writes(p))===0);
  await p.close();
  p=await pg({vp:{width:390,height:844}, hash:"#ceo", ceo:true});
  ok("phone CEO: footer link and menu item", await p.isVisible("#wnFoot") && await (async()=>{ await p.click("#whoDot"); return p.isVisible('#whoMenu [data-act="wn-open"]'); })());
  await p.click('#whoMenu [data-act="wn-open"]'); await p.waitForSelector("#wnBody"); await p.waitForTimeout(400);
  ok("phone CEO: the CEO's list", JSON.stringify(await titles(p))===JSON.stringify(CEO) && await noScroll(p));
  await p.screenshot({path:OUTDIR+"/whatsnew-ceo-phone.png"}); fs.copyFileSync(OUTDIR+"/whatsnew-ceo-phone.png",SHOTS+"/whatsnew-ceo-phone.png");
  await show(p,"Compare deals");
  ok("phone CEO: Show me opens the folded deal summaries", (await p.getAttribute('#ceoDeals [data-act="ceo-fold"]',"aria-expanded"))==="true" && await activeIs(p,'#ceoDeals [data-act="ceo-fold"]') && await noScroll(p));
  await p.keyboard.press("Escape");
  await p.context().close();

  // ---- example data (empty tracker) and a tracker with bankers but no deals ----
  p=await pg({seed:[]});
  ok("example data: the panel opens with the full list", await p.evaluate(()=>demoMode()) && await (async()=>{ await fromFoot(p); return JSON.stringify(await titles(p))===JSON.stringify(CORP); })());
  await show(p,"Tidy up");
  ok("example data: Show me Tidy up shows the example list, writes nothing", await p.isVisible("#tdPanel") && (await writes(p))===0);
  await fromFoot(p); await show(p,"Watchlist");
  ok("example data: Show me Watchlist", (await p.evaluate(()=>location.hash))==="#watchlist" && (await writes(p))===0 && (await stored(p))===0);
  await p.context().close();
  p=await pg({seed:[["bankers","b1",{name:"Ann Lee",firm:"Example Partners"}]]});
  await fromFoot(p); await show(p,"Compare deals");
  ok("no deals: Show me Compare lands on the Deals tab heading", (await p.evaluate(()=>location.hash))==="#deals" && (await p.evaluate(()=>document.activeElement.textContent.trim()))==="Deal tracker");
  await fromFoot(p); await show(p,"Follow-ups");
  ok("no follow-ups due: Show me Follow-ups lands on the Banker CRM heading", (await p.evaluate(()=>location.hash))==="#bankers" && await p.evaluate(()=>document.activeElement.matches("#view h2")));
  ok("no deals: nothing written or stored", (await writes(p))===0 && (await stored(p))===0);
  // a Corp Dev login that can't edit right now: no Show me for Tidy up (it isn't on the page)
  await p.evaluate(()=>{ S.writeLocked=true; render(); });
  await fromFoot(p);
  ok("read-only Corp Dev: still the full list, Tidy up without Show me", JSON.stringify(await titles(p))===JSON.stringify(CORP) && !(await p.$('#wnBody li:has(h4:text-is("Tidy up")) [data-act="wn-show"]')));
  await p.keyboard.press("Escape");

  // ---- the list itself: wnCheck ----
  const problems=await p.evaluate(()=>wnCheck(WHATS_NEW));
  if(problems.length) console.log("WHATS_NEW has problems:\n  "+problems.join("\n  "));
  ok("WHATS_NEW is well formed (see the lines above if not)", problems.length===0, problems);
  ok("WHATS_NEW: every entry dated, newest first, on its own line in the page", await p.evaluate(()=>WHATS_NEW.every((e,i)=>i===0||e.date<=WHATS_NEW[i-1].date)) &&
    (()=>{ const src=fs.readFileSync(WEB+"/index.html","utf8"), block=src.slice(src.indexOf("const WHATS_NEW = ["), src.indexOf("];", src.indexOf("const WHATS_NEW = ["))); return block.split("\n").slice(1).filter(l=>l.trim()).every(l=>/^\s*\{date:"\d{4}-\d{2}-\d{2}".*\},?$/.test(l)); })());
  const good={date:"2026-12-13", title:"Example", text:"Does a thing.", where:"The Deals tab.", roles:["corpdev"]};
  const cases=[
    ["missing title", {...good, title:""}, /title is missing/],
    ["missing text", (({text,...e})=>e)(good), /text is missing/],
    ["missing where", {...good, where:"  "}, /where is missing/],
    ["missing roles", (({roles,...e})=>e)(good), /roles must be/],
    ["empty roles", {...good, roles:[]}, /roles must be/],
    ["unknown role", {...good, roles:["admin"]}, /roles must be .*admin/],
    ["no date", (({date,...e})=>e)(good), /not a real date/],
    ["impossible date", {...good, date:"2026-02-30"}, /"2026-02-30" is not a real date/],
    ["date written another way", {...good, date:"13 Dec 2026"}, /not a real date written YYYY-MM-DD/],
    ["em dash in text", {...good, text:"Does a thing — quickly."}, /text has an em dash/],
    ["em dash in title", {...good, title:"New — shiny"}, /title has an em dash/],
    ["Show me target that does not exist", {...good, show:"nowhere"}, /Show me target "nowhere" doesn't exist; use one of find, /],
    ["Show me target for the other role", {...good, roles:["ceo"], show:"insights"}, /works for corpdev only/],
    ["Where: typed twice", {...good, where:"Where: the Deals tab."}, /shouldn't start with "Where:"/],
    ["a typo'd field name", {...good, rolse:["ceo"]}, /unknown field rolse/],
    ["text far too long", {...good, text:"x".repeat(400)}, /text is 400 characters/],
    ["not an object", "Quick find", /is not an entry/],
  ];
  for(const [name, entry, re] of cases){ const r=await p.evaluate(e=>wnCheck([e]),entry); ok("wnCheck catches "+name+" and says so", r.length>0 && r.some(x=>re.test(x)), r); }
  const order=await p.evaluate(g=>wnCheck([{...g, date:"2026-12-01"},{...g, date:"2026-12-13"}]),good);
  ok("wnCheck catches an entry out of date order", order.some(x=>/newest go first/.test(x)), order);
  ok("wnCheck names the entry", (await p.evaluate(g=>wnCheck([g,{...g, title:"Second", show:"nowhere"}]),good)).every(x=>x.startsWith('Entry 2 ("Second"):')));
  ok("wnCheck passes a good entry and a good Show me", (await p.evaluate(g=>wnCheck([g,{...g, show:"board"},{...g, roles:["ceo","corpdev"], show:"find"}]),good)).length===0);
  // a malformed entry is left out of the panel rather than breaking it
  await p.evaluate(()=>{ WHATS_NEW.unshift({date:"2026-12-14", title:"Broken", text:"Has a — dash.", where:"Nowhere.", roles:["corpdev"]}, {date:"2026-12-14", title:"Bad target", text:"Fine.", where:"Fine.", roles:["corpdev"], show:"nowhere"}); });
  await fromFoot(p);
  ok("a malformed entry is left out of the panel", JSON.stringify(await titles(p))===JSON.stringify(CORP));
  await p.keyboard.press("Escape");

  // ---- docs: the rule for adding entries ----
  const ci=fs.readFileSync(path.join(__dirname,"../../.github/copilot-instructions.md"),"utf8"), rd=fs.readFileSync(path.join(__dirname,"../../README.md"),"utf8");
  ok("copilot-instructions: every new user-facing feature adds an entry at the top of WHATS_NEW", /every new user-facing feature adds (one|an) entry at the top of `WHATS_NEW`/i.test(ci));
  ok("README: a What's new bullet", /\*\*What's new \(every login\):\*\*/.test(rd));

  ok("nothing sent anywhere but the page's own files", stray.length===0 && fns.length===0, {stray, fns});
  ok("no page errors", errs.length===0, errs);
  console.log(`${pass} passed, ${fail} failed`); await b.close(); process.exit(fail?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
