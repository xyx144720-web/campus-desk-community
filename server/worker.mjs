// Single-owner Community self-hosting: Basic login plus scoped native-client ingest.

const LIMIT = 1_900_000;
const MAX_REV = Number.MAX_SAFE_INTEGER;
const encoder = new TextEncoder();
const BASE = {
  "Cache-Control": "private, no-store, no-transform",
  "CDN-Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Frame-Options": "DENY",
  "Content-Security-Policy": "frame-ancestors 'none'; base-uri 'none'; object-src 'none'; connect-src 'self'; form-action 'self'"
};
const API = { "X-Campus-Sync": "etag-v1" };
const json = (status, value, headers = {}) => new Response(JSON.stringify(value), {
  status, headers: { ...BASE, ...headers, "Content-Type": "application/json; charset=utf-8" }
});
const fail = (status, error) => json(status, { error });
const apiFail = (status, error) => json(status, { error }, API);
const tag = n => '"r' + n + '"';

function validOrigin(origin) {
  try { const u=new URL(origin); return u.protocol==="https:" && u.origin===origin && !u.username && !u.password; } catch { return false; }
}
function config(env) {
  const origin = env.APP_ORIGIN, key = env.CAMPUS_LOGIN_KEY;
  if (!env.DB?.prepare || !env.ASSETS?.fetch ||
      !validOrigin(origin) ||
      typeof key !== "string" || key.length < 32 || key.length > 512) return null;
  return {origin,key};
}
const authenticationRequired = () => json(401, {error:"authentication_required"},
  {"WWW-Authenticate":'Basic realm="Campus Desk", charset="UTF-8"'});
async function authenticate(req, cfg) {
  const h = req.headers.get("Authorization") || "";
  const m = /^Basic ([a-zA-Z0-9+/=]{1,1024})$/i.exec(h);
  if (!m) return false;
  let actual;
  try { actual = Uint8Array.from(atob(m[1]), c=>c.charCodeAt(0)); }
  catch { return false; }
  const [a,b] = await Promise.all([
    crypto.subtle.digest("SHA-256",actual),
    crypto.subtle.digest("SHA-256",encoder.encode("campus:"+cfg.key))
  ]);
  const x=new Uint8Array(a), y=new Uint8Array(b);
  let diff=0; for(let i=0;i<x.length;i++) diff|=x[i]^y[i];
  return diff===0;
}

function validState(s) {
  const record = v => v !== null && typeof v === "object" && !Array.isArray(v);
  if (!record(s) || !record(s.settings) || !Array.isArray(s.settings.periods) ||
      !s.settings.periods.length || !s.settings.periods.every(record)) return false;
  for (const list of ["courses","todos","resources","goals","habits"]) {
    if (!Array.isArray(s[list])) return false;
    const seen = new Set();
    for (const item of s[list]) {
      if (!record(item) || typeof item.id !== "string" || !item.id.trim() ||
          item.id.length > 256 || /[<>"'&\u0000-\u001f]/.test(item.id) || seen.has(item.id)) return false;
      seen.add(item.id);
    }
  }
  return true;
}

async function readState(req) {
  const type = req.headers.get("Content-Type") || "";
  if (!/^application\/json(?:\s*;\s*charset\s*=\s*"?utf-8"?)?\s*$/i.test(type) ||
      (req.headers.get("Content-Encoding") || "identity").toLowerCase() !== "identity")
    return apiFail(415,"json_required");
  const declared = req.headers.get("Content-Length");
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared)>LIMIT))
    return apiFail(413,"too_large");
  if (!req.body) return apiFail(400,"missing_body");
  const reader = req.body.getReader(), decoder = new TextDecoder("utf-8", {fatal:true});
  let bytes = 0, raw = "";
  try {
    for (;;) {
      const {value, done} = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > LIMIT) {
        await reader.cancel().catch(() => {});
        return apiFail(413,"too_large");
      }
      raw += decoder.decode(value, {stream:true});
    }
    raw += decoder.decode();
    const state = JSON.parse(raw, (name, value) => {
      if (["__proto__", "prototype", "constructor"].includes(name)) throw new Error();
      return value;
    });
    if (!validState(state)) return apiFail(422,"invalid_state");
    return raw;
  } catch { return apiFail(400,"invalid_json"); }
  finally { reader.releaseLock(); }
}

async function state(req, db, cfg) {
  if (req.method === "GET") {
    const row = await db.prepare("SELECT owner_hash, revision, payload FROM campus_state WHERE singleton=1").first();
    if (!row) return apiFail(404,"empty");
    if (typeof row.owner_hash !== "string" || !/^[0-9a-f]{64}$/i.test(row.owner_hash)) return apiFail(503,"invalid_record");
    if (!Number.isSafeInteger(row.revision) || row.revision < 1 || !row.payload)
      return apiFail(503,"invalid_record");
    return new Response(row.payload, {headers:{
      ...BASE, ...API, ETag:tag(row.revision), "Content-Type":"application/json; charset=utf-8"
    }});
  }
  if (req.method !== "PUT")
    return json(405,{error:"method_not_allowed"},{...API,Allow:"GET, PUT"});
  if (req.headers.get("Origin") !== cfg.origin) return fail(403,"origin_required");
  const match = req.headers.get("If-Match"), init = req.headers.get("If-None-Match");
  if (match === null && init === null) return apiFail(428,"precondition_required");
  const create = init === "*" && match === null;
  const m = match && /^"r([1-9][0-9]{0,15})"$/.exec(match);
  if (!create && (init !== null || !m || !Number.isSafeInteger(Number(m[1])) || Number(m[1]) >= MAX_REV))
    return apiFail(400,"invalid_precondition");
  const raw = await readState(req);
  if (raw instanceof Response) return raw;
  const before = create ? 0 : Number(m[1]);
  // Fresh initialization is allowed exactly once with If-None-Match: *.
  // Owner marker is not the login password and cannot be used as a credential.
  const marker=()=>Array.from(crypto.getRandomValues(new Uint8Array(32))).map(x=>x.toString(16).padStart(2,"0")).join("");
  if(create) {
    const result=await db.prepare("INSERT OR IGNORE INTO campus_state(singleton,owner_hash,revision,payload,saved_at) VALUES(1,?1,1,?2,?3)")
      .bind(marker(),raw,Date.now()).run();
    if(!result.success || !Number.isInteger(result.meta?.changes))return apiFail(503,"storage_error");
    if(result.meta.changes!==1)return apiFail(412,"revision_conflict");
    return json(201,{ok:true,revision:1},{...API,ETag:tag(1)});
  }
  const result=await db.prepare("UPDATE campus_state SET revision=revision+1,payload=?1,saved_at=?2 WHERE singleton=1 AND revision=?3")
    .bind(raw,Date.now(),before).run();
  if(!result.success || !Number.isInteger(result.meta?.changes))return apiFail(503,"storage_error");
  if(result.meta.changes!==1)return apiFail(412,"revision_conflict");
  return json(200,{ok:true,revision:before+1},{...API,ETag:tag(before+1)});
}

// Notification companion, single owner. No raw messages are accepted,
// persisted, logged, echoed, or forwarded. The ingress token can only submit
// a fixed taxonomy of reminders, never read or mutate campus_state.
const NOTIFY_DAY = 86400000;
const NOTIFY_LIMIT = 1000;
const NOTIFY_HEADER = "X-Campus-Notifications";
const NOTIFY_CATEGORIES = Object.freeze({
  delivery:new Set(["cainiao","sf","jd","yto","zto","sto","yunda","ems","general"]),
  course:new Set(["schedule_change","assignment","exam","classroom","general"]),
  fee:new Set(["tuition","water","electricity","dorm","campus_card","general"])
});
const notificationPaths = new Set(["/api/notification-inbox","/api/notification-pairing","/api/notification-dismiss"]);
const uuidOK = s => typeof s==="string" && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(s);
const tokenOK = s => typeof s==="string" && /^[0-9a-f]{64}$/.test(s);
const exactKeys = (obj,required,optional=[]) => !!obj && typeof obj==="object" && !Array.isArray(obj) &&
  required.every(k=>Object.hasOwn(obj,k)) && Object.keys(obj).every(k=>required.includes(k)||optional.includes(k));
const hashHex = async text => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",encoder.encode(text))),b=>b.toString(16).padStart(2,"0")).join("");
function dateOK(value) {
  if(value===null) return true;
  if(typeof value!=="string" || !/^20\d{2}-\d{2}-\d{2}$/.test(value)) return false;
  const d=new Date(value+"T00:00:00Z");
  return Number.isFinite(d.valueOf()) && d.toISOString().slice(0,10)===value;
}
async function notificationJson(req) {
  if(!/^application\/json(?:\s*;\s*charset\s*=\s*"?utf-8"?)?\s*$/i.test(req.headers.get("Content-Type")||"") ||
    (req.headers.get("Content-Encoding")||"identity").toLowerCase()!=="identity") return fail(415,"json_required");
  const size=req.headers.get("Content-Length");
  if(size!==null&&(!/^\d+$/.test(size)||Number(size)>8192))return fail(413,"too_large");
  if(!req.body)return fail(400,"missing_body");
  const reader=req.body.getReader(), decoder=new TextDecoder("utf-8",{fatal:true});
  let bytes=0, raw="";
  try {
    for(;;){
      const {value,done}=await reader.read();
      if(done)break;
      bytes+=value.byteLength;
      if(bytes>8192){await reader.cancel().catch(()=>{});return fail(413,"too_large");}
      raw+=decoder.decode(value,{stream:true});
    }
    return JSON.parse(raw+decoder.decode(),(name,value)=>{
      if(["__proto__","prototype","constructor"].includes(name))throw Error();
      return value;
    });
  }catch{return fail(400,"invalid_json");}
  finally{reader.releaseLock();}
}
function notifyEvent(item, now) {
  if(!exactKeys(item,["id","category","receivedAt","dueDate"],["detail"]) ||
    !uuidOK(item.id) || !Object.hasOwn(NOTIFY_CATEGORIES,item.category) ||
    !Number.isSafeInteger(item.receivedAt) || item.receivedAt < now-30*NOTIFY_DAY ||
    item.receivedAt > now+300000 || !dateOK(item.dueDate))return null;
  const detail=Object.hasOwn(item,"detail")?item.detail:"general";
  if(!NOTIFY_CATEGORIES[item.category].has(detail))return null;
  return {...item,detail};
}
async function pairingRow(db) {
  return db.prepare("SELECT created_at,expires_at FROM campus_notification_pairing WHERE singleton=1").first();
}
const closePairing = db=>db.prepare("DELETE FROM campus_notification_pairing WHERE singleton=1").run();
const pruneNotifications=(db,now)=>db.prepare("DELETE FROM campus_notification_events WHERE received_at < ?").bind(now-30*NOTIFY_DAY);
function verifyChanges(result,allowed) {
  if(!result?.success||!Number.isInteger(result.meta?.changes)||!allowed.includes(result.meta.changes))throw Error("storage_error");
}
async function notificationIngress(req,env,cfg) {
  if(req.method!=="POST")return json(405,{error:"method_not_allowed"},{Allow:"POST"});
  if(req.headers.get("Origin")!==null || req.headers.has("Sec-Fetch-Site"))
    return fail(403,"origin_denied"); // token is a native-client credential only.
  const token=/^Bearer ([0-9a-f]{64})$/.exec(req.headers.get("Authorization")||"")?.[1];
  if(!tokenOK(token))return fail(401,"invalid_pairing");
  const db=env.DB, now=Date.now(), hash=await hashHex(token);
  if(!await db.prepare("SELECT 1 AS ok FROM campus_notification_pairing WHERE singleton=1 AND token_hash=? AND expires_at>?").bind(hash,now).first())
    return fail(401,"invalid_pairing");
  const input=await notificationJson(req);
  if(input instanceof Response)return input;
  if(!exactKeys(input,["events"]) || !Array.isArray(input.events)||input.events.length<1||input.events.length>20)
    return fail(422,"invalid_events");
  const events=input.events.map(e=>notifyEvent(e,now));
  if(events.some(e=>!e)||new Set(events.map(e=>e.id)).size!==events.length)return fail(422,"invalid_events");
  // Bound valid authenticated submissions to 30 per UTC minute. A token
  // rotation resets the counter and invalidates old clients immediately.
  const minute=Math.floor(now/60000);
  const quota=await db.prepare("UPDATE campus_notification_pairing SET minute_count=CASE WHEN minute_window=? THEN minute_count+1 ELSE 1 END,minute_window=? WHERE singleton=1 AND token_hash=? AND expires_at>? AND (minute_window<>? OR minute_count<30)").bind(minute,minute,hash,now,minute).run();
  if(!quota.success)return fail(503,"temporarily_unavailable");
  if(quota.meta?.changes!==1)return fail(429,"retry_later");
  // D1 batch is atomic. Each insert checks the same credential again so
  // revocation between the initial read and insertion wins; size is bounded.
  const statements=[pruneNotifications(db,now)];
  for(const e of events)statements.push(db.prepare(
    "INSERT OR IGNORE INTO campus_notification_events(id,category,detail,received_at,due_date) "+
    "SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM campus_notification_pairing WHERE singleton=1 AND token_hash=? AND expires_at>?) "+
    "AND (SELECT COUNT(*) FROM campus_notification_events) < ?"
  ).bind(e.id,e.category,e.detail,e.receivedAt,e.dueDate,hash,now,NOTIFY_LIMIT));
  for(const e of events)statements.push(db.prepare("SELECT category,detail,received_at,due_date FROM campus_notification_events WHERE id=?").bind(e.id));
  const result=await db.batch(statements);
  if(result.some(r=>!r.success))return fail(503,"temporarily_unavailable");
  let accepted=0;
  for(const [i,e] of events.entries()){
    const row=result[1+events.length+i].results?.[0];
    if(row && row.category===e.category && row.detail===e.detail && row.received_at===e.receivedAt && row.due_date===e.dueDate)accepted++;
  }
  // No partial success acknowledgement: app retries safely by immutable UUID.
  if(accepted!==events.length)return fail(429,"retry_later");
  return json(200,{accepted});
}
async function manageNotifications(req,env,cfg,path){
  const db=env.DB, now=Date.now();
  if(req.headers.get(NOTIFY_HEADER)!=="1")return fail(403,"request_header_required");
  if(req.method!=="GET" && req.headers.get("Origin")!==cfg.origin)return fail(403,"origin_required");
  if(path==="/api/notification-pairing"){
    if(req.method==="GET"){
      const r=await pairingRow(db);
      return json(200,{paired:!!r&&r.expires_at>now,expiresAt:r&&r.expires_at>now?r.expires_at:null});
    }
    if(req.method==="POST"){
      const bytes=crypto.getRandomValues(new Uint8Array(32));
      const token=Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
      const hash=await hashHex(token),expiresAt=now+30*NOTIFY_DAY;
      verifyChanges(await db.prepare("INSERT INTO campus_notification_pairing(singleton,token_hash,created_at,expires_at) VALUES(1,?,?,?) ON CONFLICT(singleton) DO UPDATE SET token_hash=excluded.token_hash,created_at=excluded.created_at,expires_at=excluded.expires_at,minute_window=0,minute_count=0").bind(hash,now,expiresAt).run(),[1]);
      return json(200,{token,expiresAt});
    }
    if(req.method==="DELETE"){
      verifyChanges(await closePairing(db),[0,1]);return json(200,{revoked:true});
    }
    return json(405,{error:"method_not_allowed"},{Allow:"GET, POST, DELETE"});
  }
  if(path==="/api/notification-inbox"){
    if(req.method!=="GET")return json(405,{error:"method_not_allowed"},{Allow:"GET"});
    const r=await db.prepare("SELECT id,category,detail,received_at AS receivedAt,due_date AS dueDate FROM campus_notification_events WHERE dismissed=0 AND received_at>=? ORDER BY received_at DESC,id LIMIT 500").bind(now-30*NOTIFY_DAY).all();
    if(!r.success)return fail(503,"temporarily_unavailable");
    return json(200,{events:r.results||[]});
  }
  if(path==="/api/notification-dismiss"){
    if(req.method!=="POST")return json(405,{error:"method_not_allowed"},{Allow:"POST"});
    const item=await notificationJson(req);
    if(item instanceof Response)return item;
    if(!exactKeys(item,["id"])||!uuidOK(item.id))return fail(422,"invalid_event");
    verifyChanges(await db.prepare("UPDATE campus_notification_events SET dismissed=1 WHERE id=? AND dismissed=0").bind(item.id).run(),[0,1]);
    return json(200,{dismissed:true});
  }
  return fail(404,"not_found");
}

const STATIC = new Set(["/","/index.html","/manifest.json","/sw.js","/icon-180.png","/icon-192.png","/icon-512.png","/favicon.ico"]);
export default {
  async fetch(req, env) {
    const cfg = config(env);
    if (!cfg) return fail(503,"not_configured");
    const url = new URL(req.url);
    if (url.origin !== cfg.origin) return fail(403,"wrong_host");
    const origin = req.headers.get("Origin"), site = req.headers.get("Sec-Fetch-Site");
    if ((url.pathname === "/api/state" || notificationPaths.has(url.pathname)) && ((origin !== null && origin !== cfg.origin) ||
        (site !== null && site !== "same-origin" && site !== "none")))
      return fail(403,"origin_denied");
    if (url.pathname === "/api/notification-ingest") {
      try { return await notificationIngress(req,env,cfg); }
      catch { return fail(503,"temporarily_unavailable"); }
    }
    let authenticated;
    try { authenticated = await authenticate(req,cfg); }
    catch { return authenticationRequired(); }
    if (!authenticated) return authenticationRequired();
    try {
      if (url.pathname === "/api/state") return await state(req,env.DB,cfg);
      if (notificationPaths.has(url.pathname)) return await manageNotifications(req,env,cfg,url.pathname);
      if (!STATIC.has(url.pathname)) return fail(404,"not_found");
      if (!["GET","HEAD"].includes(req.method)) return json(405,{error:"method_not_allowed"},{Allow:"GET, HEAD"});
      // Pass no authentication header or session cookies into the static asset lookup.
      const asset = await env.ASSETS.fetch(new Request(req.url,{method:req.method,redirect:"manual"}));
      const headers = new Headers(asset.headers);
      for (const [key,value] of Object.entries(BASE)) headers.set(key,value);
      for (const name of ["Access-Control-Allow-Origin","Access-Control-Allow-Credentials","Set-Cookie"]) headers.delete(name);
      return new Response(asset.body,{status:asset.status,headers});
    } catch { return fail(503,"temporarily_unavailable"); }
  }
};
