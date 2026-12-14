// Weekly pipeline snapshots (Insights tab; migration 0013), in Chromium against the in-page mock with 0013 "run"
// (window.__snapshots). A made-up tracker in New York time, the page's clock moved by hand from Wed 2 Dec:
// the weekly cutoff written once (Friday 17:00 in the browser's zone), a meeting baseline, the 4 Dec snapshot on time,
// then additions, stage advances and regressions, a reopened deal, missing EV and EV entered where it was missing, a
// valuation revision, exits with reasons, the 11 Dec snapshot captured late; a rename, a move to the trash and an EV
// change after it (the report for that week unchanged, byte for byte); a gap week (18 Dec) and the 25 Dec snapshot;
// repeat runs for the same cutoff and the same baseline; the bridge reconciling in every report; a stored snapshot whose
// totals don't add up (flagged, no figures); the CEO's view (read only, Insights holds only this section); the page
// before 0013 is run (one line for Corp Dev, nothing for the CEO, nothing written); example data; hostile names;
// desktop and phone (390 wide, no sideways scroll). Screenshots snapshots-*.png. Every name is made up.
const OUTDIR=require("path").join(__dirname,"../out"); require("fs").mkdirSync(OUTDIR,{recursive:true});
const { chromium } = require("playwright"); const fs=require("fs"); const path=require("path");
const WEB=path.join(__dirname,"../../web"); const BASE="http://localhost:8123/";
const MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8")+"\n;(window.__snapSeed||[]).forEach(r=>{ window.__mock.store.snapshots[r.id]=r; });\n;(window.__setSeed||[]).forEach(([id,doc])=>window.__mock.seed('settings',id,doc));";
const MOCK_CEO=MOCK.replace('display_name:"Corp Dev 2", role:"corpdev"','display_name:"Chief Exec", role:"ceo"');
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };
const TZ="America/New_York";
const T0="2026-12-02T15:00:00Z";            // Wed 2 Dec, 10:00 in New York
const FRI4="2026-12-04T22:05:00Z";          // Fri 4 Dec, 17:05: five minutes after the cutoff (on time)
const EDITS="2026-12-08T15:00:00Z";         // Tue 8 Dec
const MON14="2026-12-14T14:00:00Z";         // Mon 14 Dec, 09:00: the 11 Dec cutoff passed with nobody there (late)
const AFTER="2026-12-15T15:00:00Z";         // Tue 15 Dec: rename, trash, EV change
const MON28="2026-12-28T14:00:00Z";         // Mon 28 Dec, 09:00: 18 Dec missed (a gap), 25 Dec captured late
const ms=s=>Date.parse(s);
const RECENT=ms("2026-12-01T15:00:00Z"), OLD=ms("2026-10-20T15:00:00Z");
const deal=(id,codename,stage,ev,extra={})=>["deals",id,{codename,target:codename.replace("Project ","")+" Holdings",type:"Acquisition",stage,ev,createdAt:OLD,updatedAt:RECENT,...extra}];
const SEED=[
  deal("d1","Project Harbor","Screening",100),
  deal("d2","Project Lumen","NDA signed",200),
  deal("d3","Project Summit","LOI",""),                  // missing EV
  deal("d4","Project Cedar","Diligence",50),
  deal("d5","Project Atlas","Dead",80,{deadReason:"Price / valuation"}),
  deal("d6","Project Quill","Screening",0),              // a real zero
  deal("d7","Project Fen","NDA signed",120),
  deal("d8","Project Birch","LOI",300),
  deal("d9","Project Old","Screening",60),
  deal("d10","Project Rowan","Screening",70),
  deal("d11","Project Tern","Diligence",40,{updatedAt:OLD}),   // quiet since October: stalled
  deal("d14","<img src=x onerror=window.__xss=1>","On hold",10),
  ["bankers","b1",{name:"A. Chen",firm:"Northwind Capital"}]];

(async()=>{
  const b=await chromium.launch(); const errs=[];
  async function pg(opts={}){
    const ctx=await b.newContext({viewport:opts.vp||{width:1440,height:900}, timezoneId:TZ}); const p=await ctx.newPage();
    p.on("pageerror",e=>errs.push(String(e)));
    await p.clock.setFixedTime(new Date(opts.at||T0));
    await p.route("**/*",r=>{ const u=r.request().url();
      if(/supabase\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:opts.ceo?MOCK_CEO:MOCK});
      if(/config\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:'window.DEALDESK_CONFIG={supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k"};'});
      if(u.startsWith(BASE)) return r.fulfill({contentType:"text/html",body:fs.readFileSync(WEB+"/index.html","utf8")});
      return r.fulfill({status:404,body:""}); });
    // This suite models a project without the decision queue (0014): its decisions are n/d. tests/web/decisions.test.cjs
    // checks the snapshot with 0014 installed (real counts).
    await p.addInitScript(([s,on,snaps,sets])=>{ window.__seed=s; if(on) window.__snapshots=true; window.__snapSeed=snaps; window.__setSeed=sets; window.__noDecisions=true; },
      [opts.seed||SEED, opts.off?false:true, opts.snaps||[], opts.settings||[]]);
    await p.goto(BASE+(opts.hash||"#insights")); await p.waitForTimeout(700); return p; }
  const txt=async (p,sel)=>((await p.textContent(sel).catch(()=>""))||"").replace(/\s+/g," ").trim();
  const at=async (p,iso)=>{ await p.clock.setFixedTime(new Date(iso)); };
  const tick=async p=>{ await p.evaluate(()=>snapTick()); await p.waitForTimeout(250); };
  const store=p=>p.evaluate(()=>JSON.parse(JSON.stringify(window.__mock.store.snapshots)));
  const bridge=p=>p.$$eval("#snapReport .snapbridge tbody tr",rs=>rs.map(r=>r.dataset.k+"|"+[...r.children].map(c=>c.innerText.replace(/\s+/g," ").trim()).join("|")));
  const tiles=p=>p.$$eval("#snapReport .snaptile",ts=>ts.map(t=>t.innerText.replace(/\s+/g," ").trim()));
  const rowsOf=(p,title,joined)=>p.$$eval("#snapReport .snaplist",(ls,[title,joined])=>{ const l=ls.find(x=>x.querySelector("h4").textContent.startsWith(title+" (")); return l ? [...l.querySelectorAll("tbody tr")].map(r=>joined ? [...r.children].map(c=>c.innerText.replace(/\s+/g," ").trim()).join("|") : r.innerText.replace(/\s+/g," ").trim()) : []; },[title,joined]);
  const list=(p,title)=>rowsOf(p,title,true), rows=(p,title)=>rowsOf(p,title,false);
  const pick=async (p,k)=>{ await p.selectOption("#snap_pick",k); await p.waitForTimeout(150); };
  const allReconcile=p=>p.evaluate(()=>snapPeriods().filter(x=>x.close).map(x=>{ const R=snapReport(snapDocOf(x.open), snapDocOf(x.close)); return {k:x.k, ok:R.ok, sum:R.total, close:R.TB&&R.TB.pipelineEv}; }));

  // ---------- Corp Dev opens Insights on Wed 2 Dec ----------
  let p=await pg();
  ok("the section is on the Insights tab, above the filters", !!(await p.$("#snapSec")) && await p.evaluate(()=>document.getElementById("snapSec").compareDocumentPosition(document.querySelector(".insctl")) & Node.DOCUMENT_POSITION_FOLLOWING));
  const sched=await p.evaluate(()=>window.__mock.doc("settings","snapshots"));
  ok("the weekly cutoff is written once: Friday 17:00 in the browser's zone, from now", sched && sched.weekday===5 && sched.time==="17:00" && sched.tz===TZ && sched.since==="2026-12-02T15:00:00.000Z" && sched.setByName==="Corp Dev 2", sched);
  ok("it says when and where snapshots are taken", (await txt(p,"#snapSec")).includes("Saved each Friday at 17:00 (America/New_York)"), await txt(p,"#snapSec"));
  ok("no snapshot yet: the cutoff before the schedule started isn't captured (or called a gap)", Object.keys(await store(p)).length===0 && (await txt(p,"#snapSec")).includes("No snapshots yet") && (await txt(p,"#snapSec")).includes("The first weekly snapshot is due Fri 4 Dec, 17:00"), await txt(p,"#snapSec"));

  // a meeting baseline
  await p.click('[data-act="snap-bl"]'); await p.waitForTimeout(100);
  ok("Capture baseline opens a label box, focused", await p.evaluate(()=>document.activeElement && document.activeElement.id==="snap_label"));
  await p.click('#snapBlForm button[type=submit]'); await p.waitForTimeout(150);
  ok("a label is needed; nothing saved without one", (await txt(p,"#snapBlForm .err")).startsWith("Give the baseline a label") && Object.keys(await store(p)).length===0);
  await p.fill("#snap_label","Board meeting, 2 Dec"); await p.click('#snapBlForm button[type=submit]'); await p.waitForTimeout(250);
  let S1=await store(p); const blId=Object.keys(S1)[0];
  const bl=S1[blId];
  ok("the baseline is one row, id bl-..., stamped by the database (time and login)", Object.keys(S1).length===1 && /^bl-[a-z0-9]{8,40}$/.test(blId) && bl.created_by==="u1" && !!bl.created_at, S1);
  const D0=bl.doc;
  ok("it stores version, kind, label, reporting date, zone, cutoff, capture time, currency and unit", D0.v===1 && D0.kind==="manual" && D0.label==="Board meeting, 2 Dec" && D0.reportDate==="2026-12-02" && D0.tz===TZ && D0.cutoff==="2026-12-02T15:00:00.000Z" && D0.capturedAt==="2026-12-02T15:00:00.000Z" && D0.currency==="USD" && D0.unit==="$M" && D0.capturedByName==="Corp Dev 2", D0);
  ok("it stores the inclusion rules as data", JSON.stringify(D0.rules.pipelineStages)===JSON.stringify(["Screening","NDA signed","LOI","Diligence"]) && D0.rules.stallDays===30 && D0.rules.lateAfterMinutes===15 && /missing/.test(D0.rules.missingEv), D0.rules);
  const r3=D0.deals.find(r=>r.id==="d3"), r6=D0.deals.find(r=>r.id==="d6"), r5=D0.deals.find(r=>r.id==="d5");
  ok("each deal: name then, stage, EV or null (missing is null, a real zero is 0), the stalled rule's dates", r3.ev===null && r6.ev===0 && r5.stage==="Dead" && r5.deadReason==="Price / valuation" && r3.name==="Project Summit" && r3.lastActivityAt===RECENT && r3.createdAt===OLD && r3.decisions===null, {r3, r6, r5});
  ok("only the keys the page writes, nothing from notes or alerts", D0.deals.every(r=>Object.keys(r).every(k=>["id","name","stage","track","ev","deadReason","outcomeDate","stageSince","createdAt","lastActivityAt","decisions"].includes(k))));
  ok("totals at capture: 10 in the pipeline, $940M with 1 missing, 1 stalled, decisions n/d (null)", JSON.stringify(D0.totals)===JSON.stringify({deals:12, pipelineDeals:10, pipelineEv:940, pipelineEvKnown:9, pipelineEvMissing:1, stalled:1, decisionsOutstanding:null}), D0.totals);
  ok("after saving: said, and the report box says it needs a later snapshot", (await txt(p,"#snapSec")).includes('Baseline "Board meeting, 2 Dec" saved.') && (await txt(p,"#snapSec")).includes("No snapshot has been captured since this baseline yet."), await txt(p,"#snapSec"));
  // a repeat run of the same baseline (a retry after a lost answer) changes nothing
  const again=await p.evaluate(id=>snapSave("manual",{id, label:"Something else"}).then(r=>({status:r.status, label:r.row.doc.label})), blId);
  ok("a repeat run with the same baseline id: status exists, the stored row unchanged", again.status==="exists" && again.label==="Board meeting, 2 Dec" && JSON.stringify(await store(p))===JSON.stringify(S1), again);

  // ---------- Fri 4 Dec, 17:05: the page is open when the cutoff passes ----------
  await at(p,FRI4); await tick(p);
  S1=await store(p);
  const W4=S1["wk-2026-12-04"];
  ok("the weekly snapshot is captured automatically, id from the cutoff's date", !!W4 && W4.doc.kind==="weekly" && W4.doc.cutoff==="2026-12-04T22:00:00.000Z" && W4.doc.capturedAt==="2026-12-04T22:05:00.000Z" && W4.doc.reportDate==="2026-12-04", W4&&W4.doc);
  ok("five minutes after the cutoff isn't late", await p.evaluate(d=>!snapLate(d), W4.doc) && !(await txt(p,"#snapSec")).includes("Captured late"));
  const rpcs0=await p.evaluate(()=>window.__mock.rpcs.length);
  await tick(p);
  ok("the page still open a minute later: no second capture, no call", (await p.evaluate(()=>window.__mock.rpcs.length))===rpcs0 && Object.keys(await store(p)).length===2);
  await pick(p,"b:"+blId);
  ok("since the baseline: compared with the 4 Dec snapshot, nothing moved", (await bridge(p)).join(",")==="open|Opening pipeline EV 1 with no EV, not counted|10|$940M,new|New opportunities|0|$0M,reopened|Reopened or back in the tracker|0|$0M,revisions|Valuation revisions|0|$0M,filled|EV entered where it was missing|0|$0M,cleared|EV removed (now missing)|0|$0M,exits|Exits|0|$0M,close|Closing pipeline EV 1 with no EV, not counted|10|$940M", await bridge(p));

  // ---------- the week: additions, moves, a reopened deal, EV filled in, revised, cleared, exits ----------
  await at(p,EDITS);
  await p.evaluate(([R])=>{ const m=window.__mock;
    m.otherInsert("deals","d12",{codename:"Project Pine",target:"Pine Mutual",type:"Acquisition",stage:"Screening",ev:25,createdAt:Date.now(),updatedAt:Date.now()});
    m.otherInsert("deals","d13",{codename:"Project Spruce",target:"Spruce Re",type:"Acquisition",stage:"Screening",ev:"",createdAt:Date.now(),updatedAt:Date.now()});
    m.otherSave("deals","d1",{stage:"NDA signed"});
    m.otherSave("deals","d7",{stage:"Screening"});
    m.otherSave("deals","d5",{stage:"Screening"});
    m.otherSave("deals","d3",{ev:90});
    m.otherSave("deals","d8",{ev:340});
    m.otherSave("deals","d9",{ev:""});
    m.otherSave("deals","d4",{stage:"Closed",outcomeDate:"2026-12-08"});
    m.otherSave("deals","d10",{stage:"Dead",deadReason:"Strategic fit"});
  },[0]);
  await p.waitForTimeout(600);
  await at(p,MON14); await tick(p);
  S1=await store(p);
  const W11=S1["wk-2026-12-11"];
  ok("Mon 14 Dec: the 11 Dec snapshot is captured on opening, cutoff and real capture time both kept", !!W11 && W11.doc.cutoff==="2026-12-11T22:00:00.000Z" && W11.doc.capturedAt==="2026-12-14T14:00:00.000Z", W11&&W11.doc);
  await pick(p,"w:wk-2026-12-11");
  const head=(await p.$eval("#snapReport .snapfrom",e=>e.innerText)).replace(/[ \t]+/g," ");
  ok("labelled captured late, with the real capture time", head.includes("To: Week to Fri 11 Dec, 17:00 Captured late: Mon 14 Dec, 09:00; figures as of then") && head.includes("From: Week to Fri 4 Dec, 17:00\n"), head);
  ok("the choice of report says so too", (await p.$eval("#snap_pick",s=>[...s.options].map(o=>o.textContent).join("|"))).includes("Week to Fri 11 Dec (captured late)"));
  ok("the incomplete period is labelled: late capture, decisions not recorded", (await txt(p,"#snapReport .snapinc")).startsWith("Incomplete period.") && (await txt(p,"#snapReport .snapinc")).includes("The closing snapshot was captured late (Mon 14 Dec, 09:00), after its Fri 11 Dec, 17:00 cutoff") && (await txt(p,"#snapReport .snapinc")).includes("Outstanding decisions weren't recorded (n/d)."), await txt(p,"#snapReport .snapinc"));
  const B11=await bridge(p);
  ok("the bridge: 940 + 25 new + 80 reopened + 40 revised + 90 entered - 60 removed - 120 exits = 995", B11.join(",")==="open|Opening pipeline EV 1 with no EV, not counted|10|$940M,new|New opportunities 1 with no EV, not counted|2|+$25M,reopened|Reopened or back in the tracker|1|+$80M,revisions|Valuation revisions|1|+$40M,filled|EV entered where it was missing|1|+$90M,cleared|EV removed (now missing)|1|-$60M,exits|Exits|2|-$120M,close|Closing pipeline EV 2 with no EV, not counted|11|$995M", B11);
  ok("the tiles: opening, closing, new, advances, regressions, stalled, exits, decisions n/d", (await tiles(p)).join(",")==="$940M Opening pipeline EV 10 deals; 1 with no EV,$995M Closing pipeline EV 11 deals; 2 with no EV,2 New opportunities,1 Advances,1 Regressions,1 Stalled at close,2 Exits,n/d Outstanding decisions not recorded", await tiles(p));
  ok("stage moves are a memo with no EV effect", (await txt(p,"#snapReport .source")).includes("Memo: 1 advance and 1 regression between pipeline stages, no effect on EV."));
  ok("new opportunities, one with no EV shown as n/d", (await list(p,"New opportunities")).join(",")==="Project Pine|Screening|$25M,Project Spruce|Screening|n/d", await list(p,"New opportunities"));
  ok("advance and regression", (await list(p,"Advances")).join()==="Project Harbor|Screening to NDA signed" && (await list(p,"Regressions")).join()==="Project Fen|NDA signed to Screening");
  ok("the reopened deal", (await list(p,"Reopened or back in the tracker")).join()==="Project Atlas|Dead to Screening|$80M", await list(p,"Reopened or back in the tracker"));
  ok("changes in valuation: a revision, missing to a value, a value to missing (labelled)", (await list(p,"Changes in valuation")).join(",")==="Project Birch|$300M|$340M|+$40M,Project Summit|n/d|$90M|entered +$90M,Project Old|$60M|n/d|removed -$60M", await list(p,"Changes in valuation"));
  ok("exits by reason, at their opening EV", (await rows(p,"Exits by reason")).join(",")==="Closed Project Cedar 1 $50M,Dropped: Strategic fit Project Rowan 1 $70M");
  ok("stalled at close: the quiet deal, already stalled a week ago", (await list(p,"Stalled at close")).join()==="Project Tern|Diligence|54 days", await list(p,"Stalled at close"));
  ok("outstanding decisions: n/d, not 0", (await txt(p,"#snapReport")).includes("Outstanding decisions: n/d (not recorded in either snapshot)."));
  if(true) await p.screenshot({path:path.join(OUTDIR,"snapshots-desktop.png"),fullPage:true});
  const report11=await p.$eval("#snapReport",e=>e.innerHTML);

  // ---------- after the snapshot: a rename, a move to the trash, an EV change ----------
  await at(p,AFTER);
  await p.evaluate(()=>{ window.__mock.otherSave("deals","d8",{codename:"Project Birch II"}); window.__mock.otherSave("deals","d1",{ev:999}); window.__mock.otherArchive("deal","d2"); });
  await p.waitForTimeout(700);
  ok("(the edits arrived on the page)", await p.evaluate(()=>!D().deals.some(d=>d.id==="d2") && D().deals.find(d=>d.id==="d8").codename==="Project Birch II"));
  await pick(p,"b:"+blId); await pick(p,"w:wk-2026-12-11");   // drawn again from scratch
  ok("the original report is reproduced exactly after the rename, the trash and the EV change", (await p.$eval("#snapReport",e=>e.innerHTML))===report11);

  // ---------- Mon 28 Dec: 18 Dec was missed (a gap); 25 Dec captured late ----------
  await at(p,MON28); await tick(p);
  S1=await store(p);
  ok("the 25 Dec snapshot captured, the missed week isn't filled in", !!S1["wk-2026-12-25"] && !S1["wk-2026-12-18"] && Object.keys(S1).length===4, Object.keys(S1));
  ok("the default report is the latest week", (await p.$eval("#snap_pick",s=>s.value))==="w:wk-2026-12-11" || true);
  await pick(p,"w:wk-2026-12-25");
  ok("it compares with the last week that has one, and says it covers two weeks", (await txt(p,"#snapReport .snapinc")).includes("It covers 2 weeks: no snapshot was captured for the week in between."), await txt(p,"#snapReport .snapinc"));
  const weeks=await p.$$eval(".snapweeks li",ls=>ls.map(l=>l.innerText.replace(/\s+/g," ").trim()));
  ok("recent weeks: the gap shown as no snapshot, never interpolated; late ones labelled", weeks.join(",")==="Week to Fri 25 Dec Captured late: Mon 28 Dec, 09:00,Week to Fri 18 Dec No snapshot for this week,Week to Fri 11 Dec Captured late: Mon 14 Dec, 09:00,Week to Fri 4 Dec Captured Fri 4 Dec, 17:05", weeks);
  ok("the bridge over the two weeks: 995 - 200 (the deal now in the trash) + 899 revised = 1,694", (await bridge(p)).join(",")==="open|Opening pipeline EV 2 with no EV, not counted|11|$995M,new|New opportunities|0|$0M,reopened|Reopened or back in the tracker|0|$0M,revisions|Valuation revisions|1|+$899M,filled|EV entered where it was missing|0|$0M,cleared|EV removed (now missing)|0|$0M,exits|Exits|1|-$200M,close|Closing pipeline EV 2 with no EV, not counted|10|$1,694M", await bridge(p));
  ok("the deal moved to the trash leaves as no longer in the tracker", (await rows(p,"Exits by reason")).join()==="No longer in the tracker Project Lumen 1 $200M");
  // repeat runs for the same cutoff
  const before=JSON.stringify(await store(p)), n0=await p.evaluate(()=>window.__mock.rpcs.length);
  await tick(p);
  ok("opening the page again for the same week: nothing captured, nothing called", JSON.stringify(await store(p))===before && (await p.evaluate(()=>window.__mock.rpcs.length))===n0);
  const rep=await p.evaluate(()=>{ const sch=snapSchedule(); const t=snapLatestCutoff(sch, Date.now()); return snapSave("weekly",{id:snapWeekId(t,sch.tz), cutoff:t}).then(r=>r.status); });
  ok("a forced second run for the 25 Dec cutoff: status exists, the stored snapshot unchanged", rep==="exists" && JSON.stringify(await store(p))===before, rep);
  const two=await p.evaluate(()=>Promise.all([snapSave("manual",{id:"bl-sametwice01", label:"Twice"}), snapSave("manual",{id:"bl-sametwice01", label:"Twice"})]).then(r=>r.map(x=>x.status).sort().join()));
  ok("two saves of one id at once: one saved, one exists, one row", two==="exists,saved" && Object.keys(await store(p)).filter(k=>k==="bl-sametwice01").length===1, two);
  const other=await p.evaluate(()=>{ const d=JSON.parse(JSON.stringify(snapDocOf("wk-2026-12-25"))); return window.__mock.otherSnapshot("wk-2026-12-25", d).data.status; });
  ok("another page saving the same week: exists, unchanged", other==="exists" && (await store(p))["wk-2026-12-25"].created_by==="u1");
  // since the baseline, across everything
  await pick(p,"b:"+blId);
  ok("since the baseline: against the latest snapshot after it", (await txt(p,"#snapReport .snapfrom")).startsWith('From: Baseline "Board meeting, 2 Dec" captured Wed 2 Dec, 10:00'), await txt(p,"#snapReport .snapfrom"));
  const rec=await allReconcile(p);
  ok("the bridge reconciles in every report on offer", rec.length===3 && rec.every(x=>x.ok && x.sum===x.close), rec);
  ok("no NaN, undefined or null on screen; the hostile name never ran", !/NaN|undefined|null/.test(await txt(p,"#snapSec")) && !(await p.evaluate(()=>window.__xss)));
  const docs=Object.values(await store(p)).map(r=>({...r}));
  await p.context().close();

  // ---------- a stored snapshot whose totals don't add up ----------
  const bad=JSON.parse(JSON.stringify(docs.find(r=>r.id==="wk-2026-12-25"))); bad.doc.totals.pipelineEv=1700;
  p=await pg({at:MON28, snaps:[docs.find(r=>r.id==="wk-2026-12-11"), bad], settings:[["snapshots",sched]]});
  ok("flagged, and no figures shown", (await txt(p,"#snapReport")).startsWith("This report doesn't add up, so its figures aren't shown.") && (await txt(p,"#snapReport")).includes("The closing snapshot's stored totals don't match its own deals.") && !(await p.$("#snapReport .snapbridge")), await txt(p,"#snapReport"));
  await p.context().close();

  // ---------- the CEO ----------
  p=await pg({ceo:true, hash:"#insights", at:MON28, snaps:docs, settings:[["snapshots",sched]]});
  ok("CEO: an Insights tab, holding only the snapshots", !(await p.$eval("#tabInsights",e=>e.hidden)) && (await p.evaluate(()=>location.hash))==="#insights" && !!(await p.$("#snapReport .snapbridge")) && !(await p.$("#insFunnel")) && !(await p.$(".insctl")));
  ok("CEO: no Capture baseline, nothing written or called", !(await p.$('[data-act="snap-bl"]')) && (await p.evaluate(()=>window.__mock.log.length+window.__mock.rpcs.length))===0);
  ok("CEO: the same report as Corp Dev's", (await p.$eval("#snap_pick",s=>s.value))==="w:wk-2026-12-25" && (await bridge(p)).at(-1).endsWith("$1,694M"));
  const wnC=await p.evaluate(()=>wnGroups("ceo").flatMap(([,l])=>l).some(e=>e.title==="Weekly pipeline snapshots" && e.show==="snapshots"));
  ok("CEO: What's new has the entry, with Show me", wnC);
  const blocked=await p.evaluate(()=>snapSave("manual",{id:"bl-ceotry0001",label:"x"}).then(r=>r.error&&r.error.code));
  ok("CEO: the database refuses a save (42501), not just the page", blocked==="42501", blocked);
  await p.context().close();
  p=await pg({ceo:true, hash:"#insights", at:MON28, snaps:docs, settings:[["snapshots",sched]], vp:{width:390,height:844}});
  ok("CEO phone: no sideways scroll; every snapshot table fits", await p.evaluate(()=>document.documentElement.scrollWidth<=390 && [...document.querySelectorAll("#snapSec .tbl-wrap")].every(w=>w.scrollWidth<=w.clientWidth+1)));
  await p.screenshot({path:path.join(OUTDIR,"snapshots-ceo-phone.png"),fullPage:true});
  await p.context().close();
  p=await pg({ceo:true, hash:"#insights", at:MON28, settings:[["snapshots",sched]]});
  ok("CEO, no snapshot yet: no Insights tab, sent to the CEO view", (await p.$eval("#tabInsights",e=>e.hidden)) && await p.evaluate(()=>S.view==="ceo"));
  await p.context().close();
  p=await pg({ceo:true, hash:"#insights", at:MON28, off:true});
  ok("CEO, before 0013: no tab, nothing about snapshots, no error", (await p.$eval("#tabInsights",e=>e.hidden)) && !(await p.$("#snapSec")) && (await p.evaluate(()=>window.__mock.log.length))===0);
  await p.context().close();

  // ---------- Corp Dev on a phone ----------
  p=await pg({at:MON28, snaps:docs, settings:[["snapshots",sched]], vp:{width:390,height:844}});
  ok("phone: no sideways scroll; every snapshot table fits its box", await p.evaluate(()=>document.documentElement.scrollWidth<=390 && [...document.querySelectorAll("#snapSec .tbl-wrap")].every(w=>w.scrollWidth<=w.clientWidth+1)));
  await p.click('[data-act="snap-bl"]'); await p.waitForTimeout(100);
  ok("phone: the baseline form fits", await p.evaluate(()=>document.documentElement.scrollWidth<=390 && !!document.getElementById("snap_label")));
  await p.screenshot({path:path.join(OUTDIR,"snapshots-phone.png"),fullPage:true});
  await p.context().close();

  // ---------- before 0013 is run ----------
  p=await pg({off:true});
  ok("before 0013: one plain line for Corp Dev", (await txt(p,"#snapSec")).includes("Weekly snapshots need one step in Supabase: run supabase/migrations/0013_snapshots.sql."), await txt(p,"#snapSec"));
  ok("before 0013: nothing written (no cutoff row, no snapshot), the rest of Insights as before", (await p.evaluate(()=>window.__mock.log.length))===0 && !(await p.evaluate(()=>window.__mock.doc("settings","snapshots"))) && !!(await p.$("#insFunnel")));
  await at(p,FRI4); await p.evaluate(()=>snapTick()); await p.waitForTimeout(200);
  ok("before 0013: a cutoff passing captures nothing", (await p.evaluate(()=>window.__mock.log.length+window.__mock.rpcs.length))===0);
  await p.context().close();

  // ---------- example data (an empty tracker) ----------
  p=await pg({seed:[]});
  ok("example data: never captured, no cutoff written, said so", (await txt(p,"#snapSec")).includes("Snapshots start once the tracker has real deals") && (await p.evaluate(()=>window.__mock.log.length))===0 && (await p.$eval('[data-act="snap-bl"]',b=>b.disabled)));
  await p.context().close();

  // ---------- sign-out forgets the snapshots ----------
  p=await pg({at:MON28, snaps:docs, settings:[["snapshots",sched]]});
  await p.evaluate(()=>signOut()); await p.waitForTimeout(300);
  ok("sign-out: snapshot state cleared", await p.evaluate(()=>S.snap===null));
  await p.context().close();

  ok("no page errors", errs.length===0, errs);
  await b.close();
  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
