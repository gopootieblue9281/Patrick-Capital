// Isolated, transactional SQLite with synthetic records only.
import {DatabaseSync} from "node:sqlite"
import {readFileSync,readdirSync} from "node:fs"
import {createRequire} from "node:module"
import assert from "node:assert/strict"
import ts from "typescript"
const req=createRequire(import.meta.url),db=new DatabaseSync(":memory:")
for(const f of readdirSync("drizzle").filter(x=>x.endsWith(".sql")).sort())db.exec(readFileSync("drizzle/"+f,"utf8"))
const DB={
 prepare(sql){
  const statement=db.prepare(sql)
  return {bind(...args){return {
   first:()=>statement.get(...args),all:()=>({results:statement.all(...args)}),run:()=>({meta:statement.run(...args)})
  }}}
 },
 batch(statements){
  db.exec("BEGIN IMMEDIATE")
  try{
   const result=statements.map(s=>s.run())
   db.exec("COMMIT")
   return result
  }catch(e){db.exec("ROLLBACK");throw e}
 }
}
const owner={userId:"test",email:"owner@example.test"}
let user=null
const env={DB,SETUP_OWNER_EMAIL:owner.email,MASSIVE_PRIMARY:"not-exportable"}
const mocks={"cloudflare:workers":{env},"../../chatgpt-auth":{getChatGPTUser:async()=>user,chatGPTSignInPath:()=>"/"},
 "./market":{},"./funds":{cachedFunds:async()=>({})},"../../okx":{},"../../releases.json":{default:[]}}
function load(file){
 const mod={},js=ts.transpileModule(readFileSync("app/"+file+".ts","utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
 new Function("exports","require",js)(mod,id=>mocks[id]||req(id))
 return mod
}
const m=mocks["./model"]=mocks["../../model"]=load("model")
mocks["../../returns"]=load("returns")
const lib=mocks["../../backup"]=load("backup")
const store=mocks["./backup"]=load("api/vault/backup")
const api=load("api/vault/route")
let clock=Date.parse("2026-10-21T10:00:00Z")
const originalNow=Date.now
Date.now=()=>++clock
const account="Sample",ticker="TEST",date="2025-01-01"
const original=m.schema.parse({...m.blank(),positions:[{account,id:"1",ticker,name:"Sample",kind:"个股",units:1,cost:9,price:10}],
 entries:[[date,ticker,account,"dividend",43]],journal:[],fullHistory:[{date,total:100,items:[{name:"现金",usd:100}]}]})
const empty={asOf:date,rows:[]}
env.SECURITY_BOOK=JSON.stringify([[ticker,date,account,1,9,9,0,false]])
env.INCOME_HISTORY=JSON.stringify({...empty,rows:[[date,"TEST2",account,"dividend",105]]})
env.CLOSED_STOCK_ARCHIVE=JSON.stringify({trades:[],confirmed:empty,featured:[]})
env.ANNUAL_HISTORY=JSON.stringify({trades:[],income:empty,gaps:[]})
env.FULL_ASSET_HISTORY=JSON.stringify([{date,total:100}])
db.prepare("INSERT INTO vault VALUES(1,'not-exportable','not-exportable',1,?,1)").run(JSON.stringify(original))
const current=()=>db.prepare("SELECT epoch,version,payload FROM vault").get()
const before=()=>JSON.stringify([current(),db.prepare("SELECT * FROM portfolio_backups ORDER BY id").all(),db.prepare("SELECT * FROM portfolio_history").all()])
async function call(body,status=200,sameSite=true){
 const request=new Request("https://example.test/api/vault",{method:body?"POST":"GET",
  headers:{"Content-Type":"application/json","X-Capital":"1","Sec-Fetch-Site":sameSite?"same-origin":"cross-site"},
  body:body?JSON.stringify(body):undefined})
 const reply=await (body?api.POST:api.GET)(request),data=await reply.json()
 assert(reply.headers.get("Cache-Control").includes("no-store"))
 assert.equal(reply.status,status,(body?.action??"GET")+" "+(data.error??"unexpected status"))
 return data
}
const backup=(suffix,extra={},status=200)=>call({action:"backup."+suffix,version:current().version,...extra},status)
const save=(portfolio,extra={},status=200)=>call({action:"save",version:current().version,portfolio,...extra},status)
const report=async(manual=false)=>(await backup(manual?"manual":"status")).backup
const restore=async source=>{
 const start=before(),{preview}=await backup("preview",source)
 assert.equal(start,before())
 return backup("restore",{...source,confirm:preview.digest,version:preview.version})
}
const select=({id,digest})=>({id,digest})
const start=before()
for(const key of ["status","export","preview","restore","manual"])await backup(key,{},401)
user=owner
await call({action:"backup.status"},403,false)
assert.equal(start,before())
const first=await report()
assert(first.verified&&!first.warning)
assert.equal(first.points.length,1)
assert.deepEqual(first.points,(await report()).points)
const v1=await call(),{file}=await backup("export")
assert.deepEqual(file.document.portfolio,original)
for(const key of ["income","book","archive","annualSeed","closedArchive"])assert.deepEqual(file.document.sources[key],v1[key])
assert(!/not-exportable|example\.test|keyBox|verifier|credentials/i.test(JSON.stringify(file)))
const protectedCopy=(await report(true)).points.find(p=>p.kind==="manual")
const pristine=current().payload
db.prepare("UPDATE vault SET payload=? WHERE id=1").run(JSON.stringify(m.blank()))
assert.match((await report()).warning,/不一致/)
db.prepare("UPDATE vault SET payload=? WHERE id=1").run(pristine)
const snapshot=before()
const damaged=structuredClone(file);damaged.document.portfolio.positions[0].cost=0
await backup("preview",{file:damaged},422)
await backup("restore",{file:damaged,confirm:file.checksum},422)
await backup("restore",{file},409)
await save({...original,positions:[...original.positions,...original.positions]}, {},400)
assert.equal(before(),snapshot)
const race=await store.prepareWrite(DB,current(),m.blank())
await save({...original,positions:[{...original.positions[0],price:12}]})
const afterPrice=await report()
assert.equal(afterPrice.points.length,2)
const lock=before()
assert.equal(await store.commit(DB,race),false)
await backup("restore",{...select(protectedCopy),version:1,confirm:protectedCopy.digest},409)
await backup("preview",select(first.points[0]),422)
assert.equal(lock,before())
db.exec("CREATE TRIGGER simulate_failure BEFORE UPDATE ON vault BEGIN SELECT RAISE(ABORT,'injected'); END")
await save(m.blank(),{},503)
await backup("restore",{file,confirm:file.checksum},503)
assert.equal(lock,before())
db.exec("DROP TRIGGER simulate_failure")
await save(m.blank(),{importing:true})
const prior=(await report()).points.find(p=>p.kind==="import")
await restore(select(prior))
assert.equal((await call()).portfolio.positions[0].price,12)
const revert=(await report()).points.find(p=>p.kind==="restore")
await restore(select(revert))
assert.equal((await call()).portfolio.positions.length,0)
for(const key of ["SECURITY_BOOK","INCOME_HISTORY","ANNUAL_HISTORY","CLOSED_STOCK_ARCHIVE","FULL_ASSET_HISTORY"])delete env[key]
await restore({file})
const reloaded=await call()
for(const key of ["income","book","archive","annualSeed","closedArchive","portfolio"])assert.deepEqual(v1[key],reloaded[key])
assert.deepEqual((await backup("export")).file.document.portfolio,original)
assert.equal(m.fromCsv(m.csv(original.positions)).length,1)
console.log("V51: owner isolation, validation, source coverage, rollback, conflicts, preview, undo, JSON and CSV passed.")
const accounts=Array.from({length:4},(_,i)=>["Demo account "+i,300])
const marks=Array.from({length:12},(_,i)=>["TEST"+i,100+i])
const snapshots=Array.from({length:3500},(_,i)=>{
 const d=new Date(Date.UTC(2015,0,1+i)).toISOString().slice(0,10)
 return {date:d,accounts,marks,flow:0,total:1200,etf:{day:d,voo:200,qqqm:90}}
})
for(const n of [1000,3500]){
 const long=m.schema.parse({...original,snapshots:snapshots.slice(0,n)})
 await save(long)
 const old=JSON.stringify({portfolio:long,demo:false},null,2)
 assert(lib.size(old)>620000&&lib.size(old)<lib.fileLimit)
 assert.deepEqual(m.schema.parse(JSON.parse(old).portfolio),long)
 const {file:large}=await backup("export")
 const index=await report()
 assert(index.verified)
 if(n===3500)assert(index.usage>85&&index.warning)
 const daily=index.points.find(p=>p.kind==="daily")
 const compressed=db.prepare("SELECT payload FROM portfolio_backups WHERE id=?").get(daily.id).payload
 assert(compressed.startsWith("gz:"))
 const raw=JSON.stringify(large)
 assert(lib.size(raw)<lib.fileLimit)
 await save(m.blank())
 await restore({file:JSON.parse(raw)})
 assert.deepEqual((await call()).portfolio,long)
 console.log("V51 round trip",n,"days",lib.size(old),"legacy bytes",lib.size(raw),"export bytes",lib.size(compressed),"stored bytes")
}
const oversized={...original,snapshots:snapshots.map(s=>({...s,marks:[...marks,...marks]}))}
const intact=before()
await save(oversized,{},400)
assert.equal(intact,before())
await save(original)
const healthy=await report(true),p=healthy.points.find(x=>x.kind==="manual")
db.prepare("UPDATE portfolio_backups SET payload='broken' WHERE id=?").run(healthy.points.find(x=>x.kind==="daily").id)
assert.equal((await report()).verified,false)
const corrupt=before()
await backup("preview",select(healthy.points.find(x=>x.kind==="daily")),422)
assert.equal(corrupt,before())
await restore(select(p))
assert((await report()).verified)
db.exec("UPDATE vault SET payload='unreadable'")
assert.equal((await call()).mode,"repair")
assert(!(await report()).verified)
await restore(select(p))
assert.deepEqual((await call()).portfolio,original)
assert.equal(db.prepare("SELECT payload FROM portfolio_backups WHERE kind='quarantine'").get().payload,"unreadable")
for(let n=0;n<12;n++){
 await save({...original,entries:[[date,ticker,account,"dividend",50+n]]})
 await report(true)
}
clock=Date.parse("2026-10-21T15:59:55Z")
const d1=await report()
clock+=10000
const d2=await report()
assert.notEqual(d1.points.find(p=>p.kind==="daily").day,d2.points.find(p=>p.kind==="daily").day)
assert.equal(d2.points.filter(p=>p.kind==="manual").length,5)
assert.equal(d2.points.filter(p=>p.kind==="before").length,10)
const testPoints=Array.from({length:1200},(_,i)=>{
 const saved=clock-i*86400000,day=new Date(saved+28800000).toISOString().slice(0,10)
 return {id:day,day,saved,kind:"daily",version:1}
})
const kept=lib.retained([...testPoints].reverse())
assert(kept.size<30&&testPoints.slice(0,7).every(p=>kept.has(p.id)))
for(const prefix of [4,7])for(const name of [...new Set(testPoints.map(p=>p.day.slice(0,prefix)))].slice(0,12)){
 assert(kept.has(testPoints.find(p=>p.day.startsWith(name)).id))
}
console.log("V51: damaged archives, unreadable live data, capacity guard, Beijing date and multi-year rotation passed.")
Date.now=originalNow
db.close()

// Exercise compression streams and prepared statements in the Worker runtime.
import {build} from "esbuild"
import {Miniflare} from "miniflare"
const {outputFiles}=await build({
 stdin:{contents:`
   import {blank} from "./app/model"
   import {prepareWrite,commit,handleBackup} from "./app/api/vault/backup"
   export default {async fetch(req,env){
    const read=()=>env.DB.prepare("SELECT version,payload,epoch FROM vault WHERE id=1").first()
    const send=(o,status=200)=>Response.json(o,{status})
    const body=await req.json(),row=await read()
    if(body.action==="save"){
     const write=await prepareWrite(env.DB,row,body.portfolio)
     return send({ok:await commit(env.DB,write)})
    }
    return handleBackup(env.DB,row,body,send)
   }}`,resolveDir:process.cwd()},
 bundle:true,format:"esm",external:["cloudflare:workers"],write:false,target:"es2022"
})
const runtime=new Miniflare({modules:true,d1Databases:["DB"],script:outputFiles[0].text,compatibilityDate:"2025-09-01"})
try{
 const d1=await runtime.getD1Database("DB")
 for(const f of readdirSync("drizzle").filter(x=>x.endsWith(".sql")).sort()){
  for(const sql of readFileSync("drizzle/"+f,"utf8").split("--> statement-breakpoint")){
   if(sql.trim())await d1.prepare(sql).run()
  }
 }
 const small={...original,asOf:"2025-01-01"}
 await d1.prepare("INSERT INTO vault VALUES(1,'x','x',1,?,1)").bind(JSON.stringify(small)).run()
 const request=async (action,props={})=>{
  const response=await runtime.dispatchFetch("https://example.test/test",{method:"POST",body:JSON.stringify({action,...props})})
  assert.equal(response.status,200)
  return response.json()
 }
 assert((await request("backup.status")).backup.verified)
 const expanded={...small,snapshots:snapshots.slice(0,2500)}
 assert((await request("save",{portfolio:expanded})).ok)
 const out=await request("backup.export")
 assert.equal(out.file.document.portfolio.snapshots.length,2500)
 const index=(await request("backup.manual")).backup
 assert(index.verified)
 const undo=index.points.find(p=>p.kind==="before")
 const {preview}=await request("backup.preview",{...select(undo),version:2})
 assert.equal(preview.snapshots,0)
 assert.equal((await request("backup.restore",{...select(undo),version:2,confirm:preview.digest})).version,3)
 assert.equal((await request("backup.export")).file.document.portfolio.snapshots.length,0)
 assert((await request("backup.status")).backup.verified)
 console.log("V51: Worker compression, D1 migrations, batch, export, read-back and restoration passed.")
}finally{await runtime.dispose()}
