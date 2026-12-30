"use strict";
// Run after node build.js. The two fresh contexts use only the built app.
const test = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { pathToFileURL } = require("node:url");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const server = require("../../serve");
const clips = require("../../src/audio/clips.json");
const { plan, profiles } = require("../../src/presentation/plan");
const read = (file) => fs.readFileSync(path.resolve(__dirname, "../..", file));

test("embedded bytes, licenses, cue coverage and cache integrity", () => {
  const html = read("dist/index.html");
  for (const name of ["clips", "lounge"]) {
    assert.ok(
      html.includes(read("src/audio/" + name + ".mp3").toString("base64")),
    );
  }
  const license = read("docs/MAJIANG-LICENSE.txt");
  assert.deepEqual(read("dist/LICENSE-majiang.txt"), license);
  assert.ok(html.includes(license));
  const sw = read("dist/sw.js").toString();
  const assets = JSON.parse(sw.match(/const assets = (\{.+\});/)[1]);
  for (const url of [
    "/",
    "/icon-192.png",
    "/icon-512.png",
    "/manifest.webmanifest",
    "/LICENSE-majiang.txt",
  ]) {
    const bytes = url === "/" ? html : read("dist" + url);
    assert.equal(
      assets[url],
      "sha256-" + createHash("sha256").update(bytes).digest("base64"),
    );
  }
  assert.ok(clips.collect[0] > clips.champion[0] + clips.champion[1]);
  const missing = [];
  for (const [game, actions] of Object.entries(profiles)) {
    const events = Object.keys(actions).map((kind, index) => ({
      kind,
      index,
      handId: 1,
      revision: 0,
      visibility: "public",
      moves: [],
    }));
    const { cues } = plan(game, 0, events);
    for (const { name } of cues)
      if (!Object.hasOwn(clips, name)) missing.push(game + "/" + name);
  }
  assert.deepEqual(missing.sort(), ["mah/draw"]);
  console.log("Missing voice clips", missing);
});

// Observe the three actual gain outputs in parallel, without substituting
// assets, audio destinations, clocks, decisions or game state.
function observeAudio() {
  const connect = AudioNode.prototype.connect;
  const levels = (window.audioPeaks = []);
  AudioNode.prototype.connect = function (dest, ...args) {
    const result = connect.call(this, dest, ...args);
    if (this instanceof GainNode && dest === this.context.destination) {
      const index = levels.push(0) - 1;
      const analyser = this.context.createAnalyser();
      connect.call(this, analyser);
      const data = new Float32Array(analyser.fftSize);
      const handle = setInterval(() => {
        analyser.getFloatTimeDomainData(data);
        for (const n of data)
          levels[index] = Math.max(levels[index], Math.abs(n));
        if (levels[index] > 0.01 || this.context.state === "closed")
          clearInterval(handle);
      }, 16);
    }
    return result;
  };
}

async function exercise(browser, origin, viewport) {
  const hosted = !!origin;
  const context = await browser.newContext({
    offline: !hosted,
    hasTouch: true,
    viewport,
  });
  const p = await context.newPage();
  const errors = [];
  const tap = (cmd, arg) =>
    p
      .locator(
        '[data-cmd="' +
          cmd +
          '"]' +
          (arg == null ? "" : '[data-arg="' + arg + '"]'),
      )
      .first()
      .tap();
  const volume = (key) =>
    p.locator('dialog[open] input[data-volume="' + key + '"]');
  p.setDefaultTimeout(15000);
  p.on("pageerror", (e) => errors.push(e.stack));
  p.on("console", (m) => {
    if (["warning", "error"].includes(m.type())) errors.push(m.text());
  });
  p.on("request", (r) => {
    if (/^https?:/.test(r.url()) && new URL(r.url()).origin !== origin)
      errors.push(r.url());
  });
  try {
    await p.addInitScript(observeAudio);
    const url =
      origin ||
      pathToFileURL(path.resolve(__dirname, "../../dist/index.html")).href;
    await p.goto(url);
    assert.equal(await p.title(), "Round 闲局");
    await p.locator(".poster.dd").waitFor();
    const logo =
      "data:image/svg+xml;base64," +
      read("assets/branding/round-logo.svg").toString("base64");
    assert.equal(await p.locator("link[rel=icon]").getAttribute("href"), logo);
    const checkBrand = async (selector) => {
      const mark = p.locator(selector);
      assert.equal(await mark.textContent(), "Round 闲局");
      const background = await mark.evaluate(
        (el) => getComputedStyle(el, "::before").backgroundImage,
      );
      assert.equal(background, 'url("' + logo + '")');
    };
    await checkBrand(".brand");
    if (hosted) {
      await p.waitForFunction(() => navigator.serviceWorker.controller);
      await context.setOffline(true);
      assert.ok((await p.reload()).fromServiceWorker());
    }
    const preferences = { effects: "61", voice: "72", music: "37" };
    await tap("settings");
    for (const [key, n] of Object.entries(preferences))
      await volume(key).fill(n);
    await tap("close");
    await tap("enter", "dd");
    await tap("start", 0);
    await tap("bid", 3);
    await checkBrand(".table-brand");
    await p.locator(".bottom[aria-busy=false] [data-cmd=hint]").waitFor();
    assert.equal(await p.locator("button.hand").count(), 20);
    const peaks = await p.evaluate(() => window.audioPeaks);
    console.log({ hosted, viewport, peaks });
    assert.equal(peaks.length, 3);
    assert.ok(
      peaks.every((n) => n > 0.001),
      "all three mixer buses must carry audio",
    );
    await tap("hint");
    await p.locator(".bottom [data-cmd=play]:enabled").waitFor();
    assert.ok(p.workers().some((worker) => worker.url().startsWith("blob:")));
    assert.equal(
      await p.evaluate(() => localStorage.getItem("xianju.audio.1")),
      null,
    );
    const response = await p.reload();
    if (hosted) assert.ok(response.fromServiceWorker());
    await p.locator(".bottom[aria-busy=false] [data-cmd=hint]").waitFor();
    assert.equal(await p.locator("button.hand").count(), 20);
    await tap("settings");
    for (const [key, n] of Object.entries(preferences))
      assert.equal(await volume(key).inputValue(), n);
    assert.deepEqual(errors, []);
  } catch (error) {
    console.log({ errors, text: await p.locator("body").innerText() });
    throw error;
  } finally {
    await context.close();
  }
}

// Simulate an interrupted update: a new worker is available but the page it
// downloads is truncated. The existing version must remain usable offline.
async function interruptedUpdate(browser) {
  const html = read("dist/index.html");
  const sw = read("dist/sw.js").toString();
  let broken = false,
    truncated = 0;
  const fixture = require("node:http").createServer((req, res) => {
    if (req.url === "/sw.js") {
      res.writeHead(200, {
        "Content-Type": "application/javascript",
        "Cache-Control": "no-store",
      });
      res.end(
        broken ? sw.replace(/xianju-[a-f0-9]{16}/, "xianju-interrupted") : sw,
      );
    } else if (req.url === "/") {
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
      });
      if (broken) truncated++;
      res.end(broken ? html.subarray(0, 100) : html);
    } else server.emit("request", req, res);
  });
  await new Promise((resolve) => fixture.listen(0, "127.0.0.1", resolve));
  const context = await browser.newContext();
  try {
    const p = await context.newPage();
    p.setDefaultTimeout(15000);
    await p.goto("http://127.0.0.1:" + fixture.address().port + "/");
    await p.waitForFunction(() => navigator.serviceWorker.controller);
    broken = true;
    const state = await p.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready;
      const old = reg.active;
      const next = new Promise((resolve, reject) => {
        const timer = setTimeout(
          () => reject(Error("No update result")),
          10000,
        );
        reg.onupdatefound = () => {
          const worker = reg.installing;
          worker.onstatechange = () => {
            if (["installed", "redundant"].includes(worker.state)) {
              clearTimeout(timer);
              resolve(worker.state);
            }
          };
        };
      });
      await reg.update();
      return [await next, reg.active === old, old.state];
    });
    assert.ok(truncated > 0);
    assert.deepEqual(state, ["redundant", true, "activated"]);
    await context.setOffline(true);
    const response = await p.reload();
    assert.ok(response.fromServiceWorker());
    assert.deepEqual(await response.body(), html);
    await p.locator(".poster.dd").waitFor();
  } finally {
    await context.close();
    fixture.close();
  }
}

test("offline UI, real audio, worker, settings and hand recovery", async (t) => {
  const browser = await chromium.launch({ channel: "chromium" });
  try {
    await t.test("file", () =>
      exercise(browser, "", { width: 892, height: 412 }),
    );
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const origin = "http://127.0.0.1:" + server.address().port;
    await t.test("PWA", () =>
      exercise(browser, origin, { width: 1440, height: 900 }),
    );
    await t.test(
      "reject truncated update and preserve the previous cache",
      () => interruptedUpdate(browser),
    );
  } finally {
    server.close();
    await browser.close();
  }
});
