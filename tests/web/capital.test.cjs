// Capital view (web/index.html, section "capital view"; the CEO view's Capital mode): the pure block
// (capital-view-begin/end) under Node, then the page. Capital = valuation x stake (100% where no stake is entered),
// premium, book value and net income in the active pipeline, price to book, by stage and by the quarter each deal is
// due to close, and every active deal's economics in one table that copies as a table. Corp Dev and the CEO login see
// the same; the External / Internal filter; the mode remembered; nothing written; example rows aren't copied; desktop
// and phone. Every deal and person here is made up.
const OUTDIR=require("path").join(__dirname,"../out"); require("fs").mkdirSync(OUTDIR,{recursive:true});
const { chromium } = require("playwright"); const fs=require("fs"), path=require("path"), vm=require("vm");
const WEB=path.join(__dirname,"../../web"); const MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8"); const BASE="http://localhost:8123/";
const PAGE=fs.readFileSync(WEB+"/index.html","utf8");
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };
const cut=(a,b)=>{ const i=PAGE.indexOf(a), j=PAGE.indexOf(b); return i>0 && j>i ? PAGE.slice(i,j) : ""; };
const near=(a,b)=>a!=null && Math.abs(a-b)<1e-9;

// ---- 1. The pure block, under Node
const X=(()=>{ const ctx=vm.createContext({}); vm.runInContext(cut("// capital-view-begin","// capital-view-end")+"\n;this.X={capBuild, capSum, capQuarter, capNum};", ctx); return ctx.X; })();
{
  const deals=[
    {id:"a", codename:"Project Ash", target:"Ashdown Re", stage:"Diligence", track:"Acquire", ev:400, stake:100, gwp:300, equity:250, netIncome:25, cor:96, closingDate:"2027-03-31"},
    {id:"b", codename:"Project Bay", stage:"LOI", track:"Acquire", ev:200, stake:40, gwp:100, equity:160, netIncome:-8, cor:104, closingDate:"2027-05-15"},
    {id:"c", codename:"Project Cove", stage:"LOI", track:"Add", ev:50, stake:"", gwp:"", equity:"", netIncome:"", cor:"", closingDate:"2026-11-30"},
    {id:"d", codename:"Project Dune", stage:"Screening", track:"Acquire", ev:"", stake:25, gwp:80, equity:40, netIncome:4, cor:92, closingDate:""},
    {id:"e", codename:"", target:"Elm Mutual", stage:"NDA signed", track:"Acquire", ev:90, stake:150, gwp:0, equity:0, netIncome:0, cor:"n/d", closingDate:"2027-02-30x"}];
  const M=X.capBuild(deals, "2026-12-30"), by=Object.fromEntries(M.rows.map(r=>[r.id,r]));
  ok("node: rows by stage, then capital", M.rows.map(r=>r.id).join()==="a,b,c,e,d", M.rows.map(r=>r.id));
  ok("node: capital is valuation x stake; no stake, or one out of range, counts at 100%", by.a.capital===400 && by.b.capital===80 && by.c.capital===50 && by.c.stake===null && by.e.capital===90 && by.e.stake===null && by.d.capital===null);
  ok("node: P/BV, P/E and ROE need the figures above zero where they divide", near(by.a.pb,1.6) && near(by.a.pe,16) && near(by.a.roe,10) && near(by.b.pb,1.25) && by.b.pe===null && near(by.b.roe,-5) && by.c.pb===null && by.d.pb===null && near(by.d.roe,10) && by.e.pb===null && by.e.roe===null);
  ok("node: a deal with no codename goes by its target", by.e.name==="Elm Mutual");
  const T=M.total;
  ok("node: totals count only the deals that have each figure", T.n===5 && T.ev===740 && T.evN===4 && T.capital===620 && T.capN===4 && T.assumed===2 && T.gwp===480 && T.gwpN===4 && T.equity===450 && T.eqN===4 && T.ni===21 && T.niN===4, T);
  ok("node: pipeline P/BV and P/E are across the deals with both; the combined ratio is weighted by premium", near(T.pb,600/410) && T.pbN===2 && near(T.pe,16) && T.peN===1 && near(T.cor,(96*300+104*100+92*80)/480) && T.corN===3, [T.pb,T.pe,T.cor]);
  ok("node: late stage is LOI and diligence", M.late.n===3 && M.late.capital===530);
  ok("node: by stage, in pipeline order", M.byStage.map(b=>b.stage+":"+b.sum.n+":"+b.sum.capital).join()==="Screening:1:0,NDA signed:1:90,LOI:2:130,Diligence:1:400");
  ok("node: by track", M.tracks.Acquire.n===4 && M.tracks.Acquire.capital===570 && M.tracks.Add.n===1 && M.tracks.Add.capital===50);
  ok("node: by closing quarter, oldest first, a passed target flagged; no target apart", M.quarters.map(q=>`${q.label}:${q.sum.n}:${q.sum.capital}:${q.past}:${q.names.join("+")}`).join("|")==="Q4 2026:1:50:1:Project Cove|Q1 2027:1:400:0:Project Ash|Q2 2027:1:80:0:Project Bay"
    && M.none.sum.n===2 && M.none.sum.capital===90 && M.none.names.join()==="Elm Mutual,Project Dune", [M.quarters, M.none]);
  ok("node: the quarters and no-target rows add back to the total", M.quarters.reduce((s,q)=>s+q.sum.capital,0)+M.none.sum.capital===T.capital && M.byStage.reduce((s,b)=>s+b.sum.capital,0)===T.capital);
  ok("node: quarter of a date", X.capQuarter("2027-01-01").label==="Q1 2027" && X.capQuarter("2027-12-31").key==="2027-Q4" && X.capQuarter("2027-13-01")===null && X.capQuarter("")===null && X.capQuarter("15 Jan 2027")===null);
  const E=X.capBuild([], "2026-12-30");
  ok("node: nothing in", E.rows.length===0 && E.total.n===0 && E.total.pb===null && E.total.cor===null && E.quarters.length===0 && X.capBuild(null).rows.length===0 && X.capBuild([null,{}]).rows.length===0);
  ok("node: odd values are no figure", X.capNum("")===null && X.capNum(null)===null && X.capNum("abc")===null && X.capNum(true)===null && X.capNum("12.5")===12.5 && X.capNum(0)===0);
}

// ---- 2. The page
const iso=ms=>{ const d=new Date(ms); return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10); };
const Y=new Date().getFullYear()+1;
const D=o=>({bankerIds:[], links:[], updatedAt:Date.now()-86400000, ...o});
const SEED=[
  ["deals","d1",D({codename:"Project Harbor",target:"Calloway Insurance Co",type:"Acquisition",stage:"Diligence",ev:400,stake:100,gwp:300,equity:250,netIncome:25,cor:96,closingDate:`${Y}-03-31`})],
  ["deals","d2",D({codename:"Project Lumen",target:"Tarrow Mutual",type:"Minority investment",stage:"LOI",ev:200,stake:40,gwp:100,equity:160,netIncome:-8,cor:104,closingDate:`${Y}-05-15`})],
  ["deals","d3",D({codename:"Project Ember",target:"Hearth Programs <i>",type:"MGA / program",stage:"LOI",ev:50,closingDate:"2020-11-30"})],
  ["deals","d4",D({codename:"Project Cedar",target:"Northwind Holdings",type:"Acquisition",stage:"Screening",stake:25,gwp:80,equity:40,netIncome:4,cor:92})],
  ["deals","d5",D({codename:"Project Quill",target:"Fable & Finch Re",type:"Acquisition",stage:"Dead",ev:900,gwp:900,equity:900})],
  ["deals","d6",D({codename:"Project Birch",target:"Alder Specialty",type:"Acquisition",stage:"On hold",ev:700})]];

(async()=>{
  const b=await chromium.launch(); const errs=[], stray=[];
  async function pg(opts={}){
    const ctx=await b.newContext({viewport:opts.vp||{width:1440,height:1000}, ...(opts.vp&&opts.vp.width<700?{isMobile:true, hasTouch:true}:{})});
    await ctx.grantPermissions(["clipboard-read","clipboard-write"],{origin:"http://localhost:8123"});
    const p=await ctx.newPage(); p.on("pageerror",e=>errs.push(String(e)));
    await ctx.route("**/*",r=>{ const u=r.request().url();
      if(/supabase\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:MOCK});
      if(/config\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:'window.DEALDESK_CONFIG={supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k"};'});
      if(u.startsWith(BASE)) return r.fulfill({contentType:"text/html",body:PAGE});
      if(/google\.com\/s2\/favicons/.test(u)) return r.fulfill({status:404,body:""});
      stray.push(u); return r.fulfill({status:404,body:""}); });
    await p.addInitScript(([s,m])=>{ window.__seed=s; if(m) localStorage.setItem("dealdesk.ceoMode",m); }, [opts.seed||SEED, opts.mode||""]);
    await p.goto(BASE+"#deals"); await p.waitForTimeout(500);
    await p.evaluate(()=>{ window.__mock.store.profiles.c1={id:"c1", username:"ceo", display_name:"Dana Whitcombe", role:"ceo"}; S.profiles.c1={name:"Dana Whitcombe", username:"ceo", role:"ceo"}; });
    if(opts.ceo) await p.evaluate(()=>{ S.session.role="ceo"; window.__mock.store.profiles.u1.role="ceo"; window.__mock.store.profiles.u1.display_name="Dana Whitcombe"; window.__mock.store.profiles.c1.role="corpdev"; });
    await p.evaluate(()=>{ location.hash="#ceo"; }); await p.waitForTimeout(400);
    return p; }
  const txt=(p,sel)=>p.textContent(sel).then(t=>(t||"").replace(/\s+/g," ").trim()).catch(()=>"");
  const tiles=p=>p.$$eval("#capTiles .tile",l=>l.map(t=>[...t.children].map(x=>x.textContent.trim()).join(" | ")));
  const rowsOf=(p,sel)=>p.$$eval(sel+" tbody tr",l=>l.map(r=>[...r.cells].map(c=>[...c.children].filter(x=>x.matches("div")).length ? [...c.children].map(x=>x.textContent.replace(/\s+/g," ").trim()).join(" / ") : c.textContent.replace(/\s+/g," ").trim()).join(" | ").trim()));
  const noScroll=p=>p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth);
  const readClip=p=>p.evaluate(async()=>{ const out={}; for(const it of await navigator.clipboard.read()) for(const t of it.types) out[t]=await (await it.getType(t)).text(); return out; });
  const capital=async p=>{ await p.click('button[data-act="ceo-mode"][data-v="capital"]'); await p.waitForTimeout(300); };

  // ---- Corp Dev
  let p=await pg();
  ok("three views: Dashboard, Capital, Pipeline slide; Dashboard first", (await p.$$eval('button[data-act="ceo-mode"]',l=>l.map(x=>x.textContent+":"+x.getAttribute("aria-pressed")).join()))==="Dashboard:true,Capital:false,Pipeline slide:false" && !(await p.$("#capView")));
  await capital(p);
  ok("Capital replaces the dashboard and is remembered", !!(await p.$("#capView")) && !(await p.$("#smBox")) && !(await p.$("#ceoDeals")) && await p.evaluate(()=>localStorage.getItem("dealdesk.ceoMode")==="capital"));
  let T=await tiles(p);
  ok("tiles: capital, late stage, premium and book value, price to book", JSON.stringify(T)===JSON.stringify([
    "$530M | Capital if every active deal closed | External $480M · Internal $50M | 1 deal with no valuation, not counted",
    "$530M | Capital at LOI or diligence | 3 deals",
    "$480M | Premium (GWP) in the pipeline | Book value $450M · Net income $21M | Combined ratio 97.0%, weighted by premium (3 of 4)",
    "1.46x | Price to book across the pipeline | 2 of 4 deals with a valuation and book value | P/E 16.0x (1 of 4)"]), T);
  let R=await rowsOf(p,"#capStages");
  ok("capital by stage, with the pipeline total", JSON.stringify(R)===JSON.stringify(["Screening | 1 | n/d | n/d | 80 | 40 | 4.0 | n/d","NDA signed | 0 | n/d | n/d | n/d | n/d | n/d | n/d","LOI | 2 | 250 | 130 | 100 | 160 | -8.0 | 1.25x","Diligence | 1 | 400 | 400 | 300 | 250 | 25 | 1.60x","Active pipeline | 4 | 650 | 530 | 480 | 450 | 21 | 1.46x"]), R);
  R=await rowsOf(p,"#capQuarters");
  ok("capital by closing target: a passed target says so, no target apart, and the total", JSON.stringify(R)===JSON.stringify(["Q4 2020 Passed | 1 | 50 | Project Ember",`Q1 ${Y} | 1 | 400 | Project Harbor`,`Q2 ${Y} | 1 | 80 | Project Lumen`,"No closing target | 1 | n/d | Project Cedar","Active pipeline | 4 | 530 |"]), R);
  R=await rowsOf(p,"#capDealsT");
  const fd=s=>new Date(s+"T00:00:00").toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric"});
  ok("deal economics: every active deal, late stage first, then the total", R.length===5 && R[0]===`Project HarborExternal / Calloway Insurance Co | Diligence | 400 | 100% | 400 | 300 | 250 | 25 | 96.0% | 1.60x | 16.0x | 10.0% | ${fd(`${Y}-03-31`)}`
    && R[1].startsWith("Project LumenExternal / Tarrow Mutual | LOI | 200 | 40% | 80 | 100 | 160 | -8.0 | 104.0% | 1.25x | n/d | -5.0% | ") && R[2].startsWith("Project EmberInternal / Hearth Programs <i> | LOI | 50 | Not set | 50 | n/d | n/d | n/d | n/d | n/d | n/d | n/d | ")
    && R[3]==="Project CedarExternal / Northwind Holdings | Screening | n/d | 25% | n/d | 80 | 40 | 4.0 | 92.0% | n/d | n/d | 10.0% | Not set" && R[4]==="Active pipeline | 4 deals | 650 |  | 530 | 480 | 450 | 21 | 97.0% | 1.46x | 16.0x |  |", R);
  ok("dropped and on-hold deals are not in it", !(await txt(p,"#capView")).includes("Project Quill") && !(await txt(p,"#capView")).includes("Project Birch"));
  ok("a typed target is text, never markup", !(await p.$("#capDealsT .t2 i")) && !(await p.$("#capQuarters i")));
  ok("the source line says what is derived and what isn't applied", /Capital is valuation × stake; a deal with no stake entered counts at 100%\. Before financing, costs and price adjustments, with no probability applied\./.test(await txt(p,"#capSource")) && /are derived/.test(await txt(p,"#capSource")));
  ok("Board pack and Print stay; no sideways scroll", await p.isVisible('button[data-act="board-pack"]') && await p.isVisible('button[data-act="print"]') && await noScroll(p));
  await p.screenshot({path:path.join(OUTDIR,"capital.png"), fullPage:true});
  // copy
  await p.evaluate(()=>navigator.clipboard.writeText("(empty)"));
  await p.click("#capCopy"); await p.waitForTimeout(300);
  const clip=await readClip(p), lines=(clip["text/plain"]||"").split("\n");
  ok("Copy as table: a header, each deal, the total and the source, tab-separated", lines[0]==="Deal\tTarget\tStage\tValuation ($M, 100%)\tStake\tCapital ($M)\tGWP ($M)\tBook value ($M)\tNet income ($M)\tCombined ratio\tP/BV\tP/E\tROE\tClosing target"
    && lines[1]===`Project Harbor\tCalloway Insurance Co\tDiligence\t400\t100%\t400\t300\t250\t25\t96.0%\t1.60x\t16.0x\t10.0%\t${fd(`${Y}-03-31`)}` && lines[5]==="Active pipeline\t\t4 deals\t650\t\t530\t480\t450\t21\t97.0%\t1.46x\t16.0x\t\t" && lines[6]==="" && /^Source: Corp Dev deal tracker as of /.test(lines[7]) && lines.length===8, lines);
  ok("Copy as table: a formatted table too, with typed text escaped", /<table/.test(clip["text/html"]||"") && (clip["text/html"].match(/<tr/g)||[]).length===6 && clip["text/html"].includes("Hearth Programs &lt;i&gt;") && (await txt(p,"#toastRoot"))==="Deal economics copied as a table. Paste it into Excel, Outlook or Word.");
  // a row opens the deal
  await p.click('#capDealsT tr[data-id="d2"]'); await p.waitForTimeout(300);
  ok("a row opens that deal", await p.evaluate(()=>!!S.drawer && S.drawer.kind==="view-deal" && S.drawer.id==="d2"));
  await p.keyboard.press("Escape"); await p.waitForTimeout(250);
  // the filter
  await p.click('.ceotrack [data-v="add"]'); await p.waitForTimeout(300);
  T=await tiles(p);
  ok("the Internal filter: only those deals", T[0]==="$50M | Capital if every active deal closed | External n/d · Internal $50M | Valuation × stake (derived)" && (await rowsOf(p,"#capDealsT")).length===2, T);
  await p.evaluate(()=>navigator.clipboard.writeText("(empty)")); await p.click("#capCopy"); await p.waitForTimeout(300);
  const c2=(await readClip(p))["text/plain"].split("\n");
  ok("the copy follows the filter and says so", c2.length===5 && c2[1].startsWith("Project Ember\t") && / Internal deals only\./.test(c2[4]), c2);
  await p.click('.ceotrack [data-v="all"]'); await p.waitForTimeout(300);
  // a colleague's save
  await p.evaluate(()=>window.__mock.otherSave("deals","d4",{ev:100})); await p.waitForTimeout(500);
  ok("a colleague's save shows without a reload", (await tiles(p))[0].startsWith("$555M | Capital if every active deal closed | External $505M · Internal $50M | Valuation × stake (derived)"), await tiles(p));
  ok("the view wrote nothing", await p.evaluate(()=>window.__mock.log.filter(l=>l.op!=="select").length===0), await p.evaluate(()=>window.__mock.log.filter(l=>l.op!=="select")));
  await p.click('button[data-act="ceo-mode"][data-v="dash"]'); await p.waitForTimeout(300);
  ok("back to the Dashboard", !(await p.$("#capView")) && !!(await p.$("#smBox")));

  // ---- the CEO login; the mode remembered
  p=await pg({ceo:true, mode:"capital"});
  ok("CEO: the remembered view opens, with the same figures", (await tiles(p))[0].startsWith("$530M | Capital if every active deal closed") && (await rowsOf(p,"#capDealsT")).length===5 && !!(await p.$("#capCopy")));
  ok("CEO: nothing written", await p.evaluate(()=>window.__mock.log.filter(l=>l.op!=="select").length===0));

  // ---- no active deals; an empty tracker (example rows)
  p=await pg({seed:[SEED[4]], mode:"capital"});
  ok("no active deals: it says so", (await txt(p,"#capView"))==="No active deals.");
  p=await pg({seed:[], mode:"capital"});
  ok("example rows show, marked Example", (await p.$$eval("#capDealsT .ex",l=>l.length))>0);
  await p.evaluate(()=>navigator.clipboard.writeText("(empty)")); await p.click("#capCopy"); await p.waitForTimeout(250);
  ok("example rows aren't copied", (await readClip(p))["text/plain"]==="(empty)" && (await txt(p,"#toastRoot"))==="Add your first deal before copying. Example rows aren't copied.");

  // ---- a phone
  p=await pg({vp:{width:390,height:800}, mode:"capital"});
  ok("phone: the tiles and tables show, and the page doesn't scroll sideways", await p.isVisible("#capTiles") && await p.isVisible("#capDealsT") && await noScroll(p));
  await p.screenshot({path:path.join(OUTDIR,"capital-phone.png"), fullPage:true});

  ok("no page errors", errs.length===0, errs); ok("no stray requests", stray.length===0, stray);
  console.log(`${pass} passed, ${fail} failed`); await b.close(); process.exit(fail?1:0);
})();
