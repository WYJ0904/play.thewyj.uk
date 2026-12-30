// Original P2 layout regression oracle. This never schedules or renders a frame.
function operationPlan(before, after) {
  const grouped = new Map();
  const push = (key, type, p, old, ms) => {
    if (!grouped.has(key))
      grouped.set(key, { type, seat: p.seat, items: [], ms });
    grouped.get(key).items.push({ p, old });
  };
  for (const p of after.parts.values()) {
    const old = before.parts.get(p.key);
    if (p.kind === "river" && old?.kind === "hand")
      push("discard", "discard", p, old, 780);
    if (p.kind === "meld" && old?.kind !== "meld")
      push("meld", "meld", p, old, 810);
    if (p.kind === "play" && old?.kind === "hand")
      push("play", "play", p, old, 840);
    if (p.kind === "hand" && !old && after.id === "mah") {
      const origin = [...before.parts.values()].find(
        (w) => w.kind === "wall" && !after.parts.has(w.key),
      );
      if (origin) push("draw", "draw", p, origin, 820);
    }
    if (p.kind === "hand" && !old && after.id === "dd")
      push("take", "take", p, old, 760);
    if (p.kind === "board" && !old)
      push(
        "board" + (p.order < 3 ? 0 : p.order),
        "flip",
        p,
        old,
        p.order === 0 ? 1070 : 760,
      );
    if (old?.hidden && !p.hidden && p.kind === old.kind)
      push("show" + p.seat, "show", p, old, 660);
  }
  // A claimed discard may go straight from a hand to the caller's exposed set
  // during one synchronous engine command. Recreate its intermediate stop.
  const meld = grouped.get("meld");
  if (meld) {
    const take = meld.items.find(
      ({ old }) => old?.kind === "hand" && old.seat !== meld.seat,
    );
    if (take)
      grouped.set("claim", {
        type: "claim",
        seat: take.old.seat,
        items: [take],
        ms: 710,
      });
  }
  if (after.id === "poker") {
    for (const [seat, total] of after.totals.entries()) {
      const amount = total - before.totals[seat];
      if (amount > 0)
        grouped.set("pay" + seat, { type: "pay", seat, amount, ms: 850 });
    }
    {
      const folded = [...before.parts.values()].filter(
        (p) => p.kind === "hand" && !after.parts.has(p.key),
      );
      if (folded.length)
        grouped.set("fold", {
          type: "fold",
          seat: folded[0].seat,
          items: folded,
          ms: 650,
        });
    }
  }
  const order = [
    "discard",
    "claim",
    "play",
    "fold",
    "pay",
    "flip",
    "show",
    "take",
    "meld",
    "draw",
  ];
  const queue = [...grouped.values()].sort(
    (a, b) => order.indexOf(a.type) - order.indexOf(b.type),
  );
  if (!queue.length && before.log !== after.log)
    queue.push({ type: "tap", seat: before.turn, ms: 460 });
  if (after.done && !before.done)
    queue.push({ type: "result", ms: after.id === "poker" ? 1720 : 1300 });
  return queue;
}
module.exports = { operationPlan };
