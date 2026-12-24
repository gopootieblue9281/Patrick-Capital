import {type Peak,type RangeHighs,dateShift,greater} from "./price-highs"
// The browser fallback must not reuse the private vault request helper.
export async function okxQuote(direct=false){
 const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),direct?10000:4500)
 try{
 const r=await fetch("https://www.okx.com/api/v5/market/ticker?instId=BTC-USDT",{
  redirect:direct?"error":"manual",signal:abort.signal,
  ...(direct?{credentials:"omit",referrerPolicy:"no-referrer",cache:"no-store"} as const:{})
 })
 if(!r.ok)return {error:r.status===429?"OKX 请求过于频繁":"OKX 返回 HTTP "+r.status}
 const json=await r.json() as {code:string;data?:{instId:string;last:string;ts:string}[]}
 const tick=json?.data?.[0],price=Number(tick?.last),ts=Number(tick?.ts)
 if(json?.code!=="0"||tick?.instId!=="BTC-USDT"||typeof tick.last!=="string"||!(price>0&&price<1e12)||!Number.isSafeInteger(ts))return {error:"OKX 报价格式异常"}
 if(Math.abs(Date.now()-ts)>180000)return {error:ts>Date.now()?"OKX 时间异常":"OKX 报价已过期"}
 return {quote:{price,ts}}
 }catch(e){
 return {error:abort.signal.aborted?"OKX 请求超时":e instanceof SyntaxError?"OKX 响应格式异常":"无法连接 OKX"}
 }finally{clearTimeout(timer)}
}

type Candle=unknown[]
const iso=(ms:number)=>new Date(ms).toISOString().slice(0,10)
export function candleHighs(rows:Candle[],day:string,monthly:boolean){
 const high=new Map<string,number>()
 for(const row of rows){
  if(!Array.isArray(row)||row.length<9)continue
  const ts=Number(row[0]),price=Number(row[2]),close=Number(row[4])
  if(!Number.isSafeInteger(ts)||ts<=0||ts>9e12||ts%86400000||!(price>0&&price<=1e12&&close>0&&price>=close))continue
  const d=iso(ts)
  if(d>day||monthly&&!d.endsWith("-01"))continue
  const active=monthly?d.slice(0,7)===day.slice(0,7):d===day
  if(row[8]!=="1"&&!(active&&row[8]==="0"))continue
  high.set(d,Math.max(price,high.get(d)??0))
 }
 return high
}
export function btcRanges(day:string,days:Map<string,number>,months:Map<string,number>,listed:number):RangeHighs{
 let year:Peak|undefined,all:Peak|undefined
 for(let i=0;i<364;i++){
  const d=dateShift(day,-i),price=days.get(d)
  if(!price){year=undefined;break}
  year=greater(year,{day:d,price})
 }
 // UTC monthly highs cover the spot pair from its listing. A missing
 // month, including the latest unfinished candle, invalidates the record.
 if(Number.isSafeInteger(listed)&&listed>=Date.UTC(2009,0,1)&&listed<=Date.parse(day)){
  const d=new Date(listed)
  const first=Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),1)
  const cursor=new Date(day.slice(0,7)+"-01T00:00:00Z")
  while(cursor.getTime()>=first){
   const month=iso(cursor.getTime()),price=months.get(month)
   if(!price){all=undefined;break}
   all=greater(all,{day:month.slice(0,7),price})
   cursor.setUTCMonth(cursor.getUTCMonth()-1)
  }
 }
 if(all&&year&&year.price>=all.price)all=year
 return {date:day,all,year}
}
export async function okxHighs(direct=false):Promise<RangeHighs>{
 const day=iso(Date.now()),abort=new AbortController()
 const timer=setTimeout(()=>abort.abort(),direct?8500:5500)
 async function get(path:string){
  try{
   const r=await fetch("https://www.okx.com/api/v5/"+path,{signal:abort.signal,redirect:direct?"error":"manual",
    ...(direct?{credentials:"omit",referrerPolicy:"no-referrer",cache:"no-store"} as const:{})})
   if(!r.ok)return []
   const body=await r.json() as {code:string;data:unknown[]}
   return body?.code==="0"&&Array.isArray(body.data)?body.data:[]
  }catch{return []}
 }
 try{
  const path="market/candles?instId=BTC-USDT&limit=300&bar="
  const [recent,older,monthly,instruments]=await Promise.all([
   get(path+"1Dutc"),get(path+"1Dutc&after="+Date.parse(dateShift(day,-299))),
   get(path+"1Mutc"),get("public/instruments?instType=SPOT&instId=BTC-USDT")])
  const listing=(instruments as {instId?:string;listTime?:string}[]).find(x=>x?.instId==="BTC-USDT")
  const days=candleHighs([...recent,...older] as Candle[],day,false)
  return btcRanges(day,days,candleHighs(monthly as Candle[],day,true),Number(listing?.listTime))
 }finally{clearTimeout(timer)}
}
