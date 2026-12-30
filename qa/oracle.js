const test = require("node:test");
const { a, G, random } = require("./common");
// Independent five-card multiplicity classification, then enumerate all 21 exclusions.
function five(hand) {
  const counts = {};
  for (const { r } of hand) counts[r] = (counts[r] || 0) + 1;
  const order = Object.keys(counts)
    .map(Number)
    .sort((x, y) => counts[y] - counts[x] || y - x);
  const shape = order.map((r) => counts[r]).join("");
  if (shape !== "11111")
    return [{ 41: 7, 32: 6, 311: 3, 221: 2, 2111: 1 }[shape], ...order];
  const flush = hand.every((c) => c.s === hand[0].s);
  const top =
    order.join() === "14,5,4,3,2"
      ? 5
      : order[0] - order.at(-1) === 4
        ? order[0]
        : 0;
  return top ? [flush ? 8 : 4, top] : [flush ? 5 : 0, ...order];
}
test("T 10000 组独立七取五", () => {
  const rng = random(5820);
  for (let i = 0; i < 10000; i++) {
    const hand = G.shuffle(G.standard(), rng).slice(0, 7);
    let best,
      high = -1;
    for (let j = 0; j < 6; j++)
      for (let k = j + 1; k < 7; k++) {
        const rank = five(hand.filter((_, h) => h !== j && h !== k));
        const score =
          rank.reduce((s, x) => s * 15 + x, 0) * 15 ** (6 - rank.length);
        if (score > high) {
          best = rank;
          high = score;
        }
      }
    a.deepEqual(
      G.handScore(hand),
      best,
      "index " + i + " ids " + hand.map((c) => c.id),
    );
  }
});
