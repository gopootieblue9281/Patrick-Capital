"use client"
import {useMemo,useRef,useState} from "react"
import {Check,Plus} from "lucide-react"
import {brokerLabel,brokerName,today,usd,type Data,type IncomeSource} from "./model"
import {AccountSelect,BrokerIcon,Logo,Select} from "./ui"
import {isSecurity,newDividends,payoutChoices,receiptKey,securityCode,type Draft} from "./receipts"
import type {Row} from "./ledger"

type Props={
 data:Data;income?:IncomeSource;recorded:Row[];initial:string;symbol?:string
 busy:boolean;hidden:boolean;save:(data:Data)=>Promise<boolean>;close:()=>void
}
const other="__other__"
type Choices=ReturnType<typeof payoutChoices>

export function DividendEntry(props:Props){
 const {data,recorded,income,symbol=""}=props
 const choices=useMemo(()=>payoutChoices(data,recorded,income),[data,recorded,income])
 const [ticker,select]=useState(()=>isSecurity(securityCode(symbol))?securityCode(symbol):choices.symbols.size?"":other)
 const [manual,write]=useState("")
 const codes=[...choices.symbols.keys()]
 if(ticker&&ticker!==other&&!codes.includes(ticker))codes.unshift(ticker)
 const options=codes.map(code=>({id:code,name:code,icon:<Logo ticker={code}/>}))
 options.push({id:other,name:"其他标的",icon:<Plus size={17}/>})
 if(!ticker)return <div className="payoutPicker">
  <div className="flex between"><span>选择股息标的</span>
   <button className="textButton flex" onClick={()=>select(other)}><Plus size={15}/>其他标的</button>
  </div>
  <div className="payoutGrid">{codes.map(code=><button type="button" key={code} onClick={()=>select(code)}>
   <Logo ticker={code}/><span>{code}</span>
  </button>)}</div>
 </div>
 return <div className="stack dividendEntry">
  <div className="accountField"><span>股息标的</span>
   <Select label="股息标的" options={options} placeholder="选择股票或 ETF" extra="fieldSelect tradeSymbols" value={ticker}
    onChange={code=>{select(code);write("")}}/>
   {ticker===other&&<input aria-label="标的代码" placeholder="输入标的代码" autoCapitalize="characters" maxLength={15}
    value={manual} onChange={e=>write(e.target.value.trim().toUpperCase())}/>}
  </div>
  {ticker&&<Payouts {...props} key={ticker===other?"other:"+manual:ticker} choices={choices} ticker={ticker===other?securityCode(manual):ticker}/>}
 </div>
}

function Payouts({data,hidden,busy,initial,ticker,choices,save,close}:Props&{choices:Choices;ticker:string}){
 const options=choices.symbols.get(ticker)
 const known=[...options?.values()??[]]
 const selected=initial&&options?.get(brokerName(initial))
 const [split,allowSplit]=useState(known.length>1&&!selected)
 const [broker,choose]=useState(selected||(known.length===1?known[0]:""))
 const [custom,write]=useState("")
 const [input,setInput]=useState<Record<string,Partial<Draft>>>({})
 const [error,warn]=useState("")
 const saving=useRef(false)
 const day=today()
 const accounts=split?known:[broker===other?custom.trim():broker]
 const drafts=accounts.map(account=>({account,day,amount:"",...input[split?brokerName(account):"one"]}))
 function update(account:string,change:Partial<Draft>){
  const key=split?brokerName(account):"one"
  warn("")
  setInput(old=>({...old,[key]:{...old[key],...change}}))
 }
 const amounts=drafts.filter(r=>r.amount.trim())
 const valid=amounts.every(r=>Number(r.amount)>0&&Number.isFinite(+r.amount))
 const total=amounts.reduce((n,r)=>n+Math.round(+r.amount*100),0)
 const existing=drafts.map(r=>choices.receipts.get(receiptKey(r.day,ticker,r.account)))
 const conflict=existing.some((r,i)=>r&&drafts[i].amount.trim())
 async function submit(){
  if(busy||saving.current)return
  warn("")
  try{
   const next=newDividends(data,choices.receipts,ticker,drafts)
   saving.current=true
   if(await save(next))close()
   else warn("未保存，请刷新后重试。")
  }catch(e){warn(e instanceof Error?e.message:"请检查股息信息。")}
  finally{saving.current=false}
 }
 return <form className="stack payoutForm" onSubmit={e=>{e.preventDefault();void submit()}}>
  {!split&&<div className="accountField"><span>到账账户</span>
   <AccountSelect label="到账账户" extra="fieldSelect" accounts={choices.all} value={broker} customKey={other}
    onChange={v=>{choose(v);write("");setInput({});warn("")}}/>
   {broker===other&&<input aria-label="其他账户名称" placeholder="输入账户名称" required maxLength={60}
    value={custom} onChange={e=>{write(e.target.value);warn("")}}/>}
  </div>}
  {drafts.map(({account,amount,day:date},i)=>{
   const name=brokerLabel(account)
   const posted=existing[i]
   return <div className="payoutRow" key={split?brokerName(account):"one"}>
    {split&&<b className="payoutBroker"><BrokerIcon account={account}/>{name}</b>}
    <div className="payoutFields">
     <label>到账日期（北京）<input aria-label={name+" 到账日期"} type="date" max={day} value={date}
      required={!!amount} onChange={e=>update(account,{day:e.target.value})}/></label>
     <label>税后到账 (USD)<input aria-label={name+" 税后到账 (USD)"} type="text" inputMode="decimal" maxLength={14}
      disabled={!account||!!posted&&!amount} aria-invalid={!!posted&&!!amount} placeholder={posted?"已记录":"0.00"} value={amount}
      onChange={e=>update(account,{amount:e.target.value})}/></label>
    </div>
    {posted&&<small role="status" className={amount?"down":"payoutPosted"}>当天已记{hidden?"":" "+usd(posted[4]/100)}{amount?"，请检查日期或清空金额。":""}</small>}
   </div>
  })}
  {known.length>1&&!amounts.length&&<button type="button" className="textButton payoutSwitch"
   onClick={()=>{allowSplit(!split);setInput({});warn("")}}>{split?"选择其他账户":"分账户填写"}</button>}
  {amounts.length>1&&valid&&!conflict&&<div className="flex between executionTotal"><span>合计到账</span><b>{hidden?"••••":usd(total/100)}</b></div>}
  {error&&<small role="alert" className="down">{error}</small>}
  <button type="submit" className="primary" disabled={busy||!ticker||!amounts.length||conflict}><Check size={17}/>{amounts.length>1?"保存 "+amounts.length+" 笔股息":"保存记录"}</button>
 </form>
}
