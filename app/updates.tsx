"use client"
import {useState} from "react"
import {ChevronDown,Search,X} from "lucide-react"
import {Modal} from "./ui"
export type Release={version:number;date:string;title:string;changes:string[]}
export function Updates({entries,back,close,offline}:{entries:Release[];back:()=>void;close:()=>void;offline:boolean}){
 const [query,search]=useState("")
 const term=query.trim().toLowerCase()
 const number=/^(?:v|第)?\s*(\d+)\s*(?:版)?$/.exec(term)?.[1]
 const latest=entries.at(-1)!.version
 const filtered=entries.slice().reverse().filter(row=>number?row.version===Number(number):
  [row.title,row.date,...row.changes].some(s=>s.toLowerCase().includes(term)))
 return <Modal title="更新日志" back={back} close={close} className="updatesModal">
  <div className="updatesSearch">
   <Search size={17} aria-hidden="true"/>
   <input aria-label="搜索版本号或关键词" placeholder="搜索版本号或关键词" value={query} onChange={e=>search(e.target.value)}/>
   {query&&<button type="button" className="icon" aria-label="清空搜索" onClick={()=>search("")}><X size={17}/></button>}
  </div>
  {offline&&<small role="status">暂时无法获取新版本，显示当前页面的更新日志。</small>}
  <div className="updateList" key={term} aria-label="历次更新">
   {!filtered.length&&<p className="noUpdates" role="status">没有找到匹配的版本</p>}
   {filtered.map(row=><details key={row.version} open={row.version===latest||!!term}>
    <summary>
     <span className="updateVersion">V{row.version}</span>
     <span className="updateTitle">{row.title}<time dateTime={row.date}>{row.date}</time></span>
     <ChevronDown size={17} aria-hidden="true"/>
    </summary>
    <div className="updateNotes">{row.changes.map(line=><p key={line}>{line}</p>)}</div>
   </details>)}
  </div>
 </Modal>
}
