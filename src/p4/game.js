"use strict";
const { Mahjong, Landlord, Poker, sum } = require("../engine");
const { Tournament } = require("./tournament");
const { project } = require("./view");
const { chooseCall } = require("./riichi");
const { styles } = require("./decision");
// The referee still decides win priority and simultaneous claims. Only narrow
// its automatic candidates, using the claimant's own observation.
class LocalMahjong extends Mahjong {
  calls(i, t, from) {
    const options = super.calls(i, t, from);
    if (!i || !options.length) return options;
    const v = project("mah", this, i);
    v.legal = { options, t };
    const index = chooseCall(v, {
      style: styles.indexOf(this.profile.style) - 1,
    });
    return index < 0 ? [] : [options[index]];
  }
}
function stream(seed) {
  return () => {
    let s = (seed = (seed + 0x6d2b79f5) >>> 0);
    s = Math.imul(s ^ (s >>> 15), s | 1);
    s ^= s + Math.imul(s ^ (s >>> 7), s | 61);
    return ((s ^ (s >>> 14)) >>> 0) / 4294967296;
  };
}
function create(config, seed, trace) {
  const { game, mode, n, difficulty, style } = config;
  const C = {
    mah: LocalMahjong,
    dd: Landlord,
    poker: mode === "tournament" ? Tournament : Poker,
  }[game];
  const g = new C({
    n,
    difficulty,
    rob: mode === "rob",
    length: mode === "south" ? 8 : 4,
    rng: stream(seed),
    trace,
  });
  g.profile = { difficulty, style };
  return g;
}
function apply(game, g, a, played) {
  const { type: t, arg: x } = a,
    i = g.turn;
  if (game === "poker") return g.act(i, t, x);
  if (game === "dd") {
    if (t === "bid") return g.bid(i, x);
    const cards =
      t === "play" ? g.players[i].cards.filter((c) => x.includes(c.id)) : [];
    const ok = g.play(i, t === "pass" ? [] : x);
    if (ok && t === "play") played.push(...cards);
    return ok;
  }
  if (t === "respond") return g.respond(x);
  if (t === "discard" || t === "riichi") return g.discard(i, x, t === "riichi");
  return g[t](i, x);
}
function invariant(game, g, played) {
  const p = g.players;
  let cards, count;
  const ok = (x) => {
    if (!x) throw Error("对局一致性检查失败");
  };
  ok(g.done ? g.turn === -1 : !!p[g.turn]);
  if (game === "poker") {
    ok(
      p.every(
        (x) =>
          [x.stack, x.bet, x.total].every(
            (k) => Number.isSafeInteger(k) && k >= 0,
          ) && x.bet <= x.total,
      ),
    );
    if (g.blinds)
      ok(sum(p.map((x) => x.stack)) + (g.done ? 0 : g.pot()) === 1000 * g.n);
    if (g.done) ok(sum(g.gains) === g.pot());
    cards = [...g.deck, ...g.board, ...p.flatMap((x) => x.cards)];
    count = 52 - { pre: 0, flop: 1, turn: 2, river: 3 }[g.phase];
  } else if (game === "dd") {
    ok(sum(g.score) === 0);
    cards = [
      ...played,
      ...p.flatMap((x) => x.cards),
      ...(g.landlord < 0 ? g.bottom : []),
    ];
    count = 54;
  } else {
    ok(sum(g.scores) + 1000 * g.sticks === 100000);
    // Each rinshan tile leaves the dead wall, one unseen replacement is not retained by this engine.
    cards = [
      ...g.wall,
      ...g.dead.slice(g.kanCount),
      ...p.flatMap((x) => [
        ...x.hand,
        ...x.river.filter((t) => !t.called),
        ...x.melds.flatMap((m) => m.tiles),
      ]),
    ];
    count = 136 - g.kanCount;
  }
  ok(cards.length === count && new Set(cards.map((c) => c.id)).size === count);
}
module.exports = { create, apply, invariant, stream };
