// Since we last met (web/index.html, section "since we last met"; the CEO view's section "since"): the pure block
// (since-met-begin/end) under Node, then the page. What changed in the pipeline from the start of a period: deals
// added, advanced, moved back, reopened, put on hold, dropped (with why) and closed, valuation changes, and the active
// pipeline's valuation then and now, which must add up. The period: the last meeting (a settings row Corp Dev sets,
// shared by every login) or 7, 30 or 90 days, remembered per browser. The CEO login sees it read only and a forced
// write is refused; the External / Internal filter; hidden by CEO view sections; no change history (the fallback from
// the deals themselves); example data; another page's change; a colleague's save; sign-out; desktop and phone.
// Every deal and person here is made up.
const OUTDIR=require("path").join(__dirname,"../out"); require("fs").mkdirSync(OUTDIR,{recursive:true});
const { chromium } = require("playwright"); const fs=require("fs"), path=require("path"), vm=require("vm");
const WEB=path.join(__dirname,"../../web"); const MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8"); const BASE="http://localhost:8123/";
const PAGE=fs.readFileSync(WEB+"/index.html","utf8");
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };
const cut=(a,b)=>{ const i=PAGE.indexOf(a), j=PAGE.indexOf(b); return i>0 && j>i ? PAGE.slice(i,j) : ""; };
const DAY=86400000, now=Date.now(), at=n=>now-n*DAY, isoT=ms=>new Date(ms).toISOString();

// ---- 1. The pure block, under Node
const X=(()=>{ const ctx=vm.createContext({}); vm.runInContext(cut("// since-met-begin","// since-met-end")+"\n;this.X={smBuild, smStage, smNum};", ctx); return ctx.X; })();
{
  const from=at(30), row=(id,rec,op,changes,ago)=>({id, record_id:rec, op, changes, changed_at:isoT(at(ago))});
  const st=(f,t)=>({stage:{from:f,to:t}}), ev=(f,t)=>({ev:{from:f,to:t}});
  const deals=[
    {id:"a", codename:"Project Ash", stage:"LOI", ev:100, createdAt:at(200)},
    {id:"b", codename:"Project Bay", stage:"Screening", ev:40, createdAt:at(200)},
    {id:"c", codename:"Project Cove", stage:"Screening", ev:50, createdAt:at(3)},
    {id:"d", codename:"Project Dune", stage:"Dead", ev:200, deadReason:"Price / valuation", outcomeNote:"Seller wanted\n2.0x book", createdAt:at(200)},
    {id:"e", codename:"Project Elm", stage:"NDA signed", ev:30, createdAt:at(200)},
    {id:"f", codename:"Project Fen", stage:"LOI", ev:120, createdAt:at(200)},
    {id:"g", codename:"Project Glen", stage:"On hold", ev:15, createdAt:at(200)},
    {id:"h", codename:"Project Holt", stage:"Closed", ev:80, createdAt:at(200)},
    {id:"i", codename:"Project Ivy", stage:"Dead", ev:10, deadReason:"Strategic fit", createdAt:at(5)},
    {id:"j", codename:"", target:"Juniper Re", stage:"Diligence", ev:"", createdAt:at(200)},
    {id:"k", codename:"Project Kelp", stage:"Diligence", ev:60, createdAt:at(200)},
    {id:"l", codename:"Project Larch", stage:"Screening", ev:5, createdAt:at(400)}];
  const rows=[
    row(1,"a","update",st("Screening","NDA signed"),20), row(2,"a","update",st("NDA signed","LOI"),10),
    row(3,"b","update",st("LOI","Screening"),9),
    row(4,"c","insert",{doc:{stage:"Screening"}},3),
    row(5,"d","update",{...st("Diligence","Dead"), ...ev(180,200)},8),
    row(6,"e","update",st("On hold","NDA signed"),7),
    row(7,"f","update",ev(100,110),15), row(8,"f","update",ev(110,120),6),
    row(9,"g","update",st("LOI","On hold"),12),
    row(10,"h","update",st("Diligence","Closed"),4),
    row(11,"i","insert",{doc:{stage:"Screening"}},5), row(12,"i","update",st("Screening","Dead"),2),
    row(13,"k","update",st("IOI","Diligence"),11),
    row(14,"l","update",st("NDA signed","Screening"),45),                 // before the period: ignored
    row(15,"zz","update",st("Screening","LOI"),5),                        // a deal that isn't in the tracker now: ignored
    null, {id:16, record_id:"a", op:"update", changes:st("LOI","Dead"), changed_at:"not a date"}, row(17,"a","archive",{},1), row(18,"a","update",null,1)];
  const R=X.smBuild({deals, rows, from, now});
  const ids=k=>R.lists[k].map(x=>x.id).join();
  ok("node: history in, the lists", R.hist && ids("added")==="c" && ids("advanced")==="k,a" && ids("back")==="b" && ids("reopened")==="e" && ids("hold")==="g" && ids("dropped")==="d,i" && ids("closed")==="h" && ids("valuation")==="f", Object.fromEntries(Object.keys(R.lists).map(k=>[k,ids(k)])));
  const get=(k,id)=>R.lists[k].find(x=>x.id===id);
  ok("node: a move reads from the first stage in the period to the stage now", get("advanced","a").from==="Screening" && get("advanced","a").stage==="LOI" && get("back","b").from==="LOI" && get("reopened","e").from==="On hold");
  ok("node: a retired stage name reads as its replacement", get("advanced","k").from==="LOI");
  ok("node: a dropped deal carries its reason, a cleaned note and where it was", get("dropped","d").reason==="Price / valuation" && get("dropped","d").note==="Seller wanted 2.0x book" && get("dropped","d").from==="Diligence" && !get("dropped","d").isNew);
  ok("node: a deal added and dropped in the period is dropped, marked new, and in no total", get("dropped","i").isNew && get("dropped","i").from==="" && !ids("added").includes("i"));
  ok("node: a valuation change is the first figure in the period to the figure now", get("valuation","f").evThen===100 && get("valuation","f").ev===120);
  ok("node: a deal with no codename goes by its target", R.now.missing===1 && X.smBuild({deals:[{id:"j", target:"Juniper Re", stage:"Dead", createdAt:at(1)}], rows:[], from, now}).lists.dropped[0].name==="Juniper Re");
  // then: a 100, b 40, d 180, f 100, g 15, h 80, j n/d, k 60, l 5 = 580 (9 deals); now: a, b, c, e, f, j, k, l = 405 (8 deals)
  ok("node: the pipeline then and now", R.then.n===9 && R.then.ev===580 && R.then.missing===1 && R.now.n===8 && R.now.ev===405 && R.now.missing===1, [R.then, R.now]);
  ok("node: the bridge", R.bridge.added===50 && R.bridge.reopened===30 && R.bridge.exits===275 && R.bridge.exitN===3 && R.bridge.valuation===20, R.bridge);
  ok("node: then + new + reopened - exits + valuation changes = now", R.then.ev+R.bridge.added+R.bridge.reopened-R.bridge.exits+R.bridge.valuation===R.now.ev);
  ok("node: moved counts every listed deal", R.moved===10, R.moved);
  // a period that starts later sees less
  const R7=X.smBuild({deals, rows, from:at(7.5), now});
  ok("node: a shorter period", R7.lists.added.map(x=>x.id).join()==="c" && R7.lists.advanced.length===0 && R7.lists.reopened.map(x=>x.id).join()==="e" && R7.lists.valuation[0].evThen===110 && R7.lists.dropped.map(x=>x.id).join()==="i" && R7.lists.closed.length===1, R7.lists);
  ok("node: a shorter period adds up too", R7.then.ev+R7.bridge.added+R7.bridge.reopened-R7.bridge.exits+R7.bridge.valuation===R7.now.ev);
  // no history: what the deals themselves say
  const N=X.smBuild({deals:[{id:"a", codename:"Project Ash", stage:"LOI", ev:100, createdAt:at(200), stageSince:at(10)}, {id:"c", codename:"Project Cove", stage:"Screening", ev:50, createdAt:at(3), stageSince:at(3)},
    {id:"d", codename:"Project Dune", stage:"Dead", deadReason:"Price / valuation", createdAt:at(200), stageSince:at(8)}, {id:"g", codename:"Project Glen", stage:"On hold", createdAt:at(200), stageSince:at(12)},
    {id:"h", codename:"Project Holt", stage:"Closed", createdAt:at(200), stageSince:at(4)}, {id:"l", codename:"Project Larch", stage:"Screening", createdAt:at(400), stageSince:at(45)}, {id:"m", codename:"Project Moss", stage:"LOI"}], rows:null, from, now});
  ok("node: no history: new deals and each deal's latest stage change only", !N.hist && N.then===null && N.bridge===null && N.lists.added.map(x=>x.id).join()==="c" && N.lists.advanced.map(x=>x.id).join()==="a" && N.lists.advanced[0].from==="" && N.lists.dropped.map(x=>x.id).join()==="d"
    && N.lists.hold.map(x=>x.id).join()==="g" && N.lists.closed.map(x=>x.id).join()==="h" && N.lists.valuation.length===0 && N.lists.back.length===0 && N.lists.reopened.length===0 && N.now.n===4, N.lists);
  ok("node: nothing in, nothing out", X.smBuild({deals:[], rows:[], from, now}).moved===0 && X.smBuild({deals:null, rows:null, from, now}).moved===0 && X.smBuild({deals:[null,{},{id:"x"}], rows:[], from, now}).moved===0);
  // made-up histories: the bridge always adds up, and every deal is in at most one stage list
  let seed=7; const rnd=n=>{ seed=(seed*1103515245+12345)&0x7fffffff; return seed%n; };
  const STAGES=["Screening","NDA signed","LOI","Diligence","Closed","On hold","Dead"]; let bad=0, twice=0;
  for(let t=0;t<400;t++){
    const ds=[], rs=[]; let rid=0;
    for(let i=0;i<8;i++){ const id="d"+i, created=at(rnd(60)); let stage=STAGES[rnd(7)], val=rnd(4)?rnd(500)/2:"";
      rs.push({id:++rid, record_id:id, op:"insert", changes:{doc:{stage}}, changed_at:isoT(created)});
      for(let k=rnd(4), when=created; k>0; k--){ when+=rnd(20)*DAY/4+1000; if(when>now) break; const ch={};
        if(rnd(2)){ const to=STAGES[rnd(7)]; ch.stage={from:stage,to}; stage=to; } if(rnd(2)){ const to=rnd(5)?rnd(500)/2:""; ch.ev={from:val,to}; val=to; }
        rs.push({id:++rid, record_id:id, op:"update", changes:ch, changed_at:isoT(when)}); }
      ds.push({id, codename:"Project "+i, stage, ev:val, createdAt:created}); }
    const Q=X.smBuild({deals:ds, rows:rs, from:at(30), now});
    if(Math.abs(Q.then.ev+Q.bridge.added+Q.bridge.reopened-Q.bridge.exits+Q.bridge.valuation-Q.now.ev)>1e-6) bad++;
    const seen=new Set(); for(const k of ["added","reopened","advanced","back","hold","dropped","closed"]) for(const x of Q.lists[k]){ if(seen.has(x.id)) twice++; seen.add(x.id); }
  }
  ok("node: 400 made-up histories add up, each deal in one stage list at most", bad===0 && twice===0, {bad, twice});
}

// ---- 2. The page
const D=(o)=>({bankerIds:[], links:[], updatedAt:at(1), ...o});
const SEED=[
  ["deals","d1",D({codename:"Project Harbor",target:"Calloway Insurance Co",type:"Acquisition",stage:"LOI",ev:120,createdAt:at(200),stageSince:at(10)})],
  ["deals","d2",D({codename:"Project Lumen",target:"Tarrow Mutual",type:"Acquisition",stage:"Diligence",ev:340,createdAt:at(100)})],
  ["deals","d3",D({codename:"Project Cedar",target:"Northwind Holdings",type:"Acquisition",stage:"Screening",ev:20,createdAt:at(3),stageSince:at(3)})],
  ["deals","d4",D({codename:"Project Quill",target:"Fable & Finch Re",type:"Acquisition",stage:"Dead",ev:90,deadReason:"Price / valuation",outcomeNote:"Seller wanted 2.0x book <b>",createdAt:at(150),stageSince:at(8)})],
  ["deals","d5",D({codename:"Project Birch",target:"Alder Specialty",type:"Acquisition",stage:"On hold",ev:15,createdAt:at(300),stageSince:at(12)})],
  ["deals","d6",D({codename:"Project Aspen",target:"Rowan Casualty",type:"Acquisition",stage:"NDA signed",ev:60,createdAt:at(400),stageSince:at(60)})],
  ["deals","d7",D({codename:"Project Ember",target:"Hearth Programs",type:"MGA / program",stage:"NDA signed",ev:10,createdAt:at(50),stageSince:at(20)})]];
// the history the tracker would hold: [id, changes, days ago]
const HIST=[["d1",{stage:["NDA signed","LOI"]},10],["d2",{ev:[300,340]},5],["d3",null,3],["d4",{stage:["LOI","Dead"]},8],["d5",{stage:["Screening","On hold"]},12],["d6",{stage:["Screening","NDA signed"]},60],["d7",{stage:["Screening","NDA signed"]},20]];

(async()=>{
  const b=await chromium.launch(); const errs=[], stray=[];
  async function pg(opts={}){
    const ctx=await b.newContext({viewport:opts.vp||{width:1440,height:1000}, ...(opts.vp&&opts.vp.width<700?{isMobile:true, hasTouch:true}:{})});
    const p=await ctx.newPage(); p.on("pageerror",e=>errs.push(String(e)));
    await ctx.route("**/*",r=>{ const u=r.request().url();
      if(/supabase\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:MOCK});
      if(/config\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:'window.DEALDESK_CONFIG={supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k"};'});
      if(u.startsWith(BASE)) return r.fulfill({contentType:"text/html",body:PAGE});
      if(/google\.com\/s2\/favicons/.test(u)) return r.fulfill({status:404,body:""});
      stray.push(u); return r.fulfill({status:404,body:""}); });
    const seed=(opts.seed||SEED).concat(opts.rows||[]);
    await p.addInitScript(([s,o])=>{ window.__seed=s; if(o.noHistory) window.__noHistory=true; if(o.period) localStorage.setItem("dealdesk.since",o.period); }, [seed, {noHistory:!!opts.noHistory, period:opts.period||""}]);
    await p.goto(BASE+"#deals"); await p.waitForTimeout(500);
    await p.evaluate(([H,nowMs])=>{ const M=window.__mock, DAY=86400000;
      M.store.profiles.c1={id:"c1", username:"ceo", display_name:"Dana Whitcombe", role:"ceo"}; S.profiles.c1={name:"Dana Whitcombe", username:"ceo", role:"ceo"};
      for(const [id,ch,ago] of H){ const when=new Date(nowMs-ago*DAY).toISOString(), doc=M.store.deals[id] && M.store.deals[id].doc; if(!doc) continue;
        if(!ch) M.hist("deals",id,"insert",null,doc,"u2",when);
        else { const o={...doc}, n={...doc}; for(const k in ch){ o[k]=ch[k][0]; n[k]=ch[k][1]; } M.hist("deals",id,"update",o,n,"u2",when); } } }, [opts.hist||HIST, now]);
    if(opts.ceo) await p.evaluate(()=>{ S.session.role="ceo"; window.__mock.store.profiles.u1.role="ceo"; window.__mock.store.profiles.u1.display_name="Dana Whitcombe"; window.__mock.store.profiles.c1.role="corpdev"; });
    await p.evaluate(()=>{ location.hash="#ceo"; }); await p.waitForTimeout(450);
    return p; }
  const txt=(p,sel)=>p.textContent(sel).then(t=>(t||"").replace(/\s+/g," ").trim()).catch(()=>"");
  const cols=p=>p.$$eval("#smLists .smcol",l=>Object.fromEntries(l.map(c=>[c.dataset.k,[...c.querySelectorAll("li")].map(x=>x.textContent.replace(/\s+/g," ").trim())])));
  const tiles=p=>p.$$eval("#smTiles .tile",l=>l.map(t=>[...t.children].map(x=>x.textContent.trim()).join(" | ")));
  const noScroll=p=>p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth);
  const fmtD=ms=>new Date(ms).toLocaleDateString("en-GB",{day:"numeric",month:"short"});
  const press=async(p,v)=>{ await p.click(`#smBox [data-act="sm-period"][data-v="${v}"]`); await p.waitForTimeout(350); };

  // ---- Corp Dev, no meeting date yet: the last 30 days
  let p=await pg();
  ok("the section sits under the headline numbers", await p.evaluate(()=>{ const s=document.getElementById("smBox"), t=document.querySelector("#view section.tiles"); return !!s && !!t && !!(t.compareDocumentPosition(s)&Node.DOCUMENT_POSITION_FOLLOWING) && s.previousElementSibling===t; }));
  ok("no meeting date: the last 30 days, and no Last meeting choice", (await txt(p,"#smBox h3.sec"))==="In the last 30 days" && (await p.$$eval('#smBox [data-act="sm-period"]',l=>l.map(x=>x.textContent+":"+x.getAttribute("aria-pressed")).join()))==="7 days:false,30 days:true,90 days:false");
  ok("Corp Dev: Set the last meeting date", (await txt(p,"#smSet"))==="Set the last meeting date");
  let T=await tiles(p);
  ok("tiles: the pipeline then, what moved it, and now", JSON.stringify(T)===JSON.stringify(["$595M | Active pipeline then | 6 deals","+$20M | New deals | 1 deal","+$40M | Valuation changes | 1 deal","-$105M | Dropped, closed or on hold | 2 deals","$550M | Active pipeline now | 5 deals"]), T);
  let C=await cols(p);
  ok("lists: new, advanced, valuation changes, on hold, dropped", JSON.stringify(C)===JSON.stringify({added:["Project Cedar Screening · $20M"], advanced:["Project Harbor NDA signed → LOI","Project Ember Screening → NDA signed"],
    valuation:["Project Lumen $300M → $340M (+$40M)"], hold:["Project Birch from Screening"], dropped:["Project Quill Price / valuation: Seller wanted 2.0x book <b> · from LOI"]}), C);
  ok("each list says how many", (await p.$$eval("#smLists .smcol h4",l=>l.map(x=>x.textContent).join("|")))==="New (1)|Advanced (2)|Valuation changes (1)|Put on hold (1)|Dropped (1)");
  ok("a typed note is text, never markup", !(await p.$("#smBox b:not(.c-teal):not(.c-mag):not(.c-blue):not([class])")) || (await p.$$eval("#smLists b",l=>l.length))===0);
  ok("the source line says where it comes from", /From the tracker's change history since .*Pipeline figures are the valuations of deals in an active stage \(derived\); deals deleted since aren't counted\./.test(await txt(p,"#smSource")), await txt(p,"#smSource"));
  ok("no sideways scroll", await noScroll(p));
  await p.screenshot({path:path.join(OUTDIR,"sincemet-30.png"), fullPage:true});
  // a deal's name opens the deal
  await p.click('#smLists .smcol[data-k="dropped"] button'); await p.waitForTimeout(300);
  ok("a name opens that deal", await p.evaluate(()=>!!S.drawer && S.drawer.kind==="view-deal" && S.drawer.id==="d4"));
  await p.keyboard.press("Escape"); await p.waitForTimeout(250);
  // 7 and 90 days
  await press(p,"7");
  T=await tiles(p); C=await cols(p);
  ok("7 days: fewer changes, and it still adds up", (await txt(p,"#smBox h3.sec"))==="In the last 7 days" && JSON.stringify(T)===JSON.stringify(["$490M | Active pipeline then | 4 deals","+$20M | New deals | 1 deal","+$40M | Valuation changes | 1 deal","$0M | Dropped, closed or on hold | 0 deals","$550M | Active pipeline now | 5 deals"])
    && JSON.stringify(Object.keys(C))===JSON.stringify(["added","valuation"]), [T,C]);
  ok("7 days: the pressed choice keeps the focus and is remembered", await p.evaluate(()=>document.activeElement.dataset.v==="7" && document.activeElement.getAttribute("aria-pressed")==="true" && localStorage.getItem("dealdesk.since")==="7"));
  await press(p,"90");
  C=await cols(p);
  ok("90 days: the older move comes in, and a deal first looked at in the period is new, not advanced", (C.advanced||[]).join("|")==="Project Harbor NDA signed → LOI|Project Aspen Screening → NDA signed" && (C.added||[]).join("|")==="Project Ember NDA signed · $10M|Project Cedar Screening · $20M", C);
  await press(p,"30");

  // ---- the meeting date
  await p.click("#smSet"); await p.waitForTimeout(250);
  ok("the panel opens on the date box, with today's date offered", await p.evaluate(()=>document.activeElement.id==="sm_at" && !!document.activeElement.value && document.getElementById("drTitle").textContent==="Last meeting"));
  ok("the panel says who it applies to", /everyone who opens the CEO view, the CEO included/.test(await txt(p,"#smPanel")));
  await p.fill("#sm_at",""); await p.click("#smSave"); await p.waitForTimeout(200);
  ok("no date: refused, nothing saved", (await txt(p,"#smMsg"))==="Enter the date and time of the last meeting." && await p.evaluate(()=>!window.__mock.store.settings.meeting));
  await p.evaluate(()=>{ document.getElementById("sm_at").value=smLocal(Date.now()+3*86400000); }); await p.click("#smSave"); await p.waitForTimeout(200);
  ok("a date in the future: refused, nothing saved", (await txt(p,"#smMsg"))==="The last meeting can't be in the future." && await p.evaluate(()=>!window.__mock.store.settings.meeting));
  await p.click("#smNow"); await p.waitForTimeout(100);
  ok("Use now fills in this minute", await p.evaluate(()=>Math.abs(new Date(document.getElementById("sm_at").value).getTime()-Date.now())<120000));
  const met=at(9);
  await p.evaluate(ms=>{ document.getElementById("sm_at").value=smLocal(ms); }, met); await p.click("#smSave"); await p.waitForTimeout(450);
  const saved=await p.evaluate(()=>window.__mock.store.settings.meeting && window.__mock.store.settings.meeting.doc);
  ok("saved as one settings row holding the time, to the minute", !!saved && Object.keys(saved).join()==="at" && Math.abs(saved.at-met)<60000, saved);
  ok("the panel closes, a toast says so, and the focus is back on the button", await p.evaluate(()=>!S.drawer && document.activeElement.id==="smSet") && (await txt(p,"#toastRoot"))==="Last meeting date saved" && (await txt(p,"#smSet"))==="Change the meeting date");
  ok("the section now counts from the meeting", (await txt(p,"#smBox h3.sec"))===`Since we last met on ${fmtD(met)}` && (await p.$$eval('#smBox [data-act="sm-period"]',l=>l.map(x=>x.textContent+":"+x.getAttribute("aria-pressed")).join()))==="Last meeting:true,7 days:false,30 days:false,90 days:false", await txt(p,"#smBox h3.sec"));
  C=await cols(p); T=await tiles(p);
  ok("since the meeting: the move before it is out, the drop after it is in", JSON.stringify(C)===JSON.stringify({added:["Project Cedar Screening · $20M"], valuation:["Project Lumen $300M → $340M (+$40M)"], dropped:["Project Quill Price / valuation: Seller wanted 2.0x book <b> · from LOI"]})
    && T[0]==="$580M | Active pipeline then | 5 deals" && T[3]==="-$90M | Dropped, closed or on hold | 1 deal" && T[4]==="$550M | Active pipeline now | 5 deals", [C,T]);
  ok("viewing and setting the date wrote no deal, banker or note", await p.evaluate(()=>window.__mock.log.filter(l=>["deals","bankers","notes"].includes(l.table) && l.op!=="select").length===0));
  await p.screenshot({path:path.join(OUTDIR,"sincemet-meeting.png"), fullPage:true});
  // an edit that changes no stage or valuation costs no history read; the lists still follow the deal
  await p.evaluate(()=>{ window.__mock.reads.length=0; window.__mock.otherSave("deals","d4",{outcomeNote:"Outbid", nextStep:"None"}); }); await p.waitForTimeout(600);
  ok("an edit to another field: the list follows it with no history read", (await cols(p)).dropped[0]==="Project Quill Price / valuation: Outbid · from LOI" && await p.evaluate(()=>!window.__mock.reads.some(r=>r.table==="history")), await p.evaluate(()=>window.__mock.reads.map(r=>r.table)));
  // a colleague's save shows up
  await p.evaluate(()=>window.__mock.otherSave("deals","d6",{stage:"LOI"})); await p.waitForTimeout(600);
  C=await cols(p);
  ok("a colleague's save: the move appears without a reload", (C.advanced||[]).join()==="Project Aspen NDA signed → LOI", C);
  // another page changed the meeting date: picked up when this page gets the focus back
  await p.evaluate(ms=>{ window.__mock.store.settings.meeting.doc={at:ms}; window.dispatchEvent(new Event("focus")); }, at(2)); await p.waitForTimeout(500);
  ok("another page's new meeting date is picked up on focus", (await txt(p,"#smBox h3.sec"))===`Since we last met on ${fmtD(at(2))}` && !(await cols(p)).added, await txt(p,"#smBox h3.sec"));
  ok("nothing has changed since then but the colleague's move", JSON.stringify(Object.keys(await cols(p)))==='["advanced"]');
  // sign-out
  await p.evaluate(()=>forgetSession()); await p.waitForTimeout(150);
  ok("sign-out forgets the history read", await p.evaluate(()=>S.sm===null && S.settings===undefined));

  // ---- the CEO login
  p=await pg({ceo:true, rows:[["settings","meeting",{at:at(9)}]]});
  ok("CEO: the same section, counted from the same meeting", (await txt(p,"#smBox h3.sec"))===`Since we last met on ${fmtD(at(9))}` && JSON.stringify(Object.keys(await cols(p)))==='["added","valuation","dropped"]');
  ok("CEO: no button to change the date", !(await p.$("#smSet")));
  const forced=await p.evaluate(async ms=>{ S.drawer={kind:"since-met"}; renderDrawer(); const dis=[...document.querySelectorAll("#smPanel input, #smPanel button, #smSave")].every(e=>e.disabled); await smSave();
    let err=null; try{ await smWrite(ms); }catch(e){ err=e.code||String(e); } closeDrawer(); return {dis, err, row:window.__mock.store.settings.meeting.doc.at}; }, at(1));
  ok("CEO: a forced panel is switched off and a forced write changes nothing (the settings policy)", forced.dis && !!forced.err && Math.abs(forced.row-at(9))<1000, forced);
  await p.click('.ceotrack [data-v="add"]'); await p.waitForTimeout(350);
  await press(p,"30");
  T=await tiles(p); C=await cols(p);
  ok("the Internal filter: only those deals, and it adds up", JSON.stringify(C)===JSON.stringify({advanced:["Project Ember Screening → NDA signed"]}) && T[0]==="$10M | Active pipeline then | 1 deal" && T[T.length-1]==="$10M | Active pipeline now | 1 deal", [T,C]);
  await p.click('.ceotrack [data-v="all"]'); await p.waitForTimeout(300);

  // ---- hidden by CEO view sections
  p=await pg({ceo:true, rows:[["settings","ceo_view",{hidden:["since"]}]]});
  ok("hidden by CEO view sections: no section, and no history read for it", !(await p.$("#smBox")) && await p.evaluate(()=>!S.sm));
  p=await pg();
  await p.evaluate(()=>{ location.hash="#deals"; }); await p.waitForTimeout(250); await p.click("#cvBtn"); await p.waitForTimeout(250);
  ok("CEO view sections lists it second", (await p.$$eval("#cvPanel .cvlist li",l=>l.map(x=>x.querySelector("span").textContent).slice(0,3).join("|")))==="Headline numbers|Since we last met|Decisions needed");

  // ---- no change history in this tracker
  p=await pg({noHistory:true, hist:[]});
  C=await cols(p);
  ok("no history: new deals and each deal's latest stage change, from the deals themselves", JSON.stringify(C)===JSON.stringify({added:["Project Cedar Screening · $20M"], advanced:["Project Harbor to LOI","Project Ember to NDA signed"], hold:["Project Birch"], dropped:["Project Quill Price / valuation: Seller wanted 2.0x book <b>"]}), C);
  ok("no history: no pipeline tiles, and the note says what is left out", !(await p.$("#smTiles")) && /The change history isn't set up in this tracker, so this shows only the deals added and each deal's latest stage change since .*valuation changes and pipeline totals are left out\./.test(await txt(p,"#smSource")), await txt(p,"#smSource"));

  // ---- nothing changed; an empty tracker (example rows)
  p=await pg({seed:[SEED[5]], hist:[]});
  ok("nothing changed: it says so", (await txt(p,"#smNone"))==="No deal has been added, moved or revalued in this period." && (await tiles(p))[0]==="$60M | Active pipeline then | 1 deal");
  p=await pg({seed:[], hist:[]});
  ok("example rows: the section explains itself and reads no history", /Example deals have no change history/.test(await txt(p,"#smSource")) && await p.evaluate(()=>!S.sm && !window.__mock.reads.some(r=>/history/.test(JSON.stringify(r)))));

  // ---- a remembered period, and a phone
  p=await pg({period:"90"});
  ok("the period is remembered from the last visit", (await txt(p,"#smBox h3.sec"))==="In the last 90 days");
  p=await pg({period:"met"});
  ok("Last meeting remembered with no meeting date: 30 days until one is set", (await txt(p,"#smBox h3.sec"))==="In the last 30 days");
  p=await pg({vp:{width:390,height:800}, rows:[["settings","meeting",{at:at(9)}]]});
  ok("phone: the section is open, with its lists, and nothing scrolls sideways", !!(await p.$("#smLists")) && await p.isVisible("#smLists") && await noScroll(p));
  await p.screenshot({path:path.join(OUTDIR,"sincemet-phone.png"), fullPage:true});

  ok("no page errors", errs.length===0, errs); ok("no stray requests", stray.length===0, stray);
  console.log(`${pass} passed, ${fail} failed`); await b.close(); process.exit(fail?1:0);
})();
