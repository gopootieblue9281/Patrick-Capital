import {env} from "cloudflare:workers"
import {incomeSource,extendIncome,isUnassigned,bookSchema,closedArchiveSchema,annualSeedSchema,historySchema,withHistoryItems,schema,type Data,market,sum,today} from "../../model"
import {mergeEntries} from "../../returns"
import {type Backup,type Point,type Report,type Sources,type Summary,liveLimit,size,sourcesSchema,verifyFile,makeDocument,digestOf,usageOf,retained} from "../../backup"

type State={version:number;epoch:number;payload:string}
type Prepared={points:D1PreparedStatement[];change:D1PreparedStatement}
type Sender=(result:unknown,status?:number)=>Response
type Context={sources:Sources;issue:boolean}
type Guard={sql:string;value:string}
type Kind=Point["kind"]
const rowLimit=1_800_000
const metadata="id,version,day,saved,kind,digest"
const conflict="数据已在其他页面更新，请刷新后重试。"
const invalid="这份备份未通过校验，请选择其他备份。"
const oversized="数据超过存储上限，已保留原记录。"

export async function records(db:D1Database,epoch:number):Promise<Context>{
 let issue=false
 let income
 try{if(env.INCOME_HISTORY)income=incomeSource.parse(JSON.parse(env.INCOME_HISTORY))}catch{issue=true;console.warn("Invalid income history")}
 let book
 try{if(env.SECURITY_BOOK)book=bookSchema.parse(JSON.parse(env.SECURITY_BOOK))}catch{issue=true;console.warn("Invalid security history")}
 let closedArchive
 try{if(env.CLOSED_STOCK_ARCHIVE)closedArchive=closedArchiveSchema.parse(JSON.parse(env.CLOSED_STOCK_ARCHIVE))}catch{issue=true;console.warn("Invalid closed stock archive")}
 let annualSeed
 try{
  if(env.ANNUAL_HISTORY)annualSeed=annualSeedSchema.parse(JSON.parse(env.ANNUAL_HISTORY))
 }catch{issue=true;console.warn("Invalid annual income history")}
 // Only allow typed history in authenticated responses and owner backups.
 // No balance, trade, or monthly snapshot is written by this overlay.
 if(income&&env.DIVIDEND_SUPPLEMENT){
  try{
   income=extendIncome(income,JSON.parse(env.DIVIDEND_SUPPLEMENT),[
    ...(annualSeed?.income.rows??[]),...(closedArchive?.confirmed.rows??[])
   ])
  }catch{issue=true;console.warn("Invalid supplemental dividend history")}
 }
 // Assign only existing unallocated receipts. The original cents, date and
 // ticker stay intact. Validation rejects conflicting account keys.
 if(income&&env.DIVIDEND_BROKERS){
  try{
   const labels=JSON.parse(env.DIVIDEND_BROKERS)
   const rows=income.rows.map(row=>{
    const [day,symbol,account,kind,cents]=row
    if(kind!=="dividend"||!isUnassigned(account))return row
    const broker=labels?.[day]?.[symbol]
    return typeof broker==="string"?[day,symbol,broker,kind,cents]:row
   })
   income=incomeSource.parse({...income,rows})
  }catch{issue=true;console.warn("Invalid dividend broker assignments")}
 }
 let archive
 if(env.FULL_ASSET_HISTORY){
 try{archive=historySchema.parse(JSON.parse(env.FULL_ASSET_HISTORY))}catch{issue=true}
 }
 if(env.FULL_ASSET_DETAILS){
 try{
 const details=historySchema.parse(JSON.parse(env.FULL_ASSET_DETAILS))
 archive=withHistoryItems(archive,details)
 }catch{issue=true;console.warn("Asset details could not be validated. Showing recorded totals.")}
 }
 const fallback=await db.prepare("SELECT payload FROM portfolio_history WHERE epoch=?").bind(epoch).first<{payload:string}>()
 let saved:Sources={}
 if(fallback)try{saved=sourcesSchema.parse(JSON.parse(fallback.payload))}catch{issue=true}
 // Current verified source data always has priority over archived copies.
 return {issue,sources:sourcesSchema.parse({...saved,...JSON.parse(JSON.stringify({book,income,closedArchive,annualSeed,archive}))})}
}

function parseLive(payload:string){
 try{return schema.parse(JSON.parse(payload))}catch{return null}
}
async function transform(bytes:Uint8Array<ArrayBuffer>,compress:boolean){
 const stream=new Response(bytes).body!
 const out=compress?stream.pipeThrough(new CompressionStream("gzip")):stream.pipeThrough(new DecompressionStream("gzip"))
 return new Uint8Array(await new Response(out).arrayBuffer())
}
async function encode(raw:string){
 if(size(raw)<4096)return raw
 const zipped=await transform(new TextEncoder().encode(raw),true)
 let bin=""
 for(let i=0;i<zipped.length;i+=16384)bin+=String.fromCharCode(...zipped.subarray(i,i+16384))
 return "gz:"+btoa(bin)
}
async function decode(payload:string){
 if(!payload.startsWith("gz:"))return payload
 const bytes=Uint8Array.from(atob(payload.slice(3)),s=>s.charCodeAt(0))
 return new TextDecoder("utf-8",{fatal:true}).decode(await transform(bytes,false))
}
async function check(p:Point&{payload:string}){
 const raw=await decode(p.payload)
 const doc=await verifyFile({document:JSON.parse(raw),checksum:p.digest})
 if(doc.saved!==p.saved||beijing(doc.saved)!==p.day)throw Error(invalid)
 return doc
}
const beijing=(at:number)=>new Date(at+28800000).toISOString().slice(0,10)
const dayID=(epoch:number,day:string)=>epoch+":daily:"+day
async function find(db:D1Database,epoch:number,id:string){
 return db.prepare("SELECT "+metadata+",payload FROM portfolio_backups WHERE epoch=? AND id=?").bind(epoch,id).first<Point&{payload:string}>()
}
async function list(db:D1Database,epoch:number){
 return (await db.prepare("SELECT "+metadata+" FROM portfolio_backups WHERE epoch=? AND kind!='quarantine' ORDER BY saved DESC,version DESC,id DESC").bind(epoch).all<Point>()).results
}
function guardFor(row:State,guard?:Guard){
 return {where:"EXISTS(SELECT 1 FROM vault WHERE id=1 AND epoch=? AND version=?)"+(guard?" AND "+guard.sql:""),
  args:guard?[row.epoch,row.version,guard.value]:[row.epoch,row.version]}
}
async function point(db:D1Database,row:State,portfolio:Data,sources:Sources,kind:Kind,version:number,guard?:Guard,saved=Date.now()){
 const day=beijing(saved),id=kind==="daily"?dayID(row.epoch,day):row.epoch+":"+kind+":"+crypto.randomUUID()
 const raw=JSON.stringify(makeDocument(portfolio,sources,saved))
 const payload=await encode(raw),digest=await digestOf(raw)
 if(size(payload)>rowLimit)throw Error(oversized)
 // Exercise the actual inverse codec before replacing a good daily point.
 if(await decode(payload)!==raw)throw Error(invalid)
 const {where,args}=guardFor(row,guard)
 const query="INSERT INTO portfolio_backups(id,epoch,version,day,saved,kind,digest,payload) SELECT ?,?,?,?,?,?,?,? WHERE "+where+
   " ON CONFLICT(id) DO UPDATE SET version=excluded.version,saved=excluded.saved,digest=excluded.digest,payload=excluded.payload WHERE excluded.version>=portfolio_backups.version"
 return db.prepare(query).bind(id,row.epoch,version,day,saved,kind,digest,payload,...args)
}
function prune(db:D1Database,row:State,points:Point[],guard?:Guard){
 const keep=retained(points),lost=points.filter(p=>!keep.has(p.id)).map(p=>p.id)
 const {where,args}=guardFor(row,guard)
 const statements=[]
 for(let i=0;i<lost.length;i+=60){
  const chunk=lost.slice(i,i+60)
  statements.push(db.prepare("DELETE FROM portfolio_backups WHERE epoch=? AND id IN ("+chunk.map(()=>"?").join(",")+") AND "+where).bind(row.epoch,...chunk,...args))
 }
 return statements
}
// A price-only refresh must not displace the last ten human edits.
function changedHistory(a:Data,b:Data){
 const stable=(p:Data)=>[p.positions.map(x=>[x.id,x.account,x.name,x.ticker,x.kind,x.units,x.cost]),
  p.journal,p.entries,p.revisions,p.fullHistory,p.brokerImport,p.look,p.plans.VOO.trades,p.plans.QQQM.trades]
 if(JSON.stringify(stable(a))!==JSON.stringify(stable(b)))return true
 const day=today()
 const past=(p:Data)=>p.snapshots.filter(s=>s.date!==day).map(s=>[s.date,s.total,s.flow])
 return a.snapshots.length>b.snapshots.length||JSON.stringify(past(a))!==JSON.stringify(past(b))
}
function merged(previous:Sources,incoming:Sources){
 const result=sourcesSchema.parse({...incoming,...JSON.parse(JSON.stringify(previous))})
 return {sources:result,changed:Object.keys(incoming).some(k=>{
  const key=k as keyof Sources
  return previous[key]!==undefined&&JSON.stringify(incoming[key])!==JSON.stringify(previous[key])
 })}
}
// Every statement, including cleanup, observes the SAME revision predicate.
// Execute all points first and the conditional live update last in a D1 batch.
export async function prepareWrite(db:D1Database,row:State,next:Data,kind:"auto"|"restore"|"import"|"before"="auto",guard?:Guard,context?:Context,incoming?:Sources):Promise<Prepared>{
 const payload=JSON.stringify(next)
 if(size(payload)>liveLimit)throw Error(oversized)
 const prior=parseLive(row.payload),current=context??await records(db,row.epoch)
 if(current.issue)throw Error("历史资料不完整，已暂停覆盖。")
 if(!prior&&kind!=="restore")throw Error("原数据无法读取，请从备份恢复。")
 const sources=incoming?merged(current.sources,incoming).sources:current.sources
 if(mergeEntries(sources.income,next.entries).conflicts.length)throw Error("收益与已有记录冲突，未覆盖数据。")
 const points:D1PreparedStatement[]=[],now=Date.now(),{where,args}=guardFor(row,guard)
 const protect=kind!=="auto"||!prior||changedHistory(prior,next)
 const index=await list(db,row.epoch)
 if(protect&&prior)points.push(await point(db,row,prior,current.sources,kind==="auto"?"before":kind,row.version,guard,now))
 if(!prior){
  // An unreadable original cannot become a valid restore point. Keep its
  // exact bytes outside the rotation when the owner confirms recovery.
  points.push(db.prepare("INSERT INTO portfolio_backups(id,epoch,version,day,saved,kind,digest,payload) SELECT ?,?,?,?,?,?,?,? WHERE "+where)
   .bind(row.epoch+":quarantine:"+crypto.randomUUID(),row.epoch,row.version,beijing(now),now,"quarantine",await digestOf(row.payload),row.payload,...args))
 }
 if(incoming){
  const history=JSON.stringify(sources)
  if(size(history)>rowLimit)throw Error(oversized)
  points.push(db.prepare("INSERT INTO portfolio_history(epoch,payload) SELECT ?,? WHERE "+where+
   " ON CONFLICT(epoch) DO UPDATE SET payload=excluded.payload").bind(row.epoch,history,...args))
 }
 const day=beijing(now),id=dayID(row.epoch,day)
 // Preserve the previous daily point if either side was changed outside
 // the normal versioned save path (including a source-only deployment).
 const head=index.find(p=>p.id===id)
 if(head&&(!prior||head.version!==row.version||
    await digestOf(JSON.stringify(makeDocument(prior,current.sources,head.saved)))!==head.digest)){
  points.push(db.prepare("UPDATE portfolio_backups SET id=?,kind='before' WHERE id=? AND epoch=? AND "+where)
   .bind(row.epoch+":before:"+crypto.randomUUID(),id,row.epoch,...args))
 }
 points.push(await point(db,row,next,sources,"daily",row.version+1,guard,now))
 const prospective:Point[]=[{id,day,saved:now,version:row.version+1,kind:"daily",digest:""}]
 if(protect&&prior)prospective.push({...prospective[0],id:"new",kind:"before"})
 points.push(...prune(db,row,[...prospective,...index.filter(p=>p.id!==id)],guard))
 const change=db.prepare("UPDATE vault SET payload=?,version=version+1 WHERE id=1 AND "+where).bind(payload,...args)
 return {points,change}
}
export async function commit(db:D1Database,prepared:Prepared){
 const result=await db.batch([...prepared.points,prepared.change])
 return !!result.at(-1)?.meta.changes
}

async function inspect(db:D1Database,row:State,context:Context,manual:boolean):Promise<Report>{
 const portfolio=parseLive(row.payload),usage=portfolio?usageOf(portfolio,size(row.payload)):0
 const version=row.version,points=await list(db,row.epoch)
 const report={points,version,verified:false,usage}
 if(!portfolio)return {...report,warning:"当前数据无法读取，请选择备份恢复。"}
 if(context.issue)return {...report,warning:"部分历史资料无法读取，已保留原备份。"}
 if(mergeEntries(context.sources.income,portfolio.entries).conflicts.length)return {...report,warning:"收益记录有冲突，请检查交易明细。"}
 try{
  const saved=Date.now(),day=beijing(saved),id=dayID(row.epoch,day)
  const head=points.find(p=>p.id===id)
  const writes:D1PreparedStatement[]=[]
  if(!head||head.version<version)writes.push(await point(db,row,portfolio,context.sources,"daily",version,undefined,saved))
  if(manual)writes.push(await point(db,row,portfolio,context.sources,"manual",version,undefined,saved))
  if(writes.length){
   const result=await db.batch(writes)
   if(!result.at(-1)?.meta.changes)return {...report,warning:conflict}
  }
  const current=await find(db,row.epoch,id)
  if(!current||current.version!==version)return {...report,warning:conflict}
  const actual=await check(current)
  if(JSON.stringify(actual.portfolio)!==JSON.stringify(portfolio)){
   return {...report,warning:"当前数据与同版本备份不一致，请检查历史备份。"}
  }
  // A source-only deployment can add confirmed records without changing
  // the vault revision. Preserve the previous copy before refreshing.
  if(JSON.stringify(makeDocument(portfolio,context.sources,current.saved))!==JSON.stringify(actual)){
   await db.batch([
    await point(db,row,actual.portfolio,actual.sources,"before",version),
    await point(db,row,portfolio,context.sources,"daily",version)
   ])
   const updated=await find(db,row.epoch,id)
   if(!updated||updated.version!==version||JSON.stringify(await check(updated))!==JSON.stringify(makeDocument(portfolio,context.sources,updated.saved)))return {...report,warning:conflict}
  }
  const index=await list(db,row.epoch)
  if(manual){
   const copy=index.find(p=>p.kind==="manual"&&p.saved===saved)
   const read=copy&&await find(db,row.epoch,copy.id)
   if(!read||JSON.stringify(await check(read))!==JSON.stringify(makeDocument(portfolio,context.sources,saved)))throw Error(invalid)
  }
  const cleanup=prune(db,row,index)
  if(cleanup.length)await db.batch(cleanup)
  return {...report,points:cleanup.length?await list(db,row.epoch):index,verified:true,
   warning:usage>=85?"存储空间即将用满，请先导出 JSON 备份。":undefined}
 }catch{return {...report,warning:"未能验证最新备份。请重试或导出 JSON。"}}
}
async function restoreSource(db:D1Database,epoch:number,body:Record<string,unknown>){
 if(body.file!==undefined)return {document:await verifyFile(body.file),digest:(body.file as {checksum:string}).checksum}
 if(typeof body.id!=="string"||body.id.length>128)throw Error(invalid)
 const point=await find(db,epoch,body.id)
 if(!point||point.digest!==body.digest||!["daily","manual","before","import","restore"].includes(point.kind))throw Error(invalid)
 return {document:await check(point),digest:point.digest}
}
function summarize(doc:Backup,sources:Sources,version:number,digest:string):Summary{
 const {portfolio:p,saved}=doc,positions=p.positions.filter(x=>x.kind!=="现金")
 return {version,saved,digest,positions:positions.length,value:sum(positions,market),
  trades:p.journal?.length??0,entries:mergeEntries(sources.income,p.entries).rows.length,
  snapshots:p.snapshots.length,history:(p.fullHistory??sources.archive)?.length??0}
}
export async function handleBackup(db:D1Database,row:State,body:Record<string,unknown>,send:Sender){
 const {action}=body,context=await records(db,row.epoch)
 const fail=(error:string,status=422)=>send({error},status)
 if(action==="backup.status"||action==="backup.manual"){
  const backup=await inspect(db,row,context,action==="backup.manual")
  return send({backup})
 }
 if(context.issue)return fail("历史资料加载失败，请稍后重试。",503)
 if(action==="backup.export"){
  const data=parseLive(row.payload)
  if(!data)return fail("当前数据无法读取，请选择可用的备份。")
  const document=makeDocument(data,context.sources,Date.now())
  const file={document,checksum:await digestOf(JSON.stringify(document))}
  await verifyFile(file)
  return send({file})
 }
 if(action!=="backup.preview"&&action!=="backup.restore")return fail("无效操作",400)
 if(body.version!==row.version)return fail(conflict,409)
 let source
 try{source=await restoreSource(db,row.epoch,body)}catch{return fail(invalid)}
 const {document:doc,digest}=source
 const {sources,changed}=merged(context.sources,doc.sources)
 if(mergeEntries(sources.income,doc.portfolio.entries).conflicts.length)return fail("收益与已有记录冲突，未覆盖数据。")
 const preview={...summarize(doc,sources,row.version,digest),changed}
 if(action==="backup.preview")return send({preview})
 if(body.confirm!==digest)return fail("请重新预览这份备份。",409)
 const prepared=await prepareWrite(db,row,doc.portfolio,"restore",undefined,context,doc.sources)
 if(!await commit(db,prepared))return fail(conflict,409)
 return send({version:row.version+1})
}
