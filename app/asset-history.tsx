"use client"
import {useState, useRef} from "react"
import {ChevronLeft, ChevronRight, Plus, X} from "lucide-react"
import {Modal} from "./ui"
import {type AssetRecord, fmt, pct, ratio, usd, today, historySchema} from "./model"

type Records=AssetRecord[]
const changeColor=(n:number)=>n>0?"up":n<0?"down":""
const cents=(n:number)=>Math.round(n*100)
const difference=(a:number,b:number)=>(cents(a)-cents(b))/100
const assetName=(name:string)=>{
 const parts=name.match(/^(.+) ([A-Z][A-Z0-9.]{0,10})$/)
 return parts?<>{parts[1]}<small>{parts[2]}</small></>:name
}

export function RecordDetail({rows,index,hidden,select,close,addItems}:{
 rows:Records;index:number;hidden:boolean;select:(date:string)=>void;close:()=>void;addItems:()=>void
}){
 const [currency,setCurrency]=useState<"usd"|"cny">("usd")
 const scroller=useRef<HTMLDivElement>(null)
 const row=rows[index],previous=rows[index-1]
 const unit=currency==="cny"&&row.cny!=null?"cny":"usd"
 const yuan=unit==="cny"
 const total=yuan?row.cny!:row.total
 const prior=yuan?previous?.cny:previous?.total
 const delta=prior!=null?difference(total,prior):null
 const items=row.items
 const previousItems=new Map(previous?.items?.map(x=>[x.name,x[unit]]))
 const tail=(cents(total)-(items??[]).reduce((t,x)=>t+cents(x[unit]!),0))/100
 function amount(value:number,signed=false){
   if(hidden)return "••••••"
   const label=usd(value,signed)
   return yuan?label.replace("$","¥"):label
 }
 function go(to:number){
   if(!rows[to])return
   select(rows[to].date)
   if(scroller.current)scroller.current.scrollTop=0
 }
 return <Modal title="全资产明细" className="statement" close={close}>
   <div className="statementNav">
     <button disabled={!previous} onClick={()=>go(index-1)}><ChevronLeft size={17}/>上期</button>
     <time dateTime={row.date} aria-live="polite">{row.date}</time>
     <button disabled={index===rows.length-1} onClick={()=>go(index+1)}>下期<ChevronRight size={17}/></button>
   </div>
   <div className="statementScroll" ref={scroller} tabIndex={0} role="region" aria-label={row.date+" 资产构成"}>
    <div className="statementHero">
     <div className="flex between">
       <small>资产总额 · {yuan?"CNY":"USD"}</small>
       {row.cny!=null&&<div className="seg" role="group" aria-label="显示币种">
         <button aria-pressed={!yuan} onClick={()=>setCurrency("usd")}>美元</button>
         <button aria-pressed={yuan} onClick={()=>setCurrency("cny")}>人民币</button>
       </div>}
     </div>
     <strong>{amount(total)}</strong>
     {delta!=null&&!hidden?<div className="statementChange">
       <span className={changeColor(delta)}>{amount(delta,true)}{prior?"  "+pct(ratio(delta,prior),true):""}</span>
       <small>较 {previous.date}</small>
     </div>:<small>{!previous?"首期记录":hidden?"已隐藏金额":"上期未记录人民币总额"}</small>}
    </div>
    {items?<div key={row.date} className="statementLines">
     <table aria-label={row.date+" 各项资产"}>
      <thead><tr><th scope="col">资产 · {items.length} 项</th><th scope="col">占比</th><th scope="col">市值{prior!=null&&previousItems.size>0&&!hidden?" / 较上期":""}</th></tr></thead>
      <tbody>{items.map(item=>{
       const n=item[unit]!,weight=item.weight??ratio(item.usd,row.total)
       const last=previousItems.get(item.name)
       const diff=last!=null?difference(n,last):null
       return <tr key={item.name}>
        <th scope="row">{assetName(item.name)}</th>
        <td>{row.total?pct(weight):"—"}<span aria-hidden="true" className="statementBar"><i style={{width:Math.min(weight,100)+"%"}}/></span></td>
        <td><b>{amount(n)}</b>
         {prior!=null&&previousItems.size>0&&!hidden&&(diff!=null?
           <small className={changeColor(diff)}>{amount(diff,true)}</small>:<small>上期未列</small>)}
        </td>
       </tr>
      })}</tbody>
      <tfoot><tr><th scope="row">合计</th><td>{row.total?"100%":"—"}</td><td>{amount(total)}</td></tr></tfoot>
     </table>
     <div className="statementNotes">
       {tail!==0&&!hidden&&<small>分项合计与总额相差 {amount(Math.abs(tail))}，以当期确认的总额为准。</small>}
       {row.rate&&<small>当期折算汇率为 1 美元 = {row.rate} 元人民币。{!hidden&&row.note}</small>}
       {row.rate&&<small>现金和指数按原表分类。纳指100、标普500 可包含对应的 QDII。</small>}
       <small>较上期的市值变动包含买卖、出入金和汇率影响，不能直接当作投资盈亏。</small>
     </div>
    </div>:<div className="stack">
     <p className="notice">这期只记录了资产总额，暂无分项金额。</p>
     {!hidden&&<button className="secondary" onClick={addItems}><Plus size={16}/>补录当期明细</button>}
    </div>}
   </div>
 </Modal>
}

type EditorProps={rows:Records;start:string;hidden:boolean;busy:boolean;save:(row:AssetRecord)=>Promise<boolean>;close:()=>void}
export function RecordEditor({rows,start,hidden,busy,save,close}:EditorProps){
 const [date,pick]=useState(start)
 const existing=rows.find(x=>x.date===date)
 const prior=rows.filter(x=>x.date<date&&x.items).at(-1)
 return <Modal title="记录全资产快照" close={close} className="recordEditor">
  <label>快照日期<input type="date" value={date} required max={today()} onChange={e=>pick(e.target.value)}/></label>
  {!date||date>today()?<p>请选择今天或之前的日期。</p>:hidden&&existing?<p>金额已隐藏。请先在总览显示金额，再编辑这期快照。</p>:
   <RecordFields key={date} date={date} existing={existing} prior={prior} busy={busy} save={save}/>}
 </Modal>
}

function RecordFields({date,existing,prior,busy,save}:{
 date:string;existing?:AssetRecord;prior?:AssetRecord;busy:boolean;save:EditorProps["save"]
}){
 const [detail,setDetail]=useState(true)
 const [total,setTotal]=useState(existing?String(existing.total):"")
 const [lines,setLines]=useState(()=>existing?.items?.map(x=>({name:x.name,amount:String(x.usd)}))??[{name:"",amount:""}])
 const [error,setError]=useState("")
 const subtotal=lines.reduce((n,x)=>n+cents(Number(x.amount)||0),0)/100
 const unchanged=!!existing?.items&&lines.length===existing.items.length&&lines.every((line,i)=>
   line.name.trim()===existing.items![i].name&&Number(line.amount)===existing.items![i].usd)
 function update(i:number,patch:Partial<typeof lines[number]>){
   setLines(lines.map((line,j)=>i===j?{...line,...patch}:line))
   setError("")
 }
 return <form className="stack" onSubmit={async e=>{
   e.preventDefault()
   const row:AssetRecord=detail?{
     date,total:subtotal,items:lines.map(x=>({name:x.name.trim(),usd:Number(x.amount)})).sort((a,b)=>b.usd-a.usd)
   }:{date,total:Number(total)}
   if(!historySchema.safeParse([row]).success){
     setError("请核对金额和资产名称，同名资产请合并填写。");return
   }
   if(!await save(row))setError("快照未保存，请检查连接和组合版本后重试。")
 }}>
  {!existing?.items&&<div className="seg wide" role="group" aria-label="记录方式">
   <button type="button" aria-pressed={detail} onClick={()=>{setDetail(true);setError("")}}>逐项记录</button>
   <button type="button" aria-pressed={!detail} onClick={()=>{setDetail(false);setError("")}}>仅记总额</button>
  </div>}
  {detail?<>
   <div className="flex between recordSum"><small>分项合计 · USD</small><b>{usd(subtotal)}</b></div>
   {prior?.items&&!existing?.items&&lines.length===1&&!lines[0].name&&!lines[0].amount&&
     <button type="button" className="textButton" onClick={()=>setLines(prior.items!.map(i=>({name:i.name,amount:""})))}>沿用 {prior.date} 的资产名称</button>}
   <div className="recordFields">
    {lines.map((line,i)=><div className="recordLine" key={i}>
      <input required maxLength={60} aria-label={"资产名称 "+(i+1)} placeholder="资产名称" value={line.name} onChange={e=>update(i,{name:e.target.value})}/>
      <input required type="number" min="0" max="1000000000000" step=".01" inputMode="decimal" aria-label={"美元市值 "+(i+1)} placeholder="市值 USD" value={line.amount} onChange={e=>update(i,{amount:e.target.value})}/>
      <button type="button" className="icon" disabled={lines.length<2} aria-label={"移除第 "+(i+1)+" 项"} onClick={()=>setLines(lines.filter((_,j)=>j!==i))}><X size={17}/></button>
    </div>)}
   </div>
   <button type="button" className="secondary" disabled={lines.length>=350} onClick={()=>setLines([...lines,{name:"",amount:""}])}><Plus size={16}/>添加一项</button>
  </>:<label>全资产总额（USD）<input required type="number" step=".01" min="0" max="1000000000000" inputMode="decimal" value={total} onChange={e=>setTotal(e.target.value)}/></label>}
  {existing?<div className="stack">
    <small>当日已记录 {usd(existing.total)}。{unchanged?"当前明细未修改。":existing.cny!=null?"替换将改用新填的美元明细，原人民币明细和折算口径将不再显示。":"保存会替换该日的快照。"}</small>
    {!unchanged&&<label className="check"><input type="checkbox" required/>确认替换 {date} 的记录</label>}
  </div>:<small>{detail?"按美元合计，现金请单列为「现金」。保存后可查看各项占比。":"仅保留总额，之后可以补录明细。"}不会改变当前持仓。</small>}
  {error&&<small role="alert" className="down">{error}</small>}
  <button disabled={busy||unchanged} className="primary">{busy?"请稍候…":"保存快照"}</button>
 </form>
}
