"use strict";
const { create, apply, invariant } = require("../src/p4/game");
const { settings, version, checksum } = require("../src/p4/table");
const { errorFor, project, fallback } = require("../src/p4/view");
const { decide, styles } = require("../src/p4/decision");
const { landlord } = require("../src/p4/landlord");
const { soloOutcome } = require("../src/online/xp");

function check(ok) {
  if (!ok) throw Error("单机记录无效");
}

function uint32(value) {
  return Number.isInteger(value) && value >= 0 && value <= 0xffffffff;
}

function unpack(row) {
  check(Array.isArray(row));
  const [type, arg] = row;
  check(typeof type === "string" && type.length <= 8);
  if (["call", "fold", "tsumo", "pass", "abort", "next"].includes(type)) {
    check(row.length === 1);
    return { type };
  }
  check(row.length === 2);
  if (type === "play") {
    check(Array.isArray(arg) && arg.length <= 20 && arg.every(uint32));
    return { type, arg: arg.slice().sort((a, b) => a - b) };
  }
  check(uint32(arg) || (type === "respond" && ["pass", "ron"].includes(arg)));
  return { type, arg };
}

function matches(a, b) {
  if (a.type !== b.type) return false;
  if (a.type !== "play") return a.arg === b.arg;
  return (
    a.arg.length === b.arg.length && b.arg.every((id) => a.arg.includes(id))
  );
}

// Older local tables can resume halfway through a hand. Historical preflop
// folds were legal timeout fallbacks in V1.0/V1.5; accept that same action
// only during offline verification, not from the new live bot strategy.
// Recompute the old hard landlord policy from the same seat view.
function validBotAction(action, view, config) {
  if (
    matches(action, decide(view, config).action) ||
    matches(action, fallback(view)) ||
    (config.game === "poker" &&
      view.phase === "pre" &&
      matches(action, fallback(view, { allowPreflopFold: true })))
  )
    return true;
  if (config.game !== "dd" || config.difficulty !== "hard") return false;
  let used = 0;
  const old = landlord(view, {
    legacy: true,
    level: 2,
    style: styles.indexOf(config.style) - 1,
    more: () => used < 1600,
    step: () => used < 1600 && ++used,
  });
  return !!old && matches(action, old.action);
}

// The client supplies inputs, never a referee object or an XP balance. Replay
// P4 without building or storing the animation and history frames.
async function verifyOffline(record) {
  check(
    record &&
      typeof record === "object" &&
      Object.keys(record).every((key) =>
        [
          "id",
          "rulesVersion",
          "game",
          "mode",
          "n",
          "difficulty",
          "style",
          "seed",
          "state",
          "actions",
          "place",
          "win",
          "net",
          "hands",
          "multiplier",
        ].includes(key),
      ),
  );
  const { id, rulesVersion, game, seed, state, actions } = record;
  const match =
    typeof id === "string" && /^solo\/[\w-]{1,80}\/([1-9]\d{0,5})$/.exec(id);
  check(
    match &&
      rulesVersion === version.rulesVersion &&
      uint32(seed) &&
      uint32(state),
  );
  const lastHand = Number(match[1]);
  check(
    typeof game === "string" && Array.isArray(actions) && actions.length > 0,
  );
  check(
    actions.length <= (game === "mah" ? 4096 : 16000) &&
      lastHand <= actions.length + 1,
  );
  const config = settings(record);
  check(Object.entries(config).every(([k, v]) => record[k] === v));

  const g = create(config, seed),
    played = [],
    canonical = [];
  let hand = 1,
    sampled = 0;
  for (const row of actions) {
    const a = unpack(row);
    canonical.push(a);
    if (g.done) {
      check(
        a.type === "next" && !g.ended && g.champion == null && !g.places?.[0],
      );
      g.start();
      played.length = 0;
      hand++;
      continue;
    }
    // Same command filter as Table.commit. It only needs the legal actions
    // and (for landlord combinations) the acting seat's own cards.
    const legal = g.legal();
    check(!errorFor({ game, legal, hand: g.players[g.turn].cards }, a));
    if (hand === lastHand && g.turn > 0 && sampled < 8) {
      const v = project(game, g, g.turn, played);
      check(validBotAction(a, v, config));
      sampled++;
    }
    const round = g.round;
    check(apply(game, g, a, played));
    if (game === "dd" && round !== g.round) {
      played.length = 0;
      hand++;
    }
  }
  check(hand === lastHand && g.done && state === checksum(g));
  invariant(game, g, played);
  const result = soloOutcome(project(game, g, 0, played), config, hand);
  check(result && Object.entries(result).every(([k, v]) => record[k] === v));

  // Renaming a match or command, or reordering equivalent played cards, does
  // not issue a second receipt. Keep only the digest after validation.
  const data = JSON.stringify([
    game,
    config.mode,
    config.n,
    seed,
    hand,
    canonical,
  ]);
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(data),
  );
  const proof = Array.from(new Uint8Array(digest), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
  return { id, ...result, proof };
}
module.exports = { verifyOffline };
