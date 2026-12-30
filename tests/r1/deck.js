"use strict";
const { chromium } = require("playwright");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const assert = require("node:assert/strict");
const { card } = require("../../src/art/deck");
const { standard, rankName } = require("../../src/common");
const press = require("../../src/art/deck/press");

async function preview() {
  const prints = press();
  const styles = readFileSync(
    join(__dirname, "../../src/art/deck.css"),
    "utf8",
  ).replace("DECK_PLATES", () => prints);
  const cards = [...standard(), { r: 16, s: 4 }, { r: 17, s: 4 }];
  assert.equal(new Set(cards.map(card)).size, 54);
  assert.equal(card(null), '<span class="card back"></span>');
  for (let s = 0; s < 4; s++)
    assert.equal(card({ r: 15, s }), card({ r: 2, s }));
  const browser = await chromium.launch({
    channel: process.env.DECK_CHANNEL || "chromium",
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1800, height: 1210 },
    });
    const suits = [0, 1, 2, 3]
      .map((s) =>
        [14, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map((r) => ({ s, r })),
      )
      .flat();
    const sheet = [...suits, ...cards.slice(52), null];
    await page.setContent(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><style>${styles}
      body{margin:0;background:#121314;color:#fff;font:18px "Microsoft YaHei",sans-serif}
      main{display:grid;grid-template-columns:repeat(13,120px);padding:32px 36px;gap:14px;--c:120px}
      header{grid-column:1/-1;margin:0 0 14px;font-size:32px;font-weight:300}
      aside{grid-column:4/-1;align-self:center;color:#ccc;margin-left:28px}
      </style><main><header>闲局　/　扑克牌</header>${sheet.map(card).join("")}<aside>小王　·　大王　·　牌背</aside></main></html>`);
    const result = await page.locator(".card").evaluateAll(async (els) => {
      return Promise.all(
        els.map(async (el) => {
          const src = getComputedStyle(el).backgroundImage;
          const image = new Image();
          image.src = src.slice(5, -2);
          await image.decode();
          const ctx = Object.assign(document.createElement("canvas"), {
            width: 120,
            height: 168,
          }).getContext("2d");
          ctx.drawImage(image, 0, 0, 120, 168);
          const ink = ctx
            .getImageData(0, 0, 120, 168)
            .data.filter((v, i) => i % 4 === 3 && v > 50).length;
          const xml = new DOMParser().parseFromString(
            decodeURIComponent(image.src.split(/,(.*)/s)[1]),
            "image/svg+xml",
          );
          return {
            body: src,
            rank: el.querySelector("b")?.innerText,
            suit: el.querySelector("small")?.textContent,
            indexes: el.querySelectorAll(".xj-index").length,
            pips: xml.querySelectorAll('use[href="#pip"]').length,
            ink,
            errors: xml.querySelectorAll("parsererror").length,
            paths: xml.querySelectorAll("path").length,
          };
        }),
      );
    });
    assert.equal(new Set(result.map(({ body }) => body)).size, 55);
    result.forEach((x, i) => {
      const c = sheet[i];
      assert.equal(x.errors, 0);
      assert(x.ink > 500, "missing artwork " + i);
      if (!c) return;
      const rank = rankName(c.r);
      assert.equal(x.rank, c.s === 4 ? rank[0] : rank);
      assert.equal(x.suit, "♠♥♣♦王"[c.s]);
      assert.equal(x.indexes, 2);
      if (c.r <= 10) assert.equal(x.pips, c.r);
      if (c.r >= 11 && c.r <= 13) assert(x.paths >= 5);
      if (c.r >= 16) assert(x.paths >= 20);
    });
    if (process.argv[2])
      await page.locator("main").screenshot({ path: process.argv[2] });
    console.log(
      "54 faces + one back. Corner ranks, suits, pip counts, decoded artwork and unique plates verified.",
    );
  } finally {
    await browser.close();
  }
}
preview().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
