"use strict";
const { range, sum } = require("./common");

// Japanese mahjong: 34 tile types, four physical copies each.
const tType = (x) => (typeof x === "number" ? x : x.t);
const tileDeck = () =>
  range(136).map((id) => ({
    id,
    t: Math.floor(id / 4),
    red: [16, 52, 88].includes(id),
  }));
const honors = ["東", "南", "西", "北", "白", "發", "中"];
const tileName = (t) =>
  t >= 27
    ? honors[t - 27]
    : String((t % 9) + 1) + ["萬", "筒", "索"][Math.floor(t / 9)];
const ends = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
const terminal = (t) => ends.includes(t);
const simple = (t) => !terminal(t);
const isSeq = (a, b, c) => a < 27 && a % 9 <= 6 && b === a + 1 && c === a + 2;
const counts = (tiles) => {
  let c = Array(34).fill(0);
  for (let x of tiles) c[tType(x)]++;
  return c;
};
const shCache = new Map();
function shanten(c, open = 0) {
  const key = c.join("") + "|" + open;
  if (shCache.has(key)) return shCache.get(key);
  let best = 8;
  function rec(i, m, t, p) {
    while (i < 34 && !c[i]) i++;
    if (i === 34) {
      best = Math.min(best, 8 - 2 * m - Math.min(t, 4 - m) - p);
      return;
    }
    if (m === 4) {
      let pairs = 0;
      for (let j = i; j < 34; j++) if (c[j] >= 2) pairs++;
      best = Math.min(best, -(p || pairs ? 1 : 0));
      return;
    }
    if (c[i] >= 3) {
      c[i] -= 3;
      rec(i, m + 1, t, p);
      c[i] += 3;
    }
    if (i < 27 && i % 9 <= 6 && c[i + 1] && c[i + 2]) {
      c[i]--;
      c[i + 1]--;
      c[i + 2]--;
      rec(i, m + 1, t, p);
      c[i]++;
      c[i + 1]++;
      c[i + 2]++;
    }
    if (c[i] >= 2) {
      c[i] -= 2;
      if (!p) rec(i, m, t, 1);
      if (t < 4 - m) rec(i, m, t + 1, p);
      c[i] += 2;
    }
    if (i < 27 && t < 4 - m)
      for (let d = 1; d <= 2; d++)
        if ((i % 9) + d < 9 && c[i + d]) {
          c[i]--;
          c[i + d]--;
          rec(i, m, t + 1, p);
          c[i]++;
          c[i + d]++;
        }
    c[i]--;
    rec(i, m, t, p);
    c[i]++;
  }
  rec(0, open, 0, 0);
  if (!open) {
    let u = c.filter((n) => n > 0).length,
      p = c.filter((n) => n >= 2).length;
    best = Math.min(best, 6 - p + Math.max(0, 7 - u));
    let k = ends.filter((t) => c[t] > 0).length;
    best = Math.min(best, 13 - k - (ends.some((t) => c[t] >= 2) ? 1 : 0));
  }
  if (shCache.size > 45000) shCache.clear();
  shCache.set(key, best);
  return best;
}
function shapes(c, open = 0) {
  if (sum(c) !== (4 - open) * 3 + 2) return [];
  const out = [];
  if (!open) {
    if (c.filter((n) => n === 2).length === 7) out.push({ special: "pairs" });
    if (
      ends.every((t) => c[t] > 0) &&
      ends.some((t) => c[t] >= 2) &&
      c.every((n, t) => !n || terminal(t))
    )
      out.push({ special: "kokushi" });
  }
  for (let pair = 0; pair < 34; pair++)
    if (c[pair] >= 2) {
      c[pair] -= 2;
      function go(gs) {
        let i = c.findIndex((x) => x > 0);
        if (i < 0) {
          if (gs.length === 4 - open) out.push({ pair, gs: [...gs] });
          return;
        }
        if (gs.length >= 4 - open) return;
        if (c[i] >= 3) {
          c[i] -= 3;
          go([...gs, { kind: "trip", t: i, open: false }]);
          c[i] += 3;
        }
        if (i < 27 && i % 9 <= 6 && c[i + 1] && c[i + 2]) {
          c[i]--;
          c[i + 1]--;
          c[i + 2]--;
          go([...gs, { kind: "seq", t: i, open: false }]);
          c[i]++;
          c[i + 1]++;
          c[i + 2]++;
        }
      }
      go([]);
      c[pair] += 2;
    }
  return out;
}
const nextDora = (t) =>
  t < 27
    ? Math.floor(t / 9) * 9 + (((t % 9) + 1) % 9)
    : t < 31
      ? 27 + ((t - 27 + 1) % 4)
      : 31 + ((t - 31 + 1) % 3);
const { scoreMah } = require("./scoring");
module.exports = {
  counts,
  tileName,
  tileDeck,
  shanten,
  shapes,
  scoreMah,
  terminal,
  simple,
  nextDora,
};
