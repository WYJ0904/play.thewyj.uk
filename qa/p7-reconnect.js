"use strict";
// Local fault injection. Cut the first outgoing bid before dispatch, then
// reconnect to a real, untimed Durable Object and require a fresh user action.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
async function run() {
  const browser = await chromium.launch({ channel: "chromium" });
  try {
    const page = await browser.newPage();
    const states = [];
    let cuts = 0,
      sent = 0;
    page.on("websocket", (socket) =>
      socket.on("framereceived", ({ payload }) => {
        const p = JSON.parse(payload);
        if (p.type === "state" && p.view)
          states.push([p.revision, p.deadline, p.seat]);
      }),
    );
    await page.addInitScript(() => {
      const send = WebSocket.prototype.send;
      let dropped = false;
      WebSocket.prototype.send = function (value) {
        if (!dropped && JSON.parse(value).type === "act") {
          dropped = true;
          this.close(4000, "Simulated interruption");
          return;
        }
        return send.call(this, value);
      };
    });
    page.on("websocket", (socket) => {
      socket.on("close", () => cuts++);
      socket.on("framesent", ({ payload }) => {
        if (JSON.parse(payload).type === "act") sent++;
      });
    });
    await page.goto("http://127.0.0.1:8787");
    const click = (key) => page.click("[data-online=" + key + "]");
    await click("friend");
    await page.selectOption("select[name=game]", "dd");
    await page.uncheck("[name=timed]");
    await click("create");
    await click("fill");
    await click("start");
    const bid = page.locator('[data-cmd=bid][data-arg="3"]:enabled');
    await bid.click();
    for (let i = 0; i < 100 && states.length < 2; i++)
      await new Promise((r) => setTimeout(r, 100));
    assert.deepEqual(states, [
      [0, null, 0],
      [0, null, 0],
    ]);
    assert.equal(cuts, 1);
    assert.equal(sent, 0);
    await bid.click({ timeout: 5000 });
    await page.locator("[data-cmd=hint]:enabled").waitFor();
    assert.equal(states.at(-1)[0], 1);
    assert.equal(sent, 1);
    console.log(
      JSON.stringify({
        cutBeforeDispatch: cuts,
        delivered: sent,
        revisions: states.map((x) => x[0]),
        unlocked: true,
      }),
    );
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
