import type {Snapshot} from "./model"

export type Source="etf"|"index"
export type Point={date:string;portfolio:number;sp:number;ndx:number;day?:string}
type Problem={date:string;reason:"flow"|"base"|"amount"|"ordering"}
export function pair(s:Snapshot,source:Source){
 if(source==="etf")return s.etf&&{a:s.etf.voo,b:s.etf.qqqm,day:s.etf.day}
 if(s.sp&&s.ndx)return {a:s.sp,b:s.ndx,day:s.date}
}
export function windowStart(last:string,months:number){
 if(!months)return ""
 const date=new Date(last)
 const day=date.getUTCDate()
 date.setUTCDate(1)
 date.setUTCMonth(date.getUTCMonth()-months)
 const end=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0))
 date.setUTCDate(Math.min(day,end.getUTCDate()))
 return date.toISOString().slice(0,10)
}

// Linked subperiod returns. Each flow is applied at the END of its interval.
// A missing benchmark point suppresses that plot marker, never a cash flow.
// A missing external flow stops the comparison instead of implicitly using 0.
export type Reinvestment={
 from:string;through:string
 events:{day:string;voo:number;qqqm:number}[]
}
export function covers(tape:Reinvestment|undefined,from?:string,to?:string){
 return !!(tape&&from&&to&&tape.from<=from&&tape.through>=to)
}
// Reinvest gross distributions at the closing price on the US ex-date.
// Amounts are split-adjusted on the same share basis as the daily closes.
export function comparePerformance(all:Snapshot[],source:Source,months=0,tape?:Reinvestment){
 const cutoff=all.length?windowStart(all[all.length-1].date,months):""
 const range=all.filter(s=>s.date>=cutoff)
 const matched=range.filter(s=>pair(s,source))
 const first=matched.find(s=>s.total>0)
 const last=matched.at(-1)
 const rows=first&&last?range.filter(s=>s.date>=first.date&&s.date<=last.date):[]
 const points:Point[]=[]
 let problem:Problem|undefined
 let external=0,transactions=0,factor=1,sharesA=1,sharesB=1
 const usingIncome=source==="etf"&&!!tape
 const covered=!usingIncome||covers(tape,first?.etf?.day,last?.etf?.day)
 if(first&&last){
  const baseline=pair(first,source)!
  let day=baseline.day
  for(let i=0;i<rows.length;i++){
   const s=rows[i]
   if(s.needsValue){problem={date:s.date,reason:"amount"};break}
   if(i){
    const previous=rows[i-1].total
    if(s.needsFlow||s.flow===undefined){problem={date:s.date,reason:"flow"};break}
    if(previous<=0){problem={date:rows[i-1].date,reason:"base"};break}
    const end=s.total-s.flow+(usingIncome?s.dividend??0:0)
    if(end<0||!Number.isFinite(factor*end/previous*100)){problem={date:s.date,reason:"amount"};break}
    factor*=end/previous
    external+=s.flow
    if(s.flow!==0)transactions++
   }
   const reference=pair(s,source)
   if(!reference)continue
   if(reference.day<day){problem={date:s.date,reason:"ordering"};break}
   if(usingIncome&&covered)for(const e of tape.events){
    if(e.day<=day||e.day>reference.day)continue
    sharesA*=e.voo
    sharesB*=e.qqqm
   }
   day=reference.day
   const point={date:s.date,day,portfolio:100*(factor-1),sp:100*(sharesA*reference.a/baseline.a-1),ndx:100*(sharesB*reference.b/baseline.b-1)}
   if(![point.portfolio,point.sp,point.ndx].every(Number.isFinite)){problem={date:s.date,reason:"amount"};break}
   points.push(point)
  }
 }
 const ready=covered&&!problem&&points.length>1
 return {points:ready?points:[],covered,first,last,problem,ready,external,transactions,
  count:range.length,matched:matched.length,used:rows.length,through:range.at(-1)?.date,from:range[0]?.date}
}

type Reference=NonNullable<Snapshot["etf"]>
export type ReplayLeg={date:string;label:string;amount:number;quote:Reference}
export type ReplayInput={legs:ReplayLeg[];end:string;terminal:Reference;actual:number;symbols:string[];migrations:number;notes:string[]}
export type ReplayError={error:string;date?:string;market?:boolean}
export function snapshotInputs(rows:Snapshot[],months=0):ReplayInput|ReplayError{
 const r=comparePerformance(rows,"etf",months)
 if(!r.ready||!r.first?.etf||!r.last?.etf)return {error:r.problem?"请先确认区间快照和净买入额。":"需要两天匹配 ETF 收盘价的组合快照。",date:r.problem?.date}
 const legs:ReplayLeg[]=[{date:r.first.date,amount:r.first.total,quote:r.first.etf,label:"期初市值"}]
 for(const row of rows){
  if(row.date<=r.first.date||row.date>r.last.date||row.flow===0)continue
  if(row.flow===undefined||row.needsFlow)return {error:row.date+" 的净买入额尚未确认。",date:row.date}
  if(!row.etf)return {error:row.date+" 有买卖金额，缺少对应收盘价。",date:row.date}
  legs.push({date:row.date,label:row.flow>0?"净买入":"净卖出",amount:row.flow,quote:row.etf})
 }
 const notes=r.from!==r.first.date||r.through!==r.last.date?
  ["区间端点缺少匹配行情，仅比较上方两个共同日期之间的市值。"]:[]
 return {legs,end:r.last.date,terminal:r.last.etf,actual:r.last.total,symbols:[],migrations:0,notes}
}

// Pool only events that share a valuation day. A negative balance at any
// close invalidates this ETF path. Never finance a withdrawal by shorting.
export function fundPath(input:ReplayInput,asset:"voo"|"qqqm"){
 let units=0,net=0
 for(let i=0;i<input.legs.length;i++){
  const leg=input.legs[i],price=leg.quote[asset]
  if(!(price>0&&Number.isFinite(price)))return {error:leg.date+" 缺少对应收盘价。",date:leg.date} as const
  units+=leg.amount/price
  net+=leg.amount
  if(input.legs[i+1]?.date===leg.date)continue
  if(units*price< -1e-7)return {error:leg.date+" 的取款超过模拟余额，不模拟借款。",date:leg.date} as const
  units=Math.max(0,units)
 }
 const value=units*input.terminal[asset]
 return {value,actual:input.actual,difference:input.actual-value,begin:input.legs[0].date,end:input.end,net:net-input.legs[0].amount,initial:input.legs[0].amount,asset,units} as const
}
