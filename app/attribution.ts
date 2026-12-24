import {type Pos,type Data,type Book,type IncomeSource,type Snapshot,brokerLabel,securityHistory,issuerTicker,ratio,sum} from "./model"
import {mergeEntries,positionAttribution,scopedEntries,flowOf,type Flow} from "./returns"
import {fundPath,snapshotInputs} from "./benchmark"

export type Metric="combined"|"unrealized"|Flow
export type Component={label:string;amount:number|null;hint:string}
export type Contribution={label:string;category:string;value:number|null;note:string;basis?:number;parts?:Component[]}
export function contributions(items:Pos[],data:Data,book?:Book,income?:IncomeSource,account?:string){
 const merged=mergeEntries(income,data.entries)
 const events=scopedEntries(merged.rows,account)
 const report=positionAttribution(items,book,data.plans,events)
 const positions=new Map<string,typeof report.rows>()
 for(const p of report.rows){
  const symbol=p.kind==="个股"?issuerTicker(p.ticker):p.ticker
  const key=p.kind+"|"+symbol
  positions.set(key,[...(positions.get(key)??[]),p])
 }
 const unrealized:Contribution[]=Array.from(positions,([key,rows])=>{
  const complete=rows.every(r=>r.known)
  return {label:key.split("|")[1],category:rows[0].kind,value:complete?sum(rows,r=>r.pnl):null,
   basis:complete?sum(rows,r=>r.base):undefined,
   note:[...new Set(rows.map(r=>r.note))].join(" · ")}
 })
 function recorded(flow:Flow){
  const group=new Map<string,{cents:number;count:number}>()
  for(const e of events){
   if(flowOf(e)!==flow)continue
   const ticker=issuerTicker(e[1])
   const current=group.get(ticker)??{cents:0,count:0}
   current.cents+=e[4];current.count++
   group.set(ticker,current)
  }
  return Array.from(group,([label,x]):Contribution=>({label,category:flow==="closed"?"确认清仓":"实收股息",value:x.cents/100,note:x.count+" 笔"}))
 }
 const byKind=(["个股","指数基金","数字资产"] as const).map(kind=>{
  const parts=unrealized.filter(x=>x.category===kind)
  const known=parts.length&&parts.every(x=>x.value!==null)
  const pnl=known?sum(parts,r=>r.value!):null
  const basis=known?sum(parts,r=>r.basis!):null
  return {kind,pnl,count:parts.length,rate:pnl!==null&&basis?ratio(pnl,basis):null}
 }).filter(x=>x.count)
 // Combine only distinct cycles. Use actual fills for the currently held
 // cycle, never add a partial sale to a broker's break-even P&L.
 const closed=recorded("closed"),dividend=recorded("dividend")
 const sources=new Map<string,Component[]>()
 const add=(symbol:string,part:Component)=>sources.set(symbol,[...(sources.get(symbol)??[]),part])
 for(const row of report.rows){
  const name=issuerTicker(row.ticker),broker=brokerLabel(row.account)
  if(row.kind==="数字资产"){
   add(name,{label:broker+" · 持币估算",amount:row.known?row.pnl:null,hint:row.known?"市值减持币成本":"缺少持币成本"})
   continue
  }
  const exit=scopedEntries(events,row.account,row.ticker).filter(e=>flowOf(e)==="closed").map(e=>e[0]).sort().at(-1)
  const cycle=book?securityHistory(book,data.plans,row.ticker,row.account).filter(t=>!exit||t.date>exit):[]
  const buys=cycle.filter(t=>!t.sell),sells=cycle.filter(t=>t.sell)
  const net=sum(cycle,t=>t.sell?-t.units:t.units)
  const complete=buys.length>0&&(Math.abs(net-row.units)<1e-8||row.brokerUnits)
  const amount=complete?row.value+sum(sells,t=>t.paid)-sum(buys,t=>t.paid):null
  const hint=complete?buys.length+" 笔买入"+(sells.length?"、"+sells.length+" 笔减仓":"")+(row.brokerUnits?" · 券商股数":""):row.note
  add(name,{label:broker+" · 本轮",amount,hint})
 }
 for(const [title,list] of [["确认清仓",closed],["实收股息",dividend]] as const){
  for(const item of list)add(item.label,{label:title,amount:item.value,hint:item.note})
 }
 const combined:Contribution[]=Array.from(sources,([label,parts])=>{
  const current=unrealized.find(x=>x.label===label)
  const missing=parts.some(x=>x.amount===null)
  const cashOnly=!current&&!closed.some(x=>x.label===label)
  return {label,parts,category:current?.category??(cashOnly?"仅股息":"已清仓"),
   value:missing?null:sum(parts,x=>x.amount!),note:missing?"本轮成交不足":current?.category==="数字资产"?"持币成本估算":""}
 })
 return {combined,unrealized,closed,dividend,byKind,
  conflicts:scopedEntries(merged.conflicts,account).length,missing:report.rows.filter(p=>!p.known).length,
  review:report.rows.filter(p=>p.problem),brokerUnits:report.rows.filter(p=>p.brokerUnits).map(p=>p.ticker),loaded:!!income}
}

// Replay actual end-of-period external cash flows, not trades or estimated
// deposits. Only price returns are available. Never backfill an absent price.
export function allFund(rows:Snapshot[],months=0,asset:"voo"|"qqqm"="voo"){
 const input=snapshotInputs(rows,months)
 if("error" in input)return input
 return fundPath(input,asset)
}
