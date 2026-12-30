const test = require("node:test");
const { a, G, random } = require("./common");
const { localTransport } = require("../src/transport");
const p4 = require("./p4");
test("过期修订与重复命令拒绝", () => {
  const g = new G.Poker({ n: 2, rng: random(7) });
  const ch = localTransport((i) => g.act(i, "call"));
  a.equal(ch.send(0, 1), false);
  a.equal(ch.revision(), 0);
  a.ok(ch.send(0, 0));
  a.equal(ch.send(0, 1), false);
  a.equal(ch.revision(), 1);
  a.equal(g.turn, 1);
});
test("困难日麻超时、迟到回包、非法建议和合法回退", async () => {
  let worker;
  global.WORKER_CODE = "";
  global.Worker = class {
    constructor() {
      worker = this;
    }
    postMessage(data) {
      this.data = structuredClone(data);
    }
  };
  const g = new G.Mahjong({ rng: random(11), difficulty: "hard" });
  const think = require("../src/thinking");
  const pending = think(g);
  const old = worker.data;
  a.deepEqual(Object.keys(old).sort(), [
    "difficulty",
    "i",
    "indicators",
    "key",
    "players",
  ]);
  for (const p of old.players.slice(1))
    a.deepEqual(Object.keys(p).sort(), ["melds", "riichi", "river"]);
  a.equal(await pending, undefined);
  const again = think(g),
    next = worker.data;
  a.notEqual(old.key, next.key);
  worker.onmessage({ data: { key: old.key, value: -2 } });
  worker.onmessage({ data: { key: next.key, value: -1 } });
  const value = await again;
  a.notEqual(value, -2);
  const allowed = g.legal().discard;
  a.ok(value === undefined || value === -1 || allowed.includes(value));
  a.ok(g.bot(0, value));
  a.ok(allowed.includes(g.players[0].river.at(-1).id));
});
if (p4)
  for (const game of ["mah", "poker", "dd"])
    test("P4 cancel/timeout/invalid " + game, async () => {
      const g = p4.create(
        {
          game,
          n: game === "mah" ? 4 : 3,
          style: "balanced",
          difficulty: "hard",
        },
        57,
      );
      const v = p4.project(game, g, g.turn);
      let worker;
      const r = p4.runner(
        () =>
          (worker = {
            postMessage(m) {
              this.data = m;
            },
            terminate() {
              this.stopped = true;
            },
          }),
      );
      const job = r.request(v, {
          difficulty: "hard",
          style: "balanced",
          seed: 57,
        }),
        old = worker;
      a.deepEqual(Object.keys(old.data).sort(), ["options", "ticket", "view"]);
      a.deepEqual(old.data.view, v);
      a.deepEqual(old.data.options, {
        difficulty: "hard",
        style: "balanced",
        nodes: undefined,
        ms: undefined,
      });
      a.doesNotMatch(
        JSON.stringify(old.data),
        /"(seed|journal|dead|wall|deck|rng|shown|ura|winners)":/,
      );
      a.ok(v.players.every((p) => !p.cards && !p.hand));
      r.cancel();
      a.equal(await job, null);
      a.ok(old.stopped);
      const next = r.request(v, {}, 20);
      old.onmessage({
        data: { ticket: old.data.ticket, action: { type: "invalid" } },
      });
      const timeout = await next;
      a.equal(timeout.stop, "fallback");
      a.equal(p4.errorFor(v, timeout.action), "");
      const bad = r.request(v);
      worker.onmessage({
        data: { ticket: worker.data.ticket, action: { type: "invalid" } },
      });
      const answer = await bad;
      a.equal(answer.stop, "fallback");
      a.ok(p4.apply(game, g, answer.action, []));
    });
