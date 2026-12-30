"use strict";
const a = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path");
const { chromium } = require("playwright");
const { pathToFileURL } = require("node:url");
const url = pathToFileURL(path.resolve("dist/p4.html")).href;
const dir = fs.mkdtempSync(
  path.join(require("node:os").tmpdir(), "xianju-p4-"),
);
async function run() {
  let ctx, page;
  const errors = [];
  async function start() {
    ctx = await chromium.launchPersistentContext(dir, {
      channel: "chromium",
      headless: true,
      viewport: { width: 960, height: 650 },
      offline: true,
    });
    page = ctx.pages()[0];
    page.setDefaultTimeout(5000);
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("request", (req) => {
      if (/^https?:/.test(req.url())) errors.push(req.url());
    });
    await page.goto(url);
    await page.getByText("本地存储已就绪").waitFor();
  }
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  try {
    await start();
    const version = ctx.browser().version();
    await page.selectOption("#difficulty", "hard");
    await click("新开一桌");
    await page.getByText("已保存 · 第 0 步").waitFor();
    const original = await page.locator("#area").innerText();
    await click("提示");
    await page.waitForFunction(
      () =>
        document.querySelector("#notice").textContent.includes("向听") ||
        document.querySelector("#notice").textContent.includes("暗杠") ||
        document.querySelector("#notice").textContent.includes("九种九牌") ||
        document.querySelector("#notice").textContent.includes("自摸"),
    );
    for (const [game, wrong, right] of [
      ["mah/east", "再摸一张", "打西"],
      ["poker/tournament", "过牌", "再跟 5"],
      ["dd/bid", "叫 2 分", "叫 3 分"],
    ]) {
      await page.selectOption("#mode", game);
      await click("新手教程");
      await click(wrong);
      await click("看提示");
      await click(right);
      await page.screenshot({
        path: "docs/p4/" + game.split("/")[0] + "-lesson.png",
      });
      await click("下一题 / 跳过");
      await click("重新练习");
      await click("退出教程");
      a.equal(await page.locator("#area").innerText(), original);
    }
    await page.selectOption("#mode", "mah/east");
    await page.locator(".card").first().click();
    await click("舍牌");
    await page.getByText("已保存 · 第 1 步").waitFor();
    const after = await page.locator("#area").innerText();
    await ctx.close();
    await start();
    a.equal(await page.locator("#difficulty").inputValue(), "hard");
    await click("恢复");
    await page.getByText("已恢复第 1 步").waitFor();
    a.equal(await page.locator("#area").innerText(), after);
    await click("算法对手走一步");
    await page.getByText("已保存 · 第 2 步").waitFor();
    const code = require("esbuild").buildSync({
      entryPoints: ["tests/p4/persistence.js"],
      bundle: true,
      write: false,
      platform: "browser",
    }).outputFiles[0].text;
    await page.addScriptTag({ content: code });
    const data = await page.evaluate(() => window.persistence());
    a.deepEqual(errors, []);
    fs.writeFileSync(
      "docs/p4/tournament.json",
      JSON.stringify({ version, ...data }, null, 2) + "\n",
    );
    console.log({
      version,
      offline: true,
      lessons: 3,
      restart: true,
      worker: true,
      events: data.events.length,
      checkpoint: data.checkpoint,
      records: data.records,
      errors,
    });
  } finally {
    await ctx?.close();
  }
}
run()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => fs.rmSync(dir, { recursive: true, force: true }));
