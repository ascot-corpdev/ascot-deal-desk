// Quick find: the header Find control and its shortcuts (Ctrl+K, Cmd+K, /), matching (case, accents, several words,
// ranking), highlighting as text, "Show all", the starting list, nothing found, the keyboard (arrows, Enter, Escape,
// focus kept in the panel and returned), opening results through the routes (editor, read-only drawer, a banker's
// row), unsaved changes in the drawer, what each role may see (CEO, notes, questions, alerts, banker notes), example
// data, a tracker with no deals, old rows without fields, someone else's edit while it's open, the phone layout, and
// that nothing typed is requested, stored or logged. Every deal, company, person and figure here is made up.
const OUTDIR=require("path").join(__dirname,"../out"); require("fs").mkdirSync(OUTDIR,{recursive:true});
const { chromium } = require("playwright"); const fs=require("fs"), path=require("path");
const WEB=path.join(__dirname,"../../web"); const MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8"); const BASE="http://localhost:8123/";
const SHOTS="/tmp/claude-0/-workspace/53a3716b-de6d-55ad-8392-70c70b8d61ed/scratchpad/shots/find";
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };

const now=Date.now(), DAY=86400e3;
const HOSTILE=`<img src=x onerror="window.__xss=1">`;
const SEED=[
  ["deals","d1",{codename:"Project Harbor",target:"Calloway Insurance Co",type:"Acquisition",sector:"Specialty casualty",stage:"LOI",ev:310,lead:"A. Chen",sellsideAdvisor:"Northwind Advisory",ceoSummary:"Adds a reinsurance book alongside the casualty platform.",nextStep:"Reserve review",updatedAt:now-1*DAY}],
  ["deals","d2",{codename:"Project Lumen",target:"Tarrow Mutual",type:"Reinsurance / capacity",sector:"Property cat",stage:"Diligence",hq:"Zürich",keyRisks:"Reserve adequacy on older years",updatedAt:now}],
  ["deals","d3",{codename:"Project Summit",target:"Northwind Holdings",type:"MGA / program",sector:"Commercial auto",stage:"Screening",nextStep:"Call the Harbor team about overlap",updatedAt:now-2*DAY}],
  ["deals","d4",{codename:"Harborview",target:"Example Marine Co",type:"Acquisition",stage:"Dead",updatedAt:now-3*DAY}],
  ["deals","d5",{codename:"Kite"+HOSTILE,target:'<b>bold</b> & "quotes"',stage:"Screening",updatedAt:now-4*DAY}],
  ["deals","d6",{codename:"Old row",stage:"Screening"}],   // an old deal: no target, type or dates
  ...Array.from({length:10},(_,i)=>["deals","dc"+i,{codename:"Project Cedar "+(i+1),target:"Cedar Example "+(i+1),stage:"Screening",updatedAt:now-(20+i)*DAY}]),
  ["bankers","b1",{name:"Ann Lee",firm:"Northwind Partners",title:"MD",coverage:"Reinsurance, ILS",relationship:"Strong",context:"Met in March; knows the Zephyr process"}],
  ["bankers","b2",{name:"Zoë Example",firm:"Example Advisory",title:"Director",coverage:"Insurtech",relationship:"Active"}],
  ["bankers","b3",{name:"Old Banker"}],   // an old banker: only a name
  ["notes","n1",{dealId:"d1",kind:"Call",text:"The banker from Northwind mentioned a reinsurance deal in March.",createdAt:now-5*DAY}],
  ["notes","n2",{bankerId:"b1",kind:"Meeting",text:"Breakfast with Ann about the sidecar pipeline.",createdAt:now-3*DAY}],
  ["notes","n3",{dealId:"d2",kind:"Question",text:"What is the reserve position?",authorId:"u9",authorName:"The CEO",createdAt:now-2*DAY}],
  ["notes","n4",{dealId:"d2",kind:"Answer",replyTo:"n3",text:"Reserves were reviewed by the actuary.",authorId:"u1",createdAt:now-1*DAY}],
  ["notes","n5",{dealId:"d2",kind:"Alert",text:"New opportunity alert sent to 3 people",to:["ann@example.test"],count:3,createdAt:now-1*DAY}],
  ["notes","nq",{dealId:"d1",kind:"Update",text:"Ancient note about a quokka.",createdAt:now-90*DAY}],   // the 9th newest on d1
  ...Array.from({length:8},(_,i)=>["notes","nr"+i,{dealId:"d1",kind:"Update",text:"Routine update "+(i+1),createdAt:now-(10+i)*DAY}]),
  ["notes","n6",{dealId:"d6",text:"Plain note with no kind or date"}],
];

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
      if(/google\.com\/s2\/favicons/.test(u)) return r.fulfill({status:404,body:""});   // firm logos in the Banker CRM table (not from quick find)
      stray.push(u); return r.fulfill({status:404,body:""}); });
    await p.addInitScript(s=>{ window.__seed=s; },opts.seed||SEED);
    await p.goto(BASE+(opts.hash||"#deals")); await p.waitForTimeout(500);
    if(opts.ceo) await p.evaluate(()=>{ S.session.role="ceo"; route(); });
    await p.waitForTimeout(100);
    return p; }
  const txt=(p,sel)=>p.textContent(sel).then(t=>(t||"").replace(/\s+/g," ").trim()).catch(()=>"");
  const open=async p=>{ await p.keyboard.press("Control+k"); await p.waitForSelector("#qf_q"); };
  const type=async(p,q)=>{ await p.fill("#qf_q",q); await p.waitForTimeout(60); };
  const groups=p=>p.evaluate(()=>Object.fromEntries([...document.querySelectorAll('#qfBody [role=group]')].map(g=>[g.querySelector(".qf-gh").firstChild.textContent.trim(),
    [...g.querySelectorAll('[role=option]')].map(o=>o.textContent.replace(/\s+/g," ").trim())])));
  const names=async(p,g)=>((await groups(p))[g]||[]);
  const active=p=>p.evaluate(()=>document.getElementById("qf_q")?.getAttribute("aria-activedescendant"));
  const focusIn=(p,sel)=>p.evaluate(s=>!!document.activeElement && !!document.activeElement.closest(s),sel);
  const noScroll=p=>p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth && [...document.querySelectorAll("#qfRoot .qf, #qfBody")].every(x=>x.scrollWidth<=x.clientWidth+1));
  const shot=async(p,name)=>{ await p.waitForTimeout(150); await p.screenshot({path:OUTDIR+"/"+name}); fs.mkdirSync(SHOTS,{recursive:true}); fs.copyFileSync(OUTDIR+"/"+name, SHOTS+"/"+name); };
  const writes=p=>p.evaluate(()=>window.__mock.log.length);

  // ---- 1. The control, the dialog and the starting list (Corp Dev)
  let p=await pg();
  ok("header: Find for a signed-in login, with the shortcut in its title", await p.isVisible("#findBtn") && (await txt(p,"#findBtn")).startsWith("Find") && /Ctrl\+K|Cmd\+K/.test(await p.getAttribute("#findBtn","title")));
  const w0=await writes(p), r0=reqs.length;
  await open(p);
  ok("Ctrl+K opens a labelled modal dialog with the box focused and empty", await p.evaluate(()=>{ const d=document.querySelector("#qfRoot [role=dialog]"); return !!d && d.getAttribute("aria-modal")==="true" && document.getElementById(d.getAttribute("aria-labelledby")).textContent==="Find a deal, banker or note" && document.activeElement.id==="qf_q" && document.activeElement.value===""; }));
  ok("the box is a combobox tied to the results", await p.evaluate(()=>{ const i=document.getElementById("qf_q"); return i.getAttribute("role")==="combobox" && i.getAttribute("aria-controls")==="qfList" && !!document.getElementById("qfList") && document.getElementById("qfList").getAttribute("role")==="listbox"; }));
  const rec=await groups(p);
  ok("nothing typed: the five most recently updated deals, labelled", JSON.stringify(Object.keys(rec))==='["Recently updated deals"]' && rec["Recently updated deals"].length===5 && rec["Recently updated deals"][0].startsWith("Project Lumen") && rec["Recently updated deals"][1].startsWith("Project Harbor"), rec);
  ok("a deal shows codename, target, stage and its Add / Acquire tag", await p.evaluate(()=>{ const o=document.querySelector("#qfo_0"); return !!o.querySelector(".trk.trk-add") && !!o.querySelector(".pill") && o.textContent.includes("Diligence") && o.textContent.includes("Tarrow Mutual"); }));
  await p.waitForTimeout(500);
  ok("results announced in a polite live region", (await p.getAttribute("#qfLive","aria-live"))==="polite" && (await txt(p,"#qfLive")).includes("5 recently updated deals"), await txt(p,"#qfLive"));
  await shot(p,"quickfind-recent-desk.png");

  // ---- 2. Matching and ranking
  await type(p,"harbor");
  const h=await names(p,"Deals");
  ok("ranking: names starting with it (Project dropped), then the page's order, then other fields", h.length===3 && h[0].startsWith("Project Harbor") && h[1].startsWith("Harborview") && h[2].startsWith("Project Summit"), h);
  ok("matched elsewhere: one line saying where", h[2].includes("Next step: Call the Harbor team about overlap") && !h[0].includes("Next step"), h);
  ok("matched words are highlighted", await p.evaluate(()=>[...document.querySelectorAll("#qfBody mark")].map(m=>m.textContent.toLowerCase()).every(t=>t==="harbor") && document.querySelectorAll("#qfBody mark").length>=3));
  await type(p,"HARBOR");
  ok("case doesn't matter", (await names(p,"Deals")).length===3);
  await type(p,"zurich");
  const z=await names(p,"Deals");
  ok("accents don't matter (zurich finds Zürich), and the original is shown", z.length===1 && z[0].includes("HQ: Zürich") && (await p.evaluate(()=>document.querySelector("#qfBody mark").textContent))==="Zürich", z);
  await type(p,"ZOE");
  ok("accents in a name: ZOE finds Zoë", (await names(p,"Bankers"))[0]?.startsWith("Zoë Example"));
  await type(p,"northwind reinsurance");
  const nw=await groups(p);
  ok("several words: all in the same record, in any of its fields", (nw.Deals||[]).length===1 && nw.Deals[0].startsWith("Project Harbor") && (nw.Bankers||[]).length===1 && nw.Bankers[0].startsWith("Ann Lee") && (nw.Notes||[]).some(t=>t.includes("Northwind mentioned a reinsurance deal")), nw);
  ok("several words: a record with only one of them is left out (Northwind Holdings has no reinsurance)", !(nw.Deals||[]).some(t=>t.includes("Summit")));
  ok("banker: firm and title shown; coverage line says where", nw.Bankers[0].includes("Northwind Partners · MD") && nw.Bankers[0].includes("Coverage: Reinsurance, ILS"), nw.Bankers);
  ok("note: date, kind, the deal it belongs to and the snippet", /^\d{1,2} \w{3}( \d{4})? · Call · Deal: Project Harbor/.test((nw.Notes||[]).find(t=>t.includes("mentioned"))||""), nw.Notes);
  await type(p,"zephyr");
  ok("Corp Dev: a banker found in relationship context shows the words", (await names(p,"Bankers"))[0]?.includes("Relationship context: Met in March; knows the Zephyr process"));

  // ---- 3. Hostile text stays text
  await type(p,"kite");
  ok("hostile codename and target: shown as text, marked, nothing runs", (await names(p,"Deals"))[0]?.includes(HOSTILE) && (await p.$$("#qfRoot img, #qfRoot [onerror], #qfRoot b b")).length===0 && (await p.evaluate(()=>window.__xss))===undefined && (await names(p,"Deals"))[0].includes('<b>bold</b> & "quotes"'));
  await type(p,"<img");
  ok("typing markup finds it as text", (await names(p,"Deals"))[0]?.includes(HOSTILE) && (await p.evaluate(()=>document.querySelector("#qfBody mark")?.textContent))==="<img" && (await p.evaluate(()=>window.__xss))===undefined);

  // ---- 4. Show all, nothing found
  await type(p,"cedar");
  let c=await groups(p);
  ok("at most 8 a group, then Show all N", c.Deals.length===9 && c.Deals[8]==="Show all 10 deals", c.Deals);
  await p.click('#qfBody [role=option]:has-text("Show all 10 deals")'); await p.waitForTimeout(60);
  c=await groups(p);
  ok("Show all: the whole group, and the box keeps the focus", c.Deals.length===10 && !c.Deals.some(t=>t.startsWith("Show all")) && await p.evaluate(()=>document.activeElement.id==="qf_q"), c.Deals);
  await type(p,"zzqx nothing");
  ok("nothing found: says so plainly and says what was searched", (await txt(p,"#qfBody")).startsWith("Nothing found for “zzqx nothing”.") && (await txt(p,"#qfBody")).includes("Searched deals (codename, target, sector") && (await txt(p,"#qfBody")).includes("notes on deals and bankers") && (await p.getAttribute("#qf_q","aria-expanded"))==="false");
  await shot(p,"quickfind-none-desk.png");
  ok("nothing typed is kept in the browser's storage", await p.evaluate(()=>!/zzqx|cedar|kite|zurich/i.test(JSON.stringify({...localStorage})+JSON.stringify({...sessionStorage})+document.cookie)));
  ok("typing sent nothing and wrote nothing", reqs.length===r0 && (await writes(p))===w0, reqs.slice(r0));

  // ---- 5. Keyboard
  await type(p,"harbor");
  ok("first result is highlighted to start", (await active(p))==="qfo_0" && await p.evaluate(()=>document.getElementById("qfo_0").classList.contains("on") && document.getElementById("qfo_0").getAttribute("aria-selected")==="true"));
  await p.keyboard.press("ArrowDown"); await p.keyboard.press("ArrowDown");
  ok("Down moves through the results", (await active(p))==="qfo_2");
  await p.keyboard.press("ArrowUp");
  ok("Up moves back", (await active(p))==="qfo_1");
  await p.keyboard.press("ArrowUp"); await p.keyboard.press("ArrowUp");
  ok("Up from the first wraps to the last", (await active(p))===`qfo_${(await p.evaluate(()=>S.qf.opts.length))-1}`);
  for(let i=0;i<4;i++) await p.keyboard.press("Tab");
  ok("Tab stays in the panel", await focusIn(p,"#qfRoot .qf"));
  await p.focus("#qf_q"); await p.keyboard.press("Escape"); await p.waitForTimeout(60);
  ok("Escape closes it", !(await p.$("#qfRoot .qf")) && (await p.getAttribute("#findBtn","aria-expanded"))==="false");
  await p.focus('#view tr[data-id="d2"]'); await p.keyboard.press("/"); await p.waitForTimeout(60);
  ok("/ opens it when nothing editable has focus, and the box starts empty again", await p.evaluate(()=>document.activeElement.id==="qf_q" && document.activeElement.value===""));
  await p.keyboard.press("Escape"); await p.waitForTimeout(60);
  ok("Escape returns the focus to where it was", await p.evaluate(()=>document.activeElement.matches('#view tr[data-id="d2"]')));
  await p.fill("#q","a/b"); await p.waitForTimeout(60);
  ok("/ typed in a box is just typed", !(await p.$("#qfRoot .qf")) && (await p.inputValue("#q"))==="a/b");
  await p.fill("#q",""); await p.waitForTimeout(60);
  await p.focus("#q"); await p.keyboard.press("Control+k"); await p.waitForTimeout(60);
  ok("Ctrl+K works from inside a box", await p.evaluate(()=>document.activeElement.id==="qf_q"));
  await p.keyboard.press("Escape"); await p.waitForTimeout(60);
  await p.click("#findBtn"); await p.waitForTimeout(60);
  ok("the Find button opens it", await p.evaluate(()=>document.activeElement.id==="qf_q"));
  await p.click(".qf-scrim",{position:{x:10,y:10}}); await p.waitForTimeout(60);
  ok("clicking outside closes it", !(await p.$("#qfRoot .qf")));

  // ---- 6. Opening results (Corp Dev: the editor)
  await p.goto(BASE+"#deals"); await p.waitForTimeout(150);
  await p.evaluate(()=>document.activeElement.blur());
  await open(p); await type(p,"lumen"); await p.keyboard.press("Enter"); await p.waitForTimeout(250);
  ok("Enter opens the deal through its route, in the editor", (await p.evaluate(()=>location.hash))==="#deal/d2" && await p.isVisible("#dealForm") && (await p.inputValue("#f_codename"))==="Project Lumen" && !(await p.$("#qfRoot .qf")));
  ok("focus moves into the drawer", await focusIn(p,"#drawerRoot .drawer"));
  await p.keyboard.press("Escape"); await p.waitForTimeout(150);
  ok("closing the drawer goes back to the view and to the Find button", (await p.evaluate(()=>location.hash))==="#deals" && await p.evaluate(()=>document.activeElement.id==="findBtn"));
  await open(p); await type(p,"sidecar");
  ok("Corp Dev: banker notes are found", (await names(p,"Notes"))[0]?.includes("Meeting · Banker: Ann Lee (Northwind Partners)"), await names(p,"Notes"));
  await p.keyboard.press("Enter"); await p.waitForTimeout(250);
  ok("a banker note opens its banker", (await p.evaluate(()=>location.hash))==="#banker/b1" && await p.isVisible("#bankerForm") && (await p.inputValue("#b_name"))==="Ann Lee");
  const hl=await p.evaluate(()=>history.length);
  await open(p); await type(p,"summit"); await p.keyboard.press("Enter"); await p.waitForTimeout(250);
  ok("with a drawer open and nothing changed, the result replaces it (the address is replaced, not added)", (await p.evaluate(()=>location.hash))==="#deal/d3" && (await p.inputValue("#f_codename"))==="Project Summit" && (await p.evaluate(()=>history.length))===hl);
  await open(p); await type(p,"quokka");
  ok("Corp Dev: every note on a deal is found (the editor lists them all)", (await names(p,"Notes")).length===1);
  await p.keyboard.press("Escape"); await p.waitForTimeout(60);
  ok("Escape with a drawer open closes only the finder", await p.isVisible("#dealForm") && (await p.evaluate(()=>location.hash))==="#deal/d3");
  // unsaved changes
  await p.fill("#f_nextStep","Typed but not saved"); await p.waitForTimeout(50);
  await open(p); await type(p,"lumen"); await p.keyboard.press("Enter"); await p.waitForTimeout(200);
  ok("unsaved changes: nothing opens, the panel says so", (await p.evaluate(()=>location.hash))==="#deal/d3" && (await txt(p,"#qfMsg")).includes("The form in the drawer has unsaved changes.") && (await txt(p,"#qfMsg")).includes("Project Lumen") && await p.isVisible("#qfRoot .qf"));
  ok("unsaved changes: the typing is still in the form", (await p.inputValue("#f_nextStep"))==="Typed but not saved");
  await p.click('#qfMsg [data-act="qf-back"]'); await p.waitForTimeout(80);
  ok("Back to the form: the finder closes, the form is as it was", !(await p.$("#qfRoot .qf")) && (await p.inputValue("#f_nextStep"))==="Typed but not saved" && await focusIn(p,"#drawerRoot .drawer"));
  await p.fill("#n_text","A half-written note"); await p.fill("#f_nextStep","Call the Harbor team about overlap");
  await open(p); await type(p,"lumen"); await p.keyboard.press("Enter"); await p.waitForTimeout(150);
  ok("unsaved changes: a half-written note counts too", (await p.evaluate(()=>location.hash))==="#deal/d3" && (await txt(p,"#qfMsg")).includes("unsaved changes"));
  await p.keyboard.press("Escape"); await p.fill("#n_text",""); await p.keyboard.press("Escape"); await p.waitForTimeout(150);
  await p.click('button[data-act="new-deal"]'); await p.waitForSelector("#dealForm"); await p.fill("#f_codename","Project Heron");
  await open(p); await type(p,"lumen"); await p.keyboard.press("Enter"); await p.waitForTimeout(150);
  ok("unsaved changes: a new deal with something typed", (await txt(p,"#qfMsg")).includes("unsaved changes") && (await p.inputValue("#f_codename"))==="Project Heron");
  await p.keyboard.press("Escape"); await p.keyboard.press("Escape"); await p.waitForTimeout(150);
  ok("Corp Dev wrote nothing while finding", (await writes(p))===w0, await p.evaluate(()=>window.__mock.log));
  await p.goto(BASE+"#banker/b1"); await p.waitForSelector("#bankerForm");
  await p.fill("#n_text","Called about the Zephyr process"); await p.click('button[data-act="add-note"]'); await p.waitForTimeout(300);
  await open(p); await type(p,"summit"); await p.keyboard.press("Enter"); await p.waitForTimeout(250);
  ok("after logging an interaction, a result opens (the last contact the page moved isn't unsaved typing)", (await p.evaluate(()=>location.hash))==="#deal/d3" && !(await p.$("#qfRoot .qf")));

  // ---- 7. Someone else's edit, and a deletion, while it's open
  await p.goto(BASE+"#deals"); await p.waitForTimeout(150);
  await open(p); await type(p,"lumen");
  await p.evaluate(()=>window.__mock.otherSave("deals","d2",{codename:"Project Lumen Two"})); await p.waitForTimeout(300);
  ok("someone else's save shows in the open results; the box keeps its text and the focus", (await names(p,"Deals"))[0]?.startsWith("Project Lumen Two") && (await p.inputValue("#qf_q"))==="lumen" && await p.evaluate(()=>document.activeElement.id==="qf_q"));
  await p.evaluate(()=>window.__mock.otherDelete("deals","d2"));  await p.waitForTimeout(300);
  ok("someone else deletes it: it leaves the open results", (await txt(p,"#qfBody")).startsWith("Nothing found for “lumen”.") && await p.evaluate(()=>document.activeElement.id==="qf_q"));
  await p.keyboard.press("Escape");
  await p.evaluate(()=>{ location.hash="#deal/gone"; }); await p.waitForTimeout(200);
  ok("a deal that isn't there: the page's own message (as quick find's routes use)", (await txt(p,"#toastRoot")).includes("That deal isn't in the tracker"));
  await p.close();

  // ---- 8. CEO login
  p=await pg({ceo:true, hash:"#ceo"});
  const wc=await writes(p);
  ok("CEO: Find in the header", await p.isVisible("#findBtn"));
  await open(p); await type(p,"quokka");
  ok("CEO: a note older than the drawer's 8 latest isn't found", (await txt(p,"#qfBody")).startsWith("Nothing found") && (await txt(p,"#qfBody")).includes("the notes and questions you can see on each deal"));
  await type(p,"routine update");
  const cr=await names(p,"Notes");
  ok("CEO: the notes the read-only drawer shows are found (its 8 latest on a deal)", cr.length===7 && !cr.some(t=>t.includes("Routine update 8")), cr);
  await type(p,"opportunity alert");
  ok("CEO: alert notes are never shown", (await txt(p,"#qfBody")).startsWith("Nothing found"));
  await type(p,"reserve");
  const cq=await names(p,"Notes");
  ok("CEO: questions and answers on a deal are found, as its Questions section shows them", cq.some(t=>t.includes("Question · Deal: Project Lumen")) && cq.some(t=>t.includes("Answer · Deal: Project Lumen")), cq);
  await type(p,"sidecar");
  ok("CEO: banker notes aren't found (the CEO can't open a banker)", (await txt(p,"#qfBody")).startsWith("Nothing found"));
  await type(p,"zephyr");
  const cz=await names(p,"Bankers");
  ok("CEO: bankers are found (the Banker CRM is open to the CEO), context not quoted", cz.length===1 && cz[0].includes("Found in their relationship context") && !cz[0].includes("Zephyr process"), cz);
  await p.keyboard.press("Enter"); await p.waitForTimeout(300);
  ok("CEO: a banker opens their row in the Banker CRM, no drawer", (await p.evaluate(()=>location.hash))==="#bankers" && !(await p.$("#drawerRoot .drawer")) && await p.evaluate(()=>document.activeElement.matches('tr[data-id="b1"]')));
  await shot(p,"quickfind-ceo-banker-row-desk.png");
  await open(p); await type(p,"harbor"); await p.keyboard.press("Enter"); await p.waitForTimeout(250);
  ok("CEO: a deal opens the read-only drawer", (await p.evaluate(()=>location.hash))==="#deal/d1" && await p.isVisible("#drawerRoot .drawer") && !(await p.$("#dealForm")) && await focusIn(p,"#drawerRoot .drawer"));
  await p.keyboard.press("Escape"); await p.waitForTimeout(150);
  await open(p); await type(p,"reserve"); await p.waitForTimeout(450);
  await shot(p,"quickfind-ceo-desk.png");
  await p.keyboard.press("Escape");
  ok("CEO: wrote nothing", (await writes(p))===wc, await p.evaluate(()=>window.__mock.log));
  await p.close();

  // ---- 9. Example data, a tracker with bankers and no deals, old rows
  p=await pg({seed:[]});
  ok("example data: shown", await p.evaluate(()=>demoMode()));
  await open(p);
  const ex=await names(p,"Recently updated deals");
  ok("example data: the starting list is the example deals, tagged", ex.length===5 && await p.evaluate(()=>document.querySelectorAll("#qfBody .ex").length===5), ex);
  await type(p,"qoe");
  ok("example data: a note found", (await names(p,"Notes"))[0]?.includes("Deal: Project Harbor"));
  await type(p,"jordan");
  await p.keyboard.press("Enter"); await p.waitForTimeout(300);
  ok("example data: a banker opens their row (no drawer for examples)", (await p.evaluate(()=>location.hash))==="#bankers" && await p.evaluate(()=>document.activeElement.matches('tr[data-id="xb1"]')));
  await open(p); await type(p,"summit"); await p.keyboard.press("Enter"); await p.waitForTimeout(250);
  ok("example data: a deal opens read only, nothing written", (await p.evaluate(()=>location.hash))==="#deal/xd2" && !(await p.$("#dealForm")) && (await writes(p))===0);
  await p.close();
  p=await pg({seed:[["bankers","b1",{name:"Ann Lee",firm:"Northwind Partners"}]]});
  await open(p);
  ok("no deals yet: says so", (await txt(p,"#qfBody"))==="No deals yet. Type to find a banker or a note.");
  await type(p,"ann");
  ok("no deals yet: bankers still found", (await names(p,"Bankers")).length===1);
  await p.close();
  p=await pg();
  await open(p); await type(p,"old");
  const old=await groups(p);
  ok("old rows without fields: found and shown without gaps", (old.Deals||[])[0]?.startsWith("Old row") && (old.Bankers||[])[0]==="Old Banker", old);
  await type(p,"plain note");
  ok("an old note without kind or date: Update, n/d", (await names(p,"Notes"))[0]?.startsWith("n/d · Update · Deal: Old row"), await names(p,"Notes"));
  await p.close();

  // ---- 10. Phone
  p=await pg({vp:{width:390,height:844}});
  ok("phone: Find is in the header", await p.isVisible("#findBtn") && !(await p.isVisible("#findBtn .qfkbd")));
  ok("phone, closed: no sideways scroll", await noScroll(p));
  await shot(p,"quickfind-header-phone.png");
  await p.click("#findBtn"); await p.waitForSelector("#qf_q");
  ok("phone: the panel fills the width", await p.evaluate(()=>{ const r=document.querySelector("#qfRoot .qf").getBoundingClientRect(); return r.left===0 && Math.round(r.width)===390; }));
  await shot(p,"quickfind-recent-phone.png");
  await type(p,"northwind reinsurance");
  ok("phone, results: no sideways scroll", await noScroll(p));
  await shot(p,"quickfind-results-phone.png");
  await type(p,"zzqx");
  ok("phone, nothing found: no sideways scroll", await noScroll(p));
  await p.close();
  p=await pg(); await open(p); await type(p,"northwind reinsurance"); await p.waitForTimeout(450);
  await shot(p,"quickfind-results-desk.png");
  await p.close();

  ok("nothing typed reached storage or the console", !logs.some(l=>/northwind reinsurance|quokka|zzqx/i.test(l)));
  ok("no stray requests", stray.length===0, stray);
  ok("no page errors", errs.length===0, errs);
  console.log(`${pass} passed, ${fail} failed`); await b.close(); process.exit(fail?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
