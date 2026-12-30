"use strict";
const assert = require("node:assert/strict");
const { create, apply, invariant } = require("../../src/p4/game");
const { project, errorFor } = require("../../src/p4/view");
const { decide, levels, styles } = require("../../src/p4/decision");
const { sum } = require("../../src/common");
const fs = require("node:fs");
const game = process.argv[2],
  n = { mah: 4, poker: 4, dd: 3 }[game];
const samples = Number(process.argv[3] || Math.ceil(1000 / n)),
  times = levels.map(() => []),
  wins = levels.map(() => 0),
  plays = levels.map(() => 0),
  net = levels.map(() => 0);
const seats = levels.map(() => Array(n).fill(0));
let draws = 0,
  decisions = 0,
  levelDiff = 0,
  styleDiff = 0,
  examples = 0;
const start = performance.now();
const startSeed = Number(process.argv[5] || 1);
for (let seed = startSeed; seed < startSeed + samples; seed++) {
  for (let offset = 0; offset < n; offset++) {
    const profile = (i) => (((i + offset) % n) + seed) % 3;
    const g = create(
      {
        game,
        n,
        mode: game === "dd" && seed % 2 ? "rob" : "default",
        style: "balanced",
      },
      seed,
    );
    const played = [];
    for (let step = 0; !g.done; step++) {
      assert.ok(step < 600);
      const i = g.turn,
        k = profile(i),
        v = project(game, g, i, played);
      const before = performance.now(),
        d = decide(v, { difficulty: levels[k] });
      times[k].push(performance.now() - before);
      assert.equal(errorFor(v, d.action), "");
      if (!offset && seed < startSeed + 60 && step % 5 === 0) {
        examples++;
        const diff = (acts) =>
          new Set(acts.map((a) => JSON.stringify(a.action))).size > 1;
        levelDiff += Number(
          diff(levels.map((difficulty) => decide(v, { difficulty }))),
        );
        styleDiff += Number(
          diff(styles.map((style) => decide(v, { difficulty: "hard", style }))),
        );
      }
      const old = g.round;
      assert.ok(apply(game, g, d.action, played));
      if (g.round !== old) played.length = 0;
      invariant(game, g, played);
      decisions++;
    }
    if (game === "poker")
      assert.equal(sum(g.players.map((p) => p.stack)), 1000 * n);
    if (game === "mah" && !g.result.winners) draws++;
    for (let i = 0; i < n; i++) {
      const k = profile(i);
      plays[k]++;
      seats[k][i]++;
      const delta =
        game === "mah"
          ? g.result.net[i]
          : game === "poker"
            ? g.players[i].stack - 1000
            : g.score[i];
      net[k] += delta;
      wins[k] += Number(
        game === "mah" ? !!g.result.winners?.some((w) => w.i === i) : delta > 0,
      );
    }
  }
}
const metrics = times.map((t, i) => {
  t.sort((a, b) => a - b);
  const pct = (p) => +t[Math.ceil(t.length * p) - 1].toFixed(4);
  return {
    difficulty: levels[i],
    seats: seats[i],
    plays: plays[i],
    wins: wins[i],
    net: net[i],
    count: t.length,
    p50: pct(0.5),
    p95: pct(0.95),
    p99: pct(0.99),
    max: pct(1),
    over50: t.filter((x) => x > 50).length,
  };
});
const report = {
  game,
  startSeed,
  node: process.version,
  cpu: require("node:os").cpus()[0].model,
  samples,
  hands: samples * n,
  draws,
  decisions,
  examples,
  levelDiff,
  styleDiff,
  metrics,
  elapsedMs: Math.round(performance.now() - start),
};
console.log(report);
if (process.argv[4])
  fs.writeFileSync(process.argv[4], JSON.stringify(report, null, 2) + "\n");
