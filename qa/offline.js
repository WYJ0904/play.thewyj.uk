const { launch } = require("./web");
const { a } = require("./common");
const app = require("../serve");
let stale = false;
const server = require("node:http").createServer((req, res) => {
  if (stale && req.url === "/sw.js") {
    res.writeHead(200, {
      "Content-Type": "application/javascript",
      "Cache-Control": "no-store",
    });
    res.end(
      "self.addEventListener('install',e=>e.waitUntil(caches.open('xianju-p5-stale')));self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()))",
    );
  } else app.emit("request", req, res);
});
async function main() {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = "http://127.0.0.1:" + server.address().port;
  try {
    await launch("offline", async (run) => {
      await run(
        "reload",
        async (p, tap, row) => {
          await p.goto(origin);
          await p.waitForFunction(() => navigator.serviceWorker.controller);
          row.caches = await p.evaluate(() => caches.keys());
          a.ok(row.caches.length);
          await tap("settings");
          await tap("motion", "off");
          await tap("close");
          await tap("enter", "dd");
          await tap("start", 0);
          await tap("bid", 3);
          await p.locator(".bottom[aria-busy=false]").waitFor();
          const ids = () =>
            p
              .locator("button.hand")
              .evaluateAll((bs) =>
                bs
                  .sort(
                    (a, b) =>
                      a.getBoundingClientRect().left -
                      b.getBoundingClientRect().left,
                  )
                  .map((b) => b.dataset.arg),
              );
          const before = await ids();
          a.equal(before.length, 20);
          await p.context().setOffline(true);
          a.ok((await p.reload()).fromServiceWorker());
          await p.locator(".bottom[aria-busy=false]").waitFor();
          a.deepEqual(await ids(), before);
          for (const route of [
            "/",
            "/mahjong",
            "/poker",
            "/landlord",
            "/settings",
            "/help",
          ]) {
            const r = await p.goto(origin + route);
            a.ok(r.ok() && r.fromServiceWorker());
            a.match(await p.title(), /闲局/);
          }
        },
        { width: 412, height: 892 },
        true,
        origin,
      );
      await run(
        "upgrade",
        async (p, press, row) => {
          stale = true;
          await p.goto(origin);
          await p.waitForFunction(
            async () =>
              navigator.serviceWorker.controller &&
              (await caches.keys()).includes("xianju-p5-stale"),
          );
          // The old client must leave the scope before the waiting worker may
          // activate. Observe version IDs across navigation, not only scriptURL.
          const cdp = await p.context().newCDPSession(p);
          const versions = new Map();
          cdp.on("ServiceWorker.workerVersionUpdated", ({ versions: list }) => {
            for (const item of list)
              if (item.scriptURL === origin + "/sw.js")
                versions.set(item.versionId, item.status);
          });
          await cdp.send("ServiceWorker.enable");
          async function until(predicate, label) {
            const deadline = Date.now() + 10000;
            while (!predicate()) {
              if (Date.now() > deadline)
                throw Error(label + " " + JSON.stringify([...versions]));
              await p.waitForTimeout(50);
            }
          }
          await until(
            () => [...versions.values()].includes("activated"),
            "fixture activation",
          );
          const old = [...versions.keys()];
          stale = false;
          await p.evaluate(async () => {
            const r = await navigator.serviceWorker.ready;
            await r.update();
          });
          const changed = (state) =>
            [...versions].some(
              ([id, status]) => !old.includes(id) && status === state,
            );
          await until(() => changed("installed"), "candidate installation");
          await p.goto("data:text/html,waiting");
          await until(() => changed("activated"), "candidate activation");
          row.versions = [...versions];
          await p.goto(origin);
          row.current = await p.evaluate(() => caches.keys());
          a.ok(!row.current.includes("xianju-p5-stale"));
          a.ok(row.current.some((x) => x.startsWith("xianju-")));
          a.equal(
            await p.evaluate(() => navigator.serviceWorker.controller?.state),
            "activated",
          );
          await p.context().setOffline(true);
          a.ok((await p.reload()).fromServiceWorker());
          await p.locator(".poster").first().waitFor();
          a.equal(await p.locator(".poster").count(), 3);
        },
        { width: 1440, height: 900 },
        false,
        origin,
      );
    });
  } finally {
    server.close();
  }
}
main();
