"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { publicDifficulty } = require("../../src/online/difficulty");
const { decide, levels } = require("../../src/p4/decision");
const { create, apply } = require("../../src/p4/game");
const { project, errorFor, fallback } = require("../../src/p4/view");
const { table } = require("../../src/p4/table");
const { runner } = require("../../src/p4/runner");
const { landlord } = require("../../src/p4/landlord");
const { cards } = require("../../qa/common");

test("public difficulty uses multiple outcomes, a sliding window and hysteresis", () => {
  const strong = [1, 1, 1, 0];
  const weak = [0, 0, 0, 1];
  assert.equal(publicDifficulty([1, 1, 1, -1, 1.5, NaN, "1"]), "normal");
  assert.equal(publicDifficulty(strong), "hard");
  assert.equal(publicDifficulty(weak), "easy");
  assert.equal(publicDifficulty([...strong, 0]), "normal");
  assert.equal(publicDifficulty([...strong, 0], "hard"), "hard");
  assert.equal(publicDifficulty([...weak, 1], "easy"), "easy");
  assert.equal(publicDifficulty([...strong, 0, 0], "hard"), "normal");
  assert.equal(publicDifficulty([...weak, 1, 1], "easy"), "normal");
  const recent = [...strong, ...weak, ...weak];
  assert.equal(publicDifficulty(recent, "hard"), "normal");
  assert.equal(publicDifficulty(recent), "easy");
  assert.equal(publicDifficulty(strong, "easy"), "normal");
  assert.equal(publicDifficulty(Array(8).fill(0.55), "hard"), "hard");
  assert.equal(publicDifficulty(Array(8).fill(0.45), "easy"), "easy");
});

for (const [game, n, budgets] of [
  ["dd", 3, [300, 450, 1200]],
  ["mah", 4, [14, 300, 480]],
  ["poker", 4, [12, 32, 96]],
]) {
  test(
    game +
      " seat-specific hints are legal, bounded and independent of hidden hands and dealing",
    () => {
      const config = { game, n, style: "balanced" };
      const g = create(config, 457);
      const twin = create(config, 457);
      const played = [],
        reference = [],
        seats = new Set();
      for (let step = 0; !g.done; step++) {
        assert.ok(step < 600);
        const seat = g.turn;
        const v = project(game, g, seat, played);
        assert.deepEqual(v, project(game, twin, seat, reference));
        if (!seats.has(seat)) {
          seats.add(seat);
          const [x, y] = g.players
            .filter((_, i) => i !== seat)
            .map((p) => p.cards ?? p.hand);
          [x[0], y[0]] = [y[0], x[0]];
          const swapped = project(game, g, seat, played);
          [x[0], y[0]] = [y[0], x[0]];
          for (const [i, difficulty] of levels.entries()) {
            const opts = { difficulty, hint: true };
            const d = decide(v, opts);
            assert.equal(errorFor(v, d.action), "");
            assert.deepEqual(decide(swapped, { ...opts, nodes: 100000 }), d);
            assert.ok(d.used <= budgets[i]);
            if (game === "poker") {
              assert.equal(d.used, budgets[i]);
              assert.equal(decide(v, { difficulty }).used, [16, 48, 128][i]);
            }
          }
        }
        // The same referee inputs isolate the effect of extra strategy work.
        decide(v, {
          difficulty: publicDifficulty(step % 2 ? [1, 1, 1, 1] : [0, 0, 0, 0]),
        });
        const action =
          game === "poker"
            ? { type: "call" }
            : v.legal.bids
              ? { type: "bid", arg: step === 2 ? 3 : 0 }
              : fallback(v);
        assert.ok(apply(game, g, action, played));
        assert.ok(apply(game, twin, action, reference));
      }
      assert.equal(seats.size, n);
      assert.deepEqual(project(game, g), project(game, twin));
      g.start();
      twin.start();
      assert.deepEqual(g.players, twin.players);
      assert.deepEqual(g.wall ?? g.deck, twin.wall ?? twin.deck);
      assert.deepEqual(g.dead, twin.dead);
    },
  );
}

test("hard landlord plans a two-lead finish, advice does not run the endgame search", () => {
  const v = {
    game: "dd",
    hand: cards([3, 3, 17]),
    played: [],
    seat: 0,
    last: -1,
    landlord: 0,
    legal: { lead: true, pass: false },
    players: [{ count: 3 }, { count: 9 }, { count: 8 }],
  };
  const opponent = decide(v, { difficulty: "hard" });
  const advice = decide(v, { difficulty: "hard", hint: true });
  assert.deepEqual(opponent.action.arg, [v.hand[2].id]);
  assert.equal(opponent.info.remaining, 1);
  assert.equal(advice.info.remaining, undefined);
  assert.equal(errorFor(v, advice.action), "");
  assert.ok(opponent.used > advice.used);
});

test("hard farmer can block a low single in front of the landlord", () => {
  const v = {
    game: "dd",
    hand: cards([4, 10, 13, 15]),
    played: cards([3]),
    seat: 0,
    last: 2,
    landlord: 1,
    legal: { lead: false, pass: true },
    players: [{ count: 4 }, { count: 9 }, { count: 8 }],
    current: { combo: { type: "single", n: 1, len: 1, r: 3 } },
  };
  assert.equal(decide(v).action.type, "pass");
  assert.equal(
    landlord(v, { level: 2, legacy: true, style: 0 }).action.type,
    "pass",
  );
  assert.deepEqual(decide(v, { difficulty: "hard" }).action.arg, [
    v.hand[2].id,
  ]);
});

test("local runner forwards hint intent without submitting it or forwarding a seed", async () => {
  const t = table({ game: "poker", n: 2, seed: 42, difficulty: "hard" });
  const before = t.checkpoint();
  let packet;
  const worker = {
    postMessage(m) {
      packet = structuredClone(m);
      this.onmessage({
        data: { ticket: m.ticket, ...decide(m.view, m.options) },
      });
    },
  };
  const r = runner(() => worker);
  const hint = await t.decide(r.request, { hint: true, seed: 42 });
  assert.equal(packet.options.hint, true);
  assert.equal(packet.options.seed, undefined);
  assert.equal(hint.used, 96);
  assert.deepEqual(t.checkpoint(), before);
});
