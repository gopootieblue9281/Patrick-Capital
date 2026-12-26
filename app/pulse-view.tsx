"use client"
import {useId,useMemo,useState,type ReactNode} from "react"
import {ChevronDown,CalendarDays} from "lucide-react"
import {type Book,type Pos,type Data,type Snapshot,fmt,usd,pct,today} from "./model"
import {durations,drawdown,monthsOf,lastChange} from "./pulse"
import {closedStocks} from "./closed"
import {closedNames} from "./closed-stocks"
import type {ClosedArchive,IncomeSource} from "./model"
import {Logo,Select} from "./ui"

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
export function DailyLink({data,receipts,hidden,account,open}:DailyProps&{open:()=>void}){
 const day=lastChange(data,account,today(),receipts)
 if(!day)return <button className="vToday" onClick={open}><span>今日盈亏</span><b>—</b><span>查看说明</span></button>
 const label=day.single&&day.to!==today()?day.to.slice(5)+" 盈亏":day.title
 return <button className="vToday" onClick={open} aria-label={"查看"+label+(day.parts?.length?"贡献":"明细")}>
  <span>{label}</span><b className={hidden?"":tone(day.gain)}>{money(day.gain,hidden)}</b>
  {!hidden&&day.rate!==null&&<span className={tone(day.rate)}>{rate(day.rate)}</span>}
  <span>{day.parts?.length?"看贡献":"看明细"}</span>
 </button>
}

export function Daily({data,receipts,hidden,account,manage}:DailyProps&{manage:(date?:string)=>void}){
 const day=lastChange(data,account,today(),receipts)
 const [all,expand]=useState(false)
 const parts=day?.parts??[]
 const changed=parts.filter(x=>Math.abs(x.gain)>=.005)
 const peak=Math.max(.005,...parts.map(x=>Math.abs(x.gain)))
 const top=[...changed].sort((a,b)=>Math.abs(b.gain)-Math.abs(a.gain)).slice(0,5).sort((a,b)=>b.gain-a.gain)
 const last=data.snapshots.at(-1)
 return <section className="card module vDaily" id="daily">
 <div className="flex between vHead"><h2>{day?.title??"每日盈亏"}</h2>
 <small>{day?day.single?day.to:stamp(day.from,day.to):"北京时间"}</small></div>
 {!day?<div className="vEmpty">
 <CalendarDays size={22}/><b>{last?.needsValue||last?.needsFlow?"这期估值或买卖金额尚未确认":"还没有两期可比较的估值"}</b>
 <small>{account?"需要连续两期账户市值和买卖记录。手动改持仓后，无法区分转仓和买卖的那一期会跳过。":"有两天的市值和对应买卖记录后，这里会显示盈亏和贡献排名。"}</small>
 <button className="textButton" onClick={()=>manage(last?.date)}>查看组合快照</button></div>:<>
 <div className="vBig"><strong className={hidden?"":tone(day.gain)}>{money(day.gain,hidden)}</strong>
 {!hidden&&day.rate!==null&&<b className={tone(day.rate)}>{rate(day.rate)}</b>}</div>
 <div className="vDailyLabel flex between"><b>盈亏贡献</b><small>{day.dividend>0?"含实收股息 "+money(day.dividend,hidden):"已扣除买卖金额"}</small></div>
 {!day.parts?<small className="vNote">两期持仓或成交明细不全，暂时只显示总额。两期明细齐全后会自动列出贡献。</small>:!changed.length&&!all?<small>各标的盈亏四舍五入后均为零。</small>:null}
 <div className="vContributions">{(all?parts:top).map(x=><div className="vMover" key={x.ticker}>
  <Logo ticker={x.ticker}/><b>{x.ticker}</b>
  <div className="vDiverge">{!hidden&&<i className={tone(x.gain)} style={{width:Math.abs(x.gain)/peak*50+"%",[x.gain<0?"right":"left"]:"50%"}}/>}</div>
  <b className={hidden?"":tone(x.gain)}>{money(x.gain,hidden)}</b>
 </div>)}</div>
 {parts.length>top.length&&<button className="textButton rxFold" aria-expanded={all} onClick={()=>expand(!all)}>{all?"收起":"查看全部 "+parts.length+" 个标的"}<ChevronDown size={15}/></button>}
 <details className="rxExplain"><summary>盈亏计算口径</summary>
 <p>用北京时间 {day.from} 和 {day.to} 两天最后记录的市值相减，扣除净买入额，加上已登记实收股息。{!day.single&&"期间有缺失日期，只能显示两期差额。"}{account&&"只计算该账户的持仓。"}</p>
 <p>单个标的按市值变化加卖出款和实收股息、减买入款计算。同一标的跨账户合并，持平项可在全部标的中查看。</p>
 <p>美股按最近收盘价，BTC 按最近可用报价。两者使用同一组快照，价格更新时间可能不同。现金股息按到账日计入收益，不加入持仓市值。</p>
 </details></>}
 </section>
}

export function CalendarReturns({series,hidden}:{series:Snapshot[];hidden:boolean}){
 const cells=useMemo(()=>monthsOf(series),[series])
 const years=[...new Set([today(),...series.map(s=>s.date)].map(s=>s.slice(0,4)))].sort().reverse()
 const [selected,pick]=useState(""),[month,set]=useState("")
 const year=years.includes(selected)?selected:series.at(-1)?.date.slice(0,4)??years[0]
 const slots=Array.from({length:12},(_,i)=>year+"-"+String(i+1).padStart(2,"0"))
 const key=month.startsWith(year)?month:[...slots].reverse().find(k=>cells.has(k))
 const active=key&&cells.get(key)
 return <section className="card module vHeat">
 <div className="flex between vHead"><h2>月度收益</h2>
 <Select value={year} extra="plain" label="月度收益年份" options={years.map(y=>({id:y,name:y+" 年"}))} onChange={v=>{pick(v);set("")}}/></div>
 <div className="vCalendar">{slots.map((k,i)=>{
  const cell=cells.get(k),n=cell?.rate??0
  const fill=tone(n)==="up"?"var(--up)":tone(n)==="down"?"var(--down)":"var(--muted)"
  return <button type="button" aria-pressed={k===key} key={k} onClick={()=>set(k)}
   aria-label={k+" "+(cell?(cell.partial?"部分区间 ":"")+rate(n):"无可比数据")}
   style={cell?{background:"color-mix(in srgb, "+fill+" "+(8+Math.min(19,Math.abs(n)*2))+"%,var(--card))"}:undefined}>
   <span>{i+1} 月{cell?.partial?" *":""}</span>
   <b className={tone(n)}>{cell?rate(n):"—"}</b></button>
 })}</div>
 <div className="vReadout" aria-live="polite">{active?<><small>{stamp(active.from,active.to)}{active.partial?" · 部分区间":""}</small><b className={hidden?"":tone(active.gain)}>{money(active.gain,hidden)}</b></>:<small>{key?Number(key.slice(5))+" 月暂无可比记录":"有可比的月内快照后会显示收益率"}</small>}</div>
 <details className="rxExplain"><summary>月度收益说明</summary>
 <p>从上月末到本月末，将每期扣除净买入、计入实收股息后的增长倍数连乘。绿色为盈利，红色为亏损。选中月份可看实际盈亏金额。</p>
 <p>星号表示只统计了当月一部分日期或本月尚未结束。只计算月内最近一段连续可比记录，不跨月分摊收益。横线表示没有可用数据。</p></details>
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
