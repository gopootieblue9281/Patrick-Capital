import {type Activity,type Data,type Book,type AnnualSeed,type IncomeSource,type IncomeEvent,type ClosedArchive,
 brokerLabel,shareClass,knownFunds,today,sum,reconcileReceipts} from "./model"
import {sectorOf} from "./sectors"
import {mergeEntries} from "./returns"

export type AnnualInputs={
 data:Data;book?:Book;income?:IncomeSource;seed?:AnnualSeed;archive?:ClosedArchive;account?:string
}
export const buckets=["个股卖出","ETF 卖出","实收股息","其他卖出"] as const
export type Bucket=typeof buckets[number]
type Fill={date:string;units:number;price:number;average?:number}
export type Realized={
 date:string;ticker:string;account:string;bucket:Bucket;cents:number|null
 label:string;estimated:boolean;fills:Fill[];prior?:number
}
type Day={buys:Book;sells:Book;exit?:IncomeEvent;local?:Activity[]}
type Ledger={ticker:string;account:string;bucket:Bucket;days:Map<string,Day>}

const tolerance=1e-8
const cents=(x:number)=>Math.sign(x)*Math.round((Math.abs(x)+1e-9)*100)
const yearOf=(date:string)=>date.slice(0,4)
const identity=(ticker:string,account:string)=>JSON.stringify([shareClass(ticker),brokerLabel(account)])
const daySide=(t:Book[number])=>identity(t[0],t[2])+t[1]+t[6]
export const net=(rows:Realized[])=>rows.some(r=>r.cents!==null)?sum(rows,r=>r.cents??0):null

// Fill holes in older exports by day and side. All same-day broker fills in the
// primary journal stay together. Never add up two copies of a sale or dividend.
export function annualSources({book,income,data,archive,seed}:AnnualInputs){
 const trades=book?.slice()??[]
 const seen=new Set(trades.map(daySide))
 for(const fallback of [archive?.trades,seed?.trades]){
  if(!fallback)continue
  const missing=fallback.filter(t=>!seen.has(daySide(t)))
  trades.push(...missing)
  missing.forEach(t=>seen.add(daySide(t)))
 }
 const cash=new Map<string,IncomeEvent>()
 const receipts=[...(seed?.income.rows??[]),...(archive?.confirmed.rows??[]),...mergeEntries(income,data.entries).rows]
 for(const e of reconcileReceipts(receipts)){
  cash.set(identity(e[1],e[2])+e[0]+(e[3]==="dividend"?"div":"exit"),e)
 }
 return {trades,cash}
}

// Reconstruct cost from fills, without using today's break-even price, quotes,
// or position size. A sale takes out proportional cost, not its proceeds.
function realize({ticker,account,bucket,days}:Ledger):Realized[]{
 let units=0,cost=0,missing=false,pending:Realized[]=[]
 const result:Realized[]=[]
 for(const [date,{buys,sells,exit,local}] of [...days].sort(([a],[b])=>a.localeCompare(b))){
  for(const t of buys){units+=t[3];cost+=t[5]}
  if(!sells.length&&!exit)continue
  const sold=sum(sells,t=>t[3])
  const migration=sells.some(t=>t[7])||exit?.[3]==="transfer"
  // A small recent purchase can cover a sale without explaining the opening
  // balance. Respect the recorded pre-sale position, including intraday order.
  const localOnly=!migration&&local?.length===sells.length
  const opening=localOnly?local[0]?.before?.[0]:undefined
  const mismatch=opening!==undefined?Math.abs(opening-units)>tolerance:
   localOnly&&local.at(-1)?.closed===false&&Math.abs(units-sold)<=tolerance
  const average=!missing&&!mismatch&&units>0&&sold<=units+tolerance?cost/units:undefined
  const fills:Fill[]=sells.map(t=>({date,units:t[3],price:t[4],average}))
  if(exit){
   // Posted P&L covers the whole cycle. Within the same year keep all the
   // underlying sale fills on one line. Prior-year sales stay in their year.
   const prior=pending.filter(r=>yearOf(r.date)!==yearOf(date))
   const earlier=pending.filter(r=>yearOf(r.date)===yearOf(date))
   const offset=net(prior)??0
   result.push(...prior,{ticker,account,bucket,date,label:migration?"迁移清仓":"清仓",
    cents:prior.some(r=>r.cents===null)?null:exit[4]-offset,estimated:prior.length>0,
    prior:prior.length?offset:undefined,fills:[...earlier.flatMap(r=>r.fills),...fills]})
   pending=[];units=cost=0;missing=false
   continue
  }
  const flat=average!==undefined&&Math.abs(units-sold)<=tolerance
  // Unpriced sales and unconfirmed transfers are never treated as zero-cost gains.
  // If the historical book lacks opening lots, only use the average
  // captured before an actual sale, never the latest market price.
  const fallback=average===undefined&&localOnly&&local.every(t=>t.average!==undefined)
  const gain=fallback?sum(local,t=>cents(t.paid-t.units*t.average!)):
    average===undefined||migration?null:cents(sum(sells,t=>t[5])-sold*average)
  pending.push({date,ticker,account,bucket,cents:gain,label:migration?"迁移卖出":flat||fallback&&local.at(-1)?.closed?"清仓":"减仓",estimated:true,
   fills:fallback?local.map(({date,units,price,average})=>({date,units,price,average})):fills})
  if(average===undefined){
   if(fallback&&local.at(-1)?.closed){result.push(...pending);pending=[];units=cost=0;missing=false}
   else missing=true
   continue
  }
  units-=sold;cost=units*average
  if(flat){result.push(...pending);pending=[];units=cost=0}
 }
 return [...result,...pending]
}

export function annualHistory(inputs:AnnualInputs){
 const {data,seed,account,book,archive,income}=inputs
 const {trades,cash}=annualSources(inputs)
 const matches=(name:string)=>!account||brokerLabel(account)===brokerLabel(name)
 const kinds=new Map(data.positions.map(p=>[shareClass(p.ticker),p.kind]))
 for(const t of data.journal??[])if(!kinds.has(t.ticker))kinds.set(t.ticker,t.kind)
 const ledgers=new Map<string,Ledger>()
 const rows:Realized[]=[]
 function dayFor(symbol:string,broker:string,date:string){
  const ticker=shareClass(symbol),id=identity(ticker,broker)
  let ledger=ledgers.get(id)
  if(!ledger){
   const kind=kinds.get(ticker)
   const bucket:Bucket=kind==="指数基金"||knownFunds.has(ticker)||data.look[ticker]?"ETF 卖出":
    kind==="个股"||sectorOf(ticker)!=="行业待识别"?"个股卖出":"其他卖出"
   ledger={ticker,account:brokerLabel(broker),bucket,days:new Map()}
   ledgers.set(id,ledger)
  }
  const day:Day=ledger.days.get(date)??{buys:[],sells:[]}
  ledger.days.set(date,day)
  return day
 }
 for(const t of trades){
  if(!matches(t[2]))continue
  const day=dayFor(t[0],t[2],t[1])
  if(t[6])day.sells.push(t)
  else day.buys.push(t)
 }
 for(const t of data.journal??[])if(t.action==="sell"&&matches(t.account)){
  const day=dayFor(t.ticker,t.account,t.date)
  if(day.sells.some(s=>Math.abs(s[3]-t.units)<1e-9&&Math.abs(s[4]-t.price)<1e-7))(day.local??=[]).push(t)
 }
 for(const e of cash.values()){
  const [date,ticker,broker,kind,amount]=e
  if(!matches(broker))continue
  if(kind==="dividend")rows.push({date,ticker:shareClass(ticker),account:brokerLabel(broker),bucket:"实收股息",
   label:"股息到账",cents:amount,estimated:false,fills:[]})
  else dayFor(ticker,broker,date).exit=e
 }
 for(const ledger of ledgers.values())rows.push(...realize(ledger))
 rows.sort((a,b)=>b.date.localeCompare(a.date)||a.ticker.localeCompare(b.ticker))
 // The early sales lack account attribution and opening costs. Report them
 // only at portfolio level, separate from the priced ledger.
 const gaps=(seed?.gaps??[]).filter(([year,ticker,qty])=>!account&&!rows.some(r=>
  r.ticker===ticker&&yearOf(r.date)===year&&r.bucket!=="实收股息"&&
  (r.cents!==null||r.fills.some(f=>Math.abs(f.units-qty)<tolerance))))
 const current=yearOf(today())
 const years=[...new Set([current,...rows.map(r=>yearOf(r.date)),...gaps.map(g=>g[0])])].sort().reverse()
 const missingSource=!income||!book||!archive||!seed
 return {years,rows,gaps,missingSource,current}
}

export function annualReport(history:ReturnType<typeof annualHistory>,year:string){
 const records=history.rows.filter(r=>yearOf(r.date)===year)
 const rows=records.filter(r=>r.cents!==null)
 const gaps=history.gaps.filter(g=>g[0]===year)
 const skipped=records.filter(r=>r.cents===null)
 const partial=history.missingSource||gaps.length>0||skipped.length>0
 const groups=buckets.filter(b=>b!=="其他卖出"||records.some(r=>r.bucket===b)).map(bucket=>{
  const items=rows.filter(r=>r.bucket===bucket)
  return {bucket,items,cents:net(items)}
 })
 return {year,rows,groups,gaps,skipped,partial,missingSource:history.missingSource,
  total:net(rows),confirmed:net(rows.filter(r=>!r.estimated)),estimated:net(rows.filter(r=>r.estimated))}
}
