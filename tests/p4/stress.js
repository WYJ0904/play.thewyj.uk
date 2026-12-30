// Keep the old hint and the new decision on the same constructed hand.
// Only the requested seat is synthetic. Neither sample represents full game latency.
const { Landlord, ddDeck, ddCandidates } = require("../../src/landlord");
const { decide } = require("../../src/p4/decision");
const { project, errorFor } = require("../../src/p4/view");
const assert = require("node:assert/strict");
function measure(run) {
  for (let i = 0; i < 5; i++) run();
  const ms = [];
  for (let i = 0; i < 30; i++) {
    const start = performance.now();
    run();
    ms.push(performance.now() - start);
  }
  ms.sort((x, y) => x - y);
  return { p50: ms[14], p95: ms[28], max: ms[29] };
}
const result = [];
for (const ranks of ["3334445556667778899A", "33344455566677778899"]) {
  const deck = ddDeck(),
    g = new Landlord({ difficulty: "hard" });
  g.bid(0, 3);
  const cards = (g.players[0].cards = [...ranks].map(
    (x) =>
      deck.splice(
        deck.findIndex((c) => c.r === (x === "A" ? 14 : +x)),
        1,
      )[0],
  ));
  const v = project("dd", g, 0);
  const run = () => decide(v, { difficulty: "hard" });
  const d = run();
  assert.equal(errorFor(v, d.action), "");
  result.push({
    ranks,
    candidates: ddCandidates(cards).length,
    reduced: ddCandidates(cards, null, true).length,
    scored: d.info?.scored ?? 0,
    baseline: measure(() => g.hint(0)),
    p4: measure(run),
  });
}
console.log(result);
if (process.argv[2])
  require("node:fs").writeFileSync(
    process.argv[2],
    JSON.stringify(result, null, 2) + "\n",
  );
