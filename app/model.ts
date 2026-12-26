import {z} from "zod";
export const kinds=["指数基金","个股","现金","数字资产"] as const
export const symbols=["VOO","QQQM"] as const
export type SymbolETF=typeof symbols[number]
export const levels={VOO:[6,11,17,24,30],QQQM:[7,12,18,25,35]}
const amount=z.number().finite().nonnegative().max(1e12)
const str=z.string().trim().min(1).max(60)
export function today(){return new Date(Date.now()+28800000).toISOString().slice(0,10)}
const date=z.string().regex(/^\d{4}-\d\d-\d\d$/).refine(v=>!isNaN(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v&&v<=today())
const code=z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9.-]{0,14}$/)
export const position=z.object({
 id:str,ticker:code,name:str,referenceDate:date.optional(),quoteTime:z.number().int().positive().max(9e12).optional(),kind:z.enum(kinds),account:str.refine(v=>v!=="全部账户"),units:amount.refine(v=>v>0),cost:amount,price:amount.refine(v=>v>0)
}).refine(x=>x.kind!=="现金"||(x.price===1&&x.cost===1))
const positive=amount.refine(v=>v>0)
const execution=z.object({
 activityId:str.optional(),
 date,account:str,units:positive,price:positive,paid:positive,
 // 0 = unassigned, -1 = outside the ladder, -2 = regular purchase
 originalSlot:z.number().int().min(1).max(5).optional(),
 slot:z.number().int().min(-2).max(5),round:z.number().int().positive(),included:z.boolean()
})
const ledger=z.array(execution).max(800)
export const strategySeed=z.object({VOO:ledger,QQQM:ledger})
export type Execution=z.infer<typeof execution>
const plan=z.object({high:amount,price:amount,done:z.array(z.boolean()).length(5),
 round:z.number().int().positive().optional(),trades:ledger.optional(),peakDate:date.optional(),peakSource:z.enum(["high","close"]).optional()})
const components=z.array(z.object({ticker:code,weight:z.number().positive().max(100)})).max(800).refine(a=>a.reduce((t,r)=>t+r.weight,0)<=100.00000001&&new Set(a.map(r=>r.ticker)).size===a.length)
const etf=z.object({date,components})
// External movement is the net USD added since the preceding valuation. A
// missing flow on older records is distinct from a confirmed zero.
// A missing breakdown means the older snapshot contains only a portfolio total.
const accountValues=z.array(z.tuple([str.refine(s=>s!=="全部账户"),amount])).max(350)
 .refine(rows=>new Set(rows.map(([name])=>brokerLabel(name))).size===rows.length)
const snapshot=z.object({
 accounts:accountValues.optional(),
 // Account, security (empty for cash), units, price. Only the last two
 // valuations need position detail for the daily contribution bridge.
 lots:z.array(z.tuple([str,z.union([code,z.literal("")]),positive,positive])).max(350).optional(),
 date,total:amount,sp:amount.optional(),ndx:amount.optional(),
 flow:z.number().finite().min(-1e12).max(1e12).optional(),
 needsFlow:z.boolean().optional(),
 // Quantity edits with no broker-level cash legs must not appear as a broker return.
 unallocated:z.array(str).max(700).optional(),
 marks:z.array(z.tuple([code,positive])).max(350).optional(),needsValue:z.boolean().optional(),
 etf:z.object({day:date,voo:positive,qqqm:positive}).optional()
}).refine(s=>!s.etf||s.etf.day<=s.date)
 .refine(s=>!s.accounts||Math.abs(sum(s.accounts,row=>row[1])-s.total)<.005)
// Derived for reporting only. Never add cash payouts to stored position values.
export type Snapshot=z.infer<typeof snapshot>&{
 dividend?:number
 payouts?:{ticker:string;date:string;amount:number}[]
}
// The full-asset ledger includes off-platform assets. Never rebuild it from live positions.
const historyItem=z.object({name:str,usd:amount,cny:amount.optional(),weight:z.number().min(0).max(100).optional()})
const fullSnapshot=z.object({
 // A point-in-time bridge for new manual snapshots. Never attached retroactively.
 capture:z.object({invested:amount,flow:z.number().finite(),dayPurchases:z.number().finite(),dayIncome:amount}).optional(),
 date,total:amount,cny:amount.optional(),rate:z.string().regex(/^\d{1,6}(?:\.\d{1,8})?$/).optional(),
 note:z.string().max(300).optional(),items:z.array(historyItem).min(1).max(350).optional()
}).refine(row=>{
 const lines=row.items
 if(!lines)return row.cny===undefined&&row.rate===undefined&&row.note===undefined
 if(new Set(lines.map(x=>x.name)).size!==lines.length)return false
 if(lines.some(x=>(x.cny===undefined)!==(row.cny===undefined)))return false
 // Source tables round each row independently. Compare in cents and retain their approved totals.
 const withinRounding=(total:number,values:number[])=>Math.abs(Math.round(total*100)-
   values.reduce((n,v)=>n+Math.round(v*100),0))<=Math.ceil(lines.length/2)
 return withinRounding(row.total,lines.map(x=>x.usd))&&
   (row.cny===undefined||withinRounding(row.cny,lines.map(x=>x.cny!)))
})
export const historySchema=z.array(fullSnapshot).max(1000).refine(a=>a.every((x,i)=>!i||x.date>a[i-1].date))
export type AssetRecord=z.infer<typeof fullSnapshot>

// Also enrich older, total-only backups, but never attach a breakdown to a revised total.
export function withHistoryItems(rows?:AssetRecord[],source?:AssetRecord[]){
 if(!rows||!source)return rows??source
 const original=new Map(source.map(x=>[x.date,x]))
 return rows.map(row=>{
   const detail=original.get(row.date)
   return !row.items&&detail?.items&&detail.total===row.total?detail:row
 })
}
// Cash events are independent of positions and valuation snapshots. Store cents
// so the sum of posted cash amounts is exact even after a backup round trip.
const eventKind=z.enum(["closed","transfer","dividend"])
export const incomeEvent=z.tuple([date,code,str,eventKind,z.number().int().min(-1e12).max(1e12)])
 .refine(([, ,account,kind,cents])=>account!=="全部账户"&&(kind!=="dividend"||cents>0))
export type IncomeEvent=z.infer<typeof incomeEvent>
export function eventKey([day,ticker,account,kind]:IncomeEvent){
 return JSON.stringify([day,shareClass(ticker),brokerName(account),kind==="transfer"?"closed":kind])
}
export const eventList=z.array(incomeEvent).max(3000).refine(a=>new Set(a.map(eventKey)).size===a.length)
export const incomeSource=z.object({asOf:date,rows:eventList}).refine(x=>x.rows.every(r=>r[0]<=x.asOf))
export type IncomeSource=z.infer<typeof incomeSource>

// A receipt may be confirmed before its broker is known. Reconcile only
// provisional entries, never combine payouts from two confirmed brokers.
export const unassignedBroker="券商未确认"
export const isUnassigned=(account:string)=>account===unassignedBroker||account==="待核"
const receiptId=(e:IncomeEvent)=>JSON.stringify([e[0],shareClass(e[1]),e[4]])
export function reconcileReceipts(rows:IncomeEvent[]){
 const seen=new Set(rows.filter(e=>e[3]==="dividend"&&!isUnassigned(e[2])).map(receiptId))
 return rows.filter(e=>{
  if(e[3]!=="dividend"||!isUnassigned(e[2]))return true
  const id=receiptId(e)
  if(seen.has(id))return false
  seen.add(id)
  return true
 })
}
export function extendIncome(base:IncomeSource,extra:unknown,archives:IncomeEvent[]=[]):IncomeSource{
 const batch=incomeSource.parse(extra)
 if(batch.rows.some(e=>e[3]!=="dividend"))throw Error("Expected dividend receipts")
 const records=new Map(base.rows.map(e=>[eventKey(e),e]))
 for(const e of batch.rows){
  // Named records from the dividend archives take priority over an
  // otherwise identical unassigned payment. Keep primary entries intact.
  const matches=isUnassigned(e[2])?archives.filter(row=>row[3]==="dividend"&&!isUnassigned(row[2])&&receiptId(row)===receiptId(e)):[]
  for(const receipt of matches.length?matches:[e]){
   const key=eventKey(receipt)
   if(!records.has(key))records.set(key,receipt)
  }
 }
 return incomeSource.parse({asOf:base.asOf>batch.asOf?base.asOf:batch.asOf,rows:reconcileReceipts([...records.values()])})
}
// A fill keeps its exchange date. 'posted' records when it first changed
// the live portfolio and its Beijing valuation. Imported journals stay read-only.
export const activity=z.object({
 id:str,posted:date,date,ticker:code,kind:z.enum(kinds),account:str.refine(a=>a!=="全部账户"),
 action:z.enum(["buy","sell","deposit","withdraw","transfer"]),
 funding:z.enum(["external","cash"]),other:str.optional(),
 before:z.tuple([amount,amount]).optional(),cashBefore:z.tuple([amount,amount]).optional(),exitPos:position.optional(),
 units:positive,price:positive,paid:positive,average:amount.optional(),closed:z.boolean().optional()
}).refine(t=>t.date<=t.posted&&
 (t.kind==="现金"?(t.action!=="buy"&&t.action!=="sell"&&t.ticker==="USD"&&t.units===t.paid&&t.price===1):
 (t.action==="buy"||t.action==="sell")&&t.ticker!=="USD")&&
 (t.action==="transfer"?!!t.other&&t.other!=="全部账户"&&brokerLabel(t.other)!==brokerLabel(t.account)&&t.funding==="cash":
 !t.other&&(t.kind!=="现金"||t.funding==="external"))&&
 Math.abs(t.units*t.price-t.paid)<=Math.max(.01,t.price*(t.kind==="指数基金"?.00011:1e-8),t.kind==="指数基金"?.15:0))
export type Activity=z.infer<typeof activity>
export const schema=z.object({
 revisions:z.array(z.object({at:z.number().int().positive(),was:activity,now:activity.optional(),tier:z.number().int().optional(),toTier:z.number().int().optional()})).max(3000).optional(),
 journal:z.array(activity).max(3000).refine(a=>new Set(a.map(t=>t.id)).size===a.length).optional(),
 entries:eventList.optional(),
 fullHistory:historySchema.optional(),
 // Independent of monthly wealth snapshots. Record only verified closing
 // valuations, never a January live mark in place of the final US close.
 closing2026:z.object({
  positions:z.array(position).max(350),voo:positive,qqqm:positive,missingCrypto:z.boolean(),
  btcDaily:z.boolean().optional(),
  pendingBTC:z.array(z.object({id:str,name:str,account:str,units:positive,cost:amount})).max(350).optional()
 }).optional(),
 brokerImport:date.optional(),positions:z.array(position).max(350).refine(ar=>new Set(ar.map(x=>x.id)).size===ar.length&&ar.every(x=>ar.every(y=>x.ticker!==y.ticker||x.kind===y.kind))),
 plans:z.object({VOO:plan,QQQM:plan}),look:z.record(code,etf),snapshots:z.array(snapshot).max(4000).refine(a=>a.every((x,i)=>!i||x.date>a[i-1].date)),asOf:date
})
export const importBatch=z.object({date,priceDate:date,rows:z.array(position).min(1).max(350)})
 .refine(b=>b.rows.every(p=>p.kind==="个股"||p.kind==="指数基金")&&new Set(b.rows.map(p=>p.id)).size===b.rows.length)
export type ImportBatch=z.infer<typeof importBatch>
export type Data=z.infer<typeof schema>
export type Pos=z.infer<typeof position>
export type Plan=Data["plans"]["VOO"]
export function blank():Data{
 const make=()=>({high:0,price:0,done:levels.VOO.map(()=>false)})
 return {positions:[],plans:{VOO:make(),QQQM:make()},look:{},snapshots:[],asOf:today()}
}
export function example():Data{
 const d=blank()
 const a="嘉信理财",b="盈立证券",c="复星证券",e="数字钱包"
 function add(ticker:string,name:string,type:number,account:string,units:number,cost:number,price:number){
 d.positions.push({id:String(d.positions.length+1),ticker,name,kind:kinds[type],account,units,cost,price})
 }
 add("VOO","Vanguard S&P 500 ETF",0,a,16,512.08,638.72)
 add("QQQM","Invesco NASDAQ 100 ETF",0,a,28,222.43,268.54)
 add("MSFT","Microsoft",1,c,10,398.26,452.35)
 add("GOOGL","Alphabet Class A",1,b,13,248.75,289.34)
 add("BRK.B","Berkshire Hathaway B",1,b,7,473.12,491.78)
 add("NVDA","NVIDIA",1,b,9,198.54,186.28)
 add("MSFT","Microsoft",1,b,2,419.86,452.35)
 add("USD","美元现金",2,a,2648.5,1,1)
 add("USD","美元现金",2,b,1450,1,1)
 add("BTC","Bitcoin",3,e,0.025,85400,94680)
 d.asOf="2026-12-18"
 for(const sym of symbols){
 const p=d.plans[sym];p.high=sym==="VOO"?678.6:298.92;p.price=d.positions.find(x=>x.ticker===sym)!.price;p.done=[true,false,false,false,false]
 const w=sym==="VOO"?[7,6,5,4,3,1.8]:[9,8,8,7,5,4.5]
 d.look[sym]={date:d.asOf,components:["NVDA","MSFT","AAPL","GOOGL","AMZN","AVGO"].map((ticker,i)=>({ticker,weight:w[i]}))}
 }
 return d
}
export const market=(x:Pos)=>x.units*x.price
export const basis=(x:Pos)=>x.units*x.cost
export const sum=<T,>(xs:T[],f:(x:T)=>number)=>xs.reduce((n,x)=>n+f(x),0)
export const ratio=(n:number,d:number)=>d?n/d*100:0
export const fmt=(n:number,max=2,min=2)=>n.toLocaleString("en-US",{minimumFractionDigits:min,maximumFractionDigits:max})
export const usd=(n:number,sign=false)=>(n<0?"−":sign&&n>0?"+":"")+"$"+fmt(Math.abs(n))
export const pct=(n:number,sign=false)=>(n<0?"−":sign&&n>0?"+":"")+fmt(Math.abs(n))+"%"
export function groups(items:Pos[]){
 const map=new Map<string,Pos[]>()
 items.forEach(p=>map.set(p.ticker,[...(map.get(p.ticker)??[]),p]))
 return Array.from(map.values(),rows=>{
 const units=sum(rows,x=>x.units),value=sum(rows,market),base=sum(rows,basis)
 return {...rows[0],value,base,units,price:value/units,cost:base/units,pnl:value-base,rows}
 }).sort((x,y)=>y.value-x.value)
}
export type Group=ReturnType<typeof groups>[number]
// Only consolidate listings for company exposure, never for share counts,
// tax lots, transactions or trades. A fund share is not another direct stock.
const issuerAliases=new Map([
 ["GOOG","GOOGL"],["BRK-A","BRK.B"],["BRK-B","BRK.B"],["BRK.A","BRK.B"],
 ["BRKA","BRK.B"],["BRKB","BRK.B"],["BF-A","BF.B"],["BF-B","BF.B"],["BF.A","BF.B"],
 ["FOX","FOXA"],["NWS","NWSA"]
])
export const issuerTicker=(ticker:string)=>issuerAliases.get(ticker)??ticker
type Slice={fund:string;ticker:string;weight:number;amount:number}
type Company={ticker:string;direct:number;indirect:number;shares:Pos[];via:Slice[]}
export function exposure(items:Pos[],look:Data["look"]){
 const map=new Map<string,Company>()
 function company(symbol:string){
  const ticker=issuerTicker(symbol)
  const existing=map.get(ticker)
  if(existing)return existing
  const entry:Company={ticker,direct:0,indirect:0,shares:[],via:[]}
  map.set(ticker,entry)
  return entry
 }
 for(const p of items)if(p.kind==="个股"){
  const e=company(p.ticker)
  e.direct+=market(p)
  e.shares.push(p)
 }
 const funds=groups(items.filter(p=>p.kind==="指数基金"))
 let uncovered=0
 for(const f of funds){
  const pieces=look[f.ticker]?.components??[]
  for(const {ticker,weight} of pieces){
   const e=company(ticker),amount=f.value*weight/100
   e.indirect+=amount
   e.via.push({fund:f.ticker,ticker,weight,amount})
  }
  uncovered+=f.value*Math.max(0,1-sum(pieces,x=>x.weight)/100)
 }
 const rows=[...map.values()].map(e=>({...e,value:e.direct+e.indirect})).sort((a,b)=>b.value-a.value||a.ticker.localeCompare(b.ticker))
 return {uncovered,funds,rows}
}
export type CompanyExposure=ReturnType<typeof exposure>["rows"][number]
type QuoteSet={date?:string;prices?:Record<string,number>;missing?:string[];checked?:number}
// Match the exact US close used by the portfolio. Never infer past holdings
// from a current allocation, a plan reference price or a partial quote.
export function withBenchmark(d:Data,feed?:QuoteSet|null):Data{
 const row=d.snapshots.at(-1),prices=feed?.prices,day=feed?.date
 if(!row||!day||!prices||feed.missing?.length||!(prices.VOO>0&&prices.QQQM>0))return d
 if(day>row.date||Date.parse(row.date)-Date.parse(day)>7*86400000)return d
 if(row.etf&&row.etf.day>=day)return d
 if(row.date!==today()){
  if(row.etf||!feed.checked||new Date(feed.checked+28800000).toISOString().slice(0,10)!==row.date)return d
  if(!symbols.every(t=>d.positions.some(p=>p.ticker===t&&p.kind==="指数基金")))return d
 }
 if(Math.abs(row.total-sum(d.positions,market))>.005)return d
 const stocks=d.positions.filter(p=>p.kind==="个股"||p.kind==="指数基金")
 if(stocks.some(p=>p.price!==prices[p.ticker]||p.referenceDate&&p.referenceDate!==day))return d
 const etf={day,voo:prices.VOO,qqqm:prices.QQQM}
 return {...d,snapshots:[...d.snapshots.slice(0,-1),{...row,etf}]}
}
export function dailyLots(positions:Pos[]):NonNullable<Snapshot["lots"]>{
 return positions.map(p=>[p.account,p.kind==="现金"?"":shareClass(p.ticker),p.units,p.price])
}
export function marked(d:Data,feed?:QuoteSet|null,checkFlow=false):Data{
 const day=today()
 const old=d.snapshots.at(-1)
 const same=old?.date===day
 const row:Snapshot={...(same?old:{flow:0}),date:day,total:sum(d.positions,market),accounts:accountValuesOf(d.positions),lots:dailyLots(d.positions)}
 // Retain actual marks for forward corrections. Never price an old snapshot
 // with the latest quote. A same-day exit retains its last known valuation.
 if(d.journal?.length){
  const tracked=new Set(d.journal.filter(t=>t.kind!=="现金").map(t=>shareClass(t.ticker)))
  const marks=new Map(row.marks??[])
  for(const p of d.positions)if(tracked.has(shareClass(p.ticker)))marks.set(shareClass(p.ticker),p.price)
  if(marks.size)row.marks=[...marks].slice(-350)
 }
 if(checkFlow&&d.snapshots.some(s=>s.date<day))row.needsFlow=true
 const prior=same?d.snapshots.slice(0,-1):d.snapshots
 const snapshots=prior.map((s,i)=>{
  if(!s.lots||s.date==="2026-12-31"||i===prior.length-1)return s
  const {lots,...archive}=s
  return archive
 })
 const next={...d,asOf:day,snapshots:[...snapshots,row]}
 return withBenchmark(next,feed)
}
// An edit is not necessarily an external deposit. Pure quote/cost changes and
// equal transfers between accounts do not require the user to classify it.
export function markEdit(before:Data,after:Data){
 const amounts=new Map<string,number>()
 const local=new Map<string,Map<string,number>>()
 function count(p:Pos,sign:number){
  const key=p.kind==="现金"?"$":shareClass(p.ticker)
  amounts.set(key,(amounts.get(key)??0)+p.units*sign)
  const account=brokerLabel(p.account)
  const values=local.get(account)??new Map<string,number>()
  values.set(key,(values.get(key)??0)+p.units*sign)
  local.set(account,values)
 }
 before.positions.forEach(p=>count(p,-1))
 after.positions.forEach(p=>count(p,1))
 const changed=(n:number)=>Math.abs(n)>1e-10
 const d=marked(after,null,[...amounts.values()].some(changed))
 if(d.snapshots.length>1){
  const row=d.snapshots.at(-1)!
  const missing=new Set(row.unallocated)
  for(const [broker,delta] of local)if([...delta.values()].some(changed))missing.add(broker)
  if(missing.size)row.unallocated=[...missing]
 }
 return d
}
export function adjustPlan(prev:Plan,price:number,high:number):Plan{
 const peak=Math.max(price,high)
 return {...prev,price,high:peak,...(peak!==prev.high?{peakSource:undefined,peakDate:undefined}:{})}
}
// Only a new market peak can move confirmed fills. Loading, manual edits and
// repeated quotes at the same peak must never reclassify historical trades.
export function marketPlan(s:SymbolETF,prev:Plan,price:number,peak:number):Plan{
 const next=adjustPlan(prev,price,Math.max(prev.high,peak))
 if(!prev.high||peak<=prev.high||!prev.trades?.length)return next
 const trades=prev.trades.map(t=>{
  if(t.slot<=0)return t
  let slot=t.slot
  for(let i=t.slot;i<levels[s].length;i++){
   // Compare prices directly, without rounding the drawdown or trigger to cents.
   if(t.price*100>peak*(100-levels[s][i])+1e-9)break
   slot=i+1
  }
  return slot===t.slot?t:{...t,slot,originalSlot:t.originalSlot??t.slot}
 })
 return {...next,trades,done:levels[s].map((_,i)=>trades.some(t=>t.slot===i+1))}
}
export function editPositions(d:Data,positions:Pos[],demo:boolean,changed?:Pos):Data{
 const next={...d,positions,plans:{...d.plans}}
 if(changed&&symbols.some(s=>s===changed.ticker)){
 const s=changed.ticker as SymbolETF
 next.plans[s]=adjustPlan(next.plans[s],changed.price,next.plans[s].high)
 }
 return demo?next:markEdit(d,next)
}
export function scenario(total:number,value:number,delta:number,daysCash:boolean=false){
 const next=total+(daysCash?0:delta)
 return {next,share:ratio(value+delta,next),previous:ratio(value,total)}
}
export function simulateOrder(items:Pos[],pos:Group,buy:boolean,inside:boolean,input:string,entry?:string){
 const dollars=buy&&(pos.kind==="指数基金"||pos.ticker==="BTC")
 const whole=buy&&pos.kind==="个股"
 const n=Number(input)
 const error=!Number.isFinite(n)||n<=0?"请输入大于零的数值":
  dollars&&!/^(?:[0-9]+(?:[.][0-9]{0,2})?|[.][0-9]{1,2})$/.test(input)?"金额最多保留两位小数":
  whole&&!Number.isSafeInteger(n)?"个股买入请输入整股数量":
  !buy&&n>pos.units?"卖出数量超过当前持仓":""
 const cash=sum(items.filter(x=>x.kind==="现金"),market)
 const total=sum(items,market)
 const current=pos.rows.length&&pos.rows.every(r=>r.price===pos.rows[0].price)?pos.rows[0].price:pos.price
 const custom=buy&&entry!==undefined&&entry!==""
 const price=custom?Number(entry):current
 const priceError=!(price>0&&price<=1e12)||custom&&!/^(?:[0-9]+(?:[.][0-9]{0,8})?|[.][0-9]{1,8})$/.test(entry)
 const units=dollars?n/price:n
 const value=dollars?n:!custom&&n===pos.units?pos.value:n*price
 // At a hypothetical execution price the old lot is revalued too. Cash
 // moves by the fill amount alone. Compare all results to today's marks.
 const repricing=custom?price*pos.units-pos.value:0
 const delta=repricing+(buy?value:-value)
 const next=total+(inside?repricing:delta)
 const sim={next,share:ratio(pos.value+delta,next),previous:ratio(pos.value,total)}
 const problem=priceError?"请输入大于零的买入价，最多 8 位小数":error||(!Number.isFinite(value)||value>1e12||!(value>0)||!Number.isFinite(units)||!Number.isFinite(sim.next)?"交易金额超出范围":buy&&inside&&value>cash+1e-9?"可用现金不足":"")
 const average=!problem&&buy&&pos.rows.every(p=>p.cost>0)?(pos.base+value)/(pos.units+units):null
 const costChange=average===null||!pos.units?null:average-pos.cost
 const recovery=average===null?null:Math.max(0,ratio(average-price,price))
 const weights=kinds.map(kind=>{
  const before=sum(items.filter(x=>x.kind===kind),market)
  const after=before+(kind===pos.kind?delta:0)-(kind==="现金"&&inside?(buy?value:-value):0)
  return {kind,before:ratio(before,total),after:ratio(Math.max(0,after),sim.next)}
 })
 return {...sim,dollars,whole,units,value,cash,weights,problem,price,delta,average,costChange,recovery}
}
export function fromCsv(src:string){
 const records:string[][]=[]
 let quoted=false,field="",row:string[]=[]
 for(let i=0;i<=src.length;i++){
 const ch=src[i]??"\n"
 if(ch==='"'){if(quoted&&src[i+1]==='"'){field+='"';i++}else quoted=!quoted}
 else if(!quoted&&(ch===","||ch==="\n")){
 row.push(field.trim());field=""
 if(ch==="\n"){if(row.some(Boolean))records.push(row);row=[]}
 }else field+=ch
 }
 if(quoted||records.length<2||records[0].join(",")!=="代码,名称,类别,账户,数量,平均成本,最新价")throw Error("请按模板填写列名和数据")
 const positions=records.slice(1).map((r,i)=>{
 const [ticker,name,kind,account,units,cost,price]=r
 const parsed=position.safeParse({id:"csv-"+i,ticker,name,kind,account,units:Number(units),cost:Number(cost),price:Number(price)})
 if(!parsed.success||r.length!==7||!cost)throw Error("第 "+(i+2)+" 行数据无效，请检查类别、数量和价格")
 return parsed.data
 })
 return positions
}
export const csv=(xs:Pos[])=>"\ufeff代码,名称,类别,账户,数量,平均成本,最新价\r\n"+xs.map(p=>[p.ticker,p.name,p.kind,p.account,p.units,p.cost,p.price].map(v=>'"'+String(v).replace(/^[+=@\-\t\r]/,"'$&").replace(/"/g,'""')+'"').join(",")).join("\r\n")


// Keep account identifiers in the ledger. Only exact brand aliases share a
// display label, so a user's custom subaccount name is never discarded.
export const brokerBrands=[
 {key:"schwab",name:"Charles Schwab",alias:/^(嘉信(?:理财|理財|证券|證券)?|(?:CHARLES)?SCHWAB(?:&CO,?INC)?)$/},
 {key:"usmart",name:"uSMART",alias:/^(?:USMART)?盈立(?:证券|證券|智投)?(?:有限公司)?$|^USMART(?:SECURITIES(?:LIMITED)?|HK)?$/},
 {key:"fosun",name:"Fosun Wealth",alias:/^(?:[复復][星兴](?:国际|國際)?(?:证券|證券|财富|財富)?(?:有限公司)?|星财富|星財富|FOSUN(?:WEALTH|(?:INTERNATIONAL)?SECURITIES(?:LIMITED)?)?)$/},
 {key:"okx",name:"OKX",alias:/^(?:OKX|欧易|歐易|欧易OKX|歐易OKX|OKX欧易|OKX歐易)$/}
] as const
const normalizedBroker=(s:string)=>s.trim().toUpperCase().replace(/[\s._（）()\-]/g,"")
export const brokerBrand=(account:string)=>{
 const key=normalizedBroker(account)
 return brokerBrands.find(b=>b.alias.test(key))
}
export const brokerLabel=(account:string)=>brokerBrand(account)?.name??account
// Rank display choices by the same live market values as the allocation chart.
// Keep the original account ID and palette slot even when two accounts cross.
export function accountAllocations(positions:Pos[]){
 const byName=new Map<string,{name:string;account:string;value:number;index:number}>()
 for(const p of positions){
  const name=brokerLabel(p.account)
  const row=byName.get(name)??{name,account:p.account,value:0,index:byName.size}
  row.value+=market(p)
  byName.set(name,row)
 }
 return [...byName.values()].sort((a,b)=>b.value-a.value||a.name.localeCompare(b.name,"en"))
}
export function accountValuesOf(positions:Pos[]):NonNullable<Snapshot["accounts"]>{
 return accountAllocations(positions).map(({name,value})=>[name,value])
}

// Only the saved, pre-refresh positions describe the latest legacy valuation.
// Never split older totals by current weights or reuse the monthly asset ledger.
export function withLastAccounts(d:Data):Data{
 const last=d.snapshots.at(-1)
 if(!last||last.accounts&&last.lots||last.needsValue||last.date!==d.asOf||!d.positions.length||
    Math.abs(last.total-sum(d.positions,market))>1e-7)return d
 const accounts=accountValuesOf(d.positions)
 if(last.accounts&&(last.accounts.length!==accounts.length||accounts.some(([k,v])=>
  !last.accounts!.some(([name,total])=>brokerLabel(name)===k&&Math.abs(v-total)<1e-7))))return d
 return {...d,snapshots:[...d.snapshots.slice(0,-1),{...last,accounts:last.accounts??accounts,lots:dailyLots(d.positions)}]}
}

export type AccountOrigin={account:string;date:string;value:number;source:"broker"|"btc";holdingsDate:string;priceDate:string}
const btcOrigin=z.object({date,price:positive,units:positive})
// Initial imports are dated reference points, not additional holdings or
// performance snapshots. Compute them server-side from original inputs only.
export function accountOrigins(d:Data,broker?:string,bitcoin?:string):AccountOrigin[]{
 const points:AccountOrigin[]=[]
 if(broker&&d.brokerImport){
  try{
   const batch=importBatch.parse(JSON.parse(broker))
   // A regular US session closes the following calendar day in Beijing.
   const day=new Date(Date.parse(batch.priceDate)+86400000).toISOString().slice(0,10)
   if(d.brokerImport===batch.date&&batch.date<=batch.priceDate&&day<=today()){
    for(const {name,value} of accountAllocations(batch.rows)){
     if(!Number.isFinite(value)||value<=0||value>1e12)continue
     const owned=d.positions.filter(p=>brokerLabel(p.account)===name)
     if(!owned.some(p=>batch.rows.some(r=>r.id===p.id&&brokerLabel(r.account)===name&&shareClass(r.ticker)===shareClass(p.ticker))))continue
     points.push({account:name,date:day,value,source:"broker",holdingsDate:batch.date,priceDate:batch.priceDate})
    }
   }
  }catch{ /* Unavailable historical inputs do not block new snapshots. */ }
 }
 if(bitcoin){
  try{
   const btc=btcOrigin.parse(JSON.parse(bitcoin))
   const held=d.positions.filter(p=>brokerLabel(p.account)==="OKX")
   const value=btc.units*btc.price
   if(held.length&&held.every(p=>p.ticker==="BTC"&&p.kind==="数字资产")&&value>0&&value<=1e12)
    points.push({account:"OKX",date:btc.date,value,source:"btc",holdingsDate:btc.date,priceDate:btc.date})
  }catch{ /* No valid BTC-only screenshot. */ }
 }
 return points
}
export type Valuation={date:string;total:number;sp?:number;ndx?:number;origin?:AccountOrigin;live?:boolean}
export function valuationRows(data:Data,account?:string,origins:AccountOrigin[]=[]):Valuation[]{
 if(!account)return data.snapshots
 const name=brokerLabel(account),day=today()
 const rows:Valuation[]=[]
 for(const s of data.snapshots){
  const hit=s.accounts?.find(([a])=>brokerLabel(a)===name)
  if(hit)rows.push({date:s.date,total:hit[1],sp:s.sp,ndx:s.ndx})
 }
 const current=data.positions.filter(p=>brokerLabel(p.account)===name)
 if(current.length){
  const total=sum(current,market),latest=rows.at(-1)
  // When a quote is still refreshing, the endpoint must agree with the
  // selected holdings. Never persist a display-only point as a historical NAV.
  if(!latest||latest.date<day)rows.push({date:day,total,live:true})
  else if(latest.date===day&&latest.total!==total)rows[rows.length-1]={...latest,total,live:true}
 }
 const origin=origins.find(o=>o.account===name)
 if(origin&&rows.length&&origin.date<rows[0].date)rows.unshift({date:origin.date,total:origin.value,origin})
 return rows
}
export function storedAccount(input:string,accounts:string[]){
 const value=input.trim()
 return accounts.find(a=>brokerLabel(a)===brokerLabel(value))??brokerLabel(value)
}
// Broker exports may spell a single account or share class in several ways.
export function brokerName(s:string){
 const brand=brokerBrand(s)
 if(brand)return brand.key
 const key=normalizedBroker(s)
 if(/^(嘉信理财|嘉信|SCHWAB|CHARLESSCHWAB)/.test(key))return "schwab"
 if(/^(盈立|USMART)/.test(key))return "usmart"
 if(/^(复星|星财富|FOSUN)/.test(key))return "fosun"
 return key
}
export const shareClass=(s:string)=>s==="BRK-B"?"BRK.B":s
export function addBatch(data:Data,batch:ImportBatch,feed?:{date?:string;prices?:Record<string,number>}|null){
 const added:Pos[]=[],skipped:Pos[]=[]
 const already=!!data.brokerImport&&data.brokerImport>=batch.date
 for(const row of batch.rows){
 const same=[...data.positions,...added].filter(p=>shareClass(p.ticker)===shareClass(row.ticker))
 if(already||same.some(p=>brokerName(p.account)===brokerName(row.account)||p.kind!==row.kind)||
 data.positions.some(p=>p.id===row.id)){
 skipped.push(row);continue
 }
 const prior=same[0]
 const newer=feed?.date&&feed.date>=batch.priceDate?feed.prices?.[row.ticker]:undefined
 added.push({...row,ticker:prior?.ticker??row.ticker,price:prior?.price??newer??row.price,
   referenceDate:prior?prior.referenceDate:newer?undefined:batch.priceDate})
 }
 // Import quantities and cost only once. Never manufacture dated portfolio snapshots or reset ladder progress.
 if(!added.length)return {added,skipped,next:data,already}
 const next:Data={...data,positions:[...data.positions,...added],plans:{...data.plans},brokerImport:batch.date}
 for(const s of symbols){
 const p=added.find(x=>x.ticker===s)
 if(p&&!data.plans[s].price)next.plans[s]={...data.plans[s],price:p.price}
 }
 if(!data.positions.length)next.asOf=batch.date
 return {added,skipped,next:data.snapshots.some(s=>s.date<today())?markEdit(data,next):next,already}
}

export function withTrades(p:Plan,trades:Execution[]):Plan{
 const round=p.round??1
 const done=p.done.map((flag,i)=>trades.some(t=>t.round===round&&t.slot===i+1)||
   flag&&!p.trades?.some(t=>t.round===round&&t.slot===i+1))
 return {...p,round,done,trades}
}
export function restorePlans(d:Data,source:unknown){
 const seed=strategySeed.parse(source)
 const plans={...d.plans}
 for(const s of symbols){
  const p=plans[s]
  if(p.trades)continue
  plans[s]=withTrades(p,seed[s])
 }
 return {...d,plans}
}
// The same amount-based order can arrive as exact USD/price in the journal
// and as rounded fractional shares in the broker's execution record.
export function sameOrderSize(a:{units:number;paid:number},units:number,paid:number,rounding=0){
 const diff=Math.abs(a.units-units)
 return diff<1e-9||diff<=rounding&&Math.round(a.paid*100)===Math.round(paid*100)
}
export function recordBuy(d:Data,s:SymbolETF,item:Execution){
 const p=d.plans[s],trades=p.trades||[],t=execution.parse(item)
 if(t.round!==(p.round??1)||t.slot<1)throw Error("请核对加仓档位。")
 if(trades.some(x=>x.date===t.date&&brokerLabel(x.account)===brokerLabel(t.account)&&x.price===t.price&&sameOrderSize(x,t.units,t.paid,.0001)))throw Error("已有相同成交，请在成交明细中核对。")
 let next=d
 if(!t.included){
  const matches=d.positions.filter(x=>x.ticker===s&&brokerLabel(x.account)===brokerLabel(t.account))
  if(matches.length!==1)throw Error("请先核对该账户的持仓。")
  const old=matches[0],units=old.units+t.units
  next=markEdit(d,{...d,positions:d.positions.map(x=>x===old?{...x,units,cost:(old.cost*old.units+t.price*t.units)/units}:x)})
 }
 return {...next,plans:{...d.plans,[s]:withTrades(p,[...trades,t])}}
}

export function levelTotals(p:Plan){
 const totals=levels.VOO.map(()=>({count:0,paid:0}))
 for(const t of p.trades??[]){
  if(t.slot<=0)continue
  const row=totals[t.slot-1]
  row.count++
  row.paid+=Math.round(t.paid*100)
 }
 return totals.map(row=>({...row,paid:row.paid/100}))
}

export const bookSchema=z.array(z.tuple([code,date,str,positive,positive,positive,z.union([z.literal(0),z.literal(1)]),z.boolean()])).max(3000)
export type Book=z.infer<typeof bookSchema>
// Private historical records are read-only and never enter a portfolio backup.
export const closedArchiveSchema=z.object({
 trades:bookSchema,confirmed:incomeSource,featured:z.array(code).max(100)
})
export type ClosedArchive=z.infer<typeof closedArchiveSchema>
export const annualSeedSchema=z.object({
 trades:bookSchema,income:incomeSource,
 // Missing opening lots are metadata, never zero-cost trades.
 gaps:z.array(z.tuple([z.string().regex(/^\d{4}$/),code,positive])).max(500)
})
export type AnnualSeed=z.infer<typeof annualSeedSchema>
export const knownFunds=new Set("VOO QQQM SMH SGOV QQQ VTI SPY IVV VT BND SCHD TLT".split(" "))
export function securityHistory(book:Book,plans:Data["plans"],symbol:string,account?:string){
 const ticker=shareClass(symbol)
 const trades=ticker==="VOO"||ticker==="QQQM"?[...(plans[ticker].trades??[])]:[]
 const records=book.filter(r=>shareClass(r[0])===ticker).map(([,date,broker,units,price,paid,sell,transfer])=>{
  const i=sell||transfer?-1:trades.findIndex(t=>t.date===date&&brokerName(t.account)===brokerName(broker)&&t.price===price&&sameOrderSize(t,units,paid,.0001))
  const match=i<0?undefined:trades.splice(i,1)[0]
  const slot=match?.originalSlot??match?.slot
  return {date,broker,units,price,paid,sell,transfer,slot}
 })
 for(const t of trades)records.push({...t,slot:t.originalSlot??t.slot,broker:t.account,sell:0,transfer:false})
 return records.filter(t=>!account||brokerName(account)===brokerName(t.broker)).sort((a,b)=>b.date.localeCompare(a.date))
}

export function affectedCompanies(items:Pos[],look:Data["look"],kind:Pos["kind"],ticker:string){
 // For an ETF not yet held, a zero-value row exposes its weights without
 // adding a cent. Keep any existing direct or indirect exposure as the base.
 const source=kind==="指数基金"&&!items.some(x=>x.ticker===ticker)?
  [...items,{id:"preview",ticker,name:ticker,kind,account:"",units:1,cost:0,price:0}]:items
 const base=exposure(source,look).rows
 if(kind==="个股"&&!base.some(row=>row.ticker===issuerTicker(ticker)))
  base.push({ticker:issuerTicker(ticker),value:0,direct:0,indirect:0,via:[],shares:[]})
 return base.map(x=>{
  const weight=kind==="个股"?Number(issuerTicker(ticker)===x.ticker):sum(x.via.filter(p=>p.fund===ticker),p=>p.weight)/100
  return {...x,weight}
 }).filter(x=>x.weight>0).sort((a,b)=>b.weight-a.weight).slice(0,5)
}
