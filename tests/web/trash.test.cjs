// The trash (supabase/migrations/0012_archive.sql) on the page, against the mock's copy of the trash functions
// (tests/web/mock-supabase.js, checked against the real ones in tests/db/postgrest_trash.test.mjs): Move to trash and
// its confirmation, the version the editor opened, Undo, the trash view (search, Restore, 1440 and 390 wide), a deal with
// more than 1,000 notes, a failed call changing nothing, everything ordinary not showing a trashed record (views,
// counts, Quick find, exports, the Board, Compare, Insights, Tidy up, follow-ups, the CEO view, the Copilot brief, the
// board pack's What changed), a linked banker in the trash (named "in trash", kept on a save, restored from the deal),
// restore conflicts (a banker still in the trash, a look-alike), two people (an edit before the confirmation, the record
// moved while someone has it open, with typed text, mid board-drag, in a comparison), deep links, history lines, the
// watchlist, the CEO (never the trash), and the page before 0012 is run. Every name here is made up.
const OUTDIR=require("path").join(__dirname,"../out"); require("fs").mkdirSync(OUTDIR,{recursive:true});
const { chromium } = require("playwright"); const fs=require("fs"), path=require("path");
// TRASH_PAGE=<an older index.html> runs the same checks against that copy (how the defects were shown on the code before)
const WEB=path.join(__dirname,"../../web"), PAGE=process.env.TRASH_PAGE || path.join(WEB,"index.html"); const MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8"); const BASE="http://localhost:8123/";
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };

const now=Date.now(), DAY=86400e3;
const iso=ms=>{ const d=new Date(ms); return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10); };
const NOTES=1100;
function seed(){
  const s=[
    ["deals","d1",{codename:"Project Harbor",target:"Calloway Insurance Co",stage:"Diligence",type:"Acquisition",lead:"A. Chen",nextStep:"Reserve review",nextStepDate:iso(now+5*DAY),ceoSummary:"A short summary.",bankerIds:["b1"],ev:310,createdAt:now-40*DAY,stageSince:now-20*DAY,updatedAt:now-2*DAY}],
    ["deals","d2",{codename:"Project Lumen",target:"Tarrow Mutual",stage:"LOI",type:"Acquisition",bankerIds:["b1","b2"],ev:150,createdAt:now-30*DAY,updatedAt:now-DAY,lookAgainDate:iso(now-DAY)}],
    ["deals","d3",{codename:"Project Summit",target:"Northwind Holdings",stage:"Screening",type:"MGA / program",ev:40,createdAt:now-10*DAY,updatedAt:now-DAY}],
    ["bankers","b1",{name:"A. Chen",firm:"Example Partners",email:"a.chen@example.test",lastContact:iso(now-10*DAY)}],
    ["bankers","b2",{name:"Ann Lee",firm:"Sample Advisory",email:"ann.lee@example.test"}],
    ["notes","q1",{kind:"Question",text:"Where are we on price?",dealId:"d1",authorId:"u3",authorName:"CEO",createdAt:now-3*DAY}],
    ["notes","a1",{kind:"Answer",text:"Bid due Friday.",dealId:"d1",replyTo:"q1",authorId:"u2",createdAt:now-2*DAY}],
    ["notes","q2",{kind:"Question",text:"Who else is bidding?",dealId:"d1",authorId:"u3",authorName:"CEO",createdAt:now-DAY}],
    ["notes","q3",{kind:"Question",text:"Timing of close?",dealId:"d1",authorId:"u3",authorName:"CEO",createdAt:now-DAY}],
    ["notes","al1",{kind:"Alert",dealId:"d1",to:["ann.lee@example.test"],count:1,createdAt:now-5*DAY}],
    ["notes","al2",{kind:"Alert",dealId:"d1",to:["ann.lee@example.test"],count:1,createdAt:now-4*DAY}],
    ["notes","bn1",{kind:"Call",text:"Coffee with A. Chen",bankerId:"b1",createdAt:now-10*DAY}],
    ["notes","ln1",{kind:"Update",text:"Lumen update",dealId:"d2",createdAt:now-DAY}],
    ["settings","watchlist",{items:[{id:"w1",name:"Calloway Insurance Co",why:"Fits casualty",bk:"b1",deal:{id:"d1",cn:"Project Harbor",d:iso(now-40*DAY)},v:1}],removed:[]}],
  ];
  for(let i=0;i<NOTES;i++) s.push(["notes","h"+String(i).padStart(5,"0"),{kind:"Update",text:"Harbor note "+i,dealId:"d1",createdAt:now-30*DAY+i*1000},"bulk"]);
  return s;
}

(async()=>{
  const b=await chromium.launch(); const errs=[], stray=[];
  async function pg(opts={}){
    const ctx=await b.newContext({viewport:opts.vp||{width:1440,height:900}});
    const p=await ctx.newPage(); p.on("pageerror",e=>errs.push(String(e)));
    await ctx.grantPermissions(["clipboard-read","clipboard-write"],{origin:BASE});
    await ctx.route("**/*",r=>{ const u=r.request().url();
      if(u.includes("/functions/v1/")) return r.fulfill({status:404,contentType:"application/json",body:'{"code":"NOT_FOUND"}'});
      if(/supabase\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:MOCK});
      if(/config\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:'window.DEALDESK_CONFIG={supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k"};'});
      if(u.startsWith(BASE)) return r.fulfill({contentType:"text/html",body:fs.readFileSync(PAGE,"utf8")});
      if(/google\.com\/s2\/favicons/.test(u)) return r.fulfill({status:404,body:""});
      stray.push(u); return r.fulfill({status:404,body:""}); });
    await ctx.addInitScript(([s,noTrash,ceo])=>{ window.__seed=s; if(noTrash) window.__noTrash=true;
      if(ceo) Object.defineProperty(window,"__mock",{configurable:true, set(v){ v.store.profiles.u1.role="ceo"; v.store.profiles.u1.display_name="CEO"; Object.defineProperty(window,"__mock",{value:v,writable:true,configurable:true}); }, get(){ return undefined; }}); },
      [opts.seed||seed(), !!opts.noTrash, !!opts.ceo]);
    await p.goto(BASE+(opts.hash||"#deals")); await p.waitForTimeout(700);
    return p; }
  const txt=(p,sel)=>p.textContent(sel).then(t=>(t||"").replace(/\s+/g," ").trim()).catch(()=>"");
  const toastTxt=p=>txt(p,"#toastRoot");
  const noScroll=p=>p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth);
  const shot=async(p,name)=>{ await p.waitForTimeout(150); await p.screenshot({path:OUTDIR+"/"+name}); };
  const store=(p,t,id)=>p.evaluate(([t,id])=>window.__mock.row(t,id),[t,id]);
  const nNotes=(p,dealId)=>p.evaluate(d=>Object.values(window.__mock.store.notes).filter(n=>n.doc.dealId===d).length, dealId);
  const openDeal=async(p,id)=>{ await p.click(`#view tr[data-id="${id}"] td:first-child`,{position:{x:6,y:6}}); await p.waitForSelector("#dealForm"); await p.waitForTimeout(100); };
  const trashIt=async(p,kind)=>{ await p.click(`.drawer-f [data-act="del-${kind}"]`); await p.waitForTimeout(50); await p.click(`.drawer-f [data-act="del-${kind}-yes"]`); await p.waitForTimeout(400); };
  const memo=async p=>p.evaluate(()=>({deals:S.deals.map(d=>d.id), notes:S.notes.length}));

  // ---------- Move to trash, with more than 1,000 notes, and Undo ----------
  { const p=await pg();
    await openDeal(p,"d1");
    ok("the editor offers Move to trash", (await txt(p,'.drawer-f [data-act="del-deal"]'))==="Move to trash");
    await p.click('.drawer-f [data-act="del-deal"]');
    ok("the confirmation says it goes to the trash with its notes, questions and decision requests, and can be restored", /Move Project Harbor to the trash with its notes, questions and decision requests\? You can restore it\./.test(await txt(p,".drawer-f")), await txt(p,".drawer-f"));
    const v=await p.evaluate(()=>S.drawer.orig._v);
    await p.click('.drawer-f [data-act="del-deal-yes"]'); await p.waitForTimeout(500);
    const rpc=await p.evaluate(()=>window.__mock.rpcs);
    ok("one call: archive_deal with the deal and the version the editor opened (no list of notes from the browser)", rpc.length===1 && rpc[0].fn==="archive_deal" && rpc[0].args.deal_id==="d1" && rpc[0].args.expected_updated_at===v && Object.keys(rpc[0].args).length===2, rpc);
    ok("the deal and all its notes left the tracker (1,100 notes, three questions, an answer, two alert records)", !(await store(p,"deals","d1")) && (await nNotes(p,"d1"))===0 && Object.keys(await p.evaluate(()=>window.__mock.store.archived_notes)).length===NOTES+6);
    ok("and this page: the drawer closed, the row and every note gone from memory", !(await p.isVisible("#drawerRoot aside")) && !(await memo(p)).deals.includes("d1") && (await p.evaluate(()=>S.notes.filter(n=>n.dealId==="d1"||n.replyTo==="q1").length))===0);
    ok("the toast says it moved, with Undo", /Project Harbor moved to the trash\. Undo/.test(await toastTxt(p)), await toastTxt(p));
    ok("the Deals tab shows the Trash link with a count of 1", (await txt(p,"#trashBtn"))==="Trash : 1" || (await txt(p,"#trashBtn")).replace(/\s/g,"")==="Trash:1", await txt(p,"#trashBtn"));
    await p.click('#toastRoot [data-act="trash-undo"]'); await p.waitForTimeout(900);
    ok("Undo restores it: the deal and every note are back in the store, exactly", !!(await store(p,"deals","d1")) && (await nNotes(p,"d1"))===NOTES+6);
    ok("Undo: back on the page too, with its notes (after Realtime catches up)", (await memo(p)).deals.includes("d1") && (await p.evaluate(()=>S.notes.filter(n=>n.dealId==="d1").length))===NOTES+6, await memo(p));
    ok("Undo: the toast says what came back", /Project Harbor restored, with 1,100 notes, 3 question threads, 2 alert records\./.test(await toastTxt(p)), await toastTxt(p));
    ok("Undo: the version is the one it had, so the deal saves as before", (await store(p,"deals","d1")).updated_at===v);
    await openDeal(p,"d1"); await p.waitForTimeout(300);
    ok("history: \"Moved to the trash\" and \"Restored from the trash\", each with who", /Restored from the trash\s*Corp Dev 2.*Moved to the trash\s*Corp Dev 2/.test(await txt(p,"#histList")), await txt(p,"#histList"));
    await p.fill("#f_nextStep","Reserve review done"); await p.click('.drawer-f [data-act="save-deal"]'); await p.waitForTimeout(300);
    ok("a save after the round trip works (compare-and-set on the kept version)", (await store(p,"deals","d1")).doc.nextStep==="Reserve review done");
    await p.close(); }

  // ---------- a failure part-way changes nothing ----------
  { const p=await pg();
    await p.evaluate(()=>{ window.__mock.onRpc=()=>({error:{code:"XX000", details:null, hint:null, message:"injected failure on the 500th note"}}); });
    await openDeal(p,"d1"); await p.fill("#f_nextStep","typed before the failure");
    await trashIt(p,"deal");
    ok("a failed move: nothing changed in the store, the drawer stays open with what was typed, the toast says why", !!(await store(p,"deals","d1")) && (await nNotes(p,"d1"))===NOTES+6 && (await p.isVisible("#dealForm")) && (await p.inputValue("#f_nextStep"))==="typed before the failure" && /injected failure/.test(await toastTxt(p)), await toastTxt(p));
    await p.close(); }

  // ---------- someone saved after the confirmation opened ----------
  { const p=await pg();
    await openDeal(p,"d1");
    await p.evaluate(()=>window.__mock.otherSave("deals","d1",{nextStep:"Their new next step"},{notify:false}));
    await trashIt(p,"deal");
    ok("a stale confirmation: nothing moved; the footer says who saved it, with Reopen", !!(await store(p,"deals","d1")) && /Corp Dev 1 saved this deal after you opened it, so nothing was moved\./.test(await txt(p,".drawer-f")), await txt(p,".drawer-f"));
    await p.click('.drawer-f [data-act="trash-reopen"]'); await p.waitForTimeout(300);
    ok("Reopen shows their change; moving it now works", (await p.inputValue("#f_nextStep"))==="Their new next step");
    await trashIt(p,"deal");
    ok("then it goes to the trash", !(await store(p,"deals","d1")));
    await p.close(); }

  // ---------- hidden everywhere ordinary ----------
  { const p=await pg();
    await p.evaluate(()=>window.__mock.otherArchive("deal","d1")); await p.waitForTimeout(800);
    const H=/Project Harbor|Calloway Insurance Co|Harbor note|Where are we on price/;
    const views={};
    for(const h of ["#deals","#deals/board","#ceo","#insights","#team","#bankers","#compare/d1,d2"]){ await p.goto(BASE+h); await p.waitForTimeout(400); views[h]=await txt(p,"#view"); }
    ok("Deals, the Board, the CEO view, Insights, Team, Banker CRM, Compare: no sign of the trashed deal or its notes", Object.values(views).every(v=>!H.test(v)), Object.entries(views).filter(([,v])=>H.test(v)).map(([k])=>k));
    ok("Compare drops it with the page's note", /isn't in the tracker any more/.test(views["#compare/d1,d2"]), views["#compare/d1,d2"].slice(0,200));
    await p.goto(BASE+"#deals"); await p.waitForTimeout(300);
    const exp=await p.evaluate(async()=>{
      const out={}; out.brief=copilotBrief(); out.d=D().deals.map(d=>d.id); out.pipe=pipelineGroups(D().deals).flatMap(g=>g.deals.map(d=>d.id));
      out.tidy=tdItems().map(i=>i.plain||"").join(" | "); out.ics=(icsAllKeyDates()||[]).map?.(x=>JSON.stringify(x)).join(" ")||String(icsAllKeyDates()||"");
      out.fu=fuDealsHTML(); out.qf=[...document.querySelectorAll("x")].length;
      let csv=""; const orig=URL.createObjectURL; URL.createObjectURL=b=>{ b.text().then(t=>{ csv=t; }); return "blob:x"; }; const click=HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click=function(){};
      await exportCSV(); await new Promise(r=>setTimeout(r,50)); URL.createObjectURL=orig; HTMLAnchorElement.prototype.click=click; out.csv=csv;
      S.chgDays=7; S.changes=null; await loadChanges(); out.changes=changeItems().map(i=>plainText(i.html)).join(" | ");
      return out; });
    ok("exports and briefs leave it out: the CSV, the pipeline slide's rows, the Copilot brief, calendar files, Tidy up, the Look again strip, the board pack's What changed",
      !H.test(exp.csv) && exp.csv.includes("Project Lumen") && !exp.pipe.includes("d1") && !H.test(exp.brief) && !H.test(exp.ics) && !H.test(exp.tidy) && !H.test(exp.fu) && !H.test(exp.changes) && !exp.d.includes("d1"), {csv:exp.csv.slice(0,300), changes:exp.changes});
    await p.click("#findBtn"); await p.keyboard.type("Harbor"); await p.waitForTimeout(300);
    ok("Quick find finds nothing of it", !/Project Harbor|Harbor note/.test(await txt(p,"#qfRoot")), await txt(p,"#qfRoot"));
    await p.keyboard.press("Escape");
    ok("the CEO tiles' count of active deals leaves it out (Lumen and Summit)", (await p.evaluate(()=>D().deals.filter(isActive).map(d=>d.id).join()))==="d2,d3");
    await p.goto(BASE+"#watchlist/w1"); await p.waitForTimeout(500);
    ok("the watchlist entry's Became line names it \"in trash\", with no link to it", /Became Project Harbor \(in trash\)/.test(await txt(p,"#drawerRoot")) && !(await p.$('#drawerRoot a[href="#deal/d1"]')), await txt(p,"#drawerRoot"));
    await p.close(); }

  // ---------- the trash view ----------
  for(const [w,h,tag] of [[1440,900,"desk"],[390,844,"phone"]]){
    const p=await pg({vp:{width:w,height:h}});
    await p.evaluate(()=>{ window.__mock.otherArchive("deal","d1"); window.__mock.otherArchive("banker","b2"); }); await p.waitForTimeout(800);
    await p.goto(BASE+"#deals"); await p.waitForTimeout(300);
    await p.click("#trashBtn"); await p.waitForTimeout(400);
    const t=await txt(p,"#view");
    ok(`trash view (${tag}): each entry says what, who and when, and what went with it, newest first`, /Ann Lee.*Banker.*Moved to the trash by Corp Dev 1, just now.*Ann Lee: 1 banker, no notes, linked to 1 deal \(the links are kept\).*Project Harbor.*Deal.*Calloway Insurance Co.*Project Harbor: 1 deal, 1,100 notes, 3 question threads, 2 alert records/.test(t), t);
    ok(`trash view (${tag}): no way to delete for good, and it says why`, !/delete forever|delete for good/i.test(t) && /Deleting from the trash for good isn't available: it waits for the owner's decision/.test(t));
    ok(`trash view (${tag}): the Deals tab is current; no sideways scroll`, (await p.getAttribute('nav.tabs a[data-view="deals"]',"aria-current"))==="page" && await noScroll(p));
    await shot(p,`trash-view-${tag}.png`);
    await p.fill("#trash_q","calloway"); await p.waitForTimeout(100);
    ok(`trash view (${tag}): search by target`, /Project Harbor/.test(await txt(p,"#trashList")) && !/Ann Lee/.test(await txt(p,"#trashList")));
    await p.fill("#trash_q","nothing like this"); await p.waitForTimeout(100);
    ok(`trash view (${tag}): search with no match says so`, /Nothing in the trash matches that search/.test(await txt(p,"#trashList")));
    await p.fill("#trash_q",""); await p.waitForTimeout(100);
    await p.click('#trashList [aria-label="Restore Project Harbor"]'); await p.waitForTimeout(900);
    ok(`trash view (${tag}): Restore brings it back and takes it off the list`, !!(await store(p,"deals","d1")) && !/Project Harbor/.test(await txt(p,"#trashList")) && (await memo(p)).deals.includes("d1"));
    await p.close(); }

  // ---------- a linked banker in the trash ----------
  { const p=await pg({hash:"#bankers"});
    await p.click('#view tr[data-id="b1"]'); await p.waitForSelector("#bankerForm"); await p.waitForTimeout(100);
    ok("the banker editor offers Move to trash", (await txt(p,'.drawer-f [data-act="del-banker"]'))==="Move to trash");
    await trashIt(p,"banker");
    ok("A. Chen goes to the trash with their note; the deals that link to them are not rewritten", !(await store(p,"bankers","b1")) && !(await store(p,"notes","bn1")) && (await store(p,"deals","d1")).doc.bankerIds.includes("b1") && (await store(p,"deals","d2")).doc.bankerIds.includes("b1"));
    await p.goto(BASE+"#deals"); await p.waitForTimeout(300);
    await p.evaluate(()=>goRecord("deal","d2","view")); await p.waitForTimeout(300);
    ok("the deal view names the banker \"in trash\"", /Bankers\s*Ann Lee \(Sample Advisory\), A\. Chen \(in trash\)/.test(await txt(p,"#drawerRoot")), await txt(p,"#drawerRoot .kv"));
    await p.keyboard.press("Escape"); await p.waitForTimeout(150);
    await openDeal(p,"d2");
    ok("the editor keeps A. Chen ticked, named \"in trash\", with Restore", await p.isChecked('#drawerRoot input[name=bk][value="b1"]') && /A\. Chen in trash/.test(await txt(p,".trashbk")) && await p.isVisible('.trashbk [data-act="trash-restore"]'));
    await p.fill("#f_nextStep","Bid letter"); await p.click('#drawerRoot input[name=bk][value="b2"]'); await p.click('.drawer-f [data-act="save-deal"]'); await p.waitForTimeout(300);
    ok("saving the deal (another banker unticked, too) keeps the link to the banker in the trash", JSON.stringify((await store(p,"deals","d2")).doc.bankerIds)==='["b1"]' && (await store(p,"deals","d2")).doc.nextStep==="Bid letter", (await store(p,"deals","d2")).doc.bankerIds);
    await p.goto(BASE+"#watchlist/w1"); await p.waitForTimeout(500);
    ok("the watchlist entry's contact names the banker \"in trash\"", /A\. Chen \(in trash\)/.test(await txt(p,"#drawerRoot")), (await txt(p,"#drawerRoot")).slice(0,400));
    await p.keyboard.press("Escape"); await p.goto(BASE+"#deals"); await p.waitForTimeout(200);
    // the deal goes too, then comes back while its banker is still in the trash
    await openDeal(p,"d1"); await trashIt(p,"deal");
    await p.click('#toastRoot [data-act="trash-undo"]'); await p.waitForTimeout(800);
    ok("restoring a deal whose banker is in the trash: restored, and the toast offers to restore the banker", /Its banker A\. Chen is still in the trash\. Restore A\. Chen/.test(await toastTxt(p)), await toastTxt(p));
    await p.click('#toastRoot [data-act="trash-restore"]'); await p.waitForTimeout(800);
    ok("Restore A. Chen from the toast: back, the edit to Lumen made meanwhile untouched, the links exact", !!(await store(p,"bankers","b1")) && !!(await store(p,"notes","bn1")) && (await store(p,"deals","d2")).doc.nextStep==="Bid letter" && JSON.stringify((await store(p,"deals","d2")).doc.bankerIds)==='["b1"]');
    await p.close(); }

  // ---------- a restored record that looks like a newer one ----------
  { const p=await pg();
    await openDeal(p,"d3"); await trashIt(p,"deal");
    await p.evaluate(()=>window.__mock.otherInsert("deals","d9",{codename:"Summit",target:"Northwind Holdings Inc",stage:"Screening",createdAt:Date.now()})); await p.waitForTimeout(500);
    await p.goto(BASE+"#trash"); await p.waitForTimeout(300);
    await p.click('#trashList [aria-label="Restore Project Summit"]'); await p.waitForTimeout(800);
    ok("restoring a deal that looks like a newer one: restored (never blocked) and flagged with Tidy up's rule", !!(await store(p,"deals","d3")) && /It looks like Summit, which is also in the tracker: Tidy up lists the pair\./.test(await toastTxt(p)), await toastTxt(p));
    await p.close(); }

  // ---------- someone else moves it while it's open ----------
  { const p=await pg();
    await openDeal(p,"d1"); await p.fill("#f_ceoSummary","My unsaved summary"); await p.fill("#n_text","A note I was writing");
    await p.evaluate(()=>window.__mock.otherArchive("deal","d1")); await p.waitForTimeout(900);
    const a=await txt(p,"#drAlert");
    ok("the editor says plainly who moved it, keeps the form and what was typed, and offers Restore", /Corp Dev 1 moved this deal to the trash just now\./.test(a) && /Your changes are still in the form below/.test(a) && (await p.inputValue("#f_ceoSummary"))==="My unsaved summary" && (await p.inputValue("#n_text"))==="A note I was writing" && await p.isVisible('#drAlert [data-act="trash-restore"]'), a);
    await p.click('.drawer-f [data-act="save-deal"]'); await p.waitForTimeout(200);
    ok("saving is refused while it's in the trash; nothing written", !(await store(p,"deals","d1")) && (await p.inputValue("#f_ceoSummary"))==="My unsaved summary");
    await p.click('#drAlert [data-act="trash-copy"]'); await p.waitForTimeout(150);
    const clip=await p.evaluate(()=>navigator.clipboard.readText().catch(()=>""));
    ok("Copy my changes copies what was typed", /CEO summary: My unsaved summary/.test(clip) && /Note: A note I was writing/.test(clip), clip);
    await p.click('#drAlert [data-act="trash-restore"]'); await p.waitForTimeout(900);
    ok("Restore it: back, the form still holds the typed text, and saving works", !!(await store(p,"deals","d1")) && (await p.inputValue("#f_ceoSummary"))==="My unsaved summary" && !(await txt(p,"#drAlert")).includes("trash"), await txt(p,"#drAlert"));
    await p.click('.drawer-f [data-act="save-deal"]'); await p.waitForTimeout(300);
    ok("the save keeps the typed summary", (await store(p,"deals","d1")).doc.ceoSummary==="My unsaved summary");
    await p.close(); }
  { const p=await pg({ceo:true, hash:"#ceo"});
    await p.evaluate(()=>goRecord("deal","d1","view")); await p.waitForTimeout(300);
    await p.fill("#q_new","Can we talk about price?").catch(()=>{});
    await p.evaluate(()=>window.__mock.otherArchive("deal","d1")); await p.waitForTimeout(900);
    ok("the CEO's open deal: \"This deal is no longer in the tracker\", the half-typed question kept, no mention of a trash", /This deal is no longer in the tracker\./.test(await txt(p,"#drTrash")) && !/trash/i.test(await txt(p,"#drTrash")) && (await p.inputValue("#q_new").catch(()=>""))==="Can we talk about price?", await txt(p,"#drTrash"));
    await p.close(); }

  // ---------- mid board-drag ----------
  { const p=await pg({hash:"#deals/board"});
    const card=await p.$('#view li.bdcard[data-id="d1"]'); const bx=await card.boundingBox();
    await p.mouse.move(bx.x+20,bx.y+10); await p.mouse.down(); await p.mouse.move(bx.x+60,bx.y+40,{steps:4}); await p.waitForTimeout(100);
    ok("(a drag is under way)", await p.evaluate(()=>!!(S.bd&&S.bd.drag)));
    await p.evaluate(()=>window.__mock.otherArchive("deal","d1")); await p.waitForTimeout(900);
    const lumenCol=await p.$('#view [data-bdcol="LOI"]'); const lb=await lumenCol.boundingBox();
    await p.mouse.move(lb.x+40,lb.y+60,{steps:4}); await p.mouse.up(); await p.waitForTimeout(400);
    ok("moved to the trash mid-drag: the drag ends, the toast says who moved it, nothing is written", !(await p.evaluate(()=>!!(S.bd&&S.bd.drag))) && /Corp Dev 1 moved Project Harbor to the trash just now, so it can't be moved\./.test(await toastTxt(p)) && (await p.evaluate(()=>window.__mock.log.filter(l=>l.op==="update").length))===0, await toastTxt(p));
    await p.close(); }

  // ---------- deep links ----------
  { const p=await pg();
    await p.evaluate(()=>window.__mock.otherArchive("deal","d1")); await p.waitForTimeout(700);
    await p.goto(BASE+"#deal/d1"); await p.waitForTimeout(500);
    ok("Corp Dev: a link to a deal in the trash says so, who moved it, with a link to the trash and Restore", /This deal is in the trash/.test(await txt(p,"#drawerRoot")) && /moved to the trash by Corp Dev 1/.test(await txt(p,"#drawerRoot")) && !!(await p.$('#drawerRoot a[href="#trash"]')) && !!(await p.$('#drawerRoot [data-act="trash-restore"]')), await txt(p,"#drawerRoot"));
    await p.click('#drawerRoot [data-act="trash-restore"]'); await p.waitForTimeout(900);
    ok("Restore from there opens the deal", !!(await store(p,"deals","d1")) && await p.isVisible("#dealForm") && (await p.inputValue("#f_codename"))==="Project Harbor");
    await p.close(); }
  { const p=await pg({ceo:true, hash:"#ceo"});
    await p.evaluate(()=>window.__mock.store.profiles.u1.role="corpdev");   // someone else's move, as Corp Dev
    await p.evaluate(()=>window.__mock.otherArchive("deal","d1")); await p.evaluate(()=>window.__mock.store.profiles.u1.role="ceo"); await p.waitForTimeout(700);
    await p.goto(BASE+"#deal/d1"); await p.waitForTimeout(500);
    ok("the CEO: a link to a deal in the trash says \"This deal is no longer in the tracker\", no drawer", /This deal is no longer in the tracker\./.test(await toastTxt(p)) && !(await p.isVisible("#drawerRoot aside")), await toastTxt(p));
    await p.goto(BASE+"#trash"); await p.waitForTimeout(400);
    ok("the CEO: #trash goes to the CEO view; no trash link anywhere; the trash read returns nothing", (await p.evaluate(()=>S.view))==="ceo" && !(await p.$("#trashBtn")) && (await p.evaluate(async()=>(await S.sb.from("archives").select("id")).data.length))===0 && !(await p.evaluate(()=>S.trash)));
    ok("the CEO view leaves the trashed deal out", !/Project Harbor/.test(await txt(p,"#view")));
    await p.close(); }

  // ---------- before 0012 is run ----------
  { const p=await pg({noTrash:true});
    await openDeal(p,"d1");
    ok("without 0012: the button says Delete deal", (await txt(p,'.drawer-f [data-act="del-deal"]'))==="Delete deal");
    await p.click('.drawer-f [data-act="del-deal"]');
    ok("without 0012: the confirmation says it can't be undone until the migration is run, naming the file", /Delete Project Harbor and its notes for good\? This can't be undone until supabase\/migrations\/0012_archive\.sql is run\./.test(await txt(p,".drawer-f")), await txt(p,".drawer-f"));
    await p.click('.drawer-f [data-act="del-deal-no"]');
    // someone saves first: refused before anything is deleted
    await p.evaluate(()=>window.__mock.otherSave("deals","d1",{priority:"High"},{notify:false}));
    await trashIt(p,"deal");
    ok("without 0012: a stale version is refused before the first delete", !!(await store(p,"deals","d1")) && (await nNotes(p,"d1"))===NOTES+6 && /Corp Dev 1 saved this deal after you opened it/.test(await txt(p,".drawer-f")));
    await p.click('.drawer-f [data-act="trash-reopen"]'); await p.waitForTimeout(300);
    // a CEO question the page never loaded (asked while its Realtime socket was down): the owner's orphaned question
    await p.evaluate(()=>window.__mock.otherInsert("notes","late1",{kind:"Question",text:"Asked while you were offline",dealId:"d1",authorId:"u3",authorName:"CEO"},{notify:false}));
    await p.evaluate(()=>window.__mock.log.length=0);
    await trashIt(p,"deal"); await p.waitForTimeout(800);
    const log=await p.evaluate(()=>window.__mock.log.filter(l=>l.op==="delete"));
    const lastNote=log.map(l=>l.table).lastIndexOf("notes"), dealAt=log.findIndex(l=>l.table==="deals");
    ok("without 0012: every note (the CEO question not in memory too: no orphaned question) is deleted first, the deal last", !(await store(p,"deals","d1")) && (await nNotes(p,"d1"))===0 && !(await store(p,"notes","late1")) && dealAt===log.length-1 && lastNote<dealAt, log.map(l=>l.table+":"+(l.ids||[]).length));
    ok("without 0012: the toast says deleted, and no Trash link or trash view", /Deal deleted/.test(await toastTxt(p)) && !(await p.$("#trashBtn")));
    await p.goto(BASE+"#trash"); await p.waitForTimeout(300);
    ok("without 0012: #trash says plainly the trash isn't set up and names the file", /The trash isn't set up yet\. Run supabase\/migrations\/0012_archive\.sql in Supabase\./.test(await txt(p,"#view")), await txt(p,"#view"));
    await p.close(); }
  { // the functions turn out to be missing only at the call (the trash read hadn't come back yet)
    const p=await pg();
    await p.evaluate(()=>{ window.__noTrash=true; S.trash=null; });
    await openDeal(p,"d3"); await trashIt(p,"deal");
    ok("missing functions found at the call: nothing deleted; the confirmation comes back with the delete-for-good wording", !!(await store(p,"deals","d3")) && /for good\? This can't be undone until/.test(await txt(p,".drawer-f")) && /isn't set up yet/.test(await toastTxt(p)), await txt(p,".drawer-f"));
    await p.close(); }
  { // review finding F9: 0012 has just been run and PostgREST's schema cache is a minute behind, so the call says
    // "function not found" (PGRST202) while the trash table is there. Nothing may be deleted for good.
    const p=await pg();
    const pgrst202={code:"PGRST202", details:"Searched for the function public.archive_deal with parameters deal_id, expected_updated_at or with a single unnamed json/jsonb parameter, but no matches were found in the schema cache.", hint:null, message:"Could not find the function public.archive_deal(deal_id, expected_updated_at) in the schema cache"};
    await p.evaluate(e=>{ window.__mock.onRpc=()=>({error:e}); }, pgrst202);
    await openDeal(p,"d3"); await p.evaluate(()=>window.__mock.log.length=0); await trashIt(p,"deal");
    ok("F9: the call says function not found but the trash is there (a stale schema cache): nothing deleted, nothing moved", !!(await store(p,"deals","d3")) && (await p.evaluate(()=>window.__mock.log.filter(l=>l.op==="delete"||l.op==="archive").length))===0);
    ok("F9: it says plainly the trash isn't ready yet and to try again in a minute", /The trash isn't ready yet\. Nothing was moved or deleted\. Try again in a minute\./.test(await toastTxt(p)), await toastTxt(p));
    ok("F9: the page doesn't switch to delete for good: the button still says Move to trash", !(await p.evaluate(()=>S.trash&&S.trash.missing)) && /Move to trash/.test(await txt(p,".drawer-f")) && !/for good/.test(await txt(p,".drawer-f")), await txt(p,".drawer-f"));
    await p.evaluate(()=>{ window.__mock.onRpc=null; });
    await trashIt(p,"deal");
    ok("F9: a minute later (the cache caught up) the same click moves it to the trash", !(await store(p,"deals","d3")) && /moved to the trash/.test(await toastTxt(p)), await toastTxt(p));
    // and Restore, the same way
    const eid=await p.evaluate(()=>S.trash.rows[0].id);
    await p.evaluate(e=>{ window.__mock.onRpc=()=>({error:{...e, message:"Could not find the function public.restore_archive(entry_id) in the schema cache"}}); }, pgrst202);
    await p.evaluate(id=>trashRestore(id), eid); await p.waitForTimeout(300);
    ok("F9: Restore meeting the same stale cache: not taken for a missing trash, says to try again in a minute", !(await p.evaluate(()=>S.trash.missing)) && /The trash isn't ready yet\. Nothing was restored\. Try again in a minute\./.test(await toastTxt(p)) && !(await store(p,"deals","d3")), await toastTxt(p));
    await p.close(); }

  // ---------- the activity clock and banker last contact (the main line's rules) ----------
  for(const role of ["corpdev","ceo"]){
    const p=await pg({ceo:role==="ceo", hash:role==="ceo"?"#ceo":"#deals"});
    const act=()=>p.evaluate(()=>{ const m=actNotesByDeal(D().notes); return D().deals.filter(d=>["d1","d2"].includes(d.id)).map(d=>[d.id, dealActivityAt(d, m.get(d.id)), isInactive(d)]); });
    const before=await act();
    await p.evaluate(()=>{ const ce=window.__mock.store.profiles.u1.role; window.__mock.store.profiles.u1.role="corpdev"; window.__tid=window.__mock.otherArchive("deal","d1"); window.__mock.otherRestore(window.__tid); window.__mock.store.profiles.u1.role=ce; });
    await p.waitForTimeout(1200);
    const after=await act();
    ok(`activity (${role}): moving a deal to the trash and back isn't activity: dealActivityAt and stalled are exactly as before`, JSON.stringify(before)===JSON.stringify(after) && before.length===2, {before, after});
    await p.close(); }
  { const p=await pg({hash:"#bankers"});
    await p.evaluate(()=>window.__mock.log.length=0);
    await p.click('#view tr[data-id="b1"]'); await p.waitForSelector("#bankerForm"); await p.waitForTimeout(100);
    await trashIt(p,"banker");
    ok("archiving a banker writes no deal (actStampWrite sees nothing): only the trash call", (await p.evaluate(()=>window.__mock.log.filter(l=>l.table==="deals"&&l.op!=="select").length))===0 && (await p.evaluate(()=>window.__mock.rpcs.map(r=>r.fn).join()))==="archive_banker");
    await p.close(); }
  { const p=await pg({hash:"#bankers"});
    await p.click('#view tr[data-id="b1"]'); await p.waitForSelector("#bankerForm"); await p.waitForTimeout(100);
    // someone else moves A. Chen to the trash while this page's Realtime is down, so the drawer doesn't know yet
    await p.evaluate(()=>{ window.__mock.rtDown=true; window.__mock.otherArchive("banker","b1"); window.__mock.log.length=0; });
    await p.selectOption("#n_kind","Call"); await p.fill("#n_text","Called about Lumen");
    await p.click('[data-act="add-note"]'); await p.waitForTimeout(400);
    const w=await p.evaluate(()=>window.__mock.log.filter(l=>l.op!=="select"));
    ok("a contact note on a banker just moved to the trash: refused with the trash message, nothing half-saved (no note, no last contact)", /This banker is in the trash, so nothing was added\./.test(await toastTxt(p)) && !w.some(l=>l.table==="bankers" || (l.table==="notes" && l.op!=="select")) && (await p.inputValue("#n_text"))==="Called about Lumen", {toast:await toastTxt(p), w});
    await p.close(); }

  // ---------- a record whose name and target are markup: shown as text everywhere the trash shows them ----------
  { const hostile = seed(); const NAME='<img src=x id="xssName" onerror="window.__xss=1">Project Pine', TARGET='<b id="xssTarget">Pine Mutual</b>';
    hostile.push(["deals","d9",{codename:NAME,target:TARGET,stage:"Screening",type:"Acquisition",createdAt:now-5*DAY,updatedAt:now-DAY}]);
    const p=await pg({seed:hostile});
    await openDeal(p,"d9"); await trashIt(p,"deal");
    ok("markup in a name: the \"moved to the trash\" message shows it as text", (await txt(p,"#toastRoot")).includes(NAME+" moved to the trash") && !(await p.$("#toastRoot #xssName")), await txt(p,"#toastRoot"));
    await p.goto(BASE+"#trash"); await p.waitForTimeout(500);
    const v=await txt(p,"#view");
    ok("markup in a name and a target: the trash view shows both as text, and no element or script from them", v.includes(NAME) && v.includes(TARGET) && !(await p.$("#xssName")) && !(await p.$("#xssTarget")) && !(await p.evaluate(()=>window.__xss)), v.slice(0,300));
    const labels=await p.$$eval('#view [data-act="trash-restore"]', bs=>bs.map(b=>b.getAttribute("aria-label")||""));
    ok("...and the Restore button's label names it as text", labels.some(l=>l.includes(NAME)), labels);
    await p.close(); }

  ok("no page errors", errs.length===0, errs);
  ok("nothing requested outside the page and the stand-ins", stray.length===0, stray);
  await b.close();
  console.log(`${pass} passed, ${fail} failed`); process.exit(fail?1:0);
})().catch(e=>{ console.error(e); console.log(`${pass} passed, ${fail+1} failed`); process.exit(1); });
