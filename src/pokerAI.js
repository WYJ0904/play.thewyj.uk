"use strict";
const { shuffle, standard, cmp } = require("./common");
const { cardSamples } = require("./p4/streams");
module.exports = ({ handScore }) => ({
  equity(i, iterations = 40, sample) {
    const p = this.players[i],
      seen = new Set([...p.cards, ...this.board].map((c) => c.id)),
      pool = standard().filter((c) => !seen.has(c.id));
    // Hint samples depend only on visible cards. Never advance the table RNG.
    if (!sample) {
      let seed = this.live().length;
      for (const id of seen) seed = (Math.imul(seed, 53) + id + 1) >>> 0;
      sample = () =>
        (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    }
    let acc = 0,
      n = this.live().length - 1;
    for (let t = 0; t < iterations; t++) {
      const deck = shuffle(pool, sample),
        b = [...this.board];
      while (b.length < 5) b.push(deck.pop());
      const own = handScore([...p.cards, ...b]);
      let lost = false,
        ties = 1;
      for (let k = 0; k < n; k++) {
        let c = cmp(own, handScore([deck.pop(), deck.pop(), ...b]));
        if (c < 0) {
          lost = true;
          break;
        }
        if (c === 0) ties++;
      }
      if (!lost) acc += 1 / ties;
    }
    return acc / iterations;
  },
  bot(i = this.turn) {
    const l = this.legal(i);
    if (!l) return;
    const p = this.players[i];
    const sample = cardSamples(
      i,
      [...p.cards, ...this.board].map((c) => c.id),
      false,
    );
    let q = this.equity(
      i,
      this.difficulty === "hard" ? 100 : this.difficulty === "easy" ? 18 : 45,
      sample,
    );
    q += (sample() - 0.5) * (this.difficulty === "easy" ? 0.3 : 0.14);
    let need = l.call / Math.max(1, this.pot() + l.call);
    if (l.fold && q < need + 0.025 && sample() > 0.12)
      return this.act(i, "fold");
    if (
      l.canRaise &&
      q > Math.max(0.27, 1 / this.live().length + 0.13) &&
      sample() < (this.difficulty === "hard" ? 0.64 : 0.44)
    ) {
      let size = Math.max(
        l.min,
        Math.min(
          l.max,
          this.high +
            Math.round(Math.min(this.pot() * 0.45, p.stack * 0.23) / 5) * 5,
        ),
      );
      return this.act(i, "raise", size);
    }
    return this.act(i, "call");
  },
});
