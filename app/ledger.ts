import {accountAllocations,isUnassigned,brokerLabel,fmt,market,securityHistory,shareClass,sum,symbols,today,usd,
 type Activity,type Data,type IncomeEvent} from "./model"
import {annualHistory,annualSources,type AnnualInputs} from "./annual"
import {changeOf,combinedBook,describe,sameFill} from "./journal"
import {cashLeg} from "./revise"
import {flowOf,mergeEntries,positionAttribution} from "./returns"

export type Row={
 date:string;account:string;other?:string;ticker:string;amount:number;type:string
 units?:number;price?:number;note?:string;entry?:Activity
 settlement?:IncomeEvent;editableIncome?:boolean
}
export const actionName={buy:"买入",sell:"卖出",deposit:"存入",withdraw:"取出",transfer:"互转"}
export const dateKey=(d:string)=>d.slice(0,7)
export const yearKey=(d:string)=>d.slice(0,4)
export const cents=(v:number)=>Math.sign(v)*Math.round((Math.abs(v)+1e-10)*100)
export const total=(rows:Row[],type:string)=>sum(rows.filter(r=>r.type===type),r=>cents(r.amount))/100
export const accountMatch=(r:Row,account:string)=>!account||r.account===account||r.other===account
export function recordsInScope(rows:Row[],account:string,code:string,kind:string,year:string){
 return rows.filter(r=>accountMatch(r,account)&&(!code||shareClass(code)===r.ticker)&&r.date.startsWith(year)&&
  (!kind||kind===r.type||(kind==="清仓盈亏"&&r.settlement&&flowOf(r.settlement)==="closed")))
}
export function recordMonth(shown:Row[],year:string,filtered:boolean,now=today()){
 if(filtered&&shown.length)return dateKey(shown[0].date) // ledger sorts most recent first
 return year&&year!==yearKey(now)?year+"-12":dateKey(now)
}
export function subtotal(rows:Row[],kind:string){
 if(!rows.length)return null
 if(kind==="清仓盈亏")return sum(rows,r=>r.settlement?.[4]??0)/100
 return total(rows,kind)
}
const distinct=(values:string[])=>[...new Set(values)].sort()
export function dayCells(month:string){
 const start=new Date(month+"-01T00:00:00Z")
 const offset=(start.getUTCDay()+6)%7
 const end=new Date(start);end.setUTCMonth(start.getUTCMonth()+1,0)
 return Array.from({length:offset+end.getUTCDate()},(_,i)=>i<offset?"":month+"-"+String(i-offset+1).padStart(2,"0"))
}

// Read primary and archive data with the same precedence as realized income.
// Consume at most one local entry per fill, including rounded fractional fills.
export function ledger(input:AnnualInputs){
 const {data}=input
 const {trades:raw,cash}=annualSources(input)
 const journal=data.journal??[],open=new Set(journal)
 const book=combinedBook(raw,journal)??[]
 const rows:Row[]=[]
 const codes=distinct([...book.map(t=>shareClass(t[0])),...symbols])
 const localByDay=new Map<string,Activity[]>()
 for(const t of journal){
  if(t.kind==="现金"){
   rows.push({date:t.date,account:brokerLabel(t.account),other:t.other&&brokerLabel(t.other),
    ticker:"USD",type:actionName[t.action],amount:t.paid,entry:t})
   continue
  }
  const key=shareClass(t.ticker)+":"+t.date
  localByDay.set(key,[...localByDay.get(key)??[],t])
 }
 for(const ticker of codes){
  for(const t of securityHistory(book,data.plans,ticker)){
   const entry=localByDay.get(ticker+":"+t.date)?.find(r=>open.has(r)&&sameFill(r,[ticker,t.date,t.broker,t.units,t.price,t.paid,t.sell?1:0,t.transfer]))
   if(entry)open.delete(entry)
   const tag=t.transfer?"资金迁移":t.slot===-2?"定投":t.slot===-1?"档外加仓":t.slot&&t.slot>0?"第 "+t.slot+" 档":""
   const note=[tag,entry&&describe(entry)].filter(Boolean).join(" · ")
   rows.push({date:t.date,ticker,account:brokerLabel(t.broker),units:t.units,price:t.price,amount:t.paid,
    type:t.sell?"卖出":"买入",note,entry})
  }
 }
 // Keep a confirmed exit attached to its sale. It is never a second trade.
 const manual=new Set(mergeEntries(input.income,data.entries).extras)
 for(const settlement of cash.values()){
  const [date,symbol,broker,kind,amount]=settlement
  const ticker=shareClass(symbol),account=brokerLabel(broker)
  const linked=kind!=="dividend"&&rows.find(t=>t.type==="卖出"&&t.date===date&&t.ticker===ticker&&t.account===account)
  const editableIncome=manual.has(settlement)
  if(linked){linked.settlement=settlement;linked.editableIncome=editableIncome;continue}
  rows.push({date,ticker,account,amount:amount/100,type:kind==="dividend"?"股息":"清仓盈亏",settlement,editableIncome,
   note:kind==="dividend"?"实收股息":kind==="transfer"?"迁移清仓":"仅记录清仓盈亏"})
 }
 rows.sort((a,b)=>b.date.localeCompare(a.date)||a.ticker.localeCompare(b.ticker))
 const accounts=[...new Set([...accountAllocations(data.positions).map(x=>x.name),...rows.flatMap(r=>r.other?[r.account,r.other]:[r.account]).filter(a=>!isUnassigned(a))])]
 const years=distinct([today(),...rows.map(r=>r.date),...data.snapshots.map(s=>s.date)].map(yearKey)).reverse()
 return {raw,rows,accounts,years,codes:distinct(rows.map(r=>r.ticker)),book,cash}
}

export type CapitalDay={date:string;added:number;removed:number;extra:number;unknown:boolean;events:Activity[]}
// A legacy net movement cannot establish gross deposits and withdrawals.
// Count verified cash legs first, then apply only the unexplained difference.
export function capital(data:Data,year=""){
 const map=new Map<string,CapitalDay>()
 function day(date:string){
  const row:CapitalDay=map.get(date)??{date,added:0,removed:0,extra:0,unknown:false,events:[]}
  map.set(date,row)
  return row
 }
 for(const t of data.journal??[]){
  if(!t.posted.startsWith(year))continue
  const delta=cents(changeOf(t))
  if(!delta)continue
  const r=day(t.posted)
  if(delta>0)r.added+=delta
  else r.removed-=delta
  r.events.push(t)
 }
 data.snapshots.forEach((s,i)=>{
  if(!s.date.startsWith(year))return
  const r=day(s.date)
  if(s.needsFlow||s.flow===undefined&&i>0){r.unknown=true;return}
  if(s.flow!==undefined)r.extra=cents(s.flow)-(r.added-r.removed)
 })
 const all=[...map.values()].sort((a,b)=>b.date.localeCompare(a.date))
 const days=all.filter(r=>r.added||r.removed||r.extra||r.unknown)
 const added=sum(all,r=>r.added),removed=sum(all,r=>r.removed),extra=sum(all,r=>r.extra)
 return {days,added:added/100,removed:removed/100,extra:extra/100,net:(added-removed+extra)/100,
  from:all.at(-1)?.date,unknown:all.filter(r=>r.unknown).length,adjusted:all.some(r=>r.extra!==0),
  known:all.some(r=>r.events.length||r.extra)}
}
export type Finding={name:string;state:string;notes:string[];ok:boolean}
const near=(v:number,w:number)=>Math.abs(v-w)<1e-7
export function audit(input:AnnualInputs,result:ReturnType<typeof ledger>){
 const {data,income,archive,seed}=input
 const {book,cash,rows}=result
 const list:Finding[]=[]
 function add(name:string,normal:string,issues:string[],extra:string[]=[]){
  list.push({name,ok:!issues.length,state:issues.length?issues.length+" 项说明":normal,notes:[...issues,...extra]})
 }
 const source=mergeEntries(income,data.entries)
 const health=positionAttribution(data.positions,book,data.plans,[...cash.values()])
 const sizes:string[]=[],costs:string[]=[],extras:string[]=[]
 let checked=0
 for(const group of health.rows){
  const key=group.ticker+" · "+brokerLabel(group.account)
  if(!group.known)costs.push(key+" 缺少持仓成本。")
  const events=rows.filter(r=>r.account===brokerLabel(group.account)&&r.ticker===group.ticker&&r.units).reverse()
  const lastExit=[...cash.values()].filter(e=>e[3]!=="dividend"&&shareClass(e[1])===group.ticker&&brokerLabel(e[2])===brokerLabel(group.account)).map(e=>e[0]).sort().at(-1)
  const cycle=events.filter(e=>!lastExit||e.date>lastExit)
  const net=sum(cycle,e=>e.type==="买入"?e.units!:-e.units!)
  if(group.brokerUnits){extras.push(key+" 采用券商确认的份额，保留 0.0001 股差异。");continue}
  if(!cycle.length||Math.abs(net-group.units)>1e-8){
   sizes.push(key+" "+(!cycle.length?"只有持仓，没有本轮逐笔记录。":"持仓 "+fmt(group.units,10,0)+"，本轮流水净额 "+fmt(net,10,0)+"。可能缺少期初或迁移记录。"))
   continue
  }
  if(!group.known)continue
  let units=0,base=0,partial=false
  for(const r of cycle){
   if(r.type==="买入"){base+=r.amount;units+=r.units!}
   else if(units+1e-8<r.units!||units<=0){partial=true;break}
   else{units-=r.units!;base=units<1e-8?0:base*units/(units+r.units!)}
  }
  if(partial||units<=0){costs.push(key+" 缺少前序成交，未推算均价。");continue}
  checked++
  if(Math.abs(group.cost-base/units)>.010001)costs.push(key+" 持仓均价 "+usd(group.cost)+"，按成交加权 "+usd(base/units)+"。券商成本算法可能不同。")
 }
 add("持仓与成交",health.rows.length?"数量一致":"暂无持仓",sizes,extras)
 add("持仓成本",checked?checked+" 项相符":"资料不足",costs,["仅对本轮成交数量完整的持仓核算均价，允许每股 0.01 美元的舍入差异。"])
 const balances=new Map<string,number>(),chains=new Map<string,[number,number]>(),invalid=new Set<string>()
 const records=data.journal??[]
 for(const t of records){
  const broker=brokerLabel(t.account),key=t.ticker+" · "+broker
  if(t.before){
   const [units,cost]=t.before,prior=chains.get(key)
   if(prior&&(!near(units,prior[0])||!near(cost,prior[1])))invalid.add(key+" 录入前的数量或成本有独立调整。")
   const after=units+(t.action==="buy"?t.units:-t.units)
   if(after< -1e-9)invalid.add(key+" 卖出超出原持仓。")
   if(t.action==="sell"&&t.average!==undefined&&!near(t.average,cost))invalid.add(key+" 卖出时的成本记录不一致。")
   chains.set(key,[after,after<1e-10?0:t.action==="sell"?cost:(units*cost+t.paid)/after])
  }
  if(t.cashBefore)for(const [i,a] of [t.account,t.other].entries()){
   if(!a)continue
   const name=brokerLabel(a),balance=balances.get(name)
   if(balance!==undefined&&!near(t.cashBefore[i],balance))invalid.add(name+" 现金余额有独立调整。")
   balances.set(name,t.cashBefore[i]+cashLeg(t,a))
  }
 }
 for(const [key,[units,cost]] of chains){
  const pos=data.positions.find(p=>shareClass(p.ticker)+" · "+brokerLabel(p.account)===key)
  if(!near(pos?.units??0,units)||!near(pos?.cost??0,cost))invalid.add(key+" 当前持仓与最近入账结果不同。")
 }
 for(const [name,amount] of balances){
  if(!near(amount,sum(data.positions.filter(p=>p.kind==="现金"&&brokerLabel(p.account)===name),market)))invalid.add(name+" 余额与现金流水不符。")
 }
 for(const s of data.snapshots){
  if(s.needsValue)invalid.add(s.date+" 缺少更正所需的当日估值。")
  if(s.accounts&&Math.abs(sum(s.accounts,r=>r[1])-s.total)>.005)invalid.add(s.date+" 账户金额之和与快照不符。")
 }
 const last=data.snapshots.at(-1)
 if(last&&last.date===data.asOf&&Math.abs(last.total-sum(data.positions,market))>.005)invalid.add(last.date+" 最新快照与持仓总额不符。")
 const flows=capital(data)
 if(flows.unknown)invalid.add(flows.unknown+" 期买卖或旧现金记录不完整。")
 if(flows.adjusted)invalid.add("部分快照手动调整过金额。")
 add(data.journal?.some(t=>t.kind==="现金"||t.funding==="cash")?"旧现金记录与快照":"买卖与持仓快照",data.snapshots.length?"金额一致":"暂无快照",[...invalid],["仅核对站内数据，不会更改券商余额或已存快照。"])
 const history=annualHistory({...input,book,account:undefined}),incomeNotes:string[]=[]
 if(!income||!input.book||!archive||!seed)incomeNotes.push("部分历史来源未载入。")
 if(source.conflicts.length)incomeNotes.push(source.conflicts.length+" 笔收益与原始记录不一致。")
 const missing=history.gaps.length+history.rows.filter(r=>r.cents===null).length
 if(missing)incomeNotes.push(missing+" 笔缺少完整成本或确认金额，未作盈利计算。")
 const dividends=sum(rows.filter(r=>r.type==="股息"),r=>cents(r.amount))
 if(dividends!==sum(history.rows.filter(r=>r.bucket==="实收股息"),r=>r.cents??0))incomeNotes.push("股息流水与年度收益合计不符。")
 const sales=history.rows.filter(r=>r.estimated&&r.prior===undefined&&r.fills.length&&r.cents!==null)
 for(const sale of sales){
  const local=records.filter(t=>t.action==="sell"&&t.date===sale.date&&t.ticker===sale.ticker&&brokerLabel(t.account)===sale.account)
  if(local.length===sale.fills.length&&local.every(t=>t.average!==undefined)&&Math.abs(sum(local,t=>cents(t.paid-t.units*t.average!))-sale.cents!)>1)
   incomeNotes.push(sale.date+" "+sale.ticker+" 的卖出估算与记录均价有差异。")
 }
 add("已实现收益",history.rows.length?"未发现差异":"暂无记录",incomeNotes,["对照实收股息和可还原成本的卖出记录，不计浮动盈亏。"])
 return list
}


export function floating(data:Data,result:ReturnType<typeof ledger>,account=""){
 const events=[...result.cash.values()]
 const items=data.positions.filter(p=>!account||brokerLabel(p.account)===account)
 const lots=positionAttribution(items,result.book,data.plans,events).rows.map(g=>{
  const broker=brokerLabel(g.account)
  const row=(amount:number|null,note="")=>({broker,ticker:g.ticker,amount,note})
  if(!(g.price>0))return row(null,"缺少行情")
  if(g.problem)return row(null,g.note)
  if(!g.reduced)return row(g.pnl)
  const last=events.filter(e=>e[3]!=="dividend"&&shareClass(e[1])===g.ticker&&brokerLabel(e[2])===broker).map(e=>e[0]).sort().at(-1)
  const cycle=securityHistory(result.book,data.plans,g.ticker,g.account).filter(t=>!last||t.date>last).sort((a,b)=>a.date.localeCompare(b.date))
  let units=0,basis=0
  for(const t of cycle){
   if(t.sell){
    if(units<=0||units+1e-8<t.units)return row(null,"缺少期初成交")
    basis*=Math.max(0,1-t.units/units)
    units=Math.max(0,units-t.units)
   }else{basis+=t.paid;units+=t.units}
  }
  if(!units||!basis||Math.abs(units-g.units)>1e-8&&!g.brokerUnits)return row(null,"成交资料不完整")
  return row(g.value-basis*g.units/units,"减仓后按移动平均成本估算")
 })
 const grouped=new Map<string,typeof lots>()
 for(const r of lots)grouped.set(r.ticker,[...grouped.get(r.ticker)??[],r])
 const rows=Array.from(grouped.values(),parts=>{
  if(parts.length===1)return parts[0]
  const valid=parts.filter(r=>r.amount!==null)
  const note=valid.length!==parts.length?(valid.length?"仅计资料完整的账户":"资料不足"):
   [...new Set(parts.map(r=>r.note).filter(Boolean))].join(" · ")
  return {ticker:parts[0].ticker,broker:parts.length+" 个账户合计",note,
   amount:valid.length?sum(valid,r=>r.amount!):null}
 }).sort((a,b)=>(b.amount??-Infinity)-(a.amount??-Infinity))
 const known=lots.filter(r=>r.amount!==null)
 return {rows,missing:lots.length-known.length,net:known.length?sum(known,r=>r.amount!):null}
}
