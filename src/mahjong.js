"use strict";
const { range, shuffle, names } = require("./common");
const {
  counts,
  tileName,
  tileDeck,
  shanten,
  shapes,
  scoreMah,
  terminal,
  simple,
  nextDora,
} = require("./riichi");
class Mahjong {
  constructor(opts = {}) {
    this.rng = opts.rng || Math.random;
    this.trace = opts.trace;
    this.difficulty = opts.difficulty || "normal";
    this.length = opts.length === 8 ? 8 : 4;
    this.scores = [25000, 25000, 25000, 25000];
    this.round = -1;
    this.sticks = 0;
    this.start();
  }
  add(t) {
    this.log.unshift(t);
    this.log = this.log.slice(0, 240);
  }
  start() {
    if (this.round < 0 || this.ended) {
      this.round = 0;
      this.scores = [25000, 25000, 25000, 25000];
      this.sticks = 0;
      this.honba = 0;
    } else {
      if (!this.repeat) this.round++;
      this.honba = this.repeat || this.result.tenpai ? this.honba + 1 : 0;
    }
    this.ended = false;
    this.repeat = false;
    this.openingScores = [...this.scores];
    this.pendingRiichi = null;
    this.upgrade = null;
    this.dealer = this.round % 4;
    this.wind = this.round >= 4 ? 28 : 27;
    this.wall = shuffle(tileDeck(), this.rng);
    this.dead = this.wall.splice(-14);
    this.kanCount = 0;
    this.players = range(4).map((i) => ({
      name: names[i],
      hand: [],
      melds: [],
      river: [],
      riichi: false,
      ippatsu: false,
      tempFuri: false,
      riichiFuri: false,
      drawn: null,
      rinshan: false,
    }));
    this.trace?.("deal", { round: this.round });
    for (let k = 0; k < 13; k++)
      for (let i = 0; i < 4; i++) {
        const tile = this.wall.pop();
        this.players[i].hand.push(tile);
        this.trace?.card(i, i === 0 ? tile.id : undefined);
      }
    this.trace?.("indicator", { tile: this.dead[4] });
    this.done = false;
    this.phase = "draw";
    this.turn = this.dealer;
    this.log = [];
    this.latest = null;
    this.result = null;
    this.offer = null;
    this.message = "";
    this.first = true;
    this.draw(this.dealer);
  }
  seat(i) {
    return 27 + ((i - this.dealer + 4) % 4);
  }
  indicators() {
    return range(this.kanCount + 1).map((k) => this.dead[4 + 2 * k]);
  }
  ctx(i, tsumo) {
    let p = this.players[i];
    return {
      i,
      from: this.turn,
      seat: this.seat(i),
      wind: this.wind,
      tsumo,
      firstDraw: !p.river.length && this.players.every((x) => !x.melds.length),
      double: p.double,
      chankan: !!this.upgrade,
      riichi: p.riichi,
      ippatsu: p.ippatsu,
      rinshan: p.rinshan,
      last: this.wall.length === 0,
      dora: this.indicators().map((x) => nextDora(x.t)),
      ura: range(this.kanCount + 1).map((k) =>
        nextDora(this.dead[5 + 2 * k].t),
      ),
    };
  }
  score(i, t, tsumo) {
    let p = this.players[i];
    const hand = tsumo ? p.hand : [...p.hand, t];
    if (!shapes(counts(hand), p.melds.length).length) return null;
    return scoreMah(hand, p.melds, t, this.ctx(i, tsumo));
  }
  waits(i) {
    let p = this.players[i],
      c = counts(p.hand);
    return range(34).filter((t) => {
      if (
        c[t] +
          p.melds.flatMap((m) => m.tiles).filter((x) => x.t === t).length >=
        4
      )
        return false;
      c[t]++;
      let ok = shapes(c, p.melds.length).length > 0;
      c[t]--;
      return ok;
    });
  }
  furiten(i) {
    let p = this.players[i];
    return (
      p.tempFuri ||
      p.riichiFuri ||
      this.waits(i).some((t) => p.river.some((x) => x.t === t))
    );
  }
  ron(i, t) {
    return !this.furiten(i) ? this.score(i, t, false) : null;
  }
  draw(i, rinshan = false) {
    if (!this.wall.length && !rinshan) {
      this.exhaust();
      return;
    }
    const p = this.players[i];
    if (!p.riichi) p.tempFuri = false;
    p.rinshan = rinshan;
    let t = rinshan ? this.dead[this.kanCount - 1] : this.wall.pop();
    if (rinshan) this.wall.pop();
    if (rinshan)
      this.trace?.("indicator", { tile: this.dead[4 + 2 * this.kanCount] });
    this.trace?.("draw", {
      actor: i,
      rinshan,
      slot: rinshan
        ? [134, 135, 132, 133][this.kanCount - 1]
        : 121 - this.wall.length - this.kanCount,
    });
    p.hand.push(t);
    p.drawn = t.id;
    this.turn = i;
    this.phase = "discard";
    this.offer = null;
  }
  concealed(i) {
    return this.players[i].melds.every((m) => !m.open);
  }
  riichiTiles(i) {
    let p = this.players[i];
    if (
      p.riichi ||
      !this.concealed(i) ||
      this.scores[i] < 1000 ||
      this.wall.length < 4 ||
      p.drawn === null
    )
      return [];
    let c = counts(p.hand),
      types = range(34).filter((t) => {
        if (!c[t]) return false;
        c[t]--;
        let ok =
          shanten(c, p.melds.length) === 0 &&
          range(34).some((u) => {
            if (
              c[u] +
                p.melds.flatMap((m) => m.tiles).filter((x) => x.t === u)
                  .length >=
              4
            )
              return false;
            c[u]++;
            let yes = shapes(c, p.melds.length).length > 0;
            c[u]--;
            return yes;
          });
        c[t]++;
        return ok;
      });
    return p.hand.filter((x) => types.includes(x.t)).map((x) => x.id);
  }
  legal() {
    if (this.done) return null;
    if (this.phase === "offer") return this.offer;
    const i = this.turn,
      p = this.players[i],
      c = counts(p.hand);
    return {
      kakan:
        !p.riichi && p.drawn !== null && this.kanCount < 4 && this.wall.length
          ? p.melds
              .filter((m) => m.open && !m.kan && m.kind === "trip" && c[m.t])
              .map((m) => m.t)
          : [],
      discard: p.riichi
        ? [p.drawn]
        : p.hand.filter((x) => !p.banned?.includes(x.t)).map((x) => x.id),
      riichi: this.riichiTiles(i),
      tsumo:
        p.drawn !== null
          ? this.score(
              i,
              p.hand.find((x) => x.id === p.drawn),
              true,
            )
          : null,
      abort:
        !p.river.length &&
        this.players.every((x) => !x.melds.length) &&
        c.filter((n, t) => n && terminal(t)).length >= 9,
      kan:
        p.drawn !== null && this.kanCount < 4 && this.wall.length > 0
          ? range(34).filter(
              (t) => c[t] === 4 && (!p.riichi || this.sameWait(i, t)),
            )
          : [],
    };
  }
  sameWait(i, t) {
    const p = this.players[i];
    if (!p.hand.some((x) => x.id === p.drawn && x.t === t)) return false;
    const waits = (hand, n) =>
      range(34)
        .filter((u) => shapes(counts([...hand, u]), n).length)
        .join(",");
    return (
      waits(
        p.hand.filter((x) => x.id !== p.drawn),
        p.melds.length,
      ) ===
      waits(
        p.hand.filter((x) => x.t !== t),
        p.melds.length + 1,
      )
    );
  }
  abort(i) {
    if (i !== this.turn || this.phase !== "discard" || !this.legal().abort)
      return false;
    this.drawEnd("九种九牌");
    return true;
  }
  drawEnd(reason) {
    this.done = true;
    this.phase = "done";
    this.turn = -1;
    this.offer = null;
    this.trace?.("exhaustive", { reason });
    this.result = { tenpai: [], delta: [0, 0, 0, 0], reason };
    this.closeRound(true);
    this.message = reason + " · 途中流局";
    this.add(this.message);
  }
  discard(i, id, riichi = false) {
    if (this.phase !== "discard" || this.turn !== i) return false;
    let l = this.legal(),
      p = this.players[i];
    if (!l.discard.includes(id) || (riichi && !l.riichi.includes(id)))
      return false;
    if (p.ippatsu) p.ippatsu = false;
    p.banned = [];
    if (riichi) {
      this.pendingRiichi = i;
      p.double = !p.river.length && this.players.every((x) => !x.melds.length);
      this.add(p.name + " 宣布立直");
    }
    const t = p.hand.find((x) => x.id === id);
    p.hand = p.hand.filter((x) => x.id !== id);
    this.latest = t.id;
    p.river.push({ ...t, riichi });
    this.trace?.(riichi ? "riichi" : "discard", {
      actor: i,
      tile: p.river.at(-1),
      tsumogiri: p.drawn === id,
    });
    p.drawn = null;
    p.rinshan = false;
    this.add(p.name + " 打 " + tileName(t.t));
    this.resolveDiscard(i, t);
    return true;
  }
  calls(i, t, from) {
    if (this.players[i].riichi || !this.wall.length) return [];
    const p = this.players[i],
      c = counts(p.hand),
      opts = [];
    if (c[t.t] >= 2) opts.push({ kind: "pon", types: [t.t, t.t] });
    if (c[t.t] >= 3 && this.kanCount < 4)
      opts.push({ kind: "kan", types: [t.t, t.t, t.t] });
    if (i === (from + 1) % 4 && t.t < 27)
      for (let a = t.t - 2; a <= t.t; a++) {
        if (a < 0 || a % 9 > 6 || Math.floor(a / 9) !== Math.floor(t.t / 9))
          continue;
        let types = [a, a + 1, a + 2].filter((x) => x !== t.t);
        if (types.every((x) => c[x] > 0)) opts.push({ kind: "chi", types });
      }
    return opts.filter((call) => {
      call.banned = this.forbidden(t.t, call);
      return p.hand.some(
        (x) =>
          !call.banned.includes(x.t) &&
          c[x.t] > call.types.filter((y) => y === x.t).length,
      );
    });
  }
  forbidden(t, call) {
    if (call.kind === "kan") return [];
    const banned = [t];
    if (call.kind === "chi") {
      const [a, b] = call.types;
      if (b === a + 1) {
        const other = t < a ? b + 1 : a - 1;
        if (other >= 0 && Math.floor(other / 9) === Math.floor(t / 9))
          banned.push(other);
      }
    }
    return banned;
  }
  resolveDiscard(from, t, skipHuman = false, ronList = null) {
    const order = range(3).map((j) => (from + j + 1) % 4);
    let winners =
      ronList ||
      order.map((i) => ({ i, score: this.ron(i, t) })).filter((w) => w.score);
    let humanRon = winners.find((w) => w.i === 0);
    if (humanRon && !skipHuman) {
      this.phase = "offer";
      this.turn = 0;
      this.offer = { type: "ron", from, t, score: humanRon.score, winners };
      return;
    }
    if (winners.length) {
      this.win(winners, t, from);
      return;
    }
    if (this.upgrade) {
      this.completeUpgrade();
      return;
    }
    if (this.pendingRiichi !== null) {
      let i = this.pendingRiichi;
      this.pendingRiichi = null;
      this.players[i].riichi = true;
      this.players[i].ippatsu = true;
      this.scores[i] -= 1000;
      this.sticks++;
      this.trace?.("deposit", { actor: i, amount: 1000 });
    }
    if (this.players.every((p) => p.riichi)) return this.drawEnd("四家立直");
    if (
      this.kanCount === 4 &&
      this.players.filter((p) => p.melds.some((m) => m.kan)).length > 1
    )
      return this.drawEnd("四杠散了");
    if (
      t.t >= 27 &&
      t.t <= 30 &&
      this.players.every(
        (p) => p.river.length === 1 && p.river[0].t === t.t && !p.melds.length,
      )
    )
      return this.drawEnd("四风连打");
    const all = order.flatMap((i) =>
      this.calls(i, t, from).map((call) => ({ i, call })),
    );
    this.offerCalls(from, t, all, skipHuman);
  }
  offerCalls(from, t, all, skipHuman) {
    const human = all.filter((x) => x.i === 0).map((x) => x.call);
    if (human.length && !skipHuman) {
      // Other bots' higher-priority calls are respected if selected after the human decision.
      this.phase = "offer";
      this.turn = 0;
      this.offer = { type: "call", from, t, options: human };
      return;
    }
    this.botCalls(
      from,
      t,
      all.filter((x) => x.i !== 0),
    );
  }
  botCalls(from, t, all) {
    const selected = all
      .filter(({ i, call }) => {
        const p = this.players[i],
          value = t.t >= 31 || t.t === this.seat(i) || t.t === this.wind;
        // With no visible yaku, remain closed unless all tiles are simples.
        if (
          !(call.kind !== "chi" && value) &&
          ![...p.hand, ...p.melds.flatMap((m) => m.tiles), t].every((x) =>
            simple(x.t),
          )
        )
          return false;
        const c = counts(p.hand),
          before = shanten(c, p.melds.length);
        for (let x of call.types) c[x]--;
        return shanten(c, p.melds.length + 1) < before;
      })
      .sort(
        (a, b) =>
          (b.call.kind === "chi" ? 0 : 1) - (a.call.kind === "chi" ? 0 : 1),
      );
    if (selected.length) {
      let { i, call } = selected[0];
      this.acceptCall(i, from, t, call);
      return;
    }
    this.draw((from + 1) % 4);
  }
  respond(choice) {
    if (this.phase !== "offer") return false;
    let o = this.offer;
    this.offer = null;
    if (o.type === "ron") {
      if (choice === "ron") {
        this.win(o.winners, o.t, o.from);
        return true;
      }
      if (choice !== "pass") {
        this.offer = o;
        return false;
      }
      let p = this.players[0];
      p.tempFuri = true;
      if (p.riichi) p.riichiFuri = true;
      let others = o.winners.filter((w) => w.i !== 0);
      if (others.length) this.win(others, o.t, o.from);
      else this.resolveDiscard(o.from, o.t, true, []);
      return true;
    }
    if (choice === "pass") {
      this.resolveDiscard(o.from, o.t, true, []);
      return true;
    }
    const call = Number.isInteger(choice) && o.options[choice];
    if (!call) {
      this.offer = o;
      return false;
    }
    // Pon/kan priority over chi. If bot chooses a qualifying higher-priority call, it wins.
    if (call.kind === "chi") {
      let order = range(3)
        .map((j) => (o.from + j + 1) % 4)
        .filter((i) => i !== 0);
      let candidates = order.flatMap((i) =>
        this.calls(i, o.t, o.from)
          .filter((x) => x.kind !== "chi")
          .map((call) => ({ i, call })),
      );
      if (candidates.length) {
        let qualifying = candidates.filter(({ i, call }) => {
          let p = this.players[i],
            c = counts(p.hand),
            before = shanten(c, p.melds.length);
          if (
            !(o.t.t >= 31 || o.t.t === this.seat(i) || o.t.t === this.wind) &&
            ![...p.hand, o.t].every((x) => simple(x.t))
          )
            return false;
          for (let t of call.types) c[t]--;
          return shanten(c, p.melds.length + 1) < before;
        });
        if (qualifying.length) {
          let a = qualifying[0];
          this.acceptCall(a.i, o.from, o.t, a.call);
          return true;
        }
      }
    }
    this.acceptCall(0, o.from, o.t, call);
    return true;
  }
  acceptCall(i, from, t, call) {
    let p = this.players[i],
      tiles = [t];
    p.banned = call.banned;
    for (let ty of call.types) {
      let a = p.hand.find((x) => x.t === ty);
      tiles.push(a);
      p.hand = p.hand.filter((x) => x.id !== a.id);
    }
    p.melds.push({
      kind: call.kind === "chi" ? "seq" : "trip",
      t: Math.min(...tiles.map((x) => x.t)),
      tiles,
      open: true,
      kan: call.kind === "kan",
      from,
    });
    this.trace?.("meld", { actor: i, meldIndex: p.melds.length - 1 });
    this.players[from].river.at(-1).called = true;
    this.players.forEach((x) => (x.ippatsu = false));
    this.add(
      p.name +
        "：" +
        { chi: "吃", pon: "碰", kan: "明杠" }[call.kind] +
        " " +
        tileName(t.t),
    );
    p.drawn = null;
    this.turn = i;
    this.phase = "discard";
    this.offer = null;
    if (call.kind === "kan") {
      this.kanCount++;
      this.draw(i, true);
    }
  }
  kakan(i, t) {
    if (
      this.phase !== "discard" ||
      i !== this.turn ||
      !this.legal().kakan.includes(t)
    )
      return false;
    const p = this.players[i],
      tile = p.hand.find((x) => x.t === t);
    this.upgrade = { i, tile };
    this.trace?.("kakan", { actor: i, tileType: t });
    this.resolveDiscard(i, tile);
    return true;
  }
  completeUpgrade() {
    const { i, tile } = this.upgrade,
      p = this.players[i],
      m = p.melds.find((x) => x.kind === "trip" && x.t === tile.t);
    this.upgrade = null;
    p.hand = p.hand.filter((x) => x.id !== tile.id);
    m.tiles.push(tile);
    m.kan = true;
    // Presentation metadata must not invalidate old command-journal checksums.
    Object.defineProperty(m, "added", { value: true });
    this.trace?.("addedKan", { actor: i, meldIndex: p.melds.indexOf(m) });
    this.players.forEach((x) => (x.ippatsu = false));
    this.add(p.name + " 加杠 " + tileName(tile.t));
    this.kanCount++;
    this.draw(i, true);
  }
  ankan(i, t) {
    let l = this.legal();
    if (this.phase !== "discard" || this.turn !== i || !l.kan.includes(t))
      return false;
    let p = this.players[i],
      tiles = p.hand.filter((x) => x.t === t);
    p.hand = p.hand.filter((x) => x.t !== t);
    p.melds.push({ kind: "trip", t, tiles, open: false, kan: true });
    this.trace?.("ankan", {
      actor: i,
      tileType: t,
      meldIndex: p.melds.length - 1,
    });
    this.players.forEach((x) => (x.ippatsu = false));
    this.add(p.name + " 暗杠 " + tileName(t));
    this.kanCount++;
    this.draw(i, true);
    return true;
  }
  tsumo(i) {
    if (this.phase !== "discard" || this.turn !== i) return false;
    let score = this.legal().tsumo;
    if (!score) return false;
    let t = this.players[i].hand.find((x) => x.id === this.players[i].drawn);
    this.win([{ i, score }], t, null);
    return true;
  }
  win(winners, t, from) {
    let delta = [0, 0, 0, 0];
    for (let { i, score: s } of winners) {
      this.trace?.(from === null ? "tsumo" : "ron", {
        actor: i,
        from,
        chankan: !!this.upgrade,
        tile: t,
      });
      if (s.fenpei) {
        for (let k = 0; k < 4; k++) delta[(this.dealer + k) % 4] += s.fenpei[k];
        const h = this.honba * 100;
        if (from !== null) {
          delta[from] -= h * 3;
          delta[i] += h * 3;
        } else
          for (let j = 0; j < 4; j++)
            if (j !== i) {
              delta[j] -= h;
              delta[i] += h;
            }
      } else if (from !== null) {
        delta[from] -= s.ron + 300 * this.honba;
        delta[i] += s.ron + 300 * this.honba;
      } else
        for (let j = 0; j < 4; j++)
          if (j !== i) {
            let pay =
              this.seat(i) === 27
                ? s.tsumo[1]
                : this.seat(j) === 27
                  ? s.tsumo[1]
                  : s.tsumo[0];
            pay += this.honba * 100;
            delta[j] -= pay;
            delta[i] += pay;
          }
    }
    if (this.sticks) {
      delta[winners[0].i] += this.sticks * 1000;
      this.sticks = 0;
    }
    this.scores = this.scores.map((v, i) => v + delta[i]);
    this.done = true;
    this.phase = "done";
    this.turn = -1;
    this.offer = null;
    this.result = { winners, t, delta, from };
    this.closeRound(winners.some((w) => w.i === this.dealer));
    this.message = winners
      .map(
        (w) =>
          this.players[w.i].name +
          " " +
          (from === null ? "自摸" : "荣和") +
          " · " +
          (w.score.yakuman
            ? w.score.yakuman + " 倍役满"
            : w.score.han + "番 " + w.score.fu + "符"),
      )
      .join(" / ");
    this.add(this.message);
  }
  closeRound(repeat) {
    this.repeat = repeat;
    this.ended =
      this.scores.some((x) => x < 0) ||
      (this.round === this.length - 1 && !repeat);
    if (this.ended && this.sticks) {
      this.scores[this.scores.indexOf(Math.max(...this.scores))] +=
        this.sticks * 1000;
      this.sticks = 0;
    }
    this.result.net = this.scores.map((s, i) => s - this.openingScores[i]);
  }
  exhaust() {
    const nagashi = range(4).filter(
      (i) =>
        this.players[i].river.length &&
        this.players[i].river.every((x) => !x.called && terminal(x.t)),
    );
    if (nagashi.length) {
      const delta = [0, 0, 0, 0];
      for (const i of nagashi)
        for (let j = 0; j < 4; j++)
          if (j !== i) {
            const pay = i === this.dealer || j === this.dealer ? 4000 : 2000;
            delta[j] -= pay;
            delta[i] += pay;
          }
      this.scores = this.scores.map((x, i) => x + delta[i]);
      this.done = true;
      this.phase = "done";
      this.turn = -1;
      this.offer = null;
      this.trace?.("exhaustive", { reason: "流局满贯", nagashi });
      this.result = { tenpai: [], nagashi, delta };
      this.closeRound(this.waits(this.dealer).length > 0);
      this.message =
        nagashi.map((i) => this.players[i].name).join("、") + " · 流局满贯";
      this.add(this.message);
      return;
    }
    let tenpai = range(4).filter((i) => this.waits(i).length > 0),
      delta = [0, 0, 0, 0];
    if (tenpai.length && tenpai.length < 4) {
      for (let i = 0; i < 4; i++)
        delta[i] = tenpai.includes(i)
          ? 3000 / tenpai.length
          : -3000 / (4 - tenpai.length);
    }
    this.scores = this.scores.map((v, i) => v + delta[i]);
    this.done = true;
    this.phase = "done";
    this.turn = -1;
    this.offer = null;
    this.trace?.("exhaustive", { reason: "荒牌流局", tenpai });
    this.result = { delta, tenpai };
    this.closeRound(tenpai.includes(this.dealer));
    this.message = "荒牌流局 · " + tenpai.length + " 人听牌";
    this.add(this.message);
  }
}
Object.assign(Mahjong.prototype, require("./mahjongAI")({}));

module.exports = { Mahjong };
