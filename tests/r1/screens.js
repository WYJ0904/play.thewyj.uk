const fs = require("fs"),
  path = require("path"),
  url = require("url"),
  assert = require("node:assert/strict");
const req = require("node:module").createRequire(
  path.join(process.cwd(), "build.js"),
);
const { chromium } = req("playwright");
const root = path.resolve(__dirname, "../..");
const out = process.env.XIANJU_EVIDENCE
  ? path.join(process.env.XIANJU_EVIDENCE, "screens")
  : root + "-delivery/pages";
fs.mkdirSync(out, { recursive: true });
const file = path.join(root, "dist/index.html");
const hash = () =>
  req("node:crypto")
    .createHash("sha256")
    .update(fs.readFileSync(file))
    .digest("hex");
const identity = hash();
const views = [];
(async () => {
  const b = await chromium.launch({ channel: "chromium" });
  try {
    for (const [width, height, touch] of [
      [1440, 900, false],
      [892, 412, true],
      [360, 780, true],
      [667, 375, true],
      [320, 568, true],
      [1024, 768, false],
      [740, 360, true],
      [1280, 720, false],
    ]) {
      const errors = [];
      const page = await b.newPage({
        viewport: { width, height },
        isMobile: touch,
        hasTouch: touch,
        offline: true,
        deviceScaleFactor: 1,
      });
      page.setDefaultTimeout(20000);
      page.on("console", (m) => {
        if (["error", "warning"].includes(m.type())) errors.push(m.text());
      });
      page.on("pageerror", (e) => errors.push(e.message));
      const loc = (s) => page.locator(s).first();
      const cmd = (id, arg) =>
        '[data-cmd="' +
        id +
        '"]' +
        (arg == null ? "" : '[data-arg="' + arg + '"]');
      const click = async (s) => (touch ? loc(s).tap() : loc(s).click());
      const act = async (id, arg, scope = "") =>
        click(scope + " " + cmd(id, arg));
      const close = () => act("close");
      const shot = async (name) => {
        await page.waitForTimeout(120);
        const overflow = await page.evaluate(() => [
          document.documentElement.scrollWidth - innerWidth,
          document.documentElement.scrollHeight - innerHeight,
          document.querySelector("dialog").scrollWidth -
            document.querySelector("dialog").clientWidth,
        ]);
        assert.ok(
          overflow.every((n) => n <= 1),
          JSON.stringify({ width, name, overflow }),
        );
        views.push({ width, height, name, overflow });
        if ([1440, 892].includes(width))
          await page.screenshot({
            path: path.join(out, width + "-" + name + ".png"),
          });
      };
      await page.goto(url.pathToFileURL(file).href);
      assert.match(await page.title(), /闲局/);
      await loc(".poster").waitFor();
      assert.equal(await page.locator(".poster").count(), 3);
      await shot("home");
      await act("settings");
      await shot("settings");
      const tip = loc("#assist-info"),
        mark = loc(".info-mark");
      const visible = async (present) => {
        assert.equal(await tip.isVisible(), present);
        assert.equal(await mark.getAttribute("aria-expanded"), String(present));
        assert.equal(await loc("dialog[open]").count(), 1);
      };
      if (touch) await mark.tap();
      else await mark.hover();
      await visible(true);
      await shot("tip");
      await visible(true);
      const r = await tip.boundingBox();
      assert.ok(
        r.x >= 0 &&
          r.y >= 0 &&
          r.x + r.width <= width &&
          r.y + r.height <= height,
      );
      if (touch) {
        await mark.tap();
        await visible(false);
        await mark.tap();
        await visible(true);
        await click("dialog header strong");
        await visible(false);
      } else {
        await page.mouse.move(10, 10);
        await visible(false);
        await mark.focus();
        await visible(true);
        await page.keyboard.press("Escape");
        await visible(false);
        await page.keyboard.press("Tab");
        await page.keyboard.press("Shift+Tab");
        await visible(true);
        await page.keyboard.press("Escape");
        await visible(false);
      }
      const assist = loc(cmd("assist")),
        initial = await assist.getAttribute("aria-pressed");
      await act("assist");
      assert.notEqual(initial, await assist.getAttribute("aria-pressed"));
      await act("motion", "off");
      await close();
      await act("help");
      await shot("help");
      await act("guide", "mah");
      await shot("rules");
      await close();
      for (const [game, n] of [
        ["mah", 4],
        ["dd", 0],
      ]) {
        await act("enter", game);
        await shot(game + "-setup");
        await act("start", n);
        await loc(".table .bottom[aria-busy=false] button:enabled").waitFor();
        await shot(game + "-table");
        if (game === "mah") {
          await act("rivers");
          await shot("rivers");
          await close();
        } else {
          await act("bid", 3);
          await loc("button[data-cmd=hint]:enabled").waitFor();
          await shot("landlord");
        }
        await act("home");
      }
      await act("enter", "poker");
      await shot("setup");
      await act("format", "tournament");
      await shot("tournament");
      await act("start", 2);
      await loc(".table.poker").waitFor();
      await loc(".bottom[aria-busy=false] button:enabled").waitFor();
      await shot("poker");
      await act("log");
      await act("history", 0);
      await shot("replay");
      await close();
      if (await loc(cmd("fold") + ":enabled").count()) {
        await act("fold");
        await loc("dialog[data-page=result]").waitFor();
        await shot("result");
        await close();
      }
      await act("settings");
      await act("reset");
      await shot("resume");
      await act("start", 2);
      await shot("replace");
      await close();
      await act("home");
      await act("records");
      await shot("records");
      await act("stats");
      await shot("stats");
      await close();
      await act("settings");
      await act("theme", "dark");
      await close();
      await shot("dark");
      for (const [game, n] of [
        ["mah", 42],
        ["dd", 26],
        ["poker", 30],
      ]) {
        await act("help");
        await act("learn", game, "dialog");
        await shot(game + "-intro");
        await click("[data-learn=contents]");
        await shot(game + "-index");
        await click('[data-learn=jump][data-index="' + n + '"]');
        await shot(game + "-practice");
        await click("[data-learn=exit]");
      }
      assert.equal(identity, hash());
      fs.writeFileSync(
        path.join(out, "screens.json"),
        JSON.stringify({ sha256: identity, views }, null, 2),
      );
      console.log({ width, height, touch, errors });
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
