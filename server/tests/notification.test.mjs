import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../worker.mjs';
const db = new DatabaseSync(':memory:');
db.exec("CREATE TABLE campus_state (singleton INTEGER PRIMARY KEY, owner_hash TEXT, revision INTEGER, payload TEXT, saved_at INTEGER) STRICT;");
const state={settings:{periods:[{name:"test"}]},courses:[],todos:[],resources:[],goals:[],habits:[]};
db.prepare("INSERT INTO campus_state VALUES(1,?,?,?,?)").run("a".repeat(64),42,JSON.stringify(state),1);
const initial=db.prepare("SELECT * FROM campus_state").get();
const stmt=(sql,args=[])=>{
  const execute=(all=false)=>{
    const st=db.prepare(sql);
    if(all||/^SELECT\b/i.test(sql))return {success:true,results:st.all(...args),meta:{changes:0}};
    return {success:true,meta:{changes:Number(st.run(...args).changes)}};
  };
  return {bind:(...next)=>stmt(sql,next),first:async()=>execute(true).results[0]||null,run:async()=>execute(),all:async()=>execute(true),execute};
};
const DB={prepare:sql=>stmt(sql),batch:async statements=>{
  db.exec("BEGIN");
  try{const results=statements.map(s=>s.execute()); db.exec("COMMIT");return results;}
  catch(e){db.exec("ROLLBACK");throw e;}
}};
const origin="https://campus.example.invalid", secret="only-fake-demo-test-secret-123456789000";
const basic="Basic "+btoa("campus:"+secret);
const env={DB,APP_ORIGIN:origin,CAMPUS_LOGIN_KEY:secret,ASSETS:{fetch:async()=>new Response("fixture")}};
const call=(route,{method="GET",headers={},body,host=origin}={})=>worker.fetch(new Request(host+route,{method,headers,body}),env);
const owner=(route,method="GET",body)=>call("/api/notification-"+route,{method,headers:{Authorization:basic,"X-Campus-Notifications":"1",Origin:origin,"Content-Type":"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)})});
const data=(event)=>JSON.stringify({events:[event]});
let token;const ingest=(body,headers={},host=origin)=>call("/api/notification-ingest",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json",...headers},body,host});
const event={id:"11111111-2222-4333-8444-555555555555",category:"delivery",detail:"cainiao",receivedAt:Date.now(),dueDate:"2030-01-01"};
// Missing migration fails closed independently of campus state.
assert.equal((await owner("pairing")).status,503);
assert.equal((await call("/api/state",{headers:{Authorization:basic}})).status,200);
db.exec(readFileSync(new URL("../migrations/002_notification_inbox.sql",import.meta.url),"utf8"));
db.exec(readFileSync(new URL("../migrations/002_notification_inbox.sql",import.meta.url),"utf8")); // idempotent
for(const path of ["inbox","pairing","dismiss"])assert.equal((await call("/api/notification-"+path)).status,401);
assert.equal((await call("/api/notification-pairing",{method:"POST",headers:{Authorization:basic,Origin:"https://bad.invalid","X-Campus-Notifications":"1"}})).status,403);
assert.equal((await call("/api/notification-pairing",{method:"POST",headers:{Authorization:basic,Origin:origin}})).status,403);
assert.equal((await call("/api/notification-pairing",{method:"POST",headers:{Authorization:basic,"X-Campus-Notifications":"1"}})).status,403);
assert.deepEqual(await (await owner("pairing")).json(),{paired:false,expiresAt:null});
let res=await owner("pairing","POST");assert.equal(res.status,200);assert.match(res.headers.get("Cache-Control"),/no-store/);
({token}=await res.json());assert.match(token,/^[0-9a-f]{64}$/);assert.notEqual(db.prepare("SELECT token_hash FROM campus_notification_pairing").get().token_hash,token);
assert.equal((await owner("pairing")).status,200);assert.equal(Object.hasOwn(await (await owner("pairing")).json(),"token"),false);
for(const path of ["/","/sw.js","/api/state","/api/notification-inbox","/api/notification-pairing"])assert.equal((await call(path,{headers:{Authorization:"Bearer "+token,"X-Campus-Notifications":"1"}})).status,401);
assert.equal((await ingest(data(event),{Authorization:basic})).status,401);
assert.equal((await ingest(data(event),{Origin:origin})).status,403);
assert.equal((await ingest(data(event),{"Sec-Fetch-Site":"cross-site"})).status,403);
assert.equal((await ingest(data(event),{},"https://preview.invalid")).status,403);
for(const e of [{...event,text:"private"},{...event,title:"private"},{...event,otp:"123456"},{...event,detail:"untrusted"},{...event,category:"otp"},{...event,dueDate:"2030-02-30"},{...event,receivedAt:Date.now()+900000},{...event,receivedAt:Date.now()-31*86400000},{...event,id:"not-uuid"}])assert.equal((await ingest(data(e))).status,422);
assert.equal((await ingest(JSON.stringify({events:[event],raw:"private"}))).status,422);
assert.equal((await ingest("x".repeat(9000))).status,413);
assert.equal((await ingest(data(event),{"Content-Type":"text/plain"})).status,415);
assert.deepEqual(await (await ingest(data(event))).json(),{accepted:1});
assert.deepEqual(await (await ingest(data(event))).json(),{accepted:1});
assert.equal((await ingest(data({...event,detail:"sf"}))).status,429);
assert.equal(db.prepare("SELECT COUNT(*) n FROM campus_notification_events").get().n,1);
const second={id:"22222222-3333-4444-8555-666666666666",category:"course",receivedAt:Date.now(),dueDate:null};
assert.deepEqual(await (await ingest(data(second))).json(),{accepted:1});
let inbox=await (await owner("inbox")).json();assert.equal(inbox.events.length,2);assert.equal(inbox.events.find(x=>x.id===second.id).detail,"general");
assert.equal((await owner("dismiss","POST",{id:event.id})).status,200);
assert.deepEqual(await (await ingest(data(event))).json(),{accepted:1});
assert.equal((await (await owner("inbox")).json()).events.length,1);
// Deterministically exercise the per-minute guard; reset after testing.
db.prepare("UPDATE campus_notification_pairing SET minute_window=?,minute_count=30").run(Math.floor(Date.now()/60000));
assert.equal((await ingest(data(event))).status,429);
db.prepare("UPDATE campus_notification_pairing SET minute_window=0,minute_count=30").run();
assert.deepEqual(await (await ingest(data(event))).json(),{accepted:1});
assert.equal(db.prepare("SELECT minute_count FROM campus_notification_pairing").get().minute_count,1);
const prev=token; ({token}=await (await owner("pairing","POST")).json());
assert.notEqual(prev,token);assert.equal((await ingest(data(event),{Authorization:"Bearer "+prev})).status,401);
db.prepare("UPDATE campus_notification_pairing SET created_at=?,expires_at=?").run(1,2);
assert.equal((await ingest(data(event))).status,401);
assert.deepEqual(await (await owner("pairing")).json(),{paired:false,expiresAt:null});
({token}=await (await owner("pairing","POST")).json());
assert.equal((await owner("pairing","DELETE")).status,200);
assert.equal((await ingest(data(event))).status,401);
assert.deepEqual(db.prepare("SELECT * FROM campus_state").get(),initial);
console.log("PASS: isolated migration, token authentication/hash/rotation/revocation/expiry, Basic + same-origin, strict payload, 30d bound + per-minute limit, duplicate retry + tombstone, unchanged campus state");
