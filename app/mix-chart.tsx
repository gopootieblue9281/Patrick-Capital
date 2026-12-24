"use client"
import {useMemo} from "react"
import {type AssetRecord,fmt,usd} from "./model"
import {buckets,composition} from "./composition"
import {tones} from "./ui"

const color=(i:number)=>i===4?"#a3abb9":tones(buckets[i])
export function MixChart({records,index,select,hidden}:{records:AssetRecord[],index:number,select:(date:string)=>void,hidden:boolean}){
 const series=useMemo(()=>composition(records),[records])
 const row=series[index],last=series.length-1
 const geometry=useMemo(()=>{
  const times=records.map(r=>Date.parse(r.date))
  const xs=times.map(t=>last?1000*(t-times[0])/(times[last]-times[0]):500)
  const active=buckets.map((_,i)=>i).filter(i=>series.some(s=>s&&s[i].amount>0))
  const intervals:number[][]=[]
  series.forEach((s,i)=>{if(s){if(!series[i-1])intervals.push([]);intervals.at(-1)!.push(i)}})
  const paths=active.flatMap(i=>intervals.map(part=>{
   const pts=part.map(n=>[xs[n],100-series[n]![i].top,100-series[n]![i].bottom])
   const borders=pts.length>1?pts:[[pts[0][0]-6,...pts[0].slice(1)],[pts[0][0]+6,...pts[0].slice(1)]]
   return {color:color(i),d:"M"+borders.map(([x,y])=>x+","+y).join("L")+"L"+borders.reverse().map(([x,,y])=>x+","+y).join("L")+"Z"}
  }))
  const labels=[0]
  for(let i=1;i<last;i++)if(xs[i]-xs[labels.at(-1)!]>240&&xs[i]<760)labels.push(i)
  if(last)labels.push(last)
  return {xs,active,labels,paths}
 },[series,records,last])
 const {xs,active,labels,paths}=geometry
 const go=(i:number)=>select(records[Math.min(last,Math.max(0,i))].date)
 const point=(e:React.PointerEvent<HTMLDivElement>)=>{
  const box=e.currentTarget.getBoundingClientRect()
  const x=(e.clientX-box.left)*1000/box.width
  const n=xs.reduce((j,v,i)=>Math.abs(v-x)<Math.abs(xs[j]-x)?i:j,0)
  if(n!==index)go(n)
 }
 if(!active.length)return <p className="notice">快照仅有总额，补录分项后可查看配置变化。</p>
 return <div className="mixChart">
 <div className="mixBody">
 <div className="mixScale" aria-hidden="true"><span>100%</span><span>50%</span><span>0%</span></div>
 <div className="mixSurface" tabIndex={0} role="slider" aria-label="选择全资产快照" aria-valuemin={1} aria-valuemax={last+1} aria-valuenow={index+1} aria-valuetext={records[index].date}
   onKeyDown={e=>{if(["ArrowRight","ArrowLeft","ArrowDown","ArrowUp","Home","End"].includes(e.key)){
    e.preventDefault();go(e.key==="Home"?0:e.key==="End"?last:index+(/Right|Up/.test(e.key)?1:-1))
   }}} onPointerDown={point} onPointerMove={e=>{if(e.buttons===1)point(e)}}>
   <svg viewBox="0 0 1000 100" width="100%" height="100%" preserveAspectRatio="none" aria-hidden="true">
    {paths.map((p,k)=><path key={k} fill={p.color} d={p.d} stroke="var(--card)" strokeWidth=".7" vectorEffect="non-scaling-stroke"/>)}
    <path d="M0 50H1000" stroke="white" strokeOpacity=".5" strokeDasharray="4 5" vectorEffect="non-scaling-stroke"/>
   </svg>
   <i className="mixCursor" style={{left:"clamp(1px,"+xs[index]/10+"%,100% - 1px)"}}/>
   {labels.map(i=><span aria-hidden="true" key={i} style={{left:xs[i]/10+"%",transform:!last?"translateX(-50%)":i===0?"none":i===last?"translateX(-100%)":"translateX(-50%)"}}>{records[i].date.slice(2,7).replace("-","/")}</span>)}
 </div>
 </div>
 <div className="mixDate"><b>{records[index].date}</b><small>点按或滑动切换快照</small></div>
 {row?<div className="mixKey">{active.map(i=><div key={i} title={hidden?undefined:usd(row[i].amount)}>
  <i style={{background:color(i)}}/>{buckets[i]}<b>{fmt(row[i].weight,1,1)}%</b>
 </div>)}</div>:<small>这期没有有效分项，图中留空。</small>}
 <details className="mixNote"><summary>快照分类说明</summary>
 <small>按各期美元分项合计计算占比。指数基金包含合并记录的 QDII，数字资产沿用当期 OKX 口径，可能含待投 USDT。无法识别的项目归入其他。图形只连接已记录的日期，不随现价变动。</small>
 </details>
 </div>
}
