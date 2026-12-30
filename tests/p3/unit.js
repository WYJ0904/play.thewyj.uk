"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict");
const { mixer } = require("../../src/audio");
const { presenter } = require("../../src/presentation");
const { plan, piece, profiles } = require("../../src/presentation/plan");
const { sample } = require("../../src/presentation/motion");
const { fixture } = require("../../demo/p3/fixtures");
const view = (list) => list.map((p) => piece(p, 0));
function session(game, speed = "normal", replay = false) {
  let now = 0,
    frame,
    id = 0;
  const nodes = new Map(),
    sounds = [],
    steps = [];
  const clock = {
    now: () => now,
    frame: (fn) => {
      assert.ok(!frame);
      frame = fn;
      return ++id;
    },
    cancel: () => {
      frame = null;
    },
  };
  const stage = {
    draw: (p) => nodes.set(p.key, p),
    remove: (k) => nodes.delete(k),
    sync: (list) => {
      nodes.clear();
      list.forEach(stage.draw);
    },
  };
  const audio = {
    cue: (c) => sounds.push({ now, ...c }),
    stop() {},
    pause() {},
    resume() {},
  };
  const player = presenter({
    game,
    stage,
    viewer: 0,
    clock,
    speed,
    audio,
    replay,
    onStep: (s) => steps.push(s.kind),
  });
  const data = fixture(game);
  player.restore(data.initial);
  return {
    player,
    nodes,
    sounds,
    steps,
    ...data,
    callback: () => frame,
    advance(ms) {
      now += ms;
      const fn = frame;
      frame = null;
      fn?.();
    },
  };
}
for (const game of ["mah", "poker", "dd"]) {
  test(
    game +
      " — no skipped objects, final state, three speeds and duplicate protection",
    async () => {
      for (const speed of ["normal", "fast", "off"]) {
        const r = session(game, speed),
          scale = speed === "fast" ? 0.44 : 1;
        const before = JSON.stringify(r.events),
          p = r.player.play(r.events, r.final);
        assert.equal(await r.player.play(r.events, r.final), "duplicate");
        if (speed !== "off") {
          for (let t = 0; t <= r.timeline.end + 16; t += 16)
            r.advance(16 * scale);
          assert.deepEqual(
            r.steps,
            r.events.map((e) => e.kind),
          );
          assert.equal(r.sounds.length, r.timeline.cues.length);
          r.sounds.forEach((s, i) =>
            assert.ok(Math.abs(s.now - r.timeline.cues[i].at * scale) < 17),
          );
        } else assert.equal(r.sounds.length, 0);
        assert.equal(await p, speed === "off" ? "settled" : "finished");
        assert.deepEqual([...r.nodes.values()], view(r.final));
        assert.equal(JSON.stringify(r.events), before);
        assert.ok(!r.callback() && !r.player.busy);
        assert.equal(await r.player.play(r.events, []), "duplicate");
        assert.deepEqual([...r.nodes.values()], view(r.final));
      }
    },
  );
  test(
    game + " — cancel, speed, stale frame, refresh, switch and pause",
    async () => {
      const r = session(game);
      const p = r.player.play(r.events, r.final);
      r.advance(220);
      const old = r.callback(),
        snapshot = JSON.stringify([...r.nodes]);
      r.player.pause();
      r.advance(9000);
      assert.equal(JSON.stringify([...r.nodes]), snapshot);
      assert.equal(
        await r.player.play([{ ...r.events[0], handId: 2 }], []),
        "busy",
      );
      r.player.resume();
      r.advance(100);
      assert.notEqual(JSON.stringify([...r.nodes]), snapshot);
      r.player.setSpeed("fast");
      assert.equal(await p, "cancelled");
      old();
      assert.deepEqual([...r.nodes.values()], view(r.final));
      const fresh = session(game);
      const checkpoint = r.player.checkpoint;
      assert.deepEqual(checkpoint, {
        handId: 1,
        revision: r.events.length,
        index: 0,
      });
      fresh.player.restore(r.final, checkpoint);
      assert.equal(await fresh.player.play(r.events, []), "duplicate");
      assert.equal(fresh.sounds.length, 0);
      const next = r.player.play([{ ...r.events[0], handId: 2 }], r.initial);
      r.player.destroy();
      old();
      assert.equal(await next, "cancelled");
      assert.equal(r.nodes.size, 0);
      assert.equal(await r.player.play(r.events, r.final), "closed");
    },
  );
  test(game + " — initial / event / final continuity and flips", () => {
    const { initial, timeline, final } = fixture(game);
    const state = new Map(view(initial).map((p) => [p.key, p]));
    for (const t of timeline.tracks) {
      if (state.has(t.key)) assert.deepEqual(t.from, state.get(t.key));
      const at = (p) => sample(t, t.start + t.duration * p);
      assert.equal(at(0).x, t.from.x);
      assert.equal(at(0.49).face, t.from.face);
      if (t.flip) {
        assert.ok(at(0.5).foreshorten < 0.0001);
        assert.equal(at(0.51).face, t.to.face);
        if (t.type === "tile") assert.ok(at(0.5).edge > 0.3);
      }
      assert.deepEqual(at(1), t.to);
      if (t.remove) state.delete(t.key);
      else state.set(t.key, t.to);
    }
    assert.deepEqual([...state.values()], view(final));
  });
}
test("hidden getter never read, private steps and sounds omitted, immutable cursor", () => {
  const back = {
    x: 1,
    y: 2,
    w: 5,
    h: 6,
    owner: 1,
    visibility: "self",
    get face() {
      throw Error("secret read");
    },
  };
  const e = {
    kind: "Draw",
    handId: 1,
    revision: 1,
    index: 0,
    visibility: "public",
    moves: [{ key: "slot", type: "tile", from: back, to: back }],
  };
  const p = plan("mah", 0, [
    e,
    {
      ...e,
      index: 1,
      visibility: "self",
      actor: 1,
      kind: "Tsumo",
      get moves() {
        throw Error("private");
      },
    },
  ]);
  assert.equal(p.tracks.length, 1);
  assert.equal(p.tracks[0].to.face, null);
  assert.equal(p.cues.length, 1);
  assert.deepEqual(p.last, [1, 1, 1]);
  assert.throws(() => plan("mah", 0, [e, e]));
  assert.throws(() => plan("mah", 0, [{ ...e, index: -1 }]));
  assert.throws(() =>
    plan("mah", 0, [{ ...e, moves: [...e.moves, ...e.moves] }]),
  );
  assert.throws(() => plan("mah", 0, [{ ...e, kind: "unknown" }]));
  assert.equal(
    piece(
      { key: "a", type: "card", ...fixture("dd").events[1].moves[0].to },
      null,
    ).face,
    null,
  );
});
test("four directions, riichi sideways, concealed kan and declaration without invented supplement", () => {
  const { events, timeline } = fixture("mah");
  const tracks = (k) => timeline.tracks.filter((t) => t.kind === k);
  assert.equal(tracks("Wall").length, 136);
  assert.equal(tracks("Deal").length, 53);
  assert.deepEqual(
    new Set(tracks("Deal").map((t) => t.to.a)),
    new Set([-0, -90, -180, -270]),
  );
  assert.equal(tracks("Riichi")[0].to.a, -90);
  assert.deepEqual(
    tracks("ClosedKan").map((t) => t.to.face),
    [null, "六萬", "六萬", null],
  );
  const declaration = plan(
    "mah",
    0,
    events.filter((e) => e.kind === "DeclareKan"),
  );
  assert.equal(declaration.tracks.length, 1);
  const t = {
    ...tracks("Riichi")[0],
    from: { ...tracks("Riichi")[0].from, a: 180 },
  };
  assert.ok(sample(t, t.start + 110).a > 180);
});
test("burn / flop / turn / river stay anonymous until each half turn, disjoint awards", () => {
  const { timeline, events } = fixture("poker");
  assert.equal(
    timeline.tracks.filter((t) => t.kind === "Burn" && !t.to.face).length,
    3,
  );
  const order = timeline.tracks.filter((t) =>
    ["Flop", "Turn", "River"].includes(t.kind),
  );
  assert.equal(order.length, 5);
  order.forEach((t, i) => {
    assert.equal(t.from.face, null);
    if (i) assert.ok(t.start > order[i - 1].start);
  });
  assert.deepEqual(
    events
      .filter((e) => ["Award", "Refund"].includes(e.kind))
      .map((e) => e.moves.reduce((n, m) => n + Number(m.from.face), 0)),
    [20, 120, 90, 80],
  );
});
test("landlord rotates seats, takes three, sweeps after two passes and caps 20-card stagger", () => {
  const { events } = fixture("dd");
  const deal = events[1].moves;
  assert.equal(deal.length, 51);
  assert.equal(deal.filter((m) => m.to.visibility === "self").length, 17);
  const transfer = events.find((e) => e.kind === "TakeBottom").moves;
  const cards = transfer.filter((m) => m.type === "card");
  assert.equal(cards.length, 20);
  assert.equal(cards.filter((m) => m.from.visibility === "public").length, 3);
  assert.ok(cards.every((m) => m.to.visibility === "self"));
  assert.equal(
    transfer.filter((m) => m.type === "label" && m.remove).length,
    1,
  );
  for (const [i, e] of events.entries())
    if (e.kind === "Sweep")
      assert.ok(events.slice(i - 2, i).every((a) => a.kind === "Pass"));
  const long = plan("dd", 0, [
    { ...events[1], kind: "Play", moves: deal.slice(0, 20), hold: 0 },
  ]);
  assert.equal(long.end, profiles.dd.Play[0] + 110);
});
test("replay is silent and unrecognised restore cannot rewind a later checkpoint", async () => {
  const r = session("dd", "fast", true),
    p = r.player.play(r.events, r.final);
  r.advance(400);
  r.player.restore(r.initial, r.events[1]);
  assert.equal(r.player.busy, true);
  r.advance(50000);
  assert.equal(await p, "finished");
  assert.equal(r.sounds.length, 0);
});
test("mixer duck/release, mute, overlap cap, absent audio and unload", async () => {
  const buses = [],
    sources = [];
  const ctx = {
    currentTime: 0,
    state: "running",
    resume: async () => {},
    close: async () => {},
    decodeAudioData: async () => ({ duration: 30 }),
    createGain() {
      const gain = {
        cancelScheduledValues() {},
        setTargetAtTime(v) {
          this.value = v;
        },
      };
      buses.push(gain);
      return { gain, connect() {} };
    },
    createBufferSource() {
      const s = {
        connect() {},
        disconnect() {},
        start() {},
        stop() {
          this.onended?.();
        },
      };
      sources.push(s);
      return s;
    },
  };
  const m = mixer({ load: async () => new ArrayBuffer(2), context: () => ctx });
  assert.ok(await m.unlock());
  const music = buses[2].value;
  assert.ok(m.cue({ name: "ron", channel: "voice" }));
  assert.ok(buses[2].value < music);
  sources.at(-1).stop();
  assert.equal(buses[2].value, music);
  m.set("fx", 0);
  assert.ok(!m.cue({ name: "tile", channel: "fx" }));
  m.set("fx", 1);
  for (let i = 0; i < 6; i++) {
    ctx.currentTime += 0.2;
    assert.ok(m.cue({ name: "tile", channel: "fx" }));
    assert.ok(!m.cue({ name: "tile", channel: "fx" }));
  }
  ctx.currentTime++;
  assert.ok(!m.cue({ name: "chip", channel: "fx" }));
  m.destroy();
  assert.equal(
    await mixer({
      context() {
        throw Error("denied");
      },
    }).unlock(),
    false,
  );
});
test("remaining tournament and betting steps use the same cursor and geometry", () => {
  const { events } = fixture("poker");
  const m = events.find((e) => e.kind === "BetTo").moves[0];
  const input = ["Blind", "Check", "Call", "Settle"].map((kind, index) => ({
    handId: 7,
    revision: 14,
    index,
    actor: 2,
    kind,
    visibility: "public",
    moves:
      kind === "Check"
        ? []
        : [{ ...m, to: { ...m.to, x: -73.5, y: 90.1, a: 117 } }],
  }));
  const p = plan("poker", 0, input);
  assert.equal(p.tracks.length, 3);
  assert.deepEqual(
    p.cues.filter((c) => c.channel === "voice").map((c) => c.name),
    ["check", "call"],
  );
  assert.equal(p.tracks[2].to.x, -73.5);
  assert.equal(p.tracks[2].to.a, 117);
  assert.deepEqual(p.last, [7, 14, 3]);
  assert.throws(() => presenter({ game: "dd", viewer: 3 }));
});
test("one frame crossed per late tick leaves no stale sounds or callbacks after repeated interruption", async () => {
  const r = session("poker");
  for (let i = 1; i <= 50; i++) {
    const pending = r.player.play(
      r.events.map((e) => ({ ...e, handId: i })),
      r.final,
    );
    r.advance(137);
    const late = r.callback();
    r.player.cancel();
    late();
    assert.equal(await pending, "cancelled");
    assert.ok(!r.callback());
    assert.deepEqual([...r.nodes.values()], view(r.final));
  }
});
