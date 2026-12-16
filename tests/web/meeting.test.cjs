// Meeting mode (section "meeting mode" in web/index.html): Start meeting walks the Corp Dev and CEO meeting full screen
// from the live tracker. In Chromium against the in-page mock, with 0013 (weekly snapshots) run or not and 0014 (the
// decision queue) run or not:
//   - Corp Dev and the CEO at 1440 and 390 wide: the screens in order (decisions in the queue's order, what changed
//     since the opening snapshot, the next 30 days, each active deal in the page's default order, the wrap-up), the
//     progress line, the phone's scrolling list with no sideways scroll; a baseline chosen over a later weekly snapshot,
//     and another one picked; an empty tracker; no decisions; 0013 and 0014 missing (each and both).
//   - The CEO's version holds nothing the CEO login doesn't see elsewhere (no weekly report while SNAP_CEO is off, no
//     follow-up dates, banker introductions, Alert notes or trash), checked by text and by element.
//   - Live: someone else's save redraws the screen in place (position and ticks kept); a deal moved to the trash takes
//     its screen away and the meeting stands on the next one.
//   - A deal's drawer opens over the meeting and closing it comes back to the same screen; the keyboard path end to end
//     (Right, Left, Page Down, Page Up, Home, End, Tab kept in, Escape back to where you were with focus restored);
//     Copy as text; #meeting/<n>; sign-out; MEETING_MODE off; What's new.
//   - Meeting mode writes nothing and calls no function, as either login (the mock's log, a spy on every write and rpc).
// The pure block (meeting-mode-begin/end) runs under Node. Screenshots meeting-*.png. Every name and figure is made up.
const OUTDIR=require("path").join(__dirname,"../out"); require("fs").mkdirSync(OUTDIR,{recursive:true});
const { chromium } = require("playwright"); const fs=require("fs"), path=require("path"), vm=require("vm");
const WEB=path.join(__dirname,"../../web"); const BASE="http://localhost:8123/";
const PAGE=fs.readFileSync(WEB+"/index.html","utf8");
const MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8")+"\n;(window.__snapSeed||[]).forEach(r=>{ window.__mock.store.snapshots[r.id]=r; });";
const MOCK_CEO=MOCK.replace('display_name:"Corp Dev 2", role:"corpdev"','display_name:"Dana Whitcombe", role:"ceo"');
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };
const cut=(a,b)=>{ const i=PAGE.indexOf(a), j=PAGE.indexOf(b); return PAGE.slice(i,j); };
// the page's pure blocks: the snapshot builder (for stored snapshots) and meeting mode's own helpers
const X=(()=>{ const ctx=vm.createContext({Intl,Date,Math,JSON,Number,String,Array,Object,Map,Set,isNaN});
  vm.runInContext(cut("// snapshot-report-begin","// snapshot-report-end")+"\n"+cut("// meeting-mode-begin","// meeting-mode-end")+"\n;this.X={snapBuild, mtOpening, mtOrder, mtKeep, mtWrapText};", ctx); return ctx.X; })();
const TZ="America/New_York", DAY=86400000, now=Date.now();
const iso=ms=>new Intl.DateTimeFormat("en-CA",{timeZone:TZ,year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(ms));   // the day in the page's time zone, whatever the machine's
const day=n=>iso(now+n*DAY);
const OLD=now-90*DAY;
const deal=(id,codename,target,stage,ev,extra={})=>["deals",id,{codename,target,type:"Acquisition",stage,ev,bankerIds:[],links:[],createdAt:OLD,updatedAt:now-DAY,...extra}];
const SEED=[
  deal("d1","Project Harbor","Calloway Insurance Co","Diligence",340,{nextStep:"Reserve review readout",nextStepDate:day(4),lead:"A. Chen",ownership:"Mutual",hq:"Hartford",priority:"High",ceoSummary:"Specialty casualty carrier; exclusive through the LOI.",keyRisks:"Reserve adequacy on older years.",
    introducedBy:"b1",bankerIds:["b1"],exclusivityDate:day(12),gwp:185,equity:200,stake:100,
    workstreams:[{id:"w1",due:day(-3),name:"Actuarial and reserves",note:"",owner:"M. Okafor",status:"At risk"},{id:"w2",due:"",name:"Legal",note:"",owner:"",status:"Done"}]}),
  deal("d2","Project Lumen","Tarrow Mutual","LOI",120,{nextStep:"Bid letter",nextStepDate:day(-2),lead:"M. Okafor"}),
  deal("d3","Project Summit","Northwind Holdings","Screening","",{nextStep:"Management call",nextStepDate:day(20),createdAt:now-2*DAY}),
  deal("d4","Project Cedar","Sample Program Co","NDA signed",60,{nextStepDate:day(45)}),
  deal("d5","Project Atlas","Westbrook Marine","On hold",80,{lookAgainDate:day(5),lookAgainWhy:"Seller may relaunch in spring"}),
  deal("d6","Project Quill","Orchard Re","Dead",50,{deadReason:"Price / valuation"}),
  deal("d7","Project Fen","Fenwick Specialty","Closed",30),
  ["bankers","b1",{name:"Ann Lee",firm:"Example Advisory LLC",relationship:"Active",followUpDate:day(3),followUpNote:"Ask about the spring pipeline"}],
  ["notes","n1",{kind:"Question",dealId:"d1",text:"What is the reserve risk range?",createdAt:now-DAY,authorId:"c1",authorName:"Dana Whitcombe"}],
  ["notes","n2",{kind:"Alert",dealId:"d2",text:"Opportunity alert sent",to:["team@example.test"],count:1,createdAt:now-2*DAY,authorId:"u2",authorName:"Corp Dev 1"}],
  ["notes","n3",{kind:"Update",dealId:"d1",text:"QoE draft received from the advisers",createdAt:now-3*DAY,authorId:"u2",authorName:"Corp Dev 1"}],
  ["settings","watchlist",{items:[{id:"wl1",name:"Brindle Mutual",what:"Regional mutual",why:"Could fit the Add track",add:day(-10),upd:day(-10),by:"Corp Dev 1",v:1}],removed:[]}]];
const ACTIVE_ORDER=["Project Summit","Project Cedar","Project Lumen","Project Harbor"];   // Screening, NDA signed, LOI, Diligence
const RULES={pipelineStages:["Screening","NDA signed","LOI","Diligence"], stageOrder:["Screening","NDA signed","LOI","Diligence","Closed","On hold","Dead"], missingEv:"x", stallDays:30, stallRule:"x", exits:"x", lateAfterMinutes:15};
const row=(id,name,stage,ev,extra={})=>({id,name,stage,track:"Acquire",ev,stageSince:null,createdAt:OLD,lastActivityAt:now-5*DAY,decisions:null,...extra});
function mk(kind, at, deals, o={}){
  const doc=JSON.parse(JSON.stringify(X.snapBuild({kind, label:kind==="manual"?(o.label||"Board"):"", tz:TZ, cutoff:at, capturedAt:at, capturedByName:"Corp Dev 1", rules:RULES, deals})));
  const ts=new Date(at).toISOString().replace("Z","+00:00"), id=o.id||(kind==="weekly"?"wk-"+doc.reportDate:"bl-seedboard1");
  const summary={kind, label:doc.label, week:kind==="weekly"?doc.reportDate:null, reportDate:doc.reportDate, cutoff:ts, tz:TZ, capturedAt:ts, late:false, lateMinutes:0, replaces:null, totals:doc.totals, deals:deals.length};
  return {id, doc, summary, created_at:ts, created_by:"u2"};
}
// a baseline six days ago (older) and a weekly snapshot two days ago (newer): the baseline is the default opening
const BASELINE=mk("manual", now-6*DAY, [row("d1","Project Harbor","Diligence",300), row("d2","Project Lumen","NDA signed",120), row("d6","Project Quill","Screening",50), row("d9","Project Old","Screening",70)], {label:"Board, 8 Dec"});
const WEEKLY=mk("weekly", now-2*DAY, [row("d1","Project Harbor","Diligence",340), row("d2","Project Lumen","LOI",120), row("d4","Project Cedar","NDA signed",60)]);
const R=(ask, deadline)=>({ask, recommendation:"Approve: "+ask.toLowerCase(), owner:"A. Chen", deadline:deadline||"", material:{text:"IC memo v3", links:[]}});
const QUEUE=[["d1", R("Extend exclusivity", day(3))], ["d2", R("Approve the LOI", day(-5))], ["d3", R("Hire the actuarial adviser", "")]];
const QUEUE_ORDER=["Approve the LOI","Extend exclusivity","Hire the actuarial adviser"];   // overdue, nearest deadline, none
const QUEUE_WAITING=QUEUE_ORDER.slice(0,2);   // with the third decided (opts.decide)

(async()=>{
  // ---- the pure block, under Node
  const L=[{id:"wk-a",summary:{kind:"weekly",capturedAt:"2026-12-11T22:00:00Z",cutoff:"2026-12-11T22:00:00Z"}},{id:"bl-1",summary:{kind:"manual",capturedAt:"2026-12-01T15:00:00Z"}},{id:"bl-2",summary:{kind:"manual",capturedAt:"2026-12-08T15:00:00Z"}},{id:"wk-b",summary:{kind:"weekly",capturedAt:"2026-12-04T22:00:00Z",cutoff:"2026-12-04T22:00:00Z"}}];
  ok("pure: the latest baseline is the opening, even with a later weekly snapshot", X.mtOpening(L)==="bl-2");
  ok("pure: without a baseline, the latest weekly snapshot (by its cutoff)", X.mtOpening(L.filter(r=>r.summary.kind==="weekly"))==="wk-a" && X.mtOpening([])===null && X.mtOpening(null)===null);
  ok("pure: the screens' order", JSON.stringify(X.mtOrder({decisions:true, changes:false, deals:["a","b"]}))===JSON.stringify(["decisions","coming","deal:a","deal:b","wrap"]) && JSON.stringify(X.mtOrder({deals:[]}))===JSON.stringify(["coming","wrap"]));
  const was=["decisions","coming","deal:a","deal:b","deal:c","wrap"];
  ok("pure: the same screen when it is still there", X.mtKeep(was, 3, ["decisions","changes","coming","deal:a","deal:b","deal:c","wrap"])===4);
  ok("pure: the next screen when the current one went", X.mtKeep(was, 3, ["decisions","coming","deal:a","deal:c","wrap"])===3 && X.mtKeep(was, 4, ["decisions","coming","deal:a","deal:b","wrap"])===4);
  ok("pure: several gone, and an empty list", X.mtKeep(was, 2, ["decisions","coming","wrap"])===2 && X.mtKeep(was, 0, [])===0);
  const wt=X.mtWrapText({title:"Meeting wrap-up, 14 Dec 2026", asOf:"14 Dec 2026 10:00", decisions:[{deal:"Project Harbor", ask:"Extend exclusivity.", rec:"", owner:"A. Chen", due:"17 Dec", state:""}], follow:["Project Harbor (Calloway Insurance Co)"]});
  ok("pure: the wrap-up text (n/d for missing, no doubled full stops)", /^Meeting wrap-up, 14 Dec 2026\n\nDecisions shown \(1\)\n- Project Harbor: Extend exclusivity\. Corp Dev recommends: n\/d\. Owner: A\. Chen\. Deadline: 17 Dec\.\n\nTo follow up \(1\)\n- Project Harbor \(Calloway Insurance Co\)\n\nFrom the Corp Dev deal tracker as of 14 Dec 2026 10:00\. Nothing was recorded by the meeting\.$/.test(wt), wt);
  ok("pure: empty lists say None", /Decisions shown \(0\)\nNone\.\n\nTo follow up \(0\)\nNone\./.test(X.mtWrapText({title:"x", asOf:"y", decisions:[], follow:[]})));
  ok("page: no em dash in the section, and the switch is on", !/—/.test(cut("/* ---------- meeting mode","/* ---------- the trash")) && /const MEETING_MODE=true;/.test(PAGE));

  const b=await chromium.launch(); const errs=[], stray=[];
  async function pg(opts={}){
    const ctx=await b.newContext({viewport:opts.vp||{width:1440,height:900}, timezoneId:TZ});
    const p=await ctx.newPage(); p.on("pageerror",e=>errs.push(String(e)));
    let html=opts.page||PAGE;
    await ctx.route("**/*",r=>{ const u=r.request().url();
      if(/supabase\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:opts.ceo?MOCK_CEO:MOCK});
      if(/config\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:'window.DEALDESK_CONFIG={supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k"};'});
      if(u.startsWith(BASE)) return r.fulfill({contentType:"text/html",body:html});
      if(/google\.com\/s2\/favicons/.test(u)) return r.fulfill({status:404,body:""});
      if(/^https:\/\/cdn\.jsdelivr\.net\//.test(u)) return r.fulfill({status:404,body:""});
      stray.push(u); return r.fulfill({status:404,body:""}); });
    const seed=opts.seed||SEED;
    await p.addInitScript(([s,o])=>{ window.__seed=s; if(o.noDec) window.__noDecisions=true; if(o.snaps){ window.__snapshots=true; window.__snapSeed=o.snapSeed; }
      Object.defineProperty(navigator,"clipboard",{value:{writeText:async x=>{ window.__copied=x; }}, configurable:true}); },
      [seed.filter(x=>x[0]!=="profiles"), {noDec:!!opts.noDec, snaps:opts.snaps!==false && !opts.noSnap, snapSeed:opts.snapSeed||[BASELINE, WEEKLY]}]);
    await p.goto(BASE+(opts.hash||"#ceo")); await p.waitForTimeout(500);
    await p.evaluate(()=>{ window.__mock.store.profiles.c1={id:"c1", username:"ceo2", display_name:"Dana Whitcombe", role:"ceo"}; });
    if(!opts.noDec && opts.reqs!==false) await p.evaluate(rs=>{ for(const [deal,f] of rs) window.__mock.decisionAs("u2","decision_request",{p_deal:deal,p_fields:f}); }, opts.reqs||QUEUE);
    if(opts.decide) await p.evaluate(()=>{ const x=Object.values(window.__mock.store.decisions).find(r=>r.doc.ask==="Hire the actuarial adviser");
      window.__mock.decisionAs("u2","decision_record",{p_id:x.id, p_expected:x.updated_at, p_outcome:{outcome:"approve", decisionMaker:"Dana Whitcombe", rationale:"Needed for the reserve work"}}); });
    await p.evaluate(()=>dcLoad()); await p.waitForTimeout(200);
    return p; }
  const txt=(p,sel)=>p.innerText(sel).then(t=>(t||"").replace(/\s+/g," ").trim()).catch(()=>"");
  const shot=async(p,name)=>{ await p.waitForTimeout(150); await p.screenshot({path:path.join(OUTDIR,name)}); };
  const state=p=>p.evaluate(()=>S.mt ? {i:S.mt.i, keys:S.mt.keys.slice(), n:S.mt.keys.length, prog:(document.getElementById("mtProg")||{}).textContent||"", k:(document.querySelector("#mtBody .mtscr")||{dataset:{}}).dataset.k, h:(document.querySelector("#mtBody .mtscr h2")||{}).textContent||"", hash:location.hash, active:document.activeElement&&(document.activeElement.id||document.activeElement.tagName)} : null);
  const key=async(p,k)=>{ await p.keyboard.press(k); await p.waitForTimeout(60); };
  // every write and rpc the page makes from now on: a spy on supabase-js's calls, plus the mock's own log
  const spy=p=>p.evaluate(()=>{ window.__w=[]; const sb=S.sb, rpc=sb.rpc.bind(sb), from=sb.from.bind(sb);
    sb.rpc=(fn,a)=>{ window.__w.push("rpc:"+fn); return rpc(fn,a); };
    sb.from=t=>{ const q=from(t); for(const m of ["insert","update","upsert","delete"]) if(typeof q[m]==="function"){ const g=q[m].bind(q); q[m]=(...x)=>{ window.__w.push(t+":"+m); return g(...x); }; } return q; };
    window.__log0=window.__mock.log.length; window.__reads0=window.__mock.reads.length; window.__rpcs0=(window.__mock.rpcs||[]).length; });
  const spied=p=>p.evaluate(()=>({calls:window.__w.slice(), log:window.__mock.log.slice(window.__log0), rpcs:(window.__mock.rpcs||[]).slice(window.__rpcs0), reads:[...new Set(window.__mock.reads.slice(window.__reads0).map(r=>r.table))]}));
  const walk=async p=>{ const seen=[]; const n=(await state(p)).n; for(let i=0;i<n;i++){ const s=await state(p); seen.push({k:s.k, h:s.h, text:await txt(p,"#mtBody"), html:await p.innerHTML("#mtRoot")}); await key(p,"ArrowRight"); } return seen; };

  // ---- 1. Corp Dev at 1440: the whole meeting
  let p=await pg({decide:true});
  ok("Corp Dev: Start meeting on the CEO view and on the Deals tab", !!(await p.$("#mtStart")) && await p.evaluate(()=>{ location.hash="#deals"; return new Promise(r=>setTimeout(()=>r(!!document.getElementById("mtStartDeals")),200)); }));
  await p.evaluate(()=>{ location.hash="#ceo"; }); await p.waitForTimeout(200);
  await spy(p);
  await p.click("#mtStart"); await p.waitForTimeout(300);
  let s=await state(p);
  const nCorp=3+ACTIVE_ORDER.length+1;   // decisions, changes, coming, 4 deals, wrap
  ok("Corp Dev: the meeting opens on screen 1 of all of them, the heading focused", s && s.i===0 && s.n===nCorp && s.prog===`1 of ${nCorp}` && s.k==="decisions" && s.active==="mtH0" && s.hash==="#meeting/1", s);
  ok("Corp Dev: the screens in order (deals in the page's default order)", JSON.stringify(s.keys)===JSON.stringify(["decisions","changes","coming","deal:d3","deal:d4","deal:d2","deal:d1","wrap"]), s.keys);
  ok("full screen where the browser allows it (the whole page), else a full-window overlay; the page behind inert", await p.evaluate(()=>{ const r=document.querySelector("#mtRoot .mt").getBoundingClientRect(); return (document.fullscreenElement===document.documentElement || (!document.fullscreenElement && !S.mt.fs)) && r.top===0 && r.left===0 && Math.round(r.width)===window.innerWidth && Math.round(r.height)===window.innerHeight && document.querySelector("main").inert && document.querySelector("header.top").inert && document.body.classList.contains("mt-on"); }));
  const dcText=await txt(p,"#mtBody");
  const order=await p.$$eval("#mtBody .mtdcl li .mtask",x=>x.map(e=>e.textContent));
  ok("1. decisions: open and reopened requests in the queue's order, overdue first", JSON.stringify(order)===JSON.stringify(QUEUE_WAITING) && /^Decisions needed \(2\)/.test(dcText), {order, dcText});
  ok("1. decisions: recommendation, owner, deadline, overdue", /Corp Dev recommends Approve: approve the loi/i.test(dcText) && /Owner A\. Chen/.test(dcText) && /Overdue by 5 days/.test(dcText) && /Deadline \d+ Dec/.test(dcText), dcText);
  ok("1. decisions: the decided one is not on screen 1", !/Hire the actuarial/.test(dcText));
  await shot(p,"meeting-corpdev-decisions.png");
  await key(p,"ArrowRight"); s=await state(p);
  const chText=await txt(p,"#mtBody");
  ok("2. what changed: the baseline is the opening by default (over the later weekly snapshot)", s.k==="changes" && await p.$eval("#mt_open",e=>e.value)==="bl-seedboard1" && /Board, 8 Dec/.test(await p.$eval("#mt_open",e=>e.selectedOptions[0].textContent)), s);
  ok("2. what changed: opening and closing pipeline EV ($M)", /\$540M Opening pipeline EV 4 deals/.test(chText) && /\$520M Pipeline EV now 4 deals; 1 with no EV/.test(chText), chText);
  ok("2. what changed: new, reopened, advances, valuation changes, exits by reason", /1 New/.test(chText) && /1 Reopened/.test(chText) && /1 Advances/.test(chText) && /1 Valuation changes/.test(chText) && /2 Exits/.test(chText)
    && /Advances \(1\) Project Lumen NDA signed to LOI/.test(chText) && /Project Harbor \$300M to \$340M \(\+\$340M\)|Project Harbor \$300M to \$340M \(\+\$40M\)/.test(chText) && /Dropped: Price \/ valuation: Project Quill/.test(chText) && /No longer in the tracker: Project Old/.test(chText), chText);
  ok("2. what changed: the now side is in memory only (no snapshot saved)", (await spied(p)).log.length===0 && await p.evaluate(()=>Object.keys(window.__mock.store.snapshots).length)===2);
  await p.selectOption("#mt_open", WEEKLY.id); await p.waitForTimeout(250);
  const chW=await txt(p,"#mtBody");
  ok("2. another opening can be chosen: the weekly snapshot (its doc read as the page reads it)", /\$520M Opening pipeline EV 3 deals/.test(chW) && /0 Exits/.test(chW) && (await state(p)).k==="changes" && await p.evaluate(()=>document.activeElement.id)==="mt_open", chW);
  await p.selectOption("#mt_open", BASELINE.id); await p.waitForTimeout(150);
  await shot(p,"meeting-corpdev-changes.png");
  await p.focus("#mtH1"); await key(p,"ArrowRight"); s=await state(p);
  const coText=await txt(p,"#mtBody");
  ok("3. coming up: next steps, key dates, decision deadlines, late workstreams, follow-ups (Corp Dev)", s.k==="coming" && /Project Harbor: Reserve review readout/.test(coText) && /Project Harbor: Exclusivity ends/.test(coText)
    && /Project Harbor: Extend exclusivity Decision due/.test(coText) && /Project Lumen: Approve the LOI Decision due/.test(coText) && /Project Harbor: Actuarial and reserves, at risk \(M\. Okafor\) Diligence/.test(coText)
    && /Ann Lee: Ask about the spring pipeline Banker follow-up/.test(coText) && /Project Atlas: Seller may relaunch in spring Look again/.test(coText) && /Project Summit: Management call/.test(coText), coText);
  ok("3. coming up: nothing past 30 days, late ones first", !/Project Cedar/.test(coText) && /^Coming up in the next 30 days \d+ late or overdue, listed first\. Late Project Lumen/.test(coText), coText);
  const deals=[];
  for(let i=0;i<ACTIVE_ORDER.length;i++){ await key(p,"ArrowRight"); s=await state(p); deals.push({h:s.h, k:s.k, text:await txt(p,"#mtBody")}); }
  ok("4. one screen per active deal, in the default order (no parked, dropped, closed or watchlist deals)", JSON.stringify(deals.map(x=>x.h))===JSON.stringify(ACTIVE_ORDER) && !/Brindle|Project Atlas|Project Quill|Project Fen/.test(deals.map(x=>x.text).join(" ")), deals.map(x=>x.h));
  const hb=deals[3].text;
  ok("4. a deal: codename, target, stage, EV, next step and date; no Deal lead tile (SHOW_DEAL_LEAD off)", /^Project Harbor Calloway Insurance Co External/.test(hb) && /\$340M Valuation/.test(hb) && /Diligence/.test(hb) && /Next step Reserve review readout Due /.test(hb) && !/Deal lead/.test(hb), hb);
  ok("4. a deal: the one-pager's title, facts and metrics", /Project Harbor: In diligence; next, reserve review readout by /.test(hb) && /Ownership: Mutual \| HQ: Hartford \| Priority: High/.test(hb) && /GWP \(\$M\) 185/.test(hb) && /P\/BV \(derived\) 1\.70x/.test(hb), hb);
  ok("4. a deal: open CEO questions, workstreams, decisions summary, key dates", /Open CEO questions \(1\) What is the reserve risk range\? Dana Whitcombe/.test(hb) && /Diligence 1 of 2 done, 1 at risk; 1 late/.test(hb) && /Decisions 1 request, 1 waiting/.test(hb) && /Waiting Extend exclusivity Last: requested/.test(hb) && /Next key dates Exclusivity ends/.test(hb), hb);
  ok("4. a deal: no notes, alert, banker or introduction on screen", !/QoE draft|Opportunity alert|Ann Lee|Example Advisory|Introduced/.test(hb), hb);
  ok("4. an overdue next step and a decided request read as such", /Overdue: due /.test(deals[2].text) && /Decisions 1 request, 1 waiting Waiting Approve the LOI Overdue by 5 days/.test(deals[2].text) && /Decided Hire the actuarial adviser Last: decided: Approve, by Dana Whitcombe/.test(deals[0].text), [deals[2].text, deals[0].text]);
  await shot(p,"meeting-corpdev-deal.png");
  // the drawer over the meeting, and back
  await p.click('#mtBody [data-act="mt-deal"]'); await p.waitForTimeout(300);
  ok("the deal's usual drawer opens over the meeting (its heading focused), the meeting stays", await p.evaluate(()=>S.drawer && S.drawer.kind==="view-deal" && S.drawer.id==="d1" && !!S.mt && document.activeElement.id==="drTitle" && getComputedStyle(document.querySelector("#drawerRoot .drawer")).zIndex>getComputedStyle(document.querySelector("#mtRoot .mt")).zIndex) && (await state(p)).hash==="#meeting/7");
  await shot(p,"meeting-corpdev-drawer.png");
  await key(p,"ArrowRight");
  ok("arrows don't step the meeting while the drawer is open", (await state(p)).i===6);
  await key(p,"Escape"); await p.waitForTimeout(150); s=await state(p);
  ok("Escape closes the drawer only: back on the same screen, focus on Open the deal", s && s.i===6 && s.k==="deal:d1" && await p.evaluate(()=>!S.drawer && document.activeElement.dataset.act==="mt-deal" && document.activeElement.dataset.id==="d1") && s.hash==="#meeting/7", s);
  const w0=await spied(p);
  ok("Corp Dev: up to here the meeting wrote nothing and called no function (reads are the page's own)", w0.calls.length===0 && w0.log.length===0 && w0.rpcs.length===0 && w0.reads.every(t=>["deals","bankers","notes","decisions","decision_events","snapshots","history","profiles"].includes(t)), w0);
  // ticks, then live data (Corp Dev 1's save and move to the trash are in the mock's log; the page's own calls aren't)
  await p.check('#mtBody input[data-mtk="deal:d1"]');
  await p.evaluate(()=>window.__mock.otherSave("deals","d1",{nextStep:"Reserve review moved to Thursday"})); await p.waitForTimeout(900); s=await state(p);
  ok("someone else's save: the screen redraws in place, position and tick kept", s.i===6 && s.k==="deal:d1" && /Reserve review moved to Thursday/.test(await txt(p,"#mtBody")) && await p.isChecked('#mtBody input[data-mtk="deal:d1"]'), s);
  await key(p,"ArrowLeft"); await p.check('#mtBody input[data-mtk="deal:d2"]');
  await p.evaluate(()=>window.__mock.otherArchive("deal","d2")); await p.waitForTimeout(1200); s=await state(p);
  ok("a deal moved to the trash: its screen goes, the meeting stands on the next one", s.n===nCorp-1 && s.k==="deal:d1" && s.i===5 && s.prog===`6 of ${nCorp-1}` && !s.keys.includes("deal:d2") && s.hash==="#meeting/6", s);
  ok("…and says so to a screen reader", /Project Lumen is no longer in the pipeline\. Now showing Project Harbor, 6 of 7\./.test(await txt(p,"#mtLive")));
  await key(p,"End"); s=await state(p);
  const wr=await txt(p,"#mtBody");
  ok("5. wrap-up: the decisions shown and the ticked screens", s.k==="wrap" && /Decisions shown \(2\)/.test(wr) && /Project Lumen: Approve the LOI/.test(wr) && /No longer in the tracker/.test(wr) && /To follow up \(2\) Project Harbor \(Calloway Insurance Co\) Project Lumen \(Tarrow Mutual\)/.test(wr) && !(await p.$('#mtBody input[data-mtk="wrap"]')), wr);
  await p.click('#mtBody [data-act="mt-copy"]'); await p.waitForTimeout(150);
  const copied=await p.evaluate(()=>window.__copied||"");
  ok("Copy as text: the wrap-up as plain text", /^Meeting wrap-up, /.test(copied) && /\nDecisions shown \(2\)\n- Project Lumen: Approve the LOI\. Corp Dev recommends: Approve: approve the loi\. Owner: A\. Chen\. Deadline: .*overdue by 5 days\. No longer in the tracker\.\n/.test(copied) && /\nTo follow up \(2\)\n- Project Harbor \(Calloway Insurance Co\)\n- Project Lumen \(Tarrow Mutual\)\n/.test(copied) && !/<|—/.test(copied), copied);
  await shot(p,"meeting-corpdev-wrap.png");
  const w1=await spied(p);
  ok("Corp Dev: the whole meeting wrote nothing and called no function; only Corp Dev 1's move to the trash is in the log", w1.calls.length===0 && JSON.stringify(w1.log.map(x=>x.op))==='["archive"]' && w1.rpcs.length===0 && w1.reads.every(t=>["deals","bankers","notes","decisions","decision_events","snapshots","history","profiles","archives"].includes(t)), w1);
  await key(p,"Escape"); await p.waitForTimeout(150);
  ok("Escape leaves: back to where you were (the CEO view), focus on Start meeting, the page live again", await p.evaluate(()=>!S.mt && location.hash==="#ceo" && document.activeElement.id==="mtStart" && !document.querySelector("main").inert && !document.body.classList.contains("mt-on") && !document.querySelector("#mtRoot .mt") && !document.fullscreenElement));
  await p.close();

  // ---- 2. the keyboard path, end to end (Corp Dev, from the Deals tab)
  p=await pg({hash:"#deals"});
  await spy(p);
  await p.focus("#mtStartDeals"); await key(p,"Enter"); await p.waitForTimeout(200);
  const path0=[]; const at=async()=>{ const x=await state(p); path0.push(x.i); return x; };
  s=await at();
  ok("keyboard: Enter on Start meeting opens it, heading focused", s && s.i===0 && s.active==="mtH0", s);
  await key(p,"ArrowRight"); await at(); await key(p,"PageDown"); await at(); await key(p,"PageUp"); await at(); await key(p,"End"); s=await at(); await key(p,"ArrowRight"); await at(); await key(p,"Home"); await at(); await key(p,"ArrowLeft"); s=await at();
  ok("keyboard: Right, Page Down, Page Up, End (and no further), Home (and no further)", JSON.stringify(path0)===JSON.stringify([0,1,2,1,7,7,0,0]), path0);
  ok("keyboard: every step focuses the screen's heading and updates the address", s.active==="mtH0" && s.hash==="#meeting/1" && await p.evaluate(()=>document.activeElement.tagName==="H2"));
  const tabs=[]; for(let i=0;i<8;i++){ await key(p,"Tab"); tabs.push(await p.evaluate(()=>{ const a=document.activeElement; return !!a.closest("#mtRoot .mt") ? (a.dataset.act||a.dataset.mtk||a.id||a.tagName) : "OUT:"+(a.id||a.tagName); })); }
  ok("keyboard: Tab goes round the meeting's controls and never behind it", tabs.every(t=>!/^OUT/.test(t)) && tabs.includes("mt-next") && tabs.includes("mt-leave") && tabs.includes("decisions"), tabs);
  await p.focus('#mtRoot [data-act="mt-next"]'); await key(p,"Space"); s=await state(p);
  ok("keyboard: the Next button works from the keyboard", s.i===1, s);
  await key(p,"Control+k"); await p.waitForTimeout(100);
  ok("keyboard: the page's own shortcuts don't run under the meeting (Quick find stays shut)", await p.evaluate(()=>!S.qf));
  await key(p,"Escape"); await p.waitForTimeout(120);
  ok("keyboard: Escape returns to the Deals tab with focus on its Start meeting", await p.evaluate(()=>!S.mt && location.hash==="#deals" && document.activeElement.id==="mtStartDeals"));
  const w2=await spied(p);
  ok("keyboard path: nothing written, no function called", w2.calls.length===0 && w2.log.length===0 && w2.rpcs.length===0, w2);
  // deep links
  await p.evaluate(()=>{ location.hash="#meeting/3"; }); await p.waitForTimeout(300); s=await state(p);
  ok("#meeting/3 opens the meeting on screen 3", s && s.i===2 && s.k==="coming" && s.hash==="#meeting/3", s);
  await key(p,"Escape");
  await p.evaluate(()=>{ location.hash="#meeting"; }); await p.waitForTimeout(300); s=await state(p);
  ok("#meeting opens it on screen 1; another view's address ends it", s && s.i===0 && await p.evaluate(()=>{ location.hash="#deals"; return new Promise(r=>setTimeout(()=>r(!S.mt && S.view==="deals" && !document.querySelector("main").inert),250)); }), s);
  await p.evaluate(()=>{ location.hash="#meeting/2"; }); await p.waitForTimeout(300);
  await p.evaluate(()=>forgetSession()); await p.waitForTimeout(100);
  ok("sign-out clears the meeting (state, overlay, page behind)", await p.evaluate(()=>S.mt===null && S.mtPending===null && !document.querySelector("#mtRoot .mt") && !document.body.classList.contains("mt-on") && !document.querySelector("main").inert));
  await p.close();
  p=await pg({hash:"#meeting/4"}); await p.waitForTimeout(400); s=await state(p);
  ok("a new tab on #meeting/4 opens the meeting there once the tracker has loaded", s && s.i===3 && s.k==="deal:d3" && await p.evaluate(()=>S.view)==="deals", s);
  await p.close();

  // ---- 3. the CEO at 1440: only what the CEO sees elsewhere
  p=await pg({ceo:true, decide:true});
  ok("CEO: Start meeting on the dashboard", !!(await p.$("#mtStart")) && await p.evaluate(()=>isCEO()));
  await spy(p);
  await p.click("#mtStart"); await p.waitForTimeout(300); s=await state(p);
  const nCeo=2+ACTIVE_ORDER.length+1;   // decisions, coming, 4 deals, wrap: no weekly report (SNAP_CEO off), saying nothing
  ok("CEO: the screens (no weekly report, nothing said about it)", s.n===nCeo && JSON.stringify(s.keys)===JSON.stringify(["decisions","coming","deal:d3","deal:d4","deal:d2","deal:d1","wrap"]) && !(await p.$("#mtBody .mtnote")), s);
  await shot(p,"meeting-ceo-decisions.png");
  const ceo=await walk(p);
  const all=ceo.map(x=>x.text).join(" | "), allHtml=ceo.map(x=>x.html).join("");
  ok("CEO: decisions and deals as on the CEO's page", /Approve the LOI/.test(all) && /What is the reserve risk range\?/.test(all) && /Diligence 1 of 2 done/.test(all), all.slice(0,400));
  ok("CEO: by text, no weekly report, follow-up dates, banker, introduction, Alert note, trash or notes", !/snapshot|weekly|baseline|What changed|Opening pipeline/i.test(all) && !/Ann Lee|Example Advisory|spring pipeline|Banker follow-up|Look again|Seller may relaunch|Introduced|Opportunity alert|QoE draft|trash/i.test(all), all);
  ok("CEO: by element, none of them either", !/id="mt_open"|data-k="changes"|data-act="trash|data-act="snap|class="mtnote"|data-act="dc-form"|data-act="dc-respond"|fu-|bx-|wl-/.test(allHtml));
  ok("CEO: no snapshot request at all", !(await spied(p)).reads.some(t=>/^snapshot/.test(t)));
  await p.evaluate(()=>{ S.mt.i=4; }); await key(p,"Home"); await key(p,"End"); await key(p,"ArrowLeft");
  await p.click('#mtBody [data-act="mt-deal"]'); await p.waitForTimeout(300);
  ok("CEO: Open the deal is the CEO's read-only drawer", await p.evaluate(()=>S.drawer && S.drawer.kind==="view-deal" && !document.querySelector('#drawerRoot [data-act="edit-deal"]') && !document.querySelector('#drawerRoot [data-act^="trash"],#drawerRoot [data-act^="del-"]')));
  await p.click('#drawerRoot .drawer-f [data-act="close"]'); await p.waitForTimeout(150);
  ok("CEO: closing the drawer returns to the same screen", (await state(p)).k==="deal:d1" && await p.evaluate(()=>document.activeElement.dataset.act==="mt-deal"));
  await p.check('#mtBody input[data-mtk="deal:d1"]'); await key(p,"End");
  await p.click('#mtBody [data-act="mt-copy"]'); await p.waitForTimeout(100);
  const cc=await p.evaluate(()=>window.__copied||"");
  ok("CEO: Copy as text", /Decisions shown \(2\)/.test(cc) && /- Project Harbor \(Calloway Insurance Co\)/.test(cc) && !/Ann Lee|snapshot/i.test(cc), cc);
  await shot(p,"meeting-ceo-wrap.png");
  const w3=await spied(p);
  ok("CEO: the meeting wrote nothing and called no function", w3.calls.length===0 && w3.log.length===0 && w3.rpcs.length===0, w3);
  await key(p,"Escape"); await p.close();

  // ---- 4. phone width, both roles: one scrolling list of the same screens
  for(const ceoRole of [false, true]){
    p=await pg({ceo:ceoRole, vp:{width:390,height:844}});
    await spy(p);
    await p.click("#mtStart"); await p.waitForTimeout(300);
    const ph=await p.evaluate(()=>({n:S.mt.keys.length, shown:document.querySelectorAll("#mtBody .mtscr").length, wide:document.documentElement.scrollWidth<=window.innerWidth && [...document.querySelectorAll("#mtBody, #mtBody .mtscr")].every(x=>x.scrollWidth<=x.clientWidth+1), fs:!!document.fullscreenElement}));
    const who=ceoRole?"CEO":"Corp Dev";
    ok(`${who} at 390: every screen in one list, no sideways scroll, no full screen`, ph.n===ph.shown && ph.n===(ceoRole?nCeo:nCorp) && ph.wide && !ph.fs, ph);
    await shot(p,`meeting-${ceoRole?"ceo":"corpdev"}-phone.png`);
    await key(p,"End"); await p.waitForTimeout(200);
    ok(`${who} at 390: End scrolls to the wrap-up and focuses its heading`, await p.evaluate(()=>{ const h=document.activeElement; const r=h.getBoundingClientRect(); return h.tagName==="H2" && h.textContent==="Wrap-up" && r.top>=0 && r.top<window.innerHeight; }));
    await p.evaluate(()=>{ const b=document.getElementById("mtBody"), x=b.querySelectorAll(".mtscr")[3]; b.scrollTop+=x.getBoundingClientRect().top-b.getBoundingClientRect().top; });
    await p.click('#mtRoot [data-act="mt-next"]'); await p.waitForTimeout(150);
    ok(`${who} at 390: Next steps on from the screen scrolled into view`, await p.evaluate(()=>document.activeElement.id==="mtH4" && S.mt.i===4 && location.hash==="#meeting/5"));
    await shot(p,`meeting-${ceoRole?"ceo":"corpdev"}-phone-deal.png`);
    const w4=await spied(p);
    ok(`${who} at 390: nothing written`, w4.calls.length===0 && w4.log.length===0, w4);
    await p.close();
  }

  // ---- 5. an empty tracker; no decisions; 0013 and 0014 missing
  p=await pg({seed:[["profiles","c1",null]], reqs:false, noSnap:true});
  await p.click("#mtStart"); await p.waitForTimeout(300); s=await state(p);
  ok("an empty tracker: decisions (none), coming up (nothing), wrap-up; no example deals", JSON.stringify(s.keys)===JSON.stringify(["decisions","coming","wrap"]) && /Nothing is waiting for a decision\./.test(await txt(p,"#mtBody")) && /Weekly snapshots aren't set up in this tracker yet \(migration 0013\)/.test(await txt(p,"#mtBody")), {s, t:await txt(p,"#mtBody")});
  await key(p,"ArrowRight");
  ok("an empty tracker: nothing coming up", /Nothing is due in the next 30 days, and nothing is late\./.test(await txt(p,"#mtBody")) && !/Example|Project Harbor|Project Summit/.test(await p.innerHTML("#mtRoot")));
  await p.close();
  p=await pg({reqs:false});
  await p.click("#mtStart"); await p.waitForTimeout(300); s=await state(p);
  ok("no decisions: the first screen says nothing is waiting", s.k==="decisions" && /^Decisions needed Nothing is waiting for a decision\./.test(await txt(p,"#mtBody")), await txt(p,"#mtBody"));
  await p.close();
  p=await pg({noSnap:true});
  await p.click("#mtStart"); await p.waitForTimeout(300); s=await state(p);
  ok("0013 not installed: one line on the first screen, no what-changed step", !s.keys.includes("changes") && s.k==="decisions" && /Weekly snapshots aren't set up in this tracker yet \(migration 0013\), so what changed since the last meeting is left out\./.test(await txt(p,"#mtBody .mtnote")), s);
  await p.close();
  p=await pg({snapSeed:[]});
  await p.click("#mtStart"); await p.waitForTimeout(300); s=await state(p);
  ok("0013 installed, no snapshot yet: one line, no what-changed step", !s.keys.includes("changes") && /No weekly snapshot or baseline has been captured yet/.test(await txt(p,"#mtBody .mtnote")), s);
  await p.close();
  p=await pg({noDec:true});
  await p.click("#mtStart"); await p.waitForTimeout(300); s=await state(p);
  ok("0014 not installed: one line, the meeting starts at what changed", !s.keys.includes("decisions") && s.k==="changes" && /Decision requests aren't set up in this tracker yet \(migration 0014\)/.test(await txt(p,"#mtBody .mtnote")) && !/Decision due/.test(JSON.stringify(await walk(p))), s);
  await p.close();
  p=await pg({noDec:true, noSnap:true});
  await p.click("#mtStart"); await p.waitForTimeout(300); s=await state(p);
  ok("0013 and 0014 not installed: both lines, the meeting starts at coming up", s.k==="coming" && (await p.$$("#mtBody .mtnote")).length===2 && s.n===2+ACTIVE_ORDER.length, s);
  await p.close();
  p=await pg({ceo:true, page:PAGE.replace("const SNAP_CEO = false;","const SNAP_CEO = true;")});
  await p.click("#mtStart"); await p.waitForTimeout(300); s=await state(p);
  ok("the CEO with SNAP_CEO on in the page but the database closed to the CEO: no weekly step, nothing said", !s.keys.includes("changes") && !(await p.$("#mtBody .mtnote")), s);
  await p.close();
  p=await pg({noDec:true, noSnap:true, ceo:true});
  await p.click("#mtStart"); await p.waitForTimeout(300); s=await state(p);
  ok("the CEO, 0013 and 0014 not installed: nothing said about either", s.k==="coming" && !(await p.$("#mtBody .mtnote")) && !/0013|0014|migration/.test(await txt(p,"#mtRoot")), s);
  await p.close();

  // hostile text in every field the meeting draws is shown as text
  const HOSTILE='<img src=x onerror="window.__xss=1">Price & "terms"';
  p=await pg({seed:SEED.map(r=>r[1]==="d1" ? ["deals","d1",{...r[2], codename:HOSTILE, target:HOSTILE, nextStep:HOSTILE, ceoSummary:HOSTILE, keyRisks:HOSTILE, ownership:HOSTILE, lead:HOSTILE, workstreams:[{id:"w1",due:day(-3),name:HOSTILE,note:"",owner:HOSTILE,status:"Blocked"}]}] : r[1]==="n1" ? ["notes","n1",{...r[2], text:HOSTILE}] : r), reqs:[["d1", {...R(HOSTILE, day(2)), owner:HOSTILE}]]});
  await p.click("#mtStart"); await p.waitForTimeout(300);
  const hw=await walk(p);
  ok("hostile text in every drawn field stays text", await p.evaluate(()=>window.__xss===undefined) && hw.filter(x=>x.text.includes('<img src=x onerror="window.__xss=1">Price & "terms"')).length>=4 && !hw.some(x=>/<img src=x/.test(x.html)), hw.map(x=>x.k));
  await key(p,"Escape"); await p.close();

  // ---- 6. MEETING_MODE off; What's new
  p=await pg({page:PAGE.replace("const MEETING_MODE=true;","const MEETING_MODE=false;")});
  ok("MEETING_MODE off: no Start meeting on the CEO view or the Deals tab", !(await p.$("#mtStart")) && await p.evaluate(()=>{ location.hash="#deals"; return new Promise(r=>setTimeout(()=>r(!document.getElementById("mtStartDeals")),200)); }));
  await p.evaluate(()=>{ location.hash="#meeting/2"; }); await p.waitForTimeout(250);
  ok("MEETING_MODE off: #meeting opens no meeting, and What's new has no entry", await p.evaluate(()=>!S.mt && !document.querySelector("#mtRoot .mt") && !WHATS_NEW.some(e=>e.title==="Meeting mode") && S.view==="ceo"));
  await p.close();
  p=await pg();
  ok("What's new: a well-formed entry for each login (the CEO's without the weekly report or the Deals tab), with Show me", await p.evaluate(()=>{ const m=WHATS_NEW.filter(e=>e.title==="Meeting mode"); const c=m.find(e=>e.roles.join()==="ceo"), d=m.find(e=>e.roles.join()==="corpdev");
    return m.length===2 && !!c && !!d && !wnCheck(WHATS_NEW).length && wnGroups("ceo").some(g=>g[1].includes(c)) && wnGroups("corpdev").some(g=>g[1].includes(d)) && !/weekly|snapshot|Deals tab/i.test(c.text+c.where) && /baseline or weekly snapshot/.test(d.text) && wnCan("meeting"); }), await p.evaluate(()=>wnCheck(WHATS_NEW)));
  await p.evaluate(()=>{ wnOpen(); }); await p.waitForTimeout(150); await p.click('[data-act="wn-show"][data-k="meeting"]'); await p.waitForTimeout(300);
  ok("What's new: Show me lands on Start meeting", await p.evaluate(()=>document.activeElement.id==="mtStart" && location.hash==="#ceo"));
  await p.close();

  await b.close();
  ok("no page errors", !errs.length, errs.slice(0,5));
  ok("no stray requests", !stray.length, stray.slice(0,5));
  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail?1:0);
})().catch(e=>{ console.error(e); console.log(`${pass} passed, ${fail+1} failed`); process.exit(1); });
