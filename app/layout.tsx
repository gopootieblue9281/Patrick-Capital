import type { Metadata } from "next";
import "./globals.css";
import "./analysis.css";
import "./ledger.css";
import "./pulse.css";
import "./overview.css";
export const metadata:Metadata={title:"Patrick Capital · 个人投资终端",description:"记录持仓、买卖、股息与每月资产快照。",icons:{icon:"/favicon.svg"},robots:{index:false,follow:false}};
export default function Layout({children}:{children:React.ReactNode}){
 return <html lang="zh-CN" suppressHydrationWarning><body><script dangerouslySetInnerHTML={{__html:"try{if(localStorage.pcTheme==='dark')document.documentElement.dataset.theme='dark'}catch{}"}}/>{children}</body></html>
}
