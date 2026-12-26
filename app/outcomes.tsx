"use client"
import {useMemo,useState} from "react"
import {CalendarDays,ChartNoAxesCombined,ChevronDown} from "lucide-react"
import {type Book,type Data,type IncomeSource,fmt,pct,sum,usd} from "./model"
import {moneyReturn,portfolioPeriod} from "./performance"
import {fundPath,snapshotInputs,type ReplayInput} from "./benchmark"
import {tradeInputs} from "./matched"
import type {FeedState} from "./feed-types"
import {Logo,Modal,Select} from "./ui"

type Props={data:Data;hidden:boolean;months:number;manage:(date?:string)=>void;feed:FeedState|null;book?:Book;income?:IncomeSource;checking:boolean;showMarket:()=>void}
export const periods=[[1,"1月"],[3,"3月"],[6,"6月"],[12,"1年"],[0,"全部"]] as const
const tone=(x:number|null)=>x===null||Math.abs(x)<.005?"":x>0?"up":"down"
const money=(x:number,h:boolean,signed=false)=>h?"••••":usd(Math.abs(x)<.005?0:x,signed)
const rate=(x:number|null)=>x===null?"—":Math.abs(x)>1e6?(x>0?"+":"")+x.toExponential(2)+"%":pct(Math.abs(x)<.005?0:x,true)
const quotes=["voo","qqqm"] as const
export function ReturnsOverview({data,hidden,months,manage,choose,account}:Pick<Props,"data"|"hidden"|"months"|"manage">&{choose:(m:number)=>void;account?:string}){
 const r=useMemo(()=>portfolioPeriod(data.snapshots,months),[data.snapshots,months])
 const [expanded,expand]=useState(false)
 const [showAnnual,reveal]=useState(false)
 const short=r.weighted&&r.weighted.days<365
 const annual=!short||showAnnual
 const mode=annual?r.weighted?.annual:r.weighted?.period
 return <section className="card module pfBox" id="performance">
 <div className="flex between benchTitle"><h2>组合收益</h2>
 <button className="textButton flex" onClick={()=>manage(r.date)}><CalendarDays size={16}/>管理快照</button></div>
 <div className="seg pfSeg" role="group" aria-label="业绩区间">{periods.map(([n,label])=>
  <button key={n} aria-pressed={n===months} onClick={()=>{choose(n);reveal(false)}}>{label}</button>)}</div>
 {"error" in r?<div className="benchEmpty"><b>{r.error}</b>{r.date&&<button className="textButton" onClick={()=>manage(r.date)}>查看这期快照</button>}</div>:<>
 <div className="pfHero">
  <small>{r.first.date} 至 {r.last.date} · {r.weighted.days} 天</small>
  <strong className={hidden?"":tone(r.gain)}>{money(r.gain,hidden,true)}</strong>
  <small>区间盈亏 · 含已登记股息 · USD</small>
 </div>
 <div className="pfRates">
 <div><span>时间加权</span><b className={tone(r.twr)}>{rate(r.twr)}</b><small>TWR · 区间</small></div>
 <div><span>资金加权</span><b className={tone(mode??null)}>{rate(mode??null)}</b>
 {short&&r.weighted.annual!==null?<button className="textButton" onClick={()=>reveal(v=>!v)} aria-pressed={showAnnual}>{annual?"年化 XIRR · 看区间":"区间 · 看年化 XIRR"}</button>:<small>XIRR · 年化</small>}</div>
 </div>
 {r.weighted.note&&<small className="rxAlert">{r.weighted.note}，无法提供可靠的年化值。</small>}
 {short&&annual&&<small className="rxAlert">仅 {r.weighted.days} 天，年化会放大短期波动。</small>}
 <button className="pfAction flex between" onClick={()=>expand(true)}>收益明细 · {r.rows.length} 期<span>净买入额 {money(r.net,hidden,true)}</span></button>
 {expanded&&<Modal title="收益明细" className="incomeModal" close={()=>expand(false)}>
  <div className="stack pfAudit">
  <small>区间盈亏 ＝ 期末市值 − 期初市值 − 净买入额 ＋ 实收股息</small>
  {[["期初市值",r.first.total],["各期净买入合计",r.added],["各期净卖出合计",r.removed],["实收股息",r.dividends],["期末市值",r.last.total],["区间盈亏",r.gain]].map(([k,v])=><div className="flex between" key={k}><span>{k}</span><b>{money(Number(v),hidden,k==="区间盈亏")}</b></div>)}
  <div className="pfAuditRows">{r.rows.map((s,i)=>{
   const prev=r.rows[i-1],gain=i?s.total-prev.total-s.flow!+(s.dividend??0):0
   return <button key={s.date} onClick={()=>{expand(false);manage(s.date)}}>
    <span>{s.date}<small>{i?"净买入额 "+money(s.flow!,hidden,true):"期初市值"}</small></span>
    <span>{money(s.total,hidden)}{i>0&&<small className={hidden?"":tone(gain)}>{money(gain,hidden,true)} · {rate(100*gain/prev.total)}</small>}</span>
   </button>
  })}</div>
  </div></Modal>}
 </>}
 <details className="benchMethod"><summary>收益率计算口径<ChevronDown size={16}/></summary><div>
 <p>时间加权收益率（TWR）扣除每期净买入额，加回实收股息，再将各期增长倍数相乘，用于比较投资表现。资金加权收益率考虑每笔资金的大小和时间，反映投入资金的回报。</p>
 <p>XIRR 以期初市值、之后的净买入额、实际到账股息及期末市值求解，按实际天数、每年 365 天折算。未满一年默认显示同一回报率的区间值。</p>
 <p>{account?"只统计所选账户的投资持仓。":"包含股票、ETF 和 BTC，不含现金和 QDII。"}买卖按持仓快照日计算，假设发生在期末。跨多天合记的买卖金额会产生近似误差。股息按到账日计入回款，自动再投资的份额不另加股息。月度全资产历史独立保存。</p>
 </div></details>
 </section>
}

type Scope="stocks"|"market"|"portfolio"
const scopes=[["stocks","个股"],["market","美股含 ETF"],["portfolio","组合快照"]] as const

function Ledger({input,hidden,close,portfolio}:{input:ReplayInput;hidden:boolean;close:()=>void;portfolio:boolean}){
 const [asset,choose]=useState<"voo"|"qqqm">("voo")
 const [filter,setFilter]=useState("")
 const [limit,more]=useState(30)
 const fund=fundPath(input,asset)
 const legs=input.legs.filter(x=>!filter||x.label.startsWith(filter+" ")).reverse()
 const name=asset.toUpperCase()
 return <Modal title="同额投资明细" className="incomeModal" close={close}>
  <div className="stack pfAudit">
  <div className="seg pfSeg" role="group" aria-label="查看模拟份额">{quotes.map(a=><button key={a} aria-pressed={asset===a} onClick={()=>choose(a)}>{a.toUpperCase()}</button>)}</div>
  <small>估值日 {input.end} · 美股收盘 {input.terminal.day}</small>
  <div className="pfLedgerTop">
   <div><small>{name} 模拟市值</small><b>{"error" in fund?"—":money(fund.value,hidden)}</b></div>
   <div><small>每股收盘价</small><b>{usd(input.terminal[asset])}</b></div>
  </div>
  {"error" in fund?<small className="rxAlert">{fund.error}</small>:!hidden&&<small>期末共 {fmt(fund.units,6,0)} 股。每笔份额用实际金额除以当日基准收盘价，展示时四舍五入。</small>}
  {portfolio?<small>按北京快照日记录买卖金额，另列当期采用的美股收盘日。</small>:<>
   <small>按美东成交日折算。{input.symbols.length>1&&"筛选只改变下面的明细，期末总额保持不变。"}</small>
   {input.symbols.length>1&&<div className="pfFilter">
    <select aria-label="筛选成交标的" value={filter} onChange={e=>{setFilter(e.target.value);more(30)}}>
     <option value="">全部标的</option>{input.symbols.slice().sort().map(s=><option key={s}>{s}</option>)}
    </select><ChevronDown size={16}/></div>}
  </>}
  <div className="pfAuditRows">{legs.slice(0,limit).map((leg,i)=>
   <div key={leg.date+"-"+i}>
    <span>{leg.label}<small>{leg.date}</small><small>{leg.quote.day!==leg.date?leg.quote.day+" · ":""}{name} {usd(leg.quote[asset])}</small></span>
    <span>{money(leg.amount,hidden,true)}{!hidden&&<small>{leg.amount>0?"+":""}{fmt(leg.amount/leg.quote[asset],6,0)} 股</small>}</span>
   </div>)}</div>
  {limit<legs.length&&<button className="secondary" onClick={()=>more(limit+30)}>继续查看 · 余 {legs.length-limit} 笔</button>}
  </div>
 </Modal>
}

function Compared({input,hidden,scope}:{input:ReplayInput;hidden:boolean;scope:Scope}){
 const [expanded,show]=useState(false)
 const portfolio=scope==="portfolio",start=input.legs[0].date
 const paths=useMemo(()=>quotes.map(asset=>fundPath(input,asset)),[input])
 const net=sum(input.legs,x=>x.amount)
 const values=[input.actual,...paths.map(p=>p.value??null)]
 const matched=useMemo(()=>[input.actual,...paths.map(p=>p.value??null)].map(v=>v===null?null:moneyReturn(input.legs,input.end,v)),[input,paths])
 const short=Date.parse(input.end)-Date.parse(start)<365*86400000
 const dates=input.terminal.day===input.legs[0].quote.day
 return <>
  <small>{start} 至 {input.end} · {portfolio?"全部账户":input.symbols.length+" 只标的"}</small>
  <div className="pfTable">
   <div className="pfHead"><span>方案</span><span>期末市值</span><span>实际减模拟</span></div>
   {["实际","VOO","QQQM"].map((name,i)=>{
    const value=values[i],difference=paths[i-1]?.difference
    return <div key={name} className={i===0?"pfActual":""}>
     <span>{i?<Logo ticker={name}/>:<ChartNoAxesCombined size={19}/>} {name}</span>
     <b>{value===null?"—":money(value,hidden)}</b>
     {i===0?<span>—</span>:<b className={hidden?"":tone(difference??null)}>{difference===undefined?"—":money(difference,hidden,true)}</b>}
    </div>
   })}
  </div>
  {paths.map((p,i)=>p.error?<small key={i} className="rxAlert">{quotes[i].toUpperCase()} · {p.error}</small>:null)}
  {!portfolio&&<small>买入 {input.legs.filter(x=>x.amount>0).length} 笔，卖出 {input.legs.filter(x=>x.amount<0).length} 笔。{input.migrations?"另有 "+input.migrations+" 笔迁移，未计作投入。":""}</small>}
  {portfolio&&dates&&<small>区间两端采用同一美股收盘价。期间 BTC 仍可能波动。</small>}
  {input.notes.map(note=><small className="rxAlert" key={note}>{note}</small>)}
  <button className="pfAction flex between" onClick={()=>show(true)}>查看逐笔明细<span>{portfolio?"期初及净买入":"净投入"} {money(net,hidden)}</span></button>
  <details className="benchMethod"><summary>收益与计算口径<ChevronDown size={16}/></summary><div>
   <div className="pfTable">
    <div className="pfHead"><span>方案</span><span>区间盈亏</span><span>{short?"资金加权":"年化 XIRR"}</span></div>
    {["实际","VOO","QQQM"].map((name,i)=><div key={name}><span>{name}</span><b>{values[i]===null?"—":money(values[i]!-net,hidden,true)}</b><b>{rate((short?matched[i]?.period:matched[i]?.annual)??null)}</b></div>)}
   </div>
   <p>差额为正表示实际市值更高。{short?"未满一年按区间显示。":""}无法确定唯一的资金回报率时显示横线。</p>
   {portfolio?<p>使用上方所选区间首尾匹配的快照。期初全额买入，随后每期按相同净买入额增减。含 BTC，不含现金，按快照匹配的美股收盘价折算。</p>:
    <p>汇总已匹配的{scope==="stocks"?"个股":"美股与 ETF"}成交，含已清仓标的。每笔买入当日用等额美元买基金，卖出时取回相同金额。按美东日期结算，卖出款已取出，期末仅比较剩余持仓。券商迁移只核对股数，不重复投入。</p>}
   <p>基准采用 Massive 收盘价，允许碎股，忽略手续费和分红再投资。{!portfolio&&"成交对比不含股息、现金和 BTC，仅比较选中的标的。"}</p>
  </div></details>
  {expanded&&<Ledger {...{input,hidden,portfolio}} close={()=>show(false)}/>}
 </>
}

export function MatchPanel({data,book,income,feed,hidden,months,manage,checking,showMarket}:Props){
 const [scope,set]=useState<Scope>(book?.length?"stocks":"portfolio")
 const [only,pick]=useState("")
 const group=useMemo(()=>scope==="portfolio"?snapshotInputs(data.snapshots,months):
  tradeInputs({data,book,income,feed},scope==="market"),[data,book,income,feed,months,scope])
 const result=useMemo(()=>only&&scope!=="portfolio"?tradeInputs({data,book,income,feed},scope==="market",only):group,[only,scope,group,data,book,income,feed])
 const options="error" in group?[]:group.symbols.slice().sort()
 if(only&&!options.includes(only))options.push(only)
 return <section className="card module pfBox" id="matched">
  <div className="flex between benchTitle"><h2>同额投资对比</h2>{scope==="portfolio"?<small>{periods.find(x=>x[0]===months)?.[1]} · 快照</small>:
   options.length>0&&<Select value={only} onChange={pick} label="选择对比标的" extra="plain pfPick" options={[{id:"",name:"全部标的"},...options.map(s=>({id:s,name:s,icon:<Logo ticker={s}/>}))]}/>}</div>
  <div className="seg pfSeg" role="group" aria-label="同额投资范围">{scopes.map(([k,label])=><button key={k} aria-pressed={scope===k} onClick={()=>{set(k);pick("")}}>{label}</button>)}</div>
  {"error" in result?<div className="benchEmpty"><small>{checking&&result.market?"正在同步基准行情…":result.error}</small>
  {scope==="portfolio"?<button className="textButton" onClick={()=>manage(result.date)}>管理快照</button>:result.market&&!checking&&<button className="textButton" onClick={showMarket}>查看行情</button>}</div>:
  <Compared input={result} hidden={hidden} scope={scope} key={scope+only}/>}
 </section>
}
