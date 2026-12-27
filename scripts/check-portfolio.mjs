import {DatabaseSync} from 'node:sqlite'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import ts from "typescript"
import {createRequire} from 'node:module'
const req=createRequire(import.meta.url)
const db=new DatabaseSync(':memory:')
for(const file of readdirSync("drizzle").filter(f=>f.endsWith(".sql")).sort())db.exec(readFileSync("drizzle/"+file,"utf-8"))
let user=null
function prepare(q){
 const stmt=db.prepare(q)
 return {bind(...values){return {all(){return {results:stmt.all(...values)}},first(){return stmt.get(...values)},run(){return {meta:stmt.run(...values)}}}}}
}
const mocks={
 "cloudflare:workers":{env:{DB:{prepare,batch:items=>items.map(x=>x.run())},SETUP_OWNER_EMAIL:"sample@example.test"}},
 "../../chatgpt-auth":{getChatGPTUser:async()=>user,chatGPTSignInPath:dest=>"/signin-with-chatgpt?return_to="+encodeURIComponent(dest)}
}
function load(path){
 const out={}
 const js=ts.transpileModule(readFileSync(path,"utf-8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
 new Function('exports','require',js)(out,x=>mocks[x]||req(x))
 return out
}
const m=load('app/model.ts')
mocks["../../model"]=m
mocks["../../releases.json"]={default:req("../app/releases.json")}
mocks["./model"]=m
mocks["./price-highs"]=load("app/price-highs.ts")
mocks["../../massive"]=load("app/massive.ts")
mocks["../../returns"]=load("app/returns.ts")
mocks["../../backup"]=load("app/backup.ts")
mocks["./backup"]=load("app/api/vault/backup.ts")
mocks["./market"]=load("app/api/vault/market.ts")
mocks["./disclosures.json"]={default:req("../app/disclosures.json")}
const fundsApi=mocks["../../funds"]=load("app/funds.ts")
const fundServer=mocks["./funds"]=load("app/api/vault/funds.ts")
const okx=mocks["../../okx"]=load("app/okx.ts")
const {GET,POST}=load("app/api/vault/route.ts")
const data=m.example()
{
 const brands=[["嘉信理财","Charles Schwab"],["盈立证券","uSMART"],["复星国际证券","Fosun Wealth"],["欧易","OKX"]]
 for(const [saved,name] of brands){
  assert.equal(m.brokerLabel(saved),name)
  assert.equal(m.brokerLabel(name),name)
  assert.equal(m.brokerName(saved),m.brokerName(name))
  assert.equal(m.storedAccount(name,[saved]),saved)
  assert.equal(m.storedAccount(saved,[name]),name)
  assert.equal(m.brokerLabel(saved+" · 备用"),saved+" · 备用")
  const image=readFileSync("public/brands/brokers/"+m.brokerBrand(saved).key+".webp")
  assert.equal(image.toString("ascii",8,12),"WEBP")
 }
 assert.equal(m.brokerLabel("复星证券"),"Fosun Wealth")
 assert.equal(m.brokerLabel("Fosun International Securities Limited"),"Fosun Wealth")
 assert.equal(m.brokerLabel("自定义账户"),"自定义账户")
 const buy={price:100,paid:100,units:1,round:1,slot:1,date:"2026-01-12",account:"Charles Schwab",included:false}
 const bought=m.recordBuy(data,"VOO",buy)
 assert.equal(bought.positions.length,data.positions.length)
 assert.equal(bought.positions[0].units,data.positions[0].units+1)
 assert.equal(bought.positions[0].account,"嘉信理财")
 assert.throws(()=>m.recordBuy(bought,"VOO",{...buy,account:"嘉信理财"}),/相同成交/)
 console.log("Broker names: localized aliases, original account IDs, icons, custom names and no double entry passed.")
}
assert(m.schema.safeParse(data).success)
assert.equal(m.sum(data.positions,m.market).toFixed(2),"38512.74")
const ms=m.groups(data.positions).find(row=>row.ticker==="MSFT")
assert.equal(ms.units,12)
assert.equal(ms.pnl.toFixed(2),"605.88")
assert.equal(ms.cost.toFixed(2),"401.86")
const result=m.exposure(data.positions,data.look)
assert(Math.abs(m.sum(result.rows,x=>x.value)+result.uncovered-m.sum(data.positions.filter(x=>x.kind==='指数基金'||x.kind==='个股'),m.market))<1e-6)
assert.deepEqual(m.adjustPlan(data.plans.VOO,700,690).done,[true,false,false,false,false])
assert(m.adjustPlan(data.plans.VOO,620,678.6).done[0])
assert.equal(m.scenario(1000,400,-100,true).share,30)
assert.equal(m.scenario(1000,400,200,false).share,50)
assert.equal(m.fromCsv(m.csv(data.positions)).length,data.positions.length)
assert.throws(()=>m.fromCsv("invalid"))
assert.equal(m.marked(m.marked(data)).snapshots.length,1)
console.log('Portfolio: aggregation, exposure, thresholds, simulation, snapshots, CSV passed.')
const call=async(body,cookie="",status=200,tabKey="")=>{
 const req=new Request("https://example.test/api/vault",{method:body?"POST":"GET",headers:{Cookie:cookie,"X-PC-Session":tabKey,"Content-Type":"application/json","X-Capital":"1"},body:body?JSON.stringify(body):undefined})
 const res=await (body?POST:GET)(req)
 const json=await res.json()
 assert.equal(res.status,status,json.error||"unexpected response")
 assert(res.headers.get("Cache-Control").includes("no-store"))
 return {json,cookie:res.headers.get("Set-Cookie")?.split(";")[0],cookieFlags:res.headers.get("Set-Cookie")}
}
const owner={email:"sample@example.test",userId:"owner"}
db.prepare("INSERT INTO vault(id,salt,verifier,version,payload,epoch) VALUES(1,'x','x',1,?,1)").run(JSON.stringify(m.blank()))
const cookie="__Host-pcAccess=legacy"
assert.equal((await call(null,cookie)).json.mode,"locked")
user={email:"other@example.test",userId:"other"}
assert.equal((await call(null,cookie)).json.setupStatus,"different")
await call({action:"login"},cookie,401)
user=owner
await call({action:"login"},cookie,403)
const {json}=await call()
assert.equal(json.mode,"open")
assert.equal(json.portfolio.positions.length,0)
const staged={date:m.today(),priceDate:m.today(),rows:data.positions.filter(x=>x.kind==="个股"||x.kind==="指数基金")}
const staging=mocks["cloudflare:workers"].env
{
 const archive={trades:[["TEST","2025-01-01","Demo",1,10,10,0,false]],confirmed:{rows:[],asOf:m.today()},featured:["TEST"]}
 const initial=JSON.stringify(db.prepare("SELECT * FROM vault").get())
 const annualSeed={trades:[],income:{asOf:m.today(),rows:[]},gaps:[["2025","DEMO",1]]}
 staging.ANNUAL_HISTORY=JSON.stringify(annualSeed)
 staging.CLOSED_STOCK_ARCHIVE=JSON.stringify(archive)
 for(const viewer of [null,{email:"other@example.test",userId:"other"}]){
  user=viewer
  const denied=(await call()).json
  assert.equal(denied.closedArchive,undefined)
  assert.equal(denied.annualSeed,undefined)
 }
 user=owner
 const res=(await call()).json
 assert.deepEqual(res.annualSeed,annualSeed)
 assert.equal(res.portfolio.annualSeed,undefined)
 assert.deepEqual(res.closedArchive,archive)
 assert.equal(res.portfolio.closedArchive,undefined)
 assert.equal(JSON.stringify(db.prepare("SELECT * FROM vault").get()),initial)
 delete staging.ANNUAL_HISTORY
 delete staging.CLOSED_STOCK_ARCHIVE
}
{
 const perf=load("app/returns.ts")
 const stamp="2025-12-05"
 const dividends=[[stamp,"FUND","盈立证券","dividend",56],["2026-01-05","FUND","盈立证券","dividend",103]]
 const exits=[[stamp,"FUND","盈立证券","transfer",710],[stamp,"TEST","盈立证券","closed",-239]]
 const extra=[stamp,"OTHER","嘉信理财","dividend",120]
 const reference=m.incomeSource.parse({asOf:m.today(),rows:[...dividends,...exits]})
 staging.INCOME_HISTORY=JSON.stringify(reference)
 const oldData=JSON.stringify(db.prepare("SELECT * FROM vault").get())
 user=null
 assert.equal((await call()).json.income,undefined)
 user={userId:"somebody",email:"another@example.test"}
 assert.equal((await call()).json.income,undefined)
 user=owner
 const source=(await call()).json.income
 assert.deepEqual(source,reference)
 assert.equal(JSON.stringify(db.prepare("SELECT * FROM vault").get()),oldData)
 const merged=perf.mergeEntries(source,[extra])
 const backup=m.schema.parse({...data,entries:merged.rows})
 assert.deepEqual(perf.mergeEntries(source,backup.entries).rows,merged.rows)
 assert.deepEqual(perf.mergeEntries(source,backup.entries).extras,[extra])
 assert.deepEqual(perf.receiptsBySymbol(merged.rows),[{ticker:"FUND",count:2,cents:159},{ticker:"OTHER",count:1,cents:120}])
 assert.equal(perf.totalCents(perf.flowRows(merged.rows,"closed")),471)
 assert.equal(perf.totalCents(perf.flowRows(merged.rows,"dividend")),279)
 assert.equal(perf.totalCents(perf.flowRows(merged.rows,"dividend","2025")),176)
 assert.equal(perf.monthlyCash(perf.flowRows(merged.rows,"dividend"),"2026")[0].cents,103)
 assert.deepEqual(perf.scopedEntries(merged.rows,"Schwab"),[extra])
 assert.equal(perf.scopedEntries(merged.rows,"盈立","FUND").length,3)
 assert.equal(perf.flowRows(merged.rows,"closed","2025","TEST")[0][4],-239)
 assert.equal(m.eventList.safeParse([...exits,[stamp,"fund","盈立","closed",100]]).success,false)
 assert.equal(m.eventList.safeParse([...dividends,[...dividends[0]]]).success,false)
 for(const n of [-3,0,NaN,9.99])assert(!m.eventList.safeParse([[stamp,"FUND","盈立证券","dividend",n]]).success)
 assert(!m.eventList.safeParse([[stamp,"FUND","盈立证券","dividend",-5]]).success)
 const bad=[stamp,"FUND","盈立证券","dividend",99]
 assert.deepEqual(perf.mergeEntries(source,[bad]).conflicts,[bad])
 assert.equal(perf.totalCents(perf.flowRows(perf.mergeEntries(source,[bad]).rows,"dividend")),159)
 const pos={...data.positions[0],units:2,cost:100,price:110,ticker:"FUND",account:"嘉信理财"}
 const pos2={...pos,id:"P2",ticker:"TEST",account:"盈立证券",units:1,cost:115}
 const book=[[pos.ticker,"2026-01-01",pos.account,2,100,200,0,true],
  [pos.ticker,stamp,"盈立证券",2,100,200,1,true],
  [pos2.ticker,"2026-01-01",pos2.account,2,100,200,0,false],
  [pos2.ticker,"2026-01-02",pos2.account,1,85,85,1,false]]
 const report=perf.positionAttribution([pos,pos2],book,data.plans,merged.rows)
 assert.equal(report.open,20)
 assert.equal(report.mixed,-5)
 assert.equal(report.held,15)
 assert.equal(report.estimated[0].account,pos.account)
 assert.equal(report.other[0].reduced,true)
 assert(!report.other[0].problem)
 assert.equal(perf.positionAttribution([pos],undefined,data.plans,[]).open,null)
 assert.equal(perf.positionAttribution([{...pos,cost:0}],book,data.plans,[]).held,null)
 assert.equal(perf.positionAttribution([{...pos,units:2.0001}],book,data.plans,[]).open,null)
 assert.equal(perf.positionAttribution([{...pos,kind:"现金"}],book,data.plans,[]).rows.length,0)
 assert.equal(perf.positionAttribution([{...pos,kind:"数字资产",ticker:"BTC"}],undefined,data.plans,[]).open,20)
 assert.deepEqual(backup.positions,data.positions)
 assert.deepEqual(backup.snapshots,data.snapshots)
 assert.deepEqual(backup.plans,data.plans)
 db.exec("SAVEPOINT earnings")
 const editedPortfolio={...m.blank(),entries:[extra]}
 const saved=(await call({action:"save",portfolio:editedPortfolio,version:json.version})).json
 assert.deepEqual((await call()).json.portfolio,editedPortfolio)
 const removed=(await call({action:"save",portfolio:m.blank(),version:saved.version})).json
 assert.equal(removed.version,json.version+2)
 assert.equal((await call()).json.portfolio.entries,undefined)
 db.exec("ROLLBACK TO earnings; RELEASE earnings")
 delete staging.INCOME_HISTORY
 console.log("Earnings: owner access, source isolation, recorded amounts, sales, broker split, cost gaps, backup and manual changes passed.")
}
const monthly=[{date:"2025-02-15",total:1000},{date:"2025-03-15",total:2000}]
staging.FULL_ASSET_HISTORY=JSON.stringify(monthly)
user=null
assert.equal((await call()).json.archive,undefined)
user=owner
assert.deepEqual((await call(null,cookie)).json.archive,monthly)
assert.equal(m.historySchema.safeParse([...monthly,monthly[1]]).success,false)
assert.deepEqual(m.schema.parse(m.marked({...m.blank(),fullHistory:monthly})).fullHistory,monthly)
const historical=[
 {...monthly[0],cny:7000,rate:"7.0000",items:[{name:"现金",usd:700,cny:4900,weight:70},{name:"指数",usd:299.99,cny:2100,weight:30}]},
 {...monthly[1],items:[{name:"指数",usd:1700},{name:"现金",usd:300}]}
]
staging.FULL_ASSET_DETAILS=JSON.stringify(historical)
user=null
assert.equal((await call()).json.archive,undefined)
user={email:"wrong@example.test",userId:"someone"}
assert.equal((await call()).json.archive,undefined)
user=owner
const enriched=(await call()).json.archive
assert.deepEqual(enriched,historical)
assert.deepEqual(m.withHistoryItems(monthly,enriched),historical)
const revised=[{...monthly[0],total:901},{...monthly[1],items:[{name:"自定义",usd:2000}]}]
assert.deepEqual(m.withHistoryItems(revised,enriched),revised)
assert.deepEqual(m.schema.parse(m.marked({...m.blank(),fullHistory:enriched})).fullHistory,historical)
assert(!m.historySchema.safeParse([{...historical[0],total:5000}]).success)
assert(!m.historySchema.safeParse([{...historical[1],items:[{name:"现金",usd:1100},{name:"现金",usd:900}]}]).success)
delete staging.FULL_ASSET_DETAILS
delete staging.FULL_ASSET_HISTORY
console.log("Full history: owner isolation, legacy totals, itemization, rounding, overrides, backup and validation passed.")
const reqPreview={action:"broker.preview"}
user=null
await call({action:"btc.preview"},"",401)
await call({action:"btc.quote"},"",401)
user=owner
const originFetch=globalThis.fetch
try{
 globalThis.fetch=async (url,opts)=>{
 assert.equal(url,"https://www.okx.com/api/v5/market/ticker?instId=BTC-USDT")
 assert.equal(opts.redirect,"manual")
 assert(!opts.headers&&!opts.body)
 return Response.json({code:"0",data:[{instId:"BTC-USDT",last:"50000",ts:String(Date.now())}]})
 }
 assert.equal((await call({action:"btc.quote"},cookie)).json.quote.price,50000)
 globalThis.fetch=async (url,opts)=>{
 assert.equal(url,"https://www.okx.com/api/v5/market/ticker?instId=BTC-USDT")
 assert.equal(opts.credentials,"omit")
 assert.equal(opts.redirect,"error")
 assert.equal(opts.referrerPolicy,"no-referrer")
 assert(!opts.headers&&!opts.body)
 return Response.json({code:"0",data:[{instId:"BTC-USDT",last:"51000",ts:String(Date.now())}]})
 }
 assert.equal((await okx.okxQuote(true)).quote.price,51000)
 globalThis.fetch=async()=>Response.json({code:"0",data:[{instId:"BTC-USDT",last:"50000",ts:"1"}]})
 assert.match((await okx.okxQuote(true)).error,/已过期/)
 assert.match((await call({action:"btc.quote"},cookie,503)).json.error,/已过期/)
 globalThis.fetch=async()=>Response.json({code:"0",data:[{instId:"ETH-USDT",last:"50000",ts:String(Date.now())}]})
 assert.match((await call({action:"btc.quote"},cookie,503)).json.error,/格式异常/)
 globalThis.fetch=async()=>new Response(null,{status:429})
 assert.match((await call({action:"btc.quote"},cookie,503)).json.error,/频繁/)
 globalThis.fetch=async()=>{throw Error()}
 assert.match((await call({action:"btc.quote"},cookie,503)).json.error,/无法连接/)
 staging.BTC_IMPORT_DRAFT=JSON.stringify({units:0.1,cost:40000,price:50000})
 assert.equal((await call({action:"btc.preview"},cookie)).json.btc.units,0.1)
 delete staging.BTC_IMPORT_DRAFT
}finally{globalThis.fetch=originFetch}
await call(reqPreview,cookie,404)
staging.BROKER_IMPORT_DRAFT="not a valid draft"
await call(reqPreview,cookie,422)
staging.BROKER_IMPORT_DRAFT=JSON.stringify(staged)
user=null
await call(reqPreview,"",401)
assert(!JSON.stringify((await call()).json).includes("MSFT"))
user=owner
assert.deepEqual((await call(reqPreview,cookie)).json.draft,staged)
assert.equal((await call(null,cookie)).json.portfolio.positions.length,0)
const original=m.blank()
original.plans.VOO.done[0]=true
original.snapshots=[{date:m.today(),total:400}]
const testBatch=m.addBatch(original,staged)
assert(m.schema.safeParse(testBatch.next).success)
assert.equal(testBatch.added.length,staged.rows.length)
assert.equal(m.groups(testBatch.added).find(g=>g.ticker==="MSFT").units,12)
assert.equal(m.addBatch(testBatch.next,staged).added.length,0)
assert.deepEqual(testBatch.next.snapshots,original.snapshots)
assert.deepEqual(testBatch.next.plans.VOO.done,original.plans.VOO.done)
assert(!original.positions.length&&!original.brokerImport)
const prefilled={...original,positions:[{...staged.rows[2],id:"saved",account:"复星国际证券",units:1,price:456}]}
const merged=m.addBatch(prefilled,staged)
assert.equal(merged.skipped.length,1)
assert.equal(merged.next.positions.find(p=>p.id==="saved").units,1)
assert(merged.next.positions.filter(p=>p.ticker==="MSFT").every(p=>p.price===456))
assert.equal(m.addBatch(original,staged,{date:m.today(),prices:{VOO:701}}).next.positions[0].price,701)
assert.equal(m.addBatch(original,staged).next.positions[0].referenceDate,m.today())
delete staging.BROKER_IMPORT_DRAFT
console.log("Broker import: locked access, private preview, no implicit writes, deduplication, weighted costs, retained history and plans passed.")
user=null
assert.equal((await call()).json.mode,"locked")
await call({action:"save",portfolio:data,version:1},"",401)
user=owner
await call({action:"save",portfolio:data,version:1},cookie)
await call({action:"save",portfolio:data,version:1},cookie,409)
assert.equal((await call(null,cookie)).json.portfolio.positions.length,data.positions.length)
const after={cookie}
await testFeed(after.cookie)
const baseline=(await call(null,after.cookie)).json
const coin=data.positions.find(p=>p.ticker==="BTC")
await call({action:"save",version:baseline.version,portfolio:{...m.blank(),positions:[coin]}},after.cookie)
const batchRows=Array.from({length:12},(_,i)=>({...data.positions[0],id:"test-"+i,ticker:"TEST"+i}))
staging.BROKER_IMPORT_DRAFT=JSON.stringify({date:"2026-12-16",priceDate:"2026-12-18",rows:batchRows})
user=null
assert.equal((await call()).json.mode,"locked")
user=owner
const once=(await call(null,after.cookie)).json
assert.equal(once.portfolio.positions.length,13)
assert.deepEqual(once.portfolio.positions[0],coin)
assert.equal((await call(null,after.cookie)).json.version,once.version)
await call({action:"save",version:once.version,portfolio:{...m.blank(),positions:[coin]}},after.cookie)
assert.equal((await call(null,after.cookie)).json.portfolio.positions.length,1)
console.log("Single batch import and preservation of BTC passed.")
const prior=(await call(null,after.cookie)).json
const legacy={...data,brokerImport:m.today(),plans:structuredClone(data.plans),fullHistory:monthly}
for(const p of Object.values(legacy.plans)){p.done.fill(false);p.budgets=[0,0,0,0,0]}
const buy={date:m.today(),account:legacy.positions[0].account,units:.5,price:200,paid:100,slot:1,round:1,included:true}
staging.STRATEGY_LEDGER=JSON.stringify({VOO:[buy],QQQM:[{...buy,slot:0}]})
await call({action:"save",portfolio:legacy,version:prior.version},after.cookie)
const first=(await call(null,after.cookie)).json,again=(await call(null,after.cookie)).json
assert.equal(first.version,again.version)
const synced=again.portfolio
assert.deepEqual(synced.positions,legacy.positions)
assert.deepEqual(synced.fullHistory,legacy.fullHistory)
assert.deepEqual(synced.snapshots,legacy.snapshots)
assert(!("budgets" in synced.plans.VOO))
assert.deepEqual(synced.plans.VOO.done,[true,false,false,false,false])
assert(!synced.plans.QQQM.done.some(Boolean))
assert.equal(m.withTrades(synced.plans.VOO,[{...buy,slot:2}]).done[0],false)
assert.throws(()=>m.recordBuy(synced,"VOO",{...buy,slot:2}))
assert.throws(()=>m.recordBuy(synced,"VOO",buy))
const bought=m.recordBuy(synced,"VOO",{...buy,slot:2,price:300,paid:150,included:false})
const v=legacy.positions[0]
assert.equal(bought.positions[0].units,v.units+.5)
assert.equal(bought.positions[0].cost,(v.units*v.cost+150)/(v.units+.5))
assert.equal(bought.positions[0].price,v.price)
const repeat=m.recordBuy(synced,"VOO",{...buy,price:300,paid:150})
assert.deepEqual(m.levelTotals(m.schema.parse(repeat).plans.VOO)[0],{count:2,paid:250})
assert.deepEqual(repeat.positions,synced.positions)
assert.throws(()=>m.recordBuy(repeat,"VOO",{...buy,price:300,paid:150}))
const reassigned=m.withTrades(repeat.plans.VOO,[buy,{...buy,round:2,paid:150},{...buy,slot:-2},{...buy,slot:0},{...buy,slot:-1}])
assert.deepEqual(m.levelTotals(m.adjustPlan(reassigned,900,900))[0],{count:2,paid:250})
assert.equal(m.levelTotals(reassigned).reduce((n,r)=>n+r.count,0),2)
const second=m.recordBuy(bought,"VOO",{...buy,slot:2,units:1,paid:200,included:false})
assert.equal(second.positions[0].units,v.units+1.5)
assert.deepEqual(m.levelTotals(second.plans.VOO)[1],{count:2,paid:350})
console.log("Repeated tiers, weighted holdings, duplicate checks, independent DCA and preserved history passed.")
assert.equal(bought.plans.VOO.trades.length,2)
assert.equal(bought.plans.VOO.done[1],true)
assert.deepEqual(bought.fullHistory,monthly)
assert.deepEqual(m.restorePlans(bought,JSON.parse(staging.STRATEGY_LEDGER)),bought)
assert.deepEqual(m.adjustPlan(bought.plans.VOO,900,900).done,bought.plans.VOO.done)
assert(m.schema.safeParse(bought).success)
console.log("Strategy import, reclassification, duplicate rejection, cost, history and high-water marks passed.")


async function testFeed(cookie){
 const {latestAllowed,directDaily,tradeDate}=mocks["../../massive"]
 for(const [iso,kind,day] of [
  ["2026-12-04T05:00:00Z","range","2026-12-04"],
  ["2026-12-04T21:00:00Z","grouped","2026-12-04"],
  ["2026-12-07T02:00:00Z","range","2026-12-07"],
  ["2026-12-18T02:00:00Z","range","2026-12-18"],
  ["2026-12-19T01:00:00Z","grouped","2026-12-18"],
  ["2027-01-01T01:00:00Z","grouped","2026-12-31"],
  ["2027-07-12T01:00:00Z","range","2027-07-12"],
  ["2027-07-13T00:00:00Z","grouped","2027-07-12"]
 ])assert.equal(tradeDate(Date.parse(iso),kind),day)
 assert.equal(tradeDate(NaN,"range"),"")
 for(const [iso,day] of [
 ["2026-07-07T00:14:59Z","2026-07-03"],["2026-07-07T00:15:00Z","2026-07-06"],
 ["2026-12-19T01:14:59Z","2026-12-17"],["2026-12-19T01:15:00Z","2026-12-18"],
 ["2026-12-20T17:00:00Z","2026-12-18"],["2026-12-21T20:00:00Z","2026-12-18"]
 ])assert.equal(latestAllowed(Date.parse(iso)),day)
 const oldFetch=globalThis.fetch
 const key=crypto.randomUUID(),now=latestAllowed(Date.now())
 const previous=new Date(Date.parse(now)-86400000).toISOString().slice(0,10)
 mocks["cloudflare:workers"].env.MASSIVE_WRAP_KEY=Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64")
 const cooldown=()=>db.exec("DELETE FROM attempts WHERE slot='market-feed'")
 const getStored=()=>db.prepare("SELECT * FROM market_feed").get()
 const snapshot=()=>db.prepare("SELECT version,payload FROM vault WHERE id=1").get()
 const send=async(action,params={},code=200)=> (await call({action:"market."+action,version:snapshot().version,...params},cookie,code)).json
 let count=0,mode="good"
 const bar=(T,c,date=now)=>({T,c,t:Date.parse(date+"T05:00:00Z")})
 globalThis.fetch=async(url,init)=>{
 count++
 if(mode==="brokenQQQM"&&url.includes("/QQQM/"))return new Response("denied",{status:403})
 if(mode==="brokenGroup"&&url.includes("/grouped/"))return new Response("upstream error")
 assert.equal(new URL(url).origin,"https://api.massive.com")
 assert.equal(init.credentials,"omit")
 assert.equal(init.referrerPolicy,"no-referrer")
 assert.equal(init.redirect,"manual")
 if(mode==="redirect")return Response.redirect("https://example.test/forward",302)
 assert(!url.includes(key)&&!url.includes("MSFT")&&!url.includes("apiKey"))
 if(init.headers.Authorization!=="Bearer "+key)return new Response("denied",{status:401})
 if(mode==="limit")return new Response("rate",{status:429})
 if(mode==="timeout")throw Error("secret should never leak "+key)
 if(url.includes("/ticker/")){
 const ticker=url.split("/ticker/")[1].split("/")[0]
 const price=ticker==="VOO"?650:270
 return Response.json({status:"OK",adjusted:true,ticker,results:[
 bar(ticker,price+50,previous),bar(ticker,price,mode==="mismatch"&&ticker==="VOO"?previous:now)
 ]})
 }
 assert(url.includes("grouped/locale/us/market/stocks/"+now))
 if(mode==="concurrent")db.exec("UPDATE vault SET version=version+1")
 return Response.json({status:"OK",adjusted:true,results:[
 bar("MSFT",mode==="partial"?432:450),bar("GOOGL",mode==="partial"?0:285),bar("BRK.B",492),
 bar("NVDA",193,mode==="partial"?previous:now),bar("BTC",1),bar("USD",123)
 ]})
 }
 try{
user=null
 await call({action:"market.open"},"",401)
user=owner
 assert.equal((await send("open")).market.connected,false)
 assert.equal(count,0)
 const connected=await send("connect",{key})
 assert.equal(connected.market.connected,true,connected.market.warning)
 assert.equal(connected.market.date,now)
 assert.deepEqual(connected.market.closes[now],[650,270])
 assert.deepEqual(connected.market.closes[previous],[700,320])
 assert.deepEqual(JSON.parse(getStored().quotes).closes,connected.market.closes)
 assert.equal(count,3)
 assert(!JSON.stringify(connected).includes(key)&&!JSON.stringify(getStored()).includes(key)&&!snapshot().payload.includes(key))
 assert.deepEqual(connected.market.missing,[])
 const updated=connected.portfolio
 assert.equal(updated.plans.VOO.high,700)
 assert.equal(updated.plans.VOO.price,650)
 assert.equal(updated.plans.QQQM.price,270)
 assert.equal(updated.plans.VOO.done[0],true)
 assert.equal(updated.snapshots.length,1)
 assert.equal(updated.snapshots[0].total,m.sum(updated.positions,m.market))
 for(const [i,p] of updated.positions.entries()){
 const old=data.positions[i]
 const price={VOO:650,QQQM:270,MSFT:450,GOOGL:285,"BRK.B":492,NVDA:193}[old.ticker]??old.price
 assert.deepEqual(p,{...old,price})
 }
 assert.equal((await send("open")).market.date,now)
 assert.equal(count,3)
 assert((await send("refresh")).market.warning)
 assert.equal(count,3)
 const saved=snapshot(),stored=getStored()
 cooldown()
 const beforeFailure=count
 const refused=await send("connect",{key:crypto.randomUUID()})
 assert.equal(count-beforeFailure,1)
 assert(refused.market.warning.includes("VOO")&&refused.market.connected)
 assert.deepEqual(getStored(),stored)
 for(const scenario of ["limit","timeout","mismatch","redirect"]){
 mode=scenario;cooldown()
 const failed=await send("refresh")
 assert(failed.market.warning&&!JSON.stringify(failed).includes(key))
 if(scenario==="redirect")assert.match(failed.market.warning,/重定向/)
 assert.deepEqual(snapshot(),saved)
 assert.deepEqual(getStored(),stored)
 }
 mode="partial";cooldown()
 const partial=await send("refresh")
 assert.deepEqual(partial.market.missing.sort(),["GOOGL","NVDA"])
 assert.equal(partial.portfolio.positions.find(x=>x.ticker==="GOOGL").price,285)
 assert.equal(partial.portfolio.positions.find(x=>x.ticker==="MSFT").price,432)
 assert.deepEqual(partial.portfolio.snapshots,updated.snapshots)
 const partialState=getStored()
 mode="concurrent";cooldown()
 await send("refresh",{},409)
 assert.deepEqual(getStored(),partialState)
 assert.equal(snapshot().payload,JSON.stringify(partial.portfolio))
user=null
 await call({action:"market.delete"},"",401)
user=owner
 const previousValue=snapshot()
 assert.equal((await send("delete")).market.connected,false)
 assert.equal(getStored(),undefined)
 assert.deepEqual(snapshot(),previousValue)
 mode="brokenQQQM";cooldown()
 const one=await send("connect",{key})
 assert(one.market.connected&&one.market.warning.includes("QQQM"))
 assert.equal(one.market.closes,undefined)
 assert(one.market.missing.includes("QQQM")&&one.market.prices.MSFT===450)
 assert(!JSON.stringify(getStored()).includes(key))
 mode="brokenGroup";cooldown()
 const two=await send("refresh")
 assert(two.market.connected&&two.market.warning.includes("JSON"))
 assert(two.market.missing.includes("MSFT")&&two.market.prices.QQQM===270)
 await send("delete")
 mode="good";cooldown()
 await call({action:"save",version:snapshot().version,portfolio:m.blank()},cookie)
 const n=count,empty=await send("connect",{key})
 assert.equal(count-n,2)
 assert.equal(empty.portfolio.positions.length,0)
 assert.equal(empty.portfolio.snapshots.length,0)
 assert.equal(empty.portfolio.plans.VOO.price,650)
 const direct=await directDaily(key,data)
 assert(!JSON.stringify(direct).includes(key))
 assert(m.schema.safeParse(direct.next).success)
 assert.equal(direct.next.positions.find(p=>p.ticker==="VOO").referenceDate,now)
 assert.deepEqual(direct.next.positions.find(p=>p.ticker==="BTC"),data.positions.find(p=>p.ticker==="BTC"))
 await assert.rejects(directDaily("wrong",data),/密钥验证失败/)
 await send("delete")
 staging.MASSIVE_PRIMARY=key
 staging.MASSIVE_BACKUP=key
 cooldown();mode="timeout"
 const before=count
 const blocked=await send("open")
 assert.equal(count,before+1)
 assert(blocked.market.managed&&!blocked.market.connected)
 cooldown();mode="good"
 staging.MASSIVE_PRIMARY=crypto.randomUUID()
 const managed=await send("open")
 assert.equal(count,before+4)
 assert(managed.market.connected&&managed.market.managed)
 assert(!JSON.stringify(managed).includes(key)&&!JSON.stringify(managed).includes(staging.MASSIVE_PRIMARY))
 assert.equal(getStored().key_box,"managed:2")
 await send("delete")
 cooldown()
 assert.equal((await send("open")).market.connected,false)
 console.log("Massive: simulated EOD, DST, permissions, encryption, cross-account updates, stale, partial, cooldown, failure, concurrency, disconnect and empty portfolio passed.")
 }finally{globalThis.fetch=oldFetch}
}
const sampleBook=m.bookSchema.parse([["VOO",buy.date,buy.account,.5,200,100,0,false],["VOO",buy.date,"Other",.5,200,100,1,true]])
const mergedBook=m.securityHistory(sampleBook,synced.plans,"VOO")
assert.equal(mergedBook.length,2)
assert.equal(mergedBook.find(t=>!t.sell).slot,1)
assert.equal(m.securityHistory(sampleBook,synced.plans,"VOO","Other")[0].sell,1)
assert.equal(m.securityHistory(sampleBook,synced.plans,"TSM").length,0)
{
 const q={ticker:"QQQM",kind:"指数基金",units:8.125,price:279.05}
 const portfolio=[q,{ticker:"USD",kind:"现金",units:300,price:1},{ticker:"TEST",kind:"个股",units:1,price:15000-300-q.units*q.price}]
 const preview=(p,n,inside=false,buy=true)=>m.simulateOrder([p,...portfolio.slice(1)],m.groups([p])[0],buy,inside,n)
 const example=preview(q,"200")
 assert.equal(example.value,200)
 assert.equal(m.usd(example.next),"$15,200.00")
 assert.equal(m.pct(example.share),"16.23%")
 for(const p of [q,{...q,ticker:"VOO"},{...q,ticker:"SMH"},{...q,ticker:"BTC",price:46205,kind:"数字资产"}]){
  for(const inside of [true,false]){
   const r=preview(p,"200.25",inside)
   assert.equal(r.problem,"")
   assert.equal(r.value,200.25)
   assert.equal(r.units,200.25/p.price)
   assert.ok(Math.abs(r.weights.reduce((t,x)=>t+x.after,0)-100)<1e-8)
   assert.ok(Math.abs(r.next-(m.sum([p,...portfolio.slice(1)],m.market)+(inside?0:200.25)))<1e-8)
  }
  assert.ok(preview(p,"300.01",true).problem)
  assert.ok(preview(p,"1.005").problem)
  assert.equal(preview(p,"0.25",false,false).value,p.price*.25)
  assert.ok(preview(p,"10",false,false).problem)
 }
 const stock={...q,ticker:"ABC",kind:"个股",price:110}
 assert.equal(preview(stock,"2").value,220)
 for(const bad of ["1.1","-1","0",""])assert.ok(preview(stock,bad).problem)
 console.log("Simulation checks passed")
}
{
 const start={...m.blank().plans.VOO,high:718.47,price:670.7,done:[true,true,false,false,false],
 trades:[{...buy,price:675},{...buy,price:635.125,slot:2},...[-2,-1,0].map(slot=>({...buy,slot}))]}
 const snapshot=structuredClone(start)
 for(const peak of [710,718.47,758.42]){
  const p=m.marketPlan("VOO",start,700,peak)
  assert.deepEqual(p.trades,start.trades)
 }
 const p=m.marketPlan("VOO",start,720,758.43)
 assert.deepEqual(p.trades.map(t=>t.slot),[2,2,-2,-1,0])
 assert.deepEqual(p.done,[false,true,false,false,false])
 assert.deepEqual(m.levelTotals(p).slice(0,2),[{count:0,paid:0},{count:2,paid:200}])
 assert.deepEqual(m.marketPlan("VOO",p,675,p.high).trades,p.trades)
 const later=m.marketPlan("VOO",p,800,1000)
 assert.deepEqual(later.trades.map(t=>t.slot),[5,5,-2,-1,0])
 assert.equal(later.trades[0].originalSlot,1)
 const restored=m.schema.parse({...m.blank(),plans:{VOO:later,QQQM:m.blank().plans.QQQM}})
 assert.equal(restored.plans.VOO.trades[0].originalSlot,1)
 assert.equal(m.securityHistory([],restored.plans,"VOO")[0].slot,1)
 const q={...start,high:314.12,trades:[{...buy,price:282}]}
 assert.equal(m.marketPlan("QQQM",q,300,320).trades[0].slot,1)
 assert.equal(m.marketPlan("QQQM",q,300,321).trades[0].slot,2)
 assert.deepEqual(start,snapshot)
 console.log("Peak migration tests passed")
}

{
 const {comparePerformance:compare}=load("app/benchmark.ts")
 const same=(actual,expected)=>assert(Math.abs(actual-expected)<1e-8,actual+" should equal "+expected)
 const a={date:"2025-08-30",total:1000,flow:1000,sp:100,ndx:200,etf:{day:"2025-08-29",voo:600,qqqm:250}}
 const b={date:"2025-09-02",total:1600,flow:500,sp:103,ndx:198,etf:{day:"2025-08-29",voo:600,qqqm:250}}
 const c={date:"2025-09-03",total:1340,flow:-100,sp:102,ndx:190,etf:{day:"2025-09-02",voo:606,qqqm:260}}
 const book=[a,b,c]
 const initial=structuredClone(book)
 assert.equal(compare([],"etf").ready,false)
 assert.equal(compare([a],"etf").points.length,0)
 const result=compare(book,"etf")
 assert(result.ready)
 assert.equal(result.external,400)
 assert.equal(result.transactions,2)
 same(result.points[0].portfolio,0)
 same(result.points[1].portfolio,10)
 same(result.points[1].sp,0)
 same(result.points[2].portfolio,-1)
 same(result.points[2].sp,1)
 same(result.points[2].ndx,4)
 const direct=compare(book,"index")
 same(direct.points.at(-1).portfolio,-1)
 same(direct.points.at(-1).sp,2)
 same(direct.points.at(-1).ndx,-5)
 // A missing quote in the middle does not erase the $500 external deposit.
 const gap=compare([a,{...b,etf:undefined},c],"etf")
 assert.equal(gap.points.length,2)
 same(gap.points.at(-1).portfolio,-1)
 const missing=compare([a,{...b,etf:undefined,flow:undefined},c],"etf")
 assert.equal(missing.problem.date,b.date)
 assert.equal(missing.ready,false)
 assert.equal(compare([a,{...b,needsFlow:true},c],"index").problem.reason,"flow")
 assert.equal(compare([a,{...b,total:100,flow:200}],"etf").problem.reason,"amount")
 assert.equal(compare([a,{...b,total:0,flow:-1000},c],"etf").problem.reason,"base")
 assert.equal(compare([a,{...b,etf:{...b.etf,day:"2025-08-28"}}],"etf").problem.reason,"ordering")
 assert.equal(compare([a,{...b,ndx:undefined}],"index").ready,false)
 assert.equal(compare([a,{...b,etf:undefined}],"etf").ready,false)
 same(compare([a,{...b,total:1500}],"etf").points.at(-1).portfolio,0)
 same(compare([a,{...b,total:750,flow:-250}],"etf").points.at(-1).portfolio,0)
 same(compare([a,{...b,total:0,flow:-1000}],"etf").points.at(-1).portfolio,0)
 const dates=["2024-02-28","2024-02-29","2024-03-10","2024-03-31"].map((date,i)=>({...a,date,total:1000+i,flow:0}))
 assert.equal(compare(dates,"index",1).first.date,"2024-02-29")
 assert.deepEqual(initial,book)
 const d={...data,snapshots:[a],fullHistory:[{date:"2025-08-30",total:2000}]}
 const prices=Object.fromEntries(data.positions.map(p=>[p.ticker,p.price]))
 const feed={date:m.today(),prices,missing:[],checked:Date.now()}
 const current=m.marked(d,feed)
 const latest=current.snapshots[1]
 assert.equal(latest.flow,0)
 assert.deepEqual(latest.etf,{day:m.today(),voo:prices.VOO,qqqm:prices.QQQM})
 assert.equal(m.marked(d,{...feed,missing:["NVDA"]}).snapshots[1].etf,undefined)
 assert.equal(m.marked(d,{...feed,prices:{...prices,QQQM:undefined}}).snapshots[1].etf,undefined)
 assert.equal(m.marked(d,{...feed,prices:{...prices,MSFT:1}}).snapshots[1].etf,undefined)
 assert.equal(m.marked(d,{...feed,date:a.date}).snapshots[1].etf,undefined)
 const legacy={...d,snapshots:[{date:"2025-08-30",total:m.sum(d.positions,m.market)}]}
 const oldFeed={...feed,date:"2025-08-29",checked:Date.parse("2025-08-30T01:00:00Z")}
 assert.equal(m.withBenchmark(legacy,feed),legacy)
 assert.equal(m.withBenchmark(legacy,{...oldFeed,checked:Date.now()}),legacy)
 assert.equal(m.withBenchmark(legacy,oldFeed).snapshots[0].etf.day,oldFeed.date)
 const withIndex={...current,snapshots:[a,{...latest,sp:130,ndx:200,flow:60}]}
 const markedAgain=m.marked(withIndex,feed)
 assert.deepEqual(markedAgain.snapshots,withIndex.snapshots)
 assert.deepEqual(markedAgain.fullHistory,d.fullHistory)
 assert.deepEqual(m.schema.parse(markedAgain).snapshots,markedAgain.snapshots)
 const costOnly=m.editPositions(withIndex,withIndex.positions.map(p=>p.ticker==="MSFT"?{...p,cost:535}:p),false)
 assert(!costOnly.snapshots.at(-1).needsFlow)
 const transfer=m.editPositions(withIndex,withIndex.positions.map(p=>({...p,account:"Another account"})),false)
 assert(!transfer.snapshots.at(-1).needsFlow)
 const purchase=m.editPositions(withIndex,withIndex.positions.map(p=>p.ticker==="VOO"?{...p,units:p.units+1}:p),false)
 assert.equal(purchase.snapshots[1].needsFlow,true)
 assert.equal(purchase.snapshots[1].flow,60)
 assert.equal(m.marked(purchase,feed).snapshots[1].needsFlow,true)
 assert.equal(compare(purchase.snapshots,"index").ready,false)
 const trade={round:1,date:m.today(),slot:1,units:.25,paid:150,price:600,account:withIndex.positions[0].account,included:true}
 assert.deepEqual(m.recordBuy(withIndex,"VOO",trade).snapshots,withIndex.snapshots)
 assert.equal(m.recordBuy(withIndex,"VOO",{...trade,included:false}).snapshots[1].needsFlow,true)
 assert.equal(m.schema.safeParse({...d,snapshots:[{...a,etf:{...a.etf,day:"2025-09-02"}}]}).success,false)
 assert.equal(m.schema.safeParse({...d,snapshots:[{...a,flow:NaN}]}).success,false)
 assert.equal(m.schema.safeParse({...d,snapshots:[{...a,etf:{...a.etf,voo:0}}]}).success,false)
 console.log("Benchmarks: linked returns, cash flows, date alignment, old snapshots, held positions, edits, incomplete feeds, dual sources and backups passed.")
}
// A quote refresh must reach each view, including rows selected before refresh.
// No account information or actual market requests are used in these fixtures.
{
 const {funds,initialFunds:{files},resolveLook,coverage}=fundsApi
 const close=(a,b)=>assert(Math.abs(a-b)<1e-7,a+' vs '+b)
 const look=resolveLook({},files)
 assert.deepEqual(funds.map(f=>[files[f].components.length,coverage(files[f]).toFixed(2)]),[[503,'99.86'],[101,'99.87'],[25,'99.91']])
 const manual={VOO:{date:'2026-11-03',components:[{ticker:'NVDA',weight:6}]}}
 assert.deepEqual(resolveLook(manual,files).VOO,manual.VOO)
 assert.equal(look.VOO.components.length,503)
 const positions=[
  {...data.positions[0],id:'a',units:1,price:500,account:'A'},
  {...data.positions[0],id:'b',units:1,price:500,account:'B'},
  {...data.positions[1],id:'c',units:4,price:250,account:'A'},
  {...data.positions[1],id:'d',ticker:'SMH',units:2,price:500,account:'B'},
  {...data.positions[5],id:'e',units:1,price:100,account:'A'},
  {...data.positions[9],id:'f',units:.01,price:50000,account:'A'}
 ]
 const base={...data,positions,look:{},fullHistory:[{date:"2026-11-01",total:3456}],snapshots:[]}
 const initial=JSON.stringify(base)
 const row=(ps,t='NVDA',weights=look)=>m.exposure(ps,weights).rows.find(r=>r.ticker===t)
 const check=(ps)=>{
   const {rows,uncovered}=m.exposure(ps,look)
   close(m.sum(rows,x=>x.value)+uncovered,m.sum(ps.filter(p=>['个股','指数基金'].includes(p.kind)),m.market))
   assert(!rows.some(x=>['AGPXX','BTC','USD','GOOG','VOO','QQQM','SMH'].includes(x.ticker)))
 }
 check(positions)
 const nv=row(positions)
 close(nv.direct,100)
 close(nv.indirect,266.1)
 assert.equal(nv.via.length,3)
 close(row(positions,'TSM').value,94)
 close(row(positions,'BRK.B').value,16.9)
 close(row(positions,'GOOGL').value,102.5)
 assert.equal(row(positions,'GOOGL').via.length,4)
 close(row(positions.filter(p=>p.account==='A')).value,185.15)
 close(row(positions,'NVDA',resolveLook(manual,files)).value,367.8)
 assert.equal(m.exposure(positions,{}).uncovered,3000)
 const {getDaily,latestAllowed}=mocks["../../massive"]
 const day=latestAllowed(Date.now())
 const bar=(T,c)=>({T,c,t:Date.parse(day+'T16:00:00Z')})
 const prices={VOO:600,QQQM:275,NVDA:120,SMH:510}
 const original=globalThis.fetch
 try{
  globalThis.fetch=async url=>{
   const ticker=url.split('/ticker/')[1]?.split('/')[0]
   return Response.json({ticker,adjusted:true,status:'OK',results:ticker?[bar(ticker,prices[ticker])]:[bar('NVDA',120),bar('SMH',510)]})
  }
  const {next,cache}=await getDaily("fixture",base,day)
  assert.deepEqual(cache.missing,[])
  const ps=next.positions
  check(ps)
  for(const p of ps)if(prices[p.ticker])assert.equal(p.price,prices[p.ticker])
  for(const ticker of ['VOO','QQQM'])assert.equal(next.plans[ticker].price,prices[ticker])
  close(row(ps).value,120+1200*.0583+1100*.056+1020*.1518)
  close(m.sum(ps,m.market),3940)
  close(next.snapshots.at(-1).total,3940)
  const updated=m.marked({...next,positions:ps.map(p=>p.ticker==="BTC"?{...p,price:60000}:p)},cache)
  close(updated.snapshots.at(-1).total,4040)
  assert.equal(updated.snapshots.length,1)
  assert.deepEqual(updated.fullHistory,base.fullHistory)
  close(row(updated.positions).value,row(ps).value)
  assert(m.ratio(row(ps).value,3940)>m.ratio(row(updated.positions).value,4040))
  assert.deepEqual((await getDaily("fixture",updated,day,cache)).next.snapshots,updated.snapshots)
  const pos=m.groups(ps).find(r=>r.ticker==='VOO')
  const sim=m.simulateOrder(ps,pos,true,false,'200')
  close(sim.units,200/600)
  close(sim.next,4140)
  close(m.sum(sim.weights,w=>w.after),100)
  const hit=m.affectedCompanies(ps,look,pos.kind,pos.ticker).find(x=>x.ticker==='NVDA')
  close(hit.value+sim.value*hit.weight,row(ps).value+11.66)
  close(m.affectedCompanies(ps,look,'个股','NVDA')[0].weight,1)
  assert.equal(JSON.stringify(base),initial)
  console.log('Live values: grouped accounts, quotes, indirect exposure, combined share classes, simulation, BTC denominator and static archive passed.')
 }finally{globalThis.fetch=original}
}
{
 const original=globalThis.fetch
 const {VOO,QQQM,SMH}=fundsApi.initialFunds.files
 const rows=(xs,render)=>xs.map(x=>'<tr>'+render(x).map(field=>'<td>'+field+'</td>').join('')+'</tr>').join('')
 const smh='Daily Holdings (%) as of 12/17/2026 <table><tr><th>Ticker</th><th>Name</th><th>% of Net Assets</th></tr>'+rows(SMH.components,x=>[x.ticker,'Company',x.weight])+'<tr><td>USD</td><td>Cash</td><td>.09</td></tr></table>'
 const backup='ETF holdings as of December 17, 2026<table><tr><th>Weight</th><th>Name</th><th>Ticker</th><th>ISIN</th></tr>'+rows(QQQM.components,x=>[x.weight+'%','Company',x.ticker,'US0000000000'])+'</table>'
 const issuer=(f,components=f.components)=>JSON.stringify({asOfDate:f.date,holdings:components.map(p=>({ticker:p.ticker,percentOfFund:p.weight}))})
 const read=fundServer.readDisclosure
 assert.deepEqual(read('SMH',smh,'issuer'),SMH)
 assert.deepEqual(read('QQQM',backup,'mirror'),QQQM)
 assert.deepEqual(read('VOO',issuer(VOO),'issuer'),{...VOO,source:'issuer'})
 assert.throws(()=>read('VOO',issuer(VOO,VOO.components.slice(0,100)),'issuer'))
 assert.throws(()=>read('VOO',issuer(VOO,[...VOO.components,VOO.components.at(-1)]),'issuer'))
 assert.throws(()=>read('VOO',issuer(VOO,VOO.components.map(x=>({...x,weight:x.weight/100}))),'issuer'))
 assert.throws(()=>read('SMH',smh.replace('2026','2999'),'issuer'))
 assert.throws(()=>read('SMH',smh.replace('12/17/2026',''),'issuer'))
 assert.throws(()=>read('QQQM',backup.replace('ETF holdings','News'),'mirror'))
 const vault=()=>db.prepare("SELECT version,payload FROM vault WHERE id=1").get()
 const before=vault()
 const release=()=>db.exec("DELETE FROM attempts WHERE slot='disclosures'")
 const send=async (action="funds.refresh")=>(await call({action})).json.disclosures
 user=null
 await call({action:"funds.refresh"},"",401)
 user=owner
 try{
  let count=0,backupOnly=false,headers=[]
  globalThis.fetch=async(url,init)=>{
   count++
   headers.push(Object.keys(init.headers))
   if(url.includes('vanguard.com'))return new Response(issuer(VOO))
   if(url.includes('invesco.com'))return backupOnly?new Response(null,{status:503}):Response.json({effectiveDate:QQQM.date,holdings:QQQM.components.map(x=>({ticker:x.ticker,percentageOfTotalNetAssets:x.weight}))})
   if(url.includes('vaneck.com'))return new Response(smh)
   if(url===fundsApi.mirrorUrls.QQQM)return new Response(backup)
   throw Error()
  }
  const first=await send('funds.open')
  assert.deepEqual(first.unavailable,[])
  assert.equal(count,3)
  assert.equal(first.files.QQQM.source,'issuer')
  assert(headers.every(h=>h.length===1&&h[0]==='Accept'))
  assert.deepEqual(await send('funds.open'),first)
  assert.equal((await send()).cooldown,true)
  assert.equal(count,3)
  release()
  backupOnly=true
  const failover=await send()
  assert.equal(count,7)
  assert.deepEqual(failover.unavailable,[])
  assert.equal(failover.files.QQQM.source,'issuer')
  release()
  globalThis.fetch=async url=>url.includes('vanguard.com')?new Response(issuer({...VOO,date:'2026-10-31'})):new Response(null,{status:502})
  const failure=await send()
  assert.deepEqual(failure.unavailable,['VOO','QQQM','SMH'])
  assert.deepEqual(failure.files,first.files)
  assert.deepEqual(vault(),before)
  console.log('ETF disclosures: parsing, credentials isolation, owner authorization, stale/partial/duplicate reports, fallback, caching and vault isolation passed.')
 }finally{globalThis.fetch=original}
}

// Broker-level valuations, including a legacy opening and a BTC-only screenshot.
{
 const prev="2026-12-20", date=m.today(), eq=data.positions.filter(p=>p.kind==="个股"||p.kind==="指数基金")
 const positions=[...eq,{...data.positions.at(-1),account:"欧易"}]
 const oldTotal=m.sum(positions,m.market)
 const totalOnly={date:"2026-12-19",total:oldTotal-100,flow:50}
 const last={date:prev,total:oldTotal,sp:140,flow:17,needsFlow:true}
 const stored={...m.blank(),brokerImport:"2026-12-16",positions,asOf:prev,snapshots:[totalOnly,last],fullHistory:[{date:prev,total:91000}]}
 const legacy=structuredClone(stored)
 const pre=m.withLastAccounts(stored)
 assert.deepEqual(stored,legacy)
 assert.equal(pre.snapshots[0].accounts,undefined)
 assert.equal(pre.snapshots[1].accounts.length,4)
 assert.equal(m.withLastAccounts({...stored,asOf:"2026-12-18"}).snapshots[1].accounts,undefined)
 assert.equal(m.withLastAccounts({...stored,positions:positions.slice(1)}).snapshots[1].accounts,undefined)
 const draft=JSON.stringify({date:stored.brokerImport,priceDate:"2026-12-18",rows:eq})
 const btc=JSON.stringify({date:"2026-12-18",units:0.1,price:50000,value:8100})
 const origins=m.accountOrigins(stored,draft,btc)
 assert.equal(origins.length,4)
 assert.equal(origins.find(o=>o.account==="OKX").value,5000)
 assert.equal(origins.find(o=>o.account==="Charles Schwab").date,"2026-12-19")
 assert.equal(m.accountOrigins(stored,"broken","{}").length,0)
 assert.equal(m.accountOrigins({...stored,brokerImport:undefined},draft).length,0)
 const ps=positions.map((p,i)=>({...p,price:p.price+i*5+1}))
 const fresh=m.marked({...pre,positions:ps})
 const repeated=m.marked({...fresh,positions:ps.map(p=>p.ticker==="BTC"?{...p,price:49000}:p)})
 assert.equal(repeated.snapshots.length,3)
 assert.deepEqual(repeated.snapshots[1],pre.snapshots[1])
 assert.deepEqual(m.valuationRows(repeated,undefined,origins),repeated.snapshots)
 assert.deepEqual(repeated.fullHistory,stored.fullHistory)
 assert.deepEqual(m.schema.parse(JSON.parse(JSON.stringify(repeated))).snapshots,repeated.snapshots)
 for(const account of ["嘉信理财","uSMART","复星证券","OKX"]){
   const rows=m.valuationRows(repeated,account,origins)
   assert.equal(rows.length,3)
   assert.equal(rows[0].origin.account,m.brokerLabel(account))
   assert.equal(rows[1].date,prev)
   assert.equal(rows[2].date,date)
   const amount=ps=>m.sum(ps.filter(p=>m.brokerLabel(p.account)===m.brokerLabel(account)),m.market)
   assert.equal(rows[1].total,amount(positions))
   assert.equal(rows[2].total,amount(repeated.positions))
   assert.equal(m.valuationRows(repeated,account).length,2)
   assert.equal(m.valuationRows(repeated,account,[{...rows[0].origin,date:prev}]).length,2)
 }
 assert.equal(m.valuationRows({...m.blank(),positions},"OKX").length,1)
 assert.equal(m.valuationRows(stored,"unknown").length,0)
 assert.deepEqual(m.accountValuesOf([{...eq[0],units:1,price:10,account:"嘉信"},{...eq[1],units:2,price:25,account:"Schwab"}]),[["Charles Schwab",60]])
 for(const accounts of [[["嘉信",40],["Schwab",60]],[["OKX",95]],[["OKX",-1],["A",101]],[["全部账户",100]]]){
   assert(!m.schema.safeParse({...stored,snapshots:[{date,total:100,accounts}]}).success)
 }
 const labels=JSON.parse(readFileSync("app/releases.json","utf8"))
 assert(labels.length>=36&&labels.every((r,i)=>r.version===i+1&&r.changes.length&&r.title&&r.date))
 user=null
 await call({action:"releases"},"",401)
 user=owner
 assert.deepEqual((await call({action:"releases"})).json.releases,labels)
 db.exec("SAVEPOINT curves")
 const priorBindings={...staging}
 delete staging.STRATEGY_LEDGER
 db.prepare("UPDATE vault SET payload=? WHERE id=1").run(JSON.stringify(stored))
 staging.BROKER_IMPORT_DRAFT=draft
 staging.BTC_IMPORT_DRAFT=btc
 const opening=(await call()).json
 assert.deepEqual(opening.origins,origins)
 assert.deepEqual(opening.portfolio,pre)
 assert.deepEqual(JSON.parse(db.prepare("SELECT payload FROM vault WHERE id=1").get().payload),stored)
 await call({action:"save",portfolio:repeated,version:opening.version})
 assert.deepEqual((await call()).json.portfolio,repeated)
 db.exec("ROLLBACK TO curves; RELEASE curves")
 delete staging.BROKER_IMPORT_DRAFT
 delete staging.BTC_IMPORT_DRAFT
 Object.assign(staging,priorBindings)
 console.log("Account curves: 4 brokers, new days, quote replacement, aliases, missing days, import anchors, total checks, owner-only release notes and save / restore passed.")
}

// V37. Use the real vault route against isolated in-memory SQLite, no live writes.
{
 const {postActivity:post,combinedBook,cashAt,tradingDay}=load("app/journal.ts")
 mocks["./benchmark"]=load("app/benchmark.ts")
 mocks["./sectors"]=load("app/sectors.ts")
 mocks["./returns"]=load("app/returns.ts")
 const {portfolioPeriod}=load("app/performance.ts")
 const {annualHistory,annualReport}=load("app/annual.ts")
 const {closedStocks}=load("app/closed.ts")
 const date=tradingDay(false),day=m.today(),yesterday=new Date(Date.parse(day)-86400000).toISOString().slice(0,10)
 const a="Charles Schwab",b="uSMART"
 const asset={account:"嘉信理财",ticker:"VOO",kind:"指数基金",units:2,price:500,cost:400,name:"VOO",id:"original"}
 const first={...m.blank(),positions:[asset],asOf:yesterday,snapshots:[{date:yesterday,total:1000}],fullHistory:[{date:yesterday,total:22880}]}
 const snapshot=structuredClone(first)
 const buy={id:"t1",ticker:"VOO",account:a,action:"buy",date,kind:"指数基金",units:.4,price:500,paid:200,slot:1,funding:"external"}
 const changed=post(first,buy)
 const last=d=>d.snapshots.at(-1)
 assert.deepEqual(first,snapshot)
 assert.equal(changed.positions.length,1)
 assert.equal(changed.positions[0].units,2.4)
 assert.equal(changed.positions[0].cost,1000/2.4)
 assert.equal(last(changed).flow,200)
 assert(!last(changed).needsFlow)
 assert.equal(last(changed).total,1200)
 assert.equal(portfolioPeriod(changed.snapshots).gain,0)
 assert.equal(m.levelTotals(changed.plans.VOO)[0].paid,200)
 const book=combinedBook([],changed.journal)
 assert.equal(book.length,1)
 assert.equal(m.securityHistory(book,changed.plans,"VOO").length,1)
 assert.deepEqual(combinedBook(book,changed.journal),book)
 assert.throws(()=>post(changed,buy))
 assert.throws(()=>post(changed,{...buy,id:"dup",account:"嘉信"}))
 assert.throws(()=>post(first,buy,book))
 // A fractional fill must only count once even if a broker rounds shares.
 const byAmount={...buy,id:"amount",price:600,units:200/600}
 const entered=post(first,byAmount)
 const rounded={...byAmount,id:"import",units:.3333}
 const fromFile=[["VOO",date,"嘉信理财",.3333,600,200,0,false]]
 assert.throws(()=>post(first,byAmount,fromFile),/已有相同成交/)
 assert.throws(()=>post(entered,rounded),/已有相同成交/)
 assert.throws(()=>m.recordBuy(entered,"VOO",{...rounded,round:1,included:true}),/已有相同成交/)
 assert.equal(m.securityHistory(fromFile,entered.plans,"VOO").length,1)
 assert.equal(combinedBook(fromFile,entered.journal).length,1)
 const extra=post(entered,{...byAmount,id:"another",paid:201,units:201/600})
 assert.equal(m.levelTotals(extra.plans.VOO)[0].count,2)
 assert.equal(last(extra).flow,401)
 assert.throws(()=>post(first,{...buy,funding:"cash"}),/现金不足/)
 const cash=(id,action,n,other)=>({id,account:a,date:day,ticker:"USD",kind:"现金",units:n,price:1,paid:n,action,other,funding:other?"cash":"external"})
 const funded=post(changed,cash("t2","deposit",500))
 const stock={id:"t3",account:a,action:"buy",date,kind:"个股",ticker:"MSFT",price:200,paid:400,units:2,funding:"cash"}
 const held=post(funded,stock)
 assert.equal(cashAt(held,"嘉信"),100)
 assert.equal(last(held).flow,700)
 assert.equal(last(held).total,1700)
 assert.equal(portfolioPeriod(held.snapshots).gain,0)
 const sell={...stock,id:"t4",action:"sell",units:1,price:240,paid:240}
 const reduced=post(held,sell)
 assert.equal(last(reduced).flow,700)
 assert.equal(cashAt(reduced,a),340)
 assert.equal(portfolioPeriod(reduced.snapshots).gain,40)
 const switched=post(reduced,{...stock,id:"t5",ticker:"AVGO",units:1,price:240,paid:240})
 assert.equal(cashAt(switched,a),100)
 assert.equal(last(switched).total,last(reduced).total)
 assert.equal(last(switched).flow,700)
 assert.equal(switched.positions.find(p=>p.ticker==="MSFT").cost,200)
 assert.throws(()=>post(switched,{...sell,id:"bad",units:2,paid:480}),/卖出数量/)
 const sold=post(switched,{...sell,id:"t6",price:178,paid:178,funding:"external"})
 assert.equal(last(sold).flow,522)
 assert.equal(portfolioPeriod(sold.snapshots).gain,18)
 const complete=combinedBook([],sold.journal)
 const realized=annualReport(annualHistory({data:sold,book:complete}),date.slice(0,4))
 assert.equal(realized.total,1800)
 assert.equal(closedStocks(sold,complete)[0].profit,18)
 const moved=post(sold,cash("t7","transfer",70,b))
 assert.equal(last(moved).flow,522)
 assert.equal(cashAt(moved,a),30)
 assert.equal(cashAt(moved,b),70)
 assert.equal(last(moved).total,last(sold).total)
 assert.throws(()=>post(moved,cash("bad","withdraw",31)))
 const withdrawn=post(moved,cash("t8","withdraw",30))
 assert.equal(last(withdrawn).flow,492)
 assert.equal(cashAt(withdrawn,a),0)
 const bitcoin={id:"t9",account:"OKX",action:"buy",date:day,kind:"数字资产",ticker:"BTC",price:50000,units:.00004,paid:2,funding:"external"}
 const final=post(withdrawn,bitcoin)
 assert.equal(last(final).flow,494)
 assert.equal(final.positions.find(p=>p.ticker==="BTC").units,.00004)
 assert.equal(last(final).total,1512)
 assert.equal(portfolioPeriod(final.snapshots).gain,18)
 assert.equal(final.snapshots.length,2)
 assert.deepEqual(final.fullHistory,snapshot.fullHistory)
 assert.equal(last(m.marked(final)).flow,494)
 assert.deepEqual(m.marked(final).journal,final.journal)
 const locked=post({...first,snapshots:[...first.snapshots,{date:day,total:1000,needsFlow:true,flow:30,sp:20,ndx:50}]},buy)
 assert.equal(last(locked).flow,230)
 assert.equal(last(locked).needsFlow,true)
 assert.equal(last(locked).ndx,50)
 const frozen=post({...first,positions:[{...asset,kind:"个股",ticker:"MSFT",cost:185}]},sell)
 assert.equal(annualReport(annualHistory({data:frozen,book:combinedBook([],frozen.journal)}),date.slice(0,4)).total,5500)
 assert.equal(m.schema.safeParse({...final,journal:[...final.journal,final.journal[0]]}).success,false)
 const restored=m.schema.parse(JSON.parse(JSON.stringify(final)))
 assert.deepEqual(restored.journal.length,9)
 user=owner
 db.exec("SAVEPOINT journal")
 const before=await call()
 await call({action:"save",version:before.json.version,portfolio:restored})
 await call({action:"save",version:before.json.version,portfolio:restored},"",409)
 assert.deepEqual((await call()).json.portfolio,restored)
 db.exec("ROLLBACK TO journal; RELEASE journal")
 mocks["./journal"]=load("app/journal.ts")
 const {revise,tierFor}=mocks["./revise"]=load("app/revise.ts")
 mocks["./annual"]=load("app/annual.ts")
 const {floating,capital,audit,ledger,total,dayCells,accountMatch}=load("app/ledger.ts")
 const from=(data,params={})=>({data,book:[],income:{asOf:day,rows:[]},archive:{trades:[],confirmed:{rows:[],asOf:day},featured:[]},seed:{trades:[],income:{rows:[],asOf:day},gaps:[]},...params})
 const simple=(t,patch={})=>({date:t.date,price:t.price,units:t.units,paid:t.paid,funding:t.funding,...patch})
 // A partial opening book cannot stand in for the cost of the whole position.
 const partialBuy=post({...first,positions:[{...asset,ticker:"MSFT",kind:"个股",units:10,cost:400}]},{...stock,units:1,paid:200,funding:"external"})
 const partialSold=post(partialBuy,{...sell,price:300,paid:300})
 const localAnnual=data=>annualReport(annualHistory({data,book:combinedBook([],data.journal)}),date.slice(0,4))
 assert.equal(localAnnual(partialSold).total,-8182)
 assert.equal(localAnnual(revise(partialSold,"t3",simple(partialBuy.journal[0],{paid:180,price:180}))).total,-8000)
 const copy=JSON.stringify(final)
 const updated=revise(final,"t1",simple(buy,{units:.6,paid:300,slot:2}))
 assert.equal(last(updated).flow,594)
 assert.equal(updated.positions.find(p=>p.ticker==="VOO").units,2.6)
 assert.equal(m.levelTotals(updated.plans.VOO)[0].count,0)
 assert.equal(m.levelTotals(updated.plans.VOO)[1].paid,300)
 assert.equal(tierFor(updated,updated.journal[0]).slot,2)
 assert.equal(portfolioPeriod(updated.snapshots).gain,18)
 assert.equal(updated.revisions.length,1)
 assert.equal(JSON.stringify(final),copy)
 const undone=revise(updated,"t1",null)
 assert.equal(undone.positions[0].cost,400)
 assert.equal(undone.positions[0].units,2)
 assert.equal(last(undone).flow,294)
 assert.deepEqual(undone.fullHistory,final.fullHistory)
 assert.equal(undone.plans.VOO.done[1],false)
 assert.equal(undone.revisions.length,2)
 assert.throws(()=>revise(final,"t2",null),/现金/)
 assert.throws(()=>revise(final,"t3",null),/卖出/)
 assert.throws(()=>revise(final,"t7",simple(final.journal[6],{paid:80,units:80})),/现金/)
 assert.throws(()=>revise(final,"missing",null))
 assert.throws(()=>revise(changed,"t1",null,book),/历史/)
 assert.throws(()=>revise({...changed,positions:[{...changed.positions[0],cost:500}]},"t1",null))
 const undoMove=revise(moved,"t7",null)
 assert.equal(cashAt(undoMove,a),100)
 assert.equal(cashAt(undoMove,b),0)
 const undoExit=revise(final,"t6",null)
 assert.equal(undoExit.positions.find(p=>p.ticker==="MSFT").units,1)
 assert.equal(undoExit.positions.find(p=>p.ticker==="MSFT").cost,200)
 assert.equal(last(undoExit).flow,672)
 const editCost=revise(final,"t3",simple(stock,{price:190,paid:380}))
 assert.equal(cashAt(editCost,a),20)
 assert.equal(editCost.journal[3].average,190)
 assert.equal(editCost.journal[5].average,190)
 assert.equal(portfolioPeriod(editCost.snapshots).gain,38)
 assert.equal(annualReport(annualHistory({data:editCost,book:combinedBook([],editCost.journal)}),date.slice(0,4)).total,3800)
 const undoDeposit=revise(editCost,"t8",null)
 assert.equal(cashAt(undoDeposit,a),50)
 const external=revise(held,"t3",simple(stock,{funding:"external"}))
 assert.equal(cashAt(external,a),500)
 assert.equal(last(external).flow,1100)
 const internal=revise(external,"t3",simple(stock))
 assert.equal(cashAt(internal,a),100)
 assert.equal(last(internal).flow,700)
 assert.equal(revise(final,"t9",null).positions.some(p=>p.ticker==="BTC"),false)
 assert.equal(revise({...changed,journal:[{...changed.journal[0],before:undefined}]},"t1",null).positions[0].units,2)
 const yesterdayPost={...changed,journal:[{...changed.journal[0],date:yesterday,posted:yesterday}],
  asOf:yesterday,snapshots:[{...last(changed),date:yesterday}],positions:[{...changed.positions[0],price:575}]}
 const past=revise(yesterdayPost,"t1",null)
 assert.equal(past.snapshots[0].total,1000)
 assert.equal(past.snapshots[0].accounts[0][1],1000)
 assert.equal(past.snapshots[0].flow,0)
 assert.equal(last(past).total,1150)
 const noPrice=revise({...yesterdayPost,snapshots:[{...last(yesterdayPost),marks:undefined}]},"t1",null)
 assert.equal(noPrice.snapshots[0].needsValue,true)
 assert.equal(noPrice.snapshots[0].total,1200)
 assert(portfolioPeriod(noPrice.snapshots).error)
 const floatingOf=d=>floating(d,ledger(from(d)))
 assert.equal(floatingOf(reduced).net,0)
 assert.equal(floatingOf({...reduced,positions:reduced.positions.map(p=>p.ticker==="MSFT"?{...p,price:230,cost:160}:p)}).net,30)
 assert.equal(floatingOf(sold).rows.some(r=>r.ticker==="MSFT"),false)
 assert.equal(floatingOf(first).net,null)
 const multiData={...m.blank(),positions:[["MSFT",48.94],["MSFT",33.23],["GOOGL",-15.66],["GOOGL",30.16]].map(([ticker,pnl],i)=>({...asset,id:String(i),account:i%2?"Fosun Wealth":"uSMART",ticker,kind:"个股",units:1,price:400,cost:400-pnl}))}
 const multiLedger=ledger(from(multiData,{book:multiData.positions.map(p=>[p.ticker,date,p.account,1,p.cost,p.cost,0,false])}))
 const mergedFloat=floating(multiData,multiLedger)
 assert.deepEqual(mergedFloat.rows.map(r=>[r.ticker,Math.round(r.amount*100)]),[["MSFT",8217],["GOOGL",1450]])
 assert.equal(Math.round(mergedFloat.net*100),9667)
 assert.equal(Math.round(floating(multiData,multiLedger,"uSMART").rows[1].amount*100),-1566)
 // V41. Reconcile the latest two actual valuations, including trades on the
 // valuation day. Missing per-security data never becomes a zero contribution.
 {
  const pulse=load("app/pulse.ts")
  const base=m.withLastAccounts(first).snapshots[0]
  const bridge=d=>({...d,snapshots:[base,...d.snapshots.slice(1)]})
  const delta=d=>pulse.lastChange(bridge(d))
  assert.equal(delta(changed).gain,0)
  assert.equal(delta(held).gain,0)
  assert.equal(delta(reduced).gain,40)
  assert.equal(delta(sold).gain,18)
  assert.equal(delta(sold).parts.find(p=>p.ticker==="MSFT").gain,18)
  assert.equal(delta(editCost).parts.find(p=>p.ticker==="MSFT").gain,38)
  assert.equal(delta(moved).gain,18)
  assert.equal(pulse.lastChange(bridge(moved),a).gain,18)
  assert.equal(pulse.lastChange(bridge(final),a).gain,18)
  assert.equal(delta(final).parts.find(p=>p.ticker==="BTC").gain,0)
  assert.equal(pulse.lastChange(changed).parts,undefined)
  assert.equal(delta(locked),undefined)
  assert.equal(pulse.lastChange(noPrice),undefined)
  const repriced=m.marked({...bridge(changed),positions:[{...changed.positions[0],price:525}]})
  assert.equal(pulse.lastChange(repriced).gain,60)
  assert.equal(pulse.lastChange(repriced).parts[0].gain,60)
  assert.equal(pulse.lastChange(repriced).rate,6)
  assert.equal(pulse.lastChange(repriced).title,"今日盈亏")
  assert.equal(pulse.lastChange({...repriced,snapshots:[{...base,date:"2025-01-01"},last(repriced)]}).title,"两期盈亏")
  assert.equal(pulse.lastChange({...repriced,positions:[asset]}),undefined)
  const opening={...multiData,asOf:yesterday,snapshots:[{date:yesterday,total:1600}]}
  const prior=m.withLastAccounts(opening)
  const movedPx=m.marked({...prior,positions:multiData.positions.map((p,i)=>({...p,price:[410,395,380,412][i]}))})
  assert.deepEqual(pulse.lastChange(movedPx).parts,[{ticker:"MSFT",gain:5},{ticker:"GOOGL",gain:-8}])
  assert.equal(pulse.lastChange(movedPx,b).gain,-10)
  assert.equal(pulse.lastChange(movedPx,"复星国际证券").gain,7)
  const reallocated=m.markEdit(prior,{...prior,positions:prior.positions.map((p,i)=>i?p:{...p,account:a})})
  assert.equal(pulse.lastChange(reallocated).gain,0)
  assert.equal(pulse.lastChange(reallocated,b),undefined)
  assert.equal(pulse.lastChange(reallocated,"Fosun Wealth").gain,0)
  assert(m.schema.safeParse(reallocated).success)
  const invalid={...base,accounts:[[a,800],[b,200]],lots:undefined}
  assert.equal(last(m.withLastAccounts({...first,snapshots:[invalid]})).lots,undefined)
  const before=structuredClone(prior)
  const saved=m.marked({...prior,snapshots:[{...base,date:"2025-01-01"},...prior.snapshots]})
  assert.equal(saved.snapshots.filter(s=>s.lots).length,2)
  assert.deepEqual(prior,before)
  assert.deepEqual(first,snapshot)

  const rows=[{date:"2025-12-31",total:100},{date:"2026-01-01",total:160,flow:50},
   {date:"2026-01-31",total:128,flow:0},{date:"2026-02-28",total:140.8,flow:0}]
  const january=pulse.monthsOf(rows).get("2026-01")
  assert.equal(january.partial,false)
  assert.equal(january.gain,-22)
  assert(Math.abs(january.rate+12)<1e-9)
  assert(Math.abs(pulse.monthsOf(rows).get("2026-02").rate-10)<1e-9)
  assert.equal(pulse.monthsOf(rows.slice(1)).get("2026-01").partial,true)
  assert.equal(pulse.monthsOf([rows[1],rows[3]]).size,0)
  assert.equal(pulse.monthsOf([rows[1],{...rows[2],needsFlow:true}]).size,0)
  assert.equal(pulse.monthsOf([rows[0],{...rows[1],needsFlow:true},rows[2]]).get("2026-01").partial,true)
  const dd=pulse.drawdown(rows)
  assert(Math.abs(dd.worst+20)<1e-9&&Math.abs(dd.current+12)<1e-9)
  assert.equal(dd.top,"2026-01-01")
  assert.equal(dd.low,"2026-01-31")
  assert.equal(pulse.drawdown([rows[0],{...rows[1],needsFlow:true},...rows.slice(2)]).partial,true)
  assert.equal(pulse.drawdown([{date:yesterday,total:20},{date:day,total:120,flow:100}]).worst,0)
  assert.equal(pulse.drawdown([rows[0]]),undefined)
  const cycle=[["MSFT","2025-10-03",b,2,200,400,0,false],["MSFT","2025-10-04",b,2,205,410,1,false],
   ["MSFT","2025-11-05",b,2,205,410,0,false],["MSFT","2025-12-02",b,1,205,205,1,false],
   ["MSFT","2025-12-05","Fosun Wealth",1,205,205,0,false]]
  const duration=(positions,history=cycle)=>pulse.durations(positions,prior,history)[0]
  assert.equal(duration(prior.positions.slice(0,2)).from,"2025-11-05")
  assert.equal(duration(prior.positions.slice(1,2)).from,"2025-12-05")
  assert.equal(duration(prior.positions.slice(0,2),[]).days,null)
  console.log("V41: daily P&L, merged contributions, transfers, reconciliation, monthly returns, drawdown and holding cycles passed.")
 }
 const cap=capital(final)
 assert.deepEqual([cap.added,cap.removed,cap.net,cap.extra],[702,208,494,0])
 assert.equal(capital(final,"2001").known,false)
 assert.equal(capital({...changed,snapshots:[{...last(changed),flow:202}]}).extra,2)
 assert.equal(capital(locked).unknown,1)
 const div=[day,"MSFT",a,"dividend",125]
 const inputs=from(final,{income:{asOf:day,rows:[div]},seed:{income:{asOf:day,rows:[div]},trades:[],gaps:[]}})
 const result=ledger(inputs)
 assert.equal(result.rows.length,10)
 assert.equal(total(result.rows,"买入"),842)
 assert.equal(total(result.rows,"股息"),1.25)
 assert.equal(total(result.rows,"卖出"),418)
 assert.equal(result.rows.filter(r=>accountMatch(r,b)).length,1)
 assert.equal(ledger(from(entered,{book:fromFile})).rows.length,1)
 assert.equal(dayCells("2024-02").at(-1),"2024-02-29")
 assert.equal(dayCells("2026-12")[1],"2026-12-01")
 const report=audit(inputs,result)
 assert.equal(report.length,4)
 assert.equal(report[2].ok,true)
 assert.equal(report[0].ok,false)
 const bad={...final,positions:final.positions.map(p=>({...p,cost:p.kind==="现金"?1:990}))}
 assert.equal(audit(from(bad),ledger(from(bad)))[2].ok,false)
 assert.equal(copy,JSON.stringify(final))
 db.exec("SAVEPOINT revisions")
 const previous=await call()
 await call({action:"save",version:previous.json.version,portfolio:undone})
 await call({action:"save",version:previous.json.version,portfolio:updated},"",409)
 assert.deepEqual((await call()).json.portfolio,JSON.parse(JSON.stringify(undone)))
 db.exec("ROLLBACK TO revisions; RELEASE revisions")
 console.log("V38 passed: edit, cancel, subsequent sales, closure, cash, tiers, calendar, audit, capital, dated marks, prior data, conflict and backup.")
 console.log("V37 passed: funding, account transfers, sale proceeds, stocks/ETF/BTC, duplicate protection, gain, tiers, unchanged monthly ledger, backup, versioned vault.")
}
db.close()

// v30 risk, flows and diagnostics. Use a deterministic portfolio so expected
// results can be recomputed without network access or private holdings.
{
 mocks["./sectors"]=load("app/sectors.ts")
 mocks["./returns"]=load("app/returns.ts")
 mocks["./benchmark"]=load("app/benchmark.ts")
 mocks["./massive"]=mocks["../../massive"]
 mocks["./funds"]=fundsApi
 const {portfolioRisk,stressTest,chipKey,unknown}=mocks["./risk"]=load('app/risk.ts')
 const {allFund,contributions}=mocks["./attribution"]=load('app/attribution.ts')
 const {dataHealth}=load('app/diagnostics.ts')
 const positions=[
  {...data.positions[0],units:1,price:1000,cost:900,account:"A"},
  {...data.positions[1],units:1,price:500,cost:550,account:"B"},
  {...data.positions[5],units:1,price:200,cost:160,account:"A"},
  {...data.positions[5],units:1,price:200,cost:170,account:"B",id:"b"},
  {...data.positions[7],units:100,account:"A"},
  {...data.positions[9],units:.01,price:50000,cost:60000,account:"C"}
 ]
 const f=(list)=>({date:"2026-12-15",components:list.map(([ticker,weight])=>({ticker,weight}))})
 const look={VOO:f([["NVDA",10],["GOOG",5],["GOOGL",5],["AAPL",70]]),QQQM:f([["NVDA",20],["TSM",20],["UNKNOWN",10],["MSFT",50]])}
 const d={...data,positions,look,entries:[["2026-09-01","NVDA","A","dividend",153]],snapshots:[],fullHistory:[{date:"2026-10-01",total:4242}]}
 const before=JSON.stringify(d)
 const near=(a,b)=>assert(Math.abs(a-b)<1e-6,a+' vs '+b)
 const r=portfolioRisk(positions,look)
 near(r.total,2500)
 near(r.allocated,r.total)
 near(r.chip.value,700)
 near(r.chip.direct,400)
 near(r.chip.via,300)
 near(r.unresolved,150)
 near(r.targets.get("asset:GOOGL").value,100)
 assert(!r.targets.has('asset:GOOG'))
 assert(!r.targets.has('asset:USD'))
 near(portfolioRisk(positions.filter(x=>x.account==="A"),look).chip.value,300)
 const shock=(key,drop)=>({key,drop})
 const sector=shock(chipKey,20),nv=shock("asset:NVDA",30),btc=shock("asset:BTC",50),voo=shock("fund:VOO",10)
 near(stressTest(r,[sector]).loss,140)
 near(stressTest(r,[nv]).loss,180)
 near(stressTest(r,[btc]).percent,10)
 near(stressTest(r,[btc,nv]).after,2070)
 near(stressTest(r,[voo]).loss,100)
 const mixed=stressTest(r,[sector,voo,nv])
 assert(mixed.overlap)
 near(mixed.loss,100+500*.3+100*.2)
 near(stressTest(r,[nv,voo,sector]).loss,mixed.loss)
 near(m.sum(mixed.sources,x=>x[1]),mixed.loss)
 near(stressTest(r,[shock("asset:NVDA",0),sector]).loss,20)
 near(stressTest(r,[...r.targets.keys()].map(k=>shock(k,100))).after,100)
 assert.equal(stressTest(r,[nv,nv]),null)
 for(const bad of [-1,101,Infinity,NaN])assert.equal(stressTest(r,[shock(chipKey,bad)]),null)
 assert.equal(stressTest(r,[]),null)
 assert.equal(stressTest(r,[shock("asset:NOPE",10)]),null)
 const raw=portfolioRisk(positions,{})
 near(raw.allocated,2500)
 near(raw.unresolved,1500)
 near(raw.chip.value,400)
 const changed=positions.map(p=>({...p,price:p.ticker==="VOO"?1100:p.ticker==="BTC"?55000:p.price}))
 const next=portfolioRisk(changed,look)
 near(next.total,2650)
 near(stressTest(next,[sector]).loss,142)
 near(stressTest(next,[btc]).loss,275)
 const realLook=fundsApi.resolveLook({},fundsApi.initialFunds.files)
 const three=[...positions,{...positions[0],ticker:"SMH",price:500}]
 const full=portfolioRisk(three,realLook)
 near(full.total,full.allocated)
 assert(!full.buckets.some(b=>b.name===unknown))
 near(full.targets.get("asset:NVDA").value,400+58.3+28+75.9)
 const smh=portfolioRisk([three.at(-1)],realLook)
 near(smh.chip.value,500*(.9991-(realLook.SMH.components.filter(p=>["CDNS","SNPS"].includes(p.ticker)).reduce((n,p)=>n+p.weight,0))/100))
 const income={asOf:"2026-12-15",rows:[["2026-09-01","NVDA","A","dividend",153],["2026-11-20","SGOV","B","closed",100]]}
 const rep=contributions(positions,d,undefined,income)
 near(rep.byKind.find(x=>x.kind==="个股").pnl,70)
 near(rep.byKind.find(x=>x.kind==="指数基金").pnl,50)
 near(rep.unrealized.find(x=>x.label==="BTC").value,-100)
 near(rep.dividend[0].value,1.53)
 near(rep.closed[0].value,1)
 const scoped=contributions(positions.filter(x=>x.account==="A"),d,undefined,income,"A")
 assert.equal(scoped.closed.length,0)
 near(scoped.unrealized.find(x=>x.label==="NVDA").value,40)
 const missingCost=contributions(positions.map(x=>x.id==="b"?{...x,cost:0}:x),d,undefined,income)
 assert.equal(missingCost.unrealized.find(x=>x.label==="NVDA").value,null)
 assert.equal(missingCost.byKind.find(x=>x.kind==="个股").pnl,null)
 near(contributions(changed,d,undefined,income).byKind.find(x=>x.kind==="指数基金").pnl,150)
 const snap=(date,total,voo,qqqm,flow=0)=>({date,total,flow,etf:{day:date,voo,qqqm}})
 const a=snap("2026-09-01",1000,100,120),b=snap("2026-11-02",1360,120,115,240),c=snap("2026-11-30",1720,150,130,-100)
 near(allFund([a,b,c]).value,1700)
 near(allFund([a,b,c]).difference,20)
 near(allFund([a,b,c],0,"qqqm").value,(1000/120+240/115)*130-100)
 near(allFund([a,b,c],1).value,1360/120*150-100)
 assert(allFund([a,b,{...c,needsFlow:true}]).error)
 assert(allFund([a,{...b,etf:undefined},c]).error)
 near(allFund([a,{...b,etf:undefined,flow:0},c]).value,1400)
 assert(allFund([a]).error)
 assert(allFund([a,{...b,flow:-2000}]).error)
 const state={state:fundsApi.initialFunds,busy:false,error:false}
 const checks={feed:{connected:true,date:"2026-12-18",prices:{NVDA:200,VOO:1000},missing:["QQQM"]},btcStatus:"",btcBusy:false,checkingMarket:false}
 const health=dataHealth(positions,d,r,look,state,checks,rep)
 // A net-matched partial sale and the approved broker adjustment are not
 // warnings. Keep the review for changed quantities and unrelated accounts.
 const stock={...positions[2],account:"盈立证券",units:3}
 const etf={...positions[0],ticker:"SMH",account:"盈立证券",units:1.2001}
 const tx=[
  [stock.ticker,"2025-11-10","盈立",3,175,525,0,false],
  [stock.ticker,"2026-04-07","盈立",4,175,700,0,false],
  [stock.ticker,"2026-04-10","uSMART",1,200,200,1,false],
  [stock.ticker,"2026-04-11","嘉信",1,200,200,0,false],
  ["SMH","2026-04-07","盈立",1.2,250,300,0,false]
 ]
 const ledger={asOf:income.asOf,rows:[["2025-12-01",stock.ticker,"盈立","closed",100]]}
 const inspect=(items,book=tx,source=ledger)=>{
  const report=contributions(items,d,book,source)
  return dataHealth(items,d,portfolioRisk(items,look),look,state,checks,report).find(x=>x.name==="成本与成交")
 }
 const snapshot=JSON.stringify([stock,etf,tx,ledger])
 const accepted=inspect([stock,etf])
 assert.equal(accepted.status,"ok")
 assert.equal(accepted.state,"正常")
 assert(accepted.detail.includes("SMH")&&accepted.detail.includes("券商"))
 assert(!/待核|待拆分/.test(accepted.detail))
 assert.equal(inspect([stock,{...stock,account:"嘉信",units:1}]).status,"ok")
 assert.equal(inspect([{...stock,units:4}]).status,"warn")
 assert.equal(inspect([{...stock,cost:0}]).status,"warn")
 assert.equal(inspect([etf],[]).status,"warn")
 assert.equal(inspect([{...etf,units:1.2}]).status,"ok")
 for(const units of [1.1999,1.2002,1.3])assert.equal(inspect([{...etf,units}]).status,"warn")
 assert.equal(inspect([{...etf,account:"嘉信"}],[["SMH","2026-04-07","嘉信",1.2,250,300,0,false]]).status,"warn")
 assert.equal(inspect([etf],[["SMH","2026-12-19","盈立",1.2,250,300,0,false]]).status,"warn")
 assert.equal(inspect([{...etf,units:1.7001}],[...tx,["SMH","2026-12-19","盈立",.5,250,125,0,false]]).status,"ok")
 assert.equal(inspect([stock,etf],tx,{...ledger,rows:[...ledger.rows,["2026-09-01","NVDA","A","dividend",154]]}).status,"warn")
 assert.equal(JSON.stringify([stock,etf,tx,ledger]),snapshot)
 console.log("Holdings: broker quantities, sale netting, broker split, new cycle, mismatches, conflicts and no writes passed.")
 assert(health.some(x=>x.status==="warn"&&x.detail.includes("QQQM")))
 assert(health.some(x=>x.name.includes("OKX")&&x.status==="warn"))
 assert(health.some(x=>x.name.includes("业绩")&&x.state==="积累中"))
 assert(health.some(x=>x.detail.includes("UNKNOWN")))
 const issues=dataHealth(three,{...d,look:{},snapshots:[a,{...b,needsFlow:true}]},full,realLook,{...state,error:true},checks,rep)
 assert.equal(issues.filter(x=>x.state==="沿用旧值").length,3)
 assert(issues.some(x=>x.date===b.date&&x.status==="warn"))
 assert.equal(JSON.stringify(d),before)
 console.log("Risk: industry, 3 ETFs, classes, scenarios, priority, cash floor, revaluation, contributions, missing inputs, ETF replay, health and no writes passed.")
}

{
 const near=(x,y,eps=1e-7)=>assert(Number.isFinite(x)&&Math.abs(x-y)<eps,x+" != "+y)
 const {portfolioPeriod,moneyReturn}=load("app/performance.ts")
 const {tradeInputs}=load("app/matched.ts")
 const {contributions}=mocks["./attribution"]
 const {fundPath,snapshotInputs}=mocks["./benchmark"]
 const first="2025-01-01",mid="2025-07-02",end="2026-01-01"
 const start={date:first,total:1000,flow:1000}
 const add={date:mid,total:1600,flow:500}
 const withdraw={date:end,total:1340,flow:-100}
 const p=portfolioPeriod([start,add,withdraw])
 near(p.twr,-1);near(p.gain,-60);near(p.net,400)
 assert.equal(p.legs.length,3)
 near(1000*Math.pow(1+p.weighted.annual/100,1)+500*Math.pow(1+p.weighted.annual/100,183/365),1440)
 near(p.weighted.period,p.weighted.annual)
 const inputs=[{date:first,amount:1000},{date:mid,amount:500},{date:end,amount:-100}]
 const terminal=1100+500*Math.pow(1.1,183/365)-100
 near(moneyReturn(inputs,end,terminal).annual,10)
 near(moneyReturn([{date:first,amount:1000}],"2025-01-02",1001).annual,100*(Math.pow(1.001,365)-1))
 near(moneyReturn([{date:"2024-01-01",amount:1000}],first,1250).annual,100*(Math.pow(1.25,365/366)-1))
 near(moneyReturn([{date:first,amount:1000},{date:first,amount:-50}],end,950).annual,0)
 near(moneyReturn([{date:first,amount:1000},{date:mid,amount:-300},{date:end,amount:250}],end,950).annual,0)
 near(moneyReturn([{date:first,amount:100},{date:end,amount:-120}],end,0).annual,20)
 near(portfolioPeriod([start,{...add,total:1500},{...withdraw,total:1400}]).weighted.period,0)
 near(portfolioPeriod([start,{...add,total:1500},{...withdraw,total:1400}]).twr,0)
 near(portfolioPeriod([start,{...withdraw,total:0,flow:-1000}]).twr,0)
 assert.equal(moneyReturn([{date:first,amount:100}],end,0).annual,null)
 assert.equal(moneyReturn([{date:first,amount:100}],first,100).annual,null)
 // Multiple IRRs (10% & 20%) do not have a unique answer.
 assert.equal(moneyReturn([{date:"2023-02-01",amount:100},{date:"2024-02-01",amount:-230},{date:"2025-01-31",amount:132}],"2025-01-31",0).annual,null)
 assert.equal(portfolioPeriod([start,{...add,needsFlow:true},withdraw]).date,mid)
 assert.equal(portfolioPeriod([start,{...add,flow:undefined},withdraw]).date,mid)
 assert(portfolioPeriod([start,add,withdraw],1).error)
 assert(portfolioPeriod([start,{...add,total:0,flow:-1000},withdraw]).error)
 assert.equal(portfolioPeriod([start,{...add,total:10}]).date,mid)
 const quotes=[[100,50],[125,40],[105,47]]
 const s=[start,add,withdraw].map((r,i)=>({...r,etf:{day:r.date,voo:quotes[i][0],qqqm:quotes[i][1]}}))
 const snapshots=snapshotInputs(s)
 near(fundPath(snapshots,"voo").value,(10+500/125)*105-100)
 near(fundPath(snapshots,"qqqm").value,(20+500/40)*47-100)
 assert(snapshotInputs([s[0],add,s[2]]).error)
 const stock={...data.positions[5],units:2,price:150,cost:130,account:"盈立证券"}
 const etf={...data.positions[0],units:1,price:105,cost:125,account:"嘉信理财"}
 const crypto={...data.positions[9],units:.01,price:20000,cost:30000}
 const portfolio={...m.blank(),positions:[stock,etf,crypto],snapshots:s,fullHistory:[{date:first,total:999999}]}
 const book=[["NVDA",first,"uSMART",3,100,300,0,false],["NVDA",mid,"uSMART",1,110,110,1,false],
  ["VOO",first,"uSMART",1,100,100,0,false],["VOO",mid,"uSMART",1,125,125,1,true],["VOO",mid,"嘉信",1,125,125,0,true],
  ["AXP",first,"嘉信",1,90,90,0,false],["AXP",mid,"嘉信",1,80,80,1,false]]
 const income={asOf:end,rows:[[mid,"VOO","uSMART","transfer",2500],[mid,"NVDA","uSMART","dividend",153],[mid,"AXP","嘉信","closed",-1000]]}
 const feed={date:end,closes:{[first]:quotes[0],[mid]:quotes[1],[end]:quotes[2]},prices:{NVDA:150,VOO:105,QQQM:47}}
 const props={data:portfolio,book,feed,income}
 const saved=structuredClone(props)
 const stocks=tradeInputs(props,false)
 assert.deepEqual(stocks.symbols,["NVDA","AXP"])
 assert.equal(stocks.legs.length,4)
 near(stocks.actual,300)
 near(fundPath(stocks,"voo").value,(390/100-190/125)*105)
 near(fundPath(stocks,"qqqm").value,(390/50-190/40)*47)
 const single=tradeInputs(props,false,"NVDA")
 near(single.actual,300)
 assert.deepEqual(single.symbols,["NVDA"])
 near(fundPath(single,"voo").value,(3-110/125)*105)
 const both=tradeInputs(props,true)
 assert.equal(both.legs.length,5)
 assert.equal(both.migrations,2)
 near(both.actual,405)
 near(fundPath(both,"voo").value,(490/100-190/125)*105)
 const report=contributions(portfolio.positions,portfolio,book,income)
 const find=(symbol)=>report.combined.find(x=>x.label===symbol)
 near(find("NVDA").value,111.53) // 300 + 110 - 300 + 1.53. Ignore broker cost 130.
 near(find("VOO").value,5) // new cycle plus confirmed exit, no repeated sale
 near(find("AXP").value,-10)
 near(find("BTC").value,-100)
 near(contributions([stock],portfolio,book,income,"盈立证券").combined[0].value,111.53)
 const moved={...portfolio,positions:[{...stock,price:160},etf,crypto]}
 near(tradeInputs({...props,data:moved,feed:{...feed,prices:{...feed.prices,NVDA:160}}},false).actual,320)
 near(contributions(moved.positions,moved,book,income).combined.find(x=>x.label==="NVDA").value,131.53)
 assert(tradeInputs({...props,feed:null},true).error)
 assert(tradeInputs({...props,feed:{...feed,closes:{[end]:quotes[2]}}},true).error)
 const missing=tradeInputs({...props,data:moved},false)
 assert(!missing.symbols.includes("NVDA")&&missing.notes.join().includes("NVDA"))
 const noHistory={...portfolio,positions:[{...stock,units:30}]}
 assert.equal(contributions(noHistory.positions,noHistory,book,income).combined.find(x=>x.label==="NVDA").value,null)
 assert(!tradeInputs({...props,data:noHistory},false).symbols.includes("NVDA"))
 const fail=fundPath({...stocks,legs:[stocks.legs[0],{...stocks.legs[2],amount:-5000}]},"voo")
 assert(fail.error)
 assert.deepEqual(props,saved)
 console.log("Returns: linked TWR, irregular XIRR, withdrawals, multiple roots, exact ETF replay, corporate exits, partial sales, live revaluation, mask-safe data, missing coverage and immutability passed.")
}

{
 const positions=[["OKX",1,20],["嘉信理财",1,30],["盈立证券",2,18],["复星证券",1,10],["uSMART",1,5]]
  .map(([account,units,price])=>({...data.positions[0],account,units,price}))
 const before=structuredClone(positions)
 const ranked=m.accountAllocations(positions)
 assert.deepEqual(ranked.map(x=>[x.name,x.value]),[["uSMART",41],["Charles Schwab",30],["OKX",20],["Fosun Wealth",10]])
 assert.deepEqual(positions,before)
 const updated=m.accountAllocations([{...positions[0],price:50},...positions.slice(1)])
 assert.equal(updated[0].name,"OKX")
 assert.equal(updated[0].index,ranked[2].index)
 assert.deepEqual(m.accountAllocations([]),[])
 const {closedStocks}=load("app/closed.ts")
 const start="2025-03-01",middle="2025-03-25",last="2025-04-20",later="2025-05-07"
 const a="盈立证券",b="嘉信理财"
 const lot=(ticker,date,qty,price,sell=0,account=a,transfer=false)=>[ticker,date,account,qty,price,qty*price,sell,transfer]
 const book=[
  lot("AMD",last,3,30,1),lot("AMD",start,2,20),lot("AMD",middle,1,35),
  lot("AXP",start,1,30),lot("AXP",last,1,41,1,"uSMART"),
  lot("ORCL",start,1,10),lot("ORCL",later,1,9.995,1),
  lot("NVDA",start,4,40),lot("NVDA",last,1,41,1),
  lot("TSM",last,2,9,1),lot("GOOGL",start,2,50),lot("GOOGL",middle,2,55,1,b),
  ...["SGOV","SMH","VOO","BTC","QQQM","MSFT","TSLA"].flatMap(t=>[lot(t,start,1,40),lot(t,last,1,42,1)]),
  lot("AVGO",start,1,30),lot("AVGO",last,1,32,1,a,true)]
 const d={...m.blank(),positions:[{...data.positions[0],ticker:"MSFT",account:b,kind:"个股"}]}
 const income={asOf:later,rows:[[later,"ORCL","uSMART","closed",-1],[last,"AMD",a,"dividend",500]]}
 const frozen={trades:book.slice(0,3),confirmed:{rows:[],asOf:later},featured:["AXP","AMD","ORCL"]}
 const original=structuredClone({d,book,income,frozen})
 const main=closedStocks(d,book,income,frozen)
 assert.deepEqual(main.map(x=>x.ticker),["ORCL","AMD","AXP","TSLA"])
 assert.equal(main[0].profit,-.01)
 assert(main[0].confirmed)
 assert.equal(main[1].profit,15)
 assert.equal(main[1].rate,20)
 assert.deepEqual(main[1].trades.map(t=>t[1]),[start,middle,last])
 assert.equal(main[2].profit,11)
 assert.equal(closedStocks(d,undefined,undefined,frozen)[0].rate,20)
 assert.equal(closedStocks(d,book,income,frozen,b).length,0)
 assert.equal(closedStocks(d,book,income,frozen,"uSMART").length,4)
 assert.deepEqual(closedStocks(d),[])
 const multi=[lot("AMD",start,3,10),lot("AMD",middle,1,20,0,b),lot("AMD",last,3,15,1)]
 assert.equal(closedStocks(d,multi,undefined,undefined,a).length,0)
 multi.push(lot("AMD",later,1,16,1,b))
 assert.equal(closedStocks(d,multi)[0].profit,11)
 const transfer={asOf:later,rows:[[last,"AMD",a,"transfer",500]]}
 assert.equal(closedStocks(d,multi,transfer).length,0)
 assert.equal(closedStocks(d,multi,undefined,undefined,b)[0].profit,-4)
 const reentry=[lot("AXP",start,1,1),lot("AXP",middle,1,2,1),lot("AXP",last,1,2),lot("AXP",later,1,1,1)]
 assert.deepEqual(closedStocks(d,reentry).map(r=>r.profit),[-1,1])
 assert.deepEqual({d,book,income,frozen},original)
 console.log("Account ranks and private stock exits: live weights, matching, prices, confirmed results, repeated cycles, scope, transfers, omissions and immutability passed.")
}

{
 const {annualHistory,annualReport}=load("app/annual.ts")
 const a="盈立证券",b="嘉信理财",p="2024-11-04",q="2024-12-02",r="2025-01-13",s="2025-01-28",u="2025-02-07"
 const lot=(d,n,price,sell=0,t="TSM",broker=a,transfer=false)=>[t,d,broker,n,price,n*price,sell,transfer]
 const journal=[lot(p,2,100),lot(q,2,90),lot(r,2,110,1),lot(s,1,110),lot(u,1,120,1),
  lot(q,4,70,0,"TSM",b),lot(u,1,45,1,"TSM",b),lot(p,2,80,0,"VOO"),lot(s,2,90,1,"VOO",a,true),lot(s,3,60,0,"VOO",b,true)]
 const income={asOf:u,rows:[[s,"VOO","uSMART","transfer",2012],[s,"V",a,"dividend",489],[p,"V",a,"dividend",78]]}
 const data={...m.blank(),entries:[[s,"V","uSMART","dividend",489],[u,"V",b,"dividend",100]]}
 const seed={trades:journal,income,gaps:[["2024","SGOV",2]]}
 const archive={trades:[],confirmed:{asOf:u,rows:[]},featured:[]}
 const base={data,seed,book:journal,income,archive}
 const snapshot=structuredClone(base)
 const report=(overrides={},y="2025")=>annualReport(annualHistory({...base,...overrides}),y)
 const all=report()
 assert.deepEqual(all.groups.map(g=>g.cents),[2500,2012,589])
 assert.equal(all.confirmed,2601)
 assert.equal(all.total,5101)
 assert.equal(all.partial,false)
 assert.equal(report({account:"uSMART"}).total,7501)
 assert.equal(report({account:b}).total,-2400)
 assert.equal(report({account:"OKX"}).total,null)
 assert.equal(report({},"2024").total,78)
 assert.equal(report({},"2024").partial,true)
 assert.equal(report({book:journal.slice().reverse()}).total,all.total)
 assert.equal(report({data:{...data,positions:[{...m.example().positions[2],price:30600,units:50,cost:6}]}}).total,all.total)
 assert.equal(report({book:undefined,income:undefined}).total,all.total)
 assert.equal(report({book:undefined}).partial,true)
 assert.deepEqual(base,snapshot)
 const basic=(book,rows=[],year="2025")=>report({data:m.blank(),book,seed:{...seed,trades:[],income:{asOf:u,rows:[]},gaps:[]},income:{asOf:u,rows}},year)
 const close=[lot(p,10,10),lot(r,3,12,1),lot(u,7,9,1)]
 const same=basic(close,[[u,"TSM",a,"closed",-99]])
 assert.equal(same.total,-99);assert.equal(same.estimated,null);assert.equal(same.rows.length,1)
 assert.equal(same.rows[0].fills.length,2)
 const cross=[lot(p,10,10),lot(q,3,12,1),lot(u,7,9,1)]
 const posted=[[u,"TSM",a,"closed",-100]]
 assert.equal(basic(cross,posted,"2024").total,600)
 assert.equal(basic(cross,posted).total,-700)
 assert.equal(basic(cross,posted).estimated,-700)
 assert.equal(basic([lot(q,2,110),lot(r,2,112,1),lot(s,1,95),lot(u,1,95,1)]).total,400)
 assert.equal(basic([lot(u,1,240,1)]).total,null)
 assert.equal(basic([lot(r,1,90),lot(u,2,100,1)]).partial,true)
 assert.equal(basic([lot(r,1,90),lot(u,1,100,1,"TSM",a,true)]).total,null)
 assert.equal(basic([],[[u,"SGOV",a,"closed",0]]).total,0)
 assert.equal(basic([lot(r,1,100),lot(u,1,100,1)]).total,0)
 assert.equal(basic([lot(p,1,50),lot(p,2,100),lot(u,1,80,1)]).total,-333)
 assert.equal(basic([lot(p,1,50),lot(r,1,60,1)],[[u,"TSM",a,"closed",420]]).total,1420)
 console.log("Annual income: attribution, partial exits, re-entry, cross-year posting, missing basis, migration, journal fallback, access and masking inputs passed.")
}
