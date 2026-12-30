# P4 接口与统一整合清单

入口在 [src/p4](../../src/p4)。基线三套引擎导出不变。仅原 landlord.js 多一个可选的 ddCandidates(cards, prev, byRank) 参数，省略时仍按实体返回。适配器使用真实引擎判定，所有状态均在本机。

## 最小调用

```js
const { table, restore } = require("./src/p4/table")
const { decide } = require("./src/p4/decision")
const { openStore, slotFor } = require("./src/p4/store")
const db = await openStore()
const opt = { game: "poker", mode: "tournament", n: 2, difficulty: "normal", style: "balanced" }
const prior = await db.load(slotFor(opt))
const t = prior?.table ?? table(opt)
if (!t.view().done && t.view().turn === 0) {
  const hint = await t.decide(decide)
  // 仅演示。正式交互须等用户选牌和确认。
  t.submit(t.command(hint.action))
}
await db.save(t)
const copy = restore(t.checkpoint())
```

以上为异步函数体。页面使用 runner.request 取代同步 decide。Worker 打包和运行参考 [build.js](../../tests/p4/build.js) 和 [demo.js](../../tests/p4/demo.js)。

| 对象 | 约定 |
|---|---|
| Table | table({game,mode,n,difficulty,style})。mah 为 east / south，poker 为 cash / tournament，dd 为 bid / rob。难度 easy / normal / hard 和打法 safe / balanced / attack 每桌固化。测试可指定 seed 和唯一 matchId，正常开桌自动生成。座号从 0 开始，本人固定为 0。finished 表示赛事或日麻整场已结束。 |
| Command | t.command({type,arg},commandId?) 加上 matchId、handId、expectedRevision、seat。t.submit 校验本人控制权、修订号、动作和引擎结果。保持原命令重试返回 duplicate 和原 revision，同 ID 换内容、非法及过期命令报错。结算后 seat 为 -1，next 开下一手。连庄和无人叫重发均递增 handId。 |
| SeatView | t.view() 提供本座副本，非本人回合 legal 为 null。project 仅供裁判按当前席给算法构造副本。仅本人手牌、对手张数、公开桌面与本人合法动作。多人摊牌只展示仍在局者。日麻荣和窗口不传评分、其他赢家或里宝，暗手仅有数量。 |
| Decision | t.decide(run,limits) 在本人回合只返回建议、reason、info、请求和版本，在其他席自动验证后提交，返回 revision 和公开事件。仅可信策略运行器可传作 run。撤销或迟到返回 null。调用 t.cancel() 作废请求，并调用 runner.cancel() 终止实际 Worker。每页一个运行器，异常、非法结果或默认 1500 ms 超时返回保底合法动作。 |
| Event | 每次提交可返回多条公开事实，键为 matchId、handId、revision、index。牌谱按命令帧保存，含发牌、动作、鸣牌、揭牌、分池、退款、淘汰和结算等。全下连续揭牌可在同一帧包含多街事件。帧不是动画时钟，烧牌和未发牌无牌值。 |
| Checkpoint | 私有 schemaVersion 2，rulesVersion 和 strategyVersion 均为 1，engineVersion 为 592c6ae-p4。包含初始种子、配置、顺序命令、游标及状态校验。重放命令重建随机流、手牌、响应窗口、待行动集合及牌谱。禁止将 checkpoint、原始引擎或私有归档传给算法、界面或公开导出。 |

动作均以 type 选择，参数放 arg。日麻 discard / riichi 使用实体 ID，ankan / kakan 使用牌种，respond 使用选项下标、ron 或 pass，另有 tsumo、abort。德州为 call（含过牌）、fold、raise（整数目标）。斗地主为 bid（合法数字）、play（本人不重复实体 ID 数组）、pass。errorFor(view,action) 返回空串或中文原因，最终由裁判判定。tutorial(game) 提供 view、answer、hint、skip、repeat、exit，不持有正式桌和存储句柄。

## 算法预算与可见性

- decide(view,{difficulty,style,nodes,ms,signal}) 使用固定节点或样本上限。默认日麻 16 / 480 / 600，德州 16 / 48 / 128，斗地主 400 / 600 / 1600。used、stop 记录实际用量及截断原因。同步 ms 与 signal 在计算节点间检查，枚举或单次向听计算中途需用 Worker 终止。节点为零时直接回退。Worker 外层超时与同步预算分开，页面退出不提交回退动作。
- 日麻保留引擎向听、和牌与计分。简单档看向听和连接，普通档评估一向听以内有效张与役牌方向，困难档扩展到二向听并以无里宝的假设荣和检查听口。逐家估算现物、筋、字牌剩余和庄家风险，结合点差、巡目和打法权衡。有效牌是公开剩余上限，风险是启发式。自动鸣牌沿用原裁判优先级和门清倾向，先按该席可见信息筛选。仍沿用基线赤五消费顺序。
- 德州从本人底牌和已发公共牌重建未知集合，按公开牌面确定抽样流。平局计份额，弃牌投入留池，按本人跟齐上限裁切各层，以仍能跟进的席位作竞争估计。普通档加入位置与有效筹码，困难档按本街公开投注、候选强牌和再加注压力加权。权益为估算值，不保证准确预测对手范围。
- 斗地主保留双王作四带二单附件、飞机单翼同点但不拆主体、带对异点、裸连三优先的现桌规。先试整手，点数等价类只评分一次，普通档考虑公开出牌、拆组及报单报双，困难档在 12 张以内按点数向量缓存拆手搜索，并考虑地主、队友顺序。打法影响叫牌与炸弹代价。手数是预算内估计。

## 保存与统计

- IndexedDB 库 xianju.p4。active 槽 mah、dd、poker/cash、poker/tournament。新桌替换既有槽须显式 save(t,{replace:true})。普通保存按加载时令牌防过期覆盖，等待事务完成才显示已保存。失败保留内存局及上次可读版本。load(slot) 可返回 null 或 {table,recovered,revision}。损坏时尝试上一份，结算边界备份同一已结算版本，双坏抛错并保留原数据。长局恢复成本随命令数增长，超过 50000 步或序列化长度 8000000 字符拒绝写入，保留前档。校验值用于发现误损坏，本机有开发者权限者可检查私有状态。
- active、history、results 在同一事务写入。每手唯一键 matchId/handId，整场 matchId/match。db.records() 返回个人结果，db.stats(filter) 按规则版本、模式、难度、打法、统计单位与身份分组。日麻单局按和牌，放铳一炮多响只计一次，整场按顺位第一。德州按有底牌且净赢计算手牌胜率，盲注不算主动入池，补分不算净赢，赛事另计名次及冠军率。斗地主按身份和所属方胜负，重发不计。无样本返回空组。
- t.replay() 和 db.replay("局号/手号") 默认只读公开帧，第二种可传第二参数 true 看本人牌，第一种传 true。以 length 和 at(index) 走步，返回独立副本。本人提前出局的后续手号仍可按键回看，不计为本人参战。
- readSettings / writeSettings 保存难度、打法、动效、辅助和三路音量。migrate(sessionStorage) 仅显式导入可验证的旧版设置，不覆盖已有设置。v1 缺少种子与命令，旧活动桌和旧牌谱保留原键，不能自动续入 P4。clear() 清空 P4 四类数据，旧键不动。浏览器拒绝持久存储时测试页明确提示仅内存。

## 统一整合时逐项核对

1. app.js、session.js 和 transport.js 统一由 Table 发命令与持久化，移除旧定时器并发推进。处理恢复失败和旧设置导入提示，禁止启动时删坏档。新赛、退出和清除需明确用户操作。
2. P2 接入 SeatView、真实盲级与实付、空座、观战和名次，隐藏牌背只能使用匿名槽。验证 P2 的四风连打和旧德州提示随机流修复后再统一规则版本，重测跨版本恢复。P4 未实现这两项修复。
3. P3 只取已提交的公开事件和本人投影，补齐动画所需细粒度时间线，避免状态副本触发二次结算。处理切桌、后台、快进和回放静音。
4. thinking.js、worker.js 和 build.js 对接 P4 独立运行器，回厅同时作废请求并终止计算。replay.js 按公开或本人权限选帧，补观战手导航。正式入口、离线缓存、真实手机与跨阶段回归留待统一整合。
