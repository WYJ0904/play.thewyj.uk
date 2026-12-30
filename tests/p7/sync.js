"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { buildSync } = require("esbuild");
const { reward } = require("../../src/online/xp");

// The browser, reopens, IndexedDB and storage events here are real. Intercept
// the API in this suite to create exact lost-response and identity boundaries.
const script = buildSync({
  entryPoints: [require.resolve("../../src/online/sync")],
  bundle: true,
  globalName: "client",
  write: false,
}).outputFiles[0].text;

const url = "http://127.0.0.1:8787/";
const dd = (id) => ({
  id: "solo/" + id + "/1",
  game: "dd",
  mode: "bid",
  n: 3,
  win: true,
  multiplier: 1.6,
  actions: [["bid", 3]],
});
const cash = (i) => ({
  id: "solo/poker/" + (i + 1),
  game: "poker",
  mode: "cash",
  n: 2,
  hands: 1,
  multiplier: i < 5 ? 0.6 : 1.6,
  net: i % 2 ? 1 : -1,
});
const guest = (id, xp) => ({
  id,
  xp,
  name: "玩家" + id,
  cash: { hands: 0, net: 0, multiplier: 0 },
});

async function boot(context, origin = url) {
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  await page.goto(origin);
  await page.addScriptTag({ content: script });
  return page;
}

async function start(page) {
  return page.evaluate(() => {
    window.changes = [];
    window.sync = client.createSync(({ xp }) => changes.push(xp));
    window.started = sync.start();
    return sync.profile;
  });
}

test("outbox survives offline restart, uncertain acknowledgements and account changes", async (t) => {
  const browser = await chromium.launch({ channel: "chromium" });
  t.after(() => browser.close());
  const a = guest("A", 0),
    b = guest("B", 250);
  let current = a;
  const receipts = new Set(),
    posts = [],
    errors = [];
  let failNext = "",
    paused;
  async function fixture(route) {
    const req = route.request();
    if (req.isNavigationRequest())
      return route.fulfill({ contentType: "text/html", body: "<body></body>" });
    try {
      const endpoint = new URL(req.url()).pathname.slice(5);
      assert.equal(req.method(), "POST");
      assert.equal(new URL(req.url()).origin, new URL(url).origin);
      assert.equal(new URL(req.url()).search, "");
      const body = req.postDataJSON();
      assert.equal(body.v, 1);
      posts.push(endpoint);
      const reply = { profile: current };
      if (endpoint === "settle") {
        const { owner, record } = body;
        assert.equal(owner, current.id);
        assert.equal(body.xp, undefined);
        if (paused) await paused;
        if (failNext === "limit") {
          failNext = "";
          return route.fulfill({ status: 429, json: { error: "RATE_LIMIT" } });
        }
        if (record.id === dd("invalid").id)
          return route.fulfill({
            status: 400,
            json: { error: "INVALID_RESULT" },
          });
        if (record.id === dd("long").id) return route.fulfill({ status: 413 });
        if (!receipts.has(record.id)) {
          receipts.add(record.id);
          if (record.mode === "cash") {
            const c = current.cash;
            c.net += record.net;
            c.multiplier += record.multiplier;
            if (++c.hands === 10) {
              current.xp += reward({
                ...record,
                ...c,
                multiplier: c.multiplier / 10,
              });
              current.cash = guest("x", 0).cash;
            }
          } else current.xp += reward(record);
        }
        if (failNext === "drop") {
          failNext = "";
          return route.abort();
        }
      } else if (endpoint === "recover") {
        assert.equal(body.code, "00001234");
        reply.profile = current = current === a ? b : a;
        reply.code = "00001235";
      } else if (endpoint === "rotate") reply.code = "00001234";
      else if (endpoint === "rename") current.name = body.name;
      else assert.ok(["session", "profile", "match"].includes(endpoint));
      return route.fulfill({ json: reply });
    } catch (e) {
      errors.push(e);
      await route.abort();
    }
  }

  let ctx = await browser.newContext({ offline: true });
  await ctx.route("**/*", fixture);
  const first = await boot(ctx);
  assert.equal((await start(first)).xp, 0);
  const records = [
    dd("one"),
    dd("one"),
    ...Array.from({ length: 10 }, (_, i) => cash(i)),
  ];
  const optimistic = await first.evaluate(async (rows) => {
    await Promise.all(rows.map(sync.enqueue));
    return sync.profile;
  }, records);
  assert.equal(optimistic.xp, 54);
  assert.equal(optimistic.cash.hands, 0);
  assert.deepEqual(posts, []);
  const storageState = await ctx.storageState({ indexedDB: true });
  await ctx.close();

  ctx = await browser.newContext({ storageState, offline: true });
  await ctx.route("**/*", fixture);
  const p = await boot(ctx);
  assert.equal((await start(p)).xp, 54);
  await p.evaluate(() => started);
  const lost = p.waitForEvent("requestfailed", (r) =>
    r.url().endsWith("/api/settle"),
  );
  failNext = "drop";
  await ctx.setOffline(false);
  await p.waitForFunction(() => sync.profile.id === "A");
  await lost;
  assert.equal(a.xp, 32);
  assert.equal(await p.evaluate(() => sync.profile.xp), 54);
  await p.reload();
  await p.addScriptTag({ content: script });
  assert.equal((await start(p)).xp, 54);
  await p.evaluate(() => started);
  assert.equal(a.xp, 54);
  assert.equal(receipts.size, 11);
  assert.ok((await p.evaluate(() => changes)).every((xp) => xp === 54));
  assert.equal(posts.filter((s) => s === "settle").length, 12);

  const p2 = await boot(ctx);
  await start(p2);
  await p2.evaluate(() => started);
  await p.evaluate(() => sync.rename("牌友"));
  await p2.waitForFunction(() => sync.profile.name === "牌友");
  assert.equal(await p.evaluate(() => sync.rotate()), "00001234");
  failNext = "limit";
  await p.evaluate(async (record) => {
    await sync.enqueue(record);
    await sync.refresh();
  }, dd("two"));
  assert.equal(a.xp, 54);
  assert.equal(await p.evaluate(() => sync.profile.xp), 86);
  assert.equal(await p2.evaluate(() => sync.recover("00001234")), "00001235");
  await p.waitForFunction(
    () => sync.profile.id === "B" && sync.profile.xp === 250,
  );
  await p.evaluate(() => sync.refresh());
  assert.equal(b.xp, 250);
  assert.equal(a.xp, 54);
  await p.evaluate(() => sync.recover("00001234"));
  await p2.waitForFunction(() => sync.profile.id === "A");
  await Promise.all([p, p2].map((tab) => tab.evaluate(() => sync.refresh())));
  assert.equal(a.xp, 86);

  let release;
  paused = new Promise((resolve) => {
    release = resolve;
  });
  const invalid = dd("invalid");
  await Promise.all(
    [p, p2].map((tab) => tab.evaluate((row) => sync.enqueue(row), invalid)),
  );
  await p.waitForFunction(() => sync.profile.xp === 118);
  // No waiting on a stalled XP endpoint to enter an online game.
  await p.evaluate(() => sync.request("match", {}));
  release();
  await p2.waitForFunction(() => sync.profile.xp === 86);
  await p.waitForFunction(() => sync.profile.xp === 86);
  const before = posts.filter((s) => s === "settle").length;
  await p.evaluate(
    async (rows) => {
      await Promise.all(rows.map(sync.enqueue));
      await sync.refresh();
    },
    [invalid, dd("two")],
  );
  assert.equal(posts.filter((s) => s === "settle").length, before);
  await p.evaluate(
    async (rows) => {
      await Promise.all(rows.map(sync.enqueue));
      await sync.refresh();
    },
    [dd("long"), dd("three")],
  );
  await p.waitForFunction(() => sync.profile.xp === 118);
  assert.equal(a.xp, 118);
  const saved = JSON.stringify(await ctx.storageState({ indexedDB: true }));
  assert.doesNotMatch(saved, /00001234|00001235|"actions"/);
  assert.deepEqual(errors, []);

  const other = await boot(ctx, "http://127.0.0.1:4173/");
  const count = posts.length;
  await start(other);
  await other.evaluate(() => started);
  assert.equal(await other.evaluate(() => sync.online()), false);
  assert.equal(posts.length, count);
});
