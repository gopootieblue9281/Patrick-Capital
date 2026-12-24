// Separate in-memory tests. Never read the user's vault or call an upstream.
import assert from "node:assert/strict"
import {build} from "esbuild"
import {createRequire} from "node:module"
const r=await build({stdin:{contents:'export * from "./app/model";export * from "./app/price-highs";export * from "./app/composition";export * from "./app/massive";export * from "./app/okx"',resolveDir:process.cwd()},external:['zod'],platform:"node",bundle:true,write:false,format:"cjs"})
const mod={exports:{}}
new Function("module","require",r.outputFiles[0].text)(mod,createRequire(import.meta.url))
const m=mod.exports,near=(a,b)=>assert(Math.abs(a-b)<1e-7,a+" != "+b)
const lots=[
 {id:"1",ticker:"MSFT",kind:"个股",account:"A",units:2,price:480,cost:450},
 {id:"2",ticker:"MSFT",kind:"个股",account:"B",units:1,price:480,cost:420},
 {id:"3",ticker:"USD",kind:"现金",account:"A",units:500,price:1,cost:1},
 {id:"4",ticker:"VOO",kind:"指数基金",account:"A",units:2,price:650,cost:600}]
const before=structuredClone(lots)
const sim=(input,price,inside=false,items=lots,buy=true)=>m.simulateOrder(items,m.groups(items).find(g=>g.ticker===items[0].ticker),buy,inside,input,price)
for(const inside of [true,false]){
 const s=sim("1","400",inside)
 assert(!s.problem)
 near(s.average,430);near(s.costChange,-10);near(s.recovery,7.5)
 near(s.previous,1440/3240*100)
 near(s.next,inside?3000:3400)
 near(s.delta,160);near(s.share,1600/s.next*100)
 near(s.weights.find(x=>x.kind==="现金").after,(inside?100:500)/s.next*100)
 near(s.weights.reduce((n,x)=>n+x.after,0),100)
}
near(sim("1","400",false,lots.filter(p=>p.account==="A")).average,1300/3)
near(sim("1","480").recovery,0)
near(sim("1","").value,480)
near(sim("1","500",false,lots,false).value,480)
assert.equal(sim("1","400",false,[{...lots[0],cost:0}]).average,null)
for(const price of ["abc","-","-5","0","1.000000001","1e99"])assert(sim("1",price).problem)
assert(sim("1.1","400").problem);assert(sim("2","400",true).problem)
for(const ticker of ["BTC","VOO","QQQM","SMH"]){
 const fund={...lots[3],ticker,kind:ticker==="BTC"?"数字资产":"指数基金",price:500,cost:410}
 const s=sim("100.01","400",false,[fund,lots[2]])
 near(s.units,.250025);near(s.value,100.01);near(s.average,920.01/2.250025)
 near(s.share,900.01/1400.01*100)
}
assert.deepEqual(before,lots)
console.log("Simulation passed: basis, account scope, breakeven, cash, new funding, notional, revaluation and sale.")
const records=[{date:"2026-10-01",total:1000,items:["现金","纳指100","标普500","富时100","比特币 BTC","SMH","Visa V","博通 AVGO","未指定","台积电 TSM"].map(name=>({name,usd:100}))},{date:"2026-11-01",total:500},{date:"2026-12-01",total:299.99,items:[{name:"现金",usd:100},{name:"QQQM",usd:200}]}]
const snap=structuredClone(records)
const charts=m.composition(records)
assert.deepEqual(charts[0].map(b=>b.weight),[10,40,30,10,10])
assert.equal(charts[1],null);near(charts[2].at(-1).top,100)
assert.deepEqual(snap,records)
assert.equal(m.composition([{total:0}])[0],null)
console.log("Historical mix passed: static snapshots, rounding, unclassified, missing breakdowns and zero totals.")
const days=(end,count)=>Array.from({length:count},(_,i)=>m.dateShift(end,i-count+1))
const allDays=days("2026-12-22",720)
const marketDays=allDays.filter(d=>![0,6].includes(new Date(d).getUTCDay()))
const good=new Map(marketDays.map(day=>[day,110]))
for(const t of ['MSFT','V','AVGO','NVDA','TSM','BRK.B','GOOGL','SMH','VOO','QQQM']){
 const ref=m.reference(t)
 const tape=m.stockTape(t,m.cutoff,100,marketDays,new Map([[m.cutoff,110]]))
 near(tape.all.price,ref.price);near(tape.year.price,ref.price)
 assert(m.drawdown(100,tape.all)<0)
}
const fund=m.stockTape("NEW",m.cutoff,100,marketDays,good,undefined,true)
assert.equal(fund.all,undefined);near(fund.year.price,110)
assert.equal(m.drawdown(20,undefined),null)
assert.equal(m.drawdown(110,{price:100}),null)
near(m.drawdown(50,{price:100}),-50)
const hole=new Map(good)
hole.delete(marketDays.at(-10))
assert.equal(m.stockTape("NEW",m.cutoff,100,marketDays,hole,undefined,true).year,undefined)
const expired=new Map(good)
expired.set(m.dateShift(m.cutoff,-364),500);expired.set(m.dateShift(m.cutoff,-363),300)
const t=m.stockTape("NEW",m.cutoff,100,marketDays,expired,undefined,true)
near(t.year.price,300)
const nextDay="2026-12-23"
const after=m.stockTape("NEW",nextDay,90,[...marketDays,nextDay],new Map([[nextDay,100]]),t)
near(after.year.price,110)
const high=m.stockTape("MSFT",nextDay,575,[...marketDays,nextDay],new Map([[nextDay,601]]))
near(high.all.price,601);near(high.year.price,601)
const lost=m.stockTape("MSFT","2026-12-25",500,[nextDay,"2026-12-24","2026-12-25"],new Map([["2026-12-25",580]]),high)
assert(!lost.all&&!lost.year)
const split=m.stockTape("MSFT",m.cutoff,100,marketDays,good,undefined,true)
assert.equal(split.all,undefined);near(split.year.price,110)
assert.equal(m.stockRange(m.groups([lots[0]])[0],{connected:true,prices:{MSFT:205},date:m.cutoff}),undefined)
console.log("Price ranges passed: anchor dates, new ATH, gaps, stale quotes, splits, rolling expiry, unknown symbols.")
const old=globalThis.fetch
try{
 const now=new Date().toISOString().slice(0,10)
 const daily=days(now,364),monthly=Array.from(new Set(days(now,800).map(d=>d.slice(0,7)+"-01")))
 const candle=(d,price)=>[String(Date.parse(d)),"1",String(price),"1","1","0","0","0",d===now?"0":"1"]
 const calls=[]
 globalThis.fetch=async(url,init)=>{
  const u=new URL(url)
  calls.push(url)
  assert.equal(u.origin,"https://www.okx.com");assert.equal(u.searchParams.get("instId"),"BTC-USDT")
  assert(!init.headers);assert.equal(init.redirect,"manual")
  const data=u.pathname.includes('instruments')?[{instId:'BTC-USDT',listTime:String(Date.parse(monthly[0]))}]:
   u.searchParams.get('bar')==="1Mutc"?monthly.map((d,i)=>candle(d,i===1?140:120)):
   (u.searchParams.has("after")?daily.slice(0,64):daily.slice(64)).map(d=>candle(d,d===daily[2]?120:100))
  return Response.json({data,code:"0"})
 }
 const result=await m.okxHighs()
 assert.equal(calls.length,4);near(result.all.price,140);near(result.year.price,120)
 const partial=m.btcRanges(now,new Map([[now,300]]),new Map(),Date.parse(monthly[0]))
 assert(!partial.all&&!partial.year)
 console.log("OKX mock passed: UTC paging, spot listing, temporary high, incomplete history and no credentials.")
 const day="2026-12-22",data=m.example()
 data.positions=['VOO','QQQM','MSFT','XYZ','ABC','EFG'].map((ticker,i)=>({...lots[0],id:String(i),ticker,kind:i<2?"指数基金":"个股"}))
 const snapshot=structuredClone(data)
 const stockCalls=[]
 globalThis.fetch=async(url,opts)=>{
  const u=new URL(url)
  assert.equal(u.hostname,"api.massive.com")
  assert(!url.includes("secret"))
  assert.equal(opts.headers.Authorization,"Bearer secret")
  stockCalls.push(url)
  const ticker=u.pathname.split('/ticker/')[1]?.split('/')[0]
  const bar=(date,T)=>({T,h:m.reference(T)?.day===date?m.reference(T).price:125,c:105,t:Date.parse(date+"T16:00:00Z")})
  return Response.json({status:"OK",ticker,adjusted:true,results:ticker?marketDays.map(d=>bar(d,ticker)):data.positions.slice(2).map(p=>bar(day,p.ticker))})
 }
 const {cache}=await m.getDaily("secret",data,day)
 assert.equal(stockCalls.length,5)
 assert.deepEqual(cache.missing,[])
 assert.equal(cache.highs.VOO.all.price,m.reference('VOO').price)
 assert.equal(cache.highs.MSFT.year.price,m.reference('MSFT').price)
 assert.equal(cache.highs.XYZ.year.price,125);assert(!cache.highs.XYZ.all)
 assert.deepEqual(data,snapshot)
 console.log("Massive mock passed: bound additional history requests, keep prices independent of missing highs.")
 const held=structuredClone(data)
 held.positions=["VOO","QQQM","MSFT","GOOGL","V","NVDA"].map((ticker,i)=>({...data.positions[i],ticker}))
 const later=marketDays.concat(["2026-12-23","2026-12-24"])
 for(const fail of [false,true]){
  const requests=[]
  globalThis.fetch=async url=>{
   const path=new URL(url).pathname
   requests.push(path)
   const ticker=path.split('/ticker/')[1]?.split('/')[0]
   const day=path.split('/').at(-1)
   if(fail&&day==="2026-12-23")throw Error("offline")
   const bar=(date,T)=>({T,h:date==="2026-12-23"?830:125,c:105,t:Date.parse(date+"T16:00:00Z")})
   return Response.json({status:"OK",ticker,adjusted:true,results:ticker?later.map(d=>bar(d,ticker)):held.positions.slice(2).map(p=>bar(day,p.ticker))})
  }
  const {cache:c}=await m.getDaily("secret",held,"2026-12-24")
  assert.equal(requests.length,4)
  for(const t of ["MSFT","GOOGL","V","NVDA"]){
   assert.equal(c.prices[t],105)
   assert.equal(c.highs[t].all?.price,fail?undefined:830)
   assert.equal(c.highs[t].year?.day,fail?undefined:"2026-12-23")
  }
 }
 console.log("Missed session caught up once across holdings. Incomplete bars keep closes without inventing peaks.")
}finally{globalThis.fetch=old}
