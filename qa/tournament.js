const test = require("node:test");
const { a, G, random, play, conserve } = require("./common");
const file = "../src/p4/tournament.js";
if (
  !require("node:fs").existsSync(require("node:path").resolve(__dirname, file))
) {
  test.skip("P4 未整合，赛事待测", () => {});
} else {
  const { Tournament, placements, positions } = require(file);
  test("T 同手并列，三转二，8→9 手升盲与重复开局", () => {
    a.deepEqual(placements([10, 10, 5, 30], [0, 0, 0, 55]), [
      { seat: 0, place: 2 },
      { seat: 1, place: 2 },
      { seat: 2, place: 4 },
    ]);
    a.deepEqual(positions([0, 2], 1, 2), { button: 2, sb: 2, bb: 0 });
    const g = new Tournament({ n: 3, rng: random(6) });
    for (let r = 1; r <= 9; r++) {
      a.equal(g.blinds.big, r === 9 ? 20 : 10);
      const pre = JSON.stringify(g);
      a.equal(g.start(), false);
      a.equal(JSON.stringify(g), pre);
      while (!g.done) a.ok(g.act(g.turn, "fold"));
      if (r < 9) a.ok(g.start());
    }
  });
  const p4 = require("./p4");
  const rounds = require("./p4-rounds");
  function tournaments(modern, n) {
    test((modern ? "P4 " : "legacy ") + "T 赛事 " + n + " 席 × 100", () => {
      const record = modern && rounds.log("tournament-" + n);
      let hands = 0;
      for (let seed = 1; seed <= 100; seed++) {
        const profile = rounds.config("poker", "tournament", seed, n);
        const g = modern
            ? p4.create(profile, seed)
            : new Tournament({ n, rng: random(seed) }),
          out = new Set();
        try {
          for (let r = 1; ; r++) {
            a.ok(r <= 2000);
            a.equal(g.round, r);
            hands++;
            let big = 10,
              level = 1;
            while (level * 8 < r && big < 1000 * n) {
              big = [10, 20, 30, 50, 100, 200][level] ?? big * 2;
              level++;
            }
            const b = g.blinds;
            a.deepEqual([b.level, b.big, b.small], [level, big, big / 2]);
            for (const i of out) {
              a.equal(g.players[i].cards.length, 0);
              a.equal(g.players[i].stack, 0);
            }
            for (const [i, paid, expected] of [
              [b.sb, b.paidSmall, b.small],
              [b.bb, b.paidBig, b.big],
            ]) {
              a.ok(!out.has(i));
              a.equal(paid, Math.min(expected, g.opening[i]));
            }
            if (modern) rounds.hand(profile, g);
            else play("poker", g);
            const alive = g.players.filter((p) => p.stack > 0).length;
            g.players.forEach((p, i) => {
              if (!p.stack && !out.has(i)) {
                a.equal(
                  g.places[i],
                  alive +
                    1 +
                    g.players.filter(
                      (q, j) => !q.stack && g.opening[j] > g.opening[i],
                    ).length,
                );
                out.add(i);
              }
            });
            if (alive === 1) {
              a.equal(
                g.champion,
                g.players.findIndex((p) => p.stack),
              );
              a.equal(g.places[g.champion], 1);
              const end = JSON.stringify(g);
              a.equal(g.start(), false);
              a.equal(JSON.stringify(g), end);
              a.equal(out.size, n - 1);
              a.equal(g.players[g.champion].stack, n * 1000);
              if (modern)
                record({
                  ...profile,
                  seed,
                  hands: r,
                  level,
                  champion: g.champion,
                  places: g.places,
                });
              break;
            }
            a.equal(g.champion, null);
            a.ok(g.start());
            conserve("poker", g);
          }
        } catch (e) {
          throw Error("n=" + n + " seed=" + seed + " hand=" + g.round, {
            cause: e,
          });
        }
      }
      console.log({ n, hands });
    });
  }
  for (const modern of [false, true])
    for (let n = 2; n <= 6; n++) tournaments(modern, n);
}
