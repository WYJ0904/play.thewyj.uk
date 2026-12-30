// Integration-only checks. Never load modules from an adjacent worktree.
const test = require("node:test");
const { a, G, levels, conserve } = require("./common");
const p4 = require("./p4");
if (!p4) test.skip("P4 座位视图、策略与赛事尚未整合", () => {});
else
  for (const [game, mode] of [
    ["mah", "east"],
    ["mah", "south"],
    ["poker", "cash"],
    ["poker", "tournament"],
    ["dd", "rob"],
    ["dd", "bid"],
  ]) {
    test("整合后提示、策略和牌序 " + game + " " + mode, () => {
      const profile = {
        game,
        mode,
        n: { mah: 4, poker: 6, dd: 3 }[game],
        style: "balanced",
        difficulty: "normal",
      };
      function simulate(hints, seed) {
        const g = p4.create(profile, seed),
          played = [],
          trace = [];
        let step = 0;
        while (!g.done) {
          a.ok(++step <= 600);
          const v = p4.project(game, g, g.turn, played);
          const spectators = p4.project(game, g, null, played);
          a.equal(spectators.hand, undefined);
          a.equal(spectators.legal, null);
          for (const obj of [v, spectators]) {
            a.doesNotMatch(
              JSON.stringify(obj),
              /"(wall|dead|deck|seed|rng|ura|winners)"\s*:/,
            );
            for (const p of obj.players) {
              a.equal(p.cards, undefined);
              a.equal(p.hand, undefined);
              a.equal(p.shown, undefined);
            }
          }
          const copy = structuredClone(v);
          if (g.turn === 0)
            for (let j = 0; j < hints; j++) {
              const { action } = p4.decide(v, profile);
              a.equal(p4.errorFor(v, action), "");
            }
          const { action } = p4.decide(v, profile);
          a.deepEqual(v, copy);
          a.equal(p4.errorFor(v, action), "");
          trace.push([g.turn, action]);
          a.ok(p4.apply(game, g, action, played));
          conserve(game, g);
          p4.invariant(game, g, played);
        }
        const final = p4.project(game, g, null, played);
        if (g.champion == null && !g.ended) g.start();
        return {
          trace,
          final,
          next: g.players.map((p) => (p.cards || p.hand).map((c) => c.id)),
          stock: (g.wall || g.deck).map((c) => c.id),
          dead: (g.dead || []).map((c) => c.id),
          bottom: (g.bottom || []).map((c) => c.id),
        };
      }
      for (const seed of [42, 365]) {
        const expected = simulate(0, seed);
        for (const n of [1, 10])
          a.deepEqual(
            simulate(n, seed),
            expected,
            "seed " + seed + " hints " + n,
          );
      }
    });
    test("三档三风格强制截断及错误回包 " + game + " " + mode, async () => {
      const g = p4.create(
        {
          game,
          mode,
          n: { mah: 4, poker: 6, dd: 3 }[game],
          difficulty: "normal",
          style: "balanced",
        },
        7,
      );
      const v = p4.project(game, g, g.turn);
      a.deepEqual(p4.styles, ["safe", "balanced", "attack"]);
      for (const difficulty of levels)
        for (const style of p4.styles) {
          for (const [stop, option] of [
            ["cancel", { signal: AbortSignal.abort() }],
            ["time", { ms: 0 }],
            ["nodes", { nodes: 0 }],
          ]) {
            const result = p4.decide(v, { difficulty, style, ...option });
            a.equal(result.stop, stop);
            a.equal(p4.errorFor(v, result.action), "");
          }
        }
      let worker;
      const r = p4.runner(
        () =>
          (worker = {
            postMessage(m) {
              this.ticket = m.ticket;
            },
            terminate() {
              this.killed = true;
            },
          }),
      );
      const first = r.request(v),
        old = worker,
        second = r.request(v);
      a.equal(await first, null);
      a.ok(old.killed);
      old.onmessage({
        data: { ticket: old.ticket, action: { type: "invalid" } },
      });
      worker.onerror();
      const result = await second;
      a.equal(result.stop, "fallback");
      a.equal(p4.errorFor(v, result.action), "");
    });
  }
