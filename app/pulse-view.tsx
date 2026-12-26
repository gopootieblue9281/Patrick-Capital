"use client"
import {useId,useMemo,useState,type ReactNode} from "react"
import {ChevronDown,ChevronRight} from "lucide-react"
import {type Book,type Pos,type Data,type Snapshot,fmt,usd,pct,today} from "./model"
import {durations,drawdown,monthsOf,lastChange} from "./pulse"
import {closedStocks} from "./closed"
import {closedNames} from "./closed-stocks"
import type {ClosedArchive,IncomeSource} from "./model"
import {Logo,Modal,Select} from "./ui"

const tone=(n:number)=>Math.abs(n)<.005?"":n>0?"up":"down"
const money=(n:number,h:boolean)=>h?"••••":usd(Math.abs(n)<.005?0:n,true)
const rate=(n:number)=>pct(Math.abs(n)<.005?0:n,true)
const stamp=(a:string,b:string)=>a.slice(0,4)===b.slice(0,4)?a.slice(5)+" 至 "+b.slice(5):a+" 至 "+b

export function Fold({title,hint,children}:{title:string;hint?:string;children:ReactNode}){
 const [open,set]=useState(false)
 return <details className="vFold" onToggle={e=>set(e.currentTarget.open)}>
 <summary>{title}{hint&&<small>{hint}</small>}<ChevronDown size={17}/></summary>
 {open&&children}
 </details>
}

type DailyProps={receipts?:import("./pulse").Receipt[];data:Data;hidden:boolean;account?:string}
export function DailyLink({data,receipts,hidden,account}:DailyProps){
 const [visible,show]=useState(false)
 const now=today(),day=lastChange(data,account,now,receipts)
 if(!day?.single||day.to!==now)return null
 const parts=[...day.parts??[]].sort((a,b)=>Math.abs(b.gain)-Math.abs(a.gain))
 return <>
  <button className="vToday" type="button" onClick={()=>show(true)} aria-haspopup="dialog">
   <span>今日盈亏</span><b className={hidden?"":tone(day.gain)}>{money(day.gain,hidden)}</b>
   {!hidden&&day.rate!==null&&<span className={tone(day.rate)}>{rate(day.rate)}</span>}
   <ChevronRight size={14} aria-hidden/>
  </button>
  {visible&&<Modal title="今日盈亏" close={()=>show(false)}>
   <div className="recordDaily">
    <div className="flex between"><small>{day.to} · 北京时间</small><b className={hidden?"":tone(day.gain)}>{money(day.gain,hidden)}</b></div>
    {parts.map(x=><div className="recordLine" key={x.ticker}>
     <Logo ticker={x.ticker}/><b>{x.ticker}</b><b className={hidden?"":tone(x.gain)}>{money(x.gain,hidden)}</b>
    </div>)}
    <small>较昨日市值的变化，已扣除净买入金额{day.dividend>0?"，含实收股息 "+money(day.dividend,hidden):""}。</small>
   </div>
  </Modal>}
 </>
}

export function CalendarReturns({series,hidden}:{series:Snapshot[];hidden:boolean}){
 const months=useMemo(()=>Array.from(monthsOf(series).values()).reverse(),[series])
 const years=[...new Set(months.map(x=>x.month.slice(0,4)))]
 const [selected,pick]=useState("")
 const year=years.includes(selected)?selected:years[0]
 return <section className="card module recordMonths">
  <div className="flex between vHead"><h2>月度盈亏</h2>
   {years.length>1?<Select value={year} extra="plain" label="年份" options={years.map(y=>({id:y,name:y+" 年"}))} onChange={pick}/>:year&&<small>{year} 年</small>}
  </div>
  {!months.length&&<small>暂无可比较的持仓记录</small>}
  {months.filter(x=>x.month.startsWith(year)).map(x=><div className="recordLine" key={x.month}>
   <span>{Number(x.month.slice(5))} 月{x.partial&&<small>{stamp(x.from,x.to)}</small>}</span>
   <b className={hidden?"":tone(x.gain)}>{money(x.gain,hidden)}</b>
   {!hidden&&<span className={tone(x.rate)}>{rate(x.rate)}</span>}
  </div>)}
 </section>
}

export function Drawdown({series}:{series:Snapshot[]}){
 const d=useMemo(()=>drawdown(series),[series])
 const id=useId().replaceAll(":","")
 if(!d)return <section className="card module vDraw"><h2>历史最大回撤</h2><small>需要至少两期市值和已确认的买卖金额记录。</small></section>
 const first=d.points[0].date,end=d.points.at(-1)!.date,span=Date.parse(end)-Date.parse(first)
 const x=(t:string)=>1000*(Date.parse(t)-Date.parse(first))/span
 const line=d.points.map(p=>x(p.date).toFixed(2)+","+(d.worst?100*p.rate/d.worst:0).toFixed(2)).join(" ")
 return <section className="card module vDraw">
 <div className="flex between vHead"><h2>{d.partial?"连续区间最大回撤":"历史最大回撤"}</h2><small>{d.points.length} 期</small></div>
 <div className="vBig"><strong className={tone(d.worst)}>{pct(d.worst)}</strong><small>最近一期 {pct(d.current)}</small></div>
 <div className="vValley">
 <svg viewBox="0 0 1000 110" preserveAspectRatio="none" width="100%" height="100%" role="img" aria-label={"回撤走势，最大回撤 "+pct(d.worst)}>
 <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="currentColor" stopOpacity=".04"/><stop offset="100%" stopColor="currentColor" stopOpacity=".24"/></linearGradient></defs>
 <polygon points={"0,0 "+line+" 1000,0"} fill={"url(#"+id+")"}/>
 <polyline points={line} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/>
 </svg>{d.worst<0&&<i style={{left:x(d.low)/10+"%"}}/>}</div>
 <div className="flex between"><small>{first}</small><small>{end}</small></div>
 {d.worst<0?<div className="vPair"><div><small>前期高点</small><b>{d.top}</b></div><div><small>回撤低点</small><b>{d.low}</b></div></div>:<small>已记录的估值点之间没有回撤。</small>}
 <details className="rxExplain"><summary>最大回撤计算口径</summary><p>扣除每期买卖金额的影响，计入实收股息，再看组合从高点到之后低点的最大跌幅。只比较已有快照，日内或缺失日期的波动无法还原。{d.partial&&"早期记录有缺口，仅使用最近可连续计算的区间。"}</p></details>
 </section>
}

export function HoldingTime({items,data,book,archive,income,account}:{items:Pos[];data:Data;book?:Book;archive?:ClosedArchive;income?:IncomeSource;account?:string}){
 const past=useMemo(()=>closedStocks(data,book,income,archive,account),[data,book,income,archive,account])
 const rows=useMemo(()=>durations(items,data,book),[items,data,book])
 const [all,show]=useState(false)
 return <section className="card module vAge">
 <div className="flex between vHead"><h2>持仓时间</h2><small>本轮买入至今</small></div>
 {!rows.length&&<small>当前没有非现金持仓。</small>}
 <div>{rows.slice(0,all?undefined:6).map(r=><div key={r.ticker} className="vAgeRow">
 <Logo ticker={r.ticker}/><b>{r.ticker}</b><small>{r.from??"缺少起始记录"}</small><b>{r.days===null?"—":r.days===0?"今天":fmt(r.days,0,0)+" 天"}</b>
 </div>)}</div>
 {rows.length>6&&<button className="textButton rxFold" onClick={()=>show(!all)} aria-expanded={all}>{all?"收起":"查看全部 "+rows.length+" 个标的"}<ChevronDown size={15}/></button>}
 <details className="rxExplain"><summary>持仓起算规则</summary><p>VOO 和 QQQM 从首次买入算起，迁移至嘉信延续计时。BTC 按确认的起始日计算。其他持仓从本轮建仓日算起，减仓不中断，清仓再买重新计时。跨账户显示仍持有的各轮中最早的日期，现金不参与。美股按美东日期，BTC 按北京时间，缺少可核实的起点时留空。</p></details>
 {!!past.length&&<details className="rxExplain vClosedAge"><summary>已清仓个股 · {past.length} 笔</summary>
 {past.map((r,i)=><div className="pastAge" key={r.ticker+i}>
 <Logo ticker={r.ticker}/><div><b>{r.ticker}</b> <small>{closedNames[r.ticker]}</small>
 <small style={{display:"block"}}>{r.opened} 至 {r.closed}</small></div>
 <b>{(Date.parse(r.closed)-Date.parse(r.opened))/86400000} 天</b></div>)}
 </details>}
 </section>
}
