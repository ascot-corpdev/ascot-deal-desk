// A one-page slide for a single deal (Download one-pager (.pptx) in both deal drawers) and a banker's call sheet (Call
// sheet in the banker drawer, Corp Dev only). Board pack first: its deal slides must be exactly what they were before
// the deal-slide builder was shared with the one-pager (the slide XML is compared with tests/fixtures/
// onepager-pack-slides.xml, made from the board pack before the change; set ONEPAGER_UPDATE=1 to accept a deliberate
// change to the board pack's deal slide). Then the one-pager: the file name, every field on the slide, the source line
// and footer, nothing that exports keep out (banker contacts, notes, alert text, site links), long text clipped with
// "continued in the tracker", a deal with almost nothing filled, diligence and key dates, the CEO login, example data
// refused, nothing written or sent. Then the call sheet: every line, the tally, the notes, the league line only when the
// league is in memory, contact details other than the banker's own left out, Print (only the sheet prints), Copy as
// text, Close and the keyboard, the CEO never sees it, someone else's edit arriving while it's open, phone width.
// Every deal, company, person, address and figure here is made up.
const OUTDIR=require("path").join(__dirname,"../out"); require("fs").mkdirSync(OUTDIR,{recursive:true});
const { chromium } = require("playwright"); const fs=require("fs"), path=require("path"), cp=require("child_process");
const WEB=path.join(__dirname,"../../web"); const MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8"); const BASE="http://localhost:8123/";
const PPTX=fs.readFileSync(path.join(__dirname,"../../node_modules/pptxgenjs/dist/pptxgen.bundle.js"),"utf8");
const FIXTURE=path.join(__dirname,"../fixtures/onepager-pack-slides.xml");
const SHOTS=process.env.OP_SHOTS||require("path").join(__dirname,"../out/shots");
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };

const NOW=Date.parse("2026-12-01T12:00:00Z"), DAY=86400000, iso=ms=>new Date(ms).toISOString().slice(0,10);
const LONG="Specialty carrier with a clean book and a strong underwriting team. Price talks are at the top of the range; the seller wants a quick signing before year end, which suits our planning cycle.";
const HUGE=Array.from({length:14},(_,i)=>`Point ${i+1} on the plan: the team checks pricing, reserves and the people who run the book before any offer goes in.`).join(" ");
const WS=(n,pre)=>Array.from({length:n},(_,i)=>({id:pre+i,due:i===1?iso(NOW-3*DAY):"",name:["Financial and accounting","Legal","Tax","Actuarial and reserving","IT and data","Regulatory","People and culture"][i%7]+(i>6?" "+i:""),note:"",owner:["A. Chen","Ann Lee",""][i%3],status:["Done","At risk","On track","Not started","Blocked"][i%5]}));
const SEED=[
  ["deals","d1",{codename:"Project Lumen",target:"Calloway Insurance Co",type:"Acquisition",sector:"Specialty casualty",ownership:"PE-backed",hq:"Example City",stage:"LOI",priority:"High",origin:"Banker-led",process:"Bilateral",vision2030:"Quick hit",lead:"A. Chen",
    ev:120,gwp:80,equity:60,netIncome:10,stake:100,cor:94.5,nextStep:"Bid letter to the seller",nextStepDate:iso(NOW+20*DAY),ceoSummary:LONG,keyRisks:"Reserve adequacy on older years.",sellsideAdvisor:"Example Advisory LLC",bankerIds:["b1"],
    links:[{label:"Profile",url:"https://example.test/profile.docx",type:"profile"},{label:"IC memo",url:"https://example.test/ic.docx",type:"other"}],
    website:"https://calloway.example.test",business:"Writes casualty programs through brokers.",opportunity:"Adds a casualty platform.",
    loiDate:iso(NOW+5*DAY),exclusivityDate:iso(NOW+30*DAY),signingDate:iso(NOW+60*DAY),workstreams:WS(5,"w"),createdAt:NOW-80*DAY,updatedAt:NOW-DAY,stageSince:NOW-12*DAY}],
  ["deals","d2",{codename:"Project Summit",target:"Tarrow Mutual and its two specialty subsidiaries in the north and the west of the region",type:"Acquisition",sector:"Property and specialty lines across several states",ownership:"Mutual, policyholder owned, with a minority sidecar",hq:"Example Town",
    stage:"Diligence",priority:"High",origin:"Proprietary",vision2030:"Careful consideration",lead:"Ann Lee",sellsideAdvisor:"Northwind Capital Advisors and Example Partners acting jointly",
    ev:3400,gwp:2000,equity:1500,netIncome:-5,stake:60,nextStep:"Reserve review with the actuaries, then a full board session to agree the price range and the walk-away terms before the second round",nextStepDate:iso(NOW-2*DAY),
    ceoSummary:HUGE,keyRisks:HUGE,bankerIds:["b1"],links:[],workstreams:WS(14,"x"),closingDate:iso(NOW+90*DAY),regulatoryDate:iso(NOW+45*DAY),
    otherDates:[{id:"o1",date:iso(NOW+10*DAY),done:false,label:"Management presentation"},{id:"o2",date:iso(NOW-5*DAY),done:false,label:"Site visit"}],createdAt:NOW-200*DAY,updatedAt:NOW-DAY,stageSince:NOW-40*DAY}],
  ["deals","d7",{codename:"Project Atlas",target:"Northwind Holdings",type:"Acquisition",stage:"Diligence",lead:"A. Chen",ev:220,gwp:260,equity:180,netIncome:22,ceoSummary:HUGE,keyRisks:HUGE,workstreams:WS(8,"y"),
    nextStep:"SPA mark-up",nextStepDate:iso(NOW+3*DAY),createdAt:NOW-120*DAY,updatedAt:NOW-DAY,stageSince:NOW-9*DAY}],
  // an old deal: almost nothing filled
  ["deals","d3",{codename:"Project Cedar",stage:"LOI",updatedAt:NOW-DAY}],
  ["deals","d4",{codename:'Project Harbor: "Q4" <b>/x\\',target:'<img src=x onerror="window.__xss=1">Harbor & "Co"',type:"MGA / program",stage:"Screening",ev:15,createdAt:NOW-10*DAY,updatedAt:NOW-DAY}],
  ["deals","d5",{codename:"Project Cove",target:"Example Syndicate",type:"Acquisition",stage:"Closed",outcomeDate:iso(NOW-30*DAY),ev:140,bankerIds:["b1"],createdAt:NOW-400*DAY,updatedAt:NOW-30*DAY}],
  ["deals","d6",{codename:"Project Ember",target:"Example Marine",type:"Acquisition",stage:"Dead",deadReason:"Price / valuation",outcomeDate:iso(NOW-60*DAY),ev:60,bankerIds:["b1"],createdAt:NOW-300*DAY,updatedAt:NOW-60*DAY}],
  ["bankers","b1",{name:"Jamie Example",firm:"Example Partners",title:"Managing director",coverage:"Specialty P&C, MGAs",email:"jamie@example.test",phone:"+1 555 0100",relationship:"Active",lastContact:iso(NOW-34*DAY),
    context:"Prefers early calls. Her assistant is pat@example.test, on +1 555 0199. Ran the Cove sale for the seller."}],
  ["bankers","b2",{name:"Robin Sample",firm:"Sample & Co"}],
  ["notes","n1",{bankerId:"b1",kind:"Call",text:"Two MGA processes coming in Q1; she will send teasers.",createdAt:NOW-3*DAY,authorId:"u1"}],
  ["notes","n2",{bankerId:"b1",kind:"Meeting",text:"Breakfast. For the Lumen data room call Lee on +44 20 7946 0000 or lee@example.test.",createdAt:NOW-10*DAY,authorId:"u2"}],
  ["notes","n3",{dealId:"d1",kind:"Update",text:"Bid letter drafted after the call with Jamie.",createdAt:NOW-5*DAY,authorId:"u1"}],
  ["notes","n4",{dealId:"d1",kind:"Question",text:"CEO question: why this price?",createdAt:NOW-2*DAY,authorId:"u9"}],
  ["notes","n5",{dealId:"d1",kind:"Alert",text:"New opportunity alert sent to 2 people",to:["ann@example.test"],createdAt:NOW-1*DAY,authorId:"u1"}],
  ["notes","n6",{bankerId:"b1",kind:"Email",text:"Sent our criteria for 2027.",createdAt:NOW-40*DAY,authorId:"u1"}],
  ["notes","n7",{bankerId:"b1",kind:"Call",text:"Catch-up on the market.",createdAt:NOW-60*DAY,authorId:"u1"}],
  ["notes","n8",{bankerId:"b1",kind:"Call",text:"Oldest call, should not show.",createdAt:NOW-90*DAY,authorId:"u1"}],
  ["notes","n9",{dealId:"d3",kind:"Update",text:"Cedar note, not this banker's deal.",createdAt:NOW-1*DAY,authorId:"u1"}],
  ["settings","links",{lookupUrl:"https://lookup.example.test/",benchmarkingUrl:"https://bench.example.test/",aglUrl:"https://agl.example.test/report"}]];
// never on a one-pager: banker contacts and names, notes, alert and question text, the alert's fields, site links
const NEVER_ON_SLIDE=["jamie@example.test","555 0100","Jamie Example","Bid letter drafted","CEO question","opportunity alert","calloway.example.test","Writes casualty programs","Adds a casualty platform","lookup.example.test","bench.example.test","agl.example.test","94.5"];

(async()=>{
  fs.mkdirSync(SHOTS,{recursive:true});
  const b=await chromium.launch(); const errs=[], stray=[], fnCalls=[], posts=[];
  async function pg(opts={}){
    const phone=!!opts.vp && opts.vp.width<700;
    const ctx=await b.newContext({viewport:opts.vp||{width:1440,height:900}, acceptDownloads:true, timezoneId:"UTC", locale:"en-GB", ...(phone?{isMobile:true, hasTouch:true}:{})});
    await ctx.grantPermissions(["clipboard-read","clipboard-write"],{origin:"http://localhost:8123"});
    const p=await ctx.newPage(); p.on("pageerror",e=>errs.push(String(e)));
    p.libs=0;
    await ctx.route("**/*",r=>{ const u=r.request().url(), body=r.request().postData()||"";
      if(body) posts.push(u+" "+body);
      if(u.includes("/functions/v1/")){ fnCalls.push(u+" "+body); return r.fulfill({status:404,contentType:"application/json",body:'{"code":"NOT_FOUND"}'}); }
      if(u==="https://cdn.jsdelivr.net/npm/pptxgenjs@4.0.1/dist/pptxgen.bundle.js"){ p.libs++; return r.fulfill({contentType:"application/javascript",body:PPTX}); }
      if(/supabase\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:MOCK});
      if(/config\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:'window.DEALDESK_CONFIG={supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k"};'});
      if(u.startsWith(BASE)) return r.fulfill({contentType:"text/html",body:opts.html||fs.readFileSync(WEB+"/index.html","utf8")});
      if(/google\.com\/s2\/favicons/.test(u)) return r.fulfill({status:404,body:""});
      stray.push(u); return r.fulfill({status:404,body:""}); });
    await p.clock.setFixedTime(new Date(NOW));
    await p.addInitScript(s=>{ window.__seed=s; },opts.seed||SEED);
    if(opts.init) await p.addInitScript(opts.init);
    await p.goto(BASE+(opts.hash||"#deals")); await p.waitForTimeout(500);
    if(opts.ceo) await p.evaluate(()=>{ S.session.role="ceo"; if(location.hash==="#ceo") route(); else location.hash="#ceo"; });
    await p.waitForTimeout(150);
    return p; }
  const unzipText=(file, dir)=>{ cp.execSync(`cd ${OUTDIR} && rm -rf ${dir} && mkdir ${dir} && cd ${dir} && unzip -q ${JSON.stringify(file)}`); return dir; };
  const slideXml=(dir,i)=>fs.readFileSync(path.join(OUTDIR,dir,`ppt/slides/slide${i}.xml`),"utf8");
  const slideCount=dir=>fs.readdirSync(path.join(OUTDIR,dir,"ppt/slides")).filter(f=>/^slide\d+\.xml$/.test(f)).length;
  const texts=x=>[...x.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map(m=>m[1].replace(/\s+/g," ").replace(/&amp;/g,"&").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&quot;/g,'"').replace(/&apos;/g,"'"));

  // ---- 1. The board pack's deal slides are exactly as before
  let p=await pg({hash:"#ceo", html:process.env.OP_PAGE?fs.readFileSync(process.env.OP_PAGE,"utf8"):undefined});   // OP_PAGE: build the fixture from an older copy of the page
  const [dlp]=await Promise.all([p.waitForEvent("download",{timeout:30000}), p.click('button[data-act="board-pack"]')]);
  await dlp.saveAs(path.join(OUTDIR,"onepager-pack.pptx")); unzipText(path.join(OUTDIR,"onepager-pack.pptx"),"oppack");
  const packDeal=[]; for(let i=1;i<=slideCount("oppack");i++){ const x=slideXml("oppack",i); if(x.includes("Key metrics")) packDeal.push(x); }
  const packNow=packDeal.join("\n<!-- next deal slide -->\n")+"\n";
  if(process.env.ONEPAGER_UPDATE==="1"){ fs.writeFileSync(FIXTURE, packNow); console.log("wrote "+FIXTURE); }
  ok("board pack: a deal slide for each deal at LOI or diligence (four)", packDeal.length===4, packDeal.length);
  ok("board pack: the deal slides' XML is exactly what it was before the one-pager", fs.existsSync(FIXTURE) && fs.readFileSync(FIXTURE,"utf8")===packNow,
    fs.existsSync(FIXTURE) ? (()=>{ const a=fs.readFileSync(FIXTURE,"utf8"); let i=0; while(i<a.length && a[i]===packNow[i]) i++; return {at:i, was:a.slice(i-60,i+80), now:packNow.slice(i-60,i+80)}; })() : "no fixture");
  await p.context().close();

  const txt=(p,sel)=>p.textContent(sel).then(t=>(t||"").replace(/\s+/g," ").trim()).catch(()=>"");
  const writes=p=>p.evaluate(()=>window.__mock.log.filter(l=>["insert","update","upsert","delete"].includes(l.op)).length);
  const noScroll=p=>p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth);
  const store=p=>p.evaluate(()=>{ const o={}; for(let i=0;i<localStorage.length;i++){ const k=localStorage.key(i); o[k]=localStorage.getItem(k); } for(let i=0;i<sessionStorage.length;i++){ const k=sessionStorage.key(i); o["s:"+k]=sessionStorage.getItem(k); } return JSON.stringify(o); });
  const shot=async(p,name,full)=>{ await p.waitForTimeout(150); await p.screenshot({path:path.join(OUTDIR,name), fullPage:!!full}); fs.copyFileSync(path.join(OUTDIR,name), path.join(SHOTS,name)); };
  const download=async(p,sel,name)=>{ const [dl]=await Promise.all([p.waitForEvent("download",{timeout:30000}), p.click(sel)]);
    const file=path.join(OUTDIR,name); await dl.saveAs(file); fs.copyFileSync(file, path.join(SHOTS,name));
    const dir=name.replace(/\W/g,"_"); unzipText(file,dir); return {name:dl.suggestedFilename(), n:slideCount(dir), x:slideXml(dir,1), t:texts(slideXml(dir,1)), dir}; };
  const openDeal=async(p,id,mode)=>{ await p.evaluate(([id,mode])=>goRecord("deal",id,mode),[id,mode]); await p.waitForTimeout(250); };
  const closeDr=async p=>{ await p.evaluate(()=>closeDrawer()); await p.waitForTimeout(150); };
  const hasAll=(t,list)=>list.filter(x=>!t.includes(x));
  const hasNone=(t,list)=>list.filter(x=>t.includes(x));

  // ---- 2. The one-pager from the deal editor (Corp Dev): a full deal
  p=await pg();
  const ls0=await store(p);
  await p.evaluate(()=>window.__mock.log.length=0);
  await openDeal(p,"d1");
  ok("editor: the drawer is the deal editor", !!(await p.$("#dealForm")));
  ok("editor: Download one-pager (.pptx) in the footer", (await txt(p,'#drawerRoot .drawer-f [data-act="op-pptx"][data-id="d1"]'))==="Download one-pager (.pptx)");
  ok("library not loaded until asked", p.libs===0);
  await shot(p,"onepager-editor-desk.png");
  let s1=await download(p,'#drawerRoot [data-act="op-pptx"]',"onepager-lumen.pptx");
  ok("file name: Ascot-<codename>-<date>.pptx", s1.name==="Ascot-Project-Lumen-2026-12-01.pptx", s1.name);
  ok("one slide", s1.n===1, s1.n);
  ok("library loaded once", p.libs===1, p.libs);
  ok("toast says downloaded", (await txt(p,"#toastRoot"))==="One-pager downloaded", await txt(p,"#toastRoot"));
  let T=s1.t.join("|");
  ok("title: codename, stage and next step with its date, in sentence case", s1.t[0]==="Project Lumen: At LOI; next, bid letter to the seller by 21 Dec", s1.t[0]);
  ok("facts: Internal or External, target, type, sector, stage and time in stage (no lead: SHOW_DEAL_LEAD is off)", s1.t.includes("External | Calloway Insurance Co | Acquisition | Specialty casualty | LOI, 12 days in stage") && !T.includes("Lead:"), s1.t.slice(0,4));
  ok("facts: ownership, HQ, priority, V2030 category, sell-side advisor", s1.t.includes("Ownership: PE-backed | HQ: Example City | Priority: High | V2030 category: Quick hit | Sell-side advisor: Example Advisory LLC"), s1.t.slice(0,4));
  ok("economics: valuation, GWP, equity, net income, stake and the derived multiples", hasAll(T,["Valuation ($M)|120","GWP ($M)|80","Equity ($M)|60","Net income ($M, LTM)|10","P/BV (derived)|2.00x","P/E (derived)|12.0x","Stake|100%"]).length===0, T);
  ok("summary and key risks", T.includes("Summary for the CEO|"+LONG) && T.includes("Key risks and open diligence|Reserve adequacy on older years."), T);
  ok("diligence: the board pack's status table", T.includes("Diligence: 1 of 5 done, 1 at risk, 1 blocked") && T.includes("At risk (late)") && T.includes("Financial and accounting"), T);
  ok("next step with its date, then the next key dates", T.includes("Next step and key dates|Bid letter to the seller|Due 21 Dec|LOI, 6 Dec (in 5 days)|Exclusivity ends, 31 Dec (in 30 days)"), T);
  ok("documents as links, profile first", T.includes("Documents: |Profile: Profile| | |IC memo") && s1.x.includes("hlinkClick"), T);
  ok("source line as the other exports", T.includes("Source: Corp Dev deal tracker as of 1 Dec 2026. Valuation (100%), GWP, equity and net income in $M as entered by the deal team; P/BV and P/E derived from the valuation."), T);
  ok("house style: Arial, magenta title, navy text, spectrum stripe and the footer", s1.x.includes('typeface="Arial"') && s1.x.includes("EB008C") && s1.x.includes("262166")
    && cp.execSync(`cd ${OUTDIR}/${s1.dir} && grep -l "2026 Ascot Group" ppt/slideLayouts/*.xml ppt/slideMasters/*.xml | wc -l`).toString().trim()!=="0"
    && cp.execSync(`cd ${OUTDIR}/${s1.dir} && grep -l "944599" ppt/slideLayouts/*.xml ppt/slideMasters/*.xml | wc -l`).toString().trim()!=="0");
  ok("only the content layout (no cover)", cp.execSync(`cd ${OUTDIR}/${s1.dir} && cat ppt/slideLayouts/*.xml`).toString().includes('name="CONTENT"') && !cp.execSync(`cd ${OUTDIR}/${s1.dir} && cat ppt/slideLayouts/*.xml`).toString().includes('name="COVER"'));
  ok("nothing exports keep out: banker contacts, notes, questions, alerts, the alert's fields, site links, combined ratio", hasNone(T+cp.execSync(`cd ${OUTDIR}/${s1.dir} && cat ppt/slides/_rels/*.rels docProps/*.xml`).toString(), NEVER_ON_SLIDE).length===0, hasNone(T, NEVER_ON_SLIDE));
  ok("nothing written, stored or sent", await writes(p)===0 && posts.length===0 && fnCalls.length===0 && stray.length===0 && (await store(p))===ls0, {w:await writes(p), posts, fnCalls, stray});

  // the editor with an unsaved change: the slide is the deal as saved, and says so
  await p.fill("#f_ceoSummary","Typed but not saved.");
  let s1b=await download(p,'#drawerRoot [data-act="op-pptx"]',"onepager-lumen-unsaved.pptx");
  ok("unsaved change: the slide is the deal as saved", !s1b.t.join("|").includes("Typed but not saved") && s1b.t.join("|").includes(LONG));
  ok("unsaved change: the toast says so", (await txt(p,"#toastRoot")).includes("from the deal as saved"), await txt(p,"#toastRoot"));
  ok("unsaved change: the form keeps what was typed", (await p.inputValue("#f_ceoSummary"))==="Typed but not saved.");
  await p.evaluate(()=>{ S.drawer.base=null; }); await closeDr(p);
  if(await p.$("#drawerRoot .drawer")){ await p.evaluate(()=>{ S.drawer=null; renderDrawer(); history.replaceState(null,"","#deals"); }); }

  // the read-only view (Corp Dev can open it too)
  await openDeal(p,"d1","view");
  ok("view: the read-only drawer has the button too", (await txt(p,'#drawerRoot .drawer-f [data-act="op-pptx"]'))==="Download one-pager (.pptx)" && !(await p.$("#dealForm")));
  await shot(p,"onepager-view-desk.png");
  await closeDr(p);

  // ---- 3. Long text and every field filled: one slide, clipped with "continued in the tracker"
  await openDeal(p,"d2","view");
  let s2=await download(p,'#drawerRoot [data-act="op-pptx"]',"onepager-summit.pptx"); T=s2.t.join("|");
  ok("long: one slide", s2.n===1);
  ok("long: the title keeps that the next step is overdue", s2.t[0]==="Project Summit: In diligence; reserve review with the actuaries, then a ful… overdue since 29 Nov", s2.t[0]);
  ok("long: summary and risks clipped, saying continued in the tracker", (T.match(/… \(continued in the tracker\)/g)||[]).length===2, T.slice(0,400));
  ok("long: the fact lines are shortened, the stage kept (and no lead)", s2.t.some(x=>/^External \| Tarrow Mutual.*… \| Acquisition \| Property.* \| Diligence, 40 days in stage$/.test(x) && x.length<=148) && !T.includes("Lead:") && s2.t.some(x=>x.startsWith("Ownership: Mutual") && x.length<=170), s2.t.slice(0,4));
  ok("long: overdue next step, the next key date and a late one", T.includes("Overdue: due 29 Nov") && T.includes("Management presentation, 11 Dec (in 10 days)") && T.includes("Late: Site visit, 26 Nov (5 days ago)"), T);
  ok("long: too many workstreams for a table, so one line", T.includes("Diligence: |3 of 14 done, 3 at risk, 2 blocked; 1 late"), T);
  ok("long: figures with commas and a negative net income", T.includes("Valuation ($M)|3,400") && T.includes("Net income ($M, LTM)|-5.0") && T.includes("P/E (derived)|n/d"), T);
  await closeDr(p);
  await openDeal(p,"d7","view");
  let s7=await download(p,'#drawerRoot [data-act="op-pptx"]',"onepager-atlas.pptx"); T=s7.t.join("|");
  ok("diligence table and long text: the summary is shorter, still continued in the tracker", s7.n===1 && T.includes("Diligence: 2 of 8 done, 2 at risk, 1 blocked") && (T.match(/continued in the tracker/g)||[]).length===2
    && s7.t.find(x=>x.startsWith("Point 1")).length<=370, T.slice(0,300));
  await closeDr(p);

  // ---- 4. Almost nothing filled, a closed deal, a dropped deal, a hostile codename
  await openDeal(p,"d3","view");
  let s3=await download(p,'#drawerRoot [data-act="op-pptx"]',"onepager-cedar.pptx"); T=s3.t.join("|");
  ok("empty: a plain title", s3.t[0]==="Project Cedar: At LOI; next step not set", s3.t[0]);
  ok("empty: one fact line, no empty labels", s3.t[1]==="External | LOI" && !T.includes("Ownership:") && !T.includes("Lead:"), s3.t.slice(0,3));
  ok("empty: n/d, no summary yet, none recorded, not set; no diligence or documents", hasAll(T,["Valuation ($M)|n/d","P/BV (derived)|n/d","No summary yet.","None recorded.","Next step|Not set"]).length===0 && !T.includes("Diligence") && !T.includes("Documents"), T);
  await closeDr(p);
  await p.evaluate(()=>window.__mock.otherSave("deals","d3",{ceoSummary:"Added by a colleague a moment ago."})); await p.waitForTimeout(300);
  await openDeal(p,"d3","view");
  let s3b=await download(p,'#drawerRoot [data-act="op-pptx"]',"onepager-cedar2.pptx");
  ok("someone else's save: the next one-pager carries it", s3b.t.join("|").includes("Summary for the CEO|Added by a colleague a moment ago."), s3b.t.join("|").slice(0,200));
  await closeDr(p);
  await openDeal(p,"d6","view");
  let s6=await download(p,'#drawerRoot [data-act="op-pptx"]',"onepager-ember.pptx"); T=s6.t.join("|");
  ok("dropped: title and outcome", s6.t[0]==="Project Ember: Dropped on 2 Oct (price / valuation)" && T.includes("Outcome|Dropped on 2 Oct: Price / valuation") && !T.includes("Next step"), T);
  await closeDr(p);
  await openDeal(p,"d5","view");
  let s5=await download(p,'#drawerRoot [data-act="op-pptx"]',"onepager-cove.pptx");
  ok("closed: title and outcome", s5.t[0]==="Project Cove: Closed on 1 Nov" && s5.t.join("|").includes("Outcome|Closed on 1 Nov"), s5.t[0]);
  await closeDr(p);
  await openDeal(p,"d4","view");
  let s4=await download(p,'#drawerRoot [data-act="op-pptx"]',"onepager-harbor.pptx");
  ok("hostile codename: a safe file name", s4.name==="Ascot-Project-Harbor-Q4-b-x-2026-12-01.pptx", s4.name);
  ok("hostile text: written as text on the slide, never run on the page", s4.t.join("|").includes('<img src=x onerror="window.__xss=1">Harbor & "Co"') && !(await p.evaluate(()=>window.__xss)));
  await closeDr(p);
  ok("still nothing written or sent", await writes(p)===0 && posts.length===0 && fnCalls.length===0 && stray.length===0, {posts, fnCalls, stray});
  await p.context().close();

  // ---- 5. The CEO: the button in the deal view; no call sheet anywhere
  p=await pg({ceo:true});
  await p.evaluate(()=>window.__mock.log.length=0);
  await openDeal(p,"d1");
  ok("CEO: the deal opens read only, with the button", !(await p.$("#dealForm")) && (await txt(p,'#drawerRoot [data-act="op-pptx"]'))==="Download one-pager (.pptx)");
  let sc=await download(p,'#drawerRoot [data-act="op-pptx"]',"onepager-ceo.pptx");
  ok("CEO: the same slide", sc.t.join("|")===s1.t.join("|"), sc.t.slice(0,3));
  await shot(p,"onepager-ceo-desk.png");
  await closeDr(p);
  ok("CEO: the CEO view has no call sheet or one-pager button of its own", !(await p.$('#view [data-act="cs-open"]')) && !(await p.$('#view [data-act="op-pptx"]')));
  await p.evaluate(()=>{ location.hash="#banker/b1"; }); await p.waitForTimeout(300);
  ok("CEO: a banker can't be opened, so no call sheet", !(await p.$("#drawerRoot .drawer")) && !(await p.$('[data-act="cs-open"]')));
  await p.evaluate(()=>csOpen("b1")); await p.waitForTimeout(100);
  ok("CEO: the call sheet refuses to open even when asked directly", !(await p.$("#csRoot .cs")));
  ok("CEO: nothing written", await writes(p)===0);
  await p.context().close();

  // ---- 6. Example data: refused, as the pipeline slide refuses it
  p=await pg({seed:[]});
  await openDeal(p,"xd1","view");
  ok("example data: the button shows on an example deal", !!(await p.$('#drawerRoot [data-act="op-pptx"]')));
  let dlEx=false; p.on("download",()=>{ dlEx=true; });
  await p.click('#drawerRoot [data-act="op-pptx"]'); await p.waitForTimeout(400);
  ok("example data: refused with the pipeline slide's words, nothing downloaded or loaded", (await txt(p,"#toastRoot"))==="Add your first deal before exporting. Example rows aren't exported." && !dlEx && p.libs===0, await txt(p,"#toastRoot"));
  await closeDr(p);
  ok("example data: no call sheet (a banker can't be opened)", !(await p.$('[data-act="cs-open"]')));
  await p.context().close();

  // ---- 7. The call sheet (Corp Dev)
  p=await pg({hash:"#bankers", init:()=>{ window.__prints=0; window.print=()=>{ window.__prints++; }; }});
  const ls1=await store(p);
  await p.evaluate(()=>window.__mock.log.length=0);
  await p.evaluate(()=>goRecord("banker","b1")); await p.waitForTimeout(300);
  ok("banker drawer: Call sheet in the footer", (await txt(p,'#drawerRoot .drawer-f [data-act="cs-open"][data-id="b1"]'))==="Call sheet");
  await p.click('#drawerRoot [data-act="cs-open"]'); await p.waitForTimeout(150);
  ok("opens as a dialog over the drawer, title focused", await p.isVisible("#csRoot .cs[role=dialog][aria-modal=true]") && await p.evaluate(()=>document.activeElement.id==="csTitle") && !!(await p.$("#drawerRoot .drawer")));
  ok("name, title and firm", (await txt(p,"#csTitle"))==="Jamie Example" && (await txt(p,".cs-hd p"))==="Managing director, Example Partners");
  const kv=await p.$$eval(".cs-kv dt",x=>x.map(e=>e.textContent+": "+e.nextElementSibling.textContent));
  ok("coverage, relationship, last contact and how long ago, and their own email and phone", JSON.stringify(kv)===JSON.stringify(["Coverage: Specialty P&C, MGAs","Relationship: Active","Last contact: 28 Oct (34 days ago)","Email: jamie@example.test","Phone: +1 555 0100"]), kv);
  ok("the tally", (await txt(p,".cs-tally"))==="Brought 4 deals; 3 reached LOI; 1 closed", await txt(p,".cs-tally"));
  const drows=await p.$$eval(".cs-t tbody tr",x=>x.map(r=>[...r.cells].map(c=>c.textContent.trim()).join(" / ")));
  ok("their deals, newest first: codename, stage, when added, where it stands", JSON.stringify(drows)===JSON.stringify(["Project Lumen / LOI / 12 Sept / Active","Project Summit / Diligence / 15 May / Active","Project Ember / Dead / 4 Feb / Dropped 2 Oct: Price / valuation","Project Cove / Closed / 27 Oct 2025 / Closed 1 Nov"]), drows);
  const nrows=await p.$$eval(".cs-n li",x=>x.map(e=>e.innerText.replace(/\s+/g," ").trim()));
  ok("the last five notes on them and their deals, with date and kind; no questions, alerts or other deals' notes", nrows.length===5 && nrows[0].startsWith("28 Nov · Call") && nrows[1].startsWith("26 Nov · Update on Project Lumen Bid letter drafted") && nrows[2].startsWith("21 Nov · Meeting") && nrows[4].startsWith("2 Oct · Call")
    && !nrows.join("|").includes("Oldest call") && !nrows.join("|").includes("CEO question") && !nrows.join("|").includes("opportunity alert") && !nrows.join("|").includes("Cedar note"), nrows);
  ok("other people's email and phone left out of notes", nrows[2]==="21 Nov · Meeting Breakfast. For the Lumen data room call Lee on [phone left out] or [email left out].", nrows[2]);
  ok("relationship context, others' contacts left out", (await txt(p,".cs-ctx"))==="Prefers early calls. Her assistant is [email left out], on [phone left out]. Ran the Cove sale for the seller.", await txt(p,".cs-ctx"));
  ok("no league line while the league table isn't loaded", !(await txt(p,"#csBody")).includes("League table"));
  ok("three blank talking points", (await p.$$(".cs-tp li")).length===3 && (await txt(p,".cs-tp"))==="");
  ok("Print, Copy as text and Close", JSON.stringify(await p.$$eval(".cs-bar button",x=>x.map(e=>e.textContent)))==='["Print","Copy as text","Close"]');
  await shot(p,"callsheet-desk.png");
  // the league table, once it's in memory
  const fn0=fnCalls.length;
  await p.evaluate(()=>{ S.league={id:"league:3",data:{since:"2024-01-01",deals:[
    {target:"Example Re",announced:"2025-06-01",advisors:[{name:"Example Partners LLC",type:"Financial advisor",side:"sell",client:"Example Re"},{name:"Sample & Co",type:"Financial advisor",side:"buy",client:"Buyer"}]},
    {target:"Example Mutual",announced:"2025-02-01",advisors:[{name:"Example Partners",type:"Financial advisor",side:"buy",client:"Buyer"}]}]}}; render(); });
  await p.waitForTimeout(100);
  ok("league line from memory: rank, deal count and the table's caveat", (await txt(p,"#csBody")).includes("League tableExample Partners: #1 of 2 banks, on 2 deals involving the companies we track since Jan 2024. Not a market-wide ranking: it covers those companies' deals only."), await txt(p,"#csBody"));
  ok("nothing requested for the league line", fnCalls.length===fn0 && stray.length===0, fnCalls);
  // copy as text
  await p.click('[data-act="cs-copy"]'); await p.waitForTimeout(150);
  const clipText=await p.evaluate(()=>navigator.clipboard.readText());
  ok("copy as text: the same lines, plain", clipText.startsWith("Call sheet: Jamie Example\nManaging director, Example Partners\nCoverage: Specialty P&C, MGAs\nRelationship: Active\nLast contact: 28 Oct (34 days ago)\nEmail: jamie@example.test\nPhone: +1 555 0100\n\nDeals in this tracker: Brought 4 deals; 3 reached LOI; 1 closed\n- Project Lumen: LOI; added 12 Sept; Active\n")
    && clipText.includes("\nLatest notes\n- 28 Nov, Call: Two MGA processes") && clipText.includes("- 26 Nov, Update on Project Lumen: Bid letter drafted") && clipText.includes("\nLeague table: Example Partners: #1 of 2 banks")
    && clipText.includes("\nRelationship context\nPrefers early calls.") && clipText.includes("\nTalking points\n1.\n2.\n3.\n") && clipText.endsWith("From the Corp Dev deal tracker as of 1 Dec 2026."), clipText);
  ok("copy as text: only the banker's own email and phone", !/pat@|lee@|0199|7946/.test(clipText) && clipText.includes("jamie@example.test"));
  ok("copy as text: said in a toast and to screen readers", (await txt(p,"#toastRoot"))==="Call sheet copied as text" && (await txt(p,"#csLive"))==="Call sheet copied as text");
  // print: only the sheet, one page
  await p.click('[data-act="cs-print"]');
  ok("Print opens the browser's print", await p.evaluate(()=>window.__prints)===1);
  await p.emulateMedia({media:"print"});
  ok("print: only the sheet (no header, tabs, page or drawer) and no buttons", await p.evaluate(()=>{ const vis=s=>{ const e=document.querySelector(s); return !!e && getComputedStyle(e).display!=="none" && e.getClientRects().length>0; };
    return vis("#csRoot .cs") && vis("#csBody") && !vis("header.top") && !vis("main") && !vis("#drawerRoot") && !vis(".cs-bar"); }));
  const pdf=await p.pdf({path:path.join(OUTDIR,"callsheet-print.pdf"), preferCSSPageSize:true, printBackground:true});
  fs.copyFileSync(path.join(OUTDIR,"callsheet-print.pdf"), path.join(SHOTS,"callsheet-print.pdf"));
  const pages=(pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g)||[]).length;
  ok("print: one page, portrait", pages===1 && /\/MediaBox\s*\[0 0 59\d(\.\d+)? 84\d(\.\d+)?\]/.test(pdf.toString("latin1")), {pages, box:(pdf.toString("latin1").match(/\/MediaBox\s*\[[^\]]*\]/)||[])[0]});
  await p.screenshot({path:path.join(OUTDIR,"callsheet-print-desk.png")}); fs.copyFileSync(path.join(OUTDIR,"callsheet-print-desk.png"), path.join(SHOTS,"callsheet-print-desk.png"));
  await p.emulateMedia({media:"screen"});
  // keyboard
  await p.focus('[data-act="cs-close"]'); await p.keyboard.press("Tab");
  ok("keyboard: Tab stays in the sheet", await p.evaluate(()=>document.activeElement.dataset.act==="cs-print"));
  await p.keyboard.press("Shift+Tab");
  ok("keyboard: Shift+Tab wraps back", await p.evaluate(()=>document.activeElement.dataset.act==="cs-close"));
  await p.keyboard.press("Control+k"); await p.waitForTimeout(100);
  ok("keyboard: quick find doesn't open under the sheet", !(await p.$("#qfRoot .qf")));
  await p.keyboard.press("Escape"); await p.waitForTimeout(100);
  ok("Escape closes the sheet only, focus back on Call sheet", !(await p.$("#csRoot .cs")) && !!(await p.$("#drawerRoot .drawer")) && await p.evaluate(()=>document.activeElement.dataset.act==="cs-open"));
  await p.click('#drawerRoot [data-act="cs-open"]'); await p.waitForTimeout(100);
  await p.click('#csRoot .cs-bar [data-act="cs-close"]'); await p.waitForTimeout(100);
  ok("Close closes it", !(await p.$("#csRoot .cs")) && !(await p.evaluate(()=>document.body.classList.contains("cs-on"))));
  // the follow-up date (the follow-ups feature), only when one is set
  const fuM=await p.evaluate(()=>{ const b=D().bankers.find(x=>x.id==="b1"), keep=[b.followUpDate,b.followUpNote];
    const none=csModel("b1").facts.map(f=>f[0]).join("|");
    b.followUpDate=iso(new Date(Date.now()+7*DAY_MS)); b.followUpNote="Lunch after their pitch; cc other@example.test";
    const M=csModel("b1"), row=M.facts.find(f=>f[0]==="Follow up on"), text=csText(M), order=M.facts.map(f=>f[0]).join("|");
    [b.followUpDate,b.followUpNote]=keep; return {none, order, row:row&&row[1], inText:text.includes("Follow up on: "+(row&&row[1]))}; });
  ok("call sheet: no follow-up line when none is set", fuM.none==="Coverage|Relationship|Last contact|Email|Phone", fuM.none);
  ok("call sheet: the follow-up date, how far away and what about, after Last contact, in the text too; other people's addresses left out", fuM.order==="Coverage|Relationship|Last contact|Follow up on|Email|Phone" && /\(in 7 days\): Lunch after their pitch; cc /.test(fuM.row) && !fuM.row.includes("other@example.test") && fuM.inText, fuM);
  // someone else's edits while it's open
  await p.click('#drawerRoot [data-act="cs-open"]'); await p.waitForTimeout(100);
  await p.evaluate(()=>{ window.__mock.otherSave("bankers","b1",{relationship:"Strong",lastContact:"2026-11-30"}); window.__mock.seed("notes","n10",{bankerId:"b1",kind:"Call",text:"Called back about the Q1 processes.",createdAt:Date.now(),authorId:"u2"}); window.__mock.ping("notes"); });
  await p.waitForTimeout(400);
  const kvNow=()=>p.$$eval(".cs-kv dt",x=>x.map(e=>e.textContent+": "+e.nextElementSibling.textContent).join("|")), firstNote=()=>p.$eval(".cs-n li",e=>e.innerText.replace(/\s+/g," ").trim());
  ok("live: someone else's change shows on the open sheet", (await kvNow()).includes("Relationship: Strong") && (await kvNow()).includes("Last contact: 30 Nov (yesterday)") && (await firstNote()).startsWith("1 Dec · Call Called back"), [await kvNow(), await firstNote()]);
  ok("live: still five notes", (await p.$$(".cs-n li")).length===5);
  ok("nothing written, stored or sent by the call sheet", await writes(p)===0 && posts.filter(x=>!x.includes("/functions/v1/league")).length===0 && fnCalls.length===fn0 && stray.length===0 && (await store(p))===ls1, {w:await writes(p), posts});
  await p.evaluate(()=>window.__mock.otherDelete("bankers","b1")); await p.waitForTimeout(400);
  ok("live: the banker deleted closes the sheet and says so", !(await p.$("#csRoot .cs")) && (await txt(p,"#toastRoot")).includes("call sheet closed"), await txt(p,"#toastRoot"));
  await p.context().close();

  // unsaved edits in the banker form; a banker with almost nothing filled
  p=await pg({hash:"#bankers"});
  await p.evaluate(()=>goRecord("banker","b1")); await p.waitForTimeout(300);
  await p.fill("#b_context","Typed, not saved.");
  await p.click('#drawerRoot [data-act="cs-open"]'); await p.waitForTimeout(100);
  ok("unsaved banker edits: the sheet says it shows the banker as saved", (await txt(p,".cs-note"))==="Shows the banker as saved: your unsaved changes aren't on it." && (await txt(p,".cs-ctx")).startsWith("Prefers early calls."));
  await p.keyboard.press("Escape"); await p.waitForTimeout(100);
  ok("unsaved banker edits: the form keeps them", (await p.inputValue("#b_context"))==="Typed, not saved.");
  await p.evaluate(()=>{ S.drawer=null; renderDrawer(); history.replaceState(null,"","#bankers"); });
  await p.evaluate(()=>goRecord("banker","b2")); await p.waitForTimeout(300);
  await p.click('#drawerRoot [data-act="cs-open"]'); await p.waitForTimeout(100);
  ok("empty banker: n/d, no deals, no notes, no context", (await txt(p,".cs-tally"))==="No deals linked in this tracker yet" && !(await p.$(".cs-t")) && (await txt(p,"#csBody")).includes("No notes yet.") && (await txt(p,"#csBody")).includes("None written yet.") && (await p.$$eval(".cs-kv dt",x=>x.map(e=>e.textContent+": "+e.nextElementSibling.textContent).join("|"))).includes("Last contact: n/d"));
  ok("empty banker: the firm alone under the name", (await txt(p,".cs-hd p"))==="Sample & Co");
  await p.evaluate(()=>signOut()); await p.waitForTimeout(300);
  ok("signing out closes the sheet", !(await p.$("#csRoot .cs")));
  await p.context().close();

  // ---- 8. Phones
  p=await pg({vp:{width:390,height:844}, hash:"#bankers"});
  await p.evaluate(()=>goRecord("banker","b1")); await p.waitForTimeout(300);
  await p.click('#drawerRoot [data-act="cs-open"]'); await p.waitForTimeout(150);
  ok("phone: the sheet fills the screen, no sideways scroll", await noScroll(p) && await p.evaluate(()=>{ const c=document.querySelector("#csRoot .cs"), b=document.getElementById("csBody"); return c.getBoundingClientRect().width<=390 && b.scrollWidth<=b.clientWidth; }));
  await shot(p,"callsheet-phone.png");
  await p.evaluate(()=>{ document.getElementById("csBody").scrollTop=10000; }); await shot(p,"callsheet-phone-end.png");
  await p.keyboard.press("Escape"); await p.waitForTimeout(100);
  await p.evaluate(()=>{ S.drawer=null; renderDrawer(); history.replaceState(null,"","#deals"); });
  await openDeal(p,"d2","view");
  ok("phone: deal view with the one-pager button, no sideways scroll", await noScroll(p) && await p.isVisible('#drawerRoot [data-act="op-pptx"]') && await p.evaluate(()=>{ const d=document.querySelector("#drawerRoot .drawer"); return d.scrollWidth<=d.clientWidth; }));
  await p.evaluate(()=>document.querySelector("#drawerRoot .drawer-f").scrollIntoView()); await shot(p,"onepager-view-phone.png");
  await closeDr(p);
  await openDeal(p,"d2");
  ok("phone: deal editor footer, no sideways scroll", await noScroll(p) && await p.isVisible('#drawerRoot .drawer-f [data-act="op-pptx"]'));
  await shot(p,"onepager-editor-phone.png");
  await p.context().close();

  ok("no page errors", errs.length===0, errs);
  console.log(`${pass} passed, ${fail} failed`); await b.close(); process.exit(fail?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
