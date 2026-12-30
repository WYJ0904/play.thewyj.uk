const test = require("node:test");
const { a, G, random, conserve, cards, pressure } = require("./common");
const mah = () => new G.Mahjong({ rng: random(365) });
const tiles = (...types) => types.map((t, id) => ({ t, id }));
const pin = [0, 1, 2, 3, 4, 5, 10, 11, 12, 23, 24, 13, 13];
test("M4 seed 365 南风四连，第四张后不得摸牌", () => {
  const g = mah();
  [115, 113, 114, 112].forEach((id, i) => {
    a.ok(g.legal().discard.includes(id));
    a.ok(g.discard(i, id));
  });
  a.deepEqual(
    g.players.map((p) => p.river.map((t) => t.t)),
    [[28], [28], [28], [28]],
  );
  a.deepEqual(
    [g.done, g.result?.reason, g.turn, g.wall.length],
    [true, "四风连打", -1, 66],
  );
  a.ok(g.repeat);
  conserve("mah", g);
  g.start();
  a.deepEqual([g.dealer, g.honba], [0, 1]);
});
// Isolated arbitration fixtures, after ron has already been checked.
for (const wind of [27, 28, 29, 30, 31, "mixed", "meld"])
  test("M4 裁决 " + wind, () => {
    const g = mah(),
      t = typeof wind === "number" ? wind : 28;
    g.players.forEach((p, i) => {
      p.river = tiles(i === 0 && wind === "mixed" ? 29 : t);
    });
    if (wind === "meld")
      g.players[1].melds = [{ open: true, tiles: tiles(3, 3, 3) }];
    g.resolveDiscard(3, { t }, true, []);
    a.equal(
      g.result?.reason,
      Number.isInteger(wind) && wind <= 30 ? "四风连打" : undefined,
    );
  });
test("M 四家立直，供托跨局，末局余棒同分按座次", () => {
  const g = mah();
  for (let i = 0; i < 3; i++) {
    g.players[i].riichi = true;
    g.scores[i] -= 1000;
    g.sticks++;
  }
  g.pendingRiichi = 3;
  g.resolveDiscard(3, { t: 3 }, true, []);
  a.equal(g.result.reason, "四家立直");
  a.deepEqual(g.result.net, [-1000, -1000, -1000, -1000]);
  g.start();
  a.deepEqual([g.sticks, g.honba], [4, 1]);
  g.round = 3;
  g.result = {};
  g.closeRound(false);
  a.deepEqual(g.scores, [28000, 24000, 24000, 24000]);
  a.equal(g.sticks, 0);
});
test("M 四杠分属与单家例外，荣和优先", () => {
  for (const owners of [
    [0, 1, 0, 1],
    [1, 1, 1, 1],
  ]) {
    const g = mah();
    g.kanCount = 4;
    owners.forEach((i, t) =>
      g.players[i].melds.push({ kan: true, tiles: tiles(t, t, t, t) }),
    );
    g.resolveDiscard(3, { t: 33 }, true, []);
    a.equal(g.result?.reason, owners[0] === 0 ? "四杠散了" : undefined);
  }
  const g = mah();
  g.kanCount = 4;
  g.players[0].melds = [{ kan: true }];
  g.players[1].melds = [{ kan: true }, { kan: true }, { kan: true }];
  g.resolveDiscard(3, { t: 33 }, true, [{ i: 2, score: { ron: 8000 } }]);
  a.deepEqual(g.result.delta, [0, 0, 8000, -8000]);
});
test("M 抢加杠过和后才补牌，立直振听不解除", () => {
  const g = mah(),
    p = g.players[0],
    q = g.players[1];
  p.hand = tiles(...pin);
  p.riichi = true;
  q.melds = [
    { kind: "trip", open: true, t: 25, tiles: tiles(25, 25, 25), from: 3 },
  ];
  q.hand = tiles(25, 1, 1, 1, 2, 2, 2, 3, 3, 3, 4);
  q.drawn = 0;
  g.turn = 1;
  const before = g.wall.length;
  a.ok(g.kakan(1, 25));
  a.equal(g.offer.type, "ron");
  a.equal(g.wall.length, before);
  a.equal(g.indicators().length, 1);
  a.ok(g.respond("pass"));
  a.equal(g.wall.length, before - 1);
  a.ok(q.rinshan);
  a.ok(p.riichiFuri);
  a.equal(g.indicators().length, 2);
  g.draw(0);
  a.ok(g.furiten(0));
});
test("M 立直点数与余牌边界，双响两本场仅首家收供托", () => {
  const g = mah(),
    p = g.players[0];
  p.hand = tiles(...pin, 25);
  p.drawn = 13;
  for (const [pts, left, ok] of [
    [999, 4, false],
    [1000, 4, true],
    [1000, 3, false],
  ]) {
    g.wall.length = left;
    g.scores[0] = pts;
    a.equal(g.riichiTiles(0).includes(13), ok);
  }
  g.scores = [24000, 25000, 25000, 25000];
  g.sticks = 1;
  g.honba = 2;
  g.win(
    [
      { i: 1, score: { ron: 3900 } },
      { i: 3, score: { ron: 8000 } },
    ],
    { t: 0 },
    0,
  );
  a.deepEqual(g.result.delta, [-13100, 5500, 0, 8600]);
  conserve("mah", g);
});
for (let n = 2; n <= 6; n++)
  test("T " + n + " 人全轮庄四街行动顺序", () => {
    const g = new G.Poker({ n, rng: random(n) });
    for (let d = 0; d < n; d++) {
      a.equal(g.dealer, d);
      const sb = (d + (n === 2 ? 0 : 1)) % n,
        bb = (sb + 1) % n;
      a.deepEqual(
        g.players.map((p) => p.bet),
        G.range(n).map((i) => (i === sb ? 5 : i === bb ? 10 : 0)),
      );
      for (const [phase, board] of [
        ["pre", 0],
        ["flop", 3],
        ["turn", 4],
        ["river", 5],
      ]) {
        a.equal(g.phase, phase);
        a.equal(g.board.length, board);
        for (let k = 1; k <= n; k++) {
          a.equal(g.turn, ((board ? d : bb) + k) % n);
          a.ok(g.act(g.turn, "call"));
          conserve("poker", g);
        }
      }
      a.ok(g.done);
      g.start();
    }
  });
test("T 主池与两层边池、退款，实牌互异", () => {
  const g = new G.Poker({ n: 4, rng: random(5) });
  g.board = cards([3, 5, 7, 9, 10]).map((c, i) => ({
    ...c,
    s: i % 4,
    id: c.r - 2 + 13 * (i % 4),
  }));
  g.players.forEach((p, i) =>
    Object.assign(p, {
      total: [30, 60, 100, 120][i],
      cards: cards([14 - i, 14 - i]).map((c) => ({
        ...c,
        s: c.s + 1,
        id: c.id + 13,
      })),
    }),
  );
  a.equal(
    new Set([...g.board, ...g.players.flatMap((p) => p.cards)].map((c) => c.id))
      .size,
    13,
  );
  g.players.forEach((p) => (p.stack = 1000 - p.total));
  g.finish();
  a.deepEqual(
    g.pots.map((p) => [p.amount, p.refund]),
    [
      [120, false],
      [90, false],
      [80, false],
      [20, true],
    ],
  );
  a.deepEqual(g.gains, [120, 90, 80, 20]);
  conserve("poker", g);
});
test("T 短大盲按实付，完整大盲定最小加注", () => {
  const g = new G.Poker({ n: 4, rng: random(11) });
  g.players[3].stack = 4;
  g.start();
  a.equal(g.players[3].bet, 4);
  a.equal(g.legal().call, 10);
  a.equal(g.legal().min, 20);
});
const patterns = {
  single: "3",
  pair: "44",
  triple: "555",
  triple1: "6663",
  triple2: "66633",
  straight: "TJQKA",
  pairs: "334455",
  plane: "333444555666",
  plane1: "33344455",
  plane2: "3334445566",
  four1: "3333xy",
  four2: "33334455",
  bomb: "AAAA",
  rocket: "xy",
};
const combo = (s) =>
  G.ddClass(cards([...s].map((c) => "---3456789TJQKA2xy".indexOf(c))));
test("D 14 型，长飞机、附件及边界", () => {
  for (const [type, s] of Object.entries(patterns))
    a.equal(combo(s)?.type, type, s);
  for (const s of [
    "JQKA2",
    "33334445",
    "3334445555",
    "AAA222",
    "334466",
    "3334445567",
  ])
    a.equal(combo(s), null, s);
  a.ok(G.ddBeats(combo("44455566677788899TJQ"), combo("3334445556667778899A")));
  a.ok(G.ddBeats(combo("xy"), combo("AAAA")));
  const opts = G.ddCandidates(pressure());
  a.equal(
    new Set(
      opts.map((o) =>
        o.cards
          .map((c) => c.r)
          .sort()
          .join(),
      ),
    ).size,
    358,
  );
});
function deck(g, spent = []) {
  const all = [
    ...g.players.flatMap((p) => p.cards),
    ...(g.phase === "bid" ? g.bottom : []),
    ...spent,
  ];
  a.deepEqual(
    all.sort((x, y) => x.id - y.id),
    G.ddDeck().sort((x, y) => x.id - y.id),
  );
}
for (const rob of [true, false])
  test("D 全部叫牌路径和首叫轮转 rob=" + rob, () => {
    let leaves = 0;
    function visit(seq, start) {
      const g = new G.Landlord({ rob, rng: random(42) });
      for (let k = 0; k < start; k++) g.start();
      let top = 0,
        who = -1,
        first = -1,
        raises = 0;
      seq.forEach((v, k) => {
        const seat = k === 3 ? first : (start + k) % 3;
        a.equal(g.turn, seat);
        a.ok(g.bid(seat, v));
        if (v) {
          if (first < 0) first = seat;
          else raises++;
          top = v;
          who = seat;
        }
      });
      deck(g);
      if (seq.length === 3 && who < 0) {
        a.equal(g.round, start + 2);
        a.equal(g.turn, (start + 1) % 3);
        a.deepEqual(g.score, [0, 0, 0]);
        leaves++;
        return;
      }
      if (
        top === 3 ||
        (seq.length >= 3 && (!rob || !raises || seq.length === 4))
      ) {
        a.deepEqual(
          [g.phase, g.landlord, g.turn, g.mult, g.bidTop],
          ["play", who, who, rob ? 2 ** raises : 1, top],
        );
        leaves++;
        return;
      }
      const opts = rob ? [0, 1] : [0, ...[1, 2, 3].filter((v) => v > top)];
      a.deepEqual(g.legal().bids, opts);
      for (const v of opts) visit([...seq, v], start);
    }
    for (let s = 0; s < 3; s++) visit([], s);
    console.log({ rob, leaves });
  });
test("D 两种叫牌逐步 54 张守恒，追踪真实打出的 ID", () => {
  for (let seed = 1; seed <= 12; seed++) {
    const g = new G.Landlord({ rob: seed % 2, rng: random(seed) }),
      spent = [];
    deck(g);
    for (let k = 0; !g.done; k++) {
      a.ok(k < 600);
      const turn = g.turn,
        prev = g.plays[turn];
      a.ok(g.bot());
      if (g.plays[turn] > prev) spent.push(...g.current.cards);
      deck(g, spent);
      conserve("dd", g);
    }
  }
});
test("D 反抢后炸弹、王炸、春天以及反春天", () => {
  for (const spring of [true, false]) {
    const g = new G.Landlord({ rng: random(2), rob: true });
    for (const v of [1, 1, 0, 1]) a.ok(g.bid(g.turn, v));
    a.equal(g.mult, 4);
    const hand = cards([3, 3, 3, 3, 16, 17]);
    g.players[0].cards = spring ? hand : [...hand.slice(0, 4), cards([7])[0]];
    g.players[1].cards = spring ? cards([7]) : hand.slice(4);
    g.players[2].cards = cards([9]);

    a.ok(
      g.play(
        0,
        hand.slice(0, 4).map((c) => c.id),
      ),
    );
    if (spring) {
      a.ok(g.play(1, []));
      a.ok(g.play(2, []));
    }
    a.ok(g.play(g.turn, [52, 53]));
    a.equal(g.spring, spring ? "春天" : "反春天");
    a.deepEqual(g.score, spring ? [64, -32, -32] : [-64, 32, 32]);
  }
});
test(
  "M P4 → P3 规则驱动的明暗杠、抢杠与过和、岭上、四风连打和荒牌流局",
  require("./rare-mah"),
);
