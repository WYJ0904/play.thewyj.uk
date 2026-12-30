"use strict";
// All coordinates and faces in this file are artificial. These examples are not game logs.
const { plan } = require("../../src/presentation/plan");
const P = (x, y, w, h, a = 0, z = 1, face = null) => ({
  x,
  y,
  w,
  h,
  a,
  z,
  ...(face === null ? { visibility: "back" } : { visibility: "public", face }),
});
const own = (p, face) => ({ ...p, visibility: "self", owner: 0, face });
const row = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));
function fixture(game) {
  const state = new Map(),
    events = [],
    names = [],
    initial = [];
  function seed(key, type, p) {
    const o = { key, type, ...p };
    initial.push(o);
    state.set(key, o);
  }
  function move(key, to, type, origin, remove = false) {
    const old = state.get(key);
    type = type || old.type;
    const from = old || origin || { ...to, opacity: 0 };
    if (remove) state.delete(key);
    else state.set(key, { key, type, ...to });
    return { key, type, from, to, remove };
  }
  function take(key, to) {
    return move(key, { ...to, opacity: 0 }, null, null, true);
  }
  function shift(key, dx, dy, angle = 0) {
    const p = state.get(key);
    return move(key, { ...p, x: p.x + dx, y: p.y + dy, a: p.a + angle });
  }
  function add(kind, title, moves, hold = 180, actor = 0, combo) {
    names.push(title);
    events.push({
      kind,
      handId: 1,
      revision: events.length + 1,
      index: 0,
      visibility: "public",
      actor,
      moves,
      hold,
      combo,
    });
  }
  function badge(text, x = 560, y = 280, w = 165) {
    return move("note", P(x, y, w, 42, 0, 300, text), "label");
  }
  function clear() {
    return take("note", { ...state.get("note"), y: state.get("note").y - 18 });
  }
  if (game === "mah") {
    const axis = (seat, u, v) =>
      [
        [560 + u, 280 + v],
        [560 + v, 280 - u],
        [560 - u, 280 - v],
        [560 - v, 280 + u],
      ][seat];
    const tile = (seat, u, v, w, face = null, angle = 0, z = 10) =>
      P(...axis(seat, u, v), w, w * 1.34, -90 * seat + angle, z, face);
    const wall = row(136, (i) => {
      const j = (i + 8) % 136,
        s = (4 - Math.floor(j / 34)) % 4,
        top = 1 - (i % 2);
      const p = tile(
        s,
        (8 - Math.floor((j % 34) / 2)) * 19,
        177,
        18,
        null,
        0,
        2 + top,
      );
      p.y -= top * 6;
      seed("w" + i, "tile", { ...p, y: p.y + 19, opacity: 0 });
      return move("w" + i, p);
    });
    add("Wall", "自动桌升起双层牌山", wall, 240);
    const hand = (s, i) =>
      tile(
        s,
        (i - 6) * (s === 0 ? 37 : 29) + (i === 13 ? 12 : 0),
        s % 2 ? 304 : 239,
        s === 0 ? 35 : 27,
      );
    const faces =
      "一萬 二萬 四萬 四萬 五筒 六筒 七筒 二索 三索 四索 東 東 白 發".split(
        " ",
      );
    const hands = [[], [], [], []];
    const dealt = row(53, (i) => {
      const s = i < 48 ? Math.floor(i / 4) % 4 : i % 4,
        k = hands[s].length;
      hands[s].push("w" + i);
      return move("w" + i, s === 0 ? own(hand(s, k), faces[k]) : hand(s, k));
    });
    add("Deal", "四家依序发牌 · 庄家摸入", dealt);
    const indicator = (k, face) =>
      move("w" + k, { ...state.get("w" + k), face, visibility: "public" });
    add("Indicator", "翻开宝牌指示牌", [indicator(130, "西")]);
    const river = (s, i, face, angle = 0) =>
      tile(s, (i - 2) * 27, 78, 24, face, angle);
    const id = (seat, i) => hands[seat][i];
    add("Discard", "舍牌入河", [move(id(0, 12), river(0, 0, "白"))]);
    add("Insert", "摸入牌插至空位", [move(id(0, 13), own(hand(0, 12), "發"))]);
    add("Draw", "从牌山摸入右端", [move("w53", own(hand(0, 13), "三萬"))]);
    add("Sort", "理牌让位 · 插入三萬", [
      ...row(10, (i) => move(id(0, i + 2), own(hand(0, i + 3), faces[i + 2]))),
      move("w53", own(hand(0, 2), "三萬")),
      move(id(0, 13), own(hand(0, 13), "發")),
    ]);
    add(
      "Riichi",
      "立直宣言 · 横置舍牌",
      [move(id(0, 13), river(0, 1.3, "發", -90))],
      580,
    );
    add(
      "Deposit",
      "响应结束 · 供托入场",
      [
        move(
          "stick",
          P(560, 321, 92, 8, 0, 80, "千"),
          "stick",
          P(812, 516, 92, 8, 0, 80, "千"),
        ),
      ],
      300,
    );
    const meld = (s, n, face, side = false, z = 30) =>
      tile(s, 130 + n * 31, s % 2 ? 393 : 233, 26, face, side ? -90 : 0, z);
    add("Discard", "上家舍牌", [move(id(0, 0), river(0, 2.6, "一萬"))]);
    add(
      "Chi",
      "吃 · 取河牌横置在左",
      [
        move(id(0, 0), meld(1, 0, "一萬", true)),
        move(id(1, 11), meld(1, 1, "二萬")),
        move(id(1, 12), meld(1, 2, "三萬")),
      ],
      530,
      1,
    );
    add("Discard", "对家舍牌", [move(id(2, 12), river(2, 0, "東"))], 150, 2);
    add(
      "Pon",
      "碰 · 对家来牌居中横置",
      [
        move(id(0, 10), meld(0, 4, "東")),
        move(id(2, 12), meld(0, 5, "東", true)),
        move(id(0, 11), meld(0, 6, "東")),
      ],
      450,
    );
    add("Discard", "右席舍牌", [move(id(1, 10), river(1, 0, "南"))], 140, 1);
    add(
      "OpenKan",
      "明杠 · 取牌与副露合并",
      [
        move(id(1, 10), meld(2, 0, "南", true)),
        ...row(3, (i) => move(id(2, 9 + i), meld(2, 1 + i, "南"))),
      ],
      440,
      2,
    );
    add("Indicator", "杠成立 · 翻指示牌", [indicator(128, "九筒")]);
    add("Draw", "岭上补牌", [move("w134", hand(2, 9))]);
    add(
      "ClosedKan",
      "暗杠 · 两端牌背朝上",
      row(4, (i) =>
        move(id(3, 9 + i), meld(3, i, i === 1 || i === 2 ? "六萬" : null)),
      ),
      530,
      3,
    );
    add(
      "DeclareKan",
      "加杠宣告 · 留出抢杠窗口",
      [move("w54", tile(0, 285, 177, 26, "東"))],
      520,
    );
    add(
      "AddedKan",
      "加杠成立 · 叠在原碰横牌上",
      [move("w54", { ...meld(0, 5, "東", true, 40), y: 482 })],
      320,
    );
    add(
      "Ron",
      "荣和示例 · 倒牌",
      [
        ...row(8, (i) =>
          move(
            id(1, i),
            tile(
              1,
              (i - 4) * 29,
              304,
              27,
              ["三萬", "四萬", "五萬", "八索"][i % 4],
            ),
          ),
        ),
        badge("荣和  +3,900"),
      ],
      620,
      1,
    );
    add(
      "Settle",
      "荣和结算 · 供托归席",
      [take("stick", P(867, 235, 92, 8, -90, 80, "千")), clear()],
      250,
    );
    add(
      "Tsumo",
      "独立示例 · 自摸",
      [move("w55", tile(0, 214, 233, 32, "二萬")), badge("自摸  +4,000")],
      680,
    );
    add(
      "Exhaustive",
      "独立示例 · 流局听牌展示",
      [
        ...row(8, (i) =>
          move(
            id(2, i),
            tile(
              2,
              (i - 4) * 29,
              239,
              27,
              ["三筒", "四筒", "五筒", "北"][i % 4],
            ),
          ),
        ),
        badge("流局  ·  听牌"),
      ],
      740,
    );
    add(
      "Settle",
      "流局点棒结算",
      [
        clear(),
        ...row(3, (i) =>
          move(
            "pay" + i,
            P(518 + i * 38, 114, 62, 7, 90, 50, "千"),
            "stick",
            P(245 + i * 315, 400, 62, 7, 0, 60, "千"),
          ),
        ),
      ],
      480,
    );
  } else {
    const poker = game === "poker",
      count = poker ? 52 : 54;
    const card = (x, y, face = null, a = 0, z = 5, w = 68) =>
      P(x, y, w, w * 1.43, a, z, face);
    const deck = (i) =>
      card(560 + i * 0.035, 280 - i * 0.16, null, 0, 60 + i, 60);
    const pile = (i) =>
      card(
        poker ? 173 : 560,
        poker ? 275 : 106 + i * 0.12,
        null,
        0,
        60 + count - i,
        56,
      );
    for (let i = 0; i < count; i++) seed("c" + i, "card", deck(i));
    add(
      "Shuffle",
      "分叠交错洗牌",
      row(count, (i) => move("c" + i, pile(i))),
      140,
    );
    if (poker) {
      const seats = [
        [560, 466],
        [922, 389],
        [852, 102],
        [268, 102],
        [170, 429],
      ];
      const hole = (i, face = null) => {
        const [x, y] = seats[i % 5];
        return card(
          x + (i < 5 ? -23 : 23),
          y,
          face,
          i < 5 ? -7 : 7,
          i < 5 ? 4 : 5,
          64,
        );
      };
      const chip = (x, y, v, z = 58) => P(x, y, 48, 48, 0, z, String(v));
      add("Button", "庄位移动", [
        move(
          "button",
          P(259, 414, 36, 36, 0, 40, "D"),
          "button",
          P(278, 180, 36, 36, 0, 40, "D"),
        ),
      ]);
      add(
        "HoleDeal",
        "逐座发两轮底牌",
        row(10, (i) =>
          move("c" + i, i % 5 ? hole(i) : own(hole(i), i ? "K♥" : "A♥")),
        ),
        350,
      );
      add(
        "Fold",
        "弃牌背面入弃牌区",
        [4, 9].map((i, j) =>
          move("c" + i, card(273 + j * 12, 312, null, j * 13 - 8, 5 + j, 57)),
        ),
        730,
        4,
      );
      const pots = [422, 527, 632, 737],
        amounts = [30, 60, 100, 120];
      const bet = [
        [560, 368],
        [823, 353],
        [758, 165],
        [370, 165],
      ];
      const layers = [30, 30, 40, 20];
      for (let i = 0; i < 4; i++) {
        const kind = ["BetTo", "Raise", "Raise", "AllIn"][i];
        add(
          kind,
          ["下注 30", "加注至 60", "再加注至 100", "全下 120"][i],
          [
            move(
              "bet" + i,
              chip(...bet[i], amounts[i]),
              "chip",
              chip(seats[i][0], seats[i][1], amounts[i]),
            ),
          ],
          710,
          i,
        );
      }
      const parts = [];
      for (let i = 0; i < 4; i++) {
        const from = state.get("bet" + i);
        for (let j = 0; j <= i; j++) {
          const dest = chip(pots[j], 122 - i * 6, layers[j], 40 + i);
          parts.push(
            move(j ? "split" + i + j : "bet" + i, dest, "chip", {
              ...from,
              face: String(layers[j]),
            }),
          );
        }
      }
      add("Collect", "筹码分层 · 主池 / 两个边池 / 未跟注", parts, 480);
      const board = ["Q♥", "J♥", "10♥", "8♣", "2♦"];
      let c = 10;
      for (const [j, kind] of ["Flop", "Turn", "River"].entries()) {
        add(
          "Burn",
          "烧牌 · 保持牌背",
          [
            move(
              "c" + c++,
              card(246 + j * 9, 215, null, -12 + j * 6, 9 + j, 58),
            ),
          ],
          50,
        );
        add(
          kind,
          ["翻牌 · 依次翻开三张", "转牌", "河牌"][j],
          row(j ? 1 : 3, (i) => {
            const b = j ? 2 + j : i;
            return move(
              "c" + c++,
              card(380 + b * 90, 266, board[b], 0, 20, 78),
            );
          }),
          360,
        );
      }
      add(
        "Showdown",
        "摊牌 · 弃牌保持隐藏",
        [1, 2, 3, 6, 7, 8].map((i, j) =>
          move("c" + i, hole(i, ["8♥", "J♦", "3♣", "8♦", "J♣", "3♦"][j])),
        ),
        600,
      );
      for (const j of [3, 0, 1, 2]) {
        const [x, y] = seats[[0, 2, 2, 3][j]];
        add(
          j === 3 ? "Refund" : "Award",
          ["主池派彩 120", "边池一派彩 90", "边池二派彩 80", "退还未跟注 20"][
            j
          ],
          row(4 - j, (i) =>
            take(
              j ? "split" + (i + j) + j : "bet" + i,
              chip(x + 80, y + i * 3, layers[j]),
            ),
          ),
          300,
        );
      }
      add(
        "Eliminate",
        "淘汰接口 · 退出席位",
        [1, 6]
          .map((i) => take("c" + i, card(991, 490, null, 45)))
          .concat(badge("第 4 名", 930, 390, 130)),
        680,
      );
      add(
        "Champion",
        "独立示例 · 赛事冠军",
        [badge("锦标赛冠军", 560, 366, 206)],
        970,
      );
    } else {
      const faces =
        "3♣ 4♥ 5♥ 6♣ 7♦ 8♣ 9♦ 9♥ 9♠ 9♣ J♦ Q♥ K♠ A♠ 2♥ 小王 大王".split(" ");
      const bottom = ["7♣", "8♦", "10♠"];
      const fan = (i, n = 17) => {
        const u = i - (n - 1) / 2;
        return card(
          560 + u * 44,
          452 + u * u * 0.29,
          null,
          u * 0.95,
          20 + i,
          78,
        );
      };
      const side = (s, i) =>
        card(
          (s === 1 ? 899 : 221) + (i - 8) * 13,
          108 + Math.abs(i - 8) * 1.6,
          null,
          (i - 8) * 1.6,
          20 + i,
          51,
        );
      add(
        "Deal",
        "轮发 51 张 · 留三张底牌",
        row(51, (i) => {
          const j = Math.floor(i / 3);
          return move("c" + i, i % 3 ? side(i % 3, j) : own(fan(j), faces[j]));
        }),
        280,
      );
      add("Bid", "叫地主", [badge("叫地主", 560, 340)], 770);
      add("Rob", "抢地主", [badge("抢地主", 895, 204)], 780, 1);
      add("Decline", "不抢", [badge("不抢", 222, 204)], 800, 2);
      add("Rob", "本座抢回地主", [badge("地主", 560, 340)], 800);
      add(
        "RevealBottom",
        "揭开三张底牌",
        bottom.map((f, i) => move("c" + (51 + i), card(476 + i * 84, 125, f))),
        340,
      );
      add("TakeBottom", "底牌移入地主手牌", [
        clear(),
        ...bottom.map((f, i) => move("c" + (51 + i), own(fan(17 + i, 20), f))),
        ...faces.map((f, i) => move("c" + i * 3, own(fan(i, 20), f))),
      ]);
      const keys = faces
        .map((_, i) => "c" + i * 3)
        .concat(["c51", "c52", "c53"]);
      const order = [
        0, 1, 2, 3, 4, 17, 5, 18, 6, 7, 8, 9, 19, 10, 11, 12, 13, 14, 15, 16,
      ].map((i) => keys[i]);
      const sort = () =>
        order.map((k, i) =>
          move(k, own(fan(i, order.length), state.get(k).face)),
        );
      add("Sort", "20 张手牌 · 按点数重排", sort(), 480);
      function play(kind, title, indices, combo) {
        const group = indices.map((i) => keys[i]);
        add(
          "Select",
          "选牌抬起 · " + title,
          group.map((k) => shift(k, 0, -32)),
          240,
        );
        add(
          kind,
          title,
          group.map((k, i) => {
            order.splice(order.indexOf(k), 1);
            return move(
              k,
              card(
                560 + (i - (group.length - 1) / 2) * 59,
                259,
                state.get(k).face,
                0,
                30 + i,
                84,
              ),
            );
          }),
          740,
          0,
          combo,
        );
        add("Sort", "余牌合拢", sort());
        add("Pass", "右席 Pass", [badge("Pass", 890, 226, 118)], 810, 1);
        add("Pass", "左席 Pass", [badge("Pass", 230, 226, 118)], 810, 2);
        add("Sweep", "两家 Pass 后收牌 · 恢复首出", [
          clear(),
          ...group.map((k, i) => take(k, card(1028, 287 + i * 4, null, 74))),
        ]);
      }
      play("Play", "顺子 · 组合移动与落桌", [0, 1, 2, 3, 4, 5], "straight");
      play("Bomb", "炸弹 · 四张同点", [6, 7, 8, 9]);
      play("Rocket", "王炸 · 双王", [15, 16]);
      add("Spring", "独立示例 · 春天", [badge("春天  ×2")], 720);
      add(
        "Settle",
        "积分结算",
        [
          badge("地主  +24", 560, 304),
          move("left", P(222, 208, 150, 42, 0, 50, "农民  −12"), "label"),
          move("right", P(898, 208, 150, 42, 0, 50, "农民  −12"), "label"),
        ],
        630,
      );
    }
  }
  return {
    initial,
    events,
    names,
    final: [...state.values()],
    timeline: plan(game, 0, events),
  };
}
module.exports = { fixture };
