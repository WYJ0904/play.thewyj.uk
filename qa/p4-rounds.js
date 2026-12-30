"use strict";
// P4 rules and seat policy only. No worker, UI or synthetic change of cards.
// Keep these separate from legacy g.bot(), and from the strength holdout.
const fs = require("node:fs");
const { a, play, levels } = require("./common");
const p4 = require("./p4");

function config(game, mode, seed, n) {
  return {
    game,
    mode,
    n,
    difficulty: levels[seed % 3],
    style: p4.styles[Math.floor(seed / 3) % 3],
  };
}

function hand(profile, g) {
  const { game } = profile;
  const played = [];
  p4.invariant(game, g, played);
  const steps = play(game, g, () => {
    const view = p4.project(game, g, g.turn, played);
    const { action } = p4.decide(view, profile);
    a.equal(p4.errorFor(view, action), "");
    a.ok(p4.apply(game, g, action, played));
    p4.invariant(game, g, played);
    if (game === "dd" && view.phase === "bid")
      g.players.forEach((p, i) =>
        a.equal(p.cards.length, g.landlord === i ? 20 : 17),
      );
    return true;
  });
  a.equal(g.legal(), null);
  if (game === "mah")
    a.deepEqual(
      g.result.net,
      g.scores.map((value, i) => value - g.openingScores[i]),
    );
  if (game === "dd") {
    a.equal(g.players[g.last].cards.length, 0);
    const unit = g.bidTop * g.mult * (g.last === g.landlord ? 1 : -1);
    a.deepEqual(
      g.score,
      g.players.map((_, i) => unit * (g.landlord === i ? 2 : -1)),
    );
  }
  return steps;
}

function log(name) {
  fs.mkdirSync("evidence", { recursive: true });
  const file = "evidence/p4-" + name + ".jsonl";
  fs.writeFileSync(file, "");
  return (row) => fs.appendFileSync(file, JSON.stringify(row) + "\n");
}

function single(game) {
  const record = log(game);
  const counts = Object.fromEntries(levels.map((level) => [level, 0]));
  for (let seed = 1; seed <= 1000; seed++) {
    const mode = {
      dd: seed % 2 ? "rob" : "bid",
      mah: seed % 2 ? "east" : "south",
      poker: "cash",
    }[game];
    const n = { dd: 3, mah: 4, poker: 2 + (seed % 5) }[game];
    const profile = config(game, mode, seed, n);
    try {
      const g = p4.create(profile, seed);
      const steps = hand(profile, g);
      const balance =
        game === "poker"
          ? g.players.map((p) => p.stack)
          : game === "mah"
            ? g.scores
            : g.score;
      record({
        ...profile,
        seed,
        steps,
        balance,
        sticks: g.sticks,
        round: g.round,
        landlord: g.landlord,
        winner: game === "dd" ? g.last : undefined,
        winners:
          game === "mah"
            ? (g.result.winners?.map((w) => w.i) ?? [])
            : undefined,
      });
      counts[profile.difficulty]++;
    } catch (err) {
      throw Error(JSON.stringify({ ...profile, seed }), { cause: err });
    }
  }
  a.deepEqual(counts, { easy: 333, normal: 334, hard: 333 });
  console.log({ game, counts });
}
module.exports = { config, hand, log, single };
