"use strict";

// Called once per result boundary with chronological human performance.
// A single sample represents a completed outcome, never a single action.
function publicDifficulty(samples, previous = "normal") {
  const window = samples
    .filter((x) => Number.isFinite(x) && x >= 0 && x <= 1)
    .slice(-8);
  if (window.length < 4) return "normal";
  // Keep repeated boundary values (e.g. eight 0.55s) on the threshold.
  const mean = Number(
    (window.reduce((total, x) => total + x, 0) / window.length).toFixed(8),
  );
  // A return through normal and a separate exit threshold avoid oscillation.
  if (previous === "hard") return mean < 0.55 ? "normal" : "hard";
  if (previous === "easy") return mean > 0.45 ? "normal" : "easy";
  return mean >= 0.7 ? "hard" : mean <= 0.3 ? "easy" : "normal";
}
module.exports = { publicDifficulty };
