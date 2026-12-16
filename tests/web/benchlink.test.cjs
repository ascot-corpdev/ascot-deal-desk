// The Performance Benchmarking link that replaces the Comps tab: the address setting (settings row "links", in the
// Site links drawer with the SNL lookup address and the AGL financials link), the navigation link, the CEO view line,
// old #comps addresses, and the league table keeping its companies. Every address, company list and person here is
// made up; the dashboard is never contacted (any request to *.example.test is answered locally and recorded as a
// failure, and links are clicked with navigation blocked).
const OUTDIR=require("path").join(__dirname,"../out"); require("fs").mkdirSync(OUTDIR,{recursive:true});
const { chromium } = require("playwright"); const fs=require("fs");
const WEB=require("path").join(__dirname,"../../web"); const MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8"); const BASE="http://localhost:8123/";
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };
const BM="https://bench.example.test/";
const LK="https://lookup.example.test/";
const AGL_OLD="https://files.example.test/finance/agl-figures.pdf?e=Share1";
const AGL_NEW="https://files.example.test/finance/agl-latest.xlsx";
// the list the Comps tab used when no peers were saved
const DEFAULT14=["WRB","MKL","RLI","KNSL","SKWD","ACGL","AXS","EG","HG","BOW","PLMR","SIGI","LSE:HSX","LSE:LRE"];
const now=Date.now();
const DEALS=[["deals","d1",{codename:"Project Lumen",target:"Northwind Mutual Insurance Company",stage:"LOI",type:"Acquisition",ev:120,gwp:40,equity:60,netIncome:6,lead:"A. Example",ceoSummary:"Made-up summary",nextStep:"Call",updatedAt:now}],
  ["deals","d2",{codename:"Project Kestrel",target:"Fable & Finch Re",stage:"Diligence",ev:80,updatedAt:now}]];
const LEAGUE=t=>({asOf:"2026-11-09T12:00:00Z",since:"2023-11-09",years:3,source:"S&P Global Capital IQ via Kensho",dropped:0,tickers:t,companies:[],errors:{},
  deals:[{id:"1",announced:"2025-02-03",closed:null,status:"Closed",target:"Example Specialty Holdings",buyers:["Sample Insurance Group"],sellers:[],valueM:null,currency:null,via:[t[0]],advisors:[{name:"Evercore Group L.L.C.",type:"Financial Advisor",side:"sell",client:"Example Specialty Holdings"}]}]});
const exReqs=[];

(async()=>{
  const b=await chromium.launch(); const errs=[];
  async function pg(opts={}){
    const ctx=await b.newContext({viewport:opts.vp||{width:1440,height:900},acceptDownloads:true});
    ctx.on("request",r=>{ if(/example\.test/.test(r.url())) exReqs.push(r.url()); });
    const fn=[];
    await ctx.route("**/*",r=>{const u=r.request().url();
      if(/example\.test/.test(u)) return r.fulfill({status:204,body:""});
      const m=u.match(/\/functions\/v1\/([\w-]+)/);
      if(m){ const body=JSON.parse(r.request().postData()||"{}"); fn.push({fn:m[1], body});
        if(m[1]==="league") return r.fulfill({status:200,contentType:"application/json",body:JSON.stringify(LEAGUE(body.companies||[]))});
        return r.fulfill({status:404,contentType:"application/json",body:'{"code":"NOT_FOUND","message":"Requested function was not found"}'}); }
      if(/supabase\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:MOCK});
      if(/config\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:'window.DEALDESK_CONFIG={supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k"};'});
      if(u.startsWith(BASE)) return r.fulfill({contentType:"text/html",body:fs.readFileSync(WEB+"/index.html","utf8").replace("const SHOW_TEAM_TAB=false","const SHOW_TEAM_TAB=true")});
      return r.fulfill({status:404,body:""});});
    const p=await ctx.newPage(); p.on("pageerror",e=>errs.push(String(e))); p.fn=fn;
    const seed=[...(opts.seed||DEALS), ...(opts.settings||[]).map(([id,doc])=>["settings",id,doc]), ...(opts.store||[])];
    await p.addInitScript(([s,ns,ls])=>{ window.__seed=s; if(ns) window.__noSettings=true; try{ for(const [k,v] of ls) localStorage.setItem(k,v); }catch{} },[seed,!!opts.noSettings,opts.ls||[]]);
    await p.goto(BASE+(opts.hash||"#ceo")); await p.waitForTimeout(500);
    await p.evaluate(()=>document.addEventListener("click",e=>{ const a=e.target.closest&&e.target.closest('a[target="_blank"]'); if(a){ e.preventDefault(); window.__clicked=(window.__clicked||[]).concat(a.getAttribute("href")); } }));
    if(opts.ceo){ await p.evaluate(()=>{ S.session.role="ceo"; render(); }); await p.waitForTimeout(100); }
    return p; }
  const txt=(p,sel)=>p.textContent(sel).then(t=>(t||"").replace(/\s+/g," ").trim()).catch(()=>"");
  const go=async(p,h)=>{ await p.evaluate(h=>{ location.hash=h; },h); await p.waitForTimeout(250); };
  const attrs=(p,sel)=>p.$eval(sel,a=>({href:a.getAttribute("href"),target:a.getAttribute("target"),rel:a.getAttribute("rel"),text:a.textContent.replace(/\s+/g," ").trim(),view:a.getAttribute("data-view"),cur:a.getAttribute("aria-current"),act:a.getAttribute("data-act")})).catch(()=>null);
  const relOk=l=>!!l && l.target==="_blank" && String(l.rel).split(/\s+/).includes("noopener") && String(l.rel).split(/\s+/).includes("noreferrer");
  const doc=(p,id)=>p.evaluate(id=>{ const r=window.__mock.store.settings[id]; return r?r.doc:null; },id);
  const snap=p=>p.evaluate(()=>JSON.stringify({store:window.__mock.store, log:window.__mock.log, ls:{...localStorage}, ss:{...sessionStorage}}));
  const views=p=>p.$$eval("nav.tabs a",as=>as.filter(a=>!a.hidden&&a.offsetParent!==null).map(a=>a.dataset.view||("out:"+a.textContent.replace(/\s+/g," ").trim())));
  const noScroll=p=>p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth);
  const openLinks=async p=>{ await go(p,"#deals"); await p.click('.toolbar button[data-act="lookup-settings"]'); await p.waitForSelector("#lookupForm"); await p.waitForTimeout(150); };

  // ---- 1. Nothing set: no Comps tab, no Benchmarking link, no peer strip
  let p=await pg({hash:"#ceo"});
  ok("no Comps tab in the navigation", (await p.$$('nav.tabs a[data-view="comps"], nav.tabs a[href="#comps"]')).length===0 && !(await txt(p,"nav.tabs")).includes("Comps"));
  ok("navigation without an address: CEO, Deals, Insights, Year in review, Market deals, Banker CRM, Team, Valuation", JSON.stringify(await views(p))==='["ceo","deals","insights","review","market","bankers","team","valuation"]', await views(p));
  ok("no address: Benchmarking link hidden, no href", !(await p.isVisible("#benchTab")) && (await p.getAttribute("#benchTab","href"))===null && (await p.getAttribute("#benchMenu","href"))===null);
  ok("CEO view: no peer strip, no median tiles, no benchmarking line", !(await p.$('h3.sec:text-is("Peer benchmarks")')) && !(await p.$(".benchrow")) && !(await p.$("#benchLine")) && !(await txt(p,"main")).includes("Performance Benchmarking"));
  const ceoGone=async q=>{ const m=await txt(q,"main"); return !m.includes("What changed") && !m.includes("Outcomes in") && !(await q.$("#chgDays, .chgbar, .mlist.chg, .outc, .reasons")) && (await q.$$eval('button[data-act="ceo-fold"]',b=>b.map(x=>x.dataset.k).join(","))).split(",").every(k=>["stage","next","deals",""].includes(k)); };
  ok("CEO view (Corp Dev): no What changed or Outcomes sections", await ceoGone(p), await txt(p,"main"));
  await p.evaluate(()=>{ S.session.role="ceo"; render(); }); await p.waitForTimeout(100);
  ok("CEO view (CEO login): no What changed or Outcomes sections", await ceoGone(p), await txt(p,"main"));
  ok("CEO view closes up: the deal summaries are followed by the source line", await p.evaluate(()=>{ const d=document.getElementById("ceoDeals"); const n=d&&d.nextElementSibling; return !!n && n.matches("p.source"); }));
  await p.screenshot({path:OUTDIR+"/ceo-view-desk.png",fullPage:true});
  await p.setViewportSize({width:390,height:844}); await p.waitForTimeout(200);
  ok("CEO view phone: no sideways scroll", await noScroll(p));
  await p.screenshot({path:OUTDIR+"/ceo-view-phone.png",fullPage:true});
  await p.setViewportSize({width:1440,height:900}); await p.evaluate(()=>{ S.session.role="corpdev"; render(); }); await p.waitForTimeout(100);
  ok("no Kensho function asked for comps on the CEO view", p.fn.every(f=>f.fn!=="comps" && f.fn!=="comps-chat"), p.fn);
  await p.close();

  // ---- 2. Corp Dev sets the address in Site links (old AGL link read from the benchmark row)
  p=await pg({hash:"#deals", settings:[["benchmark",{peers:DEFAULT14, aglUrl:AGL_OLD}],["links",{lookupUrl:LK}]]});
  ok("Deals tools: Site links button", (await txt(p,'.toolbar button[data-act="lookup-settings"]'))==="Site links");
  await openLinks(p);
  ok("drawer: Site links with the three addresses", (await txt(p,"#drTitle"))==="Site links" && !!(await p.$("#lk_url")) && !!(await p.$("#bm_url")) && !!(await p.$("#agl_url")));
  ok("drawer: SNL address as saved, Benchmarking empty, AGL link carried over from the old setting", (await p.inputValue("#lk_url"))===LK && (await p.inputValue("#bm_url"))==="" && (await p.inputValue("#agl_url"))===AGL_OLD);
  const notes=await p.$$eval("#lookupForm .lknote",x=>x.map(e=>e.textContent.trim()));
  ok("drawer: a one-line note for each address", notes.length===3 && notes[1].includes("new tab") && /never/.test(notes[1]) && notes[2].includes("CEO view"), notes);
  await p.screenshot({path:OUTDIR+"/benchlink-drawer-desk.png"});
  const bad=[
    ["http://bench.example.test/","must start with https://"],
    ["javascript:alert(1)","must start with https://"],
    ["bench.example.test","must start with https://"],
    ["https://user:secret@bench.example.test/","username or password"],
    ["https://@bench.example.test/","username or password"],
    ["https://bench.example.test/a b","can't contain spaces"],
    [BM+"a".repeat(301-BM.length),"too long"]];
  for(const [v,msg] of bad){ await p.fill("#bm_url",v); await p.click('button[data-act="lookup-save"]'); await p.waitForTimeout(120);
    const t=await txt(p,"#toastRoot");
    ok("refused: "+v.slice(0,45), t.includes("Performance Benchmarking address") && t.includes(msg) && !("benchmarkingUrl" in (await doc(p,"links"))) && await p.isVisible("#lookupForm"), t); }
  await p.fill("#bm_url",""); await p.fill("#agl_url","http://files.example.test/agl.pdf"); await p.click('button[data-act="lookup-save"]'); await p.waitForTimeout(120);
  ok("AGL link refused unless https://", (await txt(p,"#toastRoot")).includes("AGL financials link must start with https://") && !("aglUrl" in (await doc(p,"links"))));
  await p.fill("#agl_url",AGL_OLD);
  const log0=await p.evaluate(()=>window.__mock.log.length);
  await p.fill("#bm_url","  https://bench.example.test/dash/?team=corpdev&x=1#peers  "); await p.click('button[data-act="lookup-save"]'); await p.waitForTimeout(300);
  let st=await doc(p,"links");
  ok("saved: trimmed, ?... and #... removed, SNL address kept", st && st.benchmarkingUrl==="https://bench.example.test/dash/" && st.lookupUrl===LK, st);
  ok("saved doc: the three addresses and who saved them, nothing else", st && Object.keys(st).sort().join(",")==="aglUrl,benchmarkingUrl,lookupUrl,updatedAt,updatedBy,updatedByName" && st.aglUrl===AGL_OLD, st);
  const wrote=await p.evaluate(n=>window.__mock.log.slice(n),log0);
  ok("saving writes one settings row (links) and nothing else", wrote.length===1 && wrote[0].op==="upsert" && wrote[0].table==="settings" && wrote[0].id==="links", wrote);
  ok("the old benchmark row is left as it was", JSON.stringify(await doc(p,"benchmark"))===JSON.stringify({peers:DEFAULT14, aglUrl:AGL_OLD}));
  ok("drawer closes and says saved", !(await p.$("#lookupForm")) && (await txt(p,"#toastRoot"))==="Saved");
  await openLinks(p);
  await p.fill("#bm_url",BM+"a".repeat(300-BM.length)); await p.click('button[data-act="lookup-save"]'); await p.waitForTimeout(250);
  ok("exactly 300 characters accepted", (await doc(p,"links")).benchmarkingUrl===BM+"a".repeat(300-BM.length));
  await openLinks(p); await p.fill("#bm_url",BM); await p.press("#bm_url","Enter"); await p.waitForTimeout(250);
  ok("Enter saves", (await doc(p,"links")).benchmarkingUrl===BM && !(await p.$("#lookupForm")));

  // ---- 3. Navigation link
  const nav=await attrs(p,"#benchTab");
  ok("navigation: Benchmarking link, opens the address in a new tab without a referrer", await p.isVisible("#benchTab") && nav.href===BM && nav.text.startsWith("Benchmarking ↗") && relOk(nav), nav);
  ok("navigation: a link out, not a view (no data-view, never current)", nav.view===null && nav.cur!=="page" && nav.act===null);
  ok("navigation: where Comps was, between Team and Valuation", await p.evaluate(()=>{ const a=document.getElementById("benchTab"); return a.previousElementSibling.dataset.view==="team" && a.nextElementSibling.dataset.view==="valuation"; }));
  ok("navigation order with the address set", JSON.stringify(await views(p))==='["ceo","deals","insights","review","market","bankers","team","out:Benchmarking ↗ (opens another site in a new tab)","valuation"]', await views(p));
  const style=await p.evaluate(()=>{ const a=getComputedStyle(document.getElementById("benchTab")), c=getComputedStyle(document.querySelector('nav.tabs a[aria-current="page"]')); return {aw:a.fontWeight, cw:c.fontWeight, ab:a.borderBottomColor, cb:c.borderBottomColor, ac:a.color, cc:c.color}; });
  ok("navigation: not styled as the current tab", style.ab!==style.cb && style.ac!==style.cc, style);
  await p.screenshot({path:OUTDIR+"/benchlink-nav-desk.png",clip:{x:0,y:0,width:1440,height:160}});
  for(const h of ["#ceo","#bankers","#team","#valuation"]){ await go(p,h); ok("never current on "+h, (await p.getAttribute("#benchTab","aria-current"))!=="page" && (await p.$$('nav.tabs a[aria-current="page"]')).length===1); }
  let s0=await snap(p); const v0=await p.evaluate(()=>S.view);
  await p.click("#benchTab"); await p.waitForTimeout(200);
  ok("click: followed (blocked here), view unchanged, nothing written", (await p.evaluate(()=>window.__clicked||[])).includes(BM) && (await p.evaluate(()=>S.view))===v0 && s0===(await snap(p)));
  await p.click("#whoDot");
  ok("desktop: not repeated in the account menu", await p.isVisible("#whoMenu") && !(await p.isVisible("#benchMenu")));
  await p.keyboard.press("Escape");

  // ---- 4. CEO view line (with the AGL link from the old setting)
  await go(p,"#ceo");
  ok("CEO view line: the sentence and both links", (await txt(p,"#benchLine"))==="Peer comparisons are in Performance Benchmarking ↗ · AGL financials ↗", await txt(p,"#benchLine"));
  const ln=await p.$$eval("#benchLine a",as=>as.map(a=>({href:a.getAttribute("href"),target:a.getAttribute("target"),rel:a.getAttribute("rel"),text:a.textContent.trim()})));
  ok("CEO view line: Benchmarking and AGL links open in a new tab", ln.length===2 && ln[0].href===BM && ln[1].href===AGL_OLD && ln.every(relOk), ln);
  ok("CEO view (Corp Dev, with links): still no What changed or Outcomes sections", !(await txt(p,"main")).includes("What changed") && !(await txt(p,"main")).includes("Outcomes in"));
  ok("CEO view line sits where the peer strip was (after the deal summaries)", await p.evaluate(()=>{ const l=document.getElementById("benchLine"), d=document.getElementById("ceoDeals"); return !!l && !!d && (d.compareDocumentPosition(l)&Node.DOCUMENT_POSITION_FOLLOWING)!==0; }));
  await p.screenshot({path:OUTDIR+"/benchlink-ceo-desk.png",fullPage:true});
  s0=await snap(p); await p.click('#benchLine a >> nth=0'); await p.click('#benchLine a >> nth=1'); await p.waitForTimeout(150);
  ok("CEO view line: clicks write nothing", s0===(await snap(p)));

  // ---- 5. Old #comps addresses open Valuation with a notice
  await go(p,"#comps"); await p.waitForTimeout(150);
  ok("#comps: opens Valuation, address replaced", (await p.evaluate(()=>location.hash))==="#valuation" && (await p.evaluate(()=>S.view))==="valuation" && (await p.getAttribute('nav.tabs a[data-view="valuation"]',"aria-current"))==="page");
  ok("#comps: one-line notice with the Benchmarking link", (await txt(p,"#compsMoved"))==="Comps has moved: peer comparisons are now in Performance Benchmarking ↗." && relOk(await attrs(p,"#compsMoved a")) && (await attrs(p,"#compsMoved a")).href===BM, await txt(p,"#compsMoved"));
  ok("#comps: the Valuation tab itself shows as usual", !!(await p.$("#valOut")) || !!(await p.$("#vi_tbv")));
  await p.screenshot({path:OUTDIR+"/benchlink-comps-moved-desk.png"});
  await go(p,"#ceo"); await go(p,"#valuation");
  ok("notice goes once you move on", !(await p.$("#compsMoved")));
  ok("no comps or comps-chat function was ever asked", p.fn.every(f=>f.fn!=="comps" && f.fn!=="comps-chat"), p.fn.map(f=>f.fn));
  // Copilot brief and exports never carry the address
  const brief=await p.evaluate(()=>copilotBrief());
  ok("Copilot brief: no Benchmarking address or AGL link", !brief.includes("example.test") && !/benchmarking/i.test(brief));
  const src=await p.evaluate(()=>["copilotBrief","exportCSV","exportBoardPack","exportPipelineSlide","pipelineSlideHTML","icsNextStep"].map(f=>[f,typeof window[f]==="function" && !/benchmarkingUrl|benchBase|aglUrl/.test(String(window[f]))]));
  ok("board pack, pipeline slide, CSV, calendar and brief code never read the addresses", src.every(x=>x[1]), src);

  // ---- 6. AGL link moved, cleared, and the old row no longer read once it's set here
  await openLinks(p); await p.fill("#agl_url",AGL_NEW); await p.click('button[data-act="lookup-save"]'); await p.waitForTimeout(250); await go(p,"#ceo");
  ok("AGL link saved in Site links and shown on the CEO view", (await doc(p,"links")).aglUrl===AGL_NEW && (await p.getAttribute("#benchLine a >> nth=1","href"))===AGL_NEW && (await doc(p,"benchmark")).aglUrl===AGL_OLD);
  await openLinks(p); await p.fill("#agl_url",""); await p.click('button[data-act="lookup-save"]'); await p.waitForTimeout(250); await go(p,"#ceo");
  ok("AGL link cleared: gone, though the old row still holds it", (await txt(p,"#benchLine"))==="Peer comparisons are in Performance Benchmarking ↗" && (await p.$$("#benchLine a")).length===1);
  // clearing everything
  await openLinks(p); await p.fill("#lk_url",""); await p.fill("#bm_url",""); await p.click('button[data-act="lookup-save"]'); await p.waitForTimeout(250);
  ok("all cleared: says so, no links left", (await txt(p,"#toastRoot"))==="Site links removed" && !(await p.isVisible("#benchTab")) && !(await p.isVisible("#lookupBtn")));
  await go(p,"#ceo");
  ok("all cleared: no CEO view line", !(await p.$("#benchLine")));
  await go(p,"#comps"); await p.waitForTimeout(150);
  ok("#comps without an address: notice without a link", (await txt(p,"#compsMoved"))==="Comps has moved: peer comparisons are now in the team's Performance Benchmarking dashboard." && (await p.$$("#compsMoved a")).length===0, await txt(p,"#compsMoved"));
  await p.close();

  // ---- 7. Opening the site at #comps, and a stale period choice from the Comps tab is forgotten
  p=await pg({hash:"#comps", settings:[["links",{benchmarkingUrl:BM}]], ls:[["dealdesk.compsPeriod","ytd"]]});
  ok("opened at #comps: Valuation with the notice", (await p.evaluate(()=>location.hash))==="#valuation" && (await txt(p,"#compsMoved")).startsWith("Comps has moved") && (await p.getAttribute("#compsMoved a","href"))===BM);
  ok("the Comps tab's saved period is removed from this browser", (await p.evaluate(()=>localStorage.getItem("dealdesk.compsPeriod")))===null);
  await p.close();

  // ---- 8. AGL link from the old saved value only (Site links never saved), CEO login
  p=await pg({ceo:true, settings:[["benchmark",{peers:["WRB"], aglUrl:AGL_OLD}]]});
  ok("old AGL value: shown on the CEO view with no Benchmarking address", (await txt(p,"#benchLine"))==="AGL financials ↗" && (await p.getAttribute("#benchLine a","href"))===AGL_OLD && relOk(await attrs(p,"#benchLine a")));
  ok("no Benchmarking address: no nav link for the CEO either", !(await p.isVisible("#benchTab")));
  await p.close();

  // ---- 9. CEO login with the address set
  p=await pg({ceo:true, settings:[["links",{benchmarkingUrl:BM}]]});
  ok("CEO: Benchmarking link in the navigation", await p.isVisible("#benchTab") && (await p.getAttribute("#benchTab","href"))===BM && JSON.stringify(await views(p))==='["ceo","review","market","bankers","team","out:Benchmarking ↗ (opens another site in a new tab)","valuation"]', await views(p));
  ok("CEO: the CEO view line", (await txt(p,"#benchLine"))==="Peer comparisons are in Performance Benchmarking ↗");
  ok("CEO: no Site links button anywhere", (await p.$$('[data-act="lookup-settings"]')).length===0);
  await p.evaluate(()=>{ const x=document.createElement("button"); x.dataset.act="lookup-settings"; x.id="fakeLk"; document.body.appendChild(x); });
  await p.$eval("#fakeLk",x=>x.click()); await p.waitForTimeout(150);
  ok("CEO: the drawer can't be opened", !(await p.$("#lookupForm")));
  await p.evaluate(()=>document.getElementById("fakeLk").remove());
  // phone
  await p.setViewportSize({width:390,height:844}); await p.waitForTimeout(200);
  ok("CEO phone: no sideways scroll; tabs fit; nav link folds into the account menu", await noScroll(p) && !(await p.isVisible("#benchTab")) && (await p.evaluate(()=>{ const n=document.querySelector("nav.tabs"); return n.scrollWidth<=n.clientWidth+1; })));
  ok("CEO phone: the CEO view line fits", await p.evaluate(()=>{ const r=document.getElementById("benchLine").getBoundingClientRect(); return r.left>=0 && r.right<=390; }));
  await p.screenshot({path:OUTDIR+"/benchlink-ceo-phone.png",fullPage:true});
  await p.click("#whoDot"); await p.waitForTimeout(100);
  const mi=await attrs(p,"#benchMenu");
  ok("phone menu: Benchmarking item, same address, new tab", await p.isVisible("#benchMenu") && mi.href===BM && relOk(mi) && mi.text==="Benchmarking ↗", mi);
  await p.screenshot({path:OUTDIR+"/benchlink-phone-menu.png"});
  s0=await snap(p); await p.click("#benchMenu"); await p.waitForTimeout(150);
  ok("phone menu: click closes the menu and writes nothing", !(await p.isVisible("#whoMenu")) && s0===(await snap(p)));
  await go(p,"#comps"); await p.waitForTimeout(150);
  ok("phone: #comps notice fits, no sideways scroll", await noScroll(p) && await p.evaluate(()=>{ const r=document.getElementById("compsMoved").getBoundingClientRect(); return r.left>=0 && r.right<=390; }));
  await p.screenshot({path:OUTDIR+"/benchlink-comps-moved-phone.png"});
  await p.close();

  // ---- 10. Corp Dev on a phone: nav, Site links drawer
  p=await pg({hash:"#deals", vp:{width:390,height:844}, settings:[["links",{benchmarkingUrl:BM, lookupUrl:LK}]]});
  ok("Corp Dev phone: no sideways scroll, tabs fit, nav link hidden", await noScroll(p) && !(await p.isVisible("#benchTab")) && (await p.evaluate(()=>{ const n=document.querySelector("nav.tabs"); return n.scrollWidth<=n.clientWidth+1; })));
  await p.screenshot({path:OUTDIR+"/benchlink-nav-phone.png",clip:{x:0,y:0,width:390,height:160}});
  await p.click('button[data-act="lookup-settings"]'); await p.waitForSelector("#lookupForm"); await p.waitForTimeout(300);
  ok("Corp Dev phone, Site links: no sideways scroll, all three fields", await noScroll(p) && (await p.inputValue("#bm_url"))===BM && await p.isVisible("#agl_url"));
  await p.screenshot({path:OUTDIR+"/benchlink-drawer-phone.png"});
  await p.close();

  // ---- 11. Stored addresses that aren't acceptable give no link; odd ones stay text
  const ODD=`https://bench.example.test/"><svg/onload=window.__xss=1>`;
  const cases=[["javascript:alert(1)",""],["http://bench.example.test/",""],["https://u:p@bench.example.test/",""],["https://bench.example.test/a b",""],[BM+"a".repeat(400),""],
    ["https://bench.example.test/x?secret=1#frag","https://bench.example.test/x"],[ODD,new URL(ODD).href]];
  for(const [raw,want] of cases){
    p=await pg({settings:[["links",{benchmarkingUrl:raw}],["benchmark",{aglUrl:`javascript:window.__xss=1`}]]});
    const href=await p.getAttribute("#benchTab","href"), vis=await p.isVisible("#benchTab");
    if(!want) ok("stored "+raw.slice(0,40)+": no link anywhere", !vis && href===null && !(await p.$("#benchLine")), [vis,href]);
    else ok("stored "+raw.slice(0,40)+": cleaned, kept as text", vis && href===want && (await p.getAttribute("#benchLine a","href"))===want && (await p.$$("svg[onload], header svg, #benchLine svg")).length===0 && (await p.evaluate(()=>window.__xss))===undefined, href);
    ok("stored "+raw.slice(0,30)+": a javascript: AGL value is never a link", (await p.$$('a[href^="javascript"]')).length===0);
    if(raw===ODD){ await go(p,"#comps"); await p.waitForTimeout(100);
      ok("odd address: #comps notice link cleaned, no markup", (await p.getAttribute("#compsMoved a","href"))===want && (await p.evaluate(()=>window.__xss))===undefined);
      await openLinks(p);
      ok("odd address shows in the drawer as typed, not as markup", (await p.inputValue("#bm_url"))===ODD && (await p.$$("#drawerRoot svg")).length===0 && (await p.evaluate(()=>window.__xss))===undefined); }
    await p.close();
  }

  // ---- 12. Settings table missing (0004 not run)
  p=await pg({noSettings:true});
  ok("no settings table: no link, no line", !(await p.isVisible("#benchTab")) && !(await p.$("#benchLine")));
  await openLinks(p);
  ok("no settings table: the drawer says to run 0004", (await txt(p,"#lookupForm")).includes("0004_settings.sql"));
  await p.fill("#bm_url",BM); await p.click('button[data-act="lookup-save"]'); await p.waitForTimeout(200);
  ok("no settings table: saving explains, nothing shown", (await txt(p,"#toastRoot")).includes("Run supabase/migrations/0004_settings.sql") && !(await p.isVisible("#benchTab")));
  await p.close();

  // ---- 13. League table: the same companies before and after, with no edit
  const leagueCase=async(name, settings, want, extra={})=>{
    const q=await pg({hash:"#bankers", settings, ls:[["dealdesk.bankerMode","league"]], ...extra}); await q.waitForTimeout(300);
    const asked=q.fn.filter(f=>f.fn==="league");
    ok("league "+name+": asks for exactly the companies the Comps-era list gave", asked.length===(extra.store?0:1) && (extra.store || JSON.stringify(asked[0].body.companies)===JSON.stringify(want)), asked.map(a=>a.body.companies));
    ok("league "+name+": says how many companies we track, names them", (await txt(q,".lgcos")).startsWith(`Deals involving the ${want.length} companies we track: ${want.join(", ")}.`) && !(await txt(q,"main")).includes("Comps"), await txt(q,".lgcos"));
    return q; };
  // the old page asked for the saved peers (or the default 14) plus the saved extras, deduplicated, at most 40
  await (await leagueCase("with no settings saved", [], DEFAULT14)).close();
  await (await leagueCase("with saved peers and extras", [["benchmark",{peers:["WRB","LSE:HSX","MKL"],aglUrl:AGL_OLD}],["league",{companies:["HCI","LSE:BEZ","wrb x","WRB"]}]], ["WRB","LSE:HSX","MKL","HCI","LSE:BEZ"])).close();
  await (await leagueCase("with extras only", [["league",{companies:["HCI"]}]], [...DEFAULT14,"HCI"])).close();
  const big=Array.from({length:30},(_,i)=>"P"+i), more=Array.from({length:15},(_,i)=>"X"+i);
  await (await leagueCase("capped at 40", [["benchmark",{peers:big}],["league",{companies:more}]], [...big,...more].slice(0,40))).close();
  // a saved league fetch for the old list opens as it is: same list, so not out of date and Kensho isn't asked
  const OLD=["WRB","LSE:HSX","MKL","HCI","LSE:BEZ"];
  p=await leagueCase("saved fetch", [["benchmark",{peers:["WRB","LSE:HSX","MKL"]}],["league",{companies:["HCI","LSE:BEZ"]}]], OLD,
    {store:[["kensho_store","league:3",LEAGUE(OLD)]]});
  ok("league saved fetch: shown, not marked out of date", (await p.$$("table.lgtbl tr.lgrow")).length===1 && !(await p.$(".savednote")));
  // Corp Dev edits: one list, saved as one list
  await p.click('button[data-act="lg-edit"]'); await p.waitForSelector("#lg_list");
  ok("edit: one box with every company we track", (await p.inputValue("#lg_list"))===OLD.join("\n") && !(await p.$("#lg_extra")));
  await p.screenshot({path:OUTDIR+"/benchlink-league-edit.png"});
  await p.fill("#lg_list","wrb, hci\nbad$tick"); await p.click('button[data-act="lg-save"]'); await p.waitForTimeout(200);
  ok("edit: bad ticker refused", (await txt(p,"#toastRoot")).includes("doesn't look like a ticker") && !("list" in (await doc(p,"league"))));
  await p.fill("#lg_list",""); await p.click('button[data-act="lg-save"]'); await p.waitForTimeout(200);
  ok("edit: empty list refused", (await txt(p,"#toastRoot")).includes("between 1 and 40") && !("list" in (await doc(p,"league"))));
  await p.fill("#lg_list",Array.from({length:41},(_,i)=>"T"+i).join(",")); await p.click('button[data-act="lg-save"]'); await p.waitForTimeout(200);
  ok("edit: more than 40 refused", (await txt(p,"#toastRoot")).includes("between 1 and 40") && !("list" in (await doc(p,"league"))));
  const n0=p.fn.length, lg0=await p.evaluate(()=>window.__mock.log.length);
  await p.fill("#lg_list","wrb\nlse:hsx, MKL\nhci\nWRB\nknsl"); await p.click('button[data-act="lg-save"]'); await p.waitForTimeout(500);
  const lgDoc=await doc(p,"league");
  ok("saved as one list: uppercased, deduplicated, old extras key gone", JSON.stringify(lgDoc.list)==='["WRB","LSE:HSX","MKL","HCI","KNSL"]' && !("companies" in lgDoc), lgDoc);
  ok("saving writes the league row only (benchmark row untouched)", (await p.evaluate(n=>window.__mock.log.slice(n).map(l=>l.table+":"+l.id),lg0)).join()==="settings:league" && JSON.stringify((await doc(p,"benchmark")).peers)==='["WRB","LSE:HSX","MKL"]');
  const last=p.fn.slice(n0).filter(f=>f.fn==="league").pop();
  ok("after the edit: fetched for the new list", !!last && JSON.stringify(last.body.companies)==='["WRB","LSE:HSX","MKL","HCI","KNSL"]' && last.body.refresh===true, p.fn.slice(n0));
  ok("after the edit: the line names the new list", (await txt(p,".lgcos")).startsWith("Deals involving the 5 companies we track: WRB, LSE:HSX, MKL, HCI, KNSL."));
  await p.evaluate(async()=>{ window.__mock.store.settings.benchmark.doc.peers=["ZZZ"]; await loadSettings(); render(); }); await p.waitForTimeout(200);
  ok("once saved, the old peers no longer matter", (await txt(p,".lgcos")).startsWith("Deals involving the 5 companies we track: WRB"));
  await p.evaluate(()=>{ S.session.role="ceo"; render(); });
  ok("CEO: league table, no Edit companies", (await p.$$("table.lgtbl tr.lgrow")).length===1 && !(await p.$('button[data-act="lg-edit"]')));
  await p.evaluate(()=>{ S.session.role="corpdev"; render(); });
  await p.setViewportSize({width:390,height:844}); await p.waitForTimeout(150);
  ok("league phone: no sideways scroll", await noScroll(p));
  await p.close();

  ok("the page never made a request to the dashboard or any other example.test site", exReqs.length===0, exReqs);
  ok("no page errors", errs.length===0, errs);
  console.log(`${pass} passed, ${fail} failed`); await b.close(); process.exit(fail?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
