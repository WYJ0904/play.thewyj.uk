# Round 闲局 V1.5 使用与分发说明

原始本地引擎及测试由委托方提供，见[交接来源记录](docs/REFERENCES.md)。交接件和仓库根目录均未指定开源许可证。本次授权覆盖在现有公开仓库管理完整源码和本地游戏静态构建的上线。网站提供静态客户端和同源联机接口，浏览器会获得内嵌的游戏脚本和音频。本文没有授予整个项目、源码或素材新的开源许可。

## 运行时软件与图形

- 邀请二维码使用 [qrcode-generator 2.0.4](https://github.com/kazuhikoarase/qrcode-generator)，Copyright (c) 2009 Kazuhiko Arase，MIT 声明与正文嵌入 HTML，生成过程不访问外部服务。安装图标由原始 [Round 标志](assets/branding/round-logo.svg) 等比栅格化。
- 日麻计分使用 @kobalab/majiang-core 1.4.1。保留 Copyright (c) 2021 Satoshi Kobayashi 和 [MIT 全文](docs/MAJIANG-LICENSE.txt)，同时写入离线 HTML 与 LICENSE-majiang.txt。
- 37 个日麻牌面图案取自 FluffyStuff 的 Regular 版。[作者声明](https://github.com/FluffyStuff/riichi-mahjong-tiles/blob/26e127ba2117f45cdce5ea0225748cc0cfad3169/LICENSE.md)将作品置于公有领域。保留[原声明](src/art/tiles/LICENSE.md)及[来源和处理步骤](docs/p5-r1/tiles.md)。
- 12 张宫廷牌采用 [Adrian Kennard 的图案](https://www.me.uk/cards/)，适用 [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)。保留[许可全文](src/art/deck/CC0-1.0.txt)和[原图摘要](docs/p5-r1/deck.md)。未分发其生成工具。
- 菜单与交互参考 VoltAgent 的设计文档，保留[原件](docs/p5-r1/DESIGN.md)和 [MIT 许可](docs/p5-r1/LICENSE-design.txt)。游戏不分发其商标、商业字库、品牌图像或图标。其他原创牌面、桌面和筹码见[素材说明](docs/p5-r1/ASSETS.md)。

## AI 合成声音

玩家语音由 OpenAI Sound 合成。玩家及接收者须保留 AI 来源标识，传播时须清楚说明语音由 AI 合成。禁止故意移除或篡改来源标识。未经本人明确同意及必要授权，不得仿制任何人的声音。合成输出可能与其他输出相似，不承诺排他性。参见 [OpenAI 使用条款的 Content 一节](https://openai.com/policies/terms-of-use/)及[服务条款的 Prompt-to-Voice 一节](https://openai.com/policies/service-terms/)。这些引用无法验证任何单独签订的账户合同。

- [P3 音乐及原音包](docs/p3/AUDIO.md)、[旧音包变更](docs/INTEGRATION_LICENSES.md)和 [P5-R1 的实体拟音](docs/p5-r1/fx.md)均有制作记录。原记录使用 Sound，未使用语音对话录音。旧短音包保留用于实体音效回退。
- [P5-R1 语音档案](docs/p5-r1/audio.md)描述历史素材。发行候选实际嵌入的声音文件、切片索引及数量以本次构建校验记录为准。Sound 私人声线引用、生成凭据与续作文件不随项目分发。

## 构建与验证

[依赖锁](package-lock.json)固定包版本和完整性。esbuild 0.28.1 及平台包、Prettier 3.10.3 使用 MIT。Playwright 及其 core 1.65.2 使用 Apache-2.0。Node、Chromium、FFmpeg 和上述开发工具均不随网站分发。

在干净检出目录以 Node 24.18.1 依次运行 `npm ci`、`npm run build`、`node qa/verify-release.js`。校验程序仅向标准输出写入 JSON，包含版本、Git 提交、锁文件摘要、声音及构建文件的 SHA-256、Service Worker 缓存版本。无 Git 元数据时提交为 null。程序比对许可、已确认的拟音和音乐、内嵌音频、PWA 资源摘要及分发文件白名单。它不能评价配音听感或证明版权归属。

GitHub Actions 使用只读权限运行回归并核对干净重建。手动运行勾选 extended 可追加每款 1000 局模拟和 240 秒轮桌，不代替正式全量验收。CI 产物中仅 dist 目录用作静态资源，同时需从同一提交构建联机服务和 Pages Functions。其余测试日志与构建清单随公开 CI 供核验，不部署到站点。正式发布须先比对 CI、已验收的本地构建及预览各文件摘要。
