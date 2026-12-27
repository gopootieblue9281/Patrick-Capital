import type {EtfCloses} from "./massive"
export type FeedState={
 highs?:Record<string,import("./price-highs").RangeHighs>
 closes?:EtfCloses
 reinvestment?:import("./benchmark").Reinvestment
 distributionCheck?:number
 connected:boolean
 managed?:boolean
 keySaved?:boolean
 date?:string
 checked?:number
 missing?:string[]
 prices?:Record<string,number>
 warning?:string
 unavailable?:boolean
}
export type FeedAction="direct"|"open"|"connect"|"refresh"|"delete"
