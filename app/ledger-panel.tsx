"use client"
import {useMemo,useState} from "react"
import {CalendarDays,CalendarRange,ChevronDown,ChevronLeft,ChevronRight,ClipboardList,Eye,History,ListFilter,Pencil,RotateCcw,TrendingUp,CheckCircle2,Info} from "lucide-react"
import {brokerLabel,fmt,today,usd,type Activity,type Data} from "./model"
import {type AnnualInputs} from "./annual"
import {accountMatch,actionName,audit,floating,dateKey,dayCells,ledger,total,yearKey,type Row} from "./ledger"
import {describe} from "./journal"
import {EditTrade,receipt} from "./edit-trade"
import {Logo,Modal,Select} from "./ui"

const tabs=["流水","日历","浮动盈亏"]
const access=[["交易流水",ClipboardList],["投资日历",CalendarDays],["浮动盈亏",TrendingUp]] as const
type Props=AnnualInputs&{hidden:boolean;busy:boolean;prices?:Record<string,number>;save:(d:Data)=>Promise<boolean>;close:()=>void;initial:number;initialTicker?:string;manage:(date?:string)=>void}
type Choose=(t:Activity,remove:boolean)=>void
export function LedgerLinks({open}:{open:(index:number)=>void}){
 return <div className="pcShortcuts card" aria-label="交易中心">{access.map(([label,Icon],i)=>
  <button key={label} aria-haspopup="dialog" onClick={()=>open(i)}><Icon size={19}/>{label}</button>)}</div>
}
function Filters({label,all,names,value,change}:{label:string;all:string;names:string[];value:string;change:(v:string)=>void}){
 return <label className={"pcPicker"+(value.length>10?" pcWideName":"")}>
  <select aria-label={label} value={value} onChange={e=>change(e.target.value)}>
   <option value="">{all}</option>
   {names.map(name=><option key={name} value={name}>{name}{label==="流水年份"?" 年":""}</option>)}
  </select><ChevronDown size={15}/>
 </label>
}
function Stats({rows}:{rows:Row[]}){
 return <div className="pcStats">{["买入","卖出","股息"].map(type=><div key={type}>
  <small>{type==="股息"?"实收股息":type+"金额"}</small>
  <b data-long={total(rows,type)>=10000?"yes":undefined}>{rows.some(t=>t.type===type)?usd(total(rows,type)):"—"}</b>
 </div>)}</div>
}
const color=(type:string)=>type==="买入"?"buy":type==="卖出"?"sell":type==="股息"?"div":"cash"
function Rows({rows,edit}:{rows:Row[];edit:Choose}){
 const [limit,more]=useState(40)
 if(!rows.length)return <div role="status" className="pcEmpty"><CalendarRange/><p>这段时间没有符合条件的记录。</p></div>
 return <div className="pcRows">
  {rows.slice(0,limit).map((r,i)=><div key={r.entry?.id??i}>
   {rows[i-1]?.date!==r.date&&<time>{r.date}</time>}
   <details className="pcRow">
    <summary>
     <Logo ticker={r.ticker}/>
     <span><b>{r.ticker}</b><small>{r.account}{r.other&&" → "+r.other}</small></span>
     <span><b>{usd(r.amount,r.type==="清仓盈亏")}</b><small className={"pcType "+color(r.type)}>{r.type}{r.note?.startsWith("第")?" · "+r.note.split(" · ")[0]:""}</small></span>
     <ChevronDown size={16}/>
    </summary>
    <div className="pcRowInfo">
     {!!r.units&&<div>{fmt(r.units,12,0)}{r.ticker==="BTC"?" BTC":" 股"} × ${fmt(r.price!,8,2)}</div>}
     {r.note&&<small>{r.note}</small>}
     {r.entry?<><small>站内记录 · {r.entry.posted} 入账</small>
      <div className="pcActions">
       <button onClick={()=>edit(r.entry!,false)}><Pencil size={15}/>修改</button>
       <button onClick={()=>edit(r.entry!,true)}><RotateCcw size={15}/>撤销</button>
      </div></>:<small>历史资料 · 仅供查阅</small>}
    </div>
   </details>
  </div>)}
  {rows.length>limit&&<button className="secondary" onClick={()=>more(limit+40)}>查看更多 · 还有 {rows.length-limit} 笔</button>}
 </div>
}
function Calendar({rows,month,setMonth,years,pick,chosen,edit}:{rows:Row[];month:string;setMonth:(s:string)=>void;years:string[];pick:(s:string)=>void;chosen:string;edit:Choose}){
 const data=rows.filter(r=>dateKey(r.date)===month)
 const byDay=new Map<string,Set<string>>()
 for(const r of data){
  if(!byDay.has(r.date))byDay.set(r.date,new Set())
  byDay.get(r.date)!.add(color(r.type))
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
  <div className="pcLegend">{["买入","卖出","股息","其他"].map(name=><span key={name}><i className={"pcDot "+color(name)}/>{name}</span>)}</div>
  <div className="pcSubtitle"><b>{chosen||"本月"} · {selection.length} 笔</b>{chosen&&<button className="textButton" onClick={()=>pick("")}>查看整月</button>}</div>
  <Stats rows={selection}/>
  <Rows key={month+chosen} rows={selection} edit={edit}/>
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
  <small className="pcIntro">按最新可用行情估算股票、ETF 和 BTC 仍持有部分的盈亏。现金、股息和卖出盈亏不计入。</small>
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

export function LedgerPanel(props:Props){
 const {data,hidden,close,save,busy,initial,manage,prices}=props
 const [tab,show]=useState(initial),[masked,mask]=useState(hidden)
 const [year,chooseYear]=useState("")
 const [account,chooseAccount]=useState(props.account?brokerLabel(props.account):"")
 const [code,pick]=useState(props.initialTicker||""),[kind,filter]=useState("")
 const [month,chooseMonth]=useState(dateKey(today())),[day,pickDay]=useState("")
 const [editing,select]=useState<{t:Activity;remove:boolean}>()
 const [feedback,message]=useState("")
 const result=useMemo(()=>ledger(props),[data,props.book,props.income,props.archive,props.seed])
 const {rows,years,accounts,codes,raw}=result
 function setMonth(v:string){chooseMonth(v);pickDay("")}
 const edit:Choose=(t,remove)=>{select({t,remove});message("")}
 if(editing)return <EditTrade t={editing.t} remove={editing.remove} data={data} raw={raw} prices={prices} save={save} busy={busy}
   back={()=>select(undefined)} done={()=>{message((editing.remove?"已撤销":"已修改")+"，可在设置的「数据检查」查看记录。");select(undefined);pickDay("")}}/>
 const focus=rows.filter(r=>accountMatch(r,account)&&(!code||code===r.ticker))
 const shown=focus.filter(r=>r.date.startsWith(year)&&(!kind||kind===r.type))
 const reset=()=>{pick("");chooseYear("");chooseAccount("");filter("");pickDay("")}
 return <Modal title="交易中心" className="pcLedger" close={close}>
  {masked?<button className="secondary" onClick={()=>mask(false)}><Eye size={17}/>在此窗口显示金额</button>:<>
   <div className="seg pcTabs" role="group" aria-label="交易中心栏目">{tabs.map((name,i)=>
    <button key={name} aria-pressed={tab===i} onClick={()=>{show(i);message("")}}>{name}</button>)}
   </div>
   <div className="pcScroll" key={tab}>
    {feedback&&<small className="pcSaved" role="status">{feedback}</small>}
    {tab<=1&&<>
     <div className="pcFilters">
      <Filters label="流水账户" all="全部账户" value={account} names={accounts.includes(account)||!account?accounts:[...accounts,account]} change={v=>{chooseAccount(v);pickDay("")}}/>
      <Filters label="流水标的" all="全部标的" value={code} names={codes.includes(code)||!code?codes:[...codes,code]} change={v=>{pick(v);pickDay("")}}/>
      {tab===0&&<>
       <Filters label="流水年份" all="全部年份" value={year} names={years} change={chooseYear}/>
       <Filters label="流水类型" all="全部类型" value={kind} names={["买入","卖出","股息","存入","取出","互转","清仓盈亏"].filter(k=>rows.some(r=>r.type===k))} change={filter}/>
      </>}
     </div>
     {tab===0?<><div className="pcSubtitle"><b className="flex"><ListFilter size={16}/>共 {shown.length} 笔</b>
      {(year||kind||account||code)&&<button className="textButton" onClick={reset}>清除筛选</button>}</div>
      <Stats rows={shown}/>
      <small className="pcIntro">点开站内记录可修改或撤销。历史导入记录仅供查阅。</small>
      <Rows key={year+kind+account+code} rows={shown} edit={edit}/>
     </>:<Calendar rows={focus} month={month} setMonth={setMonth} years={years} chosen={day} pick={pickDay} edit={edit}/>}
     <small className="pcFoot">美股按美东成交日，BTC、股息与旧现金记录按北京时间。金额以美元计。{(!props.book||!props.income||!props.archive||!props.seed)&&"部分历史来源未载入。"}</small>
    </>}
    {tab===2&&<Floating data={data} result={result} account={account} choose={v=>{chooseAccount(v);pickDay("")}}/>}

   </div>
  </>}
 </Modal>
}
