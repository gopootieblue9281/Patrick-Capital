import {funds,initialFunds,issuerUrls,mirrorUrls,type Fund,type Disclosure,type FundState,type FileSource} from "../../funds"
import {today} from "../../model"

const endpoints={
 VOO:"https://investor.vanguard.com/vmf/api/VOO/portfolio-holding/stock?start=1&count=1000",
 QQQM:"https://dng-api.invesco.com/cache/v1/accounts/en_US/shareclasses/QQQM/holdings/fund?idType=ticker&interval=daily&productType=ETF",
 SMH:issuerUrls.SMH
}
const minCount={VOO:490,QQQM:96,SMH:23}
const maxCount={VOO:540,QQQM:115,SMH:33}
const nonEquity=/^(?:USD|USDPDV|AGPXX|CASH|USDCASH|USDL|USDFWD|NQ[HMUZ]\d+|ES[HMUZ]\d+)$/
const symbol=(cell:string)=>cell.trim().toUpperCase().replace(/^(BRK|BF)[ .\/-]+([AB])$/,"$1.$2")
const weight=(x:unknown)=>Number(String(x??"").trim().replace(/%$/,""))
type Row={ticker:string;weight:number}
function asOf(value:unknown){
 const d=String(value??"").trim().replace(/^(\d\d?)\/(\d\d?)\/(\d{4})$/,(_,m,d,y)=>y+"-"+m.padStart(2,"0")+"-"+d.padStart(2,"0"))
 if(!/^(?:\d{4}-\d{2}-\d{2}(?:T.*)?|[A-Za-z]{3,9} \d{1,2}, \d{4})$/.test(d))return ""
 // A disclosure date is a calendar day in the issuer's report. Do not
 // convert an English month name via local midnight into the previous UTC day.
 const named=d.match(/^([a-z]+) (\d{1,2}), (\d{4})$/i)
 const month=named?"jan feb mar apr may jun jul aug sep oct nov dec".split(" ").indexOf(named[1].slice(0,3).toLowerCase())+1:0
 const day=named?named[3]+"-"+String(month).padStart(2,"0")+"-"+named[2].padStart(2,"0"):d.slice(0,10)
 const time=Date.parse(day+"T00:00:00Z")
 return Number.isFinite(time)&&new Date(time).toISOString().slice(0,10)===day?day:""
}
function validate(s:Fund,date:string,components:Row[],source:FileSource):Disclosure{
 if(!date||asOf(date)!==date||date>today()||components.length<minCount[s]||components.length>maxCount[s])throw Error("Invalid holdings report")
 const symbols=new Set<string>()
 let total=0
 for(const p of components){
  if(!/^[A-Z][A-Z0-9.-]{0,12}$/.test(p.ticker)||nonEquity.test(p.ticker)||symbols.has(p.ticker)||!Number.isFinite(p.weight)||p.weight<=0||p.weight>40)throw Error("Invalid holding")
  symbols.add(p.ticker)
  total+=p.weight
 }
 // A partial table, a different fund or weights supplied as fractions
 // should never replace a verified file. Do not inflate reported weights.
 if(total<96||total>100.00000001)throw Error("Incomplete weights")
 return {date,components,source}
}

type Obj=Record<string,unknown>
function records(x:unknown):x is Obj{
 return !!x&&typeof x==="object"&&!Array.isArray(x)
}
function jsonRows(s:Fund,value:unknown):Disclosure{
 const candidates:{day:string;rows:Obj[]}[]=[]
 function walk(x:unknown,day:string,depth:number){
  if(depth>5||!records(x))return
  const date=asOf(x.asOfDate??x.effectiveDate??x.asOf??x.portfolioDate??x.holdingsAsOfDate??x.holdingDate??x.fundAsOfDate??x.date)||day
  for(const v of Object.values(x)){
   if(Array.isArray(v)){
    if(v.length>=minCount[s]&&v.every(records))candidates.push({day:date,rows:v})
    else if(v.length<=10)for(const item of v)walk(item,date,depth+1)
   }else if(records(v))walk(v,date,depth+1)
  }
 }
 walk(value,"",0)
 for(const raw of candidates){
  const rows:Row[]=[]
  for(const r of raw.rows){
   const ticker=symbol(String(r.ticker??r.tickerSymbol??r.securityTicker??r.holdingTicker??r.symbol??""))
   const type=String(r.securityTypeName??r.assetType??"")
   if(!ticker||nonEquity.test(ticker)||/cash|derivative|currency|money market|future|collateral|swap|short.term|option/i.test(type))continue
   const percent=weight(r.percentageOfTotalNetAssets??r.percentOfFund??r.percentOfNetAssets??r.percentageOfNetAssets??r.holdingPercent??r.holdingPercentage??r.percentWeight??r.weight??r.percent??r.percentage??r.percentOfPortfolio??r.portfolioWeight)
   if(percent===0)continue
   rows.push({ticker,weight:percent})
  }
  const d=raw.day||asOf(raw.rows[0].asOfDate??raw.rows[0].effectiveDate)
  if(rows.length>=minCount[s])return validate(s,d,rows,"issuer")
 }
 throw Error("No dated equity report")
}
function plain(html:string){
 return html.replace(/<[^>]+>/g," ").replace(/&nbsp;|&#160;|&#xA0;/gi," ").replace(/\s+/g," ").trim()
}
function tableRows(s:Fund,html:string,source:FileSource){
 const table=html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi," ")
 const issuer=source==="issuer"
 const dateText=plain(table).match(issuer?/Daily Holdings\s*(?:\(%\))?\s*as of\s*(\d{1,2}\/\d{1,2}\/\d{4}|[a-z]+ \d{1,2}, \d{4})/i:/ETF holdings as of\s*([a-z]+ \d{1,2}, \d{4})/i)
 if(!dateText)throw Error("Missing report date")
 const day=asOf(dateText[1])
 for(const t of table.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)){
  const header=plain(t[1].slice(0,6000))
  if(!/ticker/i.test(header)||!(issuer?/net assets/i:/weight/i).test(header))continue
  const rows:Row[]=[]
  for(const tr of t[1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)){
   const cells=Array.from(tr[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi),m=>plain(m[1]))
   if(cells.length<3)continue
   const ticker=symbol(cells[issuer?0:2])
   if(!ticker||nonEquity.test(ticker)||ticker.startsWith("-")||/cash|collateral|future|money market|government &amp; agency/i.test(cells[1]))continue
   if(!issuer&&!/^[A-Z]{2}[A-Z0-9]{10}$/.test(cells[3]??""))continue
   const percent=weight(cells[issuer?2:0])
   if(percent===0)continue
   rows.push({ticker,weight:percent})
  }
  if(rows.length>=minCount[s])return validate(s,day,rows,source)
 }
 throw Error("Incomplete equity table")
}
export function readDisclosure(s:Fund,raw:string,source:FileSource){
 return source==="issuer"&&s!=="SMH"?jsonRows(s,JSON.parse(raw)):tableRows(s,raw,source)
}
async function download(s:Fund,source:FileSource){
 const url=source==="mirror"?mirrorUrls[s]:endpoints[s]
 const controller=new AbortController()
 const timer=setTimeout(()=>controller.abort(),6500)
 try{
  // All requests are for a fixed set of public funds. Never forward a user's
  // account, holdings, cookies or Massive key to an issuer.
  const response=await fetch(url,{redirect:"manual",signal:controller.signal,headers:{Accept:source==="issuer"&&s!=="SMH"?"application/json":"text/html"}})
  if(!response.ok||Number(response.headers.get("content-length"))>3500000)throw Error("Holdings unavailable")
  const raw=await response.text()
  if(raw.length>3500000)throw Error("Oversize report")
  return readDisclosure(s,raw,source)
 }finally{clearTimeout(timer)}
}
function newer(current:Disclosure,next:Disclosure){
 return next.date>current.date||next.date===current.date&&(next.source==="issuer"||current.source!=="issuer")?next:current
}
export async function cachedFunds(db:D1Database):Promise<FundState>{
 const saved=await db.prepare("SELECT checked,payload FROM fund_disclosures WHERE id=?").bind(1).first<{checked:number;payload:string}>()
 if(!saved)return initialFunds
 try{
  const old=JSON.parse(saved.payload) as FundState
  const files={...initialFunds.files}
  for(const s of funds){
   const f=old.files[s]
   if(f.source!=="issuer"&&f.source!=="mirror")throw Error("Unknown weight source")
   files[s]=newer(files[s],validate(s,f.date,f.components,f.source))
  }
  return {files,checked:saved.checked,unavailable:funds.filter(s=>old.unavailable.includes(s))}
 }catch{return initialFunds}
}
// This request runs inside the existing signed-in session on open / refresh.
// The public cache has its own lease and never writes vault payload or version.
export async function syncFunds(db:D1Database,force:boolean){
 const cached=await cachedFunds(db)
 const now=Date.now(),age=now-cached.checked
 if(!force&&age<(cached.unavailable.length?15:360)*60000)return cached
 const lock=await db.prepare("INSERT INTO attempts(slot,until,n) VALUES(?,?,1) ON CONFLICT(slot) DO UPDATE SET until=excluded.until WHERE attempts.until<=?").bind("disclosures",now+75000,now).run()
 if(!lock.meta.changes)return {...cached,cooldown:true}
 const files={...cached.files}
 const results=await Promise.all(funds.map(async s=>{
  for(const source of ["issuer","mirror"] as const){
   try{
    const file=await download(s,source)
    if(file.date<files[s].date)continue
    files[s]=newer(files[s],file)
    return true
   }catch{ /* retain last validated fund if neither source is available */ }
  }
  return false
 }))
 const state:FundState={checked:now,files,unavailable:funds.filter((_,i)=>!results[i])}
 const write=await db.prepare("INSERT INTO fund_disclosures(id,checked,payload) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET checked=excluded.checked,payload=excluded.payload WHERE fund_disclosures.checked<excluded.checked").bind(1,now,JSON.stringify(state)).run()
 return write.meta.changes?state:cachedFunds(db)
}
