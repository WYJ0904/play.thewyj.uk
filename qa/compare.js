const fs = require("node:fs");
const os = require("node:os");
const { Worker, parentPort, workerData } = require("node:worker_threads");
const { a, G, levels, conserve } = require("./common");
const { mean, paired, describe } = require("./stats");
const p4 = require("./p4");
const { settings, version } = require("../src/p4/table");
a.ok(p4, "Formal comparisons require the integrated P4 strategy");
a.deepEqual(p4.levels, levels);
a.deepEqual(p4.styles, ["safe", "balanced", "attack"]);
const standard = { difficulty: "normal", style: "balanced" };
const profiles = [
  standard,
  ...levels
    .filter((l) => l !== "normal")
    .map((difficulty) => ({ ...standard, difficulty })),
  ...["safe", "attack"].map((style) => ({ ...standard, style })),
];
const scenarios = [
  ["poker", "casual"],
  ["dd", "landlord"],
  ["dd", "farmer"],
  ["mah", "east"],
  ["poker", "tournament"],
];
function config(game, mode) {
  // The report names the role and the historic "casual" cohort. Pass actual
  // P4 mode names and player counts through the same validator as Table.
  return settings({
    game,
    mode: game === "dd" ? "bid" : mode === "casual" ? "cash" : mode,
    ...standard,
  });
}
function one(game, mode, seed, seat, profile, decisionMs = []) {
  const g = p4.create(config(game, mode), seed);
  const played = [];
  if (game === "dd") {
    const role = mode === "landlord" ? seat : (seat + 1) % 3;
    for (let i = 0; i < role; i++) a.ok(g.bid(i, 0));
    a.ok(g.bid(role, 3));
    a.equal(g.landlord, role);
  }
  let hands = 0,
    losses = 0,
    passes = 0,
    chances = 0,
    vpip = 0,
    inPlay = 0,
    wins = 0,
    calls = 0;
  for (;;) {
    a.ok(++hands <= 2000);
    p4.invariant(game, g, played);
    let invested = false;
    if (game === "poker" && g.players[seat].cards.length) inPlay++;
    for (let k = 0; !g.done; k++) {
      a.ok(k < 600);
      const i = g.turn,
        own = i === seat,
        options = own ? profile : standard;
      const before = g.players[i],
        phase = g.phase,
        price = before.total,
        held = before.cards?.length;
      if (game === "dd" && own && g.current) chances++;
      const view = p4.project(game, g, i, played);
      const start = own ? performance.now() : 0;
      const { action } = p4.decide(view, options);
      if (own) decisionMs.push(performance.now() - start);
      a.equal(p4.errorFor(view, action), "");
      a.ok(p4.apply(game, g, action, played));
      conserve(game, g);
      p4.invariant(game, g, played);
      if (own && game === "poker" && phase === "pre" && before.total > price)
        invested = true;
      if (own && game === "dd" && before.cards.length === held) passes++;
    }
    vpip += +invested;
    if (game === "mah") {
      losses += Number(g.result.from === seat);
      wins += Number(!!g.result.winners?.some((w) => w.i === seat));
      calls += Number(g.players[seat].melds.some((m) => m.open));
      if (!g.ended) {
        g.start();
        continue;
      }
      const rank =
        1 +
        g.scores.filter(
          (s, i) => s > g.scores[seat] || (s === g.scores[seat] && i < seat),
        ).length;
      return {
        hands,
        rank,
        first: Number(rank === 1),
        net: g.scores[seat] - 25000,
        handWin: wins / hands,
        dealIn: losses / hands,
        open: calls / hands,
      };
    }
    if (game === "dd") {
      a.ok(passes <= chances);
      return {
        win: Number(g.score[seat] > 0),
        net: g.score[seat],
        passes,
        opportunities: chances,
      };
    }
    if (g.players[seat].cards.length)
      wins += Number(g.gains[seat] > g.players[seat].total);
    const net = g.players[seat].stack - 1000;
    if (mode === "tournament") {
      if (g.champion == null) {
        a.ok(g.start());
        continue;
      }
      a.ok(g.places[seat] >= 1 && g.places[seat] <= g.n);
      return {
        place: g.places[seat],
        champion: Number(g.champion === seat),
        eliminated: Number(g.champion !== seat),
        hands,
        inPlay,
        net,
        handWin: wins / inPlay,
        vpip: vpip / inPlay,
      };
    }
    return { bb100: net * 10, net, win: Number(net > 0), vpip };
  }
}
function summarize(results, index) {
  const metrics = {};
  for (const key of Object.keys(results[0][index])) {
    const valid = results.filter(
      (r) => r[index][key] != null && r[0][key] != null,
    );
    metrics[key] = valid.length
      ? paired(
          valid.map((r) => r[index][key]),
          valid.map((r) => r[0][key]),
        )
      : null;
  }
  return metrics;
}
function collectSeed(game, mode, seed, profiles, trial) {
  const seats = config(game, mode).n;
  const timings = profiles.map(() => []);
  const results = [],
    byProfile = [];
  for (const [index, profile] of profiles.entries()) {
    const samples = [];
    for (let seat = 0; seat < seats; seat++) {
      const decisionMs = [];
      try {
        const sample = trial(game, mode, seed, seat, profile, decisionMs);
        a.ok(Object.values(sample).every(Number.isFinite));
        timings[index].push(decisionMs);
        if (game === "dd")
          sample.passRate = sample.opportunities
            ? sample.passes / sample.opportunities
            : null;
        samples.push(sample);
      } catch (e) {
        throw Error(
          JSON.stringify({ game, mode, seed, seat, profile }) + " " + e.stack,
        );
      }
    }
    byProfile.push(samples);
    const group = Object.fromEntries(
      Object.keys(samples[0])
        .filter((k) => k !== "passRate")
        .map((k) => [k, mean(samples.map((s) => s[k]))]),
    );
    if (game === "dd") {
      const pass = group.passes,
        op = group.opportunities;
      group.passRate = op ? pass / op : null;
    }
    results.push(group);
  }
  return { seed, results, byProfile, timings };
}
function aggregate(game, mode, profiles, rows) {
  a.ok(rows.length);
  a.equal(new Set(rows.map((r) => r.seed)).size, rows.length);
  const seats = config(game, mode).n;
  const stats = profiles.map((profile, i) => {
    const times = rows.flatMap((r) => r.timings[i].flat());
    return {
      profile,
      metrics: summarize(
        rows.map((r) => r.results),
        i,
      ),
      bySeat: G.range(seats).map((seat) =>
        summarize(
          rows.map((r) => r.byProfile.map((p) => p[seat])),
          i,
        ),
      ),
      decisionMs: times.length ? describe(times) : null,
    };
  });
  return {
    game,
    mode,
    seats,
    trials: seats * rows.length * profiles.length,
    rows: rows.map(({ seed, results, byProfile }) => ({
      seed,
      results,
      byProfile,
    })),
    stats,
  };
}
function compare(game, mode, seeds, profiles, trial = one) {
  return aggregate(
    game,
    mode,
    profiles,
    seeds.map((seed) => collectSeed(game, mode, seed, profiles, trial)),
  );
}

// Partition complete seed groups only. Never branch on measured latency.
// Keep completed trials on disk, even when a later shard fails.
async function sharded(game, mode, seeds, count, record) {
  const rows = new Map();
  const jobs = G.range(count).map(
    (id) =>
      new Worker(__filename, {
        workerData: {
          game,
          mode,
          seeds: seeds.filter((_, i) => i % count === id),
        },
      }),
  );
  try {
    await Promise.all(
      jobs.map(
        (job, shard) =>
          new Promise((resolve, reject) => {
            job.once("error", reject);
            job.once("exit", (code) =>
              code ? reject(Error("Strength shard exited " + code)) : resolve(),
            );
            job.on("message", (row) => {
              try {
                a.ok(!rows.has(row.seed));
                rows.set(row.seed, row);
                row.byProfile.forEach((samples, i) =>
                  samples.forEach((sample, seat) =>
                    record({
                      game,
                      mode,
                      seed: row.seed,
                      shard,
                      seat,
                      profile: profiles[i],
                      sample,
                      decisionMs: row.timings[i][seat],
                    }),
                  ),
                );
              } catch (err) {
                reject(err);
              }
            });
          }),
      ),
    );
  } finally {
    await Promise.all(jobs.map((job) => job.terminate()));
  }
  a.equal(rows.size, seeds.length);
  return aggregate(
    game,
    mode,
    profiles,
    seeds.map((seed) => rows.get(seed)),
  );
}
async function main() {
  const workers = Math.min(
    6,
    Math.max(1, Math.floor(os.availableParallelism() / 2)),
  );
  const report = {
    engine: "P4",
    version,
    profiles,
    pending: scenarios.map(([game, mode]) => game + "/" + mode),
    results: [],
    runtime: {
      cpu: os.cpus()[0].model,
      parallelism: os.availableParallelism(),
      workers,
      node: process.version,
      start: new Date(),
    },
    raw: "compare-trials.jsonl",
    method: [
      "Seeds 0x5ac20000 through 0x5ac200c7 reserved in qa/REPORT.md. Historical P4 comparisons used 1-336 and 10003-10338 or subsets.",
      "200 paired deals per cohort. Rotate all seats before bootstrapping 4000 seed groups. Opponents normal balanced.",
      "rows[].byProfile[profileIndex][seat]. Decision ms are pooled synchronous decide calls of the focal seat only, excluding projection, referee, Worker and UI.",
      "Parallel seed shards under load. Timings are diagnostic only. Run latency separately for serial measurements.",
      "Mahjong automatic calls for seats 1-3 use the balanced table profile. Seat 0 responds explicitly. Hand rates are per match.",
      "Poker seat 0 uses the hint sampling stream. Tournament inPlay excludes hands after elimination. Net is virtual chips at completion.",
      "DD bid fixed at 3. Farmer faces landlord at next seat only. Pass rate is undefined without opportunities.",
      "95% intervals are unadjusted. Matching the initial deal does not match later branches or establish strict ordering.",
    ],
  };
  fs.mkdirSync("evidence", { recursive: true });
  const seeds = G.range(200).map((i) => 0x5ac20000 + i);
  const raw = fs.openSync("evidence/" + report.raw, "wx");
  try {
    let trials = 0;
    for (const [game, mode] of scenarios) {
      const start = performance.now();
      const r = await sharded(game, mode, seeds, workers, (row) => {
        fs.writeFileSync(raw, JSON.stringify(row) + "\n");
        trials++;
        if (trials % 500 === 0)
          console.log(game, mode, trials, new Date().toISOString());
      });
      r.elapsedMs = performance.now() - start;
      a.deepEqual(
        r.rows.map((row) => row.seed),
        seeds,
      );
      a.equal(r.rows.length, 200);
      a.ok(r.stats.every((s) => s.decisionMs?.n > 0));
      a.equal(r.stats.length, 5);
      report.results.push(r);
      report.pending.shift();
      report.trials = trials;
      if (!report.pending.length) {
        a.equal(trials, 22000);
        report.runtime.end = new Date();
      }
      console.log(
        game,
        mode,
        JSON.stringify(r.stats.map(({ bySeat, ...group }) => group)),
      );
      fs.writeFileSync(
        "evidence/compare.json",
        JSON.stringify(report, null, 2),
      );
    }
    a.equal(report.pending.length, 0);
  } finally {
    fs.closeSync(raw);
  }
}
if (require.main === module) {
  if (parentPort) {
    const { game, mode, seeds } = workerData;
    for (const seed of seeds)
      parentPort.postMessage(collectSeed(game, mode, seed, profiles, one));
  } else {
    main().catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
  }
}
module.exports = { compare, one, standard, profiles, config, sharded };
