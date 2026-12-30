# 闲局 V1.0 规则与动作核验索引

本页记录断言、样本和证据位置。实际通过状态以同一候选的 `summary.json`、对应子日志及浏览器专项结果为准。仅运行一部分时，其他项保持待测。完整入口为 `node qa/run.js full --serial`。下表的 `evidence/` 相对于该次执行目录。保留失败目录，修复后另起一次执行。

## 样本及策略边界

| 范围 | 入口和证据 | 口径 |
|---|---|---|
| 原有兼容回归 | `tests/rules.js`、`tests/tables.js`、`card-table-handoff/tests/smoke.js`、`tests/smoke.js`、`tests/sim.js` | 35 条规则、6 条牌桌、两套各 300 局冒烟。旧模拟每款 1000 局，含本座混合输入和旧对手，见 `evidence/simulation.json` |
| P4 独立单局 | `qa/matches.js`、`qa/p4-rounds.js`，`evidence/p4-{mah,poker,dd}.jsonl` | 每款 1–1000 种子，每局最多 600 步。简单、普通、困难各 333、334、333 局，三种打法轮换。日麻东风、半庄分别首局 500，德州休闲 2–6 人各 200 手，斗地主叫分、叫抢各 500 次完整结算，无人叫重发计入同一次 |
| 日麻整场 | `qa/matches.js`，`matches.log` 与 `evidence/p4-{east,south}.jsonl` | P4 东风、半庄各 100 场。每场保留种子、档位、打法、局数、终分、席位排序与负分结束标记。另保留旧引擎各 100 场 |
| 淘汰锦标赛 | `qa/tournament.js`，`tournament.log` 与 `evidence/p4-tournament-{2,3,4,5,6}.jsonl` | P4 每个人数 100 场。逐场记录手数、最后盲级、冠军和全部名次。另保留相同样本量的旧策略赛事 |
| 隔离 | `qa/privacy.js`，`privacyAll.log` | 两种局面、全部席位、三档、每格 20 对。日麻 480、德州 720、斗地主 360 对。额外小样不可重复相加 |

独立单局和整场使用有交集的种子，禁止合并为独立样本。P4 组按实际 `create → project → decide → errorFor → apply → invariant` 调用链驱动全部座位。使用各档默认节点预算，保留裁判自动响应。Worker 实时排队、浏览器时限、性能及打法强弱另行测量。P4 单局和整场共用同一桌级档位与打法，只验证规则推进。强度结论单独查阅配对留出组。

## 逐项断言

| 编号 | 关注点 | 对应脚本与证据 |
|---|---|---|
| R1 | 每步行动权、合法输入、退出及终盘拒绝行动 | `qa/p4-rounds.js`、`qa/common.js`、`qa/contracts.js`、`tests/p4/core.js` |
| R2 | 同一命令去重、同 ID 异文、旧修订和控制者拒绝，错误 Worker 回包、超时、取消与合法保底 | `qa/worker.js` 区分旧协议与 ticket/view/options。另查 `tests/p4/core.js`、`tests/integration/runner.js`、`qa/fault.js` |
| R3 | 遮挡信息、旁观、匿名背面、暗牌换位、拒读、提示不干扰下一局 | `qa/privacy.js` 与 `tests/p4/core.js`。六种模式下 `qa/contracts.js` 比较 0/1/10 次提示后的行动、结算、下一手及余牌，含王牌和底牌。`tests/integration/facts.js`、`tests/integration/history.js` 核公开、个人回放 |
| R4 | 正常、快速、关闭三档终态 | `tests/integration/speeds.js` 用同一起点执行三种速度。轨迹与重复播放另见 `tests/p3/unit.js`、`tests/integration/timeline.js` |
| M1 | 摸切、手切、吃碰、立直宣言与交棒、食替、鸣牌优先级、振听 | `tests/rules.js`、`tests/r1/mah.js`、`tests/integration/facts.js`、`tests/integration/timeline.js` 与 `qa/cases.js` |
| M2 | 明杠、暗杠、加杠、抢杠、过和、岭上、途中及荒牌流局 | 下方六套正式裁判夹具。另有 `qa/cases.js` 四风连打正反例、四家立直、四杠分属与单家例外，`tests/rules.js` 九种九牌与流局满贯 |
| M3 | 荣和、自摸、符番、役满、包牌、赤五、表里宝、立直棒、连庄及本场 | `tests/rules.js`、`qa/cases.js`、`tests/integration/facts.js`。牌例断言不覆盖所有可能役种组合 |
| M4 | 唯一性、点数和供托、负分、终局及顺位 | `qa/matches.js`、`qa/p4-rounds.js`。逐步总计 100000 点，终场余棒结清。杠后引擎不保留补入王牌的未知牌，校验留存实体数为 136 减杠数，已被鸣的河牌不重复计。按终分排序，同分保留席序，核对本座战绩名次 |
| T1 | 单挑与多人庄盲、短盲、轮庄、翻前到河牌、烧牌、过跟下注加注全下弃牌 | `qa/cases.js`、`tests/rules.js`、`tests/p4/tournament.js`、`tests/integration/facts.js` 及 `tests/integration/timeline.js`。引擎以 call 表示过牌或跟注，以 raise 表示下注或加注至总额 |
| T2 | 累计短全下差一与恰满、可争池、主池、两层边池、退款、平局和奇数筹码 | `tests/rules.js`、`qa/cases.js`、`tests/p4/core.js`、`tests/integration/facts.js`。独立牌力判定由 `qa/oracle.js` 每组枚举 21 种五张组合，核对 10000 组七张手牌 |
| T3 | 升盲、淘汰、跳过空座、同手排名、冠军、禁止赛事补分 | `qa/tournament.js`、`tests/p4/tournament.js`。每手核实付和名次，逐步筹码加未派池等于初始总额，剩余牌张排除已烧牌。仅冠军持有全部筹码，重复开局拒绝 |
| T4 | 中断续赛、本人出局观战和复盘、休闲与比赛分类 | `tests/integration/journeys.js`、`tests/integration/history.js`、`tests/p4/core.js` 以及存档矩阵。单独的自动赛事不计为浏览器续赛证据 |
| D1 | 叫分、叫抢、反抢、全过重发、17/20 张、底牌时序及 54 张守恒 | `qa/cases.js` 枚举首叫轮换和全部路径。`tests/integration/facts.js`、`qa/p4-rounds.js` 验证合法选择、重发和归属。底牌归地主后只计一次，累计已出牌与各家余牌共同核验实体 ID |
| D2 | 14 型、附件边界、飞机、合法压制、农民协作、两过后领出 | `tests/rules.js`、`qa/cases.js`、`tests/p4/ranks.js`、`tests/p4/core.js` 与 `tests/integration/facts.js`，包括 14 张子集对照及 20 张 358 类压力牌例 |
| D3 | 炸弹和王炸连乘、春天反春天、倍率结算 | `qa/cases.js`、`tests/rules.js`、`qa/p4-rounds.js` 核对地主及两位农民的分差与总分零和 |

## 日麻罕见动作

`qa/cases.js` 引入 `qa/rare-mah.js` 和共享的 `qa/chankan.js`。固定开局种子，仅向 P4 正式桌提交合法指令，不修改手牌、牌山、计分或引擎状态。每次提交都经过座位投影、桌面布局、事件时间线和 P3 轨迹编译。证据 `evidence/rare-mah.json` 保存指令、触发修订、源事件、轨迹、音频提示时间及中点姿势。该文件反映确定性夹具和程序采样，不能替代随机实录、页面实际帧率或听感。

| 种子 | 输入与分支 | 预期事件 |
|---|---|---|
| 63 | 开局暗杠 | 暗杠、指示牌、岭上摸牌 |
| 10 | 摸切并在有大明杠时响应 | 四张进入副露、指示牌、岭上摸牌 |
| 60 | 首巡依次舍出 112、113、114、115 | 第四张后四风连打，余 66 张，结算 |
| 1 | 摸切，响应过 | 余 0 张，荒牌流局，结算 |
| 106 | 进攻打法固定合法序列，第 63 步加杠，本座第 64 步荣和 | 抢杠窗口仅展示已宣告的牌。荣和后直接结算，禁止补牌和新增指示牌 |
| 106 | 同一序列，第 64 步过和 | 加杠从宣告终点继续，翻指示牌后由对方摸岭上牌，背面保持匿名 |

三种实际完成的杠均校验第一张岭上牌的墙位为 `w134`。每段轨迹检查中点数值和落位，重复编译同一批次不得再产生轨迹。
