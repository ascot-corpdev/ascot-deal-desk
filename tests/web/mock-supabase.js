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
  const store = { deals:{}, bankers:{}, notes:{}, history:{}, settings:{}, kensho_store:{}, archives:{}, archived_deals:{}, archived_bankers:{}, archived_notes:{}, archived_history:{}, snapshots:{}, decisions:{}, decision_events:{}, archived_decisions:{}, archived_decision_events:{}, profiles:{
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
    row(table, id){ return store[table][id] ? clone(store[table][id]) : null; },
    authEvent(event){ (M.authCbs||[]).forEach(cb=>cb(event, null)); }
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
      if(TRASH_TABLES.includes(table)){ const t = trashTable(table, st.op); if(t) return t; }   // section "the trash"
      if(table === "snapshots"){ const t = snapTable(st.op); if(t) return t; }   // section "snapshots"
      if(DEC_TABLES.includes(table)){   // section "the decision queue": read only, as row-level security shows it
        const t = decTable(table, st.op); if(t) return t;
        const rows = shape(Object.values(T).filter(decVisible(table)).filter(match)).map(pick);
        M.reads.push({table, filters:st.desc.slice(), order:st.ord.map(o=>o[0]), rows:rows.length});
        return st.single ? {data:rows[0]||null, error:null} : {data:rows, error:null}; }
      if(st.op === "select"){
        const rows = shape(Object.values(T).filter(match)).map(pick);
        M.reads.push({table, filters:st.desc.slice(), order:st.ord.map(o=>o[0]), rows:rows.length});
        return st.single ? {data:rows[0]||null, error:null} : {data:rows, error:null};
      }
      const out = rows => st.wantRows ? rows.map(pick) : null;
      if(st.op === "insert"){
        if(window.__denyInsert===table) return {data:null, error:{code:"42501", message:'new row violates row-level security policy for table "'+table+'"'}};
        const list = Array.isArray(st.vals) ? st.vals : [st.vals];
        { const g = trashGuard(table, list); if(g) return g; }   // section "the trash"
        if(list.some(r=>T[r.id])) return {data:null, error:{code:"23505", message:"duplicate key value violates unique constraint"}};
        const at = stamp();   // one statement: every row gets the same time, as now() gives in Postgres
        list.forEach(r=>{ T[r.id]={id:r.id, doc:clone(r.doc), updated_at:at, updated_by:ME}; hist(table, r.id, "insert", null, r.doc, ME); });
        log.push({op:"insert", table, n:list.length});
        list.forEach(r=>M.change(table, "INSERT", r.id));
        return {data:out(list.map(r=>T[r.id])), error:null};
      }
      if(st.op === "upsert"){
        { const g = trashGuard(table, [st.vals]); if(g) return g; }   // section "the trash"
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
        { const g = trashMove(table, rows, st.vals.doc); if(g) return g; }   // section "the trash"
        log.push({op:"update", table, id:idEq, matched:rows.length, cas:!!st.cas});
        rows.forEach(r=>{ const old=r.doc; r.doc = clone(st.vals.doc); r.updated_at = stamp(); r.updated_by = ME; hist(table, r.id, "update", old, r.doc, ME); });
        rows.forEach(r=>M.change(table, "UPDATE", r.id));
        return {data:st.wantRows ? rows.map(pick) : null, error:null};
      }
      if(st.op === "delete"){
        const rows = Object.values(T).filter(match);
        // 0012: a Corp Dev login's delete of a deal or banker moves it to the trash (section "the trash")
        if(trashOn() && (table==="deals"||table==="bankers") && meRole()==="corpdev"){ const out=rows.map(pick); rows.forEach(r=>trashArchive(table==="deals"?"deal":"banker", r.id, null, ME, "delete")); log.push({op:"delete", table, ids:rows.map(r=>r.id), trash:true}); return {data:st.wantRows ? out : null, error:null}; }
        rows.forEach(r=>{ hist(table, r.id, "delete", r.doc, null, ME); delete T[r.id]; });
        log.push({op:"delete", table, ids:rows.map(r=>r.id)});
        rows.forEach(r=>M.change(table, "DELETE", r.id));
        return {data:st.wantRows ? rows.map(pick) : null, error:null};
      }
    }
    return b;
  }


  /* ---- the trash (supabase/migrations/0012_archive.sql), as the database does it ----
     rpc("archive_deal", {deal_id, expected_updated_at}), rpc("archive_banker", {banker_id, expected_updated_at}) and
     rpc("restore_archive", {entry_id}) answer as PostgREST answers for the real functions (tests/db/postgrest_trash.test.mjs
     compares the two): the same data, and errors {code, details, hint, message} with the functions' codes (DD001 stale,
     DD002 already in the trash, DD003 not there, DD004 a clash on restore, DD005 a note added to, or moved onto, a trashed
     record, DD006 a trashed id written again) and 42501 for any login but Corp Dev (the mock's one login is u1; a test makes it the CEO
     by changing its profile's role). A record, its notes (found in the store, with replies) and its history move to
     the archived_* tables in one step; restore puts every row back as it was (updated_at and updated_by too) and adds
     the "restore" history line. A Corp Dev delete of a deal or banker goes to the trash, as the delete trigger does.
     Reads: archives for Corp Dev only (empty for anyone else, as the policy), archived_* refused (no grant).
     window.__noTrash: the migration hasn't been run (functions 404 PGRST202, tables PGRST205, deletes are real).
     Test hooks: __mock.otherArchive(kind, id) and __mock.otherRestore(entryId) as Corp Dev 1, with Realtime events. */
  const TRASH_TABLES = ["archives","archived_deals","archived_bankers","archived_notes","archived_history"];
  const trashOn = () => !window.__noTrash;
  const meRole = () => (store.profiles[ME] && store.profiles[ME].role) || null;
  const pgErr = (code, message, details=null, hint=null) => ({code, details, hint, message});
  function trashTable(table, op){
    if(!trashOn()) return {data:null, error:pgErr("PGRST205", `Could not find the table 'public.${table}' in the schema cache`), status:404};
    if(table!=="archives" || op!=="select") return {data:null, error:pgErr("42501", `permission denied for table ${table}`), status:403};
    if(meRole()!=="corpdev") return {data:[], error:null, status:200};
    return null;
  }
  function trashGuard(table, list){
    if(!trashOn() || !["deals","bankers","notes"].includes(table)) return null;
    if(list.some(r=>store["archived_"+table][r.id])) return {data:null, error:pgErr("DD006", "This record is in the trash. Restore it from the trash instead."), status:400};
    if(table==="notes") for(const r of list){ const g = trashParent(r.doc||{}, {dealId:true, bankerId:true}, "nothing was added"); if(g) return g; }
    return null;
  }
  // A note added, or moved (an update changing dealId or bankerId), onto a deal or banker in the trash: DD005.
  function trashParent(d, which, outcome){
    if(which.dealId && d.dealId!=null && !store.deals[d.dealId] && store.archived_deals[d.dealId]) return {data:null, error:pgErr("DD005", `This deal is no longer in the tracker, so ${outcome}.`), status:400};
    if(which.bankerId && d.bankerId!=null && !store.bankers[d.bankerId] && store.archived_bankers[d.bankerId]) return {data:null, error:pgErr("DD005", `This banker is no longer in the tracker, so ${outcome}.`), status:400};
    return null;
  }
  function trashMove(table, rows, doc){
    if(!trashOn() || table!=="notes") return null;
    const d = doc||{}, s = v => v==null ? null : String(v);
    for(const r of rows){ const g = trashParent(d, {dealId:s(d.dealId)!==s(r.doc.dealId), bankerId:s(d.bankerId)!==s(r.doc.bankerId)}, "nothing was saved"); if(g) return g; }
    return null;
  }
  // a trash entry's time as PostgREST writes a timestamptz (the page reads it as a date): now, to the microsecond
  let usec = 0;
  const pgNow = () => new Date().toISOString().replace(/\.(\d{3})Z$/, (m, ms) => "." + ms + String(++usec % 1000).padStart(3, "0") + "+00:00");
  const hexId = () => "a" + Array.from({length:32}, ()=>"0123456789abcdef"[Math.floor(Math.random()*16)]).join("");
  const trimS = v => typeof v==="string" ? v.trim() : "";
  // a timestamptz as Postgres compares it: the instant, to the microsecond, whatever the offset or digits written
  const tsKey = v => { const m=/^(\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d)(\.\d+)?(Z|[+-]\d\d(?::?\d\d)?)?$/.exec(String(v??"")); if(!m) return "bad:"+v;
    const sec=Date.parse(m[1].replace(" ","T")+(m[3] ? (m[3].length===3 ? m[3]+":00" : m[3]) : "Z")); return isNaN(sec) ? "bad:"+v : sec+"."+((m[2]||".").slice(1)+"000000").slice(0,6); };
  function trashArchive(kind, id, expected, actor, via){
    const tbl = kind==="deal" ? "deals" : "bankers", noun = kind==="deal" ? "deal" : "banker", r = store[tbl][id];
    if(!r){ if(Object.values(store.archives).some(a=>a.kind===kind && a.record_id===id && !a.restored_at)) return {error:pgErr("DD002", `This ${noun} is already in the trash.`)};
      return {error:pgErr("DD003", `This ${noun} is no longer in the tracker.`)}; }
    if(via==="trash" && (expected==null || tsKey(r.updated_at)!==tsKey(expected)))
      return {error:pgErr("DD001", `Someone saved this ${noun} after you opened it, so nothing was moved.`, JSON.stringify({updated_at:r.updated_at, updated_by:r.updated_by}).replace(/":/g,'" : ').replace(/,"/g,', "'))};
    const aid = hexId(), at = pgNow(), d = r.doc||{};
    const nm = kind==="deal" ? (trimS(d.codename) || "Untitled deal") : (trimS(d.name) || "Unnamed banker");
    const sub = kind==="deal" ? (d.target==null ? "" : String(typeof d.target==="object" ? JSON.stringify(d.target) : d.target)) : (d.firm==null ? "" : String(d.firm));
    const lnk = kind==="banker" ? {deals:Object.values(store.deals).filter(x=>Array.isArray(x.doc.bankerIds) && x.doc.bankerIds.includes(id)).map(x=>x.id).sort()} : {};
    store.archives[aid] = {id:aid, kind, record_id:id, name:nm.slice(0,200), subtitle:sub.slice(0,200), archived_at:at, archived_by:actor, via, counts:{}, links:lnk, restored_at:null, restored_by:null, restore_note:null};
    store["archived_"+tbl][id] = {...clone(r), archive_id:aid}; delete store[tbl][id];
    const mine = kind==="deal" ? (n=>n.doc.dealId===id) : (n=>n.doc.bankerId===id);
    const roots = new Set(Object.values(store.notes).filter(mine).map(n=>n.id));
    const moved = Object.values(store.notes).filter(n=>mine(n) || (n.doc.replyTo!=null && roots.has(n.doc.replyTo)));
    moved.forEach(n=>{ store.archived_notes[n.id] = {...clone(n), archive_id:aid}; delete store.notes[n.id]; });
    const hs = Object.values(store.history).filter(h=>h.tbl===tbl && h.record_id===id);
    hs.forEach(h=>{ store.archived_history[h.id] = {...clone(h), archive_id:aid}; delete store.history[h.id]; });
    hid++; store.archived_history[hid] = {id:hid, tbl, record_id:id, op:"archive", changes:{"In the trash":{from:"no", to:"yes"}}, changed_at:at, changed_by:actor, archive_id:aid};
    const ns = moved.map(n=>n.doc), k = n => n.kind==null ? "" : String(n.kind);
    const counts = {[kind+"s"]:1, notes:ns.filter(n=>!["Question","Answer","Alert"].includes(k(n))).length, questions:ns.filter(n=>k(n)==="Question" && !("replyTo" in n)).length,
      qa:ns.filter(n=>["Question","Answer"].includes(k(n))).length, alerts:ns.filter(n=>k(n)==="Alert").length, allNotes:ns.length, history:hs.length, linkedDeals:(lnk.deals||[]).length};
    store.archives[aid].counts = counts;
    if(kind==="deal") decToTrash(id, aid);   // 0014: the deal's decisions go with it, counted in the entry (as the database's trigger does after the move)
    log.push({op:"archive", kind, id, archive:aid, notes:ns.length});
    M.change("archives", "INSERT", aid); M.change(tbl, "DELETE", id); moved.forEach(n=>M.change("notes", "DELETE", n.id));
    return {data:{archive_id:aid, kind, record_id:id, name:nm, archived_at:at, counts:clone(counts), links:clone(lnk)}};
  }
  function trashRestore(entry, actor){
    const e = store.archives[entry];
    if(!e) return {error:pgErr("DD003", "That trash entry doesn't exist.")};
    if(e.restored_at) return {data:{status:"already_restored", archive_id:e.id, kind:e.kind, record_id:e.record_id, name:e.name, restored_at:e.restored_at, restored_by:e.restored_by, counts:clone(e.counts), flags:clone(e.restore_note||{})}};
    // a note whose other parent is in the trash is handed to that record's trash entry (it comes back with that one)
    const open = (k, id) => id==null ? null : Object.values(store.archives).find(a=>a.kind===k && a.record_id===String(id) && !a.restored_at && a.id!==e.id);
    const handTo = new Map(Object.values(store.archived_notes).filter(x=>x.archive_id===e.id).map(n=>[n, open("deal", n.doc.dealId) || open("banker", n.doc.bankerId)]).filter(([,o])=>o));
    const parts = [["deals","deal"],["bankers","banker"],["notes","note"],["history","history"]].map(([t,w])=>[t,w,Object.values(store["archived_"+t]).filter(x=>x.archive_id===e.id && !handTo.has(x))]);
    const clash = parts.flatMap(([t,w,rows])=>rows.filter(x=>store[t][x.id]).map(x=>w+" "+x.id));
    if(clash.length) return {error:pgErr("DD004", `${e.name} can't be restored: ${clash.length===1?"a record is":clash.length+" records are"} already in the tracker with the same id. Nothing was changed.`, clash.slice(0,20).join(", "))};
    const handed = {};
    for(const [n,o] of handTo){ n.archive_id = o.id; handed[o.id] = (handed[o.id]||0) + 1; }
    const kept = Object.keys(handed).sort().map(id=>({kind:store.archives[id].kind, count:handed[id], recordId:store.archives[id].record_id, archiveId:id}));
    for(const id of Object.keys(handed)){ const ns = Object.values(store.archived_notes).filter(x=>x.archive_id===id).map(x=>x.doc), k = n => n.kind==null ? "" : String(n.kind);
      Object.assign(store.archives[id].counts, {notes:ns.filter(n=>!["Question","Answer","Alert"].includes(k(n))).length, questions:ns.filter(n=>k(n)==="Question" && !("replyTo" in n)).length,
        qa:ns.filter(n=>["Question","Answer"].includes(k(n))).length, alerts:ns.filter(n=>k(n)==="Alert").length, allNotes:ns.length}); }
    if(e.kind==="deal"){ const c=decTrashClash(e.id); if(c) return {error:pgErr("DD004", "This deal can't be restored: a decision request with one of the same ids is already in the tracker. Nothing was changed.", c)}; }
    const at = pgNow(), strip = x => { const o=clone(x); delete o.archive_id; return o; };
    for(const [t,,rows] of parts.slice().sort((a,b)=>["history","bankers","deals","notes"].indexOf(a[0])-["history","bankers","deals","notes"].indexOf(b[0]))){
      for(const x of rows.sort((a,b)=>t==="history" ? a.id-b.id : 0)){ store[t][x.id] = strip(x); delete store["archived_"+t][x.id];
        if(t==="deals"||t==="bankers"){ hid++; store.history[hid] = {id:hid, tbl:t, record_id:x.id, op:"restore", changes:{"In the trash":{from:"yes", to:"no"}}, changed_at:at, changed_by:actor}; } } }
    let flags;
    if(e.kind==="deal"){ const d = store.deals[e.record_id], ids = d && Array.isArray(d.doc.bankerIds) ? d.doc.bankerIds : [];
      flags = {bankersInTrash:Object.values(store.archives).filter(a=>a.kind==="banker" && !a.restored_at && ids.includes(a.record_id)).sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0).map(a=>({name:a.name, bankerId:a.record_id, archiveId:a.id}))}; }
    else { const ds = (e.links && e.links.deals) || [];
      flags = {dealsInTrash:ds.map(id=>Object.values(store.archives).find(a=>a.kind==="deal" && a.record_id===id && !a.restored_at)).filter(Boolean).map(a=>({name:a.name, dealId:a.record_id, archiveId:a.id})),
        dealsUnlinked:ds.filter(id=>store.deals[id] && !Object.values(store.archives).some(a=>a.kind==="deal" && a.record_id===id && !a.restored_at) && !(Array.isArray(store.deals[id].doc.bankerIds) && store.deals[id].doc.bankerIds.includes(e.record_id)))}; }
    if(e.kind==="deal") decFromTrash(e.id);   // 0014: its decisions come back with it
    flags.notesKeptInTrash = kept;
    Object.assign(e, {restored_at:at, restored_by:actor, restore_note:flags});
    log.push({op:"restore", archive:e.id});
    parts.forEach(([t,,rows])=>{ if(t!=="history") rows.forEach(x=>M.change(t, "INSERT", x.id)); }); M.change("archives", "UPDATE", e.id);
    return {data:{status:"restored", archive_id:e.id, kind:e.kind, record_id:e.record_id, name:e.name, restored_at:at, restored_by:actor, counts:clone(e.counts), flags:clone(flags)}};
  }
  const RPC_ARGS = {archive_deal:["deal_id","expected_updated_at"], archive_banker:["banker_id","expected_updated_at"], restore_archive:["entry_id"]};
  function rpcRun(fn, args){
    args = args||{};
    if(fn === "snapshot_save") return snapRpc(args);   // section "snapshots"
    if(DEC_FNS[fn]) return decRpc(fn, args, ME);   // section "the decision queue"
    const want = RPC_ARGS[fn];
    if(!want || !trashOn()) return {data:null, error:pgErr("PGRST202", `Could not find the function public.${fn}(${Object.keys(args).join(", ")}) in the schema cache`, `Searched for the function public.${fn} with parameter${Object.keys(args).length===1?"":"s"} ${Object.keys(args).sort().join(", ")} or with a single unnamed json/jsonb parameter, but no matches were found in the schema cache.`), status:404};
    if(meRole()!=="corpdev") return {data:null, error:pgErr("42501", fn==="restore_archive" ? "Only Corp Dev logins can restore records from the trash." : "Only Corp Dev logins can move records to the trash."), status:403};
    M.rpcs.push({fn, args:clone(args)});
    if(M.onRpc){ const h=M.onRpc({fn, args:clone(args)}); if(h && h.error) return {data:null, error:h.error, status:400}; }
    const r = fn==="restore_archive" ? trashRestore(args.entry_id, ME) : trashArchive(fn==="archive_deal"?"deal":"banker", args[want[0]], args.expected_updated_at, ME, "trash");
    return r.error ? {data:null, error:r.error, status:400} : {data:r.data, error:null, status:200};
  }
  M.rpcs = [];

  /* ---- weekly pipeline snapshots (supabase/migrations/0013_snapshots.sql), as the database does it ----
     Off unless a test sets window.__snapshots = true (the other suites model a project where 0013 hasn't been run:
     the table answers PGRST205 and the function PGRST202). With it: any login with a profile reads every row (none
     without one); a direct insert, update or delete is refused (42501, no grant); rpc("snapshot_save",
     {snapshot_id, snapshot_doc}) is Corp Dev only (42501), checks the shape (DD010) and size (DD011) as the function
     does, and inserts only when the id is new: a repeat answers status "exists" with the stored row, unchanged.
     tests/db/mock_conformance.test.mjs runs the same calls against both. Hooks: __mock.onRpc as for the trash;
     __mock.otherSnapshot(id, doc) saves one as Corp Dev 1 (another page). */
  const snapOn = () => !!window.__snapshots;
  function snapTable(op){
    if(!snapOn()) return {data:null, error:pgErr("PGRST205", "Could not find the table 'public.snapshots' in the schema cache"), status:404};
    if(op !== "select") return {data:null, error:pgErr("42501", "permission denied for table snapshots"), status:403};
    if(!meRole()) return {data:[], error:null, status:200};
    return null;
  }
  const SNAP_ID = /^(wk-[0-9]{4}-[0-9]{2}-[0-9]{2}|bl-[a-z0-9]{8,40})$/;
  const SNAP_KEYS = ["v","kind","label","reportDate","tz","cutoff","capturedAt","capturedByName","currency","unit","rules","deals","totals"];
  const SNAP_DEAL_KEYS = ["id","name","stage","track","ev","deadReason","outcomeDate","stageSince","createdAt","lastActivityAt","decisions"];
  const isObj = x => !!x && typeof x==="object" && !Array.isArray(x);
  const tzDate = (ms, tz) => { const p={}; for(const x of new Intl.DateTimeFormat("en-US",{timeZone:tz, year:"numeric", month:"2-digit", day:"2-digit"}).formatToParts(new Date(ms))) p[x.type]=x.value; return `${p.year}-${p.month}-${p.day}`; };
  function snapCheck(id, d){
    const bad = m => ({error:pgErr("DD010", m)});
    if(typeof id!=="string" || !SNAP_ID.test(id)) return bad("That snapshot id isn't one the page makes.");
    if(!isObj(d)) return bad("A snapshot must be a JSON object.");
    if(JSON.stringify(d).length > 1000000) return {error:pgErr("DD011", "This snapshot is too big to save (over 1,000,000 bytes).")};
    const extra = Object.keys(d).filter(k=>!SNAP_KEYS.includes(k)).sort();
    if(extra.length) return bad("A snapshot can't hold " + extra.join(", ") + ".");
    const kind = d.kind;
    if(d.v!==1 || !["weekly","manual"].includes(kind) || (kind==="weekly")!==id.startsWith("wk-") || typeof d.tz!=="string" || typeof d.capturedAt!=="string" || typeof d.reportDate!=="string"
       || d.currency!=="USD" || d.unit!=="$M" || !isObj(d.rules) || !isObj(d.totals) || !Array.isArray(d.deals))
      return bad("This snapshot is missing something it needs (version, kind, time zone, dates, currency, rules, deals or totals).");
    if(d.deals.length > 5000) return {error:pgErr("DD011", "This snapshot has more than 5,000 deals.")};
    if(d.deals.some(e=>!isObj(e) || typeof e.id!=="string" || ("ev" in e && e.ev!==null && typeof e.ev!=="number") || Object.keys(e).some(k=>!SNAP_DEAL_KEYS.includes(k))))
      return bad("A deal in this snapshot isn't in the shape the page writes.");
    let captured, cutoff;
    try{ new Intl.DateTimeFormat("en-US",{timeZone:d.tz}); captured=Date.parse(d.capturedAt); cutoff=kind==="weekly" ? Date.parse(d.cutoff) : null; if(isNaN(captured) || (kind==="weekly" && isNaN(cutoff))) throw 0; }
    catch{ return bad("This snapshot's time zone or times can't be read."); }
    if(Math.abs(captured-Date.now()) > 86400000) return bad("This snapshot's capture time is more than a day from the database's clock. Check the computer's clock.");
    if(kind==="weekly"){ if(cutoff > Date.now()+60000 || captured < cutoff-60000 || id !== "wk-"+tzDate(cutoff, d.tz)) return bad("A weekly snapshot's id must be its cutoff's date, for a cutoff that has passed."); }
    else if(typeof d.label!=="string" || d.label.trim().length<1 || d.label.trim().length>80) return bad("A baseline needs a label of 1 to 80 characters.");
    return null;
  }
  function snapSaveAs(id, doc, by){
    const c = snapCheck(id, doc); if(c) return c;
    const T = store.snapshots;
    if(T[id]){ const r=T[id]; return {data:{status:"exists", id:r.id, doc:clone(r.doc), created_at:r.created_at, created_by:r.created_by}}; }
    T[id] = {id, doc:clone(doc), created_at:pgNow(), created_by:by};
    log.push({op:"snapshot", id});
    return {data:{status:"saved", id, created_at:T[id].created_at, created_by:by}};
  }
  function snapRpc(args){
    if(!snapOn()) return {data:null, error:pgErr("PGRST202", `Could not find the function public.snapshot_save(${Object.keys(args).join(", ")}) in the schema cache`, null, null), status:404};
    const ks = Object.keys(args).sort().join();
    if(ks !== "snapshot_doc,snapshot_id") return {data:null, error:pgErr("PGRST202", `Could not find the function public.snapshot_save(${Object.keys(args).join(", ")}) in the schema cache`), status:404};
    if(meRole()!=="corpdev") return {data:null, error:pgErr("42501", "Only Corp Dev logins can save snapshots."), status:403};
    M.rpcs.push({fn:"snapshot_save", args:clone(args)});
    if(M.onRpc){ const h=M.onRpc({fn:"snapshot_save", args:clone(args)}); if(h && h.error) return {data:null, error:h.error, status:400}; }
    const r = snapSaveAs(args.snapshot_id, args.snapshot_doc, ME);
    return r.error ? {data:null, error:r.error, status:400} : {data:r.data, error:null, status:200};
  }
  M.otherSnapshot = (id, doc) => snapSaveAs(id, doc, OTHER);
  /* ---- the decision queue (supabase/migrations/0014_decisions.sql), as the database does it ----
     rpc decision_request / decision_edit / decision_record / decision_reopen / decision_supersede / decision_withdraw
     (Corp Dev) and decision_respond (the CEO, refused unless window.__decisionsCeo = {respond:true, binding?}: the
     owner's switches) answer as PostgREST answers for the real functions (tests/db/postgrest_decisions.test.mjs
     compares them): {decisions, events}, or errors with the functions' codes and messages (DD010 changed since you
     opened it, with who and what; DD011 the status doesn't allow it; DD012 not in the tracker; 22023 a bad field;
     42501 the wrong login or the CEO's response switched off). Tables decisions and decision_events: read only, rows
     on deals in the tracker for a login with a profile; archived_* refused. A deal moved to the trash takes its
     decisions with it and Restore brings them back. window.__noDecisions: 0014 not run (functions PGRST202, tables
     PGRST205). Test hooks: __mock.decisionAs(login, fn, args) calls as "u2" (Corp Dev 1), "ceo" or another id. */
  const DEC_TABLES = ["decisions","decision_events","archived_decisions","archived_decision_events"];
  const DEC_FNS = {decision_request:["p_deal","p_fields"], decision_edit:["p_expected","p_fields","p_id"], decision_record:["p_expected","p_id","p_outcome"], decision_reopen:["p_expected","p_id","p_reason"],
    decision_supersede:["p_expected","p_fields","p_id","p_reason"], decision_withdraw:["p_expected","p_id","p_reason"], decision_respond:["p_comment","p_expected","p_id","p_outcome"]};
  const decOn = () => !window.__noDecisions;
  const roleOf = who => (store.profiles[who] && store.profiles[who].role) || null;
  const nameOfId = who => { const p=store.profiles[who]; return p ? (String(p.display_name||"").trim() || p.username || "") : ""; };
  function decTable(table, op){
    if(!decOn()) return {data:null, error:pgErr("PGRST205", `Could not find the table 'public.${table}' in the schema cache`), status:404};
    if(table.startsWith("archived_") || op!=="select") return {data:null, error:pgErr("42501", `permission denied for table ${table}`), status:403};
    return null;
  }
  const decVisible = table => r => { if(!meRole()) return false;
    const d = table==="decisions" ? r : store.decisions[r.decision_id]; return !!d && !!store.deals[d.deal_id]; };
  class DecErr { constructor(code, message, details=null){ this.e=pgErr(code, message, details); } }
  const bad = m => { throw new DecErr("22023", m); };
  const dHex = p => p + Array.from({length:32}, ()=>"0123456789abcdef"[Math.floor(Math.random()*16)]).join("");
  function dStr(p, k, max, label){ if(!p || !(k in p) || p[k]===undefined) return null; const v=p[k]; if(v===null) return "";
    if(typeof v!=="string") bad(`${label} must be text.`); const t=v.trim(); if([...t].length>max) bad(`${label} is ${[...t].length} characters; keep it to ${max}.`); return t; }
  function dDay(v, label){ if(v==null || v==="") return v; const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    const ok = m && (()=>{ const d=new Date(Date.UTC(+m[1], +m[2]-1, +m[3])); return d.toISOString().slice(0,10)===v; })(); if(!ok) bad(`${label} must be a real date (YYYY-MM-DD).`); return v; }
  function dFields(p, full){
    if(!isObj(p)) bad("Nothing was sent to save.");
    for(const k of Object.keys(p)) if(!["ask","recommendation","owner","deadline","material"].includes(k)) bad(`A decision request has no field "${k.slice(0,40)}".`);
    const o={}; let t=dStr(p,"ask",500,"The decision needed");
    if((full && !(t||"")) || (!full && t==="")) bad("Say what decision is needed.");
    if(t!=null) o.ask=t;
    t=dStr(p,"recommendation",2000,"The recommendation"); if(t!=null) o.recommendation=t;
    t=dStr(p,"owner",120,"The owner"); if(t!=null) o.owner=t;
    t=dDay(dStr(p,"deadline",10,"The deadline"),"The deadline"); if(t!=null) o.deadline=t;
    if("material" in p && p.material!==undefined){ let m=p.material; if(m===null) m={};
      if(!isObj(m)) bad("Supporting material must be text and links.");
      for(const k of Object.keys(m)) if(!["text","links"].includes(k)) bad(`Supporting material has no field "${k.slice(0,40)}".`);
      const text=dStr(m,"text",2000,"The supporting material")||"";
      if("links" in m && m.links!==null && !Array.isArray(m.links)) bad("Supporting links must be a list.");
      const links=[];
      if(Array.isArray(m.links)){ if(m.links.length>10) bad("Add at most 10 supporting links.");
        for(const l of m.links){ if(!isObj(l)) bad("Each supporting link needs an address.");
          for(const k of Object.keys(l)) if(!["label","url"].includes(k)) bad(`A supporting link has no field "${k.slice(0,40)}".`);
          const label=dStr(l,"label",120,"A link's label")||"", url=dStr(l,"url",500,"A link")||"";
          if(!/^https?:\/\/[^\s<>"']+$/i.test(url)) bad("A supporting link must be a web address starting https://.");
          links.push({label, url}); } }
      o.material={text, links}; }
    return full ? {ask:"", recommendation:"", owner:"", deadline:"", material:{text:"", links:[]}, ...o} : o;
  }
  function dWho(who, role){
    if(roleOf(who)!==role) throw new DecErr("42501", role==="corpdev" ? "Only Corp Dev logins can make or record decision requests." : "Only the CEO login can respond to a decision request here; Corp Dev records the decision.");
    return nameOfId(who);
  }
  const dState = (st, what) => st==="decided" ? `This request has been decided, so it can't be ${what}. Reopen it first.` : st==="withdrawn" ? `This request was withdrawn, so it can't be ${what}. Reopen it first.`
    : st==="superseded" ? `This request was replaced by a newer one, so it can't be ${what}. Use the newer one.` : `This request is still waiting for a decision, so it can't be ${what}.`;
  const dEvents = id => Object.values(store.decision_events).filter(e=>e.decision_id===id).sort((a,b)=>tsKey(a.created_at)<tsKey(b.created_at)?-1:tsKey(a.created_at)>tsKey(b.created_at)?1:a.id<b.id?-1:1);
  const initcap = s => String(s||"").replace(/\b(\w)(\w*)/g, (m,a,b)=>a.toUpperCase()+b.toLowerCase());
  function dLock(id, expected){
    const r=store.decisions[id];
    if(!r || !store.deals[r.deal_id]) throw new DecErr("DD012", !r ? "That decision request isn't in the tracker (its deal may be in the trash), so nothing was saved." : "This deal is no longer in the tracker, so nothing was saved.");
    if(expected==null || tsKey(r.updated_at)!==tsKey(expected)){
      const ev=dEvents(id), e=ev[ev.length-1]||{doc:{}};
      const what = e.kind==="decided" ? `recorded the decision (${initcap(e.doc.outcome)})` : e.kind==="response" ? `responded (${initcap(e.doc.outcome)})` : e.kind==="reopened" ? "reopened this request"
        : e.kind==="superseded" ? "replaced this request with a new one" : e.kind==="withdrawn" ? "withdrew this request" : e.kind==="requested" ? "made this request" : "changed this request";
      throw new DecErr("DD010", `${e.doc.byName||"Someone"} ${what} after you opened it, so nothing was saved.`, JSON.stringify({at:e.created_at||null, kind:e.kind||null, byName:e.doc.byName??null, outcome:e.doc.outcome??null, status:r.status, updated_at:r.updated_at}));
    }
    return r;
  }
  function dEvent(id, kind, doc, at, who){ const e={id:dHex("de"), doc:clone(doc), kind, created_at:at, created_by:who, decision_id:id, restored_from:null}; store.decision_events[e.id]=e; }
  const dAnswer = ids => ({decisions:Object.values(store.decisions).filter(x=>ids.includes(x.id)).sort((a,b)=>tsKey(a.created_at)<tsKey(b.created_at)?-1:1).map(clone), events:Object.values(store.decision_events).filter(e=>ids.includes(e.decision_id)).sort((a,b)=>tsKey(a.created_at)<tsKey(b.created_at)?-1:tsKey(a.created_at)>tsKey(b.created_at)?1:a.id<b.id?-1:1).map(clone)});
  function dSave(r, patch, at, who){ Object.assign(r, patch, {updated_at:at, updated_by:who}); }
  const dReason = (v, need, what) => { const t=String(v??"").trim(); if(need && !t) bad(`Say why it is being ${what}.`); if([...t].length>500) bad(`The reason is ${[...t].length} characters; keep it to 500.`); return t; };
  const DEC_RUN = {
    decision_request(a, who){ const n=dWho(who,"corpdev"), f=dFields(a.p_fields, true);
      if(!store.deals[a.p_deal]) throw new DecErr("DD012", "This deal is no longer in the tracker, so nothing was added.");
      const id=dHex("dc"), at=pgNow(), cn=String(store.deals[a.p_deal].doc.codename??"").slice(0,200); store.decisions[id]={id, doc:{...f, createdByName:n}, status:"open", deal_id:a.p_deal, created_at:at, created_by:who, updated_at:at, updated_by:who, restored_from:null};
      dEvent(id, "requested", {...f, byName:n, dealCodename:cn}, at, who); return dAnswer([id]); },
    decision_edit(a, who){ const n=dWho(who,"corpdev"), f=dFields(a.p_fields, false), r=dLock(a.p_id, a.p_expected);
      if(!["open","reopened"].includes(r.status)) throw new DecErr("DD011", dState(r.status, "changed"));
      const ch={}; for(const k of Object.keys(f)) if(JSON.stringify(r.doc[k])!==JSON.stringify(f[k])) ch[k]={from:r.doc[k]===undefined?null:clone(r.doc[k]), to:clone(f[k])};
      if(!Object.keys(ch).length) return dAnswer([r.id]);
      const at=pgNow(), was=r.doc.lastResponse, doc={...r.doc, ...f}; delete doc.lastResponse;   // a CEO response answered the earlier wording
      dSave(r, {doc}, at, who); dEvent(r.id, "edited", {changes:ch, byName:n, ...(was!==undefined?{clearedResponse:clone(was)}:{})}, at, who); return dAnswer([r.id]); },
    decision_record(a, who){ const n=dWho(who,"corpdev"), p=a.p_outcome;
      if(!isObj(p)) bad("Choose Approve, Decline or Discuss.");
      for(const k of Object.keys(p)) if(!["outcome","decisionMaker","decidedOn","rationale","nextAction"].includes(k)) bad(`A decision has no field "${k.slice(0,40)}".`);
      const oc=(dStr(p,"outcome",10,"The outcome")||"").toLowerCase(); if(!["approve","decline","discuss"].includes(oc)) bad("Choose Approve, Decline or Discuss.");
      const mk=dStr(p,"decisionMaker",120,"Who decided")||""; if(!/[\p{L}\p{N}]/u.test(mk)) bad(oc==="discuss" ? "Say who discussed it." : "Say who made the decision.");
      const ra=dStr(p,"rationale",2000,"The rationale")||""; if(!/[\p{L}\p{N}]/u.test(ra)) bad(oc==="discuss" ? "Say what was discussed." : "Say why it was decided.");
      let dn=dDay(dStr(p,"decidedOn",10,"The day decided"),"The day decided")||""; const today=new Date().toISOString().slice(0,10); if(!dn) dn=today;
      if(dn > new Date(Date.now()+86400000).toISOString().slice(0,10)) bad("The day decided can't be in the future.");
      const na=dStr(p,"nextAction",500,"The next action")||"";
      const r=dLock(a.p_id, a.p_expected); if(!["open","reopened"].includes(r.status)) throw new DecErr("DD011", dState(r.status, "decided again"));
      const at=pgNow();
      if(oc==="discuss"){ const o={discussedWith:mk, discussedOn:dn, note:ra, nextAction:na};   // Discuss isn't a decision: the request stays waiting
        dSave(r, {doc:{...r.doc, lastDiscussed:{...o, on:dn, at, byName:n}}}, at, who); dEvent(r.id, "discussed", {...o, byName:n}, at, who); return dAnswer([r.id]); }
      const o={outcome:oc, decisionMaker:mk, decidedOn:dn, rationale:ra, nextAction:na};
      dSave(r, {status:"decided", doc:{...r.doc, outcome:{...o, at, byName:n}}}, at, who); dEvent(r.id, "decided", {...o, byName:n}, at, who); return dAnswer([r.id]); },
    decision_reopen(a, who){ const n=dWho(who,"corpdev"), why=dReason(a.p_reason, true, "reopened"), r=dLock(a.p_id, a.p_expected);
      if(!["decided","withdrawn"].includes(r.status)) throw new DecErr("DD011", dState(r.status, "reopened"));
      const at=pgNow(), prev=r.doc.outcome===undefined?null:clone(r.doc.outcome), st=r.status, doc={...r.doc}; delete doc.outcome; delete doc.lastResponse;
      dSave(r, {status:"reopened", doc}, at, who); dEvent(r.id, "reopened", {reason:why, previousStatus:st, previousOutcome:prev, byName:n}, at, who); return dAnswer([r.id]); },
    decision_supersede(a, who){ const n=dWho(who,"corpdev"), f=dFields(a.p_fields, true), why=dReason(a.p_reason, false), r=dLock(a.p_id, a.p_expected);
      if(!["open","reopened","decided"].includes(r.status)) throw new DecErr("DD011", dState(r.status, "replaced"));
      const id=dHex("dc"), at=pgNow(); dSave(r, {status:"superseded", doc:{...r.doc, supersededBy:id}}, at, who); dEvent(r.id, "superseded", {by:id, reason:why, byName:n}, at, who);
      store.decisions[id]={id, doc:{...f, supersedes:r.id, createdByName:n}, status:"open", deal_id:r.deal_id, created_at:at, created_by:who, updated_at:at, updated_by:who, restored_from:null};
      dEvent(id, "requested", {...f, supersedes:r.id, reason:why, byName:n, dealCodename:String((store.deals[r.deal_id]||{doc:{}}).doc.codename??"").slice(0,200)}, at, who); return dAnswer([r.id, id]); },
    decision_withdraw(a, who){ const n=dWho(who,"corpdev"), why=dReason(a.p_reason, true, "withdrawn"), r=dLock(a.p_id, a.p_expected);
      if(!["open","reopened"].includes(r.status)) throw new DecErr("DD011", dState(r.status, "withdrawn"));
      const at=pgNow(); dSave(r, {status:"withdrawn"}, at, who); dEvent(r.id, "withdrawn", {reason:why, byName:n}, at, who); return dAnswer([r.id]); },
    decision_respond(a, who){ const n=dWho(who,"ceo"), sw=window.__decisionsCeo||{};
      if(!sw.respond) throw new DecErr("42501", "Responding in the tracker is switched off until the owner decides who may approve and whether a response is binding. Nothing was saved.");
      const oc=String(a.p_outcome??"").trim().toLowerCase(), cm=String(a.p_comment??"").trim();
      if(!["approve","decline","discuss"].includes(oc)) bad("Choose Approve, Decline or Discuss.");
      if([...cm].length>2000) bad(`The comment is ${[...cm].length} characters; keep it to 2000.`);
      const r=dLock(a.p_id, a.p_expected); if(!["open","reopened"].includes(r.status)) throw new DecErr("DD011", dState(r.status, "responded to"));
      const at=pgNow(), resp={outcome:oc, comment:cm, byName:n, answered:{ask:r.doc.ask??null, recommendation:r.doc.recommendation??null, deadline:r.doc.deadline??null}};
      if(sw.binding && oc!=="discuss"){ const o={outcome:oc, decisionMaker:n, decidedOn:new Date().toISOString().slice(0,10), rationale:cm, nextAction:"", via:"ceo-response"};
        dSave(r, {status:"decided", doc:{...r.doc, lastResponse:{...resp, at}, outcome:{...o, at, byName:n}}}, at, who); dEvent(r.id, "response", resp, at, who); dEvent(r.id, "decided", {...o, byName:n}, pgNow(), who); }
      else { dSave(r, {doc:{...r.doc, lastResponse:{...resp, at}}}, at, who); dEvent(r.id, "response", resp, at, who); }
      return dAnswer([r.id]); }
  };
  function decRpc(fn, args, who){
    const want=DEC_FNS[fn], keys=Object.keys(args).sort();
    if(!decOn() || JSON.stringify(keys)!==JSON.stringify(want)) return {data:null, error:pgErr("PGRST202", `Could not find the function public.${fn}(${keys.join(", ")}) in the schema cache`, `Searched for the function public.${fn} with parameter${keys.length===1?"":"s"} ${keys.join(", ")} or with a single unnamed json/jsonb parameter, but no matches were found in the schema cache.`), status:404};
    M.rpcs.push({fn, args:clone(args)});
    if(M.onRpc){ const h=M.onRpc({fn, args:clone(args)}); if(h && h.error) return {data:null, error:h.error, status:400}; }
    try{ const data=DEC_RUN[fn](clone(args), who); log.push({op:"rpc", fn}); return {data:clone(data), error:null, status:200}; }
    catch(e){ if(e instanceof DecErr) return {data:null, error:e.e, status:e.e.code==="42501"?403:400}; throw e; }
  }
  M.decisionAs = (who, fn, args) => decRpc(fn, args||{}, who==="ceo" ? Object.keys(store.profiles).find(k=>store.profiles[k].role==="ceo") : who);
  function decToTrash(dealId, aid){
    for(const d of Object.values(store.decisions).filter(x=>x.deal_id===dealId)){
      for(const e of Object.values(store.decision_events).filter(x=>x.decision_id===d.id)){ store.archived_decision_events[e.id]={...clone(e), archive_id:aid}; delete store.decision_events[e.id]; }
      store.archived_decisions[d.id]={...clone(d), archive_id:aid}; delete store.decisions[d.id]; }
    const n=Object.values(store.archived_decisions).filter(x=>x.archive_id===aid && x.deal_id===dealId).length;
    if(n && store.archives[aid]) store.archives[aid].counts={...store.archives[aid].counts, decisions:n};   // the trash entry counts them
  }
  function decTrashClash(aid){ const c=[...Object.values(store.archived_decisions).filter(a=>a.archive_id===aid && store.decisions[a.id]).map(a=>"decision "+a.id),
    ...Object.values(store.archived_decision_events).filter(a=>a.archive_id===aid && store.decision_events[a.id]).map(a=>"decision event "+a.id)]; return c.length ? c.slice(0,20).join(", ") : null; }
  function decFromTrash(aid){ const strip=x=>{ const o=clone(x); delete o.archive_id; return o; };
    for(const a of Object.values(store.archived_decisions).filter(x=>x.archive_id===aid)){ store.decisions[a.id]=strip(a); delete store.archived_decisions[a.id]; }
    for(const a of Object.values(store.archived_decision_events).filter(x=>x.archive_id===aid)){ store.decision_events[a.id]=strip(a); delete store.archived_decision_events[a.id]; } }
  M.otherArchive = (kind, id) => { const r=trashArchive(kind, id, (store[kind==="deal"?"deals":"bankers"][id]||{}).updated_at, OTHER, "trash"); return r.data ? r.data.archive_id : null; };
  M.otherRestore = entry => trashRestore(entry, OTHER).data;

  // [table, id, doc, group]: rows seeded with the same group name share one updated_at (a bulk import)
  const groups = {};
  (window.__seed||[]).forEach(([t,id,doc,g])=>M.seed(t,id,doc, g ? (groups[g]=groups[g]||stamp()) : undefined));
  const client = {
    from: query,
    // supabase-js's rpc(): POST /rest/v1/rpc/<fn>, answered {data, error, status} (section "the trash" above)
    rpc(fn, args){ const go = () => rpcRun(fn, args);
      return {then(res, rej){ return (tokenFn ? Promise.resolve().then(async()=>{ const token=await tokenFn(); M.tokens.push({what:"rpc:"+fn, token}); return M.rejectTokens.includes(token) ? {data:null, error:{code:"PGRST301", message:"JWT expired"}, status:401} : go(); }) : Promise.resolve().then(go)).then(res, rej); }}; },
    auth: {
      async getSession(){ return {data:{session: M.signedOut ? null : {user:{id:ME}, access_token:"t"}}}; },
      async signInWithPassword(){ return {data:{session:{user:{id:ME}}}, error:null}; },
      async signOut(){ M.signedOut = true; return {error:null}; },
      onAuthStateChange(cb){ M.authCbs=(M.authCbs||[]).concat(cb); return {data:{subscription:{unsubscribe(){}}}}; },   // __mock.authEvent("SIGNED_OUT") calls them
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
