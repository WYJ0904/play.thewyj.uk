// Rebuild the checked-in PWA PNGs from the approved SVG with Playwright's
// pinned Chromium. The static/offline build itself needs no browser.
"use strict";
const fs = require("node:fs");
const { chromium } = require("playwright");

async function render() {
  const dir = "assets/branding/";
  const svg = fs.readFileSync(dir + "round-logo.svg").toString("base64");
  const browser = await chromium.launch({ channel: "chromium" });
  try {
    const page = await browser.newPage();
    for (const size of [192, 512]) {
      const png = await page.evaluate(
        async ({ size, svg }) => {
          const image = new Image();
          image.src = "data:image/svg+xml;base64," + svg;
          await image.decode();
          const canvas = document.createElement("canvas");
          canvas.width = canvas.height = size;
          canvas.getContext("2d").drawImage(image, 0, 0, size, size);
          return canvas.toDataURL("image/png").split(",")[1];
        },
        { size, svg },
      );
      fs.writeFileSync(
        dir + "icon-" + size + ".png",
        Buffer.from(png, "base64"),
      );
    }
  } finally {
    await browser.close();
  }
}

render().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
