// Banks first on a deal: the deal editor's Bankers on this deal chooses the bank or firm first (Add firm), then,
// optionally, that firm's bankers. A firm can be on a deal with no banker ticked (doc.bankFirms); the Deals table,
// the deal view and the CSV show it, each firm once. Removing a firm unticks its bankers; a deal saved before
// bankFirms opens with its bankers' firms chosen; Introduced by still checks the ticked bankers; stored text stays
// text; the CEO has no editor; the phone layout doesn't scroll sideways. Every name here is made up.
const OUTDIR=require("path").join(__dirname,"../out"); require("fs").mkdirSync(OUTDIR,{recursive:true});
const { chromium } = require("playwright"); const fs=require("fs"), path=require("path");
const WEB=path.join(__dirname,"../../web"); const MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8"); const BASE="http://localhost:8123/";
const MOCK_CEO=MOCK.replace('display_name:"Corp Dev 2", role:"corpdev"','display_name:"Chief Exec", role:"ceo"');
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };
const NOW=Date.parse("2026-12-16T15:00:00Z"), DAY=86400e3;
const HOSTILE='<img src=x onerror="window.__pwn=1">Evil & Co';
const base={type:"Acquisition",priority:"High",origin:"Banker-led",stage:"LOI",nextStep:"Management call",createdAt:NOW-60*DAY,updatedAt:NOW-2*DAY};
const SEED=[
  ["bankers","b1",{name:"Ava Stone",firm:"Northgate Partners",relationship:"Active"}],
  ["bankers","b2",{name:"Ben Ortiz",firm:"Northgate Partners",relationship:"Active"}],
  ["bankers","b3",{name:"Cleo Marsh",firm:"Ridgeway Capital",relationship:"Strong"}],
  ["bankers","b4",{name:"Dev Rao",firm:"",relationship:"New"}],
  ["bankers","b5",{name:'<b onmouseover="window.__pwn=2">Eve</b>',firm:HOSTILE,relationship:"New"}],
  ["deals","dA",{...base,codename:"Project Alder",target:"Alder Example Co",bankerIds:["b3"]}],
  ["deals","dB",{...base,codename:"Project Birch",target:"Birch Example Co",bankerIds:[]}],
  ["deals","dC",{...base,codename:"Project Cedar",target:"Cedar Example Co",bankerIds:["b1"],introducedBy:"b1"}],
  ["deals","dD",{...base,codename:"Project Damson",target:"Damson Example Co",bankerIds:[]}],
  ["deals","dE",{...base,codename:"Project Elm",target:"Elm Example Co",bankerIds:["b3"],bankFirms:["Northgate Partners"," ridgeway capital "]}],
];
(async()=>{
  const b=await chromium.launch(); const errs=[];
  async function pg(opts={}){
    const ctx=await b.newContext({viewport:opts.vp||{width:1440,height:900}, timezoneId:"Europe/London", acceptDownloads:true});
    const p=await ctx.newPage(); p.on("pageerror",e=>errs.push(String(e)));
    await p.clock.setFixedTime(new Date(NOW));
    await ctx.route("**/*",r=>{ const u=r.request().url();
      if(u.includes("/functions/v1/")) return r.fulfill({status:404,contentType:"application/json",body:'{"code":"NOT_FOUND"}'});
      if(/supabase\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:opts.ceo?MOCK_CEO:MOCK});
      if(/config\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:'window.DEALDESK_CONFIG={supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k"};'});
      if(u.startsWith(BASE)) return r.fulfill({contentType:"text/html",body:fs.readFileSync(WEB+"/index.html","utf8")});
      return r.fulfill({status:404,body:""}); });
    await p.addInitScript(s=>{ window.__seed=s; },SEED);
    await p.goto(BASE+"#deals"); await p.waitForTimeout(600); return p; }
  const open=async(p,id)=>{ await p.click(`#view tr[data-id="${id}"] td:first-child`); await p.waitForSelector("#dealForm"); await p.waitForTimeout(100); };
  const save=async p=>{ await p.click('[data-act="save-deal"]'); await p.waitForTimeout(300); };
  const doc=(p,id)=>p.evaluate(i=>window.__mock.doc("deals",i),id);
  const shown=p=>p.$$eval("#drawerRoot .bkfirm:not([hidden])",bs=>bs.map(e=>e.querySelector(".bkfh > b").textContent));
  const ticked=p=>p.$$eval("#drawerRoot input[name=bk]:checked",bs=>bs.map(e=>e.value));
  const chips=(p,id)=>p.$$eval(`#view tr[data-id="${id}"] td[data-label="Bankers"] .firmchips > span`,s=>s.map(x=>[...x.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent).join("").trim()));
  const addFirm=async(p,label)=>{ const v=await p.$eval("#bkFirmPick",(s,l)=>[...s.options].find(o=>o.textContent.startsWith(l)).value,label); await p.selectOption("#bkFirmPick",v); await p.click('[data-act="bk-firm-add"]'); await p.waitForTimeout(60); };

  let p=await pg();
  // an existing deal with only bankerIds: its firm opens chosen, its banker ticked
  await open(p,"dA");
  const opts=await p.$$eval("#bkFirmPick option",o=>o.map(x=>x.textContent));
  ok("chooser: a labelled select of distinct firms, A to Z, with counts, No firm last", await p.$eval("#bkFirmPick",s=>s.closest("label").textContent.startsWith("Bank / firm"))
    && opts[0]==="Choose a bank or firm" && opts.length===5 && opts.indexOf("Northgate Partners (2 bankers)")>0 && opts.indexOf("Northgate Partners (2 bankers)")<opts.indexOf("Ridgeway Capital (1 banker), added")
    && opts[4]==="No firm (1 banker)" && opts.includes(HOSTILE+" (1 banker)"), opts);
  ok("an existing deal opens with its bankers' firms chosen and ticked", JSON.stringify(await shown(p))==='["Ridgeway Capital"]' && JSON.stringify(await ticked(p))==='["b3"]', [await shown(p), await ticked(p)]);
  ok("an added firm can't be added twice", await p.$eval('#bkFirmPick option[value="f:ridgeway capital"]',o=>o.disabled));
  // choosing a firm shows its bankers, unticked; focus goes to the first
  await addFirm(p,"Northgate Partners");
  ok("Add firm: the firm's bankers show, none ticked, under 'Select individual bankers (optional)'", JSON.stringify(await shown(p))==='["Northgate Partners","Ridgeway Capital"]'
    && JSON.stringify(await ticked(p))==='["b3"]' && await p.$$eval('#drawerRoot .bkfirm[data-fk="f:northgate partners"] input[name=bk]',bs=>bs.map(e=>e.closest("label").textContent.trim()).join("|"))==="Ava Stone|Ben Ortiz"
    && await p.$eval('#drawerRoot .bkfirm[data-fk="f:northgate partners"] legend',l=>l.textContent)==="Select individual bankers (optional)");
  ok("Add firm: focus on its first banker, keyboard reachable", await p.evaluate(()=>document.activeElement && document.activeElement.value==="b1"));
  await p.screenshot({path:path.join(OUTDIR,"bankfirm-editor.png")});
  await save(p);
  let A=await doc(p,"dA");
  ok("save: bankFirms holds both firms, bankerIds unchanged", JSON.stringify(A.bankFirms)==='["Northgate Partners","Ridgeway Capital"]' && JSON.stringify(A.bankerIds)==='["b3"]', A);
  ok("Deals table: the banker's firm then the firm-only firm, each once", JSON.stringify(await chips(p,"dA"))==='["Ridgeway Capital","Northgate Partners"]', await chips(p,"dA"));

  ok("a stored firm matching a ticked banker's firm (any case or spacing) shows once", JSON.stringify(await chips(p,"dE"))==='["Ridgeway Capital","Northgate Partners"]', await chips(p,"dE"));
  // firm only on a deal with nothing
  const tidyBefore=await p.evaluate(()=>tdItems().some(i=>i.key==="banker:dB"));
  await open(p,"dB");
  ok("a deal with no bankers: no firm shown, a plain line says so", (await shown(p)).length===0 && await p.$eval("#bkNone",e=>!e.hidden));
  await addFirm(p,"Northgate Partners"); await save(p);
  let B=await doc(p,"dB");
  ok("firm-only save: bankFirms stored, no banker", JSON.stringify(B.bankFirms)==='["Northgate Partners"]' && JSON.stringify(B.bankerIds)==="[]", B);
  ok("Tidy up: a banker-led deal with a firm but no banker is no longer flagged as having no banker", tidyBefore && !(await p.evaluate(()=>tdItems().some(i=>i.key==="banker:dB"))), tidyBefore);
  ok("firm-only: the firm chip shows in the Deals table", JSON.stringify(await chips(p,"dB"))==='["Northgate Partners"]', await chips(p,"dB"));

  // ticking a banker stores the banker and its firm
  await open(p,"dD"); await addFirm(p,"Ridgeway Capital"); await p.check('#drawerRoot input[name=bk][value="b3"]');
  await p.evaluate(()=>{ const e=document.querySelector('#drawerRoot input[name=bk][value="b2"]'); e.checked=true; e.dispatchEvent(new Event("change",{bubbles:true})); });   // as a paste or the conflict panel would
  ok("a banker ticked elsewhere brings its firm into view", JSON.stringify(await shown(p))==='["Northgate Partners","Ridgeway Capital"]');
  await save(p);
  let Dd=await doc(p,"dD");
  ok("ticking bankers stores bankerIds and their firms", JSON.stringify([...Dd.bankerIds].sort())==='["b2","b3"]' && JSON.stringify(Dd.bankFirms)==='["Northgate Partners","Ridgeway Capital"]', Dd);
  ok("two bankers at one firm: one chip per firm", JSON.stringify(await chips(p,"dD"))==='["Ridgeway Capital","Northgate Partners"]' || JSON.stringify(await chips(p,"dD"))==='["Northgate Partners","Ridgeway Capital"]', await chips(p,"dD"));

  // removing a firm unticks its bankers
  await open(p,"dA");
  await p.click('#drawerRoot .bkfirm[data-fk="f:ridgeway capital"] [data-act="bk-firm-rm"]'); await p.waitForTimeout(60);
  ok("Remove: the firm goes, its bankers unticked, focus back on the chooser", JSON.stringify(await shown(p))==='["Northgate Partners"]' && (await ticked(p)).length===0
    && await p.evaluate(()=>document.activeElement && document.activeElement.id==="bkFirmPick") && !(await p.$eval('#bkFirmPick option[value="f:ridgeway capital"]',o=>o.disabled)));
  ok("Remove has a label naming the firm", await p.$eval('#drawerRoot .bkfirm[data-fk="f:northgate partners"] [data-act="bk-firm-rm"]',e=>e.getAttribute("aria-label"))==="Remove Northgate Partners from this deal");
  await save(p); A=await doc(p,"dA");
  ok("save after Remove: banker and firm gone", JSON.stringify(A.bankerIds)==="[]" && JSON.stringify(A.bankFirms)==='["Northgate Partners"]', A);

  // Introduced by still checks the ticked bankers
  await open(p,"dC");
  ok("Introduced by: the introducer's firm open, the introducer ticked and chosen", JSON.stringify(await shown(p))==='["Northgate Partners"]' && await p.$eval("#f_introducedBy",s=>s.value)==="b1");
  await p.click('#drawerRoot .bkfirm[data-fk="f:northgate partners"] [data-act="bk-firm-rm"]'); await save(p);
  ok("Introduced by: removing the introducer's firm stops the save with the usual message", (await p.textContent("#toastRoot")).includes("Tick Ava Stone (Northgate Partners) under Bankers on this deal") && JSON.stringify((await doc(p,"dC")).bankerIds)==='["b1"]', await p.textContent("#toastRoot"));
  await addFirm(p,"Northgate Partners"); await p.check('#drawerRoot input[name=bk][value="b1"]'); await p.selectOption("#f_introducedBy","b1"); await save(p);
  const C=await doc(p,"dC");
  ok("Introduced by: tick again and it is as it was (nothing to save)", C.introducedBy==="b1" && JSON.stringify(C.bankerIds)==='["b1"]' && !("bankFirms" in C) && !(await p.$("#dealForm")), C);

  // hostile firm and banker names stay text
  await open(p,"dB"); await addFirm(p,HOSTILE); await p.check('#drawerRoot input[name=bk][value="b5"]'); await p.mouse.move(700,400); await save(p);
  ok("hostile firm and banker names stay text", await p.evaluate(()=>!window.__pwn && !document.querySelector("img[src='x']") && !document.querySelector("#view b[onmouseover]")) && (await chips(p,"dB")).includes(HOSTILE), await chips(p,"dB"));
  ok("bankFirms is cleaned: trimmed, deduped, capped", await p.evaluate(()=>{ const a=bfClean([" A  Co ","a co","",7,null,"x".repeat(200),...Array.from({length:30},(_,i)=>"F"+i)]); return a[0]==="A Co" && a[1].length===120 && a.length===20; }));
  ok("history and the conflict panel word the field", await p.evaluate(()=>labelOf("deal","bankFirms")==="Banks / firms" && showVal("bankFirms",["Northgate Partners"])==="Northgate Partners" && showVal("bankFirms",undefined)==="none" && DEAL_FIELDS.includes("bankFirms") && actFields().includes("bankFirms")));
  const csv=await p.evaluate(()=>{ const r=D().deals.find(d=>d.id==="dB"); return dealFirms(r, D().bankers).map(f=>f.name+(f.only?"*":"")).join("|"); });
  ok("dealFirms: ticked bankers' firms, then firm-only ones", csv===HOSTILE+"|Northgate Partners*", csv);
  const [dl]=await Promise.all([p.waitForEvent("download"), p.evaluate(()=>exportCSV())]).catch(e=>[null]);
  const body=dl ? fs.readFileSync(await dl.path(),"utf8") : "";
  ok("CSV: firm-only firms in the Bankers column", /Project Birch.*Northgate Partners/.test(body.replace(/\n(?!Project)/g," ")), body.slice(0,200));
  ok("What's new: one Corp Dev entry dated 16 Dec, first, well formed", await p.evaluate(()=>{ const e=WHATS_NEW.filter(x=>x.title==="Banks first on a deal"); return e.length===1 && WHATS_NEW[0]===e[0] && e[0].date==="2026-12-16" && e[0].roles.join()==="corpdev" && wnCheck([e[0]]).length===0; }));
  await p.screenshot({path:path.join(OUTDIR,"bankfirm-table.png")});

  // CEO: no editor (and no Bankers column in their table); the deal view shows the firm-only firm
  const c=await pg({ceo:true});
  await c.click('#view tr[data-id="dE"] td:first-child'); await c.waitForTimeout(200);
  ok("CEO sees no editor", !(await c.$("#dealForm")) && !(await c.$("#bkFirmPick")));
  const kv=await c.evaluate(()=>{ const dt=[...document.querySelectorAll("#drawerRoot dl.kv dt")].find(x=>x.textContent==="Bankers"); return dt ? dt.nextElementSibling.textContent : null; });
  ok("deal view: the firm-only firm in Bankers", kv==="Cleo Marsh (Ridgeway Capital), Northgate Partners (firm only)", kv);
  await c.screenshot({path:path.join(OUTDIR,"bankfirm-ceo.png")});

  // phone
  const m=await pg({vp:{width:390,height:844}});
  await m.click('#view tr[data-id="dD"] td:first-child'); await m.waitForSelector("#dealForm"); await m.waitForTimeout(100);
  await addFirm(m,HOSTILE); await addFirm(m,"Northgate Partners"); await m.$eval("#bkFirmPick",e=>e.scrollIntoView({block:"start"}));
  ok("phone: the chooser and firm blocks fit, no sideways scroll", await m.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1 && [...document.querySelectorAll("#drawerRoot .bkfirm:not([hidden]),#bkFirmPick")].every(e=>e.getBoundingClientRect().right<=window.innerWidth+1)));
  await m.screenshot({path:path.join(OUTDIR,"bankfirm-phone.png")});
  ok("no page errors", errs.length===0, errs);
  await b.close(); console.log(`${pass} passed, ${fail} failed`); process.exit(fail?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
