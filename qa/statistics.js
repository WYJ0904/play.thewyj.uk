const test = require("node:test");
const { a } = require("./common");
const { describe, paired } = require("./stats");
const { compare, one, standard } = require("./compare");
test("分位数与按牌序配对，不能把座次当独立样本", () => {
  a.deepEqual(describe([5, 1, 2, 4]), {
    n: 4,
    mean: 3,
    p50: 2,
    p95: 5,
    p99: 5,
    max: 5,
  });
  a.throws(() => describe([]));
  a.throws(() => paired([1], [2, 3]));
  const r = compare(
    "poker",
    "casual",
    [100, 200, 300],
    [standard, { ...standard, style: "attack" }],
    (g, m, s, i, p) => ({ score: s + i + Number(p.style === "attack") }),
  );
  a.deepEqual(r.stats[1].metrics.score.delta, { mean: 1, n: 3, ci95: [1, 1] });
});
test("对照管线单例自检，不计入正式样本", () => {
  for (const [game, mode] of [
    ["mah", "east"],
    ["poker", "casual"],
    ["poker", "tournament"],
    ["dd", "farmer"],
    ["dd", "landlord"],
  ]) {
    const v = one(game, mode, 9, 1, standard);
    a.ok(Object.values(v).every(Number.isFinite));
    a.deepEqual(one(game, mode, 9, 1, standard), v);
  }
});
test("同一留出组的座次与策略必须完整，缺少跟牌机会不算零", () => {
  const trial = (g, m, s, seat) => ({
    passes: seat === 2 ? 1 : 0,
    opportunities: seat,
  });
  const r = compare("dd", "farmer", [12, 13], [standard], trial);
  a.equal(r.trials, 6);
  a.equal(r.stats[0].bySeat[0].passRate, null);
  a.equal(r.stats[0].bySeat[1].passRate.value.mean, 0);
  a.equal(r.stats[0].bySeat[2].passRate.value.mean, 0.5);
  a.equal(r.stats[0].metrics.passRate.value.mean, 1 / 3);
  a.throws(() => compare("dd", "farmer", [12, 12], [standard], trial));
});
test("两个独立检查种子按分片和串行运行，逐座结果和区间一致", async () => {
  const { profiles, sharded } = require("./compare");
  const seeds = [7, 8],
    raw = [];
  const r = await sharded("dd", "landlord", seeds, 2, (row) => raw.push(row));
  a.equal(raw.length, 30);
  a.deepEqual(
    r.rows.map((x) => x.seed),
    seeds,
  );
  a.equal(new Set(raw.map((x) => x.shard)).size, 2);
  a.equal(
    new Set(
      raw.map((x) =>
        [x.seed, x.seat, x.profile.style, x.profile.difficulty].join(),
      ),
    ).size,
    30,
  );
  for (const [i, profile] of profiles.entries()) {
    const ms = raw
      .filter((row) => row.profile === profile)
      .sort((a, b) => a.seed - b.seed || a.seat - b.seat)
      .flatMap((row) => row.decisionMs);
    a.deepEqual(r.stats[i].decisionMs, describe(ms));
  }
  const serial = compare("dd", "landlord", seeds, profiles);
  for (const run of [r, serial])
    for (const stat of run.stats) delete stat.decisionMs;
  a.deepEqual(r, serial);
});
