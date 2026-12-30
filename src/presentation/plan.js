"use strict";
// Durations in presentation milliseconds. Events in a batch run in cursor order.
const profiles = {
  mah: {
    Wall: [640, 1],
    Deal: [300, 28],
    Indicator: [200],
    Draw: [320],
    Insert: [220],
    Discard: [300],
    Sort: [180],
    Chi: [300],
    Pon: [300],
    OpenKan: [320],
    ClosedKan: [320],
    DeclareKan: [210],
    AddedKan: [260],
    Riichi: [300],
    Deposit: [280],
    Ron: [420, 14],
    Tsumo: [420, 14],
    Exhaustive: [400, 10],
    Settle: [420],
  },
  poker: {
    Shuffle: [680, 6],
    Button: [260],
    Blind: [320],
    HoleDeal: [260, 88],
    Fold: [240, 20],
    BetTo: [300],
    Call: [300],
    Check: [180],
    Raise: [300],
    AllIn: [300],
    Collect: [240, 18],
    Burn: [230],
    Flop: [260, 85],
    Turn: [320],
    River: [320],
    Showdown: [310, 65],
    Refund: [380],
    Award: [380],
    Eliminate: [440],
    Champion: [580],
    Settle: [440],
  },
  dd: {
    Shuffle: [680, 6],
    Deal: [260, 30],
    Bid: [220],
    Rob: [220],
    Decline: [180],
    RevealBottom: [260, 44],
    TakeBottom: [320, 30],
    Sort: [180],
    Select: [100],
    Play: [320, 10],
    Pass: [160],
    Sweep: [250, 8],
    Bomb: [350, 10],
    Rocket: [390, 10],
    Spring: [380],
    Settle: [440],
  },
};
const voices = {
  mah: {
    Chi: "chi",
    Pon: "pon",
    OpenKan: "kan",
    ClosedKan: "kan",
    DeclareKan: "kan",
    Riichi: "riichi",
    Ron: "ron",
    Tsumo: "tsumo",
    Exhaustive: "draw",
  },
  poker: {
    Fold: "fold",
    Check: "check",
    Call: "call",
    Raise: "raise",
    AllIn: "allin",
    BetTo: "bet",
    Showdown: "show",
    Collect: "collect",
    Champion: "champion",
  },
  dd: {
    Bid: "bid",
    Rob: "rob",
    Decline: "decline",
    Pass: "pass",
    Bomb: "bomb",
    Rocket: "rocket",
    Spring: "spring",
  },
};
const speeds = { normal: 1, fast: 0.44, off: 0 };
// Bomb and Rocket speak on their multiplier step, never twice on Play.
const playVoices = new Set([
  "single",
  "pair",
  "triple",
  "triple1",
  "triple2",
  "straight",
  "pairs",
  "plane",
  "plane1",
  "plane2",
  "four1",
  "four2",
]);
function check(ok) {
  if (!ok) throw new TypeError("Invalid projected presentation data");
}
function cursor({ handId, revision, index }) {
  const id = [handId, revision, index];
  check(id.every((n) => Number.isSafeInteger(n) && n >= 0));
  return id;
}
function newer(a, b) {
  return !b || (a[0] - b[0] || a[1] - b[1] || a[2] - b[2]) > 0;
}
function point(p, viewer) {
  const { x, y, w, h, a = 0, z = 1, visibility = "back", opacity = 1 } = p;
  check(
    [x, y, w, h, a, z, opacity].every(Number.isFinite) &&
      w > 0 &&
      h > 0 &&
      opacity >= 0 &&
      opacity <= 1,
  );
  const visible =
    visibility === "public" ||
    (viewer !== null && visibility === "self" && p.owner === viewer);
  const face = visible ? p.face : null;
  check(
    !visible ||
      (typeof face === "string" && face.length > 0 && face.length <= 64),
  );
  return { x, y, w, h, a, z, opacity, face };
}
function piece(p, viewer, geometry = p) {
  check(
    typeof p.key === "string" &&
      p.key.length > 0 &&
      p.key.length <= 100 &&
      ["tile", "card", "chip", "stick", "label", "button"].includes(p.type),
  );
  return { key: p.key, type: p.type, ...point(geometry, viewer) };
}
// 'name' is also the fallback material in the original P3 sound bank.
// The local table selects a more specific recording for each contact.
const contacts = {
  tile: {
    Wall: "collision",
    Deal: "draw",
    Indicator: "collision",
    Draw: "draw",
    Insert: "sort",
    Sort: "sort",
    Chi: "collision",
    Pon: "collision",
    OpenKan: "collision",
    ClosedKan: "collision",
    AddedKan: "collision",
    Ron: "collision",
    Tsumo: "collision",
  },
  card: {
    Deal: "deal",
    HoleDeal: "deal",
    Burn: "pull",
    TakeBottom: "pull",
    Fold: "slide",
    Sort: "slide",
    Sweep: "slide",
  },
  chip: {
    Blind: "stack",
    BetTo: "bet",
    Call: "bet",
    Raise: "bet",
    AllIn: "bet",
    Collect: "collect",
    Award: "award",
    Refund: "award",
  },
};
function plan(game, viewer, events, previous, voiceFor) {
  check(Object.hasOwn(profiles, game) && Array.isArray(events));
  const tracks = [],
    cues = [],
    steps = [];
  let end = 0,
    last = previous;
  for (const e of events) {
    const id = cursor(e);
    if (!newer(id, previous)) continue;
    check(newer(id, last));
    last = id;
    // A private step must never determine public timing or sound.
    if (
      e.visibility !== "public" &&
      !(e.visibility === "self" && viewer !== null && e.actor === viewer)
    )
      continue;
    const { kind, moves, hold = 0 } = e;
    check(
      Object.hasOwn(profiles[game], kind) &&
        Array.isArray(moves) &&
        Number.isFinite(hold) &&
        hold >= 0,
    );
    const [duration, gap = 0] = profiles[game][kind];
    // Leave each winner a turn to call ron. An owner's reveal may contain
    // just the badge, so its stagger alone is not enough for a second ron.
    const repeatRon = kind === "Ron" && steps.at(-1)?.kind === "Ron";
    const start =
      end +
      (repeatRon
        ? 180
        : ["Chi", "Pon", "OpenKan", "Award"].includes(kind)
          ? 120
          : 0);
    steps.push({ id, kind, start });
    let voice = voices[game][kind];
    if (kind === "Play" && playVoices.has(e.combo)) voice = e.combo;
    if (voiceFor) voice = voiceFor(game, e, voice);
    else if (e.noVoice) voice = undefined;
    if (voice)
      cues.push({
        at: start,
        channel: "voice",
        name: voice,
        game,
        actor: e.actor,
      });
    if (kind === "Shuffle")
      cues.push({ at: start, channel: "fx", name: "shuffle" });
    if (kind === "Wall" && moves.length)
      cues.push({ at: start, channel: "fx", name: "tile", sample: "wall" });
    end = start + duration;
    const keys = new Set();
    let contacted = false;
    for (const [i, m] of moves.entries()) {
      const { key, type } = m;
      check(!keys.has(key));
      keys.add(key);
      const from = piece(m, viewer, m.from);
      const to = piece(m, viewer, m.to);
      const delay = gap * i;
      const t =
        start +
        (["Play", "Sweep"].includes(kind) ? Math.min(110, delay) : delay);
      const flip = (from.face === null) !== (to.face === null);
      tracks.push({
        key,
        type,
        from,
        to,
        start: t,
        duration,
        kind,
        flip,
        remove: !!m.remove,
        side: i % 2 ? 1 : -1,
      });
      end = Math.max(end, t + duration);
      if (
        ["label", "button"].includes(type) ||
        ["Shuffle", "Select"].includes(kind)
      )
        continue;
      const name = type === "card" ? "paper" : type;
      if (
        contacted &&
        ["Wall", "Sort", "Insert", "Collect", "Award", "Draw"].includes(kind)
      )
        continue;
      if (flip && type === "card" && !kind.endsWith("Deal"))
        cues.push({ at: t + duration * 0.5, channel: "fx", name: "flip" });
      const sample =
        type === "card" && kind === "Play" && m.remove
          ? "slide"
          : (contacts[type]?.[kind] ?? name);
      if (!contacted && type === "chip" && sample === "bet")
        cues.push({ at: t, channel: "fx", name: "chip" });
      // The animation reaches the felt at 86%, before the small rebound.
      // Continuous slides, scrapes and scoops sound during travel.
      const contact = ["slide", "pull", "sort", "collect", "award"].includes(
        sample,
      )
        ? 0.16
        : 0.86;
      cues.push({ at: t + duration * contact, channel: "fx", name, sample });
      contacted = true;
    }
    end += hold;
  }
  return { steps, tracks, cues: cues.sort((a, b) => a.at - b.at), end, last };
}
module.exports = { profiles, speeds, plan, piece, cursor, newer };
