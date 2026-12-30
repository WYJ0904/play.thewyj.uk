"use strict";
// Scripted referee fixture, not a game strategy or a random match sample.
// A number is a discard, "pass" declines an offer. No state or wall edits.
const config = { game: "mah", seed: 106, style: "attack" };
const actions = [
  20, 70, 54, 83, 102, 99, 13, 65, 49, 33, 16, 36, 80, 34, 62, 24,
  12, 21, 92, 106, 66, 71, 53, 51, 96, 85, 107, 38, 114, 109, 68, 2,
  41, 127, 30, 59, 37, 124, 45, 79, 135, 126, 43, "pass", 0, 110,
  133, 27, 48, 132, 112, 23, 104, 122, 67, 97, 7, "pass", 78, 89, 39, 77,
].map((arg) => ({ type: arg === "pass" ? "respond" : "discard", arg }));
actions.push({ type: "kakan", arg: 1 }, { type: "respond", arg: "ron" });
module.exports = { config, actions };
