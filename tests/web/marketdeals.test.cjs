// Other active deals in the market (Deals > Market deals, Corp Dev only): Business Insurance headlines from the Worker's
// /market-feed on the Cloudflare copy (stubbed here), the plain message on the GitHub Pages copy, "In the tracker"
// matching, pasting mixed text (only deal lines offered, the keyword shown, the pasted text never kept or sent),
// ticking and saving to the one settings row with compare-and-set, the 300-item cap, remove and Undo, filters and
// search, hostile headlines and links, the CEO (nothing), the link from Insights, What's new, sign-out, and the phone
// layout. Every company, headline and figure here is made up.
const OUTDIR=require("path").join(__dirname,"../out"); require("fs").mkdirSync(OUTDIR,{recursive:true});
const { chromium } = require("playwright"); const fs=require("fs"), path=require("path");
const WEB=path.join(__dirname,"../../web"); const MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8"); const BASE="http://localhost:8123/";
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };

const now=Date.now(), DAY=86400e3;
const iso=ms=>{ const d=new Date(ms); return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10); };
const HOSTILE=`<img src=x onerror="window.__xss=1">`;
const SEED=[
  ["deals","d1",{codename:"Project Harbor",target:"Linden Specialty",stage:"Diligence",type:"Acquisition",updatedAt:now}],
  ["deals","d2",{codename:"Project Quay",target:"Oak",stage:"Screening",updatedAt:now}],
  ["bankers","b1",{name:"Ann Lee",firm:"Example Partners"}],
  ["settings","links",{lookupUrl:"https://lookup.example.test/"}],
];
const FEED={source:"Business Insurance", fetchedAt:new Date(now).toISOString(), cached:false, items:[
  {source:"Business Insurance", title:"Linden Specialty Insurance agrees sale to Made-up Capital", link:"https://www.businessinsurance.com/linden-sale/", date:new Date(now-1*DAY).toISOString(), summary:"Terms weren't disclosed."},
  {source:"Business Insurance", title:"Harbor Brokers buys Sample Agency", link:"https://www.businessinsurance.com/harbor/", date:new Date(now-2*DAY).toISOString(), summary:""},
  {source:"Business Insurance", title:"Oakwood Partners acquires Example MGA", link:"https://www.businessinsurance.com/oakwood/", date:new Date(now-3*DAY).toISOString(), summary:""},
  {source:"Business Insurance", title:"Headline "+HOSTILE, link:"https://www.businessinsurance.com/hostile/", date:new Date(now-4*DAY).toISOString(), summary:HOSTILE},
  {source:"Business Insurance", title:"A script link", link:"javascript:window.__xss=2", date:new Date(now-4*DAY).toISOString()},
  {source:"Business Insurance", title:"Another site", link:"https://elsewhere.example.test/x", date:new Date(now-4*DAY).toISOString()},
]};
const PASTE=[
  "Insurance Insider daily | 15 December",
  "View this email in your browser",
  "- Made-up Holdings acquires Sample Program Partners https://news.example.test/story-1",
  "* Example Re puts its specialty unit up for sale",
  "zebra-marker: the weather in London is mild today",
  "2. Northwind Capital takes minority stake in Tarrow MGA",
  "Our team: people and moves this week",
  "Unsubscribe from this deal newsletter",
  "Made-up Holdings acquires Sample Program Partners",
  "Example Brokerage files for IPO",
  "ok",
].join("\n");

(async()=>{
  const b=await chromium.launch(); const errs=[], stray=[];
  async function pg(opts={}){
    const ctx=await b.newContext({viewport:opts.vp||{width:1440,height:900}});
    const p=await ctx.newPage(); p.on("pageerror",e=>errs.push(String(e)));
    p.reqs=[]; p.feedReqs=[];
    const cfg={supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k", ...(opts.cloudflare?{build:{host:"cloudflare"}}:opts.pages?{build:{host:"github-pages"}}:{})};
    await ctx.route("**/*",r=>{ const u=r.request().url(); p.reqs.push(u+" "+(r.request().postData()||""));
      if(u===BASE+"market-feed"){ p.feedReqs.push({method:r.request().method(), headers:r.request().headers()}); const a=opts.feed||{status:200, body:FEED}; return r.fulfill({status:a.status,contentType:"application/json",body:JSON.stringify(a.body)}); }
      if(u.includes("/functions/v1/")) return r.fulfill({status:404,contentType:"application/json",body:'{"code":"NOT_FOUND"}'});
      if(/supabase\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:MOCK});
      if(/config\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:"window.DEALDESK_CONFIG="+JSON.stringify(cfg)+";"});
      if(u.startsWith(BASE)) return r.fulfill({contentType:"text/html",body:fs.readFileSync(WEB+"/index.html","utf8")});
      if(/google\.com\/s2\/favicons/.test(u)) return r.fulfill({status:404,body:""});
      stray.push(u); return r.fulfill({status:404,body:""}); });
    await ctx.addInitScript(s=>{ window.__seed=s; },opts.seed||SEED);
    await p.goto(BASE+(opts.hash||"#market")); await p.waitForTimeout(500);
    if(opts.ceo) await p.evaluate(()=>{ S.session.role="ceo"; route(); });
    await p.waitForTimeout(150);
    return p; }
  const txt=(p,sel)=>p.textContent(sel).then(t=>(t||"").replace(/\s+/g," ").trim()).catch(()=>"");
  const noScroll=p=>p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth);
  const writes=p=>p.evaluate(()=>window.__mock.log.filter(l=>l.op!=="select"));
  const row=p=>p.evaluate(()=>window.__mock.row("settings","market_deals"));
  const heads=p=>p.$$eval("#mkList li .mkh > a:not(.mkin-t), #mkList li .mkh > .t1",a=>a.map(x=>x.firstChild.textContent));
  const paste=async(p,text)=>{ await p.fill("#mk_paste",text); await p.click('[data-act="mk-find"]'); await p.waitForTimeout(120); };

  // ---- 1. Where it lives, on the Cloudflare copy: the feed
  let p=await pg({cloudflare:true, hash:"#deals"});
  ok("Deals toolbar: a Market deals link", await p.isVisible("#mkBtn") && (await p.getAttribute("#mkBtn","href"))==="#market" && (await txt(p,"#mkBtn"))==="Market deals");
  ok("on the Deals tab nothing asks for the feed", p.feedReqs.length===0);
  await p.click("#mkBtn"); await p.waitForTimeout(400);
  ok("opens #market with its own Market deals tab current", await p.evaluate(()=>location.hash==="#market" && S.view==="market") && (await p.getAttribute('nav.tabs a[data-view="market"]',"aria-current"))==="page" && (await p.getAttribute('nav.tabs a[data-view="deals"]',"aria-current"))==="false");
  ok("title in sentence case", (await txt(p,"#mkTitle"))==="Other active deals in the market");
  ok("the feed is asked for once, from the page's own /market-feed", p.feedReqs.length===1 && p.feedReqs[0].method==="GET");
  ok("Business Insurance headlines listed newest first; javascript: and another site's link dropped", JSON.stringify(await heads(p))===JSON.stringify(["Linden Specialty Insurance agrees sale to Made-up Capital","Harbor Brokers buys Sample Agency","Oakwood Partners acquires Example MGA","Headline "+HOSTILE]), await heads(p));
  ok("each item: date, headline link opening in a new tab, source", await p.evaluate(()=>{ const li=document.querySelector("#mkList li"); const a=li.querySelector(".mkh > a");
    return a.href==="https://www.businessinsurance.com/linden-sale/" && a.target==="_blank" && /noopener/.test(a.rel) && /noreferrer/.test(a.rel) && /Business Insurance/.test(li.querySelector(".mks").textContent) && li.querySelector(".mkd").textContent.trim()!=="n/d"; }));
  ok("no javascript: link anywhere", (await p.$$('#view a[href^="javascript:"]')).length===0 && !(await p.evaluate(()=>document.getElementById("view").innerHTML)).includes("elsewhere.example.test"));
  ok("a hostile headline and summary stay text", (await p.$$("#view img, #view [onerror]")).length===0 && (await p.evaluate(()=>window.__xss))===undefined);
  ok("the feed line says how many and offers Check again", /^4 Business Insurance headlines from its public mergers and acquisitions feed, checked .+\. Check again$/.test(await txt(p,"#mkFeedNote")), await txt(p,"#mkFeedNote"));
  // In the tracker
  const tags=await p.$$eval("#mkList li",ls=>ls.map(li=>{ const a=li.querySelector(".mkin-t"); return a ? a.getAttribute("href") : ""; }));
  ok("In the tracker: target (two words, held whole) and codename (one word, an exact word) link to their deal; a one-word target only as an exact word (Oak is not Oakwood)", JSON.stringify(tags)===JSON.stringify(["#deal/d1","#deal/d1","",""]), tags);
  ok("the tag reads In the tracker", /^In the tracker/.test(await txt(p,"#mkList li .mkin-t")));
  ok("opening the view only reads", (await writes(p)).length===0);
  await p.click('[data-act="mk-feed"]'); await p.waitForTimeout(250);
  ok("Check again asks the feed again", p.feedReqs.length===2);
  // ---- the pure rules
  ok("the match rule on its own (a one-word name is any exact word of the headline, so a one-word target can match inside a longer name)", await p.evaluate(()=>{ const k=mkKeys([{id:"a",target:"National",codename:"Project Fen"},{id:"b",target:"First Coastal Title",codename:""}]);
    return mkMatch("First National Title sold",k)?.id==="a" && !mkMatch("Nationwide buys Nationals",k) && mkMatch("National sold to buyer",k)?.id==="a" && mkMatch("Fen Holdings deal",k)?.id==="a" && !mkMatch("Fenwick buys",k) && mkMatch("Buyer takes First Coastal Title Group",k)?.id==="b" && !mkMatch("",k) && !mkMatch("anything",[]); }));
  ok("the keyword rule shows the word it matched", await p.evaluate(()=>mkKeyword("Example Co acquires Sample")==="acquires" && mkKeyword("Up for SALE")==="for SALE" && mkKeyword("Sale agreed")==="Sale" && mkKeyword("Firm raises capital")==="raises capital" && mkKeyword("Rates rise again")==="" && mkKeyword("Weather today")===""));
  await p.close();

  // ---- 2. The feed fails: a plain message and Try again
  p=await pg({cloudflare:true, feed:{status:502, body:{error:"feed_unavailable", message:"Business Insurance's headlines can't be fetched right now. Try again later."}}});
  ok("a failing feed: the Worker's plain message and Try again; the rest of the view works", /^Couldn't load Business Insurance headlines\. Business Insurance's headlines can't be fetched right now\. Try again later\. Try again$/.test(await txt(p,"#mkFeedNote")) && await p.isVisible("#mk_paste"), await txt(p,"#mkFeedNote"));
  await p.close();
  p=await pg({cloudflare:true, feed:{status:200, body:"<html>not json</html>"}});
  ok("an answer that isn't the feed's: shown as an error, not a crash", /^Couldn't load Business Insurance headlines\./.test(await txt(p,"#mkFeedNote")));
  await p.close();

  // ---- 3. The GitHub Pages copy: no feed, a plain message
  for(const [label,o] of [["GitHub Pages copy",{pages:true}],["a copy with no build stamp",{}]]){
    p=await pg(o);
    ok(`${label}: says the feed is only on the Cloudflare link, and never asks for it`, /^Business Insurance headlines are only on the Cloudflare link of the deal desk/.test(await txt(p,"#mkFeedNote")) && p.feedReqs.length===0 && !p.reqs.some(u=>u.includes("market-feed")));
    await p.close();
  }

  // ---- 4. Paste, tick, save
  p=await pg({pages:true});
  await paste(p,PASTE);
  const cands=await p.$$eval("#mkReview li",ls=>ls.map(li=>({t:li.querySelector("label span").textContent, kw:li.querySelector(".mkkw b").textContent, u:li.querySelector('input[type=url]').value, on:li.querySelector("input[type=checkbox]").checked})));
  ok("only the deal lines are offered: bullets and numbering trimmed, boilerplate, short lines and repeats left out", JSON.stringify(cands.map(c=>c.t))===JSON.stringify(["Made-up Holdings acquires Sample Program Partners","Example Re puts its specialty unit up for sale","Northwind Capital takes minority stake in Tarrow MGA","Example Brokerage files for IPO"]), cands.map(c=>c.t));
  ok("each shows the keyword it matched", JSON.stringify(cands.map(c=>c.kw))===JSON.stringify(["acquires","for sale","stake","IPO"]), cands.map(c=>c.kw));
  ok("a link in the line becomes its link", cands[0].u==="https://news.example.test/story-1" && cands[1].u==="");
  ok("nothing is ticked until you tick it", cands.every(c=>!c.on));
  ok("the paste box is emptied once read, and the live line counts", (await p.inputValue("#mk_paste"))==="" && /^4 lines look like deal news\. Tick the ones to keep\.$/.test(await txt(p,"#mkLive")));
  ok("finding lines writes nothing", (await writes(p)).length===0);
  await p.click('[data-act="mk-save"]'); await p.waitForTimeout(150);
  ok("saving with nothing ticked writes nothing", (await writes(p)).length===0);
  const boxes=await p.$$("#mkReview input[type=checkbox]");
  await boxes[0].check(); await boxes[2].check();
  await p.fill("#mkn_c2","Ask Ann about it"); await p.fill("#mku_c2","javascript:window.__xss=3");
  await p.fill("#mk_src","Made-up Daily");
  await p.click('[data-act="mk-save"]'); await p.waitForTimeout(400);
  let r=await row(p);
  ok("saving writes the ticked lines only, to settings market_deals", r && r.doc.items.length===2 && r.doc.items[0].t==="Made-up Holdings acquires Sample Program Partners" && r.doc.items[1].t==="Northwind Capital takes minority stake in Tarrow MGA", r);
  ok("each saved item: date pasted, headline, source as edited, link (http only), note", r.doc.items.every(e=>e.d===iso(Date.now()) && e.s==="Made-up Daily" && typeof e.id==="string") && r.doc.items[0].u==="https://news.example.test/story-1" && !("u" in r.doc.items[1]) && r.doc.items[1].n==="Ask Ann about it" && !("n" in r.doc.items[0]), r.doc.items);
  ok("the pasted text itself was never sent: neither the other lines nor the unticked deal lines", !p.reqs.some(u=>/zebra-marker|weather in London|Insider daily|specialty unit up for sale|files for IPO/.test(decodeURIComponent(u))));
  ok("the write is a compare-and-set insert of the new row", (await writes(p)).filter(w=>w.table==="settings").length===1);
  ok("saved: the review closes and the live line says so", (await p.$$("#mkReview li")).length===0 && (await txt(p,"#mkLive"))==="Saved 2 items.");
  ok("the saved items show in the list, marked pasted with their source", /Made-up Daily · pasted/.test(await txt(p,"#mkList")) && (await heads(p)).includes("Northwind Capital takes minority stake in Tarrow MGA") && /Ask Ann about it/.test(await txt(p,"#mkList")));
  ok("the default source is Insurance Insider", await p.evaluate(()=>MK_SRC)==="Insurance Insider");
  // saving again, with the default source: stored without a source field, newest first
  await paste(p,"Example Re puts its specialty unit up for sale");
  ok("the source box keeps the last source typed, for the next paste from the same newsletter", (await p.inputValue("#mk_src"))==="Made-up Daily");
  await p.fill("#mk_src","Insurance Insider"); await p.click('[data-act="mk-tick-all"]'); await p.waitForTimeout(80);
  ok("Tick all ticks every line and moves to Save", await p.evaluate(()=>[...document.querySelectorAll("#mkReview input[type=checkbox]")].every(x=>x.checked) && document.activeElement?.dataset.act==="mk-save"));
  await p.click('[data-act="mk-save"]'); await p.waitForTimeout(400);
  r=await row(p);
  ok("Tick all, then save: newest on top, default source not stored", r.doc.items.length===3 && r.doc.items[0].t==="Example Re puts its specialty unit up for sale" && !("s" in r.doc.items[0]) && /Insurance Insider · pasted/.test(await txt(p,"#mkList")));
  ok("a second save is a compare-and-set update", (await writes(p)).some(w=>w.table==="settings" && w.op==="update" && w.cas));
  // someone else saves between the read and the write: both kept
  await p.evaluate(()=>{ const d=JSON.parse(JSON.stringify(window.__mock.store.settings.market_deals.doc)); d.items.unshift({id:"other1", d:"2026-12-01", t:"Someone else's made-up acquisition line"}); window.__mock.bumpBeforeNextUpdate={table:"settings", id:"market_deals", patch:d}; });
  await paste(p,"Sample Mutual explores sale of its UK arm"); await p.click('[data-act="mk-tick-all"]'); await p.click('[data-act="mk-save"]'); await p.waitForTimeout(400);
  r=await row(p);
  ok("another person's save in between is kept (the write tries again)", r.doc.items.length===5 && r.doc.items.some(e=>e.id==="other1") && r.doc.items[0].t==="Sample Mutual explores sale of its UK arm", r.doc.items.map(e=>e.t));
  // Copilot's dated records, run together on one line as copied: each split out with its own date and source
  { const q=await pg({cloudflare:true}); const before=((await row(q))||{doc:{items:[]}}).doc.items.length;
    await paste(q,"2026-12-15 | Example Florida Re is weighing a full or partial sale | Sample Insider US 2026-12-14 | Made-up MGA Brightwave raises a Series B | Sample Risk Daily 2026-12-11 | Example Partners and Sample Capital merge to form NewCo Specialty | Sample BestDay 2026-12-11 | A line with no deal word at all but a date | Sample Wire");
    const cand=await q.$$eval("#mkReview .mkcand li",l=>l.map(x=>x.innerText.replace(/\s+/g," ").trim()));
    ok("dated records on one line: each one offered, keyword or not", cand.length===4 && /Example Florida Re is weighing a full or partial sale/.test(cand[0]) && /15 Dec(?: 2026)? · Sample Insider US/.test(cand[0]) && /no deal word/.test(cand[3]), cand);
    await q.click('[data-act="mk-tick-all"]'); await q.click('[data-act="mk-save"]'); await q.waitForTimeout(400);
    const it=(await row(q)).doc.items;
    ok("saved with each record's own date and source", it.length===before+4 && it.some(e=>e.t==="Example Florida Re is weighing a full or partial sale" && e.d==="2026-12-15" && e.s==="Sample Insider US") && it.some(e=>e.t==="Made-up MGA Brightwave raises a Series B" && e.d==="2026-12-14" && e.s==="Sample Risk Daily"), it.slice(0,5));
    await q.context().close(); }
  ok("a record with a link as its last column: the link kept, the headline and source clean, a javascript: link dropped", await p.evaluate(()=>{ const r=mkPasteLines("2026-12-15 | Example Re buys Sample MGA | Sample Wire | https://news.example.test/a?b=1 2026-12-14 | Made-up Holdings acquires Sample Co | Sample Daily | javascript:alert(1)");
    return r.length===2 && r[0].t==="Example Re buys Sample MGA" && r[0].s==="Sample Wire" && r[0].d==="2026-12-15" && r[0].u==="https://news.example.test/a?b=1" && r[1].t==="Made-up Holdings acquires Sample Co" && r[1].s==="Sample Daily" && !r[1].u && !/javascript/.test(r[1].t+r[1].s); }));
  ok("pure: a record reads its date and source; an impossible date isn't a record", await p.evaluate(()=>{ const a=mkRecord("2026-02-30 | Example buys Sample | Wire"), b=mkRecord("2026-11-03 | Example buys Sample | Wire"); return a===null && b.d==="2026-11-03" && b.t==="Example buys Sample" && b.s==="Wire"; }));

  // ---- 5. Remove and Undo
  const before=(await row(p)).doc.items.map(e=>e.id);
  const target=before[2];
  await p.click(`#mkList [data-act="mk-rm"][data-id="${target}"]`); await p.waitForTimeout(400);
  ok("Remove takes it out of the row", !(await row(p)).doc.items.some(e=>e.id===target) && /^Removed .+\. Undo$/.test(await txt(p,"#mkLive")));
  ok("focus lands on Undo", await p.evaluate(()=>document.activeElement && document.activeElement.id==="mkUndo"));
  await p.click("#mkUndo"); await p.waitForTimeout(400);
  ok("Undo puts it back where it was", JSON.stringify((await row(p)).doc.items.map(e=>e.id))===JSON.stringify(before) && (await txt(p,"#mkLive"))==="Put back.");
  ok("feed items have no Remove", (await p.$$('#mkList [data-act="mk-rm"]')).length===5);

  // ---- 6. Filters and search
  ok("filter chips count each source", (await txt(p,"#mkChips"))==="All5Business Insurance0Pasted5", await txt(p,"#mkChips"));
  await p.fill("#mk_q","stake northwind"); await p.waitForTimeout(120);
  ok("search narrows by headline words", JSON.stringify(await heads(p))===JSON.stringify(["Northwind Capital takes minority stake in Tarrow MGA"]) && (await p.inputValue("#mk_q"))==="stake northwind");
  await p.fill("#mk_q","ann"); await p.waitForTimeout(120);
  ok("search covers notes", (await heads(p)).length===1);
  await p.fill("#mk_q","made-up daily"); await p.waitForTimeout(120);
  ok("search covers the source", (await heads(p)).length===2);
  await p.fill("#mk_q","nothing like this"); await p.waitForTimeout(120);
  ok("no match: a plain line", /Nothing matches this search or filter\./.test(await txt(p,"#mkList")));
  await p.fill("#mk_q",""); await p.waitForTimeout(120);
  await p.close();

  p=await pg({cloudflare:true, seed:[...SEED, ["settings","market_deals",{items:[{id:"m1", d:iso(now), t:"Pasted made-up acquisition today"},{id:"m2", d:iso(now-10*DAY), t:"Old pasted made-up merger", s:"Made-up Daily"}]}]]});
  ok("one combined list, newest first (feed and pasted)", JSON.stringify(await heads(p))===JSON.stringify(["Pasted made-up acquisition today","Linden Specialty Insurance agrees sale to Made-up Capital","Harbor Brokers buys Sample Agency","Oakwood Partners acquires Example MGA","Headline "+HOSTILE,"Old pasted made-up merger"]), await heads(p));
  await p.click('#mkChips [data-v="feed"]'); await p.waitForTimeout(100);
  ok("Business Insurance filter: feed items only, the chip pressed and focused", (await heads(p)).length===4 && (await p.getAttribute('#mkChips [data-v="feed"]',"aria-pressed"))==="true" && await p.evaluate(()=>document.activeElement?.dataset.v==="feed"));
  await p.click('#mkChips [data-v="paste"]'); await p.waitForTimeout(100);
  ok("Pasted filter: pasted items only", JSON.stringify(await heads(p))===JSON.stringify(["Pasted made-up acquisition today","Old pasted made-up merger"]));
  await p.fill("#mk_q","linden"); await p.waitForTimeout(100);
  ok("filter and search together", (await heads(p)).length===0 && (await txt(p,"#mkChips"))==="All1Business Insurance1Pasted0");
  await p.close();

  // ---- 7. The cap: 300 pasted items, the oldest dropped, and the page says so
  const many=Array.from({length:299},(_,i)=>({id:"x"+i, d:iso(now-(i+1)*DAY/24), t:`Made-up line ${i} acquires`}));
  p=await pg({pages:true, seed:[...SEED, ["settings","market_deals",{items:many}]]});
  await paste(p,"First new made-up company acquires another\nSecond new made-up merger announced\nThird new made-up stake sold");
  await p.click('[data-act="mk-tick-all"]'); await p.click('[data-act="mk-save"]'); await p.waitForTimeout(500);
  r=await row(p);
  ok("past 300, the oldest are dropped", r.doc.items.length===300 && r.doc.items[0].t==="First new made-up company acquires another" && r.doc.items[299].id==="x296" && !r.doc.items.some(e=>e.id==="x297"||e.id==="x298"), {n:r.doc.items.length, last:r.doc.items[299]&&r.doc.items[299].id});
  ok("the page says how many were dropped", (await txt(p,"#mkLive"))==="Saved 3 items. The list keeps the newest 300 pasted items within its space, so the 2 oldest were dropped.", await txt(p,"#mkLive"));
  ok("the source line counts the kept items", /300 of 300 pasted items kept; the oldest are dropped past that\./.test(await txt(p,"#mkSource")));
  ok("the row stays within the settings table's size", await p.evaluate(()=>wlBytes(window.__mock.row("settings","market_deals").doc,true)<=WL_BYTES));
  ok("the size rule drops the oldest too when long items would overflow", await p.evaluate(()=>{ const big={items:Array.from({length:300},(_,i)=>({id:"b"+i, d:"2026-12-01", t:"x".repeat(290), n:"y".repeat(290)}))}; const r=mkCap(big, d=>wlBytes(d,true), WL_BYTES); return r.dropped>0 && r.doc.items.length===300-r.dropped && r.doc.items[0].id==="b0" && wlBytes(r.doc,true)<=WL_BYTES; }));
  await p.close();

  // ---- 8. Hostile saved items and odd rows
  p=await pg({cloudflare:true, seed:[...SEED, ["settings","market_deals",{items:[{id:"h1", d:iso(now), t:"Bad "+HOSTILE, u:"javascript:window.__xss=4", n:HOSTILE, s:HOSTILE},{id:"h2", d:"not a date", t:"Undated made-up deal", u:"https://ok.example.test/a"},{id:"", t:"no id"},{id:"h3", t:""},"junk",null]}]]});
  ok("a hostile saved headline, note and source stay text; its javascript: link isn't a link", (await p.$$("#view img, #view [onerror]")).length===0 && (await p.evaluate(()=>window.__xss))===undefined && (await p.$$('#view a[href^="javascript:"]')).length===0 && (await heads(p)).includes("Bad "+HOSTILE));
  ok("odd entries are skipped; a bad date reads n/d", (await heads(p)).filter(h=>!/Linden|Harbor|Oakwood|Headline/.test(h)).length===2 && /n\/d/.test(await txt(p,'#mkList li[data-k="h2"] .mkd')));
  await paste(p,"<script>window.__xss=5</script> Made-up Co acquires <b>Sample</b>");
  ok("a hostile pasted line is offered as text only", (await p.$$("#mkReview label b, #mkReview script, #mkReview img")).length===0 && (await p.evaluate(()=>window.__xss))===undefined && /acquires/.test(await txt(p,"#mkReview")));
  await p.close();

  // ---- 9. The CEO sees nothing
  p=await pg({cloudflare:true, hash:"#deals", ceo:true, seed:[...SEED, ["settings","market_deals",{items:[{id:"m1", d:iso(now), t:"Pasted made-up acquisition today"}]}]]});
  ok("CEO: no Market deals link", (await p.$$("#mkBtn")).length===0);
  await p.evaluate(()=>{ location.hash="#market"; }); await p.waitForTimeout(300);
  ok("CEO: #market falls back to the CEO view, with nothing of the list, and the feed is never asked for", await p.evaluate(()=>S.view==="ceo") && !(await txt(p,"#view")).includes("Pasted made-up acquisition") && (await p.$$("#mkTitle, #mk_paste, #mkInsLink")).length===0 && p.feedReqs.length===0);
  ok("CEO: no What's new entry for it", await p.evaluate(()=>!WHATS_NEW.some(e=>e.title==="Other active deals in the market" && e.roles.includes("ceo"))));
  await p.close();

  // ---- 10. From Insights; What's new; sign-out
  p=await pg({cloudflare:true, hash:"#insights"});
  ok("Insights: a link to Other active deals in the market", (await p.getAttribute("#mkInsLink","href"))==="#market");
  await p.click("#mkInsLink"); await p.waitForTimeout(300);
  ok("it opens the view", await p.evaluate(()=>S.view==="market"));
  ok("What's new: the entry for Corp Dev, well formed, with a Show me", await p.evaluate(()=>{ const e=WHATS_NEW.find(x=>x.title==="Other active deals in the market"); return !!e && e.date==="2026-12-15" && JSON.stringify(e.roles)==='["corpdev"]' && e.show==="market" && !!WN_SHOW.market && wnCheck(WHATS_NEW).length===0; }));
  ok("no em dashes in the view's text", !(await txt(p,"#view")).replace(HOSTILE,"").includes("—"));
  await paste(p,"Made-up Co acquires Sample");
  ok("before sign-out there is state", await p.evaluate(()=>!!S.mk && !!S.mk.cand));
  await p.evaluate(()=>forgetSession()); await p.waitForTimeout(100);
  ok("sign-out clears it", await p.evaluate(()=>S.mk===null));
  await p.close();

  // ---- 11. Phone width
  p=await pg({cloudflare:true, vp:{width:390,height:844}, seed:[...SEED, ["settings","market_deals",{items:[{id:"m1", d:iso(now), t:"A very long made-up pasted headline about an acquisition "+"word ".repeat(40), n:"note ".repeat(50), u:"https://ok.example.test/"+"a".repeat(200)}]}]]});
  await paste(p,PASTE);
  ok("phone: no sideways scroll with the review open and the list shown", await noScroll(p), await p.evaluate(()=>[document.documentElement.scrollWidth, window.innerWidth]));
  await p.screenshot({path:OUTDIR+"/marketdeals-phone.png", fullPage:true});
  await p.close();
  p=await pg({cloudflare:true, hash:"#deals", vp:{width:390,height:844}});
  ok("phone: the Deals toolbar still fits with the new link", await noScroll(p) && await p.isVisible("#mkBtn"));
  await p.close();

  ok("no page errors", errs.length===0, errs);
  ok("nothing sent anywhere else", stray.length===0, stray);
  await b.close();
  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
