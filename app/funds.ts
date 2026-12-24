import seed from "./disclosures.json"
import {type Data,sum} from "./model"

export const funds=["VOO","QQQM","SMH"] as const
export type Fund=typeof funds[number]
export type FileSource="issuer"|"mirror"
export type Disclosure=Data["look"][string]&{source:FileSource}
export type Dataset=Record<Fund,Disclosure>
export type FundState={files:Dataset;checked:number;unavailable:Fund[];cooldown?:boolean}
export type FundControl={state:FundState;busy:boolean;error:boolean;refresh:()=>void}
export const issuers={VOO:"Vanguard",QQQM:"Invesco",SMH:"VanEck"}
export const issuerUrls={
 VOO:"https://investor.vanguard.com/investment-products/etfs/profile/voo",
 QQQM:"https://www.invesco.com/us/en/financial-products/etfs/invesco-nasdaq-100-etf.html",
 SMH:"https://www.vaneck.com/us/en/investments/semiconductor-etf-smh/"
}
export const mirrorUrls={
 VOO:"https://companiesmarketcap.com/vanguard-sp-500-etf/holdings/",
 QQQM:"https://companiesmarketcap.com/invesco-nasdaq-100-etf/holdings/",
 SMH:"https://companiesmarketcap.com/vaneck-semiconductor-etf/holdings/"
}
// Numeric equity weights only, in percentage points of net assets. Seed dates
// come from the holdings sections at mirrorUrls (VOO, QQQM) and VanEck (SMH).
// Do not rebase the equities to 100% or include cash products/derivatives.
export const initialFunds:FundState={files:seed as Dataset,checked:0,unavailable:[]}
export const knownFund=(s:string):s is Fund=>funds.some(t=>t===s)
export const fileLabel=(s:Fund,d:Disclosure)=>d.source==="issuer"?issuers[s]:"CompaniesMarketCap"
export const fileUrl=(s:Fund,d:Disclosure)=>d.source==="issuer"?issuerUrls[s]:mirrorUrls[s]
export const coverage=(entry?:Data["look"][string])=>entry?.components?.length?sum(entry.components,r=>r.weight):null

// Look up the current file every render. Manual overrides remain in the vault;
// automatic weights stay in the separate public-data cache, never the ledger.
export function resolveLook(manual:Data["look"],files?:Dataset){
 const result:Data["look"]={...manual}
 if(files)for(const s of funds)if(!manual[s]?.components.length)result[s]=files[s]
 return result
}
