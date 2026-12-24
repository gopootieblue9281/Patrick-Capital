"use client"
import React,{useState,useRef,useEffect,useId} from "react"
import {Building2,ChevronDown,ChevronLeft,Check,X,Eye,EyeOff,LockKeyhole,Wallet} from "lucide-react"
import {brokerBrand,brokerLabel,kinds, type Pos} from "./model"
export const colors=["#05966e","#65d2b2","#879ced","#f8b05d","#926fe0","#e8878a","#609cb3"]
export const tones=(k:string)=>colors[kinds.indexOf(k as Pos["kind"])]||colors[0]
export function Brand(){return <div className="brand"><img src="/favicon.svg" width="34" height="34" alt=""/>Patrick Capital</div>}
// Logos are local. Don't disclose the portfolio to an external image API.
const stockMarks=new Set("AAPL ABNB ACN ADBE AMAT AMD AMGN AMZN ARM ASML AXP AZN BA BABA BAC BKNG BLK BMY BX C CAT CEG COIN COST CRM CRWD CSCO CVX DASH DIS GEV GS HD HON HSBC IBM INTC INTU ISRG JNJ JPM KO LLY LMT LOW MA MCD MCO MELI META MRK MSTR MU NEE NFLX NKE NVO ORCL PANW PDD PEP PFE PG PLTR PM PYPL QCOM RTX SAP SBUX SCHW SHOP SMCI SOFI SPGI SPOT SYK T TGT TMUS TSLA TXN UBER UNH UPS VRT VZ WFC WMT XOM XYZ ZTS".split(" "))
const securityMarks:Record<string,string>={
 NVDA:"nvidia.svg",TSM:"tsmc.svg",V:"visa.svg",AVGO:"broadcom-icon.svg",
 MSFT:"microsoft-icon.svg",GOOG:"google-icon.svg",GOOGL:"google-icon.svg",BTC:"bitcoin.svg",
 BRK:"berkshire.webp","BRK.A":"berkshire.webp","BRK.B":"berkshire.webp",BRKA:"berkshire.webp",BRKB:"berkshire.webp",
 IVZ:"invesco.webp"
}
for(const symbol of "VOO VTI VT VGT VUG VTV VYM VIG VXUS VEA VWO BND BNDX VGIT VGLT VNQ VOOG VOOV VXF VHT VDC VCR VPU VFH VDE VAW VIS VPL VEU VSS VB VO VBR VOT VONV VONG VONE VTHR EDV VTEB VCLT VCSH VOE VTIP".split(" "))securityMarks[symbol]="vanguard.webp"
for(const symbol of "QQQM QQQ QQQJ QQQS RSP RSPT SPMO SPLV SPHQ PDBC XMMO CQQQ PGJ".split(" "))securityMarks[symbol]="invesco.webp"
for(const symbol of "SMH GDX GDXJ MOAT MOO ESPO BUZZ HODL DAPP OIH ANGL BIZD PPH REMX".split(" "))securityMarks[symbol]="vaneck.svg"
export function Logo({ticker}:{ticker:string}){
 const symbol=ticker.trim().toUpperCase().replace("-", ".")
 const src=securityMarks[symbol]||(stockMarks.has(symbol)?symbol+".webp":"")
 const [failed,setFailed]=useState("")
 if(src&&src!==failed)return <span className="logo" aria-hidden="true">
 <img src={"/brands/"+src} className={"mark-"+src.split(".")[0]} alt="" width={38} height={38} decoding="async" onError={()=>setFailed(src)}/>
 </span>
 if(symbol==="USD")return <span className="logo cashMark" aria-hidden="true">$</span>
 return <span className="logo genericMark" aria-hidden="true"><Building2 size="55%"/></span>
}
export function BrokerIcon({account}:{account:string}){
 const brand=brokerBrand(account)
 const [failed,fail]=useState("")
 if(!brand||brand.key===failed)return <Wallet className="brokerIcon" aria-hidden="true" size={20}/>
 return <img className="brokerIcon" src={"/brands/brokers/"+brand.key+".webp"} width={24} height={24} alt="" onError={()=>fail(brand.key)}/>
}
type SelectItem={id:string;name:string;icon?:React.ReactNode}
type Choice={value:string;onChange:(v:string)=>void;label:string;extra?:string}
export function AccountSelect({accounts,value,extra="",customKey,...props}:Choice&{accounts:string[];customKey?:string}){
 const choices=new Map<string,SelectItem>()
 for(const id of accounts){
  const name=brokerLabel(id)
  if(name&&!choices.has(name))choices.set(name,{id,name,icon:<BrokerIcon account={id}/>})
 }
 const options=[...choices.values()]
 if(customKey)options.push({id:customKey,name:"添加其他账户",icon:<Building2 className="brokerIcon" size={21} aria-hidden="true"/>})
 return <Select {...props} placeholder="选择账户" options={options} value={choices.get(brokerLabel(value))?.id??value} extra={"accountPicker "+extra}/>
}
export function AccountField({accounts,name,label,initial,custom=false}:{accounts:string[];name:string;label:string;initial:string;custom?:boolean}){
 const [value,choose]=useState(initial)
 const customKey=useId()
 const editing=custom&&value===customKey
 return <div className="accountField"><span>{label}</span>
 <AccountSelect accounts={accounts} customKey={custom?customKey:undefined} value={value} onChange={choose} label={label} extra="fieldSelect"/>
 {editing?<input key="custom" name={name} aria-label="其他账户名称" maxLength={60} placeholder="输入账户名称" required/>:<input key="saved" type="hidden" name={name} value={value}/>}</div>
}
export function Select({options,value,onChange,label,icon,extra="",placeholder=""}:Choice&{options:(string|SelectItem)[];icon?:React.ReactNode;placeholder?:string}){
 const [open,setOpen]=useState(false)
 const ref=useRef<HTMLDivElement>(null),menu=useId()
 const opts:SelectItem[]=options.map(i=>typeof i==="string"?{id:i,name:i}:i)
 const current=opts.find(o=>o.id===value)
 const text=current?.name||value||placeholder
 useEffect(()=>{
 if(!open)return
 const off=(e:Event)=>{if(!ref.current?.contains(e.target as Node))setOpen(false)}
 const key=(e:KeyboardEvent)=>{if(e.key==="Escape"){e.stopPropagation();setOpen(false);ref.current?.querySelector("button")?.focus()}}
 document.addEventListener("pointerdown",off);document.addEventListener("focusin",off);document.addEventListener("keydown",key,true)
 return ()=>{document.removeEventListener("pointerdown",off);document.removeEventListener("focusin",off);document.removeEventListener("keydown",key,true)}
 },[open])
 return <div ref={ref} className={"select "+extra}><button type="button" className="trigger" aria-label={label+" · "+text} aria-controls={menu} aria-expanded={open} onClick={()=>setOpen(!open)}>{current?.icon??icon}<span>{text}</span><ChevronDown size={15}/></button>
 {open&&<div className="options" id={menu}>{opts.map(o=><button type="button" key={o.id} className={o.id===value?"chosen":""} aria-pressed={o.id===value} onClick={()=>{onChange(o.id);setOpen(false);ref.current?.querySelector("button")?.focus()}}>{o.icon}{o.name}{o.id===value&&<Check size={16}/>}</button>)}</div>}</div>
}
export function Modal({title,close,back,children,className=""}:{title:string,close:()=>void,back?:()=>void,children:React.ReactNode,className?:string}){
 const box=useRef<HTMLDialogElement>(null)
 useEffect(()=>{const el=box.current!;el.showModal();document.body.style.overflow="hidden";return ()=>{el.close();document.body.style.overflow=""}},[])
 return <dialog className={"modal "+className} ref={box} aria-label={title} onCancel={e=>{e.preventDefault();close()}} onClick={e=>{if(e.target===box.current)close()}}>
 <div className="modalInner"><div className="flex between modHead">{back&&<button type="button" className="icon" onClick={back} aria-label="返回设置"><ChevronLeft size={22}/></button>}<h2>{title}</h2><button className="icon" aria-label="关闭" onClick={close}><X size={21}/></button></div>{children}</div></dialog>
}
export function PassForm({type,send,error,busy}:{type:"login"|"setup"|"change"|"reset",send:(req:Record<string,unknown>)=>void,error:string,busy:boolean}){
 const [visible,show]=useState(false),[message,set]=useState("")
 const setup=type==="setup",login=type==="login"
 function field(name:string,label:string,autofill:string){return <label>{label}<span className="password"><input name={name} type={visible?"text":"password"} placeholder={login||name==="current"?"输入口令或密码":"两个词，中间用空格分隔"} autoCapitalize="none" autoCorrect="off" spellCheck={false} required autoComplete={autofill}/>{name==="password"&&<button className="icon" type="button" onClick={()=>show(!visible)} aria-label={visible?"隐藏密码":"显示密码"}>{visible?<EyeOff size={18}/>:<Eye size={18}/>}</button>}</span></label>}
 return <form className="stack" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);const password=f.get("password")
 if(!login&&password!==f.get("confirm"))return set("两次输入的密码不一致")
 set("");send({action:type,current:f.get("current"),password,remember:f.has("remember")})}}>
 {type==="reset"&&<p>已验证 ChatGPT 站点所有者身份。重置将保留全部组合数据，旧密码和旧会话将失效。</p>}
 {setup&&<p>设置后直接进入空白私人组合，演示数据不会带入。忘记密码时可用站点所有者账号重置。</p>}
 {type==="change"&&<>{field("current","当前密码","current-password")}<p>修改后其他设备需要重新解锁。</p></>}
 {!login&&<small>请勿使用钱包助记词。</small>}
 {field("password",login?"访问口令或密码":"新口令或密码",login?"current-password":"new-password")}
 {!login&&field("confirm","再次输入新口令或密码","new-password")}
 <label className="check"><input type="checkbox" name="remember"/>在此设备保持解锁 30 天</label>
 <small>未勾选时，闲置 30 分钟将自动锁定。请勿在公用设备保持解锁。</small>
 {(message||error)&&<p role="alert" className="down">{message||error}</p>}
 <button className="primary full" disabled={busy}><LockKeyhole size={17}/>{busy?"正在验证…":login?"解锁组合":setup?"创建私人组合":type==="reset"?"确认重置密码":"更新密码"}</button></form>
}

