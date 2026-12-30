// Decision diagnostic on identical starting deals. No win-rate inference.
const { a, G, types } = require("./common");
const { paired, rate } = require("./stats");
const p4 = require("./p4");
const { profiles, config } = require("./compare");
const fs = require("node:fs");
function opening(game, seed, profile) {
  const g = p4.create({ ...config(game), ...profile }, seed);
  if (game === "dd") a.ok(g.bid(0, 3));
  const seat = g.turn;
  const opening = g.players.map((p) => (p.hand || p.cards).map((c) => c.id));
  const view = p4.project(game, g, seat);
  const { action } = p4.decide(view, profile);
  a.ok(action);
  a.equal(p4.errorFor(view, action), "");
  a.ok(p4.apply(game, g, action, []));
  let metric;
  if (game === "mah") a.equal(view.drawn, opening[seat].at(-1));
  if (game === "mah")
    metric = Number(
      ["discard", "riichi"].includes(action.type) &&
        action.arg === opening[seat].at(-1),
    );
  if (game === "poker") metric = Number(action.type === "raise");
  if (game === "dd") metric = action.arg.length;
  return { action, metric, opening, seat };
}
const results = [];
for (const game of Object.keys(types)) {
  const rows = G.range(30).map((i) => {
    const seed = 90001 + i,
      choices = profiles.map((v) => opening(game, seed, v));
    for (const c of choices) {
      a.deepEqual(c.opening, choices[0].opening);
      a.equal(c.seat, choices[0].seat);
      a.ok(Number.isFinite(c.metric));
    }
    return {
      seed,
      seat: choices[0].seat,
      choices: choices.map(({ metric, action }) => ({ metric, action })),
    };
  });
  a.equal(new Set(rows.map((r) => r.seed)).size, 30);
  const stats = profiles.map((profile, i) => ({
    profile,
    ...paired(
      rows.map((r) => r.choices[i].metric),
      rows.map((r) => r.choices[0].metric),
    ),
  }));
  if (game !== "dd")
    stats.forEach(
      (entry, i) => (entry.value = rate(rows.map((r) => r.choices[i].metric))),
    );
  console.log(game, JSON.stringify(stats));
  results.push({
    game,
    stats,
    rows,
    differentFromStandard: profiles.map(
      (_, i) =>
        rows.filter(
          (r) =>
            JSON.stringify(r.choices[i].action) !==
            JSON.stringify(r.choices[0].action),
        ).length,
    ),
  });
}
fs.mkdirSync("evidence", { recursive: true });
fs.writeFileSync(
  "evidence/behavior.json",
  JSON.stringify({ engine: "P4", profiles, results, pending: [] }, null, 2),
);
