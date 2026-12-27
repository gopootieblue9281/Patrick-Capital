import {type AnnualInputs,annualHistory,annualReport} from "./annual"
import {market,sum,shareClass,type Snapshot,type Data} from "./model"
import {comparePerformance,type Reinvestment} from "./benchmark"
import {ledger,floating} from "./ledger"
import {investmentView} from "./wealth"
import {drawdown,incomeSeries} from "./pulse"
import {portfolioPeriod} from "./performance"
import {closingTime} from "./massive"

const end="2026-12-31",start="2025-12-31"

// Build the report only once the exchange has closed. Later corrections to
// the ledger remain visible. A current price is never used as a closing mark.
export function yearReview(input:AnnualInputs,tape:Reinvestment|undefined,now:number){
 if(!Number.isFinite(now)||now<closingTime||input.account)return
 const close=input.data.closing2026
 const book=input.book?.filter(t=>t[1]<=end)
 const view=investmentView(input.data)
 const data:Data={...view,positions:close?.positions??[],journal:view.journal?.filter(t=>t.date<=end),
  entries:view.entries?.filter(e=>e[0]<=end)}
 const source={...input,data,book}
 const realized=annualReport(annualHistory({...source,data:{...data,positions:close?.positions??view.positions}}),"2026")
 const contributions=new Map<string,number>()
 for(const row of realized.rows)contributions.set(row.ticker,(contributions.get(row.ticker)??0)+row.cents!)
 const ranked=[...contributions].sort((a,b)=>b[1]-a[1])
 const result=ledger(source)
 const amounts=floating(data,{...result,book:result.book.filter(t=>t[1]<=end),
  cash:new Map([...result.cash].filter(([,e])=>e[0]<=end))})
 const snapshots:Snapshot[]=data.snapshots.filter(s=>s.date>=start&&s.date<=end)
 const tail=snapshots.at(-1)
 const total=close&&!close.missingCrypto?sum(close.positions,market):null
 // When the US close arrives in January Beijing time, attach it to Dec 31
 // only in this derived view. Keep the original, dated net purchase amount.
 if(tail&&close&&total!==null&&tail.date===end&&!tail.needsValue){
  snapshots[snapshots.length-1]={...tail,total,etf:{day:end,voo:close.voo,qqqm:close.qqqm}}
 }
 // A visit after Dec 31 can supply a closing point without a Dec 31 visit.
 // Require the same positions and no intervening flows. Never save this to the timeline.
 if(tail&&tail.date<end&&close&&total!==null&&!tail.needsValue&&tail.lots&&
    !data.journal?.some(t=>t.date>tail.date||t.posted>tail.date)){
  const lots=tail.lots.filter(([,ticker])=>!!ticker)
  if(lots.length===close.positions.length&&close.positions.every(p=>{
   const index=lots.findIndex(([a,t,u])=>a===p.account&&shareClass(t)===shareClass(p.ticker)&&Math.abs(u-p.units)<1e-10)
   if(index<0)return false
   lots.splice(index,1)
   return true
  }))snapshots.push({date:end,total,flow:0,etf:{day:end,voo:close.voo,qqqm:close.qqqm}})
 }
 const series=incomeSeries(snapshots,result.rows)
 const period=portfolioPeriod(series)
 const complete=!("error" in period)&&period.first.date===start&&period.last.date===end&&
  period.last.etf?.day===end&&period.first.etf?.day===start&&total!==null
 const comp=tape&&input.income?comparePerformance(series,"etf",0,tape):null
 const comparative=comp?.ready&&comp.first?.date===series[0]?.date&&comp.last?.date===series.at(-1)?.date?comp.points.at(-1):undefined
 const decline=!("error" in period)?drawdown(series):undefined
 return {realized,ranked,complete,period,decline,comparative,total,
  floating:close&&!close.missingCrypto&&!amounts.missing?amounts.net:null,
  awaiting:!close,missingCrypto:!!close?.missingCrypto,hasBTC:!!close?.positions.some(p=>p.ticker==="BTC"),btcDaily:!!close?.btcDaily}
}
export type YearReview=NonNullable<ReturnType<typeof yearReview>>
