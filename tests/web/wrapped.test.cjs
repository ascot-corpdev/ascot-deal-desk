// Year wrapped: Year in review told as a story of cards. The pure block (year-wrapped-begin/end) runs under Node with
// Year in review's own block: every card shown when its data is there and left out when it isn't, every figure the
// same as Year in review's, ties, Origin in place of the banker's firm, the text. Then the page: the button for both
// logins, the dialog over an inert page, arrow keys, Home and End, Previous and Next, a click on either half, Escape
// with focus back on the button, Tab kept inside, cards moving on by themselves on a fake clock and held while the
// pointer is over the card, while a button has the keyboard focus, with Pause and under reduced motion (no animation
// either), Copy as text read back, the .pptx downloaded and unzipped (one slide per card), the CEO's cards (Origin, never
// the banker's firm; no deal lead), hostile codenames, example data, another year, leaving the view, forgetSession and
// a phone in portrait (tap halves, no sideways scroll). Deleted deals (0018): Corp Dev's story counts a deal in the
// trash in every card, says so, and names it deleted on its own card; the CEO's never includes it, and with Include
// deleted deals off Corp Dev's doesn't either. Screenshots wrapped-desk-*.png and wrapped-phone-*.png.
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
const at=s=>new Date(s+"T12:00:00").getTime();
const HOSTILE=`<img src=x onerror="window.__pwn=1">"'&<script>window.__pwn=2</script>`;
const FIRM="Example Capital Partners";
// Made-up deals over 2025 and 2026 (as in yearreview.test.cjs, with sources). y1..y7 created in 2026 (two in March);
// y8 created in 2025, moved in 2026 by its stage date; y9 created in 2025, moved in 2026 in the history; y10, y11 2025 only.
const DEALS=[
  {id:"y1",codename:"Project Alder",target:"Alder Example Co",type:"Acquisition",stage:"Dead",deadReason:"Price / valuation",outcomeDate:"2026-06-10",ev:120,createdAt:at("2026-03-01"),origin:"Banker-led",bankerIds:["b1"],introducedBy:"b1",lead:"Lead Person Zed"},
  {id:"y2",codename:"Project Birch",target:"Birch Example MGA",type:"MGA / program",stage:"Dead",deadReason:"Price / valuation",outcomeDate:"2026-09-01",ev:80,createdAt:at("2026-02-01"),ndaDate:"2026-03-01",origin:"Banker-led",bankerIds:["b1"],introducedBy:"b1"},
  {id:"y3",codename:"Project Cedar",target:"Cedar Example Partners",type:"Partnership",stage:"Dead",createdAt:at("2026-03-05"),stageSince:at("2026-07-07"),origin:"Inbound"},
  {id:"y4",codename:"Project Dune",target:"Dune Example Re",type:"Acquisition",stage:"Dead",deadReason:"Strategic fit",outcomeDate:"2026-04-04",ev:40,createdAt:at("2026-01-10"),origin:"Inbound"},
  {id:"y5",codename:"Project Elm",target:"Elm Example Insurance",type:"Acquisition",stage:"Closed",outcomeDate:"2026-11-01",ev:300,createdAt:at("2026-04-01"),origin:"Banker-led",bankerIds:["b1"],introducedBy:"b1"},
  {id:"y6",codename:"Project Fern",target:"Fern Example Holdings",type:"Minority investment",stage:"On hold",stageSince:at("2026-08-01"),ev:50,createdAt:at("2026-06-01"),origin:"Proprietary"},
  {id:"y7",codename:"Project Gale",target:"Gale Example Specialty",type:"Acquisition",stage:"LOI",ev:200,createdAt:at("2026-07-01"),origin:"Banker-led",bankerIds:["b1"],introducedBy:"b1"},
  {id:"y8",codename:"Project Holm",target:"Holm Example Mutual",type:"Acquisition",stage:"Diligence",stageSince:at("2026-02-01"),ev:90,createdAt:at("2025-06-01"),origin:"Inbound"},
  {id:"y9",codename:"Project Isle",target:"Isle Example Program",type:"MGA / program",stage:"Dead",deadReason:"Seller withdrew",createdAt:at("2025-03-01"),origin:"Proprietary"},
  {id:"y10",codename:"Project Juniper",target:"Juniper Example Co",type:"Acquisition",stage:"Closed",outcomeDate:"2025-11-01",ev:75,createdAt:at("2025-02-01"),origin:"Auction"},
  {id:"y11",codename:"Project Kelp",target:"Kelp Example Re",type:"Reinsurance / capacity",stage:"Screening",stageSince:at("2025-09-01"),createdAt:at("2025-09-01"),origin:"Auction"},
];
const TRACK={Acquisition:"External","Minority investment":"External","MGA / program":"Internal","Reinsurance / capacity":"Internal",Partnership:"Internal"};
// history: y1 Screening -> LOI (31 days) -> Dead; y7 Screening -> LOI (19 days); y9 created 2025, NDA signed and dropped in 2026
const HIST=[["y1","insert",null,{stage:"Screening"},"2026-03-01T10:00:00Z"],["y1","update",{stage:"Screening"},{stage:"LOI"},"2026-04-01T10:00:00Z"],["y1","update",{stage:"LOI"},{stage:"Dead"},"2026-06-10T10:00:00Z"],
  ["y7","insert",null,{stage:"Screening"},"2026-07-01T10:00:00Z"],["y7","update",{stage:"Screening"},{stage:"LOI"},"2026-07-20T10:00:00Z"],
  ["y9","insert",null,{stage:"Screening"},"2025-03-01T10:00:00Z"],["y9","update",{stage:"Screening"},{stage:"NDA signed"},"2026-02-02T10:00:00Z"],["y9","update",{stage:"NDA signed"},{stage:"Dead"},"2026-05-05T10:00:00Z"]];
const histRows=()=>HIST.map(([id,op,f,t,w],i)=>({id:i+1, record_id:id, op, changes:op==="insert"?{doc:t}:{stage:{from:f.stage,to:t.stage}}, changed_at:w}));
const ORDER="total,month,ev,reach,source,track,star,passed,quick,live,summary";

// ---- 1. The pure block, under Node, on top of Year in review's
const X=(()=>{ const ctx=vm.createContext({});
  vm.runInContext(cut("// year-review-begin","// year-review-end")+"\n"+cut("// year-wrapped-begin","// year-wrapped-end")+"\n;this.X={yrModel, yrHeadline, yrMoney, ywCards, ywText, ywTop, YR_NO_REASON};", ctx); return ctx.X; })();
const extra=(firms,deals)=>({firms, thisYear:2026, deals:Object.fromEntries((deals||DEALS).map(d=>[d.id,{code:d.codename||"", source:firms&&d.introducedBy==="b1"?FIRM:(d.origin||"")}]))});
const card=(cs,k)=>cs.find(c=>c.key===k);
{
  ok("node: the block is there and self-contained", typeof X.ywCards==="function" && typeof X.ywText==="function");
  const deals=DEALS.map(d=>({...d, track:TRACK[d.type]}));
  const M=X.yrModel(deals, histRows(), 2026), C=X.ywCards(M, extra(true));
  ok("node 2026 with history: every card, in order", C.map(c=>c.key).join()===ORDER, C.map(c=>c.key).join());
  { // deleted deals (Corp Dev's, 0018): counted in every card, said on the first, and named deleted on their own card
    const DM=X.yrModel(deals.map(d=>d.id==="y5"?{...d, deleted:true, deletedAt:at("2026-12-01")}:d), histRows(), 2026), DC=X.ywCards(DM, extra(true));
    ok("node deleted: the same cards and figures; the first card says how many deleted deals are included", DC.map(c=>c.key).join()===ORDER && card(DC,"total").big==="9"
      && card(DC,"total").small==="2 still live, 1 closed, 1 on hold, 5 passed. Includes 1 deleted deal." && card(C,"total").small==="2 still live, 1 closed, 1 on hold, 5 passed.", card(DC,"total"));
    ok("node deleted: a deleted deal on its own card is named deleted, with the date", card(DC,"star").big==="Project Elm" && card(DC,"star").small==="Deleted 1 Dec 2026." && card(C,"star").small==="", card(DC,"star"));
    ok("node deleted: the text carries both", X.ywText(DC, 2026).includes("Includes 1 deleted deal)") && X.ywText(DC, 2026).includes("(Deleted 1 Dec 2026)"), X.ywText(DC, 2026)); }
  ok("node: the opening card is Year in review's count", card(C,"total").big===String(M.n) && M.n===9 && card(C,"total").kicker==="2026 in deals" && card(C,"total").line==="deals looked at" && card(C,"total").count===9
    && card(C,"total").small==="2 still live, 1 closed, 1 on hold, 5 passed.", card(C,"total"));
  ok("node: busiest month by when deals were first recorded", card(C,"month").big==="March" && card(C,"month").line==="2 new deals first recorded, the most in any month", card(C,"month"));
  ok("node: the EV is Year in review's total, with how many are known", card(C,"ev").big===X.yrMoney(M.ev) && card(C,"ev").big==="$880M" && card(C,"ev").small==="EV known for 7 of 9." && X.yrHeadline(M)[3].includes(card(C,"ev").big), card(C,"ev"));
  ok("node: how far they got, from the history", card(C,"reach").big==="6" && card(C,"reach").line2==="4 reached LOI and 2 reached diligence" && card(C,"reach").small.startsWith("From the change history"), card(C,"reach"));
  ok("node: the top source is the banker's firm where Introduced by is recorded", card(C,"source").big===FIRM && card(C,"source").line==="4 deals, more than any other source" && /banker's firm/.test(card(C,"source").small), card(C,"source"));
  ok("node: Internal and External as Year in review splits them, and the top deal type", card(C,"track").big===String(M.tracks[0][1]) && card(C,"track").line==="External, and 3 Internal" && card(C,"track").line2==="Top deal type: Acquisition, 5 deals", card(C,"track"));
  ok("node: the one that got furthest, codename only, with its stage", card(C,"star").big==="Project Elm" && card(C,"star").line==="Closed" && card(C,"star").line2==="EV $300M" && !JSON.stringify(card(C,"star")).includes("Elm Example Insurance"), card(C,"star"));
  ok("node: why we passed, from Year in review's own grouping", card(C,"passed").big===String(M.reasons[0].deals.length) && card(C,"passed").line==="deals passed for Price / valuation, the most common reason" && card(C,"passed").small==="Of 5 deals passed in 2026. 1 had no reason recorded.", card(C,"passed"));
  ok("node: quickest to LOI from the history", card(C,"quick").big==="19" && card(C,"quick").line==="days from first recorded to LOI: Project Gale", card(C,"quick"));
  ok("node: still in play, with their EV", card(C,"live").big===String(M.live.length) && card(C,"live").line==="deals still live" && card(C,"live").line2==="EV $290M", card(C,"live"));
  const sum=card(C,"summary");
  ok("node: the summary has the main numbers", sum.kicker==="2026 wrapped" && JSON.stringify(sum.rows[0])==='["9","Deals looked at"]' && sum.rows.some(r=>r[0]==="$880M") && sum.rows.some(r=>r[0]==="19 days" && r[1]==="Quickest to LOI (Project Gale)") && sum.rows.length===10, sum.rows);
  ok("node: colour fields from the Ascot palette, the summary on white", C.slice(0,-1).every(c=>["navy","blue","teal","purple"].includes(c.field)) && sum.field==="white" && C[0].field==="navy");
  ok("node: nothing the CEO can't read: no lead, no company names on the furthest card", !JSON.stringify(C).includes("Lead Person Zed"));
  // without the history: no quickest, reach by stage today
  const N=X.ywCards(X.yrModel(deals, null, 2026), extra(true));
  ok("node without history: no quickest to LOI; how far by stage today and the dates on the deal", !card(N,"quick") && card(N,"reach").small.startsWith("By each deal's stage today") && card(N,"total").big==="8", [N.map(c=>c.key).join(), card(N,"reach")]);
  // the CEO: Origin only
  const O=X.ywCards(M, extra(false));
  ok("node: without the banker's firm, the top source by Origin", card(O,"source").big==="Banker-led" && card(O,"source").line==="4 deals, more than any other source" && card(O,"source").small==="By each deal's Origin." && !JSON.stringify(O).includes(FIRM), card(O,"source"));
  // 2025: no busiest month (four months tied), no quickest to LOI, still live today
  const P=X.ywCards(X.yrModel(deals, histRows(), 2025), extra(true));
  ok("node 2025: only the cards its data supports", P.map(c=>c.key).join()==="total,ev,reach,source,track,star,passed,live,summary" && card(P,"live").line==="deals still live today" && card(P,"ev").small==="EV known for 2 of 4.", P.map(c=>c.key).join());
  // a thin year: one deal, no EV, no codename, no reason, nothing live
  const thin=X.ywCards(X.yrModel([{id:"t1",target:"Thin Example Co",type:"Other",track:"Internal",stage:"Dead",createdAt:at("2026-05-01")}], null, 2026), {deals:{t1:{code:"",source:""}}, thisYear:2026});
  ok("node: a thin year shows only what is there", thin.map(c=>c.key).join()==="total,track,summary" && card(thin,"total").line==="deal looked at", thin.map(c=>c.key).join());
  ok("node: no deals, no cards", X.ywCards(X.yrModel([], [], 2026), extra(true)).length===0);
  ok("node: ties: two leaders named, three or more left out, below the minimum left out", JSON.stringify(X.ywTop([["A",2],["B",2],["C",1]],2))==='{"names":["A","B"],"n":2}' && X.ywTop([["A",2],["B",2],["C",2]],2)===null && X.ywTop([["A",1]],2)===null);
  const T=X.ywText(C, 2026, false);
  ok("node: the text, '- ' bullets, every card", T.startsWith("2026 wrapped: the deals we looked at\n- 2026 in deals: 9 deals looked at (2 still live") && T.includes("\n- The pipeline you saw: $880M of enterprise value looked at (EV known for 7 of 9)\n") && T.includes("\n- Quickest to LOI: 19 days from first recorded to LOI: Project Gale (From the change history)\n") && T.split("\n").filter(l=>l.startsWith("- ")).length===10 && T.endsWith("\n") && !/—/.test(T), T);
  const H=X.ywCards(X.yrModel([{id:"h",codename:HOSTILE+"\n x",type:"Other",track:"Internal",stage:"Closed",ev:5,createdAt:at("2026-02-02")}], null, 2026), {deals:{h:{code:HOSTILE+"\n x",source:""}}, thisYear:2026});
  ok("node: a hostile codename is flattened to one line of text", card(H,"star").big===HOSTILE+" x", card(H,"star"));
}

(async()=>{
  const b=await chromium.launch(); const errs=[], stray=[];
  async function pg(opts={}){
    const phone=opts.vp && opts.vp.width<700;
    const ctx=await b.newContext({viewport:opts.vp||{width:1440,height:900}, timezoneId:"Europe/London", acceptDownloads:true, reducedMotion:opts.still?"reduce":"no-preference", ...(phone?{isMobile:true, hasTouch:true}:{})});
    await ctx.grantPermissions(["clipboard-read","clipboard-write"],{origin:"http://localhost:8123"});
    const p=await ctx.newPage(); p.on("pageerror",e=>errs.push(String(e)));
    await p.clock.install({time:new Date(NOW)});
    await ctx.route("**/*",r=>{ const u=r.request().url();
      if(u.includes("/functions/v1/")) return r.fulfill({status:404,contentType:"application/json",body:'{"code":"NOT_FOUND"}'});
      if(/supabase\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:opts.ceo?MOCK_CEO:MOCK});
      if(/config\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:'window.DEALDESK_CONFIG={supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k"};'});
      if(u==="https://cdn.jsdelivr.net/npm/pptxgenjs@4.0.1/dist/pptxgen.bundle.js") return r.fulfill({contentType:"application/javascript",body:PPTX});
      if(u.startsWith(BASE)) return r.fulfill({contentType:"text/html",body:PAGE});
      stray.push(u); return r.fulfill({status:404,body:""}); });
    const seed=(opts.deals||DEALS).map(d=>{ const {id,...doc}=d; return ["deals",id,{bankerIds:[],links:[],updatedAt:NOW-86400e3,...doc}]; });
    if(opts.hostile) seed.push(["deals","hx",{codename:HOSTILE,target:HOSTILE,type:"Other",stage:"Closed",ev:999,outcomeDate:"2026-10-10",createdAt:at("2026-10-10"),bankerIds:[],links:[]}]);
    if(seed.length) seed.push(["bankers","b1",{name:"Banker One Example",firm:FIRM}]);
    await p.addInitScript(([s,noh])=>{ window.__seed=s; if(noh) window.__noHistory=true; },[seed, !!opts.noHistory]);
    await p.goto(BASE+(opts.hash||"#review")); await p.waitForTimeout(500);
    if(!opts.noHistory){ await p.evaluate(h=>{ const m=window.__mock; h.forEach(([id,op,f,t,w])=>m.hist("deals",id,op,f,t,"u2",w)); }, HIST); await p.evaluate(()=>insLoadHist(true)); await p.waitForTimeout(200); }
    return p; }
  const txt=(p,sel)=>p.textContent(sel).then(t=>(t||"").replace(/\s+/g," ").trim()).catch(()=>"");
  const isOpen=p=>p.evaluate(()=>!!document.querySelector("#ywRoot .yw"));
  const cur=p=>p.evaluate(()=>{ const Y=S.yw; return Y ? {i:Y.i, key:Y.cards[Y.i].key, h:document.getElementById("ywH")?.textContent, big:document.querySelector("#ywStage .ywbig")?.textContent, pos:document.getElementById("ywPos")?.textContent} : null; });
  const key=async p=>((await cur(p))||{}).key;
  const noScroll=p=>p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1 && [...document.querySelectorAll("#ywRoot *")].every(e=>e.getBoundingClientRect().right<=window.innerWidth+1));
  // a fake clock that only moves when told: from now on, setTimeout waits for runFor
  const hold=async p=>{ await p.clock.pauseAt(await p.evaluate(()=>Date.now()+100)); };
  const contrast=p=>p.evaluate(()=>{
    const lum=c=>{ const m=c.match(/[\d.]+/g).map(Number).slice(0,3).map(v=>{ v/=255; return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4); }); return 0.2126*m[0]+0.7152*m[1]+0.0722*m[2]; };
    const ratio=(a,b)=>{ const x=lum(a), y=lum(b); return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05); };
    const bgOf=el=>{ for(let e=el; e; e=e.parentElement){ const c=getComputedStyle(e).backgroundColor; if(c && !/rgba\(0, 0, 0, 0\)|transparent/.test(c)) return c; } return "rgb(255,255,255)"; };
    return [...document.querySelectorAll("#ywRoot .ywcard *, #ywRoot .ywbtn, #ywRoot .ywpos")].filter(e=>[...e.childNodes].some(n=>n.nodeType===3 && n.textContent.trim())).map(e=>{
      const cs=getComputedStyle(e), size=parseFloat(cs.fontSize), large=size>=24 || (size>=18.66 && +cs.fontWeight>=700);
      return {t:e.textContent.trim().slice(0,30), r:Math.round(ratio(cs.color, bgOf(e))*100)/100, need:large?3:4.5}; }).filter(x=>x.r<x.need); });

  // ---- 2. Corp Dev: the button, the story, every card the same as the page
  let p=await pg();
  ok("Corp Dev: Year wrapped in Year in review", (await txt(p,"#ywOpen"))==="Year wrapped" && await p.evaluate(()=>S.view==="review"));
  const tiles=await p.$$eval(".yrtile b",t=>t.map(x=>x.textContent)), headline=await p.$$eval(".yrhead li",l=>l.map(x=>x.textContent));
  await p.click("#ywOpen"); await p.waitForTimeout(200); await hold(p);
  ok("it opens over the page: a dialog, the page behind inert, focus on the card's heading", await isOpen(p) && await p.evaluate(()=>document.querySelector("#ywRoot .yw").getAttribute("role")==="dialog" && document.querySelector("#ywRoot .yw").getAttribute("aria-modal")==="true" && document.querySelector("main").inert && document.activeElement.id==="ywH"));
  ok("the first card: 2026 in deals, the same count as the page's tile", JSON.stringify(await cur(p))===JSON.stringify({i:0,key:"total",h:"2026 in deals",big:tiles[0],pos:"1 of 11"}), await cur(p));
  ok("one thin progress bar per card, the first current", await p.evaluate(()=>{ const b=[...document.querySelectorAll("#ywBars i")]; return b.length===11 && b[0].className==="cur" && b.slice(1).every(x=>x.className===""); }));
  ok("the full window, in the navy field", await p.evaluate(()=>{ const r=document.querySelector("#ywRoot .yw").getBoundingClientRect(); return r.width===innerWidth && r.height===innerHeight && getComputedStyle(document.querySelector("#ywRoot .yw")).backgroundColor==="rgb(38, 33, 102)"; }));
  await p.waitForTimeout(1500);   // the slide-in and count-up are done
  await p.screenshot({path:OUTDIR+"/wrapped-desk-1.png"});
  // walk every card with the arrow key, reading each
  const seen=[]; for(let i=0;i<11;i++){ seen.push(await cur(p)); await p.keyboard.press("ArrowRight"); await p.waitForTimeout(30); }
  ok("ArrowRight walks every card in order and stops at the last", seen.map(s=>s.key).join()===ORDER && (await cur(p)).i===10, seen.map(s=>s.key));
  const big=k=>(seen.find(s=>s.key===k)||{}).big;
  ok("the figures are the page's: EV, Internal and External, still live", headline.some(l=>l.startsWith("Total EV looked at: "+big("ev"))) && headline.some(l=>l.startsWith(`External ${big("track")}`)) && big("live")===tiles[1] && big("ev")==="$880M", [headline, big("ev"), big("track"), big("live")]);
  ok("the furthest along is a codename; quickest to LOI from the history; the firm as the top source", big("star")==="Project Elm" && big("quick")==="19" && big("source")===FIRM && big("month")==="March" && big("passed")==="2" && big("reach")==="6", seen.map(s=>s.big));
  ok("the cards' text matches the pure block's", await p.evaluate(()=>{ const {cards}=ywNow(); return JSON.stringify(cards)===JSON.stringify(S.yw.cards); }));
  ok("every card readable: contrast checked on this card", (await contrast(p)).length===0, await contrast(p));
  for(const k of [0,1,2,3,4,5,6,7,8,9]){ await p.keyboard.press("Home"); for(let j=0;j<k;j++) await p.keyboard.press("ArrowRight"); const bad=await contrast(p); if(bad.length){ ok("contrast on card "+k, false, bad); } }
  ok("contrast checked on every card (AA: 4.5, 3 for large text)", true);
  await p.keyboard.press("Home"); ok("Home: the first card", (await cur(p)).i===0);
  await p.keyboard.press("End"); ok("End: the summary", (await key(p))==="summary" && (await txt(p,"#ywH"))==="2026 wrapped");
  await p.keyboard.press("ArrowLeft"); ok("ArrowLeft: back one", (await key(p))==="live");
  await p.keyboard.press("PageUp"); ok("PageUp: back one", (await key(p))==="quick");
  await p.keyboard.press("PageDown"); ok("PageDown: on one", (await key(p))==="live");
  await p.keyboard.press("Home");
  // click either half; the buttons
  const box=await p.evaluate(()=>{ const r=document.getElementById("ywStage").getBoundingClientRect(); return {x:r.left, y:r.top, w:r.width, h:r.height}; });
  await p.mouse.click(box.x+box.w*0.8, box.y+box.h*0.5); await p.waitForTimeout(50);
  ok("a click on the right half: the next card", (await cur(p)).i===1);
  await p.mouse.click(box.x+box.w*0.2, box.y+box.h*0.5); await p.waitForTimeout(50);
  ok("a click on the left half: the card before", (await cur(p)).i===0);
  ok("Previous is off on the first card", await p.evaluate(()=>document.querySelector('#ywRoot [data-act="yw-prev"]').disabled));
  await p.click('#ywRoot [data-act="yw-next"]'); ok("Next: on one, focus on the heading", (await cur(p)).i===1 && await p.evaluate(()=>document.activeElement.id==="ywH"));
  await p.click('#ywRoot [data-act="yw-prev"]'); ok("Previous: back one", (await cur(p)).i===0);
  // Tab stays inside
  const tabs=[]; for(let i=0;i<8;i++){ await p.keyboard.press("Tab"); tabs.push(await p.evaluate(()=>!!document.activeElement.closest("#ywRoot"))); }
  ok("Tab stays in the story", tabs.every(Boolean), tabs);
  await p.keyboard.press("Escape"); await p.waitForTimeout(100);
  ok("Escape leaves; focus back on Year wrapped; the page no longer inert", !(await isOpen(p)) && await p.evaluate(()=>document.activeElement.id==="ywOpen" && !document.querySelector("main").inert && !document.body.classList.contains("yw-on") && S.yw===null));
  // the clock: on by itself after six seconds; held while hovered, while a button has the keyboard focus, and with Pause
  await p.mouse.move(5,5);
  await p.click("#ywOpen"); await p.waitForTimeout(100); await p.mouse.move(box.x+box.w/2, 2); await p.evaluate(()=>{ S.yw.hover=false; ywSync(); });
  await p.clock.runFor(5000); ok("auto: still on the first card at five seconds", (await cur(p)).i===0);
  await p.clock.runFor(1200); ok("auto: the next card after about six seconds", (await cur(p)).i===1);
  ok("the progress bars: the first done, the second current", await p.evaluate(()=>{ const b=[...document.querySelectorAll("#ywBars i")]; return b[0].className==="done" && b[1].className==="cur"; }));
  await p.mouse.move(box.x+box.w*0.5, box.y+box.h*0.5); await p.waitForTimeout(50);
  await p.clock.runFor(20000); ok("hovered: it waits", (await cur(p)).i===1 && await p.evaluate(()=>document.querySelector("#ywRoot .yw").classList.contains("held")));
  await p.mouse.move(box.x+box.w/2, 2); await p.waitForTimeout(50);
  await p.clock.runFor(6200); ok("the pointer away: it carries on", (await cur(p)).i===2);
  await p.keyboard.press("Tab");   // the keyboard on a button
  ok("a button with the keyboard focus holds it", await p.evaluate(()=>S.yw.focus===true && document.activeElement.matches("#ywRoot .ywbtn:focus-visible")));
  await p.clock.runFor(20000); ok("held while focused", (await cur(p)).i===2);
  await p.keyboard.press("ArrowRight"); await p.waitForTimeout(30);
  ok("moving on puts the focus on the heading again, and the clock runs", (await cur(p)).i===3 && await p.evaluate(()=>S.yw.focus===false && !document.querySelector("#ywRoot .yw").classList.contains("held")));
  await p.click('#ywRoot [data-act="yw-pause"]'); await p.mouse.move(box.x+box.w/2, 2); await p.evaluate(()=>{ S.yw.hover=false; ywSync(); });
  ok("Pause: pressed, says Play", (await p.getAttribute('#ywRoot [data-act="yw-pause"]',"aria-pressed"))==="true" && (await txt(p,'#ywRoot [data-act="yw-pause"]'))==="Play");
  await p.clock.runFor(20000); ok("paused: it waits", (await cur(p)).i===3);
  await p.click('#ywRoot [data-act="yw-pause"]'); await p.mouse.move(box.x+box.w/2, 2);
  await p.clock.runFor(6200); ok("Play: it carries on", (await cur(p)).i===4);
  await p.keyboard.press("End"); await p.clock.runFor(20000); ok("the last card stays", (await key(p))==="summary");
  ok("animation on: the count-up and slide-in run", await p.evaluate(()=>{ ywGo(0); const c=document.querySelector("#ywStage .ywcnt"); return getComputedStyle(c).animationName.includes("ywcount") && getComputedStyle(c,"::after").content.includes("counter") && getComputedStyle(document.querySelector("#ywStage .ywkick")).animationName==="ywin"; }));
  await p.keyboard.press("End");
  // Copy as text and the slides, from the summary
  ok("the summary: the main numbers, Copy as text and Download (.pptx)", JSON.stringify(await p.$$eval("#ywStage .ywsum dd",d=>d.slice(0,3).map(x=>x.textContent)))==='["9","March","$880M"]' && !!(await p.$('#ywStage [data-act="yw-copy"]')) && !!(await p.$('#ywStage [data-act="yw-pptx"]')));
  await p.click('#ywStage [data-act="yw-copy"]'); await p.waitForTimeout(100); await p.clock.runFor(100);
  const copied=await p.evaluate(()=>navigator.clipboard.readText());
  ok("Copy as text: the block's text", copied===await p.evaluate(()=>ywText(S.yw.cards, 2026, false)) && copied.startsWith("2026 wrapped: the deals we looked at\n- 2026 in deals: 9 deals looked at") && copied.includes(`- Where they came from: ${FIRM} 4 deals`) && (await txt(p,"#ywLive"))==="2026 wrapped copied as text", copied);
  await p.clock.resume();
  const [dl]=await Promise.all([p.waitForEvent("download",{timeout:30000}), p.click('#ywStage [data-act="yw-pptx"]')]);
  ok("Download (.pptx): named for the year", dl.suggestedFilename()==="Ascot-year-wrapped-2026.pptx", dl.suggestedFilename());
  const f=path.join(OUTDIR,"wrapped.pptx"); await dl.saveAs(f);
  const dir=path.join(OUTDIR,"yw-pptx"); fs.rmSync(dir,{recursive:true,force:true}); fs.mkdirSync(dir);
  cp.execFileSync("unzip",["-q",f,"-d",dir]);
  const slides=fs.readdirSync(path.join(dir,"ppt/slides")).filter(x=>/^slide\d+\.xml$/.test(x)), sx=n=>fs.readFileSync(path.join(dir,"ppt/slides",`slide${n}.xml`),"utf8");
  ok("pptx: one slide per card", slides.length===11, slides);
  ok("pptx: each card's figure on its slide, in its colour", sx(1).includes("2026 in deals") && sx(1).includes(">9<") && sx(1).includes('srgbClr val="262166"') && sx(3).includes("$880M") && sx(3).includes("EV known for 7 of 9") && sx(2).includes('srgbClr val="00539E"') && sx(3).includes('srgbClr val="00857C"') && sx(4).includes('srgbClr val="944599"')
    && sx(7).includes("Project Elm") && sx(9).includes(">19<") && sx(9).includes("Project Gale"), [sx(1).slice(0,400)]);
  ok("pptx: the summary slide with the main numbers", sx(11).includes("2026 wrapped") && sx(11).includes("Deals looked at") && sx(11).includes("$880M") && sx(11).includes("Quickest to LOI (Project Gale)"));
  ok("pptx: no deal lead anywhere", slides.every(n=>!fs.readFileSync(path.join(dir,"ppt/slides",n),"utf8").includes("Lead Person Zed")));
  // leaving the view closes it; forgetSession clears it
  await p.keyboard.press("Escape"); await p.click("#ywOpen"); await p.waitForTimeout(100);
  await p.evaluate(()=>{ location.hash="#deals"; }); await p.waitForTimeout(300);
  ok("going to another view closes it", !(await isOpen(p)) && await p.evaluate(()=>S.yw===null && !document.querySelector("main").inert));
  await p.evaluate(()=>{ location.hash="#review"; }); await p.waitForTimeout(300); await p.click("#ywOpen"); await p.waitForTimeout(100);
  ok("forgetSession clears it", await p.evaluate(()=>{ const had=!!S.yw; forgetSession(); return had && S.yw===null && !document.querySelector("#ywRoot .yw") && !document.body.classList.contains("yw-on"); }));
  ok("What's new: an entry for both roles", await p.evaluate(()=>{ const e=WHATS_NEW.find(x=>x.title==="Year wrapped"); return !!e && e.roles.includes("ceo") && e.roles.includes("corpdev") && wnCheck(WHATS_NEW).length===0; }));
  await p.close();

  // ---- 2b. Deleted deals (0018): Corp Dev's story counts a deal in the trash; the switch off leaves it out
  const trashY5=async p=>p.evaluate(async ceo=>{ const M=window.__mock; if(ceo) M.store.profiles.u1.role="corpdev"; const {error}=await S.sb.rpc("archive_deal",{deal_id:"y5", expected_updated_at:M.store.deals.y5.updated_at}); if(ceo) M.store.profiles.u1.role="ceo"; if(error) throw new Error(error.message); await refetch("deals"); }, !!(await p.evaluate(()=>isCEO())));
  p=await pg();
  await trashY5(p); await p.waitForTimeout(400);
  await p.click("#ywOpen"); await p.waitForTimeout(200); await hold(p);
  let dcards=await p.evaluate(()=>S.yw.cards);
  ok("deleted: Corp Dev's story still counts the deal in the trash (9), says so, and names it deleted on its card", dcards.map(c=>c.key).join()===ORDER && card(dcards,"total").big==="9" && card(dcards,"total").small.endsWith("Includes 1 deleted deal.")
    && card(dcards,"star").big==="Project Elm" && card(dcards,"star").small==="Deleted 15 Dec 2026.", [card(dcards,"total"), card(dcards,"star")]);
  await p.keyboard.press("End"); await p.waitForTimeout(100);
  ok("deleted: the summary card's small print says the deleted deal is included", (await txt(p,"#ywStage .ywsmall")).startsWith("From Year in review 2026: deals in the tracker and 1 deleted deal (in the trash)."), await txt(p,"#ywStage .ywsmall"));
  await p.click('#ywStage [data-act="yw-copy"]'); await p.waitForTimeout(100);
  ok("deleted: Copy as text carries it", (await p.evaluate(()=>navigator.clipboard.readText())).includes("Includes 1 deleted deal"));
  await p.keyboard.press("Escape"); await p.waitForTimeout(100);
  await p.click("#yrDelSw"); await p.waitForTimeout(200);
  await p.click("#ywOpen"); await p.waitForTimeout(200); await hold(p);
  dcards=await p.evaluate(()=>S.yw.cards);
  ok("deleted, the switch off: the story leaves it out (8), with no mention", card(dcards,"total").big==="8" && !JSON.stringify(dcards).includes("eleted"), card(dcards,"total"));
  await p.keyboard.press("Escape"); await p.close();

  // ---- 3. The CEO: the same story, Origin in place of the banker's firm, no lead
  p=await pg({ceo:true, hash:"#review"});
  ok("CEO: Year wrapped in Year in review", await p.evaluate(()=>isCEO()) && (await txt(p,"#ywOpen"))==="Year wrapped");
  await p.click("#ywOpen"); await p.waitForTimeout(100); await hold(p);
  const ceoCards=await p.evaluate(()=>S.yw.cards);
  ok("CEO: the same cards, the source by Origin", ceoCards.map(c=>c.key).join()===ORDER && card(ceoCards,"source").big==="Banker-led" && card(ceoCards,"source").small==="By each deal's Origin." && card(ceoCards,"total").big==="9", card(ceoCards,"source"));
  ok("CEO: never the banker's firm or the deal lead", !JSON.stringify(ceoCards).includes(FIRM) && !JSON.stringify(ceoCards).includes("Lead Person Zed"));
  await p.keyboard.press("ArrowRight"); ok("CEO: the keyboard moves on", (await cur(p)).i===1);
  await p.keyboard.press("End"); await p.click('#ywStage [data-act="yw-copy"]'); await p.waitForTimeout(100);
  ok("CEO: Copy as text", (await p.evaluate(()=>navigator.clipboard.readText())).includes("- Where they came from: Banker-led 4 deals"));
  await p.keyboard.press("Escape"); ok("CEO: Escape returns to the button", await p.evaluate(()=>document.activeElement.id==="ywOpen"));
  // a deal Corp Dev moved to the trash: never in the CEO's story
  await trashY5(p); await p.waitForTimeout(400);
  await p.click("#ywOpen"); await p.waitForTimeout(100); await hold(p);
  const ceoDel=await p.evaluate(()=>S.yw.cards);
  ok("CEO: a deal in the trash is never in the story (8 deals), and nothing says deleted", card(ceoDel,"total").big==="8" && !JSON.stringify(ceoDel).includes("eleted") && !JSON.stringify(ceoDel).includes("Project Elm") && await p.evaluate(()=>!S.yrDel), card(ceoDel,"total"));
  await p.keyboard.press("End"); await p.waitForTimeout(50);
  ok("CEO: the summary's small print is as before (not the trash)", (await txt(p,"#ywStage .ywsmall")).startsWith("From Year in review 2026: deals in the tracker, not the trash."));
  await p.keyboard.press("Escape");
  await p.close();

  // ---- 4. Reduced motion: nothing moves by itself and nothing animates
  p=await pg({still:true});
  await p.click("#ywOpen"); await p.waitForTimeout(100); await hold(p);
  await p.mouse.move(2,2); await p.clock.runFor(30000);
  ok("reduced motion: no auto-advance", (await cur(p)).i===0 && await p.evaluate(()=>document.querySelector("#ywRoot .yw").classList.contains("held")));
  ok("reduced motion: no Pause button (nothing to pause)", await p.evaluate(()=>document.querySelector('#ywRoot [data-act="yw-pause"]').hidden));
  ok("reduced motion: no animation at all; the number is plain text", await p.evaluate(()=>[...document.querySelectorAll("#ywRoot, #ywRoot *")].every(e=>getComputedStyle(e).animationName==="none") && getComputedStyle(document.querySelector("#ywStage .ywcnt"),"::after").content==="none" && document.querySelector("#ywStage .ywv").getBoundingClientRect().width>10));
  await p.keyboard.press("ArrowRight"); ok("reduced motion: the keyboard still moves", (await cur(p)).i===1);
  await p.close();

  // ---- 5. Another year; no history; example data; a year with no deals
  p=await pg({hash:"#review/2025"});
  await p.click("#ywOpen"); await p.waitForTimeout(100);
  ok("2025: its own cards, from its own figures", (await txt(p,"#ywH"))==="2025 in deals" && (await cur(p)).big==="4" && (await p.evaluate(()=>S.yw.cards.map(c=>c.key).join()))==="total,ev,reach,source,track,star,passed,live,summary");
  await p.close();
  p=await pg({noHistory:true});
  await p.click("#ywOpen"); await p.waitForTimeout(100);
  ok("no change history: no quickest to LOI, how far by stage today", await p.evaluate(()=>!S.yw.cards.some(c=>c.key==="quick") && S.yw.cards.find(c=>c.key==="reach").small.startsWith("By each deal's stage today")));
  await p.close();
  p=await pg({deals:[], noHistory:true});
  ok("example data: the button is there", await p.evaluate(()=>demoMode()) && !!(await p.$("#ywOpen")));
  await p.click("#ywOpen"); await p.waitForTimeout(100); await p.keyboard.press("End");
  ok("example data: marked on the summary", (await txt(p,"#ywH"))==="2026 wrapped (example data)");
  const [dx]=await Promise.all([p.waitForEvent("download",{timeout:30000}), p.click('#ywStage [data-act="yw-pptx"]')]);
  ok("example data: the slides download", dx.suggestedFilename()==="Ascot-year-wrapped-2026-example.pptx", dx.suggestedFilename());
  await p.close();
  p=await pg({deals:DEALS.filter(d=>d.id==="y10"||d.id==="y11"), noHistory:true});
  ok("a year with no deals: no Year wrapped button", (await txt(p,"#yrTitle"))==="Year in review 2026" && !(await p.$("#ywOpen")));
  await p.close();

  // ---- 6. Hostile codenames stay text
  p=await pg({hostile:true});
  await p.click("#ywOpen"); await p.waitForTimeout(100);
  await p.evaluate(()=>ywGo(S.yw.cards.findIndex(c=>c.key==="star")));
  ok("hostile: the codename shown as text, nothing runs", await p.evaluate(h=>window.__pwn===undefined && !document.querySelector("#ywRoot img,#ywRoot script") && document.querySelector("#ywStage .ywbig").textContent===h, HOSTILE));
  await p.keyboard.press("End"); await p.click('#ywStage [data-act="yw-copy"]'); await p.waitForTimeout(100);
  ok("hostile: copied as text", (await p.evaluate(()=>navigator.clipboard.readText())).includes("<script>window.__pwn=2</script>"));
  await p.close();

  // ---- 7. A phone in portrait
  p=await pg({vp:{width:390,height:844}});
  await p.tap("#ywOpen"); await p.waitForTimeout(150); await hold(p);
  ok("phone: the card fills the screen", await p.evaluate(()=>{ const r=document.querySelector("#ywRoot .yw").getBoundingClientRect(); return r.width===390 && r.height===844; }));
  ok("phone: no sideways scroll", await noScroll(p));
  await p.waitForTimeout(1500);   // the slide-in and count-up are done
  await p.screenshot({path:OUTDIR+"/wrapped-phone-1.png"});
  const pb=await p.evaluate(()=>{ const r=document.getElementById("ywStage").getBoundingClientRect(); return {x:r.left, y:r.top, w:r.width, h:r.height}; });
  await p.touchscreen.tap(pb.x+pb.w*0.85, pb.y+pb.h*0.5); await p.waitForTimeout(50);
  ok("phone: a tap on the right half moves on", (await cur(p)).i===1);
  await p.touchscreen.tap(pb.x+pb.w*0.15, pb.y+pb.h*0.5); await p.waitForTimeout(50);
  ok("phone: a tap on the left half goes back", (await cur(p)).i===0);
  await p.clock.runFor(6200); ok("phone: a tap doesn't count as hovering; it moves on by itself", (await cur(p)).i===1);
  await p.evaluate(()=>ywGo(S.yw.cards.findIndex(c=>c.key==="source")));
  ok("phone: a long name wraps, no sideways scroll", await noScroll(p));
  await p.waitForTimeout(1500);   // the slide-in and count-up are done
  await p.screenshot({path:OUTDIR+"/wrapped-phone-2.png"});
  await p.evaluate(()=>ywGo(S.yw.cards.length-1));
  ok("phone: the summary fits across", await noScroll(p));
  await p.close();
  p=await pg();
  await p.click("#ywOpen"); await p.waitForTimeout(100); await hold(p);
  await p.evaluate(()=>ywGo(S.yw.cards.findIndex(c=>c.key==="source"))); await p.waitForTimeout(1500);
  await p.screenshot({path:OUTDIR+"/wrapped-desk-2.png"});
  await p.close();

  ok("nothing requested outside the page and the mock", stray.length===0, stray);
  ok("no page errors", errs.length===0, errs);
  await b.close();
  console.log(`${pass} passed, ${fail} failed`); process.exit(fail?1:0);
})().catch(e=>{ console.log("FAIL crashed: "+(e&&e.stack||e)); console.log(`${pass} passed, ${fail+1} failed`); process.exit(1); });
