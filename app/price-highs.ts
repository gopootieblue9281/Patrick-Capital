import type {Group} from "./model"
import type {FeedState} from "./feed-types"

export type Peak={day:string;price:number}
export type RangeHighs={date:string;all?:Peak;year?:Peak;observed?:Peak}
export type HighTape=RangeHighs & {
 // A decreasing queue of unexpired highs, and a separate historical record.
 start?:string;queue?:Peak[];verified?:Peak;through?:string;checked?:string;conflict?:boolean
}
export const cutoff="2026-12-22"
// Dated public intraday records, independently reviewed 2026-12-23 Beijing
// (before the US session). Never used as quotes, valuation or strategy inputs.
// Retain source URLs so each reference can be checked in the UI.
const publicRecords:Record<string,[string,number,string]>={
 MSFT:["2026-11-04",559.15,"NASDAQ-MSFT"],
 AVGO:["2026-06-03",495,"NASDAQ-AVGO"],
 GOOGL:["2026-05-18",408.61,"NASDAQ-GOOGL"],
 NVDA:["2026-10-06",243.37,"NASDAQ-NVDA"],
 V:["2026-11-05",442.23,"NYSE-V"],
 "BRK.B":["2026-11-12",596.92,"NYSE-BRK.B"],
 VOO:["2026-10-06",718.47,"AMEX-VOO"],
 QQQM:["2026-10-06",314.12,"NASDAQ-QQQM"],
 SMH:["2026-06-22",671.83,"NASDAQ-SMH"],
 TSM:["2026-10-05",487.47,"TSM"]
}
export function reference(ticker:string){
 const r=publicRecords[ticker==="BRK-B"?"BRK.B":ticker]
 if(!Array.isArray(r))return
 const [day,price,source]=r
 return {day,price,url:source==="TSM"?"https://stockscan.io/stocks/TSM/price-history":"https://www.tradingview.com/symbols/"+source+"/",label:source==="TSM"?"StockScan":"TradingView"}
}
export const dateShift=(d:string,n:number)=>new Date(Date.parse(d)+86400000*n).toISOString().slice(0,10)
export function greater(a:Peak|undefined,b:Peak|undefined){
 return !a||b&&b.price>a.price?b:a
}
function validPrice(v:number|undefined):v is number{return typeof v==="number"&&Number.isFinite(v)&&v>0&&v<=1e12}
export function stockTape(ticker:string,date:string,close:number,days:string[],bars:Map<string,number>,prior?:HighTape,refresh=false):HighTape{
 const from=dateShift(date,-363),anchor=reference(ticker)
 const base=anchor&&anchor.day<=date?{day:anchor.day,price:anchor.price}:undefined
 const today=bars.get(date)
 const past=prior&&prior.date<=date?prior:undefined
 const previous=days.at(-2)
 const consecutive=past&&(past.date===date||past.date===previous&&Date.parse(date)-Date.parse(past.date)<=7*86400000)
 // If a full adjusted series contradicts the dated record (e.g. split),
 // never compare the old nominal peak to a post-split price.
 const anchorBar=base&&bars.get(base.day)
 const conflict=base&&anchorBar!==undefined?anchorBar<base.price*.995:past?.conflict
 const verified=!conflict&&base?base:undefined
 let record=past?.verified,through=past?.through
 if(conflict){record=undefined;through=undefined}
 if(verified&&(!through||through<=cutoff)){
  record=verified;through=date<cutoff?date:cutoff
 }
 // A complete replacement wins over stale highs and dropped trading days.
 if(refresh&&verified&&days[0]<=verified.day){
  record=verified;through=date<cutoff?date:cutoff
 }
 let queue:Peak[]=!refresh&&consecutive?past.queue?.filter(p=>p.day>=from&&p.day<date)??[]:[]
 let start=!refresh&&consecutive?past.start:undefined
 let observed=!refresh?past?.observed:undefined
 const sessions=refresh?days:[date]
 let last=refresh?undefined:past?.date
 for(const day of sessions){
  const value=bars.get(day)
  const gap=last&&Date.parse(day)-Date.parse(last)>7*86400000
  if(gap||!validPrice(value)){queue=[];start=undefined}
  if(validPrice(value)){
   const p={day,price:value}
   observed=greater(observed,p)
   if(record&&through&&day<through&&refresh)record=greater(record,p)
   if(record&&through&&day>=through){
    const connected=day===through||((refresh?last:previous)===through&&Date.parse(day)-Date.parse(through)<=7*86400000)
    if(connected){record=greater(record,p);through=day}
   }
   if(!start)start=day
   if(day>=from){
    while(queue.length&&queue.at(-1)!.price<=value)queue.pop()
    queue.push(p)
   }
  }
  last=day
 }
 const all=through===date&&record&&record.price>=close&&record.price>=(observed?.price??0)?record:undefined
 const full=start&&start<=from&&validPrice(today)&&today>=close
 const candidate=full?queue[0]:undefined
 const year=all&&all.day>=from?all:candidate&&candidate.price>=close?candidate:undefined
 return {date,all,year,observed,verified:record,through,conflict,queue,start,checked:refresh?date:past?.checked}
}

export function stockRange(g:Group,feed:FeedState|null):RangeHighs|undefined{
 const valid=feed?.date&&g.rows.every(p=>feed.prices?.[p.ticker]===p.price&&(!p.referenceDate||p.referenceDate===feed.date))
 const date=valid?feed.date:g.rows.every(p=>p.referenceDate===g.referenceDate&&p.price===g.rows[0].price)?g.referenceDate:undefined
 if(!date)return
 const tape=feed?.highs?.[g.ticker]
 if(valid&&tape?.date===date)return tape
 const ref=reference(g.ticker)
 if(!ref||ref.day>date||date>cutoff||ref.price+1e-8<g.price)return {date}
 const all={day:ref.day,price:ref.price}
 return {date,all,year:all.day>=dateShift(date,-363)?all:undefined}
}
export function drawdown(price:number,peak?:Peak){
 if(!validPrice(price)||!peak||!validPrice(peak.price)||price>peak.price+1e-8)return null
 return Math.min(0,100*(price-peak.price)/peak.price)
}
