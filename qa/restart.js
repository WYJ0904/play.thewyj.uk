"use strict";
// Use a new process profile. No application hooks, injected checkpoints,
// hidden-card inspection or writing to existing profiles.
const a = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { createHash } = require("node:crypto");
const { chromium } = require("playwright");
const { input } = require("./web");
const app = require("../serve");
const sha = (data) => createHash("sha256").update(data).digest("hex");
const previous = process.env.P5_PREVIOUS_DIST;
const types = {
  "index.html": "text/html; charset=utf-8",
  "sw.js": "application/javascript",
  "manifest.webmanifest": "application/manifest+json",
  "LICENSE-majiang.txt": "text/plain",
  "icon-192.png": "image/png",
  "icon-512.png": "image/png",
};
function build(dir) {
  const bytes = {};
  for (const key in types) bytes[key] = fs.readFileSync(path.join(dir, key));
  return bytes;
}
const old = build(previous || "dist"),
  current = build("dist");
if (previous) {
  a.equal(
    sha(old["index.html"]),
    "bff0180656c7b33878900ae31dcfcabb79d6ef5884cbf2fef364d5535885e4d0",
  );
  a.equal(
    sha(old["sw.js"]),
    "c1949636562d437c88455e3f470b317e119559316311faab8ff365b284c7cafc",
  );
  a.notEqual(sha(old["index.html"]), sha(current["index.html"]));
} else {
  // A checkout without the prior delivery can only test synthetic SW rollover.
  old["sw.js"] = Buffer.from(
    old["sw.js"].toString().replace(/xianju-[a-f0-9]{16}/, "xianju-synthetic"),
  );
}
const report = {
  baseline: previous ? "70aadb9" : "synthetic-worker",
  before: sha(old["index.html"]),
  after: sha(current["index.html"]),
  steps: [],
  errors: [],
  requests: [],
};
fs.mkdirSync("evidence", { recursive: true });
const save = () =>
  fs.writeFileSync("evidence/restart.json", JSON.stringify(report, null, 2));
let stage = "previous";
const server = require("node:http").createServer((req, res) => {
  report.requests.push([stage, req.method, req.url]);
  const key = req.url.slice(1) || "index.html";
  if (stage === "previous" && Object.hasOwn(types, key)) {
    res.writeHead(200, {
      "Content-Type": types[key],
      "Cache-Control": "no-store",
    });
    res.end(old[key]);
  } else if (stage === "failure" && key === "icon-512.png") {
    // A single invalid icon must not activate a partially installed release.
    res.writeHead(200, {
      "Content-Type": types[key],
      "Cache-Control": "no-store",
    });
    res.end(current[key].subarray(0, 15));
  } else app.emit("request", req, res);
});
const prefs = { effects: "68", voice: "75", music: "32" };
const games = [
  ["mah", 4, "/mahjong", 14],
  ["poker", 2, "/poker", 2],
  ["dd", 0, "/landlord", 20],
];
const ready = (p) =>
  p.locator(".bottom[aria-busy=false] [data-cmd=hint]:enabled").waitFor();
async function snapshot(p, id, count) {
  await ready(p);
  const state = await p.evaluate(async (id) => {
    const record = await new Promise((resolve, reject) => {
      const request = indexedDB.open("xianju.p4");
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const q = db
          .transaction("active")
          .objectStore("active")
          .get(id === "poker" ? "poker/cash" : id);
        q.onsuccess = () => resolve(q.result.current.checksum);
        q.onerror = () => reject(q.error);
        db.close();
      };
    });
    return {
      record,
      hand: [...document.querySelectorAll('.piece.hand[data-seat="0"]')]
        .map((x) => [
          x.dataset.arg,
          x.textContent,
          x.getAttribute("aria-label"),
        ])
        .sort(),
      actions: [...document.querySelectorAll(".bottom button:enabled")].map(
        (x) => x.textContent,
      ),
      mode: document.querySelector("main header").textContent,
    };
  }, id);
  a.equal(state.hand.length, count, id + " visible hand");
  a.ok(Number.isInteger(state.record));
  a.ok(state.actions.length > 0);
  return sha(JSON.stringify(state));
}
async function update(p) {
  return p.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    const old = reg.active;
    const state = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error("update timeout")), 15000);
      reg.onupdatefound = () => {
        const worker = reg.installing;
        worker.onstatechange = () => {
          if (["installed", "redundant"].includes(worker.state)) {
            clearTimeout(timer);
            resolve(worker.state);
          }
        };
      };
    });
    await reg.update();
    return [await state, reg.active === old, old.state];
  });
}
async function main() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "xianju-restart-"));
  let ctx;
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const origin = "http://127.0.0.1:" + server.address().port;
  report.origin = origin;
  async function launch(offline) {
    ctx = await chromium.launchPersistentContext(profile, {
      channel: "chromium",
      headless: true,
      offline,
      viewport: { width: 1280, height: 800 },
    });
    report.browser = ctx.browser().version();
    ctx.setDefaultTimeout(15000);

    ctx.on("weberror", (e) => report.errors.push(e.error().stack));
    ctx.on("console", (m) => {
      if (m.type() === "error") report.errors.push(m.text());
    });
    ctx.on("request", (r) => {
      if (
        r.method() !== "GET" ||
        (/^https?:/.test(r.url()) && new URL(r.url()).origin !== origin)
      )
        report.errors.push(r.method() + " " + r.url());
    });
    return ctx.pages()[0] ?? (await ctx.newPage());
  }
  const initial = {};
  async function restored(page, title, html) {
    const row = { title, tables: {} };
    report.steps.push(row);
    for (const [id, , route, count] of games) {
      const r = await page.goto(origin + route);
      a.ok(r.ok() && r.fromServiceWorker());
      a.equal(sha(await r.body()), html);
      row.tables[id] = await snapshot(page, id, count);
      a.equal(
        row.tables[id],
        initial[id],
        id + " checkpoint or visible state changed",
      );
    }
    const click = input(page, false);
    await click("settings");
    for (const [key, value] of Object.entries(prefs))
      a.equal(
        await page.locator("dialog [data-volume=" + key + "]").inputValue(),
        value,
      );
    a.equal(await page.locator("body").getAttribute("data-motion"), "off");
    await click("close");
    row.caches = await page.evaluate(() => caches.keys());
    save();
  }
  try {
    const p = await launch(false);
    const first = await p.goto(origin);
    a.equal(sha(await first.body()), report.before);
    await p.waitForFunction(
      () => navigator.serviceWorker.controller?.state === "activated",
    );
    report.oldCaches = await p.evaluate(() => caches.keys());
    a.equal(report.oldCaches.length, 1);
    const click = input(p, false);
    await click("settings");
    await click("motion", "off");
    for (const [key, value] of Object.entries(prefs))
      await p.locator("dialog [data-volume=" + key + "]").fill(value);
    await click("close");
    for (const [id, n, , count] of games) {
      await click("enter", id);
      await click("start", n);
      if (id === "dd") await click("bid", 3);
      initial[id] = await snapshot(p, id, count);
      await click("settings");
      await click("close");
      a.equal(await snapshot(p, id, count), initial[id], "pause");
      await click("home");
      await click("enter", id);
      a.equal(await snapshot(p, id, count), initial[id], "lobby resume");
      await click("home");
    }
    report.initial = initial;
    save();
    stage = "failure";
    report.failure = await update(p);
    a.deepEqual(report.failure, ["redundant", true, "activated"]);
    a.ok(
      report.requests.some(
        ([s, , url]) => s === "failure" && url === "/icon-512.png",
      ),
    );
    await ctx.setOffline(true);
    await restored(p, "failed update, previous build offline", report.before);
    stage = "candidate";
    await ctx.setOffline(false);
    report.upgrade = await update(p);
    a.deepEqual(report.upgrade, ["installed", true, "activated"]);
    // The old tab still owns its active worker until it leaves the scope.
    const cdp = await ctx.newCDPSession(p);
    const activated = new Set();
    cdp.on("ServiceWorker.workerVersionUpdated", ({ versions }) => {
      for (const v of versions)
        if (v.scriptURL === origin + "/sw.js" && v.status === "activated")
          activated.add(v.versionId);
    });
    await cdp.send("ServiceWorker.enable");
    const deadline = Date.now() + 15000;
    async function until(n) {
      while (activated.size < n) {
        a.ok(Date.now() < deadline, "service worker activation");
        await p.waitForTimeout(50);
      }
    }
    await until(1);
    await p.goto("about:blank");
    await until(2);
    report.activated = [...activated];
    await ctx.setOffline(true);
    await restored(p, "candidate active", report.after);
    const key = current["sw.js"].toString().match(/xianju-[a-f0-9]{16}/)[0];
    a.deepEqual(await p.evaluate(() => caches.keys()), [key]);
    await ctx.close();
    await new Promise((ok) => server.close(ok));
    const cold = await launch(true);
    await restored(
      cold,
      "closed and reopened Chromium, server stopped",
      report.after,
    );
    // Crash this one disposable test renderer while the DD table is open.
    const client = await ctx.newCDPSession(cold);
    const crashed = cold.waitForEvent("crash");
    client.send("Page.crash").catch((e) => {
      report.crashCommand = e.message;
    });
    await crashed;
    report.rendererCrashObserved = true;
    await cold.close();
    const recovered = await ctx.newPage();
    await restored(
      recovered,
      "after renderer crash, server stopped",
      report.after,
    );
    const play = input(recovered, false);
    await play("hint");
    await recovered.locator(".bottom [data-cmd=play]:enabled").waitFor();
    a.ok(recovered.workers().some((w) => w.url().startsWith("blob:")));
    await play("play");
    await recovered.locator(".bottom[aria-busy=false]").waitFor();
    a.ok((await recovered.locator("button.hand").count()) < 20);
    a.deepEqual(report.errors, []);
    report.pass = true;
    console.log("restart", report.baseline, "PASS");
  } finally {
    await ctx?.close();
    if (server.listening) server.close();
    if (
      path.dirname(profile) === path.resolve(os.tmpdir()) &&
      path.basename(profile).startsWith("xianju-restart-")
    )
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  }
}
main()
  .catch((e) => {
    report.error = e.stack;
    console.error(e);
    process.exitCode = 1;
  })
  .finally(save);
