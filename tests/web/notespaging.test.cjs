// Every note counts: the page reads the whole of deals, bankers and notes, however many there are, and keeps counts,
// searches, questions and activity right. Part 1 reproduces the owner's finding: one old unanswered CEO question and
// more than 1,000 newer, unrelated notes (Supabase returns at most 1,000 rows a request, as tests/web/mock-supabase.js
// now does); the open-question count, the CEO view's "needs attention", the deal's Questions section and Quick find
// must all still see the question. Every deal, company, person and note here is made up.
const OUTDIR=require("path").join(__dirname,"../out"); require("fs").mkdirSync(OUTDIR,{recursive:true});
const { chromium } = require("playwright"); const fs=require("fs"), path=require("path");
const WEB=path.join(__dirname,"../../web"); const MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8"); const BASE="http://localhost:8124/";
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };
const now=Date.now(), DAY=86400e3, ACT=["Screening","NDA signed","LOI","Diligence"];

// One active deal with an old, unanswered CEO question; another with a long run of routine notes, all newer.
function seedOld(extra){
  const s=[
    ["deals","d1",{codename:"Project Harbor",target:"Calloway Insurance Co",stage:"LOI",ev:120,updatedAt:now-2*DAY,createdAt:now-90*DAY}],
    ["deals","d2",{codename:"Project Lumen",target:"Tarrow Mutual",stage:"Diligence",ev:80,updatedAt:now-1*DAY,createdAt:now-90*DAY}],
    ["bankers","b1",{name:"Ann Lee",firm:"Northwind Partners",lastContact:new Date(now-5*DAY).toISOString().slice(0,10)}],
    ["notes","q1",{dealId:"d1",kind:"Question",text:"What is the quokka exposure in the reserve study?",authorId:"u9",authorName:"The CEO",createdAt:now-60*DAY}],
  ];
  for(let i=0;i<(extra||1100);i++) s.push(["notes","r"+i,{dealId:"d2",kind:"Update",text:"Routine diligence update "+i,createdAt:now-30*DAY+i*1000}]);
  return s;
}

(async()=>{
  const b=await chromium.launch(); const errs=[];
  async function pg(opts={}){
    const ctx=await b.newContext({viewport:opts.vp||{width:1440,height:900}});
    const p=await ctx.newPage(); p.on("pageerror",e=>errs.push(String(e)));
    await ctx.route("**/*",r=>{ const u=r.request().url();
      if(u.includes("/functions/v1/")) return r.fulfill({status:404,contentType:"application/json",body:'{"code":"NOT_FOUND"}'});
      if(/supabase\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:MOCK});
      if(/config\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:'window.DEALDESK_CONFIG={supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k"};'});
      if(u.startsWith(BASE)) return r.fulfill({contentType:"text/html",body:fs.readFileSync(WEB+"/index.html","utf8")});
      return r.fulfill({status:404,body:""}); });
    await p.addInitScript(s=>{ window.__seed=s; },opts.seed||seedOld());
    if(opts.init) await p.addInitScript(opts.init);
    await p.goto(BASE+(opts.hash||"#ceo"));
    if(opts.noWait) return p;
    await p.waitForFunction(()=>window.S && S.loaded && S.loaded.deals && S.loaded.bankers && S.loaded.notes, null, {timeout:20000}).catch(()=>{});
    await p.waitForTimeout(400);
    if(opts.ceo){ await p.evaluate(()=>{ S.session.role="ceo"; route(); }); await p.waitForTimeout(100); }
    return p; }
  const txt=(p,sel)=>p.textContent(sel).then(t=>(t||"").replace(/\s+/g," ").trim()).catch(()=>"");

  // ---- Part 1: the owner's finding
  let p=await pg({ceo:true});
  ok("all 1,104 rows loaded (1,101 notes)", await p.evaluate(()=>S.notes.length)===1101, await p.evaluate(()=>S.notes.length));
  const attn=await txt(p,'[data-act="ceo-drill"][data-v="attention"]');
  ok("CEO view: Harbor's open question counts towards needs attention", /^1Needs attention/.test(attn) && attn.includes("1 open question"), attn);
  await p.click('[data-act="ceo-drill"][data-v="attention"]'); await p.waitForTimeout(100);
  ok("CEO view: the needs attention list shows Harbor with its question tag", (await txt(p,"#ceoDeals")).includes("Project Harbor") && (await txt(p,"#ceoDeals .qtag")).includes("1 question"), await txt(p,"#ceoDeals"));
  await p.evaluate(()=>goRecord("deal","d1","view")); await p.waitForTimeout(200);
  ok("the deal's Questions section shows the open question", (await txt(p,"#qBox")).includes("quokka exposure") && (await txt(p,"#qBox")).includes("Open"), await txt(p,"#qBox"));
  await p.evaluate(()=>closeDrawer()); await p.waitForTimeout(100);
  await p.keyboard.press("Control+k"); await p.waitForSelector("#qf_q"); await p.fill("#qf_q","quokka"); await p.waitForTimeout(100);
  ok("Quick find finds the question", (await txt(p,"#qfBody")).includes("quokka exposure"), await txt(p,"#qfBody"));
  await p.context().close();

  p=await pg({hash:"#deals"});
  ok("Deals tab: the Open questions filter counts Harbor", (await txt(p,'[data-act="dfilter"][data-v="questions"]')).includes("1"), await txt(p,'.fchips'));
  ok("Deals tab: Harbor carries its question tag", (await txt(p,'tr[data-id="d1"] .qtag')).includes("1 question"));
  await p.fill("#q","quokka"); await p.dispatchEvent("#q","input"); await p.waitForTimeout(150);
  ok("Deals tab search finds Harbor through the note", (await txt(p,"table.cards tbody")).includes("Project Harbor"), await txt(p,"table.cards tbody"));
  await p.context().close();

  // ---- Part 2: the acceptance test. 2,308 notes in three pages: 1,200 of them share one time (a bulk import) across
  // the first page boundary, an old unanswered question, a thread split across all three pages that ends in a
  // follow-up question, an answered question followed by a new one, and a quiet deal whose only recent note is old by
  // updated_at.
  const ROUT=i=>["notes","r"+i,{dealId:"d2",kind:"Update",text:"Routine diligence update "+i,createdAt:now-40*DAY+i*1000}];
  function seedBig(){
    const s=[
      ["deals","d1",{codename:"Project Harbor",target:"Calloway Insurance Co",stage:"LOI",ev:120,updatedAt:now-2*DAY}],
      ["deals","d2",{codename:"Project Lumen",target:"Tarrow Mutual",stage:"Diligence",ev:80,updatedAt:now-1*DAY}],
      ["deals","d3",{codename:"Project Summit",target:"Northwind Holdings",stage:"Screening",ev:40,updatedAt:now-1*DAY}],
      ["deals","d4",{codename:"Project Kestrel",target:"Example Marine Co",stage:"NDA signed",ev:30,updatedAt:now-1*DAY}],
      ["deals","d5",{codename:"Project Tern",target:"Sample Specialty Co",stage:"LOI",ev:60,updatedAt:now-60*DAY,createdAt:now-90*DAY}],
      ["deals","d6",{codename:"Project Pike",target:"Placeholder Re",stage:"Screening",ev:10,updatedAt:now-60*DAY,createdAt:now-90*DAY}],
      ["bankers","b1",{name:"Ann Lee",firm:"Northwind Partners"}],
      ["notes","q1",{dealId:"d1",kind:"Question",text:"What is the quokka exposure in the reserve study?",authorId:"u9",authorName:"The CEO",createdAt:now-60*DAY}],
      ["notes","t5",{dealId:"d5",kind:"Call",text:"Call with the Tern sponsor about timing.",createdAt:now-3*DAY}],
      ["notes","sq",{dealId:"d3",kind:"Question",text:"How does Summit price its auto book?",authorId:"u9",authorName:"The CEO",createdAt:now-20*DAY}],
    ];
    for(let i=0;i<1200;i++) s.push(["notes","bk"+i,{dealId:"d2",kind:"Update",text:i===700?"Bulk import note 700: the Lighthouse covenant waiver":"Bulk import note "+i,createdAt:now-50*DAY}, "bulk"]);
    for(let i=0;i<400;i++) s.push(ROUT(i));
    s.push(["notes","sa",{dealId:"d3",kind:"Answer",replyTo:"sq",text:"Rate adequacy review shows pricing in line with peers.",authorId:"u1",createdAt:now-10*DAY}]);
    for(let i=400;i<800;i++) s.push(ROUT(i));
    s.push(["notes","kq",{dealId:"d4",kind:"Question",text:"Is the Kestrel fleet book renewing?",authorId:"u9",authorName:"The CEO",createdAt:now-15*DAY}]);
    s.push(["notes","ka",{dealId:"d4",kind:"Answer",replyTo:"kq",text:"Yes, renewal confirmed for January.",authorId:"u1",createdAt:now-14*DAY}]);
    for(let i=800;i<1100;i++) s.push(ROUT(i));
    s.push(["notes","sf",{dealId:"d3",kind:"Question",replyTo:"sq",text:"And the loss trend on the newest year?",authorId:"u9",authorName:"The CEO",createdAt:now-2*DAY}]);
    s.push(["notes","kq2",{dealId:"d4",kind:"Question",text:"Who leads the Kestrel integration?",authorId:"u9",authorName:"The CEO",createdAt:now-1*DAY}]);
    return s;
  }
  const NBIG=3+1200+1100+5;
  const notesReads=p=>p.evaluate(()=>__mock.reads.filter(r=>r.table==="notes"));
  const counts=p=>p.evaluate(()=>{ const ds=D().deals.slice().sort((a,b)=>a.id<b.id?-1:1); return {open:ds.map(d=>openQs(d)).join(","), stalled:ds.filter(isInactive).map(d=>d.id).join(","), n:S.notes.length}; });
  p=await pg({seed:seedBig(), hash:"#ceo"});
  const nr=await notesReads(p);
  ok("acceptance: all 2,308 notes in memory, each once", await p.evaluate(()=>S.notes.length===new Set(S.notes.map(n=>n.id)).size && S.notes.length)===NBIG, await p.evaluate(()=>S.notes.length));
  ok("read in three pages on (updated_at, id), each after the last pair read, never an offset", nr.length===3 && nr.every(r=>r.order.join()==="updated_at,id") && !nr[0].filters.length && nr.slice(1).every(r=>r.filters.length===1 && r.filters[0].startsWith("or(updated_at.gt.")) && nr.map(r=>r.rows).join()==="1000,1000,308", nr);
  ok("notes in memory newest first, as before", await p.evaluate(()=>S.notes[0].id==="kq2" && S.notes[S.notes.length-1].id==="q1"));
  ok("open questions per deal: Harbor 1, Summit 1 (the follow-up), Kestrel 1 (the new one)", (await counts(p)).open==="1,0,1,1,0,0", await counts(p));
  ok("stalled: Pike only (Tern's old-looking note still counts as activity)", (await counts(p)).stalled==="d6", await counts(p));
  const at2=await txt(p,'[data-act="ceo-drill"][data-v="attention"]');
  ok("CEO view: 4 need attention, 1 inactive and 3 open questions", /^4Need/.test(at2) && at2.includes("1 inactive") && at2.includes("3 open questions"), at2);
  await p.evaluate(()=>goRecord("deal","d3","view")); await p.waitForTimeout(200);
  const sq=await txt(p,"#qBox");
  ok("a thread split across three pages reads in order, open after the follow-up", sq.indexOf("How does Summit price")>=0 && sq.indexOf("How does Summit price")<sq.indexOf("Rate adequacy review") && sq.indexOf("Rate adequacy review")<sq.indexOf("loss trend on the newest year") && sq.startsWith("Open"), sq);
  await p.evaluate(()=>closeDrawer()); await p.evaluate(()=>goRecord("deal","d4","view")); await p.waitForTimeout(200);
  const kq=await txt(p,"#qBox");
  ok("an answered question followed by a new one: one open, one answered", kq.startsWith("Open") && kq.includes("Who leads the Kestrel integration") && kq.includes("Answered") && kq.includes("renewal confirmed"), kq);
  await p.evaluate(()=>closeDrawer()); await p.evaluate(()=>goRecord("deal","d2","view")); await p.waitForTimeout(200);
  const shown=await p.evaluate(()=>document.querySelectorAll("#drawerRoot .notes .note").length);
  ok("display limit kept: the read-only drawer shows the 8 latest of Lumen's 2,300 notes", shown===8, shown);
  await p.evaluate(()=>closeDrawer());
  await p.keyboard.press("Control+k"); await p.waitForSelector("#qf_q"); await p.fill("#qf_q","lighthouse covenant"); await p.waitForTimeout(150);
  ok("Quick find finds a note in the middle of the tied import", (await txt(p,"#qfBody")).includes("Lighthouse covenant waiver"), await txt(p,"#qfBody"));
  await p.keyboard.press("Escape");
  const csv=await p.evaluate(()=>{ S.stageFilter="questions"; const ids=filteredDeals().map(d=>d.id).sort().join(); S.stageFilter="active"; return ids; });
  ok("the CSV export's Open questions filter (filteredDeals) has all three deals", csv==="d1,d3,d4", csv);
  const td=await p.evaluate(()=>tdItems().filter(i=>i.key.startsWith("stalled:")).map(i=>i.id).join());
  ok("Tidy up's stalled line: Pike only", td==="d6", td);
  await p.evaluate(()=>{ location.hash="#deals"; }); await p.waitForTimeout(150);
  await p.fill("#q","lighthouse"); await p.dispatchEvent("#q","input"); await p.waitForTimeout(150);
  ok("Deals search finds Lumen through a note in the tied import", (await txt(p,"table.cards tbody")).includes("Project Lumen") && (await txt(p,"table.cards tbody")).includes("Lighthouse"), await txt(p,"table.cards tbody"));
  await p.fill("#q",""); await p.dispatchEvent("#q","input");

  // ---- Part 3: later changes cost one small request; a gap falls back to reading again
  const reset=p=>p.evaluate(()=>{ __mock.reads.length=0; });
  const R=p=>p.evaluate(()=>__mock.reads.map(r=>r.table+":"+(r.filters[0]||"all").slice(0,6)+":"+r.rows));
  await reset(p);
  await p.evaluate(()=>__mock.otherInsert("notes","x1",{dealId:"d1",kind:"Answer",replyTo:"q1",text:"The study puts it below plan.",authorId:"u2",createdAt:Date.now()}));
  await p.waitForTimeout(600);
  ok("someone's answer arrives: one request for that row only", JSON.stringify(await R(p))==='["notes:id.in.:1"]', await R(p));
  ok("and Harbor's question is answered", (await counts(p)).open==="0,0,1,1,0,0" && (await counts(p)).n===NBIG+1, await counts(p));
  await reset(p);
  await p.evaluate(()=>addNote({kind:"deal",id:"d6"},"Call","Spoke to the Pike sponsor.")); await p.waitForTimeout(600);
  const own=await R(p);
  ok("my own note: no read of the notes table (the write's answer is the row; Realtime's echo reads that row only)", own.every(r=>r.startsWith("notes:id.in.")) && own.length<=1, own);
  ok("and Pike is no longer stalled", (await counts(p)).stalled==="", await counts(p));
  await reset(p);
  await p.evaluate(()=>__mock.otherSave("deals","d5",{nextStep:"Send the draft SPA"})); await p.waitForTimeout(600);
  ok("someone's deal edit: one request for that deal", JSON.stringify(await R(p))==='["deals:id.in.:1"]', await R(p));
  ok("the saved version (updated_at) is exactly the database's, for compare-and-set", await p.evaluate(()=>S.deals.find(d=>d.id==="d5")._v===__mock.store.deals.d5.updated_at && S.deals.find(d=>d.id==="d5").nextStep==="Send the draft SPA"));
  await reset(p);
  await p.evaluate(()=>S.db.collection("deals").doc("d5").update({nextStep:"Sign the SPA"})); await p.waitForTimeout(600);
  const ownDeal=await R(p);
  ok("my own deal save (casWrite): the latest row, then nothing but the echo's one-row read", ownDeal.length<=2 && ownDeal.every(r=>r.startsWith("deals:id.eq.")||r.startsWith("deals:id.in.")), ownDeal);
  ok("and the page holds the row exactly as stored", await p.evaluate(()=>S.deals.find(d=>d.id==="d5")._v===__mock.store.deals.d5.updated_at && S.deals.find(d=>d.id==="d5").nextStep==="Sign the SPA"));
  await reset(p);
  await p.evaluate(()=>__mock.otherDelete("notes","kq2")); await p.waitForTimeout(600);
  ok("a deleted question leaves: one request, and Kestrel has none open", (await R(p)).length===1 && (await counts(p)).open==="0,0,1,0,0,0", [await R(p), await counts(p)]);
  await reset(p);
  await p.evaluate(()=>__mock.ping("notes")); await p.waitForTimeout(600);
  ok("an event that names no row: the table is read again (three pages)", (await R(p)).filter(r=>r.startsWith("notes:")).length===3, await R(p));
  // the socket drops: an event is lost; joining again reads everything again
  await p.evaluate(()=>{ __mock.rtDown=true; __mock.otherInsert("notes","lost1",{dealId:"d2",kind:"Update",text:"Saved while the socket was down",createdAt:Date.now()}); }); await p.waitForTimeout(500);
  ok("while the socket is down the change isn't seen", !(await p.evaluate(()=>S.notes.some(n=>n.id==="lost1"))));
  await reset(p); await p.evaluate(()=>__mock.reconnect()); await p.waitForTimeout(800);
  ok("Realtime joining again reads all three tables again, and the missed note appears", await p.evaluate(()=>S.notes.some(n=>n.id==="lost1")) && (await R(p)).some(r=>r.startsWith("deals:all")) && (await R(p)).some(r=>r.startsWith("notes:all")), await R(p));
  // a tab hidden a long time, and a computer that slept
  await p.evaluate(()=>{ __mock.store.notes.sl1={id:"sl1", doc:{dealId:"d2",kind:"Update",text:"Saved while the tab was hidden"}, updated_at:__mock.stamp(), updated_by:"u2"}; });
  await reset(p); await p.evaluate(()=>{ S.sync.hiddenAt=Date.now()-60000; document.dispatchEvent(new Event("visibilitychange")); }); await p.waitForTimeout(500);
  ok("hidden for a minute: nothing read again", (await R(p)).length===0, await R(p));
  await p.evaluate(()=>{ S.sync.hiddenAt=Date.now()-6*60000; document.dispatchEvent(new Event("visibilitychange")); }); await p.waitForTimeout(700);
  ok("hidden for six minutes: every table read again", await p.evaluate(()=>S.notes.some(n=>n.id==="sl1")) && (await R(p)).some(r=>r.startsWith("notes:all")), await R(p));
  await p.evaluate(()=>{ __mock.store.notes.sl2={id:"sl2", doc:{dealId:"d2",kind:"Update",text:"Saved while the computer slept"}, updated_at:__mock.stamp(), updated_by:"u2"}; });
  await p.evaluate(()=>{ dataBeat.t=Date.now()-6*60000; dataBeat(); }); await p.waitForTimeout(700);
  ok("timers held up for six minutes (asleep): read again", await p.evaluate(()=>S.notes.some(n=>n.id==="sl2")));

  // ---- Part 4: a failed page keeps the last complete view; overlapping refreshes keep the newest
  const nBefore=await p.evaluate(()=>S.notes.length);
  await p.evaluate(()=>{ __mock.store.notes.f1={id:"f1", doc:{dealId:"d1",kind:"Question",text:"A question the failed read would have shown",authorId:"u9",createdAt:Date.now()}, updated_at:__mock.stamp(), updated_by:"u9"};
    __mock.onRead=i=>i.table==="notes" && i.filters.some(f=>f.startsWith("or(")) ? {error:{code:"57014",message:"canceling statement due to statement timeout"}} : null; });
  await p.evaluate(()=>{ location.hash="#ceo"; }); await p.waitForTimeout(100);
  await p.evaluate(()=>__mock.ping("notes")); await p.waitForTimeout(700);
  const stale=await txt(p,"#dataStale");
  ok("a failed second page: the line says so, with the time of the last complete load and Try again", /^Couldn't refresh the tracker\. Showing what was loaded at \d\d:\d\d; counts may be out of date\.\s*Try again$/.test(stale), stale);
  ok("the last complete notes stay, nothing half-read is shown", await p.evaluate(n=>S.notes.length===n && !S.notes.some(x=>x.id==="f1"), nBefore));
  ok("counts stay on screen, marked as possibly out of date", await p.evaluate(()=>document.getElementById("view").classList.contains("dated") && !!document.querySelector("#view .tiles")) && /^1Needs/.test(await txt(p,'[data-act="ceo-drill"][data-v="attention"]')), await txt(p,'[data-act="ceo-drill"][data-v="attention"]'));
  await p.screenshot({path:OUTDIR+"/notespaging-stale.png"});
  await p.evaluate(()=>{ __mock.onRead=null; }); await p.click('#dataStale [data-act="data-retry"]'); await p.waitForTimeout(500);
  ok("Try again: the full read lands, the line and the marks go", !(await p.isVisible("#dataStale")) && await p.evaluate(()=>!document.getElementById("view").classList.contains("dated") && S.notes.some(x=>x.id==="f1")) && /^2Need/.test(await txt(p,'[data-act="ceo-drill"][data-v="attention"]')));
  // an older, slower full read finishing after a newer one
  await p.evaluate(async()=>{ let first=true; __mock.onRead=i=>{ if(i.table==="notes" && !i.filters.length && first){ first=false; return {delay:900}; } return null; };
    window.__A=refetch("notes");   // answers late, with the notes as they were
    __mock.store.notes.o1={id:"o1", doc:{dealId:"d2",kind:"Update",text:"Saved between the two reads"}, updated_at:__mock.stamp(), updated_by:"u2"};
    await refetch("notes"); window.__afterB=S.notes.some(n=>n.id==="o1"); await window.__A; __mock.onRead=null; });
  ok("overlapping full reads: the newer one's note shows, and the older one landing later doesn't take it away", await p.evaluate(()=>window.__afterB && S.notes.some(n=>n.id==="o1")));
  // an older full read finishing after a newer one-row read
  await p.evaluate(async()=>{ let first=true; __mock.onRead=i=>{ if(i.table==="notes" && !i.filters.length && first){ first=false; return {delay:900}; } return null; };
    window.__A=refetch("notes");
    __mock.otherSave("notes","r5",{text:"Routine diligence update 5, corrected"}); __mock.otherInsert("notes","o2",{dealId:"d2",kind:"Update",text:"Added during the slow read"});
    __mock.otherDelete("notes","r6"); });
  await p.waitForTimeout(500);
  ok("the one-row reads land first", await p.evaluate(()=>S.notes.some(n=>n.id==="o2") && !S.notes.some(n=>n.id==="r6")));
  await p.evaluate(async()=>{ await window.__A; __mock.onRead=null; });
  ok("the slow full read landing later keeps their answers: the edit, the new note and the deletion", await p.evaluate(()=>S.notes.find(n=>n.id==="r5").text.endsWith("corrected") && S.notes.some(n=>n.id==="o2") && !S.notes.some(n=>n.id==="r6")));
  // rows changed while the pages are read
  await p.evaluate(async()=>{ let done=false; __mock.onRead=i=>{ if(i.table==="notes" && !done && i.filters.some(f=>f.startsWith("or("))){ done=true;
      __mock.otherSave("notes","q1",{text:"What is the quokka exposure? (edited mid-read)"},{notify:false});   // read in page 1; now moves to the end
      __mock.otherInsert("notes","m1",{dealId:"d2",kind:"Update",text:"Inserted mid-read"},{notify:false});
      __mock.otherDelete("notes","r1050",{notify:false}); } return null; };
    await refetch("notes"); __mock.onRead=null; });
  ok("mid-read: a row saved after its page was read is there once, as saved; an inserted row is there; a deleted row isn't",
    await p.evaluate(()=>S.notes.filter(n=>n.id==="q1").length===1 && S.notes.find(n=>n.id==="q1").text.includes("edited mid-read") && S.notes.some(n=>n.id==="m1") && !S.notes.some(n=>n.id==="r1050") && S.notes.length===Object.keys(__mock.store.notes).length));
  await p.context().close();

  // a failed second page on the very first load: no counts at all, then Try again
  p=await pg({seed:seedBig(), hash:"#ceo", noWait:true, init:()=>{ let m; Object.defineProperty(window,"__mock",{configurable:true, get(){ return m; }, set(v){ m=v; v.onRead=i=>i.table==="notes" && i.filters.some(f=>f.startsWith("or(")) ? {error:{code:"57014",message:"timeout"}} : null; }}); }});
  await p.waitForTimeout(1800);
  ok("first load fails on page 2: no tiles, no counts", await p.evaluate(()=>!document.querySelector("#view .tiles") && !document.querySelector("#view .fchip") && !S.loaded.notes));
  ok("the line says the tracker couldn't load, with Try again", (await txt(p,"#view .banner")).startsWith("Couldn't load the tracker.") && await p.isVisible('#view [data-act="data-retry"]'), await txt(p,"#view .banner"));
  await p.screenshot({path:OUTDIR+"/notespaging-firstfail.png"});
  await p.evaluate(()=>{ __mock.onRead=null; }); await p.click('#view [data-act="data-retry"]'); await p.waitForTimeout(600);
  ok("Try again loads it all and the counts appear, right", /^4Need/.test(await txt(p,'[data-act="ceo-drill"][data-v="attention"]')) && await p.evaluate(n=>S.notes.length===n, NBIG));
  await p.context().close();

  // the failure lines at phone width: no sideways scroll
  p=await pg({seed:seedOld(10), hash:"#ceo", vp:{width:390,height:800}});
  await p.evaluate(()=>{ __mock.onRead=i=>i.table==="notes" ? {error:{code:"57014",message:"timeout"}} : null; __mock.ping("notes"); }); await p.waitForTimeout(600);
  ok("phone: the refresh line fits at 390px, Try again reachable", await p.isVisible("#dataStale [data-act=data-retry]") && await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth), await p.evaluate(()=>document.documentElement.scrollWidth));
  await p.screenshot({path:OUTDIR+"/notespaging-stale-phone.png"});
  await p.context().close();

  // ---- Part 5: before the first complete load, counts don't appear at all; a deal address waits for it
  p=await pg({seed:seedBig(), hash:"#deal/d1", noWait:true, init:()=>{ let m; Object.defineProperty(window,"__mock",{configurable:true, get(){ return m; }, set(v){ m=v; let once=true; v.onRead=i=>i.table==="notes" && once ? (once=false, {delay:1500}) : null; }}); }});
  await p.waitForTimeout(1100);
  ok("deals and bankers in, notes still loading: no tiles, chips or table, just the loading line", await p.evaluate(()=>S.loaded.deals && !S.loaded.notes && !document.querySelector("#view .tiles,#view .fchip,#view table")) && (await txt(p,"#view")).includes("Loading the shared tracker"), await txt(p,"#view"));
  ok("and the deal's drawer hasn't opened on half the notes", await p.evaluate(()=>!S.drawer));
  await p.waitForTimeout(1200);
  ok("once complete, the view and the deal open", await p.evaluate(()=>!!S.drawer && S.drawer.id==="d1") && await p.evaluate(()=>!!document.querySelector("#view .fchip")));
  await p.context().close();

  // ---- Part 6: performance with 500 deals and 5,000 notes (measured, with generous limits for a shared machine)
  const big=[]; for(let i=0;i<500;i++) big.push(["deals","pd"+i,{codename:"Project Example "+i,target:"Example Co "+i,stage:ACT[i%4],ev:i%90,updatedAt:now-(i%50)*DAY}]);
  for(let i=0;i<60;i++) big.push(["bankers","pb"+i,{name:"Banker "+i,firm:"Example Advisory"}]);
  for(let i=0;i<5000;i++) big.push(["notes","pn"+i,{dealId:"pd"+(i%500),kind:i%97?"Update":"Question",text:"Example note "+i,authorId:"u9",createdAt:now-(i%300)*3600e3}, i<1500?"imp":undefined]);
  const t0=Date.now(); p=await pg({seed:big, hash:"#ceo", noWait:true});
  await p.waitForSelector("#view .tiles",{timeout:30000}); const tView=Date.now()-t0;
  const perf=await p.evaluate(()=>({ready:performance.now(), reads:__mock.reads.map(r=>r.table+":"+r.rows)}));
  await reset(p);
  const tE=Date.now(); await p.evaluate(()=>__mock.otherSave("deals","pd7",{nextStep:"Board paper"})); await p.waitForFunction(()=>S.deals.find(d=>d.id==="pd7").nextStep==="Board paper"); const tEdit=Date.now()-tE;
  const editReads=await R(p);
  console.log(`PERF 500 deals, 60 bankers, 5,000 notes: view drawn complete ${tView} ms after navigation (page clock ${Math.round(perf.ready)} ms); reads ${perf.reads.join(" ")}; someone's edit shown ${tEdit} ms after it was saved (250 ms of it the batching wait), with ${editReads.length} request`);
  ok("500 deals and 5,000 notes: drawn complete within 8 s on this machine", tView<8000, tView);
  ok("first load: notes in 6 requests (5 pages and an empty one), deals in 2", perf.reads.filter(r=>r.startsWith("notes:")).join()==="notes:1000,notes:1000,notes:1000,notes:1000,notes:1000,notes:0" && perf.reads.filter(r=>r.startsWith("deals:")).length===2, perf.reads);
  ok("a later edit: one small request", JSON.stringify(editReads)==='["deals:id.in.:1"]', editReads);
  await p.context().close();
  // the same with every read taking 150 ms, closer to a real round trip to Supabase (the mock has no network)
  for(const n of [5000, 20000]){
    const seedN=big.filter(r=>r[0]!=="notes"); for(let i=0;i<n;i++) seedN.push(["notes","pn"+i,{dealId:"pd"+(i%500),kind:"Update",text:"Example note "+i,createdAt:now-(i%300)*3600e3}]);
    const t1=Date.now(); p=await pg({seed:seedN, hash:"#ceo", noWait:true, init:()=>{ let m; Object.defineProperty(window,"__mock",{configurable:true, get(){ return m; }, set(v){ m=v; v.onRead=()=>({delay:150}); }}); }});
    await p.waitForSelector("#view .tiles",{timeout:60000}); const tv=Date.now()-t1;
    console.log(`PERF ${n.toLocaleString("en-US")} notes, 150 ms a request: drawn complete ${tv} ms after navigation (${Math.ceil(n/1000)+1} note requests one after another, beside the deals and bankers)`);
    if(n===5000) ok("with 150 ms a request, 5,000 notes are drawn complete within 4 s", tv<4000, tv);
    await p.context().close();
  }

  // ---- Part 7: the history readers: Insights (1,500 rows with one time, from a bulk import) and the board pack's
  // "What changed" (a deal's move, then 400 banker edits in the same week)
  p=await pg({seed:seedBig(), hash:"#deals"});
  const ins=await p.evaluate(async()=>{ const at=new Date(Date.now()-30*86400e3).toISOString();
    for(let i=0;i<1500;i++) __mock.hist("deals","h"+i,"insert",null,{codename:"Imported "+i,stage:"Screening"},"u2",at);
    __mock.reads.length=0; await insLoadHist(true); const h=S.ins.hist; return {n:h.rows?h.rows.length:-1, partial:h.partial, err:h.err||null, reads:__mock.reads.filter(r=>r.table==="history").length}; });
  ok("Insights reads all 1,500 history rows that share one time, in two pages", ins.n===1500 && !ins.partial && !ins.err && ins.reads===2, ins);   // the old reader re-read tied rows (gte) and stopped when a read added nothing
  const chg=await p.evaluate(async()=>{ const t=m=>new Date(Date.now()-6*86400e3+m*60000).toISOString();
    __mock.hist("deals","d1","update",{stage:"Screening"},{stage:"LOI"},"u2",t(0));
    for(let i=0;i<400;i++) __mock.hist("bankers","b1","update",{context:"a"+i},{context:"b"+i},"u2",t(10+i));
    S.changes=null; await loadChanges(); return {rows:S.changes.rows?S.changes.rows.length:-1, items:changeItems().map(x=>x.html)}; });
  ok("the board pack's What changed sees a deal's move behind 400 banker edits in the week", chg.items.some(h=>h.includes("Project Harbor") && h.includes("moved")) && chg.rows>=401, chg.rows);
  await p.context().close();

  ok("no page errors", errs.length===0, errs.slice(0,5));
  await b.close();
  console.log(`${pass} passed, ${fail} failed`); process.exit(fail?1:0);
})().catch(e=>{ console.error(e); console.log(`${pass} passed, ${fail+1} failed`); process.exit(1); });
