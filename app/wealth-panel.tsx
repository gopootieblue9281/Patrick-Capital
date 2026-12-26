"use client"
import {useState} from "react"
import {ChevronDown,Info} from "lucide-react"
import {usd} from "./model"
import {Modal} from "./ui"
import type {Wealth} from "./wealth"

export function WealthCard({w,hidden}:{w:NonNullable<Wealth>;hidden:boolean}){
 const [method,showMethod]=useState(false)
 const amount=(n:number|null,sign=false)=>n===null?"—":hidden?"••••":usd(n,sign)
 return <>
 <details className="card wBridge">
  <summary>
   <span><small>全资产估算 · USD</small><b>{amount(w.total)}</b></span>
   <span><small>现金估算 · USD</small><b>{amount(w.cash)}</b></span>
   <ChevronDown size={18} aria-hidden/>
  </summary>
  <div className="wBreak">
   <div>
    <div className="wTitle">
     <strong>全资产变动</strong>
     <button type="button" aria-label="全资产与现金估算口径" aria-haspopup="dialog" onClick={()=>showMethod(true)}><Info size={17} aria-hidden/></button>
    </div>
    <p><span>期初资产</span><b>{amount(w.base)}</b></p>
    <p><span>持仓价格变动</span><b>{amount(w.gain,true)}</b></p>
    <p><span>股息收入</span><b>{amount(w.dividends,true)}</b></p>
   </div>
   <div>
    <div className="wTitle"><strong>现金变动</strong></div>
    <p><span>期初现金</span><b>{amount(w.startCash)}</b></p>
    <p><span>交易净现金流</span><b>{amount(-w.purchases,true)}</b></p>
    <p><span>股息收入</span><b>{amount(w.dividends,true)}</b></p>
   </div>
   <small className="wPeriod">期初快照 {w.date}{w.from&&w.from!==w.date&&<span>行情起算 {w.from}</span>}</small>
   {(w.total===null||w.cash===null)&&<small role="status">{w.total===null&&"全资产估值依据不足。"}{w.negative?"估算现金不足。":w.startCash===null?"期初现金未单列。":""}</small>}
  </div>
 </details>
 {method&&<Modal close={()=>showMethod(false)} title="估算口径">
  <dl className="wMethod">
   <dt>全资产估算</dt><dd>期初资产 ＋ 持仓价格变动 ＋ 股息收入</dd>
   <dt>现金估算</dt><dd>期初现金 ＋ 交易净现金流 ＋ 股息收入</dd>
   <dt>交易净现金流</dt><dd>卖出金额 − 买入金额</dd>
   <dt>持仓估值区间</dt>
   <dd>{w.from?w.from+" 至 "+w.asOf:"缺少持仓快照"}{w.from&&w.from!==w.date&&<small>期初快照至行情起算日的价格变动未计入。</small>}</dd>
  </dl>
  <small className="wHint">现金已包含在全资产中，股息仅入账一次。QDII 和汇率沿用期初快照。估算未计入未登记的收支，实际可用余额以券商为准。</small>
 </Modal>}
 </>
}
