"use strict";

// A small fixed holdout, separate from the P4/P5 and P7 development deals.
// Rotate the focal player and pair by deal, not by individual seat.
const { one, standard } = require("./compare");
const { levels } = require("../src/p4/decision");
const { mean, paired } = require("./stats");

for (const [game, mode, seats, seeds, metric] of [
  ["dd", "landlord", 3, 48, "win"],
  ["dd", "farmer", 3, 48, "win"],
  ["poker", "casual", 6, 12, "net"],
  ["mah", "east", 4, 6, "net"],
]) {
  const firstSeed = game === "mah" ? 0x71620000 : 0x71600000;
  const results = levels.map((difficulty) => {
    function play(hint) {
      return Array.from({ length: seeds }, (_, i) =>
        mean(
          Array.from(
            { length: seats },
            (_, seat) =>
              one(game, mode, firstSeed + i, seat, {
                ...standard,
                difficulty,
                hint,
              })[metric],
          ),
        ),
      );
    }
    const opponent = play(false);
    const advice = play(true);
    return {
      difficulty,
      opponent,
      advice,
      opponentMean: mean(opponent),
      adviceMean: mean(advice),
      difference: paired(opponent, advice).delta,
    };
  });
  console.log(
    JSON.stringify({
      game,
      mode,
      seats,
      firstSeed,
      seeds,
      metric,
      results,
      hardMinusNormal: paired(results[2].opponent, results[1].opponent).delta,
    }),
  );
}
