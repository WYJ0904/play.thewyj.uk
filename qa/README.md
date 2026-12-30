# 闲局 V1.0 · P5 本地验收工具

V1.0 正式候选按 [发布说明](../docs/RELEASE.md) 操作。全量入口额外纳入 66 个斗地主声线检查、两条连续操作、三场有声实录、R1 专项与存档恢复。先执行 npm run build，备妥 FFmpeg、FFprobe，在干净候选上测试。单独使用 node qa/dd-voices.js 可在独立目录生成三席实际播放、逐条时间码和连续叫分、叫抢的样本。自动化仅检查动作与实际信号，仍须听审。下文早期的未整合说明属于里程碑记录。

整合版请先阅读 [P5 交接和基础回归](../docs/P5_HANDOFF.md)。以下基线说明保留 0a77b67 阶段的范围。整合版在当前工作树运行，浏览器组使用各自证据目录下的独立构建。新增 `safe`、`fault`、`motion` 可单独运行，`layouts` 包含左右缺口。

本阶段仅准备工具并验证 592c6ae。正式计划书位于原工作目录上两级的「开发书/闲局-V1.0-正式版开发计划书.md」。P1 六份文档和 P1_EVIDENCE 是原工作目录中未跟踪的只读资料。独立分支 xianju/p5-qa 不复制这些资料，不含产品改动。

- [基线结果、反例与负责人](BASELINE.md)
- [覆盖矩阵与最终整合验收单](ACCEPTANCE.md)
- [性能与策略报告模板](REPORT.md)
- [Galaxy S25+ 自测与 Android 采集](DEVICE.md)

## 执行

在隔离 worktree 根目录运行。使用仓库锁文件和已有 Playwright Chromium。若新环境缺浏览器，可在装好依赖后运行本地 playwright.cmd install chromium。使用 PowerShell，检查每条命令的 $LASTEXITCODE。

```powershell
Set-Location "$HOME\.codex\worktrees\xianju-p5-qa\play"
git status -sb
npm.cmd ci --prefer-offline --no-audit --no-fund
node qa/run.js base
node qa/run.js isolation
node qa/run.js behavior
node qa/run.js probe
node qa/run.js layouts
node qa/run.js contracts
```

| 组 | 内容 |
|---|---|
| base | 原 rules、tables、交接与当前 smoke，新增规则、七取五、隔离小样、Worker、统计自检 |
| isolation | 3 档 × 全席 × 两类局面，每格 20 次有效置换，拒读代理、提示与随机流反例 |
| behavior | 每款 30 个共同牌序的首步行为诊断。独立打法缺失返回待测 |
| probe | 三桌动作、故障注入、离线与更新、采样器自检。可用 offline 或 instrument 单跑对应子集 |
| layouts | 原 layout 和 interaction，加 21 张极端局面桌面截图及 7 张分池结算。visual 单跑新增部分，dense 单跑日麻 |
| contracts | 检查整合后的座位投影、截断、超时、合法回退、提示对照。缺少 P4 入口时为待测 |

## 仅在统一整合并安排空闲窗口后运行

```powershell
node qa/run.js full --serial
```

也可分组排查。full 已去重包含下列各组和上面的全部测试，分组复测要保留原失败日志。

| 命令 | 检测 |
|---|---|
| node qa/run.js legacy --serial | 原 35+6，交接与当前各 300，三款各 1000 局，原布局、交互、两种浏览器视口和 240 秒轮桌 |
| node qa/run.js deep --serial | P4 契约、东风与半庄各 100 场、2–6 席各 100 场淘汰赛、完整暗牌对照 |
| node qa/run.js strength --serial | 200 个预留种子，分座、角色、难度、风格对照，输出 compare.json |
| node qa/run.js perf --serial | 本地算法、正常发牌帧间隔和输入、后台、1800 秒轮桌。可在有桌面的空闲环境先设 $env:P5_HEADED='1' 以验证标签页后台 |
| node qa/run.js record --serial | 1280×800，三款正常档各一局真实页面 WebM |
| node qa/run.js landscape --serial | 892×412，三款触屏模拟正常档各一局 WebM |

所有入口在 Git 公共目录独占 p5-serial.lock，按子进程串行运行。此锁只协调本工具，不能识别其他对话独立压测。确认设备空闲再启动耗时项。异常退出留下锁时先核对锁内 PID、工作目录和所属进程，禁止误停并行开发。大样本未满、脚本超时、子进程出错均失败。原 sim 在多次失败后早停的日志仍视作失败。外部 HANDS、SOAK_MS 不能把本入口样本调小。

## 读报告

每次输出到 evidence/p5/UTC时间-组名/。summary.json 记录实际 HEAD、未提交路径、环境、分项退出码、耗时、专项计数、构建 HTML 和证据 SHA-256，summary.md 链到逐项日志。evidence 子目录含浏览器数据、图片、录像及统计。工作副本中只有 dist 和忽略的证据目录会产生构建或测试文件，不上传。正式执行时应固定候选 HEAD 和锁文件，核对工作区，再归档整个运行目录。

- 0 仅代表所选组的自动断言通过。未跑的组、人工复核和用户验收保持待测。
- 1 表示失败，优先于待测。打开子日志，查看 JSON 中的 errors、error、pending 和原始断言。失败后仍采集其他独立项，构建失败终止依赖步骤。
- 2 表示存在待测或需人工复核。缺少 P4、无法触发真实后台、桌沿宽高比偏移大等情况不能转成通过。直接使用 node --test 时跳过项可能返回 0，应以本入口为准。

旧 tests/browser.js 仅在 P5 下改为串行，两端仍分别运行并收集失败。tests/soak.js 增加可比的回厅采样。tests/record.js 按需求反转旧人体断言。录屏从页面加载前开始观察，不注入牌序或引擎状态，保留发牌、有效操作、隐藏面、结算、错误和德州五张公共牌断言。德州提前弃完保留短片，沿用最多五次尝试。录屏只含页面画面，声音另验。视觉夹具使用合成快照，故障测试替换 Worker，两者均不得作为真实录像。

## 整合接口

qa/p4.js 仅查当前检出的 src/p4 下 decision、view、game、runner，赛事由 tournament.js 接入。预置三种独立风格 safe / balanced / attack 和 8 手一档。此处依据并行开发中的接口草案，只读查看过接口，没有运行其他分支。统一整合后先核对名称、盲表、档位、会话格式、DOM、Worker 及菜单。旧引擎、旧 Worker 与新决策链各自留证。新接口变化时调整测试适配层并保留语义和样本量。禁止将缺少控件、找不到场景、缺少赛事或只跑旧策略记为新功能通过。
