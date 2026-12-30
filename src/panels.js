"use strict";
const G = require("./engine");
const { assistInfo } = require("./tooltip");
const {
  modes,
  levels,
  styles,
  state,
  btn,
  segment,
  score,
  tiles,
  cards,
  melds,
} = require("./view");
const rules = {
  poker: [
    [
      "开局",
      "2 至 6 人无限注，每人 1000 筹码起。初始小盲 5、大盲 10。单挑时庄家下小盲，翻牌前先行动。",
    ],
    [
      "下注",
      "加注至的数字是本轮总投入。最小加注增量为上一笔完整加注的增量，未加注时按大盲计算。筹码不够可以全下，短全下未必重新开放加注权。",
    ],
    [
      "比牌",
      "翻牌、转牌、河牌依次公开 3、1、1 张牌。两张底牌和五张公共牌中取最佳五张，可只用公共牌。其余人都弃牌时直接获池。",
    ],
    [
      "分池",
      "全下后按投入分池，每人只能争夺自己投入的部分和对应跟注。无人跟进的多余部分退还。平局均分，零头从庄位左侧起分。",
    ],
    ["休闲桌", "下局为失去全部筹码的座位补至 1000。仅剩一人有筹码时全桌重置。"],
    [
      "淘汰锦标赛",
      "每 8 手升盲，零筹码者淘汰，单机出局后可逐手观战。同手出局按手前筹码排名，相同则并列。最后保有筹码者夺冠。",
    ],
  ],
  dd: [
    [
      "叫分",
      "三人轮流叫 1 至 3 分或不叫。叫分必须比前家高，叫到 3 分即定地主，全不叫则重发。",
    ],
    [
      "抢地主",
      "有人叫地主后，尚未表态者可抢，每抢一次翻倍。发生争抢时首叫者最后可反抢一次。",
    ],
    [
      "出牌",
      "地主拿三张底牌并先出。点选手牌，再点可取消。跟牌须同型、同长度且更大，或用炸弹、王炸压制。两家连续选择 Pass 后，最后出牌者可重新领出。",
    ],
    [
      "牌型",
      "顺子至少五张，连对至少三对，飞机至少两组，连续部分均不含 2 和王。飞机带单可重复点数但不能带主体，带对须不同点数。四带二单可带一对。",
    ],
    [
      "胜负",
      "先出完的一方获胜。炸弹、王炸、春天或反春天各翻倍。每位农民的得失是底分乘以倍数，地主是每位农民的两倍。",
    ],
  ],
  mah: [
    [
      "开局",
      "四人东风战或半庄战，每人 25000 点，含三张赤五。点选一张手牌后打出。被鸣走的牌移至副露区。",
    ],
    [
      "和牌",
      "需要至少一个役，宝牌不能单独成役。允许副露后做断幺九。舍牌振听、同巡振听和立直振听均不能荣和。多家荣和时，供托归从出牌者起按顺序最近的赢家。",
    ],
    [
      "立直",
      "门前清、舍后听牌、至少 1000 点且余牌不少于四张时，选蓝点牌即可宣告立直。立直成立后交 1000 点，舍牌横放。之后通常只能摸切，允许听牌不变的暗杠。",
    ],
    [
      "流局",
      "牌山摸完无人和牌时为荒牌流局。九种九牌、四风连打、四杠散了、四家立直可途中流局。支持流局满贯。",
    ],
    [
      "连庄与终局",
      "庄家和牌或荒牌流局听牌时连庄，流局增本场。每本场加 300 点。末局轮庄或负分结束，余棒归首位，同分按开局座次。",
    ],
    [
      "本桌规则",
      "支持抢加杠、包牌，单倍役满可复合。不采用抢暗杠、延长战或地方役。",
    ],
  ],
};
function rulePage(game, practice) {
  return (
    (practice ? "" : btn("learn", "新手教程", game, "primary")) +
    '<dl class="rules">' +
    rules[game]
      .map(([term, text]) => `<dt>${term}</dt><dd>${text}</dd>`)
      .join("") +
    "</dl>"
  );
}
function result(g) {
  const id = g.game,
    mah = id === "mah",
    poker = id === "poker";
  let html = `<h3>${poker ? "底池 " + g.pot() + " · 本局净得分" : g.message}</h3>`;
  if (poker)
    html +=
      "<p>" +
      g.pots
        .map(
          (p, i) =>
            (p.refund ? "退还" : i ? "边池 " + i : "主池") +
            " " +
            p.amount +
            " → " +
            p.winners.map((j) => g.players[j].name).join("、"),
        )
        .join(" / ") +
      "</p>";
  if (mah && g.result.winners) {
    if (g.result.winners.some((w) => g.players[w.i].riichi))
      html += "<p>里宝牌指示 " + tiles(g.ura ?? []) + "</p>";
    for (const { i, score: s } of g.result.winners) {
      const p = g.players[i];
      const hand = [...p.hand].sort((a, b) => a.t - b.t);
      html += `<p>${p.name} · ${s.yaku.map((y) => (s.yakuman ? y.name : y.name + " " + y.han + "番")).join(" / ")}</p><div class="reveal">${tiles(hand)}${g.result.from !== null ? tiles([g.result.t]) : ""} ${melds(p)}</div>`;
    }
  } else if (mah && g.result.tenpai?.length)
    html +=
      "<p>听牌 · " +
      g.result.tenpai.map((i) => g.players[i].name).join("、") +
      "</p>";
  if (g.champion != null)
    html += "<h3>锦标赛冠军 · " + g.players[g.champion].name + "</h3>";
  else if (g.places)
    html +=
      "<p>第 " +
      g.round +
      " 手 · 第 " +
      g.blinds.level +
      " 级 · 盲注 " +
      g.blinds.small +
      " / " +
      g.blinds.big +
      " · " +
      (g.places[0]
        ? g.online
          ? "本次参赛已结束"
          : "你已出局，可继续观战"
        : "尚余 " + g.places.filter((x) => !x).length + " 人") +
      "</p>";
  else if (g.ended) html += "<p>本场结束 · 最终顺位</p>";
  const order = G.range(g.players.length);
  if (g.places) order.sort((a, b) => (g.places[a] ?? 0) - (g.places[b] ?? 0));
  else if (g.ended) order.sort((a, b) => g.scores[b] - g.scores[a]);
  for (const i of order) {
    const p = g.players[i];
    const delta = mah
      ? g.result.net[i]
      : poker
        ? g.gains[i] - p.total
        : (g.landlord === i ? 2 : -1) *
          g.mult *
          g.bidTop *
          (g.last === g.landlord ? 1 : -1);
    const balance = mah ? g.scores[i] : poker ? p.stack : g.score[i];
    const reveal = poker && g.live().length > 1 && !p.fold;
    const status = reveal
      ? G.pokerNames[g.results[i]?.[0] ?? 0]
      : poker
        ? !p.count
          ? g.online
            ? "已淘汰"
            : "观战"
          : p.fold
            ? "弃牌"
            : "获池"
        : mah
          ? G.tileName(g.seat(i))
          : i === g.landlord
            ? "地主"
            : "农民";
    html += `<div class="line"><b>${g.places?.[i] ? "第 " + g.places[i] + " 名 · " : ""}${p.name}</b><span class="outcome">${reveal ? '<span class="mini">' + cards(p.cards) + "</span>" : ""}${status}</span><strong class="${delta < 0 ? "loss" : ""}">${score(delta)}</strong><span>共 ${balance}</span></div>`;
  }
  if (g.online)
    return (
      html +
      '<div class="actions">' +
      (g.complete
        ? btn("home", "返回大厅", "", "primary")
        : btn("close", "返回牌桌")) +
      "</div>"
    );
  if (g.practice)
    return (
      html +
      '<div class="actions">' +
      btn("finishPractice", "返回课程", "", "primary") +
      "</div>"
    );
  return (
    html +
    `<div class="actions">${btn("home", "大厅")}${btn("history", "复盘", 0)}${btn("next", g.ended ? "新一场" : g.places?.[0] ? "继续观战" : "下一局", "", "primary")}</div>`
  );
}

const formats = { cash: "休闲桌", tournament: "淘汰锦标赛" };
function content(
  which,
  { g, pending, format, resumable, lesson, tip, warning, legacy, log, detail },
) {
  let title, body;
  switch (which) {
    case "rivers":
      if (state.active !== "mah") return;
      title = "牌河与副露";
      body =
        '<div class="overview"><div>宝牌指示 ' +
        tiles(g.indicators()) +
        "</div>" +
        g.players
          .map(
            (p, i) =>
              "<section><b>" +
              G.tileName(g.seat(i)) +
              "　" +
              p.name +
              "　" +
              g.scores[i] +
              "</b> " +
              melds(p) +
              '<div class="reveal">' +
              tiles(p.river) +
              "</div></section>",
          )
          .join("") +
        "</div>";
      break;
    case "raisePanel": {
      const l = g.legal(0);
      if (!l?.canRaise) return;
      title = g.high ? "加注至" : "下注";
      body = `<p>本轮总投入 ${l.min} – ${l.max}</p><input aria-label="投入积分" type="number" min="${l.min}" max="${l.max}" step="1" value="${l.min}"><input aria-label="调整投入" type="range" min="${l.min}" max="${l.max}" value="${l.min}"><div class="actions">${btn("max", "全下")}${btn("confirm", "确认", "", "primary")}</div>`;
      break;
    }

    case "settings": {
      title = "设置";
      const slider = (channel, name) =>
        '<label class="volume">' +
        name +
        '<input type="range" min="0" max="100" data-volume="' +
        channel +
        '" value="' +
        Math.round(state[channel] * 100) +
        '"><output>' +
        Math.round(state[channel] * 100) +
        "%</output></label>";
      const row = (name, controls) =>
        `<div class="line"><span>${name}</span>${controls}</div>`;
      const toggle = (cmd, enabled, off = "关闭") =>
        `<button type="button" data-cmd="${cmd}" aria-pressed="${enabled}" class="toggle">${enabled ? "开启" : off}</button>`;
      body =
        (g && !g.online && !g.practice
          ? row(
              [modes[g.game].name, levels[g.difficulty], styles[g.style]].join(
                " · ",
              ),
              btn("reset", "换桌或重开"),
            )
          : "") +
        row(
          "牌桌动画",
          segment(
            "motion",
            { normal: "正常", fast: "快速", off: "关闭" },
            state.motion,
          ),
        ) +
        (g?.online
          ? ""
          : row(
              "对手出牌速度",
              segment(
                "speed",
                { 120: "快", 480: "标准", 920: "慢" },
                state.speed,
              ),
            )) +
        row(
          "外观",
          segment(
            "theme",
            { auto: "系统", light: "浅色", dark: "深色" },
            state.theme,
          ),
        ) +
        row("向听与振听辅助" + assistInfo(), toggle("assist", state.assist)) +
        row("游戏声音", toggle("sound", state.sound, "静音")) +
        slider("effects", "音效") +
        slider("voice", "AI 合成语音") +
        slider("music", "音乐") +
        (warning
          ? '<p role="alert">' + warning + "</p>"
          : g?.practice
            ? "<p>引导对局与正式存档、战绩分开保存。</p>"
            : "<p>自动存档仅限本机当前浏览器，清除网站数据会移除存档。</p>") +
        (legacy && !g?.practice
          ? "<p>" + legacy + "</p>" + btn("migrate", "导入旧版设置")
          : "") +
        "<details><summary>关于 Round 闲局</summary><p>单机对局、好友房和公共匹配。积分与筹码无货币价值，不能兑换。</p><p>日麻语音为日语，德州和斗地主为普通话，均由 AI 合成。请保留合成标识，未经本人明确同意和必要授权不得仿制其声音。</p><p>日麻计分 · @kobalab/majiang-core 1.4.1<br>© 2021 Satoshi Kobayashi · MIT</p></details>";
      break;
    }
    case "setup": {
      title = modes[pending].name;
      const choices = {
        mah: { 4: "东风战", 8: "半庄战" },
        poker: { 2: "两人", 3: "三人", 4: "四人", 5: "五人", 6: "六人" },
        dd: { 0: "经典叫分", 1: "抢地主" },
      }[pending];
      body =
        (pending === "poker" ? segment("format", formats, format) : "") +
        (resumable
          ? '<div class="line">' +
            resumable +
            btn("continue", "继续对局") +
            "</div>"
          : "") +
        '<div class="setup-options"><div><p>对手难度</p>' +
        segment("level", levels, state.level) +
        "</div><div><p>打法</p>" +
        segment("style", styles, state.style) +
        "</div></div>" +
        (pending === "poker" && format === "tournament"
          ? "<p>每 8 手升盲 · 淘汰后可观战</p>"
          : "") +
        (resumable ? "<p>新设置仅对新开局生效。</p>" : "") +
        '<div class="actions">' +
        Object.entries(choices)
          .map(([k, label]) =>
            btn(
              "start",
              label,
              k,
              k === { mah: "4", poker: "6", dd: "0" }[pending] ? "primary" : "",
            ),
          )
          .join("") +
        "</div>" +
        '<div class="guide">' +
        btn("learn", "新手教程", pending) +
        btn("guide", "查看规则", pending) +
        "</div>";
      break;
    }
    case "replace":
      title = "重新开局？";
      body =
        "<p>开始后会替换此模式的当前进度。已经结算的战绩与牌谱将保留。</p><div class=actions>" +
        btn("reset", "返回") +
        btn("replaceYes", "确认开局", "", "primary") +
        "</div>";
      break;
    case "broken":
      title = "无法安全恢复";
      body =
        "<p>存档版本不兼容或内容损坏，原数据已保留。可以备份两份原始记录并腾出这个存档位。</p><div class=actions>" +
        btn("close", "返回") +
        btn("backup", "保留备份并腾出位置") +
        "</div>";
      break;
    case "help":
      title = "教程与规则";
      body =
        Object.keys(modes)
          .map(
            (id) =>
              '<div class="line"><b>' +
              modes[id].name +
              "</b>" +
              btn("learn", "新手教程", id) +
              btn("tutorial", "复习题", id) +
              btn("guide", "规则", id) +
              "</div>",
          )
          .join("") +
        "<p>返回大厅自动暂停，选择原牌桌继续。在牌桌设置中可换桌或重开。</p>";
      break;
    case "tutorial": {
      const v = lesson.view();
      title = v.done
        ? "复习教程完成"
        : "复习题 · " + (v.index + 1) + " / " + v.total;
      body =
        (v.done
          ? "<p>复习题不计入战绩或存档。</p>"
          : "<h3>" +
            v.title +
            "</h3><p>" +
            v.scene +
            '</p><div class="actions">' +
            v.options.map((s, i) => btn("answer", s, i)).join("") +
            '</div><p role="status">' +
            (tip || v.feedback || "") +
            "</p>") +
        '<div class="actions">' +
        (!v.done
          ? btn("tip", "提示") +
            btn("skip", v.feedback ? "下一题" : "跳过", "", "primary")
          : "") +
        btn("repeat", "重学") +
        btn("exit", "退出") +
        "</div>";
      break;
    }
    case "result":
      title = "本局结算";
      body = result(g);
      break;
    case "rules":
      title = modes[pending].name + "规则";
      body = rulePage(pending, g?.practice || g?.online);
      break;
    case "log":
      title = "牌局记录";
      body =
        (g?.practice || g?.online
          ? ""
          : '<div class="actions">' +
            btn("history", "回放本局", 0) +
            btn("records", "战绩与复盘") +
            "</div>") +
        "<p>最近操作</p>" +
        log.map((t) => '<div class="entry">' + t + "</div>").join("");
      break;
    case "notice":
      title = "提示";
      body = "<p>" + detail + "</p>";
      break;
    default:
      throw Error("未知页面");
  }
  return { title, body, page: which };
}
module.exports = { content };
