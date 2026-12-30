"use strict";
// Run after node build.js. Only the mixer tests use an artificial backend.
const test = require("node:test");
const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright");
const { mixer } = require("../../src/audio");
const { presenter } = require("../../src/presentation");
const fx = require("../../src/audio/fx.json");

function backend(extra = {}) {
  const started = [],
    decoded = [];
  const ctx = {
    state: "running",
    currentTime: 0,
    resume: async () => {
      ctx.state = "running";
    },
    suspend: async () => {
      ctx.state = "suspended";
    },
    close: async () => {
      ctx.state = "closed";
    },
    decodeAudioData: async (key) => {
      decoded.push(key);
      return { key };
    },
    createGain: () => ({
      gain: { cancelScheduledValues() {}, setTargetAtTime() {} },
      connect() {},
    }),
    createBufferSource: () => ({
      connect() {},
      disconnect() {},
      start(when, offset, duration) {
        Object.assign(this, { when, offset, duration });
        started.push(this);
      },
      // As in Web Audio, onended may fire after a new voice has started.
      stop() {
        this.stopped = true;
      },
    }),
  };
  const bus = mixer({
    persist: false,
    context: () => ctx,
    load: (key) => key,
    packs: { fx, ja: { "0.pon": [0, 0.4] }, ...extra },
  });
  bus.prepare("mah");
  return { bus, ctx, started, decoded };
}

test("normal calls hand off on the audio clock during the current action, without extending it", async () => {
  // Full synthetic slices, the actual fixed seats and real P3 timing. The
  // human passes at the earliest possible moment, before the first Pass ends.
  const { ctx, bus, started } = backend({
    zh0: { "2.pass": [1, 0.28], "3.pair": [2, 0.32] },
    zh4: { "7.pass": [3, 0.46] },
  });
  let now = 0,
    frame;
  const player = presenter({
    game: "dd",
    audio: bus,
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
  const advance = (ms) => {
    now = ms;
    ctx.currentTime = ms / 1000;
    frame?.();
  };
  const play = (actor, revision, ...kinds) =>
    player.play(
      kinds.map((kind, index) => ({
        handId: 1,
        revision,
        index,
        actor,
        kind,
        combo: kind === "Play" ? "pair" : undefined,
        visibility: "public",
        moves: [],
      })),
      [],
    );
  await bus.unlock();
  const a = play(2, 1, "Pass");
  advance(160);
  assert.equal(await a, "finished");
  const b = play(0, 2, "Pass", "Sweep");
  const [, first, second] = started;
  assert.ok(second);
  assert.equal(first.duration, 0.28);
  assert.equal(second.duration, 0.46);
  assert.equal(second.offset, 3);
  assert.equal(second.when, first.when + first.duration);
  assert.ok(second.when < 0.31);
  advance(320);
  advance(570);
  assert.equal(await b, "finished");
  assert.equal(await play(0, 2, "Pass", "Sweep"), "duplicate");
  advance(1050); // Standard 480 ms opponent interval; onended still pending.
  const c = play(1, 3, "Play");
  assert.equal(started.length, 4);
  assert.equal(started[3].when, 1.05);
  first.onended();
  second.onended();
  assert.ok(!bus.cue({ game: "dd", actor: 2, channel: "voice", name: "pass" }));
  advance(1370);
  assert.equal(await c, "finished");
  player.destroy();
  bus.destroy();
});

test("speech never queues beyond a live action, across a cancel, or in fast mode", async () => {
  const { ctx, bus, started } = backend({
    zh0: { "2.pass": [1, 0.29] },
    zh4: { "7.pass": [3, 0.46] },
  });
  await bus.prepare("dd");
  await bus.unlock();
  const pass = { game: "dd", actor: 2, channel: "voice", name: "pass" };
  const reply = { ...pass, actor: 0 };
  assert.ok(bus.cue(pass, "normal"));
  ctx.currentTime = 0.16;
  assert.ok(!bus.cue(reply, "fast", 140));
  assert.ok(!bus.cue(reply, "normal", 100));
  assert.equal(started.length, 2);
  assert.ok(bus.cue(reply, "normal", 140));
  assert.ok(!bus.cue(pass, "normal", 140));
  bus.pause();
  assert.ok(started[1].stopped && started[2].stopped);
  bus.resume();
  assert.ok(bus.cue(pass, "normal"));
  assert.equal(started[3].when, 0.16);
  ctx.currentTime = 0.34;
  assert.ok(bus.cue(reply, "normal", 140));
  bus.set("voice", 0);
  assert.ok(started[3].stopped && started[4].stopped);
  bus.set("voice", 1);
  assert.ok(bus.cue(pass, "normal"));
  assert.equal(started[5].when, 0.34);
  bus.stop();
  assert.ok(started.every((s) => s.stopped));
  bus.destroy();
});

test("normal presentation subtracts time spent drawing and rejects stale calls", async () => {
  for (const cost of [31, 100]) {
    let now = 0,
      frame;
    const windows = [];
    const player = presenter({
      game: "dd",
      stage: { sync() {} },
      clock: {
        now: () => now,
        frame(fn) {
          frame = fn;
          return 1;
        },
        cancel() {},
      },
      onStep() {
        now += cost;
      },
      audio: { cue: (_event, _speed, ms) => windows.push(ms), stop() {} },
    });
    const moved = player.play(
      [
        {
          handId: 1,
          revision: 1,
          index: 0,
          actor: 2,
          kind: "Pass",
          visibility: "public",
          moves: [],
        },
      ],
      [],
    );
    now = 160;
    frame();
    assert.equal(await moved, "finished");
    assert.deepEqual(windows, cost === 31 ? [109] : []);
    player.destroy();
  }
});

test("normal poker can use a brief handoff without changing riichi behavior", async () => {
  const { ctx, bus, started } = backend({
    zh0: { "2.call": [1, 0.48] },
    zh4: { "7.call": [2, 0.52], "4.call": [3, 0.49] },
  });
  await bus.prepare("poker");
  await bus.unlock();
  const call = { game: "poker", actor: 0, channel: "voice", name: "call" };
  assert.ok(bus.cue(call, "normal"));
  ctx.currentTime = 0.44;
  assert.ok(bus.cue({ ...call, actor: 1 }, "normal", 140));
  assert.equal(started[2].when, 0.52);
  bus.stop();
  await bus.prepare("mah");
  await bus.unlock();
  const pon = { game: "mah", actor: 0, channel: "voice", name: "pon" };
  assert.ok(bus.cue(pon, "normal"));
  ctx.currentTime = 0.74;
  assert.ok(!bus.cue(pon, "normal", 140));
  bus.destroy();
});

test("background discards action tails, preserves one music bed and ignores late onended", async () => {
  const { bus, ctx, started } = backend();
  const speech = { channel: "voice", game: "mah", actor: 0, name: "pon" };
  const hit = { channel: "fx", name: "wall" };
  await bus.unlock();
  assert.ok(bus.cue(speech) && bus.cue(hit));
  const [music, oldVoice, oldHit] = started;
  bus.pause();
  assert.equal(ctx.state, "suspended");
  assert.ok(!bus.cue(speech) && !bus.cue(hit));
  assert.ok(oldVoice.stopped && oldHit.stopped);
  assert.ok(music.loop && !music.stopped);
  bus.resume();
  await Promise.resolve();
  assert.equal(started.length, 3);
  assert.ok(bus.cue(speech));
  oldVoice.onended();
  assert.ok(!bus.cue(speech));
  bus.stop();
  assert.ok(started.every((s) => s.stopped));
  bus.destroy();
});

test("a decoded bank still needs a running context before the opening cue", async () => {
  const { bus, ctx } = backend();
  await bus.unlock();
  ctx.state = "suspended";
  assert.equal(bus.loadingEffects, true);
  ctx.state = "running";
  assert.equal(bus.loadingEffects, false);
  bus.destroy();
});

test("slow optional warmup shares one decode; a failed decode falls back without reviving a cancelled table", async (t) => {
  const old = globalThis.OfflineAudioContext;
  t.after(() => {
    if (old === undefined) delete globalThis.OfflineAudioContext;
    else globalThis.OfflineAudioContext = old;
  });
  const requests = [];
  globalThis.OfflineAudioContext = class {
    decodeAudioData(key) {
      assert.equal(key, "fx");
      const job = Promise.withResolvers();
      requests.push(job);
      return job.promise;
    }
  };
  const { bus, started, decoded } = backend();
  bus.set("fx", 0);
  bus.primeEffects();
  await Promise.resolve();
  assert.equal(requests.length, 0);
  bus.set("fx", 1);
  bus.primeEffects();
  bus.primeEffects();
  const ready = bus.unlock();
  await Promise.resolve();
  assert.equal(requests.length, 1);
  assert.ok(bus.loadingEffects);
  assert.ok(!decoded.includes("fx"));
  requests[0].reject(Error("offline decoder unavailable"));
  assert.ok(await ready);
  assert.equal(decoded.filter((k) => k === "fx").length, 1);
  assert.ok(bus.cue({ channel: "fx", name: "shuffle" }));
  bus.destroy();
  assert.ok(started.every((s) => s.stopped));
  const next = backend();
  next.bus.primeEffects();
  const late = next.bus.unlock();
  await Promise.resolve();
  next.bus.stop();
  requests[1].resolve({ key: "fx" });
  assert.equal(await late, false);
  assert.deepEqual(next.started, []);
  next.bus.destroy();
});

test("Escape from setup must stop its music just like the close button", async () => {
  const browser = await chromium.launch({ channel: "chromium" });
  try {
    const page = await browser.newPage({ offline: true });
    await page.addInitScript(function () {
      const start = AudioBufferSourceNode.prototype.start;
      const decode = BaseAudioContext.prototype.decodeAudioData;
      const buffers = new WeakMap();
      const log = (window.trace = { decodes: [], starts: [], ended: 0 });
      BaseAudioContext.prototype.decodeAudioData = function (data, ...args) {
        const info = { bytes: data.byteLength, at: performance.now() };
        log.decodes.push(info);
        const p = decode.call(this, data, ...args);
        p.then((b) => {
          buffers.set(b, info);
          info.ready = performance.now();
        });
        return p;
      };
      AudioBufferSourceNode.prototype.start = function (...args) {
        log.starts.push({
          loop: this.loop,
          offset: args[1],
          bytes: buffers.get(this.buffer)?.bytes,
          at: performance.now(),
        });
        if (this.loop) this.addEventListener("ended", () => log.ended++);
        return start.apply(this, args);
      };
      document.addEventListener(
        "click",
        () => {
          log.click ??= performance.now();
        },
        true,
      );
    });
    await page.goto(pathToFileURL("dist/index.html").href);
    const click = (key) => page.locator(key).first().click();
    const dd = '[data-cmd="enter"][data-arg="dd"]';
    await click(dd);
    await page.waitForFunction(() => trace.starts.some((s) => s.loop));
    await page.keyboard.press("Escape");
    await page.locator("dialog").waitFor({ state: "hidden" });
    await page.waitForFunction(() => trace.ended === 1, null, {
      timeout: 2000,
    });
    // New document and mixer. Open immediately without waiting for any audio.
    await page.reload();
    await click(dd);
    await click('dialog[open] [data-cmd=start][data-arg="0"]');
    await page.waitForFunction(() => trace.starts.some((s) => !s.loop));
    const log = await page.evaluate(() => trace);
    console.log(log);
    const bytes = require("node:fs").statSync("src/audio/fx.mp3").size;
    const jobs = log.decodes.filter((r) => r.bytes === bytes);
    assert.equal(jobs.length, 1);
    assert.ok(jobs[0].at < log.click);
    assert.ok(log.starts.every((s) => s.at >= log.click));
    const first = log.starts.find((s) => !s.loop);
    assert.equal(first.bytes, bytes);
    assert.equal(first.offset, fx["shuffle.0"][0]);
  } finally {
    await browser.close();
  }
});
