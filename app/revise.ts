import {activity,brokerLabel,marked,schema,shareClass,symbols,today,withTrades,
 type Activity,type Book,type Data,type Execution,type Pos,type Snapshot} from "./model"
import {cashAt,changeOf,moveCash,sameFill,tradingDay} from "./journal"

const ticker=(t:Pos|Activity)=>shareClass(t.ticker)
const unit=(n:number)=>Number(n.toFixed(12))
const money=(n:number)=>Number(n.toFixed(2))
const same=(a:string,b:string)=>brokerLabel(a)===brokerLabel(b)
const isAsset=(a:Pos|Activity,b:Activity)=>ticker(a)===ticker(b)&&same(a.account,b.account)
const signed=(t?:Activity)=>!t||t.kind==="现金"?0:t.action==="buy"?t.units:-t.units
const conflict="期间持仓或成本有过单独调整，无法安全重算。请先核实持仓。"
const epsilon=1e-9
const near=(a:number,b:number)=>Math.abs(a-b)<1e-7
export function cashLeg(t:Activity|undefined,account:string){
 if(!t)return 0
 if(t.other&&same(account,t.other))return t.paid
 if(!same(t.account,account))return 0
 if(t.kind==="现金")return t.action==="deposit"?t.paid:-t.paid
 return t.funding==="cash"?(t.action==="buy"?-t.paid:t.paid):0
}
export function tierFor(d:Data,t:Activity){
 const s=symbols.find(s=>s===t.ticker)
 if(!s||t.action!=="buy")return
 return d.plans[s].trades?.find(r=>r.activityId?r.activityId===t.id:sameFill(t,[s,r.date,r.account,r.units,r.price,r.paid,0,false]))
}
function revisePlan(d:Data,t:Activity,next:Activity|undefined,slot?:number){
 const s=symbols.find(s=>s===t.ticker)
 if(!s||t.action!=="buy")return d.plans
 const current=d.plans[s],prior=tierFor(d,t)
 const target=slot??prior?.slot
 if(!prior&&!target)return d.plans
 const trades=(current.trades??[]).filter(r=>r!==prior)
 if(next&&target!==undefined&&(target!==0||slot===undefined)){
  if(target< -2||target>5||!Number.isInteger(target))throw Error("加仓档位无效。")
  const row:Execution={date:next.date,paid:next.paid,price:next.price,units:next.units,account:t.account,
   slot:target,activityId:t.id,included:true,round:prior?.round??current.round??1,
   originalSlot:target===prior?.slot?prior?.originalSlot:undefined}
  trades.push(row)
 }
 return {...d.plans,[s]:withTrades(current,trades)}
}
export type Change=Pick<Activity,"date"|"price"|"units"|"paid"|"funding">&{slot?:number}
function replacement(d:Data,old:Activity,patch:Change,imports:Book){
 const {date,price,units,paid,funding}=patch
 const check=activity.safeParse({...old,date,price,units,paid,funding})
 if(!check.success||money(paid)!==paid||paid<.01)throw Error("请核对金额、数量、价格和日期。成交日不能晚于原入账日。")
 const t=check.data
 if(t.kind==="现金")return t
 if(t.date>tradingDay(t.kind==="数字资产"))throw Error("成交日不能晚于今天。")
 if(t.kind==="个股"&&t.action==="buy"&&!Number.isSafeInteger(units))throw Error("买入个股请填整股。")
 const dup=d.journal?.some(r=>r.id!==t.id&&sameFill(t,[r.ticker,r.date,r.account,r.units,r.price,r.paid,r.action==="sell"?1:0,false]))
 const s=symbols.find(v=>v===t.ticker),prior=tierFor(d,old)
 if(dup||imports.some(row=>sameFill(t,row))||s&&d.plans[s].trades?.some(r=>r!==prior&&sameFill(t,[s,r.date,r.account,r.units,r.price,r.paid,0,false])))
  throw Error("已有相同成交，未重复计入。")
 return t
}

// Reverse only the affected asset in this broker. For old V37 entries we
// recover the original basis from paid amounts and the pre-sale average.
function replayAsset(d:Data,list:Activity[],start:number,old:Activity,next:Activity|undefined,quotes?:Record<string,number>){
 if(old.kind==="现金")return d.positions
 const rows=d.positions.filter(p=>isAsset(p,old))
 if(rows.length>1)throw Error(conflict)
 const current=rows[0]
 let units=current?.units??0,cost=current?.cost??0,base:Pos|undefined=current
 const latest=d.positions.find(p=>ticker(p)===ticker(old))
 for(let i=list.length-1;i>=start;i--){
  const t=list[i]
  if(!isAsset(t,old))continue
  const quantity=unit(units-signed(t))
  if(quantity<0||t.before&&Math.abs(t.before[0]-quantity)>1e-10)throw Error(conflict)
  if(t.action==="sell"){
   if(t.closed!==undefined&&t.closed!==(units===0))throw Error(conflict)
   const prior=t.before?.[1]??t.average??(units?cost:undefined)
   if(prior===undefined||units&&!near(prior,cost))throw Error(conflict)
   cost=prior
   if(!units)base=t.exitPos
  }else{
   const amount=units*cost-t.paid
   if(amount< -1e-6||!quantity&&Math.abs(amount)>1e-6)throw Error(conflict)
   cost=t.before?.[1]??(quantity?Math.max(0,amount/quantity):0)
   if(Math.abs(cost*quantity-amount)>1e-5)throw Error(conflict)
   if(!quantity)base=undefined
  }
  units=quantity
 }
 const oldMeta=base??current??list.slice(start).find(t=>isAsset(t,old)&&t.exitPos)?.exitPos
 const reference=latest??oldMeta
 function position(id:string):Pos{
  const price=latest?.price??quotes?.[old.ticker]??reference?.price??old.price
  return {id,ticker:reference?.ticker??old.ticker,name:reference?.name??old.ticker,kind:old.kind,
   account:current?.account??old.account,units,cost,price,referenceDate:reference?.price===price?reference.referenceDate:undefined,
   quoteTime:reference?.price===price?reference.quoteTime:undefined}
 }
 let id=base?.id??old.id
 for(let i=start;i<list.length;i++){
  const event=i===start?next:list[i]
  if(!event||!isAsset(event,old))continue
  const row:Activity={...event,before:[units,cost]}
  if(row.action==="buy"){
   if(!units)id=row.id
   const total=cost*units+row.paid
   units=unit(units+row.units)
   cost=total/units
  }else{
   if(row.units>units+1e-12)throw Error(row.date+" 的卖出将超过当时持仓。请先修正相应卖出记录。")
   row.average=cost>0?cost:undefined
   row.closed=unit(units-row.units)<=0
   row.exitPos=row.closed?{...(event.exitPos??position(id)),units,cost}:undefined
   units=Math.max(0,unit(units-row.units))
   if(!units)cost=0
  }
  list[i]=row
 }
 if(!units)return d.positions.filter(p=>p!==current)
 const restored=position(id)
 if(current)return d.positions.map(p=>p===current?{...current,units,cost}:p)
 return [...d.positions,restored]
}

function replayCash(d:Data,positions:Pos[],list:Activity[],start:number,old:Activity,next:Activity|undefined){
 for(const account of [old.account,old.other]){
  if(!account)continue
  const delta=money(cashLeg(next,account)-cashLeg(old,account))
  if(!delta)continue
  let balance=cashAt(d,account)
  for(let i=list.length-1;i>=start;i--){
   const t=d.journal![i],leg=cashLeg(t,account)
   if(!leg)continue
   balance=Number((balance-leg).toFixed(10))
   if(balance< -epsilon||t.cashBefore&&!near(balance,t.cashBefore[same(t.account,account)?0:1]))
    throw Error("现金余额曾被单独调整，无法安全重算。请先核实该账户的现金。")
  }
  for(let i=start;i<list.length;i++){
   const t=i===start&&!next?undefined:list[i]
   if(!t)continue
   const leg=cashLeg(t,account)
   if(!leg){
    if(i===start)list[i]={...t,cashBefore:undefined}
    continue
   }
   const pair:[number,number]=t.cashBefore?[...t.cashBefore]:[0,0]
   pair[same(t.account,account)?0:1]=Math.max(0,balance)
   list[i]={...t,cashBefore:pair}
   balance=Number((balance+leg).toFixed(10))
   if(balance< -epsilon)throw Error(t.date+" 的 "+brokerLabel(account)+" 现金将不足。请先修正相关交易。")
  }
  positions=moveCash(positions,account,delta,crypto.randomUUID())
 }
 return positions
}

function correctSnapshots(d:Data,old:Activity,next:Activity|undefined){
 const diff=unit(signed(next)-signed(old))
 const principal=money((next?changeOf(next):0)-changeOf(old))
 const cash=money(cashLeg(next,old.account)-cashLeg(old,old.account))
 const received=old.other?money(cashLeg(next,old.other)-cashLeg(old,old.other)):0
 if(!d.snapshots.some(s=>s.date===old.posted))throw Error("原入账日没有组合快照，无法自动修正。")
 return d.snapshots.map((s):Snapshot=>{
  if(s.date<old.posted)return s
  const row={...s}
  if(s.date===old.posted&&principal){
   if(row.flow===undefined)row.needsFlow=true
   row.flow=money((row.flow??0)+principal)
  }
  if(s.date===today()||(!diff&&!cash&&!received))return row
  const px=s.marks?.find(([code])=>code===ticker(old))?.[1]??
   (old.ticker==="VOO"?s.etf?.voo:old.ticker==="QQQM"?s.etf?.qqqm:undefined)
  if(diff&&!px)return {...row,needsValue:true}
  const increase=cash+diff*(px??0)
  const total=s.total+increase+received
  if(total< -epsilon)return {...row,needsValue:true}
  if(s.accounts){
   const values=new Map(s.accounts.map(([a,v])=>[brokerLabel(a),v]))
   for(const [name,amount] of [[old.account,increase],[old.other,received]] as const){
    if(!name||!amount)continue
    const key=brokerLabel(name),value=(values.get(key)??0)+amount
    if(value< -epsilon)return {...row,needsValue:true}
    values.set(key,Math.max(0,value))
   }
   row.accounts=[...values].sort((a,b)=>b[1]-a[1])
  }
  if(s.lots){
   const lots=s.lots.slice()
   function adjust(account:string,symbol:string,quantity:number,price:number){
    if(!quantity)return
    const i=lots.findIndex(([a,k])=>same(a,account)&&k===symbol)
    const n=unit((lots[i]?.[2]??0)+quantity)
    if(i>=0)lots.splice(i,1)
    if(n>0)lots.push([account,symbol,n,price])
   }
   if(diff)adjust(old.account,ticker(old),diff,px!)
   adjust(old.account,"",cash,1)
   if(old.other)adjust(old.other,"",received,1)
   row.lots=lots.length<=350&&Math.abs(lots.reduce((v,r)=>v+r[2]*r[3],0)-total)<.005?lots:undefined
  }
  return {...row,total:Math.max(0,total)}
 })
}

// One optimistic vault write persists the whole correction. Never replay
// market updates, alter archived monthly wealth or modify the imported book.
export function revise(d:Data,id:string,patch:Change|null,imports:Book=[],quotes?:Record<string,number>){
 const list=[...d.journal??[]],start=list.findIndex(t=>t.id===id)
 if(start<0)throw Error("未找到可修改的站内记录。")
 const old=list[start]
 if(old.kind!=="现金"&&imports.some(b=>sameFill(old,b)))throw Error("该笔已在历史成交中，无法单独撤销。")
 const next=patch?replacement(d,old,patch,imports):undefined
 if(next&&next.date!==old.date&&list.some((t,i)=>isAsset(t,old)&&(i<start?t.date>next.date:i>start&&t.date<next.date)))
   throw Error("改期会改变该账户同一标的的成交顺序，请按先后顺序更正。")
 const prior=tierFor(d,old)
 const plans=revisePlan(d,old,next,patch?.slot)
 if(next&&old.kind==="现金")list[start]=next
 let positions=replayAsset(d,list,start,old,next,quotes)
 const snapshots=correctSnapshots(d,old,next)
 positions=replayCash(d,positions,list,start,old,next)
 if(!next)list.splice(start,1)
 const log={at:Date.now(),was:old,now:next?list[start]:undefined,tier:prior?.slot,toTier:next?(patch?.slot??prior?.slot):undefined}
 const result=marked({...d,positions,journal:list,plans,snapshots,revisions:[...d.revisions??[],log]})
 if(!schema.safeParse(result).success)throw Error("修改后数据不完整，未保存。")
 return result
}
