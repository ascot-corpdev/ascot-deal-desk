// Other active deals in the market (Deals > Market deals, Corp Dev only): Business Insurance headlines from the Worker's
// /market-feed on the Cloudflare copy (stubbed here), the plain message on the GitHub Pages copy, "In the tracker"
// matching, pasting mixed text (only deal lines offered, the keyword shown, the pasted text never kept or sent),
// ticking and saving to the one settings row with compare-and-set, the 300-item cap, remove and Undo, filters and
// search, hostile headlines and links, the link from Insights, What's new, sign-out, and the phone layout. Then the
// CEO's read-only view (the list and filters; no paste box, Remove, Undo or notes; no write), the Source, When, Kind and
// In the tracker filters alone and together with their counts and the remembered choice, the kind rules (pure, run
// under Node from the page's marked block), and each item as a newspaper clipping at 390, 900 and 1440.
// Every company, headline and figure here is made up.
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
  const heads=p=>p.$$eval("#mkList li.mkclip .mkh",a=>a.map(x=>x.textContent));
  const opts2=q=>q.$$eval("#mk_fsrc option",o=>o.map(x=>x.textContent));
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
  ok("each item: date, headline, Read the article opening in a new tab, source", await p.evaluate(()=>{ const li=document.querySelector("#mkList li"); const a=li.querySelector("a.mkread");
    return a.href==="https://www.businessinsurance.com/linden-sale/" && a.target==="_blank" && /noopener/.test(a.rel) && /noreferrer/.test(a.rel) && /^Read the article/.test(a.textContent) && /Business Insurance/.test(li.querySelector(".mks").textContent) && li.querySelector(".mkd").textContent.trim()!=="n/d"; }));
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

  // ---- 9. The CEO: the list and its filters, read only
  const NOTE="zebra-note internal view on pricing";
  const CEOSEED=[...SEED, ["settings","market_deals",{items:[{id:"m1", d:iso(now), t:"Pasted made-up acquisition today", n:NOTE, s:"Made-up Daily", u:"https://news.example.test/m1"},{id:"m2", d:iso(now-3*DAY), t:"Made-up MGA Brightwave raises a Series B", s:"PitchBook News"}]}]];
  p=await pg({cloudflare:true, hash:"#ceo", ceo:true, seed:CEOSEED});
  ok("CEO: a Market deals tab, and no Market deals link (the Deals toolbar is Corp Dev's)", !(await p.$eval("#tabMarket",a=>a.hidden)) && (await p.$$("#mkBtn")).length===0);
  await p.click("#tabMarket"); await p.waitForTimeout(400);
  ok("CEO: #market opens the list, the Market deals tab current", await p.evaluate(()=>S.view==="market" && location.hash==="#market") && (await p.getAttribute("#tabMarket","aria-current"))==="page" && (await txt(p,"#mkTitle"))==="Other active deals in the market");
  ok("CEO: the combined list, feed and saved items", JSON.stringify(await heads(p))===JSON.stringify(["Pasted made-up acquisition today","Linden Specialty Insurance agrees sale to Made-up Capital","Harbor Brokers buys Sample Agency","Oakwood Partners acquires Example MGA","Made-up MGA Brightwave raises a Series B","Headline "+HOSTILE]), await heads(p));
  ok("CEO: the feed is asked for", p.feedReqs.length===1);
  ok("CEO: the filters and search are there", (await p.$$("#mkChips, #mk_fsrc, #mk_when, #mk_kind, #mk_trk, #mk_q")).length===6 && /^6 of 6 shown$/.test(await txt(p,"#mkCount")));
  ok("CEO: no paste box, review list, live line, Remove or Undo", (await p.$$("#mk_paste, #mkPasteH, #mkReview, #mkLive, #mkUndo, [data-act=mk-rm], [data-act=mk-find], [data-act=mk-save]")).length===0);
  ok("CEO: Corp Dev's notes are not shown, and the search doesn't reach them", !(await txt(p,"#view")).includes("zebra-note") && !(await p.evaluate(()=>document.getElementById("view").innerHTML)).includes("zebra-note"));
  await p.fill("#mk_q","zebra-note"); await p.waitForTimeout(120);
  ok("CEO: searching a note's words finds nothing", (await heads(p)).length===0 && (await p.getAttribute("#mk_q","placeholder"))==="Search headlines and sources");
  await p.fill("#mk_q",""); await p.waitForTimeout(120);
  ok("CEO: a feed item's own summary still shows", /Terms weren't disclosed\./.test(await txt(p,"#mkList")));
  ok("CEO: the read-only wording, with a link back to the CEO view", /Read only\./.test(await txt(p,"#view .sub")) && (await p.getAttribute("#view .kicker a","href"))==="#ceo" && /news Corp Dev saved from newsletters\. 6 of 6 shown\.$/.test(await txt(p,"#mkSource")));
  ok("CEO: In the tracker still marks a tracked deal", (await p.$$("#mkList .mkin-t")).length===2);
  // filters work for the CEO and are remembered
  await p.selectOption("#mk_fsrc","PitchBook News"); await p.waitForTimeout(120);
  ok("CEO: filtering by source works", JSON.stringify(await heads(p))===JSON.stringify(["Made-up MGA Brightwave raises a Series B"]) && /^1 of 6 shown$/.test(await txt(p,"#mkCount")));
  // nothing the CEO does on the page writes: even the write actions called directly
  await p.evaluate(async()=>{ await mkAct("mk-rm",{dataset:{id:"m1"}}); await mkAct("mk-save",{dataset:{}}); await mkAct("mk-undo",{dataset:{}}); await mkAct("mk-find",{dataset:{}}); await mkRun(doc=>({doc:{...doc, items:[]}})); });
  await p.waitForTimeout(200);
  ok("CEO: the page makes no settings write, not even from the write actions called directly", (await writes(p)).length===0 && (await row(p)).doc.items.length===2, await writes(p));
  await p.screenshot({path:OUTDIR+"/marketdeals-ceo-desk.png", fullPage:true});
  ok("CEO: What's new has an entry for the CEO, with a Show me that works for the CEO", await p.evaluate(()=>{ const e=WHATS_NEW.find(x=>x.title==="Market deals"); return !!e && JSON.stringify(e.roles)==='["ceo"]' && e.show==="market" && WN_SHOW.market.roles.includes("ceo") && wnCan("market") && wnCheck(WHATS_NEW).length===0; }));
  ok("CEO: the Corp Dev entry for the first version stays Corp Dev's", await p.evaluate(()=>!WHATS_NEW.some(e=>e.title==="Other active deals in the market" && e.roles.includes("ceo"))));
  await p.close();
  p=await pg({cloudflare:true, hash:"#market", ceo:true, vp:{width:390,height:844}, seed:CEOSEED});
  ok("CEO phone: the list, no paste box, no sideways scroll", (await heads(p)).length===6 && (await p.$$("#mk_paste")).length===0 && await noScroll(p), await p.evaluate(()=>[document.documentElement.scrollWidth, window.innerWidth]));
  await p.screenshot({path:OUTDIR+"/marketdeals-ceo-phone.png", fullPage:true});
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


  // ---- 12. The kind rules and the filters: pure, run under Node from the page's marked block
  { const html=fs.readFileSync(WEB+"/index.html","utf8");
    const blk=html.slice(html.indexOf("// market-deals-begin"), html.indexOf("// market-deals-end"));
    const K=require("vm").runInNewContext(blk+";({mkKind, mkKindLabel, mkFilter, mkFilterOf, mkSources, mkAge, MK_KINDS})", {});
    const CASES={
      acq:["Harbor Brokers buys Sample Agency","Linden Specialty Insurance agrees sale to Made-up Capital","Oakwood Partners completes acquisition of Example MGA","Made-up Group divests its UK unit"],
      inv:["Made-up MGA Brightwave raises a Series B","Sample Insurtech closes $40M funding round","Made-up Capital invests in Example Program Co","Sample Re raises capital for acquisitions"],
      stake:["Northwind Capital takes minority stake in Tarrow MGA","Example Holdings acquires 30% stake in Sample Co"],
      process:["Example Re puts its specialty unit up for sale","Sample Mutual explores sale of its UK arm","Example Florida Re is weighing a full or partial sale","Bidders line up for Made-up Specialty","Sample Group hires bankers to explore options"],
      ipo:["Example Brokerage files for IPO","Made-up Re plans listing on the London market","Sample Insurtech to go public via merger"],
      merger:["Example Partners and Sample Capital merge to form NewCo Specialty","Two made-up mutuals agree tie-up"],
      other:["Made-up Insurer names new chief executive","Rates rise again in property market","",null],
    };
    const wrong=[]; for(const [k,list] of Object.entries(CASES)) for(const t of list) if(K.mkKind(t)!==k) wrong.push([t,K.mkKind(t),k]);
    ok("Node: each kind from made-up headlines, the first matching rule winning (a stake over an acquisition, a raise for acquisitions is a raise, going public over a merger)", wrong.length===0, wrong);
    ok("Node: the kinds and their labels, in the filter's order", JSON.stringify(K.MK_KINDS.map(k=>k[1]))===JSON.stringify(["Acquisition","Investment or capital raise","Stake sale","Sale process","IPO or listing","Merger","Other"]) && K.mkKindLabel("stake")==="Stake sale" && K.mkKindLabel("junk")==="Other");
    const R=[{kind:"feed",src:"Business Insurance",day:"2026-12-15",cat:"acq",trk:true},{kind:"feed",src:"Business Insurance",day:"2026-12-17",cat:"other",trk:false},
      {kind:"paste",src:"The Insurer",day:"2026-12-01",cat:"process",trk:false},{kind:"paste",src:"PitchBook News",day:"2026-10-01",cat:"inv",trk:true},{kind:"paste",src:"The Insurer",day:"",cat:"acq",trk:false}];
    const T="2026-12-16", n=f=>K.mkFilter(R,f,T).length;
    ok("Node: each filter alone", n({})===5 && n({from:"paste"})===3 && n({src:"The Insurer"})===2 && n({when:"7"})===2 && n({when:"30"})===3 && n({when:"90"})===4 && n({cat:"acq"})===2 && n({trk:true})===2);
    ok("Node: filters together", n({from:"feed",cat:"acq",trk:true,when:"7"})===1 && n({src:"The Insurer",cat:"acq"})===1 && n({src:"The Insurer",when:"30"})===1 && n({from:"feed",src:"The Insurer"})===0);
    ok("Node: a facet's counts leave that facet out", K.mkFilter(R,{src:"The Insurer",cat:"acq"},T,"src").length===2 && K.mkFilter(R,{src:"The Insurer",cat:"acq"},T,"cat").length===2);
    ok("Node: no date only under All; a day ahead of today counts as today", n({when:"7"})===2 && K.mkAge("",T)===null && K.mkAge("2026-12-17",T)===-1 && K.mkAge("2026-12-09",T)===7 && K.mkAge("not a day",T)===null);
    ok("Node: a stored choice read safely", JSON.stringify(K.mkFilterOf({from:"x",src:5,when:"365",cat:"nope",trk:"yes"}))===JSON.stringify({from:"all",src:"",when:"all",cat:"",trk:false}) && JSON.stringify(K.mkFilterOf(null))===JSON.stringify(K.mkFilterOf([])) && K.mkFilterOf({from:"paste",src:"The Insurer",when:"30",cat:"ipo",trk:true}).trk===true);
    ok("Node: every source with its count, most first then by name", JSON.stringify(K.mkSources(R))===JSON.stringify([["Business Insurance",2],["The Insurer",2],["PitchBook News",1]])); }

  // ---- 13. The filters on the page: Source, When, Kind, In the tracker, the count, the remembered choice
  const FSEED=[...SEED, ["settings","market_deals",{items:[
    {id:"p1", d:iso(now), t:"Northwind Capital takes minority stake in Tarrow MGA"},
    {id:"p2", d:iso(now-5*DAY), t:"Made-up MGA Brightwave raises a Series B", s:"PitchBook News"},
    {id:"p3", d:iso(now-20*DAY), t:"Example Re puts its specialty unit up for sale", s:"The Insurer"},
    {id:"p4", d:iso(now-60*DAY), t:"Example Partners and Sample Capital merge to form NewCo Specialty", s:"The Insurer"},
    {id:"p5", d:iso(now-200*DAY), t:"Example Brokerage files for IPO", s:"PitchBook News", n:"Corp Dev note on the IPO"},
    {id:"p6", d:iso(now-2*DAY), t:"Quay Holdings names a new chair"}]}]];
  { const ctx=await b.newContext({viewport:{width:1440,height:900}});
    const open=async(hash)=>{ const q=await ctx.newPage(); q.on("pageerror",e=>errs.push(String(e))); q.reqs=[]; q.feedReqs=[];
      await q.goto(BASE+(hash||"#market")); await q.waitForTimeout(600); return q; };
    await ctx.route("**/*",r=>{ const u=r.request().url();
      if(u===BASE+"market-feed") return r.fulfill({status:200,contentType:"application/json",body:JSON.stringify(FEED)});
      if(u.includes("/functions/v1/")) return r.fulfill({status:404,contentType:"application/json",body:'{"code":"NOT_FOUND"}'});
      if(/supabase\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:MOCK});
      if(/config\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:"window.DEALDESK_CONFIG="+JSON.stringify({supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k",build:{host:"cloudflare"}})+";"});
      if(u.startsWith(BASE)) return r.fulfill({contentType:"text/html",body:fs.readFileSync(WEB+"/index.html","utf8")});
      stray.push(u); return r.fulfill({status:404,body:""}); });
    await ctx.addInitScript(s=>{ window.__seed=s; },FSEED);
    let q=await open();
    const opts=sel=>q.$$eval(sel+" option",o=>o.map(x=>x.textContent));
    const count=()=>txt(q,"#mkCount");
    ok("the filter row: Source, When, Kind and In the tracker only, and the count", /^10 of 10 shown$/.test(await count()) && (await q.$$("#mkFilters select")).length===3 && await q.isVisible("#mk_trk"));
    ok("Source lists every source present with its count", JSON.stringify(await opts("#mk_fsrc"))===JSON.stringify(["All sources (10)","Business Insurance (4)","Insurance Insider (2)","PitchBook News (2)","The Insurer (2)"]), await opts("#mk_fsrc"));
    ok("When: All by default, with counts", (await q.inputValue("#mk_when"))==="all" && JSON.stringify(await opts("#mk_when"))===JSON.stringify(["All (10)","Last 7 days (7)","Last 30 days (8)","Last 90 days (9)"]), await opts("#mk_when"));
    ok("Kind lists every kind with its count", JSON.stringify(await opts("#mk_kind"))===JSON.stringify(["All kinds (10)","Acquisition (3)","Investment or capital raise (1)","Stake sale (1)","Sale process (1)","IPO or listing (1)","Merger (1)","Other (2)"]), await opts("#mk_kind"));
    ok("each item shows its kind as a small label", JSON.stringify(await q.$$eval("#mkList li.mkclip",l=>l.map(x=>x.querySelector(".mkh").textContent.slice(0,14)+"="+x.querySelector(".mkkind").textContent)).then(a=>a.slice(0,4)))===JSON.stringify(["Northwind Capi=Stake sale","Linden Special=Acquisition","Harbor Brokers=Acquisition","Quay Holdings =Other"]), await q.$$eval("#mkList .mkkind",l=>l.map(x=>x.textContent)));
    await q.focus("#mk_fsrc"); await q.selectOption("#mk_fsrc","The Insurer"); await q.waitForTimeout(120);
    ok("Source alone (focus stays on the list)", JSON.stringify(await heads(q))===JSON.stringify(["Example Re puts its specialty unit up for sale","Example Partners and Sample Capital merge to form NewCo Specialty"]) && /^2 of 10 shown$/.test(await count()) && await q.evaluate(()=>document.activeElement?.id==="mk_fsrc"));
    await q.selectOption("#mk_fsrc",""); await q.selectOption("#mk_when","7"); await q.waitForTimeout(120);
    ok("When alone: last 7 days", (await heads(q)).length===7 && /^7 of 10 shown$/.test(await count()));
    await q.selectOption("#mk_when","30"); await q.waitForTimeout(100); const w30=(await heads(q)).length;
    await q.selectOption("#mk_when","90"); await q.waitForTimeout(100); const w90=(await heads(q)).length;
    ok("When: last 30 and 90 days", w30===8 && w90===9, [w30,w90]);
    await q.selectOption("#mk_when","all"); await q.selectOption("#mk_kind","acq"); await q.waitForTimeout(120);
    ok("Kind alone: acquisitions", JSON.stringify(await heads(q))===JSON.stringify(["Linden Specialty Insurance agrees sale to Made-up Capital","Harbor Brokers buys Sample Agency","Oakwood Partners acquires Example MGA"]));
    await q.selectOption("#mk_kind",""); await q.check("#mk_trk"); await q.waitForTimeout(120);
    ok("In the tracker only, alone", JSON.stringify(await heads(q))===JSON.stringify(["Linden Specialty Insurance agrees sale to Made-up Capital","Harbor Brokers buys Sample Agency","Quay Holdings names a new chair"]) && /In the tracker only \(3\)/.test(await txt(q,"#mkFilters")));
    await q.selectOption("#mk_kind","acq"); await q.selectOption("#mk_when","7"); await q.waitForTimeout(120);
    ok("together: tracker, acquisitions, last 7 days", (await heads(q)).length===2 && /^2 of 10 shown$/.test(await count()));
    ok("counts follow the other filters", JSON.stringify(await opts("#mk_fsrc"))===JSON.stringify(["All sources (2)","Business Insurance (2)"]) && (await txt(q,"#mkChips"))==="All2Business Insurance2Pasted0", [await opts("#mk_fsrc"), await txt(q,"#mkChips")]);
    await q.click('#mkChips [data-v="paste"]'); await q.waitForTimeout(120);
    ok("together with the Pasted chip: nothing, and a plain line", (await heads(q)).length===0 && /Nothing matches this search or filter\./.test(await txt(q,"#mkList")) && /^0 of 10 shown$/.test(await count()));
    ok("the source line says N of M shown too", /0 of 10 shown\./.test(await txt(q,"#mkSource")));
    const saved=await q.evaluate(()=>JSON.parse(localStorage.getItem("dealdesk.marketFilters")));
    ok("the choice is remembered in this browser", JSON.stringify(saved)===JSON.stringify({from:"paste",src:"",when:"7",cat:"acq",trk:true}), saved);
    ok("choosing filters writes nothing", (await writes(q)).length===0);
    await q.close();
    q=await open();
    ok("a fresh page keeps the choice", (await q.inputValue("#mk_when"))==="7" && (await q.inputValue("#mk_kind"))==="acq" && await q.isChecked("#mk_trk") && (await q.getAttribute('#mkChips [data-v="paste"]',"aria-pressed"))==="true" && /^0 of 10 shown$/.test(await count()));
    await q.evaluate(()=>localStorage.setItem("dealdesk.marketFilters",'{"from":"<b>","when":"9999","cat":{"x":1},"trk":1,"src":"Gone Daily"}'));
    await q.close(); q=await open();
    ok("a stored choice that isn't one reads safely; a source with nothing now still shows, at 0", (await q.inputValue("#mk_when"))==="all" && (await q.inputValue("#mk_kind"))==="" && !(await q.isChecked("#mk_trk")) && (await q.inputValue("#mk_fsrc"))==="Gone Daily" && (await opts("#mk_fsrc")).includes("Gone Daily (0)") && /^0 of 10 shown$/.test(await count()));
    await q.selectOption("#mk_fsrc",""); await q.waitForTimeout(100);
    ok("picking All sources shows everything again", /^10 of 10 shown$/.test(await count()));
    await q.close(); await ctx.close(); }
  // localStorage refused: the view still works, with the defaults
  { const q=await pg({cloudflare:true, seed:FSEED});
    await q.evaluate(()=>{ Storage.prototype.getItem=()=>{ throw new Error("blocked"); }; Storage.prototype.setItem=()=>{ throw new Error("blocked"); }; S.mk=null; render(); });
    await q.waitForTimeout(200); await q.selectOption("#mk_kind","merger"); await q.waitForTimeout(120);
    ok("storage blocked: the defaults, and filtering still works", JSON.stringify(await heads(q))===JSON.stringify(["Example Partners and Sample Capital merge to form NewCo Specialty"]));
    await q.close(); }

  // ---- 14. Each item as a newspaper clipping
  for(const vp of [{width:1440,height:900},{width:900,height:900},{width:390,height:844}]){
    const q=await pg({cloudflare:true, vp, seed:FSEED});
    const tag="clipping "+vp.width+": ";
    const c=await q.evaluate(()=>{ const lum=c=>{ const m=c.match(/[\d.]+/g).map(Number).slice(0,3).map(v=>{ v/=255; return v<=.03928?v/12.92:Math.pow((v+.055)/1.055,2.4); }); return .2126*m[0]+.7152*m[1]+.0722*m[2]; };
      const ratio=(a,b)=>{ const x=lum(a), y=lum(b); return (Math.max(x,y)+.05)/(Math.min(x,y)+.05); };
      const lis=[...document.querySelectorAll("#mkList > ul.mkclips > li")];
      const ang=li=>{ const t=getComputedStyle(li).transform; if(t==="none") return 0; const m=t.match(/matrix\(([^)]+)\)/)[1].split(",").map(Number); return Math.atan2(m[1],m[0])*180/Math.PI; };
      const paper=lis[0].querySelector("article.mkpaper"), bg=getComputedStyle(paper).backgroundColor;
      const sels=[".mkh",".mkmast .mks",".mkmast .mkd",".mkkind",".mkread",".mksum",".mknote",".mkin-t"];
      const contrast=Object.fromEntries(sels.map(s=>{ const el=document.querySelector("#mkList "+s); return [s, el ? Math.round(ratio(getComputedStyle(el).color,bg)*10)/10 : null]; }));
      return {n:lis.length, allClip:lis.every(li=>li.classList.contains("mkclip") && li.querySelector("article.mkpaper .mkmast .mks") && li.querySelector(".mkmast .mkd") && li.querySelector("h4.mkh")),
        bg, clip:getComputedStyle(paper).clipPath, angles:lis.slice(0,4).map(ang),
        cols:getComputedStyle(document.querySelector("#mkList ul.mkclips")).gridTemplateColumns.split(" ").length,
        font:getComputedStyle(lis[0].querySelector(".mkh")).fontFamily, sumFont:getComputedStyle(document.querySelector("#mkList .mksum")||lis[0]).fontFamily,
        hSize:parseFloat(getComputedStyle(lis[0].querySelector(".mkh")).fontSize), sSize:parseFloat(getComputedStyle(document.querySelector("#mkList .mksum")).fontSize),
        select:getComputedStyle(lis[0].querySelector(".mkh")).userSelect, contrast,
        webfont:[...document.querySelectorAll('link[rel=stylesheet],style')].some(x=>/@font-face|fonts\.googleapis/.test(x.textContent+(x.href||""))) }; });
    ok(tag+"one clipping per item, each with a masthead (source and date) and a heading", c.n===10 && c.allClip, c);
    ok(tag+"off-white paper with a torn top and bottom (clip-path), no image", c.bg==="rgb(251, 248, 239)" && /^polygon\(/.test(c.clip) && !(await q.evaluate(()=>[...document.querySelectorAll("#mkList *")].some(e=>{ const s=getComputedStyle(e); return /url\(/.test(s.backgroundImage+s.maskImage+s.borderImageSource); }))), c.clip);
    ok(tag+"a tiny tilt, alternating, never more than 1 degree", c.angles.every(a=>Math.abs(a)>0 && Math.abs(a)<=1) && c.angles[0]*c.angles[1]<0 && c.angles[1]*c.angles[2]<0, c.angles);
    ok(tag+"headline and summary in a serif every computer has, no web font", /^Georgia, "Times New Roman", serif$/.test(c.font) && /^Georgia/.test(c.sumFont) && c.sSize<c.hSize && !c.webfont, [c.font,c.sumFont]);
    ok(tag+"text stays readable (AA) and selectable", Object.entries(c.contrast).every(([k,v])=>v===null || v>=4.5) && c.contrast[".mkh"]>=7 && c.select!=="none", c.contrast);
    ok(tag+(vp.width>=1100?"three columns":vp.width>=700?"two columns":"one column"), c.cols===(vp.width>=1100?3:vp.width>=700?2:1), c.cols);
    ok(tag+"no sideways scroll", await noScroll(q), await q.evaluate(()=>[document.documentElement.scrollWidth, window.innerWidth]));
    ok(tag+"the filter row fits (wraps rather than overflows)", await q.evaluate(()=>{ const r=document.getElementById("mkFilters"); return [...r.children].every(x=>x.getBoundingClientRect().right<=r.getBoundingClientRect().right+1); }));
    if(vp.width!==900){
      // keyboard focus shows on Read the article and on Remove
      await q.keyboard.press("Shift");
      const ring=async sel=>{ await q.evaluate(s=>document.querySelector(s).focus(),sel); return q.evaluate(s=>{ const e=document.activeElement; const cs=getComputedStyle(e); return e.matches(s) && cs.outlineStyle!=="none" && parseFloat(cs.outlineWidth)>=2; },sel); };
      ok(tag+"keyboard focus shows on Read the article and on Remove", await ring("#mkList .mkread") && await ring('#mkList [data-act="mk-rm"]'));
      ok(tag+"Corp Dev still has Remove on its own saved items only, and the notes", (await q.$$('#mkList [data-act="mk-rm"]')).length===6 && /Corp Dev note on the IPO/.test(await txt(q,"#mkList")) && /^Note:/.test(await txt(q,'#mkList li[data-k="p5"] .mknote')));
      ok(tag+"nothing hidden: the date, source, pasted mark, In the tracker and the link all show", await q.evaluate(()=>{ const li=document.querySelector('#mkList li[data-k="p6"]'); return /pasted/.test(li.querySelector(".mks").textContent) && li.querySelector(".mkin-t") && li.querySelector(".mkd").textContent.trim()!=="n/d"; }) && /No link/.test(await txt(q,'#mkList li[data-k="p6"]')));
      await q.evaluate(()=>window.scrollTo(0, document.getElementById("mkListH").getBoundingClientRect().top+window.scrollY-10)); await q.waitForTimeout(100);
      await q.screenshot({path:OUTDIR+`/marketdeals-clippings-${vp.width<500?"phone":"desk"}.png`});
    }
    await q.close();
  }
  // a hostile source and headline in the dropdown and the clipping stay text
  { const q=await pg({cloudflare:true, seed:[...SEED, ["settings","market_deals",{items:[{id:"h1", d:iso(now), t:"Bad "+HOSTILE+" acquires", s:HOSTILE}]}]]});
    ok("a hostile source shows as text in the Source list and the masthead", (await opts2(q)).includes(HOSTILE+" (1)") && (await txt(q,'#mkList li[data-k="h1"] .mks')).startsWith(HOSTILE) && (await q.$$("#view img, #view [onerror]")).length===0 && (await q.evaluate(()=>window.__xss))===undefined);
    await q.selectOption("#mk_fsrc",HOSTILE); await q.waitForTimeout(100);
    ok("and filters like any other source", JSON.stringify(await heads(q))===JSON.stringify(["Bad "+HOSTILE+" acquires"]) && (await txt(q,'#mkList .mkkind'))==="Acquisition");
    await q.close(); }

  ok("no page errors", errs.length===0, errs);
  ok("nothing sent anywhere else", stray.length===0, stray);
  await b.close();
  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
