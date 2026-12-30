"use strict";
const { chromium } = require("playwright");
const { pathToFileURL } = require("node:url");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const { fixture } = require("../../demo/p3/fixtures");
const dir = "evidence/p3";
async function test(browser) {
  const page = await browser.newPage({
    offline: true,
    viewport: { width: 1280, height: 820 },
    hasTouch: true,
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (/^https?:/.test(r.url())) errors.push(r.url());
  });
  page.setDefaultTimeout(8000);
  await page.addInitScript(() => {
    const start = AudioBufferSourceNode.prototype.start;
    window.sounds = 0;
    window.violations = 0;
    AudioBufferSourceNode.prototype.start = function (...a) {
      window.sounds++;
      return start.apply(this, a);
    };
    const forbidden =
      ".arm,.avatar,.person,.hand,.finger,.sleeve,img,canvas,video";
    new MutationObserver((records) => {
      for (const record of records)
        for (const el of record.addedNodes) {
          if (
            el.nodeType === 1 &&
            (el.matches(forbidden) || el.querySelector(forbidden))
          )
            window.violations++;
        }
    }).observe(document, { subtree: true, childList: true });
  });
  const url = pathToFileURL(path.resolve("dist/p3/index.html")).href;
  await page.goto(url);
  const tap = (selector) => page.locator(selector).tap();
  const table = (k) => tap("nav [value=" + k + "]");
  const running = () => page.waitForSelector('#play[aria-label="暂停"]');
  const count = () => page.locator(".p3-piece").count();
  const read = () => page.locator("#pieces").evaluate((n) => n.innerHTML);
  const sounds = () => page.evaluate(() => window.sounds);
  const layouts = [];
  for (const [width, height] of [
    [1280, 820],
    [667, 375],
    [740, 360],
    [844, 390],
    [892, 412],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    for (const game of ["mah", "poker", "dd"]) {
      await table(game);
      await page.waitForFunction(
        () =>
          Math.abs(
            document.querySelector("#stage").getBoundingClientRect().width -
              document.querySelector("#frame").clientWidth,
          ) < 1,
      );
      const result = await page.evaluate(() => {
        const frame = document.querySelector("#frame").getBoundingClientRect();
        const clipped = [...document.querySelectorAll(".p3-piece")].filter(
          (el) => {
            const b = el.getBoundingClientRect();
            return (
              b.left < frame.left - 1 ||
              b.right > frame.right + 1 ||
              b.top < frame.top - 1 ||
              b.bottom > frame.bottom + 1
            );
          },
        );
        return [
          document.documentElement.scrollWidth > innerWidth + 1,
          document.querySelector("#bar").getBoundingClientRect().bottom >
            innerHeight + 1,
          clipped.length,
        ];
      });
      layouts.push({ game, width, height, result });
      assert.deepEqual(
        result,
        [false, false, 0],
        JSON.stringify(layouts.at(-1)),
      );
      if (width === 1280 || width === 740)
        await page.screenshot({
          path: dir + "/" + game + "-" + width + ".png",
        });
    }
  }
  await page.setViewportSize({ width: 892, height: 412 });
  await table("poker");
  await tap("#play");
  await running();
  await page.waitForFunction(
    () => document.querySelector("#chapter select").selectedIndex === 2,
  );
  assert.equal(
    await page
      .locator("#pieces")
      .evaluate((el) => el.textContent.includes("Q")),
    false,
  );
  await tap("#play");
  const frozen = await read(),
    before = await sounds();
  assert.ok(before > 0);
  await page.setViewportSize({ width: 412, height: 892 });
  await page.waitForTimeout(240);
  assert.equal(await read(), frozen);
  assert.equal(await sounds(), before);
  await tap("#play");
  await running();
  await page.waitForTimeout(200);
  assert.notEqual(await read(), frozen);
  await table("mah");
  assert.equal(await count(), 136);
  const current = await read();
  await page.waitForTimeout(400);
  assert.equal(await read(), current);
  await tap("#mixer");
  for (const key of ["music", "voice", "fx"]) {
    await page.locator("[data-key=" + key + "]").fill("0");
    assert.equal(
      await page.locator("[data-key=" + key + "] + output").textContent(),
      "0%",
    );
  }
  await tap("#mixer");
  await table("dd");
  await tap("#play");
  await running();
  await page.reload();
  assert.equal(await count(), fixture("dd").final.length);
  assert.equal(await sounds(), 0);
  assert.deepEqual(
    await page
      .locator("#sound input")
      .evaluateAll((ns) => ns.map((n) => n.value)),
    ["0", "0", "0"],
  );
  await page.setViewportSize({ width: 844, height: 390 });
  await table("mah");
  await tap("#speed [value=fast]");
  await tap("#play");
  await running();
  await page.waitForFunction(
    () => document.querySelector("#chapter select").selectedIndex >= 1,
  );
  await tap("#speed [value=off]");
  await page.waitForSelector('#play[aria-label="播放"]');
  assert.equal(await count(), fixture("mah").final.length);
  const end = await read();
  await tap("#play");
  await tap("#play");
  assert.equal(await read(), end);
  await table("poker");
  await tap("#speed [value=normal]");
  await page.locator("#chapter select").selectOption("10");
  await running();
  await page.waitForFunction(() =>
    document.querySelector("#pieces").textContent.includes("Q"),
  );
  assert.ok(!(await page.locator("#pieces").textContent()).includes("♣"));
  await page.waitForFunction(() =>
    document.querySelector("#pieces").textContent.includes("♣"),
  );
  await table("dd");
  assert.equal(await page.evaluate(() => window.violations), 0);
  assert.equal(await page.evaluate(() => document.getAnimations().length), 0);
  assert.deepEqual(errors, []);
  console.log(
    JSON.stringify({
      chromium: browser.version(),
      offline: true,
      layouts,
      errors,
      interruptions: "pause/rotate/resume/switch/reload/speed/off/restart",
      audioStartsBeforePause: before,
    }),
  );
}
(async () => {
  fs.mkdirSync(dir, { recursive: true });
  const browser = await chromium.launch({ channel: "chromium" });
  try {
    await test(browser);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
