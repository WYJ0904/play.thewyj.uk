"use strict";

// P4's actor is the permanent index in the players array, including in a
// tournament after eliminations. Wind, button, turn and landlord can change.
const cast = {
  mah: [0, 1, 2, 3],
  // The player keeps the same Mandarin voice across both tables. The last
  // two entries are reserved. Poker's existing two-to-six limit is unchanged.
  poker: [7, 4, 0, 5, 6, 1, 3, 2],
  dd: [7, 3, 2],
};
function voiceFor(game, step, phrase) {
  const { actor, kind } = step;
  // An exhaustive draw is a table announcement. Do not attribute it to
  // the last discarder, and never invent a player for another system event.
  if (game === "mah" && kind === "Exhaustive") return "draw";
  if (!Number.isInteger(actor) || cast[game][actor] == null) return;
  if (game === "dd") {
    if (kind === "Decline" && typeof step.rob === "boolean")
      return step.rob ? "noRob" : "decline";
    if (kind === "Bid" && step.mode === "bid")
      return [1, 2, 3].includes(step.bid) ? "bid" + step.bid : undefined;
  }
  if (!step.noVoice) return phrase;
}
function voiceClip({ game, actor, name }) {
  const id = game === "mah" && name === "draw" ? 0 : cast[game]?.[actor];
  if (id == null) return;
  const pack = game === "mah" ? "ja" : id < 4 ? "zh0" : "zh4";
  return { pack, key: id + "." + name };
}
module.exports = { voiceFor, voiceClip };
