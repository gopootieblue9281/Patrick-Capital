"use client"
import {useEffect,useState} from "react"
import {Check,EyeOff,Eye} from "lucide-react"
import {addBatch,groups,market,sum,usd,fmt,brokerLabel,type Data,type ImportBatch} from "./model"
import {Logo,Modal,BrokerIcon} from "./ui"
import type {FeedState} from "./feed-types"

type Props={
 data:Data;busy:boolean;hidden:boolean;feed:FeedState|null
 read:()=>Promise<ImportBatch>;save:(d:Data)=>Promise<boolean>;close:()=>void
}
export function BrokerImport({data,busy,hidden,feed,read,save,close}:Props){
 const [batch,setBatch]=useState<ImportBatch>(),[problem,setProblem]=useState("")
 const [byBroker,view]=useState(false),[masked,mask]=useState(hidden)
 useEffect(()=>{
 let current=true
 read().then(value=>{if(current)setBatch(value)}).catch(e=>{if(current)setProblem(e instanceof Error?e.message:"读取失败，请稍后再试。")})
 return ()=>{current=false}
 },[read])
 if(!batch)return <Modal title="导入券商持仓" close={close}><p role="status">{problem||"正在读取持仓…"}</p></Modal>
 const {added,skipped,next,already}=addBatch(data,batch,feed)
 const united=groups(added),accounts=[...new Set(added.map(p=>brokerLabel(p.account)))]
 const pieces=byBroker?accounts.map(a=>({key:a,list:groups(added.filter(p=>brokerLabel(p.account)===a))})):[{key:"",list:united}]
 const amount=(v:number)=>masked?"••••":usd(v)
 const fallback=added.some(p=>p.referenceDate===batch.priceDate)
 return <Modal title="导入券商持仓" close={close}>
 {already||!added.length?<div className="stack"><div className="notice">{already?"这批持仓已导入。":"没有可新增的记录，已有持仓和冲突的代码已全部跳过。"} 当前组合保持不变。</div>
 <button className="primary" onClick={close}>返回组合</button></div>:
 <div className="brokerPreview">
 <div className="flex between"><small>持仓截至 {batch.date} · {accounts.length} 个账户</small>
 <button className="icon" aria-label={masked?"显示导入金额":"隐藏导入金额"} onClick={()=>mask(!masked)}>{masked?<EyeOff size={18}/>:<Eye size={18}/> }</button></div>
 <div className="summary"><div><small>新增成本 · USD</small><b>{amount(sum(added,p=>p.cost*p.units))}</b></div>
 <div><small>新增参考市值 · USD</small><b>{amount(sum(added,market))}</b></div></div>
 <div className="flex between importView"><span>{added.length} 条 · {united.length} 只证券</span>
 <div className="seg"><button aria-pressed={!byBroker} onClick={()=>view(false)}>合并</button><button aria-pressed={byBroker} onClick={()=>view(true)}>分账户</button></div></div>
 <div className="brokerRows" role="region" aria-label="导入明细" tabIndex={0}>
 <div className="brokerRow colNames"><span>证券</span><span>股数</span><span>单位成本</span></div>
 {pieces.map(piece=><div key={piece.key}>
 {piece.key&&<div className="brokerName flex"><BrokerIcon account={piece.key}/>{piece.key}</div>}
 {piece.list.map(p=><div className="brokerRow" key={p.ticker}>
 <span className="flex"><Logo ticker={p.ticker}/><b>{p.ticker}</b></span>
 <span>{masked?"•••":fmt(p.units,6,0)}</span><span>{masked?"••••":"$"+fmt(p.cost,4,2)}</span>
 </div>)}</div>)}
 </div>
 {skipped.length>0&&<small className="notice">已跳过 {skipped.length} 条重复或冲突记录，保留原值。{skipped.map(p=>brokerLabel(p.account)+" "+p.ticker).join("、")}</small>}
 {fallback&&<small>参考价为美东 <span style={{whiteSpace:"nowrap"}}>{batch.priceDate}</span> 收盘价，来源为 Stock Analysis。{data.positions.length>0?"已有同代码持仓沿用站内价格。":""}</small>}
 {added.some(p=>p.ticker==="GOOGL"&&brokerLabel(p.account)==="Fosun Wealth")&&<small>Fosun Wealth 的 GOOGL 暂按成交价，未计费用。</small>}
 <small>仅新增美股和 ETF，不含现金、QDII 和 BTC。已有持仓、快照和加仓记录不变。</small>
 <button className="primary full" disabled={busy} onClick={async()=>{if(await save(next))close()}}><Check size={17}/>{busy?"正在准备…":"确认导入 "+added.length+" 条"}</button>
 </div>}
 </Modal>
}
