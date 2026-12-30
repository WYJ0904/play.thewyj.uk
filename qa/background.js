"use strict";
const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { file, input } = require("./web");
const { a } = require("./common");
const { monitor } = require("./frames");
const { audioMonitor, watch, loadMeter } = require("./performance");

// Playwright launch() forces the tab to stay focused. Use only our own
// temporary Chromium process, with its normal visibility and throttling.
async function isolated(run) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "xianju-background-"));
  const child = spawn(
    chromium.executablePath(),
    [
      ...(process.env.P5_HEADED === "1" ? [] : ["--headless=new"]),
      "--no-first-run",
      "--disable-background-networking",
      "--mute-audio",
      "--remote-debugging-address=127.0.0.1",
      "--remote-debugging-port=0",
      "--user-data-dir=" + tmp,
      "about:blank",
    ],
    { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] },
  );
  const closed = once(child, "close");
  try {
    const endpoint = await new Promise((resolve, reject) => {
      child.once("error", reject);
      const timer = setTimeout(
        () => reject(Error("No local Chromium endpoint")),
        15000,
      );
      let output = "";
      child.stderr.on("data", (data) => {
        output += data;
        const match = output.match(
          /DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[\da-f-]+)\s/i,
        );
        if (match) {
          clearTimeout(timer);
          resolve(match[1]);
          child.stderr.removeAllListeners("data");
        }
      });
    });
    const browser = await chromium.connectOverCDP(endpoint, {
      noDefaults: true,
    });
    try {
      const context = browser.contexts()[0];
      await context.setOffline(true);
      await run(await context.newPage());
    } finally {
      await (await browser.newBrowserCDPSession())
        .send("Browser.close")
        .catch(() => {});
      await browser.close();
    }
  } finally {
    if (child.exitCode == null) child.kill();
    await closed;
    if (
      path.dirname(tmp) === os.tmpdir() &&
      path.basename(tmp).startsWith("xianju-background-")
    )
      fs.rmSync(tmp, { recursive: true, maxRetries: 5 });
  }
}

async function background(p, row) {
  watch(p, row);
  const load = loadMeter();
  await p.setViewportSize(row.viewport);
  await p.addInitScript(monitor);
  await p.addInitScript(audioMonitor);
  const cdp = await p.context().newCDPSession(p);
  await cdp.send("Performance.enable");
  const sample = async () =>
    Object.fromEntries(
      (await cdp.send("Performance.getMetrics")).metrics.map((m) => [
        m.name,
        m.value,
      ]),
    );
  let workersStarted = 0;
  p.on("worker", () => workersStarted++);
  const state = async () => ({
    workersStarted,
    workers: p.workers().length,
    load: load(),
    ...(await p.evaluate(() => ({
      audio: qaAudio(),
      visibility: document.visibilityState,
      history: qaPerf.visibility,
      event: document.querySelector(".arena")?.dataset.events,
    }))),
  });
  await p.goto(file);
  const hit = input(p, false);
  await hit("enter", "mah");
  await hit("start", 4);
  const idle = () => p.locator(".bottom[aria-busy=false]").waitFor();
  await idle();
  await hit("home");
  await hit("enter", "mah");
  await idle();
  await hit("hint");
  await idle();
  await p.waitForFunction(() => qaAudio().active > 0);
  row.foreground = await state();
  a.equal(row.foreground.visibility, "visible");
  a.equal(row.foreground.audio.state, "running");
  a.ok(workersStarted > 0);
  // Real discard schedules the next opponent. A hidden, idle player's
  // turn alone would not detect runaway opponent computation.
  await p.locator("button.hand:enabled[aria-pressed=false]").first().click();
  await hit("discard");
  await idle();
  const before = await sample();
  const cover = await p.context().newPage();
  try {
    await cover.bringToFront();
    await p.waitForTimeout(500);
    if (!(await p.evaluate(() => document.hidden))) {
      row.pending =
        "No visibility transition. Background resource test pending.";
      return;
    }
    const atHide = await state();
    const start = await sample();
    await p.waitForTimeout(15100);
    const end = await sample();
    const atEnd = await state();
    const { history } = atEnd;
    const delta = {};
    for (const k of [
      "Timestamp",
      "TaskDuration",
      "ScriptDuration",
      "LayoutCount",
      "RecalcStyleCount",
    ]) {
      delta[k] = end[k] - start[k];
      a.ok(Number.isFinite(delta[k]));
    }
    row.background = { before, start, end, delta, history, atHide, atEnd };
    a.ok(delta.Timestamp >= 15, "full background observation");
    a.equal(await p.evaluate(() => document.hidden), true);
    a.equal(history.at(-1)?.[1], "hidden");
    a.deepEqual(history, atHide.history);
    a.equal(atHide.audio.state, "suspended");
    a.deepEqual(atEnd.audio, atHide.audio);
    a.equal(atHide.workers, 0);
    a.equal(atEnd.workers, 0);
    a.equal(atEnd.workersStarted, atHide.workersStarted);
    a.equal(atEnd.event, atHide.event);
  } finally {
    await cover.close();
    await p.bringToFront();
  }
  await p.waitForFunction(
    () => !document.hidden && qaAudio().state === "running",
  );
  await p.waitForFunction(
    (t) => qaAudio().seconds > t,
    row.background.atEnd.audio.seconds,
  );
  row.returned = await state();
  a.equal(row.returned.history.at(-1)?.[1], "visible");
}
module.exports = (row) => isolated((p) => background(p, row));
