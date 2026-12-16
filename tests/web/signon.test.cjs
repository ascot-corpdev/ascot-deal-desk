// Cloudflare sign-on on the page: with signOn "cloudflare" in config.js (written by the Worker) there is no username
// or password; the page asks the Worker's /auth/session, applies the profile and role it returns, gives supabase-js the
// short token for every table call, function call and Realtime, renews it before it ends and after the tab sleeps
// without losing an open drawer's edits or live updates, says plainly when Cloudflare's sign-in has ended or the person
// has no login, and signs out through Access. The GitHub Pages copy (passwords) is unchanged. The Microsoft panels say
// which address to add at an address the Microsoft app doesn't list yet. Part one uses the in-memory stand-in for
// supabase-js; part two the real supabase-js 2.117.2 with a stand-in for Supabase's HTTP and Realtime socket, under the
// Worker's own Content-Security-Policy. Every name, address and token is made up.
const OUTDIR=require("path").join(__dirname,"../out"); require("fs").mkdirSync(OUTDIR,{recursive:true});
const { chromium } = require("playwright"); const fs=require("fs"); const path=require("path");
const WEB=path.join(__dirname,"../../web"); const MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8"); const BASE="http://deal.test/";
const REAL_SB=fs.readFileSync(path.join(__dirname,"../../node_modules/@supabase/supabase-js/dist/umd/supabase.js"),"utf8");
const SB="https://made-up-ref.supabase.co", FNS=SB+"/functions/v1/";
const cfg=o=>"window.DEALDESK_CONFIG="+JSON.stringify({supabaseUrl:SB, supabaseAnonKey:"sb_publishable_made_up", usernameDomain:"deal-desk.local", copilotClientId:"", copilotTenantId:"", teamsChatId:"", teamsChatName:"", msClientId:"", msTenantId:"", signOn:"cloudflare", msRedirectAdded:false, ...(o||{})})+";";
const CF=cfg();
const PW='window.DEALDESK_CONFIG={supabaseUrl:"'+SB+'/rest/v1/",supabaseAnonKey:"sb_publishable_made_up",usernameDomain:"deal-desk.local"};';
const JANE={id:"u1", email:"jane@example.test", username:"corpdev2", displayName:"Corp Dev 2", role:"corpdev"};
const BOSS={id:"u3", email:"boss@example.test", username:"boss", displayName:"Boss", role:"ceo"};
const DEAL={codename:"Harbor", target:"Harbor MGA", type:"Acquisition", sector:"E&S casualty", stage:"Screening", priority:"Medium", ev:6.5, gwp:40, stake:100, origin:"Banker-led", lead:"Corp Dev 2", nextStep:"Mgmt call", nextStepDate:"2026-12-20", ceoSummary:"Good fit.", keyRisks:"Reserves", bankerIds:[], links:[], createdAt:1, updatedAt:1};
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };
const wait=ms=>new Promise(r=>setTimeout(r,ms));

(async()=>{
  const { contentSecurityPolicy, backPage } = await import("../../worker/index.js");
  const BACK=backPage(), BACK_HTML=await BACK.text(), BACK_CSP=BACK.headers.get("content-security-policy");   // the Worker's own /auth/back page
  const b=await chromium.launch(); const errs=[];
  /* One context per scenario. t.session(n) decides the nth answer of /auth/session (from 1): {status, body} |
     "abort" | "redirect"; by default a fresh token "tok-n" for an hour with t.profile. */
  async function open({config=CF, viewport={width:1440,height:900}, real=false, session=null, install=false, hash="#deals", profile=JANE, csp=false, ms=false}={}){   // ms: serve the page with the Microsoft panels on (they are off as published)
    const ctx=await b.newContext({viewport, timezoneId:"UTC"}); const p=await ctx.newPage(); p.on("pageerror",e=>errs.push(String(e)));
    if(install) await p.clock.install({time:new Date("2026-12-11T12:00:00Z")});
    const t={p, ctx, calls:[], sessions:[], rest:[], logouts:[], signouts:0, backs:0, fnAuth401:new Set(), restAuth401:new Set(), profile, ws:[], wsIn:[], violations:[]};
    t.session=session || (n=>({status:200, body:{accessToken:"tok-"+n, expiresAt:0, expiresIn:3600, profile:t.profile}}));
    const rows={deals:[{id:"d1", doc:DEAL, updated_at:"2026-12-01T00:00:00+00:00", updated_by:"u2"},{id:"d2", doc:{...DEAL, codename:"Quay"}, updated_at:"2026-12-01T00:00:00+00:00", updated_by:"u2"}], bankers:[], notes:[]};
    t.rows=rows;
    await ctx.route("**/*",async r=>{ const req=r.request(), u=req.url();
      const J=(status,o)=>r.fulfill({status,contentType:"application/json",headers:{"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-expose-headers":"*"},body:JSON.stringify(o)});
      if(req.method()==="OPTIONS") return r.fulfill({status:200,headers:{"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"*"}});
      if(u===BASE+"auth/session"){ const n=t.sessions.length+1; t.sessions.push({method:req.method(), body:req.postData()}); const a=t.session(n);
        if(a==="abort") return r.abort("failed");
        if(a==="redirect") return r.fulfill({status:302,headers:{location:"https://team.example.test/cdn-cgi/access/login/deal-desk.example.test"}});
        return J(a.status,a.body); }
      if(u===BASE+"auth/signout"){ t.signouts++; return r.fulfill({contentType:"text/html",body:"<!doctype html><title>Signed out</title><p>Signed out of Cloudflare</p>"}); }
      if(u===BASE+"auth/back"){ t.backs++; return r.fulfill({contentType:"text/html",headers:{"content-security-policy":BACK_CSP},body:BACK_HTML}); }
      if(u.startsWith(FNS)){ const fn=u.slice(FNS.length), body=JSON.parse(req.postData()||"{}"), auth=req.headers()["authorization"]; t.calls.push({fn, body, auth, apikey:req.headers()["apikey"]});
        if(t.fnAuth401.has(auth)) return J(401,{error:"sign_in",message:"Sign in again."});
        if(fn==="deal-alert") return J(200,{setup:{ready:false, missing:[]}});
        return J(200,{tickers:[], saved:true}); }
      if(u.startsWith(SB+"/auth/v1/logout")){ t.logouts.push({auth:req.headers()["authorization"], url:u}); return r.fulfill({status:204,headers:{"access-control-allow-origin":"*"}}); }
      if(u.startsWith(SB+"/rest/v1/")){ const auth=req.headers()["authorization"], tbl=new URL(u).pathname.split("/").pop(); t.rest.push({path:u.slice(SB.length), table:tbl, method:req.method(), auth, apikey:req.headers()["apikey"]});
        if(t.restAuth401.has(auth)) return J(401,{code:"PGRST301",message:"JWT expired"});
        if(req.method()==="GET"){ const single=(req.headers()["accept"]||"").includes("vnd.pgrst.object"); const list=rows[tbl]||[];
          // id=eq.x and id=in.(x,y) pick rows; or=(updated_at.gt."t",and(updated_at.eq."t",id.gt."i")) is the page after
          // (t, i) when the page reads a table in pages, as PostgREST answers it
          const sp=new URL(u).searchParams, id=sp.get("id"), or=sp.get("or"), unq=v=>v.replace(/^"|"$/g,"");
          let hit=!id ? list : id.startsWith("in.(") ? list.filter(x=>id.slice(4,-1).split(",").map(unq).includes(x.id)) : list.filter(x=>"eq."+x.id===id);
          const k=or && /^\(updated_at\.gt\.("[^"]*"),and\(updated_at\.eq\.("[^"]*"),id\.gt\.("[^"]*")\)\)$/.exec(or);
          if(k){ const at=unq(k[1]), after=unq(k[3]); hit=hit.filter(x=>x.updated_at>at || (x.updated_at===at && x.id>after)); }
          return single ? (hit[0]?J(200,hit[0]):J(406,{code:"PGRST116",message:"0 rows"})) : J(200,hit); }
        return J(200,[]); }
      if(/supabase\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:real?REAL_SB:MOCK});
      if(/config\.js/.test(u)) return r.fulfill({contentType:"application/javascript",body:config});
      if(u.startsWith(BASE+"auth.html")) return r.fulfill({contentType:"text/html",body:fs.readFileSync(WEB+"/auth.html","utf8")});
      if(u===BASE || u.startsWith(BASE+"#") || u.startsWith(BASE+"index.html")) return r.fulfill({contentType:"text/html",headers:csp?{"content-security-policy":contentSecurityPolicy({SUPABASE_URL:SB})}:{},body:ms?fs.readFileSync(WEB+"/index.html","utf8").replace("const MS_PANELS=false;","const MS_PANELS=true;"):fs.readFileSync(WEB+"/index.html","utf8")});
      return r.fulfill({status:404,body:""});});
    if(real){
      // A stand-in for Supabase Realtime (Phoenix protocol, JSON arrays): joins are answered, tokens recorded.
      await ctx.routeWebSocket(/\/realtime\/v1\/websocket/, ws=>{
        t.ws.push(ws); t.sock=ws;
        ws.onMessage(m=>{ let a; try{ a=JSON.parse(String(m)); }catch{ return; } const [jr, ref, topic, event, payload]=a; t.wsIn.push({jr, ref, topic, event, payload});
          if(event==="heartbeat") return ws.send(JSON.stringify([null, ref, "phoenix", "phx_reply", {status:"ok", response:{}}]));
          if(event==="phx_join"){ const pc=((payload.config||{}).postgres_changes||[]).map((f,i)=>({...f, id:7000+i})); t.joined=t.joined||{}; t.joined[topic]={jr, ids:pc.map(x=>x.id)};
            return ws.send(JSON.stringify([jr, ref, topic, "phx_reply", {status:"ok", response:{postgres_changes:pc}}])); }
          if(event==="access_token" || event==="phx_leave" || event==="presence") return ws.send(JSON.stringify([jr, ref, topic, "phx_reply", {status:"ok", response:{}}]));
        });
      });
      t.change=(table)=>{ const j=t.joined["realtime:deal-desk"]; t.sock.send(JSON.stringify([j.jr, null, "realtime:deal-desk", "postgres_changes", {ids:j.ids, data:{type:"UPDATE", schema:"public", table, commit_timestamp:"2026-12-11T12:00:00Z", columns:[], record:{id:"d2"}, old_record:{id:"d2"}, errors:null}}])); };
      t.serverClose=(topic)=>{ const j=t.joined[topic]; t.sock.send(JSON.stringify([j.jr, null, topic, "system", {message:"Token has expired", status:"error", extension:"system", channel:topic.replace(/^realtime:/,"")}])); t.sock.send(JSON.stringify([j.jr, null, topic, "phx_close", {}])); };
    }
    await p.addInitScript(([s])=>{ window.__seed=s; window.__opened=[]; const o=window.open; window.open=(u,n,f)=>{ window.__opened.push([u,n,f]); return o.call(window,u,n,f); };
      document.addEventListener("securitypolicyviolation", e=>{ (window.__csp=window.__csp||[]).push(e.violatedDirective+" "+e.blockedURI); }); },
      [[["deals","d1",DEAL],["deals","d2",{...DEAL, codename:"Quay"}]]]);
    await p.goto(BASE+hash); await p.waitForTimeout(install?0:500);
    if(install) await p.clock.runFor(500);
    t.txt=async sel=>((await p.textContent(sel).catch(()=>""))||"").replace(/\s+/g," ").trim();
    t.noScroll=async()=>p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth);
    t.noPassword=async()=>p.evaluate(()=>!document.querySelector("input[type=password]") && !document.getElementById("loginForm") && document.getElementById("pwBtn").hidden && [...document.querySelectorAll('#whoMenu [data-act="change-pw"]')].every(x=>x.hidden));
    t.mock=async(f,...a)=>p.evaluate(([f,a])=>window.__mock[f](...a),[f,a]);
    return t;
  }
  const signedIn=async t=>(await t.p.isVisible("#tabs")) && !(await t.p.$(".login"));

  // ===== 1. signed in, with no form =====
  let t=await open(); let p=t.p;
  ok("Cloudflare route: signed in on load, with no username or password form", await signedIn(t) && await p.isVisible('button[data-act="edit-deal"][data-id="d1"]'), await t.txt("main"));
  ok("it asked /auth/session once, by POST, with nothing but the action", t.sessions.length===1 && t.sessions[0].method==="POST" && t.sessions[0].body==='{"action":"session"}', t.sessions);
  ok("no password control anywhere: no change-password button or menu item, no password box", await t.noPassword());
  ok("the header shows the name, and the email address with the role", (await t.txt("#whoName"))==="Corp Dev 2" && (await p.getAttribute("#whoName","title"))==="jane@example.test · Corp Dev" && (await t.txt("#whoMenuName"))==="Corp Dev 2jane@example.test · Corp Dev");
  ok("the profile the function returned is applied: id, role, Corp Dev can edit", JSON.stringify(await p.evaluate(()=>[S.meId, S.session.role, S.session.username, canEditNow(), isCEO()]))===JSON.stringify(["u1","corpdev","corpdev2",true,false]) && (await t.txt("#tagDeals"))==="production");
  ok("supabase-js is made with the token callback and the 401-retrying fetch (its own sign-in off)", JSON.stringify(await t.mock("row","deals","zz").then(()=>p.evaluate(()=>__mock.createdWithToken)))===JSON.stringify({url:SB,key:"sb_publishable_made_up",fetch:true}) && !(await p.evaluate(()=>__mock.created)));
  const tk=await p.evaluate(()=>__mock.tokens);
  ok("every table read asks for the token: deals, bankers, notes, profiles, settings", ["deals","bankers","notes","profiles","settings"].every(x=>tk.some(r=>r.what==="table:"+x && r.token==="tok-1")), tk);
  ok("Realtime is given the token when the client is made", (await p.evaluate(()=>__mock.rtAuth)).includes("tok-1"));
  await p.evaluate(async()=>{ await callKensho("league",{tickers:[]}); await alertCall({action:"preview", dealId:"d1"}); });
  ok("function calls (league, deal-alert) carry the minted token and the publishable key", ["league","deal-alert"].every(f=>t.calls.some(c=>c.fn===f && c.auth==="Bearer tok-1" && c.apikey==="sb_publishable_made_up")), t.calls);
  ok("the page never touches supabase-js's own sign-in (which throws with a supplied token)", !errs.some(e=>/accessToken option/.test(e)), errs);
  ok("the token is never kept in localStorage or sessionStorage", await p.evaluate(()=>{ const all=[localStorage, sessionStorage].flatMap(st=>Array.from({length:st.length},(_, i)=>st.key(i)+"="+st.getItem(st.key(i)))).join("\n"); return !all.includes("tok-") && !/sb-.*-auth-token/.test(all); }));
  await p.screenshot({path:OUTDIR+"/signon-signedin-1440.png"});
  await p.setViewportSize({width:390,height:844}); await p.waitForTimeout(150);
  ok("phone: signed in, no sideways scroll", await t.noScroll());
  await p.click("#whoDot"); await p.waitForTimeout(100);
  ok("phone: the account menu shows the email, offers sign out and no password change", await p.isVisible('#whoMenu [data-act="signout"]') && !(await p.isVisible('#whoMenu [data-act="change-pw"]')) && (await t.txt("#whoMenuName")).includes("jane@example.test · Corp Dev"));
  await p.screenshot({path:OUTDIR+"/signon-menu-390.png"});
  // sign out
  await p.click('#whoMenu [data-act="signout"]'); await p.waitForTimeout(600);
  ok("sign out ends the Supabase session (best effort) with the current token", t.logouts.length===1 && t.logouts[0].auth==="Bearer tok-1" && /scope=local/.test(t.logouts[0].url), t.logouts);
  ok("then goes through the Worker's /auth/signout to Access's logout", t.signouts===1 && p.url()===BASE+"auth/signout", p.url());
  await t.ctx.close();

  // ===== 2. the CEO: read only, from the returned profile =====
  t=await open({profile:BOSS, hash:"#ceo"}); p=t.p;
  ok("CEO profile: the CEO view, no Deals tab, read only", await signedIn(t) && !(await p.isVisible("#tabDeals")) && JSON.stringify(await p.evaluate(()=>[isCEO(), canEditNow(), S.session.role]))===JSON.stringify([true,false,"ceo"]) && (await p.getAttribute("#whoName","title"))==="boss@example.test · CEO");
  await p.goto(BASE+"#deals"); await p.waitForTimeout(300);
  ok("CEO: no edit buttons even on #deals", !(await p.$('button[data-act="edit-deal"]')) && !(await p.$('button[data-act="new-deal"]')));
  await t.ctx.close();

  // ===== 3. renewal before expiry, with an open edited drawer, and realtime afterwards =====
  t=await open({install:true}); p=t.p;
  await p.click('button[data-act="edit-deal"][data-id="d1"]'); await p.waitForSelector("#dealForm");
  await p.fill("#f_nextStep","Send the LOI draft");
  await p.clock.runFor("54:00");
  ok("no renewal well before the end", t.sessions.length===1, t.sessions.length);
  await p.clock.runFor("02:00"); await p.clock.runFor(1000);
  ok("renewed quietly about five minutes before the end", t.sessions.length===2, t.sessions.length);
  ok("the open drawer and what was typed in it are untouched", await p.isVisible("#dealForm") && (await p.inputValue("#f_nextStep"))==="Send the LOI draft");
  ok("Realtime is given the new token at once", (await p.evaluate(()=>__mock.rtAuth)).includes("tok-2"));
  ok("the live channels stay joined (no rejoin needed)", (await p.evaluate(()=>__mock.channels.length))===2);
  await t.mock("otherSave","deals","d2",{nextStep:"Board call"}); await p.clock.runFor(600);
  ok("realtime still delivers another person's change after the renewal, read with the new token", (await p.evaluate(()=>S.deals.find(d=>d.id==="d2").nextStep))==="Board call" && (await p.evaluate(()=>__mock.tokens)).filter(x=>x.what==="table:deals").pop().token==="tok-2");
  await p.click('.drawer-f button[data-act="save-deal"]'); await p.clock.runFor(500);
  ok("the edit saves with the new token", (await t.mock("doc","deals","d1")).nextStep==="Send the LOI draft" && (await p.evaluate(()=>__mock.tokens)).filter(x=>x.op==="update").every(x=>x.token==="tok-2"));
  await t.ctx.close();

  // ===== 4. after the tab sleeps: an open edited drawer, a dropped channel, a token that ended meanwhile =====
  t=await open({install:true}); p=t.p;
  await p.click('button[data-act="edit-deal"][data-id="d1"]'); await p.waitForSelector("#dealForm");
  await p.fill("#f_ceoSummary","Still a good fit after the call.");
  await p.clock.setSystemTime(new Date("2026-12-11T15:00:00Z"));   // three hours asleep: no timer ran
  await t.mock("dropChannels");                                    // the server closed the channels when the token ended
  await p.evaluate(()=>window.dispatchEvent(new Event("focus")));   // the tab wakes
  await p.clock.runFor(2000); await wait(300); await p.clock.runFor(1000);   // the renewal's answer comes in real time, then the page's timers run
  ok("after sleep: renewed at once on waking", t.sessions.length===2, t.sessions.length);
  ok("after sleep: the drawer and the typed text are still there", await p.isVisible("#dealForm") && (await p.inputValue("#f_ceoSummary"))==="Still a good fit after the call.");
  const ch=await p.evaluate(()=>({names:__mock.channels, live:__mock.chans.filter(c=>c.state==="joined").map(c=>c.name)}));
  ok("after sleep: the closed channels are joined again, once each (live updates and presence)", ch.live.sort().join()==="deal-desk,deal-desk-presence" && ch.names.length===4, ch);
  const reread=(await p.evaluate(()=>__mock.tokens)).filter(x=>x.token==="tok-2" && x.op==="select").map(x=>x.what);
  ok("after sleep: the tables are reloaded with the new token (catching up on what was missed)", ["deals","bankers","notes"].every(x=>reread.includes("table:"+x)), reread);
  await t.mock("otherSave","deals","d2",{nextStep:"Data room"}); await t.mock("pingLive","deals"); await p.clock.runFor(600);
  ok("after sleep: the new channel delivers another person's change", (await p.evaluate(()=>S.deals.find(d=>d.id==="d2").nextStep))==="Data room");
  ok("after sleep: this tab still says what it is editing", JSON.stringify(await p.evaluate(()=>__mock.tracked))===JSON.stringify({id:"u1", name:"Corp Dev 2", editing:"deal:d1"}), await p.evaluate(()=>__mock.tracked));
  await t.ctx.close();

  // ===== 5. Cloudflare's own sign-in ends while working =====
  t=await open(); p=t.p;
  await p.click('button[data-act="edit-deal"][data-id="d1"]'); await p.waitForSelector("#dealForm");
  await p.fill("#f_keyRisks","Reserve adequacy on the 2021 year");
  t.session=()=> "redirect";
  await p.evaluate(()=>cfRenew()); await wait(300);
  ok("Cloudflare sign-in ended: a plain notice with Sign in again", await p.isVisible("#cfLapse") && (await t.txt("#cfLapse")).includes("Your sign-in has ended.") && (await t.txt("#cfLapse")).includes("Your Cloudflare sign-in has ended.") && await p.isVisible('#cfLapse [data-act="cf-signin"]'), await t.txt("#cfLapse"));
  ok("... and everything stays on screen: the tracker, the open drawer and what was typed", await p.isVisible("#tabs") && await p.isVisible("#dealForm") && (await p.inputValue("#f_keyRisks"))==="Reserve adequacy on the 2021 year");
  ok("... with no password box", await t.noPassword());
  await p.screenshot({path:OUTDIR+"/signon-ended-1440.png"});
  await p.setViewportSize({width:390,height:844}); await p.waitForTimeout(150);
  ok("ended, phone: the notice fits with no sideways scroll", await t.noScroll() && await p.isVisible('#cfLapse [data-act="cf-signin"]'));
  await p.screenshot({path:OUTDIR+"/signon-ended-390.png"});
  await p.setViewportSize({width:1440,height:900});
  t.session=n=>({status:200, body:{accessToken:"tok-"+n, expiresAt:0, expiresIn:3600, profile:JANE}});
  const popup=t.ctx.waitForEvent("page");
  await p.click('#cfLapse [data-act="cf-signin"]');
  const pop=await popup; await pop.waitForLoadState().catch(()=>{}); await wait(700);
  ok("Sign in again opens Cloudflare's sign-in in a new tab (the Worker's own /auth/back page), leaving this one as it is", (await p.evaluate(()=>__opened.map(x=>x[0])))[0]==="/auth/back" && t.backs===1 && BACK_HTML.includes("You're signed in again"));
  ok("when that tab says it's done, this one renews by itself: the notice goes, the typed text stays", !(await p.isVisible("#cfLapse")) && t.sessions.length===3 && (await p.inputValue("#f_keyRisks"))==="Reserve adequacy on the 2021 year", {s:t.sessions.length});
  await pop.close().catch(()=>{});
  await p.click('.drawer-f button[data-act="save-deal"]'); await wait(300);
  ok("... and the edit saves with the new token", (await t.mock("doc","deals","d1")).keyRisks==="Reserve adequacy on the 2021 year" && (await p.evaluate(()=>__mock.tokens)).filter(x=>x.op==="update").every(x=>x.token==="tok-3"));
  // Try again works too (signed in elsewhere)
  t.session=()=>({status:401, body:{error:"signin", message:"Your Cloudflare sign-in couldn't be confirmed. Reload the page to sign in again."}});
  await p.evaluate(()=>cfRenew()); await wait(300);
  ok("a 401 from the function on renewal is also 'sign-in ended', with the tracker kept", await p.isVisible("#cfLapse") && await p.isVisible("#tabs"));
  t.session=n=>({status:200, body:{accessToken:"tok-"+n, expiresAt:0, expiresIn:3600, profile:JANE}});
  await p.click('#cfLapse [data-act="cf-retry"]'); await wait(400);
  ok("Try again renews once Cloudflare's sign-in is fresh", !(await p.isVisible("#cfLapse")) && await signedIn(t));
  // taken off both lists between renewals: signed out of the tracker with the plain message
  t.session=()=>({status:403, body:{error:"no_login", message:"You're signed in to Cloudflare, but you don't have a deal desk login. Ask Corp Dev."}});
  await p.evaluate(()=>cfRenew()); await wait(300);
  ok("taken off both lists: the tracker is cleared and the plain message shown", !(await p.isVisible("#tabs")) && (await t.txt(".login h2"))==="No deal desk login" && (await t.txt(".login")).includes("You're signed in to Cloudflare, but you don't have a deal desk login. Ask Corp Dev.") && !(await p.$("#dealForm")) && (await p.evaluate(()=>S.deals.length))===0);
  await t.ctx.close();

  // ===== 6. a renewal that can't reach the service while the token is still good =====
  t=await open(); p=t.p;
  t.session=()=>"abort";
  await p.evaluate(()=>cfRenew()); await wait(300);
  ok("renewal can't reach the service while the token is good: still signed in, no notice, tries again later", await signedIn(t) && !(await p.isVisible("#cfLapse")));
  t.session=n=>({status:200, body:{accessToken:"tok-"+n, expiresAt:0, expiresIn:3600, profile:{...JANE, role:"ceo"}}});
  await p.evaluate(()=>cfRenew()); await wait(400);
  ok("a renewal that brings a new role applies it (CEO: read only)", (await p.getAttribute("#whoName","title"))==="jane@example.test · CEO" && JSON.stringify(await p.evaluate(()=>[isCEO(), canEditNow()]))==="[true,false]");
  await t.ctx.close();

  // ===== 7. a token about to end is renewed before it's used; a 401 renews once =====
  t=await open({session:n=>({status:200, body:{accessToken:"tok-"+n, expiresAt:0, expiresIn:n===1?30:3600, profile:JANE}})}); p=t.p;
  await p.evaluate(()=>callKensho("league",{tickers:[]})); await wait(300);
  ok("a token with under a minute left is renewed first, and the call uses the new one", t.sessions.length>=2 && t.calls.filter(c=>c.fn==="league").pop().auth==="Bearer tok-2", {s:t.sessions.length, c:t.calls.map(c=>c.auth)});
  t.fnAuth401.add("Bearer tok-2");
  await p.evaluate(()=>callKensho("league",{tickers:[]})); await wait(400);
  const lg=t.calls.filter(c=>c.fn==="league").slice(-2);
  ok("a 401 from a function renews the token once and sends the same call again", lg[0].auth==="Bearer tok-2" && lg[1].auth==="Bearer tok-3" && JSON.stringify(lg[0].body)===JSON.stringify(lg[1].body), lg);
  await t.ctx.close();

  // ===== 8. the plain messages before anyone is signed in =====
  t=await open({session:()=>({status:403, body:{error:"no_login", message:"You're signed in to Cloudflare, but you don't have a deal desk login. Ask Corp Dev."}})}); p=t.p;
  ok("someone on neither list: the plain message, no form, no tracker, nothing read", (await t.txt(".login h2"))==="No deal desk login" && (await t.txt(".login")).includes("You're signed in to Cloudflare, but you don't have a deal desk login. Ask Corp Dev.") && await t.noPassword() && !(await p.isVisible("#tabs")) && (await p.evaluate(()=>__mock.tokens.length))===0 && t.calls.length===0);
  ok("... with a way to sign out of Cloudflare and try another address", await p.isVisible('.login [data-act="cf-leave"]'));
  await p.setViewportSize({width:390,height:844}); await p.waitForTimeout(100);
  ok("refused, phone: no sideways scroll", await t.noScroll());
  await p.screenshot({path:OUTDIR+"/signon-refused-390.png"});
  await p.click('.login [data-act="cf-leave"]'); await wait(300);
  ok("Sign out of Cloudflare goes through /auth/signout", t.signouts===1);
  await t.ctx.close();
  t=await open({session:()=>({status:403, body:{error:"link_role", message:'Your address is linked to the deal desk login "corpdev2", which is a Corp Dev login, but the role lists make you CEO. Ask Corp Dev to correct DEALDESK_LINKS or the role lists.'}})}); p=t.p;
  ok("a link that doesn't fit: the function's message, naming the login", (await t.txt(".login")).includes('linked to the deal desk login "corpdev2"') && !(await p.isVisible("#tabs")));
  await t.ctx.close();
  for(const [label, a] of [["a redirect to Access", "redirect"], ["401 from the function", {status:401, body:{error:"signin", message:"Your Cloudflare sign-in couldn't be confirmed."}}], ["403 from the Worker", {status:403, body:{error:"signin", message:"You need to sign in through Cloudflare to use the deal desk."}}]]){
    t=await open({session:()=>a}); p=t.p;
    ok(`on load, ${label}: 'your sign-in has ended', with Sign in again`, (await t.txt(".login h2"))==="Your sign-in has ended" && (await t.txt('.login [data-act="cf-reload"]'))==="Sign in again" && !(await p.isVisible("#tabs")), await t.txt(".login"));
    await t.ctx.close();
  }
  t=await open({session:()=>({status:503, body:{error:"not_configured", message:"Cloudflare let you in, but sign-in isn't set up on Supabase yet. Ask Corp Dev to finish the set-up (README, Cloudflare sign-on)."}})}); p=t.p;
  ok("sign-in not set up on Supabase: says so, no form", (await t.txt(".login h2"))==="Not set up yet" && (await t.txt(".login")).includes("isn't set up on Supabase yet") && await t.noPassword());
  await t.ctx.close();
  t=await open({config:cfg({supabaseUrl:"", supabaseAnonKey:"", configProblem:"secret_key"})}); p=t.p;
  ok("a secret key set on the Worker by mistake: says so, and /auth/session isn't asked", (await t.txt(".login")).includes("holds a secret key, which is never sent to browsers") && t.sessions.length===0);
  await t.ctx.close();
  let first=true;
  t=await open({session:n=>first?"abort":({status:200, body:{accessToken:"tok-"+n, expiresAt:0, expiresIn:3600, profile:JANE}})}); p=t.p;
  ok("the sign-in service can't be reached: says so, with Try again", (await t.txt(".login h2"))==="Can't reach the sign-in service" && await p.isVisible('[data-act="cf-retry"]'));
  first=false; await p.click('[data-act="cf-retry"]'); await wait(500);
  ok("Try again signs in once the service answers", await signedIn(t));
  await t.ctx.close();

  // ===== 9. the Microsoft panels at an address the Microsoft app doesn't list yet =====
  const MS={copilotClientId:"00000000-0000-4000-8000-00000000000a", copilotTenantId:"00000000-0000-4000-8000-00000000000b", teamsChatId:"19:made-up@thread.v2"};
  t=await open({config:cfg(MS), ms:true}); p=t.p;
  await p.click("#copilotBtn"); await p.waitForTimeout(200);
  ok("Copilot panel at an unlisted address: a plain message naming the address to add, no Microsoft sign-in button", (await t.txt("#cpRoot")).includes("Microsoft sign-in isn't set up for this address yet. Ask IT to add "+BASE+"auth.html as a redirect URI") && !(await p.$("#cpSignIn")) && await p.isVisible('[data-act="cp-paste"]'), await t.txt("#cpRoot"));
  await p.evaluate(()=>cpSignIn()); await p.waitForTimeout(100);
  ok("... and nothing is sent to Microsoft", (await p.evaluate(()=>__opened.length))===0);
  await p.click('[data-act="cp-close"]'); await p.waitForTimeout(100);
  ok("Teams card at an unlisted address: the same message, with Open in Teams still there", (await t.txt("#tcBox")).includes("Microsoft sign-in isn't set up for this address yet") && (await t.txt("#tcBox")).includes(BASE+"auth.html") && !(await p.$('#tcBox [data-act="cp-signin"]')) && await p.isVisible('#tcBox a[href^="https://teams.microsoft.com/"]'));
  await p.setViewportSize({width:390,height:844}); await p.waitForTimeout(150);
  ok("the message fits a phone", await t.noScroll());
  await p.screenshot({path:OUTDIR+"/signon-msredirect-390.png"});
  await t.ctx.close();
  t=await open({config:cfg({...MS, msRedirectAdded:true}), ms:true}); p=t.p;
  await p.click("#copilotBtn"); await p.waitForTimeout(200);
  ok("once MS_REDIRECT_ADDED is set: the usual Sign in with Microsoft", await p.isVisible("#cpSignIn") && !(await t.txt("#cpRoot")).includes("isn't set up for this address"));
  await t.ctx.close();

  // ===== 10. the GitHub Pages copy is unchanged =====
  t=await open({config:PW}); p=t.p;
  await p.evaluate(()=>{ __mock.signedOut=true; }); await p.evaluate(()=>signOut()); await p.waitForTimeout(200);
  ok("Pages route: the username and password form, and no call to /auth/session", await p.isVisible("#loginForm") && (await t.txt(".login h2"))==="Sign in to the Active Deals Forum" && t.sessions.length===0 && await p.isVisible("#li_pw"));
  ok("title: the tab and the page heading read Active Deals Forum, under Corporate development", (await p.title())==="Active Deals Forum" && (await t.txt("header.top h1"))==="Active Deals Forum" && (await t.txt("header.top .kicker"))==="Corporate development" && !(await p.content()).includes("banker coverage</h1>"));
  ok("Pages route: supabase-js made as before (no token callback)", JSON.stringify(await p.evaluate(()=>__mock.created))===JSON.stringify({url:SB,key:"sb_publishable_made_up"}) && !(await p.evaluate(()=>__mock.createdWithToken)));
  await p.fill("#li_user","corpdev2"); await p.fill("#li_pw","made-up-password"); await p.click("#loginForm button"); await p.waitForTimeout(500);
  ok("Pages route: signs in as before, with Change password on offer", await signedIn(t) && !(await p.evaluate(()=>document.getElementById("pwBtn").hidden)) && (await p.getAttribute("#whoName","title"))==="corpdev2 · Corp Dev" && t.sessions.length===0);
  await p.click("#pwBtn"); await p.waitForTimeout(150);
  ok("Pages route: Change password opens its form", await p.isVisible("#pwForm"));
  await p.click('.drawer-f [data-act="close"]'); await p.waitForTimeout(100);
  await p.evaluate(()=>{ __mock.signedOut=false; return callKensho("league",{tickers:[]}); }); await wait(200);
  ok("Pages route: function calls carry the Supabase session's token as before", t.calls.some(c=>c.fn==="league" && c.auth==="Bearer t"));
  await p.click("#copilotBtn",{timeout:500}).catch(()=>{});
  await p.click("#signoutBtn"); await p.waitForTimeout(300);
  ok("Pages route: sign out returns to the form, not to Cloudflare", await p.isVisible("#loginForm") && t.signouts===0 && t.logouts.length===0);
  await t.ctx.close();
  t=await open({config:'window.DEALDESK_CONFIG={supabaseUrl:"'+SB+'",supabaseAnonKey:"sb_publishable_made_up",copilotClientId:"00000000-0000-4000-8000-00000000000a"};', ms:true}); p=t.p;
  await p.click("#copilotBtn"); await p.waitForTimeout(200);
  ok("Pages route: the Copilot panel offers Microsoft sign-in as before", await p.isVisible("#cpSignIn"));
  await t.ctx.close();

  // ===== 11. the real supabase-js 2.117.2, under the Worker's Content-Security-Policy =====
  t=await open({real:true, csp:true}); p=t.p; await wait(800);
  ok("real supabase-js: signed in", await signedIn(t), await t.txt("main"));
  ok("real supabase-js: table reads send the minted token and the publishable key", t.rest.length>0 && t.rest.every(r=>r.auth==="Bearer tok-1" && r.apikey==="sb_publishable_made_up") && ["deals","bankers","notes","profiles"].every(x=>t.rest.some(r=>r.table===x)), t.rest.map(r=>[r.table,r.auth]));
  ok("real supabase-js: the token is never kept in localStorage or sessionStorage", await p.evaluate(()=>{ const all=[localStorage, sessionStorage].flatMap(st=>Array.from({length:st.length},(_, i)=>st.key(i)+"="+st.getItem(st.key(i)))).join("\n"); return !all.includes("tok-"); }));
  ok("real supabase-js: its own sign-in is off (a supplied token)", await p.evaluate(()=>{ try{ S.sb.auth.getSession(); return false; }catch(e){ return /accessToken option/.test(e.message); } }));
  const joins=()=>t.wsIn.filter(m=>m.event==="phx_join");
  ok("real supabase-js: Realtime joins both channels with the minted token", ["realtime:deal-desk","realtime:deal-desk-presence"].every(tp=>joins().some(m=>m.topic===tp && m.payload.access_token==="tok-1")), joins().map(m=>[m.topic, m.payload.access_token]));
  await p.evaluate(()=>callKensho("league",{tickers:[]})); await wait(200);
  ok("real supabase-js: function calls send the minted token", t.calls.length>0 && t.calls.every(c=>c.auth==="Bearer tok-1"));
  // renewal: Realtime is re-authorised on the open socket
  const nWs=t.ws.length;
  await p.evaluate(()=>cfRenew()); await wait(600);
  const pushes=t.wsIn.filter(m=>m.event==="access_token");
  ok("real supabase-js: after a renewal the socket sends the new token to each joined channel, without reconnecting", ["realtime:deal-desk","realtime:deal-desk-presence"].every(tp=>pushes.some(m=>m.topic===tp && m.payload.access_token==="tok-2")) && t.ws.length===nWs, {pushes:pushes.map(m=>[m.topic,m.payload.access_token]), ws:t.ws.length});
  const n0=t.rest.length;
  t.change("deals"); await wait(800);
  ok("real supabase-js: a change from Realtime after the renewal is read with the new token", t.rest.slice(n0).some(r=>r.table==="deals" && r.method==="GET" && r.auth==="Bearer tok-2"), t.rest.slice(n0));
  // the server closes the channel (as when a token ends): joined again with the current token, tables reloaded
  const j0=joins().length, n1=t.rest.length;
  t.serverClose("realtime:deal-desk"); await wait(1500);
  const rejoined=joins().slice(j0);
  ok("real supabase-js: a channel the server closes is joined again with the current token, and the tables reloaded", rejoined.some(m=>m.topic==="realtime:deal-desk" && m.payload.access_token==="tok-2") && ["deals","bankers","notes"].every(x=>t.rest.slice(n1).some(r=>r.table===x && r.auth==="Bearer tok-2")), {rejoined:rejoined.map(m=>[m.topic,m.payload.access_token]), rest:t.rest.slice(n1).map(r=>r.table)});
  const n2=t.rest.length;
  t.change("deals"); await wait(800);
  ok("real supabase-js: and the joined-again channel delivers changes", t.rest.slice(n2).some(r=>r.table==="deals" && r.auth==="Bearer tok-2"));
  // a 401 on a table read renews once and reads again
  t.restAuth401.add("Bearer tok-2"); const n3=t.rest.length, s0=t.sessions.length;
  const read=await p.evaluate(async()=>{ const {data, error}=await S.sb.from("deals").select("id").limit(1); return {n:(data||[]).length, error:error&&error.message}; });
  const tried=t.rest.slice(n3);
  ok("real supabase-js: a 401 on a table read renews the token once and reads again", read.error===null && tried.length===2 && tried[0].auth==="Bearer tok-2" && tried[1].auth==="Bearer tok-3" && t.sessions.length===s0+1, {read, tried});
  ok("real supabase-js: after three renewals, still no token in localStorage or sessionStorage", await p.evaluate(()=>{ const all=[localStorage, sessionStorage].flatMap(st=>Array.from({length:st.length},(_, i)=>st.key(i)+"="+st.getItem(st.key(i)))).join("\n"); return !all.includes("tok-"); }));
  await p.click('button[data-act="edit-deal"][data-id="d1"]'); await p.waitForSelector("#dealForm"); await p.click('[data-act="close"]').catch(()=>{});
  await p.click("#copilotBtn",{timeout:500}).catch(()=>{}); await wait(200);
  ok("under the Worker's Content-Security-Policy: no violation (scripts, Supabase, its socket, functions, /auth/session)", JSON.stringify(await p.evaluate(()=>window.__csp||[]))==="[]", await p.evaluate(()=>window.__csp));
  await t.ctx.close();

  ok("no page errors", errs.length===0, errs);
  await b.close();
  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
