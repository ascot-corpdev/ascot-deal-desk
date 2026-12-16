// Year in review (#review, #review/<year>): every deal looked at in a calendar year, with why we passed. The pure block
// (year-review-begin/end) runs under Node: which deals count (created in the year; created earlier but moved in the year
// by the change history or by the stage or outcome date on the deal; with and without history), the passes grouped by
// reason (largest first, "Reason not recorded" last), the lists, the text and the slides' content. Then the page: the
// Deals toolbar, Insights and CEO view buttons, the year picker and deep links, both roles (no deal lead, follow-up
// dates or Alert notes), Copy as text read back from the clipboard, the .pptx downloaded and unzipped, the trash's
// records left out, the change history not set up, hostile text, the keyboard and 390px. Screenshot yearreview-desk.png.
// Every deal, company, person and figure is made up.
const OUTDIR=require("path").join(__dirname,"../out"); require("fs").mkdirSync(OUTDIR,{recursive:true});
const { chromium } = require("playwright"); const fs=require("fs"), path=require("path"), vm=require("vm"), cp=require("child_process");
const WEB=path.join(__dirname,"../../web"); const BASE="http://localhost:8123/";
const PAGE=fs.readFileSync(WEB+"/index.html","utf8");
const MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8");
const MOCK_CEO=MOCK.replace('display_name:"Corp Dev 2", role:"corpdev"','display_name:"Dana Whitcombe", role:"ceo"');
const PPTX=fs.readFileSync(path.join(__dirname,"../../node_modules/pptxgenjs/dist/pptxgen.bundle.js"),"utf8");
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };
const cut=(a,b)=>{ const i=PAGE.indexOf(a), j=PAGE.indexOf(b); return i>0 && j>i ? PAGE.slice(i,j) : ""; };

const NOW=Date.parse("2026-12-15T12:00:00Z");
const at=s=>new Date(s+"T12:00:00").getTime();   // a local day, as the page reads dates
const HOSTILE=`<img src=x onerror="window.__pwn=1">"'&<script>window.__pwn=2</script>`;
// Made-up deals over 2025 and 2026. y1..y7 created in 2026; y8 created in 2025 and moved in 2026 by its stage date
// (no history); y9 created in 2025 and moved in 2026 only in the history; y10, y11 belong to 2025 only.
const DEALS=[
  {id:"y1",codename:"Project Alder",target:"Alder Example Co",type:"Acquisition",stage:"Dead",deadReason:"Price / valuation",outcomeDate:"2026-06-10",ev:120,createdAt:at("2026-03-01"),outcomeNote:"Seller wanted more than the book supports",lead:"Lead Person Zed",followUpDate:"2026-12-20"},
  {id:"y2",codename:"Project Birch",target:"Birch Example MGA",type:"MGA / program",stage:"Dead",deadReason:"Price / valuation",outcomeDate:"2026-09-01",ev:80,createdAt:at("2026-02-01"),ndaDate:"2026-03-01"},
  {id:"y3",codename:"Project Cedar",target:"Cedar Example Partners",type:"Partnership",stage:"Dead",createdAt:at("2026-05-05"),stageSince:at("2026-07-07")},
  {id:"y4",codename:"Project Dune",target:"Dune Example Re",type:"Acquisition",stage:"Dead",deadReason:"Strategic fit",outcomeDate:"2026-04-04",ev:40,createdAt:at("2026-01-10")},
  {id:"y5",codename:"Project Elm",target:"Elm Example Insurance",type:"Acquisition",stage:"Closed",outcomeDate:"2026-11-01",ev:300,createdAt:at("2026-04-01")},
  {id:"y6",codename:"Project Fern",target:"Fern Example Holdings",type:"Minority investment",stage:"On hold",stageSince:at("2026-08-01"),ev:50,createdAt:at("2026-06-01")},
  {id:"y7",codename:"Project Gale",target:"Gale Example Specialty",type:"Acquisition",stage:"LOI",ev:200,createdAt:at("2026-07-01")},
  {id:"y8",codename:"Project Holm",target:"Holm Example Mutual",type:"Acquisition",stage:"Diligence",stageSince:at("2026-02-01"),ev:90,createdAt:at("2025-06-01")},
  {id:"y9",codename:"Project Isle",target:"Isle Example Program",type:"MGA / program",stage:"Dead",deadReason:"Seller withdrew",createdAt:at("2025-03-01")},
  {id:"y10",codename:"Project Juniper",target:"Juniper Example Co",type:"Acquisition",stage:"Closed",outcomeDate:"2025-11-01",ev:75,createdAt:at("2025-02-01")},
  {id:"y11",codename:"Project Kelp",target:"Kelp Example Re",type:"Reinsurance / capacity",stage:"Screening",stageSince:at("2025-09-01"),createdAt:at("2025-09-01")},
];
const TRACK={Acquisition:"External","Minority investment":"External","MGA / program":"Internal","Reinsurance / capacity":"Internal",Partnership:"Internal"};
// history: y1 Screening -> LOI -> Dead in 2026; y9 created 2025, NDA signed and dropped in 2026
const HIST=[["y1","insert",null,{stage:"Screening"},"2026-03-01T10:00:00Z"],["y1","update",{stage:"Screening"},{stage:"LOI"},"2026-04-01T10:00:00Z"],["y1","update",{stage:"LOI"},{stage:"Dead"},"2026-06-10T10:00:00Z"],
  ["y9","insert",null,{stage:"Screening"},"2025-03-01T10:00:00Z"],["y9","update",{stage:"Screening"},{stage:"NDA signed"},"2026-02-02T10:00:00Z"],["y9","update",{stage:"NDA signed"},{stage:"Dead"},"2026-05-05T10:00:00Z"]];
const histRows=()=>HIST.map(([id,op,f,t,w],i)=>({id:i+1, record_id:id, op, changes:op==="insert"?{doc:t}:{stage:{from:f.stage,to:t.stage}}, changed_at:w}));

// ---- 1. The pure block, under Node
const X=(()=>{ const ctx=vm.createContext({});
  vm.runInContext(cut("// year-review-begin","// year-review-end")+"\n;this.X={yrModel, yrText, yrSlides, yrYears, yrRule, yrParts, yrLineText, yrHeadline, YR_NO_REASON};", ctx); return ctx.X; })();
{
  ok("node: the block is there and self-contained", typeof X.yrModel==="function" && typeof X.yrText==="function");
  const deals=DEALS.map(d=>({...d, track:TRACK[d.type]}));
  const H=X.yrModel(deals, histRows(), 2026), ids=l=>l.map(x=>x.id).join();
  ok("node 2026 with history: created in the year, moved by stage date, moved in the history; 2025-only deals left out",
    H.n===9 && ids(H.deals.slice().sort((a,b)=>a.id.localeCompare(b.id,undefined,{numeric:true})))==="y1,y2,y3,y4,y5,y6,y7,y8,y9", ids(H.deals));
  ok("node: why each counts", H.added===7 && H.moved===1 && H.dated===1 && H.deals.find(x=>x.id==="y9").why==="moved" && H.deals.find(x=>x.id==="y8").why==="dated", [H.added,H.moved,H.dated]);
  ok("node: still live, closed, on hold, passed by today's stage", ids(H.live)==="y8,y7" && ids(H.closed)==="y5" && ids(H.hold)==="y6" && H.passed.length===5, [ids(H.live),ids(H.passed)]);
  ok("node: passes by reason, largest first, Reason not recorded last", JSON.stringify(H.reasons.map(r=>[r.reason,ids(r.deals)]))===JSON.stringify([["Price / valuation","y2,y1"],["Strategic fit","y4"],["Seller withdrew","y9"],["Reason not recorded","y3"]]), H.reasons.map(r=>[r.reason,ids(r.deals)]));
  const y1=H.deals.find(x=>x.id==="y1"), y2=H.deals.find(x=>x.id==="y2"), y9=H.deals.find(x=>x.id==="y9"), y3=H.deals.find(x=>x.id==="y3");
  ok("node: stage reached from the history, else the NDA or LOI date on the deal, else n/d", y1.reached==="LOI" && y1.reachedFrom==="history" && y9.reached==="NDA signed" && y2.reached==="NDA signed" && y2.reachedFrom==="NDA date" && y3.reached===null);
  ok("node: date dropped from the outcome date, else the history, else the stage date", X.yrParts(y1).includes("dropped 10 Jun 2026") && X.yrParts(y9).includes("dropped 5 May 2026") && X.yrParts(y3).includes("dropped 7 Jul 2026"), [X.yrParts(y9), X.yrParts(y3)]);
  ok("node: a pass line has type, track, stage reached, date, EV and the outcome note; n/d where missing",
    X.yrLineText(y1)==="- Project Alder (Alder Example Co): Acquisition, External, reached LOI, dropped 10 Jun 2026, EV $120M. Seller wanted more than the book supports"
    && X.yrLineText(y2)==="- Project Birch (Birch Example MGA): MGA / program, Internal, reached NDA signed (NDA date), dropped 1 Sep 2026, EV $80M"
    && X.yrLineText(y3)==="- Project Cedar (Cedar Example Partners): Partnership, Internal, stage reached n/d, dropped 7 Jul 2026, EV n/d", [X.yrLineText(y1),X.yrLineText(y2),X.yrLineText(y3)]);
  ok("node: headline, split by Internal / External and deal type, total EV where known",
    JSON.stringify(X.yrHeadline(H))===JSON.stringify(["9 deals looked at: 2 still live, 1 closed, 1 on hold, 5 passed","External 6, Internal 3","By deal type: Acquisition 5, MGA / program 2, Minority investment 1, Partnership 1","Total EV looked at: $880M (EV known for 7 of 9)"]), X.yrHeadline(H));
  const N=X.yrModel(deals, null, 2026);
  ok("node 2026 without history: the history-only move is missed; the stage-date move still counts", N.n===8 && !N.deals.some(x=>x.id==="y9") && N.deals.some(x=>x.id==="y8") && !N.hist && N.deals.find(x=>x.id==="y1").reached===null, ids(N.deals));
  const P=X.yrModel(deals, histRows(), 2025);
  ok("node 2025: created then, closed then, and y9 created then", ids(P.deals.slice().sort((a,b)=>a.id.localeCompare(b.id,undefined,{numeric:true})))==="y8,y9,y10,y11", ids(P.deals));
  ok("node: the years that have deals, newest first, the current year always", JSON.stringify(X.yrYears(deals, histRows(), NOW))==="[2026,2025]" && JSON.stringify(X.yrYears([], null, NOW))==="[2026]");
  ok("node: a deal with no date anywhere is counted as not placed", X.yrModel([{id:"z",codename:"No date",stage:"Screening"}], null, 2026).noDate===1);
  ok("node: the rule says whether history covered it", /covered this/.test(X.yrRule(2026,"ok")) && /isn't set up/.test(X.yrRule(2026,"missing")) && /couldn't be read/.test(X.yrRule(2026,"error")) && /only in part/.test(X.yrRule(2026,"partial")) && X.yrRule(2026,"ok").startsWith("A deal counts for 2026 if it was first recorded in 2026"));
  const T=X.yrText(H,"ok");
  ok("node: the text, sections in order, '- ' bullets", T.startsWith("Year in review 2026: every deal we looked at\nA deal counts for 2026") && T.includes("\n- 9 deals looked at: 2 still live, 1 closed, 1 on hold, 5 passed\n")
    && T.indexOf("Why we passed (5)\nPrice / valuation (2)\n- Project Birch")>0 && T.indexOf("Reason not recorded (1)")>T.indexOf("Seller withdrew (1)") && T.indexOf("\nClosed (1)\n- Project Elm")>T.indexOf("Reason not recorded")
    && T.includes("\nOn hold (1)\n- Project Fern (Fern Example Holdings): Minority investment, External, on hold since 1 Aug 2026, EV $50M\n") && T.includes("\nStill live (2)\n- Project Holm (Holm Example Mutual): Acquisition, External, Diligence, EV $90M\n- Project Gale") && T.endsWith("\n"), T);
  ok("node: nothing the CEO can't read: no lead, no follow-up", !T.includes("Lead Person Zed") && !T.includes("2026-12-20") && !/follow/i.test(T));
  const E=X.yrText(X.yrModel([], [], 2026),"ok");
  ok("node: an empty year says None", E.includes("Why we passed (0)\n- None") && E.includes("Closed (0)\n- None") && E.includes("- 0 deals looked at"), E);
  const hz=X.yrModel([{id:"h",codename:HOSTILE+"\n\u2028x",target:"T\tline",type:"Other",stage:"Dead",deadReason:"",outcomeNote:"a\r\nb",createdAt:at("2026-02-02")}], null, 2026);
  ok("node: control characters and line breaks are flattened in the text", !/[\r\t\u2028]/.test(X.yrText(hz,"none").replace(/\n/g,"")) && X.yrText(hz,"none").includes(". a b\n"));
  const S2=X.yrSlides(H, 2, 1);
  ok("node: slides hold the summary tiles, and passes by reason with 'and N more'", JSON.stringify(S2.summary.tiles)==='[["9","Deals looked at"],["2","Still live"],["1","Closed"],["1","On hold"],["5","Passed"]]'
    && S2.passes.rows.length===2 && S2.passes.rows[0].names==="Project Birch, and 1 more" && S2.passes.more==="and 2 more reasons" && S2.summary.title==="2026 in review: 9 deals looked at, 5 passed", S2);
}

(async()=>{
  const b=await chromium.launch(); const errs=[], stray=[];
  async function pg(opts={}){
    const ctx=await b.newContext({viewport:opts.vp||{width:1440,height:900}, timezoneId:"Europe/London", acceptDownloads:true});
    await ctx.grantPermissions(["clipboard-read","clipboard-write"],{origin:"http://localhost:8123"});
    const p=await ctx.newPage(); p.on("pageerror",e=>errs.push(String(e)));
    await p.clock.setFixedTime(new Date(NOW));
    await ctx.route("**/*",r=>{ const u=r.request().url();
      if(u.includes("/functions/v1/")) return r.fulfill({status:404,contentType:"application/json",body:'{"code":"NOT_FOUND"}'});
      if(/supabase\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:opts.ceo?MOCK_CEO:MOCK});
      if(/config\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:'window.DEALDESK_CONFIG={supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k"};'});
      if(u==="https://cdn.jsdelivr.net/npm/pptxgenjs@4.0.1/dist/pptxgen.bundle.js") return r.fulfill({contentType:"application/javascript",body:PPTX});
      if(u.startsWith(BASE)) return r.fulfill({contentType:"text/html",body:PAGE});
      stray.push(u); return r.fulfill({status:404,body:""}); });
    const seed=(opts.deals||DEALS).map(d=>{ const {id,...doc}=d; return ["deals",id,{bankerIds:[],links:[],updatedAt:NOW-86400e3,...doc}]; });
    if(opts.hostile) seed.push(["deals","hx",{codename:HOSTILE,target:HOSTILE,type:"Other",stage:"Dead",deadReason:"Other",outcomeNote:HOSTILE,createdAt:at("2026-10-10"),bankerIds:[],links:[]}]);
    seed.push(["notes","n1",{dealId:"y1",kind:"Alert",text:"Alert note text not for the review",createdAt:NOW-86400e3}]);
    await p.addInitScript(([s,noh])=>{ window.__seed=s; if(noh) window.__noHistory=true; },[seed, !!opts.noHistory]);
    await p.goto(BASE+(opts.hash||"#deals")); await p.waitForTimeout(500);
    if(!opts.noHistory){ await p.evaluate(h=>{ const m=window.__mock; h.forEach(([id,op,f,t,w])=>m.hist("deals",id,op,f,t,"u2",w)); }, HIST); await p.evaluate(()=>insLoadHist(true)); await p.waitForTimeout(200); }
    return p; }
  const txt=(p,sel)=>p.textContent(sel).then(t=>(t||"").replace(/\s+/g," ").trim()).catch(()=>"");
  const lines=(p,sel)=>p.$$eval(sel+" .yrlist li",ls=>ls.map(l=>l.innerText.replace(/\s+/g," ").trim()));
  const noScroll=p=>p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1);
  const view=p=>p.evaluate(()=>S.view);

  // ---- 2. Corp Dev: from the Deals toolbar
  let p=await pg();
  ok("Deals toolbar: Year in review links to #review", (await p.getAttribute('#view .toolbar a[href="#review"]',"href"))==="#review");
  await p.click('#view .toolbar a[href="#review"]'); await p.waitForTimeout(300);
  ok("it opens the view for the current year, focus on its title", await view(p)==="review" && (await txt(p,"#yrTitle"))==="Year in review 2026" && await p.evaluate(()=>document.activeElement.id==="yrTitle"));
  ok("its own Year in review tab is current", (await p.getAttribute('nav.tabs a[data-view="review"]',"aria-current"))==="page" && (await p.getAttribute('nav.tabs a[data-view="deals"]',"aria-current"))==="false");
  ok("the rule is on screen, and says the history covered it", (await txt(p,"#yrRule")).startsWith("A deal counts for 2026 if it was first recorded in 2026") && (await txt(p,"#yrRule")).includes("The change history covered this"), await txt(p,"#yrRule"));
  ok("tiles: looked at, still live, closed, on hold, passed", JSON.stringify(await p.$$eval(".yrtile",t=>t.map(x=>x.innerText.replace(/\s+/g," ").trim())))==='["9 Deals looked at","2 Still live","1 Closed","1 On hold","5 Passed"]');
  ok("headline: Internal / External, deal type, total EV", (await p.$$eval(".yrhead li",l=>l.map(x=>x.textContent).join(" ")))==="External 6, Internal 3 By deal type: Acquisition 5, MGA / program 2, Minority investment 1, Partnership 1 Total EV looked at: $880M (EV known for 7 of 9)", await txt(p,".yrhead"));
  ok("why we passed: groups by reason, largest first, not recorded last", JSON.stringify(await p.$$eval("#yr_passed h4",h=>h.map(x=>x.textContent.trim())))==='["Price / valuation (2)","Strategic fit (1)","Seller withdrew (1)","Reason not recorded (1)"]');
  const pl=await lines(p,"#yr_passed");
  ok("why we passed: each deal with target, type, track, stage reached, date dropped, EV and the outcome note", pl[0]==="Project Birch Birch Example MGA MGA / program · Internal · reached NDA signed (NDA date) · dropped 1 Sep 2026 · EV $80M"
    && pl[1]==="Project Alder Alder Example Co Acquisition · External · reached LOI · dropped 10 Jun 2026 · EV $120M Seller wanted more than the book supports" && pl.length===5, pl);
  ok("closed, on hold and still live lists", (await lines(p,"#yr_closed")).join("|")==="Project Elm Elm Example Insurance Acquisition · External · closed 1 Nov 2026 · EV $300M"
    && (await lines(p,"#yr_hold")).join("|")==="Project Fern Fern Example Holdings Minority investment · External · on hold since 1 Aug 2026 · EV $50M"
    && (await lines(p,"#yr_live")).map(l=>l.split(" ")[1]).join()==="Holm,Gale", [await lines(p,"#yr_closed"), await lines(p,"#yr_live")]);
  const page=await txt(p,"#view");
  ok("no deal lead, follow-up date or Alert note anywhere", !page.includes("Lead Person Zed") && !page.includes("20 Dec 2026") && !page.includes("Alert note text") && !/follow/i.test(page));
  ok("2025-only deals are not in 2026", !page.includes("Project Juniper") && !page.includes("Project Kelp"));
  await p.screenshot({path:OUTDIR+"/yearreview-desk.png", fullPage:true});
  // a deal from the list opens, and the view stays behind it
  await p.click('#yr_closed button.yrname[data-id="y5"]'); await p.waitForTimeout(300);
  ok("a deal in the list opens its drawer, over the review", await p.evaluate(()=>!!S.drawer && S.drawer.id==="y5" && S.view==="review"));
  await p.keyboard.press("Escape"); await p.waitForTimeout(200);
  ok("closing it returns to #review", await p.evaluate(()=>location.hash==="#review" && S.view==="review"));
  // year picker
  ok("year picker: the years that have deals, the chosen one pressed", JSON.stringify(await p.$$eval('[data-act="yr-year"]',bs=>bs.map(x=>x.textContent+":"+x.getAttribute("aria-pressed"))))==='["2026:true","2025:false"]');
  await p.click('[data-act="yr-year"][data-v="2025"]'); await p.waitForTimeout(300);
  ok("picking 2025: its own address and its deals", await p.evaluate(()=>location.hash==="#review/2025") && (await txt(p,"#yrTitle"))==="Year in review 2025" && (await p.$$eval(".yrtile b",t=>t[0].textContent))==="4"
    && (await lines(p,"#yr_closed")).join().includes("Project Juniper") && (await txt(p,"#yr_passed")).includes("Project Isle"), await txt(p,"#view"));
  // keyboard: the year buttons are buttons, reached by Tab and pressed with Enter
  await p.focus('[data-act="yr-year"][data-v="2026"]'); await p.keyboard.press("Enter"); await p.waitForTimeout(300);
  ok("keyboard: Enter on 2026 goes back to #review", await p.evaluate(()=>location.hash==="#review") && (await txt(p,"#yrTitle"))==="Year in review 2026");
  // copy as text
  await p.click('[data-act="yr-copy"]'); await p.waitForTimeout(200);
  const copied=await p.evaluate(()=>navigator.clipboard.readText());
  ok("Copy as text: the same text as the block, bullets and all", copied===await p.evaluate(()=>{ const {src,M}=yrModelNow(); return yrText(M, src.cover); }) && copied.startsWith("Year in review 2026: every deal we looked at") && copied.includes("\n- Project Birch (Birch Example MGA): MGA / program, Internal") && (await txt(p,"#toastRoot"))==="Year in review copied as text", copied.slice(0,300));
  // the slides
  const [dl]=await Promise.all([p.waitForEvent("download",{timeout:30000}), p.click('[data-act="yr-pptx"]')]);
  ok("Download (.pptx): named for the year", dl.suggestedFilename()==="Ascot-year-in-review-2026.pptx", dl.suggestedFilename());
  const f=path.join(OUTDIR,"yearreview.pptx"); await dl.saveAs(f);
  const dir=path.join(OUTDIR,"yr-pptx"); fs.rmSync(dir,{recursive:true,force:true}); fs.mkdirSync(dir);
  cp.execFileSync("unzip",["-q",f,"-d",dir]);
  const slides=fs.readdirSync(path.join(dir,"ppt/slides")).filter(x=>/^slide\d+\.xml$/.test(x)).sort();
  const sx=n=>fs.readFileSync(path.join(dir,"ppt/slides",n),"utf8"), s1=sx("slide1.xml"), s2=sx("slide2.xml");
  ok("pptx: it opens, two slides", slides.length===2, slides);
  ok("pptx: summary slide with the title, tiles and split", s1.includes("2026 in review: 9 deals looked at, 5 passed") && s1.includes("Deals looked at") && s1.includes("Still live") && s1.includes("External 6, Internal 3") && s1.includes("Total EV looked at: $880M"));
  ok("pptx: passes by reason with the deals", s2.includes("Why we passed: 5 deals in 2026") && s2.includes("Price / valuation") && s2.includes("Project Birch, Project Alder") && s2.includes("Reason not recorded") && s2.indexOf("Reason not recorded")>s2.indexOf("Seller withdrew"));
  ok("pptx: Ascot footer and no lead", fs.readdirSync(path.join(dir,"ppt/slideLayouts")).filter(n=>n.endsWith(".xml")).some(n=>fs.readFileSync(path.join(dir,"ppt/slideLayouts",n),"utf8").includes("2026 Ascot Group")) && !s1.includes("Lead Person Zed") && !s2.includes("Lead Person Zed"));
  // Insights link
  await p.goto(BASE+"#insights"); await p.waitForTimeout(300);
  ok("Insights: a link to Year in review", (await p.getAttribute("#yrInsLink","href"))==="#review");
  await p.click("#yrInsLink"); await p.waitForTimeout(300);
  ok("it opens the view", await view(p)==="review");
  // the trash: a deal moved there leaves the review
  await p.evaluate(async()=>{ const r=window.__mock.store.deals.y5; await S.sb.rpc("archive_deal",{deal_id:"y5", expected_updated_at:r.updated_at}); await refetch("deals"); });
  await p.waitForTimeout(300); await p.evaluate(()=>render());
  ok("the trash's records never appear", await p.evaluate(()=>!!window.__mock.store.archived_deals.y5 && !document.querySelector('#view [data-id="y5"]') && !document.getElementById("view").textContent.includes("Project Elm")));
  // What's new
  ok("What's new: an entry for both roles", await p.evaluate(()=>{ const e=WHATS_NEW.find(x=>x.title==="Year in review"); return !!e && e.roles.includes("ceo") && e.roles.includes("corpdev") && wnCheck(WHATS_NEW).length===0; }));
  // forgetSession clears the chosen year
  await p.evaluate(()=>{ location.hash="#review/2025"; }); await p.waitForTimeout(300);
  ok("forgetSession clears the state", await p.evaluate(()=>{ const had=!!S.yr&&S.yr.year===2025; forgetSession(); return had && S.yr===null; }));
  await p.close();

  // ---- 3. The CEO: a button in the CEO view, the same view, read-only
  p=await pg({ceo:true, hash:"#ceo"});
  ok("CEO: Year in review at the top of the CEO view", (await p.getAttribute('.ceoacts a[href="#review"]',"href"))==="#review");
  await p.click('.ceoacts a[href="#review"]'); await p.waitForTimeout(400);
  ok("CEO: the view opens, its Year in review tab current, kicker back to the CEO view", await view(p)==="review" && (await p.getAttribute('nav.tabs a[data-view="review"]',"aria-current"))==="page" && (await p.getAttribute("#view .kicker a","href"))==="#ceo");
  const cpage=await txt(p,"#view");
  ok("CEO: the same figures and passes", JSON.stringify(await p.$$eval(".yrtile b",t=>t.map(x=>x.textContent)))==='["9","2","1","1","5"]' && cpage.includes("Seller wanted more than the book supports"));
  ok("CEO: no deal lead, follow-up date or Alert note", !cpage.includes("Lead Person Zed") && !cpage.includes("Alert note text") && !/follow/i.test(cpage));
  await p.click('#yr_live button.yrname[data-id="y7"]'); await p.waitForTimeout(300);
  ok("CEO: a deal opens read-only", await p.evaluate(()=>S.drawer && S.drawer.kind==="view-deal" && S.drawer.id==="y7"));
  await p.keyboard.press("Escape"); await p.waitForTimeout(200);
  await p.goto(BASE+"#review/2025"); await p.waitForTimeout(300);
  ok("CEO: a deep link to a year", (await txt(p,"#yrTitle"))==="Year in review 2025");
  await p.click('[data-act="yr-copy"]'); await p.waitForTimeout(200);
  ok("CEO: Copy as text", (await p.evaluate(()=>navigator.clipboard.readText())).startsWith("Year in review 2025"));
  await p.close();

  // ---- 4. No change history installed: the rule says so, and the history-only move is missed
  p=await pg({noHistory:true, hash:"#review"});
  ok("no history: the rule says it isn't set up", (await txt(p,"#yrRule")).includes("The change history isn't set up"), await txt(p,"#yrRule"));
  ok("no history: 8 deals (the history-only move is missed), the stage-date move still counts", (await p.$$eval(".yrtile b",t=>t[0].textContent))==="8" && !(await txt(p,"#view")).includes("Project Isle") && (await txt(p,"#view")).includes("Project Holm"));
  await p.close();

  // ---- 5. Hostile text stays text; 390px
  p=await pg({hostile:true, hash:"#review", vp:{width:390,height:844}});
  ok("hostile: shown as text, nothing runs", await p.evaluate(()=>window.__pwn===undefined && !document.querySelector("#view img") && document.getElementById("view").textContent.includes('<img src=x onerror="window.__pwn=1">')));
  await p.click('[data-act="yr-copy"]'); await p.waitForTimeout(200);
  ok("hostile: copied as text", (await p.evaluate(()=>navigator.clipboard.readText())).includes("<script>window.__pwn=2</script>"));
  ok("390px: no sideways scroll", await noScroll(p));
  await p.screenshot({path:OUTDIR+"/yearreview-phone.png", fullPage:true});
  await p.goto(BASE+"#review/2025"); await p.waitForTimeout(300);
  ok("390px: no sideways scroll on another year", await noScroll(p));
  await p.close();

  // ---- 6. Example data: the view works; the slides are refused, nothing loaded
  p=await pg({deals:[], hash:"#review", noHistory:true});
  ok("example data: the view shows example deals, marked", (await txt(p,"#yrTitle")).includes("Example"));
  await p.click('[data-act="yr-pptx"]'); await p.waitForTimeout(200);
  ok("example data: not exported", (await txt(p,"#toastRoot"))==="Add your first deal before exporting. Example rows aren't exported.");
  await p.close();

  ok("nothing requested outside the page and the mock", stray.length===0, stray);
  ok("no page errors", errs.length===0, errs);
  await b.close();
  console.log(`${pass} passed, ${fail} failed`); process.exit(fail?1:0);
})().catch(e=>{ console.log("FAIL crashed: "+(e&&e.stack||e)); console.log(`${pass} passed, ${fail+1} failed`); process.exit(1); });
