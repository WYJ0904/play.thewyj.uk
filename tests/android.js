const { _android } = require("playwright"),
  fs = require("fs"),
  assert = require("node:assert/strict");
async function main() {
  const [d] = (await _android.devices()).filter(
    (d) => d.serial() === "emulator-5582",
  );
  assert.ok(d);
  assert.match(
    (await d.shell("getprop ro.boot.qemu.avd_name")).toString(),
    /PlayLocal/,
  );
  try {
    const view = await d.webView({
      pkg: "uk.thewyj.playprobe",
      timeout: 20000,
    });
    const p = await view.page();
    p.setDefaultTimeout(30000);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.evaluate(() => {
      sessionStorage.clear();
      history.replaceState(
        {},
        "",
        location.pathname.startsWith("/android_asset") ? "#/" : location.href,
      );
    });
    await p.reload();
    await p.locator(".poster").first().waitFor();
    const report = await p.evaluate(() => ({
      ua: navigator.userAgent,
      viewport: [innerWidth, innerHeight],
      dpr: devicePixelRatio,
    }));
    console.log(report);
    fs.mkdirSync("evidence", { recursive: true });
    const tap = async (cmd, arg) => {
      const loc = p
        .locator(
          '[data-cmd="' +
            cmd +
            '"]' +
            (arg != null ? '[data-arg="' + arg + '"]' : ""),
        )
        .first();
      await loc.click();
      await p.waitForTimeout(250);
    };
    const shot = async (id) => {
      await p.waitForTimeout(400);
      await p.screenshot({ path: "evidence/android-" + id + ".png" });
      assert.ok(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      );
    };
    await shot("lobby");
    for (const [id, mode] of [
      ["mah", 4],
      ["poker", 2],
      ["dd", 0],
    ]) {
      await tap("enter", id);
      await tap("start", mode);
      await shot(id);
      if (id === "mah") {
        await tap("choose");
        await tap("discard");
      }
      if (id === "poker") {
        await tap("call");
      }
      if (id === "dd") {
        await tap("bid", 3);
        await tap("hint");
        await tap("play");
      }
      await p.locator(".bottom button:enabled").first().waitFor();
      if (await p.locator("dialog[open]").count()) await tap("close");
      await tap("log");
      await p.locator(".entry").first().waitFor();
      assert.ok((await p.locator(".entry").count()) > 0);
      await shot(id + "-log");
      await tap("close");
      await tap("home");
      console.log(id, "ok");
    }
    assert.deepEqual(errors, []);
    fs.writeFileSync(
      "evidence/android.json",
      JSON.stringify({ ...report, errors }, null, 2),
    );
  } finally {
    await d.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
