import {type Book,type Data,type ClosedArchive,type IncomeSource,brokerLabel,shareClass,ratio,sum} from "./model"
import {mergeEntries} from "./returns"
import {sectorOf} from "./sectors"

export type ClosedStock={
 ticker:string;trades:Book;opened:string;closed:string;units:number
 cost:number;proceeds:number;profit:number;rate:number;confirmed:boolean
}
const key=(symbol:string,account:string)=>JSON.stringify([shareClass(symbol),brokerLabel(account)])
const epsilon=1e-8

// The private archive covers completed cycles only. A broker export can omit
// older lots, or include the very same fills. Never append two overlapping sets.
function archiveTrades(book:Book,archive?:ClosedArchive){
 if(!archive)return book
 const through=new Map<string,string>()
 for(const [symbol,day,account] of archive.trades){
  const id=key(symbol,account)
  if(day>(through.get(id)??""))through.set(id,day)
 }
 return [...archive.trades,...book.filter(([symbol,day,account])=>day>(through.get(key(symbol,account))??""))]
}

function summarize(ticker:string,trades:Book,posted:Map<string,number>):ClosedStock{
 const buys=trades.filter(t=>!t[6]),sales=trades.filter(t=>t[6])
 const cost=sum(buys,t=>t[5]),proceeds=sum(sales,t=>t[5])
 // A recorded exit is a replacement for the trade difference, never an addition.
 const openLots=new Map<string,number>()
 const exits:(number|undefined)[]=[]
 for(const t of trades){
  const broker=brokerLabel(t[2])
  const balance=(openLots.get(broker)??0)+(t[6]?-t[3]:t[3])
  openLots.set(broker,balance)
  if(t[6]&&Math.abs(balance)<epsilon)exits.push(posted.get(key(ticker,broker)+t[1]))
 }
 const confirmed=exits.length>0&&exits.every(n=>n!==undefined)
 const profit=confirmed?sum(exits,n=>n??0)/100:Math.round((proceeds-cost)*1e8)/1e8
 return {ticker,trades,opened:buys[0][1],closed:sales[sales.length-1][1],units:sum(buys,t=>t[3]),
  cost,proceeds,profit,rate:ratio(profit,cost),confirmed}
}

export function closedStocks(data:Data,book?:Book,income?:IncomeSource,archive?:ClosedArchive,account?:string){
 const held=new Set(data.positions.map(p=>shareClass(p.ticker)))
 const posted=new Map<string,number>()
 const transfers=new Set<string>()
 const entries=mergeEntries(income,data.entries).rows
 for(const [date,symbol,broker,kind,cents] of [...(archive?.confirmed.rows??[]),...entries]){
  const id=key(symbol,broker)+date
  if(kind==="closed")posted.set(id,cents)
  if(kind==="transfer")transfers.add(id)
 }
 const tickers=new Map<string,Book>()
 for(const t of archiveTrades(book??[],archive)){
  const ticker=shareClass(t[0])
  if(held.has(ticker)||ticker==="BTC"||sectorOf(ticker)==="行业待识别"&&!data.journal?.some(r=>r.kind==="个股"&&shareClass(r.ticker)===ticker))continue
  const rows=tickers.get(ticker)??[]
  rows.push(t)
  tickers.set(ticker,rows)
 }
 const complete:ClosedStock[]=[]
 for(const [ticker,rows] of tickers){
  if(rows.some(t=>t[7]||transfers.has(key(ticker,t[2])+t[1])))continue
  rows.sort((a,b)=>a[1].localeCompare(b[1])||a[6]-b[6])
  const balances=new Map<string,number>()
  const cycles:ClosedStock[]=[]
  let cycle:Book=[],invalid=false
  for(const t of rows){
   const broker=brokerLabel(t[2])
   const units=(balances.get(broker)??0)+(t[6]?-t[3]:t[3])
   if(units < -epsilon){invalid=true;break}
   if(Math.abs(units)<epsilon)balances.delete(broker)
   else balances.set(broker,units)
   cycle.push(t)
   // Account filters apply only after the symbol is flat at every broker.
   if(!balances.size&&t[6]){
    const scoped=account?cycle.filter(r=>brokerLabel(r[2])===brokerLabel(account)):cycle
    if(scoped.some(r=>!r[6])&&scoped.some(r=>r[6]))cycles.push(summarize(ticker,scoped,posted))
    cycle=[]
   }
  }
  if(!invalid&&!balances.size)complete.push(...cycles)
 }
 complete.sort((a,b)=>b.closed.localeCompare(a.closed)||a.ticker.localeCompare(b.ticker))
 return complete
}
