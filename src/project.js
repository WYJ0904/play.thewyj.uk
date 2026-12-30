"use strict";
const { names, sum } = require("./common");

// Only a detached seat projection crosses into P2. Concealed slots have
// no suit, value, relationship to dealt order or identity across players.
function adapt(v, config, facts = [], log = []) {
  const g = {
    ...v,
    view: v,
    difficulty: config.difficulty,
    style: config.style,
    mode: config.mode,
    n: v.players.length,
    log,
    legal: () => v.legal,
    ended: !!v.ended || v.champion != null,
    players: v.players.map((p, i) => {
      const shown = i === v.seat ? v.hand : p.shown;
      const list =
        shown ??
        Array.from({ length: p.count }, (_, j) => ({
          id: "back-" + i + "-" + j,
        }));
      const row = { ...p, name: names[i] };
      if (v.game === "mah") {
        row.hand = list;
        row.drawn =
          i === v.seat
            ? v.drawn
            : (p.hasDrawn ??
                facts.some((f) => f.kind === "draw" && f.actor === i))
              ? list.at(-1)?.id
              : null;
      } else row.cards = list;
      return row;
    }),
  };
  if (v.game === "mah")
    Object.assign(g, {
      wall: { length: v.left },
      indicators: () => v.indicators,
      seat: (i) => 27 + ((i - v.dealer + 4) % 4),
      furiten: () => !!v.furiten,
      offer: v.legal ?? v.declaration,
      kanCount: v.kanCount ?? v.indicators.length - 1,
    });
  if (v.game === "poker")
    Object.assign(g, {
      pot: () => sum(v.players.map((p) => p.total)),
      live: () => v.players.filter((p) => !p.fold),
      gains: v.result?.gains,
      pots: v.result?.pots,
      results: v.players.map((p) => p.rank),
      watching: !!v.places?.[0] && !v.players[0].count,
    });
  return g;
}
module.exports = { adapt };
