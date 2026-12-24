"use client"
import {useEffect,useState} from "react"
import {Modal,Logo} from "./ui"
import {type Data,type Pos,fmt,position,markEdit} from "./model"
export type BtcDraft={units:number;cost:number;price:number;date:string;reported:number;value:number}
export function Bitcoin({data,read,save,busy,close}:{data:Data;read:()=>Promise<BtcDraft>;save:(d:Data)=>Promise<boolean>;busy:boolean;close:()=>void}){
 const [b,set]=useState<BtcDraft>(),[error,err]=useState("")
 useEffect(()=>{let active=true;read().then(v=>{if(active)set(v)}).catch(()=>{if(active)err("无法读取 BTC 记录，请重新打开。")});return()=>{active=false}},[read])
 const rows=data.positions.filter(p=>p.ticker==="BTC")
 const old=rows.find(p=>/OKX|欧易/i.test(p.account))
 const blocked=rows.length>0&&(!old||rows.length>1||old.kind!=="数字资产")
 const same=old&&old.units===b?.units&&old.cost===b?.cost
 async function apply(){
 if(!b||blocked||same)return
 const p:Pos=position.parse({id:old?.id??crypto.randomUUID(),ticker:"BTC",name:"比特币",kind:"数字资产",account:old?.account??"OKX",units:b.units,cost:b.cost,price:old?.price??b.price})
 const next={...data,positions:[...data.positions.filter(x=>x.id!==p.id),p]}
 if(await save(markEdit(data,next)))close()
 }
 return <Modal title="确认 BTC 持仓" close={close}><div className="stack">
 {!b?<p>{error||"正在读取…"}</p>:<>
 <div className="flex"><Logo ticker="BTC"/><b>OKX · BTC</b><small className="end">{b.date} 截图</small></div>
 <div className="flex between"><span>持有数量</span><b>{fmt(b.units,8,8)} BTC</b></div>
 <div className="flex between"><span>单位成本</span><b>{fmt(b.cost,4,4)} USDT</b></div>
 <div className="notice">截图估值 {fmt(b.value)} USDT，现货收益 {fmt(b.reported)} USDT。按截图单价 {fmt(b.price,4,4)} 和持币量计算，持仓浮盈亏为 {fmt((b.price-b.cost)*b.units)} USDT。</div>
 <small>按 1 USDT ≈ 1 USD 汇总。打开组合时查询 OKX 公开报价，数量和成本需手动更新。</small>
 {blocked?<p>已有其他 BTC 记录，为防重复，请在持仓详情中核对。</p>:same?<p>已保存相同的数量和成本，无需重复导入。</p>:<>
 {old&&<small className="down">将替换原 OKX 记录的 {old.units} BTC 和单位成本 {old.cost} USDT。</small>}
 <button className="primary" onClick={apply} disabled={busy}>{old?"确认更新 OKX 持仓":"确认添加 BTC"}</button></>}
 </>}
 </div></Modal>
}
