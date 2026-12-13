// The version line at the foot of the account menu: which copy served the page and which commit it runs, from
// config.js's build (the GitHub Pages copy's, written by scripts/pages-config.mjs when the Tests workflow publishes;
// the Cloudflare copy's, written by the Worker from the stamp made before `npx wrangler deploy`). Both sign-in routes
// (passwords on the in-memory stand-in; Cloudflare sign-on simulated as tests/web/signon.test.cjs does, with
// /auth/session answered here), both roles, desktop and 390px, a local copy ("Development copy"), an unknown commit,
// local changes and another branch, values that aren't what they should be, and a hostile branch name. Every name,
// address, token and commit id is made up.
const OUTDIR=require("path").join(__dirname,"../out"); require("fs").mkdirSync(OUTDIR,{recursive:true});
const { chromium } = require("playwright"); const fs=require("fs"); const path=require("path");
const WEB=path.join(__dirname,"../../web"); const MOCK=fs.readFileSync(__dirname+"/mock-supabase.js","utf8"); const BASE="http://deal.test/";
const SB="https://made-up-ref.supabase.co";
const SHA="0123456789abcdef0123456789abcdef01234567", SHA2="fedcba9876543210fedcba9876543210fedcba98";
const PAGES_BUILD={host:"github-pages", commit:SHA, date:"2026-12-13T09:30:00.000Z"};
const CF_BUILD={host:"cloudflare", commit:SHA2, date:"2026-12-01T17:05:00.000Z"};
const pwCfg=build=>"window.DEALDESK_CONFIG="+JSON.stringify({supabaseUrl:SB, supabaseAnonKey:"sb_publishable_made_up", usernameDomain:"deal-desk.local", ...(build!==undefined?{build}:{})})+";";
const cfCfg=build=>"window.DEALDESK_CONFIG="+JSON.stringify({supabaseUrl:SB, supabaseAnonKey:"sb_publishable_made_up", usernameDomain:"deal-desk.local", copilotClientId:"", copilotTenantId:"", teamsChatId:"", teamsChatName:"", msClientId:"", msTenantId:"", signOn:"cloudflare", msRedirectAdded:false, ...(build!==undefined?{build}:{})})+";";
const JANE={id:"u1", email:"jane@example.test", username:"corpdev2", displayName:"Corp Dev 2", role:"corpdev"};
const BOSS={id:"u3", email:"boss@example.test", username:"boss", displayName:"Boss", role:"ceo"};
const DEAL={codename:"Project Harbor", target:"Harbor MGA", type:"Acquisition", stage:"Screening", ev:6.5, lead:"Corp Dev 2", nextStep:"Mgmt call", nextStepDate:"2026-12-20", updatedAt:1};
let pass=0, fail=0; const ok=(n,c,x)=>{ if(c) pass++; else { fail++; console.log("FAIL "+n+"  "+JSON.stringify(x)); } };

(async()=>{
  const b=await chromium.launch(); const errs=[], stray=[];
  async function open({config, viewport={width:1440,height:900}, profile=JANE, ceo=false}={}){
    const ctx=await b.newContext({viewport, timezoneId:"Pacific/Auckland"});   // far from UTC: the date shown is the UTC one
    const p=await ctx.newPage(); p.on("pageerror",e=>errs.push(String(e)));
    const t={p, sessions:0};
    await ctx.route("**/*",r=>{ const req=r.request(), u=req.url();
      if(u===BASE+"auth/session"){ t.sessions++; return r.fulfill({status:200, contentType:"application/json", body:JSON.stringify({accessToken:"tok-"+t.sessions, expiresAt:0, expiresIn:3600, profile})}); }
      if(u.includes("/functions/v1/")) return r.fulfill({status:200, contentType:"application/json", headers:{"access-control-allow-origin":"*"}, body:'{"tickers":[]}'});
      if(req.method()==="OPTIONS") return r.fulfill({status:200, headers:{"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"*"}});
      if(/supabase\.js/.test(u)) return r.fulfill({contentType:"application/javascript", body:MOCK});
      if(/config\.js/.test(u)) return r.fulfill({contentType:"application/javascript", body:config});
      if(u===BASE || u.startsWith(BASE+"#") || u.startsWith(BASE+"index.html")) return r.fulfill({contentType:"text/html", body:fs.readFileSync(WEB+"/index.html","utf8")});
      if(/google\.com\/s2\/favicons/.test(u)) return r.fulfill({status:404, body:""});
      stray.push(u); return r.fulfill({status:404, body:""}); });
    await p.addInitScript(s=>{ window.__seed=s; }, [["deals","d1",DEAL]]);
    await p.goto(BASE+"#ceo"); await p.waitForTimeout(500);
    if(ceo){ await p.evaluate(()=>{ S.session.role="ceo"; render(); }); await p.waitForTimeout(100); }
    t.txt=async sel=>((await p.textContent(sel).catch(()=>""))||"").replace(/\s+/g," ").trim();
    t.menu=async()=>{ await p.click("#whoDot"); await p.waitForTimeout(100); };
    t.noScroll=()=>p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth);
    return t;
  }
  const line=t=>t.txt("#whoMenuVer");

  // ---- GitHub Pages copy, password route, Corp Dev, desktop
  let t=await open({config:pwCfg(PAGES_BUILD)}); let p=t.p;
  ok("signed in on the password route (Corp Dev)", await p.isVisible("#tabs") && (await p.evaluate(()=>S.session.role))==="corpdev" && !(await p.evaluate(()=>CF_SIGNON)));
  ok("hidden until the account menu is opened", !(await p.isVisible("#whoMenuVer")));
  await t.menu();
  ok("Pages copy: short commit, the day it was built (in UTC, whatever the computer's time zone) and which copy", (await line(t))==="Version 0123456, built 13 Dec 2026 · GitHub Pages copy", await line(t));
  ok("the full commit and time are in its tooltip", (await p.getAttribute("#whoMenuVer","title"))==="Commit "+SHA+". Built 2026-12-13 09:30 UTC", await p.getAttribute("#whoMenuVer","title"));
  ok("it's the last thing in the menu, under Sign out", await p.evaluate(()=>{ const v=document.getElementById("whoMenuVer"); return v.parentElement.id==="whoMenu" && !v.nextElementSibling && v.previousElementSibling.dataset.act==="signout"; }));
  ok("small and quiet: smaller than the menu items, in the muted colour, not a menu item, not focusable", await p.evaluate(()=>{ const v=document.getElementById("whoMenuVer"), so=document.querySelector('#whoMenu [data-act="signout"]'); const a=getComputedStyle(v), c=getComputedStyle(so); return parseFloat(a.fontSize)<parseFloat(c.fontSize) && a.color!==c.color && !v.getAttribute("role") && v.tabIndex<0; }));
  ok("keyboard: the menu still opens on its first item, and Escape closes it", await p.evaluate(()=>document.activeElement && document.activeElement.closest("#whoMenu") && document.activeElement.tagName==="BUTTON"));
  await p.keyboard.press("Escape"); await p.waitForTimeout(100);
  ok("Escape closes the menu, focus back on the initials", !(await p.isVisible("#whoMenu")) && (await p.evaluate(()=>document.activeElement.id))==="whoDot");
  await t.menu(); await p.screenshot({path:OUTDIR+"/version-pages-desk.png", clip:{x:900,y:0,width:540,height:420}});
  ok("clicking the line does nothing and keeps the menu open", await (async()=>{ await p.click("#whoMenuVer"); await p.waitForTimeout(100); return p.isVisible("#whoMenu"); })());
  await p.context().close();

  // ---- the same for the CEO, and at phone width
  t=await open({config:pwCfg(PAGES_BUILD), ceo:true}); p=t.p; await t.menu();
  ok("CEO (password route): the same line", (await p.evaluate(()=>S.session.role))==="ceo" && (await line(t))==="Version 0123456, built 13 Dec 2026 · GitHub Pages copy", await line(t));
  await p.context().close();
  t=await open({config:pwCfg(PAGES_BUILD), viewport:{width:390,height:844}}); p=t.p; await t.menu();
  const box=await p.evaluate(()=>{ const r=document.getElementById("whoMenuVer").getBoundingClientRect(), m=document.getElementById("whoMenu").getBoundingClientRect(); return {l:r.left, r:r.right, ml:m.left, mr:m.right, w:window.innerWidth}; });
  ok("phone (390): the line shows in full inside the menu, on screen, with no sideways scroll", (await p.isVisible("#whoMenuVer")) && box.l>=box.ml && box.r<=box.mr+0.5 && box.ml>=0 && box.mr<=box.w && await t.noScroll(), box);
  await p.screenshot({path:OUTDIR+"/version-pages-phone.png"});
  await p.context().close();
  t=await open({config:pwCfg(PAGES_BUILD), viewport:{width:390,height:844}, ceo:true}); p=t.p; await t.menu();
  ok("phone, CEO: the same line, no sideways scroll", (await line(t))==="Version 0123456, built 13 Dec 2026 · GitHub Pages copy" && await t.noScroll());
  await p.context().close();

  // ---- Cloudflare copy, Cloudflare sign-on, Corp Dev and CEO, desktop and phone
  t=await open({config:cfCfg(CF_BUILD)}); p=t.p;
  ok("signed in through the Cloudflare route (no password form)", await p.isVisible("#tabs") && (await p.evaluate(()=>CF_SIGNON)) && t.sessions>=1 && !(await p.$("input[type=password]")));
  await t.menu();
  ok("Cloudflare copy: its own commit, the day it was deployed, and which copy", (await line(t))==="Version fedcba9, deployed 1 Dec 2026 · Cloudflare copy", await line(t));
  ok("Cloudflare copy: tooltip with the full commit and time", (await p.getAttribute("#whoMenuVer","title"))==="Commit "+SHA2+". Deployed 2026-12-01 17:05 UTC");
  ok("the email and role above are unchanged", (await t.txt("#whoMenuName"))==="Corp Dev 2jane@example.test · Corp Dev");
  await p.screenshot({path:OUTDIR+"/version-cloudflare-desk.png", clip:{x:900,y:0,width:540,height:420}});
  await p.context().close();
  t=await open({config:cfCfg(CF_BUILD), profile:BOSS, viewport:{width:390,height:844}}); p=t.p; await t.menu();
  ok("Cloudflare route, CEO, phone: the same line, no sideways scroll", (await p.evaluate(()=>S.session.role))==="ceo" && (await line(t))==="Version fedcba9, deployed 1 Dec 2026 · Cloudflare copy" && await t.noScroll(), await line(t));
  await p.screenshot({path:OUTDIR+"/version-cloudflare-phone.png"});
  await p.context().close();

  // ---- what the Worker sends when it couldn't tell, and the other cases
  const cases=[
    ["a Cloudflare deploy without a stamp: version unknown, no date", cfCfg({host:"cloudflare", commit:"", date:""}), "Version unknown · Cloudflare copy"],
    ["a Cloudflare deploy where git couldn't say: version unknown, with the date", cfCfg({host:"cloudflare", commit:"", date:"2026-12-01T17:05:00Z"}), "Version unknown, deployed 1 Dec 2026 · Cloudflare copy"],
    ["deployed with uncommitted changes: said", cfCfg({...CF_BUILD, localChanges:true}), "Version fedcba9 with local changes, deployed 1 Dec 2026 · Cloudflare copy"],
    ["deployed from another branch: named", cfCfg({...CF_BUILD, branch:"try-out"}), "Version fedcba9 from branch try-out, deployed 1 Dec 2026 · Cloudflare copy"],
    ["branch main isn't repeated", cfCfg({...CF_BUILD, branch:"main"}), "Version fedcba9, deployed 1 Dec 2026 · Cloudflare copy"],
    ["no build at all (run on someone's own computer): development copy", pwCfg(undefined), "Development copy"],
    ["a build that isn't an object: development copy", pwCfg("abc1234"), "Development copy"],
    ["a short or upper-case commit isn't trusted: unknown", pwCfg({host:"github-pages", commit:"ABC1234", date:"2026-12-13T09:30:00Z"}), "Version unknown, built 13 Dec 2026 · GitHub Pages copy"],
    ["a date that isn't a date is left out", pwCfg({host:"github-pages", commit:SHA, date:"soon"}), "Version 0123456 · GitHub Pages copy"],
    ["an unknown host isn't named", pwCfg({host:"elsewhere", commit:SHA, date:"2026-12-13T09:30:00Z"}), "Version 0123456, built 13 Dec 2026"],
    ["localChanges must be exactly true", pwCfg({...PAGES_BUILD, localChanges:"yes"}), "Version 0123456, built 13 Dec 2026 · GitHub Pages copy"],
  ];
  for(const [name, config, want] of cases){
    t=await open({config}); p=t.p; await t.menu();
    ok(name, (await line(t))===want, await line(t));
    await p.context().close();
  }
  t=await open({config:pwCfg(undefined)}); p=t.p; await t.menu();
  ok("development copy: its tooltip says it wasn't published", (await p.getAttribute("#whoMenuVer","title"))==="This copy wasn't published from GitHub or deployed to Cloudflare.");
  await p.context().close();
  const evil="<img src=x onerror=window.__pwned=1>";
  t=await open({config:cfCfg({...CF_BUILD, branch:evil})}); p=t.p; await t.menu();
  ok("a hostile branch name is shown as text, never markup", (await line(t))===`Version fedcba9 from branch ${evil}, deployed 1 Dec 2026 · Cloudflare copy` && !(await p.$("#whoMenuVer img")) && !(await p.evaluate(()=>window.__pwned)));
  await p.context().close();

  // ---- signed out: the menu isn't there to open
  t=await open({config:pwCfg(PAGES_BUILD)}); p=t.p;
  await p.evaluate(()=>forgetSession()); await p.waitForTimeout(200);
  ok("signed out: no account menu, so no version line on screen", !(await p.isVisible("#whoDot")) && !(await p.isVisible("#whoMenuVer")));
  await p.context().close();

  ok("nothing requested beyond the page's own files and the stand-ins", stray.length===0, stray);
  ok("no page errors", errs.length===0, errs);
  await b.close();
  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail?1:0);
})().catch(e=>{ console.error(e); console.log(`${pass} passed, ${fail+1} failed`); process.exit(1); });
