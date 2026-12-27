"use client"
import {useState} from "react"
import {Activity,RefreshCw,KeyRound,ShieldCheck,TriangleAlert,Unplug} from "lucide-react"
import {Modal} from "./ui"
import type {Data} from "./model"
import type {FeedAction,FeedState} from "./feed-types"

type Props={
 state:FeedState|null;data:Data;busy:boolean;pending:FeedAction|null
 run:(action:FeedAction,key?:string)=>Promise<boolean>
}
function unresolved(state:FeedState|null,data:Data){
 if(!state?.connected)return []
 const stale=data.positions.filter(p=>(p.kind==="指数基金"||p.kind==="个股")&&p.price!==state.prices?.[p.ticker]).map(p=>p.ticker)
 for(const s of ["VOO","QQQM"] as const)if(data.plans[s].price!==state.prices?.[s])stale.push(s)
 return [...new Set(stale)]
}
function stamp(t:number){
 return new Date(t+28800000).toISOString().slice(0,16).replace("T"," ")
}
export function FeedLine({state,data,busy,pending,run,open,btc}:Props&{open:()=>void;btc?:import("react").ReactNode}){
 const stale=unresolved(state,data)
 const reference=data.positions.find(p=>p.referenceDate)?.referenceDate
 const connected=state?.connected,warn=!!state?.warning||stale.length>0
 return <div className="feedLine flex between"><div className="feedStamps">
 <button className="flex feedEntry" onClick={open} aria-label="打开行情数据源">
 {warn?<TriangleAlert size={15} className="down"/>:<Activity size={16} className="up"/>}
 <span aria-live="polite">{pending?"正在更新行情…":connected?
 <>美股收盘 {state.date}{warn?<b className="down"> · {state.warning?"查看提示":"部分待更新"}</b>:null}</>:
 state?.managed?"Massive · "+(state.warning?"查看提示":"待同步"):reference?"参考收盘价 "+reference+" · "+(state?.warning?"查看提示":"设置行情"):state?.warning?"行情数据源 · 查看提示":state?"接入 Massive 美股收盘价":"行情数据源"}</span></button>{btc}</div>
 {connected&&<button className="icon" aria-label="刷新行情" title="刷新行情" disabled={busy} onClick={()=>run("refresh")}><RefreshCw size={15} className={pending?"feedSpin":""}/></button>}
 </div>
}

export function FeedDialog({state,data,busy,pending,run,close}:Props&{close:()=>void}){
 const [edit,setEdit]=useState<"main"|"replace"|"delete">("main")
 const connected=!!state?.connected
 const stale=unresolved(state,data)
 const changing=edit==="replace"&&connected
 return <Modal title="行情数据源" close={close}>
 <div className="stack feedDialog">
 <div className="flex feedBrand"><div className="feedGlyph"><Activity size={23}/></div>
 <div><h3>Massive</h3><small>美股及 ETF · 每日收盘价</small></div>
 <span className={"feedBadge"+(connected?" ready":"")} role="status">{!state||state.unavailable?"待确认":connected?"已连接":state.managed?"已配置":state.checked?"单次同步":"未连接"}</span></div>
 {state?.warning&&<p role="alert" className="down feedAlert">{state.warning}</p>}
 {!state?<small>正在检查连接状态…</small>:state.unavailable?
 <button className="secondary" disabled={busy} onClick={()=>run("open")}>重新检查</button>:
 (connected||state.managed)&&edit==="delete"?<>
 <p>断开后将停止同步，保留持仓、价格和快照。服务器预设密钥将停用，仍保留在私密配置中。</p>
 <div className="actions"><button className="secondary" disabled={busy} onClick={()=>setEdit("main")}>取消</button>
 <button className="danger" disabled={busy} onClick={async()=>{if(await run("delete"))setEdit("main")}}>确认移除</button></div>
 </>:!connected&&state.managed&&!changing&&edit==="main"?<>
 <div className="notice feedPrivacy"><ShieldCheck size={18}/>已配置服务器密钥，无需再次粘贴。首次成功后显示收盘日期。</div>
 <button className="primary" disabled={busy} onClick={()=>run("refresh")}>{pending?"正在同步…":"使用服务器密钥重试"}</button>
 <button className="secondary" disabled={busy} onClick={()=>setEdit("replace")}>其他连接方式</button>
 <button className="textButton" disabled={busy} onClick={()=>setEdit("delete")}>断开连接</button>
 </>:!connected||changing?<form autoComplete="off" className="stack" onSubmit={async e=>{
 e.preventDefault()
 const field=e.currentTarget.elements.namedItem("marketKey") as HTMLInputElement
 const key=field.value.trim()
 field.value=""
 const direct=(e.nativeEvent as SubmitEvent).submitter?.getAttribute("value")==="direct"
 if(await run(direct?"direct":"connect",key))setEdit("main")
 }}>
 <label>{changing?"新的 Massive API Key":"Massive API Key"}
 <input type="password" name="marketKey" placeholder="粘贴 API Key" required disabled={busy} autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false} maxLength={512}/></label>
 <a className="textButton feedLink" href="https://massive.com/dashboard/keys" target="_blank" rel="noopener noreferrer">去 Massive 查看密钥</a>
 <div className="notice feedPrivacy"><ShieldCheck size={18}/><span>密钥验证通过后加密保存在服务器，不会写入组合备份。{changing?"验证失败会保留原密钥。":""}</span></div>
 <div className="flex feedActions">{changing&&<button type="button" className="secondary" disabled={busy} onClick={()=>setEdit("main")}>取消</button>}
 <button className="primary" disabled={busy}><KeyRound size={16}/>{pending==="connect"?"正在验证并同步…":"验证并保存"}</button></div>
 {!connected&&<>
 <button type="submit" value="direct" className="secondary" disabled={busy}>{pending==="direct"?"正在直连 Massive…":"浏览器直连一次"}</button>
 <small>直连仅将密钥发送给 Massive。网站保存收盘价，不保存密钥。下次直连需重新输入。</small>
 {state?.checked&&state.date&&<p role="status" className="up">已直连同步 {state.date} 美股收盘价</p>}
 </>}
 </form>:<>
 <div className="feedMeta"><div><small>行情日期 · 美东</small><b>{state.date}</b></div>
 <div><small>上次更新 · 北京</small><b>{state.checked?stamp(state.checked):"—"}</b></div></div>
 {stale.length>0&&<small className="feedAlert">以下代码暂用原价或手动价格，请核对后刷新。<br/>{stale.join("、")}</small>}
 <button className="primary" disabled={busy} onClick={()=>run("refresh")}><RefreshCw size={16} className={pending?"feedSpin":""}/>{pending==="refresh"||pending==="open"?"正在更新…":"刷新行情"}</button>
 <div className="flex between feedManage"><button className="flex textButton" disabled={busy} onClick={()=>setEdit("replace")}><KeyRound size={16}/>更换密钥</button><button className="flex textButton down" disabled={busy} onClick={()=>setEdit("delete")}><Unplug size={16}/>移除连接</button></div>
 </>}
 {edit!=="delete"&&<small>如需补齐高点日线，会向 Massive 查询对应代码，不发送数量和成本。打开组合时检查美股收盘价，美东时间 20:15 后查询当天数据。休市时沿用最近交易日，未取到报价的持仓保留原价。点击「刷新行情」也会查询 OKX 的 BTC 报价并检查基金权重。基金权重按披露日期更新，穿透金额随基金市值重算。</small>}
 </div></Modal>
}
