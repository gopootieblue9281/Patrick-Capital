import assert from "node:assert/strict"
import {build} from "esbuild"
import {createRequire} from "node:module"
const source=["model","benchmark","performance","pulse","massive","year-end","performance-audit","annual","ledger","wealth","funds","risk"].map(k=>'export * as '+k.replaceAll("-","")+' from "./app/'+k+'"').join("\n")
const r=await build({stdin:{contents:source,resolveDir:process.cwd()},external:["zod"],platform:"node",bundle:true,write:false,format:"cjs"})
const lib={exports:{}}
new Function("module","require",r.outputFiles[0].text)(lib,createRequire(import.meta.url))
const {model:m,benchmark:b,performance:p,pulse:u,massive:q,yearend:y,performanceaudit:a,annual,ledger:l,wealth:w,risk}=lib.exports
const near=(v,goal)=>assert.ok(Number.isFinite(v)&&Math.abs(v-goal)<1e-7,String(v)+" != "+String(goal))
const day="2026-03-09",ex="2026-03-10",end="2026-03-11"
const pos={id:"1",kind:"个股",ticker:"AAA",account:"Broker A",price:98,cost:95,units:10,name:"Stock"}
const etf=(day,voo,qqqm)=>({day,voo,qqqm})
const row=(d,total,voo,qqqm)=>({date:d,total,etf:etf(d,voo,qqqm),flow:0,accounts:[[pos.account,total]],lots:[[pos.account,pos.ticker,10,total/10]]})
const base={...m.blank(),positions:[pos],asOf:end,snapshots:[row(day,1000,100,200),row(ex,980,98,200),row(end,980,98,196)]}
const seed={income:{asOf:end,rows:[]},trades:[],gaps:[]},archive={trades:[],confirmed:seed.income,featured:[]}
const baseInput={data:base,archive,book:[],seed,income:{asOf:end,rows:[
 [day,"AAA",pos.account,"dividend",950],[ex,"AAA",pos.account,"dividend",2000],
 [end,"BBB",m.unassignedBroker,"dividend",145]]}}
const before=JSON.stringify(baseInput)
const items=l.ledger(baseInput).rows
const series=u.incomeSeries(base.snapshots,items)
assert.equal(series[0].dividend,undefined)
const broker=u.incomeSeries(u.scopeSeries(base,pos.account),items,pos.account)
near(p.portfolioPeriod(broker).gain,0)
near(p.portfolioPeriod(series).gain,1.45)
near(p.portfolioPeriod(series).dividends,21.45)
near(p.portfolioPeriod(series).twr,145/980)
near(p.portfolioPeriod(broker).weighted.period,0)
near(u.monthsOf(series).get("2026-03").gain,1.45)
near(u.drawdown(series).worst,0)
near(u.drawdown(base.snapshots).worst,-2)
near(u.lastChange(base,undefined,end,items).gain,1.45)
near(u.lastChange(base,undefined,end,items).parts.find(x=>x.ticker==="BBB").gain,1.45)
near(u.lastChange(base,pos.account,end,items).gain,0)
near(p.portfolioPeriod(u.incomeSeries([base.snapshots[0],base.snapshots[2]],items)).gain,1.45)
assert.deepEqual(u.incomeSeries(series,items),series)
assert.equal(JSON.stringify(baseInput),before)
assert.equal(annual.annualReport(annual.annualHistory(baseInput),"2026").total,3095)
const first={date:day,total:1500,items:[{name:"现金",usd:500}]}
const wealth=w.wealthEstimate(base,items,first)
near(wealth.total,1501.45);near(wealth.cash,521.45)
const fund=(symbol,d,amt)=>({id:symbol+d,ticker:symbol,ex_dividend_date:d,currency:"USD",cash_amount:amt})
const records=[[fund("VOO",ex,2)],[fund("QQQM",end,4)]]
const cs={[day]:[100,200],[ex]:[98,200],[end]:[98,196]}
const tape=q.reinvestmentTape(cs,end,records)
const tr=b.comparePerformance(series,"etf",0,tape)
near(tr.points.at(-1).sp,0);near(tr.points.at(-1).ndx,0)
near(tr.points.at(-1).portfolio,p.portfolioPeriod(series).twr)
near(b.comparePerformance(series,"etf").points.at(-1).sp,-2)
near(b.comparePerformance(series,"etf").points.at(-1).portfolio,-2)
const limited=b.comparePerformance(series,"etf",0,{...tape,through:ex})
assert.equal(limited.ready,false);assert.deepEqual(limited.points,[])
assert.throws(()=>q.reinvestmentTape(cs,end,[records[0],[]]))
assert.throws(()=>q.reinvestmentTape(cs,end,[records[0],[...records[1],...records[1]]]))
const withAddition=[series[0],{...series[1],total:1080,flow:100}]
near(p.portfolioPeriod(withAddition).twr,0);near(b.comparePerformance(withAddition,"etf",0,tape).points[1].portfolio,0)
assert.ok("error" in p.portfolioPeriod([series[0],{...series[1],needsFlow:true}]))
assert.equal(b.comparePerformance([series[0],{...series[1],needsFlow:true}],"etf",0,tape).ready,false)
near(b.comparePerformance(series.slice(1),"etf",0,tape).points.at(-1).sp,0)
const check=a.checkPerformance(base,items,{connected:true,reinvestment:tape},wealth)
assert.deepEqual(check.issues,[]);assert.equal(check.full,true)
assert.equal(a.checkPerformance(base,items,null,{...wealth,total:9999}).issues.length,1)
assert.equal(a.checkPerformance(base,items,null,wealth).full,false)
console.log("V47: scoped income, period/weighted/monthly return, drawdown, benchmark, daily contributions, cash and coverage passed.")

const close="2026-12-31",prior="2025-12-31",next="2027-01-01"
const cutoff=Date.parse("2027-01-01T05:00:00+08:00")
assert.equal(q.closingTime,cutoff)
const saved={...base,asOf:close,snapshots:[row(prior,1000,100,200),row(close,980,98,196)]}
const quote={AAA:101,VOO:110,QQQM:201}
assert.equal(q.closingMark(saved,quote,close,cutoff-1),undefined)
assert.equal(q.closingMark(saved,quote,next,cutoff),undefined)
assert.equal(q.closingMark(saved,{VOO:100,QQQM:200},close,cutoff),undefined)
const closing2026=q.closingMark(saved,quote,close,cutoff)
near(closing2026.positions[0].price,101)
const archived={...saved,closing2026}
const reportInput={...baseInput,data:archived,book:[["AAA",prior,pos.account,10,95,950,0,false]]}
const yearTape={from:prior,through:close,events:[{day:ex,voo:1.01,qqqm:1.02}]}
assert.equal(y.yearReview(reportInput,yearTape,cutoff-1),undefined)
assert.equal(y.yearReview({...reportInput,account:pos.account},yearTape,cutoff),undefined)
assert.equal(y.yearReview({...reportInput,data:saved},yearTape,cutoff).awaiting,true)
const report=y.yearReview(reportInput,yearTape,cutoff)
assert.equal(report.complete,true);near(report.total,1010);near(report.floating,60)
near(report.period.gain,40.95);near(report.comparative.sp,11.1)
near(report.comparative.portfolio,report.period.twr)
const after={...archived,positions:[{...pos,price:1299}],snapshots:[...archived.snapshots,row(next,12990,110,201)]}
const future=y.yearReview({...reportInput,data:after},yearTape,cutoff+30*86400000)
near(future.total,report.total);near(future.period.gain,report.period.gain)
assert.equal(q.closingMark(after,quote,close,cutoff+86400000),undefined)
assert.equal(y.yearReview({...baseInput,data:base},undefined,cutoff).complete,false)
const coin={...pos,id:"2",kind:"数字资产",ticker:"BTC",units:1,price:20}
const mixed={...saved,positions:[pos,coin]}
assert.equal(q.closingMark(mixed,quote,close,cutoff).missingCrypto,true)
const last={...saved.snapshots[1],lots:[...saved.snapshots[1].lots,["Broker A","BTC",1,19]]}
const validMixed=q.closingMark({...mixed,snapshots:[last]},quote,close,cutoff)
assert.equal(validMixed.missingCrypto,false);near(validMixed.positions[1].price,19)
console.log("V47: pre-close lock, exact New York close, delayed feeds, missing marks, year boundary and isolation passed.")

const original=globalThis.fetch
const originalTime=Date.now
try{
 let seen=0,complete="1"
 const stamp=Date.parse("2026-12-31T00:00:00+08:00")
 globalThis.fetch=async(url,init)=>{
  seen++
  const link=new URL(url)
  assert.equal(link.origin,"https://www.okx.com")
  assert.equal(link.pathname,"/api/v5/market/history-candles")
  assert.equal(link.searchParams.get("instId"),"BTC-USDT")
  assert.equal(link.searchParams.get("bar"),"1D")
  assert.equal(+link.searchParams.get("after"),stamp+86400000)
  assert.equal(init.credentials,"omit")
  assert.equal(init.headers,undefined)
  const candle=(t,v,flag)=>[String(t),"10","30","5",String(v),"0","0","0",flag]
  return Response.json({code:"0",data:[candle(stamp+86400000,29,"1"),candle(stamp,22,complete),candle(stamp-86400000,28,"1")]})
 }
 const missing=q.closingMark(mixed,quote,close,cutoff)
 Date.now=()=>stamp
 assert.equal(await q.completeClosingBTC(missing),missing)
 assert.equal(seen,0)
 Date.now=()=>cutoff
 complete="0"
 assert.equal(await q.completeClosingBTC(missing),missing)
 complete="1"
 const settled=await q.completeClosingBTC(missing)
 assert.equal(settled.missingCrypto,false)
 assert.equal(settled.btcDaily,true)
 near(settled.positions[1].price,22)
 assert.equal(settled.positions[1].units,coin.units)
 assert.equal(settled.positions[1].cost,coin.cost)
 assert.equal(await q.completeClosingBTC(settled),settled)
 assert.equal(seen,2)
 assert.equal(missing.positions.length,1)
 assert.equal(missing.pendingBTC[0].price,undefined)
 const short={...archived,snapshots:[row(prior,1000,100,200),row(day,1200,101,201)]}
 const extended=y.yearReview({...reportInput,data:short},yearTape,cutoff)
 assert.equal(extended.period.last.date,close)
 near(extended.period.last.total,1010)
 assert.equal(short.snapshots.length,2)
 short.snapshots[1].lots[0][2]=3
 assert.equal(y.yearReview({...reportInput,data:short},yearTape,cutoff).period.last.date,day)
 console.log("V47: dated OKX recovery, missing day, immutable lots and year-end coverage passed.")
}finally{Date.now=originalTime;globalThis.fetch=original}
try{
 const days=Array.from({length:280},(_,i)=>new Date(Date.parse(end)-(279-i)*86400000).toISOString().slice(0,10))
 const cache={date:end,checked:1,prices:quote,missing:[],closes:Object.fromEntries(days.map(d=>[d,[100,200]]))}
 const count=[]
 let fail=false
 globalThis.fetch=async(url,init)=>{
  const link=new URL(url),ticker=link.searchParams.get("ticker")
  count.push(link.pathname)
  assert.equal(link.origin,"https://api.massive.com")
  assert.equal(init.redirect,"manual");assert.equal(init.credentials,"omit")
  assert.equal(link.searchParams.has("apiKey"),false)
  if(link.pathname==="/stocks/v1/dividends"){
   assert.ok(["VOO","QQQM"].includes(ticker))
   if(fail)return new Response("limit",{status:429})
   return Response.json({results:[60,150,240].map(i=>fund(ticker,days[i],1))})
  }
  const code=link.pathname.split("/ticker/")[1]?.split("/")[0]
  const price=code==="VOO"?100:code==="QQQM"?200:105
  const bar=d=>({T:code??"AAA",c:price,h:price+1,t:Date.parse(d+"T16:00:00Z")})
  return Response.json({ticker:code,adjusted:true,status:"OK",results:code?days.map(bar):[bar(end)]})
 }
 const enriched=await q.addDistributions("fixture",cache)
 assert.equal(enriched.reinvestment.through,end)
 assert.equal(count.length,2)
 await q.addDistributions("fixture",enriched);assert.equal(count.length,2)
 fail=true
 assert.equal((await q.addDistributions("fixture",cache)).reinvestment,undefined)
 fail=false;count.length=0
 const updated=await q.getDaily("fixture",base,end,undefined,true)
 assert.ok(count.length<=5)
 near(updated.next.positions[0].price,105);near(updated.next.snapshots.at(-1).total,1050)
 near(updated.next.plans.VOO.price,100);near(updated.next.plans.QQQM.price,200)
 near(risk.portfolioRisk(updated.next.positions,{}).total,1050)
 near(m.accountAllocations(updated.next.positions)[0].value,1050)
 near(m.groups(updated.next.positions)[0].value,1050)
 assert.equal(JSON.stringify(baseInput),before)
 console.log("V47: quote fan-out, feed failures, reinvestment cache, privacy and request bound passed.")
}finally{globalThis.fetch=original}
