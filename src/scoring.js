"use strict";
const {
  Shoupai,
  Util: { hule, hule_param },
  rule: makeRule,
} = require("@kobalab/majiang-core");
const rule = makeRule({
  ダブル役満あり: false,
  最大同時和了数: 3,
  カンドラ後乗せ: false,
  延長戦方式: 0,
});
const names = {
  門前清自摸和: "门前清自摸和",
  二盃口: "二杯口",
  一盃口: "一杯口",
  七対子: "七对子",
  槍槓: "抢杠",
  一発: "一发",
  ダブル立直: "双立直",
  嶺上開花: "岭上开花",
  ドラ: "宝牌",
  赤ドラ: "赤宝牌",
  裏ドラ: "里宝牌",
  国士無双: "国士无双",
  混老頭: "混老头",
  一気通貫: "一气通贯",
  対々和: "对对和",
  三色同順: "三色同顺",
  九蓮宝燈: "九莲宝灯",
};
const type = (x) => x.t ?? x;
function code(x) {
  const t = type(x);
  return "mpsz"[Math.floor(t / 9)] + (x.red ? 0 : (t % 9) + 1);
}
const dir = (from, i) => ["", "+", "=", "-"][(from - i + 4) % 4];
function group(m, i) {
  const called = m.tiles[0],
    sorted = [...m.tiles];
  if (m.kind === "seq") sorted.sort((a, b) => a.t - b.t);
  else if (m.open) sorted.splice(2, 0, sorted.shift());
  return (
    code(called)[0] +
    sorted
      .map((x) => code(x)[1] + (x === called && m.open ? dir(m.from, i) : ""))
      .join("")
  );
}
function previous(t) {
  return t < 27
    ? t % 9
      ? t - 1
      : t + 8
    : t === 27
      ? 30
      : t === 31
        ? 33
        : t - 1;
}
function scoreMah(hand, melds, win, c = {}) {
  const own = [...hand],
    idx = own.includes(win)
      ? own.indexOf(win)
      : own.findIndex((x) => type(x) === type(win));
  if (idx < 0) return null;
  own.splice(idx, 1);
  const i = c.i ?? 0,
    seat = (c.seat ?? 28) - 27;
  const str = [
    own.map(code).join("") + (c.tsumo ? code(win) : ""),
    ...melds.map((m) => group(m, i)),
  ].join(",");
  const sp = Shoupai.fromString(str);
  if (sp._fulou.length !== melds.length) throw Error("副露编码错误 " + str);
  const result = hule(
    sp,
    c.tsumo ? null : code(win) + (dir(c.from, i) || "+"),
    hule_param({
      rule,
      menfeng: seat,
      zhuangfeng: (c.wind ?? 27) - 27,
      lizhi: c.riichi ? (c.double ? 2 : 1) : 0,
      yifa: !!c.ippatsu,
      lingshang: c.rinshan && c.tsumo,
      qianggang: c.chankan,
      haidi: c.last && !c.rinshan && !c.chankan ? (c.tsumo ? 1 : 2) : 0,
      tianhu: c.firstDraw && c.tsumo ? (seat === 0 ? 1 : 2) : 0,
      baopai: (c.dora || []).map((t) => code(previous(t))),
      fubaopai: c.riichi ? (c.ura || []).map((t) => code(previous(t))) : null,
    }),
  );
  if (!result?.defen) return null;
  const {
    damanguan: yakuman = 0,
    fu = 0,
    fanshu: han = 13 * yakuman,
    fenpei,
  } = result;
  const base = yakuman
    ? 8000 * yakuman
    : han >= 13
      ? 8000
      : han >= 11
        ? 6000
        : han >= 8
          ? 4000
          : han >= 6
            ? 3000
            : han >= 5
              ? 2000
              : Math.min(2000, fu * 2 ** (han + 2));
  const ceil = (x) => Math.ceil(x / 100) * 100;
  return {
    yaku: result.hupai.map((h) => ({
      name: names[h.name] || h.name,
      han: typeof h.fanshu === "number" ? h.fanshu : 13 * h.fanshu.length,
    })),
    han,
    fu,
    base,
    yakuman,
    fenpei,
    ron: ceil(base * (seat === 0 ? 6 : 4)),
    tsumo: [ceil(base * (seat === 0 ? 2 : 1)), ceil(base * 2)],
  };
}
module.exports = { scoreMah };
