// Banker effectiveness on the Banker CRM, in the page: the Introductions view (by firm, by person, relationships due
// for attention), Introduced by on a deal (the editor, history, conflicts' wording, Paste a deal, the CSV), and Possible
// coverage gaps under the league table. A made-up tracker with a known change history and the page's clock fixed at
// 15 Jun 2026 12:00 UTC, every figure worked by hand: multiple advisers on one deal with one source, no source recorded,
// the same deal introduced by two people at one firm, a reopened deal, small samples (no rate) and one big enough, the
// history installed and not, a banker and a deal in the trash, the drill-down lists equal to every count, market data
// unavailable, not configured and stale, the CEO login, example data, phone width, and nothing written, stored or
// requested by the view. Every person, firm, company and deal is made up.
const OUTDIR=require("path").join(__dirname,"../out"); require("fs").mkdirSync(OUTDIR,{recursive:true});
const { chromium } = require("playwright"); const fs=require("fs"); const path=require("path");
const WEB=path.join(__dirname,"../../web"); const BASE="http://localhost:8123/";
const MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8")+"\n;(window.__hseed||[]).forEach(a=>window.__mock.hist(...a));";
const MOCK_CEO=MOCK.replace('display_name:"Corp Dev 2", role:"corpdev"','display_name:"Chief Exec", role:"ceo"');
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };
const NOW="2026-06-15T12:00:00Z";
const U=s=>Date.parse(s+"T12:00:00Z"), H=s=>s+"T12:00:00.000Z";

const BANKERS=[
  ["bankers","a1",{name:"Avery One",firm:"Northwind Capital",relationship:"Strong",lastContact:"2026-06-01"}],
  ["bankers","a2",{name:"Blake Two",firm:"Northwind Capital (FIG)",relationship:"Active",lastContact:"2026-02-01"}],
  ["bankers","c1",{name:"Casey Three",firm:"Calloway Advisory",relationship:"Active",lastContact:"2026-05-01"}],
  ["bankers","t1",{name:"Tess Four",firm:"Tarrow Partners",relationship:"Developing",lastContact:"",followUpDate:"2026-06-10",followUpNote:"Lunch"}],
  ["bankers","n1",{name:"Noel Five",firm:"",relationship:"Dormant",lastContact:"2026-03-16"}]];
const D=(id,o)=>["deals",id,{codename:"Project "+id,target:"Target "+id,type:"Acquisition",stage:"Screening",bankerIds:[],createdAt:U("2026-01-01"),updatedAt:U("2026-05-20"),...o}];
const DEALS=[
  D("m1",{codename:"Project Many",stage:"Diligence",bankerIds:["c1","a2","a1","t1"],introducedBy:"a1"}),   // one source, three advisers
  D("u1",{codename:"Project Unknown",stage:"LOI",bankerIds:["c1","a1"]}),                                     // no source recorded (c1 listed first)
  D("s1",{codename:"Project Same A",target:"Shared Target Holdings",stage:"Dead",bankerIds:["a1"],introducedBy:"a1"}),
  D("s2",{codename:"Project Same B",target:"Shared Target",stage:"NDA signed",bankerIds:["a2"],introducedBy:"a2"}),
  D("r1",{codename:"Project Reopened",stage:"Screening",bankerIds:["c1"],introducedBy:"c1"}),                 // LOI, dropped, back
  D("k1",{codename:"Project Closed",stage:"Closed",bankerIds:["c1"],introducedBy:"c1"}),
  D("h1",{codename:"Project Hold",stage:"On hold",bankerIds:["c1"],introducedBy:"c1"}),
  D("p1",{codename:"Project Ours",stage:"NDA signed",bankerIds:["t1"],introducedBy:"none"}),
  ...[1,2,3,4].map(i=>D("q"+i,{stage:"LOI",introducedBy:"t1",bankerIds:["t1"]})),
  D("q5",{stage:"Closed",introducedBy:"t1",bankerIds:["t1"]}),
  D("q6",{target:"Trash Target Co",stage:"Dead",introducedBy:"t1",bankerIds:["t1"]}),
  D("x1",{stage:"Screening",introducedBy:"t1"})];                                                              // introducer not ticked
const mv=(id,from,to,day)=>["deals",id,"update",{stage:from},{stage:to},"u2",H(day)];
const ins=(id,st,day)=>["deals",id,"insert",null,{stage:st},"u2",H(day)];
const HIST=[ins("m1","Screening","2026-01-01"),mv("m1","Screening","NDA signed","2026-02-01"),mv("m1","NDA signed","LOI","2026-03-01"),mv("m1","LOI","Diligence","2026-04-01"),
  ins("s1","Screening","2026-01-01"),mv("s1","Screening","NDA signed","2026-01-20"),mv("s1","NDA signed","Dead","2026-02-20"),
  ins("s2","Screening","2026-02-01"),mv("s2","Screening","NDA signed","2026-03-01"),
  ins("r1","Screening","2026-01-01"),mv("r1","Screening","NDA signed","2026-01-10"),mv("r1","NDA signed","LOI","2026-02-01"),mv("r1","LOI","Dead","2026-03-01"),mv("r1","Dead","Screening","2026-05-01")];
const A=(name,type,side,client)=>({name,type,side,client});
const LG=(id,announced,target,advisors,more)=>({id,announced,closed:null,status:"Closed",target,buyers:["Alpha Example Corp"],sellers:[],valueM:null,currency:null,via:["WRB"],advisors,...(more||{})});
const LEAGUE={asOf:NOW,since:"2023-06-15",years:3,source:"S&P Global Capital IQ via Kensho",dropped:0,companies:[{ticker:"WRB",name:"Alpha Example Corp",deals:5}],errors:{},
  deals:[LG("1","2026-01-10","Shared Target Inc",[A("Northwind Capital LLC","Financial Advisor","sell","Shared Target Inc")]),
    LG("2","2026-03-01","Lone Example Co",[A("Northwind Capital International","Financial Advisor","sell","Lone Example Co"),A("Big Law LLP","Legal Advisor","sell","Lone Example Co")]),
    LG("3","2025-05-01","Stranger Example Ltd",[A("Example Boutique Partners LLC","Financial Advisor","sell","Stranger Example Ltd")]),
    LG("4","2026-02-01","Buy Example Inc",[A("Calloway Advisory Group L.L.C.","Financial Advisor","buy","Alpha Example Corp")]),
    LG("5","2025-11-01","Trash Target Co",[A("Tarrow Partners, Inc.","Financial Advisor","sell","Trash Target Co")]),
    LG("6","2026-02-15","Same A Example Co",[A("Northwind Capital LLC","Financial Advisor","sell","Same A Example Co")])]};   // in the tracker under its codename (Project Same A)
LEAGUE.errors={"ZZZ":"Kensho had no M&A list for this company"}; LEAGUE.dropped=3;

const showBk=async(p,id)=>{ const sel=`#drawerRoot input[name=bk][value="${id}"]`; if(await p.isVisible(sel)) return;   // Bankers on this deal: add the banker's firm first
  await p.selectOption("#bkFirmPick", await p.$eval(sel,e=>e.closest(".bkfirm").dataset.fk)); await p.click('[data-act="bk-firm-add"]'); };
(async()=>{
  const b=await chromium.launch(); const errs=[];
  async function pg(opts={}){
    const ctx=await b.newContext({viewport:opts.vp||{width:1440,height:900}, timezoneId:opts.tz||"UTC", acceptDownloads:true}); const p=await ctx.newPage();
    p.on("pageerror",e=>errs.push(String(e)));
    await p.clock.setFixedTime(new Date(opts.now||NOW));
    p.reqs=[]; p.calls=[]; p.lgMode=opts.lgMode||"ok";
    await p.route("**/*",async r=>{ const u=r.request().url(); p.reqs.push(r.request().method()+" "+u);
      if(u==="https://a.supabase.co/functions/v1/league"){ p.calls.push(JSON.parse(r.request().postData()||"{}"));
        if(p.lgMode==="503") return r.fulfill({status:503,contentType:"application/json",body:JSON.stringify({error:"not_configured",message:"Kensho isn't connected yet."})});
        if(p.lgMode==="404") return r.fulfill({status:404,contentType:"application/json",body:'{"code":"NOT_FOUND"}'});
        return r.fulfill({status:200,contentType:"application/json",body:JSON.stringify(p.league||LEAGUE)}); }
      if(/supabase\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:opts.ceo?MOCK_CEO:MOCK});
      if(/config\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:'window.DEALDESK_CONFIG={supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k"};'});
      if(u.startsWith(BASE)) return r.fulfill({contentType:"text/html",body:fs.readFileSync(WEB+"/index.html","utf8")});
      return r.fulfill({status:404,body:""}); });
    await p.addInitScript(([s,h,nh,mode])=>{ window.__seed=s; window.__hseed=h; if(nh) window.__noHistory=true; try{ localStorage.setItem("dealdesk.bankerMode",mode); }catch{} },
      [opts.seed||[...BANKERS,...DEALS], opts.noHistory?[]:HIST, !!opts.noHistory, opts.mode||"intro"]);
    await p.goto(BASE+(opts.hash||"#bankers")); await p.waitForTimeout(700); return p; }
  const txt=async (p,sel)=>((await p.textContent(sel).catch(()=>""))||"").replace(/\s+/g," ").trim();
  const rows=async (p,sel)=>p.$$eval(sel+" tbody tr",rs=>rs.map(r=>[...r.children].map(c=>c.innerText.replace(/\s+/g," ").trim()).join("|")));
  const store=p=>p.evaluate(()=>JSON.stringify(window.__mock.store)+"|"+JSON.stringify({...localStorage})+"|"+JSON.stringify({...sessionStorage}));
  const noScroll=p=>p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1);
  // every count button opens a list with exactly that many deals
  async function drillAll(p, scope){
    const keys=await p.$$eval(`${scope} [data-act="bx-drill"]`,bs=>bs.map(b=>[b.dataset.k,+b.textContent.trim()])); const bad=[];
    for(const [k,n] of keys){ await p.click(`[data-act="bx-drill"][data-k="${k.replace(/"/g,'\\"')}"]`); await p.waitForTimeout(40);
      const m=(await p.$$("#bxDrill tbody tr")).length, said=await txt(p,"#bxDrill .drillbar span");
      if(m!==n || !said.endsWith(`${n} deal${n===1?"":"s"}`)) bad.push([k,n,m,said]); }
    if(keys.length){ await p.click('[data-act="bx-drill-clear"]').catch(()=>{}); }
    return {n:keys.length, bad}; }

  // ---- Corp Dev, change history installed
  let p=await pg();
  const before=await store(p);
  ok("three views in the Banker CRM switch, Introductions shown", JSON.stringify(await p.$$eval('[data-act="bmode"]',bs=>bs.map(b=>b.textContent+":"+b.getAttribute("aria-pressed"))))==='["Bankers:false","Introductions:true","League table:false"]');
  ok("the view asks nothing of the league function", p.calls.length===0, p.calls.length);
  ok("headline", (await txt(p,"#bxH"))==="15 deals in the tracker; 13 with a banker recorded as the source", await txt(p,"#bxH"));
  ok("status: the change history where it has the deal, the current stage otherwise", (await txt(p,".insstat")).startsWith("How far each deal got uses the change history"), await txt(p,".insstat"));
  ok("status: how many deals the history doesn't cover, and that rates then can't be compared (review H2)", (await txt(p,".insstat")).includes("11 of the 15 deals have no change history, so their furthest stage is their current stage and rates between rows can't be compared fairly."), await txt(p,".insstat"));
  ok("the furthest-stage rule in one line on screen (review L14)", (await txt(p,"#bxRule"))==="A deal counts as reaching a stage if it is there now, is further on, or the change history shows it was there. A dropped or on-hold deal with no record of how far it got is counted as stage not known.");
  ok("a history read cut short is said (review L12)", await p.evaluate(()=>{ S.ins.hist.partial=true; render(); const t=document.querySelector(".insstat").textContent; S.ins.hist.partial=false; render(); return /Only the first [\d,]+ changes of the history were read/.test(t); }));
  ok("source line: by a banker, not by a banker, no recorded source", (await txt(p,".bxsrc"))==="Source: 13 introduced by a banker, 1 not introduced by a banker, 1 with no recorded source.", await txt(p,".bxsrc"));
  const FIRMS=["Calloway Advisory No rate: 1 introduced deal has no known furthest stage|3|2 of 2 known|2 of 2 known|1 of 2 known|1|1|1","Northwind Capital Too few to show a rate|2 (3 records)|2 of 2 known (3 records)|1 of 2 known|0 of 2 known|0|0|1","Tarrow Partners No rate: 1 introduced deal has no known furthest stage|7|5 of 6 known|5 of 6 known|1 of 6 known|1|2|0"];
  ok("by firm: listed by name; the same deal from two people at one firm once; rates only from 5 known deals", JSON.stringify(await rows(p,"#bxFirms table.bxtbl"))===JSON.stringify(FIRMS), await rows(p,"#bxFirms table.bxtbl"));
  const PEOPLE=["Casey Three Calloway Advisory No rate: 1 introduced deal has no known furthest stage|3|2 of 2 known|2 of 2 known|1 of 2 known|1|1|1","Avery One Northwind Capital Too few to show a rate|2|2 of 2 known|1 of 2 known|0 of 2 known|0|0|1","Blake Two Northwind Capital Too few to show a rate|1|1 of 1 known|0 of 1 known|0 of 1 known|0|1|0","Tess Four Tarrow Partners No rate: 1 introduced deal has no known furthest stage|7|5 of 6 known|5 of 6 known|1 of 6 known|1|2|0"];
  ok("by person: multiple advisers on one deal with one source; no source counted for no one; firm then name", JSON.stringify(await rows(p,"#bxPeople table.bxtbl"))===JSON.stringify(PEOPLE), await rows(p,"#bxPeople table.bxtbl"));
  ok("the count with no recorded source is said beside the figures", (await txt(p,"#bxFirms .source")).startsWith("1 deal in the tracker has no recorded source and counts for no one as introduced") && (await txt(p,"#bxPeople .source")).startsWith("1 deal in the tracker has no recorded source"));
  ok("by firm: a banker's introductions follow them to their current firm, said in one sentence (review M7)", (await txt(p,"#bxFirms .source")).includes("A banker's introductions count for the firm they are at now in the CRM, not the firm they were at when they introduced the deal."));
  ok("one firm identity: spellings the league table groups are one firm here, said so (review L4)", (await txt(p,"#bxFirms .source")).includes("Firms are grouped as the league table groups them") && await p.evaluate(()=>{ const M=bxModel({deals:[{id:"f1",target:"T1",stage:"LOI",introducedBy:"x1"},{id:"f2",target:"T2",stage:"LOI",introducedBy:"x2"}], bankers:[{id:"x1",name:"X One",firm:"Tarrow Partners"},{id:"x2",name:"X Two",firm:"Tarrow Partners LLC"}]}, bxRules({})); return M.firms.length===1 && M.firms[0].c.n===2; }));
  ok("a banker with no deals isn't listed, and it says so", (await txt(p,"#bxPeople .source")).includes("1 banker with no deals linked isn't listed."));
  ok("no score, grade or ranking", !/\b(score|scores|grade|rank|ranks|#1)\b/i.test((await txt(p,"#view")).replace("A list with the reason for each, not a score;","")) && (await txt(p,"#view")).includes("Rows are listed by name, not ranked."));
  let D1=await drillAll(p,"#view");
  ok(`drill-down lists equal their counts (${D1.n} lists)`, D1.n>=40 && !D1.bad.length, D1.bad);
  await p.click('[data-act="bx-drill"][data-k="p:c1:loi"]'); await p.waitForTimeout(60);
  const reo=await rows(p,"#bxDrill table");
  ok("reopened deal: once, at LOI from the change history; closed one from its current stage", reo.length===2 && reo.some(r=>r.startsWith("Project Reopened")&&r.includes("Furthest stage: LOI (from the change history)")) && reo.some(r=>r.startsWith("Project Closed")&&r.includes("Furthest stage: Closed (from its current stage)")), reo);
  await p.click('[data-act="bx-drill"][data-k="f:northwind capital:intro"]'); await p.waitForTimeout(60);
  const dup=await rows(p,"#bxDrill table");
  ok("duplicate introductions: Same A and Same B are one deal for the firm, said so, both records openable", dup.length===2 && dup.some(r=>r.startsWith("Project Same A")&&r.includes("Counted once with Project Same B: the same target")) && (await p.$$('#bxDrill [data-act="view-deal"][data-id="s1"], #bxDrill [data-act="view-deal"][data-id="s2"]')).length===2, dup);
  ok("the note says totals count records and rows count deals (review M3)", (await txt(p,"#bxFirms .source")).includes("Totals count records; the rows count deals: two records of one deal (the same target, unless Tidy up has marked them as different) count once and show as (2 records)."), await txt(p,"#bxFirms .source"));
  // records that must stay separate: a similar but different target, and a pair Tidy up was told are different
  const sep=await p.evaluate(()=>{ const r=bxRules({}), d=(id,t)=>({id, codename:"Project "+id, target:t, stage:"LOI", introducedBy:"a1", bankerIds:["a1"]});
    const M=bxModel({deals:[d("h1","Harbor Specialty"),d("h2","Harbor Specialty Re"),d("y1","Cyber MGA"),d("y2","UK cyber MGA (minority stake)"),d("e1","Acme Insurance Company"),d("e2","Acme Holdings Ltd"),{...d("k1","Alpha Example Target"),codename:"Project Kestrel Example"},{...d("k2","Beta Example Target"),codename:"Project Kestrel Example"}], bankers:[{id:"a1",name:"A",firm:"F"}]}, r);
    return M.lists["p:a1:intro"].items.map(x=>x.deals.map(z=>z.id).join("+")).join(","); });
  ok("records that must stay separate stay separate (similar targets; one codename, two targets); only exact target names merge (review M3)", sep==="h1,h2,y1,y2,e1+e2,k1,k2", sep);
  await p.evaluate(()=>{ const n=d=>[tdNorm(d.codename,true), tdNorm(d.target,false)], a=S.deals.find(x=>x.id==="s1"), b=S.deals.find(x=>x.id==="s2");
    S.settings=S.settings||{}; S.settings.tidy={dismissed:{"dupdeal:s1|s2":tdFp([...n(a),...n(b)])}}; render(); });
  ok("Tidy up's 'not the same deal' is honoured: two deals again", JSON.stringify((await rows(p,"#bxFirms table.bxtbl")).find(r=>r.startsWith("Northwind")))==='"Northwind Capital Too few to show a rate|3|3 of 3 known|1 of 3 known|0 of 3 known|0|0|1"', (await rows(p,"#bxFirms table.bxtbl")).find(r=>r.startsWith("Northwind")));
  await p.evaluate(()=>{ delete S.settings.tidy; render(); });
  await p.click('[data-act="bx-drill"][data-k="t:unknown"]'); await p.waitForTimeout(60);
  ok("no recorded source: Project Unknown", JSON.stringify((await rows(p,"#bxDrill table")).map(r=>r.split("|")[0]))==='["Project Unknown Target u1"]');
  await p.click('#bxDrill tbody button[data-act="view-deal"]'); await p.waitForTimeout(150);
  ok("a deal opens from the list", (await txt(p,"#drTitle")).startsWith("Project Unknown"));
  ok("Corp Dev's read-only deal view shows Introduced by (review M6)", (await txt(p,"#drawerRoot dl.kv")).includes("Introduced byNot recorded"), await txt(p,"#drawerRoot dl.kv"));
  await p.evaluate(()=>closeDrawer()); await p.waitForTimeout(80);
  await p.click('[data-act="bx-drill-clear"]'); await p.waitForTimeout(40);
  const DUE=await p.$$eval("#bxDue .insfrom > div:first-child li",ls=>ls.map(l=>l.innerText.replace(/\s+/g," ").trim()));
  ok("due people: the reason for each, oldest contact first", JSON.stringify(DUE)===JSON.stringify([
    "Never Tess Four · Tarrow Partners No contact recorded · On 7 active deals with no contact recorded · Follow-up due 10 Jun",
    "134 days Blake Two · Northwind Capital (FIG) No contact in 134 days (last 1 Feb) · On 2 active deals with no call, meeting or email in 30 days",
    "91 days Noel Five No contact in 91 days (last 16 Mar)",
    "45 days Casey Three · Calloway Advisory On 3 active deals with no call, meeting or email in 30 days"]), DUE);
  const DUEF=await p.$$eval("#bxDue .insfrom > div:last-child li",ls=>ls.map(l=>l.innerText.replace(/\s+/g," ").trim()));
  ok("due firms", JSON.stringify(DUEF)===JSON.stringify(["Never Tarrow Partners 1 person No contact recorded with anyone there · On 7 active deals with no contact recorded · Follow-up due 10 Jun","45 days Calloway Advisory 1 person On 3 active deals with no call, meeting or email in 30 days"]), DUEF);
  ok("due: a list, not a score; follow-ups named for Corp Dev", (await txt(p,"#bxDue .source")).startsWith("A list with the reason for each, not a score") && (await txt(p,"#bxDue .source")).includes("a follow-up due today or late"));
  await p.click('#bxDue [data-act="bx-drill"][data-k="due:p:c1"]'); await p.waitForTimeout(60);
  ok("due: 'on 3 active deals' lists them (review L8)", JSON.stringify((await rows(p,"#bxDrill table")).map(r=>r.split("|")[0].split(" Target")[0]).sort())==='["Project Many","Project Reopened","Project Unknown"]', await rows(p,"#bxDrill table"));
  await p.click('[data-act="bx-drill-clear"]'); await p.waitForTimeout(40);
  await p.click('#bxDue li[data-act="edit-banker"][data-id="c1"] p b'); await p.waitForTimeout(200);
  ok("Corp Dev: a due banker opens in the editor", (await txt(p,"#drTitle")).includes("Casey Three"));
  await p.evaluate(()=>closeDrawer()); await p.waitForTimeout(80);
  ok("nothing written or stored by the view (but the mode)", (await store(p))===before, "");
  await p.screenshot({path:OUTDIR+"/bankers-intro.png",fullPage:true});

  // ---- the Bankers list no longer says every linked banker brought the deal (review M6)
  await p.click('[data-act="bmode"][data-v="list"]'); await p.waitForTimeout(200);
  ok("Bankers list: 'deals linked', not 'brought us' or 'shown to us'", (await txt(p,"#view .sub")).includes("the deals each banker is linked to") && (await txt(p,"#view thead")).includes("Deals linked") && !/brought us|shown to us/.test(await txt(p,"#view")));
  await p.click('[data-act="bmode"][data-v="intro"]'); await p.waitForTimeout(200);
  // ---- Introduced by in the deal editor
  await p.evaluate(()=>goRecord("deal","u1")); await p.waitForTimeout(300);
  const opts=async()=>p.$$eval("#f_introducedBy option",os=>os.map(o=>o.value+"="+o.textContent));
  ok("editor: Not recorded, Not introduced by a banker, then the bankers ticked", JSON.stringify(await opts())===JSON.stringify(["=Not recorded","none=Not introduced by a banker","c1=Casey Three (Calloway Advisory)","a1=Avery One (Northwind Capital)"]) && (await p.inputValue("#f_introducedBy"))==="", await opts());
  await p.fill("#f_nextStep","Call the seller"); await p.click('button[data-act="save-deal"]'); await p.waitForTimeout(300);
  ok("an old deal saved without touching it: no introducedBy written", await p.evaluate(()=>!("introducedBy" in window.__mock.store.deals.u1.doc) && window.__mock.store.deals.u1.doc.nextStep==="Call the seller"));
  await p.evaluate(()=>goRecord("deal","u1")); await p.waitForTimeout(300);
  await showBk(p,"t1"); await p.check('#drawerRoot input[name=bk][value="t1"]'); await p.waitForTimeout(40);
  ok("ticking a banker adds them to the choices", (await opts()).includes("t1=Tess Four (Tarrow Partners)"));
  await p.selectOption("#f_introducedBy","t1"); await p.uncheck('#drawerRoot input[name=bk][value="t1"]'); await p.waitForTimeout(40);
  ok("unticking the chosen banker keeps the choice, marked", (await p.inputValue("#f_introducedBy"))==="t1" && (await opts()).includes("t1=Tess Four (Tarrow Partners) (not ticked above)"), await opts());
  await p.check('#drawerRoot input[name=bk][value="t1"]'); await p.selectOption("#f_introducedBy","a1");
  await p.click('button[data-act="save-deal"]'); await p.waitForTimeout(300);
  ok("saved: the source and the bankers", await p.evaluate(()=>{ const d=window.__mock.store.deals.u1.doc; return d.introducedBy==="a1" && [...d.bankerIds].sort().join()==="a1,c1,t1"; }));
  await p.evaluate(()=>goRecord("deal","u1")); await p.waitForTimeout(400);
  ok("history in words", (await txt(p,"#histList")).includes("Introduced by: Not recorded → Avery One (Northwind Capital)"), await txt(p,"#histList"));
  ok("history and conflicts word each value", await p.evaluate(()=>showVal("introducedBy","none")==="Not introduced by a banker" && showVal("introducedBy","")==="Not recorded" && showVal("introducedBy","zz")==="A banker no longer in the CRM" && labelOf("deal","introducedBy")==="Introduced by" && DEAL_FIELDS.includes("introducedBy")));
  await p.evaluate(()=>{ setFormField("introducedBy","none"); });
  ok("a conflict's Keep theirs sets the box", (await p.inputValue("#f_introducedBy"))==="none");
  await p.evaluate(()=>closeDrawer()); await p.waitForTimeout(100);
  ok("the measures follow: no deal without a source", (await txt(p,".bxsrc"))==="Source: 14 introduced by a banker, 1 not introduced by a banker, 0 with no recorded source.", await txt(p,".bxsrc"));
  // the CSV
  await p.goto(BASE+"#deals"); await p.waitForTimeout(400); await p.click('[data-act="dfilter"][data-v="all"]'); await p.waitForTimeout(100);
  const [dl]=await Promise.all([p.waitForEvent("download"), p.click('button[data-act="export"]')]);
  const csvF=OUTDIR+"/bankers-intro.csv"; await dl.saveAs(csvF); const csv=fs.readFileSync(csvF,"utf8").replace(/^﻿/,"");
  const line=k=>csv.split("\r\n").find(l=>l.startsWith(`"${k}"`))||"";
  ok("CSV: Introduced by, then Activity status last", csv.split("\r\n")[0].endsWith('"Bid deadline","Introduced by","Activity status"') && line("Project Many").endsWith('"Avery One (Northwind Capital)","Automatic"') && line("Project Ours").endsWith('"Not introduced by a banker","Automatic"') && line("Project x1").endsWith('"Tess Four (Tarrow Partners)","Automatic"'), [csv.split("\r\n")[0].slice(-40), line("Project Many").slice(-40)]);
  // Paste a deal
  const paste=async text=>{ await p.click('button[data-act="new-deal"]'); await p.waitForTimeout(200); await p.click('[data-act="pd-open"]'); await p.fill("#pd_text",text); await p.click('[data-act="pd-fill"]'); await p.waitForTimeout(150); };
  await paste("Codename: Project Paste\nBankers: Avery One\nIntroduced by: Blake Two");
  ok("paste: the introducer ticked with the bankers and chosen", JSON.stringify(await p.$$eval('#drawerRoot input[name=bk]:checked',es=>es.map(e=>e.value)))==='["a1","a2"]' && (await p.inputValue("#f_introducedBy"))==="a2");
  await p.evaluate(()=>closeDrawer()); await p.waitForTimeout(100);
  await paste("Codename: Project Paste 2\nIntroducer: not a banker");
  ok("paste: not a banker", (await p.inputValue("#f_introducedBy"))==="none");
  await p.evaluate(()=>closeDrawer()); await p.waitForTimeout(100);
  await paste("Codename: Project Paste 3\nIntroduced by: Someone Unknown");
  ok("paste: an unknown name stays not recorded and is listed", (await p.inputValue("#f_introducedBy"))==="" && (await txt(p,"#pdRem")).includes("Someone Unknown") && (await txt(p,"#pdRem")).includes("No banker in the CRM by that name"));
  await p.evaluate(()=>closeDrawer()); await p.waitForTimeout(100);
  ok("paste: nothing saved", await p.evaluate(()=>!Object.values(window.__mock.store.deals).some(r=>/Paste/.test(r.doc.codename||""))));

  // ---- the trash: a banker and a deal count nowhere
  await p.goto(BASE+"#bankers"); await p.waitForTimeout(400);
  const archC1=await p.evaluate(async()=>{ const b=S.bankers.find(x=>x.id==="c1"); const r=await S.sb.rpc("archive_banker",{banker_id:"c1", expected_updated_at:b._v}); if(r.error) throw new Error(r.error.message); return r.data.archive_id; }); await p.waitForTimeout(500);
  ok("banker in the trash: their introductions count for no one, under no longer in the CRM", (await txt(p,".bxsrc")).includes("3 introduced by a banker no longer in the CRM") && !(await txt(p,"#bxFirms")).includes("Calloway Advisory") && !(await txt(p,"#bxPeople")).includes("Casey Three") && !(await txt(p,"#bxDue")).includes("Casey Three"), await txt(p,".bxsrc"));
  await p.evaluate(async()=>{ const d=S.deals.find(x=>x.id==="q6"); const r=await S.sb.rpc("archive_deal",{deal_id:"q6", expected_updated_at:d._v}); if(r.error) throw new Error(r.error.message); }); await p.waitForTimeout(500);
  ok("deal in the trash: gone from every count", (await txt(p,"#bxH")).startsWith("14 deals in the tracker") && JSON.stringify((await rows(p,"#bxFirms table.bxtbl")).find(r=>r.startsWith("Tarrow Partners")))==='"Tarrow Partners|6|5 of 6 known (83%)|5 of 6 known (83%)|1 of 6 known (17%)|0|3|0"', (await rows(p,"#bxFirms table.bxtbl")));
  D1=await drillAll(p,"#view");
  ok("after the trash, every list still equals its count", !D1.bad.length, D1.bad);
  await p.evaluate(async id=>{ const r=await S.sb.rpc("restore_archive",{entry_id:id}); if(r.error) throw new Error(r.error.message); }, archC1); await p.waitForTimeout(700);
  ok("restored from the trash: the banker's introductions count for them again", !(await txt(p,".bxsrc")).includes("no longer in the CRM") && JSON.stringify((await rows(p,"#bxFirms table.bxtbl")).find(r=>r.startsWith("Calloway")))==='"Calloway Advisory No rate: 1 introduced deal has no known furthest stage|3|2 of 2 known|2 of 2 known|1 of 2 known|1|2|0"', (await rows(p,"#bxFirms table.bxtbl")));   // u1's source was recorded above

  // ---- possible coverage gaps under the league table (q6 in the trash: its market deal is a gap now)
  await p.click('[data-act="bmode"][data-v="league"]'); await p.waitForTimeout(400);
  ok("league table loads as before (one request)", p.calls.length===1);
  ok("the league request carries only the companies, the period and refresh: nothing about a deal or its source", JSON.stringify(Object.keys(p.calls[0]).sort())==='["companies","refresh","years"]' && p.calls[0].years===3 && p.calls[0].refresh===true && p.calls[0].companies.length===14 && p.calls[0].companies.every(t=>/^[A-Z0-9:._-]+$/.test(t)), p.calls[0]);
  ok("gaps: the warning says what no match means, and what else shows here", (await txt(p,"#bxGaps .bxwarn"))==="The tracker having no deal whose codename or target matches a name does not show that the bank didn't approach us. A deal held under a codename, a description or a different legal name will show here too. Each line is a deal to ask about, not a miss.", await txt(p,"#bxGaps .bxwarn"));
  const G=await rows(p,"#bxGaps table.bxgaps");
  ok("gaps: target first, then the date; matched (by target and by codename), buy-side and lawyers left out; each labelled", G.length===2 && G[0].startsWith("Lone Example Co (Alpha Example Corp) Possible coverage gap No deal whose codename or target matches this name|Mar 2026|Northwind Capital|Avery One, Blake Two") && G[1].startsWith("Trash Target Co (Alpha Example Corp) Possible coverage gap") && G[1].includes("|Nov 2025|Tarrow Partners|Tess Four"), G);
  ok("gaps: the count never says no record in the tracker", (await txt(p,"#bxGapsRead"))==="2 possible coverage gaps: deals with a sell-side bank at a firm in our CRM and no deal in the tracker whose codename or target matches the name." && !/no record in the tracker/.test(await txt(p,"#bxGaps")), await txt(p,"#bxGapsRead"));
  ok("gaps: what was compared, in counts (review M1)", (await txt(p,"#bxGapsCounts"))==="6 market deals in the saved data: 5 with a sell-side bank recorded, 4 of them at a firm in our CRM. 2 matched a deal in the tracker.", await txt(p,"#bxGapsCounts"));
  ok("gaps: the league table's own notes repeated: companies left out, older deals dropped", (await txt(p,"#bxGaps")).includes("Not included in the market data: ZZZ (Kensho had no M&A list for this company).") && (await txt(p,"#bxGaps")).includes("Only the 6 most recent deals are in the market data; 3 older ones were left out."));
  ok("gaps: the earliest dates said (review L3)", (await txt(p,"#bxGaps")).includes("The market data goes back to 15 Jun 2023; the earliest deal in the tracker was added on 1 Jan, so deals from before then are more likely to show here."), await txt(p,"#bxGaps .source"));
  await p.click('[data-act="bx-matched"]'); await p.waitForTimeout(60);
  const MT=await rows(p,"#bxMatched table");
  ok("gaps: the matched count lists each market target beside the tracker deal it matched (review M2)", JSON.stringify(MT)===JSON.stringify(["Same A Example Co|Project Same A Shared Target Holdings|Codename","Shared Target Inc|Project Same A Shared Target Holdings|Target"]), MT);
  await p.click('[data-act="bx-matched"]'); await p.waitForTimeout(40);
  ok("gaps: the list closes again", !(await p.$("#bxMatched table")));
  await p.evaluate(()=>{ S.league.data={...S.league.data, deals:S.league.data.deals.map(d=>({...d, advisors:(d.advisors||[]).map(a=>({...a, name:"Unknown Example Bank LLC"}))}))}; render(); });
  ok("gaps: nothing at a CRM firm: says nothing was compared, never 'every deal matches' (review M1)", (await txt(p,"#bxGapsRead"))==="None of the 5 market deals with a sell-side bank had one at a firm in our CRM, so nothing was compared." && !(await p.$("#bxGaps table.bxgaps")), await txt(p,"#bxGapsRead"));
  await p.evaluate(()=>{ S.league.data={...S.league.data, deals:[null, 7, {id:"b2", advisors:"x"}, {id:"b4", announced:20260101, target:{a:1}, buyers:"Alpha Example Corp", advisors:[{name:"Northwind Capital LLC", type:"Financial Advisor", side:"sell"}]}, {id:"b5", announced:"2026-05-01", target:"Odd Buyers Example", buyers:"Alpha Example Corp", advisors:[{name:"Northwind Capital LLC", type:"Financial Advisor", side:"sell"}]}]}; S.leagueDefault=null; render(); });
  ok("gaps and league table: one bad stored market row doesn't blank the view (review L9)", !!(await p.$("#bxGaps table.bxgaps")) && !!(await p.$("table.lgtbl")) && (await rows(p,"#bxGaps table.bxgaps")).some(r=>r.startsWith("Odd Buyers Example")));
  p.lgMode="ok"; await p.click('[data-act="lg-refresh"]'); await p.waitForTimeout(300);
  await p.click('[data-act="bx-gaps"][data-v="any"]'); await p.waitForTimeout(80);
  ok("gaps: any bank adds the boutique's deal", (await rows(p,"#bxGaps table.bxgaps")).length===3 && (await txt(p,"#bxGaps table")).includes("Example Boutique Partners") && (await p.getAttribute('[data-act="bx-gaps"][data-v="any"]',"aria-pressed"))==="true");
  await p.click('[data-act="bx-gaps"][data-v="crm"]');
  ok("gaps: says no new request is made (the one refresh above is the league table's own button)", (await txt(p,"#bxGaps .source")).includes("Nothing new is asked of Kensho for this list") && p.calls.length===2);
  await p.evaluate(()=>{ S.league.at=Date.now()-31*86400000; render(); });
  ok("stale by age: said, nothing shown", (await txt(p,"#bxGapsState")).includes("more than 30 days ago") && !(await p.$("#bxGaps table")));
  await p.evaluate(()=>{ S.league.at=Date.now(); S.league.stale=true; render(); });
  ok("stale for another list: said, nothing shown", (await txt(p,"#bxGapsState")).includes("different list of companies") && !(await p.$("#bxGaps table")));
  await p.evaluate(()=>{ S.league.stale=false; render(); });
  p.lgMode="503"; await p.click('[data-act="lg-refresh"]'); await p.waitForTimeout(300);
  ok("not configured: said, nothing shown (the old figures aren't used)", (await txt(p,"#bxGapsState")).startsWith("Market data isn't available: Kensho isn't connected") && !(await p.$("#bxGaps table")));
  p.lgMode="404"; await p.click('[data-act="lg-refresh"]'); await p.waitForTimeout(300);
  ok("unavailable: said, nothing shown", (await txt(p,"#bxGapsState")).startsWith("Market data isn't available right now") && !(await p.$("#bxGaps table")));
  p.lgMode="ok"; await p.click('[data-act="lg-refresh"]'); await p.waitForTimeout(300);
  ok("back when it answers", (await rows(p,"#bxGaps table.bxgaps")).length===2);
  await p.screenshot({path:OUTDIR+"/bankers-gaps.png",fullPage:true});
  // phone
  await p.setViewportSize({width:390,height:844}); await p.waitForTimeout(150);
  ok("phone: league and gaps, no sideways scroll", await noScroll(p));
  // a gap card with a long legal name, at 390 and 320: the name first, the date under it, nothing overlapping (review M9)
  await p.evaluate(()=>{ S.league.data={...S.league.data, deals:[...S.league.data.deals, {id:"L", announced:"2026-05-20", target:"Longname Example Specialty Insurance Holdings Group International Reinsurance Company, Ltd.", buyers:["Alpha Example Financial Corporation"], advisors:[{name:"Northwind Capital LLC", type:"Financial Advisor", side:"sell"}]}]}; render(); });
  for(const w of [390,320]){ await p.setViewportSize({width:w,height:844}); await p.waitForTimeout(150);
    const card=await p.evaluate(()=>{ const tr=[...document.querySelectorAll("#bxGaps table.bxgaps tbody tr")].find(r=>/Longname/.test(r.textContent)); const n=tr.children[0].querySelector(".t1"), d=tr.children[1];
      const rn=n.getBoundingClientRect(), rd=d.getBoundingClientRect(); return {nameFirst:tr.children[0].contains(n), dateBelow:rd.top>=rn.bottom-1, overlap:!(rd.top>=rn.bottom-1 || rd.bottom<=rn.top || rd.left>=rn.right || rd.right<=rn.left), date:d.textContent.trim()}; });
    ok(`phone ${w}: a long gap name first, the date below it, no overlap, no sideways scroll`, card.nameFirst && card.dateBelow && !card.overlap && /May 2026/.test(card.date) && await noScroll(p), card);
    await p.screenshot({path:OUTDIR+`/bankers-gaps-${w}.png`,fullPage:true}); }
  await p.setViewportSize({width:390,height:844}); await p.waitForTimeout(100);
  await p.screenshot({path:OUTDIR+"/bankers-gaps-phone.png",fullPage:true});
  await p.click('[data-act="bmode"][data-v="intro"]'); await p.waitForTimeout(200);
  ok("phone: Introductions, no sideways scroll; the switch on one line", await noScroll(p) && await p.$eval(".bmode .seg",e=>e.scrollWidth<=e.clientWidth+1));
  ok("phone: the wide tables keep the name column in view while they scroll (review L2)", await p.evaluate(()=>{ const fr=document.querySelector("#bxFirms .tbl-wrap"); fr.scrollLeft=fr.scrollWidth; const td=fr.querySelector("tbody td"), r=td.getBoundingClientRect(), f=fr.getBoundingClientRect(); const ok=getComputedStyle(td).position==="sticky" && r.left>=f.left-1 && r.right>f.left+40; fr.scrollLeft=0; return ok; }));
  await p.setViewportSize({width:320,height:700}); await p.waitForTimeout(150);
  ok("phone 320: Introductions, no sideways scroll", await noScroll(p));
  await p.screenshot({path:OUTDIR+"/bankers-intro-320.png",fullPage:true});
  await p.setViewportSize({width:390,height:844}); await p.waitForTimeout(100);
  await p.click('[data-act="bx-drill"][data-k="f:tarrow partners:intro"]'); await p.waitForTimeout(60);
  ok("phone: a list open, no sideways scroll", await noScroll(p));
  await p.screenshot({path:OUTDIR+"/bankers-intro-phone.png",fullPage:true});
  await p.evaluate(()=>signOut()); await p.waitForTimeout(200);
  ok("sign-out forgets the view's state", await p.evaluate(()=>S.bx===null));
  await p.context().close();

  // ---- no change history
  p=await pg({noHistory:true});
  ok("no history: said plainly, and that rates can't be compared (review H2)", (await txt(p,".insstat")).startsWith("The change history isn't switched on") && (await txt(p,".insstat")).includes("rates can't be compared"), await txt(p,".insstat"));
  const NH=await rows(p,"#bxPeople table.bxtbl");
  ok("no history: the current stage only; the reopened deal at Screening; dropped and on hold not known", NH[0]==="Casey Three Calloway Advisory No rate: 1 introduced deal has no known furthest stage|3|1 of 2 known|1 of 2 known|1 of 2 known|1|1|1" && NH[1]==="Avery One Northwind Capital No rate: 1 introduced deal has no known furthest stage|2|1 of 1 known|1 of 1 known|0 of 1 known|1|0|1", NH);
  await p.click('[data-act="bx-drill"][data-k="p:a1:unk"]'); await p.waitForTimeout(60);
  ok("no history: why it isn't known", (await txt(p,"#bxDrill tbody")).includes("Furthest stage not known (dropped or on hold"));
  D1=await drillAll(p,"#view"); ok("no history: every list equals its count", !D1.bad.length, D1.bad);
  await p.context().close();

  // ---- the CEO login: Introductions and coverage gaps are Corp Dev only for now (BX_CEO off); the CEO's Bankers tab and
  // league table are as they were before the feature (an Introductions mode stored by Corp Dev in this browser falls back)
  p=await pg({ceo:true});
  ok("CEO: the page constant is off", await p.evaluate(()=>typeof BX_CEO!=="undefined" && BX_CEO===false && bxOk()===false));
  ok("CEO: two views only (Bankers, League table); a stored Introductions mode shows the Bankers list", JSON.stringify(await p.$$eval('[data-act="bmode"]',bs=>bs.map(b=>b.textContent+":"+b.getAttribute("aria-pressed"))))==='["Bankers:true","League table:false"]' && !(await p.$("#bxH")) && !!(await p.$("#bq")));
  ok("CEO: the Bankers list as before (no Add, Import or follow-ups; the Reconnect list hidden; no new words)", !(await p.$('[data-act="new-banker"]')) && !(await p.$('[data-act="import-open"]')) && !(await p.$("#fuBankers")) && !(await txt(p,"#view")).includes("Reconnect") && !/Introduc|coverage gap/i.test(await txt(p,"#view")));
  ok("CEO: the Bankers tab reads no change history", await p.evaluate(()=>!(window.__mock.reads||[]).some(r=>r.table==="history")));
  await p.click('[data-act="bmode"][data-v="league"]'); await p.waitForTimeout(400);
  ok("CEO: league table without the gaps section", (await p.$$("table.lgtbl tr.lgrow")).length>0 && !(await p.$("#bxGaps")) && !(await p.$('[data-act="lg-edit"]')));
  ok("CEO: What's new has no entry for introductions or gaps", await p.evaluate(()=>wnGroups("ceo").flatMap(g=>g.items||g.entries||g[1]||[]).every(e=>!/introduc|coverage/i.test(JSON.stringify(e)))) && await p.evaluate(()=>!WHATS_NEW.some(e=>e.roles.includes("ceo") && /introduc|coverage/i.test(e.title))));
  ok("CEO: the deal view has no Introduced by", await (async()=>{ await p.evaluate(()=>{ S.drawer={kind:"view-deal",id:"m1"}; renderDrawer(); }); await p.waitForTimeout(150); const t=await txt(p,"#drawerRoot"); await p.evaluate(()=>closeDrawer()); return !/Introduced by/.test(t); })());
  ok("CEO: history words the field as any field (label, stored value)", await p.evaluate(()=>showVal("introducedBy","a1")==="a1" && showVal("introducedBy","none")==="none" && showVal("introducedBy","")==="blank"));
  ok("CEO: nothing written", await p.evaluate(()=>window.__mock.log.filter(l=>l.op!=="select").length===0));
  await p.context().close();

  // ---- example data
  p=await pg({seed:[]});
  ok("example: rows marked Example, made-up sources", (await txt(p,".bxsrc")).startsWith("Example") && (await txt(p,".insstat")).startsWith("Example deals") && (await rows(p,"#bxFirms table.bxtbl")).length>0);
  await p.click('[data-act="bx-drill"][data-k^="f:example partners:intro"]'); await p.waitForTimeout(60);
  ok("example: past deals can't be opened", (await txt(p,"#bxDrill")).includes("Example only: not in the tracker"));
  ok("example: nothing written", await p.evaluate(()=>window.__mock.log.filter(l=>l.op!=="select").length===0));
  await p.context().close();

  // ---- the editor and Paste a deal: two bankers with one name, words that aren't a source, the reader's own ticks,
  // a real conflict on the field, Copy my changes (review L5, L6, L11; G)
  p=await pg({noHistory:true, hash:"#deals", seed:[["bankers","s1",{name:"Sam Lee",firm:"Firm North Example"}],["bankers","s2",{name:"Sam Lee",firm:"Firm South Example"}],["bankers","b2",{name:"Blake Two",firm:"Firm North Example"}],
    D("c1",{codename:"Project Conflict",stage:"LOI",bankerIds:["s1","b2"]})]});
  const pasteIn=async text=>{ await p.click('button[data-act="new-deal"]'); await p.waitForTimeout(200); await p.click('[data-act="pd-open"]'); await p.fill("#pd_text",text); await p.click('[data-act="pd-fill"]'); await p.waitForTimeout(150); };
  const pstate=async()=>({v:await p.inputValue("#f_introducedBy"), ticked:await p.$$eval('#drawerRoot input[name=bk]:checked',es=>es.map(e=>e.value)), rem:await txt(p,"#pdRem")});
  await pasteIn("Codename: P1\nIntroduced by: No banker recorded"); let ps=await pstate();
  ok("paste: 'no banker recorded' stays not recorded (it isn't 'not introduced by a banker')", ps.v==="" && ps.rem.includes("No banker recorded"), ps); await p.evaluate(()=>closeDrawer()); await p.waitForTimeout(80);
  await pasteIn("Codename: P1\nIntroduced by: Sam Lee"); ps=await pstate();
  ok("paste: two bankers with one name: neither chosen, the reader asked to give the firm", ps.v==="" && ps.rem.includes("Two bankers in the CRM have that name"), ps); await p.evaluate(()=>closeDrawer()); await p.waitForTimeout(80);
  await pasteIn("Codename: P1\nIntroduced by: Sam Lee (Firm South Example)"); ps=await pstate();
  ok("paste: the firm in brackets picks the banker", ps.v==="s2" && ps.ticked.includes("s2"), ps); await p.evaluate(()=>closeDrawer()); await p.waitForTimeout(80);
  await p.click('button[data-act="new-deal"]'); await p.waitForTimeout(200); await showBk(p,"b2"); await p.check('#drawerRoot input[name=bk][value="b2"]'); await p.uncheck('#drawerRoot input[name=bk][value="b2"]');
  await p.click('[data-act="pd-open"]'); await p.fill("#pd_text","Codename: P2\nIntroduced by: Blake Two"); await p.click('[data-act="pd-fill"]'); await p.waitForTimeout(150); ps=await pstate();
  ok("paste: never re-ticks a banker the reader unticked; says so", !ps.ticked.includes("b2") && ps.v==="b2" && ps.rem.includes("You unticked this banker") && ps.rem.includes("Blake Two"), ps);
  await p.click('button[data-act="save-deal"]'); await p.waitForTimeout(250);
  ok("an introducer not ticked can't be saved: the source is always one of the deal's bankers (review L6)", (await txt(p,"#toastRoot")).includes("Tick Blake Two (Firm North Example) under Bankers on this deal") && !(await p.evaluate(()=>Object.values(window.__mock.store.deals).some(r=>r.doc.codename==="P2"))), await txt(p,"#toastRoot"));
  await p.evaluate(()=>closeDrawer()); await p.waitForTimeout(80);
  // a real conflict on the field, through the form
  await p.evaluate(()=>goRecord("deal","c1")); await p.waitForTimeout(300);
  await p.selectOption("#f_introducedBy","s1");
  await p.evaluate(()=>window.__mock.otherSave("deals","c1",{introducedBy:"b2"},{notify:false}));
  await p.click('button[data-act="save-deal"]'); await p.waitForTimeout(400);
  ok("conflict: someone else chose another source meanwhile; the panel names both in words", (await txt(p,"#drAlert")).includes("changed Introduced by to Blake Two (Firm North Example) while you were editing; you have Sam Lee (Firm North Example)"), await txt(p,"#drAlert"));
  await p.click('[data-act="cf-pick"][data-c="mine"]'); await p.click('#drAlert button[data-act="save-deal"]'); await p.waitForTimeout(400);
  ok("conflict: Use mine saves mine", await p.evaluate(()=>window.__mock.store.deals.c1.doc.introducedBy==="s1"));
  // Copy my changes prints the banker's name (review L11)
  await p.evaluate(()=>goRecord("deal","c1")); await p.waitForTimeout(300); await p.selectOption("#f_introducedBy","none");
  const copied=await p.evaluate(async()=>{ let t=""; Object.defineProperty(navigator,"clipboard",{value:{writeText:async x=>{ t=x; }}, configurable:true}); await trashCopy(); return t; });
  ok("Copy my changes words the source", copied==="Introduced by: Not introduced by a banker", copied);
  await p.evaluate(()=>closeDrawer()); await p.context().close();

  // ---- hostile names in every new table, list and tooltip (G)
  const XS='<img src=x onerror="window.__pwn=1">', XQ='"><svg onload="window.__pwn=1">\'';
  p=await pg({seed:[["bankers","h1",{name:"Hostile "+XS,firm:"Firm "+XQ,relationship:"Active",lastContact:"2026-01-01"}],["bankers","h2",{name:"Plain "+XQ,firm:XS+" Partners",relationship:"Strong",lastContact:""}],
    D("x1",{codename:"Project "+XS,target:"Target "+XQ,stage:"LOI",bankerIds:["h1","h2"],introducedBy:"h1"}), D("x2",{codename:"Project "+XQ,target:"Target "+XQ,stage:"Dead",bankerIds:["h2"],introducedBy:"h2"})]});
  p.league={...LEAGUE, deals:[LG("1","2026-01-10","Market "+XS,[A("Firm "+XQ+" LLC","Financial Advisor","sell","c")],{buyers:[XS,XQ]}), LG("2",'2026-02-10"><b>',"",[A(XQ,"Financial "+XQ,"sell","c")]) ]};
  for(const k of await p.$$eval('[data-act="bx-drill"]',bs=>bs.map(x=>x.dataset.k))) await p.evaluate(k=>{ const el=[...document.querySelectorAll('[data-act="bx-drill"]')].find(e=>e.dataset.k===k); el&&el.click(); },k);
  const inj=async()=>p.evaluate(()=>({pwn:window.__pwn||0, nodes:document.querySelectorAll("#view img[src='x'], #view svg[onload], #view b b").length, attrs:[...document.querySelectorAll("#view *")].filter(e=>[...e.attributes].some(a=>/^on/i.test(a.name))).length}));
  ok("hostile names: nothing runs or is injected in Introductions, its lists and tooltips", JSON.stringify(await inj())==='{"pwn":0,"nodes":0,"attrs":0}', await inj());
  await p.click('[data-act="bmode"][data-v="league"]'); await p.waitForTimeout(500);
  await p.click('[data-act="bx-gaps"][data-v="any"]').catch(()=>{}); await p.click('[data-act="bx-matched"]').catch(()=>{}); await p.waitForTimeout(100);
  ok("hostile names: nothing runs or is injected in the league table and the gaps", JSON.stringify(await inj())==='{"pwn":0,"nodes":0,"attrs":0}' && (await txt(p,"#bxGaps")).includes("Market <img"), await inj());
  await p.context().close();

  // ---- a banker due only for a follow-up never reaches the CEO's page (G), and the CEO's page carries no follow-up
  p=await pg({ceo:true, seed:[["bankers","f1",{name:"Twin Alpha",firm:"Twinfirm",relationship:"Active",lastContact:"2026-06-01",followUpDate:"2026-06-10",followUpNote:"SECRET-zebra-lunch"}], D("d1",{stage:"LOI",bankerIds:["f1"],introducedBy:"f1"})]});
  for(const m of ["list","league"]){ await p.evaluate(m=>{ S.bmode=m; render(); },m); await p.waitForTimeout(300);
    ok(`CEO ${m}: no follow-up note, date or due list`, await p.evaluate(()=>!document.documentElement.outerHTML.includes("SECRET-zebra-lunch") && !document.documentElement.outerHTML.includes("10 Jun") && !document.getElementById("bxDue"))); }
  await p.context().close();

  // ---- another time zone, either side of local midnight (G): the due list's days agree with the CRM's 90-day rule
  for(const [tz,now] of [["America/Los_Angeles","2026-06-15T06:59:00Z"],["America/Los_Angeles","2026-06-15T07:01:00Z"],["Pacific/Kiritimati","2026-06-15T10:30:00Z"]]){
    p=await pg({tz, now, noHistory:true, seed:[89,90,91,92].map(n=>["bankers","k"+n,{name:"K"+n,firm:"F"+n+" Example",relationship:"Dormant",lastContact:new Date(Date.parse("2026-06-15T00:00:00Z")-n*86400000).toISOString().slice(0,10)}]).concat([D("d",{})])});
    const r=await p.evaluate(()=>{ const due=bxData().due; return S.bankers.map(b=>{ const x=due.people.find(q=>q.id===b.id), cold=x&&x.why.find(w=>w.k==="cold"); return {cold:!!cold, days:cold?cold.days:null, page:isColdB(b), pageDays:-daysUntil(b.lastContact)}; }); });
    ok(`time zone ${tz} at ${now}: cold exactly when the CRM says so, same days`, r.every(x=>x.cold===x.page && (!x.cold || x.days===x.pageDays)), r);
    await p.context().close(); }

  // ---- relationships due: calls on the deals, the Reconnect rule, a date ahead (review M5, L1, L7)
  p=await pg({noHistory:true, seed:[["bankers","k1",{name:"Kai Called",firm:"Kfirm Example",relationship:"Active",lastContact:"2026-05-01"}],
    ["bankers","s1",{name:"Sue Strong",firm:"Sfirm Example",relationship:"Strong",lastContact:"2026-04-06"}],
    ["bankers","f1",{name:"Fay Future",firm:"Ffirm Example",relationship:"Active",lastContact:"2026-07-20"}],
    D("kd",{stage:"LOI",bankerIds:["k1"]}), D("fd",{stage:"LOI",bankerIds:["f1"]}),
    ["notes","nk",{dealId:"kd",kind:"Call",text:"Price call",createdAt:Date.parse("2026-06-12T12:00:00Z"),authorId:"u2",authorName:"Corp Dev 1"}]]});
  const due2=await p.$$eval("#bxDue .insfrom > div:first-child li",ls=>ls.map(l=>l.innerText.replace(/\s+/g," ").trim()));
  ok("due: a call logged on the banker's active deal counts; the Reconnect rule named; no negative days", JSON.stringify(due2)===JSON.stringify(["70 days Sue Strong · Sfirm Example Strong relationship, no contact in 70 days (a Strong or Active relationship with no contact in 60 days)"]), due2);
  await p.evaluate(()=>{ location.hash="#bankers"; }); await p.waitForTimeout(300);
  ok("Reconnect: hidden from the Bankers list (SHOW_RECONNECT off), its rule still used above", await p.evaluate(()=>{ S.bmode="list"; render(); return SHOW_RECONNECT===false && !/Reconnect/.test(document.getElementById("view").textContent); }));
  ok("Bankers heading line: hidden from view, kept for screen readers", await p.evaluate(()=>{ S.bmode="list"; render(); const h=document.querySelector("#view h2.action-title"); return SHOW_BANKER_HEAD===false && !!h && /not contacted in 90 days/.test(h.textContent) && h.closest("section").classList.contains("vh") && h.closest("section").getBoundingClientRect().height<=1; }));
  ok("Bankers heading line: switching SHOW_BANKER_HEAD on shows it again", await p.evaluate(()=>{ SHOW_BANKER_HEAD=true; S.bmode="list"; render(); const h=document.querySelector("#view h2.action-title"); const on=!h.closest("section").classList.contains("vh") && h.closest("section").getBoundingClientRect().height>1; SHOW_BANKER_HEAD=false; render(); return on; }));
  ok("Team tab: hidden (SHOW_TEAM_TAB off), and an old #team link lands on the Deals tab", await p.evaluate(()=>SHOW_TEAM_TAB===false && document.getElementById("tabTeam").hidden===true));
  await p.evaluate(()=>{ location.hash="#team"; }); await p.waitForTimeout(300);
  ok("Team tab: #team opens Deals for Corp Dev", await p.evaluate(()=>S.view==="deals"));
  await p.evaluate(()=>{ location.hash="#bankers"; }); await p.waitForTimeout(300);
  ok("Reconnect: switching SHOW_RECONNECT on shows the list again", await p.evaluate(()=>{ SHOW_RECONNECT=true; S.bmode="list"; render(); const on=/Reconnect/.test(document.getElementById("view").textContent); SHOW_RECONNECT=false; render(); return on; }));
  await p.context().close();

  ok("no page errors", errs.length===0, errs);
  await b.close();
  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail?1:0);
})();
