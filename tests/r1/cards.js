"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { chips, values, breakdown } = require("../../src/art/chips");
const { table } = require("../../src/p4/table");
const { adapt } = require("../../src/project");
const { layout } = require("../../src/surface");
const { plan } = require("../../src/timeline");
const { plan: compile } = require("../../src/presentation/plan");

test("九档筹码按整数分解，金额不取整，空仓无伪造筹码", () => {
  assert.equal(chips(0), "");
  assert.equal(new Set(values).size, 9);
  for (const n of values) {
    assert.ok(chips(n).includes('data-value="' + n + '"'));
    assert.ok(chips(n).includes(">" + n + "</text>"));
  }
  for (let n = 0; n <= 6000; n++)
    for (const cap of [500, 5000])
      assert.equal(breakdown(n, cap).reduce((s, g) => s + g.value * g.count, 0), n);
  assert.throws(() => chips(NaN), RangeError);
  assert.throws(() => chips(0.5), RangeError);
});

function scene(t, w, h) {
  const { game } = t.config;
  return layout(game, adapt(t.view(), t.config, t.events()), [], w, h);
}
const point = (p) => [p.x, p.y];

test("2–6 座休闲与锦标赛盲注来自本人筹码，落点与静态下注重合", () => {
  for (const mode of ["cash", "tournament"])
    for (let n = 2; n <= 6; n++) {
      const t = table({ game: "poker", n, mode, seed: 14 });
      for (const [width, height] of [[1440, 762], [667, 275], [892, 317], [412, 740]]) {
        const s = scene(t, width, height);
        const blind = plan(null, s, t.events()).find((step) => step.kind === "Blind");
        const { sb, bb, paidSmall, paidBig } = t.view().blinds;
        for (const [k, i, amount] of [[0, sb, paidSmall], [1, bb, paidBig]]) {
          const m = blind.moves[k];
          assert.deepEqual(point(m.from), point(s.parts.get("stack" + i)));
          assert.deepEqual(point(m.to), point(s.parts.get("bet" + i)));
          assert.equal(+m.to.face, amount);
          assert.ok(m.to.w >= 19 && m.to.w >= .47 * s.parts.get("slot0").w);
          assert.equal(m.to.w, s.chipSize);
        }
      }
    }
});
test("实付跟注、合并收池及派彩轨迹遵循裁判，烧牌只移动牌背", async () => {
  const t = table({ game: "poker", n: 2, mode: "tournament", seed: 11 });
  const s = () => scene(t, 892, 317);
  const before = s();
  t.submit(t.command({ type: "raise", arg: 1000 }));
  const raised = s();
  assert.equal(+plan(before, raised, t.events())[0].moves[0].from.face, 995);
  await t.decide(() => ({ action: { type: "call" } }));
  const final = s(), facts = t.events();
  const steps = plan(raised, final, facts);
  const track = compile("poker", 0, steps);
  assert.equal(track.steps.length, steps.length);
  const pay = steps.find((e) => e.kind === "AllIn").moves[0];
  assert.equal(+pay.from.face, 990);
  const collected = steps.find((e) => e.kind === "Collect")
    .moves.filter((m) => m.type === "chip");
  assert.equal(collected[1].key, pay.key);
  assert.deepEqual(collected.map((m) => +m.to.face), [1000, 1000]);
  for (const m of collected) assert.deepEqual(point(m.to), point(final.parts.get("pot")));
  assert.equal(steps.filter((e) => e.kind === "Burn").length, 3);
  for (const step of steps) {
    if (step.kind === "Burn") {
      const [m] = step.moves;
      assert.deepEqual(point(m.from), point(final.packet));
      assert.deepEqual(point(m.to), point(final.burn));
      assert.equal(m.to.face, undefined);
    }
    if (step.kind === "Award")
      facts[step.sourceIndex].payouts.forEach(({ actor, amount }, j) => {
        assert.equal(+step.moves[j].to.face, amount);
        assert.deepEqual(point(step.moves[j].to), point(final.bank[actor]));
      });
  }
});
test("弃牌进入弃牌堆，未匹配筹码退回相应玩家", () => {
  const t = table({ game: "poker", n: 2, seed: 5 });
  const before = scene(t, 667, 275);
  t.submit(t.command({ type: "fold" }));
  const s = scene(t, 667, 275);
  const steps = plan(before, s, t.events());
  for (const m of steps[0].moves) {
    assert.deepEqual(point(m.to), point(s.parts.get("muck")));
    assert.equal(m.to.visibility, "back");
  }
  const refund = steps.find((e) => e.kind === "Refund");
  assert.equal(+refund.moves[0].from.face, 5);
  assert.deepEqual(point(refund.moves[0].to), point(s.bank[1]));
});
test("斗地主叫分、叫抢和真实行动者，地主的三张牌先收再理", () => {
  for (const mode of ["bid", "rob"]) {
    const t = table({ game: "dd", mode, seed: 14 });
    const before = scene(t, 892, 317);
    const arg = mode === "bid" ? 3 : 1;
    t.submit(t.command({ type: "bid", arg }));
    const s = scene(t, 892, 317);
    const steps = plan(before, s, t.events());
    assert.equal(steps[0].actor, 0);
    assert.equal(steps[0].bid, arg);
    assert.equal(steps[0].mode, mode);
    assert.equal(steps[0].rob, false);
    if (mode === "bid") {
      const take = steps.find((e) => e.kind === "TakeBottom");
      const sort = steps.find((e) => e.kind === "Sort");
      assert.equal(take.moves.length, 3);
      for (const m of take.moves) {
        const shift = sort.moves.find((q) => q.key === m.key);
        assert.deepEqual(point(shift.from), point(m.to));
        assert.deepEqual(point(shift.to), point(s.parts.get(m.key)));
      }
    }
  }
});
