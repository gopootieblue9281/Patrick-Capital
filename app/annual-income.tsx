"use client"
import {useMemo,useState} from "react"
import {ChevronDown,ListFilter} from "lucide-react"
import {brokerLabel,fmt,usd} from "./model"
import {Logo,Modal,Select} from "./ui"
import {annualHistory,annualReport,net,type AnnualInputs,type Bucket,type Realized} from "./annual"

type Report=ReturnType<typeof annualReport>
type Detail="全部"|Bucket
const label:Record<Detail,string>={"全部":"全部","个股卖出":"个股","ETF 卖出":"ETF","实收股息":"股息","其他卖出":"其他"}
const count=(rows:Realized[])=>rows.reduce((n,r)=>n+Math.max(1,r.fills.length),0)
function Amount({value,hidden}:{value:number|null;hidden:boolean}){
 return <b className={hidden||value===null||value===0?"":value>0?"up":"down"}>
  {hidden?"••••":value===null?"—":usd(value/100,true)}
 </b>
}
function Coverage({report,long=false}:{report:Report;long?:boolean}){
 const {gaps,skipped,missingSource}=report
 if(!report.partial)return null
 return <div className="annualGap">
  {missingSource&&<span>部分历史记录未载入，当前仅显示已知金额。</span>}
  {gaps.length>0&&<span>{long?gaps.map(g=>g[1]).join("、")+" 的卖出记录":gaps.length+" 笔 ETF 卖出"}缺少期初成本，未计入合计。</span>}
  {skipped.length>0&&<span>{long?[...new Set(skipped.map(r=>r.ticker))].join("、")+" 的卖出记录":skipped.length+" 笔卖出"}缺少完整成本或确认金额，暂未计入。</span>}
 </div>
}

function ByTicker({rows,hidden}:{rows:Realized[];hidden:boolean}){
 const grouped=new Map<string,Realized[]>()
 for(const row of rows){
  const list=grouped.get(row.ticker)??[]
  list.push(row)
  grouped.set(row.ticker,list)
 }
 return <>{[...grouped].map(([symbol,list])=>{
  const dividend=list[0].bucket==="实收股息"
  const estimates=list.filter(r=>r.estimated).length
  const origin=dividend?"实收":!estimates?"已确认":estimates===list.length?"估算":"含估算"
  return <details className="annualRecord" key={symbol}>
   <summary>
    <Logo ticker={symbol}/>
    <span><b>{symbol}</b><small>{count(list)} 笔{dividend?"到账":"卖出"} · {origin}</small></span>
    <Amount hidden={hidden} value={net(list)}/><ChevronDown aria-hidden="true" size={16}/>
   </summary>
   <div className="annualFills">
    {list.map((row,i)=><div className="annualPosting" key={i}>
     <div className="annualPostingHead"><span>{row.date} · {row.label}</span><Amount value={row.cents} hidden={hidden}/></div>
     <small>{row.account}{!dividend&&(row.estimated?" · 按成交估算":" · 已确认")}</small>
     {row.fills.map((fill,j)=><small key={j}>
      {row.fills.length>1&&fill.date+" · "}{hidden?"••••":fmt(fill.units,10,0)+(symbol==="BTC"?" BTC × $":" 股 × $")+fmt(fill.price,4,2)}
      {!hidden&&row.estimated&&row.prior===undefined&&fill.average!==undefined&&" · 平均成本 $"+fmt(fill.average,4,2)}
     </small>)}
     {row.fills.length>1&&!row.estimated&&<small>本轮全部卖出合并计入一次。</small>}
     {row.prior!==undefined&&<small>本轮清仓盈亏已扣除往年计入的金额{hidden?"":" "+usd(row.prior/100,true)}。</small>}
    </div>)}
   </div>
  </details>
 })}</>
}

function AnnualDetails({report,hidden,initial,account,close}:{report:Report;hidden:boolean;initial:Detail;account?:string;close:()=>void}){
 const [tab,setTab]=useState<Detail>(initial)
 const list=tab==="全部"?report.rows:report.rows.filter(r=>r.bucket===tab)
 const confirmed=net(list.filter(r=>!r.estimated)),estimated=net(list.filter(r=>r.estimated))
 const options:Detail[]=["全部",...report.groups.map(g=>g.bucket)]
 const mixed=confirmed!==null&&estimated!==null
 const heading=tab==="全部"?(report.partial?"已知金额":"年度合计"):tab+" · "+count(list)+" 笔"
 return <Modal title={report.year+" 年已实现收益"} close={close} className="incomeModal annualModal">
  <div className="annualScope">{account?brokerLabel(account):"全部账户"} · 美元</div>
  <div className="seg annualTabs" role="group" aria-label="收益类别">
   {options.map(t=><button key={t} aria-pressed={t===tab} onClick={()=>setTab(t)}>{label[t]}</button>)}
  </div>
  <div className="annualBox">
   <div className="annualPostingHead"><span>{heading}</span><Amount value={net(list)} hidden={hidden}/></div>
   {mixed&&<>
    <div className="annualPostingHead"><span>已确认</span><Amount value={confirmed} hidden={hidden}/></div>
    <div className="annualPostingHead"><span>按成交估算</span><Amount value={estimated} hidden={hidden}/></div>
   </>}
  </div>
  {(tab==="全部"||tab==="ETF 卖出"||report.skipped.some(r=>r.bucket===tab))&&<Coverage report={report} long/>}
  {!list.length&&<p className="annualEmpty">当前年度和账户下暂无可汇总的记录。</p>}
  {report.groups.filter(g=>g.items.length&&(tab==="全部"||g.bucket===tab)).map(g=>
   <section className="annualGroup" key={g.bucket}>
    {tab==="全部"&&report.groups.filter(item=>item.items.length).length>1&&<div className="annualPostingHead"><span>{g.bucket} · {count(g.items)} 笔</span><Amount hidden={hidden} value={g.cents}/></div>}
    <ByTicker rows={g.items} hidden={hidden}/>
   </section>)}
  <div className="annualMethod">
   <p>卖出按美东成交日，股息按北京时间实际到账日。不含持仓浮盈浮亏。</p>
   <details><summary>卖出盈亏计算口径</summary>
    <p>每个账户、每个标的单独算。买入后更新加权平均成本，部分卖出按卖出股数分摊成本，剩余持仓的单位成本保持不变。估算金额按每笔卖出四舍五入至美分。</p>
    <p>已有整轮确认盈亏的，优先用确认金额，并扣除往年已计入部分。迁移只计旧账户卖出的确认盈亏。缺少确认金额时，按成交记录估算，忽略手续费。若缺少期初成交，站内卖出可用当时记录的持仓均价估算。券商采用不同成本算法时，结算金额可能不同。</p>
   </details>
  </div>
 </Modal>
}

export function AnnualIncome(props:AnnualInputs&{hidden:boolean}){
 const {data,book,income,account,archive,seed,hidden}=props
 const history=useMemo(()=>annualHistory({data,book,income,account,archive,seed}),[data,book,income,account,archive,seed])
 const [picked,pick]=useState(""),[detail,show]=useState<Detail|null>(null)
 const year=history.years.includes(picked)?picked:history.current
 const report=annualReport(history,year)
 const {total,estimated,partial,groups}=report
 return <section className="card annualCard" aria-label="年度已实现收益">
  <div className="annualHeader">
   <h2>年度已实现收益</h2>
   <Select value={year} extra="plain" label="选择收益年度" options={history.years.map(y=>({id:y,name:y+" 年"}))} onChange={pick}/>
  </div>
  <div className="annualBody">
   <div className="annualLead">
    <div className="annualTotal" aria-live="polite"><Amount hidden={hidden} value={total}/>
     <span>{total===null?"暂无记录":partial?"已知金额":estimated!==null?"含估算":"已确认"}</span>
    </div>
    <button className="annualOpen" type="button" aria-haspopup="dialog" onClick={()=>show("全部")}><ListFilter size={16} aria-hidden="true"/>查看明细</button>
   </div>
   <div className={"annualSplit"+(groups.length>3?" four":"")}>
    {groups.map(g=><button key={g.bucket} type="button" aria-haspopup="dialog" aria-label={"查看"+g.bucket+"明细"} onClick={()=>show(g.bucket)}>
     <span>{g.bucket}</span><Amount hidden={hidden} value={g.cents}/>
    </button>)}
   </div>
  </div>
  <Coverage report={report}/>
  {detail&&<AnnualDetails report={report} hidden={hidden} account={account} initial={detail} close={()=>show(null)}/>}
 </section>
}
