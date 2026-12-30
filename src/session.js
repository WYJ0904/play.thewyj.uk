const Game = require("./engine");
const modes = {
  mah: { name: "立直麻将", sub: "四人 · 东风 / 半庄", Type: Game.Mahjong },
  poker: { name: "德州扑克", sub: "2–6 人 · 无限注", Type: Game.Poker },
  dd: { name: "斗地主", sub: "三人 · 叫分 / 抢地主", Type: Game.Landlord },
};
const levels = { easy: "简单", normal: "普通", hard: "困难" };
const state = {
  active: "",
  theme: "auto",
  assist: true,
  level: "normal",
  motion: "normal",
  speed: 480,
  sound: false,
  games: {},
};
const key = "xianju.local.v1";
function save() {
  try {
    sessionStorage.setItem(
      key,
      JSON.stringify(
        { ...state, replays: require("./replay").items },
        (k, v) => (v instanceof Set ? [...v] : v),
      ),
    );
    return true;
  } catch {
    return false;
  }
}
function restore() {
  try {
    const json = sessionStorage.getItem(key);
    if (!json) return;
    const snapshot = JSON.parse(json, (k, v) => {
      if (
        ["__proto__", "prototype", "constructor"].includes(k) ||
        /[<>&"']/.test(k) ||
        (typeof v === "string" && /[<>&"']/.test(v))
      )
        throw Error("invalid");
      return v;
    });
    if (
      !Object.hasOwn(levels, snapshot.level) ||
      ![120, 480, 920].includes(snapshot.speed)
    )
      return;
    const games = {};
    if (snapshot.replays)
      Object.assign(require("./replay").items, snapshot.replays);
    for (const [id, { Type }] of Object.entries(modes)) {
      const g = snapshot.games[id];
      if (!g) continue;
      if (!Array.isArray(g.players) || !Array.isArray(g.log)) continue;
      if (id === "poker") {
        g.pending = new Set(g.pending);
        g.raiseClosed = new Set(g.raiseClosed);
      }
      g.rng = Math.random;
      games[id] = Object.setPrototypeOf(g, Type.prototype);
    }
    Object.assign(state, {
      theme: ["light", "dark", "auto"].includes(snapshot.theme)
        ? snapshot.theme
        : "auto",
      assist: snapshot.assist !== false,
      games,
      level: snapshot.level,
      motion: ["normal", "fast", "off"].includes(snapshot.motion)
        ? snapshot.motion
        : "normal",
      speed: snapshot.speed,
      sound: !!snapshot.sound,
      active: Object.hasOwn(games, snapshot.active) ? snapshot.active : "",
    });
  } catch {
    return;
  }
}
function openTable(id, reset = false, opts = {}) {
  state.active = id;
  if (reset || !state.games[id])
    state.games[id] = new modes[id].Type({ ...opts, difficulty: state.level });
  return state.games[id];
}
// Local command boundary. The game, not the rendered button, validates each move.
function move(id, g, cmd, arg, selection) {
  if (g.done || g.turn !== 0) return false;
  if (id === "poker") return g.act(0, cmd, arg);
  if (id === "dd") {
    if (cmd === "bid") return g.bid(0, arg);
    if (cmd === "play" || cmd === "pass")
      return g.play(0, cmd === "play" ? selection : []);
  } else if (id === "mah") {
    if (cmd === "respond") return g.respond(arg);
    if (cmd === "abort") return g.abort(0);
    if (cmd === "tsumo") return g.tsumo(0);
    if (cmd === "ankan" || cmd === "kakan") return g[cmd](0, arg);
    if (cmd === "discard" || cmd === "riichi")
      return g.discard(0, selection[0], cmd === "riichi");
  }
  return false;
}
module.exports = { modes, levels, state, save, restore, openTable, move };
