"use strict";
// node qa/release-site.js https://play.thewyj.uk evidence/<new-directory> [dist]
// Or use "local" for a loopback-only serve.js rehearsal. All profiles are new.
// No deck, clocks, requests, IndexedDB values, SW, or responses are substituted.
const { chromium } = require("playwright");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const [target, destination, dist = "dist"] = process.argv.slice(2);
assert.ok(
  target && destination,
  "Expected origin (or local) and a new evidence directory",
);
const local = target === "local";
const out = path.resolve(destination);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.mkdirSync(out);
const report = {
  started: new Date(),
  commit: execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim(),
  dirty:
    execFileSync("git", ["status", "--porcelain"], { encoding: "utf8" }).trim()
      .length > 0,
  scope: local ? "loopback" : "HTTPS",
  limitations: [
    "Chromium desktop and touch emulation only",
    "Web Audio signal, not speaker or listening acceptance",
    "Same-version update check. See local upgrade fixtures for a version change.",
  ],
  screens: [],
  assets: {},
  requests: [],
  warnings: [],
  errors: [],
  routes: [],
  games: [],
  pwa: {},
};
const save = () =>
  fs.writeFileSync(
    path.join(out, "report.json"),
    JSON.stringify(report, null, 2),
  );
const hash = (b) => createHash("sha256").update(b).digest("hex");
const file = (route) =>
  fs.readFileSync(
    path.resolve(dist, route === "/" ? "index.html" : route.slice(1)),
  );
const assets = [
  "/",
  "/sw.js",
  "/manifest.webmanifest",
  "/icon-192.png",
  "/icon-512.png",
  "/LICENSE-majiang.txt",
];
const routes = ["/mahjong", "/poker", "/landlord", "/help", "/settings"];
// Only the background guest/XP calls are expected during a solo game.
// Never write their payloads, credentials or response bodies to evidence.
const background = ["/api/session", "/api/profile", "/api/settle"];
const cache = file("/sw.js")
  .toString()
  .match(/const key = "(xianju-[0-9a-f]+)"/)[1];
const modes = [
  ["poker", "cash", 2, "休闲桌"],
  ["poker", "tournament", 6, "淘汰赛"],
  ["dd", "bid", 0, "叫分"],
  ["dd", "rob", 1, "抢地主"],
  ["mah", "east", 4, "东风战"],
  ["mah", "south", 8, "半庄战"],
];
let base, context, page, profile, server, disconnected;
async function setOffline(value) {
  // A real online event starts an asynchronous account reconciliation.
  // Let it finish before the test deliberately navigates away or uninstalls.
  const response =
    !local &&
    !value &&
    page.waitForResponse(
      (r) =>
        background.includes(new URL(r.url()).pathname) && r.status() === 200,
    );
  await context.setOffline(value);
  disconnected = value;
  if (response) {
    await (await response).finished();
    await page.waitForLoadState("networkidle");
  }
}

function observe() {
  const state = (window.siteQA = {
    workers: 0,
    replies: 0,
    terminated: 0,
    peaks: [],
  });
  const WorkerClass = window.Worker;
  window.Worker = class extends WorkerClass {
    constructor(...args) {
      super(...args);
      if (String(args[0]).startsWith("blob:")) state.workers++;
      this.addEventListener("message", ({ data }) => {
        if (data?.action && Number.isInteger(data.ticket)) state.replies++;
      });
    }
    terminate() {
      state.terminated++;
      return super.terminate();
    }
  };
  // Listen in parallel to the app's fx, voice and music output gains.
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (dest, ...rest) {
    const output = connect.call(this, dest, ...rest);
    if (this instanceof GainNode && dest === this.context.destination) {
      const index = state.peaks.push(0) - 1;
      const analyser = this.context.createAnalyser();
      connect.call(this, analyser);
      const data = new Float32Array(analyser.fftSize);
      setInterval(() => {
        if (state.peaks[index] > 0.01) return;
        analyser.getFloatTimeDomainData(data);
        for (const v of data)
          state.peaks[index] = Math.max(state.peaks[index], Math.abs(v));
      }, 16);
    }
    return output;
  };
}

const visible = (s) => page.locator(s).first().waitFor();
const touch = () => page.viewportSize().width < 1000;
async function click(cmd, arg, scope = "main") {
  const b = page
    .locator(
      scope +
        ' button[data-cmd="' +
        cmd +
        '"]' +
        (arg === undefined ? "" : '[data-arg="' + arg + '"]') +
        ":enabled:visible",
    )
    .first();
  await (touch() ? b.tap() : b.click());
}
const modal = (cmd, arg) => click(cmd, arg, "dialog[open]");
async function shot(label) {
  assert.equal(
    await page.locator(".save-note").count(),
    0,
    "storage or SW warning",
  );
  const metrics = await page.evaluate(() => ({
    width: innerWidth,
    height: innerHeight,
    scrollWidth: document.documentElement.scrollWidth,
    badControls: [...document.querySelectorAll(".table .bottom button:enabled")]
      .filter((b) => {
        const r = b.getBoundingClientRect();
        return (
          r.x < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1
        );
      })
      .map((b) => b.dataset.cmd),
  }));
  const name = label + ".png";
  await page.screenshot({ path: path.join(out, name) });
  report.screens.push({ name, ...metrics });
  assert.ok(
    metrics.scrollWidth <= metrics.width + 1,
    label + " horizontal overflow",
  );
  assert.deepEqual(metrics.badControls, [], label + " table controls");
  save();
}

async function launch({ mobile = false, offline = false } = {}) {
  context = await chromium.launchPersistentContext(profile, {
    channel: "chromium",
    offline,
    isMobile: mobile,
    hasTouch: mobile,
    viewport: mobile
      ? { width: 892, height: 412 }
      : { width: 1366, height: 768 },
    deviceScaleFactor: 1,
    locale: "zh-CN",
  });
  report.browser = context.browser().version();
  context.setDefaultTimeout(30000);
  context.setDefaultNavigationTimeout(60000);
  await context.addInitScript(observe);
  disconnected = offline;
  context.on("weberror", (e) => report.errors.push(e.error().message));
  context.on("console", (m) => {
    if (m.type() === "error") report.errors.push(m.text());
    if (m.type() === "warning") report.warnings.push(m.text());
  });
  context.on("request", (r) => {
    if (!/^https?:/.test(r.url())) return;
    const u = new URL(r.url());
    const row = { method: r.method(), path: u.pathname, offline: disconnected };
    report.requests.push(row);
    if (
      !local &&
      u.origin === base &&
      !u.search &&
      r.method() === "POST" &&
      background.includes(u.pathname)
    )
      return;
    if (
      u.origin !== base ||
      u.search ||
      ![...assets, ...routes].includes(u.pathname) ||
      r.method() !== "GET" ||
      r.postDataBuffer() != null
    )
      report.errors.push(
        "Unexpected traffic: " + r.method() + " " + u.origin + u.pathname,
      );
  });
  context.on("requestfailed", (r) =>
    report.errors.push(
      new URL(r.url()).pathname + " " + r.failure()?.errorText,
    ),
  );
  context.on("response", (r) => {
    const pathname = new URL(r.url()).pathname;
    if (
      background.includes(pathname) &&
      (r.fromServiceWorker() || !/no-store/i.test(r.headers()["cache-control"]))
    )
      report.errors.push("Private response cache policy: " + pathname);
    if (r.status() >= 400) report.errors.push(r.status() + " " + pathname);
  });
  page = context.pages()[0];
}

async function assetsCheck() {
  for (const route of assets) {
    const r = await context.request.get(base + route, {
      maxRedirects: 0,
      timeout: 60000,
    });
    const headers = r.headers();
    const row = (report.assets[route] = {
      status: r.status(),
      sha256: hash(await r.body()),
      expected: hash(file(route)),
      headers: Object.fromEntries(
        Object.entries(headers).filter(([k]) =>
          [
            "cache-control",
            "content-type",
            "x-content-type-options",
            "referrer-policy",
            "content-security-policy",
            "etag",
            "strict-transport-security",
            "cf-cache-status",
          ].includes(k),
        ),
      ),
    });
    assert.equal(r.status(), 200, route);
    assert.equal(row.sha256, row.expected, "asset mismatch: " + route);
    if (!local) {
      assert.equal(headers["x-content-type-options"], "nosniff", route);
      assert.equal(headers["referrer-policy"], "no-referrer", route);
    }
    if (route === "/sw.js")
      assert.match(headers["cache-control"], /no-cache|no-store|max-age=0/);
    await r.dispose();
    save();
  }
}

async function navigation(route, sw, reload = false) {
  const r = await (reload ? page.reload() : page.goto(base + route));
  // Let Chromium finish loading the manifest and icons before a forced
  // network refresh. Report every failed or cancelled request.
  if (!sw || (!local && !disconnected))
    await page.waitForLoadState("networkidle");
  const row = {
    route,
    offline: disconnected,
    reload,
    status: r.status(),
    sw: r.fromServiceWorker(),
    sha256: hash(await r.body()),
  };
  report.routes.push(row);
  assert.equal(row.status, 200);
  assert.equal(r.url(), base + route);
  assert.equal(row.sw, sw);
  assert.equal(row.sha256, report.assets["/"].sha256);
  assert.equal(await page.title(), "Round 闲局");
  assert.equal(await page.evaluate(() => navigator.onLine), !disconnected);
  const dialog =
    route === "/settings" || route === "/help" ? route.slice(1) : "setup";
  await visible(
    route === "/" ? ".lobby" : "dialog[open][data-page=" + dialog + "]",
  );
  if (!local && !sw && route === "/") {
    report.tls = await r.securityDetails();
    assert.ok(report.tls && report.tls.validTo > Date.now() / 1000);
  }
}

async function cacheCheck() {
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, {
    timeout: 60000,
  });
  const snapshot = await page.evaluate(async () => {
    const names = await caches.keys(),
      entries = {};
    for (const key of names) {
      const c = await caches.open(key);
      for (const req of await c.keys()) {
        const res = await c.match(req);
        const bytes = await crypto.subtle.digest(
          "SHA-256",
          await res.arrayBuffer(),
        );
        entries[new URL(req.url).pathname] = Array.from(
          new Uint8Array(bytes),
          (v) => v.toString(16).padStart(2, "0"),
        ).join("");
      }
    }
    return {
      names,
      entries,
      controller: navigator.serviceWorker.controller.scriptURL,
    };
  });
  assert.deepEqual(snapshot.names, [cache]);
  assert.equal(snapshot.controller, base + "/sw.js");
  assert.deepEqual(
    snapshot.entries,
    Object.fromEntries(
      assets
        .filter((r) => r !== "/sw.js")
        .map((r) => [r, report.assets[r].sha256]),
    ),
  );
  return snapshot;
}

async function direct() {
  const cd = await context.newCDPSession(page);
  await cd.send("Network.enable");
  await cd.send("Network.setBypassServiceWorker", { bypass: true });
  await cd.send("Network.setCacheDisabled", { cacheDisabled: true });
  await navigation("/", false);
  await shot("desktop-lobby");
  assert.equal(await page.locator(".brand").innerText(), "Round 闲局");
  assert.equal(
    await page.locator('link[rel="apple-touch-icon"]').getAttribute("href"),
    "/icon-192.png",
  );
  report.csp = await page
    .locator('meta[http-equiv="Content-Security-Policy"]')
    .getAttribute("content");
  assert.ok(
    report.csp.includes("default-src 'none'") &&
      report.csp.includes("connect-src 'self'") &&
      report.csp.includes("worker-src 'self' blob:"),
  );
  report.pwa.initial = await cacheCheck();
  for (const route of routes) {
    await navigation(route, false);
    await navigation(route, false, true);
  }
  await cd.send("Network.setBypassServiceWorker", { bypass: false });
  await cd.detach();
  await setOffline(true);
  for (const route of [...routes, "/"]) await navigation(route, true);
  await setOffline(false);
  await navigation("/", true);
  const cdp = await context.newCDPSession(page);
  report.pwa.manifest = (await cdp.send("Page.getAppManifest")).url;
  assert.equal(report.pwa.manifest, base + "/manifest.webmanifest");
  report.pwa.installability = (
    await cdp.send("Page.getInstallabilityErrors")
  ).installabilityErrors;
  assert.deepEqual(report.pwa.installability, []);
  await cdp.detach();
}

async function install() {
  const cdp = await context.browser().newBrowserCDPSession();
  const app = { manifestId: base + "/" };
  await cdp.send("PWA.install", {
    ...app,
    installUrlOrBundleUrl: app.manifestId,
  });
  report.pwa.installed = true;
  try {
    report.pwa.osState = await cdp.send("PWA.getOsAppState", app);
    // Make the isolated profile's window preference explicit. Headless Chromium
    // may launch an installed app in a regular browser tab by default.
    await cdp.send("PWA.changeAppUserSettings", {
      ...app,
      displayMode: "standalone",
    });
    report.pwa.windowPreference = "standalone";
    const previous = page;
    const opened = context.waitForEvent("page");
    await cdp.send("PWA.launch", app);
    page = await opened;
    await visible(".lobby");
    assert.equal(page.url(), app.manifestId);
    report.pwa.standalone = await page.evaluate(
      () => matchMedia("(display-mode: standalone)").matches,
    );
    await shot("installed");
    assert.equal(report.pwa.standalone, true);
    await page.waitForLoadState("networkidle");
    await setOffline(true);
    await navigation("/", true, true);
    report.pwa.offlineReload = true;
    await setOffline(false);
    page = previous;
  } finally {
    await cdp.send("PWA.uninstall", app);
    report.pwa.uninstalled = true;
    await cdp.detach();
  }
  await page.bringToFront();
  await page.waitForLoadState("networkidle");
  save();
}

// Only compare stored slots, revisions and opaque checksums, never private hands.
async function audit() {
  return page.evaluate(async () => {
    const read = (r) =>
      new Promise((resolve, reject) => {
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
    const db = await read(indexedDB.open("xianju.p4"));
    try {
      const tx = db.transaction(
        ["active", "results", "history", "preferences"],
        "readonly",
      );
      const [slots, active, results, history, prefs] = await Promise.all([
        read(tx.objectStore("active").getAllKeys()),
        ...["active", "results", "history", "preferences"].map((s) =>
          read(tx.objectStore(s).getAll()),
        ),
      ]);
      return {
        slots,
        revisions: active.map((row) => row.current.revision),
        results: results.map((row) => row.digest),
        history: history.map((row) => row.digest),
        prefs: prefs.map((row) => row.digest),
      };
    } finally {
      db.close();
    }
  });
}

async function tutorials() {
  const before = await audit();
  for (const id of ["poker", "mah", "dd"]) {
    await click("help");
    await modal("learn", id);
    await visible('.learn[data-lesson="0"][data-phase=explain]');
    await page.locator("[data-learn=next]").click();
    await visible(".learn[data-phase=demo] [data-learn=next]:enabled");
    await shot("lesson-" + id);
    await page.locator("[data-learn=next]").click();
    await visible(".learn[data-phase=follow]");
    await page.locator("[data-learn=exit]").click();
    await visible(".lobby");
  }
  assert.deepEqual(await audit(), before);
  report.tutorials =
    "Three first lessons through guided step, no game record changes";
}

async function records() {
  await click("records");
  await modal("stats");
  await visible(
    '.stat-line[data-game=poker][data-mode=cash][data-unit=hand][data-count="1"]',
  );
  await shot("stats");
  await modal("records");
  await modal("history");
  for (const view of ["self", "public"]) {
    await modal("perspective", view);
    await visible("dialog .on[data-arg=" + view + "]");
    await page.locator("dialog .review-nav input").press("Home");
    await visible('dialog .review-nav input[value="0"]');
    assert.equal(
      await page.locator('dialog .review-seat[data-seat="0"] .card').count(),
      view === "self" ? 2 : 0,
    );
    await shot("replay-" + view);
    await modal("frame", 1);
    await visible('dialog .review-nav input[value="1"]');
  }
  await modal("close");
  report.history =
    "One completed cash hand, stats, frame 0/1, self/public 2/0 cards";
}

const turn =
  ".bottom[aria-busy=false] button:enabled,dialog[open][data-page=result]";
const has = (cmd) =>
  page
    .locator(".bottom [data-cmd=" + cmd + "]:enabled")
    .first()
    .isVisible();
const signal = () => page.evaluate(() => window.siteQA);
async function move(game) {
  if (game === "poker") return click("call");
  if (await has("bid")) {
    await page
      .locator(".bottom [data-cmd=bid]:enabled")
      .last()
      [touch() ? "tap" : "click"]();
    return;
  }
  if (await has("respond")) {
    await page
      .locator(".bottom [data-cmd=respond]:enabled")
      .last()
      [touch() ? "tap" : "click"]();
    return;
  }
  for (const cmd of ["tsumo", "ankan", "kakan"])
    if (await has(cmd)) return click(cmd);
  await click("hint");
  await visible(".bottom[aria-busy=false]");
  for (const cmd of ["play", "pass", "riichi", "discard", "abort"])
    if (await has(cmd)) return click(cmd);
  throw Error("No legal move after hint");
}

async function game([id, mode, n, title], replace = false) {
  console.log("Opening", id, mode);
  const mobile = touch(),
    key = (mobile ? "touch-" : "desktop-") + mode;
  await navigation("/", true, true);
  await click("enter", id);
  if (replace) {
    await visible(".table");
    if (await page.locator("dialog[open][data-page=result]").isVisible())
      await modal("close");
    await click("settings");
    await modal("reset");
  }
  if (id === "poker") await modal("format", mode);
  if (id !== "poker")
    assert.ok(
      (
        await page
          .locator('dialog[open] [data-cmd=start][data-arg="' + n + '"]')
          .innerText()
      ).includes(title),
    );
  await modal("start", n);
  if (replace && id !== "poker") await modal("replaceYes");
  await visible(".table." + id + " .bottom[aria-busy=false]");
  // Landscape mahjong keeps its mode in the DOM but hides the header span.
  // Check the visible setup label above as well as the actual table mode.
  const header = page.locator(".table header");
  await visible(".table header strong");
  await visible(".table header .table-brand");
  assert.ok(
    (mobile && id === "mah"
      ? await header.textContent()
      : await header.innerText()
    ).includes(title),
  );
  if (id === "poker") assert.equal(await page.locator(".pname").count(), n);
  await visible(turn);
  await shot(key);
  if (!mobile && !replace) {
    if (mode === "cash") {
      await click("hint");
      await visible(".bottom[aria-busy=false]");
      await click("fold");
      await visible("dialog[open][data-page=result]");
      await shot("cash-result");
    } else {
      // Force no outcome: play through the UI until an AI reply and an
      // actual call are both observed, including sparse mahjong calls.
      for (let step = 0; step < 48; step++) {
        if (await page.locator("dialog[open]").count()) break;
        await move(id);
        await visible(turn);
        const { peaks, replies } = await signal();
        if (peaks[1] > 0.001 && replies) break;
      }
    }
    await page.waitForFunction(
      () =>
        window.siteQA.replies > 0 &&
        window.siteQA.peaks.length === 3 &&
        window.siteQA.peaks.every((n) => n > 0.001),
    );
  }
  if (mobile && !(await page.locator("dialog[open]").count())) {
    await move(id);
    await visible(turn);
  }
  const before = await signal();
  if (await page.locator("dialog[open]").count()) await modal("home");
  else await click("home");
  await visible(".lobby");
  const after = await signal();
  assert.equal(
    after.workers,
    after.terminated,
    "cancel on settlement or leaving " + key,
  );
  const saved = await audit();
  assert.ok(saved.slots.includes(id === "poker" ? "poker/" + mode : id));
  report.games.push({ key, id, n, before, after, saved });
  if (mode === "cash") await records();
  save();
}

async function resume() {
  await navigation("/", true);
  assert.equal(await page.evaluate(() => navigator.onLine), false);
  report.pwa.coldCache = await cacheCheck();
  report.afterRestart = await audit();
  assert.deepEqual(report.afterRestart, report.beforeRestart);
  for (const id of ["mah", "dd", "poker"]) {
    await click("enter", id);
    await visible(".table." + id);
    await visible(turn);
    await shot("offline-restart-" + id);
    if (id === "poker") {
      assert.match(await page.locator(".table header").innerText(), /淘汰赛/);
      if (await page.locator("dialog[open]").count()) await modal("next");
      await visible(turn);
      await click("hint");
      await visible(".bottom[aria-busy=false]");
      await click("call");
      await visible(turn);
      await page.waitForFunction(() => window.siteQA.replies > 0);
      report.offlinePlay = await signal();
      const now = await audit();
      const index = now.slots.indexOf("poker/tournament");
      assert.ok(
        index >= 0 &&
          now.revisions[index] > report.afterRestart.revisions[index],
      );
    }
    if (await page.locator("dialog[open]").count()) await modal("home");
    else await click("home");
  }
}

async function run() {
  if (local) {
    server = require("../serve");
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    base = "http://127.0.0.1:" + server.address().port;
  } else {
    const url = new URL(target);
    assert.equal(url.protocol, "https:");
    assert.equal(
      url.href,
      url.origin + "/",
      "Supply a bare HTTPS origin without credentials or query",
    );
    base = url.origin;
  }
  report.base = base;
  console.log(base, out);
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "xianju-site-"));
  try {
    profile = path.join(temp, "desktop");
    await launch();
    await assetsCheck();
    await direct();
    await install();
    await click("settings");
    await modal("motion", "fast");
    await modal("speed", 120);
    await modal("close");
    for (const [i, item] of modes.entries()) await game(item, !!(i % 2));
    await tutorials();
    report.beforeRestart = await audit();
    assert.deepEqual(report.beforeRestart.slots, [
      "dd",
      "mah",
      "poker/cash",
      "poker/tournament",
    ]);
    await page.evaluate(async () => {
      await (await navigator.serviceWorker.ready).update();
    });
    await navigation("/", true, true);
    assert.deepEqual(await audit(), report.beforeRestart);
    assert.deepEqual(await cacheCheck(), report.pwa.initial);
    report.pwa.sameVersionUpdate = true;
    await context.close();
    await launch({ offline: true });
    await resume();
    await context.close();
    profile = path.join(temp, "touch");
    await launch({ mobile: true });
    await navigation("/", false);
    await cacheCheck();
    await shot("touch-lobby");
    for (const i of [1, 3, 5]) await game(modes[i]);
    await context.close();
    assert.deepEqual(report.errors, []);
    assert.deepEqual(report.warnings, []);
    report.pass = true;
  } catch (e) {
    if (page && !page.isClosed())
      await page
        .screenshot({ path: path.join(out, "failure.png") })
        .catch(() => {});
    throw e;
  } finally {
    await context?.close();
    if (
      path.dirname(temp) === path.resolve(os.tmpdir()) &&
      path.basename(temp).startsWith("xianju-site-")
    )
      fs.rmSync(temp, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 200,
      });
  }
}
run()
  .catch((e) => {
    process.exitCode = 1;
    report.pass = false;
    report.failure = e.stack;
    console.error(e);
  })
  .finally(() => {
    server?.close();
    report.finished = new Date();
    save();
    console.log(report.pass ? "PASS" : "FAIL", out);
  });
