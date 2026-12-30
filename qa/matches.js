const test = require("node:test");
const { a, G, random, play } = require("./common");
const p4 = require("./p4");
const rounds = require("./p4-rounds");
const { resultRows } = require("../src/p4/records");
for (const game of ["mah", "poker", "dd"])
  test("P4 单局 " + game + " × 1000", () => rounds.single(game));
function matches(modern, length) {
  test((modern ? "P4 " : "legacy ") + "M 整场 " + length + " × 100", () => {
    const mode = length === 4 ? "east" : "south";
    const record = modern && rounds.log(mode);
    let hands = 0,
      negative = 0,
      steps = 0;
    for (let seed = 1; seed <= 100; seed++) {
      try {
        const profile = rounds.config("mah", mode, seed, 4);
        const g = modern
          ? p4.create(profile, seed)
          : new G.Mahjong({ length, rng: random(seed) });
        for (let k = 0; ; k++) {
          a.ok(k < 128);
          a.equal(g.dealer, g.round % 4);
          a.equal(g.wind, g.round < 4 ? 27 : 28);
          steps += modern ? rounds.hand(profile, g) : play("mah", g);
          hands++;
          const bust = g.scores.some((x) => x < 0);
          a.equal(g.ended, bust || (g.round === length - 1 && !g.repeat));
          if (g.ended) {
            negative += +bust;
            a.equal(g.sticks, 0);
            a.equal(g.legal(), null);
            if (modern) {
              const { place, win } = resultRows(profile, "qa", k + 1, g).at(-1);
              const order = [0, 1, 2, 3].sort(
                (i, j) => g.scores[j] - g.scores[i],
              );
              a.equal(place, order.indexOf(0) + 1);
              a.equal(win, order[0] === 0);
              record({
                ...profile,
                seed,
                hands: k + 1,
                order,
                scores: g.scores,
                bust,
              });
            }
            break;
          }
          const expected = g.round + Number(!g.repeat),
            honba = g.repeat || g.result.tenpai ? g.honba + 1 : 0;
          g.start();
          a.deepEqual([g.round, g.honba], [expected, honba]);
        }
      } catch (e) {
        throw Error("seed " + seed, { cause: e });
      }
    }
    console.log({ length, hands, negative, steps });
  });
}
for (const modern of [false, true])
  for (const length of [4, 8]) matches(modern, length);
