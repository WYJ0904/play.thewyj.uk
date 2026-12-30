"use strict";
// Real offline viewport captures, with fresh browser state, touch and a 2x CSS pixel ratio.
const fs = require("node:fs");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { pathToFileURL } = require("node:url");
const { resolve } = require("node:path");
const { htmlHash } = require("./capture");
const { observe } = require("../../qa/observe");

(async () => {
  const dir = "evidence/recordings/landscape-" + Date.now();
  fs.mkdirSync(dir, { recursive: true });
  console.log(dir);
  const browser = await chromium.launch({ channel: "chromium" });
  const viewport = { width: 892, height: 412 };
  const report = {
    url: "dist/index.html",
    hash: htmlHash(),
    chromium: browser.version(),
    viewport,
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    offline: true,
    cases: [],
  };
  const url = pathToFileURL(resolve(report.url)).href;
  try {
    for (const [id, mode] of [
      ["dd", 0],
      ["mah", 4],
      ["poker", 6],
    ]) {
      const p = await browser.newPage({
        viewport,
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
        offline: true,
      });
      const row = { id, mode, errors: [], warnings: [], screens: [] };
      report.cases.push(row);
      p.setDefaultTimeout(15000);
      p.on("pageerror", (e) => row.errors.push(e.stack));
      p.on("console", (m) => {
        if (m.type() === "error") row.errors.push(m.text());
        if (m.type() === "warning") row.warnings.push(m.text());
      });
      p.on("request", (r) => {
        if (/^https?:/.test(r.url())) row.errors.push(r.url());
      });
      const tap = (cmd, arg) =>
        p
          .locator(
            '[data-cmd="' +
              cmd +
              '"]' +
              (arg == null ? "" : '[data-arg="' + arg + '"]') +
              ":visible",
          )
          .first()
          .tap();
      const ready = () =>
        p.locator(".bottom[aria-busy=false] button:enabled").first().waitFor();
      const snap = async (name) => {
        await p.waitForTimeout(220);
        const file = id + "-" + name + ".png";
        await p.screenshot({ path: dir + "/" + file });
        row.screens.push(file);
      };
      try {
        await p.addInitScript(observe);
        await p.goto(url);
        assert.equal(p.url().split("#")[0], url);
        row.title = await p.title();
        assert.match(row.title, /闲局/);
        await p.locator(".lobby").waitFor();
        if (id === "dd") await snap("lobby");
        await tap("enter", id);
        await p.locator("dialog[open] [data-cmd=start]").first().waitFor();
        await snap("setup");
        await tap("start", mode);
        await ready();
        assert.equal(await p.locator(".table." + id).count(), 1);
        await snap("table");
        if (id === "dd") {
          await tap("bid", 3);
          await p.locator(".bottom[aria-busy=false] [data-cmd=hint]").waitFor();
          const corners = p.locator("button.hand .card b");
          assert.equal(await corners.count(), 20);
          await snap("twenty");
          for (const n of [0, 9, 19]) await corners.nth(n).tap();
          assert.equal(
            await p.locator("button.hand[aria-pressed=true]").count(),
            3,
          );
          await snap("raised");
          for (const n of [0, 9, 19]) await corners.nth(n).tap();
          assert.equal(
            await p.locator("button.hand[aria-pressed=true]").count(),
            0,
          );
          await snap("cancelled");
        } else if (id === "mah") {
          assert.equal(await p.locator("button.hand").count(), 14);
          await tap("hint");
          await p.locator(".bottom[aria-busy=false]").waitFor();
          if (await p.locator("[data-cmd=discard]:enabled").count()) {
            await snap("selected");
            await tap("discard");
            await ready();
            await snap("river");
            await tap("rivers");
            await p.locator("dialog[data-page=rivers][open]").waitFor();
            await snap("zoom");
          }
        } else {
          assert.equal(
            await p.locator(".piece.hand[data-seat='0']").count(),
            2,
          );
          assert.equal(await p.locator(".arena .pname").count(), 6);
        }
        const stats = await p.evaluate(() => window.motionStats);
        row.events = stats.events;
        row.hiddenViolations = stats.hiddenViolations;
        row.humans = stats.humans;
        assert.ok(row.events.deal);
        assert.equal(row.hiddenViolations, 0);
        assert.equal(row.humans, 0);
        assert.deepEqual(row.errors, []);
        assert.equal(htmlHash(), report.hash);
        row.status = "PASS";
      } catch (e) {
        row.status = "FAIL";
        row.errors.push(e.stack);
        process.exitCode = 1;
        await snap("failure").catch(() => {});
      } finally {
        await p.close();
        console.log(row);
        fs.writeFileSync(
          dir + "/landscape.json",
          JSON.stringify(report, null, 2),
        );
      }
    }
  } finally {
    await browser.close();
  }
})();
