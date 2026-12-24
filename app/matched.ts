import {type Book,type Data,type Pos,type IncomeSource,brokerLabel,brokerName,shareClass,securityHistory,market,sum,knownFunds} from "./model"
import type {FeedState} from "./feed-types"
import type {ReplayInput,ReplayLeg,ReplayError} from "./benchmark"
import {mergeEntries,positionAttribution} from "./returns"
import {sectorOf} from "./sectors"

type Props={data:Data;book?:Book;income?:IncomeSource;feed:FeedState|null}
type Trade=ReturnType<typeof securityHistory>[number]
const epsilon=1e-8

// Transfers are included in the quantity reconciliation, but never become
// a second purchase with fresh cash. Keep individual broker ledgers separate.
function reconcile(symbol:string,positions:Pos[],trades:Trade[],brokerAdjustments:Set<string>,cleared:Set<string>,notes:Set<string>){
 const transfers=trades.filter(t=>t.transfer)
 if(transfers.length&&(!transfers.some(t=>t.sell)||!transfers.some(t=>!t.sell)))return "迁移记录不成对"
 const accounts=new Set([...positions.map(p=>brokerName(p.account)),...trades.map(t=>brokerName(t.broker))])
 for(const key of accounts){
  const held=sum(positions.filter(p=>brokerName(p.account)===key),p=>p.units)
  const ledger=trades.filter(t=>brokerName(t.broker)===key)
  let units=0
  for(const [i,t] of ledger.entries()){
   units+=t.sell?-t.units:t.units
   if(ledger[i+1]?.date===t.date)continue
   if(units< -epsilon){
    const roundedExit=t.transfer&&t.sell&&Math.abs(units+.0001)<epsilon&&cleared.has(JSON.stringify([key,symbol,t.date]))
    if(!roundedExit)return t.date+" 缺少期初股数或买入记录"
    notes.add(symbol+" 迁移时相差 0.0001 股，按已确认的清仓记录处理。")
    units=0
   }
  }
  if(Math.abs(held-units)<=epsilon)continue
  if(brokerAdjustments.has(JSON.stringify([key,symbol]))&&Math.abs(held-units-.0001)<epsilon){
   notes.add(symbol+" 的 0.0001 股差异沿用券商持仓。")
   continue
  }
  return "买卖股数与账户持仓不一致"
 }
}

// This is an investment sleeve, not the owner's deposit history. All regular
// purchases supply capital; sales withdraw the actual proceeds at that close.
export function tradeInputs({data,book,income,feed}:Props,includeFunds:boolean,only=""):ReplayInput|ReplayError{
 if(!book)return {error:"交易总表尚未载入，无法核对卖出和历史持仓。"}
 const end=feed?.date,prices=feed?.closes
 if(!end||!prices?.[end])return {error:"需要 VOO、QQQM 的历史收盘价。同步美股行情后再查看。",market:true}
 const securities=data.positions.filter(p=>p.kind==="个股"||p.kind==="指数基金")
 const symbols=new Set([...securities.map(p=>shareClass(p.ticker)),...book.filter(t=>t[0]!=="BTC").map(t=>shareClass(t[0]))])
 for(const s of ["QQQM","VOO"] as const)if(data.plans[s].trades?.length)symbols.add(s)
 const entries=mergeEntries(income,data.entries).rows
 const adjustments=new Set(positionAttribution(securities,book,data.plans,entries).rows.filter(x=>x.brokerUnits).map(x=>JSON.stringify([brokerName(x.account),x.ticker])))
 const cleared=new Set(entries.filter(e=>e[3]==="transfer").map(e=>JSON.stringify([brokerName(e[2]),shareClass(e[1]),e[0]])))
 const notes=new Set<string>(),included:string[]=[],omitted:string[]=[]
 const legs:ReplayLeg[]=[]
 const quote=(date:string)=>({day:date,voo:prices[date][0],qqqm:prices[date][1]})
 let actual=0,migrations=0
 for(const symbol of symbols){
  if(only&&only!==symbol)continue
  const positions=securities.filter(p=>shareClass(p.ticker)===symbol)
  const kind=positions[0]?.kind??(knownFunds.has(symbol)?"指数基金":sectorOf(symbol)!=="行业待识别"?"个股":undefined)
  if(!kind&&!includeFunds){omitted.push(symbol+" 历史类别不明");continue}
  if(!includeFunds&&kind!=="个股")continue
  const all=securityHistory(book,data.plans,symbol).sort((a,b)=>a.date.localeCompare(b.date)||a.sell-b.sell)
  const regular=all.filter(t=>!t.transfer)
  const fail=!regular.length?"缺少常规买入":reconcile(symbol,positions,all,adjustments,cleared,notes)
  if(fail){omitted.push(symbol+" "+fail);continue}
  const absent=regular.find(t=>t.date>end||!prices[t.date]||!prices[t.date].every(x=>x>0&&Number.isFinite(x)))
  if(absent){
   omitted.push(symbol+" "+absent.date+" "+(absent.date>end?"尚未收盘":"缺少当日基准价"))
   continue
  }
  if(positions.some(p=>feed.prices?.[p.ticker]!==p.price||feed.missing?.includes(p.ticker)||p.referenceDate&&p.referenceDate!==end)){
   omitted.push(symbol+" 期末行情未匹配");continue
  }
  included.push(symbol)
  actual+=sum(positions,market)
  migrations+=all.length-regular.length
  for(const t of regular){
   legs.push({date:t.date,label:symbol+(t.sell?" 卖出":" 买入")+" · "+brokerLabel(t.broker),amount:t.sell?-t.paid:t.paid,quote:quote(t.date)})
  }
 }
 if(!legs.length)return {error:omitted.length?"没有可完整比较的标的。"+omitted.join("，")+"。":"当前范围没有可比较的美股成交。",market:omitted.some(x=>/行情|基准价/.test(x))}
 if(omitted.length)notes.add("同一标的两边一并排除。"+omitted.join("，")+"。")
 legs.sort((a,b)=>a.date.localeCompare(b.date)||b.amount-a.amount)
 return {legs,actual,end,terminal:quote(end),symbols:included,migrations,notes:[...notes]}
}
