import type {AssetRecord} from "./model"

// Never look up today's holdings. Historical rows often combine QDII with US ETFs
// and some archived exchange totals also include uninvested USDT.
export const buckets=["现金","指数基金","个股","数字资产","其他"] as const
export function bucket(label:string){
 const s=label.trim().toUpperCase().replace(/[\s·()（）]/g,"")
 if(/现金|货币资金|活期|定期存款|^(USD|HKD|CNY|CASH|人民币|美元|港币)$/.test(s))return 0
 if(/QDII|ETF|基金|纳指|纳斯达克|标普|富时|指数|沪深|中证|S&P500|NASDAQ100|FTSE100|^(QQQ[M]?|VOO|SMH|SGOV|SPY|VTI|IVV)$/.test(s))return 1
 if(/比特币|数字资产|加密货币|欧易|OKX|BTC|USDT|以太坊|^ETH$/.test(s))return 3
 if(/个股|股票|台积电|英伟达|微软|伯克希尔|谷歌|博通|维萨|甲骨文|特斯拉|美国运通|^(TSM|GOOGL?|MSFT|V|VISAV?|AVGO|NVDA|BRK[.-]?B|TSLA|AMD|ORCL|AXP|AAPL)$/.test(s)||/(?:^|\s)[A-Z][A-Z0-9.-]{0,8}$/.test(label.trim())&&/[\u4e00-\u9fa5]/.test(label))return 2
 return 4
}
export function composition(rows:AssetRecord[]){
 return rows.map(row=>{
  if(!row.items?.length||row.total<=0)return null
  const amounts=buckets.map(()=>0)
  for(const item of row.items)amounts[bucket(item.name)]+=Math.round(item.usd*100)
  const total=amounts.reduce((s,v)=>s+v,0)
  if(!total||Math.abs(total-Math.round(row.total*100))>Math.ceil(row.items.length/2))return null
  let top=0
  // Normalize only the cent-level rounding difference so each stack ends at 100%.
  return amounts.map(cents=>{
   const weight=100*cents/total, bottom=top
   top+=weight
   return {amount:cents/100,weight,bottom,top}
  })
 })
}
