"use strict";

const { tileName } = require("../riichi");

// Engine order: manzu, pinzu, souzu, east/south/west/north, white/green/red.
// Only the three physical red fives use separate engravings. Backs never
// receive a face, even an invisible one.
function tile({ t, red, called, riichi }) {
  const aka = red && (t === 4 || t === 13 || t === 22);
  const index = aka ? 34 + (t - 4) / 9 : Number(t);
  const label = (aka ? "赤" : "") + tileName(t);
  const classes = [
    "tile",
    aka && "aka",
    called && "called",
    riichi && "declared",
  ]
    .filter(Boolean)
    .join(" ");
  return `<span class="${classes}" role="img" aria-label="${label}"><span class="engraved" data-ink="${index}" aria-hidden="true"></span></span>`;
}

module.exports = { tile };
