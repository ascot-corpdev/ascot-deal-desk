// Fixes from the independent review of the decision queue's page (section "the decision queue" in web/index.html),
// each a check that failed before: the CEO's queue ignores the Acquire / Add filter (H1); a half-filled form survives
// any redraw and "who decided" is never filled in for you (H2, D3); the section comes back after signing out and in
// again, both roles (H3); Corp Dev's links land on the request in the editor, in view and focused (M1); saving again
// after a conflict on Edit keeps the other person's changes (M2); a sign-out mid-read never freezes the queue (M3);
// a recorded outcome that differs from the CEO's own response is flagged (M4); an edit's full before and after (M5);
// Discuss keeps a request waiting, marked with the day (D2); Recently decided on the CEO dashboard, both lists capped
// (D4); every line says who recorded it, apart from who decided (D5); how long each has waited (D6); and the low ones:
// a hostile edited key, the dashboard's own failure message, keyboard focus, the trash mentioning requests, and the
// queue's ordering and overdue arithmetic as a pure block. Every deal, person and figure here is made up.
const OUTDIR=require("path").join(__dirname,"../out"); require("fs").mkdirSync(OUTDIR,{recursive:true});
const { chromium } = require("playwright"); const fs=require("fs"), path=require("path");
const WEB=path.join(__dirname,"../../web"); const MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8"); const BASE="http://localhost:8123/";
const PAGE=fs.readFileSync(process.env.DEC_PAGE||WEB+"/index.html","utf8");   // DEC_PAGE=<an older index.html> shows what these checks caught
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };
const DAY=86400000, now=Date.now(), iso=ms=>{ const d=new Date(ms); return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10); };
const day=n=>iso(now+n*DAY);
const SEED=[
  ["deals","d1",{codename:"Project Harbor",target:"Calloway Insurance Co",stage:"LOI",track:"Acquire",ev:120,bankerIds:[],links:[],updatedAt:now-DAY}],
  ["deals","d2",{codename:"Project Lumen",target:"Tarrow Mutual",stage:"Diligence",track:"Add",ev:340,bankerIds:[],links:[],updatedAt:now-DAY}],
  ["deals","d3",{codename:"Project Summit",target:"Northwind Holdings",stage:"Screening",bankerIds:[],links:[],updatedAt:now-DAY}]];
const R=(ask, deadline, extra={})=>({ask, recommendation:"Approve", owner:"A. Chen", deadline:deadline||"", material:{text:"IC memo v3", links:[{label:"IC memo", url:"https://files.example.test/memo"}]}, ...extra});
const REC=o=>({outcome:"approve", decisionMaker:"Board of directors", rationale:"Within the range", ...o});

(async()=>{
  const b=await chromium.launch(); const errs=[];
  async function pg(opts={}){
    const ctx=await b.newContext({viewport:opts.vp||{width:1440,height:800}});
    const p=await ctx.newPage(); p.on("pageerror",e=>errs.push(String(e)));
    const html=opts.ceoOn ? PAGE.replace("const CEO_DECISIONS=false;","const CEO_DECISIONS=true;") : PAGE;
    await ctx.route("**/*",r=>{ const u=r.request().url();
      if(/supabase\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:MOCK});
      if(/config\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:'window.DEALDESK_CONFIG={supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k"};'});
      if(u.startsWith(BASE)) return r.fulfill({contentType:"text/html",body:html});
      return r.fulfill({status:404,body:""}); });
    await p.addInitScript(([s,o])=>{ window.__seed=s; if(o.sw) window.__decisionsCeo=o.sw; }, [opts.seed||SEED, {sw:opts.sw||null}]);
    await p.goto(BASE+(opts.hash||"#deals")); await p.waitForTimeout(500);
    await p.evaluate(()=>{ window.__mock.store.profiles.c1={id:"c1", username:"ceo", display_name:"Dana Whitcombe", role:"ceo"}; S.profiles.c1={name:"Dana Whitcombe", username:"ceo", role:"ceo"}; });
    if(opts.reqs) await p.evaluate(rs=>{ for(const [deal,f] of rs) window.__mock.decisionAs("u2","decision_request",{p_deal:deal,p_fields:f}); }, opts.reqs);
    if(opts.plant) await p.evaluate(opts.plant);
    await p.evaluate(()=>dcLoad());
    if(opts.ceo) await p.evaluate(()=>{ S.session.role="ceo"; window.__mock.store.profiles.u1.role="ceo"; window.__mock.store.profiles.u1.display_name="Dana Whitcombe"; window.__mock.store.profiles.c1.role="corpdev"; location.hash="#ceo"; render(); });
    await p.waitForTimeout(200); return p; }
  const txt=(p,sel)=>p.textContent(sel).then(t=>(t||"").replace(/\s+/g," ").trim()).catch(()=>"");
  const openDeal=async(p,id,mode)=>{ await p.evaluate(([i,m])=>goRecord("deal",i,m),[id,mode]); await p.waitForTimeout(350); };
  const decs=p=>p.evaluate(()=>Object.values(window.__mock.store.decisions).map(x=>({id:x.id, deal:x.deal_id, status:x.status, ask:x.doc.ask, owner:x.doc.owner, deadline:x.doc.deadline})));
  const as=(p,who,fn,args)=>p.evaluate(([w,f,a])=>window.__mock.decisionAs(w,f,a),[who,fn,args]);
  const latest=(p,id)=>p.evaluate(i=>window.__mock.store.decisions[i].updated_at,id);
  const focusId=p=>p.evaluate(()=>document.activeElement && (document.activeElement.id||document.activeElement.tagName));
  const inView=(p,id)=>p.evaluate(i=>{ const el=document.getElementById("dc_"+i), box=document.querySelector("#drawerRoot .drawer-b"); if(!el||!box) return false; const r=el.getBoundingClientRect(), v=box.getBoundingClientRect(); return r.top<v.bottom && r.bottom>v.top; },id);

  // ---- H1: the CEO's queue doesn't depend on the Acquire / Add filter
  let p=await pg({ceo:true, reqs:[["d2", R("Approve the capacity deal", day(-3))]]});
  await p.click('[data-act="ceo-track"][data-v="acquire"]'); await p.waitForTimeout(200);
  ok("H1: with Acquire chosen, an overdue request on an Add deal still shows in Decisions needed", /Approve the capacity deal/.test(await txt(p,"#ceoDecisions")) && !/Nothing is waiting/.test(await txt(p,"#ceoDecisions")), await txt(p,"#ceoDecisions"));
  await p.click('[data-act="ceo-track"][data-v="all"]'); await p.close();

  // ---- H2 / D3: a half-filled form survives redraws; "who decided" is never filled in for you
  for(const mode of ["view", undefined]){
    p=await pg({reqs:[["d1", R("Approve the LOI", day(5))]]}); const id=(await decs(p))[0].id;
    await openDeal(p,"d1",mode); const kind=await p.evaluate(()=>S.drawer.kind);
    await p.click(`#dc_${id} [data-k="record"]`); await p.waitForTimeout(150);
    ok(`D3 (${kind}): Record decision leaves "who decided" empty`, await p.inputValue("#dc_maker")==="", await p.inputValue("#dc_maker"));
    await p.check('input[name="dc_outcome"][value="decline"]'); await p.fill("#dc_maker","Board of directors"); await p.fill("#dc_why","Price too high"); await p.fill("#dc_next","Tell the seller");
    await p.evaluate(()=>window.__mock.otherInsert("notes","nX",{kind:"Update",text:"unrelated",dealId:"d2",createdAt:Date.now()})); await p.waitForTimeout(900);
    await p.evaluate(()=>window.__mock.otherSave("deals","d1",{nextStep:"Call the banker"})); await p.waitForTimeout(900);
    const kept={outcome:await p.evaluate(()=>(document.querySelector('input[name="dc_outcome"]:checked')||{}).value||null), maker:await p.inputValue("#dc_maker").catch(()=>null), why:await p.inputValue("#dc_why").catch(()=>null), next:await p.inputValue("#dc_next").catch(()=>null)};
    ok(`H2 (${kind}): after unrelated and related live changes the half-filled form is all still there`, JSON.stringify(kept)===JSON.stringify({outcome:"decline", maker:"Board of directors", why:"Price too high", next:"Tell the seller"}), kept);
    await p.close();
  }
  p=await pg({reqs:[["d1", R("Approve the LOI", day(5))]]}); { const id=(await decs(p))[0].id; await openDeal(p,"d1");
    await p.click(`#dc_${id} [data-k="record"]`); await p.waitForTimeout(150); await p.check('input[name="dc_outcome"][value="approve"]');
    for(const [maker, why, re] of [["", "x", /Say who made the decision/], ["--", "x", /Say who made the decision/], ["Board", "  ", /Say why it was decided/]]){
      await p.fill("#dc_maker",maker); await p.fill("#dc_why",why); await p.click('[data-act="dc-save"]'); await p.waitForTimeout(200);
      ok(`D3: Record with who "${maker}" and why "${why}" is stopped, and the message has the focus`, re.test(await txt(p,"#dcErr")) && await focusId(p)==="dcErr" && (await decs(p))[0].status==="open", [await txt(p,"#dcErr"), await focusId(p)]);
    }
    await p.fill("#dc_maker","Board"); await p.fill("#dc_why","Agreed"); await p.click('[data-act="dc-save"]'); await p.waitForTimeout(400);
    ok("LOW: after a save the focus is on the request", await focusId(p)===`dc_${id}`, await focusId(p)); }
  await p.close();

  // ---- H3: signing out and in again, both roles: the section is drawn once the queue has loaded, with no other redraw
  for(const role of ["corpdev","ceo"]){
    p=await pg({ceo:role==="ceo", reqs:[["d1", R("Approve the LOI", day(-1))]]});
    await p.evaluate(()=>{ location.hash="#ceo"; }); await p.waitForTimeout(300);
    await p.evaluate(()=>signOut()); await p.waitForTimeout(300);
    await p.fill("#li_user","someone"); await p.fill("#li_pw","pw-pw-pw-pw"); await p.click("#loginForm button"); await p.waitForTimeout(2500);
    const got=await p.evaluate(()=>({role:S.session&&S.session.role, view:S.view, rows:document.querySelectorAll("#ceoDecisions li.dcq").length}));
    ok(`H3 (${role}): signed out and in again in the same tab, Decisions needed shows on the dashboard`, got.role===role && got.view==="ceo" && got.rows===1, got);
    await p.close();
  }

  // ---- M1: Corp Dev's links land on the request in the editor, in view and focused
  { const reqs=[["d1", R("Approve the LOI", day(-2))], ["d1", R("Raise the cap", day(3))], ["d1", R("Hire the actuarial adviser", day(4))]];
    for(const how of ["strip","deep link","quick find"]){
      p=await pg({reqs, vp:{width:1440,height:700}}); const id=(await decs(p)).find(x=>x.ask==="Hire the actuarial adviser").id;
      if(how==="strip") await p.click(`#dcDeals #dcq_${id} a.dclink`);
      else if(how==="deep link") await p.evaluate(i=>{ location.hash="#decision/"+i; }, id);
      else { await p.evaluate(()=>qfOpen()); await p.fill("#qf_q","actuarial adviser"); await p.waitForTimeout(250); await p.keyboard.press("Enter"); }
      await p.waitForTimeout(800);
      ok(`M1 (${how}): Corp Dev lands in the deal's editor with the request in view and focused`, await p.evaluate(()=>S.drawer&&S.drawer.kind)==="deal" && await focusId(p)===`dc_${id}` && await inView(p,id), [await p.evaluate(()=>S.drawer&&S.drawer.kind), await focusId(p), await inView(p,id)]);
      await p.close();
    } }

  // ---- M2: saving again after a conflict keeps the other person's changes
  p=await pg({reqs:[["d1", R("Approve the LOI", day(5))]]}); { const id=(await decs(p))[0].id; await openDeal(p,"d1");
    await p.click(`#dc_${id} [data-k="edit"]`); await p.waitForTimeout(150);
    await as(p,"u2","decision_edit",{p_id:id, p_expected:await latest(p,id), p_fields:{owner:"M. Okafor"}});
    await p.fill("#dc_deadline", day(9)); await p.click('[data-act="dc-save"]'); await p.waitForTimeout(600);
    ok("M2: the first save meets the conflict, saying who changed it", /changed this request after you opened it/.test(await txt(p,`#dc_${id}`)));
    await p.click('[data-act="dc-save"]'); await p.waitForTimeout(500);
    const d=(await decs(p))[0];
    ok("M2: saving again applies only my change (the deadline) and keeps theirs (the owner)", d.owner==="M. Okafor" && d.deadline===day(9), d); }
  await p.close();

  // ---- M3: a sign-out mid-read never freezes the queue
  p=await pg({ceo:true, reqs:[["d1", R("Approve the LOI", day(-1))]]});
  await p.evaluate(()=>{ window.__mock.onRead=i=>/decision/.test(i.table)?{delay:600}:null; window.dispatchEvent(new Event("focus")); }); await p.waitForTimeout(450);
  await p.evaluate(()=>window.__mock.authEvent("SIGNED_OUT"));   // Supabase says the login was signed out (an expired session)
  await p.waitForTimeout(900); await p.evaluate(()=>{ window.__mock.onRead=null; });
  ok("M3: after the sign-out, nothing is left marked as reading", await p.evaluate(()=>!S.dc || !S.dc.inflight));
  await p.fill("#li_user","someone"); await p.fill("#li_pw","pw-pw-pw-pw"); await p.click("#loginForm button"); await p.waitForTimeout(1500);
  await p.evaluate(()=>{ S.session.role="ceo"; location.hash="#ceo"; render(); });
  await p.evaluate(()=>window.__mock.decisionAs("u2","decision_request",{p_deal:"d2", p_fields:{ask:"Made after the sign-in", deadline:""}}));
  await p.evaluate(()=>window.dispatchEvent(new Event("focus"))); await p.waitForTimeout(900);
  ok("M3: signed in again, a change elsewhere shows after the window gets focus", /Made after the sign-in/.test(await txt(p,"#ceoDecisions")), await txt(p,"#ceoDecisions"));
  await p.close();

  // ---- D2 / D5 / D6 / M4 / M5 on one request
  p=await pg({ceoOn:false, reqs:[["d1", R("Approve the LOI", day(-4))]], sw:{respond:true}}); { const id=(await decs(p))[0].id;
    ok("D6: the waiting strip says how long each has waited", /Waiting 0 days|Waiting since today|waiting since today/i.test(await txt(p,`#dcDeals #dcq_${id}`)), await txt(p,`#dcDeals #dcq_${id}`));
    await as(p,"u2","decision_edit",{p_id:id, p_expected:await latest(p,id), p_fields:{material:{text:"IC memo v4", links:[{label:"Model", url:"https://files.example.test/model"}]}}});
    await p.evaluate(()=>dcLoad()); await openDeal(p,"d1");
    const ed=await p.$(`#dc_${id} details.dcedit`);
    ok("M5: an edit's line opens to show what it changed in full, supporting material before and after", !!ed && /IC memo v3/.test(await p.evaluate(e=>e.textContent,ed)) && /IC memo v4/.test(await p.evaluate(e=>e.textContent,ed)) && /files\.example\.test\/model/.test(await p.evaluate(e=>e.textContent,ed)));
    await p.click(`#dc_${id} [data-k="record"]`); await p.waitForTimeout(150);
    await p.check('input[name="dc_outcome"][value="discuss"]'); await p.fill("#dc_maker","Dana Whitcombe"); await p.fill("#dc_why","Talked it through at the Monday meeting"); await p.fill("#dc_next","Bring the revised model");
    await p.click('[data-act="dc-save"]'); await p.waitForTimeout(500);
    ok("D2: Discuss keeps the request waiting, marked as discussed with the day", (await decs(p))[0].status==="open" && /Discussed on/.test(await txt(p,`#dc_${id}`)) && /Discussed on/.test(await txt(p,`#dcDeals #dcq_${id}`)), await txt(p,`#dcDeals #dcq_${id}`));
    ok("D5: the discussion's line says who recorded it, apart from who was in it", /Recorded by Corp Dev 2/.test(await txt(p,`#dc_${id} .dctl`)) && /Dana Whitcombe/.test(await txt(p,`#dc_${id} .dctl`)), await txt(p,`#dc_${id} .dctl`));
    // the CEO's own response (switch on, test only), then Corp Dev records the other outcome
    await p.evaluate(()=>{ window.__mock.store.profiles.c1.role="ceo"; });
    await as(p,"ceo","decision_respond",{p_id:id, p_expected:await latest(p,id), p_outcome:"decline", p_comment:"Not at this price"});
    await as(p,"u2","decision_record",{p_id:id, p_expected:await latest(p,id), p_outcome:REC({decisionMaker:"Dana Whitcombe"})});
    await p.evaluate(()=>dcLoad()); await p.waitForTimeout(300);
    const t=await txt(p,`#dc_${id}`);
    ok("D5: the CEO's own response reads as hers, distinct from what Corp Dev recorded as decided", /The CEO's own response: decline/.test(t) && /Decided: Approve, by Dana Whitcombe/.test(t) && /Recorded by Corp Dev 1/.test(t), t);
    ok("M4: a recorded outcome that differs from the CEO's own response is flagged on screen", /differs from the CEO's own response/.test(t), t); }
  await p.close();

  // ---- D4: Recently decided, and both lists capped
  { const reqs=[...Array(11)].map((_,i)=>["d"+(1+i%3), R("Waiting request "+i, day(-i))]);
    p=await pg({ceo:true, reqs:[...reqs, ["d1", R("To approve", day(2))], ["d2", R("To withdraw", "")], ["d3", R("To replace", "")]]});
    const all=await decs(p), idOf=a=>all.find(x=>x.ask===a).id;
    await as(p,"u2","decision_record",{p_id:idOf("To approve"), p_expected:await latest(p,idOf("To approve")), p_outcome:REC({decisionMaker:"Dana Whitcombe"})});
    await as(p,"u2","decision_withdraw",{p_id:idOf("To withdraw"), p_expected:await latest(p,idOf("To withdraw")), p_reason:"No longer needed"});
    await as(p,"u2","decision_supersede",{p_id:idOf("To replace"), p_expected:await latest(p,idOf("To replace")), p_fields:{ask:"The replacement"}, p_reason:"Terms moved"});
    await p.evaluate(()=>dcLoad()); await p.waitForTimeout(300);
    const rec=await txt(p,"#dcRecent");
    ok("D4: Recently decided lists what was decided, withdrawn and replaced, each saying who recorded it and when, linked to the deal", /To approve/.test(rec) && /Approve, by Dana Whitcombe/.test(rec) && /To withdraw/.test(rec) && /Withdrawn/.test(rec) && /To replace/.test(rec) && /Replaced/.test(rec) && /recorded by Corp Dev 1/i.test(rec) && (await p.$$eval("#dcRecent a.dclink",x=>x.length))===3, rec);
    ok("D4: the queue is capped (the first 8 and a Show all button), so the dashboard stays light", (await p.$$eval("#ceoDecisions ul.dclist:not(#dcRecentList) li.dcq",x=>x.length))===8 && /Show all 12/.test(await txt(p,"#ceoDecisions")), [await p.$$eval("#ceoDecisions li.dcq",x=>x.length), await txt(p,"#ceoDecisions button")]);
    await p.close(); }

  // ---- LOW: a hostile key in an edited event, the dashboard's failure, the trash, the pure block
  p=await pg({plant:`(() => { const st=window.__mock.store, t="2026-11-04T12:00:01.001+00:00";
      st.decisions.dy={id:"dy", deal_id:"d1", status:"open", doc:{ask:"plain"}, created_at:t, created_by:"u2", updated_at:t, updated_by:"u2"};
      st.decision_events.ey={id:"ey", decision_id:"dy", kind:"edited", doc:{byName:"A", changes:{'<img src=x onerror="window.__xss=1">':{from:"a", to:"b"}}}, created_at:t, created_by:"u2"}; })()`});
  await openDeal(p,"d1"); await p.waitForTimeout(300);
  ok("LOW: an edited event with a hostile field name is shown as text", !(await p.evaluate(()=>window.__xss)) && (await p.$$eval("#dcBox img",x=>x.length))===0 && /onerror/.test(await txt(p,"#dc_dy")));
  await p.close();
  p=await pg({ceo:true, reqs:[["d1", R("Approve the LOI", day(-1))]]});
  await p.evaluate(async()=>{ S.dc=null; window.__mock.onRead=i=>/decision/.test(i.table)?{error:{code:"",message:"TypeError: Failed to fetch"}}:null; await dcLoad(); window.__mock.onRead=null; render(); });
  ok("LOW: the CEO's dashboard says so when the queue can't be read, with Try again", /Couldn't load/.test(await txt(p,"#ceoDecisions")) && !!(await p.$('#ceoDecisions [data-act="dc-reload"]')));
  await p.click('#ceoDecisions [data-act="dc-reload"]'); await p.waitForTimeout(500);
  ok("LOW: ...and Try again reads it", /Approve the LOI/.test(await txt(p,"#ceoDecisions")));
  await p.close();
  p=await pg({reqs:[["d1", R("Approve the LOI", day(1))]]});
  await openDeal(p,"d1"); await p.click('[data-act="del-deal"]'); await p.waitForTimeout(200);
  ok("LOW: Move to trash says the deal's decision requests go with it", /decision requests/.test(await txt(p,"#drawerRoot .drawer-f")), await txt(p,"#drawerRoot .drawer-f"));
  await p.click('[data-act="del-deal-yes"]'); await p.waitForTimeout(700);
  await p.evaluate(()=>{ location.hash="#trash"; }); await p.waitForTimeout(500);
  ok("LOW: the trash's \"what went with it\" counts the decision requests", /1 decision request/.test(await txt(p,"#view")), await txt(p,"#view"));
  await p.close();
  { const m=/\/\/ decision-queue-begin\n([\s\S]*?)\/\/ decision-queue-end/.exec(PAGE);
    ok("LOW: the queue's ordering and overdue arithmetic are a marked pure block", !!m);
    if(m){ const Q=new Function(m[1]+"\nreturn {dcOverdueDays, dcQueueOrder};")();
      const rows=[{id:"a", status:"open", doc:{deadline:"2026-12-13"}, created_at:"1"}, {id:"b", status:"open", doc:{deadline:"2026-12-14"}, created_at:"2"}, {id:"c", status:"reopened", doc:{deadline:""}, created_at:"3"}, {id:"d", status:"decided", doc:{deadline:"2026-12-01"}, created_at:"4"}, {id:"e", status:"open", doc:{deadline:"2026-12-10"}, created_at:"5"}];
      ok("LOW (pure): overdue is by the reader's own date: on 14 Dec the 13th is 1 day overdue, the 14th isn't", Q.dcOverdueDays(rows[0],"2026-12-14")===1 && Q.dcOverdueDays(rows[1],"2026-12-14")===0 && Q.dcOverdueDays(rows[0],"2026-12-13")===0);
      ok("LOW (pure): a decided request is never overdue", Q.dcOverdueDays(rows[3],"2026-12-14")===0);
      ok("LOW (pure): the queue: overdue longest first, then the nearest deadline, then none; decided left out", Q.dcQueueOrder(rows,"2026-12-14").map(x=>x.id).join()==="e,a,b,c"); } }

  ok("no page errors", errs.length===0, errs);
  console.log(`${pass} passed, ${fail} failed`); await b.close(); process.exit(fail?1:0);
})().catch(e=>{ console.log("FAIL crashed "+(e&&e.stack||e)); console.log(`${pass} passed, ${fail+1} failed`); process.exit(1); });
