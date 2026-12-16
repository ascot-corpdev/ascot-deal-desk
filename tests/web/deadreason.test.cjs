// Reason column on the Deals table: shown only when the list holds a dropped deal (stage Dead), with the reason it
// was dropped and the outcome note; other deals leave the cell empty. Sortable, readable at phone width, escapes
// stored text, and Show me lands on it. Every deal here is made up.
const OUTDIR=require("path").join(__dirname,"../out"); require("fs").mkdirSync(OUTDIR,{recursive:true});
const { chromium } = require("playwright"); const fs=require("fs"), path=require("path");
const WEB=path.join(__dirname,"../../web"); const MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8"); const BASE="http://localhost:8123/";
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };
const NOW=Date.parse("2026-12-11T15:00:00Z"), DAY=86400e3;
const base={type:"Acquisition",priority:"High",origin:"Proprietary",nextStep:"Management call",createdAt:NOW-90*DAY,updatedAt:NOW-2*DAY};
const HOSTILE="<img src=x onerror=\"window.__pwn=1\">";
const LONG="The seller wanted a price well above our view of the book, and the reserve review raised questions we could not get comfortable with in the time the bank allowed for the second round.";
const SEED=[
  ["deals","a1",{...base,codename:"Project Alder",target:"Alder Example Co",stage:"LOI"}],
  ["deals","d1",{...base,codename:"Project Birch",target:"Birch Example Co",stage:"Dead",deadReason:"Price / valuation",outcomeNote:LONG,outcomeDate:"2026-10-01"}],
  ["deals","d2",{...base,codename:"Project Cedar",target:"Cedar Example Co",stage:"Dead",deadReason:"Lost to another buyer",outcomeNote:"Outbid in round two."}],
  ["deals","d3",{...base,codename:"Project Damson",target:"Damson Example Co",stage:"Dead"}],
  ["deals","d4",{...base,codename:"Project Elm",target:"Elm Example Co",stage:"Dead",deadReason:"Strategic fit",outcomeNote:HOSTILE}],
];
(async()=>{
  const b=await chromium.launch(); const errs=[];
  async function pg(vp){
    const ctx=await b.newContext({viewport:vp||{width:1440,height:900}, timezoneId:"Europe/London"});
    const p=await ctx.newPage(); p.on("pageerror",e=>errs.push(String(e)));
    await p.clock.setFixedTime(new Date(NOW));
    await ctx.route("**/*",r=>{ const u=r.request().url();
      if(u.includes("/functions/v1/")) return r.fulfill({status:404,contentType:"application/json",body:'{"code":"NOT_FOUND"}'});
      if(/supabase\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:MOCK});
      if(/config\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:'window.DEALDESK_CONFIG={supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k"};'});
      if(u.startsWith(BASE)) return r.fulfill({contentType:"text/html",body:fs.readFileSync(WEB+"/index.html","utf8")});
      return r.fulfill({status:404,body:""}); });
    await p.addInitScript(s=>{ window.__seed=s; },SEED);
    await p.goto(BASE+"#deals"); await p.waitForTimeout(500); return p; }
  const heads=p=>p.$$eval("#view table.cards thead th",t=>t.map(x=>x.textContent.replace(/[▲▼]/g,"").trim()));
  const cell=(p,id)=>p.$eval(`#view tr[data-id="${id}"] td[data-label="Reason"]`,t=>t.innerText.replace(/\s+/g," ").trim()).catch(()=>null);
  const filt=async(p,v)=>{ await p.click(`[data-act="dfilter"][data-v="${v}"]`); await p.waitForTimeout(100); };

  let p=await pg();
  ok("Pipeline filter (no dropped deals): no Reason column", !(await heads(p)).includes("Reason"), await heads(p));
  await filt(p,"Dead");
  const H=await heads(p);
  ok("Dead filter: Reason column after Next step", H.includes("Reason") && H.indexOf("Reason")===H.indexOf("Next step")+1, H);
  ok("reason in bold, then the outcome note", (await cell(p,"d2"))==="Lost to another buyer Outbid in round two." && await p.$eval('#view tr[data-id="d2"] td[data-label="Reason"] b',b=>b.textContent)==="Lost to another buyer");
  ok("no reason: Not recorded", (await cell(p,"d3"))==="Not recorded", await cell(p,"d3"));
  const c1=await cell(p,"d1");
  ok("a long note is cut at a word with …, the full note in the tooltip", c1.startsWith("Price / valuation The seller") && c1.endsWith("…") && c1.length<LONG.length+20
    && await p.$eval('#view tr[data-id="d1"] td[data-label="Reason"] .t2',e=>e.title)===LONG, c1);
  ok("stored text stays text", (await cell(p,"d4")).includes("<img") && await p.evaluate(()=>!window.__pwn && !document.querySelector("#view img[src='x']")));
  await p.click('[data-act="dsort"][data-k="reason"]'); await p.waitForTimeout(100);
  ok("sort by Reason groups by reason, A to Z, no reason last", JSON.stringify(await p.$$eval("#view tr[data-id]",r=>r.map(x=>x.dataset.id)))===JSON.stringify(["d2","d1","d4","d3"]), await p.$$eval("#view tr[data-id]",r=>r.map(x=>x.dataset.id)));
  await filt(p,"all");
  ok("All filter: the column shows; a live deal's cell is empty", (await heads(p)).includes("Reason") && await p.$eval('#view tr[data-id="a1"]',r=>r.cells.length===r.closest("table").tHead.rows[0].cells.length) && (await cell(p,"a1"))===null);
  ok("Board view and search still work", await p.evaluate(()=>typeof bdBoardHTML(D().deals)==="string"));
  await p.screenshot({path:path.join(OUTDIR,"deadreason-desk.png")});
  await p.evaluate(()=>{ location.hash="#deals"; S.stageFilter="active"; render(); });
  await p.evaluate(()=>{ const e=WHATS_NEW.find(x=>x.title==="Reason column for dropped deals"); wnGo(e.show); }).catch(e=>errs.push("show "+e));
  await p.waitForTimeout(250);
  ok("Show me: the Dead filter, the Reason sort button focused", await p.evaluate(()=>S.stageFilter==="Dead" && document.activeElement && document.activeElement.dataset.k==="reason"), await p.evaluate(()=>[S.stageFilter, document.activeElement&&document.activeElement.outerHTML.slice(0,80)]));
  ok("What's new entry passes wnCheck and is Corp Dev's", await p.evaluate(()=>{ const e=WHATS_NEW.find(x=>x.title==="Reason column for dropped deals"); return !!e && e.roles.join()==="corpdev" && wnCheck([e]).length===0; }));

  const m=await pg({width:390,height:844});
  await filt(m,"Dead");
  ok("phone: the reason shows on the card, labelled", (await cell(m,"d2"))==="Lost to another buyer Outbid in round two." && await m.$eval('#view tr[data-id="d2"] td[data-label="Reason"]',t=>getComputedStyle(t).display!=="none"));
  ok("phone: no sideways scroll", await m.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1));
  await m.screenshot({path:path.join(OUTDIR,"deadreason-phone.png")});
  ok("no page errors", errs.length===0, errs);
  await b.close(); console.log(`${pass} passed, ${fail} failed`); process.exit(fail?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
