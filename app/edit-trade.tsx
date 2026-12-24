"use client"
import {useRef,useState} from "react"
import {Check,RotateCcw} from "lucide-react"
import {brokerLabel,fmt,levels,shareClass,symbols,usd,type Activity,type Book,type Data} from "./model"
import {actionName,cents} from "./ledger"
import {cashAt,changeOf,describe,tradingDay} from "./journal"
import {revise,tierFor,type Change} from "./revise"
import {Logo,Modal,Select} from "./ui"

export type EditProps={data:Data;t:Activity;remove:boolean;raw:Book;prices?:Record<string,number>;save:(d:Data)=>Promise<boolean>;busy:boolean;back:()=>void;done:()=>void}
export function receipt(t:Activity){
 return t.kind==="现金"?usd(t.paid):fmt(t.units,12,0)+(t.ticker==="BTC"?" BTC":" 股")+" × $"+fmt(t.price,8,2)+" · "+usd(t.paid)
}
function Preview({data,after,t}:{data:Data;after:Data;t:Activity}){
 const row=after.journal?.find(x=>x.id===t.id)
 const pos=(d:Data)=>d.positions.find(p=>shareClass(p.ticker)===shareClass(t.ticker)&&brokerLabel(p.account)===brokerLabel(t.account))
 const start=pos(data),end=pos(after)
 const price=(d:Data)=>pos(d)?usd(pos(d)!.cost):"—"
 const cash=(d:Data,a:string)=>usd(cashAt(d,a))
 const impact=(r?:Activity)=>r&&changeOf(r)?usd(changeOf(r),true):"无变化"
 const count=after.snapshots.filter(s=>s.date>=t.posted&&s.needsValue).length
 const slot=(d:Data,r?:Activity)=>{const n=r&&tierFor(d,r)?.slot;return n&&n>0?"第 "+n+" 档":"—"}
 function line(name:string,a:string,b:string,force=false){
  return a!==b||force?<div key={name}><span>{name}</span><span>{a}</span><b>{b}</b></div>:null
 }
 return <>
 <div className="pcPreview">
  <div><small>影响范围</small><small>原记录</small><small>更正后</small></div>
  {row&&line("成交日",t.date,row.date)}
  {line("金额",usd(t.paid),row?usd(row.paid):"已撤销",true)}
  {t.kind!=="现金"&&<>
   {line("成交单价","$"+fmt(t.price,8,2),row?"$"+fmt(row.price,8,2):"—")}
   {line("成交数量",fmt(t.units,12,0),row?fmt(row.units,12,0):"—")}
   {line("资金",describe(t),row?describe(row):"—")}
   {line("当前持有",fmt(start?.units??0,12,0),fmt(end?.units??0,12,0))}
   {line("持仓均价",price(data),price(after))}
   {line("加仓归档",slot(data,t),slot(after,row))}
  </>}
  {line("账户现金",cash(data,t.account),cash(after,t.account))}
  {t.other&&line(brokerLabel(t.other)+" 现金",cash(data,t.other),cash(after,t.other))}
  {line("组合资金进出",impact(t),impact(row),true)}
 </div>
 {count>0&&<p className="notice">{count} 期快照缺少对应价格。保留原市值，核实前暂停相关业绩计算。</p>}
 <small>从原入账日 {t.posted} 起重算受影响的持仓、资金和组合快照。每月全资产历史保持不变。操作仅修改网站记录。</small>
 </>
}
export function EditTrade({data,t,remove,raw,prices,save,busy,back,done}:EditProps){
 const buying=t.action==="buy",cash=t.kind==="现金",btc=t.ticker==="BTC"
 const dollars=buying&&t.kind!=="个股"
 const symbol=symbols.find(s=>s===t.ticker)
 const prior=tierFor(data,t)?.slot
 const [slot,setSlot]=useState(prior??0)
 const [date,day]=useState(t.date)
 const [price,setPrice]=useState(String(t.price))
 const [input,setInput]=useState(String(cash||dollars?t.paid:t.units))
 const [exact,setExact]=useState(dollars&&Math.abs(t.units-t.paid/t.price)>1e-12?String(t.units):"")
 const [funding,setFunding]=useState(t.funding)
 const [review,setReview]=useState(remove),[error,warn]=useState("")
 const saving=useRef(false)
 const paid=cash||dollars?+input:cents(+price*+input)/100
 const units=dollars?(exact?+exact:+input/+price):+input
 const patch:Change={date,units,price:+price,paid,funding,slot:slot===(prior??0)?undefined:slot}
 const changed=date!==t.date||Math.abs(units-t.units)>1e-12||+price!==t.price||paid!==t.paid||funding!==t.funding||patch.slot!==undefined
 let after:Data|undefined,problem=""
 if(review){
  try{after=revise(data,t.id,remove?null:patch,raw,prices)}
  catch(e){problem=e instanceof Error?e.message:"无法重算，请核实输入。"}
 }
 async function commit(){
  if(!after||busy||saving.current)return
  saving.current=true;warn("")
  try{if(await save(after))done();else warn("没有保存，请检查页面提示后重试。")}
  finally{saving.current=false}
 }
 function changeInput(v:string){setInput(v);setExact("")}
 const max=tradingDay(btc)
 return <Modal title={remove?"撤销记录":review?"确认修改":"修改记录"} className="pcEdit" close={back}>
  <div className="stack">
   <div className="pcTicket"><Logo ticker={t.ticker}/><div><b>{actionName[t.action]} · {t.ticker}</b>
    <small>{t.date} · {brokerLabel(t.account)}{t.other&&" → "+brokerLabel(t.other)}</small>
    <small>{receipt(t)}</small></div>
   </div>
   {review?<div className="stack" key="confirmation">
    {after&&<Preview data={data} after={after} t={t}/>}
    {(problem||error)&&<p className="down" role="alert">{problem||error}</p>}
    <div className="actions">
     <button className="secondary" disabled={busy} onClick={()=>{warn("");remove?back():setReview(false)}}>{remove?"取消":"返回修改"}</button>
     {after&&<button className={remove?"danger":"primary"} disabled={busy} onClick={commit}>
      {remove?<RotateCcw size={16}/>:<Check size={16}/>}{remove?"确认撤销":"确认保存"}</button>}
    </div>
   </div>:<form key="fields" className="stack" onSubmit={e=>{e.preventDefault();setReview(true)}}>
    {cash?<label>金额 (USD)<input type="number" step=".01" min=".01" inputMode="decimal" required value={input} onChange={e=>changeInput(e.target.value)}/></label>:<>
     <div className="formGrid">
      <label>{dollars?btc?"买入金额 (USDT)":"买入金额 (USD)":btc?"卖出数量":"成交股数"}
       <input type="number" min={dollars?".01":buying?1:"0.000000000001"} step={dollars?".01":buying?1:"any"} inputMode="decimal" required value={input} onChange={e=>changeInput(e.target.value)}/>
      </label>
      <label>成交单价<input type="number" min=".00000001" step="any" inputMode="decimal" required value={price} onChange={e=>{setPrice(e.target.value);setExact("")}}/></label>
     </div>
     {dollars?<label>实际成交数量（选填）<input aria-label="实际成交数量" type="number" min=".000000000001" step="any" inputMode="decimal" value={exact} onChange={e=>setExact(e.target.value)} placeholder={+price&&+input?"约 "+fmt(+input/+price,12,0):"按金额和单价推算"}/></label>:
      <div className="flex between"><span>成交金额</span><b>{usd(paid)}</b></div>}
     <div className="seg wide" aria-label="更改资金来源">
      <button type="button" aria-pressed={funding==="external"} onClick={()=>setFunding("external")}>{buying?"组合外资金":"转出组合"}</button>
      <button type="button" aria-pressed={funding==="cash"} onClick={()=>setFunding("cash")}>{buying?"账户内已有资金":"留在账户"}</button>
     </div>
     <label>成交日（{btc?"北京":"美东"}）<input type="date" required value={date} onChange={e=>day(e.target.value)} max={max<t.posted?max:t.posted}/></label>
     {buying&&symbol&&<div className="accountField">加仓归档<Select value={String(slot)} label="调整加仓归档" extra="fieldSelect above" onChange={v=>setSlot(+v)}
       options={[{id:"0",name:"普通买入"},...(prior!==undefined&&prior<0?[{id:String(prior),name:prior===-2?"定投":"档外加仓"}]:[]),
       ...levels[symbol].map((level,i)=>({id:String(i+1),name:"第 "+(i+1)+" 档 · "+level+"%"}))]}/></div>}
    </>}
    <small>入账日保留为 {t.posted}。要换标的、账户或买卖方向，请先撤销再重新记录。</small>
    <div className="actions"><button className="secondary" type="button" onClick={back}>取消</button>
    <button className="primary" disabled={!changed||busy}>预览修改</button></div>
   </form>}
  </div>
 </Modal>
}
