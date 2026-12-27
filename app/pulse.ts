import {type Data,type Snapshot,type Book,type Pos,brokerLabel,shareClass,market,securityHistory,today,sum} from "./model"
import {changeOf,tradingDay} from "./journal"

const span=(a:string,b:string)=>(Date.parse(b)-Date.parse(a))/86400000
const same=(a:string,b:string)=>brokerLabel(a)===brokerLabel(b)
const near=(x:number,y:number)=>Math.abs(x-y)<.005
const clean=(x:number)=>Math.abs(x)<.0000001?0:x
const valueOf=(s:Snapshot,a:string)=>s.accounts?.find(([id])=>same(a,id))?.[1]

// Scope the flows as well as the balances. A transfer between two brokers
// is a withdrawal for one, a deposit for the other and zero for the portfolio.
export function scopeSeries(d:Data,account?:string):Snapshot[]{
 if(!account)return d.snapshots
 const postings=new Map<string,{whole:number;local:number}>()
 for(const t of d.journal??[]){
  const row=postings.get(t.posted)??{whole:0,local:0}
  row.whole+=changeOf(t)
  if(same(t.account,account))row.local+=t.action==="transfer"?-t.paid:changeOf(t)
  if(t.other&&same(t.other,account))row.local+=t.paid
  postings.set(t.posted,row)
 }
 const rows:Snapshot[]=[]
 let prior=-1
 d.snapshots.forEach((s,i)=>{
  const total=valueOf(s,account)
  if(total===undefined)return
  const flow=postings.get(s.date)??{whole:0,local:0}
  const gap=prior>=0&&prior!==i-1
  const unknown=gap||s.needsFlow||s.flow===undefined||!near(s.flow,flow.whole)||s.unallocated?.some(key=>same(key,account))
  rows.push({...s,total,flow:unknown?undefined:clean(flow.local),needsFlow:unknown})
  prior=i
 })
 return rows
}
export type Receipt=Pick<import("./ledger").Row,"date"|"account"|"ticker"|"type"|"amount">
// A snapshot is the end of the Beijing posting day. Attribute each posted
// dividend exactly once, in (previous valuation, current valuation].
export function incomeSeries(rows:Snapshot[],events:Receipt[],account?:string):Snapshot[]{
 if(rows.length<2)return rows
 const receipts=events.filter(e=>e.type==="股息"&&e.date>rows[0].date&&(!account||same(account,e.account)))
   .sort((a,b)=>a.date.localeCompare(b.date))
 let cursor=0
 return rows.map(s=>{
  const payouts:NonNullable<Snapshot["payouts"]>=[]
  let cents=0
  while(cursor<receipts.length&&receipts[cursor].date<=s.date){
   const {date,ticker,amount}=receipts[cursor++]
   payouts.push({date,ticker,amount})
   cents+=Math.round(amount*100)
  }
  const {payouts:old,dividend:previous,...base}=s
  return payouts.length?{...base,payouts,dividend:cents/100}:old||previous?base:s
 })
}

export function interval(a:Snapshot,b:Snapshot){
 if(a.needsValue||b.needsValue||b.flow===undefined||b.needsFlow||b.date<=a.date)return null
 const gain=clean(b.total-b.flow-a.total+(b.dividend??0))
 if(!Number.isFinite(gain)||b.total-b.flow<-.000001)return null
 return {gain,rate:a.total>0?gain/a.total*100:null}
}

type Part={ticker:string;gain:number}
function breakdown(d:Data,a:Snapshot,b:Snapshot,gain:number,account?:string):Part[]|undefined{
 if(!a.lots||!b.lots)return
 const active=(name:string)=>!account||same(account,name)
 const lines=new Map<string,{ticker:string;units:number;gain:number}>()
 function entry(broker:string,symbol:string){
  const ticker=shareClass(symbol),key=JSON.stringify([brokerLabel(broker),ticker])
  if(!lines.has(key))lines.set(key,{ticker,units:0,gain:0})
  return lines.get(key)!
 }
 for(const [snap,sign] of [[a,-1],[b,1]] as const){
  let total=0
  for(const [broker,sym,n,p] of snap.lots!){
   if(!active(broker))continue
   total+=n*p
   if(!sym)continue
   const x=entry(broker,sym)
   x.units+=sign*n
   x.gain+=sign*n*p
  }
  if(!near(total,snap.total))return
 }
 for(const t of d.journal??[]){
  if(t.posted<=a.date||t.posted>b.date||t.kind==="现金"||!active(t.account))continue
  const x=entry(t.account,t.ticker),sign=t.action==="buy"?-1:1
  x.units+=sign*t.units
  x.gain+=sign*t.paid
 }
 const combined=new Map<string,number>()
 for(const x of lines.values()){
  if(Math.abs(x.units)>1e-9)return
  combined.set(x.ticker,(combined.get(x.ticker)??0)+x.gain)
 }
 for(const e of b.payouts??[])combined.set(e.ticker,(combined.get(e.ticker)??0)+e.amount)
 const parts=Array.from(combined,([ticker,n])=>({ticker,gain:clean(n)})).sort((x,y)=>y.gain-x.gain||x.ticker.localeCompare(y.ticker))
 if(near(sum(parts,p=>p.gain),gain))return parts
}
export function lastChange(d:Data,account?:string,now=today(),events:Receipt[]=[]){
 const series=incomeSeries(scopeSeries(d,account),events,account)
 const a=series.at(-2),b=series.at(-1)
 if(!a||!b||b.date!==d.snapshots.at(-1)?.date||b.date>now)return
 const change=interval(a,b)
 if(!change)return
 const current=d.positions.filter(p=>!account||same(p.account,account))
 if(!near(sum(current,market),b.total))return
 const single=span(a.date,b.date)===1
 const title=single?(b.date===now?"今日盈亏":"单日盈亏"):"两期盈亏"
 return {...change,title,single,dividend:b.dividend??0,from:a.date,to:b.date,parts:breakdown(d,a,b,change.gain,account)}
}

export type MonthReturn={month:string;from:string;to:string;gain:number;rate:number;partial:boolean}
const priorDay=(day:string)=>new Date(Date.parse(day)-86400000).toISOString().slice(0,10)
// A change across a missing month-end cannot be assigned to one month.
// Keep only measured intervals in that month and mark partial windows.
export function monthsOf(series:Snapshot[]){
 const cells=new Map<string,MonthReturn>()
 for(let i=1;i<series.length;i++){
  const a=series[i-1],b=series[i],month=b.date.slice(0,7)
  if(a.date<priorDay(month+"-01"))continue
  const edge=interval(a,b)
  if(!edge||edge.rate===null){cells.delete(month);continue}
  const prev=cells.get(month)
  const rate=100*((1+(prev?.rate??0)/100)*(1+edge.rate/100)-1)
  if(!Number.isFinite(rate)){cells.delete(month);continue}
  const from=prev?.from??a.date
  const next=new Date(month+"-01")
  next.setUTCMonth(next.getUTCMonth()+1)
  const partial=from!==priorDay(month+"-01")||b.date!==priorDay(next.toISOString().slice(0,10))
  cells.set(month,{month,from,to:b.date,gain:clean((prev?.gain??0)+edge.gain),rate:clean(rate),partial})
 }
 return cells
}

// Track drawdown of a cash-flow-adjusted wealth index, independent of deposits.
// A break in the record cannot be bridged with an assumed return.
export function drawdown(series:Snapshot[]){
 let start=0
 for(let i=1;i<series.length;i++){
  const edge=interval(series[i-1],series[i])
  if(!edge||edge.rate===null)start=i
 }
 const rows=series.slice(start)
 if(rows.length<2)return
 let peak=rows[0].date,high=1,index=1,worst=0,top=peak,low=peak
 const points=rows.map((s,i)=>{
  if(i)index*=1+interval(rows[i-1],s)!.rate!/100
  if(index>=high){high=index;peak=s.date}
  const rate=clean(100*(index/high-1))
  if(rate<worst){worst=rate;top=peak;low=s.date}
  return {date:s.date,rate}
 })
 if(points.some(p=>!Number.isFinite(p.rate)))return
 return {top,low,worst,points,partial:start>0,current:points.at(-1)!.rate}
}

export function durations(items:Pos[],data:Data,book?:Book){
 const held=new Map<string,Map<string,Pos[]>>()
 for(const p of items){
  if(p.kind==="现金")continue
  const key=shareClass(p.ticker),broker=brokerLabel(p.account)
  const byAccount=held.get(key)??new Map<string,Pos[]>()
  byAccount.set(broker,[...byAccount.get(broker)??[],p])
  held.set(key,byAccount)
 }
 const usDay=tradingDay(false)
 return Array.from(held,([ticker,accounts])=>{
  const dates:string[]=[]
  for(const [broker,positions] of accounts){
   const cycle=securityHistory(book??[],data.plans,ticker,broker).sort((a,b)=>a.date.localeCompare(b.date))
   let units=0,since=""
   for(const t of cycle){
    if(t.sell){
     units-=t.units
     if(units<1e-10){units=0;since=""}
    }else{
     if(!units)since=t.date
     units+=t.units
    }
   }
   const gap=sum(positions,p=>p.units)-units
   const smh=ticker==="SMH"&&broker==="uSMART"&&cycle.some(t=>!t.sell&&t.date<="2026-12-16")&&Math.abs(gap-.0001)<1e-8
   if(since&&(Math.abs(gap)<1e-8||smh))dates.push(since)
  }
  let from=dates.length===accounts.size?dates.sort()[0]:undefined
  // The November sale and repurchase moved the existing ETF investment.
  // A later real exit ends the imported cycle.
  if(data.brokerImport&&!data.journal?.some(t=>t.ticker===ticker&&t.closed&&t.date>=data.brokerImport!)){
   if(ticker==="BTC"&&accounts.has("OKX"))from="2026-03-06"
   if((ticker==="VOO"||ticker==="QQQM")&&accounts.has("Charles Schwab")){
    const march=securityHistory(book??[],data.plans,ticker)
     .filter(t=>!t.sell&&!t.transfer&&t.date.startsWith("2026-03-")).map(t=>t.date).sort()
    from=march[0]??(ticker==="VOO"?"2026-03-09":"2026-03-18")
   }
  }
  const day=ticker==="BTC"?today():usDay
  return {ticker,from,days:from&&day>=from?span(from,day):null}
 }).sort((a,b)=>(b.days??-1)-(a.days??-1)||a.ticker.localeCompare(b.ticker))
}
