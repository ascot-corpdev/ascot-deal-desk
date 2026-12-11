// Peer context: P/BV against return on book value for the Valuation tab's listed peers, with a deal marked. In the
// deal drawer (read view and editor, every login, folded shut) and on the Valuation tab with a "Mark a deal" picker.
// Peers are the valuation suite's made-up figures for real public tickers (its fake() below, with chosen P/BV and
// returns so every dot and the line can be worked by hand); deals are made up. The suite checks the deal never
// reaches any function and that nothing is stored.
const OUTDIR=require("path").join(__dirname,"../out"); require("fs").mkdirSync(OUTDIR,{recursive:true});
const { chromium } = require("playwright"); const fs=require("fs"); const path=require("path");
const WEB=path.join(__dirname,"../../web"); const MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8"); const BASE="http://localhost:8123/";
const SAMPLE=JSON.parse(fs.readFileSync(path.join(__dirname,"../fixtures/comps_sample.json"),"utf8"));
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };
const DEFAULT=["LSE:BEZ","LSE:HSX","LSE:LRE","ACGL","EG","RNR","AXS","HG","WRB","MKL","AFG","THG"];
const FY=new Date().getFullYear(), ASOF="2026-11-30";
// the valuation suite's made-up figures (tests/web/valuation.test.cjs)
function fake(tickers, asOf, fy){
  const companies=tickers.map((t,i)=>({ticker:t, name:t+" Holdings", currency:"USD", capCurrency:t.startsWith("LSE:")?"GBP":"USD", capDate:asOf, bookDate:`${fy-1}-12-31`,
    marketCap:1000*(i+1), bv:800*(i+1), tbv:700*(i+1), pbv:+(1+0.1*i).toFixed(2), ptbv:+(1.1+0.1*i).toFixed(2), niPrior:100*(i+1), niPriorKind:i===1?"consensus":"actual", niFwd:110*(i+1), niFwdKind:"consensus",
    pePrior:10+i, peFwd:8+i, robv:12+i/2, rotbv:13+i/2, debtToCap:10+i, cr:{[fy-2]:85+i,[fy-1]:86+i}, notes:i===2?["No "+fy+" consensus net income"]:[]}));
  const dates=[]; const end=Date.parse(asOf+"T00:00:00Z"); for(let k=520;k>=0;k--) dates.push(new Date(end-k*7*86400000).toISOString().slice(0,10));
  const series=Object.fromEntries(tickers.map((t,i)=>[t, dates.map((_,j)=>+(1.1+0.1*i+0.2*Math.sin(j/40)).toFixed(3))]));
  return {asOf, asOfAsked:"", fy, years:10, start:dates[0], tickers, companies, history:{dates, series}, fx:{GBP:1.28}, errors:{}, notes:[], source:"S&P Global Capital IQ via Kensho", saved:true};
}
// chosen figures: [ticker, return on BV (forward), P/BV, book value]; nulls and negatives are the left-out cases
const PICK={"LSE:BEZ":[15,2.6,1000],"LSE:HSX":[null,1.3,1000],"LSE:LRE":[8,1.0,1000],"ACGL":[10,1.4,1000],"EG":[12,1.2,1000],"RNR":[14,1.8,1000],"AXS":[16,1.6,1000],
  "HG":[18,2.2,1000],"WRB":[9,1.5,-50],"MKL":[-3,0.9,1000],"AFG":[11,null,1000]};
function peers(over){
  const d=fake(DEFAULT, ASOF, FY);
  d.companies=d.companies.filter(c=>c.ticker!=="THG").map(c=>{ const [r,p,bv]=PICK[c.ticker]; return {...c, robv:r, pbv:p, bv}; });
  d.errors={THG:"Kensho had no market caps for this company"};
  const hg=d.companies.find(c=>c.ticker==="HG"); hg.name='Hamilton <img src=x onerror="window.__pwned=2">';
  return over?over(d):d;
}
const HOSTILE='<img src=x onerror="window.__pwned=1">Fen & "Co"';
const DEALS=[
  ["deals","d1",{codename:"Project Quillfeather",target:"Made-up specialty MGA",stage:"LOI",ev:190.7,equity:100.3,netIncome:11.23,updatedAt:Date.now()}],
  ["deals","d2",{codename:"Project Ashgrove",stage:"Screening",ev:50,netIncome:5,updatedAt:Date.now()}],
  ["deals","d3",{codename:"Project Birchmoor",stage:"Diligence",ev:80,equity:40,updatedAt:Date.now()}],
  ["deals","d4",{codename:"Project Cobble",stage:"NDA signed",equity:30,netIncome:3,updatedAt:Date.now()}],
  ["deals","d5",{codename:HOSTILE,stage:"LOI",ev:120,equity:60,netIncome:4.8,updatedAt:Date.now()}],
  ["deals","d6",{codename:"Project Dormant",stage:"Dead",ev:40,equity:20,netIncome:2,updatedAt:Date.now()}],
  ["deals","d7",{codename:"Project Ember",stage:"Screening",ev:50,equity:50,netIncome:-5,updatedAt:Date.now()}]];
// anything about the marked deal that must never leave the page
const SECRETS=["Quillfeather","190.7","100.3","11.23","1.90","11.2%","Made-up specialty MGA","Fen &"];
// hand-worked: six included peers (8,1.0) (10,1.4) (12,1.2) (14,1.8) (16,1.6) (18,2.2): mean x 13, mean y 1.5333;
// Sxx 70, Sxy 7.2, Syy 0.9333 -> slope 0.102857, intercept 0.196190, R² 51.84/65.333 = 0.793469
const SLOPE=7.2/70, ICPT=9.2/6-SLOPE*13, R2=51.84/(70*(0.28444444+0.01777778+0.11111111+0.07111111+0.00444444+0.44444444));
// desktop geometry W 600, H 360, left 52, right 20, top 16, bottom 48; axes 0-20% (step 5) and 0-3.0x (step 0.5)
const PX=v=>52+v/20*528, PY=v=>16+(1-v/3)*296;

(async()=>{
  const b=await chromium.launch(); const errs=[];
  async function pg(opts={}){
    const ctx=await b.newContext({viewport:opts.vp||{width:1440,height:900}, hasTouch:!!opts.touch, isMobile:!!opts.touch}); const p=await ctx.newPage(); p.on("pageerror",e=>errs.push(String(e)));
    p.fn=[]; p.outbound=[];
    await p.route("**/*",r=>{ const u=r.request().url(), req=r.request();
      if(req.method()!=="GET"||req.postData()) p.outbound.push(u+" "+(req.postData()||""));
      const m=u.match(/\/functions\/v1\/([\w-]+)/);
      if(m){ p.fn.push({fn:m[1], raw:req.postData()||""});
        if(m[1]==="comps-chat") return r.fulfill({status:200,contentType:"application/json",body:JSON.stringify({text:"Peers compared.",lookups:[]})});
        return r.fulfill({status:404,contentType:"application/json",body:'{"code":"NOT_FOUND"}'}); }
      if(/supabase\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:MOCK});
      if(/config\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:'window.DEALDESK_CONFIG={supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k"};'});
      if(u.startsWith(BASE)) return r.fulfill({contentType:"text/html",body:fs.readFileSync(WEB+"/index.html","utf8")});
      return r.fulfill({status:404,body:""}); });
    const seed=[...(opts.deals||DEALS)];
    if(opts.val!==null) seed.push(["kensho_store","valuation:latest",opts.val||peers()]);
    if(opts.comps) seed.push(["kensho_store","comps:quarter",{...SAMPLE, tickers:["WRB","MKL","RLI","KNSL","SKWD","ACGL","AXS","EG","HG","BOW","PLMR","SIGI","LSE:HSX","LSE:LRE"]}]);
    await p.addInitScript(s=>{ window.__seed=s; },seed);
    await p.goto(BASE+(opts.hash||"#deals")); await p.waitForTimeout(500); return p; }
  const txt=async (p,sel)=>((await p.textContent(sel).catch(()=>""))||"").replace(/\s+/g," ").trim();
  const openPC=async p=>{ await p.click('#pcDeal button[data-act="pc-fold"]'); await p.waitForTimeout(250); };
  const pts=async (p,root)=>p.$$eval(root+" g.pcpt",gs=>gs.map(g=>{ const m=g.getAttribute("transform").match(/translate\(([-\d.]+),([-\d.]+)\)/);
    return {t:g.dataset.t, x:+m[1], y:+m[2], hollow:!!g.querySelector(".pcm.hollow"), deal:g.classList.contains("isdeal"), shape:g.querySelector(".pcm > *").tagName, fill:(g.querySelector(".pcm").getAttribute("style")||"")}; }));
  const near=(a,b)=>Math.abs(a-b)<0.02;
  const snap=p=>p.evaluate(()=>JSON.stringify(window.__mock.store)+"|"+JSON.stringify(window.__mock.log)+"|"+JSON.stringify({...localStorage})+"|"+JSON.stringify({...sessionStorage}));

  // ---- Corp Dev, deal editor: folded shut, opens without a reload, dots, line, deal, sentence
  let p=await pg();
  const before=await snap(p);
  await p.goto(BASE+"#deal/d1"); await p.waitForSelector("#dealForm");
  ok("editor: Peer context section, folded shut", await p.getAttribute('#pcDeal button[data-act="pc-fold"]',"aria-expanded")==="false" && await p.$eval("#pcDealBody",e=>e.hidden && !e.innerHTML));
  await p.fill("#f_ceoSummary","Typed but not saved");
  await openPC(p);
  ok("opens in place: form keeps what was typed, no reload", (await p.inputValue("#f_ceoSummary"))==="Typed but not saved" && await p.getAttribute('#pcDeal button[data-act="pc-fold"]',"aria-expanded")==="true" && !!(await p.$("#pcDSvg")));
  const P=await pts(p,"#pcDSvg"); const by=Object.fromEntries(P.map(x=>[x.t,x]));
  const HAND={"LSE:LRE":[8,1.0],"ACGL":[10,1.4],"EG":[12,1.2],"RNR":[14,1.8],"AXS":[16,1.6],"HG":[18,2.2],"LSE:BEZ":[15,2.6]};
  ok("seven peers and the deal plotted", P.length===8 && Object.keys(HAND).every(t=>by[t]) && by.deal, P.map(x=>x.t));
  ok("every dot at its hand-worked place", Object.entries(HAND).every(([t,[r,v]])=>near(by[t].x,PX(r))&&near(by[t].y,PY(v))), Object.entries(HAND).map(([t,[r,v]])=>[t,by[t]&&[by[t].x,by[t].y],[PX(r),PY(v)]]));
  ok("LRE by hand: (263.2, 213.33)", near(by["LSE:LRE"].x,263.2) && near(by["LSE:LRE"].y,213.33), by["LSE:LRE"]);
  ok("deal at its own ROE and P/BV (11.20%, 1.90x)", near(by.deal.x,PX(11.23/100.3*100)) && near(by.deal.y,PY(190.7/100.3)) && by.deal.shape==="path", by.deal);
  ok("excluded peer (Beazley) drawn hollow; others filled", by["LSE:BEZ"].hollow && !by["ACGL"].hollow);
  ok("groups differ by shape and colour: Lloyd's circles, Bermuda squares", by["LSE:LRE"].shape==="circle" && by["ACGL"].shape==="rect" && by["LSE:LRE"].fill!==by["ACGL"].fill, [by["LSE:LRE"],by["ACGL"]]);
  const ln=await p.$eval("#pcDLine",l=>({s:+l.dataset.slope,i:+l.dataset.icpt,r:+l.dataset.r2,x1:+l.getAttribute("x1"),x2:+l.getAttribute("x2"),y1:+l.getAttribute("y1"),y2:+l.getAttribute("y2")}));
  ok("line: slope, intercept and R² as worked by hand", Math.abs(ln.s-SLOPE)<1e-9 && Math.abs(ln.i-ICPT)<1e-9 && Math.abs(ln.r-R2)<1e-6 && Math.abs(SLOPE-0.102857)<1e-6 && Math.abs(ICPT-0.196190)<1e-6 && Math.abs(R2-0.793469)<1e-5, [ln,SLOPE,ICPT,R2]);
  ok("line drawn only across the included peers' range (8% to 18%), Beazley left out", near(ln.x1,PX(8)) && near(ln.x2,PX(18)) && near(ln.y1,PY(ICPT+SLOPE*8)) && near(ln.y2,PY(ICPT+SLOPE*18)), ln);
  ok("line labelled", (await txt(p,"#pcDSvg .pcll"))==="Peers' line (derived)");
  const side=await txt(p,"#pcDealBody .pcside");
  ok("states the peers and the fit in words", side.includes("Peers' line (derived) through 6 peers: fits closely: R² 0.79.") && side.includes("Slope 0.103x of P/BV per point of return, intercept 0.20x."), side);
  ok("the sentence, every figure derived", (await txt(p,"#pcDealBody .pcsay"))==="At an ROE of 11.2% (derived), the peers' line gives about 1.3x book (derived). This deal is at 1.9x (derived): about 0.6x above (derived).", await txt(p,"#pcDealBody .pcsay"));
  ok("says not a valuation, and not like for like", side.includes("A comparison with listed peers, not a valuation.") && side.includes(`peers, forward return on book value (${FY} consensus); this deal, net income over equity as entered in the tracker (trailing)`), side);
  const srcl=await txt(p,"#pcDealBody p.source");
  ok("basis named: as-at date, P/BV, forward consensus return", srcl.includes("as at 30 Nov 2026") && srcl.includes(`return on BV ${FY}F = ${FY} consensus net income (Capital IQ) / the same book value, a forward, consensus figure (derived)`) && srcl.includes("P/BV = market cap / book value (common equity) of the latest balance sheet"), srcl);
  ok("axes named; both start at zero so no start note", (await p.$$eval("#pcDSvg text.pcax",t=>t.map(x=>x.textContent))).join("|")==="Return on book value (%)|P/BV (x)");
  ok("axis ticks 0% to 20% and 0.0x to 3.0x", (await p.$$eval("#pcDSvg text.pct",t=>t.map(x=>x.textContent))).join(",")==="0.0x,0.5x,1.0x,1.5x,2.0x,2.5x,3.0x,0%,5%,10%,15%,20%");
  const rows=await p.$$eval("#pcDealBody .pctbl tbody tr",r=>r.map(x=>[x.className,[...x.children].map(c=>c.textContent.replace(/\s+/g," ").trim())]));
  ok("text table: the deal first, then peers by return, with names, tickers and groups", rows.length===8 && rows[0][0]==="pcdeal" && rows[0][1][0].startsWith("Project Quillfeather") && rows[0][1][1]==="11.2%" && rows[0][1][2]==="1.90x"
    && rows[1][1][0].includes("HG") && rows[1][1][1]==="18.0%" && rows[1][1][2]==="2.20x" && rows.find(r=>r[1][0].includes("LSE:BEZ"))[0]==="excl" && rows.find(r=>r[1][0].includes("LSE:BEZ"))[1][0].includes("excluded from the line: agreed offer from Zurich"), rows);
  const left=await txt(p,"#pcDealBody .pcleft");
  ok("left out, with reasons, not drawn", left.includes(`(LSE:HSX): no ${FY} consensus net income`) && left.includes("(WRB): book value is zero or negative") && left.includes(`(MKL): a ${FY} consensus loss, so the return on BV is negative`) && left.includes("(AFG): no P/BV") && left.includes("(THG): Kensho had no market caps for this company")
    && !P.some(x=>["LSE:HSX","WRB","MKL","AFG","THG"].includes(x.t)), left);
  ok("hostile peer name kept as text", (await p.$$("#drawerRoot img")).length===0 && (await txt(p,"#pcDealBody .pctbl")).includes('Hamilton <img src=x onerror="window.__pwned=2">') && !(await p.evaluate(()=>window.__pwned)));
  // the editor uses the figures as typed
  await p.fill("#f_netIncome","20.06"); await p.waitForTimeout(100);
  ok("editor: typing a figure moves the deal and rewrites the sentence", (await txt(p,"#pcDealBody .pcsay")).includes("outside the range the peers' line covers (8.0% to 18.0%)"), await txt(p,"#pcDealBody .pcsay"));
  await p.fill("#f_netIncome","11.23"); await p.waitForTimeout(100);
  // keyboard
  await p.focus("#pcDSvg"); await p.keyboard.press("ArrowRight"); await p.waitForTimeout(50);
  ok("keyboard: first point (lowest return) read out", (await txt(p,"#pcDRead"))==="LSE:LRE Holdings (LSE:LRE), Lloyd's (re)insurers: return on BV 8.0%, P/BV 1.00x" && !!(await p.$("#pcDSvg g.pcpt.on")), await txt(p,"#pcDRead"));
  await p.keyboard.press("ArrowRight"); await p.keyboard.press("ArrowRight"); await p.waitForTimeout(30);
  ok("keyboard: the deal sits among the peers by return (after 8% and 10%)", (await txt(p,"#pcDRead")).startsWith("Project Quillfeather (this deal): ROE 11.2%"), await txt(p,"#pcDRead"));
  await p.keyboard.press("End"); await p.waitForTimeout(30);
  ok("keyboard: End reads the highest return", (await txt(p,"#pcDRead")).includes("(HG)") && (await txt(p,"#pcDRead")).includes("18.0%"));
  await p.keyboard.press("Escape"); await p.waitForTimeout(30);
  ok("Escape clears the readout and keeps the drawer open", (await txt(p,"#pcDRead")).startsWith("Hover over") && !!(await p.$("#dealForm")));
  await p.hover('#pcDSvg g.pcpt[data-t="LSE:BEZ"]'); await p.waitForTimeout(50);
  ok("hover reads a point, with the exclusion", (await txt(p,"#pcDRead")).includes("return on BV 15.0%, P/BV 2.60x. Excluded from the peers' line: agreed offer from Zurich"), await txt(p,"#pcDRead"));
  ok("chart has a title and description", (await p.getAttribute("#pcDSvg","aria-labelledby"))==="pcDT pcDD" && (await txt(p,"#pcDT")).includes("with Project Quillfeather marked") && (await txt(p,"#pcDD")).includes("Use the arrow keys"));
  await p.screenshot({path:OUTDIR+"/peercontext-drawer-desk.png"});
  ok("nothing stored by viewing (database, log, browser storage)", (await snap(p))===before);
  ok("no function called for the drawer", p.fn.length===0, p.fn);
  // phone
  await p.setViewportSize({width:390,height:844}); await p.waitForTimeout(200);
  ok("phone: narrower chart geometry, no sideways scroll", (await p.getAttribute("#pcDSvg","viewBox"))==="0 0 360 300" && (await p.evaluate(()=>document.documentElement.scrollWidth))<=390 && (await p.evaluate(()=>{ const d=document.querySelector("#drawerRoot .drawer-b"); return d.scrollWidth<=d.clientWidth+1; })));
  await p.$eval("#pcDeal",e=>e.scrollIntoView()); await p.screenshot({path:OUTDIR+"/peercontext-drawer-phone.png"});
  await p.setViewportSize({width:1440,height:900});
  // each missing field
  for(const [id,miss] of [["d2","Equity is missing"],["d3","Net income is missing"],["d4","Valuation is missing"]]){
    await p.keyboard.press("Escape"); await p.waitForTimeout(150); await p.goto(BASE+"#deal/"+id); await p.waitForSelector("#dealForm"); await openPC(p);
    ok(`missing field named (${id}): ${miss}; peers still shown without the deal`, (await txt(p,"#pcDealBody .pcmiss")).startsWith(miss) && (await txt(p,"#pcDealBody .pcmiss")).includes("under Economics in the deal editor") && (await p.$$("#pcDSvg g.pcpt")).length===7 && !(await p.$("#pcDSvg g.isdeal")), await txt(p,"#pcDealBody .pcmiss"));
  }
  await p.keyboard.press("Escape"); await p.waitForTimeout(150);
  await p.goto(BASE+"#deal/d7"); await p.waitForSelector("#dealForm"); await openPC(p);
  ok("loss-making deal: said, not placed", (await txt(p,"#pcDealBody .pcmiss")).includes("This deal made a loss (ROE -10.0%") && !(await p.$("#pcDSvg g.isdeal")), await txt(p,"#pcDealBody .pcmiss"));
  await p.keyboard.press("Escape"); await p.waitForTimeout(150);
  // hostile deal name
  await p.goto(BASE+"#deal/d5"); await p.waitForSelector("#dealForm"); await openPC(p);
  ok("hostile deal name kept as text in the chart and table", (await p.$$("#drawerRoot img")).length===0 && (await p.$eval('#pcDSvg g.isdeal text',e=>e.textContent))===HOSTILE && !(await p.evaluate(()=>window.__pwned)));
  await p.keyboard.press("Escape"); await p.waitForTimeout(150);

  // ---- Valuation tab: picker, peers alone, then a deal marked
  await p.goto(BASE+"#valuation"); await p.waitForTimeout(400);
  ok("Valuation tab: section next to the trading comparables", await p.evaluate(()=>{ const s=document.getElementById("pcValSec"); return !!s && s.previousElementSibling && s.previousElementSibling.getAttribute("aria-labelledby")==="vx1"; }));
  const opts=await p.$$eval("#pc_mark option",o=>o.map(x=>x.textContent));
  ok("picker lists active deals with the three figures only", JSON.stringify(opts)===JSON.stringify(["No deal","Project Quillfeather",HOSTILE,"Project Ember"]), opts);
  ok("peers alone: no deal, line drawn", (await p.$$("#pcVSvg g.pcpt")).length===7 && !(await p.$("#pcVSvg g.isdeal")) && !!(await p.$("#pcVLine")) && !(await p.$("#pcVal .pcsay")));
  await p.selectOption("#pc_mark","d1"); await p.waitForTimeout(100);
  ok("marking a deal: star and sentence, picker keeps the choice", !!(await p.$("#pcVSvg g.isdeal")) && (await txt(p,"#pcVal .pcsay")).includes("about 0.6x above (derived)") && (await p.inputValue("#pc_mark"))==="d1");
  await p.screenshot({path:OUTDIR+"/peercontext-valuation-desk.png",fullPage:true});
  // Ascot's figures typed on the tab don't appear in the chart, and the choice survives the re-render
  await p.fill("#vi_tbv","2,900"); await p.waitForTimeout(100);
  ok("Ascot's figures not plotted; marked deal kept after typing them", (await p.$$("#pcVSvg g.pcpt")).length===8 && (await p.inputValue("#pc_mark"))==="d1" && !(await txt(p,"#pcValSec")).includes("Ascot"));
  await p.fill("#vi_tbv",""); await p.waitForTimeout(50);
  // the deal never reaches a function: refresh the valuation, then ask the comps chat
  await p.click('button[data-act="val-refresh"]'); await p.waitForTimeout(300);
  ok("valuation refresh asked (with the peers only)", p.fn.some(f=>f.fn==="valuation") && JSON.parse(p.fn.find(f=>f.fn==="valuation").raw).tickers.length===12);
  await p.setViewportSize({width:390,height:844}); await p.waitForTimeout(200);
  ok("Valuation tab phone: no sideways scroll", (await p.evaluate(()=>document.documentElement.scrollWidth))<=390 && (await p.getAttribute("#pcVSvg","viewBox"))==="0 0 360 300");
  await p.$eval("#pcValSec",e=>e.scrollIntoView()); await p.screenshot({path:OUTDIR+"/peercontext-valuation-phone.png"});
  await p.setViewportSize({width:1440,height:900}); await p.waitForTimeout(100);
  const leaks=p.fn.filter(f=>SECRETS.some(s=>f.raw.includes(s))).concat(p.outbound.filter(o=>SECRETS.some(s=>o.includes(s))));
  ok("nothing about the deal in any request body", leaks.length===0, leaks);
  const after=await snap(p);
  ok("nothing new stored (only the unchanged deals, settings and saved row)", after===before, [before.length, after.length]);
  await p.close();

  // ---- the comps chat never sees the marked deal
  p=await pg({comps:true, hash:"#valuation"});
  await p.selectOption("#pc_mark","d1"); await p.waitForTimeout(100);
  await p.goto(BASE+"#comps"); await p.waitForTimeout(400);
  ok("Comps tab unchanged: no peer context there", !(await p.$("#pcValSec")) && !(await p.$("#pcVSvg")));
  await p.click(".ccbox .chip >> nth=0"); await p.waitForTimeout(400);
  const chat=p.fn.find(f=>f.fn==="comps-chat");
  ok("comps-chat request carries nothing about the marked deal", !!chat && !SECRETS.some(s=>chat.raw.includes(s)) && !/Quillfeather|pc_mark|"mark"/.test(chat.raw), chat&&chat.raw.slice(0,200));
  ok("no function call carries the deal", p.fn.every(f=>!SECRETS.some(s=>f.raw.includes(s))), p.fn.map(f=>f.fn));
  await p.close();

  // ---- CEO login: read view, read only
  p=await pg({hash:"#ceo"});
  await p.evaluate(()=>{ S.session.role="ceo"; render(); });
  await p.goto(BASE+"#deal/d1"); await p.waitForTimeout(300);
  ok("CEO: read view has the folded section", !(await p.$("#dealForm")) && await p.getAttribute('#pcDeal button[data-act="pc-fold"]',"aria-expanded")==="false");
  await openPC(p);
  ok("CEO: opens with the deal marked; no edit button inside", !!(await p.$("#pcDSvg g.isdeal")) && (await txt(p,"#pcDealBody .pcsay")).includes("about 1.3x book") && (await p.$$('#pcDealBody [data-act="edit-deal"]')).length===0);
  await p.evaluate(()=>{ window.__mock.ping("deals"); }); await p.waitForTimeout(500);
  ok("CEO: stays open when the drawer is rebuilt by live data", await p.getAttribute('#pcDeal button[data-act="pc-fold"]',"aria-expanded")==="true" && !!(await p.$("#pcDSvg")));
  await p.goto(BASE+"#valuation"); await p.waitForTimeout(300);
  ok("CEO: Valuation tab picker too", (await p.$$("#pc_mark option")).length===4);
  ok("CEO: no function carries the deal", p.fn.every(f=>!SECRETS.some(s=>f.raw.includes(s))));
  await p.close();

  // ---- touch
  p=await pg({vp:{width:390,height:844}, touch:true});
  await p.goto(BASE+"#deal/d1"); await p.waitForSelector("#dealForm"); await p.tap('#pcDeal button[data-act="pc-fold"]'); await p.waitForTimeout(250);
  await p.$eval("#pcDSvg",e=>e.scrollIntoView()); await p.tap('#pcDSvg g.pcpt[data-t="RNR"]'); await p.waitForTimeout(80);
  ok("touch: tapping a dot reads it", (await txt(p,"#pcDRead")).includes("(RNR)") && (await txt(p,"#pcDRead")).includes("14.0%"), await txt(p,"#pcDRead"));
  await p.close();

  // ---- fewer than five peers
  p=await pg({val:peers(d=>{ d.companies=d.companies.filter(c=>["LSE:LRE","ACGL","EG","RNR"].includes(c.ticker)); return d; })});
  await p.goto(BASE+"#deal/d1"); await p.waitForSelector("#dealForm"); await openPC(p);
  ok("fewer than five: no line, says why", !(await p.$("#pcDLine")) && (await txt(p,"#pcDealBody .pcfit"))==="Only 4 peers can go into the peers' line, which needs at least 5, so none is drawn." && (await txt(p,"#pcDealBody .pcsay")).includes("With no peers' line"), await txt(p,"#pcDealBody .pcfit"));
  ok("unlisted settings peers listed as left out", (await txt(p,"#pcDealBody .pcleft")).includes("(AXS): not in the saved figures"));
  await p.close();

  // ---- returns hardly vary (the valuation suite's own figures, with returns 12.1% to 12.9%; Beazley, at 12.1%, is excluded)
  p=await pg({val:(()=>{ const d=fake(DEFAULT,ASOF,FY); d.companies.forEach((c,i)=>{ c.robv=+(12.1+i*0.07).toFixed(2); }); return d; })()});
  await p.goto(BASE+"#deal/d1"); await p.waitForSelector("#dealForm"); await openPC(p);
  ok("no variation in returns: no line, says why", !(await p.$("#pcDLine")) && (await txt(p,"#pcDealBody .pcfit")).startsWith("The peers' returns hardly vary (12.2% to 12.9%)"), await txt(p,"#pcDealBody .pcfit"));
  ok("valuation suite figures: twelve peers plotted, Beazley hollow", (await p.$$("#pcDSvg g.pcpt")).length===13 && (await p.$$("#pcDSvg .pcm.hollow")).length===1);
  await p.close();

  // ---- meaningless fit, and axes that don't start at zero
  p=await pg({val:peers(d=>{ const set={"LSE:LRE":[28,1.5],"ACGL":[30,1.2],"EG":[32,1.8],"RNR":[34,1.2],"AXS":[36,1.5]}; d.companies=d.companies.filter(c=>set[c.ticker]).map(c=>({...c, robv:set[c.ticker][0], pbv:set[c.ticker][1]})); return d; }),
    deals:[["deals","d1",{codename:"Project Quillfeather",stage:"LOI",ev:150,equity:100,netIncome:30,updatedAt:Date.now()}]]});
  await p.goto(BASE+"#deal/d1"); await p.waitForSelector("#dealForm"); await openPC(p);
  ok("meaningless fit: no line, R² given", !(await p.$("#pcDLine")) && (await txt(p,"#pcDealBody .pcfit"))==="P/BV barely follows the return on BV across these 5 peers (R² 0.00), so no line is drawn.", await txt(p,"#pcDealBody .pcfit"));
  ok("x axis says where it starts", (await p.$$eval("#pcDSvg text.pcax",t=>t.map(x=>x.textContent)))[0].startsWith("Return on book value (%), axis starts at "), await p.$$eval("#pcDSvg text.pcax",t=>t.map(x=>x.textContent)));
  await p.close();

  // ---- nothing saved yet: says to open Valuation, no chart, no call
  p=await pg({val:null});
  await p.goto(BASE+"#deal/d1"); await p.waitForSelector("#dealForm"); await openPC(p);
  ok("nothing saved: says to open Valuation and refresh; no chart", (await txt(p,"#pcDealBody")).includes("No Valuation figures are saved yet. Open Valuation and click Refresh from Kensho") && !(await p.$("#pcDSvg")));
  ok("nothing saved: no function called", p.fn.length===0, p.fn);
  await p.close();

  // ---- example data (empty tracker): example deals, saved peers
  p=await pg({deals:[], hash:"#ceo"});
  await p.goto(BASE+"#deal/xd1"); await p.waitForTimeout(300); await openPC(p);
  ok("example data: peers shown; the example deal says which figures are missing", (await p.$$("#pcDSvg g.pcpt")).length===7 && (await txt(p,"#pcDealBody .pcmiss")).startsWith("Equity and Net income are missing"), await txt(p,"#pcDealBody .pcmiss"));
  await p.close();
  p=await pg({deals:[], val:null, hash:"#ceo"});
  await p.goto(BASE+"#deal/xd1"); await p.waitForTimeout(300); await openPC(p);
  ok("example data, nothing saved: says the peers need the live tracker", (await txt(p,"#pcDealBody")).includes("The peers come from the live tracker's saved Valuation figures"));
  await p.close();

  ok("no page errors", errs.length===0, errs);
  await b.close();
  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
