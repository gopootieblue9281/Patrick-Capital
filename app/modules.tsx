"use client"
import {useMemo,useState} from "react"
import {ChevronDown,Check,CheckCircle2,Plus,Settings2,RotateCcw,Trash2} from "lucide-react"
import {Rolling} from "./rolling"
import {FundingField} from "./trade-entry"
import {postActivity,cashAt,tradingDay,type Funding} from "./journal"
import {Modal,Logo,Select,tones,AccountSelect} from "./ui"
import {type Book,type Data,type Pos,type SymbolETF,type Plan,market,groups,usd,pct,ratio,sum,fmt,today,symbols,levels,levelTotals,recordBuy,withTrades,adjustPlan,simulateOrder,kinds,brokerLabel,accountAllocations} from "./model"
import {type FundControl,resolveLook} from "./funds"
import {SimulatedExposure} from "./look-through"
export {Analyze} from "./insights"
type Props={data:Data,weights:FundControl,items:Pos[],hidden:boolean,demo:boolean,save:(data:Data)=>Promise<boolean>,busy:boolean}
function TradeEntry({s,index,data,save,busy,close,book,hidden}:{book?:Book,hidden:boolean,s:SymbolETF,index:number,data:Data,save:Props["save"],busy:boolean,close:()=>void}){
 const p=data.plans[s],eligible=data.positions.filter(x=>x.ticker===s)
 const accounts=accountAllocations(data.positions).filter(a=>eligible.some(x=>brokerLabel(x.account)===a.name)).map(a=>a.account)
 const [included,setIncluded]=useState(true),[error,setError]=useState("")
 const day=tradingDay(false)
 const [account,pick]=useState(eligible[0]?.account??""),[selected,choose]=useState<Funding|"">(""),[money,paidInput]=useState("")
 const available=cashAt(data,account),funding=selected||(available===0?"external":"")
 return <Modal title={s+" · 记录第 "+(index+1)+" 档成交"} close={close}>
 <form className="stack" onSubmit={async e=>{
 e.preventDefault()
 const f=new FormData(e.currentTarget),units=Number(f.get("units")),price=Number(f.get("price")),paid=Number(f.get("paid"))
 if(Math.abs(units*price-paid)>Math.max(.15,price*.00011))return setError("成交金额与股数乘以成交价不符，请核对。")
 try{
 if(!included&&!funding)return setError("请选择这笔钱从哪来。")
 const fields={slot:index+1,date:String(f.get("day")),account,units,price,paid}
 const d=included?recordBuy(data,s,{...fields,round:p.round??1,included:true}):postActivity(data,{...fields,id:crypto.randomUUID(),ticker:s,kind:"指数基金",action:"buy",funding:funding||"external"},book)
 if(await save(d))close()
 }catch(e){setError(e instanceof Error?e.message:"请核对成交信息。")}
 }}>
 <label>成交日（美东）<input type="date" name="day" defaultValue={day} max={day} required/></label>
 <div className="accountField">成交账户<AccountSelect label="成交账户" accounts={accounts} extra="fieldSelect" value={account} onChange={a=>{pick(a);choose("")}}/></div>
 <div className="formGrid"><label>成交股数<input name="units" type="number" step="any" min="0.00000001" required/></label>
 <label>成交价（美元）<input name="price" type="number" step="any" min=".0001" required/></label></div>
 <label>实际投入（美元）<input name="paid" value={money} onChange={e=>paidInput(e.target.value)} type="number" min=".01" step=".01" required placeholder="按本次实际金额填写"/></label>
 <label className="check"><input type="checkbox" checked={included} onChange={e=>setIncluded(e.target.checked)}/>这笔成交已计入持仓</label>
 {included?<small>仅归档，不重复增加持仓或资金。</small>:<>
 <FundingField buy available={available} paid={+money} value={funding} choose={choose} hidden={hidden}/>
 <small>仅用于未记入的买入。同步更新持仓、成本和今天的快照。</small></>}
 {error&&<small role="alert" className="down">{error}</small>}
 <button className="primary" disabled={busy||!accounts.length}>{included?"保存执行记录":"保存并更新持仓"}</button>
 </form></Modal>
}
export function Strategy({data,save,busy,demo,hidden,connected,book}:Props&{connected:boolean,book?:Book}){
 const [editing,edit]=useState<SymbolETF|null>(null)
 const [entry,openEntry]=useState<{s:SymbolETF,index:number}|null>(null)
 const [expanded,expand]=useState<Record<string,boolean>>({})
 return <div className="sectionStack"><div className="strategyGrid">{symbols.map(s=>{
 const p=data.plans[s],d=p.high&&p.price?ratio(p.high-p.price,p.high):0
 const rows=p.trades||[],tiers=levelTotals(p),pending=rows.filter(t=>t.slot===0)
 const money=(v:number)=>hidden?"••••":usd(v)
 const additions=rows.map((t,id)=>({t,id})).filter(({t})=>t.slot!==-2)
 const classify=(id:number,slot:number)=>save({...data,plans:{...data.plans,[s]:withTrades(p,rows.map((t,i)=>i===id?{...t,slot,originalSlot:undefined}:t))}})
 return <section key={s} className="card module plan"><div className="flex between"><div className="flex"><Logo ticker={s}/><h2>{s}</h2></div><button className="secondary" disabled={busy} onClick={()=>edit(s)}><Settings2 size={17}/>设置</button></div>
 <div className="summary"><div><small>参考价</small><b>{p.price?usd(p.price):"—"}</b></div><div><small>参考高点</small><b>{p.high?usd(p.high):"—"}</b></div><div><small>当前回撤</small><b>{p.high&&p.price?pct(-d):"—"}</b></div></div>
 <small className="peakNote">{p.peakDate?"Massive · "+p.peakDate+" · 拆股调整后"+(p.peakSource==="high"?"盘中高点":"收盘高点"):"已记录高点 · 日期待核"}</small>
 <div className="tiers">
 <div className="tierRow tierHeader"><span>回撤</span><span>触发价</span><span>次数</span><span>累计投入</span><span/></div>
 {levels[s].map((level,i)=>{
 const key=s+i,open=!!expanded[key],{count,paid}=tiers[i]
 return <div key={level}>
 <button type="button" className="tierRow tierButton" aria-expanded={open} aria-label={s+" 第 "+(i+1)+" 档，"+count+" 次，"+money(paid)} onClick={()=>expand(old=>({...old,[key]:!open}))}>
 <b>−{level}%</b><span>{p.high?usd(p.high*(1-level/100)):"—"}</span><span>{count} 次</span><b className={count?"tierPaid":""}>{money(paid)}</b><ChevronDown size={15}/></button>
 {open&&<div className="tierDetail">
 {rows.filter(t=>t.slot===i+1).sort((a,b)=>b.date.localeCompare(a.date)).map((t,j)=><div className="tradeLine" key={j}>
 <div><b>{t.date} · {money(t.paid)}</b><small>{brokerLabel(t.account)} · {hidden?"••••":fmt(t.units,8,0)+" 股 × $"+fmt(t.price,4,2)}</small>{t.originalSlot&&<small>成交时第 {t.originalSlot} 档 · 现第 {t.slot} 档</small>}</div>
 </div>)}
 {!count&&<small>该档暂无加仓记录</small>}
 <button className="secondary" disabled={busy} onClick={()=>openEntry({s,index:i})}><Plus size={16}/>记录第 {i+1} 档加仓</button>
 </div>}</div>
 })}
 <div className="tierRow tierTotal"><b>合计</b><span/><b>{sum(tiers,t=>t.count)} 次</b><b>{money(sum(tiers,t=>t.paid))}</b><span/></div>
 </div>
 {pending.length>0&&<small className="pendingNote">{pending.length} 笔待确认，暂未计入各档。</small>}
 <details className="tradeBook" open={pending.length>0||undefined}><summary>全部成交与归档</summary>
 {!additions.length&&<small>展开上方档位即可记录加仓。</small>}
 {additions.sort((a,b)=>b.t.date.localeCompare(a.t.date)).map(({t,id})=><div className="tradeLine" key={id}>
 <div><b>{t.date} · {money(t.paid)}</b><small>{brokerLabel(t.account)} · {hidden?"••••":fmt(t.units,8,0)+" 股 × $"+fmt(t.price,4,2)}</small>{t.originalSlot&&<small>成交时第 {t.originalSlot} 档 · 现第 {t.slot} 档</small>}</div>
 <select aria-label={s+" "+t.date+" 成交归档"} disabled={busy} value={t.slot} onChange={e=>classify(id,Number(e.target.value))}>
 <option value={0}>待确认</option><option value={-1}>档外加仓</option>
 {levels[s].map((level,i)=><option key={i} value={i+1}>第 {i+1} 档 · {level}%</option>)}</select>
 </div>)}
 <small>成交按美东日期显示。调整归档只改变各档统计，不增减持仓。</small></details>
 </section>})}</div>
 <p className="footnote">{demo?"此处为演示数据。":""}点击档位查看明细或追加成交。同一档可累计多次，档外加仓单独记录。{connected?"回撤按收盘价计算，高点取近 720 个自然日的盘中高点和既有高点中的较高值。":""}行情创新高后，按实际成交价移至已达到的最深档位，每笔只计一次。</p>
 {entry&&<TradeEntry {...entry} book={book} hidden={hidden} busy={busy} save={save} data={data} close={()=>openEntry(null)}/>}
 {editing&&<PlanEditor s={editing} plan={data.plans[editing]} close={()=>edit(null)} busy={busy} save={async p=>{
 if(await save({...data,plans:{...data.plans,[editing]:p}}))edit(null)
 }}/>}</div>
}
function PlanEditor({s,plan,busy,close,save}:{s:SymbolETF,plan:Plan,busy:boolean,close:()=>void,save:(p:Plan)=>void}){
 const [high,setHigh]=useState(String(plan.high||"")),[price,setPrice]=useState(String(plan.price||""))

 const updated=adjustPlan(plan,+price,+high)
 return <Modal title={s+" 加仓设置"} close={close}><form className="stack" onSubmit={e=>{
 e.preventDefault();save(updated)
 }}>
 <div className="formGrid"><label>历史高点<input type="number" value={high} onChange={e=>setHigh(e.target.value)} min=".0001" step="any" required/></label>
 <label>策略参考价<input type="number" value={price} onChange={e=>setPrice(e.target.value)} min=".0001" step="any" required/></label></div>
 <small>独立参考价用于计算回撤，不修改持仓市值。更新持仓最新价时会同步到这里。</small>
 <button className="primary" disabled={busy}>保存设置</button></form></Modal>
}
export function Simulation({items,hidden,data,demo,weights}:Props){
 const rows=groups(items),total=sum(items,market)
 const [selected,select]=useState(()=>rows.find(x=>x.kind!=="现金")?.ticker??""),[buy,side]=useState(true),[inside,source]=useState(false),[draft,amount]=useState({key:"",text:""})
 const look=useMemo(()=>resolveLook(data.look,demo?undefined:weights.state.files),[data.look,demo,weights.state.files])
 const tradable=rows.filter(x=>x.kind!=="现金")
 const pos=tradable.find(x=>x.ticker===selected)??tradable[0]
 const [entry,setEntry]=useState("")
 const [monthly,income]=useState("300"),[goal,target]=useState("25")
 const stock=sum(items.filter(x=>x.kind==="个股"),market),need=+goal>0?Math.max(0,stock*100/+goal-total):0
 if(!pos)return <section className="card module emptyPlot">添加至少一笔非现金持仓后即可模拟。</section>
 const key=pos.ticker+(buy?"-buy":"-sell")
 const qty=draft.key===key?draft.text:buy?(pos.kind==="指数基金"||pos.ticker==="BTC"?"100":"1"):""
 const sim=simulateOrder(items,pos,buy,inside,qty,entry)
 const unit=pos.ticker==="BTC"?"BTC":"股"
 const label=sim.dollars?"买入金额（USD）":buy?"买入股数（整股）":"卖出数量（"+unit+"）"
 const valid=!sim.problem
 const money=(v:number)=>hidden?"••••":usd(v)
 return <div className="sectionStack simWrap"><div className="strategyGrid"><section className="card module simForm"><h2>模拟交易</h2>
 <div className="seg wide">{["买入","卖出"].map((v,i)=><button key={v} aria-pressed={buy===(i===0)} onClick={()=>{if(buy!==(i===0)){setEntry("");amount({key:"",text:""});side(i===0)}}}>{v}</button>)}</div>
 <label>选择资产<Select label="选择资产" extra="fieldSelect" icon={<Logo ticker={pos.ticker}/>} value={pos.ticker} options={tradable.map(r=>r.ticker)} onChange={v=>{if(v!==pos.ticker){setEntry("");amount({key:"",text:""});select(v)}}}/></label>
 <div className="formGrid"><label>{label}<input key={key} type="number" inputMode={sim.whole?"numeric":"decimal"} min={sim.dollars?"0.01":sim.whole?"1":"0"} step={sim.dollars?"0.01":sim.whole?"1":"any"} value={qty} placeholder={buy?"":"输入数量"} onChange={e=>amount({key,text:e.target.value})}/></label>
 <label>资金处理<Select label="资金处理" extra="fieldSelect" value={inside?"in":"out"} options={[{id:"out",name:buy?"新增资金":"卖出后转出"},{id:"in",name:buy?"使用组合现金":"保留为现金"}]} onChange={v=>source(v==="in")}/></label></div>
 {buy&&<div className="simPrice">
 <label htmlFor="entry44">模拟买入价（{pos.ticker==="BTC"?"USDT":"USD"}）</label>
 <button className="textButton" type="button" disabled={!entry} onClick={()=>setEntry("")}>{entry?"恢复现价":"跟随现价"}</button>
 <input id="entry44" type="text" inputMode="decimal" autoComplete="off" maxLength={22} placeholder={fmt(pos.price,8,2).replaceAll(",","")} value={entry} onChange={e=>setEntry(e.target.value)}/>
 </div>}
 <small>现价 {usd(pos.price)} · 现有 {hidden?"••••":fmt(pos.units,8,0)} {unit} · 现金 {money(sim.cash)}</small>
 {!valid&&qty!==""&&<p className="down" role="alert">{sim.problem}</p>}
 <div className="flex between"><b>交易金额</b><h2>{valid&&!hidden?<Rolling text={money(sim.value)}/>:valid?"••••":"—"}</h2></div>
 {sim.dollars&&valid&&<div className="flex between"><small>预计买入</small><b>{hidden?"••••":"≈ "+fmt(sim.units,8,0)+" "+unit}</b></div>}
 </section><section className="card module"><h2>调仓前后</h2>
 {valid?<><div className="summary"><div><small>调仓前 · {pos.ticker}</small><b>{pct(sim.previous)}</b></div><div><small>调仓后 · {pos.ticker}</small><b className="up">{sim.next?pct(sim.share):"—"}</b></div></div>
 {buy&&<div className="simBasis" aria-live="polite">
 <div><span>买入后均价</span><b>{hidden?"••••":sim.average===null?"—":"$"+fmt(sim.average,4,2)}</b></div>
 <div><span>原均价</span><b>{hidden?"••••":sim.average===null?"—":"$"+fmt(pos.cost,4,2)}</b></div>
 <div><span>每{unit==="股"?"股":"枚"}成本变化</span><b>{hidden?"••••":sim.costChange===null?"—":Math.abs(sim.costChange)<.00005?"持平":(sim.costChange<0?"降低 ":"增加 ")+"$"+fmt(Math.abs(sim.costChange),4,2)}</b></div>
 <div><span>回本所需涨幅</span><b>{hidden?"••••":sim.recovery===null?"—":sim.recovery<1e-9?"无需上涨":sim.recovery<.005?"<0.01%":pct(sim.recovery)}</b></div>
 <small>{sim.average===null?"部分持仓缺少成本，暂不估算均价。":entry?"原持仓按模拟价重估，回本涨幅从模拟价算起。":"按持仓数量加权，从现价计算回本涨幅。"}{pos.ticker==="BTC"?" 1 USDT ≈ 1 USD。":""}</small>
 </div>}
 <div className="barList"><small className="compareLabel">调仓前　　 调仓后</small>{sim.weights.map(({kind,before,after})=>
 <div key={kind}><div className="flex between"><span>{kind}</span><span>{pct(before)}　<b>{sim.next?pct(after):"—"}</b></span></div><div className="bar"><i style={{width:after+"%",background:tones(kind)}}/></div></div>)}</div>
 <div className="flex between">调仓后总资产 <b>{hidden?"••••":<Rolling text={money(sim.next)}/>}</b></div></>:<p>请输入有效的交易信息。</p>}
 </section></div>
 {valid&&<SimulatedExposure items={items} look={look} pos={pos} delta={sim.delta} next={sim.next} hidden={hidden}/>}
 <section className="card module"><h2>不卖个股，靠新增资金稀释仓位</h2>
 <div className="formGrid"><label>目标个股占比 (%)<input type="number" min=".01" max="100" value={goal} onChange={e=>target(e.target.value)}/></label><label>每月新增指数投资 (USD)<input type="number" min="1" value={monthly} onChange={e=>income(e.target.value)}/></label></div>
 {+goal>0&&+goal<=100&&+monthly>0?<div className="summary"><div><small>当前个股占比</small><b>{pct(ratio(stock,total))}</b></div><div><small>需新增资金</small><b>{money(need)}</b></div><div><small>预计月数</small><b>{Math.ceil(need/+monthly)}</b></div></div>:<p className="down">目标占比须大于 0 且不超过 100%，每月投入须大于 0。</p>}
 <small>基于当前筛选组合，两个模拟独立计算。其余资产价格不变，忽略费用、税费和分红，稀释模拟的新增资金均投入指数基金。不会修改持仓或提交订单。</small></section>
 </div>
}
