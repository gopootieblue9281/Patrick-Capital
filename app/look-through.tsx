"use client"
import {useMemo,useRef,useState} from "react"
import {ChevronDown,ChevronRight,Pencil,RefreshCw,Search,X} from "lucide-react"
import {HoldingTime} from "./pulse-view"
import {Logo,Modal,colors,BrokerIcon} from "./ui"
import {type ClosedArchive as DataArchive,type IncomeSource,type Data,type Book,type Pos,type Group,type CompanyExposure,exposure,affectedCompanies,market,issuerTicker,usd,fmt,pct,ratio,sum,today,brokerLabel} from "./model"
import {type FundControl,type Disclosure,knownFund,fileLabel,fileUrl,coverage,resolveLook} from "./funds"

type Props={archive?:DataArchive;income?:IncomeSource;account?:string;book?:Book;data:Data;items:Pos[];hidden:boolean;busy:boolean;demo:boolean;weights:FundControl;save:(d:Data)=>Promise<boolean>}
const names:Record<string,string>={
 NVDA:"英伟达 NVIDIA",MSFT:"微软 Microsoft",GOOGL:"谷歌 Alphabet Google GOOG",AVGO:"博通 Broadcom",
 V:"维萨 Visa",TSM:"台积电 TSMC","BRK.B":"伯克希尔 Berkshire BRK-B",AAPL:"苹果 Apple",AMZN:"亚马逊 Amazon",
 META:"Meta 脸书",MU:"美光 Micron",AMD:"超威 AMD",WMT:"沃尔玛 Walmart",TSLA:"特斯拉 Tesla",JPM:"摩根大通",
 ASML:"阿斯麦",INTC:"英特尔",TXN:"德州仪器",COST:"好市多",AMAT:"应用材料",QCOM:"高通",LLY:"礼来",MA:"万事达"
}
export function matches(t:string,q:string){
 const query=q.trim().toUpperCase()
 return !query||[t,names[t]??""].join(" ").toUpperCase().includes(query)||issuerTicker(query)===t
}
function amount(value:number,hidden:boolean){
 if(hidden)return "••••"
 if(value>0&&value<.005)return "<$0.01"
 return usd(value)
}
function percent(n:number){
 return n>0&&n<.005?"<0.01%":pct(n)
}
const weightText=(n:number)=>n<.0001?"<0.0001%":fmt(n,4,2)+"%"
function Query({term,set,scope}:{term:string;set:(v:string)=>void;scope:string}){
 return <div className="search stockQuery"><Search size={16}/>
 <input placeholder="搜索公司或代码" aria-label={scope} value={term} onChange={e=>set(e.target.value)} autoComplete="off" spellCheck={false}/>
 {term&&<button type="button" aria-label="清除搜索" onClick={()=>set("")}><X size={15}/></button>}</div>
}
function More({count,limit,expand}:{count:number;limit:number;expand:(n:number)=>void}){
 if(count<=10)return null
 return <div className="fundMore">
 {limit<count&&<button className="textButton" onClick={()=>expand(limit+25)}>再看 {Math.min(25,count-limit)} 条</button>}
 {limit>10&&<button className="textButton" onClick={()=>expand(10)}>收起</button>}
 </div>
}

const companyBatch=10
export function LookThrough(props:Props){
 const {data,items,hidden,weights,demo}=props
 const [fund,openFund]=useState(""),[company,openCompany]=useState("")
 const [query,search]=useState(""),[added,setAdded]=useState(0)
 const pager=useRef<HTMLDivElement>(null)
 const [filter,setFilter]=useState(0)
 const auto=demo?undefined:weights.state.files
 const look=useMemo(()=>resolveLook(data.look,auto),[data.look,auto])
 const {rows,funds,uncovered}=useMemo(()=>exposure(items,look),[items,look])
 const total=sum(items,market)

 const held=funds.find(f=>f.ticker===fund)
 const selected=rows.find(x=>x.ticker===company)
 const visible=rows.filter(x=>(filter===0||(filter===1?x.direct>0:x.indirect>0))&&
  (matches(x.ticker,query)||x.shares.some(p=>p.name.toUpperCase().includes(query.trim().toUpperCase()))))
 const direct=visible.filter(x=>x.direct>0)
 const pinDirect=filter!==2&&!query.trim()&&direct.length>0
 const extra=pinDirect?visible.filter(x=>x.direct<=0):visible
 const shown=(pinDirect?0:companyBatch)+added
 const displayed=pinDirect?[...direct,...extra.slice(0,shown)]:extra.slice(0,shown)
 const next=Math.min(companyBatch,extra.length-shown)
 function collapse(){
  setAdded(0)
  requestAnimationFrame(()=>{
   const box=pager.current
   if(box&&box.getBoundingClientRect().top<80)box.scrollIntoView({block:"center",behavior:"instant"})
   box?.querySelector("button")?.focus({preventScroll:true})
  })
 }
 const missing=funds.filter(f=>!look[f.ticker]?.components.length)
 const partial=funds.some(f=>!knownFund(f.ticker)||!!data.look[f.ticker]?.components.length)
 const issue=weights.state.unavailable.filter(s=>funds.some(f=>f.ticker===s)&&!data.look[s]?.components.length)
 const checked=weights.state.checked
 const status=weights.busy?"正在检查最新披露…":weights.error?"权重检查失败，沿用最近可用数据。":
 weights.state.cooldown?"刚检查过权重，稍后可再试。":issue.length?issue.join("、")+" 本次未取到新数据，沿用上次权重。":
 checked?"上次检查 "+new Date(checked+28800000).toISOString().slice(0,16).replace("T"," ")+" 北京时间":"已载入经核对的权重"
 return <>
 <div className="vGrid vHold">
 <section className="card module companyList">
 <div className="flex between companyTools"><h2>实际持仓</h2>
 <Query scope="搜索公司持仓" term={query} set={v=>{search(v);setAdded(0)}}/></div>
 <div className="seg" role="group" aria-label="公司范围">{["全部","直接持有","通过基金"].map((label,i)=><button key={label} aria-pressed={filter===i} onClick={()=>{setFilter(i);setAdded(0)}}>{label}</button>)}</div>
 {!!missing.length&&<div className="notice">{missing.map(f=>f.ticker).join("、")} 的权重待更新。合计仅含已识别部分。</div>}
 {visible.length?<div className="companyRows">
 <div className="rxLegend"><span>直接持有</span><span>通过基金</span><small>占组合</small></div>
 {displayed.map(x=><button key={x.ticker} className="vCompany" onClick={()=>openCompany(x.ticker)} aria-label={"查看 "+x.ticker+" 实际持仓"}>
 <Logo ticker={x.ticker}/>
 <span className="vCompanyInfo">
  <span className="vCompanyData"><b>{x.ticker}</b><span>{amount(x.value,hidden)}</span><b>{percent(ratio(x.value,total))}</b></span>
  <span className="bar"><i style={{width:ratio(x.direct,total)+"%"}}/><i style={{width:ratio(x.indirect,total)+"%",background:colors[1]}}/></span>
 </span>
 </button>)}
 </div>:<small>{query?"没有匹配的公司。":missing.length?"等待有效成分数据。":"所选范围暂无公司持仓。"}</small>}
 {(next>0||added>0)&&<div className="fundMore companyPager" ref={pager}>
  {next>0&&<button type="button" className="textButton" onClick={()=>setAdded(n=>n+next)}>再看 {next} 家<ChevronDown size={15}/></button>}
  {added>0&&<button type="button" className="textButton" onClick={collapse}>收起<ChevronDown size={15} style={{transform:"rotate(180deg)"}}/></button>}
 </div>}
 <small>点公司看直接持股和基金中的持股。{uncovered>.000001?"未拆分部分占组合 "+percent(ratio(uncovered,total))+"。":""}</small>
 </section>
 <div className="vSide">
 <HoldingTime {...props}/>
 <details className="card vFold vFunds" id="funds"><summary>ETF 成分与权重<small>{funds.length} 只基金</small><ChevronDown size={17}/></summary>
 <section className="module fundPanel">
 <div className="flex between"><h2>基金穿透</h2>
 {!demo&&funds.some(f=>knownFund(f.ticker))&&<button className="textButton flex" onClick={weights.refresh} disabled={weights.busy}>
 <RefreshCw size={15} className={weights.busy?"feedSpin":""}/>{weights.busy?"检查中":"更新权重"}</button>}</div>
 {!funds.length?<p>当前账户没有指数基金。</p>:<>
 <div>{funds.map(f=>{
 const file=look[f.ticker],cover=coverage(file),manual=!!data.look[f.ticker]?.components.length
 const source=demo?"演示":manual?"手动":knownFund(f.ticker)&&auto?fileLabel(f.ticker,auto[f.ticker]):""
 return <button key={f.ticker} type="button" className="fundRow" aria-label={f.ticker+" 成分权重"} onClick={()=>openFund(f.ticker)}>
 <Logo ticker={f.ticker}/><span><b>{f.ticker}</b>
 <small>{cover===null?"暂无权重数据":source+" · "+file.date}</small></span>
 <span><b>{cover===null?"待更新":percent(cover)}</b><small>{cover===null?"设置权重":file.components.length+" 只股票"}</small></span>
 <ChevronRight size={17}/></button>
 })}</div>
 <small>百分比为已识别股票占基金净资产的比例。点开基金可查看披露日期、成分权重和对应市值。{!demo&&<span role="status" className="weightStatus">{status}</span>}</small>
 </>}
 </section></details>
 </div></div>
 {held&&<FundDetails key={held.ticker} {...props} fund={held} file={look[held.ticker]} auto={auto&&knownFund(held.ticker)?auto[held.ticker]:undefined} close={()=>openFund("")}/>}
 {selected&&<CompanyDetails row={selected} partial={partial} total={total} funds={funds} look={look} hidden={hidden} close={()=>openCompany("")}/>}
 </>
}

function CompanyDetails({row,partial,total,funds,look,hidden,close}:{row:CompanyExposure;partial:boolean;total:number;funds:Group[];look:Data["look"];hidden:boolean;close:()=>void}){
 const classes=Array.from(new Set([...row.via.map(r=>r.ticker),...row.shares.map(r=>r.ticker)]))
 return <Modal title={row.ticker+" · 公司敞口"} className="incomeModal" close={close}>
 <div className="stack">
 <div className="summary"><div><small>已识别合计</small><b>{amount(row.value,hidden)}</b></div><div><small>占组合</small><b>{percent(ratio(row.value,total))}</b></div></div>
 {classes.length>1&&<small>已合并 {classes.join(" 和 ")}，各股类的持仓记录保持独立。</small>}
 <div>
 <div className="flex between"><b>直接持有</b><b>{row.direct?amount(row.direct,hidden):"—"}</b></div>
 {row.shares.map(p=><div className="exposurePart" key={p.id}><BrokerIcon account={p.account}/><div>{brokerLabel(p.account)}<small>{p.ticker} · {hidden?"••••":fmt(p.units,8,0)+" 股 × "+usd(p.price)}</small></div><b>{amount(market(p),hidden)}</b></div>)}
 {!row.direct&&<small>仅通过基金持有</small>}
 </div>
 {!!funds.length&&<div><div className="flex between"><b>通过基金</b><b>{row.indirect?amount(row.indirect,hidden):partial?"待更新":"—"}</b></div>
 {funds.map(f=>{
  const pieces=row.via.filter(p=>p.fund===f.ticker)
  const weight=sum(pieces,p=>p.weight)
  const meta=look[f.ticker]
  return <div className="exposurePart" key={f.ticker}><Logo ticker={f.ticker}/><div><b>{f.ticker}</b>
  {weight>0?<><small>{amount(f.value,hidden)} × {weightText(weight)}</small>
  {pieces.length>1&&<small>{pieces.map(p=>p.ticker+" "+weightText(p.weight)).join(" + ")}</small>}</>:<small>{meta?.components.length?"本表未列入":"权重待更新"}</small>}
  {meta?.date&&<small>权重截至 {meta.date}</small>}</div>
  <b>{weight?amount(sum(pieces,p=>p.amount),hidden):!meta?.components.length?"待更新":"—"}</b></div>
 })}
 </div>}
 {partial&&<small>含手动或未完整披露的权重，合计仅含已识别部分。</small>}
 <small>按未舍入的权重和金额汇总，显示值可能相差一美分。基金成分随披露更新，估算市值随行情更新。</small>
 </div></Modal>
}

function FundDetails({fund,file,auto,hidden,busy,save,data,close,demo}:Props&{fund:Group;file?:Data["look"][string];auto?:Disclosure;close:()=>void}){
 const [query,search]=useState(""),[limit,expand]=useState(10)
 const [editing,setEdit]=useState(!file?.components.length),[error,err]=useState("")
 const [restore,askRestore]=useState(false)
 const ticker=fund.ticker,manual=!!data.look[ticker]?.components.length
 const list=useMemo(()=>[...file?.components??[]].sort((a,b)=>b.weight-a.weight).filter(r=>matches(r.ticker,query)||r.ticker.includes(query.trim().toUpperCase())),[file,query])
 async function persist(entry?:Data["look"][string]){
  const look={...data.look}
  if(entry)look[ticker]=entry
  else delete look[ticker]
  if(await save({...data,look}))close()
  else err("未能保存，请核对数据或刷新后重试。")
 }
 return <Modal title={ticker+" · 成分权重"} close={close} className="incomeModal">
 {!editing&&file?<div className="stack">
 <div className="summary"><div><small>基金市值</small><b>{amount(fund.value,hidden)}</b></div>
 <div><small>股票覆盖率</small><b>{percent(coverage(file)??0)}</b></div></div>
 <div><small>权重截至 {file.date} · {file.components.length} 只股票</small>
 {knownFund(ticker)&&auto&&!manual?<a className="textButton" href={fileUrl(ticker,auto)} target="_blank" rel="noreferrer noopener">{fileLabel(ticker,auto)} 持仓披露</a>:<small>{demo?"演示权重":"手动权重 · 仅金额跟随行情"}</small>}</div>
 <Query scope={"搜索 "+ticker+" 成分股"} term={query} set={s=>{search(s);expand(10)}}/>
 <div className="fundFile">
 <div><small>代码</small><small>基金权重</small><small>对应市值</small></div>
 {list.slice(0,limit).map(p=><div key={p.ticker}><b>{p.ticker}</b><span>{weightText(p.weight)}</span><span>{amount(fund.value*p.weight/100,hidden)}</span></div>)}
 {!list.length&&<small>没有匹配的成分股</small>}</div>
 <More count={list.length} limit={limit} expand={expand}/>
 <small>仅计入可识别的股票，不把现金、衍生品或权重舍入差额分摊给股票。基金权重与持仓价格可能来自不同日期。</small>
 <div className="flex between fundActions"><button className="textButton flex" onClick={()=>setEdit(true)}><Pencil size={15}/>手动设置</button>
 {auto&&manual&&<button className="secondary" onClick={()=>askRestore(true)}>恢复自动权重</button>}</div>
 {auto&&manual&&restore&&<div className="stack"><small>将移除该基金的手动权重，改用 {auto.date} 的披露。持仓不会改变。</small>
 <button className="primary" disabled={busy} onClick={()=>persist()}>确认恢复</button></div>}
 {error&&<small role="alert" className="down">{error}</small>}
 </div>:<form className="stack" onSubmit={e=>{
  e.preventDefault()
  const f=new FormData(e.currentTarget)
  const components=String(f.get("weights")).split("\n").filter(x=>x.trim()).map(line=>{
   const [symbol,percent,...more]=line.trim().toUpperCase().split(/[，,\s]+/)
   return {ticker:symbol,weight:more.length?NaN:Number(percent?.replace(/%$/,""))}
  })
  if(!components.length||components.some(x=>!/^[A-Z0-9][A-Z0-9.-]{0,14}$/.test(x.ticker)||!Number.isFinite(x.weight)||x.weight<=0)||sum(components,x=>x.weight)>100.00000001||new Set(components.map(x=>x.ticker)).size!==components.length)return err("请检查代码和正权重，不能重复，合计不超过 100%。")
  void persist({date:String(f.get("date")),components})
 }}>
 <label>成分截至日期<input type="date" max={today()} name="date" required defaultValue={file?.date||today()}/></label>
 <label>代码与权重（%）<textarea rows={9} name="weights" placeholder={"MSFT 5\nAAPL 4"} defaultValue={file?.components.map(x=>x.ticker+" "+x.weight).join("\n")}/></label>
 <small>每行一个代码和百分数，可只填关注的公司。{auto?"手动保存后将优先使用这份权重，可随时恢复自动。":""}</small>
 {error&&<span role="alert" className="down">{error}</span>}
 <div className="actions">{!!file?.components.length&&<button className="secondary" type="button" onClick={()=>setEdit(false)}>返回</button>}<button disabled={busy} className="primary">保存权重</button></div>
 </form>}
 </Modal>
}

export function SimulatedExposure({items,look,pos,delta,next,hidden}:{items:Pos[];look:Data["look"];pos:Group;delta:number;next:number;hidden:boolean}){
 const [open,toggle]=useState(false)
 const affected=useMemo(()=>open?affectedCompanies(items,look,pos.kind,pos.ticker):[],[open,items,look,pos.kind,pos.ticker])
 if(!next||!(pos.kind==="指数基金"||pos.kind==="个股"))return null
 const total=sum(items,market)
 return <section className="card module simLook">
 <button className="flex between" aria-expanded={open} onClick={()=>toggle(!open)}><b>模拟后的公司敞口 · {pos.ticker}</b><ChevronDown size={18}/></button>
 {open&&<>{affected.length?<><div className="fundFile">
 <div><small>公司</small><small>调仓前</small><small>调仓后</small></div>
 {affected.map(x=><div key={x.ticker}><b>{x.ticker}</b><span>{percent(ratio(x.value,total))}</span>
 <span><b>{percent(ratio(Math.max(0,x.value+delta*x.weight),next))}</b>{!hidden&&<small>{usd(delta*x.weight,true)}</small>}</span></div>)}
 </div><small>{pos.kind==="指数基金"?"列出该基金前五大已识别公司。":""}占比按直接和间接市值合计计算。{!hidden&&"金额为相对当前的公司敞口变化，含模拟价格影响。"}仅供模拟。</small></>:<small>基金成分权重待更新。</small>}</>}
 </section>
}
