"use strict";
const { sum } = require("./common");
module.exports = ({ groupRanks, ddCandidates }) => ({
  hint(i = this.turn) {
    let p = this.players[i],
      opts = ddCandidates(p.cards, this.current?.combo || null);
    if (!opts.length) return [];
    let same =
      this.last !== -1 && this.landlord !== i && this.landlord !== this.last;
    if (
      this.current &&
      same &&
      this.players[this.last].cards.length <= 3 &&
      !opts.some((o) => o.cards.length === p.cards.length)
    )
      return [];
    const score = (o) => {
      let { combo: c, cards: a } = o;
      if (a.length === p.cards.length) return 1e6;
      let groups = groupRanks(p.cards);
      let broken = sum(
        Object.keys(groupRanks(a)).map((r) =>
          groups[r].length >= 4 && c.type !== "bomb" ? 24 : 0,
        ),
      );
      let power = ["bomb", "rocket"].includes(c.type) ? 45 : 0;
      const rivals = this.players.filter((_, j) =>
        i === this.landlord ? j !== i : j === this.landlord,
      );
      const danger = Math.min(...rivals.map((x) => x.cards.length));
      let tactical = 0;
      if (this.difficulty === "hard") {
        if (danger === 1 && c.type === "single")
          tactical += this.current ? c.r * 4 : -35;
        if (danger === 2 && c.type === "pair")
          tactical += this.current ? c.r * 4 : -22;
        const next = (i + 1) % 3;
        if (
          !this.current &&
          i !== this.landlord &&
          next !== this.landlord &&
          this.players[next].cards.length === a.length &&
          a.length <= 2
        )
          tactical += 35 - c.r;
        const remaining = groupRanks(p.cards.filter((x) => !a.includes(x)));
        tactical -=
          Object.values(remaining).filter((x) => x.length === 1).length * 2;
      }
      return (
        tactical +
        a.length * 8 -
        c.r * (this.current ? 1.4 : 0.65) -
        power -
        broken +
        (c.type === "single" && groups[c.r].length === 1 ? 5 : 0)
      );
    };
    opts.sort((a, b) => score(b) - score(a));
    return opts[0].cards.map((c) => c.id);
  },
  bot(i = this.turn) {
    if (this.phase === "bid") {
      let p = this.players[i],
        m = groupRanks(p.cards);
      let power =
        (m[17] ? 3 : 0) +
        (m[16] ? 2 : 0) +
        (m[15]?.length || 0) * 1.3 +
        Object.values(m).filter((x) => x.length === 4).length * 4 +
        (m[14]?.length || 0) * 0.5;
      let n = power > 8 ? 3 : power > 5.5 ? 2 : power > 3.4 ? 1 : 0;
      if (this.rob) n = Number(n >= (this.bidder < 0 ? 1 : 2));
      else if (n <= this.bidTop) n = 0;
      return this.bid(i, n);
    }
    let ids = this.hint(i);
    if (
      this.difficulty === "hard" &&
      this.landlord !== i &&
      this.last >= 0 &&
      this.last !== this.landlord &&
      ids.length < this.players[i].cards.length &&
      this.players[this.landlord].cards.length > 2
    )
      ids = [];
    if (
      this.difficulty === "easy" &&
      this.current &&
      this.rng() < 0.12 &&
      ids.length < this.players[i].cards.length
    )
      ids = [];
    return this.play(i, ids);
  },
});
