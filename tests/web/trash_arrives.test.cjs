// Two defects on the page found by the go-live rehearsal (this was trash_arrives.pending.cjs), now fixed and kept as a
// regression suite. The fixes: before any permanent delete the page reads the trash entries once more (trashThereNow);
// if the trash is there now it moves the record to the trash instead and says so in one sentence, and if the check
// itself fails it deletes nothing and says so. trashWhat() says "the links are kept" only when they were. What used to
// happen:
//
// 1. The trash arrives while the page is open. The README's order is: publish the page, ask everyone to reload, then
//    run 0010 to 0012. So every open tab loaded the page BEFORE 0012 existed and has noted "the trash isn't set up"
//    (S.trash.missing). When the owner then runs 0012, such a tab keeps deleting for good until it is reloaded:
//    trashMove() goes straight to trashDeleteFallback(), which deletes the deal's notes (really deleted: single notes
//    never go to the trash) and then the deal, which the database's trigger moves to the trash, empty. Rehearsed on
//    the real database with the real page: seven notes gone for good, the deal in the trash with "no notes", and a
//    Restore that brings back a deal without them. The confirmation did say "for good", so nobody is misled in the
//    moment; but the trash was there, and nothing needed to be lost.
//    Smallest fix, in trashMove(): when S.trash.missing is set, read the trash once more before falling back
//    (await trashLoad()); if it is there now, show the "Move to trash" confirmation again and delete nothing.
//
// 2. A banker deleted by an old copy of the page. The old copy deletes the banker (the trigger moves it to the trash
//    and records the deals that linked to it) and then takes the banker off those deals. The trash view still says
//    "linked to 2 deals (the links are kept)", and the message after Restore says both "linked to 2 deals (the links
//    are kept)" and "2 deals were unlinked from them while they were in the trash".
//    Smallest fix: in trashWhat(), say "(the links are kept)" only for an entry whose deals still link to the banker
//    (e.via !== "delete" is a fair proxy), and leave it out of the restored message when flags.dealsUnlinked has any.
//
// Against the mock (tests/web/mock-supabase.js), which moves a Corp Dev delete of a deal or banker to the trash as the
// database's trigger does and deletes single notes for good. Every name is made up.
const { chromium } = require("playwright"); const fs=require("fs"), path=require("path");
const PAGE=path.join(__dirname,"../../web/index.html"), MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8"), BASE="http://localhost:8123/";
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };
const now=Date.now(), DAY=86400e3;
const seed=()=>[
  ["deals","d1",{codename:"Project Harbor",target:"Calloway Insurance Co",stage:"Diligence",type:"Acquisition",bankerIds:["b1"],ev:310,createdAt:now-40*DAY,updatedAt:now-2*DAY}],
  ["deals","d2",{codename:"Project Lumen",target:"Tarrow Mutual",stage:"LOI",type:"Acquisition",bankerIds:["b1"],ev:150,createdAt:now-30*DAY,updatedAt:now-DAY}],
  ["bankers","b1",{name:"A. Chen",firm:"Example Partners",email:"a.chen@example.test"}],
  ["notes","n1",{kind:"Update",text:"Management call held.",dealId:"d1",createdAt:now-3*DAY}],
  ["notes","n2",{kind:"Call",text:"Pricing guidance unchanged.",dealId:"d1",createdAt:now-2*DAY}],
  ["notes","q1",{kind:"Question",text:"Where are we on price?",dealId:"d1",authorId:"u3",authorName:"CEO",createdAt:now-DAY}],
  ["notes","bn1",{kind:"Call",text:"Coffee with A. Chen",bankerId:"b1",createdAt:now-10*DAY}],
];

(async()=>{
  const b=await chromium.launch(); const errs=[];
  async function pg(noTrash, hash){
    const ctx=await b.newContext({viewport:{width:1440,height:900}}); const p=await ctx.newPage(); p.on("pageerror",e=>errs.push(String(e)));
    await ctx.route("**/*",r=>{ const u=r.request().url();
      if(u.includes("/functions/v1/")) return r.fulfill({status:404,contentType:"application/json",body:'{"code":"NOT_FOUND"}'});
      if(/supabase\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:MOCK});
      if(/config\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:'window.DEALDESK_CONFIG={supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k"};'});
      if(u.startsWith(BASE)) return r.fulfill({contentType:"text/html",body:fs.readFileSync(PAGE,"utf8")});
      return r.fulfill({status:404,body:""}); });
    await ctx.addInitScript(([s,nt])=>{ window.__seed=s; if(nt) window.__noTrash=true; },[seed(), noTrash]);
    await p.goto(BASE+(hash||"#deals")); await p.waitForTimeout(700); return p; }
  const txt=(p,sel)=>p.textContent(sel).then(t=>(t||"").replace(/\s+/g," ").trim()).catch(()=>"");
  const where=(p,ids)=>p.evaluate(ids=>ids.map(id=>window.__mock.store.notes[id] ? "tracker" : window.__mock.store.archived_notes[id] ? "trash" : "GONE FOR GOOD"), ids);

  // ---------- 1. 0012 is run while the tab is open ----------
  { const p=await pg(true);
    await p.click('#view tr[data-id="d1"] td:first-child',{position:{x:6,y:6}}); await p.waitForSelector("#dealForm"); await p.waitForTimeout(100);
    ok("(the tab was opened before 0012: it knows no trash, and offers Delete deal)", (await p.evaluate(()=>!!(S.trash&&S.trash.missing))) && (await txt(p,'.drawer-f [data-act="del-deal"]'))==="Delete deal");
    await p.evaluate(()=>{ window.__noTrash=false; });             // the owner runs 0012 now; this tab is not reloaded
    await p.click('.drawer-f [data-act="del-deal"]'); await p.waitForTimeout(100);
    await p.click('.drawer-f [data-act="del-deal-yes"]'); await p.waitForTimeout(900);
    const notes=await where(p,["n1","n2","q1"]);
    ok("0012 run while the tab is open: no note of the deal is deleted for good (each is still in the tracker, or in the trash with the deal)", notes.every(x=>x!=="GONE FOR GOOD"), notes);
    const deal=await p.evaluate(()=>window.__mock.store.deals.d1 ? "tracker" : window.__mock.store.archived_deals.d1 ? "trash" : "gone");
    const entry=await p.evaluate(()=>Object.values(window.__mock.store.archives).find(a=>a.record_id==="d1")||null);
    ok("...and if the deal went to the trash, its notes went with it (the entry does not say 'no notes')", deal==="tracker" || (deal==="trash" && entry && entry.counts.allNotes===3), {deal, counts:entry&&entry.counts});
    ok("it says in one plain sentence that the trash is set up now and the deal went there instead of being deleted for good", /The trash is set up now, so Project Harbor was moved to the trash instead of being deleted for good\./.test(await txt(p,"#toastRoot")) && deal==="trash", await txt(p,"#toastRoot"));
    ok("the tab is in trash mode now: the next record offers Move to trash", await p.evaluate(()=>!S.trash.missing) && (await (async()=>{ await p.click('#view tr[data-id="d2"] td:first-child',{position:{x:6,y:6}}); await p.waitForSelector("#dealForm"); await p.waitForTimeout(100); return txt(p,'.drawer-f [data-act="del-deal"]'); })())==="Move to trash");
    await p.close(); }
  { // the same for a banker
    const p=await pg(true, "#bankers");
    await p.evaluate(()=>{ window.__noTrash=false; });
    await p.click('#view tr[data-id="b1"]'); await p.waitForSelector("#bankerForm"); await p.waitForTimeout(100);
    ok("(the banker editor, on the tab that knew no trash, offers Delete)", (await txt(p,'.drawer-f [data-act="del-banker"]'))==="Delete");
    await p.click('.drawer-f [data-act="del-banker"]'); await p.waitForTimeout(100);
    await p.click('.drawer-f [data-act="del-banker-yes"]'); await p.waitForTimeout(900);
    const where1=await where(p,["bn1"]), b1=await p.evaluate(()=>window.__mock.store.bankers.b1 ? "tracker" : window.__mock.store.archived_bankers.b1 ? "trash" : "gone");
    const links=await p.evaluate(()=>["d1","d2"].map(id=>(window.__mock.store.deals[id].doc.bankerIds||[]).includes("b1")));
    ok("a banker: moved to the trash with their note, not deleted for good; the deals keep the link; said in one sentence", b1==="trash" && where1[0]==="trash" && links.every(Boolean) && /The trash is set up now, so A\. Chen was moved to the trash instead of being deleted for good\./.test(await txt(p,"#toastRoot")), {b1, where1, links, t:await txt(p,"#toastRoot")});
    await p.close(); }
  { // the check itself fails: nothing is deleted, and it says so
    const p=await pg(true);
    await p.click('#view tr[data-id="d1"] td:first-child',{position:{x:6,y:6}}); await p.waitForSelector("#dealForm"); await p.waitForTimeout(100);
    await p.evaluate(()=>{ window.__mock.onRead=(i)=>i.table==="archives" ? {error:{code:"", message:"Failed to fetch"}} : null; window.__mock.log.length=0; });
    await p.click('.drawer-f [data-act="del-deal"]'); await p.waitForTimeout(100);
    await p.click('.drawer-f [data-act="del-deal-yes"]'); await p.waitForTimeout(700);
    const notes=await where(p,["n1","n2","q1"]);
    ok("the check for the trash fails: nothing deleted or moved, and it says so plainly", notes.every(x=>x==="tracker") && !!(await p.evaluate(()=>window.__mock.store.deals.d1)) && (await p.evaluate(()=>window.__mock.log.filter(l=>l.op==="delete"||l.op==="archive").length))===0
      && /Couldn't check whether the trash is set up, so nothing was deleted\. Try again in a minute\./.test(await txt(p,"#toastRoot")), {notes, t:await txt(p,"#toastRoot")});
    // and when the trash really isn't there, the permanent delete still goes ahead, after its confirmation
    await p.evaluate(()=>{ window.__looked=0; window.__mock.onRead=(i)=>{ if(i.table==="archives") window.__looked++; return null; }; window.__mock.log.length=0; });
    await p.click('.drawer-f [data-act="del-deal"]'); await p.waitForTimeout(100);
    ok("(the confirmation still says it is for good)", /for good\? This can't be undone until/.test(await txt(p,".drawer-f")));
    await p.click('.drawer-f [data-act="del-deal-yes"]'); await p.waitForTimeout(900);
    ok("the trash really isn't there: one look for it, then the permanent delete goes ahead as before", !(await p.evaluate(()=>window.__mock.store.deals.d1)) && (await where(p,["n1","n2","q1"])).every(x=>x==="GONE FOR GOOD") && /Deal deleted/.test(await txt(p,"#toastRoot"))
      && (await p.evaluate(()=>window.__looked))>=1, {t:await txt(p,"#toastRoot"), looked:await p.evaluate(()=>window.__looked)});
    await p.close(); }

  // ---------- 2. a banker deleted by an old copy of the page: its links were not kept ----------
  { const p=await pg(false);
    // what the old copy does: delete the banker (to the trash, by the trigger), then take them off each linked deal
    await p.evaluate(async()=>{ await S.sb.from("bankers").delete().eq("id","b1").select("id");
      for(const id of ["d1","d2"]){ const {data}=await S.sb.from("deals").select("doc,updated_at").eq("id",id).maybeSingle(); await S.sb.from("deals").update({doc:{...data.doc, bankerIds:[]}}).eq("id",id).eq("updated_at",data.updated_at).select("id"); } });
    await p.goto(BASE+"#trash"); await p.waitForTimeout(600);
    const list=await txt(p,"#view");
    ok("(the banker is in the trash, from a delete, and no deal links to them any more)", /A\. Chen/.test(list) && (await p.evaluate(()=>Object.values(window.__mock.store.deals).every(d=>!(d.doc.bankerIds||[]).includes("b1")))), list.slice(0,300));
    ok("the trash view does not say the links are kept when the old copy removed them", !/the links are kept/.test(list), list.slice(0,400));
    await p.click('#view [data-act="trash-restore"]'); await p.waitForTimeout(700);
    const said=await txt(p,"#toastRoot");
    ok("the message after Restore says the deals were unlinked, and does not also say the links are kept", /unlinked/.test(said) && !/the links are kept/.test(said), said);
    await p.close(); }

  ok("no page errors", errs.length===0, errs);
  await b.close();
  console.log(`${pass} passed, ${fail} failed`); process.exit(fail?1:0);
})();
