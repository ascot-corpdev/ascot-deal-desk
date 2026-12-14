// Fixes from the two reviews of the newer features. Each block is one item and fails on the page as it was before:
// S1 Tidy up's "no updates or notes" fingerprint leaves Alert notes out; S2 calendar files can't gain a line or a
// property from a stored value; S3 sign-out forgets the newer views' state and caches; D1 an untouched deal editor is
// never "unsaved" because the stage ticks a key date; D2 #watchlist/<id> opens the entry in a new tab; D3 Tidy up keeps
// dismissals this page can't judge, and the row stays under its cap; D4 Clear follow-up stops when someone changed the
// note; D5 impossible dates and non-text labels read as none and are never rewritten; D6 list fields that aren't lists
// don't break the newer sections; and the two smaller items (an untouched stored other date never blocks a save; the
// compare bar shows on the Board). Both roles, 390px, no page errors, nothing sent. Every name here is made up.
const OUTDIR=require("path").join(__dirname,"../out"); require("fs").mkdirSync(OUTDIR,{recursive:true});
const { chromium } = require("playwright"); const fs=require("fs"), path=require("path");
const WEB=path.join(__dirname,"../../web"); const MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8"); const BASE="http://localhost:8123/";
const MOCK_CEO=MOCK.replace('display_name:"Corp Dev 2", role:"corpdev"','display_name:"Chief Exec", role:"ceo"');
const PPTX=fs.readFileSync(path.join(__dirname,"../../node_modules/pptxgenjs/dist/pptxgen.bundle.js"),"utf8");
const SHOTS=process.env.RF_SHOTS||require("path").join(__dirname,"../out/shots");
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };

const DAY=86400000, now=Date.now(), iso=ms=>{ const d=new Date(ms); return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10); };
const day=n=>iso(now+n*DAY);
const BAD=/NaN|undefined|Invalid Date|\[object Object\]/;
// the page's own fingerprint, to check what a stored one was made from
const tdFp=vals=>{ const s=JSON.stringify(vals.map(v=>v==null?"":v)); let h=0x811c9dc5; for(let i=0;i<s.length;i++){ h^=s.charCodeAt(i); h=Math.imul(h,16777619); } return (h>>>0).toString(36); };
const base={type:"Acquisition",priority:"Medium",origin:"Proprietary",vision2030:"Core",bankerIds:[],links:[],createdAt:now-90*DAY,updatedAt:now-DAY,stageSince:now-20*DAY};

(async()=>{
  const b=await chromium.launch(); const errs=[], stray=[];
  async function pg(opts={}){
    const ctx=await b.newContext({viewport:opts.vp||{width:1440,height:900}, timezoneId:opts.tz, acceptDownloads:true});
    const p=await ctx.newPage(); p.errs=[]; p.files=[];
    p.on("pageerror",e=>{ errs.push(String(e)); p.errs.push(String(e)); });
    p.on("download", async d=>{ const f=await d.path(); p.files.push({name:d.suggestedFilename(), text:fs.readFileSync(f,"utf8")}); });
    await ctx.route("**/*",r=>{ const u=r.request().url();
      if(u.includes("/functions/v1/")) return r.fulfill({status:404,contentType:"application/json",body:'{"code":"NOT_FOUND"}'});
      if(/supabase\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:opts.ceo?MOCK_CEO:MOCK});
      if(/config\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:'window.DEALDESK_CONFIG={supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k"};'});
      if(u==="https://cdn.jsdelivr.net/npm/pptxgenjs@4.0.1/dist/pptxgen.bundle.js") return r.fulfill({contentType:"application/javascript",body:PPTX});
      if(u.split("#")[0]===BASE) return r.fulfill({contentType:"text/html",body:fs.readFileSync(WEB+"/index.html","utf8").replace("const SHOW_TEAM_TAB=false","const SHOW_TEAM_TAB=true")});
      if(/google\.com\/s2\/favicons/.test(u)) return r.fulfill({status:404,body:""});
      stray.push(u); return r.fulfill({status:404,body:""}); });
    if(opts.time) await p.clock.install({time:opts.time});
    await p.addInitScript(s=>{ window.__seed=s; },opts.seed||[]);
    await p.goto(BASE+(opts.hash||"#deals")); await p.waitForTimeout(opts.wait||600);
    return p; }
  const txt=(p,sel)=>p.textContent(sel).then(t=>(t||"").replace(/\s+/g," ").trim()).catch(()=>"");
  const shown=(p,sel)=>p.innerText(sel).catch(()=>"");
  const doc=(p,t,id)=>p.evaluate(([t,i])=>window.__mock.doc(t,i),[t,id]);
  const writes=p=>p.evaluate(()=>window.__mock.log.filter(l=>l.op!=="select"));
  const noScroll=p=>p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth);
  const shot=async(p,name)=>{ await p.waitForTimeout(150); await p.screenshot({path:OUTDIR+"/"+name}); try{ fs.mkdirSync(SHOTS,{recursive:true}); fs.copyFileSync(OUTDIR+"/"+name, SHOTS+"/"+name); }catch{} };
  const go=async(p,h,w)=>{ await p.evaluate(x=>{ location.hash=x; },h); await p.waitForTimeout(w||300); };
  const close=async p=>{ await p.evaluate(()=>document.querySelector('#drawerRoot [data-act="close"]')?.click()); await p.waitForTimeout(120); };
  let p;

  // ---- S1. Tidy up's stalled line: the fingerprint is made only from what the CEO login can read too
  { const callAt=now-90*DAY, alertAt=now-40*DAY+12345;
    const deal={...base,codename:"Project Quiet",target:"Quiet Example Co",stage:"Screening",lead:"A. Chen",nextStep:"Call",nextStepDate:day(9),ceoSummary:"s",createdAt:now-200*DAY,updatedAt:now-100*DAY};
    const seed=[["deals","q1",deal],["notes","na",{kind:"Alert",dealId:"q1",text:"sent",to:["r@example.test"],count:1,authorId:"u2",createdAt:alertAt}],
      ["notes","nc",{kind:"Call",dealId:"q1",text:"older call",authorId:"u2",createdAt:callAt}],["settings","alerts",{recipients:[{name:"R",email:"r@example.test"}]}]];
    p=await pg({seed});
    await p.click("#tdBtn"); await p.waitForTimeout(200);
    ok("S1: the deal shows as quiet for Corp Dev", await p.evaluate(()=>tdItems().some(i=>i.key==="stalled:q1")));
    await p.click('[data-act="td-dismiss"][data-k="stalled:q1"]'); await p.waitForTimeout(400);
    const fp=(await doc(p,"settings","tidy")).dismissed["stalled:q1"];
    ok("S1: the stored fingerprint is the deal's dates and non-Alert notes alone, not the Alert note's time", fp===tdFp([callAt]) && fp!==tdFp([alertAt]), {fp, mine:tdFp([callAt])});
    await p.evaluate(t=>{ window.__mock.store.notes.na.doc.createdAt=t; window.__mock.ping("notes"); }, alertAt+3*DAY); await p.waitForTimeout(500);
    ok("S1: the Alert note's time changing changes nothing: same fingerprint, still dismissed", await p.evaluate(f=>{ const i=tdItems().find(x=>x.key==="stalled:q1"); return !!i && i.fp===f && !tdOpenItems().some(x=>x.key==="stalled:q1"); }, fp));
    await p.evaluate(t=>{ window.__mock.seed("notes","nd",{kind:"Call",dealId:"q1",text:"a newer call",authorId:"u2",createdAt:t}); window.__mock.ping("notes"); }, now-33*DAY); await p.waitForTimeout(500);
    ok("S1: a real change (a newer call, still quiet) brings the line back", await p.evaluate(()=>tdOpenItems().some(x=>x.key==="stalled:q1")) && (await txt(p,"#tdPanel")).includes("Project Quiet: no deal updates or team notes in 33 days"));
    await p.close();
    // every other fingerprint: the same with and without what only Corp Dev can read (Alert notes, the alerts row)
    const rich=[["deals","r1",{...base,codename:"Project Harbor",target:"Calloway Insurance Co",stage:"LOI",lead:"",ev:"",keyRisks:"",updatedAt:now-60*DAY,createdAt:now-200*DAY}],
      ["deals","r2",{...base,codename:"Project Summit",target:"Northwind Holdings",stage:"Diligence",nextStep:"x",nextStepDate:day(-3),origin:"Banker-led",updatedAt:now-50*DAY,createdAt:now-200*DAY}],
      ["deals","r3",{...base,codename:"Project Harbor Two",target:"Calloway Insurance",stage:"Dead",updatedAt:now-5*DAY}],
      ["bankers","k1",{name:"Ann Lee",firm:"Example Partners",lastContact:day(-200)}],["bankers","k2",{name:"ann lee",firm:"Example Partners",email:"ann@example.test"}]];
    const alerts=[["notes","a1",{kind:"Alert",dealId:"r1",text:"x",to:["r@example.test"],count:1,authorId:"u2",createdAt:now-45*DAY}],["notes","a2",{kind:"Alert",dealId:"r2",text:"x",to:["r@example.test"],count:1,authorId:"u2",createdAt:now-35*DAY}],
      ["settings","alerts",{recipients:[{name:"R",email:"r@example.test"}]}]];
    const fps=async seed=>{ const q=await pg({seed}); const m=await q.evaluate(()=>Object.fromEntries(tdItems().map(i=>[i.key,i.fp]))); await q.close(); return m; };
    const withA=await fps([...rich,...alerts]), without=await fps(rich), both=Object.keys(withA).filter(k=>k in without);
    ok("S1: no Tidy up fingerprint depends on Alert notes or the alerts row", both.length>=8 && both.every(k=>withA[k]===without[k]) && Object.keys(withA).length===Object.keys(without).length, {both:both.length, diff:both.filter(k=>withA[k]!==without[k])});
  }

  // ---- S2. Calendar files: a stored value can't add a line or a property to any file the page builds
  { const hostile=[["deals","h1",{...base,codename:"Project Lumen\rATTENDEE:mailto:cr@evil.example.test",target:"T",stage:"Diligence",nextStep:"Call\r\nATTENDEE:mailto:ns@evil.example.test",nextStepDate:day(3),
        otherDates:[{id:"o1\r\nATTENDEE;RSVP=TRUE:mailto:boss@evil.example.test\r\nX-A:",date:day(10),done:false,label:"Site visit\rX-B:1"},
          {id:"o2;X-A=1:mailto:boss@evil.example.test",date:day(11),done:false,label:"Visit two"}],exclusivityDate:day(12)}],
      ["deals","h2",{...base,codename:"Project Cedar\nATTENDEE:mailto:la@evil.example.test",stage:"On hold",lookAgainDate:day(-1),lookAgainWhy:"x"}],
      ["bankers","bk1",{name:"Ann Lee\rATTENDEE:mailto:fu@evil.example.test",firm:"Example Partners",followUpDate:day(-1),followUpNote:"n"}]];
    p=await pg({seed:hostile});
    const grab=async(sel,n)=>{ const before=p.files.length; await p.evaluate(s=>document.querySelector(s).click(), sel); for(let i=0;i<30 && p.files.length<before+(n||1);i++) await p.waitForTimeout(100); return p.files.slice(before); };
    await grab('[data-act="ics-all"]');
    await grab('#fuDeals [data-act="fu-ics"][data-k="deal"]');
    await go(p,"#bankers",500); await grab('#fuBankers [data-act="fu-ics"][data-k="banker"]');
    await p.evaluate(()=>goRecord("deal","h1","view")); await p.waitForTimeout(400);
    await grab('#drawerRoot [data-act="ics-next"]');
    await grab('#drawerRoot [data-act="ics-kd"][data-k^="o-o2"]');
    await grab('#drawerRoot [data-act="ics-kd"][data-k="exclusivityDate"]');
    await close(p); await go(p,"#deal/h1",500);   // the editor's own buttons (Corp Dev)
    await grab('#drawerRoot [data-act="ics-next-form"]');
    await grab('#drawerRoot [data-act="ics-kd-form"][data-k^="o-o2"]');
    const PROPS=["BEGIN","END","VERSION","PRODID","CALSCALE","METHOD","UID","DTSTAMP","DTSTART","DTEND","TRANSP","SUMMARY","DESCRIPTION","URL","ACTION","TRIGGER"];
    const bad=[];
    for(const f of p.files){ const lines=f.text.replace(/\r\n /g,"").split("\r\n").filter(Boolean);
      for(const l of lines){ const name=l.split(/[:;]/)[0]; if(!PROPS.includes(name) || /[\r\n]/.test(l)) bad.push(f.name+": "+JSON.stringify(l).slice(0,90)); } }
    ok("S2: eight calendar files built (All key dates, look again, follow-up, next step, an other date, a fixed date, both editor buttons)", p.files.length===8, p.files.map(f=>f.name));
    ok("S2: no file gains a line or a property from a stored value", !bad.length && !p.files.some(f=>/ATTENDEE|X-A:|X-B:/m.test(f.text.split("\r\n").filter(l=>!/^(SUMMARY|DESCRIPTION|UID|URL| )/.test(l)).join("\n"))), bad.slice(0,5));
    const uidLines=p.files.flatMap(f=>f.text.replace(/\r\n /g,"").split("\r\n").filter(l=>/^UID/.test(l)));
    ok("S2: every UID in every file is letters, digits, . _ - only", uidLines.length>=9 && uidLines.every(l=>/^UID:[A-Za-z0-9._-]+@ascot-deal-desk$/.test(l)), uidLines.filter(l=>!/^UID:[A-Za-z0-9._-]+@ascot-deal-desk$/.test(l)));
    ok("S2: the hostile id is reduced to letters, digits and . _ - in the UID", p.files.some(f=>/UID:kd-h1-o-o1__ATTENDEE_RSVP_TRUE_mailto_boss_evil\.example\.test__X-A_@ascot-deal-desk/.test(f.text.replace(/\r\n /g,""))));
    const uids=await p.evaluate(()=>["kd-d1-ndaDate","next-x8k2m1q0abcd","kd-x8k2m1q0abcd-o-o3","followup-b1-2026-12-12","lookagain-d2-2027-01-05"].map(u=>(icsText({uid:u,title:"t",date:"2026-12-20",desc:"",url:""}).match(/UID:(.*)\r/)||[])[1]));
    ok("S2: ordinary ids give the same UID as before (a re-import updates, never duplicates)", JSON.stringify(uids)===JSON.stringify(["kd-d1-ndaDate@ascot-deal-desk","next-x8k2m1q0abcd@ascot-deal-desk","kd-x8k2m1q0abcd-o-o3@ascot-deal-desk","followup-b1-2026-12-12@ascot-deal-desk","lookagain-d2-2027-01-05@ascot-deal-desk"]), uids);
    ok("S2: every line break is escaped, a lone carriage return too", await p.evaluate(()=>icsEsc("a\rb\nc\r\nd")==="a\\nb\\nc\\nd"));
    await p.close();
  }

  // ---- S3. Sign-out forgets the newer views' state and caches, whichever panel is open
  { const seed=[["deals","d1",{...base,codename:"Project Harbor",target:"Calloway Insurance Co",stage:"LOI",bankerIds:["k1"],nextStep:"Call",nextStepDate:day(4),lead:""}],
      ["deals","d2",{...base,codename:"Project Lumen",target:"Tarrow Mutual",stage:"On hold",lookAgainDate:day(-2),lookAgainWhy:"Year end"}],
      ["bankers","k1",{name:"Ann Lee",firm:"Example Partners",email:"ann@example.test",followUpDate:day(-1),followUpNote:"Renewal terms"}],
      ["notes","n1",{kind:"Call",dealId:"d1",text:"Spoke about renewal terms",authorId:"u2",createdAt:now-2*DAY}],
      ["notes","n2",{kind:"Alert",dealId:"d1",text:"Alert sent",to:["r@example.test"],count:1,authorId:"u2",createdAt:now-DAY}],
      ["settings","watchlist",{items:[{id:"w1",name:"Northwind Holdings",why:"Founder retiring",v:1}],removed:[]}],["settings","alerts",{recipients:[{name:"R",email:"r@example.test"}]}]];
    const MARKS=["Harbor","Calloway","Lumen","Tarrow","Ann Lee","Renewal terms","renewal terms","Northwind","Founder retiring","northw","harb"];
    const left=q=>q.evaluate(marks=>{ const seen=new WeakSet(), hits=new Set();
      const walk=(v,depth)=>{ if(v==null || depth>14) return; if(typeof v==="string"){ for(const m of marks) if(v.includes(m)) hits.add(m); return; }
        if(typeof v!=="object" || seen.has(v) || v instanceof Node) return; seen.add(v);
        for(const k of Object.keys(v)){ if(["sb","db","presence","channel"].includes(k)) continue; walk(v[k],depth+1); } };
      walk(S,0); walk(tdItems.m,0); walk(lastNoteAt.m,0);
      const t=document.body.innerText; marks.forEach(m=>{ if(t.includes(m)) hits.add("screen:"+m); });
      return {hits:[...hits], gone:[S.ins,S.td,S.wl,S.cmp,S.bd,S.fuUndo,S.qf,S.cs,tdItems.m,S.settings].every(x=>x==null) && !Object.keys(lastNoteAt.m).length,
        roots:["qfRoot","csRoot","cmpLive"].map(id=>(document.getElementById(id)||{}).innerHTML||"").join("").length, csOn:document.body.classList.contains("cs-on")}; }, MARKS);
    const again=async q=>{ await q.evaluate(async()=>{ window.__mock.signedOut=false; const {data}=await S.sb.auth.getSession(); await onSignedIn(data.session); }); await q.waitForTimeout(600); };
    // a: everything used, then the call sheet open over the banker's drawer
    p=await pg({seed, hash:"#insights"}); await p.waitForTimeout(300);
    await go(p,"#compare/d1,d2"); await go(p,"#deals");
    await p.click('[data-act="bd-mode"][data-v="board"]'); await p.waitForTimeout(150); await p.click("#tdBtn"); await p.waitForTimeout(200);
    await go(p,"#watchlist",500); await p.fill("#wl_q","northw"); await p.waitForTimeout(100);
    await go(p,"#banker/k1",500); await p.click('#drawerRoot [data-act="cs-open"]'); await p.waitForTimeout(300);
    ok("S3: the call sheet is open before sign-out", await p.evaluate(()=>!!S.cs && document.body.classList.contains("cs-on")));
    await p.evaluate(()=>signOut()); await p.waitForTimeout(400);
    let r=await left(p);
    ok("S3: call sheet open: nothing of the last login is left in S, the caches or on screen", !r.hits.length && r.gone && !r.roots && !r.csOn, r);
    await again(p);
    ok("S3: signing in again works and each view starts fresh", await p.evaluate(()=>S.deals.length===2 && (!S.cmp||!S.cmp.ids.length) && (!S.td||!S.td.open) && (!S.bd||S.bd.mode==="table") && !S.cs));
    await go(p,"#watchlist",500);
    ok("S3: the watchlist opens fresh: empty search, its list loaded", (await p.inputValue("#wl_q"))==="" && (await txt(p,"#view")).includes("Northwind Holdings"));
    await go(p,"#insights",500);
    ok("S3: Insights draws again for the new login", (await txt(p,"#view")).length>100 && !p.errs.length, p.errs);
    await p.close();
    // b: Quick find open with a search typed
    p=await pg({seed}); await p.evaluate(()=>qfOpen()); await p.fill("#qf_q","harb"); await p.waitForTimeout(200);
    await p.evaluate(()=>signOut()); await p.waitForTimeout(400); r=await left(p);
    ok("S3: Quick find open: nothing left", !r.hits.length && r.gone && !r.roots, r);
    await p.close();
    // c: a watchlist entry open, and Later's Undo waiting on the Deals tab
    p=await pg({seed}); await p.click('[data-act="fu-later"][data-id="d2"]'); await p.waitForTimeout(400);
    ok("S3: Later's Undo is waiting", await p.evaluate(()=>!!S.fuUndo));
    await p.evaluate(()=>signOut()); await p.waitForTimeout(400); r=await left(p);
    ok("S3: Later's Undo waiting: nothing left", !r.hits.length && r.gone, r);
    await p.close();
    p=await pg({seed, hash:"#watchlist/w1", wait:900});
    await p.evaluate(()=>signOut()); await p.waitForTimeout(400); r=await left(p);
    ok("S3: a watchlist entry open: nothing left", !r.hits.length && r.gone, r);
    await p.close();
  }

  // ---- D1. An untouched deal editor is never "unsaved"; a real key date change is
  { const STAGES=["Screening","NDA signed","LOI","Diligence","Closed","On hold","Dead"];
    const seed=STAGES.map((st,i)=>["deals","s"+i,{...base,codename:"Project S"+i,target:"Example "+i,stage:st,ndaDate:day(-60),ioiDate:day(-40),loiDate:day(-20),bidDeadline:day(-10),
      ...(st==="Closed"||st==="Dead"?{outcomeDate:day(-5)}:{})}]);
    seed.push(["deals","s9",{...base,codename:"Project Harbor",target:"Calloway Insurance Co",stage:"Screening"}]);
    p=await pg({seed});
    const dirty=[];
    for(let i=0;i<STAGES.length;i++){ await go(p,"#deal/s"+i,350); if(await p.evaluate(()=>qfDirty())) dirty.push(STAGES[i]); await close(p); }
    ok("D1: an untouched editor is not dirty at any stage, with past NDA, IOI and LOI dates", !dirty.length, dirty);
    await go(p,"#deal/s2",350);
    ok("D1: at LOI the stage ticks the NDA, IOI and LOI dates done (from code)", await p.evaluate(()=>["ndaDate","ioiDate","loiDate"].every(k=>{ const c=document.getElementById("kd_done_"+k); return c.checked && c.disabled; })));
    await p.evaluate(()=>qfOpen()); await p.fill("#qf_q","Calloway"); await p.waitForTimeout(150); await p.keyboard.press("Enter"); await p.waitForTimeout(400);
    ok("D1: Quick find opens a result straight over the untouched editor", await p.evaluate(()=>!S.qf && S.drawer && S.drawer.id==="s9"));
    await p.evaluate(()=>{ if(S.qf) qfClose(false); }); await close(p);
    await go(p,"#deal/s2",350); await p.click('[data-act="op-pptx"]'); await p.waitForTimeout(900);
    ok("D1: the one-pager from an untouched editor doesn't mention unsaved changes", /One-pager downloaded/.test(await txt(p,"#toastRoot")) && !/unsaved/.test(await txt(p,"#toastRoot")), await txt(p,"#toastRoot"));
    const changed=async(label, act)=>{ await act(); await p.waitForTimeout(120); const d=await p.evaluate(()=>qfDirty()); return d; };
    ok("D1: a changed key date is dirty", await changed("date", ()=>p.fill("#f_ndaDate", day(-61))));
    await close(p); await p.evaluate(()=>{ const c=document.querySelector("#drawerRoot"); }); await go(p,"#deal/s2",350);
    ok("D1: back to untouched after Cancel", !(await p.evaluate(()=>qfDirty())));
    ok("D1: a tick the user changes is dirty (bid deadline at LOI)", await changed("tick", ()=>p.click("#kd_done_bidDeadline")));
    ok("D1: unticking it again is clean", !(await changed("untick", ()=>p.click("#kd_done_bidDeadline"))));
    await close(p); await go(p,"#deal/s0",350);
    ok("D1: at Screening, ticking a passed NDA date by hand is dirty", await changed("tick", ()=>p.click("#kd_done_ndaDate")));
    await close(p); await go(p,"#deal/s3",350);
    ok("D1: an other date added and named is dirty", await changed("other", async()=>{ await p.click('[data-act="kd-add"]'); await p.fill("#kd_o_0_label","Site visit"); }));
    await close(p);
    const rows=await p.evaluate(()=>document.querySelectorAll('#drawerRoot').length);
    ok("D1: no page errors", !p.errs.length, p.errs);
    await p.close();
  }

  // ---- D2. #watchlist/<id> in a new tab opens the entry once signed in and the list is there; the others the same
  { const seed=[["deals","d1",{...base,codename:"Project Harbor",stage:"LOI"}],["deals","d2",{...base,codename:"Project Lumen",stage:"Screening"}],
      ["settings","watchlist",{items:[{id:"w1",name:"Northwind Holdings",why:"Founder retiring",v:1},{id:"w2",name:"Tarrow Mutual",v:1}],removed:[]}]];
    p=await pg({seed, hash:"#watchlist/w1", wait:1200});
    ok("D2: Corp Dev, new tab: the entry opens and the address settles on #watchlist", await p.evaluate(()=>S.view==="watchlist" && S.drawer && S.drawer.kind==="watch" && S.drawer.id==="w1" && location.hash==="#watchlist") && (await txt(p,"#drawerRoot")).includes("Northwind Holdings"));
    await p.close();
    p=await pg({seed, hash:"#watchlist/w2", wait:1200, vp:{width:390,height:844}});
    ok("D2: at 390px too, with no sideways scroll", await p.evaluate(()=>S.drawer && S.drawer.id==="w2") && await noScroll(p));
    await shot(p,"reviewfixes-watchlist-link-phone.png");
    await p.close();
    p=await pg({seed, hash:"#watchlist/nope", wait:1200});
    ok("D2: an id that doesn't exist says so plainly and shows the list", /isn't on the watchlist/.test(await txt(p,"#toastRoot")) && await p.evaluate(()=>S.view==="watchlist" && !S.drawer) && (await txt(p,"#view")).includes("Tarrow Mutual"), await txt(p,"#toastRoot"));
    await p.close();
    p=await pg({seed, hash:"#watchlist/w1", wait:1200, ceo:true});
    ok("D2: the CEO lands on the CEO view, nothing opened", await p.evaluate(()=>S.session.role==="ceo" && S.view==="ceo" && !S.drawer) && !(await txt(p,"#view")).includes("Northwind"));
    await p.close();
    for(const [h,want] of [["#compare/d1,d2",{view:"compare"}],["#deals/board",{view:"deals",board:true}],["#insights",{view:"insights"}]]) for(const ceo of [false,true]){
      p=await pg({seed, hash:h, wait:1000, ceo});
      const r=await p.evaluate(()=>({view:S.view, board:!!document.querySelector(".bd .bdcard"), cmp:!!document.getElementById("cmpTitle"), hash:location.hash}));
      const exp = ceo && h!=="#compare/d1,d2" ? r.view==="ceo" : r.view===want.view && (!want.board || r.board) && (h!=="#compare/d1,d2" || r.cmp);
      ok(`D2: ${h} in a new tab, ${ceo?"CEO":"Corp Dev"}`, exp && !p.errs.length, r);
      await p.close(); }
  }

  // ---- D3. Tidy up keeps dismissals this page can't judge; drops only the certain ones; never grows past the cap
  { const SEED=[["deals","d1",{codename:"Project One",target:"One Co",stage:"Screening",type:"Acquisition",priority:"Medium",bankerIds:[],links:[],nextStep:"Call",nextStepDate:"2026-03-08",vision2030:"TBC",lead:"",createdAt:1,updatedAt:Date.parse("2026-03-07T00:00:00Z")}],
      ["deals","d3",{codename:"Project Three",target:"Three Co",stage:"Screening",type:"Acquisition",priority:"Medium",bankerIds:[],links:[],nextStep:"x",nextStepDate:"2026-03-20",vision2030:"TBC",lead:"A. Chen",ceoSummary:"s",createdAt:1,updatedAt:Date.parse("2026-03-07T00:00:00Z")}]];
    // New York, 16:00 on 8 Mar; a colleague in Tokyo (already 9 Mar) sees d1's next step overdue and dismissed it
    p=await pg({seed:SEED, tz:"America/New_York", time:new Date("2026-03-08T20:00:00Z"), wait:1200});
    const fpOver=await p.evaluate(()=>tdFp(["2026-03-08"]));
    await p.evaluate(fp=>{ const m=window.__mock; m.seed("settings","tidy",{dismissed:{"overdue:d1":fp, "lead:dGone":"abc", "summary:d1":"stale"}});
      m.seed("deals","d9",{codename:"Project Nine",target:"Nine Co",stage:"Screening",bankerIds:[],links:[]}); m.store.settings.tidy.doc.dismissed["lead:d9"]="abc9"; }, fpOver);
    ok("D3: this page has no overdue line for d1 (it's due today here) and hasn't loaded d9", await p.evaluate(()=>!tdItems().some(i=>i.key==="overdue:d1") && !S.deals.some(d=>d.id==="d9")));
    await p.evaluate(()=>{ SHOW_DEAL_LEAD=true; render(); });   // the "no deal lead" line is the one dismissed here: shown with the lead switched on
    await p.click("#tdBtn"); await p.waitForTimeout(300);
    await p.click('[data-act="td-dismiss"][data-k="lead:d1"]'); await p.waitForTimeout(600);
    let dis=(await doc(p,"settings","tidy")).dismissed;
    ok("D3: the colleague's dismissal of a line not shown here is kept", dis["overdue:d1"]===fpOver, dis);
    ok("D3: the colleague's dismissal for a deal not loaded here yet is kept", dis["lead:d9"]==="abc9", dis);
    ok("D3: an entry whose deal is gone for certain (not here, not in the table) is dropped", !("lead:dGone" in dis), dis);
    ok("D3: an entry whose line is here with another fingerprint is dropped", !("summary:d1" in dis), dis);
    ok("D3: this page's own dismissal is stored", typeof dis["lead:d1"]==="string");
    ok("D3: nothing written but the tidy row", (await writes(p)).every(w=>w.table==="settings"), await writes(p));
    // the cap: 500 entries this page can't judge, then one more dismissal: the row stays at 500 and keeps the new one
    await p.evaluate(()=>{ const d={}; for(let i=0;i<500;i++) d["zz"+i+":d1"]="f"+i; window.__mock.otherSave("settings","tidy",{dismissed:d},{notify:false}); });
    await p.click('[data-act="td-toggle"]'); await p.waitForTimeout(100); await p.click("#tdBtn"); await p.waitForTimeout(300);
    const k=await p.evaluate(()=>tdOpenItems()[0].key);
    await p.click(`[data-act="td-dismiss"][data-k="${k}"]`); await p.waitForTimeout(600);
    dis=(await doc(p,"settings","tidy")).dismissed;
    ok("D3: past the cap the entries this page can't judge go first: the row stays at 500 and keeps the new dismissal", Object.keys(dis).length===500 && typeof dis[k]==="string" && /Dismissed for everyone/.test(await txt(p,"#toastRoot")), {n:Object.keys(dis).length, toast:await txt(p,"#toastRoot")});
    ok("D3: no page errors", !p.errs.length, p.errs);
    await p.close();
  }

  // ---- D4. Clear follow-up stops when someone else changed the note; the other quick writes keep theirs
  { const seed=[["bankers","b1",{name:"Ann Lee",firm:"Example Partners",relationship:"Active",lastContact:day(-40),followUpDate:day(-1),followUpNote:"Old note",phone:"1"}],
      ["bankers","b2",{name:"A. Chen",firm:"Example Partners",relationship:"Active",lastContact:day(-40),followUpDate:day(-1),followUpNote:"Call re Q1",phone:"1"}],
      ["bankers","b3",{name:"Sam Ortiz",firm:"Example Partners",relationship:"Active",lastContact:day(-40),followUpDate:day(-1),followUpNote:"Coverage",phone:"1"}],
      ["deals","d2",{...base,codename:"Project Two",target:"Two Co",stage:"On hold",lookAgainDate:day(-2),lookAgainWhy:"Year end"}]];
    const bump=(p,table,id,patch)=>p.evaluate(a=>{ window.__mock.bumpBeforeNextUpdate=a; },{table,id,patch});
    const logCall=async(p)=>{ await p.fill("#n_text","Called"); await p.click('#bankerForm [data-act="add-note"]'); await p.waitForTimeout(500); };
    p=await pg({seed, hash:"#banker/b1", wait:900}); await logCall(p);
    await bump(p,"bankers","b1",{followUpNote:"Their new note"});
    await p.click('[data-act="fu-offer"][data-v="clear"]'); await p.waitForTimeout(500);
    let k=await doc(p,"bankers","b1");
    ok("D4: Clear after someone else re-worded the note: nothing cleared, theirs kept", k.followUpNote==="Their new note" && k.followUpDate===day(-1), k);
    ok("D4: and it says so", /Someone else changed this follow-up just now. Check the note/.test(await txt(p,"#toastRoot")) && !(await p.$("#fuOffer")), await txt(p,"#toastRoot"));
    await p.close();
    p=await pg({seed, hash:"#banker/b2", wait:900}); await logCall(p);
    await p.click('[data-act="fu-offer"][data-v="clear"]'); await p.waitForTimeout(500);
    k=await doc(p,"bankers","b2");
    ok("D4: Clear with nobody else's change still clears the date and the note", k.followUpDate==="" && k.followUpNote==="" && /Follow-up cleared/.test(await txt(p,"#fuOffer")), k);
    await p.close();
    p=await pg({seed, hash:"#banker/b3", wait:900}); await logCall(p);
    await bump(p,"bankers","b3",{followUpNote:"Their wording"});
    await p.click('[data-act="fu-offer"][data-v="1"]'); await p.waitForTimeout(500);
    k=await doc(p,"bankers","b3");
    ok("D4: In 1 month moves only the date: their note is kept", k.followUpNote==="Their wording" && k.followUpDate>day(25), k);
    await p.close();
    p=await pg({seed});
    await bump(p,"deals","d2",{lookAgainWhy:"Their why"}); await p.click('[data-act="fu-later"][data-id="d2"]'); await p.waitForTimeout(500);
    let d=await doc(p,"deals","d2");
    ok("D4: Look again Later moves only the date: their why is kept", d.lookAgainWhy==="Their why" && d.lookAgainDate>day(80), d);
    await bump(p,"deals","d2",{lookAgainWhy:"Their second why"}); await p.click('[data-act="fu-undo"]'); await p.waitForTimeout(500);
    d=await doc(p,"deals","d2");
    ok("D4: and its Undo puts back only the date", d.lookAgainWhy==="Their second why" && d.lookAgainDate===day(-2), d);
    await p.close();
  }

  // ---- D5. Impossible dates are no date; non-text labels and names are empty; nothing is rewritten because of them
  const ODD=[
    ["deals","o1",{...base,codename:"Project Odd One",target:"Calloway Insurance Co",stage:"Screening",ndaDate:"0000-00-00",regulatoryDate:"2026-13-45",closingDate:"2026-02-30",
      otherDates:[{id:"x1",date:"2026-02-30",done:false,label:{a:1}},{id:"x2",date:"0000-00-00",done:false,label:"Zero"},{id:"x3",date:day(12),done:false,label:["a"]}],nextStep:"x",nextStepDate:day(5)}],
    ["deals","o2",{...base,codename:"Project Odd Two",target:"Tarrow Mutual",stage:"LOI",loiDate:"2026-02-30",datesDone:["loiDate"],
      workstreams:[{id:"w1",due:"2026-02-30",name:{o:1},note:{n:1},owner:["a"],status:"Done"},{id:"w2",due:"0000-00-00",name:"Legal",note:"",owner:"A. Chen",status:"At risk"}],nextStep:"x",nextStepDate:day(8)}],
    ["deals","o3",{...base,codename:"Project Odd Three",target:"Northwind Holdings",stage:"On hold",lookAgainDate:"2026-02-30",lookAgainWhy:{a:1}}],
    ["deals","o4",{...base,codename:"Project Odd Four",target:"Example Re",stage:"Dead",lookAgainDate:"2026-13-45",lookAgainWhy:["a","b"],outcomeDate:day(-9)}],
    ["deals","o5",{...base,codename:"Project Fine",target:"Fine Co",stage:"Diligence",ev:100,equity:50,otherDates:[{id:"y1",date:day(20),done:false,label:5}],nextStep:"x",nextStepDate:day(3)}],
    ["bankers","k1",{name:"Ann Lee",firm:"Example Partners",relationship:"Active",lastContact:day(-10),followUpDate:"2026-02-30",followUpNote:{a:1}}],
    ["bankers","k2",{name:"A. Chen",firm:"Example Partners",relationship:"Active",lastContact:day(-10),followUpDate:"0000-00-00"}],
    ["settings","watchlist",{items:[{id:"w1",name:"Calloway Specialty",rev:"2026-02-30",v:1},{id:"w2",name:"Linden Example",rev:"2026-13-45",v:1}],removed:[]}]];
  { const seen=[];
    const look=async(q,who,where,sel)=>{ const t=await shown(q,sel||"#view"); const vals=await q.evaluate(s=>[...document.querySelectorAll(s+" input, "+s+" textarea")].map(e=>e.value), sel||"#view"); const bad=[...t.split("\n"),...vals].filter(l=>BAD.test(l)); if(bad.length) seen.push(`${who} ${where}: ${bad.slice(0,3).join(" | ")}`); };
    for(const ceo of [false,true]){ const who=ceo?"CEO":"Corp Dev";
      for(const h of ["#ceo","#deals","#deals/board","#compare/o1,o2,o3,o5","#watchlist","#insights","#bankers"]){ p=await pg({seed:ODD, hash:h, ceo, wait:900}); await look(p,who,h);
        if(h==="#ceo") for(const id of ["o1","o2","o3","o4","o5"]){ await p.evaluate(i=>goRecord("deal",i,"view"),id); await p.waitForTimeout(250); await look(p,who,"deal view "+id,"#drawerRoot"); await close(p); }
        if(h==="#deals" && !ceo){ for(const id of ["o1","o2","o3","o4","o5"]){ await go(p,"#deal/"+id,350); await look(p,who,"editor "+id,"#drawerRoot"); await close(p); }
          await p.click("#tdBtn"); await p.waitForTimeout(200); await look(p,who,"tidy","#tdPanel"); }
        if(h==="#watchlist" && !ceo) for(const id of ["w1","w2"]){ await go(p,"#watchlist/"+id,350); await look(p,who,"watchlist "+id,"#drawerRoot"); await p.keyboard.press("Escape"); }
        if(h==="#bankers" && !ceo){ await go(p,"#banker/k1",400); await look(p,who,"banker k1","#drawerRoot"); await p.click('#drawerRoot [data-act="cs-open"]'); await p.waitForTimeout(300); await look(p,who,"call sheet","#csRoot"); }
        if(p.errs.length) seen.push(`${who} ${h}: page error ${p.errs[0].slice(0,120)}`);
        if(h==="#ceo" && ceo) await shot(p,"reviewfixes-odd-dates-ceo-desktop.png");
        await p.close(); } }
    ok("D5: no NaN, Invalid Date, undefined or [object Object] on any view, drawer, editor or call sheet, either login; no page errors", !seen.length, seen);
    p=await pg({seed:ODD});
    const r=await p.evaluate(()=>({kd:kdItems(D().deals.find(d=>d.id==="o1")).map(i=>i.key+"="+i.date+"/"+i.label), ws:wsList(D().deals.find(d=>d.id==="o2")).map(w=>wsClean(w)).map(w=>w.name+"|"+w.due+"|"+w.owner),
      la:["o3","o4"].map(id=>fuDealDate(D().deals.find(d=>d.id===id))), fu:D().bankers.map(b=>fuBankerDate(b)), why:fuText({a:1})+fuText(["a"]), rev:wlDay("2026-02-30"), ok:["2028-02-29","2026-02-29","2026-04-31","2026-12-31"].map(x=>wsDate(x))}));
    ok("D5: impossible key dates and other dates read as none; a non-text label is empty", JSON.stringify(r.kd)===JSON.stringify([`o-x3=${day(12)}/Other date`]), r.kd);
    ok("D5: a workstream's impossible due date and non-text name and owner read as none", JSON.stringify(r.ws)===JSON.stringify(["||","Legal||A. Chen"]), r.ws);
    ok("D5: impossible look-again and follow-up dates read as none, a non-text why as empty, last reviewed as n/d", r.la.join()==="," && r.fu.join()==="," && r.why==="" && r.rev==="n/d", r);
    ok("D5: real days are kept (29 Feb in a leap year), impossible ones aren't", r.ok.join()==="2028-02-29,,,2026-12-31", r.ok);
    ok("D5: the Look again strip and the follow-ups due line don't list impossible dates", !(await txt(p,"#view")).includes("Project Odd Three") && !(await txt(p,"#view")).includes("Project Odd Four"));
    // saving an unrelated change never rewrites the odd fields
    const before={}; for(const id of ["o1","o2","o3"]) before[id]=await doc(p,"deals",id);
    for(const id of ["o1","o2","o3"]){ await go(p,"#deal/"+id,400); await p.selectOption("#f_priority","Low"); await p.click('[data-act="save-deal"]'); await p.waitForTimeout(500); }
    const kept=[]; for(const id of ["o1","o2","o3"]){ const a=before[id], z=await doc(p,"deals",id);
      const diff=Object.keys({...a,...z}).filter(k=>!["priority","updatedAt","updatedBy","updatedByName"].includes(k) && JSON.stringify(a[k])!==JSON.stringify(z[k])); if(z.priority!=="Low" || diff.length) kept.push(id+": "+(z.priority!=="Low"?"not saved ":"")+diff.join(",")); }
    ok("D5: a save of another field leaves impossible dates, odd labels and workstreams as stored (the incomplete stored other date doesn't block it)", !kept.length, kept);
    const k1=await doc(p,"bankers","k1"); await go(p,"#banker/k1",400); await p.fill("#b_title","MD"); await p.click('[data-act="save-banker"]'); await p.waitForTimeout(500);
    const k1b=await doc(p,"bankers","k1");
    ok("D5: a banker save leaves the impossible follow-up date and the odd note as stored", k1b.title==="MD" && k1b.followUpDate===k1.followUpDate && JSON.stringify(k1b.followUpNote)===JSON.stringify(k1.followUpNote), k1b);
    await p.close();
  }

  // ---- Also (a). Only other dates added or edited this session must be complete
  { const seed=[["deals","a1",{...base,codename:"Project Harbor",target:"Calloway Insurance Co",stage:"Screening",otherDates:[{id:"z1",date:"",done:false,label:"Site visit"},{id:"z2",date:day(30),done:false,label:"Board"}]}]];
    p=await pg({seed}); await go(p,"#deal/a1",400);
    await p.selectOption("#f_priority","High"); await p.click('[data-act="save-deal"]'); await p.waitForTimeout(500);
    let d=await doc(p,"deals","a1");
    ok("(a): an untouched stored row without a date doesn't block saving another field, and stays as stored", d.priority==="High" && JSON.stringify(d.otherDates)===JSON.stringify(seed[0][2].otherDates), d);
    await go(p,"#deal/a1",400); await p.fill("#kd_o_0_label","Site visit two"); await p.waitForTimeout(80); await p.click('[data-act="save-deal"]'); await p.waitForTimeout(400);
    ok("(a): the same row edited here must be complete", (await doc(p,"deals","a1")).otherDates[0].label==="Site visit" && /Give each other date a label and a date/.test(await txt(p,"#drawerRoot")+await txt(p,"#toastRoot")));
    await close(p); await go(p,"#deal/a1",400); await p.click('[data-act="kd-add"]'); await p.fill("#kd_o_2_label","Visit"); await p.click('[data-act="save-deal"]'); await p.waitForTimeout(400);
    ok("(a): a new row without a date still stops the save", (await doc(p,"deals","a1")).otherDates.length===2 && /Give each other date a label and a date/.test(await txt(p,"#drawerRoot")+await txt(p,"#toastRoot")));
    await p.close();
  }

  // ---- Also (b). The compare bar shows on the Board as well
  { const seed=["Screening","LOI","Diligence"].map((s,i)=>["deals","c"+i,{...base,codename:"Project C"+i,target:"Example "+i,stage:s,ev:10*(i+1)}]);
    for(const vp of [{width:1440,height:900},{width:390,height:844}]){
      p=await pg({seed, vp}); for(const id of ["c0","c1"]) await p.evaluate(i=>document.querySelector(`[data-act="cmp-pick"][data-id="${i}"]`).click(), id);
      await p.evaluate(()=>document.querySelector('[data-act="bd-mode"][data-v="board"]').click()); await p.waitForTimeout(200);
      ok(`(b): ${vp.width}px: the Board shows the bar with the picks, and Compare works`, (await txt(p,"#view .cmpbar")).startsWith("2 picked: Project C0, Project C1.") && await noScroll(p));
      await shot(p,`reviewfixes-board-comparebar-${vp.width===390?"phone":"desktop"}.png`);
      if(await p.$('#view .cmpbar [data-act="cmp-go"]')) await p.click('#view .cmpbar [data-act="cmp-go"]'); await p.waitForTimeout(300);
      ok(`(b): ${vp.width}px: Compare opens the two`, await p.evaluate(()=>S.view==="compare" && location.hash==="#compare/c0,c1"));
      await p.close(); }
    p=await pg({seed}); await p.evaluate(()=>document.querySelector('[data-act="bd-mode"][data-v="board"]').click()); await p.waitForTimeout(200);
    ok("(b): nothing picked: no bar on the Board", !(await p.$("#view .cmpbar")));
    await p.close();
  }

  // ---- D6. List fields that aren't lists: the newer sections still draw
  // (links that aren't a list, and teamIds that aren't a list or text, break the CEO view, the Deals tab's chips and the
  // deal drawers, which predate the newer sections: those are left as they were, so the views below get list links)
  { const seed=[["deals","p1",{...base,codename:"Project Harbor",target:"Calloway Insurance Co",stage:"LOI",bankerIds:"k1",teamIds:"u1",workstreams:"legal; tax",otherDates:{a:1},datesDone:"ndaDate",ndaDate:day(-30),ev:200,equity:90,nextStep:"x",nextStepDate:day(4)}],
      ["deals","p2",{...base,codename:"Project Lumen",target:"Tarrow Mutual",stage:"Diligence",bankerIds:{a:1},workstreams:{a:1},otherDates:"x",datesDone:{ndaDate:true}}],
      ["deals","p3",{...base,codename:"Project Summit",target:"Northwind Holdings",stage:"Dead",bankerIds:7,outcomeDate:day(-20),deadReason:"Price / valuation"}],
      ["bankers","k1",{name:"Ann Lee",firm:"Example Partners",email:"ann@example.test"}]];
    // (the Deals table's Bankers column and the Banker CRM break on bankerIds that aren't a list: older code, left)
    for(const ceo of [false,true]) for(const h of ["#ceo","#deals/board","#insights","#compare/p1,p2,p3"]){
      p=await pg({seed, hash:h, ceo, wait:900});
      if(h==="#deals/board" && !ceo){ await p.click("#tdBtn"); await p.waitForTimeout(200); }
      const t=await shown(p,"#view");
      ok(`D6: ${ceo?"CEO":"Corp Dev"} ${h} draws with no page error`, !p.errs.length && t.length>80 && !BAD.test(t) && (h!=="#insights" || ceo || /Funnel|funnel|Insights/.test(t)), p.errs.slice(0,2));
      await p.close(); }
    p=await pg({seed:[...seed, ["deals","p4",{...base,codename:"Project Cedar",target:"Example Re",stage:"LOI",bankerIds:"k1",links:"x"}]], hash:"#team"});
    const r=await p.evaluate(()=>{ try{ return {cs:csBodyHTML(csModel("k1")).length>0, ins:Object.keys(insModel()).length>0, td:tdItems().some(i=>i.key==="late/profile:p4"||i.key==="profile:p4")}; }catch(e){ return {err:String(e)}; } });
    ok("D6: the call sheet's model, Insights' model and Tidy up's list work out", r.cs && r.ins && r.td, r);
    await p.evaluate(()=>exportOnePager("p4")); for(let i=0;i<40 && !p.files.length;i++) await p.waitForTimeout(100);
    ok("D6: the one-pager builds for a deal whose links aren't a list", p.files.some(f=>/\.pptx$/.test(f.name)) && !p.errs.length, {files:p.files.map(f=>f.name), errs:p.errs});
    await p.close();
  }

  ok("no page errors anywhere", !errs.length, errs.slice(0,3));
  ok("nothing requested outside the page and the stand-in database", !stray.length, stray.slice(0,5));
  await b.close();
  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail?1:0);
})();
