const test = require("node:test"),
  assert = require("node:assert/strict");
const { ddDeck, ddCandidates } = require("../../src/landlord");
const ranks = (o) =>
  o.cards
    .map((x) => x.r)
    .sort((a, b) => a - b)
    .join(",");
function stress(s = "3334445556667778899A") {
  const deck = ddDeck();
  return [...s].map(
    (r) =>
      deck.splice(
        deck.findIndex((c) => c.r === (r === "A" ? 14 : +r)),
        1,
      )[0],
  );
}
test("20 张压力牌只生成一次等价点数组合，原实体接口不变", () => {
  const cards = stress(),
    original = ddCandidates(cards),
    reduced = ddCandidates(cards, null, true);
  assert.equal(original.length, 1159);
  assert.equal(reduced.length, 358);
  assert.deepEqual(new Set(original.map(ranks)), new Set(reduced.map(ranks)));
});
test("困难档只计分一次，映射对应实体", () => {
  const { decide } = require("../../src/p4/decision");
  const { errorFor } = require("../../src/p4/view");
  const v = {
    game: "dd",
    seat: 0,
    hand: stress(),
    played: [],
    current: null,
    landlord: 0,
    last: -1,
    players: [{ count: 20 }, { count: 17 }, { count: 17 }],
    legal: { lead: true, pass: false },
  };
  const finish = decide(v, { difficulty: "hard" });
  assert.equal(finish.action.arg.length, 20);
  assert.equal(finish.used, 0);
  v.hand = stress("33344455566677778899");
  assert.equal(ddCandidates(v.hand).length, 1196);
  const d = decide(v, { difficulty: "hard" });
  assert.equal(errorFor(v, d.action), "");
  assert.equal(d.info.scored, 324);
  assert.equal(d.info.choices, d.info.scored);
});
module.exports = { stress };
