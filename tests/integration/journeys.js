"use strict";
// Run from repository root after build. No engine import, clock overrides, mutation
// of IndexedDB, or access to hidden hands. Play only through real controls.
const { chromium } = require("playwright");
const a = require("node:assert/strict"),
  path = require("node:path"),
  fs = require("node:fs"),
  os = require("node:os"),
  { createHash } = require("node:crypto");
// Freeze the exact offline artifact for every navigation, including restart.
const html = fs.readFileSync("dist/index.html");
const out = path.resolve(
  "evidence/journeys/" + new Date().toISOString().replace(/\D/g, ""),
);
fs.mkdirSync(out, { recursive: true });
const report = {
  sha256: createHash("sha256").update(html).digest("hex"),
  offline: true,
  viewport: { width: 892, height: 412 },
  tutorials: [],
  tournaments: [],
  errors: [],
};
const save = () =>
  fs.writeFileSync(
    path.join(out, "journeys.json"),
    JSON.stringify(report, null, 2),
  );

async function run(attempt) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "xianju-journey-"));
  const file = path.join(profile, "index.html"),
    url = require("node:url").pathToFileURL(file).href;
  fs.writeFileSync(file, html);
  let ctx, p;
  const key = "xianju.local.v1",
    n = 4;
  const match = { attempt, n, actions: [], hands: [] };
  const by = (cmd, arg, scope = "main") =>
    p.locator(
      scope +
        ' [data-cmd="' +
        cmd +
        '"]' +
        (arg == null ? "" : '[data-arg="' + arg + '"]'),
    );
  const click = async (cmd, arg, scope) => by(cmd, arg, scope).tap();
  const dialog = () => p.locator("dialog[open]");
  const modal = (cmd, arg) => click(cmd, arg, "dialog[open]");
  const shot = (label) =>
    p.screenshot({ path: path.join(out, attempt + "-" + label + ".png") });
  async function launch() {
    ctx = await chromium.launchPersistentContext(profile, {
      channel: "chromium",
      offline: true,
      viewport: report.viewport,
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 1,
    });
    report.browser = ctx.browser()?.version();
    p = ctx.pages()[0] || (await ctx.newPage());
    p.setDefaultTimeout(12000);
    p.on("pageerror", (e) => report.errors.push(e.stack));
    p.on("console", (m) => {
      if (["warning", "error"].includes(m.type())) report.errors.push(m.text());
    });
    p.on("request", (r) => {
      if (/^https?:/.test(r.url())) report.errors.push(r.url());
    });
    a.equal(
      createHash("sha256").update(fs.readFileSync(file)).digest("hex"),
      report.sha256,
    );
    await p.goto(url);
    await p.locator(".poster").first().waitFor();
    a.match(await p.title(), /闲局/);
    a.equal(p.url().split("#")[0], url);
  }
  // Key and score audit only. Never retrieve the active checkpoint or history frames.
  const audit = () =>
    p.evaluate(async () => {
      const read = (q) =>
        new Promise((ok, no) => {
          q.onsuccess = () => ok(q.result);
          q.onerror = () => no(q.error);
        });
      const db = await read(indexedDB.open("xianju.p4"));
      try {
        const tx = db.transaction(["active", "results", "history"], "readonly");
        const [slots, records, history] = await Promise.all([
          read(tx.objectStore("active").getAllKeys()),
          read(tx.objectStore("results").getAll()),
          read(tx.objectStore("history").getAllKeys()),
        ]);
        return {
          slots,
          history,
          records: records.map(({ value: r }) => ({
            key: r.key,
            mode: r.mode,
            unit: r.unit,
            net: r.net,
            place: r.place,
            places: r.places,
            savedAt: r.savedAt,
          })),
        };
      } finally {
        db.close();
      }
    });
  async function tutorials() {
    for (const [id, title, tip, feedback, second] of [
      ["mah", "摸牌与舍牌", "回到 13 张", "舍牌之后", "吃碰与役"],
      ["poker", "按钮与盲注", "已投入 5", "尚未跟齐", "四条街"],
      ["dd", "叫分与叫抢", "叫分必须更高", "同分不能", "飞机附件"],
    ]) {
      if (!(await dialog().count())) await click("help");
      await modal("tutorial", id);
      a.ok((await dialog().innerText()).includes(title));
      await modal("tip");
      a.ok((await dialog().innerText()).includes(tip));
      await modal("answer", 0);
      a.ok((await dialog().innerText()).includes(feedback));
      await shot("tutorial-" + id);
      await modal("skip");
      a.ok((await dialog().innerText()).includes(second));
      await modal("skip");
      a.match(await dialog().innerText(), /3\s*\/\s*5/);
      await modal("repeat");
      a.ok((await dialog().innerText()).includes(title));
      const answers = {
        mah: [
          [0, "舍牌之后"],
          [1, "碰白已有一番役"],
          [0, "立直成功须交"],
          [1, "全部听口都不能荣和"],
          [1, "1920 点向上取整"],
        ],
        poker: [
          [1, "大盲仍有行动权"],
          [0, "第四张是转牌"],
          [1, "需要再投入 40"],
          [1, "没有重开加注权"],
          [0, "其余两家争"],
        ],
        dd: [
          [1, "拿走三张底牌"],
          [0, "允许单翼同点"],
          [0, "主体更大"],
          [1, "上家重新领出"],
          [1, "两位农民各扣 8 分"],
        ],
      }[id];
      for (const [option, explanation] of answers) {
        await modal("answer", option);
        a.ok((await dialog().innerText()).includes(explanation), explanation);
        await modal("skip");
      }
      a.match(await dialog().innerText(), /教程完成/);
      await shot("tutorial-complete-" + id);
      await modal("exit");
      a.equal(await dialog().locator("[data-cmd=answer]").count(), 0);
      report.tutorials.push({
        id,
        title,
        tip,
        feedback,
        second,
        answers,
        completed: true,
        skip: true,
        repeat: true,
        exit: true,
      });
      if (await dialog().count()) await modal("close");
    }
    a.deepEqual(await audit(), { slots: [], history: [], records: [] });
  }
  async function legacy() {
    // One synthetic, inert sessionStorage v1 marker, never a live hand. A reload
    // must explain the unsupported version and leave the exact bytes untouched.
    const old = JSON.stringify({
      level: "normal",
      sound: false,
      active: "mah",
      games: { mah: { v1: true } },
      replays: { mah: { frames: [] } },
    });
    await p.evaluate(([k, s]) => sessionStorage.setItem(k, s), [key, old]);
    await p.reload();
    await p.locator(".poster").first().waitFor();
    await p.getByText(/旧版/).first().waitFor();
    await shot("legacy");
    await click("settings");
    a.match(await dialog().innerText(), /旧版/);
    await modal("close");
    a.equal(await p.evaluate((k) => sessionStorage.getItem(k), key), old);
    a.deepEqual(await audit(), { slots: [], history: [], records: [] });
    report.legacy = { synthetic: true, unchanged: true, notice: true };
  }
  const myTurn = ".bottom[aria-busy=false] [data-cmd=call]:enabled";
  const snapshot = () =>
    p.evaluate(() => ({
      cards: [...document.querySelectorAll('.piece.hand[data-seat="0"] .card')]
        .map((c) => c.textContent)
        .sort(),
      stacks: [...document.querySelectorAll(".pname")]
        .map((el) => el.textContent)
        .sort(),
      street: document.querySelector(".street").textContent,
      buttons: [...document.querySelectorAll(".bottom button:enabled")].map(
        (b) => b.textContent,
      ),
    }));
  async function restore() {
    await p.locator(myTurn).waitFor();
    const before = await snapshot();
    a.equal(before.cards.length, 2);
    a.equal(before.stacks.length, n);
    a.match(before.street, /第\s*1\s*手/);
    await shot("before-close");
    a.deepEqual((await audit()).slots, ["poker/tournament"]);
    await ctx.close();
    await launch();
    a.match(await by("enter", "poker").innerText(), /返回牌桌/);
    await click("enter", "poker");
    await p.locator(myTurn).waitFor();
    const after = await snapshot();
    a.deepEqual(after, before);
    await shot("after-restart");
    match.restored = {
      closedBrowser: true,
      sameCards: true,
      street: after.street,
      stacks: after.stacks,
      controls: after.buttons,
    };
    save();
  }
  async function tournament() {
    await click("settings");
    await modal("motion", "off");
    await modal("speed", 120);
    await modal("close");
    await click("enter", "poker");
    await modal("format", "tournament");
    await modal("start", n);
    await restore();
    const cutoff = Date.now() + 240000;
    for (let hand = 1; hand <= 200; hand++) {
      while (true) {
        a.ok(Date.now() < cutoff, "tournament time limit");
        await p
          .locator(myTurn + ",dialog[open][data-page=result]")
          .first()
          .waitFor({ timeout: 30000 });
        if (await dialog().count()) break;
        a.ok(!match.eliminated, "spectator was allowed to act");
        if (await by("raisePanel").isEnabled()) {
          await click("raisePanel");
          await modal("max");
          await modal("confirm");
          match.actions.push({ hand, cmd: "all-in" });
        } else {
          await click("call");
          match.actions.push({ hand, cmd: "call" });
        }
      }
      const text = await dialog().innerText();
      const street = await p.locator(".street").innerText();
      const level = Math.min(11, 1 + Math.floor((hand - 1) / 8));
      const big = [0, 10, 20, 30, 50, 100, 200, 400, 800, 1600, 3200, 6400][
        level
      ];
      a.equal(
        street.replace(/\s+/g, "").split("·").slice(1).join("·"),
        "第" + hand + "手·Lv." + level + "·" + big / 2 + "/" + big,
      );
      const lines = await dialog().locator(".line").allInnerTexts();
      a.equal(lines.length, n);
      const stacks = lines.map((l) => Number(l.match(/共\s*(\d+)/)[1]));
      a.equal(
        stacks.reduce((s, v) => s + v, 0),
        1000 * n,
      );
      const champion = text.includes("锦标赛冠军");
      if (match.eliminated) {
        a.equal(await p.locator('.piece.hand[data-seat="0"]').count(), 0);
        a.match(
          lines.find((x) => x.includes("你")),
          /观战/,
        );
        if (!match.watched) await shot("spectator");
        match.watched = (match.watched || 0) + 1;
      }
      if (!match.eliminated && text.includes("你已出局")) {
        match.eliminated = hand;
        await shot("eliminated");
      }
      match.hands.push({ hand, street, lines, stacks });
      if (hand === 9) await shot("blind-level-2");
      save();
      if (champion) {
        a.equal(stacks[0], 1000 * n);
        const ranks = lines.map((l) => Number(l.match(/第\s*(\d+)\s*名/)[1]));
        a.equal(ranks[0], 1);
        a.equal(ranks.filter((x) => x === 1).length, 1);
        a.deepEqual(
          ranks,
          [...ranks].sort((x, y) => x - y),
        );
        a.match(await by("next", null, "dialog").innerText(), /新一场/);
        match.champion = lines[0];
        await shot("champion");
        break;
      }
      if (match.eliminated)
        a.match(await by("next", null, "dialog").innerText(), /观战/);
      await modal("next");
    }
    a.ok(match.champion);
    a.ok(match.actions.length > 0);
    await modal("home");
    await p.locator(".poster").first().waitFor();
    console.log({
      attempt,
      hands: match.hands.length,
      eliminated: match.eliminated,
      watched: match.watched,
      champion: match.champion,
    });
  }
  async function history() {
    const prior = await audit(),
      results = prior.records;
    const hands = results.filter((r) => r.unit === "hand"),
      matches = results.filter((r) => r.unit === "match");
    a.equal(matches.length, 1);
    a.ok(results.every((r) => r.mode === "tournament"));
    a.equal(new Set(results.map((r) => r.key)).size, results.length);
    a.equal(hands.length, match.eliminated ?? match.hands.length);
    a.equal(prior.history.length, match.hands.length);
    a.equal(matches[0].places.length, n);
    a.equal(matches[0].place, matches[0].places[0]);
    a.ok(matches[0].places.every((r) => r > 0 && r <= n));
    const k = hands.find((r) => r.key.endsWith("/1")).key;
    await click("records");
    for (let offset = 20; offset < prior.history.length; offset += 20) {
      await modal("records", offset);
    }
    await modal("history", k);
    const seat = () => dialog().locator('.review-seat[data-seat="0"] .card');
    const first = async () => {
      const range = dialog().locator("input[type=range]");
      await range.waitFor();
      await range.press("Home");
      await p.waitForFunction(
        () => document.querySelector("dialog input[type=range]")?.value === "0",
      );
    };
    await modal("perspective", "self");
    await dialog().locator('[data-arg="self"].on').waitFor();
    await first();
    await seat().first().waitFor();
    a.equal(await seat().count(), 2);
    await shot("replay-self");
    await modal("perspective", "public");
    await dialog().locator('[data-arg="public"].on').waitFor();
    await first();
    a.equal(await seat().count(), 0);
    await shot("replay-public");
    await modal("frame", 1);
    await modal("frame", 0);
    await modal("close");
    for (let i = 0; i < 2; i++) {
      if (i) {
        await p.reload();
        await p.locator(".poster").first().waitFor();
        await click("enter", "poker");
        await dialog().waitFor();
        a.match(await dialog().innerText(), /锦标赛冠军/);
        await modal("home");
      }
      await click("records");
      await modal("stats");
      for (const [unit, count] of [
        ["hand", hands.length],
        ["match", 1],
      ]) {
        const line = dialog().locator(
          '.stat-line[data-game="poker"][data-mode="tournament"][data-unit="' +
            unit +
            '"]',
        );
        a.equal(Number(await line.getAttribute("data-count")), count);
      }
      await shot("stats-" + i);
      await modal("close");
      a.deepEqual(await audit(), prior);
    }
    match.history = {
      hands: hands.length,
      archived: prior.history.length,
      places: matches[0].places,
      place: matches[0].place,
      publicCards: 0,
      selfCards: 2,
      unchangedAfterReload: true,
    };
  }
  try {
    await launch();
    if (attempt === 1) {
      await tutorials();
      await legacy();
    }
    report.tournaments.push(match);
    await tournament();
    await history();
    a.deepEqual(report.errors, []);
    return match.watched > 0;
  } catch (e) {
    report.error = e.stack;
    if (p && !p.isClosed()) {
      report.visible = await p
        .locator("body")
        .innerText()
        .catch(() => null);
      await shot("failed").catch(() => {});
    }
    throw e;
  } finally {
    save();
    await ctx?.close();
    // Only the fresh, private Chromium test profile is transient.
    if (
      path.dirname(profile) === path.resolve(os.tmpdir()) &&
      path.basename(profile).startsWith("xianju-journey-")
    )
      fs.rmSync(profile, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 200,
      });
  }
}
(async () => {
  console.log(out);
  // A first-place or heads-up finish leaves no subsequent spectator hand.
  // Keep every completed tournament; retry in a new profile for that UI case.
  for (let attempt = 1; attempt <= 5; attempt++) {
    if (await run(attempt)) {
      report.pass = true;
      save();
      return;
    }
  }
  throw Error("No spectator hand in five complete tournaments");
})().catch((e) => {
  report.error = e.stack;
  save();
  console.error(e);
  process.exitCode = 1;
});
