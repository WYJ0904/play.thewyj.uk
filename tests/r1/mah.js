"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { table } = require("../../src/p4/table");
const { adapt } = require("../../src/project");
const { layout } = require("../../src/surface");
const { plan } = require("../../src/timeline");
const { plan: compile } = require("../../src/presentation/plan");
const { dense } = require("../../qa/fixtures");

const parts = (s, kind) => [...s.parts.values()].filter((p) => p.kind === kind);
const project = (t) => adapt(t.view(), t.config, t.events());
const sizes = [
  [360, 632],
  [412, 742],
  [667, 280],
  [740, 303],
  [892, 355],
  [1280, 582],
  [1440, 762],
  [720, 620],
  [960, 720],
];

function bounds(p) {
  const sideways = p.a % 180 !== 0;
  const w = sideways ? p.h : p.w,
    h = sideways ? p.w : p.h;
  return [p.x - w / 2, p.y - h / 2, p.x + w / 2, p.y + h / 2];
}

function verify(s) {
  assert.equal(s.W, s.H);
  assert.equal(s.aspect, 1);
  const tiles = [...s.parts.values()];
  for (const [j, p] of tiles.entries()) {
    const [l, t, r, b] = bounds(p);
    assert.ok(
      l >= 0 && t >= 0 && r <= s.width && b <= s.height,
      "clipped " + p.key,
    );
    if (["hand", "wall", "river", "meld"].includes(p.kind)) {
      assert.ok(Math.abs(p.h / p.w - 1.36) < 1e-6);
      assert.ok([0, 90].includes(p.a + 90 * p.seat));
    }
    for (let k = j + 1; k < tiles.length; k++) {
      const q = tiles[k];
      // The upper tier intentionally rests on the lower one.
      if (
        p.kind === "wall" &&
        q.kind === "wall" &&
        p.seat === q.seat &&
        p.top !== q.top
      )
        continue;
      const [left, top, right, bottom] = bounds(q);
      const overlap =
        Math.min(r, right) - Math.max(l, left) > 1e-6 &&
        Math.min(b, bottom) - Math.max(t, top) > 1e-6;
      assert.ok(!overlap, [s.width, p.kind, p.key, q.kind, q.key].join(" "));
    }
  }
  const wall = parts(s, "wall");
  assert.equal(wall.length, s.wall + 14);
  assert.equal(wall.filter((p) => p.dead).length, 14);
  assert.equal(wall.filter((p) => p.indicator >= 0).length, 1 + s.kan);
}

test("Square riichi field, real opening and dense layout have separate physical areas", () => {
  const g = project(table({ game: "mah", seed: 1 }));
  const late = dense();
  for (const [w, h] of sizes) {
    for (const state of [g, late]) {
      const s = layout("mah", state, [state.players[0].hand[0].id], w, h);
      verify(s);
      assert.equal(
        parts(s, "river").length,
        state.players.reduce(
          (n, p) => n + p.river.filter((t) => !t.called).length,
          0,
        ),
      );
    }
  }
});

test("Geometric stress only: four simultaneous extended rivers and sideways declarations", () => {
  const g = project(table({ game: "mah", seed: 6 }));
  for (const [i, p] of g.players.entries()) {
    p.river = Array.from({ length: 23 }, (_, j) => ({
      id: 200 + 30 * i + j,
      t: j,
      riichi: j === i * 6 + 2,
    }));
    p.riichi = true;
  }
  for (const [w, h] of sizes) {
    const s = layout("mah", g, [], w, h);
    verify(s);
    assert.equal(parts(s, "river").filter((p) => p.sideways).length, 4);
    assert.equal(parts(s, "stick").length, 4);
  }
});

test("A real tsumogiri does not disturb the other thirteen tiles", () => {
  const t = table({ game: "mah", seed: 2 });
  const prior = layout("mah", project(t), [], 892, 355);
  const key = t.view().drawn;
  t.submit(t.command({ type: "discard", arg: key }));
  const s = layout("mah", project(t), [], 892, 355, prior);
  const steps = plan(prior, s, t.events());
  assert.equal(steps[0].moves[0].key, "m" + key);
  for (const p of parts(s, "hand").filter((x) => !x.seat)) {
    const q = prior.parts.get(p.key);
    assert.deepEqual(bounds(p), bounds(q));
  }
});

test("A real added kan carries the fourth tile, flips the indicator, then draws from the correct slot", async () => {
  const t = table({ game: "mah", seed: 2 });
  const policy = ({ legal: l }) => {
    if (l.type)
      return { action: { type: "respond", arg: l.type === "ron" ? "ron" : 0 } };
    if (l.tsumo) return { action: { type: "tsumo" } };
    if (l.kakan.length) return { action: { type: "kakan", arg: l.kakan[0] } };
    if (l.kan.length) return { action: { type: "ankan", arg: l.kan[0] } };
    return { action: { type: "discard", arg: l.discard.at(-1) } };
  };
  let prior;
  for (let j = 0; j < 160; j++) {
    const facts = t.events();
    const s = layout("mah", project(t), [], 892, 355, prior);
    const steps = plan(prior, s, facts);
    compile("mah", 0, steps);
    if (j === 0) {
      assert.equal(steps[0].moves.length, 136);
      assert.ok(
        steps[0].moves.every(
          (m) => m.from.visibility === "back" && m.to.visibility === "back",
        ),
      );
      assert.ok(
        steps.findIndex((x) => x.kind === "Indicator") <
          steps.findIndex((x) =>
            x.moves.some((m) => m.key === "mah-indicators"),
          ),
      );
    }
    if (facts.some((f) => f.kind === "addedKan")) {
      verify(s);
      const declare = steps.find((e) => e.kind === "DeclareKan").moves[0];
      const added = steps
        .find((e) => e.kind === "AddedKan")
        .moves.find((m) => m.key === declare.key);
      assert.deepEqual(bounds(declare.to), bounds(added.from));
      assert.equal(added.to.visibility, "public");
      assert.equal(steps.at(-2).kind, "Indicator");
      assert.equal(steps.at(-1).kind, "Draw");
      assert.equal(steps.at(-1).moves[0].key, "w" + facts.at(-1).slot);
      return;
    }
    prior = s;
    const r = await t.decide(policy);
    if (r.action) t.submit(t.command(r.action));
  }
  assert.fail("did not reach added kan");
});
