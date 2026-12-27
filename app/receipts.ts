import {brokerLabel,brokerName,eventKey,eventList,incomeEvent,isUnassigned,shareClass,type Data,type IncomeEvent,type IncomeSource} from "./model"
import type {Row} from "./ledger"

export const securityCode=(v:string)=>shareClass(v.trim().toUpperCase())
export const isSecurity=(v:string)=>!!v&&!/^(BTC|USD|USDT|USDC|CASH|HKD|CNY)$/.test(v)

// An account is only a choice of destination. Never infer amounts or split
// a dividend by today's holdings. Keep former brokers for late payments.
export function payoutChoices(data:Data,recorded:Row[],income?:IncomeSource){
 const symbols=new Map<string,Map<string,string>>()
 const all=new Map<string,string>()
 const receipts=new Map<string,IncomeEvent>()
 function add(ticker:string,broker:string){
  const code=securityCode(ticker)
  const valid=broker.trim()&&!isUnassigned(broker)&&broker!=="全部账户"
  if(valid&&!all.has(brokerName(broker)))all.set(brokerName(broker),broker)
  if(!isSecurity(code))return
  const accounts=symbols.get(code)??new Map<string,string>()
  if(valid&&!accounts.has(brokerName(broker)))accounts.set(brokerName(broker),broker)
  symbols.set(code,accounts)
 }
 function posted(e:IncomeEvent){
  add(e[1],e[2])
  if(e[3]==="dividend")receipts.set(eventKey(e),e)
 }
 for(const p of data.positions)add(p.kind==="现金"||p.kind==="数字资产"?"":p.ticker,p.account)
 for(const e of income?.rows??[])posted(e)
 for(const e of data.entries??[])posted(e)
 for(const r of recorded){
  if(r.settlement)posted(r.settlement)
  else if(r.type==="买入"||r.type==="卖出")add(r.ticker,r.account)
 }
 return {symbols,all:[...all.values()],receipts}
}

export type Draft={day:string;account:string;amount:string}
export const receiptKey=(day:string,symbol:string,broker:string)=>eventKey([day,securityCode(symbol),broker.trim(),"dividend",0])

// Construct the complete batch before asking the vault to persist anything.
export function newDividends(data:Data,posted:Map<string,IncomeEvent>,symbol:string,drafts:Draft[]){
 const ticker=securityCode(symbol)
 if(!isSecurity(ticker))throw Error("请选择股票或 ETF。")
 const batch:IncomeEvent[]=[]
 const keys=new Set<string>()
 for(const {day,account,amount} of drafts){
  const raw=amount.trim()
  if(!raw)continue
  if(!account.trim()||isUnassigned(account.trim()))throw Error("请选择到账账户。")
  if(!/^(?:[0-9]+(?:[.][0-9]{0,2})?|[.][0-9]{1,2})$/.test(raw)||Number(raw)<=0)throw Error("到账金额须大于 0，最多保留两位小数。")
  const next=incomeEvent.safeParse([day,ticker,account,"dividend",Math.round(Number(raw)*100)])
  if(!next.success)throw Error("请检查到账日期、账户、标的和金额。")
  const key=eventKey(next.data)
  if(posted.has(key)||keys.has(key))throw Error(brokerLabel(account)+" 这天的股息已记录，请在交易记录中查看。")
  keys.add(key)
  batch.push(next.data)
 }
 if(!batch.length)throw Error("请填写实际到账金额。")
 const entries=[...data.entries??[],...batch]
 if(!eventList.safeParse(entries).success)throw Error("股息未保存，请检查记录是否重复或已满。")
 return {...data,entries}
}
