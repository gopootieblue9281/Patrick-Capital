// No real accounts, vault or market access. Amounts are synthetic.
import assert from "node:assert/strict"
import {createRequire} from "node:module"
import {build} from "esbuild"
import {createElement} from "react"
import {renderToStaticMarkup} from "react-dom/server"
const source=[
 'export {blank,today,unassignedBroker,schema} from "./app/model"',
 'export {payoutChoices,receiptKey,newDividends} from "./app/receipts"',
 'export {ledger,recordsInScope,subtotal,recordMonth} from "./app/ledger"',
 'export {wealthEstimate} from "./app/wealth"',
 'export {annualReport,annualHistory} from "./app/annual"',
 'export {DividendEntry} from "./app/dividend-entry"',
 'export {TradeEntry} from "./app/trade-entry"'
].join("\n")
const out=await build({stdin:{contents:source,resolveDir:process.cwd()},jsx:"automatic",external:["react","react-dom","zod"],platform:"node",bundle:true,write:false,format:"cjs"})
const mod={exports:{}}
new Function("module","require",out.outputFiles[0].text)(mod,createRequire(import.meta.url))
const {blank,today,unassignedBroker,schema,payoutChoices,receiptKey,newDividends,ledger,recordsInScope,subtotal,recordMonth,wealthEstimate,annualHistory,annualReport,DividendEntry,TradeEntry}=mod.exports
const render=(C,props)=>renderToStaticMarkup(createElement(C,props))
const day=today(),past=n=>new Date(Date.parse(day)-n*86400000).toISOString().slice(0,10)
const year=day.slice(0,4)
const a="Demo A",b="Demo B"
const stock={name:"Sample",kind:"个股",ticker:"AAA",id:"a",units:1,cost:10,price:10,account:a}
const snap=d=>({date:d,total:30,accounts:[[a,20],[b,10]],lots:[[a,"AAA",1,10],[b,"AAA",1,10],[a,"BBB",1,10]],flow:0})
const data={...blank(),positions:[stock,{...stock,account:b,id:"b"},{...stock,ticker:"BBB",id:"c"}],snapshots:[snap(past(2)),snap(day)]}
const empty={asOf:day,rows:[]}
const old=[past(7),"AAA",a,"dividend",9]
const input={data,book:[["CCC",past(29),b,1,10,10,0,false],["CCC",past(28),b,1,8,8,1,false]],
 income:empty,seed:{income:{asOf:day,rows:[old]},trades:[],gaps:[]},archive:{confirmed:{asOf:day,rows:[[past(28),"CCC",b,"closed",-200],old]},trades:[]}}
const original=JSON.stringify(input)
const rows=ledger(input).rows
const choices=payoutChoices(data,rows,empty)
assert.deepEqual([...choices.symbols.get("AAA").values()],[a,b])
assert.deepEqual([...choices.symbols.get("BBB").values()],[a])
assert.deepEqual([...choices.symbols.get("CCC").values()],[b])
assert.equal(choices.receipts.size,1)
assert.equal(receiptKey(day,"brk-b","嘉信理财"),receiptKey(day,"BRK.B","Charles Schwab"))
const posted=choices.receipts
const draft=(account,amount,date=day)=>({account,amount,day:date})
const append=(...batch)=>newDividends(data,posted,"aaa",batch)
const both=append(draft(a,".17"),draft(b,"0.17"))
assert.equal(schema.safeParse(both).success,true)
assert.deepEqual(both.entries,[[day,"AAA",a,"dividend",17],[day,"AAA",b,"dividend",17]])
assert.equal(append(draft(a,""),draft(b,"0.06")).entries.length,1)
assert.equal(append(draft(a,".33",past(1)),draft(b,".12")).entries[0][0],past(1))
assert.throws(()=>append(draft(a,"1"),draft(a,"2")),/已记录/)
assert.throws(()=>append(draft(b,"1"),draft(a,"3",old[0])),/已记录/)
assert.throws(()=>append(draft(a,"1"),draft(unassignedBroker,"3")),/账户/)
for(const v of ["0","-3","3.004","NaN","1e4","3,0"])assert.throws(()=>append(draft(a,".32"),draft(b,v)))
assert.throws(()=>append(draft(a,""),draft(b,"")))
assert.throws(()=>append(draft(a,"3","2000-02-30")))
assert.throws(()=>newDividends(data,posted,"USD",[draft(b,"3")]))
const saved={...input,data:both}
const result=ledger(saved)
const scope=(broker,code,kind,y="")=>recordsInScope(result.rows,broker,code,kind,y)
assert.equal(subtotal(scope("","AAA","股息"),"股息"),.43)
assert.equal(subtotal(scope(b,"AAA","股息"),"股息"),.17)
assert.equal(subtotal(scope("","BBB","股息"),"股息"),null)
assert.equal(subtotal(scope("","","卖出"),"卖出"),8)
assert.equal(subtotal(scope("","","清仓盈亏"),"清仓盈亏"),-2)
assert.equal(recordMonth(scope("","","清仓盈亏"),"",true),past(28).slice(0,7))
assert.equal(recordMonth([],"2018",true),"2018-12")
assert.equal(recordMonth([],"",false),day.slice(0,7))
const annual=(input,account)=>annualReport(annualHistory({...input,account}),year).groups.find(g=>g.bucket==="实收股息").cents??0
for(const [broker,expected] of [[a,17],[b,17],[undefined,34]])assert.equal(annual(saved,broker)-annual(input,broker),expected)
const base={date:past(2),total:130,items:[{name:"美元现金",usd:100},{name:"美股",usd:30}]}
const w=wealthEstimate(both,result.rows,base)
assert.equal(w.cash,100.34)
assert.equal(w.total,130.34)
assert.equal(wealthEstimate({...both,entries:[]},rows,base).cash,100)
assert.equal(both.positions,data.positions)
assert.equal(both.snapshots,data.snapshots)
assert.equal(JSON.stringify(input),original)
const opts={...saved,recorded:result.rows,initial:"",symbol:"AAA",busy:false,demo:false,hidden:false}
const pick=render(DividendEntry,{...opts,symbol:undefined})
assert.match(pick,/选择股息标的.*其他标的.*AAA.*BBB.*CCC/)
assert.doesNotMatch(pick,/0\.17/)
const view=render(DividendEntry,opts)
assert.equal((view.match(/type="date"/g)??[]).length,2)
assert.equal((view.match(/当天已记/g)??[]).length,2)
assert.match(view,/0\.17/)
assert.doesNotMatch(render(DividendEntry,{...opts,hidden:true}),/0\.17/)
assert.match(render(DividendEntry,{...opts,symbol:"BBB"}),/到账账户 · Demo A/)
assert.match(render(DividendEntry,{...opts,symbol:"BBB",initial:b}),/到账账户 · Demo A/)
assert.match(render(DividendEntry,{...opts,initial:b}),/到账账户 · Demo B/)
assert.match(render(TradeEntry,{...opts,action:"卖出",symbol:"BBB",initial:b}),/交易账户 · Demo A/)
assert.throws(()=>newDividends(both,payoutChoices(both,result.rows).receipts,"AAA",[draft(a,".33")]),/已记录/)
console.log("V50 passed: broker choices, batch validation and duplicates, account filters, masks, linked exits, monthly scope, annual and snapshot reconciliation.")
