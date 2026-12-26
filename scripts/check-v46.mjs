import assert from "node:assert/strict"
import {build} from "esbuild"
import {createRequire} from "node:module"
const source=["model","returns","ledger","annual","wealth"].map(k=>'export * as '+k+' from "./app/'+k+'"').join("\n")
const r=await build({stdin:{contents:source,resolveDir:process.cwd()},external:["zod"],platform:"node",bundle:true,write:false,format:"cjs"})
const lib={exports:{}}
new Function("module","require",r.outputFiles[0].text)(lib,createRequire(import.meta.url))
const {model:m,returns:p,ledger:l,annual:a,wealth:w}=lib.exports

const day0="2025-03-03", day1="2025-03-04"
const original={asOf:day0,rows:[[day0,"AAA","Broker A","dividend",40]]}
const batch={asOf:day1,rows:[[day1,"AAA",m.unassignedBroker,"dividend",125],[day1,"BBB",m.unassignedBroker,"dividend",250]]}
const data={...m.blank(),snapshots:[{date:day0,total:0,flow:0},{date:day1,total:0,flow:0}]}
const snapshot={date:day0,total:1200,items:[{name:"现金",usd:1200}]}
const prior=JSON.stringify([data,original,batch,snapshot])
const income=m.extendIncome(original,batch)
assert.deepEqual(m.extendIncome(income,batch),income)
assert.equal(income.asOf,day1)
assert.equal(income.rows.length,3)
assert.throws(()=>m.extendIncome(original,{asOf:day1,rows:[[day1,"AAA","A","dividend",0]]}))
assert.throws(()=>m.extendIncome(original,{asOf:day1,rows:[[day1,"AAA","A","closed",30]]}))
const input={data,book:[],income}
const result=l.ledger(input)
const today=result.rows.filter(row=>row.date===day1)
assert.equal(today.length,2)
assert.equal(l.total(today,"股息"),3.75)
assert.equal(result.accounts.includes(m.unassignedBroker),false)
assert.equal(p.totalCents(p.scopedEntries(income.rows,"Broker A")),40)
assert.equal(a.annualReport(a.annualHistory(input),"2025").total,415)
assert.equal(a.annualReport(a.annualHistory({...input,account:"Broker A"}),"2025").total,40)
const estimate=w.wealthEstimate(data,result.rows,snapshot)
assert.equal(estimate.cash,1203.75)
assert.equal(estimate.total,1203.75)
assert.equal(estimate.dividends,3.75)
assert.equal(JSON.stringify([data,original,batch,snapshot]),prior)
const confirmed=[day1,"AAA","Broker A","dividend",125]
const separate=[day1,"AAA","Broker B","dividend",125]
const next=m.extendIncome(original,batch,[confirmed])
assert.deepEqual(next.rows,[...original.rows,confirmed,batch.rows[1]])
assert.equal(p.totalCents(p.mergeEntries(income,[confirmed]).rows),415)
assert.equal(p.totalCents(p.mergeEntries(income,[confirmed,separate]).rows),540)
assert.equal(p.totalCents(m.extendIncome(next,batch,[confirmed,separate]).rows),540)
assert.equal(p.totalCents(m.extendIncome(next,batch).rows),415)
for(const alias of ["待核","Broker A"]){
 const seed={income:{asOf:day1,rows:[[day1,"AAA",alias,"dividend",125]]}}
 assert.equal(a.annualSources({...input,seed}).cash.size,3)
}
console.log("V46 dividend reconciliation, calendar, broker scope, realized report, cash, wealth and snapshot checks passed")
