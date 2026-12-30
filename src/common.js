"use strict";

const range = (n) => Array.from({ length: n }, (_, i) => i);
const shuffle = (a, rng = Math.random) => {
  a = [...a];
  for (let i = a.length - 1; i > 0; i--) {
    let j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
const names = ["你", "北辰", "秋山", "青禾", "石墨", "远川"];
const pick = (a, rng = Math.random) => a[Math.floor(rng() * a.length)];
const sum = (a) => a.reduce((x, y) => x + y, 0);
const standard = () =>
  range(52).map((i) => ({ id: i, r: (i % 13) + 2, s: Math.floor(i / 13) }));
const rankName = (r) =>
  ({ 11: "J", 12: "Q", 13: "K", 14: "A", 15: "2", 16: "小王", 17: "大王" })[
    r
  ] || String(r);
const cmp = (a, b) => {
  for (let i = 0; i < Math.max(a.length, b.length); i++)
    if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) - (b[i] || 0);
  return 0;
};

module.exports = { range, shuffle, names, pick, sum, standard, rankName, cmp };
