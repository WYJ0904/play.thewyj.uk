"use strict";
// Open each game normally. Keep one Playwright storage snapshot in memory
// for the duration of this test only. Never export active journal contents.
const { chromium } = require("playwright");
const server = require("../../serve");
const a = require("node:assert/strict"),
  fs = require("node:fs"),
  crypto = require("node:crypto");
const out = "evidence/motion-parity/" + Date.now();
fs.mkdirSync(out, { recursive: true });
const hash = (x) => crypto.createHash("sha256").update(x).digest("hex");
const report = {
  html: hash(fs.readFileSync("dist/index.html")),
  cases: [],
  errors: [],
};
const save = () =>
  fs.writeFileSync(out + "/parity.json", JSON.stringify(report, null, 2));
const wait = async (p) =>
  p.waitForFunction(
    () =>
      document.querySelector('dialog[open][data-page="result"]') ||
      document.querySelector(".bottom[aria-busy=false] button:enabled"),
    null,
    { timeout: 90000 },
  );
const by = (p, k, arg, scope = "") =>
  p
    .locator(
      scope +
        ' [data-cmd="' +
        k +
        '"]' +
        (arg == null ? "" : '[data-arg="' + arg + '"]'),
    )
    .first();
async function play(browser, origin, id, mode, style) {
  const opt = {
    viewport: { width: 892, height: 412 },
    isMobile: true,
    hasTouch: true,
  };
  const tab = async (storageState) => {
    const ctx = await browser.newContext({ ...opt, storageState });
    const p = await ctx.newPage();
    p.setDefaultTimeout(9000);
    p.on("console", (m) => {
      if (["warning", "error"].includes(m.type())) report.errors.push(m.text());
    });
    p.on("pageerror", (e) => report.errors.push(e.stack));
    p.on("request", (r) => {
      if (/^https?:/.test(r.url()) && !r.url().startsWith(origin + "/"))
        report.errors.push(r.url());
    });
    await p.goto(origin + "/");
    await p.locator(".lobby").waitFor();
    a.match(await p.title(), /闲局/);
    return p;
  };
  const p = await tab(),
    tap = (k, v, sc) => by(p, k, v, sc).tap();
  await tap("settings");
  await tap("speed", 120);
  await tap("motion", "off");
  await tap("close");
  await tap("enter", id);
  await tap("style", style, "dialog");
  await tap("start", mode);
  await wait(p);
  const snapshot = await p.context().storageState({ indexedDB: true });
  a.ok(snapshot.origins[0].indexedDB.length);
  await p.context().close();
  async function run(speed) {
    const page = await tab(snapshot);
    const hit = (k, v) => by(page, k, v).tap();
    const trial = { id, style, speed, moves: 0, ms: 0 };
    report.cases.push(trial);
    try {
      await hit("settings");
      await hit("motion", speed);
      await hit("close");
      await hit("enter", id);
      a.equal(await page.locator("body").getAttribute("data-motion"), speed);
      const start = Date.now(),
        actions = [];
      for (; trial.moves < 150; trial.moves++) {
        await wait(page);
        if (await page.locator("dialog[open]").count()) break;
        const options = await page
          .locator(".bottom button:enabled")
          .evaluateAll((bs) => bs.map((b) => b.dataset.cmd));
        const has = (k) => options.includes(k);
        if (has("respond"))
          await hit(
            "respond",
            (await by(page, "respond", "ron").count()) ? "ron" : "pass",
          );
        else if (has("tsumo")) await hit("tsumo");
        else if (has("call")) await hit("call");
        else if (has("bid")) await hit("bid", 3);
        else {
          await hit("hint");
          await page.locator(".bottom[aria-busy=false]").waitFor();
          if (id === "dd")
            await hit((await by(page, "play").isEnabled()) ? "play" : "pass");
          else if (await page.locator("[data-cmd=riichi]:enabled").count())
            await hit("riichi");
          else if (await by(page, "discard").isEnabled()) await hit("discard");
          else if (has("ankan")) await hit("ankan");
          else if (has("kakan")) await hit("kakan");
          else if (has("abort")) await hit("abort");
          else throw Error("no legal move after hint");
        }
        actions.push(options);
      }
      a.ok(trial.moves && trial.moves < 150);
      const result = await page
        .locator("dialog[open][data-page=result]")
        .innerText();
      const final = await page
        .locator(".arena .piece")
        .evaluateAll((ps) =>
          ps
            .map((p) => [
              p.className,
              p.dataset.seat,
              p.getAttribute("aria-label"),
              p.textContent,
              p.style.transform,
            ])
            .sort((x, y) => JSON.stringify(x).localeCompare(JSON.stringify(y))),
        );
      const history = await page.evaluate(async () => {
        const read = (r) =>
          new Promise((ok, no) => {
            r.onsuccess = () => ok(r.result);
            r.onerror = () => no(r.error);
          });
        const db = await read(indexedDB.open("xianju.p4"));
        try {
          const tx = db.transaction(["history", "results"]);
          const [hands, rows] = await Promise.all(
            ["history", "results"].map((k) => read(tx.objectStore(k).getAll())),
          );
          // The history digest covers all views and public events, not command IDs.
          return {
            hands: hands.map((h) => h.value.frames.map((f) => f.events)),
            score: rows.map((r) => [
              r.value.unit,
              r.value.win,
              r.value.net,
              r.value.style,
            ]),
          };
        } finally {
          db.close();
        }
      });
      a.equal(history.score.length, 1);
      a.equal(history.score[0][3], style);
      trial.ms = Date.now() - start;
      trial.state = hash(JSON.stringify({ result, final, actions, history }));
      trial.frames = history.hands[0].length;
      await page.screenshot({ path: out + "/" + id + "-" + speed + ".png" });
      console.log(trial);
      save();
      return trial.state;
    } catch (e) {
      await page.screenshot({
        path: out + "/" + id + "-" + speed + "-error.png",
      });
      throw e;
    } finally {
      await page.context().close();
    }
  }
  const results = await Promise.allSettled(["normal", "fast", "off"].map(run));
  for (const r of results) if (r.status === "rejected") throw r.reason;
  a.equal(
    new Set(results.map((r) => r.value)).size,
    1,
    id + " different final position",
  );
}
(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const b = await chromium.launch({ channel: "chromium" });
  report.browser = b.version();
  try {
    for (const row of [
      ["poker", 2, "safe"],
      ["dd", 0, "attack"],
      ["mah", 4, "balanced"],
    ])
      await play(b, "http://127.0.0.1:" + server.address().port, ...row);
    a.deepEqual(report.errors, []);
    report.passed = true;
  } finally {
    await b.close();
  }
})()
  .catch((e) => {
    report.errors.push(e.stack);
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => {
    save();
    server.close();
  });
