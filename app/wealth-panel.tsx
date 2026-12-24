"use client"
import {ChevronDown} from "lucide-react"
import {usd} from "./model"
import type {Wealth} from "./wealth"

export function WealthCard({w,hidden}:{w:NonNullable<Wealth>;hidden:boolean}){
 const amount=(n:number|null,sign=false)=>n===null?"—":hidden?"••••":usd(n,sign)
 return <details className="card wBridge">
  <summary>
   <span><small>全资产估算 · USD</small><b>{amount(w.total)}</b></span>
   <span><small>其中现金估算</small><b>{amount(w.cash)}</b></span>
   <ChevronDown size={18} aria-hidden/>
  </summary>
  <div className="wBreak">
   <div>
    <strong>全资产怎么变了</strong>
    <p><span>{w.date} 快照</span><b>{amount(w.base)}</b></p>
    <p><span>持仓价格变动</span><b>{amount(w.gain,true)}</b></p>
    <p><span>已记股息</span><b>{amount(w.dividends,true)}</b></p>
   </div>
   <div>
    <strong>现金怎么变了</strong>
    <p><span>快照中的现金</span><b>{amount(w.startCash)}</b></p>
    <p><span>卖出减买入</span><b>{amount(-w.purchases,true)}</b></p>
    <p><span>已记股息</span><b>{amount(w.dividends,true)}</b></p>
   </div>
   <small>买入减少现金，卖出补回现金。股息只计一次。{w.from&&<>持仓价格变动按 {w.from} 至 {w.asOf} 的记录估算。{w.from!==w.date&&"快照到起算日之间的价格变化未计入。"}</>}QDII、汇率等沿用快照，未记录的收支不计入。现金估算不代表券商可用余额。</small>
   {(w.total===null||w.cash===null)&&<small role="status">{w.total===null&&"持仓估值、买卖记录或分项合计不足以推算全资产。"}{w.negative?"已记录买入超过估算现金，请核实最新快照。":w.startCash===null?"快照未单列现金，暂缺现金估算。":""}</small>}
  </div>
 </details>
}
