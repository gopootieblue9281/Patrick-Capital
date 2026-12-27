import {type Data,market,groups,sum,accountAllocations,symbols} from "./model"
import {incomeSeries,interval} from "./pulse"
import {comparePerformance,covers} from "./benchmark"
import {portfolioPeriod} from "./performance"
import {type Row} from "./ledger"
import type {FeedState} from "./feed-types"
import type {Wealth} from "./wealth"

// Read-only cross-check. Running the calculation does not create a valuation.
export function checkPerformance(d:Data,entries:Row[],feed?:FeedState|null,wealth?:Wealth,loaded=true){
 const notes:string[]=[],issues:string[]=[]
 const cents=(n:number)=>Math.round(n*100)
 const mismatch=(a:number,b:number)=>!Number.isFinite(a-b)||Math.abs(a-b)>.005
 const total=sum(d.positions,market)
 if(mismatch(total,sum(groups(d.positions),r=>r.value))||mismatch(total,sum(accountAllocations(d.positions),r=>r.value)))
  issues.push("持仓、标的和券商汇总存在差异。")
 for(const symbol of symbols){
  const price=feed?.prices?.[symbol]
  if(price&&d.plans[symbol].price!==price)issues.push(symbol+" 加仓参考价与最新行情不一致。")
 }
 const values=new Map<string,number>()
 for(const p of d.positions){
  if(values.has(p.ticker)&&values.get(p.ticker)!==p.price)issues.push(p.ticker+" 跨账户使用了不同报价。")
  values.set(p.ticker,p.price)
 }
 if(!loaded)notes.push("历史股息尚未载入。")
 const rows=incomeSeries(d.snapshots,entries),report=portfolioPeriod(rows)
 if("error" in report)notes.push(report.error??"缺少连续持仓快照。")
 else{
  const {first,last,net,gain,dividends}=report
  const posted=entries.filter(e=>e.type==="股息"&&e.date>first.date&&e.date<=last.date)
  const paid=sum(posted,e=>cents(e.amount))/100
  if(mismatch(paid,dividends)||mismatch(last.total-first.total-net+paid,gain))
   issues.push("实收股息、净买入额与区间盈亏存在差异。")
  const changes=report.rows.slice(1).map((s,i)=>interval(report.rows[i],s))
  if(changes.some(x=>!x)||mismatch(sum(changes,e=>e?.gain??0),gain))issues.push("各期盈亏合计与区间盈亏不一致。")
  notes.push(first.date+" 至 "+last.date+" · 区间实收股息 "+posted.length+" 笔")
  const tape=feed?.reinvestment
  const r=comparePerformance(rows,"etf",0,tape)
  if(tape&&r.ready&&r.first&&r.last){
   const same=portfolioPeriod(rows.filter(s=>s.date>=r.first!.date&&s.date<=r.last!.date))
   if("error" in same||Math.abs(same.twr-r.points.at(-1)!.portfolio)>1e-7)issues.push("含息收益率与同期基准图中的组合收益率不一致。")
  }
 }
 if(wealth?.total!=null&&wealth.gain!==null&&mismatch(wealth.total,wealth.base+wealth.gain+wealth.dividends))
  issues.push("全资产估算与期初资产、持仓变动及实收股息不一致。")
 const paired=rows.filter(r=>r.etf)
 const complete=loaded&&paired.length>=2&&covers(feed?.reinvestment,paired[0]?.etf?.day,paired.at(-1)?.etf?.day)
 notes.push(complete?"含息基准已覆盖可比区间。":"含息基准尚未覆盖全部可比日期。")
 return {issues:[...new Set(issues)],notes,full:complete&&!("error" in report)}
}
