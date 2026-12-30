"use strict";
const test = require("node:test");
const a = require("node:assert/strict");
const { decide, levels, styles } = require("../../src/p4/decision");
const { create, apply, invariant } = require("../../src/p4/game");
const { project, errorFor, fallback } = require("../../src/p4/view");
const { runner } = require("../../src/p4/runner");
const { table, restore } = require("../../src/p4/table");
const { offlineRecord } = require("../../src/online/xp");
const { verifyOffline } = require("../../server/offline");
const {
  newRoom,
  configFor,
  reserve,
  connect,
  command,
  wake,
} = require("../../server/room");

const config = {
  game: "poker",
  mode: "cash",
  n: 6,
  difficulty: "normal",
  style: "balanced",
};
const opening = () => {
  const g = create(config, 1);
  return project("poker", g, g.turn);
};

test("所有档位和打法：每次翻牌前禁止算法弃牌，真人建议仍可弃牌", () => {
  const v = opening();
  a.equal(v.phase, "pre");
  a.equal(decide(v, { allowPreflopFold: true }).action.type, "fold");
  a.equal(decide(v, { hint: true }).action.type, "fold");
  a.equal(errorFor(v, { type: "fold" }), "");
  for (const difficulty of levels) {
    for (const style of styles) {
      for (const nodes of [0, undefined]) {
        const d = decide(v, { difficulty, style, nodes });
        a.notEqual(d.action.type, "fold");
        a.equal(errorFor(v, d.action), "");
      }
    }
  }
  a.deepEqual(fallback(v), { type: "call" });
  a.deepEqual(fallback(v, { hint: true }), { type: "fold" });
  a.deepEqual(fallback(v, { allowPreflopFold: true }), { type: "fold" });
});

test("实际单机休闲桌和锦标赛多手运行：翻牌前无人机弃牌，翻牌后策略不变", () => {
  for (const mode of ["cash", "tournament"]) {
    const g = create({ ...config, mode }, 1);
    let postflopFolds = 0,
      completed = 0;
    for (let hand = 0; hand < 3; hand++) {
      if (hand && (g.champion != null || g.start() === false)) break;
      for (let step = 0; !g.done; step++) {
        a.ok(step < 200);
        const v = project("poker", g, g.turn);
        const d = decide(v);
        if (v.phase === "pre") a.notEqual(d.action.type, "fold");
        else {
          a.deepEqual(d, decide(v, { allowPreflopFold: true }));
          if (d.action.type === "fold") postflopFolds++;
        }
        a.equal(errorFor(v, d.action), "");
        a.ok(apply("poker", g, d.action, []));
      }
      invariant("poker", g, []);
      a.ok(g.board.length >= 3);
      completed++;
    }
    a.ok(completed >= 2, mode);
    a.ok(postflopFolds > 0, mode);
  }
});

test("计算失败和过时 Worker 返回弃牌也使用翻牌前合法跟注", async () => {
  const v = opening();
  const broken = runner(() => {
    throw Error("unavailable");
  });
  a.deepEqual((await broken.request(v)).action, { type: "call" });
  a.deepEqual((await broken.request(v, { hint: true })).action, {
    type: "fold",
  });
  const fake = {
    postMessage({ ticket }) {
      queueMicrotask(() =>
        this.onmessage({ data: { ticket, action: { type: "fold" } } }),
      );
    },
    terminate() {},
  };
  const worker = runner(() => fake);
  a.deepEqual((await worker.request(v)).action, { type: "call" });
  a.deepEqual((await worker.request(v, { hint: true })).action, {
    type: "fold",
  });
  worker.cancel();
});

test("旧版翻牌前弃牌存档及新版保底跟注均可恢复并补传经验", async () => {
  for (const old of [true, false]) {
    let t = table({ ...config, seed: 1 });
    const first = await t.decide((v) => ({
      action: fallback(v, { allowPreflopFold: old }),
    }));
    a.ok(first);
    a.equal(t.checkpoint().journal[0][1].type, old ? "fold" : "call");
    t = restore(t.checkpoint());
    for (let step = 0; t.cursor.seat !== -1; step++) {
      a.ok(step < 200);
      if (t.cursor.seat === 0) t.submit(t.command({ type: "call" }));
      else await t.decide(decide);
    }
    a.ok(await verifyOffline(offlineRecord(t)));
  }
});

for (const kind of ["friend", "public"]) {
  test(kind + " 服务端真实房间：算法补位在翻牌前不弃牌", () => {
    let now = 100000;
    const seats = Array.from({ length: 6 }, (_, i) =>
      i
        ? { kind: "bot", difficulty: levels[i % 3], style: styles[i % 3] }
        : { kind: "human" },
    );
    const r = newRoom(
      "ABC345",
      kind,
      configFor(
        {
          game: "poker",
          mode: "cash",
          n: 6,
          hints: true,
          timed: false,
          seats,
        },
        kind,
      ),
      seats,
      now,
    );
    reserve(
      r,
      { name: "测试", id: "owner", xp: 0, samples: { poker: [] } },
      now,
    );
    connect(r, 0, now);
    const msg = (type, extra = {}) => ({
      id: crypto.randomUUID(),
      room: r.room,
      v: 1,
      type,
      matchId: r.matchId,
      revision: r.snapshot?.revision,
      handId: r.snapshot?.handId,
      ...extra,
    });
    if (kind === "friend") command(r, 0, msg("start"), now);
    else wake(r, (now += 25000));
    let moves = 0;
    while (!r.snapshot.state.done && r.snapshot.state.phase === "pre") {
      a.ok(moves++ < 200);
      const i = r.snapshot.state.turn;
      if (i === 0) command(r, 0, msg("act", { action: { type: "call" } }), now);
      else {
        wake(r, (now = r.deadline));
        a.equal(r.snapshot.state.players[i].fold, false);
      }
    }
    a.ok(moves >= 6);
    a.ok(r.snapshot.state.board.length >= 3);
  });
}
