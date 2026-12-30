const test = require("node:test"),
  a = require("node:assert/strict");
const G = require("../src/engine");
const { wallSlots, axis, exposed, layout } = require("../src/surface");
const { operationPlan } = require("./operation-plan");
function rng(seed) {
  return () =>
    (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
}
const draw = (g, prev) => layout("mah", g, [], 1280, 662, prev);
test("四方 17 墩双层牌山、杠后补牌与十四张王牌", () => {
  const full = wallSlots(122, 0);
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 17; j++)
      a.deepEqual(
        full.filter((x) => x.side === i && x.stack === j).map((x) => x.top),
        [true, false],
      );
  for (let k = 0; k <= 4; k++)
    for (let w = 0; w <= 69 - k; w++) {
      const all = wallSlots(w, k);
      a.equal(all.length, w + 14);
      a.equal(all.filter((t) => t.dead).length, 14);
      a.equal(all.filter((t) => t.indicator >= 0).length, k + 1);
      a.ok(all.filter((t) => t.indicator >= 0).every((t) => t.dead && t.top));
    }
});
test("四个座位的摸牌都在自身右侧，舍牌按座次方向排列", () => {
  const g = new G.Mahjong({ rng: rng(7) });
  for (let i = 0; i < 4; i++) {
    if (i) g.draw(i);
    const s = draw(g),
      p = g.players[i];
    const hand = [...s.parts.values()].filter(
        (x) => x.kind === "hand" && x.seat === i,
      ),
      t = hand.find((x) => x.drawn);
    const [u, v] = axis(i, 1, 0);
    a.ok(hand.every((x) => x === t || x.x * u + x.y * v < t.x * u + t.y * v));
    const [one, two] = p.hand.splice(0, 2);
    p.river.push(one, two);
    const after = draw(g),
      r1 = after.parts.get("m" + one.id),
      r2 = after.parts.get("m" + two.id);
    a.ok((r2.x - r1.x) * u + (r2.y - r1.y) * v > 0);
  }
});
test("上下家、对家鸣牌横置，暗杠遮头尾，加杠叠牌", () => {
  const ts = [{ t: 4 }, { t: 4 }, { t: 4 }, { t: 4 }];
  for (let i = 0; i < 4; i++)
    for (const rel of [1, 2, 3]) {
      const m = { open: true, tiles: ts.slice(0, 3), from: (i + rel) % 4 };
      const at = 3 - rel;
      a.equal(exposed(m, i)[at].side, true);
      a.equal(
        exposed({ ...m, kan: true, tiles: ts, added: true }, i)[at].extra,
        ts[3],
      );
      a.equal(
        exposed({ ...m, kan: true, tiles: ts }, i)[at === 2 ? 3 : at].side,
        true,
      );
    }
  a.deepEqual(
    exposed({ tiles: ts, open: false }, 0).map((x) => x.hidden),
    [true, false, false, true],
  );
});
test("牌桌只显示公开牌。事件规划不会修改引擎状态", () => {
  for (const [id, Type] of [
    ["mah", G.Mahjong],
    ["poker", G.Poker],
    ["dd", G.Landlord],
  ]) {
    let steps = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const g = new Type({ rng: rng(seed) });
      let prev;
      while (true) {
        const raw = JSON.stringify(g);
        const table = layout(id, g, [], 412, 740, prev);
        if (prev) operationPlan(prev, table);
        a.equal(JSON.stringify(g), raw);
        for (const p of table.parts.values()) {
          if (p.kind === "hand" && p.seat && !g.done) a.equal(p.hidden, true);
          if (p.hidden)
            a.match(
              p.html,
              /^<span class="(tile hidden-tile|card back)"><\/span>$/,
            );
        }
        if (g.done) break;
        prev = table;
        a.ok(g.bot());
        steps++;
      }
    }
    a.ok(steps > 30);
  }
});
test("连续舍牌及摸牌按顺序排队，立即鸣牌先入河再副露", () => {
  const g = new G.Mahjong({ rng: rng(23) });
  const before = draw(g);
  const t = g.players[0].hand[0];
  g.discard(0, t.id);
  if (g.phase === "offer") g.respond("pass");
  const next = draw(g, before);
  a.deepEqual(
    operationPlan(before, next).map((e) => e.type),
    ["discard", "draw"],
  );
  const actor = g.players[1],
    t1 = actor.hand[0],
    t2 = actor.hand[1];
  actor.hand = actor.hand.filter((x) => x.id !== t1.id && x.id !== t2.id);
  actor.melds = [
    { open: true, from: 0, tiles: [t, t1, t2], kind: "trip", kan: false },
  ];
  g.players[0].river[0].called = true;
  const actions = operationPlan(before, draw(g, before)).map((e) => e.type);
  a.deepEqual(actions.slice(0, 2), ["claim", "meld"]);
});
test("德州 2–6 座、五个公共牌位和按钮小盲大盲", () => {
  for (let n = 2; n <= 6; n++) {
    const g = new G.Poker({ n, rng: rng(n) });
    for (let round = 0; round < n; round++) {
      const s = layout("poker", g, [], 892, 320);
      a.equal(s.anchors.length, n);
      a.equal([...s.parts.values()].filter((p) => p.kind === "slot").length, 5);
      const sb = n === 2 ? g.dealer : (g.dealer + 1) % n;
      a.match(s.parts.get("seat" + g.dealer).html, /<i>D/);
      a.match(s.parts.get("seat" + sb).html, /小盲/);
      a.match(s.parts.get("seat" + ((sb + 1) % n)).html, /大盲/);
      while (!g.done) g.act(g.turn, "call");
      g.start();
    }
  }
});
