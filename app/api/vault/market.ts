import {prepareWrite} from "./backup"
import {liveLimit} from "../../backup"
import {env} from "cloudflare:workers"
import {schema,symbols,withLastAccounts} from "../../model"
import type {FeedState} from "../../feed-types"

import {KeyRejected,Problem,latestAllowed,eligible,getDaily,addDistributions,type Cache} from "../../massive"
type Stored={key_box:string;quotes:string;tag:string}
const utf=new TextEncoder()
const pack=(bytes:Uint8Array)=>btoa(String.fromCharCode(...bytes))
const unpack=(s:string)=>Uint8Array.from(atob(s),c=>c.charCodeAt(0))
async function keyForSite(){
 const secret=env.MASSIVE_WRAP_KEY
 if(!secret)throw new Problem("站点密钥存储尚未就绪，请稍后再试。")
 return crypto.subtle.importKey("raw",unpack(secret),"AES-GCM",false,["encrypt","decrypt"])
}
async function seal(value:string){
 const iv=crypto.getRandomValues(new Uint8Array(12))
 const bytes=await crypto.subtle.encrypt({name:"AES-GCM",iv},await keyForSite(),utf.encode(value))
 return pack(iv)+"."+pack(new Uint8Array(bytes))
}
async function unseal(box:string){
 const [iv,bytes]=box.split(".")
 const raw=await crypto.subtle.decrypt({name:"AES-GCM",iv:unpack(iv)},await keyForSite(),unpack(bytes))
 return new TextDecoder().decode(raw)
}
type Sender=(data:unknown,status?:number)=>Response
export async function handleMarket(db:D1Database,epoch:number,body:Record<string,unknown>,send:Sender){
 const run=(s:string,...args:(string|number)[])=>db.prepare(s).bind(...args)
 const action=body.action
 const fail=(error:string,status:number)=>send({error},status)
 const stored=await run("SELECT key_box,quotes,tag FROM market_feed WHERE id=1").first<Stored>()
 const cache:Cache|undefined=stored?JSON.parse(stored.quotes):undefined
 const disabled=env.MASSIVE_PRIMARY&&await run("SELECT n FROM attempts WHERE slot=?","managed-off").first()
 const managed=!!env.MASSIVE_PRIMARY&&!disabled&&(!stored||stored.key_box.startsWith("managed:"))
 const state:FeedState={connected:!!stored,managed,...cache}
 const now=Date.now()
 const session="EXISTS(SELECT 1 FROM vault WHERE id=1 AND epoch=?)"
 if(action==="market.delete"){
 if(env.MASSIVE_PRIMARY)await run("INSERT OR REPLACE INTO attempts(slot,until,n) VALUES(?,?,1)","managed-off",Number.MAX_SAFE_INTEGER).run()
 if(stored){
 const res=await run("DELETE FROM market_feed WHERE id=1 AND tag=? AND "+session,stored.tag,epoch).run()
 if(!res.meta.changes)return fail("连接已在其他页面变更，请刷新页面。",409)
 }
 return send({market:{connected:false}})
 }
 const connect=action==="market.connect",auto=action==="market.open"
 if(!(auto||connect||action==="market.refresh"))return fail("未知行情操作",400)
 if(!stored&&!connect&&!managed)return send({market:{connected:false}})
 const key=connect&&typeof body.key==="string"?body.key.trim():""
 if(connect&&!/^[\x21-\x7e]{1,512}$/.test(key))return send({market:{...state,warning:"请粘贴有效的 Massive API Key。"}})
 const row=await run("SELECT payload,version FROM vault WHERE id=1 AND epoch=?",epoch).first<{payload:string;version:number}>()
 if(!row||row.version!==body.version)return fail("组合已在其他页面变更，请刷新页面。",409)
 const portfolio=withLastAccounts(schema.parse(JSON.parse(row.payload)))
 const to=latestAllowed(now)
 let supplementOnly=false
 if(auto&&cache){
 const covered=portfolio.positions.every(p=>!eligible(p)||!p.referenceDate&&cache.prices[p.ticker]===p.price)
 const plans=symbols.every(s=>portfolio.plans[s].peakDate&&portfolio.plans[s].price===cache.prices[s])
 if(covered&&plans&&cache.closes?.[cache.date]&&(cache.date===to||now-cache.checked<15*60000&&latestAllowed(cache.checked)===to)){
   const due=cache.reinvestment?.through!==cache.date&&Object.keys(cache.closes).length>=100&&
     now-(cache.distributionCheck??0)>=15*60000&&now-cache.checked>=75000&&!cache.missing.length
   if(!due)return send({market:state})
   supplementOnly=true
 }
 }
 // Bound free-plan traffic even across overlapping tabs.
 const slot="market-feed"
 const lease=await run("INSERT INTO attempts(slot,until,n) VALUES(?,?,1) ON CONFLICT(slot) DO UPDATE SET until=excluded.until WHERE attempts.until<=?",slot,now+75000,now).run()
 if(!lease.meta.changes){
 const wait=await run("SELECT until FROM attempts WHERE slot=?",slot).first<{until:number}>()
 const seconds=Math.max(1,Math.ceil(((wait?.until||now)-now)/1000))
 return send({market:{...state,warning:"刚请求过行情，请在 "+seconds+" 秒后重试。"}})
 }
 try{
 const useManaged=managed&&!connect
 let box=connect?await seal(key):stored?.key_box||"managed:1"
 const primary=useManaged?(box==="managed:2"?env.MASSIVE_BACKUP:env.MASSIVE_PRIMARY):connect?key:await unseal(box)
 if(!primary)throw new Problem("服务器密钥配置不可用。")
 if(supplementOnly&&cache&&stored){
  const updated=await addDistributions(primary,cache)
  const write=await run("UPDATE market_feed SET quotes=?, tag=? WHERE id=1 AND tag=? AND "+session,JSON.stringify(updated),crypto.randomUUID(),stored.tag,epoch).run()
  if(!write.meta.changes)return fail("行情已在其他页面更新，请刷新。",409)
  return send({market:{...state,...updated}})
 }
 let result
 try{result=await getDaily(primary,portfolio,to,cache,true)}
 catch(e){
 if(!(e instanceof KeyRejected)||!useManaged||box!=="managed:1"||!env.MASSIVE_BACKUP||primary===env.MASSIVE_BACKUP)throw e
 result=await getDaily(env.MASSIVE_BACKUP,portfolio,to,cache,true)
 box="managed:2"
 }
 const {cache:quotes,next,warnings}=result
 const validData=schema.safeParse(next)
 if(!validData.success)throw new Problem("更新后组合超出存储范围，请检查持仓和快照。")
 const payload=JSON.stringify(validData.data)
 if(utf.encode(payload).length>liveLimit)throw new Problem("组合数据已达上限，请精简后重试。")
 const tag=crypto.randomUUID()
 // Both writes are committed in one D1 batch, conditional on a current portfolio and active session.
 const update=run("INSERT INTO market_feed(id,key_box,quotes,tag) SELECT 1,?,?,? WHERE COALESCE((SELECT tag FROM market_feed WHERE id=1),'')=? AND EXISTS(SELECT 1 FROM vault WHERE id=1 AND version=? AND epoch=?) AND "+session+" ON CONFLICT(id) DO UPDATE SET key_box=excluded.key_box,quotes=excluded.quotes,tag=excluded.tag",
  box,JSON.stringify(quotes),tag,stored?.tag||"",row.version,epoch,epoch)
 const changed=payload!==row.payload
 const writes=[update]
 if(changed){
 const write=await prepareWrite(db,{...row,epoch},validData.data,"auto",{sql:"EXISTS(SELECT 1 FROM market_feed WHERE id=1 AND tag=?)",value:tag})
 writes.push(...write.points,write.change)
 }
 const saved=await db.batch(writes)
 if(!saved[0].meta.changes)return fail("会话或组合已变更，请刷新页面后重试。",409)
 const warning=warnings.length?((connect?"密钥已加密保存。":"")+"以下行情保留原价。"+warnings.join(" ")) :undefined
 return send({market:{connected:true,managed:useManaged,...quotes,warning,keySaved:connect},...(changed?{portfolio:validData.data,version:row.version+1}:{})})
 }catch(e){
 const warning=e instanceof Problem?e.message:"无法更新行情，请稍后重试。"
 return send({market:{...state,warning:warning+(connect?"未保存新密钥。":"已保留上次价格。")}})
 }
}
