// Same 892×412 cutouts, density and tolerances as the P2 inset check.
// No system settings or attached device are used.
const { file, launch, games } = require("./web");
const { a } = require("./common");
launch("safe", async (run) => {
  for (const [left, right] of [
    [48, 0],
    [0, 48],
  ])
    for (const [id, mode] of Object.entries(games)) {
      const label = id + "-" + (left ? "left" : "right");
      await run(
        label,
        async (p, tap, row) => {
          const cdp = await p.context().newCDPSession(p);
          row.insets = { left, right, top: 0, bottom: 0 };
          await cdp.send("Emulation.setSafeAreaInsetsOverride", {
            insets: row.insets,
          });
          await p.goto(file);
          a.match(await p.title(), /闲局/);
          await tap("settings");
          await tap("motion", "off");
          await tap("close");
          await tap("enter", id);
          await tap("start", mode);
          if (id === "dd") await tap("bid", 3);
          await p
            .locator(".bottom[aria-busy=false] button:enabled")
            .first()
            .waitFor();
          row.metrics = await p.evaluate(() => {
            function box(b) {
              const { x, y, width, height } = b.getBoundingClientRect();
              return { x, y, width, height, cmd: b.dataset.cmd };
            }
            return {
              size: [innerWidth, innerHeight, devicePixelRatio],
              top: getComputedStyle(document.querySelector(".table header"))
                .paddingTop,
              buttons: [
                ...document.querySelectorAll(
                  ".table header button,.bottom button",
                ),
              ].map(box),
              cards: document.querySelectorAll("button.hand").length,
            };
          });
          const m = row.metrics;
          a.deepEqual(m.size, [892, 412, 2.625]);
          a.equal(m.top, "24px");
          a.ok(m.buttons.length >= 5);
          for (const r of m.buttons)
            a.ok(
              r.width > 0 &&
                r.height > 0 &&
                r.x >= left &&
                r.x + r.width <= 892 - right &&
                r.y >= 23 &&
                r.y + r.height <= 398,
              JSON.stringify(r),
            );
          await p.screenshot({
            path: "evidence/safe-" + label + ".png",
            scale: "css",
          });
          if (id === "mah") {
            a.equal(m.cards, 14);
            await tap("choose");
            await tap("discard");
            await p.locator(".river,.meld.piece").first().waitFor();
          }
          if (id === "dd") {
            a.equal(m.cards, 20);
            const corner = p.locator("button.hand .card b").nth(17);
            await corner.tap();
            a.equal(await p.locator("button.hand.raised").count(), 1);
            await corner.tap();
            a.equal(await p.locator("button.hand.raised").count(), 0);
          }
          if (id === "poker") await tap("call");
          await tap("home");
          await p.locator(".lobby").waitFor();
        },
        { width: 892, height: 412 },
        true,
        "",
        2.625,
      );
    }
});
