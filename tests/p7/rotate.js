"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createReferee } = require("../../server/referee");
const { rotate } = require("../../src/online/rotate");
const { adapt } = require("../../src/project");
const { layout } = require("../../src/surface");
const { plan } = require("../../src/timeline");
const { plan: compile } = require("../../src/presentation/plan");
const { fallback, errorFor } = require("../../src/p4/view");

test("seat projection rotates declarations and settlements, never tile IDs or wind-indexed payments", () => {
  const meld = { from: 0, open: true, tiles: [{ id: 2 }] };
  const v = {
    game: "mah",
    seat: 2,
    turn: null,
    dealer: 1,
    latest: 0,
    scores: [24000, 25000, 26000, 25000],
    players: [{ melds: [] }, { melds: [meld] }, { melds: [] }, { melds: [] }],
    hand: [{ id: 1 }],
    drawn: 1,
    legal: null,
    declaration: { from: 3, t: { id: 0 } },
  };
  assert.throws(() => rotate({ ...v, seat: null }));
  const { view, events } = rotate(v, [{ kind: "meld", actor: 1, meld }]);
  assert.equal(view.seat, 0);
  assert.equal(view.turn, null);
  assert.equal(view.legal, null);
  assert.equal(view.dealer, 3);
  assert.equal(view.latest, 0);
  assert.equal(view.drawn, 1);
  assert.deepEqual(view.hand, v.hand);
  assert.deepEqual(view.scores, [26000, 25000, 24000, 25000]);
  assert.deepEqual(view.declaration, { from: 1, t: { id: 0 } });
  assert.equal(view.players[3].melds[0].from, 2);
  assert.equal(events[0].actor, 3);
  assert.deepEqual(events[0].meld, { ...meld, from: 2 });
  assert.equal(meld.from, 0);
  const legal = { ...v.declaration, type: "ron" };
  assert.equal(rotate({ ...v, turn: 2, legal }).view.legal.from, 1);
  const score = { fenpei: [1000, 0, -1000, 0] };
  const result = {
    from: 3,
    winners: [
      { i: 1, score },
      { i: 2, score },
    ],
    net: [0, 1000, 2000, -3000],
    delta: [0, 1000, 2000, -3000],
  };
  const win = rotate(
    { ...v, turn: -1, result, message: "第 2 席 / 第 3 席 <x>" },
    [
      { kind: "ron", actor: 2, from: 3, tile: { id: 0 } },
      { kind: "settle", result },
    ],
  );
  assert.equal(win.view.turn, -1);
  assert.equal(win.view.message, "第 4 席 / 你 ＜x＞");
  assert.equal(win.events[0].actor, 0);
  assert.equal(win.events[0].from, 1);
  assert.deepEqual(win.view.result, win.events[1].result);
  assert.deepEqual(win.view.result, {
    from: 1,
    winners: [
      { i: 3, score },
      { i: 0, score },
    ],
    net: [2000, -3000, 0, 1000],
    delta: [2000, -3000, 0, 1000],
  });
  const draw = rotate(
    { ...v, result: { ...result, tenpai: [1, 3], nagashi: [2] } },
    [{ kind: "exhaustive", tenpai: [1, 3], nagashi: [2] }],
  );
  for (const item of [draw.view.result, draw.events[0]]) {
    assert.deepEqual(item.tenpai, [3, 1]);
    assert.deepEqual(item.nagashi, [0]);
  }
});

test("tournament payouts preserve odd chip order and seat-indexed balances", () => {
  const result = {
    gains: [5, 0, 6],
    pots: [{ winners: [2, 0], amount: 11 }],
    out: [{ seat: 1, place: 3 }],
  };
  const { view, events } = rotate(
    {
      game: "poker",
      seat: 2,
      players: [{}, {}, {}],
      places: [2, 3, 1],
      champion: 2,
      blinds: { sb: 1, bb: 2, small: 5, big: 10 },
      result,
    },
    [
      { kind: "blinds", sb: 1, bb: 2 },
      { kind: "collect", bets: [4, 3, 4] },
      { kind: "showdown", seats: [0, 2] },
      {
        kind: "award",
        ...result.pots[0],
        payouts: [
          { actor: 2, amount: 6 },
          { actor: 0, amount: 5 },
        ],
      },
      { kind: "eliminate", seat: 1, place: 3 },
      { kind: "champion", actor: 2 },
      { kind: "settle", result },
    ],
  );
  assert.deepEqual(view.places, [1, 2, 3]);
  assert.equal(view.champion, 0);
  assert.deepEqual(view.blinds, { sb: 2, bb: 0, small: 5, big: 10 });
  assert.deepEqual(events[0], { kind: "blinds", sb: 2, bb: 0 });
  assert.deepEqual(events[1].bets, [4, 4, 3]);
  assert.deepEqual(events[2].seats, [1, 0]);
  assert.deepEqual(events[3].winners, [0, 1]);
  assert.deepEqual(events[3].payouts, [
    { actor: 0, amount: 6 },
    { actor: 1, amount: 5 },
  ]);
  assert.equal(events[4].seat, 2);
  assert.equal(events[5].actor, 0);
  assert.deepEqual(view.result, events[6].result);
  assert.deepEqual(view.result, {
    gains: [6, 5, 0],
    pots: [{ winners: [0, 1], amount: 11 }],
    out: [{ seat: 2, place: 3 }],
  });
});

test("landlord, bidder, pass sentinel and score are relative; card values are not", () => {
  const v = {
    game: "dd",
    seat: 1,
    turn: 1,
    players: [{}, {}, {}],
    bidder: 0,
    landlord: 0,
    last: -1,
    score: [-2, 1, 1],
  };
  const { view, events } = rotate(v, [{ kind: "bid", actor: 0, bid: 2 }]);
  assert.equal(view.last, -1);
  assert.equal(view.bidder, 2);
  assert.equal(view.landlord, 2);
  assert.deepEqual(view.score, [1, 1, -2]);
  assert.deepEqual(events[0], { kind: "bid", actor: 2, bid: 2 });
  const result = { winner: 2 };
  const end = rotate({ ...v, last: 2, result }, [{ kind: "settle", result }]);
  assert.equal(end.view.last, 1);
  assert.equal(end.view.result.winner, 1);
  assert.equal(end.events[0].result.winner, 1);
});

for (const config of [
  { game: "mah", mode: "east", n: 4 },
  { game: "poker", mode: "tournament", n: 6 },
  { game: "dd", mode: "bid", n: 3 },
]) {
  test(config.game + " real hand from every seat through P2 and P3", () => {
    const { game, n } = config;
    const ref = createReferee(config);
    const previous = [],
      cursor = [];
    for (;;) {
      const facts = ref.events();
      let command;
      for (let seat = 0; seat < n; seat++) {
        const source = ref.view(seat);
        const { view, events } = rotate(source, facts);
        assert.deepEqual(view.hand, source.hand);
        assert.equal(view.turn === 0, ref.turn === seat);
        assert.equal(!!view.legal, ref.turn === seat);
        if (view.legal) {
          command =
            game === "dd" && view.legal.bids
              ? { type: "bid", arg: 3 }
              : game === "poker"
                ? view.legal.canRaise
                  ? { type: "raise", arg: view.legal.max }
                  : { type: "call" }
                : fallback(view);
          assert.equal(errorFor(source, command), "");
        }
        const board = layout(
          game,
          adapt(view, config, events),
          [],
          892,
          333,
          previous[seat],
        );
        const steps = plan(previous[seat], board, events);
        if (steps.length)
          cursor[seat] = compile(game, 0, steps, cursor[seat]).last;
        if (!ref.revision) {
          const deal = steps.find((e) => e.kind.endsWith("Deal"));
          assert.equal(
            deal.moves.filter((m) => m.to.visibility === "self").length,
            view.dealt.length,
          );
          assert.ok(!deal.moves.some((m) => m.to.visibility === "public"));
        }
        if (ref.done) assert.equal(steps.at(-1).kind, "Settle");
        previous[seat] = board;
      }
      if (ref.done) break;
      assert.ok(ref.revision < 350);
      ref.apply(ref.turn, command);
    }
  });
}
