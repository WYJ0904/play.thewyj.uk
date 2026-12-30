"use strict";
const { range, shuffle, names, sum, standard, rankName } = require("./common");
const ddNames = {
  single: "单张",
  pair: "对子",
  triple: "三张",
  triple1: "三带一",
  triple2: "三带二",
  straight: "顺子",
  pairs: "连对",
  plane: "飞机",
  plane1: "飞机带单",
  plane2: "飞机带对",
  four1: "四带二单",
  four2: "四带二对",
  bomb: "炸弹",
  rocket: "王炸",
};
const ddDeck = () => [
  ...standard().map((c) => ({ ...c, r: c.r === 2 ? 15 : c.r })),
  { id: 52, r: 16, s: 4 },
  { id: 53, r: 17, s: 4 },
];
const consecutive = (a) =>
  a.length > 0 && a[a.length - 1] < 15 && a.every((v, i) => v === a[0] + i);
const groupRanks = (cards) => {
  let m = {};
  for (let c of cards) (m[c.r] ??= []).push(c);
  return m;
};
function ddClass(cards) {
  let n = cards.length;
  if (!n) return null;
  const m = groupRanks(cards),
    rs = Object.keys(m)
      .map(Number)
      .sort((a, b) => a - b),
    of = (x) => rs.filter((r) => m[r].length === x);
  const make = (type, r, len = 1) => ({ type, r, len, n });
  if (n === 2 && rs[0] === 16 && rs[1] === 17) return make("rocket", 17);
  if (rs.length === 1)
    return make(["", "single", "pair", "triple", "bomb"][n], rs[0]);
  if (n === 4 && of(3).length === 1) return make("triple1", of(3)[0]);
  if (n === 5 && of(3).length === 1 && of(2).length === 1)
    return make("triple2", of(3)[0]);
  if (n >= 5 && of(1).length === n && consecutive(rs))
    return make("straight", rs.at(-1), n);
  if (n >= 6 && n % 2 === 0 && of(2).length === n / 2 && consecutive(rs))
    return make("pairs", rs.at(-1), rs.length);
  if (n >= 6 && n % 3 === 0 && of(3).length === n / 3 && consecutive(rs))
    return make("plane", rs.at(-1), rs.length);
  // Planes: contiguous triples; wings cannot use the core ranks.
  for (const [div, type] of [
    [4, "plane1"],
    [5, "plane2"],
  ]) {
    if (n % div) continue;
    let k = n / div;
    if (k < 2) continue;
    for (let start = 3; start + k - 1 <= 14; start++) {
      let core = range(k).map((j) => start + j);
      if (!core.every((r) => m[r]?.length === 3)) continue;
      let remain = rs.filter((r) => !core.includes(r));
      if (type === "plane1" && sum(remain.map((r) => m[r].length)) === k)
        return make(type, start + k - 1, k);
      if (
        type === "plane2" &&
        remain.length === k &&
        remain.every((r) => m[r].length === 2)
      )
        return make(type, start + k - 1, k);
    }
  }
  if (of(4).length === 1 && n === 6) return make("four1", of(4)[0]);
  if (of(4).length === 1 && n === 8 && of(2).length === 2)
    return make("four2", of(4)[0]);
  return null;
}
function ddBeats(a, b) {
  if (!a || !a.type) return false;
  if (!b) return true;
  if (b.type === "rocket") return false;
  if (a.type === "rocket") return true;
  if (a.type === "bomb" && b.type !== "bomb") return true;
  return a.type === b.type && a.n === b.n && a.len === b.len && a.r > b.r;
}
function ddCandidates(cards, prev = null, byRank = false) {
  if (byRank) cards = [...cards].sort((a, b) => a.r - b.r || a.id - b.id);
  const m = groupRanks(cards),
    rs = Object.keys(m)
      .map(Number)
      .sort((a, b) => a - b),
    out = [],
    keys = new Set();
  const add = (a) => {
    let c = ddClass(a);
    if (ddBeats(c, prev)) {
      let key = a
        .map((x) => byRank ? x.r : x.id)
        .sort((x, y) => x - y)
        .join(",");
      if (!keys.has(key)) {
        keys.add(key);
        out.push({ cards: a, combo: c });
      }
    }
  };
  const choose = (arr, k, cb, start = 0, sel = []) => {
    if (k === 0) {
      cb(sel);
      return;
    }
    for (let i = start; i <= arr.length - k; i++) {
      // Equal-rank wings share one representative per recursion depth.
      if (byRank && i > start && arr[i].r && arr[i].r === arr[i - 1].r) continue;
      choose(arr, k - 1, cb, i + 1, [...sel, arr[i]]);
    }
  };
  for (let r of rs) {
    for (let n = 1; n <= Math.min(4, m[r].length); n++) add(m[r].slice(0, n));
    if (m[r].length >= 3)
      for (let u of rs.filter((x) => x !== r)) {
        add([...m[r].slice(0, 3), m[u][0]]);
        if (m[u].length >= 2) add([...m[r].slice(0, 3), ...m[u].slice(0, 2)]);
      }
    if (m[r].length === 4) {
      let other = cards.filter((c) => c.r !== r);
      choose(other, 2, (v) => add([...m[r], ...v]));
      choose(
        rs.filter((x) => x !== r && m[x].length >= 2),
        2,
        (v) => add([...m[r], ...v.flatMap((x) => m[x].slice(0, 2))]),
      );
    }
  }
  if (m[16] && m[17]) add([m[16][0], m[17][0]]);
  for (let start = 3; start <= 14; start++)
    for (let k = 1; start + k - 1 <= 14; k++) {
      let core = range(k).map((j) => start + j);
      if (k >= 5 && core.every((r) => m[r]?.length))
        add(core.map((r) => m[r][0]));
      if (k >= 3 && core.every((r) => m[r]?.length >= 2))
        add(core.flatMap((r) => m[r].slice(0, 2)));
      if (k >= 2 && core.every((r) => m[r]?.length >= 3)) {
        let base = core.flatMap((r) => m[r].slice(0, 3));
        add(base);
        let other = cards.filter((c) => !core.includes(c.r));
        if (k <= 5 && other.length >= k)
          choose(other, k, (v) => add([...base, ...v]));
        choose(
          rs.filter((x) => !core.includes(x) && m[x].length >= 2),
          k,
          (v) => add([...base, ...v.flatMap((x) => m[x].slice(0, 2))]),
        );
      }
    }
  return out;
}
class Landlord {
  constructor(opts = {}) {
    this.rng = opts.rng || Math.random;
    this.trace = opts.trace;
    this.difficulty = opts.difficulty || "normal";
    this.rob = !!opts.rob;
    this.round = 0;
    this.score = [0, 0, 0];
    this.start();
  }
  add(t) {
    this.log.unshift(t);
    this.log = this.log.slice(0, 200);
  }
  sorted(a) {
    return [...a].sort((x, y) => x.r - y.r || x.s - y.s);
  }
  start() {
    this.round++;
    this.deck = shuffle(ddDeck(), this.rng);
    this.players = range(3).map((i) => ({
      name: names[i],
      cards: [],
      action: "",
    }));
    this.trace?.("deal", { round: this.round });
    for (let j = 0; j < 17; j++)
      for (let i = 0; i < 3; i++) {
        const card = this.deck.pop();
        this.players[i].cards.push(card);
        this.trace?.card(i, i === 0 ? card.id : undefined);
      }
    this.players.forEach((p, i) => {
      this.trace?.privateDeal?.(i, p.cards.map((c) => c.id));
      p.cards = this.sorted(p.cards);
    });
    this.bottom = this.deck;
    this.phase = "bid";
    this.turn = (this.round - 1) % 3;
    this.bidTop = 0;
    this.bidder = -1;
    this.bidCount = 0;
    this.robQueue = [];
    this.landlord = -1;
    this.current = null;
    this.last = -1;
    this.passCount = 0;
    this.mult = 1;
    this.plays = [0, 0, 0];
    this.done = false;
    this.log = [];
    this.message = "";
    this.add(this.rob ? "开始叫地主" : "开始叫分，最高 3 分");
  }
  legal(i = this.turn) {
    if (this.done || i !== this.turn) return null;
    return this.phase === "bid"
      ? {
          bids: this.rob
            ? [0, 1]
            : [
                0,
                ...range(3)
                  .map((x) => x + 1)
                  .filter((x) => x > this.bidTop),
              ],
        }
      : { pass: this.current !== null, lead: this.current === null };
  }
  bid(i, n) {
    if (this.phase !== "bid" || !this.legal(i)?.bids.includes(n)) return false;
    this.trace?.("bid", {
      actor: i,
      bid: n,
      mode: this.rob ? "rob" : "bid",
      rob: this.rob && this.bidder >= 0,
    });
    if (this.rob) {
      const first = this.bidder < 0;
      this.players[i].action = n
        ? first
          ? "叫地主"
          : "抢地主"
        : first
          ? "不叫"
          : "不抢";
      this.add(this.players[i].name + "：" + this.players[i].action);
      this.bidCount++;
      if (n) {
        if (first) {
          this.bidTop = 1;
          this.firstCaller = i;
          this.robQueue = range(3 - this.bidCount).map((j) => (i + j + 1) % 3);
        } else {
          this.mult *= 2;
          this.trace?.("multiplier", {
            actor: i,
            value: this.mult,
            cause: "rob",
          });
          if (
            !this.robQueue.includes(this.firstCaller) &&
            i !== this.firstCaller
          )
            this.robQueue.push(this.firstCaller);
        }
        this.bidder = i;
      }
      if (this.bidder < 0) {
        if (this.bidCount === 3) {
          this.trace?.("redeal");
          this.start();
        } else this.turn = (i + 1) % 3;
        return true;
      }
      if (this.robQueue.length) {
        this.turn = this.robQueue.shift();
        return true;
      }
      return this.assign();
    }
    this.players[i].action = n ? "叫 " + n + " 分" : "不叫";
    this.add(this.players[i].name + "：" + this.players[i].action);
    this.bidCount++;
    if (n > this.bidTop) {
      this.bidTop = n;
      this.bidder = i;
    }
    if (n === 3 || this.bidCount >= 3) {
      if (this.bidder < 0) {
        this.trace?.("redeal");
        this.start();
        return true;
      }
      return this.assign();
    }
    this.turn = (i + 1) % 3;
    return true;
  }
  assign() {
    this.landlord = this.bidder;
    this.trace?.("bottom", { actor: this.landlord, cards: this.bottom });
    this.players[this.landlord].cards = this.sorted([
      ...this.players[this.landlord].cards,
      ...this.bottom,
    ]);
    this.phase = "play";
    this.turn = this.landlord;
    this.players.forEach((p) => (p.action = ""));
    this.add(
      this.players[this.landlord].name + " 成为地主，底分 " + this.bidTop,
    );
    return true;
  }
  play(i, ids) {
    if (
      this.phase !== "play" ||
      !this.legal(i) ||
      !Array.isArray(ids) ||
      new Set(ids).size !== ids.length
    )
      return false;
    if (!ids.length) {
      if (!this.current) return false;
      this.players[i].action = "过";
      this.add(this.players[i].name + "：过");
      this.trace?.("pass", { actor: i });
      this.passCount++;
      if (this.passCount === 2) {
        this.trace?.("sweep", { actor: this.last });
        this.current = null;
        this.turn = this.last;
        this.last = -1;
        this.passCount = 0;
        this.players.forEach((p) => (p.action = ""));
        return true;
      }
      this.turn = (i + 1) % 3;
      return true;
    }
    let p = this.players[i],
      cards = p.cards.filter((c) => ids.includes(c.id)),
      combo = ddClass(cards);
    if (cards.length !== ids.length || !ddBeats(combo, this.current?.combo))
      return false;
    p.cards = p.cards.filter((c) => !ids.includes(c.id));
    p.action = ddNames[combo.type];
    this.current = { cards, combo };
    this.last = i;
    this.passCount = 0;
    this.plays[i]++;
    this.trace?.("play", { actor: i, cards, combo });
    if (["bomb", "rocket"].includes(combo.type)) {
      this.mult *= 2;
      this.trace?.("multiplier", {
        actor: i,
        value: this.mult,
        cause: combo.type,
      });
    }
    this.add(
      p.name +
        "：" +
        ddNames[combo.type] +
        " · " +
        cards.map((c) => rankName(c.r)).join(" "),
    );
    if (!p.cards.length) {
      this.finish(i);
      return true;
    }
    this.turn = (i + 1) % 3;
    return true;
  }
  finish(i) {
    const landlordWin = i === this.landlord;
    this.spring =
      landlordWin && this.plays.every((n, j) => j === this.landlord || n === 0)
        ? "春天"
        : !landlordWin && this.plays[this.landlord] === 1
          ? "反春天"
          : "";
    if (this.spring) {
      this.trace?.("spring", { actor: i, spring: this.spring });
      this.mult *= 2;
      this.trace?.("multiplier", {
        actor: i,
        value: this.mult,
        cause: "spring",
      });
    }
    const v = this.bidTop * this.mult;
    this.players.forEach(
      (p, j) =>
        (this.score[j] +=
          (j === this.landlord ? 2 : -1) * (landlordWin ? v : -v)),
    );
    this.done = true;
    this.turn = -1;
    this.message =
      (landlordWin ? "地主胜利" : "农民胜利") +
      (this.spring ? " · " + this.spring : "") +
      " · 底分 " +
      this.bidTop +
      " × " +
      this.mult;
    this.add(this.message);
  }
}
Object.assign(
  Landlord.prototype,
  require("./landlordAI")({ groupRanks, ddCandidates }),
);

module.exports = {
  Landlord,
  ddClass,
  ddBeats,
  ddCandidates,
  ddNames,
  ddDeck,
  groupRanks,
};
