"use strict";
// Chromium, two isolated profiles. No patched clocks, game state or API responses.
const { chromium } = require("playwright");
const { mkdtempSync, rmSync } = require("node:fs");
const os = require("node:os"),
  path = require("node:path");
const { strict: assert } = require("node:assert");
const origin = process.argv[2] || "http://127.0.0.1:8787";
assert(
  ["http://127.0.0.1:8787", "https://p7.play-thewyj-uk.pages.dev"].includes(
    origin,
  ),
);
const temp = mkdtempSync(path.join(os.tmpdir(), "round-xp-"));
let ctx,
  other,
  p,
  stage = "open",
  failures = 0;
const setup = async (offline = false, dir = "first") => {
  const c = await chromium.launchPersistentContext(path.join(temp, dir), {
    offline,
    channel: "chromium",
  });
  const page = c.pages()[0];
  page.on("pageerror", () => failures++);
  page.setDefaultTimeout(30000);
  const res = await page.goto(origin);
  assert.equal(res.status(), 200);
  if (offline) assert.equal(res.fromServiceWorker(), true);
  await page.waitForSelector(".round-xp");
  assert(
    !/正在(刷新|同步|加载经验)/.test(await page.locator("body").innerText()),
  );
  return c;
};
const click = async (sel) => p.locator(sel).first().click();
const cmd = (name, arg) =>
  click(
    "[data-cmd=" + name + "]" + (arg == null ? "" : '[data-arg="' + arg + '"]'),
  );
const pending = () =>
  p.evaluate(async () => {
    const db = await new Promise((res, rej) => {
      const req = indexedDB.open("round.p7.outbox");
      req.onsuccess = () => res(req.result);
      req.onerror = rej;
    });
    const state = await new Promise((res, rej) => {
      const req = db.transaction("data").objectStore("data").get("state");
      req.onsuccess = () => res(req.result);
      req.onerror = rej;
    });
    db.close();
    return state.pending.length;
  });
const xp = async () => parseInt(await p.locator(".round-xp").textContent(), 10);
async function run() {
  ctx = await setup();
  p = ctx.pages()[0];
  await p.waitForFunction(
    () =>
      navigator.serviceWorker.controller &&
      JSON.parse(localStorage.getItem("round.p7.progress"))?.id,
  );
  await cmd("settings");
  await cmd("motion", "off");
  await cmd("speed", "120");
  await cmd("close");
  stage = "offline game";
  await ctx.setOffline(true);
  await cmd("enter", "dd");
  await click("dialog[open] [data-cmd=level][data-arg=normal]");
  await cmd("start", 0);
  await cmd("bid", 3);
  let moves = 1;
  for (; moves < 100; moves++) {
    await p.waitForSelector(
      ".bottom[aria-busy=false] [data-cmd=hint]:enabled,dialog[open][data-page=result]",
    );
    if (await p.locator("dialog[open][data-page=result]").isVisible()) break;
    await cmd("hint");
    await p.waitForSelector(".bottom[aria-busy=false]");
    await cmd(
      (await p.locator("[data-cmd=play]:enabled").count()) ? "play" : "pass",
    );
  }
  await click("dialog[open] [data-cmd=home]");
  await p.waitForFunction(
    () => parseInt(document.querySelector(".round-xp")?.textContent) > 0,
  );
  const expected = await xp();
  assert([10, 20].includes(expected));
  assert.equal(await pending(), 1);
  await ctx.close();
  stage = "offline restart";
  ctx = await setup(true);
  p = ctx.pages()[0];
  assert.equal(await xp(), expected);
  assert.equal(await pending(), 1);
  stage = "automatic replay";
  const settlement = p.waitForResponse(
    (r) => r.url() === origin + "/api/settle",
  );
  await ctx.setOffline(false);
  const res = await settlement;
  assert.equal(res.status(), 200);
  assert.match(res.headers()["cache-control"], /no-store/);
  assert(!res.fromServiceWorker());
  const row = res.request().postDataJSON();
  assert.equal((await res.json()).profile.xp, expected);
  stage = "idempotency";
  const repeat = async (body) =>
    p.evaluate(async (data) => {
      const r = await fetch("/api/settle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const b = await r.json();
      return [r.status, b.profile?.xp || b.error];
    }, body);
  for (const x of await Promise.all([repeat(row), repeat(row)]))
    assert.deepEqual(x, [200, expected]);
  assert.deepEqual(
    await repeat({ ...row, record: { ...row.record, multiplier: 1.6 } }),
    [400, "INVALID_RESULT"],
  );
  assert.equal(await pending(), 0);
  const cached = await p.evaluate(async () => {
    const keys = await caches.keys();
    return (await (await caches.open(keys[0])).keys()).map(
      (r) => new URL(r.url).pathname,
    );
  });
  assert.equal(cached.length, 5);
  assert(!cached.some((k) => k.startsWith("/api")));
  stage = "other profile";
  await click("[data-online=profile]");
  await click("[data-online=rotate]");
  await p.waitForSelector(".round-secret:not([hidden]) strong");
  const code = await p.locator(".round-secret strong").textContent();
  assert(/^\d{8}$/.test(code));
  other = await setup(false, "second");
  p = other.pages()[0];
  await click("[data-online=profile]");
  await click("dialog[open] summary");
  await p.fill("input[name=recovery]", code);
  await click("[data-online=recover]");
  await p.waitForSelector(".round-secret:not([hidden]) strong");
  const replacement = await p.locator(".round-secret strong").textContent();
  assert(/^\d{8}$/.test(replacement) && code !== replacement);
  assert.equal(await xp(), expected);
  await p.reload();
  await p.waitForSelector(".round-xp");
  assert.equal(await xp(), expected);
  assert.equal(failures, 0);
  console.log(
    JSON.stringify({
      origin,
      moves,
      xp: expected,
      offline: true,
      closedAndReopened: true,
      backgroundDelivery: true,
      duplicateRequests: 2,
      tamperRejected: true,
      restoredProfiles: 2,
      rotation: true,
      cached,
      failures,
    }),
  );
}
run()
  .catch((e) => {
    console.error(
      stage,
      e.name,
      e.code ?? "",
      e.stack?.match(/p7-offline.js:\d+/)?.[0],
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await other?.close();
    await ctx?.close();
    if (
      path.dirname(temp) === path.resolve(os.tmpdir()) &&
      path.basename(temp).startsWith("round-xp-")
    )
      rmSync(temp, { recursive: true, force: true, maxRetries: 4 });
  });
