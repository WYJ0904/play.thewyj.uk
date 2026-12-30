const { chromium } = require("playwright");
const { pathToFileURL } = require("node:url");
const { a } = require("./common");
const fs = require("node:fs");
const file = pathToFileURL(
  require("node:path").resolve("dist/index.html"),
).href;
const games = { mah: 4, poker: 6, dd: 0 };
const control = (p, c, arg) =>
  p
    .locator(
      '[data-cmd="' +
        c +
        '"]' +
        (arg == null ? "" : '[data-arg="' + arg + '"]'),
    )
    .first();
const input =
  (p, touch) =>
  (...args) =>
    control(p, ...args)[touch ? "tap" : "click"]();
async function launch(name, body) {
  fs.mkdirSync("evidence", { recursive: true });
  const browser = await chromium.launch({
    channel: "chromium",
    headless: !(name === "frames" && process.env.P5_HEADED === "1"),
  });
  const report = { browser: browser.version(), cases: [] };
  async function run(
    label,
    task,
    viewport = { width: 892, height: 412 },
    touch = true,
    origin = "",
    deviceScaleFactor = 1,
  ) {
    const page = await browser.newPage({
      viewport,
      deviceScaleFactor,
      hasTouch: touch,
      isMobile: touch,
      offline: !origin,
    });
    const row = { label, viewport, touch, errors: [] };
    report.cases.push(row);
    page.setDefaultTimeout(10000);
    page.on("pageerror", (e) => row.errors.push(e.stack));
    page.on("console", (m) => {
      if (m.type() === "error") row.errors.push(m.text());
    });
    page.on("request", (r) => {
      if (
        /^https?:/.test(r.url()) &&
        (!origin || new URL(r.url()).origin !== origin)
      )
        row.errors.push(r.url());
    });
    try {
      await task(page, input(page, touch), row);
      a.deepEqual(row.errors, []);
      row.status = row.pending ? "PENDING" : "PASS";
    } catch (e) {
      row.status = "FAIL";
      row.error = e.stack;
      process.exitCode = 1;
      console.error(label, e.message);
      await page
        .screenshot({ path: "evidence/" + name + "-" + label + "-error.png" })
        .catch((err) => row.errors.push(err.message));
    } finally {
      await page.close();
      if (row.errors.length) {
        row.status = "FAIL";
        process.exitCode = 1;
      }
      fs.writeFileSync(
        "evidence/" + name + ".json",
        JSON.stringify(report, null, 2),
      );
      console.log(label, row.status);
    }
  }
  try {
    await body(run, browser);
    a.ok(report.cases.length);
  } finally {
    await browser.close();
  }
}
module.exports = { file, games, launch, input, control };
