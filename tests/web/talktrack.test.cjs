// Talk track: a deal's key takeaways for Corp Dev's own use, assembled by rule from the tracker (no AI, no new wording).
// The pure block (talk-track-begin/end) runs under Node; then the page: the panel in the read-only deal view and in
// the editor (each block present and absent, in order, nothing empty left behind, overdue next step, hand-set Inactive,
// recent changes from the mock's history through the Deal update alert's own pre-fill, decisions and questions), Copy
// as text read back from the clipboard for one deal and for the whole list, the Deals toolbar's Talk track following
// the current filter in the table's order with links to each deal, the deal lead switch, the CEO (neither button),
// example data, hostile text in every field, the keyboard, forgetSession and 390px. Screenshot talktrack-drawer.png.
// Every deal, company, person and figure is made up.
const OUTDIR=require("path").join(__dirname,"../out"); require("fs").mkdirSync(OUTDIR,{recursive:true});
const { chromium } = require("playwright"); const fs=require("fs"), path=require("path"), vm=require("vm");
const WEB=path.join(__dirname,"../../web"); const BASE="http://localhost:8123/";
const PAGE=fs.readFileSync(WEB+"/index.html","utf8");
const MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8")+"\n;(window.__decSeed||[]).forEach(r=>{ window.__mock.store.decisions[r.id]=r; });";
const MOCK_CEO=MOCK.replace('display_name:"Corp Dev 2", role:"corpdev"','display_name:"Dana Whitcombe", role:"ceo"');
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };
const cut=(a,b)=>{ const i=PAGE.indexOf(a), j=PAGE.indexOf(b); return i>0 && j>i ? PAGE.slice(i,j) : ""; };

// ---- 1. The pure block, under Node
const X=(()=>{ const ctx=vm.createContext({});
  vm.runInContext(cut("// talk-track-begin","// talk-track-end")+"\n;this.X={ttBuild, ttText, ttFirstLines, ttClean, TT_BLOCKS};", ctx); return ctx.X; })();
{
  const keys=bs=>bs.map(b=>b.key).join();
  ok("node: the block is there and self-contained", typeof X.ttBuild==="function" && typeof X.ttText==="function");
  ok("node: no facts, no blocks", X.ttBuild({}).length===0 && X.ttBuild(null).length===0 && X.ttBuild({name:"  ", changes:["", null], tiles:[{label:"GWP", figure:""}]}).length===0);
  const full={name:"Project Kite", target:"Kite Example Co", stage:"LOI", stageDays:12, ev:"$340M", gwp:"$185M", v2030:"Quick hit", lead:"A. Chen", activity:"Inactive", activityHand:true,
    opportunity:"- One\n\n• Two\r\nThree\nFour", ceoSummary:"Not used", keyStats:"$120M GWP", tiles:[{figure:"$185M", label:"GWP"},{figure:"97.3%", label:"COR"}], keyRisks:"R1\nR2\nR3\nR4",
    nextStep:"Call", nextDate:"12 Dec", nextOverdue:3, lastActivity:"13 Dec", lastActivityDays:2, ws:[{name:"Tax", status:"", late:true, due:"1 Dec"},{name:"", status:"At risk"}],
    questions:{open:2, latest:"Why?"}, decisions:[{ask:"Approve", due:"13 Dec", overdue:2},{ask:"", due:"1 Jan"}], changes:["Stage: NDA signed → LOI"], coming:[{label:"Signing", date:"5 Jan", rel:"in 21 days"},{label:"No date", date:""}]};
  const B=X.ttBuild(full), L=k=>(B.find(b=>b.key===k)||{lines:[]}).lines;
  ok("node: every block, in the fixed order", keys(B)==="headline,why,numbers,watch,where,asks,changed,coming" && B.map(b=>b.title).join("|")==="Headline|Why it matters|Key numbers|Watch-outs|Where we are|Open asks|What changed recently|Coming up", keys(B));
  ok("node: headline lines", JSON.stringify(L("headline"))===JSON.stringify(["Project Kite: Kite Example Co","Stage: LOI (12 days in stage)","Valuation $340M, Target GWP $185M","V2030 category: Quick hit","Deal lead: A. Chen","Activity: Inactive (set by hand)"]), L("headline"));
  ok("node: why it matters is the first three lines of the rationale, typed bullets and blank lines dropped", JSON.stringify(L("why"))==='["One","Two","Three"]', L("why"));
  ok("node: else the CEO summary", JSON.stringify(X.ttBuild({ceoSummary:"S1\nS2\nS3\nS4"})[0].lines)==='["S1","S2","S3"]' && X.ttBuild({ceoSummary:"S1"})[0].key==="why");
  ok("node: key numbers", JSON.stringify(L("numbers"))==='["Key stats: $120M GWP","GWP: $185M; COR: 97.3%"]', L("numbers"));
  ok("node: watch-outs: first three", JSON.stringify(L("watch"))==='["R1","R2","R3"]');
  ok("node: where we are", JSON.stringify(L("where"))===JSON.stringify(["Next step: Call, 12 Dec (overdue by 3 days)","Last activity: 13 Dec (2 days ago)","Diligence: Tax (late, due 1 Dec)","Diligence: Untitled workstream (At risk)"]), L("where"));
  ok("node: open asks; a decision without its ask is left out", JSON.stringify(L("asks"))===JSON.stringify(["Open questions: 2","Latest question: Why?","Decision waiting on the CEO: Approve (deadline 13 Dec, overdue by 2 days)"]), L("asks"));
  ok("node: coming up; a date without its day is left out", JSON.stringify(L("coming"))==='["Signing: 5 Jan (in 21 days)"]', L("coming"));
  ok("node: not overdue, one day, stage start not recorded", JSON.stringify(X.ttBuild({nextStep:"Call", nextOverdue:0, stage:"NDA signed", stageDays:1, stageExact:false, lastActivityDays:0, lastActivity:"15 Dec"}).flatMap(b=>b.lines))==='["Stage: NDA signed (1+ day in stage)","Next step: Call","Last activity: 15 Dec (today)"]');
  ok("node: no lead, no tag, no figures: no line for them", JSON.stringify(X.ttBuild({name:"N", stage:"On hold"})[0].lines)==='["N","Stage: On hold"]');
  ok("node: questions without an open one say nothing", X.ttBuild({questions:{open:0, latest:"Old?"}}).length===0);
  const H="<img src=x onerror=alert(1)>\u0007\u2028tail";
  ok("node: hostile text stays text, control characters become spaces", X.ttBuild({name:H})[0].lines[0]==="<img src=x onerror=alert(1)> tail");
  ok("node: a very long line is cut", X.ttClean("x".repeat(500)).length===301 && X.ttClean({toString(){ return "no"; }})==="");
  const T=X.ttText([{name:"Project Kite", blocks:X.ttBuild({name:"Project Kite", stage:"LOI", keyRisks:"R1"})},{name:"Project Wren", blocks:X.ttBuild({name:"Project Wren"})}], "Talk track, Pipeline: 2 deals");
  ok("node: text: head, each deal, headings, - bullets, no stray blank lines", T==="Talk track, Pipeline: 2 deals\n\n\nProject Kite\n\nHeadline\n- Project Kite\n- Stage: LOI\n\nWatch-outs\n- R1\n\n\nProject Wren\n\nHeadline\n- Project Wren\n", JSON.stringify(T));
  ok("node: text for one deal has no head", X.ttText([{name:"K", blocks:[]}])==="K\n");
}

// ---- 2. The page
const NOW=Date.parse("2026-12-15T15:00:00Z"), DAY=86400e3;
const d=n=>new Date(NOW+n*DAY).toISOString().slice(0,10), ts=n=>new Date(NOW+n*DAY).toISOString();
const HOSTILE="<img src=x onerror=\"window.__pwn=1\">";
const SEED=[
  ["deals","t1",{codename:"Project Finch",target:"Finch Example Co",type:"Acquisition",stage:"LOI",stageSince:NOW-12*DAY,ev:340,gwp:185,equity:200,netIncome:24,cor:97.3,vision2030:"Quick hit",lead:"A. Chen",activityStatus:"inactive",
    opportunity:"- Adds a specialty casualty book\nLowers our cost of capacity\n\nBrings a strong underwriting team\nA fourth line",ceoSummary:"Finch summary.",keyStats:"$120M GWP; $18M EBITDA",keyRisks:"Reserve adequacy\nKey person risk\nIT migration\nA fourth risk",
    nextStep:"Management call",nextStepDate:d(-3),workstreams:[{id:"w1",name:"Reserves",status:"At risk",due:d(10)},{id:"w2",name:"Tax",status:"On track",due:d(-2)},{id:"w3",name:"IT",status:"Done",due:d(-9)},{id:"w4",name:"HR",status:"Not started",due:d(5)}],
    exclusivityDate:d(21),signingDate:d(45),otherDates:[{id:"o1",date:d(9),label:"Management presentation"}],createdAt:NOW-90*DAY,updatedAt:NOW-2*DAY}],
  ["deals","t2",{codename:"Project Crane",target:"Crane Example Inc",type:"Acquisition",stage:"Screening",ceoSummary:"Only the summary.\nSecond line",createdAt:NOW-90*DAY,updatedAt:NOW-40*DAY}],
  ["deals","t3",{codename:"Project Egret",target:"Egret Example Ltd",type:"Acquisition",stage:"Closed",createdAt:NOW-90*DAY,updatedAt:NOW-40*DAY}],
  ["deals","t4",{codename:"Project Odd",target:HOSTILE,type:"Acquisition",stage:"Diligence",vision2030:HOSTILE,opportunity:HOSTILE,keyStats:HOSTILE,keyRisks:HOSTILE,nextStep:HOSTILE,nextStepDate:d(4),
    workstreams:[{id:"w9",name:HOSTILE,status:"Blocked"}],otherDates:[{id:"o9",date:d(3),label:HOSTILE}],createdAt:NOW-30*DAY,updatedAt:NOW-DAY}],
  ["deals","t5",{codename:"Project Bare",stage:"On hold"}],
  ["notes","n1",{dealId:"t1",kind:"Question",text:"What is the reserve position?",createdAt:NOW-5*DAY,authorId:"u3",authorName:"Dana Whitcombe"}],
  ["notes","n2",{dealId:"t1",kind:"Question",text:"Can we see the tax memo?",createdAt:NOW-DAY,authorId:"u3",authorName:"Dana Whitcombe"}],
  ["notes","n3",{dealId:"t1",kind:"Question",text:"An answered one",createdAt:NOW-8*DAY,authorId:"u3",authorName:"Dana Whitcombe"}],
  ["notes","n4",{dealId:"t1",kind:"Answer",replyTo:"n3",text:"Answered.",createdAt:NOW-7*DAY,authorId:"u2",authorName:"Corp Dev 1"}],
  ["notes","n5",{dealId:"t4",kind:"Question",text:HOSTILE,createdAt:NOW-DAY,authorId:"u3",authorName:"Dana Whitcombe"}],
];
const DEC=[
  {id:"dc1",deal_id:"t1",status:"open",doc:{ask:"Approve the LOI terms",deadline:d(-2)},created_at:ts(-6),created_by:"u2",updated_at:ts(-6),updated_by:"u2",restored_from:null},
  {id:"dc2",deal_id:"t1",status:"decided",doc:{ask:"An old decision",deadline:d(-20),outcome:"approve"},created_at:ts(-30),created_by:"u2",updated_at:ts(-25),updated_by:"u2",restored_from:null},
  {id:"dc3",deal_id:"t4",status:"open",doc:{ask:HOSTILE},created_at:ts(-2),created_by:"u2",updated_at:ts(-2),updated_by:"u2",restored_from:null},
];
const FINCH=[
  ["Headline",["Project Finch: Finch Example Co","Stage: LOI (12 days in stage)","Valuation $340M, Target GWP $185M","V2030 category: Quick hit","Activity: Inactive (set by hand)"]],
  ["Why it matters",["Adds a specialty casualty book","Lowers our cost of capacity","Brings a strong underwriting team"]],
  ["Key numbers",["Key stats: $120M GWP; $18M EBITDA","GWP: $185M; Book value: $200M; COR: 97.3%; ROE (derived): 12.0%"]],
  ["Watch-outs",["Reserve adequacy","Key person risk","IT migration"]],
  ["Where we are",["Next step: Management call, 12 Dec (overdue by 3 days)","Last activity: 13 Dec (2 days ago)","Diligence: Reserves (At risk)","Diligence: Tax (late, due 13 Dec)"]],
  ["Open asks",["Open questions: 2","Latest question: Can we see the tax memo?","Decision waiting on the CEO: Approve the LOI terms (deadline 13 Dec, overdue by 2 days)"]],
  ["What changed recently",["Stage: NDA signed → LOI","Valuation: $300M → $340M"]],
  ["Coming up",["Management presentation: 24 Dec (in 9 days)","Exclusivity ends: 5 Jan 2027 (in 21 days)"]]];
const CRANE=[["Headline",["Project Crane: Crane Example Inc","Stage: Screening (90+ days in stage)","Activity: Inactive"]],["Why it matters",["Only the summary.","Second line"]],["Where we are",["Last activity: 5 Nov (40 days ago)"]]];
const asText=(name,blocks)=>[name,...blocks.map(([h,ls])=>[h,...ls.map(l=>"- "+l)].join("\n"))].join("\n\n");

(async()=>{
  const b=await chromium.launch(); const errs=[], stray=[];
  async function pg(opts={}){
    const ctx=await b.newContext({viewport:opts.vp||{width:1440,height:900}, timezoneId:"Europe/London"});
    await ctx.grantPermissions(["clipboard-read","clipboard-write"],{origin:"http://localhost:8123"});
    const p=await ctx.newPage(); p.on("pageerror",e=>errs.push(String(e)));
    await p.clock.setFixedTime(new Date(NOW));
    await ctx.route("**/*",r=>{ const u=r.request().url();
      if(u.includes("/functions/v1/")) return r.fulfill({status:404,contentType:"application/json",body:'{"code":"NOT_FOUND"}'});
      if(/supabase\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:opts.ceo?MOCK_CEO:MOCK});
      if(/config\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:'window.DEALDESK_CONFIG={supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k"};'});
      if(u.startsWith(BASE)) return r.fulfill({contentType:"text/html",body:PAGE});
      stray.push(u); return r.fulfill({status:404,body:""}); });
    await p.addInitScript(([s,dc])=>{ window.__seed=s; window.__decSeed=dc; },[opts.seed||SEED, opts.dec||DEC]);
    await p.goto(BASE+(opts.hash||"#deals")); await p.waitForTimeout(500);
    // history: one change inside the last 14 days, one older
    await p.evaluate(([a,c])=>{ const m=window.__mock; m.hist("deals","t1","update",{ev:300,stage:"NDA signed"},{ev:340,stage:"LOI"},"u2",a); m.hist("deals","t1","update",{gwp:150},{gwp:185},"u2",c); m.hist("deals","t2","update",{nextStep:"x"},{nextStep:"y"},"u2",c); },[ts(-3),ts(-20)]);
    await p.waitForTimeout(150); return p; }
  const txt=(p,sel)=>p.textContent(sel).then(t=>(t||"").replace(/\s+/g," ").trim()).catch(()=>"");
  const blocks=(p,root)=>p.$$eval(root+" .ttblk",bs=>bs.map(b=>[b.querySelector("h4").textContent, [...b.querySelectorAll("li")].map(l=>l.textContent)]));
  const clip=p=>p.evaluate(()=>navigator.clipboard.readText());
  const toastTxt=p=>txt(p,"#toastRoot");
  const noScroll=p=>p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1 && [...document.querySelectorAll(".drawer, .drawer-b, .ttbox, .ttdeal")].every(e=>e.scrollWidth<=e.clientWidth+1));
  const open=async(p,id,how="view")=>{ await p.evaluate(([i,h])=>goRecord("deal",i,h),[id,how]); await p.waitForTimeout(250); };
  const toggle=async p=>{ await p.click('.drawer [data-act="tt-open"]'); await p.waitForTimeout(300); };

  // ---- 3. Corp Dev, the read-only view
  let p=await pg();
  ok("Deals toolbar: Talk track for Corp Dev", !!(await p.$('#view [data-act="tt-all"]')));
  await open(p,"t1");
  ok("deal view: Talk track at the foot, closed at first", await p.$eval('.drawer-f [data-act="tt-open"]',b=>b.textContent==="Talk track" && b.getAttribute("aria-expanded")==="false") && !(await p.$("#ttPanel")));
  await toggle(p);
  ok("deal view: the panel opens at the top, focused, the button says so", !!(await p.$(".drawer-b > #ttBox:first-child #ttPanel")) && await p.evaluate(()=>document.activeElement.id==="ttPanel") && await p.$eval('[data-act="tt-open"]',b=>b.getAttribute("aria-expanded")==="true"));
  let B=await blocks(p,"#ttPanel");
  ok("Finch: every block, in order, line for line (hand-set Inactive, overdue next step, at-risk and late workstreams, questions, decisions, the last 14 days' changes, the next 30 days)", JSON.stringify(B)===JSON.stringify(FINCH), B);
  ok("no deal lead while SHOW_DEAL_LEAD is off", !/Deal lead|A\. Chen/.test(await txt(p,"#ttPanel")));
  ok("the old change (20 days ago) and dates past 30 days are left out", !/GWP: \$150M|Signing target/.test(await txt(p,"#ttPanel")));
  ok("the change lines are the Deal update alert's own pre-fill", await p.evaluate(()=>JSON.stringify(alertChangeItems(Object.values(window.__mock.store.history).filter(r=>r.record_id==="t1" && Date.parse(r.changed_at)>=Date.now()-14*DAY_MS), ALERT_CHG_FMT)))===JSON.stringify(FINCH[6][1]));
  await p.click('#ttPanel [data-act="tt-copy"]'); await p.waitForTimeout(200);
  let C=await clip(p);
  ok("Copy as text: plain text, - bullets, exactly the panel", C===asText("Project Finch",FINCH)+"\n", JSON.stringify(C));
  ok("Copy as text: a toast confirms", /Talk track copied as text/.test(await toastTxt(p)));
  await p.screenshot({path:path.join(OUTDIR,"talktrack-drawer.png")});
  await p.evaluate(()=>{ SHOW_DEAL_LEAD=true; }); await p.click('[data-act="tt-hide"]'); await p.waitForTimeout(100);
  ok("Hide closes it and gives focus back to the button", !(await p.$("#ttPanel")) && await p.evaluate(()=>document.activeElement.dataset.act==="tt-open"));
  await p.keyboard.press("Enter"); await p.waitForTimeout(300);
  ok("keyboard: Enter on the button opens it again", !!(await p.$("#ttPanel")) && await p.evaluate(()=>document.activeElement.id==="ttPanel"));
  await p.keyboard.press("Tab");
  ok("keyboard: Tab from the panel reaches Copy as text", await p.evaluate(()=>document.activeElement.dataset.act==="tt-copy"));
  ok("with SHOW_DEAL_LEAD on, the lead is in the headline", (await blocks(p,"#ttPanel"))[0][1].includes("Deal lead: A. Chen"));
  await p.evaluate(()=>{ SHOW_DEAL_LEAD=false; });
  await p.evaluate(()=>window.__mock.otherSave("deals","t1",{keyStats:"$130M GWP"})); await p.waitForTimeout(400);
  ok("someone else's save: the view is rebuilt with the panel still open and up to date", (await txt(p,"#ttPanel")).includes("Key stats: $130M GWP"));
  await p.evaluate(()=>window.__mock.otherSave("deals","t1",{keyStats:"$120M GWP; $18M EBITDA"})); await p.waitForTimeout(300);

  // a deal with few fields: no empty headings, no stray lines
  await open(p,"t2"); await toggle(p);
  B=await blocks(p,"#ttPanel");
  ok("Crane: only the blocks with content (summary in place of the rationale, rule-based Inactive)", JSON.stringify(B)===JSON.stringify(CRANE), B);
  ok("Crane: no empty heading or line anywhere", await p.$$eval("#ttPanel .ttblk",bs=>bs.every(b=>b.querySelector("h4").textContent.trim() && b.querySelectorAll("li").length && [...b.querySelectorAll("li")].every(l=>l.textContent.trim()))));
  await p.click('#ttPanel [data-act="tt-copy"]'); await p.waitForTimeout(200);
  C=await clip(p);
  ok("Crane: copied text has no empty heading or doubled blank line", C===asText("Project Crane",CRANE)+"\n" && !/\n\n\n/.test(C), JSON.stringify(C));
  await open(p,"t5"); await toggle(p);
  ok("a bare deal: the headline alone", JSON.stringify(await blocks(p,"#ttPanel"))==='[["Headline",["Project Bare","Stage: On hold"]]]', await blocks(p,"#ttPanel"));
  await p.evaluate(()=>closeDrawer());

  await p.close();

  // ---- 4. The editor
  p=await pg();
  await open(p,"t1","edit");
  ok("editor: Talk track at the foot", !!(await p.$('#dealForm ~ .drawer-f [data-act="tt-open"]')));
  await p.fill("#f_keyStats","Typed but not saved");
  await toggle(p);
  ok("editor: the panel opens inside the form without rebuilding it (typed text kept)", !!(await p.$("#dealForm #ttBox #ttPanel")) && await p.inputValue("#f_keyStats")==="Typed but not saved");
  ok("editor: the same blocks, from the deal as saved", JSON.stringify(await blocks(p,"#ttPanel"))===JSON.stringify(FINCH));
  await p.click('#ttPanel [data-act="tt-copy"]'); await p.waitForTimeout(200);
  ok("editor: Copy as text", (await clip(p))===asText("Project Finch",FINCH)+"\n");
  await p.evaluate(()=>{ S.drawer.dirty=false; }); await p.evaluate(()=>{ forgetSession(); });
  ok("forgetSession clears the talk track's state", await p.evaluate(()=>S.tt===null && !document.getElementById("ttPanel")));
  await p.close();

  // ---- 5. The Deals toolbar: every deal in the current filter, in the table's order
  p=await pg();
  const tableIds=()=>p.$$eval("#view tr[data-id]",rs=>rs.map(r=>r.dataset.id));
  const allIds=()=>p.$$eval("#ttAll .ttdeal h3 a",as=>as.map(a=>decodeURIComponent(a.getAttribute("href").slice(6))));
  let want=await tableIds();
  await p.click('#view [data-act="tt-all"]'); await p.waitForTimeout(400);
  ok("toolbar: opens a drawer, focus on its title", await p.evaluate(()=>S.drawer && S.drawer.kind==="talk" && document.activeElement.id==="drTitle"));
  ok("toolbar: Pipeline by default, in the table's order", JSON.stringify(await allIds())===JSON.stringify(want) && want.join()==="t2,t1,t4" && (await txt(p,"#ttAllSub"))==="Pipeline: 3 deals", [await allIds(), want, await txt(p,"#ttAllSub")]);
  ok("toolbar: each deal's blocks are the same as its own panel", JSON.stringify(await blocks(p,'#ttAll .ttdeal:has(a[href="#deal/t1"])'))===JSON.stringify(FINCH) && JSON.stringify(await blocks(p,'#ttAll .ttdeal:has(a[href="#deal/t2"])'))===JSON.stringify(CRANE));
  await p.click('.drawer-f [data-act="tt-copy-all"]'); await p.waitForTimeout(200);
  C=await clip(p);
  ok("toolbar: Copy as text, all of them in order", C.startsWith("Talk track, Pipeline: 3 deals\n\n\n"+asText("Project Crane",CRANE)+"\n\n\n"+asText("Project Finch",FINCH)+"\n\n\nProject Odd\n\nHeadline\n") && C.endsWith("\n") && !/\n\n\n\n/.test(C), JSON.stringify(C.slice(0,200)));
  ok("toolbar: a toast confirms", /Talk tracks copied as text: 3 deals/.test(await toastTxt(p)));
  await p.click('#ttAll a[href="#deal/t2"]'); await p.waitForTimeout(400);
  ok("toolbar: a deal's name is the deal's own link and opens it", await p.evaluate(()=>S.drawer && ["deal","view-deal"].includes(S.drawer.kind) && S.drawer.id==="t2" && location.hash==="#deal/t2"));
  await p.evaluate(()=>closeDrawer());
  await p.click('[data-act="dfilter"][data-v="actnow"]'); await p.waitForTimeout(150);
  want=await tableIds();
  await p.click('#view [data-act="tt-all"]'); await p.waitForTimeout(300);
  ok("toolbar: follows the Active filter", JSON.stringify(await allIds())===JSON.stringify(want) && want.join()==="t4" && (await txt(p,"#ttAllSub"))==="Active: 1 deal", [await allIds(), want]);
  await p.evaluate(()=>closeDrawer());
  await p.click('[data-act="dfilter"][data-v="all"]'); await p.waitForTimeout(150);
  await p.evaluate(()=>setSort("d","deal")); await p.waitForTimeout(100);
  want=await tableIds();
  await p.click('#view [data-act="tt-all"]'); await p.waitForTimeout(300);
  ok("toolbar: All, sorted by name: the same order as the table", JSON.stringify(await allIds())===JSON.stringify(want) && want.length===5, [await allIds(), want]);
  await p.evaluate(()=>closeDrawer());
  await p.evaluate(()=>{ S.q="no such deal"; S.stageFilter="active"; render(); }); await p.waitForTimeout(100);
  await p.click('#view [data-act="tt-all"]'); await p.waitForTimeout(300);
  ok("toolbar: nothing in the filter: says so, Copy as text off", /No deals in this filter/.test(await txt(p,"#ttAll")) && await p.$eval('[data-act="tt-copy-all"]',b=>b.disabled));
  await p.evaluate(()=>{ closeDrawer(); S.q=""; render(); });

  // ---- 6. Hostile text in every field stays text
  await open(p,"t4"); await toggle(p);
  const odd=await txt(p,"#ttPanel");
  ok("hostile: shown as text in the panel, in every block", (odd.match(/<img src=x onerror="window.__pwn=1">/g)||[]).length>=8, odd);
  await p.evaluate(()=>closeDrawer());
  await p.click('#view [data-act="tt-all"]'); await p.waitForTimeout(300);
  await p.click('.drawer-f [data-act="tt-copy-all"]'); await p.waitForTimeout(200);
  ok("hostile: copied as the same text", (await clip(p)).includes("- Project Odd: "+HOSTILE));
  ok("hostile: nothing ran, no image made", await p.evaluate(()=>!window.__pwn && !document.querySelector("img[src='x']")));
  await p.evaluate(()=>closeDrawer());

  // ---- 7. History not there: the block is left out quietly
  await p.evaluate(()=>{ window.__noHistory=true; }); await open(p,"t1"); await toggle(p);
  B=await blocks(p,"#ttPanel");
  ok("no history table: no What changed block, the rest as before", JSON.stringify(B)===JSON.stringify(FINCH.filter(x=>x[0]!=="What changed recently")) && !(await p.$(".ttload")), B);
  await p.close();

  // ---- 8. The CEO has neither button
  p=await pg({ceo:true, hash:"#ceo"});
  ok("CEO: signed in as the CEO", await p.evaluate(()=>isCEO()));
  ok("CEO: no Talk track anywhere on the page", !(await p.$('[data-act="tt-all"], [data-act="tt-open"]')));
  await open(p,"t1");
  ok("CEO: the deal view has no Talk track button or panel", await p.evaluate(()=>S.drawer && S.drawer.kind==="view-deal") && !(await p.$('[data-act="tt-open"], #ttBox, #ttPanel')));
  await p.evaluate(async()=>{ ttToggle("t1"); ttOpenAll(document.body); await ttCopy("t1"); }); await p.waitForTimeout(150);
  ok("CEO: calling it directly does nothing", !(await p.$("#ttPanel")) && await p.evaluate(()=>S.drawer.kind==="view-deal" && !S.drawer.tt) && !/Talk track/.test(await toastTxt(p)));
  await p.close();

  // ---- 9. Example data
  p=await pg({seed:[], dec:[]});
  ok("example data: on", await p.evaluate(()=>demoMode()));
  ok("example data: the toolbar button is there", !!(await p.$('#view [data-act="tt-all"]')));
  const xid=await p.evaluate(()=>DEMO.deals.find(isActive).id);
  await open(p,xid); await toggle(p);
  B=await blocks(p,"#ttPanel");
  ok("example data: the panel builds from the example deal, without history", B.length>=2 && B[0][0]==="Headline" && !B.some(x=>x[0]==="What changed recently") && !(await p.$(".ttload")), B);
  await p.evaluate(()=>closeDrawer());
  await p.click('#view [data-act="tt-all"]'); await p.waitForTimeout(300);
  ok("example data: the list has the example pipeline", (await allIdsOf(p)).length===await p.evaluate(()=>DEMO.deals.filter(isActive).length));
  await p.close();

  // ---- 10. Phone width
  p=await pg({vp:{width:390,height:844}});
  await open(p,"t1"); await toggle(p);
  ok("390px: the panel opens and fits, no sideways scroll", !!(await p.$("#ttPanel")) && await noScroll(p));
  ok("390px: Copy as text and Hide are on screen", await p.$$eval('#ttPanel .tthead button',bs=>bs.length===2 && bs.every(x=>{ const r=x.getBoundingClientRect(); return r.right<=390 && r.width>0; })));
  await p.screenshot({path:path.join(OUTDIR,"talktrack-phone.png")});
  await p.evaluate(()=>closeDrawer());
  await p.evaluate(()=>{ S.stageFilter="all"; render(); }); await p.waitForTimeout(100);
  await p.click('#view [data-act="tt-all"]'); await p.waitForTimeout(300);
  ok("390px: the list fits, no sideways scroll", (await allIdsOf(p)).length===5 && await noScroll(p));
  await p.close();

  ok("nothing requested outside the page and the mock", stray.length===0, stray);
  ok("no page errors", errs.length===0, errs);
  await b.close();
  console.log(`${pass} passed, ${fail} failed`); process.exit(fail?1:0);
})().catch(e=>{ console.log("FAIL crashed: "+(e&&e.stack||e)); console.log(`${pass} passed, ${fail+1} failed`); process.exit(1); });
async function allIdsOf(p){ return p.$$eval("#ttAll .ttdeal h3 a",as=>as.map(a=>a.getAttribute("href"))); }
