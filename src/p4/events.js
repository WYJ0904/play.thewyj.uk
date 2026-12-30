"use strict";
// This recorder lives only inside the referee. The engines issue each fact
// where the action happens, including intermediate streets and payouts in
// the same revision. Only the seat-zero view receives its own deal order.
function recorder() {
  let pending = [],
    own,
    order;
  function trace(kind, fields = {}) {
    if (kind === "deal") {
      order = [];
      own = [];
      pending.push({ kind, ...fields, order });
    } else pending.push({ kind, ...fields });
  }
  trace.card = (actor, id) => {
    order.push(actor);
    if (actor === 0) own.push(id);
  };
  function take(v) {
    if (own) v.dealt = own;
    for (const e of pending) {
      if (e.meldIndex !== undefined) {
        e.meld = v.players[e.actor].melds[e.meldIndex];
        delete e.meldIndex;
      }
    }
    if (v.done) trace("settle", { result: v.result });
    const result = structuredClone(pending);
    pending = [];
    own = order = undefined;
    return result;
  }
  return { trace, take };
}
module.exports = { recorder };
