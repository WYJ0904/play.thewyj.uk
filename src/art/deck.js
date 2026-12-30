"use strict";
const { rankName } = require("../common");

// Share the same 54 printings across both games. Neither game ids nor the
// landlord's alternate internal rank for a two belong on a printed card.
const faces = new Map();
const back = '<span class="card back"></span>';
function card(c) {
  if (!c || !Number.isInteger(c.r) || c.r < 2 || c.r > 17) return back;
  if (c.r < 16 && (!Number.isInteger(c.s) || c.s < 0 || c.s > 3)) return back;
  const rank = rankName(c.r);
  const joker = c.r === 16 || c.r === 17;
  const code = joker ? (c.r === 17 ? "RJ" : "BJ") : rank + "SHCD"[c.s];
  if (!faces.has(code)) {
    const red = joker ? c.r === 17 : c.s % 2;
    const name = (joker ? "" : ["黑桃", "红桃", "梅花", "方片"][c.s]) + rank;
    const value = joker ? rank[0] : rank;
    const symbol = joker ? "王" : "♠♥♣♦"[c.s];
    const face = `<span class="card xj-card xj-${code}${red ? " red" : ""}${joker ? " xj-joker" : ""}${rank === "10" ? " xj-ten" : ""}" role="img" aria-label="${name}"><span class="xj-index"><b>${value}</b><small>${symbol}</small></span><span class="xj-index" aria-hidden="true"><span>${value}</span><small>${symbol}</small></span></span>`;
    faces.set(code, face);
  }
  return faces.get(code);
}

module.exports = { card };
