// SNL lookup links: the address setting (settings row "links"), the header link, "Open in SNL lookup" on each deal.
// Every company name, codename and address here is made up; the lookup site is never contacted (links are clicked
// with navigation blocked, and any request to *.example.test is answered locally and recorded as a failure).
const OUTDIR=require("path").join(__dirname,"../out"); require("fs").mkdirSync(OUTDIR,{recursive:true});
const { chromium } = require("playwright"); const fs=require("fs");
const WEB=require("path").join(__dirname,"../../web"); const MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8"); const BASE="http://localhost:8123/";
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };
const LK="https://lookup.example.test/";
const NOTE="Opens the company in SNL lookup. Only the company's name goes, in your browser; nothing about the deal is sent or saved there.";
const now=Date.now();
const NAMES={
  dSp:"Northwind Mutual Insurance Company",
  dAmp:"Fable & Finch Re",
  dSl:"Contoso P/C Holdings",
  dHash:"Tailspin #2 Syndicate",
  dQ:`Quayside "Harbour" Assurance's Fund`,
  dNL:"Ébène Mutuelle 架空保険 Ωmega",
  dAll:`A&B / C #1 "Q" 'S' 東京 ü?x=1&y=%20 + plus+sign`
};
const HOSTILE=`<img src=x onerror="window.__xss=1">&"'`;
const CODES={dSp:"Project Lumen",dAmp:"Project Kestrel",dSl:"Project Juniper",dHash:"Project Marlin",dQ:"Project Osprey",dNL:"Project Quill",dAll:"Project Tundra"};
const dealSeed=[
  ...Object.entries(NAMES).map(([id,target],i)=>["deals",id,{codename:CODES[id],target,stage:"LOI",type:"Acquisition",ev:100+i,gwp:40,lead:"A. Example",ceoSummary:"Made-up summary "+i,nextStep:"Call",updatedAt:now}]),
  ["deals","dNone",{codename:"Project Vesper",stage:"Screening",ev:20,updatedAt:now}],
  ["deals","dBlank",{codename:"Project Ember",target:"   ",stage:"Screening",ev:20,updatedAt:now}],
  ["deals","dHost",{codename:"Project Wren",target:HOSTILE,stage:"NDA signed",ev:30,updatedAt:now}]
];
const lkRow=url=>["settings","links",{lookupUrl:url}];
const lookupReqs=[];
(async()=>{
  const b=await chromium.launch(); const errs=[];
  async function pg(opts={}){
    const ctx=await b.newContext({viewport:opts.vp||{width:1440,height:900},acceptDownloads:true});
    ctx.on("request",r=>{ if(/example\.test/.test(r.url())) lookupReqs.push(r.url()); });
    // context-wide, so even a stray new tab would be answered here and never leave the machine
    await ctx.route("**/*",r=>{const u=r.request().url();
      if(/example\.test/.test(u)) return r.fulfill({status:204,body:""});
      if(u.includes("/functions/v1/")) return r.fulfill({status:404,contentType:"application/json",body:'{"code":"NOT_FOUND","message":"Requested function was not found"}'});
      if(/supabase\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:MOCK});
      if(/config\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:'window.DEALDESK_CONFIG={supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k"};'});
      if(u.startsWith(BASE)) return r.fulfill({contentType:"text/html",body:fs.readFileSync(WEB+"/index.html","utf8")});
      return r.fulfill({status:404,body:""});});
    const p=await ctx.newPage(); p.on("pageerror",e=>errs.push(String(e)));
    const seed=(opts.seed||dealSeed).concat(opts.url!==undefined?[lkRow(opts.url)]:[]);
    await p.addInitScript(([s,ns])=>{ window.__seed=s; if(ns) window.__noSettings=true; },[seed,!!opts.noSettings]);
    await p.goto(BASE+(opts.hash||"#ceo")); await p.waitForTimeout(500);
    // Registered after the page's own click handler, so that runs first; this only stops the browser opening the tab.
    await p.evaluate(()=>document.addEventListener("click",e=>{ const a=e.target.closest&&e.target.closest('a[target="_blank"]'); if(a){ e.preventDefault(); window.__clicked=(window.__clicked||[]).concat(a.getAttribute("href")); } }));
    if(opts.ceo) await p.evaluate(()=>{ S.session.role="ceo"; render(); });
    return p; }
  const txt=(p,sel)=>p.textContent(sel).then(t=>(t||"").replace(/\s+/g," ").trim()).catch(()=>"");
  const go=(p,h)=>p.evaluate(h=>{ location.hash=h; },h).then(()=>p.waitForTimeout(200));
  const closeDr=p=>p.evaluate(()=>{ S.drawer=null; renderDrawer(); });
  const openView=async(p,id)=>{ await p.evaluate(id=>{ S.drawer=null; renderDrawer(); goRecord("deal",id,"view"); },id); await p.waitForTimeout(200); };
  const openEdit=async(p,id)=>{ await p.evaluate(id=>{ S.drawer=null; renderDrawer(); goRecord("deal",id,"edit"); },id); await p.waitForTimeout(200); };
  const dealLinks=p=>p.$$eval("#drawerRoot #lkDeal a",as=>as.map(a=>({v:a.dataset.lk,text:a.textContent.trim(),href:a.getAttribute("href"),target:a.getAttribute("target"),rel:a.getAttribute("rel")})));
  const stored=p=>p.evaluate(()=>{ const r=window.__mock.store.settings.links; return r?r.doc:null; });
  const snap=p=>p.evaluate(()=>{ const ls={}, ss={}; for(let i=0;i<localStorage.length;i++){ const k=localStorage.key(i); ls[k]=localStorage.getItem(k); } for(let i=0;i<sessionStorage.length;i++){ const k=sessionStorage.key(i); ss[k]=sessionStorage.getItem(k); }
    return JSON.stringify({store:window.__mock.store, log:window.__mock.log, ls, ss, channels:window.__mock.channels, tracked:window.__mock.tracked}); });
  const relOk=l=>l.target==="_blank" && String(l.rel).split(/\s+/).includes("noopener") && String(l.rel).split(/\s+/).includes("noreferrer");
  const findOf=h=>decodeURIComponent(h.slice(h.indexOf("?find=")+6));
  const expect=(base,v,name)=>base+"#"+v+"?find="+encodeURIComponent(name);

  // ---- 1. Row not there yet: no links. Corp Dev sets the address from the Deals tab.
  let p=await pg({hash:"#deals"});
  ok("no address yet: no header link", !(await p.isVisible("#lookupBtn")) && (await p.getAttribute("#lookupBtn","href"))===null);
  await openView(p,"dSp");
  ok("no address yet: no deal links", (await p.$$("#drawerRoot #lkDeal a")).length===0 && !(await p.isVisible("#lkDeal")));
  await closeDr(p); await go(p,"#deals");
  ok("Corp Dev: Site links button in the Deals tools", await p.isVisible('.toolbar button[data-act="lookup-settings"]') && (await txt(p,'.toolbar button[data-act="lookup-settings"]'))==="Site links");
  await p.click('.toolbar button[data-act="lookup-settings"]'); await p.waitForSelector("#lookupForm");
  await p.waitForTimeout(300); await p.screenshot({path:OUTDIR+"/lookuplinks-form-desk.png"});
  ok("form: empty address, heading, the note on what a link shares", (await p.inputValue("#lk_url"))==="" && (await txt(p,"#drTitle"))==="Site links" && (await txt(p,"#lookupForm .lknote"))===NOTE, await txt(p,"#lookupForm .lknote"));
  const bad=[
    ["http://lookup.example.test/","must start with https://"],
    ["javascript:alert(1)","must start with https://"],
    ["lookup.example.test","must start with https://"],
    ["ftp://lookup.example.test/","must start with https://"],
    ["https://user:secret@lookup.example.test/","username or password"],
    ["https://user@lookup.example.test/","username or password"],
    ["https://@lookup.example.test/","username or password"],
    ["https://lookup.example.test/a b","can't contain spaces"],
    ["https://lookup.example.test/\tx","can't contain spaces"],
    [LK+"a".repeat(301-LK.length),"too long"]];
  for(const [v,msg] of bad){ await p.fill("#lk_url",v); await p.click('button[data-act="lookup-save"]'); await p.waitForTimeout(120);
    ok("refused: "+v.slice(0,50), (await txt(p,"#toastRoot")).includes(msg) && (await stored(p))===null && await p.isVisible("#lookupForm"), await txt(p,"#toastRoot")); }
  ok("300 characters is the limit (301 refused above)", (LK+"a".repeat(301-LK.length)).length===301);
  const log0=(await p.evaluate(()=>window.__mock.log.length));
  await p.fill("#lk_url","  https://lookup.example.test/snl/?tab=1&who=me#profile?find=x  "); await p.click('button[data-act="lookup-save"]'); await p.waitForTimeout(300);
  let st=await stored(p);
  ok("saved: trimmed, ?... and #... removed", st && st.lookupUrl==="https://lookup.example.test/snl/", st);
  ok("saved doc holds the site addresses only (the other two empty here), plus who saved it", st && Object.keys(st).sort().join(",")==="aglUrl,benchmarkingUrl,lookupUrl,updatedAt,updatedBy,updatedByName" && st.benchmarkingUrl==="" && st.aglUrl==="", st);
  const wrote=await p.evaluate(n=>window.__mock.log.slice(n),log0);
  ok("saving writes one settings row and nothing else", wrote.length===1 && wrote[0].op==="upsert" && wrote[0].table==="settings" && wrote[0].id==="links", wrote);
  ok("form closes and says saved", !(await p.$("#lookupForm")) && (await txt(p,"#toastRoot"))==="Saved");
  ok("header link appears straight away", await p.isVisible("#lookupBtn") && (await p.getAttribute("#lookupBtn","href"))==="https://lookup.example.test/snl/");
  await openView(p,"dSp");
  ok("deal links use the new address", (await dealLinks(p)).map(l=>l.href).join("|")===["statutory","profile","combination"].map(v=>expect("https://lookup.example.test/snl/",v,NAMES.dSp)).join("|"), await dealLinks(p));
  await closeDr(p);
  // a plain address without a trailing ? or #
  await p.click('.toolbar button[data-act="lookup-settings"]'); await p.waitForSelector("#lookupForm");
  ok("form shows the saved address", (await p.inputValue("#lk_url"))==="https://lookup.example.test/snl/");
  await p.fill("#lk_url",LK+"a".repeat(300-LK.length)); await p.click('button[data-act="lookup-save"]'); await p.waitForTimeout(300);
  ok("exactly 300 characters accepted", (await stored(p)).lookupUrl===LK+"a".repeat(300-LK.length), (await stored(p)).lookupUrl.length);
  await p.click('.toolbar button[data-act="lookup-settings"]'); await p.waitForSelector("#lookupForm");
  await p.fill("#lk_url",LK); await p.press("#lk_url","Enter"); await p.waitForTimeout(300);
  ok("Enter saves", (await stored(p)).lookupUrl===LK && !(await p.$("#lookupForm")));
  await p.screenshot({path:OUTDIR+"/lookuplinks-deals.png"});

  // ---- 2. Header link
  ok("header: SNL lookup, opens the address in a new tab without a referrer", (await txt(p,"#lookupBtn"))==="SNL lookup ↗" && (await p.getAttribute("#lookupBtn","href"))===LK && relOk({target:await p.getAttribute("#lookupBtn","target"),rel:await p.getAttribute("#lookupBtn","rel")}));
  await p.click("#whoDot");
  ok("desktop: not repeated in the account menu", await p.isVisible("#whoMenu") && !(await p.isVisible("#lookupMenu")));
  await p.keyboard.press("Escape");

  // ---- 3. Deal links, exact addresses, Corp Dev (read view and editor)
  await go(p,"#ceo");
  ok("CEO view summaries table carries no lookup links (they're in the deal drawer)", (await p.$$("main a[data-lk]")).length===0 && (await p.$$('main a[href*="example.test"]')).length===0);
  for(const [id,name] of Object.entries(NAMES)){
    await openView(p,id);
    const ls=await dealLinks(p);
    ok("view "+id+": three links, Statutory, Profile, Combination", ls.map(l=>l.v+":"+l.text).join("|")==="statutory:Statutory ↗|profile:Profile ↗|combination:Combination ↗", ls);
    ok("view "+id+": exact addresses", ls.length===3 && ls.every(l=>l.href===expect(LK,l.v,name)), ls.map(l=>l.href));
    ok("view "+id+": the part after find= decodes to the name exactly", ls.length===3 && ls.every(l=>findOf(l.href)===name), ls.map(l=>findOf(l.href)));
    ok("view "+id+": nothing before the # but the address", ls.every(l=>l.href.startsWith(LK+"#") && new URL(l.href).pathname==="/" && new URL(l.href).search===""), ls.map(l=>l.href));
    ok("view "+id+": no codename, stage or figures in the link", ls.every(l=>!l.href.includes(encodeURIComponent(CODES[id])) && !/LOI|Project|d[A-Z]/.test(l.href.slice(LK.length).replace(encodeURIComponent(name),""))), ls.map(l=>l.href));
    ok("view "+id+": new tab, noopener noreferrer", ls.every(relOk), ls);
  }
  { await openView(p,"dAll"); const pl=await dealLinks(p);
    ok("a plus sign goes as %2B, never a bare + (the lookup site decodes a bare + as a plus too, but %2B is unambiguous)", pl.length===3 && pl.every(l=>{ const f=l.href.slice(l.href.indexOf("?find=")+6); return f.includes("%2B") && !f.includes("+") && !f.includes(" "); }), pl.map(l=>l.href)); }
  ok("label reads Open in SNL lookup, in the drawer heading", (await txt(p,"#drawerRoot .drawer-h #lkDeal .lkh"))==="Open in SNL lookup");
  await p.screenshot({path:OUTDIR+"/lookuplinks-drawer.png"});
  for(const id of ["dNone","dBlank"]){ await openView(p,id);
    ok(id+": no company name, no links", (await p.$$("#drawerRoot #lkDeal a")).length===0 && !(await p.isVisible("#lkDeal")) && !(await txt(p,"#drawerRoot")).includes("SNL lookup")); }
  await openView(p,"dHost");
  let hl=await dealLinks(p);
  ok("hostile name: kept as text, links carry it encoded", hl.length===3 && hl.every(l=>l.href===expect(LK,l.v,HOSTILE) && findOf(l.href)===HOSTILE) && (await txt(p,"#drTitle")).includes(HOSTILE) && (await p.$$("#drawerRoot img")).length===0 && (await p.evaluate(()=>window.__xss))===undefined, hl);
  // editor (Corp Dev in production)
  await closeDr(p); await go(p,"#deals"); await p.click('tr[data-id="dAmp"] td:first-child',{position:{x:6,y:6}}); await p.waitForSelector("#dealForm");
  hl=await dealLinks(p);
  ok("editor: the same three links, Combination included", hl.map(l=>l.v).join(",")==="statutory,profile,combination" && hl.every(l=>l.href===expect(LK,l.v,NAMES.dAmp) && relOk(l)), hl);
  ok("editor: the links sit outside the form fields", (await p.$$("#dealForm #lkDeal")).length===0 && (await p.$$(".drawer-h #lkDeal")).length===1);
  // settings that arrive (or change) while the editor is open fill in place, keeping what's typed
  await p.fill("#f_nextStep","Typed, not saved");
  await p.evaluate(async()=>{ window.__mock.store.settings.links.doc.lookupUrl="https://lookup.example.test/v2/"; await loadSettings(); });
  hl=await dealLinks(p);
  ok("editor: links refresh in place, typing kept", hl.length===3 && hl[0].href===expect("https://lookup.example.test/v2/","statutory",NAMES.dAmp) && (await p.inputValue("#f_nextStep"))==="Typed, not saved", hl);
  await p.evaluate(async()=>{ window.__mock.store.settings.links.doc.lookupUrl="https://lookup.example.test/"; await loadSettings(); });
  await closeDr(p); await go(p,"#deals");

  // ---- 4. Clicking writes nothing, sends nothing
  await openView(p,"dAll");
  let s0=await snap(p); const h0=await p.evaluate(()=>location.hash);
  for(const v of ["statutory","profile","combination"]) await p.click(`#lkDeal a[data-lk="${v}"]`);
  await p.$eval("#lookupBtn",a=>a.click());  // DOM click: the drawer's scrim covers the header await p.waitForTimeout(300);
  let s1=await snap(p);
  ok("clicks: no table write, no history row, no realtime message, nothing in browser storage", s0===s1);
  ok("clicks: the four links were followed (and blocked here)", (await p.evaluate(()=>window.__clicked||[])).length===4, await p.evaluate(()=>window.__clicked));
  ok("clicks: no toast, drawer still open, address bar unchanged", !(await txt(p,"#toastRoot")) && await p.isVisible("#lkDeal") && (await p.evaluate(()=>location.hash))===h0);

  // ---- 5. Not in the Copilot brief or any export
  const brief=await p.evaluate(()=>copilotBrief());
  ok("Copilot brief: no address, no links", brief.includes(NAMES.dSp) && !brief.includes("example.test") && !brief.includes("SNL"), brief.slice(0,200));
  await closeDr(p); await go(p,"#deals");
  const [dl]=await Promise.all([p.waitForEvent("download",{timeout:15000}), p.click('button[data-act="export"]')]);
  const cf=OUTDIR+"/lookuplinks.csv"; await dl.saveAs(cf); const csv=fs.readFileSync(cf,"utf8");
  ok("CSV export: no address, no links", csv.includes("Northwind Mutual") && !csv.includes("example.test") && !csv.includes("SNL") && !csv.includes("find="));
  await p.evaluate(()=>{ setCeoMode("slide"); }); await go(p,"#ceo");
  ok("pipeline slide: no address, no links", (await p.$$("table.pslide")).length===1 && !(await txt(p,"main")).includes("SNL") && (await p.$$('main a[href*="example.test"]')).length===0);
  await p.evaluate(()=>{ setCeoMode("dash"); render(); });
  const src=await p.evaluate(()=>["copilotBrief","exportCSV","exportBoardPack","exportPipelineSlide","pipelineSlideHTML","icsNextStep"].map(f=>[f,typeof window[f]==="function" && !/lookup|LOOKUP|settings\.links/.test(String(window[f]))]));
  ok("board pack, pipeline slide, CSV, calendar and brief code never read the address", src.every(x=>x[1]), src);

  // ---- 6. Clearing removes every link
  await go(p,"#deals"); await p.click('.toolbar button[data-act="lookup-settings"]'); await p.waitForSelector("#lookupForm");
  await p.fill("#lk_url",""); await p.click('button[data-act="lookup-save"]'); await p.waitForTimeout(300);
  st=await stored(p);
  ok("cleared: saved empty, says so", st && st.lookupUrl==="" && (await txt(p,"#toastRoot"))==="Site links removed", st);
  ok("cleared: header link gone", !(await p.isVisible("#lookupBtn")) && (await p.getAttribute("#lookupBtn","href"))===null);
  await openView(p,"dSp");
  ok("cleared: deal links gone", (await p.$$("#drawerRoot #lkDeal a")).length===0);
  await p.close();

  // ---- 7. CEO login
  p=await pg({url:LK, ceo:true});
  ok("CEO: header link shown", await p.isVisible("#lookupBtn") && (await p.getAttribute("#lookupBtn","href"))===LK);
  ok("CEO: no form button anywhere", (await p.$$('[data-act="lookup-settings"]')).length===0 && !(await p.isVisible("#tabDeals")));
  await p.evaluate(()=>{ const x=document.createElement("button"); x.dataset.act="lookup-settings"; x.id="fakeLk"; document.body.appendChild(x); });
  await p.$eval("#fakeLk",x=>x.click()); await p.waitForTimeout(150);
  ok("CEO: the form can't be opened", !(await p.$("#lookupForm")));
  await p.evaluate(()=>document.getElementById("fakeLk").remove());
  await go(p,"#deal/dQ");
  let cl=await dealLinks(p);
  ok("CEO: read view with Statutory and Profile only, no Combination", !(await p.$("#dealForm")) && cl.map(l=>l.v).join(",")==="statutory,profile" && (await p.$$('#drawerRoot a[data-lk="combination"]')).length===0 && !(await txt(p,"#drawerRoot")).includes("Combination"), cl);
  ok("CEO: exact addresses and attributes", cl.every(l=>l.href===expect(LK,l.v,NAMES.dQ) && findOf(l.href)===NAMES.dQ && relOk(l)), cl);
  s0=await snap(p);
  for(const v of ["statutory","profile"]) await p.click(`#lkDeal a[data-lk="${v}"]`);
  await p.$eval("#lookupBtn",a=>a.click());  // DOM click: the drawer's scrim covers the header await p.waitForTimeout(250);
  ok("CEO clicks write nothing", s0===(await snap(p)));
  await p.screenshot({path:OUTDIR+"/lookuplinks-ceo-drawer.png"});
  // phone
  await p.setViewportSize({width:390,height:844}); await p.waitForTimeout(200);
  ok("CEO phone, drawer open: no sideways scroll, links fit", (await p.evaluate(()=>document.documentElement.scrollWidth))<=390 && (await p.evaluate(()=>{ const r=document.getElementById("lkDeal").getBoundingClientRect(); return r.right<=390 && r.left>=0; })));
  await p.screenshot({path:OUTDIR+"/lookuplinks-phone-drawer.png"});
  await closeDr(p); await go(p,"#ceo");
  ok("CEO phone: no sideways scroll; header button folds into the account menu", (await p.evaluate(()=>document.documentElement.scrollWidth))<=390 && !(await p.isVisible("#lookupBtn")));
  await p.click("#whoDot"); await p.waitForTimeout(100);
  ok("phone menu: SNL lookup item, same address, new tab", await p.isVisible("#lookupMenu") && (await p.getAttribute("#lookupMenu","href"))===LK && relOk({target:await p.getAttribute("#lookupMenu","target"),rel:await p.getAttribute("#lookupMenu","rel")}));
  await p.screenshot({path:OUTDIR+"/lookuplinks-phone-menu.png"});
  s0=await snap(p); await p.click("#lookupMenu"); await p.waitForTimeout(150);
  ok("phone menu: click closes the menu and writes nothing", !(await p.isVisible("#whoMenu")) && s0===(await snap(p)));
  await p.close();

  // ---- 8. Corp Dev on a phone
  p=await pg({url:LK, hash:"#deals", vp:{width:390,height:844}});
  ok("Corp Dev phone, Deals: no sideways scroll, form button shown", (await p.evaluate(()=>document.documentElement.scrollWidth))<=390 && await p.isVisible('button[data-act="lookup-settings"]'));
  await p.click('tr[data-id="dAll"] td:first-child',{position:{x:6,y:6}}); await p.waitForSelector("#dealForm");
  ok("Corp Dev phone, editor: three links, no sideways scroll", (await dealLinks(p)).length===3 && (await p.evaluate(()=>document.documentElement.scrollWidth))<=390);
  await p.waitForTimeout(300); await p.screenshot({path:OUTDIR+"/lookuplinks-phone-editor.png"});
  await closeDr(p); await go(p,"#deals");
  await p.click('button[data-act="lookup-settings"]'); await p.waitForSelector("#lookupForm");
  ok("Corp Dev phone, form: no sideways scroll", (await p.evaluate(()=>document.documentElement.scrollWidth))<=390);
  await p.waitForTimeout(300); await p.screenshot({path:OUTDIR+"/lookuplinks-phone-form.png"});
  await p.close();

  // ---- 9. Stored addresses that aren't acceptable (written another way) give no links; odd ones stay text
  const ODD=`https://lookup.example.test/"><svg/onload=window.__xss=1>`;
  const cases=[
    ["javascript:alert(1)",""],
    ["http://lookup.example.test/",""],
    ["https://u:p@lookup.example.test/",""],
    ["https://lookup.example.test/a b",""],
    [LK+"a".repeat(400),""],
    ["https://lookup.example.test/x?secret=1#frag","https://lookup.example.test/x"],
    [ODD,new URL(ODD).href]];
  for(const [raw,want] of cases){
    p=await pg({url:raw});
    const hv=await p.isVisible("#lookupBtn"), href=await p.getAttribute("#lookupBtn","href");
    await openView(p,"dSp"); const ls=await dealLinks(p);
    if(!want) ok("stored "+raw.slice(0,40)+": no links anywhere", !hv && href===null && ls.length===0, [hv,href,ls]);
    else ok("stored "+raw.slice(0,40)+": cleaned, kept as text", hv && href===want && ls.length===3 && ls.every(l=>l.href===expect(want,l.v,NAMES.dSp)) && (await p.$$("svg[onload], #drawerRoot svg, header svg")).length===0 && (await p.evaluate(()=>window.__xss))===undefined, [href,ls]);
    if(raw===ODD){ await closeDr(p); await go(p,"#deals"); await p.click('button[data-act="lookup-settings"]'); await p.waitForSelector("#lookupForm");
      ok("odd stored address shows in the form as typed, not as markup", (await p.inputValue("#lk_url"))===ODD && (await p.$$("#drawerRoot svg")).length===0 && (await p.evaluate(()=>window.__xss))===undefined); }
    await p.close();
  }

  // ---- 10. Example data (no deals or bankers yet): the links work on the example rows, nothing is written
  p=await pg({url:LK, seed:[]});
  ok("example data: banner shown", (await txt(p,".banner")).includes("No deals yet"));
  s0=await snap(p);
  await openView(p,"xd1"); const ex=await dealLinks(p);
  const exName=await p.evaluate(()=>DEMO.deals.find(d=>d.id==="xd1").target);
  ok("example data: links on an example deal use its company name", ex.length===3 && ex.every(l=>l.href===expect(LK,l.v,exName)), ex);
  await p.click('#lkDeal a[data-lk="profile"]'); await p.waitForTimeout(150);
  ok("example data: nothing written", s0===(await snap(p)));
  await closeDr(p); await go(p,"#deals");
  ok("example data: Corp Dev still has the form button", await p.isVisible('button[data-act="lookup-settings"]'));
  await p.close();

  // ---- 11. Settings table missing (0004 not run)
  p=await pg({url:LK, noSettings:true});
  ok("no settings table: no header link", !(await p.isVisible("#lookupBtn")));
  await openView(p,"dSp");
  ok("no settings table: no deal links", (await p.$$("#drawerRoot #lkDeal a")).length===0);
  await closeDr(p); await go(p,"#deals"); await p.click('button[data-act="lookup-settings"]'); await p.waitForSelector("#lookupForm");
  ok("no settings table: the form says to run 0004", (await txt(p,"#lookupForm")).includes("0004_settings.sql"));
  await p.fill("#lk_url",LK); await p.click('button[data-act="lookup-save"]'); await p.waitForTimeout(200);
  ok("no settings table: saving explains, nothing shown", (await txt(p,"#toastRoot")).includes("Run supabase/migrations/0004_settings.sql") && !(await p.isVisible("#lookupBtn")));
  await p.close();

  ok("the page never made a request to the lookup site", lookupReqs.length===0, lookupReqs);
  ok("no page errors", errs.length===0, errs);
  console.log(`${pass} passed, ${fail} failed`); await b.close(); process.exit(fail?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
