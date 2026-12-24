"use client"
import {useEffect,useState,useSyncExternalStore} from "react"
import {ChevronDown} from "lucide-react"
import {type Group,type Pos,groups,usd,pct} from "./model"
import type {FeedState} from "./feed-types"
import {stockRange,reference,drawdown,greater,type RangeHighs} from "./price-highs"
import {okxHighs} from "./okx"
import {Logo} from "./ui"

// Public BTC bars only. The existing quote refresh drives revaluation; opening a
// chart does not start a polling loop or write prices into the portfolio.
let cached:RangeHighs|undefined,inFlight:Promise<RangeHighs|undefined>|undefined
// Chart instances share the existing in-memory high bar cache. A new quote
// can lift a high; it never changes balances or triggers another price request.
const listeners=new Set<()=>void>()
const subscribe=(fn:()=>void)=>{listeners.add(fn);return ()=>{listeners.delete(fn)}}
const currentRange=()=>cached
const emptyRange=()=>undefined
function publishRange(value:RangeHighs){
 cached=value
 for(const fn of listeners)fn()
}
let lastCheck=0
const utc=(ts:number)=>new Date(ts).toISOString().slice(0,10)
async function readRange(){
 const day=utc(Date.now())
 if(inFlight)return inFlight
 if(cached?.date===day&&Date.now()-lastCheck<300000)return cached
 if(Date.now()-lastCheck<30000)return
 lastCheck=Date.now()
 inFlight=(async()=>{
  let range:RangeHighs|undefined
  try{
   const r=await fetch("/api/vault",{method:"POST",headers:{"Content-Type":"application/json","X-Capital":"1"},
    body:JSON.stringify({action:"btc.highs"}),signal:AbortSignal.timeout(7300),credentials:"same-origin",cache:"no-store",redirect:"error"})
   if(r.status===401||r.status===403)return
   if(r.ok)range=((await r.json()) as {range?:RangeHighs}).range
  }catch{}
  if(range?.date!==day)range=undefined
  if(!range?.year||!range.all){
   const alt=await okxHighs(true)
   if(alt.date===day)range={date:day,year:range?.year??alt.year,all:range?.all??alt.all}
  }
  if(!range?.year&&!range?.all)return
  if(cached?.date===day){
   range={date:day,year:greater(range.year,cached.year),all:greater(range.all,cached.all)}
  }
  publishRange(range)
  return range
 })()
 try{return await inFlight}finally{inFlight=undefined}
}
function useBitcoin(g?:Group){
 const ts=g?.quoteTime,price=g?.price
 const range=useSyncExternalStore(subscribe,currentRange,emptyRange)
 const slot=ts&&Math.floor(ts/300000)
 const [finished,finish]=useState<number>()
 const busy=!!slot&&finished!==slot
 useEffect(()=>{
  if(!slot)return
  let stopped=false
  void readRange().catch(()=>{}).finally(()=>{if(!stopped)finish(slot)})
  return ()=>{stopped=true}
 },[slot])
 useEffect(()=>{
  if(!ts||!price||range?.date!==utc(ts)||range!==cached)return
  const tick={day:range.date,price}
  const all=range.all&&greater(range.all,tick),year=range.year&&greater(range.year,tick)
  if(all===range.all&&year===range.year)return
  publishRange({date:range.date,all,year})
 },[ts,price,range])
 if(!ts||!price||range?.date!==utc(ts))return {busy,range:undefined}
 const tick={day:utc(ts),price}
 return {busy,range:{date:range.date,all:range.all&&greater(range.all,tick),year:range.year&&greater(range.year,tick)}}
}
const isBtc=(g:Group)=>g.ticker==="BTC"&&g.kind==="数字资产"
function rangeOf(g:Group,feed:FeedState|null,btc?:RangeHighs){
 return isBtc(g)?btc:g.kind==="数字资产"?undefined:stockRange(g,feed)
}
const priceText=(value:number,btc:boolean)=>btc?usd(value).slice(1)+" ₮":usd(value)
const rateText=(rate:number|null)=>rate===null?"—":rate===0?"位于高点":rate>-.005?"不足 0.01%":pct(rate)
function Source({ticker}:{ticker:string}){
 const r=reference(ticker)
 if(!r)return null
 return <a href={r.url} target="_blank" rel="noreferrer">{ticker}</a>
}

export function SecurityHighs({g,feed}:{g:Group;feed:FeedState|null}){
 const btc=isBtc(g)
 const bit=useBitcoin(btc?g:undefined)
 const range=rangeOf(g,feed,bit.range)
 const source=reference(g.ticker)
 return <div className="secPeaks">
 {(["all","year"] as const).map(key=>{
  const p=range?.[key],rate=drawdown(g.price,p)
  return <div key={key}>
   <span>{key==="all"?"历史高点":"52 周高点"}<small>{p?.day??(btc&&bit.busy?"读取中…":"资料不足")}</small></span>
   <b>{p?priceText(p.price,btc):"—"}</b><strong className={rate===null?"":rate<0?"down":"up"}>{rateText(rate)}</strong>
  </div>
 })}
 {btc?<small>OKX · BTC/USDT 现货，按 UTC 统计。</small>:<small>按盘中高价计算。{source&&<>历史参考来自 <a href={source.url} target="_blank" rel="noreferrer">{source.label}</a>，后续按 Massive 更新。</>}</small>}
 </div>
}

export function PeakPanel({items,feed}:{items:Pos[];feed:FeedState|null}){
 const [year,toggle]=useState(false),[open,expand]=useState(false)
 const list=groups(items).filter(x=>x.kind!=="现金")
 const btc=useBitcoin(list.find(isBtc))
 if(!list.length)return null
 const rows=list.map(g=>{
  const range=rangeOf(g,feed,btc.range)
  const peak=year?range?.year:range?.all
  return {g,peak,rate:drawdown(g.price,peak)}
 }).sort((a,b)=>(a.rate??1)-(b.rate??1)||b.g.value-a.g.value)
 const refs=list.filter(g=>reference(g.ticker))
 return <section className="card module peakCard">
 <div className="flex between"><h2>持仓回撤</h2><div className="seg" role="group" aria-label="回撤参照">
  {["历史","52 周"].map((s,i)=><button key={s} aria-pressed={year===(i===1)} onClick={()=>toggle(i===1)}>{s}</button>)}
 </div></div>
 <div className="peakRows" key={String(year)}>
  <div className="peakHead"><span>标的 · 现价</span><span>{year?"52 周":"历史"}高点</span><span>距高点</span></div>
  {rows.slice(0,open?undefined:5).map(({g,peak,rate})=><div key={g.ticker} className="peakLine">
   <div><Logo ticker={g.ticker}/><span><b>{g.ticker}</b><small>{priceText(g.price,isBtc(g))}</small></span></div>
   <span>{peak?<>{priceText(peak.price,isBtc(g))}<small>{peak.day}</small></>:<small>{isBtc(g)&&btc.busy?"读取中…":"资料不足"}</small>}</span>
   <span><b className={rate==null?"":rate<0?"down":"up"}>{rateText(rate)}</b>
    {rate!==null&&<i><i style={{width:Math.abs(rate)+"%"}}/></i>}</span>
  </div>)}
 </div>
 {rows.length>5&&<button className="textButton rxFold" aria-expanded={open} onClick={()=>expand(!open)}>{open?"收起":"查看全部 "+rows.length+" 个标的"}<ChevronDown size={15}/></button>}
 <details className="rxExplain"><summary>高点来源与计算方法</summary>
 <p>回撤 = 现价 ÷ 高点 − 1。美股用收盘价与盘中最高价比较，52 周按报价日及之前 363 个自然日计算。{feed?.date&&"最近美股收盘日为 "+feed.date+"。"}</p>
 <p>BTC 采用 OKX 现货 BTC/USDT，按 UTC 日线和上市以来月线统计。只能确认月份时只显示年月。</p>
 {!!refs.length&&<p>美股历史高点以 2026-12-23 核实的公开纪录为起点，之后用 Massive 日线更新。点击代码查看参考来源。<span className="peakRefs">{refs.map(g=><Source key={g.ticker} ticker={g.ticker}/>)}</span></p>}
 <p>缺少历史依据、报价日期不符或日线不全时留空。这里只比较价格，不含股息，也不改变加仓策略。</p>
 </details>
 </section>
}
