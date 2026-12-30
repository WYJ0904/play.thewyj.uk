"use strict";
// Render the production art at three sizes. No game state is fabricated here.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const { tile } = require("../../src/art/tiles");
const { tileDeck, tileName } = require("../../src/riichi");
const { backTile } = require("../../src/surface");

async function run() {
  const deck = tileDeck();
  assert.equal(deck.length, 136);
  const ids = new Set(deck.map(tile));
  assert.equal(ids.size, 37);
  assert.deepEqual(
    deck.filter((t) => t.red).map((t) => t.t),
    [4, 13, 22],
  );
  assert.equal(backTile, '<span class="tile hidden-tile"></span>');
  const suit = (offset, n = 9) =>
    Array.from({ length: n }, (_, i) => tile({ t: i + offset })).join("");
  const rows = [
    ["万子", suit(0)],
    ["筒子", suit(9)],
    ["索子", suit(18)],
    ["字牌", suit(27, 7) + "<em>牌背</em>" + backTile],
    [
      "赤五",
      deck
        .filter((t) => t.red)
        .map(tile)
        .join("") +
        '<aside><div>手牌</div><section style="--t:38px">' +
        [0, 4, 8, 9, 13, 17, 18, 20, 25, 26, 27, 31, 32, 33]
          .map((t) => tile({ t }))
          .join("") +
        '</section><div>牌河</div><section style="--t:20px">' +
        suit(0) +
        suit(9) +
        suit(18) +
        suit(27, 3) +
        "</section></aside>",
    ],
  ];
  const css = fs.readFileSync(
    path.join(__dirname, "../../src/art/tiles.css"),
    "utf8",
  );
  const browser = await chromium.launch(
    fs.existsSync(chromium.executablePath()) ? { channel: "chromium" } : {},
  );
  try {
    const p = await browser.newPage({
      viewport: { width: 1260, height: 1000 },
      deviceScaleFactor: 1.5,
    });
    await p.setContent(`<!doctype html><html lang="zh-CN"><head>
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
    <style>${css}
    body{background:#121314;color:white;margin:0;padding:36px 60px;font:18px/1.5 "Microsoft YaHei",sans-serif;--t:92px}
    header{display:flex;align-items:baseline;justify-content:space-between;border-bottom:1px solid #ffffff34;margin-bottom:12px;padding-bottom:18px}
    h1{font-size:35px;font-weight:300;margin:0}header span,aside div,em{color:#ccc;font-style:normal}
    article{display:grid;align-items:center;grid-template-columns:88px repeat(9,1fr);justify-items:center;height:167px}
    b{font-size:22px;font-weight:400;justify-self:start}
    aside{grid-column:5/-1;margin-left:26px;justify-self:start}
    aside div{font-size:14px;margin-bottom:4px}
    section{display:flex;gap:2px}
    section+div{margin-top:16px}
    </style></head><body><header><h1>闲局　立直麻将</h1><span>34 种基本牌　/　3 种赤五　/　牌背</span></header>
    ${rows.map(([label, body]) => `<article><b>${label}</b>${body}</article>`).join("")}</body></html>`);
    const result = await p.evaluate(async () => {
      const list = [
        ...document.querySelectorAll("article > .tile:not(.hidden-tile)"),
      ];
      return Promise.all(
        list.map(async (el) => {
          const art = el.firstElementChild;
          const src = getComputedStyle(art).backgroundImage;
          const img = new Image();
          img.src = JSON.parse(src.slice(4, -1));
          await img.decode().catch(() => {
            throw Error(art.dataset.ink + " " + src.slice(0, 150));
          });
          const canvas = document.createElement("canvas");
          canvas.width = 45;
          canvas.height = 60;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, 45, 60);
          const pixels = ctx.getImageData(0, 0, 45, 60).data;
          const coverage = pixels.filter(
            (v, i) => i % 4 === 3 && v > 127,
          ).length;
          if (Number.parseFloat(getComputedStyle(art).backgroundSize) > 93)
            throw Error("Insufficient face margin");
          return {
            id: Number(art.dataset.ink),
            label: el.getAttribute("aria-label"),
            coverage,
          };
        }),
      );
    });
    assert.equal(result.length, 37);
    for (const [i, r] of result.entries()) {
      assert.equal(r.id, i);
      assert.equal(
        r.label,
        i >= 34 ? "赤" + tileName([4, 13, 22][i - 34]) : tileName(i),
      );
      if (i === 31)
        assert.equal(r.coverage, 0); // Japanese haku is unmarked.
      else assert.ok(r.coverage > 130, JSON.stringify(r));
    }
    if (process.argv[2]) {
      fs.mkdirSync(path.dirname(process.argv[2]), { recursive: true });
      await p.screenshot({ path: process.argv[2] });
    }
    console.log(
      "Verified 136 tiles, 37 distinct faces, 3 red fives, unmarked haku and an anonymous back.",
    );
  } finally {
    await browser.close();
  }
}
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
