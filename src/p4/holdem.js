"use strict";
const { range, standard, cmp, sum } = require("../common");
const { handScore } = require("../poker");
const { cardSamples } = require("./streams");

// Price a call using only layers reachable by this seat. Folded money stays in the pot.
function price(v) {
  const { players, seat, legal } = v,
    me = players[seat];
  const others = range(players.length).filter(
    (i) => i !== seat && !players[i].fold,
  );
  const cap = me.total + legal.call;
  const amounts = players.map((p, i) =>
    i === seat ? cap : Math.min(cap, p.total),
  );
  const layers = [];
  let prev = 0;
  for (const n of [...new Set(amounts)].sort((a, b) => a - b)) {
    const count = amounts.filter((x) => x >= n).length;
    if (count > 1 && n)
      layers.push({
        value: (n - prev) * count,
        against: others.filter(
          (i) => amounts[i] >= n || players[i].stack + players[i].total >= n,
        ),
      });
    prev = n;
  }
  const pot = sum(layers.map((x) => x.value));
  const effective = Math.min(
    me.stack + me.bet,
    Math.max(...others.map((i) => players[i].stack + players[i].bet)),
  );
  const start = (v.dealer + 1) % players.length;
  const order = (i) => (i - start + players.length) % players.length;
  const position =
    others.filter((i) => order(i) < order(seat)).length / others.length;
  return { others, layers, pot, effective, position };
}
function holdem(v, b) {
  const { others, layers, pot, effective, position } = price(v);
  const known = new Set([...v.hand, ...v.board].map((c) => c.id));
  const deck = standard().filter((c) => !known.has(c.id));
  // A human can sit anywhere. The auxiliary sampler never advances a play stream.
  const sample = cardSamples(v.seat, known, b.hint);
  const advanced = b.level === 2 && !b.hint;
  const l = v.legal,
    bb = v.blinds.big,
    me = v.players[v.seat];
  let total = 0,
    weight = 0,
    count = 0;
  while (b.step()) {
    let k = 0,
      w = 1;
    function take() {
      const j = k + Math.floor(sample() * (deck.length - k));
      [deck[j], deck[k]] = [deck[k], deck[j]];
      return deck[k++];
    }
    const board = v.board.slice();
    while (board.length < 5) board.push(take());
    const hero = handScore([...v.hand, ...board]),
      ranks = [];
    for (const i of others) {
      const a = take(),
        c = take();
      ranks[i] = cmp(hero, handScore([a, c, ...board]));
      if (advanced && v.players[i].bet > (v.phase === "pre" ? bb : 0)) {
        // Weight a bettor's plausible holdings on the *current* street only.
        const strong =
          v.phase === "pre"
            ? a.r === c.r ||
              a.r + c.r >= 23 ||
              (a.s === c.s && Math.max(a.r, c.r) === 14)
            : handScore([a, c, ...v.board])[0] >= 2 ||
              [a, c].some((x) => x.r === Math.max(...v.board.map((y) => y.r)));
        const bigBet = v.players[i].bet >= pot / 4;
        w *= strong ? (bigBet ? 3 : 1.6) : bigBet ? 0.45 : 0.85;
      }
    }
    let gain = 0;
    for (const { value, against } of layers) {
      if (!against.some((i) => ranks[i] < 0))
        gain += value / (1 + against.filter((i) => ranks[i] === 0).length);
    }
    total += w * gain;
    weight += w;
    count++;
  }
  if (!count) return;
  const equity = total / weight / Math.max(1, pot);
  const edge = equity - l.call / Math.max(1, pot);
  const usePosition = b.hint ? b.level === 2 : b.level > 0;
  const pressure =
    b.style * 0.055 + (usePosition ? (position - 0.5) * 0.08 : 0);
  const facingRaise = v.high > (v.phase === "pre" ? bb : 0);
  const premium = advanced && facingRaise ? (me.bet > bb ? 0.17 : 0.08) : 0;
  let action = { type: "call" };
  if (l.fold && edge + pressure < 0.025 + premium * 0.6)
    action = { type: "fold" };
  else if (
    l.canRaise &&
    equity + pressure >
      1 / (others.length + 1) + [0.22, 0.15, 0.15][b.level] + premium
  ) {
    const ratio = effective / Math.max(1, pot);
    const size = advanced
      ? ratio < 1.6
        ? 1
        : equity > 0.76
          ? 0.85
          : 0.52
      : 0.55;
    const to =
      ratio < 1.6 && b.level
        ? effective
        : me.bet + l.call + Math.round(pot * (size + 0.12 * b.style));
    const target = Math.min(l.max, Math.max(l.min, to));
    if (target <= effective || l.min === l.max)
      action = { type: "raise", arg: target };
  }
  return {
    action,
    info: { equity, count, position, effective, pot, call: l.call },
    reason:
      "估算权益 " +
      (equity * 100).toFixed(1) +
      "%（" +
      count +
      " 次抽样，含平分，存在误差），跟注 " +
      l.call +
      " 后可争 " +
      pot +
      "，有效筹码 " +
      effective,
  };
}
module.exports = { holdem, price };
