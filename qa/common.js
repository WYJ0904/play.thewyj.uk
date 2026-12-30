const G = require("../src/engine");
const a = require("node:assert/strict");
const random = (seed) => () =>
  (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
const types = { mah: G.Mahjong, poker: G.Poker, dd: G.Landlord };
const levels = ["easy", "normal", "hard"];
const cards = (ranks) => {
  const deck = G.ddDeck();
  return ranks.map((r) => {
    const i = deck.findIndex((c) => c.r === r);
    a.ok(i >= 0);
    return deck.splice(i, 1)[0];
  });
};
const pressure = () =>
  cards([3, 3, 3, 4, 4, 4, 5, 5, 5, 6, 6, 6, 7, 7, 7, 8, 8, 9, 9, 14]);
function conserve(id, g) {
  if (id === "mah") a.equal(G.sum(g.scores) + 1000 * g.sticks, 100000);
  if (id === "poker")
    a.equal(
      G.sum(g.players.map((p) => p.stack)) + (g.done ? 0 : g.pot()),
      g.n * 1000,
    );
  if (id === "dd") a.equal(G.sum(g.score), 0);
}
function play(id, g, step = () => g.bot()) {
  let count = 0;
  conserve(id, g);
  while (!g.done) {
    a.ok(++count <= 600, "step limit");
    a.ok(step());
    conserve(id, g);
  }
  return count;
}
module.exports = {
  a,
  G,
  levels,
  types,
  random,
  conserve,
  play,
  cards,
  pressure,
};
