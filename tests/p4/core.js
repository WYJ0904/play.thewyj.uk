"use strict";
const test = require("node:test"),
  a = require("node:assert/strict");
const { table, restore, checksum } = require("../../src/p4/table");
const { statistics } = require("../../src/p4/records");
const { decide, levels, styles } = require("../../src/p4/decision");
const { create, apply } = require("../../src/p4/game");
const { project, errorFor, fallback } = require("../../src/p4/view");
const { runner } = require("../../src/p4/runner");
const { price } = require("../../src/p4/holdem");
const { danger } = require("../../src/p4/riichi");
const { tutorial } = require("../../src/p4/tutorial");
const { ddDeck } = require("../../src/landlord");
for (const game of ["mah", "poker", "dd"]) {
  test(game + " 每个席位三档三风格，置换暗牌与未发牌后完整决策相同", () => {
    const n = game === "dd" ? 3 : 4,
      seen = new Set(),
      g = create({ game, n, style: "balanced" }, 457);
    const played = [];
    for (let i = 0; i < 24 && !g.done; i++) {
      const seat = g.turn;
      const v = project(game, g, seat, played);
      seen.add(seat);
      a.equal(v.seed, undefined);
      a.equal(v.deck, undefined);
      a.equal(v.log, undefined);
      a.ok(v.players.every((x) => !x.cards && !x.hand && !x.shown));
      a.equal(project(game, g).hand, undefined);
      const other = g.players
        .filter((p, j) => j !== seat)
        .map((p) => p.hand ?? p.cards);
      const [x, y] = other;
      const flip = () => {
        [x[0], y[0]] = [y[0], x[0]];
        if (game === "poker") g.deck.reverse();
        if (game === "mah") {
          g.wall.reverse();
          [g.dead[5], g.dead[7]] = [g.dead[7], g.dead[5]];
        }
        if (game === "dd" && g.landlord < 0) g.bottom.reverse();
      };
      flip();
      const v2 = project(game, g, seat, played);
      a.deepEqual(v2, v);
      for (const difficulty of levels)
        for (const style of styles) {
          const d = decide(v, { difficulty, style });
          a.deepEqual(decide(v2, { difficulty, style }), d);
          a.equal(errorFor(v, d.action), "");
        }
      flip();
      const action =
        game === "poker"
          ? { type: "call" }
          : game === "dd" && v.legal.bids
            ? { type: "bid", arg: i === 2 ? 3 : 0 }
            : fallback(v);
      a.ok(apply(game, g, action, played));
    }
    a.equal(seen.size, n);
  });
  test(game + " 零预算、限节点、取消与时限均可取得合法动作", () => {
    const g = create({ game, n: 4 }, 7),
      v = project(game, g, g.turn);
    for (const opt of [
      { nodes: 0 },
      { ms: 0 },
      { nodes: 1 },
      { signal: AbortSignal.abort() },
    ]) {
      const d = decide(v, opt);
      a.ok(d.used <= 1);
      a.equal(errorFor(v, d.action), "");
    }
  });
}
test("荣和窗口不下发他家赢家、番数或里宝；现物按立直者独立计算", () => {
  const g = create({ game: "mah" }, 5);
  g.phase = "offer";
  g.offer = {
    type: "ron",
    from: 2,
    t: { t: 7 },
    score: { ura: 4 },
    winners: [1, 2],
  };
  const v = project("mah", g, 0);
  a.deepEqual(v.legal, { type: "ron", from: 2, t: { t: 7 }, options: [] });
  v.players[1].riichi = v.players[2].riichi = true;
  v.players[1].river = [{ t: 7 }];
  const risks = danger(v, 7, Array(34).fill(1));
  a.equal(risks[0].risk, 0);
  a.ok(risks[1].risk > 0);
});
test("短筹码只估可争池，弃牌投入保留，合法加注至", () => {
  const v = {
    seat: 0,
    dealer: 1,
    legal: { call: 40 },
    players: [
      { total: 10, stack: 40, bet: 10 },
      { total: 100, stack: 0, bet: 100 },
      { total: 20, stack: 10, bet: 20, fold: true },
      { total: 150, stack: 50, bet: 150 },
    ],
  };
  const p = price(v);
  a.equal(p.pot, 170);
  a.equal(p.effective, 50);
  a.deepEqual(p.others, [1, 3]);
  const t = table({ game: "poker", n: 2 });
  const cp = t.checkpoint();
  a.throws(() => t.submit(t.command({ type: "raise", arg: 19 })), /加注至/);
  a.deepEqual(cp, t.checkpoint());
});
test("农民能走完则出完，否则保留队友领牌权；同点异花可自由选", () => {
  const deck = ddDeck(),
    hand = deck.filter((c) => c.r === 10);
  const v = {
    game: "dd",
    seat: 1,
    hand,
    played: [],
    last: 2,
    landlord: 0,
    current: { combo: { type: "single", n: 1, len: 1, r: 9 } },
    players: [{ count: 10 }, { count: 4 }, { count: 1 }],
    legal: { pass: true },
  };
  a.equal(decide(v).action.type, "play");
  v.hand = hand.slice(1);
  a.equal(decide(v).action.type, "pass");
  for (const c of v.hand)
    a.equal(errorFor(v, { type: "play", arg: [c.id] }), "");
});
test("命令绑定控制者、局号和版本，去重并拒绝同 ID 篡改，重发不计局", async () => {
  const t = table({ game: "dd", seed: 123 });
  const first = t.command({ type: "bid", arg: 0 });
  const old = t.command({ type: "bid", arg: 1 });
  t.submit(first);
  a.ok(t.submit(first).duplicate);
  a.throws(() => t.submit({ ...first, action: { type: "bid", arg: 1 } }));
  a.throws(() => t.submit(old));
  a.throws(() => t.submit(t.command({ type: "bid", arg: 0 })));
  await t.decide((v) => ({ action: fallback(v) }));
  await t.decide((v) => ({ action: fallback(v) }));
  a.equal(t.cursor.handId, 2);
  a.equal(t.archiveCount, 0);
  a.deepEqual(restore(t.checkpoint()).view(), t.view());
});
test("Worker 取消、非法返回、超时、过期回调", async () => {
  let fake,
    terminated = 0;
  const r = runner(
    () =>
      (fake = {
        postMessage() {},
        terminate() {
          terminated++;
        },
      }),
  );
  const t = table({ game: "poker", n: 3 }),
    v = t.view();
  const first = r.request(v);
  r.cancel();
  a.equal(await first, null);
  const faulty = r.request(v);
  fake.onmessage({ data: { ticket: 2, action: { type: "raise", arg: -3 } } });
  a.equal((await faulty).stop, "fallback");
  a.equal((await r.request(v, {}, 1)).stop, "fallback");
  a.ok(terminated >= 2);
  const bot = table({ game: "poker", n: 6 });
  const pending = bot.decide(async (v) => decide(v));
  bot.cancel();
  a.equal(await pending, null);
  a.equal(bot.cursor.expectedRevision, 0);
});
test("版本、摘要、非法动作与终态损坏均拒绝，不接受伪造快照", () => {
  const t = table({ game: "poker", n: 2 });
  t.submit(t.command({ type: "call" }));
  for (const change of [
    (cp) => cp.schemaVersion++,
    (cp) => (cp.engineVersion = "old"),
    (cp) => cp.state++,
    (cp) => (cp.journal[0][1] = { type: "raise", arg: -20 }),
    (cp) => cp.handId++,
  ]) {
    const cp = t.checkpoint();
    change(cp);
    delete cp.checksum;
    cp.checksum = checksum(cp);
    a.throws(() => restore(cp));
  }
  const cp = t.checkpoint();
  cp.seed++;
  a.throws(() => restore(cp));
});
for (const [game, mode] of [
  ["mah", "east"],
  ["mah", "south"],
  ["poker", "tournament"],
  ["poker", "cash"],
  ["dd", "rob"],
  ["dd", "bid"],
]) {
  test(mode + " 完局恢复，重复读取不计分，回放和提示不写桌", async () => {
    let t = table({
      game,
      mode,
      n: game === "poker" ? 6 : undefined,
      seed: 325,
    });
    const whole = ["east", "south", "tournament"].includes(mode);
    let interrupted = false;
    for (let i = 0; i < 3000; i++) {
      const v = t.view();
      if (v.done) {
        if (!whole || t.finished) break;
        t.submit(t.command({ type: "next" }));
      } else if (v.turn === 0) {
        const before = t.checkpoint();
        const d = await t.decide(decide);
        a.deepEqual(t.checkpoint(), before);
        t.submit(t.command(d.action));
      } else await t.decide(decide);
      if (i === 3 || i === 67) {
        const resumed = restore(JSON.parse(JSON.stringify(t.checkpoint())));
        a.deepEqual(t.view(), resumed.view());
        t = resumed;
        interrupted = true;
      }
    }
    a.ok(t.view().done);
    if (whole) {
      a.ok(t.finished && interrupted);
      a.throws(() => t.submit(t.command({ type: "next" })));
    }
    const cp = t.checkpoint(),
      copy = restore(cp),
      history = copy.archives(),
      rows = history.flatMap((x) => x.rows);
    a.ok(rows.length > 0);
    a.deepEqual(t.archives(), history);
    a.equal(rows.filter((r) => r.unit === "match").length, Number(whole));
    a.deepEqual(statistics(rows), statistics(rows.concat(rows)));
    const r = t.replay();
    for (let i = 0; i < r.length; i++) {
      const f = r.at(i);
      a.equal(f.view.hand, undefined);
      a.equal(f.view.legal, undefined);
      f.view.players.length = 0;
    }
    a.deepEqual(t.checkpoint(), cp);
    a.deepEqual(t.view(), copy.view());
  });
}
test("三课 15 个固定答案、错因、重练、跳过与退出均不改变原局", () => {
  const t = table({ game: "mah" }),
    before = t.checkpoint();
  for (const [game, answers] of Object.entries({
    mah: [0, 1, 0, 1, 1],
    poker: [1, 0, 1, 1, 0],
    dd: [1, 0, 0, 1, 1],
  })) {
    const lesson = tutorial(game);
    for (const i of answers) {
      a.ok(lesson.hint());
      a.equal(lesson.answer(1 - i), false);
      a.ok(lesson.view().feedback);
      a.ok(lesson.answer(i));
      lesson.skip();
    }
    a.ok(lesson.view().done);
    lesson.repeat();
    a.equal(lesson.view().index, 0);
    lesson.skip();
    lesson.exit();
    a.ok(lesson.view().exited);
    a.equal(lesson.answer(0), false);
  }
  a.deepEqual(t.checkpoint(), before);
});
test("下一局立直交棒不改变前一局结算分数，恢复后亦保持", async () => {
  const t = table({ game: "mah", seed: 1, difficulty: "easy" });
  async function step() {
    if (t.view().turn === 0) t.submit(t.command(decide(t.view(), t.config).action));
    else await t.decide(decide);
  }
  while (!t.view().done) await step();
  const scores = t.view().scores;
  a.deepEqual(t.archives()[0].rows[0].scores, scores);
  t.submit(t.command({ type: "next" }));
  while (!t.view().done && !t.events().some((e) => e.kind === "deposit"))
    await step();
  a.ok(t.events().some((e) => e.kind === "deposit"));
  a.notDeepEqual(t.view().scores, scores);
  for (const game of [t, restore(t.checkpoint())]) {
    const first = game.archives()[0];
    a.deepEqual(first.frames.at(-1).view.scores, scores);
    a.deepEqual(first.rows[0].scores, scores);
  }
});
