"use strict";
const test = require("node:test");
test("六种模式结算后全帧双视角可读，观战可复盘", async () => {
  const { history } = require("../../src/history"),
    { table } = require("../../src/p4/table"),
    { decide } = require("../../src/p4/decision"),
    { replay, statistics } = require("../../src/p4/records"),
    a = require("node:assert/strict");
  for (const [game, mode] of [
    ["mah", "east"],
    ["mah", "south"],
    ["poker", "cash"],
    ["poker", "tournament"],
    ["dd", "bid"],
    ["dd", "rob"],
  ]) {
    let count = 0;
    const t = table({ game, mode, seed: 325 });
    const archive = new Map();
    let rows = [];
    const h = history({
      replay: async (k, p) => replay(archive.get(k), p),
      catalog: async () => ({ keys: [...archive.keys()], rows }),
      stats: async () => statistics(rows),
    });
    const check = (view) => {
      a.ok(
        !/undefined|NaN/.test(view.body),
        view.title +
          JSON.stringify(view.body.match(/.{0,30}(undefined|NaN).{0,30}/)),
      );
    };
    while (!t.view().done || (mode === "tournament" && !t.finished)) {
      const v = t.view();
      if (v.done) t.submit(t.command({ type: "next" }));
      else if (!v.turn) t.submit(t.command(decide(v).action));
      else await t.decide(decide);
      if (++count > 2000) throw Error("timeout");
    }
    check(await h.open("history", 0, (p) => t.replay(p)));
    const settled = t.archives();
    for (const item of settled) {
      rows.push(...item.rows);
      archive.set(item.key, item.frames);
      check(await h.open("history", item.key));
      for (const perspective of ["public", "self"]) {
        check(await h.open("perspective", perspective));
        for (let i = 0; i < item.frames.length; i++) {
          const result = await h.open("frame", i);
          check(result);
          if (
            i === 0 &&
            perspective === "public" &&
            game === "poker" &&
            !item.frames[i].view.done
          )
            a.ok(!result.body.includes('class="card '));
        }
      }
    }
    for (let i = 0; i < archive.size; i += 20)
      check(await h.open("records", i));
    check(await h.open("stats"));
    console.log(game, mode, count, rows.length, archive.size);
  }
});
const { chromium } = require("playwright");
const js = require("esbuild").buildSync({
  stdin: {
    contents:
      "window.modules={...require('./src/p4/store'),...require('./src/p4/table'),...require('./src/history'),...require('./src/p4/decision')}",
    resolveDir: process.cwd(),
  },
  write: false,
  bundle: true,
}).outputFiles[0].text;
test("IndexedDB 迁移、并发替换、损坏备份、赛事去重与视角切换", async () => {
  const browser = await chromium.launch({ channel: "chromium" });
  try {
    const p = await browser.newPage();
    await p.route("http://127.0.0.1:15555/**", (route) =>
      route.fulfill({
        body: "<!doctype html><dialog></dialog>",
        contentType: "text/html",
      }),
    );
    await p.goto("http://127.0.0.1:15555/");
    await p.addScriptTag({ content: js });
    const result = await p.evaluate(async () => {
      const { openStore, table, history, decide } = modules,
        checks = [];
      function assert(cond, msg) {
        if (!cond) throw Error(msg);
        checks.push(msg);
      }
      async function reject(fn, msg) {
        try {
          await fn();
        } catch {
          checks.push(msg);
          return;
        }
        throw Error(msg);
      }
      const name = "integration-history",
        a = await openStore(name),
        b = await openStore(name);
      const d = await a.readSettings();
      assert(
        d.music === 0.24 && d.sound && d.pokerMode === "cash",
        "default sound and pokerMode",
      );
      sessionStorage.setItem(
        "xianju.local.v1",
        JSON.stringify({
          theme: "dark",
          level: "hard",
          speed: 120,
          motion: "fast",
          assist: false,
          sound: false,
          games: { mah: {} },
        }),
      );
      assert(
        (await b.migrate(sessionStorage)) === "settings-only",
        "explicit migrate",
      );
      const m = await a.readSettings();
      assert(
        !m.sound &&
          m.speed === 120 &&
          m.theme === "dark" &&
          !m.assist &&
          m.motion === "fast" &&
          m.difficulty === "hard",
        "legacy mute, speed, motion, assist, theme and difficulty preserved",
      );
      await a.writeSettings({
        ...m,
        music: 0,
        voice: 0.5,
        effects: 0.7,
        pokerMode: "tournament",
      });
      const z = await b.readSettings();
      assert(
        z.music === 0 &&
          z.voice === 0.5 &&
          z.effects === 0.7 &&
          z.pokerMode === "tournament",
        "zero music preserved with separate channel levels",
      );
      const make = () => table({ game: "dd", seed: 325 });
      const original = make();
      await a.save(original);
      const stale = (await b.load("dd")).table;
      const fresh = make();
      await a.save(fresh, { replace: true, prior: original });
      await reject(
        () => b.save(make(), { replace: true, prior: stale }),
        "explicit replace of stale table rejected",
      );
      await reject(
        () => b.save(make(), { replace: true }),
        "implicit replace of stale table rejected",
      );
      await reject(() => a.backupBroken("dd"), "healthy slot backup rejected");
      const raw = await new Promise((res) => {
        const q = indexedDB.open(name);
        q.onsuccess = () => res(q.result);
      });
      async function modify(key, fn) {
        return new Promise((res, rej) => {
          const tx = raw.transaction(["active"], "readwrite"),
            store = tx.objectStore("active"),
            request = store.get(key);
          request.onsuccess = () => {
            if (fn) {
              fn(request.result);
              store.put(request.result, key);
            }
          };
          tx.oncomplete = () => res(request.result);
          tx.onabort = () => rej(tx.error);
        });
      }
      const damaged = await modify("dd", (pair) => {
        pair.current.checksum++;
        pair.previous.checksum++;
      });
      await reject(() => a.load("dd"), "double damage detected");
      await reject(() => b.load("dd"), "second client sees same damage");
      const key = await a.backupBroken("dd");
      assert(
        key.startsWith("backup/dd/") &&
          JSON.stringify(await modify(key)) === JSON.stringify(damaged) &&
          !(await a.load("dd")),
        "damaged pair intact in independent backup key",
      );
      await a.save(make());
      await reject(
        () => b.backupBroken("dd"),
        "stale repair cannot move new slot",
      );
      const t = table({ game: "poker", mode: "tournament", seed: 325 }),
        slot = "poker/tournament";
      let turns = 0;
      while (!t.finished) {
        if (++turns > 2000) throw Error("timeout");
        if (t.view().done) t.submit(t.command({ type: "next" }));
        else if (t.view().turn === 0)
          t.submit(t.command(decide(t.view()).action));
        else await t.decide(decide);
        if (t.view().done) await a.save(t);
      }
      await a.save(t);
      const copy = (await b.load(slot)).table;
      await b.save(copy);
      const { keys, rows } = await a.catalog();
      assert(
        keys.length === t.archiveCount &&
          rows.filter((r) => r.unit === "match").length === 1 &&
          new Set(rows.map((r) => r.key)).size === rows.length,
        "catalog unique and complete including spectator hands",
      );
      const h = history(a),
        records = await h.open("records", 0),
        stats = await h.open("stats", 0);
      const dialog = document.querySelector("dialog");
      dialog.innerHTML = stats.body;
      assert(
        dialog.querySelector('[data-unit="match"]').dataset.count === "1",
        "single tournament standing",
      );
      dialog.innerHTML = records.body;
      assert(
        dialog.querySelectorAll("[data-cmd=history]").length ===
          Math.min(20, keys.length),
        "first history page",
      );
      const r = rows.find((x) => x.unit === "hand");
      await h.open("history", r.key);
      dialog.innerHTML = (await h.open("frame", 0)).body;
      assert(
        dialog.querySelectorAll(".card").length === 2,
        "personal replay reveals two self hole cards",
      );
      dialog.innerHTML = (await h.open("perspective", "public")).body;
      assert(
        dialog.querySelectorAll(".card").length === 0,
        "public replay hides all hole cards before showdown",
      );
      assert(keys.length > rows.length, "eliminated seat spectator coverage");
      const spectator = keys.find((key) => !rows.find((r) => r.key === key));
      const spec = await h.open("history", spectator);
      assert(spec.page === "replay", "open spectator hand from storage");
      raw.close();
      a.close();
      b.close();
      return { checks, rows: rows.length, hands: keys.length };
    });
    console.log(
      JSON.stringify(
        {
          browser: browser.version(),
          scope: "isolated IndexedDB, bundled modules, no production state",
          ...result,
        },
        null,
        2,
      ),
    );
  } finally {
    await browser.close();
  }
});
