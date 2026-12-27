"use client"
import {CalendarDays,ChevronRight} from "lucide-react"
import {usd} from "./model"
import type {Wealth} from "./wealth"

export function WealthCard({w,hidden,show}:{w:NonNullable<Wealth>;hidden:boolean;show:()=>void}){
 const amount=(n:number|null)=>n===null?"—":hidden?"••••":usd(n)
 return <section className="card assetNote" aria-label="全资产估算">
  <div><small>全资产估算</small><b>{amount(w.total)}</b></div>
  <div><small>其中现金估算</small><b>{amount(w.cash)}</b></div>
  <button type="button" className="textButton" onClick={show}>
   <CalendarDays size={15}/>基于 {w.date} 快照<ChevronRight size={15}/>
  </button>
  {(w.total===null||w.cash===null||w.negative)&&<small role="status">{w.total===null&&"全资产估值依据不足。"}{w.negative?"估算现金不足。":w.startCash===null?"快照未单列现金。":""}</small>}
 </section>
}
