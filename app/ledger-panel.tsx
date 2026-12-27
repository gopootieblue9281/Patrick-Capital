"use client"
import {useState} from "react"
import {CalendarRange,ChevronDown,ChevronLeft,ChevronRight,Eye,History,ListFilter,Pencil,RotateCcw,TrendingUp,CheckCircle2,Info} from "lucide-react"
import {brokerLabel,fmt,today,usd,type Activity,type Data,type IncomeEvent} from "./model"
import {type AnnualInputs} from "./annual"
import {recordMonth,recordsInScope,subtotal,actionName,audit,floating,dateKey,dayCells,ledger,total,yearKey,type Row} from "./ledger"
import {describe} from "./journal"
import {EditTrade,receipt} from "./edit-trade"
import {EventForm} from "./earnings"
import {flowOf} from "./returns"
import {Logo,Modal} from "./ui"

const tabs=["明细","日历"]
type Props=AnnualInputs&{heading:(code:string,account:string,kind:string)=>import("react").ReactNode;result:ReturnType<typeof ledger>;hidden:boolean;busy:boolean;prices?:Record<string,number>;save:(d:Data)=>Promise<boolean>;initialTicker?:string}
type Choose=(t:Activity,remove:boolean)=>void
type Edits={edit:Choose;revise:(e:IncomeEvent)=>void}
function Filters({label,all,names,value,change}:{label:string;all:string;names:string[];value:string;change:(v:string)=>void}){
 return <label className={"pcPicker"+(value.length>10?" pcWideName":"")}>
  <select aria-label={label} value={value} onChange={e=>change(e.target.value)}>
   <option value="">{all}</option>
   {names.map(name=><option key={name} value={name}>{name}{label==="流水年份"?" 年":""}</option>)}
  </select><ChevronDown size={15}/>
 </label>
}
function Stats({rows,kind}:{rows:Row[];kind:string}){
 if(kind){
  const amount=subtotal(rows,kind)
  const name=kind==="股息"?"实收股息":kind==="清仓盈亏"?kind:kind+"金额"
  return amount===null?null:<div className="recordSum"><span>{name}</span><b>{usd(amount,kind==="清仓盈亏")}</b></div>
 }
 return <div className="pcStats">{["买入","卖出","股息"].map(type=><div key={type}>
  <small>{type==="股息"?"实收股息":type+"金额"}</small>
  <b data-long={total(rows,type)>=10000?"yes":undefined}>{rows.some(t=>t.type===type)?usd(total(rows,type)):"—"}</b>
 </div>)}</div>
}
const color=(type:string)=>type==="买入"?"buy":type==="卖出"?"sell":type==="股息"?"div":"cash"
function Rows({rows,edit,revise,exitOnly}:Edits&{rows:Row[];exitOnly?:boolean}){
 const [limit,more]=useState(20)
 if(!rows.length)return <div role="status" className="pcEmpty"><CalendarRange/><p>这段时间没有符合条件的记录。</p></div>
 return <div className="pcRows">
  {rows.slice(0,limit).map((r,i)=><div key={r.entry?.id??[r.date,r.account,r.ticker,r.type,i].join(":")}>
   {rows[i-1]?.date!==r.date&&<time>{r.date}</time>}
   <details className="pcRow">
    <summary>
     <Logo ticker={r.ticker}/>
     <span><b>{r.ticker}</b><small>{r.account}{r.other&&" → "+r.other}</small></span>
     {exitOnly&&r.settlement?<span><b>{usd(r.settlement[4]/100,true)}</b><small>清仓盈亏</small></span>:
     <span><b>{usd(r.amount,r.type==="清仓盈亏")}</b><small className={"pcType "+color(r.type)}>{r.type}{r.note?.startsWith("第")?" · "+r.note.split(" · ")[0]:""}</small></span>}
     <ChevronDown size={16}/>
    </summary>
    <div className="pcRowInfo">
     {!!r.units&&<div>{fmt(r.units,12,0)}{r.ticker==="BTC"?" BTC":" 股"} × ${fmt(r.price!,8,2)}</div>}
     {r.note&&<small>{r.note}</small>}
     {r.type==="卖出"&&r.settlement&&<div>{exitOnly?"卖出金额 "+usd(r.amount):"当日清仓盈亏 "+usd(r.settlement[4]/100,true)}</div>}
     {r.entry?<><small>站内记录 · {r.entry.posted} 入账</small>
      <div className="pcActions">
       <button onClick={()=>edit(r.entry!,false)}><Pencil size={15}/>修改</button>
       <button onClick={()=>edit(r.entry!,true)}><RotateCcw size={15}/>撤销</button>
      </div></>:(!r.editableIncome||r.type==="卖出")&&<small>{r.type==="卖出"?"历史成交":"历史记录"} · 只读</small>}
     {r.settlement&&r.editableIncome&&<div className="pcActions">
      <button onClick={()=>revise(r.settlement!)}><Pencil size={15}/>修改{r.type==="股息"?"股息":"清仓盈亏"}</button>
     </div>}
    </div>
   </details>
  </div>)}
  {rows.length>limit&&<button className="secondary" onClick={()=>more(limit+20)}>再看 {Math.min(20,rows.length-limit)} 笔</button>}
 </div>
}
function Calendar({rows,month,setMonth,years,pick,chosen,edit,revise,kind}:Edits&{rows:Row[];kind:string;month:string;setMonth:(s:string)=>void;years:string[];pick:(s:string)=>void;chosen:string}){
 const data=rows.filter(r=>dateKey(r.date)===month)
 const byDay=new Map<string,Set<string>>()
 for(const r of data){
  if(!byDay.has(r.date))byDay.set(r.date,new Set())
  byDay.get(r.date)!.add(color(kind||r.type))
 }
 const months=years.flatMap(year=>Array.from({length:12},(_,i)=>year+"-"+String(12-i).padStart(2,"0"))).filter(s=>s<=dateKey(today()))
 const index=months.indexOf(month)
 const selection=chosen?data.filter(r=>r.date===chosen):data
 return <>
  <div className="pcMonth">
   <button className="icon" aria-label="上个月" disabled={index<0||index>=months.length-1} onClick={()=>setMonth(months[index+1])}><ChevronLeft size={19}/></button>
   <label className="pcPicker"><select aria-label="日历月份" value={month} onChange={e=>setMonth(e.target.value)}>
    {months.map(key=><option key={key} value={key}>{yearKey(key)} 年 {+key.slice(5)} 月</option>)}
   </select><ChevronDown size={16}/></label>
   <button className="icon" aria-label="下个月" disabled={index<1} onClick={()=>setMonth(months[index-1])}><ChevronRight size={19}/></button>
  </div>
  <div className="pcCalendar">
   {"一二三四五六日".split("").map(w=><small key={w}>{w}</small>)}
   {dayCells(month).map((value,i)=>{
    if(!value)return <span key={i}/>
    const dots=byDay.get(value)
    return <button key={value} className={value===today()?"current":""} aria-label={value+" "+(dots?data.filter(r=>r.date===value).length+" 笔":"无记录")}
     aria-pressed={value===chosen} disabled={!dots} onClick={()=>pick(value===chosen?"":value)}>
     {+value.slice(8)}<span>{dots&&[...dots].map(type=><i key={type} className={"pcDot "+type}/>)}</span>
    </button>
   })}
  </div>
  {!kind&&<div className="pcLegend">{["买入","卖出","股息","其他"].map(name=><span key={name}><i className={"pcDot "+color(name)}/>{name}</span>)}</div>}
  <div className="pcSubtitle"><b>{chosen||"本月"} · {selection.length} 笔</b>{chosen&&<button className="textButton" onClick={()=>pick("")}>查看整月</button>}</div>
  <Stats rows={selection} kind={kind}/>
  <Rows key={month+chosen} rows={selection} exitOnly={kind==="清仓盈亏"} edit={edit} revise={revise}/>
 </>
}
function Floating({data,result,account,choose}:{data:Data;result:ReturnType<typeof ledger>;account:string;choose:(v:string)=>void}){
 const {net,missing,rows}=floating(data,result,account)
 const amount=(n:number|null)=>n===null?"—":usd(n,true)
 const tone=(n:number|null)=>n===null||Math.abs(n)<.005?"":n>0?"up":"down"
 return <>
  <div className="pcSubtitle"><b>当前持仓</b><Filters all="全部账户" names={result.accounts} label="持仓账户" value={account} change={choose}/></div>
  <section className="pcFloat">
   <div>{missing?"可估算部分的浮动盈亏":"当前浮动盈亏"} · USD</div>
   <strong><span className={tone(net)}>{amount(net)}</span></strong>
   {!!missing&&<small>有 {missing} 项资料不足，未计入合计。</small>}
  </section>
  <small className="pcIntro">仅统计仍持有的部分，不含股息。</small>
  {!rows.length&&<div className="pcEmpty">当前账户暂无非现金持仓</div>}
  {rows.map(r=><div className="pcLine pcHolding" key={r.broker+"-"+r.ticker}>
    <Logo ticker={r.ticker}/><div><b>{r.ticker}</b><small>{r.broker}</small>{r.note&&<small>{r.note}</small>}</div>
    <b className={tone(r.amount)}>{amount(r.amount)}</b>
  </div>)}
 </>
}
export function RecordChecks({input,result}:{input:AnnualInputs;result:ReturnType<typeof ledger>}){
 const report=audit(input,result)
 return <>

  {report.map(r=><details className="pcCheck" key={r.name}>
   <summary>{r.ok&&!["资料不足","暂无快照","暂无持仓","暂无记录"].includes(r.state)?<CheckCircle2 size={18}/>:<Info size={18}/>}<b>{r.name}</b><span>{r.state}</span><ChevronDown size={16}/></summary>
   {r.notes.map((note,i)=><small key={i}>{note}</small>)}
   {!r.notes.length&&<small>{r.state==="暂无持仓"?"暂无可比数据。":"可比数据相符。"}</small>}
  </details>)}
 </>
}
export function RevisionLog({data}:{data:Data}){
 const log=data.revisions?.slice().reverse()??[]
 return <>
  <div className="pcSubtitle"><b className="flex"><History size={17}/>修改记录</b><small>{log.length} 次 · 北京时间</small></div>
  {!log.length&&<small>修改或撤销交易后，这里会保留操作记录。</small>}
  {log.map(({was,now,at,tier,toTier},i)=><details className="pcCheck" key={i}>
   <summary><Logo ticker={was.ticker}/><b>{now?"修改":"撤销"} {was.ticker}</b><span>{new Date(at+28800000).toISOString().slice(0,16).replace("T"," ")}</span><ChevronDown size={16}/></summary>
   <small>{actionName[was.action]} · {brokerLabel(was.account)}{was.other&&" → "+brokerLabel(was.other)}</small>
   <small>原记录 · {was.date} · {receipt(was)} · {describe(was)}{tier&&tier>0?" · 第 "+tier+" 档":""}</small>
   {now&&<small>修改后 · {now.date} · {receipt(now)} · {describe(now)}{toTier&&toTier>0?" · 第 "+toTier+" 档":tier&&tier>0?" · 未分档":""}</small>}
  </details>)}
 </>
}

export function FloatingLink({data,result,account,hidden}:Pick<Props,"data"|"result"|"account"|"hidden">){
 const [scope,choose]=useState(""),[open,show]=useState(false)
 const [visible,reveal]=useState(false)
 return <>
  <button type="button" aria-haspopup="dialog" onClick={()=>{choose(account?brokerLabel(account):"");reveal(!hidden);show(true)}}><TrendingUp size={16}/>浮动盈亏</button>
  {open&&<Modal title="浮动盈亏" className="pcLedger" close={()=>show(false)}>
   {visible?<div className="pcScroll"><Floating data={data} result={result} account={scope} choose={choose}/></div>:
    <button className="secondary" onClick={()=>reveal(true)}><Eye size={17}/>显示本次金额</button>}
  </Modal>}
 </>
}

export function LedgerPanel(props:Props){
 const {data,hidden,save,busy,prices,result}=props
 const [tab,show]=useState(0),[masked,mask]=useState(hidden),[filters,toggle]=useState(false)
 const [year,chooseYear]=useState("")
 const [account,chooseAccount]=useState(props.account?brokerLabel(props.account):"")
 const [code,pick]=useState(props.initialTicker||""),[kind,filter]=useState("")
 const [requested,chooseMonth]=useState(""),[day,pickDay]=useState("")
 const [editing,select]=useState<{t:Activity;remove:boolean}>()
 const [cash,revise]=useState<IncomeEvent>()
 const [feedback,message]=useState("")
 const {rows,years,accounts,codes,raw}=result
 function setMonth(v:string){chooseMonth(v);pickDay("")}
 const edit:Choose=(t,remove)=>{select({t,remove});message("")}
 const shown=recordsInScope(rows,account,code,kind,year)
 const active=[account,code,year,kind].filter(Boolean)
 const month=requested||recordMonth(shown,year,active.length>0)
 const selected=day.startsWith(month)&&shown.some(r=>r.date===day)?day:""
 const reset=()=>{pick("");chooseYear("");chooseAccount("");filter("");setMonth("")}
 const types=["买入","卖出","股息","清仓盈亏",...["存入","取出","互转"].filter(k=>rows.some(r=>r.type===k))]
 return <>
  {props.heading(code,account,kind)}
  <section className="card pcLedger recordPage" aria-label="交易记录">
  {masked?<button className="secondary recordReveal" onClick={()=>mask(false)}><Eye size={17}/>显示本页金额</button>:<>
   <div className="recordBar">
    <div className="seg pcTabs" role="group" aria-label="查看方式">{tabs.map((name,i)=>
     <button key={name} aria-pressed={tab===i} onClick={()=>{show(i);message("")}}>{name}</button>)}
    </div>
    <button className="textButton flex" aria-expanded={filters} onClick={()=>toggle(!filters)}><ListFilter size={16}/>筛选{active.length>0?" · "+active.length:""}</button>
   </div>
   <div className="pcScroll" key={tab}>
    {feedback&&<small className="pcSaved" role="status">{feedback}</small>}
    {filters&&<div className="pcFilters">
     <Filters label="流水账户" all="全部账户" value={account} names={accounts.includes(account)||!account?accounts:[...accounts,account]} change={v=>{chooseAccount(v);setMonth("")}}/>
     <Filters label="流水标的" all="全部标的" value={code} names={codes.includes(code)||!code?codes:[...codes,code]} change={v=>{pick(v);setMonth("")}}/>
     <Filters label="流水年份" all="全部年份" value={year} names={years.includes(year)||!year?years:[...years,year]} change={v=>{chooseYear(v);setMonth("")}}/>
     <Filters label="流水类型" all="全部类型" value={kind} names={types} change={v=>{filter(v);setMonth("")}}/>
    </div>}
    {active.length>0&&<div className="recordSelection">
     <small>{active.join(" · ")}{tab===0?" · "+shown.length+" 笔":""}</small>
     <button className="textButton" onClick={reset}>清除筛选</button>
    </div>}
    {tab===0&&(kind==="股息"||kind==="清仓盈亏")&&<Stats rows={shown} kind={kind}/>}
    {tab===0?<Rows key={JSON.stringify(active)} rows={shown} exitOnly={kind==="清仓盈亏"} edit={edit} revise={revise}/>:
     <Calendar key={JSON.stringify(active)} kind={kind} rows={shown} month={month} setMonth={setMonth} years={year?[year]:years} chosen={selected} pick={pickDay} edit={edit} revise={revise}/>}
    <small className="pcFoot">美股按美东成交日，股息和 BTC 按北京时间。{(!props.book||!props.income||!props.archive||!props.seed)&&"部分历史记录未载入。"}</small>
   </div>
  </>}
  </section>
  {editing&&<EditTrade t={editing.t} remove={editing.remove} data={data} raw={raw} prices={prices} save={save} busy={busy}
   back={()=>select(undefined)} done={()=>{message(editing.remove?"已撤销":"已修改");select(undefined);pickDay("")}}/>}
  {cash&&<Modal title={flowOf(cash)==="closed"?"修改清仓盈亏":"修改股息"} close={()=>revise(undefined)}>
   <EventForm item={cash} kind={flowOf(cash)} recorded={rows} data={data} income={props.income} onClose={saved=>{revise(undefined);if(saved)message("记录已更新")}} save={save} busy={busy}/>
  </Modal>}
 </>
}
