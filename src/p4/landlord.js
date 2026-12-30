"use strict";
const { ddCandidates, ddClass, ddBeats, ddNames } = require("../landlord");
const { range } = require("../common");
function vector(cards) {
  const a = Array(18).fill(0);
  for (const c of cards) a[c.r]++;
  return a;
}
function search(hand, b) {
  const moves = ddCandidates(hand, null, true)
    .map((x) => vector(x.cards))
    .sort((a, c) => c.reduce((s, n, i) => s + n - a[i], 0));
  const memo = new Map();
  function left(counts) {
    const key = counts.join("");
    if (memo.has(key)) return memo.get(key);
    let best = counts.filter(Boolean).length;
    const pivot = counts.findIndex(Boolean);
    if (best > 1)
      for (const m of moves) {
        if (!m[pivot] || m.some((n, i) => n > counts[i])) continue;
        if (!b.step()) break;
        best = Math.min(best, 1 + left(counts.map((n, i) => n - m[i])));
        if (best === 1) break;
      }
    memo.set(key, best);
    return best;
  }
  return left;
}
// A long straight can strand several low singles. Estimate the number of
// follow-up leads on long hands, without doing exponential partition search.
function groups(counts) {
  const rest = counts.slice();
  let leads = 0;
  for (const n of [3, 2, 1]) {
    for (let start = 3; start <= 14;) {
      if (rest[start] < n) {
        start++;
        continue;
      }
      let end = start + 1;
      while (end <= 14 && rest[end] >= n) end++;
      if (end - start >= [0, 5, 3, 2][n]) {
        for (let i = start; i < end; i++) rest[i] -= n;
        leads++;
      }
      start = end;
    }
  }
  const triples = rest.filter((n) => n === 3).length;
  const wings = rest.filter((n, r) => (n === 1 || n === 2) && r < 15).length;
  return leads + rest.filter(Boolean).length - Math.min(triples, wings);
}
function landlord(v, b) {
  const { seat, hand, legal: l, landlord: boss, last, players } = v;
  const mine = vector(hand);
  const advanced = b.level === 2 && !b.hint;
  // Old in-progress games can include V1.0 bot turns. Only the offline
  // verifier passes legacy, never the live decision or hint entry point.
  const improved = advanced && !b.legacy;
  if (l.bids) {
    const power =
      mine[17] * 3 +
      mine[16] * 2 +
      mine[15] * 1.4 +
      mine[14] * 0.5 +
      mine.filter((n) => n === 4).length * 4 +
      b.style * 0.85 +
      (b.level
        ? Number(mine[16] + mine[17] === 2) +
          mine.filter((n) => n === 3).length * 0.45
        : 0) +
      (advanced ? Math.max(-1, (8 - mine.filter(Boolean).length) * 0.4) : 0);
    let n = power > 8 ? 3 : power > 5.6 ? 2 : power > 3.3 ? 1 : 0;
    if (v.rob) n = Number(n >= (v.bidder < 0 ? 1 : 2));
    return {
      action: { type: "bid", arg: l.bids.includes(n) ? n : 0 },
      reason: "根据高张、炸弹和成组情况叫牌",
    };
  }
  const play = (cards) => ({ type: "play", arg: cards.map((c) => c.id) });
  if (ddBeats(ddClass(hand), v.current?.combo))
    return { action: play(hand), reason: "本手可直接出完" };
  const choices = ddCandidates(hand, v.current?.combo, true);
  if (!choices.length)
    return { action: { type: "pass" }, reason: "没有可压组合" };
  const partner = boss === seat ? -1 : 3 - seat - boss,
    next = (seat + 1) % 3;
  const threat = Math.min(
    ...players
      .filter((_, i) => i !== seat && i !== partner)
      .map((p) => p.count),
  );
  // The farmer immediately before the landlord may cut off a low lead,
  // even a partner's, unless the partner is already close to going out.
  const guard =
    improved &&
    next === boss &&
    l.pass &&
    v.current.combo.n <= 2 &&
    v.current.combo.r < 11 &&
    players[partner].count > 2;
  if (
    l.pass &&
    last === partner &&
    !guard &&
    (players[last].count <= 3 || threat > 2 || next !== boss)
  )
    return { action: { type: "pass" }, reason: "可以压制，保留队友的出牌权" };
  const unseen = range(18).map((r) => (r >= 16 ? 1 : 4));
  for (const c of [...hand, ...v.played]) unseen[c.r]--;
  const pool = choices.map((o) => ({ ...o, remain: mine.slice() }));
  let best = null,
    scored = 0;
  for (const o of pool) {
    if (!b.step()) break;
    const { combo: c, cards, remain: r } = o;
    for (const card of cards) r[card.r]--;
    const bomb = c.type === "rocket" || c.type === "bomb";
    const broken = mine.some((n, i) => n === 4 && r[i] && r[i] !== 4);
    const control = !unseen.slice(c.r + 1).some((n) => n >= c.n);
    // Beginner advice focuses on shedding low cards and saving bombs.
    let score =
      c.n * (b.hint && !b.level ? 2 : 4) -
      c.r * 0.9 -
      (bomb ? 26 - b.style * 7 : 0) -
      (broken ? 24 : 0);
    if (b.level) {
      score -= r.filter(Boolean).length * 3;
      if (!b.hint || b.level === 2)
        score -= r.filter((n) => n === 1).length * 2;
      if ((!b.hint || b.level === 2) && c.n <= 2 && control)
        score += threat <= 2 ? 12 : -4;
      if (!b.hint && c.n === threat && threat <= 2)
        score += l.pass ? c.r * 2 : control ? 10 : -35;
      if (mine[16] && mine[17] && r[16] !== r[17]) score -= 18;
    }
    if (improved) {
      if (hand.length > 12) score -= 13 * groups(r);
      if (guard && c.n <= 2) score += 3 * Math.min(c.r, 13);
      // Protect high singles, pairs and jokers from low-value attachments.
      // The counts are computed from our own cards and the public trick history.
      for (const card of cards) {
        if (card.r >= 14 && card.r !== c.r && !bomb) score -= (card.r - 13) * 5;
      }
      if (c.n <= 2 && !l.pass && threat > 2) {
        if (c.r >= 14) score -= (c.r - 13) * 3;
        if (mine[c.r] > c.n) score -= 6;
      }
    }
    if (advanced) {
      if (c.n <= 2 && control && hand.length - c.n <= 2) score += 36;
      if (
        threat <= 2 &&
        last !== partner &&
        c.n === threat &&
        c.n <= 2 &&
        control
      )
        score += 24;
      if (
        !l.pass &&
        next === partner &&
        players[next].count === c.n &&
        c.n <= 2
      )
        score += 60 - c.r;
      if (l.pass && next === boss && threat === c.n && c.n <= 2)
        score += c.r * 2;
      if (l.pass && last === boss && threat <= 2 && bomb) score += 30;
    }
    o.score = score;
    scored++;
    if (!best || score > best.score) best = o;
  }
  if (!best) return;
  if (advanced && hand.length <= 12 && b.more()) {
    const left = search(hand, b);
    const top = pool.slice(0, scored).sort((a, c) => c.score - a.score);
    let topScore = -Infinity;
    for (const o of top) {
      if (!b.more()) break;
      o.hands = left(o.remain);
      o.score -= (improved ? 13 : 9) * o.hands;
      if (o.hands === 1) {
        const { n, r, type } = o.combo;
        // Highest in its class is a tempo advantage, not a guarantee
        // against a bomb or rocket in another hand.
        const topOfClass =
          type === "rocket" ||
          (n <= 2 && !unseen.slice(r + 1).some((count) => count >= n)) ||
          (type === "bomb" && !unseen.slice(r + 1).includes(4));
        o.score += improved ? (topOfClass ? 140 : 30) : 42;
      }
      if (o.score > topScore) {
        best = o;
        topScore = o.score;
      }
    }
  }
  const info = {
    scored,
    choices: choices.length,
    remaining: best.hands,
    threat,
  };
  if (guard && last === partner && best.combo.r >= 15 && threat > 2)
    return { action: { type: "pass" }, info, reason: "保留大牌，让队友领出" };
  if (improved && l.pass && threat > 3 && best.hands !== 1) {
    const { type, r, n } = best.combo;
    const breaksBomb = mine[r] === 4 && n < 4;
    const breaksRocket = type === "single" && r >= 16 && mine[16] && mine[17];
    if (breaksBomb || breaksRocket)
      return {
        action: { type: "pass" },
        info,
        reason: "保留完整炸弹，等待夺回牌权",
      };
  }
  if (
    l.pass &&
    threat > 2 &&
    ["bomb", "rocket"].includes(best.combo.type) &&
    hand.length > 7 &&
    b.style < 1
  )
    return { action: { type: "pass" }, info, reason: "能压，暂时保留炸弹" };
  return {
    action: play(best.cards),
    info,
    reason:
      ddNames[best.combo.type] +
      "，对方最少剩 " +
      threat +
      " 张" +
      (best.hands ? "，预计余 " + best.hands + " 手" : ""),
  };
}
module.exports = { landlord };
