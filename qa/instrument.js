// Instrumentation check, excluded from benchmarks. Synthetic DOM canaries in a disposable page.
const { a } = require("./common");
const { launch, file } = require("./web");
const { monitor, snapshot } = require("./frames");
const { observe, verifyMotion } = require("./observe");
launch("instrument", async (run) => {
  await run("canary", async (p, press, row) => {
    await p.addInitScript(observe);
    await p.goto("about:blank");
    await p.setContent(
      '<main><div class="arena"><button class="piece hand"><span class="card"></span></button></div></main>',
    );
    await p.evaluate(() => {
      const area = document.querySelector(".arena");
      area.dataset.events = "deal";
      area.dataset.events = "sort";
      area.dataset.events = "draw";
    });
    const base = await p.evaluate(() => motionStats);
    a.equal(base.humans, 0);
    a.deepEqual(base.events, { deal: 1, sort: 1, draw: 1 });
    a.deepEqual(base.timeline.map((s) => s.event), ["deal", "sort", "draw"]);
    a.throws(() => verifyMotion("dd", base), /physical/);
    await p.evaluate(() => {
      const node = document.createElement("section");
      node.innerHTML = '<div class="avatar"></div><div class="arm"></div>';
      document.body.append(node);
      node.remove();
      document.querySelector(".hand").dataset.hidden = "true";
    });
    const bad = await p.evaluate(() => motionStats);
    a.equal(bad.humans, 2);
    a.ok(bad.hiddenViolations > 0);
    row.canary = bad;
  });
  await run("sampling", async (p, tap, row) => {
    await p.addInitScript(monitor);
    const cdp = await p.context().newCDPSession(p);
    await p.goto(file);
    await tap("enter", "mah");
    await tap("start", 4);
    await p.waitForFunction(() => qaPerf.end > qaPerf.start);
    await p.locator("button.hand:enabled").first().tap();
    await p.waitForFunction(() => qaPerf.input.length === 1);
    row.callbacks = await p.evaluate(() => qaPerf.frames.length);
    a.ok(row.callbacks > 2);
    await tap("home");
    await p.locator(".lobby").waitFor();
    row.idle = await snapshot(cdp, p);
    a.ok(row.idle.heap.usedSize > 0 && row.idle.dom.nodes > 0);
    a.equal(row.idle.page.effects, 0);
  });
});
