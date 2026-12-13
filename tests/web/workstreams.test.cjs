// Diligence workstreams on a deal: the editor (Corp Dev: the standard list, add, edit, reorder, remove, late marks,
// saving only when changed), the read-only list (every login), the one line on the Deals table and the CEO view's deal
// summaries (and nowhere else on the CEO view), the change history in words, two people editing at once, old deals
// without the field, example data, an empty tracker, the board pack's deal slide, Paste a deal, what stays out of the
// CSV and the Copilot brief, desktop and phone. Every deal, company, person and figure here is made up.
const OUTDIR=require("path").join(__dirname,"../out"); require("fs").mkdirSync(OUTDIR,{recursive:true});
const { chromium } = require("playwright"); const fs=require("fs"), path=require("path");
const WEB=path.join(__dirname,"../../web"); const MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8"); const BASE="http://localhost:8123/";
const PPTX=fs.readFileSync(path.join(__dirname,"../../node_modules/pptxgenjs/dist/pptxgen.bundle.js"),"utf8");
const SHOTS=process.env.WS_SHOTS||"/tmp/claude-0/-workspace/53a3716b-de6d-55ad-8392-70c70b8d61ed/scratchpad/shots/work";
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };

const DAY=86400000, now=Date.now(), iso=ms=>{ const d=new Date(ms); return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10); };
const HOSTILE='<img src=x onerror="window.__xss=1">Tax & "Co"';
const W=(id,name,status,extra)=>({id, due:"", name, note:"", owner:"", status, ...(extra||{})});
const SUMMIT_WS=[
  W("w1","Financial and accounting","Done",{owner:"A. Chen"}),
  W("w2","Actuarial and reserves","On track",{owner:"Ann Lee", due:iso(now-3*DAY), note:"Reserve study readout slipped"}),
  W("w3","Legal","At risk",{owner:"M. Okafor", due:iso(now+10*DAY), note:"Change of control consents outstanding"}),
  W("w4","Regulatory approvals","Blocked",{note:"Waiting on the regulator's first comments"}),
  W("w5","Claims","Not started"),
  W("w6",HOSTILE,"Done",{due:iso(now-20*DAY)})];
const SEED=[
  ["deals","d1",{codename:"Project Lumen",target:"Calloway Insurance Co",stage:"LOI",ev:120,nextStep:"Bid letter",nextStepDate:iso(now+20*DAY),ceoSummary:"Specialty carrier with a clean book.",keyRisks:"Reserve adequacy.",bankerIds:[],links:[],updatedAt:now-DAY}],
  ["deals","d2",{codename:"Project Summit",target:"Tarrow Mutual",stage:"Diligence",ev:340,nextStep:"Reserve review",nextStepDate:iso(now+5*DAY),ceoSummary:"Mutual looking for a partner. Price talks under way.",keyRisks:"Regulatory timing.",bankerIds:[],links:[],workstreams:SUMMIT_WS,updatedAt:now-DAY}],
  ["deals","d3",{codename:"Project Cedar",target:"Northwind Holdings",stage:"Screening",ev:40,nextStep:"Intro call",nextStepDate:iso(now+30*DAY),updatedAt:now-DAY}],
  ["bankers","b1",{name:"Jamie Example",firm:"Example Advisory LLC",relationship:"Active"}]];
const ALLSTD=["Financial and accounting","Actuarial and reserves","Underwriting and pricing","Claims","Reinsurance","Investments","Legal","Tax","Regulatory approvals","Technology and data","People and culture"];

(async()=>{
  fs.mkdirSync(SHOTS,{recursive:true});
  const b=await chromium.launch(); const errs=[], stray=[], fnCalls=[];
  async function pg(opts={}){
    const ctx=await b.newContext({viewport:opts.vp||{width:1440,height:900}, acceptDownloads:true});
    const p=await ctx.newPage(); p.on("pageerror",e=>errs.push(String(e)));
    p.libs=0;
    await ctx.route("**/*",r=>{ const u=r.request().url();
      if(u.includes("/functions/v1/")){ fnCalls.push(u+" "+(r.request().postData()||"")); return r.fulfill({status:404,contentType:"application/json",body:'{"code":"NOT_FOUND"}'}); }
      if(u==="https://cdn.jsdelivr.net/npm/pptxgenjs@4.0.1/dist/pptxgen.bundle.js"){ p.libs++; return r.fulfill({contentType:"application/javascript",body:PPTX}); }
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
  const edit=async(p,id)=>{ await p.evaluate(i=>goRecord("deal",i,"edit"),id); await p.waitForSelector("#dealForm"); await p.waitForTimeout(120); };
  const save=async p=>{ await p.click('.drawer-f button[data-act="save-deal"]'); await p.waitForTimeout(300); };
  const rowNames=p=>p.$$eval("#wsBox [data-wf=name]",x=>x.map(e=>e.value));
  const row=async(p,name)=>(await rowNames(p)).indexOf(name);

  // ---- 1. Deals table: one line for a deal with workstreams, nothing for the others
  let p=await pg();
  const line2=await txt(p,'tr[data-id="d2"] .wsline');
  ok("deals table: the line for a deal with workstreams", line2==="Diligence 2 of 6 done, 1 at risk, 1 blocked", line2);
  ok("deals table: nothing new for deals without workstreams", !(await p.$('tr[data-id="d1"] .wsline')) && !(await p.$('tr[data-id="d3"] .wsline')));
  ok("deals table: the at-risk part is marked, in words", (await txt(p,'tr[data-id="d2"] .wsline .wswarn'))===", 1 at risk, 1 blocked");
  ok("deals table: a late workstream doesn't make the deal overdue", !(await p.$('tr[data-id="d2"].late')) && !(await p.$('.fchip[data-v="overdue"]')));
  await shot(p,"workstreams-deals-desk.png");

  // ---- 2. CEO view as seen by Corp Dev: the line in the deal summaries only
  await p.evaluate(()=>{ location.hash="#ceo"; }); await p.waitForTimeout(300);
  ok("CEO view: the line on the deal summary", (await txt(p,'#ceoDeals tr[data-id="d2"] .wsline'))==="Diligence 2 of 6 done, 1 at risk, 1 blocked");
  ok("CEO view: nothing for deals without workstreams", !(await p.$('#ceoDeals tr[data-id="d1"] .wsline')));
  ok("CEO view: not in the tiles, the stage table or the 90-day strip", (await p.$$(".tiles .wsline, .pipe .wsline, .tl .wsline, .mlist .wsline")).length===0
    && !(await txt(p,".tiles")).includes(" done") && !(await txt(p,".mlist")).includes("of 6 done"));
  ok("CEO view: a late workstream doesn't count as needing attention", (await txt(p,'.tiles [data-v="attention"] b'))==="0", await txt(p,'.tiles [data-v="attention"]'));

  // ---- 3. Read-only view (Corp Dev view mode): the list, late marks, escaping
  await p.evaluate(()=>goRecord("deal","d2","view")); await p.waitForSelector("#wsView");
  const items=await p.$$eval("#wsView .wslist li",x=>x.map(e=>e.innerText.replace(/\s+/g," ").trim()));
  ok("view: every workstream in order, with status in words", items.length===6 && items[0].startsWith("Financial and accounting Done") && items[2].startsWith("Legal At risk") && items[3].startsWith("Regulatory approvals Blocked") && items[4].startsWith("Claims Not started"), items);
  ok("view: summary line", (await txt(p,"#wsView .wssum"))==="2 of 6 done, 1 at risk, 1 blocked; 1 late", await txt(p,"#wsView .wssum"));
  ok("view: not done and past due is marked late; done is not", /late/i.test(items[1]) && !/late/i.test(items[5]) && !/late/i.test(items[2]), items);
  ok("view: owner, due and note shown", items[2].includes("M. Okafor") && items[2].includes("Due ") && items[2].includes("Change of control consents outstanding") && items[4].includes("No owner"));
  ok("view: hostile text shown as text", items[5].includes('<img src=x onerror="window.__xss=1">Tax & "Co"') && (await p.$$("#wsView img")).length===0 && (await p.evaluate(()=>window.__xss))===undefined);
  ok("view: no inputs or edit buttons", (await p.$$("#wsView input, #wsView select, #wsView button")).length===0);
  await shot(p,"workstreams-view-desk.png","#wsView");
  await p.keyboard.press("Escape"); await p.waitForTimeout(150);
  await p.evaluate(()=>goRecord("deal","d1","view")); await p.waitForTimeout(200);
  ok("view: a deal without workstreams shows no Diligence section", !(await p.$("#wsView")) && !(await txt(p,"#drawerRoot")).includes("Diligence"));
  await p.keyboard.press("Escape"); await p.waitForTimeout(150);

  // ---- 4. Editor on an old deal without the field: one line, nothing saved by itself
  await p.evaluate(()=>{ location.hash="#deals"; }); await p.waitForTimeout(200);
  await edit(p,"d1");
  ok("editor, no workstreams: one line with the two buttons", (await p.innerText("#wsBox .wsnone")).replace(/\s+/g," ").trim()==="No workstreams yet. Add the standard workstreams Add a workstream" && (await p.$$("#wsBox .wsrow")).length===0);
  await p.evaluate(()=>window.__mock.log.length=0);
  await save(p);
  ok("old deal: saving with no change writes nothing", (await writes(p))===0 && !("workstreams" in (await doc(p,"d1"))));
  await edit(p,"d1");
  await p.fill("#f_nextStep","Bid letter, revised");
  await save(p);
  ok("old deal: saving another field doesn't add workstreams", (await doc(p,"d1")).nextStep==="Bid letter, revised" && !("workstreams" in (await doc(p,"d1"))));

  // ---- 5. The standard list, editing, reorder, remove
  await edit(p,"d1");
  await p.click('#wsBox [data-act="ws-std"]'); await p.waitForTimeout(100);
  ok("standard list: the 11 workstreams in order", JSON.stringify(await rowNames(p))===JSON.stringify(ALLSTD), await rowNames(p));
  ok("standard list: all Not started, no owner, no date", (await p.$$eval("#wsBox [data-wf=status]",x=>x.every(e=>e.value==="Not started"))) && (await p.$$eval("#wsBox [data-wf=owner],#wsBox [data-wf=due]",x=>x.every(e=>e.value===""))));
  ok("standard list: focus on the first name", await p.evaluate(()=>document.activeElement.id==="ws_0_name"));
  ok("standard list: not saved until Save", !("workstreams" in (await doc(p,"d1"))));
  ok("editor: summary line, live", (await txt(p,"#wsSum"))==="0 of 11 done" && (await p.getAttribute("#wsSum","aria-live"))==="polite");
  ok("editor: owner offers the team's names", (await p.getAttribute("#ws_0_owner","list"))==="wsOwners" && (await p.$$eval("#wsOwners option",x=>x.map(o=>o.value))).includes("Corp Dev 1"));
  ok("editor: labels on every input", await p.evaluate(()=>[...document.querySelectorAll("#wsBox input,#wsBox select")].every(e=>e.closest("label"))));
  ok("editor: compact, the eleven fit in about two drawer heights", await p.evaluate(()=>{ const b=document.getElementById("wsBox").getBoundingClientRect().height, d=document.querySelector("#drawerRoot .drawer-b").clientHeight; return b<=2*d; }),
    await p.evaluate(()=>[document.getElementById("wsBox").getBoundingClientRect().height, document.querySelector("#drawerRoot .drawer-b").clientHeight]));
  ok("editor: column labels once, every input still labelled", (await p.$$("#wsBox .wshead")).length===1 && await p.evaluate(()=>[...document.querySelectorAll("#wsBox input,#wsBox select")].every(e=>{ const l=e.closest("label"); return l && l.querySelector(".wsl") && l.querySelector(".wsl").textContent.trim(); })));
  ok("editor: small buttons with full names", (await p.getAttribute('#wsBox [data-act="ws-up"][data-i="1"]',"title"))==="Move Actuarial and reserves up" && (await p.getAttribute('#wsBox [data-act="ws-down"][data-i="1"]',"aria-label"))==="Move Actuarial and reserves down");
  await p.selectOption('#ws_1_status',"At risk"); await p.selectOption('#ws_4_status',"Blocked"); await p.selectOption('#ws_0_status',"Done");
  await p.fill('#ws_2_due',iso(now-4*DAY)); await p.dispatchEvent('#ws_2_due',"change"); await p.fill('#ws_4_note',"Treaty wording not agreed"); await p.waitForTimeout(80);
  ok("editor: at-risk, blocked and late rows marked", await p.evaluate(()=>{ const r=[...document.querySelectorAll("#wsBox .wsrow")]; return r[1].classList.contains("ws-risk") && r[4].classList.contains("ws-block") && r[2].classList.contains("ws-late") && r[0].classList.contains("ws-done"); }));
  await shot(p,"workstreams-editor-standard-desk.png","#wsBox");
  for(const i of [0,1,4]) await p.selectOption(`#ws_${i}_status`,"Not started");
  await p.fill('#ws_2_due',""); await p.dispatchEvent('#ws_2_due',"change"); await p.fill('#ws_4_note',"");
  const iLegal=await row(p,"Legal");
  await p.selectOption(`#ws_${iLegal}_status`,"At risk");
  await p.fill(`#ws_${iLegal}_owner`,"Ann Lee");
  await p.fill(`#ws_${iLegal}_due`,iso(now-2*DAY)); await p.dispatchEvent(`#ws_${iLegal}_due`,"change"); await p.waitForTimeout(80);
  ok("editor: late mark appears for a past due date", await p.isVisible(`#ws_${iLegal}_late`) && (await txt(p,`#ws_${iLegal}_late`))==="Late");
  ok("editor: summary follows the status", (await txt(p,"#wsSum"))==="0 of 11 done, 1 at risk; 1 late", await txt(p,"#wsSum"));
  await p.selectOption(`#ws_${iLegal}_status`,"Done"); await p.waitForTimeout(60);
  ok("editor: done is never late", !(await p.isVisible(`#ws_${iLegal}_late`)));
  await p.selectOption(`#ws_${iLegal}_status`,"At risk");
  const iTax=await row(p,"Tax");
  await p.click(`#wsBox [data-act="ws-up"][data-i="${iTax}"]`); await p.waitForTimeout(60);
  ok("move up: Tax goes above Legal, focus stays on the moved row", (await row(p,"Tax"))===iTax-1 && (await row(p,"Legal"))===iTax && await p.evaluate(i=>document.activeElement.dataset.act==="ws-up" && document.activeElement.dataset.i===String(i), iTax-1));
  ok("move up: Legal's edits went with it", (await p.inputValue(`#ws_${iTax}_owner`))==="Ann Lee" && (await p.inputValue(`#ws_${iTax}_status`))==="At risk");
  await p.click(`#wsBox [data-act="ws-down"][data-i="${iTax-1}"]`); await p.waitForTimeout(60);
  ok("move down: back again", (await row(p,"Tax"))===iTax);
  ok("first row can't move up, last can't move down", await p.isDisabled('#wsBox [data-act="ws-up"][data-i="0"]') && await p.isDisabled('#wsBox [data-act="ws-down"][data-i="10"]'));
  ok("buttons say which workstream", (await p.getAttribute('#wsBox [data-act="ws-rm"][data-i="10"]',"aria-label"))==="Remove People and culture");
  await p.click('#wsBox [data-act="ws-rm"][data-i="10"]'); await p.waitForTimeout(60);
  ok("remove: People and culture gone", (await rowNames(p)).length===10 && !(await rowNames(p)).includes("People and culture"));
  await p.click('#wsBox .wsnone [data-act="ws-add"]'); await p.waitForTimeout(60);
  ok("add: a blank row at the end, focused", (await rowNames(p)).length===11 && await p.evaluate(()=>document.activeElement.id==="ws_10_name"));
  await p.fill("#ws_10_note","Data room access pending");
  await save(p);
  ok("a row with a note but no name: not saved, says why", (await txt(p,"#toastRoot")).includes("Give each diligence workstream a name") && !("workstreams" in (await doc(p,"d1"))));
  await p.fill("#ws_10_name","Pensions and benefits");
  await p.click('.drawer-f button[data-act="del-deal"]'); await p.click('.drawer-f button[data-act="del-deal-no"]'); await p.waitForTimeout(100);
  ok("redrawn drawer (delete, then keep): typed workstreams kept", (await p.inputValue("#ws_10_name"))==="Pensions and benefits" && (await p.inputValue("#ws_10_note"))==="Data room access pending" && (await rowNames(p)).length===11);
  await p.click('#wsBox .wsnone [data-act="ws-add"]'); await p.waitForTimeout(60);   // left blank: dropped
  await shot(p,"workstreams-editor-desk.png","#wsBox");
  await save(p);
  let d1=await doc(p,"d1");
  ok("saved: one field, blank row left out", Array.isArray(d1.workstreams) && d1.workstreams.length===11, d1.workstreams&&d1.workstreams.length);
  ok("saved: names, order and values", d1.workstreams.map(w=>w.name).join("|")===[...ALLSTD.slice(0,10),"Pensions and benefits"].join("|")
    && JSON.stringify(Object.keys(d1.workstreams[0]))==='["id","due","name","note","owner","status"]'
    && d1.workstreams[6].status==="At risk" && d1.workstreams[6].owner==="Ann Lee" && d1.workstreams[6].due===iso(now-2*DAY) && d1.workstreams[10].note==="Data room access pending", d1.workstreams);
  ok("saved: the line on the Deals table", (await txt(p,'tr[data-id="d1"] .wsline'))==="Diligence 0 of 11 done, 1 at risk");
  ok("saved: the deal's next step is untouched", d1.nextStepDate===iso(now+20*DAY) && !(await p.$('tr[data-id="d1"].late')));

  // ---- 6. History in words
  await edit(p,"d1");
  await p.selectOption('#ws_6_status',"Done"); await p.selectOption('#ws_7_status',"Blocked");
  await p.click('#wsBox [data-act="ws-rm"][data-i="9"]');
  await save(p);
  await edit(p,"d1"); await p.waitForTimeout(200);
  const hist=await p.$$eval("#histList li",x=>x.map(e=>e.textContent.replace(/\s+/g," ").trim()));
  ok("history: the latest change in plain words", hist[0].includes("Diligence: Legal now Done; Tax now Blocked; Technology and data removed"), hist[0]);
  ok("history: the standard list as a count, not a blob", hist.some(h=>h.includes("Diligence: 11 workstreams added")) && !hist.some(h=>/\[object|\{"|"id"/.test(h)), hist);
  ok("history: the other edit as before", hist.some(h=>h.includes("Next step: Bid letter → Bid letter, revised")), hist);
  await p.keyboard.press("Escape"); await p.waitForTimeout(150);

  // ---- 7. Two people at once
  // (a) they change another field, I change the list: both kept, no panel
  await edit(p,"d2");
  await p.evaluate(()=>window.__mock.otherSave("deals","d2",{nextStep:"Reserve review, moved"},{notify:false}));
  await p.selectOption('#ws_4_status',"On track");
  await save(p);
  let d2=await doc(p,"d2");
  ok("concurrent, different fields: both kept", d2.nextStep==="Reserve review, moved" && d2.workstreams[4].status==="On track" && !(await p.$("#drAlert .conflict")));
  // (b) both change the list: the conflict panel, in words
  await edit(p,"d2");
  await p.evaluate(()=>{ const d=window.__mock.doc("deals","d2"); d.workstreams[2].status="Done"; window.__mock.otherSave("deals","d2",{workstreams:d.workstreams},{notify:false}); });
  await p.selectOption('#ws_3_status',"On track");
  await save(p);
  const cf=await txt(p,"#drAlert .cf");
  ok("concurrent, same list: the conflict panel names the field and both changes", cf.includes("Corp Dev 1 changed the Diligence workstreams while you were editing: Legal now Done. Your changes: Regulatory approvals now On track.") && cf.includes("saved as a whole"), cf);
  ok("concurrent: nothing saved until a choice", (await doc(p,"d2")).workstreams[3].status==="Blocked");
  await shot(p,"workstreams-conflict-desk.png","#drAlert");
  await p.click('#drAlert button[data-act="cf-pick"][data-c="theirs"]');
  await p.click('#drAlert button[data-act="save-deal"]'); await p.waitForTimeout(300);
  d2=await doc(p,"d2");
  ok("keep theirs: their list stays, mine is dropped", d2.workstreams[2].status==="Done" && d2.workstreams[3].status==="Blocked" && !(await p.$("#dealForm")), d2.workstreams.map(w=>w.status));
  // (c) use mine
  await edit(p,"d2");
  await p.evaluate(()=>{ const d=window.__mock.doc("deals","d2"); d.workstreams[4].owner="Their owner"; window.__mock.otherSave("deals","d2",{workstreams:d.workstreams},{notify:false}); });
  await p.fill('#ws_4_owner',"My owner");
  await save(p);
  ok("use mine: panel shown", (await txt(p,"#drAlert .cf")).includes("Claims owner Their owner") && (await txt(p,"#drAlert .cf")).includes("Your changes: Claims owner My owner"));
  await p.click('#drAlert button[data-act="cf-pick"][data-c="mine"]');
  await p.click('#drAlert button[data-act="save-deal"]'); await p.waitForTimeout(300);
  ok("use mine: my list saved", (await doc(p,"d2")).workstreams[4].owner==="My owner");
  await p.close();

  // ---- 8. CEO: sees the line and the list, can't change anything
  p=await pg({ceo:true});
  await p.evaluate(()=>window.__mock.log.length=0);
  ok("CEO: the line on the deal summary", (await txt(p,'#ceoDeals tr[data-id="d2"] .wsline'))==="Diligence 2 of 6 done, 1 at risk, 1 blocked");
  ok("CEO: no Deals tab", await p.evaluate(()=>document.getElementById("tabDeals").hidden));
  await p.click('#ceoDeals tr[data-id="d2"]'); await p.waitForSelector("#wsView");
  ok("CEO: the list read only", (await p.$$("#wsView .wslist li")).length===6 && (await p.$$("#drawerRoot input[data-wf], #drawerRoot [data-act^=ws-]")).length===0 && !(await p.$("#wsBox")));
  await p.evaluate(()=>{ S.drawer={kind:"deal",id:"d2",ws:[]}; wsAct("ws-std",{dataset:{}}); S.drawer=null; renderDrawer(); });
  ok("CEO: no writes", (await writes(p))===0);
  await shot(p,"workstreams-ceo-desk.png","#ceoDeals");
  await p.close();

  // ---- 9. Example data and an empty tracker
  p=await pg({seed:[], hash:"#ceo"});
  ok("example data: the example deal shows its line", (await txt(p,'#ceoDeals tr[data-id="xd1"] .wsline'))==="Diligence 3 of 11 done, 1 at risk", await txt(p,'#ceoDeals tr[data-id="xd1"] .wsline'));
  ok("example data: other example deals show nothing", (await p.$$("#ceoDeals .wsline")).length===1);
  await p.click('#ceoDeals tr[data-id="xd1"]'); await p.waitForSelector("#wsView");
  ok("example data: the read-only list, with a late mark", (await p.$$("#wsView .wslist li")).length===11 && (await txt(p,"#wsView")).includes("Late"));
  ok("example data: nothing written", (await writes(p))===0);
  await p.close();
  p=await pg({seed:[["bankers","b1",{name:"Jamie Example",firm:"Example Advisory LLC",relationship:"Active"}]], hash:"#deals"});
  ok("empty tracker: no lines, no errors", (await p.$$(".wsline")).length===0 && (await txt(p,"#view")).includes("No deals match"));
  await p.evaluate(()=>{ location.hash="#ceo"; }); await p.waitForTimeout(200);
  ok("empty tracker: CEO view as before", (await p.$$(".wsline")).length===0 && (await txt(p,"#ceoDeals")).includes("No active deals"));
  await p.close();

  // ---- 10. Lists that aren't lists, and many deals
  const many=[]; for(let i=0;i<300;i++) many.push(["deals","m"+i,{codename:"Project Harbor "+i,stage:"LOI",ev:i,updatedAt:now,workstreams:i%3===0?[W("a"+i,"Legal",i%2?"Done":"At risk")]:i%3===1?"not a list":null}]);
  p=await pg({seed:many});
  ok("odd stored values: ignored, nothing breaks", (await p.$$('tr .wsline')).length===100 && (await txt(p,'tr[data-id="m0"] .wsline'))==="Diligence 0 of 1 done, 1 at risk" && !(await p.$('tr[data-id="m1"] .wsline')));
  await edit(p,"m1");
  ok("odd stored value: the editor starts empty", !!(await p.$('#wsBox [data-act="ws-std"]')));
  await p.evaluate(()=>window.__mock.log.length=0); await save(p);
  ok("odd stored value: not rewritten by itself", (await writes(p))===0 && (await doc(p,"m1")).workstreams==="not a list");
  await p.close();

  // ---- 11. Paste a deal: no Diligence section on the new deal form; a pasted Diligence row is left unrecognised
  p=await pg();
  await p.click('button[data-act="new-deal"]'); await p.waitForSelector("#dealForm");
  ok("new deal form: no Diligence section", !(await p.$("#wsBox")));
  await p.click("#pdOpen"); await p.fill("#pd_text","Codename: Project Tarn\nTarget: Tarrow Mutual\nDiligence: Legal at risk, Tax not started");
  await p.click('button[data-act="pd-fill"]'); await p.waitForTimeout(150);
  ok("paste: the Diligence row is listed as not recognised", (await txt(p,"#pdUnk")).includes("Diligence: Legal at risk, Tax not started") && (await p.inputValue("#f_codename"))==="Project Tarn" && !(await p.inputValue("#f_keyRisks")), await txt(p,"#pdUnk"));
  await save(p);
  const tarn=Object.values(await p.evaluate(()=>window.__mock.store.deals)).map(r=>r.doc).find(d=>d.codename==="Project Tarn");
  ok("new deal: saved without a workstreams field", !!tarn && !("workstreams" in tarn), tarn);
  await p.keyboard.press("Escape"); await p.waitForTimeout(100);

  // ---- 12. Kept out of the CSV export, the Copilot brief and the pipeline slide
  const [csvDl]=await Promise.all([p.waitForEvent("download"), p.click('button[data-act="export"]')]);
  const csv=fs.readFileSync(await csvDl.path(),"utf8");
  ok("CSV: no workstreams", !/Change of control|Actuarial and reserves|At risk|workstream/i.test(csv) && csv.includes("Project Summit"));
  const brief=await p.evaluate(()=>copilotBrief());
  ok("Copilot brief: no workstreams", !/Change of control|Actuarial and reserves|At risk|Diligence \d/i.test(brief) && brief.includes("Project Summit"));
  await p.evaluate(()=>{ location.hash="#ceo"; setCeoMode("slide"); render(); }); await p.waitForTimeout(200);
  ok("pipeline slide: no workstreams", (await p.$$(".wsline")).length===0 && !(await txt(p,"#view")).includes("done,"));
  await p.evaluate(()=>{ setCeoMode("dash"); render(); });

  // ---- 13. Board pack: a small table on the deal's slide, or one line when it wouldn't fit
  await p.evaluate(()=>{ const big=Array.from({length:14},(_,i)=>({id:"z"+i,due:"",name:"Workstream "+(i+1),note:"",owner:"",status:i<5?"Done":i===5?"Blocked":"Not started"})); window.__mock.otherSave("deals","d1",{workstreams:big}); });
  await p.waitForTimeout(300);
  const [dl]=await Promise.all([p.waitForEvent("download",{timeout:30000}), p.click('button[data-act="board-pack"]')]);
  const file=path.join(OUTDIR,"pack-workstreams.pptx"); await dl.saveAs(file);
  const slides=require("child_process").execSync(`cd ${OUTDIR} && rm -rf pkws && mkdir pkws && cd pkws && unzip -q ../pack-workstreams.pptx && for f in $(grep -l "Key metrics" ppt/slides/*.xml); do grep -h -o "<a:t>[^<]*</a:t>" $f | sed 's/<[^>]*>//g' | tr '\\n' '|'; echo; done`).toString().trim().split("\n");
  const sl=n=>slides.find(s=>s.includes(n))||"";
  const sSummit=sl("Project Summit"), sLumen=sl("Project Lumen");
  ok("board pack: two deal slides", slides.length===2, slides.length);
  ok("board pack: a status table on the deal's slide", sSummit.includes("|Diligence: 2 of 6 done, 1 at risk, 1 blocked|Workstream|Owner|Status|Workstream|Owner|Status|Financial and accounting|A. Chen|Done|Regulatory approvals|n/d|Blocked|")
    && sSummit.includes("Actuarial and reserves|Ann Lee|On track (late)") && sSummit.includes("Claims|n/d|Not started") && sSummit.includes("Key risks and open diligence|Regulatory timing.|"), sSummit);
  ok("board pack: too many to fit, one line instead", sLumen.includes("Diligence: |5 of 14 done, 1 blocked") && !sLumen.includes("|Workstream|Owner|"), sLumen);
  await p.evaluate(()=>window.__mock.otherSave("deals","d1",{workstreams:[]})); await p.waitForTimeout(300);
  const [dl2]=await Promise.all([p.waitForEvent("download",{timeout:30000}), p.click('button[data-act="board-pack"]')]);
  await dl2.saveAs(path.join(OUTDIR,"pack-workstreams2.pptx"));
  const plain=require("child_process").execSync(`cd ${OUTDIR} && rm -rf pkws2 && mkdir pkws2 && cd pkws2 && unzip -q ../pack-workstreams2.pptx && grep -l "Project Lumen" $(grep -l "Key metrics" ppt/slides/*.xml) | xargs grep -h -o "<a:t>[^<]*</a:t>" | sed 's/<[^>]*>//g' | tr '\\n' '|'`).toString();
  ok("board pack: a deal without workstreams keeps its slide as before", !plain.includes("Diligence:") && plain.includes("Key risks and open diligence|Reserve adequacy.|"), plain);
  ok("board pack: not on the summary or other slides", require("child_process").execSync(`cd ${OUTDIR}/pkws && grep -L "Key metrics" ppt/slides/slide*.xml | xargs grep -l "Actuarial and reserves" || true`).toString().trim()==="");
  await p.close();

  // ---- 14. Phone: no sideways scroll
  p=await pg({vp:{width:390,height:844}});
  ok("phone: Deals table", await noScroll(p) && await p.isVisible('tr[data-id="d2"] .wsline'));
  await shot(p,"workstreams-deals-phone.png",'tr[data-id="d2"]');
  await edit(p,"d1");
  await p.click('#wsBox [data-act="ws-std"]'); await p.waitForTimeout(100);
  await p.selectOption('#ws_2_status',"Blocked"); await p.fill('#ws_2_note',"Rate filing questions from the regulator, with a long note to check wrapping on a phone");
  ok("phone: editor with the standard list", await noScroll(p));
  await shot(p,"workstreams-editor-phone.png","#wsBox");
  await p.keyboard.press("Escape"); await p.waitForTimeout(150);
  await p.evaluate(()=>goRecord("deal","d2","view")); await p.waitForSelector("#wsView");
  ok("phone: read-only list", await noScroll(p));
  await shot(p,"workstreams-view-phone.png","#wsView");
  await p.keyboard.press("Escape"); await p.waitForTimeout(150);
  await p.evaluate(()=>{ location.hash="#ceo"; S.ceoFold.deals=true; render(); }); await p.waitForTimeout(200);
  ok("phone: CEO view", await noScroll(p) && await p.isVisible('#ceoDeals tr[data-id="d2"] .wsline'));
  await shot(p,"workstreams-ceo-phone.png","#ceoDeals");
  await p.close();

  ok("nothing sent anywhere else: no function calls, no other hosts", fnCalls.length===0 && stray.length===0, {fnCalls, stray});
  ok("no page errors", errs.length===0, errs);
  console.log(`${pass} passed, ${fail} failed`); await b.close(); process.exit(fail?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
