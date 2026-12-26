import {sectorOf} from "./sectors"
import {portfolioRisk,unknown,type Risk} from "./risk"
import {issuerTicker,brokerLabel,market,sum,shareClass,today,knownFunds,type Snapshot,type Data,type Pos,type Group,type AssetRecord} from "./model"
import {changeOf} from "./journal"
import {bucket} from "./composition"
import {cents,type Row} from "./ledger"

// Old backups can carry USD positions, old funding flags and internal transfers.
// Project them at read time. Never persist this projection over the original vault.
export function investmentView(raw:Data,cashByDate?:Map<string,number>):Data{
 const journal=raw.journal??[]
 if(!raw.positions.some(p=>p.kind==="现金")&&!journal.some(t=>t.kind==="现金"||t.funding==="cash")&&
  !raw.snapshots.some(s=>s.lots?.some(l=>!l[1])))return raw
 const money=new Map<string,number>()
 function add(a:string,n:number){const k=brokerLabel(a);money.set(k,(money.get(k)??0)+n)}
 for(const p of raw.positions)if(p.kind==="现金")add(p.account,market(p))
 const days=new Map<string,typeof journal>()
 for(const t of journal)days.set(t.posted,[...days.get(t.posted)??[],t])
 const snapshots:Snapshot[]=[]
 for(const row of raw.snapshots.slice().reverse()){
  if(row.lots){
   money.clear()
   for(const [a,t,n,v] of row.lots)if(!t)add(a,n*v)
  }
  const entries=days.get(row.date)??[]
  const remove=[...money.values()].reduce((a,b)=>a+b,0)
  cashByDate?.set(row.date,remove)
  const total=row.total-remove
  const accounts=row.accounts?.map(([a,n]):[string,number]=>[a,n-(money.get(brokerLabel(a))??0)])
  const invalid=total<-.005||[...money.values()].some(n=>n<-.005)||accounts&&(
    accounts.some(([,n])=>n<-.005)||Math.abs(sum(accounts,r=>r[1])-total)>.005)
  const correction=sum(entries,t=>(t.kind==="现金"?0:t.action==="buy"?t.paid:-t.paid)-changeOf(t))
  snapshots.push({...row,total:Math.max(0,total),accounts:accounts?.map(([a,n])=>[a,Math.max(n,0)]),
   lots:row.lots?.filter(l=>!!l[1]),needsValue:invalid||row.needsValue,
   flow:row.flow===undefined?undefined:Math.round((row.flow+correction)*100)/100})
  for(const t of entries.slice().reverse()){
   if(t.cashBefore){money.set(brokerLabel(t.account),t.cashBefore[0]);if(t.other)money.set(brokerLabel(t.other),t.cashBefore[1])}
   else if(t.kind==="现金"){
    add(t.account,t.action==="deposit"?-t.paid:t.paid)
    if(t.other)add(t.other,-t.paid)
   }else if(t.funding==="cash")add(t.account,t.action==="buy"?t.paid:-t.paid)
  }
 }
 return {...raw,positions:raw.positions.filter(p=>p.kind!=="现金"),snapshots:snapshots.reverse(),
  journal:journal.filter(t=>t.kind!=="现金").map(t=>({...t,funding:"external"}))}
}

export function legacyCashOn(raw:Data,date:string){
 const cashByDate=new Map<string,number>()
 const rows=raw.snapshots.some(r=>r.date===date)?raw.snapshots:[...raw.snapshots,{date,total:0}].sort((a,b)=>a.date.localeCompare(b.date))
 investmentView({...raw,snapshots:rows},cashByDate)
 return cashByDate.get(date)??0
}
function movements(rows:Row[],date:string,onlyDay=false){
 let net=0,div=0
 for(const row of rows){
  if(onlyDay?row.date!==date:row.date<=date)continue
  if(row.type==="股息")div+=cents(row.amount)
  if(row.type==="买入")net+=cents(row.amount)
  if(row.type==="卖出")net-=cents(row.amount)
 }
 return {net:net/100,div:div/100}
}
export function captureToday(d:Data,rows:Row[],date=today()){
 const s=d.snapshots.at(-1)
 if(s?.date===date&&(s.needsValue||s.needsFlow||s.flow===undefined))return
 const {net,div}=movements(rows,date,true)
 return {invested:sum(d.positions,market),flow:s?.date===date?s.flow??0:0,dayPurchases:net,dayIncome:div}
}

export type Wealth=ReturnType<typeof wealthEstimate>
export function wealthEstimate(d:Data,rows:Row[],snapshot?:AssetRecord){
 if(!snapshot)return
 const {date,capture}=snapshot
 const recorded=snapshot.items?.filter(r=>bucket(r.name)===0)
 const startCash=recorded?.length?sum(recorded,x=>cents(x.usd))/100:null
 const since=movements(rows,date)
 const same=movements(rows,date,true)
 const purchases=since.net+(capture?same.net-capture.dayPurchases:0)
 const dividends=since.div+(capture?same.div-capture.dayIncome:0)
 const cash=startCash===null?null:cents(startCash-purchases+dividends)/100
 const invested=sum(d.positions,market)
 // Never sum live positions with a monthly total. A gain bridge allows mixed
 // QDII/US funds and a historical OKX total to remain intact, including rounding.
 const series=d.snapshots.filter(s=>s.date>=date)
 const start=series[0]
 const tail=capture?series:series.slice(1)
 const latest=series.at(-1)
 const uncertain=!!start?.needsValue||tail.some(s=>s.needsValue||s.needsFlow||s.flow===undefined)||
  (latest?Math.abs(latest.total-invested)>.005:!capture||Math.abs(capture.invested-invested)>.005)
 const flow=sum(tail,s=>s.flow??0)-(capture?.flow??0)
 const gain=uncertain?null:invested-(capture?.invested??start?.total??0)-flow
 const estimate=gain===null?null:snapshot.total+gain+dividends
 const incompatible=estimate!==null&&(estimate<0||estimate+.005<invested+Math.max(0,cash??0))
 const total=estimate!==null&&estimate>=0&&!incompatible?estimate:null
 return {date,total,invested,from:capture?date:start?.date,asOf:latest?.date??date,
  cash:cash!==null&&cash>=0?cash:null,startCash,negative:cash!==null&&cash<0,
  purchases,dividends,gain,base:snapshot.total,incompatible}
}
// Reconcile without any data writes. A partial bridge is disclosed even when
// its arithmetic balances, since the missing days cannot be reconstructed.
export function bridgeChecks(w:Wealth,d:Data,allocated:number){
 const results:string[]=[]
 const total=sum(d.positions,market)
 if(Math.abs(allocated-total)>.005)results.push("行业与未拆分部分的合计和投资持仓不一致。")
 const last=d.snapshots.at(-1)
 if(last&&Math.abs(last.total-total)>.005)results.push("当前持仓与最近的持仓快照不同步。")
 if(!w)results.push("暂无月度全资产快照。")
 else{
  if(w.startCash===null)results.push("月度快照未单列现金。")
  if(w.negative)results.push("已记录的净买入超过快照现金和已记股息之和。")
  if(w.incompatible)results.push("估算总额不足以覆盖持仓和现金，已暂停显示全资产估算。")
  if(w.gain===null)results.push("缺少连续的持仓市值或净买入额。")
  if(w.from&&w.from!==w.date)results.push("持仓价格变动从 "+w.from+" 计算，未补算从 "+w.date+" 到起算日的涨跌。")
  if(w.cash!=null&&w.startCash!=null&&Math.abs(w.cash+w.purchases-w.dividends-w.startCash)>.005)results.push("现金与已记收支的合计不一致。")
 }
 return results
}
export function newPosition(code:string,kind:"个股"|"指数基金",items:Pos[]):Group|null{
 const ticker=shareClass(code.trim().toUpperCase())
 if(!/^[A-Z][A-Z0-9]*(?:[.-][A-Z0-9]+)*$/.test(ticker)||ticker.length>15||
   ["USD","USDT","CNY","HKD","CASH","BTC","USDC"].includes(ticker)||
   items.some(p=>shareClass(p.ticker)===ticker))return null
 return {id:"preview",account:"",ticker,name:ticker,kind:knownFunds.has(ticker)?"指数基金":kind,
  units:0,cost:0,price:0,value:0,pnl:0,base:0,rows:[]}
}

export function scenario(w:Wealth,pos:Group,all:Pos[],buy:boolean,value:number,entry?:number){
 const lots=all.filter(p=>shareClass(p.ticker)===shareClass(pos.ticker))
 const current=sum(lots,market)
 const reprice=entry===undefined?0:sum(lots,p=>p.units*entry)-current
 const after=current+reprice+(buy?value:-value)
 const cash=w?.cash==null?null:w.cash+(buy?-value:value)
 const total=w?.total==null?null:w.total+reprice
 const valid=!(w?.negative&&buy)&&(cash===null||cash>=-1e-8)
 return {cash,valid,total,current,after:Math.max(0,after),reprice,
  beforePct:w?.total?100*current/w.total:null,
  afterPct:valid&&total&&total>0&&after<=total+1e-8?100*Math.max(0,after)/total:null}
}

// One synthetic position replaces the selected lots, never adding them a second time.
// Keep fund holdings separate when simulating a stock also held via an ETF.
export function exposureShift(items:Pos[],look:Data["look"],pos:Group,delta:number){
 const changed=items.filter(p=>shareClass(p.ticker)!==shareClass(pos.ticker))
 const value=pos.value+delta
 if(value>1e-8)changed.push({id:"hypothetical",ticker:pos.ticker,account:"",name:pos.name,kind:pos.kind,units:1,price:value,cost:0})
 const before=portfolioRisk(items,look),after=portfolioRisk(changed,look)
 const issuer=issuerTicker(pos.ticker),sector=sectorOf(issuer)
 const metrics:{label:string;before:number|null;after:number|null}[]=[]
 function add(label:string,get:(r:Risk)=>number){
  metrics.push({label,before:before.total?get(before)/before.total*100:null,after:after.total?get(after)/after.total*100:null})
 }
 if(pos.kind==="个股"){
  add(issuer+" 含基金持股",r=>r.targets.get("asset:"+issuer)?.value??0)
  if(sector!==unknown)add(sector,r=>r.buckets.find(b=>b.name===sector)?.value??0)
 }
 if(before.targets.size||after.targets.size)add("前三大公司",r=>sum([...r.targets.values()].filter(t=>t.kind==="公司").sort((a,b)=>b.value-a.value).slice(0,3),t=>t.value))
 return {metrics,partial:before.unresolved>0||after.unresolved>0,unknownSector:pos.kind==="个股"&&sector===unknown}
}
