"use strict";
const { pick } = require("./common");
const { counts, shanten, shapes, terminal, nextDora } = require("./riichi");
module.exports = ({}) => ({
  hint(i = this.turn) {
    let p = this.players[i];
    if (p.riichi) return p.drawn;
    const c = counts(p.hand),
      vis = counts([
        ...this.players.flatMap((x) => x.river.filter((t) => !t.called)),
        ...this.players.flatMap((x) => x.melds.flatMap((m) => m.tiles)),
        ...this.indicators(),
        ...p.hand,
      ]);
    let best = -Infinity,
      id = p.hand[0]?.id;
    for (let t = 0; t < 34; t++)
      if (c[t] && !p.banned?.includes(t)) {
        c[t]--;
        let sh = shanten(c, p.melds.length),
          quality = 0;
        // Estimate usefulness by connected ranks plus exact effective tiles when in tenpai.
        if (sh === 0) {
          for (let u = 0; u < 34; u++)
            if (c[u] < 4 && vis[u] < 4) {
              c[u]++;
              if (shapes(c, p.melds.length).length) quality += (4 - vis[u]) * 3;
              c[u]--;
            }
        } else {
          for (let u = 0; u < 34; u++)
            if (c[u]) {
              if (c[u] > 1) quality += 3;
              for (let d = 1; d <= 2; d++)
                if (u < 27 && (u % 9) + d <= 8 && c[u + d])
                  quality += d === 1 ? 2 : 1;
            }
        }
        let safe = this.players.some(
          (x, j) => j !== i && x.riichi && x.river.some((y) => y.t === t),
        )
          ? 3
          : 0;
        if (this.difficulty === "hard") {
          safe *= 4;
          if (sh === 1) {
            for (let u = 0; u < 34; u++) {
              if (
                vis[u] >= 4 ||
                (!c[u] &&
                  (u >= 27 ||
                    ![-2, -1, 1, 2].some(
                      (d) =>
                        Math.floor((u + d) / 9) === Math.floor(u / 9) &&
                        c[u + d],
                    )))
              )
                continue;
              c[u]++;
              if (shanten(c, p.melds.length) < sh) quality += 4 - vis[u];
              c[u]--;
            }
          }
        }
        let v =
          -100 * sh +
          quality +
          (terminal(t) ? 1 : 0) +
          safe -
          (this.indicators().some((x) => nextDora(x.t) === t) ? 6 : 0);
        c[t]++;
        let tile = p.hand
          .filter((x) => x.t === t)
          .sort((a, b) => Number(a.red) - Number(b.red))[0];
        if (tile.red) v -= 3;
        if (v > best) {
          best = v;
          id = tile.id;
        }
      }
    return id;
  },
  bot(i = this.turn,suggested) {
    if (this.phase === "offer") {
      return this.respond(this.offer.type === "ron" ? "ron" : "pass");
    }
    let l = this.legal();
    if (l.tsumo) return this.tsumo(i);
    if (l.kakan.length && this.rng() < 0.5) return this.kakan(i, l.kakan[0]);
    if (l.kan.length && this.rng() < 0.3) return this.ankan(i, l.kan[0]);
    let id = l.discard.includes(suggested)?suggested:this.hint(i);
    if (
      this.difficulty === "easy" &&
      !this.players[i].riichi &&
      this.rng() < 0.11
    )
      id = pick(l.discard, this.rng);
    return this.discard(i, id, l.riichi.includes(id) && this.rng() < 0.88);
  },
});
