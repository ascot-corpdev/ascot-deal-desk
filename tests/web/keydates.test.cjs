// Key dates on a deal: the block in the editor (the four alert dates kept as they are, four new dates, done ticks,
// stage-implied done, up to six other dates, saving only when changed), the read-only list (next first, late, done),
// the CEO view's 90-day strip and list (labelled diamonds, a late column entry, busy weeks), the Deals table's Next date
// column and its sort, the calendar files (one date, and every coming date for Corp Dev), the change history in words,
// two people editing at once, old deals without the fields, example data, an empty tracker, Paste a deal, what stays
// out of the alert, CSV and Copilot brief, desktop and phone. Every deal, company, person and figure here is made up.
const OUTDIR=require("path").join(__dirname,"../out"); require("fs").mkdirSync(OUTDIR,{recursive:true});
const { chromium } = require("playwright"); const fs=require("fs"), path=require("path");
const WEB=path.join(__dirname,"../../web"); const MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8"); const BASE="http://localhost:8123/";
const SHOTS=process.env.KD_SHOTS||require("path").join(__dirname,"../out/shots");
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };

const DAY=86400000, now=Date.now(), iso=ms=>{ const d=new Date(ms); return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10); };
const at=n=>iso(now+n*DAY);
const fmt=s=>{ const d=new Date(s+"T00:00:00"); return d.toLocaleDateString("en-GB",{day:"numeric",month:"short", ...(d.getFullYear()!==new Date().getFullYear()?{year:"numeric"}:{})}); };
const HOSTILE='<img src=x onerror=__xss=1>&"';   // fits the 40-character label
const SEED=[
  ["deals","d1",{codename:"Project Lumen",target:"Calloway Insurance Co",stage:"LOI",ev:120,lead:"A. Chen",nextStep:"Bid letter",nextStepDate:at(20),ceoSummary:"Specialty carrier with a clean book.",
    ndaDate:at(-40),bidDeadline:at(10),exclusivityDate:at(30),otherDates:[{id:"o1",date:at(5),done:false,label:"Management presentation"}],bankerIds:[],links:[],updatedAt:now-DAY}],
  ["deals","d2",{codename:"Project Summit",target:"Tarrow Mutual",stage:"Diligence",ev:340,lead:"Ann Lee",nextStep:"Reserve review",nextStepDate:at(5),
    signingDate:at(-2),regulatoryDate:at(-10),closingDate:at(60),datesDone:["regulatoryDate"],bankerIds:[],links:[],updatedAt:now-DAY}],
  ["deals","d3",{codename:"Project Cedar",target:"Northwind Holdings",stage:"Screening",ev:40,nextStep:"Intro call",nextStepDate:at(30),updatedAt:now-DAY}],
  ["deals","d4",{codename:"Project Harbor",target:"Harbor Re (made up)",stage:"Dead",ev:10,closingDate:at(12),updatedAt:now-DAY}],
  ["bankers","b1",{name:"Jamie Example",firm:"Example Advisory LLC",relationship:"Active"}]];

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
  const doc=(p,id)=>p.evaluate(i=>window.__mock.doc("deals",i),id);
  const writes=p=>p.evaluate(()=>window.__mock.log.filter(l=>["insert","update","upsert","delete"].includes(l.op)).length);
  const noScroll=p=>p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth && [...document.querySelectorAll("#drawerRoot .drawer-b")].every(x=>x.scrollWidth<=x.clientWidth+1));
  const shot=async(p,name,sel)=>{ if(sel) await p.evaluate(s=>document.querySelector(s)?.scrollIntoView({block:"start"}),sel); await p.waitForTimeout(150);
    await p.screenshot({path:path.join(OUTDIR,name)}); fs.copyFileSync(path.join(OUTDIR,name), path.join(SHOTS,name)); };
  const edit=async(p,id)=>{ await p.evaluate(i=>goRecord("deal",i,"edit"),id); await p.waitForSelector("#dealForm"); await p.waitForTimeout(150); };
  const view=async(p,id)=>{ await p.evaluate(i=>{ S.drawer=null; renderDrawer(); goRecord("deal",i,"view"); },id); await p.waitForTimeout(200); };
  const save=async p=>{ await p.click('.drawer-f button[data-act="save-deal"]'); await p.waitForTimeout(300); };
  const esc=async p=>{ await p.keyboard.press("Escape"); await p.waitForTimeout(150); };
  const ics=async(p,sel)=>{ const [dl]=await Promise.all([p.waitForEvent("download"), p.click(sel)]); return {name:dl.suggestedFilename(), text:fs.readFileSync(await dl.path(),"utf8")}; };
  const events=t=>t.split("BEGIN:VEVENT").slice(1).map(e=>{ const u=e.replace(/\r\n /g,""); const g=k=>(u.match(new RegExp("\\r\\n"+k+"[:;]([^\\r]*)"))||[])[1]||""; return {uid:g("UID"), summary:g("SUMMARY"), start:g("DTSTART"), desc:g("DESCRIPTION")}; });

  // ---- 1. Deals table: the Next date column, its sort, and nothing made overdue
  let p=await pg();
  const heads=await p.$$eval("table.cards thead th",h=>h.map(x=>x.textContent.trim()));
  ok("deals table: a sortable Next date column after Next step", heads.indexOf("Next date")===heads.indexOf("Next step")+1 && !!(await p.$('th button[data-act="dsort"][data-k="nextdate"]')), heads);
  const cell=id=>p.$eval(`tr[data-id="${id}"]`,tr=>{ const i=[...tr.closest("table").querySelectorAll("thead th")].findIndex(t=>t.textContent.trim()==="Next date"); return tr.children[i].innerText.replace(/\s+/g," ").trim(); });
  ok("next date: an other date when it's nearest", (await cell("d1"))===`Management presentation ${fmt(at(5))}`, await cell("d1"));
  ok("next date: a late key date first, marked late", (await cell("d2"))===`Signing target Late: ${fmt(at(-2))}` && !!(await p.$('tr[data-id="d2"] .over')), await cell("d2"));
  ok("next date: the next step when a deal has no key dates", (await cell("d3"))===`Next step ${fmt(at(30))}`, await cell("d3"));
  ok("a late key date doesn't make the deal overdue", !(await p.$('tr[data-id="d2"].late')) && !(await p.$('.fchip[data-v="overdue"]')));
  await p.click('.fchip[data-v="all"]'); await p.waitForTimeout(100);
  ok("next date: an inactive deal shows only a coming date", (await cell("d4"))===`Closing target ${fmt(at(12))}`, await cell("d4"));
  const order=()=>p.$$eval("table.cards tbody tr[data-id]",r=>r.map(x=>x.dataset.id).join(","));
  await p.click('th button[data-k="nextdate"]'); await p.waitForTimeout(100);
  ok("sort by next date: nearest first", (await order())==="d2,d1,d4,d3" && (await p.getAttribute('th:has(button[data-k="nextdate"])',"aria-sort"))==="ascending", await order());
  await p.click('th button[data-k="nextdate"]'); await p.waitForTimeout(100);
  ok("sort by next date: then latest first", (await order())==="d3,d4,d1,d2", await order());
  await p.click('th button[data-k="nextdate"]'); await p.waitForTimeout(100);
  await shot(p,"keydates-deals-desk.png");

  // ---- 2. All key dates (.ics): every coming undone date and next step of active deals; codename and label only
  ok("deals tab: All key dates button for Corp Dev", (await txt(p,'button[data-act="ics-all"]'))==="All key dates (.ics)");
  const all=await ics(p,'button[data-act="ics-all"]'), ev=events(all.text);
  ok("all: file name and one calendar", all.name===`Deal-desk-key-dates-${iso(now)}.ics` && all.text.startsWith("BEGIN:VCALENDAR\r\n") && all.text.split("BEGIN:VCALENDAR").length===2 && all.text.trim().endsWith("END:VCALENDAR") && all.text.split("END:VCALENDAR").length===2, all.name);
  const uids=ev.map(e=>e.uid).sort();
  ok("all: the coming undone dates and next steps of active deals only", JSON.stringify(uids)===JSON.stringify(["kd-d1-bidDeadline@ascot-deal-desk","kd-d1-exclusivityDate@ascot-deal-desk","kd-d1-o-o1@ascot-deal-desk","kd-d2-closingDate@ascot-deal-desk","next-d1@ascot-deal-desk","next-d2@ascot-deal-desk","next-d3@ascot-deal-desk"]), uids);
  ok("all: titles are the codename and the label", ev.map(e=>e.summary).sort().join("|")==="Project Cedar: Next step|Project Lumen: Bids due|Project Lumen: Exclusivity ends|Project Lumen: Management presentation|Project Lumen: Next step|Project Summit: Closing target|Project Summit: Next step", ev.map(e=>e.summary));
  // (dates and stamps are left out of the search: a date such as 20 January reads "0120", which isn't a figure)
  ok("all: no target, figures, leads or next step wording", !/Calloway|Tarrow|Northwind|Harbor|120|340|A\. Chen|Ann Lee|Bid letter|Reserve review|Intro call/.test(all.text.split(/\r?\n/).filter(l=>!/^(DTSTART|DTEND|DTSTAMP|TRIGGER|CREATED|LAST-MODIFIED)\b/.test(l)).join("\n")));
  ok("all: all-day on the date, a link back to the deal", ev.find(e=>e.uid.startsWith("kd-d1-exclusivityDate")).start===`VALUE=DATE:${at(30).replace(/-/g,"")}` && ev.every(e=>/^Open in the deal desk: http.*#deal\/d\d$/.test(e.desc)), ev.map(e=>[e.start,e.desc]));
  ok("all: lines folded at 75 characters", all.text.split("\r\n").every(l=>l.length<=75));
  const again=await ics(p,'button[data-act="ics-all"]');
  ok("all: the same event ids the next time, so importing again doesn't duplicate", JSON.stringify(events(again.text).map(e=>e.uid).sort())===JSON.stringify(uids));

  // ---- 3. Read-only list: next first, then the others in order, late and done in words
  await view(p,"d1");
  const items=async()=>p.$$eval("#kdView .kdlist li",x=>x.map(e=>[...e.querySelectorAll(".d,b,.kdtag,.odue,.meta")].map(c=>c.textContent.trim()).join(" ").replace(/\s+/g," ")));
  let it=await items();
  ok("view: next one first, then the others in date order, done last", it.length===4 && it[0]===`${fmt(at(5))} Management presentation Next in 5 days · Add to calendar` && it[1]===`${fmt(at(10))} Bids due in 10 days · Add to calendar` && it[2].startsWith(`${fmt(at(30))} Exclusivity ends in 30 days`) && it[3]===`${fmt(at(-40))} NDA Done 40 days ago`, it);
  ok("view: summary line", (await txt(p,"#kdView .kdsum"))===`Next: Management presentation, ${fmt(at(5))} (in 5 days)`, await txt(p,"#kdView .kdsum"));
  ok("view: a passed NDA date on a deal at LOI is done, not late, and says why", !/late/i.test(it[3]) && (await p.getAttribute("#kdView li:last-child .kd-dn","title"))==="Done: the deal is at LOI");
  ok("view: a calendar button beside each undone date, none for done", (await p.$$('#kdView button[data-act="ics-kd"]')).length===3);
  ok("view: the details list keeps its Key dates line as before", (await txt(p,"#drawerRoot dl.kv")).includes(`Key datesNDA ${fmt(at(-40))} · Bid deadline ${fmt(at(10))}`), await txt(p,"#drawerRoot dl.kv"));
  ok("view: no inputs", (await p.$$("#kdView input, #kdView select")).length===0);
  const one=await ics(p,'#kdView button[data-act="ics-kd"][data-k="bidDeadline"]');
  ok("one date .ics: codename and label, link back, stable id", one.name===`Project-Lumen-Bids-due-${at(10)}.ics` && one.text.includes("SUMMARY:Project Lumen: Bids due\r\n") && one.text.includes("UID:kd-d1-bidDeadline@ascot-deal-desk") && one.text.includes(`DTSTART;VALUE=DATE:${at(10).replace(/-/g,"")}`) && one.text.replace(/\r\n /g,"").includes("#deal/d1") && !/Calloway|120|Bid letter/.test(one.text), one);
  await shot(p,"keydates-view-desk.png","#kdView");
  await view(p,"d2"); it=await items();
  ok("view: a late date is marked late, a ticked one done", it[0].startsWith(`${fmt(at(60))} Closing target Next`) && it[1].startsWith(`${fmt(at(-2))} Signing target Late 2 days ago`) && it[2]===`${fmt(at(-10))} Regulatory approval Done 10 days ago` && (await p.$$("#kdView li.kd-late")).length===1, it);
  ok("view: summary counts late", (await txt(p,"#kdView .kdsum"))===`Next: Closing target, ${fmt(at(60))} (in 60 days); 1 late`);
  await view(p,"d3");
  ok("view: an old deal without dates shows no Key dates section", !(await p.$("#kdView")));
  await esc(p);

  // ---- 4. Editor on an old deal without the fields: nothing written by itself
  await edit(p,"d3");
  const labels=await p.$$eval("#kdBox .kdrow .kdl",x=>x.map(e=>e.textContent.replace(/\s+/g," ").trim()));
  ok("editor: the eight dates in one block, the alert's four first and as labelled before", JSON.stringify(labels)===JSON.stringify(["NDA date","IOI date","LOI date","Bid deadline","Exclusivity ends","Signing target","Regulatory approval (expected)","Closing target"]), labels);
  ok("editor: still under Process and key dates, before the alert", (await p.$$eval("#dealForm h3.sec",h=>h.map(x=>x.textContent).join("|"))).includes("Summary for the CEO|Process and key dates|Opportunity alert|Profile"));
  ok("editor: empty, done boxes off until there's a date, says so", (await p.$$eval("#kdBox input[type=date]",x=>x.every(e=>e.value==="")))
    && (await p.$$eval("#kdBox input[data-kdk]",x=>x.every(e=>e.disabled && !e.checked))) && (await txt(p,"#kdSum"))==="No key dates yet." && (await p.getAttribute("#kdSum","aria-live"))==="polite");
  ok("editor: labels on every input", await p.evaluate(()=>[...document.querySelectorAll("#kdBox input")].every(e=>e.closest("label") && e.closest("label").textContent.trim())));
  await p.evaluate(()=>window.__mock.log.length=0);
  await save(p);
  ok("old deal: saving with no change writes nothing", (await writes(p))===0);
  await edit(p,"d3"); await p.fill("#f_nextStep","Intro call, moved"); await save(p);
  let d3=await doc(p,"d3");
  ok("old deal: saving another field adds no date fields", d3.nextStep==="Intro call, moved" && ["exclusivityDate","signingDate","regulatoryDate","closingDate","datesDone","otherDates","ndaDate","bidDeadline"].every(k=>!(k in d3)), Object.keys(d3));

  // ---- 5. Editor: late, done, stage-implied done, other dates
  await edit(p,"d1");
  ok("editor: a passed NDA date at LOI is ticked by the stage and can't be unticked", await p.isChecked("#kd_done_ndaDate") && await p.isDisabled("#kd_done_ndaDate") && (await p.getAttribute("#kd_done_ndaDate","title"))==="Done: the deal is at LOI");
  ok("editor: how far away each date is", (await txt(p,"#kds_bidDeadline"))==="in 10 days" && (await txt(p,"#kds_o_0"))==="in 5 days");
  await p.fill("#f_exclusivityDate",at(-1)); await p.dispatchEvent("#f_exclusivityDate","change"); await p.waitForTimeout(60);
  ok("editor: a passed date is late", (await txt(p,"#kds_exclusivityDate"))==="Late yesterday" && (await txt(p,"#kdSum")).endsWith("; 1 late"), await txt(p,"#kdSum"));
  await p.check("#kd_done_exclusivityDate"); await p.waitForTimeout(60);
  ok("editor: ticked done, it isn't late", (await txt(p,"#kds_exclusivityDate"))==="" && !(await txt(p,"#kdSum")).includes("late") && await p.isHidden("#kdc_exclusivityDate"));
  await p.selectOption("#f_stage","Screening"); await p.waitForTimeout(60);
  ok("editor: back to Screening, the passed NDA date is late again", !(await p.isChecked("#kd_done_ndaDate")) && !(await p.isDisabled("#kd_done_ndaDate")) && (await txt(p,"#kds_ndaDate"))==="Late 40 days ago");
  await p.selectOption("#f_stage","LOI"); await p.waitForTimeout(60);
  await p.click('#kdBox [data-act="kd-add"]'); await p.waitForTimeout(60);
  ok("add: a blank row, focused", (await p.$$("#kdOther .kdrow")).length===2 && await p.evaluate(()=>document.activeElement.id==="kd_o_1_label"));
  await p.fill("#kd_o_1_label",HOSTILE);
  await save(p);
  ok("an other date without a date: not saved, says why", (await txt(p,"#toastRoot")).includes("Give each other date a label and a date") && !(await doc(p,"d1")).datesDone);
  await p.fill("#kd_o_1_date",at(15));
  await p.click('.drawer-f button[data-act="del-deal"]'); await p.click('.drawer-f button[data-act="del-deal-no"]'); await p.waitForTimeout(150);
  ok("redrawn drawer (delete, then keep): typed dates and ticks kept", (await p.inputValue("#kd_o_1_label"))===HOSTILE && (await p.inputValue("#kd_o_1_date"))===at(15) && await p.isChecked("#kd_done_exclusivityDate") && (await p.inputValue("#f_exclusivityDate"))===at(-1));
  for(let i=0;i<4;i++) await p.click('#kdBox [data-act="kd-add"]');
  ok("other dates: six at most", (await p.$$("#kdOther .kdrow")).length===6 && await p.isDisabled('#kdBox [data-act="kd-add"]'));
  for(let i=0;i<4;i++) await p.click('#kdOther [data-act="kd-rm"][data-i="2"]');
  ok("remove: back to two, the button says which", (await p.$$("#kdOther .kdrow")).length===2 && (await p.getAttribute('#kdOther [data-act="kd-rm"][data-i="0"]',"aria-label"))==="Remove Management presentation");
  await shot(p,"keydates-editor-desk.png","#kdBox");
  await save(p);
  let d1=await doc(p,"d1");
  ok("saved: done as a list of fields; the dates' values untouched", JSON.stringify(d1.datesDone)==='["exclusivityDate"]' && d1.exclusivityDate===at(-1) && d1.ndaDate===at(-40) && d1.bidDeadline===at(10), d1);
  ok("saved: other dates, keys in jsonb's order", d1.otherDates.length===2 && JSON.stringify(Object.keys(d1.otherDates[1]))==='["id","date","done","label"]' && d1.otherDates[1].label===HOSTILE && d1.otherDates[1].date===at(15) && d1.otherDates[1].done===false && d1.otherDates[0].id==="o1", d1.otherDates);
  await view(p,"d1");
  ok("hostile label shown as text", (await txt(p,"#kdView")).includes(HOSTILE) && (await p.$$("#kdView img")).length===0 && (await p.evaluate(()=>window.__xss))===undefined);
  await esc(p);

  // ---- 6. History in words
  await edit(p,"d1");
  await p.check("#kd_o_0_done"); await p.fill("#kd_o_1_label","Site visit"); await p.uncheck("#kd_done_exclusivityDate"); await p.fill("#f_closingDate",at(90));
  await save(p);
  await edit(p,"d1"); await p.waitForTimeout(200);
  const hist=await p.$$eval("#histList li",x=>x.map(e=>e.textContent.replace(/\s+/g," ").trim()));
  ok("history: done ticks and other dates in words", hist[0].includes("Key dates: Exclusivity ends not done") && hist[0].includes("Other dates: Management presentation done; "+HOSTILE+" renamed Site visit") && hist[0].includes(`Closing target: blank → ${fmt(at(90))}`), hist[0]);
  ok("history: the first save", hist.some(h=>h.includes("Key dates: Exclusivity ends done") && h.includes(`Other dates: ${HOSTILE} added (${fmt(at(15))})`) && h.includes(`Exclusivity ends: ${fmt(at(30))} → ${fmt(at(-1))}`)) && !hist.some(h=>/\[object|\{"|"id"/.test(h)), hist);
  await esc(p);

  // ---- 7. Two people at once
  await edit(p,"d2");
  await p.evaluate(()=>window.__mock.otherSave("deals","d2",{nextStep:"Reserve review, moved"},{notify:false}));
  await p.check("#kd_done_signingDate");
  await save(p);
  let d2=await doc(p,"d2");
  ok("concurrent, different fields: both kept", d2.nextStep==="Reserve review, moved" && JSON.stringify(d2.datesDone)==='["signingDate","regulatoryDate"]' && !(await p.$("#drAlert .conflict")), d2);
  await edit(p,"d2");
  await p.evaluate(()=>window.__mock.otherSave("deals","d2",{otherDates:[{id:"t1",date:"2027-01-20",done:false,label:"Board meeting"}]},{notify:false}));
  await p.click('#kdBox [data-act="kd-add"]'); await p.fill("#kd_o_0_label","Site visit"); await p.fill("#kd_o_0_date","2027-02-02");
  await save(p);
  const cf=await txt(p,"#drAlert .cf");
  ok("concurrent, same list: the conflict panel names it and both values", cf.includes("Corp Dev 1 changed Other dates to Board meeting 20 Jan 2027 while you were editing; you have Site visit 2 Feb 2027."), cf);
  ok("concurrent: nothing saved until a choice", (await doc(p,"d2")).otherDates[0].label==="Board meeting");
  await shot(p,"keydates-conflict-desk.png","#drAlert");
  await p.click('#drAlert button[data-act="cf-pick"][data-c="theirs"]');
  await p.click('#drAlert button[data-act="save-deal"]'); await p.waitForTimeout(300);
  d2=await doc(p,"d2");
  ok("keep theirs: their list stays", d2.otherDates.length===1 && d2.otherDates[0].label==="Board meeting" && !(await p.$("#dealForm")), d2.otherDates);
  await edit(p,"d2");
  await p.evaluate(()=>window.__mock.otherSave("deals","d2",{datesDone:["signingDate"]},{notify:false}));
  await p.uncheck("#kd_done_signingDate");
  await save(p);
  ok("done ticks, both changed: the panel in labels", (await txt(p,"#drAlert .cf")).includes("changed Key dates done to Signing target while you were editing; you have Regulatory approval."), await txt(p,"#drAlert .cf"));
  await p.click('#drAlert button[data-act="cf-pick"][data-c="mine"]');
  await p.click('#drAlert button[data-act="save-deal"]'); await p.waitForTimeout(300);
  ok("use mine: my ticks saved", JSON.stringify((await doc(p,"d2")).datesDone)==='["regulatoryDate"]');
  await p.close();

  // ---- 8. CEO: the 90-day strip and list, the read-only drawer, nothing else changed, no writes
  const BUSY=["deals","d5",{codename:"Project Atlas",target:"Atlas Specialty (made up)",stage:"LOI",ev:60,nextStep:"Signing call",nextStepDate:at(15),bidDeadline:at(15),exclusivityDate:at(16),signingDate:at(17),regulatoryDate:at(17),closingDate:at(18),updatedAt:now-DAY}];
  p=await pg({ceo:true, seed:[...SEED,BUSY]});
  await p.evaluate(()=>window.__mock.log.length=0);
  const sq=await p.$$eval(".tl .tld",x=>x.map(e=>[e.dataset.id,e.dataset.k||"",e.className,e.title]));
  ok("strip: a diamond per undone key date of an active deal, labelled", sq.some(([id,k,c,t])=>id==="d1"&&k==="exclusivityDate"&&/\bkd\b/.test(c)&&t===`Project Lumen: Exclusivity ends (${fmt(at(30))})`) && sq.some(([id,k])=>id==="d1"&&k==="o-o1"), sq);
  const tlIds=await p.evaluate(()=>kdTimelineItems(D().deals.filter(isActive)).map(m=>m.d.id+":"+(m.key||"next")));
  ok("strip: done dates and dead deals left off", !tlIds.includes("d1:ndaDate") && !tlIds.includes("d2:regulatoryDate") && !tlIds.some(x=>x.startsWith("d4:")) && tlIds.length===14, tlIds);
  ok("strip: an undone passed key date in the Late column", sq.some(([id,k,c])=>id==="d2"&&k==="signingDate"&&/tl-late/.test(c)) && (await p.$$(".tl .tlc:first-child .tld")).length===1, sq.filter(s=>/tl-late/.test(s[2])));
  ok("strip: next steps keep their squares", ["d2","d3","d5"].every(id=>sq.some(([i,k,c])=>i===id&&!k&&!/\bkd\b/.test(c))), sq);
  ok("strip: a busy week stacks and counts the rest", (await txt(p,".tl .tlc:nth-child(4) .tlmore"))==="+2" && (await p.$$(".tl .tlc:nth-child(4) .tld")).length===5 && (await p.getAttribute(".tl .tlc:nth-child(4)","title")).endsWith("2 next steps, 5 key dates"), [await txt(p,".tl"), await p.getAttribute(".tl .tlc:nth-child(4)","title")]);
  ok("strip: the key says squares and diamonds", (await txt(p,".tlkey")).includes("Key date") && (await txt(p,".tlkey")).includes("One square per next step, one diamond per key date, by week"), await txt(p,".tlkey"));
  await p.click('button[data-act="ceo-next-all"]'); await p.waitForTimeout(100);
  const li=await p.$$eval("#view ul.mlist li",x=>x.map(e=>e.innerText.replace(/\s+/g," ").trim()));
  ok("list: key dates beside next steps, labelled, late first", li[0].startsWith("Late Project Summit: Signing target") && li.some(l=>l.startsWith(`${fmt(at(5))} Project Lumen: Management presentation`)) && li.some(l=>l.startsWith(`${fmt(at(5))} Project Summit: Reserve review`)), li);
  ok("list: a calendar button on each key date", (await p.$$('#view ul.mlist button[data-act="ics-kd"]')).length===li.filter(l=>!/Next step|review|letter|call/i.test(l.split(": ")[1]||"")).length);
  ok("CEO: tiles and needs attention unchanged by a late key date", (await txt(p,'.tiles [data-v="attention"] b'))==="0" && (await txt(p,'.tiles [data-v="attention"] small'))==="Nothing overdue, inactive or awaiting an answer");
  ok("CEO: nothing in the deal summaries", !(await txt(p,"#ceoDeals")).match(/Exclusivity|Signing target|Management presentation/) && (await p.$$("#ceoDeals .kdtag, #ceoDeals .kdi")).length===0);
  await shot(p,"keydates-ceo-desk.png",".tl");
  await p.click('.tl .tld[data-k="signingDate"]'); await p.waitForSelector("#kdView");
  ok("CEO: the drawer lists the dates read only", (await p.$$("#kdView .kdlist li")).length===3 && (await p.$$("#drawerRoot [data-act^=kd-], #kdBox")).length===0);
  ok("CEO: no Deals tab, no All key dates button", await p.evaluate(()=>document.getElementById("tabDeals").hidden) && !(await p.$('[data-act="ics-all"]')));
  await p.evaluate(()=>{ S.drawer={kind:"deal",id:"d1",kd:{dates:{},done:[],other:[]}}; kdAct("kd-add",{dataset:{}}); icsAllKeyDates(); S.drawer=null; renderDrawer(); });
  ok("CEO: no writes", (await writes(p))===0);
  await p.close();

  // ---- 9. Example data and an empty tracker
  p=await pg({seed:[], hash:"#ceo"});
  ok("example data: key dates on the strip, one late", (await p.$$(".tl .tld.kd")).length>=4 && (await p.$$('.tl .tld.kd.tl-late[data-id="xd5"]')).length===1);
  await p.click('.tl .tld[data-id="xd1"][data-k="o-xo1"]'); await p.waitForSelector("#kdView");
  ok("example data: the drawer list", (await txt(p,"#kdView")).includes("Management presentation") && (await txt(p,"#kdView")).includes("Exclusivity ends"));
  await esc(p);
  await p.evaluate(()=>{ location.hash="#deals"; }); await p.waitForTimeout(200);
  await p.click('button[data-act="ics-all"]'); await p.waitForTimeout(100);
  ok("example data: no calendar file, says why; nothing written", (await txt(p,"#toastRoot")).includes("Example dates aren't exported") && (await writes(p))===0);
  await p.close();
  p=await pg({seed:[["bankers","b1",{name:"Jamie Example",firm:"Example Advisory LLC",relationship:"Active"}]], hash:"#deals"});
  ok("empty tracker: the table says so", (await txt(p,"#view")).includes("No deals match"));
  await p.click('button[data-act="ics-all"]'); await p.waitForTimeout(100);
  ok("empty tracker: no dates to download, says so", (await txt(p,"#toastRoot")).includes("No coming dates"));
  await p.evaluate(()=>{ location.hash="#ceo"; }); await p.waitForTimeout(200);
  ok("empty tracker: CEO view as before", (await txt(p,"#ceoDeals")).includes("No active deals") && (await txt(p,"#view")).includes("No milestones in the next 90 days."));
  await p.close();

  // ---- 10. Values that aren't what they should be, and many deals
  const many=[]; for(let i=0;i<300;i++) many.push(["deals","m"+i,{codename:"Project Summit "+i,stage:"LOI",ev:i,updatedAt:now,nextStepDate:at(i%120-10),
    otherDates:i%3===0?[{id:"q"+i,date:at(i%50),done:false,label:"Visit"}]:i%3===1?"not a list":null, datesDone:i%2?"bidDeadline":["nope"], bidDeadline:i%5===0?at(7):"not a date"}]);
  p=await pg({seed:many});
  ok("odd stored values: ignored, nothing breaks", (await p.$$("table.cards tbody tr")).length===300 && errs.length===0);
  await p.click('th button[data-k="nextdate"]'); await p.waitForTimeout(100);
  ok("many deals: sorts by next date", (await p.$$eval("table.cards tbody tr[data-id]",r=>r.slice(0,1).map(x=>x.dataset.id)))[0]==="m0");
  await edit(p,"m1");
  ok("odd stored values: the editor starts empty", (await p.$$("#kdOther .kdrow")).length===0 && (await p.inputValue("#f_bidDeadline"))==="");
  await p.evaluate(()=>window.__mock.log.length=0); await save(p);
  ok("odd stored values: not rewritten by themselves", (await writes(p))===0 && (await doc(p,"m1")).otherDates==="not a list" && (await doc(p,"m1")).datesDone==="bidDeadline");
  await p.close();

  // ---- 11. Paste a deal: the new dates can be pasted; a new deal gets no empty lists
  p=await pg();
  await p.click('button[data-act="new-deal"]'); await p.waitForSelector("#dealForm");
  await p.click("#pdOpen"); await p.fill("#pd_text","Codename: Project Tarn\nTarget: Tarrow Mutual\nExclusivity: 15 Feb 2027\nSigning date: 2027-03-01\nRegulatory approval: 3 May 2027\nExpected closing: Jun 30, 2027\nBids due: 2027-01-15");
  await p.click('button[data-act="pd-fill"]'); await p.waitForTimeout(150);
  ok("paste: the new dates filled from their labels and other wording", (await p.inputValue("#f_exclusivityDate"))==="2027-02-15" && (await p.inputValue("#f_signingDate"))==="2027-03-01" && (await p.inputValue("#f_regulatoryDate"))==="2027-05-03" && (await p.inputValue("#f_closingDate"))==="2027-06-30" && (await p.inputValue("#f_bidDeadline"))==="2027-01-15" && !(await txt(p,"#pdUnk")));
  ok("paste: the block's statuses follow", (await txt(p,"#kdSum")).startsWith("Next: Bids due"), await txt(p,"#kdSum"));
  await save(p);
  const tarn=Object.values(await p.evaluate(()=>window.__mock.store.deals)).map(r=>r.doc).find(d=>d.codename==="Project Tarn");
  ok("new deal: the dates saved, no empty lists", !!tarn && tarn.exclusivityDate==="2027-02-15" && tarn.closingDate==="2027-06-30" && !("datesDone" in tarn) && !("otherDates" in tarn), tarn);
  await esc(p); await esc(p);

  // ---- 12. Kept out of the opportunity alert, CSV and Copilot brief
  const mails=await p.evaluate(()=>{ const d=S.deals.find(x=>x.id==="d1"), plain={...d}; ["exclusivityDate","signingDate","regulatoryDate","closingDate","datesDone","otherDates"].forEach(k=>delete plain[k]);
    const b=deal=>{ const m=ALERT_MAIL.buildAlert({deal, id:"d1", siteUrl:"https://deals.example.test/", now:0, sentBy:"A", stamp:"x"}); return JSON.stringify([m.subject,m.text,m.html]); };
    return [b(d), b(plain)]; });
  ok("alert: the email is the same with or without the new dates", mails[0]===mails[1] && !/Exclusivity|Management presentation/.test(mails[0]));
  const [csvDl]=await Promise.all([p.waitForEvent("download"), p.click('button[data-act="export"]')]);
  const csv=fs.readFileSync(await csvDl.path(),"utf8");
  ok("CSV: no new dates", !/Exclusivity|Management presentation|Signing target|Closing target/i.test(csv) && csv.includes("Project Lumen"));
  const brief=await p.evaluate(()=>copilotBrief());
  ok("Copilot brief: no new dates", !/Exclusivity|Management presentation|Signing target|Closing target/i.test(brief) && brief.includes("Project Lumen"));
  await p.close();

  // ---- 13. Phone: no sideways scroll; the Next date column hides like the other optional ones
  p=await pg({vp:{width:390,height:844}});
  ok("phone: Deals table, Next date hidden", await noScroll(p) && !(await p.isVisible("table.cards tbody tr td.opt")));
  await shot(p,"keydates-deals-phone.png");
  await edit(p,"d1");
  await p.click('#kdBox [data-act="kd-add"]'); await p.fill("#kd_o_1_label","Regulator meeting with a long label");
  ok("phone: editor", await noScroll(p));
  await shot(p,"keydates-editor-phone.png","#kdBox");
  await esc(p);
  await view(p,"d2");
  ok("phone: read-only list", await noScroll(p));
  await shot(p,"keydates-view-phone.png","#kdView");
  await esc(p);
  await p.evaluate(()=>{ location.hash="#ceo"; }); await p.waitForTimeout(250);
  ok("phone: CEO view", await noScroll(p) && await p.isVisible(".tl .tld.kd"));
  await shot(p,"keydates-ceo-phone.png",".tl");
  await p.close();

  ok("nothing sent anywhere else: no function calls, no other hosts", fnCalls.length===0 && stray.length===0, {fnCalls, stray});
  ok("no page errors", errs.length===0, errs);
  console.log(`${pass} passed, ${fail} failed`); await b.close(); process.exit(fail?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
