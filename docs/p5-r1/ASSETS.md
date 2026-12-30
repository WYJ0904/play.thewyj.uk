# 闲局 P5-R1 素材及依赖清单

| 内容 | 来源与范围 | 许可或使用说明 |
| --- | --- | --- |
| 设计参考 | [VoltAgent 规范原件](DESIGN.md) 与[冻结记录](IMPLEMENTATION.md) | [MIT](LICENSE-design.txt)，按原字节保留。上游里的商业字体、图片、图标和商标不随游戏使用 |
| 日麻印花 | [FluffyStuff · 37 种](tiles.md) | [原许可](../../src/art/tiles/LICENSE.md)指明公有领域及 CC0。矢量印花处理后内嵌，牌体与桌面由项目绘制 |
| 宫廷牌 | [Adrian Kennard · 12 张双向人物](deck.md) | [CC0 1.0](../../src/art/deck/CC0-1.0.txt)，保留所用原图。未引入牌组生成工具 |
| 原创绘制 | [点数牌、两张 Joker、牌背](deck.md)、[九档筹码](cards.md)、牌桌、实体材质、品牌和菜单图标 | 项目原有或本轮绘制。本机系统字体，不分发字库 |
| 声音 | [4 日语、8 普通话、17 组实体接触音](audio.md)，原版 [lounge.mp3 与旧短音包](../INTEGRATION_LICENSES.md) | 语音、拟音和器乐均由 OpenAI Sound 合成。没有输入真人声纹或外部曲目。根据[使用条款](https://openai.com/policies/terms-of-use/)及[服务条款](https://openai.com/policies/service-terms/)保留 AI 合成标识，不主张排他性。账号所适用的公开发行条件仍需发行前复核 |
| 日麻计分 | @kobalab/majiang-core 1.4.1 | [MIT 与原署名](../MAJIANG-LICENSE.txt)，保留在离线页面与 dist 许可文件 |
| 构建与验证工具 | [依赖锁](../../package-lock.json)中原有 esbuild、Playwright、Prettier，另用本机 FFmpeg、FFprobe 做录制、封装和验证 | 未新增运行依赖或打包这些工具的可执行文件。SVGO 仅在制作日麻矢量图时使用 |

原许可限各自标注内容。未对项目整体授予新的开源许可。私人声线引用、续作文件、临时原始录制缓存和浏览器配置不随包提供。
