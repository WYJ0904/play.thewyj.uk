"use strict";
// node tests/r1/films.js [desktop-poker|phone-dd|mah-actions|all] [--deliver]
// Fresh, offline browser profile per take. Every choice comes from displayed
// controls and each random hand is recorded through the actual result dialog.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright");
const { observe, verifyMotion } = require("../../qa/observe");
const { publicActions, verifyActions } = require("./films-audit");
const { watch, sha256 } = require("./films-capture");

const project = path.resolve(__dirname, "../..");
const source = path.join(project, "dist/index.html");
const url = pathToFileURL(source).href;
const output = process.env.XIANJU_EVIDENCE
  ? path.join(process.env.XIANJU_EVIDENCE, "matches")
  : project + "-delivery/matches";
const requested = process.argv[2] || "all";
const deliver = process.argv.includes("--deliver");
const cases = [
  ["desktop-poker", "poker", 6, "normal"],
  ["phone-poker", "poker", 6, "normal"],
  ["desktop-dd", "dd", 0, "normal"],
  ["phone-dd", "dd", 1, "fast"],
  ["desktop-mah", "mah", 4, "fast"],
  ["phone-mah", "mah", 4, "fast"],
  ["mah-actions", "mah", 4, "normal"],
];

// This observer records only publicly presented steps and trusted UI input.
// Capture a separate copy of each mutation, even within one rendering tick.
function journal() {
  const clock = () => (performance.timeOrigin + performance.now()) / 1000;
  const log = (window.presentationAudit = { steps: [], input: [] });
  new MutationObserver((batch) => {
    const arena = document.querySelector(".arena");
    const items = batch.filter((item) => item.target === arena);
    for (const [i, item] of items.entries()) {
      const event = items[i + 1]?.oldValue ?? item.target.dataset.events;
      log.steps.push({
        clock: clock(),
        event,
        announcement: arena.querySelector(".announcement:not([hidden])")
          ?.textContent,
      });
    }
  }).observe(document, {
    subtree: true,
    attributeFilter: ["data-events"],
    attributeOldValue: true,
  });
  document.addEventListener(
    "click",
    (event) => {
      const b = event.target.closest("button");
      if (b)
        log.input.push({
          clock: clock(),
          trusted: event.isTrusted,
          cmd: b.dataset.cmd,
          arg: b.dataset.arg,
          label: b.getAttribute("aria-label") || b.innerText.trim(),
        });
    },
    true,
  );
}

async function record(browser, [name, id, mode, motion], attempt) {
  const phone = name.startsWith("phone"),
    special = name === "mah-actions";
  const dir = path.join(
    process.env.XIANJU_EVIDENCE
      ? path.join(process.env.XIANJU_EVIDENCE, "takes")
      : project + "-qa/films",
    name + "-" + Date.now(),
  );
  const stem = path.join(dir, name);
  fs.mkdirSync(dir, { recursive: true });
  console.log("Recording", name, dir);
  const options = {
    offline: true,
    hasTouch: phone,
    isMobile: phone,
    deviceScaleFactor: phone ? 2 : 1,
    viewport: phone
      ? { width: 892, height: 412 }
      : { width: 1366, height: 768 },
  };
  const context = await browser.newContext(options),
    page = await context.newPage();
  const report = {
    id,
    mode,
    motion,
    attempt,
    opponentDelay: id === "mah" ? 120 : 480,
    options,
    chromium: browser.version(),
    html: "dist/index.html",
    sha256: sha256(source),
    errors: [],
    warnings: [],
    results: [],
    moves: 0,
  };
  page.setDefaultTimeout(14000);
  page.on("pageerror", (e) => report.errors.push(e.stack));
  page.on("console", (m) => {
    if (m.type() === "error") report.errors.push(m.text());
    if (m.type() === "warning") report.warnings.push(m.text());
  });
  page.on("request", (r) => {
    if (/^https?:/.test(r.url())) report.errors.push(r.url());
  });
  const capture = await watch(page);
  const delay = (ms) => page.waitForTimeout(ms);
  const click = async (cmd, arg, scope = "") => {
    const modal = await page.locator("dialog[open]").count();
    const area = scope || (modal ? "dialog[open]" : "main");
    const selector =
      area +
      ' button[data-cmd="' +
      cmd +
      '"]' +
      (arg == null ? "" : '[data-arg="' + arg + '"]') +
      ":enabled:visible";
    await page.locator(selector).first()[phone ? "tap" : "click"]();
  };
  async function snap(label) {
    await page.screenshot({ path: stem + "-" + label + ".png" });
  }
  const controls = () =>
    page
      .locator(".bottom[aria-busy=false] button:enabled")
      .evaluateAll((nodes) =>
        nodes.map((b) => ({
          cmd: b.dataset.cmd,
          arg: b.dataset.arg,
          text: b.innerText,
        })),
      );
  async function play(hand) {
    let raised = false,
      claims = 0,
      selected = false,
      decisions = 0;
    const deadline = Date.now() + 300000;
    while (Date.now() < deadline) {
      await page.waitForFunction(
        () =>
          document.querySelector(
            "dialog[open],.bottom[aria-busy=false] button:enabled",
          ),
        null,
        { timeout: 60000 },
      );
      if (await page.locator("dialog[open]").count()) {
        await page.locator("dialog[data-page=result][open]").waitFor();
        await delay(1800);
        const text = await page.locator("dialog").innerText();
        report.results.push({
          hand,
          decisions,
          text,
          board: await page.locator(".piece.board").count(),
        });
        await snap("settle" + hand);
        return;
      }
      const offered = await controls();
      const has = (cmd) => offered.some((o) => o.cmd === cmd);
      if (!decisions) await snap("table" + hand);
      if (decisions === 6) await snap("middle" + hand);
      await delay(430);
      if (has("respond")) {
        const winning = offered.find((o) => o.arg === "ron");
        const kan = offered.find((o) => o.text.includes("杠"));
        const meld = offered.find((o) => o.arg !== "pass");
        const choice =
          winning ||
          kan ||
          (((special && hand === 1) || (phone && claims === 0)) && meld);
        if (choice) claims++;
        await click("respond", choice ? choice.arg : "pass");
      } else if (has("tsumo")) await click("tsumo");
      else if (has("ankan")) await click("ankan");
      else if (has("kakan")) await click("kakan");
      else if (has("bid")) await click("bid", mode === 1 ? 1 : 3);
      else if (has("call")) {
        if (!raised && has("raisePanel")) {
          await click("raisePanel");
          await delay(650);
          await snap("raise");
          await click("confirm");
          raised = true;
        } else await click("call");
      } else {
        assert.ok(has("hint"), JSON.stringify(offered));
        if (id === "dd" && !selected) {
          // Try one actual card first, then cancel and use the visible hint.
          // The center of a fanned card may be covered by its neighbor.
          // Use the visible rank corner and verify this exact card lifts.
          const corner = page
            .locator(".arena button.hand:enabled .card b")
            .last();
          const selectedId = await corner.evaluate(
            (el) => el.closest("button").dataset.arg,
          );
          await corner[phone ? "tap" : "click"]();
          await page
            .locator(
              '.arena button.hand[aria-pressed=true][data-arg="' +
                selectedId +
                '"]',
            )
            .waitFor();
          await delay(400);
          await click("clear");
          await delay(330);
          selected = true;
        }
        await click("hint");
        await page.locator(".bottom[aria-busy=false]").waitFor();
        await delay(425);
        const after = await controls(),
          can = (cmd) => after.some((o) => o.cmd === cmd);
        if (id === "dd") await click(can("play") ? "play" : "pass");
        else if (can("riichi")) await click("riichi");
        else if (can("discard")) await click("discard");
        else if (can("abort")) await click("abort");
        else
          throw Error("No allowed move after hint: " + JSON.stringify(after));
      }
      report.moves++;
      decisions++;
    }
    throw Error("Timeout reaching game settlement");
  }
  try {
    await page.addInitScript(observe);
    await page.addInitScript(journal);
    await page.goto(url);
    await page.locator(".lobby").waitFor();
    assert.equal(page.url().split("#")[0], url);
    assert.match(await page.title(), /闲局/);
    await capture.start();
    await delay(900);
    await click("settings");
    await delay(400);
    await click("speed", report.opponentDelay);
    await click("motion", motion);
    await delay(530);
    assert.equal(await page.locator("dialog[open] [data-volume]").count(), 3);
    await click("close");
    await delay(550);
    await click("enter", id);
    if (phone && id === "poker") {
      await delay(430);
      await click("format", "tournament");
    }
    await delay(750);
    await click("start", mode);
    await page.locator(".table." + id).waitFor();
    await play(1);
    if (special) {
      await click("next");
      await page.locator("dialog[open]").waitFor({ state: "hidden" });
      await play(2);
    }
    Object.assign(
      report,
      await page.evaluate(() => ({ ...motionStats, ...presentationAudit })),
    );
    report.motionObserved = await page
      .locator("body")
      .getAttribute("data-motion");
    report.actions = await page.evaluate(publicActions);
    const media = await capture.stop(stem);
    for (const item of [...report.input, ...report.steps]) {
      item.at = +(item.clock - media.origin).toFixed(3);
      delete item.clock;
    }
    report.duration = +media.streams[0].duration;
    report.played = media.played;
    report.fileSha256 = media.sha256;
    report.maxCueSkew = media.maxCueSkew;
    assert.equal(
      report.sha256,
      sha256(source),
      "Offline build changed during capture",
    );
    assert.equal(report.motionObserved, motion);
    assert.ok(report.moves > 0 && report.events.result && report.events.deal);
    assert.ok(report.input.length > 0 && report.input.every((b) => b.trusted));
    assert.equal(report.results.length, special ? 2 : 1);
    assert.deepEqual(report.errors, []);
    verifyMotion(id, report);
    verifyActions(report, media);
    if (id === "poker")
      assert.equal(report.results[0].board, 5, "No river this hand");
    if (special)
      assert.ok(
        report.events.meld || report.events.riichi || report.events.addedkan,
        "No claims or riichi this take",
      );
    if (deliver) {
      assert.ok(
        Object.keys(media.played).some((k) => k.startsWith("fx/")),
        "No new physical FX",
      );
      assert.ok(
        Object.keys(media.played).some((k) =>
          (id === "mah" ? /^ja\// : /^zh[04]\//).test(k),
        ),
        "No new voices",
      );
    }
    report.pass = true;
    fs.writeFileSync(stem + ".json", JSON.stringify(report, null, 2));
    if (deliver) {
      fs.mkdirSync(output, { recursive: true });
      for (const ext of [".mp4", ".media.json", ".json"])
        fs.copyFileSync(
          stem + ext,
          path.join(output, name + ext),
          fs.constants.COPYFILE_EXCL,
        );
      assert.equal(sha256(path.join(output, name + ".mp4")), media.sha256);
    }
    console.log(
      name,
      report.duration,
      report.events,
      report.moves,
      media.maxCueSkew,
      media.played,
    );
  } catch (error) {
    report.pass = false;
    report.failure = error.stack;
    report.body = await page
      .locator("body")
      .innerText()
      .catch(() => "");
    fs.writeFileSync(stem + "-error.json", JSON.stringify(report, null, 2));
    await snap("error").catch(() => {});
    throw error;
  } finally {
    await context.close();
  }
}

(async () => {
  const chosen = cases.filter(
    ([name]) => requested === "all" || name === requested,
  );
  assert.ok(chosen.length, "Unknown capture name");
  const browser = await chromium.launch({ channel: "chromium" });
  try {
    for (const c of chosen)
      for (let i = 1; i <= 5; i++) {
        try {
          await record(browser, c, i);
          break;
        } catch (error) {
          if (
            i === 5 ||
            !/No river this hand|No claims or riichi|No new voices/.test(
              error.message,
            )
          )
            throw error;
          console.log("Retrying with a fresh random hand:", error.message);
        }
      }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.stack);
  process.exitCode = 1;
});
