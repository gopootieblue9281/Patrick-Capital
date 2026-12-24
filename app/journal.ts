import {activity,accountAllocations,adjustPlan,brokerLabel,marked,market,sameOrderSize,shareClass,symbols,today,withTrades,
 type Activity,type Book,type Data,type Pos} from "./model"

export type Funding=Activity["funding"]
export type Action=Activity["action"]
export type TradeInput=Pick<Activity,"action"|"account"|"date"|"ticker"|"kind"|"units"|"price"|"paid"|"funding"|"other">&{
 name?:string;slot?:number;quote?:number;id:string
}
const cashRound=(n:number)=>Math.round((n+Number.EPSILON)*100)/100
const same=(a:string,b:string)=>brokerLabel(a)===brokerLabel(b)
export const tradingDay=(crypto:boolean)=>crypto?today():new Intl.DateTimeFormat("sv-SE",{timeZone:"America/New_York"}).format(new Date())
export const cashAt=(data:Data,account:string)=>data.positions.reduce((v,p)=>v+(p.kind==="现金"&&same(p.account,account)?market(p):0),0)
export const accountList=(d:Data)=>accountAllocations(d.positions).map(a=>a.account)
export const describe=(t:Activity)=>t.action==="deposit"?"存入现金":t.action==="withdraw"?"取出现金":t.action==="transfer"?"账户间划转":
 t.action==="buy"?(t.funding==="cash"?"使用已有现金":"组合外资金"):(t.funding==="cash"?"留在账户":"转出组合")
export const changeOf=(t:Activity)=>t.funding==="cash"?0:t.action==="buy"||t.action==="deposit"?t.paid:-t.paid
const fill=(t:Activity):Book[number]=>[t.ticker,t.date,t.account,t.units,t.price,t.paid,t.action==="sell"?1:0,false]
export const sameFill=(t:Activity,b:Book[number])=>shareClass(t.ticker)===shareClass(b[0])&&t.date===b[1]&&same(t.account,b[2])&&
 (t.action==="sell")===!!b[6]&&Math.abs(t.price-b[4])<1e-7&&
 sameOrderSize(t,b[3],b[5],t.action!=="buy"?0:t.kind==="指数基金"?.0001:t.kind==="数字资产"?1e-8:0)
export function combinedBook(book:Book|undefined,journal?:Activity[]){
 if(!journal?.length)return book
 const added=journal.filter(t=>t.kind!=="现金"&&!book?.some(b=>sameFill(t,b))).map(fill)
 return added.length?[...book??[],...added]:book
}

export function moveCash(positions:Pos[],account:string,amount:number,id:string){
 const rows=positions.filter(p=>p.kind==="现金"&&same(p.account,account))
 if(rows.length>1)throw Error("该账户有多条现金记录，请先合并余额。")
 const cash=rows[0]
 const balance=Number(((cash?.units||0)+amount).toFixed(10))
 if(balance<0)throw Error("这个账户在首页记录的现金不足。若钱来自组合外，请选「组合外资金」。")
 if(!balance)return positions.filter(p=>p!==cash)
 if(cash)return positions.map(p=>p===cash?{...p,units:balance}:p)
 return positions.concat({account,id,ticker:"USD",name:"美元现金",kind:"现金",units:balance,price:1,cost:1})
}

// Apply a user-reported execution once, in the same versioned save as the
// positions, optional strategy classification and the day's net cash movement.
export function postActivity(d:Data,input:TradeInput,imported?:Book):Data{
 const {name,quote,slot,...fields}=input
 const parsed=activity.safeParse({...fields,posted:today()})
 if(!parsed.success||input.paid<.01||Math.abs(input.paid-cashRound(input.paid))>1e-7)
  throw Error("请核对账户、日期、成交价、数量和实际金额。")
 const t=parsed.data, cash=t.kind==="现金",buy=t.action==="buy",stock=t.kind==="个股"
 if(!cash&&t.date>tradingDay(t.kind==="数字资产"))throw Error("成交日期不能晚于今天。")
 if(stock&&buy&&!Number.isSafeInteger(t.units))throw Error("个股请填写整股买入数量。")
 if(t.kind==="数字资产"&&t.ticker!=="BTC"||t.ticker==="BTC"&&t.kind!=="数字资产")throw Error("数字资产仅支持 BTC。")
 if(t.ticker==="USDT")throw Error("请用现金余额记录资金，不要把 USDT 记为股票。")
 if(cash||t.funding==="cash")t.cashBefore=[cashAt(d,t.account),t.other?cashAt(d,t.other):0]
 const journal=d.journal??[]
 if(journal.some(r=>r.id===t.id))throw Error("这笔记录已经保存。")
 const symbol=symbols.find(s=>s===t.ticker)
 if(symbol&&t.kind!=="指数基金")throw Error("VOO 和 QQQM 请选择指数基金。")
 if(slot&&(!symbol||!buy||!Number.isInteger(slot)||slot<1||slot>5))throw Error("请检查加仓档位。")
 if(!cash){
  const old=journal.some(r=>r.kind!=="现金"&&sameFill(t,fill(r)))
  const tier=buy&&symbol&&d.plans[symbol].trades?.some(r=>sameFill(t,[symbol,r.date,r.account,r.units,r.price,r.paid,0,false]))
  if(old||tier||imported?.some(row=>sameFill(t,row)))throw Error("已有相同成交，持仓和资金未重复计入。")
 }
 let positions=d.positions
 let plans=d.plans
 if(cash){
  positions=moveCash(positions,t.account,t.action==="deposit"?t.paid:-t.paid,t.id)
  if(t.action==="transfer")positions=moveCash(positions,t.other!,t.paid,t.id)
 }else{
  const security=positions.filter(p=>shareClass(p.ticker)===shareClass(t.ticker))
  if(security.some(p=>p.kind!==t.kind))throw Error("资产类别与现有持仓不一致。")
  const matches=security.filter(p=>same(p.account,t.account))
  if(matches.length>1)throw Error("该账户有多条相同持仓，请先核对。")
  const old=matches[0]
  t.before=[old?.units??0,old?.cost??0]
  if(buy){
   const units=Number(((old?.units||0)+t.units).toFixed(12))
   if(units<1e-12)throw Error("成交数量过小，请核对。")
   const cost=((old?old.units*old.cost:0)+t.paid)/units
   if(old)positions=positions.map(p=>p===old?{...old,units,cost}:p)
   else {
    const prior=security[0]
    const price=prior?.price??quote??t.price
    const pos:Pos={id:t.id,ticker:prior?.ticker??t.ticker,name:prior?.name||name?.trim()||t.ticker,
     price,referenceDate:prior?.referenceDate,quoteTime:prior?.quoteTime,kind:t.kind,account:t.account,units,cost}
    positions=[...positions,pos]
    if(symbol&&!d.plans[symbol].price)plans={...plans,[symbol]:adjustPlan(plans[symbol],price,plans[symbol].high)}
   }
   if(slot&&symbol){
    const p=plans[symbol]
    plans={...plans,[symbol]:withTrades(p,[...p.trades??[],{date:t.date,account:t.account,units:t.units,price:t.price,
     paid:t.paid,round:p.round??1,slot,included:true,activityId:t.id}])}
   }
  }else{
   if(!old||t.units>old.units+1e-12)throw Error("卖出数量超过该账户当前持仓。")
   const remaining=Number((old.units-t.units).toFixed(12))
   if(old.cost>0)t.average=old.cost
   t.closed=remaining<=0
   if(t.closed)t.exitPos=old
   positions=t.closed?positions.filter(p=>p!==old):positions.map(p=>p===old?{...p,units:remaining}:p)
  }
  if(t.funding==="cash")positions=moveCash(positions,t.account,buy?-t.paid:t.paid,t.id+"-usd")
 }
 const next=marked({...d,positions,plans,journal:[...journal,t]})
 const snap=next.snapshots.at(-1)!
 // A pending correction on the same day must not be cleared by an unrelated fill.
 if(snap.flow===undefined&&next.snapshots.length>1)snap.needsFlow=true
 snap.flow=cashRound((snap.flow??0)+changeOf(t))
 return next
}
