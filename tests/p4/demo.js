const { table } = require("../../src/p4/table");
const { openStore, slotFor } = require("../../src/p4/store");
const { tutorial } = require("../../src/p4/tutorial");
const { runner } = require("../../src/p4/runner");
const { tileName, rankName } = require("../../src/engine");
const $ = (id) => document.getElementById(id),
  area = $("area");
const url = URL.createObjectURL(
  new Blob([WORKER], { type: "text/javascript" }),
);
const task = runner(() => new Worker(url));
let db,
  t,
  generation = 0,
  selected = [],
  prefs,
  writing = false;
const note = (s) => ($("notice").textContent = s);
function cancel() {
  generation++;
  task.cancel();
  t?.cancel();
}
window.addEventListener("pagehide", () => {
  cancel();
  db?.close();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) cancel();
});
function add(tag, text, props = {}) {
  const el = document.createElement(tag);
  el.textContent = text;
  Object.assign(el, props);
  area.append(el);
  return el;
}
const line = (s) => add("p", s);
const button = (s, fn, c = "") =>
  add("button", s, { onclick: guard(fn), className: c });
function guard(fn) {
  return async () => {
    try {
      if (!writing) await fn();
    } catch (e) {
      note(e.message);
    }
  };
}
function modeChanged() {
  $("seats").hidden = !$("mode").value.startsWith("poker/");
}
$("mode").onchange = modeChanged;
modeChanged();
const config = () => {
  const [game, mode] = $("mode").value.split("/");
  return {
    game,
    mode,
    n: game === "poker" ? +$("seats").value : undefined,
    difficulty: $("difficulty").value,
    style: $("style").value,
  };
};
const face = (c) =>
  c.t != null
    ? (c.red ? "赤" : "") + tileName(c.t)
    : (c.s === 4 ? "" : "♠♥♦♣"[c.s]) + rankName(c.r);
const faces = (cs) => cs.map(face).join(" ");
function board(v) {
  const { game, players } = v;
  add(
    "h2",
    { mah: "日麻", dd: "斗地主", poker: "德州" }[game] +
      " · " +
      (game === "mah"
        ? (v.wind === 27 ? "东" : "南") +
          ((v.round % 4) + 1) +
          " 局 · " +
          v.honba +
          " 本场"
        : "第 " + v.round + " 手") +
      "　" +
      (v.done ? "已结算" : "轮到 " + (v.turn + 1) + " 席"),
  );
  if (game === "mah")
    line(
      "宝牌指示 " +
        faces(v.indicators) +
        "　余 " +
        v.left +
        " 张　供托 " +
        v.sticks,
    );
  if (game === "poker") {
    const b = v.blinds;
    line(
      "按钮 " +
        (v.dealer + 1) +
        " 席　" +
        (b.level ? "第 " + b.level + " 级　" : "") +
        "小盲 " +
        (b.sb + 1) +
        " 席 " +
        (b.paidSmall ?? b.small) +
        "　大盲 " +
        (b.bb + 1) +
        " 席 " +
        (b.paidBig ?? b.big),
    );
    line(
      "公共牌 " +
        (faces(v.board) || "尚未翻牌") +
        "　总池 " +
        players.reduce((n, p) => n + p.total, 0),
    );
  }
  if (game === "dd")
    line(
      (v.landlord < 0
        ? "叫牌中，当前 " + v.bidTop + " 分"
        : "地主 " + (v.landlord + 1) + " 席　底牌 " + faces(v.bottom)) +
        "　倍数 " +
        v.mult +
        "　" +
        (v.current
          ? "上手 " + (v.last + 1) + " 席 " + faces(v.current.cards)
          : ""),
    );
  players.forEach((p, i) =>
    line(
      i +
        1 +
        " 席　" +
        (game === "mah"
          ? v.scores[i] +
            " 点 " +
            (p.riichi ? "立直 " : "") +
            p.melds.map((m) => "[" + faces(m.tiles) + "]").join("") +
            "　河 " +
            faces(p.river)
          : game === "dd"
            ? p.count + " 张　积分 " + v.score[i]
            : p.stack +
              " 筹码　街投入 " +
              p.bet +
              (p.fold ? " 已弃或离桌" : "") +
              (p.shown ? " " + faces(p.shown) : "") +
              (v.places?.[i] ? " 第 " + v.places[i] + " 名" : "")),
    ),
  );
  if (v.done) {
    if (game === "poker") {
      for (const pot of v.result.pots)
        line(
          (pot.refund ? "退还 " : "派彩 ") +
            pot.amount +
            " → " +
            pot.winners.map((i) => i + 1).join("、") +
            " 席",
        );
      if (v.champion != null) line("冠军 " + (v.champion + 1) + " 席");
    } else if (game === "mah")
      line(
        (v.result.winners
          ?.map(
            (w) =>
              w.i + 1 + " 席 " + w.score.yaku.map((y) => y.name).join("、"),
          )
          .join(" / ") ??
          v.result.reason ??
          "流局") +
          "　净变化 " +
          v.result.net.join(" / "),
      );
    else
      line(
        (v.result.winner === v.landlord ? "地主" : "农民") +
          "胜　" +
          v.result.spring,
      );
  }
}
async function persist(replace = false) {
  if (!db) return;
  writing = true;
  try {
    const r = await db.save(t, { replace });
    $("status").textContent = "已保存 · 第 " + r.revision + " 步";
  } catch (e) {
    $("status").textContent = "未保存 · 仅内存";
    note(e.message);
  } finally {
    writing = false;
  }
}
async function act(type, arg) {
  cancel();
  t.submit(t.command({ type, arg }));
  selected = [];
  note("");
  await persist();
  paint();
}
function paint() {
  area.replaceChildren();
  if (!t) return;
  const v = t.view(),
    l = v.legal;
  const { mode, difficulty, style } = t.config;
  line(
    [
      {
        east: "东风",
        south: "半庄",
        cash: "休闲",
        tournament: "锦标赛",
        bid: "叫分",
        rob: "叫抢",
      }[mode],
      { easy: "简单", normal: "普通", hard: "困难" }[difficulty],
      { safe: "稳健", balanced: "均衡", attack: "激进" }[style],
    ].join(" · "),
  );
  board(v);
  line("我的手牌");
  for (const c of v.hand) {
    const el = button(
      face(c) + (c.id === v.drawn ? " · 摸" : ""),
      () => {
        if (v.game === "mah") selected = [c.id];
        else
          selected = selected.includes(c.id)
            ? selected.filter((i) => i !== c.id)
            : [...selected, c.id];
        paint();
      },
      "card",
    );
    el.disabled = !l || v.game === "poker";
    el.setAttribute("aria-pressed", selected.includes(c.id));
  }
  line("");
  if (v.done) {
    if (!t.finished) button("下一手", () => act("next"), "primary");
    button("回放本手", () => showReplay(t.replay(true)));
    return;
  }
  if (!l) {
    button("算法对手走一步", () => advance(false));
    button("推进到本人行动或结算", () => advance(true), "primary");
    return;
  }
  if (v.game === "mah") {
    if (l.type) {
      if (l.type === "ron") button("荣和", () => act("respond", "ron"));
      l.options.forEach((c, i) =>
        button(
          { chi: "吃", pon: "碰", kan: "杠" }[c.kind] +
            c.types.map(tileName).join(" "),
          () => act("respond", i),
        ),
      );
      button("过", () => act("respond", "pass"));
    } else {
      button("舍牌", () => act("discard", selected[0]), "primary");
      if (l.riichi.length) button("立直", () => act("riichi", selected[0]));
      if (l.tsumo) button("自摸", () => act("tsumo"));
      if (l.abort) button("九种九牌", () => act("abort"));
      for (const k of l.kan)
        button("暗杠" + tileName(k), () => act("ankan", k));
      for (const k of l.kakan)
        button("加杠" + tileName(k), () => act("kakan", k));
    }
  } else if (v.game === "poker") {
    button(l.check ? "过牌" : "跟注 " + l.call, () => act("call"), "primary");
    if (l.fold) button("弃牌", () => act("fold"));
    if (l.canRaise) {
      const input = add("input", "", {
        type: "number",
        min: l.min,
        max: l.max,
        value: l.min,
      });
      button("加注至", () => act("raise", +input.value));
      button("全下", () => act("raise", l.max));
    }
  } else if (l.bids)
    l.bids.forEach((n) =>
      button(
        n
          ? v.rob
            ? v.bidder < 0
              ? "叫地主"
              : "抢地主"
            : "叫 " + n + " 分"
          : "不叫 / 不抢",
        () => act("bid", n),
      ),
    );
  else {
    button("出牌", () => act("play", selected), "primary");
    if (l.pass) button("Pass", () => act("pass"));
  }
  button("提示", async () => {
    const d = await t.decide(task.request);
    if (!d) return;
    const { type, arg } = d.action;
    selected =
      type === "play" ? arg : ["discard", "riichi"].includes(type) ? [arg] : [];
    paint();
    const label = {
      pass: "Pass",
      raise: "加注至 " + arg,
      fold: "弃牌",
      call: l.check ? "过牌" : "跟注",
      bid: arg ? "叫 / 抢 " + arg : "不叫 / 不抢",
      play: "出选中牌",
      discard: "舍选中牌",
      riichi: "立直",
      ankan: "暗杠",
      kakan: "加杠",
      respond:
        arg === "pass"
          ? "过"
          : arg === "ron"
            ? "荣和"
            : "第 " + (arg + 1) + " 个鸣牌选项",
      tsumo: "自摸",
      abort: "九种九牌",
    };
    note(label[type] + " · " + d.reason);
  });
}
async function advance(many) {
  cancel();
  const token = generation;
  note("");
  do {
    if (!(await t.decide(task.request))) return;
    await persist();
    if (token !== generation) return;
    paint();
  } while (many && !t.view().done && t.view().turn !== 0);
}
function showReplay(r) {
  cancel();
  function draw(i) {
    area.replaceChildren();
    button("返回当前桌", paint);
    line("回放 " + (i + 1) + " / " + r.length);
    const f = r.at(i);
    board(f.view);
    if (f.view.hand) line("我的手牌 " + faces(f.view.hand));
    button("上一步", () => draw(Math.max(0, i - 1)));
    add("input", "", {
      type: "range",
      min: 0,
      max: r.length - 1,
      value: i,
      onchange: (e) => draw(+e.target.value),
    });
    button("下一步", () => draw(Math.min(r.length - 1, i + 1)));
  }
  draw(0);
}
function lesson() {
  cancel();
  note("");
  const lesson = tutorial(config().game);
  function draw() {
    area.replaceChildren();
    const v = lesson.view();
    if (v.done) add("h2", "本课完成");
    else {
      add("h2", v.index + 1 + " / " + v.total + "　" + v.title);
      line(v.scene);
      const feedback = line(v.feedback);
      v.options.forEach((x, i) =>
        button(x, () => {
          lesson.answer(i);
          draw();
        }),
      );
      button("看提示", () => (feedback.textContent = lesson.hint()));
      button(
        "下一题 / 跳过",
        () => {
          lesson.skip();
          draw();
        },
        "primary",
      );
    }
    line("");
    button("重新练习", () => {
      lesson.repeat();
      draw();
    });
    button("退出教程", () => {
      lesson.exit();
      paint();
    });
  }
  draw();
}
$("learn").onclick = lesson;
$("pause").onclick = () => {
  cancel();
  note("已停止计算");
};
$("start").onclick = guard(async () => {
  cancel();
  note("");
  const c = config();
  if (
    db &&
    (await db.load(slotFor(c))) &&
    !confirm("替换这个模式的活动对局？已结算记录会保留。")
  )
    return;
  t = table(c);
  selected = [];
  await persist(true);
  paint();
});
$("load").onclick = guard(async () => {
  cancel();
  const saved = await db?.load(slotFor(config()));
  if (!saved) return note("没有可恢复存档");
  t = saved.table;
  selected = [];
  paint();
  note(
    saved.recovered
      ? "当前档校验失败，已恢复备用档"
      : "已恢复第 " + saved.revision + " 步",
  );
});
$("stats").onclick = guard(async () => {
  cancel();
  area.replaceChildren();
  note("");
  button("返回当前桌", paint);
  if (!db) return note("持久存储不可用");
  const groups = await db.stats();
  if (!groups.length) line("暂无战绩");
  const labels = {
    east: "东风",
    south: "半庄",
    cash: "休闲",
    tournament: "锦标赛",
    bid: "叫分",
    rob: "叫抢",
    match: "整场",
    hand: "单局",
    easy: "简单",
    normal: "普通",
    hard: "困难",
    safe: "稳健",
    balanced: "均衡",
    attack: "激进",
  };
  for (const g of groups)
    line(
      [g.mode, g.unit, g.difficulty, g.style]
        .map((x) => labels[x])
        .join(" · ") +
        " " +
        g.role +
        " " +
        g.count +
        " 场　胜率 " +
        (100 * g.winRate).toFixed(1) +
        "%　" +
        (g.unit === "match" ? "名次 " + g.places.join("、") : "净分 " + g.net),
    );
  for (const r of (await db.records()).reverse())
    if (r.unit === "hand")
      button(labels[r.mode] + " 第 " + r.handId + " 手", async () =>
        showReplay(await db.replay(r.key, true)),
      );
});
$("clear").onclick = guard(async () => {
  if (!confirm("清除本机 P4 所有活动桌、设置、牌谱和战绩？")) return;
  cancel();
  await db?.clear();
  $("difficulty").value = "normal";
  $("style").value = "balanced";
  prefs = await db?.readSettings();
  t = null;
  paint();
  note("已清除 P4 数据");
  $("status").textContent = "";
});
async function init() {
  try {
    db = await openStore();
    prefs = await db.readSettings();
    for (const id of ["difficulty", "style"]) {
      $(id).value = prefs[id];
      $(id).onchange = guard(async () => {
        prefs[id] = $(id).value;
        await db.writeSettings(prefs);
      });
    }
    $("status").textContent = "本地存储已就绪";
  } catch (e) {
    $("status").textContent = "仅内存 · 无法保存";
    note(e.message);
  }
}
init();
