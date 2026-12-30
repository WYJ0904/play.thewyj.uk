const { chromium } = require("playwright"),
  a = require("node:assert/strict"),
  fs = require("fs");
const url = require("node:url").pathToFileURL(
  require("path").resolve("dist/index.html"),
).href;
(async () => {
  const browser = await chromium.launch({ channel: "chromium" });
  fs.mkdirSync("evidence/tables", { recursive: true });
  const report = [];
  try {
    for (const [width, height] of [
      [412, 892],
      [892, 412],
    ]) {
      const page = await browser.newPage({
        viewport: { width, height },
        isMobile: true,
        hasTouch: true,
        offline: true,
      });
      page.setDefaultTimeout(7000);
      const errors = [];
      page.on("pageerror", (e) => errors.push(String(e)));
      const button = (cmd, arg) =>
        page
          .locator(
            '[data-cmd="' +
              cmd +
              '"]' +
              (arg == null ? "" : '[data-arg="' + arg + '"]'),
          )
          .first();
      const tap = (...args) => button(...args).tap();
      const idle = () => page.locator(".bottom[aria-busy=false]").waitFor();
      await page.goto(url);
      await tap("enter", "mah");
      await tap("start", 4);
      await page.locator(".bottom[aria-busy=true]").waitFor();
      await tap("home");
      await tap("enter", "mah");
      await idle();
      const initial = await page
        .locator("button.hand")
        .evaluateAll((bs) => bs.map((b) => b.dataset.arg));
      a.equal(initial.length, 14);
      await page.waitForTimeout(2450);
      a.deepEqual(
        await page
          .locator("button.hand")
          .evaluateAll((bs) => bs.map((b) => b.dataset.arg)),
        initial,
      );
      a.equal(await page.locator(".arm").count(), 0);
      // Setup segments now expose their selected values to assistive tech.
      // Audit those separately from every pressed control on the live table.
      const pressed = page.locator("[aria-pressed=true]");
      const assertSetup = async () => {
        a.deepEqual(
          await page
            .locator("dialog:not([open]) [aria-pressed=true]")
            .evaluateAll((els) =>
              els.map((b) => [
                b.dataset.cmd,
                b.dataset.arg,
                b.getClientRects().length,
              ]),
            ),
          [
            ["level", "normal", 0],
            ["style", "balanced", 0],
          ],
        );
      };
      await assertSetup();
      a.equal(await pressed.count(), 2);
      await tap("choose", initial[0]);
      await page.waitForTimeout(250);
      await assertSetup();
      a.equal(await pressed.count(), 3);
      a.equal(await page.locator("[aria-pressed=true]:visible").count(), 1);
      a.equal(
        await page
          .locator("button.hand[aria-pressed=true]")
          .getAttribute("data-arg"),
        initial[0],
      );
      await tap("choose", initial[0]);
      await assertSetup();
      a.equal(await pressed.count(), 2);
      a.equal(await page.locator("[aria-pressed=true]:visible").count(), 0);
      a.equal(await page.locator("button.hand[aria-pressed=true]").count(), 0);
      await tap("choose", initial[1]);
      await button("discard").evaluate((b) => {
        b.click();
        b.click();
      });
      a.equal(await page.locator(".bottom").getAttribute("aria-busy"), "true");
      await tap("settings");
      await tap("motion", "off");
      await tap("close");
      await tap("home");
      await tap("enter", "dd");
      await tap("start", 0);
      await idle();
      await tap("bid", 3);
      await idle();
      a.equal(await page.locator("button.hand").count(), 20);
      const all = page.locator("button.hand .card b");
      for (let j = 0; j < 20; j++) {
        const last = all.nth(j);
        await last.tap();
        a.equal(await page.locator("button.hand.raised").count(), 1);
        await last.tap();
        a.equal(await page.locator("button.hand.raised").count(), 0);
      }
      a.equal(await page.evaluate(() => document.getAnimations().length), 0);
      await page.reload();
      await idle();
      a.equal(await page.locator("button.hand").count(), 20);
      a.equal(await page.locator("button.hand.raised").count(), 0);
      a.deepEqual(errors, []);
      report.push({
        width,
        height,
        errors,
        interrupt: "ok",
        select: "ok",
        disable: "ok",
        resume: "ok",
      });
      await page.close();
    }
    fs.writeFileSync(
      "evidence/tables/interaction.json",
      JSON.stringify(report, null, 2),
    );
    console.log(report);
  } finally {
    await browser.close();
  }
})();
