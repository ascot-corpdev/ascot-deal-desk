// CEO view sections (web/index.html, section "CEO view sections"; settings row "ceo_view" = {hidden:[key]}): Corp Dev's
// CEO view sections button on the Deals tab and its panel (every section in page order, Show / Hide, Show all, saved
// straight away); each section hidden and shown again on the CEO view; the choice shared by every login (Corp Dev on
// the CEO view sees what the CEO sees; the CEO's open page picks a change up on focus, on being shown again and every
// minute); the CEO has no button, no note, and a forced write is refused by the settings policy (0004, in the mock);
// Corp Dev's note at the top of the CEO view; a malformed or missing row and the settings table not set up; a
// colleague's change in between kept (compare-and-set); display only (meeting mode, the board pack, the Copilot brief
// and the database unchanged); sign-out; keyboard; desktop and phone. Every deal and person here is made up.
const OUTDIR=require("path").join(__dirname,"../out"); require("fs").mkdirSync(OUTDIR,{recursive:true});
const { chromium } = require("playwright"); const fs=require("fs"), path=require("path"), cp=require("child_process");
const WEB=path.join(__dirname,"../../web"); const MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8"); const BASE="http://localhost:8123/";
const PPTX=fs.readFileSync(path.join(__dirname,"../../node_modules/pptxgenjs/dist/pptxgen.bundle.js"),"utf8");
const PAGE=fs.readFileSync(WEB+"/index.html","utf8");
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };
const DAY=86400000, now=Date.now(), iso=ms=>{ const d=new Date(ms); return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10); };
const day=n=>iso(now+n*DAY);
const SEED=[
  ["deals","d1",{codename:"Project Harbor",target:"Calloway Insurance Co",type:"Acquisition",stage:"LOI",ev:120,gwp:80,equity:60,nextStep:"Bid letter",nextStepDate:day(6),ceoSummary:"A short summary.",bankerIds:[],links:[],updatedAt:now-DAY}],
  ["deals","d2",{codename:"Project Lumen",target:"Tarrow Mutual",type:"MGA / program",stage:"Diligence",ev:340,nextStep:"Reserve review",nextStepDate:day(12),bankerIds:[],links:[],updatedAt:now-DAY}],
  ["deals","d3",{codename:"Project Cedar",target:"Northwind Holdings",type:"Acquisition",stage:"Screening",ev:20,nextStep:"Intro call",nextStepDate:day(30),bankerIds:[],links:[],updatedAt:now-DAY}],
  ["settings","links",{benchmarkingUrl:"https://bench.example.test/dash/"}]];
// each section: its key, its label in the panel, and what shows it on the CEO view
const SECTIONS=[["tiles","Headline numbers","#view section.tiles"],["since","Since we last met","#smBox"],["decisions","Decisions needed","#ceoDecisions li.dcq"],["decided","Recently decided","#dcRecent"],
  ["stage","Pipeline by stage","#view .pipe"],["next","Next 90 days","#view .tl"],["deals","Deal summaries and documents","#ceoDeals"],["bench","Peer comparison and AGL links","#benchLine"]];

(async()=>{
  const b=await chromium.launch(); const errs=[], stray=[];
  async function pg(opts={}){
    const ctx=await b.newContext({viewport:opts.vp||{width:1440,height:900}, acceptDownloads:true, ...(opts.vp&&opts.vp.width<700?{isMobile:true, hasTouch:true}:{})});
    const p=await ctx.newPage(); p.on("pageerror",e=>errs.push(String(e)));
    await ctx.route("**/*",r=>{ const u=r.request().url();
      if(/supabase\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:MOCK});
      if(/config\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:'window.DEALDESK_CONFIG={supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k"};'});
      if(u==="https://cdn.jsdelivr.net/npm/pptxgenjs@4.0.1/dist/pptxgen.bundle.js") return r.fulfill({contentType:"application/javascript",body:PPTX});
      if(u.startsWith(BASE)) return r.fulfill({contentType:"text/html",body:PAGE});
      if(/google\.com\/s2\/favicons/.test(u)) return r.fulfill({status:404,body:""});
      stray.push(u); return r.fulfill({status:404,body:""}); });
    if(opts.clock) await p.clock.install({time:new Date(now)});
    const seed=(opts.seed||SEED).concat(opts.row===undefined ? [] : [["settings","ceo_view",opts.row]]);
    await p.addInitScript(([s,o])=>{ window.__seed=s; if(o.noSettings) window.__noSettings=true; }, [seed, {noSettings:!!opts.noSettings}]);
    await p.goto(BASE+(opts.hash||"#deals"));
    if(opts.clock) await p.clock.runFor(2000); else await p.waitForTimeout(500);
    await p.evaluate(()=>{ window.__mock.store.profiles.c1={id:"c1", username:"ceo", display_name:"Dana Whitcombe", role:"ceo"}; S.profiles.c1={name:"Dana Whitcombe", username:"ceo", role:"ceo"}; });
    if(opts.decisions){   // one waiting, one recently decided (Corp Dev 1)
      await p.evaluate(()=>{ const M=window.__mock, R=a=>({ask:a, recommendation:"Approve", owner:"A. Chen", deadline:""});
        M.decisionAs("u2","decision_request",{p_deal:"d1",p_fields:R("Approve the LOI")}); M.decisionAs("u2","decision_request",{p_deal:"d2",p_fields:R("Extend exclusivity")});
        const x=Object.values(M.store.decisions).find(r=>r.doc.ask==="Extend exclusivity");
        M.decisionAs("u2","decision_record",{p_id:x.id, p_expected:x.updated_at, p_outcome:{outcome:"approve", decisionMaker:"Dana Whitcombe", rationale:"Fine"}}); });
      await p.evaluate(()=>dcLoad()); }
    if(opts.ceo) await p.evaluate(()=>{ S.session.role="ceo"; window.__mock.store.profiles.u1.role="ceo"; window.__mock.store.profiles.u1.display_name="Dana Whitcombe"; window.__mock.store.profiles.c1.role="corpdev"; location.hash="#ceo"; render(); });
    if(opts.clock) await p.clock.runFor(300); else await p.waitForTimeout(200);
    return p; }
  const txt=(p,sel)=>p.textContent(sel).then(t=>(t||"").replace(/\s+/g," ").trim()).catch(()=>"");
  const noScroll=p=>p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth && [...document.querySelectorAll("#drawerRoot .drawer-b")].every(x=>x.scrollWidth<=x.clientWidth+1));
  const shot=async(p,name)=>{ await p.waitForTimeout(150); await p.screenshot({path:path.join(OUTDIR,name)}); };
  const row=p=>p.evaluate(()=>{ const r=window.__mock.store.settings.ceo_view; return r ? r.doc : null; });
  const shown=p=>p.evaluate(S2=>S2.filter(([k,,sel])=>!!document.querySelector(sel)).map(s=>s[0]), SECTIONS);
  const ALL=SECTIONS.map(s=>s[0]);
  const go=async(p,hash)=>{ await p.evaluate(h=>{ location.hash=h; }, hash); await p.waitForTimeout(250); };
  const openPanel=async p=>{ await p.click("#cvBtn"); await p.waitForTimeout(200); };
  const close=async p=>{ await p.keyboard.press("Escape"); await p.waitForTimeout(200); };

  // ---- 1. Corp Dev: the button, the panel
  let p=await pg({decisions:true});
  ok("Corp Dev: CEO view sections on the Deals toolbar", (await txt(p,"#view .toolbar #cvBtn"))==="CEO view sections");
  await go(p,"#ceo");
  ok("every section shows with no row", JSON.stringify(await shown(p))===JSON.stringify(ALL), await shown(p));
  ok("no row: no note for Corp Dev", !(await p.$("#cvNote")));
  await go(p,"#deals");
  await openPanel(p);
  const labels=await p.$$eval("#cvPanel .cvlist li",l=>l.map(x=>x.querySelector("span").textContent));
  ok("the panel lists every section in page order", JSON.stringify(labels)===JSON.stringify(SECTIONS.map(s=>s[1])), labels);
  ok("each has Show and Hide, Show pressed", await p.$$eval("#cvPanel .cvlist li",l=>l.every(x=>{ const b=[...x.querySelectorAll("button")]; return b.length===2 && b[0].textContent==="Show" && b[0].getAttribute("aria-pressed")==="true" && b[1].textContent==="Hide" && b[1].getAttribute("aria-pressed")==="false"; })));
  ok("Show all is off while nothing is hidden; the count says so", await p.isDisabled("#cvAll") && (await txt(p,"#cvCount"))==="Every section shows.");
  ok("the panel says who it applies to and that nothing else changes", /everyone who opens the CEO view, the CEO included/.test(await txt(p,"#cvPanel")) && /board pack, meeting mode and the digest stay as they are/.test(await txt(p,"#cvPanel")));
  await shot(p,"ceosections-panel-desk.png");
  await close(p);

  // ---- 2. each section hidden, then shown again (from the note's link on the CEO view)
  for(const [k,label,sel] of SECTIONS){
    await go(p,"#deals"); await openPanel(p);
    await p.click(`#cv_${k}_hide`); await p.waitForTimeout(250);
    const r=await row(p);
    ok(`${k}: hiding saves straight away`, r && JSON.stringify(r.hidden)===JSON.stringify([k]) && Object.keys(r).join()==="hidden", r);
    ok(`${k}: the panel shows it hidden`, (await p.getAttribute(`#cv_${k}_hide`,"aria-pressed"))==="true" && (await txt(p,"#cvCount"))==="1 section hidden from the CEO view." && !(await p.isDisabled("#cvAll")));
    await close(p); await go(p,"#ceo");
    const s=await shown(p);
    ok(`${k}: gone from the CEO view, the rest still there`, JSON.stringify(s)===JSON.stringify(ALL.filter(x=>x!==k)), s);
    ok(`${k}: Corp Dev's note`, (await txt(p,"#cvNote"))==="1 section hidden from the CEO view. Choose sections");
    if(k==="decisions") ok("decisions hidden: Recently decided stays, under its own heading", /^Recently decided/.test(await txt(p,"#ceoDecisions h3")) && !(await p.$("#ceoDecisions h4")));
    if(k==="decided") ok("recently decided hidden: the waiting list stays", /^Decisions needed \(1\)/.test(await txt(p,"#ceoDecisions h3")) && !(await p.$("#dcRecent")));
    if(k==="stage"||k==="next") ok(`${k}: the other column takes the full width`, await p.evaluate(()=>{ const c=document.querySelector("#view section.cols"); return c.classList.contains("one") && c.children.length===1 && Math.abs(c.children[0].getBoundingClientRect().width-c.getBoundingClientRect().width)<2; }));
    if(k==="deals") ok("deals hidden: tiles and stage rows don't drill into a list that isn't there", !(await p.$('#view [data-act="ceo-drill"]')) && (await p.$$("#view section.tiles .tile")).length===4);
    await p.click('#cvNote [data-act="ceo-sections"]'); await p.waitForTimeout(200);
    ok(`${k}: the note's link opens the same panel`, (await txt(p,"#drTitle"))==="CEO view sections");
    await p.click(`#cv_${k}_show`); await p.waitForTimeout(250);
    ok(`${k}: shown again, saved`, JSON.stringify((await row(p)).hidden)==="[]");
    await close(p);
    ok(`${k}: back on the CEO view, the note gone`, JSON.stringify(await shown(p))===JSON.stringify(ALL) && !(await p.$("#cvNote")), await shown(p));
  }

  // ---- 3. several hidden, then Show all
  await go(p,"#deals"); await openPanel(p);
  for(const k of ["tiles","next","bench"]){ await p.click(`#cv_${k}_hide`); await p.waitForTimeout(200); }
  ok("several hidden, in page order", JSON.stringify((await row(p)).hidden)==='["tiles","next","bench"]', await row(p));
  await close(p); await go(p,"#ceo");
  ok("the note counts them", (await txt(p,"#cvNote")).startsWith("3 sections hidden from the CEO view."));
  await shot(p,"ceosections-ceo-hidden-desk.png");
  // display only: the same meeting, Copilot brief and board pack with every section hidden
  const facts=()=>p.evaluate(()=>({brief:copilotBrief(), queue:mtQueue().map(x=>x.id).join(), deals:D().deals.length, tiles:document.querySelectorAll("#view .tiles .tile").length}));
  const pack=async name=>{ const [dl]=await Promise.all([p.waitForEvent("download",{timeout:30000}), p.click('button[data-act="board-pack"]')]);
    const file=path.join(OUTDIR,name); await dl.saveAs(file); const dir=path.join(OUTDIR,name.replace(/\W/g,"_"));
    cp.execSync(`rm -rf ${JSON.stringify(dir)} && mkdir -p ${JSON.stringify(dir)} && cd ${JSON.stringify(dir)} && unzip -q ${JSON.stringify(file)}`);
    const sd=path.join(dir,"ppt/slides"); return fs.readdirSync(sd).filter(f=>/^slide\d+\.xml$/.test(f)).sort().map(f=>[...fs.readFileSync(path.join(sd,f),"utf8").matchAll(/<a:t>([^<]*)<\/a:t>/g)].map(m=>m[1]).join("|")).join("\n"); };
  await go(p,"#deals"); await openPanel(p); await p.click("#cvAll"); await p.waitForTimeout(250);
  ok("Show all: every section back, saved", JSON.stringify((await row(p)).hidden)==="[]" && await p.isDisabled("#cvAll") && await p.$$eval("#cvPanel [data-v=show]",b=>b.every(x=>x.getAttribute("aria-pressed")==="true")));
  ok("after Show all the focus stays in the panel", await p.evaluate(()=>!!document.activeElement.closest("#cvPanel")));
  await close(p); await go(p,"#ceo");
  const before=await facts(), packBefore=await pack("ceosections-pack-shown.pptx");
  await p.evaluate(async k=>{ S.drawer={kind:"ceo-sections"}; renderDrawer(); await cvSet(()=>k); closeDrawer(); }, ALL); await p.waitForTimeout(250);
  ok("every section hidden: nothing of the dashboard left but the controls", (await shown(p)).length===0 && await p.isVisible("#view .ceohead") && (await txt(p,"#cvNote")).startsWith("8 sections hidden"));
  const after=await facts(), packAfter=await pack("ceosections-pack-hidden.pptx");
  ok("display only: meeting mode's queue, the Copilot brief and the deals unchanged", after.brief===before.brief && after.queue===before.queue && after.deals===before.deals && before.queue.length>0, [before.queue, after.queue]);
  ok("display only: the board pack is the same", packAfter===packBefore && /Project Harbor/.test(packAfter), [packBefore.length, packAfter.length]);
  await p.click("#mtStart"); await p.waitForTimeout(300);
  ok("display only: meeting mode still has the decisions and the deals", /Decisions needed/.test(await txt(p,"#mtBody")) && await p.evaluate(()=>S.mt.keys.includes("deal:d1")));
  await p.keyboard.press("Escape"); await p.waitForTimeout(200);
  ok("display only: no deal, banker or note written by hiding", await p.evaluate(()=>window.__mock.log.filter(l=>["deals","bankers","notes"].includes(l.table)).length===0), await p.evaluate(()=>window.__mock.log.filter(l=>l.table!=="settings")));
  ok("the digest doesn't read the row", !fs.readdirSync(path.join(__dirname,"../../supabase/functions")).some(d=>{ const f=path.join(__dirname,"../../supabase/functions",d); return fs.statSync(f).isDirectory() && fs.readdirSync(f).some(x=>/\.ts$/.test(x) && /ceo_view/.test(fs.readFileSync(path.join(f,x),"utf8"))); }));

  // ---- 4. a colleague's change in between is kept (compare-and-set)
  await p.evaluate(()=>{ S.drawer={kind:"ceo-sections"}; renderDrawer(); }); await p.waitForTimeout(100);
  await p.evaluate(()=>cvSet(()=>[])); await p.waitForTimeout(200);
  await p.evaluate(()=>window.__mock.otherSave("settings","ceo_view",{hidden:["stage"]},{notify:false}));
  await p.click("#cv_next_hide"); await p.waitForTimeout(250);
  ok("a colleague's hide made since this page read is kept", JSON.stringify((await row(p)).hidden)==='["stage","next"]', await row(p));
  await p.evaluate(()=>{ window.__mock.bumpBeforeNextUpdate={table:"settings", id:"ceo_view", patch:{hidden:["tiles","stage","next"]}}; });
  await p.click("#cv_bench_hide"); await p.waitForTimeout(250);
  ok("one saved at the same moment: read again and both kept", JSON.stringify((await row(p)).hidden)==='["tiles","stage","next","bench"]', await row(p));
  ok("the panel shows the colleague's choice too", (await p.getAttribute("#cv_tiles_hide","aria-pressed"))==="true");
  await close(p);
  // sign-out
  await p.evaluate(()=>{ S.drawer={kind:"ceo-sections"}; renderDrawer(); forgetSession(); }); await p.waitForTimeout(150);
  ok("sign-out forgets the row and closes the panel", await p.evaluate(()=>S.settings===undefined && !S.drawer && !document.getElementById("cvPanel")));
  await p.context().close();

  // ---- 5. shared: Corp Dev on the CEO view sees what the CEO sees; the CEO has no control
  p=await pg({hash:"#ceo", row:{hidden:["stage","bench"]}});
  await go(p,"#ceo");
  const cdSees=await shown(p);
  await p.context().close();
  p=await pg({hash:"#ceo", ceo:true, row:{hidden:["stage","bench"]}});
  const ceoSees=await shown(p);
  ok("the CEO's page hides the same sections Corp Dev chose", JSON.stringify(ceoSees)===JSON.stringify(["tiles","since","next","deals"]) && JSON.stringify(cdSees)===JSON.stringify(ceoSees), [cdSees, ceoSees]);
  ok("the CEO: no note, no button, no panel", !(await p.$("#cvNote")) && !(await p.$('[data-act="ceo-sections"]')) && !(await p.$("#cvBtn")));
  await p.evaluate(()=>{ S.drawer={kind:"ceo-sections"}; renderDrawer(); }); await p.waitForTimeout(100);
  ok("the CEO: a panel forced open has every switch off", await p.$$eval("#cvPanel button[data-act]",b=>b.length>0 && b.every(x=>x.disabled)));
  await p.evaluate(async()=>{ await cvSet(()=>[]); closeDrawer(); });
  ok("the CEO: the page's own save does nothing", JSON.stringify((await row(p)).hidden)==='["stage","bench"]');
  const forced=await p.evaluate(async()=>{ const out={}; try{ await cvWrite(()=>[]); out.a="saved"; }catch(e){ out.a=e.code; }
    const r=await S.sb.from("settings").update({doc:{hidden:[]}}).eq("id","ceo_view").select("id"); out.b=r.error?r.error.code:r.data.length;
    const i=await S.sb.from("settings").insert({id:"ceo_view_x", doc:{hidden:[]}}); out.c=i.error&&i.error.code; return out; });
  ok("the CEO: a forced write is refused by the settings policy", forced.a==="42501" && forced.b===0 && forced.c==="42501" && JSON.stringify((await row(p)).hidden)==='["stage","bench"]', forced);
  await p.evaluate(()=>{ delete window.__mock.store.settings.ceo_view; });
  const forced2=await p.evaluate(async()=>{ try{ await cvWrite(()=>["tiles"]); return "saved"; }catch(e){ return e.code; } });
  ok("the CEO: a forced first write (no row yet) is refused too", forced2==="42501" && !(await row(p)), forced2);
  // live: Corp Dev 1 changes it while the CEO's page is open
  await p.evaluate(()=>{ window.__mock.otherInsert("settings","ceo_view",{hidden:["next"]}); }); await p.waitForTimeout(100);
  ok("live: nothing changes before the page looks again", (await shown(p)).includes("next") && !(await shown(p)).includes("stage"));
  await p.evaluate(()=>window.dispatchEvent(new Event("focus"))); await p.waitForTimeout(250);
  ok("live: the CEO's page picks it up on focus", JSON.stringify(await shown(p))===JSON.stringify(["tiles","since","stage","deals","bench"]), await shown(p));
  await p.evaluate(()=>window.__mock.otherSave("settings","ceo_view",{hidden:["tiles"]}));
  await p.evaluate(()=>document.dispatchEvent(new Event("visibilitychange"))); await p.waitForTimeout(250);
  ok("live: and when the tab is shown again", JSON.stringify(await shown(p))===JSON.stringify(["since","stage","next","deals","bench"]), await shown(p));
  await p.evaluate(()=>{ delete window.__mock.store.settings.ceo_view; window.dispatchEvent(new Event("focus")); }); await p.waitForTimeout(250);
  ok("live: a row gone shows everything again", JSON.stringify(await shown(p))===JSON.stringify(["tiles","since","stage","next","deals","bench"]));
  await shot(p,"ceosections-ceo-desk.png");
  await p.context().close();
  // live, untouched: every minute while the CEO view is open
  p=await pg({hash:"#ceo", ceo:true, clock:true});
  await p.evaluate(()=>window.__mock.otherInsert("settings","ceo_view",{hidden:["deals"]}));
  await p.clock.runFor(30000);
  ok("poll: not yet after half a minute", (await shown(p)).includes("deals"));
  await p.clock.runFor(31000);
  ok("poll: within a minute the open CEO view updates on its own", !(await shown(p)).includes("deals") && (await shown(p)).includes("tiles"), await shown(p));
  await p.context().close();

  // ---- 6. malformed and missing rows, and no settings table
  for(const [name,doc,want] of [["text","nonsense",ALL.filter(k=>!["decisions","decided"].includes(k))],["hidden not a list",{hidden:"stage"},null],["a list",["stage"],null],
      ["unknown and repeated keys",{hidden:[1,null,"nope","tiles","tiles",{k:"next"}]},["since","stage","next","deals","bench"]]]){
    p=await pg({hash:"#ceo", row:doc}); await go(p,"#ceo");
    const s=await shown(p), exp=want||["tiles","since","stage","next","deals","bench"];
    ok(`malformed row (${name}): ${want?"only known keys count":"everything shows"}`, JSON.stringify(s)===JSON.stringify(exp), s);
    if(name==="unknown and repeated keys"){
      ok("the note counts only the known key", (await txt(p,"#cvNote")).startsWith("1 section hidden"));
      await go(p,"#deals"); await openPanel(p); await p.click("#cv_next_hide"); await p.waitForTimeout(250);
      ok("the next save writes known keys only", JSON.stringify((await row(p)).hidden)==='["tiles","next"]', await row(p)); }
    await p.context().close(); }
  p=await pg({hash:"#ceo", noSettings:true}); await go(p,"#ceo");
  ok("no settings table: everything shows (the links live in the settings too), no note", JSON.stringify(await shown(p))==='["tiles","since","stage","next","deals"]' && !(await p.$("#cvNote")), await shown(p));
  await go(p,"#deals"); await openPanel(p);
  ok("no settings table: the panel says what to run, switches off", /run supabase\/migrations\/0004_settings\.sql/.test(await txt(p,"#cvPanel")) && await p.$$eval("#cvPanel button[data-act]",b=>b.every(x=>x.disabled)));
  await p.context().close();

  // ---- 7. keyboard
  p=await pg();
  await p.focus("#cvBtn"); await p.keyboard.press("Enter"); await p.waitForTimeout(250);
  ok("keyboard: Enter opens the panel", (await txt(p,"#drTitle"))==="CEO view sections");
  ok("keyboard: the focus starts on the first switch", await p.evaluate(()=>document.activeElement.id)==="cv_tiles_show");
  await p.focus("#cv_next_hide"); await p.keyboard.press("Space"); await p.waitForTimeout(250);
  ok("keyboard: Space hides, the focus stays on the switch", JSON.stringify((await row(p)).hidden)==='["next"]' && await p.evaluate(()=>document.activeElement.id)==="cv_next_hide");
  await p.keyboard.press("Shift+Tab"); await p.keyboard.press("Enter"); await p.waitForTimeout(250);
  ok("keyboard: Shift+Tab to Show and Enter shows it again", JSON.stringify((await row(p)).hidden)==="[]" && await p.evaluate(()=>document.activeElement.id)==="cv_next_show");
  await p.keyboard.press("Escape"); await p.waitForTimeout(200);
  ok("keyboard: Escape closes, the focus back on the button", !(await p.$("#cvPanel")) && await p.evaluate(()=>document.activeElement.id)==="cvBtn");
  await p.context().close();

  // ---- 8. phone width
  p=await pg({vp:{width:390,height:844}});
  ok("phone: the button shows on the Deals tab, no sideways scroll", await p.isVisible("#cvBtn") && await noScroll(p));
  await openPanel(p); await p.click("#cv_tiles_hide"); await p.waitForTimeout(250);
  ok("phone: the panel fits, and saves", await noScroll(p) && JSON.stringify((await row(p)).hidden)==='["tiles"]');
  ok("phone: each switch is big enough to tap", await p.$$eval("#cvPanel .cvlist button",b=>b.every(x=>x.getBoundingClientRect().height>=28)));
  await shot(p,"ceosections-panel-phone.png");
  await close(p); await go(p,"#ceo");
  ok("phone: the CEO view without the tiles, the note on top, no sideways scroll", !(await p.$("#view section.tiles")) && await p.isVisible("#cvNote") && await noScroll(p));
  await shot(p,"ceosections-ceo-phone.png");
  await p.context().close();

  ok("nothing sent to other hosts", stray.length===0, stray);
  ok("no page errors", errs.length===0, errs);
  console.log(`${pass} passed, ${fail} failed`); await b.close(); process.exit(fail?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
