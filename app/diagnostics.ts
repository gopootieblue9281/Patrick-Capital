import {type Pos,type Data,today} from "./model"
import {comparePerformance} from "./benchmark"
import {allFund,type contributions} from "./attribution"
import {latestAllowed} from "./massive"
import {type FundControl,coverage,fileLabel,knownFund} from "./funds"
import type {FeedState} from "./feed-types"
import {type Risk,unknown} from "./risk"
import {classDate} from "./sectors"

export type Status="ok"|"warn"|"idle"
export type Review={name:string;status:Status;state:string;detail:string;to?:"market"|"btc"|"fund"|"history"|"returns";date?:string}
export type Checks={feed:FeedState|null;btcStatus:string;btcBusy:boolean;checkingMarket:boolean;refreshBTC:()=>void;showMarket:()=>void}
export const stamp=(ms?:number)=>ms?new Date(ms+28800000).toISOString().slice(0,16).replace("T"," "):"尚无时间记录"
const distinct=(xs:string[])=>[...new Set(xs)].join("、")
export function dataHealth(items:Pos[],data:Data,risk:Risk,look:Data["look"],weights:FundControl,checks:Checks,report:ReturnType<typeof contributions>,now=Date.now()){
 const list:Review[]=[]
 const {feed,btcStatus,btcBusy,checkingMarket}=checks
 const us=items.filter(p=>p.kind==="个股"||p.kind==="指数基金")
 if(us.length){
  const missing=distinct(us.filter(p=>!feed?.prices?.[p.ticker]||feed.missing?.includes(p.ticker)||feed.prices[p.ticker]!==p.price||p.referenceDate&&p.referenceDate!==feed.date).map(p=>p.ticker))
  const old=!!feed?.date&&feed.date<latestAllowed(now)
  const bad=!feed?.connected||!feed.date||!!feed.warning||!!missing||old
  const info=[feed?.date?"收盘日 "+feed.date:"暂无已同步收盘日",feed?.checked?"检查于 "+stamp(feed.checked):"",feed?.warning||"",missing?"缺价或价格待核对 "+missing:"",old?"收盘日期较早，美股休市时可能正常。":""]
  list.push({name:"Massive · 美股与 ETF",status:checkingMarket?"idle":bad?"warn":"ok",state:checkingMarket?"同步中":!feed?.connected?"未连接":bad?"待核对":new Set(us.map(p=>p.ticker)).size+" 个已匹配",detail:info.filter(Boolean).join(" · "),to:"market"})
 }
 const coins=items.filter(p=>p.kind==="数字资产"&&p.ticker==="BTC")
 if(coins.length){
  const time=Math.min(...coins.map(p=>p.quoteTime??0))
  const old=!time||time>now+60000||now-time>180000
  list.push({name:"OKX · BTC",status:btcBusy?"idle":old||btcStatus?"warn":"ok",state:btcBusy?"同步中":btcStatus?"沿用旧价":!time?"待同步":old?"待核对":"已同步",detail:[time?"报价时间 "+stamp(time):"暂无已核实的报价时间",btcStatus||"",time&&old?"报价超过 3 分钟或设备时间异常。":""].filter(Boolean).join(" · "),to:"btc"})
 }
 const manual=distinct(items.filter(p=>p.kind==="数字资产"&&p.ticker!=="BTC").map(p=>p.ticker))
 if(manual)list.push({name:"其他数字资产",status:"idle",state:"手动维护",detail:manual+" 未接入自动行情。"})
 for(const f of risk.funds){
  const s=f.ticker,meta=look[s],weight=coverage(meta),custom=!!data.look[s]?.components.length
  const auto=knownFund(s)&&!custom
  const source=custom?"手动设置":knownFund(s)?fileLabel(s,weights.state.files[s]):""
  const failure=auto&&(weights.error||weights.state.unavailable.some(t=>t===s))
  const stale=!!meta?.date&&Date.parse(today())-Date.parse(meta.date)>(s==="VOO"?60:10)*86400000
  const loading=auto&&weights.busy
  const pending=auto&&!weights.state.checked
  const bad=weight===null||failure||stale||pending
  const detail=[weight===null?"暂无成分数据":source+" · 截至 "+meta.date+" · 股票覆盖 "+weight.toFixed(2)+"%",auto&&weights.state.checked?"检查于 "+stamp(weights.state.checked):"",failure?"本次读取失败，已沿用上次可用权重。":pending?"尚未完成在线校验，当前使用内置权重。":"",stale?"披露时间较早，可核对新一期权重。":"",custom?"仅按已设置部分计算。":""].filter(Boolean).join(" · ")
  list.push({name:s+" · 基金权重",status:loading?"idle":bad?"warn":custom?"idle":"ok",state:loading?"检查中":!weight?"待补充":failure?"沿用旧值":pending?"待校验":stale?"日期较早":custom?"手动":"已检查",detail,to:"fund"})
 }
 const unknowns=risk.buckets.find(b=>b.name===unknown)?.members.map(s=>s.name)??[]
 const balanced=Math.abs(risk.allocated-risk.total)<.005
 if(items.length)list.push({name:"行业与资产核对",state:!balanced?"金额不符":unknowns.length?"有未识别代码":"金额相符",status:balanced&&!unknowns.length?"ok":"warn",
  detail:"分类表 "+classDate+" · "+(balanced?"含未拆分余额的各类市值合计与组合相符。":"行业合计与总额存在差异。")+(unknowns.length?"待识别 "+unknowns.join("、"):"")})
 const history=data.snapshots,r=comparePerformance(history,"etf")
 const wait=history.find((x,i)=>i>0&&(x.flow===undefined||x.needsFlow))
 const test=allFund(history)
 const issue=r.problem?.date||wait?.date||(test.error?test.date:undefined)
 const gap=history.length-r.matched
 list.push({name:"业绩基准 · 全部账户",status:issue||gap?"warn":r.ready?"ok":"idle",state:issue?"待核对":gap?"匹配不全":r.ready?"可比较":"积累中",
  detail:[history.length+" 期快照中有 "+r.matched+" 期匹配 ETF 价格",issue&&issue===wait?.date?issue+" 净买入额待确认":test.error||"",gap?gap+" 期缺少同期 ETF 价格，不回填现价。":""].filter(Boolean).join(" · "),to:"history",date:issue??history.find(s=>!s.etf)?.date})
 if(report.unrealized.length||report.conflicts){
  const problems=distinct(report.review.map(x=>x.ticker+"（"+x.note+"）"))
  const broker=distinct(report.brokerUnits)
  const warning=!!problems||!!report.conflicts||!report.loaded
  list.push({name:"成本与成交",status:warning?"warn":"ok",state:warning?"需关注":"正常",
   detail:[problems&&problems+"。",broker&&broker+" 股数以券商记录为准。",!broker&&!warning?"已按账户检查持仓成本和成交数量。":"",!report.loaded?"历史收益未载入。":"",report.conflicts?report.conflicts+" 笔记录不一致，已优先采用原始记录。":""].filter(Boolean).join(""),to:"returns"})
 }
 return list
}
