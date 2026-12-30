"use strict";
const fs = require("node:fs"),
  path = require("node:path");
const { chromium } = require("playwright");
const { chips, values } = require("../../src/art/chips");
(async () => {
  const b = await chromium.launch({ channel: "chromium" });
  try {
    const prev = await b.newPage({ viewport: { width: 1440, height: 760 } });
    await prev.setContent(
      "<style>" +
        fs.readFileSync("src/card-tables.css", "utf8") +
        'body{margin:0;background:#104273;color:white;font:400 25px/1.35 Segoe UI,Microsoft YaHei,sans-serif}header{padding:40px 68px;background:#121314;display:flex;align-items:center;justify-content:space-between}header strong{font-size:36px;font-weight:300}.values{display:flex;justify-content:space-evenly;text-align:center;margin-top:72px;--chip-size:116px}.values>div{display:grid;gap:15px}.example{display:flex;align-items:center;justify-content:space-evenly;--chip-size:132px;border-top:1px solid #fff4;margin:64px 64px 0;padding-top:42px}.example>div{display:flex;align-items:center;gap:20px}</style><header><strong>闲局　德州扑克</strong>筹码面额</header><div class="values">' +
        [...values]
          .reverse()
          .map((v) => "<div>" + chips(v) + v + "</div>")
          .join("") +
        '</div><div class="example">' +
        [20, 75, 125, 1000]
          .map((v) => "<div>" + chips(v, 500) + v + "</div>")
          .join("") +
        "</div>",
    );
    await prev.screenshot({
      path: path.resolve(process.argv[2] || "evidence/chips.png"),
    });
  } finally {
    await b.close();
  }
})();
