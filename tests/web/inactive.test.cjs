// Inactive and Active tags, and Corp Dev's hand-set Activity status. The rule: a deal in the active pipeline with no
// real activity for 30 days is Inactive; the other active-pipeline deals show a quieter Active tag; deals outside the
// pipeline (Closed, Dead, On hold) show neither. Corp Dev can set a deal Active or Inactive by hand, which wins over the
// rule; Automatic (or any other stored value) falls back to it. Choosing the status is bookkeeping: it never moves the
// 30-day clock. Checked on both logins, in the editor, the history, the conflict panel, Paste a deal, the CSV, Tidy up,
// the CEO's read-only view, at phone width and with hostile stored values. Every deal and name here is made up.
const OUTDIR=require("path").join(__dirname,"../out"); require("fs").mkdirSync(OUTDIR,{recursive:true});
const { chromium } = require("playwright"); const fs=require("fs"), path=require("path");
const WEB=path.join(__dirname,"../../web"); const MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8"); const BASE="http://localhost:8123/";
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };

const NOW=Date.parse("2026-12-11T15:00:00Z"), DAY=86400e3, D40=NOW-40*DAY, D2=NOW-2*DAY;
const isoUTC=ms=>new Date(ms).toISOString().slice(0,10);
const base={type:"Acquisition",priority:"High",origin:"Proprietary",lead:"A. Chen",nextStep:"Management call",nextStepDate:isoUTC(NOW+20*DAY),ceoSummary:"A short summary.",vision2030:"Quick hit",createdAt:NOW-90*DAY};
const HOSTILE="<img src=x onerror=\"window.__pwn=1\">";
const SEED=[
  ["deals","i1",{...base,codename:"Project Finch",target:"Finch Example Co",stage:"LOI",updatedAt:D2,activityStatus:"inactive"}],          // recent, set Inactive by hand
  ["deals","i2",{...base,codename:"Project Crane",target:"Crane Example Inc",stage:"Diligence",updatedAt:D40,activityStatus:"active"}],      // 40 days quiet, set Active by hand
  ["deals","i3",{...base,codename:"Project Egret",target:"Egret Example Ltd",stage:"Screening",updatedAt:D40}],                              // automatic: quiet
  ["deals","i4",{...base,codename:"Project Plover",target:"Plover Example Co",stage:"NDA signed",updatedAt:D2}],                             // automatic: recent
  ["deals","i5",{...base,codename:"Project Snipe",target:"Snipe Example Co",stage:"Closed",updatedAt:D40,activityStatus:"inactive",outcomeDate:isoUTC(D40)}], // outside the pipeline
  ["deals","i6",{...base,codename:"Project Odd",target:"Odd Example Co",stage:"LOI",updatedAt:D2,activityStatus:HOSTILE}],                   // hostile value: automatic
  ["deals","i7",{...base,codename:"Project Tern",target:"Tern Example Co",stage:"LOI",updatedAt:D40,activityStatus:"Active"}],               // not one of the three values: automatic
  ["deals","i8",{...base,codename:"Project Rail",target:"Rail Example Co",stage:"On hold",updatedAt:D40,activityStatus:"active"}],           // outside the pipeline
  ["deals","i9",{...base,codename:"Project Wader",target:"Wader Example Co",stage:"LOI",updatedAt:D2,activityStatus:["inactive"]}],          // not a string: automatic
  ["deals","j1",{...base,codename:"Project Lark",target:"Lark Example Co",stage:"Screening",updatedAt:D2}],                                  // an old deal, edited otherwise
];
const INACTIVE=["i1","i3","i7"], ACTIVE=["i2","i4","i6","i9","j1"], HAND=["i1","i2"];

(async()=>{
  const b=await chromium.launch(); const errs=[];
  async function pg(opts={}){
    const ctx=await b.newContext({viewport:opts.vp||{width:1440,height:900}, timezoneId:"Europe/London", acceptDownloads:true});
    const p=await ctx.newPage(); p.on("pageerror",e=>errs.push(String(e)));
    await p.clock.setFixedTime(new Date(NOW));
    await ctx.route("**/*",r=>{ const u=r.request().url();
      if(u.includes("/functions/v1/")) return r.fulfill({status:404,contentType:"application/json",body:'{"code":"NOT_FOUND"}'});
      if(/supabase\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:MOCK});
      if(/config\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:'window.DEALDESK_CONFIG={supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k"};'});
      if(u.startsWith(BASE)) return r.fulfill({contentType:"text/html",body:fs.readFileSync(WEB+"/index.html","utf8")});
      return r.fulfill({status:404,body:""}); });
    await p.addInitScript(s=>{ window.__seed=s; },opts.seed||SEED);
    await p.goto(BASE+(opts.hash||"#deals")); await p.waitForTimeout(500);
    if(opts.ceo) await p.evaluate(async()=>{ S.session.role="ceo"; await loadSettings(); location.hash="#ceo"; route(); render(); });
    await p.waitForTimeout(150); return p; }
  const txt=(p,sel)=>p.textContent(sel).then(t=>(t||"").replace(/\s+/g," ").trim()).catch(()=>"");
  const doc=(p,id)=>p.evaluate(id=>window.__mock.doc("deals",id),id);
  const noScroll=p=>p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1);
  const inactiveIds=p=>p.evaluate(()=>D().deals.filter(isInactive).map(d=>d.id).sort());
  // the tags on each row or card: [id, "Inactive"|"Active"|"", hand mark?]
  const tagsOf=(p,sel)=>p.$$eval(sel,rs=>rs.map(r=>{ const i=r.querySelector(".stall"), a=r.querySelector(".acttag"), t=i||a;
    return [r.getAttribute("data-id"), i?"Inactive":a?"Active":"", !!(t&&t.querySelector(".handmk")), t?t.textContent:""]; }).sort((x,y)=>x[0]<y[0]?-1:1));
  const want=ids=>ids.slice().sort();
  const inj=p=>p.evaluate(()=>({pwn:window.__pwn||0, img:document.querySelectorAll("img[src='x']").length}));

  // ---- 1. The rule and the override, Corp Dev
  let p=await pg();
  ok("the override wins both ways; automatic and any other stored value fall back to the rule; outside the pipeline never", JSON.stringify(await inactiveIds(p))===JSON.stringify(want(INACTIVE)), await inactiveIds(p));
  ok("the stored value is read strictly: only \"active\" and \"inactive\" count", await p.evaluate(h=>actStatusOf({activityStatus:"inactive"})==="inactive" && actStatusOf({activityStatus:"active"})==="active"
    && ["", "Inactive", "ACTIVE", " active", h, 1, true, null, undefined, ["inactive"], {v:"active"}].every(v=>actStatusOf({activityStatus:v})==="")
    && actStatusOf(null)==="" && actStatusOf({})==="", HOSTILE));
  ok("choosing the status is bookkeeping: in ACT_ADMIN_FIELDS, not in actFields()", await p.evaluate(()=>ACT_ADMIN_FIELDS.includes("activityStatus") && !actFields().includes("activityStatus") && DEAL_FIELDS.includes("activityStatus")));
  await p.click('[data-act="dfilter"][data-v="all"]'); await p.waitForTimeout(100);
  let T=await tagsOf(p,"#view tr[data-id]");
  ok("Deals table: Inactive on the quiet or hand-set deals, Active on the others in the pipeline, nothing outside it", JSON.stringify(T.filter(t=>t[1]==="Inactive").map(t=>t[0]))===JSON.stringify(want(INACTIVE))
    && JSON.stringify(T.filter(t=>t[1]==="Active").map(t=>t[0]))===JSON.stringify(want(ACTIVE)) && T.filter(t=>!t[1]).map(t=>t[0]).join()==="i5,i8", T);
  ok("Deals table: the hand mark only on the deals set by hand, read out as \"set by hand\"", JSON.stringify(T.filter(t=>t[2]).map(t=>t[0]))===JSON.stringify(HAND) && T.find(t=>t[0]==="i1")[3]==="Inactive✎, set by hand" && T.find(t=>t[0]==="i3")[3]==="Inactive", T);
  ok("the tags' tooltips say why", await p.evaluate(()=>{ const t=id=>(document.querySelector(`#view tr[data-id="${id}"] .stall, #view tr[data-id="${id}"] .acttag`)||{}).title;
    return t("i1")==="Set Inactive by hand by Corp Dev" && t("i2")==="Set Active by hand by Corp Dev" && t("i3")==="No deal updates or team notes in 40 days" && t("i4")==="Updated or noted in the last 30 days"; }));
  ok("no \"Stalled\" anywhere a person reads on the Deals tab", !/stalled/i.test(await txt(p,"#view")), "");
  ok("the filter is called Inactive and lists the inactive deals", (await txt(p,'[data-act="dfilter"][data-v="stalled"]'))==="Inactive3", await txt(p,'[data-act="dfilter"][data-v="stalled"]'));
  await p.click('[data-act="dfilter"][data-v="stalled"]'); await p.waitForTimeout(100);
  ok("the Inactive filter shows exactly those deals", JSON.stringify((await tagsOf(p,"#view tr[data-id]")).map(t=>t[0]))===JSON.stringify(want(INACTIVE)));
  ok("filters: Pipeline, then Active and Inactive side by side, splitting it", JSON.stringify(await p.$$eval('[data-act="dfilter"]',x=>x.slice(0,3).map(e=>e.dataset.v)))==='["active","actnow","stalled"]' && /^Pipeline/.test(await txt(p,'[data-act="dfilter"][data-v="active"]')) && /^Active/.test(await txt(p,'[data-act="dfilter"][data-v="actnow"]')));
  await p.click('[data-act="dfilter"][data-v="actnow"]'); await p.waitForTimeout(100);
  ok("the Active filter shows exactly the deals tagged Active, hand-set ones included", JSON.stringify((await tagsOf(p,"#view tr[data-id]")).map(t=>t[0]))===JSON.stringify(want(ACTIVE)), await tagsOf(p,"#view tr[data-id]"));
  await p.click('[data-act="dfilter"][data-v="active"]'); await p.waitForTimeout(100);
  ok("the Pipeline filter shows both, and nothing outside the pipeline", JSON.stringify((await tagsOf(p,"#view tr[data-id]")).map(t=>t[0]).sort())===JSON.stringify([...want(ACTIVE),...want(INACTIVE)].sort()));
  await p.evaluate(()=>{ S.stageFilter="all"; location.hash="#deals/board"; }); await p.waitForTimeout(300);
  const B=await tagsOf(p,"#view .bdcard[data-id]");
  ok("Board cards carry the same tags and hand marks", JSON.stringify(B.filter(t=>t[1]==="Inactive").map(t=>t[0]))===JSON.stringify(want(INACTIVE)) && JSON.stringify(B.filter(t=>t[1]==="Active").map(t=>t[0]))===JSON.stringify(want(ACTIVE)) && JSON.stringify(B.filter(t=>t[2]).map(t=>t[0]))===JSON.stringify(HAND), B);
  ok("Tidy up: the hand-set inactive deal says so; the hand-set active one has no line; the quiet ones as before", await p.evaluate(()=>{ const L=tdItems().filter(i=>i.key.startsWith("stalled:"));
    const by=id=>(L.find(i=>i.id===id)||{}).plain||"";
    return L.map(i=>i.id).sort().join()==="i1,i3,i7" && by("i1")==="Project Finch: set Inactive by hand; last deal update or team note 2 days ago" && by("i3")==="Project Egret: no deal updates or team notes in 40 days" && !L.some(i=>i.id==="i2"); }));
  ok("Tidy up: setting the status by hand gives the line a new fingerprint (a dismissal comes back)", await p.evaluate(()=>{ const d={...S.deals.find(x=>x.id==="i3")}; const a=tdFp([tdQuietAt(d)]); return a!==tdFp([tdQuietAt(d),"inactive"]); }));
  ok("hostile stored value: nothing runs or is injected", JSON.stringify(await inj(p))==='{"pwn":0,"img":0}', await inj(p));

  // ---- 2. The editor
  await p.evaluate(()=>goRecord("deal","j1")); await p.waitForTimeout(300);
  const opts=()=>p.$$eval("#f_activityStatus option",os=>os.map(o=>o.value+"="+o.textContent));
  ok("editor: Activity status near the stage, with Automatic, Active and Inactive", JSON.stringify(await opts())===JSON.stringify(["Automatic=Automatic (no real activity in 30 days means inactive)","Active=Active","Inactive=Inactive"]) && (await p.inputValue("#f_activityStatus"))==="Automatic"
    && await p.evaluate(()=>{ const f=[...document.querySelectorAll("#dealForm .fgrid .f")]; const i=f.findIndex(x=>x.querySelector("#f_activityStatus")), s=f.findIndex(x=>x.querySelector("#f_stage")); return i>s && i-s<=2 && /^Activity status/.test(f[i].textContent); }), await opts());
  await p.fill("#f_nextStep","Call the seller again"); await p.click('button[data-act="save-deal"]'); await p.waitForTimeout(300);
  let k=await doc(p,"j1");
  ok("an old deal saved with another change: no activityStatus written; that edit is activity", !("activityStatus" in k) && k.nextStep==="Call the seller again" && k.updatedAt===NOW && !("activityAt" in k), k);
  await p.evaluate(()=>goRecord("deal","i3")); await p.waitForTimeout(300);
  await p.selectOption("#f_activityStatus","Active"); await p.click('button[data-act="save-deal"]'); await p.waitForTimeout(300);
  k=await doc(p,"i3"); const la3=await p.evaluate(()=>lastActivity(S.deals.find(d=>d.id==="i3")));
  ok("set Active by hand on a deal 40 days quiet: saved, and it is no longer inactive", k.activityStatus==="active" && !(await inactiveIds(p)).includes("i3"), k);
  ok("choosing it doesn't move the 30-day clock: activityAt keeps the old time", k.updatedAt===NOW && la3<NOW-39*DAY, {k, la3});
  await p.evaluate(()=>goRecord("deal","i3")); await p.waitForTimeout(400);
  ok("history in words", (await txt(p,"#histList")).includes("Activity status: Automatic → Active"), await txt(p,"#histList"));
  ok("history and conflicts word each value; the label is Activity status", await p.evaluate(h=>showVal("activityStatus","")==="Automatic" && showVal("activityStatus","active")==="Active" && showVal("activityStatus","inactive")==="Inactive" && showVal("activityStatus",undefined)==="Automatic" && showVal("activityStatus",h)==="Automatic" && labelOf("deal","activityStatus")==="Activity status", HOSTILE));
  await p.selectOption("#f_activityStatus","Automatic"); await p.click('button[data-act="save-deal"]'); await p.waitForTimeout(300);
  k=await doc(p,"i3");
  ok("back to Automatic: stored as \"\", the rule applies again (inactive), the clock still unmoved", k.activityStatus==="" && (await inactiveIds(p)).includes("i3") && await p.evaluate(()=>daysSince(lastActivity(S.deals.find(d=>d.id==="i3"))))===40, k);
  await p.evaluate(()=>goRecord("deal","i4")); await p.waitForTimeout(300);
  const before4=await doc(p,"i4");
  await p.selectOption("#f_activityStatus","Inactive"); await p.click('button[data-act="save-deal"]'); await p.waitForTimeout(300);
  k=await doc(p,"i4");
  ok("set Inactive by hand on a deal edited two days ago: inactive at once, its last activity still two days ago", k.activityStatus==="inactive" && (await inactiveIds(p)).includes("i4") && k.activityAt===before4.updatedAt && await p.evaluate(()=>daysSince(lastActivity(S.deals.find(d=>d.id==="i4"))))===2, k);
  // a real conflict on the field, through the form
  await p.evaluate(()=>goRecord("deal","i4")); await p.waitForTimeout(300);
  await p.selectOption("#f_activityStatus","Active");
  await p.evaluate(()=>window.__mock.otherSave("deals","i4",{activityStatus:""},{notify:false}));
  await p.click('button[data-act="save-deal"]'); await p.waitForTimeout(400);
  ok("conflict: the panel names both values in words", (await txt(p,"#drAlert")).includes("changed Activity status to Automatic while you were editing; you have Active"), await txt(p,"#drAlert"));
  await p.evaluate(()=>setFormField("activityStatus","inactive"));
  ok("a conflict's Keep theirs sets the box (by its word)", (await p.inputValue("#f_activityStatus"))==="Inactive");
  await p.evaluate(()=>setFormField("activityStatus","Active"));   // anything but the three values: automatic
  ok("a stored odd value sets the box to Automatic", (await p.inputValue("#f_activityStatus"))==="Automatic");
  await p.selectOption("#f_activityStatus","Active");
  await p.click('[data-act="cf-pick"][data-c="mine"]'); await p.click('#drAlert button[data-act="save-deal"]'); await p.waitForTimeout(400);
  ok("conflict: Use mine saves mine", (await doc(p,"i4")).activityStatus==="active");
  await p.evaluate(()=>goRecord("deal","i4")); await p.waitForTimeout(300); await p.selectOption("#f_activityStatus","Inactive");
  const copied=await p.evaluate(async()=>{ let t=""; Object.defineProperty(navigator,"clipboard",{value:{writeText:async x=>{ t=x; }}, configurable:true}); await trashCopy(); return t; });
  ok("Copy my changes words the status", copied==="Activity status: Inactive", copied);
  await p.evaluate(()=>closeDrawer()); await p.waitForTimeout(100);

  // ---- 3. The read-only view (Corp Dev)
  await p.evaluate(()=>goRecord("deal","i1","view")); await p.waitForTimeout(300);
  ok("deal view: the tag and (set by hand)", (await txt(p,"#drawerRoot .stagerow .actview"))==="Inactive (set by hand)", await txt(p,"#drawerRoot .stagerow"));
  await p.evaluate(()=>closeDrawer()); await p.evaluate(()=>goRecord("deal","i6","view")); await p.waitForTimeout(300);
  ok("deal view: automatic shows the tag alone", (await txt(p,"#drawerRoot .stagerow .actview"))==="Active", await txt(p,"#drawerRoot .stagerow"));
  await p.evaluate(()=>closeDrawer()); await p.evaluate(()=>goRecord("deal","i5","view")); await p.waitForTimeout(300);
  ok("deal view: a closed deal shows neither, even when set by hand", !(await p.$("#drawerRoot .actview")) && !/Inactive|set by hand/.test(await txt(p,"#drawerRoot .stagerow")));
  await p.evaluate(()=>closeDrawer()); await p.waitForTimeout(100);

  // ---- 4. Paste a deal
  const paste=async text=>{ await p.evaluate(()=>closeDrawer()); await p.waitForTimeout(80); await p.click('button[data-act="new-deal"]'); await p.waitForTimeout(200); await p.click('[data-act="pd-open"]'); await p.fill("#pd_text",text); await p.click('[data-act="pd-fill"]'); await p.waitForTimeout(150); };
  await paste("Codename: Project Pasted\nActivity status: INACTIVE");
  ok("paste: Inactive in any case", (await p.inputValue("#f_activityStatus"))==="Inactive");
  await paste("Codename: Project Pasted\nActivity status: active");
  ok("paste: Active", (await p.inputValue("#f_activityStatus"))==="Active");
  await paste("Codename: Project Pasted\nActivity status\tautomatic");
  ok("paste: Automatic", (await p.inputValue("#f_activityStatus"))==="Automatic");
  await paste("Codename: Project Pasted\nActivity status: Dormant");
  ok("paste: anything else asks, offering the three words", (await txt(p,"#pdNeed")).includes("Activity status: the paste says “Dormant”") && JSON.stringify(await p.$$eval('#pdNeed [data-act="pd-pick"]',bs=>bs.map(b=>b.dataset.v)))==='["Automatic","Active","Inactive"]' && (await p.inputValue("#f_activityStatus"))==="Automatic");
  await p.click('#pdNeed [data-act="pd-pick"][data-v="Inactive"]');
  await p.click('button[data-act="save-deal"]'); await p.waitForTimeout(300);
  const pasted=await p.evaluate(()=>Object.values(window.__mock.store.deals).map(r=>r.doc).find(d=>d.codename==="Project Pasted"));
  ok("paste: the chosen status is saved with the new deal", !!pasted && pasted.activityStatus==="inactive", pasted);
  await p.evaluate(()=>closeDrawer()); await p.waitForTimeout(100);

  // ---- 5. The CSV
  await p.goto(BASE+"#deals"); await p.waitForTimeout(400); await p.click('[data-act="dfilter"][data-v="all"]'); await p.waitForTimeout(100);
  const [dl]=await Promise.all([p.waitForEvent("download"), p.click('button[data-act="export"]')]);
  const csvF=OUTDIR+"/inactive.csv"; await dl.saveAs(csvF); const csv=fs.readFileSync(csvF,"utf8").replace(/^﻿/,"");
  const line=n=>csv.split("\r\n").find(l=>l.startsWith(`"${n}"`))||"";
  ok("CSV: Activity status, the last column, in words; odd stored values read Automatic", csv.split("\r\n")[0].endsWith('"Introduced by","Activity status"') && line("Project Finch").endsWith(',"Inactive"') && line("Project Crane").endsWith(',"Active"')
    && line("Project Egret").endsWith(',"Automatic"') && line("Project Odd").endsWith(',"Automatic"') && line("Project Tern").endsWith(',"Automatic"') && !csv.includes("onerror"), [csv.split("\r\n")[0].slice(-40), line("Project Finch").slice(-20), line("Project Odd").slice(-20)]);
  await p.context().close();

  // ---- 6. The CEO: tags and read-only view, no select
  const c=await pg({ceo:true});
  ok("CEO: the same inactive deals", JSON.stringify(await inactiveIds(c))===JSON.stringify(want(INACTIVE)), await inactiveIds(c));
  const TC=await tagsOf(c,"#ceoDeals tr[data-id]");
  ok("CEO: the deal summaries carry the tags and hand marks", JSON.stringify(TC.filter(t=>t[1]==="Inactive").map(t=>t[0]))===JSON.stringify(want(INACTIVE)) && JSON.stringify(TC.filter(t=>t[1]==="Active").map(t=>t[0]))===JSON.stringify(want(ACTIVE)) && JSON.stringify(TC.filter(t=>t[2]).map(t=>t[0]))===JSON.stringify(HAND), TC);
  ok("CEO: Needs attention counts inactive, never stalled", /3 inactive/.test(await txt(c,'[data-act="ceo-drill"][data-v="attention"]')) && !/stalled/i.test(await txt(c,"#view")), await txt(c,'[data-act="ceo-drill"][data-v="attention"]'));
  await c.evaluate(()=>goRecord("deal","i1")); await c.waitForTimeout(300);
  ok("CEO: the deal opens read-only with the tag and (set by hand), and no Activity status box", (await txt(c,"#drawerRoot .actview"))==="Inactive (set by hand)" && !(await c.$("#f_activityStatus")) && !(await c.$("#dealForm")), await txt(c,"#drawerRoot .stagerow"));
  ok("CEO: hostile stored value: nothing runs or is injected", JSON.stringify(await inj(c))==='{"pwn":0,"img":0}');
  ok("CEO: nothing written", await c.evaluate(()=>window.__mock.log.filter(l=>l.op!=="select").length===0));
  ok("What's new: Stalled is now Inactive, for both logins, well formed", await c.evaluate(()=>WHATS_NEW.filter(e=>e.title==="Stalled is now Inactive").map(e=>e.roles.join("+")).join()==="corpdev,ceo" && WHATS_NEW.filter(e=>e.title==="Stalled is now Inactive").every(e=>e.date===WHATS_NEW[0].date)
    && WHATS_NEW.filter(e=>e.title==="Stalled is now Inactive").every(e=>e.text.startsWith("Stalled is now Inactive, and Corp Dev can set a deal Active or Inactive by hand")) && !wnCheck(WHATS_NEW).length));
  await c.context().close();

  // ---- 7. Phone width (390px)
  const m=await pg({vp:{width:390,height:844}});
  await m.click('[data-act="dfilter"][data-v="all"]'); await m.waitForTimeout(100);
  ok("phone: the Deals list with the tags, no sideways scroll", (await m.$$("#view .stall")).length>=3 && (await m.$$("#view .acttag")).length>=4 && await noScroll(m));
  await m.evaluate(()=>goRecord("deal","i1")); await m.waitForTimeout(300);
  ok("phone: the editor's Activity status box fits, no sideways scroll", await noScroll(m) && await m.$eval("#f_activityStatus",e=>{ const r=e.getBoundingClientRect(); return r.right<=window.innerWidth+1 && r.width>0; }));
  await m.evaluate(()=>closeDrawer()); await m.evaluate(()=>goRecord("deal","i1","view")); await m.waitForTimeout(300);
  ok("phone: the deal view with (set by hand), no sideways scroll", (await txt(m,"#drawerRoot .actview"))==="Inactive (set by hand)" && await noScroll(m));
  await m.context().close();
  const mc=await pg({vp:{width:390,height:844}, ceo:true});
  ok("phone: the CEO view, no sideways scroll", await noScroll(mc));
  await mc.context().close();

  ok("no page errors", errs.length===0, errs);
  await b.close();
  console.log(`${pass} passed, ${fail} failed`); process.exit(fail?1:0);
})().catch(e=>{ console.error(e); console.log(`${pass} passed, ${fail+1} failed`); process.exit(1); });
