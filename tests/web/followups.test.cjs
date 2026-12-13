// Follow-ups: a banker's "Follow up on" date and what it's about, and a parked deal's "Look again on" date and why.
// The editors (Corp Dev), the offer after logging an interaction or changing Last contact, the Banker CRM group, chip
// and row date, the Look again strip on the Deals tab (Reopen, Later and Undo), the Due line, calendar files, the
// read-only deal view (every login), the change history in words, two people editing, old rows without the fields,
// Paste a deal, the CEO login, example data, an empty tracker, many deals, what stays out of the CSV and the Copilot
// brief, desktop and phone. Every deal, company, person and figure here is made up.
const OUTDIR=require("path").join(__dirname,"../out"); require("fs").mkdirSync(OUTDIR,{recursive:true});
const { chromium } = require("playwright"); const fs=require("fs"), path=require("path");
const WEB=path.join(__dirname,"../../web"); const MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8"); const BASE="http://localhost:8123/";
const SHOTS=process.env.FU_SHOTS||"/tmp/claude-0/-workspace/53a3716b-de6d-55ad-8392-70c70b8d61ed/scratchpad/shots/follow";
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };

const DAY=86400000, now=Date.now(), iso=ms=>{ const d=new Date(ms); return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10); };
const day=n=>iso(now+n*DAY), TODAY=day(0);
const HOSTILE='<img src=x onerror="window.__xss=1">Tarrow & "Co"';
const SEED=[
  ["deals","d1",{codename:"Project Lumen",target:"Calloway Insurance Co",stage:"LOI",ev:120,nextStep:"Bid letter",nextStepDate:day(20),lookAgainDate:day(-40),lookAgainWhy:"From when it was on hold",bankerIds:[],links:[],updatedAt:now-DAY}],
  ["deals","d2",{codename:"Project Summit",target:"Tarrow Mutual",stage:"On hold",ev:340,lookAgainDate:day(-5),lookAgainWhy:"Seller said to come back after year end",bankerIds:[],links:[],updatedAt:now-DAY}],
  ["deals","d3",{codename:"Project Cedar",target:"Northwind Holdings",stage:"Dead",deadReason:"Price / valuation",lookAgainDate:TODAY,lookAgainWhy:HOSTILE,bankerIds:[],links:[],updatedAt:now-DAY}],
  ["deals","d4",{codename:"Project Atlas",target:"Example Specialty Group",stage:"On hold",lookAgainDate:day(10),bankerIds:[],links:[],updatedAt:now-DAY}],
  ["deals","d5",{codename:"Project Harbor",target:"Sample Program Co",stage:"Dead",deadReason:"Timing / capacity",bankerIds:[],links:[],updatedAt:now-DAY}],
  ["deals","d6",{codename:"Project Quarry",target:"Illustrative Re",stage:"Closed",lookAgainDate:day(-2),bankerIds:[],links:[],updatedAt:now-DAY}],
  ["deals","d7",{codename:"Project Fjord",target:"Placeholder Marine",stage:"On hold",lookAgainDate:day(45),bankerIds:[],links:[],updatedAt:now-DAY}],
  ["bankers","b1",{name:"Ann Lee",firm:"Example Advisory LLC",relationship:"Active",lastContact:day(-30),followUpDate:day(-3),followUpNote:"Lunch after their Q1 pitch"}],
  ["bankers","b2",{name:"A. Chen",firm:"Sample Partners",relationship:"Strong",lastContact:day(-10),followUpDate:TODAY}],
  ["bankers","b3",{name:"Sam Ortiz",firm:"Sample Partners",relationship:"Developing",lastContact:day(-5),followUpDate:day(5),followUpNote:"Coverage handover"}],
  ["bankers","b4",{name:"Jo Park",firm:"Placeholder & Co",relationship:"Active",lastContact:day(-5),followUpDate:day(30)}],
  ["bankers","b5",{name:"Lee Grant",firm:"Placeholder & Co",relationship:"Dormant",lastContact:day(-200)}]];

(async()=>{
  fs.mkdirSync(SHOTS,{recursive:true});
  const b=await chromium.launch(); const errs=[], stray=[], fnCalls=[];
  async function pg(opts={}){
    const ctx=await b.newContext({viewport:opts.vp||{width:1440,height:900}, acceptDownloads:true});
    const p=await ctx.newPage(); p.on("pageerror",e=>errs.push(String(e)));
    await ctx.route("**/*",r=>{ const u=r.request().url();
      if(u.includes("/functions/v1/")){ fnCalls.push(u+" "+(r.request().postData()||"")); return r.fulfill({status:404,contentType:"application/json",body:'{"code":"NOT_FOUND"}'}); }
      if(/supabase\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:MOCK});
      if(/config\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:'window.DEALDESK_CONFIG={supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k"};'});
      if(u.startsWith(BASE)) return r.fulfill({contentType:"text/html",body:fs.readFileSync(WEB+"/index.html","utf8")});
      if(/google\.com\/s2\/favicons/.test(u)) return r.fulfill({status:404,body:""});
      stray.push(u); return r.fulfill({status:404,body:""}); });
    await p.addInitScript(s=>{ window.__seed=s; },opts.seed||SEED);
    await p.goto(BASE+(opts.hash||"#deals")); await p.waitForTimeout(500);
    if(opts.ceo) await p.evaluate(()=>{ S.session.role="ceo"; location.hash="#ceo"; render(); });
    await p.waitForTimeout(100);
    return p; }
  const txt=(p,sel)=>p.textContent(sel).then(t=>(t||"").replace(/\s+/g," ").trim()).catch(()=>"");
  const itx=(p,sel)=>p.innerText(sel).then(t=>(t||"").replace(/\s+/g," ").trim()).catch(()=>"");
  const doc=(p,t,id)=>p.evaluate(([t,i])=>window.__mock.doc(t,i),[t,id]);
  const writes=p=>p.evaluate(()=>window.__mock.log.filter(l=>["insert","update","upsert","delete"].includes(l.op)).length);
  const noScroll=p=>p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth && [...document.querySelectorAll("#drawerRoot .drawer-b")].every(x=>x.scrollWidth<=x.clientWidth+1));
  const shot=async(p,name,sel)=>{ if(sel) await p.evaluate(s=>document.querySelector(s)?.scrollIntoView({block:"start"}),sel); await p.waitForTimeout(150);
    await p.screenshot({path:path.join(OUTDIR,name)}); fs.copyFileSync(path.join(OUTDIR,name), path.join(SHOTS,name)); };
  const fmt=(p,s)=>p.evaluate(x=>fmtDate(x),s);
  const months=(p,from,n)=>p.evaluate(([f,n])=>fuAddMonths(f,n),[from,n]);
  const editDeal=async(p,id)=>{ await p.evaluate(i=>goRecord("deal",i,"edit"),id); await p.waitForSelector("#dealForm"); await p.waitForTimeout(120); };
  const editBanker=async(p,id)=>{ await p.evaluate(i=>goRecord("banker",i,"edit"),id); await p.waitForSelector("#bankerForm"); await p.waitForTimeout(120); };
  const close=async p=>{ await p.keyboard.press("Escape"); await p.waitForTimeout(150); };
  const histLines=p=>p.$$eval("#histList li",x=>x.map(e=>e.textContent.replace(/\s+/g," ").trim()));
  const stripNames=(p,sel)=>p.$$eval((sel||"#fuDeals > ul.fulist:not(#fuSoon)")+" li .funame",x=>x.map(e=>e.textContent));

  // ---- 1. Month arithmetic
  let p=await pg();
  ok("months: plain", await months(p,"2027-03-15",3)==="2027-06-15");
  ok("months: kept within the month", await months(p,"2027-01-31",1)==="2027-02-28" && await months(p,"2028-01-31",1)==="2028-02-29" && await months(p,"2026-11-30",3)==="2027-02-28");
  ok("months: over a year end", await months(p,"2026-12-13",12)==="2027-12-13" && await months(p,"2026-10-05",6)==="2027-04-05");

  // ---- 2. Deals tab: the Due line and the Look again strip
  const due=await txt(p,"#fuDue");
  ok("Due line: counts both, due today or late only", due==="Due today or late: 2 banker follow-ups·2 deals to look at again", due);
  ok("Due line: live region, links are buttons", (await p.getAttribute("#fuDue","aria-live"))==="polite" && (await p.$$('#fuDue button[data-act="fu-go"]')).length===2);
  ok("strip: on hold and dead deals due today or late, oldest first", JSON.stringify(await stripNames(p))==='["Project Summit","Project Cedar"]', await stripNames(p));
  const s2=await itx(p,"#fuDeals li:first-child");
  ok("strip: codename, target, stage, date, why", s2.startsWith("Late Project Summit · Tarrow Mutual On hold") && s2.includes(`Look again ${await fmt(p,day(-5))}, 5 days late`) && s2.includes("Seller said to come back after year end"), s2);
  const s3=await itx(p,"#fuDeals li:nth-child(2)");
  ok("strip: today, and hostile text shown as text", s3.startsWith("Today Project Cedar") && s3.includes("Look again today") && s3.includes('<img src=x onerror="window.__xss=1">Tarrow & "Co"') && (await p.$$("#fuDeals img")).length===0 && (await p.evaluate(()=>window.__xss))===undefined, s3);
  ok("strip: an active deal keeps its stored date but isn't listed; nor a closed deal", !(await txt(p,"#fuDeals")).includes("Lumen") && !(await txt(p,"#fuDeals")).includes("Quarry"));
  ok("strip: Reopen, Later and Add to calendar on each", (await p.$$('#fuDeals [data-act="fu-reopen"]')).length===2 && (await p.$$('#fuDeals [data-act="fu-later"]')).length===2 && (await p.$$('#fuDeals [data-act="fu-ics"]')).length===2);
  ok("strip: coming up folded, beyond 30 days left out", (await txt(p,'[data-act="fu-soon"]'))==="Show the one coming up in the next 30 days" && (await p.getAttribute('[data-act="fu-soon"]',"aria-expanded"))==="false" && await p.evaluate(()=>document.getElementById("fuSoon").hidden));
  ok("strip: above the table, below the filters", await p.evaluate(()=>{ const s=document.getElementById("fuDeals"), c=document.querySelector(".fchips"), t=document.querySelector("table.cards"); return !!(c.compareDocumentPosition(s)&4) && !!(s.compareDocumentPosition(t)&4); }));
  await shot(p,"followups-deals-desk.png");
  await p.click('[data-act="fu-soon"]'); await p.waitForTimeout(100);
  ok("strip: coming up opens, focus kept", JSON.stringify(await stripNames(p,"#fuSoon"))==='["Project Atlas"]' && (await p.getAttribute('[data-act="fu-soon"]',"aria-expanded"))==="true" && await p.evaluate(()=>document.activeElement.dataset.act==="fu-soon"));
  ok("Deals table rows unchanged by the field", !(await txt(p,"table.cards")).includes("Look again"));

  // ---- 3. Calendar file: the codename only
  const [ics1]=await Promise.all([p.waitForEvent("download"), p.click('#fuDeals li:first-child [data-act="fu-ics"]')]);
  const icsText=fs.readFileSync(await ics1.path(),"utf8");
  ok("calendar: one all-day event on the date, titled with the codename", icsText.includes("SUMMARY:Look again: Project Summit") && icsText.includes("DTSTART;VALUE=DATE:"+day(-5).replace(/-/g,"")) && /\.ics$/.test(ics1.suggestedFilename()), icsText);
  ok("calendar: never the target or the why", !/Tarrow|Seller said|year end/.test(icsText) && !/Tarrow/.test(ics1.suggestedFilename()));

  // ---- 4. Reopen: the editor on the stage box, nothing changed
  await p.evaluate(()=>window.__mock.log.length=0);
  await p.click('#fuDeals [data-act="fu-reopen"][data-id="d2"]'); await p.waitForSelector("#dealForm"); await p.waitForTimeout(150);
  ok("Reopen: the deal's editor with the stage box focused", await p.evaluate(()=>S.drawer.kind==="deal" && S.drawer.id==="d2" && document.activeElement.id==="f_stage"));
  ok("Reopen: nothing written", (await writes(p))===0 && (await doc(p,"deals","d2")).stage==="On hold");
  ok("editor: the Look again box for an on-hold deal, with its values", await p.isVisible("#fuDealBox") && (await p.inputValue("#f_lookAgainDate"))===day(-5) && (await p.inputValue("#f_lookAgainWhy"))==="Seller said to come back after year end");
  ok("editor: quick choices and labels", JSON.stringify(await p.$$eval('#fuDealBox [data-act="fu-in"]',x=>x.map(e=>e.textContent)))==='["In 3 months","In 6 months","In 12 months"]' && await p.evaluate(()=>[...document.querySelectorAll("#fuDealBox input")].every(e=>e.closest("label"))));
  await shot(p,"followups-deal-editor-desk.png","#fuDealBox");
  await p.click('.drawer-f [data-act="close"]'); await p.waitForTimeout(150);
  ok("Reopen then Cancel: still nothing written", (await writes(p))===0);

  // ---- 5. Later, then Undo
  await p.click('#fuDeals [data-act="fu-later"][data-id="d2"]'); await p.waitForTimeout(300);
  const later=await months(p,TODAY,3);
  let d2=await doc(p,"deals","d2");
  ok("Later: a late date moves to 3 months from today, nothing else", d2.lookAgainDate===later && d2.stage==="On hold" && d2.lookAgainWhy==="Seller said to come back after year end", d2);
  ok("Later: through the compare-and-set update", await p.evaluate(()=>window.__mock.log.filter(l=>l.op==="update").every(l=>l.cas)));
  ok("Later: gone from the due list, toast with Undo", JSON.stringify(await stripNames(p))==='["Project Cedar"]' && (await txt(p,"#toastRoot")).includes(`Project Summit: look again ${await fmt(p,later)}.`) && !!(await p.$('#toastRoot [data-act="fu-undo"]')), await txt(p,"#toastRoot"));
  ok("Later: the Due line follows", (await txt(p,"#fuDue")).includes("1 deal to look at again"));
  await p.click('#toastRoot [data-act="fu-undo"]'); await p.waitForTimeout(300);
  d2=await doc(p,"deals","d2");
  ok("Undo: the date put back", d2.lookAgainDate===day(-5) && JSON.stringify(await stripNames(p))==='["Project Summit","Project Cedar"]', d2.lookAgainDate);
  await p.click('#fuSoon [data-act="fu-later"][data-id="d4"]'); await p.waitForTimeout(300);
  ok("Later on one coming up: 3 months on from its own date", (await doc(p,"deals","d4")).lookAgainDate===await months(p,day(10),3));
  // someone else changed the date after the list was drawn: nothing is overwritten
  await p.evaluate(d=>window.__mock.otherSave("deals","d3",{lookAgainDate:d},{notify:false}), day(1));
  await p.click('#fuDeals [data-act="fu-later"][data-id="d3"]'); await p.waitForTimeout(300);
  ok("Later after someone else's change: theirs kept, says so", (await doc(p,"deals","d3")).lookAgainDate===day(1) && (await txt(p,"#toastRoot")).includes("Someone else changed this deal just now"), await txt(p,"#toastRoot"));
  await p.evaluate(d=>window.__mock.otherSave("deals","d3",{lookAgainDate:d}), TODAY); await p.waitForTimeout(250);
  ok("someone else's change arriving live redraws the strip", JSON.stringify(await stripNames(p))==='["Project Summit","Project Cedar"]');

  // ---- 6. History in words
  await editDeal(p,"d2"); await p.waitForTimeout(200);
  let hist=await histLines(p); const fD5=await fmt(p,day(-5)), fLater=await fmt(p,later);
  ok("history: Later and Undo in words", hist.some(h=>h.includes(`Look again on moved from ${fD5} to ${fLater}`)) && hist.some(h=>h.includes(`Look again on moved from ${fLater} to ${fD5}`)), hist);
  await close(p);

  // ---- 7. The editor: active stage hides the box; On hold shows it; quick choice; save
  await editDeal(p,"d1");
  ok("editor: hidden for an active deal, the stored value kept in it", await p.isHidden("#fuDealBox") && (await p.inputValue("#f_lookAgainDate"))===day(-40));
  await p.selectOption("#f_stage","On hold"); await p.waitForTimeout(60);
  ok("editor: shown as soon as the stage is On hold", await p.isVisible("#fuDealBox"));
  await p.click('#fuDealBox [data-act="fu-in"][data-m="6"]');
  ok("quick choice: 6 months from today in the box, not saved", (await p.inputValue("#f_lookAgainDate"))===await months(p,TODAY,6) && (await doc(p,"deals","d1")).lookAgainDate===day(-40));
  await p.fill("#f_lookAgainWhy","  Bid   too rich for now  ");
  await p.selectOption("#f_stage","Dead"); await p.waitForTimeout(60);
  ok("editor: still shown for Dead, beside the Outcome box", await p.isVisible("#fuDealBox") && await p.isVisible("#outcomeBox"));
  await p.selectOption("#f_stage","On hold");
  await p.click('.drawer-f button[data-act="save-deal"]'); await p.waitForTimeout(300);
  let d1=await doc(p,"deals","d1");
  ok("saved: date, why (tidied) and stage", d1.lookAgainDate===await months(p,TODAY,6) && d1.lookAgainWhy==="Bid too rich for now" && d1.stage==="On hold", d1);
  ok("saved: now listed as coming up? no, 6 months out is beyond 30 days", !(await txt(p,"#fuDeals")).includes("Lumen"));
  await editDeal(p,"d1"); await p.waitForTimeout(200);
  hist=await histLines(p);
  ok("history: set in words", hist[0].includes(`Look again on moved from ${await fmt(p,day(-40))} to ${await fmt(p,await months(p,TODAY,6))}`) && hist[0].includes("Why look again: From when it was on hold → Bid too rich for now") && hist[0].includes("Stage: LOI → On hold"), hist[0]);
  // back to an active stage: kept, not shown or counted
  await p.fill("#f_lookAgainDate",TODAY); await p.selectOption("#f_stage","Diligence"); await p.waitForTimeout(60);
  ok("editor: hidden again for an active stage", await p.isHidden("#fuDealBox"));
  await p.click('.drawer-f button[data-act="save-deal"]'); await p.waitForTimeout(300);
  d1=await doc(p,"deals","d1");
  ok("back to active: the date stays stored", d1.stage==="Diligence" && d1.lookAgainDate===TODAY && d1.lookAgainWhy==="Bid too rich for now", d1);
  ok("back to active: not listed or counted", !(await txt(p,"#fuDeals")).includes("Lumen") && (await txt(p,"#fuDue")).includes("2 deals to look at again"));
  await p.evaluate(()=>goRecord("deal","d1","view")); await p.waitForTimeout(200);
  ok("back to active: not in the read-only view", !(await p.$("#fuView")));
  await close(p);
  // cleared: saved as blank, history says so
  await editDeal(p,"d4"); await p.fill("#f_lookAgainDate",""); await p.click('.drawer-f button[data-act="save-deal"]'); await p.waitForTimeout(300);
  ok("cleared: saved blank", (await doc(p,"deals","d4")).lookAgainDate==="");
  await editDeal(p,"d4"); await p.waitForTimeout(200);
  ok("history: cleared in words", (await histLines(p))[0].includes("Look again on cleared"), (await histLines(p))[0]);
  await close(p);

  // ---- 8. Old rows without the fields
  await p.evaluate(()=>window.__mock.log.length=0);
  await editDeal(p,"d5");
  ok("old dead deal: the box, empty", await p.isVisible("#fuDealBox") && (await p.inputValue("#f_lookAgainDate"))==="" && (await p.inputValue("#f_lookAgainWhy"))==="");
  await p.click('.drawer-f button[data-act="save-deal"]'); await p.waitForTimeout(250);
  ok("old deal: saving with no change writes nothing", (await writes(p))===0);
  await editDeal(p,"d5"); await p.fill("#f_nextStep","Check in with the seller"); await p.click('.drawer-f button[data-act="save-deal"]'); await p.waitForTimeout(300);
  let d5=await doc(p,"deals","d5");
  ok("old deal: saving another field doesn't add the new ones", d5.nextStep==="Check in with the seller" && !("lookAgainDate" in d5) && !("lookAgainWhy" in d5), d5);
  await p.evaluate(()=>goRecord("deal","d5","view")); await p.waitForTimeout(200);
  ok("old deal: no Look again in the read-only view", !(await p.$("#fuView")));
  await close(p);

  // ---- 9. Read-only view (every login): date and why for a parked deal
  await p.evaluate(()=>goRecord("deal","d2","view")); await p.waitForSelector("#fuView");
  ok("view: date and why", (await itx(p,"#fuView"))===`Look again ${await fmt(p,day(-5))}: Seller said to come back after year end`, await itx(p,"#fuView"));
  ok("view: no inputs or buttons", (await p.$$("#fuView input, #fuView button")).length===0);
  await shot(p,"followups-view-desk.png","#fuView");
  await close(p);

  // ---- 10. Two people at once
  await editDeal(p,"d2");
  await p.evaluate(()=>window.__mock.otherSave("deals","d2",{lookAgainWhy:"Their reason"},{notify:false}));
  await p.fill("#f_lookAgainDate",day(60));
  await p.click('.drawer-f button[data-act="save-deal"]'); await p.waitForTimeout(300);
  d2=await doc(p,"deals","d2");
  ok("concurrent, different fields: both kept, no panel", d2.lookAgainDate===day(60) && d2.lookAgainWhy==="Their reason" && !(await p.$("#drAlert .conflict")), d2);
  await editDeal(p,"d2");
  await p.evaluate(d=>window.__mock.otherSave("deals","d2",{lookAgainDate:d},{notify:false}), day(90));
  await p.fill("#f_lookAgainDate",day(120));
  await p.click('.drawer-f button[data-act="save-deal"]'); await p.waitForTimeout(300);
  const cf=await txt(p,"#drAlert .cf");
  ok("concurrent, same field: the conflict panel, dates in words", cf.includes(`Corp Dev 1 changed Look again on to ${await fmt(p,day(90))} while you were editing; you have ${await fmt(p,day(120))}.`), cf);
  await p.click('#drAlert button[data-act="cf-pick"][data-c="mine"]'); await p.click('#drAlert button[data-act="save-deal"]'); await p.waitForTimeout(300);
  ok("use mine: saved", (await doc(p,"deals","d2")).lookAgainDate===day(120));
  await p.evaluate(()=>window.__mock.otherSave("deals","d2",{lookAgainDate:new Date(Date.now()-5*86400000).toISOString().slice(0,10)}));   // back to late for the next checks
  await p.waitForTimeout(250);

  // ---- 11. Nothing in the CSV or the Copilot brief
  await p.click('.fchip[data-v="all"]'); await p.waitForTimeout(100);
  const [csvDl]=await Promise.all([p.waitForEvent("download"), p.click('button[data-act="export"]')]);
  const csv=fs.readFileSync(await csvDl.path(),"utf8");
  ok("CSV: no look-again dates or reasons", csv.includes("Project Summit") && !/look again|Their reason|Bid too rich|Coverage handover|Lunch after/i.test(csv));
  const brief=await p.evaluate(()=>copilotBrief());
  ok("Copilot brief: no follow-ups or look-agains", brief.includes("Project Summit") && brief.includes("Ann Lee") && !/look again|follow.?up|Their reason|Bid too rich|Coverage handover|Lunch after/i.test(brief));
  await p.click('.fchip[data-v="active"]'); await p.waitForTimeout(100);

  // ---- 12. Banker CRM: the group, the chip, the row date
  await p.click('#fuDue [data-act="fu-go"][data-v="bankers"]'); await p.waitForTimeout(300);
  ok("Due line link: to the Banker CRM's group, focused", await p.evaluate(()=>S.view==="bankers" && document.activeElement.id==="fuBankersH"));
  const grp=await p.$$eval("#fuBankers ul.fulist",u=>u.map(x=>[...x.querySelectorAll("li")].map(l=>l.innerText.replace(/\s+/g," ").trim())));
  ok("group: due, oldest first, late marked", grp[0].length===2 && grp[0][0].startsWith("Late Ann Lee · Example Advisory LLC") && grp[0][0].includes(`Follow up ${await fmt(p,day(-3))}, 3 days late`) && grp[0][0].includes("Lunch after their Q1 pitch") && grp[0][1].startsWith("Today A. Chen") && grp[0][1].includes("Follow up today"), grp);
  ok("group: coming up in 14 days, not later, not without a date", grp[1].length===1 && grp[1][0].includes("Sam Ortiz") && grp[1][0].includes("Coverage handover") && !(await txt(p,"#fuBankers")).includes("Jo Park") && !(await txt(p,"#fuBankers")).includes("Lee Grant"), grp);
  ok("group: headings and calendar buttons", (await txt(p,"#fuBankersH"))==="Follow-ups due (2)" && (await txt(p,"#fuBankers .fusub"))==="Coming up in the next 14 days (1)" && (await p.$$('#fuBankers [data-act="fu-ics"]')).length===3);
  ok("group: above Reconnect and the table", await p.evaluate(()=>{ const g=document.getElementById("fuBankers"), t=document.querySelector("table.cards"); return !!(g.compareDocumentPosition(t)&4); }));
  ok("Due line on the Banker CRM too", (await txt(p,"#fuDue"))==="Due today or late: 2 banker follow-ups·2 deals to look at again", await txt(p,"#fuDue"));
  const chip=await txt(p,'.fchip[data-v="fudue"]');
  ok("chip: Follow-ups due with its count, beside the others", chip==="Follow-ups due2" && await p.evaluate(()=>{ const c=document.querySelector('.fchip[data-v="fudue"]'); return c.previousElementSibling && c.previousElementSibling.dataset.v==="cold"; }), chip);
  ok("Not contacted in 90 days unchanged", (await txt(p,'.fchip[data-v="cold"]'))==="Not contacted in 90 days1");
  ok("row: the date on a banker with one; nothing on one without", (await txt(p,'tr[data-id="b1"] .furow'))===`Follow up ${await fmt(p,day(-3))} (late)` && (await txt(p,'tr[data-id="b2"] .furow'))==="Follow up today"
    && (await txt(p,'tr[data-id="b4"] .furow'))===`Follow up ${await fmt(p,day(30))}` && !(await p.$('tr[data-id="b5"] .furow')));
  await shot(p,"followups-bankers-desk.png");
  await p.click('.fchip[data-v="fudue"]'); await p.waitForTimeout(150);
  ok("chip: lists just the bankers due", JSON.stringify(await p.$$eval("table.cards tr[data-id]",x=>x.map(e=>e.dataset.id).sort()))==='["b1","b2"]');
  await p.click('.fchip[data-v="all"]'); await p.waitForTimeout(100);
  const [ics2]=await Promise.all([p.waitForEvent("download"), p.click('#fuBankers [data-act="fu-ics"][data-id="b1"]')]);
  const icsB=fs.readFileSync(await ics2.path(),"utf8");
  ok("calendar: the banker's name only, never the note", icsB.includes("SUMMARY:Follow up: Ann Lee") && icsB.includes("DTSTART;VALUE=DATE:"+day(-3).replace(/-/g,"")) && !/Lunch|Q1 pitch|Example Advisory/.test(icsB), icsB);
  await p.click('#fuDue [data-act="fu-go"][data-v="deals"]'); await p.waitForTimeout(300);
  ok("Due line link: to the Deals tab's strip, focused", await p.evaluate(()=>S.view==="deals" && document.activeElement.id==="fuDealsH"));
  await p.evaluate(()=>{ location.hash="#bankers"; }); await p.waitForTimeout(250);

  // ---- 13. Banker editor: the fields, logging an interaction offers the next follow-up
  await editBanker(p,"b1");
  ok("banker editor: the Follow-up block with its values and labels", (await p.inputValue("#b_followUpDate"))===day(-3) && (await p.inputValue("#b_followUpNote"))==="Lunch after their Q1 pitch" && (await p.getAttribute("#b_followUpNote","maxlength"))==="120" && await p.evaluate(()=>[...document.querySelectorAll("#fuBankerBox input")].every(e=>e.closest("label"))));
  ok("banker editor: no offer before a contact", !(await p.$("#fuOffer")));
  await p.fill("#n_text","Call about the Q1 pitch"); await p.click('#bankerForm [data-act="add-note"]'); await p.waitForTimeout(350);
  ok("logged: last contact today, and the offer, by the interaction", (await doc(p,"bankers","b1")).lastContact===TODAY && await p.isVisible("#fuOffer") && await p.evaluate(()=>!!(document.querySelector("#bankerForm .addnote").compareDocumentPosition(document.getElementById("fuOffer"))&4)));
  const offer=await txt(p,"#fuOffer");
  ok("offer: in words, with the four choices", offer.startsWith(`Your follow-up with Ann Lee was due ${await fmt(p,day(-3))} (Lunch after their Q1 pitch). Clear it, or set the next one?`) && JSON.stringify(await p.$$eval("#fuOffer button",x=>x.map(e=>e.textContent)))==='["Clear follow-up","In 1 month","In 3 months","Pick a date"]' && offer.includes("Saved straight away"), offer);
  ok("offer: nothing changed by itself", (await doc(p,"bankers","b1")).followUpDate===day(-3));
  await shot(p,"followups-offer-desk.png","#fuOffer");
  await p.click('#fuOffer [data-v="3"]'); await p.waitForTimeout(300);
  let b1=await doc(p,"bankers","b1");
  ok("In 3 months: saved at once, the note kept", b1.followUpDate===await months(p,TODAY,3) && b1.followUpNote==="Lunch after their Q1 pitch" && b1.lastContact===TODAY, b1);
  ok("In 3 months: the form follows, and says so", (await p.inputValue("#b_followUpDate"))===await months(p,TODAY,3) && (await txt(p,"#fuOffer"))===`Next follow-up ${await fmt(p,await months(p,TODAY,3))}.` && await p.evaluate(()=>document.activeElement.closest("#fuOffer")!==null));
  await p.click('.drawer-f button[data-act="save-banker"]'); await p.waitForTimeout(250);
  ok("then Save changes: nothing left to save, no conflict", (await txt(p,"#toastRoot")).includes("No changes to save") && !(await p.$("#drAlert .conflict")));
  await editBanker(p,"b1"); await p.waitForTimeout(200);
  const moved=`Follow up on moved from ${await fmt(p,day(-3))} to ${await fmt(p,await months(p,TODAY,3))}`;
  ok("history: the follow-up moved, in words", (await histLines(p)).some(h=>h.includes(moved)), await histLines(p));
  await p.fill("#n_text","Quick catch-up"); await p.click('#bankerForm [data-act="add-note"]'); await p.waitForTimeout(350);
  ok("not due: logging offers nothing", !(await p.$("#fuOffer")));
  await close(p);

  // logging when the follow-up is due today, then Clear
  await editBanker(p,"b2");
  await p.fill("#n_text","Lunch"); await p.click('#bankerForm [data-act="add-note"]'); await p.waitForTimeout(350);
  ok("due today: offered, in words", (await txt(p,"#fuOffer")).startsWith("Your follow-up with A. Chen is due today."));
  await p.click('#fuOffer [data-v="clear"]'); await p.waitForTimeout(300);
  ok("Clear follow-up: saved blank at once", (await doc(p,"bankers","b2")).followUpDate==="" && (await p.inputValue("#b_followUpDate"))==="" && (await txt(p,"#fuOffer"))==="Follow-up cleared.");
  await close(p);

  // a typed change to Last contact: the offer fills the form only
  await p.evaluate(d=>window.__mock.otherSave("bankers","b2",{followUpDate:d, followUpNote:"Pitch book"}), day(-1)); await p.waitForTimeout(250);
  await p.evaluate(()=>window.__mock.log.length=0);
  await editBanker(p,"b2");
  await p.fill("#b_lastContact",day(-1)); await p.dispatchEvent("#b_lastContact","change"); await p.waitForTimeout(100);
  ok("typed Last contact: the offer in the Follow-up block, saved with the form", await p.isVisible("#fuBankerBox #fuOffer") && (await txt(p,"#fuOffer")).includes("Saved with your other changes"));
  await p.click('#fuOffer [data-v="pick"]'); await p.waitForTimeout(80);
  ok("Pick a date: the date box focused", await p.evaluate(()=>document.activeElement.id==="b_followUpDate"));
  await p.click('#fuOffer [data-v="clear"]'); await p.waitForTimeout(100);
  ok("Clear in the form: both boxes empty, nothing written yet", (await p.inputValue("#b_followUpDate"))==="" && (await p.inputValue("#b_followUpNote"))==="" && (await writes(p))===0 && (await txt(p,"#fuOffer")).includes("Save changes to keep it"));
  await p.click('.drawer-f button[data-act="save-banker"]'); await p.waitForTimeout(300);
  let b2=await doc(p,"bankers","b2");
  ok("saved with the form", b2.followUpDate==="" && b2.followUpNote==="" && b2.lastContact===day(-1), b2);
  await editBanker(p,"b2"); await p.waitForTimeout(200);
  ok("history: cleared in words", (await histLines(p))[0].includes("Follow up on cleared") && (await histLines(p))[0].includes("Follow-up about: Pitch book → blank"), (await histLines(p))[0]);
  await close(p);

  // set one by hand on an old banker; saving with no change writes nothing
  await p.evaluate(()=>window.__mock.log.length=0);
  await editBanker(p,"b5");
  await p.click('.drawer-f button[data-act="save-banker"]'); await p.waitForTimeout(250);
  ok("old banker: no change, no write", (await writes(p))===0);
  await editBanker(p,"b5"); await p.fill("#b_title","MD"); await p.click('.drawer-f button[data-act="save-banker"]'); await p.waitForTimeout(300);
  let b5=await doc(p,"bankers","b5");
  ok("old banker: another field saved, no follow-up fields added", b5.title==="MD" && !("followUpDate" in b5) && !("followUpNote" in b5), b5);
  await editBanker(p,"b5"); await p.fill("#b_followUpDate",day(7)); await p.fill("#b_followUpNote","Intro to the new head of FIG"); await p.click('.drawer-f button[data-act="save-banker"]'); await p.waitForTimeout(300);
  b5=await doc(p,"bankers","b5");
  ok("set by hand: saved", b5.followUpDate===day(7) && b5.followUpNote==="Intro to the new head of FIG");
  ok("set by hand: now coming up", (await txt(p,"#fuBankers")).includes("Lee Grant"));
  await editBanker(p,"b5"); await p.waitForTimeout(200);
  ok("history: set in words", (await histLines(p))[0].includes(`Follow up on set to ${await fmt(p,day(7))}`), (await histLines(p))[0]);
  // two people: their note, my date
  await p.evaluate(()=>window.__mock.otherSave("bankers","b5",{followUpNote:"Their note"},{notify:false}));
  await p.fill("#b_followUpDate",day(8));
  await p.click('.drawer-f button[data-act="save-banker"]'); await p.waitForTimeout(300);
  b5=await doc(p,"bankers","b5");
  ok("concurrent banker edit: both kept", b5.followUpDate===day(8) && b5.followUpNote==="Their note" && !(await p.$("#drAlert .conflict")), b5);
  // the offer's own save when someone else moved the date first: theirs kept
  await p.evaluate(d=>window.__mock.otherSave("bankers","b3",{followUpDate:d}), day(-1)); await p.waitForTimeout(250);
  await editBanker(p,"b3");
  await p.fill("#n_text","Coffee"); await p.click('#bankerForm [data-act="add-note"]'); await p.waitForTimeout(350);
  await p.evaluate(d=>window.__mock.otherSave("bankers","b3",{followUpDate:d},{notify:false}), day(20));
  await p.click('#fuOffer [data-v="1"]'); await p.waitForTimeout(300);
  ok("offer after someone else's change: theirs kept, says so", (await doc(p,"bankers","b3")).followUpDate===day(20) && (await txt(p,"#toastRoot")).includes("Someone else changed this follow-up"), await txt(p,"#toastRoot"));
  await close(p);
  // the new banker form: the block is there; blank means no fields
  await p.click('button[data-act="new-banker"]'); await p.waitForSelector("#bankerForm");
  await p.fill("#b_name","Kim Example"); await p.click('.drawer-f button[data-act="save-banker"]'); await p.waitForTimeout(300);
  const kim=Object.values(await p.evaluate(()=>window.__mock.store.bankers)).map(r=>r.doc).find(x=>x.name==="Kim Example");
  ok("new banker without a follow-up: no follow-up fields", !!kim && !("followUpDate" in kim) && !("followUpNote" in kim), kim);
  await p.close();

  // ---- 14. Paste a deal: the look-again fields only with On hold or Dead
  p=await pg();
  await p.click('button[data-act="new-deal"]'); await p.waitForSelector("#dealForm");
  ok("new deal form: the box there but hidden at Screening", !!(await p.$("#fuDealBox")) && await p.isHidden("#fuDealBox"));
  await p.click("#pdOpen"); await p.fill("#pd_text","Codename: Project Tarn\nTarget: Tarrow Mutual\nRevisit: 15 Jan 2027\nWhy look again: Seller wants to wait for the rate filing");
  await p.click('button[data-act="pd-fill"]'); await p.waitForTimeout(150);
  const rem=await txt(p,"#pdRem");
  ok("paste at Screening: not placed, says why", (await p.inputValue("#f_lookAgainDate"))==="" && (await p.inputValue("#f_lookAgainWhy"))==="" && rem.includes("Look again on The form asks for this only when the stage is On hold or Dead") && rem.includes("Seller wants to wait"), rem);
  await p.click('.drawer-f button[data-act="save-deal"]'); await p.waitForTimeout(400);
  const tarn=Object.values(await p.evaluate(()=>window.__mock.store.deals)).map(r=>r.doc).find(d=>d.codename==="Project Tarn");
  ok("new deal at Screening: saved without the fields", !!tarn && !("lookAgainDate" in tarn) && !("lookAgainWhy" in tarn), tarn);
  await p.evaluate(()=>{ S.drawer=null; renderDrawer(); });
  await p.click('button[data-act="new-deal"]'); await p.waitForSelector("#dealForm");
  await p.click("#pdOpen"); await p.fill("#pd_text","Codename\tProject Moor\nTarget\tNorthwind Holdings\nStage\tOn hold\nLook again on\t15 Jan 2027\nWhy look again\tSeller wants to wait for the rate filing");
  await p.click('button[data-act="pd-fill"]'); await p.waitForTimeout(150);
  ok("paste with On hold: the box shows, filled", await p.isVisible("#fuDealBox") && (await p.inputValue("#f_lookAgainDate"))==="2027-01-15" && (await p.inputValue("#f_lookAgainWhy"))==="Seller wants to wait for the rate filing" && !(await txt(p,"#pdReport")).includes("On hold or Dead"));
  await shot(p,"followups-paste-desk.png","#fuDealBox");
  await p.click('.drawer-f button[data-act="save-deal"]'); await p.waitForTimeout(400);
  const moor=Object.values(await p.evaluate(()=>window.__mock.store.deals)).map(r=>r.doc).find(d=>d.codename==="Project Moor");
  ok("new deal On hold: saved with the date and why", !!moor && moor.stage==="On hold" && moor.lookAgainDate==="2027-01-15" && moor.lookAgainWhy==="Seller wants to wait for the rate filing", moor);
  await p.close();

  // ---- 15. CEO: the read-only deal view only; everything else as before; no writes
  p=await pg({ceo:true});
  await p.evaluate(()=>window.__mock.log.length=0);
  ok("CEO view: nothing new", (await p.$$("#fuDue, #fuDeals, #fuBankers, .furow")).length===0 && !/look again|follow.?up/i.test(await txt(p,"#view")));
  await p.evaluate(()=>goRecord("deal","d2","view")); await p.waitForSelector("#fuView");
  ok("CEO: the date and why in the read-only deal", (await txt(p,"#fuView")).includes("Seller said to come back after year end") && (await p.$$("#drawerRoot [data-act^=fu-]")).length===0);
  await close(p);
  await p.evaluate(()=>{ location.hash="#bankers"; }); await p.waitForTimeout(300);
  ok("CEO Banker CRM: no group, chip, row date or Due line", (await p.$$("#fuDue, #fuBankers, .furow, .fchip[data-v=fudue]")).length===0 && !!(await p.$('tr[data-id="b1"]')), await txt(p,"#view"));
  await p.evaluate(()=>{ location.hash="#deals"; }); await p.waitForTimeout(250);
  ok("CEO: no Deals tab, so no strip", await p.evaluate(()=>S.view==="ceo" && document.getElementById("tabDeals").hidden) && !(await p.$("#fuDeals")));
  await p.evaluate(async()=>{ await fuAct("fu-later",{dataset:{id:"d2"},disabled:false,isConnected:false}); await fuAct("fu-in",{dataset:{m:"3"}}); });
  ok("CEO: no writes, even when called directly", (await writes(p))===0);
  await shot(p,"followups-ceo-view-desk.png");
  await p.close();

  // ---- 16. Example data and an empty tracker
  p=await pg({seed:[], hash:"#bankers"});
  const exg=await p.$$eval("#fuBankers ul.fulist",u=>u.map(x=>[...x.querySelectorAll("li")].map(l=>l.innerText.replace(/\s+/g," ").trim())));
  ok("example data: one late, one coming up", exg[0].length===1 && exg[0][0].startsWith("Late Tom Whitfield") && exg[0][0].includes("EXAMPLE") && exg[1].length===1 && exg[1][0].includes("Priya Nair"), exg);
  ok("example data: not clickable, no calendar files", (await p.$$('#fuBankers li.click, #fuBankers [data-act="fu-ics"]')).length===0);
  await p.evaluate(()=>{ location.hash="#deals"; }); await p.waitForTimeout(250);
  ok("example data: Deals tab shows the Due line, no strip", (await txt(p,"#fuDue"))==="Due today or late: 1 banker follow-up" && !(await p.$("#fuDeals")));
  ok("example data: nothing written", (await writes(p))===0);
  await shot(p,"followups-example-desk.png");
  await p.close();
  p=await pg({seed:[["bankers","bx",{name:"Jamie Example",firm:"Example Advisory LLC",relationship:"Active"}]], hash:"#deals"});
  ok("empty tracker: no Due line, no strip", !(await p.$("#fuDue")) && !(await p.$("#fuDeals")) && (await txt(p,"#view")).includes("No deals match"));
  await p.evaluate(()=>{ location.hash="#bankers"; }); await p.waitForTimeout(250);
  ok("empty tracker: Banker CRM as before", !(await p.$("#fuBankers")) && !(await p.$(".fchip[data-v=fudue]")) && !(await p.$(".furow")));
  await p.close();

  // ---- 17. Many deals and odd stored values
  const many=[]; for(let i=0;i<300;i++) many.push(["deals","m"+i,{codename:"Project Harbor "+i,stage:i%3===0?"On hold":i%3===1?"Dead":"LOI",lookAgainDate:i%5===0?"not a date":i%7===0?day(5):day(-1-(i%40)),updatedAt:now}]);
  many.push(["bankers","bm",{name:"Odd Value",firm:"Example Advisory LLC",followUpDate:12345,followUpNote:{x:1}}]);
  p=await pg({seed:many});
  const shown=(await p.$$("#fuDeals > ul.fulist:not(#fuSoon) li")).length;
  ok("many: the strip shows 8, then Show all", shown===8 && (await txt(p,'[data-act="fu-all"][data-v="d"]'))==="Show all");
  await p.click('[data-act="fu-all"][data-v="d"]'); await p.waitForTimeout(200);
  const expected=await p.evaluate(()=>S.deals.filter(d=>["On hold","Dead"].includes(d.stage) && /^\d{4}-\d{2}-\d{2}$/.test(d.lookAgainDate) && daysUntil(d.lookAgainDate)<=0).length);
  ok("many: Show all lists every due parked deal, odd values ignored", (await p.$$("#fuDeals > ul.fulist:not(#fuSoon) li")).length===expected && expected>100, [expected]);
  await p.evaluate(()=>{ location.hash="#bankers"; }); await p.waitForTimeout(250);
  ok("odd banker values: ignored", !(await p.$("#fuBankers")) && !(await p.$('tr[data-id="bm"] .furow')));
  await p.close();

  // ---- 18. Phone: no sideways scroll
  p=await pg({vp:{width:390,height:844}});
  ok("phone: Deals tab with the strip", await noScroll(p) && await p.isVisible("#fuDeals"));
  await shot(p,"followups-deals-phone.png","#fuDue");
  await p.click('#fuDeals [data-act="fu-reopen"][data-id="d2"]'); await p.waitForSelector("#dealForm"); await p.waitForTimeout(150);
  ok("phone: deal editor with the box", await noScroll(p) && await p.isVisible("#fuDealBox"));
  await shot(p,"followups-deal-editor-phone.png","#fuDealBox");
  await close(p);
  await p.evaluate(()=>{ location.hash="#bankers"; }); await p.waitForTimeout(250);
  ok("phone: Banker CRM with the group", await noScroll(p) && await p.isVisible("#fuBankers"));
  await shot(p,"followups-bankers-phone.png","#fuDue");
  await editBanker(p,"b1");
  await p.fill("#n_text","Call"); await p.click('#bankerForm [data-act="add-note"]'); await p.waitForTimeout(350);
  ok("phone: the offer", await noScroll(p) && await p.isVisible("#fuOffer"));
  await shot(p,"followups-offer-phone.png","#fuOffer");
  await p.close();

  // The Banker CRM asks the league function for its table, as before; nothing else is called and nothing of this goes
  ok("nothing sent anywhere else: only the league table's own call, no other hosts", fnCalls.every(c=>/\/functions\/v1\/league /.test(c) && !/Ann Lee|Summit|follow|look again|Lunch|Seller/i.test(c)) && stray.length===0, {fnCalls, stray});
  ok("no page errors", errs.length===0, errs);
  console.log(`${pass} passed, ${fail} failed`); await b.close(); process.exit(fail?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
