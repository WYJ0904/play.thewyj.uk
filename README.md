# 闲局 Xianju V1.0

[正式站入口](https://play.thewyj.uk) · [持续集成](https://github.com/WYJ0904/play.thewyj.uk/actions) · [发布与回滚](docs/RELEASE.md) · [素材与许可](NOTICE.md)

闲局是单人离线棋牌。对手使用本地算法，牌局、设置、战绩和复盘都在浏览器中处理。无需账号、在线模型或外部资源。积分和筹码仅供游戏使用，无法兑换。

| 牌桌 | 模式 | 课程 |
| --- | --- | ---: |
| 四人日本立直麻将 | 东风、半庄 | 42 |
| 2–6 人德州扑克 | 休闲、淘汰赛 | 30 |
| 三人斗地主 | 叫分、抢地主 | 26 |

每桌可选简单、普通、困难，以及稳健、均衡、进攻。档位是算法设置，不能保证每种玩法和身份的胜率严格递增。设置中可以单独调节实体音效、AI 合成语音和背景音乐。

## 在本地运行

用 Node 24.18.1 和仓库锁文件构建。

```sh
npm ci
npm run build
node qa/verify-release.js
node serve.js
```

打开 http://127.0.0.1:4173/ 。也可双击 dist/index.html 无网运行。HTTPS 站或本机回环地址在首次完整加载且 Service Worker 缓存成功后可断网重开。安装请使用浏览器菜单里的安装应用或添加到主屏幕。

**请在原浏览器、原地址继续旧牌局。** file、本地回环、预览与正式域名的存储相互独立。浏览器可能按文件路径进一步隔离本地档案。旧档不会自动迁入网站。隐私模式、清除站点数据、浏览器回收存储均可能影响保存。升级与回滚均保留 IndexedDB。

## 验证与维护

- 基础回归可用 `npm test`。浏览器测试需要 `npx playwright install chromium`。实际命令见 [Actions 工作流](.github/workflows/local-v1.yml)。
- [正式验收工具](qa/README.md) · [规则覆盖](qa/RULE-COVERAGE.md) · [恢复测试](qa/RECOVERY.md) · [手机自测](qa/DEVICE.md) · [语音词表](docs/VOICES.md)。
- 旧里程碑文档和结果记录各自版本的状态。当前发布以版本标签、CI 运行、独立验收报告和部署回执为准。请勿把旧录屏作为新版验收证据。
- 代码公开供查阅，项目未授予整体开源许可证。品牌图标保留在 [assets/branding/round-logo.svg](assets/branding/round-logo.svg)。依赖与素材各自的许可见 [NOTICE.md](NOTICE.md)。
