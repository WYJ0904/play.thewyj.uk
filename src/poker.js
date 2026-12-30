"use strict";
const { range, shuffle, names, sum, standard, cmp } = require("./common");
function handScore(cards) {
  const cnt = Array(15).fill(0),
    suits = Array.from({ length: 4 }, () => []);
  for (const c of cards) {
    cnt[c.r]++;
    suits[c.s].push(c.r);
  }
  const ranks = range(13)
    .map((i) => 14 - i)
    .filter((r) => cnt[r] > 0);
  const straight = (rs) => {
    const a = new Set(rs);
    if (a.has(14)) a.add(1);
    for (let i = 14; i >= 5; i--)
      if ([0, 1, 2, 3, 4].every((d) => a.has(i - d))) return i;
    return 0;
  };
  const fs = suits.find((a) => a.length >= 5);
  if (fs) {
    const st = straight(fs);
    if (st) return [8, st];
  }
  const four = ranks.find((r) => cnt[r] === 4);
  if (four) return [7, four, ranks.find((r) => r !== four)];
  const triples = ranks.filter((r) => cnt[r] >= 3),
    pair = ranks.find((r) => r !== triples[0] && cnt[r] >= 2);
  if (triples.length && pair) return [6, triples[0], pair];
  if (fs) return [5, ...fs.sort((a, b) => b - a).slice(0, 5)];
  const st = straight(ranks);
  if (st) return [4, st];
  if (triples.length)
    return [
      3,
      triples[0],
      ...ranks.filter((r) => r !== triples[0]).slice(0, 2),
    ];
  const pairs = ranks.filter((r) => cnt[r] >= 2);
  if (pairs.length >= 2)
    return [
      2,
      ...pairs.slice(0, 2),
      ranks.find((r) => !pairs.slice(0, 2).includes(r)),
    ];
  if (pairs.length)
    return [1, pairs[0], ...ranks.filter((r) => r !== pairs[0]).slice(0, 3)];
  return [0, ...ranks.slice(0, 5)];
}
const pokerNames = [
  "高牌",
  "一对",
  "两对",
  "三条",
  "顺子",
  "同花",
  "葫芦",
  "四条",
  "同花顺",
];
class Poker {
  constructor(opts = {}) {
    this.rng = opts.rng || Math.random;
    this.trace = opts.trace;
    this.difficulty = opts.difficulty || "normal";
    this.n = opts.n || 6;
    if (!Number.isInteger(this.n) || this.n < 2 || this.n > 6)
      throw RangeError("2–6 seats");
    this.players = range(this.n).map((i) => ({ name: names[i], stack: 1000 }));
    this.dealer = this.n - 1;
    this.round = 0;
    this.log = [];
    this.start();
  }
  add(t) {
    this.log.unshift(t);
    this.log = this.log.slice(0, 200);
  }
  start() {
    if (this.players.filter((p) => p.stack > 0).length < 2) {
      this.players.forEach((p) => (p.stack = 1000));
      this.add("积分已重置");
    }
    // Refill eliminated seats between hands, not during a hand.
    this.players.forEach((p) => {
      if (p.stack === 0) p.stack = 1000;
    });
    this.round++;
    this.dealer = (this.dealer + 1) % this.n;
    this.deck = shuffle(standard(), this.rng);
    this.board = [];
    this.phase = "pre";
    this.done = false;
    this.message = "";
    this.high = 10;
    this.minRaise = 10;
    this.raiseClosed = new Set();
    this.log = [];
    this.players.forEach((p) =>
      Object.assign(p, {
        cards: [],
        bet: 0,
        total: 0,
        fold: false,
        action: "",
      }),
    );
    this.trace?.("deal", { round: this.round });
    for (let j = 0; j < 2; j++)
      for (let i = 1; i <= this.n; i++) {
        const actor = (this.dealer + i) % this.n;
        this.dealCard(actor);
      }
    let sb = this.n === 2 ? this.dealer : (this.dealer + 1) % this.n,
      bb = (sb + 1) % this.n;
    const paidSmall = this.pay(sb, 5),
      paidBig = this.pay(bb, 10);
    this.players[sb].action = "小盲 " + paidSmall;
    this.players[bb].action = "大盲 " + paidBig;
    this.trace?.("blinds", { sb, bb, small: 5, big: 10, paidSmall, paidBig });
    this.high = 10;
    this.pending = new Set(this.able());
    this.turn = bb;
    this.add("第 " + this.round + " 局 · 盲注 5 / 10");
    this.advance();
  }
  dealCard(actor) {
    const card = this.deck.pop();
    this.players[actor].cards.push(card);
    this.trace?.card(actor, actor === 0 ? card.id : undefined);
  }
  able() {
    return range(this.n).filter(
      (i) => !this.players[i].fold && this.players[i].stack > 0,
    );
  }
  live() {
    return range(this.n).filter((i) => !this.players[i].fold);
  }
  pay(i, n) {
    let p = this.players[i],
      v = Math.max(0, Math.min(p.stack, n));
    p.stack -= v;
    p.bet += v;
    p.total += v;
    return v;
  }
  pot() {
    return sum(this.players.map((p) => p.total));
  }
  legal(i = this.turn) {
    if (this.done || i !== this.turn || !this.pending.has(i)) return null;
    const p = this.players[i],
      toCall = Math.max(0, this.high - p.bet),
      max = p.stack + p.bet,
      min = this.high + this.minRaise;
    return {
      call: Math.min(p.stack, toCall),
      check: toCall === 0,
      fold: toCall > 0,
      canRaise:
        max > this.high &&
        (!this.raiseClosed.has(i) || toCall >= this.minRaise) &&
        this.able().length > 1,
      min: Math.min(max, min),
      max,
    };
  }
  act(i, kind, target) {
    const l = this.legal(i);
    if (!l) return false;
    const p = this.players[i];
    if (kind === "fold" && !l.fold) return false;
    if (
      kind === "raise" &&
      (!l.canRaise ||
        !Number.isInteger(target) ||
        target < l.min ||
        target > l.max)
    )
      return false;
    if (!["fold", "call", "raise"].includes(kind)) return false;
    const highBefore = this.high,
      previous = p.bet;
    this.pending.delete(i);
    this.raiseClosed.add(i);
    if (kind === "fold") {
      p.fold = true;
      p.action = "弃牌";
    } else if (kind === "call") {
      let a = this.pay(i, l.call);
      p.action = a ? "跟注 " + a : "过牌";
      if (p.stack === 0) p.action += " · 全下";
    } else {
      const before = this.high;
      this.pay(i, target - p.bet);
      this.high = p.bet;
      p.action = p.stack === 0 ? "全下 " + p.bet : "加注至 " + p.bet;
      const full = p.bet - before >= this.minRaise;
      if (full) {
        this.minRaise = p.bet - before;
        this.raiseClosed = new Set([i]);
        this.pending = new Set(this.able().filter((j) => j !== i));
      } else {
        for (const j of this.able())
          if (j !== i && this.players[j].bet < this.high) this.pending.add(j);
      }
    }
    this.trace?.(kind, {
      actor: i,
      amount: p.bet - previous,
      to: p.bet,
      highBefore,
      allIn: !p.stack,
      street: this.phase,
    });
    this.add(p.name + "：" + p.action);
    this.advance();
    return true;
  }
  collect() {
    if (this.trace && this.players.some((p) => p.bet))
      this.trace("collect", {
        street: this.phase,
        bets: this.players.map((p) => p.bet),
      });
  }
  advance() {
    for (let z = 0; z < 6; z++) {
      if (this.live().length === 1) {
        this.finish();
        return;
      }
      for (const i of [...this.pending])
        if (!this.able().includes(i)) this.pending.delete(i);
      if (this.able().length <= 1) {
        this.high = Math.max(...this.live().map((i) => this.players[i].bet));
        for (const i of [...this.pending])
          if (this.players[i].bet >= this.high) this.pending.delete(i);
      }
      if (this.pending.size) {
        for (let j = 1; j <= this.n; j++) {
          let i = (this.turn + j) % this.n;
          if (this.pending.has(i)) {
            this.turn = i;
            return;
          }
        }
      }
      if (this.phase === "river") {
        this.finish();
        return;
      }
      this.collect();
      this.deck.pop();
      this.trace?.("burn");
      const start = this.board.length;
      if (this.phase === "pre") {
        this.board.push(this.deck.pop(), this.deck.pop(), this.deck.pop());
        this.phase = "flop";
      } else if (this.phase === "flop") {
        this.board.push(this.deck.pop());
        this.phase = "turn";
      } else {
        this.board.push(this.deck.pop());
        this.phase = "river";
      }
      this.trace?.(this.phase, { cards: this.board.slice(start) });
      this.high = 0;
      this.minRaise = 10;
      this.raiseClosed = new Set();
      this.players.forEach((p) => {
        p.bet = 0;
        if (!p.fold) p.action = "";
      });
      this.turn = this.dealer;
      this.pending = new Set(this.able());
      this.add({ flop: "翻牌", turn: "转牌", river: "河牌" }[this.phase]);
    }
  }
  finish() {
    const live = this.live(),
      layers = [
        ...new Set(this.players.map((p) => p.total).filter((n) => n > 0)),
      ].sort((a, b) => a - b);
    this.collect();
    if (live.length > 1) this.trace?.("showdown", { seats: live });
    const gains = Array(this.n).fill(0);
    let prev = 0;
    this.pots = [];
    this.results = {};
    for (let i of live) {
      this.results[i] =
        this.board.length === 5
          ? handScore([...this.players[i].cards, ...this.board])
          : [];
    }
    for (const level of layers) {
      const contrib = range(this.n).filter(
          (i) => this.players[i].total >= level,
        ),
        amount = (level - prev) * contrib.length;
      prev = level;
      let elig = contrib.filter((i) => live.includes(i));
      if (!elig.length) elig = contrib; // unmatched contribution refund fallback
      let winners = elig.filter((i) =>
        elig.every(
          (j) => cmp(this.results[i] || [], this.results[j] || []) >= 0,
        ),
      );
      winners.sort(
        (a, b) =>
          ((a - this.dealer + this.n - 1) % this.n) -
          ((b - this.dealer + this.n - 1) % this.n),
      );
      let each = Math.floor(amount / winners.length),
        odd = amount % winners.length;
      this.pots.push({ amount, winners, refund: contrib.length === 1 });
      const payouts = winners.map((actor, j) => {
        const paid = each + (j < odd ? 1 : 0);
        gains[actor] += paid;
        return { actor, amount: paid };
      });
      this.trace?.(contrib.length === 1 ? "refund" : "award", {
        ...this.pots.at(-1),
        payouts,
        pot: this.pots.length - 1,
      });
    }
    for (let i = 0; i < this.n; i++) this.players[i].stack += gains[i];
    this.gains = gains;
    this.done = true;
    this.turn = -1;
    this.message = gains
      .map((v, i) => (v ? this.players[i].name + " +" + v : ""))
      .filter(Boolean)
      .join(" · ");
    this.add("结算：" + this.message);
  }
}
Object.assign(Poker.prototype, require("./pokerAI")({ handScore }));

module.exports = { Poker, handScore, pokerNames };
