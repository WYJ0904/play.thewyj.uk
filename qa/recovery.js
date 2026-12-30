"use strict";
const { launch, file } = require("./web");
const { a } = require("./common");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
launch("recovery", async (run) => {
  const code = require("esbuild").buildSync({
    entryPoints: ["qa/recovery-fixtures.js"],
    bundle: true,
    write: false,
    platform: "browser",
  }).outputFiles[0].text;
  const bare = path.resolve("evidence/recovery.html");
  fs.writeFileSync(bare, "<!doctype html><meta charset=utf-8>");
  const reasons = { mah: new Set(), poker: new Set(), dd: new Set() };
  for (const label of [
    "east",
    "ron",
    "pass",
    "cash",
    "tournament",
    "shortSmall",
    "shortBig",
    "bid",
    "rob",
  ])
    await run(label, async (p, tap, row) => {
      await p.goto(pathToFileURL(bare).href);
      await p.addScriptTag({ content: code });
      row.fixture = await p.evaluate(
        (name) => window.recoverFixture(name),
        label,
      );
      a.ok(row.fixture.pass, row.fixture.error);
      for (const b of row.fixture.breaks)
        if (b.reason !== "reopen-settlement")
          reasons[row.fixture.config.game].add(b.reason);
    });
  await uiFaults(run);
  for (const [game, points] of Object.entries(reasons)) {
    console.log(game, points.size, [...points]);
    a.ok(points.size >= 10, game + " needs 10 different interruption points");
  }
});

// These cases use the real application on file: with an independent, disposable
// profile per case. Only bounded metadata and status messages enter the report.
async function uiFaults(run) {
  const active = async (mode) => {
    const read = (req) =>
      new Promise((ok, no) => {
        req.onsuccess = () => ok(req.result);
        req.onerror = () => no(req.error);
      });
    const db = await read(indexedDB.open("xianju.p4"));
    try {
      const tx = db.transaction(
        "active",
        mode === "backup" ? "readonly" : "readwrite",
      );
      const done = new Promise((ok, no) => {
        tx.oncomplete = ok;
        tx.onabort = () => no(tx.error);
      });
      const slot = tx.objectStore("active");
      const keys = await read(slot.getAllKeys());
      const pair = await read(slot.get(keys[0]));
      if (mode === "damage") pair.current.checksum++;
      if (mode === "future") {
        for (const value of [pair.current, pair.previous]) {
          const { checksum, ...next } = value;
          next.schemaVersion++;
          let h = 0;
          for (const c of JSON.stringify(next))
            h = (Math.imul(31, h) + c.charCodeAt(0)) >>> 0;
          Object.assign(value, next, { checksum: h });
        }
      }
      if (mode !== "backup") slot.put(pair, "dd");
      await done;
      const bytes = new TextEncoder().encode(JSON.stringify(pair));
      const digest = Array.from(
        new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
      );
      return { digest, keys };
    } finally {
      db.close();
    }
  };
  await run("old-settings", async (p, tap, row) => {
    const old = JSON.stringify({
      level: "hard",
      sound: false,
      games: { mah: { old: true } },
    });
    await p.goto(file);
    await p.locator(".poster.dd").waitFor();
    await p.evaluate((s) => sessionStorage.setItem("xianju.local.v1", s), old);
    await p.reload();
    await tap("settings");
    await tap("migrate");
    // IndexedDB commits asynchronously. Read the result after the settings panel is replaced.
    await p
      .locator('dialog[open] [data-cmd="migrate"]')
      .waitFor({ state: "detached" });
    await p
      .locator("dialog[open]")
      .getByText("提示", { exact: true })
      .waitFor();
    row.message = await p.locator("dialog[open]").innerText();
    a.match(row.message, /已导入旧版设置/);
    await tap("close");
    await p.reload();
    await p
      .locator(".lobby [data-cmd=level][data-arg=hard][aria-pressed=true]")
      .waitFor();
    a.equal(
      await p.evaluate(() => sessionStorage.getItem("xianju.local.v1")),
      old,
    );
    a.doesNotMatch(await p.locator(".posters").innerText(), /返回牌桌/);
    await tap("settings");
    a.equal(
      await p.locator("dialog [data-cmd=sound]").getAttribute("aria-pressed"),
      "false",
    );
    await tap("migrate");
    // IndexedDB commits asynchronously. Read the result after the settings panel is replaced.
    await p
      .locator('dialog[open] [data-cmd="migrate"]')
      .waitFor({ state: "detached" });
    await p
      .locator("dialog[open]")
      .getByText("提示", { exact: true })
      .waitFor();
    a.match(
      await p.locator("dialog[open]").innerText(),
      /已有新版设置，未覆盖/,
    );
  });
  for (const mode of ["damage", "future", "denied", "quota"]) {
    await run(mode, async (p, tap, row) => {
      if (mode === "denied")
        await p.addInitScript(() => {
          IDBFactory.prototype.open = () => {
            throw new DOMException("isolated QA denial", "SecurityError");
          };
        });
      await p.goto(file);
      await tap("settings");
      await tap("motion", "off");
      await tap("close");
      await tap("enter", "dd");
      await tap("start", 0);
      await p
        .locator(".bottom[aria-busy=false] [data-cmd=bid]")
        .first()
        .waitFor();
      const cards = () =>
        p
          .locator("button.hand")
          .evaluateAll((bs) => bs.map((b) => b.dataset.arg).sort());
      const before = await cards();
      a.equal(before.length, 17);
      if (mode === "quota") {
        await p.evaluate(() => {
          const put = IDBObjectStore.prototype.put;
          IDBObjectStore.prototype.put = function (...args) {
            if (this.name === "active")
              throw new DOMException("isolated QA quota", "QuotaExceededError");
            return put.apply(this, args);
          };
        });
      }
      await tap("bid", 3);
      await p.locator(".bottom[aria-busy=false] [data-cmd=hint]").waitFor();
      a.equal((await cards()).length, 20);
      if (mode === "denied" || mode === "quota") {
        row.message = await p.locator(".save-note").innerText();
        a.match(
          row.message,
          mode === "denied" ? /仅在内存中游玩/ : /未能保存最新进度/,
        );
        if (mode === "denied") return;
      }
      if (mode === "future") {
        const prior = await p.evaluate(active, mode);
        a.deepEqual(prior.keys, ["dd"]);
        await p.reload();
        await tap("start", 0);
        row.message = await p.locator("dialog[open]").innerText();
        a.match(row.message, /存档版本不兼容或内容损坏/);
        a.deepEqual(await p.evaluate(active, "backup"), prior);
        await tap("backup");
        await p.locator("dialog[open][data-page=setup]").waitFor();
        const retained = await p.evaluate(active, "backup");
        a.equal(retained.keys.length, 1);
        a.match(retained.keys[0], /^backup\/dd\//);
        a.deepEqual(retained.digest, prior.digest);
        row.unchangedBackup = true;
        return;
      }
      if (mode === "damage") await p.evaluate(active, mode);
      await p.reload();
      await p
        .locator(".bottom[aria-busy=false] [data-cmd=bid]")
        .first()
        .waitFor();
      a.deepEqual(await cards(), before);
      if (mode === "damage") {
        row.message = await p.locator(".save-note").innerText();
        a.match(row.message, /已恢复上一个可读版本/);
      }
      await tap("bid", 3);
      await p.locator(".bottom[aria-busy=false] [data-cmd=hint]").waitFor();
      await p.reload();
      await p.locator(".bottom[aria-busy=false] [data-cmd=hint]").waitFor();
      a.equal((await cards()).length, 20);
      row.resaved = true;
    });
  }
}
