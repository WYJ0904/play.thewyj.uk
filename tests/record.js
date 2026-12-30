const { chromium } = require("playwright");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const { observe, verifyMotion } = require("../qa/observe");
const capture =
  process.env.XIANJU_CAPTURE === "1" && !process.env.P5_SERIAL
    ? require("./integration/capture")
    : null;
const root =
  (capture ? "evidence/recordings/" : "evidence/p5-video-") + Date.now();
const url = require("node:url").pathToFileURL(
  path.resolve("dist/index.html"),
).href;
fs.mkdirSync(root, { recursive: true });
console.log(root);
async function record(browser, id, mode, attempt = 1) {
  const folder = capture ? root + "/" + id + "-" + attempt : root;
  fs.mkdirSync(folder, { recursive: true });
  const stem = folder + "/" + id;
  const speed = capture && id !== "poker" ? "fast" : "normal";
  const touch = process.env.P5_VIEW === "landscape";
  const viewport = touch
    ? { width: 892, height: 412 }
    : { width: 1280, height: 800 };
  const context = await browser.newContext({
    offline: true,
    hasTouch: touch,
    isMobile: touch,
    viewport,
    recordVideo: capture ? undefined : { dir: folder, size: viewport },
  });
  const p = await context.newPage(),
    video = p.video(),
    recorder = await capture?.watch(p),
    sha256 = htmlHash(),
    warnings = [],
    errors = [];
  p.setDefaultTimeout(8500);
  p.on("pageerror", (e) => errors.push(e.stack));
  p.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
    if (m.type() === "warning") warnings.push(m.text());
  });
  p.on("request", (r) => {
    if (/^https?:/.test(r.url())) errors.push(r.url());
  });
  const click = (c, k) =>
    p
      .locator(
        '[data-cmd="' + c + '"]' + (k != null ? '[data-arg="' + k + '"]' : ""),
      )
      .first()
      [touch ? "tap" : "click"]();
  const snap = (k) =>
    p.screenshot({
      path: stem + (attempt > 1 && !capture ? "-" + attempt : "") + "-" + k + ".png",
    });
  const cutoff = Date.now() + 260000;
  let moves = 0,
    note,
    claimed = false,
    raised = false;
  try {
    // Passive observation only. No injected game state, clock or RNG changes.
    await p.addInitScript(observe);
    await p.goto(url);
    if (capture) {
      await p.locator(".lobby").waitFor();
      assert.equal(p.url().split("#")[0], url);
      assert.match(await p.title(), /闲局/);
      await recorder.start();
      await p.waitForTimeout(500);
      await snap("lobby");
      await click("settings");
      await click("speed", 120);
      await click("motion", speed);
      await p.waitForTimeout(420);
      await snap("settings");
      assert.equal(await p.locator("dialog[open] [data-volume]").count(), 3);
      await click("close");
    }
    await p.waitForTimeout(600);
    await click("enter", id);
    await p.waitForTimeout(450);
    await click("start", mode);
    await p.locator(".table." + id).waitFor();
    assert.equal(await p.locator("body").getAttribute("data-motion"), speed);
    await p.waitForTimeout(800);
    if (id !== "mah") await snap("deal");
    while (Date.now() < cutoff) {
      await p.waitForFunction(
        () =>
          document.querySelector("dialog[open]") ||
          document.querySelector(".bottom[aria-busy=false] button:enabled"),
        null,
        { timeout: 55000 },
      );
      if (await p.locator("dialog[open]").count()) break;
      const available = await p
        .locator(".bottom button:enabled")
        .evaluateAll((bs) => bs.map((b) => [b.dataset.cmd, b.dataset.arg]));
      const has = (k) => available.some(([c]) => c === k);
      if (!moves) await snap("table");
      if (capture && moves === 1 && id === "dd") await snap("twenty");
      if (capture && moves === 8 && id === "mah") await snap("river");
      await p.waitForTimeout(350);
      if (has("respond")) {
        const ron = available.find((x) => x[1] === "ron");
        const call = available.find((x) => x[1] !== "pass");
        if (ron) await click("respond", "ron");
        else if (call && !claimed) {
          await click("respond", call[1]);
          claimed = true;
        } else await click("respond", "pass");
      } else if (has("tsumo")) await click("tsumo");
      else if (has("bid")) await click("bid", 3);
      else if (has("call")) {
        if (!raised && has("raisePanel")) {
          await click("raisePanel");
          await p.waitForTimeout(350);
          await click("confirm");
          raised = true;
        } else await click("call");
      } else {
        await click("hint");
        await p.waitForTimeout(390);
        await p.locator(".bottom[aria-busy=false]").waitFor();
        if (id === "dd") {
          if (await p.locator("[data-cmd=play]").isEnabled())
            await click("play");
          else await click("pass");
        } else {
          if (await p.locator("[data-cmd=riichi]:enabled").count())
            await click("riichi");
          else if (await p.locator("[data-cmd=discard]:enabled").count())
            await click("discard");
          else if (has("ankan")) await click("ankan");
          else if (has("kakan")) await click("kakan");
          else if (has("abort")) await click("abort");
          else throw Error("no legal hint selection");
        }
      }
      moves++;
      if (moves === 2 || moves === 6) {
        await p.waitForTimeout(350);
        await snap("reach" + moves);
      }
      if (moves === 4) {
        await p.waitForTimeout(900);
        await snap("middle");
      }
    }
    await p.getByText("本局结算", { exact: true }).waitFor();
    await p.waitForTimeout(1700);
    await snap("result");
    note = await p.evaluate(() => ({
      ...motionStats,
      board: document.querySelectorAll(".piece.board").length,
      result: document.querySelector("dialog").innerText,
    }));
    console.log(
      id,
      moves,
      note.events,
      note.humans,
      note.board,
      note.hiddenViolations,
    );
    note.warnings = warnings;
    note.offline = true;
    if (capture) note.media = await recorder.stop(stem);
    note.sha256 = sha256;
    note.chromium = browser.version();
    note.motion = await p.locator("body").getAttribute("data-motion");
    assert.equal(note.motion, speed);
    assert.equal(htmlHash(), sha256, "dist changed during play");
    assert.ok(
      moves > 0 && note.humans === 0 && note.events.result && note.events.deal,
    );

    assert.equal(note.hiddenViolations, 0);
    verifyMotion(id, note);
    assert.deepEqual(errors, []);
  } catch (e) {
    console.log(
      id,
      errors,
      await p
        .locator("body")
        .innerText()
        .catch(() => ""),
    );
    fs.writeFileSync(
      folder + "/" + id + "-error.json",
      JSON.stringify({ id, mode, attempt, sha256, note, errors, error: e.stack }, null, 2),
    );
    await snap("error");
    throw e;
  } finally {
    await context.close();
  }
  const report = JSON.stringify(
    { id, mode, viewport, touch, attempt, moves, errors, ...note },
    null,
    2,
  );
  fs.writeFileSync(stem + ".json", report);
  if (id === "poker" && note.board !== 5 && attempt < 5) {
    if (!capture) {
      fs.renameSync(stem + ".json", stem + "-short-" + attempt + ".json");
      fs.renameSync(
        await video.path(),
        folder + "/" + id + "-short-" + attempt + ".webm",
      );
    }
    return record(browser, id, mode, attempt + 1);
  }
  if (id === "poker") assert.equal(note.board, 5);
  assert.ok(fs.statSync(capture ? stem + ".mp4" : await video.path()).size > 0);
  if (!capture) fs.renameSync(await video.path(), folder + "/" + id + ".webm");
}
function htmlHash() {
  if (capture) return capture.htmlHash();
  return require("node:crypto")
    .createHash("sha256")
    .update(fs.readFileSync("dist/index.html"))
    .digest("hex");
}
(async () => {
  const b = await chromium.launch({ channel: "chromium" });
  try {
    for (const [id, mode] of [
      ["poker", 6],
      ["dd", 0],
      ["mah", 4],
    ])
      if (!process.argv[2] || process.argv[2] === id) await record(b, id, mode);
  } finally {
    await b.close();
  }
})();
