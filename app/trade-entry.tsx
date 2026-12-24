"use client"
import {useRef,useState} from "react"
import {Check,Plus} from "lucide-react"
import {AccountSelect,Logo,Modal,Select} from "./ui"
import {accountList,cashAt,postActivity,tradingDay,type Action,type Funding} from "./journal"
import {brokerBrands,brokerLabel,fmt,groups,knownFunds,levels,shareClass,today,usd,type Book,type Data,type Pos} from "./model"

const same=(a:string,b:string)=>brokerLabel(a)===brokerLabel(b)
const numeric=(value:number)=>Number.isFinite(value)&&value>0
const tradeLabels=["买入","卖出","现金"]
const accountKey="__new_broker__"
export function FundingField({buy,available,paid,value,choose,hidden=false}:{
 buy:boolean;available:number;paid:number;value:Funding|"";choose:(value:Funding)=>void;hidden?:boolean
}){
 const funded=value==="cash"
 const lack=buy&&funded&&paid>available+1e-8
 return <div className="fundingBlock">
  <b>{buy?"这笔钱从哪来？":"卖出的钱放在哪？"}</b>
  <div className="seg wide" role="group" aria-label={buy?"资金来源":"资金去向"}>
   <button type="button" aria-pressed={value==="external"} onClick={()=>choose("external")}>{buy?"组合外资金":"转出组合"}</button>
   <button type="button" aria-pressed={funded} onClick={()=>choose("cash")}>{buy?"账户内已有资金":"留在账户"}</button>
  </div>
  <small className={lack?"down":""}>{!value?(buy?"这笔钱之前已计入首页现金吗？已计入就选右边。":"卖出款继续在首页统计，就选「留在账户」。"):
   funded?(buy?(lack?"该账户已记录的现金不足。若钱来自首页以外，请选「组合外资金」。":"从该账户已记录的现金中扣款。"):"卖出款计入该账户的美元现金。"):
   buy?"用首页没算过的钱买入，例如银行卡余额或未计入的 USDT。":"卖出款不再计入首页组合，业绩计算会扣除这次取款的影响。"}</small>
  {value&&numeric(paid)&&!lack&&<div className="flex between"><span>{funded?"交易后账户现金":buy?"本次转入金额":"本次取出资金"}</span>
   <b>{funded&&hidden?"••••":usd(funded?available+(buy?-paid:paid):paid)}</b></div>}
 </div>
}
type Props={data:Data;book?:Book;initial:string;symbol?:string;prices?:Record<string,number>;save:(d:Data)=>Promise<boolean>;busy:boolean;hidden:boolean;close:()=>void;manual:()=>void}
export function TradeEntry({data,book,initial,symbol,prices,save,busy,hidden,close,manual}:Props){
 const [mode,setMode]=useState(symbol==="USD"?2:0)
 const [ticker,pick]=useState(symbol==="USD"?"":symbol||"")
 const [code,setCode]=useState(""),[category,chooseKind]=useState<Pos["kind"]>("个股")
 const [account,setAccount]=useState(()=>{const owned=data.positions.filter(p=>p.ticker===symbol);return initial||(owned.length===1?owned[0].account:"")}),[custom,customize]=useState(""),[dest,target]=useState("")
 const [selected,select]=useState<Funding|"">(""),[cashAction,setCash]=useState<Action>("deposit")
 const [input,amount]=useState(""),[quote,price]=useState(""),[exact,quantity]=useState(""),[slot,tier]=useState(0)
 const [error,warn]=useState(""),saving=useRef(false)
 const buy=mode===0,isCash=mode===2,adding=ticker==="new"
 const options=groups(data.positions.filter(p=>p.kind!=="现金"))
 const symbolCode=shareClass(adding?code:ticker)
 const known=options.find(p=>shareClass(p.ticker)===symbolCode)
 const cryptoAsset=symbolCode==="BTC"
 const kind=known?.kind??(cryptoAsset?"数字资产":knownFunds.has(symbolCode)?"指数基金":category)
 const eligible=known?.rows??[]
 const canBuy=buy||isCash
 const accounts=canBuy?[...accountList(data),...brokerBrands.map(b=>b.name)]:eligible.map(p=>p.account)
 const broker=account===accountKey?custom.trim():account
 const held=eligible.find(p=>same(p.account,broker))
 const available=cashAt(data,broker)
 const byAmount=buy&&kind!=="个股"
 const units=isCash?+input:byAmount?(exact?+exact:+input/+quote):+input
 const paid=isCash||byAmount?+input:Math.round((units*Number(quote)+1e-9)*100)/100
 const tradeDay=tradingDay(cryptoAsset)
 const funding=selected||(buy&&broker&&available===0?"external":"")
 const choices=options.map(p=>({id:p.ticker,name:p.ticker,icon:<Logo ticker={p.ticker}/>}))
 if(buy)choices.push({id:"new",name:"其他标的",icon:<Plus size={18}/>})
 function reset(){
  warn("");select("");amount("");price("");quantity("");tier(0)
 }
 function selectAsset(v:string,selling:boolean){
  reset();pick(v)
  const list=options.find(p=>p.ticker===v)?.rows??[]
  if(!initial&&list.length===1)setAccount(list[0].account)
  else if(selling&&!list.some(p=>same(p.account,account)))setAccount(list.length===1?list[0].account:"")
  else if(initial&&!selling)setAccount(initial)
 }
 async function submit(f:FormData){
  if(busy||saving.current)return
  warn("")
  if(!broker||broker==="全部账户")return warn("请选择成交账户。")
  if(!isCash&&(!symbolCode||!numeric(+quote)))return warn("请选择标的并输入成交价。")
  if(!isCash&&!funding)return warn(buy?"请选择这笔钱从哪来。":"请选择卖出款的去向。")
  if(!isCash&&byAmount&&exact&&Math.abs(units*Number(quote)-paid)>Math.max(.01,+quote*(cryptoAsset?1e-8:.00011),cryptoAsset?0:.15))return warn("实际数量与成交金额、单价不符，请核对。")
  if(!isCash&&buy&&funding==="cash"&&paid>available+1e-8)return warn("该账户已记录的现金不足。")
  if(isCash&&cashAction==="transfer"&&(!dest||same(dest,broker)))return warn("请选择另一个收款账户。")
  try{
   saving.current=true
   const next=postActivity(data,{
    id:crypto.randomUUID(),date:isCash?today():String(f.get("date")),ticker:isCash?"USD":symbolCode,
    name:isCash?"美元现金":known?.name||String(f.get("name")||"")||(cryptoAsset?"比特币":symbolCode),
    kind:isCash?"现金":kind,account:broker,units,price:isCash?1:+quote,paid,quote:prices?.[symbolCode],
    action:isCash?cashAction:buy?"buy":"sell",funding:isCash?cashAction==="transfer"?"cash":"external":funding||"external",
    other:isCash&&cashAction==="transfer"?dest:undefined,slot:isCash?0:slot
   },book)
   if(await save(next))close()
  }catch(e){warn(e instanceof Error?e.message:"请检查成交信息。")}
  finally{saving.current=false}
 }
 return <Modal title="记录交易" close={close} className="tradeEntry">
  <form className="stack" onSubmit={e=>{e.preventDefault();void submit(new FormData(e.currentTarget))}}>
   <div className="seg wide">{tradeLabels.map((label,i)=><button key={label} type="button" aria-pressed={mode===i} onClick={()=>{
    if(mode===i)return
    setMode(i);if(i===2){reset();return}selectAsset(adding&&i===1?"":ticker,i===1)
   }}>{label}</button>)}</div>
   {isCash?<div className="seg wide secondaryModes">{["存入","取出","账户互转"].map((label,i)=>{
    const action=(["deposit","withdraw","transfer"] as const)[i]
    return <button key={label} type="button" aria-pressed={cashAction===action} onClick={()=>{setCash(action);warn("")}}>{label}</button>
   })}</div>:<>
    <div className="accountField"><span>交易标的</span><Select label="交易标的" options={choices} placeholder="选择股票、ETF 或 BTC" extra="fieldSelect tradeSymbols" value={ticker} onChange={v=>selectAsset(v,!buy)}/></div>
    {adding&&<><div className="formGrid">
      <label>证券代码<input placeholder="如 AAPL" maxLength={15} required value={code} onChange={e=>{setCode(e.target.value.toUpperCase().trim());tier(0);quantity("")}}/></label>
      <label>资产类别<Select value={kind} label="资产类别" options={known||knownFunds.has(symbolCode)||cryptoAsset?[kind]:["个股","指数基金"]} extra="fieldSelect" onChange={v=>{chooseKind(v as Pos["kind"]);amount("")}}/></label></div>
      {!known&&<label>名称（选填）<input key={code} name="name" maxLength={60} placeholder={cryptoAsset?"比特币":code||"资产名称"}/></label>}</>}
   </>}
   <div className="accountField"><span>{isCash&&cashAction==="transfer"?"转出账户":"账户"}</span>
    <AccountSelect label="交易账户" extra="fieldSelect" accounts={accounts} customKey={canBuy?accountKey:undefined} value={account} onChange={v=>{setAccount(v);select("");warn("")}}/>
    {account===accountKey&&<input aria-label="其他账户名称" placeholder="输入账户名称" required maxLength={60} value={custom} onChange={e=>customize(e.target.value)}/>}
   </div>
   {isCash&&cashAction==="transfer"&&<div className="accountField"><span>转入账户</span><AccountSelect label="转入账户" extra="fieldSelect" accounts={accounts.filter(a=>!same(a,broker))} value={dest} onChange={target}/></div>}
   {isCash?<><label>金额 (USD)<input type="number" inputMode="decimal" min=".01" step=".01" value={input} onChange={e=>amount(e.target.value)} required placeholder="0.00"/></label>
    <small>{broker&&"该账户已记录现金 "+(hidden?"••••":usd(available))+"。"}{cashAction==="transfer"?"只移动组合内现金。":"只记录进出首页组合的现金。如果已在买入时选了组合外资金，无需再次存入。"}</small></>:
   ticker&&<>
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
    <FundingField buy={buy} available={available} value={funding} paid={paid} choose={v=>{select(v);warn("")}} hidden={hidden}/>
    <div className="formGrid tradeDate">
     <label>成交日（{cryptoAsset?"北京":"美东"}）<input key={tradeDay} name="date" type="date" required defaultValue={tradeDay} max={tradeDay}/></label>
     {buy&&(symbolCode==="VOO"||symbolCode==="QQQM")&&<label>加仓归档<Select label="加仓归档" value={String(slot)} onChange={v=>tier(+v)} extra="fieldSelect above" options={[{id:"0",name:"普通买入"},...levels[symbolCode].map((n,i)=>({id:String(i+1),name:"第 "+(i+1)+" 档 · "+n+"%"}))]}/></label>}
    </div>
    <small>{cryptoAsset&&"按 1 USDT ≈ 1 USD 计。"}只记尚未计入持仓的成交。持仓和资金变动记入今天的快照，不修改过去的市值。</small>
   </>}
   {error&&<small role="alert" className="down">{error}</small>}
   <button className="primary" type="submit" disabled={busy||!isCash&&!ticker}><Check size={17}/>保存记录</button>
   <button className="textButton" type="button" onClick={manual}>直接录入已有持仓</button>
   <small className="journalNotice">仅在本站记账，不会向券商下单或转账。</small>
  </form>
 </Modal>
}
