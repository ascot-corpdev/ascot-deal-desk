// The deal lead hidden at the owner's request (SHOW_DEAL_LEAD off in web/index.html): every place a person would see a
// deal's lead leaves it out cleanly (the editor, the Deals table and its phone line, the board, the read-only view,
// meeting mode's tiles, the CEO view's Next 90 days list, Compare deals, the one-pager, the board pack's deal slides, the calendar file, the Copilot
// brief, the change history, Tidy up), stored values are kept (a save leaves the lead as it was; Paste a deal stores a
// Lead or Owner row without a word), Quick find still finds it, the CSV keeps its column, the Team tab's rule still
// reads it, and switching it on brings every place back. Desk and phone widths. Every deal and person here is made up.
const OUTDIR=require("path").join(__dirname,"../out"); require("fs").mkdirSync(OUTDIR,{recursive:true});
const { chromium } = require("playwright"); const fs=require("fs"), path=require("path"), cp=require("child_process");
const WEB=path.join(__dirname,"../../web"); const MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8"); const BASE="http://localhost:8123/";
const PPTX=fs.readFileSync(path.join(__dirname,"../../node_modules/pptxgenjs/dist/pptxgen.bundle.js"),"utf8");
const SHOTS=process.env.HL_SHOTS||path.join(__dirname,"../out/shots");
const PAGE=fs.readFileSync(WEB+"/index.html","utf8");
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };

const NOW=Date.parse("2026-12-01T12:00:00Z"), DAY=86400000, iso=ms=>new Date(ms).toISOString().slice(0,10);
const SEED=[
  ["deals","d1",{codename:"Project Lumen",target:"Calloway Insurance Co",type:"Acquisition",sector:"Specialty casualty",stage:"LOI",priority:"High",origin:"Banker-led",lead:"Avery Example",
    ev:120,gwp:80,equity:60,netIncome:10,stake:100,nextStep:"Bid letter to the seller",nextStepDate:iso(NOW+20*DAY),ceoSummary:"A short summary for the CEO.",keyRisks:"Reserve adequacy.",
    bankerIds:[],links:[],createdAt:NOW-80*DAY,updatedAt:NOW-DAY,stageSince:NOW-12*DAY}],
  ["deals","d2",{codename:"Project Summit",target:"Tarrow Mutual",type:"Acquisition",stage:"Diligence",priority:"Medium",lead:"Blake Sample",ev:300,gwp:150,equity:120,netIncome:12,
    nextStep:"Reserve review",nextStepDate:iso(NOW+5*DAY),ceoSummary:"Another summary.",bankerIds:[],links:[],createdAt:NOW-100*DAY,updatedAt:NOW-DAY,stageSince:NOW-30*DAY}],
  ["deals","d3",{codename:"Project Cedar",target:"Northwind Holdings",type:"MGA / program",stage:"Screening",priority:"Low",lead:"",ev:40,nextStep:"Intro call",nextStepDate:iso(NOW+9*DAY),
    ceoSummary:"s",bankerIds:[],links:[],createdAt:NOW-40*DAY,updatedAt:NOW-DAY}]];
const LEADS=/Avery Example|Blake Sample/;

(async()=>{
  fs.mkdirSync(SHOTS,{recursive:true});
  const b=await chromium.launch(); const errs=[], stray=[];
  async function pg(opts={}){
    const phone=!!opts.vp && opts.vp.width<700;
    const ctx=await b.newContext({viewport:opts.vp||{width:1440,height:900}, acceptDownloads:true, timezoneId:"UTC", locale:"en-GB", ...(phone?{isMobile:true, hasTouch:true}:{})});
    const p=await ctx.newPage(); p.on("pageerror",e=>errs.push(String(e)));
    await ctx.route("**/*",r=>{ const u=r.request().url();
      if(u.includes("/functions/v1/")) return r.fulfill({status:404,contentType:"application/json",body:'{"code":"NOT_FOUND"}'});
      if(u==="https://cdn.jsdelivr.net/npm/pptxgenjs@4.0.1/dist/pptxgen.bundle.js") return r.fulfill({contentType:"application/javascript",body:PPTX});
      if(/supabase\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:MOCK});
      if(/config\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:'window.DEALDESK_CONFIG={supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k"};'});
      if(u.startsWith(BASE)) return r.fulfill({contentType:"text/html",body:PAGE});
      if(/google\.com\/s2\/favicons/.test(u)) return r.fulfill({status:404,body:""});
      stray.push(u); return r.fulfill({status:404,body:""}); });
    await p.clock.setFixedTime(new Date(NOW));
    await p.addInitScript(s=>{ window.__seed=s; Object.defineProperty(navigator,"clipboard",{value:{writeText:async x=>{ window.__copied=x; }, write:async()=>{}}, configurable:true}); }, SEED);
    await p.goto(BASE+(opts.hash||"#deals")); await p.waitForTimeout(500);
    return p; }
  const txt=(p,sel)=>p.innerText(sel).then(t=>(t||"").replace(/\s+/g," ").trim()).catch(()=>"");
  const noScroll=p=>p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth);
  const shot=async(p,name)=>{ await p.waitForTimeout(150); await p.screenshot({path:path.join(OUTDIR,name)}); fs.copyFileSync(path.join(OUTDIR,name), path.join(SHOTS,name)); };
  // the CEO view's Next 90 days list: one meta line per step ("Stage · ..."), by deal id
  const nextMeta=p=>p.$$eval("#view ul.mlist li",l=>l.map(li=>{ const b=li.querySelector("b"), m=li.querySelector(".meta"); return [b&&b.textContent, (m&&m.textContent||"").replace(/\s+/g," ").trim()]; }));
  const setLead=async(p,on)=>{ await p.evaluate(on=>{ SHOW_DEAL_LEAD=on; render(); }, on); await p.waitForTimeout(100); };
  const slideTexts=async(p,sel,name)=>{ const [dl]=await Promise.all([p.waitForEvent("download",{timeout:30000}), p.click(sel)]);
    const file=path.join(OUTDIR,name); await dl.saveAs(file); const dir=path.join(OUTDIR,name.replace(/\W/g,"_"));
    cp.execSync(`rm -rf ${JSON.stringify(dir)} && mkdir -p ${JSON.stringify(dir)} && cd ${JSON.stringify(dir)} && unzip -q ${JSON.stringify(file)}`);
    const sd=path.join(dir,"ppt/slides"); return fs.readdirSync(sd).filter(f=>/^slide\d+\.xml$/.test(f)).map(f=>[...fs.readFileSync(path.join(sd,f),"utf8").matchAll(/<a:t>([^<]*)<\/a:t>/g)].map(m=>m[1]).join("|")).join("\n"); };
  // every place at once, read from the page (the downloads are checked separately below)
  const places=p=>p.evaluate(()=>{ const d1=S.deals.find(d=>d.id==="d1");
    const head=[...document.querySelectorAll("#view table.cards thead th")].map(th=>th.textContent.trim());
    const row=document.querySelector('#view tr[data-id="d1"]'), mob=(row&&row.querySelector(".t2.mob")||{}).textContent||"";
    icsNextStep(d1); const ics=S.lastIcs&&S.lastIcs.desc||"";
    const hist=changeLines("deal",{op:"update",changes:{lead:{from:"Avery Example",to:"Blake Sample"},stage:{from:"NDA signed",to:"LOI"}}});
    return {head, cells:row?row.children.length:0, rowText:row?row.textContent:"", mob, sortKeys:[...document.querySelectorAll('#view button[data-act="dsort"]')].map(x=>x.dataset.k),
      cmp:cmpRows().flatMap(s=>s.rows.map(r=>r.k)), facts:opLines(d1)[0], ics, brief:copilotBrief(),
      tidy:tdItems().filter(i=>/no deal lead/.test(i.plain)).map(i=>i.plain), hist,
      teamRule:roleOn({lead:"Corp Dev 2",teamIds:[]}, S.meId)};
  });

  // ---- 1. switched off (the page as published)
  ok("the page as published has the switch off, with the other switches", /let SHOW_RECONNECT=false;[\s\S]{0,900}let SHOW_DEAL_LEAD=false;/.test(PAGE));
  let p=await pg();
  ok("off: the switch reads false in the page", await p.evaluate(()=>SHOW_DEAL_LEAD===false));
  let off=await places(p);
  ok("off: Deals table has no Lead column and no lead sort", !off.head.includes("Lead") && !off.sortKeys.includes("lead") && off.head.includes("Updated"), off.head);
  ok("off: each row has one cell per heading (no empty lead cell)", off.cells===off.head.length, [off.cells, off.head.length]);
  ok("off: no lead in the table rows", !LEADS.test(off.rowText), off.rowText);
  ok("off: the phone line leaves it out, with no stray separator", off.mob==="EV $120M · High priority", off.mob);
  ok("off: Compare deals has no Deal lead row, the rows around it kept", !off.cmp.includes("lead") && off.cmp.includes("process") && off.cmp.includes("origin"), off.cmp);
  ok("off: the one-pager's (and meeting's) first fact line ends at the stage", off.facts==="External | Calloway Insurance Co | Acquisition | Specialty casualty | LOI, 12 days in stage", off.facts);
  ok("off: the calendar file has no Deal lead sentence", !/Deal lead/.test(off.ics) && /^Next step on Project Lumen \(Calloway Insurance Co\), LOI\.\nOpen in the deal desk: /.test(off.ics), off.ics);
  ok("off: the Copilot brief leaves the lead out", !/lead /i.test(off.brief.split("\n").filter(l=>l.startsWith("- Project")).join("\n")) && !LEADS.test(off.brief), off.brief.slice(0,400));
  ok("off: Tidy up flags no missing deal lead", off.tidy.length===0, off.tidy);
  ok("off: the change history leaves out lead changes and keeps the rest", JSON.stringify(off.hist)===JSON.stringify(["Stage: NDA signed → LOI"]), off.hist);
  ok("off: the Team tab's rule still reads the lead (untouched)", off.teamRule==="Lead", off.teamRule);
  // a saved sort on the lead falls back to the usual order
  ok("off: a lead sort left in state is ignored (usual order)", await p.evaluate(()=>{ S.dsort={k:"lead",dir:-1}; const a=filteredDeals().map(d=>d.id).join(); S.dsort=null; const b=filteredDeals().map(d=>d.id).join(); return a===b; }));
  // the board
  await p.click('[data-act="bd-mode"][data-v="board"]'); await p.waitForTimeout(300);
  const card=await txt(p,'li.bdcard[data-id="d1"]');
  ok("off: the board card has the valuation and no lead", /Valuation \$120M Bid letter/.test(card) && !LEADS.test(card) && !/Lead/.test(card), card);
  await p.click('[data-act="bd-mode"][data-v="table"]'); await p.waitForTimeout(300);
  // the read-only view
  await p.evaluate(()=>goRecord("deal","d1","view")); await p.waitForTimeout(250);
  const view=await txt(p,"#drawerRoot");
  ok("off: the read-only deal view has no Deal lead line", !/Deal lead/.test(view) && !LEADS.test(view) && /Next step/.test(view) && /V2030 category/.test(view), view.slice(0,300));
  await p.evaluate(()=>closeDrawer()); await p.waitForTimeout(150);
  // the editor: no field, the stored lead kept through a save
  await p.evaluate(()=>goRecord("deal","d1")); await p.waitForTimeout(250);
  ok("off: the editor has no visible Deal lead field", await p.evaluate(()=>{ const el=document.getElementById("f_lead"); return !!el && el.closest("label").hidden===true && el.offsetParent===null && !/Deal lead/.test(document.getElementById("dealForm").innerText); }));
  ok("off: the editor's fields still line up (Origin then Deal team)", await p.isVisible("#f_origin"));
  await p.fill("#f_nextStep","Bid letter, second draft"); await p.click('[data-act="save-deal"]'); await p.waitForTimeout(500);
  let d1=await p.evaluate(()=>window.__mock.doc("deals","d1"));
  ok("off: saving an existing deal keeps its stored lead unchanged", d1.lead==="Avery Example" && d1.nextStep==="Bid letter, second draft", d1);
  // someone else changes the lead while the editor is open: this save doesn't undo it (the hidden field is no change)
  await p.evaluate(()=>{ if(S.drawer) closeDrawer(); }); await p.waitForTimeout(150);
  await p.evaluate(()=>goRecord("deal","d1")); await p.waitForTimeout(250);
  await p.evaluate(()=>window.__mock.otherSave("deals","d1",{lead:"Dana Sample"})); await p.waitForTimeout(450);
  await p.fill("#f_nextStep","Bid letter, third draft"); await p.click('[data-act="save-deal"]'); await p.waitForTimeout(500);
  d1=await p.evaluate(()=>window.__mock.doc("deals","d1"));
  ok("off: a colleague's lead change made while editing is kept by this save", d1.lead==="Dana Sample" && d1.nextStep==="Bid letter, third draft", d1);
  await p.evaluate(()=>window.__mock.otherSave("deals","d1",{lead:"Avery Example"})); await p.waitForTimeout(450);
  // Paste a deal: a Lead row is stored silently
  await p.evaluate(()=>{ if(S.drawer) closeDrawer(); }); await p.waitForTimeout(150);
  await p.click('#view [data-act="new-deal"]'); await p.waitForTimeout(250);
  await p.click("#pdOpen"); await p.fill("#pd_text","Codename\tProject Quill\nTarget\tQuill Example Co\nLead\tCasey Example (to confirm)\nStage\tScreening"); await p.click('button[data-act="pd-fill"]'); await p.waitForTimeout(200);
  const rep=await txt(p,"#pdReport");
  ok("off: Paste a deal accepts a Lead row and stores it in the hidden field", await p.evaluate(()=>document.getElementById("f_lead").value)==="Casey Example");
  ok("off: Paste a deal says nothing about it (filled count, remarks, not recognised)", /^Filled 3 fields\./.test(rep) && !/lead|Casey|to confirm|Not recognised/i.test(rep), rep);
  await p.click('[data-act="save-deal"]'); await p.waitForTimeout(500);
  const quill=await p.evaluate(()=>Object.values(window.__mock.store.deals).map(r=>r.doc).find(d=>d.codename==="Project Quill"));
  ok("off: the new deal is saved with the pasted lead", quill && quill.lead==="Casey Example", quill);
  await p.evaluate(()=>{ if(S.drawer) closeDrawer(); }); await p.waitForTimeout(150);
  // Quick find still searches it; the CSV keeps its column
  ok("off: Quick find still finds a deal by its lead", await p.evaluate(()=>{ S.q="Blake Sample"; const r=searchedDeals().map(d=>d.id); S.q=""; return r.join()==="d2"; }));
  const [csv]=await Promise.all([p.waitForEvent("download"), p.evaluate(()=>exportCSV())]);
  const csvText=fs.readFileSync(await csv.path(),"utf8");
  ok("off: the CSV export keeps its Lead column and values", /"Origin","Lead","Deal team"/.test(csvText) && /"Avery Example"/.test(csvText), csvText.slice(0,200));
  // meeting mode
  await p.click("#mtStartDeals"); await p.waitForTimeout(300);
  await p.evaluate(()=>mtGo(S.mt.keys.indexOf("deal:d1"))); await p.waitForTimeout(200);
  const mt=await txt(p,"#mtBody");
  ok("off: meeting mode has no Deal lead tile; three tiles, the next step two wide", !/Deal lead/.test(mt) && !LEADS.test(mt)
    && await p.evaluate(()=>{ const t=[...document.querySelectorAll("#mtBody .mtdt > .tile")]; const n=document.querySelector("#mtBody .mtdt .mtnext");
      return t.length===3 && n.classList.contains("mtwide") && getComputedStyle(n).gridColumnStart==="span 2"; }), mt.slice(0,300));
  ok("off: meeting tiles fill the row (the next step ends at the row's right edge)", await p.evaluate(()=>{ const row=document.querySelector("#mtBody .mtdt").getBoundingClientRect(), n=document.querySelector("#mtBody .mtdt .mtnext").getBoundingClientRect(); return Math.abs(row.right-n.right)<2; }));
  await shot(p,"hidelead-meeting-off-desk.png");
  await p.keyboard.press("Escape"); await p.waitForTimeout(200);
  // the board pack and the one-pager
  await p.evaluate(()=>{ location.hash="#ceo"; }); await p.waitForTimeout(300);
  const nm=await nextMeta(p), nmOf=c=>(nm.find(x=>x[0]===c)||[])[1]||"";
  ok("off: the CEO view's Next 90 days list has every step", nm.length===3, nm);
  ok("off: Next 90 days says nothing about the lead (no name, no No lead)", nm.every(([,m])=>!/No lead|Lead/i.test(m) && !LEADS.test(m)), nm);
  ok("off: Next 90 days has no stray separator", nm.every(([,m])=>!/·\s*·/.test(m) && !/^·|·$/.test(m)) && nmOf("Project Cedar").startsWith("Screening · Add to calendar") && nmOf("Project Lumen").startsWith("LOI · Add to calendar"), nm);
  ok("off: nowhere on the CEO view says No lead", !/No lead/.test(await txt(p,"#view")));
  let pack=await slideTexts(p,'button[data-act="board-pack"]',"hidelead-pack-off.pptx");
  ok("off: the board pack's deal slides have no Lead", !/Lead:/.test(pack) && !LEADS.test(pack) && /Project Lumen/.test(pack), pack.slice(0,300));
  ok("off: the board pack's footnote says the summaries are written by Corp Dev", /summaries written by Corp Dev\./.test(pack) && !/deal leads/.test(pack));
  await p.evaluate(()=>goRecord("deal","d1")); await p.waitForTimeout(250);
  let op=await slideTexts(p,'#drawerRoot [data-act="op-pptx"]',"hidelead-op-off.pptx");
  ok("off: the one-pager's fact line has no Lead and no stray separator", op.includes("External | Calloway Insurance Co | Acquisition | Specialty casualty | LOI, 12 days in stage|") && !/Lead/.test(op), op.slice(0,300));
  await p.evaluate(()=>closeDrawer()); await p.waitForTimeout(150);

  // ---- 2. switched on: every place back
  await p.evaluate(()=>{ location.hash="#deals"; }); await p.waitForTimeout(300);
  await setLead(p,true);
  const on=await places(p);
  ok("on: Deals table has the Lead column and sort again", on.head.includes("Lead") && on.sortKeys.includes("lead") && on.cells===on.head.length, on.head);
  ok("on: the lead in the row and the phone line", /Avery Example/.test(on.rowText) && on.mob.endsWith(" · Avery Example"), on.mob);
  ok("on: Compare deals has its Deal lead row after Process", on.cmp.indexOf("lead")===on.cmp.indexOf("process")+1, on.cmp);
  ok("on: the fact line ends with the lead", on.facts.endsWith(" | Lead: Avery Example"), on.facts);
  ok("on: the calendar file has the Deal lead sentence", / Deal lead: Avery Example\./.test(on.ics), on.ics);
  ok("on: the Copilot brief has the lead", /, lead Avery Example/.test(on.brief));
  ok("on: Tidy up flags the active deal with no lead", on.tidy.length===1 && /^Project Cedar.*: no deal lead$/.test(on.tidy[0]), on.tidy);
  ok("on: the change history shows the lead change", on.hist.includes("Deal lead: Avery Example → Blake Sample") && on.hist.length===2, on.hist);
  ok("on: a lead sort works again", await p.evaluate(()=>{ S.dsort={k:"lead",dir:1}; const a=filteredDeals().map(d=>d.id); S.dsort=null; return a.indexOf("d1")<a.indexOf("d2") && a[a.length-1]==="d3"; }));
  await p.click('[data-act="bd-mode"][data-v="board"]'); await p.waitForTimeout(300);
  ok("on: the board card shows the lead", /Lead Avery Example/.test(await txt(p,'li.bdcard[data-id="d1"]')));
  await p.click('[data-act="bd-mode"][data-v="table"]'); await p.waitForTimeout(300);
  await p.evaluate(()=>goRecord("deal","d1","view")); await p.waitForTimeout(250);
  ok("on: the read-only view shows Deal lead", /Deal lead Avery Example/.test(await txt(p,"#drawerRoot")));
  await p.evaluate(()=>closeDrawer()); await p.waitForTimeout(150);
  await p.evaluate(()=>goRecord("deal","d1")); await p.waitForTimeout(250);
  ok("on: the editor's Deal lead field is back", await p.isVisible("#f_lead") && await p.inputValue("#f_lead")==="Avery Example");
  await p.evaluate(()=>closeDrawer()); await p.waitForTimeout(150);
  await p.click("#mtStartDeals"); await p.waitForTimeout(300);
  await p.evaluate(()=>mtGo(S.mt.keys.indexOf("deal:d1"))); await p.waitForTimeout(200);
  ok("on: meeting mode's Deal lead tile is back, four tiles", /Avery Example Deal lead/.test(await txt(p,"#mtBody")) && await p.evaluate(()=>document.querySelectorAll("#mtBody .mtdt > .tile").length===4 && !document.querySelector("#mtBody .mtwide")));
  await shot(p,"hidelead-meeting-on-desk.png");
  await p.keyboard.press("Escape"); await p.waitForTimeout(200);
  await p.evaluate(()=>{ location.hash="#ceo"; }); await p.waitForTimeout(300);
  const nmOn=await nextMeta(p), onOf=c=>(nmOn.find(x=>x[0]===c)||[])[1]||"";
  ok("on: Next 90 days shows the lead again, and No lead where there is none", onOf("Project Lumen").startsWith("LOI · Avery Example · ") && onOf("Project Cedar").startsWith("Screening · No lead · "), nmOn);
  pack=await slideTexts(p,'button[data-act="board-pack"]',"hidelead-pack-on.pptx");
  ok("on: the board pack's deal slides show Lead again", /Lead: Avery Example/.test(pack) && /Lead: Blake Sample/.test(pack));
  await p.evaluate(()=>goRecord("deal","d1")); await p.waitForTimeout(250);
  op=await slideTexts(p,'#drawerRoot [data-act="op-pptx"]',"hidelead-op-on.pptx");
  ok("on: the one-pager shows Lead again", op.includes("LOI, 12 days in stage | Lead: Avery Example"), op.slice(0,300));
  await p.context().close();

  // ---- 3. phone width: the Deals table and meeting mode, switched off
  p=await pg({vp:{width:390,height:844}});
  const mob=await txt(p,'#view tr[data-id="d1"] .t2.mob');
  ok("phone: the deal's line leaves the lead out", mob==="EV $120M · High priority", mob);
  ok("phone: no sideways scroll on the Deals tab", await noScroll(p));
  await shot(p,"hidelead-deals-phone.png");
  await p.evaluate(()=>mtStart(1)); await p.waitForTimeout(300);
  await p.evaluate(()=>mtGo(S.mt.keys.indexOf("deal:d1"))); await p.waitForTimeout(200);
  ok("phone: meeting tiles two by two, the next step across the second row", await p.evaluate(()=>{ const t=[...document.querySelectorAll('#mtBody .mtscr[data-k="deal:d1"] .mtdt > .tile')].map(e=>e.getBoundingClientRect());
    return t.length===3 && Math.abs(t[0].top-t[1].top)<2 && t[2].top>t[0].top && Math.abs(t[2].left-t[0].left)<2 && Math.abs(t[2].right-t[1].right)<2; }));
  ok("phone: no sideways scroll in meeting mode", await noScroll(p));
  await p.evaluate(()=>document.querySelector('#mtBody .mtscr[data-k="deal:d1"]').scrollIntoView()); await shot(p,"hidelead-meeting-phone.png");
  await p.context().close();

  ok("nothing sent to other hosts", stray.length===0, stray);
  ok("no page errors", errs.length===0, errs);
  console.log(`${pass} passed, ${fail} failed`); await b.close(); process.exit(fail?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
