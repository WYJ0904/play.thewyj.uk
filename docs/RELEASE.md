# Round 闲局 V1.5 发布、费用与回退

## 目标与核对

正式站 https://play.thewyj.uk ，仓库 [WYJ0904/play.thewyj.uk](https://github.com/WYJ0904/play.thewyj.uk)，Pages 项目 play-thewyj-uk。V1.0 的标签 v1.0.0 指向 1ee47529a7967590dc3bba172395ea3f3ebc869e，已验证的生产部署为 3693fb6e-0882-4b56-90ff-b57e13cacf4c。保留原标签、构建包和品牌历史。V1.5 的标签为 v1.5.0，实际提交、CI、预览和正式部署 ID 见随包验收记录。

1. 检查 main、目标项目、域名及自动部署开关。Git 推送仅触发 Actions，保持 Pages 自动分支部署关闭。若 main 有额外变更，先整合后复验。使用干净工作树完成 [README](../README.md) 构建、[联机验收](P7.md)和相同 SHA 的 release/v1.5 验证。
2. 本次使用 Wrangler 4.177.0。部署 Worker 时显式选择 wrangler.api.jsonc 的 preview 或默认生产环境。首次部署需按环境分别生成至少 32 字节随机密钥，用 Wrangler 的安全 secret 输入或受保护的临时 secrets-file 传入 GUEST_KEY，绝不能在仓库、聊天、流水线输出或交付包记录密钥。后续部署保留已绑定的值。检查服务名、站点来源、SQLite 类和不可直接公网访问的设置。
3. 在原项目上将 dist 与同一提交的 functions/、wrangler.jsonc 一并部署到 p7 分支。预览固定别名 https://p7.play-thewyj-uk.pages.dev 。分别确认 API、WebSocket、存储、各席权限、离线补账与三款牌桌。使用 node qa/release-site.js 验证 HTTPS、缓存、六个入口、PWA 和恢复。保留失败样本，不用截图替代实际操作。
4. 确认候选发布 CI 通过，快进主干，确认同一 SHA 主干 CI 通过。以已验证工作流的七个静态构建文件为准，与本地和预览逐一比对。首次上线先准备独立的生产 Worker，核对同名服务不存在或确为本项目。再发布同一提交的 Pages main。不得调整其他项目、账户全局开关、订阅、DNS 或整个区域的规则。
5. 核对生产部署 ID、API 和 WebSocket，运行真实域名的站点检查和仅使用独立测试身份的好友桌。正式站禁用自动公配对抗测试，避免将脚本与真实玩家配对。核验 v1.5.0 与主干一致并归档 Actions 与校验清单。

## 资源和维护

2026-12-30 核对现有 Workers Paid 计划，基础费用已有每月 5 美元。本项目未购买订阅、单独数据库、付费二维码或持续运行的服务器。使用 Workers、Pages Functions、SQLite Durable Objects、休眠 WebSocket 和 Alarm。请求进入共享的套餐计量，静态资源继续使用 Pages。项目未更改账户级上限。控制台的当前估算可能滞后，无法单凭此估算承诺未来账单。公开流量增长、拒绝请求、断线重试和储存保留都会影响用量。

| 指标 | 当前计划月内含量 | 超额单价，美元 |
| --- | ---: | ---: |
| Workers 请求 | 1000 万 | 0.30 / 百万 |
| Workers CPU | 3000 万毫秒 | 0.02 / 百万毫秒 |
| DO 请求 | 100 万 | 0.15 / 百万 |
| DO 活跃时长 | 40 万 GB 秒 | 12.50 / 百万 GB 秒 |
| SQLite 读行 / 写行 | 250 亿 / 5000 万 | 0.001 / 百万读，1 / 百万写 |
| SQLite 数据 | 5 GB 月 | 0.20 / GB 月 |

价格和计量以 [Workers](https://developers.cloudflare.com/workers/platform/pricing/) 和 [Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/) 官方页面及实际合同为准。休眠与连接附件参考 [Cloudflare WebSocket](https://developers.cloudflare.com/durable-objects/best-practices/websockets/)。定期查看这两个项目命名空间的请求、写行数、故障、延迟和月底储存。若接近额度，先限制本项目新房、暂停联机入口或回退静态版本，额外费用需先取得所有者许可。不得更改影响同账户其他站点的全局开关。

## 回退

**静态与入口。** 先停止新桌并让进行中的结算写完，向玩家说明重载影响。在本项目 Pages 的生产部署选择上面的 V1.0 部署回滚，或用已核准 V1.0 标签对应的原构建和原项目配置重新部署。不要把 V1.5 Functions 附在旧版上。验证正式域名的 HTML、SW 和图标摘要、PWA 离线重启和四个槽位。已打开旧窗口可能推迟缓存替换，请关闭该站所有标签再重新打开。不要清站点数据。

**后台独立回退。** 上线后记录 round-play-api 的成功版本 ID。维护版出现问题时可将该 Worker 单独回滚至仍兼容当前 SQLite 架构及快照版本的已验收版本。先核对环境、类名、迁移和 GUEST_KEY 仍然相同，禁止回滚到预览服务。首次上线没有更早的后台版本，需要停用时可只在本项目的 API 转发层临时返回 503 和 no-store，保留单机、待确认队列和后台数据库。已有连接按原服务排空，必要时再回退前端。不要删除 Worker、命名空间、迁移或重建账本。

**数据兼容。** 浏览器继续使用 xianju.p4 和原设置、复盘、活动存档键，另建 round.p7.outbox 与 round.p7.progress。V1.0 不处理这两个新键，重新升级后可继续对账。后台首版 SQLite 迁移 p7-v1 为增量创建，快照版本 1。后续版本应先新增兼容列、兼容旧快照和幂等收据，待旧房间排空才停止旧格式写入。回滚代码不回滚已确认经验。若怀疑存储损坏，先暂停相关写入并单独保留原数据，不自行清库或覆盖最新收据。
