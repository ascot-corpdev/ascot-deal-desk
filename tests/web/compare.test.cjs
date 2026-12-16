// Compare deals side by side: picking on the Deals table and the CEO view's deal summaries (the tick, the bar, a fifth
// pick refused, Clear, keyboard), the comparison at #compare/<ids> (columns in the order picked, every row with the
// page's own wording and numbers, n/d, highest and lowest, the bars, More, Differences only, opening and removing a
// deal, one deal left), bookmarks with ids that are gone or too many, the key dates hook, Copy as table (both types
// read back from the clipboard), Download slide (.pptx), the CEO login (sees what the deal view shows, writes nothing),
// example data, an empty tracker, old deals without the newer fields, someone else saving or deleting while it's open,
// 300 deals, phone widths, and that nothing is stored or sent. Every deal, company, person and figure here is made up.
const OUTDIR=require("path").join(__dirname,"../out"); require("fs").mkdirSync(OUTDIR,{recursive:true});
const { chromium } = require("playwright"); const fs=require("fs"), path=require("path");
const WEB=path.join(__dirname,"../../web"); const MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8"); const BASE="http://localhost:8123/";
const PPTX=fs.readFileSync(path.join(__dirname,"../../node_modules/pptxgenjs/dist/pptxgen.bundle.js"),"utf8");
const SHOTS=process.env.CMP_SHOTS||require("path").join(__dirname,"../out/shots");
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };

const DAY=86400000, now=Date.now(), iso=ms=>{ const d=new Date(ms); return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10); };
const HOSTILE='<img src=x onerror="window.__xss=1">Harbor & "Co"';
const LONG="Specialty carrier with a clean book and a strong underwriting team. Price talks are at the top of the range; the seller wants a quick signing before year end, which suits our planning cycle.";
const SEED=[
  ["deals","d1",{codename:"Project Lumen",target:"Calloway Insurance Co",type:"Acquisition",sector:"Specialty casualty",ownership:"PE-backed",hq:"Example City",stage:"LOI",priority:"High",origin:"Banker-led",process:"Bilateral",vision2030:"Quick hit",lead:"A. Chen",
    ev:120,gwp:80,equity:60,netIncome:10,stake:100,cor:94.5,nextStep:"Bid letter",nextStepDate:iso(now+20*DAY),ceoSummary:LONG,keyRisks:"Reserve adequacy.",sellsideAdvisor:"Example Advisory LLC",bankerIds:["b1"],links:[],loiDate:iso(now+5*DAY),updatedAt:now-DAY,stageSince:now-12*DAY}],
  ["deals","d2",{codename:"Project Summit",target:"Tarrow Mutual",type:"Acquisition",sector:"Property",ownership:"Mutual",hq:"Example Town",stage:"Diligence",priority:"High",origin:"Proprietary",lead:"Ann Lee",
    ev:340,gwp:200,equity:150,netIncome:-5,stake:60,nextStep:"Reserve review",nextStepDate:iso(now-2*DAY),ceoSummary:"Mutual looking for a partner.",keyRisks:"Regulatory timing.",bankerIds:[],links:[],updatedAt:now-DAY,stageSince:now-3*DAY,
    workstreams:[{id:"w1",due:"",name:"Legal",note:"",owner:"",status:"Done"},{id:"w2",due:iso(now-1*DAY),name:"Tax",note:"",owner:"",status:"At risk"},{id:"w3",due:"",name:"Claims",note:"",owner:"",status:"Not started"}]}],
  // an old deal: none of the newer fields, no stage start (counted from when it was added)
  ["deals","d3",{codename:"Project Cedar",target:"Northwind Holdings",type:"MGA / program",stage:"Screening",ev:40,nextStep:"Intro call",createdAt:now-40*DAY,updatedAt:now-DAY}],
  ["deals","d4",{codename:"Project Harbor",target:HOSTILE,type:"Acquisition",stage:"LOI",ev:"",updatedAt:now-DAY}],
  ["deals","d5",{codename:"Project Atlas",target:"Example Syndicate",type:"Acquisition",stage:"NDA signed",ev:220,updatedAt:now-DAY}],
  ["bankers","b1",{name:"Jamie Example",firm:"Example Partners",relationship:"Active"}]];
const SECRETS=["Calloway Insurance Co","Tarrow Mutual","Project Lumen","Reserve adequacy"];   // must never leave the page

(async()=>{
  fs.mkdirSync(SHOTS,{recursive:true});
  const b=await chromium.launch(); const errs=[], stray=[], fnCalls=[], posts=[];
  async function pg(opts={}){
    const phone=!!opts.vp && opts.vp.width<700;   // a phone: touch, no hover
    const ctx=await b.newContext({viewport:opts.vp||{width:1440,height:900}, acceptDownloads:true, ...(phone?{isMobile:true, hasTouch:true}:{})});
    await ctx.grantPermissions(["clipboard-read","clipboard-write"],{origin:"http://localhost:8123"});
    const p=await ctx.newPage(); p.on("pageerror",e=>errs.push(String(e)));
    p.libs=0;
    await ctx.route("**/*",r=>{ const u=r.request().url(), body=r.request().postData()||"";
      if(body) posts.push(u+" "+body);
      if(u.includes("/functions/v1/")){ fnCalls.push(u+" "+body); return r.fulfill({status:404,contentType:"application/json",body:'{"code":"NOT_FOUND"}'}); }
      if(u==="https://cdn.jsdelivr.net/npm/pptxgenjs@4.0.1/dist/pptxgen.bundle.js"){ p.libs++; return r.fulfill({contentType:"application/javascript",body:PPTX}); }
      if(/supabase\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:MOCK});
      if(/config\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:'window.DEALDESK_CONFIG={supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k"};'});
      if(u.startsWith(BASE)) return r.fulfill({contentType:"text/html",body:fs.readFileSync(WEB+"/index.html","utf8")});
      if(/google\.com\/s2\/favicons/.test(u)) return r.fulfill({status:404,body:""});
      stray.push(u); return r.fulfill({status:404,body:""}); });
    await p.addInitScript(s=>{ window.__seed=s; },opts.seed||SEED);
    if(opts.init) await p.addInitScript(opts.init);
    await p.goto(BASE+(opts.hash||"#deals")); await p.waitForTimeout(500);
    if(opts.ceo) await p.evaluate(h=>{ S.session.role="ceo"; S.ceoFold.deals=true; if(location.hash===h) route(); else location.hash=h; }, opts.ceoHash||"#ceo");
    await p.waitForTimeout(150);
    return p; }
  const txt=(p,sel)=>p.textContent(sel).then(t=>(t||"").replace(/\s+/g," ").trim()).catch(()=>"");
  const writes=p=>p.evaluate(()=>window.__mock.log.filter(l=>["insert","update","upsert","delete"].includes(l.op)).length);
  const noScroll=p=>p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth);
  const shot=async(p,name,sel,full)=>{ if(sel) await p.evaluate(s=>document.querySelector(s)?.scrollIntoView({block:"start"}),sel); await p.waitForTimeout(150);
    await p.screenshot({path:path.join(OUTDIR,name), fullPage:!!full}); fs.copyFileSync(path.join(OUTDIR,name), path.join(SHOTS,name)); };
  const pick=async(p,id)=>{ await p.click(`[data-act="cmp-pick"][data-id="${id}"]`); await p.waitForTimeout(60); };
  const cols=p=>p.$$eval(".cmptbl thead .cmpopen",x=>x.map(e=>e.textContent.trim()));
  const rowLabels=p=>p.$$eval(".cmptbl tbody tr[data-k] th",x=>x.map(e=>e.firstChild.textContent.trim()));
  const cells=(p,k)=>p.$$eval(`.cmptbl tr[data-k="${k}"] td`,x=>x.map(e=>e.innerText.replace(/\s+/g," ").trim()));
  const readClip=p=>p.evaluate(async()=>{ const out={}; for(const it of await navigator.clipboard.read()) for(const t of it.types) out[t]=await (await it.getType(t)).text(); return out; });
  const lsKeys=p=>p.evaluate(()=>{ const o={}; for(let i=0;i<localStorage.length;i++){ const k=localStorage.key(i); o[k]=localStorage.getItem(k); } for(let i=0;i<sessionStorage.length;i++){ const k=sessionStorage.key(i); o["s:"+k]=sessionStorage.getItem(k); } return JSON.stringify(o); });

  // ---- 1. Deals tab (Corp Dev): rows clean until a pick, the tick, the bar
  let p=await pg();
  await p.evaluate(()=>window.__mock.log.length=0);
  ok("deals: a tick on every row, named for the deal", (await p.$$('#view [data-act="cmp-pick"]')).length===5 && (await p.getAttribute('[data-act="cmp-pick"][data-id="d1"]',"aria-label"))==="Compare Project Lumen");
  ok("deals: nothing picked, so the table is marked idle and no bar shows", !!(await p.$("table.cards.cmpidle")) && !(await p.$(".cmpbar")));
  ok("deals: idle ticks are hidden until the row is hovered or focused", await p.evaluate(()=>getComputedStyle(document.querySelector('[data-act="cmp-pick"][data-id="d1"]')).opacity==="0"));
  await p.hover('tr[data-id="d1"]'); await p.waitForTimeout(50);
  ok("deals: hovering the row shows its tick", await p.evaluate(()=>getComputedStyle(document.querySelector('[data-act="cmp-pick"][data-id="d1"]')).opacity==="1"));
  await shot(p,"compare-deals-idle-desk.png");
  await pick(p,"d1");
  ok("one pick: the bar says so and asks for one more; Compare is off", (await txt(p,".cmpbar"))==="1 picked: Project Lumen. Pick one more to compare. CompareClear" && await p.isDisabled('.cmpbar [data-act="cmp-go"]'), await txt(p,".cmpbar"));
  ok("one pick: the tick is pressed and keeps the focus", (await p.getAttribute('[data-act="cmp-pick"][data-id="d1"]',"aria-pressed"))==="true" && await p.evaluate(()=>document.activeElement.dataset.id==="d1" && document.activeElement.dataset.act==="cmp-pick"));
  ok("one pick: the rows show their ticks", !(await p.$("table.cards.cmpidle")) && await p.evaluate(()=>getComputedStyle(document.querySelector('[data-act="cmp-pick"][data-id="d3"]')).opacity==="1"));
  await p.waitForTimeout(80);
  ok("one pick: said aloud", (await txt(p,"#cmpLive")).startsWith("Project Lumen picked to compare. 1 picked") && (await p.getAttribute("#cmpLive","aria-live"))==="polite");
  // keyboard: Tab from the row to its tick and press Space
  await p.focus('tr[data-id="d2"]'); await p.keyboard.press("Tab");
  ok("keyboard: Tab from a row reaches its tick", await p.evaluate(()=>document.activeElement.dataset.act==="cmp-pick" && document.activeElement.dataset.id==="d2"));
  await p.keyboard.press("Space"); await p.waitForTimeout(80);
  ok("two picks: the bar names them in the order picked", (await txt(p,".cmpbar"))==="2 picked: Project Lumen, Project Summit. CompareClear" && !(await p.isDisabled('.cmpbar [data-act="cmp-go"]')), await txt(p,".cmpbar"));
  await pick(p,"d3"); await pick(p,"d4");
  await pick(p,"d5");
  ok("a fifth pick is refused with a short message", (await txt(p,"#toastRoot"))==="You can compare up to 4 deals. Untick one first." && (await p.getAttribute('[data-act="cmp-pick"][data-id="d5"]',"aria-pressed"))==="false" && (await txt(p,".cmpbar")).startsWith("4 picked:"));
  await pick(p,"d4");
  ok("untick: back to three", (await txt(p,".cmpbar")).startsWith("3 picked: Project Lumen, Project Summit, Project Cedar.") && (await p.getAttribute('[data-act="cmp-pick"][data-id="d4"]',"aria-pressed"))==="false");
  await p.click('[data-act="dfilter"][data-v="LOI"]'); await p.waitForTimeout(80);
  ok("picks stay when the filter hides a picked row", (await txt(p,".cmpbar")).startsWith("3 picked: Project Lumen, Project Summit, Project Cedar."));
  await p.click('[data-act="dfilter"][data-v="active"]'); await p.waitForTimeout(80);
  await shot(p,"compare-deals-picked-desk.png");
  ok("picking writes nothing and changes no address", (await writes(p))===0 && (await p.evaluate(()=>location.hash))==="#deals");

  // ---- 2. The comparison
  await p.click('.cmpbar [data-act="cmp-go"]'); await p.waitForTimeout(250);
  ok("compare: the address holds the picks, in order", (await p.evaluate(()=>location.hash))==="#compare/d1,d2,d3");
  ok("compare: the title has the focus", await p.evaluate(()=>document.activeElement.id==="cmpTitle"));
  ok("compare: no tab marked current", await p.evaluate(()=>[...document.querySelectorAll("nav.tabs a[data-view]")].every(a=>a.getAttribute("aria-current")!=="page")));
  ok("compare: one column per deal, in the order picked", JSON.stringify(await cols(p))==='["Project Lumen","Project Summit","Project Cedar"]', await cols(p));
  const labels=await rowLabels(p);
  ok("compare: the rows, in order", labels.join("|")==="Target|Internal or External|Deal type|Sector|Ownership|HQ|Stage|Time in stage|Priority|V2030 category|Origin|Process|Valuation ($M, 100%)|GWP ($M)|Equity ($M)|Net income ($M, LTM)|Stake|Combined ratio|P/BV (derived)|P/E (derived)|Next step|Next key date|Diligence|Key risks|CEO summary|Sell-side advisor|Bankers", labels.join("|"));   // no Deal lead: SHOW_DEAL_LEAD is off
  ok("compare: section bands", (await p.$$eval(".cmptbl tr.cmpband",x=>x.map(e=>e.textContent.trim()))).join("|")==="Company|Status|Economics|Next|Commentary|Advisors");
  ok("row: target", JSON.stringify(await cells(p,"target"))==='["Calloway Insurance Co","Tarrow Mutual","Northwind Holdings"]');
  ok("row: Internal or External as the page's tags", JSON.stringify(await cells(p,"track"))==='["External","External","Internal"]' && (await p.$$('.cmptbl tr[data-k="track"] .trk')).length===3);
  ok("row: deal type, sector, ownership, HQ with n/d for the old deal", JSON.stringify(await cells(p,"type"))==='["Acquisition","Acquisition","MGA / program"]' && JSON.stringify(await cells(p,"sector"))==='["Specialty casualty","Property","n/d"]'
    && JSON.stringify(await cells(p,"ownership"))==='["PE-backed","Mutual","n/d"]' && JSON.stringify(await cells(p,"hq"))==='["Example City","Example Town","n/d"]');
  ok("row: stage as the page's stage tags", JSON.stringify(await cells(p,"stage"))==='["LOI","Diligence","Screening"]' && (await p.$$('.cmptbl tr[data-k="stage"] .pill')).length===3);
  ok("row: time in stage, the old deal counted from when it was added", JSON.stringify(await cells(p,"age"))==='["12 days","3 days","40+ days"]', await cells(p,"age"));
  ok("row: priority, V2030 category (a tag), origin, process; no lead row while the lead is hidden", JSON.stringify(await cells(p,"priority"))==='["High","High","n/d"]' && JSON.stringify(await cells(p,"vision"))==='["Quick hit","n/d","n/d"]' && (await p.$$('.cmptbl tr[data-k="vision"] .v2tag')).length===1
    && JSON.stringify(await cells(p,"origin"))==='["Banker-led","Proprietary","n/d"]' && JSON.stringify(await cells(p,"process"))==='["Bilateral","n/d","n/d"]' && (await p.$$('.cmptbl tr[data-k="lead"]')).length===0 && !/A\. Chen|Ann Lee/.test(await p.innerText(".cmptbl")));
  await p.evaluate(()=>{ SHOW_DEAL_LEAD=true; render(); }); await p.waitForTimeout(150);
  ok("row: the Deal lead row comes back after Process when SHOW_DEAL_LEAD is on", (await rowLabels(p)).join("|").includes("|Process|Deal lead|Valuation ($M, 100%)|") && JSON.stringify(await cells(p,"lead"))==='["A. Chen","Ann Lee","n/d"]', await rowLabels(p));
  await p.evaluate(()=>{ SHOW_DEAL_LEAD=false; render(); }); await p.waitForTimeout(150);
  const helpers=await p.evaluate(()=>{ const ds=["d1","d2","d3"].map(i=>S.deals.find(d=>d.id===i)); return {ev:ds.map(d=>money(d.ev)), pb:ds.map(d=>multS(dealPB(d),2)), pe:ds.map(d=>multS(dealPE(d),1))}; });
  const num=async k=>(await cells(p,k)).map(s=>s.replace(/ (HIGHEST|LOWEST)$/i,""));
  ok("numbers: the page's own formats (money, multiples)", JSON.stringify(await num("ev"))===JSON.stringify(helpers.ev) && JSON.stringify(await num("pb"))===JSON.stringify(helpers.pb) && JSON.stringify(await num("pe"))===JSON.stringify(helpers.pe), [await num("ev"), helpers]);
  ok("numbers: valuation, GWP, equity, net income, stake, combined ratio", JSON.stringify(await num("ev"))==='["$120M","$340M","$40M"]' && JSON.stringify(await num("gwp"))==='["$80M","$200M","n/d"]'
    && JSON.stringify(await num("netIncome"))==='["$10M","-$5.0M","n/d"]' && JSON.stringify(await num("stake"))==='["100%","60%","n/d"]' && JSON.stringify(await num("cor"))==='["94.5%","n/d","n/d"]');
  ok("numbers: P/BV and P/E derived, n/d without the figures", JSON.stringify(await num("pb"))==='["2.00x","2.27x","n/d"]' && JSON.stringify(await num("pe"))==='["12.0x","n/d","n/d"]');
  const marks=await p.$$eval('.cmptbl tr[data-k="ev"] td',x=>x.map(e=>(e.querySelector(".cmphl")||{}).textContent||""));
  ok("numbers: highest and lowest marked quietly, not best and worst", JSON.stringify(marks)==='["","Highest","Lowest"]' && !/best|worst/i.test(await txt(p,".cmptbl")), marks);
  const bars=await p.$$eval('.cmptbl tr[data-k="ev"] .cmpmeter i',x=>x.map(e=>e.style.width));
  ok("numbers: a bar relative to the largest", JSON.stringify(bars)==='["35%","100%","12%"]' && (await p.getAttribute('.cmptbl tr[data-k="ev"] .cmpmeter',"aria-hidden"))==="true", bars);
  ok("numbers: a negative figure gets a muted bar; n/d gets none", (await p.$$('.cmptbl tr[data-k="netIncome"] .cmpmeter i.neg')).length===1 && (await p.$$('.cmptbl tr[data-k="gwp"] .cmpmeter')).length===2);
  ok("numbers: one figure in a row is not marked high or low", (await p.$$('.cmptbl tr[data-k="cor"] .cmphl')).length===0);
  ok("row: next step and its date, overdue marked", JSON.stringify(await cells(p,"next"))===JSON.stringify(["Bid letter "+await p.evaluate(d=>fmtDate(d),iso(now+20*DAY)), "Reserve review Overdue: "+await p.evaluate(d=>fmtDate(d),iso(now-2*DAY)), "Intro call"]), await cells(p,"next"));
  ok("row: the next key date, from the key dates feature (label and date)", await p.evaluate(d=>{ const c=[...document.querySelectorAll('tr[data-k="keydate"] td')].map(x=>x.textContent.replace(/\s+/g," ").trim()); return c.length===3 && /^LOI\b/.test(c[0]) && c[0].endsWith(fmtDate(d)) && c[1]==="n/d" && c[2]==="n/d"; },iso(now+5*DAY)), await cells(p,"keydate"));
  ok("row: the diligence summary line", JSON.stringify(await cells(p,"ws"))==='["n/d","1 of 3 done, 1 at risk; 1 late","n/d"]', await cells(p,"ws"));
  ok("row: key risks, sell-side advisor, bankers by name", JSON.stringify(await cells(p,"risks"))==='["Reserve adequacy.","Regulatory timing.","n/d"]' && JSON.stringify(await cells(p,"sellside"))==='["Example Advisory LLC","n/d","n/d"]' && JSON.stringify(await cells(p,"bankers"))==='["Jamie Example (Example Partners)","n/d","n/d"]');
  ok("row: n/d shown muted", (await p.$$eval('.cmptbl tr[data-k="sector"] td .t2',x=>x.map(e=>e.textContent))).join()==="n/d");
  // More
  ok("CEO summary: clipped, with More", !!(await p.$('.cmptbl tr[data-k="summary"] .cmpclamp')) && (await p.getAttribute('[data-act="cmp-more"][data-k="summary"]',"aria-expanded"))==="false" && !(await p.$('[data-act="cmp-more"][data-k="risks"]')));
  await p.click('[data-act="cmp-more"][data-k="summary"]'); await p.waitForTimeout(80);
  ok("More: the row opens in full, focus stays", !(await p.$('.cmptbl tr[data-k="summary"] .cmpclamp')) && (await p.getAttribute('[data-act="cmp-more"][data-k="summary"]',"aria-expanded"))==="true" && (await txt(p,'[data-act="cmp-more"][data-k="summary"]')).startsWith("Less") && await p.evaluate(()=>document.activeElement.dataset.act==="cmp-more"));
  await shot(p,"compare-view-desk.png",null,true);
  await p.close();

  // a fresh page for differences only on two similar deals
  p=await pg({hash:"#compare/d1,d4"});
  const allRows=(await rowLabels(p)).length;
  await p.click('.cmpacts [data-act="cmp-diff"]'); await p.waitForTimeout(80);
  const diffRows=await rowLabels(p);
  ok("differences only: hides rows where both are the same (Deal type, Stage, Internal or External)", !diffRows.includes("Deal type") && !diffRows.includes("Stage") && !diffRows.includes("Internal or External") && diffRows.includes("Target") && diffRows.length<allRows, diffRows);
  ok("differences only: the toggle is pressed and keeps the focus", (await p.getAttribute('.cmpacts [data-act="cmp-diff"]',"aria-pressed"))==="true" && await p.evaluate(()=>document.activeElement.dataset.act==="cmp-diff"));
  ok("differences only: said in the source line", (await txt(p,".source")).includes("Rows where every deal is the same are left out."));
  await p.click('.cmpacts [data-act="cmp-diff"]'); await p.waitForTimeout(80);
  ok("differences only off: every row again", (await rowLabels(p)).length===allRows);
  ok("hostile text shown as text", (await cells(p,"target"))[1]===HOSTILE && (await p.evaluate(()=>window.__xss))===undefined && (await p.$$(".cmptbl img")).length===0);
  ok("a deal with no valuation: n/d, no bar, no mark", (await cells(p,"ev"))[1]==="n/d" && (await p.$$('.cmptbl tr[data-k="ev"] .cmpmeter')).length===1 && (await p.$$('.cmptbl tr[data-k="ev"] .cmphl')).length===0);
  await p.close();

  // ---- 3. Opening a deal from its column, removing deals
  p=await pg({hash:"#compare/d2,d1,d3"});
  ok("bookmark: columns in the address order", JSON.stringify(await cols(p))==='["Project Summit","Project Lumen","Project Cedar"]');
  await p.click('.cmptbl thead [data-act="view-deal"][data-id="d1"]'); await p.waitForSelector("#drawerRoot .drawer");
  ok("column header: opens the deal the usual way, over the comparison", (await txt(p,"#drTitle"))==="Project Lumen: Calloway Insurance Co" && (await p.evaluate(()=>location.hash))==="#deal/d1" && !!(await p.$(".cmptbl")));
  await p.keyboard.press("Escape"); await p.waitForTimeout(250);
  ok("closing the deal: back on the comparison, same address, focus on that column", (await p.evaluate(()=>location.hash))==="#compare/d2,d1,d3" && !(await p.$("#drawerRoot .drawer")) && JSON.stringify(await cols(p))==='["Project Summit","Project Lumen","Project Cedar"]'
    && await p.evaluate(()=>document.activeElement.dataset.id==="d1"));
  ok("remove: named for the deal", (await p.getAttribute('[data-act="cmp-rm"][data-id="d1"]',"aria-label"))==="Remove Project Lumen from the comparison");
  await p.click('[data-act="cmp-rm"][data-id="d1"]'); await p.waitForTimeout(100);
  ok("remove: one click, the address follows, focus on the next column's remove", JSON.stringify(await cols(p))==='["Project Summit","Project Cedar"]' && (await p.evaluate(()=>location.hash))==="#compare/d2,d3" && await p.evaluate(()=>document.activeElement.dataset.act==="cmp-rm" && document.activeElement.dataset.id==="d3"));
  await p.click('[data-act="cmp-rm"][data-id="d3"]'); await p.waitForTimeout(100);
  ok("one deal left: says a comparison needs two; copy and slide are off", (await txt(p,"#view")).includes("A comparison needs two deals.") && await p.isDisabled('[data-act="cmp-copy"]') && await p.isDisabled('[data-act="cmp-pptx"]') && JSON.stringify(await cols(p))==='["Project Summit"]');
  await p.waitForTimeout(80);
  ok("one deal left: said aloud", (await txt(p,"#cmpLive")).includes("A comparison needs two deals."));
  await p.click('[data-act="cmp-rm"][data-id="d2"]'); await p.waitForTimeout(100);
  ok("none left: a plain empty state with the way back", (await txt(p,".empty")).includes("No deals picked.") && !!(await p.$('.empty [data-act="cmp-back"]')) && await p.evaluate(()=>document.activeElement.id==="cmpTitle"));
  await p.click('.empty [data-act="cmp-back"]'); await p.waitForTimeout(200);
  ok("back: to the Deals tab, nothing picked", (await p.evaluate(()=>location.hash))==="#deals" && !(await p.$(".cmpbar")));
  // picks made on the comparison show back on the Deals tab
  await p.goto(BASE+"#compare/d1,d2"); await p.waitForTimeout(300);
  await p.click('.cmpacts [data-act="cmp-back"]'); await p.waitForTimeout(200);
  ok("back: the picks are still there to change", (await txt(p,".cmpbar")).startsWith("2 picked: Project Lumen, Project Summit."));
  await p.click('.cmpbar [data-act="cmp-clear"]'); await p.waitForTimeout(80);
  ok("Clear: no picks, no bar, rows clean again", !(await p.$(".cmpbar")) && !!(await p.$("table.cards.cmpidle")) && (await p.$$('[data-act="cmp-pick"][aria-pressed="true"]')).length===0);
  await p.close();

  // ---- 4. Addresses with deals that are gone, or too many
  p=await pg({hash:"#compare/d2,gone1,d1,d2"});
  ok("bookmark: an id not in the tracker is dropped, with a plain note", JSON.stringify(await cols(p))==='["Project Summit","Project Lumen"]' && (await txt(p,".drillbar")).includes("One deal in this comparison isn't in the tracker any more"), await txt(p,".drillbar"));
  ok("bookmark: the address is tidied", (await p.evaluate(()=>location.hash))==="#compare/d2,d1");
  await p.goto(BASE+"#compare/d1,d2,d3,d4,d5"); await p.waitForTimeout(300);
  ok("bookmark: more than four, the first four shown with a note", JSON.stringify(await cols(p))==='["Project Lumen","Project Summit","Project Cedar","Project Harbor"]' && (await txt(p,".drillbar")).includes("up to 4 deals"));
  await p.goto(BASE+"#compare/"); await p.waitForTimeout(300);
  ok("bare #compare: keeps the picks and writes them into the address", (await p.evaluate(()=>location.hash))==="#compare/d1,d2,d3,d4");
  // someone else saves, then deletes, while it's open
  await p.goto(BASE+"#compare/d1,d2"); await p.waitForTimeout(300);
  await p.evaluate(()=>window.__mock.otherSave("deals","d1",{ev:500})); await p.waitForTimeout(400);
  ok("someone else saves: the comparison shows the new figure", /^\$500M highest$/i.test((await cells(p,"ev"))[0]), await cells(p,"ev"));
  await p.evaluate(()=>window.__mock.otherDelete("deals","d2")); await p.waitForTimeout(400);
  ok("someone else deletes a picked deal: dropped with a note, one left", JSON.stringify(await cols(p))==='["Project Lumen"]' && (await txt(p,"#view")).includes("isn't in the tracker any more") && (await txt(p,"#view")).includes("A comparison needs two deals.") && (await p.evaluate(()=>location.hash))==="#compare/d1");
  ok("nothing written by the comparison", (await p.evaluate(()=>window.__mock.log.filter(l=>["insert","update","upsert","delete"].includes(l.op)).length))===0);
  await p.close();

  // ---- 5. Copy as table and Download slide
  p=await pg({hash:"#compare/d1,d2,d3"});
  await p.evaluate(()=>navigator.clipboard.writeText("(empty)"));
  await p.click('[data-act="cmp-copy"]'); await p.waitForTimeout(200);
  const clip=await readClip(p);
  ok("copy: a table as HTML and tab-separated text", typeof clip["text/html"]==="string" && typeof clip["text/plain"]==="string" && (await txt(p,"#toastRoot")).startsWith("Comparison copied as a table."), Object.keys(clip));
  const H=clip["text/html"]||"", T=(clip["text/plain"]||"").split("\n");
  ok("copy HTML: a real table with inline styles, no classes or scripts", /<table[^>]*style=/.test(H) && (H.match(/<tr/g)||[]).length>=30 && !/class=|<script|<style/i.test(H) && H.includes("Project Lumen") && H.includes("94.5%") && H.includes("Source: Corp Dev deal tracker"), H.slice(0,300));
  ok("copy text: header row, then one row per item, tab separated", T[0]==="Item\tProject Lumen\tProject Summit\tProject Cedar" && T.includes("Valuation ($M, 100%)\t$120M\t$340M\t$40M") && T.includes("P/BV (derived)\t2.00x\t2.27x\tn/d") && T.includes("Company") && T[T.length-1].startsWith("Source: Corp Dev deal tracker as of"), T.slice(0,4));
  ok("copy text: the full summary, not clipped", T.some(l=>l.includes(LONG)));
  ok("copy: the source line and derived labels", T[T.length-1].includes("P/BV (valuation / equity) and P/E (valuation / net income) are derived"));
  const [dl1]=await Promise.all([p.waitForEvent("download",{timeout:30000}), p.click('[data-act="cmp-pptx"]')]);
  ok("slide: the file name follows the pipeline slide's", dl1.suggestedFilename()===`Ascot-compare-${iso(now)}.pptx`, dl1.suggestedFilename());
  const file=path.join(OUTDIR,"compare-slide.pptx"); await dl1.saveAs(file); fs.copyFileSync(file, path.join(SHOTS,"compare-slide.pptx"));
  const sx=require("child_process").execSync(`cd ${OUTDIR} && rm -rf cmpx && mkdir cmpx && cd cmpx && unzip -q ../compare-slide.pptx && ls ppt/slides/*.xml | wc -l && grep -h -o "<a:t>[^<]*</a:t>" ppt/slides/slide1.xml | sed 's/<[^>]*>//g' | tr '\\n' '|'`).toString().split("\n");
  const stext=sx[1]||"";
  ok("slide: one slide", sx[0].trim()==="1", sx[0]);
  ok("slide: the title and the columns", stext.startsWith("Project Lumen, Project Summit and Project Cedar side by side|") && stext.includes("|Project Lumen|Project Summit|Project Cedar|"), stext.slice(0,200));
  ok("slide: the rows as a table, with the same numbers", stext.includes("|Valuation ($M, 100%)|$120M|$340M|$40M|") && stext.includes("|P/BV (derived)|2.00x|2.27x|n/d|") && stext.includes("|Diligence|n/d|1 of 3 done, 1 at risk; 1 late|n/d|"), stext);
  ok("slide: the source line", stext.includes("Source: Corp Dev deal tracker as of") && stext.includes("are derived."));
  ok("slide: house style (Arial, magenta title, spectrum stripe, footer)", (()=>{ const x=fs.readFileSync(path.join(OUTDIR,"cmpx/ppt/slides/slide1.xml"),"utf8"); return x.includes('typeface="Arial"') && x.includes("EB008C") && x.includes("262166"); })() && require("child_process").execSync(`cd ${OUTDIR}/cmpx && grep -l "Ascot Group" ppt/slideLayouts/*.xml ppt/slideMasters/*.xml | wc -l`).toString().trim()!=="0");
  ok("slide: the library loaded only when asked, from the pinned address", p.libs===1);
  // clipboard refused
  await p.evaluate(()=>{ navigator.clipboard.write=()=>Promise.reject(new DOMException("Denied","NotAllowedError")); document.execCommand=()=>false; });
  await p.click('[data-act="cmp-copy"]'); await p.waitForTimeout(150);
  ok("copy refused: says so", (await txt(p,"#toastRoot")).startsWith("Your browser didn't allow copying."));
  // four deals fit one slide
  await p.goto(BASE+"#compare/d1,d2,d3,d5"); await p.waitForTimeout(300);
  const [dl2]=await Promise.all([p.waitForEvent("download",{timeout:30000}), p.click('[data-act="cmp-pptx"]')]);
  await dl2.saveAs(path.join(OUTDIR,"compare-slide4.pptx"));
  const s4=require("child_process").execSync(`cd ${OUTDIR} && rm -rf cmpx4 && mkdir cmpx4 && cd cmpx4 && unzip -q ../compare-slide4.pptx && ls ppt/slides/*.xml | wc -l`).toString().trim();
  ok("slide: four deals still one slide", s4==="1", s4);
  await p.close();

  // ---- 6. The key dates hook: a "Next key date" row once the page has nextKeyDate(deal)
  p=await pg({hash:"#compare/d1,d2,d3", init:()=>{ window.nextKeyDate=d=>d.id==="d1"?{date:"2027-02-03",label:"Bid deadline"}:d.id==="d2"?"2027-01-15":null; }});
  ok("hook: the row is Next key date, from the function", (await rowLabels(p)).includes("Next key date") && !(await rowLabels(p)).includes("Key dates")
    && JSON.stringify(await cells(p,"keydate"))===JSON.stringify(["Bid deadline "+await p.evaluate(()=>fmtDate("2027-02-03")), await p.evaluate(()=>fmtDate("2027-01-15")), "n/d"]), await cells(p,"keydate"));
  await p.close();
  p=await pg({hash:"#compare/d1,d2", init:()=>{ window.nextKeyDate=()=>{ throw new Error("boom"); }; }});
  ok("hook: a function that fails gives n/d, not an error", JSON.stringify(await cells(p,"keydate"))==='["n/d","n/d"]' || !(await rowLabels(p)).includes("Next key date"));
  await p.close();
  p=await pg({hash:"#compare/d2,d3"});
  ok("no key dates on any picked deal: the row is left out (also Combined ratio)", !(await rowLabels(p)).includes("Key dates") && !(await rowLabels(p)).includes("Next key date") && !(await rowLabels(p)).includes("Combined ratio") && (await rowLabels(p)).includes("Diligence"));
  await p.close();
  p=await pg({hash:"#compare/d3,d5"});
  ok("old deals without the newer fields: n/d, optional rows left out, no errors", !(await rowLabels(p)).includes("Diligence") && JSON.stringify(await cells(p,"process"))==='["n/d","n/d"]' && JSON.stringify(await cells(p,"stake"))==='["n/d","n/d"]');
  await p.click('.cmpacts [data-act="cmp-diff"]'); await p.waitForTimeout(80);
  ok("differences only: a row where every deal has n/d is hidden too", !(await rowLabels(p)).includes("Ownership") && !(await rowLabels(p)).includes("Process") && (await rowLabels(p)).includes("Target"), await rowLabels(p));
  await p.close();

  // ---- 7. CEO login: picks on the deal summaries, sees what the deal view shows, writes nothing
  p=await pg({ceo:true});
  await p.evaluate(()=>window.__mock.log.length=0);
  ok("CEO: a tick on each deal summary", (await p.$$('#ceoDeals [data-act="cmp-pick"]')).length===5 && !!(await p.$("#ceoDeals table.cmpidle")));
  await pick(p,"d2"); await pick(p,"d1");
  ok("CEO: the bar under the summaries", (await txt(p,"#ceoDeals .cmpbar"))==="2 picked: Project Summit, Project Lumen. CompareClear", [await txt(p,"#ceoDeals .cmpbar"), await p.evaluate(()=>[location.hash,S.view,JSON.stringify(S.cmp)])]);
  ok("CEO: the rest of the view is unchanged (no ticks in tiles, stages or the 90-day strip)", (await p.$$('.tiles .cmptick, .pipe .cmptick, .tl .cmptick, .mlist .cmptick')).length===0);
  await shot(p,"compare-ceo-picked-desk.png","#ceoDeals");
  await p.click('#ceoDeals [data-act="cmp-go"]'); await p.waitForTimeout(250);
  ok("CEO: the comparison opens", (await p.evaluate(()=>location.hash))==="#compare/d2,d1" && JSON.stringify(await cols(p))==='["Project Summit","Project Lumen"]');
  ok("CEO: bankers by name, as the CEO's deal view shows them", JSON.stringify(await cells(p,"bankers"))==='["n/d","Jamie Example (Example Partners)"]');
  ok("CEO: way back is the CEO view; the Deals tab stays hidden", (await txt(p,'.cmpacts [data-act="cmp-back"]'))==="Back to the CEO view" && await p.evaluate(()=>document.getElementById("tabDeals").hidden));
  await p.click('.cmptbl thead [data-act="view-deal"][data-id="d1"]'); await p.waitForSelector("#drawerRoot .drawer");
  ok("CEO: a column opens the read-only deal view", !(await p.$("#dealForm")) && (await txt(p,"#drTitle")).startsWith("Project Lumen") && !(await p.$('#drawerRoot [data-act="edit-deal"]')));
  await p.keyboard.press("Escape"); await p.waitForTimeout(250);
  await p.evaluate(()=>navigator.clipboard.writeText("(empty)"));
  await p.click('[data-act="cmp-copy"]'); await p.waitForTimeout(150);
  ok("CEO: can copy the table", ((await readClip(p))["text/plain"]||"").startsWith("Item\tProject Summit\tProject Lumen"));
  await p.click('.cmpacts [data-act="cmp-back"]'); await p.waitForTimeout(200);
  ok("CEO: back on the CEO view with the picks", (await p.evaluate(()=>location.hash))==="#ceo" && (await txt(p,"#ceoDeals .cmpbar")).startsWith("2 picked"));
  ok("CEO: nothing written", (await writes(p))===0);
  await p.close();
  p=await pg({ceo:true, ceoHash:"#compare/d1,d4"});
  ok("CEO: a link from a colleague opens the comparison", JSON.stringify(await cols(p))==='["Project Lumen","Project Harbor"]' && (await txt(p,'.cmpacts [data-act="cmp-back"]'))==="Back to the CEO view");
  await p.close();

  // ---- 8. Example data and an empty tracker
  p=await pg({seed:[], hash:"#ceo"});
  await p.evaluate(()=>window.__mock.log.length=0);
  await pick(p,"xd1"); await pick(p,"xd2");
  await p.click('#ceoDeals [data-act="cmp-go"]'); await p.waitForTimeout(250);
  ok("example data: the comparison works, marked Example", JSON.stringify(await cols(p))==='["Project Harbor","Project Summit"]' && (await p.$$(".cmptbl thead .ex")).length===2 && (await txt(p,".source")).includes("(example rows)"));
  ok("example data: the example deal's diligence line", (await cells(p,"ws"))[0]==="3 of 11 done, 1 at risk; 1 late", await cells(p,"ws"));
  await p.click('[data-act="cmp-copy"]'); await p.waitForTimeout(100);
  ok("example data: not exported (copy)", (await txt(p,"#toastRoot"))==="Add your first deal before exporting. Example rows aren't exported.");
  await p.click('[data-act="cmp-pptx"]'); await p.waitForTimeout(100);
  ok("example data: not exported (slide), library not loaded", (await txt(p,"#toastRoot"))==="Add your first deal before exporting. Example rows aren't exported." && p.libs===0);
  ok("example data: nothing written", (await writes(p))===0);
  await shot(p,"compare-example-desk.png");
  await p.close();
  p=await pg({seed:[["bankers","b1",{name:"Jamie Example",firm:"Example Partners",relationship:"Active"}]], hash:"#compare/d1,d2"});
  ok("empty tracker: the ids are dropped, a plain empty state", (await txt(p,".empty")).includes("No deals picked.") && (await txt(p,".drillbar")).includes("2 deals in this comparison aren't in the tracker any more"), await txt(p,"#view"));
  await p.evaluate(()=>{ location.hash="#deals"; }); await p.waitForTimeout(200);
  ok("empty tracker: Deals tab as before, no bar", (await txt(p,"#view")).includes("No deals match") && !(await p.$(".cmpbar")));
  await p.close();

  // ---- 9. Hundreds of deals
  const many=[]; for(let i=0;i<300;i++) many.push(["deals","m"+i,{codename:"Project Summit "+i,target:"Example Co "+i,type:"Acquisition",stage:["Screening","NDA signed","LOI","Diligence"][i%4],ev:i*3,gwp:i,updatedAt:now}]);
  p=await pg({seed:many});
  ok("300 deals: a tick on each row", (await p.$$('[data-act="cmp-pick"]')).length===300);
  const t0=Date.now(); for(const id of ["m10","m200","m299","m7"]) await pick(p,id); const took=Date.now()-t0;
  await p.click('.cmpbar [data-act="cmp-go"]'); await p.waitForTimeout(250);
  ok("300 deals: four picked and compared", JSON.stringify(await cols(p))==='["Project Summit 10","Project Summit 200","Project Summit 299","Project Summit 7"]' && took<8000, took);
  await p.close();

  // ---- 10. Phone: rows are cards, the comparison scrolls in its own box
  p=await pg({vp:{width:390,height:844}});
  ok("phone: ticks show with their word on the cards", await p.isVisible('[data-act="cmp-pick"][data-id="d1"] .cmptx') && await p.evaluate(()=>getComputedStyle(document.querySelector('[data-act="cmp-pick"][data-id="d1"]')).opacity==="1"));
  await pick(p,"d1"); await pick(p,"d2"); await pick(p,"d3");
  ok("phone: Deals tab with the bar, no sideways scroll", await noScroll(p) && await p.isVisible(".cmpbar"));
  await shot(p,"compare-deals-phone.png",".cmpbar");
  await p.click('.cmpbar [data-act="cmp-go"]'); await p.waitForTimeout(250);
  ok("phone: the page itself never scrolls sideways", await noScroll(p));
  ok("phone: the columns scroll inside their own box, labels kept in view", await p.evaluate(()=>{ const w=document.querySelector(".cmpwrap"); return w.scrollWidth>w.clientWidth+20 && getComputedStyle(document.querySelector(".cmptbl tbody th.cmplab")).position==="sticky"; }));
  ok("phone: the box can be scrolled from the keyboard", (await p.getAttribute(".cmpwrap","tabindex"))==="0" && (await p.getAttribute(".cmpwrap","role"))==="region");
  await shot(p,"compare-view-phone.png");
  await p.evaluate(()=>{ const w=document.querySelector(".cmpwrap"); w.scrollLeft=200; }); await p.waitForTimeout(100);
  ok("phone: scrolled, the row labels stay put", await p.evaluate(()=>{ const th=document.querySelector('.cmptbl tr[data-k="ev"] th'), w=document.querySelector(".cmpwrap"); return Math.abs(th.getBoundingClientRect().left-w.getBoundingClientRect().left)<3; }));
  await shot(p,"compare-view-phone-scrolled.png",'.cmptbl tr[data-k="ev"]');
  await p.close();
  p=await pg({vp:{width:390,height:844}, ceo:true});
  await pick(p,"d1"); await pick(p,"d2");
  ok("phone: CEO view with the bar, no sideways scroll", await noScroll(p) && await p.isVisible("#ceoDeals .cmpbar"));
  await shot(p,"compare-ceo-phone.png","#ceoDeals .cmpbar");
  await p.close();

  // ---- 11. Nothing stored or sent; kept out of the exports
  p=await pg();
  const ls0=await lsKeys(p);
  await pick(p,"d1"); await pick(p,"d2"); await p.click('.cmpbar [data-act="cmp-go"]'); await p.waitForTimeout(250);
  await p.click('.cmpacts [data-act="cmp-diff"]'); await p.waitForTimeout(80);
  ok("nothing stored in the browser", (await lsKeys(p))===ls0, [ls0, await lsKeys(p)]);
  const brief=await p.evaluate(()=>copilotBrief());
  ok("not in the Copilot brief", !/compare|side by side|picked/i.test(brief));
  await p.click('.cmpacts [data-act="cmp-back"]'); await p.waitForTimeout(200);
  const [csvDl]=await Promise.all([p.waitForEvent("download"), p.click('button[data-act="export"]')]);
  const csv=fs.readFileSync(await csvDl.path(),"utf8");
  ok("not in the CSV", !/compare|picked/i.test(csv) && csv.includes("Project Lumen"));
  await p.close();

  ok("nothing sent anywhere: no function calls, no other hosts", fnCalls.length===0 && stray.length===0, {fnCalls, stray});
  ok("nothing about a deal in a request body outside the tracker's own reads and writes", posts.every(x=>x.startsWith("https://a.supabase.co/")) && !posts.some(x=>!x.startsWith("https://a.supabase.co/") && SECRETS.some(s=>x.includes(s))), posts.slice(0,3));
  ok("no page errors", errs.length===0, errs);
  console.log(`${pass} passed, ${fail} failed`); await b.close(); process.exit(fail?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
