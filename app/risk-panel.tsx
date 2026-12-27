"use client"
import {useMemo,useState,useRef,type ReactNode} from "react"
import {ChevronDown,Plus,RefreshCcw,Search,X} from "lucide-react"
import {Modal} from "./ui"
import {pct,ratio,usd} from "./model"
import {chips,classDate} from "./sectors"
import {chipKey,stressTest,undivided,type Bucket,type Risk,type Shock,type Target} from "./risk"
import {matches} from "./look-through"

const money=(value:number,hide:boolean)=>hide?"••••":value>0&&value<.005?"<$0.01":usd(value)
const share=(value:number,base:number)=>!base?"—":value>0&&ratio(value,base)<.005?"<0.01%":pct(ratio(value,base))
const preset=[
 {name:"半导体",key:chipKey,drop:20},
 {name:"英伟达",key:"asset:NVDA",drop:30},
 {name:"BTC",key:"asset:BTC",drop:50}
]
const custom="custom"
function starter(risk:Risk){
 const specials=["asset:NVDA","asset:TSM","asset:AVGO"].filter(k=>risk.targets.has(k))
 const keys=specials.length?specials:risk.options.filter(x=>x.kind!=="行业").slice(0,2).map(x=>x.key)
 return keys.map(key=>({key,drop:20}))
}

function SectorDialog({row,total,hide,close,apply}:{row:Bucket;total:number;hide:boolean;close:()=>void;apply?:()=>void}){
 const [search,set]=useState("")
 const rows=row.members.filter(x=>matches(x.name,search))
 const cash=row.name==="现金",other=row.name===undivided
 return <Modal title={row.name+" · 构成"} close={close} className="incomeModal">
 <div className="stack">
 <div className="summary"><div><small>合计市值</small><b>{money(row.value,hide)}</b></div>
 <div><small>占组合</small><b>{share(row.value,total)}</b></div></div>
 {other?<small>这部分包括基金现金、非股票资产、权重舍入差额及无披露部分。按基金列出，暂不分配行业。</small>:
 <div className="rxPair"><span>直接持有<b>{money(row.direct,hide)}</b></span><span>通过基金<b>{money(row.via,hide)}</b></span></div>}
 {apply&&<button className="secondary" onClick={apply}>模拟该行业下跌</button>}
 {row.members.length>8&&<label className="search rxFind"><Search size={17}/><input aria-label="筛选行业成分" placeholder="按代码或公司搜索" value={search} onChange={e=>set(e.target.value)}/></label>}
 <div className="rxLedger">
 {rows.map(x=><div key={x.name}>
 <div><b>{x.name}</b>{!other&&!cash&&<div className="rxSources">{x.direct>0&&<small>直接 {money(x.direct,hide)}</small>}{x.via>0&&<small>基金 {money(x.via,hide)}</small>}</div>}</div>
 <div><b>{money(x.value,hide)}</b><small>占组合 {share(x.value,total)}</small></div>
 </div>)}
 {!rows.length&&<small>未找到对应持仓。</small>}</div>
 </div></Modal>
}

function TargetDialog({targets,selected,accept,close}:{targets:Target[];selected:Shock[];accept:(id:string)=>void;close:()=>void}){
 const [term,set]=useState(""),[count,more]=useState(18)
 const choices=targets.filter(x=>!selected.some(s=>s.key===x.key)&&
  (matches(x.name,term)||x.kind.includes(term.trim())||(x.name===chips&&"芯片".includes(term.trim()))))
 return <Modal title="添加压力测试标的" close={close} className="incomeModal"><div className="stack">
 <label className="search rxFind"><Search size={17}/><input aria-label="搜索压力测试标的" autoComplete="off" placeholder="公司代码、行业或基金" value={term} onChange={e=>{set(e.target.value);more(18)}}/></label>
 <div className="rxChoices">{choices.slice(0,count).map(x=><button type="button" key={x.key} onClick={()=>accept(x.key)}>
 <span>{x.name}</span><small>{x.kind}</small><Plus size={16}/></button>)}</div>
 {!choices.length?<small>没有匹配的未选标的。</small>:choices.length>count&&<button className="textButton" onClick={()=>more(count+30)}>查看更多</button>}
 </div></Modal>
}

export function RiskPanel({risk,hidden,demo,showFunds,overview}:{overview:ReactNode;risk:Risk;hidden:boolean;demo:boolean;showFunds:()=>void}){
 const stress=useRef<HTMLDetailsElement>(null)
 const [expanded,expand]=useState(false),[detail,open]=useState(""),[picking,pick]=useState(false)
 const available=preset.filter(x=>risk.targets.has(x.key))
 const [mode,select]=useState(available[0]?.key??custom)
 const [draft,update]=useState<Shock[]>(()=>starter(risk))
 const [changes,change]=useState<Record<string,number>>({})
 const applied=available.find(x=>x.key===mode)
 const manual=!applied
 const inputs=useMemo(()=>{
  const selected=preset.find(x=>x.key===mode&&risk.targets.has(x.key))
  return selected?[{key:selected.key,drop:changes[selected.key]??selected.drop}]:draft.filter(x=>risk.targets.has(x.key))
 },[mode,changes,draft,risk])
 const outcome=useMemo(()=>stressTest(risk,inputs),[risk,inputs])
 const selected=risk.buckets.find(x=>x.name===detail)
 const total=risk.total
 const [showLoss,explain]=useState(false)
 const canShock=risk.targets.size>0
 const top=risk.buckets[0]
 if(!total||!top)return <section className="card module"><h2>行业与风险</h2><small>当前账户没有可分析的资产。</small></section>
 function setDrop(key:string,drop:number){
  if(manual)update(xs=>xs.map(s=>s.key===key?{...s,drop}:s))
  else change({...changes,[key]:drop})
 }
 function jump(){
  if(stress.current)stress.current.open=true
  requestAnimationFrame(()=>document.getElementById("stress")?.scrollIntoView({block:"start",behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"}))
 }
 function toSector(key:string){
  open("")
  if(key===chipKey)select(key)
  else{select(custom);update([{key,drop:20}])}
  jump()
 }
 const moneyNow=(x:number)=>money(x,hidden)
 const main=top
 const selectedIndustry=selected&&"sector:"+selected.name
 const allocations=risk.buckets.slice(0,expanded?risk.buckets.length:6)
 return <>
 {demo&&<small>演示数据使用假设的基金成分，仅供体验。</small>}
 <div className="vGrid vRiskGrid"><div className="vSide">{overview}</div><div className="vSide">
 <section className="card module rxSector">
 <div className="flex between rxHeading"><h2>行业分布</h2><div className="flex"><button className="textButton" onClick={showFunds}>查看基金</button></div></div>
 <div className="rxFocus">
 <div><small>{main.name} · 占组合</small><strong>{share(main.value,total)}</strong></div>
 <div><small>直接持有 <b>{main.direct?moneyNow(main.direct):"无"}</b></small><small>通过基金 <b>{main.via?moneyNow(main.via):risk.unresolved>1e-8?"未识别":"无"}</b></small></div>
 </div>
 <div className="rxLegend"><span>直接持有</span><span>通过基金</span><small>点行业看构成</small></div>
 <div className="rxBars">{allocations.map(b=><button key={b.name} onClick={()=>open(b.name)} aria-label={"查看"+b.name+"构成"}>
 <span className="rxBarLabel"><span>{b.name}</span><span>{moneyNow(b.value)}</span><b>{share(b.value,total)}</b></span>
 <span className="bar"><i style={{width:ratio(b.direct,total)+"%"}}/><i style={{width:ratio(b.via,total)+"%"}}/></span>
 </button>)}</div>
 {risk.buckets.length>6&&<button className="textButton rxFold" aria-expanded={expanded} onClick={()=>expand(!expanded)}>{expanded?"收起":"查看全部 "+risk.buckets.length+" 类"}<ChevronDown size={16}/></button>}
 {risk.unresolved>1e-8&&<small>未识别行业占组合 {share(risk.unresolved,total)}。</small>}
 <details className="rxExplain"><summary>分类与计算依据</summary>
 <p>按公司主营业务分组，参考<a href="https://en.wikipedia.org/wiki/List_of_S%26P_500_companies" rel="noreferrer" target="_blank">标普 500 成分表</a>、<a href="https://en.wikipedia.org/wiki/List_of_NASDAQ-100_companies" rel="noreferrer" target="_blank">纳斯达克 100 成分表</a>及 <a href="https://www.vaneck.com/us/en/investments/semiconductor-etf-smh/" rel="noreferrer" target="_blank">VanEck 持仓</a>。分类表核对日期为 {classDate}，采用本站口径。新代码待识别时单列。</p>
 <p>每只基金按最新持仓市值乘以可用成分权重拆分。芯片设计、制造、材料与设备计入半导体，设计软件归其他信息科技。未拆分余额仍计入组合总额。</p></details>
 </section>
 <details className="card vStress vFold" id="stress" ref={stress}>
 <summary>压力测试<small>模拟下跌</small><ChevronDown size={17}/></summary>
 <section className="module rxStress">
 <div className="flex between rxHeading"><h2>模拟情景</h2>
 {canShock&&<button className="textButton flex" onClick={()=>{change({});update(starter(risk));select(available[0]?.key??custom);explain(false)}}><RefreshCcw size={14}/>重置</button>}</div>
 {canShock?<><div className="seg rxModes" role="group" aria-label="模拟情景">
 {available.map(x=><button key={x.key} aria-pressed={applied===x} onClick={()=>select(x.key)}>{x.name}</button>)}
 <button aria-pressed={manual} onClick={()=>select(custom)}>自定义</button></div>
 <div className="rxSliders">{inputs.map(s=>{
  const target=risk.targets.get(s.key)!
  const row=outcome?.rows.find(r=>r.key===s.key)
  return <div key={s.key}>
  <div className="rxSliderLabel"><b>{target.name}</b><span>下跌 {s.drop}%</span>
  {manual&&<button aria-label={"移除 "+target.name} onClick={()=>update(draft.filter(x=>x.key!==s.key))}><X size={15}/></button>}</div>
  <input type="range" aria-label={target.name+" 跌幅"} aria-valuetext={"下跌 "+s.drop+"%"} min="0" max="100" step="1" value={s.drop} onChange={e=>setDrop(s.key,Number(e.target.value))} style={{background:"linear-gradient(to right, var(--line) "+s.drop+"%, var(--border) "+s.drop+"%)"}}/>
  {row&&<small>计入 {moneyNow(row.base)} · 损失 {moneyNow(row.loss)}{row.overlap>1e-8?" · 已剔除重叠":""}</small>}
  </div>
 })}</div>
 {manual&&inputs.length<risk.targets.size&&<button className="textButton flex rxAdd" onClick={()=>pick(true)}><Plus size={16}/>添加标的或行业</button>}
 {outcome?.overlap&&<small className="rxAlert">重叠部分只计算一次。先按指定基金的跌幅，再按公司，最后按行业。计入金额已扣除重复部分。</small>}
 {outcome?<div className="rxImpact" aria-live="polite">
 <small>组合预计变动</small><div className={outcome.loss>0?"rxNumber down":"rxNumber"}>{pct(-outcome.percent)}{!hidden&&<b>{usd(-outcome.loss)}</b>}</div>
 <div className="rxGauge"><span style={{width:Math.max(0,100-outcome.percent)+"%"}}/></div>
 <div className="rxPair"><span>当前市值<b>{moneyNow(total)}</b></span><span>模拟后市值<b>{moneyNow(outcome.after)}</b></span></div>
 <button className="rxFold" aria-expanded={showLoss} onClick={()=>explain(!showLoss)}>损失来源<ChevronDown size={15}/></button>
 {showLoss&&outcome.sources.map(([s,n])=><div className="flex between" key={s}><span>{s}</span><b>{moneyNow(n)}</b></div>)}
 </div>:<small>添加至少一个标的即可查看压力测试结果。</small>}
 <small>假设未选部分价格不变，按当前权重估算一次性冲击。仅供模拟，不会更改持仓。</small>
 {risk.unresolved>1e-8&&<small>按行业测试时，未拆分及未识别部分保持原值。</small>}</>:<small>当前仅持有现金，无可模拟的价格风险。</small>}
 </section></details>
 </div></div>
 {selected&&<SectorDialog row={selected} total={total} hide={hidden} close={()=>open("")} apply={selectedIndustry&&risk.targets.has(selectedIndustry)?()=>toSector(selectedIndustry):undefined}/>}
 {picking&&<TargetDialog targets={risk.options} selected={inputs} close={()=>pick(false)} accept={key=>{update([...inputs,{key,drop:20}]);pick(false)}}/>}
 </>
}
