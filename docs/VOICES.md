# V1.0 玩家声音

4 条日语、8 条普通话均为本次独立创建的虚构声线和 AI 合成语音。项目所有者授权在 Sound 私有工作区保存新音色。使用 OpenAI Sound 的 Prompt-to-Voice 与分角色语音合成，以原创牌桌对白制作。没有输入真人录音、克隆参考、商业游戏声音或外部语音服务。每人独立合成，先作代表句试听，再按台词选取片段，裁切、短淡化、增益平衡及 32 kHz 单声道 MP3 编码。沿用固定的 12 个原创声线，未变调。C2 紧邻本人行动，使用同声线内剪接和局部保调节奏压缩以适配动作窗口。C3 四带二单和四带二对从该玩家自己的台词剪接，保留四声的「带」。未用变速或变调伪造角色。来源条件见 [NOTICE](../NOTICE.md)。

## 声线与身份

- 日麻固定演员依序 J0、J1、J2、J3。流局没有行动人，只使用 J0 的「流局」。J1 的「あと一枚だったのに」是备用感叹，J2/J3 的流局是备用语气，均不在牌桌上随机插播。
- 德州演员顺序 C7、C4、C0、C5、C6、C1。C3、C2 完成预留动作，不开放七八人桌。
- 斗地主依序 C7、C3、C2。索引 0 为本人。庄家、风位、地主、淘汰和显示方位不改变玩家索引。
- 实际分发的 142 段含日麻 24 个行动和 4 段流局相关语音、德州 48 个动作及斗地主 66 个动作（每人 14 种出牌、英文 Pass、7 种叫分和叫抢动作）。三档动画和不打断在播语音的规则延续原设计。正常动画按 Web Audio 时钟在当前动作起始的 140 ms 以内衔接台词。超过窗口不补播。快速档、极端负载或过密操作可能省略语音，关闭动画时保持静默。拟音、旧拟音回退及音乐保留原始字节。
- 试听发现孤立词有拖音、错音或换声，舍弃相应录音并从连贯台词选取。日语短词依然较短促，普通话个别跨句声色有差异，C3 王炸尾音偏平。用户听感与扬声器实测另记。词表按听到的台词记录，标点和口头语略有省略。

| 声线 | 运行时动作键与台词 |
| --- | --- |
| J0 | `chi` それチー · `pon` ポン · `kan` カン · `riichi` リーチ · `ron` ロンです · `tsumo` ツモです · `draw` 流局 |
| J1 | `chi` チー · `pon` ポン · `kan` カン · `riichi` よしリーチ · `ron` あロン · `tsumo` ツモ · `draw` あと一枚だったのに |
| J2 | `chi` チー · `pon` それポン · `kan` カン · `riichi` リーチ · `ron` ロン · `tsumo` おツモ · `draw` 流局やな |
| J3 | `chi` チー · `pon` それポン · `kan` カン · `riichi` リーチ · `ron` ロンです · `tsumo` ツモ · `draw` 流局ね |
| C0 | `fold` 这手我弃了 · `check` 我过 · `call` 嗯跟了 · `raise` 来加注 · `allin` 全下 · `bet` 我先下注 |
| C1 | `fold` 我弃牌 · `check` 我过 · `call` 那我跟 · `raise` 那我加注 · `allin` 我全下 · `bet` 我先下注吧 |
| C2 | `fold` 我弃牌 · `check` 我过 · `call` 那我跟吧 · `raise` 我再加点 · `allin` 这回全下 · `bet` 我来下注 · `bid` 叫地主 · `rob` 抢地主 · `decline` 不叫了 · `noRob` 不抢 · `bid1` 一分 · `bid2` 两分 · `bid3` 三分 · `pass` Pass · `bomb` 炸弹 · `rocket` 王炸 · `pair` 对子 · `straight` 顺子 · `pairs` 连对 · `plane` 飞机 · `single` 单张 · `triple` 三张 · `triple1` 三带一 · `triple2` 三带二 · `plane1` 飞机带单 · `plane2` 飞机带对 · `four1` 四带二单 · `four2` 四带二对 |
| C3 | `fold` 我不跟了 · `check` 我过 · `call` 那我跟了 · `raise` 来我加注 · `allin` 我全下 · `bet` 这回换我下注 · `bid` 叫地主 · `rob` 抢地主 · `decline` 不叫 · `noRob` 不抢 · `bid1` 一分吧 · `bid2` 两分 · `bid3` 三分 · `pass` Pass · `bomb` 炸弹 · `rocket` 王炸 · `pair` 对子 · `straight` 顺子 · `pairs` 连对 · `plane` 飞机 · `single` 单张 · `triple` 三张 · `triple1` 三带一 · `triple2` 三带二 · `plane1` 飞机带单 · `plane2` 飞机带对 · `four1` 四带二单 · `four2` 四带二对 |
| C4 | `fold` 不跟了 · `check` 我过 · `call` 那就跟吧 · `raise` 再加点儿 · `allin` 我全下 · `bet` 我先下注 |
| C5 | `fold` 我弃牌 · `check` 哎我过 · `call` 那我跟了 · `raise` 好加注 · `allin` 这把我全下 · `bet` 我先下注 |
| C6 | `fold` 好嘛不跟了 · `check` 我过 · `call` 那就跟嘛 · `raise` 我加注 · `allin` 我全下 · `bet` 我来下注 |
| C7 | `fold` 我不跟了 · `check` 我过 · `call` 那我跟 · `raise` 我加注 · `allin` 我全下了 · `bet` 先下注 · `bid` 叫地主 · `rob` 抢地主 · `decline` 不叫 · `noRob` 我不抢 · `bid1` 一分 · `bid2` 两分 · `bid3` 三分 · `pass` Pass · `bomb` 炸弹 · `rocket` 王炸 · `pair` 对子 · `straight` 顺子 · `pairs` 连对 · `plane` 飞机 · `single` 单张 · `triple` 三张 · `triple1` 三带一 · `triple2` 三带二 · `plane1` 飞机带单 · `plane2` 飞机带对 · `four1` 四带两单 · `four2` 四带两对 |

切片见 src/audio/ja.json、zh0.json、zh4.json，各键值为起始秒和时长秒。运行 `node qa/verify-release.js` 核对成品摘要。私有声线引用和续作数据不分发。用户交付文件 samples/clips.json 另外记录每个来源录音的摘要、剪辑位置和节奏倍率。

## 事件与防漏播

斗地主普通出牌直接映射 12 个互不合并的类型。炸弹和王炸在亮牌后的倍数事件上各报一次。叫分与叫抢分别按真实公开事件取词。Pass 保持原有合法行动和存档内部值，显示与配音改为英文。验收工具 qa/dd-voices.js 使用合法固定指令逐格取词、核对来源、记录真实音频采样和时间码。在正常动画加标准对手速度的实录中，另逐动作核对有无遗漏、错人、重复和超过 150 ms 的发声。
