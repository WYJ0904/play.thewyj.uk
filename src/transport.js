// Only seat-visible state crosses this boundary. Never send the local engine snapshot.
function project(id, g, i = 0) {
  const view = {
    id,
    turn: g.turn,
    phase: g.phase,
    done: g.done,
    action: g.log[0] || "开局",
    players: g.players.map((p, j) => {
      const reveal =
        i === j ||
        (g.done &&
          ((id === "poker" && !p.fold && g.live().length > 1) ||
            (id === "mah" && g.result.winners?.some((w) => w.i === j))));
      const cards = p.hand || p.cards;
      return {
        name: p.name,
        score: p.stack ?? g.score?.[j] ?? g.scores?.[j],
        count: cards.length,
        cards: reveal ? cards : undefined,
        river: p.river,
        melds: p.melds,
        action: p.action,
      };
    }),
  };
  if (id === "mah") {
    view.indicators = g.indicators();
    view.left = g.wall.length;
    view.win = g.result?.t;
  }
  if (id === "poker") {
    view.board = g.board;
    view.pot = g.pot();
  }
  if (id === "dd") {
    view.board = g.phase === "bid" ? [] : g.bottom;
    view.trick = g.current?.cards;
  }
  return structuredClone(view);
}
function localTransport(apply) {
  let revision = 0;
  return {
    revision: () => revision,
    send(expected, ...args) {
      if (expected !== revision || !apply(...args)) return false;
      revision++;
      return true;
    },
  };
}
module.exports = { project, localTransport };
