// Exercise real Worker Request construction before substituting any upstream response.
// A Node fetch mock cannot catch incompatible request options in the deployed runtime.
import { Miniflare } from "miniflare"
import { build } from "esbuild"
import { readFileSync } from "node:fs"
import assert from "node:assert/strict"

const config=JSON.parse(readFileSync("dist/server/wrangler.json","utf8"))
const {outputFiles}=await build({
 stdin:{contents:`
   import {getDaily} from "./app/massive"
   import {okxQuote} from "./app/okx"
   import {example} from "./app/model"
   import {syncFunds} from "./app/api/vault/funds"
   export default {async fetch(req,env){
     if(new URL(req.url).pathname==="/funds")return Response.json(await syncFunds(env.DB,false))
     const btc=await okxQuote()
     const data=example()
     for(const t of ["V","TSM","AVGO","SMH"]){
       data.positions.push({...data.positions[2],ticker:t,id:t})
     }
     data.positions[0].referenceDate="2026-12-18"
     const {cache}=await getDaily("fixture",data,"2026-12-18")
     return Response.json({btc,cache})
   }}`,resolveDir:process.cwd()},
 bundle:true,format:"esm",write:false,target:"es2022"
})
const reports=JSON.parse(readFileSync("app/disclosures.json","utf8"))
const upstream=[]
const worker=new Miniflare({
 modules:true,d1Databases:["DB"],script:outputFiles[0].text,
 compatibilityDate:config.compatibility_date,compatibilityFlags:config.compatibility_flags,
 outboundService(req){
  const u=new URL(req.url)
  upstream.push([u.hostname,req.headers.get("Authorization")])
  if(u.hostname==="www.okx.com")return Response.json({code:"0",data:[{instId:"BTC-USDT",last:"50000",ts:String(Date.now())}]})
  if(u.hostname==="investor.vanguard.com"||u.hostname==="dng-api.invesco.com"){
    const f=u.hostname==="investor.vanguard.com"?reports.VOO:reports.QQQM
    return Response.json({asOfDate:f.date,holdings:f.components})
  }
  if(u.hostname==="www.vaneck.com")return new Response('Daily Holdings (%) as of 12/17/2026 <table><tr><th>Ticker</th><th>Holding Name</th><th>% of Net Assets</th></tr>'+reports.SMH.components.map(r=>'<tr><td>'+r.ticker+'</td><td>Company</td><td>'+r.weight+'</td></tr>').join('')+'</table>')
  const ticker=u.pathname.split("/ticker/")[1]?.split("/")[0]
  const symbols=ticker?[ticker]:["MSFT","NVDA","GOOGL","BRK.B","V","AVGO","TSM","SMH"]
  const t=Date.parse(ticker?"2026-12-18T02:00:00Z":"2026-12-19T01:00:00Z")
  return Response.json({status:"OK",adjusted:true,ticker,results:symbols.map(T=>({T,c:105,t}))})
 }
})
try{
 const r=await worker.dispatchFetch("https://example.test/")
 assert.equal(r.status,200)
 const {btc,cache}=await r.json()
 assert.equal(btc.quote.price,50000)
 assert.equal(cache.date,"2026-12-18")
 assert.deepEqual(cache.missing,[])
 assert.equal(Object.keys(cache.prices).length,10)
 assert.deepEqual(upstream,[["www.okx.com",null],...Array(3).fill(["api.massive.com","Bearer fixture"])])
 console.log("Worker "+config.compatibility_date+": OKX and all 3 Massive requests reached the mock upstream. All 10 stock and ETF quotes parsed.")
 const db=await worker.getD1Database("DB")
 await db.prepare("CREATE TABLE attempts (slot TEXT PRIMARY KEY, until INTEGER NOT NULL, n INTEGER NOT NULL)").run()
 await db.prepare(readFileSync("drizzle/0002_flawless_liz_osborn.sql","utf8")).run()
 const getReports=async()=>await (await worker.dispatchFetch("https://example.test/funds")).json()
 const loaded=await getReports()
 assert.deepEqual(loaded.unavailable,[])
 assert.deepEqual(await getReports(),loaded)
 assert.deepEqual(upstream.slice(4).map(x=>x[0]).sort(),["dng-api.invesco.com","investor.vanguard.com","www.vaneck.com"])
 assert(upstream.slice(4).every(x=>!x[1]))
 assert.equal(loaded.files.VOO.source,"issuer")
 console.log("Worker: all 3 simulated issuer requests passed. D1 cached holdings and reused them without further requests.")
}finally{await worker.dispose()}
