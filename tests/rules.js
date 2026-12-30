const test = require("node:test"),
  a = require("node:assert/strict"),
  G = require("../src/engine");
const cards = (...ranks) => ranks.map((r, id) => ({ id, r, s: id % 4 }));
const tiles = (...ts) => ts.map((t, id) => ({ id, t }));
test("德州：A低顺与双三条", () => {
  a.deepEqual(G.handScore(cards(14, 2, 3, 4, 5, 7, 9)), [4, 5]);
  a.deepEqual(G.handScore(cards(9, 9, 9, 3, 3, 3, 4)), [6, 9, 3]);
});
test("累计短全下恢复加注权，单次短全下不恢复", () => {
  for (const last of [29, 30]) {
    const g = new G.Poker();
    g.players[4].stack = 25;
    g.players[5].stack = last;
    a.equal(g.act(3, "raise", 19), false);
    for (const [i, n] of [
      [3, 20],
      [4, 25],
      [5, last],
    ])
      a.ok(g.act(i, "raise", n));
    for (const i of [0, 1, 2]) a.ok(g.act(i, "call"));
    a.equal(g.legal(3).canRaise, last === 30);
  }
});
test("德州：边池与未跟注退还", () => {
  const g = new G.Poker({ n: 3 });
  g.board = cards(3, 4, 7, 8, 11);
  g.players.forEach((p, i) =>
    Object.assign(p, { total: [10, 20, 40][i], cards: cards(14 - i, 14 - i) }),
  );
  g.finish();
  a.deepEqual(g.gains, [30, 20, 20]);
});
test("德州：平分奇数给按钮后最近的赢家", () => {
  const g = new G.Poker({ n: 3 });
  g.board = cards(10, 11, 12, 13, 14);
  g.players.forEach((p, i) =>
    Object.assign(p, { total: 5, fold: i === 2, cards: cards(3, 3) }),
  );
  g.finish();
  a.deepEqual(g.gains, [7, 8, 0]);
});
test("斗地主：五连飞机带单可提示", () => {
  const hand = cards(
    3,
    3,
    3,
    4,
    4,
    4,
    5,
    5,
    5,
    6,
    6,
    6,
    7,
    7,
    7,
    8,
    9,
    10,
    11,
    12,
  );
  a.equal(G.ddClass(hand).type, "plane1");
  a.ok(G.ddCandidates(hand).some((x) => x.cards.length === 20));
});
test("斗地主：附件、顺子和炸弹优先级", () => {
  const c = (...r) => G.ddClass(cards(...r));
  a.equal(c(11, 12, 13, 14, 15), null);
  a.equal(c(5, 5, 5, 5, 7, 7).type, "four1");
  a.equal(c(5, 5, 5, 5, 7, 7, 7, 7), null);
  a.equal(c(5, 5, 5, 6, 6, 6, 7, 7, 8, 8).type, "plane2");
  a.ok(G.ddBeats(c(16, 17), c(15, 15, 15, 15)));
  a.ok(!G.ddBeats(c(11, 12, 13, 14, 15), c(3)));
});
test("斗地主：全不叫重发、不能首过、重复牌无效、两过归还出牌权", () => {
  const g = new G.Landlord();
  for (let i = 0; i < 3; i++) a.ok(g.bid(i, 0));
  a.equal(g.round, 2);
  a.ok(g.bid(1, 3));
  a.equal(g.players[1].cards.length, 20);
  a.ok(!g.play(1, []));
  const id = g.players[1].cards[0].id;
  a.ok(!g.play(1, [id, id]));
  a.ok(g.play(1, [id]));
  a.ok(g.play(2, []));
  a.ok(g.play(0, []));
  a.equal(g.turn, 1);
  a.equal(g.current, null);
});
test("斗地主：春天与反春天", () => {
  for (const winner of [0, 1]) {
    const g = new G.Landlord();
    g.bid(0, 3);
    g.plays = [1, winner, 0];
    g.finish(winner);
    a.deepEqual(g.score, winner ? [-12, 6, 6] : [12, -6, -6]);
  }
});
const pin = [0, 1, 2, 3, 4, 5, 10, 11, 12, 23, 24, 25, 13, 13];
const ctx = { seat: 28, wind: 27 };
test("日麻：平和自摸20符和门清荣和30符", () => {
  const s = G.scoreMah(pin, [], 25, { ...ctx, tsumo: true });
  a.deepEqual([s.han, s.fu, ...s.tsumo], [2, 20, 400, 700]);
  const r = G.scoreMah(pin, [], 25, ctx);
  a.deepEqual([r.han, r.fu, r.ron], [1, 30, 1000]);
});
test("日麻：宝牌不能独立成役、双风雀头4符", () => {
  let hand = [...pin.slice(0, -2), 27, 27];
  a.equal(G.scoreMah(hand, [], 25, { ...ctx, dora: [27] }), null);
  let s = G.scoreMah(
    [0, 0, 0, 3, 4, 5, 10, 11, 12, 23, 24, 25, 27, 27],
    [],
    25,
    { seat: 27, wind: 27, riichi: true },
  );
  a.equal(s.fu, 50);
});
test("日麻：七对子、国士与多分解取最高点", () => {
  a.equal(
    G.scoreMah([0, 0, 2, 2, 9, 9, 10, 10, 14, 14, 20, 20, 27, 27], [], 27, ctx)
      .fu,
    25,
  );
  a.equal(
    G.scoreMah(
      [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33, 33],
      [],
      33,
      ctx,
    ).ron,
    32000,
  );
  a.ok(
    G.scoreMah(
      [0, 0, 1, 1, 2, 2, 9, 9, 10, 10, 11, 11, 23, 23],
      [],
      23,
      ctx,
    ).yaku.some((y) => y.name === "二杯口"),
  );
});
test("日麻：舍牌振听覆盖整个多面听", () => {
  const g = new G.Mahjong(),
    p = g.players[0];
  p.hand = tiles(...pin.filter((t) => t !== 25));
  p.river = tiles(22);
  a.ok(g.furiten(0));
  a.equal(g.ron(0, { t: 25 }), null);
});
test("日麻：立直宣言牌被荣和不收棒", () => {
  const g = new G.Mahjong(),
    p = g.players[0];
  p.hand = tiles(...pin.filter((t) => t !== 25), 25);
  p.drawn = 13;
  g.players[1].hand = tiles(...pin.filter((t) => t !== 25));
  g.players[2].hand = [];
  g.players[3].hand = [];
  a.ok(g.discard(0, 13, true));
  a.ok(g.done);
  a.equal(25000 - g.scores[0], g.result.winners[0].score.ron);
});
test("日麻：庄家连庄与本场支付", () => {
  const g = new G.Mahjong();
  const win = () => g.win([{ i: 0, score: { ron: 1500 } }], { t: 1 }, 1);
  win();
  g.start();
  a.equal(g.dealer, 0);
  a.equal(g.honba, 1);
  win();
  a.equal(g.scores[0], 28300);
});
test("德州：单挑按钮小盲先行，翻牌大盲先行", () => {
  const g = new G.Poker({ n: 2 });
  a.equal(g.dealer, 0);
  a.equal(g.turn, 0);
  a.equal(g.legal().call, 5);
  a.ok(g.act(0, "call"));
  a.ok(g.act(1, "call"));
  a.equal(g.phase, "flop");
  a.equal(g.turn, 1);
  a.ok(!g.act(1, "raise", 10.5));
  a.ok(!g.act(1, "raise", Infinity));
  a.ok(!g.act(1, "fold"));
  a.ok(!g.act(0, "call"));
  a.throws(() => new G.Poker({ n: 7 }), RangeError);
});
test("德州：全下后自动发完五张公共牌与积分守恒", () => {
  for (let n = 2; n <= 6; n++) {
    const g = new G.Poker({ n });
    a.ok(g.act(g.turn, "raise", 1000));
    while (!g.done) a.ok(g.act(g.turn, "call"));
    a.equal(g.board.length, 5);
    a.equal(
      g.gains.reduce((a, b) => a + b),
      n * 1000,
    );
  }
});
test("德州：九种牌型，公共牌踢脚与同花顺", () => {
  for (const [k, r] of [
    [0, [2, 5, 8, 9, 11]],
    [1, [3, 3, 4, 6, 7]],
    [2, [2, 2, 3, 3, 4]],
    [3, [5, 5, 5, 8, 9]],
    [4, [10, 11, 12, 13, 14]],
    [5, [2, 5, 7, 8, 11]],
    [6, [6, 6, 6, 3, 3]],
    [7, [7, 7, 7, 7, 8]],
    [8, [14, 2, 3, 4, 5]],
  ]) {
    const hand = cards(...r);
    if (k === 8 || k === 5) hand.forEach((c) => (c.s = 1));
    a.equal(G.handScore(hand)[0], k);
  }
  a.ok(
    G.cmp(
      G.handScore(cards(4, 4, 8, 10, 14)),
      G.handScore(cards(4, 4, 8, 10, 13)),
    ) > 0,
  );
});
test("斗地主：抢地主反抢一次，抢三次底倍为8", () => {
  const g = new G.Landlord({ rob: true });
  a.ok(!g.bid(0, 2));
  for (const i of [0, 1, 2, 0]) a.ok(g.bid(i, 1));
  a.equal(g.mult, 8);
  a.equal(g.landlord, 0);
  a.equal(g.players[0].cards.length, 20);
  a.ok(!g.bid(0, 1));
});
test("斗地主：非首位叫地主，先前放弃者不再抢", () => {
  const g = new G.Landlord({ rob: true });
  g.bid(0, 0);
  g.bid(1, 1);
  g.bid(2, 1);
  g.bid(1, 0);
  a.equal(g.landlord, 2);
  a.equal(g.mult, 2);
});
test("斗地主：炸弹王炸翻倍后积分正确", () => {
  const g = new G.Landlord();
  g.bid(0, 3);
  g.players[0].cards = cards(4, 4, 4, 4, 8);
  g.players[1].cards = cards(16, 17);
  a.ok(g.play(0, [0, 1, 2, 3]));
  a.ok(g.play(1, [0, 1]));
  a.deepEqual(g.score, [-48, 24, 24]);
});
test("斗地主：候选与全子集对照（按点数去重）", () => {
  const hand = cards(3, 3, 3, 3, 4, 4, 4, 5, 5, 6, 7, 8, 16, 17);
  const key = (c) =>
    c
      .map((x) => x.r)
      .sort((a, b) => a - b)
      .join(",");
  const actual = new Set(G.ddCandidates(hand).map((x) => key(x.cards)));
  const expected = new Set();
  for (let mask = 1; mask < 1 << hand.length; mask++) {
    const list = hand.filter((c, i) => mask & (1 << i));
    if (G.ddClass(list)) expected.add(key(list));
  }
  a.deepEqual(actual, expected);
});
test("日麻：南场役牌、赤五、里宝与表宝", () => {
  const hand = tiles(28, 28, 28, 1, 2, 3, 10, 11, 12, 23, 24, 25, 13, 13);
  hand[12].red = true;
  const s = G.scoreMah(hand, [], hand[11], {
    seat: 29,
    wind: 28,
    dora: [28],
    ura: [13],
    riichi: true,
  });
  a.equal(s.han, 8);
  a.equal(s.ron, 16000);
});
test("日麻：役满与复合役满点数", () => {
  const samples = [
    [[0, 0, 0, 1, 2, 3, 4, 4, 5, 6, 7, 8, 8, 8], 4, 1],
    [[31, 31, 31, 32, 32, 32, 33, 33, 33, 1, 2, 3, 8, 8], 3, 1],
    [[27, 27, 27, 28, 28, 28, 29, 29, 29, 30, 30, 30, 31, 31], 31, 3],
    [[19, 19, 19, 20, 20, 20, 21, 21, 21, 23, 23, 23, 32, 32], 32, 2],
  ];
  for (const [hand, t, k] of samples)
    a.equal(G.scoreMah(hand, [], t, ctx).ron, k * 32000);
});
test("日麻：副露大三元包牌分担，符番按公开副露计算", () => {
  const ms = [31, 32, 33].map((t) => ({
    t,
    kind: "trip",
    from: 2,
    open: true,
    tiles: tiles(t, t, t),
  }));
  const s = G.scoreMah([1, 2, 3, 8, 8], ms, 3, { ...ctx, i: 0, from: 1 });
  a.equal(s.yakuman, 1);
  a.deepEqual(s.fenpei, [0, 32000, -16000, -16000]);
});
test("日麻：同巡临时振听和立直振听", () => {
  const g = new G.Mahjong();
  const p = g.players[0];
  p.tempFuri = true;
  g.draw(0);
  a.equal(p.tempFuri, false);
  p.riichi = true;
  p.riichiFuri = true;
  g.draw(0);
  a.ok(g.furiten(0));
});
test("日麻：食替、鸣牌取消一发与错误响应", () => {
  const g = new G.Mahjong();
  g.players[0].hand = tiles(2, 3, 4, 7);
  g.players[1].ippatsu = true;
  const t = { t: 1, id: 90 };
  g.players[3].river = [t];
  const chi = g.calls(0, t, 3).find((x) => x.kind === "chi");
  a.deepEqual(chi.banned, [1, 4]);
  g.acceptCall(0, 3, t, chi);
  a.deepEqual(g.legal().discard, [3]);
  a.ok(!g.players[1].ippatsu);
  a.ok(!g.respond("ron"));
});
test("日麻：抢加杠优先于岭上摸牌", () => {
  const g = new G.Mahjong();
  g.players[0].hand = tiles(...pin.filter((t) => t !== 25));
  g.players[1].melds = [
    { kind: "trip", open: true, t: 25, tiles: tiles(25, 25, 25), from: 3 },
  ];
  g.players[1].hand = tiles(25, 1, 1, 1, 2, 2, 2, 3, 3, 3, 4);
  g.players[1].drawn = 0;
  g.turn = 1;
  a.ok(g.kakan(1, 25));
  a.equal(g.phase, "offer");
  a.ok(!g.respond(99));
  a.ok(g.respond("ron"));
  a.equal(g.kanCount, 0);
  a.ok(g.result.winners[0].score.yaku.some((x) => x.name === "抢杠"));
});
test("日麻：九种九牌流局，连庄加本场", () => {
  const g = new G.Mahjong();
  g.players[0].hand = tiles(
    0,
    8,
    9,
    17,
    18,
    26,
    27,
    28,
    29,
    30,
    31,
    32,
    33,
    33,
  );
  g.players[0].drawn = 13;
  a.ok(g.abort(0));
  a.ok(g.done);
  g.start();
  a.equal(g.honba, 1);
  a.equal(g.round, 0);
});
test("日麻：多家荣和仅首家收供托", () => {
  const g = new G.Mahjong();
  g.sticks = 1;
  g.scores[3] -= 1000;
  g.win(
    [
      { i: 1, score: { ron: 1000 } },
      { i: 2, score: { ron: 3900 } },
    ],
    { t: 3 },
    0,
  );
  a.deepEqual(g.scores, [20100, 27000, 28900, 24000]);
  a.equal(g.sticks, 0);
});
test("日麻：南四局结束及重置", () => {
  const g = new G.Mahjong({ length: 8 });
  for (let i = 0; i < 8; i++) {
    a.equal(g.round, i);
    a.equal(g.wind, i < 4 ? 27 : 28);
    g.win([{ i: (i + 1) % 4, score: { ron: 1000 } }], { t: 3 }, i % 4);
    a.equal(g.ended, i === 7);
    g.start();
  }
  a.equal(g.round, 0);
  a.deepEqual(g.scores, [25000, 25000, 25000, 25000]);
});
test("日麻：流局满贯和庄家支付", () => {
  const g = new G.Mahjong();
  g.players[1].river = tiles(0, 8, 27);
  g.exhaust();
  a.deepEqual(g.scores, [21000, 33000, 23000, 23000]);
});
test("座位视图不泄露对手手牌、牌山、底牌或未翻的公共牌", () => {
  const { project, localTransport } = require("../src/transport");
  for (const [id, { Type }] of Object.entries(
    require("../src/session").modes,
  )) {
    const g = new Type(),
      v = project(id, g);
    a.ok(v.players[0].cards.length);
    a.ok(v.players.slice(1).every((p) => !p.cards));
    a.ok(!v.wall && !v.deck && !v.board?.length && !v.bottom);
  }
  const transport = localTransport(() => true);
  a.ok(transport.send(0));
  a.ok(!transport.send(0));
});
test("对手策略不读取其他座位的隐藏牌值", () => {
  const hide = (cards) =>
    new Proxy(cards, {
      get(t, k) {
        if (k === "length") return t.length;
        throw Error("不可读取隐藏手牌");
      },
    });
  for (const difficulty of ["easy", "normal", "hard"]) {
    const p = new G.Poker({ difficulty });
    p.players.forEach((x, i) => {
      if (i !== p.turn) x.cards = hide(x.cards);
    });
    a.ok(Number.isFinite(p.equity(p.turn, 12)));
    const d = new G.Landlord({ difficulty });
    d.bid(0, 3);
    d.players[1].cards = hide(d.players[1].cards);
    d.players[2].cards = hide(d.players[2].cards);
    a.ok(d.hint(0).length);
    const m = new G.Mahjong({ difficulty });
    m.players.slice(1).forEach((x) => (x.hand = hide(x.hand)));
    a.ok(Number.isInteger(m.hint(0)));
  }
});
test("日麻：一发、岭上、海底与底牌不构成独立役", () => {
  const names = (s) => s.yaku.map((y) => y.name);
  a.ok(
    names(
      G.scoreMah(pin, [], 25, { ...ctx, riichi: true, ippatsu: true }),
    ).includes("一发"),
  );
  const s = names(
    G.scoreMah(pin, [], 25, { ...ctx, tsumo: true, last: true, rinshan: true }),
  );
  a.ok(s.includes("岭上开花"));
  a.ok(!s.includes("海底摸月"));
  a.ok(
    names(
      G.scoreMah(pin, [], 25, { ...ctx, tsumo: true, last: true }),
    ).includes("海底摸月"),
  );
});
test("日麻：供托与三千点不听罚符跨局守恒", () => {
  const g = new G.Mahjong();
  g.players[0].hand = tiles(...pin.filter((t) => t !== 25));
  for (const p of g.players.slice(1)) p.hand = [];
  g.scores[0] -= 1000;
  g.sticks = 1;
  g.exhaust();
  a.deepEqual(g.scores, [27000, 24000, 24000, 24000]);
  g.start();
  a.equal(g.sticks, 1);
  a.equal(g.honba, 1);
});
