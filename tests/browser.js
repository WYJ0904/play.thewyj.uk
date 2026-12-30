const { chromium } = require("playwright"),
  server = require("../serve"),
  fs = require("node:fs"),
  assert = require("node:assert/strict");
const output = "evidence";
fs.mkdirSync(output, { recursive: true });
const results = [];
async function run(browser, base, mobile) {
  const name = mobile ? "mobile" : "desktop",
    viewport = mobile
      ? { width: 412, height: 915 }
      : { width: 1440, height: 900 };
  const context = await browser.newContext({
    viewport,
    isMobile: mobile,
    hasTouch: mobile,
    deviceScaleFactor: 1,
    recordVideo: {
      dir: output,
      size: mobile ? { width: 412, height: 916 } : viewport,
    },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(4000);
  const video = page.video();
  let workers = 0;
  page.on("worker", (w) => {
    if (w.url().startsWith("blob:")) workers++;
  });
  const errors = [],
    requests = [];
  page.on("console", (m) => {
    if (["warning", "error"].includes(m.type())) errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(String(e.stack)));
  page.on("request", (r) => {
    if (/^https?:/.test(r.url()) && !r.url().startsWith(base + "/"))
      requests.push(r.url());
  });
  function locator(k, a, scope = "") {
    return page.locator(
      scope +
        ' [data-cmd="' +
        k +
        '"]' +
        (a == null ? "" : '[data-arg="' + a + '"]'),
    );
  }
  const click = async (k, a, scope = "") => {
    const l = locator(k, a, scope).first();
    await (mobile ? l.tap() : l.click());
  };
  async function shot(key) {
    await page.waitForTimeout(200);
    await page.screenshot({
      path: output + "/" + name + "-" + key + ".png",
      animations: "disabled",
    });
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      "horizontal overflow " + key,
    );
  }
  try {
    await page.goto(base + "/");
    assert.match(await page.title(), /闲局/);
    await page.locator(".poster").first().waitFor();
    await shot("lobby");
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller)
        await new Promise(
          (r) => (navigator.serviceWorker.oncontrollerchange = r),
        );
    });
    await context.setOffline(true);
    await page.reload();
    await click("settings");
    await click("speed", 120);
    await click("motion", "fast");
    await click("theme", "dark");
    await click("close");
    await shot("dark");
    await click("help");
    await click("close");
    await click("level", mobile ? "hard" : "normal");
    for (const [id, mode] of [
      ["mah", mobile ? 8 : 4],
      ["poker", mobile ? 2 : 6],
      ["dd", mobile ? 1 : 0],
    ]) {
      await click("enter", id);
      await click("start", mode);
      await page.locator(".table").waitFor();
      await page.locator('.bottom[aria-busy="false"]').waitFor();
      await shot(id);
      workers = 0;
      await page.reload();
      await page.locator(".table").waitFor();
      let moves = 0,
        raised = false;
      const start = Date.now();
      while (Date.now() - start < 95000) {
        const state = await page.evaluate(() =>
          document.querySelector("dialog[open]")
            ? "done"
            : [...document.querySelectorAll(".bottom button:enabled")].map(
                (x) => x.dataset.cmd,
              ),
        );
        if (state === "done") break;
        if (!state.length) {
          await page.waitForTimeout(65);
          continue;
        }
        if (state.includes("respond"))
          await click(
            "respond",
            (await locator("respond", "ron").count()) ? "ron" : "pass",
          );
        else if (state.includes("tsumo")) await click("tsumo");
        else if (state.includes("bid")) await click("bid", mode ? 1 : 3);
        else if (state.includes("call")) {
          if (!raised && state.includes("raisePanel")) {
            await click("raisePanel");
            await click("confirm");
            raised = true;
          } else await click("call");
        } else {
          await click("hint");
          await page.locator('.bottom[aria-busy="false"]').waitFor();
          if (id === "dd") {
            if (await locator("play").isEnabled()) await click("play");
            else await click("pass");
          } else if (await page.locator("[data-cmd=riichi]:enabled").count())
            await click("riichi");
          else if (await locator("discard").isEnabled()) await click("discard");
          else if (state.includes("ankan")) await click("ankan");
          else if (state.includes("kakan")) await click("kakan");
          else if (state.includes("abort")) await click("abort");
          else throw Error("no legal move after hint");
        }
        moves++;
      }
      assert.ok(moves > 0);
      if (mobile && id === "mah")
        assert.ok(
          workers > 0,
          "offline AI worker launched for this restored table",
        );
      assert.equal(page.workers().length, 0, "settlement cancels the worker");
      await page.getByText("本局结算", { exact: true }).waitFor();
      await shot(id + "-result");
      await click("close");
      await click("log");
      await click("history", 0);
      await click("frame", null, "dialog");
      await shot(id + "-replay");
      await click("close");
      await click("next");
      await page.locator(".table").waitFor();
      await click("home");
      console.log(name, id, moves);
      results.push({
        name,
        viewport,
        id,
        mode,
        moves,
        workers,
        raised,
        offline: true,
        ms: Date.now() - start,
      });
    }
    for (const path of [
      "mahjong",
      "poker",
      "landlord",
      "help",
      "settings",
      "",
    ]) {
      const response = await page.goto(base + "/" + path);
      assert.equal(response.fromServiceWorker(), true);
      await page
        .locator(
          path === "settings" || path === "help"
            ? "dialog[open]"
            : path
              ? ".table"
              : ".lobby",
        )
        .waitFor();
    }
    assert.deepEqual(requests, []);
    assert.deepEqual(errors, []);
  } catch (e) {
    console.log(
      errors,
      requests,
      await page
        .locator("body")
        .innerText()
        .catch(() => ""),
    );
    await page.screenshot({ path: output + "/" + name + "-error.png" });
    throw e;
  } finally {
    await context.close();
    fs.renameSync(await video.path(), output + "/" + name + ".webm");
  }
}
async function main() {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = "http://127.0.0.1:" + server.address().port;
  const browser = await chromium.launch({ channel: "chromium" });
  try {
    console.log(browser.version());
    const all =
      process.env.P5_SERIAL === "1"
        ? [
            ...(await Promise.allSettled([run(browser, base, false)])),
            ...(await Promise.allSettled([run(browser, base, true)])),
          ]
        : await Promise.allSettled([
            run(browser, base, false),
            run(browser, base, true),
          ]);
    for (const a of all) if (a.status === "rejected") throw a.reason;
    const p = await browser.newPage({ offline: true });
    await p.goto(
      require("node:url").pathToFileURL(
        require("node:path").resolve("dist/index.html"),
      ).href,
    );
    await p.locator(".poster.mah").click();
    await p.locator("button[data-cmd=start]").first().click();
    await p.locator(".tiles").waitFor();
    fs.writeFileSync(
      output + "/browser.json",
      JSON.stringify(
        { browser: browser.version(), results, standalone: true },
        null,
        2,
      ),
    );
  } finally {
    await browser.close();
  }
}
main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => server.close());
