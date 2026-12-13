// In-memory stand-in for supabase-js: tables of {id, doc, updated_at, updated_by}, a trigger-like stamp,
// realtime postgres_changes callbacks and presence. Test hooks live on window.__mock.
// Cloudflare sign-on (tests/web/signon.test.cjs): a client made with the accessToken option records the token asked
// for before each table call (__mock.tokens), refuses tokens in __mock.rejectTokens with PostgREST's 401 error, throws
// on .auth as supabase-js does, keeps a channel state, and has realtime.setAuth (__mock.rtAuth). __mock.dropChannels()
// closes the joined channels as the server does when a token ends; __mock.pingLive(table) reaches joined channels only.
(function(){
  const clone = o => JSON.parse(JSON.stringify(o));
  let tick = 0;
  const stamp = () => { tick++; return new Date(Date.UTC(2026,10,4,12,0,0) + tick*1000).toISOString().replace("Z", "." + String(tick).padStart(6,"0").slice(-3) + "+00:00"); };
  const ME = "u1", OTHER = "u2";
  const store = { deals:{}, bankers:{}, notes:{}, history:{}, settings:{}, kensho_store:{}, profiles:{
    [ME]:{id:ME, username:"corpdev2", display_name:"Corp Dev 2", role:"corpdev"},
    [OTHER]:{id:OTHER, username:"corpdev1", display_name:"Corp Dev 1", role:"corpdev"} } };
  const log = [];
  let hid = 0;
  const SKIP = ["updatedAt","updatedBy","updatedByName","stageSince"];
  function hist(table, id, op, oldDoc, newDoc, by, at){
    if(!["deals","bankers"].includes(table) || window.__noHistory) return;
    let changes;
    if(op==="update"){ changes={}; const keys=new Set([...Object.keys(oldDoc||{}), ...Object.keys(newDoc||{})]);
      for(const k of keys){ if(SKIP.includes(k)) continue; const a=JSON.stringify((oldDoc||{})[k]), b=JSON.stringify((newDoc||{})[k]); if(a!==b) changes[k]={from:(oldDoc||{})[k]??null, to:(newDoc||{})[k]??null}; }
      if(!Object.keys(changes).length) return; }
    else changes={doc:clone(op==="insert"?newDoc:oldDoc)};
    hid++; store.history[hid]={id:hid, tbl:table, record_id:id, op, changes:clone(changes), changed_at:at||new Date().toISOString(), changed_by:by};
  }
  const pgCbs = [];
  const presCbs = [];
  let tokenFn = null;   // the accessToken option, when the page gives one
  const LIVE = ["deals","bankers","notes"];   // the tables in the supabase_realtime publication (0001)
  const M = window.__mock = {
    store, log, tracked:undefined, presenceState:{}, bumpBeforeNextUpdate:null, channels:[], MAX_ROWS:1000, reads:[], onRead:null, onWrite:null,
    // at: a stamp to share with other rows (a bulk import stamps every row with one time); M.stamp() makes one
    seed(table, id, doc, at){ store[table][id] = {id, doc:clone(doc), updated_at:at||stamp(), updated_by:OTHER}; },
    stamp, hist, // tests can add past history rows: hist(table,id,op,old,new,by,isoTime)
    // Another user's save straight to the database (with or without the realtime event)
    otherSave(table, id, patch, {notify=true, name="Corp Dev 1"}={}){
      const r = store[table][id]; const old = clone(r.doc);
      r.doc = {...r.doc, ...patch, updatedBy:OTHER, updatedByName:name, updatedAt:Date.now()};
      hist(table, id, "update", old, r.doc, OTHER);
      r.updated_at = stamp(); r.updated_by = OTHER;
      if(notify) M.change(table, "UPDATE", id);
    },
    otherInsert(table, id, doc, {notify=true, at}={}){ store[table][id] = {id, doc:clone(doc), updated_at:at||stamp(), updated_by:OTHER}; hist(table, id, "insert", null, doc, OTHER); if(notify) M.change(table, "INSERT", id); },
    otherDelete(table, id, {notify=true}={}){ hist(table, id, "delete", store[table][id].doc, null, OTHER); delete store[table][id]; if(notify) M.change(table, "DELETE", id); },
    // Supabase's postgres_changes payload, to the listeners of joined channels (none while the socket is down: __mock.rtDown)
    change(table, type, id){
      if(!LIVE.includes(table) || M.rtDown) return;
      const r = store[table][id];
      const p = {schema:"public", table, commit_timestamp:new Date().toISOString(), eventType:type, new: type==="DELETE" ? {} : (r ? clone(r) : {}), old: type==="INSERT" ? {} : {id}, errors:null};
      setTimeout(()=>pgCbs.filter(c=>c.table===table && (!c.ch || c.ch.state==="joined")).forEach(c=>c.cb(clone(p))), 0);
    },
    ping(table){ pgCbs.filter(c=>c.table===table).forEach(c=>c.cb({})); },
    setOthers(list){ M.presenceState = {}; list.forEach((p,i)=>{ M.presenceState["k"+i] = [{...p, presence_ref:"r"+i}]; }); presCbs.forEach(cb=>cb()); },
    doc(table, id){ return store[table][id] ? clone(store[table][id].doc) : null; },
    tokens:[], rejectTokens:[], rtAuth:[], chans:[],
    dropChannels(){ M.chans.filter(c=>c.state==="joined").forEach(c=>{ c.state="closed"; (c.statusCbs||[]).forEach(cb=>cb("CLOSED")); }); },
    pingLive(table){ pgCbs.filter(c=>c.table===table && c.ch && c.ch.state==="joined").forEach(c=>c.cb({})); },
    // The socket drops and comes back: events in between are lost (rtDown), then supabase-js joins the channels again
    // and their subscribe callbacks hear CHANNEL_ERROR, then SUBSCRIBED.
    reconnect(){ M.rtDown=false; M.chans.filter(c=>c.state==="joined").forEach(c=>{ (c.statusCbs||[]).forEach(cb=>cb("CHANNEL_ERROR")); setTimeout(()=>(c.statusCbs||[]).forEach(cb=>cb("SUBSCRIBED")), 0); }); },
    row(table, id){ return store[table][id] ? clone(store[table][id]) : null; }
  };

  /* ---- PostgREST, as Supabase runs it ----
     - At most MAX_ROWS (1,000: the project's "Max rows" setting) rows per request, whatever limit() asks for; range(from,
       to) is a window of at most that many. A read without order() comes back in storage order (insertion order here).
     - order() on several columns; rows that tie on every ordered column come back in no particular order (shuffled
       here, differently on each request, so a page boundary inside a tie shows up).
     - Filters: eq, neq, gt, gte, lt, lte, in, or("a.gt.x,and(a.eq.x,b.gt.y)") with quoted values, and a jsonb path
       column such as "doc->>dealId". Timestamps and text compare as text: this mock's stamps have a fixed width.
     - A write followed by select(cols) returns the written rows with those columns (Prefer: return=representation).
     - Realtime: every insert, update and delete, the page's own included, reaches the joined postgres_changes
       listeners with Supabase's payload ({schema, table, commit_timestamp, eventType, new, old, errors}; a delete's old
       record holds the primary key only). __mock.ping(table) still sends an empty payload, for tests that change the
       store by hand.
     Test hooks: __mock.reads (every read: table, filters, rows returned), __mock.onRead(info) => {error}|{delay}|null to
     fail or hold a read, __mock.onWrite(info: {table, op, id}) => {error}|null to fail a write (nothing changes),
     __mock.MAX_ROWS. */
  let shuffleSeed = 7;
  const rnd = () => { shuffleSeed = (shuffleSeed * 1103515245 + 12345) % 2147483648; return shuffleSeed / 2147483648; };
  const colOf = (r, c) => { const m = /^(\w+)->>(\w+)$/.exec(c); if(m){ const o=r[m[1]]; const v=o&&o[m[2]]; return v==null ? null : typeof v==="object" ? JSON.stringify(v) : String(v); } return r[c]; };
  const cmp = (a, b) => { if(a==null && b==null) return 0; if(a==null) return 1; if(b==null) return -1;   // nulls last, as Postgres ascending
    if(typeof a==="number" && !isNaN(+b)) return a - (+b); a=String(a); b=String(b); return a<b?-1:a>b?1:0; };
  const unq = v => { v=String(v); return /^".*"$/.test(v) ? v.slice(1,-1).replace(/\\(.)/g,"$1") : v; };
  // splits a PostgREST logic list on top-level commas, keeping quoted values and brackets whole
  function splitTop(s){ const out=[]; let depth=0, q=false, cur="";
    for(let i=0;i<s.length;i++){ const ch=s[i];
      if(q){ cur+=ch; if(ch==="\\"){ cur+=s[++i]||""; } else if(ch==='"') q=false; continue; }
      if(ch==='"'){ q=true; cur+=ch; continue; }
      if(ch==="(") depth++; if(ch===")") depth--;
      if(ch==="," && depth===0){ out.push(cur); cur=""; continue; }
      cur+=ch; }
    if(cur) out.push(cur); return out; }
  function cond(s){
    const g=/^(and|or)\((.*)\)$/s.exec(s);
    if(g){ const parts=splitTop(g[2]).map(cond); return g[1]==="and" ? r=>parts.every(f=>f(r)) : r=>parts.some(f=>f(r)); }
    const m=/^([\w>-]+)\.(eq|neq|gt|gte|lt|lte|in)\.(.*)$/s.exec(s); if(!m) throw new Error("mock: can't read the filter "+s);
    const [, c, op, raw]=m;
    if(op==="in"){ const vals=splitTop(raw.replace(/^\(|\)$/g,"")).map(unq); return r=>vals.includes(String(colOf(r,c))); }
    return opFn(c, op, unq(raw)); }
  function opFn(c, op, v){ return r=>{ const x=colOf(r,c); if(x==null) return false; const k=cmp(x, v);
    return op==="eq"?k===0 : op==="neq"?k!==0 : op==="gt"?k>0 : op==="gte"?k>=0 : op==="lt"?k<0 : k<=0; }; }

  function query(table){
    const st = {op:"select", conds:[], desc:[], ord:[], lim:null, from:0, wantRows:false, cols:null, single:false, vals:null};
    const add = (c, op, v) => { st.conds.push(opFn(c, op, v)); st.desc.push(c+"."+op+"."+v); return b; };
    const b = {
      select(cols){ if(st.op==="select") st.cols=cols||"*"; else { st.wantRows=true; st.cols=cols||"*"; } return b; },
      eq(c, v){ if(c==="id") st.idEq=v; if(c==="updated_at") st.cas=true; return add(c,"eq",v); },
      neq(c, v){ return add(c,"neq",v); }, gt(c, v){ return add(c,"gt",v); }, gte(c, v){ return add(c,"gte",v); },
      lt(c, v){ return add(c,"lt",v); }, lte(c, v){ return add(c,"lte",v); },
      in(c, v){ const vals=v.map(String); st.conds.push(r=>vals.includes(String(colOf(r,c)))); st.desc.push(c+".in.("+vals.length+")"); return b; },
      or(s){ st.conds.push(cond("or("+s+")")); st.desc.push("or("+s+")"); return b; },
      order(c, o){ st.ord.push([c, !(o&&o.ascending===false)]); return b; },
      limit(n){ st.lim=n; return b; },
      range(from, to){ st.from=from; st.lim=to-from+1; return b; },
      maybeSingle(){ st.single=true; return b; },
      upsert(row){ st.op="upsert"; st.vals=row; return b; },
      insert(rows){ st.op="insert"; st.vals=rows; return b; },
      update(vals){ st.op="update"; st.vals=vals; return b; },
      delete(){ st.op="delete"; return b; },
      then(res, rej){ return (tokenFn ? Promise.resolve().then(authed).then(e=>e||go()) : Promise.resolve().then(go)).then(res, rej); }
    };
    const match = r => st.conds.every(f=>f(r));
    const pick = r => { if(!st.cols || st.cols==="*") return clone(r); const o={}; st.cols.split(",").map(s=>s.trim()).filter(Boolean).forEach(k=>{ o[k]=r[k]===undefined ? null : clone(r[k]); }); return o; };
    function shape(rows){
      if(st.ord.length){ const salt=new Map(rows.map(r=>[r, rnd()]));
        rows.sort((a,b)=>{ for(const [c,asc] of st.ord){ const k=cmp(colOf(a,c), colOf(b,c)); if(k) return asc?k:-k; } return salt.get(a)-salt.get(b); }); }
      const n=Math.min(st.lim==null ? Infinity : st.lim, M.MAX_ROWS);
      return rows.slice(st.from, st.from+n);
    }
    async function authed(){
      if(!tokenFn) return null;
      const token = await tokenFn(); M.tokens.push({what:"table:"+table, op:st.op, token});
      if(M.rejectTokens.includes(token)) return {data:null, error:{code:"PGRST301", message:"JWT expired"}};
      return null;
    }
    // A held read answers late with the rows as they were when it was asked (a slow response, not a late query)
    async function go(){
      if(st.op==="select" && M.onRead){ const h=M.onRead({table, filters:st.desc.slice(), order:st.ord.map(o=>o[0]+(o[1]?".asc":".desc")), limit:st.lim});
        if(h && h.error){ if(h.delay) await new Promise(r=>setTimeout(r, h.delay)); return {data:null, error:h.error}; }
        if(h && h.delay){ const res=run(); await new Promise(r=>setTimeout(r, h.delay)); return res; } }
      // A write that fails (a dropped connection, a timeout): nothing is stored, logged or sent to Realtime
      if(st.op!=="select" && M.onWrite){ const h=M.onWrite({table, op:st.op, id:st.idEq!=null ? st.idEq : st.vals&&!Array.isArray(st.vals) ? st.vals.id : null});
        if(h && h.error) return {data:null, error:h.error}; }
      return run();
    }
    function run(){
      const T = store[table];
      if(table === "profiles"){   // as row-level security after 0011: a login with no profile of its own reads none
        const rows = T[ME] ? Object.values(T).filter(match).map(clone) : [];
        return st.single ? {data:rows[0]||null, error:null} : {data:rows, error:null};
      }
      if(table === "settings" && window.__noSettings) return {data:null, error:{code:"PGRST205", message:"Could not find the table 'public.settings' in the schema cache"}};
      if(table === "kensho_store" && window.__noStore) return {data:null, error:{code:"PGRST205", message:"Could not find the table 'public.kensho_store' in the schema cache"}};
      if(table === "kensho_store" && st.op !== "select") return {data:null, error:{code:"42501", message:'permission denied for table kensho_store'}};
      if(table === "history" && window.__noHistory) return {data:null, error:{code:"PGRST205", message:"Could not find the table 'public.history' in the schema cache"}};
      if(st.op === "select"){
        const rows = shape(Object.values(T).filter(match)).map(pick);
        M.reads.push({table, filters:st.desc.slice(), order:st.ord.map(o=>o[0]), rows:rows.length});
        return st.single ? {data:rows[0]||null, error:null} : {data:rows, error:null};
      }
      const out = rows => st.wantRows ? rows.map(pick) : null;
      if(st.op === "insert"){
        if(window.__denyInsert===table) return {data:null, error:{code:"42501", message:'new row violates row-level security policy for table "'+table+'"'}};
        const list = Array.isArray(st.vals) ? st.vals : [st.vals];
        if(list.some(r=>T[r.id])) return {data:null, error:{code:"23505", message:"duplicate key value violates unique constraint"}};
        const at = stamp();   // one statement: every row gets the same time, as now() gives in Postgres
        list.forEach(r=>{ T[r.id]={id:r.id, doc:clone(r.doc), updated_at:at, updated_by:ME}; hist(table, r.id, "insert", null, r.doc, ME); });
        log.push({op:"insert", table, n:list.length});
        list.forEach(r=>M.change(table, "INSERT", r.id));
        return {data:out(list.map(r=>T[r.id])), error:null};
      }
      if(st.op === "upsert"){
        log.push({op:"upsert", table, id:st.vals.id});
        const prev = T[st.vals.id];
        T[st.vals.id] = {id:st.vals.id, doc:clone(st.vals.doc), updated_at:stamp(), updated_by:ME};
        hist(table, st.vals.id, prev?"update":"insert", prev&&prev.doc, st.vals.doc, ME);
        M.change(table, prev?"UPDATE":"INSERT", st.vals.id);
        return {data:out([T[st.vals.id]]), error:null};
      }
      if(st.op === "update"){
        const idEq = st.idEq;
        const bump = M.bumpBeforeNextUpdate;
        if(bump && idEq!=null && bump.table===table && bump.id===idEq){ M.bumpBeforeNextUpdate=null; M.otherSave(table, bump.id, bump.patch, {notify:false}); }
        const rows = Object.values(T).filter(match);
        log.push({op:"update", table, id:idEq, matched:rows.length, cas:!!st.cas});
        rows.forEach(r=>{ const old=r.doc; r.doc = clone(st.vals.doc); r.updated_at = stamp(); r.updated_by = ME; hist(table, r.id, "update", old, r.doc, ME); });
        rows.forEach(r=>M.change(table, "UPDATE", r.id));
        return {data:st.wantRows ? rows.map(pick) : null, error:null};
      }
      if(st.op === "delete"){
        const rows = Object.values(T).filter(match);
        rows.forEach(r=>{ hist(table, r.id, "delete", r.doc, null, ME); delete T[r.id]; });
        log.push({op:"delete", table, ids:rows.map(r=>r.id)});
        rows.forEach(r=>M.change(table, "DELETE", r.id));
        return {data:st.wantRows ? rows.map(pick) : null, error:null};
      }
    }
    return b;
  }

  // [table, id, doc, group]: rows seeded with the same group name share one updated_at (a bulk import)
  const groups = {};
  (window.__seed||[]).forEach(([t,id,doc,g])=>M.seed(t,id,doc, g ? (groups[g]=groups[g]||stamp()) : undefined));
  const client = {
    from: query,
    auth: {
      async getSession(){ return {data:{session: M.signedOut ? null : {user:{id:ME}, access_token:"t"}}}; },
      async signInWithPassword(){ return {data:{session:{user:{id:ME}}}, error:null}; },
      async signOut(){ M.signedOut = true; return {error:null}; },
      onAuthStateChange(){ return {data:{subscription:{unsubscribe(){}}}}; },
      async updateUser(){ return {error:null}; }
    },
    channel(name, opts){
      const ch = { name, opts,
        state:"closed", statusCbs:[],
        on(type, filter, cb){ if(type==="postgres_changes") pgCbs.push({table:filter.table, cb, ch}); if(type==="presence") presCbs.push(cb); return ch; },
        subscribe(cb){ ch.state="joined"; if(cb){ ch.statusCbs.push(cb); setTimeout(()=>cb("SUBSCRIBED"), 0); } return ch; },
        track(p){ M.tracked = clone(p); return Promise.resolve("ok"); },
        untrack(){ M.tracked = null; M.untracked = true; return Promise.resolve("ok"); },
        presenceState(){ return M.presenceState; }
      };
      M.channels.push(name); M.chans.push(ch);
      return ch;
    },
    removeChannel(ch){ M.removed = (M.removed||[]).concat(ch.name); ch.state="closed"; },
    realtime:{ async setAuth(t){ const v = t || (tokenFn ? await tokenFn() : null); M.rtAuth.push(v); } }
  };
  window.supabase = { createClient(url, key, opts){
    if(opts && opts.accessToken){
      tokenFn = opts.accessToken; M.createdWithToken = {url, key, fetch:!!(opts.global && opts.global.fetch)};
      client.auth = new Proxy({}, {get(_, prop){ throw new Error("@supabase/supabase-js: Supabase Client is configured with the accessToken option, accessing supabase.auth."+String(prop)+" is not possible"); }});
      Promise.resolve(tokenFn()).then(t=>M.rtAuth.push(t));   // as supabase-js does when the client is made
    } else M.created = {url, key};
    return client; } };
})();
