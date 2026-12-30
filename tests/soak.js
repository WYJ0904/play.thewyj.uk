"use strict";
const { chromium } = require("playwright");
const fs = require("node:fs");
const assert = require("node:assert/strict");
const { file } = require("../qa/web");
const { snapshot } = require("../qa/frames");
const {
  environment,
  loadMeter,
  watch,
  stored,
  audioMonitor,
} = require("../qa/performance");
const ms = Number(process.env.SOAK_MS || 180000);

// Click only enabled controls on the current page. The P4 hint resolves
// asynchronously. Do not request it again before applying its result.
function step({ id, hinted }) {
  const modal = document.querySelector("dialog[open]");
  const scope = modal || document.querySelector("main");
  const pick = (k) => scope.querySelector('[data-cmd="' + k + '"]:enabled');
  const action = (el) => {
    if (!el) throw Error("no legal action after hint");
    const key = el.dataset.cmd;
    el.click();
    return key;
  };
  if (document.querySelector(".save-note")) throw Error("storage warning");
  if (pick("start")) return action(pick("start"));
  if (modal) {
    if (modal.dataset.page !== "result" || !pick("next"))
      throw Error("unexpected modal");
    action(pick("next"));
    return "end";
  }
  if (pick("enter")) return action(document.querySelector(".poster." + id));
  if (!document.querySelector(".table." + id)) throw Error("unexpected table");
  if (!document.querySelector(".bottom[aria-busy=false]")) return;
  if (pick("bid"))
    return action([...scope.querySelectorAll("[data-cmd=bid]:enabled")].at(-1));
  if (pick("tsumo") || pick("call") || pick("respond"))
    return action(pick("tsumo") || pick("call") || pick("respond"));
  if (hinted)
    return action(
      pick("riichi") ||
        pick("discard") ||
        pick("play") ||
        pick("pass") ||
        pick("ankan") ||
        pick("kakan") ||
        pick("abort"),
    );
  if (pick("hint")) return action(pick("hint"));
}

function effectsMonitor() {
  const effects = document.getElementsByClassName("effect");
  window.peakEffects = 0;
  function tick() {
    window.peakEffects = Math.max(window.peakEffects, effects.length);
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}

async function main() {
  const b = await chromium.launch({ channel: "chromium" });
  const viewport = { width: 412, height: 915 };
  fs.mkdirSync("evidence", { recursive: true });
  const report = {
    environment: environment(),
    browser: b.version(),
    viewport,
    method:
      "Offline Chromium portrait touch emulation. Normal motion, 120 ms opponent delay. DOM click loop, rAF effect peak, 15 s GC and 500 ms idle lobby GC.",
    targetMs: ms,
    clicks: 0,
    commands: {},
    rounds: { mah: 0, dd: 0, poker: 0 },
    samples: [],
    idle: [],
    errors: [],
  };
  const { rounds, samples, idle, errors } = report;
  const save = () =>
    fs.writeFileSync("evidence/soak.json", JSON.stringify(report, null, 2));
  try {
    const p = await b.newPage({
      viewport,
      hasTouch: true,
      isMobile: true,
      offline: true,
    });
    const cdp = await p.context().newCDPSession(p);
    watch(p, report);
    await p.addInitScript(audioMonitor);
    await p.addInitScript(effectsMonitor);
    await p.goto(file);
    await p.locator("[data-cmd=settings]").click();
    await p.locator('[data-cmd=speed][data-arg="120"]').click();
    await p.locator("[data-cmd=close]").click();
    assert.equal(await p.locator("body").getAttribute("data-motion"), "normal");
    const start = Date.now(),
      load = loadMeter();
    let next = 0,
      hinted = false,
      lastAction = start;
    const sample = async () => ({
      elapsed: Date.now() - start,
      clicks: report.clicks,
      rounds: { ...rounds },
      ...(await snapshot(cdp, p)),
      load: load(),
      storage: await p.evaluate(() => JSON.stringify(sessionStorage).length),
      indexedDB: await p.evaluate(stored),
      peakEffects: await p.evaluate(() => window.peakEffects),
    });
    while (Date.now() - start < ms) {
      const key = Object.keys(rounds).sort((a, b) => rounds[a] - rounds[b])[0];
      if (Date.now() - start >= next) {
        samples.push(await sample());
        next += 15000;
        report.duration = Date.now() - start;
        save();
      }
      const cmd = await p.evaluate(step, { id: key, hinted });
      if (cmd) {
        lastAction = Date.now();
        hinted = cmd === "hint";
        report.clicks++;
        report.commands[cmd] = (report.commands[cmd] || 0) + 1;
        if (cmd === "end") {
          // Finish the accepted next-hand write before returning home.
          await p.locator(".bottom[aria-busy=false]").waitFor();
          await p.locator(".table [data-cmd=home]").click();
          await p.locator(".lobby").waitFor();
          await p.waitForTimeout(500);
          rounds[key]++;
          const point = { key, ...(await sample()) };
          idle.push(point);
          if (point.page.effects || point.page.moving)
            errors.push("effects remained in lobby after " + key);
          if (point.page.audio.active || point.workers)
            errors.push("audio or worker remained in lobby after " + key);
          assert.equal(
            point.indexedDB.history,
            idle.length,
            "one persisted hand per settlement",
          );
          save();
        }
      }
      assert.ok(
        Date.now() - lastAction < 60000,
        "no progress for one minute on " + key,
      );
      await p.waitForTimeout(38);
    }
    report.duration = Date.now() - start;
    report.final = await sample();
    console.log(report.duration, rounds, errors.slice(0, 2));
    assert.ok(Object.values(rounds).every((n) => n > 0));
    assert.ok(report.final.page.audio.started > 0, "audio exercised");
    assert.ok(report.final.peakEffects > 0);
    assert.deepEqual(errors, []);
  } catch (e) {
    errors.push(e.stack);
    throw e;
  } finally {
    save();
    await b.close();
  }
}
if (require.main === module) main();
