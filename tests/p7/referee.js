"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createReferee, restoreReferee } = require("../../server/referee");
const { decide } = require("../../src/p4/decision");
const { tileDeck } = require("../../src/riichi");
const serial = (value) => JSON.parse(JSON.stringify(value));

// Compare every transmitted physical card against what is still private in
// the authoritative state, including the deck, wall and unrevealed base.
function privacy(cp, seat, v, events) {
  const {
    state: g,
    config: { game },
  } = cp;
  const hidden = new Set();
  const hide = (cards) => cards.forEach((c) => hidden.add(c.id));
  if (game === "mah") {
    hide(g.wall);
    hide(g.dead.slice(g.kanCount));
    for (let k = 0; k <= g.kanCount; k++) {
      hidden.delete(g.dead[4 + k * 2].id);
      if (g.result?.winners?.some((w) => g.players[w.i].riichi))
        hidden.delete(g.dead[5 + k * 2].id);
    }
  } else if (game === "poker" || g.landlord < 0) hide(g.deck);
  g.players.forEach((p, i) => {
    assert.ok(!v.players[i].hand && !v.players[i].cards);
    if (i === seat) return;
    if (game === "mah" && g.result?.winners?.some((w) => w.i === i)) return;
    if (
      game === "poker" &&
      g.done &&
      !p.fold &&
      g.players.filter((q) => !q.fold).length > 1
    )
      return;
    hide(p.hand ?? p.cards);
  });
  if (game === "dd" && g.landlord >= 0)
    g.bottom.forEach((c) => hidden.delete(c.id));
  if (g.upgrade) hidden.delete(g.upgrade.tile.id);
  JSON.stringify([v, events], (key, value) => {
    if (key === "id") assert.ok(!hidden.has(value), "hidden card ID");
    if (
      [
        "wall",
        "dead",
        "deck",
        "seed",
        "rng",
        "journal",
        "claims",
        "candidates",
        "accepted",
        "offer",
        "log",
        "state",
      ].includes(key)
    )
      assert.fail("private field " + key);
    return value;
  });
  if (v.dealt)
    assert.ok(v.dealt.every((id) => v.hand.some((c) => c.id === id)));
  if (g.phase === "offer" && seat !== g.turn) assert.equal(v.turn, null);
  assert.equal(!!v.legal, !g.done && g.turn === seat);
}

for (const [game, mode, n] of [
  ["poker", "cash", 2],
  ["poker", "tournament", 6],
  ["dd", "bid", 3],
  ["dd", "rob", 3],
  ["mah", "east", 4],
  ["mah", "south", 4],
])
  test(game + "/" + mode + " 每步按座位隔离、存储恢复至完整结算", () => {
    let r = createReferee({ game, mode, n, seed: 7 });
    assert.equal(r.revision, 0);
    assert.equal(r.handId, 1);
    const before = r.snapshot();
    assert.ok(!("seed" in before.config));
    assert.throws(() => r.view(n));
    assert.throws(() => r.view(null));
    assert.throws(() => r.apply((r.turn + 1) % n, { type: "call" }));
    assert.throws(() => r.apply(r.turn, { type: "next" }));
    assert.throws(() => r.next());
    r.events()[0].order.length = 0;
    r.view(0).hand.length = 0;
    assert.deepEqual(r.snapshot(), before);
    for (;;) {
      const cp = r.snapshot();
      const prior = serial(r.view(r.done ? 0 : r.turn));
      r = restoreReferee(serial(cp));
      assert.deepEqual(serial(r.view(r.done ? 0 : r.turn)), prior);
      const events = r.events();
      for (const burn of events.filter((e) => e.kind === "burn"))
        assert.deepEqual(Object.keys(burn).sort(), [
          "handId",
          "index",
          "kind",
          "revision",
          "visibility",
        ]);
      assert.deepEqual(serial(events), serial(cp.events));
      assert.ok(
        events.every(
          (e) =>
            e.visibility === "public" &&
            e.revision === r.revision &&
            e.handId === r.handId &&
            !("dealt" in e),
        ),
      );
      for (let seat = 0; seat < n; seat++)
        privacy(cp, seat, r.view(seat), events);
      if (r.finished) break;
      assert.ok(r.revision < 5000);
      if (r.done) r.next();
      else
        r.apply(r.turn, decide(r.view(r.turn), { difficulty: "easy" }).action);
      assert.equal(r.revision, cp.revision + 1);
    }
    assert.ok(r.done);
    assert.throws(() => r.next());
    assert.throws(() => r.apply(0, { type: "next" }));
    if (mode === "cash") assert.equal(r.handId, 10);
    if (mode === "tournament") assert.ok(r.view(0).places.every(Boolean));
    if (game === "mah") assert.ok(r.view(0).ended);
    if (game === "dd") assert.ok(r.view(0).result.winner >= 0);
  });

test("三家不叫重新发牌，未结算", () => {
  const r = createReferee({ game: "dd" });
  for (let i = 0; i < 3; i++) r.apply(i, { type: "bid", arg: 0 });
  assert.equal(r.handId, 2);
  assert.equal(r.finished, false);
  assert.deepEqual(r.view(0).bottom, []);
  assert.ok(r.events().some((e) => e.kind === "redeal"));
  const cp = r.snapshot();
  for (let seat = 0; seat < 3; seat++) {
    const v = r.view(seat);
    assert.deepEqual(v.dealt, cp.dealt[seat]);
    assert.deepEqual(new Set(v.dealt), new Set(v.hand.map((c) => c.id)));
    v.dealt.length = 0;
    assert.deepEqual(r.view(seat).dealt, cp.dealt[seat]);
  }
  r.apply(r.turn, { type: "bid", arg: 3 });
  assert.equal(r.snapshot().dealt, undefined);
  assert.equal(r.view(0).dealt, undefined);
});

// Synthetic private storage fixtures, no test hook in the deployed judge.
function mah(hands, declareKan = false) {
  const cp = createReferee({ game: "mah" }).snapshot();
  const pool = tileDeck();
  hands.forEach((types, i) => {
    const p = cp.state.players[i];
    p.hand = types.map((t) => {
      const j = pool.findIndex((c) => c.t === t);
      assert.ok(j >= 0);
      return pool.splice(j, 1)[0];
    });
    p.drawn = i === 0 ? p.hand[0].id : null;
  });
  cp.state.dead = pool.splice(-14);
  cp.state.wall = pool;
  cp.events = [];
  if (declareKan) {
    const tiles = cp.state.players[0].hand.splice(1, 3);
    cp.state.players[0].melds.push({
      kind: "trip",
      t: 4,
      open: true,
      kan: false,
      from: 3,
      tiles,
    });
    cp.state.players[3].river.push({ ...tiles[0], called: true });
  }
  const r = restoreReferee(cp);
  r.apply(
    0,
    declareKan
      ? { type: "kakan", arg: 4 }
      : { type: "discard", arg: r.view(0).drawn },
  );
  return r;
}
const fourth = [0, 1, 2, 9, 10, 12, 13, 14, 18, 19, 20, 21, 24];
test("非零座位同时吃碰，后响应的碰优先", () => {
  let r = mah([
    [4, 27, 27, 28, 28, 29, 29, 30, 30, 31, 31, 32, 32, 33],
    [3, 5, 6, 8, 9, 11, 14, 15, 17, 19, 20, 21, 25],
    [4, 4, 1, 2, 6, 7, 9, 12, 14, 15, 16, 17, 18],
    fourth,
  ]);
  assert.equal(r.turn, 1);
  assert.equal(r.view(1).legal.options[0].kind, "chi");
  assert.equal(r.view(2).turn, null);
  assert.equal(r.view(2).legal, null);
  r.apply(1, { type: "respond", arg: 0 });
  r = restoreReferee(serial(r.snapshot()));
  assert.deepEqual(r.events(), []);
  assert.equal(r.view(2).legal.options[0].kind, "pon");
  r.apply(2, { type: "respond", arg: 0 });
  assert.equal(r.turn, 2);
  assert.equal(r.view(0).players[2].melds[0].kind, "trip");
  assert.equal(r.view(0).players[1].melds.length, 0);
});

test("一炮多响及过荣，响应过程不披露分数或其他和牌者", () => {
  const r = mah([
    [27, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    [31, 31, 31, 0, 1, 2, 9, 10, 11, 18, 19, 20, 27],
    [32, 32, 32, 3, 4, 5, 12, 13, 14, 21, 22, 23, 27],
    fourth,
  ]);
  assert.equal(r.turn, 1);
  assert.equal(r.view(1).legal.type, "ron");
  assert.equal(r.view(1).legal.score, undefined);
  assert.equal(r.view(1).legal.winners, undefined);
  assert.throws(() => r.apply(1, { type: "respond", arg: 0 }));
  const other = restoreReferee(serial(r.snapshot()));
  r.apply(1, { type: "respond", arg: "ron" });
  other.apply(1, { type: "respond", arg: "pass" });
  assert.deepEqual(r.view(2), other.view(2));
  assert.deepEqual(r.events(), []);
  assert.ok(other.view(1).furiten);
  r.apply(2, { type: "respond", arg: "ron" });
  other.apply(2, { type: "respond", arg: "ron" });
  assert.deepEqual(
    r.view(3).result.winners.map((w) => w.i),
    [1, 2],
  );
  assert.deepEqual(
    other.view(3).result.winners.map((w) => w.i),
    [2],
  );
  assert.equal(other.view(3).players[1].shown, undefined);
});

test("过抢杠后再公开新宝牌，休眠恢复保留加杠标记", () => {
  const r = mah(
    [
      [4, 4, 4, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
      [3, 5, 31, 31, 31, 9, 10, 11, 18, 19, 20, 27, 27],
      [32, 32, 32, 3, 6, 5, 12, 13, 14, 21, 22, 23, 27],
      fourth,
    ],
    true,
  );
  assert.equal(r.turn, 1);
  assert.equal(r.view(2).turn, null);
  assert.equal(r.view(2).declaration.t.t, 4);
  assert.equal(r.view(2).indicators.length, 1);
  assert.equal(r.view(1).legal.type, "ron");
  const after = restoreReferee(serial(r.snapshot()));
  after.apply(1, { type: "respond", arg: "pass" });
  assert.equal(after.view(2).indicators.length, 2);
  assert.equal(
    restoreReferee(serial(after.snapshot())).view(2).players[0].melds[0].added,
    true,
  );
  r.apply(1, { type: "respond", arg: "ron" });
  assert.equal(r.view(2).indicators.length, 1);
  assert.equal(r.view(2).result.from, 0);
});
