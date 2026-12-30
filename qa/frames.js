"use strict";
const { chromium } = require("playwright");
const { file, input, games } = require("./web");
const { a } = require("./common");
const { describe } = require("./stats");
const {
  environment,
  loadMeter,
  summary,
  session,
  audioMonitor,
  stored,
} = require("./performance");
const fs = require("node:fs");

function monitor() {
  const perf = (window.qaPerf = {
    frames: [],
    long: [],
    active: false,
    effects: 0,
    motion: 0,
    input: [],
    visibility: [],
    dpr: devicePixelRatio,
  });
  function startup() {
    if (document.querySelector(".lobby .poster"))
      perf.lobby = performance.now();
    else requestAnimationFrame(startup);
  }
  requestAnimationFrame(startup);
  new PerformanceObserver((list) => {
    for (const e of list.getEntries())
      perf.long.push([e.startTime, e.duration]);
  }).observe({ type: "longtask" });
  document.addEventListener("visibilitychange", () =>
    perf.visibility.push([performance.now(), document.visibilityState]),
  );
  document.addEventListener(
    "click",
    (e) => {
      if (!e.target.closest("[data-cmd=start]")) return;
      perf.active = true;
      perf.start = performance.now();
      function frame(now) {
        if (now >= perf.start) perf.frames.push(now);
        perf.effects = Math.max(
          perf.effects,
          document.getElementsByClassName("effect").length,
        );
        if (!perf.motion && document.querySelector("[data-motion=p3]"))
          perf.motion = 1;
        if (document.querySelector(".bottom[aria-busy=false]")) {
          perf.end = performance.now();
          perf.active = false;
        } else requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
    },
    true,
  );
  document.addEventListener(
    "pointerdown",
    (e) => {
      const b = e.target.closest("button.hand, .bottom [data-cmd=call]");
      if (!b) return;
      const start = performance.now(),
        id = b.dataset.arg;
      function check() {
        // Calling locks or replaces the action bar. Card selection must show
        // the exact pressed card, regardless of hidden setup controls.
        if (
          b.dataset.cmd === "call"
            ? b.disabled || !b.isConnected
            : document.querySelector(
                'button.hand[data-arg="' + id + '"][aria-pressed=true]',
              )
        )
          perf.input.push(performance.now() - start);
        else if (performance.now() - start < 1500) requestAnimationFrame(check);
      }
      requestAnimationFrame(check);
    },
    true,
  );
}

async function snapshot(cdp, p) {
  await cdp.send("HeapProfiler.collectGarbage");
  return {
    heap: await cdp.send("Runtime.getHeapUsage"),
    dom: await cdp.send("Memory.getDOMCounters"),
    workers: p.workers().length,
    page: await p.evaluate(() => ({
      effects: document.querySelectorAll(".arena .effect").length,
      moving: document.querySelectorAll("[data-motion=p3]").length,
      animations: document
        .getAnimations()
        .filter((x) => x.playState === "running").length,
      nodes: document.getElementsByTagName("*").length,
      hidden: document.hidden,
      audio: window.qaAudio?.(),
    })),
  };
}

async function trial(p, row) {
  const { game, speed, touch } = row;
  const tap = input(p, touch);
  const cdp = await p.context().newCDPSession(p);
  await p.addInitScript(monitor);
  await p.addInitScript(audioMonitor);
  await p.goto(file);
  await p.waitForFunction(() => qaPerf.lobby > 0);
  const cold = await p.evaluate(() => qaPerf.lobby);
  await p.reload();
  await p.waitForFunction(() => qaPerf.lobby > 0);
  a.deepEqual(await p.evaluate(stored), { active: 0, history: 0, results: 0 });
  if (speed !== "normal") {
    await tap("settings");
    await tap("motion", speed);
    await tap("close");
  }
  a.equal(await p.locator("body").getAttribute("data-motion"), speed);
  await tap("enter", game);
  await tap("start", games[game]);
  await p.waitForFunction(() => qaPerf.end > qaPerf.start);
  if (game === "dd") {
    await tap("bid", 3);
    await p.locator(".bottom[aria-busy=false]").waitFor();
    a.equal(await p.locator("button.hand").count(), 20);
  }
  if (game === "poker") await tap("call");
  else {
    const card = p.locator("button.hand:enabled").first();
    const button = game === "dd" ? card.locator(".card b") : card;
    await (touch ? button.tap() : button.click());
  }
  await p.waitForFunction(() => qaPerf.input.length === 1);
  await p.locator(".bottom[aria-busy=false]").waitFor();
  const data = await p.evaluate(() => window.qaPerf);
  data.cold = cold;
  if (speed !== "off") {
    a.ok(data.frames.length > 2);
    a.ok(data.motion > 0);
  } else a.equal(data.motion, 0);
  data.long = data.long.filter(([t, d]) => t < data.end && t + d > data.start);
  a.equal((await p.evaluate(stored)).active, 1);
  await tap("home");
  await p.locator(".lobby").waitFor();
  await p.waitForTimeout(600);
  data.idle = await snapshot(cdp, p);
  a.equal(data.idle.page.effects, 0);
  a.equal(data.idle.page.moving, 0);
  a.equal(data.idle.workers, 0);
  a.equal(data.idle.page.audio.active, 0);
  a.equal(await p.locator(".save-note").count(), 0);
  return data;
}

function metrics(row) {
  const samples = row.samples;
  a.equal(samples.length, 30);
  const gaps = samples.flatMap((s) =>
    s.frames.slice(1).map((x, i) => x - s.frames[i]),
  );
  row.frameMs = gaps.length ? describe(gaps) : null;
  const perDeal = samples
    .filter((s) => s.frames.length >= 2)
    .map((s) => (s.frames.at(-1) - s.frames[0]) / (s.frames.length - 1));
  row.meanGapPerDealMs = perDeal.length ? summary(perDeal) : null;
  row.coldMs = summary(samples.map((s) => s.cold));
  row.warmMs = summary(samples.map((s) => s.lobby));
  row.dealMs = summary(samples.map((s) => s.end - s.start));
  const long = samples.flatMap((s) => s.long.map(([, d]) => d));
  row.longCount = long.length;
  row.longTotalMs = long.reduce((x, y) => x + y, 0);
  row.longMs = long.length ? summary(long) : null;
  row.inputMs = summary(samples.flatMap((s) => s.input));
  a.equal(row.inputMs.n, 30);
}

async function main() {
  fs.mkdirSync("evidence", { recursive: true });
  const headless = process.env.P5_HEADED !== "1";
  const browser = await chromium.launch({ channel: "chromium", headless });
  const report = {
    browser: browser.version(),
    headless,
    environment: environment(),
    cases: [],
    method:
      "Offline file. Each trial uses a new context; cold and reload measure navigation to first lobby rAF, not OS cold start. Click to first unlocked rAF. Pointerdown to selected card or poker call button disabled/replaced. No GC in timed windows. Off can finish before a frame gap. Frame quantiles pool all gaps. Mean gap CI resamples deals with gaps, never individual frames.",
  };
  async function run(label, fields, task) {
    const row = { label, ...fields, errors: [] };
    report.cases.push(row);
    try {
      await task(row);
      a.deepEqual(row.errors, []);
      row.status = row.pending ? "PENDING" : "PASS";
    } catch (e) {
      row.status = "FAIL";
      row.error = e.stack;
      process.exitCode = 1;
      console.error(label, e.message);
    } finally {
      fs.writeFileSync("evidence/frames.json", JSON.stringify(report, null, 2));
      console.log(label, row.status);
    }
  }
  try {
    for (const touch of [true, false]) {
      const viewport = touch
        ? { width: 892, height: 412 }
        : { width: 1440, height: 900 };
      for (const speed of ["normal", "fast", "off"])
        for (const game of Object.keys(games)) {
          const label =
            touch && speed === "normal"
              ? game
              : [game, touch ? "touch" : "desktop", speed].join("-");
          await run(
            label,
            { game, viewport, touch, speed, samples: [] },
            async (row) => {
              const load = loadMeter();
              for (let i = -1; i < 30; i++) {
                await session(browser, row, async (p) => {
                  try {
                    const data = await trial(p, row);
                    data.load = load();
                    if (i >= 0) row.samples.push(data);
                    else row.warmup = data;
                  } catch (e) {
                    row.failed = {
                      i,
                      perf: await p
                        .evaluate(() => window.qaPerf)
                        .catch(() => null),
                    };
                    await p
                      .screenshot({
                        path: "evidence/frames-" + label + "-error.png",
                      })
                      .catch(() => {});
                    throw e;
                  }
                });
                fs.writeFileSync(
                  "evidence/frames-" + label + ".json",
                  JSON.stringify(row),
                );
              }
              metrics(row);
            },
          );
        }
    }
    await require("./worker-timing").measure(browser, run);
  } finally {
    await browser.close();
  }
  await run(
    "background",
    { game: "mah", viewport: { width: 892, height: 412 }, touch: false },
    require("./background"),
  );
  a.equal(report.cases.length, 28);
}
module.exports = { monitor, snapshot, trial };
if (require.main === module) main();
