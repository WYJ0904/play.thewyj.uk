const test = require("node:test");
const assert = require("node:assert/strict");
const { Mahjong, Poker } = require("../src/engine");
const random = (seed) => () =>
  (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;

test("365 · 首巡四南立即流局，庄连、本场增加、无额外摸牌", () => {
  const g = new Mahjong({ rng: random(365) });
  for (const [seat, id] of [115, 113, 114, 112].entries()) {
    assert.equal(g.done, false);
    assert.ok(g.discard(seat, id));
  }
  assert.equal(g.result?.reason, "四风连打");
  assert.equal(g.done, true);
  assert.equal(g.wall.length, 66);
  assert.deepEqual(g.scores, [25000, 25000, 25000, 25000]);
  g.start();
  assert.equal(g.dealer, 0);
  assert.equal(g.honba, 1);
});
test("365 · 第四家改打西风仍继续", () => {
  const g = new Mahjong({ rng: random(365) });
  for (const [seat, id] of [115, 113, 114, 119].entries())
    assert.ok(g.discard(seat, id));
  assert.equal(g.done, false);
  assert.equal(g.turn, 0);
});
test("42 · 德州多次提示不改变下一手底牌、整副余牌或筹码", () => {
  function deal(count) {
    const g = new Poker({ n: 2, rng: random(42) });
    const hints = Array.from({ length: count }, () => g.equity(0, 140));
    assert.ok(g.act(0, "fold"));
    g.start();
    return {
      cards: g.players.map((p) => p.cards.map((c) => c.id)),
      deck: g.deck.map((c) => c.id),
      stacks: g.players.map((p) => p.stack),
    };
  }
  const control = deal(0);
  assert.deepEqual(control.cards[0], [14, 13]);
  for (const n of [1, 3]) assert.deepEqual(deal(n), control);
});
