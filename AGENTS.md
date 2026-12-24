# Patrick Capital 协作说明

- 从最新 main 创建独立分支，按任务范围修改，使用 Pull Request 说明改动、验证结果和未验证项。由仓库所有者决定合并与部署。
- 页面入口在 app/page.tsx，投资数据结构及计算在 app/model.ts，服务端接口在 app/api/vault/。修改前先阅读相关模块及 scripts/check-portfolio.mjs。
- 仅使用模拟数据。不得提交真实持仓、交易流水、个人邮箱、令牌、部署标识、数据库或环境变量文件。保留访问控制和服务端密钥边界。
- 使用 Node.js >=22.13，依赖安装见 README。按改动运行 npm run lint、node scripts/check-portfolio.mjs、node scripts/check-v44.mjs 和 npm run build。记录无法执行的步骤。
- history/ 为归档，仅供版本比对。日常开发直接修改仓库根目录下的源码。
