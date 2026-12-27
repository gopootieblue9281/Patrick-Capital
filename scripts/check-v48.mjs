// Synthetic records only. No vault, market or browser connections.
import assert from "node:assert/strict"
import {createRequire} from "node:module"
import {build} from "esbuild"
import {createElement} from "react"
import {renderToStaticMarkup} from "react-dom/server"
const source=[
 'export {blank,today} from "./app/model"',
 'export {ledger,total} from "./app/ledger"',
 'export {DailyLink} from "./app/pulse-view"',
 'export {WealthCard} from "./app/wealth-panel"',
 'export {LedgerPanel} from "./app/ledger-panel"',
 'export {TradeEntry} from "./app/trade-entry"',
 'export {wealthEstimate} from "./app/wealth"',
 'export {annualHistory,annualReport} from "./app/annual"'
].join("\n")
const buildResult=await build({stdin:{contents:source,resolveDir:process.cwd()},jsx:"automatic",external:["react","react-dom","zod"],platform:"node",bundle:true,write:false,format:"cjs"})
const mod={exports:{}}
new Function("module","require",buildResult.outputFiles[0].text)(mod,createRequire(import.meta.url))
const {blank,today,ledger,total,DailyLink,WealthCard,LedgerPanel,TradeEntry,wealthEstimate,annualHistory,annualReport}=mod.exports
const render=(C,props)=>renderToStaticMarkup(createElement(C,props))
const day=today(),past=n=>new Date(Date.parse(day)-86400000*n).toISOString().slice(0,10)
const a="Demo A",b="Demo B"
const stock={name:"Sample",kind:"个股",ticker:"AAA",id:"a",units:10,cost:10,price:11,account:a}
const snap=(date,n)=>({date,total:n,accounts:[[a,n]],lots:[[a,"AAA",10,n/10]],flow:0})
const data={...blank(),positions:[stock],snapshots:[snap(past(1),100),snap(day,110)],
 entries:[[day,"AAA",a,"dividend",135],[past(5),"BBB",b,"closed",-150],[past(9),"CCC",b,"closed",75]]}
const empty={asOf:day,rows:[]}
const dividend=[day,"AAA",b,"dividend",65]
const input={data,book:[["BBB",past(22),b,2,5,10,0,false],["BBB",past(5),b,1,4,4,1,false],["BBB",past(5),b,1,4.5,4.5,1,false]],
 income:{asOf:day,rows:[dividend]},archive:{confirmed:empty,trades:[]},seed:{income:{asOf:day,rows:[dividend]},trades:[],gaps:[]}}
const original=JSON.stringify(input)
const result=ledger(input)
assert.equal(result.rows.filter(x=>x.type==="股息").length,2)
assert.equal(total(result.rows,"股息"),2)
assert.equal(total(result.rows,"卖出"),8.5)
assert.equal(result.rows.filter(x=>x.type==="清仓盈亏").length,1)
assert.equal(result.rows.filter(x=>x.type==="卖出"&&x.settlement?.[4]===-150).length,1)
assert.ok(result.rows.filter(x=>x.editableIncome).length===3)
assert.equal(result.rows.find(x=>x.settlement===dividend).editableIncome,false)
const daily=(snapshots,opts={})=>render(DailyLink,{data:{...data,snapshots},receipts:result.rows,hidden:false,...opts})
assert.match(daily(data.snapshots),/今日盈亏.*12\.00/)
assert.match(daily(data.snapshots,{account:a}),/11\.35/)
assert.doesNotMatch(daily(data.snapshots,{hidden:true}),/12\.00/)
assert.equal(daily([snap(past(4),99),snap(day,110)]),"")
assert.equal(daily([snap(past(2),99),snap(past(1),110)]),"")
assert.equal(daily([snap(day,110)]),"")
assert.equal(daily([snap(past(1),99),{...snap(day,110),needsFlow:true}]),"")
const base={date:past(1),total:300,items:[{name:"美元现金",usd:200},{name:"美股",usd:100}]}
const w=wealthEstimate(data,result.rows,base)
assert.equal(w.cash,202)
assert.equal(w.total,312)
const card=render(WealthCard,{w,hidden:false})
assert.ok(card.includes(base.date)&&card.includes("312.00")&&card.includes("202.00"))
assert.doesNotMatch(card,/期初|现金变动|全资产变动|<details/)
assert.doesNotMatch(render(WealthCard,{w,hidden:true}),/312\.00|202\.00/)
const props={...input,heading:()=>null,result,busy:false,hidden:false}
const rows=render(LedgerPanel,props)
assert.match(rows,/明细.*日历/)
assert.match(rows,/修改股息/)
assert.equal((rows.match(/修改股息/g)??[]).length,1)
assert.equal((rows.match(/修改清仓盈亏/g)??[]).length,2)
assert.doesNotMatch(rows,/收益台账|浮动盈亏|累计买入|累计卖出/)
assert.doesNotMatch(render(LedgerPanel,{...props,initialTicker:"AAA"}),/BBB|CCC/)
assert.doesNotMatch(render(LedgerPanel,{...props,hidden:true}),/1\.35|0\.65|AAA/)
const form=action=>render(TradeEntry,{...input,initial:a,action,recorded:result.rows,symbol:"AAA",busy:false,demo:false,hidden:false})
assert.match(form("股息"),/到账日期/)
assert.match(form("清仓盈亏"),/清仓盈亏.*亏损填负数/)
assert.ok(form("买入").includes("交易标的")&&form("卖出").includes("交易标的"))
const updated={...input,data:{...data,entries:[[day,"AAA",a,"dividend",145],...data.entries.slice(1)]}}
const incomeCents=o=>annualReport(annualHistory(o),day.slice(0,4)).total
assert.equal(incomeCents(updated)-incomeCents(input),10)
const next=wealthEstimate(updated.data,ledger(updated).rows,base)
assert.equal(next.total,312.1)
assert.equal(next.cash,202.1)
assert.equal(base.total,300)
assert.equal(JSON.stringify(input),original)
console.log("V48 passed: single record list, payout ownership, linked exits, daily date checks, scoped filters, masks, entry modes, annual and cash reconciliation, snapshot isolation.")
