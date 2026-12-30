"use strict";
const { a, types, random, pressure, levels } = require("./common");
const { environment, loadMeter, summary } = require("./performance");
const fs = require("node:fs");
const p4 = require("./p4");
a.ok(p4, "Release latency requires P4");
function position(game, difficulty, seed, stress = false) {
  const config = {
    game,
    mode: { mah: "east", dd: "bid", poker: "cash" }[game],
    difficulty,
    style: "balanced",
    n: { mah: 4, dd: 3, poker: 6 }[game],
  };
  const g = p4.create(config, seed);
  if (game === "dd") a.ok(g.bid(0, 3));
  p4.invariant(game, g, []);
  const v = p4.project(game, g, g.turn);
  if (stress) {
    a.equal(v.hand.length, 20);
    v.hand = pressure(); // Synthetic own hand. Never alter the referee.
  }
  return v;
}
function measure(game, difficulty, stress = false) {
  const samples = [],
    decisions = [];
  for (let i = -5; i < 30; i++) {
    const seed = 0x510000 + i;
    const view = position(game, difficulty, seed, stress);
    const start = performance.now();
    const choice = p4.decide(view, { difficulty, style: "balanced" });
    const ms = performance.now() - start;
    a.equal(p4.errorFor(view, choice.action), "");
    if (i >= 0) {
      samples.push(ms);
      decisions.push({
        seed,
        used: choice.used,
        stop: choice.stop,
        action: choice.action.type,
      });
    }
  }
  return {
    game,
    difficulty,
    stress,
    measurement: "decide",
    ...summary(samples),
    samples,
    decisions,
  };
}
// Keep the legacy branch and its legality checks as a separate benchmark.
// Its old PRNG and hint/equity functions never stand in for P4 decisions.
function legacy({ game, difficulty, stress }) {
  const samples = [];
  for (let i = -5; i < 30; i++) {
    const g = new types[game]({ rng: random(0x510000 + i), difficulty, n: 6 });
    if (game === "dd") {
      a.ok(g.bid(0, 3));
      if (stress) g.players[0].cards = pressure();
    }
    const seat = g.turn;
    const start = performance.now();
    const choice =
      game === "poker"
        ? g.equity(seat, { easy: 18, normal: 45, hard: 100 }[difficulty])
        : g.hint(seat);
    const ms = performance.now() - start;
    if (game === "poker") a.ok(choice >= 0 && choice <= 1);
    else if (game === "mah") a.ok(g.legal().discard.includes(choice));
    else a.ok(g.play(seat, choice));
    if (i >= 0) samples.push(ms);
  }
  return {
    game,
    difficulty,
    stress,
    measurement: "hint/equity",
    ...summary(samples),
    samples,
  };
}
// Isolate the runner's legal fallback on a worker error. No artificial
// timer delay is charged to fallback or mixed into successful decisions.
async function fallback(game) {
  const samples = [];
  for (let i = -5; i < 30; i++) {
    const view = position(game, "normal", 0x510000 + i);
    const worker = { postMessage() {}, terminate() {} };
    const runner = p4.runner(() => worker);
    const pending = runner.request(view);
    const start = performance.now();
    worker.onerror();
    const result = await pending;
    const ms = performance.now() - start;
    a.equal(result.stop, "fallback");
    a.equal(p4.errorFor(view, result.action), "");
    if (i >= 0) samples.push(ms);
  }
  return {
    game,
    measurement: "injected worker error to legal fallback (Node ms)",
    ...summary(samples),
    samples,
  };
}
async function main() {
  const results = [],
    load = loadMeter();
  const report = { environment: environment(), load: [], fallback: [] };
  fs.mkdirSync("evidence", { recursive: true });
  for (const game of Object.keys(types)) {
    for (const level of levels) results.push(measure(game, level));
    if (game === "dd") results.push(measure("dd", "hard", true));
    report.fallback.push(await fallback(game));
    report.load.push({ game, ...load() });
    fs.writeFileSync("evidence/latency.json", JSON.stringify(results, null, 2));
    fs.writeFileSync(
      "evidence/latency-load.json",
      JSON.stringify(report, null, 2),
    );
  }
  fs.writeFileSync(
    "evidence/latency-legacy.json",
    JSON.stringify(results.map(legacy), null, 2),
  );
  for (const { samples, decisions, ...r } of results) console.log(r);
}
if (require.main === module) main();
module.exports = { measure };
