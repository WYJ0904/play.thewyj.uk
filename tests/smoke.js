// Deterministic regression against the working engine.
// Not a formal rule-compliance test suite.
const assert = require("node:assert/strict");
const G = require("../src/engine.js");
function rng(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
const N = 100;
const summary = [];
for (const [name, C] of [
  ["德州扑克", G.Poker],
  ["斗地主", G.Landlord],
  ["立直麻将", G.Mahjong],
]) {
  let pass = 0,
    maxSteps = 0,
    stepsTotal = 0,
    errors = [],
    wins = 0,
    draws = 0;
  const start = Date.now();
  for (let seed = 1; seed <= N; seed++) {
    try {
      const g = new C({ rng: rng(seed) });
      let steps = 0;
      while (!g.done && steps < 600) {
        steps++;
        assert.equal(
          g.bot(),
          true,
          "bot action rejected: phase=" + g.phase + " turn=" + g.turn,
        );
      }
      assert.ok(g.done, "hand did not terminate");
      if (C === G.Poker)
        assert.equal(
          g.players.reduce((s, p) => s + p.stack, 0),
          6000,
          "virtual chip conservation",
        );
      if (C === G.Landlord)
        assert.equal(
          g.score.reduce((s, p) => s + p, 0),
          0,
          "score conservation",
        );
      if (C === G.Mahjong) {
        assert.equal(
          g.scores.reduce((s, p) => s + p, 0) + 1000 * g.sticks,
          100000,
          "score/stick conservation",
        );
        if (g.result.winners) wins++;
        else draws++;
      }
      pass++;
      maxSteps = Math.max(maxSteps, steps);
      stepsTotal += steps;
    } catch (e) {
      errors.push({ seed, error: String(e.message) });
    }
  }
  summary.push({
    game: name,
    attempts: N,
    passed: pass,
    failed: N - pass,
    maxSteps,
    meanSteps: pass ? Number((stepsTotal / pass).toFixed(2)) : 0,
    ms: Date.now() - start,
    ...(C === G.Mahjong ? { wins, draws } : {}),
    errors,
  });
}
console.log(JSON.stringify(summary, null, 2));
if (summary.some((x) => x.failed)) process.exitCode = 1;
