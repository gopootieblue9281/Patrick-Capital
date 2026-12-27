"use client"
import {useMemo,useState} from "react"
import {Logo,colors} from "./ui"
import {investmentView} from "./wealth"
import {type Receipt,scopeSeries,incomeSeries} from "./pulse"
import {CalendarReturns,Drawdown,Fold} from "./pulse-view"
import {AnnualReview} from "./annual-review"
import {ReturnsOverview,MatchPanel} from "./outcomes"
import {ChevronDown} from "lucide-react"
import {type AnnualSeed,type ClosedArchive,type Snapshot,type IncomeSource,type Data,type Pos,type Book,pct,usd,sum} from "./model"
import {type FundControl,resolveLook} from "./funds"
import {portfolioRisk} from "./risk"
import {PeakPanel} from "./peak-view"
import {RiskPanel} from "./risk-panel"
import {type Checks} from "./diagnostics"
import {type Metric,contributions} from "./attribution"
import {LookThrough} from "./look-through"
import {Comparison} from "./comparison"

const positive=(value:number)=>Math.abs(value)<.005?"":value>0?"up":"down"
const display=(v:number|null,mask:boolean,sign=false)=>v===null?"—":mask?"••••":usd(Math.abs(v)<.005?0:v,sign)
const views:[Metric,string][]=[["combined","累计"],["unrealized","持仓"],["closed","清仓"],["dividend","股息"]]
function Ranking({report,hidden}:{report:ReturnType<typeof contributions>;hidden:boolean}){
 const [mode,select]=useState<Metric>("combined"),[all,toggle]=useState(false)
 const open=mode==="unrealized",combined=mode==="combined"
 const items=[...report[mode]].sort((a,b)=>a.value===null?(b.value===null?0:1):b.value===null?-1:b.value-a.value)
 const ranked=items.filter(x=>x.value!==null)
 const max=Math.max(.01,...ranked.map(x=>Math.abs(x.value!)))
 const best=ranked[0],worst=ranked.at(-1)
 const collapsed=items.length>8&&!all
 const visible=collapsed?[...items.slice(0,4),...items.slice(-4)]:items
 return <section className="card module rxRank" id="contribution">
 <div className="rxHeading flex between"><h2>历史盈亏贡献</h2><small>全部记录 · USD</small></div>
 <div className="seg rxModes" role="group" aria-label="收益贡献口径">{views.map(([key,name])=><button key={key} aria-pressed={mode===key} onClick={()=>{select(key);toggle(false)}}>{name}</button>)}</div>
 {open&&report.byKind.length>0&&<div className="rxKinds">{report.byKind.map(k=><div key={k.kind}><small>{k.kind}</small>
 <b className={k.pnl===null?"":positive(k.pnl)}>{display(k.pnl,hidden,true)}</b>
 <small>{k.rate===null?"成本待核":pct(k.rate,true)}</small></div>)}</div>}
 {!open&&!report.loaded&&<small className="rxAlert">历史收益未载入，仅列出本地账目。</small>}
 {items.length?<><div className="rxRankSummary">
 {best&&best.value!>0&&<span>贡献最多 <b className="up">{best.label}</b></span>}
 {worst&&worst.value!<0&&<span>拖累最大 <b className="down">{worst.label}</b></span>}
 {!open&&!combined&&<span>已记录合计 <b>{display(sum(items,x=>x.value??0),hidden,true)}</b></span>}
 </div>
 <div className="rxRanks">{visible.map((x,i)=><div className={"rxRankRow"+(combined?" pfRank":"")} key={mode+x.label+x.category}>
 {i===4&&collapsed&&<button className="textButton" onClick={()=>toggle(true)}>展开中间 {items.length-8} 项</button>}
 {combined?<details className="pfBreak">
 <summary><span className="flex"><Logo ticker={x.label}/><b>{x.label}</b></span><span>{x.note||x.category}</span><b className={x.value===null||hidden?"":positive(x.value)}>{display(x.value,hidden,true)}</b><ChevronDown size={15}/></summary>
 <div>{x.parts?.map((p,index)=><div key={index}><span>{p.label}<small>{p.hint}</small></span><b className={p.amount===null||hidden?"":positive(p.amount)}>{display(p.amount,hidden,true)}</b></div>)}</div>
 </details>:<div><b>{x.label}</b><span>{open?x.category:x.note}</span><b className={x.value===null?"":positive(x.value)}>{display(x.value,hidden,true)}</b></div>}
 {!hidden&&x.value!==null&&<div className="rxAxis"><i style={{width:50*Math.abs(x.value)/max+"%",background:x.value<0?"var(--down)":"var(--line)",[x.value<0?"right":"left"]:"50%"}}/></div>}
 {open&&x.note!=="按持仓成本"&&<small>{x.note}</small>}</div>)}</div>
 {all&&items.length>8&&<button className="textButton" onClick={()=>toggle(false)}>收起排名</button>}
 </>:<small>{combined?"暂无可归因的持仓或收益记录。":open?"当前没有可计算的持仓。":mode==="closed"?"当前范围暂无确认清仓记录。":"当前范围暂无实收股息记录。"}</small>}
 <small>{combined?"合计本轮盈亏、已确认的清仓盈亏和实收股息。":open?"按市值减持仓成本估算。":"按全部已登记交易统计。"}{open&&report.missing>0?" 缺少成本的标的不参与排名。":""}</small>
 </section>
}

const areas=["投资表现","持仓分析","风险分析"]
type Props={simulation:import("react").ReactNode;review?:import("./year-end").YearReview;receipts?:Receipt[];data:Data;items:Pos[];hidden:boolean;demo:boolean;weights:FundControl;save:(d:Data)=>Promise<boolean>;busy:boolean;account?:string;book?:Book;income?:IncomeSource;manage:(date?:string)=>void;section:number;pickSection:(n:number,jump?:boolean)=>void;checks:Checks;archive?:ClosedArchive;seed?:AnnualSeed}

function PerformanceView(props:Props&{series:Snapshot[];investment:Data}){
 const {data,hidden,items,series,manage,account,checks,book,income,demo}=props
 const [months,choose]=useState(0)
 const investment=props.investment
 const scoped=useMemo(()=>({...investment,snapshots:series}),[investment,series])
 const report=useMemo(()=>contributions(items,data,book,income,account),[items,data,book,income,account])
 return <div className="sectionStack">
  <div className="vGrid vOverview">
   <CalendarReturns series={series} hidden={hidden}/>
   <section className="card module vExtra">
    {!account&&props.review&&<AnnualReview report={props.review} hidden={hidden}/>}
    <Fold title="按标的查看盈亏"><Ranking report={report} hidden={hidden}/></Fold>
    {!demo&&<Fold title="按时间查看收益"><ReturnsOverview data={scoped} {...{hidden,months,manage,choose}} account={account}/></Fold>}
   </section>
  </div>
  <section className="card module vExtra recordTools">
   {!demo&&<Fold title="指数对比" hint="VOO / QQQM">
    <Comparison feed={checks.feed} loaded={!!income} checking={checks.checkingMarket} data={scoped} hidden={hidden} account={account} manage={manage} months={months} choose={choose}/>
    {!account&&<Fold title="同额投资对比"><MatchPanel {...{data:investment,book,income,hidden,months,manage}} feed={checks.feed} checking={checks.checkingMarket} showMarket={checks.showMarket}/></Fold>}
   </Fold>}
   <Fold title="调仓模拟">{props.simulation}</Fold>
  </section>
 </div>
}

export function Analyze(props:Props){
 const {data,items,hidden,demo,weights,account,section,pickSection}=props
 const look=useMemo(()=>resolveLook(data.look,demo?undefined:weights.state.files),[data.look,demo,weights.state.files])
 const investment=useMemo(()=>investmentView(data),[data])
 const series=useMemo(()=>incomeSeries(scopeSeries(investment,account),props.receipts??[],account),[investment,account,props.receipts])
 const risk=useMemo(()=>section===2?portfolioRisk(items,look):null,[section,items,look])
 return <div className="sectionStack rxRoot vRoot">
 <div className="rxSwitch" role="group" aria-label="组合分析视图">{[1,0,2].map(i=>
 <button key={areas[i]} aria-pressed={section===i} onClick={()=>pickSection(i)}>{areas[i]}</button>)}</div>
 {section!==0&&<small className="wHint">占{account?"该账户":"全部账户"}持仓的比例，含 ETF 持股</small>}
 {section===0&&<PerformanceView {...props} investment={investment} series={series}/>}
 {section===1&&<LookThrough {...props}/>}
 {risk&&<RiskPanel risk={risk} hidden={hidden} demo={demo} showFunds={()=>pickSection(1,true)}
  overview={<>{!demo&&<><PeakPanel items={items} feed={props.checks.feed}/><Drawdown series={series}/></>}<Concentration risk={risk} hidden={hidden} show={()=>pickSection(1)}/></>}/>}
 </div>
}

function Concentration({risk,hidden,show}:{risk:ReturnType<typeof portfolioRisk>;hidden:boolean;show:()=>void}){
 const sorted=[...risk.targets.values()].filter(t=>t.kind==="公司").sort((a,b)=>b.value-a.value)
 if(!sorted.length||!risk.total)return null
 const top=sorted.slice(0,3)
 return <section className="card module vTop">
 <div className="flex between vHead"><h2>持仓集中度</h2><button className="textButton" onClick={show}>查看持仓</button></div>
 <div className="vBig"><strong>{pct(sum(top,t=>t.value)/risk.total*100)}</strong><small>{top.length===3?"前三大公司":top.length+" 家公司"}占持仓</small></div>
 <div className="vTopRail">{top.map((t,i)=><span key={t.key} style={{background:colors[i],width:t.value/risk.total*100+"%"}}/>)}</div>
 {top.map((t,i)=><div className="vTopRow" key={t.key}><i style={{background:colors[i]}}/><b>{t.name}</b><small>{hidden?"••••":usd(t.value)}</small><b>{pct(t.value/risk.total*100)}</b></div>)}
 <small>合并直接持股和 ETF 内已识别的公司持仓。</small>
 </section>
}