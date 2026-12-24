import type { Metadata } from "next";
import "./globals.css";
import "./analysis.css";
import "./ledger.css";
import "./pulse.css";
import "./overview.css";
export const metadata:Metadata={title:"Patrick Capital · 个人投资终端",description:"汇总持仓，了解资产配置，模拟调整方案。",icons:{icon:"/favicon.svg"},robots:{index:false,follow:false}};
export default function Layout({children}:{children:React.ReactNode}){
 return <html lang="zh-CN" suppressHydrationWarning><body><script dangerouslySetInnerHTML={{__html:"try{if(localStorage.pcTheme==='dark')document.documentElement.dataset.theme='dark'}catch{}"}}/>{children}</body></html>
}
