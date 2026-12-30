"use strict";
const { table, restore } = require("./p4/table");
const { decide } = require("./p4/decision");
const { tileName } = require("./riichi");

// A separate journal for each guided table. No formal slot or archive key is used.
function practiceTable(game, role) {
  const config = { game, difficulty: "easy", style: "balanced" };
  if (game === "poker") config.n = 3;
  const key = "xianju.practice.1." + game + "." + role;
  let t,
    restored = false;
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (
      saved?.config?.game === game &&
      saved.journal?.length === saved.revision &&
      saved.revision <= 500
    ) {
      t = restore(saved);
      restored = true;
    }
  } catch {}
  t ??= table(config);
  const entry = {
    t,
    role,
    restored,
    save() {
      try {
        localStorage.setItem(key, JSON.stringify(t.checkpoint()));
        return true;
      } catch {
        return false;
      }
    },
    finish() {
      try {
        localStorage.removeItem(key);
      } catch {}
    },
  };
  return entry;
}
function advice(v, role) {
  const l = v.legal;
  if (!l) return null;
  if (v.game === "poker") {
    const board = ["翻牌前", "", "", "翻牌", "转牌", "河牌"][v.board.length];
    const step = l.check
      ? "无需补筹码，过牌保留比牌机会"
      : "跟注要再投 " + l.call + "，也可弃牌止损";
    return { type: "call", text: board + " · " + step };
  }
  if (l.bids) {
    return role === "landlord"
      ? { type: "bid", arg: 3, text: "叫 3 分拿底牌，你将作为地主先出" }
      : {
          type: "bid",
          arg: 0,
          text: "选不叫，和另一位农民合作。无人叫分会重发",
        };
  }
  if (l.type === "ron")
    return {
      type: "respond",
      arg: "ron",
      text: "这张牌让你有役和牌，可以荣和",
    };
  // Use the player's projected information only. Never take the action for them.
  const { action, reason, info } = decide(v, { difficulty: "normal" });
  const { type, arg } = action;
  let text = reason;
  if (v.game === "dd") {
    if (type === "pass") text = reason + "，点「Pass」";
    else {
      const team = v.landlord === 0 ? "地主" : "农民";
      text = team + " · " + (l.lead ? "你先出" : "压牌") + " · " + reason;
    }
  } else if (type === "respond") {
    text =
      arg === "pass"
        ? "可选过，保留手牌的组合"
        : "用桌上这张牌组成一组，注意鸣牌后仍然需要役";
  } else if (type === "riichi" || type === "discard") {
    const x = v.hand.find((p) => p.id === arg);
    const after = info?.sh === 0 ? "舍后听牌" : "保留更好组合";
    text = v.players[0].riichi
      ? "已经立直，这次打出刚摸的牌"
      : "选" +
        (x.red ? "赤" : "") +
        tileName(x.t) +
        "，" +
        (type === "riichi" ? "可立直，成立后付 1,000 点" : after);
  }
  return { ...action, text };
}
function mountCoach(main, entry) {
  const section = main.querySelector(".table");
  section.dataset.practice = entry.role;
  const header = section.querySelector("header");
  const back = header.querySelector('[data-cmd="home"]');
  back.setAttribute("aria-label", "返回课程");
  back.title = "返回课程";
  header.querySelector("strong").textContent = "引导对局";
  const coach = document.createElement("span");
  coach.className = "coach";
  coach.setAttribute("role", "status");
  header.querySelector("span").replaceWith(coach);
  let lastView, tip;
  return (g, sel) => {
    if (g.view !== lastView) {
      tip = advice(g.view, entry.role);
      lastView = g.view;
    }
    for (const b of section.querySelectorAll("[data-suggested]"))
      delete b.dataset.suggested;
    if (g.done) {
      section.querySelector('[data-cmd="next"]')?.remove();
      coach.textContent = "本局结束 · 查看结算后返回课程";
      return;
    }
    if (!tip) {
      coach.textContent =
        g.game === "mah"
          ? "留意其他人的舍牌和立直"
          : g.game === "dd"
            ? "观察上家的牌型和剩余张数"
            : "留意其他人的投入和公共牌";
      return;
    }
    let { type, arg, text } = tip;
    if (type === "bid") {
      for (const b of section.querySelectorAll('[data-cmd="bid"]'))
        b.disabled = Number(b.dataset.arg) !== arg;
    }
    if (type === "play") {
      const extra = sel.find((x) => !arg.includes(x));
      const next = extra ?? arg.find((x) => !sel.includes(x));
      if (next != null) {
        type = "choose";
        text =
          extra != null
            ? "再点一次蓝框牌取消多选，或自行组合"
            : text + " · 选 " + (sel.length + 1) + "/" + arg.length;
      }
      arg = next;
    } else if (type === "discard" || type === "riichi") {
      if (sel[0] !== arg) type = "choose";
      else arg = undefined;
    }
    const target = section.querySelector(
      '[data-cmd="' +
        type +
        '"]' +
        (arg == null ? "" : '[data-arg="' + arg + '"]'),
    );
    if (target && !target.disabled) target.dataset.suggested = "";
    coach.textContent = text;
  };
}
module.exports = { practiceTable, advice, mountCoach };
