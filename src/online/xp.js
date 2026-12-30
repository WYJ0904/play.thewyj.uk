"use strict";

const { version } = require("../p4/table");

// The first block starts at level 1. The cost through level 20k is
// 100 * (20 * (1 + ... + k) - 1), with no cost to attain level 1.
function levelFor(xp = 0) {
  if (!Number.isSafeInteger(xp) || xp < 0) throw RangeError("经验无效");
  if (xp < 1900)
    return {
      level: 1 + Math.floor(xp / 100),
      progress: xp % 100,
      required: 100,
    };
  const k = Math.floor(
    (Math.sqrt(1 + 4 * Math.floor((xp + 100) / 1000)) - 1) / 2,
  );
  const rest = xp - (1000 * k * (k + 1) - 100);
  const required = 100 * (k + 1);
  return {
    level: 20 * k + Math.floor(rest / required),
    progress: rest % required,
    required,
  };
}

function multiplier(difficulty) {
  if (difficulty === "easy") return 0.6;
  if (difficulty === "normal") return 1;
  if (difficulty === "hard") return 1.6;
  throw RangeError("难度无效");
}

// Receives a completed unit from the referee. Cash hands accumulate across
// tables. Call with their combined net and mean multiplier on the tenth hand.
function reward({
  game,
  mode,
  n,
  place,
  win,
  net,
  hands,
  multiplier: weight = 1,
}) {
  if (!Number.isFinite(weight) || weight < 0.59999999 || weight > 1.60000001)
    throw RangeError("经验倍率无效");
  let base;
  if (
    game === "dd" &&
    ["bid", "rob"].includes(mode) &&
    typeof win === "boolean"
  )
    base = win ? 20 : 10;
  else if (
    game === "mah" &&
    ["east", "south"].includes(mode) &&
    Number.isInteger(place) &&
    place >= 1 &&
    place <= 4
  )
    base = (mode === "east" ? [60, 50, 40, 30] : [100, 80, 65, 50])[place - 1];
  else if (
    game === "poker" &&
    mode === "tournament" &&
    Number.isInteger(n) &&
    n >= 2 &&
    n <= 6 &&
    Number.isInteger(place) &&
    place >= 1 &&
    place <= n
  )
    base = 20 + (30 * (n - place)) / (n - 1);
  else if (game === "poker" && mode === "cash" && Number.isSafeInteger(net)) {
    if (hands !== 10) return 0;
    base = 20 + Math.sign(net) * 5;
  } else throw RangeError("结算无效");
  // Mean seat/hand weights can land just below a half due to FP arithmetic.
  return Math.round(base * weight + 1e-9);
}

// The cloud calls this on its own final projection after replay. It never
// trusts the pending preview of this result in the browser's outbox.
function soloOutcome(v, config, handId) {
  const { game, mode, n, difficulty } = config;
  if (!v.done) return null;
  let place = 0,
    net = 0,
    win,
    hands = 1;
  if (game === "mah") {
    if (!v.ended) return null;
    place = 1 + v.scores.filter((score) => score > v.scores[0]).length;
    win = place === 1;
    hands = handId;
  } else if (game === "dd") {
    win = (v.last === v.landlord) === (v.landlord === 0);
  } else {
    if (v.players[0].count !== 2) return null;
    if (mode === "tournament") {
      place = v.places[0];
      if (!place) return null;
      win = place === 1;
      hands = handId;
    } else {
      net = v.result.gains[0] - v.players[0].total;
      win = net > 0;
    }
  }
  return {
    game,
    mode,
    n,
    place,
    win,
    net,
    hands,
    multiplier: multiplier(difficulty),
  };
}

function offlineRecord(t) {
  if (t.cursor.seat !== -1) return null;
  const { matchId, handId } = t.cursor;
  const result = soloOutcome(t.view(), t.config, handId);
  if (!result) return null;
  const { seed, state, journal, config } = t.checkpoint();
  return {
    id: "solo/" + matchId + "/" + handId,
    ...result,
    rulesVersion: version.rulesVersion,
    seed,
    difficulty: config.difficulty,
    style: config.style,
    state,
    actions: journal.map(([, { type, arg }]) =>
      arg === undefined ? [type] : [type, arg],
    ),
  };
}

module.exports = { levelFor, reward, multiplier, soloOutcome, offlineRecord };
