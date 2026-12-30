"use strict";
const assert = require("node:assert/strict"),
  fs = require("node:fs");
const G = require("../src/engine"),
  { move, modes } = require("../src/session");
const N = Number(process.env.HANDS || 1000);
function random(seed) {
  return () =>
    (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
}
const pick = (a, r) => a[Math.floor(r() * a.length)];
function player(id, g, r) {
  const l = g.legal(),
    act = (cmd, arg, sel = []) => move(id, g, cmd, arg, sel);
  if (id === "poker") {
    if (l.fold && r() < 0.17) return act("fold");
    if (l.canRaise && r() < 0.28)
      return act(
        "raise",
        pick([l.min, l.max, Math.round((l.min + l.max) / 2)], r),
      );
    return act("call");
  }
  if (id === "dd") {
    if (l.bids) return act("bid", pick(l.bids, r));
    const choices = G.ddCandidates(g.players[0].cards, g.current?.combo);
    if (l.pass && (!choices.length || r() < 0.08)) return act("pass");
    return act(
      "play",
      null,
      r() < 0.45
        ? pick(choices, r).cards.map((x) => x.id)
        : g.hint(0).length
          ? g.hint(0)
          : choices[0].cards.map((x) => x.id),
    );
  }
  if (g.phase === "offer")
    return act(
      "respond",
      l.type === "ron"
        ? "ron"
        : r() < 0.6
          ? pick(G.range(l.options.length), r)
          : "pass",
    );
  if (l.abort) return act("abort");
  if (l.tsumo) return act("tsumo");
  if (l.kan.length) return act("ankan", l.kan[0]);
  if (l.kakan.length) return act("kakan", l.kakan[0]);
  if (l.riichi.length) return act("riichi", null, [pick(l.riichi, r)]);
  return act("discard", null, [r() < 0.16 ? pick(l.discard, r) : g.hint(0)]);
}
const sum = (a) => a.reduce((x, y) => x + y, 0);
const report = { node: process.version, at: new Date(), N, results: [] };
for (const [id, { Type }] of Object.entries(modes)) {
  const t = performance.now(),
    timings = [],
    samples = [],
    events = {},
    levels = { easy: 0, normal: 0, hard: 0 };
  let humanMoves = 0,
    steps = 0,
    max = 0,
    failed = [],
    peak = 0;
  for (let seed = 1; seed <= N; seed++) {
    try {
      const difficulty = Object.keys(levels)[seed % 3],
        rng = random(seed),
        r = random(seed + 12001),
        n = (seed % 5) + 2;
      const g = new Type({
        rng,
        difficulty,
        n,
        rob: seed % 2,
        length: seed % 2 ? 4 : 8,
      });
      levels[difficulty]++;
      let k = 0;
      while (!g.done && ++k < 600) {
        assert.ok(g.turn >= 0 && g.turn < g.players.length);
        if (g.turn === 0) {
          assert.ok(player(id, g, r));
          humanMoves++;
        } else {
          const before = performance.now();
          assert.ok(g.bot());
          timings.push(performance.now() - before);
        }
        steps++;
        if (id === "poker")
          assert.equal(
            sum(g.players.map((p) => p.stack)) + (g.done ? 0 : g.pot()),
            1000 * n,
          );
        if (id === "mah") assert.equal(sum(g.scores) + 1000 * g.sticks, 100000);
        if (id === "dd") assert.equal(sum(g.score), 0);
      }
      assert.ok(g.done);
      max = Math.max(k, max);
      for (const v of g.log)
        for (const s of [
          "全下",
          "弃牌",
          "春天",
          "王炸",
          "炸弹",
          "明杠",
          "加杠",
          "暗杠",
          "立直",
          "自摸",
          "荣和",
          "流局",
          "抢地主",
        ])
          if (v.includes(s)) events[s] = (events[s] || 0) + 1;
    } catch (e) {
      failed.push({ seed, error: e.stack });
      if (failed.length > 4) break;
    }
    const m = process.memoryUsage();
    peak = Math.max(m.heapUsed, peak);
    if (seed % 100 === 0) {
      global.gc?.();
      samples.push({
        seed,
        heapMiB: +(process.memoryUsage().heapUsed / 1048576).toFixed(2),
        rssMiB: +(m.rss / 1048576).toFixed(2),
      });
    }
  }
  timings.sort((a, b) => a - b);
  const result = {
    id,
    levels,
    steps,
    max,
    humanMoves,
    failed,
    events,
    samples,
    peakSampleHeapMiB: peak / 1048576,
    ms: performance.now() - t,
    botTimingsMs: timings,
    botMs: [0.5, 0.95, 0.99, 1].map(
      (q) => timings[Math.floor((timings.length - 1) * q)],
    ),
  };
  console.log(id, steps, failed[0], result.ms, result.botMs);
  if (failed.length) process.exitCode = 1;
  report.results.push(result);
}
fs.mkdirSync("evidence", { recursive: true });
fs.writeFileSync("evidence/simulation.json", JSON.stringify(report, null, 2));
