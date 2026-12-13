// Every note counts: the page reads the whole of deals, bankers and notes, however many there are, and keeps counts,
// searches, questions and activity right. Part 1 reproduces the owner's finding: one old unanswered CEO question and
// more than 1,000 newer, unrelated notes (Supabase returns at most 1,000 rows a request, as tests/web/mock-supabase.js
// now does); the open-question count, the CEO view's "needs attention", the deal's Questions section and Quick find
// must all still see the question. Every deal, company, person and note here is made up.
const OUTDIR=require("path").join(__dirname,"../out"); require("fs").mkdirSync(OUTDIR,{recursive:true});
const { chromium } = require("playwright"); const fs=require("fs"), path=require("path");
const WEB=path.join(__dirname,"../../web"); const MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8"); const BASE="http://localhost:8124/";
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };
const now=Date.now(), DAY=86400e3;

// One active deal with an old, unanswered CEO question; another with a long run of routine notes, all newer.
function seedOld(extra){
  const s=[
    ["deals","d1",{codename:"Project Harbor",target:"Calloway Insurance Co",stage:"LOI",ev:120,updatedAt:now-2*DAY,createdAt:now-90*DAY}],
    ["deals","d2",{codename:"Project Lumen",target:"Tarrow Mutual",stage:"Diligence",ev:80,updatedAt:now-1*DAY,createdAt:now-90*DAY}],
    ["bankers","b1",{name:"Ann Lee",firm:"Northwind Partners",lastContact:new Date(now-5*DAY).toISOString().slice(0,10)}],
    ["notes","q1",{dealId:"d1",kind:"Question",text:"What is the quokka exposure in the reserve study?",authorId:"u9",authorName:"The CEO",createdAt:now-60*DAY}],
  ];
  for(let i=0;i<(extra||1100);i++) s.push(["notes","r"+i,{dealId:"d2",kind:"Update",text:"Routine diligence update "+i,createdAt:now-30*DAY+i*1000}]);
  return s;
}

(async()=>{
  const b=await chromium.launch(); const errs=[];
  async function pg(opts={}){
    const ctx=await b.newContext({viewport:opts.vp||{width:1440,height:900}});
    const p=await ctx.newPage(); p.on("pageerror",e=>errs.push(String(e)));
    await ctx.route("**/*",r=>{ const u=r.request().url();
      if(u.includes("/functions/v1/")) return r.fulfill({status:404,contentType:"application/json",body:'{"code":"NOT_FOUND"}'});
      if(/supabase\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:MOCK});
      if(/config\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:'window.DEALDESK_CONFIG={supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k"};'});
      if(u.startsWith(BASE)) return r.fulfill({contentType:"text/html",body:fs.readFileSync(WEB+"/index.html","utf8")});
      return r.fulfill({status:404,body:""}); });
    await p.addInitScript(s=>{ window.__seed=s; },opts.seed||seedOld());
    if(opts.init) await p.addInitScript(opts.init);
    await p.goto(BASE+(opts.hash||"#ceo"));
    if(opts.noWait) return p;
    await p.waitForFunction(()=>window.S && S.loaded && S.loaded.deals && S.loaded.bankers && S.loaded.notes, null, {timeout:20000}).catch(()=>{});
    await p.waitForTimeout(400);
    if(opts.ceo){ await p.evaluate(()=>{ S.session.role="ceo"; route(); }); await p.waitForTimeout(100); }
    return p; }
  const txt=(p,sel)=>p.textContent(sel).then(t=>(t||"").replace(/\s+/g," ").trim()).catch(()=>"");

  // ---- Part 1: the owner's finding
  let p=await pg({ceo:true});
  ok("all 1,104 rows loaded (1,101 notes)", await p.evaluate(()=>S.notes.length)===1101, await p.evaluate(()=>S.notes.length));
  const attn=await txt(p,'[data-act="ceo-drill"][data-v="attention"]');
  ok("CEO view: Harbor's open question counts towards needs attention", /^1\b/.test(attn) && attn.includes("1 open question"), attn);
  await p.click('[data-act="ceo-drill"][data-v="attention"]'); await p.waitForTimeout(100);
  ok("CEO view: the needs attention list shows Harbor with its question tag", (await txt(p,"#ceoDeals")).includes("Project Harbor") && (await txt(p,"#ceoDeals .qtag")).includes("1 question"), await txt(p,"#ceoDeals"));
  await p.evaluate(()=>goRecord("deal","d1","view")); await p.waitForTimeout(200);
  ok("the deal's Questions section shows the open question", (await txt(p,"#qBox")).includes("quokka exposure") && (await txt(p,"#qBox")).includes("Open"), await txt(p,"#qBox"));
  await p.evaluate(()=>closeDrawer()); await p.waitForTimeout(100);
  await p.keyboard.press("Control+k"); await p.waitForSelector("#qf_q"); await p.fill("#qf_q","quokka"); await p.waitForTimeout(100);
  ok("Quick find finds the question", (await txt(p,"#qfBody")).includes("quokka exposure"), await txt(p,"#qfBody"));
  await p.context().close();

  p=await pg({hash:"#deals"});
  ok("Deals tab: the Open questions filter counts Harbor", (await txt(p,'[data-act="dfilter"][data-v="questions"]')).includes("1"), await txt(p,'.fchips'));
  ok("Deals tab: Harbor carries its question tag", (await txt(p,'tr[data-id="d1"] .qtag')).includes("1 question"));
  await p.fill("#q","quokka"); await p.dispatchEvent("#q","input"); await p.waitForTimeout(150);
  ok("Deals tab search finds Harbor through the note", (await txt(p,"table.cards tbody")).includes("Project Harbor"), await txt(p,"table.cards tbody"));
  await p.context().close();

  ok("no page errors", errs.length===0, errs.slice(0,5));
  await b.close();
  console.log(`${pass} passed, ${fail} failed`); process.exit(fail?1:0);
})().catch(e=>{ console.error(e); console.log(`${pass} passed, ${fail+1} failed`); process.exit(1); });
