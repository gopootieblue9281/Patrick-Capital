"use client"
import {useRef,useState} from "react"
import {Trash2} from "lucide-react"
import {type Book,type Data,type IncomeEvent,type IncomeSource,type Pos,isUnassigned,eventKey,incomeEvent,today,usd,brokerLabel,accountAllocations} from "./model"
import type {Row} from "./ledger"
import {AccountField,BrokerIcon} from "./ui"
import {type View,type Flow,eventNames,flowRows,mergeEntries,positionAttribution,scopedEntries,totalCents} from "./returns"

type Inputs={book?:Book;income?:IncomeSource;account?:string;items:Pos[];data:Data;hidden:boolean}
type Props=Inputs&{busy:boolean;save:(data:Data)=>Promise<boolean>}
const titles={holdings:"持仓盈亏",closed:"确认清仓盈亏",dividend:"实收股息"}
const views:View[]=["holdings","closed","dividend"]
const mask="••••"
const money=(n:number|null,hidden:boolean)=>n===null?"—":hidden?mask:usd(n,true)
const color=(n:number|null,hidden:boolean)=>hidden||!n?"":n<0?"down":"up"
const flowValue=(events:IncomeEvent[])=>events.length?totalCents(events)/100:null
const eventText=(r:IncomeEvent)=>r[3]==="transfer"?"迁移清仓":r[3]==="closed"?"完全清仓":eventNames[r[3]]
function Amount({value,hidden}:{value:number|null;hidden:boolean}){
 return <b className={color(value,hidden)}>{money(value,hidden)}</b>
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
 {!income&&<small>仅显示手动记录，历史收益未载入。</small>}
 </div>
}

export function EventForm({item,kind,account,symbol,data,income,recorded,onClose,save,busy}:{
 symbol?:string;recorded:Row[];
 item?:IncomeEvent;kind:Flow;account?:string;data:Data;income?:IncomeSource;onClose:(saved:boolean)=>void;save:Props["save"];busy:boolean
}){
 const [error,setError]=useState(""),[removing,remove]=useState(false)
 const inFlight=useRef(false)
 const merged=mergeEntries(income,data.entries)
 const accounts=[...new Set([...(account?[account]:[]),...accountAllocations(data.positions).map(p=>p.account),...merged.rows.map(r=>r[2]).filter(a=>!isUnassigned(a))])]
 const symbols=[...new Set([...data.positions.map(p=>p.ticker),...merged.rows.map(r=>r[1])])].sort()
 const choice=item?.[2]||account||""
 const prior=item?eventKey(item):""
 const base=data.entries?.filter(r=>eventKey(r)!==prior)??[]
 async function submit(row?:IncomeEvent){
  if(busy||inFlight.current)return
  setError("")
  if(row&&(mergeEntries(income,base).rows.some(t=>eventKey(t)===eventKey(row))||
   recorded.some(r=>r.settlement&&eventKey(r.settlement)!==prior&&eventKey(r.settlement)===eventKey(row)))){
   setError("这笔已记录，请在「交易记录」里查看。");return
  }
  if(item&&!merged.extras.some(r=>eventKey(r)===prior))return setError("记录已更新，请重新打开。")
  inFlight.current=true
  try{
   if(await save({...data,entries:row?[...base,row]:base}))onClose(true)
   else setError("未保存，请核对内容或刷新后重试。")
  }finally{inFlight.current=false}
 }
 const amountLabel=kind==="closed"?"清仓盈亏":"实际到账（税后）"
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
 <label>{kind==="dividend"?"到账日期（北京）":"交易日期（美东）"}<input name="day" type="date" required max={maxDay} defaultValue={item?.[0]||maxDay}/></label>
 <div className="formGrid">
 <label>标的代码<input name="ticker" required autoCapitalize="characters" maxLength={15} defaultValue={item?.[1]||symbol} list="incomeSymbols" placeholder="如 VOO"/><datalist id="incomeSymbols">{symbols.map(t=><option key={t} value={t}/>)}</datalist></label>
 <AccountField label="账户" name="broker" initial={choice} accounts={accounts} custom/>
 </div>
 <label>{amountLabel} · USD<input name="amount" type="number" step="0.01" min={kind==="closed"?undefined:"0.01"} inputMode={kind==="closed"?undefined:"decimal"} required placeholder="0.00" defaultValue={item?(item[4]/100).toFixed(2):""}/></label>
 {kind==="closed"&&<label className="check"><input type="checkbox" name="migration" defaultChecked={item?.[3]==="transfer"}/>券商迁移时清仓</label>}
 <small>{kind==="closed"?"只填清仓盈亏，亏损填负数。持仓数量不变。":"同账户、同标的当天到账的股息合并填写。"}</small>
 {error&&<small role="alert" className="down">{error}</small>}
 <div className="actions">{item&&<button type="button" className="icon push down" aria-label="删除记录" onClick={()=>remove(true)}><Trash2 size={18}/></button>}
 <button className="primary" disabled={busy}>保存记录</button></div>
 </form>
}
