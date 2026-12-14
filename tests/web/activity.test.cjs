// The deal activity clock and banker last contact (the owner's brief, item 3). One rule for both logins, every view,
// the board pack and the weekly digest: an opportunity alert, a CEO question and administrative writes don't reset a
// deal's 30-day clock; an edit to the deal, a team note and Corp Dev's answer do. The CEO's page can't read Alert notes
// (0009_alerts.sql; the mock is kinder, so the CEO's pages here load the same rows without them, as the database gives).
// The 30-day boundary in two time zones either side of midnight. Banker last contact moves only for a call, a meeting
// or an email actually sent, never backwards, with a manual date in the editor respected; failed saves of either step;
// two people logging contact at once. Every deal, company, person and address here is made up.
const OUTDIR=require("path").join(__dirname,"../out"); require("fs").mkdirSync(OUTDIR,{recursive:true});
const { chromium } = require("playwright"); const fs=require("fs"), path=require("path"), cp=require("child_process");
const WEB=path.join(__dirname,"../../web"); const MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8"); const BASE="http://localhost:8123/";
const PPTX=fs.readFileSync(path.join(__dirname,"../../node_modules/pptxgenjs/dist/pptxgen.bundle.js"),"utf8");
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };

const NOW=Date.parse("2026-12-11T15:00:00Z"), DAY=86400e3, D40=NOW-40*DAY;
const isoUTC=ms=>new Date(ms).toISOString().slice(0,10);
const PEOPLE=[{name:"Ann Lee",email:"ann.lee@example.test"},{name:"A. Chen",email:"a.chen@example.test"}];
const base={type:"Acquisition",priority:"High",origin:"Proprietary",lead:"A. Chen",nextStep:"Management call",nextStepDate:isoUTC(NOW+20*DAY),ceoSummary:"A short summary.",vision2030:"Quick hit",createdAt:NOW-90*DAY};
const SEED=[
  ["deals","a1",{...base,codename:"Project Lumen",target:"Tarrow Mutual",stage:"LOI",updatedAt:D40}],            // an alert yesterday
  ["deals","a2",{...base,codename:"Project Summit",target:"Northwind Holdings",stage:"Screening",updatedAt:D40}], // an alert, then a call
  ["deals","a3",{...base,codename:"Project Cedar",target:"Cedar Example Ltd",stage:"Diligence",updatedAt:D40}],   // a CEO question only
  ["deals","a4",{...base,codename:"Project Wren",target:"Linden Mutual",stage:"NDA signed",updatedAt:D40}],       // answered
  ["deals","a5",{...base,codename:"Project Heron",target:"Heron Example Inc",stage:"LOI",updatedAt:NOW-2*DAY}],   // edited lately
  ["deals","a6",{...base,codename:"Project Ibis",target:"Ibis Example Co",stage:"On hold",lookAgainDate:isoUTC(NOW-2*DAY),lookAgainWhy:"After their renewal",updatedAt:D40}],
  ["deals","a7",{...base,codename:"Project Kite",target:"Kite Example Inc",stage:"LOI",updatedAt:D40,bankerIds:["b9"]}],   // the update that clears it
  ["deals","a8",{...base,codename:"Project Quill",target:"Calloway Insurance Co",stage:"Screening",updatedAt:D40,ev:40}],
  ["bankers","b1",{name:"Jordan Avery",firm:"Example Partners",email:"jordan@example.test",relationship:"Active",lastContact:"2026-10-01",followUpDate:isoUTC(NOW-3*DAY),followUpNote:"Q1 pipeline"}],
  ["bankers","b2",{name:"Priya Nair",firm:"Sample Advisory",email:"priya@example.test",relationship:"Strong",lastContact:"2026-12-20"}],   // a date ahead of today, typed in
  ["bankers","b3",{name:"Sam Ortiz",firm:"Sample Advisory",email:"sam@example.test",relationship:"Active",lastContact:"2026-10-01"}],
  ["bankers","b9",{name:"Tom Whit",firm:"Illustrative Capital",relationship:"Dormant",lastContact:"2026-01-01"}],
  ["notes","x1",{dealId:"a1",kind:"Alert",text:"New opportunity alert sent to 2 people",to:PEOPLE.map(x=>x.email),count:2,via:"email-app",createdAt:NOW-1*DAY,authorId:"u2"}],
  ["notes","x2",{dealId:"a2",kind:"Alert",text:"New opportunity alert sent to 2 people",to:PEOPLE.map(x=>x.email),count:2,createdAt:NOW-1*DAY,authorId:"u2"}],
  ["notes","x3",{dealId:"a2",kind:"Call",text:"Management call went well.",createdAt:NOW-2*DAY,authorId:"u2"}],
  ["notes","x4",{dealId:"a3",kind:"Question",text:"Where are we on this one?",createdAt:NOW-1*DAY,authorId:"ceo"}],
  ["notes","x5",{dealId:"a4",kind:"Question",text:"Any news?",createdAt:NOW-3*DAY,authorId:"ceo"}],
  ["notes","x6",{dealId:"a4",kind:"Answer",replyTo:"x5",text:"Call booked for Friday.",createdAt:NOW-2*DAY,authorId:"u2"}],
  ["notes","x7",{dealId:"a4",kind:"Question",replyTo:"x5",text:"Thanks. And the price?",createdAt:NOW-1*DAY,authorId:"ceo"}],
  ["settings","alerts",{recipients:PEOPLE}],
];
const asCeo=seed=>seed.filter(([t,id,doc])=>!(t==="notes" && doc.kind==="Alert") && !(t==="settings" && id==="alerts"));   // what RLS gives the CEO
const STALLED_NOW=["a1","a3","a7","a8"];

(async()=>{
  const b=await chromium.launch(); const errs=[], stray=[];
  async function pg(opts={}){
    const ctx=await b.newContext({viewport:opts.vp||{width:1440,height:900}, timezoneId:opts.tz||"Europe/London", acceptDownloads:true});
    const p=await ctx.newPage(); p.on("pageerror",e=>errs.push(String(e)));
    await p.clock.setFixedTime(new Date(opts.now||NOW));
    await ctx.route("**/*",r=>{ const u=r.request().url();
      if(u==="https://cdn.jsdelivr.net/npm/pptxgenjs@4.0.1/dist/pptxgen.bundle.js") return r.fulfill({contentType:"application/javascript",body:PPTX});
      if(u.includes("/functions/v1/")) return r.fulfill({status:404,contentType:"application/json",body:'{"code":"NOT_FOUND"}'});
      if(/supabase\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:MOCK});
      if(/config\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:'window.DEALDESK_CONFIG={supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k"};'});
      if(u.startsWith(BASE)) return r.fulfill({contentType:"text/html",body:fs.readFileSync(WEB+"/index.html","utf8")});
      if(/google\.com\/s2\/favicons/.test(u)) return r.fulfill({status:404,body:""});
      stray.push(u); return r.fulfill({status:404,body:""}); });
    const seed=opts.ceo ? asCeo(opts.seed||SEED) : (opts.seed||SEED);
    await p.addInitScript(s=>{ window.__seed=s; },seed);
    await p.goto(BASE+(opts.hash||"#deals")); await p.waitForTimeout(500);
    if(opts.ceo) await p.evaluate(async()=>{ S.session.role="ceo"; await loadSettings(); location.hash="#ceo"; route(); render(); });
    await p.waitForTimeout(150);
    return p; }
  const txt=(p,sel)=>p.textContent(sel).then(t=>(t||"").replace(/\s+/g," ").trim()).catch(()=>"");
  const doc=(p,t,id)=>p.evaluate(([t,id])=>window.__mock.doc(t,id),[t,id]);
  const stalled=p=>p.evaluate(()=>D().deals.filter(isInactive).map(d=>d.id).sort());
  const docsOf=p=>p.evaluate(()=>Object.entries(window.__mock.store).filter(([t])=>["deals","bankers","notes","settings"].includes(t)).flatMap(([t,rows])=>Object.values(rows).map(r=>[t,r.id,r.doc])));
  // what each login shows of the clock: the stalled set, the CEO tile's count, Tidy up's stalled lines (worked out on the
  // page for both; only Corp Dev sees the panel), the tags in the tables and the Board
  const tidyQuiet=p=>p.evaluate(()=>tdItems().filter(i=>i.key.startsWith("stalled:")).map(i=>({key:i.key, fp:i.fp, plain:i.plain})));
  const attention=p=>p.evaluate(()=>D().deals.filter(needsAttention).map(d=>d.id).sort());
  const tags=(p,hash,sel)=>p.evaluate(async([h,s])=>{ location.hash=h; route(); render(); await new Promise(r=>setTimeout(r,150));
    return [...document.querySelectorAll(s)].filter(r=>r.querySelector(".stall")).map(r=>r.getAttribute("data-id")).sort(); },[hash,sel]);
  const packSummary=async(p,name)=>{ const [dl]=await Promise.all([p.waitForEvent("download",{timeout:30000}), p.evaluate(()=>exportBoardPack())]);
    const file=path.join(OUTDIR,name+".pptx"); await dl.saveAs(file); const dir=path.join(OUTDIR,name+"-x");
    cp.execSync(`rm -rf ${JSON.stringify(dir)} && mkdir -p ${JSON.stringify(dir)} && cd ${JSON.stringify(dir)} && unzip -q ${JSON.stringify(file)}`);
    return (fs.readFileSync(path.join(dir,"ppt/slides/slide2.xml"),"utf8").match(/<a:t>[^<]*<\/a:t>/g)||[]).map(s=>s.replace(/<[^>]*>/g,"")).join("|"); };
  // the digest's own rule (supabase/functions/digest/core.ts), run under Deno on the rows as stored, when Deno is there
  const DENO=process.env.DENO_BIN||"deno"; const hasDeno=cp.spawnSync(DENO,["--version"],{stdio:"ignore"}).status===0;
  function digestStalled(rows, now){
    const f=path.join(OUTDIR,"activity-digest-input.json");
    fs.writeFileSync(f, JSON.stringify({deals:rows.filter(r=>r[0]==="deals").map(r=>({id:r[1],...r[2]})), bankers:[], notes:rows.filter(r=>r[0]==="notes").map(r=>({id:r[1],...r[2]})), now}));
    const core=new URL("file://"+path.join(__dirname,"../../supabase/functions/digest/core.ts")).href;
    const code=`const {buildDigest,actNotesByDeal,dealActivityAt,inactiveAt}=await import(${JSON.stringify(core)}); const x=JSON.parse(await Deno.readTextFile(${JSON.stringify(f)}));
      const m=actNotesByDeal(x.notes); const ids=x.deals.filter(d=>["Screening","NDA signed","LOI","IOI","Diligence"].includes(d.stage) && inactiveAt(d, dealActivityAt(d,m.get(d.id)??0),x.now)).map(d=>d.id).sort();
      console.log(JSON.stringify({ids, n:buildDigest({...x, history:[]}).counts.stalled}));`;
    const r=cp.spawnSync(DENO,["eval",code],{encoding:"utf8"}); if(r.status!==0) throw new Error(r.stderr);
    return JSON.parse(r.stdout.trim()); }

  // ---- 1. The owner's acceptance test: the same answer for Corp Dev, the CEO and the digest
  let p=await pg(), c=await pg({ceo:true});
  ok("CEO page: no Alert notes in memory (as the database gives it)", await c.evaluate(()=>!D().notes.some(n=>n.kind==="Alert")) && await p.evaluate(()=>D().notes.filter(n=>n.kind==="Alert").length===2));
  const sp=await stalled(p), sc=await stalled(c);
  ok("an alert yesterday on a deal last updated 40 days ago: still stalled (Lumen), for Corp Dev", sp.includes("a1"), sp);
  ok("and for the CEO", sc.includes("a1"), sc);
  ok("a call after the alert clears it (Summit); a CEO question doesn't (Cedar); Corp Dev's answer does (Wren); a recent edit does (Heron)", !sp.includes("a2") && sp.includes("a3") && !sp.includes("a4") && !sp.includes("a5"), sp);
  ok("the same stalled set for both logins", JSON.stringify(sp)===JSON.stringify(STALLED_NOW) && JSON.stringify(sc)===JSON.stringify(STALLED_NOW), {sp,sc});
  ok("Needs attention: the same deals for both logins", JSON.stringify(await attention(p))===JSON.stringify(await attention(c)));
  ok("the CEO's tile: 4 inactive (and 1 open question)", /4 inactive/.test(await txt(c,'[data-act="ceo-drill"][data-v="attention"]')), await txt(c,'[data-act="ceo-drill"][data-v="attention"]'));
  const tp=await tidyQuiet(p), tc=await tidyQuiet(c);
  ok("Tidy up: the same stalled lines and fingerprints worked out on both logins' pages", JSON.stringify(tp)===JSON.stringify(tc) && tp.length===4, {tp,tc});
  ok("Tidy up's line says what the clock counts: \"no deal updates or team notes in 40 days\"", tp.some(i=>i.plain==="Project Lumen: no deal updates or team notes in 40 days"), tp);
  ok("Tidy up's fingerprint is the clock itself (tdQuietAt = lastActivity), which an Alert note can't move", await p.evaluate(()=>tdQuietAt(S.deals.find(d=>d.id==="a1"))===lastActivity(S.deals.find(d=>d.id==="a1")) && lastActivity(S.deals.find(d=>d.id==="a1"))===S.deals.find(d=>d.id==="a1").updatedAt));
  const tagP=await tags(p,"#deals","#view tr[data-id]"), tagC=await tags(c,"#ceo","#ceoDeals tr[data-id]");
  ok("the Inactive tag: the same deals on the Deals table and the CEO's deal summaries", JSON.stringify(tagP)===JSON.stringify(STALLED_NOW) && JSON.stringify(tagC)===JSON.stringify(STALLED_NOW), {tagP,tagC});
  const boardP=await tags(p,"#deals/board","#view [data-id].bdcard, #view .bdcard[data-id]");
  ok("the Board: the same tags on the cards", JSON.stringify(boardP)===JSON.stringify(STALLED_NOW), boardP);
  ok("the tag's tooltip is true under the rule", await p.evaluate(()=>{ location.hash="#deals"; route(); render(); const t=document.querySelector('#view [data-id="a1"] .stall'); return t&&t.getAttribute("title"); })==="No deal updates or team notes in 40 days");
  const packP=await packSummary(p,"activity-pack-corpdev"), packC=await packSummary(c,"activity-pack-ceo");
  ok("the board pack's summary slide: the same inactive line for both logins", packP.includes("4 inactive (no real activity in 30 days, or set by hand)") && !/stalled/i.test(packP) && packP.includes("Project Lumen") && packP===packC, {packP,packC});
  if(hasDeno){ const rows=await docsOf(p), dg=digestStalled(rows, NOW), dgC=digestStalled(asCeo(rows), NOW);
    ok("the digest: the same stalled deals from the rows as stored, with and without Alert notes", JSON.stringify(dg.ids)===JSON.stringify(STALLED_NOW) && dg.n===4 && JSON.stringify(dgC.ids)===JSON.stringify(STALLED_NOW), {dg,dgC}); }
  else console.log("NOTE: Deno not found (set DENO_BIN); the digest comparison is covered by tests/functions/digest_test.ts only");
  const ceoHtml=await c.evaluate(()=>document.getElementById("view").innerHTML+document.getElementById("drawerRoot").innerHTML);
  ok("nothing about alert recipients or delivery reaches the CEO's page", !ceoHtml.includes("example.test") && !/alert/i.test(ceoHtml) && await c.evaluate(()=>!(S.settings&&S.settings.alerts)), ceoHtml.match(/.{60}(example\.test|alert).{30}/i));

  // ---- 2. Writes to a deal: which reset the clock
  await p.evaluate(()=>{ location.hash="#deals"; route(); render(); });
  // a substantive update clears it
  await p.evaluate(()=>goRecord("deal","a7","edit")); await p.waitForSelector("#dealForm"); await p.waitForTimeout(120);
  await p.fill("#f_nextStep","Send the LOI draft"); await p.click('.drawer-f button[data-act="save-deal"]'); await p.waitForTimeout(300);
  let k=await doc(p,"deals","a7");
  ok("an edit to the deal clears it: Kite not stalled; stored with updatedAt now and no activityAt", !(await stalled(p)).includes("a7") && k.updatedAt===NOW && !("activityAt" in k), k);
  // an opportunity alert marked as sent writes a note only
  await p.evaluate(()=>{ S.drawer=null; renderDrawer(); goRecord("deal","a8","view"); }); await p.waitForTimeout(150);
  await p.click('#alertBox button[data-act="alert-open"]'); await p.waitForSelector("#alSteps"); await p.waitForTimeout(400);
  const q0=JSON.stringify(await doc(p,"deals","a8"));
  await p.click('button[data-act="alert-all"]').catch(()=>{}); await p.click("#alMark"); await p.waitForTimeout(400);
  ok("Mark as sent: an Alert note is recorded, the deal isn't written, and Quill stays stalled", await p.evaluate(()=>S.notes.some(n=>n.dealId==="a8"&&n.kind==="Alert")) && JSON.stringify(await doc(p,"deals","a8"))===q0 && (await stalled(p)).includes("a8"));
  await p.evaluate(()=>{ S.drawer=null; renderDrawer(); });
  // Later on Look again: bookkeeping
  await p.evaluate(()=>{ location.hash="#deals"; route(); render(); }); await p.waitForTimeout(100);
  await p.click('#fuDeals [data-act="fu-later"][data-id="a6"]'); await p.waitForTimeout(300);
  k=await doc(p,"deals","a6");
  ok("Later on Look again: the date moves and updatedAt with it, the activity time stays 40 days back", k.lookAgainDate!==isoUTC(NOW-2*DAY) && k.updatedAt===NOW && k.activityAt===D40 && await p.evaluate(()=>lastActivity(S.deals.find(d=>d.id==="a6")))===D40, k);
  // ... and moved back to an active stage later, that move is activity (a minute later: every write from here on is at T2)
  const T2=NOW+60e3; await p.clock.setFixedTime(new Date(T2));
  await p.evaluate(()=>goRecord("deal","a6","edit")); await p.waitForSelector("#dealForm"); await p.waitForTimeout(120);
  await p.selectOption("#f_stage","Screening"); await p.click('.drawer-f button[data-act="save-deal"]'); await p.waitForTimeout(300);
  k=await doc(p,"deals","a6");
  ok("reopened in the editor: a genuine edit, activityAt dropped", k.stage==="Screening" && !("activityAt" in k) && !(await stalled(p)).includes("a6"), k);
  // bankers linked by an import, and a deleted banker taken off a deal: bookkeeping
  await p.evaluate(async()=>{ const meta={updatedAt:Date.now(), updatedBy:S.meId, updatedByName:"Corp Dev 2"}; await casWrite("deals","a8",row=>({doc:{...row.doc, bankerIds:["b3"], ...meta}, quiet:true})); });
  k=await doc(p,"deals","a8");
  ok("bankers linked by an import: updatedAt moves, the clock doesn't (Quill still stalled)", k.updatedAt===T2 && k.activityAt===D40 && (await stalled(p)).includes("a8"), k);
  await p.evaluate(async()=>{ openEditor("banker","b9"); await deleteBanker("b9"); }); await p.waitForTimeout(200);
  k=await doc(p,"deals","a7");
  ok("a banker moved to the trash (0012) stays linked to the deal, which isn't written at all: not activity (its stored times unchanged)", JSON.stringify(k.bankerIds||[])==='["b9"]' && k.updatedAt===NOW && !("activityAt" in k) && !(await doc(p,"bankers","b9")), k);
  // a board move is activity; Undo gives the old clock back
  await p.evaluate(()=>{ location.hash="#deals/board"; route(); render(); }); await p.waitForTimeout(150);
  await p.evaluate(()=>bdMove("a1","Diligence","menu")); await p.waitForTimeout(300);
  k=await doc(p,"deals","a1");
  ok("a board move is activity: Lumen not stalled", k.stage==="Diligence" && !("activityAt" in k) && !(await stalled(p)).includes("a1"), k);
  await p.click('#toastRoot [data-act="bd-undo"]'); await p.waitForTimeout(300);
  k=await doc(p,"deals","a1");
  ok("Undo: back at LOI and stalled again, its activity time given back", k.stage==="LOI" && k.activityAt===D40 && (await stalled(p)).includes("a1"), k);
  // the history drawer never shows the bookkeeping field
  ok("history in words leaves activityAt out", await p.evaluate(()=>changeLines("deal",{op:"update",changes:{activityAt:{from:1,to:2},lookAgainDate:{from:"2026-12-09",to:"2027-03-11"}}}).length===1 && changeLines("deal",{op:"update",changes:{activityAt:{from:1,to:2}}}).length===0));
  // the rule for each field, as casWrite applies it
  const fields=await p.evaluate(()=>{ const out={}; const T=1e12, before={codename:"Project Lumen",stage:"LOI",updatedAt:T-5,activityAt:T-9};
    for(const [k,v] of [["codename","Project Lumen 2"],["nextStep","x"],["nextStepDate","2027-01-01"],["ev",5],["stage","Diligence"],["bankerIds",["b1"]],["teamIds",["u1"]],["links",[{url:"https://example.test/a"}]],["workstreams",[{id:"w",name:"Legal"}]],["datesDone",["ndaDate"]],["otherDates",[{id:"o",date:"2027-01-01",label:"Board"}]],["outcomeNote","x"],["ceoSummary","x"],["website","https://example.test/"],["lookAgainDate","2027-01-01"],["lookAgainWhy","x"],["introducedBy","b1"],["archivedAt",T],["someNewBookkeeping",1]]){
      const r={doc:{...before,[k]:v,updatedAt:T}}; actStampWrite(before,r); out[k]=r.doc.activityAt===undefined ? "activity" : r.doc.activityAt===T-9 ? "not" : "?"+r.doc.activityAt; }
    const r={doc:{...before,nextStep:"y"}}; actStampWrite(before,r); out["(no updatedAt stamp)"]=r.doc.activityAt===T-9?"not":"?";
    return out; });
  const want={codename:"activity",nextStep:"activity",nextStepDate:"activity",ev:"activity",stage:"activity",bankerIds:"activity",teamIds:"activity",links:"activity",workstreams:"activity",datesDone:"activity",otherDates:"activity",outcomeNote:"activity",ceoSummary:"activity",website:"activity",lookAgainDate:"not",lookAgainWhy:"not",introducedBy:"not",archivedAt:"not",someNewBookkeeping:"not","(no updatedAt stamp)":"not"};
  ok("each field: activity or not, as classified", JSON.stringify(fields)===JSON.stringify(want), fields);

  // ---- 3. The same tracker after those writes, as the CEO's page loads it
  const after=await docsOf(p);
  const c2=await pg({ceo:true, seed:after});
  ok("after the writes: the same stalled set for the CEO's page", JSON.stringify(await stalled(c2))===JSON.stringify(await stalled(p)), {ceo:await stalled(c2), corp:await stalled(p)});
  if(hasDeno){ const dg=digestStalled(after, NOW); ok("and for the digest", JSON.stringify(dg.ids)===JSON.stringify(await stalled(p)), dg); }
  await c2.context().close(); await c.context().close();

  // ---- 4. The 30-day boundary: 29, 30 and 31 days, in two time zones, either side of their midnight
  const edge=at=>[["deals","e29",{codename:"E29",stage:"LOI",updatedAt:at-29*DAY}],["deals","e30",{codename:"E30",stage:"LOI",updatedAt:at-30*DAY}],["deals","e31",{codename:"E31",stage:"LOI",updatedAt:at-31*DAY}],
    ["deals","eu",{codename:"Under",stage:"LOI",updatedAt:at-30*DAY+60e3}],["deals","en",{codename:"Note",stage:"LOI",updatedAt:at-31*DAY}],["notes","en1",{dealId:"en",kind:"Update",text:"x",createdAt:at-30*DAY+60e3}],
    ["deals","ea",{codename:"Alert",stage:"LOI",updatedAt:at-31*DAY}],["notes","ea1",{dealId:"ea",kind:"Alert",text:"x",createdAt:at-60e3}]];
  for(const [tz, mids] of [["America/New_York",["2026-12-11T04:59:00Z","2026-12-11T05:01:00Z"]],["Asia/Tokyo",["2026-12-11T14:59:00Z","2026-12-11T15:01:00Z"]]]){
    for(const m of mids){ const at=Date.parse(m), seed=edge(at);
      const e=await pg({tz, now:at, seed, hash:"#deals"}), ec=await pg({tz, now:at, seed, hash:"#deals", ceo:true});
      const s1=await stalled(e), s2=await stalled(ec), want=["e30","e31","ea"];
      const local=await e.evaluate(()=>new Date().toLocaleString("en-GB",{timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone}));
      ok(`boundary ${tz} ${local}: 29 days and 30 days less a minute not stalled; 30, 31 and an alert-only deal stalled; both logins`, JSON.stringify(s1)===JSON.stringify(want) && JSON.stringify(s2)===JSON.stringify(want), {s1,s2});
      if(hasDeno){ const dg=digestStalled(seed, at); ok(`boundary ${tz} ${m}: the digest agrees`, JSON.stringify(dg.ids)===JSON.stringify(want), dg); }
      await e.context().close(); await ec.context().close(); }
  }

  // ---- 5. Banker last contact: note kinds
  const T=await p.evaluate(()=>TODAY());
  const editBanker=async(p,id)=>{ await p.evaluate(()=>{ S.drawer=null; renderDrawer(); }); await p.evaluate(i=>goRecord("banker",i,"edit"),id); await p.waitForSelector("#bankerForm"); await p.waitForTimeout(120); };
  const resetB3=async p=>{ await p.evaluate(()=>window.__mock.otherSave("bankers","b3",{lastContact:"2026-10-01"},{notify:true})); await p.waitForFunction(()=>S.bankers.find(x=>x.id==="b3").lastContact==="2026-10-01"); await editBanker(p,"b3"); };
  const logNote=async(p,kind,text)=>{ await p.selectOption("#n_kind",kind); await p.fill("#n_text",text); await p.click('#bankerForm button[data-act="add-note"]'); await p.waitForTimeout(300); };
  await p.evaluate(()=>{ location.hash="#bankers"; route(); render(); });
  await editBanker(p,"b1");
  ok("the banker form offers the page's note kinds", JSON.stringify(await p.$$eval("#n_kind option",o=>o.map(x=>x.textContent)))===JSON.stringify(["Update","Call","Email","Meeting","Diligence","Board / IC","Decision"]));
  for(const kind of ["Update","Diligence","Board / IC","Decision"]){
    await logNote(p,kind,`${kind} note, internal`);
    ok(`a ${kind} note on a banker: saved, last contact unchanged, no follow-up offer`, (await doc(p,"bankers","b1")).lastContact==="2026-10-01" && await p.evaluate(k=>S.notes.some(n=>n.bankerId==="b1"&&n.kind===k),kind) && !(await p.isVisible("#fuOffer")) && (await p.inputValue("#b_lastContact"))==="2026-10-01");
  }
  await logNote(p,"Call","Called about Q1.");
  ok("a call: last contact today, in the form too, and the due follow-up offered", (await doc(p,"bankers","b1")).lastContact===T && (await p.inputValue("#b_lastContact"))===T && await p.isVisible("#fuOffer"));
  for(const kind of ["Meeting","Email"]){
    await resetB3(p);
    await logNote(p,kind,`${kind} with Sam.`);
    ok(`a ${kind.toLowerCase()} note: last contact today`, (await doc(p,"bankers","b3")).lastContact===T);
  }
  // a stored date later than today (typed in, or a colleague a time zone ahead) is never moved back
  await editBanker(p,"b2"); await logNote(p,"Call","Quick call.");
  ok("a call when the stored date is later: it stays (2026-12-20)", (await doc(p,"bankers","b2")).lastContact==="2026-12-20" && (await p.inputValue("#b_lastContact"))==="2026-12-20");
  // a manual date in the editor is a deliberate correction: any date, earlier included
  await p.fill("#b_lastContact","2026-11-02"); await p.click('.drawer-f button[data-act="save-banker"]'); await p.waitForTimeout(300);
  ok("a typed date saves as typed, even an earlier one", (await doc(p,"bankers","b2")).lastContact==="2026-11-02");

  // ---- 6. Two people logging contact at once (the other's save lands between my read and my write)
  for(const [theirs, want, what] of [["2026-12-12", "2026-12-12", "a colleague a time zone ahead logs tomorrow's date"], ["2026-12-05", T, "a colleague logs an earlier date"]]){
    await resetB3(p);
    await p.evaluate(d=>{ window.__mock.bumpBeforeNextUpdate={table:"bankers", id:"b3", patch:{lastContact:d}}; }, theirs);
    await logNote(p,"Call","Call at the same moment.");
    const st=await doc(p,"bankers","b3");
    ok(`at the same moment, ${what}: the newest date wins (${want})`, st.lastContact===want && (await p.inputValue("#b_lastContact"))===want, st);
  }

  // ---- 7. Failed saves
  await resetB3(p);
  let n0=await p.evaluate(()=>Object.keys(window.__mock.store.notes).length);
  await p.evaluate(()=>{ window.__mock.onWrite=i=>i.table==="notes" ? {error:{message:"Failed to fetch"}} : null; });
  await logNote(p,"Call","This one won't save.");
  ok("the note fails: nothing written, last contact unchanged, told plainly, the text kept", (await p.evaluate(()=>Object.keys(window.__mock.store.notes).length))===n0 && (await doc(p,"bankers","b3")).lastContact==="2026-10-01"
    && (await txt(p,"#toastRoot")).includes("Couldn't save: Failed to fetch") && (await p.inputValue("#n_text"))==="This one won't save.", await txt(p,"#toastRoot"));
  await p.evaluate(()=>{ window.__mock.onWrite=i=>i.table==="bankers" ? {error:{message:"Failed to fetch"}} : null; });
  await logNote(p,"Call","The note saves, the date doesn't.");
  await p.evaluate(()=>{ window.__mock.onWrite=null; });
  ok("the date fails after the note saved: the note is kept, the user is told, the form holds the date unsaved", (await p.evaluate(()=>Object.keys(window.__mock.store.notes).length))===n0+1 && (await doc(p,"bankers","b3")).lastContact==="2026-10-01"
    && /Note added, but Last contact wasn't updated: Failed to fetch\. Save the banker to keep/.test(await txt(p,"#toastRoot")) && (await p.inputValue("#b_lastContact"))===T, await txt(p,"#toastRoot"));
  await p.click('.drawer-f button[data-act="save-banker"]'); await p.waitForTimeout(300);
  ok("Save keeps it", (await doc(p,"bankers","b3")).lastContact===T, {doc:await doc(p,"bankers","b3"), toast:await txt(p,"#toastRoot"), open:await p.isVisible("#bankerForm")});

  // ---- 8. Open in email app: a draft isn't contact; Log as sent is
  await resetB3(p);
  n0=await p.evaluate(()=>Object.keys(window.__mock.store.notes).length);
  await p.fill("#m_subject","Q1 pipeline"); await p.fill("#m_body","Hi Sam, a quick note."); await p.click('button[data-act="mail-send"]'); await p.waitForTimeout(250);
  ok("Open in email app: the draft opens, nothing is logged, last contact unchanged, asked to log it once sent", (await p.evaluate(()=>S.lastMailto||"")).startsWith("mailto:sam@example.test") && (await p.evaluate(()=>Object.keys(window.__mock.store.notes).length))===n0
    && (await doc(p,"bankers","b3")).lastContact==="2026-10-01" && await p.isVisible('#mailSent button[data-act="mail-sent"]') && await p.evaluate(()=>document.activeElement.getAttribute("data-act"))==="mail-sent");
  await p.click('#mailSent button[data-act="mail-notsent"]'); await p.waitForTimeout(150);
  ok("Not sent: nothing logged, the draft kept in the boxes", !(await p.$("#mailSent")) && (await p.evaluate(()=>Object.keys(window.__mock.store.notes).length))===n0 && (await p.inputValue("#m_subject"))==="Q1 pipeline");
  await p.click('button[data-act="mail-send"]'); await p.waitForTimeout(200); await p.click('#mailSent button[data-act="mail-sent"]'); await p.waitForTimeout(300);
  const em=await p.evaluate(()=>S.notes.find(n=>n.bankerId==="b3"&&n.text.startsWith("Emailed: Q1 pipeline")));
  ok("Log as sent: an Email note, last contact today, the boxes cleared", !!em && em.kind==="Email" && (await doc(p,"bankers","b3")).lastContact===T && (await p.inputValue("#m_subject"))==="" && !(await p.$("#mailSent")), em);
  await p.screenshot({path:path.join(OUTDIR,"activity-banker.png")});

  // ---- 9. Notes on a deal never touch a banker; What's new says so; phone width
  const b9=JSON.stringify(await doc(p,"bankers","b2"));
  await p.evaluate(()=>{ S.drawer=null; renderDrawer(); goRecord("deal","a5","edit"); }); await p.waitForSelector("#dealForm"); await p.waitForTimeout(120);
  await p.selectOption("#n_kind","Call"); await p.fill("#n_text","Call with the seller."); await p.click('#dealForm button[data-act="add-note"]').catch(async()=>{ await p.click('button[data-act="add-note"]'); }); await p.waitForTimeout(300);
  ok("a call note on a deal: saved, no banker written", await p.evaluate(()=>S.notes.some(n=>n.dealId==="a5"&&n.kind==="Call")) && JSON.stringify(await doc(p,"bankers","b2"))===b9);
  ok("What's new: entries for both logins, worded plainly", await p.evaluate(()=>WHATS_NEW.filter(e=>/Inactive means no real activity|Last contact follows real contact/.test(e.title)).map(e=>e.roles.join("+")).join())==="corpdev,ceo,corpdev" && await p.evaluate(()=>!wnCheck(WHATS_NEW).length));
  const ph=await pg({vp:{width:390,height:800}, hash:"#bankers"}); await ph.evaluate(()=>goRecord("banker","b3","edit")); await ph.waitForSelector("#bankerForm");
  await ph.fill("#m_subject","Hello"); await ph.click('button[data-act="mail-send"]'); await ph.waitForTimeout(200);
  ok("phone: the Log as sent question fits, no sideways scroll", await ph.isVisible("#mailSent") && await ph.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  await ph.screenshot({path:path.join(OUTDIR,"activity-mailsent-390.png")});

  ok("no page errors", errs.length===0, errs);
  ok("no requests outside the page", stray.length===0, stray);
  console.log(`${pass} passed, ${fail} failed`); await b.close(); process.exit(fail?1:0);
})().catch(e=>{ console.error(e); console.log(`${pass} passed, ${fail+1} failed`); process.exit(1); });
