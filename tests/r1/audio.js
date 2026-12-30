"use strict";
// node build.js && node --test tests/r1/audio.js
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { table } = require("../../src/p4/table");
const { decide } = require("../../src/p4/decision");
const { adapt } = require("../../src/project");
const { layout } = require("../../src/surface");
const { plan } = require("../../src/timeline");
const { plan: compile } = require("../../src/presentation/plan");
const { presenter } = require("../../src/presentation");
const { voiceFor, voiceClip } = require("../../src/audio/cast");
const { mixer } = require("../../src/audio");

function trace(config) {
  const t = table(config);
  const { game } = config;
  let prior;
  function project() {
    const facts = t.events();
    const view = adapt(t.view(), t.config, facts);
    const next = layout(game, view, [], 892, 333, prior);
    const steps = plan(prior, next, facts);
    prior = next;
    const voices = [];
    for (const step of steps) {
      const { cues } = compile(game, 0, [step], null, voiceFor);
      for (const cue of cues.filter((c) => c.channel === "voice")) {
        assert.equal(cue.actor, facts[step.sourceIndex].actor);
        voices.push({ ...cue, ...voiceClip(cue) });
      }
    }
    return voices;
  }
  project();
  return {
    t,
    next() {
      t.submit(t.command({ type: "next" }));
      prior = null;
      project();
    },
    async act(action) {
      const r = await t.decide(action ? () => ({ action }) : decide);
      if (r.action) t.submit(t.command(r.action));
      return project();
    },
  };
}
test("P4 → P3 stable cast across winds and buttons, human included", async () => {
  for (const [game, n, ids] of [
    ["mah", 4, [0, 1, 2, 3]],
    ["poker", 6, [7, 4, 0, 5, 6, 1]],
  ]) {
    const run = trace({ game, n, seed: 1 });
    const actors = new Set(),
      dealers = new Set();
    for (let hand = 0; hand < 2; hand++) {
      if (hand) run.next();
      dealers.add(run.t.view().dealer);
      for (let k = 0; k < 200 && !run.t.view().done; k++) {
        for (const cue of await run.act(
          game === "mah" ? null : { type: "fold" },
        )) {
          assert.equal(cue.key, ids[cue.actor] + "." + cue.name);
          actors.add(cue.actor);
        }
      }
      assert.ok(run.t.view().done);
    }
    assert.equal(dealers.size, 2);
    assert.equal(actors.size, n);
    assert.ok(actors.has(0));
  }
});
test("P4 叫分 / 叫地主 / 抢地主 / 不叫 / 不抢", async () => {
  for (const [mode, bids, names] of [
    ["rob", [0, 1, 1, 0], ["decline", "bid", "rob", "noRob"]],
    ["bid", [1, 2, 3], ["bid1", "bid2", "bid3"]],
  ]) {
    const run = trace({ game: "dd", mode, seed: 18 });
    for (const [i, arg] of bids.entries()) {
      const actor = run.t.view().turn;
      const words = await run.act({ type: "bid", arg });
      assert.deepEqual(
        words.map((c) => c.key),
        [[7, 3, 2][actor] + "." + names[i]],
      );
    }
  }
});
test("table announcement is actorless, private events are silent", async () => {
  const run = trace({ game: "mah", seed: 9 });
  const words = [];
  for (let i = 0; i < 200 && !run.t.view().done; i++)
    words.push(...(await run.act()));
  const last = words.at(-1);
  assert.equal(last.actor, undefined);
  assert.equal(last.key, "0.draw");
  const step = {
    handId: 1,
    revision: 1,
    index: 0,
    kind: "Tsumo",
    actor: 1,
    visibility: "self",
    moves: [],
  };
  assert.deepEqual(compile("mah", 0, [step], null, voiceFor).cues, []);
});
test("sample rotation, language unloading, no overlap and no substitute actor", async () => {
  const buffers = [],
    sounds = [];
  const ctx = {
    currentTime: 0,
    state: "running",
    resume: async () => {},
    close: async () => {},
    decodeAudioData: async (name) => {
      buffers.push(name);
      return { name };
    },
    createGain: () => ({
      gain: { cancelScheduledValues() {}, setTargetAtTime() {} },
      connect() {},
    }),
    createBufferSource: () => ({
      connect() {},
      disconnect() {},
      start(now, offset, duration) {
        sounds.push([this.buffer.name, offset, duration, this]);
      },
      stop() {
        this.onended?.();
      },
    }),
  };
  const audio = mixer({
    persist: false,
    context: () => ctx,
    load: (key) => key,
    packs: {
      fx: { "chip.0": [0, 0.1], "chip.1": [1, 0.2] },
      ja: { "0.pon": [1, 0.1] },
      zh4: { "4.fold": [2, 0.3] },
    },
  });
  audio.prepare("poker");
  await audio.unlock();
  assert.ok(!buffers.includes("ja"));
  const fold = { game: "poker", actor: 1, channel: "voice", name: "fold" };
  assert.ok(audio.cue(fold));
  assert.ok(!audio.cue(fold));
  assert.deepEqual(sounds.at(-1).slice(0, 3), ["zh4", 2, 0.3]);
  sounds.at(-1)[3].stop();
  assert.ok(!audio.cue({ ...fold, actor: 2 }));
  for (const i of [0, 1, 0]) {
    ctx.currentTime += 0.5;
    assert.ok(audio.cue({ channel: "fx", name: "chip" }));
    assert.equal(sounds.at(-1)[1], i);
    sounds.at(-1)[3].stop();
  }
  await audio.prepare("mah");
  assert.ok(!audio.cue(fold));
  assert.ok(
    audio.cue({ game: "mah", actor: 0, name: "pon", channel: "voice" }),
  );
  audio.destroy();
});
test("cold shuffle waits only for effects; timeout and cancellation remain bounded", async () => {
  let now = 0,
    frame;
  const audio = {
    loadingEffects: true,
    stop() {},
    cue(c) {
      heard.push([now, c.name]);
    },
  };
  const heard = [];
  const player = presenter({
    game: "dd",
    audio,
    stage: { sync() {} },
    clock: {
      now: () => now,
      frame(fn) {
        frame = fn;
        return 1;
      },
      cancel() {
        frame = null;
      },
    },
  });
  const start = (handId) =>
    player.play(
      [
        {
          handId,
          revision: 1,
          index: 0,
          visibility: "public",
          kind: "Shuffle",
          moves: [],
        },
      ],
      [],
    );
  const one = start(1);
  now = 40;
  frame();
  assert.equal(heard.length, 0);
  audio.loadingEffects = false;
  now = 55;
  frame();
  assert.deepEqual(heard, [[55, "shuffle"]]);
  now = 800;
  frame();
  assert.equal(await one, "finished");
  audio.loadingEffects = true;
  const two = start(2);
  const stale = frame;
  player.cancel();
  stale();
  assert.equal(await two, "cancelled");
  assert.equal(heard.length, 1);
  const three = start(3);
  now = 960;
  frame();
  assert.deepEqual(heard.at(-1), [960, "shuffle"]);
  now = 1700;
  frame();
  assert.equal(await three, "finished");
  player.destroy();
});
test("material cues follow actual travel, face turn and contact times", () => {
  const point = { x: 1, y: 2, w: 24, h: 32 };
  const move = {
    key: "k",
    from: point,
    to: { ...point, x: 10, visibility: "public", face: "t" },
  };
  for (const [game, kind, type, sample, ratio] of [
    ["mah", "Wall", "tile", "wall", 0],
    ["mah", "Draw", "tile", "draw", 0.86],
    ["mah", "Insert", "tile", "sort", 0.16],
    ["mah", "Discard", "tile", "tile", 0.86],
    ["mah", "Pon", "tile", "collision", 0.86],
    ["mah", "Deposit", "stick", "stick", 0.86],
    ["poker", "Shuffle", "card", "shuffle", 0],
    ["poker", "HoleDeal", "card", "deal", 0.86],
    ["poker", "Flop", "card", "flip", 0.5],
    ["poker", "Burn", "card", "pull", 0.16],
    ["dd", "Sweep", "card", "slide", 0.16],
    ["dd", "Play", "card", "paper", 0.86],
    ["poker", "AllIn", "chip", "chip", 0],
    ["poker", "Blind", "chip", "stack", 0.86],
    ["poker", "Raise", "chip", "bet", 0.86],
    ["poker", "Collect", "chip", "collect", 0.16],
    ["poker", "Award", "chip", "award", 0.16],
  ]) {
    const {
      cues,
      tracks: [track],
    } = compile(
      game,
      0,
      [
        {
          handId: 1,
          revision: 0,
          index: 0,
          visibility: "public",
          actor: 0,
          kind,
          moves: [{ ...move, type }],
        },
      ],
      null,
      voiceFor,
    );
    const contact = cues.filter(
      (c) => c.channel === "fx" && (c.sample ?? c.name) === sample,
    );
    assert.equal(contact.length, 1, sample);
    assert.equal(contact[0].at, track.start + track.duration * ratio, sample);
  }
});
test("all twelve voices and contact variants are embedded and decode to audible, disjoint slices", async () => {
  const { chromium } = require("playwright");
  const html = fs.readFileSync(
    path.resolve(__dirname, "../../dist/index.html"),
  );
  const browser = await chromium.launch({ channel: "chromium" });
  try {
    const page = await browser.newPage({ offline: true });
    for (const pack of ["ja", "zh0", "zh4", "fx"]) {
      const stem = path.resolve(__dirname, "../../src/audio/", pack);
      const data = fs.readFileSync(stem + ".mp3").toString("base64");
      assert.ok(html.includes(data), pack + " absent from the offline file");
      const slices = JSON.parse(fs.readFileSync(stem + ".json", "utf8"));
      if (pack === "fx") {
        for (const key of "wall draw sort tile collision stick shuffle deal flip pull slide paper chip stack bet collect award".split(
          " ",
        )) {
          assert.ok(slices[key + ".0"] && slices[key + ".1"], key);
        }
      }
      let end = 0;
      for (const [start, duration] of Object.values(slices).sort(
        (a, b) => a[0] - b[0],
      )) {
        assert.ok(start + 0.0001 >= end && duration > 0);
        end = start + duration;
      }
      const report = await page.evaluate(
        async ({ data, slices }) => {
          const ctx = new OfflineAudioContext(1, 1, 48000);
          const audio = await ctx.decodeAudioData(
            Uint8Array.fromBase64(data).buffer,
          );
          const samples = audio.getChannelData(0);
          const silent = [];
          for (const [key, [start, duration]] of Object.entries(slices)) {
            const part = samples.subarray(
              Math.round(start * audio.sampleRate),
              Math.round((start + duration) * audio.sampleRate),
            );
            if (!part.some((v) => Math.abs(v) > 0.01)) silent.push(key);
          }
          return { duration: audio.duration, silent };
        },
        { data, slices },
      );
      assert.ok(end <= report.duration + 0.002, pack + " truncated");
      assert.deepEqual(report.silent, []);
      console.log(pack, Object.keys(slices).length, report.duration);
    }
  } finally {
    await browser.close();
  }
});
test("spoken coverage for every active player, including the human", () => {
  const ids = new Set();
  for (const [game, seats, phrases] of [
    ["mah", 4, "chi pon kan riichi ron tsumo draw"],
    ["poker", 8, "fold check call raise allin bet"],
    [
      "dd",
      3,
      "bid rob decline pass bomb rocket noRob bid1 bid2 bid3 single pair triple triple1 triple2 straight pairs plane plane1 plane2 four1 four2",
    ],
  ]) {
    const active = new Set();
    for (let actor = 0; actor < seats; actor++) {
      const { pack, key } = voiceClip({ game, actor, name: "test" });
      const id = key.split(".")[0];
      active.add(id);
      ids.add(pack + "." + id);
      const bank = JSON.parse(
        fs.readFileSync(
          path.resolve(__dirname, "../../src/audio/", pack + ".json"),
          "utf8",
        ),
      );
      const names = phrases.split(" ");
      const missing = names.filter((name) => !bank[id + "." + name]);
      console.log(
        game,
        actor,
        pack,
        id,
        "unvoiced:",
        missing.join(",") || "none",
      );
      assert.deepEqual(missing, [], game + " actor " + actor);
      const required =
        game === "poker"
          ? ["fold", "call", "raise", "bet"]
          : game === "dd"
            ? [
                "bid1",
                "bid2",
                "bid3",
                "pass",
                "rob",
                "rocket",
                "pair",
                "straight",
                "pairs",
                "plane",
              ]
            : [];
      for (const phrase of required)
        assert.ok(bank[id + "." + phrase], pack + "/" + id + "." + phrase);
    }
    assert.equal(active.size, seats);
  }
  assert.equal(ids.size, 12);
});
