# 参考设计与依赖

## FreeBoardGames.org

阅读 [在线大厅](https://www.freeboardgames.org/) 和 [游戏入口](https://www.freeboardgames.org/en/play/hangman)，分析 [源码快照 41a0077](https://github.com/freeboardgames/FreeBoardGames.org/tree/41a0077b7e76c1050b28f67537f00705a9095ed5) 的目录树和下列组件。仅作交互和工程设计参考，未复制代码、图标、缩略图、文案或品牌，未创建线上房间。

| 区域 | 上游结构和交互 | 本项目决定 |
| --- | --- | --- |
| 工程组织 | web/src/pages 处理路由，infra 提供通用能力，games、gamesShared 放游戏和共享组件。common/gql 约定服务契约。另有 Android、CLI、Helm、Docker 和 v2 的 fbg-web、fbg-games、fbg-bgio 分支结构 | 独立游戏引擎，使用小型模块和单页构建。未携带服务端和容器栈 |
| 目录 | home/Home 组合 Header、GamesList、LobbyCarousel。列表支持过滤、开发态区分、搜索和弹性换行，卡片宽度约 300–380px。v2 的 GameCard 使用摘要与独立缩略图 | session.modes 管理三个入口。宽屏并排，窄屏横向海报竖排。仅三款免搜索，不显示空房间和人数 |
| 玩法选择 | GameInfo 有说明列与模式选择列，GameModePicker 按游戏定义生成选项，在线场景再要求昵称与建房 | 大厅选难度，进入独立路由选择局制、人数、叫牌模式。长规则折叠，桌内可随时查看 |
| 对局 | AIOrLocalGame 按游戏代码加载，Game 将 AI 与游戏配置交给 boardgame.io Client，GameBoardWrapper、GameLayout 负责全屏棋盘、菜单、结束和连接丢失状态 | 纯本地命令、可恢复会话、牌桌布局、结算和复盘分离。角色和公共牌随游戏变化，设置与回放共用 |
| 多人 | fbg-server/src/rooms 管理创建、成员、座位、房主权限和发布订阅。match 在事务中形成对局与成员关系，关联 boardgame.io 对局，客户端按座位拿凭据 | V1 只提供本地版本校验和可见视图投影。服务端权威与房间鉴权留至下一阶段 |

## 日本麻将

评估 [Majiang](https://github.com/kobalab/Majiang)、[majiang-core](https://github.com/kobalab/majiang-core) 及 [majiang-ai](https://github.com/kobalab/majiang-ai)。选用核心库的 Shoupai、rule 和 Util.hule。scoring.js 将牌张、赤五、鸣牌来源、场风、自风、指示牌与和牌方式编码，按相对座次将支付映射回本桌。现有输入模型、可注入随机源和三档策略保留，未引入上游 AI 的整套牌局通知模型，也未复用上游界面素材或音效。适配层和对局流程仍需独立验证。

## 来源与许可

| 材料 | 用途与许可 |
| --- | --- |
| 用户提供的交接 ZIP 和说明 | 初始引擎和测试。原包未附独立开源许可，保留原件。项目尚未选择对外开源许可证 |
| FreeBoardGames.org | AGPL-3.0，仅设计参考。[上游许可](https://github.com/freeboardgames/FreeBoardGames.org/blob/master/LICENSE) |
| @kobalab/majiang-core 1.4.1 | 唯一运行时 npm 依赖，MIT，Copyright (c) 2021 Satoshi Kobayashi。[完整许可](MAJIANG-LICENSE.txt) 同时嵌入 HTML 并随构建提供 |
| esbuild 0.28.1 与平台二进制、Prettier 3.10.3 | MIT，开发构建或格式化用 |
| Playwright / playwright-core 1.65.2 | Apache-2.0，仅测试。可选 fsevents 为 MIT。版本和完整性摘要见 package-lock.json |
| Chromium、FFmpeg、Android SDK / 系统 WebView、JBR | 仅本机测试工具，未分发程序或系统镜像 |
| 原创海报、牌面、符号 | 海报为本次专门生成的插画。牌面、品牌图形和交互由项目代码绘制，使用系统字体。音效由浏览器合成短提示音，无背景音乐 |

未使用外部 CDN、付费 API 或模型决策。发布前应一并核对实际仓库可见性、原始引擎授权及届时新增的依赖。
