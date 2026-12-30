"use strict";
// Run after node build.js. Only the mixer tests use an artificial backend.
const test = require("node:test");
const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright");
const { mixer } = require("../../src/audio");
const fx = require("../../src/audio/fx.json");

function backend() {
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
      start() {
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
    packs: { fx, ja: { "0.pon": [0, 0.4] } },
  });
  bus.prepare("mah");
  return { bus, ctx, started, decoded };
}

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
