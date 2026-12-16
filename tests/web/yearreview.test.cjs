// Year in review (#review, #review/<year>): every deal looked at in a calendar year, with why we passed. The pure block
// (year-review-begin/end) runs under Node: which deals count (created in the year; created earlier but moved in the year
// by the change history or by the stage or outcome date on the deal; with and without history), the passes grouped by
// reason (largest first, "Reason not recorded" last), the lists, the text and the slides' content. Then the page: the
// Deals toolbar, Insights and CEO view buttons, the year picker and deep links, both roles (no deal lead, follow-up
// dates or Alert notes), Copy as text read back from the clipboard, the .pptx downloaded and unzipped, the trash's
// records left out, the change history not set up, hostile text, the keyboard and 390px. Screenshot yearreview-desk.png.
// Brief descriptions (from each deal's Business description): under the name in every list, cut with a tooltip, none when
// empty, in Copy as text and on the passes slide (9pt, only when few enough names), hostile text, the CEO and 390px.
// Deleted deals (0018, Corp Dev only): the trash's deals counted and marked "Deleted <date>", a deal marked notForReview
// left out (in the trash or restored), the Include deleted deals switch (remembered in this browser, and working when the
// browser refuses storage), the CEO who never sees nor asks for them, the line when 0018 isn't run, Move to trash's
// "Keep it in Year in review" tick both ways (and refused like the move when someone saved meanwhile), Count it again,
// hostile text and 390px.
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
const YR_REASONS_T=["Price / valuation","Strategic fit","Other"];
const histRows=()=>HIST.map(([id,op,f,t,w],i)=>({id:i+1, record_id:id, op, changes:op==="insert"?{doc:t}:{stage:{from:f.stage,to:t.stage}}, changed_at:w}));

// ---- 1. The pure block, under Node
const X=(()=>{ const ctx=vm.createContext({});
  vm.runInContext(cut("// year-review-begin","// year-review-end")+"\n;this.X={yrModel, yrText, yrSlides, yrYears, yrRule, yrParts, yrLineText, yrHeadline, yrBrief, YR_NO_REASON, YR_SLIDE_DESCS};", ctx); return ctx.X; })();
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
  // a deleted deal (in the trash): counted where it falls, marked in the text and the slides; a live one unchanged
  const del={id:"z1",codename:"Project Moss",target:"Moss Example Co",type:"Acquisition",track:"External",stage:"Dead",deadReason:"Price / valuation",outcomeDate:"2026-05-01",ev:60,createdAt:at("2026-02-02"),deleted:true,deletedAt:at("2026-11-20")};
  const D2=X.yrModel([...deals, del], histRows(), 2026), z=D2.deals.find(x=>x.id==="z1");
  ok("node deleted: a deal in the trash counts where it falls (created in the year), marked, with no link", D2.n===10 && D2.deleted===1 && H.deleted===0 && z.del && z.delAt===at("2026-11-20") && z.noLink && ids(D2.reasons[0].deals)==="y2,y1,z1", [D2.n, D2.deleted, ids(D2.reasons[0].deals)]);
  ok("node deleted: its text line says (deleted); the text says how many are included", X.yrLineText(z)==="- Project Moss (deleted) (Moss Example Co): Acquisition, External, stage reached n/d, dropped 1 May 2026, EV $60M"
    && X.yrText(D2,"ok").includes("\nIncludes 1 deleted deal (moved to the trash), marked (deleted).\n") && !X.yrText(H,"ok").includes("deleted"), X.yrLineText(z));
  ok("node deleted: the slides mark it in the passes and say how many in the summary", X.yrSlides(D2).passes.rows[0].names==="Project Birch, Project Alder, Project Moss (deleted)" && X.yrSlides(D2).summary.lines.includes("Includes 1 deleted deal (moved to the trash)") && !X.yrSlides(H).summary.lines.some(l=>/deleted/.test(l)), X.yrSlides(D2).passes.rows[0]);
  // brief descriptions: from each deal's Business description
  const BIRCH="A made-up program administrator writing small commercial property in the Midwest. Founded in 2009 by two underwriters.";
  const LONG="A made-up specialty carrier writing "+"surplus lines property and casualty for small and mid-sized businesses ".repeat(4)+"across many states.";
  const DD=deals.map(d=>d.id==="y2"?{...d, business:BIRCH}:d.id==="y7"?{...d, business:LONG}:d.id==="y5"?{...d, business:"  Writes\ncrop   insurance.  "}:d);
  const B=X.yrModel(DD, histRows(), 2026), bx=id=>B.deals.find(x=>x.id===id);
  ok("node brief: the first sentence of the Business description, flattened", bx("y2").desc===BIRCH && X.yrBrief(BIRCH).text==="A made-up program administrator writing small commercial property in the Midwest." && X.yrBrief(BIRCH).cut && X.yrBrief(BIRCH).full===BIRCH && X.yrBrief(bx("y5").desc).text==="Writes crop insurance." && !X.yrBrief(bx("y5").desc).cut, X.yrBrief(BIRCH));
  const lb=X.yrBrief(LONG);
  ok("node brief: a long sentence cut at a word to about 160 characters, with an ellipsis, the full text kept", lb.cut && lb.text.length<=161 && lb.text.endsWith("…") && !/\s…$/.test(lb.text) && LONG.startsWith(lb.text.slice(0,-1)) && lb.full===LONG, lb);
  ok("node brief: none when empty or blank; an abbreviation early on doesn't end the sentence", X.yrBrief("").text==="" && X.yrBrief("   ").text==="" && X.yrBrief(null).text==="" && bx("y1").desc==="" && X.yrBrief("U.S. specialty MGA. Also more.").text==="U.S. specialty MGA. Also more.", X.yrBrief("U.S. specialty MGA. Also more."));
  ok("node brief: Copy as text adds it after the deal's name, as a sentence; nothing for a deal without one",
    X.yrLineText(bx("y2"))==="- Project Birch (Birch Example MGA): A made-up program administrator writing small commercial property in the Midwest. MGA / program, Internal, reached NDA signed (NDA date), dropped 1 Sep 2026, EV $80M"
    && X.yrLineText(bx("y7")).startsWith("- Project Gale (Gale Example Specialty): "+lb.text+" Acquisition, External, LOI") && X.yrLineText(bx("y1"))===X.yrLineText(y1)
    && X.yrText(B,"ok").includes("\n- Project Elm (Elm Example Insurance): Writes crop insurance. Acquisition, External, closed 1 Nov 2026, EV $300M\n"), [X.yrLineText(bx("y2")), X.yrLineText(bx("y7"))]);
  const BS=X.yrSlides(B), bs1=X.yrSlides(B, 2, 1);
  ok("node brief: the slides carry each name's description (cut to about 90), names unchanged, shown when few enough", BS.passes.descs===true && BS.passes.rows[0].names==="Project Birch, Project Alder"
    && JSON.stringify(BS.passes.rows[0].items)===JSON.stringify([{name:"Project Birch",desc:X.yrBrief(BIRCH,90).text},{name:"Project Alder",desc:""}]) && X.yrBrief(BIRCH,90).text.length<=91 && BS.passes.rows[0].more==="", BS.passes.rows[0]);
  ok("node brief: the slides keep 'and N more'", bs1.passes.rows[0].items.length===1 && bs1.passes.rows[0].more==="and 1 more" && bs1.passes.rows[0].names==="Project Birch, and 1 more" && bs1.passes.more==="and 2 more reasons", bs1.passes.rows[0]);
  const many=[...Array(X.YR_SLIDE_DESCS+1)].map((_,i)=>({id:"m"+i, codename:"Project M"+i, type:"Other", stage:"Dead", deadReason:YR_REASONS_T[i%3], business:"Writes things.", createdAt:at("2026-02-02")}));
  ok("node brief: too many names for the slide: names only; no descriptions at all: names only", X.yrSlides(X.yrModel(many,null,2026)).passes.descs===false && X.yrSlides(X.yrModel(many.slice(0,3),null,2026)).passes.descs===true && X.yrSlides(H).passes.descs===false);
  ok("node brief: a deleted deal keeps its description", X.yrModel([{...DD.find(d=>d.id==="y2"), track:"Internal", deleted:true, deletedAt:at("2026-11-20")}],null,2026).deals[0].desc===BIRCH);
  ok("node deleted: a deal not marked deleted never carries the mark, whatever deletedAt says", !X.yrModel([{...deals[0], deletedAt:at("2026-11-20")}], null, 2026).deals[0].del);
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
    await p.addInitScript(([s,noh,o18,rec,nost])=>{ window.__seed=s; if(noh) window.__noHistory=true; if(o18) window.__no0018=true;
      // record: every table the page reads, from the first request (the mock's onRead hook, set as the mock is made)
      if(rec) Object.defineProperty(window,"__mock",{configurable:true, get(){ return this.__m; }, set(v){ this.__m=v; v.onRead=q=>{ (window.__rd=window.__rd||[]).push(q.table); }; }});
      if(nost) for(const k of ["getItem","setItem","removeItem"]) Storage.prototype[k]=function(){ throw new Error("storage refused"); };
    },[seed, !!opts.noHistory, !!opts.no0018, !!opts.record, !!opts.noStorage]);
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
  // the trash: a deal moved there stays in Corp Dev's review (0018), marked Deleted with the date, with no link to it
  await p.evaluate(async()=>{ const r=window.__mock.store.deals.y5; await S.sb.rpc("archive_deal",{deal_id:"y5", expected_updated_at:r.updated_at}); await refetch("deals"); });
  await p.waitForTimeout(400);
  ok("a deal moved to the trash stays in Corp Dev's review, marked Deleted with the date, with no link (it can't be opened)", await p.evaluate(()=>!!window.__mock.store.archived_deals.y5 && !document.querySelector('#view [data-id="y5"]'))
    && (await lines(p,"#yr_closed")).join("|")==="Project Elm Deleted 15 Dec 2026 Elm Example Insurance Acquisition · External · closed 1 Nov 2026 · EV $300M" && (await p.$$eval(".yrtile b",t=>t[0].textContent))==="9", await lines(p,"#yr_closed"));
  // What's new
  ok("What's new: an entry for both roles", await p.evaluate(()=>{ const e=WHATS_NEW.find(x=>x.title==="Year in review"); return !!e && e.roles.includes("ceo") && e.roles.includes("corpdev") && wnCheck(WHATS_NEW).length===0; }));
  // forgetSession clears the chosen year
  await p.evaluate(()=>{ location.hash="#review/2025"; }); await p.waitForTimeout(300);
  ok("forgetSession clears the state, the deleted deals included", await p.evaluate(()=>{ const had=!!S.yr&&S.yr.year===2025&&!!S.yrDel; forgetSession(); return had && S.yr===null && S.yrDel===null; }));
  await p.close();

  // ---- 2b. Deleted deals (0018): counted and marked, the switch, notForReview, Move to trash's tick, Count it again
  const MORE=[{id:"z1",codename:"Project Moss",target:"Moss Example Co",type:"Acquisition",stage:"Dead",deadReason:"Timing / capacity",outcomeDate:"2026-05-01",ev:60,createdAt:at("2026-02-02")},
    {id:"z2",codename:"Project Nettle",target:"Nettle Example Co",type:"Acquisition",stage:"Screening",ev:15,createdAt:at("2026-03-03"),notForReview:true}];
  const trashNow=(p,ids)=>p.evaluate(async ids=>{ for(const id of ids){ const r=window.__mock.store.deals[id]; const {error}=await S.sb.rpc("archive_deal",{deal_id:id, expected_updated_at:r.updated_at}); if(error) throw new Error(error.message); } await refetch("deals"); }, ids);
  const tile0=p=>p.$$eval(".yrtile b",t=>t[0].textContent);
  p=await pg({deals:[...DEALS, ...MORE], hash:"#review"});
  await trashNow(p,["z1","z2"]); await p.waitForTimeout(400);
  ok("deleted: the trashed deal counts (10 looked at), marked Deleted with the date; the one marked notForReview is left out", await tile0(p)==="10" && (await txt(p,"#yr_passed")).includes("Project Moss Deleted 15 Dec 2026") && !(await txt(p,"#view")).includes("Project Nettle"), [await tile0(p), await txt(p,"#yr_passed")]);
  ok("deleted: Corp Dev's page reads archived_deals, paged as every read is (ordered on updated_at, then id)", await p.evaluate(()=>window.__mock.reads.some(r=>r.table==="archived_deals" && r.order.join()==="updated_at,id")));
  ok("deleted: the small print says how many deleted deals are included", (await txt(p,"#yrSource")).includes("Includes 1 deleted deal (moved to the trash, marked Deleted with the date).") && !(await p.$("#yrDelNote")), await txt(p,"#yrSource"));
  ok("deleted: by reason too (Timing / capacity is Moss's alone)", (await txt(p,"#yr_passed")).includes("Timing / capacity (1)"));
  await p.click('[data-act="yr-copy"]'); await p.waitForTimeout(200);
  const dcopy=await p.evaluate(()=>navigator.clipboard.readText());
  ok("deleted: Copy as text marks it (deleted) and says how many", dcopy.includes("\n- Project Moss (deleted) (Moss Example Co): Acquisition, External, stage reached n/d, dropped 1 May 2026, EV $60M") && dcopy.includes("Includes 1 deleted deal (moved to the trash), marked (deleted).") && !dcopy.includes("Nettle"), dcopy.slice(-400));
  { const [dl2]=await Promise.all([p.waitForEvent("download",{timeout:30000}), p.click('[data-act="yr-pptx"]')]);
    const f2=path.join(OUTDIR,"yearreview-deleted.pptx"); await dl2.saveAs(f2); const d2=path.join(OUTDIR,"yr-pptx-del"); fs.rmSync(d2,{recursive:true,force:true}); fs.mkdirSync(d2); cp.execFileSync("unzip",["-q",f2,"-d",d2]);
    const t1=fs.readFileSync(path.join(d2,"ppt/slides/slide1.xml"),"utf8"), t2=fs.readFileSync(path.join(d2,"ppt/slides/slide2.xml"),"utf8");
    ok("deleted: the slides mark it (deleted) in the passes and say how many in the summary", t2.includes("Project Moss (deleted)") && t1.includes("Includes 1 deleted deal") && !t2.includes("Nettle"), [t2.includes("Project Moss"), t1.includes("Includes")]); }
  // the switch: off leaves them out, is remembered in this browser, and keeps the focus
  ok("the switch: Include deleted deals, on by default", await p.evaluate(()=>{ const s=document.getElementById("yrDelSw"); return !!s && s.checked && s.type==="checkbox" && s.closest("label").textContent.trim()==="Include deleted deals"; }));
  await p.click("#yrDelSw"); await p.waitForTimeout(200);
  ok("the switch off: back to 9, Moss gone, the small print says they are left out, the focus stays on it", await tile0(p)==="9" && !(await txt(p,"#view")).includes("Project Moss") && (await txt(p,"#yrSource")).includes("Deleted deals (in the trash) are left out: Include deleted deals is off.")
    && await p.evaluate(()=>document.activeElement && document.activeElement.id==="yrDelSw" && !document.activeElement.checked), await txt(p,"#yrSource"));
  await p.click('[data-act="yr-copy"]'); await p.waitForTimeout(200);
  ok("the switch off: Copy as text leaves them out too", !(await p.evaluate(()=>navigator.clipboard.readText())).includes("deleted"));
  ok("the switch is remembered in this browser (localStorage)", await p.evaluate(()=>localStorage.getItem("dd.yrIncludeDeleted"))==="0");
  // as after a reload: the page reads the choice from this browser again
  await p.evaluate(()=>{ yrDelPref=null; render(); }); await p.waitForTimeout(200);
  ok("...and read again from this browser it is still off", await p.evaluate(()=>document.getElementById("yrDelSw") && !document.getElementById("yrDelSw").checked) && await tile0(p)==="9");
  await p.focus("#yrDelSw"); await p.keyboard.press("Space"); await p.waitForTimeout(300);
  ok("keyboard: Space turns it on again", await tile0(p)==="10" && await p.evaluate(()=>localStorage.getItem("dd.yrIncludeDeleted"))==="1");
  // Move to trash: "Keep it in Year in review", ticked by default
  await p.evaluate(()=>openEditor("deal","y4")); await p.waitForSelector("#dealForm"); await p.waitForTimeout(100);
  await p.click('.drawer-f [data-act="del-deal"]'); await p.waitForTimeout(100);
  ok("Move to trash's confirmation has Keep it in Year in review, ticked", await p.evaluate(()=>{ const c=document.getElementById("trKeepReview"); return !!c && c.checked && c.closest("label").textContent.trim()==="Keep it in Year in review"; }));
  await p.click('.drawer-f [data-act="del-deal-yes"]'); await p.waitForTimeout(500);
  ok("ticked: the deal goes to the trash unmarked, and stays in the review, marked Deleted", await p.evaluate(()=>{ const a=window.__mock.store.archived_deals.y4; return !!a && a.doc.notForReview===undefined; }) && (await txt(p,"#yr_passed")).includes("Project Dune Deleted 15 Dec 2026") && await tile0(p)==="10");
  const before6=await p.evaluate(()=>JSON.parse(JSON.stringify(window.__mock.store.deals.y6)));
  await p.evaluate(()=>openEditor("deal","y6")); await p.waitForSelector("#dealForm"); await p.waitForTimeout(100);
  await p.click('.drawer-f [data-act="del-deal"]'); await p.waitForTimeout(100);
  await p.click("#trKeepReview"); await p.waitForTimeout(50);
  await p.click('.drawer-f [data-act="del-deal-yes"]'); await p.waitForTimeout(500);
  const a6=await p.evaluate(()=>window.__mock.store.archived_deals.y6||null);
  ok("unticked: the deal is marked notForReview first (one save), then moved to the trash", !!a6 && a6.doc.notForReview===true && await p.evaluate(()=>!window.__mock.store.deals.y6 && Object.values(window.__mock.store.archived_history).some(h=>h.record_id==="y6" && h.op==="update" && h.changes.notForReview && h.changes.notForReview.to===true)), a6 && a6.doc);
  ok("unticked: the mark is bookkeeping, not activity (the deal's last activity stays where it was)", a6 && a6.doc.activityAt===before6.doc.updatedAt && a6.doc.updatedAt>before6.doc.updatedAt, a6 && [a6.doc.activityAt, before6.doc.updatedAt]);
  ok("unticked: it leaves the review (back to 9: Fern out, Dune in)", await tile0(p)==="9" && !(await txt(p,"#view")).includes("Project Fern"), await tile0(p));
  // someone saved after the editor opened: nothing is marked and nothing moves
  await p.evaluate(()=>openEditor("deal","y7")); await p.waitForSelector("#dealForm"); await p.waitForTimeout(100);
  await p.evaluate(()=>window.__mock.otherSave("deals","y7",{nextStep:"Call the seller"},{notify:false}));
  await p.click('.drawer-f [data-act="del-deal"]'); await p.waitForTimeout(100); await p.click("#trKeepReview"); await p.click('.drawer-f [data-act="del-deal-yes"]'); await p.waitForTimeout(400);
  ok("unticked, but someone saved since the editor opened: nothing is marked or moved, and the footer says who", await p.evaluate(()=>!!window.__mock.store.deals.y7 && window.__mock.store.deals.y7.doc.notForReview===undefined && !window.__mock.store.archived_deals.y7)
    && /Corp Dev 1 saved this deal after you opened it, so nothing was moved\./.test(await txt(p,".drawer-f")), await txt(p,".drawer-f"));
  await p.keyboard.press("Escape"); await p.waitForTimeout(200);
  // restoring keeps the flag: Nettle comes back still left out; its editor says so, and Count it again counts it
  await p.evaluate(async()=>{ const e=Object.values(window.__mock.store.archives).find(a=>a.record_id==="z2" && !a.restored_at); const {error}=await S.sb.rpc("restore_archive",{entry_id:e.id}); if(error) throw new Error(error.message); await refetch("deals"); });
  await p.waitForTimeout(400);
  ok("restore keeps the flag: Nettle is back in the tracker, still marked, still left out; the small print counts it", await p.evaluate(()=>window.__mock.store.deals.z2.doc.notForReview===true && S.deals.some(d=>d.id==="z2"))
    && !(await txt(p,"#view")).includes("Project Nettle") && (await txt(p,"#yrSource")).includes("1 deal is marked Not counted in Year in review and left out."), await txt(p,"#yrSource"));
  await p.evaluate(()=>openEditor("deal","z2")); await p.waitForSelector("#dealForm"); await p.waitForTimeout(100);
  ok("its editor says Not counted in Year in review, with Count it again", (await txt(p,"#nfrBox")).startsWith("Not counted in Year in review.") && !!(await p.$('#nfrBox [data-act="nfr-count"]')));
  await p.click('#nfrBox [data-act="nfr-count"]'); await p.waitForTimeout(400);
  ok("Count it again: the mark is gone (a bookkeeping save), the line too, and the editor can still save", await p.evaluate(()=>window.__mock.store.deals.z2.doc.notForReview===undefined && !document.getElementById("nfrBox") && S.drawer && S.drawer.orig._v===window.__mock.store.deals.z2.updated_at) && (await txt(p,"#toastRoot"))==="Counted in Year in review again");
  await p.keyboard.press("Escape"); await p.waitForTimeout(300);
  ok("...and Nettle counts in the review again (10)", await tile0(p)==="10" && (await txt(p,"#yr_live")).includes("Project Nettle"), await tile0(p));
  ok("a live deal's editor shows no such line", await p.evaluate(()=>{ openEditor("deal","y1"); return !document.getElementById("nfrBox"); }));
  await p.keyboard.press("Escape"); await p.waitForTimeout(200);
  ok("What's new: an entry for Corp Dev only", await p.evaluate(()=>{ const e=WHATS_NEW.find(x=>x.title==="Deleted deals in Year in review"); return !!e && e===WHATS_NEW.filter(x=>x.title!=="Brief descriptions in Year in review")[0] && e.roles.join()==="corpdev" && wnCheck(WHATS_NEW).length===0; }));
  await p.close();
  // the browser refuses storage: the switch still works (on by default), nothing breaks
  p=await pg({deals:[...DEALS, ...MORE], hash:"#review", noStorage:true});
  await trashNow(p,["z1"]); await p.waitForTimeout(400);
  ok("no storage: on by default, deleted deals counted", await tile0(p)==="10" && await p.evaluate(()=>document.getElementById("yrDelSw").checked));
  await p.click("#yrDelSw"); await p.waitForTimeout(200);
  ok("no storage: the switch still turns them off for this page", await tile0(p)==="9");
  await p.close();
  // 0018 not run: one plain line, everything else works
  p=await pg({deals:[...DEALS, ...MORE], hash:"#review", no0018:true});
  await trashNow(p,["z1"]); await p.waitForTimeout(400);
  ok("without 0018: one plain line, no switch, the review as before (9, no Moss)", (await txt(p,"#yrDelNote"))==="Deleted deals aren't included yet: run supabase/migrations/0018_review_reads_trash.sql" && !(await p.$("#yrDelSw")) && await tile0(p)==="9" && !(await txt(p,"#view")).includes("Project Moss"), await txt(p,"#yrDelNote"));
  ok("without 0018: Move to trash still offers the tick (the mark is kept for when 0018 is run)", await p.evaluate(async()=>{ openEditor("deal","y1"); await new Promise(r=>setTimeout(r,100)); document.querySelector('.drawer-f [data-act="del-deal"]').click(); await new Promise(r=>setTimeout(r,100)); return !!document.getElementById("trKeepReview"); }));
  await p.close();
  // hostile text in a deleted deal stays text; 390px with the switch and the marks
  p=await pg({deals:[...DEALS, {id:"hz",codename:HOSTILE,target:HOSTILE,type:"Other",stage:"Dead",deadReason:"Other",outcomeNote:HOSTILE,createdAt:at("2026-10-10")}], hash:"#review", vp:{width:390,height:844}});
  await trashNow(p,["hz"]); await p.waitForTimeout(400);
  ok("hostile deleted deal: shown as text, marked, nothing runs", await p.evaluate(()=>window.__pwn===undefined && !document.querySelector("#view img") && document.getElementById("view").textContent.includes('<img src=x onerror="window.__pwn=1">')) && (await txt(p,"#yr_passed")).includes("Deleted 15 Dec 2026"));
  ok("390px with deleted deals and the switch: no sideways scroll", await noScroll(p) && !!(await p.$("#yrDelSw")));
  await p.screenshot({path:OUTDIR+"/yearreview-deleted-phone.png", fullPage:true});
  await p.evaluate(()=>{ openEditor("deal","y1"); }); await p.waitForTimeout(200); await p.click('.drawer-f [data-act="del-deal"]'); await p.waitForTimeout(100);
  ok("390px: the Move to trash confirmation with its tick, no sideways scroll", !!(await p.$("#trKeepReview")) && await noScroll(p));
  await p.close();

  // ---- 2c. Brief descriptions: under each deal's name, in Copy as text and on the passes slide
  const BIRCH_P="A made-up program administrator writing small commercial property in the Midwest. Founded in 2009 by two underwriters.";
  const LONG_P="A made-up specialty carrier writing "+"surplus lines property and casualty for small and mid-sized businesses ".repeat(4)+"across many states.";
  const DESC=DEALS.map(d=>d.id==="y2"?{...d, business:BIRCH_P}:d.id==="y7"?{...d, business:LONG_P}:d.id==="y6"?{...d, business:"Holds "+"x".repeat(240)}:d.id==="y5"?{...d, business:"Writes crop insurance."}:d.id==="y4"?{...d, business:HOSTILE}:d);
  const descOf=(p,id)=>p.evaluate(id=>{ const li=document.querySelector(`#view .yrlist li:has([data-id="${id}"])`), e=li&&li.querySelector(".yrdesc"); return e?{t:e.textContent, title:e.getAttribute("title"), next:e.nextElementSibling&&e.nextElementSibling.className, prev:e.previousElementSibling&&e.previousElementSibling.className}:null; }, id);
  p=await pg({deals:DESC, hash:"#review"});
  const b2=await descOf(p,"y2"), b7=await descOf(p,"y7"), b5=await descOf(p,"y5"), b4=await descOf(p,"y4");
  ok("brief: under the name (before the facts) in Why we passed, its first sentence, the full text as its tooltip", b2 && b2.t==="A made-up program administrator writing small commercial property in the Midwest." && b2.title===BIRCH_P && b2.next==="t2", b2);
  ok("brief: in Still live, cut to about 160 with the full text as its tooltip", b7 && b7.t.endsWith("…") && b7.t.length<=161 && b7.title===LONG_P.trim(), b7);
  ok("brief: in Closed and On hold; no tooltip where nothing is cut", b5 && b5.t==="Writes crop insurance." && b5.title===null && !!(await descOf(p,"y6")), b5);
  ok("brief: nothing for a deal with no Business description (no empty line)", !(await descOf(p,"y1")) && !(await descOf(p,"y8")) && (await p.$$("#view .yrdesc")).length===5);
  ok("brief: hostile text stays text, nothing runs", b4 && b4.t===HOSTILE && await p.evaluate(()=>window.__pwn===undefined && !document.querySelector("#view img") && !document.querySelector("#view script")), b4);
  await p.click('[data-act="yr-copy"]'); await p.waitForTimeout(200);
  const bcopy=await p.evaluate(()=>navigator.clipboard.readText());
  ok("brief: Copy as text adds it after the deal's name; deals without one unchanged", bcopy.includes("\n- Project Birch (Birch Example MGA): A made-up program administrator writing small commercial property in the Midwest. MGA / program, Internal,")
    && bcopy.includes("\n- Project Elm (Elm Example Insurance): Writes crop insurance. Acquisition") && bcopy.includes("\n- Project Alder (Alder Example Co): Acquisition, External, reached LOI") && bcopy.includes(HOSTILE+". Acquisition"), bcopy.slice(0,900));
  { const [dl3]=await Promise.all([p.waitForEvent("download",{timeout:30000}), p.click('[data-act="yr-pptx"]')]);
    const f3=path.join(OUTDIR,"yearreview-desc.pptx"); await dl3.saveAs(f3); const d3=path.join(OUTDIR,"yr-pptx-desc"); fs.rmSync(d3,{recursive:true,force:true}); fs.mkdirSync(d3); cp.execFileSync("unzip",["-q",f3,"-d",d3]);
    const u2=fs.readFileSync(path.join(d3,"ppt/slides/slide2.xml"),"utf8"), esx=s=>s.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&apos;");
    const para=t=>{ const i=u2.indexOf("<a:t>"+t+"</a:t>"); return i<0?"":u2.slice(u2.lastIndexOf("<a:p>",i), u2.indexOf("</a:p>",i)); };
    ok("brief pptx: each name on its line with its description under it in a smaller font (9pt)", !!para("Project Birch") && /sz="900"/.test(para("A made-up program administrator writing small commercial property in the Midwest.")) && /sz="1100"|<a:rPr lang="en-US"(?![^>]*sz=)/.test(para("Project Birch")) && u2.indexOf("Project Birch")<u2.indexOf("A made-up program administrator") && u2.indexOf("A made-up program administrator")<u2.indexOf("Project Alder"), [para("Project Birch"), para("A made-up program administrator writing small commercial property in the Midwest.")]);
    ok("brief pptx: hostile text escaped in the slide XML", !u2.includes(HOSTILE) && u2.includes(esx(HOSTILE)) && !/<script/i.test(u2));
    ok("brief pptx: the reasons and counts as before", u2.includes("Why we passed: 5 deals in 2026") && u2.includes("Reason not recorded") && u2.includes("Project Cedar")); }
  // a trashed deal keeps its description (Corp Dev, deleted deals included)
  await p.evaluate(async()=>{ const r=window.__mock.store.deals.y2; await S.sb.rpc("archive_deal",{deal_id:"y2", expected_updated_at:r.updated_at}); await refetch("deals"); }); await p.waitForTimeout(400);
  ok("brief: a deal moved to the trash keeps its description, marked Deleted", (await txt(p,"#yr_passed")).includes("Project Birch Deleted 15 Dec 2026") && (await txt(p,"#yr_passed .yrdel .yrdesc"))==="A made-up program administrator writing small commercial property in the Midwest.");
  await p.close();
  p=await pg({deals:DESC, hash:"#review", vp:{width:390,height:844}});
  ok("brief 390px: long descriptions wrap, no sideways scroll", await noScroll(p) && (await p.$$("#view .yrdesc")).length===5);
  await p.screenshot({path:OUTDIR+"/yearreview-desc-phone.png", fullPage:true});
  await p.close();
  p=await pg({deals:DESC, hash:"#review", ceo:true});
  ok("brief CEO: the same descriptions in the CEO's Year in review", ((await descOf(p,"y2"))||{}).t==="A made-up program administrator writing small commercial property in the Midwest." && (await p.$$("#view .yrdesc")).length===5);
  await p.click('[data-act="yr-copy"]'); await p.waitForTimeout(200);
  ok("brief CEO: and in Copy as text", (await p.evaluate(()=>navigator.clipboard.readText())).includes("(Birch Example MGA): A made-up program administrator"));
  ok("What's new: brief descriptions, one entry for Corp Dev (with the paste) and one for the CEO, at the top, well formed", await p.evaluate(()=>{ const e=WHATS_NEW.filter(x=>x.title==="Brief descriptions in Year in review"); return e.length===2 && WHATS_NEW.indexOf(e[0])===0 && WHATS_NEW.indexOf(e[1])===1 && e[0].roles.join()==="corpdev" && /Paste past deals/.test(e[0].text) && e[1].roles.join()==="ceo" && !/Paste past deals/.test(e[1].text) && wnCheck(WHATS_NEW).length===0; }));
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
  // the CEO and deleted deals: a deal in the trash (moved by Corp Dev) is never shown, and the page never asks for it
  p=await pg({ceo:true, hash:"#review", record:true});
  await p.evaluate(async()=>{ const M=window.__mock; M.store.profiles.u1.role="corpdev"; await S.sb.rpc("archive_deal",{deal_id:"y5", expected_updated_at:M.store.deals.y5.updated_at}); M.store.profiles.u1.role="ceo"; await refetch("deals"); });
  await p.waitForTimeout(400); await p.goto(BASE+"#review/2025"); await p.waitForTimeout(300); await p.goto(BASE+"#review"); await p.waitForTimeout(400);
  const ceoDel=await txt(p,"#view");
  ok("CEO: the deal in the trash is not in the review (8 looked at), no Deleted mark, no switch, no line about 0018", !!(await p.evaluate(()=>window.__mock.store.archived_deals.y5)) && await tile0(p)==="8" && !ceoDel.includes("Project Elm") && !ceoDel.includes("Deleted") && !(await p.$("#yrDelSw")) && !(await p.$("#yrDelNote")) && ceoDel.includes("deals now in the tracker (not the trash)."), ceoDel.slice(-300));
  await p.click('[data-act="yr-copy"]'); await p.waitForTimeout(200);
  ok("CEO: Copy as text has no deleted deal", !(await p.evaluate(()=>navigator.clipboard.readText())).includes("deleted"));
  ok("CEO: the page never asked for archived_deals (every request recorded), and holds none", await p.evaluate(()=>Array.isArray(window.__rd) && window.__rd.includes("deals") && !window.__rd.includes("archived_deals") && !S.yrDel));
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
