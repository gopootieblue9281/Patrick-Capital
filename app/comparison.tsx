"use client"
import {useMemo,useState} from "react"
import {ChevronDown} from "lucide-react"
import {type Data,fmt,pct,usd} from "./model"
import {periods} from "./outcomes"
import {comparePerformance,pair,type Source,type Point} from "./benchmark"
type Props={feed?:import("./feed-types").FeedState|null;loaded?:boolean;checking?:boolean;data:Data;hidden:boolean;manage:(date?:string)=>void;months:number;choose:(n:number)=>void;account?:string}
const series=["portfolio","sp","ndx"] as const
const issues={
 flow:"请确认本期买入金额与卖出金额之差。",
 base:"组合市值为零，不能作为下一期的计算起点。请核对快照或缩短区间。",
 amount:"市值与买卖金额无法匹配，请核对该期记录。",
 ordering:"基准行情的日期早于上一期，请核对快照。"
}
const displayRate=(v:number)=>pct(Math.abs(v)<.005?0:v,true)
function Excess({value}:{value:number}){
 const flat=Math.abs(value)<.005
 return <small className={flat?"":value>0?"up":"down"}>{flat?"组合持平":(value>0?"领先 ":"落后 ")+fmt(Math.abs(value))+" 个百分点"}</small>
}

function Lines({points,source}:{points:Point[];source:Source}){
 const [cursor,set]=useState<number|null>(null)
 const end=points.length-1,idx=cursor===null?end:Math.min(end,cursor)
 const current=points[idx]
 const plot=useMemo(()=>{
  const times=points.map(p=>Date.parse(p.date))
  const xs=times.map(t=>(t-times[0])/(times[times.length-1]-times[0])*100)
  const returns=points.flatMap(p=>series.map(k=>p[k]))
  const low=Math.min(...returns),high=Math.max(...returns)
  const span=Math.max(.04,high-low)
  const step=Math.pow(10,Math.floor(Math.log10(span/4)))
  const tick=[1,2,5,10].map(n=>n*step).find(t=>t>=span/4)??10*step
  const top=Math.max(1,Math.ceil(high/tick)),bottom=Math.min(-1,Math.floor(low/tick))
  const y=(n:number)=>100*(top-n/tick)/(top-bottom)
  const labels=Array.from({length:top-bottom+1},(_,i)=>(top-i)*tick)
  const paths=series.map(k=>points.map((p,i)=>(i?"L":"M")+(xs[i]*10).toFixed(2)+" "+(y(p[k])*2).toFixed(2)).join(""))
  return {xs,labels,y,paths}
 },[points])
 const names=["我的组合",source==="etf"?"VOO":"标普 500",source==="etf"?"QQQM":"纳斯达克 100"]
 function inspect(e:React.PointerEvent<HTMLDivElement>){
  const box=e.currentTarget.getBoundingClientRect()
  const x=(e.clientX-box.left)*100/box.width
  let a=0,b=end
  while(a<b){
   const m=(a+b)>>1
   if(x>(plot.xs[m]+plot.xs[m+1])/2)a=m+1
   else b=m
  }
  set(a)
 }
 return <>
 <div className="benchDates"><b>{points[0].date} 至 {current.date}</b>
 {source==="etf"&&<small>美股收盘 {current.day}</small>}</div>
 <div className="benchResults">
 {series.map((k,i)=><div key={k}>
   <span><i className={k}/>{names[i]}</span><strong>{displayRate(current[k])}</strong>
   {i===0?<small>区间回报</small>:<Excess value={current.portfolio-current[k]}/>}
 </div>)}
 </div>
 <div className="benchChart">
 <div className="benchTouch" role="slider" aria-label="按快照查看组合与基准收益率" tabIndex={0} aria-valuemin={1} aria-valuemax={points.length} aria-valuenow={idx+1}
 aria-valuetext={current.date+"，"+series.map((k,i)=>names[i]+" "+displayRate(current[k])).join("，")}
 onKeyDown={e=>{
  if(!["ArrowLeft","ArrowRight","ArrowUp","ArrowDown","Home","End","Escape"].includes(e.key))return
  e.preventDefault()
  if(e.key==="End"||e.key==="Escape")set(null)
  else if(e.key==="Home")set(0)
  else set(Math.min(end,Math.max(0,idx+(["ArrowLeft","ArrowDown"].includes(e.key)?-1:1))))
 }} onPointerDown={inspect} onPointerMove={inspect} onPointerLeave={()=>set(null)} onPointerCancel={()=>set(null)} onBlur={()=>set(null)}>
 {plot.labels.map(n=><div className={"benchTick"+(n===0?" zero":"")} key={n} style={{top:plot.y(n)+"%"}}><small>{fmt(n,2,0)}%</small></div>)}
 <svg width="100%" height="100%" viewBox="0 0 1000 200" preserveAspectRatio="none" aria-hidden="true">
 {[2,1,0].map(i=><path key={i} d={plot.paths[i]} className={series[i]} vectorEffect="non-scaling-stroke" fill="none" strokeWidth={i===0?3:2.2} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={i===1?"8 5":i===2?"2 5":undefined}/>)}
 </svg>
 {cursor!==null&&<i className="benchGuide" style={{left:plot.xs[idx]+"%"}}/>}
 {[2,1,0].map(i=><i key={i} className={"benchDot "+series[i]} style={{left:plot.xs[idx]+"%",top:plot.y(current[series[i]])+"%"}}/>)}
 </div>
 <div className="flex between"><small>{points[0].date}</small><small className={idx!==end?"vCursor":""}>{idx!==end?"截至 ":""}{current.date}</small></div>
 </div>
 </>
}

export function Comparison({data,hidden,manage,months,choose,account,feed,loaded,checking}:Props){
 const rows=data.snapshots
 const [mode,setMode]=useState<Source|null>(null)
 const hasLegacy=rows.filter(s=>s.sp&&s.ndx).length>=2
 const source=hasLegacy?(mode??(rows.filter(s=>s.etf).length<2?"index":"etf")):"etf"
 const auto=source==="etf"
 const [priceOnly,setPriceOnly]=useState(false)
 const tape=auto&&loaded&&!priceOnly?feed?.reinvestment:undefined
 const {r,trimmed,total}=useMemo(()=>{
  function compare(list:typeof rows){
   const price=comparePerformance(list,source,months)
   if(!tape||!price.ready)return {result:price,total:false}
   const total=comparePerformance(list,source,months,tape)
   return total.ready?{result:total,total:true}:{result:price,total:false}
  }
  const {result:full,total}=compare(rows)
  if(full.problem){
   const start=full.problem.date
   const tail=rows.filter(s=>s.date>=start&&s.date>=full.from!&&s.date<=full.through!)
   let first=0
   for(let i=0;i<tail.length;i++){
    const s=tail[i]
    if(s.needsValue||s.total<=0)first=i+1
    else if(s.needsFlow||s.flow===undefined||s.flow>s.total)first=i
   }
   const recent=compare(tail.slice(first))
   if(recent.result.ready)return {r:recent.result,trimmed:true,total:recent.total}
  }
  return {r:full,trimmed:false,total}
 },[rows,source,months,tape])
 const first=r.first,p=first&&pair(first,source),issue=r.problem
 return <section className="card module benchmark" aria-label="投资业绩基准对比">
 <div className="flex between benchTitle"><h2>业绩基准对比</h2>
 {auto?<div className="seg returnMode" role="group" aria-label="收益口径">
 <button aria-pressed={total} onClick={()=>setPriceOnly(false)} disabled={!loaded||!feed?.reinvestment||!total&&!priceOnly}>含股息</button>
 <button aria-pressed={!total} onClick={()=>setPriceOnly(true)}>仅价格</button>
 </div>:<small>指数价格回报</small>}</div>
 <div className="benchControls">
 {hasLegacy&&<div className="seg" role="group" aria-label="基准来源">
 <button aria-pressed={auto} onClick={()=>setMode("etf")}>ETF 代理</button>
 <button aria-pressed={!auto} onClick={()=>setMode("index")}>历史指数</button></div>}
 <div className="seg" role="group" aria-label="基准区间">{periods.map(([n,label])=><button key={n} aria-pressed={n===months} onClick={()=>choose(n)}>{label}</button>)}</div>
 </div>
 {auto&&!priceOnly&&!total&&r.ready&&<small className="returnNote">{!loaded?"股息台账未载入":checking||!feed?"分红数据加载中":"分红数据未覆盖所选区间"} · 双方均按价格比较</small>}
 {total&&<small className="returnNote">组合按实收股息 · ETF 按税前分红再投资</small>}
 {issue?<div className="benchPending" role="status"><div><b>{issue.date} · {issue.reason==="flow"?(account?"账户买卖记录不完整":"净买入额未确认"):"快照待核对"}</b><small>{account&&issue.reason==="flow"?"这期没有可归属到该账户的买卖记录，可切换至全部账户查看组合表现。":issues[issue.reason]}</small></div>
 <button className="secondary" onClick={()=>manage(issue.date)}>{issue.reason==="flow"?"检查买卖记录":"核对快照"}</button></div>:
 r.ready?<><Lines points={r.points} source={source} key={source+months}/>
 {trimmed&&<small>早期记录有缺口，显示从 {r.first?.date} 起的连续可比区间。</small>}
 {auto&&r.first?.etf?.day===r.last?.etf?.day&&<small>两端沿用同一美股收盘价，基准涨跌为零。</small>}</>:
 <div className="benchEmpty">
 <b>{p&&first?"起点已记录 · "+first.date:!r.count?"等待组合快照":r.matched?"等待正数起始市值":auto?"等待完整的美股收盘价":"等待指数点位"}</b>
 {p&&first&&<div className="benchBase">
 <div><small>组合市值</small><strong>{hidden?"••••":usd(first.total)}</strong></div>
 <div><small>{auto?"VOO":"标普 500"}</small><strong>{auto?usd(p.a):fmt(p.a)}</strong></div>
 <div><small>{auto?"QQQM":"纳斯达克 100"}</small><strong>{auto?usd(p.b):fmt(p.b)}</strong></div>
 </div>}
 <small>{account?"需有两期记录该账户市值及基准价格的快照。":"两期市值匹配到基准价格后，即可比较。"}</small>
 </div>}
 <details className="benchMethod"><summary>收益计算口径<ChevronDown size={16}/></summary>
 <div>
 <p>{account?"仅统计所选账户的持仓，剔除买卖金额的影响。":"仅统计股票、ETF 和 BTC，不含现金和 QDII。月度全资产快照单独保存。"}</p>
 {r.ready&&<p>{r.points.length} 个共同观测日{!hidden&&" · 区间净买入 "+usd(r.external,true)}。{r.from!==r.first?.date||r.through!==r.last?.date||r.points.length!==r.used?"只连结有基准价格的日期，期间买卖金额仍计入。":""}</p>}
 <p>以首个共同观测日为起点。期末市值扣除净买入额{total?"、加上当期实收股息":""}后除以上期市值，各期连乘后减 1。假设买卖发生在期末，日内或间隔较长时为近似值。</p>
 <p>组合收益率减去同期基准涨跌幅，得到跑赢或落后的百分点。美股休市沿用最近收盘价，BTC 可能继续波动。</p>
 <p>{total?"组合按北京时间计入两期快照之间已登记的到账股息。自动再投资随持仓更新。VOO、QQQM 按除息日收盘价将税前分红再投资，未扣税费。":"组合和基准均按价格变动计算，单独到账的股息不计入本图。"}{account?"未指定券商的股息仅计入全部账户。":""}</p>
 {r.ready&&auto&&<p>对应美股收盘日从 {r.first?.etf?.day} 到 {r.last?.etf?.day}。行情来自 Massive。</p>}
 </div></details>
 </section>
}
