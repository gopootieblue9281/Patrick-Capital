"use client"
import {useEffect,useState} from "react"
import {Archive,CheckCircle2,ChevronRight,Download,FileUp,History,RefreshCw,ShieldCheck,TriangleAlert} from "lucide-react"
import {type Data,type IncomeSource,adjustPlan,csv,fromCsv,markEdit,market,schema,sum,symbols,today,usd} from "./model"
import {fileLimit,liveLimit,size,verifyFile,type BackupRequest,type Point,type Report,type Summary} from "./backup"
import {mergeEntries} from "./returns"
import {Modal} from "./ui"
import {download} from "./positions"

const timestamp=(value:number)=>new Date(value+28800000).toISOString().slice(0,16).replace("T"," ")
const labels={before:"修改前",manual:"手动备份",restore:"恢复前",import:"导入前",daily:"自动备份"}
const message=(e:unknown)=>e instanceof Error&&e.name==="Error"?e.message:"校验失败，请检查文件或重试。"
type Preview={label:string;info:Summary;source?:Record<string,unknown>;local?:Data;csv?:boolean}
type Props={data:Data;income?:IncomeSource;demo:boolean;repair?:boolean;hidden:boolean;busy:boolean;error?:string;
 run:BackupRequest;save:(d:Data)=>Promise<void>;close:()=>void;reload:()=>void;warn:(value:boolean)=>void}
export function Transfer({data,income,demo,repair,hidden,busy,error,run,save,close,reload,warn}:Props){
 const [preview,show]=useState<Preview>(),[problem,issue]=useState(""),[report,update]=useState<Report>()
 const [working,wait]=useState(""),[more,expand]=useState(false),[note,say]=useState("")
 const pending=!!working||busy
 const latest=report?.points.find(p=>p.kind==="daily")
 useEffect(()=>{
  if(demo)return
  let active=true
  run({action:"backup.status"}).then(({backup})=>{
   if(!active||!backup)return
   update(backup);warn(!!backup.warning)
  }).catch(()=>{if(active){issue("备份检查失败，请重试。");warn(true)}})
  return ()=>{active=false}
 },[demo,run,warn])
 async function task(name:string,work:()=>Promise<void>){
  if(pending)return
  wait(name);issue("");say("")
  try{await work()}catch(e){issue(message(e))}finally{wait("")}
 }
 function inspect(manual=false){
  void task(manual?"正在备份":"正在检查",async()=>{
   const {backup}=await run({action:manual?"backup.manual":"backup.status"})
   if(!backup)throw Error("无法读取备份状态。")
   warn(!!backup.warning);update(backup)
   if(manual&&backup.verified)say("手动备份已保存并校验")
  })
 }
 function exportJSON(){
  void task("正在校验文件",async()=>{
   if(demo){download("capital-demo.json",JSON.stringify({portfolio:data,demo:true}));return}
   const {file}=await run({action:"backup.export"})
   const doc=await verifyFile(file)
   download("Patrick-Capital-"+timestamp(doc.saved).replace(" ","-").replace(":","")+".json",JSON.stringify(file))
  })
 }
 async function checkSource(label:string,source:Record<string,unknown>){
  const {preview:info}=await run({action:"backup.preview",...source})
  if(!info)throw Error("备份不可用。")
  show({info,label,source})
 }
 function previewPoint(p:Point){
  void task("正在校验备份",()=>checkSource(labels[p.kind],{id:p.id,digest:p.digest}))
 }
 function read(file:File){
  void task("正在校验文件",async()=>{
   if(file.size>fileLimit)throw Error("文件过大，请选择 12 MB 以内的备份。")
   const raw=(await file.text()).replace(/^\uFEFF/,""),isCSV=file.name.toLowerCase().endsWith(".csv")
   let local:Data
   if(isCSV){
    if(repair)throw Error("请使用完整 JSON 备份。")
    const positions=fromCsv(raw),next={...data,positions,plans:{...data.plans}}
    for(const s of symbols){const p=positions.find(x=>x.ticker===s);if(p)next.plans[s]=adjustPlan(data.plans[s],p.price,data.plans[s].high)}
    local=schema.parse(demo?next:markEdit(data,next))
   }else{
    const parsed=JSON.parse(raw)
    if(parsed?.document||parsed?.checksum){
     if(demo)throw Error("请在私人组合中恢复完整备份。")
     await verifyFile(parsed)
     await checkSource("JSON 文件",{file:parsed})
     return
    }
    if(repair)throw Error("请使用 V51 及以后的完整 JSON 备份。")
    if(!demo&&parsed.demo)throw Error("无法导入演示数据。")
    const valid=schema.parse(parsed.portfolio??parsed)
    const entries=mergeEntries(income,valid.entries??data.entries)
    if(entries.conflicts.length)throw Error("收益与已有记录冲突，请检查文件。")
    local={...valid,entries:entries.extras}
   }
   if(size(JSON.stringify(local))>liveLimit)throw Error("数据超过存储上限，已保留原记录。")
   const held=local.positions.filter(p=>p.kind!=="现金")
   show({local,label:isCSV?"CSV 持仓":"旧版 JSON",csv:isCSV,info:{positions:held.length,value:sum(held,market),
    saved:0,digest:"",version:0,entries:mergeEntries(income,local.entries).rows.length,trades:local.journal?.length??0,
    snapshots:local.snapshots.length,history:local.fullHistory?.length??0}})
  })
 }
 function restore(p:Preview){
  void task("正在恢复",async()=>{
   if(p.local){await save(p.local);return}
   const {version}=await run({action:"backup.restore",...p.source,version:p.info.version,confirm:p.info.digest})
   if(version!==p.info.version+1)throw Error("请刷新后检查恢复结果。")
   reload()
  })
 }
 const status=report?.verified?"最新备份已校验":report?.warning||problem?"备份待检查":"正在检查备份"
 const stats=preview?.info
 return <Modal title={preview?"恢复预览":"数据备份与恢复"} className="backupPanel" close={()=>{if(!working)close()}}>
 <div className="stack">
 {preview&&stats?<><div className="backupSummary">
 <div className="backupTitle"><CheckCircle2 size={18}/>{preview.label}<small>{stats.saved?timestamp(stats.saved):"已校验"}</small></div>
 <div className="backupValue">{hidden?"••••••":usd(stats.value)}</div>
 <small>持仓市值 · {stats.positions} 条持仓</small></div>
 {!preview.csv&&<div className="backupMetrics">
 <span>站内交易<b>{stats.trades} 笔</b></span><span>收益记录<b>{stats.entries} 笔</b></span>
 <span>市值记录<b>{stats.snapshots} 天</b></span><span>全资产快照<b>{stats.history} 期</b></span></div>}
 {stats.changed&&<small>历史资料有更新，将沿用本站已核实的记录。</small>}
 <div className="backupNotice"><TriangleAlert size={17}/><span>{demo?"演示数据刷新后还原。":repair?"恢复将替换当前损坏的数据，原件将单独保留。":preview.csv?"将替换全部账户的持仓，保留交易记录。覆盖前自动备份。":"将替换当前组合。恢复前自动备份，可从历史备份撤回。"}</span></div>
 <div className="actions"><button className="secondary" disabled={pending} onClick={()=>{show(undefined);issue("")}}>返回</button>
 <button className="primary" disabled={pending} onClick={()=>restore(preview)}>{preview.csv?"确认覆盖":"确认恢复"}</button></div></>:
 <>
 {!demo&&<><div className={"backupSummary"+(report?.warning?" warning":"")}>
 <div className="backupTitle"><ShieldCheck size={19}/>{status}<button className="icon" title="重新检查" aria-label="重新检查备份" disabled={pending} onClick={()=>inspect()}><RefreshCw size={16}/></button></div>
 {latest&&<><strong>{timestamp(latest.saved)}</strong><small> 北京时间</small></>}
 {report?.warning&&<p>{report.warning}</p>}
 {!repair&&<button disabled={pending||!report} onClick={()=>inspect(true)} className="secondary"><Archive size={16}/>立即备份</button>}
 </div>
 <details className="backupHistory"><summary><History size={18}/>历史备份<span>{report?.points.length??0} 份</span><ChevronRight size={17}/></summary>
 <small>保留最近 7 个使用日、4 周、12 个月及每年的最后一份。另留最近 10 份修改前备份和 5 份手动备份。</small>
 {report?.points.slice(0,more?undefined:5).map(p=><button key={p.id} disabled={pending} onClick={()=>previewPoint(p)}><span>{timestamp(p.saved)}<small>{labels[p.kind]}</small></span>预览<ChevronRight size={15}/></button>)}
 {(report?.points.length??0)>5&&<button className="textButton" onClick={()=>expand(!more)}>{more?"收起":"查看全部备份"}</button>}
 </details></>}
 {!repair&&<><div className="backupFiles"><button className="primary" onClick={exportJSON} disabled={pending}><Download size={16}/>导出完整备份 · JSON</button>
 <button className="secondary" disabled={pending} onClick={()=>download("positions-"+today()+".csv",csv(data.positions))}>导出持仓 · CSV</button></div>
 <small>{demo?"演示模式仅供体验，请勿导入真实资产。":"JSON 含持仓、交易、收益、快照和策略。文件未加密，不含登录凭据和行情密钥。"}</small></>}
 <label className="file"><FileUp size={20}/>{repair?"选择完整 JSON 备份":"导入 JSON 或 CSV"}<input type="file" disabled={pending} accept={repair?".json":".csv,.json"} onChange={e=>{const file=e.target.files?.[0];if(file)read(file);e.target.value=""}}/></label>
 {!repair&&<button className="textButton" onClick={()=>download("portfolio-template.csv",csv([{id:"1",ticker:"VOO",name:"Vanguard S&P 500 ETF",account:"示例账户",units:1,cost:100,price:105,kind:"指数基金"}]))}>下载 CSV 模板</button>}
 </>}
 {(problem||error)&&<small role="alert" className="down">{problem||error}</small>}
 {(working||note)&&<small role="status" className="up">{working||note}</small>}
 </div></Modal>
}
