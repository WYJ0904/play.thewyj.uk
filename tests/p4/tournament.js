const test = require("node:test"),
  a = require("node:assert/strict");
const {
  Tournament,
  placements,
  positions,
} = require("../../src/p4/tournament");
const { blinds } = require("../../src/p4/blinds");
const { Poker } = require("../../src/poker");
test("同手淘汰按开局筹码排序，同筹码并列跳名次", () => {
  a.deepEqual(
    placements([1000, 500, 500, 100, 3900, 0], [0, 0, 0, 0, 6000, 0]).map(
      (x) => x.place,
    ),
    [2, 3, 3, 5],
  );
  a.deepEqual(positions([1, 4], 0, 4), { button: 4, sb: 4, bb: 1 });
});
test("休闲和赛事隔离，8 手后升盲，翻后沿用整级最小下注", () => {
  const g = new Tournament({ n: 2 }),
    cash = new Poker({ n: 2 });
  a.equal(g.start(), false);
  for (let i = 0; i < 8; i++) {
    a.equal(g.blinds.big, 10);
    a.equal(g.turn, g.dealer);
    a.ok(g.act(g.turn, "fold"));
    a.ok(g.start());
  }
  a.equal(g.blinds.big, 20);
  a.equal(g.legal().min, 40);
  g.act(g.turn, "call");
  g.act(g.turn, "call");
  a.equal(g.phase, "flop");
  a.equal(g.legal().min, 20);
  a.notEqual(g.turn, g.dealer);
  a.equal(cash.high, 10);
  a.equal(blinds(1000, 2).big, 3200);
  a.equal(blinds(1000, 6).big, 6400);
});
test("短盲实付，空座跳过，单挑转换避免连续大盲", () => {
  const g = new Tournament({ n: 4 });
  g.done = true;
  [1000, 0, 2997, 3].forEach((s, i) => (g.players[i].stack = s));
  g.start();
  a.equal(g.players[1].cards.length, 0);
  a.equal(g.blinds.paidSmall, 3);
  a.equal(g.high, 10);
  a.equal(g.turn, 2);
  g.done = true;
  [1000, 0, 3000, 0].forEach((s, i) => (g.players[i].stack = s));
  g.start();
  a.equal(g.dealer, 0);
  a.equal(g.turn, 0);
  a.equal(g.blinds.bb, 2);
});
test("2 到 6 席分别全程淘汰，禁止重开和回补", () => {
  for (let n = 2; n <= 6; n++) {
    let seed = 123;
    const g = new Tournament({
      n,
      rng: () =>
        (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32,
    });
    while (g.champion === null) {
      a.ok(g.round < 200);
      while (!g.done) {
        const l = g.legal();
        a.ok(g.act(g.turn, l.canRaise ? "raise" : "call", l.max));
      }
      a.equal(
        g.players.reduce((s, p) => s + p.stack, 0),
        1000 * n,
      );
      const busted = g.players.map((p) => p.stack === 0);
      if (g.champion === null) {
        a.ok(g.start());
        busted.forEach((b, i) => {
          if (b) a.equal(g.players[i].cards.length, 0);
        });
      }
    }
    a.ok(g.places.every(Boolean));
    a.equal(g.places[g.champion], 1);
    a.equal(g.start(), false);
  }
});
