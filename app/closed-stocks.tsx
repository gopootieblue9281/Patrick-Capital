"use client"
import {useState} from "react"
import {Archive,ChevronDown} from "lucide-react"
import {type Data,type Book,type IncomeSource,type ClosedArchive,fmt,usd,pct,brokerLabel} from "./model"
import {closedStocks,type ClosedStock} from "./closed"
import {Logo,Modal,BrokerIcon} from "./ui"

export const closedNames:Record<string,string>={AXP:"美国运通",AMD:"超威半导体",ORCL:"甲骨文",TSLA:"特斯拉"}
const money=(n:number)=>"$"+fmt(n,6,2)
const mask="••••"
type Props={data:Data;book?:Book;income?:IncomeSource;archive?:ClosedArchive;account?:string;hidden:boolean}

function RoundTrip({row,hidden}:{row:ClosedStock;hidden:boolean}){
 const {ticker,cost,proceeds,profit,rate,units,confirmed,trades}=row
 const brokers=[...new Set(trades.map(t=>brokerLabel(t[2])))]
 return <details className="exitRecord">
  <summary>
   <Logo ticker={ticker}/>
   <span className="exitName"><b>{ticker}</b> <span>{closedNames[ticker]}</span><small>{row.closed} 清仓</small></span>
   <span className={"exitGain "+(hidden?"":profit>0?"up":profit<0?"down":"")}>
    <b>{hidden?mask:usd(profit,true)}</b><small>{hidden?mask:pct(rate,true)}</small>
   </span>
   <ChevronDown aria-hidden="true" size={16}/>
  </summary>
  <div className="exitBody">
   <div className="exitStats">
    <div><span>买入总额</span><b>{hidden?mask:money(cost)}</b><small>均价 {hidden?mask:"$"+fmt(cost/units,4,2)}</small></div>
    <div><span>卖出总额</span><b>{hidden?mask:money(proceeds)}</b><small>均价 {hidden?mask:"$"+fmt(proceeds/units,4,2)}</small></div>
   </div>
   <div className="exitSource">
    {brokers.length===1&&<span><BrokerIcon account={brokers[0]}/>{brokers[0]}</span>}
    <span>{confirmed?"按已确认盈亏计算":"按成交差额估算"}</span>
   </div>
   <ol aria-label={ticker+" 买卖记录"}>{trades.map(([,date,account,qty,price,amount,sell],i)=>
    <li key={i}>
     <span className={sell?"exitSell":"exitBuy"}>{sell?"卖出":"买入"}</span>
     <div><time dateTime={date}>{date}</time><small>{brokers.length>1?brokerLabel(account)+" · ":""}{hidden?mask:fmt(qty,8,0)+" 股 × "+money(price)}</small></div>
     <b>{hidden?mask:money(amount)}</b>
    </li>
   )}</ol>
  </div>
 </details>
}

function ArchiveView({data,book,income,archive,account,hidden,close}:Props&{close:()=>void}){
 const [all,showAll]=useState(false)
 const scope=all?undefined:account
 const rows=closedStocks(data,book,income,archive,scope)
 return <Modal title="已清仓个股" className="incomeModal exitModal" close={close}>
  <div className="exitScope"><span>{scope?brokerLabel(scope):"全部账户"} · 美元</span>
   {scope&&<button type="button" onClick={()=>showAll(true)}>查看全部账户</button>}
  </div>
  {rows.length?<div key={scope??"all"}>
   <div className="exitLabels"><span>个股与清仓日</span><span>盈亏与收益率</span></div>
   {rows.map(row=><RoundTrip key={row.ticker+row.opened+row.closed} row={row} hidden={hidden}/>)}
   <p className="exitNote">收益率 = 清仓盈亏 ÷ 买入总额，未年化，不含股息和手续费。成交日按美东时间显示。此处仅供回顾，不重复计入组合收益。</p>
  </div>:<p className="exitEmpty">{!book&&!archive?"历史成交暂未载入，请稍后刷新。":"该账户暂无完整的个股清仓记录。"}</p>}
 </Modal>
}

export function ClosedStocks(props:Props&{extra?:import("react").ReactNode}){
 const [open,show]=useState(false)
 return <>
  <div className="exitEntry">{props.extra}<button type="button" aria-haspopup="dialog" onClick={()=>show(true)}><Archive size={16} aria-hidden="true"/>已清仓个股</button></div>
  {open&&<ArchiveView {...props} close={()=>show(false)}/>}
 </>
}
