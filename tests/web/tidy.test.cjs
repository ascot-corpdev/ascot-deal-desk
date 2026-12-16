// Tidy up: the Deals tab's list of things worth fixing (every check, groups, folding, opening the right field, dismiss
// and bring back, the fingerprint bringing a line back once its value changes, two people dismissing at once, pruning,
// the cap), and "Looks like" on the new deal form (typed and pasted, careful matching, the link that keeps the form,
// never blocking a save). Corp Dev only: the CEO sees no button, no list and an unchanged CEO view. Example data, an
// empty tracker, old rows without fields, someone else's edit, hundreds of deals, the phone layout, and that nothing
// is sent or stored but the dismissed list. Every deal, company, person and figure here is made up.
const OUTDIR=require("path").join(__dirname,"../out"); require("fs").mkdirSync(OUTDIR,{recursive:true});
const { chromium } = require("playwright"); const fs=require("fs"), path=require("path");
const WEB=path.join(__dirname,"../../web"); const MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8"); const BASE="http://localhost:8123/";
const SHOTS=require("path").join(__dirname,"../out/shots");
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };

const now=Date.now(), DAY=86400e3;
const iso=ms=>{ const d=new Date(ms); return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10); };
const HOSTILE=`<img src=x onerror="window.__xss=1">`;
const PROFILE=[{label:"Profile",url:"https://example.test/profile.pptx",type:"profile"}];
const CLEAN={type:"Acquisition",priority:"High",origin:"Proprietary",lead:"A. Chen",nextStep:"Management call",nextStepDate:iso(now+5*DAY),ceoSummary:"A short summary.",vision2030:"Quick hit",updatedAt:now};
const SEED=[
  ["deals","d1",{...CLEAN,codename:"Project Harbor",target:"Calloway Insurance Co",stage:"Diligence",origin:"Banker-led",bankerIds:["b1"],ev:310,gwp:185,equity:120,netIncome:22,keyRisks:"Capacity concentration.",links:PROFILE}],
  ["deals","d2",{...CLEAN,codename:"Project Lumen",target:"Tarrow Mutual",stage:"LOI",lead:"",origin:"Banker-led",bankerIds:[],ev:"",gwp:50,equity:"",netIncome:"",ceoSummary:"",vision2030:""}],
  ["deals","d3",{...CLEAN,codename:"Project Summit",target:"Northwind Holdings",stage:"Screening",nextStepDate:""}],
  ["deals","d4",{...CLEAN,codename:"Project Cedar",target:"Cedar Example Ltd",stage:"NDA signed",nextStepDate:iso(now-3*DAY)}],
  ["deals","d5",{...CLEAN,codename:"Project Quill",target:"Quill Example Co",stage:"Screening",updatedAt:now-40*DAY,createdAt:now-60*DAY}],
  ["deals","d6",{codename:"Old row",stage:"Screening"}],   // an old deal: no target, type, priority, lead or dates
  ["deals","d7",{...CLEAN,codename:"Project Kestrel",target:"Kestrel Example Inc",stage:"Dead"}],
  ["deals","d8",{...CLEAN,codename:"Project Osprey",target:"Osprey Example Inc",stage:"Closed",outcomeDate:iso(now-30*DAY)}],
  ["deals","d9",{...CLEAN,codename:"Lumen",target:"Tárrow Mutual Insurance Company",stage:"Screening"}],   // the same as d2
  ["deals","d10",{...CLEAN,codename:"Project Wren",target:"Linden Mutual",stage:"Screening"}],      // another Mutual: not d2
  ["deals","d11",{...CLEAN,codename:"Project Ibis",target:"The Mutual Insurance Co",stage:"Screening"}],   // nothing left once normalised
  ["deals","d12",{...CLEAN,codename:"Project Heron",target:"Insurance Company",stage:"Screening"}],        // nor here
  ["deals","d13",{...CLEAN,codename:"Kite"+HOSTILE,target:'<b>Kite</b> & "Co"',stage:"Screening",lead:""}],
  ["bankers","b1",{name:"Jordan Avery",firm:"Example Partners",email:"jordan@example.test",relationship:"Strong",lastContact:iso(now-200*DAY)}],
  ["bankers","b2",{name:"Priya Nair",firm:"Sample Advisory",relationship:"Active",lastContact:iso(now-5*DAY)}],
  ["bankers","b3",{name:"Ann  Lee",firm:"Northwind Partners",phone:"555 0100"}],
  ["bankers","b4",{name:"ann lee.",firm:"Northwind",phone:"555 0101"}],
  ["bankers","b5",{name:"Tom Whit",firm:"Illustrative Capital",email:"Tom@Example.test"}],
  ["bankers","b6",{name:"Thomas Whitfield",firm:"Illustrative Capital",email:" tom@example.test"}],
  ["bankers","b7",{name:"Old Banker"}],
  ["notes","n1",{dealId:"d1",kind:"Call",text:"Recent call.",createdAt:now-1*DAY}],
];
const lines=p=>p.evaluate(()=>Object.fromEntries([...document.querySelectorAll("#tdPanel .tdg")].map(g=>[g.querySelector(".tdgh button").firstChild.textContent.trim(),
  [...g.querySelectorAll("li .tdgo")].map(x=>x.textContent.replace(/\s+/g," ").trim())])));

(async()=>{
  const b=await chromium.launch(); const errs=[], stray=[], reqs=[], logs=[];
  async function pg(opts={}){
    const ctx=await b.newContext({viewport:opts.vp||{width:1440,height:900}});
    const p=await ctx.newPage(); p.on("pageerror",e=>errs.push(String(e))); p.on("console",m=>logs.push(m.text()));
    await ctx.route("**/*",r=>{ const u=r.request().url(); reqs.push(u+" "+(r.request().postData()||""));
      if(u.includes("/functions/v1/")) return r.fulfill({status:404,contentType:"application/json",body:'{"code":"NOT_FOUND"}'});
      if(/supabase\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:MOCK});
      if(/config\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:'window.DEALDESK_CONFIG={supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k"};'});
      // the lead checks need the deal lead shown: served with SHOW_DEAL_LEAD on, except opts.published (the page as it is)
      if(u.startsWith(BASE)){ const page=fs.readFileSync(WEB+"/index.html","utf8"); return r.fulfill({contentType:"text/html",body:opts.published?page:page.replace("let SHOW_DEAL_LEAD=false;","let SHOW_DEAL_LEAD=true;")}); }
      if(/google\.com\/s2\/favicons/.test(u)) return r.fulfill({status:404,body:""});
      stray.push(u); return r.fulfill({status:404,body:""}); });
    await ctx.addInitScript(s=>{ window.__seed=s; },opts.seed||SEED);
    await p.goto(BASE+(opts.hash||"#deals")); await p.waitForTimeout(500);
    if(opts.ceo) await p.evaluate(()=>{ S.session.role="ceo"; route(); });
    await p.waitForTimeout(100);
    return p; }
  const txt=(p,sel)=>p.textContent(sel).then(t=>(t||"").replace(/\s+/g," ").trim()).catch(()=>"");
  const noScroll=p=>p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth);
  const shot=async(p,name,full)=>{ await p.waitForTimeout(150); await p.screenshot({path:OUTDIR+"/"+name,fullPage:!!full}); fs.mkdirSync(SHOTS,{recursive:true}); fs.copyFileSync(OUTDIR+"/"+name, SHOTS+"/"+name); };
  const openTidy=async p=>{ await p.click("#tdBtn"); await p.waitForSelector("#tdPanel"); await p.waitForTimeout(100); };
  const writes=p=>p.evaluate(()=>window.__mock.log.filter(l=>l.op!=="select"));
  const tidyRow=p=>p.evaluate(()=>window.__mock.row("settings","tidy"));
  const item=(p,re)=>p.evaluate(r=>{ const x=tdItems().find(i=>new RegExp(r).test(i.plain)); return x?{key:x.key,fp:x.fp}:null; }, re.source);
  const goBtn=key=>`#tdPanel [data-act="td-go"][data-k="${key}"]:not([data-n])`;

  // ---- 0. The page as published (SHOW_DEAL_LEAD off): no "no deal lead" lines, the group named for the next step only
  let p=await pg({published:true});
  ok("published: the deal lead is switched off", /let SHOW_DEAL_LEAD=false;/.test(fs.readFileSync(WEB+"/index.html","utf8")) && await p.evaluate(()=>SHOW_DEAL_LEAD===false));
  const nOff=+(await txt(p,"#tdBtn .tdn")).replace(/\D/g,"");
  await openTidy(p);
  const L0=await lines(p);
  ok("published: no line flags a missing deal lead, and no group mentions a lead", !Object.values(L0).flat().some(t=>/deal lead/i.test(t)) && !Object.keys(L0).some(g=>/lead/i.test(g)) && Array.isArray(L0["Next step"]), L0);
  ok("published: the button counts the lines shown", nOff===Object.values(L0).flat().length, nOff);
  await p.context().close();

  // ---- 1. The button and the list (Corp Dev)
  p=await pg();
  const r0=reqs.length;
  ok("Deals: a Tidy up button with a count", await p.isVisible("#tdBtn") && /^Tidy up\s*:?\s*\d+$/.test(await txt(p,"#tdBtn")) && (await p.getAttribute("#tdBtn","aria-expanded"))==="false", await txt(p,"#tdBtn"));
  const n0=+(await txt(p,"#tdBtn .tdn")).replace(/\D/g,"");
  await openTidy(p);
  ok("opens a labelled list under the toolbar, button marked open", (await p.getAttribute("#tdBtn","aria-expanded"))==="true" && (await p.getAttribute("#tdBtn","aria-controls"))==="tdPanel" && (await txt(p,"#tdTitle"))==="Tidy up" && await p.evaluate(()=>document.activeElement.id==="tdBtn"));
  const L=await lines(p);
  const has=(g,s)=>(L[g]||[]).some(t=>t===s);
  ok("count on the button = lines shown", n0===Object.values(L).flat().length && (await txt(p,"#tdPanel .tdh .t2"))===`${n0} things worth fixing`, {n0,L});
  ok("groups in order, each with its count", JSON.stringify(Object.keys(L))===JSON.stringify(["Lead and next step","No recent activity","At LOI or later","Basics and the CEO view","Closed and dead deals","Bankers","Possible duplicates"]) &&
    await p.evaluate(()=>[...document.querySelectorAll("#tdPanel .tdg")].every(g=>+g.querySelector(".tdgh b").textContent===g.querySelectorAll("li").length)), Object.keys(L));
  ok("published (lead off) = these lines without the lead ones, the group renamed Next step", JSON.stringify(L0)===JSON.stringify(Object.fromEntries(Object.entries(L).map(([g,l])=>[g==="Lead and next step"?"Next step":g, l.filter(t=>!/: no deal lead$/.test(t))]).filter(([,l])=>l.length))) && Object.values(L).flat().some(t=>/: no deal lead$/.test(t)), {L0, L});
  ok("no lead (active deal; old rows too)", has("Lead and next step","Project Lumen: no deal lead") && has("Lead and next step","Old row: no deal lead") && !(L["Lead and next step"]||[]).some(t=>/Harbor|Kestrel/.test(t)));
  ok("no next step; next step with no date; overdue", has("Lead and next step","Old row: no next step") && has("Lead and next step","Project Summit: next step has no date") && (L["Lead and next step"]||[]).some(t=>/^Project Cedar: next step was due \d{1,2} \w{3}/.test(t)) && !(L["Lead and next step"]||[]).some(t=>t.startsWith("Old row: next step has")), L["Lead and next step"]);
  ok("no activity for the stall period (30 days)", (L["No recent activity"]||[]).length===1 && /^Project Quill: no deal updates or team notes in 40 days$/.test(L["No recent activity"][0]), L["No recent activity"]);
  ok("at LOI or later: valuation, the missing figures in one line, key risks, profile", has("At LOI or later","Project Lumen: at LOI with no valuation") && has("At LOI or later","Project Lumen: at LOI with no equity or net income") && has("At LOI or later","Project Lumen: at LOI with no key risks") && has("At LOI or later","Project Lumen: at LOI with no profile document linked") && !(L["At LOI or later"]||[]).some(t=>/Harbor|Summit/.test(t)), L["At LOI or later"]);
  ok("basics: CEO summary, target, type, Vision 2030, priority, banker-led with no banker", has("Basics and the CEO view","Project Lumen: no CEO summary (the CEO view shows this deal)") && has("Basics and the CEO view","Old row: no target name") && has("Basics and the CEO view","Old row: no deal type") && has("Basics and the CEO view","Project Lumen: no V2030 category") && has("Basics and the CEO view","Old row: no priority") && has("Basics and the CEO view","Project Lumen: banker-led, but no banker is linked") && !(L["Basics and the CEO view"]||[]).some(t=>/Harbor/.test(t)), L["Basics and the CEO view"]);
  ok("closed and dead: outcome date, reason (closed with a date is fine)", has("Closed and dead deals","Project Kestrel: Dead with no outcome date") && has("Closed and dead deals","Project Kestrel: Dead with no reason given") && !(L["Closed and dead deals"]||[]).some(t=>/Osprey/.test(t)), L["Closed and dead deals"]);
  ok("closed and dead deals get no active-deal lines", !Object.values(L).flat().some(t=>/^Project (Kestrel|Osprey): (no |at |next)/.test(t)));
  ok("bankers: no email and no phone; on an active deal and cold", has("Bankers","Priya Nair (Sample Advisory): no email or phone") && has("Bankers","Old Banker: no email or phone") && (L.Bankers||[]).some(t=>/^Jordan Avery \(Example Partners\): on an active deal, last contacted \d{1,2} \w{3}( \d{4})?$/.test(t)) && !(L.Bankers||[]).some(t=>/Ann|Tom|Thomas/.test(t)), L.Bankers);
  const dup=L["Possible duplicates"]||[];
  ok("duplicates: deals with the same target and codename (accents, Project, company words aside)", dup.some(t=>/^(Project Lumen and Lumen|Lumen and Project Lumen) look like the same deal \(similar codename and target\)$/.test(t)), dup);
  ok("duplicates: bankers with the same name (case, spaces, punctuation) and with the same email", dup.some(t=>/^(Ann {1,2}Lee \(Northwind Partners\) and ann lee\. \(Northwind\)|ann lee\. \(Northwind\) and Ann {1,2}Lee \(Northwind Partners\)) look like the same person \(same name\)$/.test(t)) && dup.some(t=>/^(Tom Whit \(Illustrative Capital\) and Thomas Whitfield \(Illustrative Capital\)|Thomas Whitfield \(Illustrative Capital\) and Tom Whit \(Illustrative Capital\)) look like the same person \(same email\)$/.test(t)), dup);
  ok("duplicates: two different Mutuals and names that normalise to nothing don't match", dup.length===3 && !dup.some(t=>/Wren|Ibis|Heron/.test(t)), dup);
  ok("a pair line offers the second record too, and Different deals / Different people", await p.evaluate(()=>{ const li=[...document.querySelectorAll("#tdPanel li")].filter(l=>/look like the same/.test(l.textContent));
    return li.length===3 && li.every(l=>l.querySelector('[data-n="2"]') && /^Open /.test(l.querySelector('[data-n="2"]').textContent)) && li.some(l=>l.querySelector('[data-act="td-dismiss"]').textContent==="Different deals") && li.some(l=>l.querySelector('[data-act="td-dismiss"]').textContent==="Different people"); }));
  ok("hostile names stay text", (L["Lead and next step"]||[]).some(t=>t==="Kite"+HOSTILE+": no deal lead") && (await p.$$("#tdPanel img, #tdPanel [onerror]")).length===0 && (await p.evaluate(()=>window.__xss))===undefined);
  ok("each line is a button; the dismiss button names the line", await p.evaluate(()=>{ const b=document.querySelector('#tdPanel [data-act="td-dismiss"]'); return b.getAttribute("aria-label").startsWith("Not needed, dismiss: ") && b.textContent==="Not needed" && [...document.querySelectorAll("#tdPanel .tdgo")].every(x=>x.tagName==="BUTTON"); }));
  ok("the CEO view's own definitions agree (overdue, stalled)", await p.evaluate(()=>tdItems().filter(i=>i.key.startsWith("overdue:")).map(i=>i.id).join()===D().deals.filter(isOverdue).map(d=>d.id).join() && tdItems().filter(i=>i.key.startsWith("stalled:")).map(i=>i.id).join()===D().deals.filter(isInactive).map(d=>d.id).join()));
  await shot(p,"tidy-list-desk.png",true);

  // ---- 2. Folding and Show all
  await p.click('#tdPanel [data-act="td-fold"][data-k="next"]'); await p.waitForTimeout(60);
  ok("a group folds and keeps the focus on its heading", (await p.getAttribute('#tdPanel [data-act="td-fold"][data-k="next"]',"aria-expanded"))==="false" && !(await lines(p))["Lead and next step"].length && await p.evaluate(()=>document.activeElement.matches('[data-act="td-fold"][data-k="next"]')));
  await p.keyboard.press("Enter"); await p.waitForTimeout(60);
  ok("and opens again from the keyboard", (await p.getAttribute('#tdPanel [data-act="td-fold"][data-k="next"]',"aria-expanded"))==="true" && (await lines(p))["Lead and next step"].length>0);

  // ---- 3. A line opens the record at the right field; closing comes back to the line
  const leadKey=(await item(p,/^Project Lumen: no deal lead$/)).key;
  await p.click(goBtn(leadKey)); await p.waitForSelector("#dealForm"); await p.waitForTimeout(150);
  ok("a deal line opens the editor with the field focused", await p.evaluate(()=>S.drawer.kind==="deal" && S.drawer.id==="d2" && document.activeElement.id==="f_lead" && location.hash==="#deal/d2"));
  await p.keyboard.press("Escape"); await p.waitForTimeout(200);
  ok("closing the editor puts the focus back on the line", await p.evaluate(k=>!S.drawer && document.activeElement.matches(`[data-act="td-go"][data-k="${k}"]`), leadKey));
  for(const [re,field] of [[/^Project Lumen: at LOI with no equity or net income$/,"f_equity"],[/^Project Lumen: at LOI with no profile document linked$/,"add-link"],[/^Project Lumen: banker-led/,"bkFirmPick"],[/^Project Kestrel: Dead with no reason/,"f_deadReason"],[/^Project Quill: no deal updates/,"n_text"],[/^Priya Nair/,"b_email"]]){
    const it=await item(p,re); await p.click(goBtn(it.key)); await p.waitForTimeout(250);
    const got=await p.evaluate(()=>{ const a=document.activeElement; return a.id||(a.dataset.lf)||a.name||a.dataset.act||""; });
    ok(`opens at the right field: ${re.source} -> ${field}`, got===field, got);
    await p.keyboard.press("Escape"); await p.waitForTimeout(200); }
  const pair=await item(p,/look like the same deal/);
  await p.click(`#tdPanel [data-act="td-go"][data-k="${pair.key}"][data-n="2"]`); await p.waitForTimeout(250);
  ok("a pair: Open second opens the other deal", await p.evaluate(()=>S.drawer && ["d2","d9"].includes(S.drawer.id) && document.activeElement.id==="f_codename"));
  const firstId=await p.evaluate(k=>tdItems().find(i=>i.key===k).id2,pair.key);
  ok("…the one it names", await p.evaluate(id=>S.drawer.id===id,firstId));
  await p.keyboard.press("Escape"); await p.waitForTimeout(200);

  // ---- 4. Dismiss and bring back; the fingerprint; storage
  const fin=await item(p,/^Project Lumen: at LOI with no equity or net income$/);
  const nBefore=+(await txt(p,"#tdBtn .tdn")).replace(/\D/g,"");
  await p.click(`#tdPanel [data-act="td-dismiss"][data-k="${fin.key}"]`); await p.waitForTimeout(250);
  let row=await tidyRow(p);
  ok("dismiss: one settings row 'tidy' with the line's key and fingerprint", row && row.doc.dismissed && row.doc.dismissed[fin.key]===fin.fp && Object.keys(row.doc.dismissed).length===1, row);
  ok("dismiss: only a key and a short hash are stored (no names or values)", !/Lumen|Tarrow|equity|net income/i.test(JSON.stringify(row.doc.dismissed)) && /^fin:d2$/.test(fin.key) && /^[0-9a-z]{1,7}$/.test(fin.fp), row.doc);
  ok("dismiss: the line goes, the count drops, a toast says so", !(await lines(p))["At LOI or later"].includes("Project Lumen: at LOI with no equity or net income") && +(await txt(p,"#tdBtn .tdn")).replace(/\D/g,"")===nBefore-1 && /Dismissed for everyone/.test(await txt(p,"#toastRoot")));
  ok("dismiss: the focus moves to the next line", await p.evaluate(()=>document.activeElement.matches('#tdPanel [data-act="td-go"]') && /Project Lumen: at LOI with no key risks/.test(document.activeElement.textContent)), await p.evaluate(()=>document.activeElement.outerHTML.slice(0,120)));
  await p.click('#tdPanel [data-act="td-showdis"]'); await p.waitForTimeout(60);
  ok("Show dismissed lists it with Bring back", (await lines(p)).Dismissed?.[0]==="Project Lumen: at LOI with no equity or net income" && (await p.getAttribute('#tdPanel [data-act="td-showdis"]',"aria-pressed"))==="true" && !!(await p.$(`#tdPanel [data-act="td-back"][data-k="${fin.key}"]`)));
  await shot(p,"tidy-dismissed-desk.png",true);
  await p.click(`#tdPanel [data-act="td-back"][data-k="${fin.key}"]`); await p.waitForTimeout(250);
  ok("Bring back: the line is back and the row no longer holds it", (await lines(p))["At LOI or later"].includes("Project Lumen: at LOI with no equity or net income") && !(await p.$("#tdPanel [data-act=td-showdis]")) && Object.keys((await tidyRow(p)).doc.dismissed).length===0);
  await p.click(`#tdPanel [data-act="td-dismiss"][data-k="${fin.key}"]`); await p.waitForTimeout(250);
  // Someone fills in the equity: the line changes (net income only) and comes back
  await p.evaluate(()=>window.__mock.otherSave("deals","d2",{equity:40})); await p.waitForTimeout(500);
  ok("someone else's edit: the dismissed line comes back once its values change", (await lines(p))["At LOI or later"].includes("Project Lumen: at LOI with no net income"));
  await p.evaluate(()=>window.__mock.otherSave("deals","d2",{lead:"M. Okafor"})); await p.waitForTimeout(500);
  ok("someone else's edit: a fixed line disappears live", !(await lines(p))["Lead and next step"].includes("Project Lumen: no deal lead"));
  ok("nothing kept in the browser's storage", await p.evaluate(()=>!/tidy|dismiss/i.test(JSON.stringify({...localStorage})+JSON.stringify({...sessionStorage})+document.cookie)));

  // ---- 5. Two people dismissing at once; pruning
  const a1=await item(p,/^Project Summit: next step has no date$/), a2=await item(p,/^Old row: no priority$/);
  await p.evaluate(([k,fp])=>{ const cur=window.__mock.doc("settings","tidy"); window.__mock.bumpBeforeNextUpdate={table:"settings",id:"tidy",patch:{dismissed:{...cur.dismissed, [k]:fp, "lead:dGone":"abc"}}}; },[a2.key,a2.fp]);
  await p.click(`#tdPanel [data-act="td-dismiss"][data-k="${a1.key}"]`); await p.waitForTimeout(300);
  row=await tidyRow(p);
  ok("someone dismissed a line between the read and the write: both are kept", row.doc.dismissed[a1.key]===a1.fp && row.doc.dismissed[a2.key]===a2.fp, row.doc);
  ok("the write was a compare-and-set that retried", await p.evaluate(()=>window.__mock.log.filter(l=>l.table==="settings"&&l.op==="update").slice(-2).map(l=>l.matched).join()==="0,1" && window.__mock.log.filter(l=>l.table==="settings"&&l.op==="update").every(l=>l.cas)));
  ok("entries for records that no longer exist (or values that changed) are pruned", !("lead:dGone" in row.doc.dismissed) && !(fin.key in row.doc.dismissed), row.doc);
  ok("the other person's dismissal shows here too", !(await lines(p))["Basics and the CEO view"].includes("Old row: no priority"));
  // A dismissal made in another browser shows when the list is opened again
  const a3=await item(p,/^Project Cedar: next step was due/);
  await p.evaluate(([k,fp])=>{ window.__mock.otherSave("settings","tidy",{dismissed:{...window.__mock.doc("settings","tidy").dismissed,[k]:fp}},{notify:false}); },[a3.key,a3.fp]);
  await p.click('#tdPanel [data-act="td-toggle"]'); await p.waitForTimeout(60);
  ok("Close closes the list and keeps the focus on the button", !(await p.$("#tdPanel")) && await p.evaluate(()=>document.activeElement.id==="tdBtn"));
  await p.click("#tdBtn"); await p.waitForTimeout(250);
  ok("reopening reads the dismissed lines again", !(await lines(p))["Lead and next step"].some(t=>t.startsWith("Project Cedar")) && await p.evaluate(()=>document.activeElement.id==="tdBtn"));
  const w=await writes(p);
  ok("the only writes were to the settings row 'tidy' (and the test's own edits)", w.every(l=>(l.table==="settings"&&(l.id==="tidy"||l.op==="insert"))||l.table==="deals"), w);
  // (opening a banker shows the Banker CRM, which asks the league function for its own table, as it always has)
  ok("nothing about the list was sent anywhere", reqs.slice(r0).every(u=>u.startsWith(BASE)||/supabase\.js|config\.js|favicons|\/functions\/v1\/league /.test(u)) && !reqs.slice(r0).some(u=>/Lumen|Tarrow|tidy|dismiss/i.test(u)), reqs.slice(r0));

  // ---- 6. Looks like a duplicate: the new deal form
  await p.click('#tdPanel [data-act="td-toggle"]');
  await p.click('button[data-act="new-deal"]'); await p.waitForSelector("#dealForm"); await p.waitForTimeout(100);
  ok("new deal: no note to start with", !(await p.isVisible("#tdDup")));
  await p.fill("#f_codename","Lumen"); await p.waitForTimeout(400);
  const note=await txt(p,"#tdDup");
  ok("typing a codename: a quiet note under the fields naming the deal, its target and stage", /^Looks like Lumen \(Tárrow Mutual Insurance Company, Screening\)\. Open it in a new tab ?Looks like Project Lumen \(Tarrow Mutual, LOI\)\. Open it in a new tab$/.test(note) && (await p.getAttribute("#tdDup","aria-live"))==="polite" && /tdDup/.test(await p.getAttribute("#f_codename","aria-describedby")), note);
  ok("the link opens the deal in a new tab", await p.evaluate(()=>{ const as=[...document.querySelectorAll("#tdDup a")]; return as.length===2 && as.every(a=>a.target==="_blank" && /noopener/.test(a.rel) && !a.dataset.act) && as[1].getAttribute("href").endsWith("#deal/d2"); }));
  ok("paste a deal reads only the form's own labels (the note isn't one)", await p.evaluate(()=>!pdFields().list.some(f=>/Looks like/.test(f.label))));
  await shot(p,"tidy-newdeal-desk.png");
  const [tab]=await Promise.all([p.context().waitForEvent("page"), p.click("#tdDup p:nth-child(2) a")]);
  await tab.waitForLoadState(); await tab.waitForTimeout(700);
  ok("…where the deal opens, and the form here keeps what was typed", await tab.evaluate(()=>S.drawer && S.drawer.id==="d2") && (await p.inputValue("#f_codename"))==="Lumen" && await p.evaluate(()=>S.drawer.kind==="deal" && !S.drawer.id));
  await tab.close();
  await p.fill("#f_codename","Project Wren Two"); await p.fill("#f_target","Kestrel Example"); await p.waitForTimeout(400);
  ok("a target that holds another as whole words (5+ letters) matches, even a dead deal, with when", /^Looks like Project Kestrel \(Kestrel Example Inc, Dead( since \w+ \d{4})?\)/.test(await txt(p,"#tdDup")), await txt(p,"#tdDup"));
  await p.fill("#f_codename","Brand New"); await p.fill("#f_target","Another Mutual Insurance Co"); await p.waitForTimeout(400);
  ok("no match: the note empties", (await txt(p,"#tdDup"))==="" && !(await p.isVisible("#tdDup")));
  await p.fill("#f_codename","Lumen"); await p.waitForTimeout(400);
  await p.click('button[data-act="save-deal"]'); await p.waitForTimeout(400);
  ok("never blocks saving", await p.evaluate(()=>S.deals.filter(d=>d.codename==="Lumen").length===2));
  if(await p.$('#drawerRoot .drawer')) { await p.keyboard.press("Escape"); await p.waitForTimeout(200); }
  // Paste a deal fills it
  await p.click('button[data-act="new-deal"]'); await p.waitForSelector("#dealForm"); await p.waitForTimeout(100);
  await p.click("#pdOpen"); await p.fill("#pd_text","Codename\tProject Harbour\nTarget\tCalloway Insurance Company"); await p.click('button[data-act="pd-fill"]'); await p.waitForTimeout(450);
  ok("paste a deal: the note shows for the pasted target", /^Looks like Project Harbor \(Calloway Insurance Co, Diligence\)/.test(await txt(p,"#tdDup")), await txt(p,"#tdDup"));
  await p.keyboard.press("Escape"); await p.waitForTimeout(150);
  await p.goto(BASE+"#deal/d2"); await p.waitForTimeout(600);
  await p.fill("#f_codename","Lumen"); await p.waitForTimeout(400);
  ok("an existing deal's editor has no note", !(await p.$("#tdDup")));
  await p.close();

  // ---- 7. Matching: careful, not clever
  p=await pg();
  const M=await p.evaluate(()=>{ const t=(a,b,c)=>tdSame(tdNorm(a,c),tdNorm(b,c));
    return {
      same:t("Calloway Insurance Co","calloway insurance company"), punct:t("Tarrow Mutual, Inc.","TARROW MUTUAL INC"), accents:t("Zürich Re","Zurich Re"),
      proj:t("Project Harbor","Harbor",true), contain:t("Summit","Summit Specialty Ltd"), llc:t("Northwind L.L.C.","Northwind"),
      mutuals:t("Tarrow Mutual","Calloway Mutual"), empty:t("Mutual Insurance Co","The Insurance Company"), empty2:t("Project","Project",true), blank:t("","Harbor"),
      short:t("Kite","Kite Holdings Two"), partWord:t("Harbor","Harborview Marine"), diff:t("Summit Re","Summit Ridge")
    }; });
  ok("matches: case, company words, punctuation, accents, Project on codenames, whole-word containment (5+ letters)", M.same && M.punct && M.accents && M.proj && M.contain && M.llc, M);
  ok("doesn't match: two different Mutuals, names that are only company words, empty, short or partial words", !M.mutuals && !M.empty && !M.empty2 && !M.blank && !M.short && !M.partWord && !M.diff, M);

  // ---- 8. Malformed or old dismissed rows, hundreds of deals, the cap
  await p.close();
  const MANY=[...Array.from({length:400},(_,i)=>["deals","m"+i,{codename:"Project Many "+i,stage:i%5?"Screening":"LOI",target:"Many Example "+i}]),["bankers","mb",{name:"Only Banker",email:"x@example.test"}]];
  p=await pg({seed:[...MANY,["settings","tidy",{dismissed:["not","an","object"]}]]});
  const t0=Date.now(); await openTidy(p); const took=Date.now()-t0;
  ok("400 deals: the list opens quickly, folded to 10 a group with Show all", took<3000 && await p.evaluate(()=>[...document.querySelectorAll("#tdPanel .tdg")].every(g=>g.querySelectorAll("li").length<=10)) && !!(await p.$('#tdPanel [data-act="td-more"]')), took);
  ok("a malformed dismissed list is read as empty", (await txt(p,"#tdPanel .tdh .t2"))===`${await p.evaluate(()=>tdItems().length)} things worth fixing`);
  await p.click('#tdPanel [data-act="td-more"][data-k="next"]'); await p.waitForTimeout(100);
  ok("Show all shows the whole group", (await lines(p))["Lead and next step"].length>=400);
  const many=await p.evaluate(()=>{ const it=tdItems(); window.__mock.otherSave("settings","tidy",{dismissed:Object.fromEntries(it.slice(0,500).map(i=>[i.key,i.fp]))},{notify:false}); return it.length; });
  await p.click('#tdPanel [data-act="td-toggle"]'); await openTidy(p);
  const k501=await p.evaluate(()=>{ const d=tdDis(); return tdItems().find(i=>d[i.key]!==i.fp).key; });
  await p.click(`#tdPanel [data-act="td-dismiss"][data-k="${k501}"]`); await p.waitForTimeout(300);
  ok("the dismissed list stops at 500 and says so", many>500 && /Up to 500 lines can be dismissed/.test(await txt(p,"#toastRoot")) && Object.keys((await tidyRow(p)).doc.dismissed).length===500);
  ok("the stored row stays well under the settings limit", JSON.stringify((await tidyRow(p)).doc).length<40000);
  await p.close();

  // ---- 9. Example data (empty tracker), clean tracker, the CEO
  p=await pg({seed:[]});
  ok("empty tracker (example rows): the button shows", await p.isVisible("#tdBtn"));
  await openTidy(p);
  ok("example rows: lines marked Example, no dismiss, and a note why", (await p.$$("#tdPanel li .ex")).length>0 && !(await p.$('#tdPanel [data-act="td-dismiss"]')) && /example rows/.test(await txt(p,"#tdPanel .lknote")));
  await p.click('#tdPanel [data-act="td-go"]'); await p.waitForTimeout(250);
  ok("example rows: a line opens the read-only drawer, nothing written", await p.evaluate(()=>S.drawer && S.drawer.kind==="view-deal") && (await writes(p)).length===0);
  await p.keyboard.press("Escape"); await p.waitForTimeout(150);
  ok("example rows: the dismissing code itself writes nothing", await p.evaluate(async()=>{ await tdDismiss(tdItems()[0].key,true); return window.__mock.log.filter(l=>l.op!=="select").length===0; }));
  await p.close();
  p=await pg({seed:[SEED[0], SEED[13], ["deals","x2",{...CLEAN,codename:"Project Solo",target:"Solo Example",stage:"Screening",bankerIds:["b1"]}]]});
  await p.evaluate(()=>window.__mock.otherSave("bankers","b1",{lastContact:iso(new Date())}));
  await p.waitForTimeout(400);
  ok("nothing to tidy: no count on the button", (await txt(p,"#tdBtn"))==="Tidy up" && !(await p.$("#tdBtn .tdn")));
  await openTidy(p);
  ok("nothing to tidy: says so", (await txt(p,"#tdPanel .empty"))==="Nothing to tidy." && (await txt(p,"#tdPanel .tdh .t2"))==="Nothing to tidy");
  await p.close();
  // CEO: no button, no list, no note, writes nothing; the CEO view is exactly what it was before this feature
  p=await pg({ceo:true});
  ok("CEO: no Tidy up anywhere", !(await p.$("#tdBtn")) && !(await p.$("#tdPanel")) && !/Tidy/.test(await txt(p,"#view")));
  await p.evaluate(()=>{ location.hash="#deals"; }); await p.waitForTimeout(200);
  ok("CEO: the Deals address still lands on the CEO view", await p.evaluate(()=>S.view==="ceo") && !(await p.$("#tdBtn")));
  ok("CEO: the click actions and dismissing do nothing", await p.evaluate(async()=>{ const b=document.createElement("button"); b.dataset.act="td-toggle"; document.body.appendChild(b); b.click(); b.remove();
    await tdDismiss("lead:d2",true); return !S.td && window.__mock.log.filter(l=>l.op!=="select").length===0; }));
  const ceoNow=await p.evaluate(()=>document.getElementById("view").innerHTML.replace(/\d+ min ago|just now/g,""));
  await p.close();
  // (A comparison with the page on main was dropped: other features change the CEO view too, so it said nothing about this one.)
  ok("CEO view: no trace of the feature", !/Tidy|tdDup|tdPanel|tdBtn|class="tidy/.test(ceoNow));

  // ---- 10. Phone
  p=await pg({vp:{width:390,height:844}});
  ok("phone: the button is in the toolbar", await p.isVisible("#tdBtn"));
  await openTidy(p);
  ok("phone, list open: no sideways scroll", await noScroll(p));
  await shot(p,"tidy-list-phone.png");
  await p.click('#tdPanel [data-act="td-dismiss"]'); await p.waitForTimeout(250); await p.click('#tdPanel [data-act="td-showdis"]'); await p.waitForTimeout(100);
  ok("phone, dismissed shown: no sideways scroll", await noScroll(p));
  await p.click('button[data-act="new-deal"]'); await p.waitForSelector("#dealForm"); await p.fill("#f_target","Tarrow Mutual Insurance"); await p.waitForTimeout(400);
  ok("phone, new deal note: no sideways scroll", await p.isVisible("#tdDup") && await noScroll(p) && await p.evaluate(()=>{ const d=document.querySelector("#drawerRoot .drawer-b"); return d.scrollWidth<=d.clientWidth+1; }));
  await p.evaluate(()=>document.getElementById("tdDup").scrollIntoView({block:"center"}));
  await shot(p,"tidy-newdeal-phone.png");
  await p.close();

  ok("nothing reached the console", !logs.some(l=>/tidy|dismiss/i.test(l)), logs.filter(l=>/tidy|dismiss/i.test(l)));
  ok("no stray requests (no third party; no function but the Banker CRM's own league table)", stray.length===0 && reqs.filter(u=>u.includes("/functions/v1/")).every(u=>/\/functions\/v1\/league /.test(u)), stray);
  ok("no page errors", errs.length===0, errs);
  console.log(`${pass} passed, ${fail} failed`); await b.close(); process.exit(fail?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
