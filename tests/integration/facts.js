"use strict";
const test = require("node:test");
const a = require("node:assert/strict");
const { table, restore } = require("../../src/p4/table");
const { create } = require("../../src/p4/game");
const { recorder } = require("../../src/p4/events");
const { replay } = require("../../src/p4/records");
const { project, fallback } = require("../../src/p4/view");

const kinds = (events) => events.map((e) => e.kind);
const submit = (t, type, arg) => t.submit(t.command({ type, arg })).events;
const bot = (t, type, arg) =>
  t.decide(() => ({ action: { type, arg } })).then((r) => r.events);
function fixture(game, n) {
  const r = recorder();
  const g = create({ game, n, style: "balanced" }, 12, r.trace);
  const take = () => r.take(project(game, g, 0));
  take();
  return { g, take };
}

test("发牌顺序只含席号，本人依真实抽取顺序，策略和公开回放无暗牌序", async () => {
  for (const [game, seatOrder] of [
    ["mah", [0, 1, 2, 3]],
    ["dd", [0, 1, 2]],
    ["poker", [1, 2, 0]],
  ]) {
    const t = table({ game, n: game === "poker" ? 3 : undefined, seed: 7 });
    const v = t.view(),
      own = t.replay(true).at(0),
      pub = t.replay().at(0);
    const deal = t.events()[0];
    a.equal(deal.kind, "deal");
    const n = { mah: 13, dd: 17, poker: 2 }[game];
    a.deepEqual(deal.order, Array(n).fill(seatOrder).flat());
    a.deepEqual(v.dealt, own.view.dealt);
    a.deepEqual(
      v.dealt.toSorted(),
      v.hand
        .slice(0, n)
        .map((x) => x.id)
        .sort(),
    );
    a.deepEqual(pub.events, t.events());
    a.doesNotMatch(
      JSON.stringify(pub),
      /"(dealt|hand|legal|drawn|furiten|seed|deck|wall|dead|rng|ura|shown|cards|commandId)":/,
    );
    a.equal(v.turn, 0);
    await t.decide((view) => {
      a.equal(view.dealt, undefined);
      return { action: fallback(view) };
    });
    deal.order.length = 0;
    a.equal(t.events()[0].order.length, n * seatOrder.length);
    a.deepEqual(restore(t.checkpoint()).events(), t.events());
    if (game === "mah") {
      a.deepEqual(kinds(t.events()), ["deal", "indicator", "draw"]);
      a.equal(t.events()[2].slot, 52);
      const events = submit(t, "discard", v.drawn);
      a.ok(events[0].tsumogiri);
      a.equal(t.view().dealt, undefined);
    }
  }
});

test("全下同一步保留中间收注、烧牌及三街顺序，实际派彩与结算一致", async () => {
  const t = table({ game: "poker", mode: "tournament", n: 2, seed: 11 });
  const [raise] = submit(t, "raise", 1000);
  a.deepEqual([raise.to, raise.amount, raise.allIn], [1000, 995, true]);
  const events = await bot(t, "call");
  a.equal(events[0].allIn, true);
  a.deepEqual(kinds(events).slice(0, 10), [
    "call",
    "collect",
    "burn",
    "flop",
    "burn",
    "turn",
    "burn",
    "river",
    "showdown",
    "award",
  ]);
  a.deepEqual(events[1].bets, [1000, 1000]);
  a.deepEqual(
    events.flatMap((e) => e.cards ?? []),
    t.view().board,
  );
  a.equal(events.filter((e) => e.kind === "burn").length, 3);
  for (const e of events.filter((e) => e.kind === "burn")) {
    a.doesNotMatch(JSON.stringify(e), /"(cards?|id|rank|suit)":/);
  }
  const gains = [0, 0];
  for (const { actor, amount } of events[9].payouts) gains[actor] += amount;
  a.deepEqual(gains, t.view().result.gains);
  a.deepEqual(kinds(events).slice(10), ["eliminate", "champion", "settle"]);
  a.deepEqual(restore(t.checkpoint()).events(), events);
});

test("德州弃牌不摊牌，未匹配筹码退款另列，平分奇数按实付记录", () => {
  const t = table({ game: "poker", n: 2, seed: 5 });
  const f = submit(t, "fold");
  a.deepEqual(kinds(f), ["fold", "collect", "award", "refund", "settle"]);
  a.equal(f[3].amount, 5);
  a.ok(!t.view().players.some((p) => p.shown));
  const { g, take } = fixture("poker", 3);
  g.board = [10, 11, 12, 13, 14].map((r) => ({ r, s: 0 }));
  g.players.forEach((p, i) =>
    Object.assign(p, { total: 5, bet: 5, fold: i === 2 }),
  );
  g.finish();
  a.deepEqual(take().find((e) => e.kind === "award").payouts, [
    { actor: 1, amount: 8 },
    { actor: 0, amount: 7 },
  ]);
});

test("斗地主无人叫重发不揭底，叫抢与连续两过均按实际动作记录", async () => {
  const t = table({ game: "dd", mode: "rob", seed: 9 });
  submit(t, "bid", 0);
  await bot(t, "bid", 0);
  const e = await bot(t, "bid", 0);
  a.deepEqual(kinds(e), ["bid", "redeal", "deal"]);
  a.equal(t.cursor.handId, 2);
  a.equal(t.archiveCount, 0);
  a.equal((await bot(t, "bid", 1))[0].rob, false);
  const rob = await bot(t, "bid", 1);
  a.equal(rob[0].rob, true);
  a.equal(rob[1].cause, "rob");
  submit(t, "bid", 0);
  const last = await bot(t, "bid", 0);
  a.deepEqual(last.at(-1).cards, t.view().bottom);
  const play = await t.decide((v) => ({ action: fallback(v) }));
  a.deepEqual(kinds(play.events), ["play"]);
  a.deepEqual(kinds(submit(t, "pass")), ["pass"]);
  a.deepEqual(kinds(await bot(t, "pass")), ["pass", "sweep"]);
  a.deepEqual(restore(t.checkpoint()).events(), t.events());
});

const tiles = (...types) => types.map((t, id) => ({ t, id }));
const pin = [0, 1, 2, 3, 4, 5, 10, 11, 12, 23, 24, 13, 13];
test("立直宣告与交棒分离，宣告牌被荣和不交棒，只有立直和牌才翻里宝", () => {
  for (const win of [false, true]) {
    const { g, take } = fixture("mah");
    g.players[0].hand = tiles(...pin, 25);
    g.players[0].drawn = 13;
    g.players[1].hand = win ? tiles(...pin) : [];
    g.players[1].riichi = win;
    g.players[2].hand = g.players[3].hand = [];
    a.equal(project("mah", g, 0).ura, undefined);
    a.ok(g.discard(0, 13, true));
    a.deepEqual(
      kinds(take()),
      win ? ["riichi", "ron", "settle"] : ["riichi", "deposit", "draw"],
    );
    const v = project("mah", g);
    a.equal(!!v.ura, win);
    a.equal(!!v.players[1].shown, win);
    a.ok(!v.players[0].shown);
  }
});
test("抢加杠优先，过和后才有加杠、宝牌、岭上牌", () => {
  for (const win of [false, true]) {
    const { g, take } = fixture("mah");
    g.players[0].hand = tiles(...pin);
    const p = g.players[1];
    p.melds = [
      { kind: "trip", open: true, t: 25, tiles: tiles(25, 25, 25), from: 3 },
    ];
    p.hand = tiles(25, 1, 1, 1, 2, 2, 2, 3, 3, 3, 4);
    p.drawn = 0;
    g.turn = 1;
    a.ok(g.kakan(1, 25));
    a.deepEqual(kinds(take()), ["kakan"]);
    a.ok(g.respond(win ? "ron" : "pass"));
    const events = take();
    a.deepEqual(
      kinds(events),
      win ? ["ron", "settle"] : ["addedKan", "indicator", "draw"],
    );
    if (win) a.equal(events[0].chankan, true);
    else {
      a.ok(events[0].meld.added);
      a.ok(events[2].rinshan);
      a.equal(events[2].slot, 134);
    }
  }
});
test("暗杠实牌两端匿名，旧版 P4 的回放读取也去掉暗槽实体编号", () => {
  const { g, take } = fixture("mah");
  const p = g.players[0];
  p.hand = tiles(4, 4, 4, 4, 2, 3, 8, 9, 10, 11, 12, 13, 14, 15);
  p.drawn = 13;
  a.ok(g.ankan(0, 4));
  const facts = take();
  a.deepEqual(kinds(facts), ["ankan", "indicator", "draw"]);
  const view = project("mah", g);
  const original = p.melds[0];
  view.players[0].melds = [original];
  const old = { view, events: [{ kind: "meld", actor: 0, meld: original }] };
  const frame = replay([old]).at(0);
  for (const m of [
    facts[0].meld,
    frame.events[0].meld,
    frame.view.players[0].melds[0],
  ]) {
    a.match(m.tiles[0].id, /^hidden-/);
    a.match(m.tiles[3].id, /^hidden-/);
    a.equal(m.tiles[1].t, 4);
  }
  a.equal(original.tiles[0].id, 0);
});
