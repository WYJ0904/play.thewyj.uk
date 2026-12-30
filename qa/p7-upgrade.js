// node qa/p7-upgrade.js [path/to/Xianju-V1.0-1ee4752]
// One temporary Chromium context. Only application UI actions write game data.
"use strict";
const { chromium } = require("playwright");
const a = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const archive = process.argv[2] || "../Xianju-V1.0-1ee4752";
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const mime = {
  "index.html": "text/html; charset=utf-8",
  "sw.js": "application/javascript",
  "manifest.webmanifest": "application/manifest+json",
  "icon-192.png": "image/png",
  "icon-512.png": "image/png",
  "LICENSE-majiang.txt": "text/plain",
};
const names = [...Object.keys(mime), "_headers"];
const files = (dir) =>
  Object.fromEntries(names.map((k) => [k, fs.readFileSync(path.join(dir, k))]));
const hashes = (files) =>
  Object.fromEntries(names.map((k) => [k, sha(files[k])]));
const old = files(path.join(archive, "dist")),
  candidate = files("dist");
const report = {
  v1: hashes(old),
  candidate: hashes(candidate),
  steps: [],
  errors: 0,
};
const manifest = fs
  .readFileSync(path.join(archive, "SHA256SUMS.txt"), "utf8")
  .split(/\r?\n/);
for (const k of names) a.ok(manifest.includes(report.v1[k] + "  dist/" + k), k);
a.equal(
  report.v1["index.html"],
  "4c24b2dcfcdd942665706a387f4d3cf8acb53e38829dfd6322b3a9eee10cb0d3",
);
a.notEqual(report.candidate["sw.js"], report.v1["sw.js"]);
let bytes = old;
const server = require("node:http").createServer((req, res) => {
  const key = req.url.slice(1) || "index.html";
  if (!Object.hasOwn(mime, key)) {
    res.writeHead(404);
    res.end();
    return;
  }
  res.writeHead(200, {
    "Content-Type": mime[key],
    "Cache-Control": "no-cache, no-transform",
  });
  res.end(bytes[key]);
});

// Digest keys and complete values, including both checkpoint generations. No
// cards, seeds, command logs or identifiers leave the isolated browser.
async function snapshot(p) {
  return p.evaluate(async () => {
    async function read(name, store) {
      const db = await new Promise((ok, fail) => {
        const req = indexedDB.open(name);
        req.onupgradeneeded = () => req.transaction.abort();
        req.onerror = () => fail(req.error);
        req.onsuccess = () => ok(req.result);
      });
      const source = db.transaction(store, "readonly").objectStore(store);
      const all = source.getAll(),
        keys = source.getAllKeys();
      await new Promise((ok, fail) => {
        source.transaction.oncomplete = ok;
        source.transaction.onabort = fail;
      });
      db.close();
      const result = {};
      for (const [i, k] of keys.result.entries()) {
        const data = new TextEncoder().encode(
          JSON.stringify([k, all.result[i]]),
        );
        const digest = await crypto.subtle.digest("SHA-256", data);
        result[k] = Array.from(new Uint8Array(digest), (x) =>
          x.toString(16).padStart(2, "0"),
        ).join("");
      }
      return { result, values: all.result };
    }
    const db = (s) => read("xianju.p4", s);
    const slots = (await db("active")).result;
    const history = Object.values((await db("history")).result).sort();
    const results = Object.values((await db("results")).result).sort();
    const settings = (await db("preferences")).result.local;
    const out = (await indexedDB.databases()).some(
      (db) => db.name === "round.p7.outbox",
    )
      ? await read("round.p7.outbox", "data")
      : null;
    const pending = out?.values.find((row) => row?.pending)?.pending ?? [];
    if (
      pending.length &&
      !pending.every((item) =>
        out.values.some((row) => row?.id === item.id && row.actions?.length),
      )
    )
      throw Error("missing offline replay");
    return {
      slots,
      history,
      results,
      settings,
      pending: pending.length,
      outbox: pending.length ? Object.values(out.result).sort() : [],
    };
  });
}

async function main() {
  const browser = await chromium.launch({ channel: "chromium" });
  const ctx = await browser.newContext();
  ctx.setDefaultTimeout(15000);
  ctx.on("weberror", () => report.errors++);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = "http://127.0.0.1:" + server.address().port;
  const p = await ctx.newPage();
  report.chromium = browser.version();
  const loc = (cmd, arg) =>
    p
      .locator(
        "[data-cmd=" +
          cmd +
          "]" +
          (arg == null ? "" : '[data-arg="' + arg + '"]'),
      )
      .first();
  const click = (cmd, arg) => loc(cmd, arg).click();
  const ready = () =>
    p.locator(".bottom[aria-busy=false] [data-cmd=hint]:enabled").waitFor();
  const result = () => p.locator("dialog[open][data-page=result]").waitFor();
  const switchPoker = async (mode, cmd, arg) => {
    await click("settings");
    await click("reset");
    await click("format", mode);
    await click(cmd, arg);
  };
  const cdp = await ctx.newCDPSession(p);
  const active = new Set();
  cdp.on("ServiceWorker.workerVersionUpdated", ({ versions }) => {
    for (const v of versions)
      if (v.scriptURL === origin + "/sw.js" && v.status === "activated")
        active.add(v.versionId);
  });
  await cdp.send("ServiceWorker.enable");
  async function change(next) {
    const count = active.size;
    await ctx.setOffline(false);
    bytes = next;
    await p.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready;
      await reg.update();
    });
    await p.waitForFunction(
      async () =>
        (await navigator.serviceWorker.ready).waiting?.state === "installed",
    );
    await p.goto("about:blank");
    const end = Date.now() + 15000;
    while (active.size === count) {
      a.ok(Date.now() < end, "activate replacement");
      await p.waitForTimeout(50);
    }
    await ctx.setOffline(true);
    const r = await p.goto(origin);
    a.ok(r.ok() && r.fromServiceWorker());
    a.equal(sha(await r.body()), sha(bytes["index.html"]));
    await loc("records").waitFor();
    const cache = bytes["sw.js"].toString().match(/xianju-[a-f0-9]{16}/)[0];
    a.deepEqual(await p.evaluate(() => caches.keys()), [cache]);
    a.equal(
      await p.locator("[data-online=friend]").count(),
      Number(bytes === candidate),
    );
  }
  async function inspect(label, expected) {
    const state = await snapshot(p);
    a.deepEqual(state, expected);
    await click("settings");
    a.equal(await p.locator("dialog [data-volume=voice]").inputValue(), "63");
    a.equal(await p.locator("body").getAttribute("data-motion"), "off");
    await click("close");
    await click("records");
    await loc("history").waitFor();
    a.equal(
      await p.locator("dialog [data-cmd=history]").count(),
      state.history.length,
    );
    await p.locator("dialog [data-cmd=history]").last().click();
    await p
      .locator("dialog[data-page=replay] [data-cmd=frame]")
      .first()
      .waitFor();
    await click("close");
    for (const [id, count] of [
      ["mah", 14],
      ["dd", 20],
    ]) {
      await click("enter", id);
      await ready();
      a.equal(await p.locator('.piece.hand[data-seat="0"]').count(), count);
      await click("home");
    }
    await click("enter", "poker");
    if (state.pending) {
      await result();
      await click("close");
    } else await ready();
    await switchPoker("tournament", "continue");
    await result();
    await click("close");
    await switchPoker("cash", "continue");
    if (state.pending) {
      await result();
      await click("close");
    } else await ready();
    a.deepEqual(await snapshot(p), expected);
    report.steps.push({
      label,
      offline: !(await p.evaluate(() => navigator.onLine)),
      ...state,
    });
  }
  try {
    const first = await p.goto(origin);
    a.equal(sha(await first.body()), report.v1["index.html"]);
    await p.waitForFunction(
      () => navigator.serviceWorker.controller?.state === "activated",
    );
    await click("settings");
    await click("motion", "off");
    await p.locator("dialog [data-volume=voice]").fill("63");
    await click("close");
    await click("level", "hard");
    for (const [id, arg] of [
      ["mah", 4],
      ["dd", 0],
    ]) {
      await click("enter", id);
      await click("start", arg);
      if (id === "dd") await click("bid", 3);
      await ready();
      await click("home");
    }
    await click("enter", "poker");
    await click("format", "tournament");
    await click("start", 2);
    await ready();
    await click("fold");
    await result();
    await click("close");
    await switchPoker("cash", "start", 2);
    await ready();
    await click("home");
    const baseline = await snapshot(p);
    a.deepEqual(Object.keys(baseline.slots), [
      "dd",
      "mah",
      "poker/cash",
      "poker/tournament",
    ]);
    a.equal(baseline.history.length, 1);
    a.equal(baseline.results.length, 1);
    a.equal(baseline.pending, 0);
    report.steps.push({ label: "V1.0", offline: false, ...baseline });
    await change(candidate);
    await inspect("V1.5 upgrade", baseline);
    await click("fold");
    await result();
    await click("close");
    await click("home");
    const advanced = await snapshot(p);
    a.notEqual(advanced.slots["poker/cash"], baseline.slots["poker/cash"]);
    for (const k of ["dd", "mah", "poker/tournament"])
      a.equal(advanced.slots[k], baseline.slots[k]);
    for (const k of ["history", "results"]) {
      a.equal(advanced[k].length, 2);
      a.ok(advanced[k].includes(baseline[k][0]));
    }
    a.equal(advanced.pending, 1);
    report.steps.push({
      label: "V1.5 offline settlement",
      offline: true,
      ...advanced,
    });
    await change(old);
    await inspect("V1.0 rollback", advanced);
    await change(candidate);
    await inspect("V1.5 re-upgrade", advanced);
    a.equal(report.errors, 0);
    report.pass = true;
    console.log(
      "V1.0 > V1.5 > V1.0 > V1.5 PASS",
      report.steps.map((s) => s.label),
    );
  } finally {
    await browser.close();
    server.close();
  }
}
main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => {
    fs.mkdirSync("evidence", { recursive: true });
    fs.writeFileSync(
      "evidence/upgrade-" + Date.now() + ".json",
      JSON.stringify(report, null, 2),
    );
  });
