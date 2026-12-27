"use client"
import {useEffect,useState} from "react"
import {BookOpen,ChevronDown} from "lucide-react"
import {closingTime} from "./massive"
import {fmt,pct,usd} from "./model"
import type {YearReview} from "./year-end"
import {Modal,Logo} from "./ui"

// Clock from the signed-in server response, not the browser's local calendar.
// Re-evaluate after sleep, tab restore and on first load after the close.
export function useReportingDate(anchor?:{server:number;local:number}){
 const [ready,setReady]=useState(false)
 useEffect(()=>{
  if(!anchor)return
  let timer:number|undefined
  const check=()=>{
   window.clearTimeout(timer)
   const remaining=closingTime-(anchor.server+Date.now()-anchor.local)
   setReady(remaining<=0)
   if(remaining>0)timer=window.setTimeout(check,Math.min(remaining,86400000))
  }
  timer=window.setTimeout(check,0)
  document.addEventListener("visibilitychange",check)
  window.addEventListener("pageshow",check)
  return ()=>{window.clearTimeout(timer);document.removeEventListener("visibilitychange",check);window.removeEventListener("pageshow",check)}
 },[anchor])
 return ready&&!!anchor
}

export function AnnualReview({report,hidden}:{report:YearReview;hidden:boolean}){
 const [open,show]=useState(false)
 const {realized,period,decline,comparative,ranked}=report
 const usdValue=(n:number|null,signed=true)=>n==null?"—":hidden?"••••":usd(n,signed)
 const cents=(n:number|null)=>usdValue(n==null?null:n/100)
 const percent=(n?:number)=>n===undefined?"—":hidden?"••••":pct(n,true)
 const gap=(n:number)=>hidden?"••••":(n>0?"+":n<0?"−":"")+fmt(Math.abs(n))+" 个百分点"
 const states=report.awaiting?"年末收盘数据未齐":report.missingCrypto?"缺少年末数字资产估值":report.complete?"全年":"部分区间"
 return <>
  <button type="button" className="yearOpen" aria-haspopup="dialog" onClick={()=>show(true)}>
   <BookOpen size={18}/><b>2026 年度投资报告</b><span>查看</span>
  </button>
  {open&&<Modal title="2026 年度投资报告" className="incomeModal" close={()=>show(false)}>
   <div className="yearReview">
    <div className="yearHero">
     <small>已实现收益 · USD{realized.partial?" · 已知金额":""}</small>
     <strong>{cents(realized.total)}</strong>
     {realized.groups.map(g=><div className="yearRow" key={g.bucket}><span>{g.bucket}</span><b>{cents(g.cents)}</b></div>)}
    </div>
    <small>全年卖出盈亏与实收股息。{realized.estimated!==null?"部分减仓按移动平均成本估算。":""}{realized.partial?"不完整记录未计入。":""}</small>
    <section><h3>年末持仓</h3>
     <div className="yearRow"><span>持仓市值</span><b>{usdValue(report.total,false)}</b></div>
     <div className="yearRow"><span>浮动盈亏</span><b>{usdValue(report.floating)}</b></div>
     <small>{report.total===null?states+"。":""}美股按年末收盘价。{report.hasBTC&&(report.btcDaily?"BTC 按 OKX 北京时间 12 月 31 日收盘价。":"BTC 按北京时间 12 月 31 日站内快照估值。")}浮盈亏不计入已实现收益。</small>
    </section>
    <section><h3>{report.complete?"全年表现":"已记录区间表现"}</h3>
     {"error" in period?<small>连续估值或资金记录不足。</small>:<>
      <small>{period.first.date} 至 {period.last.date}{!report.complete?" · 非全年":""}</small>
      <div className="yearRow"><span>含股息盈亏</span><b>{usdValue(period.gain)}</b></div>
      <div className="yearRow"><span>时间加权收益率</span><b>{percent(period.twr)}</b></div>
      <div className="yearRow"><span>最大回撤</span><b>{percent(decline?.partial?undefined:decline?.worst)}</b></div>
      {comparative?<>{(["VOO","QQQM"] as const).map((symbol,i)=>{
       const value=i?comparative.ndx:comparative.sp
       return <div className="yearRow" key={symbol}><span>相对 {symbol}</span><b>{gap(period.twr-value)}</b></div>
      })}<small>ETF 按税前分红再投资，组合按已登记实收股息。</small></>:<small>缺少同区间的含分红基准数据。</small>}
     </>}
    </section>
    {!!ranked.length&&<details><summary>已实现收益贡献 <ChevronDown size={16}/></summary>
     {ranked.map(([ticker,value])=><div className="yearRow" key={ticker}><span className="flex"><Logo ticker={ticker}/>{ticker}</span><b>{cents(value)}</b></div>)}
    </details>}
   </div>
  </Modal>}
 </>
}
