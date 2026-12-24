import {marketPlan,marked,withBenchmark,symbols,type Data,type SymbolETF,type Pos} from "./model"
import {stockTape,type HighTape} from "./price-highs"
const eastern=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"})
const local=(ms:number)=>Object.fromEntries(eastern.formatToParts(ms).map(p=>[p.type,p.value]))
const ymd=(p:Record<string,string>)=>p.year+"-"+p.month+"-"+p.day
const shift=(day:string,n:number)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10)
export function latestAllowed(now:number){
 const p=local(now)
 let day=ymd(p)
 if(+p.hour*60 + +p.minute<20*60+15)day=shift(day,-1)
 const dow=new Date(day).getUTCDay()
 return dow===0?shift(day,-2):dow===6?shift(day,-1):day
}
export class Problem extends Error{}
export class KeyRejected extends Problem{}
type Bar={c:number;h?:number;t:number;T?:string}
type History={highs:Map<string,number>;closes:Map<string,number>;day:string;close:number;peak:number;peakDay:string;kind:"high"|"close"}
// Common US trading days only. No user data in this series.
export type EtfCloses=Record<string,[number,number]>
export type Cache={highs?:Record<string,HighTape>;closes?:EtfCloses;date:string;checked:number;prices:Record<string,number>;missing:string[]}

export const eligible=(p:Pos)=>p.kind==="个股"||p.kind==="指数基金"
const stocks=(d:Data)=>[...new Set(d.positions.filter(eligible).map(p=>p.ticker))]
const valid=(v:number)=>Number.isFinite(v)&&v>0&&v<=1e12
// https://massive.com/docs/rest/stocks/aggregates/custom-bars
// From the 2026-12-07 session, the daily range timestamp is the start of
// overnight trading (21:00 New York on the preceding calendar day).
// Grouped daily quotes are stamped at the end, on the trading day itself.
export function tradeDate(t:number,source:"range"|"grouped"){
 if(!Number.isSafeInteger(t)||t<=0||t>=9e12)return ""
 const p=local(t),day=ymd(p)
 return source==="range"&&day>="2026-12-06"&&+p.hour>=21?shift(day,1):day
}
async function bars(key:string,path:string,symbol?:string,timeout=8500):Promise<Bar[]>{
 const ctl=new AbortController()
 const timer=setTimeout(()=>ctl.abort(),timeout)
 try{
 // The deployed Worker rejects redirect:"error" before making a request.
 // Never follow a redirect with a bearer token, even on the same host.
 const r=await fetch("https://api.massive.com/v2/aggs/"+path,{
  headers:{Authorization:"Bearer "+key,Accept:"application/json"},credentials:"omit",referrerPolicy:"no-referrer",redirect:"manual",signal:ctl.signal
 })
 if(r.type==="opaqueredirect"||r.status>=300&&r.status<400)throw new Problem("Massive 返回重定向，已停止请求以保护密钥。")
 if(r.status===401)throw new KeyRejected("VOO 密钥验证失败，请核对 Massive API Key。")
 if(r.status===403)throw new Problem("Massive 未授权这次请求。请核对美股套餐和密钥，或稍后再试。")
 if(r.status===429)throw new Problem("Massive 请求次数已达上限，请稍后再刷新。")
 if(!r.ok)throw new Problem("Massive 返回 HTTP "+r.status+"，请稍后再试。")
 const body=await r.json() as {status?:string;adjusted?:boolean;ticker?:string;results?:Bar[]}
 if(body?.status!=="OK"||body.adjusted===false||symbol&&body.ticker!==symbol||!Array.isArray(body.results)||!body.results.length)throw new Problem("未取得有效的美股收盘数据，请稍后再试。")
 return body.results
 }catch(e){
 if(e instanceof Problem)throw e
 throw new Problem(ctl.signal.aborted?"请求超时（8.5 秒）。":e instanceof SyntaxError?"响应不是有效的 JSON。":typeof window==="undefined"?"服务器未能完成与 Massive 的网络请求。":"浏览器未能读取 Massive 响应，可能是网络或跨域限制。")
 }finally{clearTimeout(timer)}
}
async function history(symbol:string,key:string,to:string,timeout=8500):Promise<History>{
 const from=shift(to,-719)
 const list=await bars(key,"ticker/"+symbol+"/range/1/day/"+from+"/"+to+"?adjusted=true&sort=asc&limit=5000",symbol,timeout)
 const closes=new Map<string,number>(),highs=new Map<string,number>()
 let day="",close=0,peak=0,peakDay="",kind:History["kind"]="close"
 for(const b of list){
 const date=tradeDate(b.t,"range")
 if(!date||date<from||date>to||!valid(b.c))continue
 closes.set(date,b.c)
 if(b.h&&valid(b.h)&&b.h>=b.c)highs.set(date,b.h)
 if(date>day){day=date;close=b.c}
 const max=b.h&&valid(b.h)&&b.h>=b.c?b.h:b.c
 if(max>peak){peak=max;peakDay=date;kind=max===b.h?"high":"close"}
 }
 if(!day||day<shift(to,-7))throw new Problem(symbol+" 的近期收盘数据不完整，请稍后再试。")
 return {day,close,peak,peakDay,kind,closes,highs}
}
export async function getDaily(key:string,portfolio:Data,through:string,last?:Cache){
 const explain=(e:unknown)=>e instanceof Problem?e.message:"未能读取行情。"
 let VOO:History
 try{VOO=await history("VOO",key,through)}
 catch(e){if(e instanceof KeyRejected)throw e;throw new Problem("VOO 验证失败："+explain(e))}
 const date=VOO.day
 if(last&&date<last.date)throw new Problem("行情截至 "+date+"，早于上次同步的 "+last.date+"。")
 const newer=portfolio.positions.find(p=>eligible(p)&&p.referenceDate&&p.referenceDate>date)
 if(newer)throw new Problem("行情截至 "+date+"，早于 "+newer.ticker+" 的参考日期 "+newer.referenceDate+"。")
 const series:Partial<Record<SymbolETF,History>>={VOO}
 const prices:Record<string,number>={VOO:VOO.close}
 const warnings:string[]=[]
 const todaysHigh=new Map<string,number>()
 const extras=stocks(portfolio).filter(s=>s!=="VOO"&&s!=="QQQM")
 try{
 const q=await history("QQQM",key,through)
 if(q.day!==date)throw new Problem("交易日与 VOO 不一致。")
 series.QQQM=q
 prices.QQQM=q.close
 }catch(e){warnings.push("QQQM："+explain(e))}
 if(extras.length){
 try{
 const daily=await bars(key,"grouped/locale/us/market/stocks/"+date+"?adjusted=true&include_otc=false")
 const wanted=new Set(extras.flatMap(s=>[s,s.replace("-",".")]))
 const quotes=new Map<string,number>()
 for(const bar of daily){
 if(bar.T&&wanted.has(bar.T)&&valid(bar.c)&&tradeDate(bar.t,"grouped")===date){
  quotes.set(bar.T,bar.c)
  if(bar.h&&valid(bar.h)&&bar.h>=bar.c)todaysHigh.set(bar.T,bar.h)
 }
 }
 for(const s of extras){
 const c=quotes.get(s)??quotes.get(s.replace("-","."))
 if(c)prices[s]=c
 }
 }
 catch(e){warnings.push("其他美股及 ETF："+explain(e))}
 }
 const missing=["QQQM",...extras].filter(s=>!prices[s])
 const highs:Record<string,HighTape>={}
 const days=Array.from(VOO.closes.keys()).sort()
 for(const s of symbols){
  const h=series[s]
  if(h)highs[s]=stockTape(s,date,h.close,days,h.highs,last?.highs?.[s],true)
 }
 for(const s of extras){
  const high=todaysHigh.get(s)??todaysHigh.get(s.replace("-","."))
  const old=last?.highs?.[s]
  if(!prices[s]){if(old)highs[s]=old;continue}
  highs[s]=stockTape(s,date,prices[s],days,high?new Map([[date,high]]):new Map(),old)
 }
 // Use existing bars first. On gaps or expiry of a 52-week record only,
 // share the two remaining Basic requests. Never delay/replace a valid close
 // on a failed supplement. No amounts, accounts or transaction dates in URLs.
 if(!missing.length&&days.length>=235&&VOO.highs.size>=235){
  // A missed visit can leave the same one or two missing sessions on
  // every position. Fill each session once for the whole market.
  const gaps=new Map<string,string[]>()
  for(const s of extras){
   const t=highs[s]
   if(!t?.verified||!t.through||t.through===date||t.checked===date)continue
   const idx=days.indexOf(t.through)
   if(idx<0||days.length-2-idx<1||days.length-2-idx>2)continue
   const d=days.slice(idx+1,-1)
   gaps.set(s,d)
  }
  const catchUp=gaps.size>2?[...new Set([...gaps.values()].flat())]:[]
  const repairs=new Map<string,Map<string,number>>()
  const need=extras.filter(s=>{
   if(catchUp.length&&gaps.has(s))return false
   const tape=highs[s]
   return tape&&tape.checked!==date&&(!tape.year||(!tape.all&&tape.verified))&&/^[A-Z][A-Z0-9.-]{0,14}$/.test(s)
  }).sort((a,b)=>(highs[a].checked??"").localeCompare(highs[b].checked??""))
  await Promise.all([...catchUp.map(async day=>{
   try{
    const daily=await bars(key,"grouped/locale/us/market/stocks/"+day+"?adjusted=true&include_otc=false",undefined,3850)
    const quotes=new Map<string,number>()
    const wanted=new Set([...gaps.keys()].flatMap(s=>[s,s.replace("-",".")]))
    for(const bar of daily)if(bar.T&&wanted.has(bar.T)&&bar.h&&valid(bar.h)&&valid(bar.c)&&bar.h>=bar.c&&tradeDate(bar.t,"grouped")===day)quotes.set(bar.T,bar.h)
    repairs.set(day,quotes)
   }catch{ /* Missing days must not be inferred from closing prices. */ }
  }),...need.slice(0,2-catchUp.length).map(async s=>{
   highs[s].checked=date
   try{
    const h=await history(s.replace("-","."),key,through,3850)
    if(h.day!==date||!h.highs.has(date)||Math.abs(h.close-prices[s])>.01)return
    highs[s]=stockTape(s,date,h.close,days,h.highs,last?.highs?.[s],true)
   }catch{ /* The last confirmed high remains separate from incomplete history. */ }
  })])
  if(catchUp.length)for(const [s,gap] of gaps){
   let old=last?.highs?.[s]
   for(const day of gap){
    const bars=repairs.get(day),high=bars?.get(s)??bars?.get(s.replace("-","."))
    if(!high)break
    old=stockTape(s,day,high,days.slice(0,days.indexOf(day)+1),new Map([[day,high]]),old)
   }
   const high=todaysHigh.get(s)??todaysHigh.get(s.replace("-","."))
   if(high)highs[s]=stockTape(s,date,prices[s],days,new Map([[date,high]]),old)
  }
 }
 const cache:Cache={date,checked:Date.now(),prices,missing,highs}
 // The daily requests already contain both histories. Reuse their paired
 // closes for dated trades, without requesting a single private symbol/date.
 if(series.QQQM){
  const closes:EtfCloses={}
  for(const [day,voo] of VOO.closes){
   const qqqm=series.QQQM.closes.get(day)
   if(qqqm&&day<=date)closes[day]=[voo,qqqm]
  }
  cache.closes=closes
 }
 const next:Data={...portfolio,plans:{...portfolio.plans},positions:portfolio.positions.map(p=>
   eligible(p)&&prices[p.ticker]?{...p,price:prices[p.ticker],referenceDate:undefined}:p)}
 for(const s of symbols){
 const old=portfolio.plans[s],h=series[s]
 if(!h)continue
 const plan=marketPlan(s,old,h.close,h.peak)
 if(h.peak>=old.high){plan.peakDate=h.peakDay;plan.peakSource=h.kind}
 next.plans[s]=plan
 }
 const hasPrices=next.positions.some(p=>eligible(p)&&!!prices[p.ticker])
 const changed=next.positions.some((p,i)=>p.price!==portfolio.positions[i].price)
 const shouldMark=hasPrices&&!missing.length&&(changed||last?.date!==date||!!last?.missing.length)
 if(!shouldMark)return {warnings,cache,next}
 const prior=withBenchmark(portfolio,last)
 return {warnings,cache,next:marked({...next,snapshots:prior.snapshots},cache)}
}


export async function directDaily(key:string,data:Data){
 const result=await getDaily(key,data,latestAllowed(Date.now()))
 const {date,prices}=result.cache
 result.next.positions=result.next.positions.map(p=>eligible(p)&&prices[p.ticker]?{...p,referenceDate:date}:p)
 return result
}
