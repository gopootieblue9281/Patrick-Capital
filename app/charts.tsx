"use client"
import {useState,useEffect,useMemo,useRef,useId} from "react"
import {Eye,EyeOff,Info,ChartSpline,ChevronRight} from "lucide-react"
import {Select,colors,tones,BrokerIcon} from "./ui"
import {type Data,type Pos,type AccountOrigin,market,sum,pct,usd,fmt,ratio,kinds,today,accountAllocations,brokerLabel,valuationRows} from "./model"
import {MixChart} from "./mix-chart"
import {Rolling} from "./rolling"
import {DailyLink} from "./pulse-view"
import {RecordDetail,RecordEditor} from "./asset-history"
const periods=["1月","3月","6月","1年","全部"]
type Dot={date:string,value:number,ref?:number,origin?:AccountOrigin,live?:boolean}
const path=[0,.04,.01,.08,.06,.13,.11,.16,.09,.12,.07,.17,.19,.14,.25,.28,.31,.26,.35,.33,.22,.25,.14,.10,.19,.15,.23,.29,.26,.32,.30,.38,.41,.48,.45,.55,.49,.53,.62,.59,.65,.56,.63,.59,.64,.68,.58,.52,.55,.46,.50,.55,.61,.58,.68,.73,.70,.78,.72,.79,.82,.9,.81,.89,.85,.95,.9,.94,.97,1]
const ref=[0,.012,-.03,.015,.035,.07,.023,.08,.05,.015,-.021,.04,.14,.10,.16,.23,.13,.10,.02,.08,.11,.14,.11,.19,.23,.28,.26,.33,.35,.29,.32,.36,.35,.32,.29,.33,.35,.27,.29,.22,.3,.34,.32,.41,.43,.38,.45,.42,.48,.46,.53,.49,.54,.57]
function interp(arr:number[],i:number){const x=(arr.length-1)*i;return arr[Math.floor(x)]+(arr[Math.ceil(x)]-arr[Math.floor(x)])*(x%1)}
function demoSeries(total:number,period:string,bench:string,asOf:string){
 const k=periods.indexOf(period)
 const days=[30,91,183,365,730][k],growth=[.0316,.0542,.1026,.1824,.3245][k]
 const start=total/(1+growth),end=Date.parse(asOf)
 let seed=58292+23*k
 function random(){seed=(1664525*seed+1013904223)>>>0;return seed/4294967296-.5}
 const n=Math.min(days,320)
 return Array.from({length:n+1},(_,i)=>{
 const f=i/n,env=i===0||i===n?0:1
 const main=interp(path,f)+env*(random()*.074+.016*Math.sin(i*.71+k)+.018*Math.cos(i*.14+k))
 const b=(interp(ref,f)+env*random()*.065)*(bench==="ndx"?1.35:1)
 return {date:new Date(end-Math.round((1-f)*days)*86400000).toISOString().slice(0,10),value:start*(1+growth*main),ref:start*(1+growth*b)}
 })
}
function realSeries(data:Data,period:string,bench:string,account?:string,origins?:AccountOrigin[]):Dot[]{
 const all=valuationRows(data,account,origins),day=all.at(-1)?.date||data.asOf
 const limit=Date.parse(day)-[30,91,183,365,100000][periods.indexOf(period)]*86400000
 const items=all.filter(x=>Date.parse(x.date)>=limit)
 const key=bench==="ndx"?"ndx":"sp"
 const base=items[0]?.[key]
 return items.map(x=>({date:x.date,value:x.total,origin:x.origin,live:x.live,ref:base&&x[key]?x[key]!/base*items[0].total:undefined}))
}
function formatTick(value:number){
 if(value>=1000000)return "$"+fmt(value/1000000,2,0)+"M"
 return "$"+fmt(value,2,0)
}
function Performance({dots,benchmark,hidden,period,selected,scope}:{scope?:string;selected?:number;dots:Dot[],benchmark:string,hidden:boolean,period:string}){
 const [hover,setHover]=useState<number|null>(null)
 const wrap=useRef<HTMLDivElement>(null)
 const [width,measure]=useState(630)
 const id="fill"+useId().replace(/:/g,"")
 useEffect(()=>{
 const ob=new ResizeObserver(e=>measure(Math.max(220,e[0].contentRect.width)))
 ob.observe(wrap.current!);return ()=>ob.disconnect()
 },[])
 const small=width<480
 const w=width-(hidden?10:small?61:80),h=small?155:202
 const include=benchmark!=="none"&&dots.every(x=>x.ref!==undefined)
 const all=dots.flatMap(d=>include?[d.value,d.ref!]:[d.value])
 const max=Math.max(...all),min=Math.min(...all)
 const extent=max-min||max*.02||1
 const unit=Math.pow(10,Math.floor(Math.log10(extent/4)))
 const step=Math.ceil((extent*1.15/4)/unit*4)*unit/4
 const low=Math.max(0,Math.round(((max+min)/2-step*2)/(unit/4))*unit/4),high=low+step*4
 const y=(v:number)=>h-((v-low)/(high-low))*h
 const time=useMemo(()=>dots.map(d=>Date.parse(d.date)),[dots]),span=time[time.length-1]-time[0]||1
 const x=(i:number)=>dots.length===1?(w+4)/2:4+(time[i]-time[0])/span*(w-4)
 const curve=(b:boolean)=>dots.map((v,i)=>(i?"L":"M")+x(i).toFixed(2)+","+y(b?v.ref!:v.value).toFixed(2)).join(" ")
 const main=useMemo(()=>curve(false),[dots,width,include,hidden])
 const compared=useMemo(()=>include?curve(true):"",[dots,width,include,hidden])
 const last=dots.length-1,ix=hover===null?(selected??last):Math.min(hover,last),point=dots[ix]
 const nt=Math.min(Math.ceil(span/86400000),small?4:6)
 function label(v:number){
 const d=new Date(time[0]+span*v)
 return period==="全部"&&span>320*86400000?d.getUTCFullYear()+"."+String(d.getUTCMonth()+1).padStart(2,"0"):period==="1月"||period==="3月"||span<86400000*160?(d.getUTCMonth()+1)+"/"+d.getUTCDate():(d.getUTCMonth()+1)+"月"
 }
 const ticks=[0,1,2,3,4]
 const formatAxis=(i:number)=>{
 const v=high-i*(high-low)/4
 return formatTick(v)
 }
 return <div className="plot" ref={wrap} tabIndex={0} role="img" aria-label={(scope??"资产")+"走势，"+dots.length+" 个估值日，使用左右方向键查看各日期"} onKeyDown={e=>{
 if(["ArrowLeft","ArrowRight"].includes(e.key)){e.preventDefault();setHover(Math.min(last,Math.max(0,ix+(e.key==="ArrowLeft"?-1:1))))}
 if(e.key==="Escape")setHover(null)
 }} onBlur={()=>setHover(null)} onPointerMove={e=>{
 const box=e.currentTarget.getBoundingClientRect(),px=e.clientX-box.left
 let l=0,r=last
 while(r-l>1){const mid=(l+r)>>1;if(x(mid)<px)l=mid;else r=mid}
 setHover(Math.abs(px-x(l))<Math.abs(x(r)-px)?l:r)
 }} onPointerLeave={()=>setHover(null)} onPointerCancel={()=>setHover(null)} onPointerUp={e=>{if(e.pointerType==="touch")setHover(null)}}>
 <svg viewBox={"0 -10 "+width+" "+(h+50)} width="100%" height="100%" preserveAspectRatio="none" aria-hidden="true">
 <defs><linearGradient id={id} x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="var(--area)" stopOpacity=".28"/><stop offset="100%" stopColor="var(--area)" stopOpacity=".015"/></linearGradient></defs>
 {ticks.map(i=><g key={i}><line x1="4" x2={w} y1={h*i/4} y2={h*i/4} stroke="var(--grid)" strokeDasharray="3 4"/>{!hidden&&<text x={width-1} y={h*i/4+4} textAnchor="end">{formatAxis(i)}</text>}</g>)}
 {dots.length>1&&<g className="trace" key={period+"-"+dots[0].date}><path d={main+" L"+w+","+h+" L4,"+h+"Z"} fill={"url(#"+id+")"}/>
 {include&&<path d={compared} fill="none" stroke="var(--ref)" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round" strokeDasharray="4 5"/>}
 <path d={main} fill="none" stroke="var(--line)" strokeWidth={small?2:2.6} strokeLinejoin="round" strokeLinecap="round"/></g>}
 {dots[0].origin&&<circle cx={x(0)} cy={y(dots[0].value)} r="4" fill="var(--card)" stroke="var(--line)" strokeWidth="2"/>}
 {selected!==undefined&&dots.map((p,i)=><circle key={p.date} cx={x(i)} cy={y(p.value)} r="3.8" fill="var(--card)" stroke="var(--line)" strokeWidth="2"/>)}
 {dots.length===1?<text x={x(0)} y={h+30} textAnchor="middle">{dots[0].date}</text>:selected!==undefined&&dots.length<=4?dots.map((p,i)=><text key={p.date} x={x(i)} y={h+30} textAnchor={i===0?"start":i===last?"end":"middle"}>{p.date.slice(5).replace("-","/")}</text>):Array.from({length:nt+1},(_,i)=><text key={i} y={h+30} x={4+(w-4)*i/nt} textAnchor={i===0?"start":i===nt?"end":"middle"}>{label(i/nt)}</text>)}
 {hover!==null&&<line x1={x(ix)} x2={x(ix)} y1="0" y2={h} stroke="var(--muted)" strokeDasharray="3 3"/>}
 <circle cx={x(ix)} cy={y(point.value)} r="9" fill="var(--line)" opacity=".15"/><circle cx={x(ix)} cy={y(point.value)} r="4.7" fill="var(--line)" stroke="var(--card)" strokeWidth="1.8"/>
 </svg>
 {hover!==null&&<div className="tip" style={{left:Math.min(width-161,Math.max(0,x(ix)+(x(ix)>width/2?-165:12))),top:0}}>
 <small>{point.date}{point.origin?" · 导入参考":point.live?" · 当前估值":""}</small><strong>{hidden?"••••••":usd(point.value)}</strong>{include&&<small>{benchmark==="sp"?"标普 500":"纳斯达克 100"}<br/>{hidden?"••••••":usd(point.ref!)}</small>}</div>}
 </div>
}
export function Balance({data,receipts,items,demo,hidden,hide,account,origins,info,history,compare,daily}:{receipts?:import('./pulse').Receipt[],daily:()=>void,compare:()=>void,history:()=>void,data:Data,items:Pos[],demo:boolean,hidden:boolean,hide:()=>void,account?:string,origins:AccountOrigin[],info:()=>void}){
 const all=!account,scope=account?brokerLabel(account):"我的组合"
 const [period,change]=useState("1年"),[benchmark,setBench]=useState("sp")
 const total=sum(items,market),base=sum(items,p=>p.cost*p.units)
 const dots=useMemo<Dot[]>(()=>demo&&total>0?demoSeries(total,period,benchmark,data.asOf):realSeries(data,period,benchmark,account,origins),[total,period,benchmark,demo,account,origins,data])
 const has=dots.length>1
 const delta=has?dots.at(-1)!.value-dots[0].value:total-base
 const rate=ratio(delta,has?dots[0].value:base)
 const offerBenchmark=has&&(demo||dots.every(x=>x.ref!==undefined)||all&&(benchmark==="none"||data.snapshots.some(x=>x.sp||x.ndx)))
 const type=!demo&&has?"区间资产变动":has?(period==="全部"?"累计":"近 "+period.replace("月"," 个月").replace("年"," 年"))+(demo?"收益":"变动"):"持仓盈亏"
 return <section className="card balance">
 <div className="balanceHead"><div className="flex assetLabel">{!all?"账户持仓市值":"投资组合市值"} <span>(USD)</span><button className="icon tiny" onClick={hide} aria-label={hidden?"显示金额":"隐藏金额"}>{hidden?<EyeOff size={18}/>:<Eye size={18}/>}</button></div>
 <div className="seg">{periods.map(p=><button key={p} aria-pressed={p===period} onClick={()=>change(p)}>{p}</button>)}</div></div>
 <div className="amount">{hidden?"••••••":<Rolling text={usd(total)}/>}</div>
 <div className="flex performance"><span className={delta<0?"down":"up"}>{hidden?"••••":usd(delta,true)}</span>{(has?dots[0].value:base)>0&&<span className={"percent "+(delta<0?"down":"up")}>{pct(rate,true)}</span>}<span className="period">{type}</span></div>
 {!demo&&<DailyLink data={data} receipts={receipts} hidden={hidden} account={account} open={daily}/>}
 {has||(!all&&dots.length===1)?<Performance key={scope+"-"+period} scope={scope} dots={dots} benchmark={benchmark} hidden={hidden} period={period}/>:<div className="emptyPlot">
 {dots.length===1?<><span className="firstMark">组合快照 · {dots[0].date}</span>
 <strong className="firstValue">{hidden?"••••••":usd(dots[0].value)}</strong>
 <small>记录到另一天的市值后，曲线会自动显示。</small></>:<><ChartSpline size={30}/><span>暂无组合快照</span><small>更新持仓后会自动记录市值。</small></>}
 {!demo&&<button className="snapshotLink flex" onClick={history}>{data.snapshots.length?"查看组合快照":"记录组合快照"}<ChevronRight size={15}/></button>}
 </div>}
 <div className="flex legends"><span className="flex valuationScope"><i className="solid"/><span>{scope}</span></span>
 {!all&&dots.length===1&&<small>首个估值日</small>}
 {dots[0]?.origin&&<small className="originNote">含导入参考</small>}
 {offerBenchmark&&<Select value={benchmark} onChange={setBench} label="对比基准" extra="plain bench above" options={[{id:"sp",name:"标普 500"},{id:"ndx",name:"纳斯达克 100"},{id:"none",name:"不对比"}]} icon={benchmark==="none"?null:<i className="dashed"/>}/>}
 {!demo&&all&&<button type="button" className="textButton compareLink" onClick={compare}>业绩基准对比</button>}
 <button className="icon tiny end" aria-label="走势说明" title="走势说明" onClick={info}><Info size={17}/></button></div>
 </section>
}
type Slice={name:string,value:number,color:string}
const rad=Math.PI*2
function Wheel({pieces,active,mark}:{pieces:Slice[],active:number,mark:(i:number)=>void}){
 const canvas=useRef<HTMLCanvasElement>(null)
 const getSlices=()=>{
 const total=sum(pieces,r=>r.value)
 let a=-Math.PI*.54
 return pieces.map((p,i)=>{const len=rad*p.value/total,start=a;a+=len;return {...p,start,end:a,i}})
 }
 useEffect(()=>{
 const c=canvas.current!,ctx=c.getContext("2d")!
 const segments=getSlices()
 const scale=3
 c.width=320*scale;c.height=224*scale;ctx.scale(scale,scale)
 function paint(seg:ReturnType<typeof getSlices>[number],surface:boolean){
 const {start,end,color,i}=seg
 const mid=(start+end)/2
 const g=segments.length===1?0:Math.min(.009,(end-start)*.06)
 const high=active===i?5:0
 const dx=Math.cos(mid)*high
 const dy=Math.sin(mid)*high*.69-high/2
 const darken=(factor:number)=>"rgb("+[1,3,5].map(k=>Math.min(255,Math.floor(parseInt(color.slice(k,k+2),16)*factor))).join(",")+")"
 ctx.save()
 ctx.translate(160+dx,98+dy)
 ctx.scale(1,.705)
 const r=125,inner=75
 const side=ctx.createLinearGradient(-r,0,r,0)
 side.addColorStop(0,darken(.53));side.addColorStop(.25,darken(.74));side.addColorStop(.53,darken(.88));side.addColorStop(.82,darken(.74));side.addColorStop(1,darken(.52))
 const face=ctx.createLinearGradient(76,115,-70,-138)
 face.addColorStop(0,darken(.95));face.addColorStop(.5,color);face.addColorStop(1,darken(1.09))
 ctx.fillStyle=surface?face:side
 for(let depth=surface?0:35;depth>=(surface?0:1);depth-=.75){
 ctx.beginPath();ctx.arc(0,depth,r,start+g,end-g);ctx.arc(0,depth,inner,end-g,start+g,true);ctx.closePath();ctx.fill()
 if(surface){ctx.lineWidth=.95;ctx.strokeStyle="rgba(255,255,255,.28)";ctx.stroke()}
 }
 ctx.restore()
 }
 const sorted=segments.sort((a,b)=>Math.sin((a.start+a.end)/2)-Math.sin((b.start+b.end)/2))
 sorted.forEach(s=>paint(s,false));sorted.forEach(s=>paint(s,true))
 },[pieces,active])
 return <canvas tabIndex={0} role="img" aria-label={pieces.map(p=>p.name+" "+pct(ratio(p.value,sum(pieces,x=>x.value)))).join("，")} ref={canvas} className="wheel" onPointerLeave={()=>mark(-1)} onPointerMove={e=>{
 const box=e.currentTarget.getBoundingClientRect(),x=(e.clientX-box.left)*320/box.width-160,y=((e.clientY-box.top)*224/box.height-98)/.705
 let angle=Math.atan2(y,x);if(angle<-.54*Math.PI)angle+=rad
 const r=Math.hypot(x,y);mark(r<72||r>144?-1:getSlices().findIndex(p=>angle>=p.start&&angle<p.end))
 }}/>
}
export function Allocation({items,hidden}:{items:Pos[],hidden:boolean}){
 const [mode,setMode]=useState("按类别"),[hover,mark]=useState(-1)
 const pieces=useMemo(()=>{
 if(mode==="按账户")return accountAllocations(items).filter(x=>x.value>0)
  .map(({name,value,index})=>({name,value,color:colors[index%colors.length]}))
 const values=new Map<string,number>()
 for(const p of items)values.set(p.kind,(values.get(p.kind)??0)+market(p))
 return kinds.map(name=>({name,value:values.get(name)??0,color:tones(name)})).filter(x=>x.value>0)
 },[items,mode])
 const total=sum(pieces,x=>x.value)
 return <section className={"card allocation"+(mode==="按账户"?" byAccount":"")}><div className="flex between"><h2>持仓配置</h2><Select label="分组方式" extra="plain" options={["按类别","按账户"]} value={mode} onChange={v=>{setMode(v);mark(-1)}}/></div>
 {total>0?<><div className="wheelWrap" key={mode}><Wheel pieces={pieces} active={hover} mark={mark}/></div>
 <div className="breakdown">{pieces.map((p,i)=><div key={p.name} onMouseEnter={()=>mark(i)} onMouseLeave={()=>mark(-1)} className={hover===i?"picked":""}><i style={{background:p.color}}/>{mode==="按账户"&&<BrokerIcon account={p.name}/>}<span>{p.name}</span><b>{hidden?"••••":usd(p.value)}</b><span>{fmt(ratio(p.value,total),1,1)}%</span></div>)}</div></>:<div className="emptyPlot">添加持仓后显示配置比例</div>}
 </section>
}
type Records=NonNullable<Data["fullHistory"]>
export function AssetHistory({records,hidden,busy,save}:{records:Records;hidden:boolean;busy:boolean;save:(rows:Records)=>Promise<boolean>}){
 const [choice,choose]=useState(""),[editing,edit]=useState(""),[detail,show]=useState(false)
 const [mix,setMix]=useState(false)
 const list=useRef<HTMLDivElement>(null)
 const index=records.findIndex(x=>x.date===choice)
 const ix=index<0?records.length-1:index
 // 仅列表倒序。曲线、环比和明细翻页沿用时间正序。
 const displayIndex=records.length-1-ix
 const selected=records[ix],prior=records[ix-1]
 const delta=prior?selected.total-prior.total:0
 useEffect(()=>{
 const box=list.current, row=box?.children[displayIndex] as HTMLElement | undefined
 if(!box||!row)return
 if(row.offsetTop<box.scrollTop)box.scrollTop=row.offsetTop
 else if(row.offsetTop+row.offsetHeight>box.scrollTop+box.clientHeight)box.scrollTop=row.offsetTop+row.offsetHeight-box.clientHeight
 },[displayIndex])
 const view=(n:number)=>hidden?"••••••":usd(n)
 const dots=records.map(x=>({date:x.date,value:x.total}))
 return <section className="card archiveCard" id="full-history">
 <div className="flex between"><h2>全资产历史</h2><button className="secondary" onClick={()=>edit(today())}>记录快照</button></div>
 <small>含现金、美股、QDII 和 BTC · 美元折算</small>
 <div className="archiveBody"><div>
 <small>{selected.date} · 资产总额</small>
 <b className="archiveValue">{hidden?"••••••":<Rolling text={view(selected.total)}/>}</b>
 {prior?<div className="flex"><span className={delta<0?"down":"up"}>{hidden?"••••":usd(delta,true)}</span><small>较上期{!hidden&&prior.total>0?" "+pct(ratio(delta,prior.total),true):""}</small></div>:<small>首期记录</small>}
 <div className="archiveDates" ref={list}>{records.slice().reverse().map((r,i)=>
   <div className={"archiveRow"+(displayIndex===i?" selected":"")} key={r.date}>
     <button className="archivePick" type="button" aria-pressed={displayIndex===i} onClick={()=>choose(r.date)}>
       <span>{r.date}</span><b>{view(r.total)}</b>
     </button>
     <button className="archiveOpen" type="button" aria-haspopup="dialog" aria-label={r.date+" 全资产明细"}
       onClick={()=>{choose(r.date);show(true)}}>明细<ChevronRight size={15}/></button>
   </div>
 )}</div>
 </div>
 {records.length>1&&<div className="archiveView">
 <div className="seg" role="group" aria-label="全资产历史视图">{["资产总额","配置演变"].map((v,i)=><button key={v} type="button" aria-pressed={mix===(i===1)} onClick={()=>setMix(i===1)}>{v}</button>)}</div>
 {mix?<MixChart records={records} index={ix} select={choose} hidden={hidden}/>:<Performance dots={dots} selected={ix} benchmark="none" hidden={hidden} period="全部"/>}
 </div>}</div>
 <small>仅连接已记录的快照。变动包含出入金和汇率影响，不代表投资收益率。日常组合估值不会写入这里。</small>
 {detail&&<RecordDetail rows={records} index={ix} hidden={hidden} select={choose}
   close={()=>show(false)} addItems={()=>{show(false);edit(selected.date)}}/>}
 {editing&&<RecordEditor rows={records} start={editing} hidden={hidden} busy={busy} close={()=>edit("")}
   save={async row=>{
     const next=[...records.filter(x=>x.date!==row.date),row].sort((a,b)=>a.date.localeCompare(b.date))
     if(!await save(next))return false
     choose(row.date);edit("");return true
   }}/>}
 </section>
}
