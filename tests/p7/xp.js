"use strict";
const test = require("node:test");
const a = require("node:assert/strict");
const { table, restore } = require("../../src/p4/table");
const { decide } = require("../../src/p4/decision");
const {
  levelFor,
  reward,
  multiplier,
  offlineRecord,
} = require("../../src/online/xp");
const { verifyOffline } = require("../../server/offline");

test("每 20 级按目标级别加 100，跨级保留余数", () => {
  let xp = 0;
  for (let level = 1; level <= 2000; level++) {
    const required = 100 * Math.ceil((level + 1) / 20);
    a.deepEqual(levelFor(xp), { level, progress: 0, required });
    a.deepEqual(levelFor(xp + required - 1), {
      level,
      progress: required - 1,
      required,
    });
    xp += required;
  }
  a.deepEqual(levelFor(1900 + 2 * 200 + 43), {
    level: 22,
    progress: 43,
    required: 200,
  });
  const k = 2097152;
  a.deepEqual(levelFor(1000 * k * (k + 1) - 101), {
    level: 20 * k - 1,
    progress: 100 * k - 1,
    required: 100 * k,
  });
  for (const bad of [-1, NaN, 1.5, "100"]) a.throws(() => levelFor(bad));
});

test("三桌名次和难度，休闲桌奖励只看十手合计的净盈亏方向", () => {
  const scores = (mode) =>
    [1, 2, 3, 4].map((place) => reward({ game: "mah", mode, place }));
  a.deepEqual(scores("east"), [60, 50, 40, 30]);
  a.deepEqual(scores("south"), [100, 80, 65, 50]);
  const dd = { game: "dd", mode: "bid", win: true };
  a.deepEqual(
    ["easy", "normal", "hard"].map((d) =>
      reward({ ...dd, multiplier: multiplier(d) }),
    ),
    [12, 20, 32],
  );
  a.equal(reward({ ...dd, mode: "rob", win: false }), 10);
  a.equal(reward({ ...dd, multiplier: (0.6 + 1.6) / 2 }), 22);
  const cash = { game: "poker", mode: "cash", hands: 10, net: 20 };
  a.equal(reward({ ...cash, hands: 9 }), 0);
  a.deepEqual(
    [-200, -1, 0, 1, 2000].map((net) => reward({ ...cash, net })),
    [15, 15, 20, 25, 25],
  );
  const tournament = { game: "poker", mode: "tournament", n: 6 };
  a.deepEqual(
    [1, 2, 3, 4, 5, 6].map((place) => reward({ ...tournament, place })),
    [50, 44, 38, 32, 26, 20],
  );
  a.equal(reward({ ...tournament, n: 3, place: 2 }), 35);
  a.throws(() => reward({ ...tournament, place: 0 }));
  a.throws(() => reward({ ...dd, multiplier: 2 }));
  a.throws(() => multiplier("unknown"));
});

async function play(t, first) {
  for (let i = 0; i < 2048; i++) {
    if (t.cursor.seat === -1) {
      if (offlineRecord(t) || t.finished) return;
      t.submit(t.command({ type: "next" }));
    } else if (t.cursor.seat === 0 && first) {
      t.submit(t.command(first(t.view().legal)));
    } else {
      const d = await t.decide(decide);
      if (d.action) t.submit(t.command(d.action));
    }
  }
  a.fail("对局未正常结束");
}

for (const [game, mode, n, difficulty] of [
  ["mah", "east", 4, "easy"],
  ["mah", "south", 4, "normal"],
  ["dd", "bid", 3, "normal"],
  ["dd", "rob", 3, "hard"],
  ["poker", "cash", 6, "hard"],
  ["poker", "tournament", 4, "normal"],
]) {
  test("真实 P4 单机凭证、JSON 往返与重命名防重 " + mode, async () => {
    const t = table({ game, mode, n, difficulty, seed: 7728 });
    a.equal(offlineRecord(t), null);
    await play(t);
    const r = JSON.parse(JSON.stringify(offlineRecord(t)));
    const result = await verifyOffline(r);
    a.equal(result.id, r.id);
    a.equal(result.multiplier, multiplier(difficulty));
    a.equal(result.proof.length, 64);
    const rows = t.archives(t.archiveCount - 1)[0].rows;
    if (game === "dd") a.equal(result.win, rows[0].win);
    else if (mode === "cash") a.equal(result.net, rows[0].net);
    else a.equal(result.place, t.view().places?.[0] ?? rows.at(-1).place);
    if (game === "dd") {
      const copy = structuredClone(r);
      copy.id = "solo/renamed/" + t.cursor.handId;
      for (const [type, arg] of copy.actions)
        if (type === "play") arg.reverse();
      a.equal((await verifyOffline(copy)).proof, result.proof);
      t.submit(t.command({ type: "next" }));
      await play(t);
      const next = await verifyOffline(offlineRecord(t));
      a.notEqual(next.id, result.id);
      a.notEqual(next.proof, result.proof);
    }
  });
}

test("锦标赛正常淘汰即确认名次，恢复相同事件可去重，继续旁观不发第二次", async () => {
  const t = table({
    game: "poker",
    mode: "tournament",
    n: 4,
    difficulty: "easy",
    seed: 2,
  });
  // No preflop bot folds can make an opening four-way shove end the
  // entire tournament. Establish unequal stacks before the second-hand shove.
  await play(t, (l) =>
    t.cursor.handId > 1 && l.canRaise
      ? { type: "raise", arg: l.max }
      : { type: "call" },
  );
  a.equal(t.finished, false);
  const first = offlineRecord(t);
  a.equal((await verifyOffline(first)).place, 4);
  const restored = restore(t.checkpoint());
  a.deepEqual(offlineRecord(restored), first);
  restored.submit(restored.command({ type: "next" }));
  await play(restored);
  a.equal(offlineRecord(restored), null);
});

test("拒绝伪造战绩、经验、倍率、动作、版本或手号，以及未完成记录", async () => {
  const t = table({ game: "dd", mode: "rob", difficulty: "normal", seed: 915 });
  await play(t);
  const r = offlineRecord(t);
  await verifyOffline(r);
  for (const patch of [
    { id: "solo/foreign/12345" },
    { id: "online/a/1" },
    { rulesVersion: 0 },
    { seed: -1 },
    { seed: 0 },
    { style: "safe" },
    { win: !r.win },
    { xp: 150 },
    { net: 12345 },
    { multiplier: 1.6 },
    { difficulty: "hard", multiplier: 1.6 },
    { state: r.state + 1 },
    { actions: r.actions.slice(0, -1) },
    { actions: [["play", [0, 0]]] },
    { actions: [["next"]] },
    { actions: [["__proto__"]] },
    { actions: [["bid", 1, "x"]] },
    { actions: Array(16001).fill(["pass"]) },
  ])
    await a.rejects(verifyOffline({ ...r, ...patch }));
});

test("对手的合法动作仍须符合对应策略或本机超时保底", async () => {
  const t = table({ game: "poker", mode: "cash", n: 2, seed: 32 });
  t.submit(t.command({ type: "call" }));
  await t.decide(() => ({ action: { type: "raise", arg: 999 } }));
  t.submit(t.command({ type: "fold" }));
  await a.rejects(verifyOffline(offlineRecord(t)));
});

test("V1.0 困难斗地主中途续档，旧对手首出与新策略不同仍可校验", async () => {
  // Initial four actions captured from V1.0 (1ee4752), seed 3.
  const t = table({ game: "dd", mode: "bid", difficulty: "hard", seed: 3 });
  t.submit(t.command({ type: "bid", arg: 1 }));
  for (const action of [
    { type: "bid", arg: 0 },
    { type: "bid", arg: 2 },
    { type: "play", arg: [1, 15, 16, 17, 5, 6, 46] },
  ])
    await t.decide(() => ({ action }));
  const resumed = restore(t.checkpoint());
  await play(resumed);
  const result = await verifyOffline(offlineRecord(resumed));
  a.equal(result.multiplier, 1.6);
});
