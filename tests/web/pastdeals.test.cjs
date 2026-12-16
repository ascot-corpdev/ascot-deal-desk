// Paste past deals (Year in review, Corp Dev only): a table of this year's deals, from Copilot or Excel, added in one go.
// The pure block (past-deals-begin/end) runs under Node: tab, Markdown and CSV pastes, header synonyms and ignored
// columns, Brief description (each synonym, an older table without it, "not stated", the cap), every outcome and furthest-stage mapping, reasons (valid, invalid, "not stated"), date forms and an ambiguous
// one, deal type and Internal / External, figures, a missing codename, duplicates against the tracker (Tidy up's rule,
// one-word names exactly) and within the paste. Then the page: the button and panel, the Copilot prompt (the README's
// text, Copy read back), the preview, unticking, a redraw keeping the box and the ticks, Add creating exactly the ticked
// rows with the right fields and createdAt (history written, no existing deal touched, no alert prompt), a failing
// insert mid-way, the deals in Year in review for their year, hostile text, the CEO (nothing shown; a forced insert is
// refused), What's new, forgetSession and 390px. Every deal, company, person and figure is made up.
process.env.TZ="Europe/London";   // as the browser below: a day's noon is the same instant in both
const OUTDIR=require("path").join(__dirname,"../out"); require("fs").mkdirSync(OUTDIR,{recursive:true});
const { chromium } = require("playwright"); const fs=require("fs"), path=require("path"), vm=require("vm");
const WEB=path.join(__dirname,"../../web"); const BASE="http://localhost:8123/";
const PAGE=fs.readFileSync(WEB+"/index.html","utf8");
const README=fs.readFileSync(path.join(__dirname,"../../README.md"),"utf8");
const MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8");
const MOCK_CEO=MOCK.replace('display_name:"Corp Dev 2", role:"corpdev"','display_name:"Dana Whitcombe", role:"ceo"');
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };
const cut=(a,b)=>{ const i=PAGE.indexOf(a), j=PAGE.indexOf(b,i); return i>0 && j>i ? PAGE.slice(i,j) : ""; };

const NOW=Date.parse("2026-12-16T12:00:00Z");
const at=s=>new Date(s+"T12:00:00").getTime();
const HOSTILE=`<img src=x onerror="window.__pwn=1">"'&<script>window.__pwn=2</script>`;
const HEAD=["Company or project","Brief description","Codename","First seen","From","Deal type","Internal / External","Furthest stage reached","Outcome","Reason we passed","Date we passed","Outcome note","Valuation","Evidence"];

// ---- 1. The pure block, under Node, with Tidy up's own name rule
const X=(()=>{ const ctx=vm.createContext({});
  const src=[PAGE.match(/^const TYPES = .*$/m)[0], PAGE.match(/^const DEAD_REASONS=.*$/m)[0], cut("const TD_CO_WORDS","const tdOk"), cut("/* A name to compare","const tdPerson"),
    cut("// past-deals-begin","// past-deals-end")].join("\n");
  vm.runInContext(src+"\n;this.X={ypBuild, ypDate, ypMoney, ypApply, ypMix, ypMixText, ypPasted, ypLooksPasted, YP_PROMPT, tdNorm, tdSame, TYPES, DEAD_REASONS};", ctx); return ctx.X; })();
const TRACKER=[{id:"t1",codename:"Project Alder",target:"Alder Example Co"},{id:"t2",codename:"Project Birch",target:"Birch Example MGA"},{id:"t3",codename:"Project Pinecone",target:"Cedar Example Partners"}];
const CTX={reasons:X.DEAD_REASONS, types:X.TYPES, deals:TRACKER, norm:X.tdNorm, same:X.tdSame};
const tsv=rows=>rows.map(r=>r.join("\t")).join("\n");
const HEAD_OLD=HEAD.filter(h=>h!=="Brief description");   // the header before Brief description was added
const row=o=>HEAD.map(h=>o[h]??"");
const one=(o,ctx)=>X.ypBuild(tsv([HEAD,row(o)]), ctx||CTX).rows[0];
{
  ok("node: the block is there and self-contained", typeof X.ypBuild==="function" && X.YP_PROMPT.length>500);
  // tab-separated, with Copilot's sentence before it, every column
  const T=X.ypBuild("Here is the table you asked for:\n"+tsv([HEAD,
    row({"Company or project":"Willow Example Re","Codename":"Project Willow","First seen":"2026-03-03","From":"Example Bank One","Deal type":"Acquisition","Internal / External":"External",
      "Furthest stage reached":"LOI","Outcome":"Passed","Reason we passed":"Price / valuation","Date we passed":"2026-05-20","Outcome note":"Seller wanted too much","Valuation":"140","Evidence":"Re: Project Willow bids, 2026-05-20"})]), CTX);
  const w=T.rows[0];
  ok("tab: read as tab-separated, the sentence before the header left out", T.format==="tab" && T.rows.length===1 && T.ignored.length===0, T);
  ok("tab: every field as it will be saved", JSON.stringify(w.deal)===JSON.stringify({codename:"Project Willow",target:"Willow Example Re",business:"",type:"Acquisition",track:"Acquire",stage:"Dead",ev:140,gwp:"",sellsideAdvisor:"Example Bank One",deadReason:"Price / valuation",outcomeDate:"2026-05-20",outcomeNote:"Seller wanted too much. Furthest stage reached: LOI. Source: Re: Project Willow bids, 2026-05-20"})
    && w.first==="2026-03-03" && w.on && !w.warns.length && !w.dup && !w.twin, w);
  // Markdown, bold cells, an escaped pipe, a closing sentence
  const M=X.ypBuild(`| Company | Project | Date first seen | Bank | Type | Add / Acquire | Stage | Outcome | Reason dropped | Outcome date | Notes | EV | Target GWP | Evidence | Lead |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **Rowan Example \\| Sons** | Project Rowan | 3 Mar 2026 | Example Bank Two | MGA | Add | Diligence | Closed | not stated | Nov 1, 2026 | Signed | $1.2bn | 45 | Email of 1 Nov | Person Q |

Let me know if you need anything else.`, CTX);
  const r=M.rows[0];
  ok("markdown: synonyms for every header; the unknown Lead column listed as ignored; the closing sentence skipped", M.format==="md" && M.rows.length===1 && JSON.stringify(M.ignored)==='["Lead"]' && M.skipped===0, M);
  ok("markdown: cells read (bold and an escaped pipe), dates in other forms, $1.2bn as $1,200M", r.deal.target==="Rowan Example | Sons" && r.deal.codename==="Project Rowan" && r.first==="2026-03-03" && r.deal.outcomeDate==="2026-11-01"
    && r.deal.ev===1200 && r.deal.gwp===45 && r.deal.type==="MGA / program" && r.deal.track==="Add" && r.deal.stage==="Closed" && r.deal.sellsideAdvisor==="Example Bank Two" && r.deal.outcomeNote==="Signed. Furthest stage reached: Diligence. Source: Email of 1 Nov" && !r.warns.length, r);
  // CSV with quoting
  const C=X.ypBuild(`Target,Codename,First seen,Outcome,Why,Valuation
"Spruce Example, Inc",Project Spruce,2026-04-04,dropped,"Too small,
not core",not stated
Fir Example Co,Project Fir,2026-05-05,on hold,,`, CTX);
  ok("csv: quoted commas and a line break inside a cell; rows keep their line", C.format==="csv" && C.rows.length===2 && C.rows[0].deal.target==="Spruce Example, Inc" && C.rows[0].deal.outcomeNote==="Too small, not core." && C.rows[0].deal.ev==="" && C.rows[1].line===4 && C.rows[1].deal.stage==="On hold", C);
  // outcomes
  const st=(o,f)=>one({"Company or project":"Oak Example Co","Codename":"Project Oak","First seen":"2026-01-02","Outcome":o,"Furthest stage reached":f||""});
  ok("outcome: passed, dropped, declined (any case) are Dead", ["Passed","DROPPED","declined"].every(o=>st(o).deal.stage==="Dead"));
  ok("outcome: closed is Closed; on hold is On hold", st("Closed").deal.stage==="Closed" && st("On hold").deal.stage==="On hold");
  ok("outcome: still live goes to the furthest stage: teaser, NDA, LOI, diligence", st("Still live","Teaser").deal.stage==="Screening" && st("live","NDA").deal.stage==="NDA signed" && st("Still live","LOI").deal.stage==="LOI" && st("Still live","Due diligence").deal.stage==="Diligence"
    && JSON.stringify(st("Still live","NDA").warns)==='["This adds the deal to your live pipeline. Tick it only if the deal is still live."]');
  ok("outcome: still live is unticked by default (it can be ticked), saved as live; passed, closed and on hold are ticked", !st("Still live","NDA").on && st("Still live","NDA").as==="live" && ["Passed","Closed","On hold"].every(o=>st(o).on && st(o).as));
  const io=st("Still live","IOI"), ci=st("Still live","CIM");
  ok("outcome: still live at CIM or IOI is Screening, with the stage noted and said", io.deal.stage==="Screening" && io.deal.outcomeNote==="Furthest stage reached: IOI." && io.warns.some(x=>/no IOI stage/.test(x)) && ci.deal.stage==="Screening" && ci.deal.outcomeNote==="Furthest stage reached: CIM.", [io,ci]);
  ok("outcome: still live at a stage that isn't one, Screening and said", st("Still live","Board paper").deal.stage==="Screening" && st("Still live","Board paper").warns.some(x=>/isn't a tracker stage/.test(x)));
  // not stated, missing or not recognised: never live by default; no Save as, unticked, and said plainly
  const unclear=[st("Maybe","LOI"), st("",""), st("not stated","NDA"), st("TBC","")];
  ok("outcome: not recognised, missing or not stated: no Save as, no stage, unticked", unclear.every(x=>x.as==="" && x.deal.stage==="" && !x.on && !x.bad), unclear.map(x=>[x.as,x.deal.stage,x.on]));
  ok("outcome: the warning says to choose Save as before it can be ticked", unclear[0].warns[0]===`Outcome "Maybe" wasn't recognised. Choose Save as (passed, on hold, closed or live) before this row can be ticked.`
    && unclear.slice(1).every(x=>x.warns[0]==="No outcome given. Choose Save as (passed, on hold, closed or live) before this row can be ticked."), unclear.map(x=>x.warns[0]));
  ok("outcome: unclear rows count nowhere in the summary", X.ypMix(unclear).n===0 && X.ypMixText(unclear)==="Nothing ticked to add yet.");
  // Save as: choosing for an unclear row, and correcting a recognised one
  const mb=X.ypApply(st("Maybe","LOI"), "Dead");
  ok("Save as passed: Dead, the warning says it's saved as chosen, the furthest stage in the note", mb.as==="Dead" && mb.deal.stage==="Dead" && mb.warns[0]===`Outcome "Maybe" wasn't recognised. It is saved as you chose under Save as.` && mb.deal.outcomeNote==="Furthest stage reached: LOI.", mb);
  const ml=X.ypApply(st("not stated","LOI"), "live");
  ok("Save as live: at the furthest stage, with the live pipeline warning", ml.deal.stage==="LOI" && ml.warns.includes("This adds the deal to your live pipeline. Tick it only if the deal is still live."), ml);
  const rr=one({"Company or project":"Oak Example Co","Codename":"Project Oak","First seen":"2026-01-02","Outcome":"Still live","Reason we passed":"Strategic fit","Date we passed":"2026-02-02","Furthest stage reached":"IOI"});
  ok("a live row with a reason: left out while live", rr.deal.deadReason==="" && rr.deal.outcomeDate==="" && rr.deal.stage==="Screening" && rr.deal.outcomeNote==="Furthest stage reached: IOI.");
  X.ypApply(rr, "Dead");
  ok("the same row saved as passed: the reason and date we passed kept, the live warnings gone", rr.deal.stage==="Dead" && rr.deal.deadReason==="Strategic fit" && rr.deal.outcomeDate==="2026-02-02" && !rr.warns.some(w=>/live pipeline|isn't passed|no IOI stage/.test(w)) && rr.deal.outcomeNote==="Furthest stage reached: IOI.", rr);
  X.ypApply(rr, "On hold");
  ok("and as on hold: no reason or date, both said", rr.deal.stage==="On hold" && rr.deal.deadReason==="" && rr.deal.outcomeDate==="" && rr.warns.some(w=>/isn't passed, so the reason/.test(w)) && rr.warns.some(w=>/date was left out/.test(w)));
  // the summary before adding
  const mix=[...Array(10)].map(()=>({on:true,as:"Dead"})).concat([{on:true,as:"On hold"},{on:true,as:"On hold"},{on:true,as:"live"},{on:true,as:"live"},{on:false,as:"Closed"},{on:true,as:"",bad:""},{on:true,as:"Dead",bad:"x"}]);
  ok("summary: Add 14 deals: 10 passed, 2 on hold, 2 live (unticked, unchosen and bad rows left out)", X.ypMixText(mix)==="Add 14 deals: 10 passed, 2 on hold, 2 live. The live ones join your live pipeline." && X.ypMix(mix).n===14, X.ypMixText(mix));
  ok("summary: closed counted; one live said in the singular; nothing live says nothing about the pipeline", X.ypMixText([{on:true,as:"Closed"},{on:true,as:"live"}])==="Add 2 deals: 1 closed, 1 live. The live one joins your live pipeline." && X.ypMixText([{on:true,as:"Dead"}])==="Add 1 deal: 1 passed.");
  // reasons
  const rs=x=>one({"Company or project":"Oak Example Co","Codename":"Project Oak","First seen":"2026-01-02","Outcome":"Passed","Reason we passed":x});
  ok("reason: one of the seven, any case", rs("STRATEGIC FIT").deal.deadReason==="Strategic fit" && !rs("STRATEGIC FIT").warns.length);
  ok("reason: anything else is left empty and said", rs("Too pricey").deal.deadReason==="" && rs("Too pricey").warns.some(x=>/Reason "Too pricey" isn't one of the tracker's reasons/.test(x)));
  ok("reason: not stated leaves it empty quietly", rs("not stated").deal.deadReason==="" && !rs("not stated").warns.length);
  const lr=one({"Company or project":"Oak Example Co","Codename":"Project Oak","First seen":"2026-01-02","Outcome":"Still live","Reason we passed":"Other","Date we passed":"2026-02-02"});
  ok("reason and date we passed on a live deal: left out and said", lr.deal.deadReason==="" && lr.deal.outcomeDate==="" && lr.warns.some(x=>/isn't passed, so the reason/.test(x)) && lr.warns.some(x=>/date was left out/.test(x)), lr.warns);
  // dates
  const D=s=>X.ypDate(s);
  ok("dates: YYYY-MM-DD, 3 Mar 2026, Mar 3, 2026, 3rd March 2026", D("2026-03-03").iso==="2026-03-03" && D("3 Mar 2026").iso==="2026-03-03" && D("Mar 3, 2026").iso==="2026-03-03" && D("3rd March 2026").iso==="2026-03-03");
  ok("dates: 25/03/2026 and 03/25/2026 can only be one way", D("25/03/2026").iso==="2026-03-25" && !D("25/03/2026").ambiguous && D("03/25/2026").iso==="2026-03-25" && !D("03/25/2026").ambiguous);
  ok("dates: 03/04/2026 is read day first and flagged; 04/04/2026 isn't", D("03/04/2026").iso==="2026-04-03" && D("03/04/2026").ambiguous && !D("04/04/2026").ambiguous);
  ok("dates: not a date, or not real, is bad; empty or not stated is none", D("2026-02-30").bad && D("soon").bad && D("")===null && D("not stated")===null);
  const amb=one({"Company or project":"Oak Example Co","First seen":"03/04/2026","Outcome":"Passed","Date we passed":"04/05/2026"});
  ok("dates: the ambiguous ones say how they were read", amb.first==="2026-04-03" && amb.deal.outcomeDate==="2026-05-04" && amb.warns.some(x=>x==="First seen 03/04/2026 could be read either way round; it was read day first, as 3 Apr 2026.") && amb.warns.some(x=>/Date we passed 04\/05\/2026 .*4 May 2026/.test(x)), amb.warns);
  ok("dates: no first seen, or an unreadable one, counts as added today and says so", one({"Company or project":"Oak Example Co","Outcome":"Passed"}).warns.some(x=>/No first seen date/.test(x)) && one({"Company or project":"Oak Example Co","First seen":"spring","Outcome":"Passed"}).warns.some(x=>/First seen "spring" isn't a date/.test(x)));
  // codename
  const nc=one({"Company or project":"Oak Example Co","First seen":"2026-01-02","Outcome":"Passed"});
  ok("no codename: the company name is used, and said", nc.deal.codename==="Oak Example Co" && nc.warns.some(x=>/company name is used as the codename/.test(x)));
  const nn=one({"First seen":"2026-01-02","Outcome":"Passed"});
  ok("no company and no codename: can't be added, unticked", nn.bad && !nn.on);
  // type, track, figures
  const tt=one({"Company or project":"Oak Example Co","Codename":"Project Oak","First seen":"2026-01-02","Outcome":"Passed","Deal type":"Bolt-on","Internal / External":"Both","Valuation":"120-150"});
  ok("deal type and Internal / External not recognised: left empty and said", tt.deal.type==="" && tt.deal.track==="" && tt.warns.some(x=>/Deal type "Bolt-on"/.test(x)) && tt.warns.some(x=>/Internal \/ External "Both"/.test(x)), tt.warns);
  ok("track: Internal and Add are Add; External, Acquire and Acquired are Acquire", ["Internal","add"].every(v=>one({"Company or project":"O","Internal / External":v}).deal.track==="Add") && ["External","Acquire","Acquired"].every(v=>one({"Company or project":"O","Internal / External":v}).deal.track==="Acquire"));
  ok("valuation: a range takes the first figure and says so; words alone are left empty", tt.deal.ev===120 && tt.warns.some(x=>/more than one figure; the first, \$120M/.test(x)) && one({"Company or project":"O","Valuation":"about right"}).deal.ev==="" && one({"Company or project":"O","Valuation":"about right"}).warns.some(x=>/has no figure/.test(x)) && X.ypMoney("$250k").n===0.25);
  // the same deal: in the tracker, and within the paste
  const dup=(c,k)=>one({"Company or project":c||"","Codename":k||"","First seen":"2026-01-02","Outcome":"Passed"});
  ok("duplicate: the same company (company words aside) is already in the tracker, unticked", dup("Alder Example Company").dup && dup("Alder Example Company").dup.id==="t1" && dup("Alder Example Company").dup.name==="Project Alder" && !dup("Alder Example Company").on);
  ok("duplicate: the same codename (Project aside)", dup("","Alder").dup && dup("","Alder").dup.id==="t1");
  ok("duplicate: a longer name holding the shorter one as whole words, as Tidy up", dup("Cedar Example").dup && dup("Cedar Example").dup.id==="t3");
  ok("duplicate: a one-word name must match exactly", !dup("","Cedar").dup && dup("","Cedar").on && !dup("Gale").dup && !dup("Alderwood Example Co").dup);
  const tw=X.ypBuild(tsv([HEAD, row({"Company or project":"Pine Example Co","First seen":"2026-01-02","Outcome":"Passed"}), row({"Company or project":"Elm Example Co","Outcome":"Passed"}), row({"Company or project":"PINE Example Co.","First seen":"2026-02-02","Outcome":"Passed"})]), CTX);
  ok("duplicate within the paste: the later row points to the first and is unticked", tw.rows[2].twin===1 && !tw.rows[2].on && tw.rows[0].on && !tw.rows[0].twin && tw.rows[1].on, tw.rows.map(x=>[x.twin,x.on]));
  // Recently pasted deals: the marked ones by batch, and the earlier version's fingerprint
  const DAY=86400e3, base={bankerIds:[], links:[], stage:"Screening"};
  const PD=[
    {id:"m1", ...base, codename:"Project Marked One", createdAt:at("2026-02-01"), updatedAt:NOW-3600e3, pastedAt:NOW-7200e3, pastedBatch:"pA"},
    {id:"m2", ...base, codename:"Project Marked Two", stage:"Dead", createdAt:at("2026-02-02"), updatedAt:NOW, pastedAt:NOW-7200e3, pastedBatch:"pA"},
    {id:"m3", ...base, codename:"Project Marked Three", createdAt:at("2026-03-03"), pastedAt:NOW-3600e3, pastedBatch:"pB"},
    {id:"s1", ...base, codename:"Project Sourced", createdAt:at("2026-01-05"), updatedAt:NOW-90*DAY, outcomeNote:"Too small. Source: Re: teaser, 2026-01-05"},
    {id:"f1", ...base, codename:"Project Fresh", createdAt:at("2026-04-04"), updatedAt:NOW-3*DAY},
    {id:"h1", ...base, codename:"Project Hist Same", createdAt:at("2026-05-05"), updatedAt:NOW-40*DAY},
    {id:"h2", ...base, codename:"Project Hist Edited", createdAt:at("2026-05-06"), updatedAt:NOW-2*DAY},
    {id:"o1", ...base, codename:"Project By Hand Banker", createdAt:at("2026-06-06"), updatedAt:NOW-2*DAY, bankerIds:["b1"], outcomeNote:"Source: a call"},
    {id:"o2", ...base, codename:"Project By Hand Step", createdAt:at("2026-06-07"), updatedAt:NOW-2*DAY, nextStep:"Call the seller"},
    {id:"o3", ...base, codename:"Project By Hand Team", createdAt:at("2026-06-08"), updatedAt:NOW-2*DAY, teamIds:["u2"]},
    {id:"o4", ...base, codename:"Project By Hand Link", createdAt:at("2026-06-09"), updatedAt:NOW-2*DAY, links:[{url:"https://example.com"}]},
    {id:"o5", ...base, codename:"Project Not Noon", createdAt:at("2026-06-10")+60e3, updatedAt:NOW-2*DAY},
    {id:"o6", ...base, codename:"Project Old Quiet", createdAt:at("2026-01-10"), updatedAt:NOW-30*DAY},
    {id:"o7", ...base, codename:"Project Same Day", createdAt:at("2026-12-16"), updatedAt:at("2026-12-16")+3600e3},
  ];
  const INS={h1:NOW-40*DAY+20e3, h2:at("2026-05-06")+5e3};
  const PL=X.ypPasted(PD, INS, NOW);
  ok("pasted: the marked deals by batch, newest batch first, live ones first in a batch", JSON.stringify(PL.batches.map(b=>[b.batch, b.at, b.deals.map(d=>d.id)]))===JSON.stringify([["pB",NOW-3600e3,["m3"]],["pA",NOW-7200e3,["m1","m2"]]]), PL.batches);
  ok("pasted: the earlier version's deals by fingerprint (a Source in the note; unchanged by history; fresh with no history)", JSON.stringify(PL.probable.map(d=>d.id).sort())===JSON.stringify(["f1","h1","s1"]), PL.probable.map(d=>d.id));
  ok("pasted: not ordinary deals (a banker, a next step, a team, a link, not at noon, quiet for a month, edited since its insert, or made today)", ["o1","o2","o3","o4","o5","o6","h2","o7"].every(id=>!PL.probable.some(d=>d.id===id)));
  ok("pasted: with no history read, the fallback decides (h1 is too old, h2 is fresh)", JSON.stringify(X.ypPasted(PD, null, NOW).probable.map(d=>d.id).sort())===JSON.stringify(["f1","h2","s1"]));
  ok("pasted: a deal's own history wins over the fallback; within a minute counts", X.ypLooksPasted({...base, id:"z", createdAt:at("2026-05-05"), updatedAt:NOW-DAY}, {z:NOW-DAY-59e3}, NOW) && !X.ypLooksPasted({...base, id:"z", createdAt:at("2026-05-05"), updatedAt:NOW-DAY}, {z:NOW-DAY-61e3}, NOW));
  // what isn't a table
  ok("no header row: said plainly", /Couldn't find a header row/.test(X.ypBuild("Just some words\nand more", CTX).error));
  ok("a header and nothing under it: said plainly", /no deals under it/.test(X.ypBuild(tsv([HEAD]), CTX).error));
  ok("an empty box: said plainly", /Paste the table/.test(X.ypBuild("  ", CTX).error));
  ok("hostile text stays text in the block (the page escapes it)", one({"Company or project":HOSTILE}).deal.target===HOSTILE.replace(/\s+/g," "));
  // Brief description: into the deal's Business description
  const BD="A made-up specialty insurer writing marine cargo and inland marine for mid-sized shippers in the US. It also runs a small program business.";
  for(const h of ["Brief description","Description","Business description","What the company does","Business","BRIEF DESCRIPTION"]){
    const T=X.ypBuild(tsv([["Company or project",h,"Codename","First seen","Outcome"],["Oak Example Co",BD,"Project Oak","2026-01-02","Passed"]]), CTX);
    ok(`brief description: the column "${h}" is read into business`, T.rows && T.rows[0].deal.business===BD && !T.ignored.length && !T.rows[0].warns.length, T); }
  const md=X.ypBuild(`| Company | What the company does | Codename | Outcome |\n|---|---|---|---|\n| Oak Example Co | Writes **marine** cargo \\| inland | Project Oak | Passed |`, CTX);
  ok("brief description: read from a Markdown table too (an escaped pipe kept)", md.format==="md" && md.rows[0].deal.business==="Writes **marine** cargo | inland", md.rows&&md.rows[0].deal);
  const old=X.ypBuild(tsv([HEAD_OLD, HEAD_OLD.map(h=>({"Company or project":"Oak Example Co","Codename":"Project Oak","First seen":"2026-01-02","Outcome":"Passed","Reason we passed":"Other"})[h]||"")]), CTX);
  ok("brief description: a table without the column (an older paste) still works, business empty", old.format==="tab" && old.rows.length===1 && old.rows[0].deal.business==="" && old.rows[0].deal.codename==="Project Oak" && old.rows[0].deal.deadReason==="Other" && old.rows[0].on && !old.ignored.length, old);
  ok("brief description: not stated (or n/a, unknown) leaves business empty, quietly", ["not stated","Not stated","n/a","unknown",""].every(v=>{ const x=one({"Company or project":"Oak Example Co","Brief description":v,"Outcome":"Passed"}); return x.deal.business==="" && !x.warns.some(w=>/escription/.test(w)); }));
  const long=one({"Company or project":"Oak Example Co","Brief description":"Writes cargo.\u2028And  more.  "+"x".repeat(900),"Outcome":"Passed"});
  ok("brief description: cleaned (a line separator and runs of spaces) and capped at the editor's limit (600)", long.deal.business.length===600 && long.deal.business.startsWith("Writes cargo. And more. x") && PAGE.includes("const ALERT_TEXT_MAX=600;") && /business:600\b/.test(cut("// past-deals-begin","// past-deals-end")), long.deal.business.length);
  ok("brief description: hostile text stays text in the block", one({"Company or project":"O","Brief description":HOSTILE}).deal.business===HOSTILE.replace(/\s+/g," "));
  // the prompt
  ok("the Copilot prompt: Brief description right after Company or project, with its rule; every other rule as before", HEAD[1]==="Brief description" && X.YP_PROMPT.includes("\nCompany or project | Brief description | Codename | First seen |")
    && X.YP_PROMPT.includes(`\n- Company or project: the target company's name, or the project's description if the company isn't named.\n- Brief description: one or two sentences on what the company does (its business, products and markets), from the emails; "not stated" if the emails don't say.\n- Codename: the project name`)
    && (X.YP_PROMPT.match(/^- /gm)||[]).length===14);
  ok("the Copilot prompt asks for exactly the headers, in order, YYYY-MM-DD dates, the seven reasons and not stated", X.YP_PROMPT.includes("\n"+HEAD.join(" | ")+"\n") && X.YP_PROMPT.includes("YYYY-MM-DD")
    && X.YP_PROMPT.includes("exactly one of "+X.DEAD_REASONS.join(", ")+".") && X.YP_PROMPT.includes('"not stated"') && !X.YP_PROMPT.includes("—"));
  ok("README: the same prompt word for word, under Year in review", README.includes("```\n"+X.YP_PROMPT+"\n```") && README.indexOf(X.YP_PROMPT)>README.indexOf("- **Year in review (Corp Dev and the CEO):**") && README.indexOf(X.YP_PROMPT)<README.indexOf("- **Internal and External:**"));
}

// ---- 2. The page
const SEED_DEALS=[
  {id:"y1",codename:"Project Alder",target:"Alder Example Co",type:"Acquisition",stage:"Dead",deadReason:"Strategic fit",outcomeDate:"2026-06-10",ev:120,createdAt:at("2026-03-01")},
  {id:"y2",codename:"Project Gale",target:"Gale Example Specialty",type:"Acquisition",stage:"LOI",ev:200,createdAt:at("2026-07-01")},
];
const PASTE_ROWS=[
  {"Company or project":"Willow Example Re","Brief description":"A made-up specialty reinsurer writing property catastrophe cover in North America.","Codename":"Project Willow","First seen":"2026-03-03","From":"Example Bank One","Deal type":"Acquisition","Internal / External":"External","Furthest stage reached":"LOI","Outcome":"Passed","Reason we passed":"Price / valuation","Date we passed":"2026-05-20","Outcome note":"Seller wanted too much","Valuation":"140","Evidence":"Re: Project Willow bids, 2026-05-20"},
  {"Company or project":"Alder Example Co","Codename":"Project Alder","First seen":"2026-03-01","Outcome":"Passed"},
  {"Company or project":"Poplar Example MGA","Brief description":"not stated","Codename":"not stated","First seen":"5 Feb 2026","From":"Example Bank Two","Deal type":"MGA","Internal / External":"Internal","Furthest stage reached":"NDA","Outcome":"Still live","Reason we passed":"not stated","Valuation":"not stated"},
  {"Company or project":"Fail Example Co","Codename":"Project Fail","First seen":"2026-06-01","Deal type":"Acquisition","Furthest stage reached":"Teaser","Outcome":"Declined","Reason we passed":"Strategic fit","Date we passed":"2026-06-15"},
  {"Company or project":HOSTILE,"Brief description":"Hostile "+HOSTILE,"Codename":"Project Hostile "+HOSTILE,"First seen":"2026-07-07","Deal type":"Other","Furthest stage reached":"Teaser","Outcome":"dropped","Reason we passed":"Other","Date we passed":"2026-08-08","Outcome note":HOSTILE},
  {"Company or project":"Poplar Example MGA","Codename":"not stated","First seen":"2026-02-05","Outcome":"Still live"},
  {"Company or project":"","Codename":"","First seen":"2026-01-01","Outcome":"Passed"},
  {"Company or project":"Larch Example Holdings","Codename":"Project Larch","First seen":"2025-11-02","Deal type":"Acquisition","Internal / External":"Internal","Furthest stage reached":"Diligence","Outcome":"Closed","Date we passed":"2025-12-01","Outcome note":"Closed after diligence","Valuation":"75"},
  {"Company or project":"Spruce Example","Codename":"Project Spruce","First seen":"2026-04-04","Outcome":"Passed"},
];
const PASTE=tsv([[...HEAD,"Lead"], ...PASTE_ROWS.map(o=>[...row(o), "Lead Person Zed"])]);

(async()=>{
  const b=await chromium.launch(); const errs=[], stray=[];
  async function pg(opts={}){
    const ctx=await b.newContext({viewport:opts.vp||{width:1440,height:900}, timezoneId:"Europe/London"});
    await ctx.grantPermissions(["clipboard-read","clipboard-write"],{origin:"http://localhost:8123"});
    const p=await ctx.newPage(); p.on("pageerror",e=>errs.push(String(e)));
    await p.clock.setFixedTime(new Date(NOW));
    await ctx.route("**/*",r=>{ const u=r.request().url();
      if(u.includes("/functions/v1/")) return r.fulfill({status:404,contentType:"application/json",body:'{"code":"NOT_FOUND"}'});
      if(/supabase\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:opts.ceo?MOCK_CEO:MOCK});
      if(/config\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:'window.DEALDESK_CONFIG={supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k"};'});
      if(u.startsWith(BASE)) return r.fulfill({contentType:"text/html",body:PAGE});
      stray.push(u); return r.fulfill({status:404,body:""}); });
    const seed=(opts.deals||SEED_DEALS).map(d=>{ const {id,...doc}=d; return ["deals",id,{bankerIds:[],links:[],updatedAt:NOW-86400e3,...doc}]; });
    await p.addInitScript(s=>{ window.__seed=s; },seed);
    if(opts.init) await p.addInitScript(opts.init);
    await p.goto(BASE+(opts.hash||"#review")); await p.waitForTimeout(500);
    return p; }
  const txt=(p,sel)=>p.textContent(sel).then(t=>(t||"").replace(/\s+/g," ").trim()).catch(()=>"");
  const rowTxt0=(p,i)=>txt(p,`#ypPanel tbody tr[data-row="${i}"]`);
  const noScroll=p=>p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1);
  const ticks=p=>p.$$eval("#ypPanel input[data-yp]",es=>es.map(e=>(e.checked?"x":"-")+(e.disabled?"d":"")).join(""));

  // ---- Corp Dev
  let p=await pg();
  ok("the button: Paste past deals in Year in review's controls, closed", (await txt(p,"#ypOpen"))==="Paste past deals" && (await p.getAttribute("#ypOpen","aria-expanded"))==="false" && !(await p.$("#ypPanel")));
  await p.click("#ypOpen"); await p.waitForTimeout(150);
  ok("it opens the panel, focus in the box", !!(await p.$("#ypPanel")) && (await p.getAttribute("#ypOpen","aria-expanded"))==="true" && await p.evaluate(()=>document.activeElement.id==="yp_text"));
  // the Copilot prompt
  await p.click('[data-act="yp-prompt"]'); await p.waitForTimeout(100);
  ok("Copilot prompt: shown in full, the same text as the README", (await p.textContent("#ypPromptText"))===X.YP_PROMPT && (await p.getAttribute("#ypPromptBtn","aria-expanded"))==="true");
  await p.click('[data-act="yp-copy-prompt"]'); await p.waitForTimeout(150);
  ok("Copilot prompt: Copy puts it on the clipboard", (await p.evaluate(()=>navigator.clipboard.readText()))===X.YP_PROMPT && (await txt(p,"#toastRoot"))==="Copilot prompt copied");
  await p.click('[data-act="yp-prompt"]'); await p.waitForTimeout(100);
  ok("Copilot prompt: hidden again", !(await p.$("#ypPromptText")));
  // an empty box, then the paste
  await p.click('[data-act="yp-read"]'); await p.waitForTimeout(100);
  ok("Preview with an empty box says so", (await txt(p,"#toastRoot"))==="Paste the table into the box first." && !(await p.$("#ypSum")));
  await p.fill("#yp_text", PASTE); await p.click('[data-act="yp-read"]'); await p.waitForTimeout(200);
  ok("preview: one row per pasted line, focus on its summary", (await p.$$("#ypPanel tbody tr")).length===9 && await p.evaluate(()=>document.activeElement.id==="ypSum"));
  ok("preview: says the format, the rows already in the tracker and the ignored Lead column", /^9 rows read \(tab-separated\)\..*1 row is already in the tracker and unticked\..*Columns ignored: Lead\./.test(await txt(p,"#ypSum")), await txt(p,"#ypSum"));
  ok("preview: ticked by default except the duplicate, the still-live row, the repeat and the row with no name (which can't be ticked)", (await ticks(p))==="x--xx--dxx", await ticks(p));
  ok("preview: the summary counts what will be added, by how", (await txt(p,"#ypMix"))==="Add 5 deals: 4 passed, 1 closed.", await txt(p,"#ypMix"));
  ok("preview: says the still-live rows (one a repeat) are unticked", /2 rows are still live and unticked; tick them only to add them to your live pipeline\./.test(await txt(p,"#ypSum")), await txt(p,"#ypSum"));
  ok("preview: each row has Save as, set from its outcome", JSON.stringify(await p.$$eval("#ypPanel select[data-yp-as]",es=>es.map(e=>e.value)))===JSON.stringify(["Dead","Dead","live","Dead","Dead","live","Closed","Dead"]) && (await p.$$("#ypPanel select[data-yp-as] option[value='']")).length===0);
  ok("preview: the still-live row warns it adds to the live pipeline", (await rowTxt0(p,2)).includes("This adds the deal to your live pipeline. Tick it only if the deal is still live."));
  const rowTxt=i=>txt(p,`#ypPanel tbody tr[data-row="${i}"]`);
  ok("preview: how a row will be saved", (await rowTxt(0)).includes("Project Willow") && (await rowTxt(0)).includes("Dead") && (await rowTxt(0)).includes("3 Mar 2026") && (await rowTxt(0)).includes("20 May 2026") && (await rowTxt(0)).includes("Price / valuation") && (await rowTxt(0)).includes("EV $140M") && (await rowTxt(0)).includes("External") && (await rowTxt(0)).includes("Ready"), await rowTxt(0));
  ok("preview: the brief description under the deal's name; none where not stated", (await txt(p,'#ypPanel tr[data-row="0"] td[data-l="Deal"] .ypdesc'))==="A made-up specialty reinsurer writing property catastrophe cover in North America." && !(await p.$('#ypPanel tr[data-row="2"] .ypdesc')) && (await txt(p,'#ypPanel tr[data-row="4"] .ypdesc'))==="Hostile "+HOSTILE.replace(/\s+/g," "), await txt(p,'#ypPanel tr[data-row="0"] td[data-l="Deal"]'));
  ok("preview: the duplicate links to the deal in the tracker", (await txt(p,'#ypPanel tr[data-row="1"] .ypdup'))==="Already in the tracker: Project Alder" && (await p.getAttribute('#ypPanel tr[data-row="1"] .ypdup button',"data-id"))==="y1");
  ok("preview: warnings in plain words (codename from the company, a repeat)", (await rowTxt(2)).includes("No codename, so the company name is used as the codename.") && (await rowTxt(2)).includes("Internal") && (await rowTxt(2)).includes("NDA signed") && (await rowTxt(5)).includes("The same deal as row 3 of this paste."), [await rowTxt(2), await rowTxt(5)]);
  ok("preview: the row with no name says it can't be added", (await rowTxt(6)).includes("No company or codename, so this row can't be added."));
  ok("preview: Add counts the ticked rows", (await txt(p,"#ypAdd"))==="Add 5 deals");
  // the duplicate's link opens the deal in the tracker
  await p.click('#ypPanel tr[data-row="1"] .ypdup button'); await p.waitForTimeout(250);
  ok("the duplicate's link opens that deal", await p.evaluate(()=>!!S.drawer && S.drawer.id==="y1"));
  await p.keyboard.press("Escape"); await p.waitForTimeout(200);
  // untick, and a redraw keeps the ticks and the box
  await p.uncheck('#ypPanel input[data-yp="8"]'); await p.waitForTimeout(80);
  ok("unticking: the row greys out and Add counts one fewer", (await txt(p,"#ypAdd"))==="Add 4 deals" && (await txt(p,"#ypMix"))==="Add 4 deals: 3 passed, 1 closed." && await p.evaluate(()=>document.querySelector('#ypPanel tr[data-row="8"]').classList.contains("off")));
  // the still-live row, ticked deliberately
  await p.check('#ypPanel input[data-yp="2"]'); await p.waitForTimeout(80);
  ok("ticking the still-live row deliberately: counted as live in the summary", (await txt(p,"#ypAdd"))==="Add 5 deals" && (await txt(p,"#ypMix"))==="Add 5 deals: 3 passed, 1 closed, 1 live. The live one joins your live pipeline.", await txt(p,"#ypMix"));
  await p.evaluate(()=>render()); await p.waitForTimeout(100);
  ok("a redraw (someone else saving) keeps the ticks and what's in the box", (await ticks(p))==="x-xxx--dx-" && (await p.inputValue("#yp_text"))===PASTE && (await txt(p,"#ypAdd"))==="Add 5 deals", await ticks(p));
  // add, with one insert failing mid-way (the fourth row: the third ticked)
  const before=await p.evaluate(()=>{ const s=window.__mock.store; return {ids:Object.keys(s.deals), at:Object.fromEntries(Object.entries(s.deals).map(([k,v])=>[k,v.updated_at])), hist:Object.keys(s.history).length, log:window.__mock.log.length}; });
  await p.evaluate(()=>{ const sb=S.sb, f=sb.from.bind(sb); window.__from=sb.from; sb.from=t=>{ const q=f(t); if(t!=="deals") return q; const up=q.upsert.bind(q);
    q.upsert=(v,...r)=>v && v.doc && v.doc.codename==="Project Fail" ? {select:async()=>({data:null, error:{code:"XX000", message:"made-up failure"}})} : up(v,...r); return q; }; });
  await p.click("#ypAdd"); await p.waitForTimeout(800);
  const after=await p.evaluate(()=>{ const s=window.__mock.store; return {deals:s.deals, hist:Object.values(s.history), log:window.__mock.log.slice()}; });
  const added=Object.entries(after.deals).filter(([k])=>!before.ids.includes(k)).map(([id,r])=>({id,...r.doc}));
  const by=c=>added.find(d=>d.codename===c);
  ok("add: every new deal marked as pasted: pastedAt the time added, one pastedBatch for this Add", added.length && added.every(d=>d.pastedAt===NOW && typeof d.pastedBatch==="string" && /^p/.test(d.pastedBatch) && d.pastedBatch===added[0].pastedBatch), added.map(d=>[d.pastedAt,d.pastedBatch]));
  ok("add: exactly the ticked rows that didn't fail, as new deals", added.length===4 && JSON.stringify(added.map(d=>d.codename).sort())===JSON.stringify(["Poplar Example MGA","Project Hostile "+HOSTILE,"Project Larch","Project Willow"].sort()), added.map(d=>d.codename));
  const W=by("Project Willow");
  ok("add: the fields as previewed; First seen is createdAt (noon that day); the stage dated by the date we passed", W && W.target==="Willow Example Re" && W.type==="Acquisition" && W.stage==="Dead" && W.deadReason==="Price / valuation" && W.outcomeDate==="2026-05-20" && W.ev===140 && W.sellsideAdvisor==="Example Bank One"
    && W.outcomeNote==="Seller wanted too much. Furthest stage reached: LOI. Source: Re: Project Willow bids, 2026-05-20" && W.createdAt===at("2026-03-03") && W.stageSince===at("2026-05-20") && W.createdBy && W.updatedAt===NOW && !("track" in W) && !("lead" in W), W);
  ok("add: the brief description saved as the deal's Business description", W && W.business==="A made-up specialty reinsurer writing property catastrophe cover in North America." && by("Project Larch").business==="" && by("Poplar Example MGA").business==="", W);
  const Pp=by("Poplar Example MGA"), L=by("Project Larch");
  ok("add: a live deal at its furthest stage, its track left to its type; Internal on an acquisition stored", Pp && Pp.stage==="NDA signed" && Pp.type==="MGA / program" && !("track" in Pp) && Pp.createdAt===at("2026-02-05") && Pp.deadReason==="" && L && L.track==="Add" && L.stage==="Closed" && L.createdAt===at("2025-11-02"), [Pp,L]);
  ok("add: the Lead column is never stored (the deal lead stays switched off)", added.every(d=>!JSON.stringify(d).includes("Lead Person Zed")));
  ok("add: no existing deal touched", Object.entries(before.at).every(([k,v])=>after.deals[k] && after.deals[k].updated_at===v));
  ok("add: history written as for any new deal", added.every(d=>after.hist.some(h=>h.record_id===d.id && h.op==="insert")) && after.hist.length===before.hist+4);
  ok("add: only new rows written (upserts of new ids), nothing else", after.log.slice(before.log).filter(l=>l.op!=="select").every(l=>l.op==="upsert" && l.table==="deals" && !before.ids.includes(l.id)), after.log.slice(before.log).filter(l=>l.op!=="select"));
  ok("add: no opportunity alert prompt, no drawer", await p.evaluate(()=>!S.drawer && !document.getElementById("alertPrompt")));
  ok("add: the summary, and the failure listed", (await txt(p,"#ypDone p"))==="Added 4 deals, skipped 1 already in the tracker, skipped 1 repeated in the paste, left out 1 with no company or codename, left out 1 you unticked. Couldn't add 1; it is still below, ticked, to try again." && (await txt(p,"#ypDone li"))==="Row 4, Project Fail: made-up failure"
    && (await txt(p,"#toastRoot"))==="Added 4 deals, skipped 1 already in the tracker, skipped 1 repeated in the paste, left out 1 with no company or codename, left out 1 you unticked" && await p.evaluate(()=>document.activeElement.id==="ypDone"), [await txt(p,"#toastRoot"), await p.evaluate(()=>document.activeElement.id)]);
  ok("add: the box is emptied; the failed row stays, ticked, to try again", (await p.inputValue("#yp_text"))==="" && (await p.$$("#ypPanel tbody tr")).length===1 && (await txt(p,"#ypPanel tbody"))?.includes("Project Fail") && (await txt(p,"#ypAdd"))==="Add 1 deal");
  ok("add: the pasted text is stored nowhere (browser storage empty, not in the store)", await p.evaluate(()=>localStorage.length+sessionStorage.length===0 && !JSON.stringify(window.__mock.store).includes("Here is the table") && !JSON.stringify(window.__mock.store).includes("Lead Person Zed")));
  // the year in review now shows them, in their year
  const view=await txt(p,"#view");
  ok("Year in review 2026 shows the new deals: Willow under its reason, Poplar still live, the hostile one under Other", (await txt(p,"#yr_passed")).includes("Project Willow") && (await txt(p,'#yr_passed')).includes("Price / valuation") && (await txt(p,"#yr_live")).includes("Poplar Example MGA") && (await txt(p,"#yr_passed")).includes("Project Hostile"), view.slice(0,400));
  ok("Year in review 2026: the pasted brief description shows under the deal; not stated shows nothing", (await txt(p,'#yr_passed li:has(button[data-id="'+W.id+'"]) .yrdesc'))==="A made-up specialty reinsurer writing property catastrophe cover in North America." && !(await p.$('#yr_live li:has(button[data-id="'+Pp.id+'"]) .yrdesc')));
  ok("Year in review 2026: the deal first seen and closed in 2025 isn't counted", !(await txt(p,"#yr_closed")).includes("Project Larch") && (await p.$$eval(".yrtile b",t=>t[0].textContent))==="5");
  ok("hostile text stays text, nothing runs", await p.evaluate(()=>window.__pwn===undefined && !document.querySelector("#view img") && document.getElementById("view").textContent.includes('<img src=x onerror="window.__pwn=1">')));
  // try the failed row again, now that saving works
  await p.evaluate(()=>{ S.sb.from=window.__from; });
  await p.click("#ypAdd"); await p.waitForTimeout(400);
  ok("trying again adds the failed row; the preview closes", (await txt(p,"#ypDone"))==="Added 1 deal." && !(await p.$("#ypPanel tbody")) && await p.evaluate(()=>Object.values(window.__mock.store.deals).some(r=>r.doc.codename==="Project Fail" && r.doc.stage==="Dead" && r.doc.deadReason==="Strategic fit")));
  await p.click('[data-act="yr-year"][data-v="2025"]'); await p.waitForTimeout(300);
  ok("Year in review 2025: the 2025 deal is there, closed", (await txt(p,"#yr_closed")).includes("Project Larch"));
  // the panel stays open across years; Close empties and closes it
  ok("the panel is still open on another year", !!(await p.$("#ypPanel")));
  await p.fill("#yp_text","something"); await p.click('[data-act="yp-close"]'); await p.waitForTimeout(150);
  ok("Close: the panel closes, focus back on the button", !(await p.$("#ypPanel")) && await p.evaluate(()=>document.activeElement.id==="ypOpen"));
  await p.click("#ypOpen"); await p.waitForTimeout(100);
  ok("reopened: the box is empty", (await p.inputValue("#yp_text"))==="");
  // keyboard: Preview reached and pressed from the keyboard
  await p.fill("#yp_text", tsv([HEAD,row({"Company or project":"Hazel Example Co","Codename":"Project Hazel","First seen":"2026-09-09","Outcome":"Passed","Reason we passed":"Seller withdrew"})]));
  await p.focus('[data-act="yp-read"]'); await p.keyboard.press("Enter"); await p.waitForTimeout(150);
  ok("keyboard: Enter on Preview reads the table", (await txt(p,"#ypAdd"))==="Add 1 deal");
  ok("forgetSession clears the state", await p.evaluate(()=>{ const had=!!S.yp && !!S.yp.res; forgetSession(); return had && S.yp===null; }));
  // What's new
  ok("What's new: an entry for Corp Dev only, well formed", await p.evaluate(()=>{ const e=WHATS_NEW.find(x=>x.title==="Paste past deals"); return !!e && JSON.stringify(e.roles)==='["corpdev"]' && wnCheck(WHATS_NEW).length===0; }));
  ok("What's new: the safer paste and the tidy up, for Corp Dev only, dated 16 Dec", await p.evaluate(()=>{ const e=WHATS_NEW.find(x=>x.title==="Paste past deals: safer, and a tidy up"); return !!e && e.date==="2026-12-16" && JSON.stringify(e.roles)==='["corpdev"]' && e.text.startsWith("Paste past deals no longer adds live deals unless you choose") && /Recently pasted deals/.test(e.text); }));
  await p.close();

  // ---- The CEO: no button, no panel; a forced insert is refused by the database (the mock agrees)
  p=await pg({ceo:true});
  ok("CEO: Year in review without Paste past deals", (await txt(p,"#yrTitle")).startsWith("Year in review 2026") && !(await p.$("#ypOpen")) && !(await p.$("#ypPanel")) && !(await txt(p,"#view")).includes("Paste past deals"));
  ok("CEO: the actions do nothing", await p.evaluate(async()=>{ await ypAct("yp-open"); render(); return !document.getElementById("ypPanel") && !(S.yp && S.yp.open); }));
  const forced=await p.evaluate(async()=>{ try{ await S.db.collection("deals").doc("dforced").set({codename:"Forced Example",stage:"Dead",createdAt:Date.now()}); return "saved"; }catch(e){ return e && e.code; } });
  ok("CEO: a forced insert of a deal is refused (42501), nothing stored", forced==="42501" && await p.evaluate(()=>!window.__mock.store.deals.dforced), forced);
  ok("CEO: What's new doesn't list it", await p.evaluate(()=>!wnGroups("ceo").flatMap(g=>g.items||g.entries||g[1]||[]).some(e=>/Paste past deals/.test(JSON.stringify(e)))));
  await p.close();

  // ---- Save as on the page: rows with no clear outcome can't be ticked until a choice is made
  p=await pg();
  await p.click("#ypOpen");
  await p.fill("#yp_text", tsv([HEAD,
    row({"Company or project":"Ash Example Co","Codename":"Project Ash","First seen":"2026-02-02","Outcome":"not stated","Furthest stage reached":"LOI"}),
    row({"Company or project":"Beech Example Co","Codename":"Project Beech","First seen":"2026-02-03","Furthest stage reached":"NDA"}),
    row({"Company or project":"Holly Example Co","Codename":"Project Holly","First seen":"2026-02-04","Outcome":"Maybe later"}),
    row({"Company or project":"Ivy Example Co","Codename":"Project Ivy","First seen":"2026-02-05","Outcome":"Passed"})]));
  await p.click('[data-act="yp-read"]'); await p.waitForTimeout(200);
  ok("Save as: not stated, missing and unknown outcomes are unticked and can't be ticked", (await ticks(p))==="-d-d-dx", await ticks(p));
  ok("Save as: those rows have no choice made ('Choose'), and say so plainly", JSON.stringify(await p.$$eval("#ypPanel select[data-yp-as]",es=>es.map(e=>e.value)))==='["","","","Dead"]'
    && (await rowTxt0(p,0)).includes("No outcome given. Choose Save as (passed, on hold, closed or live) before this row can be ticked.") && (await rowTxt0(p,2)).includes(`Outcome "Maybe later" wasn't recognised. Choose Save as`)
    && (await rowTxt0(p,1)).includes("Not chosen") && /3 rows have no clear outcome: choose Save as for each before they can be ticked\./.test(await txt(p,"#ypSum")), await txt(p,"#ypSum"));
  ok("Save as: a forced tick on a row with no choice is undone", await p.evaluate(()=>{ const c=document.querySelector('#ypPanel input[data-yp="0"]'); c.disabled=false; c.checked=true; c.dispatchEvent(new Event("change",{bubbles:true})); return !c.checked && !S.yp.res.rows[0].on; }) && (await txt(p,"#ypAdd"))==="Add 1 deal");
  await p.selectOption("#yp_as0","Dead"); await p.waitForTimeout(150);
  ok("Save as passed: the row is ticked, Dead, focus kept on the choice", (await ticks(p))==="x-d-dx" && (await rowTxt0(p,0)).includes("Dead") && await p.evaluate(()=>document.activeElement.id==="yp_as0") && (await p.$$("#yp_as0 option[value='']")).length===0, await ticks(p));
  await p.selectOption("#yp_as1","live"); await p.waitForTimeout(150);
  ok("Save as live: tickable but left unticked, at its furthest stage, with the warning", (await ticks(p))==="x--dx" && (await rowTxt0(p,1)).includes("NDA signed") && (await rowTxt0(p,1)).includes("This adds the deal to your live pipeline."), await ticks(p));
  await p.selectOption("#yp_as2","On hold"); await p.waitForTimeout(150);
  await p.check('#ypPanel input[data-yp="1"]'); await p.waitForTimeout(80);
  ok("Save as: the summary before adding counts each kind", (await txt(p,"#ypMix"))==="Add 4 deals: 2 passed, 1 on hold, 1 live. The live one joins your live pipeline." && (await txt(p,"#ypAdd"))==="Add 4 deals", await txt(p,"#ypMix"));
  await p.selectOption("#yp_as0","live"); await p.waitForTimeout(150);
  ok("Save as: switching a ticked row to live unticks it", (await ticks(p))==="-xxx" && (await txt(p,"#ypMix"))==="Add 3 deals: 1 passed, 1 on hold, 1 live. The live one joins your live pipeline.", [await ticks(p), await txt(p,"#ypMix")]);
  await p.close();

  // ---- Recently pasted deals: what a paste added, and tidying it up
  const DAYMS=86400e3;
  const RP=[
    {id:"m1",codename:"Project Marked One",target:"Marked One Example Co",stage:"Screening",createdAt:at("2026-02-01"),pastedAt:NOW-7200e3,pastedBatch:"pA"},
    {id:"m2",codename:"Project Marked Two",stage:"Dead",deadReason:"Strategic fit",outcomeDate:"2026-03-01",createdAt:at("2026-02-02"),pastedAt:NOW-7200e3,pastedBatch:"pA"},
    {id:"m3",codename:"Project Marked Three",stage:"LOI",createdAt:at("2026-03-03"),pastedAt:NOW-3600e3,pastedBatch:"pB"},
    {id:"s1",codename:"Project Sourced",stage:"Screening",createdAt:at("2026-01-05"),updatedAt:NOW-90*DAYMS,outcomeNote:"Source: Re: teaser, 2026-01-05"},
    {id:"f1",codename:"Project Fresh",stage:"NDA signed",createdAt:at("2026-04-04"),updatedAt:NOW-3*DAYMS},
    {id:"f2",codename:"Project Fresh Two",stage:"Screening",createdAt:at("2026-04-05"),updatedAt:NOW-3*DAYMS},
    {id:"o1",codename:"Project By Hand Banker",stage:"LOI",createdAt:at("2026-06-06"),updatedAt:NOW-2*DAYMS,bankerIds:["b1"]},
    {id:"o2",codename:"Project By Hand Step",stage:"LOI",createdAt:at("2026-06-07"),updatedAt:NOW-2*DAYMS,nextStep:"Call the seller"},
    {id:"o3",codename:"Project Old Quiet",stage:"Screening",createdAt:at("2026-01-10"),updatedAt:NOW-30*DAYMS},
  ];
  const rpIds=p=>p.$$eval("#ypRp input[data-yp-rp]",es=>es.map(e=>e.dataset.ypRp));
  const store=(p,id)=>p.evaluate(id=>{ const r=window.__mock.store.deals[id]; return r ? r.doc : null; }, id);
  p=await pg({deals:RP});
  await p.click("#ypOpen"); await p.waitForTimeout(150);
  ok("recently pasted: in the panel, the marked deals by batch (newest first), then the earlier version's", JSON.stringify(await rpIds(p))==='["m3","m1","m2","f1","f2","s1"]', await rpIds(p));
  ok("recently pasted: not ordinary deals made at noon by hand (a banker, a next step) or quiet ones", !(await txt(p,"#ypRp")).includes("By Hand") && !(await txt(p,"#ypRp")).includes("Old Quiet"));
  ok("recently pasted: headings say the batch time and the probable group says to check", JSON.stringify(await p.$$eval("#ypRp h4",es=>es.map(e=>e.childNodes[0].textContent.trim())))===JSON.stringify(["Pasted 16 Dec 2026 11:00","Pasted 16 Dec 2026 10:00","Probably pasted (check before acting)"]), await p.$$eval("#ypRp h4",es=>es.map(e=>e.textContent)));
  ok("recently pasted: each deal with its codename, target, stage, first seen and an Open link", (await txt(p,'#ypRp li:has(input[data-yp-rp="m1"])'))==="Project Marked One Marked One Example Co Screening · First seen 1 Feb 2026 Open" && (await p.getAttribute('#ypRp li:has(input[data-yp-rp="m1"]) button',"data-id"))==="m1", await txt(p,'#ypRp li:has(input[data-yp-rp="m1"])'));
  ok("recently pasted: actions off until something is ticked; the trash one says it isn't counted", await p.evaluate(()=>["ypRpPass","ypRpHold","ypRpTrash"].every(id=>document.getElementById(id).disabled)) && (await txt(p,"#ypRpTrash"))==="Move to trash (not counted in Year in review)");
  await p.click('#ypRp li:has(input[data-yp-rp="m1"]) button'); await p.waitForTimeout(250);
  ok("recently pasted: Open opens the deal", await p.evaluate(()=>!!S.drawer && S.drawer.id==="m1"));
  await p.keyboard.press("Escape"); await p.waitForTimeout(200);
  // Mark as passed: m1 (live), m2 (already passed), f1; f2 fails mid-way
  for(const id of ["m1","m2","f2","f1"]) await p.check(`#ypRp input[data-yp-rp="${id}"]`);
  ok("recently pasted: ticking counts and turns the actions on", (await txt(p,"#ypRpN"))==="4 deals ticked" && await p.evaluate(()=>!document.getElementById("ypRpPass").disabled));
  const h0=await p.evaluate(()=>Object.keys(window.__mock.store.history).length);
  await p.evaluate(()=>{ const sb=S.sb, f=sb.from.bind(sb); window.__from=sb.from; sb.from=t=>{ const q=f(t); if(t!=="deals") return q; const up=q.update.bind(q);
    q.update=v=>v && v.doc && v.doc.codename==="Project Fresh Two" ? (()=>{ const bad={eq:()=>bad, select:async()=>({data:null,error:{code:"XX000",message:"made-up failure"}})}; return bad; })() : up(v); return q; }; });
  await p.click("#ypRpPass"); await p.waitForTimeout(800);
  const m1=await store(p,"m1"), f1=await store(p,"f1"), m2=await store(p,"m2"), f2=await store(p,"f2");
  ok("mark as passed: Dead, no reason (Reason not recorded), outcome date the createdAt day, pasted mark kept", m1.stage==="Dead" && m1.deadReason==="" && m1.outcomeDate==="2026-02-01" && m1.pastedAt===NOW-7200e3 && m1.pastedBatch==="pA" && m1.updatedAt===NOW && f1.stage==="Dead" && f1.outcomeDate==="2026-04-04", [m1,f1]);
  ok("mark as passed: an already passed deal is left alone (its reason and date kept)", m2.stage==="Dead" && m2.deadReason==="Strategic fit" && m2.outcomeDate==="2026-03-01" && m2.updatedAt===NOW-86400e3, m2);
  ok("mark as passed: a failure mid-way doesn't stop the rest; the failed deal is unchanged and stays ticked", f2.stage==="Screening" && (await txt(p,"#ypRpDone p"))==="Marked 2 deals as passed, 1 already passed. Couldn't change 1; it is still ticked." && (await txt(p,"#ypRpDone li"))==="Project Fresh Two: made-up failure"
    && JSON.stringify(await p.$$eval("#ypRp input[data-yp-rp]:checked",es=>es.map(e=>e.dataset.ypRp)))==='["f2"]' && await p.evaluate(()=>document.activeElement.id==="ypRpDone"), await txt(p,"#ypRpDone"));
  ok("mark as passed: history written for each change", await p.evaluate(h0=>{ const h=Object.values(window.__mock.store.history); return h.length===h0+2 && ["m1","f1"].every(id=>h.some(r=>r.record_id===id && r.op==="update")); }, h0));
  await p.evaluate(()=>{ S.sb.from=window.__from; });
  ok("Year in review lists them under Reason not recorded", (await txt(p,"#yr_passed")).includes("Reason not recorded") && (await txt(p,"#yr_passed")).includes("Project Marked One"));
  // Put on hold
  await p.uncheck('#ypRp input[data-yp-rp="f2"]'); await p.check('#ypRp input[data-yp-rp="m3"]');
  await p.click("#ypRpHold"); await p.waitForTimeout(500);
  ok("put on hold: On hold, history written", (await store(p,"m3")).stage==="On hold" && (await txt(p,"#ypRpDone p"))==="Put 1 deal on hold." && await p.evaluate(()=>Object.values(window.__mock.store.history).some(r=>r.record_id==="m3" && r.op==="update" && r.changes && r.changes.stage)));
  // Move to trash: notForReview saved first, then into the trash; Undo brings them back, counted again
  await p.check('#ypRp input[data-yp-rp="s1"]'); await p.check('#ypRp input[data-yp-rp="f2"]');
  await p.click("#ypRpTrash"); await p.waitForTimeout(800);
  const arch=await p.evaluate(()=>({deals:Object.keys(window.__mock.store.deals), a:Object.values(window.__mock.store.archived_deals||{}).map(r=>({id:r.id, nfr:r.doc&&r.doc.notForReview})), rpcs:window.__mock.rpcs.map(r=>r.fn)}));
  ok("move to trash: both moved through archive_deal, one at a time, each marked notForReview first", !arch.deals.includes("s1") && !arch.deals.includes("f2") && arch.rpcs.filter(f=>f==="archive_deal").length===2
    && ["s1","f2"].every(id=>arch.a.some(r=>r.id===id && r.nfr===true)), arch);
  ok("move to trash: the summary, the list and Undo", (await txt(p,"#ypRpDone p"))==="Moved 2 deals to the trash (not counted in Year in review). Undo" && !(await rpIds(p)).includes("s1") && await p.evaluate(()=>!S.deals.some(d=>d.id==="s1")), await txt(p,"#ypRpDone p"));
  await p.click("#ypRpUndo"); await p.waitForTimeout(900);
  const s1=await store(p,"s1");
  ok("undo: both back from the trash, the not-counted mark taken off", s1 && !("notForReview" in s1) && (await store(p,"f2")) && !("notForReview" in (await store(p,"f2"))) && (await txt(p,"#ypRpDone p"))==="Restored 2 deals from the trash." && (await rpIds(p)).includes("s1"), [s1, await txt(p,"#ypRpDone")]);
  // the editor keeps the paste's marks on an ordinary save, and never shows them
  await p.evaluate(()=>goRecord("deal","m1","edit")); await p.waitForSelector("#dealForm"); await p.waitForTimeout(120);
  ok("editor: the marks aren't shown", !(await txt(p,"#drawerRoot")).includes("pasted") && !(await p.$("#f_pastedAt")) && !(await p.$("#f_notForReview")));
  await p.fill("#f_nextStep","Close the file"); await p.click('.drawer-f button[data-act="save-deal"]'); await p.waitForTimeout(300);
  ok("editor: a save keeps pastedAt and pastedBatch", (await store(p,"m1")).nextStep==="Close the file" && (await store(p,"m1")).pastedAt===NOW-7200e3 && (await store(p,"m1")).pastedBatch==="pA");
  ok("activity: the marks are bookkeeping, not activity", await p.evaluate(()=>["pastedAt","pastedBatch","notForReview"].every(k=>ACT_ADMIN_FIELDS.includes(k) && !actFields().includes(k))));
  await p.close();
  // the trash not set up: nothing marked, nothing moved
  p=await pg({deals:RP, init:()=>{ window.__noTrash=true; }});
  await p.click("#ypOpen"); await p.waitForTimeout(150);
  await p.check('#ypRp input[data-yp-rp="m1"]'); await p.click("#ypRpTrash"); await p.waitForTimeout(500);
  ok("no trash: says so and does nothing", /The trash isn't set up in this database .*so nothing was moved\./.test(await txt(p,"#ypRpDone")) && !("notForReview" in (await store(p,"m1"))) && (await store(p,"m1")).stage==="Screening" && await p.evaluate(()=>!window.__mock.rpcs.some(r=>r.fn==="archive_deal")), await txt(p,"#ypRpDone"));
  await p.close();
  // the CEO sees none of it, and the actions do nothing
  p=await pg({deals:RP, ceo:true});
  ok("CEO: no Recently pasted deals", !(await p.$("#ypRp")) && !(await txt(p,"#view")).includes("Recently pasted"));
  ok("CEO: the actions do nothing", await p.evaluate(async()=>{ const before=JSON.stringify(window.__mock.store.deals); S.yp={me:S.meId, open:true, rp:{sel:["m1"], busy:false, done:null}}; await ypAct("yp-rp-pass"); await ypAct("yp-rp-hold"); await ypAct("yp-rp-trash"); render(); return JSON.stringify(window.__mock.store.deals)===before && !document.getElementById("ypRp"); }));
  await p.close();
  // phone width
  p=await pg({deals:RP, vp:{width:390,height:844}});
  await p.click("#ypOpen"); await p.check('#ypRp input[data-yp-rp="m1"]'); await p.waitForTimeout(100);
  ok("390px: Recently pasted deals fits, no sideways scroll", await noScroll(p) && !!(await p.$("#ypRp")));
  await p.screenshot({path:OUTDIR+"/pastdeals-recent-phone.png", fullPage:true});
  await p.close();

  // ---- 390px: the panel, the prompt and the preview fit
  p=await pg({vp:{width:390,height:844}});
  await p.click("#ypOpen"); await p.click('[data-act="yp-prompt"]'); await p.fill("#yp_text", PASTE); await p.click('[data-act="yp-read"]'); await p.waitForTimeout(200);
  ok("390px: no sideways scroll with the prompt and the preview open", await noScroll(p));
  ok("390px: each row is a card with its labels", await p.evaluate(()=>getComputedStyle(document.querySelector(".yptbl thead")).display==="none" && getComputedStyle(document.querySelector(".yptbl td[data-l]"),"::before").content.includes("Add")));
  await p.screenshot({path:OUTDIR+"/pastdeals-phone.png", fullPage:true});
  await p.close();
  p=await pg({vp:{width:1280,height:900}});
  await p.click("#ypOpen"); await p.fill("#yp_text", PASTE); await p.click('[data-act="yp-read"]'); await p.waitForTimeout(200);
  ok("desktop: no sideways scroll with the preview open", await noScroll(p));
  await p.screenshot({path:OUTDIR+"/pastdeals-desk.png", fullPage:true});
  await p.close();

  ok("nothing requested outside the page and the mock", stray.length===0, stray);
  ok("no page errors", errs.length===0, errs);
  await b.close();
  console.log(`${pass} passed, ${fail} failed`); process.exit(fail?1:0);
})().catch(e=>{ console.log("FAIL crashed: "+(e&&e.stack||e)); console.log(`${pass} passed, ${fail+1} failed`); process.exit(1); });
