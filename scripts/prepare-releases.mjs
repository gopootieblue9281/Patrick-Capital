import { execFileSync } from "node:child_process"
import { readFileSync, writeFileSync, existsSync } from "node:fs"

// Called once per production build, before the Sites source helper commits.
// Prefer an authored version note. Otherwise record changed areas without
// copying private source, Git messages, secrets, or portfolio data into the UI.
const file = "app/releases.json"
const sections = [
  [/^app\/(?:annual|earnings|returns)/, "年度收益与明细"],
  [/^app\/closed/, "已清仓个股"],
  [/^app\/asset-history/, "月度全资产历史"],
  [/^app\/(?:charts|history)/, "市值走势与组合快照"],
  [/^app\/(?:api\/vault\/market|market-feed|massive|feed-types)/, "美股行情"],
  [/^app\/(?:bitcoin|okx)/, "比特币持仓与行情"],
  [/^app\/(?:api\/vault\/funds|funds|disclosures|look-through)/, "基金穿透"],
  [/^app\/(?:diagnostics|risk|sectors|insights|attribution)/, "组合分析与风险"],
  [/^app\/(?:comparison|benchmark|outcomes|matched|performance)/, "组合收益与业绩基准"],
  [/^app\/(?:positions|broker-import)/, "持仓与交易记录"],
  [/^app\/modules/, "组合分析、加仓与模拟"],
  [/^app\/model/, "组合数据处理"],
  [/^app\/(?:updates|releases)/, "更新日志"],
  [/^app\/(?:api|chatgpt-auth)|^(?:db|drizzle|worker)\//, "数据服务"],
  [/^public\//, "图标与静态资源"],
  [/^app\/page/, "首页与设置"],
  [/^app\/|^components\//, "界面布局与交互"],
  [/^scripts\/check/, "功能测试"],
]
const git = (...args) => execFileSync("git", args, {encoding:"utf8"}).trimEnd()
export function prepareReleases() {
  let rows = JSON.parse(readFileSync(file, "utf8"))
  if (!rows.length || rows.some((r,i)=>r.version!==i+1 || !/^\d{4}-\d\d-\d\d$/.test(r.date) ||
    !r.title.trim() || !r.changes.length || r.changes.some(s=>!s.trim()))) throw Error("更新日志缺少版本、日期或说明")
  if (!existsSync(".git")) return
  const base = git("log","-1","--format=%H","--",file)
  if (!base) return // First launch of the verified, previously untracked log.
  const previous = JSON.parse(git("show",base+":"+file))
  if (previous.some((r,i)=>JSON.stringify(r)!==JSON.stringify(rows[i]))) throw Error("请保留旧版日志，在末尾追加新版本说明")
  const pending = rows[previous.length]
  if (pending && !pending.automatic) return
  const files = new Set([...git("diff","--name-only","-z",base,"--",".").split("\0"),
    ...git("ls-files","--others","--exclude-standard","-z").split("\0")])
  files.delete("")
  files.delete(file)
  if (!files.size && !pending) return
  const names = [...new Set([...files].map(path=>sections.find(([pattern])=>pattern.test(path))?.[1]??"站点维护"))]
  const date = new Date(Date.now()+28800000).toISOString().slice(0,10)
  rows = [...previous]
  if (names.length) rows.push({version:previous.length+1,date,title:names.length===1?names[0]+"更新":"站点更新",
    changes:["本版涉及"+names.join("、")+"。"],automatic:true})
  writeFileSync(file, "[\n"+rows.map(r=>"  "+JSON.stringify(r)).join(",\n")+"\n]\n")
}
