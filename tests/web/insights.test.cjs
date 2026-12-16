// Pipeline insights (Insights tab, Corp Dev only). A made-up tracker with a known change history, the page's clock fixed
// at 15 Jun 2026 12:00 UTC, and every figure worked by hand: the funnel, time in stage, where deals come from, why they
// were dropped, banker firms and years, for each period and the Internal (stored "Add") filter; then no history, an empty history, an
// empty tracker, example data, old rows without the new dates, a concurrent edit, the drill-down lists, Copy as text,
// the CEO login, phone width, and that nothing is written, stored or requested.
const OUTDIR=require("path").join(__dirname,"../out"); require("fs").mkdirSync(OUTDIR,{recursive:true});
const { chromium } = require("playwright"); const fs=require("fs"); const path=require("path");
const WEB=path.join(__dirname,"../../web"); const BASE="http://localhost:8123/";
const SHOTS=true;   // screenshots to tests/out (insights-*.png)
// history rows seeded through the mock's own trigger stand-in: [table, id, op, old, new, by, isoTime]
const MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8")+"\n;(window.__hseed||[]).forEach(a=>window.__mock.hist(...a));";
const MOCK_CEO=MOCK.replace('display_name:"Corp Dev 2", role:"corpdev"','display_name:"Chief Exec", role:"ceo"');
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };
const NOW="2026-06-15T12:00:00Z";
const U=(s)=>Date.parse(s+"T12:00:00Z");   // noon UTC on a day
const H=(s)=>s+"T12:00:00.000Z";

const BANKERS=[
  ["bankers","b1",{name:"A. Chen",firm:"Northwind Capital",relationship:"Strong"}],
  ["bankers","b2",{name:"Ann Lee",firm:"Calloway Advisory",relationship:"Active"}],
  ["bankers","b3",{name:"J. Park",firm:"Northwind Capital (FIG team)",relationship:"Active"}],
  ["bankers","b4",{name:"R. Moss",firm:"Tarrow Partners",relationship:"Developing"}]];
const DEALS=[
  ["deals","d1",{codename:"Project Harbor",target:"Calloway Insurance Co",type:"Acquisition",origin:"Banker-led",process:"Bank-led auction",stage:"Closed",bankerIds:["b1"],createdAt:U("2025-02-01"),stageSince:U("2025-07-01"),outcomeDate:"2025-07-01",updatedAt:U("2025-07-01")}],
  ["deals","d2",{codename:"Project Lumen",target:"Specialty property MGA",type:"MGA / program",origin:"Inbound",process:"Bilateral",stage:"Dead",deadReason:"Price / valuation",bankerIds:[],createdAt:U("2025-09-01"),stageSince:U("2026-02-01"),outcomeDate:"2026-02-01",updatedAt:U("2026-02-01")}],
  ["deals","d3",{codename:"Project Summit",target:"Tarrow Mutual",type:"Acquisition",origin:"Banker-led",stage:"Dead",deadReason:"Strategic fit",bankerIds:["b2"],createdAt:U("2026-01-10"),stageSince:U("2026-03-01"),updatedAt:U("2026-03-01")}],
  ["deals","d4",{codename:"Project Cedar",target:"Northwind Holdings",type:"Minority investment",origin:"Proprietary",stage:"Dead",bankerIds:["b1"],createdAt:U("2024-05-01"),outcomeDate:"2024-11-20",updatedAt:U("2024-11-20")}],
  ["deals","d5",{codename:"Project Atlas",target:"Marine syndicate",type:"Acquisition",origin:"Banker-led",process:"Bank-led auction",stage:"Diligence",bankerIds:["b1","b3"],createdAt:U("2026-02-01"),stageSince:U("2026-05-16"),updatedAt:U("2026-05-16")}],
  ["deals","d6",{codename:"Project Quill",target:"Capacity sidecar",type:"Reinsurance / capacity",origin:"Auction",process:"Bank-led auction",stage:"NDA signed",bankerIds:["b4","b1"],createdAt:U("2026-04-01"),stageSince:U("2026-05-21"),updatedAt:U("2026-05-21")}],
  ["deals","d7",{codename:"Project Fen",target:"Program administrator",type:"Acquisition",origin:"Inbound",stage:"On hold",bankerIds:[],createdAt:U("2025-12-01"),stageSince:U("2026-01-05"),updatedAt:U("2026-01-05")}],
  ["deals","d8",{codename:"Project Birch",target:"Embedded partner",type:"Partnership",origin:"Proprietary",stage:"Screening",bankerIds:[],createdAt:U("2026-06-05"),updatedAt:U("2026-06-05")}],
  // an old row: no createdAt, stageSince, origin or process
  ["deals","d9",{codename:"Project Old",target:"Legacy carrier",type:"Acquisition",stage:"Screening",bankerIds:[]}]];
const mv=(id,from,to,day)=>["deals",id,"update",{stage:from},{stage:to},"u2",H(day)];
const ins=(id,st,day)=>["deals",id,"insert",null,{stage:st},"u2",H(day)];
// 1,100 unrelated edits first, so the stage changes sit past the first page of 1,000 rows
const NOISE=Array.from({length:1100},(_,i)=>["deals","d9","update",{ev:i},{ev:i+1},"u2",new Date(Date.parse("2024-01-01T00:00:00Z")+i*60000).toISOString()]);
const HIST=[...NOISE,
  ins("d1","Screening","2025-02-01"), mv("d1","Screening","NDA signed","2025-03-01"), mv("d1","NDA signed","LOI","2025-04-10"), mv("d1","LOI","Diligence","2025-05-10"), mv("d1","Diligence","Closed","2025-07-01"),
  ins("d2","Screening","2025-09-01"), mv("d2","Screening","NDA signed","2025-10-01"), mv("d2","NDA signed","IOI","2025-11-15"), mv("d2","IOI","Dead","2026-02-01"),
  ins("d3","Screening","2026-01-10"), mv("d3","Screening","Dead","2026-03-01"),
  ins("d5","Screening","2026-02-01"), mv("d5","Screening","NDA signed","2026-03-03"), mv("d5","NDA signed","LOI","2026-04-02"), mv("d5","LOI","Diligence","2026-05-16"),
  ins("d6","Screening","2026-04-01"), mv("d6","Screening","NDA signed","2026-04-11"), mv("d6","NDA signed","LOI","2026-05-01"), mv("d6","LOI","NDA signed","2026-05-21"),
  ins("d7","Screening","2025-12-01"), mv("d7","Screening","On hold","2026-01-05"),
  ins("d8","Screening","2026-06-05")];
const ALL_SEED=[...BANKERS, ...DEALS];

(async()=>{
  const b=await chromium.launch(); const errs=[];
  async function pg(opts={}){
    const ctx=await b.newContext({viewport:opts.vp||{width:1440,height:900}, timezoneId:"UTC"}); const p=await ctx.newPage();
    p.on("pageerror",e=>errs.push(String(e)));
    await p.clock.setFixedTime(new Date(NOW));
    p.reqs=[];
    await p.route("**/*",r=>{ const u=r.request().url(); p.reqs.push(r.request().method()+" "+u);
      if(/supabase\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:opts.ceo?MOCK_CEO:MOCK});
      if(/config\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:'window.DEALDESK_CONFIG={supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k"};'});
      if(u.startsWith(BASE)) return r.fulfill({contentType:"text/html",body:fs.readFileSync(WEB+"/index.html","utf8")});
      return r.fulfill({status:404,body:""}); });
    await p.addInitScript(([s,h,nh,deny])=>{ window.__seed=s; window.__hseed=h; if(nh) window.__noHistory=true;
      Object.defineProperty(navigator,"clipboard",{value:{writeText:async t=>{ if(window.__denyCopy) throw new Error("denied"); window.__copied=t; }}});
      if(deny) window.__denyCopy=true; },[opts.seed||ALL_SEED, opts.noHistory?[]:(opts.hist||HIST), !!opts.noHistory, !!opts.denyCopy]);
    await p.goto(BASE+(opts.hash||"#insights")); await p.waitForTimeout(600); return p; }
  const txt=async (p,sel)=>((await p.textContent(sel).catch(()=>""))||"").replace(/\s+/g," ").trim();
  const read=(p,id)=>txt(p,`#${id} .insread`);
  const cells=async (p,sel)=>p.$$eval(sel+" tbody tr",rs=>rs.map(r=>[...r.children].map(c=>c.innerText.replace(/\s+/g," ").trim()).join("|")));
  const funnel=p=>p.$$eval("#insFunnel tbody tr",rs=>rs.map(r=>[r.children[0].textContent.replace(/\s+/g," ").trim().replace(/^[^A-Za-z]*/,""), r.children[1].textContent.trim(), r.children[3].textContent.trim()].join(":")));
  const sub=async (p,title)=>p.$$eval(`#insFrom .insfrom > div:has(h4:text-is("${title}")) tbody tr`,rs=>rs.map(r=>[...r.children].map(c=>c.textContent.trim()).join("|")));
  const period=async (p,v)=>{ await p.click(`[data-act="ins-period"][data-v="${v}"]`); await p.waitForTimeout(150); };
  const snap=p=>p.evaluate(()=>JSON.stringify(window.__mock.store)+"|"+JSON.stringify(window.__mock.log)+"|"+JSON.stringify({...localStorage})+"|"+JSON.stringify({...sessionStorage}));
  const bad=async p=>{ const t=await txt(p,"#view"); return /NaN|undefined|Infinity|0 of 0|null/.test(t) ? t.match(/.{0,40}(NaN|undefined|Infinity|0 of 0|null).{0,40}/)[0] : ""; };

  // ---- Corp Dev, all time, full history
  let p=await pg();
  const before=await snap(p);
  ok("settles without writing", (await snap(p))===before);
  ok("Insights tab shown and current", !(await p.$eval("#tabInsights",e=>e.hidden)) && (await p.getAttribute("#tabInsights","aria-current"))==="page");
  ok("status: uses the change history", (await txt(p,".insstat"))==="Uses the change history as well as where deals are now.", await txt(p,".insstat"));
  ok("funnel reading", (await read(p,"insFunnel"))==="4 of the 8 deals (50%) reached an LOI; 1 closed.", await read(p,"insFunnel"));
  ok("funnel rows: counts and went on (8 or more: %, under 5: counts)", (await funnel(p)).join(",")==="Screening:8:50%,NDA signed:4:4 of 4,LOI:4:2 of 4,Diligence:2:1 of 2,Closed:1:,Dropped or on hold, furthest stage not known:1:", await funnel(p));
  ok("time reading", (await read(p,"insTime"))==="Deals that moved on spent longest at Diligence: a median of 52 days (1 deal).", await read(p,"insTime"));
  const time=await cells(p,"#insTime");
  ok("time: Screening moved on 6 (median 30, longest 50); open 1 at 10+ days, 1 with no start date", time[0]==="Screening|6 deals median 30 days, longest 50 days|1 deal median 10+ days, longest 10+ days 1 more with no start date", time[0]);
  ok("time: NDA signed moved on 4 (median 35, longest 45); open 1 at 25 days", time[1]==="NDA signed|4 deals median 35 days, longest 45 days|1 deal median 25 days, longest 25 days", time[1]);
  ok("time: LOI (IOI read as LOI) moved on 4 (median 37, longest 78); none open", time[2]==="LOI|4 deals median 37 days, longest 78 days|None", time[2]);
  ok("time: Diligence 52; open 30", time[3]==="Diligence|1 deal median 52 days, longest 52 days|1 deal median 30 days, longest 30 days", time[3]);
  ok("time: on hold, none moved on; open 161 days", time[4]==="On hold|None|1 deal median 161 days, longest 161 days", time[4]);
  ok("time note keeps the + caveat", (await txt(p,"#insTime .source")).includes("a + means the stage start wasn't recorded"));
  ok("where from reading", (await read(p,"insFrom"))==="Banker-led is the biggest source: 3 of the 9 deals (33%).", await read(p,"insFrom"));
  ok("by origin, with share and where each is now", (await sub(p,"Origin")).join(",")==="Banker-led|3|33%|1|0|1|1,Proprietary|2|22%|1|0|0|1,Inbound|2|22%|0|1|0|1,Auction|1|11%|1|0|0|0,Not set|1|11%|1|0|0|0", await sub(p,"Origin"));
  ok("by process (Not set last only on ties)", (await sub(p,"Process")).join(",")==="Not set|5|56%|2|1|0|2,Bank-led auction|3|33%|2|0|1|0,Bilateral|1|11%|0|0|0|1", await sub(p,"Process"));
  ok("by Internal or External", (await sub(p,"Internal or External")).join(",")==="External|6|67%|2|1|1|2,Internal|3|33%|2|0|0|1", await sub(p,"Internal or External"));
  ok("by deal type", (await sub(p,"Deal type")).join(",")==="Acquisition|5|56%|2|1|1|1,Minority investment|1|11%|0|0|0|1,MGA / program|1|11%|0|0|0|1,Reinsurance / capacity|1|11%|1|0|0|0,Partnership|1|11%|1|0|0|0", await sub(p,"Deal type"));
  ok("dropped reading", (await read(p,"insDead"))==="3 deals dropped; the most common reasons were Price / valuation and Strategic fit (1 each).", await read(p,"insDead"));
  ok("dropped by reason, board pack wording, no share under 5", (await cells(p,'#insDead .insfrom > div:first-child')).join(",")==="Price / valuation|1,Strategic fit|1,No reason recorded|1,All dropped|3", await cells(p,'#insDead .insfrom > div:first-child'));
  ok("stage when dropped (from history; IOI as LOI)", (await cells(p,'#insDead .insfrom > div:last-child')).join(",")==="Screening|1,NDA signed|0,LOI|1,Diligence|0,Not known|1", await cells(p,'#insDead .insfrom > div:last-child'));
  ok("firm column says deals linked, not brought (a linked banker didn't necessarily bring the deal)", (await txt(p,"#insFirms thead")).includes("Deals linked") && !(await txt(p,"#insFirms")).includes("brought"));
  ok("firm reading", (await read(p,"insFirms"))==="Northwind Capital is linked to the most deals: 4, of which 3 reached LOI or later. 5 of 9 deals came with a banker linked.", await read(p,"insFirms"));
  ok("firms: two bankers at one firm count once; a deal with two firms counts for each", (await cells(p,"#insFirms")).join(",")==="Northwind Capital|4|3|1,Tarrow Partners|1|1|0,Calloway Advisory|1|0|0", await cells(p,"#insFirms"));
  ok("firm note: only this tracker", (await txt(p,"#insFirms .source")).startsWith("Only deals in this tracker"));
  ok("year reading", (await read(p,"insYears"))==="From 2024 to 2026: 9 deals added, 1 closed and 3 dropped.", await read(p,"insYears"));
  ok("by year, with a row for the date not known", (await cells(p,"#insYears")).join(",")==="2024|1|0|1,2025|3|1|0,2026|4|0|2,Date not known|1|0|0", await cells(p,"#insYears"));
  ok("no NaN, undefined, Infinity, null or 0 of 0", !(await bad(p)), await bad(p));
  if(SHOTS) await p.screenshot({path:path.join(OUTDIR,"insights-desktop.png"),fullPage:true});

  // drill-down: a count lists its deals; open one and come back
  await p.click('#insFunnel [data-act="ins-drill"][data-k="f:2"]'); await p.waitForTimeout(150);
  const listed=await p.$$eval("#insFunnel .insdl tbody tr",rs=>rs.map(r=>r.querySelector(".t1").textContent));
  ok("Reached LOI lists Harbor, Lumen, Atlas and Quill", listed.join(",")==="Project Harbor,Project Lumen,Project Atlas,Project Quill", listed);
  ok("list line says what it shows; button pressed and focused", (await txt(p,"#insFunnel .drillbar span"))==="Showing Reached LOI: 4 deals" && (await p.getAttribute('[data-k="f:2"]',"aria-pressed"))==="true" && await p.evaluate(()=>document.activeElement.dataset.k==="f:2"));
  ok("list detail: furthest stage known", (await txt(p,'#insFunnel .insdl tbody tr:nth-child(4) td[data-label="Detail"]'))==="Furthest stage known: LOI");
  await p.click('#insFunnel .insdl button[data-act="view-deal"][data-id="d5"]'); await p.waitForTimeout(250);
  ok("opens the deal from Insights, Insights stays behind", (await p.evaluate(()=>location.hash))==="#deal/d5" && !!(await p.$("#drawerRoot .drawer")) && (await p.getAttribute("#tabInsights","aria-current"))==="page");
  await p.keyboard.press("Escape"); await p.waitForTimeout(250);
  ok("closing returns to Insights with the list still open", (await p.evaluate(()=>location.hash))==="#insights" && !!(await p.$("#insFunnel .insdl")));
  await p.click('[data-act="ins-drill-clear"]'); await p.waitForTimeout(100);
  ok("Hide list", !(await p.$(".insdl")));
  await p.click('#insTime [data-act="ins-drill"][data-k="t:done:LOI"]'); await p.waitForTimeout(100);
  const stays=await p.$$eval('#insTime .insdl td[data-label="Detail"]',t=>t.map(x=>x.textContent));
  ok("time list: each stay with its days", stays.join("|")==="30 days at LOI, left 10 May 2025|78 days at LOI, left 1 Feb|44 days at LOI, left 16 May|20 days at LOI, left 21 May", stays);
  await p.click('#insDead [data-act="ins-drill"][data-k="x:s:unknown"]'); await p.waitForTimeout(100);
  ok("one list open at a time; dropped list shows date and reason", !(await p.$("#insTime .insdl")) && (await txt(p,'#insDead .insdl td[data-label="Detail"]'))==="Dropped 20 Nov 2024", await txt(p,'#insDead .insdl td[data-label="Detail"]'));
  await p.click('#insYears [data-act="ins-drill"][data-k="y:null:added"]'); await p.waitForTimeout(100);
  ok("year list: the old row without a date", (await p.$$eval("#insYears .insdl .t1",t=>t.map(x=>x.textContent))).join()==="Project Old");
  ok("zero is not a button", (await p.$$eval('#insYears tbody tr:first-child td:nth-child(3) button',b=>b.length))===0);
  // keyboard
  await p.focus('[data-act="ins-drill"][data-k="f:0"]'); await p.keyboard.press("Enter"); await p.waitForTimeout(100);
  ok("keyboard opens a list", (await p.$$eval("#insFunnel .insdl tbody tr",r=>r.length))===8);

  // ---- periods
  await period(p,"year");
  ok("this year: undated deal left out, said so", (await txt(p,".insstat")).includes("1 deal with no date added is left out of this period."));
  ok("this year: list closed on a filter change", !(await p.$(".insdl")));
  ok("this year: funnel", (await read(p,"insFunnel"))==="2 of the 4 deals added in 2026 reached an LOI; none has closed." && (await funnel(p)).join(",")==="Screening:4:2 of 4,NDA signed:2:2 of 2,LOI:2:1 of 2,Diligence:1:0 of 1,Closed:0:", [await read(p,"insFunnel"), await funnel(p)]);
  const ty=await cells(p,"#insTime");
  ok("this year: time (stays that ended in 2026)", ty[0].startsWith("Screening|4 deals median 33 days, longest 50 days") && ty[1].startsWith("NDA signed|2 deals median 25 days, longest 30 days") && ty[2].startsWith("LOI|3 deals median 44 days, longest 78 days") && ty[3].startsWith("Diligence|None|1 deal"), ty);
  ok("this year: time reading", (await read(p,"insTime"))==="Deals that moved on spent longest at LOI: a median of 44 days (3 deals).", await read(p,"insTime"));
  ok("this year: dropped", (await read(p,"insDead"))==="2 deals dropped in 2026; the most common reasons were Price / valuation and Strategic fit (1 each).", await read(p,"insDead"));
  ok("this year: origin, no share under 5", (await sub(p,"Origin")).join(",")==="Banker-led|2|1|0|0|1,Proprietary|1|1|0|0|0,Auction|1|1|0|0|0", await sub(p,"Origin"));
  ok("this year: firms", (await cells(p,"#insFirms")).join(",")==="Northwind Capital|2|2|0,Tarrow Partners|1|1|0,Calloway Advisory|1|0|0", await cells(p,"#insFirms"));
  ok("this year: years", (await read(p,"insYears"))==="In 2026: 4 deals added, 0 closed and 2 dropped." && (await cells(p,"#insYears")).join(",")==="2026|4|0|2", await cells(p,"#insYears"));
  ok("this year: no bad values", !(await bad(p)), await bad(p));
  await period(p,"last");
  ok("last year: funnel", (await read(p,"insFunnel"))==="2 of the 3 deals added in 2025 reached an LOI; 1 closed." && (await funnel(p)).join(",")==="Screening:3:2 of 3,NDA signed:2:2 of 2,LOI:2:1 of 2,Diligence:1:1 of 1,Closed:1:", await funnel(p));
  const tl=await cells(p,"#insTime");
  ok("last year: time, open deals not shown for a past year", tl[0]==="Screening|2 deals median 29 days, longest 30 days|Not shown for a past year" && tl[1].startsWith("NDA signed|2 deals median 43 days, longest 45 days") && tl[3].startsWith("Diligence|1 deal median 52 days"), tl);
  ok("last year: nothing dropped", (await read(p,"insDead"))==="No deals were dropped in 2025." && !(await p.$("#insDead table")));
  ok("last year: years", (await cells(p,"#insYears")).join(",")==="2025|3|1|0");
  await period(p,"12m");
  ok("last 12 months: funnel (from 15 Jun 2025)", (await read(p,"insFunnel"))==="3 of the 6 deals added in the last 12 months (50%) reached an LOI; none has closed." && (await funnel(p)).join(",")==="Screening:6:50%,NDA signed:3:3 of 3,LOI:3:1 of 3,Diligence:1:0 of 1,Closed:0:", await funnel(p));
  ok("last 12 months: no bad values", !(await bad(p)), await bad(p));
  await period(p,"all");
  await p.click('[data-act="ins-track"][data-v="add"]'); await p.waitForTimeout(150);
  ok("Internal only: funnel and note", (await read(p,"insFunnel"))==="2 of the 3 deals reached an LOI; none has closed." && (await txt(p,".insstat")).includes("Showing Internal deals only."), await read(p,"insFunnel"));
  ok("Internal only: firms", (await cells(p,"#insFirms")).join(",")==="Northwind Capital|1|1|0,Tarrow Partners|1|1|0", await cells(p,"#insFirms"));
  await p.click('[data-act="ins-track"][data-v="acquire"]'); await p.waitForTimeout(150);
  ok("External only: funnel", (await funnel(p)).join(",")==="Screening:5:40%,NDA signed:2:2 of 2,LOI:2:2 of 2,Diligence:2:1 of 2,Closed:1:,Dropped or on hold, furthest stage not known:1:" && (await read(p,"insFunnel"))==="2 of the 5 deals (40%) reached an LOI; 1 closed.", [await read(p,"insFunnel"), await funnel(p)]);
  await p.click('[data-act="ins-track"][data-v="all"]'); await p.waitForTimeout(150);

  // ---- Copy as text
  await p.click('[data-act="ins-copy"]'); await p.waitForTimeout(150);
  const copied=await p.evaluate(()=>window.__copied||"");
  ok("copied text: heading, readings and figures", copied.startsWith("Pipeline insights: all time, all deals (as of 15 Jun 2026)") && copied.includes("Funnel\n4 of the 8 deals (50%) reached an LOI; 1 closed.\nScreening: 8\nNDA signed: 4, 50% of Screening\nLOI: 4, 4 of 4 of NDA signed") && copied.includes("Dropped or on hold, furthest stage not known: 1")
    && copied.includes("LOI: moved on 4, median 37 days, longest 78 days; open now none") && copied.includes("  Banker-led: 3 (33%); active 1, on hold 0, closed 1, dropped 1") && copied.includes("Northwind Capital: 4 linked, 3 reached LOI or later, 1 closed")
    && copied.includes("Stage when dropped: Screening 1, LOI 1, Not known 1") && copied.includes("Date not known: 1 added, 0 closed, 0 dropped") && !/NaN|undefined|Infinity|<|—/.test(copied), copied);
  ok("copied text names no deal", !/Project |Calloway Insurance|Tarrow Mutual/.test(copied));
  ok("copied toast", (await txt(p,"#toastRoot"))==="Copied as text");

  // ---- concurrent edit by someone else, live
  await p.evaluate(()=>window.__mock.otherSave("deals","d8",{stage:"NDA signed",stageSince:Date.now()})); await p.waitForTimeout(900);
  ok("someone else moves a deal: figures update live, history included", (await funnel(p)).slice(0,2).join(",")==="Screening:8:63%,NDA signed:5:80%", await funnel(p));

  ok("nothing written by using Insights (no insert, upsert, update or delete)", (await p.evaluate(()=>window.__mock.log.length))===0, await p.evaluate(()=>window.__mock.log));
  ok("no localStorage or sessionStorage", await p.evaluate(()=>localStorage.length===0 && sessionStorage.length===0));
  ok("only the page, config and Supabase stand-in requested; nothing posted", p.reqs.every(r=>/^GET http:\/\/localhost:8123\/(#.*)?$|supabase\.js|config\.js/.test(r)), p.reqs);
  await p.context().close();

  // ---- no history table
  p=await pg({noHistory:true});
  ok("no history: status says so", (await txt(p,".insstat")).startsWith("The change history isn't switched on (supabase/migrations/0003_history.sql), so only where deals are now is known"), await txt(p,".insstat"));
  ok("no history: funnel on current positions, dropped and on hold separate", (await read(p,"insFunnel"))==="2 of the 5 deals (40%) reached an LOI; 1 closed." && (await funnel(p)).join(",")==="Screening:5:60%,NDA signed:3:2 of 3,LOI:2:2 of 2,Diligence:2:1 of 2,Closed:1:,Dropped or on hold, furthest stage not known:4:", await funnel(p));
  ok("no history: funnel note explains", (await txt(p,"#insFunnel .source")).startsWith("Without the change history only where deals are now is known"));
  const tn=await cells(p,"#insTime");
  ok("no history: moved on needs the history; open now from stageAge", tn[0]==="Screening|Needs the change history|1 deal median 10+ days, longest 10+ days 1 more with no start date" && tn[4]==="On hold|Needs the change history|1 deal median 161 days, longest 161 days", tn);
  ok("no history: time reading", (await read(p,"insTime"))==="Times for deals that left a stage need the change history; open deals on hold have been there a median of 161 days.", await read(p,"insTime"));
  ok("no history: stage when dropped not known", (await cells(p,'#insDead .insfrom > div:last-child')).join(",")==="Screening|0,NDA signed|0,LOI|0,Diligence|0,Not known|3" && (await txt(p,"#insDead .source")).includes("needs the change history"));
  ok("no history: firms", (await cells(p,"#insFirms")).join(",")==="Northwind Capital|4|2|1,Calloway Advisory|1|0|0,Tarrow Partners|1|0|0", await cells(p,"#insFirms"));
  ok("no history: years unchanged", (await cells(p,"#insYears")).join(",")==="2024|1|0|1,2025|3|1|0,2026|4|0|2,Date not known|1|0|0");
  ok("no history: no bad values, no errors", !(await bad(p)) && !errs.length, [await bad(p), errs]);
  await p.context().close();

  // ---- history table there but empty
  p=await pg({hist:[]});
  ok("empty history: said plainly", (await txt(p,".insstat")).startsWith("The change history has no records yet"));
  ok("empty history: same figures as no history", (await read(p,"insFunnel"))==="2 of the 5 deals (40%) reached an LOI; 1 closed.");
  await p.context().close();

  // ---- empty tracker (a banker, no deals: not example data)
  p=await pg({seed:[BANKERS[0]], hist:[]});
  const empt=await txt(p,"#view");
  ok("empty tracker: plain readings, no tables, no bad values", (await read(p,"insFunnel"))==="No deals in the tracker yet." && (await read(p,"insDead"))==="No deals were dropped." && (await read(p,"insYears"))==="No deals were added, closed or dropped." && !(await bad(p)), empt.slice(0,800));
  await period(p,"last");
  ok("empty tracker, last year: no bad values", (await read(p,"insFunnel"))==="No deals were added in 2025." && !(await bad(p)), await bad(p));
  await p.context().close();

  // ---- example data
  p=await pg({seed:[], hist:[]});
  ok("example: banner and status", (await txt(p,".insstat")).startsWith("Example deals with a made-up change history"));
  ok("example: a full page", (await read(p,"insFunnel"))==="6 of the 11 deals (55%) reached an LOI; 1 closed." && (await cells(p,"#insYears")).length>=1 && (await cells(p,"#insFirms")).length===4, await read(p,"insFunnel"));
  await p.click('#insDead [data-act="ins-drill"][data-k="x:all"]'); await p.waitForTimeout(100);
  ok("example: past deals marked and not openable", (await txt(p,"#insDead .insdl")).includes("Example only: not in the tracker") && !(await p.$("#insDead .insdl [data-act=view-deal]")) && (await p.$$eval("#insDead .insdl .ex",e=>e.length))===4);
  ok("example: nothing written, no bad values", (await p.evaluate(()=>window.__mock.log.length))===0 && !(await bad(p)));
  await p.click('#insFunnel [data-act="ins-drill"][data-k="f:0"]'); await p.waitForTimeout(100);
  ok("example: current example deals still open", (await p.$$eval("#insFunnel .insdl [data-act=view-deal]",e=>e.length))===5);
  await p.context().close();

  // ---- phone
  p=await pg({vp:{width:390,height:844}});
  await p.click('#insFunnel [data-act="ins-drill"][data-k="f:1"]'); await p.waitForTimeout(150);
  ok("phone: no sideways scroll, tabs fit", await p.evaluate(()=>document.documentElement.scrollWidth<=390 && document.getElementById("tabs").scrollWidth<=document.getElementById("tabs").clientWidth));
  ok("phone: every table fits its box", await p.evaluate(()=>[...document.querySelectorAll(".inssec .tbl-wrap")].every(w=>w.scrollWidth<=w.clientWidth+1)));
  if(SHOTS){ await p.screenshot({path:path.join(OUTDIR,"insights-phone.png"),fullPage:true}); await p.screenshot({path:path.join(OUTDIR,"insights-phone-top.png")}); }
  await p.context().close();
  if(SHOTS){ p=await pg(); await p.click('#insFirms [data-act="ins-drill"][data-k="b:northwind capital"]'); await p.waitForTimeout(150);
    await (await p.$("#insFirms")).screenshot({path:path.join(OUTDIR,"insights-drill.png")}); await p.context().close(); }

  // ---- clipboard refused
  p=await pg({denyCopy:true});
  await p.click('[data-act="ins-copy"]'); await p.waitForTimeout(150);
  ok("copy refused: text offered to select", (await p.inputValue("#insCopyText")).startsWith("Pipeline insights: all time"));
  await period(p,"year");
  ok("copy box goes on a filter change", !(await p.$("#insCopyText")));
  await p.context().close();

  // ---- CEO login: no tab, the address falls back to the CEO view, nothing read
  p=await pg({ceo:true});
  ok("CEO: no Insights tab", await p.$eval("#tabInsights",e=>e.hidden));
  ok("CEO: #insights shows the CEO view", !(await p.$(".inssec")) && !!(await p.$(".ceohead")) && (await p.getAttribute('nav.tabs a[data-view="ceo"]',"aria-current"))==="page");
  ok("CEO: the history isn't read for Insights", await p.evaluate(()=>!S.ins || !S.ins.hist));
  await p.evaluate(()=>{ location.hash="#deals"; }); await p.waitForTimeout(100); await p.evaluate(()=>{ location.hash="#insights"; }); await p.waitForTimeout(200);
  ok("CEO: typing the address again still the CEO view", !(await p.$(".inssec")) && !!(await p.$(".ceohead")));
  ok("CEO: the clicks do nothing", await p.evaluate(async()=>{ await insAct("ins-period",{dataset:{v:"year"}}); return !S.ins || S.ins.period==="all"; }));
  ok("CEO: nothing written", (await p.evaluate(()=>window.__mock.log.length))===0);
  await p.context().close();
  // Corp Dev turned CEO mid-session (the page's role check): view falls back
  p=await pg();
  await p.evaluate(()=>{ S.session.role="ceo"; render(); }); await p.waitForTimeout(100);
  ok("role check in render: CEO never sees Insights", !(await p.$(".inssec")) && await p.$eval("#tabInsights",e=>e.hidden));
  await p.context().close();

  ok("no page errors", !errs.length, errs);
  await b.close();
  console.log(`${pass} passed, ${fail} failed`); process.exit(fail?1:0);
})().catch(e=>{ console.error(e); console.log(`${pass} passed, ${fail+1} failed`); process.exit(1); });
