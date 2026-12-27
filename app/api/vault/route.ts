import releases from "../../releases.json"
import {okxQuote,okxHighs} from "../../okx"
import {env} from "cloudflare:workers"
import {cachedFunds,syncFunds} from "./funds"
import {handleMarket} from "./market"
import {accountOrigins,withLastAccounts,restorePlans,schema,importBatch,addBatch} from "../../model"
import {liveLimit} from "../../backup"
import {commit,handleBackup,prepareWrite,records} from "./backup"
import {getChatGPTUser,chatGPTSignInPath} from "../../chatgpt-auth"
export const dynamic="force-dynamic"
const bytes=(v:string)=>new TextEncoder().encode(v)
function send(data:unknown,status=200){
 const h=new Headers({"Cache-Control":"private, no-store, max-age=0","X-Content-Type-Options":"nosniff","Vary":"Cookie"})
 return Response.json(data,{status,headers:h})
}
function fail(error:string,status=400){return send({error},status)}
type Rec={id:number;version:number;epoch:number;payload:string;verifier:string;salt:string}
async function api(req:Request){
 const db=env.DB!
 if(!db)return fail("私人存储暂不可用",503)
 const user=await getChatGPTUser()
 const expected=(env.SETUP_OWNER_EMAIL||process.env.SETUP_OWNER_EMAIL||"").trim().toLowerCase()
 if(!expected)return fail("站点所有者身份配置不可用",503)
 if(!user?.userId||!user.email||user.email.trim().toLowerCase()!==expected){
 if(req.method==="GET")return send({mode:"locked",setupStatus:user?"different":"signin",signInPath:chatGPTSignInPath("/")})
 return fail("请使用站点所有者的 ChatGPT 账号登录",401)
 }
 const run=(s:string,...args:(string|number)[])=>db.prepare(s).bind(...args)
 let data:Record<string,unknown>={}
 if(req.method==="POST"){
 if(req.headers.get("X-Capital")!=="1"||req.headers.get("Sec-Fetch-Site")==="cross-site"||!req.headers.get("Content-Type")?.startsWith("application/json"))return fail("请求来源无效",403)
 if(Number(req.headers.get("Content-Length"))>5_000_000)return fail("文件过大",413)
 const raw=await req.text()
 if(raw.length>5_000_000||bytes(raw).length>5_000_000)return fail("文件过大",413)
 try{data=JSON.parse(raw)}catch{return fail("无法识别数据")}
 }
 const action=data?.action
 if(action==="releases")return send({releases})
 const info=await run("SELECT epoch,version FROM vault WHERE id=1").first<Pick<Rec,"epoch"|"version">>()
 if(!info)return fail("无法读取现有组合",503)
 if(req.method==="GET"){
 const row=await run("SELECT version,payload FROM vault WHERE id=1 AND epoch=?",info!.epoch).first<Rec>()
 if(!row)return send({mode:"locked"})
 const context=await records(db,info.epoch)
 const {income,book,closedArchive,annualSeed,archive}=context.sources
 let decoded
 try{decoded=schema.parse(JSON.parse(row.payload))}catch{return send({mode:"repair",version:row.version})}
 let portfolio=withLastAccounts(decoded)
 if(env.STRATEGY_LEDGER&&portfolio.brokerImport&&(!portfolio.plans.VOO.trades||!portfolio.plans.QQQM.trades)){
   // Only attach historical classifications. Never replay buys into existing balances.
   const seeded=restorePlans(schema.parse(portfolio),JSON.parse(env.STRATEGY_LEDGER))
   const payload=JSON.stringify({...portfolio,plans:seeded.plans})
   if(bytes(payload).length>liveLimit)return fail("组合过大，无法载入策略。",413)
   const saved=await commit(db,await prepareWrite(db,{...row,epoch:info.epoch},seeded,"import",undefined,context))
   if(!saved)return fail("组合已更新，请刷新。",409)
   row.version++;portfolio=seeded;row.payload=JSON.stringify(seeded)
 }
 let disclosures
 try{
  const cached=await cachedFunds(db)
  if(cached.checked)disclosures=cached
 }catch{ /* market snapshots and owner access do not depend on the secondary cache */ }
 const opening=(d:typeof portfolio)=>accountOrigins(d,env.BROKER_IMPORT_DRAFT,env.BTC_IMPORT_DRAFT)
 // Apply only the authorized batch, inside an unlocked session. Never repeat after a restore.
 if(env.BROKER_IMPORT_DRAFT&&!portfolio.brokerImport){
 let draft
 try{draft=importBatch.parse(JSON.parse(env.BROKER_IMPORT_DRAFT))}catch{}
 if(draft?.date==="2026-12-16"&&draft.rows.length===12){
 const merged=addBatch(portfolio,draft)
 const checked=schema.safeParse(merged.next)
 if(merged.added.length&&checked.success){
 const payload=JSON.stringify(checked.data)
 const slot="import:broker:"+draft.date
 if(bytes(payload).length<=liveLimit){
 const write=await prepareWrite(db,{...row,epoch:info.epoch},checked.data,"import",{sql:"NOT EXISTS(SELECT 1 FROM attempts WHERE slot=?)",value:slot},context)
 const changed=await db.batch([...write.points,write.change,
 run("INSERT OR IGNORE INTO attempts(slot,until,n) SELECT ?,?,1 WHERE EXISTS(SELECT 1 FROM vault WHERE id=1 AND version=? AND payload=?)",slot,Number.MAX_SAFE_INTEGER,row.version+1,payload)
 ])
 if(changed[write.points.length].meta.changes)return send({mode:"open",serverTime:Date.now(),disclosures,income,book,closedArchive,annualSeed,archive,version:row.version+1,portfolio:checked.data,origins:opening(checked.data),remember:true})
 const latest=await run("SELECT version,payload FROM vault WHERE id=1 AND epoch=?",info!.epoch).first<Rec>()
 if(!latest)return send({mode:"locked"})
 const current=withLastAccounts(JSON.parse(latest.payload))
 return send({mode:"open",serverTime:Date.now(),disclosures,income,book,closedArchive,annualSeed,archive,version:latest.version,portfolio:current,origins:opening(current),remember:true})
 }
 }
 }
 }
 return send({mode:"open",serverTime:Date.now(),disclosures,income,book,closedArchive,annualSeed,archive,version:row.version,portfolio,origins:opening(portfolio),hasDraft:!!env.BROKER_IMPORT_DRAFT,remember:true})
 }
 if(action==="funds.open"||action==="funds.refresh"){
  try{return send({disclosures:await syncFunds(db,action==="funds.refresh")})}
  catch{return fail("权重检查暂不可用，继续使用最近可用数据。",503)}
 }
 if(action==="btc.preview"){
 if(!env.BTC_IMPORT_DRAFT)return fail("暂无 BTC 持仓记录",404)
 return send({btc:JSON.parse(env.BTC_IMPORT_DRAFT)})
 }
 if(action==="btc.highs")return send({range:await okxHighs()})
 if(action==="btc.quote"){
 const result=await okxQuote()
 return result.quote?send(result):fail(result.error,503)
 }
 if(action==="broker.preview"){
 if(!env.BROKER_IMPORT_DRAFT)return fail("当前没有可导入的券商持仓。",404)
 try{
 const draft=importBatch.safeParse(JSON.parse(env.BROKER_IMPORT_DRAFT))
 if(draft.success)return send({draft:draft.data})
 }catch{}
 return fail("持仓资料校验未通过，未修改组合。",422)
 }
 if(typeof action==="string"&&action.startsWith("market."))return handleMarket(db,info!.epoch,data,send)
 if(action==="touch")return send({ok:true})
 if(typeof action==="string"&&action.startsWith("backup.")){
 const now=await run("SELECT epoch,version,payload FROM vault WHERE id=1 AND epoch=?",info.epoch).first<Rec>()
 if(!now)return fail("请刷新并重试。",409)
 return handleBackup(db,now,data,send)
 }
 if(action==="save"){
 const parsed=schema.safeParse(data.portfolio)
 if(!parsed.success||typeof data.version!=="number")return fail("数据格式有误，请检查代码、价格与日期")
 const payload=JSON.stringify(parsed.data)
 if(bytes(payload).length>liveLimit)return fail("数据超过存储上限，请精简后重试")
 const row=await run("SELECT epoch,version,payload FROM vault WHERE id=1 AND epoch=?",info.epoch).first<Rec>()
 if(!row||row.version!==data.version)return fail("另一窗口已修改组合，请刷新后重试",409)
 try{
 const write=await prepareWrite(db,row,parsed.data,data.importing===true?"import":data.edited===true?"before":"auto")
 if(!await commit(db,write))return fail("另一窗口已修改组合，请刷新后重试",409)
 }catch{return fail("未能安全备份并保存，请检查备份状态后重试。",503)}
 return send({version:data.version+1})
 }
 return fail("无效操作",403)
}
export async function GET(req:Request){try{return await api(req)}catch{return fail("私人存储连接失败，请稍后刷新",503)}}
export const POST=GET
