// Paste a deal: the new deal form filled from a pasted "Field / Entry" block. Row shapes (tab, colon, Markdown table,
// two spaces, mixed), label matching, numbers, "no value" wording, choices (matched, unmatched, suggested, clicked),
// dates, long text and list lines, the split codename, remarks and Key stats, unrecognised rows, hostile text, a
// second paste, nothing requested, stored or logged, Corp Dev only, example data, the save and the alert prompt,
// desktop and phone. Every deal, company, person and figure here is made up.
const OUTDIR=require("path").join(__dirname,"../out"); require("fs").mkdirSync(OUTDIR,{recursive:true});
const { chromium } = require("playwright"); const fs=require("fs"), path=require("path");
const WEB=path.join(__dirname,"../../web"); const MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8"); const BASE="http://localhost:8123/";
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };

const EXAMPLE=fs.readFileSync(path.join(__dirname,"../fixtures/paste-deal.txt"),"utf8");   // the brief's made-up example
const MARKS=["Northwind","Harbour","Example Capital Partners","410.2","Reserve adequacy"];   // pasted text that must not leave the form
const now=Date.now();
const SEED=[
  ["deals","dX",{codename:"Project Wren",target:"Wren Mutual (made up)",stage:"LOI",ev:40,updatedAt:now}],
  ["bankers","bJ",{name:"Jamie Example",firm:"Example Advisory LLC",relationship:"Active"}],
];
const HOSTILE=`<img src=x onerror="window.__xss=1">`;

(async()=>{
  const b=await chromium.launch(); const errs=[], stray=[], reqs=[], logs=[];
  async function pg(opts={}){
    const ctx=await b.newContext({viewport:opts.vp||{width:1440,height:900}});
    const p=await ctx.newPage(); p.on("pageerror",e=>errs.push(String(e)));
    p.on("console",m=>logs.push(m.text()));
    await ctx.route("**/*",r=>{ const u=r.request().url(); reqs.push(u+" "+(r.request().postData()||""));
      if(u.includes("/functions/v1/")) return r.fulfill({status:404,contentType:"application/json",body:'{"code":"NOT_FOUND"}'});
      if(/supabase\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:MOCK});
      if(/config\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:'window.DEALDESK_CONFIG={supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k"};'});
      // every field, the deal lead included: served with SHOW_DEAL_LEAD on, except opts.published (the page as it is; section 0)
      if(u.startsWith(BASE)){ const page=fs.readFileSync(WEB+"/index.html","utf8"); return r.fulfill({contentType:"text/html",body:opts.published?page:page.replace("let SHOW_DEAL_LEAD=false;","let SHOW_DEAL_LEAD=true;")}); }
      stray.push(u); return r.fulfill({status:404,body:""}); });
    await p.addInitScript(s=>{ window.__seed=s; },opts.seed||SEED);
    await p.goto(BASE+(opts.hash||"#deals")); await p.waitForTimeout(500);
    if(opts.ceo) await p.evaluate(()=>{ S.session.role="ceo"; render(); });
    return p; }
  const txt=(p,sel)=>p.textContent(sel).then(t=>(t||"").replace(/\s+/g," ").trim()).catch(()=>"");
  const v=(p,id)=>p.inputValue("#"+id);
  const openNew=async p=>{ await p.click('button[data-act="new-deal"]'); await p.waitForSelector("#dealForm"); await p.waitForTimeout(100); };
  const paste=async(p,text)=>{ if(!(await p.$("#pd_text"))) await p.click("#pdOpen"); await p.fill("#pd_text",text); await p.click('button[data-act="pd-fill"]'); await p.waitForTimeout(150); };
  const count=async(p,id)=>{ const h=await txt(p,`#${id} h4`); const m=h.match(/\((\d+)\)$/); return m?+m[1]:0; };
  const noScroll=p=>p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth && [...document.querySelectorAll("#drawerRoot .drawer-b")].every(x=>x.scrollWidth<=x.clientWidth+1));
  const shot=async(p,name,sel)=>{ if(sel) await p.evaluate(s=>document.querySelector(s)?.scrollIntoView({block:"start"}),sel); await p.waitForTimeout(120); await p.screenshot({path:OUTDIR+"/"+name}); };

  // ---- 0. The page as published (SHOW_DEAL_LEAD off): the example's "Deal lead" row is stored without a word
  let p=await pg({published:true});
  await openNew(p); await paste(p,EXAMPLE);
  const head0=await txt(p,"#pdReport .pdtop p"), rem0=await p.$$eval("#pdRem .pditem",x=>x.map(e=>e.textContent.replace(/\s+/g," ").trim()));
  ok("published: the lead is stored in the hidden field, its bracketed note dropped", (await v(p,"f_lead"))==="Corp Dev 1" && await p.evaluate(()=>document.getElementById("f_lead").closest("label").hidden===true));
  ok("published: Filled 21 fields (the hidden lead not counted), 21 shaded where a reader can see them", head0.startsWith("Filled 21 fields.") && (await p.$$eval("#dealForm .pdf",x=>x.filter(e=>!e.closest("[hidden]")).length))===21, head0);
  ok("published: needs your choice (5), remarks not placed (10), none about the lead", await count(p,"pdNeed")===5 && await count(p,"pdRem")===10 && !rem0.some(r=>/^Deal lead|Corp Dev 1|\(confirm\)/.test(r)) && !/lead/i.test(await txt(p,"#pdReport")), rem0);
  await p.evaluate(()=>{ const s=document.getElementById("f_stage"); s.value="Screening"; s.dispatchEvent(new Event("change",{bubbles:true})); });
  await p.click('.drawer-f button[data-act="save-deal"]'); await p.waitForTimeout(300);
  ok("published: the new deal is saved with the pasted lead", await p.evaluate(()=>Object.values(window.__mock.store.deals).some(r=>r.doc.codename==="Lumen" && r.doc.lead==="Corp Dev 1")));
  await p.context().close();

  // ---- 1. Where the control is
  p=await pg();
  await openNew(p);
  ok("new deal: Paste a deal at the top of the form", (await txt(p,"#pdOpen"))==="Paste a deal" && await p.evaluate(()=>document.querySelector("#dealForm").firstElementChild.id==="pdWrap"));
  ok("new deal: no paste box until opened; the codename has the focus", !(await p.$("#pd_text")) && await p.evaluate(()=>document.activeElement.id==="f_codename"));
  await p.click("#pdOpen");
  ok("open: a box with Fill in the form and Cancel, focused", await p.evaluate(()=>document.activeElement.id==="pd_text") && (await txt(p,'button[data-act="pd-fill"]'))==="Fill in the form" && (await txt(p,'button[data-act="pd-cancel"]'))==="Cancel" && (await p.getAttribute("#pdOpen","aria-expanded"))==="true");
  await p.fill("#pd_text","Codename\tShould not stay");
  await shot(p,"pastedeal-box-desk.png");
  await p.click('button[data-act="pd-cancel"]');
  ok("Cancel: the box and its text are gone, the form untouched", !(await p.$("#pd_text")) && (await v(p,"f_codename"))==="" && (await p.getAttribute("#pdOpen","aria-expanded"))==="false");
  await p.click("#pdOpen");
  ok("reopened: the box starts empty", (await v(p,"pd_text"))==="");
  await p.click('button[data-act="pd-fill"]'); await p.waitForTimeout(100);
  ok("Fill with nothing pasted: says so, fills nothing", (await txt(p,"#toastRoot")).includes("Paste the deal into the box first") && !(await p.$("#pdReport .pdrep")));
  await p.keyboard.press("Escape"); await p.waitForTimeout(100);
  await p.evaluate(()=>goRecord("deal","dX","edit")); await p.waitForSelector("#dealForm");
  ok("an existing deal's editor has no paste control", !(await p.$("#pdWrap")) && !(await p.$("#pdOpen")));
  await p.keyboard.press("Escape"); await p.waitForTimeout(100);

  // ---- 2. Labels, rows and values, against the form's own fields
  await openNew(p);
  const find=labels=>p.evaluate(ls=>{ const F=pdFields(); return ls.map(l=>(F.find(l)||{}).key||null); },labels);
  const L=await find(["Valuation ($M, 100%)","Equity ($M, book value)","Add or acquire","NDA date","Target GWP ($M)","Net income ($M, LTM)","Combined ratio (%)","Stake (%)","Sector / line","Due date","Key risks and open diligence items","CEO summary","Bid deadline","Deal lead","Deal team","Website","Vision 2030 type","Sell-side advisor","Why it was dropped","Date closed or dropped","Outcome note","Bankers on this deal","Profile","Other docs","IOI date","LOI date","Business","Opportunity","Process","Origin","Priority","Stage","HQ","Ownership","Key stats","Codename","Target","Deal type"]);
  ok("labels: every form field by its form label, ignoring units and brackets", JSON.stringify(L)===JSON.stringify(["ev","equity","track","ndaDate","gwp","netIncome","cor","stake","sector","nextStepDate","keyRisks","ceoSummary","bidDeadline","lead","teamIds","website","vision2030","sellsideAdvisor","deadReason","outcomeDate","outcomeNote","bankerIds","profile","links","ioiDate","loiDate","business","opportunity","process","origin","priority","stage","hq","ownership","keyStats","codename","target","type"]), L);
  const L2=await find(["valuation","VALUATION $M","Net income LTM","EV","Book value","Headquarters","COR","GWP","Next step date","Internal / External","Reason dropped","Project name","Shareholders' equity","Company","Board sponsor","Field"]);
  ok("labels: case, units, the form's other names and the alternatives; unknown labels match nothing", JSON.stringify(L2)===JSON.stringify(["ev","ev","netIncome","ev","equity","hq","cor","gwp","nextStepDate","track","deadReason","codename","equity","target",null,null]), L2);
  const parse=text=>p.evaluate(t=>{ const F=pdFields(); const r=pdParse(t,F.find,F.headings); return {rows:r.rows.map(x=>[x.field.key,x.entry]), unknown:r.unknown}; },text);
  const want=[["codename","Lumen"],["target","Northwind Mutual"],["gwp","410.2"],["stage","LOI"]];
  for(const [name,text] of [
    ["tab rows","Field\tEntry\nCodename\tLumen\nTarget\tNorthwind Mutual\nTarget GWP ($M)\t410.2\nStage\tLOI"],
    ["colon rows","Codename: Lumen\nTarget: Northwind Mutual\nTarget GWP ($M): 410.2\nStage: LOI"],
    ["a Markdown table","| Field | Entry |\n| --- | --- |\n| Codename | Lumen |\n| Target | Northwind Mutual |\n| Target GWP ($M) | 410.2 |\n| Stage | LOI |"],
    ["two or more spaces","Codename   Lumen\nTarget  Northwind Mutual\nTarget GWP ($M)    410.2\nStage  LOI"],
    ["mixed, with headings and blank lines","Basics\nCodename\tLumen\n\nTarget: Northwind Mutual\nEconomics\n| Target GWP ($M) | 410.2 |\n\nStage   LOI\n"]]){
    const r=await parse(text);
    ok("rows: "+name, JSON.stringify(r.rows)===JSON.stringify(want) && r.unknown.length===0, r); }
  const ex=await parse(EXAMPLE);
  ok("the example: header rows, section headings and blank lines skipped, nothing unrecognised", ex.unknown.length===0 && ex.rows.length===32, ex.unknown.concat([ex.rows.length]));
  const exr=Object.fromEntries(ex.rows);
  ok("long text: Key risks runs on to the next label, one list line per line", exr.keyRisks==="Reserve adequacy for recent accident years\nCombined ratio trend; rate filings still negative\nRetention of key leaders", exr.keyRisks);
  ok("long text: CEO summary, Business, Opportunity and Next step stop at the next label or heading", exr.ceoSummary==="Lumen is a made-up specialty casualty carrier being sold as non-core. Two or three sentences." && exr.business==="One or two sentences on the company, its products and key markets." && exr.opportunity==="One or two sentences on rationale or timing." && exr.nextStep==="decide on signing the NDA to receive the information memorandum.", exr);
  const ml=await parse("CEO summary: First line of the summary.\nSecond line, with a Note: inside.\n\nA second paragraph.\nKey risks: - one\n- two\nUnlabelled stray line\nNext step: call the banker\nand agree a date\nStage: LOI");
  const mlr=Object.fromEntries(ml.rows);
  ok("long text: runs on over lines (an unknown label inside stays text), paragraphs kept, list lines kept; Next step joined into one line", mlr.ceoSummary==="First line of the summary.\nSecond line, with a Note: inside.\n\nA second paragraph." && mlr.keyRisks==="- one\n- two\nUnlabelled stray line" && mlr.nextStep==="call the banker and agree a date" && mlr.stage==="LOI", ml);
  const un=await parse("Codename: Lumen\nBoard sponsor: Example Person\nA line on its own\nTarget  Northwind");
  ok("rows that match no field are kept in full; a line after a short field isn't run on", JSON.stringify(un.unknown)===JSON.stringify(["Board sponsor: Example Person","A line on its own"]) && un.rows.length===2, un);
  ok("a web address isn't read as a label", (await parse("https://northwind.example.test/x")).unknown[0]==="https://northwind.example.test/x");

  const conv=(key,entry)=>p.evaluate(([k,e])=>{ const f=pdFields().list.find(x=>x.key===k); const c=pdConvert(f,e); return {v:c.value===undefined?null:c.value, need:c.need||null, rest:c.rest||null, rem:c.remarks.map(r=>r.why+":"+r.text)}; },[key,entry]);
  for(const [k,e,want,why] of [
    ["gwp","410.2","410.2"],["gwp","$1,250.5M","1250.5"],["netIncome","(12.4)","-12.4"],["netIncome","-3.5","-3.5"],["ev","1.2bn","1200"],["ev","$0.85 billion","850"],
    ["ev","750k","0.75"],["equity","280 (GAAP, 9/30/26, per teaser)","280","rest:(GAAP, 9/30/26, per teaser)"],["gwp","410.2 (2025 statutory DPW; teaser shows 425 consolidated)","410.2","rest:(2025 statutory DPW; teaser shows 425 consolidated)"],
    ["netIncome","(12.4) (statutory, LTM)","-12.4","rest:(statutory, LTM)"],["cor","97.4%","97.4"],["cor","97.4 (statutory, LTM)","97.4","rest:(statutory, LTM)"],["stake","100","100"],
    ["ev","1.0x equity",null,"unit:1.0x equity"],["ev","12%",null,"unit:12%"],["cor","$97M",null,"unit:$97M"],["stake","150",null,"range:150"],["gwp","about Q3 numbers",null,"nonum:about Q3 numbers"],
    ["gwp","Nonetheless 5","5","rest:Nonetheless"]]){
    const r=await conv(k,e); ok(`number: ${k} "${e}"`, r.v===want && (why?r.rem.join("|")===why:r.rem.length===0), r); }
  for(const w of ["Leave blank","leave blank; no price guidance yet","n/d","N/A","Not in the materials; the teaser gives no timetable.","Not signed as far as the materials show","Your call","TBC","tbd","None","-","—"]){
    const r=await conv("ev",w), t=await conv("ndaDate",w), s=await conv("hq",w);
    ok(`no value: "${w}" leaves number, date and text fields empty and is kept as a remark`, r.v===null && t.v===null && s.v===null && r.rem[0]==="none:"+w && t.rem[0]==="none:"+w, [r,t,s]); }
  for(const [e,want,why] of [["15 Jan 2027","2027-01-15"],["2027-01-15","2027-01-15"],["1/15/2027","2027-01-15"],["Jan 15, 2027","2027-01-15"],["January 15 2027","2027-01-15"],
    ["15/01/2027","2027-01-15"],["5 Nov 2026","2026-11-05"],["3/3/2027","2027-03-03"],["15 Jan 2027 (per the teaser)","2027-01-15","rest:(per the teaser)"],
    ["03/04/2027",null,"ambiguous:03/04/2027"],["31 Feb 2027",null,"baddate:31 Feb 2027"],["15 Jan",null,"nodate:15 Jan"],["week of 15 Jan 2027",null,"nodate:week of 15 Jan 2027"]]){
    const r=await conv("bidDeadline",e); ok(`date: "${e}"`, r.v===want && (why?r.rem.join("|")===why:r.rem.length===0), r); }
  for(const [k,e,want,rest,sug] of [
    ["type","Acquisition, 100%","Acquisition","100%"],["type","acquisition","Acquisition"],["type","MGA/program carrier","MGA / program","carrier"],["track","Acquire","Acquire"],["track","add","Add"],["track","External","Acquire"],["track","internal","Add"],["track","INTERNAL (program carrier)","Add","(program carrier)"],
    ["stage","LOI submitted","LOI","submitted"],["stage","NDA signed","NDA signed"],["priority","High","High"],["origin","Inbound (via the CEO)","Inbound","(via the CEO)"],
    ["process","Bank-led auction, two rounds","Bank-led auction","two rounds"],["vision2030","TBC","TBC"],["deadReason","Price / valuation","Price / valuation"],
    ["stage","Preliminary analysis, pre-NDA",null,null,"Screening"],["process","Banker-run sale of 100%; competitive",null,null,"Bank-led auction"],["origin","Banker teaser, sell-side process (December 2026)",null,null,"Banker-led"],
    ["origin","banker-run auction",null,null,""],["vision2030","Your call; the thesis is scale in specialty casualty",null,null,""],["priority","Your call",null,null,""],["stage","Something else entirely",null,null,""],
    ["type","Purchase of 100%",null,null,"Acquisition"]]){
    const r=await conv(k,e);
    ok(`choice: ${k} "${e}" ${want?"selects "+want:sug?"needs a choice, suggests "+sug:"needs a choice, no suggestion"}`, r.v===want && r.rest===(rest||null) && (want ? !r.need : r.need && r.need.wording===e && r.need.suggested===sug), r); }
  for(const [k,e,want,why] of [["codename","Lumen (banker name: Project Harbour)","Lumen","note:(banker name: Project Harbour)"],["target","Northwind Mutual Insurance Company (Northwind Holdings, Inc.)","Northwind Mutual Insurance Company (Northwind Holdings, Inc.)"],
    ["lead","Corp Dev 1 (confirm)","Corp Dev 1","note:(confirm)"],["lead","corpdev1","Corp Dev 1"],["website","northwind.example.test","https://northwind.example.test/"],
    ["website","https://northwind.example.test/about (corporate site)","https://northwind.example.test/about","rest:(corporate site)"],["website","javascript:alert(1)",null,"website:javascript:alert(1)"],
    ["business","x".repeat(650),"x".repeat(600),"cut:"+"x".repeat(50)],["hq","Columbus,   OH","Columbus, OH"],["target",HOSTILE,HOSTILE]]){
    const r=await conv(k,e); ok(`text: ${k} "${e.slice(0,40)}"`, r.v===want && (why?r.rem.join("|")===why:r.rem.length===0), r); }
  const tm=await conv("teamIds","Corp Dev 1, Corp Dev 2 and A. Nobody"), bk=await conv("bankerIds","Jamie Example; Pat Unknown"), lk=await conv("profile","https://example.sharepoint.com/p.pptx notalink");
  ok("staffing and links: team by name, bankers from the CRM, links as links; the rest kept", JSON.stringify(tm.v)==='["u2","u1"]' && tm.rem[0]==="noteam:A. Nobody" && JSON.stringify(bk.v)==='["bJ"]' && bk.rem[0]==="nobanker:Pat Unknown" && lk.v[0].url==="https://example.sharepoint.com/p.pptx" && lk.v[0].type==="profile" && lk.rem[0]==="rest:notalink", [tm,bk,lk]);
  await p.keyboard.press("Escape"); await p.waitForTimeout(100);

  // ---- 3. The example, filled through the page
  const reqs0=reqs.length, log0=await p.evaluate(()=>window.__mock.log.length);
  await openNew(p);
  await paste(p,EXAMPLE);
  ok("filled: the box and the pasted text are gone", !(await p.$("#pd_text")) && (await p.getAttribute("#pdOpen","aria-expanded"))==="false");
  const F=await p.evaluate(()=>dealFormValues());
  const expect={codename:"Lumen",target:"Northwind Mutual Insurance Company (Northwind Holdings, Inc.)",type:"Acquisition",sector:"Specialty casualty carrier with a programs platform",ownership:"Example Capital Partners (since March 2025)",
    hq:"Columbus, OH",website:"https://northwind.example.test/",keyStats:"2025 DPW $410.2M; NPW $301.5M; combined ratio 97.4%; A- (AM Best); about 300 employees",vision2030:"",sellsideAdvisor:"Example Advisory LLC",
    stage:"Screening",priority:"Medium",origin:"Banker-led",lead:"Corp Dev 1",ev:"",gwp:410.2,equity:280,netIncome:-12.4,cor:97.4,stake:100,nextStep:"decide on signing the NDA to receive the information memorandum.",nextStepDate:"",
    ceoSummary:"Lumen is a made-up specialty casualty carrier being sold as non-core. Two or three sentences.",keyRisks:"Reserve adequacy for recent accident years\nCombined ratio trend; rate filings still negative\nRetention of key leaders",
    business:"One or two sentences on the company, its products and key markets.",opportunity:"One or two sentences on rationale or timing.",process:"",ndaDate:"",ioiDate:"",loiDate:"",bidDeadline:"2027-01-15"};
  const diff=Object.keys(expect).filter(k=>JSON.stringify(F[k])!==JSON.stringify(expect[k]));
  ok("the example: every field as the brief describes (choices that don't match keep their defaults)", diff.length===0, diff.map(k=>[k,F[k]]));
  ok("track: Acquire, as pasted", (await v(p,"f_track"))==="Acquire");
  ok("the multiples line updates as if typed", (await txt(p,"#f_multiples")).startsWith("P/BV n/d"));
  const head=await txt(p,"#pdReport .pdtop p");
  ok("report: Filled 22 fields", head.startsWith("Filled 22 fields.") && head.includes("nothing is saved until then"), head);
  ok("report: 22 fields marked", (await p.$$eval("#dealForm .pdf",x=>x.length))===22);
  ok("report: needs your choice (5), remarks not placed (11), nothing unrecognised", await count(p,"pdNeed")===5 && await count(p,"pdRem")===11 && !(await p.$("#pdUnk")), [await count(p,"pdNeed"),await count(p,"pdRem")]);
  const need=await p.$$eval("#pdNeed .pditem",x=>x.map(e=>e.textContent.replace(/\s+/g," ").trim()));
  ok("needs your choice: each with the pasted wording, every choice as a button and a link to the field", need[0].startsWith("V2030 category: the paste says “Your call; the thesis is scale in specialty casualty”") && need[0].includes("Quick hitPremium FranchiseCareful considerationWhite ElephantTBCNA") && need[0].includes("Go to V2030 category"), need);
  const sug=await p.$$eval('#pdNeed button.sug[data-act="pd-pick"]',x=>x.map(e=>e.dataset.v+"|"+e.textContent));
  ok("suggested: Screening for the stage, Banker-led for the origin, Bank-led auction for the process; none for vision or priority", JSON.stringify(sug)===JSON.stringify(["Screening|Screening (suggested)","Banker-led|Banker-led (suggested)","Bank-led auction|Bank-led auction (suggested)"]), sug);
  ok("a suggestion isn't applied until clicked", (await v(p,"f_process"))==="");
  const rem=await p.$$eval("#pdRem .pditem",x=>x.map(e=>e.textContent.replace(/\s+/g," ").trim()));
  ok("remarks: the bracketed codename note, labelled", rem[0].startsWith("Codename Taken off the codename.") && rem[0].endsWith("(banker name: Project Harbour)"), rem[0]);
  ok("remarks: every leftover and no-value entry, labelled with its field", ["Deal lead","Valuation","Target GWP","Equity","Net income","Combined ratio","Due date","NDA date","IOI date","LOI date"].every(l=>rem.some(r=>r.startsWith(l+" "))) && rem.some(r=>r.includes("Leave blank; no price guidance yet. For reference, 1.0x equity is about 280")) && rem.some(r=>r.includes("The field took 410.2; this is the rest of the entry.(2025 statutory DPW; teaser shows 425 consolidated)")), rem);
  ok("remarks: Add to Key stats only for the economics", (await p.$$eval('#pdRem button[data-act="pd-ks"]',x=>x.length))===5 && (await p.$$eval("#pdRem .pditem",x=>x.filter(e=>/^(Codename|Due date|NDA date)/.test(e.textContent.trim())).every(e=>!e.querySelector("button")))));
  ok("nothing requested or written while reading and filling", reqs.length===reqs0 && (await p.evaluate(()=>window.__mock.log.length))===log0);
  await shot(p,"pastedeal-filled-desk.png");
  await shot(p,"pastedeal-need-desk.png","#pdNeed");
  await shot(p,"pastedeal-remarks-desk.png","#pdRem");
  // clicking choices
  await p.click('#pdNeed button[data-act="pd-pick"][data-v="Bank-led auction"]'); await p.waitForTimeout(80);
  ok("clicking the suggested process applies it", (await v(p,"f_process"))==="Bank-led auction" && await count(p,"pdNeed")===4 && (await txt(p,"#pdReport .pdtop p")).includes("You chose 1 more."));
  await p.click('#pdNeed button[data-act="pd-pick"][data-v="Inbound"]'); await p.waitForTimeout(80);
  ok("clicking another choice applies that one, not the suggestion", (await v(p,"f_origin"))==="Inbound" && await count(p,"pdNeed")===3);
  await p.click('#pdNeed .pditem:has-text("Stage") a[data-act="pd-goto"]'); await p.waitForTimeout(80);
  ok("Go to the field focuses it", await p.evaluate(()=>document.activeElement.id==="f_stage"));
  await p.click('#pdNeed button[data-act="pd-pick"][data-v="Screening"]'); await p.waitForTimeout(80);
  ok("choices clicked are the reader's own: Stage is now theirs", await p.evaluate(()=>S.drawer.pd.touched.has("stage")));
  // Key stats
  await p.click('#pdRem .pditem:has-text("Target GWP") button[data-act="pd-ks"]'); await p.waitForTimeout(80);
  ok("Add to Key stats: the remark goes into Key stats with its label, and says so", (await v(p,"f_keyStats")).endsWith("about 300 employees; Target GWP: 410.2 (2025 statutory DPW; teaser shows 425 consolidated)") && (await txt(p,'#pdRem .pditem:has-text("Target GWP")')).includes("Added to Key stats"), await v(p,"f_keyStats"));
  // editing a field removes its mark
  await p.fill("#f_target","Northwind Mutual Insurance Company");
  ok("editing a filled field removes its mark", !(await p.$eval("#f_target",e=>e.closest(".f").classList.contains("pdf"))) && (await p.$eval("#f_sector",e=>e.closest(".f").classList.contains("pdf"))));
  // ---- 4. A second paste
  const SECOND="Codename: Lumen\nTarget: A different made-up target\nSector / line: Specialty casualty and programs\nPriority: Your call\nBoard sponsor: Example Person\nData room opens the week after next";
  await p.click("#pdOpen"); await p.fill("#pd_text",SECOND); await p.click('button[data-act="pd-fill"]'); await p.waitForTimeout(100);
  ok("second paste: asks first, changes nothing yet", (await txt(p,"#pdAsk")).startsWith("Replace what the last paste filled with this one?") && (await txt(p,"#pdAsk")).includes("fields you've changed yourself stay as you left them") && (await v(p,"f_sector"))===expect.sector);
  await p.click('button[data-act="pd-fill-no"]'); await p.waitForTimeout(60);
  ok("second paste: Cancel leaves the form, keeps the box", !(await txt(p,"#pdAsk")) && (await v(p,"pd_text"))===SECOND && (await v(p,"f_sector"))===expect.sector);
  await p.click('button[data-act="pd-fill"]'); await p.click('button[data-act="pd-fill-yes"]'); await p.waitForTimeout(150);
  ok("second paste: replaces what the reader hasn't edited, keeps what they have", (await v(p,"f_sector"))==="Specialty casualty and programs" && (await v(p,"f_target"))==="Northwind Mutual Insurance Company" && (await v(p,"f_stage"))==="Screening" && (await v(p,"f_gwp"))==="410.2" && (await v(p,"f_keyStats")).includes("Target GWP: 410.2"));
  ok("second paste: the reader's kept field is listed with what the paste said", (await txt(p,'#pdRem .pditem:has-text("Target")')).includes("your entry was kept. The paste says:A different made-up target"), await txt(p,"#pdRem"));
  const unk=await p.$$eval("#pdUnk .pditem",x=>x.map(e=>e.textContent));
  ok("not recognised (2): shown in full", await count(p,"pdUnk")===2 && JSON.stringify(unk)===JSON.stringify(["Board sponsor: Example Person","Data room opens the week after next"]), unk);
  ok("second paste: Filled 2 fields, Priority needs a choice", (await txt(p,"#pdReport .pdtop p")).startsWith("Filled 2 fields.") && await count(p,"pdNeed")===1, await txt(p,"#pdReport .pdtop p"));
  await shot(p,"pastedeal-lists-desk.png","#pdReport");
  // nothing stored or logged
  const stored=await p.evaluate(()=>{ const all=[]; for(const s of [localStorage,sessionStorage]) for(let i=0;i<s.length;i++){ const k=s.key(i); all.push(k+"="+s.getItem(k)); } return all.join("\n")+document.cookie; });
  ok("nothing pasted in browser storage or cookies", !MARKS.concat(["Board sponsor"]).some(m=>stored.includes(m)), stored.slice(0,200));
  ok("nothing pasted in the console", !logs.some(l=>MARKS.some(m=>l.includes(m))), logs.filter(l=>MARKS.some(m=>l.includes(m))));
  ok("nothing pasted in any request", !reqs.some(r=>MARKS.concat(["Board sponsor"]).some(m=>r.includes(m))));
  // ---- 5. Saving
  const shown=await p.evaluate(()=>dealFormValues());
  await p.click('.drawer-f button[data-act="save-deal"]'); await p.waitForTimeout(300);
  const id=await p.evaluate(()=>(S.deals.find(d=>d.codename==="Lumen")||{}).id);
  const saved=await p.evaluate(id=>window.__mock.doc("deals",id),id);
  const sdiff=Object.keys(shown).filter(k=>JSON.stringify(saved[k])!==JSON.stringify(shown[k]));
  ok("saved: the deal is exactly what the form showed", !!saved && sdiff.length===0 && saved.createdBy==="u1", sdiff.map(k=>[k,saved[k],shown[k]]));
  ok("saved: the alert prompt appears as for a typed deal", (await txt(p,"#alertPrompt")).startsWith("Send a new opportunity alert?"));
  ok("saved: the change history has the new deal", await p.evaluate(id=>Object.values(window.__mock.store.history).some(h=>h.record_id===id && h.op==="insert"),id));
  ok("closing: the paste state goes with the drawer", await p.evaluate(()=>!S.drawer || !S.drawer.pd));
  await p.click('#drawerRoot .drawer-f button[data-act="close"]'); await p.waitForTimeout(100);
  await openNew(p);
  ok("next new deal: no report or marks left over", !(await p.$("#pdReport .pdrep")) && (await p.$$("#dealForm .pdf")).length===0);
  await p.keyboard.press("Escape"); await p.waitForTimeout(100);

  // ---- 6. Every field the form has, and the reader's own typing before a paste
  await openNew(p);
  await p.fill("#f_hq","Typed before pasting");
  const FULL=["Codename: Project Kestrel","Target: Kestrel Specialty Insurance Company","Deal type: MGA / program","Add or acquire: Add","Sector / line: Program business","Ownership: Founder owned",
    "HQ: Hartford, CT","Website: https://kestrel.example.test/","Key stats: $95M GWP; $14M EBITDA","Vision 2030 type: Quick hit","Sell-side advisor: Example Advisory LLC","Stage: Dead","Priority: Low","Origin: Inbound",
    "Deal lead: Corp Dev 2","Deal team: Corp Dev 1, Corp Dev 2","Valuation: $1.1bn","Target GWP: 95","Equity: 60","Net income: 9.5","Combined ratio: 92.1%","Stake: 40",
    "Next step: Send the decline letter","Due date: 2027-02-01","Date closed or dropped: 20 Jan 2027","Why it was dropped: Price / valuation","Outcome note: Seller wanted more than the book supports","Look again on: 1 Jul 2027","Why look again: Seller may lower the price",
    "CEO summary: Made-up program carrier.","Key risks and open diligence items: Program concentration","Business: Made-up program business.","Opportunity: Made-up rationale.","Process: Bilateral",
    "NDA date: 5 Nov 2026","IOI date: Nov 20, 2026","LOI date: 12/19/2026","Bid deadline: 2027-01-15","Exclusivity ends: 2027-02-15","Signing target: 1 Mar 2027","Regulatory approval: 2027-05-03","Closing target: Jun 30, 2027","Bankers on this deal: Jamie Example","Introduced by: Jamie Example","Activity status: Inactive",
    "Profile: https://example.sharepoint.com/sites/CorpDev/kestrel-profile.pptx","Other docs: https://example.sharepoint.com/sites/CorpDev/kestrel-memo.docx"].join("\n");
  await paste(p,FULL);
  const G=await p.evaluate(()=>dealFormValues());
  const gexp={codename:"Project Kestrel",target:"Kestrel Specialty Insurance Company",type:"MGA / program",sector:"Program business",ownership:"Founder owned",hq:"Typed before pasting",website:"https://kestrel.example.test/",
    keyStats:"$95M GWP; $14M EBITDA",vision2030:"Quick hit",sellsideAdvisor:"Example Advisory LLC",stage:"Dead",priority:"Low",origin:"Inbound",lead:"Corp Dev 2",ev:1100,gwp:95,equity:60,netIncome:9.5,cor:92.1,stake:40,
    nextStep:"Send the decline letter",nextStepDate:"2027-02-01",outcomeDate:"2027-01-20",deadReason:"Price / valuation",outcomeNote:"Seller wanted more than the book supports",lookAgainDate:"2027-07-01",lookAgainWhy:"Seller may lower the price",ceoSummary:"Made-up program carrier.",
    keyRisks:"Program concentration",business:"Made-up program business.",opportunity:"Made-up rationale.",process:"Bilateral",ndaDate:"2026-11-05",ioiDate:"2026-11-20",loiDate:"2026-12-19",bidDeadline:"2027-01-15",exclusivityDate:"2027-02-15",signingDate:"2027-03-01",regulatoryDate:"2027-05-03",closingDate:"2027-06-30",
    bankerIds:["bJ"],introducedBy:"bJ",activityStatus:"inactive",teamIds:["u1","u2"],links:[{label:"Profile",url:"https://example.sharepoint.com/sites/CorpDev/kestrel-profile.pptx",type:"profile"},{label:"Other doc",url:"https://example.sharepoint.com/sites/CorpDev/kestrel-memo.docx",type:"other"}]};
  const gdiff=Object.keys(gexp).filter(k=>JSON.stringify(G[k])!==JSON.stringify(gexp[k]));
  ok("every field: filled from the paste, the outcome fields too", gdiff.length===0, gdiff.map(k=>[k,G[k]]));
  ok("every field: Internal / External is Internal (stored Add)", (await v(p,"f_track"))==="Add");
  ok("every field: each control in the form is marked, except what the reader typed first", await p.evaluate(()=>[...document.querySelectorAll("#dealForm input[id^=f_],#dealForm select[id^=f_],#dealForm textarea[id^=f_]")].filter(e=>!e.closest(".f").classList.contains("pdf")).map(e=>e.id).join(","))==="f_hq");
  ok("every field: the team, bankers and links sections are marked", (await p.$$eval("#dealForm .pdf .checks",x=>x.length))===2 && (await p.$$eval("#dealForm .pdf #linkRows",x=>x.length))===1);
  ok("typed before the paste: kept, and the paste's HQ listed", (await txt(p,"#pdRem")).includes("HQ You'd already entered something here, so your entry was kept. The paste says:Hartford, CT") && (await txt(p,"#pdReport .pdtop p")).startsWith("Filled 46 fields."), await txt(p,"#pdReport"));
  ok("every field: nothing needs a choice or is unrecognised", !(await p.$("#pdNeed")) && !(await p.$("#pdUnk")));
  const shown2=await p.evaluate(()=>dealFormValues());
  await p.click('.drawer-f button[data-act="save-deal"]'); await p.waitForTimeout(300);
  const id2=await p.evaluate(()=>(S.deals.find(d=>d.codename==="Project Kestrel")||{}).id), saved2=await p.evaluate(id=>window.__mock.doc("deals",id),id2);
  ok("every field: saved exactly as shown", !!saved2 && Object.keys(shown2).every(k=>JSON.stringify(saved2[k])===JSON.stringify(shown2[k])), Object.keys(shown2).filter(k=>JSON.stringify(saved2[k])!==JSON.stringify(shown2[k])));
  await p.click('#drawerRoot .drawer-f button[data-act="close"]'); await p.waitForTimeout(100);

  // ---- 7. Hostile text stays text
  await openNew(p);
  await paste(p,`Codename\t${HOSTILE}Heron\nTarget\t<b>bold</b> & "quotes"\n<script>window.__xss=2</script>\nStage\t<img src=x onerror="window.__xss=3">\n${HOSTILE}: label`);
  ok("hostile: values are the literal text", (await v(p,"f_codename"))===HOSTILE+"Heron" && (await v(p,"f_target"))==='<b>bold</b> & "quotes"');
  ok("hostile: shown as text in the lists, nothing runs", (await txt(p,"#pdUnk")).includes("<script>window.__xss=2</script>") && (await txt(p,"#pdNeed")).includes('onerror="window.__xss=3"') && (await p.$$("#drawerRoot img, #drawerRoot [onerror], #drawerRoot script")).length===0 && (await p.evaluate(()=>window.__xss))===undefined);
  await p.keyboard.press("Escape"); await p.waitForTimeout(100);
  await p.close();

  // ---- 8. CEO login: no paste anywhere
  p=await pg({ceo:true});
  ok("CEO: no New deal button", (await p.$$('[data-act="new-deal"]')).length===0);
  ok("CEO: a new deal form forced open has no paste control, and the actions do nothing", await p.evaluate(()=>{ S.drawer={kind:"deal",id:null,links:[]}; renderDrawer(); const none=!document.getElementById("pdWrap"); pdOpen(); return none && !document.getElementById("pd_text") && !pdOk(); }));
  await p.close();

  // ---- 9. Example data: the form fills; the save is the first real deal, as today
  p=await pg({seed:[]});
  ok("example data: shown", await p.evaluate(()=>demoMode()));
  await p.click('.banner button[data-act="new-deal"]'); await p.waitForSelector("#dealForm");
  await paste(p,EXAMPLE);
  ok("example data: the form fills", (await v(p,"f_codename"))==="Lumen" && (await txt(p,"#pdReport .pdtop p")).startsWith("Filled 22 fields."), await txt(p,"#pdReport .pdtop p"));
  await p.click('.drawer-f button[data-act="save-deal"]'); await p.waitForTimeout(300);
  ok("example data: saving adds the first deal, as a typed one would", await p.evaluate(()=>!demoMode() && S.deals.length===1 && S.deals[0].codename==="Lumen"));
  await p.close();

  // ---- 10. Phone
  p=await pg({vp:{width:390,height:844}});
  await openNew(p); await p.click("#pdOpen"); await p.fill("#pd_text",EXAMPLE);
  ok("phone: the box fits", await noScroll(p));
  await shot(p,"pastedeal-box-phone.png");
  await p.click('button[data-act="pd-fill"]'); await p.waitForTimeout(150);
  ok("phone, filled: no sideways scroll", await noScroll(p));
  await shot(p,"pastedeal-filled-phone.png","#pdReport");
  await shot(p,"pastedeal-need-phone.png","#pdNeed");
  await shot(p,"pastedeal-remarks-phone.png","#pdRem");
  await paste(p,"Codename: Lumen\nBoard sponsor: Example Person\nData room opens the week after next"); await p.click('button[data-act="pd-fill-yes"]'); await p.waitForTimeout(150);
  ok("phone, second paste with unrecognised rows: no sideways scroll", await noScroll(p) && await count(p,"pdUnk")===2);
  await shot(p,"pastedeal-unknown-phone.png","#pdUnk");
  await p.close();

  // The deal team given over several rows, as a write-up does ("Corp Dev 1", "Corp Dev 2"): added together, not a repeat.
  p=await pg(); await openNew(p);
  await paste(p,"Codename\tLumen\nCorp Dev 1\tCorp Dev 2\nCorp Dev 2\tLeave blank unless someone else is staffed\nCorp Dev 3\tCorp Dev 1 (confirm)");
  const ticked=await p.evaluate(()=>[...document.querySelectorAll("#drawerRoot input[name=tm]")].filter(e=>e.checked).map(e=>e.value).sort());
  ok("team over several rows: both people ticked", JSON.stringify(ticked)===JSON.stringify(["u1","u2"]), ticked);
  const remT=await txt(p,"#pdRem");
  ok("team over several rows: the 'leave blank' row is a remark, and nothing is called a repeat", /Leave blank unless someone else is staffed/.test(remT) && !/Given again/.test(remT), remT);
  ok("team over several rows: none of the rows is unrecognised", await count(p,"pdUnk")===0);
  await p.close();

  ok("no stray requests", stray.length===0, stray);
  // ---- Business description and Strategic rationale: the new headings, and the old ones still recognised
  p=await pg();
  for(const [hb,ho] of [["Business description","Strategic rationale"],["Business","Opportunity"]]){ await p.evaluate(()=>{ S.drawer=null; renderDrawer(); }); await openNew(p);
    await paste(p,`Codename\tProject H\n${hb}\tMade-up carrier.\n${ho}\tMade-up fit.`);
    ok(`paste: "${hb}" and "${ho}" fill the two alert boxes`, (await v(p,"f_business"))==="Made-up carrier." && (await v(p,"f_opportunity"))==="Made-up fit." && !(await p.$("#pdUnk")), await txt(p,"#pdReport")); }
  await p.close();
  // ---- V2030 category: the old and new headings, each choice in any case, anything else left unset and listed
  p=await pg();
  const v2heads=["Vision 2030","Vision 2030 type","V2030","V2030 category","v2030 CATEGORY"], vals=["quick HIT","Premium franchise","CAREFUL CONSIDERATION","white elephant","tbc","Na"];
  const v2want=["Quick hit","Premium Franchise","Careful consideration","White Elephant","TBC","NA"];
  for(let i=0;i<vals.length;i++){ await p.evaluate(()=>{ S.drawer=null; renderDrawer(); }); await openNew(p);
    await paste(p,`Codename\tProject V${i}\n${v2heads[i%v2heads.length]}\t${vals[i]}`);
    ok(`paste V2030: "${v2heads[i%v2heads.length]}" with "${vals[i]}" sets ${v2want[i]}`, (await v(p,"f_vision2030"))===v2want[i] && await count(p,"pdNeed")===0, [await v(p,"f_vision2030"), await txt(p,"#pdReport")]); }
  await p.evaluate(()=>{ S.drawer=null; renderDrawer(); }); await openNew(p);
  await paste(p,"Codename\tProject Vx\nV2030 category\tSilver bullet <b>x</b>");
  ok("paste V2030: a value outside the six is left unset and listed with the choices", (await v(p,"f_vision2030"))==="" && await count(p,"pdNeed")===1 && (await txt(p,"#pdNeed")).includes("V2030 category: the paste says “Silver bullet <b>x</b>”") && !(await p.$eval("#pdNeed",e=>e.innerHTML)).includes("<b>x</b>"), await txt(p,"#pdNeed"));
  await p.evaluate(()=>{ S.drawer=null; renderDrawer(); }); await openNew(p);
  await paste(p,"Codename\tProject Vy\nV2030\tThe white elephant in the room");
  ok("paste V2030: wording that names a choice is suggested, never applied", (await v(p,"f_vision2030"))==="" && (await p.$$eval('#pdNeed button.sug[data-act="pd-pick"]',x=>x.map(e=>e.dataset.v))).join()==="White Elephant");
  await p.close();
  // ---- Internal / External: the words people read, in any case, under the new heading or the old ones; stored as Add / Acquire
  p=await pg();
  const trk=[["Internal / External","External","Acquire"],["Internal / External","internal","Add"],["Add / Acquire","EXTERNAL","Acquire"],["Add or acquire","Internal","Add"],["internal / external","Add","Add"],["Add / Acquire","acquire","Acquire"]];
  for(const [h,e,want] of trk){ await p.evaluate(()=>{ S.drawer=null; renderDrawer(); }); await openNew(p);
    await paste(p,`Codename\tProject T\n${h}\t${e}`);
    ok(`paste track: "${h}" with "${e}" stores ${want}`, (await v(p,"f_track"))===want && await count(p,"pdNeed")===0 && !(await p.$("#pdUnk")), [await v(p,"f_track"), await txt(p,"#pdReport")]); }
  await p.evaluate(()=>{ S.drawer=null; renderDrawer(); }); await openNew(p);
  ok("form: the field reads Internal / External, its choices External and Internal, stored as Acquire and Add",
    (await p.$eval("#f_track",e=>e.closest("label").firstChild.textContent.trim()))==="Internal / External"
    && JSON.stringify(await p.$$eval("#f_track option",o=>o.map(x=>x.value+"="+x.textContent)))==='["Acquire=External","Add=Internal"]');
  await paste(p,"Codename\tProject Tb\nInternal / External\tA purchase of the whole company");
  const tb=await p.$$eval('#pdNeed button[data-act="pd-pick"]',x=>x.map(e=>e.dataset.v+"|"+e.textContent));
  ok("paste track: wording that isn't a choice waits, its buttons read External and Internal (suggested External)", JSON.stringify(tb)==='["Acquire|External (suggested)","Add|Internal"]', tb);
  await p.click('#pdNeed button[data-act="pd-pick"][data-v="Add"]'); await p.waitForTimeout(80);
  ok("paste track: clicking Internal stores Add", (await v(p,"f_track"))==="Add" && await count(p,"pdNeed")===0);
  await p.close();
  ok("no page errors", errs.length===0, errs);
  console.log(`${pass} passed, ${fail} failed`); await b.close(); process.exit(fail?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
