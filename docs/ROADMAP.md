# 发布记录与后续计划

## 当前记录

2026-12-29，本地分支 local-v1。仅在本机生成静态产物、测试和验收资料。GitHub 仓库、远程 CI、Cloudflare、域名、证书、线上验证均未执行。目标 https://play.thewyj.uk 仅作规划。未建立悬空 DNS。代码中的本地服务器只监听 127.0.0.1。

## 用户验收确认后

1. 在确认要使用的 GitHub 所有者下检查 play 是否可用及可见性，核对交接件许可与提交内容，建立独立仓库。不得覆盖同名项目或把私有数据发布到公共仓库。
2. 检查 Cloudflare 目标账户和 thewyj.uk 区域，确保 thewyj-play 资源名及 play 子域未被占用。使用 [Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/routing/single-page-application/) 托管 dist，SPA 回退 index.html；本阶段无需对局服务器。wrangler.jsonc 未写入任何域名路由、数据库或账户信息。
3. [本地工作流](../.github/workflows/local-v1.yml) 在 PR、主分支和手动触发时执行测试。仅 main 且 PLAY_RELEASE_ENABLED=true 时允许使用 play-production 环境的专用凭据发布本次已测产物。仅使用最小范围的部署令牌。远程工作流需在建库后实跑，参见 [Cloudflare CI 文档](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/)。
4. 先部署独立的有效目标，验证临时地址和资源哈希，再添加唯一自定义域名 play.thewyj.uk。不得覆盖已有记录。记录部署版本、DNS 变更和 HTTPS 证书状态。验证全部六条路径、资源、更新缓存、断网与三款完整对局，核对其他域名配置无差异。故障时恢复上个已验证静态版本，首发失败仅撤销本项目新增绑定和资源。

## 未来联机

规则与计分位于 src 的游戏模块，策略在 *AI.js，session.js 管理本地会话与动作，transport.js 实现本地版本检查及按座位投影，view.js 与 replay.js 负责显示。当前 UI 仍可在本机读到完整引擎，向联机过渡时还需补齐只读视图接口。

- 由 Worker 校验登录、邀请码和匹配准入。每个私人或匹配房间对应一个 Durable Object。以连接身份确定座位，服务端洗牌，按序执行动作、判定合法性和结算。
- WebSocket 请求附房间、局号、操作 ID 和期望序号，重复请求复用回执。只推送按座位裁剪的手牌与公开事件，绝不发送其他暗牌、牌山、随机种子或隐藏指示牌。
- 重连时重新验证座位和会话版本，按事件序号增量补发或下发裁剪快照。倒计时、掉线托管和销毁由房间控制。D1 仅按明确保留规则存房间索引与授权后的结果。
- 联机开发起点需先定义隐私、断线超时、邀请过期、重放与跨客户端一致性测试。目前没有上线这些服务或显示任何虚假在线数据。
