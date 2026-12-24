import {type Pos,type Data,exposure,issuerTicker,market,ratio,sum} from "./model"
import {chips,sectorOf} from "./sectors"

type Slice={stock:string;sector:string;fund?:string;value:number}
type Line={name:string;value:number;direct:number;via:number}
export type Bucket=Line&{members:Line[]}
export type Target={key:string;name:string;kind:"行业"|"公司"|"基金"|"数字资产";value:number}
export type Risk=ReturnType<typeof portfolioRisk>
export type Shock={key:string;drop:number}
const amount=(x:{value:number})=>x.value
const desc=(x:Line,y:Line)=>y.value-x.value||x.name.localeCompare(y.name)
const empty=(name:string):Line=>({name,value:0,direct:0,via:0})
export const undivided="基金未拆分"
export const unknown="行业待识别"
export const chipKey="sector:"+chips
const symbolKey=(s:string)=>"asset:"+issuerTicker(s)
const sectorKey=(s:string)=>"sector:"+s
const fundKey=(s:string)=>"fund:"+s

// Each dollar is represented by exactly one slice. Combine listings of the
// same issuer only after translating each quoted fund into its own slices.
export function portfolioRisk(items:Pos[],look:Data["look"]){
 const total=sum(items,market)
 const {rows,funds}=exposure(items,look)
 const pieces:Slice[]=[]
 const targets=new Map<string,Target>()
 const add=(key:string,name:string,kind:Target["kind"],value:number)=>{
  const t=targets.get(key)
  if(t)t.value+=value
  else targets.set(key,{key,name,kind,value})
 }
 const covered=new Map<string,number>()
 for(const row of rows){
  const stock=row.ticker,sector=sectorOf(stock)
  add(symbolKey(stock),stock,"公司",row.value)
  if(row.direct)pieces.push({stock,sector,value:row.direct})
  for(const p of row.via){
   pieces.push({stock,sector,fund:p.fund,value:p.amount})
   covered.set(p.fund,(covered.get(p.fund)??0)+p.amount)
  }
 }
 for(const f of funds){
  add(fundKey(f.ticker),f.ticker,"基金",f.value)
  const rest=f.value-(covered.get(f.ticker)??0)
  if(rest>1e-8)pieces.push({sector:undivided,stock:"",fund:f.ticker,value:rest})
 }
 for(const p of items){
  if(p.kind!=="现金"&&p.kind!=="数字资产")continue
  const value=market(p)
  pieces.push({stock:p.ticker,sector:p.kind,value})
  if(p.kind==="数字资产")add(symbolKey(p.ticker),p.ticker,p.kind,value)
 }
 const sectors=new Map<string,Line>()
 const members=new Map<string,Map<string,Line>>()
 function accumulate(table:Map<string,Line>,name:string,p:Slice){
  const x=table.get(name)??empty(name)
  x[p.fund?"via":"direct"]+=p.value
  x.value+=p.value
  table.set(name,x)
 }
 for(const p of pieces){
  accumulate(sectors,p.sector,p)
  const list=members.get(p.sector)??new Map<string,Line>()
  accumulate(list,p.stock||p.fund||p.sector,p)
  members.set(p.sector,list)
 }
 const buckets:Bucket[]=[...sectors.values()].sort(desc).map(b=>({...b,members:[...members.get(b.name)!.values()].sort(desc)}))
 for(const b of buckets)if(![unknown,undivided,"现金","数字资产"].includes(b.name))add(sectorKey(b.name),b.name,"行业",b.value)
 const unresolved=(sectors.get(unknown)?.value??0)+(sectors.get(undivided)?.value??0)
 return {total,pieces,targets,buckets,unresolved,chip:sectors.get(chips),funds,
  options:[...targets.values()].sort((a,b)=>b.value-a.value),allocated:sum(buckets,amount)}
}

// An explicit ETF price overrides its constituents *inside that fund*. A
// company override wins over the sector. No additive or compounded shocks.
export function stressTest(risk:Risk,shocks:Shock[]){
 const seen=new Map<string,{key:string;drop:number;base:number;loss:number;overlap:number}>()
 for(const {key,drop} of shocks){
  if(!risk.targets.has(key)||seen.has(key)||!Number.isFinite(drop)||drop<0||drop>100)return null
  seen.set(key,{key,drop,base:0,loss:0,overlap:0})
 }
 if(!seen.size||!risk.total)return null
 const sources=new Map<string,number>()
 for(const p of risk.pieces){
  if(p.sector==="现金")continue
  const matches=[p.fund?fundKey(p.fund):"",p.stock?symbolKey(p.stock):"",sectorKey(p.sector)]
  let applied=false
  for(const key of matches){
   const shock=seen.get(key)
   if(!shock)continue
   if(applied){shock.overlap+=p.value;continue}
   applied=true
   const part=p.value*shock.drop/100
   shock.base+=p.value
   shock.loss+=part
   const source=p.fund||"直接持有"
   sources.set(source,(sources.get(source)??0)+part)
  }
 }
 const rows=[...seen.values()]
 const loss=Math.min(sum(rows,r=>r.loss),risk.total)
 const after=risk.total-loss
 return {loss,after:after<1e-8?0:after,percent:ratio(loss,risk.total),rows,
  overlap:rows.some(x=>x.overlap>1e-8),sources:[...sources.entries()].sort((a,b)=>b[1]-a[1])}
}
