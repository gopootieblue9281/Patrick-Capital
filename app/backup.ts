import {z} from "zod"
import {annualSeedSchema,bookSchema,closedArchiveSchema,historySchema,incomeSource,schema,type Data} from "./model"

export const liveLimit=1_500_000, fileLimit=12_000_000
export const size=(value:string)=>new TextEncoder().encode(value).length
// Only explicitly validated financial records are portable. In particular,
// do not serialize the worker environment, user profile or quote cache.
export const sourcesSchema=z.object({
 book:bookSchema.optional(),income:incomeSource.optional(),closedArchive:closedArchiveSchema.optional(),
 annualSeed:annualSeedSchema.optional(),archive:historySchema.optional()
}).strict()
export type Sources=z.infer<typeof sourcesSchema>
const documentSchema=z.object({format:z.literal("patrick-capital"),version:z.literal(1),
 saved:z.number().int().positive().max(8640000000000000),portfolio:schema,sources:sourcesSchema}).strict()
export type Backup=z.infer<typeof documentSchema>
export type Portable={document:Backup;checksum:string}
export type Point={id:string;day:string;version:number;saved:number;digest:string;kind:"daily"|"manual"|"before"|"restore"|"import"}
export type Report={points:Point[];verified:boolean;warning?:string;usage:number;version:number}
export type Summary={changed?:boolean;positions:number;value:number;entries:number;snapshots:number;history:number;trades:number;saved:number;version:number;digest:string}
export type BackupResult={backup?:Report;file?:Portable;preview?:Summary;version?:number}
export type BackupRequest=(body:Record<string,unknown>)=>Promise<BackupResult>
export const usageOf=(p:Data,bytes:number)=>Math.ceil(100*Math.max(bytes/liveLimit,p.snapshots.length/4000,
 (p.journal?.length??0)/3000,(p.entries?.length??0)/3000,(p.revisions?.length??0)/3000,
 (p.fullHistory?.length??0)/1000,p.positions.length/350))

export async function digestOf(raw:string){
 const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(raw))
 return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,"0")).join("")
}
// Validate the full document including its historical sources on both sides
// of an import. Reject truncation, unsupported formats and silent field loss.
export async function verifyFile(input:unknown){
 const {document,checksum}=z.object({document:z.unknown(),checksum:z.string().regex(/^[0-9a-f]{64}$/)}).strict().parse(input)
 const raw=JSON.stringify(document)
 if(!raw||await digestOf(raw)!==checksum)throw Error("文件校验失败，请重新导出备份。")
 const parsed=documentSchema.parse(document)
 if(JSON.stringify(parsed)!==raw||size(JSON.stringify(parsed.portfolio))>liveLimit)throw Error("备份格式或大小不受支持。")
 return parsed
}
export function makeDocument(portfolio:Data,sources:Sources,saved:number):Backup{
 return documentSchema.parse({format:"patrick-capital",version:1,portfolio,sources,saved})
}
// Keep the most recent point per active period. Never count one day twice.
export function retained(points:Point[]){
 const keep=new Set<string>(),weeks=new Set<string>(),months=new Set<string>(),years=new Set<string>()
 let days=0,manuals=0,previous=0
 for(const p of [...points].sort((a,b)=>b.saved-a.saved||b.version-a.version)){
  if(p.kind==="manual"){if(manuals++<5)keep.add(p.id);continue}
  if(p.kind!=="daily"){if(previous++<10)keep.add(p.id);continue}
  const date=new Date(p.day)
  date.setUTCDate(date.getUTCDate()-(date.getUTCDay()+6)%7)
  const week=date.toISOString().slice(0,10),month=p.day.slice(0,7),year=p.day.slice(0,4)
  if(days++<7||weeks.size<4&&!weeks.has(week)||months.size<12&&!months.has(month)||!years.has(year))keep.add(p.id)
  weeks.add(week);months.add(month);years.add(year)
 }
 return keep
}
