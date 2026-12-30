"use strict";
const { Mahjong, Poker, Landlord, range } = require("../src/engine");
const { Tournament } = require("../src/p4/tournament");
const { apply, invariant } = require("../src/p4/game");
const { settings } = require("../src/p4/table");
const { project, errorFor } = require("../src/p4/view");
const { recorder } = require("../src/p4/events");

// Supply 53 independent random bits per Fisher-Yates step. The engine consumes
// them only on a deal. No client seed, room code or strategy enters this stream.
function randomStream() {
  let pool, i;
  return () => {
    if (!pool || i === pool.length) {
      pool = crypto.getRandomValues(new Uint32Array(270));
      i = 0;
    }
    return ((pool[i++] >>> 11) * 4294967296 + pool[i++]) / 2 ** 53;
  };
}

// The local table asks seat 0 and auto-answers for all other seats. Here each
// candidate answers privately, in turn order. Only the resulting win or meld
// becomes a public event. The same windows work for human and algorithm seats.
class NetworkMahjong extends Mahjong {
  resolveDiscard(from, t) {
    const candidates = range(3)
      .map((j) => (from + j + 1) % 4)
      .map((i) => ({ i, score: this.ron(i, t) }))
      .filter((w) => w.score);
    if (!candidates.length) return super.resolveDiscard(from, t, false, []);
    this.claims = { type: "ron", from, t, candidates, accepted: [] };
    this.prompt();
  }
  offerCalls(from, t, all) {
    if (!all.length) return this.draw((from + 1) % 4);
    const candidates = [...new Set(all.map((x) => x.i))].map((i) => ({
      i,
      options: all.filter((x) => x.i === i).map((x) => x.call),
    }));
    this.claims = { type: "call", from, t, candidates, accepted: [] };
    this.prompt();
  }
  prompt() {
    const { type, from, t, candidates } = this.claims;
    this.phase = "offer";
    this.turn = candidates[0].i;
    this.offer = { type, from, t, options: candidates[0].options };
  }
  respond(choice) {
    if (this.phase !== "offer") return false;
    const { type, from, t, candidates, accepted } = this.claims;
    const candidate = candidates.shift();
    const { i } = candidate;
    if (type === "ron") {
      if (choice === "ron") accepted.push(candidate);
      else {
        const p = this.players[i];
        p.tempFuri = true;
        if (p.riichi) p.riichiFuri = true;
      }
    } else if (choice !== "pass") {
      accepted.push({ i, call: candidate.options[choice] });
    }
    if (candidates.length) this.prompt();
    else {
      this.claims = this.offer = null;
      this.turn = from;
      if (type === "ron") {
        if (accepted.length) this.win(accepted, t, from);
        // Reuse riichi deposit, chankan, abortive draw and legal call checks.
        else super.resolveDiscard(from, t, false, []);
      } else if (accepted.length) {
        const winner =
          accepted.find((x) => x.call.kind !== "chi") ?? accepted[0];
        this.acceptCall(winner.i, from, t, winner.call);
      } else this.draw((from + 1) % 4);
    }
    return true;
  }
}

function createReferee(options) {
  return referee(settings(options));
}

// Accept only private storage written by snapshot(), never a network payload.
function restoreReferee(snapshot) {
  if (snapshot.version !== 1) throw Error("裁判存档版本不兼容");
  return referee(settings(snapshot.config), structuredClone(snapshot));
}

function referee(config, saved) {
  const { game, mode, n, difficulty } = config;
  const Engine = {
    mah: NetworkMahjong,
    poker: mode === "tournament" ? Tournament : Poker,
    dd: Landlord,
  }[game];
  const facts = recorder(),
    rng = randomStream();
  const played = saved?.played ?? [];
  let handId = saved?.handId ?? 1,
    revision = saved?.revision ?? 0,
    events = saved?.events,
    dealt = saved?.dealt,
    g;
  // Landlord sorts immediately. Keep its private before-sort order for the
  // opening animation only, separate from the recorder's public facts.
  facts.trace.privateDeal = (seat, ids) => {
    (dealt ??= [])[seat] = ids;
  };
  if (saved) {
    g = Object.assign(Object.create(Engine.prototype), saved.state, {
      trace: facts.trace,
      rng,
      log: [],
    });
    if (game === "poker") {
      g.pending = new Set(g.pending);
      g.raiseClosed = new Set(g.raiseClosed);
    }
    invariant(game, g, played);
  } else {
    g = new Engine({
      n,
      difficulty,
      rob: mode === "rob",
      length: mode === "south" ? 8 : 4,
      rng,
      trace: facts.trace,
    });
    record();
  }
  function record() {
    invariant(game, g, played);
    // This temporary projection is discarded. recorder.take may attach seat
    // zero's dealt IDs to it, never to the returned public event list.
    events = facts.take(project(game, g, null, played)).map((e, index) => ({
      ...e,
      handId,
      revision,
      index,
      visibility: "public",
    }));
    if (events.some((e) => e.kind === "deal"))
      g.players.forEach((p, i) => {
        p.name = "第 " + (i + 1) + " 席";
      });
    else dealt = undefined;
  }
  function view(seat) {
    if (!Number.isInteger(seat) || seat < 0 || seat >= n)
      throw Error("座位无效");
    const v = project(game, g, seat, played);
    if (g.phase === "offer")
      v.declaration = { from: g.offer.from, t: { ...g.offer.t } };
    if (events.some((e) => e.kind === "deal"))
      v.dealt =
        dealt?.[seat]?.slice() ??
        v.hand.filter((c) => c.id !== v.drawn).map((c) => c.id);
    return v;
  }
  function finished() {
    return (
      g.done &&
      (game === "dd" ||
        g.ended === true ||
        g.champion != null ||
        (mode === "cash" && handId >= 10))
    );
  }
  return {
    view,
    events: () => structuredClone(events),
    get turn() {
      return g.turn;
    },
    get done() {
      return g.done;
    },
    get finished() {
      return finished();
    },
    get handId() {
      return handId;
    },
    get revision() {
      return revision;
    },
    apply(seat, action) {
      if (g.done || seat !== g.turn) throw Error("当前没有行动权");
      const error = errorFor(view(seat), action);
      if (error) throw Error(error);
      const round = g.round;
      if (!apply(game, g, action, played)) throw Error("动作无效");
      if (game === "dd" && g.round !== round) handId++;
      revision++;
      record();
    },
    next() {
      if (!g.done || finished()) throw Error("无法开始下一手");
      g.start();
      played.length = 0;
      handId++;
      revision++;
      record();
    },
    // Bounded by the current hand. No replay, seeds, closures or local logs.
    snapshot() {
      const { rng, trace, log, ...state } = g;
      if (game === "poker") {
        state.pending = [...g.pending];
        state.raiseClosed = [...g.raiseClosed];
      }
      const cp = structuredClone({
        version: 1,
        config,
        state,
        played,
        handId,
        revision,
        events,
        dealt,
      });
      // V1's added-kan marker is non-enumerable for legacy checksum stability.
      if (game === "mah")
        g.players.forEach((p, i) =>
          p.melds.forEach((m, j) => {
            if (m.added) cp.state.players[i].melds[j].added = true;
          }),
        );
      return cp;
    },
  };
}

module.exports = { createReferee, restoreReferee };
