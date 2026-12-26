import {type Book,type Data,type IncomeEvent,type IncomeSource,type Pos,brokerName,eventKey,reconcileReceipts,groups,securityHistory,shareClass,sum} from "./model"

export type Flow="closed"|"dividend"
export type View="holdings"|Flow
export const flowOf=(entry:IncomeEvent):Flow=>entry[3]==="transfer"?"closed":entry[3]
export const eventNames={closed:"清仓盈亏",transfer:"迁移清仓",dividend:"实收股息"}
export const byDate=(a:IncomeEvent,b:IncomeEvent)=>b[0].localeCompare(a[0])||a[1].localeCompare(b[1])
export const matchesAccount=(a:string,b?:string)=>b===undefined||brokerName(a)===brokerName(b)
export const totalCents=(rows:IncomeEvent[])=>sum(rows,r=>r[4])
export function mergeEntries(source:IncomeSource|undefined,personal:IncomeEvent[]=[]){
 const all=source?.rows??[]
 const active=new Set(reconcileReceipts([...all,...personal]))
 const original=new Map(all.filter(r=>active.has(r)).map(r=>[eventKey(r),r]))
 const extras=personal.filter(r=>active.has(r)&&!original.has(eventKey(r)))
 const conflicts=personal.filter(r=>{
  const prior=original.get(eventKey(r))
  return prior&&(prior[4]!==r[4]||prior[3]!==r[3])
 })
 return {original,extras,conflicts,rows:[...original.values(),...extras].sort(byDate)}
}
export function scopedEntries(rows:IncomeEvent[],account?:string,ticker?:string){
 return rows.filter(r=>matchesAccount(r[2],account)&&(!ticker||shareClass(r[1])===shareClass(ticker)))
}
export function flowRows(rows:IncomeEvent[],kind:Flow,year="",ticker=""){
 return rows.filter(r=>flowOf(r)===kind&&r[0].startsWith(year)&&(!ticker||r[1]===ticker))
}
export function receiptsBySymbol(rows:IncomeEvent[]){
 const groups=new Map<string,{ticker:string;cents:number;count:number}>()
 for(const [,symbol,,kind,cents] of rows){
  if(kind!=="dividend")continue
  const ticker=shareClass(symbol)
  const row=groups.get(ticker)??{ticker,cents:0,count:0}
  row.cents+=cents
  row.count++
  groups.set(ticker,row)
 }
 return [...groups.values()].sort((a,b)=>b.cents-a.cents||a.ticker.localeCompare(b.ticker))
}
export function monthlyCash(rows:IncomeEvent[],year:string){
 return Array.from({length:12},(_,i)=>{
  const month=year+"-"+String(i+1).padStart(2,"0")
  const entries=rows.filter(r=>r[0].startsWith(month))
  return {month,count:entries.length,cents:totalCents(entries)}
 })
}

type PositionCheck={note:string;problem?:true;reduced?:boolean;brokerUnits?:boolean}
const unitEpsilon=1e-8

// Reconcile units independently of P&L. Sales may already be embedded in the
// broker's break-even cost, so even a matched sale stays out of pure open P&L.
export function positionAttribution(items:Pos[],book:Book|undefined,plans:Data["plans"],events:IncomeEvent[]){
 const byAccount=new Map<string,Pos[]>()
 for(const p of items){
  if(p.kind==="现金")continue
  const key=JSON.stringify([brokerName(p.account),shareClass(p.ticker)])
  const list=byAccount.get(key)??[]
  list.push(p)
  byAccount.set(key,list)
 }
 const rows=Array.from(byAccount.values(),list=>{
  const g=groups(list.map(p=>({...p,ticker:shareClass(p.ticker)})))[0]
  const known=list.every(p=>p.cost>0)
  const check=():PositionCheck=>{
   if(!known)return {note:"缺少成本",problem:true}
   if(g.kind==="数字资产")return {note:"持币成本估算"}
   if(!book)return {note:"交易记录未载入",problem:true}
   const records=securityHistory(book,plans,g.ticker,g.account)
   if(!records.length)return {note:"缺少成交记录",problem:true}
   const lastExit=scopedEntries(events,g.account,g.ticker).filter(e=>flowOf(e)==="closed").map(r=>r[0]).sort().at(-1)
   const cycle=records.filter(t=>!lastExit||t.date>lastExit)
   if(!cycle.length)return {note:"缺少本轮成交",problem:true}
   const net=sum(cycle,t=>t.sell?-t.units:t.units)
   const gap=g.units-net
   // Only the confirmed uSMART SMH difference in this holding cycle is
   // accepted. Do not adjust trade quantities or apply a general tolerance.
   const brokerUnits=g.kind==="指数基金"&&g.ticker==="SMH"&&brokerName(g.account)==="usmart"
    &&cycle.some(t=>!t.sell&&t.date<="2026-12-16")&&Math.abs(gap-.0001)<=unitEpsilon
   if(Math.abs(gap)>unitEpsilon&&!brokerUnits)return {note:"持仓与成交股数不符",problem:true}
   const reduced=cycle.some(t=>t.sell)
   return {note:reduced?"减仓后按持仓成本":brokerUnits?"按券商持仓":"按持仓成本",reduced,brokerUnits}
  }
  const result=check()
  return {...g,...result,estimated:!result.problem&&!result.reduced,known}
 }).sort((a,b)=>Math.abs(b.pnl)-Math.abs(a.pnl))
 const estimated=rows.filter(r=>r.estimated)
 const other=rows.filter(r=>!r.estimated)
 const balance=(subset:typeof rows)=>subset.length&&subset.every(r=>r.known)?sum(subset,r=>r.pnl):null
 return {rows,estimated,other,held:balance(rows),open:balance(estimated),mixed:balance(other)}
}
