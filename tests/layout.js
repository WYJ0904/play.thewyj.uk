const { chromium } = require("playwright");
const fs = require("node:fs"),
  assert = require("node:assert/strict");
const url = require("node:url").pathToFileURL(
  require("node:path").resolve("dist/index.html"),
).href;
(async () => {
  const browser = await chromium.launch({ channel: "chromium" });
  try {
    fs.mkdirSync("evidence/tables", { recursive: true });
    const results = [];
    for (const [width, height] of [
      [360, 780],
      [384, 832],
      [412, 892],
      [892, 412],
      [1280, 720],
    ]) {
      const p = await browser.newPage({
        viewport: { width, height },
        offline: true,
        isMobile: width < 1000,
        hasTouch: width < 1000,
      });
      await p.goto(url);
      await p.locator("[data-cmd=settings]").click();
      await p.locator("[data-cmd=motion][data-arg=off]").click();
      await p.locator("[data-cmd=close]").click();
      for (const [id, mode] of [
        ["mah", 4],
        ["dd", 0],
        ["poker", 6],
      ]) {
        await p.locator(".poster." + id).click();
        await p
          .locator('button[data-cmd=start][data-arg="' + mode + '"]')
          .click();
        await p.locator(".table .bottom[aria-busy=false]").waitFor();
        await p.locator(".arena .piece.hand").first().waitFor();
        if (width === 412 || width === 892)
          await p.screenshot({
            path: "evidence/tables/" + id + "-" + width + ".png",
          });
        const m = await p.evaluate(() => ({
          x: document.documentElement.scrollWidth - innerWidth,
          y: document.documentElement.scrollHeight - innerHeight,
          clipped: [
            ...document.querySelectorAll(
              ".bottom button,.seat,.card,.arena .piece.hand,.arena .tag,.arena .tile",
            ),
          ].filter(
            (el) =>
              el.getBoundingClientRect().right > innerWidth + 2 ||
              el.getBoundingClientRect().left < -2,
          ).length,
        }));
        results.push({ id, width, height, ...m });
        await p.locator(".table [data-cmd=home]").click();
      }
      await p.close();
    }
    fs.mkdirSync("evidence", { recursive: true });
    fs.writeFileSync("evidence/layout.json", JSON.stringify(results, null, 2));
    console.log(results.filter((r) => r.x > 1 || r.y > 2 || r.clipped));
    assert.ok(results.every((r) => r.x <= 1 && !r.clipped));
  } finally {
    await browser.close();
  }
})();
