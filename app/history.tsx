"use client"
import {useState} from "react"
import {ChevronDown,Eye,Pencil,Plus} from "lucide-react"
import {type Data,type Activity,dailyLots,accountValuesOf,brokerLabel,market,sum,today,usd,fmt} from "./model"
import {investmentView,legacyCashOn} from "./wealth"
import {changeOf,describe} from "./journal"
import {Modal,BrokerIcon} from "./ui"

type Props={data:Data,save:(d:Data)=>Promise<boolean>,close:()=>void,busy:boolean,initial:string,hidden:boolean}
const flowLabel=(v:number)=>v>0?"净买入 "+usd(v):v<0?"净卖出 "+usd(-v):"净买入为零"
function Records({items}:{items:Activity[]}){
 return <div className="snapRecords">{items.map(t=><div key={t.id}>
  <div className="flex between"><b>{t.kind==="现金"?describe(t):(t.action==="sell"?"卖出 ":"买入 ")+t.ticker}</b><b>{usd(t.paid)}</b></div>
  <small>{brokerLabel(t.account)}{t.other&&" → "+brokerLabel(t.other)}{t.kind!=="现金"&&" · "+describe(t)}</small>
  {t.kind!=="现金"&&<small>{t.date} · {fmt(t.units,10,0)}{t.ticker==="BTC"?" BTC":" 股"} × ${fmt(t.price,6,2)}</small>}
 </div>)}</div>
}
export function History({data,save,close,busy,initial,hidden}:Props){
 const [masked,mask]=useState(hidden),[editing,edit]=useState("")
 const view=investmentView(data)
 const rows=view.snapshots.slice().reverse()
 const [selected,select]=useState(initial||rows[0]?.date)
 const byDay=new Map<string,Activity[]>()
 for(const t of view.journal??[])byDay.set(t.posted,[...byDay.get(t.posted)??[],t])
 const ordered=initial&&rows.some(r=>r.date===initial)?[...rows.filter(r=>r.date===initial),...rows.filter(r=>r.date!==initial)]:rows
 const leave=()=>{edit("");select(initial||rows[0]?.date)}
 return <Modal title={editing?"修正持仓快照":"持仓快照与买卖记录"} className="incomeModal historyModal" close={close}>
 {masked?<button className="secondary" onClick={()=>mask(false)}><Eye size={16}/>在此窗口显示金额</button>:
 editing?<Edit key={editing} {...{data,save,busy}} initial={editing} back={leave} done={date=>{edit("");select(date)}}/>:
 <div className="snapView">
  <small>首页曲线只记录投资持仓，现金单列在全资产中。交易已自动记账，无需再填一次。</small>
  {!rows.length&&<p>还没有记录。更新持仓或行情后，这里会显示每天的市值。</p>}
  {ordered.map(row=>{
   const start=row===view.snapshots[0],open=row.date===selected
   const pending=row.needsValue||!start&&(row.needsFlow||row.flow===undefined)
   const events=byDay.get(row.date)??[]
   return <div key={row.date} className="snapRow">
    <button type="button" className="snapTitle" aria-expanded={open} onClick={()=>select(open?"":row.date)}>
     <time>{row.date}</time><b>{usd(row.total)}</b><ChevronDown size={16}/>
    </button>
    {open&&<div className="snapBody">
     {row.accounts?.length?row.accounts.map(([a,v])=><div className="flex between snapAccount" key={a}>
      <BrokerIcon account={a}/><span>{brokerLabel(a)}</span><b>{usd(v)}</b>
     </div>):<small>这天只记录了组合总额。</small>}
     <div className="snapMeta">
      <span>{row.needsValue?"请核实当天市值":start?"起始市值":pending?"净买入额未确认":flowLabel(row.flow??0)}</span>
      <button className="textButton flex" type="button" onClick={()=>edit(row.date)}><Pencil size={14}/>{pending?"确认":"修正"}</button>
     </div>
     {events.length>0&&<Records items={events}/>}
     {!!events.length&&!pending&&!start&&Math.abs(sum(events,changeOf)-(row.flow??0))>.005&&<small>本期还包含手动修正的金额。</small>}
    </div>}
    {!open&&pending&&<button className="textButton snapPending" onClick={()=>edit(row.date)}>{row.needsValue?"核实历史市值":"确认净买入额"}</button>}
   </div>
  })}
  <button className="textButton flex snapNew" onClick={()=>edit(today())}><Plus size={16}/>补记快照</button>
  <small>北京时间 · 美元。只统计首页投资组合，不影响每月的全资产历史。</small>
 </div>}
 </Modal>
}

function Edit({data:raw,save,busy,initial,back,done}:Pick<Props,"data"|"save"|"busy"|"initial">&{back:()=>void;done:(day:string)=>void}){
 const data=investmentView(raw)
 const [day,setDay]=useState(initial)
 const current=data.snapshots.find(x=>x.date===day),now=day===today()
 const previous=data.snapshots.filter(x=>x.date<day).at(-1)
 const [message,warn]=useState("")
 const waiting=!!previous&&!!current&&(current.needsFlow||current.flow===undefined)
 const recorded=(data.journal??[]).filter(t=>t.posted===day)
 return <form className="stack" key={day} onSubmit={async e=>{
  e.preventDefault()
  const f=new FormData(e.currentTarget)
  const entered=Number(f.get("total"))
  const total=now?sum(data.positions,market):current&&entered===Number(current.total.toFixed(2))?current.total:entered
  if(previous&&f.get("direction")===""){warn("请选择期间买卖情况。");return}
  const flow=previous?Number(f.get("direction"))*Number(f.get("cash")):current?.flow??0
  if(previous&&flow>total){warn("净买入金额超过期末持仓市值，请检查日期和金额。");return}
  // Restore any legacy cash leg only in storage, never in the displayed value.
  const old=raw.snapshots.find(x=>x.date===day)
  const legacyCash=raw===data?0:legacyCashOn(raw,day)
  const rawTotal=now?sum(raw.positions,market):total+legacyCash
  const adjustment=sum((raw.journal??[]).filter(t=>t.posted===day),changeOf)-sum(recorded,changeOf)
  const snap={...old,date:day,total:rawTotal,lots:now?dailyLots(raw.positions):total===current?.total?old?.lots:undefined,accounts:now?accountValuesOf(raw.positions):current?.total===total?old?.accounts:undefined,flow:Math.round((flow+adjustment)*100)/100,needsFlow:undefined,needsValue:undefined,marks:!now&&total!==current?.total?undefined:old?.marks}
  const following=raw.snapshots.find(s=>s.date>day)
  const snapshots=raw.snapshots.filter(s=>s.date!==day).map(s=>
   !current&&s===following&&(flow!==0||s.flow!==0)?{...s,needsFlow:true}:s)
  if(await save({...raw,asOf:now?today():raw.asOf,snapshots:[...snapshots,snap].sort((a,b)=>a.date.localeCompare(b.date))}))done(day)
  else warn("未保存，请核对日期和金额。")
 }}>
 <div className="formGrid">
 <label>日期（北京）<input type="date" required value={day} max={today()} onChange={e=>{if(e.target.value){setDay(e.target.value);warn("")}}}/></label>
 <label>持仓市值 (USD)<input required name="total" readOnly={now} type="number" step="any" min="0" {...now?{value:sum(data.positions,market).toFixed(2)}:{defaultValue:current?.total.toFixed(2)}}/></label>
 </div>
 {!now&&!!current?.accounts?.length&&<small>修改历史总额会移除当天的分账户明细。只修正买卖金额会保留明细。</small>}
 {current?.needsValue&&<label className="check"><input type="checkbox" required/>交易有更正，缺少当日价格。我已按当天对账单核实市值。</label>}
 {previous?<div className="cashFields">
  <b>这段时间，买入和卖出相差多少？</b>
  <small>{previous.date} 至 {day}。买入额减去卖出额。例如买入 100 美元、卖出 40 美元，选「净买入」填 60。</small>
  {current?.flow!==undefined&&<small>目前记录为{flowLabel(current.flow)}。这里改的是这段时间的合计，不要重复加上已登记的交易。</small>}
  <NetInput value={current?.flow} pending={!!waiting}/>
 </div>:<small>首日市值是计算起点，无需填写买卖金额。</small>}
 {recorded.length>0&&<Records items={recorded}/>}
 <small>仅修正市值曲线和业绩计算。日常买卖只需在首页「记录交易」。</small>
 {message&&<small className="down" role="alert">{message}</small>}
 <div className="actions"><button type="button" className="secondary" onClick={back}>返回</button><button className="primary" disabled={busy}>{current?"保存修正":"保存快照"}</button></div>
 </form>
}
function NetInput({value,pending}:{value?:number;pending:boolean}){
 const [direction,set]=useState(pending?"":value?String(Math.sign(value)):"0")
 return <>
 <div className="seg wide" role="group" aria-label="买卖净额">
 {["相抵或无交易","净买入","净卖出"].map((label,i)=>{
  const id=["0","1","-1"][i]
  return <button type="button" key={id} aria-pressed={direction===id} onClick={()=>set(id)}>{label}</button>
 })}</div>
 <input type="hidden" name="direction" value={direction}/>
 {direction!==""&&direction!=="0"&&<label>{direction==="1"?"净买入金额":"净卖出金额"} (USD)<input name="cash" type="number" required min=".01" step=".01" inputMode="decimal" defaultValue={value?Math.abs(value):undefined} placeholder="0.00"/></label>}
 </>
}
