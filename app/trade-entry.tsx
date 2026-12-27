"use client"
import {useRef,useState} from "react"
import {EventForm} from "./earnings"
import {DividendEntry} from "./dividend-entry"
import type {IncomeSource} from "./model"
import type {Row} from "./ledger"
import {Check,Plus} from "lucide-react"
import {AccountSelect,Logo,Modal,Select} from "./ui"
import {accountList,postActivity,tradingDay} from "./journal"
import {brokerBrands,brokerLabel,fmt,groups,knownFunds,levels,shareClass,usd,type Book,type Data,type Pos} from "./model"

const same=(a:string,b:string)=>brokerLabel(a)===brokerLabel(b)
const numeric=(value:number)=>Number.isFinite(value)&&value>0
const tradeLabels=["买入","卖出","股息","清仓盈亏"]
const accountKey="__new_broker__"
type Props={action?:string;demo:boolean;income?:IncomeSource;recorded:Row[];data:Data;book?:Book;initial:string;symbol?:string;prices?:Record<string,number>;save:(d:Data)=>Promise<boolean>;busy:boolean;hidden:boolean;close:()=>void;manual:()=>void}
export function TradeEntry({data,income,recorded,demo,action,book,initial,symbol,prices,save,busy,hidden,close,manual}:Props){
 const [mode,setMode]=useState(()=>Math.max(0,tradeLabels.slice(0,demo?2:4).indexOf(action||"")))
 const ownedCode=data.positions.find(p=>symbol&&shareClass(p.ticker)===shareClass(symbol)&&p.kind!=="现金")?.ticker
 const [ticker,pick]=useState(ownedCode||"")
 const [code,setCode]=useState(""),[category,chooseKind]=useState<Pos["kind"]>("个股")
 const [account,setAccount]=useState(()=>{
  const owned=data.positions.filter(p=>p.ticker===ownedCode)
  if(mode===1&&!owned.some(p=>same(p.account,initial)))return owned.length===1?owned[0].account:""
  return initial?(data.positions.find(p=>same(p.account,initial))?.account||initial):(owned.length===1?owned[0].account:"")
 }),[custom,customize]=useState("")
 const [input,amount]=useState(""),[quote,price]=useState(""),[exact,quantity]=useState(""),[slot,tier]=useState(0)
 const [error,warn]=useState(""),saving=useRef(false)
 const buy=mode===0,adding=ticker==="new"
 const options=groups(data.positions.filter(p=>p.kind!=="现金"))
 const symbolCode=shareClass(adding?code:ticker)
 const known=options.find(p=>shareClass(p.ticker)===symbolCode)
 const cryptoAsset=symbolCode==="BTC"
 const kind=known?.kind??(cryptoAsset?"数字资产":knownFunds.has(symbolCode)?"指数基金":category)
 const eligible=known?.rows??[]
 const canBuy=buy
 const accounts=canBuy?[...accountList(data),...brokerBrands.map(b=>b.name)]:eligible.map(p=>p.account)
 const broker=account===accountKey?custom.trim():account
 const held=eligible.find(p=>same(p.account,broker))
 const byAmount=buy&&kind!=="个股"
 const units=byAmount?(exact?+exact:+input/+quote):+input
 const paid=byAmount?+input:Math.round((units*Number(quote)+1e-9)*100)/100
 const tradeDay=tradingDay(cryptoAsset)
 const choices=options.map(p=>({id:p.ticker,name:p.ticker,icon:<Logo ticker={p.ticker}/>}))
 if(buy)choices.push({id:"new",name:"其他标的",icon:<Plus size={18}/>})
 function reset(){
  warn("");amount("");price("");quantity("");tier(0)
 }
 function selectAsset(v:string,selling:boolean){
  reset();pick(v)
  const list=options.find(p=>p.ticker===v)?.rows??[]
  const keep=v===ticker&&account&&(!selling||list.some(p=>same(p.account,account)))
  if(keep)return
  customize("")
  if(initial&&(!selling||list.some(p=>same(p.account,initial))))setAccount(initial)
  else setAccount(list.length===1?list[0].account:"")
 }
 async function submit(f:FormData){
  if(busy||saving.current)return
  warn("")
  if(!broker||broker==="全部账户")return warn("请选择成交账户。")
  if(/^(?:USD|USDT|USDC|CASH|HKD|CNY)$/i.test(symbolCode))return warn("请在全资产快照中记录现金。")
  if(!symbolCode||!numeric(+quote))return warn("请选择标的并输入成交价。")
  if(byAmount&&exact&&Math.abs(units*Number(quote)-paid)>Math.max(.01,+quote*(cryptoAsset?1e-8:.00011),cryptoAsset?0:.15))return warn("实际数量与成交金额、单价不符，请核对。")
  try{
   saving.current=true
   const next=postActivity(data,{
    id:crypto.randomUUID(),date:String(f.get("date")),ticker:symbolCode,
    name:known?.name||String(f.get("name")||"")||(cryptoAsset?"比特币":symbolCode),
    kind,account:broker,units,price:+quote,paid,quote:prices?.[symbolCode],
    action:buy?"buy":"sell",funding:"external",slot
   },book)
   if(await save(next))close()
   else warn("未保存，请核对内容或刷新后重试。")
  }catch(e){warn(e instanceof Error?e.message:"请检查成交信息。")}
  finally{saving.current=false}
 }
 return <Modal title="记一笔" close={close} className="tradeEntry">
   <div className="seg wide recordModes" role="group" aria-label="交易类型">{tradeLabels.slice(0,demo?2:4).map((label,i)=><button key={label} type="button" aria-pressed={mode===i} onClick={()=>{
    if(mode===i||busy)return
    setMode(i);selectAsset(adding&&i===1?"":ticker,i===1)
   }}>{label}</button>)}</div>
   {mode===2?<DividendEntry data={data} income={income} recorded={recorded} initial={initial} symbol={symbolCode||symbol}
    busy={busy} hidden={hidden} save={save} close={close}/>:mode===3?<EventForm key={mode} kind="closed" symbol={symbolCode||(symbol!=="USD"?symbol:undefined)} account={broker}
    data={data} income={income} recorded={recorded} save={save} busy={busy} onClose={close}/>:(
  <form className={ticker?"stack":"stack emptyTrade"} onSubmit={e=>{e.preventDefault();void submit(new FormData(e.currentTarget))}}>
    <div className="accountField"><span>交易标的</span><Select label="交易标的" options={choices} placeholder="选择股票、ETF 或 BTC" extra="fieldSelect tradeSymbols" value={ticker} onChange={v=>selectAsset(v,!buy)}/></div>
    {adding&&<><div className="formGrid">
      <label>证券代码<input placeholder="如 AAPL" maxLength={15} required value={code} onChange={e=>{setCode(e.target.value.toUpperCase().trim());tier(0);quantity("")}}/></label>
      <label>资产类别<Select value={kind} label="资产类别" options={known||knownFunds.has(symbolCode)||cryptoAsset?[kind]:["个股","指数基金"]} extra="fieldSelect" onChange={v=>{chooseKind(v as Pos["kind"]);amount("")}}/></label></div>
      {!known&&<label>名称（选填）<input key={code} name="name" maxLength={60} placeholder={cryptoAsset?"比特币":code||"资产名称"}/></label>}</>}
   <div className="accountField"><span>账户</span>
    <AccountSelect label="交易账户" extra="fieldSelect" accounts={accounts} customKey={canBuy?accountKey:undefined} value={account} onChange={v=>{setAccount(v);warn("")}}/>
    {account===accountKey&&<input aria-label="其他账户名称" placeholder="输入账户名称" required maxLength={60} value={custom} onChange={e=>customize(e.target.value)}/>}
   </div>
   {ticker&&<>
    <div className="formGrid tradeNumbers">
     <label>{byAmount?"买入金额":buy?"买入股数":cryptoAsset?"卖出数量":"卖出股数"}{byAmount&&(cryptoAsset?" (USDT)":" (USD)")}
      <input type="number" inputMode="decimal" required min={byAmount?".01":buy?1:"0.000000000001"} step={byAmount?".01":buy?1:"any"} value={input} placeholder={byAmount?"0.00":"0"} onChange={e=>amount(e.target.value)}/></label>
     <label>成交单价 ({cryptoAsset?"USDT":"USD"})<input required type="number" inputMode="decimal" min="0.00000001" step="any" placeholder="实际单价" value={quote} onChange={e=>price(e.target.value)}/></label>
    </div>
    {!buy&&held&&<button type="button" className="textButton saleAll" onClick={()=>amount(String(held.units))}>全部卖出{!hidden&&" · "+fmt(held.units,12,0)+(cryptoAsset?" BTC":" 股")}</button>}
    {byAmount&&<details className="exactUnits"><summary>实际成交数量{numeric(units)?" · "+(exact?"":"约 ")+fmt(units,cryptoAsset?10:6,0)+(cryptoAsset?" BTC":" 股"):"（选填）"}</summary>
     <input aria-label="实际成交数量" type="number" step="any" min="0.000000000001" inputMode="decimal" placeholder="券商有舍入时填写实际数量" value={exact} onChange={e=>quantity(e.target.value)}/>
    </details>}
    {!byAmount&&numeric(paid)&&<div className="flex between executionTotal"><span>成交金额</span><b>{usd(paid)}</b></div>}
    <div className="formGrid tradeDate">
     <label>成交日（{cryptoAsset?"北京":"美东"}）<input key={tradeDay} name="date" type="date" required defaultValue={tradeDay} max={tradeDay}/></label>
     {buy&&(symbolCode==="VOO"||symbolCode==="QQQM")&&<label>加仓归档<Select label="加仓归档" value={String(slot)} onChange={v=>tier(+v)} extra="fieldSelect above" options={[{id:"0",name:"普通买入"},...levels[symbolCode].map((n,i)=>({id:String(i+1),name:"第 "+(i+1)+" 档 · "+n+"%"}))]}/></label>}
    </div>
    <small>{cryptoAsset&&"按 1 USDT ≈ 1 USD 计。"}{buy?"买入会扣减现金估算。":"卖出会增加现金估算。"}已计入持仓的交易请勿重复填写。</small>
   </>}
   {error&&<small role="alert" className="down">{error}</small>}
   <button className="primary" type="submit" disabled={busy||!ticker}><Check size={17}/>保存记录</button>
   <button className="textButton" type="button" onClick={manual}>直接录入已有持仓</button>
  </form>)}
 </Modal>
}
