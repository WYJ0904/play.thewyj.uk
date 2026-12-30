"use strict";
const { ddClass, ddBeats } = require("../landlord");
function options(game, g) {
  const l = g.legal();
  if (game !== "mah") return l;
  if (g.phase === "offer") {
    const { type, from, t, options = [] } = l;
    return {
      type,
      from,
      t,
      options: options.map(({ kind, types }) => ({ kind, types })),
    };
  }
  return {
    discard: l.discard,
    riichi: l.riichi,
    tsumo: !!l.tsumo,
    abort: l.abort,
    kan: l.kan,
    kakan: l.kakan,
  };
}
// Closed kan announces the type. Put a red five on the exposed side, but
// never reveal the IDs or the acquisition order of the two backs.
function visibleMeld(m, seat, index) {
  if (m.open) return { ...m, added: !!m.added };
  const faces = [...m.tiles].sort((a, b) => a.id - b.id);
  const hidden = (j) => ({
    t: m.t,
    id: "hidden-" + seat + "-" + index + "-" + j,
  });
  return { ...m, tiles: [hidden(0), faces[0], faces[1], hidden(3)] };
}
function cashBlinds(g) {
  const sb = g.n === 2 ? g.dealer : (g.dealer + 1) % g.n,
    bb = (sb + 1) % g.n;
  const opening = (i) =>
    g.players[i].stack + g.players[i].total - (g.done ? g.gains[i] : 0);
  return {
    small: 5,
    big: 10,
    sb,
    bb,
    paidSmall: Math.min(opening(sb), 5),
    paidBig: Math.min(opening(bb), 10),
  };
}
// No engine objects, untrusted log text, strategy seeds or hidden ordering cross this boundary.
function project(game, g, seat = null, played = []) {
  const own = g.players[seat],
    acting = !!own && !g.done && g.turn === seat;
  const v = {
    game,
    seat,
    turn: g.phase === "offer" && !acting ? null : g.turn,
    done: g.done,
    message: g.message,
    phase: g.phase,
    round: g.round,
    legal: acting ? options(game, g) : null,
  };
  if (game === "mah") {
    const winners = g.done ? (g.result.winners ?? []) : [];
    if (winners.some(({ i }) => g.players[i].riichi))
      v.ura = g.indicators().map((_, j) => g.dead[5 + j * 2]);
    if (own) v.furiten = own.hand.length % 3 === 1 && g.furiten(seat);
    Object.assign(v, {
      latest: g.latest,
      kanCount: g.kanCount,
      upgrade: !!g.upgrade,
      dealer: g.dealer,
      wind: g.wind,
      scores: g.scores,
      length: g.length,
      honba: g.honba,
      sticks: g.sticks,
      left: g.wall.length,
      indicators: g.indicators(),
      hand: own?.hand,
      drawn: own?.drawn,
      players: g.players.map((p, i) => ({
        count: p.hand.length,
        hasDrawn: p.drawn != null,
        ...(winners.some((w) => w.i === i)
          ? {
              shown: [...p.hand].sort(
                (a, b) =>
                  (a.id === p.drawn) - (b.id === p.drawn) || a.id - b.id,
              ),
            }
          : {}),
        river: p.river,
        melds: p.melds.map((m, k) => visibleMeld(m, i, k)),
        riichi: p.riichi,
      })),
      result: g.done ? g.result : null,
      ended: g.ended,
    });
  } else if (game === "poker") {
    const show = g.done && g.live().length > 1;
    Object.assign(v, {
      dealer: g.dealer,
      board: g.board,
      high: g.high,
      hand: own?.cards,
      blinds: g.blinds ?? cashBlinds(g),
      players: g.players.map((p, i) => ({
        action: p.action,
        count: p.cards.length,
        stack: p.stack,
        bet: p.bet,
        total: p.total,
        fold: p.fold,
        ...(show && !p.fold ? { shown: p.cards, rank: g.results[i] } : {}),
      })),
      places: g.places,
      champion: g.champion,
      result: g.done ? { pots: g.pots, gains: g.gains, out: g.out } : null,
    });
  } else {
    Object.assign(v, {
      hand: own?.cards,
      players: g.players.map((p) => ({
        count: p.cards.length,
        action: p.action,
      })),
      current: g.current,
      last: g.last,
      rob: g.rob,
      bidTop: g.bidTop,
      bidder: g.bidder,
      landlord: g.landlord,
      bottom: g.landlord < 0 ? [] : g.bottom,
      played,
      mult: g.mult,
      score: g.score,
      result: g.done ? { winner: g.last, spring: g.spring } : null,
    });
  }
  return structuredClone(v);
}
function errorFor(v, a) {
  const l = v.legal;
  if (!l || !a) return "当前没有行动权";
  const { type: t, arg: x } = a;
  if (v.game === "poker") {
    if (t === "call" || (t === "fold" && l.fold)) return "";
    if (t === "raise") {
      if (!l.canRaise) return "当前不能加注，可能为短全下未重开或无人可以跟注";
      return Number.isInteger(x) && x >= l.min && x <= l.max
        ? ""
        : "加注至本街总额 " + l.min + " 至 " + l.max + "，须为整数";
    }
    return "可过牌时本桌不提供弃牌";
  }
  if (v.game === "dd") {
    if (l.bids)
      return t === "bid" && l.bids.includes(x)
        ? ""
        : "请选择可用叫分或叫抢选项";
    if (t === "pass") return l.pass ? "" : "首出不能选择 Pass";
    if (t !== "play" || !Array.isArray(x) || !x.length || x.length > 20)
      return "请选择要出的牌";
    const cards = v.hand.filter((c) => x.includes(c.id));
    if (cards.length !== x.length) return "不能重复选牌或使用手牌以外的牌";
    const c = ddClass(cards);
    if (!c) return "牌型不成立，请检查连牌范围和附件";
    return ddBeats(c, v.current?.combo)
      ? ""
      : "须同型同长度且更大，或使用能压制的炸弹";
  }
  if (l.type)
    return t === "respond" &&
      (x === "pass" ||
        (l.type === "ron" && x === "ron") ||
        (Number.isInteger(x) && l.options[x]))
      ? ""
      : "请选择当前鸣牌、荣和或过";
  if (t === "tsumo" || t === "abort")
    return l[t]
      ? ""
      : t === "tsumo"
        ? "须摸入和牌且有役，宝牌本身不成役"
        : "未满足首巡九种九牌条件";
  if (t === "riichi" && !l.riichi.includes(x))
    return "立直须门清、舍后听牌、至少 1000 点且余 4 张以上";
  if (
    ["ankan", "kakan", "discard", "riichi"].includes(t) &&
    l[t === "ankan" ? "kan" : t].includes(x)
  )
    return "";
  return "请检查手牌、立直后的摸切限制、食替与杠条件";
}
// A table's bots stay in every preflop betting round. This changes strategy,
// not legal actions: human advice and timeout handling may still fold.
function botPolicy(v, action, { hint = false, allowPreflopFold = false } = {}) {
  return v.game === "poker" &&
    v.phase === "pre" &&
    action.type === "fold" &&
    !hint &&
    !allowPreflopFold
    ? { type: "call" }
    : action;
}
function fallback(v, policy) {
  const l = v.legal;
  if (!l) throw Error("无行动权");
  if (v.game === "poker")
    return botPolicy(v, { type: l.fold ? "fold" : "call" }, policy);
  if (v.game === "dd")
    return l.bids
      ? { type: "bid", arg: 0 }
      : l.pass
        ? { type: "pass" }
        : { type: "play", arg: [v.hand[0].id] };
  if (l.type)
    return { type: "respond", arg: l.type === "ron" ? "ron" : "pass" };
  return l.tsumo ? { type: "tsumo" } : { type: "discard", arg: l.discard[0] };
}
module.exports = { project, errorFor, fallback, botPolicy, visibleMeld };
