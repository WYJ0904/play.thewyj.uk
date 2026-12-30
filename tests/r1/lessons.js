"use strict";
// Run after node build.js. Exercise only the public offline entry point.
const test = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");
const { correct } = require("../../src/learn");
const courses = {
  mah: require("../../src/learn/mah"),
  poker: require("../../src/learn/poker"),
  dd: require("../../src/learn/dd"),
};
const offline = pathToFileURL(resolve(__dirname, "../../dist/index.html")).href;

test("all courses have demonstrations, practice, physical cards and valid feedback", () => {
  for (const [game, course] of Object.entries(courses)) {
    assert.ok(new Set(course.map((c) => c.stage)).size >= 3);
    let physical = 0;
    for (const c of course) {
      assert.ok(c.text && c.title && c.stage);
      assert.notDeepEqual(c.demo, c.test, c.title);
      for (const q of [c.demo, c.test]) {
        const where = game + "/" + c.title;
        assert.ok(q.prompt && q.why && q.wrong, where);
        assert.ok(q.hand.length || q.board?.length || q.chips?.length, where);
        if (q.pick) {
          physical++;
          assert.ok(
            q.pick.length > 0 && q.pick.every((n) => q.hand[n] != null),
            where,
          );
          assert.equal(q.pick.length, new Set(q.pick).size, where);
          assert.ok(correct(q, q.pick), where);
          const wrong = q.pick.length > 1 ? [q.pick[0]] : [];
          assert.equal(correct(q, wrong), false, where);
          if (typeof q.wrong === "function") assert.ok(q.wrong(wrong), where);
        } else {
          assert.ok(q.options.length > 1 && q.options[q.answer], where);
          q.options.forEach((_, i) =>
            assert.equal(correct(q, i), i === q.answer, where),
          );
        }
      }
    }
    assert.ok(physical >= course.length / 2, game);
  }
});

test("offline lessons: navigation, resume, retries, every guided and independent exercise, practice and isolated storage", async (t) => {
  const browser = await chromium.launch({ channel: "chromium" });
  t.after(() => browser.close());
  const page = await browser.newPage({
    viewport: { width: 844, height: 390 },
    isMobile: true,
    hasTouch: true,
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => {
    if (["error", "warning"].includes(m.type())) errors.push(m.text());
  });
  const click = (cmd, index) =>
    page
      .locator(
        "[data-learn=" +
          cmd +
          "]" +
          (index == null ? "" : '[data-index="' + index + '"]'),
      )
      .first()
      .tap();
  const status = async () =>
    page.locator(".learn").evaluate((el) => ({ ...el.dataset }));
  const open = async (game) => {
    await page.goto(offline + "#/help");
    await page.locator("dialog [data-cmd=learn][data-arg=" + game + "]").tap();
    await page.locator(".learn").waitFor();
  };
  await page.goto(offline + "#/settings");
  await page.locator("dialog [data-cmd=motion][data-arg=off]").tap();
  await page.locator("dialog [data-cmd=close]").tap();
  const tables = () =>
    page.evaluate(async () => {
      const out = [];
      for (const { name } of await indexedDB.databases()) {
        const db = await new Promise((ok, no) => {
          const r = indexedDB.open(name);
          r.onsuccess = () => ok(r.result);
          r.onerror = () => no(r.error);
        });
        try {
          for (const key of ["active", "results", "history"])
            if (db.objectStoreNames.contains(key)) {
              const count = await new Promise((ok, no) => {
                const r = db.transaction(key).objectStore(key).count();
                r.onsuccess = () => ok(r.result);
                r.onerror = () => no(r.error);
              });
              out.push([name, key, count]);
            }
        } finally {
          db.close();
        }
      }
      return out;
    });
  const original = await tables();
  assert.equal(original.length, 3);
  for (const [game, course] of Object.entries(courses)) {
    await open(game);
    assert.equal((await status()).phase, "explain");
    const second = course.findIndex((c) => c.stage !== course[0].stage);
    await click("contents");
    const chapter = page.locator(
      '[data-learn=jump][data-index="' + second + '"]',
    );
    assert.match(await chapter.textContent(), /跳到本章/);
    await click("jump", second);
    assert.equal((await status()).lesson, String(second));
    await click("contents");
    assert.ok((await chapter.textContent()).includes(course[second].title));
    await click("jump", 0);
    await click("skip");
    assert.equal((await status()).lesson, "1");
    await click("prev");
    assert.equal((await status()).phase, "test");
    await click("contents");
    await click("jump", 0);
    await click("next");
    await click("next");
    await click("pick", course[0].demo.pick[0]);
    await click("clear");
    await click("exit");
    await page.reload();
    await open(game);
    assert.equal((await status()).phase, "follow");
    await click(
      "pick",
      course[0].demo.hand.findIndex((_, i) => !course[0].demo.pick.includes(i)),
    );
    await click("submit");
    assert.equal((await status()).result, "wrong");
    assert.ok(await page.locator(".l-copy p").textContent());
    await click("retry");
    assert.equal((await status()).result, "idle");
    await click("prev");
    await click("prev");

    // The long pass exercises the same event listeners without per-click
    // gesture delays. The touch gestures above separately verify hit testing.
    const results = await page.evaluate(
      async (steps) => {
        const $ = (s) => document.querySelector(s);
        const tap = async (cmd, i) => {
          const node = $(
            "[data-learn=" +
              cmd +
              "]" +
              (i == null ? "" : '[data-index="' + i + '"]'),
          );
          if (cmd === "next" && node?.disabled) {
            await new Promise((ok, no) => {
              const timer = setTimeout(
                () => no(Error("Animation never settled")),
                5000,
              );
              const observer = new MutationObserver(() => {
                if (!node.disabled) {
                  clearTimeout(timer);
                  observer.disconnect();
                  ok();
                }
              });
              observer.observe(node, {
                attributes: true,
                attributeFilter: ["disabled"],
              });
            });
          }
          if (!node || node.disabled)
            throw Error(
              "Missing " + cmd + " " + i + " " + $(".l-copy").textContent,
            );
          node.click();
          await Promise.resolve();
        };
        const checked = [];
        for (const [i, pair] of steps.entries()) {
          if (
            $(".learn").dataset.lesson !== String(i) ||
            $(".learn").dataset.phase !== "explain"
          )
            throw Error("Expected explanation " + i);
          await tap("next");
          if ($(".learn").dataset.phase !== "demo")
            throw Error("Expected demo " + i);
          await tap("next");
          for (const [j, choice] of pair.entries()) {
            if ($(".learn").dataset.phase !== (j ? "test" : "follow"))
              throw Error("Expected exercise " + i);
            if (Array.isArray(choice)) {
              for (const k of choice) await tap("pick", k);
              await tap("submit");
            } else await tap("option", choice);
            if ($(".learn").dataset.result !== "correct")
              throw Error("Exercise failed " + i);
            if (
              $(".learn").scrollWidth > $(".learn").clientWidth + 1 ||
              $(".learn").scrollHeight > $(".learn").clientHeight + 1
            )
              throw Error("Overflow " + i + " " + $(".l-copy").textContent);
            checked.push(i);
            await tap("next");
          }
        }
        return checked.length;
      },
      course.map((c) => [c.demo, c.test].map((q) => q.pick || q.answer)),
    );
    assert.equal(results, course.length * 2);
    assert.equal((await status()).phase, "practice");
    assert.equal(
      await page.locator("[data-learn=practice]").count(),
      game === "dd" ? 2 : 1,
    );
    await click("contents");
    assert.equal(
      await page.locator(".l-list [aria-label=已掌握]").count(),
      course.length,
    );
    assert.equal(
      await page.locator(".l-list").getByText("跳到本章").count(),
      0,
    );
    await click("contents");
    await click("exit");
    assert.deepEqual(await tables(), original);
    t.diagnostic(
      game +
        " " +
        course.length +
        " lessons, " +
        results +
        " successful exercises",
    );
  }
  assert.deepEqual(errors, []);
});
