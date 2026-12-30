"use strict";
const { visibleMeld } = require("./view");
function resultRows(config, id, handId, g, frames) {
  const { game, mode } = config;
  const common = { ...config, matchId: id, handId, rulesVersion: 1 };
  const rows = [];
  const add = (unit, fields) =>
    rows.push({
      ...common,
      key: id + "/" + (unit === "match" ? unit : handId),
      unit,
      ...fields,
    });
  if (game === "mah") {
    // A later riichi deposit mutates the live scores in place.
    const r = g.result, scores = [...g.scores];
    add("hand", {
      win: !!r.winners?.some((w) => w.i === 0),
      dealtIn: r.from === 0,
      net: r.net[0],
      scores,
    });
    if (g.ended) {
      const place = 1 + g.scores.filter((x) => x > g.scores[0]).length;
      add("match", { place, win: place === 1, scores });
    }
  } else if (game === "dd") {
    const role = g.landlord === 0 ? "地主" : "农民";
    const win = (g.last === g.landlord) === (g.landlord === 0);
    const net = g.bidTop * g.mult * (g.landlord === 0 ? 2 : 1) * (win ? 1 : -1);
    add("hand", { role, win, net, spring: g.spring });
  } else {
    if (g.players[0].cards.length) {
      const net = g.gains[0] - g.players[0].total;
      const vpip = frames.some((f) =>
        f.events.some(
          (e) =>
            e.actor === 0 &&
            e.street === "pre" &&
            e.amount > 0 &&
            ["raise", "call"].includes(e.kind),
        ),
      );
      add("hand", { win: net > 0, net, vpip });
    }
    if (mode === "tournament" && g.champion != null)
      add("match", {
        win: g.champion === 0,
        place: g.places[0],
        places: g.places,
      });
  }
  return rows;
}
function statistics(records, filter = {}) {
  const groups = new Map(),
    seen = new Set();
  for (const r of records) {
    if (seen.has(r.key) || Object.entries(filter).some(([k, v]) => r[k] !== v))
      continue;
    seen.add(r.key);
    const { game, mode, unit, role = "", difficulty, style, rulesVersion } = r;
    const fields = { game, mode, unit, role, difficulty, style, rulesVersion };
    const key = JSON.stringify(fields);
    const g = groups.get(key) ?? {
      ...fields,
      count: 0,
      wins: 0,
      net: 0,
      dealtIn: 0,
      vpip: 0,
      places: [],
    };
    g.count++;
    g.wins += Number(r.win);
    g.net += r.net ?? 0;
    g.dealtIn += Number(!!r.dealtIn);
    g.vpip += Number(!!r.vpip);
    if (r.place) g.places.push(r.place);
    g.winRate = g.wins / g.count;
    groups.set(key, g);
  }
  return [...groups.values()];
}
// Replay owns a detached history. There is no submit or storage capability.
function replay(frames, personal = false) {
  const copy = structuredClone(frames);
  return {
    length: copy.length,
    at(index) {
      if (!Number.isInteger(index) || index < 0 || index >= copy.length)
        throw RangeError("回放步数");
      const frame = structuredClone(copy[index]);
      // Old P4 archives stored physical IDs on the backs of a closed kan.
      // Mask those reads without writing to, or re-sorting, the old archive.
      if (frame.view.game === "mah") {
        frame.view.players.forEach((p, seat) => {
          p.melds.forEach((m, k) => {
            if (!m.open && typeof m.tiles[0].id === "number")
              p.melds[k] = visibleMeld(m, seat, k);
          });
        });
        for (const e of frame.events) {
          if (e.meld && !e.meld.open && typeof e.meld.tiles[0].id === "number")
            e.meld = frame.view.players[e.actor].melds.find(
              (m) => !m.open && m.t === e.meld.t,
            );
        }
      }
      if (!personal) {
        delete frame.view.hand;
        delete frame.view.drawn;
        delete frame.view.dealt;
        delete frame.view.furiten;
        frame.view.seat = null;
        if (frame.view.phase === "offer") frame.view.turn = null;
      }
      return frame;
    },
  };
}
module.exports = { statistics, replay, resultRows };
