"use client"
import {useMemo,useState} from "react"
import {ChevronDown,Eye,Info,CheckCircle2} from "lucide-react"
import {Modal} from "./ui"
import {RecordChecks,RevisionLog} from "./ledger-panel"
import {ledger} from "./ledger"
import {contributions} from "./attribution"
import {type AnnualInputs} from "./annual"
import {type Checks,dataHealth,type Review} from "./diagnostics"
import {portfolioRisk} from "./risk"
import {type FundControl,resolveLook} from "./funds"

type Props=AnnualInputs&{weights:FundControl;checks:Checks;hidden:boolean;busy:boolean;
 manage:(date?:string)=>void;back:()=>void;close:()=>void;section:(n:number)=>void}
export function ChecksPanel(props:Props){
 const {data,book,income,archive,seed,checks,weights,hidden,busy,manage,close,back,section}=props
 const [masked,mask]=useState(hidden)
 const result=useMemo(()=>ledger({data,book,income,archive,seed}),[data,book,income,archive,seed])
 const look=resolveLook(data.look,weights.state.files)
 const risk=portfolioRisk(data.positions,look)
 const report=contributions(data.positions,data,result.book,income)
 const health=dataHealth(data.positions,data,risk,look,weights,checks,report)
 function action(h:Review){
  if(h.to==="market")return <button className="textButton" onClick={checks.showMarket}>查看行情</button>
  if(h.to==="btc")return <button className="textButton" disabled={busy||checks.btcBusy} onClick={checks.refreshBTC}>刷新报价</button>
  if(h.to==="fund")return <button className="textButton" onClick={()=>section(1)}>查看基金</button>
  if(h.to==="history")return <button className="textButton" onClick={()=>manage(h.date)}>查看快照</button>
  if(h.to==="returns")return <button className="textButton" onClick={()=>section(0)}>查看收益</button>
 }
 return <Modal title="数据检查" className="pcLedger vChecks" close={close} back={back}>
 {masked?<button className="secondary" onClick={()=>mask(false)}><Eye size={17}/>在此窗口显示金额</button>:<div className="pcScroll">
 <small className="pcIntro">检查全部账户。历史资料不足时仅说明原因，不改动持仓。</small>
 <RecordChecks input={props} result={result}/>
 <div className="pcSubtitle"><b>行情与分析</b></div>
 {health.filter(h=>h.name!=="成本与成交").map(h=><details key={h.name} className="pcCheck">
  <summary>{h.status==="ok"?<CheckCircle2 size={17}/>:<Info size={17}/>}<b>{h.name.replace(" · 全部账户","")}</b>
  <span>{h.state==="待核对"?"查看说明":h.state}</span><ChevronDown size={15}/></summary>
  <small>{h.detail}</small>{action(h)}</details>)}
 {risk.funds.length>0&&<button className="secondary full" onClick={weights.refresh} disabled={weights.busy}>{weights.busy?"检查中…":"重新检查基金权重"}</button>}
 <RevisionLog data={data}/>
 </div>}
 </Modal>
}
