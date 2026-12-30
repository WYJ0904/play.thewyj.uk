"use strict";
const test = require("node:test");
const a = require("node:assert/strict");
const { Poker } = require("../../src/poker");
const { cardSamples } = require("../../src/p4/streams");
const { table } = require("../../src/p4/table");
const { runner } = require("../../src/p4/runner");
const { create, apply } = require("../../src/p4/game");
const { project, fallback, errorFor } = require("../../src/p4/view");
const { decide } = require("../../src/p4/decision");

test("相同可见牌按座位、提示分流，其他流多采样不改变当前序列", () => {
  const streams = Array.from({ length: 6 }, (_, seat) =>
    cardSamples(seat, [4, 10], false),
  );
  streams.push(cardSamples(0, [4, 10], true));
  const first = streams.map((next) => next());
  a.equal(new Set(first).size, 7);
  for (let i = 0; i < 1000; i++) {
    streams[6]();
    streams[3]();
  }
  for (const i of [0, 1, 2, 4, 5]) {
    const same = cardSamples(i, [4, 10], false);
    a.equal(same(), first[i]);
    a.equal(same(), streams[i]());
  }
});

test("P2 旧策略 seed 42：保留相同行动，三档采样后整副余牌与未调用一致", () => {
  function next(difficulty) {
    let x = 42;
    const rng = () =>
      (x = (Math.imul(x, 1664525) + 1013904223) >>> 0) / 2 ** 32;
    const g = new Poker({ n: 2, rng, difficulty });
    if (difficulty) {
      g.act = () => true;
      a.ok(g.bot());
      delete g.act;
    }
    a.ok(g.act(0, "fold"));
    g.start();
    return [...g.players.flatMap((p) => p.cards), ...g.deck].map((c) => c.id);
  }
  const baseline = next();
  a.deepEqual(baseline.slice(0, 2), [14, 13]);
  for (const level of ["easy", "normal", "hard"])
    a.deepEqual(next(level), baseline);
});

for (const [game, mode] of [
  ["poker", "cash"],
  ["poker", "tournament"],
  ["mah", "east"],
  ["mah", "south"],
  ["dd", "bid"],
  ["dd", "rob"],
]) {
  test("P4 " + mode + " 全席改变计算量，固定合法行动后下一手牌序不变", () => {
    function run(nodes) {
      const n = { poker: 6, mah: 4, dd: 3 }[game];
      const g = create({ game, mode, n, style: "balanced" }, 42);
      const played = [],
        seats = new Set();
      let used = 0,
        count = 0;
      while (!g.done) {
        a.ok(++count <= 500);
        const v = project(game, g, g.turn, played);
        seats.add(g.turn);
        const d = decide(v, { nodes, difficulty: "hard" });
        a.equal(errorFor(v, d.action), "");
        a.ok(d.used <= nodes);
        used += d.used;
        // Keep the referee inputs identical across runs, even if policies differ.
        const fixed =
          game === "poker"
            ? { type: "call" }
            : v.legal.bids
              ? { type: "bid", arg: v.legal.bids.at(-1) }
              : fallback(v);
        a.ok(apply(game, g, fixed, played));
      }
      a.equal(seats.size, g.players.length);
      const result = project(game, g);
      g.start();
      const ids = (xs) => xs.map((c) => c.id);
      return {
        used,
        trace: {
          result,
          hands: g.players.map((p) => ids(p.cards ?? p.hand)),
          stock: ids(g.wall ?? g.deck),
          dead: ids(g.dead ?? []),
        },
      };
    }
    const baseline = run(0);
    a.equal(baseline.used, 0);
    for (const nodes of [1, 128]) {
      const sampled = run(nodes);
      a.ok(sampled.used > 0);
      a.deepEqual(sampled.trace, baseline.trace);
    }
  });
}

function fake() {
  const jobs = [];
  const r = runner(() => ({
    postMessage(packet) {
      jobs.push({ worker: this, ...structuredClone(packet) });
    },
    terminate() {
      this.closed = true;
    },
  }));
  return { ...r, jobs };
}

test("日麻非法提示 -1 只能返回合法建议，迟到回包和坏消息不提交", async () => {
  const t = table({ game: "mah", seed: 11, difficulty: "hard" });
  const r = fake(),
    before = t.checkpoint();
  const v = t.view();
  a.ok(v.legal.discard.length);
  for (const fault of ["invalid", "timeout", "messageerror", "error"]) {
    const pending = t.decide((view, opts) =>
      r.request(view, opts, fault === "timeout" ? 5 : 1500),
    );
    const { worker, ticket } = r.jobs.at(-1);
    if (fault === "invalid")
      worker.onmessage({
        data: { ticket, action: { type: "discard", arg: -1 } },
      });
    if (fault === "messageerror") worker.onmessageerror();
    if (fault === "error") worker.onerror(new Error("Worker fault"));
    const d = await pending;
    a.equal(d.stop, "fallback");
    a.equal(d.action.type, "discard");
    a.ok(v.legal.discard.includes(d.action.arg));
    a.ok(worker.closed);
    worker.onmessage({
      data: {
        ticket,
        action: { type: "discard", arg: v.legal.discard.at(-1) },
      },
    });
    a.deepEqual(t.checkpoint(), before);
  }
});

test("切桌、取消、迟到与重复回包，只有当前席能提交一次", async () => {
  const r = fake();
  const t = table({ game: "poker", n: 6, seed: 42 });
  const next = table({ game: "poker", n: 6, seed: 111 });
  const pending = t.decide(r.request);
  const old = r.jobs[0];
  t.cancel();
  r.cancel();
  a.equal(await pending, null);
  a.ok(old.worker.closed);
  const signal = new AbortController();
  const inFlight = next.decide(r.request, { signal: signal.signal });
  signal.abort();
  a.equal(await inFlight, null);
  a.ok(r.jobs[1].worker.closed);
  const live = next.decide(r.request, { nodes: 1, seed: 111 });
  const job = r.jobs.at(-1);
  a.doesNotMatch(JSON.stringify(job), /"(seed|deck|rng|journal|signal)"\s*:/);
  const stale = { data: { ticket: old.ticket, action: { type: "fold" } } };
  old.worker.onmessage(stale);
  job.worker.onmessage(stale);
  const fresh = { data: { ticket: job.ticket, action: { type: "call" } } };
  job.worker.onmessage(fresh);
  job.worker.onmessage(fresh);
  a.equal((await live).revision, 1);
  a.equal(next.cursor.expectedRevision, 1);
  a.deepEqual(next.checkpoint().journal[0][1], { type: "call" });
  a.equal(t.cursor.expectedRevision, 0);
  r.cancel();
});

test("Worker 未能创建、超期回包早于计时器均采用合法保底动作", async () => {
  const v = table({ game: "poker", n: 2, seed: 42 }).view();
  const broken = runner(() => {
    throw new Error("Worker unavailable");
  });
  const r = fake();
  const pending = r.request(v, {}, 0);
  const { worker, ticket } = r.jobs[0];
  worker.onmessage({ data: { ticket, action: { type: "call" } } });
  for (const d of [await pending, await broken.request(v)]) {
    a.equal(d.stop, "fallback");
    a.deepEqual(d.action, fallback(v));
    a.equal(errorFor(v, d.action), "");
  }
  a.ok(worker.closed);
});
