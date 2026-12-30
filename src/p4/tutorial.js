"use strict";
const { ddDeck, ddClass, ddBeats } = require("../landlord");
const { counts, shapes, tileName } = require("../riichi");
const { rankName } = require("../common");
function cards(ranks) {
  const deck = ddDeck();
  return ranks.map(
    (r) =>
      deck.splice(
        deck.findIndex((c) => c.r === r),
        1,
      )[0],
  );
}
function step(title, scene, hint, options, correct, why, wrong) {
  return { title, scene, hint, options, correct, why, wrong };
}
function exercises() {
  const hand = [0, 1, 2, 3, 4, 5, 10, 11, 12, 23, 24, 25, 27, 33];
  const waits = hand.map(
    (x, i) =>
      hand.findIndex((t) => t === x) === i &&
      shapes(counts([...hand.filter((_, j) => j !== i), 27])).length > 0,
  );
  const prev = ddClass(cards([4, 4, 4, 9]));
  const dd = [
    [5, 5, 5, 6],
    [6, 6],
    [3, 3, 3, 3, 7, 8],
  ];
  return {
    mah: [
      step(
        "摸牌与舍牌",
        "手中 13 张，摸入一张西风。尚未和牌，也不鸣杠。",
        "打出一张，让手牌回到 13 张。",
        ["打西", "再摸一张"],
        0,
        "舍牌之后，其他席才有机会响应。",
        "同一巡不能连续摸牌。",
      ),
      step(
        "吃碰与役",
        "上家打出白，你手中有两张白。",
        "三张白可以组成役牌刻子。",
        ["吃白", "碰白"],
        1,
        "碰白已有一番役，副露后仍可和。",
        "字牌不能组成顺子，宝牌本身也不能成役。",
      ),
      step(
        "听牌与立直",
        hand.map(tileName).join(" ") + "。门清且点棒足够，目标单骑东。",
        "保留四组顺子和单张东，打掉多余字牌。",
        ["立直打中", "立直打东", "立直打2萬"],
        [13, 12, 1].findIndex((i) => waits[i]),
        "舍中后再来东就有雀头。立直成功须交 1000 点。",
        "检查四组顺子与雀头，打东会改听中。",
      ),
      step(
        "振听",
        "你听三萬和六萬，自己的牌河已有三萬。对家打六萬。",
        "检查全部听口，振听仍可自摸。",
        ["荣和", "过"],
        1,
        "任一听口在自己的牌河中，全部听口都不能荣和。",
        "振听限制全部荣和听口。",
      ),
      step(
        "符番与支付",
        "闲家 30 符 2 番荣和，无本场和供托。",
        "底点为 30 × 16，闲家荣和乘 4 后向上取整到百。",
        ["收 1900 点", "收 2000 点"],
        1,
        "1920 点向上取整为 2000 点，由放铳者支付。",
        "支付按百点向上取整。",
      ),
    ],
    poker: [
      step(
        "按钮与盲注",
        "单挑，按钮小盲 5，大盲 10。你是按钮。",
        "翻牌前按钮先动，已投入 5。",
        ["过牌", "再跟 5"],
        1,
        "跟到 10 后，大盲仍有行动权。",
        "尚未跟齐，不能过牌。",
      ),
      step(
        "四条街",
        "翻牌前已跟齐，翻牌发出三张，双方过牌。",
        "公共牌按 3、1、1 揭示。",
        ["发转牌", "直接摊牌"],
        0,
        "第四张是转牌，第五张是河牌。",
        "双方仍有筹码，转牌和河牌还有下注机会。",
      ),
      step(
        "加注至",
        "大盲 10，对手从 10 加注至 30，你本街投入 10。",
        "上次完整增加 20，本次至少再增加 20。",
        ["加注至 40", "加注至 50"],
        1,
        "目标总额 50，需要再投入 40。",
        "40 只比 30 多 10，未达到完整加注。",
      ),
      step(
        "短全下",
        "你从 10 加至 30，另一席全下至 38，第三席跟齐。",
        "累计增加 8，小于 20。",
        ["再加注", "跟 8"],
        1,
        "你已行动，短全下没有重开加注权。",
        "须达到完整加注的累计增量才重开。",
      ),
      step(
        "主池与淘汰",
        "三人投入 50、100、100。你只有 50，摊牌最大。",
        "你只参与每家前 50 的主池。",
        ["收 150", "收 250"],
        0,
        "其余两家争 100 的边池。赛事手末零筹码出局，不能补分。",
        "未参与的边池不能赢取。",
      ),
    ],
    dd: [
      step(
        "叫分与叫抢",
        "叫分桌已有 2 分，你想成为地主。",
        "叫分必须更高，叫抢桌则按叫、抢、反抢顺序。",
        ["叫 2 分", "叫 3 分"],
        1,
        "叫到 3 分立即成为地主，拿走三张底牌。",
        "同分不能覆盖之前的叫分。",
      ),
      step(
        "飞机附件",
        "手牌 333 444 55，选择整手牌型。",
        "两组连续三张，另带两张单翼。",
        ["飞机带单", "飞机带对"],
        ddClass(cards([3, 3, 3, 4, 4, 4, 5, 5])).type === "plane1" ? 0 : 1,
        "这张桌允许单翼同点。带对则要两组不同的对子。",
        "只有一对，不能当作两对。",
      ),
      step(
        "压制",
        "上手 444 带 9，选出可压的牌。",
        "三带一比较三张主体，需同型同长度。",
        dd.map((rs) => rs.map(rankName).join(" ")),
        dd.findIndex((rs) => ddBeats(ddClass(cards(rs)), prev)),
        "555 带 6 的主体更大。",
        "对子和四带二单都不匹配，四带二单也不算炸弹。",
      ),
      step(
        "农民配合",
        "队友刚出 A，只剩一张，地主已选 Pass。你有 2 和多张小牌。",
        "让队友重新领出最后一张。",
        ["用 2 压", "Pass"],
        1,
        "连续两家选择 Pass，上家重新领出。",
        "能压也可以让牌，压队友会拿走领出权。",
      ),
      step(
        "炸弹与春天",
        "底分 2，地主打出一次炸弹后获胜，两位农民都没出过牌。",
        "炸弹与春天各翻一倍，地主收两份。",
        ["地主得 8", "地主得 16"],
        1,
        "2 × 2 × 2 × 2 = 16，两位农民各扣 8 分。",
        "地主承担两份结算。",
      ),
    ],
  };
}
function tutorial(game) {
  const steps = exercises()[game];
  if (!Array.isArray(steps)) throw RangeError("教程");
  let index = 0,
    exited = false,
    feedback = "";
  function view() {
    const s = steps[index];
    if (exited || !s) return { exited, done: !s };
    return {
      index,
      total: steps.length,
      title: s.title,
      scene: s.scene,
      options: s.options.slice(),
      feedback,
    };
  }
  return {
    view,
    hint: () => (exited ? null : steps[index]?.hint),
    answer(i) {
      const s = steps[index];
      if (exited || !s) return false;
      const ok = i === s.correct;
      feedback = ok ? s.why : s.wrong;
      return ok;
    },
    skip() {
      if (!exited && index < steps.length) index++;
      feedback = "";
    },
    repeat() {
      if (!exited) {
        index = 0;
        feedback = "";
      }
    },
    exit() {
      exited = true;
    },
  };
}
module.exports = { tutorial };
