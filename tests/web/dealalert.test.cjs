// Opportunity alerts: the new deal fields everywhere a deal field goes, the alert recipients list, the prompt after a
// new deal, the preview panel (sandboxed email built in the page, empty fields, ticks, sending through the site when
// it's set up, sent before, failures, unsaved edits), example data, the CEO login, phone widths. The email-app route
// (copy, open, mark as sent) and the panel with no function are in dealalert_outlook.test.cjs. The deal-alert function
// is played by this file (route below): nothing reaches Resend or Supabase. Also the V2030 category everywhere it shows. Every person, address, deal and figure
// here is made up.
const OUTDIR=require("path").join(__dirname,"../out"); require("fs").mkdirSync(OUTDIR,{recursive:true});
const { chromium } = require("playwright"); const fs=require("fs"), path=require("path");
const WEB=path.join(__dirname,"../../web"); const MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8"); const BASE="http://localhost:8123/";
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };

// The function's real HTML for a full made-up deal (the Deno suite checks it is exactly what the function builds)
const FULL_HTML=fs.readFileSync(path.join(__dirname,"../fixtures/dealalert_full.html"),"utf8");
const FULL_TEXT=`New Acquisition Opportunity Alert: Project Lumen
Target: Northwind Mutual Insurance Company
Website: https://northwind.example.test/
Key Financials: GWP $1,250M | Book value $430M | COR 94.5% | ROE 11.2% (derived)
Stage: LOI
For the latest deal information, materials, status, and next steps, view the Active Deals Portal.
https://tracker.example.test/#deal/dA
`;
const FRAME_HEAD=`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><base target="_blank">`;
const PEOPLE=Array.from({length:8},(_,i)=>({name:`Person ${i+1}`, email:`p${i+1}@example.test`}));
const HOSTILE=`<img src=x onerror="window.__xss=1">&"'`;
const now=Date.now();
const DEAL_A={codename:"Project Lumen",target:"Northwind Mutual Insurance Company",type:"Acquisition",stage:"LOI",ev:900,gwp:1250,equity:430,netIncome:48.2,lead:"A. Example",nextStep:"Call",updatedAt:now,
  website:"https://northwind.example.test/",business:"Made-up E&S carrier.",cor:94.5,opportunity:"Made-up rationale.",process:"Bank-led auction",ndaDate:"2026-11-05",ioiDate:"",loiDate:"",bidDeadline:"2027-01-15"};
const SEED=[
  ["deals","dA",DEAL_A],
  ["deals","dB",{codename:"Project Kestrel",target:"Fable & Finch Re",stage:"Screening",ev:40,updatedAt:now,createdAt:now-86400e3}],   // older deal: no alert fields
  ["deals","dH",{codename:"Project Wren",target:HOSTILE,stage:"NDA signed",business:HOSTILE,opportunity:"Line one\nLine two "+HOSTILE,website:"javascript:alert(1)",updatedAt:now}],
  ["settings","alerts",{recipients:PEOPLE}],
];
const calls=[];
(async()=>{
  const b=await chromium.launch(); const errs=[], stray=[];
  // fn: how the stand-in function answers. mode "notdeployed" answers like Supabase does for a missing function.
  async function pg(opts={}){
    const ctx=await b.newContext({viewport:opts.vp||{width:1440,height:900},acceptDownloads:true});
    const fn=opts.fn||{};
    const p=await ctx.newPage(); p.on("pageerror",e=>errs.push(String(e)));
    await ctx.route("**/*",async r=>{ const u=r.request().url();
      if(u.includes("/functions/v1/deal-alert")){
        const body=JSON.parse(r.request().postData()||"{}"); calls.push({body, auth:r.request().headers()["authorization"]});
        if(fn.mode==="notdeployed") return r.fulfill({status:404,contentType:"application/json",body:'{"code":"NOT_FOUND","message":"Requested function was not found"}'});
        if(body.action==="preview"){ const pv=fn.preview?fn.preview(body):preview(body,fn); return r.fulfill({status:pv.status||200,contentType:"application/json",body:JSON.stringify(pv.json||pv)}); }
        if(fn.delay) await new Promise(x=>setTimeout(x,fn.delay));
        if(fn.send){ const s=fn.send(body); return r.fulfill({status:s.status,contentType:"application/json",body:JSON.stringify(s.json)}); }
        const n=body.to.length;
        // what the real function records on success
        await p.evaluate(([id,doc])=>window.__mock.seed("notes",id,doc),["nAlert"+calls.length,{kind:"Alert",alertType:body.kind==="update"?"update":"new",dealId:body.dealId,text:`${body.kind==="update"?"Deal update":"New opportunity alert"} sent to ${n} ${n===1?"person":"people"}`,to:body.to,count:n,createdAt:Date.now(),authorId:"u1",authorName:"Corp Dev 2"}]);
        return r.fulfill({status:200,contentType:"application/json",body:JSON.stringify({sent:true,count:n,at:Date.now(),noteId:"nAlert",noted:true})});
      }
      if(u.includes("/functions/v1/")) return r.fulfill({status:404,contentType:"application/json",body:'{"code":"NOT_FOUND"}'});
      if(/supabase\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:MOCK});
      if(/config\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:'window.DEALDESK_CONFIG={supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k"};'});
      if(u.startsWith(BASE)) return r.fulfill({contentType:"text/html",body:fs.readFileSync(WEB+"/index.html","utf8")});
      stray.push(u); return r.fulfill({status:404,body:""});});
    await p.addInitScript(([s,ns])=>{ window.__seed=s; if(ns) window.__noSettings=true; },[opts.seed||SEED,!!opts.noSettings]);
    await p.goto(BASE+(opts.hash||"#deals")); await p.waitForTimeout(500);
    if(opts.ceo) await p.evaluate(async()=>{ S.session.role="ceo"; await loadSettings(); render(); });
    return p; }
  function preview(body,fn){
    return {dealId:body.dealId, subject:fn.subject||"New Acquisition Opportunity Alert: Project Lumen", text:FULL_TEXT, html:FULL_HTML,
      empty:fn.empty||[{field:"business",label:"Business"},{field:"ioiDate",label:"IOI date"},{field:"website",label:"Website"}], linkMissing:!!fn.linkMissing, linkHelp:fn.linkMissing?"The owner sets the site's address with: supabase secrets set SITE_URL=https://...":"",
      recipients:fn.recipients||PEOPLE, setup:fn.setup||{ready:true,missing:[]}, sent:fn.sent||null, ...(fn.sentByType?{sentByType:fn.sentByType}:{}), limits:{perDay:30,sentToday:0}};
  }
  const txt=(p,sel)=>p.textContent(sel).then(t=>(t||"").replace(/\s+/g," ").trim()).catch(()=>"");
  const doc=(p,id)=>p.evaluate(id=>window.__mock.doc("deals",id),id);
  const openEdit=async(p,id)=>{ await p.evaluate(id=>{ S.drawer=null; renderDrawer(); goRecord("deal",id,"edit"); },id); await p.waitForSelector("#dealForm"); await p.waitForTimeout(150); };
  const openView=async(p,id)=>{ await p.evaluate(id=>{ S.drawer=null; renderDrawer(); goRecord("deal",id,"view"); },id); await p.waitForTimeout(200); };
  const save=async p=>{ await p.click('.drawer-f button[data-act="save-deal"]'); await p.waitForTimeout(250); };
  const noScroll=p=>p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth);
  const n0=()=>calls.length;

  // ---- 1. Editor: the new fields
  let p=await pg();
  await openEdit(p,"dB");
  const heads=await p.$$eval("#dealForm h3.sec",h=>h.map(x=>x.textContent).join("|"));
  ok("editor: groups unchanged at the top, then Process and key dates, then the alert", heads.startsWith("Basics|Economics|Peer context: P/BV against return on book value+|Next step|Outcome|Look again|Summary for the CEO|Process and key dates|Opportunity alert|Profile"), heads);
  ok("editor: every new field, empty on an older deal", (await p.$$eval("#f_website,#f_business,#f_cor,#f_opportunity,#f_process,#f_ndaDate,#f_ioiDate,#f_loiDate,#f_bidDeadline",x=>x.map(e=>e.value).join("|")))==="||||||||");
  ok("editor: process choices", (await p.$$eval("#f_process option",o=>o.map(x=>x.value).join(",")))===",Bank-led auction,Bilateral,Proprietary,Other");
  ok("editor: Business description and Strategic rationale, saying several lines become bullets", (await txt(p,'label:has(#f_business)')).startsWith("Business description (for the opportunity alert") && (await txt(p,'label:has(#f_opportunity)')).startsWith("Strategic rationale (") && (await txt(p,'label:has(#f_opportunity)')).includes("bullet points"));
  ok("editor: text boxes limited to 600 characters", (await p.getAttribute("#f_business","maxlength"))==="600" && (await p.getAttribute("#f_opportunity","maxlength"))==="600");
  ok("older deal: normalised in the page, blank fields not in the database", await p.evaluate(()=>S.deals.find(d=>d.id==="dB").website==="" && S.deals.find(d=>d.id==="dB").bidDeadline==="") && !("website" in await doc(p,"dB")));
  // an older deal saved without touching the new fields gains no blank keys (no noise in the change history)
  await p.fill("#f_nextStep","Ring them"); await save(p);
  let dB=await doc(p,"dB");
  ok("older deal: unrelated save writes no blank new fields", dB.nextStep==="Ring them" && ["website","business","cor","opportunity","process","ndaDate","ioiDate","loiDate","bidDeadline"].every(k=>!(k in dB)), Object.keys(dB));
  await openEdit(p,"dB");
  await p.fill("#f_website","javascript:alert(1)"); await save(p);
  ok("website: javascript: refused, says how", (await txt(p,"#toastRoot")).includes("must be a web address") && await p.isVisible("#dealForm") && !("website" in await doc(p,"dB")));
  await p.fill("#f_website","finch.example.test/about"); await p.fill("#f_business","A made-up reinsurer.\nWrites property cat."); await p.fill("#f_cor","97.25");
  await p.fill("#f_opportunity","x".repeat(700)); await p.selectOption("#f_process","Bilateral");
  await p.fill("#f_ndaDate","2026-11-05"); await p.fill("#f_bidDeadline","2027-01-15");
  await save(p); dB=await doc(p,"dB");
  ok("saved: website gets https://, text kept, COR a number, opportunity cut at 600, process, dates", dB.website==="https://finch.example.test/about" && dB.business==="A made-up reinsurer.\nWrites property cat." && dB.cor===97.25 && dB.opportunity.length===600 && dB.process==="Bilateral" && dB.ndaDate==="2026-11-05" && dB.bidDeadline==="2027-01-15" && !("ioiDate" in dB), dB);
  ok("saved: a new deal is not prompted after an edit", !(await p.$("#alertPrompt")) && !(await p.$("#drawerRoot aside")));

  // ---- 2. Read view, history, CSV
  await openView(p,"dB");
  const kv=await txt(p,"#drawerRoot dl.kv");
  ok("read view: website as a safe link, process, key dates, COR", kv.includes("Websitehttps://finch.example.test/about") && kv.includes("ProcessBilateral") && kv.includes("Key datesNDA 5 Nov · Bid deadline 15 Jan 2027") && kv.includes("Combined ratio97.3%"), kv);
  const wl=await p.$eval('#drawerRoot dl.kv a[href^="https://finch"]',a=>[a.target,a.rel]);
  ok("read view: website opens in a new tab without a referrer", wl[0]==="_blank" && wl[1].includes("noopener") && wl[1].includes("noreferrer"));
  ok("read view: Business description and Strategic rationale sections", (await txt(p,"#drawerRoot")).includes("Business descriptionA made-up reinsurer. Writes property cat.") && (await p.$$eval("#drawerRoot h3.sec",h=>h.map(x=>x.textContent))).includes("Strategic rationale") && !(await p.$$eval("#drawerRoot h3.sec",h=>h.map(x=>x.textContent))).includes("Opportunity"));
  await p.waitForTimeout(200);
  const hist=await txt(p,"#histList");
  ok("history: labelled lines for the new fields (Website, not Firm website)", hist.includes("Website: blank → https://finch.example.test/about") && !hist.includes("Firm website") && hist.includes("Business description edited") && hist.includes("Strategic rationale edited") && hist.includes("Combined ratio (COR): blank → 97.3%") && hist.includes("Process: blank → Bilateral") && hist.includes("Bid deadline: blank → 15 Jan 2027") && hist.includes("NDA date: blank → 5 Nov"), hist);
  ok("labels: deal website vs banker website", await p.evaluate(()=>labelOf("deal","website")==="Website" && labelOf("banker","website")==="Firm website" && FIELD_LABELS.bidDeadline==="Bid deadline"));
  ok("labels: Business description and Strategic rationale (the keys stay business and opportunity)", await p.evaluate(()=>FIELD_LABELS.business==="Business description" && FIELD_LABELS.opportunity==="Strategic rationale" && FIELD_LABELS.vision2030==="V2030 category"));
  await p.evaluate(()=>{ S.drawer=null; renderDrawer(); location.hash="#deals"; }); await p.waitForTimeout(200);
  const [dl]=await Promise.all([p.waitForEvent("download"), p.click('button[data-act="export"]')]);
  const csvF=OUTDIR+"/dealalert.csv"; await dl.saveAs(csvF); const csv=fs.readFileSync(csvF,"utf8");
  ok("CSV: the new columns and values", csv.includes('"Website","Business","COR (%)","Opportunity","Process","NDA date","IOI date","LOI date","Bid deadline"') && csv.includes('"https://finch.example.test/about","A made-up reinsurer.\nWrites property cat.","97.25"') && csv.includes('"Bilateral","2026-11-05","","","2027-01-15"'), csv.split("\r\n")[0]);
  ok("CSV: no alert recipients", !csv.includes("p1@example.test") && !csv.includes("Person 1"));
  const hl=csv.split("\r\n").find(l=>l.includes("Project Wren"));
  ok("CSV: a website that isn't a web address is left blank", hl && !hl.includes("javascript:"), hl);

  // ---- 3. Concurrent editing with the new fields
  await openEdit(p,"dA");
  await p.evaluate(()=>window.__mock.otherSave("deals","dA",{process:"Proprietary", website:"https://lumen-new.example.test/"}));
  await p.waitForTimeout(400);
  await p.selectOption("#f_process","Other"); await p.fill("#f_loiDate","2026-12-09"); await save(p);
  ok("conflict panel names Process", (await txt(p,"#drAlert")).includes("changed Process to Proprietary while you were editing; you have Other"), await txt(p,"#drAlert"));
  await p.click('#drAlert button[data-c="mine"]'); await p.click('#drAlert button[data-act="save-deal"]'); await p.waitForTimeout(250);
  let dA=await doc(p,"dA");
  ok("after the conflict: mine kept, their website kept, my LOI date saved", dA.process==="Other" && dA.website==="https://lumen-new.example.test/" && dA.loiDate==="2026-12-09", dA);
  await p.evaluate(()=>window.__mock.otherSave("deals","dA",{process:"Bank-led auction", website:"https://northwind.example.test/"}));
  await p.close();

  // ---- 4. Alert recipients
  p=await pg({seed:SEED.filter(s=>s[0]!=="settings")});
  ok("recipients: Corp Dev has the button in the Deals tools", (await txt(p,'.toolbar button[data-act="alert-recipients"]'))==="Alert recipients");
  await p.click('.toolbar button[data-act="alert-recipients"]'); await p.waitForSelector("#alrForm");
  ok("recipients: empty to start", (await p.inputValue("#alr_list"))==="");
  await p.fill("#alr_list","Ann Example <ann@example.test>\nnot an email\nbo@example.test\nCy <cy@@example.test>\n");
  await p.click('button[data-act="alr-save"]'); await p.waitForTimeout(200);
  ok("recipients: bad lines named, nothing saved, typing kept", (await txt(p,"#alrErr")).includes("Line 2 isn't an email address: not an email") && (await txt(p,"#alrErr")).includes("Line 4") && !(await p.evaluate(()=>window.__mock.store.settings.alerts)) && (await p.inputValue("#alr_list")).includes("not an email"));
  await p.fill("#alr_list",Array.from({length:51},(_,i)=>`p${i}@example.test`).join("\n")); await p.click('button[data-act="alr-save"]'); await p.waitForTimeout(200);
  ok("recipients: more than 50 refused", (await txt(p,"#alrErr")).includes("That's 51 people") && !(await p.evaluate(()=>window.__mock.store.settings.alerts)));
  await p.fill("#alr_list",`"Ann Example" <Ann@Example.test>\nbo@example.test\n\nANN@example.test\nPerson <b>${HOSTILE.slice(0,10)}</b> <cy@example.test>`);
  await p.click('button[data-act="alr-save"]'); await p.waitForTimeout(250);
  let rs=await p.evaluate(()=>window.__mock.doc("settings","alerts"));
  ok("recipients: saved, lower case, duplicate dropped, names cleaned", rs && JSON.stringify(rs.recipients)===JSON.stringify([{name:"Ann Example",email:"ann@example.test"},{name:"",email:"bo@example.test"},{name:"Person bimg src=x/b",email:"cy@example.test"}]) && rs.updatedByName==="Corp Dev 2", rs);
  ok("recipients: says so", (await txt(p,"#toastRoot"))==="Saved: 3 people (1 repeated address left out)");
  await p.click('.toolbar button[data-act="alert-recipients"]'); await p.waitForSelector("#alrForm");
  ok("recipients: the form shows the saved list", (await p.inputValue("#alr_list"))==="Ann Example <ann@example.test>\nbo@example.test\nPerson bimg src=x/b <cy@example.test>");
  await p.screenshot({path:OUTDIR+"/dealalert-recipients.png"});
  await p.close();
  p=await pg({noSettings:true});
  await p.click('.toolbar button[data-act="alert-recipients"]'); await p.waitForSelector("#alrForm");
  ok("recipients: no settings table, the form says to run 0004", (await txt(p,"#alrForm")).includes("0004_settings.sql"));
  await p.fill("#alr_list","ann@example.test"); await p.click('button[data-act="alr-save"]'); await p.waitForTimeout(200);
  ok("recipients: no settings table, saving explains", (await txt(p,"#toastRoot")).includes("Run supabase/migrations/0004_settings.sql"));
  await p.close();

  // ---- 5. The prompt after a new deal
  p=await pg();
  let c0=n0();
  await p.click('button[data-act="new-deal"]'); await p.waitForSelector("#dealForm");
  ok("new deal form: no alert section yet", !(await p.$("#alertBox")));
  await p.fill("#f_codename","Project Heron"); await p.fill("#f_target","Heron Specialty (made up)"); await save(p);
  ok("after a new deal: the prompt, with Preview alert and Not now", (await txt(p,"#alertPrompt")).startsWith("Send a new opportunity alert?") && await p.isVisible('#drawerRoot button[data-act="alert-open"]') && (await txt(p,'#drawerRoot .drawer-f button[data-act="close"]'))==="Not now");
  ok("the prompt opens and sends nothing by itself", n0()===c0);
  ok("the prompt says Deal created itself; no toast over its buttons", (await txt(p,"#drawerRoot .saved")).startsWith("Deal created.") && !(await txt(p,"#toastRoot")));
  await p.waitForTimeout(250); await p.screenshot({path:OUTDIR+"/dealalert-prompt-desk.png"});
  await p.click('#drawerRoot .drawer-f button[data-act="close"]'); await p.waitForTimeout(150);
  ok("Not now closes it, and it isn't shown again", !(await p.$("#drawerRoot aside")) && n0()===c0);
  const heronId=await p.evaluate(()=>S.deals.find(d=>d.codename==="Project Heron").id);
  await openEdit(p,heronId); await p.fill("#f_nextStep","x"); await save(p);
  ok("editing that deal later: no prompt", !(await p.$("#drawerRoot aside")));
  // a second new deal, this time straight into the preview
  await p.click('button[data-act="new-deal"]'); await p.waitForSelector("#dealForm"); await p.fill("#f_codename","Project Lumen 2"); await save(p);
  await p.click('#drawerRoot button[data-act="alert-open"]'); await p.waitForSelector("#alertPanel iframe"); await p.waitForTimeout(500);
  const newId=await p.evaluate(()=>S.deals.find(d=>d.codename==="Project Lumen 2").id);
  ok("Preview alert asks the function (quietly, whether the site can send it) with that deal and the login's token", calls.at(-1).body.action==="preview" && calls.at(-1).body.dealId===newId && Object.keys(calls.at(-1).body).length===2 && calls.at(-1).auth==="Bearer t", calls.at(-1));

  // ---- 6. The panel
  const fr=await p.$("#alFrame");
  ok("panel: the email in an iframe with a strict sandbox", (await fr.getAttribute("sandbox"))==="" && (await fr.getAttribute("referrerpolicy"))==="no-referrer");
  const srcdoc=await fr.getAttribute("srcdoc");
  ok("panel: the site can send it, so the preview shows the function's own email and says so", srcdoc.replace(FRAME_HEAD,"")===FULL_HTML && srcdoc.indexOf(FRAME_HEAD)===srcdoc.indexOf("<head>")+6
    && (await txt(p,"#alWhich")).startsWith("Showing the email exactly as Send from the site sends it") && (await p.getAttribute('button[data-act="alert-src"][data-v="site"]',"aria-pressed"))==="true");
  // (outside <script>: the page's own copy of the builder holds the template as source text)
  ok("panel: the email's HTML is never in the page itself", !(await p.evaluate(()=>{ const c=document.body.cloneNode(true); c.querySelectorAll("script").forEach(x=>x.remove()); return c.innerHTML.includes("Open the Active Deals Portal</a>"); })) && (await p.$$("#drawerRoot .tile, #drawerRoot td.lab")).length===0);
  const fh=await p.$eval("#alFrame",f=>parseInt(f.style.height||"0"));
  const realH=await (async()=>{ const q=await b.newPage({viewport:{width:Math.round(await p.$eval("#alFrame",f=>f.clientWidth)),height:600}}); await q.route("**/*",r=>r.abort()); await q.setContent(FULL_HTML); const h=await q.evaluate(()=>document.documentElement.scrollHeight); await q.close(); return h; })();
  ok("panel: the iframe is sized to the email", Math.abs(fh-realH)<=8, [fh,realH]);
  ok("panel: subject shown (the site's version)", (await txt(p,"#alSubject"))==="New Acquisition Opportunity Alert: Project Lumen");
  await p.screenshot({path:OUTDIR+"/dealalert-panel-desk.png",fullPage:false});
  const frame=(await fr.contentFrame());
  ok("panel: the email renders inside (tiles and the portal button)", frame && (await frame.$$eval("td.tile",x=>x.length))===4 && (await frame.textContent("a[href$='#deal/d1']"))==="Open the Active Deals Portal");
  const before=await p.evaluate(()=>location.href);
  if(frame) await frame.click("a[href$='#deal/d1']").catch(()=>{});
  await p.waitForTimeout(200);
  ok("panel: a link in the email opens nothing (no new tab, page unchanged)", p.context().pages().length===1 && (await p.evaluate(()=>location.href))===before);
  await p.click('button[data-act="alert-view"][data-v="text"]'); await p.waitForTimeout(100);
  ok("panel: plain-text toggle shows the text part, as text", (await p.textContent("#alText"))===FULL_TEXT && !(await p.$("#alFrame")) && (await p.getAttribute('button[data-act="alert-view"][data-v="text"]',"aria-pressed"))==="true");
  await p.click('button[data-act="alert-view"][data-v="html"]'); await p.waitForTimeout(200);
  ok("panel: back to the email", !!(await p.$("#alFrame")));
  // the other version: what you copy into your own email app, built in the page from the saved deal
  await p.click('button[data-act="alert-src"][data-v="app"]'); await p.waitForTimeout(300);
  const built=await p.evaluate(()=>S.drawer.mail);
  const srcApp=(await p.getAttribute("#alFrame","srcdoc")).replace(FRAME_HEAD,"");
  ok("panel: For your email app shows the page's version of the saved deal, and says so", srcApp===built.html && built.html.includes(">Project Lumen 2</div>") && built.html.includes(`href="http://localhost:8123/#deal/${newId}"`)
    && (await txt(p,"#alSubject"))==="New Acquisition Opportunity Alert: Project Lumen 2" && (await txt(p,"#alWhich")).startsWith("Showing the email you copy into your own email app"), built.html.slice(0,200));
  await p.click('button[data-act="alert-view"][data-v="text"]'); await p.waitForTimeout(100);
  ok("panel: its plain text", (await p.textContent("#alText"))===built.text && built.text.startsWith("New Acquisition Opportunity Alert: Project Lumen 2\nTarget: Project Lumen 2\n"));
  await p.click('button[data-act="alert-view"][data-v="html"]'); await p.click('button[data-act="alert-src"][data-v="site"]'); await p.waitForTimeout(200);
  const emptyL=await p.$$eval("#alEmpty button",x=>x.map(e=>e.dataset.k+":"+e.textContent).join("|"));
  ok("panel: empty fields listed with links back", emptyL.startsWith("target:Target (the codename is used instead)|website:Website|business:Business description|gwp:GWP|") && emptyL.includes("|opportunity:Strategic rationale|") && emptyL.includes("|vision2030:V2030 category|") && emptyL.endsWith("|bidDeadline:Bid deadline"), emptyL);
  ok("panel: everyone ticked, with a count", (await p.$$eval('input[name="alrcpt"]',x=>x.filter(e=>e.checked).length))===8 && (await txt(p,"#alCount"))==="8 of 8 ticked" && (await txt(p,"#alSend"))==="Send to 8 people" && !(await p.isDisabled("#alSend")));
  await p.uncheck("#al_r1"); await p.uncheck("#al_r6");
  ok("panel: unticking updates count and button", (await txt(p,"#alCount"))==="6 of 8 ticked" && (await txt(p,"#alSend"))==="Send to 6 people");
  await p.click('button[data-act="alert-none"]');
  ok("panel: nobody ticked, send disabled", (await txt(p,"#alCount"))==="0 of 8 ticked" && await p.isDisabled("#alSend"));
  await p.click('button[data-act="alert-all"]'); await p.uncheck("#al_r1"); await p.uncheck("#al_r6");
  await p.close();

  // send, on a saved deal from its drawer, with a slow function to see the button while sending
  p=await pg({fn:{delay:700}});
  await openEdit(p,"dA");
  ok("editor: Opportunity alert section says not sent yet", (await txt(p,"#alertBox")).startsWith("Not sent yet") && await p.isVisible('#alertBox button[data-act="alert-open"]'));
  await p.click('#alertBox button[data-act="alert-open"]'); await p.waitForSelector("#alSend"); await p.waitForTimeout(300);
  await p.uncheck("#al_r1"); await p.uncheck("#al_r6");
  c0=n0(); await p.click("#alSend"); await p.waitForTimeout(250);
  ok("sending: button disabled, says so", await p.isDisabled("#alSend") && (await txt(p,"#alSend"))==="Sending…");
  await p.click("#alSend",{force:true,timeout:500}).catch(()=>{});
  await p.waitForTimeout(1000);
  const sendCalls=calls.slice(c0);
  ok("send: one call, the deal id and the ticked addresses only (no email text)", sendCalls.length===1 && JSON.stringify(sendCalls[0].body)===JSON.stringify({action:"send",dealId:"dA",to:["p1@example.test","p3@example.test","p4@example.test","p5@example.test","p6@example.test","p8@example.test"]}), sendCalls.map(c=>c.body));
  ok("sent: plain confirmation", (await txt(p,"#alDone"))==="Sent to 6 people. It's recorded in the deal's notes." && !(await p.$("#alSend")) && (await txt(p,'#drawerRoot .drawer-f button[data-act="close"]'))==="Done");
  await p.screenshot({path:OUTDIR+"/dealalert-sent-desk.png"});
  await p.click('button[data-act="alert-back"]'); await p.waitForSelector("#dealForm"); await p.waitForTimeout(200);
  const today=await p.evaluate(()=>fmtDate(TODAY()));
  ok("the note appears in the deal's notes, with the addresses for Corp Dev, and no delete", (await txt(p,"#noteList")).startsWith("Alert") && (await txt(p,"#noteList")).includes("Corp Dev 2New opportunity alert sent to 6 people") && (await txt(p,"#noteList .alto"))==="To: p1@example.test, p3@example.test, p4@example.test, p5@example.test, p6@example.test, p8@example.test" && !(await p.$('#noteList .note:has(.alto) button[data-act="del-note"]')), await txt(p,"#noteList"));
  ok("the alert section now says when and by whom", (await txt(p,"#alertSent"))===`Sent ${today} to 6 people by Corp Dev 2`, await txt(p,"#alertSent"));
  const brief=await p.evaluate(()=>copilotBrief());
  ok("Copilot brief: the note's text but no addresses or recipient names", brief.includes("New opportunity alert sent to 6 people") && !brief.includes("@example.test") && !brief.includes("Person 1"));
  await p.close();

  // sent before: confirm step
  const SENT={at:Date.parse("2026-11-05T09:00:00Z"),count:6,by:"Corp Dev 1",times:1};
  p=await pg({fn:{sent:SENT}});
  await openView(p,"dA"); await p.click('#alertBox button[data-act="alert-open"]'); await p.waitForSelector("#alSend"); await p.waitForTimeout(200);
  const sentDay=await p.evaluate(()=>fmtDate("2026-11-05"));
  ok("sent before: the panel says when, to how many, by whom", (await txt(p,".alsent"))===`This alert was sent on ${sentDay} to 6 people by Corp Dev 1.`, await txt(p,".alsent"));
  c0=n0(); await p.click("#alSend"); await p.waitForTimeout(150);
  ok("sent before: Send asks first and sends nothing", (await txt(p,".alwarn"))===`This alert was sent on ${sentDay}. Send it again?Send again to 8 peopleCancel` && n0()===c0, await txt(p,".alwarn"));
  await p.click('button[data-act="alert-again-no"]'); await p.waitForTimeout(100);
  ok("sent before: Cancel goes back", !(await p.$("#alAgain")) && n0()===c0 && !(await p.isDisabled("#alSend")));
  await p.click("#alSend"); await p.click("#alAgain"); await p.waitForTimeout(400);
  ok("sent before: Send again sends with again: true", n0()===c0+1 && calls.at(-1).body.again===true && (await txt(p,"#alDone")).startsWith("Sent to 8 people"), calls.at(-1).body);
  await p.click('button[data-act="alert-back"]'); await p.waitForTimeout(250);
  ok("Back from a read view returns to the read view", !!(await p.$("#drawerRoot dl.kv")) && !(await p.$("#dealForm")));
  await p.close();

  // the COR choice through the site: the function is asked for its own version again, and sends what was chosen
  p=await pg();
  await openView(p,"dA"); await p.click('#alertBox button[data-act="alert-open"]'); await p.waitForSelector("#alSend"); await p.waitForTimeout(300);
  c0=n0(); await p.click('[data-act="alert-cor"][data-v="tbd"]'); await p.waitForTimeout(400);
  ok("site route, COR as TBD: the site's version asked for again with cor tbd", calls.slice(c0).some(c=>JSON.stringify(c.body)===JSON.stringify({action:"preview",dealId:"dA",cor:"tbd"})), calls.slice(c0).map(c=>c.body));
  c0=n0(); await p.click("#alSend"); await p.waitForTimeout(500);
  ok("site route: Send carries the COR choice (never email text)", n0()===c0+1 && JSON.stringify(calls.at(-1).body)===JSON.stringify({action:"send",dealId:"dA",to:PEOPLE.map(x=>x.email),cor:"tbd"}), calls.at(-1).body);
  await p.close();

  // the update through the site: asked for again with kind update; typing asks once it pauses; Send carries it all
  p=await pg();
  await openView(p,"dA"); await p.click('#alertBox button[data-act="alert-open"]'); await p.waitForSelector("#alSend"); await p.waitForTimeout(300);
  c0=n0(); await p.click('[data-act="alert-kind"][data-v="update"]'); await p.waitForTimeout(500);
  ok("site route, update chosen: the site's version asked for again with kind update", calls.slice(c0).some(c=>c.body.action==="preview" && c.body.kind==="update" && Array.isArray(c.body.changes) && !("cor" in c.body)), calls.slice(c0).map(c=>c.body));
  c0=n0(); await p.click('[data-act="alert-cor"][data-v="tbd"]'); await p.waitForTimeout(300);
  await p.fill("#alChanges","Signing expected in January\n<b>bold?</b>"); await p.waitForTimeout(1100);
  const lastPv=calls.slice(c0).filter(c=>c.body.action==="preview").at(-1);
  ok("site route: typing in What's changed asks once it pauses, with the lines and COR as TBD", lastPv && JSON.stringify(lastPv.body)===JSON.stringify({action:"preview",dealId:"dA",kind:"update",changes:["Signing expected in January","<b>bold?</b>"],cor:"tbd"}) && calls.slice(c0).filter(c=>c.body.action==="preview").length<=3, calls.slice(c0).map(c=>c.body));
  c0=n0(); await p.click("#alSend"); await p.waitForTimeout(500);
  ok("site route: Send carries the version, the lines and the COR choice (never email text)", n0()===c0+1 && JSON.stringify(calls.at(-1).body)===JSON.stringify({action:"send",dealId:"dA",to:PEOPLE.map(x=>x.email),kind:"update",changes:["Signing expected in January","<b>bold?</b>"],cor:"tbd"}), calls.at(-1).body);
  await p.click('button[data-act="alert-back"]'); await p.waitForTimeout(250);
  ok("site route: the deal's line says Update sent", (await txt(p,"#alertSent")).startsWith("Update sent ") && (await txt(p,"#alertSent")).includes("to 8 people by Corp Dev 2"), await txt(p,"#alertSent"));
  await p.close();
  // an older function (no sentByType): its "sent" is the new alert; the first update doesn't ask
  p=await pg({fn:{sent:SENT}});
  await openView(p,"dA"); await p.click('#alertBox button[data-act="alert-open"]'); await p.waitForSelector("#alSend"); await p.waitForTimeout(200);
  await p.click('[data-act="alert-kind"][data-v="update"]'); await p.waitForTimeout(400);
  c0=n0(); await p.click("#alSend"); await p.waitForTimeout(400);
  ok("sent before (new only): the update isn't asked about, it's sent", !(await p.$("#alAgain")) && calls.slice(c0).some(c=>c.body.action==="send" && c.body.kind==="update" && !c.body.again), calls.slice(c0).map(c=>c.body));
  await p.close();
  p=await pg({fn:{sent:SENT, sentByType:{new:SENT, update:{...SENT, at:Date.parse("2026-12-01T09:00:00Z"), count:3}}}});
  await openView(p,"dA"); await p.click('#alertBox button[data-act="alert-open"]'); await p.waitForSelector("#alSend"); await p.waitForTimeout(200);
  await p.click('[data-act="alert-kind"][data-v="update"]'); await p.waitForTimeout(400);
  const upDay=await p.evaluate(()=>fmtDate("2026-12-01"));
  ok("sent before (update, from the function): the panel says so", (await txt(p,".alsent"))===`An update was sent on ${upDay} to 3 people by Corp Dev 1.`, await txt(p,".alsent"));
  c0=n0(); await p.click("#alSend"); await p.waitForTimeout(150);
  ok("sent before (update): Send asks, naming the update, and sends nothing", (await txt(p,".alwarn"))===`An update was sent on ${upDay}. Send another update?Send the update to 8 peopleCancel` && n0()===c0, await txt(p,".alwarn"));
  await p.click("#alAgain"); await p.waitForTimeout(400);
  ok("sent before (update): confirmed with again: true and kind update", calls.at(-1).body.again===true && calls.at(-1).body.kind==="update");
  await p.close();

  // failure
  p=await pg({fn:{send:()=>({status:502,json:{error:"resend",message:"The sending domain isn't verified in Resend. Verify it in Resend, or change ALERT_FROM. Resend said: \"The example.test domain is not verified.\" (status 403)"}})}});
  await openEdit(p,"dA"); await p.click('#alertBox button[data-act="alert-open"]'); await p.waitForSelector("#alSend"); await p.waitForTimeout(200);
  await p.click("#alSend"); await p.waitForTimeout(300);
  ok("failure: Resend's reason in plain words, nothing recorded, can try again", (await txt(p,"#alErr")).startsWith("Not sent. The sending domain isn't verified in Resend.") && !(await p.evaluate(()=>S.notes.some(n=>n.kind==="Alert"))) && !(await p.isDisabled("#alSend")));
  await p.close();
  for(const [name,send,re] of [["two minutes",{status:429,json:{error:"too_soon",message:"This deal's alert was sent less than two minutes ago, so it wasn't sent again. Check the deal's notes."}},/two minutes/],["daily limit",{status:429,json:{error:"daily_limit",message:"The site has sent 30 alerts in the last 24 hours, the most it allows. Try again later."}},/30 alerts/]]){
    p=await pg({fn:{send:()=>send}}); await openEdit(p,"dA"); await p.click('#alertBox button[data-act="alert-open"]'); await p.waitForSelector("#alSend"); await p.waitForTimeout(200);
    await p.click("#alSend"); await p.waitForTimeout(300);
    ok("limit shown plainly: "+name, re.test(await txt(p,"#alErr")));
    await p.close(); }

  // sending through the site not set up (no Resend key, no sender): no error; the email-app route only, no Send
  p=await pg({fn:{setup:{ready:false,missing:[{key:"resend_key",message:"The Resend API key isn't set. The owner runs: supabase secrets set RESEND_API_KEY=..."}]},linkMissing:true}});
  await openEdit(p,"dA"); await p.click('#alertBox button[data-act="alert-open"]'); await p.waitForSelector("#alSteps"); await p.waitForTimeout(300);
  const ns=await txt(p,"#alertPanel");
  ok("site not set up: no error or setup list, no Send; the email-app steps", !ns.includes("Not set up") && !ns.includes("RESEND_API_KEY") && !(await p.$("#alertPanel .alwarn")) && !(await p.$("#alSend")) && await p.isVisible("#alCopy") && (await txt(p,"#alApp h3"))==="Send it from your own email app", ns);
  ok("no SITE_URL needed: the link is this page's own address", !(await p.$(".allink")) && (await p.evaluate(()=>S.drawer.mail.link))==="http://localhost:8123/#deal/dA");
  await p.close();
  p=await pg({fn:{mode:"notdeployed"}});
  await openEdit(p,"dA"); await p.click('#alertBox button[data-act="alert-open"]'); await p.waitForSelector("#alSteps"); await p.waitForTimeout(300);
  ok("function not deployed: no error or deploy command, no Send button; the email-app steps", !(await txt(p,"#alertPanel")).includes("supabase functions deploy") && !(await p.$("#alertPanel .alwarn")) && !(await p.$("#alSend")) && await p.isVisible("#alCopy"));
  await p.close();
  p=await pg({fn:{preview:()=>({status:500,json:{error:"db",message:"Couldn't read the deal. Try again."}})}});
  await openEdit(p,"dA"); await p.click('#alertBox button[data-act="alert-open"]'); await p.waitForTimeout(400);
  ok("the function answering an error: no error shown, the email-app route", !(await txt(p,"#alertPanel")).includes("Couldn't read") && !(await p.$("#alSend")) && await p.isVisible("#alCopy") && !!(await p.$("#alFrame")));
  await p.close();
  p=await pg({seed:SEED.concat([["deals","dN",{stage:"Screening",ev:5,updatedAt:now}]])});
  c0=n0(); await openView(p,"dN"); await p.click('#alertBox button[data-act="alert-open"]'); await p.waitForTimeout(300);
  ok("a deal that can't be alerted (no target or codename): the reason, with Try again; nothing asked", (await txt(p,"#alertPanel")).includes("no target or codename") && await p.isVisible('button[data-act="alert-retry"]') && !(await p.$("#alSend")) && !(await p.$("#alCopy")) && n0()===c0);
  await p.close();

  // unsaved edits; the empty-field links
  p=await pg();
  await openEdit(p,"dA"); await p.fill("#f_business","Typed but not saved");
  c0=n0(); await p.click('#alertBox button[data-act="alert-open"]'); await p.waitForTimeout(300);
  ok("unsaved edits: the panel says save first and previews nothing", (await txt(p,"#alertPanel")).includes("This deal has unsaved changes. Save them first") && n0()===c0 && !(await p.$("#alFrame")) && !(await p.$("#alSend")));
  await p.click('#alertPanel button[data-act="alert-back"]'); await p.waitForSelector("#dealForm");
  ok("Back to the editor keeps what was typed", (await p.inputValue("#f_business"))==="Typed but not saved");
  await save(p); await openEdit(p,"dA");
  await p.click('#alertBox button[data-act="alert-open"]'); await p.waitForSelector("#alEmpty"); await p.waitForTimeout(200);
  ok("after saving: the preview loads", n0()===c0+1);
  await p.click('#alEmpty button[data-k="ioiDate"]'); await p.waitForSelector("#dealForm"); await p.waitForTimeout(150);
  ok("an empty field's link goes to that field in the editor", await p.evaluate(()=>document.activeElement&&document.activeElement.id)==="f_ioiDate");
  await p.close();

  // hostile text from the database stays text
  p=await pg({seed:SEED.map(s=>s[1]==="dH"?["deals","dH",{...s[2],codename:"Project "+HOSTILE}]:s[1]==="alerts"?["settings","alerts",{recipients:[{name:"Person "+HOSTILE,email:"p1@example.test"}]}]:s)});
  await openView(p,"dH"); await p.waitForTimeout(100);
  ok("hostile deal text in the read view stays text", (await txt(p,"#drawerRoot")).includes(HOSTILE) && (await p.$$("#drawerRoot img")).length===0 && !(await p.$('#drawerRoot a[href^="javascript"]')));
  await p.click('#alertBox button[data-act="alert-open"]'); await p.waitForSelector("#alSend"); await p.waitForTimeout(300);
  await p.click('button[data-act="alert-src"][data-v="app"]'); await p.waitForTimeout(200);
  ok("hostile subject and recipient name stay text", (await txt(p,"#alSubject")).includes("Project "+HOSTILE) && (await txt(p,".alrc")).includes("Person img src=x onerror=window.__xss=1&'") && (await p.$$("#drawerRoot img")).length===0 && (await p.evaluate(()=>window.__xss))===undefined, await txt(p,".alrc"));
  await p.close();

  // ---- 7. Example data never sends or records (preview and copy: dealalert_outlook.test.cjs)
  p=await pg({seed:[]});
  await openView(p,"xd1");
  c0=n0(); await p.click('#alertBox button[data-act="alert-open"]'); await p.waitForTimeout(300);
  ok("example data: the panel says these are example deals and nothing is recorded; the preview shows; nothing asked or sent", (await txt(p,"#alertPanel")).includes("These are example deals.") && (await txt(p,"#alertPanel")).includes("Alerts are recorded on the live tracker.") && !!(await p.$("#alFrame")) && n0()===c0 && !(await p.$("#alSend")));
  await p.close();

  // ---- 8. CEO login
  p=await pg({ceo:true, hash:"#ceo", seed:SEED.concat([["notes","nOld",{kind:"Alert",dealId:"dA",text:"New opportunity alert sent to 2 people",to:["p1@example.test","p2@example.test"],count:2,createdAt:now,authorName:"Corp Dev 1"}]])});
  ok("CEO: no recipient list in the page", await p.evaluate(()=>!(S.settings||{}).alerts));
  ok("CEO: no Alert recipients button", (await p.$$('[data-act="alert-recipients"]')).length===0);
  await openView(p,"dA");
  ok("CEO: no alert section or button in the deal", !(await p.$("#alertBox")) && (await p.$$('[data-act="alert-open"]')).length===0 && !(await txt(p,"#drawerRoot")).includes("Opportunity alert"));
  ok("CEO: alert notes and their addresses aren't shown", !(await txt(p,"#drawerRoot")).includes("New opportunity alert") && !(await txt(p,"#drawerRoot")).includes("@example.test"));
  c0=n0(); await p.evaluate(()=>openAlert("dA")); await p.waitForTimeout(200);
  ok("CEO: the panel can't be opened, nothing asked", await p.evaluate(()=>!S.drawer || S.drawer.kind!=="alert") && n0()===c0 && !(await p.$("#alertPanel")));
  await p.evaluate(()=>{ const x=document.createElement("button"); x.dataset.act="alert-recipients"; x.id="fakeAr"; document.body.appendChild(x); }); await p.$eval("#fakeAr",x=>x.click()); await p.waitForTimeout(150);
  ok("CEO: the recipients form can't be opened", !(await p.$("#alrForm")));
  ok("CEO: Copilot brief has no alert note", !(await p.evaluate(()=>copilotBrief())).includes("opportunity alert"));
  await p.close();

  // ---- 9. Phone widths
  p=await pg({vp:{width:390,height:844}});
  ok("phone, Deals: no sideways scroll", await noScroll(p));
  await p.click('button[data-act="new-deal"]'); await p.waitForSelector("#dealForm");
  ok("phone, new deal form: no sideways scroll", await noScroll(p));
  await p.fill("#f_codename","Project Phone"); await save(p); await p.waitForTimeout(250);
  ok("phone, prompt: no sideways scroll", await noScroll(p) && await p.isVisible("#alertPrompt"));
  await p.screenshot({path:OUTDIR+"/dealalert-prompt-phone.png"});
  await p.click('#drawerRoot button[data-act="alert-open"]'); await p.waitForSelector("#alFrame"); await p.waitForTimeout(600);
  ok("phone, panel: no sideways scroll, the email fits", await noScroll(p) && (await p.$eval("#alFrame",f=>f.getBoundingClientRect().right<=390)));
  await p.screenshot({path:OUTDIR+"/dealalert-panel-phone.png",fullPage:false});
  await p.$eval("#alertPanel",e=>e.scrollTop=e.scrollHeight); await p.waitForTimeout(100);
  await p.screenshot({path:OUTDIR+"/dealalert-panel-phone-recipients.png"});
  await openEdit(p,"dA");
  await p.$eval("#f_process",e=>e.scrollIntoView({block:"start"})); await p.waitForTimeout(100);
  ok("phone, editor: no sideways scroll", await noScroll(p));
  await p.screenshot({path:OUTDIR+"/dealalert-editor-phone.png"});
  await p.close();
  p=await pg(); await openEdit(p,"dA"); await p.$eval("#f_ceoSummary",e=>e.scrollIntoView({block:"start"})); await p.waitForTimeout(150);
  await p.screenshot({path:OUTDIR+"/dealalert-editor-desk.png"}); await p.close();

  // ---- 11. The V2030 category (field vision2030): editor, read view for both roles, history, Deals table, Compare,
  // meeting mode, CSV, hostile values, phone
  const V2SEED=SEED.concat([["deals","dV",{codename:"Project Vireo",target:"Vireo Re (made up)",stage:"Diligence",vision2030:"Careful consideration",updatedAt:now}],
    ["deals","dX",{codename:"Project Xylo",target:"Xylo Mutual (made up)",stage:"LOI",vision2030:HOSTILE,updatedAt:now}]]);
  p=await pg({seed:V2SEED});
  await openEdit(p,"dA");
  ok("V2030 editor: labelled V2030 category, Not set first, then the six in order", (await txt(p,'label:has(#f_vision2030)')).startsWith("V2030 category") && (await p.$$eval("#f_vision2030 option",o=>o.map(x=>x.textContent).join("|")))==="Not set|Quick hit|Premium Franchise|Careful consideration|White Elephant|TBC|NA");
  await p.selectOption("#f_vision2030","White Elephant"); await save(p);
  ok("V2030 saved under the same key, the exact label", (await doc(p,"dA")).vision2030==="White Elephant");
  await openView(p,"dA"); await p.waitForTimeout(300);
  const tagS=await p.$eval("#drawerRoot .stagerow .v2tag",e=>({t:e.textContent, bg:getComputedStyle(e).backgroundColor, c:getComputedStyle(e).color}));
  ok("V2030 read view: a red tag beside the stage, its name written; and its row", tagS.t==="White Elephant" && tagS.bg==="rgb(179, 38, 30)" && tagS.c==="rgb(255, 255, 255)" && (await txt(p,"#drawerRoot dl.kv")).includes("V2030 categoryWhite Elephant"), tagS);
  ok("V2030 history: V2030 category: Quick hit → White Elephant? (blank → White Elephant on this seed)", (await txt(p,"#histList")).includes("V2030 category: blank → White Elephant"), await txt(p,"#histList"));
  const contrast=await p.evaluate(()=>{ const L=h=>{ const c=[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255).map(v=>v<=0.03928?v/12.92:((v+0.055)/1.055)**2.4); return 0.2126*c[0]+0.7152*c[1]+0.0722*c[2]; };
    return ALERT_MAIL.V2030.filter(x=>x.colour).map(x=>({l:x.label, r:(1.05)/(L(x.colour)+0.05)})); });
  ok("V2030 colours: white text on each tag passes WCAG AA (4.5:1)", contrast.length===4 && contrast.every(x=>x.r>=4.5), contrast);
  await openView(p,"dX"); await p.waitForTimeout(200);
  ok("V2030 outside the six: plain escaped text, no tag, no colour, nothing ran", (await txt(p,"#drawerRoot dl.kv")).includes("V2030 category"+HOSTILE) && !(await p.$("#drawerRoot .v2tag")) && (await p.$$("#drawerRoot img")).length===0 && (await p.evaluate(()=>window.__xss))===undefined);
  await openEdit(p,"dX");
  ok("V2030 outside the six in the editor: kept as the selected value (a save doesn't wipe it)", (await p.inputValue("#f_vision2030"))===HOSTILE && (await p.$$("#drawerRoot img")).length===0);
  await p.evaluate(()=>{ S.drawer=null; renderDrawer(); });
  // Compare: one row, the tag, n/d when unset
  await p.evaluate(()=>{ location.hash="#compare/dA,dV,dB"; }); await p.waitForTimeout(400);
  const cmpRow=await p.evaluate(()=>{ const r=document.querySelector('.cmptbl tr[data-k="vision"]'); return r?[(r.querySelector("th")||{}).textContent, ...[...r.querySelectorAll("td")].map(td=>td.textContent.trim()+(td.querySelector(".v2tag")?"(tag)":""))]:null; });
  ok("Compare: a V2030 category row, tags for the coloured choices, n/d when not set", JSON.stringify(cmpRow)==='["V2030 category","White Elephant(tag)","Careful consideration(tag)","n/d"]', cmpRow);
  await p.evaluate(()=>{ location.hash="#deals"; }); await p.waitForTimeout(300);
  // CSV
  const [dl2]=await Promise.all([p.waitForEvent("download"), p.click('button[data-act="export"]')]);
  const csv2=fs.readFileSync(await dl2.path(),"utf8");
  ok("CSV: the column is headed V2030 category, values as stored", csv2.split("\r\n")[0].includes('"Key stats","V2030 category","Sell-side advisor"') && !csv2.includes("Vision 2030") && csv2.split("\r\n").find(l=>l.includes("Project Lumen")).includes('"White Elephant"'));
  // the email has the tag and the row (both builders are proved equal by the Deno suite)
  const em=await p.evaluate(()=>alertMail("dV",{atype:"update"}));
  ok("the alert email: an orange tag beside the stage, and the row", /<td bgcolor="#B4531A"[^>]*>Careful consideration<\/td>/.test(em.html) && /^V2030 category: Careful consideration$/m.test(em.text));
  // meeting mode: the tag near the stage
  await p.evaluate(()=>{ location.hash="#deals"; }); await p.waitForTimeout(100);
  const mtOk=await p.evaluate(()=>typeof mtDealHTML==="function" ? mtDealHTML(S.deals.find(d=>d.id==="dV")) : "");
  ok("meeting mode's deal screen: the tag right after the stage pill", /<p class="mtsub">[^]*<span class="pill[^"]*"[^>]*>[^]*Diligence<\/span> <span class="v2tag" style="background-color:#B4531A">Careful consideration<\/span><\/p>/.test(mtOk), mtOk.slice(0,500));
  ok("meeting mode: a value outside the six gets no tag", !/v2tag/.test(await p.evaluate(()=>mtDealHTML(S.deals.find(d=>d.id==="dX")))));
  await p.close();
  // the CEO sees it too (read-only): view and Deals table
  p=await pg({ceo:true, hash:"#ceo", seed:V2SEED});
  await openView(p,"dV");
  ok("CEO read view: the tag and the row, no editor", (await txt(p,"#drawerRoot .stagerow .v2tag"))==="Careful consideration" && (await txt(p,"#drawerRoot dl.kv")).includes("V2030 categoryCareful consideration") && !(await p.$("#f_vision2030")));
  await p.evaluate(()=>{ S.drawer=null; renderDrawer(); }); await p.waitForTimeout(150);
  const ceoCell=await p.evaluate(()=>{ const r=document.querySelector('#ceoDeals tr[data-id="dV"] td.vis'); return r?r.innerHTML:null; });
  ok("CEO Deals table: V2030 category column with the tag; hostile value as text", (await p.$$eval("#ceoDeals thead th",h=>h.map(x=>x.textContent))).includes("V2030 category") && /class="v2tag"[^>]*>Careful consideration</.test(ceoCell||"") && (await p.$$("#ceoDeals img")).length===0 && (await p.evaluate(()=>window.__xss))===undefined, ceoCell);
  await p.close();
  p=await pg({vp:{width:390,height:844}, seed:V2SEED});
  await openView(p,"dV");
  ok("phone: the read view with the tag, no sideways scroll", await noScroll(p) && await p.isVisible("#drawerRoot .stagerow .v2tag"));
  await p.screenshot({path:OUTDIR+"/v2030-view-phone.png"});
  await p.close();

  // ---- 10. The email by itself, as recipients see it
  for(const [w,file,src] of [[600,"dealalert-email-600.png",FULL_HTML],[360,"dealalert-email-360.png",FULL_HTML]]){
    const q=await b.newPage({viewport:{width:w,height:700}}); await q.route("**/*",r=>r.abort()); await q.setContent(src);
    ok(`email at ${w}px: no sideways scroll, no requests`, (await q.evaluate(()=>document.documentElement.scrollWidth))<=w);
    await q.screenshot({path:OUTDIR+"/"+file,fullPage:true}); await q.close(); }
  const sparseF=path.join(OUTDIR,"dealalert_sparse.html");   // written by the Deno suite, which runs first
  if(fs.existsSync(sparseF)){ const q=await b.newPage({viewport:{width:600,height:700}}); await q.route("**/*",r=>r.abort()); await q.setContent(fs.readFileSync(sparseF,"utf8"));
    await q.screenshot({path:OUTDIR+"/dealalert-email-sparse-600.png",fullPage:true}); await q.close(); }

  ok("no request left the page except the stand-ins", stray.length===0, stray);
  ok("no page errors", errs.length===0, errs);
  console.log(`${pass} passed, ${fail} failed`); await b.close(); process.exit(fail?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
