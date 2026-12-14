// Opportunity alerts sent from the reader's own email app, with no outside service: the panel with no function at all
// (404, or no answer), with the function but no Resend, and with both; the email built in the browser (equal to the
// function's fixture); Copy formatted email (the clipboard read back: both types, the paste rules, hostile values),
// clipboard refused; the mailto: link; Copy recipients; the plain-text link offered and withheld; Mark as sent and the
// "sent before" question; nobody ticked; the CEO login; example data; desktop and phone widths; the colleague's review
// (Active Deals Forum, Teaser / NDA, the two rows with bullets, the COR shown as TBD, the Deal update version with What's
// changed from the change history, Mark as sent per version, screenshots of both versions). The deal-alert
// function is played by this file: nothing reaches Resend or Supabase. Every person, address, deal and figure is made up.
const OUTDIR=require("path").join(__dirname,"../out"); require("fs").mkdirSync(OUTDIR,{recursive:true});
const { chromium } = require("playwright"); const fs=require("fs"), path=require("path");
const WEB=path.join(__dirname,"../../web"); const MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8"); const BASE="http://localhost:8123/";
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };

// The function's HTML for the full made-up deal (tests/functions/dealalert_test.ts proves the page builds the same).
const FULL_HTML=fs.readFileSync(path.join(__dirname,"../fixtures/dealalert_full.html"),"utf8");
const NOW=Date.parse("2026-12-11T10:00:00Z");   // the fixture's time; the page's clock is fixed to it, in London (GMT)
const FULL={codename:"Project Lumen",target:"Northwind Mutual Insurance Company",website:"https://northwind.example.test/",
  business:"Specialty E&S casualty carrier writing contractors and small habitational risks in 14 US states, sold through wholesale brokers.",
  gwp:1250,equity:430,cor:94.5,netIncome:48.2,ownership:"Owned by Example Capital Partners, a made-up private equity fund",
  opportunity:"The owner wants a strategic buyer before year end; fits our E&S casualty growth plan.",process:"Bank-led auction",
  sellsideAdvisor:"Example Advisory LLC",stage:"LOI",vision2030:"Quick hit",ndaDate:"2026-11-05",ioiDate:"2026-11-20",loiDate:"2026-12-09",bidDeadline:"2027-01-15",
  ev:900,lead:"A. Example",ceoSummary:"Not part of the email.",keyRisks:"Not part of the email either.",updatedAt:NOW};
// The fixture as this page builds it: the link is the page's own address, the time is the reader's (London, GMT)
const DAY=86400e3;
const PAGE_HTML=FULL_HTML.split("https://tracker.example.test/").join(BASE).replace("on 11 Dec 2026 at 10:00 UTC.","on 11 Dec 2026 at 10:00 GMT.");
// A made-up deal for the screenshots: several lines in both texts, Screening (Teaser / NDA in the email), a V2030 tag
const SHOT={codename:"Project Heron",target:"Heron Specialty Mutual (made up)",website:"https://heron.example.test/",stage:"Screening",vision2030:"Premium Franchise",
  business:"Made-up specialty casualty carrier.\nWrites contractors and small habitational risks.\nSold through wholesale brokers in 12 states.",
  opportunity:"Scale in E&S casualty.\nThe owner wants a buyer before year end.",gwp:640,equity:210,cor:96.2,netIncome:21.5,ownership:"A made-up family office",
  process:"Bilateral",sellsideAdvisor:"Example Partners LLC",ndaDate:"2026-12-02",bidDeadline:"2027-01-29",updatedAt:NOW};
const FULL_TEXT=`New Acquisition Opportunity Alert: Project Lumen
Target: Northwind Mutual Insurance Company
Website: https://northwind.example.test/
Business description: Specialty E&S casualty carrier writing contractors and small habitational risks in 14 US states, sold through wholesale brokers.
Key Financials: GWP $1,250M | Book value $430M | COR 94.5% | ROE 11.2% (derived)
Seller / Ownership: Owned by Example Capital Partners, a made-up private equity fund
Strategic rationale: The owner wants a strategic buyer before year end; fits our E&S casualty growth plan.
Process: Bank-led auction
Advisor / Bank: Example Advisory LLC
Stage: LOI
V2030 category: Quick hit
Key Dates: NDA 5 Nov | IOI 20 Nov | LOI 9 Dec | Bid deadline 15 Jan 2027
For the latest deal information, materials, status, and next steps, view the Active Deals Portal.
http://localhost:8123/#deal/d1
`;
const SUBJ="New Acquisition Opportunity Alert: Project Lumen";
const FRAME_HEAD=`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><base target="_blank">`;
const PEOPLE=Array.from({length:8},(_,i)=>({name:`Person ${i+1}`, email:`p${i+1}@example.test`}));
const ALL=PEOPLE.map(x=>x.email);
const HOSTILE=`<img src=x onerror="window.__xss=1">&"'`;
const AWK=`Project A&B? #1 / "Q" 100% + é`;
const LONG="Made-up words that run long. ".repeat(21).slice(0,600);
const SEED=[
  ["deals","d1",FULL],
  ["deals","dW",{codename:AWK,target:"Awkward Re (made up)",stage:"Screening",updatedAt:NOW}],
  ["deals","dL",{codename:"Project Long",target:"Long Mutual (made up)",business:LONG,opportunity:LONG,ownership:LONG.slice(0,200),stage:"Screening",updatedAt:NOW}],
  ["deals","dH",{codename:"Project "+HOSTILE,target:HOSTILE,business:HOSTILE+"\nline two",website:"javascript:alert(1)",stage:"NDA signed",updatedAt:NOW}],
  ["deals","dQ",{codename:"Project Quill",stage:"Screening",gwp:85,updatedAt:NOW}],
  ["deals","dS",SHOT],
  ["settings","alerts",{recipients:PEOPLE}],
];
const calls=[];
(async()=>{
  const b=await chromium.launch(); const errs=[], stray=[];
  // fn.mode: "none" (Supabase's 404 for a missing function), "down" (no answer at all), "noresend" (deployed, Resend
  // not set up), "ready" (deployed and set up)
  async function pg(opts={}){
    const ctx=await b.newContext({viewport:opts.vp||{width:1440,height:900}, timezoneId:"Europe/London", acceptDownloads:true});
    await ctx.grantPermissions(["clipboard-read","clipboard-write"],{origin:"http://localhost:8123"});
    const mode=opts.mode||"none";
    const p=await ctx.newPage(); p.on("pageerror",e=>errs.push(String(e)));
    await p.clock.setFixedTime(new Date(NOW));
    await ctx.route("**/*",async r=>{ const u=r.request().url();
      if(u.includes("/functions/v1/deal-alert")){
        const body=JSON.parse(r.request().postData()||"{}"); calls.push({body, mode});
        if(mode==="none") return r.fulfill({status:404,contentType:"application/json",body:'{"code":"NOT_FOUND","message":"Requested function was not found"}'});
        if(mode==="down") return r.abort("connectionrefused");
        if(body.action==="preview") return r.fulfill({status:200,contentType:"application/json",body:JSON.stringify({dealId:body.dealId,subject:"x",text:"x",html:"<p>x</p>",empty:[],linkMissing:false,linkHelp:"",
          recipients:PEOPLE, setup:mode==="ready"?{ready:true,missing:[]}:{ready:false,missing:[{key:"resend_key",message:"The Resend API key isn't set. The owner runs: supabase secrets set RESEND_API_KEY=..."}]}, sent:null, limits:{perDay:30,sentToday:0}})});
        return r.fulfill({status:503,contentType:"application/json",body:'{"error":"not_configured","message":"not expected in this suite"}'});
      }
      if(u.includes("/functions/v1/")) return r.fulfill({status:404,contentType:"application/json",body:'{"code":"NOT_FOUND"}'});
      if(/supabase\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:MOCK});
      if(/config\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:'window.DEALDESK_CONFIG={supabaseUrl:"https://a.supabase.co",supabaseAnonKey:"sb_publishable_k"};'});
      if(u.startsWith(BASE)) return r.fulfill({contentType:"text/html",body:fs.readFileSync(WEB+"/index.html","utf8")});
      stray.push(u); return r.fulfill({status:404,body:""});});
    await p.addInitScript(([s,nh])=>{ window.__seed=s; if(nh) window.__noHistory=true; },[opts.seed||SEED,!!opts.noHistory]);
    await p.goto(BASE+(opts.hash||"#deals")); await p.waitForTimeout(500);
    if(opts.ceo) await p.evaluate(async()=>{ S.session.role="ceo"; await loadSettings(); render(); });
    return p; }
  const txt=(p,sel)=>p.textContent(sel).then(t=>(t||"").replace(/\s+/g," ").trim()).catch(()=>"");
  const openPanel=async(p,id)=>{ await p.evaluate(id=>{ S.drawer=null; renderDrawer(); goRecord("deal",id,"view"); },id); await p.waitForTimeout(150);
    await p.click('#alertBox button[data-act="alert-open"]'); await p.waitForSelector("#alSteps"); await p.waitForTimeout(400); };
  const noScroll=p=>p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth);
  const alertNotes=p=>p.evaluate(()=>Object.values(window.__mock.store.notes).map(r=>r.doc).filter(d=>d.kind==="Alert"));
  // The clipboard as an email app would read it: each type's content
  const readClip=p=>p.evaluate(async()=>{ const out={}; for(const it of await navigator.clipboard.read()) for(const t of it.types) out[t]=await (await it.getType(t)).text(); return out; });
  const clearClip=p=>p.evaluate(()=>navigator.clipboard.writeText("(empty)"));
  // Visible text of an HTML string (DOMParser: nothing runs or loads), without the hidden preheader
  const visible=(p,html)=>p.evaluate(h=>{ const d=new DOMParser().parseFromString(h,"text/html"); d.querySelectorAll('div[style*="display:none"]').forEach(x=>x.remove()); return d.body.textContent.replace(/\s+/g," ").trim(); },html);
  const enc=encodeURIComponent;
  const n0=()=>calls.length;

  // ---- 1. No function at all (Supabase answers 404)
  let c0=n0();
  let p=await pg({mode:"none"});
  ok("no function: nothing asked before the panel opens", n0()===c0);
  await openPanel(p,"d1");
  ok("no function: one quiet request finds it missing", n0()===c0+1 && calls.at(-1).body.action==="preview" && Object.keys(calls.at(-1).body).length===2, calls.slice(c0).map(c=>c.body));
  const panel=await txt(p,"#alertPanel");
  ok("no function: no error, no setup list, no deploy command, no Send button", !(await p.$("#alertPanel .alwarn")) && !/not set up|deploy|secrets|Resend|isn't deployed/i.test(panel) && !(await p.$("#alSend")) && !(await p.$("#alSite")), panel);
  ok("no function: the email-app route, as numbered steps in order", (await txt(p,"#alApp h3"))==="Send it from your own email app" && (await p.$$eval("#alSteps ol.alsteps > li",x=>x.length))===3
    && (await p.$$eval("#alSteps ol.alsteps > li",x=>x.map(l=>[...l.querySelectorAll("button")].map(b=>b.textContent).join("+")).join(" | ")))==="Copy formatted email | Open in Outlook+Open in email app+Copy recipients+Open with plain text instead | Mark as sent",
    await p.$$eval("#alSteps ol.alsteps > li",x=>x.map(l=>[...l.querySelectorAll("button")].map(b=>b.textContent).join("+")).join(" | ")));
  ok("no function: preview, empty list, ticks and count as before", !!(await p.$("#alFrame")) && !(await p.$("#alEmpty")) && (await txt(p,"#alertPanel")).includes("Nothing: every line of the email is filled in.") && (await txt(p,"#alCount"))==="8 of 8 ticked");
  const fr=await p.$("#alFrame"); const srcdoc=await fr.getAttribute("srcdoc");
  ok("browser-built preview: the function's fixture, byte for byte, with this site's link and the reader's local time", srcdoc.replace(FRAME_HEAD,"")===PAGE_HTML && (await fr.getAttribute("sandbox"))==="",
    (()=>{ const a=srcdoc.replace(FRAME_HEAD,""); let i=0; while(i<a.length&&a[i]===PAGE_HTML[i]) i++; return [i, a.slice(i-60,i+60), PAGE_HTML.slice(i-60,i+60)]; })());
  ok("browser-built preview: footer signed by the login, in London time with the zone named", srcdoc.includes("Sent by Corp Dev 2 from the Active Deals Forum on 11 Dec 2026 at 10:00 GMT."));
  ok("the choices at the top: New opportunity chosen; the COR choice (the deal has a COR), the figure shown", (await p.$$eval('[data-act="alert-kind"]',x=>x.map(b=>b.textContent+":"+b.getAttribute("aria-pressed")).join("|")))==="New opportunity:true|Deal update:false" && !(await p.$("#alChanges"))
    && (await p.$$eval('[data-act="alert-cor"]',x=>x.map(b=>b.textContent+":"+b.getAttribute("aria-pressed")).join("|")))==="Show the figure:true|Show as TBD:false"
    && await p.evaluate(()=>{ const c=document.getElementById("alChoices"), f=document.getElementById("alFrame"); return !!(c.compareDocumentPosition(f) & Node.DOCUMENT_POSITION_FOLLOWING); }));
  ok("browser-built preview: subject", (await txt(p,"#alSubject"))===SUBJ);
  await p.click('button[data-act="alert-view"][data-v="text"]'); await p.waitForTimeout(100);
  ok("browser-built plain text: the owner's format, link to this site", (await p.textContent("#alText"))===FULL_TEXT, await p.textContent("#alText"));
  await p.click('button[data-act="alert-view"][data-v="html"]'); await p.waitForTimeout(300);
  await p.screenshot({path:OUTDIR+"/dealalert-outlook-desk.png"});
  await p.$eval("#alApp",e=>e.scrollIntoView({block:"start"})); await p.waitForTimeout(100);
  await p.screenshot({path:OUTDIR+"/dealalert-outlook-steps-desk.png"});

  // Copy formatted email
  await clearClip(p);
  c0=n0(); await p.click("#alCopy"); await p.waitForTimeout(300);
  const clip=await readClip(p);
  ok("copy: confirmed with a short message", (await txt(p,"#alCopyMsg")).startsWith("Copied.") && !(await p.$("#alCopyNo")));
  ok("copy: both types on the clipboard", typeof clip["text/html"]==="string" && typeof clip["text/plain"]==="string", Object.keys(clip));
  ok("copy: the plain text is the email's text exactly", clip["text/plain"]===FULL_TEXT, clip["text/plain"]);
  // Reading back, Chromium may add a charset tag (and, in some versions, html/body wrappers and fragment markers); those
  // are the browser's, not what was written, so they're set aside before checking the rest
  const cHtml=(clip["text/html"]||"").replace(/^\s*<meta charset=['"]?utf-8['"]?>/i,"").replace(/^\s*<html>\s*<body>\s*(?:<!--StartFragment-->)?|(?:<!--EndFragment-->)?\s*<\/body>\s*<\/html>\s*$/gi,"");
  const wrote=await p.evaluate(()=>S.lastAlertCopy.html);
  ok("copy: what was written is the card only: no html, head, body, style, title, meta, preheader, classes or images", wrote.startsWith('<table role="presentation" width="600"') && wrote.endsWith("</table>")
    && !/<html|<head|<body|<style|<title|<meta|<img|<script|<link|display:none|mso-hide|class=|@media/i.test(wrote), wrote.slice(0,160));
  ok("copy: what the clipboard holds keeps those rules", !/<html|<head|<style|<title|<img|<script|<link|display:none|mso-hide|class=|@media/i.test(cHtml) && cHtml.includes('width="600"') && cHtml.includes('bgcolor="#EEEEF5"'), cHtml.slice(0,200));
  ok("copy: every element's look inline, layout tables with widths as attributes", [...wrote.matchAll(/<(div|td|a)\b([^>]*)>/g)].every(m=>/style="/.test(m[2])||/bgcolor=/.test(m[2])) && [...wrote.matchAll(/<table[^>]*>/g)].every(m=>/role="presentation"/.test(m[0])) && /<td[^>]*width="150"/.test(wrote));
  const prevText=await visible(p,srcdoc), copyText1=await visible(p,cHtml);
  ok("copy: the visible text equals the preview's", copyText1===prevText && prevText.includes("Northwind Mutual Insurance Company") && prevText.includes("Sent by Corp Dev 2"), [copyText1.slice(0,120), prevText.slice(0,120)]);
  ok("copy: links are the website and this site's deal page", [...wrote.matchAll(/href="([^"]*)"/g)].map(m=>m[1]).join(",")==="https://northwind.example.test/,http://localhost:8123/#deal/d1,http://localhost:8123/#deal/d1");
  ok("copy: no request to anything", n0()===c0);
  fs.writeFileSync(OUTDIR+"/dealalert-paste.html", wrote);

  // Open in email app: several recipients, then one
  await p.evaluate(()=>{ S.lastMailto=null; });
  await p.click("#alOpen"); await p.waitForTimeout(150);
  let url=await p.evaluate(()=>S.lastMailto);
  ok("open: a new message to the ticked people with the subject and an empty body", url===`mailto:${ALL.join(",")}?subject=${enc(SUBJ)}`, url);
  ok("open: the same mailto rules as the banker drawer", url===await p.evaluate(([to,s])=>mailtoHref(to,s,""),[ALL,SUBJ]) && !url.includes("body=") && !url.includes(" "));
  await p.click('button[data-act="alert-none"]'); await p.check("#al_r2"); await p.waitForTimeout(100);
  await p.evaluate(()=>{ S.lastMailto=null; }); await p.click("#alOpen"); await p.waitForTimeout(150);
  ok("open: one recipient", (await p.evaluate(()=>S.lastMailto))===`mailto:p3@example.test?subject=${enc(SUBJ)}`, await p.evaluate(()=>S.lastMailto));
  ok("open: the step says who it's addressed to", (await txt(p,"#alSteps")).includes("addressed to the 1 person ticked"));
  await p.check("#al_r4"); await p.check("#al_r0"); await p.waitForTimeout(100);
  // Open in Outlook: an .eml marked X-Unsent, addressed, with the subject and both versions of the email, nothing recorded
  { const dl=p.waitForEvent("download",{timeout:5000}); await p.click("#alEml"); const d=await dl;
    const raw=fs.readFileSync(await d.path(),"utf8"), mine=await p.evaluate(()=>S.lastEml), m=await p.evaluate(()=>({subject:S.drawer.mail.subject,text:S.drawer.mail.text,html:S.drawer.mail.html}));
    const head=raw.split("\r\n\r\n")[0], bd=(head.match(/boundary="([^"]+)"/)||[])[1]||"";
    const parts=raw.split("--"+bd).slice(1,-1).map(x=>{ const [h,...b]=x.replace(/^\r\n/,"").split("\r\n\r\n"); return {h, body:Buffer.from(b.join("").replace(/\s+/g,""),"base64").toString("utf8")}; });
    ok("Outlook: a .eml file named after the subject, the same as the page built", raw===mine && /^[\w.-]+\.eml$/.test(d.suggestedFilename()), d.suggestedFilename());
    ok("Outlook: marked unsent, so Outlook opens it as a new message to send", /^X-Unsent: 1$/m.test(head) && /^MIME-Version: 1\.0$/m.test(head) && /multipart\/alternative/.test(head));
    ok("Outlook: addressed to the people ticked, in list order", (head.match(/^To: (.*)$/m)||[])[1]==="p1@example.test, p3@example.test, p5@example.test", head);
    ok("Outlook: the subject as the email's", (head.match(/^Subject: (.*)$/m)||[])[1]===m.subject, head);
    ok("Outlook: the plain text and the formatted email, each exactly as built", parts.length===2 && /text\/plain; charset=UTF-8/.test(parts[0].h) && parts[0].body===m.text && /text\/html; charset=UTF-8/.test(parts[1].h) && parts[1].body===m.html);
    ok("Outlook: every line ends CRLF and none is longer than 998", !/[^\r]\n/.test(raw) && raw.split("\r\n").every(l=>l.length<=998));
    ok("Outlook: the step says what to do next; nothing recorded", (await txt(p,"#alToMsg")).startsWith("Outlook message downloaded.") && (await alertNotes(p)).length===0 && await p.evaluate(()=>document.activeElement.id==="alEml")); }
  ok("Outlook: a subject outside plain ASCII is encoded; line breaks never reach a header", await p.evaluate(()=>{ const e=alertEml(["a@example.test"],"Projet Été\r\nBcc: x@example.test","t","<p>h</p>"); return /^Subject: =\?UTF-8\?B\?[A-Za-z0-9+\/=]+\?=$/m.test(e) && !/^Bcc:/m.test(e) && new TextDecoder().decode(Uint8Array.from(atob(e.match(/\?B\?([^?]+)\?=/)[1]),c=>c.charCodeAt(0)))==="Projet Été Bcc: x@example.test"; }));
  ok("Outlook: an address can't carry a second one or a header", await p.evaluate(()=>/^To: a@example\.testBcc: b@example\.test$/m.test(alertEml(["a@example.test\r\nBcc: b@example.test"],"s","t","h"))));
  // Copy recipients
  await clearClip(p); await p.click("#alCopyTo"); await p.waitForTimeout(200);
  ok("copy recipients: the ticked addresses, semicolons and spaces, in list order", (await p.evaluate(()=>navigator.clipboard.readText()))==="p1@example.test; p3@example.test; p5@example.test", await p.evaluate(()=>navigator.clipboard.readText()));
  ok("copy recipients: confirmed, with the note about splitting", (await txt(p,"#alToMsg"))==="Copied 3 addresses, separated by semicolons." && (await txt(p,"#alSteps")).includes("If your email app doesn't split the addresses, paste these into To."));
  // Plain-text link
  await p.evaluate(()=>{ S.lastMailto=null; }); await p.click("#alOpenText"); await p.waitForTimeout(150);
  url=await p.evaluate(()=>S.lastMailto);
  ok("plain text: offered (the link is short enough); the same link with the text as the body", url===`mailto:p1@example.test,p3@example.test,p5@example.test?subject=${enc(SUBJ)}&body=${enc(FULL_TEXT)}` && url.length<=2000 && !(await p.$("#alNoPlain")), url&&url.length);
  ok("nothing recorded before Mark as sent (after copying and opening)", (await alertNotes(p)).length===0);

  // Nobody ticked
  await p.click('button[data-act="alert-none"]'); await p.waitForTimeout(100);
  ok("nobody ticked: open, copy recipients and mark as sent disabled; no plain-text link", await p.isDisabled("#alOpen") && await p.isDisabled("#alEml") && await p.isDisabled("#alCopyTo") && await p.isDisabled("#alMark") && !(await p.$("#alOpenText")) && !(await p.isDisabled("#alCopy")) && (await txt(p,"#alSteps")).includes("Tick at least one person above first."));
  await p.evaluate(()=>{ S.lastMailto=null; alertMailto(false); }); await p.evaluate(()=>alertMark(false)); await p.waitForTimeout(200);
  ok("nobody ticked: even called directly, nothing opens and nothing is recorded", (await p.evaluate(()=>S.lastMailto))===null && (await alertNotes(p)).length===0);
  await p.click('button[data-act="alert-all"]'); await p.uncheck("#al_r7"); await p.waitForTimeout(100);

  // Mark as sent
  c0=n0(); await p.click("#alMark"); await p.waitForTimeout(400);
  let notes=await alertNotes(p);
  ok("mark as sent: records the Alert note (who, when, the ticked addresses, from their own email app)", notes.length===1 && notes[0].dealId==="d1" && JSON.stringify(notes[0].to)===JSON.stringify(ALL.slice(0,7)) && notes[0].count===7 && notes[0].via==="email-app"
    && notes[0].authorName==="Corp Dev 2" && notes[0].authorId==="u1" && notes[0].createdAt===NOW && notes[0].text==="New opportunity alert sent to 7 people from their own email app (marked as sent)", notes);
  ok("mark as sent: says so honestly", (await txt(p,"#alMarked"))==="Marked as sent by Corp Dev 2 to 7 people. It's recorded in the deal's notes. The site can't see your mailbox: this records that you sent it from your own email app." && (await txt(p,'#drawerRoot .drawer-f button[data-act="close"]'))==="Done" && await p.isDisabled("#alMark"));
  ok("mark as sent: nothing asked of any function", n0()===c0);
  ok("mark as sent: ticks locked afterwards", await p.isDisabled("#al_r0"));
  await p.screenshot({path:OUTDIR+"/dealalert-outlook-marked-desk.png"});
  await p.click('button[data-act="alert-back"]'); await p.waitForTimeout(250);
  ok("the deal's alert section: sent, marked as sent by the login", (await txt(p,"#alertSent"))==="Sent 11 Dec to 7 people, marked as sent by Corp Dev 2", await txt(p,"#alertSent"));
  ok("the note shows in the deal with its addresses, no delete", (await txt(p,"#drawerRoot")).includes("New opportunity alert sent to 7 people from their own email app (marked as sent)") && (await txt(p,"#drawerRoot .alto")).startsWith("To: p1@example.test, p2@example.test"));
  // Sent before: the question
  c0=n0(); await p.click('#alertBox button[data-act="alert-open"]'); await p.waitForSelector("#alSteps"); await p.waitForTimeout(300);
  ok("reopened: the function isn't asked again this session", n0()===c0);
  ok("sent before: the panel says when, to how many, by whom, and how", (await txt(p,".alsent"))==="This alert was sent on 11 Dec to 7 people by Corp Dev 2 (marked as sent from their own email app).", await txt(p,".alsent"));
  await p.click("#alMark"); await p.waitForTimeout(200);
  ok("sent before: Mark as sent asks first and records nothing", (await txt(p,"#alertPanel")).includes("This alert was sent on 11 Dec. Mark it as sent again?") && await p.isVisible("#alMarkAgain") && (await alertNotes(p)).length===1);
  await p.click('button[data-act="alert-mark-no"]'); await p.waitForTimeout(150);
  ok("sent before: Cancel goes back, nothing recorded", !(await p.$("#alMarkAgain")) && (await alertNotes(p)).length===1 && !(await p.isDisabled("#alMark")));
  await p.click("#alMark"); await p.click("#alMarkAgain"); await p.waitForTimeout(400);
  notes=await alertNotes(p);
  ok("sent before: confirmed, a second note for 8 people", notes.length===2 && notes.some(n=>n.count===8) && (await txt(p,"#alMarked")).startsWith("Marked as sent by Corp Dev 2 to 8 people."));
  const brief=await p.evaluate(()=>copilotBrief());
  ok("Copilot brief: no recipient addresses", !brief.includes("@example.test"));
  await p.close();

  // ---- 2. No answer at all (network failure): the same, quietly
  c0=n0(); p=await pg({mode:"down"});
  await openPanel(p,"d1");
  ok("no answer: one request, no error, the email-app route, no Send", n0()===c0+1 && !(await p.$("#alertPanel .alwarn")) && !(await p.$("#alSend")) && await p.isVisible("#alCopy"));
  await p.evaluate(()=>{ S.drawer=null; renderDrawer(); }); await openPanel(p,"dQ");
  ok("no answer: not asked again for another deal", n0()===c0+1);
  await p.close();

  // ---- 3. The function deployed, Resend not set up
  c0=n0(); p=await pg({mode:"noresend"});
  await openPanel(p,"d1");
  ok("no Resend: no error or setup list, no Send; the email-app route, with a quiet note", n0()===c0+1 && !(await p.$("#alertPanel .alwarn")) && !(await p.$("#alSend")) && !(await txt(p,"#alertPanel")).includes("RESEND_API_KEY")
    && (await txt(p,"#alApp h3"))==="Send it from your own email app" && (await txt(p,"#alSiteNote")).includes("optional"));
  await p.close();

  // ---- 4. Both routes
  p=await pg({mode:"ready"});
  await openPanel(p,"d1"); await p.waitForSelector("#alSend");
  ok("site set up: Send from the site, then Or send it from your own email app", (await txt(p,"#alSite h3"))==="Send from the site" && (await txt(p,"#alApp h3"))==="Or send it from your own email app"
    && await p.evaluate(()=>!!(document.getElementById("alSite").compareDocumentPosition(document.getElementById("alApp")) & Node.DOCUMENT_POSITION_FOLLOWING)) && (await txt(p,"#alSend"))==="Send to 8 people" && await p.isVisible("#alCopy"));
  ok("site set up: the preview shows the site's own email (the function's preview) and says so", (await p.getAttribute("#alFrame","srcdoc")).replace(FRAME_HEAD,"")==="<p>x</p>" && (await txt(p,"#alWhich")).startsWith("Showing the email exactly as Send from the site sends it"));
  await clearClip(p); await p.click("#alCopy"); await p.waitForTimeout(300);
  ok("site set up: copying switches the preview to the version copied, and says so", (await p.getAttribute("#alFrame","srcdoc")).replace(FRAME_HEAD,"")===PAGE_HTML && (await txt(p,"#alWhich")).startsWith("Showing the email you copy into your own email app") && (await p.getAttribute('button[data-act="alert-src"][data-v="app"]',"aria-pressed"))==="true" && (await txt(p,"#alCopyMsg")).startsWith("Copied."));
  await p.click('button[data-act="alert-src"][data-v="site"]'); await p.waitForTimeout(200);
  ok("site set up: and back to the site's version", (await p.getAttribute("#alFrame","srcdoc")).replace(FRAME_HEAD,"")==="<p>x</p>");
  await p.uncheck("#al_r0"); await p.waitForTimeout(100);
  ok("site set up: ticking updates both routes", (await txt(p,"#alSend"))==="Send to 7 people" && (await txt(p,"#alSteps")).includes("addressed to the 7 people ticked"));
  await p.$eval("#alApp",e=>e.scrollIntoView({block:"start"})); await p.waitForTimeout(100);
  await p.screenshot({path:OUTDIR+"/dealalert-outlook-both-desk.png"});
  await p.close();

  // ---- 5. Awkward subject; long email withheld from the plain-text link
  p=await pg({mode:"none"});
  await openPanel(p,"dW");
  await p.evaluate(()=>{ S.lastMailto=null; }); await p.click("#alOpen"); await p.waitForTimeout(150);
  url=await p.evaluate(()=>S.lastMailto);
  const awkSubj="New Acquisition Opportunity Alert: "+AWK;
  ok("awkward subject: encoded safely, nothing else in the link", url===`mailto:${ALL.join(",")}?subject=${enc(awkSubj)}` && url.split("?").length===2 && !/[ #&"%]/.test(url.split("?subject=")[1].replace(/%[0-9A-F]{2}/g,"")) && decodeURIComponent(url.split("?subject=")[1])===awkSubj, url);
  await p.evaluate(()=>{ S.drawer=null; renderDrawer(); }); await openPanel(p,"dL");
  const longLen=await p.evaluate(()=>mailtoHref(alertTo(S.drawer),S.drawer.mail.subject,S.drawer.mail.text).length);
  ok("long email: plain-text link not offered, and the note says why", longLen>2000 && !(await p.$("#alOpenText")) && (await txt(p,"#alNoPlain")).includes("longer than some email apps accept"), longLen);
  await p.evaluate(()=>{ S.lastMailto=null; alertMailto(true); });
  ok("long email: the plain-text link can't be opened even directly", (await p.evaluate(()=>S.lastMailto))===null);
  await p.evaluate(()=>{ S.drawer=null; renderDrawer(); }); await openPanel(p,"dQ");
  ok("short email: plain-text link offered", await p.isVisible("#alOpenText") && !(await p.$("#alNoPlain")));

  // ---- 6. Hostile values: escaped in the copy, text kept in the plain part
  await p.evaluate(()=>{ S.drawer=null; renderDrawer(); }); await openPanel(p,"dH");
  await clearClip(p); await p.click("#alCopy"); await p.waitForTimeout(300);
  const hc=await readClip(p); const hw=await p.evaluate(()=>S.lastAlertCopy.html);
  ok("hostile: escaped in the copied HTML, no tag from a value", hw.includes("&lt;img src=x onerror=&quot;window.__xss=1&quot;&gt;&amp;&quot;&#39;") && !/<img|<script|href="javascript/i.test(hw) && !/<img|href="javascript/i.test(hc["text/html"]||""), hw.slice(0,300));
  ok("hostile: the plain part keeps the text as text", (hc["text/plain"]||"").includes("Target: "+HOSTILE) && (hc["text/plain"]||"").includes("Website: javascript:alert(1)"));
  ok("hostile: nothing ran", (await p.evaluate(()=>window.__xss))===undefined && (await p.$$("#drawerRoot img")).length===0);
  await p.close();

  // ---- 7. Clipboard refused
  p=await pg({mode:"none"});
  await openPanel(p,"d1");
  await p.evaluate(()=>{ navigator.clipboard.write=()=>Promise.reject(new DOMException("Denied","NotAllowedError")); document.execCommand=()=>false; });
  await p.click("#alCopy"); await p.waitForTimeout(250);
  ok("refused: says so, offers plain text and selecting by hand", (await txt(p,"#alCopyNo")).startsWith("Your browser didn't allow copying the formatted email.") && await p.isVisible("#alCopyText") && await p.isVisible("#alSelect") && !(await p.$("#alCopyMsg")));
  await clearClip(p); await p.click("#alCopyText"); await p.waitForTimeout(200);
  ok("refused: Copy plain text puts the text on the clipboard", (await p.evaluate(()=>navigator.clipboard.readText()))===FULL_TEXT && (await txt(p,"#alCopyMsg")).startsWith("Plain text copied."));
  await p.click("#alSelect"); await p.waitForSelector("#alHand"); await p.waitForTimeout(200);
  const hand=await p.$("#alHand");
  ok("refused: select by hand shows the paste version in a sandboxed frame, with how to", (await hand.getAttribute("sandbox"))==="" && (await hand.getAttribute("srcdoc")).startsWith(FRAME_HEAD) && (await hand.getAttribute("srcdoc")).includes(await p.evaluate(()=>ALERT_MAIL.pasteFragment(S.drawer.mail.html))) && (await txt(p,"#alHandHow")).includes("Ctrl+A"));
  const hf=await hand.contentFrame();
  ok("refused: the hand-select frame shows the email's text", hf && (await hf.textContent("body")).includes("Northwind Mutual Insurance Company"));
  await p.screenshot({path:OUTDIR+"/dealalert-outlook-refused-desk.png"});
  await p.evaluate(()=>{ navigator.clipboard.writeText=()=>Promise.reject(new DOMException("Denied","NotAllowedError")); });
  await p.click("#alCopyText"); await p.waitForTimeout(200);
  ok("refused entirely: the plain text shown to select by hand", (await p.inputValue("#alPlainBox"))===FULL_TEXT && (await txt(p,"#alCopyMsg")).includes("didn't allow that either"));
  await p.click("#alCopyTo"); await p.waitForTimeout(200);
  ok("refused entirely: the addresses shown to select by hand", (await p.inputValue("#alToBox"))===ALL.join("; "));
  ok("refused: nothing recorded", (await alertNotes(p)).length===0);
  await p.close();

  // ---- 8. Example data: preview and copy work; Mark as sent records nothing
  c0=n0(); p=await pg({mode:"none", seed:[["settings","alerts",{recipients:PEOPLE}]]});
  ok("example data: in example mode", await p.evaluate(()=>demoMode()));
  await openPanel(p,"xd1");
  ok("example data: the preview is built", !!(await p.$("#alFrame")) && (await p.evaluate(()=>S.drawer.mail.subject)).startsWith("New Acquisition Opportunity Alert: ") && (await txt(p,"#alertPanel")).includes("These are example deals."));
  await clearClip(p); await p.click("#alCopy"); await p.waitForTimeout(250);
  ok("example data: Copy works", typeof (await readClip(p))["text/html"]==="string" && (await txt(p,"#alCopyMsg")).startsWith("Copied."));
  const log0=await p.evaluate(()=>window.__mock.log.length);
  await p.click("#alMark"); await p.waitForTimeout(250);
  ok("example data: Mark as sent records nothing and says alerts are recorded on the live tracker", (await txt(p,"#alMarkMsg"))==="Nothing was recorded: these are example deals. Alerts are recorded on the live tracker." && (await p.evaluate(()=>window.__mock.log.length))===log0 && (await alertNotes(p)).length===0);
  ok("example data: no function asked", n0()===c0);
  await p.close();

  // ---- 9. CEO login: none of it
  c0=n0(); p=await pg({mode:"ready", ceo:true, hash:"#ceo"});
  await p.evaluate(()=>{ goRecord("deal","d1","view"); }); await p.waitForTimeout(200);
  await p.evaluate(()=>{ openAlert("d1"); alertCopy(); alertMark(true); alertMailto(false); }); await p.waitForTimeout(250);
  ok("CEO: no alert section, panel, copy, link or note; nothing asked", !(await p.$("#alertBox")) && !(await p.$("#alertPanel")) && (await p.evaluate(()=>S.lastMailto==null && S.lastAlertCopy==null)) && (await alertNotes(p)).length===0 && n0()===c0);
  await p.close();

  // ---- 10. Phone widths
  p=await pg({mode:"none", vp:{width:390,height:844}});
  await openPanel(p,"d1");
  ok("phone: no sideways scroll with the steps", await noScroll(p) && (await p.$eval("#alSteps",e=>e.getBoundingClientRect().right))<=390);
  await p.$eval("#alApp",e=>e.scrollIntoView({block:"start"})); await p.waitForTimeout(100);
  await p.screenshot({path:OUTDIR+"/dealalert-outlook-steps-phone.png"});
  await p.evaluate(()=>{ navigator.clipboard.write=()=>Promise.reject(new DOMException("Denied","NotAllowedError")); navigator.clipboard.writeText=()=>Promise.reject(new DOMException("Denied","NotAllowedError")); document.execCommand=()=>false; });
  await p.click("#alCopy"); await p.waitForTimeout(200); await p.click("#alSelect"); await p.waitForTimeout(200); await p.click("#alCopyText"); await p.click("#alCopyTo"); await p.waitForTimeout(250);
  ok("phone, refused: no sideways scroll", await noScroll(p));
  await p.$eval("#alCopyNo",e=>e.scrollIntoView({block:"start"})); await p.waitForTimeout(100);
  await p.screenshot({path:OUTDIR+"/dealalert-outlook-refused-phone.png"});
  await p.click("#alMark"); await p.waitForTimeout(300);
  ok("phone, marked as sent: no sideways scroll", await noScroll(p) && await p.isVisible("#alMarked"));
  await p.screenshot({path:OUTDIR+"/dealalert-outlook-marked-phone.png"});
  await p.close();

  // ---- 12. The colleague's review: COR as TBD in the preview, the copy, the download and the plain text
  const mail=p=>p.evaluate(()=>({subject:S.drawer.mail.subject,text:S.drawer.mail.text,html:S.drawer.mail.html}));
  const emlParts=async(p)=>{ const dl=p.waitForEvent("download",{timeout:5000}); await p.click("#alEml"); const d=await dl; const raw=fs.readFileSync(await d.path(),"utf8");
    const bd=(raw.match(/boundary="([^"]+)"/)||[])[1]; const parts=raw.split("--"+bd).slice(1,-1).map(x=>Buffer.from(x.replace(/^\r\n/,"").split("\r\n\r\n").slice(1).join("").replace(/\s+/g,""),"base64").toString("utf8"));
    return {raw, subject:(raw.match(/^Subject: (.*)$/m)||[])[1], text:parts[0], html:parts[1]}; };
  p=await pg({mode:"none"}); await openPanel(p,"d1");
  await p.click('[data-act="alert-cor"][data-v="tbd"]'); await p.waitForTimeout(300);
  let m12=await mail(p);
  ok("COR as TBD: the tile and the text say TBD, the figure nowhere; the choice shows pressed", m12.html.includes(">TBD</div>") && /^Key Financials: GWP \$1,250M \| Book value \$430M \| COR TBD \| ROE 11\.2% \(derived\)$/m.test(m12.text) && !/94\.5/.test(m12.html+m12.text) && (await p.getAttribute('[data-act="alert-cor"][data-v="tbd"]',"aria-pressed"))==="true"
    && (await p.getAttribute("#alFrame","srcdoc")).replace(FRAME_HEAD,"")===m12.html);
  await p.click('button[data-act="alert-view"][data-v="text"]'); await p.waitForTimeout(100);
  ok("COR as TBD: the plain-text view", (await p.textContent("#alText"))===m12.text && (await p.textContent("#alText")).includes("COR TBD"));
  await p.click('button[data-act="alert-view"][data-v="html"]'); await p.waitForTimeout(200);
  await clearClip(p); await p.click("#alCopy"); await p.waitForTimeout(300); const clip12=await readClip(p);
  const e12=await emlParts(p);
  ok("COR as TBD: Copy and Open in Outlook both say TBD", /COR TBD/.test(clip12["text/plain"]) && !/94\.5/.test(clip12["text/plain"]+clip12["text/html"]) && /COR TBD/.test(e12.text) && e12.html.includes(">TBD</div>") && !/94\.5/.test(e12.text+e12.html) && e12.subject===SUBJ);
  await p.click('[data-act="alert-cor"][data-v="show"]'); await p.waitForTimeout(300);
  ok("back to the figure: the email as before, the copy message cleared (it was the TBD version)", (await mail(p)).html===PAGE_HTML && !(await p.$("#alCopyMsg")));
  await p.click("#alMark"); await p.waitForTimeout(300);
  ok("Mark as sent: the choice locks; the deal itself is unchanged (nothing stored)", await p.isDisabled('[data-act="alert-cor"][data-v="tbd"]') && (await p.evaluate(()=>window.__mock.doc("deals","d1"))).cor===94.5 && !("alertCor" in (await alertNotes(p))[0]));
  await p.evaluate(()=>{ S.drawer=null; renderDrawer(); }); await openPanel(p,"dQ");
  ok("a deal without a COR: no combined ratio choice", !(await p.$('[data-act="alert-cor"]')) && !!(await p.$('[data-act="alert-kind"]')));
  // the email as recipients see it, built in the page (desktop): Teaser / NDA and bullets
  await p.evaluate(()=>{ S.drawer=null; renderDrawer(); }); await openPanel(p,"dS");
  const shotNew=(await mail(p));
  ok("screenshot deal: Teaser / NDA, the V2030 tag, both texts as bullets (HTML) and '- ' lines (text)", shotNew.html.includes(">Stage: Teaser / NDA</td>") && /bgcolor="#00857C"[^>]*>Premium Franchise<\/td>/.test(shotNew.html) && (shotNew.html.match(/<ul /g)||[]).length===2 && shotNew.text.includes("Business description:\n- Made-up specialty casualty carrier.\n- Writes contractors") && shotNew.text.includes("Strategic rationale:\n- Scale in E&S casualty.\n- The owner wants"));
  { const q=await b.newPage({viewport:{width:760,height:900}}); await q.route("**/*",r=>r.abort()); await q.setContent(shotNew.html);
    ok("the new email at desktop width: no sideways scroll", (await q.evaluate(()=>document.documentElement.scrollWidth))<=760); await q.screenshot({path:OUTDIR+"/dealalert-email-new-desk.png",fullPage:true}); await q.close(); }
  await p.close();
  p=await pg({mode:"none", vp:{width:390,height:844}}); await openPanel(p,"d1");
  ok("phone: the COR choice, no sideways scroll", await noScroll(p) && (await p.$eval("#alChoices",e=>e.getBoundingClientRect().right))<=390);
  await p.close();
  c0=n0(); p=await pg({mode:"none", ceo:true, hash:"#ceo"});
  await p.evaluate(()=>{ goRecord("deal","d1","view"); }); await p.waitForTimeout(200);
  await p.evaluate(()=>{ openAlert("d1"); alertSetCor("tbd"); }); await p.waitForTimeout(200);
  ok("CEO: no choices, nothing asked", !(await p.$("#alChoices")) && !(await p.$("#alertPanel")) && n0()===c0);
  await p.close();

  // ---- 13. The Deal update: What's changed from the history, edited, cleared, none; per-version records
  // d1 had a new alert marked as sent a week ago (an older note: no alertType); its change history has moves before and after
  const OLD={kind:"Alert",dealId:"d1",text:"New opportunity alert sent to 6 people",to:ALL.slice(0,6),count:6,createdAt:NOW-7*DAY,authorId:"u2",authorName:"Corp Dev 1"};
  const seedHist=p=>p.evaluate(([N,D])=>{ const h=(o,n,days)=>window.__mock.hist("deals","d1","update",o,n,"u2",new Date(N-days*D).toISOString());
    h({stage:"Screening"},{stage:"NDA signed"},10);   // before the last alert: not listed
    h({stage:"NDA signed",nextStep:"Call"},{stage:"LOI",nextStep:"Management meeting"},5);
    h({ev:850,ceoSummary:"a"},{ev:900,ceoSummary:"b"},4);   // the CEO summary isn't a field the update reports
    h({cor:93},{cor:94.5},3); h({process:"Bilateral"},{process:"Bank-led auction"},2);
    h({sellsideAdvisor:"Example Advisory LLC"},{sellsideAdvisor:"Old Bank"},1.5); h({sellsideAdvisor:"Old Bank"},{sellsideAdvisor:"Example Advisory LLC"},1.4);   // ended where it started
  },[NOW,DAY]);
  const PREFILL=["Stage: NDA signed → LOI","Valuation: $850M → $900M","Combined ratio (COR): 93.0% → 94.5%","Next step: Call → Management meeting","Process: Bilateral → Bank-led auction"];
  const kind=async(p,v)=>{ await p.click(`[data-act="alert-kind"][data-v="${v}"]`); await p.waitForTimeout(400); };
  p=await pg({mode:"none", seed:SEED.concat([["notes","nOld",OLD]])});
  await seedHist(p); await openPanel(p,"d1");
  ok("update: the deal's sent line (an old note is a new alert)", (await p.evaluate(()=>alertSentLine("d1")))==="Sent 4 Dec to 6 people by Corp Dev 1", await p.evaluate(()=>alertSentLine("d1")));
  c0=n0(); await kind(p,"update");
  ok("update: chosen; the What's changed box pre-filled from the history since the last alert, in the brief's order", (await p.getAttribute('[data-act="alert-kind"][data-v="update"]',"aria-pressed"))==="true" && (await p.inputValue("#alChanges"))===PREFILL.join("\n"), await p.inputValue("#alChanges"));
  ok("update: the hint says where the list came from", (await txt(p,"#alChgHint"))==="Filled in from the deal's change history since the last alert on 4 Dec.", await txt(p,"#alChgHint"));
  ok("update: no function asked again (none deployed), nothing recorded", n0()===c0 && (await alertNotes(p)).length===1);
  let m=await mail(p);
  ok("update: subject, heading and What's changed in the preview", (await txt(p,"#alSubject"))==="Deal update: Project Lumen" && m.subject==="Deal update: Project Lumen" && /Active Deals Forum<\/div>\s*<div[^>]*>Deal update<\/div>/.test(m.html)
    && (await p.getAttribute("#alFrame","srcdoc")).replace(FRAME_HEAD,"")===m.html && m.html.includes(">What's changed</div>") && PREFILL.every(l=>m.html.includes(`>${l.replace(/&/g,"&amp;")}</li>`)), m.subject);
  ok("update: plain text with the list after the subject", m.text.startsWith("Deal update: Project Lumen\nWhat's changed:\n"+PREFILL.map(l=>"- "+l).join("\n")+"\nTarget: Northwind"), m.text.slice(0,300));
  const fr13=await (await p.$("#alFrame")).contentFrame();
  ok("update: the email renders its list inside the preview", fr13 && (await fr13.$$eval("li",x=>x.length))===5);
  await p.screenshot({path:OUTDIR+"/dealalert-update-panel-desk.png"});
  await p.fill("#alChanges",`Stage: NDA signed → LOI\n<img src=x onerror="window.__xss=1">&"'\n\n   Signing expected in January   `);
  await clearClip(p); await p.click("#alCopy"); await p.waitForTimeout(300);
  let clip13=await readClip(p);
  ok("update edited: Copy has the edited list, hostile text escaped in the HTML, as text in the plain part", clip13["text/plain"].includes(`What's changed:\n- Stage: NDA signed → LOI\n- <img src=x onerror="window.__xss=1">&"'\n- Signing expected in January\nTarget:`)
    && (await p.evaluate(()=>S.lastAlertCopy.html)).includes(">&lt;img src=x onerror=&quot;window.__xss=1&quot;&gt;&amp;&quot;&#39;</li>") && !/<img/i.test(await p.evaluate(()=>S.lastAlertCopy.html)) && !/<img/i.test(clip13["text/html"]||""), clip13["text/plain"].slice(0,300));
  await p.waitForTimeout(400);
  ok("update edited: the preview follows; nothing ran; the box keeps the typing", (await p.getAttribute("#alFrame","srcdoc")).includes("Signing expected in January</li>") && (await p.evaluate(()=>window.__xss))===undefined && (await p.$$("#drawerRoot img")).length===0 && (await p.inputValue("#alChanges")).endsWith("January   "));
  let e13=await emlParts(p);
  ok("update edited: Open in Outlook downloads the update with the edited list", e13.subject==="Deal update: Project Lumen" && e13.text.includes("- Signing expected in January\n") && e13.html.includes(">Signing expected in January</li>") && !/<img/i.test(e13.html) && /^X-Unsent: 1$/m.test(e13.raw));
  await p.fill("#alChanges",""); await p.waitForTimeout(400);
  m=await mail(p);
  ok("update cleared: no What's changed section, still the update", !m.html.includes("What's changed") && !m.text.includes("What's changed") && m.subject==="Deal update: Project Lumen" && m.html.includes(">Deal update</div>") && (await p.inputValue("#alChanges"))==="");
  await p.click('[data-act="alert-cor"][data-v="tbd"]'); await p.waitForTimeout(300);
  m=await mail(p);
  ok("update with COR as TBD: TBD, the figure nowhere; the box the reader cleared stays cleared", m.html.includes(">TBD</div>") && /^Key Financials: .*COR TBD/m.test(m.text) && !/94\.5/.test(m.html+m.text) && (await p.inputValue("#alChanges"))==="");
  c0=n0(); await p.click("#alMark"); await p.waitForTimeout(400);
  let notes13=await alertNotes(p), up=notes13.find(n=>n.alertType==="update");
  ok("Mark as sent (update): recorded with alertType update and its own text, without asking (no update sent before)", notes13.length===2 && up && up.text==="Deal update sent to 8 people from their own email app (marked as sent)" && up.count===8 && up.via==="email-app" && up.createdAt===NOW && n0()===c0, notes13);
  ok("Mark as sent (update): the choices lock", await p.isDisabled('[data-act="alert-kind"][data-v="new"]') && await p.isDisabled("#alChanges") && await p.isDisabled('[data-act="alert-cor"][data-v="show"]'));
  await p.click('button[data-act="alert-back"]'); await p.waitForTimeout(250);
  ok("the deal's sent line: Update sent, and when the new alert went", (await txt(p,"#alertSent"))==="Update sent 11 Dec to 8 people, marked as sent by Corp Dev 2. New opportunity alert sent 4 Dec", await txt(p,"#alertSent"));
  await p.click('#alertBox button[data-act="alert-open"]'); await p.waitForSelector("#alSteps"); await p.waitForTimeout(300);
  ok("reopened: New opportunity again by default, the figure shown, its own sent line", (await p.getAttribute('[data-act="alert-kind"][data-v="new"]',"aria-pressed"))==="true" && (await txt(p,".alsent"))==="This alert was sent on 4 Dec to 6 people by Corp Dev 1." && (await mail(p)).html.includes(">94.5%</div>"), await txt(p,".alsent"));
  await kind(p,"update");
  ok("reopened update: says when the last update went; nothing changed since it, so the box is empty with a hint", (await txt(p,".alsent"))==="An update was sent on 11 Dec to 8 people by Corp Dev 2 (marked as sent from their own email app)." && (await p.inputValue("#alChanges"))==="" && (await txt(p,"#alChgHint"))==="No tracked changes since the last alert on 11 Dec: write what's changed, one item a line.", [await txt(p,".alsent"), await txt(p,"#alChgHint")]);
  await p.click("#alMark"); await p.waitForTimeout(200);
  ok("update sent before: Mark as sent asks, naming the update; nothing recorded", (await txt(p,"#alertPanel")).includes("An update was sent on 11 Dec. Mark this update as sent too?") && (await txt(p,"#alMarkAgain"))==="Mark the update as sent to 8 people" && (await alertNotes(p)).length===2);
  await p.click('button[data-act="alert-mark-no"]'); await p.clock.setFixedTime(new Date(NOW+60e3)); await kind(p,"new");
  await p.click("#alMark"); await p.waitForTimeout(200);
  ok("new sent before: its own question", (await txt(p,"#alertPanel")).includes("This alert was sent on 4 Dec. Mark it as sent again?"));
  await p.click("#alMarkAgain"); await p.waitForTimeout(400);
  notes13=await alertNotes(p);
  ok("Mark as sent (new): alertType new, the usual text", notes13.length===3 && notes13.filter(n=>n.alertType==="new").length===1 && notes13.find(n=>n.alertType==="new").text==="New opportunity alert sent to 8 people from their own email app (marked as sent)");
  ok("the sent line after both: the latest (new), then the last update", (await p.evaluate(()=>alertSentLine("d1")))==="Sent 11 Dec to 8 people, marked as sent by Corp Dev 2 (2 times in all). Last update sent 11 Dec", await p.evaluate(()=>alertSentLine("d1")));
  await p.close();
  p=await pg({mode:"none"}); await seedHist(p); await openPanel(p,"d1"); await kind(p,"update");
  ok("no alert recorded: the last 30 days, said so", (await p.inputValue("#alChanges"))===["Stage: Teaser / NDA → LOI",...PREFILL.slice(1)].join("\n") && (await txt(p,"#alChgHint"))==="Filled in from the deal's change history in the last 30 days (no alert recorded on this deal yet).", await p.inputValue("#alChanges"));
  await p.click('[data-act="alert-cor"][data-v="tbd"]'); await p.waitForTimeout(300);
  ok("COR as TBD before editing: the pre-filled list drops the COR line", !(await p.inputValue("#alChanges")).includes("Combined ratio") && !(await mail(p)).text.includes("94.5"));
  await p.fill("#alChanges","Combined ratio (COR) moved"); await p.waitForTimeout(400);
  ok("COR as TBD with a COR line typed: the hint says to check it", (await txt(p,"#alChgHint")).includes("Check the combined ratio line: the email shows COR as TBD."));
  await p.evaluate(()=>{ S.drawer=null; renderDrawer(); }); await openPanel(p,"dS");
  await kind(p,"update"); await p.fill("#alChanges","Stage: Teaser / NDA from 2 Dec\nManagement meeting booked for 7 Jan\nBid deadline set: 29 Jan 2027"); await p.waitForTimeout(400);
  const shotUpd=await mail(p);
  ok("screenshot deal, update: Teaser / NDA, bullets, the list, the V2030 tag", shotUpd.html.includes(">Stage: Teaser / NDA</td>") && /bgcolor="#00857C"[^>]*>Premium Franchise<\/td>/.test(shotUpd.html) && (shotUpd.html.match(/<ul /g)||[]).length===3 && shotUpd.subject==="Deal update: Project Heron");
  { const q=await b.newPage({viewport:{width:760,height:900}}); await q.route("**/*",r=>r.abort()); await q.setContent(shotUpd.html);
    ok("the update email at desktop width: no sideways scroll", (await q.evaluate(()=>document.documentElement.scrollWidth))<=760); await q.screenshot({path:OUTDIR+"/dealalert-email-update-desk.png",fullPage:true}); await q.close(); }
  await p.close();
  p=await pg({mode:"none", noHistory:true}); await openPanel(p,"d1"); await kind(p,"update");
  ok("no history table: empty box, a one-line hint; the update still builds", (await p.inputValue("#alChanges"))==="" && (await txt(p,"#alChgHint"))==="The change history isn't available: write what's changed, one item a line." && (await mail(p)).subject==="Deal update: Project Lumen");
  await p.close();
  p=await pg({mode:"none", seed:[["settings","alerts",{recipients:PEOPLE}]]}); await openPanel(p,"xd1"); await kind(p,"update");
  ok("example data: empty box, says example deals have no history", (await p.inputValue("#alChanges"))==="" && (await txt(p,"#alChgHint")).startsWith("Example deals have no change history") && (await p.evaluate(()=>S.drawer.mail.subject)).startsWith("Deal update: "));
  await p.close();
  p=await pg({mode:"none", ceo:true, hash:"#ceo", seed:SEED.concat([["notes","nOld",OLD],["notes","nUp",{...OLD,alertType:"update",text:"Deal update sent to 2 people",count:2,createdAt:NOW-DAY}]])});
  await p.evaluate(()=>{ goRecord("deal","d1","view"); }); await p.waitForTimeout(200);
  await p.evaluate(()=>{ openAlert("d1"); alertSetKind("update"); alertMark(true); }); await p.waitForTimeout(250);
  ok("CEO: no update, box or note; alert notes of either version hidden", !(await p.$("#alChanges")) && !(await txt(p,"#drawerRoot")).includes("Deal update") && !(await txt(p,"#drawerRoot")).includes("opportunity alert") && (await alertNotes(p)).length===2);
  await p.close();
  p=await pg({mode:"none", vp:{width:390,height:844}}); await seedHist(p); await openPanel(p,"d1"); await kind(p,"update");
  ok("phone: the choices and the What's changed box, no sideways scroll", await noScroll(p) && (await p.$eval("#alChanges",e=>e.getBoundingClientRect().right))<=390 && (await p.$eval("#alChoices",e=>e.scrollWidth<=e.clientWidth+1)));
  await p.$eval("#alChoices",e=>e.scrollIntoView({block:"start"})); await p.waitForTimeout(100);
  await p.screenshot({path:OUTDIR+"/dealalert-update-phone.png"});
  await p.close();

  // ---- 11. The paste version on its own, as an email app would hold it
  for(const w of [600,360]){ const q=await b.newPage({viewport:{width:w,height:700}}); await q.route("**/*",r=>r.abort());
    await q.setContent(`<!doctype html><body style="margin:0">${fs.readFileSync(OUTDIR+"/dealalert-paste.html","utf8")}</body>`);
    await q.screenshot({path:OUTDIR+`/dealalert-paste-${w}.png`,fullPage:true}); await q.close(); }

  ok("no request left the page except the stand-ins", stray.length===0, stray);
  ok("no page errors", errs.length===0, errs);
  console.log(`${pass} passed, ${fail} failed`); await b.close(); process.exit(fail?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
