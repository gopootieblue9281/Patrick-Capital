// Synthetic fixtures only. No network, private files or user settings.
import assert from "node:assert/strict"
import {build} from "esbuild"
import {createRequire} from "node:module"
const source=["model","wealth","ledger","journal","pulse","performance","risk","composition"].map(k=>'export * as '+k+' from "./app/'+k+'"').join("\n")
const r=await build({stdin:{contents:source,resolveDir:process.cwd()},external:["zod"],platform:"node",bundle:true,write:false,format:"cjs"})
const lib={exports:{}}
new Function("module","require",r.outputFiles[0].text)(lib,createRequire(import.meta.url))
const {model:m,wealth:w,ledger:l,journal:j,pulse,performance,risk,composition}=lib.exports
const near=(v,x)=>assert(typeof v==="number"&&Math.abs(v-x)<1e-7,String(v)+" != "+x)
const a="2025-01-02",b="2025-01-03",c="2025-01-06"
const position=(ticker,kind,units,price,account="A")=>({id:ticker+account,ticker,name:ticker,kind,units,price,cost:price,account})
const voo=position("VOO","指数基金",1,500),btc=position("BTC","数字资产",.01,50000,"B")
const pos=[voo,btc],lot=(date,positions,flow=0)=>({date,flow,total:m.sum(positions,m.market),lots:m.dailyLots(positions),accounts:m.accountValuesOf(positions)})
const history={date:a,total:3200,items:[{name:"现金",usd:1800},{name:"VOO 与 QDII",usd:800},{name:"OKX BTC + USDT",usd:600}]}
const base={...m.blank(),positions:pos,fullHistory:[history],snapshots:[lot(a,pos)]}
const saved=structuredClone(base)
const events=[["2025-01-03","VOO","A","dividend",125]]
const filled={...base,entries:events,positions:[{...voo,units:1.2},btc],plans:{...base.plans,VOO:{...base.plans.VOO,trades:[{date:b,units:.2,price:500,paid:100,account:"A",round:1,slot:1,included:true}]}}}
filled.snapshots=[lot(a,pos),lot(b,filled.positions,100)]
const input={data:filled,book:[["VOO",b,"A",.2,500,100,0,false]],income:{asOf:b,rows:events}}
const start=structuredClone(input)
const entries=l.ledger(input).rows
assert.equal(entries.length,2)
let estimate=w.wealthEstimate(filled,entries,history)
near(estimate.cash,1701.25);near(estimate.total,3201.25);near(estimate.gain,0)
assert.deepEqual(w.bridgeChecks(estimate,filled,risk.portfolioRisk(filled.positions,{}).allocated),[])
assert.deepEqual(start,input)
const sale=[...entries,{type:"卖出",date:c,amount:200,account:"A",ticker:"VOO"},{type:"清仓盈亏",date:c,amount:20,account:"A",ticker:"X"}]
const sold={...filled,positions:[{...voo,units:.8,price:510},{...btc,price:52000}]}
sold.snapshots=[...filled.snapshots,lot(c,sold.positions,-200)]
estimate=w.wealthEstimate(sold,sale,history)
near(estimate.cash,1901.25);near(estimate.total,3229.25);near(estimate.gain,28)
near(performance.portfolioPeriod(sold.snapshots).gain,28)
near(w.wealthEstimate(base,[],history).cash,1800)
assert.deepEqual(composition.composition([history]),composition.composition(saved.fullHistory))
assert.deepEqual(base,saved)
assert.equal(w.wealthEstimate(sold,sale,undefined),undefined)
assert.equal(w.wealthEstimate(sold,sale,{date:a,total:3200}).cash,null)
assert.equal(w.wealthEstimate({...sold,snapshots:[lot(a,pos),{...lot(c,pos),needsFlow:true}]},[],history).total,null)
assert.equal(w.wealthEstimate(base,[],{date:a,total:100}).total,null)
const gap=w.wealthEstimate({...sold,snapshots:sold.snapshots.slice(1)},sale,history)
assert.equal(gap.from,b)
assert(w.bridgeChecks(gap,sold,928).some(note=>note.includes(b)))
const record={date:b,total:3201.25,items:[{name:"现金",usd:1701.25},{name:"其他",usd:1500}],capture:w.captureToday(filled,entries,b)}
assert.deepEqual(m.historySchema.parse([history,record])[1],record)
const more={...filled,positions:[{...voo,units:1.4},btc]}
more.snapshots=[lot(a,pos),lot(b,more.positions,200)]
const sameDay=[...entries,{type:"买入",date:b,amount:100,account:"A",ticker:"VOO"}]
const later=w.wealthEstimate(more,sameDay,record)
near(later.cash,1601.25);near(later.total,3201.25);near(later.gain,0)
const tomorrow=w.wealthEstimate(sold,sale,record)
near(tomorrow.cash,1901.25);near(tomorrow.total,3229.25)
console.log("Monthly bridge, holdings revaluation, dividends, merge, edit, gap, same-day capture and immutability passed.")

const cash=position("USD","现金",400,1)
const old={...m.blank(),positions:[voo,cash],snapshots:[lot(a,[voo,cash])]}
const oldCopy=structuredClone(old)
const buy={id:"buy",date:b,units:1,price:100,paid:100,ticker:"META",kind:"个股",account:"A",action:"buy",funding:"cash"}
const after=j.postActivity(old,buy)
const view=w.investmentView(after)
assert.equal(view.positions.length,2);near(view.snapshots[0].total,500);near(view.snapshots[1].total,600);near(view.snapshots[1].flow,100)
near(w.legacyCashOn(after,b),400)
near(pulse.scopeSeries(view,"A")[1].flow,100)
near(performance.portfolioPeriod(view.snapshots).gain,0)
near(performance.portfolioPeriod(view.snapshots).twr,0)
near(after.snapshots[1].total,900)
const deposit=j.postActivity(after,{...buy,id:"fund",ticker:"USD",kind:"现金",action:"deposit",units:50,price:1,paid:50,funding:"external"})
const projected=w.investmentView(deposit)
near(projected.snapshots.at(-1).total,600);near(projected.snapshots.at(-1).flow,100)
assert(!projected.positions.some(p=>p.kind==="现金"))
assert.deepEqual(old,oldCopy)
const real=j.postActivity(base,{...buy,funding:"external"})
const realSale=j.postActivity(real,{...buy,id:"sell",action:"sell",funding:"external"})
near(real.snapshots.at(-1).flow,100)
near(realSale.snapshots.at(-1).flow,0)
near(w.wealthEstimate(realSale,l.ledger({data:realSale}).rows,history).cash,1800)
assert.deepEqual(realSale.fullHistory,base.fullHistory)
assert.equal(realSale.positions.length,2)
assert.deepEqual(base,saved)
console.log("Legacy cash projection, per-broker history, actual purchases and sales, flat-price performance and no cash duplication passed.")

const look={VOO:{date:b,components:[{ticker:"META",weight:10},{ticker:"NVDA",weight:90}]}}
const fresh=w.newPosition("meta","个股",pos)
assert(fresh);assert.equal(fresh.ticker,"META")
for(const code of ["usd","USDT","VOO","BTC","INV ALID",""])assert.equal(w.newPosition(code,"个股",pos),null)
assert.equal(w.newPosition("QQQM","个股",pos).kind,"指数基金")
const sim=m.simulateOrder(pos,fresh,true,false,"1","500")
near(sim.value,500);near(sim.next,1500);near(sim.share,100/3);near(sim.average,500);assert.equal(sim.costChange,null)
assert(m.simulateOrder(pos,fresh,true,false,"1","").problem)
assert(m.simulateOrder(pos,fresh,true,false,"1.5","500").problem)
const moved=w.scenario(estimate,fresh,pos,true,500,500)
near(moved.cash,1401.25);near(moved.total,3229.25);near(moved.afterPct,500/3229.25*100)
assert.equal(w.scenario(estimate,fresh,pos,true,2000).valid,false)
assert.equal(w.scenario(undefined,fresh,pos,true,500).cash,null)
const unheldFund=m.affectedCompanies([position("META","个股",1,100)],look,"指数基金","VOO")
near(unheldFund.find(x=>x.ticker==="META").weight,.10)
near(unheldFund.find(x=>x.ticker==="META").value,100)
const shift=w.exposureShift(pos,look,fresh,500)
near(shift.metrics[0].before,5);near(shift.metrics[0].after,550/1500*100)
assert.equal(shift.metrics[1].label,"通信服务")
near(shift.metrics[1].after,550/1500*100);near(shift.metrics.at(-1).after,1000/1500*100)
for(const g of m.groups(pos)){
 const purchase=m.simulateOrder(pos,g,true,false,"100")
 near(purchase.value,100);near(purchase.next,1100)
 const sale=w.scenario(estimate,g,pos,false,500)
 near(sale.cash,2401.25);near(sale.afterPct,0)
}
const all=[...pos,{...voo,account:"B",id:"2"}]
const reprice=w.scenario(estimate,m.groups([voo])[0],all,true,200,400)
near(reprice.total,3029.25);near(reprice.after,1000);near(reprice.cash,1701.25)
assert.deepEqual(base,saved)
console.log("New tickers, ETF look-through, industry, top three, full sale, all accounts, price sensitivity, cash limits and simulation isolation passed.")

