"use strict";
// One commit in, one P3 batch out. Neither the judge nor its command journal
// is available here. Movement keys follow the source node until P3 syncs the
// destination scene, even when a back becomes a publicly identified face.
const { piece } = require("./stage");
const { wallSlots } = require("./surface");

const list = (s, kind, seat) =>
  [...s.parts.values()].filter(
    (p) => p.kind === kind && (seat == null || p.seat === seat),
  );
const hand = (s, i) => list(s, "hand", i);
const back = ({ x, y, w, h, a, z }) => ({
  x,
  y,
  w,
  h,
  a,
  z,
  visibility: "back",
});
const move = (key, type, from, to, remove = false) => ({
  key,
  type,
  from,
  to,
  remove,
});
const travel = (from, to) => move(from.key, from.type, from, to);
const fade = (p, dest) =>
  move(p.key, p.type, p, { ...p, ...dest, opacity: 0 }, true);
const still = (a, b) =>
  a.x === b.x && a.y === b.y && a.a === b.a && a.w === b.w && a.h === b.h;

function plan(before, s, facts) {
  const game = s.id,
    mah = game === "mah",
    poker = game === "poker";
  const paint = (p) => piece(p, game);
  const events = [];
  const center = { x: s.width / 2, y: s.height / 2 };
  const width = Math.min(s.W * 0.085, s.H * 0.13);
  const deck = {
    ...center,
    y: center.y - s.H * 0.13,
    a: -14,
    w: width,
    h: width * 1.42,
    z: 65,
    visibility: "back",
  };
  const publicToken = (face, x, y, w, h = w) => ({
    face: String(face),
    visibility: "public",
    x,
    y,
    w,
    h,
    a: 0,
    z: 80,
  });
  const badge = (text, position = center) => {
    const w = Math.max(66, Math.min(s.W * 0.39, 28 + text.length * 20));
    const p = publicToken(
      text,
      position.x,
      position.y,
      w,
      Math.min(42, s.H * 0.106),
    );
    return move(
      "fx-label-" + events.length,
      "label",
      { ...p, y: p.y + 6 },
      { ...p, y: p.y - 9, opacity: 0 },
      true,
    );
  };
  let fact;
  const step = (kind, moves = [], extra = {}) => {
    const { handId, revision, index, actor } = fact;
    events.push({
      handId,
      revision,
      index: events.length,
      sourceIndex: index,
      kind,
      actor,
      visibility: "public",
      moves,
      ...extra,
    });
  };
  // Reuse the projected seat's visible deal order only. For every unknown
  // hand, assign anonymous slots in geometry order, never by card identity.
  const dealing = facts.some((f) => f.kind === "deal");
  const draw = facts.find((f) => f.kind === "draw");
  const arrived = draw && hand(s, draw.actor).at(-1);
  const opening = new Map();
  function deal(order) {
    const seats = s.anchors.map((_, i) =>
      hand(s, i).filter((p) => p !== arrived),
    );
    const indices = seats.map(() => 0);
    const targets = order.map((i) => {
      const j = indices[i]++,
        slot = seats[i][j];
      const id = i === 0 ? s.view.dealt?.[j] : undefined;
      const target =
        id == null ? slot : (seats[i].find((p) => p.choice === id) ?? slot);
      return { slot, target };
    });
    if (game === "dd")
      for (const p of list(s, "base")) targets.push({ slot: p, target: p });
    let sources;
    if (mah) {
      const wall = wallSlots(122, 0).map(({ k, side, stack, top, dead }) => {
        const { x, y, w, a } = s.wallAt(side, stack, top, dead);
        return {
          key: "w" + k,
          type: "tile",
          x,
          y,
          a,
          w,
          h: w * 1.36,
          z: top ? 6 : 4,
          visibility: "back",
        };
      });
      step(
        "Wall",
        // Mix the two ranks on each feeder before they rise in pairs.
        // Geometry is deterministic, independent of the shuffled identities.
        wall.map((p, k) => {
          const dial = s.parts.get("dial");
          const dx = p.x - dial.x,
            dy = p.y - dial.y;
          const offset = (k % 2 ? -1 : 1) * 0.16;
          const radius = k % 2 ? 0.81 : 0.62;
          return travel(
            {
              ...p,
              x: dial.x + dx * radius - dy * offset,
              y: dial.y + dy * radius + dx * offset,
              a: p.a + offset * 135 + ((k % 5) - 2) * 6,
              opacity: 0,
            },
            p,
          );
        }),
      );
      sources = wall;
    } else {
      if (poker) Object.assign(deck, back(s.packet));
      sources = targets.map((_, j) => ({
        ...deck,
        key: "fx-deck-" + j,
        type: "card",
        y: deck.y - (targets.length - j) * deck.w * 0.003,
        z: 60 + targets.length - j,
      }));
      step(
        "Shuffle",
        sources.map((p, j) => {
          const sign = j % 2 ? 1 : -1;
          return travel(
            {
              ...p,
              x: center.x + sign * p.w * 0.51,
              y: center.y + sign * p.h * 0.09,
              a: sign * 9,
              opacity: 0.4,
            },
            p,
          );
        }),
      );
      if (poker) {
        const end = s.parts.get("seat" + s.dealer);
        const to = publicToken(
          "D",
          end.x - Math.max(24, s.H * 0.075),
          end.y,
          Math.max(18, s.H * 0.05),
        );
        step("Button", [move("fx-button", "button", { ...to, ...center }, to)]);
      }
    }
    const sort = [];
    const cards = targets.map(({ slot, target }, j) => {
      const p = paint(target),
        source = sources[j];
      // A forced all-in may reach showdown in the very first revision.
      // Do not turn opponents' cards until that fact.
      const to = poker && target.seat !== 0 ? back(p) : p;
      const start = { ...to, x: slot.x, y: slot.y, a: slot.a, z: slot.z };
      opening.set(target.key, { ...to, key: source.key, type: source.type });
      if (!still(start, to))
        sort.push(move(source.key, source.type, start, to));
      return travel(source, start);
    });
    step(poker ? "HoleDeal" : "Deal", cards);
    if (sort.length && !poker) step("Sort", sort);
  }
  // Resolve a source only from a visible key or an anonymous reservation.
  // Within one revision a tile can pass through several positions.
  const pending = new Map();
  function pool(i) {
    if (!pending.has(i)) pending.set(i, hand(before, i).map(paint));
    return pending.get(i);
  }
  function pop(i, key, cut = false) {
    const items = pool(i),
      exact = items.findIndex((p) => p.key === key);
    // A closed kan anonymizes two ends, even for the owner. Source those
    // only from the four consumed tiles, never from the rest of the hand.
    const covered =
      i === 0 && key?.startsWith("mhidden-")
        ? items.findIndex((p) => !s.parts.has(p.key))
        : -1;
    const j =
      covered >= 0
        ? covered
        : exact >= 0
          ? exact
          : cut
            ? Math.floor((items.length - 1) * 0.5)
            : items.length - 1;
    return items.splice(j, 1)[0];
  }
  function shifts(i, additions = []) {
    const rest = pool(i).concat(additions);
    const moves = [];
    for (const p of hand(s, i)) {
      if (p === arrived) continue;
      const k = p.hidden ? 0 : rest.findIndex((old) => old.key === p.key);
      const [old] = rest.splice(k < 0 ? 0 : k, 1);
      const to = paint(p);
      if (old && !still(old, to)) moves.push(travel(old, to));
    }
    return moves;
  }
  function sortHand(i, kind = "Sort", additions = []) {
    const moves = shifts(i, additions);
    if (moves.length) step(kind, moves);
  }

  function reveal(i) {
    if (!i && s.view.seat === 0) return [];
    const old = dealing ? null : hand(before, i);
    return hand(s, i).map((p, j) => {
      const from = dealing ? opening.get(p.key) : paint(old[j]);
      return travel(from, paint(p));
    });
  }
  let claimed, declared;
  function japanese(e) {
    const i = e.actor;
    switch (e.kind) {
      case "indicator": {
        const p = paint(
          list(s, "wall").find(
            (p) => p.indicator === s.view.indicators.length - 1,
          ),
        );
        step("Indicator", [move(p.key, "tile", back(p), p)]);
        break;
      }
      case "draw": {
        const key = "w" + e.slot;
        let from;
        if (dealing) {
          const { side, stack, top, dead } = wallSlots(122, 0)[e.slot];
          const pos = s.wallAt(side, stack, top, dead);
          from = back({ ...pos, h: pos.w * 1.36, z: top ? 6 : 4 });
        } else from = paint(before.parts.get(key));
        const moves = [move(key, "tile", from, paint(arrived))];
        // The secondary readout is published only after the wall flip.
        if (dealing || e.rinshan) {
          const display = paint(s.parts.get("mah-indicators"));
          moves.push(travel({ ...display, opacity: dealing ? 0 : 1 }, display));
        }
        if (!dealing && !e.rinshan) moves.push(...shifts(i));
        if (e.rinshan) {
          for (const p of list(s, "wall")) {
            const old = before.parts.get(p.key);
            if (old && !still(old, p)) moves.push(travel(paint(old), paint(p)));
          }
        }
        step("Draw", moves);
        break;
      }
      case "riichi":
      case "discard": {
        const key = "m" + e.tile.id;
        const from = pop(i, key, !e.tsumogiri);
        const dest = s.parts.get(key);
        let to = paint(dest);
        if (dest.kind === "meld") {
          // A bot may claim immediately. Stage the river stop, then let the
          // actual meld fact carry that same piece to the exposed group.
          to = paint(s.called.get(key));
          claimed = { ...to, key: from.key };
        }
        const moves = [travel(from, to)];
        // In the rare extended third row, make space before the new tile
        // lands rather than jumping the existing row at final sync.
        for (const p of list(s, "river", i)) {
          const old = before.parts.get(p.key);
          if (old?.kind === "river" && !still(old, p))
            moves.push(travel(paint(old), paint(p)));
        }
        step(e.kind === "riichi" ? "Riichi" : "Discard", moves);
        const rest = shifts(i);
        const drawn = !e.tsumogiri && hand(before, i).find((p) => p.drawn);
        const insert = drawn && rest.find((m) => m.key === drawn.key);
        const close = rest.filter((m) => m !== insert);
        if (close.length) step("Sort", close);
        if (insert) step("Insert", [insert]);
        break;
      }
      case "deposit": {
        const p = paint(s.parts.get("stick" + i));
        step("Deposit", [
          move(p.key, "stick", { ...p, ...s.anchors[i] }, { ...p, z: 72 }),
        ]);
        break;
      }
      case "kakan": {
        const own =
          i === 0 && before.view.hand?.find((t) => t.t === e.tileType);
        const p = pop(i, own ? "m" + own.id : null);
        // Keep the publicly declared tile on the cloth while the human
        // considers chankan. On acceptance, the very same tile completes
        // the pon. An opponent's other tiles remain anonymous throughout.
        const waiting = hand(s, i).find((q) => q.declared);
        const added = list(s, "meld", i).find(
          (q) => q.added && before.parts.get(q.key)?.kind !== "meld",
        );
        const destination = paint(waiting || added);
        declared = { ...destination, key: p.key };
        if (added) {
          declared.x = p.x + 0.38 * (destination.x - p.x);
          declared.y = p.y + 0.38 * (destination.y - p.y);
        }
        step("DeclareKan", [travel(p, declared)]);
        break;
      }
      case "meld":
      case "ankan":
      case "addedKan": {
        const added = e.kind === "addedKan",
          m = e.meld;
        const action = added
          ? "AddedKan"
          : !m.open
            ? "ClosedKan"
            : m.kan
              ? "OpenKan"
              : m.kind === "seq"
                ? "Chi"
                : "Pon";
        const moves = [];
        const fresh = list(s, "meld", i).filter(
          (p) => before.parts.get(p.key)?.kind !== "meld",
        );
        for (const p of fresh) {
          let from;
          if (added) from = declared ?? pop(i, p.key);
          else if (m.open && p.sideways)
            from = claimed ?? paint(before.parts.get(p.key));
          else from = pop(i, p.key);
          moves.push(travel(from, paint(p)));
        }
        for (const p of list(s, "meld", i)) {
          const q = before.parts.get(p.key);
          if (q?.kind === "meld" && !still(q, p))
            moves.push(travel(paint(q), paint(p)));
        }
        step(action, moves);
        sortHand(i);
        break;
      }
      case "ron":
      case "tsumo": {
        const ron = e.kind === "ron";
        const show = reveal(i);
        if (!ron && i === 0) {
          const key = "m" + e.tile.id;
          show.push(
            travel(paint(before.parts.get(key)), paint(s.parts.get(key))),
          );
        }
        step(
          ron ? "Ron" : "Tsumo",
          [
            ...show,
            badge(
              e.chankan ? "抢杠荣和" : ron ? "荣和" : "自摸",
              s.parts.get("dial"),
            ),
          ],
          { hold: 160 },
        );
        break;
      }
      case "exhaustive":
        step("Exhaustive", [badge(e.reason || "流局", s.parts.get("dial"))], {
          hold: 160,
        });
        break;
    }
  }

  const poolPosition = s.parts.get("pot");
  function chips(i, amount, from, to, remove, key = "fx-chip-" + i) {
    const chip = (p) => publicToken(amount, p.x, p.y, s.chipSize);
    return move(key, "chip", chip(from), chip(to), remove);
  }
  const paid = (i, n) => chips(i, n, s.bank[i], s.wagers[i], false);
  function holdem(e) {
    const i = e.actor;
    switch (e.kind) {
      case "blinds":
        step("Blind", [paid(e.sb, e.paidSmall), paid(e.bb, e.paidBig)]);
        break;
      case "fold": {
        const cards = hand(before, i).map((p) => {
          const from = paint(p);
          const to = {
            ...back(from),
            ...s.burn,
            w: s.packet.w,
            h: s.packet.h,
            z: 6,
          };
          return move(p.key, "card", from, to);
        });
        step("Fold", cards);
        break;
      }
      case "raise":
      case "call": {
        const action = e.allIn
          ? "AllIn"
          : e.kind === "raise"
            ? e.highBefore
              ? "Raise"
              : "BetTo"
            : e.amount
              ? "Call"
              : "Check";
        const moves = e.amount
          ? [paid(i, e.amount)]
          : [badge("过牌", s.anchors[i])];
        const previousBet = before.parts.get("bet" + i);
        if (previousBet && e.amount) moves.push(fade(paint(previousBet), {}));
        if (e.allIn && before.parts.has("stack" + i))
          moves.push(fade(paint(before.parts.get("stack" + i)), {}));
        step(action, moves);
        break;
      }
      case "collect": {
        // Give the previous call room to finish at normal speed. Fast play
        // still honors the P3 single-voice, no-backlog policy.
        const last = events.at(-1);
        if (
          last &&
          ["Call", "Check", "AllIn", "Raise", "BetTo", "Fold"].includes(
            last.kind,
          )
        )
          last.hold = 310;
        const moves = [];
        e.bets.forEach((n, j) => {
          if (!n) return;
          // Reuse the node that just landed, otherwise the previous wager
          // itself becomes the moving stack. There is never a parked copy.
          const moving = events.some((evt) =>
            evt.moves.some((m) => m.key === "fx-chip-" + j),
          );
          const key = moving ? "fx-chip-" + j : "bet" + j;
          const transfer = chips(j, n, s.wagers[j], poolPosition, true, key);
          transfer.to.opacity = 0;
          moves.push(transfer);
        });
        // The total is fixed by all accepted bets. Show it through the
        // runout, before any hand is revealed or any payout is animated.
        const pot = paint(poolPosition);
        moves.push(travel(pot, pot));
        step("Collect", moves);
        break;
      }
      case "burn":
        step("Burn", [
          move("fx-burn", "card", back(s.packet), {
            ...back(s.packet),
            ...s.burn,
          }),
        ]);
        break;
      case "flop":
      case "turn":
      case "river": {
        const [kind, start] = {
          flop: ["Flop", 0],
          turn: ["Turn", 3],
          river: ["River", 4],
        }[e.kind];
        step(
          kind,
          e.cards.map((_, j) => {
            const p = paint(s.parts.get("board" + (start + j)));
            return move(p.key, "card", back(s.packet), p);
          }),
        );
        break;
      }
      case "showdown":
        step("Showdown", e.seats.flatMap(reveal));
        break;
      case "award":
      case "refund":
        step(
          e.kind === "award" ? "Award" : "Refund",
          e.payouts.map(({ actor, amount }) =>
            chips(
              actor,
              amount,
              poolPosition,
              s.bank[actor],
              true,
              e.kind + "-" + e.pot + "-" + actor,
            ),
          ),
          { pot: e.pot, hold: 90 },
        );
        break;
      case "eliminate":
        step("Eliminate", [badge("第 " + e.place + " 名", s.anchors[e.seat])], {
          actor: e.seat,
        });
        break;
      case "champion":
        step("Champion", [badge("冠军", s.anchors[i])]);
        break;
    }
  }
  const sweep = (pieces) =>
    pieces.map((p) =>
      fade(paint(p), {
        x: center.x - s.W * 0.39,
        y: center.y + s.H * 0.035,
        a: -16,
      }),
    );
  function landlord(e) {
    const i = e.actor;
    switch (e.kind) {
      case "bid": {
        const kind = e.bid ? (e.rob ? "Rob" : "Bid") : "Decline";
        const text = e.bid
          ? e.rob
            ? "抢地主"
            : s.view.rob
              ? "叫地主"
              : e.bid + " 分"
          : e.rob
            ? "不抢"
            : "不叫";
        step(kind, [badge(text, s.anchors[i])], {
          noVoice: !e.bid && !e.rob,
          mode: e.mode,
          bid: e.bid,
          rob: !!e.rob,
          hold: 120,
        });
        break;
      }
      case "redeal":
        step(
          "Sweep",
          sweep([...list(before, "hand"), ...list(before, "base")]),
        );
        break;
      case "bottom": {
        const base = list(s, "base").map(paint);
        step(
          "RevealBottom",
          base.map((p) => travel(paint(before.parts.get(p.key)), p)),
          { hold: 220 },
        );
        const extra = hand(s, i).filter((p) => !before.parts.has(p.key));
        const moves = e.cards.map((card, j) => {
          const p = paint(!i ? s.parts.get("c" + card.id) : extra[j]);
          const staged = i
            ? p
            : {
                ...p,
                x: center.x + (j - 1) * p.w * 0.56,
                y: p.y - p.h * 0.46,
                a: (j - 1) * 5,
                z: 65 + j,
              };
          return move(p.key, "card", base[j], staged);
        });
        step("TakeBottom", moves);
        if (i) {
          // The other landlord collects all twenty backs before spreading
          // them again. No identity follows a bottom card into the fan.
          const all = pool(i).concat(moves.map((m) => m.to));
          const stack = all.map((p) => ({ ...p, ...s.anchors[i], a: 0 }));
          step(
            "Sort",
            all.map((p, j) => travel(p, stack[j])),
          );
          step(
            "Sort",
            hand(s, i).map((p, j) => travel(stack[j], paint(p))),
          );
        } else
          sortHand(
            i,
            "Sort",
            moves.map((m) => m.to),
          );
        break;
      }
      case "play": {
        const combo = e.combo.type;
        const moves = list(s, "play").map((p) =>
          travel(pop(i, p.key), paint(p)),
        );
        const voice = {
          pair: "pair",
          triple1: "triple",
          straight: "straight",
          pairs: "pairs",
          plane: "plane",
          plane1: "plane",
          plane2: "plane",
        }[combo];
        step("Play", [...moves, ...sweep(list(before, "play"))], {
          combo: voice,
        });
        sortHand(i);
        break;
      }
      case "pass":
        step("Pass", [badge("不出", s.anchors[i])]);
        break;
      case "sweep":
        step("Sweep", sweep(list(before, "play")));
        break;
      case "multiplier": {
        const p = badge("× " + e.value, s.parts.get("mult"));
        if (e.cause === "bomb" || e.cause === "rocket") {
          // Lift the combo as a group only after the action is public.
          const accents = events
            .find((evt) => evt.kind === "Play")
            .moves.filter((m) => !m.remove)
            .map(({ key, to }) => move(key, "card", to, to));
          step(e.cause === "bomb" ? "Bomb" : "Rocket", [p, ...accents]);
        } else if (events.length) events.at(-1).moves.push(p);
        break;
      }
      case "spring":
        step("Spring", [badge(e.spring)], { noVoice: e.spring !== "春天" });
        break;
    }
  }
  const convert = mah ? japanese : poker ? holdem : landlord;
  for (const e of facts) {
    if (e.visibility !== "public") continue;
    fact = e;
    if (e.kind === "deal") deal(e.order);
    else if (e.kind === "settle") {
      const moves = [];
      if (mah)
        e.result.delta.forEach((amount, i) => {
          if (!amount) return;
          const stick = (pos) => ({
            ...publicToken(
              Math.abs(amount),
              pos.x,
              pos.y,
              s.H * 0.106,
              s.H * 0.013,
            ),
            a: 0,
          });
          const a = stick(s.anchors[i]),
            b = stick(s.parts.get("dial"));
          moves.push(
            move(
              "fx-stick-" + i,
              "stick",
              amount > 0 ? b : a,
              { ...(amount > 0 ? a : b), opacity: 0 },
              true,
            ),
          );
        });
      moves.push(
        badge(
          poker
            ? "底池分配"
            : mah
              ? "本局结算"
              : e.result.winner === s.view.landlord
                ? "地主胜利"
                : "农民胜利",
        ),
      );
      step("Settle", moves);
    } else convert(e);
  }
  return events;
}
module.exports = { plan };
