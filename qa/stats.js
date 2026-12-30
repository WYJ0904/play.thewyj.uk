const { a, G, random } = require("./common");
const mean = (xs) => G.sum(xs) / xs.length;
function describe(xs) {
  a.ok(xs.length && xs.every(Number.isFinite));
  const sorted = [...xs].sort((a, b) => a - b);
  const q = (p) => sorted[Math.ceil(sorted.length * p) - 1];
  return {
    n: xs.length,
    mean: mean(xs),
    p50: q(0.5),
    p95: q(0.95),
    p99: q(0.99),
    max: q(1),
  };
}
// Resample whole groups, never seats within the same deal.
function interval(groups) {
  a.ok(groups.length && groups.every(Number.isFinite));
  const n = groups.length,
    point = mean(groups);
  if (n < 2) return { n, mean: point, ci95: null };
  const rng = random(13579),
    boots = [];
  for (let b = 0; b < 4000; b++) {
    let total = 0;
    for (let k = 0; k < n; k++) total += groups[Math.floor(rng() * n)];
    boots.push(total / n);
  }
  boots.sort((a, b) => a - b);
  return { n, mean: point, ci95: [boots[99], boots[3899]] };
}
function paired(values, reference) {
  a.equal(values.length, reference.length);
  return {
    value: interval(values),
    delta: interval(values.map((v, i) => v - reference[i])),
  };
}
function rate(values) {
  a.ok(values.length && values.every((v) => v === 0 || v === 1));
  const n = values.length,
    z = 1.95996398454,
    p = mean(values),
    d = 1 + (z * z) / n;
  const center = (p + (z * z) / (2 * n)) / d;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return {
    n,
    mean: p,
    ci95: [p === 0 ? 0 : center - half, p === 1 ? 1 : center + half],
  };
}
module.exports = { mean, describe, interval, paired, rate };
