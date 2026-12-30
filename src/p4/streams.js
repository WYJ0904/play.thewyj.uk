"use strict";

// Stateless between decisions. Each rollout draws only from its own closure,
// reconstructed from the acting seat's visible IDs, never from the dealer RNG.
function cardSamples(seat, visibleIds, hint) {
  let state = (hint ? 0x48494e54 : 0x504c4159) + seat;
  for (const id of visibleIds) state = (Math.imul(state, 31) + id + 1) | 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}
module.exports = { cardSamples };
