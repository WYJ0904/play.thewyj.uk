"use strict";

// P2 and P3 place the viewer at the bottom (seat zero). Only the already
// projected view comes here. Input commands keep the referee's card IDs.
function rotate(view, events = []) {
  const { seat, players, game } = view;
  const n = players.length;
  if (!Number.isInteger(seat) || seat < 0 || seat >= n)
    throw RangeError("无效的本座编号");
  // Preserve the hidden respondent (null) and inactive seats (-1).
  const local = (i) => (Number.isInteger(i) && i >= 0 ? (i + n - seat) % n : i);
  // Arrays indexed by seat change order. Ordered lists of seats (e.g. odd
  // chips, multiple ron) keep their order and only change their elements.
  const indexed = (a) => a.slice(seat).concat(a.slice(0, seat));
  function ids(o, ...keys) {
    for (const k of keys) if (Object.hasOwn(o, k)) o[k] = local(o[k]);
  }
  function settlement(r) {
    if (!r) return;
    if (game === "poker") {
      r.gains = indexed(r.gains);
      for (const p of r.pots) p.winners = p.winners.map(local);
      for (const p of r.out ?? []) ids(p, "seat");
    } else if (game === "mah") {
      ids(r, "from");
      r.delta = indexed(r.delta);
      r.net = indexed(r.net);
      if (r.tenpai) r.tenpai = r.tenpai.map(local);
      if (r.nagashi) r.nagashi = r.nagashi.map(local);
      // score.fenpei is in wind order starting from East, not seat order.
      for (const w of r.winners ?? []) ids(w, "i");
    } else ids(r, "winner");
  }

  const v = structuredClone(view);
  v.players = indexed(v.players);
  ids(v, "seat", "turn", "dealer", "champion", "bidder", "landlord", "last");
  if (v.places) v.places = indexed(v.places);
  if (v.blinds) ids(v.blinds, "sb", "bb");
  if (v.score) v.score = indexed(v.score);
  if (game === "mah") {
    v.scores = indexed(v.scores);
    if (v.legal) ids(v.legal, "from");
    if (v.declaration) ids(v.declaration, "from");
    for (const p of v.players) for (const m of p.melds) ids(m, "from");
  }
  settlement(v.result);
  // The legacy result heading renders text into markup.
  if (v.message)
    v.message = v.message
      .replace(/第\s*([1-6])\s*席/g, (_, k) => {
        const i = local(Number(k) - 1);
        return i === 0 ? "你" : "第 " + (i + 1) + " 席";
      })
      .replace(/[<>&"']/g, (c) => "＜＞＆＂＇"["<>&\"'".indexOf(c)]);

  // Clone separately because a settle or meld fact can share a reference
  // with the view before transport. Never rotate a shared object twice.
  const facts = structuredClone(events);
  for (const e of facts) {
    ids(e, "actor", "from", "seat", "sb", "bb");
    for (const k of ["order", "seats", "winners", "tenpai", "nagashi"])
      if (e[k]) e[k] = e[k].map(local);
    if (e.bets) e.bets = indexed(e.bets);
    for (const p of e.payouts ?? []) ids(p, "actor");
    if (e.meld) ids(e.meld, "from");
    if (e.kind === "settle") settlement(e.result);
  }
  return { view: v, events: facts };
}
module.exports = { rotate };
