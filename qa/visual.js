const { file, launch } = require("./web");
const { a, G } = require("./common");
const { dense, pots, restore } = require("./fixtures");
const { observe } = require("./observe");
const screens = [
  [1440, 900, false],
  [412, 892, true],
  ...[
    [667, 375],
    [740, 360],
    [844, 390],
    [892, 412],
    [1280, 720],
  ].map((v) => [...v, true]),
];
function inspect(id) {
  const problems = [],
    bounds = document.querySelector(".stage").getBoundingClientRect();
  const railElement = document.querySelector(".rail");
  const rail = railElement.getBoundingClientRect();
  const all = (s) => [...document.querySelectorAll(s)];
  const labels = all(".arena .piece:is(.river,.hand,.board,.meld,.base,.play)");
  const box = (e) => e.getBoundingClientRect();
  // card-tables.css rotates only the rail in narrow stage containers.
  // Check the expected orientation independently before comparing its
  // physical width/height. Keep the screen-space readings for review.
  const rotated = id !== "mah" && bounds.width / bounds.height < 1.5;
  const { a, b, c, d } = new DOMMatrix(getComputedStyle(railElement).transform);
  const angle = (Math.atan2(b, a) * 180) / Math.PI;
  if (Math.abs(angle - (rotated ? 90 : 0)) > 0.01 || a * d - b * c <= 0)
    problems.push("rail orientation");
  const screenRatio = rail.width / rail.height;
  const ratio = rotated ? 1 / screenRatio : screenRatio;
  if (Math.abs(ratio - { mah: 1, poker: 2.12, dd: 2.04 }[id]) > 0.01)
    problems.push("rail dimensions");
  for (const el of all(".stage,.rail,.arena")) {
    const m = new DOMMatrix(getComputedStyle(el).transform);
    if (Math.abs(Math.hypot(m.a, m.b) - Math.hypot(m.c, m.d)) > 0.015)
      problems.push("anisotropic " + el.className);
  }
  for (const el of labels) {
    const r = box(el),
      css = getComputedStyle(el),
      m = new DOMMatrix(css.transform);
    const name = el.className + " seat " + el.dataset.seat;
    if (
      !r.width ||
      !r.height ||
      r.left < bounds.left - 1 ||
      r.top < bounds.top - 1 ||
      r.right > bounds.right + 1 ||
      r.bottom > bounds.bottom + 1
    )
      problems.push("clipped " + name);
    const aspect =
      (parseFloat(css.height) * Math.hypot(m.c, m.d)) /
      (parseFloat(css.width) * Math.hypot(m.a, m.b));
    if (
      !Number.isFinite(aspect) ||
      Math.abs(aspect - (id === "mah" ? 1.36 : 1.42)) > 0.04
    )
      problems.push("aspect " + name);
    const angle = (Math.atan2(m.b, m.a) * 180) / Math.PI;
    const relative = (angle + 90 * Number(el.dataset.seat) + 720) % 360;
    if (
      id === "mah" &&
      Math.min(
        relative,
        360 - relative,
        ...(el.matches(".river,.meld") ? [Math.abs(relative - 90)] : []),
      ) > 1
    )
      problems.push("rotation " + name);
    if (id !== "mah" && Math.abs(angle) > 36) problems.push("rotation " + name);
    if (id === "mah" && el.matches(".river,.meld")) {
      const center = [r.x + r.width / 2, r.y + r.height / 2];
      for (const other of labels) {
        if (other === el) continue;
        const o = box(other);
        if (
          o.left < center[0] &&
          o.right > center[0] &&
          o.top < center[1] &&
          o.bottom > center[1]
        )
          problems.push("overlap " + name + " " + other.className);
      }
    }
    if (el.matches("button.hand:enabled")) {
      const point = box(el.querySelector(".card b") || el);
      if (
        document
          .elementFromPoint(
            point.x + point.width / 2,
            point.y + point.height / 2,
          )
          ?.closest("button") !== el
      )
        problems.push("occluded " + name);
    }
  }
  for (const el of all(
    ".bottom button,.table header button,.pname,.ddname,.pool,.street,.bet",
  )) {
    const r = box(el);
    if (
      !r.width ||
      r.left < -1 ||
      r.right > innerWidth + 1 ||
      r.top < -1 ||
      r.bottom > innerHeight + 1
    )
      problems.push("control " + el.className);
  }
  const hidden = all(".hand[data-hidden]");
  if (
    hidden.some(
      (el) => !el.querySelector(".back,.hidden-tile") || el.innerText.trim(),
    )
  )
    problems.push("hidden face");
  return {
    ratio,
    screenRatio,
    railAngle: angle,
    problems,
    hidden: hidden.length,
    pieces: labels.length,
    humans: motionStats.humans,
    leaks: motionStats.hiddenViolations,
  };
}
launch("visual", async (run) => {
  const refs = {};
  for (const [width, height, touch] of screens)
    for (const id of process.env.P5_DENSE === "1"
      ? ["mah"]
      : ["mah", "poker", "dd"]) {
      const label = id + "-" + width + "x" + height;
      await run(
        label,
        async (p, press, row) => {
          await p.addInitScript(observe);
          row.source =
            id === "dd" ? "offline dist" : "synthetic seat projection";
          const shot = (stage) =>
            p.screenshot({ path: "evidence/" + label + "-" + stage + ".png" });
          if (id === "mah") {
            const g = dense();
            await restore(p, id, g);
            a.equal(
              await p.locator(".river").count(),
              G.sum(
                g.players.map((x) => x.river.filter((t) => !t.called).length),
              ),
            );
            a.ok((await p.locator(".meld").count()) >= 6);
            a.ok(await p.locator(".bottom button:enabled").count());
          } else if (id === "poker") {
            await restore(p, id, pots());
            const dialog = p.locator("dialog[open]");
            await dialog.waitFor();
            const text = await dialog.innerText();
            for (const [i, amount] of [180, 150, 160, 60, 160].entries())
              a.ok(text.includes((i ? "边池 " + i : "主池") + " " + amount));
            await shot("pots");
            await press("close");
            a.equal(await p.locator(".pname").count(), 6);
            a.equal(await p.locator(".piece.board").count(), 5);
          } else {
            await p.goto(file);
            await press("settings");
            await press("motion", "off");
            await press("close");
            await press("enter", "dd");
            await press("start", 0);
            await press("bid", 3);
            await p.locator(".bottom[aria-busy=false]").waitFor();
            a.equal(await p.locator("button.hand:enabled").count(), 20);
          }
          await shot("table");
          row.metrics = await p.evaluate(inspect, id);
          const m = row.metrics;
          a.ok(m.pieces > 0);
          a.ok(Number.isFinite(m.ratio));
          refs[id] ??= m.ratio;
          m.relativeRail = m.ratio / refs[id];
          if (Math.abs(m.relativeRail - 1) > 0.1)
            row.pending =
              "Rail aspect changed by over 10%. Review reflow versus distortion.";
          if (id === "dd") {
            const selected = () =>
              p
                .locator("button.hand.raised")
                .evaluateAll((bs) => bs.map((b) => b.dataset.arg));
            const bs = p.locator("button.hand");
            await p[touch ? "touchscreen" : "mouse"][touch ? "tap" : "click"](
              width / 2,
              height * 0.46,
            );
            a.deepEqual(await selected(), []);
            for (let i = 0; i < 20; i++) {
              const b = bs.nth(i),
                rank = b.locator(".card b"),
                key = await b.getAttribute("data-arg");
              await rank[touch ? "tap" : "click"]();
              a.deepEqual(await selected(), [key]);
              await rank[touch ? "tap" : "click"]();
              a.deepEqual(await selected(), []);
            }
            if (!touch) {
              await bs.first().focus();
              await p.keyboard.press("Space");
              a.deepEqual(await selected(), [
                await bs.first().getAttribute("data-arg"),
              ]);
              await p.keyboard.press("Space");
              a.deepEqual(await selected(), []);
            }
            if (width === 892) {
              // The P2 fan overlaps the centre of the card. Touch the visible
              // rank just as in the 20 individual selection checks above.
              const first = await bs.first().getAttribute("data-arg");
              await bs.first().locator(".card b").tap();
              const choice = await selected();
              a.equal(choice.length, 1);
              a.deepEqual(choice, [first]);
              await p.setViewportSize({ width: height, height: width });
              await p.waitForTimeout(400);
              a.deepEqual(await selected(), choice);
              a.equal(await bs.count(), 20);
            }
          }
          a.equal(m.humans + m.leaks, 0);
          if (id !== "poker") a.ok(m.hidden > 0);
          a.deepEqual(m.problems, []);
        },
        { width, height },
        touch,
      );
    }
});
