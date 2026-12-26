import type {Snapshot} from "./model"
import {windowStart} from "./benchmark"

type Movement={date:string;amount:number}
const day=(d:string)=>Date.parse(d)/86400000
export type MoneyReturn={annual:number|null;period:number|null;days:number;note?:string}

// Positive amounts enter the portfolio. Combine same-day movements and
// liquidate the terminal value exactly once. ACT/365, solving in log growth
// over the observed period to keep very short windows numerically stable.
export function moneyReturn(flows:Movement[],end:string,total:number):MoneyReturn {
 const cash=new Map<string,number>()
 for(const f of flows)cash.set(f.date,(cash.get(f.date)??0)+f.amount)
 cash.set(end,(cash.get(end)??0)-total)
 const points=[...cash].filter(([,v])=>v!==0).sort(([a],[b])=>a.localeCompare(b))
 const first=points[0],last=points.at(-1)
 const days=first?day(end)-day(first[0]):0
 const stop=(note:string):MoneyReturn=>({annual:null,period:null,days,note})
 if(!(days>0))return stop("需要跨日的买卖记录")
 if(!first||!last||first[1]<=0||last[1]>=0||last[0]>end||!Number.isFinite(total)||total<0)
  return stop("现金流缺少有效的投入或回款")
 const scale=points.reduce((a,[,v])=>a+Math.abs(v),0)
 if(!Number.isFinite(scale))return stop("金额超出计算范围")
 const series=points.map(([d,n])=>({t:(day(d)-day(first[0]))/days,v:n/scale}))
 const npv=(log:number)=>series.reduce((a,x)=>a+x.v*Math.exp(-log*x.t),0)
 let lo=-64,hi=64
 if(!(npv(lo)<0&&npv(hi)>0))return stop("无法确定唯一的资金回报率")
 for(let i=0;i<90;i++){
  const mid=(lo+hi)/2
  if(npv(mid)>0)hi=mid
  else lo=mid
 }
 const log=(lo+hi)/2
 // A root with nonnegative running balances is unique: changing the rate
 // moves each later balance in the same direction. Never select an arbitrary
 // root for a stream with multiple reversals of invested capital.
 let balance=0,prev=0
 for(const {t,v} of series){
  balance=balance*Math.exp(log*(t-prev))+v
  if(balance< -1e-9)return stop("中途回款超过模拟余额，无法确定唯一回报率")
  prev=t
 }
 if(!Number.isFinite(balance)||Math.abs(balance)>1e-8)return stop("现金流计算未收敛")
 const annual=Math.expm1(log*365/days)*100,period=Math.expm1(log)*100
 const stable=Number.isFinite(annual)&&annual> -100
 return {days,annual:stable?annual:null,period:period> -100?period:null,note:stable?undefined:"年化结果超出可显示范围"}
}

export function portfolioPeriod(all:Snapshot[],months=0){
 const cutoff=all.length?windowStart(all[all.length-1].date,months):""
 const start=all.findIndex(s=>s.date>=cutoff&&s.total>0)
 const rows=start<0?[]:all.slice(start)
 const first=rows[0],last=rows.at(-1)
 if(!first||!last||first===last)return {error:"需要两天的组合快照，首日市值须大于零。",date:undefined} as const
 const incomplete=rows.find(s=>s.needsValue)
 if(incomplete)return {error:"请先修正 "+incomplete.date+" 的组合市值。",date:incomplete.date} as const
 const legs=[{date:first.date,amount:first.total}]
 let factor=1,added=0,removed=0,dividends=0
 for(let i=1;i<rows.length;i++){
  const {date,total,flow,needsFlow}=rows[i],before=rows[i-1].total
  if(needsFlow||flow===undefined)return {error:"请确认 "+date+" 的净买入额，避免把买入金额当作收益。",date} as const
  if(before<=0||total<flow||!Number.isFinite(factor*(total-flow+(rows[i].dividend??0))/before*100))
   return {error:"请检查期初市值和净买入额，或缩短区间。",date:before<=0?rows[i-1].date:date} as const
  const payout=rows[i].dividend??0
  factor*=(total-flow+payout)/before
  dividends+=payout
  for(const receipt of rows[i].payouts??[])legs.push({date:receipt.date,amount:-receipt.amount})
  if(flow){
   legs.push({date,amount:flow})
   if(flow>0)added+=flow
   else removed-=flow
  }
 }
 const net=added-removed
 return {rows,first,last,added,removed,net,dividends,gain:last.total-first.total-net+dividends,
  twr:100*(factor-1),weighted:moneyReturn(legs,last.date,last.total),legs} as const
}
