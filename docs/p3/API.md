# P3 事件契约与 P2、P4 接入

P1 的 Event 和 SeatView 是设计参考。P3 只处理投影后的展示数据，不引用裁判、策略、私有快照、正式布局、旧版 motion 或人体模块。每个 matchId、游戏和观看身份单独创建实例。以下为一次指令提交后的用法，宿主负责判断当前桌是否仍有效。

```js
const {presenter, domStage} = require("./src/presentation")
const {mixer} = require("./src/audio")

// layer 为相对定位的独立物件层，paint 只绘制当前这一面
const stage = domStage(layer, paint)
const audio = mixer({load}) // load("music" | "clips") 返回 Promise<ArrayBuffer> 或 ArrayBuffer
const player = presenter({game:"poker", viewer:0, stage, audio, speed:"normal"})
player.restore(beforePieces, savedCursor) // 首次无游标时省略第二个参数
// 由用户操作调用 audio.unlock()。不要因音频失败而阻止操作。
const from = {x:120, y:70, w:50, h:72, a:0, z:6, visibility:"back"}
const to = {...from, x:275, y:135, visibility:"public", face:"Q♥"}
const event = {
  handId:3, revision:19, index:0, actor:0, kind:"Turn", visibility:"public",
  moves:[{key:"board-4", type:"card", from, to}]
}
// afterPieces 是这一批全部动作之后的可见物件全集，其中包含 board-4
const result = await player.play([event], afterPieces)
```

## 边界与参数

- `game` 取 mah、poker、dd。viewer 默认 null 只看公开信息，数字座号从 0 开始。stage 可用 DOM 实现或自备 draw(piece)、remove(key)、sync(pieces)。paint(skin,type,face) 仅在换面或换类型时调用，face 为 null 时只能绘制牌背。用 textContent 或可信静态图形，无需动态 HTML。
- `handId / revision / index` 为非负安全整数，按此顺序比较。每批严格递增，同一对象在一步中至多出现一次。已落后的游标自动过滤，拒绝同批乱序。事件 visibility 仅 public 或 self 且 actor 匹配才执行。hold 为该步结束后额外停留的非负毫秒数，默认 0。moves 数组可空。Play 可带 combo，已接 pair、triple（三带一）、straight、pairs、plane。
- `moves[]` 指定 key、type、from、to，可选 remove。key 是桌内稳定显示编号，最多 100 字符，禁止暗牌实体 ID。type 为 tile、card、chip、stick、button 或 label。from/to 均为物件中心 x、y 和正宽高 w、h，单位为宿主局部 CSS 像素。a 为顺时针角度，默认 0，z 默认为 1，opacity 为 0 至 1，默认 1。静态列表在这些字段上加 key、type。移出物件设 remove=true 并让终点透明，最终列表不再包含该项。
- 端点 visibility 默认 back。public 或 self 且 owner 等于观看者时才读取 1 至 64 字符的 face。其余一律按牌背处理。上游必须先做白名单投影，禁止向播放器发送私手、暗序、私有日志、未知结算或未来未发的牌。暗槽用独立的匿名位置。显示编号与轨迹也不能编码私有信息。不要用 DOM 先铺好未来牌面再遮盖。终态只在结束、中断或关闭时同步，翻面仅到 50% 经过侧面后绘制新面。公开结果面板须随对应步骤更新。
- `onStep({id,kind,start})` 仅供展示，id 为游标三元数组，start 为正常档相对毫秒。normal 原时长、fast 为 0.44 倍、off 直接落位且不补播。翻面音在 50%，落点在 86%，余下时间表现回弹。中断或卡顿超过 100 ms 的旧音不补发。帧请求只在播放期间存在。
- play 返回 Promise，结果为 finished、settled、duplicate、busy、cancelled、restored 或 closed。busy 的新批次未入队，宿主暂存已提交的结果，待上一批结束后再展示，不能再次提交命令。重复批次不动终态。播放数据异常应报告并从最新可信投影恢复。不要在 finally 中自动推进规则。
- `player.busy` 覆盖暂停期。pause / resume 冻结视觉时钟和音频。cancel、setSpeed 改档或 restore 会结束旧批次，直接同步已提交状态。restore(pieces, cursor) 支持相同游标换几何，拒绝旧游标。player.checkpoint 为 {handId, revision, index} 的副本，表示已接收的提交边界。刷新读取最新已提交投影与对应游标，不重播。切桌调用 destroy，离开模块另调 audio.destroy。取消或恢复后音频由下一次有效交互 unlock。演示页旋转只调整等比容器，正式布局若重排应以相同游标重新 restore。
- P4 负责命令幂等。提交前锁输入，直到校验、提交、保存和展示完成，并核对桌实例、手号、版本、弹层和活动状态。只有当前仍可操作时才放行。P3 无命令接口。重放在独立副本上用 replay:true 且不启用混音器，回退用新实例。演示页“重播”是再次试听固定素材，区别于静默牌谱。

## 事件覆盖与整合

精确毫秒、张间隔和语音键见 [动作表](../../src/presentation/plan.js)。P2 提供前后可见物件列表、中间槽位和皮肤。坐标无需遵循演示页的 1120×560。P4 在本轮只读参考提交 746d024 的 docs/p4/API.md 和 src/p4/events.js，未引入该分支。其事件不能原样传给本模块。整合时核验 matchId、按 t.view() 和提交返回的公开事实建立展示步骤，设置显式可见性。每个 revision 内按事实原序及拆分顺序生成稳定 index，另保留原事实索引供追踪。存档恢复和重放用同一映射。

| 来源 | P3 动作 | 适配注意 |
|---|---|---|
| 日麻 deal、draw、discard | Wall → Deal → Indicator，Draw、Insert、Discard、Sort | 牌山双层槽和四方朝向由 P2 提供。按真实消费顺序列 moves，右端摸入留缝。无开门资料时不可编造骰点。 |
| riichi、meld、ankan、kakan、indicator | Riichi、Deposit、Chi、Pon、OpenKan、ClosedKan、DeclareKan、AddedKan、Indicator | 立直横置后待确认才入棒。取自上家、对家、下家的牌分别放左、中、右，横置按视角给角度。暗杠两端背面，加杠叠原碰横牌。确认被抢则直接 Ron，不能产生 AddedKan、补牌或新指示。 |
| 日麻 settle、tsumo | Ron、Tsumo、Exhaustive、Settle | 仅依据公开结算与实付点棒生成赢家和分数。缺少宣告、手切、确认、流局原因时由裁判补事实，禁止猜测。 |
| 德州 deal、blinds、fold、call、raise | Shuffle、Button、Blind、HoleDeal、Fold、Check、Call、BetTo、Raise、AllIn、Collect | 区分 amount 和 to，按实付及剩余筹码选动作。弃牌不翻正，逐席发两圈，收池时保留各层归属。 |
| flop、turn、river、refund、award、eliminate、champion、settle | 每街 Burn → Flop / Turn / River，Showdown、Refund、Award、Eliminate、Champion、Settle | 同一修订内多街顺次播放。烧牌只用匿名背面。退款单列，派彩逐池按裁判给出的收款人和金额移动，平分奇数不能由动画重新算。 |
| 斗地主 deal、bid、bottom、redeal | Shuffle、Deal、Bid、Rob、Decline、RevealBottom、TakeBottom、Sort、Sweep | 按模式映射叫抢。无人叫只回收，不能揭底。对手地主收牌后一律匿名重排。 |
| play、pass、multiplier、settle | Select、Play、Pass、Sweep、Bomb、Rocket、Spring、Settle | Select 是本座临时展示，可反向传入两端取消，不能污染提交游标，使用独立选牌层。长组合总错开封顶 110 ms。两过后才收牌，倍数、春天与输赢均取公开结果。 |

可用 P2 的真实皮肤替换 demo.js 内 paint，保留命中和键盘辅助层，避免旧 motion.js 同时渲染。P4 设置 effects、voice、music 分别对应 fx、voice、music，motion 对应 speed。整合时统一到 P4 的设置存储，移除独立页的 localStorage 镜像。正式脚本需为 MP3 注册本地加载器，或显式纳入离线资源清单，参见 [独立构建](../../demo/p3/build.js)。不得把演示坐标、测试日志或录屏打入正式包。
