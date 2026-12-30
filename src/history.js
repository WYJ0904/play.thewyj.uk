"use strict";
const { names, rankName, sum } = require("./common");
const { tileName } = require("./riichi");
const { ddNames } = require("./landlord");
const { pokerNames } = require("./poker");
const {
  btn,
  segment,
  cards,
  tiles,
  tile,
  score,
  levels,
  styles,
} = require("./view");

const labels = {
  mah: "立直麻将",
  poker: "德州扑克",
  dd: "斗地主",
  east: "东风",
  south: "半庄",
  cash: "休闲",
  tournament: "锦标赛",
  bid: "叫分",
  rob: "叫抢",
  ...levels,
  ...styles,
  match: "整场",
  hand: "单局",
};
const label = ({ game, mode, difficulty, style, role }) =>
  [game, mode, difficulty, style]
    .map((k) => labels[k])
    .concat(role)
    .filter(Boolean)
    .join(" · ");
const ranks = (list) =>
  list.map((c) => (c.r < 16 ? "♠♥♣♦"[c.s] : "") + rankName(c.r)).join(" ");
const tileText = (t) => (t.red ? "赤" : "") + tileName(t.t);
const seat = (i) => names[i] ?? "";
const plain = (text) =>
  String(text).replace(/[<>&"']/g, (c) => "＜＞＆＂＇"["<>&\"'".indexOf(c)]);

// Only the fields declared for a public action are read. Never echo raw payloads.
function action(e, game, roster = names) {
  const seat = (i) => roster[i] ?? "";
  const who = seat(e.actor);
  switch (e.kind) {
    case "deal":
      return "发牌";
    case "blinds":
      return (
        seat(e.sb) +
        " 小盲 " +
        (e.paidSmall ?? e.small) +
        "，" +
        seat(e.bb) +
        " 大盲 " +
        (e.paidBig ?? e.big)
      );
    case "fold":
      return who + " 弃牌";
    case "call":
      return (
        who +
        (e.amount ? " 跟注 " + e.amount : " 过牌") +
        (e.allIn ? " · 全下" : "")
      );
    case "raise":
      return (
        who +
        (e.highBefore === 0 ? " 下注 " : " 加注至 ") +
        e.to +
        (e.allIn ? " · 全下" : "")
      );
    case "collect":
      return "收池 " + sum(e.bets);
    case "burn":
      return "烧牌";
    case "flop":
    case "turn":
    case "river":
      return (
        { flop: "翻牌", turn: "转牌", river: "河牌" }[e.kind] +
        " " +
        ranks(e.cards)
      );
    case "showdown":
      return e.seats.map(seat).join("、") + " 摊牌";
    case "refund":
    case "award":
      return (
        (e.kind === "refund" ? "退回 " : "派彩 ") +
        (e.payouts
          ? e.payouts.map((p) => seat(p.actor) + " " + p.amount).join("、")
          : e.winners.map(seat).join("、") + " 共 " + e.amount)
      );
    case "eliminate":
      return seat(e.seat) + " 淘汰 · 第 " + e.place + " 名";
    case "champion":
      return who + " 夺冠";
    case "discard":
    case "riichi":
      return (
        who +
        (e.kind === "riichi" ? " 立直 · " : " ") +
        (e.tsumogiri ? "摸切 " : "打出 ") +
        tileText(e.tile)
      );
    case "deposit":
      return who + " 交付立直棒";
    case "ankan":
    case "kakan":
      return (
        who +
        (e.kind === "ankan" ? " 暗杠 " : " 宣告加杠 ") +
        tileName(e.tileType)
      );
    case "addedKan":
      return who + " 加杠成立";
    case "meld":
      return (
        who +
        (e.meld.kan ? " 明杠 " : e.meld.kind === "seq" ? " 吃 " : " 碰 ") +
        tileText(e.meld.tiles[0])
      );
    case "indicator":
      return "宝牌指示 " + tileText(e.tile);
    case "draw":
      return who + (e.rinshan ? " 岭上摸牌" : " 摸牌");
    case "ron":
      return (
        who + (e.chankan ? " 抢杠" : " 荣和") + " · " + seat(e.from) + " 放铳"
      );
    case "tsumo":
      return who + " 自摸";
    case "abort":
      return "途中流局";
    case "exhaustive":
      return e.reason || "荒牌流局";
    case "bid":
      return (
        who +
        " " +
        (e.rob
          ? e.bid
            ? "抢地主"
            : "不抢"
          : e.bid
            ? e.mode === "rob"
              ? "叫地主"
              : "叫 " + e.bid + " 分"
            : "不叫")
      );
    case "redeal":
      return "无人叫牌，重新发牌";
    case "bottom":
      return who + " 成为地主 · 底牌 " + ranks(e.cards);
    case "play":
      return who + " " + ddNames[e.combo.type] + " · " + ranks(e.cards);
    case "pass":
      return who + " Pass";
    case "sweep":
      return "两家 Pass，重新领出";
    case "multiplier":
      return "当前倍数 × " + e.value;
    case "spring":
      return e.spring;
    case "settle":
      return game === "dd"
        ? seat(e.result.winner) + " 出完 · 结算"
        : "本局结算";
  }
}
const describe = (facts, game, roster) =>
  facts
    .filter((e) => e.visibility === "public")
    .map((e) => action(e, game, roster))
    .filter(Boolean)
    .map(plain);

function faces(game, list) {
  if (!list?.length) return "";
  return game === "mah"
    ? '<div class="reveal">' + tiles(list) + "</div>"
    : '<div class="mini">' + cards(list) + "</div>";
}
function reviewBoard(v) {
  if (v.game === "mah")
    return (
      "余 " +
      v.left +
      " 张　" +
      v.honba +
      " 本场　供托 " +
      v.sticks +
      "<br>宝牌指示 " +
      tiles(v.indicators) +
      (v.ura?.length ? "　里宝 " + tiles(v.ura) : "")
    );
  if (v.game === "poker")
    return (
      "盲注 " +
      v.blinds.small +
      " / " +
      v.blinds.big +
      "　底池 " +
      sum(v.players.map((p) => p.total)) +
      faces(v.game, v.board)
    );
  return (
    (v.landlord < 0
      ? "最高叫分 " + v.bidTop
      : "底分 " + v.bidTop + " × " + v.mult + "　底牌 " + cards(v.bottom)) +
    (v.current ? faces(v.game, v.current.cards) : "")
  );
}
function reviewSeat(v, i) {
  const p = v.players[i];
  let line,
    extra = "";
  if (v.game === "mah") {
    line =
      tileName(27 + ((i - v.dealer + 4) % 4)) +
      "　" +
      v.scores[i] +
      " 点" +
      (p.riichi ? " · 立直" : "") +
      (v.done ? "　" + score(v.result.net[i]) : "");
    const melds = p.melds
      .map(
        (m) =>
          '<span class="meld">' +
          m.tiles
            .map((t, j) =>
              !m.open && (j === 0 || j === 3)
                ? '<span class="tile hidden-tile"></span>'
                : tile(t),
            )
            .join("") +
          "</span>",
      )
      .join("");
    const win = v.result?.winners?.find((w) => w.i === i);
    extra =
      (melds ? '<div class="reveal">' + melds + "</div>" : "") +
      (p.river.length
        ? '<div class="reveal"><small>牌河</small>' + tiles(p.river) + "</div>"
        : "") +
      (win
        ? "<small>" +
          plain(win.score.yaku.map((y) => y.name).join(" · ")) +
          (v.result.from === null ? "　自摸" : "　荣和 ") +
          tile(v.result.t) +
          "</small>"
        : "");
  } else if (v.game === "poker") {
    line =
      p.stack +
      " 筹码 · 投入 " +
      p.total +
      (v.done ? "　" + score(v.result.gains[i] - p.total) : "");
    if (v.places?.[i]) line += " · 第 " + v.places[i] + " 名";
    if (p.count)
      line += p.fold
        ? " · 弃牌"
        : p.rank?.length
          ? " · " + pokerNames[p.rank[0]]
          : "";
  } else
    line =
      (v.landlord < 0 ? "叫牌中" : v.landlord === i ? "地主" : "农民") +
      " · " +
      v.score[i] +
      " 分";
  // Only the seat projection can reveal a hand. Never derive it from old draws.
  const hand = v.seat === i ? v.hand : p.shown;
  return (
    '<section class="review-seat" data-seat="' +
    i +
    '"><b>' +
    seat(i) +
    "</b>　" +
    plain(line) +
    " <small>余 " +
    p.count +
    " 张</small>" +
    faces(v.game, hand) +
    extra +
    "</section>"
  );
}
function replayPage(replay, index, self, offset) {
  const end = replay.length - 1,
    { view: v, events, handId } = replay.at(index);
  const eventsText = describe(events, v.game).join(" · ") || "等待响应";
  return {
    page: "replay",
    title: labels[v.game] + " · 第 " + handId + " 手",
    body:
      '<div class="review-head">' +
      segment(
        "perspective",
        { self: "本人视角", public: "公开视角" },
        self ? "self" : "public",
      ) +
      btn("records", "历史战绩", offset) +
      "</div>" +
      '<div class="review-nav">' +
      btn("frame", "上一步", index - 1, "", !index) +
      '<input type="range" aria-label="回放进度" min="0" max="' +
      end +
      '" value="' +
      index +
      '">' +
      btn("frame", "下一步", index + 1, "", index === end) +
      "</div>" +
      '<div class="review-event"><b>' +
      (index + 1) +
      " / " +
      (end + 1) +
      "</b>　" +
      eventsText +
      "</div>" +
      '<div class="review-board">' +
      reviewBoard(v) +
      '</div><div class="review-grid">' +
      v.players.map((_, i) => reviewSeat(v, i)).join("") +
      "</div>",
  };
}

function statisticsPage(groups) {
  const rows = groups
    .map((g) => {
      const match = g.unit === "match",
        details = match
          ? "平均名次 " + (sum(g.places) / g.count).toFixed(2)
          : "净分 " +
            score(g.net) +
            (g.game === "mah"
              ? " · 放铳 " + g.dealtIn
              : g.game === "poker"
                ? " · 主动入池 " + g.vpip
                : "");
      return (
        '<div class="entry stat-line" data-game="' +
        plain(g.game) +
        '" data-unit="' +
        plain(g.unit) +
        '" data-mode="' +
        plain(g.mode) +
        '" data-count="' +
        g.count +
        '">' +
        '<b class="record-title">' +
        plain(label(g)) +
        "</b><br>" +
        labels[g.unit] +
        " · " +
        g.count +
        (match ? " 场" : " 局") +
        " · " +
        g.wins +
        " 胜（" +
        (100 * g.winRate).toFixed(1) +
        "%） · " +
        details +
        "<br><small>规则版本 " +
        g.rulesVersion +
        "</small></div>"
      );
    })
    .join("");
  return {
    page: "stats",
    title: "分类统计",
    body:
      '<div class="record-nav">按模式与打法' +
      btn("records", "历史战绩") +
      "</div>" +
      (rows || "<p>暂无战绩</p>") +
      (rows
        ? "<details><summary>胜率如何计算？</summary><p>整场按第一名计胜。日麻单局按和牌，德州按净赢，斗地主按所属方胜负。观战和无人叫牌的重发不计入统计。</p></details>"
        : ""),
  };
}
function recordsPage({ keys, rows }, offset) {
  const results = new Map(rows.map((r) => [r.key, r])),
    matches = new Map();
  for (const row of rows) {
    const prev = matches.get(row.matchId);
    if (!prev || (prev.savedAt ?? 0) < (row.savedAt ?? 0))
      matches.set(row.matchId, row);
  }
  const hands = keys
    .map((key) => {
      if (!/^[\w-]{1,80}\/\d+$/.test(key)) throw Error("无效牌谱编号");
      const [matchId, n] = key.split("/");
      return { key, matchId, n: Number(n), match: matches.get(matchId) };
    })
    .sort(
      (a, b) =>
        (b.match?.savedAt ?? 0) - (a.match?.savedAt ?? 0) ||
        a.matchId.localeCompare(b.matchId) ||
        b.n - a.n,
    );
  const limit = 20;
  const list = hands
    .slice(offset, offset + limit)
    .map(({ key, matchId, n, match }) => {
      const r = results.get(key),
        final = results.get(matchId + "/match");
      const rank =
        final?.handId === n ? " · 最终第 " + final.place + " 名" : "";
      const date = r?.savedAt
        ? new Date(r.savedAt).toLocaleString("zh-CN", { hour12: false }) + " · "
        : "";
      return (
        '<div class="line"><div><b class="record-title">' +
        plain(r ? label(r) : match ? label(match) : "观战") +
        "</b><br>第 " +
        n +
        " 手 · " +
        plain(r ? "净分 " + score(r.net) : "观战") +
        plain(rank) +
        "<br><small>" +
        date +
        "场号 " +
        matchId.slice(0, 6) +
        "</small></div>" +
        btn("history", "复盘", key) +
        "</div>"
      );
    })
    .join("");
  const paging =
    hands.length > limit
      ? '<div class="actions">' +
        btn("records", "上一页", offset - limit, "", !offset) +
        btn(
          "records",
          "下一页",
          offset + limit,
          "",
          offset + limit >= hands.length,
        ) +
        "</div>"
      : "";
  return {
    page: "records",
    title: "历史战绩",
    body:
      '<div class="record-nav">共 ' +
      hands.length +
      " 手" +
      btn("stats", "分类统计") +
      "</div>" +
      (list || "<p>暂无已结算的牌局</p>") +
      paging,
  };
}
function history(db) {
  let replay,
    key,
    index,
    self,
    request = 0,
    offset = 0;
  async function open(cmd, arg, currentReplay) {
    const ticket = ++request;
    if (cmd === "records" || cmd === "stats") {
      if (!db)
        return {
          page: cmd,
          title: "历史战绩",
          body: "<p>本机存储不可用。当前对局仍可在牌局记录中复盘。</p>",
        };
      if (cmd === "stats") return statisticsPage(await db.stats());
      offset = Math.max(0, Number(arg) || 0);
      return recordsPage(await db.catalog(), offset);
    }
    if (cmd === "history" || cmd === "perspective") {
      const nextKey = cmd === "history" ? arg : key;
      const personal = cmd === "history" || arg === "self";
      const next =
        nextKey && nextKey !== "0"
          ? await db.replay(nextKey, personal)
          : currentReplay(personal);
      if (ticket !== request) return;
      if (cmd === "history") index = next.length - 1;
      replay = next;
      key = nextKey;
      self = personal;
    } else if (cmd === "frame") {
      index = Math.max(0, Math.min(replay.length - 1, Number(arg)));
    }
    return replayPage(replay, index, self, offset);
  }
  return { describe, open };
}
module.exports = { history };
