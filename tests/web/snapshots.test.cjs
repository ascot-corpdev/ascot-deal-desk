// Weekly pipeline snapshots (Insights tab; migration 0013), in Chromium against the in-page mock with 0013 "run"
// (window.__snapshots). A made-up tracker in New York time, the page's clock moved by hand from Wed 2 Dec 2026.
//   - The weekly cutoff is never written silently: a one-step confirmation (a zone the database doesn't know refused
//     with a plain message), a Change form applying from the next week; nothing captured before it is confirmed.
//   - A meeting baseline and the weekly captures, each after a full read of the tracker that must finish cleanly (a
//     sleeping laptop, live updates that never arrive, an edit arriving mid-read, a failed read); late decided by the
//     database's clock; additions, advances, regressions, a reopened deal, missing EV, a revision, exits with reasons;
//     the report unchanged after a rename, a move to the trash and an EV change; a gap week; withdrawal with a reason
//     and capture again; repeat runs; the bridge as drawn adding up; refusals shown with their reason and retried;
//     a failed refresh keeping the reports; only summaries read at sign-in, the two docs of a report on demand;
//     typing kept through someone else's save; malformed rows skipped with a note; an empty tracker keeping its
//     reports; hostile text in every drawn field; a report's own address; phone widths.
//   - The CEO: no tab, no request, no trace (and the same with the page's SNAP_CEO switched on but the database not
//     opened); the page before 0013. Screenshots snapshots-*.png. Every name is made up.
const OUTDIR=require("path").join(__dirname,"../out"); require("fs").mkdirSync(OUTDIR,{recursive:true});
const { chromium } = require("playwright"); const fs=require("fs"); const path=require("path"); const vm=require("vm");
const WEB=path.join(__dirname,"../../web"); const BASE="http://localhost:8123/";
const PAGE=fs.readFileSync(WEB+"/index.html","utf8");
const MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8")+"\n;(window.__snapSeed||[]).forEach(r=>{ window.__mock.store.snapshots[r.id]=r; });\n;(window.__wdSeed||[]).forEach(r=>{ window.__mock.store.snapshot_withdrawals[r.snapshot_id]=r; });\n;(window.__schedSeed||[]).forEach(r=>window.__mock.seedSchedule(r));";
const MOCK_CEO=MOCK.replace('display_name:"Corp Dev 2", role:"corpdev"','display_name:"Chief Exec", role:"ceo"');
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };
// the page's pure block, to build stored snapshots for the seeded cases
const X=(()=>{ const a=PAGE.indexOf("// snapshot-report-begin"), b=PAGE.indexOf("// snapshot-report-end"); const ctx=vm.createContext({Intl,Date,Math,JSON,Number,String,Array,Object,Map,Set,isNaN});
  vm.runInContext(PAGE.slice(a,b)+"\n;this.X={snapBuild, snapWeekId, snapReport, snapDrawPrecision};", ctx); return ctx.X; })();
const TZ="America/New_York", DAY=86400000;
const T0="2026-12-02T15:00:00Z";            // Wed 2 Dec, 10:00 in New York
const FRI4="2026-12-04T22:05:00Z";          // Fri 4 Dec, 17:05 (on time)
const EDITS="2026-12-08T15:00:00Z", MON14="2026-12-14T14:00:00Z", AFTER="2026-12-15T15:00:00Z", MON28="2026-12-28T14:00:00Z";
const ms=s=>Date.parse(s);
const RECENT=ms("2026-12-01T15:00:00Z"), OLD=ms("2026-10-20T15:00:00Z");
const SCHED={weekday:5, at_time:"17:00", tz:TZ, effective_from:"2026-11-28T15:00:00+00:00", set_at:"2026-11-28T15:00:00+00:00", set_by_name:"Corp Dev 1"};
const deal=(id,codename,stage,ev,extra={})=>["deals",id,{codename,target:codename.replace("Project ","")+" Holdings",type:"Acquisition",stage,ev,createdAt:OLD,updatedAt:RECENT,...extra}];
const SEED=[
  deal("d1","Project Harbor","Screening",100), deal("d2","Project Lumen","NDA signed",200), deal("d3","Project Summit","LOI",""),
  deal("d4","Project Cedar","Diligence",50), deal("d5","Project Atlas","Dead",80,{deadReason:"Price / valuation"}), deal("d6","Project Quill","Screening",0),
  deal("d7","Project Fen","NDA signed",120), deal("d8","Project Birch","LOI",300), deal("d9","Project Old","Screening",60), deal("d10","Project Rowan","Screening",70),
  deal("d11","Project Tern","Diligence",40,{updatedAt:OLD}), deal("d14","Project Pike","On hold",10), ["bankers","b1",{name:"A. Chen",firm:"Northwind Capital"}]];
const RULES={pipelineStages:["Screening","NDA signed","LOI","Diligence"], stageOrder:["Screening","NDA signed","LOI","Diligence","Closed","On hold","Dead"], missingEv:"x", stallDays:30, stallRule:"x", exits:"x", lateAfterMinutes:15};
const row=(id,name,stage,ev,extra={})=>({id,name,stage,track:"Acquire",ev,stageSince:null,createdAt:ms("2026-10-01T12:00:00Z"),lastActivityAt:ms("2026-12-01T12:00:00Z"),decisions:null,...extra});
/* A stored snapshot as the database keeps it: {id, doc, summary, created_at, created_by} */
function mk(kind, cutoff, deals, o={}){
  const at=o.at ?? cutoff+60000, tz=o.tz||TZ, id=o.id || (kind==="weekly" ? X.snapWeekId(cutoff, tz) : "bl-seed"+String(cutoff).slice(-8));
  const doc=JSON.parse(JSON.stringify(X.snapBuild({kind, label:kind==="manual"?(o.label||"Board"):"", tz, cutoff:kind==="weekly"?cutoff:at, capturedAt:at, capturedByName:"Corp Dev 1", rules:RULES, deals})));
  const ts=new Date(at).toISOString().replace("Z","+00:00");
  const summary={kind, label:doc.label, week:kind==="weekly"?doc.reportDate:null, reportDate:doc.reportDate, cutoff:kind==="weekly"?doc.cutoff:ts, tz, capturedAt:ts, late:kind==="weekly" && at>cutoff+15*60000, lateMinutes:0, replaces:null, totals:doc.totals, deals:deals.length, ...(o.summary||{})};
  return {id, doc:{...doc, ...(o.doc||{})}, summary, created_at:ts, created_by:"u2"};
}
const T4=ms("2026-12-04T22:00:00Z");

(async()=>{
  const b=await chromium.launch(); const errs=[];
  async function pg(opts={}){
    const ctx=await b.newContext({viewport:opts.vp||{width:1440,height:900}, timezoneId:TZ}); const p=await ctx.newPage();
    p.on("pageerror",e=>errs.push(String(e)));
    if(opts.install) await p.clock.install({time:new Date(opts.at||T0)}); else await p.clock.setFixedTime(new Date(opts.at||T0));
    const html=opts.page||PAGE;
    await p.route("**/*",r=>{ const u=r.request().url();
      if(/supabase\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:opts.ceo?MOCK_CEO:MOCK});
      if(/config\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:'window.DEALDESK_CONFIG={supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k"};'});
      if(u.startsWith(BASE)) return r.fulfill({contentType:"text/html",body:html});
      return r.fulfill({status:404,body:""}); });
    // This suite models a project without the decision queue (0014): its decisions are n/d. tests/web/decisions.test.cjs
    // checks the snapshot with 0014 installed (real counts).
    await p.addInitScript(([s,on,snaps,wds,sch,unk])=>{ window.__seed=s; if(on) window.__snapshots=true; window.__snapSeed=snaps; window.__wdSeed=wds; window.__schedSeed=sch; window.__dbUnknownZones=unk; window.__noDecisions=true; },
      [opts.seed||SEED, opts.off?false:true, opts.snaps||[], opts.wds||[], opts.sched===undefined?[SCHED]:opts.sched, opts.unknownZones||[]]);
    await p.goto(BASE+(opts.hash||"#insights"));
    if(opts.install) await p.clock.runFor(3000); else await p.waitForTimeout(700);
    return p; }
  const txt=async (p,sel)=>((await p.textContent(sel).catch(()=>""))||"").replace(/\s+/g," ").trim();
  const at=async (p,iso)=>{ await p.clock.setFixedTime(new Date(iso)); };
  const tick=async p=>{ await p.evaluate(()=>snapTick()); await p.waitForTimeout(1500); };
  const store=p=>p.evaluate(()=>JSON.parse(JSON.stringify(window.__mock.store.snapshots)));
  const bridge=p=>p.$$eval("#snapReport .snapbridge tbody tr",rs=>rs.map(r=>r.dataset.k+"|"+[...r.children].map(c=>c.innerText.replace(/\s+/g," ").trim()).join("|")));
  const tiles=p=>p.$$eval("#snapReport .snaptile",ts=>ts.map(t=>t.innerText.replace(/\s+/g," ").trim()));
  const rowsOf=(p,title,joined)=>p.$$eval("#snapReport .snaplist",(ls,[title,joined])=>{ const l=ls.find(x=>x.querySelector("h4").textContent.startsWith(title+" (")); return l ? [...l.querySelectorAll("tbody tr")].map(r=>joined ? [...r.children].map(c=>c.innerText.replace(/\s+/g," ").trim()).join("|") : r.innerText.replace(/\s+/g," ").trim()) : []; },[title,joined]);
  const list=(p,title)=>rowsOf(p,title,true), rows=(p,title)=>rowsOf(p,title,false);
  const pick=async (p,k)=>{ await p.selectOption("#snap_pick",k); await p.waitForTimeout(250); };
  const weeks=p=>p.$$eval(".snapweeks li[data-week]",ls=>ls.map(l=>l.innerText.replace(/\s+/g," ").trim()));
  const rpcs=(p,fn)=>p.evaluate(f=>window.__mock.rpcs.filter(r=>!f||r.fn===f).length, fn||null);
  const reads=(p,t)=>p.evaluate(t=>window.__mock.reads.filter(r=>r.table===t).length, t);
  // the bridge as drawn: the figures on screen must add up to the closing figure on screen
  const drawnAddsUp=p=>p.$$eval("#snapReport .snapbridge tbody tr",rs=>{ const v=r=>{ const s=r.children[2].innerText.trim(); if(s==="n/d") return 0; const m=/^([+-]?)\$([\d,]+(?:\.\d+)?)M$/.exec(s); if(!m) return NaN; return (m[1]==="-"?-1:1)*Number(m[2].replace(/,/g,"")); };
    const lines=rs.slice(0,-1).map(v), close=v(rs[rs.length-1]); const dp=Math.max(0,...rs.map(r=>(/\.(\d+)M$/.exec(r.children[2].innerText.trim())||["",""])[1].length)); const f=10**dp;
    return {ok:lines.every(x=>!isNaN(x)) && Math.round(lines.reduce((s,x)=>s+x,0)*f)===Math.round(close*f), lines, close}; });

  // ================= the weekly cutoff: confirmed by a person (D3) =================
  let p=await pg({sched:[], unknownZones:["Asia/Calcutta"]});
  ok("no schedule: Corp Dev sees a one-step confirmation; nothing written, nothing asked of the database", (await txt(p,"#snapSec")).includes("Confirm the weekly cutoff.") && (await p.evaluate(()=>window.__mock.log.length))===0 && (await rpcs(p))===0, await txt(p,"#snapSec"));
  await p.click('[data-act="snap-sched"]'); await p.waitForTimeout(150);
  ok("the proposal: Friday, 17:00, this browser's zone, all changeable", (await p.$eval("#snap_sd",e=>e.value))==="5" && (await p.$eval("#snap_st",e=>e.value))==="17:00" && (await p.$eval("#snap_sz",e=>e.value))===TZ);
  await p.fill("#snap_sz","Asia/Calcutta"); await p.click('#snapSchedForm button[type=submit]'); await p.waitForTimeout(300);
  ok("a zone the browser knows but the database doesn't: refused at that moment, in plain words; nothing saved", (await txt(p,"#snapSchedForm .err"))==='The weekly cutoff wasn\'t saved. The database doesn\'t know the time zone "Asia/Calcutta". Choose another, such as America/New_York or Europe/London.' && (await p.evaluate(()=>Object.keys(window.__mock.store.snapshot_schedules).length))===0, await txt(p,"#snapSchedForm .err"));
  await p.fill("#snap_sz","Mars/Base"); await p.click('#snapSchedForm button[type=submit]'); await p.waitForTimeout(200);
  ok("a zone nobody knows: the page says so before asking", (await txt(p,"#snapSchedForm .err")).startsWith('This browser doesn\'t know the time zone "Mars/Base".'));
  await p.fill("#snap_sz",TZ); await p.click('#snapSchedForm button[type=submit]'); await p.waitForTimeout(400);
  let sc=await p.evaluate(()=>Object.values(window.__mock.store.snapshot_schedules));
  ok("confirmed: one schedule row, from now, by this login", sc.length===1 && sc[0].weekday===5 && sc[0].at_time==="17:00" && sc[0].tz===TZ && sc[0].set_by_name==="Corp Dev 2" && Date.parse(sc[0].effective_from)===ms(T0), sc);
  ok("the section now says when snapshots are taken, and when the first is due", (await txt(p,"#snapSec")).includes("Saved each Friday at 17:00 (America/New_York)") && (await txt(p,"#snapSec")).includes("The first weekly snapshot is due Fri 4 Dec, 17:00."), await txt(p,"#snapSec"));
  // a meeting baseline
  const deals0=await reads(p,"deals");
  await p.click('[data-act="snap-bl"]'); await p.waitForTimeout(100);
  await p.click('#snapBlForm button[type=submit]'); await p.waitForTimeout(150);
  ok("a baseline needs a label", (await txt(p,"#snapBlForm .err")).startsWith("Give the baseline a label") && Object.keys(await store(p)).length===0);
  // typing survives someone else's save (M8)
  await p.focus("#snap_label"); await p.keyboard.type("Board meeting, 2 D");
  await p.evaluate(()=>window.__mock.otherSave("deals","d14",{nextStep:"Call back"})); await p.waitForTimeout(700);
  ok("M8: text being typed survives a redraw from someone else's save, with focus kept", (await p.$eval("#snap_label",e=>e.value))==="Board meeting, 2 D" && await p.evaluate(()=>document.activeElement && document.activeElement.id==="snap_label"));
  await p.keyboard.type("ec"); await p.keyboard.press("Enter"); await p.waitForTimeout(1600);
  let S1=await store(p); const blId=Object.keys(S1)[0], bl=S1[blId];
  ok("the baseline: one row, stamped by the database, with the database's summary", Object.keys(S1).length===1 && /^bl-[a-z0-9]{8,40}$/.test(blId) && bl.created_by==="u1" && bl.summary.kind==="manual" && bl.summary.label==="Board meeting, 2 Dec" && bl.summary.late===false, bl.summary);
  ok("H1: the capture read the whole tracker again first", (await reads(p,"deals"))>deals0);
  const D0=bl.doc;
  ok("the doc: version, kind, dates, zone, currency and unit, the rules as data", D0.v===1 && D0.kind==="manual" && D0.reportDate==="2026-12-02" && D0.tz===TZ && D0.currency==="USD" && D0.unit==="$M" && D0.rules.stallDays===30 && D0.rules.pipelineStages.join()==="Screening,NDA signed,LOI,Diligence");
  ok("missing EV is null, a real zero is 0; the stalled rule's dates kept", D0.deals.find(r=>r.id==="d3").ev===null && D0.deals.find(r=>r.id==="d6").ev===0 && D0.deals.find(r=>r.id==="d3").lastActivityAt===RECENT);
  ok("totals at capture (stored in jsonb's key order: compared by value)", JSON.stringify(D0.totals, Object.keys(D0.totals).sort())===JSON.stringify({deals:12, pipelineDeals:10, pipelineEv:940, pipelineEvKnown:9, pipelineEvMissing:1, stalled:1, decisionsOutstanding:null}, Object.keys(D0.totals).sort()), D0.totals);
  const again=await p.evaluate(id=>snapCapture("manual",{id, label:"Other"}).then(r=>r.status), blId);
  ok("a repeat run of the same baseline id: exists, unchanged", again==="exists" && JSON.stringify(await store(p))===JSON.stringify(S1));

  // ================= Fri 4 Dec 17:05: the weekly snapshot =================
  await at(p,FRI4); await tick(p);
  S1=await store(p); const W4=S1["wk-2026-12-04"];
  ok("captured on time; the cutoff and zone are the database's; not late by the database's clock", !!W4 && W4.doc.cutoff.startsWith("2026-12-04T22:00:00") && W4.summary.late===false && W4.summary.week==="2026-12-04", W4&&W4.summary);
  const n0=await rpcs(p,"snapshot_save"); await tick(p);
  ok("a minute later: no second save", (await rpcs(p,"snapshot_save"))===n0);

  // ================= the week's changes; Mon 14 Dec the 11 Dec snapshot, late =================
  await at(p,EDITS);
  await p.evaluate(()=>{ const m=window.__mock;
    m.otherInsert("deals","d12",{codename:"Project Pine",target:"Pine Mutual",type:"Acquisition",stage:"Screening",ev:25,createdAt:Date.now(),updatedAt:Date.now()});
    m.otherInsert("deals","d13",{codename:"Project Spruce",target:"Spruce Re",type:"Acquisition",stage:"Screening",ev:"",createdAt:Date.now(),updatedAt:Date.now()});
    m.otherSave("deals","d1",{stage:"NDA signed"}); m.otherSave("deals","d7",{stage:"Screening"}); m.otherSave("deals","d5",{stage:"Screening"});
    m.otherSave("deals","d3",{ev:90}); m.otherSave("deals","d8",{ev:340}); m.otherSave("deals","d9",{ev:""});
    m.otherSave("deals","d4",{stage:"Closed",outcomeDate:"2026-12-08"}); m.otherSave("deals","d10",{stage:"Dead",deadReason:"Strategic fit"}); });
  await p.waitForTimeout(600);
  await at(p,MON14); await tick(p);
  S1=await store(p); const W11=S1["wk-2026-12-11"];
  ok("Mon 14 Dec: the 11 Dec snapshot; late decided by the database (its own time, not the page's claim)", !!W11 && W11.summary.late===true && W11.summary.capturedAt.startsWith("2026-12-14T14:00"), W11&&W11.summary);
  await pick(p,"w:wk-2026-12-11");
  ok("labelled captured late, with the database's capture time", (await p.$eval("#snapReport .snapfrom",e=>e.innerText)).includes("Captured late: Mon 14 Dec, 09:00; figures as of then"));
  ok("incomplete period: late, decisions not recorded; one full stop each", (await txt(p,"#snapReport .snapinc")).includes("The closing snapshot was captured late (Mon 14 Dec, 09:00), after its Fri 11 Dec, 17:00 cutoff: its figures are as of the capture.") && !/\.\./.test(await txt(p,"#snapSec")));
  const B11=await bridge(p);
  ok("the bridge: 940 + 25 + 80 + 40 + 90 - 60 - 120 = 995", B11.join(",")==="open|Opening pipeline EV 1 with no EV, not counted|10|$940M,new|New opportunities 1 with no EV, not counted|2|+$25M,reopened|Reopened or back in the tracker|1|+$80M,revisions|Valuation revisions|1|+$40M,filled|EV entered where it was missing|1|+$90M,cleared|EV removed (now missing)|1|-$60M,exits|Exits|2|-$120M,close|Closing pipeline EV 2 with no EV, not counted|11|$995M", B11);
  ok("M6: the drawn figures add up to the drawn closing figure", (await drawnAddsUp(p)).ok, await drawnAddsUp(p));
  ok("M6: the New tile and the bridge's new line count the same deals", (await tiles(p))[2]==="2 New opportunities" && B11[1].includes("|2|"));
  ok("lists: new, advances, regressions, reopened, valuation, exits by reason, stalled", (await list(p,"New opportunities")).join(",")==="Project Pine|Screening|$25M,Project Spruce|Screening|n/d" && (await list(p,"Advances")).join()==="Project Harbor|Screening to NDA signed" && (await list(p,"Regressions")).join()==="Project Fen|NDA signed to Screening"
    && (await list(p,"Reopened or back in the tracker")).join()==="Project Atlas|Dead to Screening|$80M" && (await list(p,"Changes in valuation")).join(",")==="Project Birch|$300M|$340M|+$40M,Project Summit|n/d|$90M|entered +$90M,Project Old|$60M|n/d|removed -$60M"
    && (await rows(p,"Exits by reason")).join(",")==="Closed Project Cedar 1 $50M,Dropped: Strategic fit Project Rowan 1 $70M" && (await list(p,"Inactive at close")).join()==="Project Tern|Diligence|54 days");
  await p.evaluate(()=>{ delete S.snap.docs["wk-2026-12-04"]; render(); }); await p.waitForTimeout(500);   // last week's doc read back from the database, in jsonb's key order
  ok("P1: a doc read back from the database (jsonb's key order) beside the page's own copy: no note that the rules changed", !!(await p.$("#snapReport .snapbridge")) && !(await txt(p,"#snapReport")).includes("inclusion rules changed"), await txt(p,"#snapReport .snapinc"));
  ok("L13: the address names the report", (await p.evaluate(()=>location.hash))==="#insights/wk-2026-12-04/wk-2026-12-11");
  await p.screenshot({path:path.join(OUTDIR,"snapshots-desktop.png"),fullPage:true});
  const report11=await p.$eval("#snapReport",e=>e.innerHTML);
  // after: rename, trash, EV change
  await at(p,AFTER);
  await p.evaluate(()=>{ window.__mock.otherSave("deals","d8",{codename:"Project Birch II"}); window.__mock.otherSave("deals","d1",{ev:999}); window.__mock.otherArchive("deal","d2"); });
  await p.waitForTimeout(700);
  await pick(p,"b:"+blId); await pick(p,"w:wk-2026-12-11");
  ok("the report is reproduced exactly after a rename, a move to the trash and an EV change", (await p.$eval("#snapReport",e=>e.innerHTML))===report11);

  // ================= Mon 28 Dec: a gap week; withdrawal; capture again =================
  await at(p,MON28); await tick(p);
  S1=await store(p);
  ok("25 Dec captured (late); 18 Dec never filled in", !!S1["wk-2026-12-25"] && !Object.keys(S1).some(k=>k.startsWith("wk-2026-12-18")));
  ok("recent weeks: the gap said, late ones labelled", (await weeks(p)).join(",")==="Week to Fri 25 Dec Captured late: Mon 28 Dec, 09:00 Withdraw,Week to Fri 18 Dec No snapshot for this week,Week to Fri 11 Dec Captured late: Mon 14 Dec, 09:00 Withdraw,Week to Fri 4 Dec Captured Fri 4 Dec, 17:05 Withdraw", await weeks(p));
  await pick(p,"w:wk-2026-12-25");
  ok("two weeks apart: said", (await txt(p,"#snapReport .snapinc")).includes("It covers 2 weeks: no snapshot was captured for the week in between."));
  // withdraw it
  await p.click('.snapweeks li[data-week="2026-12-25"] [data-act="snap-wd"]'); await p.waitForTimeout(150);
  await p.click('#snapWdForm button[type=submit]'); await p.waitForTimeout(150);
  ok("withdrawing needs a reason", (await txt(p,"#snapWdForm .err")).startsWith("Say why it's withdrawn"));
  await p.fill("#snap_wd","Captured while the import was half done"); await p.click('#snapWdForm button[type=submit]'); await p.waitForTimeout(500);
  const wdRow=await p.evaluate(()=>window.__mock.store.snapshot_withdrawals["wk-2026-12-25"]);
  ok("D2: the withdrawal recorded (who, when, why); the snapshot itself untouched", wdRow && wdRow.withdrawn_by==="u1" && wdRow.reason==="Captured while the import was half done" && !!(await store(p))["wk-2026-12-25"]);
  ok("D2: shown as withdrawn with the reason; left out of every report; Capture again offered", (await weeks(p))[0].includes("Withdrawn: Captured while the import was half done") && (await weeks(p))[0].includes("Capture again now") && !(await p.$$eval("#snap_pick option",os=>os.map(o=>o.value))).some(v=>v.includes("wk-2026-12-25")), await weeks(p));
  const n1=await rpcs(p,"snapshot_save"); await tick(p);
  ok("D2: no automatic replacement", (await rpcs(p,"snapshot_save"))===n1);
  await p.click('.snapweeks li[data-week="2026-12-25"] [data-act="snap-again"]'); await p.waitForTimeout(1700);
  S1=await store(p); const R2=S1["wk-2026-12-25-r2"];
  ok("D2: captured again under wk-2026-12-25-r2, labelled late, naming what it replaces", !!R2 && R2.summary.late===true && R2.summary.replaces==="wk-2026-12-25", R2&&R2.summary);
  ok("D2: the week shows the replacement and the withdrawn one", (await weeks(p))[0].includes("(replaces a withdrawn one)") && (await weeks(p))[0].includes("Withdrawn: Captured while"));
  await pick(p,"w:wk-2026-12-25-r2");
  ok("the bridge over two weeks reconciles, and as drawn", (await bridge(p)).at(-1).endsWith("$1,694M") && (await drawnAddsUp(p)).ok);
  // repeat runs
  const before=JSON.stringify(await store(p)), n2=await rpcs(p,"snapshot_save");
  await tick(p);
  ok("the same week again: nothing captured, nothing called", JSON.stringify(await store(p))===before && (await rpcs(p,"snapshot_save"))===n2);
  const two=await p.evaluate(()=>Promise.all([snapCapture("manual",{id:"bl-sametwice01", label:"Twice"}), snapCapture("manual",{id:"bl-sametwice01", label:"Twice"})]).then(r=>r.map(x=>x.status||(x.wait?"wait":"error")).sort().join()));
  ok("two saves of one id at once: never two rows", Object.keys(await store(p)).filter(k=>k==="bl-sametwice01").length===1 && /saved/.test(two), two);
  const rec=await p.evaluate(()=>snapPeriods().filter(x=>x.close).map(x=>{ const st=snapState(); return x; }));
  ok("no NaN, undefined or null on screen", !/NaN|undefined|null/.test(await txt(p,"#snapSec")));
  const docs=Object.values(await store(p)), wds=await p.evaluate(()=>Object.values(window.__mock.store.snapshot_withdrawals));
  await p.context().close();

  // ================= schedule change applies from the next week =================
  p=await pg({at:"2026-12-09T15:00:00Z"});   // Wed 9 Dec
  await p.click('[data-act="snap-sched"]'); await p.waitForTimeout(100);
  await p.selectOption("#snap_sd","1"); await p.fill("#snap_st","09:00"); await p.click('#snapSchedForm button[type=submit]'); await p.waitForTimeout(400);
  sc=await p.evaluate(()=>Object.values(window.__mock.store.snapshot_schedules).sort((a,b)=>a.set_at<b.set_at?-1:1));
  ok("D3: a change is a new row, applying from this week's cutoff (Fri 11 Dec 17:00), and said", sc.length===2 && Date.parse(sc[1].effective_from)===ms("2026-12-11T22:00:00Z") && (await txt(p,"#snapSec")).includes("From Fri 11 Dec, 17:00: each Monday at 09:00 (America/New_York)."), [sc, await txt(p,"#snapSec")]);
  await p.context().close();

  // ================= H1: never from stale memory =================
  // a laptop asleep over the cutoff (the page's own timers, on a controlled clock)
  p=await pg({install:true, at:"2026-12-03T15:00:00Z"});
  await p.evaluate(()=>{ const m=window.__mock; m.rtDown=true; m.otherSave("deals","d1",{ev:999}); m.otherSave("deals","d2",{stage:"Dead",deadReason:"Strategic fit"}); });
  ok("(asleep: the page still holds the old values)", await p.evaluate(()=>D().deals.find(d=>d.id==="d1").ev===100));
  await p.clock.fastForward(ms("2026-12-07T14:00:00Z")-ms("2026-12-03T15:00:03Z"));
  for(let i=0;i<4;i++) await p.clock.runFor(61000);
  let w=await p.evaluate(()=>{ const r=window.__mock.store.snapshots["wk-2026-12-04"]; return r ? {ev:r.doc.deals.find(d=>d.id==="d1").ev, lumen:r.doc.deals.find(d=>d.id==="d2").stage} : null; });
  ok("H1: woken after the cutoff, the snapshot holds what the database held, not the sleeping page's memory", w && w.ev===999 && w.lumen==="Dead", w);
  await p.context().close();
  // live updates that never arrive, page awake
  p=await pg({install:true, at:"2026-12-02T15:00:00Z"});
  await p.evaluate(()=>{ window.__mock.rtDown=true; });
  await p.clock.runFor(24*3600000);
  await p.evaluate(()=>{ const m=window.__mock; m.otherSave("deals","d1",{ev:999}); m.otherSave("deals","d2",{stage:"Dead",deadReason:"Strategic fit"}); });
  await p.clock.runFor(31*3600000+3*60000);
  w=await p.evaluate(()=>{ const r=window.__mock.store.snapshots["wk-2026-12-04"]; return r ? {ev:r.doc.deals.find(d=>d.id==="d1").ev, late:r.summary.late} : null; });
  ok("H1: no live updates at all: the on-time snapshot is still current", w && w.ev===999 && w.late===false, w);
  await p.context().close();
  // an edit arriving during the read, and a failed read: wait, then capture cleanly
  p=await pg({at:"2026-12-04T21:55:00Z"});
  await at(p,FRI4);
  await p.evaluate(()=>{ let once=true; window.__mock.onRead=i=>{ if(i.table==="notes" && once){ once=false; window.__mock.otherSave("deals","d1",{ev:555}); } return null; }; });
  await tick(p);
  ok("H1: an edit arrived while it read: nothing saved this tick", !(await store(p))["wk-2026-12-04"]);
  await p.evaluate(()=>{ window.__mock.onRead=i=>i.table==="bankers"?{error:{message:"TypeError: Failed to fetch"}}:null; });
  await p.clock.setFixedTime(new Date(ms(FRI4)+61000)); await tick(p);
  ok("H1: a read that failed: nothing saved", !(await store(p))["wk-2026-12-04"]);
  await p.evaluate(()=>{ window.__mock.onRead=null; });
  await p.clock.setFixedTime(new Date(ms(FRI4)+122000)); await tick(p);
  w=(await store(p))["wk-2026-12-04"];
  ok("H1: the next clean read captures, with the edit", w && w.doc.deals.find(d=>d.id==="d1").ev===555 && w.summary.late===false);
  await p.context().close();

  // ================= M1: refusals shown with their reason, retried on schedule =================
  p=await pg({at:"2026-12-04T21:55:00Z"});
  await at(p,FRI4);
  await p.evaluate(()=>{ window.__mock.onRpc=c=>c.fn==="snapshot_save"?{error:{code:"DD010",message:"This computer's clock is more than 5 minutes from the database's, so nothing was saved. Check the computer's clock."}}:null; });
  await tick(p);
  ok("M1: a refusal keeps the feature and shows its real reason, with when it tries again", (await p.evaluate(()=>S.snap.state))==="ok" && (await txt(p,"#snapSec")).includes("This week's snapshot wasn't saved. This computer's clock is more than 5 minutes from the database's, so nothing was saved. Check the computer's clock. The page tries again in ten minutes."), await txt(p,"#snapSec"));
  const k0=await rpcs(p,"snapshot_save");
  await p.clock.setFixedTime(new Date(ms(FRI4)+5*60000)); await tick(p);
  ok("M1: not retried within ten minutes", (await rpcs(p,"snapshot_save"))===k0);
  await p.evaluate(()=>{ window.__mock.onRpc=c=>c.fn==="snapshot_save"?{error:{message:"TypeError: Failed to fetch"}}:null; });
  await p.clock.setFixedTime(new Date(ms(FRI4)+11*60000)); await tick(p);
  ok("M1/L11: retried after ten minutes; a network failure in plain words, never the raw browser error", (await rpcs(p,"snapshot_save"))===k0+1 && (await txt(p,"#snapSec")).includes("The database couldn't be reached. The page tries again") && !(await txt(p,"#snapSec")).includes("TypeError"));
  await p.evaluate(()=>{ window.__mock.onRpc=null; });
  await p.clock.setFixedTime(new Date(ms(FRI4)+22*60000)); await tick(p);
  ok("M1: and saved once it can be (late, as the database judges)", (await store(p))["wk-2026-12-04"]?.summary.late===true);
  await p.context().close();

  // ================= M2: a failed refresh keeps the reports =================
  const A=mk("weekly", T4-7*DAY, [row("a","Project Anchor","LOI",100.4), row("f","Project Fern","Screening",null), row("x","Project Xenon","Dead",20.4)]);
  const B=mk("weekly", T4, [row("a","Project Anchor","LOI",100.4), row("f","Project Fern","Screening",30.4), row("x","Project Xenon","LOI",20.4), row("n","Project Nova","Screening",10.4,{createdAt:T4-DAY})]);
  p=await pg({at:"2026-12-07T14:00:00Z", snaps:[A,B]});
  ok("M6: decimals where whole $M wouldn't add up (100.4 + 10.4 + 20.4 + 30.4 = 161.6)", (await bridge(p)).at(-1).endsWith("$161.6M") && (await drawnAddsUp(p)).ok, [await bridge(p), await drawnAddsUp(p)]);
  ok("M7: sign-in read summaries only; the report fetched just its two docs", await p.evaluate(()=>{ const r=window.__mock.reads.filter(x=>x.table==="snapshots"); return r.some(x=>x.filters.length===0) && r.some(x=>x.filters.some(f=>/^id\.in/.test(f))); }));
  await p.evaluate(()=>{ window.__mock.onRead=i=>i.table==="snapshots"?{error:{message:"TypeError: Failed to fetch"}}:null; });
  await p.clock.setFixedTime(new Date(ms("2026-12-07T14:00:00Z")+6*60000)); await p.evaluate(()=>snapLoad()); await p.waitForTimeout(300);
  ok("M2: a failed refresh keeps the report on screen with a small note", !!(await p.$("#snapReport .snapbridge")) && (await txt(p,"#snapSec")).includes("Couldn't refresh the list of snapshots (The database couldn't be reached); showing what was loaded at"), await txt(p,"#snapSec"));
  await p.evaluate(()=>{ window.__mock.onRead=null; });
  await p.clock.setFixedTime(new Date(ms("2026-12-07T14:00:00Z")+8*60000)); await tick(p);
  ok("M2: retried, and the note goes", !(await txt(p,"#snapSec")).includes("Couldn't refresh"));
  await p.context().close();
  // all-missing lines
  const A2=mk("weekly", T4-7*DAY, [row("a","Project Anchor","LOI",100), row("x","Project Xenon","LOI",null)]);
  const B2=mk("weekly", T4, [row("a","Project Anchor","LOI",100), row("x","Project Xenon","Dead",null,{deadReason:"Price / valuation"}), row("n","Project Nova","Screening",null,{createdAt:T4-DAY}), row("o","Project Onyx","Dead",40,{createdAt:T4-DAY})]);
  p=await pg({at:"2026-12-07T14:00:00Z", snaps:[A2,B2]});
  const b2=await bridge(p);
  ok("M6: a line whose deals all lack EV shows n/d, not $0M", b2.find(x=>x.startsWith("new|")).endsWith("|1|n/d") && b2.find(x=>x.startsWith("exits|")).endsWith("|1|n/d"), b2);
  ok("M6: one meaning of new: a deal added and already out is listed apart, not counted", (await tiles(p))[2]==="1 New opportunities" && (await list(p,"Added and already out of the pipeline")).join()==="Project Onyx|Dead|$40M");
  await p.context().close();

  // ================= L6, L7, L9: malformed rows, an empty tracker =================
  const bad=mk("weekly", T4+7*DAY, [row("a","Project Anchor","LOI",1)]); bad.summary={kind:"weekly"};
  p=await pg({at:"2026-12-14T14:00:00Z", snaps:[A,B,bad], sched:[SCHED,{weekday:9, at_time:"25:00", tz:"Mars/Base", effective_from:"2026-11-21T00:00:00+00:00", set_at:"2026-11-21T00:00:00+00:00"}]});
  ok("L6: a malformed stored row is skipped with a note; the rest still drawn", (await txt(p,"#snapSec")).includes("One saved snapshot can't be read by this page and is left out.") && !!(await p.$("#snapReport .snapbridge")));
  ok("L7: an unreadable schedule row: said once, no repeated requests", (await txt(p,"#snapSec")).includes("A saved weekly cutoff can't be read by this page, so it is left out."));
  await p.context().close();
  p=await pg({at:"2026-12-07T14:00:00Z", snaps:[A,B], seed:[]});
  ok("L9: no deals left (all in the trash): saved reports still shown; nothing captured", !!(await p.$("#snapReport .snapbridge")) && (await txt(p,"#snapSec")).includes("The tracker has no deals right now, so nothing is captured; saved reports are still here.") && (await p.$eval('[data-act="snap-bl"]',e=>e.disabled)));
  await p.context().close();

  // ================= L10: hostile text in every drawn field =================
  const H=n=>`<img src=x onerror="window.__xss=(window.__xss||0)+1" data-h="${n}"><script>window.__xss=99</script>`;
  const HA=mk("weekly", T4-7*DAY, [row("a",H("nameA"),"LOI",100), row("b",H("b-old"),"Screening",5), row("c",H("c"),"LOI",7), row("s",H("stalled"),"LOI",1,{lastActivityAt:T4-90*DAY}), row("e",H("exit"),"NDA signed",3)]);
  const HB=mk("weekly", T4, [row("a",H("nameB"),"Diligence",150), row("b",H("b-new"),"NDA signed",null), row("c",H("c"),"Dead",7,{deadReason:H("deadReason")}), row("s",H("stalled"),"LOI",1,{lastActivityAt:T4-90*DAY,decisions:2}), row("e",H("exit"),"Closed",3),
    row("n",H("new"),"Screening",9,{createdAt:T4-DAY}), row("r",H("back"),"LOI",9,{createdAt:T4-30*DAY})], {at:T4+3*DAY});
  const HL=mk("manual", T4-9*DAY, [row("a",H("nameBL"),"LOI",1)], {label:H("label"), id:"bl-hostile0001"});
  p=await pg({at:"2026-12-10T14:00:00Z", snaps:[HA,HB,HL], wds:[{id:"w-hostile", snapshot_id:"bl-hostile0001", reason:H("reason"), withdrawn_at:"2026-12-09T00:00:00+00:00", withdrawn_by:"u2"}], sched:[{...SCHED, set_by_name:H("setBy")}]});
  let injected=0;
  for(const k of await p.$$eval("#snap_pick option",os=>os.map(o=>o.value))){ await pick(p,k); injected+=await p.evaluate(()=>document.querySelectorAll("#snapSec img, #snapSec script, #snapSec [data-h]").length); }
  ok("L10: hostile text in names, reasons, labels, the withdrawal and the schedule: drawn as text, nothing runs", injected===0 && !(await p.evaluate(()=>window.__xss)) && (await txt(p,"#snapSec")).includes("<img src=x"), injected);
  await p.context().close();

  // ================= L12: phone widths with long names =================
  const LONG="Project "+"Supercalifragilisticexpialidocious".repeat(4).slice(0,112);
  const PA=mk("weekly", T4-7*DAY, [row("a",LONG,"Screening",1234567.8), row("b",LONG+"b","LOI",98765.4), row("old",LONG+"o","Dead",1)]);
  const PB=mk("weekly", T4, [row("a",LONG,"Diligence",2345678.9), row("b",LONG+"b","Screening",98765.4), row("old",LONG+"o","LOI",1), row("n",LONG+"n","Screening",7777.7,{createdAt:T4-DAY})]);
  for(const wd of [390, 320]){
    p=await pg({at:"2026-12-07T14:00:00Z", snaps:[PA,PB], vp:{width:wd,height:844}});
    const m=await p.evaluate(()=>({page:document.documentElement.scrollWidth, wraps:[...document.querySelectorAll("#snapSec .tbl-wrap")].filter(x=>x.scrollWidth>x.clientWidth+1).map(x=>(x.closest(".snaplist")?.querySelector("h4")?.textContent||"bridge")+" "+x.scrollWidth+"/"+x.clientWidth),
      stageVisible:[...document.querySelectorAll("#snapSec .snaplist tbody tr")].every(r=>{ const c=r.children[r.children.length-1].getBoundingClientRect(); return c.right<=window.innerWidth+1 && c.width>20; })}));
    ok(`L12: ${wd}px: no sideways scroll; long names wrap so the last column stays in view`, m.page<=wd && m.wraps.length===0 && m.stageVisible, m);
    if(wd===390) await p.screenshot({path:path.join(OUTDIR,"snapshots-phone.png"),fullPage:true});
    await p.context().close();
  }

  // ================= L13: a report's own address =================
  p=await pg({at:"2026-12-07T14:00:00Z", snaps:[A,B,HL], hash:"#insights/"+A.id+"/"+B.id});
  ok("L13: #insights/<open>/<close> opens that report", (await p.$eval("#snap_pick",s=>s.value))==="w:"+B.id && !!(await p.$("#snapReport .snapbridge")));
  await p.context().close();

  // ================= D1: the CEO =================
  p=await pg({ceo:true, hash:"#insights", at:MON28, snaps:docs, wds});
  ok("D1: CEO: no Insights tab, sent to the CEO view, no snapshot section", (await p.$eval("#tabInsights",e=>e.hidden)) && await p.evaluate(()=>S.view==="ceo") && !(await p.$("#snapSec")));
  ok("D1: CEO: the page never asks for snapshots, withdrawals or schedules", (await reads(p,"snapshots"))+(await reads(p,"snapshot_withdrawals"))+(await reads(p,"snapshot_schedules"))===0 && await p.evaluate(()=>!window.__mock.tokens.some(t=>/snapshot/.test(t.what))));
  ok("D1: CEO: What's new has no snapshot entry", await p.evaluate(()=>!wnGroups("ceo").flatMap(([,l])=>l).some(e=>/snapshot/i.test(e.title+e.text))));
  await p.context().close();
  const ON=PAGE.replace("const SNAP_CEO = false;","const SNAP_CEO = true;");
  ok("(the switch is where the test expects it)", ON!==PAGE);
  p=await pg({ceo:true, hash:"#insights", at:MON28, snaps:docs, wds, page:ON});
  const flip={tab:await p.$eval("#tabInsights",e=>e.hidden), view:await p.evaluate(()=>S.view), sec:!!(await p.$("#snapSec")), asked:await p.evaluate(()=>window.__mock.tokens.length+"/"+JSON.stringify(S.snap&&{state:S.snap.state,n:S.snap.list.length}))};
  ok("D1: SNAP_CEO switched on without opening the database: the CEO still sees nothing (the database gives no rows)", flip.tab && flip.view==="ceo" && !flip.sec && /"state":"ok","n":0/.test(flip.asked), flip);
  await p.context().close();

  // ================= before 0013 =================
  p=await pg({off:true});
  ok("before 0013: one plain line for Corp Dev; nothing written; the rest of Insights as before", (await txt(p,"#snapSec")).includes("Weekly snapshots need one step in Supabase: run supabase/migrations/0013_snapshots.sql.") && (await p.evaluate(()=>window.__mock.log.length))===0 && !!(await p.$("#insFunnel")));
  await at(p,FRI4); await tick(p);
  ok("before 0013: a cutoff passing captures nothing", (await p.evaluate(()=>window.__mock.log.length+window.__mock.rpcs.length))===0);
  await p.context().close();
  p=await pg({off:true, ceo:true, hash:"#ceo"});
  ok("before 0013: the CEO sees nothing of it", (await p.$eval("#tabInsights",e=>e.hidden)) && (await p.evaluate(()=>window.__mock.log.length))===0);
  await p.context().close();

  // ================= sign-out =================
  p=await pg({at:MON28, snaps:[A,B]});
  await p.evaluate(()=>signOut()); await p.waitForTimeout(300);
  ok("sign-out: snapshot state cleared", await p.evaluate(()=>S.snap===null));
  await p.context().close();

  ok("no page errors", errs.length===0, errs);
  await b.close();
  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
