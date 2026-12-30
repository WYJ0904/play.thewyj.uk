# P2、P3、P4 独立回归

本轮在 Windows、Node 24.18.1 和 Playwright Chromium 159.0.8154.6 执行。每批从整合树复制当时的 src、tests、demo、引擎交接件和锁文件，使用本地已安装依赖，在各自目录串行运行。这样 P4 独立浏览器脚本会把截图与赛事记录写入该批次的 docs/p4，保留原分支同名文件。交付包内 evidence/branch-tests 下各批次的 summary.jsonl 记录命令、时间与退出码，files.sha256 记录输入文件摘要，verify.log 汇总样本核对。

## 合并点

首批 initial 固定在 539f1d0，即四个分支合并后、跨模块接线前。11 条命令均退出 0，单元测试跳过、取消、待办均为 0。以下原脚本分别检验旧入口、独立模块和固定样例。正式页面的对局、录屏、界面与离线验收单独记录。

| 脚本或分组 | initial 核验 | 原始文件 |
| --- | --- | --- |
| npm test | 35 条既有规则、3 条 P2 回归全部通过，含同风与异风首巡、德州多次提示。新版烟测每款 100/100 | p2-test.log |
| node --test tests/tables.js | 6/6，含牌山、摸打方向、横置副露、暗牌、事件顺序、盲位 | p2-tables.log |
| node card-table-handoff/tests/smoke.js | 交接引擎每款 100/100 | p2-handoff.log |
| npm run sim | 日麻、德州、斗地主各 1000/1000，分别 54795、10253、38794 步 | p2-sim.log、evidence/simulation.json |
| node --test tests/p3/unit.js | 17/17，含三档动效、游标、防泄露、打断、恢复和音量控制 | p3-unit.log |
| node demo/p3/build.js 与 node tests/p3/browser.js | 18/18 个离线布局，暂停、旋转、恢复、切桌、刷新、改速、声音检查通过 | p3-build.log、p3-browser.log、evidence/p3 |
| node --test tests/p4/core.js tests/p4/ranks.js tests/p4/tournament.js | 25/25，含三档三打法、视角隔离、Worker 故障、6 种模式、2–6 席赛事、三课 15 题 | p4-unit.log |
| node tests/p4/build.js 与 node tests/p4/browser.js | 三课首题、离线 Worker、日麻关闭后重开、存储故障及迁移、六人赛事第 77 步重载至第 18 手冠军、统计去重通过 | p4-browser.log、docs/p4/tournament.json |
| node tests/p4/stress.js stress.json | 20 张构造手牌各预热 5 次、测量 30 次。候选 1159→358、1196→324，分别评分 0、324 次 | p4-stress.log、stress.json |

原 sim 覆盖每款种子 1–1000，每款简单 333 局、普通 334 局、困难 333 局。0 号座位经原 move 入口，其他座位调用原 bot。日麻以单局为单位。构造手牌计时和原 bot 耗时不能推断正式页面帧率、P4 Worker 响应或真机表现。

## 整合复测

integrated 使用接线后的工作树快照，10 条复测命令均退出 0，另有两项旧档兼容试验。交接件哈希与 initial 一致，沿用本轮交接烟测，无需另计一批。原桌面规划函数移动至 tests/operation-plan.js，仅用于保留 P2 历史规划断言。正式 P3 事件转换另行验证。

- P2 原规则与两项修复共 38/38，烟测 300/300，布局及牌桌逻辑 6/6。原 sim 日麻、德州、斗地主各 1000/1000，分别 54795、10394、38794 步。按席拆分策略采样后，德州操作次数发生变化。原难度配额不变，3 组均完成种子 1000，失败数组为空。
- P3 单测 17/17、独立页 18/18 个布局场景，离线、打断、静音、切速及恢复检查通过。
- P4 专项 25/25，第 77 步恢复和六席淘汰赛通过。该次赛事第 2 手本人出局，第 18 手产生冠军。共计两条参赛手牌记录与一条整场记录，后续观战未计入本人参赛手数。两组压力牌去重及评分次数不变。用例退出码见 integrated/summary.jsonl。

### 旧版存档

使用 git archive 从 746d024 提取原 P4 的 src，独立生成测试牌局。仅访问隔离的测试数据库。种子 325，检查点与数据见 integrated/compat.log、integrated/compat-db.log。

1. compat.cjs 对原版东风、半庄、德州休闲和赛事、斗地主叫分和叫抢共 67 个检查点做 JSON 往返，整合版恢复后检查校验值、命令、游标、手牌、完场与归档数完全一致，且公开复盘首帧无本人手牌、摸入编号、发牌顺序明细、振听与合法操作字段。6 模式均通过，含东风 5 局、半庄 11 局及 18 手赛事。
2. compat-db.cjs 在离线 Chromium 同源下使用旧 P4 库为每种模式保存一局结算和下一局中途进度，重载页面后用整合库接续到第二局结束。6 种模式均从当前副本恢复，无回退。各模式的旧成绩、首局回放长度、个人与公开视角区分、难度、打法、动画、三路音量和辅助设置检查通过。反复保存后每种模式各两条手牌成绩。
3. 上述为双版本库的独立试验，未覆盖所有旧局面、来源变化或历史用户浏览器。P2 原会话缺少完整随机流和命令，仍保留原键，不能据此结论承诺自动续入该类旧局。

## 中间状态及边界

P4 事件接口切换时，临时探针曾在 events.js 已更名、table.js 仍调用旧函数的中间状态抛出 TypeError。两个文件配套后，同一六席赛事探针运行至第 205 步并产生冠军。见 transition-probe.log、transition-probe2.log。

[P4 策略报告](p4/PERFORMANCE.md) 的 compare.js 主组 3024 局和独立组 2016 局为原分支历史证据，本轮未复跑该强度实验，不能据此推断本候选版本各难度强弱。原 P3 固定事件视频仅作历史资料。本批不重录样例，不做持续轮桌或 P5 大规模验收，未操作模拟器。Galaxy S25+ 真机待测。
