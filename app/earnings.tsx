"use client"
import {useState} from "react"
import {ArrowLeft,ChevronRight,Pencil,Plus,Trash2} from "lucide-react"
import {type Book,type Data,type IncomeEvent,type IncomeSource,type Pos,isUnassigned,eventKey,incomeEvent,today,usd,pct,ratio,brokerLabel,accountAllocations} from "./model"
import {Logo,Modal,AccountField,BrokerIcon} from "./ui"
import {type View,type Flow,eventNames,flowOf,flowRows,mergeEntries,monthlyCash,receiptsBySymbol,positionAttribution,scopedEntries,totalCents} from "./returns"

type Inputs={book?:Book;income?:IncomeSource;account?:string;items:Pos[];data:Data;hidden:boolean}
type Props=Inputs&{busy:boolean;save:(data:Data)=>Promise<boolean>}
type HoldingReport=ReturnType<typeof positionAttribution>
const titles={holdings:"持仓盈亏",closed:"确认清仓盈亏",dividend:"实收股息"}
const views:View[]=["holdings","closed","dividend"]
const note={
 closed:"按美东卖出日汇总已确认的清仓盈亏。迁移只计旧账户清仓盈亏，买回本金不计收益。减仓和未登记清仓的成交估算请看总览的「年度已实现收益」。",
 dividend:"按北京时间汇总实际到账金额，不再扣税。没有记录的月份表示暂无数据。",
}
const mask="••••"
const money=(n:number|null,hidden:boolean)=>n===null?"—":hidden?mask:usd(n,true)
const color=(n:number|null,hidden:boolean)=>hidden||!n?"":n<0?"down":"up"
const flowValue=(events:IncomeEvent[])=>events.length?totalCents(events)/100:null
const eventText=(r:IncomeEvent)=>r[3]==="transfer"?"迁移清仓":r[3]==="closed"?"完全清仓":eventNames[r[3]]
function Amount({value,hidden}:{value:number|null;hidden:boolean}){
 return <b className={color(value,hidden)}>{money(value,hidden)}</b>
}

function Breakdown({report,hidden}:{report:HoldingReport;hidden:boolean}){
 const {rows,open,mixed,estimated,other}=report
 if(!rows.length)return <p>当前账户没有非现金持仓。</p>
 return <div className="incomeBreak">
 {estimated.length>0&&<span>未实现估算 <Amount value={open} hidden={hidden}/></span>}
 {other.length>0&&<span>{other.every(r=>r.reduced)?"减仓后持仓":"其他持仓"} <Amount value={mixed} hidden={hidden}/></span>}
 </div>
}

function HoldingList({report,hidden}:{report:HoldingReport;hidden:boolean}){
 const max=Math.max(.01,...report.rows.filter(p=>p.known).map(p=>Math.abs(p.pnl)))
 return <div className="stack">
 <div className="incomeTotal"><small>当前市值减持仓成本 · USD</small><Amount value={report.held} hidden={hidden}/></div>
 <Breakdown report={report} hidden={hidden}/>
 <small>减仓后的持仓盈亏可能包含已卖出部分的收益，单独列示并计入持仓盈亏合计。未实现估算包括持币盈亏。</small>
 <div>{report.rows.map(r=><div className="incomeHolding" key={r.id}>
 <div className="incomeLine"><Logo ticker={r.ticker}/><div><b>{r.ticker}</b><small>{brokerLabel(r.account)} · {r.note}</small></div><Amount value={r.known?r.pnl:null} hidden={hidden}/></div>
 {!hidden&&r.known&&<div className="incomeAxis"><i style={{width:Math.abs(r.pnl)/max*50+"%",[r.pnl<0?"right":"left"]:"50%",background:r.pnl<0?"var(--down)":"var(--line)"}}/></div>}
 </div>)}</div>
 <small>按各账户持仓分别计算，最终金额四舍五入至美分。BTC 按 1 USDT ≈ 1 USD 估算。现金和股息不参与此项计算。</small>
 </div>
}

function CashLine({r,hidden,edit}:{r:IncomeEvent;hidden:boolean;edit?:()=>void}){
 return <div className="incomeLine">
 <Logo ticker={r[1]}/><div><b>{r[1]}</b> <span>{eventText(r)}</span>
 <small>{r[0]} · {brokerLabel(r[2])}</small></div><Amount hidden={hidden} value={totalCents([r])/100}/>
 {edit&&!hidden&&<button className="icon" aria-label={"编辑 "+r[1]+" "+r[0]+" "+eventText(r)} onClick={edit}><Pencil size={16}/></button>}
 </div>
}

export function SecurityReturns({data,items,account,book,income,hidden}:Inputs){
 const ticker=items[0].ticker
 const entries=scopedEntries(mergeEntries(income,data.entries).rows,account,ticker)
 const report=positionAttribution(items,book,data.plans,entries)
 return <div className="stack">
 <div className="incomeSecurity">{views.map(view=>{
  const rows=view==="holdings"?[]:flowRows(entries,view)
  const value=view==="holdings"?report.held:flowValue(rows)
  return <div key={view}><small>{titles[view]}</small>{value===null?<b className="notKnown">{view==="holdings"?"待核":"未记录"}</b>:<Amount value={value} hidden={hidden}/>}</div>
 })}</div>
 {report.other.some(r=>r.reduced)&&<small>持仓盈亏可能含减仓回款，不与清仓盈亏相加。</small>}
 {report.rows.map(r=><div key={r.id} className="incomeCost"><b className="flex"><BrokerIcon account={r.account}/>{brokerLabel(r.account)}</b><small>{r.estimated&&!r.brokerUnits?"未实现估算":r.note}</small><span>{hidden?mask:usd(r.value)+" − "+(r.known?usd(r.base):"成本待核")}</span><Amount value={r.known?r.pnl:null} hidden={hidden}/></div>)}
 <small>按账户区分持仓与清仓。股息为实收金额，缺失项不按零计算。</small>
 {!income&&<small>历史收益未载入，以下仅显示手动记录。</small>}
 {entries.length>0&&<div>{entries.map(r=><CashLine key={eventKey(r)} r={r} hidden={hidden}/>)}</div>}
 </div>
}

function FlowDetails({rows,view,hidden,reference,edit,add}:{
 rows:IncomeEvent[];view:Flow;hidden:boolean;reference:Map<string,IncomeEvent>;edit:(row:IncomeEvent)=>void;add:()=>void
}){
 const [year,setYear]=useState(""),[ticker,setTicker]=useState(""),[month,setMonth]=useState("")
 const [grouped,group]=useState(view==="dividend")
 const all=flowRows(rows,view)
 const years=[...new Set(all.map(r=>r[0].slice(0,4)))].sort().reverse()
 const tickers=[...new Set(all.map(r=>r[1]))].sort()
 const annual=flowRows(all,view,year,ticker)
 const visible=annual.filter(r=>!month||r[0].startsWith(month))
 const bars=monthlyCash(annual,year)
 const top=Math.max(1,...bars.map(x=>x.cents))
 const total=flowValue(visible)
 const summary=receiptsBySymbol(visible)
 const dividendTotal=totalCents(visible)
 return <div className="stack">
 <div className="incomeTools">
 <select aria-label="按年份筛选" value={year} onChange={e=>{setYear(e.target.value);setMonth("")}}>
 <option value="">全部年份</option>{years.map(y=><option key={y} value={y}>{y} 年</option>)}</select>
 <select aria-label="按标的筛选" value={ticker} onChange={e=>{setTicker(e.target.value);setMonth("");group(!e.target.value)}}>
 <option value="">全部标的</option>{tickers.map(t=><option key={t}>{t}</option>)}</select>
 {!hidden&&<button className="secondary" onClick={add}><Plus size={16}/>补录</button>}
 </div>
 <div className="incomeTotal"><small>{month||year||"全部年份"} · {visible.length} 笔 · USD</small>
 {total===null?<b className="notKnown">暂无记录</b>:<Amount value={total} hidden={hidden}/>}
 {year&&view==="dividend"&&!hidden&&annual.length>0&&<div className="incomeChart" role="group" aria-label="每月实收股息">
 {bars.map(({month:m,cents,count},i)=><button type="button" key={m} disabled={!count} aria-label={m+(count?" 股息 "+usd(cents/100):" 无记录")} title={count?usd(cents/100):"无记录"} aria-pressed={month===m} onClick={()=>setMonth(m===month?"":m)}>
 <span><i style={{height:cents?Math.max(4,100*cents/top)+"%":"0%",opacity:!month||month===m?1:.3}}/></span>{i+1}</button>)}
 </div>}
 {month&&<button type="button" className="textButton" onClick={()=>setMonth("")}>查看全年</button>}
 </div>
 <small>{note[view]}</small>
 {view==="dividend"&&visible.length>0&&<div className="seg wide">
 <button aria-pressed={grouped} onClick={()=>{setTicker("");group(true)}}>按标的</button>
 <button aria-pressed={!grouped} onClick={()=>group(false)}>逐笔到账</button></div>}
 {grouped&&summary.length>0?<div>{summary.map(r=>{
  const weight=ratio(r.cents,dividendTotal)
  return <button type="button" className="incomeLine incomeSymbol" key={r.ticker} onClick={()=>{setTicker(r.ticker);group(false)}}>
    <Logo ticker={r.ticker}/><div><b>{r.ticker}</b><small>{r.count} 笔{hidden?"":" · "+pct(weight)}</small></div>
    <Amount value={r.cents/100} hidden={hidden}/><ChevronRight size={15}/>
  </button>
 })}</div>:visible.length>0?<div>{visible.map(r=><CashLine key={eventKey(r)} r={r} hidden={hidden} edit={reference.has(eventKey(r))?undefined:()=>edit(r)}/>)}</div>:
 <div className="notice">{"这个范围内没有已记录的"+titles[view]+"。"}</div>}
 </div>
}

function EventForm({item,kind,account,data,income,onClose,save,busy}:{
 item?:IncomeEvent;kind:Flow;account?:string;data:Data;income?:IncomeSource;onClose:(saved:boolean)=>void;save:Props["save"];busy:boolean
}){
 const [error,setError]=useState(""),[removing,remove]=useState(false)
 const merged=mergeEntries(income,data.entries)
 const accounts=[...new Set([...accountAllocations(data.positions).map(p=>p.account),...merged.rows.map(r=>r[2]).filter(a=>!isUnassigned(a))])]
 const symbols=[...new Set([...data.positions.map(p=>p.ticker),...merged.rows.map(r=>r[1])])].sort()
 const choice=account||item?.[2]||""
 const prior=item?eventKey(item):""
 const base=data.entries?.filter(r=>eventKey(r)!==prior)??[]
 async function submit(row?:IncomeEvent){
  if(busy)return
  setError("")
  if(row&&mergeEntries(income,base).rows.some(t=>eventKey(t)===eventKey(row))){
   setError("该日、标的和账户已有同类记录。请核对原记录，避免重复。");return
  }
  if(await save({...data,entries:row?[...base,row]:base}))onClose(true)
  else setError("未保存，请核对内容或刷新后重试。")
 }
 const amountLabel=kind==="closed"?"确认盈亏（亏损填负数）":"实际到账（税后）"
 const maxDay=kind==="dividend"?today():new Intl.DateTimeFormat("sv-SE",{timeZone:"America/New_York"}).format(new Date())
 if(removing&&item)return <div className="stack"><p>删除 {item[0]} 的 {item[1]} {eventText(item)}？持仓不受影响。</p>
 {error&&<small role="alert" className="down">{error}</small>}<div className="actions"><button className="secondary" onClick={()=>remove(false)}>取消</button><button className="danger" disabled={busy} onClick={()=>submit()}>确认删除</button></div></div>
 return <form className="stack incomeForm" onSubmit={e=>{
  e.preventDefault()
  const f=new FormData(e.currentTarget)
  const raw=String(f.get("amount")).trim()
  if(!f.get("broker"))return setError("请选择账户。")
  if(!/^-?(?:[0-9]+(?:[.][0-9]{0,2})?|[.][0-9]{1,2})$/.test(raw))return setError("金额最多保留两位小数。")
  const parsed=incomeEvent.safeParse([f.get("day"),f.get("ticker"),f.get("broker"),f.has("migration")?"transfer":kind,Math.round(Number(raw)*100)])
  if(!parsed.success)return setError("请检查日期、标的、账户及金额。")
  void submit(parsed.data)
 }}>
 <button type="button" className="textButton flex" onClick={()=>onClose(false)}><ArrowLeft size={16}/>返回明细</button>
 <label>{kind==="dividend"?"到账日期（北京）":"交易日期（美东）"}<input name="day" type="date" required max={maxDay} defaultValue={item?.[0]||maxDay}/></label>
 <div className="formGrid">
 <label>标的代码<input name="ticker" required autoCapitalize="characters" maxLength={15} defaultValue={item?.[1]} list="incomeSymbols" placeholder="如 VOO"/><datalist id="incomeSymbols">{symbols.map(t=><option key={t} value={t}/>)}</datalist></label>
 <AccountField label="账户" name="broker" initial={choice} accounts={account?[account]:accounts}/>
 </div>
 <label>{amountLabel} · USD<input name="amount" type="number" step="0.01" min={kind==="closed"?undefined:"0.01"} inputMode={kind==="closed"?undefined:"decimal"} required placeholder="0.00" defaultValue={item?(item[4]/100).toFixed(2):""}/></label>
 {kind==="closed"&&<label className="check"><input type="checkbox" name="migration" defaultChecked={item?.[3]==="transfer"}/>券商迁移时清仓</label>}
 <small>{kind==="closed"?"仅录入该账户完全清仓后的已确认盈亏，不填卖出总额或部分减仓金额。":"同一天、同一账户、同一标的的股息按到账合计登记。"}只更新收益记录，不增减持仓和现金。</small>
 {error&&<small role="alert" className="down">{error}</small>}
 <div className="actions">{item&&<button type="button" className="icon push down" aria-label="删除记录" onClick={()=>remove(true)}><Trash2 size={18}/></button>}
 <button className="primary" disabled={busy}>保存{titles[kind]}</button></div>
 </form>
}

export function Earnings(props:Props){
 const {data,items,income,account,book,hidden}=props
 const [view,show]=useState<View|null>(null),[editor,edit]=useState<{item?:IncomeEvent}|null>(null)
 const [revision,reset]=useState(0)
 const merged=mergeEntries(income,data.entries)
 const rows=scopedEntries(merged.rows,account)
 const report=positionAttribution(items,book,data.plans,rows)
 function close(){show(null);edit(null)}
 return <section className="card module income">
 <div className="flex between"><h2>收益台账</h2><small>{account?brokerLabel(account):"全部账户"} · USD</small></div>
 <div className="incomeGrid">
 {views.map(v=>{
  const events=v==="holdings"?[]:flowRows(rows,v)
  const value=v==="holdings"?report.held:flowValue(events)
  const subtitle=v==="holdings"?"按当前持仓成本":v==="closed"?events.length+" 笔确认清仓":events.length+" 笔实际到账"
  return <button key={v} type="button" aria-label={"查看"+titles[v]} onClick={()=>show(v)}>
   <span className="flex between">{titles[v]}<ChevronRight size={15}/></span>
   {value===null?<b className="notKnown">{v==="holdings"?"待核":!income?"未载入":"未记录"}</b>:<Amount value={value} hidden={hidden}/>}
   <small>{subtitle}</small>
  </button>
 })}
 </div>
 {!!report.rows.length&&<div className="incomeSummary"><Breakdown report={report} hidden={hidden}/><small>部分减仓收益可能已反映在持仓成本中，请勿把持仓盈亏和年度已实现收益直接相加。</small></div>}
 {!income?<small role="alert" className="down">历史收益未载入，仅显示手动记录。请刷新重试。</small>:<small>历史台账截至 {income.asOf}{merged.extras.length?"，另含站内补录":""}。持仓盈亏随行情更新。</small>}
 {!!merged.conflicts.length&&<small role="alert" className="down">补录与历史台账有 {merged.conflicts.length} 笔冲突，暂按已核对的台账显示。</small>}
 {view&&<Modal className="incomeModal" title={(editor?(editor.item?"编辑":"补录"):"")+titles[view]} close={close}>
 {view==="holdings"?<HoldingList report={report} hidden={hidden}/>:editor?
 <EventForm kind={view} item={editor.item} account={account} data={data} income={income} busy={props.busy} save={props.save} onClose={saved=>{edit(null);if(saved)reset(x=>x+1)}}/>:
 <FlowDetails key={revision} rows={rows} view={view} hidden={hidden} reference={merged.original} edit={r=>edit({item:r})} add={()=>edit({})}/>}
 </Modal>}
 </section>
}
