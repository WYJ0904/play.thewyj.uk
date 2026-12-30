"use strict";
const {
  counts,
  shanten,
  shapes,
  terminal,
  nextDora,
  scoreMah,
  tileName,
} = require("../riichi");
const { range, sum } = require("../common");
const values = (v, t) =>
  t >= 31 || t === v.wind || t === 27 + ((v.seat - v.dealer + 4) % 4);
function danger(v, t, seen) {
  return v.players.flatMap((p, i) => {
    if (!p.riichi || i === v.seat) return [];
    const safe = p.river.some((x) => x.t === t);
    const suji =
      t < 27 &&
      p.river.some(
        (x) =>
          Math.floor(x.t / 9) === Math.floor(t / 9) && Math.abs(x.t - t) === 3,
      );
    const risk = safe
      ? 0
      : (t >= 27
          ? Math.max(0, 4 - seen[t]) * 0.23
          : suji
            ? 0.52
            : terminal(t)
              ? 0.7
              : 1) * (i === v.dealer ? 1.4 : 1);
    return [{ seat: i, safe, risk }];
  });
}
function chooseCall(v, b) {
  const { options, t } = v.legal,
    me = v.players[v.seat];
  const c = counts(v.hand),
    before = shanten(c, me.melds.length);
  const simple = [...v.hand, ...me.melds.flatMap((m) => m.tiles), t].every(
    (x) => !terminal(x.t),
  );
  const threatened = v.players.some((p) => p.riichi);
  return options.findIndex((call) => {
    if (!(call.kind !== "chi" && values(v, t.t)) && !simple) return false;
    const after = c.slice();
    for (const x of call.types) after[x]--;
    const steps = shanten(after, me.melds.length + 1);
    return (
      steps < before &&
      (b.style === 1 || steps <= (threatened ? 0 : 2 + b.style))
    );
  });
}
function riichi(v, b) {
  const { hand, seat, legal: l, players, scores } = v,
    me = players[seat];
  if (l.type) {
    const idx = l.type === "ron" ? "ron" : chooseCall(v, b);
    return {
      action: { type: "respond", arg: idx === -1 ? "pass" : idx },
      reason:
        idx === "ron"
          ? "已有役，可荣和"
          : idx === -1
            ? "保留门清或回避风险"
            : "役牌或断幺方向可推进向听",
    };
  }
  if (l.tsumo) return { action: { type: "tsumo" }, reason: "有役和牌，可自摸" };
  const fixed = me.melds.flatMap((m) => m.tiles);
  const vis = counts([
    ...hand,
    ...v.indicators,
    ...players.flatMap((p) => [
      ...p.river.filter((t) => !t.called),
      ...p.melds.flatMap((m) => m.tiles),
    ]),
  ]);
  const threats = players.filter((p, i) => p.riichi && i !== seat).length;
  const gap = scores[seat] - Math.max(...scores.filter((_, i) => i !== seat));
  const final = v.round === v.length - 1;
  const guard = b.hint
    ? 1
    : (1 - b.style * 0.34) *
      (final && gap > 0 ? 1.6 : final && gap < -4000 ? 0.55 : 1) *
      (v.left < 18 ? 1.25 : 1);
  const dora = v.indicators.map((x) => nextDora(x.t));
  const n = me.melds.length,
    c = counts(hand),
    list = [];
  if (l.abort && shanten(c, n) >= 4)
    return { action: { type: "abort" }, reason: "九种九牌且离听牌较远" };
  if (!threats && l.kan.length)
    return {
      action: { type: "ankan", arg: l.kan[0] },
      reason: "可合法暗杠并补牌",
    };
  if (!threats && l.kakan.length && b.style >= 0)
    return {
      action: { type: "kakan", arg: l.kakan[0] },
      reason: "无人立直，可加杠，仍有抢杠风险",
    };
  for (const x of hand) {
    if (
      !l.discard.includes(x.id) ||
      list.some((o) => o.t === x.t && o.red === x.red)
    )
      continue;
    if (!b.step()) break;
    const rest = hand.filter((y) => y !== x),
      a = counts(rest),
      sh = shanten(a, n);
    const risks = danger(v, x.t, vis);
    const yaku =
      Number([...fixed, ...rest].every((y) => !terminal(y.t))) +
      Number(
        a.some((k, t) => k >= 3 && values(v, t)) ||
          me.melds.some((m) => m.kind === "trip" && values(v, m.t)),
      );
    // At the beginner hint level explain direct shapes only. Other profiles
    // also weigh future connections through a missing middle tile.
    const beginner = b.hint && b.level === 0;
    const links = sum(
      a.map((k, t) =>
        !k
          ? 0
          : (k > 1 ? 3 : 0) +
            (t < 27 && t % 9 < 8 && a[t + 1] ? 2 : 0) +
            (!beginner && t < 27 && t % 9 < 7 && a[t + 2] ? 1 : 0),
      ),
    );
    const value =
      links -
      100 * sh -
      (dora.includes(x.t) ? 9 : 0) -
      (x.red ? 8 : 0) +
      (b.level ? yaku * (6 - b.style * 2) : 0) +
      b.style * (terminal(x.t) ? 3 : 0) -
      (b.style < 0 && values(v, x.t) ? 4 : 0);
    const defense =
      sum(risks.map((r) => r.risk)) *
      guard *
      (b.hint ? [5, 24, 48] : [8, 48, 95])[b.level] *
      (sh === 0 ? 0.42 : sh >= 2 ? 1.45 : 1);
    list.push({ ...x, sh, risks, yaku, score: value - defense, rest, a });
  }
  if (!list.length) return;
  list.sort((a, b) => b.score - a.score);
  const min = Math.min(...list.map((o) => o.sh));
  for (const o of list) {
    // A suggestion looks one stage less far and omits the yaku-by-wait pass.
    if (
      !b.level ||
      o.sh !== min ||
      o.sh > b.level - Number(b.hint) ||
      !b.more()
    )
      continue;
    let outs = 0,
      ron = 0,
      complete = true;
    for (let t = 0; t < 34; t++) {
      if (vis[t] >= 4) continue;
      if (!b.step()) {
        complete = false;
        break;
      }
      o.a[t]++;
      const good = o.sh === 0 ? shapes(o.a, n).length : shanten(o.a, n) < o.sh;
      o.a[t]--;
      if (!good) continue;
      outs += 4 - vis[t];
      if (!b.hint && b.level === 2 && o.sh === 0) {
        const win = { t, red: false };
        const s = scoreMah([...o.rest, win], me.melds, win, {
          i: seat,
          seat: 27 + ((seat - v.dealer + 4) % 4),
          wind: v.wind,
          from: (seat + 3) % 4,
          dora,
          riichi: me.riichi,
        });
        if (s) ron += 4 - vis[t];
      }
    }
    if (complete) {
      o.outs = outs;
      o.ron = ron;
      o.score += Math.min(45, outs * (o.sh === 0 ? 4 : 1.2)) + ron * 1.5;
    }
  }
  const best = list.sort((a, b) => b.score - a.score)[0];
  const declare =
    l.riichi.includes(best.id) &&
    best.outs !== 0 &&
    (!threats || guard < 1.3) &&
    !(final && gap > 0 && best.ron > 0);
  const { sh, outs, risks, yaku } = best;
  return {
    action: { type: declare ? "riichi" : "discard", arg: best.id },
    info: { sh, outs, risks, yaku, gap },
    reason:
      "打 " +
      tileName(best.t) +
      "，" +
      (sh === 0 ? "听牌" : sh + " 向听") +
      (outs == null ? "" : "，可见信息估计有效牌至多 " + outs + " 张") +
      risks
        .map(
          (r) =>
            "，对 " + (r.seat + 1) + " 席" + (r.safe ? "为现物" : "仍有风险"),
        )
        .join(""),
  };
}
module.exports = { riichi, chooseCall, danger };
