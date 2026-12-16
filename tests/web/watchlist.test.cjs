// Watchlist: companies worth knowing before they are deals (Deals > Watchlist, Corp Dev only). The view, the example
// rows, adding, editing, Reviewed today, notes (and the oldest folding into older notes), removing with Undo and
// Recently removed, search, filters and sorting, the "not reviewed in 6 months" marker, Open in SNL lookup, Start a deal
// (the form filled in, nothing saved until the deal is, then Became deals), "On the watchlist" on the new deal form,
// Quick find's fourth group, the one settings row (compare-and-set, two people adding, editing different entries and
// the same one, a removal while editing, a race to create the row), the caps (entries, fields, size), odd stored rows,
// the CEO (no link, no view, nothing written), example data, an empty tracker, the phone layout, and that nothing is
// sent anywhere or added to the CEO view, Insights, the CSV, the pipeline slide or the Copilot brief.
// Every company, person and figure here is made up.
const OUTDIR=require("path").join(__dirname,"../out"); require("fs").mkdirSync(OUTDIR,{recursive:true});
const { chromium } = require("playwright"); const fs=require("fs"), path=require("path");
const WEB=path.join(__dirname,"../../web"); const MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8"); const BASE="http://localhost:8123/";
const SHOTS=require("path").join(__dirname,"../out/shots");
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };

const now=Date.now(), DAY=86400e3;
const iso=ms=>{ const d=new Date(ms); return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10); };
const TODAY=iso(now), OLD=iso(now-250*DAY), RECENT=iso(now-20*DAY);
const HOSTILE=`<img src=x onerror="window.__xss=1">`;
const E1={id:"w1", name:"Calloway Insurance Co", what:"E&S casualty MGA, about $150M premium", why:"Founder nearing retirement; the book fits our casualty appetite.", own:"Founder-owned", hq:"US Midwest", lik:"possible", fol:["u2"], bk:"b1", web:"https://calloway.example.test", rev:RECENT, add:iso(now-300*DAY), v:3, upd:RECENT, by:"Corp Dev 1",
  notes:[{d:RECENT, by:"Corp Dev 1", t:"Met the founder; succession is on his mind."}]};
const E2={id:"w2", name:"Tarrow Mutual", what:"Regional specialty carrier", why:"Sponsor has held it six years.", own:"Example Capital since 2019", lik:"likely", fol:["u1"], rev:OLD, add:iso(now-400*DAY), v:1};
const E3={id:"w3", name:"Northwind Holdings", what:"Collateralised reinsurance sidecar", lik:"unlikely", add:iso(now-10*DAY), v:1};   // no review date, added recently
const E4={id:"w4", name:"Kite"+HOSTILE, why:'<b>bold</b> & "quoted"', v:1};   // no dates at all: needs a review
const SEED=[
  ["deals","d1",{codename:"Project Harbor",target:"Linden Specialty",stage:"Diligence",type:"Acquisition",lead:"A. Chen",nextStep:"Call",nextStepDate:iso(now+5*DAY),ceoSummary:"A short summary.",updatedAt:now}],
  ["deals","d2",{codename:"Old row",stage:"Screening"}],   // an old deal: none of the newer fields
  ["bankers","b1",{name:"Ann Lee",firm:"Example Partners",email:"ann@example.test"}],
  ["bankers","b2",{name:"Jordan Avery",firm:"Sample Advisory"}],
  ["settings","links",{lookupUrl:"https://lookup.example.test/"}],
  ["settings","watchlist",{items:[E1,E2,E3,E4],removed:[]}],
];
const NAMES=/Calloway Insurance|Tarrow Mutual|Northwind Holdings|Founder nearing retirement|Sponsor has held/;

(async()=>{
  const b=await chromium.launch(); const errs=[], stray=[], reqs=[], logs=[];
  async function pg(opts={}){
    const ctx=await b.newContext({viewport:opts.vp||{width:1440,height:900}});
    const p=await ctx.newPage(); p.on("pageerror",e=>errs.push(String(e))); p.on("console",m=>logs.push(m.text()));
    await ctx.route("**/*",r=>{ const u=r.request().url(); reqs.push(u+" "+(r.request().postData()||""));
      if(u.includes("/functions/v1/")) return r.fulfill({status:404,contentType:"application/json",body:'{"code":"NOT_FOUND"}'});
      if(/supabase\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:MOCK});
      if(/config\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:'window.DEALDESK_CONFIG={supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k"};'});
      if(u.startsWith(BASE)) return r.fulfill({contentType:"text/html",body:fs.readFileSync(WEB+"/index.html","utf8")});
      if(/google\.com\/s2\/favicons/.test(u)) return r.fulfill({status:404,body:""});
      stray.push(u); return r.fulfill({status:404,body:""}); });
    await ctx.addInitScript(s=>{ window.__seed=s; },opts.seed||SEED);
    await p.goto(BASE+(opts.hash||"#watchlist")); await p.waitForTimeout(500);
    if(opts.ceo) await p.evaluate(()=>{ S.session.role="ceo"; route(); });
    await p.waitForTimeout(100);
    return p; }
  const txt=(p,sel)=>p.textContent(sel).then(t=>(t||"").replace(/\s+/g," ").trim()).catch(()=>"");
  const noScroll=p=>p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth);
  const shot=async(p,name,full)=>{ await p.waitForTimeout(150); await p.screenshot({path:OUTDIR+"/"+name,fullPage:!!full}); fs.mkdirSync(SHOTS,{recursive:true}); fs.copyFileSync(OUTDIR+"/"+name, SHOTS+"/"+name); };
  const writes=p=>p.evaluate(()=>window.__mock.log.filter(l=>l.op!=="select"));
  const wrow=p=>p.evaluate(()=>window.__mock.row("settings","watchlist"));
  const names=p=>p.$$eval("#wlList tr[data-act=wl-open] .t1",r=>r.map(x=>x.firstChild.textContent));
  const open=async(p,id)=>{ await p.click(`#wlList tr[data-id="${id}"]`); await p.waitForSelector("#drawerRoot .drawer"); await p.waitForTimeout(80); };
  const save=async p=>{ await p.click('[data-act="wl-save"]'); await p.waitForTimeout(300); };
  const entry=async(p,id)=>((await wrow(p)).doc.items.find(e=>e.id===id));
  // Another person's save to the row, straight to the database (no Realtime for settings)
  const other=(p,fn)=>p.evaluate(src=>{ const r=window.__mock.store.settings.watchlist; const doc=JSON.parse(JSON.stringify(r.doc)); (new Function("doc",src))(doc); window.__mock.otherSave("settings","watchlist",doc,{notify:false}); }, fn);
  // The same, landing between this page's read and its write (the compare-and-set misses once)
  const otherBetween=(p,fn)=>p.evaluate(src=>{ const r=window.__mock.store.settings.watchlist; const doc=JSON.parse(JSON.stringify(r.doc)); (new Function("doc",src))(doc); window.__mock.bumpBeforeNextUpdate={table:"settings", id:"watchlist", patch:doc}; }, fn);

  // ---- 1. Where it lives: Deals > Watchlist; the tabs are unchanged
  let p=await pg({hash:"#deals"});
  ok("Deals toolbar: a Watchlist link with the count of companies", await p.isVisible("#wlBtn") && (await p.getAttribute("#wlBtn","href"))==="#watchlist" && /^Watchlist\s*:?\s*4$/.test(await txt(p,"#wlBtn")), await txt(p,"#wlBtn"));
  // the Team tab shows only while SHOW_TEAM_TAB is on (the owner asked for it hidden for now)
  ok("no Watchlist tab: CEO, Deals, Insights, Year in review, Market deals, Banker CRM, Team (while it is switched on), Valuation", JSON.stringify(await p.$$eval("nav.tabs a[data-view]",a=>a.filter(x=>!x.hidden).map(x=>x.dataset.view)))===JSON.stringify(["ceo","deals","insights","review","market","bankers",...(await p.evaluate(()=>SHOW_TEAM_TAB)?["team"]:[]),"valuation"]));
  await p.click("#wlBtn"); await p.waitForTimeout(250);
  ok("opens #watchlist with the Deals tab still current", await p.evaluate(()=>location.hash==="#watchlist" && S.view==="watchlist") && (await p.getAttribute('nav.tabs a[data-view="deals"]',"aria-current"))==="page" && (await p.$$('nav.tabs a[aria-current="page"]')).length===1);
  ok("title, purpose, and the quiet line that it's shared with every login", (await txt(p,"#wlTitle"))==="Watchlist" && /Kept apart from deals/.test(await txt(p,"#view .sub")) && /^Shared with everyone who has a login to the deal desk\. It isn't private\.$/.test(await txt(p,".wlshared")));
  ok("lists the companies by name", JSON.stringify(await names(p))===JSON.stringify(["Calloway Insurance Co","Kite"+HOSTILE,"Northwind Holdings","Tarrow Mutual"]), await names(p));
  ok("a row shows what it is, ownership and HQ, likelihood, followers, contact and last reviewed", await p.evaluate(()=>{ const r=document.querySelector('#wlList tr[data-id="w1"]').innerText;
    return /E&S casualty MGA, about \$150M premium/.test(r) && /Founder-owned · US Midwest/.test(r) && /Possible/.test(r) && /Corp Dev 1/.test(r) && /Ann Lee \(Example Partners\)/.test(r); }));
  ok("hostile text stays text", (await p.$$("#view img, #view [onerror]")).length===0 && (await p.evaluate(()=>window.__xss))===undefined && (await txt(p,'#wlList tr[data-id="w4"] .t1')).startsWith("Kite<img"));
  ok("not reviewed in 6 months: old review and no dates at all; a recent add without a review is fine", await p.evaluate(()=>["w2","w4"].every(id=>!!document.querySelector(`#wlList tr[data-id="${id}"] .stall`)) && ["w1","w3"].every(id=>!document.querySelector(`#wlList tr[data-id="${id}"] .stall`))));
  ok("the source line counts and says how much of the row is used", /Source: Corp Dev watchlist\. 4 of 4 companies shown\. 4 of 300 entries; about \d+% of the shared row's space used\./.test(await txt(p,"#wlSource")), await txt(p,"#wlSource"));
  ok("opening the view only reads", (await writes(p)).length===0);
  await shot(p,"watch-list-desk.png",true);

  // ---- 2. Search, filters, sort
  await p.fill("#wl_q","succession founder"); await p.waitForTimeout(80);
  ok("search: every word, in notes too; the box keeps the cursor", JSON.stringify(await names(p))==='["Calloway Insurance Co"]' && await p.evaluate(()=>document.activeElement.id==="wl_q"));
  await p.fill("#wl_q","sponsor"); await p.waitForTimeout(80);
  ok("search: why it's interesting", JSON.stringify(await names(p))==='["Tarrow Mutual"]');
  await p.fill("#wl_q","zzz nothing"); await p.waitForTimeout(80);
  ok("search: nothing found says so", /No companies match/.test(await txt(p,"#wlList")));
  await p.fill("#wl_q",""); await p.waitForTimeout(80);
  await p.click('#wlChips [data-v="stale"]'); await p.waitForTimeout(80);
  ok("filter: not reviewed in 6 months", JSON.stringify((await names(p)).map(n=>n.slice(0,4)))==='["Kite","Tarr"]' && await p.evaluate(()=>document.activeElement.matches('#wlChips [data-v="stale"]')));
  await p.click('#wlChips [data-v="likely"]'); await p.waitForTimeout(80);
  ok("filter: likely within a year", JSON.stringify(await names(p))==='["Tarrow Mutual"]');
  await p.click('#wlChips [data-v="mine"]'); await p.waitForTimeout(80);
  ok("filter: I follow (this login follows Tarrow)", JSON.stringify(await names(p))==='["Tarrow Mutual"]');
  ok("chips show counts", /All\s*4/.test(await txt(p,'#wlChips [data-v="all"]')) && /Unknown\s*1/.test(await txt(p,'#wlChips [data-v="unknown"]')));
  await p.click('#wlChips [data-v="all"]'); await p.waitForTimeout(60);
  await p.selectOption("#wl_sort","likely"); await p.waitForTimeout(60);
  ok("sort: likelihood, most likely first", JSON.stringify((await names(p)).map(n=>n.slice(0,4)))==='["Tarr","Call","Nort","Kite"]', await names(p));
  await p.selectOption("#wl_sort","reviewed"); await p.waitForTimeout(60);
  ok("sort: last reviewed, oldest first (never reviewed first)", JSON.stringify((await names(p)).map(n=>n.slice(0,4)))==='["Kite","Tarr","Call","Nort"]', await names(p));
  await p.selectOption("#wl_sort","follower"); await p.waitForTimeout(60);
  ok("sort: follower (no follower last)", JSON.stringify((await names(p)).map(n=>n.slice(0,4)))==='["Call","Tarr","Kite","Nort"]', await names(p));
  await p.selectOption("#wl_sort","name"); await p.waitForTimeout(60);
  ok("searching, filtering and sorting write nothing", (await writes(p)).length===0);

  // ---- 3. One entry: the editor, SNL lookup, Reviewed today, saving only what changed
  await open(p,"w1");
  ok("the editor opens with every field, focus in the name", await p.evaluate(()=>S.drawer.kind==="watch" && document.activeElement.id==="w_name" && ["w_name","w_what","w_why","w_own","w_hq","w_lik","w_web","w_rev","w_bk"].every(i=>!!document.getElementById(i)) && document.querySelectorAll("input[name=wlfol]").length===2));
  ok("inputs have labels and caps", await p.evaluate(()=>["w_name","w_what","w_why","w_own","w_hq","w_web"].every(i=>{ const el=document.getElementById(i); return el.closest("label") && +el.maxLength>0; }) && document.getElementById("w_rev").labels.length===1));
  const lk=await p.$$eval("#wlLk a",a=>a.map(x=>[x.getAttribute("href"),x.target,x.rel,x.dataset.act||""]));
  ok("Open in SNL lookup beside the name: only the name goes, after the #", lk.length===3 && lk[0][0]==="https://lookup.example.test/#statutory?find=Calloway%20Insurance%20Co" && lk.every(([h,t,r,a])=>h.startsWith("https://lookup.example.test/#") && t==="_blank" && /noopener/.test(r) && /noreferrer/.test(r) && !a) && /Open in SNL lookup/.test(await txt(p,"#wlLk")), lk);
  ok("notes: newest first, dated, with who wrote them", /Met the founder/.test(await txt(p,"#wlNotes")) && /Corp Dev 1/.test(await txt(p,"#wlNotes")));
  await p.click('[data-act="wl-today"]');
  ok("Reviewed today fills in today's date", (await p.inputValue("#w_rev"))===TODAY);
  await p.fill("#w_hq","US Midwest and Canada");
  await save(p);
  let e1=await entry(p,"w1");
  ok("save: only the changed fields change; version and who saved", e1.hq==="US Midwest and Canada" && e1.rev===TODAY && e1.v===4 && e1.by==="Corp Dev 2" && e1.upd===TODAY && e1.why===E1.why && JSON.stringify(e1.notes)===JSON.stringify(E1.notes) && JSON.stringify(e1.fol)==='["u2"]', e1);
  let lw=(await writes(p)).filter(l=>l.table==="settings");
  ok("save: one compare-and-set update of the one row", lw.length===1 && lw[0].op==="update" && lw[0].cas && lw[0].matched===1, lw);
  ok("save: the drawer closes, the row is current, the focus is back on the row", await p.evaluate(()=>!S.drawer && !document.querySelector('#wlList tr[data-id="w1"] .stall') && document.activeElement.matches('#wlList tr[data-id="w1"]')));
  await open(p,"w1"); await save(p);
  ok("no changes: nothing written", (await writes(p)).filter(l=>l.table==="settings").length===1 && /No changes/.test(await txt(p,"#toastRoot")));
  await open(p,"w1");
  await p.fill("#w_web","not a web address"); await save(p);
  ok("a bad website is refused, nothing written", (await writes(p)).filter(l=>l.table==="settings").length===1 && /web address/.test(await txt(p,"#toastRoot")) && await p.evaluate(()=>S.drawer && document.activeElement.id==="w_web"));
  await p.fill("#w_web",""); await p.fill("#w_name",""); await save(p);
  ok("a company needs a name", (await writes(p)).filter(l=>l.table==="settings").length===1 && /Give the company a name/.test(await txt(p,"#toastRoot")));
  await p.keyboard.press("Escape"); await p.waitForTimeout(150);
  ok("Escape closes without saving", await p.evaluate(()=>!S.drawer) && (await entry(p,"w1")).name==="Calloway Insurance Co");

  // ---- 4. Notes: add, and the oldest fold into older notes past 30
  await open(p,"w2");
  await p.fill("#w_note","Sponsor hired an adviser."); await p.click('[data-act="wl-note"]'); await p.waitForTimeout(300);
  let e2=await entry(p,"w2");
  ok("add note: dated today, signed, newest first; the box empties", e2.notes.length===1 && e2.notes[0].d===TODAY && e2.notes[0].by==="Corp Dev 2" && e2.notes[0].t==="Sponsor hired an adviser." && (await p.inputValue("#w_note"))==="" && /Sponsor hired an adviser/.test(await txt(p,"#wlNotes")), e2);
  ok("a note doesn't change the entry's version (an open editor elsewhere isn't told it changed)", e2.v===1);
  await p.click('[data-act="wl-note"]'); await p.waitForTimeout(100);
  ok("an empty note is refused", /Write the note first/.test(await txt(p,"#toastRoot")) && (await entry(p,"w2")).notes.length===1);
  await other(p,`const e=doc.items.find(x=>x.id==="w2"); e.notes=Array.from({length:30},(_, i)=>({d:"2026-01-"+String(i%28+1).padStart(2,"0"), by:"Corp Dev 1", t:"Note "+(30-i)})); e.older="2025 line";`);
  await p.fill("#w_note","Newest note."); await p.click('[data-act="wl-note"]'); await p.waitForTimeout(300);
  e2=await entry(p,"w2");
  ok("past 30 notes: the oldest folds into older notes (dated, signed), newest first", e2.notes.length===30 && e2.notes[0].t==="Newest note." && e2.notes[29].t==="Note 2" && /^\d{1,2} Jan 2026, Corp Dev 1: Note 1\n2025 line$/.test(e2.older), {n:e2.notes.length, last:e2.notes[29], older:e2.older});
  ok("older notes show folded under the list", await p.evaluate(()=>!!document.querySelector("#wlNotes details.wlolder")) && /Older notes/.test(await txt(p,"#wlNotes summary")));
  await other(p,`const e=doc.items.find(x=>x.id==="w2"); e.older="x".repeat(1490);`);
  await p.fill("#w_note","One more."); await p.click('[data-act="wl-note"]'); await p.waitForTimeout(300);
  e2=await entry(p,"w2");
  ok("older notes are capped (the oldest text drops off the end)", e2.older.length===1500 && /^\d{1,2} Jan 2026, Corp Dev 1: Note 2\n/.test(e2.older), e2.older.length);
  await p.keyboard.press("Escape"); await p.waitForTimeout(150);

  // ---- 5. Add a company
  await p.click('#view [data-act="wl-new"]'); await p.waitForSelector("#wlForm");
  ok("new: an empty form, last reviewed today, focus in the name", await p.evaluate(t=>document.activeElement.id==="w_name" && document.getElementById("w_rev").value===t && /New company/.test(document.getElementById("drTitle").textContent) && !document.querySelector('[data-act="wl-deal"]') && !document.querySelector('[data-act="wl-rm"]'), TODAY));
  await p.fill("#w_name","Calloway Insurance"); await p.waitForTimeout(400);
  ok("new: says when the name is already on the watchlist or already a deal (never blocks)", /Already on the watchlist: Calloway Insurance Co/.test(await txt(p,"#wlSame")));
  await p.fill("#w_name","Linden Specialty Group"); await p.waitForTimeout(400);
  ok("…and when it's already a deal", /Already a deal: Project Harbor/.test(await txt(p,"#wlSame")));
  await p.fill("#w_name","Osprey Example Underwriters"); await p.fill("#w_what","Program administrator, marine"); await p.fill("#w_web","osprey.example.test"); await p.selectOption("#w_bk","b2"); await p.check('input[name=wlfol][value="u1"]');
  await save(p);
  const rowNow=await wrow(p), added=rowNow.doc.items.find(e=>e.name==="Osprey Example Underwriters");
  ok("new: saved with only the fields filled in (empty ones left out), added today, by this login", added && /^w[a-z0-9]+$/.test(added.id) && added.what==="Program administrator, marine" && added.web==="https://osprey.example.test/" && added.bk==="b2" && JSON.stringify(added.fol)==='["u1"]' && added.add===TODAY && added.rev===TODAY && added.by==="Corp Dev 2" && added.v===1 && !("why" in added) && !("own" in added) && !("lik" in added) && !("notes" in added), added);
  ok("new: in the list, focused, and said", await p.evaluate(id=>document.activeElement.matches(`#wlList tr[data-id="${id}"]`), added.id) && /Added Osprey Example Underwriters/.test(await txt(p,"#wlLive")));
  ok("the Deals link counts it", /5$/.test(await p.evaluate(()=>wlBtnHTML().replace(/<[^>]+>/g,""))));

  // ---- 6. Remove, Undo, Recently removed, Put back
  await open(p,"w3");
  await p.click('[data-act="wl-rm"]'); await p.waitForTimeout(60);
  ok("remove asks first, focus on Keep", /Remove Northwind Holdings from the watchlist\?/.test(await txt(p,"#drawerRoot .drawer-f")) && await p.evaluate(()=>document.activeElement.dataset.act==="wl-rm-no"));
  await p.click('[data-act="wl-rm-no"]'); await p.waitForTimeout(40);
  ok("Keep goes back", !!(await p.$('[data-act="wl-rm"]')) && !!(await entry(p,"w3")));
  await p.click('[data-act="wl-rm"]'); await p.click('[data-act="wl-rm-yes"]'); await p.waitForTimeout(300);
  let r6=await wrow(p);
  ok("removed: off the list, kept in the row's removed list with when and who", !r6.doc.items.some(e=>e.id==="w3") && r6.doc.removed[0].id==="w3" && r6.doc.removed[0].rm.d===TODAY && r6.doc.removed[0].rm.by==="Corp Dev 2" && r6.doc.removed[0].name==="Northwind Holdings", r6.doc.removed);
  ok("removed: an Undo line, focused", /Removed Northwind Holdings\.\s*Undo/.test(await txt(p,"#wlLive")) && await p.evaluate(()=>document.activeElement.id==="wlUndo") && !(await p.$('#wlList tr[data-id="w3"]')));
  await shot(p,"watch-undo-desk.png");
  await p.click("#wlUndo"); await p.waitForTimeout(300);
  r6=await wrow(p);
  ok("Undo puts it back as it was", r6.doc.items.some(e=>e.id==="w3" && e.name==="Northwind Holdings" && e.lik==="unlikely" && !("rm" in e)) && !r6.doc.removed.length && /back on the watchlist/.test(await txt(p,"#wlLive")) && await p.evaluate(()=>document.activeElement.matches('#wlList tr[data-id="w3"]')));
  await open(p,"w4"); await p.click('[data-act="wl-rm"]'); await p.click('[data-act="wl-rm-yes"]'); await p.waitForTimeout(300);
  await p.click('[data-act="wl-fold"][data-k="removed"]'); await p.waitForTimeout(60);
  ok("Recently removed: folded, opens, lists who removed what", (await p.getAttribute('[data-act="wl-fold"][data-k="removed"]',"aria-expanded"))==="true" && /removed .*by Corp Dev 2/.test(await txt(p,".wlfold .wll")) && !!(await p.$('[data-act="wl-restore"][data-id="w4"]')));
  await shot(p,"watch-removed-desk.png",true);
  await p.click('[data-act="wl-restore"][data-id="w4"]'); await p.waitForTimeout(300);
  ok("Put back from Recently removed", (await wrow(p)).doc.items.some(e=>e.id==="w4") && !(await wrow(p)).doc.removed.length);
  await other(p,`doc.removed=Array.from({length:20},(_, i)=>({id:"r"+i, name:"Gone "+i, rm:{d:"2026-01-01", by:"Corp Dev 1"}}));`);
  await p.evaluate(()=>wlLoad()); await p.waitForTimeout(150);
  await open(p,"w4"); await p.click('[data-act="wl-rm"]'); await p.click('[data-act="wl-rm-yes"]'); await p.waitForTimeout(300);
  r6=await wrow(p);
  ok("the removed list keeps the last 20", r6.doc.removed.length===20 && r6.doc.removed[0].id==="w4" && !r6.doc.removed.some(e=>e.id==="r19"), r6.doc.removed.map(e=>e.id));
  await p.click("#wlUndo"); await p.waitForTimeout(300);
  await p.close();

  // ---- 7. Start a deal from an entry
  p=await pg();
  await open(p,"w1");
  await p.fill("#w_hq","Changed"); await p.click('[data-act="wl-deal"]'); await p.waitForTimeout(100);
  ok("Start a deal with unsaved changes: asks to save first", /Save or cancel/.test(await txt(p,"#toastRoot")) && await p.evaluate(()=>S.drawer.kind==="watch"));
  await p.keyboard.press("Escape"); await p.waitForTimeout(150);
  await open(p,"w1");
  const w0=(await writes(p)).length;
  await p.click('[data-act="wl-deal"]'); await p.waitForSelector("#dealForm"); await p.waitForTimeout(150);
  const f=await p.evaluate(()=>Object.fromEntries(["f_codename","f_target","f_type","f_track","f_sector","f_ownership","f_hq","f_website","f_ceoSummary","f_business"].map(i=>[i,document.getElementById(i).value]).concat([["bk",[...document.querySelectorAll("input[name=bk]:checked")].map(x=>x.value)]])));
  ok("the new deal form, filled in from the entry", f.f_codename==="" && f.f_target==="Calloway Insurance Co" && f.f_type==="MGA / program" && f.f_track==="Add" && f.f_sector==="E&S casualty" && f.f_ownership==="Founder-owned" && f.f_hq==="US Midwest" && f.f_website==="https://calloway.example.test/" && f.f_ceoSummary===E1.why && f.f_business===E1.what && JSON.stringify(f.bk)==='["b1"]', f);
  ok("the form says where it came from", /Started from the watchlist entry Calloway Insurance Co\. Nothing is saved until you create the deal/.test(await txt(p,"#wlDup")) && await p.evaluate(()=>document.activeElement.id==="f_codename"));
  ok("opening it saved nothing", (await writes(p)).length===w0);
  await p.keyboard.press("Escape"); await p.waitForTimeout(150);
  ok("cancelling saves nothing and leaves the entry as it was", (await writes(p)).length===w0 && !(await entry(p,"w1")).deal);
  await open(p,"w1"); await p.click('[data-act="wl-deal"]'); await p.waitForSelector("#dealForm");
  await p.fill("#f_codename","Project Lumen"); await p.click('[data-act="save-deal"]'); await p.waitForTimeout(800);
  const deal=await p.evaluate(()=>Object.values(window.__mock.store.deals).map(r=>({id:r.id,...r.doc})).find(d=>d.codename==="Project Lumen"));
  e1=await entry(p,"w1");
  ok("the deal is created as a typed deal would be", deal && deal.target==="Calloway Insurance Co" && deal.type==="MGA / program" && deal.ceoSummary===E1.why && JSON.stringify(deal.bankerIds)==='["b1"]' && deal.stage==="Screening", deal);
  ok("…and the entry is marked with the deal", e1.deal && e1.deal.id===deal.id && e1.deal.cn==="Project Lumen" && e1.deal.d===TODAY, e1.deal);
  ok("the alert prompt still follows the new deal", await p.evaluate(()=>S.drawer && S.drawer.kind==="alert-prompt"));
  await p.evaluate(()=>closeDrawer()); await p.waitForTimeout(150);
  ok("it leaves the list for a folded Became deals", !(await p.$('#wlList tr[data-id="w1"]')) && /Became deals\s*1/.test(await txt(p,'[data-act="wl-fold"][data-k="became"]')) && (await p.getAttribute('[data-act="wl-fold"][data-k="became"]',"aria-expanded"))==="false");
  await p.click('[data-act="wl-fold"][data-k="became"]'); await p.waitForTimeout(60);
  ok("Became Project Lumen, with a link to the deal", /Calloway Insurance Co\s*Became Project Lumen on/.test(await txt(p,".wlfold .wll")) && (await p.getAttribute(".wlfold .wll a","href"))==="#deal/"+deal.id);
  await shot(p,"watch-became-desk.png",true);
  await p.click(".wlfold .wll a"); await p.waitForTimeout(300);
  ok("the link opens the deal over the watchlist", await p.evaluate(id=>S.view==="watchlist" && S.drawer && S.drawer.id===id, deal.id));
  await p.keyboard.press("Escape"); await p.waitForTimeout(200);
  ok("closing it comes back to the watchlist", await p.evaluate(()=>location.hash==="#watchlist" && S.view==="watchlist" && !S.drawer));
  await p.click('.wlfold .wlgo'); await p.waitForTimeout(100);
  ok("a became entry still opens, says so, and has no Start a deal", /Became Project Lumen/.test(await txt(p,"#drawerRoot .wlbecame")) && !(await p.$('[data-act="wl-deal"]')));
  await p.keyboard.press("Escape"); await p.waitForTimeout(150);

  // ---- 8. "On the watchlist" on the new deal form
  await p.evaluate(()=>{ location.hash="#deals"; }); await p.waitForTimeout(200);
  await p.click('#view button[data-act="new-deal"]'); await p.waitForSelector("#dealForm");
  await p.fill("#f_target","Tarrow Mutual Insurance Company"); await p.waitForTimeout(400);
  ok("a target like a watchlist entry: On the watchlist, with why", /On the watchlist: Tarrow Mutual: Sponsor has held it six years\./.test(await txt(p,"#wlDup")));
  ok("its link opens the entry in a new tab", await p.evaluate(()=>{ const a=document.querySelector("#wlDup a"); return a.target==="_blank" && /noopener/.test(a.rel) && a.getAttribute("href").endsWith("#watchlist/w2"); }));
  ok("the target describes itself by the note", await p.evaluate(()=>document.getElementById("f_target").getAttribute("aria-describedby").split(" ").includes("wlDup")));
  await p.fill("#f_target","Calloway Insurance Co"); await p.waitForTimeout(400);
  ok("an entry that already became a deal isn't offered again", !/On the watchlist/.test(await txt(p,"#wlDup")));
  await p.fill("#f_target","Mutual"); await p.waitForTimeout(400);
  ok("careful matching: a common word alone doesn't match", !/On the watchlist/.test(await txt(p,"#wlDup")));
  await p.fill("#f_target","Northwind"); await p.waitForTimeout(400);
  ok("matches as Tidy up does (whole words, five letters or more)", /On the watchlist: Northwind Holdings/.test(await txt(p,"#wlDup")));
  await p.fill("#f_codename","Project Wren"); const before=(await writes(p)).filter(l=>l.table==="settings").length;
  await p.click('[data-act="save-deal"]'); await p.waitForTimeout(700);
  ok("never blocks saving, and a typed deal marks nothing", await p.evaluate(()=>Object.values(window.__mock.store.deals).some(r=>r.doc.codename==="Project Wren")) && (await writes(p)).filter(l=>l.table==="settings").length===before && !(await entry(p,"w3")).deal);
  await p.evaluate(()=>closeDrawer()); await p.waitForTimeout(100);
  await p.goto(BASE+"#watchlist/w2"); await p.waitForTimeout(600);
  ok("#watchlist/<id> opens that entry, and the address settles on #watchlist", await p.evaluate(()=>S.view==="watchlist" && S.drawer && S.drawer.kind==="watch" && S.drawer.id==="w2" && location.hash==="#watchlist"));
  await p.keyboard.press("Escape"); await p.waitForTimeout(150);
  await p.goto(BASE+"#watchlist/nope"); await p.waitForTimeout(600);
  ok("an entry that isn't there: a note, no drawer", await p.evaluate(()=>S.view==="watchlist" && !S.drawer) && /isn't on the watchlist/.test(await txt(p,"#toastRoot")));

  // ---- 9. Quick find: a fourth group
  await p.click("#findBtn"); await p.fill("#qf_q","sponsor"); await p.waitForTimeout(150);
  ok("Quick find: a Watchlist group (matched on why)", /Watchlist\s*1/.test(await txt(p,"#qfg_watch")) && /Tarrow Mutual/.test(await txt(p,"#qfBody")) && /Why: Sponsor/.test(await txt(p,"#qfBody")));
  await p.fill("#qf_q","calloway"); await p.waitForTimeout(150);
  ok("Quick find: a became entry says so", /Became Project Lumen/.test(await txt(p,"#qfBody")));
  await p.fill("#qf_q","tarrow"); await p.waitForTimeout(150);
  await p.keyboard.press("Enter"); await p.waitForTimeout(500);
  ok("Quick find: opening it shows the entry on the Watchlist", await p.evaluate(()=>S.view==="watchlist" && S.drawer && S.drawer.id==="w2" && !S.qf));
  await p.keyboard.press("Escape"); await p.waitForTimeout(150);
  ok("…and closing returns to Find", await p.evaluate(()=>document.activeElement.id==="findBtn"));
  await p.click("#findBtn"); await p.fill("#qf_q","zzz"); await p.waitForTimeout(150);
  ok("Quick find says the watchlist was searched", /Also the watchlist/.test(await txt(p,"#qfBody")));
  await p.keyboard.press("Escape");
  await p.close();

  // ---- 10. Two people at once (one row, compare-and-set, entry by entry)
  p=await pg();
  await p.click('#view [data-act="wl-new"]'); await p.fill("#w_name","Summit Example Re");
  await otherBetween(p,`doc.items.push({id:"wo1", name:"Lumen Example Group", v:1, by:"Corp Dev 1"});`);
  await save(p);
  let rc=await wrow(p), lc=(await writes(p)).filter(l=>l.table==="settings");
  ok("two people adding at once: both entries kept (the first write missed and was retried)", rc.doc.items.some(e=>e.name==="Summit Example Re") && rc.doc.items.some(e=>e.id==="wo1") && lc.length===2 && lc[0].matched===0 && lc[1].matched===1, lc);
  ok("…and both show", JSON.stringify(await names(p)).includes("Lumen Example Group"));
  await open(p,"w1"); await p.fill("#w_what","E&S casualty MGA, about $160M premium");
  await otherBetween(p,`doc.items.find(x=>x.id==="w2").hq="Boston area"; doc.items.find(x=>x.id==="w2").v=2;`);
  await save(p);
  rc=await wrow(p);
  ok("editing different entries at once: both kept", rc.doc.items.find(e=>e.id==="w1").what==="E&S casualty MGA, about $160M premium" && rc.doc.items.find(e=>e.id==="w2").hq==="Boston area");
  ok("…with no word of a clash", /^Saved/.test(await txt(p,"#toastRoot")));
  await open(p,"w2"); await p.fill("#w_own","Example Capital, sale process rumoured");
  await other(p,`const e=doc.items.find(x=>x.id==="w2"); e.own="Example Capital (fund III)"; e.why="Fund ends next year."; e.v=3; e.by="Corp Dev 1";`);
  await save(p);
  rc=await wrow(p); let w2=rc.doc.items.find(e=>e.id==="w2");
  ok("the same entry, same field: the later save is kept; their other change too", w2.own==="Example Capital, sale process rumoured" && w2.why==="Fund ends next year." && w2.v===4, w2);
  ok("…and it says so", /Corp Dev 1 also changed owner or ownership while you had it open\. Your later save is kept for that field; their other changes are kept too\./.test(await txt(p,"#wlLive")), await txt(p,"#wlLive"));
  await open(p,"w2"); await p.selectOption("#w_lik","possible");
  await other(p,`const e=doc.items.find(x=>x.id==="w2"); e.hq="New York area"; e.v=5; e.by="Corp Dev 1";`);
  await save(p);
  w2=(await wrow(p)).doc.items.find(e=>e.id==="w2");
  ok("the same entry, different fields: both kept, and said", w2.lik==="possible" && w2.hq==="New York area" && /Corp Dev 1 had also edited it; their changes are kept with yours/.test(await txt(p,"#wlLive")), w2);
  await open(p,"w3"); await p.selectOption("#w_lik","likely");
  await other(p,`const i=doc.items.findIndex(x=>x.id==="w3"); const [e]=doc.items.splice(i,1); doc.removed.unshift({...e, rm:{d:"2026-01-01", by:"Corp Dev 1"}});`);
  await save(p);
  rc=await wrow(p);
  ok("removed by someone while you edit: your save puts it back, and says so", rc.doc.items.some(e=>e.id==="w3" && e.lik==="likely" && !e.rm) && !rc.doc.removed.some(e=>e.id==="w3") && /someone had removed it while you were editing/.test(await txt(p,"#wlLive")));
  await open(p,"w4"); await p.fill("#w_note","A note on a removed entry.");
  await other(p,`doc.items=doc.items.filter(x=>x.id!=="w4");`);
  await p.click('[data-act="wl-note"]'); await p.waitForTimeout(300);
  ok("a note on an entry someone removed is refused politely", /Someone has removed this company/.test(await txt(p,"#toastRoot")) && !(await wrow(p)).doc.items.some(e=>e.id==="w4"));
  await p.keyboard.press("Escape"); await p.waitForTimeout(100);
  await other(p,`doc.items.push({id:"wo2", name:"Heron Example Mutual", v:1});`);
  await p.evaluate(()=>{ window.dispatchEvent(new Event("focus")); }); await p.waitForTimeout(250);
  ok("someone else's save shows when you come back to the tab (no reload)", JSON.stringify(await names(p)).includes("Heron Example Mutual"));
  await p.close();
  // The row doesn't exist yet and someone else creates it first
  p=await pg({seed:SEED.filter(s=>s[1]!=="watchlist")});
  ok("no row yet: the examples show", /No companies yet/.test(await txt(p,"#wlBanner")) && (await p.$$("#wlList .ex")).length===4);
  await p.evaluate(()=>{ const orig=S.sb.from; S.sb.from=t=>{ const q=orig(t); if(t==="settings"){ const ins=q.insert; q.insert=rows=>{ if(!window.__raced){ window.__raced=1; window.__mock.seed("settings","watchlist",{items:[{id:"wo3", name:"Ibis Example Holdings", v:1}]}); } return ins(rows); }; } return q; }; });
  await p.click('#wlBanner [data-act="wl-new"]'); await p.fill("#w_name","Quill Example Co"); await save(p);
  rc=await wrow(p);
  ok("two people creating the row at once: both entries kept", rc.doc.items.map(e=>e.name).sort().join("|")==="Ibis Example Holdings|Quill Example Co", rc.doc.items);
  ok("the examples go once there's a real entry", (await p.$$("#wlList .ex")).length===0 && !/No companies yet/.test(await txt(p,"#view")));
  await p.close();

  // ---- 11. Caps: entries, fields, the row's size
  const many=Array.from({length:300},(_, i)=>({id:"m"+i, name:"Example Co "+i, v:1}));
  p=await pg({seed:[...SEED.filter(s=>s[1]!=="watchlist"), ["settings","watchlist",{items:many,removed:[]}]]});
  await p.click('#view [data-act="wl-new"]'); await p.fill("#w_name","One too many"); await save(p);
  ok("300 entries: a new one is refused politely, nothing written", /holds up to 300 companies/.test(await txt(p,"#toastRoot")) && (await writes(p)).filter(l=>l.table==="settings").length===0 && await p.evaluate(()=>!!S.drawer));
  await p.keyboard.press("Escape");
  ok("300 entries: the list draws", (await p.$$("#wlList tr[data-act=wl-open]")).length===300 && await noScroll(p));
  await p.close();
  const big=Array.from({length:60},(_, i)=>({id:"g"+i, name:"Example Group "+i, why:"y".repeat(780), v:1}));
  p=await pg({seed:[...SEED.filter(s=>s[1]!=="watchlist"), ["settings","watchlist",{items:big,removed:[{id:"gr", name:"Old one", why:"z".repeat(700), rm:{d:"2026-01-01",by:"Corp Dev 1"}}]}]]});
  ok("the size estimate is on the generous side of Postgres's own (the table refuses 64 KB)", await p.evaluate(()=>{ const d=wlDoc(), j=JSON.stringify(d); return wlBytes(d,true)>j.length && wlBytes(d,true)<65536; }));
  // Someone fills the row to just under the page's limit
  const fill=`const e=doc.items[59]; e.older=""; let n=59900-wlBytes(wlDocOf(doc),true); e.older="p".repeat(Math.max(0,n)); while(wlBytes(wlDocOf(doc),true)>59900) e.older=e.older.slice(1);`;
  await other(p,fill); await p.evaluate(()=>wlLoad()); await p.waitForTimeout(150);
  await open(p,"g0"); await p.fill("#w_what","x".repeat(200)); await save(p);
  let rb=await wrow(p);
  ok("near full: the oldest recently removed entry makes room first", !rb.doc.removed.length && rb.doc.items[0].what.length===160, rb.doc.removed.length);
  await other(p,fill); await p.evaluate(()=>wlLoad()); await p.waitForTimeout(150);
  const nw=(await writes(p)).filter(l=>l.table==="settings").length;
  await open(p,"g1"); await p.fill("#w_what","q".repeat(160)); await save(p);
  ok("full: a save that would grow the row is refused politely, nothing written", /The watchlist is full/.test(await txt(p,"#toastRoot")) && (await wrow(p)).doc.items[1].what===undefined && (await writes(p)).filter(l=>l.table==="settings").length===nw && await p.evaluate(()=>!!S.drawer));
  await p.keyboard.press("Escape"); await p.waitForTimeout(100);
  await open(p,"g2"); await p.click('[data-act="wl-rm"]'); await p.click('[data-act="wl-rm-yes"]'); await p.waitForTimeout(300);
  ok("full: removing still works", !(await wrow(p)).doc.items.some(e=>e.id==="g2"));
  ok("every saved row stayed under the table's limit", await p.evaluate(()=>wlBytes(window.__mock.row("settings","watchlist").doc,true)<=60000));
  await p.close();

  // ---- 12. Odd and old stored rows
  const odd={items:[null, 7, "x", {name:"No id"}, {id:"o1"}, {id:"o2", name:42, lik:"certain", fol:"u1", notes:"text", deal:"nope", rev:"yesterday", web:"javascript:alert(1)", bk:"gone"}, {id:"o3", name:"Fine Example", notes:[null,{t:""},{d:"bad",by:5,t:"Kept"}]}], removed:"x", extra:{keep:true}};
  p=await pg({seed:[...SEED.filter(s=>s[1]!=="watchlist"), ["settings","watchlist",odd]]});
  ok("odd stored values: the list draws what it can", JSON.stringify(await names(p))==='["42","Fine Example","Unnamed company"]', await names(p));
  await open(p,"o2");
  ok("odd values read safely (unknown likelihood, a missing banker, an unsafe website)", await p.evaluate(()=>document.getElementById("w_lik").value==="" && /no longer in the CRM/.test(document.getElementById("w_bk").selectedOptions[0].textContent) && document.getElementById("w_rev").value===""));
  await p.fill("#w_hq","Somewhere"); await p.fill("#w_web",""); await save(p);
  const ro=(await wrow(p)).doc;
  ok("saving keeps the other entries and fields as they were", ro.extra.keep===true && ro.items.length===3 && ro.items.find(e=>e.id==="o2").hq==="Somewhere" && ro.items.find(e=>e.id==="o2").bk==="gone" && Array.isArray(ro.removed), ro);
  await p.keyboard.press("Escape");
  await open(p,"o3");
  ok("notes without text are skipped; an undated note reads n/d", /n\/d\s*Someone\s*Kept|n\/d.*Kept/.test(await txt(p,"#wlNotes")), await txt(p,"#wlNotes"));
  await p.keyboard.press("Escape");
  await p.evaluate(()=>{ location.hash="#deals"; }); await p.waitForTimeout(200);
  await p.click('#view tr[data-id="d2"] td:first-child',{position:{x:6,y:6}}); await p.waitForTimeout(250); await p.fill("#f_nextStep","Call the seller"); await p.click('[data-act="save-deal"]'); await p.waitForTimeout(500);
  const d2=await p.evaluate(()=>window.__mock.doc("deals","d2"));
  ok("old deals are untouched by the feature (no new field on a deal)", d2.nextStep==="Call the seller" && !Object.keys(d2).some(k=>/watch|wl/i.test(k)), Object.keys(d2));
  await p.close();
  p=await pg({seed:[...SEED.filter(s=>s[1]!=="watchlist"), ["settings","watchlist",{items:"not a list"}]]});
  ok("a row with no list at all: the examples show, nothing breaks", (await p.$$("#wlList .ex")).length===4);
  await p.close();

  // ---- 13. Example data and an empty tracker; no settings table
  p=await pg({seed:[]});
  ok("empty tracker: the Deals link is there, example rows on the Watchlist", (await p.$$("#wlList .ex")).length===4 && /No companies yet/.test(await txt(p,"#wlBanner")) && !!(await p.$('#wlBanner [data-act="wl-new"]')));
  await open(p,"xw1");
  ok("an example opens read only, marked, with nothing to edit", await p.evaluate(()=>S.drawer.kind==="watch" && !S.drawer.edit && !document.querySelector("#drawerRoot input, #drawerRoot textarea, #drawerRoot select") && /Example/.test(document.getElementById("drTitle").textContent) && /not saved anywhere/.test(document.querySelector("#drawerRoot").textContent)));
  ok("an example's Start a deal and Remove aren't offered", !(await p.$('[data-act="wl-deal"]')) && !(await p.$('[data-act="wl-rm"]')));
  await shot(p,"watch-example-desk.png");
  await p.keyboard.press("Escape");
  ok("example rows are never written", (await writes(p)).length===0);
  await p.click('#view [data-act="wl-new"] >> nth=0'); await p.fill("#w_name","First Example Co"); await save(p);
  ok("empty tracker: adding the first real company works", (await wrow(p)).doc.items.length===1 && (await p.$$("#wlList .ex")).length===0);
  await p.close();
  p=await pg({seed:SEED});
  await p.evaluate(()=>{ window.__noSettings=true; S.settings=undefined; return loadSettings(); }); await p.waitForTimeout(200);
  ok("no settings table: says what's needed, shows examples, offers no adding", /needs the settings table/.test(await txt(p,"#wlBanner")) && !(await p.$('#view [data-act="wl-new"]')) && (await p.$$("#wlList .ex")).length===4);
  await p.close();

  // ---- 14. The CEO: no link, no view, nothing written, nothing found
  p=await pg({ceo:true});
  ok("CEO: #watchlist falls back to the CEO view", await p.evaluate(()=>S.view==="ceo") && !(await p.$("#wlTitle")) && !(await p.$("#wlBtn")));
  ok("CEO: no trace of the list anywhere on the page", !NAMES.test(await p.evaluate(()=>document.body.innerText)) && !/Watchlist/.test(await txt(p,"#view")));
  await p.evaluate(()=>{ location.hash="#watchlist/w1"; }); await p.waitForTimeout(250);
  ok("CEO: an entry's address opens nothing", await p.evaluate(()=>S.view==="ceo" && !S.drawer));
  ok("CEO: the actions do nothing", await p.evaluate(async()=>{ for(const a of ["wl-new","wl-open","wl-save","wl-rm-yes","wl-restore"]){ const b=document.createElement("button"); b.dataset.act=a; b.dataset.id="w1"; document.body.appendChild(b); b.click(); b.remove(); }
    await new Promise(r=>setTimeout(r,200)); return !S.drawer && window.__mock.log.filter(l=>l.op!=="select").length===0; }));
  await p.click("#findBtn"); await p.fill("#qf_q","tarrow"); await p.waitForTimeout(150);
  ok("CEO: Quick find has no Watchlist group", !(await p.$("#qfg_watch")) && !/Tarrow Mutual|Also the watchlist/.test(await txt(p,"#qfBody")));
  await p.keyboard.press("Escape");
  ok("CEO: nothing written", (await writes(p)).length===0);
  await p.close();

  // ---- 15. Kept out of everything else
  p=await pg({hash:"#ceo"});
  ok("not on the CEO view (Corp Dev looking at it)", !NAMES.test(await txt(p,"#view")));
  await p.evaluate(()=>{ location.hash="#insights"; }); await p.waitForTimeout(250);
  ok("not in Insights", !NAMES.test(await txt(p,"#view")));
  await p.evaluate(()=>{ location.hash="#ceo"; setCeoMode("slide"); render(); }); await p.waitForTimeout(150);
  ok("not on the pipeline slide", !NAMES.test(await txt(p,"#view")));
  await p.evaluate(()=>{ setCeoMode("dash"); });
  ok("not in the Copilot brief", await p.evaluate(()=>!/Calloway Insurance|Tarrow Mutual|Northwind Holdings|watchlist/i.test(copilotBrief())));
  await p.evaluate(()=>{ location.hash="#deals"; }); await p.waitForTimeout(250);
  const [csvDl]=await Promise.all([p.waitForEvent("download"), p.click('button[data-act="export"]')]);
  const csv=fs.readFileSync(await csvDl.path(),"utf8");
  ok("not in the CSV", !NAMES.test(csv) && csv.includes("Project Harbor"));
  ok("not in the Deals table or its counts", !NAMES.test(await txt(p,"#view table")) && /2 deals shown|1 deal shown/.test(await txt(p,"#view .source")));
  ok("nothing kept in the browser's storage", await p.evaluate(()=>!JSON.stringify({...localStorage, ...sessionStorage}).match(/Calloway|Tarrow|watchlist/i)));
  await p.close();

  // ---- 16. Phone
  p=await pg({vp:{width:390,height:844}, hash:"#deals"});
  ok("phone: no Watchlist tab, no sideways page scroll; the Watchlist link is in the toolbar", await p.isVisible("#wlBtn") && !(await p.$('nav.tabs a[data-view="watchlist"]')) && await noScroll(p));   // the tab row itself scrolls on a phone since Year in review and Market deals became tabs (tabs.test.cjs)
  await p.click("#wlBtn"); await p.waitForTimeout(250);
  ok("phone: the list as cards, no sideways scroll", await noScroll(p) && await p.evaluate(()=>getComputedStyle(document.querySelector("#wlList thead")).display==="none"));
  ok("phone: followers and contact on the card", /Followed by Corp Dev 1 · Contact: Ann Lee/.test(await txt(p,'#wlList tr[data-id="w1"] .mob')));
  await shot(p,"watch-list-phone.png");
  await open(p,"w1");
  ok("phone: the editor, no sideways scroll", await noScroll(p) && await p.evaluate(()=>{ const d=document.querySelector("#drawerRoot .drawer-b"); return d.scrollWidth<=d.clientWidth+1; }));
  await shot(p,"watch-edit-phone.png");
  await p.click('[data-act="wl-rm"]'); await p.waitForTimeout(60);
  ok("phone: the remove question fits", await p.evaluate(()=>{ const d=document.querySelector("#drawerRoot .drawer-f"); return d.scrollWidth<=d.clientWidth+1; }));
  await p.click('[data-act="wl-rm-no"]');
  await p.click('[data-act="wl-deal"]'); await p.waitForSelector("#dealForm"); await p.waitForTimeout(200);
  ok("phone: the started deal form, no sideways scroll", await noScroll(p) && await p.evaluate(()=>{ const d=document.querySelector("#drawerRoot .drawer-b"); return d.scrollWidth<=d.clientWidth+1; }));
  await p.evaluate(()=>document.getElementById("wlDup").scrollIntoView({block:"center"}));
  await shot(p,"watch-startdeal-phone.png");
  await p.keyboard.press("Escape"); await p.waitForTimeout(150);
  await p.click('[data-act="wl-fold"][data-k="removed"]').catch(()=>{});
  ok("phone: still no sideways scroll", await noScroll(p));
  await p.close();
  p=await pg();
  await open(p,"w1"); await shot(p,"watch-edit-desk.png");
  await p.close();

  ok("nothing reached the console about the list", !logs.some(l=>/watchlist|Calloway|Tarrow/i.test(l)), logs.filter(l=>/watchlist|Calloway|Tarrow/i.test(l)));
  ok("no stray requests (no third party, no function); the list goes only to the settings table", stray.length===0 && !reqs.some(u=>u.includes("/functions/v1/") && !/\/functions\/v1\/league /.test(u)), stray);
  ok("no page errors", errs.length===0, errs);
  console.log(`${pass} passed, ${fail} failed`); await b.close(); process.exit(fail?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
