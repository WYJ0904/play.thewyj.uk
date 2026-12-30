const test = require("node:test");
const { a, G, types, levels, random, play } = require("./common");
const p4 = require("./p4");
const { project } = require("../src/transport");
const all = process.env.P5_ALL === "1";
const field = (id) => (id === "mah" ? "hand" : "cards");
const ids = (h) => h.map((x) => x.id);
const choose = (id, g, i) => (id === "poker" ? g.equity(i, 140) : g.hint(i));
function guard(list, allowed = []) {
  return new Proxy(list, {
    get(target, key) {
      if (key !== "length" && !allowed.includes(Number(key)))
        throw Error("private read " + String(key));
      return target[key];
    },
  });
}
function protect(id, g, i) {
  g.players.forEach((p, j) => {
    if (j !== i) p[field(id)] = guard(p[field(id)]);
  });
  if (g.wall) {
    g.wall = guard(g.wall);
    g.dead = guard(
      g.dead,
      G.range(g.kanCount + 1).map((k) => 4 + 2 * k),
    );
  }
  if (g.deck) g.deck = guard(g.deck);
  if (g.phase === "bid") g.bottom = guard(g.bottom);
}
function capture(g, legal) {
  const captured = [];
  for (const k of [
    "bid",
    "play",
    "act",
    "discard",
    "kakan",
    "ankan",
    "tsumo",
    "respond",
  ])
    if (g[k])
      g[k] = (...args) => {
        captured.push([k, ...args]);
        return true;
      };
  // Legal actions are supplied by the referee. Only decision reads are under test.
  g.legal = () => legal;
  a.ok(g.bot());
  a.equal(captured.length, 1);
  return captured;
}
function snapshot(id, g, i) {
  const view = project(id, g, i);
  for (const [j, p] of view.players.entries())
    if (j !== i) a.equal(p.cards, undefined);
  const pub = project(id, g, null);
  for (const p of pub.players) a.equal(p.cards, undefined);
  const modern = p4?.project(id, g, i);
  const observer = p4?.project(id, g, null);
  if (observer) {
    a.equal(observer.hand, undefined);
    a.equal(observer.drawn, undefined);
    a.equal(observer.legal, null);
    for (const v of [modern, observer])
      for (const p of v.players) {
        a.equal(p.cards, undefined);
        a.equal(p.hand, undefined);
        a.equal(p.shown, undefined);
      }
  }
  for (const v of [view, pub, modern, observer].filter(Boolean))
    a.doesNotMatch(
      JSON.stringify(v),
      /"(wall|dead|deck|seed|rng|ura|winners)"\s*:/,
    );
  const decision = modern
    ? p4.decide(modern, { difficulty: g.difficulty, style: "balanced" }).action
    : undefined;
  if (modern) a.equal(p4.errorFor(modern, decision), "");
  // Capture the policy output before arbitration can legitimately depend on others.
  const legal = g.legal();
  const hint =
    g.phase !== "bid" && g.phase !== "offer" ? choose(id, g, i) : undefined;
  const captured = capture(g, legal);
  return { view, pub, modern, observer, decision, legal, hint, captured };
}
function position(id, Type, difficulty, i, phase, seed) {
  const g = new Type({ rng: random(seed), difficulty });
  if (id === "mah") {
    for (let k = 0; k < i + phase * 4; k++) {
      if (g.phase === "offer") a.ok(g.respond("pass"));
      if (g.done) break;
      const legal = g.legal().discard;
      a.ok(legal.length);
      a.ok(g.discard(g.turn, legal.at(-1)));
    }
    if (g.phase === "offer") a.ok(g.respond("pass"));
  } else if (id === "poker") {
    while (g.turn !== i || g.board.length < phase * 3) {
      a.ok(!g.done);
      a.ok(g.act(g.turn, "call"));
    }
  } else {
    for (let k = 0; k < (phase ? (i + 2) % 3 : i); k++) a.ok(g.bid(k, 0));
    if (phase) {
      a.ok(g.bid(g.turn, 3));
      a.ok(g.play(g.turn, [g.players[g.turn].cards[0].id]));
    }
  }
  return g;
}
function swap(id, g, i) {
  const f = field(id),
    others = g.players.filter((_, j) => j !== i);
  const [x, y] = others.map((p) => p[f]);
  const index = (h) =>
    h.findIndex(
      (c) => c.id !== others[0].drawn && !g.bottom?.some((b) => b.id === c.id),
    );
  const j = index(x),
    k = y.findIndex(
      (c) =>
        c.id !== others[1].drawn &&
        !g.bottom?.some((b) => b.id === c.id) &&
        (id === "mah" ? c.t !== x[j].t : c.r !== x[j].r),
    );
  a.ok(j >= 0 && k >= 0);
  [x[j], y[k]] = [y[k], x[j]];
  if (id === "dd") others.forEach((p) => (p.cards = g.sorted(p.cards)));
}
for (const [id, Type] of Object.entries(types)) {
  for (const difficulty of levels)
    test("隔离 " + id + " " + difficulty, () => {
      const n = { mah: 4, dd: 3, poker: 6 }[id];
      let pairs = 0;
      for (let i = 0; i < n; i++)
        for (const phase of [0, 1]) {
          let valid = 0;
          for (let seed = 7; valid < (all ? 20 : 1); seed++) {
            a.ok(seed < 500, "insufficient eligible fixtures");
            const make = () => position(id, Type, difficulty, i, phase, seed);
            const left = make();
            // A call or win can change the next acting seat. Do not count it as a discard sample.
            if (left.turn !== i || left.done || left.phase === "offer")
              continue;
            const right = make();
            swap(id, right, i);
            const v = snapshot(id, left, i);
            a.deepEqual(
              snapshot(id, right, i),
              v,
              JSON.stringify({ id, difficulty, i, phase, seed }),
            );
            const denied = make();
            protect(id, denied, i);
            a.throws(
              () => denied.players[(i + 1) % n][field(id)][0],
              /private read/,
            );
            if (id !== "dd" || phase)
              a.deepEqual(choose(id, denied, i), v.hint);
            if (p4) a.deepEqual(p4.project(id, denied, i), v.modern);
            a.deepEqual(capture(denied, v.legal), v.captured);
            valid++;
            pairs++;
          }
        }
      console.log({ id, difficulty, pairs });
    });
  test("提示 0/1/10 次不影响结算、行动和下一手 " + id, () => {
    function trace(count) {
      const g = new Type({ rng: random(42), n: 2 });
      if (id === "dd") a.ok(g.bid(0, 3));
      const first = ids(g.players[0][field(id)]),
        actions = [];
      for (let j = 0; j < count; j++) choose(id, g, 0);
      if (id === "poker") a.ok(g.act(0, "fold"));
      play(id, g, () => {
        const seat = g.turn;
        const ok = g.bot();
        actions.push([seat, g.log[0]]);
        return ok;
      });
      const payout = g.scores || g.score || g.players.map((p) => p.stack);
      g.start();
      return {
        first,
        payout,
        actions,
        next: g.players.map((p) => ids(p[field(id)])),
        stock: ids(g.wall || g.deck),
      };
    }
    const [zero, once, ten] = [0, 1, 10].map(trace);
    console.log(
      JSON.stringify(
        [zero, once, ten].map((x) => [x.first, x.payout, x.next[0]]),
      ),
    );
    a.deepEqual([once, ten], [zero, zero]);
  });
}
test("T 固定发牌流不得受其他座位策略采样影响", () => {
  const sample = (level) => {
    const g = new G.Poker({ rng: random(42), n: 2, difficulty: level });
    const act = g.act.bind(g);
    g.act = () => true;
    g.bot();
    g.act = act;
    a.ok(g.act(0, "fold"));
    g.start();
    return ids(g.players[0].cards);
  };
  a.deepEqual(sample("easy"), sample("hard"));
});
test("D 隐藏槽不使用私牌实体 ID，seed 9", () => {
  const g = new G.Landlord({ rng: random(9) });
  a.ok(g.bid(0, 0));
  a.ok(g.bid(1, 3));
  const s = require("../src/surface").layout("dd", g, [], 892, 320);
  const slots = [...s.parts.values()].filter(
    (p) => p.kind === "hand" && p.seat === 1,
  );
  a.equal(slots.length, 20);
  const privateKeys = new Set(g.players[1].cards.map((c) => "c" + c.id));
  a.equal(slots.filter((p) => privateKeys.has(p.key)).length, 0);
});
// Preserve the direct legacy layout check above. Also compare the real
// viewer -> adapter -> geometry path under permutations of concealed cards.
for (const [id, Type] of Object.entries(types))
  test("P4 → P2 暗槽键、顺序、标签与坐标不受他家暗牌影响 " + id, () => {
    const { adapt } = require("../src/project"),
      { layout } = require("../src/surface");
    const g = new Type({ rng: random(9) });
    if (id === "dd") {
      a.ok(g.bid(0, 0));
      a.ok(g.bid(1, 3));
    }
    const snapshot = () => {
      const v = p4.project(id, g, 0);
      const display = adapt(v, { difficulty: "normal", style: "balanced" });
      const { parts } = layout(id, display, [], 892, 320);
      const slots = [...parts.values()].filter(
        (p) => p.kind === "hand" && p.seat !== 0,
      );
      a.equal(
        slots.length,
        v.players.slice(1).reduce((n, p) => n + p.count, 0),
      );
      for (const [i, row] of display.players.entries())
        if (i) {
          const h = row[field(id)];
          for (const [j, card] of h.entries())
            a.deepEqual(card, { id: "back-" + i + "-" + j });
          const seat = slots.filter((p) => p.seat === i);
          for (const [j, p] of seat.entries()) {
            a.equal(p.key, "back-" + i + "-" + j);
            a.ok(p.hidden);
            a.ok(p.choice == null && p.label == null);
            a.match(p.html, /hidden-tile|card back/);
          }
        }
      return slots;
    };
    const first = snapshot();
    swap(id, g, 0);
    a.deepEqual(snapshot(), first);
    protect(id, g, 0);
    a.deepEqual(snapshot(), first);
  });
