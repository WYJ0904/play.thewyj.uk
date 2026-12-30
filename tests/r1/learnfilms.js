"use strict";
// Run from the repository root after node build.js.
// node tests/r1/learnfilms.js [mah|dd|poker] [--mobile] [--record]
// Default is verification only. Movies use the same interactions with reading
// pauses and no reload during capture. Browser plugin not available.
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { createHash } = require("node:crypto");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { observe, verifyMotion } = require("../../qa/observe");

const args = process.argv.slice(2);
const record = args.includes("--record");
const touch = args.includes("--mobile");
const viewport = touch
  ? { width: 892, height: 412 }
  : { width: 1280, height: 800 };
const destination = path.resolve("../play-p5-r1-delivery/tutorials");
const temp = path.resolve("../play-p5-r1-qa/learnfilms", String(Date.now()));
// Parallel development builds can change while a non-recorded check is in progress.
// Keep the exact input for that check. Final capture always uses dist itself.
const html = record
  ? path.resolve("dist/index.html")
  : path.join(temp, "index.html");
if (!record) {
  fs.mkdirSync(temp, { recursive: true });
  fs.copyFileSync("dist/index.html", html);
}
const url = pathToFileURL(html).href;
const digest = (f) =>
  createHash("sha256").update(fs.readFileSync(f)).digest("hex");
const save = (p, o) => fs.writeFileSync(p, JSON.stringify(o, null, 2));

// Read only slot and archive keys plus the checksum of each result row.
// Never inspect the active checkpoint, its seed, or any hidden cards.
async function audit(p) {
  return p.evaluate(async () => {
    const read = (req) =>
      new Promise((ok, no) => {
        req.onsuccess = () => ok(req.result);
        req.onerror = () => no(req.error);
      });
    const db = await read(indexedDB.open("xianju.p4"));
    try {
      const tx = db.transaction(["active", "history", "results"], "readonly");
      const [slots, history, results] = await Promise.all([
        read(tx.objectStore("active").getAllKeys()),
        read(tx.objectStore("history").getAllKeys()),
        read(tx.objectStore("results").getAll()),
      ]);
      return { slots, history, results: results.map((row) => row.digest) };
    } finally {
      db.close();
    }
  });
}

function pageChecks(p, report) {
  p.setDefaultTimeout(15000);
  p.on("pageerror", (e) => report.errors.push(e.stack));
  p.on("console", (m) => {
    if (m.type() === "error") report.errors.push(m.text());
    if (m.type() === "warning") report.warnings.push(m.text());
  });
  p.on("request", (r) => {
    if (/^https?:/.test(r.url())) report.errors.push(r.url());
  });
}
const activate = (locator) => (touch ? locator.tap() : locator.click());
async function lobby(p) {
  await p.goto(url);
  await p.locator(".lobby").waitFor();
  assert.equal(p.url().split("#")[0], url);
  assert.match(await p.title(), /闲局/);
}

// Leave a real settled hand in this disposable profile before entering learn.
// This makes a destructive clear detectable as well as unwanted new records.
async function prepare(ctx, report) {
  const p = await ctx.newPage();
  pageChecks(p, report);
  try {
    await lobby(p);
    await activate(p.locator("[data-cmd=enter][data-arg=poker]"));
    await activate(p.locator('dialog[open] [data-cmd=start][data-arg="2"]'));
    await activate(
      p.locator(".bottom[aria-busy=false] [data-cmd=fold]:enabled"),
    );
    await p.locator("dialog[open][data-page=result]").waitFor();
    report.baseline = await audit(p);
    assert.deepEqual(report.baseline.slots, ["poker/cash"]);
    assert.equal(report.baseline.results.length, 1);
    assert.equal(report.baseline.history.length, 1);
  } finally {
    await p.close();
  }
}

async function run(browser, game) {
  const lessons = require("../../src/learn/" + game);
  const folder = path.join(temp, game);
  const stem = path.join(folder, game);
  fs.mkdirSync(folder, { recursive: true });
  const report = {
    game,
    sha256: digest(html),
    browser: browser.version(),
    viewport,
    touch,
    offline: true,
    record,
    lessons: [],
    practices: [],
    checks: [],
    warnings: [],
    errors: [],
  };
  const ctx = await browser.newContext({
    offline: true,
    hasTouch: touch,
    isMobile: touch,
    viewport,
  });
  let p;
  try {
    await prepare(ctx, report);
    p = await ctx.newPage();
    pageChecks(p, report);
    await p.addInitScript(observe);
    const capture = record ? await require("./films-capture").watch(p) : null;
    await lobby(p);
    const shot = (label) => p.screenshot({ path: stem + "-" + label + ".png" });
    const check = async (where) => {
      assert.deepEqual(await audit(p), report.baseline, where);
      report.checks.push(where);
    };
    const pause = (ms) => (record ? p.waitForTimeout(ms) : Promise.resolve());
    const start = Date.now();
    const now = () => (Date.now() - start) / 1000;
    const root = p.locator(".learn");
    const learn = (key, i) =>
      root.locator(
        "[data-learn=" +
          key +
          "]" +
          (i == null ? "" : '[data-index="' + i + '"]'),
      );
    const click = (key, i) => activate(learn(key, i));
    const checkText = async (expected) => {
      const visible = await root.locator(".l-copy [role=status]").innerText();
      assert.equal(visible.replace(/\s+/g, ""), expected.replace(/\s+/g, ""));
    };
    const phase = (index, kind, result) =>
      p
        .locator(
          '.learn[data-lesson="' +
            index +
            '"][data-phase=' +
            kind +
            "]" +
            (result ? "[data-result=" + result + "]" : ""),
        )
        .waitFor();
    const enter = async () => {
      if (!(await p.locator("dialog[open]").count())) {
        await activate(p.locator(".lobby [data-cmd=help]"));
        await pause(550);
      }
      await activate(
        p.locator("dialog[open] [data-cmd=learn][data-arg=" + game + "]"),
      );
    };

    await check("new page");
    await capture?.start();
    await pause(650);
    await enter();
    await phase(0, "explain");
    if (!record) {
      await click("next");
      await phase(0, "demo");
      await click("next");
      await phase(0, "follow");
      await click("prev");
      await phase(0, "demo");
      await click("skip");
      await phase(1, "explain");
      await click("next");
      await phase(1, "demo");
      await click("next");
      await phase(1, "follow");
      await shot("before-reload");
      await click("exit");
      await lobby(p);
      await enter();
      await phase(1, "follow");
      await shot("after-reload");
      await check("prev, skip, exit, reload and resume at lesson 2 follow");
      await click("contents");
      await click("jump", 0);
      await phase(0, "explain");
    }

    let retried = false;
    async function answer(scene, wrong = false) {
      if (scene.options) {
        const i = wrong
          ? (scene.answer + 1) % scene.options.length
          : scene.answer;
        await click("option", i);
        return i;
      }
      // For a suit exercise, actually pick the wrong suit, not just a
      // subset of the answer. The feedback should explain the error on screen.
      const wrongIndex = scene.hand.findIndex(
        (card, i) =>
          !scene.pick.includes(i) && (game !== "poker" || card.s === 1),
      );
      const picked = wrong
        ? [wrongIndex < 0 ? scene.pick[0] : wrongIndex]
        : scene.pick;
      for (const j of picked) {
        await click("pick", j);
        await pause(145);
      }
      await pause(280);
      await click("submit");
      return picked;
    }

    for (const [i, item] of lessons.entries()) {
      await phase(i, "explain");
      const row = { number: i + 1, title: item.title, explain: now() };
      report.lessons.push(row);
      assert.ok((await root.innerText()).includes(item.title), item.title);
      await checkText(item.text);
      if (i === 0) await shot("explain");
      await pause(Math.max(1800, Math.min(5400, item.text.length * 67)));
      await click("next");
      await phase(i, "demo");
      row.demo = now();
      await root.locator("[data-learn=next]:enabled").waitFor();
      await checkText(item.demo.why);
      if (i === 0) await shot("demo");
      await pause(480);
      await click("next");
      for (const kind of ["follow", "test"]) {
        await phase(i, kind, "idle");
        row[kind] = now();
        const scene = kind === "follow" ? item.demo : item.test;
        await checkText(scene.prompt);
        if (i === 0) await shot(kind);
        await pause(kind === "test" ? 980 : 620);
        if (
          kind === "test" &&
          !retried &&
          (scene.options || scene.hand.length > 1)
        ) {
          const mistake = await answer(scene, true);
          await phase(i, kind, "wrong");
          await checkText(
            typeof scene.wrong === "function"
              ? scene.wrong(mistake)
              : scene.wrong,
          );
          row.wrong = now();
          await shot("wrong");
          await pause(1800);
          await click("retry");
          await phase(i, kind, "idle");
          await pause(420);
          retried = true;
        }
        await answer(scene);
        await phase(i, kind, "correct");
        await checkText(scene.why);
        row[kind + "Solved"] = now();
        await root.locator("[data-learn=next]:enabled").waitFor();
        if (i === 0) await shot(kind + "-correct");
        await pause(750);
        await click("next");
      }
      console.log(
        game,
        "lesson",
        i + 1,
        "/",
        lessons.length,
        item.title,
        now(),
      );
      save(stem + ".partial.json", report);
    }
    assert.ok(retried);
    await check("all lessons solved");
    const ready = p.locator(".learn[data-phase=practice]");
    await ready.waitFor();
    await shot("choice");

    for (const role of game === "dd" ? ["landlord", "farmer"] : ["default"]) {
      const run = { role, start: now(), moves: [] };
      report.practices.push(run);
      await pause(1100);
      const play = ready.locator(
        "[data-learn=practice][data-role=" + role + "]",
      );
      await activate(play);
      await p.locator(".table[data-practice]").waitFor();
      await check("practice started " + role);
      const end = p.locator("dialog[open] [data-cmd=finishPractice]");
      const suggested = p
        .locator(
          ".table:has(.bottom[aria-busy=false]) button[data-suggested]:enabled",
        )
        .first();
      if (!record) {
        await suggested.waitFor({ timeout: 60000 });
        const hand = p.locator(".arena .hand[data-seat='0']");
        const snapshot = () =>
          hand.evaluateAll((nodes) =>
            nodes.map((n) => n.getAttribute("aria-label") || n.innerText),
          );
        const before = await snapshot();
        assert.ok(before.length && before[0]);
        await activate(p.locator(".table [data-cmd=home]"));
        await ready.waitFor();
        await activate(play);
        await suggested.waitFor();
        assert.deepEqual(await snapshot(), before);
        await check("practice resume " + role);
      }
      while (true) {
        await end.or(suggested).first().waitFor({ timeout: 60000 });
        if (await end.isVisible()) break;
        assert.ok(run.moves.length < 220, "practice stalled");
        const coach = await p.locator(".coach").innerText();
        assert.ok(coach.trim());
        const move = await suggested.evaluate((b) => ({
          cmd: b.dataset.cmd,
          label: b.getAttribute("aria-label") || b.innerText,
        }));
        if (!run.moves.length) await shot(role + "-coach");
        await pause(
          move.cmd === "choose" && run.moves.at(-1)?.cmd === "choose"
            ? 220
            : 630,
        );
        run.moves.push({ at: now(), ...move, coach });
        await activate(suggested);
      }
      run.settlement = now();
      run.result = await p.locator("dialog[open]").innerText();
      if (game === "dd") {
        const side = await p
          .locator("dialog[open] .line .outcome")
          .first()
          .innerText();
        assert.equal(side.trim(), role === "landlord" ? "地主" : "农民");
      }
      assert.ok(run.moves.length > 0);
      await check("settled " + role);
      await shot(role + "-result");
      console.log(game, role, "settled", run.moves.length, now());
      await pause(2500);
      await activate(end);
      await ready.waitFor();
      await check("return " + role);
    }
    await pause(1050);
    await shot("complete");
    report.learned = await p.evaluate(
      (game) => JSON.parse(localStorage.getItem("xianju.learn.1." + game)),
      game,
    );
    assert.deepEqual(
      report.learned.passed,
      lessons.map((_, i) => i),
    );
    assert.deepEqual(
      report.learned.roles,
      report.practices.map((r) => r.role),
    );
    assert.ok((await ready.innerText()).includes("引导对局已完成"));
    report.motion = await p.evaluate(() => window.motionStats);
    verifyMotion(game, report.motion);
    assert.ok(report.motion.events.result);
    assert.deepEqual(report.errors, []);
    if (capture) report.media = await capture.stop(stem);
    assert.equal(digest(html), report.sha256, "offline build changed");
    save(stem + ".json", report);
    if (record) {
      fs.mkdirSync(destination, { recursive: true });
      for (const ext of [".mp4", ".json"])
        fs.copyFileSync(stem + ext, path.join(destination, game + ext));
    }
    console.log("PASS", stem, now());
  } catch (error) {
    if (p) {
      await p.screenshot({ path: stem + "-error.png" }).catch(() => {});
      report.lastView = await p
        .locator("body")
        .innerText()
        .catch(() => "");
    }
    save(stem + "-error.json", { ...report, failure: error.stack });
    console.error(stem, report.errors, report.lastView);
    throw error;
  } finally {
    await ctx.close();
  }
}

(async () => {
  console.log(temp);
  const browser = await chromium.launch({ channel: "chromium" });
  try {
    const games = ["mah", "poker", "dd"];
    const only = args.find((s) => !s.startsWith("--"));
    if (only) assert.ok(games.includes(only));
    for (const game of only ? [only] : games) await run(browser, game);
  } finally {
    await browser.close();
  }
})();
