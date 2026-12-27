"use client"
import {investmentView,wealthEstimate,captureToday} from "./wealth"
import {WealthCard} from "./wealth-panel"
import {ledger} from "./ledger"
import {okxQuote} from "./okx"
import {useState,useEffect,useRef,useMemo,useCallback,useEffectEvent} from "react"
import {Moon,Sun,Settings,History as HistoryIcon,ChevronRight,LockKeyhole,Wallet,Plus,LayoutDashboard,ChartPie,Layers,ClipboardList,Download,CalendarDays,RotateCcw,Check,ShieldCheck,FlaskConical,RefreshCw,Activity} from "lucide-react"
import {type AccountOrigin,type IncomeSource,type Book,type ClosedArchive,type AnnualSeed,type Data,type Pos,type ImportBatch,withHistoryItems,example,blank,editPositions,marked,withBenchmark,market,sum,groups,shareClass,today,schema,brokerLabel,accountAllocations} from "./model"
import {AccountSelect,Modal,Brand,BrokerIcon} from "./ui"
import {initialFunds,type FundState} from "./funds"
import {History} from "./history"
import {TradeEntry} from "./trade-entry"
import {ChecksPanel} from "./checks-panel"
import {FloatingLink,LedgerPanel} from "./ledger-panel"
import {combinedBook} from "./journal"
import {Balance,Allocation,AssetHistory} from "./charts"
import {Holdings,PositionEditor,Detail} from "./positions"
import {Transfer} from "./backup-panel"
import type {BackupRequest,BackupResult} from "./backup"
import {ClosedStocks} from "./closed-stocks"
import {AnnualIncome} from "./annual-income"
import releases from "./releases.json"
import {Updates,type Release} from "./updates"
import {Analyze,Strategy,Simulation} from "./modules"
import {Bitcoin,type BtcDraft} from "./bitcoin"
import {BrokerImport} from "./broker-import"
import {yearReview} from "./year-end"
import {useReportingDate} from "./annual-review"
import {directDaily,Problem,latestAllowed} from "./massive"
import {FeedDialog,FeedLine} from "./market-feed"
import type {FeedState,FeedAction} from "./feed-types"
const nav=[["总览",LayoutDashboard],["组合分析",ChartPie],["加仓策略",Layers],["交易记录",ClipboardList]] as const
const all="全部账户"
type Dialog=""|"checks"|"trade"|"updates"|"position"|"settings"|"detail"|"info"|"io"|"setup"|"change"|"history"|"account"|"market"|"import"|"btc"
type Mode="repair"|"boot"|"demo"|"open"|"locked"|"error"
type Result=BackupResult&{serverTime?:number;releases?:Release[],origins?:AccountOrigin[],disclosures?:FundState,income?:IncomeSource,book?:Book,closedArchive?:ClosedArchive,annualSeed?:AnnualSeed,archive?:Data["fullHistory"],btc?:BtcDraft,quote?:{price:number;ts:number},draft?:ImportBatch,hasDraft?:boolean,market?:FeedState,tabKey?:string,mode:Mode,version:number,portfolio:Data,remember:boolean,owner:boolean,setupStatus?:"ready"|"signin"|"configuration"|"different",signInPath?:string,error?:string}
async function request(body?:Record<string,unknown>,recover=false,signal?:AbortSignal):Promise<Result>{
 const headers=new Headers(body?{"Content-Type":"application/json","X-Capital":"1"}:undefined)
 const r=await fetch(recover?"/api/vault?recover=1":"/api/vault",{signal,method:body?"POST":"GET",cache:"no-store",headers,credentials:"same-origin",redirect:"error",body:body?JSON.stringify(body):undefined})
 if(!r.headers.get("Content-Type")?.includes("application/json"))throw Error("无法连接私人空间，请刷新并检查站点登录状态。")
 const res=await r.json() as Result
 if(!r.ok){const error=Object.assign(new Error(res.error||"无法保存更改"),{status:r.status});throw error}
 return res
}
async function readBTC(){const r=await request({action:"btc.preview"});if(!r.btc)throw Error();return r.btc}
async function readImport(){
 const {draft}=await request({action:"broker.preview"})
 if(!draft)throw Error("未读取到券商明细，请刷新后重试。")
 return draft
}
function errText(e:unknown){return e instanceof Error?e.message:"暂时无法连接，请重试"}
export default function Terminal(){
 const [mode,setMode]=useState<Mode>("boot"),[owner,setOwner]=useState(false)
 const [tab,go]=useState(0),[account,pick]=useState(all),[hidden,mask]=useState(false),[dark,setDark]=useState(false),[panel,show]=useState<Dialog>("")
 const [log,setLog]=useState<Release[]>(releases),[offline,setOffline]=useState(false)
 const backTo=useRef<"settings"|"account">("settings")
 useEffect(()=>{
  if(panel!=="updates"||mode!=="open")return
  let active=true
  setOffline(false)
  request({action:"releases"},false,AbortSignal.timeout(8000)).then(r=>{
   if(!active)return
   if(r.releases?.length)setLog(r.releases)
   else setOffline(true)
  }).catch(()=>{if(active)setOffline(true)})
  return ()=>{active=false}
 },[panel,mode])
 const [data,replace]=useState<Data>(blank),[editing,edit]=useState<Pos|undefined>(),[selectedTicker,focus]=useState<string>()
 const [disclosures,setDisclosures]=useState<FundState>(initialFunds)
 const [checking,setChecking]=useState(false),[fundError,setFundError]=useState(false)
 const checkingRef=useRef(false)
 const [feed,setFeed]=useState<FeedState|null>(null),[pending,setPending]=useState<FeedAction|null>(null)
 const [saving,setBusy]=useState(false),[feedback,notify]=useState(""),[error,setErr]=useState(""),[remember,setRemember]=useState(false)
 const [setupStatus,setSetupStatus]=useState<Result["setupStatus"]>(),[signInPath,setSignInPath]=useState("")
 const [recover,setRecover]=useState(false)
 const [btcStatus,setBTC]=useState(""),[btcBusy,setBtcBusy]=useState(false)
 const btcLastRequest=useRef(0)
 const [queued,setQueued]=useState<Result["quote"]>()
 const [attempt,setAttempt]=useState(0)
 const [section,pickSection]=useState(1)
 const [ledgerTicker,setLedgerTicker]=useState<string>()
 function openLedger(ticker?:string){close();changeTab(3);setLedgerTicker(ticker)}
 const [historyDate,chooseDay]=useState("")
 function manage(date?:string){chooseDay(date||"");show("history")}
 const [origins,setOrigins]=useState<AccountOrigin[]>([])
 const [income,setIncome]=useState<IncomeSource>()
 const [importedBook,setBook]=useState<Book>()
 const book=useMemo(()=>combinedBook(importedBook,data.journal),[importedBook,data.journal])
 const [entry,setEntry]=useState({broker:"",kind:""})
 function trade(ticker?:string,broker=account===all?"":account,kind=""){
  focus(ticker||undefined);setEntry({broker,kind});show("trade")
 }
 const [closedArchive,setClosedArchive]=useState<ClosedArchive>()
 const [annualSeed,setAnnualSeed]=useState<AnnualSeed>()
 const [archive,setArchive]=useState<Data["fullHistory"]>()
 const [hasDraft,setHasDraft]=useState(false)
 const [lockFailed,setLockFailed]=useState(false)
 const version=useRef(0),generation=useRef(0),lastTouch=useRef(Date.now())
 const busy=saving||!!pending||btcBusy
 const [backupIssue,warnBackup]=useState(false)
 const backupRequest=useCallback<BackupRequest>(body=>request({version:version.current,...body}),[])
 const transferring=panel==="io"
 useEffect(()=>{
  if(mode!=="open")return
  let active=true
  async function inspect(){
   try{
    let result=await backupRequest({action:"backup.status"})
    if(active&&result.backup?.version!==version.current)result=await backupRequest({action:"backup.status"})
    if(active)warnBackup(!result.backup?.verified||!!result.backup.warning)
   }catch{if(active)warnBackup(true)}
  }
  void inspect()
  return ()=>{active=false}
 },[mode,backupRequest])
 const demo=mode==="demo"
 function close(){show("");setErr("")}
 function changeTab(i:number){if(i===3)setLedgerTicker(undefined);go(i);window.scrollTo({top:0,behavior:"instant"})}
 const [anchor,setAnchor]=useState<{server:number;local:number}>()
 const eligibleForReview=useReportingDate(anchor)
 function load(res:Result){
 setAnchor(res.mode==="open"&&res.serverTime?{server:res.serverTime,local:Date.now()}:undefined)
 setOrigins(res.mode==="open"?res.origins??[]:[])
 setDisclosures(res.mode==="open"&&res.disclosures||initialFunds);setChecking(false);checkingRef.current=false;setFundError(false)
 generation.current++;setQueued(undefined);btcLastRequest.current=0;setBTC("");setBtcBusy(false);setIncome(res.mode==="open"?res.income:undefined);setBook(res.mode==="open"?res.book:undefined);setClosedArchive(res.mode==="open"?res.closedArchive:undefined);setAnnualSeed(res.mode==="open"?res.annualSeed:undefined);setArchive(res.archive);setHasDraft(!!res.hasDraft);setFeed(null);setPending(null);setRemember(res.remember||false);setOwner(!!res.owner);setSetupStatus(res.setupStatus);setSignInPath(res.signInPath||"");replace(res.mode==="demo"?example():res.portfolio||blank());version.current=res.version||0
 setMode(res.mode);close();pick(all);go(0);focus(undefined);edit(undefined);lastTouch.current=Date.now();setLockFailed(false);notify("")
 pickSection(1)
 const query=new URLSearchParams(location.search)
 if(res.mode==="open"&&query.get("ledger")==="1"){
 openLedger();window.history.replaceState(null,"","/")
 }else if(res.mode==="open"&&(query.get("risk")==="1"||query.get("health")==="1")){
 if(query.get("health")==="1")show("checks");else {go(1);pickSection(2)}
 window.history.replaceState(null,"","/")
 }else if(res.mode==="open"&&query.get("exposure")==="1"){
 pickSection(1)
 go(1);window.history.replaceState(null,"","/")
 openFunds()
 }else if(res.mode==="open"&&new URLSearchParams(window.location.search).get("performance")==="1"){
 pickSection(0);go(1)
 window.history.replaceState(null,"","/")
 }else if(res.mode==="open"&&new URLSearchParams(window.location.search).get("btc")==="1"){
 show("btc");window.history.replaceState(null,"","/")
 }else if(res.mode==="open"&&new URLSearchParams(window.location.search).get("import")==="1"){
 show("import");window.history.replaceState(null,"","/")
 }else if(res.mode==="open"&&new URLSearchParams(window.location.search).get("market")==="1"){
 show("market");window.history.replaceState(null,"","/")
 }
 }
 async function init(){
 setMode("boot")
 try{const reset=new URLSearchParams(location.search).get("recover")==="1";const r=await request(undefined,reset);load(r);setRecover(reset&&r.mode==="locked")
 if(new URLSearchParams(window.location.search).get("setup")==="1"&&r.mode==="demo")show("setup")
 }catch(e){setErr(errText(e));setMode("error")}
 }
 const didInit=useRef(false)
 useEffect(()=>{if(didInit.current)return;didInit.current=true;init();setDark(document.documentElement.dataset.theme==="dark");try{mask(localStorage.pcMask==="true")}catch{}},[])
 useEffect(()=>{if(!feedback)return;const t=setTimeout(()=>notify(""),3000);return()=>clearTimeout(t)},[feedback])
 function flip(){document.documentElement.dataset.theme=dark?"light":"dark";setDark(!dark);try{localStorage.pcTheme=dark?"light":"dark"}catch{}}
 function hide(){mask(!hidden);try{localStorage.pcMask=String(!hidden)}catch{}}
 const lock=useCallback(()=>{
 generation.current++;replace(blank());setMode("locked");show("");window.location.assign("/signout-with-chatgpt?return_to=%2F")
 },[])
 useEffect(()=>{
 if(mode!=="open")return
 let ping=0
 function touch(){
 const t=Date.now()
 if(!remember&&t-lastTouch.current>=1800000){lock();return}
 lastTouch.current=t
 if(t-ping>60000){ping=t;request({action:"touch"}).catch(e=>{if(e.status===401)load({mode:"locked"} as Result)})}
 }
 function verify(){
 if(document.hidden)return
 if(!remember&&Date.now()-lastTouch.current>=1800000){lock();return}
 request({action:"touch"}).catch(e=>{if(e.status===401)load({mode:"locked"} as Result)})
 }
 const timer=setInterval(()=>{if(!remember&&Date.now()-lastTouch.current>=1800000)lock()},12000)
 window.addEventListener("pointerdown",touch);window.addEventListener("keydown",touch);window.addEventListener("scroll",touch,{passive:true});document.addEventListener("visibilitychange",verify)
 return()=>{clearInterval(timer);window.removeEventListener("pointerdown",touch);window.removeEventListener("keydown",touch);window.removeEventListener("scroll",touch);document.removeEventListener("visibilitychange",verify)}
 },[mode,remember,lock])
 async function checkFunds(force=false){
 if(mode!=="open"||checkingRef.current)return
 const g=generation.current
 checkingRef.current=true;setChecking(true);setFundError(false)
 try{
  const res=await request({action:force?"funds.refresh":"funds.open"},false,AbortSignal.timeout(19000))
  if(g!==generation.current)return
  if(!res.disclosures)throw Error()
  setDisclosures(res.disclosures)
 }catch(e){
  if(g!==generation.current)return
  if((e as {status?:number}).status===401)load({mode:"locked"} as Result)
  else setFundError(true)
 }finally{if(g===generation.current){checkingRef.current=false;setChecking(false)}}
 }
 async function syncFeed(action:FeedAction,key?:string){
 if(mode!=="open"||busy)return false
 // Public disclosures and BTC never block the US close, or each other.
 if(action!=="delete")void checkFunds(action!=="open")
 if(action==="refresh")void refreshBTC()
 const g=generation.current
 setPending(action);setErr("")
 try{
 if(action==="direct"){
 if(!key||feed?.connected)return false
 const initialVersion=version.current
 const {next,cache,warnings}=await directDaily(key,data)
 if(g!==generation.current)return false
 const result=await request({action:"save",portfolio:next,version:initialVersion})
 if(g!==generation.current)return false
 version.current=result.version
 replace(next)
 const details=cache.missing.length?"保留原价："+cache.missing.join("、")+"。"+warnings.join(" "):""
 setFeed({connected:false,...cache,warning:details||undefined})
 notify("已保存 "+cache.date+" 收盘价，未保存密钥")
 return true
 }
 const result=await request({action:"market."+action,version:version.current,key},false,action==="open"?AbortSignal.timeout(30000):undefined)
 if(g!==generation.current||!result.market)return false
 setFeed(result.market)
 if(!result.portfolio)replace(d=>withBenchmark(d,result.market))
 if(result.portfolio){
 version.current=result.version
 replace(withBenchmark(result.portfolio,result.market))
 }
 if(result.market.warning)return action==="connect"&&result.market.keySaved===true
 if(action!=="open")notify(!result.market.connected?"行情连接已移除":action==="connect"?"已连接 Massive":result.market.missing?.length?"已更新可用行情":"行情已更新")
 return true
 }catch(e){
 if(g!==generation.current)return false
 const status=(e as {status?:number}).status
 if(status===401){load({mode:"locked"} as Result);return false}
 setFeed(old=>({connected:false,...old,unavailable:!old||old.unavailable,warning:action==="direct"?(e instanceof Problem||status===409?errText(e):"直连同步未确认完成，请刷新核对。"):status===409?errText(e):"读取行情失败，请检查网络后重试。"}))
 return false
 }finally{if(g===generation.current)setPending(null)}
 }
 useEffect(()=>{if(mode==="open")void syncFeed("open")},[mode])
 // Reuse the same authenticated refresh and server lease after a trading-day
 // rollover. A delayed distribution request never writes the portfolio.
 const lastCheck=useRef(0)
 const resumeMarket=useEffectEvent(()=>{void syncFeed("open")})
 useEffect(()=>{
  if(mode!=="open"||transferring||busy||!feed?.connected||!feed.date)return
  const activeFeed=feed,sessionDay=feed.date
  function refreshIfDue(){
   const now=Date.now()
   if(document.hidden||now-lastCheck.current<76000||(!remember&&now-lastTouch.current>=1800000))return
   const missing=activeFeed.reinvestment?.through!==sessionDay&&!!activeFeed.closes&&!activeFeed.missing?.length&&
    now-(activeFeed.distributionCheck??0)>=900000&&Object.keys(activeFeed.closes).length>=100
   const checked=activeFeed.checked??now,elapsed=now-checked
   const due=sessionDay<latestAllowed(now)&&(elapsed>=900000||latestAllowed(checked)!==latestAllowed(now))
   if(elapsed<76000||(!missing&&!due))return
   lastCheck.current=now
   resumeMarket()
  }
  const timer=window.setInterval(refreshIfDue,20000)
  document.addEventListener("visibilitychange",refreshIfDue)
  return ()=>{window.clearInterval(timer);document.removeEventListener("visibilitychange",refreshIfDue)}
 },[mode,busy,feed,remember,transferring])
 const btc=data.positions.find(p=>p.ticker==="BTC"&&p.kind==="数字资产")
 async function refreshBTC(){
 if(!btc||saving||btcBusy||mode!=="open")return
 const g=generation.current
 btcLastRequest.current=Date.now();setBtcBusy(true);setBTC("")
 let directFailure=""
 for(let n=0;n<3;n++){
 if(g!==generation.current)return
 setAttempt(n)
 try{
 const result=n===1?await okxQuote(true):await request({action:"btc.quote"},false,AbortSignal.timeout(8000))
 const {quote}=result
 if(n===1&&!quote)directFailure=result.error||"直连失败"
 if(g!==generation.current)return
 if(!quote)throw Error()
 setQueued(quote)
 return
 }catch(e){
 if(g!==generation.current)return
 const status=(e as {status?:number}).status
 if(status===401){load({mode:"locked"} as Result);return}
 if(n<2&&(!status||status>=500)){
 await new Promise(resolve=>setTimeout(resolve,600*(n+1)))
 continue
 }
 const reason=status===503?errText(e):e instanceof Error&&e.name==="TimeoutError"?"查询超时":"行情连接失败"
 setBTC(directFailure?(directFailure===reason?"服务器和浏览器均"+reason:"服务器："+reason+"，浏览器："+directFailure):reason)
 setBtcBusy(false)
 }
 }
 }
 useEffect(()=>{
 if(!btc)btcLastRequest.current=0
 if(mode!=="open"||transferring||!btc||saving||btcBusy)return
 let timer:number|undefined
 function schedule(){
  window.clearTimeout(timer)
  if(document.hidden)return
  const remaining=btcLastRequest.current+60000-Date.now()
  if(remaining>0){timer=window.setTimeout(schedule,remaining);return}
  if(!remember&&Date.now()-lastTouch.current>=1800000)return
  void refreshBTC()
 }
 document.addEventListener("visibilitychange",schedule)
 schedule()
 return ()=>{
  window.clearTimeout(timer)
  document.removeEventListener("visibilitychange",schedule)
 }
 },[mode,btc,saving,btcBusy,remember,transferring])
 // Read both feeds concurrently. Apply the quote to the latest portfolio after any market write.
 useEffect(()=>{
 if(!queued||pending||saving||mode!=="open")return
 const g=generation.current,quote=queued
 setQueued(undefined)
 if(!btc||quote.ts<=(btc.quoteTime||0)){
 if(btc&&quote.ts<(btc.quoteTime||0))setBTC("收到较早报价")
 setBtcBusy(false);return
 }
 const next=marked({...data,positions:data.positions.map(p=>p.kind==="数字资产"&&p.ticker==="BTC"&&quote.ts>(p.quoteTime||0)?{...p,price:quote.price,quoteTime:quote.ts}:p)},feed)
 void request({action:"save",version:version.current,portfolio:next},false,AbortSignal.timeout(12000)).then(r=>{
 if(g!==generation.current)return
 version.current=r.version;replace(next)
 }).catch(e=>{
 if(g!==generation.current)return
 if(e.status===401)load({mode:"locked"} as Result)
 else setBTC(e.status===409?"组合已变更，请刷新页面":e.status?"报价保存失败":"保存结果未知，请刷新页面")
 }).finally(()=>{if(g===generation.current)setBtcBusy(false)})
 },[queued,pending,saving,mode])
 async function save(next:Data){
 if(busy||(!demo&&mode!=="open"))return false
 const parsed=schema.safeParse(demo||panel==="io"?next:withBenchmark(next,feed))
 if(!parsed.success){setErr("保存失败，请检查日期、持仓类别和数值范围。");return false}
 setBusy(true);setErr("")
 const g=generation.current
 try{
 if(!demo){const r=await request({action:"save",version:version.current,portfolio:parsed.data,edited:true,importing:panel==="io"||panel==="import"});if(g!==generation.current)return false;version.current=r.version}
 replace(parsed.data)
 if(!next.positions.some(p=>p.kind!=="现金"&&brokerLabel(p.account)===brokerLabel(account)))pick(all)
 notify(demo?"演示组合已更新，刷新后还原":"已保存到私人组合")
 return true
 }catch(e){if((e as {status:number}).status===401)load({mode:"locked"} as Result);else warnBackup(true);setErr(errText(e));return false}
 finally{setBusy(false)}
 }
 function openEditor(p?:Pos){if(pending||btcBusy){setErr("正在同步收盘价，请稍后编辑。");return}edit(p);show("position")}
 async function update(p:Pos,remove:boolean){
 const a=data.positions.filter(x=>x.id!==p.id)
 const same=data.positions.find(x=>x.ticker===p.ticker&&x.price===p.price&&x.referenceDate)
 const next=remove?a:[...a.map(x=>x.ticker===p.ticker&&x.price!==p.price?{...x,price:p.price,referenceDate:undefined}:x),{...p,referenceDate:same?.referenceDate}]
 if(await save(editPositions(data,next,demo,remove?undefined:p))){if(!remove&&account!==all)pick(p.account);close()}
 }
 const invest=useMemo(()=>investmentView(data),[data])
 const accounts=useMemo(()=>[all,...accountAllocations(invest.positions).map(x=>x.account)],[invest.positions])
 const items=useMemo(()=>account===all?invest.positions:invest.positions.filter(x=>brokerLabel(x.account)===brokerLabel(account)),[invest,account])
 const row=selectedTicker?groups(items).find(g=>g.ticker===selectedTicker):undefined
 const weights={state:disclosures,busy:checking,error:fundError,refresh:()=>void checkFunds(true)}
 const shared={data,items,demo,hidden,save,busy,weights}
 const full=useMemo(()=>withHistoryItems(data.fullHistory,archive),[data.fullHistory,archive])
 const records=useMemo(()=>ledger({data,book:importedBook,archive:closedArchive,seed:annualSeed,income}),[data,importedBook,closedArchive,annualSeed,income])
 const review=useMemo(()=>mode==="open"&&eligibleForReview&&anchor?
   yearReview({data,book,archive:closedArchive,seed:annualSeed,income},feed?.reinvestment,anchor.server+Date.now()-anchor.local):undefined,
   [mode,eligibleForReview,anchor,data,book,closedArchive,annualSeed,income,feed?.reinvestment])
 const wealth=useMemo(()=>demo?undefined:wealthEstimate(invest,records.rows,full?.at(-1)),[invest,demo,records.rows,full])
 const jump=()=>document.getElementById("full-history")?.scrollIntoView({behavior:"smooth",block:"start"})
 useEffect(()=>{
 if(mode==="open"&&new URLSearchParams(location.search).get("history")==="1"){
 window.history.replaceState(null,"","/");requestAnimationFrame(jump)
 }
 },[mode])
 const origin=origins.find(o=>o.account===brokerLabel(account))
 const marketProps={state:feed,data,busy,pending,run:syncFeed}
 const showFeed=()=>show("market")
 const checks={feed,btcStatus,btcBusy,checkingMarket:!!pending,refreshBTC,showMarket:showFeed}
 function openFunds(){
  requestAnimationFrame(()=>{
   const el=document.getElementById("funds") as HTMLDetailsElement|null
   if(el){el.open=true;el.scrollIntoView({block:"start"})}
  })
 }
 function analyze(n:number,jump=false){
  close();pickSection(n);changeTab(1)
  if(jump&&n===1)openFunds()
 }
 const backupPanel=<Transfer income={income} data={data} hidden={hidden} demo={demo} repair={mode==="repair"} run={backupRequest} warn={warnBackup}
  save={async d=>{if(await save(d)){pick(all);close()}}} reload={init} busy={busy} error={error} close={close}/>
 if(mode==="repair")return <main className="gate"><div className="gatebox"><Brand/><div className="stack">
 <p>当前组合无法读取，已暂停自动保存。</p>
 <button className="primary" onClick={()=>show("io")}>从备份恢复</button><button className="secondary" onClick={init}>重新读取</button>
 </div></div>{transferring&&backupPanel}</main>
 if(mode==="boot"||mode==="error"||mode==="locked")return <main className="gate"><div className="gatebox"><Brand/>
 {mode==="boot"?<div className="loading" aria-label="正在加载"/>:mode==="error"?<div className="stack"><p>{error}</p><button className="primary" onClick={init}><RefreshCw size={17}/>重新连接</button></div>:
 <div className="stack"><h2>私人组合</h2><p>{setupStatus==="different"?"当前账号与站点所有者不匹配。":"请使用站点所有者的 ChatGPT 账号登录。"}</p><a className="primary setupLink" target="_top" href={setupStatus==="different"?"/signout-with-chatgpt?return_to=%2F":signInPath||"/signin-with-chatgpt?return_to=%2F"}>{setupStatus==="different"?"切换账号":"使用 ChatGPT 登录"}</a></div>}
 </div></main>
 const heading=(symbol?:string,broker?:string,kind?:string)=>(
 <div className={"titlebar"+(tab===3?" recordHead":"")}><div className="flex heading"><h1>{tab===0?"资产总览":nav[tab][0]}</h1>{demo?<button className="demo" onClick={()=>show("account")}><FlaskConical size={14}/>演示数据</button>:null}</div>
 <div className="flex tools">
 {tab<2&&<AccountSelect value={account} label="切换账户" onChange={pick} accounts={accounts} extra="accounts"/>}
 {(tab===0||tab===3)&&<button className="primary add" onClick={()=>trade(symbol,broker,kind)}><Plus size={19}/>记一笔</button>}
 </div></div>
 )
 const stamp=btc?.quoteTime?new Date(btc.quoteTime+28800000).toISOString().replace("T"," "):""
 return <>
 <header><div className="shell topbar"><button className="home" aria-label="Patrick Capital 首页" onClick={()=>changeTab(0)}><Brand/></button>
 <nav>{[0,3,1,2].map(i=>{const [text,Icon]=nav[i];return <button key={text} aria-current={i===tab?"page":undefined} onClick={()=>changeTab(i)}><Icon size={20}/>{text}</button>})}</nav>
 <div className="flex utilities"><button className="icon" aria-label={dark?"切换为浅色":"切换为深色"} onClick={flip}>{dark?<Sun/>:<Moon/>}</button>
 <button className={"icon"+(backupIssue&&!demo?" backupDot":"")} aria-label="偏好设置" title="偏好设置" onClick={()=>show("settings")}><Settings/></button>
 <i/><span className="avatar" aria-hidden>PT</span></div>
 </div></header>
 <main className="shell dashboard">
 {tab!==3&&heading()}
 {!demo&&tab!==3&&<FeedLine {...marketProps} open={showFeed} btc={btc&&tab===0?
 <button className="btcStamp" disabled={saving||btcBusy} onClick={refreshBTC} aria-label="刷新 OKX 比特币行情"
 title={stamp?"OKX · "+stamp.slice(0,19)+" 北京时间 · 1 USDT ≈ 1 USD":"OKX · 1 USDT ≈ 1 USD"}>
 BTC {btcBusy?(queued?"待保存":attempt?"重试中":"刷新中"):btcStatus?<span className="down">{btcStatus} · 沿用原价</span>:btc.quoteTime?
 stamp.slice(stamp.startsWith(today())?11:5,16):"参考价"}</button>:null}/>}
 {!demo&&tab===0&&hasDraft&&!data.brokerImport&&!data.positions.length&&<button className="flex importPrompt" onClick={()=>show("import")}><Download size={17}/>预览券商持仓</button>}
 <div className="content" key={tab}>{tab===0?<div className="sectionStack">
 {!demo&&invest.snapshots.some(s=>s.needsValue)&&<button className="notice flowAlert" onClick={()=>manage(data.snapshots.find(s=>s.needsValue)?.date)}>交易已更正，点此核实缺少当日价格的历史市值。</button>}
 {!demo&&invest.snapshots.some(s=>s.flow!==undefined&&!s.needsFlow&&s.flow>s.total+.005)&&<button className="notice flowAlert" onClick={()=>show("checks")}>净买入金额超过当期持仓市值，查看数据检查。</button>}
 <div className="panels"><Balance receipts={records.rows} history={()=>manage()} {...shared} data={invest} hide={hide} account={account===all?undefined:account} origins={origins} info={()=>show("info")}/><Allocation items={items} hidden={hidden}/></div>
 {account===all&&wealth&&<WealthCard w={wealth} hidden={hidden} show={jump}/>}
 <Holdings wealthTotal={wealth?.total} accountOnly={account!==all} items={items} hidden={hidden} add={()=>openEditor()} io={()=>show("io")} detail={g=>{focus(g.ticker);show("detail")}}
 footer={!demo&&<ClosedStocks extra={<FloatingLink data={data} result={records} account={account===all?undefined:account} hidden={hidden}/>} data={data} book={book} archive={closedArchive} income={income} account={account===all?undefined:account} hidden={hidden}/>}/>
 {!demo&&<AnnualIncome data={data} book={book} income={income} archive={closedArchive} seed={annualSeed} account={account===all?undefined:account} hidden={hidden}/>}
 {!demo&&account===all&&!!full?.length&&<AssetHistory records={full} hidden={hidden} busy={busy} save={async rows=>save({...data,fullHistory:rows.map(r=>
  r.date===today()&&!full.includes(r)?{...r,capture:captureToday(invest,records.rows)}:r)})}/>}
 </div>:tab===1?<Analyze simulation={<Simulation key={account} {...shared} wealth={wealth} accountOnly={account!==all}/>} review={review} receipts={records.rows} key={account} {...shared} section={section} pickSection={(i,jump)=>{pickSection(i);window.scrollTo({top:0,behavior:"instant"});if(jump&&i===1)openFunds()}} checks={checks} archive={closedArchive} seed={annualSeed} account={account===all?undefined:account} book={book} income={income} manage={manage}/>:tab===2?<Strategy {...shared} book={book} connected={!!feed?.connected}/>:<LedgerPanel heading={heading} key={ledgerTicker||"all"} data={data} book={importedBook} income={income} archive={closedArchive} seed={annualSeed} account={account===all?undefined:account} result={records} initialTicker={ledgerTicker} hidden={hidden} busy={busy} save={save} prices={feed?.prices}/>}</div>
 {demo&&<div className="foot">演示数据 · 非实时行情　{data.asOf}</div>}
 </main>
 {panel==="btc"&&!demo&&<Bitcoin data={data} read={readBTC} save={async d=>{const ok=await save(d);if(ok){btcLastRequest.current=0;pick(all);go(0)}return ok}} busy={busy} close={close}/>}
 {panel==="import"&&!demo&&<BrokerImport data={data} feed={feed} read={readImport} hidden={hidden} close={close} busy={busy} save={async d=>{
 if(!await save(d))return false
 pick(all);go(0);notify("已导入券商持仓");return true
 }}/>}
 {panel==="market"&&!demo&&<FeedDialog {...marketProps} close={close}/>}
 {panel==="checks"&&!demo&&<ChecksPanel wealth={wealth} data={data} book={importedBook} income={income} archive={closedArchive} seed={annualSeed} weights={weights} checks={checks} hidden={hidden} busy={busy} close={close} back={()=>show(backTo.current)} manage={manage} section={n=>{pick(all);analyze(n,n===1)}}/>}
 {panel==="trade"&&<TradeEntry data={data} income={income} recorded={records.rows} demo={demo} initial={entry.broker} action={entry.kind} symbol={selectedTicker} prices={feed?.prices} book={book} busy={busy} hidden={hidden} save={async next=>{
  if(!await save(next))return false
  const last=next.journal?.at(-1)
  if(tab!==3&&last&&next.journal!==data.journal&&account!==all&&next.positions.some(p=>p.kind!=="现金"&&brokerLabel(p.account)===brokerLabel(last.account)))pick(last.account)
  return true
 }} close={close} manual={()=>openEditor()}/>}
 {panel==="position"&&<PositionEditor prices={feed?.prices} existing={editing} list={data.positions} initial={account===all?"":account} submit={update} close={close} demo={demo} busy={busy}/>}
 {panel==="detail"&&row&&<Detail scopeTotal={sum(items,market)} wealthTotal={wealth?.total} manageTrades={()=>openLedger(shareClass(row.ticker))} trade={()=>trade(row.ticker)} book={book} data={data} income={income} account={account===all?undefined:account} g={row} feed={feed} hidden={hidden} close={close} edit={openEditor}/>}
 {transferring&&backupPanel}
 {panel==="info"&&<Modal title="走势说明" close={close}><div className="stack">
 <p>{demo?"当前所有金额、价格、走势、权重和指数均为虚构示例。图中各期曲线按所选组合的期末市值缩放，用于体验交互，不代表真实收益。":(account===all?"按北京时间记录股票、ETF 和 BTC 的持仓市值。现金和 QDII 只在全资产中统计。":"曲线只统计 "+brokerLabel(account)+" 已录入的持仓，末点按当前持仓和最近可用价格估值。旧快照没有账户明细的日期会跳过。")+"同一天保留最新估值。区间变动包含买卖和价格变化，不代表投资收益率。月度全资产历史单独保存。"} </p>
 {!demo&&origin&&<p>{origin.source==="btc"?"导入参考采用 "+origin.date+" 截图中的 BTC 数量与单价，不含待定投的 USDT。":"导入参考采用 "+origin.holdingsDate+" 的券商持仓和美东 "+origin.priceDate+" 的参考收盘价，按北京时间标在 "+origin.date+"。"}该参考值只用于分账户走势，不计入业绩基准。</p>}
 {!demo&&<button className="secondary" onClick={()=>manage()}>持仓市值记录</button>}
 </div></Modal>}
 {panel==="updates"&&<Updates entries={log} offline={offline} back={()=>show(backTo.current)} close={close}/>}
 {(panel==="account"||panel==="settings")&&<Modal title={panel==="settings"?"偏好设置":"个人空间"} close={close}><div className="stack settings">
 {!demo&&<><button onClick={lock}><LockKeyhole/>退出登录<ChevronRight/></button>
 {hasDraft&&!data.brokerImport&&<button onClick={()=>show("import")}><Wallet/>导入券商持仓<span>待确认</span></button>}
 <button onClick={()=>show("btc")}><BrokerIcon account="OKX"/>OKX 持仓截图<span>BTC</span></button>
 <button onClick={showFeed}><Activity/>行情数据源<span>{feed?.connected?"Massive":"设置"}</span></button>
 <button onClick={()=>manage()}><CalendarDays/>持仓市值记录<ChevronRight/></button>
 <button onClick={()=>{backTo.current=panel;show("checks")}}><ShieldCheck/>数据检查<ChevronRight/></button></>}
 <button onClick={()=>show("io")}><Download/>数据备份与恢复{backupIssue&&!demo?<span className="down">请检查</span>:<ChevronRight/>}</button>
 <button type="button" onClick={()=>{backTo.current=panel;show("updates")}}><HistoryIcon/>更新日志<span className="logVersion">V{log.at(-1)?.version}<ChevronRight/></span></button>
 {demo&&<button onClick={()=>{replace(example());pick(all);close();notify("已还原演示组合")}}><RotateCcw/>还原演示组合<ChevronRight/></button>}
 <small>通过 ChatGPT 账号访问 · 北京时间</small></div></Modal>}
 {panel==="history"&&<History initial={historyDate} hidden={hidden} data={data} close={close} save={save} busy={busy}/>}
 {error&&panel!=="setup"&&panel!=="change"&&<Toast level="error" text={error} dismiss={()=>setErr("")}/>}
 {feedback&&<Toast text={feedback} dismiss={()=>notify("")}/>}
 </>
}
function Toast({level,text,dismiss}:{level?:string,text:string,dismiss:()=>void}){
 const ref=useRef<HTMLButtonElement>(null)
 useEffect(()=>{const node=ref.current;if(node?.showPopover)node.showPopover()},[text])
 return <button popover="manual" ref={ref} role="status" onClick={dismiss} className={"toast "+(level||"")}>{!level&&<Check size={18}/>}{text}</button>
}
