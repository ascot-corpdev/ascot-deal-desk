// The CEO decision queue (section "the decision queue" in web/index.html; migration 0014): the page before 0014 is run
// (Corp Dev's one line, nothing for the CEO), the empty queue, overdue / nearest / no deadline ordering, decided,
// reopened and superseded states, Corp Dev's forms (new, edit, record, reopen, replace, withdraw) and their checks,
// someone else recording first (the conflict message and the timeline), the CEO read only (no buttons; a forced call
// refused cleanly), the CEO's prepared actions with the page switch on (database switch off, then on), the existing CEO
// questions kept separate, deep links, Quick find, the trash, window.decisionsOutstanding() in both forms, 1,100
// requests (paged reads), sign-out, desktop and phone. Every deal, person and figure here is made up.
const OUTDIR=require("path").join(__dirname,"../out"); require("fs").mkdirSync(OUTDIR,{recursive:true});
const { chromium } = require("playwright"); const fs=require("fs"), path=require("path");
const WEB=path.join(__dirname,"../../web"); const MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8"); const BASE="http://localhost:8123/";
const PAGE=fs.readFileSync(WEB+"/index.html","utf8");
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };
const DAY=86400000, now=Date.now(), iso=ms=>{ const d=new Date(ms); return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10); };
const day=n=>iso(now+n*DAY);
const SEED=[
  ["deals","d1",{codename:"Project Harbor",target:"Calloway Insurance Co",stage:"LOI",ev:120,bankerIds:[],links:[],updatedAt:now-DAY}],
  ["deals","d2",{codename:"Project Lumen",target:"Tarrow Mutual",stage:"Diligence",ev:340,bankerIds:[],links:[],updatedAt:now-DAY}],
  ["deals","d3",{codename:"Project Summit",target:"Northwind Holdings",stage:"Screening",bankerIds:[],links:[],updatedAt:now-DAY}],
  ["deals","d4",{codename:"Project Cedar",target:"Sample Program Co",stage:"NDA signed",bankerIds:[],links:[],updatedAt:now-DAY}],
  ["bankers","b1",{name:"Ann Lee",firm:"Example Advisory LLC",relationship:"Active"}],
  ["profiles","c1",null]];
const HOSTILE='<img src=x onerror="window.__xss=1">Price & "terms"';

(async()=>{
  const b=await chromium.launch(); const errs=[], stray=[];
  async function pg(opts={}){
    const ctx=await b.newContext({viewport:opts.vp||{width:1440,height:900}});
    const p=await ctx.newPage(); p.on("pageerror",e=>errs.push(String(e)));
    const html=opts.ceoOn ? PAGE.replace("const CEO_DECISIONS=false;","const CEO_DECISIONS=true;") : PAGE;
    await ctx.route("**/*",r=>{ const u=r.request().url();
      if(/supabase\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:MOCK});
      if(/config\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:'window.DEALDESK_CONFIG={supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k"};'});
      if(u.startsWith(BASE)) return r.fulfill({contentType:"text/html",body:html});
      if(/google\.com\/s2\/favicons/.test(u)) return r.fulfill({status:404,body:""});
      if(/^https:\/\/cdn\.jsdelivr\.net\//.test(u)) return r.fulfill({status:404,body:""});
      stray.push(u); return r.fulfill({status:404,body:""}); });
    await p.addInitScript(([s,o])=>{ window.__seed=s.filter(x=>x[0]!=="profiles"); if(o.noDec) window.__noDecisions=true; if(o.sw) window.__decisionsCeo=o.sw; if(o.preset) window.decisionsOutstanding=function(){ return "a default installed first"; }; if(o.snaps) window.__snapshots=true; }, [opts.seed||SEED, {noDec:!!opts.noDec, sw:opts.sw||null, preset:!!opts.preset, snaps:!!opts.snaps}]);
    await p.goto(BASE+(opts.hash||"#deals")); await p.waitForTimeout(500);
    // a CEO login in the mock's people (decisionAs("ceo") and the "Who decided" suggestion use it)
    await p.evaluate(()=>{ window.__mock.store.profiles.c1={id:"c1", username:"ceo", display_name:"Dana Whitcombe", role:"ceo"}; S.profiles.c1={name:"Dana Whitcombe", username:"ceo", role:"ceo"}; });
    if(opts.reqs) await p.evaluate(rs=>{ for(const [deal,f] of rs) window.__mock.decisionAs("u2","decision_request",{p_deal:deal,p_fields:f}); }, opts.reqs);
    await p.evaluate(()=>dcLoad());
    if(opts.ceo) await p.evaluate(()=>{ S.session.role="ceo"; window.__mock.store.profiles.u1.role="ceo"; window.__mock.store.profiles.u1.display_name="Dana Whitcombe"; window.__mock.store.profiles.c1.role="corpdev"; location.hash="#ceo"; render(); });
    await p.waitForTimeout(150);
    return p; }
  const txt=(p,sel)=>p.textContent(sel).then(t=>(t||"").replace(/\s+/g," ").trim()).catch(()=>"");
  const noScroll=p=>p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth && [...document.querySelectorAll("#drawerRoot .drawer-b")].every(x=>x.scrollWidth<=x.clientWidth+1));
  const shot=async(p,name)=>{ await p.waitForTimeout(150); await p.screenshot({path:path.join(OUTDIR,name)}); };
  const out=(p,a)=>p.evaluate(a=>a===undefined ? window.decisionsOutstanding() : window.decisionsOutstanding(a), a);
  const ids=p=>p.$$eval("#ceoDecisions li.dcq",x=>x.map(e=>e.id.slice(4)));
  const decs=p=>p.evaluate(()=>Object.values(window.__mock.store.decisions).map(x=>({id:x.id, deal:x.deal_id, status:x.status, ask:x.doc.ask})));
  const R=(ask, deadline, extra={})=>({ask, recommendation:"Approve: "+ask.toLowerCase(), owner:"A. Chen", deadline:deadline||"", material:{text:"IC memo v3", links:[{label:"IC memo", url:"https://files.example.test/memo"}]}, ...extra});
  const QUEUE=[["d2", R("Extend exclusivity", day(3))], ["d1", R("Approve the LOI", day(-5))], ["d3", R("Hire the actuarial adviser", "")], ["d4", R("Agree the data room scope", day(-1))], ["d1", R("Raise the bid cap", day(10))]];
  const openDeal=async(p,id,mode)=>{ await p.evaluate(([i,m])=>goRecord("deal",i,m),[id,mode]); await p.waitForTimeout(300); };

  // ---- 1. before 0014 is run
  let p=await pg({noDec:true});
  ok("before 0014, Corp Dev: one plain line on the Deals tab", /aren't set up yet: run supabase\/migrations\/0014_decisions\.sql/.test(await txt(p,"#dcSetup")));
  await openDeal(p,"d1");
  ok("before 0014, Corp Dev: the deal editor says the same in its Decisions block, and still saves", /aren't set up yet/.test(await txt(p,"#dcBox")) && !!(await p.$("#dealForm")));
  ok("before 0014: decisionsOutstanding() is null in both forms", await out(p)===null && await out(p,"d1")===null);
  await p.close();
  p=await pg({noDec:true, ceo:true});
  ok("before 0014, the CEO: nothing (no section, no block), the dashboard as before", !(await p.$("#ceoDecisions")) && !/Decision/.test(await txt(p,"#view")) && !!(await p.$(".tiles")));
  await openDeal(p,"d1","view");
  ok("before 0014, the CEO's deal view: no Decisions block", !/Decisions/.test(await txt(p,"#dcBox")) && !!(await p.$("#qBox")));
  await p.close();

  // ---- 2. the empty queue
  p=await pg({ceo:true, preset:true});
  ok("decisionsOutstanding is the page's own even when a default was installed before the page ran (assigned outright)", await p.evaluate(()=>typeof window.decisionsOutstanding==="function") && await out(p)===0);
  ok("empty: the CEO's section says there's nothing waiting", /^Decisions needed\s*Nothing is waiting for a decision\.$/.test(await txt(p,"#ceoDecisions")), await txt(p,"#ceoDecisions"));
  ok("empty: decisionsOutstanding() is 0 in total and for a deal; null for nothing loaded is not 0", await out(p)===0 && await out(p,"d1")===0 && await out(p,"nosuch")===0);
  const held=await p.evaluate(async()=>{ S.dc=null; window.__mock.onRead=i=>i.table==="decisions"?{delay:400}:null; const pr=dcLoad(); const mid=[window.decisionsOutstanding(), window.decisionsOutstanding("d1")]; await pr; window.__mock.onRead=null; return {mid, after:window.decisionsOutstanding()}; });
  ok("decisionsOutstanding() is null in both forms while the queue is still loading, then a number", held.mid[0]===null && held.mid[1]===null && held.after===0, held);
  ok("empty: the section sits under the headline numbers, above Pipeline by stage", await p.evaluate(()=>{ const t=document.querySelector(".tiles"), d=document.getElementById("ceoDecisions"), c=document.querySelector("section.cols"); return !!t && !!d && !!c && (t.compareDocumentPosition(d)&4) && (d.compareDocumentPosition(c)&4); }));
  await p.close();
  p=await pg();
  ok("empty: Corp Dev's Deals tab has no strip (nothing waiting)", !(await p.$("#dcDeals")) && !(await p.$("#dcSetup")));
  await p.close();

  // ---- 3. ordering, overdue, the CEO's rows
  p=await pg({ceo:true, reqs:QUEUE});
  const all=await decs(p), idOf=ask=>all.find(x=>x.ask===ask).id;
  ok("ordering: overdue first (longest overdue first), then the nearest deadline, then no deadline", JSON.stringify(await ids(p))===JSON.stringify(["Approve the LOI","Agree the data room scope","Extend exclusivity","Raise the bid cap","Hire the actuarial adviser"].map(idOf)), await ids(p));
  const first=await txt(p,`#dcq_${idOf("Approve the LOI")}`);
  ok("a row: the deal, the decision asked, Corp Dev's recommendation, owner, deadline, overdue by N days", /Project Harbor: Approve the LOI/.test(first) && /Overdue by 5 days/.test(first) && /Corp Dev recommends: Approve: approve the loi/.test(first) && /Owner: A\. Chen/.test(first), first);
  ok("...one day overdue reads \"1 day\"; a coming one has its due date; none says No date", /Overdue by 1 day\b/.test(await txt(p,`#dcq_${idOf("Agree the data room scope")}`)) && /Due /.test(await txt(p,`#dcq_${idOf("Extend exclusivity")}`)) && /No date/.test(await txt(p,`#dcq_${idOf("Hire the actuarial adviser")}`)));
  ok("the heading counts what's waiting and what's overdue", /Decisions needed \(5\)/.test(await txt(p,"#ceoDecisions h3")) && /5 waiting, 2 overdue/.test(await txt(p,"#ceoDecisions")));
  ok("decisionsOutstanding(): 5 in total, 2 on Harbor, 1 on Summit, 0 on a deal without any", await out(p)===5 && await out(p,"d1")===2 && await out(p,"d3")===1 && await out(p,"nosuch")===0);
  ok("the CEO view has no Approve, Decline or Discuss, and no Corp Dev form", !(await p.$('[data-act="dc-respond"]')) && !(await p.$('[data-act="dc-form"]')));
  ok("the queue holds no question, and Needs attention is unchanged by it", !/Question/.test(await txt(p,"#ceoDecisions")) && /Need/.test(await txt(p,".tiles")));
  await shot(p,"decisions-ceo-1440.png");
  // a row's link opens the deal with the request in view
  await p.click(`#dcq_${idOf("Approve the LOI")} a.dclink`); await p.waitForTimeout(500);
  ok("the row's link opens the deal's read-only drawer with the request in view and focused", await p.evaluate(()=>S.drawer&&S.drawer.kind==="view-deal"&&S.drawer.id==="d1") && await p.evaluate(id=>document.activeElement&&document.activeElement.id==="dc_"+id, idOf("Approve the LOI")) && /^#deal\/d1$/.test(await p.evaluate(()=>location.hash)));
  const block=await txt(p,"#dcBox");
  ok("the CEO's Decisions block: the request, recommendation, owner, deadline, material (a safe link) and timeline, no buttons", /Decisions/.test(block) && /Approve the LOI/.test(block) && /IC memo v3/.test(block) && /Requested on Project Harbor · Recorded by Corp Dev 1/.test(block)
    && await p.$eval("#dcBox a[target=_blank]",a=>a.href==="https://files.example.test/memo" && a.rel.includes("noopener")) && !(await p.$("#dcBox button")), block);
  ok("the block is separate from the questions (no decision text in Questions)", !/Approve the LOI/.test(await txt(p,"#qBox")));
  // a forced call as the CEO: refused cleanly, nothing changed
  const before=JSON.stringify(await decs(p));
  const forced=await p.evaluate(async id=>{ const r1=await dcRespond(id,"approve"); const r2=await S.sb.rpc("decision_record",{p_id:id, p_expected:dcOf(id).updated_at, p_outcome:{outcome:"approve",decisionMaker:"x"}}); return {r1, code:r2.error&&r2.error.code, msg:S.dc.msg[id]}; }, idOf("Approve the LOI"));
  await p.waitForTimeout(200);
  ok("a forced response as the CEO (page switch off, database switch off): refused, a plain message on the request, nothing changed", forced.r1===false && forced.code==="42501" && /isn't switched on/.test(forced.msg) && JSON.stringify(await decs(p))===before && /isn't switched on/.test(await txt(p,"#dcBox")), forced);
  await p.keyboard.press("Escape"); await p.waitForTimeout(200);
  // the CEO still asks questions
  await openDeal(p,"d2","view");
  await p.fill("#q_new","When does exclusivity end?"); await p.click('[data-act="q-ask"]'); await p.waitForTimeout(400);
  ok("the existing CEO questions still work beside it (a Question note, shown under Questions, not in the queue)", await p.evaluate(()=>Object.values(window.__mock.store.notes).some(n=>n.doc.kind==="Question" && n.doc.text==="When does exclusivity end?")) && /When does exclusivity end\?/.test(await txt(p,"#qBox")) && !/exclusivity end/.test(await txt(p,"#dcBox")));
  await p.keyboard.press("Escape"); await p.waitForTimeout(200);
  ok("...and the question isn't in Decisions needed", !/exclusivity end/.test(await txt(p,"#ceoDecisions")));
  // deep links and Quick find
  await p.evaluate(id=>{ location.hash="#decision/"+id; }, idOf("Extend exclusivity")); await p.waitForTimeout(500);
  ok("a deep link #decision/<id> opens its deal with the request in view", await p.evaluate(()=>S.drawer&&S.drawer.id==="d2") && await p.evaluate(id=>document.activeElement&&document.activeElement.id==="dc_"+id, idOf("Extend exclusivity")));
  await p.keyboard.press("Escape"); await p.waitForTimeout(200);
  await p.evaluate(()=>{ location.hash="#decision/nosuch"; }); await p.waitForTimeout(400);
  ok("a deep link to a request that isn't there: a plain message, no drawer", !(await p.evaluate(()=>!!S.drawer)) && /isn't in the tracker/.test(await txt(p,"#toastRoot")));
  await p.evaluate(()=>qfOpen()); await p.fill("#qf_q","actuarial adviser"); await p.waitForTimeout(250);
  ok("Quick find lists decision requests in their own group", /Decision requests/.test(await txt(p,"#qfBody")) && /Hire the actuarial adviser/.test(await txt(p,"#qfBody")));
  await p.keyboard.press("Enter"); await p.waitForTimeout(500);
  ok("...and opening one goes to its deal with the request in view", await p.evaluate(()=>S.drawer&&S.drawer.id==="d3") && await p.evaluate(id=>document.activeElement&&document.activeElement.id==="dc_"+id, idOf("Hire the actuarial adviser")));
  await p.keyboard.press("Escape"); await p.waitForTimeout(200);
  // What's new: Show me goes to the section
  await p.click("#wnFoot"); await p.waitForSelector("#wnBody");
  await p.locator('#wnBody li:has(h4:text-is("Decisions needed")) [data-act="wn-show"]').click(); await p.waitForTimeout(300);
  ok("What's new for the CEO: Show me lands on Decisions needed", await p.evaluate(()=>!S.drawer && document.activeElement===document.querySelector("#ceoDecisions h3.sec")));
  // phone
  await p.setViewportSize({width:390,height:844}); await p.evaluate(()=>render()); await p.waitForTimeout(200);
  ok("phone (390): the section is open by default, no sideways scroll", await p.isVisible("#ceoDecisions li.dcq") && await noScroll(p));
  await shot(p,"decisions-ceo-390.png");
  await openDeal(p,"d1","view");
  ok("phone (390): the deal's Decisions block, no sideways scroll", await p.isVisible("#dcBox .dcitem") && await noScroll(p));
  await p.close();

  // ---- 4. Corp Dev: the strip and the forms
  p=await pg({reqs:QUEUE.slice(0,2)});
  ok("Corp Dev: the Deals tab lists what's waiting, overdue first, with the count", /Decisions waiting on the CEO \(2, 1 overdue\)/.test(await txt(p,"#dcDeals")) && (await p.$$eval("#dcDeals li.dcq",x=>x.length))===2);
  ok("Corp Dev: the strip sits above the Look again strip and the table", await p.evaluate(()=>{ const d=document.getElementById("dcDeals"), t=document.querySelector("#view table.cards"); return !!d && !!t && !!(d.compareDocumentPosition(t)&4); }));
  await openDeal(p,"d3");
  ok("the deal editor: a Decisions block with New decision request", /No decision requests on this deal/.test(await txt(p,"#dcBox")) && !!(await p.$('#dcBox [data-act="dc-form"][data-k="new"]')));
  await p.click('#dcBox [data-k="new"]'); await p.waitForTimeout(150);
  await p.click('[data-act="dc-save"]'); await p.waitForTimeout(150);
  ok("a new request needs the decision", /Say what decision is needed/.test(await txt(p,"#dcErr")) && (await decs(p)).length===2);
  await p.fill("#dc_ask","Approve the "+HOSTILE); await p.fill("#dc_rec","Approve"); await p.fill("#dc_owner","S. Patel"); await p.fill("#dc_deadline",day(7));
  await p.fill("#dc_mtext","Board paper"); await p.fill("#dc_links","IC memo javascript:alert(1)");
  await p.click('[data-act="dc-save"]'); await p.waitForTimeout(150);
  ok("a link that isn't a web address is refused in the page", /needs an address starting https/.test(await txt(p,"#dcErr")));
  await p.fill("#dc_links","IC memo https://files.example.test/memo\nhttps://files.example.test/model");
  await p.click('[data-act="dc-save"]'); await p.waitForTimeout(400);
  let D3=(await decs(p)).find(x=>x.deal==="d3");
  ok("added: through decision_request, with every field and both links; the form closes; hostile text shown as text", !!D3 && D3.ask==="Approve the "+HOSTILE && await p.evaluate(()=>window.__mock.rpcs.some(r=>r.fn==="decision_request" && r.args.p_fields.material.links.length===2 && r.args.p_fields.material.links[0].label==="IC memo"))
    && !(await p.$("#dcForm")) && !(await p.evaluate(()=>window.__xss)) && (await txt(p,"#dcBox")).includes('Price & "terms"'));
  ok("...and the Deals tab's strip counts it", /\(3, 1 overdue\)/.test(await txt(p,"#dcDeals")));
  ok("nothing else was written: no deal, note or setting", await p.evaluate(()=>window.__mock.log.filter(l=>["insert","update","upsert","delete"].includes(l.op)).length)===0);
  // edit
  await p.click(`#dc_${D3.id} [data-k="edit"]`); await p.waitForTimeout(150);
  ok("Edit fills the form with the request", await p.inputValue("#dc_owner")==="S. Patel" && /IC memo https:\/\/files\.example\.test\/memo/.test(await p.inputValue("#dc_links")));
  await p.fill("#dc_owner","M. Okafor"); await p.click('[data-act="dc-save"]'); await p.waitForTimeout(400);
  ok("Edit sends only what changed and the timeline says so", await p.evaluate(()=>{ const r=window.__mock.rpcs.filter(r=>r.fn==="decision_edit").pop(); return !!r && JSON.stringify(Object.keys(r.args.p_fields))==='["owner"]'; }) && /Changed owner · Recorded by Corp Dev 2/.test(await txt(p,`#dc_${D3.id}`)) && /owner, before\s*S\. Patel\s*owner, after\s*M\. Okafor/.test(await txt(p,`#dc_${D3.id} details.dcedit`)));
  // record
  await p.click(`#dc_${D3.id} [data-k="record"]`); await p.waitForTimeout(150);
  ok("Record decision leaves who decided empty (never filled in for you), suggests today, and says nothing else changes", await p.inputValue("#dc_maker")==="" && await p.inputValue("#dc_on")===day(0) && /not the deal's stage, and nothing is sent/.test(await txt(p,"#dcForm")), [await p.inputValue("#dc_maker"), await p.inputValue("#dc_on"), day(0)]);
  await p.click('[data-act="dc-save"]'); await p.waitForTimeout(150);
  ok("Record decision needs Approve, Decline or Discuss", /Choose Approve, Decline or Discuss/.test(await txt(p,"#dcErr")));
  await p.check('input[name="dc_outcome"][value="approve"]'); await p.fill("#dc_maker","Board of directors"); await p.fill("#dc_why","Within the range we set"); await p.fill("#dc_next","Send the LOI");
  await p.click('[data-act="dc-save"]'); await p.waitForTimeout(400);
  ok("decided: shown on the deal with who, why and next; it leaves the queue", /Decided/.test(await txt(p,`#dc_${D3.id} .dch`)) && /Approve, by Board of directors/.test(await txt(p,`#dc_${D3.id}`)) && /Why: Within the range we set\. Next: Send the LOI/.test(await txt(p,`#dc_${D3.id}`)) && /\(2, 1 overdue\)/.test(await txt(p,"#dcDeals")));
  ok("...the deal's stage is untouched and nothing outside the queue was written", await p.evaluate(()=>window.__mock.doc("deals","d3").stage)==="Screening" && await p.evaluate(()=>window.__mock.log.filter(l=>["insert","update","upsert","delete"].includes(l.op)).length)===0);
  // reopen
  await p.click(`#dc_${D3.id} [data-k="reopen"]`); await p.waitForTimeout(150);
  await p.click('[data-act="dc-save"]'); await p.waitForTimeout(150);
  ok("Reopen needs a reason", /Say why it is being reopened/.test(await txt(p,"#dcErr")));
  await p.fill("#dc_reason","Seller changed the terms"); await p.click('[data-act="dc-save"]'); await p.waitForTimeout(400);
  let t3=await txt(p,`#dc_${D3.id}`);
  ok("reopened: back in the queue, marked Reopened; the earlier outcome is still on the timeline", /Reopened/.test(t3) && /Decided: Approve, by Board of directors/.test(t3) && /Reopened: Seller changed the terms \(it was Approve\)/.test(t3) && /\(3, 1 overdue\)/.test(await txt(p,"#dcDeals")), t3);
  // replace
  await p.click(`#dc_${D3.id} [data-k="supersede"]`); await p.waitForTimeout(150);
  ok("Replace starts from the request as it is", (await p.inputValue("#dc_ask")).startsWith("Approve the "));
  await p.fill("#dc_ask","Approve the revised terms"); await p.fill("#dc_reason","New terms"); await p.click('[data-act="dc-save"]'); await p.waitForTimeout(400);
  const D3b=(await decs(p)).find(x=>x.deal==="d3" && x.status==="open");
  t3=await txt(p,`#dc_${D3.id}`);
  ok("superseded: the old one reads Replaced, links to the new, and keeps its whole timeline; the new one waits and links back", /Replaced/.test(t3) && /Replaced by\s*Approve the revised terms/.test(t3) && /Decided: Approve/.test(t3) && /Replaced with a new request: New terms/.test(t3)
    && !!D3b && /Replaces\s*Approve the/.test(await txt(p,`#dc_${D3b.id}`)) && !(await p.$(`#dc_${D3.id} [data-act="dc-form"]`)), t3);
  ok("...and the queue counts the new one only", /\(3, 1 overdue\)/.test(await txt(p,"#dcDeals")) && await out(p,"d3")===1);
  // withdraw
  await p.click(`#dc_${D3b.id} [data-k="withdraw"]`); await p.waitForTimeout(150);
  await p.fill("#dc_reason","Deal parked"); await p.click('[data-act="dc-save"]'); await p.waitForTimeout(400);
  ok("withdrawn: out of the queue, with the reason, and can be reopened", /Withdrawn/.test(await txt(p,`#dc_${D3b.id} .dch`)) && /Withdrawn: Deal parked/.test(await txt(p,`#dc_${D3b.id}`)) && !!(await p.$(`#dc_${D3b.id} [data-k="reopen"]`)) && await out(p,"d3")===0);
  // Cancel and keyboard
  await p.click(`#dc_${D3b.id} [data-k="reopen"]`); await p.waitForTimeout(100);
  ok("a form opens with the cursor in its first box", await p.evaluate(()=>document.activeElement&&document.activeElement.id==="dc_reason"), await p.evaluate(()=>document.activeElement&&(document.activeElement.id||document.activeElement.outerHTML.slice(0,80))));
  await p.click('[data-act="dc-cancel"]'); await p.waitForTimeout(100);
  ok("Cancel closes it and returns focus to its button", !(await p.$("#dcForm")) && await p.evaluate(()=>document.activeElement&&document.activeElement.dataset.k==="reopen"));
  await p.setViewportSize({width:390,height:844}); await p.waitForTimeout(150);
  await p.click(`#dc_${D3b.id} [data-k="reopen"]`); await p.waitForTimeout(100);
  ok("phone (390): the editor's block and a form, no sideways scroll", await noScroll(p));
  await shot(p,"decisions-corpdev-390.png");
  await p.close();

  // ---- 5. someone else records first
  p=await pg({reqs:[QUEUE[1]]});
  const H=(await decs(p))[0].id;
  await openDeal(p,"d1");
  await p.click(`#dc_${H} [data-k="record"]`); await p.waitForTimeout(150);
  await p.check('input[name="dc_outcome"][value="approve"]'); await p.fill("#dc_maker","Board of directors"); await p.fill("#dc_why","My reasons");
  await p.evaluate(id=>{ const x=window.__mock.store.decisions[id]; window.__mock.decisionAs("u2","decision_record",{p_id:id, p_expected:x.updated_at, p_outcome:{outcome:"decline", decisionMaker:"Dana Whitcombe", rationale:"Too expensive"}}); }, H);
  await p.click('[data-act="dc-save"]'); await p.waitForTimeout(600);
  const cf=await txt(p,`#dc_${H}`);
  ok("two people at once: the second gets a plain message naming who decided what; nothing of theirs is overwritten", /Corp Dev 1 recorded the decision \(Decline\) after you opened it, so nothing was saved/.test(cf) && (await decs(p))[0].status==="decided" && await p.evaluate(id=>Object.values(window.__mock.store.decision_events).filter(e=>e.decision_id===id && e.kind==="decided").length, H)===1, cf);
  ok("...the page shows what the other person recorded (read again) and keeps the typed form", /Decided: Decline, by Dana Whitcombe.*Too expensive.*Recorded by Corp Dev 1/.test(cf) && await p.inputValue("#dc_why")==="My reasons");
  await p.click('[data-act="dc-save"]'); await p.waitForTimeout(400);
  ok("...saving again explains it's been decided (reopen first)", /has been decided/.test(await txt(p,"#dcErr")));
  await p.close();

  // ---- 6. the trash, sign-out, many requests, nothing else
  p=await pg({reqs:QUEUE});
  await p.evaluate(()=>window.__mock.otherArchive("deal","d1")); await p.evaluate(()=>{ window.__mock.ping("deals"); refetch("deals"); }); await p.waitForTimeout(900);
  ok("a deal moved to the trash: its requests leave the queue and the count", await out(p)===3 && await out(p,"d1")===0 && !(/Approve the LOI/.test(await txt(p,"#dcDeals"))));
  const entry=await p.evaluate(()=>Object.values(window.__mock.store.archives)[0].id);
  await p.evaluate(e=>{ window.__mock.otherRestore(e); refetch("deals"); }, entry); await p.waitForTimeout(900);
  ok("...restored: back exactly", await out(p)===5 && await out(p,"d1")===2);
  const brief=await p.evaluate(()=>typeof copilotBrief==="function" ? copilotBrief(false) : "");
  ok("nothing of the queue in the Copilot brief", !/Approve the LOI|Raise the bid cap/.test(brief));
  await p.evaluate(()=>signOut()); await p.waitForTimeout(300);
  ok("sign-out forgets the queue: decisionsOutstanding() is null", await p.evaluate(()=>S.dc===null) && await out(p)===null);
  await p.close();
  p=await pg({reqs:[]});
  await p.evaluate(()=>{ for(let i=0;i<1100;i++) window.__mock.decisionAs("u2","decision_request",{p_deal:i%2?"d1":"d2", p_fields:{ask:"Made-up request "+i, deadline:""}}); });
  await p.evaluate(()=>dcLoad()); await p.waitForTimeout(200);
  ok("1,100 requests: every one is read (pages of 1,000), counted in total and per deal", await out(p)===1100 && await out(p,"d1")===550 && await p.evaluate(()=>window.__mock.reads.filter(r=>r.table==="decisions").length>=2));
  await p.close();

  // ---- 6b. the weekly snapshot (0013) reads the queue through window.decisionsOutstanding(dealId)
  for(const noDec of [false, true]){
    p=await pg({reqs:noDec?undefined:QUEUE, noDec, snaps:true});
    const doc=await p.evaluate(async()=>{
      // as just after opening: the queue's first read still on its way when the snapshot is built
      S.dc=null; window.__mock.onRead=i=>i.table==="decisions"?{delay:500}:null; dcLoad();
      const id="bl-"+snapBlId(), r=await snapCapture("manual", {id, label:"Decisions check"}); window.__mock.onRead=null;
      return r.error||r.wait ? {err:r.error||"waited: the fresh read before capture was not clean"} : (window.__mock.store.snapshots[id]||{}).doc; });
    const per=doc && doc.deals ? Object.fromEntries(doc.deals.map(r=>[r.id, r.decisions])) : null;
    if(!noDec) ok("weekly snapshots with 0014 installed: each deal's outstanding decisions are recorded (Harbor 2, Lumen 1, Summit 1, Cedar 1) and the total is 5, even when the snapshot is taken while the queue is still loading",
      !!per && per.d1===2 && per.d2===1 && per.d3===1 && per.d4===1 && doc.totals.decisionsOutstanding===5, doc);
    else ok("weekly snapshots without 0014: every deal's decisions and the total are n/d (null), never 0",
      !!per && Object.values(per).every(v=>v===null) && doc.totals.decisionsOutstanding===null, doc);
    await p.close();
  }

  // ---- 7. the CEO's prepared actions, page switch on
  p=await pg({ceoOn:true, ceo:true, reqs:[QUEUE[0]]});
  const E=(await decs(p))[0].id;
  await openDeal(p,"d2","view");
  ok("page switch on: the CEO sees Approve, Decline and Discuss on a waiting request", (await p.$$eval(`#dc_${E} [data-act="dc-respond"]`,x=>x.map(e=>e.textContent))).join()==="Approve,Decline,Discuss");
  await p.click(`#dc_${E} [data-act="dc-respond"][data-v="approve"]`); await p.waitForTimeout(400);
  ok("...with the database's switch off, the click is refused and says so; nothing changes", /isn't switched on/.test(await txt(p,`#dc_${E}`)) && (await decs(p))[0].status==="open" && await p.evaluate(()=>Object.values(window.__mock.store.decision_events).length)===1);
  await p.close();
  p=await pg({ceoOn:true, ceo:true, reqs:[QUEUE[0]], sw:{respond:true}});
  const E2=(await decs(p))[0].id;
  await openDeal(p,"d2","view");
  await p.fill("#dc_comment","Fine by me"); await p.click(`#dc_${E2} [data-act="dc-respond"][data-v="approve"]`); await p.waitForTimeout(400);
  const t2=await txt(p,`#dc_${E2}`);
  ok("both switches on (test only), advisory: recorded as the CEO's own response, given in the tracker by the CEO, still waiting, still in the queue", /The CEO's own response: approve: Fine by me.*given in the tracker by Dana Whitcombe/.test(t2), t2);
  ok("...the request is still open and counted", (await decs(p))[0].status==="open" && await out(p)===1 && /Waiting/.test(t2));
  await p.close();

  ok("no page errors", errs.length===0, errs);
  ok("no stray requests", stray.length===0, stray);
  console.log(`${pass} passed, ${fail} failed`); await b.close(); process.exit(fail?1:0);
})().catch(e=>{ console.log("FAIL crashed "+(e&&e.stack||e)); console.log(`${pass} passed, ${fail+1} failed`); process.exit(1); });
