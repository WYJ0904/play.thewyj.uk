"use strict";
const { Poker } = require("../poker");
const { standard, shuffle, range, sum } = require("../common");
const { blinds, initial } = require("./blinds");

function positions(active, previous, oldBig) {
  const next = (i) => active.find((j) => j > i) ?? active[0];
  let button = next(previous);
  if (active.length === 2 && active.includes(oldBig)) button = oldBig;
  const sb = active.length === 2 ? button : next(button);
  return { button, sb, bb: next(sb) };
}
function placements(opening, stacks) {
  const bust = range(stacks.length).filter((i) => opening[i] > 0 && !stacks[i]);
  const left = stacks.filter(Boolean).length;
  return bust.map((i) => ({
    seat: i,
    place: left + 1 + bust.filter((j) => opening[j] > opening[i]).length,
  }));
}
// Poker's constructor calls start. Only the between-hand rules differ.
class Tournament extends Poker {
  start() {
    if (this.round && (!this.done || this.champion != null)) return false;
    if (!this.round) {
      this.players.forEach((p) => (p.stack = initial));
      this.places = Array(this.n).fill(null);
      this.champion = null;
    }
    this.opening = this.players.map((p) => p.stack);
    const active = range(this.n).filter((i) => this.opening[i] > 0);
    const { button, sb, bb } = positions(active, this.dealer, this.blinds?.bb);
    this.dealer = button;
    const level = blinds(this.round++, this.n);
    this.deck = shuffle(standard(), this.rng);
    this.board = [];
    this.log = [];
    this.message = "";
    this.phase = "pre";
    this.done = false;
    this.pots = [];
    this.results = {};
    this.gains = [];
    this.out = [];
    this.high = this.minRaise = level.big;
    this.raiseClosed = new Set();
    this.players.forEach((p) =>
      Object.assign(p, {
        cards: [],
        bet: 0,
        total: 0,
        fold: !p.stack,
        action: "",
      }),
    );
    this.trace?.("deal", { round: this.round });
    for (let j = 0; j < 2; j++)
      for (let k = 1; k <= this.n; k++) {
        const actor = (button + k) % this.n;
        if (!this.players[actor].fold) this.dealCard(actor);
      }
    this.blinds = {
      ...level,
      sb,
      bb,
      paidSmall: this.pay(sb, level.small),
      paidBig: this.pay(bb, level.big),
    };
    this.trace?.("blinds", this.blinds);
    this.players[sb].action = "小盲 " + this.blinds.paidSmall;
    this.players[bb].action = "大盲 " + this.blinds.paidBig;
    this.pending = new Set(this.able());
    this.turn = bb;
    this.add(
      "第 " + this.round + " 手 · 盲注 " + level.small + "/" + level.big,
    );
    this.advance();
    return true;
  }
  advance() {
    const street = this.phase;
    super.advance();
    // The casual engine resets to 10 after dealing a street.
    if (!this.done && street !== this.phase) this.minRaise = this.blinds.big;
  }
  finish() {
    if (this.done) return;
    super.finish();
    const stacks = this.players.map((p) => p.stack);
    if (sum(stacks) !== initial * this.n) throw Error("赛事筹码不守恒");
    this.out = placements(this.opening, stacks);
    for (const { seat, place } of this.out) {
      this.places[seat] = place;
      this.trace?.("eliminate", { seat, place });
    }
    if (stacks.filter(Boolean).length === 1) {
      this.champion = stacks.findIndex(Boolean);
      this.places[this.champion] = 1;
      this.trace?.("champion", { actor: this.champion });
    }
  }
}
module.exports = { Tournament, positions, placements };
