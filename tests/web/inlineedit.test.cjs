// Inline editing on the Deals table (Corp Dev, wider than a phone): Stage (Dead asks why), Priority, EV, Next step and
// its date, and a dropped deal's Reason, each saved through the deal editor's own path (compare-and-set, updated_by,
// history, the activity rule) and compared with the same change made in the editor. Escape cancels, a bad EV or date
// is refused, someone else's change is never overwritten, the keyboard works throughout, hostile stored text stays
// text, the CEO and view-only logins see no change, and on a phone a tap opens the editor as before. Every deal here
// is made up.
const OUTDIR=require("path").join(__dirname,"../out"); require("fs").mkdirSync(OUTDIR,{recursive:true});
const { chromium } = require("playwright"); const fs=require("fs"), path=require("path");
const WEB=path.join(__dirname,"../../web"); const MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8"); const BASE="http://localhost:8123/";
const MOCK_CEO=MOCK.replace('display_name:"Corp Dev 2", role:"corpdev"','display_name:"Chief Exec", role:"ceo"');
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };
const NOW=Date.parse("2026-12-11T15:00:00Z"), DAY=86400e3, TODAY="2026-12-11";
const base={type:"Acquisition",priority:"High",origin:"Proprietary",bankerIds:[],links:[],createdAt:NOW-90*DAY,createdBy:"u2",updatedBy:"u2",updatedByName:"Corp Dev 1"};
const HOSTILE="<img src=x onerror=\"window.__pwn=1\">";
const SEED=[
  ["deals","a1",{...base,codename:"Project Alder",target:"Alder Example Co",stage:"Screening",ev:40,nextStep:"Intro call",nextStepDate:"2026-12-20",stageSince:NOW-12*DAY,updatedAt:NOW-20*DAY}],
  ["deals","a2",{...base,codename:"Project Birch",target:"Birch Example Co",stage:"LOI",ev:120,priority:"Medium",nextStep:"LOI comments",nextStepDate:"2026-12-18",stageSince:NOW-30*DAY,updatedAt:NOW-35*DAY,activityAt:NOW-40*DAY}],
  ["deals","a3",{...base,codename:"Project Cedar",target:"Cedar Example Co",stage:"Diligence",ev:200,nextStep:"Reserve review",stageSince:NOW-50*DAY,updatedAt:NOW-45*DAY}],
  ["deals","a4",{...base,codename:"Project Damson",target:"Damson Example Co",stage:"NDA signed",ev:"",nextStep:HOSTILE,stageSince:NOW-5*DAY,updatedAt:NOW-6*DAY}],
  ["deals","d1",{...base,codename:"Project Elm",target:"Elm Example Co",stage:"Dead",deadReason:"Price / valuation",outcomeNote:"Seller wanted more.",outcomeDate:"2026-10-01",stageSince:NOW-70*DAY,updatedAt:NOW-70*DAY}],
  ["deals","d2",{...base,codename:"Project Fir",target:"Fir Example Co",stage:"Dead",outcomeNote:HOSTILE,stageSince:NOW-80*DAY,updatedAt:NOW-80*DAY}],
  // twins: the same change inline on one and in the editor on the other must store the same thing
  ["deals","t1",{...base,codename:"Twin One",target:"Twin Co",stage:"Diligence",ev:10,nextStep:"Same",stageSince:NOW-8*DAY,updatedAt:NOW-8*DAY,activityAt:NOW-9*DAY}],
  ["deals","t2",{...base,codename:"Twin Two",target:"Twin Co",stage:"Diligence",ev:10,nextStep:"Same",stageSince:NOW-8*DAY,updatedAt:NOW-8*DAY,activityAt:NOW-9*DAY}],
  ["deals","h1",{...base,codename:"Project \"Quote\" <b>Bold</b>",target:"Hostile Example Co",stage:"Screening",priority:HOSTILE,ev:5,stageSince:NOW-3*DAY,updatedAt:NOW-3*DAY}],
];
(async()=>{
  const b=await chromium.launch(); const errs=[];
  async function pg(opts={}){
    const ctx=await b.newContext({viewport:opts.vp||{width:1440,height:1000}, timezoneId:"Europe/London", hasTouch:!!opts.touch, isMobile:!!opts.touch});
    const p=await ctx.newPage(); p.on("pageerror",e=>errs.push(String(e)));
    await p.clock.setFixedTime(new Date(NOW));
    await ctx.route("**/*",r=>{ const u=r.request().url();
      if(u.includes("/functions/v1/")) return r.fulfill({status:404,contentType:"application/json",body:'{"code":"NOT_FOUND"}'});
      if(/supabase\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:opts.ceo?MOCK_CEO:MOCK});
      if(/config\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:'window.DEALDESK_CONFIG={supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k"};'});
      if(u.startsWith(BASE)) return r.fulfill({contentType:"text/html",body:fs.readFileSync(WEB+"/index.html","utf8")});
      return r.fulfill({status:404,body:""}); });
    await p.addInitScript(s=>{ window.__seed=s; },opts.seed||SEED);
    await p.goto(BASE+(opts.hash||"#deals")); await p.waitForTimeout(500);
    if(opts.filter){ await p.click(`[data-act="dfilter"][data-v="${opts.filter}"]`); await p.waitForTimeout(100); }
    return p; }
  const doc=(p,id)=>p.evaluate(i=>window.__mock.doc("deals",i),id);
  const row=(p,id)=>p.evaluate(i=>window.__mock.row("deals",i),id);
  const writes=p=>p.evaluate(()=>window.__mock.log.filter(l=>["insert","update","upsert","delete"].includes(l.op)).length);
  const hist=(p,id)=>p.evaluate(i=>Object.values(window.__mock.store.history).filter(h=>h.tbl==="deals"&&h.record_id===i&&h.op==="update"),id);
  const cellSel=(id,f)=>`#view td.ie[data-id="${id}"][data-v="${f}"]`;
  const open=async(p,id,f)=>{ await p.click(cellSel(id,f)); await p.waitForSelector("#view td.ieon"); };
  const save=async p=>{ await p.click('#view td.ieon [data-act="ie-save"]'); await p.waitForTimeout(250); };
  const errText=p=>p.textContent("#view td.ieon .ieerr").then(t=>t.trim()).catch(()=>"");
  const active=p=>p.evaluate(()=>{ const a=document.activeElement; return a ? [a.tagName, a.dataset.id||"", a.dataset.v||"", a.dataset.ief||""].join("|") : ""; });
  const settle=async p=>{ let last="", same=0;
    for(let i=0;i<100;i++){ const s=await p.evaluate(()=>["deals","bankers","notes"].map(t=>S.sync[t].seq+":"+S.sync[t].busy).join(","));
      if(s===last){ if(++same>=5) return; } else { same=0; last=s; } await p.waitForTimeout(100); } };
  const toastT=p=>p.innerText("#toastRoot").then(t=>t.replace(/\s+/g," ").trim()).catch(()=>"");

  let p=await pg();
  // ---- 1. Which cells are editable, and how they say so
  const eds=await p.$$eval('#view tr[data-id="a1"] td.ie',t=>t.map(x=>x.dataset.v));
  ok("editable cells: Stage, Priority, EV, Next step", JSON.stringify(eds)===JSON.stringify(["stage","priority","ev","next"]), eds);
  ok("each editable cell: focusable, Click to edit, a label naming field and deal", await p.$$eval('#view tr[data-id="a1"] td.ie',t=>t.every(x=>x.tabIndex===0 && x.title==="Click to edit")) &&
    (await p.getAttribute(cellSel("a1","stage"),"aria-label"))==="Stage for Project Alder: Screening. Press Enter to edit" &&
    (await p.getAttribute(cellSel("a1","next"),"aria-label"))==="Next step for Project Alder: Intro call, 20 Dec. Press Enter to edit", await p.getAttribute(cellSel("a1","next"),"aria-label"));
  ok("the Deal, Bankers and Updated cells are not editable; the row still opens the editor; Edit is kept", await p.$eval('#view tr[data-id="a1"]',r=>r.dataset.act==="edit-deal" && !r.cells[0].classList.contains("ie")) && !!(await p.$('#view tr[data-id="a1"] button[data-act="edit-deal"]')));
  await p.hover(cellSel("a1","priority")); await p.waitForTimeout(100);
  ok("hover: a frame and the pencil", await p.$eval(cellSel("a1","priority"),t=>getComputedStyle(t).boxShadow!=="none" && getComputedStyle(t,"::after").opacity!=="0" && getComputedStyle(t,"::after").content.includes("✎")));
  await p.focus(cellSel("a1","ev"));
  ok("keyboard focus: a visible ring", await p.$eval(cellSel("a1","ev"),t=>getComputedStyle(t).outlineStyle==="solid"));
  await p.screenshot({path:path.join(OUTDIR,"inlineedit-hover.png")});

  // ---- 2. Priority (mouse): saved through the editor's path
  await p.evaluate(()=>window.__mock.log.length=0);
  await open(p,"a1","priority");
  ok("priority: a select with Not set and the list, focused, labelled", (await p.$$eval("#view td.ieon select option",o=>o.map(x=>x.value))).join(",")===",High,Medium,Low" && (await active(p))==="SELECT|||priority" && (await p.getAttribute("#view td.ieon select","aria-label"))==="Priority for Project Alder");
  ok("clicking inside the open cell doesn't open the editor", await (async()=>{ await p.click("#view td.ieon .ief",{position:{x:3,y:3}}).catch(()=>{}); await p.waitForTimeout(100); return !(await p.evaluate(()=>S.drawer)); })());
  await p.selectOption("#view td.ieon select","Low"); await save(p);
  let d=await doc(p,"a1"), r=await row(p,"a1");
  ok("priority saved, stamped with who and when", d.priority==="Low" && d.updatedBy==="u1" && d.updatedByName==="Corp Dev 2" && d.updatedAt===NOW && r.updated_by==="u1", [d.priority,d.updatedBy,r.updated_by]);
  ok("one compare-and-set write", JSON.stringify(await p.evaluate(()=>window.__mock.log.filter(l=>l.op==="update").map(l=>[l.id,l.cas])))===JSON.stringify([["a1",true]]));
  ok("history records the change", (await hist(p,"a1")).some(h=>h.changed_by==="u1" && h.changes.priority && h.changes.priority.from==="High" && h.changes.priority.to==="Low"));
  ok("after saving: the row redrawn, Saved shown, focus back on the cell", (await p.$eval(cellSel("a1","priority"),t=>t.innerText.replace(/\s+/g," ").trim())).startsWith("Low") && (await p.textContent(cellSel("a1","priority")+" .ienote"))==="Saved" && (await active(p))==="TD|a1|priority|" && (await toastT(p))==="Saved");
  await p.screenshot({path:path.join(OUTDIR,"inlineedit-saved.png")});

  // ---- 3. EV: a bad number is refused, a good one saved as a number, blank allowed
  await p.evaluate(()=>window.__mock.log.length=0);
  await open(p,"a1","ev");
  await p.fill('#view td.ieon [data-ief="ev"]',"12abc"); await p.keyboard.press("Enter"); await p.waitForTimeout(150);
  ok("EV: letters refused with a plain message, no write, the box marked", (await errText(p)).startsWith("EV is a number in $M") && (await writes(p))===0 && (await p.getAttribute('#view td.ieon [data-ief="ev"]',"aria-invalid"))==="true" && (await active(p))==="INPUT|||ev");
  await p.screenshot({path:path.join(OUTDIR,"inlineedit-error.png")});
  await p.fill('#view td.ieon [data-ief="ev"]',"0x10"); await p.keyboard.press("Enter"); await p.waitForTimeout(150);
  ok("EV: 0x10 refused too", (await writes(p))===0 && (await errText(p)).startsWith("EV is a number"));
  await p.fill('#view td.ieon [data-ief="ev"]',"125.5"); await p.keyboard.press("Enter"); await p.waitForTimeout(250);
  ok("EV: 125.5 saved as a number", (await doc(p,"a1")).ev===125.5 && (await writes(p))===1);
  await open(p,"a1","ev"); await p.fill('#view td.ieon [data-ief="ev"]',""); await p.keyboard.press("Enter"); await p.waitForTimeout(250);
  ok("EV: cleared saves blank", (await doc(p,"a1")).ev==="");

  // ---- 4. Escape cancels: nothing written, focus back on the cell
  await p.evaluate(()=>window.__mock.log.length=0);
  await open(p,"a2","next");
  await p.fill('#view td.ieon [data-ief="nextStep"]',"Something else"); await p.keyboard.press("Escape"); await p.waitForTimeout(150);
  ok("Escape: closed, nothing written, the old value shown, focus on the cell", !(await p.$("#view td.ieon")) && (await writes(p))===0 && (await doc(p,"a2")).nextStep==="LOI comments" && (await active(p))==="TD|a2|next|" && !(await p.evaluate(()=>S.drawer)));
  await open(p,"a2","next"); await p.click('#view td.ieon [data-act="ie-cancel"]'); await p.waitForTimeout(100);
  ok("Cancel: the same", !(await p.$("#view td.ieon")) && (await writes(p))===0);
  // nothing changed: Enter closes without a write
  await open(p,"a2","next"); await p.keyboard.press("Enter"); await p.waitForTimeout(150);
  ok("Enter with nothing changed: closes, no write", !(await p.$("#view td.ieon")) && (await writes(p))===0);

  // ---- 5. Keyboard flow: Enter / F2 open, Enter saves, Tab moves on (and saves)
  await p.focus(cellSel("a2","stage")); await p.keyboard.press("F2"); await p.waitForTimeout(100);
  ok("F2 opens the cell with its select focused", (await active(p))==="SELECT|||stage");
  await p.keyboard.press("Escape"); await p.waitForTimeout(100);
  await p.focus(cellSel("a2","next")); await p.keyboard.press("Enter"); await p.waitForTimeout(100);
  ok("Enter opens Next step: the text box focused, labelled", (await active(p))==="INPUT|||nextStep" && (await p.getAttribute('#view td.ieon [data-ief="nextStep"]',"aria-label"))==="Next step for Project Birch" && (await p.getAttribute('#view td.ieon [data-ief="nextStepDate"]',"aria-label"))==="Next step date for Project Birch");
  await p.keyboard.press("Control+A"); await p.keyboard.type("Send LOI mark-up");
  await p.keyboard.press("Tab");
  ok("Tab: to the date box in the same cell", (await active(p))==="INPUT|||nextStepDate");
  await p.fill('#view td.ieon [data-ief="nextStepDate"]',"2027-01-15"); await p.keyboard.press("Enter"); await p.waitForTimeout(250);
  d=await doc(p,"a2");
  ok("Enter saves the text and the date", d.nextStep==="Send LOI mark-up" && d.nextStepDate==="2027-01-15" && (await active(p))==="TD|a2|next|", [d.nextStep,d.nextStepDate,await active(p)]);
  ok("activity: a real edit moves the last activity, as the editor's save does", d.activityAt===undefined && d.updatedAt===NOW);
  await p.keyboard.press("Enter"); await p.waitForTimeout(100);
  await p.keyboard.press("Control+A"); await p.keyboard.type("Board paper");
  for(let i=0;i<10 && await p.evaluate(()=>!!document.activeElement.closest("td.ieon")); i++) await p.keyboard.press("Tab");   // the date's parts, Save, Cancel, then out of the cell
  await p.waitForTimeout(300);
  ok("Tab out of the cell saves it and focus moves on", (await doc(p,"a2")).nextStep==="Board paper" && !(await p.$("#view td.ieon")) && !(await active(p)).includes("a2|next"), await active(p));
  // a date that isn't one
  ok("dates: a date that doesn't exist is refused", await p.evaluate(()=>iePatch("next",{nextStep:"x",nextStepDate:"2026-02-30"},{},[],"2026-12-11").key==="nextStepDate" && iePatch("next",{nextStep:"x",nextStepDate:""},{},["nextStepDate"],"2026-12-11").key==="nextStepDate" && !iePatch("next",{nextStep:"x",nextStepDate:""},{},[],"2026-12-11").error));

  // ---- 6. Stage, and Dead needs a reason (the editor's reason list); Closed and Dead date the outcome
  await p.click('[data-act="dfilter"][data-v="all"]'); await p.waitForTimeout(100);
  await p.evaluate(()=>window.__mock.log.length=0);
  await open(p,"a3","stage");
  ok("stage: the stages, no reason box yet", (await p.$$eval('#view td.ieon [data-ief="stage"] option',o=>o.map(x=>x.value))).join(",")==="Screening,NDA signed,LOI,Diligence,Closed,On hold,Dead" && await p.$eval("#view td.ieon .iesub",x=>x.hidden));
  await p.selectOption('#view td.ieon [data-ief="stage"]',"Dead");
  ok("Dead: the reason box appears, with the editor's reasons", await p.$eval("#view td.ieon .iesub",x=>!x.hidden) && (await p.$$eval('#view td.ieon [data-ief="deadReason"] option',o=>o.map(x=>x.textContent))).join("|")==="Choose a reason|Price / valuation|Lost to another buyer|Strategic fit|Diligence findings|Seller withdrew|Timing / capacity|Other");
  await save(p);
  ok("Dead without a reason: refused, nothing written, the reason box focused", (await errText(p))==="Choose why it was dropped." && (await writes(p))===0 && (await active(p))==="SELECT|||deadReason" && (await doc(p,"a3")).stage==="Diligence", [await errText(p), await writes(p), await active(p)]);
  await p.screenshot({path:path.join(OUTDIR,"inlineedit-dead.png")});
  await p.selectOption('#view td.ieon [data-ief="deadReason"]',"Seller withdrew"); await save(p);
  d=await doc(p,"a3");
  ok("Dead with a reason: saved, outcome dated today, stage clock restarted", d.stage==="Dead" && d.deadReason==="Seller withdrew" && d.outcomeDate===TODAY && d.stageSince===NOW, [d.stage,d.deadReason,d.outcomeDate,d.stageSince]);
  ok("history: stage and reason in one change", (await hist(p,"a3")).some(h=>h.changes.stage && h.changes.stage.to==="Dead" && h.changes.deadReason && h.changes.deadReason.to==="Seller withdrew"));
  ok("the Reason column appears for it, editable", await p.$eval(cellSel("a3","reason"),t=>t.innerText.includes("Seller withdrew")).catch(()=>false));
  // back to an active stage: only the stage changes
  await open(p,"a3","stage"); await p.selectOption('#view td.ieon [data-ief="stage"]',"Diligence"); await save(p);
  d=await doc(p,"a3"); ok("out of Dead: the stage moves, the reason and date stay as the editor leaves them", d.stage==="Diligence" && d.deadReason==="Seller withdrew" && d.outcomeDate===TODAY);
  // Closed keeps an outcome date already there
  await p.evaluate(()=>window.__mock.otherSave("deals","a3",{outcomeDate:"2026-11-30"})); await p.waitForTimeout(450); await settle(p);
  await open(p,"a3","stage"); await p.selectOption('#view td.ieon [data-ief="stage"]',"Closed"); await save(p);
  d=await doc(p,"a3"); ok("Closed: an outcome date already there is kept", d.stage==="Closed" && d.outcomeDate==="2026-11-30");

  // ---- 7. The Reason cell of a dropped deal
  await p.click('[data-act="dfilter"][data-v="Dead"]'); await p.waitForTimeout(100);
  await open(p,"d1","reason");
  ok("reason: the reason list and the outcome note, labelled", (await p.inputValue('#view td.ieon [data-ief="deadReason"]'))==="Price / valuation" && (await p.inputValue('#view td.ieon [data-ief="outcomeNote"]'))==="Seller wanted more." && (await p.getAttribute('#view td.ieon [data-ief="outcomeNote"]',"aria-label"))==="Outcome note for Project Elm");
  await p.selectOption('#view td.ieon [data-ief="deadReason"]',"Strategic fit"); await p.fill('#view td.ieon [data-ief="outcomeNote"]',"  Not a fit with the book.  "); await p.keyboard.press("Enter"); await p.waitForTimeout(250);
  d=await doc(p,"d1"); ok("reason and note saved, trimmed", d.deadReason==="Strategic fit" && d.outcomeNote==="Not a fit with the book." && d.stage==="Dead");
  await open(p,"d1","reason"); await p.selectOption('#view td.ieon [data-ief="deadReason"]',""); await save(p);
  ok("reason: blank refused", (await errText(p))==="Choose why it was dropped." && (await doc(p,"d1")).deadReason==="Strategic fit");
  await p.keyboard.press("Escape"); await p.waitForTimeout(100);
  // hostile stored note
  await open(p,"d2","reason");
  ok("hostile note: shown as text in the box, nothing runs", (await p.inputValue('#view td.ieon [data-ief="outcomeNote"]'))===HOSTILE && await p.evaluate(()=>!window.__pwn && !document.querySelector("#view img[src='x']")));
  await p.selectOption('#view td.ieon [data-ief="deadReason"]',"Other"); await save(p);
  d=await doc(p,"d2"); ok("hostile note: kept exactly when another field is saved", d.outcomeNote===HOSTILE && d.deadReason==="Other");
  await p.click('[data-act="dfilter"][data-v="active"]'); await p.waitForTimeout(100);

  // ---- 8. Same as the editor: twins, one changed inline, one in the editor
  await open(p,"t1","ev"); await p.fill('#view td.ieon [data-ief="ev"]',"55"); await p.keyboard.press("Enter"); await p.waitForTimeout(250);
  await open(p,"t1","stage"); await p.selectOption('#view td.ieon [data-ief="stage"]',"Closed"); await p.keyboard.press("Enter"); await p.waitForTimeout(250);
  await p.click('#view tr[data-id="t2"] button[data-act="edit-deal"]'); await p.waitForSelector("#dealForm"); await p.waitForTimeout(150);
  await p.fill("#f_ev","55"); await p.selectOption("#f_stage","Closed"); await p.click('[data-act="save-deal"]'); await p.waitForTimeout(300);
  const strip=x=>{ const o={...x}; delete o.codename; return JSON.stringify(Object.keys(o).sort().map(k=>[k,o[k]])); };
  const T1=await doc(p,"t1"), T2=await doc(p,"t2");
  ok("inline and editor: the same stored deal (EV, stage, outcome date, stageSince, activity, who)", strip(T1)===strip(T2), [strip(T1),strip(T2)]);
  ok("activity: a quiet stamp (activityAt) is gone after a real edit, either way", T1.activityAt===undefined && T2.activityAt===undefined);

  // ---- 9. Someone else changed it first: nothing overwritten, the row shows theirs, a plain message
  await settle(p);
  await open(p,"a1","ev");
  await p.evaluate(()=>window.__mock.otherSave("deals","a1",{ev:77},{notify:false}));
  await p.evaluate(()=>window.__mock.log.length=0);
  await p.fill('#view td.ieon [data-ief="ev"]',"90"); await p.keyboard.press("Enter"); await p.waitForTimeout(400);
  ok("conflict: nothing written, their value kept", (await doc(p,"a1")).ev===77 && (await writes(p))===0);
  const cn=await p.textContent(cellSel("a1","ev")+" .ienote").catch(()=>"");
  ok("conflict: the row reloaded with theirs, and says who and what", (await p.$eval(cellSel("a1","ev"),t=>t.innerText)).startsWith("77") && cn.startsWith("Corp Dev 1 changed Valuation while you were editing, so your change wasn't saved."), cn);
  await p.screenshot({path:path.join(OUTDIR,"inlineedit-conflict.png")});
  // between the read and the write (the compare-and-set retry)
  await settle(p);
  await open(p,"a1","priority");
  await p.evaluate(()=>{ window.__mock.bumpBeforeNextUpdate={table:"deals",id:"a1",patch:{priority:"High"}}; });
  await p.selectOption("#view td.ieon select","Medium"); await save(p); await p.waitForTimeout(200);
  ok("conflict at the write: theirs kept", (await doc(p,"a1")).priority==="High" && (await p.textContent(cellSel("a1","priority")+" .ienote").catch(()=>"")).includes("changed Priority"));
  // another field changed meanwhile: saved, theirs kept
  await settle(p);
  await open(p,"a1","next");
  await p.evaluate(()=>{ window.__mock.bumpBeforeNextUpdate={table:"deals",id:"a1",patch:{ev:88}}; });
  await p.fill('#view td.ieon [data-ief="nextStep"]',"Mine"); await save(p); await p.waitForTimeout(200);
  d=await doc(p,"a1"); ok("another field changed meanwhile: mine saved, theirs kept", d.nextStep==="Mine" && d.ev===88);
  // someone else's save arrives while a cell is open: what is typed and the focus stay
  await settle(p);
  await open(p,"a2","next"); await p.fill('#view td.ieon [data-ief="nextStep"]',"Half typed");
  await p.evaluate(()=>window.__mock.otherSave("deals","a3",{nextStep:"Elsewhere"})); await p.waitForTimeout(500);
  ok("a live redraw keeps the open cell, the text and the focus", (await p.inputValue('#view td.ieon [data-ief="nextStep"]'))==="Half typed" && (await active(p))==="INPUT|||nextStep");
  await p.keyboard.press("Escape"); await p.waitForTimeout(100);
  // the deal is deleted by someone else while its cell is open: the cell goes with it, nothing is written
  await settle(p); await p.evaluate(()=>window.__mock.log.length=0);
  await p.click('[data-act="dfilter"][data-v="all"]'); await p.waitForTimeout(100);
  await open(p,"t2","next"); await p.fill('#view td.ieon [data-ief="nextStep"]',"Typed");
  await p.evaluate(()=>window.__mock.otherDelete("deals","t2")); await p.waitForTimeout(500);
  ok("deal deleted elsewhere: the open cell closes, nothing written", await p.evaluate(()=>!S.ie && !document.querySelector("#view td.ieon")) && (await writes(p))===0);
  await p.click('[data-act="dfilter"][data-v="active"]'); await p.waitForTimeout(100);

  // ---- 10. Hostile stored values stay text
  const hs=await p.$eval('#view tr[data-id="h1"]',r=>[...r.querySelectorAll("td.ie")].map(t=>t.getAttribute("aria-label")).join(" | "));
  ok("labels carry a hostile codename and value as text", hs.includes('Stage for Project "Quote" <b>Bold</b>: Screening') && hs.includes("Priority for Project \"Quote\" <b>Bold</b>: "+HOSTILE) && await p.evaluate(()=>!window.__pwn));
  await open(p,"h1","priority");
  ok("a stored priority off the list stays as text in the select, not saved unless changed", (await p.$$eval("#view td.ieon select option",o=>o.map(x=>x.value))).includes(HOSTILE) && await p.evaluate(()=>!window.__pwn && !document.querySelector("#view img[src='x']")));
  await p.evaluate(()=>window.__mock.log.length=0); await p.keyboard.press("Enter"); await p.waitForTimeout(150);
  ok("unchanged: no write", (await writes(p))===0 && (await doc(p,"h1")).priority===HOSTILE);
  await open(p,"a4","next");
  ok("hostile next step: in the box as text", (await p.inputValue('#view td.ieon [data-ief="nextStep"]'))===HOSTILE && await p.evaluate(()=>!window.__pwn));
  await p.keyboard.press("Escape");

  // ---- 11. Clicking elsewhere on the row still opens the editor; switching cells saves the first
  await p.click('#view tr[data-id="a2"] td:first-child .t2'); await p.waitForTimeout(200);
  ok("a click on the Deal cell opens the deal editor", (await p.evaluate(()=>S.drawer&&S.drawer.kind))==="deal" && !!(await p.$("#dealForm")));
  await p.click('[data-act="close"]'); await p.waitForTimeout(150);
  await open(p,"a2","ev"); await p.fill('#view td.ieon [data-ief="ev"]',"130");
  await p.click(cellSel("a2","priority")); await p.waitForTimeout(400);
  ok("clicking another cell saves the open one and opens the next", (await doc(p,"a2")).ev===130 && (await p.$eval("#view td.ieon",t=>t.dataset.act==="ie-stay" && !!t.querySelector('[data-ief="priority"]'))));
  await p.keyboard.press("Escape"); await p.waitForTimeout(100);
  // an open cell with a bad value stays open when another is clicked
  await open(p,"a2","ev"); await p.fill('#view td.ieon [data-ief="ev"]',"abc");
  await p.click(cellSel("a2","stage")); await p.waitForTimeout(300);
  ok("a bad value keeps its cell open, with the message, and writes nothing", (await p.$eval("#view td.ieon",t=>!!t.querySelector('[data-ief="ev"]'))) && (await errText(p)).startsWith("EV is a number") && (await doc(p,"a2")).ev===130);
  await p.focus('#view td.ieon [data-ief="ev"]'); await p.keyboard.press("Escape"); await p.waitForTimeout(100);

  // ---- 12. Board view, examples, view only: no inline editing
  await p.click('[data-act="bd-mode"][data-v="board"]'); await p.waitForTimeout(150);
  ok("Board view: no inline cells", (await p.$$("#view td.ie")).length===0);
  await p.click('[data-act="bd-mode"][data-v="table"]'); await p.waitForTimeout(150);
  await p.evaluate(()=>{ S.writeLocked=true; render(); });
  ok("view only: no editable cells, the row opens the read-only view", (await p.$$("#view td.ie")).length===0 && (await p.getAttribute('#view tr[data-id="a1"]',"data-act"))==="view-deal");
  await p.evaluate(()=>window.__mock.log.length=0);
  await p.click('#view tr[data-id="a1"] td:nth-child(2)'); await p.waitForTimeout(200);
  ok("view only: clicking the Stage cell opens the read-only view and writes nothing", (await p.evaluate(()=>S.drawer&&S.drawer.kind))==="view-deal" && (await writes(p))===0);
  await p.keyboard.press("Escape"); await p.evaluate(()=>{ S.writeLocked=false; render(); }); await p.waitForTimeout(100);

  // ---- 13. What's new and Show me
  await p.evaluate(()=>wnGo("inline-edit")); await p.waitForTimeout(250);
  ok("Show me: the table, the first editable cell focused", await p.evaluate(()=>location.hash==="#deals" && document.activeElement.matches("td.ie[data-act=ie-start]")));
  ok("What's new: one Corp Dev entry dated 16 Dec, among the newest, well formed", await p.evaluate(()=>{ const e=WHATS_NEW.filter(x=>x.title==="Inline editing on Deals"); return e.length===1 && WHATS_NEW.slice(0, WHATS_NEW.indexOf(e[0])+1).every(x=>x.date==="2026-12-16") && e[0].date==="2026-12-16" && e[0].roles.join()==="corpdev" && e[0].show==="inline-edit" && wnCheck(WHATS_NEW).length===0; }));
  ok("pure rule: iePatch says what changes and nothing else", await p.evaluate(()=>{ const d={stage:"LOI",priority:"High",ev:10,nextStep:"a",outcomeDate:""};
    const a=iePatch("stage",{stage:"Closed"},d,[],"2026-12-11").patch, b=iePatch("ev",{ev:"10"},d,[],"x").patch, c=iePatch("stage",{stage:"Dead",deadReason:"Other"},{...d,outcomeDate:"2026-01-02"},[],"2026-12-11").patch;
    return JSON.stringify(a)==='{"stage":"Closed","outcomeDate":"2026-12-11"}' && JSON.stringify(b)==="{}" && JSON.stringify(c)==='{"stage":"Dead","deadReason":"Other"}' && iePatch("reason",{deadReason:"Other"},d,[],"x").error && iePatch("stage",{stage:"Nope"},d,[],"x").key==="stage"; }));
  await p.screenshot({path:path.join(OUTDIR,"inlineedit-desk.png")});
  await open(p,"a2","stage"); await p.selectOption('#view td.ieon [data-ief="stage"]',"Dead");
  await p.screenshot({path:path.join(OUTDIR,"inlineedit-open.png")});
  await p.keyboard.press("Escape");

  // ---- 14. The CEO: no Deals table, nothing editable, no writes
  const c=await pg({ceo:true});
  ok("CEO: the CEO view, no editable cells anywhere, no writes", await c.evaluate(()=>isCEO() && S.view==="ceo" && !document.querySelector("td.ie, td.ieon") && !ieOn())  && (await writes(c))===0);
  await c.evaluate(()=>{ location.hash="#deals"; }); await c.waitForTimeout(300);
  ok("CEO at #deals: still no editable cells", await c.evaluate(()=>!document.querySelector("td.ie")) && (await writes(c))===0);
  ok("CEO: no Inline editing entry in What's new", await c.evaluate(()=>!wnGroups("ceo").some(([,l])=>l.some(e=>e.title==="Inline editing on Deals"))));

  // ---- 15. Example data (no deals yet): no inline editing
  const e=await pg({seed:[]});
  ok("example data: no editable cells", await e.evaluate(()=>demoMode()) && (await e.$$("#view td.ie")).length===0);

  // ---- 16. Phone (390): off; a tap opens the editor as before; no sideways scroll
  const m=await pg({vp:{width:390,height:844}, touch:true});
  ok("phone: no editable cells on the cards", (await m.$$("#view td.ie")).length===0 && await m.evaluate(()=>!ieOn()));
  await m.evaluate(()=>window.__mock.log.length=0);
  await m.tap('#view tr[data-id="a1"] td[data-label="Next step"]'); await m.waitForTimeout(300);
  ok("phone: tapping the Next step on a card opens the deal editor, nothing written", !!(await m.$("#dealForm")) && (await writes(m))===0);
  await m.keyboard.press("Escape"); await m.waitForTimeout(200);
  ok("phone: the editor closes as before", !(await m.$("#dealForm")));
  ok("phone: no sideways scroll", await m.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1));
  await m.screenshot({path:path.join(OUTDIR,"inlineedit-phone.png")});
  // widening the window turns it on, narrowing turns it off (an open cell closes, unsaved)
  await m.setViewportSize({width:1280,height:900}); await m.waitForTimeout(200);
  ok("wider than a phone: on", (await m.$$("#view td.ie")).length>0);
  await m.click(cellSel("a1","next")).catch(()=>{}); await m.waitForTimeout(100);
  await m.setViewportSize({width:390,height:844}); await m.waitForTimeout(200);
  ok("back to phone width: off, the open cell closed, nothing written", (await m.$$("#view td.ie, #view td.ieon")).length===0 && await m.evaluate(()=>!S.ie) && (await writes(m))===0);

  ok("no page errors", errs.length===0, errs);
  await b.close(); console.log(`${pass} passed, ${fail} failed`); process.exit(fail?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
