import {marketPlan,marked,withBenchmark,symbols,shareClass,type Data,type SymbolETF,type Pos} from "./model"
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
export type Cache={reinvestment?:import("./benchmark").Reinvestment;distributionCheck?:number;highs?:Record<string,HighTape>;closes?:EtfCloses;date:string;checked:number;prices:Record<string,number>;missing:string[]}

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
// Only the two public benchmark symbols are sent. No portfolio dates, holdings
// or API keys enter URLs. An incomplete response cannot imply zero distributions.
type Distribution={id?:string;ticker:string;currency:string;ex_dividend_date:string;split_adjusted_cash_amount?:number;cash_amount:number}
async function distributions(key:string,ticker:SymbolETF,from:string,through:string){
 const search=new URLSearchParams({ticker,"ex_dividend_date.gte":from,"ex_dividend_date.lte":through,sort:"ex_dividend_date.asc",limit:"100"})
 const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),4800)
 try{
  const response=await fetch("https://api.massive.com/stocks/v1/dividends?"+search,{
   headers:{Authorization:"Bearer "+key,Accept:"application/json"},credentials:"omit",
   redirect:"manual",referrerPolicy:"no-referrer",signal:ctrl.signal})
  if(!response.ok)throw Error("Dividend feed unavailable")
  const body=await response.json() as {status?:string;results?:Distribution[];next_url?:string}
  if(body.next_url||body.status&&body.status!=="OK"||!Array.isArray(body.results)||!body.results.length)
   throw Error("Incomplete distribution history")
  return body.results
 }finally{clearTimeout(timer)}
}

export function reinvestmentTape(closes:EtfCloses,through:string,records:Distribution[][]){
 const dates=Object.keys(closes).filter(d=>d<=through).sort()
 const from=dates[0]
 if(!from||!closes[through]||records.length!==2)throw Error("Incomplete quotes")
 const days=new Map<string,number[]>()
 for(const [i,symbol] of ["VOO","QQQM"].entries()){
  const seen=new Set<string>()
  let last=from
  for(const entry of records[i]){
   const day=entry.ex_dividend_date
   const amount=entry.split_adjusted_cash_amount??entry.cash_amount
   if(entry.ticker!==symbol||entry.currency!=="USD"||!valid(amount)||day<from||day>through||
      !closes[day]||!valid(closes[day][i]))throw Error("Unpaired dividend")
   if(entry.id&&seen.has(entry.id))throw Error("Duplicate dividend")
   if(entry.id)seen.add(entry.id)
   if(Date.parse(day)-Date.parse(last)>130*86400000)throw Error("Incomplete quarter")
   last=day
   const pair=days.get(day)??[0,0]
   pair[i]+=amount
   days.set(day,pair)
  }
  if(!records[i].length||Date.parse(through)-Date.parse(last)>130*86400000)throw Error("Missing distribution history")
 }
 const events=Array.from(days,([day,[a,b]])=>({day,voo:1+a/closes[day][0],qqqm:1+b/closes[day][1]}))
 return {from,through,events:events.sort((a,b)=>a.day.localeCompare(b.day))}
}
export async function addDistributions(key:string,cache:Cache){
 const closes=cache.closes,date=cache.date
 if(!closes||!closes[date]||cache.reinvestment?.through===date)return cache
 const from=Object.keys(closes).sort()[0]
 if(!from||Date.parse(date)-Date.parse(from)<120*86400000)return cache
 const out={...cache,distributionCheck:Date.now()}
 try{
  const rows=await Promise.all(symbols.map(ticker=>distributions(key,ticker,from,date)))
  out.reinvestment=reinvestmentTape(closes,date,rows)
 }catch{ /* Preserve previously verified coverage and raw prices on a feed failure. */ }
 return out
}
// 2026-12-31 16:00 America/New_York. Only the requested year is enabled.
// A year-end valuation is a separate read model, not a trade or an overwrite
// of the portfolio, ETF benchmark or the user's monthly history.
export const closingTime=Date.parse("2026-12-31T21:00:00Z")
const finalDay="2026-12-31"
export function closingBasis(d:Data,now:number){
 if(now<closingTime||d.closing2026||!d.positions.length||d.journal?.some(t=>t.date>finalDay))return
 const last=d.snapshots.findLast(s=>s.date<=finalDay)
 const lots=last?.lots
 const assets=d.positions.filter(p=>p.kind!=="现金")
 if(!last||last.needsValue||!assets.length)return
 if(d.asOf>finalDay){
  if(!lots||lots.filter(l=>l[1]).length!==assets.length)return
  const remainder=lots.slice()
  for(const p of assets){
   const index=remainder.findIndex(([a,s,u])=>a===p.account&&shareClass(s)===shareClass(p.ticker)&&Math.abs(u-p.units)<1e-10)
   if(index<0)return
   remainder.splice(index,1)
  }
 }
 return {last,assets}
}
export function closingMark(d:Data,prices:Record<string,number>,day:string,now:number):Data["closing2026"]{
 if(day!==finalDay||!valid(prices.VOO)||!valid(prices.QQQM))return
 const basis=closingBasis(d,now)
 if(!basis)return
 const {last,assets}=basis
 const positions:Pos[]=[]
 const pendingBTC=[]
 for(const p of assets){
  let price=prices[p.ticker]
  if(p.kind==="数字资产"){
   if(p.ticker!=="BTC")return
   const stored=last.date===finalDay&&last.lots?.find(([a,s,u])=>a===p.account&&s===p.ticker&&u===p.units)
   if(!stored){
    const {id,name,account,units,cost}=p
    pendingBTC.push({id,name,account,units,cost})
    continue
   }
   price=stored[3]
  }
  if(!valid(price))return
  positions.push({...p,referenceDate:finalDay,price,quoteTime:undefined})
 }
 return {positions,voo:prices.VOO,qqqm:prices.QQQM,missingCrypto:!!pendingBTC.length,pendingBTC:pendingBTC.length?pendingBTC:undefined}
}

// 1D spot bars are UTC+8; "after" means strictly before the supplied timestamp.
// Use the confirmed close only. No lot size, account data or credentials leave the site.
async function btcYearClose(){
 const start=Date.parse("2026-12-31T00:00:00+08:00")
 const finish=start+86400000
 if(Date.now()<finish)return
 const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),3500)
 try{
  const response=await fetch("https://www.okx.com/api/v5/market/history-candles?instId=BTC-USDT&bar=1D&after="+finish+"&limit=3",{
   signal:ctrl.signal,credentials:"omit",referrerPolicy:"no-referrer",redirect:"manual"})
  if(!response.ok)return
  const result=await response.json() as {code:string;data?:unknown[][]}
  if(result?.code!=="0"||!Array.isArray(result.data))return
  const row=result.data.find(r=>Array.isArray(r)&&Number(r[0])===start&&r[8]==="1")
  if(!row)return
  const value=Number(row[4])
  if(value>0&&value<=1e12&&Number(row[3])>0&&Number(row[3])<=value&&value<=Number(row[2]))return value
 }catch{ /* Missing history cannot overwrite today's quote or block equities. */ }
 finally{clearTimeout(timer)}
}
// A later visit can complete a missing year-end BTC mark using only the
// original lot metadata, even after subsequent purchases or sales.
export async function completeClosingBTC(mark:NonNullable<Data["closing2026"]>){
 if(mark.btcDaily||(!mark.pendingBTC?.length&&!mark.positions.some(p=>p.ticker==="BTC")))return mark
 const price=await btcYearClose()
 if(!price)return mark
 const positions:Pos[]=mark.positions.map(p=>p.ticker==="BTC"&&p.kind==="数字资产"?{...p,price}:p)
 for(const lot of mark.pendingBTC??[])positions.push({...lot,kind:"数字资产",ticker:"BTC",referenceDate:finalDay,price})
 return {...mark,positions,missingCrypto:false,btcDaily:true,pendingBTC:undefined}
}
export async function getDaily(key:string,portfolio:Data,through:string,last?:Cache,includeDistributions=false){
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
 let highRequests=0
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
 // If the first visit follows another session, use a dated market-wide close
 // and the paired ETF histories. Never substitute current prices.
 let closing=portfolio.closing2026
 const closeVOO=VOO.closes.get(finalDay),closeQQQM=series.QQQM?.closes.get(finalDay)
 if(!closing&&date===finalDay&&!missing.length)closing=closingMark(portfolio,prices,date,Date.now())
 if(!closing&&date>finalDay&&closeVOO&&closeQQQM&&closingBasis(portfolio,Date.now())){
  try{
   const locked:Record<string,number>={VOO:closeVOO,QQQM:closeQQQM}
   if(extras.length){
    highRequests++
    const barsAtClose=await bars(key,"grouped/locale/us/market/stocks/"+finalDay+"?adjusted=true&include_otc=false",undefined,4300)
    const values=new Map(barsAtClose.filter(b=>b.T&&tradeDate(b.t,"grouped")===finalDay&&valid(b.c)).map(b=>[b.T,b.c]))
    for(const symbol of extras){
     const value=values.get(symbol)??values.get(symbol.replace("-","."))
     if(value)locked[symbol]=value
    }
   }
   closing=closingMark(portfolio,locked,finalDay,Date.now())
  }catch{ /* Never block the normal daily update for missing year-end data. */ }
 }
 // Use existing bars first. On gaps or expiry of a 52-week record only,
 // share the two remaining Basic requests. Never delay/replace a valid close
 // on a failed supplement. No amounts, accounts or transaction dates in URLs.
 if(!highRequests&&!missing.length&&days.length>=235&&VOO.highs.size>=235){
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
  highRequests=catchUp.length+Math.min(need.length,2-catchUp.length)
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
 let cache:Cache={date,checked:Date.now(),prices,missing,highs}
 if(last?.reinvestment)cache.reinvestment=last.reinvestment
 if(last?.distributionCheck&&last.date===date)cache.distributionCheck=last.distributionCheck
 // The daily requests already contain both histories. Reuse their paired
 // closes for dated trades, without requesting a single private symbol/date.
 if(series.QQQM){
  const closes:EtfCloses={}
  for(const [day,voo] of VOO.closes){
   const qqqm=series.QQQM.closes.get(day)
   if(qqqm&&day<=date)closes[day]=[voo,qqqm]
  }
  cache.closes=closes
  // At most five Basic requests per refresh, including high-price repairs.
  if(includeDistributions&&!highRequests&&!missing.length)cache=await addDistributions(key,cache)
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
 if(closing&&(!portfolio.closing2026||closing.missingCrypto))next.closing2026=await completeClosingBTC(closing)
 const hasPrices=next.positions.some(p=>eligible(p)&&!!prices[p.ticker])
 const changed=next.positions.some((p,i)=>p.price!==portfolio.positions[i].price)
 const shouldMark=hasPrices&&!missing.length&&(changed||last?.date!==date||!!last?.missing.length)
 if(!shouldMark)return {warnings,cache,next}
 const prior=withBenchmark(portfolio,last)
 return {warnings,cache,next:marked({...next,snapshots:prior.snapshots},cache)}
}


export async function directDaily(key:string,data:Data){
 const result=await getDaily(key,data,latestAllowed(Date.now()),undefined,true)
 const {date,prices}=result.cache
 result.next.positions=result.next.positions.map(p=>eligible(p)&&prices[p.ticker]?{...p,referenceDate:date}:p)
 return result
}
