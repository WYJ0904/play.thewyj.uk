"use strict";
const handsPerLevel = 8,
  initial = 1000;
const bigBlinds = [10, 20, 30, 50, 100, 200];
function blinds(completed, n) {
  let level = 0,
    big = bigBlinds[0];
  while ((level + 1) * handsPerLevel <= completed && big < n * initial) {
    big = bigBlinds[++level] ?? big * 2;
  }
  return { level: level + 1, small: big / 2, big };
}
module.exports = { blinds, handsPerLevel, initial };
