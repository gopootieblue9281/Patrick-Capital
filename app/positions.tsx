"use client"
import {useState,useMemo} from "react"
import {Search,ArrowDownUp,ArrowDown,ArrowUp,SlidersHorizontal,Download,ChevronRight,Pencil,Trash2,Check,Plus,X} from "lucide-react"
import {SecurityHighs} from "./peak-view"
import {SecurityReturns} from "./earnings"
import {type IncomeSource,type Book,type Data,type Pos,type Group,kinds,position,market,groups,usd,pct,fmt,ratio,sum,accountAllocations,brokerLabel,brokerBrands,storedAccount} from "./model"
import {Logo,Select,Modal,BrokerIcon,AccountField} from "./ui"
import type {FeedState} from "./feed-types"
export function download(name:string,txt:string){
 const href=URL.createObjectURL(new Blob([txt],{type:name.endsWith(".csv")?"text/csv;charset=utf-8":"application/json"}))
 const a=document.createElement("a");a.href=href;a.download=name;a.click()
 setTimeout(()=>URL.revokeObjectURL(href),2500)
}
export function Holdings({items,hidden,detail,io,add,footer,wealthTotal,accountOnly}:{wealthTotal?:number|null,accountOnly?:boolean,footer?:React.ReactNode,items:Pos[],hidden:boolean,detail:(g:Group)=>void,io:()=>void,add:()=>void}){
 const [q,search]=useState(""),[kind,filter]=useState("全部类别"),[sort,order]=useState<{id:"ticker"|"units"|"price"|"cost"|"value"|"pnl"|"pct",up:boolean}>({id:"value",up:false})
 const grouped=useMemo(()=>groups(items),[items])
 const [allAssets,setAllAssets]=useState(false)
 const wide=allAssets&&!!wealthTotal
 const total=wide?wealthTotal:sum(items,market)
 const rows=grouped.filter(g=>(kind==="全部类别"||kind===g.kind)&&[g.ticker,g.name,...g.rows.flatMap(x=>[x.account,brokerLabel(x.account)])].join(" ").toLowerCase().includes(q.trim().toLowerCase()))
 rows.sort((a,b)=>{
 const diff=sort.id==="ticker"?a.ticker.localeCompare(b.ticker):sort.id==="pct"?a.value-b.value:a[sort.id]-b[sort.id]
 return diff*(sort.up?1:-1)
 })
 function th(id:typeof sort.id,label:string,cls=""){
 const active=sort.id===id,Icon=active?(sort.up?ArrowUp:ArrowDown):ArrowDownUp
 return <th className={cls} aria-sort={!active?"none":sort.up?"ascending":"descending"}><button className={active?"sorted":""} onClick={()=>order({id,up:active?!sort.up:id==="ticker"})}>{label}<Icon size={13}/></button></th>
 }
 return <section className="card holdings"><div className="headRow flex between"><h2>持仓明细 <span className="count">{rows.length}</span></h2>
 <div className="flex tableTools">
 <div className="search"><Search size={17}/><input aria-label="搜索持仓" placeholder="搜索持仓" value={q} onChange={e=>search(e.target.value)}/>{q&&<button aria-label="清空搜索" onClick={()=>search("")}><X size={15}/></button>}</div>
 <Select icon={<SlidersHorizontal size={16}/>} value={kind} options={["全部类别",...kinds.filter(k=>k!=="现金")]} label="筛选持仓" extra={"filter "+(kind==="全部类别"?"":"filtered")} onChange={filter}/>
 <button className="lineIcon" title="导入或导出" aria-label="导入或导出持仓" onClick={io}><Download size={18}/></button></div></div>
 {!!items.length&&<div className="wScope"><span>市值占比</span><div role="group" aria-label="市值占比范围">
  <button aria-pressed={!wide} onClick={()=>setAllAssets(false)}>{accountOnly?"本账户持仓":"投资持仓"}</button>
  {!!wealthTotal&&<button aria-pressed={wide} onClick={()=>setAllAssets(true)}>全资产估算</button>}</div></div>}
 {rows.length?<table className="hold"><thead><tr>{th("ticker","资产")}{th("units","持仓数量","optional")}{th("cost","平均成本","optional")}{th("price","最新价","priceCol")}{th("value","持仓市值")}{th("pnl","持仓盈亏")}{th("pct","占比","weightCol")}<th className="openCol"/></tr></thead>
 <tbody>{rows.map(g=>{
 const weight=ratio(g.value,total)
 return <tr key={g.ticker} onClick={()=>detail(g)}>
 <td><button className="assetButton" aria-label={"查看 "+g.ticker+" 持仓与交易明细"}><Logo ticker={g.ticker}/><span><b>{g.ticker}</b><small>{g.name}</small></span></button></td>
 <td className="optional">{hidden?"•••":fmt(g.units,8,0)}</td>
 <td className="optional">{hidden?"•••":usd(g.cost)}</td>
 <td className="priceCol">{usd(g.price)}</td><td><b>{hidden?"••••":usd(g.value)}</b><small className="mobileOnly">{fmt(weight,1,1)}%</small></td>
 <td className={g.pnl>0?"up":g.pnl<0?"down":""}>{hidden?"••••":usd(g.pnl,true)}<small>{g.base?pct(ratio(g.pnl,g.base),true):"—"}</small></td>
 <td className="weightCol"><span className="weight">{fmt(weight,2)}%<i><span style={{width:weight+"%"}}/></i></span></td><td className="openCol"><ChevronRight size={16}/></td>
 </tr>})}</tbody></table>:<div className="emptyPlot"><p>{items.length?"没有匹配的持仓":"私人组合还没有持仓"}</p><button className="secondary" onClick={items.length?()=>{filter("全部类别");search("")}:add}>{items.length?"清除筛选":"添加第一笔持仓"}</button></div>}
 {footer}
 </section>
}
export function Detail({manageTrades,trade,book,data,income,account,g,close,edit,hidden,feed,scopeTotal,wealthTotal}:{scopeTotal?:number,wealthTotal?:number|null,manageTrades:()=>void;trade:()=>void,book?:Book,data:Data,income?:IncomeSource,account?:string,g:Group,close:()=>void,edit:(p:Pos)=>void,hidden:boolean,feed:FeedState|null}){
 const [tab,selectTab]=useState(0)
 const stock=g.kind==="个股"||g.kind==="指数基金"
 const matched=stock&&feed?.date&&g.rows.every(p=>feed.prices?.[p.ticker]===p.price&&(!p.referenceDate||p.referenceDate===feed.date))
 const date=matched?feed?.date:g.rows.every(p=>p.referenceDate===g.referenceDate)?g.referenceDate:undefined
 return <Modal title="持仓详情" close={close}><div className="stack">
 <div className="flex security"><Logo ticker={g.ticker}/><span><b>{g.ticker}</b><small>{g.name} · {g.kind}</small></span></div>
 <div className="seg recordSwitch">{["持仓概览","收益"].map((name,i)=><button key={name} aria-pressed={tab===i} onClick={()=>selectTab(i)}>{name}</button>)}</div>
 <div className="recordActions">
  <button className="secondary" onClick={manageTrades}>交易记录<ChevronRight size={15}/></button>
  <button className="secondary" onClick={trade}><Plus size={16}/>记一笔</button>
 </div>
 {tab===0?<>
 <div className="summary"><div><small>合并市值</small><b>{hidden?"••••":usd(g.value)}</b></div><div><small>持仓盈亏</small><b className={g.pnl<0?"down":"up"}>{hidden?"••••":usd(g.pnl,true)}</b></div></div>
 {!!scopeTotal&&<div className="flex between"><span>{account?"占本账户持仓":"占投资持仓"}</span><b>{pct(ratio(g.value,scopeTotal))}</b></div>}
 {!!wealthTotal&&<div className="flex between"><span>{account?"本账户该持仓占全资产":"占全资产"}（估算）</span><b>{pct(ratio(g.value,wealthTotal))}</b></div>}
 <div className="flex between"><span>持仓数量</span><b>{hidden?"••••":fmt(g.units,8,0)}</b></div>
 <div className="flex between"><span>合并均价</span><b>{hidden?"••••":"$"+fmt(g.cost,4,2)}</b></div>
 <div className="flex between"><span>{matched?"收盘价":stock?"参考价":"最新价"}</span><b>{usd(g.price)}</b></div>
 {date&&<small>{matched?"Massive · ":""}美东 {date} 收盘价</small>}
 {g.kind!=="现金"&&<SecurityHighs g={g} feed={feed}/>}
 {[...g.rows].sort((a,b)=>market(b)-market(a)).map(p=><div key={p.id} className="rowDetail"><BrokerIcon account={p.account}/><div><b>{brokerLabel(p.account)}</b><small>{hidden?"••••":fmt(p.units,8,0)+" × "+usd(p.price)+" · 均价 $"+fmt(p.cost,4,2)}</small></div><strong>{hidden?"••••":usd(market(p))}</strong><button className="icon" aria-label={"编辑 "+brokerLabel(p.account)} onClick={()=>edit(p)}><Pencil size={18}/></button></div>)}
 </>:<SecurityReturns {...{data,book,account,income,hidden}} items={g.rows}/>}
 </div></Modal>
}
export function PositionEditor({existing,list,initial,submit,close,busy,demo,prices}:{prices?:Record<string,number>,existing?:Pos,list:Pos[],initial:string,submit:(p:Pos,remove:boolean)=>void,close:()=>void,busy:boolean,demo:boolean}){
 const [kind,set]=useState<string>(existing?.kind||"个股")
 const [ticker,code]=useState(existing?.ticker||""),[del,confirm]=useState(false),[error,err]=useState("")
 const cash=kind==="现金",known=list.find(x=>x.ticker===ticker&&x.id!==existing?.id)
 const accounts=[...accountAllocations(list).map(x=>x.account),existing?.account||initial].filter(Boolean)
 function save(f:FormData){
 const account=storedAccount(String(f.get("account")??""),accounts)
 const p=position.safeParse({id:existing?.id||crypto.randomUUID(),ticker:cash?"USD":ticker,name:cash?"美元现金":f.get("name")||known?.name||ticker,units:Number(f.get("units")),cost:cash?1:Number(f.get("cost")),price:cash?1:Number(f.get("price")),kind,account})
 if(!account||account==="全部账户")return err("请使用具体账户名称")
 if(/^(?:USD|CASH|USDT|USDC|HKD|CNY)$/i.test(ticker))return err("请在全资产快照中记录现金。")
 if(!p.success)return err("请检查填写内容，代码只能包含英文、数字、点或短横线。")
 if(known&&known.kind!==kind)return err("相同证券代码需使用相同类别。")
 if(list.some(x=>x.ticker===p.data.ticker&&brokerLabel(x.account)===brokerLabel(p.data.account)&&x.id!==existing?.id))return err("该账户已有这项持仓，请直接编辑原记录。")
 submit(p.data,false)
 }
 return <Modal close={close} title={del?"删除持仓":existing?"编辑持仓":"添加持仓"}>{del&&existing?<div className="stack"><p>确认从 {brokerLabel(existing.account)} 移除 {existing.ticker} 的持仓？这不会向券商发送交易指令。</p><div className="actions"><button className="secondary" onClick={()=>confirm(false)}>取消</button><button className="danger" disabled={busy} onClick={()=>submit(existing,true)}>确认删除</button></div></div>:
 <form className="stack" onSubmit={e=>{e.preventDefault();save(new FormData(e.currentTarget))}}>
 {demo&&<div className="notice">演示模式下的修改仅在本页有效，刷新即重置。</div>}
 <div className="formGrid"><label>资产类别<Select options={[...kinds.filter(k=>k!=="现金")]} value={kind} onChange={set} extra="fieldSelect" label="资产类别"/></label>
 <AccountField label="账户名称" name="account" accounts={[...accounts,...brokerBrands.map(b=>b.name)]} initial={existing?.account||initial} custom/>
 {!cash&&<><label>证券代码<input maxLength={15} name="ticker" value={ticker} placeholder="如 VOO" onChange={e=>code(e.target.value.toUpperCase().trim())} required/></label>
 <label>资产名称<input name="name" maxLength={60} defaultValue={existing?.name} placeholder={known?.name||"选填"}/></label></>}
 <label>{cash?"现金余额 (USD)":"持仓数量"}<input type="number" min="0.000000000001" step="any" required name="units" defaultValue={existing?.units} placeholder="0"/></label>
 {!cash&&<><label>平均成本 (USD)<input name="cost" type="number" min="0" step="any" required defaultValue={existing?.cost} placeholder="0.00"/></label>
 <label>最新价 (USD)<input key={known?.ticker||(prices?.[ticker]&&kind!=="数字资产"?ticker:"p")} name="price" type="number" min="0.000000000001" step="any" required defaultValue={known?.price??(existing?.ticker===ticker?existing.price:undefined)??(kind!=="数字资产"?prices?.[ticker]:undefined)} placeholder="0.00"/></label></>}
 </div>
 <small>这里填写持仓总数，不会新增买卖记录。买卖请用「记录交易」，现金在全资产快照中登记。</small>
 {error&&<span className="down">{error}</span>}
 <div className="actions">{existing&&<button type="button" className="icon down push" aria-label="删除持仓" onClick={()=>confirm(true)}><Trash2 size={19}/></button>}<button className="secondary" type="button" onClick={close}>取消</button><button className="primary" disabled={busy} type="submit"><Check size={17}/>保存持仓</button></div>
 </form>}</Modal>
}
