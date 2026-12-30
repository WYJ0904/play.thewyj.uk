const G = require("./engine");
const { chips } = require("./art/chips");
const modes = {
  mah: { name: "立直麻将", sub: "四人 · 东风 / 半庄" },
  poker: { name: "德州扑克", sub: "2–6 人 · 休闲 / 锦标赛" },
  dd: { name: "斗地主", sub: "三人 · 叫分 / 抢地主" },
};
const levels = { easy: "简单", normal: "普通", hard: "困难" },
  styles = { safe: "稳健", balanced: "均衡", attack: "进攻" };
const state = { active: "", games: {} };

const icons = {
  arrow: "M5 19 19 5 M5 5h14v14",
  back: "M21 12H3m8-8-8 8 8 8",
  log: "M4 3h16v18H4z M8 8h8M8 12h8M8 16h4",
  sound: "M3 9h4l5-5v16l-5-5H3z M16 8q4 4 0 8 M19 5q7 7 0 14",
  mute: "M3 9h4l5-5v16l-5-5H3z M16 9l6 6m0-6-6 6",
  settings:
    "M10 2h4l.7 2.7 2.1 1.2 2.7-.7 2 3.5-2 2v2.6l2 2-2 3.5-2.7-.7-2.1 1.2L14 22h-4l-.7-2.7-2.1-1.2-2.7.7-2-3.5 2-2v-2.6l-2-2 2-3.5 2.7.7 2.1-1.2z M15.4 12a3.4 3.4 0 1 1-6.8 0 3.4 3.4 0 1 1 6.8 0",
  close: "M5 5l14 14M5 19 19 5",
  zoom: "M20 20l-5-5 M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0 M7 10h6m-3-3v6",
  book: "M12 5Q7 2 2 4v15q5-2 10 1 5-3 10-1V4q-5-2-10 1v15",
  info: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 11v6M12 7v.3",
};
function icon(k) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"><path d="${icons[k]}"/></svg>`;
}
function btn(cmd, label, arg = "", cls = "", disabled = false, title = "") {
  return `<button data-cmd="${cmd}" data-arg="${arg}" class="${cls}" ${disabled ? "disabled" : ""} ${title ? 'aria-label="' + title + '" title="' + title + '"' : ""}>${label}</button>`;
}
const tool = (cmd, k, name) => btn(cmd, icon(k), "", "tool", false, name);
const segment = (cmd, obj, selected) =>
  `<div class="segment" role="group" aria-label="${{ level: "对手难度", style: "打法", speed: "出牌速度", motion: "牌桌动画", theme: "外观", format: "赛制", perspective: "复盘视角" }[cmd] || cmd}">${Object.entries(
    obj,
  )
    .map(
      ([k, v]) =>
        `<button data-cmd="${cmd}" data-arg="${k}" class="${k == selected ? "on" : ""}" aria-pressed="${k == selected}">${v}</button>`,
    )
    .join("")}</div>`;
function stillLife(id) {
  if (id === "mah") return tiles([{ t: 27 }, { t: 18 }, { t: 4, red: true }]);
  if (id === "poker")
    return (
      cards([
        { r: 14, s: 1 },
        { r: 14, s: 0 },
      ]) +
      chips(20) +
      chips(125)
    );
  return cards([
    { r: 13, s: 0 },
    { r: 16, s: 0 },
    { r: 17, s: 1 },
  ]);
}
function lobby() {
  return `<section class="lobby"><header><div class="brand">Round 闲局</div>
 ${btn("records", icon("log") + "<span>战绩与复盘</span>", "", "tool nav-link", false, "战绩与复盘")}${btn("help", icon("book") + "<span>教程与规则</span>", "", "tool nav-link", false, "教程与规则")}${tool("sound", state.sound ? "sound" : "mute", state.sound ? "静音" : "开启声音")}${tool("settings", "settings", "设置")}</header>
 <div class="library">
 <div class="lead"><h1>游戏大厅</h1><div class="level"><span>对手难度</span>${segment("level", levels, state.level)}</div></div>
 <div class="posters">${Object.entries(modes)
   .map(([id, m]) =>
     btn(
       "enter",
       `<span class="art" aria-hidden="true"><span class="still">${stillLife(id)}</span></span><span class="cta"><strong>${m.name}</strong>${state.games[id] ? "<span>返回牌桌</span>" : ""}${icon("arrow")}</span>`,
       id,
       "poster " + id,
     ),
   )
   .join("")}</div>
 </div></section>`;
}
const score = (n) => (n > 0 ? "+" + n : String(n));
const { card } = require("./art/deck");
const cards = (a) => a.map(card).join("");
const { tile } = require("./art/tiles");
const tiles = (a) => a.map(tile).join("");
const melds = (p) =>
  p.melds
    .map(
      (m) =>
        `<span class="meld">${m.tiles.map((t, i) => (!m.open && (i === 0 || i === 3) ? '<span class="tile hidden-tile"></span>' : tile(t))).join("")}</span>`,
    )
    .join("");
function poker(g, l) {
  const me = g.players[0];
  return {
    line: g.watching
      ? "观战 · 你的名次为第 " + g.places[0] + " 名"
      : "本轮投入 " +
        me.bet +
        (l?.canRaise ? (g.high ? "　最低加注至 " : "　最低下注 ") + l.min : ""),
    actions: l
      ? btn("hint", "提示") +
        btn("fold", "弃牌", "", "", !l.fold) +
        btn(
          "call",
          l.check
            ? "过牌"
            : (l.call === me.stack ? "全下跟注 " : "跟注 ") + l.call,
          "",
          "primary",
        ) +
        btn("raisePanel", g.high ? "加注" : "下注", "", "", !l.canRaise)
      : "",
  };
}
function landlord(g, l, sel) {
  const bid = g.phase === "bid";
  const hand = [...g.players[0].cards].reverse();
  const chosen = hand.filter((c) => sel.includes(c.id)),
    combo = G.ddClass(chosen);
  const valid = G.ddBeats(combo, g.current?.combo);
  return {
    line: sel.length
      ? !combo
        ? "牌型无效"
        : !valid
          ? "无法压过上家"
          : G.ddNames[combo.type]
      : bid
        ? "选择叫牌"
        : "点选手牌",
    actions: !l
      ? ""
      : bid
        ? l.bids
            .map((n) =>
              btn(
                "bid",
                g.rob
                  ? g.bidder < 0
                    ? n
                      ? "叫地主"
                      : "不叫"
                    : n
                      ? "抢地主"
                      : "不抢"
                  : n
                    ? n + " 分"
                    : "不叫",
                n,
                n === (g.rob ? 1 : 3) ? "primary" : "",
              ),
            )
            .join("")
        : btn("hint", "提示") +
          btn("clear", "重选", "", "", !sel.length) +
          btn("pass", "Pass", "", "", !l.pass) +
          btn("play", "出牌", "", "primary", !valid),
  };
}
function assistance(g, p, sel) {
  const hand = p.hand.filter((t) => !sel.includes(t.id)),
    count = G.shanten(G.counts(hand), p.melds.length);
  return (
    (count < 0 ? "和牌形" : count === 0 ? "听牌" : count + " 向听") +
    (!sel.length && hand.length % 3 === 1 && g.furiten(0) ? " · 振听" : "") +
    " ｜ "
  );
}
function mahjong(g, l, sel) {
  const p = g.players[0],
    offer = g.phase === "offer";
  let actions = "";
  if (l && offer)
    actions =
      btn("respond", "过", "pass") +
      (l.type === "ron"
        ? btn("respond", "荣和", "ron", "primary")
        : l.options
            .map((o, i) =>
              btn(
                "respond",
                { chi: "吃", pon: "碰", kan: "杠" }[o.kind] +
                  (o.kind === "chi" ? o.types.map(G.tileName).join("") : " "),
                i,
                "primary",
              ),
            )
            .join(""));
  if (l && !offer)
    actions =
      btn("hint", "提示") +
      (l.abort ? btn("abort", "九种九牌") : "") +
      l.kan.map((t) => btn("ankan", "暗杠 " + G.tileName(t), t)).join("") +
      l.kakan.map((t) => btn("kakan", "加杠 " + G.tileName(t), t)).join("") +
      (l.tsumo ? btn("tsumo", "自摸", "", "primary") : "") +
      (l.riichi.length
        ? btn("riichi", "立直", "", "", !l.riichi.includes(sel[0]))
        : "") +
      btn("discard", "打牌", "", "primary", !l.discard.includes(sel[0]));
  const selected = p.hand.find((t) => t.id === sel[0]);
  return {
    line: `${state.assist && !g.noHints && !g.done ? assistance(g, p, sel) : ""}${offer && g.offer ? g.players[g.offer.from].name + (g.upgrade ? " 加杠 " : " 打出 ") + tile(g.offer.t) : !g.done && g.turn === 0 ? (p.riichi ? "已立直" : l.riichi.length ? "蓝点牌可立直" : selected ? "已选 " + G.tileName(selected.t) : "选择一张手牌") : g.log[0] || "东风场"}`,
    actions,
  };
}
function table(id, g, sel, msg) {
  const l = g.turn === 0 && !g.done ? g.legal() : null;
  const view = { mah: mahjong, poker, dd: landlord }[id](g, l, sel);
  const status = g.done
    ? "本局结束"
    : l
      ? "轮到你了"
      : (g.players[g.turn]?.name ?? "其他座位") + " 正在思考…";
  const text = g.done ? "本局结束" : msg || status;
  const caption = g.done ? "" : view.line;
  const controls =
    g.done && g.online
      ? btn("result", "查看结算") +
        (g.complete
          ? btn("home", "返回大厅", "", "primary")
          : "<span>即将进入下一手</span>")
      : g.done
        ? btn("result", "查看结算") +
          btn("next", g.ended ? "新一场" : "下一局", "", "primary")
        : view.actions || '<span class="thinking">•••</span>';
  const shell = `<section class="table ${id}"><header>${tool("home", "back", "返回大厅")}<strong><b class="table-brand">Round 闲局</b>${modes[id].name}</strong><span>${levels[g.difficulty]} · ${styles[g.style]} · ${g.mode === "tournament" ? "淘汰赛" : g.mode === "south" ? "半庄战" : g.mode === "east" ? "东风战" : g.mode === "bid" ? "叫分" : g.mode === "rob" ? "抢地主" : "休闲桌"}</span>${id === "mah" ? tool("rivers", "zoom", "放大牌河与副露") : ""}${tool("rules", "info", "规则")}${tool("log", "log", "牌局记录")}${tool("settings", "settings", "设置")}</header>
 <div class="stage"><div class="rail"><div class="inlay"></div><div class="trim"><i></i><i></i><i></i><i></i></div></div><div class="arena ${id === "mah" ? "tiles" : ""}"></div></div>
 <div class="bottom"><div class="prompt" role="status"></div><div class="actions"></div></div></section>`;
  return { shell, status: `<b>${text}</b><span>${caption}</span>`, controls };
}
module.exports = {
  modes,
  levels,
  styles,
  state,
  btn,
  tool,
  segment,
  lobby,
  table,
  score,
  tiles,
  tile,
  card,
  cards,
  melds,
};
