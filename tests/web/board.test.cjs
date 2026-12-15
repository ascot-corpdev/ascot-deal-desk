// Board view of the pipeline (Deals > Table / Board): the switch and its address, the columns against the table for
// the same search and filters (same deals, same totals), the cards, the folded On hold / Closed / Dead rows, opening a
// card, every way of moving a deal (drag, Move to with the mouse, the keyboard and on a phone), the saved row against
// one saved through the deal editor, Undo, a failed write, someone else changing the stage first, the parked stages
// opening the editor unsaved, live re-draws (focus, open menu, column scroll, a drag in progress), the CEO login,
// example data, view-only, 390px and 300 deals. Nothing is stored or sent. Every deal, company and person is made up.
const OUTDIR=require("path").join(__dirname,"../out"); require("fs").mkdirSync(OUTDIR,{recursive:true});
const { chromium } = require("playwright"); const fs=require("fs"), path=require("path");
const WEB=path.join(__dirname,"../../web"); const MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8"); const BASE="http://localhost:8123/";
const MOCK_CEO=MOCK.replace('display_name:"Corp Dev 2", role:"corpdev"','display_name:"Chief Exec", role:"ceo"');
const SHOTS=process.env.BOARD_SHOTS||require("path").join(__dirname,"../out/shots");
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };

const DAY=86400000, now=Date.now(), iso=ms=>{ const d=new Date(ms); return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10); };
const WS=[{id:"w1",due:"",name:"Legal",note:"",owner:"Ann Lee",status:"Done"},{id:"w2",due:"",name:"Tax",note:"",owner:"",status:"At risk"}];
const base={type:"Acquisition",priority:"Medium",origin:"Banker-led",bankerIds:[],links:[],createdAt:now-90*DAY,createdBy:"u2",updatedBy:"u2",updatedByName:"Corp Dev 1"};
const SEED=[
  ["deals","d1",{...base,codename:"Project Lumen",target:"Calloway Insurance Co",stage:"Screening",ev:40,lead:"A. Chen",nextStep:"Intro call",nextStepDate:iso(now+9*DAY),stageSince:now-12*DAY,updatedAt:now-DAY}],
  ["deals","d2",{...base,codename:"Project Harbor",target:"Tarrow Mutual",type:"MGA / program",stage:"NDA signed",ev:120,stake:25,lead:"Ann Lee",nextStep:"Data room",nextStepDate:iso(now+3*DAY),stageSince:now-5*DAY,updatedAt:now-DAY}],
  ["deals","d3",{...base,codename:"Project Summit",target:"Northwind Holdings",stage:"LOI",ev:200,lead:"A. Chen",nextStep:"LOI comments back",nextStepDate:iso(now-2*DAY),stageSince:now-40*DAY,updatedAt:now-2*DAY}],
  ["deals","d4",{...base,codename:"Project Cedar",target:"Example Program Co",stage:"LOI",ev:"",nextStep:"",nextStepDate:"",stageSince:now-3*DAY,updatedAt:now-DAY}],
  ["deals","d5",{...base,codename:"Project Atlas",target:"Sample Specialty Ltd",stage:"Diligence",ev:310,lead:"M. Okafor",nextStep:"Reserve review",nextStepDate:iso(now+6*DAY),stageSince:now-50*DAY,updatedAt:now-45*DAY,workstreams:WS}],
  ["deals","d6",{...base,codename:"Project Birch",target:"Placeholder Re",stage:"On hold",ev:80,stageSince:now-20*DAY,updatedAt:now-20*DAY}],
  ["deals","d7",{...base,codename:"Project Maple",target:"Illustrative Mutual",stage:"Closed",ev:60,outcomeDate:iso(now-30*DAY),updatedAt:now-30*DAY}],
  ["deals","d8",{...base,codename:"Project Willow",target:"Demo Casualty Co",stage:"Dead",ev:90,outcomeDate:iso(now-15*DAY),deadReason:"Price / valuation",updatedAt:now-15*DAY}],
  // an old row: no stageSince, createdAt, updatedAt, track or type
  ["deals","d9",{codename:"Project Quarry",target:"Oldrow Holdings",stage:"Screening",nextStep:"Teaser",bankerIds:[],links:[]}],
  // twins, to compare a board move with an editor save
  ["deals","t1",{...base,codename:"Twin One",target:"Twin Co",stage:"Screening",ev:10,stageSince:now-8*DAY,updatedAt:now-8*DAY,nextStepDate:iso(now+40*DAY)}],
  ["deals","t2",{...base,codename:"Twin Two",target:"Twin Co",stage:"Screening",ev:10,stageSince:now-8*DAY,updatedAt:now-8*DAY,nextStepDate:iso(now+41*DAY)}],
  ["bankers","b1",{name:"Jamie Example",firm:"Example Advisory LLC",relationship:"Active"}],
  ["notes","n1",{dealId:"d4",kind:"Call",text:"Tarrow wants a second call",createdAt:now-DAY}]];
const many=()=>{ const st=["Screening","NDA signed","LOI","Diligence","On hold","Closed","Dead"]; const out=[];
  for(let i=0;i<300;i++) out.push(["deals","m"+i,{...base,codename:"Deal "+String(i).padStart(3,"0"),target:"Company "+i,stage:st[i%7],ev:(i%5)?i:"",type:i%3?"Acquisition":"Partnership",nextStep:"Step "+i,nextStepDate:iso(now+((i%40)-10)*DAY),stageSince:now-(i%60)*DAY,updatedAt:now-(i%50)*DAY}]);
  return out; };

(async()=>{
  fs.mkdirSync(SHOTS,{recursive:true});
  const b=await chromium.launch(); const errs=[], stray=[], fnCalls=[];
  async function pg(opts={}){
    const ctx=await b.newContext({viewport:opts.vp||{width:1440,height:900}, hasTouch:!!opts.touch, isMobile:!!opts.touch});
    const p=await ctx.newPage(); p.on("pageerror",e=>errs.push(String(e)));
    await ctx.route("**/*",r=>{ const u=r.request().url();
      if(u.includes("/functions/v1/")){ fnCalls.push(u); return r.fulfill({status:404,body:"{}"}); }
      if(/supabase\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:opts.ceo?MOCK_CEO:MOCK});
      if(/config\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:'window.DEALDESK_CONFIG={supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k"};'});
      if(u.startsWith(BASE)) return r.fulfill({contentType:"text/html",body:fs.readFileSync(WEB+"/index.html","utf8").replace("const SHOW_TEAM_TAB=false","const SHOW_TEAM_TAB=true")});
      if(/google\.com\/s2\/favicons/.test(u)) return r.fulfill({status:404,body:""});
      stray.push(u); return r.fulfill({status:404,body:""}); });
    await p.addInitScript(s=>{ window.__seed=s; },opts.seed||SEED);
    await p.goto(BASE+(opts.hash||"#deals")); await p.waitForTimeout(500);
    return p; }
  const txt=(p,sel)=>p.textContent(sel).then(t=>(t||"").replace(/\s+/g," ").trim()).catch(()=>"");
  const doc=(p,id)=>p.evaluate(i=>window.__mock.doc("deals",i),id);
  const writes=p=>p.evaluate(()=>window.__mock.log.filter(l=>["insert","update","upsert","delete"].includes(l.op)).length);
  // Waits until the page has finished catching up with its own last save. A save comes back as a live update, and the
  // page re-reads that row about a quarter of a second later (S.sync[table].seq counts its requests). A test that then
  // changes a row behind the page's back must wait for that re-read first, or a slow machine lets the re-read pick up
  // the hidden change and there is no conflict left to test.
  const settle=async p=>{ let last="", same=0;
    for(let i=0;i<100;i++){ const s=await p.evaluate(()=>["deals","bankers","notes"].map(t=>S.sync[t].seq+":"+S.sync[t].busy).join(","));
      if(s===last){ if(++same>=5) return; } else { same=0; last=s; } await p.waitForTimeout(100); } };
  const noScroll=p=>p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth);
  const shot=async(p,name,full)=>{ await p.waitForTimeout(150); await p.screenshot({path:path.join(OUTDIR,name), fullPage:!!full}); fs.copyFileSync(path.join(OUTDIR,name), path.join(SHOTS,name)); };
  const col=(p,st)=>p.$$eval(`[data-bdcol="${st}"] li.bdcard`,x=>x.map(e=>e.dataset.id));
  const board=async p=>{ await p.click('[data-act="bd-mode"][data-v="board"]'); await p.waitForTimeout(100); };
  const menuMove=async(p,id,st)=>{ await p.click(`[data-act="bd-menu"][data-id="${id}"]`); await p.waitForTimeout(50); await p.click(`.bdmenu [data-act="bd-move"][data-id="${id}"][data-v="${st}"]`); await p.waitForTimeout(250); };
  const toastT=p=>p.innerText("#toastRoot").then(t=>t.replace(/\s+/g," ").trim()).catch(()=>"");
  async function drag(p,id,st,{mid}={}){
    // The board re-draws shortly after a save (the write comes back as a live update), which can detach an element
    // between finding it and measuring it: measure again until it is there.
    const box=async sel=>{ for(let i=0;i<40;i++){ const el=await p.$(sel), b=el && await el.boundingBox().catch(()=>null); if(b) return b; await p.waitForTimeout(50); } throw new Error("Nothing to measure at "+sel); };
    const a=await box(`li.bdcard[data-id="${id}"] .t1`), z=await box(`[data-bdcol="${st}"] .bdlist`);
    await p.mouse.move(a.x+10,a.y+5); await p.mouse.down(); await p.mouse.move(a.x+30,a.y+20,{steps:3});
    await p.mouse.move(z.x+z.width/2, z.y+Math.min(40,z.height/2), {steps:6});
    if(mid) await mid();
    await p.mouse.up(); await p.waitForTimeout(250); }

  // ---- 1. The switch: table by default and untouched; the board on a click, in the address
  let p=await pg();
  ok("switch: Table / Board, Table pressed", (await p.$$eval('[data-act="bd-mode"]',x=>x.map(e=>e.textContent+":"+e.getAttribute("aria-pressed")))).join()==="Table:true,Board:false");
  ok("switch: a labelled group", (await p.getAttribute(".bdswitch .seg","role"))==="group" && !!(await p.getAttribute(".bdswitch .seg","aria-label")));
  ok("default: the table, no board", !!(await p.$("table.cards tr[data-id=d1]")) && !(await p.$(".bd")));
  const tableHTML=await p.$eval("table.cards",e=>e.outerHTML);
  await board(p);
  ok("board: shown, table gone", !!(await p.$(".bd")) && !(await p.$("table.cards")));
  ok("board: address is #deals/board", await p.evaluate(()=>location.hash)==="#deals/board");
  ok("board: Board pressed, focus kept on it", (await p.getAttribute('[data-act="bd-mode"][data-v="board"]',"aria-pressed"))==="true" && await p.evaluate(()=>document.activeElement.dataset.v==="board"));
  await p.click('[data-act="bd-mode"][data-v="table"]'); await p.waitForTimeout(100);
  ok("back to the table: same table as before, address #deals", (await p.$eval("table.cards",e=>e.outerHTML))===tableHTML && await p.evaluate(()=>location.hash)==="#deals");
  await board(p);
  await p.evaluate(()=>{ location.hash="#team"; }); await p.waitForTimeout(150); await p.evaluate(()=>{ location.hash="#deals"; }); await p.waitForTimeout(150);
  ok("remembered for the session: back on Deals it's still the board", !!(await p.$(".bd")) && await p.evaluate(()=>location.hash)==="#deals/board");
  ok("nothing kept in the browser's storage", await p.evaluate(()=>![...Object.keys(localStorage),...Object.keys(sessionStorage)].some(k=>/board|bd/i.test(k))));

  // ---- 2. Columns, counts, totals, cards
  const heads=await p.$$eval("[data-bdcol]",x=>x.map(e=>e.dataset.bdcol));
  ok("columns: the four active stages in order", heads.join()==="Screening,NDA signed,LOI,Diligence", heads);
  ok("columns: labelled regions with counts and totals", (await p.getAttribute('[data-bdcol="LOI"]',"aria-label"))==="LOI: 2 deals, $200M total valuation" && (await p.$eval('[data-bdcol="LOI"]',e=>e.tagName))==="SECTION", await p.getAttribute('[data-bdcol="LOI"]',"aria-label"));
  ok("column head: the stage pill, count and total", (await p.$$('[data-bdcol="LOI"] .bdhead .pill.st-3')).length===1 && (await txt(p,'[data-bdcol="LOI"] .bdhead'))==="LOI2 deals$200M", await txt(p,'[data-bdcol="LOI"] .bdhead'));
  ok("column total n/d when no valuation", (await txt(p,'[data-bdcol="Screening"] .bdhead .bdev'))==="$60M" && (await p.getAttribute('[data-bdcol="Screening"]',"aria-label")).startsWith("Screening: 4 deals"));
  ok("cards in the page's default order (stage, then next step date)", JSON.stringify(await col(p,"Screening"))==='["d1","t1","t2","d9"]', await col(p,"Screening"));
  const c3=await txt(p,'li.bdcard[data-id="d3"]');
  ok("card: codename, target, valuation, next step; no lead while SHOW_DEAL_LEAD is off", c3.includes("Project Summit") && c3.includes("Northwind Holdings") && c3.includes("Valuation $200M") && !c3.includes("A. Chen") && !c3.includes("Lead") && c3.includes("LOI comments back"), c3);
  await p.evaluate(()=>{ SHOW_DEAL_LEAD=true; render(); }); await p.waitForTimeout(100);
  ok("card: the lead comes back when SHOW_DEAL_LEAD is on", (await txt(p,'li.bdcard[data-id="d3"]')).includes("Valuation $200M · Lead A. Chen"), await txt(p,'li.bdcard[data-id="d3"]'));
  await p.evaluate(()=>{ SHOW_DEAL_LEAD=false; render(); }); await p.waitForTimeout(100);
  ok("card: late next step marked as the table marks it", c3.includes("Overdue: ") && !!(await p.$('li.bdcard[data-id="d3"].late .t2.over')));
  ok("card: stage age", c3.includes("40 days in stage"));
  ok("card: Internal / External tag and stake", (await txt(p,'li.bdcard[data-id="d2"] .trk'))==="Internal" && (await txt(p,'li.bdcard[data-id="d2"]')).includes("25% stake") && (await txt(p,'li.bdcard[data-id="d1"] .trk'))==="External");
  ok("card: Inactive tag and diligence line", (await txt(p,'li.bdcard[data-id="d5"] .stall'))==="Inactive" && (await txt(p,'li.bdcard[data-id="d5"] .wsline'))==="Diligence 1 of 2 done, 1 at risk");
  ok("card: no diligence line without workstreams; n/d valuation", !(await p.$('li.bdcard[data-id="d4"] .wsline')) && (await txt(p,'li.bdcard[data-id="d4"]')).includes("Valuation n/d"));
  ok("card: old row shows without errors, no stage age", (await txt(p,'li.bdcard[data-id="d9"]')).includes("Project Quarry") && !(await p.$('li.bdcard[data-id="d9"] .age')));
  ok("cards: reachable with Tab in order", await p.evaluate(()=>{ const c=[...document.querySelectorAll(".bd li.bdcard")]; return c.length===8 && c.every(e=>e.tabIndex===0); }));

  // ---- 3. Parked rows
  ok("parked rows: three, folded, counts follow the filter (Active: none)", (await p.$$eval(".bdpkh button",x=>x.map(e=>e.textContent.replace(/\s+/g," ").trim()+":"+e.getAttribute("aria-expanded")))).join("|")==="On hold0 deals+:false|Closed0 deals+:false|Dead0 deals+:false",
    await p.$$eval(".bdpkh button",x=>x.map(e=>e.textContent)));
  ok("parked rows: the hint and a way to show them", (await txt(p,".bdhint")).startsWith("On hold, closed and dead deals aren't in this filter"));
  await p.click('.bdhint [data-act="dfilter"]'); await p.waitForTimeout(100);
  ok("Show all deals: the All chip is on", (await p.getAttribute('.fchip[data-v="all"]',"aria-pressed"))==="true" && !(await p.$(".bdhint")));
  ok("parked rows under All: counts", (await p.$$eval(".bdpkh .bdn",x=>x.map(e=>e.textContent))).join()==="1 deal,1 deal,1 deal");
  await p.click('[data-act="bd-park"][data-v="Dead"]'); await p.waitForTimeout(80);
  ok("parked row opens to a compact list: codename, target, date", (await txt(p,".bdpklist li"))===`Project WillowDemo Casualty CoDropped ${await p.evaluate(d=>fmtDate(d),iso(now-15*DAY))}` && (await p.getAttribute('[data-act="bd-park"][data-v="Dead"]',"aria-expanded"))==="true", await txt(p,".bdpklist li"));
  await p.click('[data-act="bd-park"][data-v="On hold"]'); await p.click('[data-act="bd-park"][data-v="Closed"]'); await p.waitForTimeout(80);
  ok("parked: on hold since, closed on", (await txt(p,'.bdpklist li[data-id="d6"]')).includes("On hold since") && (await txt(p,'.bdpklist li[data-id="d7"]')).includes("Closed "));
  ok("parked: no Move to there", !(await p.$('.bdpklist [data-act="bd-menu"]')));

  // ---- 4. Board against table: same deals, same totals, for the same search and filters
  const FILTERS=["active","all","acquire","add","overdue","stalled","questions","LOI","Dead","mine"];
  let same=true; const diffs=[];
  for(const q of ["","tarrow","summit"]) for(const f of FILTERS){
    const r=await p.evaluate(([f,q])=>{ S.stageFilter=f; S.q=q; const B=bd();
      B.mode="table"; render(); const tIds=[...document.querySelectorAll("table.cards tr[data-id]")].map(e=>e.dataset.id).sort();
      const tSum={}; for(const id of tIds){ const d=D().deals.find(x=>x.id===id); if(ACTIVE.includes(d.stage)&&d.ev!==""&&d.ev!=null) tSum[d.stage]=(tSum[d.stage]||0)+(+d.ev); }
      B.mode="board"; BD_PARKED.forEach(s=>B.park[s]=true); render();
      const bIds=[...document.querySelectorAll(".bd li.bdcard, .bd .bdpklist li[data-id]")].map(e=>e.dataset.id).sort();
      const bSum={}; ACTIVE.forEach(s=>{ const t=document.querySelector(`[data-bdcol="${s}"] .bdhead .bdev`).textContent; if(t!=="n/d") bSum[s]=+t.replace(/[$M,]/g,""); });
      const tS={}; Object.entries(tSum).forEach(([k,v])=>tS[k]=Math.round(v));
      return {t:tIds.join(), b:bIds.join(), ts:JSON.stringify(Object.keys(tS).sort().map(k=>[k,tS[k]])), bs:JSON.stringify(Object.keys(bSum).sort().map(k=>[k,bSum[k]]))}; },[f,q]);
    if(r.t!==r.b || r.ts!==r.bs){ same=false; diffs.push([f,q,r]); } }
  ok("board and table: the same deals and the same totals for every filter and search", same, diffs);
  await p.evaluate(()=>{ S.stageFilter="all"; S.q=""; render(); });
  await shot(p,"board-all-parked-desk.png",true);
  await p.evaluate(()=>{ S.stageFilter="active"; BD_PARKED.forEach(s=>bd().park[s]=false); render(); });
  await p.fill("#q","tarrow"); await p.waitForTimeout(100);
  ok("search box: applies to the board, note matches shown as in the table", (await p.$$eval(".bd li.bdcard",x=>x.map(e=>e.dataset.id))).sort().join()==="d2,d4" && (await txt(p,'li.bdcard[data-id="d4"] .hit')).startsWith("In a note:"));
  await p.fill("#q",""); await p.waitForTimeout(100);
  await shot(p,"board-desk.png");

  // ---- 5. Opening a card: the editor for Corp Dev, back to the board and the card
  await p.click('li.bdcard[data-id="d2"] .t1'); await p.waitForSelector("#dealForm");
  ok("card opens the editor", (await p.evaluate(()=>S.drawer&&S.drawer.kind))==="deal" && await p.evaluate(()=>location.hash)==="#deal/d2");
  await p.keyboard.press("Escape"); await p.waitForTimeout(200);
  ok("closing: back to the board, focus on the card", await p.evaluate(()=>location.hash)==="#deals/board" && !!(await p.$(".bd")) && await p.evaluate(()=>document.activeElement.matches('li.bdcard[data-id="d2"]')));
  await p.keyboard.press("Enter"); await p.waitForSelector("#dealForm");
  ok("Enter on a card opens it", (await p.evaluate(()=>S.drawer&&S.drawer.id))==="d2");
  await p.keyboard.press("Escape"); await p.waitForTimeout(200);

  // ---- 6. Move to (mouse): only the stage, the toast with Undo, focus on the card in its new column
  let hist0=await p.evaluate(()=>Object.keys(window.__mock.store.history).length);
  const before1=await doc(p,"d1"); await p.evaluate(()=>window.__mock.log.length=0);
  await p.click('[data-act="bd-menu"][data-id="d1"]'); await p.waitForTimeout(60);
  const items=await p.$$eval('.bdmenu [role=menuitem]',x=>x.map(e=>e.textContent.replace(/\s+/g," ").trim()));
  ok("Move to: the other stages, parked ones say they open the deal", items.join("|")==="NDA signed|LOI|Diligence|On hold (opens the deal)|Closed (opens the deal)|Dead (opens the deal)", items);
  ok("Move to: menu semantics and focus on the first item", (await p.getAttribute('[data-act="bd-menu"][data-id="d1"]',"aria-expanded"))==="true" && (await p.getAttribute(".bdmenu","role"))==="menu" && await p.evaluate(()=>document.activeElement.dataset.v==="NDA signed"));
  await p.click('.bdmenu [data-v="LOI"]'); await p.waitForTimeout(250);
  const after1=await doc(p,"d1");
  ok("moved: stage saved", after1.stage==="LOI" && (await col(p,"LOI")).includes("d1") && !(await col(p,"Screening")).includes("d1"));
  ok("moved: stage start set now, updated by me", after1.stageSince>now && after1.stageSince<=Date.now() && after1.updatedBy==="u1" && after1.updatedByName==="Corp Dev 2" && Math.abs(after1.updatedAt-after1.stageSince)<2000, [after1.stageSince, after1.updatedAt, now]);
  const keys=o=>Object.keys(o).filter(k=>!["stage","stageSince","updatedAt","updatedBy","updatedByName"].includes(k));
  ok("moved: nothing else changed", JSON.stringify(keys(after1).map(k=>[k,after1[k]]))===JSON.stringify(keys(before1).map(k=>[k,before1[k]])));
  ok("moved: one compare-and-set update, no upsert", JSON.stringify(await p.evaluate(()=>window.__mock.log.filter(l=>l.op!=="select").map(l=>[l.op,l.cas,l.matched])))==='[["update",true,1]]', await p.evaluate(()=>window.__mock.log));
  const h1=await p.evaluate(()=>Object.values(window.__mock.store.history).slice(-1)[0]);
  ok("history: moved from Screening to LOI", JSON.stringify(h1.changes)==='{"stage":{"from":"Screening","to":"LOI"}}' && (await p.evaluate(r=>changeLines("deal",r).join(),h1))==="Stage: Screening → LOI", h1);
  ok("toast: what happened, with Undo", (await toastT(p))==="Project Lumen moved from Screening to LOI Undo" && (await p.getAttribute("#toastRoot .toast","role"))==="status", await toastT(p));
  ok("focus: on the card in its new column", await p.evaluate(()=>document.activeElement.matches('[data-bdcol="LOI"] li.bdcard[data-id="d1"]')));
  ok("insights and the digest's fallback see the move", await p.evaluate(()=>{ const d=S.deals.find(x=>x.id==="d1"); return stageAge(d).n===0 && stageAge(d).exact; }));

  // ---- 7. Undo: back the same way, old stage start restored
  await p.click('#toastRoot [data-act="bd-undo"]'); await p.waitForTimeout(250);
  const undone=await doc(p,"d1");
  ok("undo: back to Screening", undone.stage==="Screening" && (await col(p,"Screening")).includes("d1"));
  ok("undo: stage start as it was", undone.stageSince===before1.stageSince, [undone.stageSince, before1.stageSince]);
  ok("undo: says so, no second Undo", (await toastT(p))==="Project Lumen moved back to Screening");
  const h2=await p.evaluate(()=>Object.values(window.__mock.store.history).slice(-1)[0]);
  // (Undo also gives the deal its old activity time back, recorded as activityAt, which the history drawer leaves out)
  ok("undo: history records it", JSON.stringify(Object.fromEntries(Object.entries(h2.changes).filter(([k])=>k!=="activityAt")))==='{"stage":{"from":"LOI","to":"Screening"}}', h2.changes);
  // old row: Undo takes the stage start away again
  await menuMove(p,"d9","NDA signed");
  ok("old row: moved, stage start added", (await doc(p,"d9")).stage==="NDA signed" && (await doc(p,"d9")).stageSince>now);
  await p.click('#toastRoot [data-act="bd-undo"]'); await p.waitForTimeout(250);
  ok("old row: undo leaves it as it was (no stage start)", (await doc(p,"d9")).stage==="Screening" && !("stageSince" in (await doc(p,"d9"))));
  // the toast goes after several seconds
  await menuMove(p,"d1","NDA signed");
  ok("toast: Undo offered", !!(await p.$('#toastRoot [data-act="bd-undo"]')));
  await p.waitForTimeout(8300);
  ok("toast: gone after about eight seconds", !(await p.$('#toastRoot .toast')));
  await menuMove(p,"d1","Screening");

  // ---- 8. The saved row equals one saved through the editor
  await menuMove(p,"t1","Diligence");
  await p.evaluate(()=>goRecord("deal","t2","edit")); await p.waitForSelector("#dealForm"); await p.waitForTimeout(100);
  await p.selectOption("#f_stage","Diligence"); await p.click('.drawer-f [data-act="save-deal"]'); await p.waitForTimeout(300);
  const T1=await doc(p,"t1"), T2=await doc(p,"t2");
  const norm=o=>{ const x={...o}; delete x.codename; delete x.nextStepDate; x.stageSince=typeof x.stageSince; x.updatedAt=typeof x.updatedAt; return JSON.stringify(Object.keys(x).sort().map(k=>[k,x[k]])); };
  ok("board move and editor save write the same row", norm(T1)===norm(T2), [norm(T1),norm(T2)]);
  const hT=await p.evaluate(()=>{ const h=Object.values(window.__mock.store.history); return [h.filter(r=>r.record_id==="t1").slice(-1)[0].changes, h.filter(r=>r.record_id==="t2").slice(-1)[0].changes]; });
  ok("and the same history", JSON.stringify(hT[0])===JSON.stringify(hT[1]), hT);
  await p.keyboard.press("Escape"); await p.waitForTimeout(100);

  // ---- 9. Keyboard: Tab to the card, Move to, arrows, Enter; Escape closes
  await p.evaluate(()=>{ document.querySelector('li.bdcard[data-id="d2"]').focus(); });
  await p.keyboard.press("Tab");
  ok("keyboard: Tab from a card reaches its Move to", await p.evaluate(()=>document.activeElement.matches('[data-act="bd-menu"][data-id="d2"]')));
  await p.keyboard.press("Enter"); await p.waitForTimeout(60);
  ok("keyboard: Enter opens the menu on the first stage", await p.evaluate(()=>document.activeElement.getAttribute("role")==="menuitem" && document.activeElement.dataset.v==="Screening"));
  await p.keyboard.press("Escape"); await p.waitForTimeout(60);
  ok("keyboard: Escape closes it, back on Move to, no drawer", !(await p.$(".bdmenu")) && await p.evaluate(()=>document.activeElement.matches('[data-act="bd-menu"][data-id="d2"]')) && !(await p.evaluate(()=>S.drawer)));
  await p.keyboard.press("ArrowDown"); await p.waitForTimeout(60);
  await p.keyboard.press("ArrowDown"); await p.keyboard.press("End"); await p.keyboard.press("Home"); await p.keyboard.press("ArrowDown");
  ok("keyboard: arrows move through the stages", await p.evaluate(()=>document.activeElement.dataset.v==="LOI"));
  await p.keyboard.press("Enter"); await p.waitForTimeout(300);
  ok("keyboard: Enter moves the deal", (await doc(p,"d2")).stage==="LOI" && (await toastT(p)).startsWith("Project Harbor moved from NDA signed to LOI"));
  ok("keyboard: focus stays on the moved card", await p.evaluate(()=>document.activeElement.matches('[data-bdcol="LOI"] li.bdcard[data-id="d2"]')));
  await p.keyboard.press("Tab"); await p.keyboard.press("Enter"); await p.waitForTimeout(60);
  await p.keyboard.press("Tab"); await p.waitForTimeout(60);
  ok("keyboard: Tab out of the menu closes it", !(await p.$(".bdmenu")));

  // ---- 10. Drag: a visible drop target, then the same move
  await p.evaluate(()=>window.__mock.log.length=0);
  await drag(p,"d5","LOI",{mid:async()=>{
    ok("drag: a ghost follows the pointer", !!(await p.$("#bdGhost")) && (await txt(p,"#bdGhost"))==="Moving Project Atlas");
    ok("drag: the drop target is marked in words and outline", !!(await p.$('[data-bdcol="LOI"].drop')) && (await txt(p,'[data-bdcol="LOI"] .bddrop'))==="Drop to move to LOI" && (await txt(p,'[data-bdcol="Screening"] .bddrop'))==="Drop here" && (await txt(p,'[data-bdcol="Diligence"] .bddrop'))==="");
    ok("drag: the card being dragged is marked", !!(await p.$('li.bdcard[data-id="d5"].dragsrc')));
    await shot(p,"board-drag-desk.png");
  }});
  ok("drag: moved to LOI", (await doc(p,"d5")).stage==="LOI" && (await col(p,"LOI")).includes("d5") && (await toastT(p)).startsWith("Project Atlas moved from Diligence to LOI"));
  ok("drag: no drawer opened by the drop, ghost gone", !(await p.evaluate(()=>S.drawer)) && !(await p.$("#bdGhost")) && !(await p.$(".bdcol.drop")));
  ok("drag: one write", (await writes(p))===1);
  await p.click('#toastRoot [data-act="bd-undo"]'); await p.waitForTimeout(250);
  ok("drag: undo works the same", (await doc(p,"d5")).stage==="Diligence" && (await doc(p,"d5")).stageSince===now-50*DAY);
  // dropped back on its own column, or Escape: nothing
  await p.evaluate(()=>window.__mock.log.length=0);
  await drag(p,"d5","Diligence");
  await drag(p,"d5","Screening",{mid:async()=>{ await p.keyboard.press("Escape"); await p.waitForTimeout(50); }});
  ok("drag: own column or Escape writes nothing", (await writes(p))===0 && (await doc(p,"d5")).stage==="Diligence" && !(await p.$("#bdGhost")) && !(await p.evaluate(()=>S.drawer)));
  // someone else's save arrives mid-drag: the board re-draws, the drag carries on
  await drag(p,"d4","Diligence",{mid:async()=>{
    await p.evaluate(()=>window.__mock.otherSave("deals","d3",{nextStep:"Revised LOI comments"})); await p.waitForTimeout(450);
    ok("live update mid-drag: re-drawn, drag still on", (await txt(p,'li.bdcard[data-id="d3"]')).includes("Revised LOI comments") && !!(await p.$("#bdGhost")) && !!(await p.$('li.bdcard[data-id="d4"].dragsrc')) && !!(await p.$('[data-bdcol="Diligence"].drop')));
  }});
  ok("live update mid-drag: the drop still moves it", (await doc(p,"d4")).stage==="Diligence");
  await p.click('#toastRoot [data-act="bd-undo"]'); await p.waitForTimeout(250);

  // ---- 11. Live updates keep focus, an open menu and column scroll
  await p.evaluate(()=>document.querySelector('li.bdcard[data-id="d1"]').focus());
  await p.evaluate(()=>window.__mock.otherSave("deals","d3",{nextStep:"LOI comments sent"})); await p.waitForTimeout(450);
  ok("live update: shown, focus still on the same card", (await txt(p,'li.bdcard[data-id="d3"]')).includes("LOI comments sent") && await p.evaluate(()=>document.activeElement.matches('li.bdcard[data-id="d1"]')));
  await p.click('[data-act="bd-menu"][data-id="d1"]'); await p.keyboard.press("ArrowDown"); await p.waitForTimeout(40);
  await p.evaluate(()=>window.__mock.otherSave("deals","d3",{nextStep:"LOI comments back"})); await p.waitForTimeout(450);
  ok("live update: an open menu stays open with focus on the same stage", !!(await p.$('.bdmenu')) && await p.evaluate(()=>document.activeElement.dataset.act==="bd-move" && document.activeElement.dataset.v==="LOI"));
  await p.keyboard.press("Escape"); await p.waitForTimeout(40);
  await p.click("h2.action-title"); await p.waitForTimeout(40);
  ok("click elsewhere: menu closed", !(await p.$(".bdmenu")));

  // ---- 12. Saving state, then a failed write puts the card back
  await p.evaluate(()=>{ window.__from=S.sb.from; const from=S.sb.from.bind(S.sb); window.__hold=null; S.sb.from=t=>{ const q=from(t); const up=q.update; q.update=v=>{ up(v); const th=q.then; q.then=(res,rej)=>new Promise(r=>{ window.__hold=r; }).then(x=>x==="fail"?{data:null,error:{message:"the network dropped"}}:th.call(q,v=>v)).then(res,rej); return q; }; return q; }; });
  await p.click('[data-act="bd-menu"][data-id="d1"]'); await p.waitForTimeout(40); await p.click('.bdmenu [data-v="NDA signed"]'); await p.waitForTimeout(150);
  ok("in flight: the card shows in its new column, saving", (await col(p,"NDA signed")).includes("d1") && !!(await p.$('li.bdcard[data-id="d1"].saving[aria-busy="true"]')) && (await txt(p,'li.bdcard[data-id="d1"] .bdsaving'))==="Saving: moving to NDA signed");
  ok("in flight: no Move to, nothing saved yet", !(await p.$('[data-act="bd-menu"][data-id="d1"]')) && (await doc(p,"d1")).stage==="Screening");
  await p.evaluate(()=>window.__hold("fail")); await p.waitForTimeout(250);
  ok("failed: the card is back where it was", (await col(p,"Screening")).includes("d1") && !(await p.$('li.bdcard.saving')) && (await doc(p,"d1")).stage==="Screening");
  ok("failed: the reason is given", (await toastT(p))==="Couldn't save: the network dropped", await toastT(p));
  await p.click('[data-act="bd-menu"][data-id="d1"]'); await p.waitForTimeout(40); await p.click('.bdmenu [data-v="NDA signed"]'); await p.waitForTimeout(100);
  await p.evaluate(()=>window.__hold("go")); await p.waitForTimeout(250);
  ok("held write let through: saved", (await doc(p,"d1")).stage==="NDA signed" && !(await p.$('li.bdcard.saving')));
  await p.evaluate(()=>{ S.sb.from=window.__from; });
  await p.click('#toastRoot [data-act="bd-undo"]'); await p.waitForTimeout(250);
  ok("restored data layer: undo saved", (await doc(p,"d1")).stage==="Screening");

  // ---- 13. Someone else changed the stage first: the editor's conflict panel decides
  await settle(p);
  await p.evaluate(()=>window.__mock.otherSave("deals","d1",{stage:"LOI"},{notify:false}));
  await p.evaluate(()=>window.__mock.log.length=0);
  await menuMove(p,"d1","Diligence");
  ok("conflict: nothing overwritten", (await doc(p,"d1")).stage==="LOI" && (await writes(p))===0);
  ok("conflict: the editor opens with the conflict panel", (await p.evaluate(()=>S.drawer&&S.drawer.kind))==="deal" && (await txt(p,"#drAlert")).includes("Corp Dev 1 changed Stage to LOI while you were editing; you have Diligence"), await txt(p,"#drAlert"));
  ok("conflict: the form has my stage chosen", (await p.inputValue("#f_stage"))==="Diligence");
  await p.click('#drAlert [data-c="mine"]'); await p.click('#drAlert [data-act="save-deal"]'); await p.waitForTimeout(300);
  ok("conflict: Use mine saves my stage", (await doc(p,"d1")).stage==="Diligence");
  // someone saves between the read and the write (the compare-and-set retry)
  await p.evaluate(()=>{ window.__mock.bumpBeforeNextUpdate={table:"deals",id:"d1",patch:{stage:"NDA signed"}}; });
  await menuMove(p,"d1","Screening");
  ok("conflict at the write: nothing overwritten, panel shown", (await doc(p,"d1")).stage==="NDA signed" && (await txt(p,"#drAlert")).includes("changed Stage to NDA signed"));
  await p.click('#drAlert [data-c="theirs"]'); await p.click('#drAlert [data-act="save-deal"]'); await p.waitForTimeout(300);
  ok("conflict: Keep theirs keeps it", (await doc(p,"d1")).stage==="NDA signed" && !(await p.evaluate(()=>S.drawer)));
  // someone else changed another field: the move goes through and keeps their change
  await p.evaluate(()=>{ window.__mock.bumpBeforeNextUpdate={table:"deals",id:"d1",patch:{nextStep:"Their new step"}}; });
  await menuMove(p,"d1","LOI");
  ok("other field changed meanwhile: moved, their change kept", (await doc(p,"d1")).stage==="LOI" && (await doc(p,"d1")).nextStep==="Their new step");
  // already where it was dropped
  await settle(p);
  await p.evaluate(()=>window.__mock.otherSave("deals","d1",{stage:"Diligence"},{notify:false}));
  await p.evaluate(()=>{ window.__mock.bumpBeforeNextUpdate=null; window.__mock.log.length=0; });
  await p.evaluate(()=>{ S.deals.find(x=>x.id==="d1").stage="LOI"; render(); });
  await menuMove(p,"d1","Diligence");
  ok("already moved by someone else: says so, writes nothing", (await writes(p))===0 && (await toastT(p))==="Project Lumen is already at Diligence: Corp Dev 1 moved it." && !(await p.evaluate(()=>S.drawer)), await toastT(p));
  // Undo after someone else moved it on: no silent overwrite
  await menuMove(p,"d1","LOI");
  await p.evaluate(()=>window.__mock.otherSave("deals","d1",{stage:"NDA signed"}));  await p.waitForTimeout(450);
  await p.click('#toastRoot [data-act="bd-undo"]').catch(()=>{}); await p.waitForTimeout(300);
  ok("undo after someone else's move: their stage stands, panel shown", (await doc(p,"d1")).stage==="NDA signed" && (await txt(p,"#drAlert")).includes("changed Stage to NDA signed"));
  await p.keyboard.press("Escape"); await p.waitForTimeout(150);

  // ---- 14. On hold, Closed, Dead: the editor with the stage chosen, nothing saved
  for(const st of ["On hold","Closed","Dead"]){
    await p.evaluate(()=>window.__mock.log.length=0);
    await menuMove(p,"d3",st);
    const f=await p.evaluate(()=>({kind:S.drawer&&S.drawer.kind, id:S.drawer&&S.drawer.id, stage:document.getElementById("f_stage").value, out:!document.getElementById("outcomeBox").hidden, reason:!document.getElementById("reasonWrap").hidden, date:document.getElementById("f_outcomeDate").value, hash:location.hash}));
    ok(`${st}: the editor opens on the deal with the stage chosen`, f.kind==="deal" && f.id==="d3" && f.stage===st && f.hash==="#deal/d3", f);
    ok(`${st}: outcome fields as the editor shows them`, st==="On hold" ? !f.out : (f.out && f.date===iso(Date.now()) && f.reason===(st==="Dead")), f);
    ok(`${st}: nothing saved`, (await writes(p))===0 && (await doc(p,"d3")).stage==="LOI");
    await p.keyboard.press("Escape"); await p.waitForTimeout(200);
    ok(`${st}: closing leaves it on the board`, (await doc(p,"d3")).stage==="LOI" && await p.evaluate(()=>location.hash)==="#deals/board" && (await col(p,"LOI")).includes("d3")); }
  ok("no page errors (Corp Dev)", errs.length===0, errs);
  await p.context().close();

  // ---- 15. Opened straight from a link
  p=await pg({hash:"#deals/board"});
  ok("link #deals/board opens the board", !!(await p.$(".bd")) && (await p.getAttribute('[data-act="bd-mode"][data-v="board"]',"aria-pressed"))==="true");
  await p.context().close();

  // ---- 16. CEO: no Deals tab, no board, the CEO view as it was
  p=await pg({ceo:true, hash:"#deals/board"});
  ok("CEO: #deals/board shows the CEO view", !!(await p.$(".ceohead")) && !(await p.$(".bd")) && !(await p.$(".bdswitch")) && (await p.getAttribute('nav.tabs a[data-view="ceo"]',"aria-current"))==="page");
  ok("CEO: no Deals tab", await p.evaluate(()=>document.getElementById("tabDeals").hidden));
  ok("CEO: nothing board-like anywhere", (await p.$$('[data-act^="bd-"], [data-bdcol], .bdmenu')).length===0);
  await p.evaluate(()=>{ bd().mode="board"; S.view="deals"; render(); });
  ok("CEO: even forced, nothing to move", (await p.$$('[data-act="bd-menu"]')).length===0 && await p.evaluate(()=>!bdCanMove()));
  await p.evaluate(()=>bdMove("d1","LOI","menu")); await p.waitForTimeout(150);
  ok("CEO: a move is refused before any write", (await writes(p))===0 && (await doc(p,"d1")).stage==="Screening");
  await p.context().close();

  // ---- 17. Example data (empty tracker) and view only
  p=await pg({seed:[], hash:"#deals/board"});
  ok("example data: example cards on the board", (await p.$$(".bd li.bdcard .ex")).length===5 && (await col(p,"Diligence")).join()==="xd1");
  ok("example data: no Move to, cards open the read-only view", (await p.$$('[data-act="bd-menu"]')).length===0 && (await p.getAttribute('li.bdcard[data-id="xd1"]',"data-act"))==="view-deal");
  const exBefore=await p.evaluate(()=>JSON.stringify(DEMO.deals.map(d=>d.stage)));
  await drag(p,"xd4","LOI");
  ok("example data: dragging does nothing", (await writes(p))===0 && (await p.evaluate(()=>JSON.stringify(DEMO.deals.map(d=>d.stage))))===exBefore && !(await p.$("#bdGhost")));
  await p.evaluate(()=>bdMove("xd4","LOI","menu")); await p.waitForTimeout(100);
  ok("example data: a move is refused", (await writes(p))===0 && (await p.evaluate(()=>JSON.stringify(DEMO.deals.map(d=>d.stage))))===exBefore);
  await shot(p,"board-example-desk.png");
  await p.context().close();
  p=await pg({hash:"#deals/board"});
  await p.evaluate(()=>{ S.writeLocked=true; render(); });
  ok("view only: no Move to, cards open the read-only view", (await p.$$('[data-act="bd-menu"]')).length===0 && (await p.getAttribute('li.bdcard[data-id="d1"]',"data-act"))==="view-deal");
  await drag(p,"d1","LOI");
  ok("view only: dragging does nothing", (await writes(p))===0 && !(await p.$("#bdGhost")));
  await p.context().close();

  // ---- 18. Phone, 390px: stacked folded sections, Screening open, Move to by tap
  p=await pg({vp:{width:390,height:844}, touch:true, hash:"#deals/board"});
  ok("390px: no sideways scroll", await noScroll(p));
  ok("390px: columns stacked", await p.evaluate(()=>{ const c=[...document.querySelectorAll("[data-bdcol]")].map(e=>e.getBoundingClientRect()); return c.every((r,i)=>i===0||r.top>=c[i-1].bottom-1) && c.every(r=>r.width<=window.innerWidth); }));
  ok("390px: Screening open first, others folded", JSON.stringify(await p.$$eval(".bdfold",x=>x.map(e=>e.getAttribute("aria-expanded"))))==='["true","false","false","false"]'
    && await p.evaluate(()=>{ const vis=s=>{ const l=document.querySelector(`[data-bdcol="${s}"] .bdlist`); return !!l && l.offsetParent!==null; }; return vis("Screening") && !vis("LOI"); }));
  await shot(p,"board-phone.png");
  await p.tap('[data-act="bd-fold"][data-v="LOI"]'); await p.waitForTimeout(80);
  ok("390px: a folded stage opens on a tap", (await p.getAttribute('[data-act="bd-fold"][data-v="LOI"]',"aria-expanded"))==="true" && await p.evaluate(()=>document.querySelector('[data-bdcol="LOI"] .bdlist').offsetParent!==null));
  await p.tap('[data-act="bd-menu"][data-id="d3"]'); await p.waitForTimeout(60);
  ok("390px: Move to menu fits", await noScroll(p));
  await shot(p,"board-phone-menu.png");
  await p.tap('.bdmenu [data-v="Diligence"]'); await p.waitForTimeout(300);
  ok("390px: Move to by tap works", (await doc(p,"d3")).stage==="Diligence" && (await toastT(p)).startsWith("Project Summit moved from LOI to Diligence"));
  ok("390px: still no sideways scroll", await noScroll(p));
  await shot(p,"board-phone-moved.png");
  await p.tap('[data-act="bd-fold"][data-v="Screening"]'); await p.waitForTimeout(80);
  ok("390px: Screening folds too", (await p.getAttribute('[data-act="bd-fold"][data-v="Screening"]',"aria-expanded"))==="false");
  await p.context().close();
  for(const w of [700,820,1024,1280]){
    p=await pg({vp:{width:w,height:900}, hash:"#deals/board"});
    ok(`${w}px: no sideways scroll`, await noScroll(p)); await p.context().close(); }

  // ---- 19. 300 deals
  p=await pg({seed:many(), hash:"#deals/board"});
  const t0=Date.now(); await p.evaluate(()=>render()); const ms=Date.now()-t0;
  ok("300 deals: drawn quickly", ms<1500, ms);
  ok("300 deals: no sideways scroll", await noScroll(p));
  ok("300 deals: columns scroll inside themselves", await p.evaluate(()=>{ const l=document.querySelector('[data-bdcol="Screening"] .bdlist'); return l.scrollHeight>l.clientHeight+50 && getComputedStyle(l).overflowY==="auto"; }));
  const big=await p.evaluate(()=>{ const out={}; ACTIVE.forEach(s=>{ const ds=D().deals.filter(d=>d.stage===s); out[s]=[ds.length, document.querySelectorAll(`[data-bdcol="${s}"] li.bdcard`).length, money(ds.filter(d=>d.ev!=="").reduce((a,d)=>a+(+d.ev),0)), document.querySelector(`[data-bdcol="${s}"] .bdhead .bdev`).textContent]; }); return out; });
  ok("300 deals: every active deal on the board, totals right", Object.values(big).every(([a,b,c,d])=>a===b && c===d), big);
  await p.evaluate(()=>{ document.querySelector('[data-bdcol="LOI"] .bdlist').scrollTop=600; });
  await p.evaluate(()=>window.__mock.otherSave("deals","m2",{nextStep:"Changed elsewhere"})); await p.waitForTimeout(450);
  ok("300 deals: a live update keeps the column's scroll", await p.evaluate(()=>document.querySelector('[data-bdcol="LOI"] .bdlist').scrollTop)>=590);
  await menuMove(p,"m0","NDA signed");
  ok("300 deals: a move works", (await doc(p,"m0")).stage==="NDA signed");
  await shot(p,"board-300-desk.png");
  await p.context().close();

  ok("no page errors", errs.length===0, errs);
  ok("nothing requested anywhere else", stray.length===0, stray);
  ok("no function called", fnCalls.length===0, fnCalls);
  await b.close();
  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail?1:0);
})().catch(e=>{ console.error(e); console.log(`${pass} passed, ${fail+1} failed`); process.exit(1); });
